import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionBase } from './base.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRIVER = path.join(__dirname, '..', 'drivers', 'python_driver.py');

export class PythonSession extends SessionBase {
  constructor(cfg) {
    super(cfg);
    this.child = null;
    this.state = null;
    this.pending = [];
    this.rawErr = '';
    this.result = null;
    this.exited = false;
    this.finishedEmitted = false;
    this.buffer = '';
    this.python = cfg.pythonCommand || process.env.LEETSCOPE_PYTHON || 'python';
  }

  async start() {
    this.child = spawn(this.python, ['-u', DRIVER], {
      cwd: process.env.TEMP || process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');

    this.child.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let idx;
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        this.onEvent(ev);
      }
    });
    this.child.stderr.on('data', (d) => {
      this.rawErr += d;
      if (this.rawErr.length > 100_000) this.rawErr = this.rawErr.slice(-60_000);
    });
    this.child.on('exit', (code) => this.onExit(code));
    this.child.on('error', (e) => this.fail(`Could not start Python: ${e.message}`));

    this.send({
      cmd: 'start',
      code: this.cfg.code,
      method: this.cfg.method,
      args: this.cfg.args || [],
      breakpoints: this.cfg.breakpoints || [],
    });

    const first = await this.nextState(20000);
    if (first.status === 'error' && first.error?.phase) {
      throw new Error(first.error.message);
    }
    this.emit(first);
  }

  onEvent(ev) {
    if (ev.event === 'ready') return;
    if (ev.event === 'paused') {
      this.state = {
        status: 'paused',
        reason: ev.reason || 'step',
        line: ev.line,
        frames: (ev.frames || []).map((f) => ({
          id: f.id, name: f.name, line: f.line, depth: f.depth, user: f.user,
        })),
        scopes: ev.scopes || [],
        stdout: this.accumulate(ev.stdout),
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      };
      if (ev.error) this.state.error = ev.error;
      this.emit(this.state);
      return;
    }
    if (ev.event === 'finished') {
      this.finishedEmitted = true;
      this.result = ev.result;
      this.emit({
        status: 'finished',
        reason: 'finished',
        line: null,
        frames: [],
        scopes: [],
        stdout: this.accumulate(ev.stdout),
        result: ev.result,
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      });
      return;
    }
    if (ev.event === 'error') {
      this.emit({
        status: 'error',
        reason: 'error',
        line: ev.line ?? null,
        frames: [],
        scopes: [],
        stdout: this.accumulate(ev.stdout),
        error: {
          message: ev.message || 'Runtime error',
          traceback: ev.traceback || '',
          type: ev.errorType,
          phase: ev.phase,
        },
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      });
      return;
    }
    if (ev.event === 'evalResult') {
      this.emit({ status: 'eval', ok: !!ev.ok, value: ev.value, error: ev.error, stdout: this.stdout });
      return;
    }
    if (ev.event === 'expanded') {
      this.emit({ status: 'expanded', ref: ev.ref, children: ev.children || [], error: ev.error });
    }
  }

  accumulate(delta) {
    if (delta) this.appendStdout(delta);
    return this.stdout;
  }

  send(obj) {
    if (!this.child || this.child.killed) return;
    try {
      this.child.stdin.write(JSON.stringify(obj) + '\n');
    } catch { /* ignore */ }
  }

  async command(action, params = {}) {
    if (action === 'step') {
      this.send({ cmd: 'step', mode: params.mode || 'over' });
      return this.nextState(20000);
    }
    if (action === 'resume') {
      this.send({ cmd: 'resume' });
      return this.nextState(30000);
    }
    if (action === 'snapshot') {
      this.send({ cmd: 'snapshot' });
      return this.nextState(5000);
    }
    throw new Error(`Unknown action: ${action}`);
  }

  async setBreakpoints(lines) {
    this.send({ cmd: 'breakpoints', lines: lines || [] });
    return { ok: true };
  }

  async expand(ref) {
    this.send({ cmd: 'expand', ref });
    const ev = await this.nextState(8000);
    return { children: ev.children || [] };
  }

  async evaluate(expr) {
    this.send({ cmd: 'eval', expr });
    const ev = await this.nextState(8000);
    return { ok: !!ev.ok, value: ev.value, error: ev.error };
  }

  onExit(code) {
    this.exited = true;
    if (this.disposed || this.finishedEmitted) return;
    this.finishedEmitted = true;
    const err = this.rawErr.trim();
    this.fail(`Python exited unexpectedly (code ${code}).${err ? ' ' + err.slice(0, 800) : ''}`);
  }

  async dispose() {
    const child = this.child;
    await super.dispose();
    if (!child) return;
    try { child.stdin.write(JSON.stringify({ cmd: 'stop' }) + '\n'); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
  }
}
