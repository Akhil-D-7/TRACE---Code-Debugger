import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionBase } from './base.js';
import {
  attachDiagnostic, makeDiagnostic, DIAGNOSTIC_CATEGORIES,
} from '../errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRIVER = path.join(__dirname, '..', 'drivers', 'python_driver.py');

function categoryForPython(phase, errorType) {
  if (phase === 'compile') return DIAGNOSTIC_CATEGORIES.SYNTAX;
  if (phase === 'resolve') return DIAGNOSTIC_CATEGORIES.INVALID_INPUT;
  if (phase === 'execution' || errorType === 'TimeoutError') return DIAGNOSTIC_CATEGORIES.TIMEOUT;
  return DIAGNOSTIC_CATEGORIES.RUNTIME;
}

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
    this.python = cfg.pythonCommand
      || cfg.runtime?.command
      || process.env.LEETSCOPE_PYTHON
      || (process.platform === 'win32' ? 'python' : 'python3');
  }

  diagnosticFromEvent(ev) {
    const err = ev.error || ev;
    const phase = err.phase || ev.phase || 'runtime';
    const errorType = err.errorType || err.type || 'PythonError';
    const category = categoryForPython(phase, errorType);
    return makeDiagnostic({
      category,
      errorType,
      message: err.message || 'Python execution failed.',
      file: 'solution.py',
      line: err.line ?? err.lineno ?? ev.line ?? null,
      column: err.column ?? null,
      endLine: err.endLine ?? null,
      endColumn: err.endColumn ?? null,
      origin: 'user',
      sourceExcerpt: err.sourceLine || err.sourceExcerpt || null,
      details: err.traceback || err.details || null,
      stackTrace: err.stack || err.traceback || null,
      phase,
    });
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
    this.child.on('error', (e) => this.fail(`Could not start Python: ${e.message}`, {
      code: 'PYTHON_LAUNCH',
      category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
      phase: 'start',
      diagnostic: makeDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
        errorType: 'LaunchError',
        message: `Could not start Python: ${e.message}`,
        phase: 'start',
      }),
    }));

    const mode = this.cfg.executionMode || 'leetcode';
    this.send({
      cmd: 'start',
      code: this.cfg.code,
      mode,
      method: this.cfg.method,
      args: this.cfg.args || [],
      breakpoints: this.cfg.breakpoints || [],
      stdin: this.cfg.stdin || '',
      cliArgs: this.cfg.cliArgs || [],
      fileName: mode === 'standard' ? 'solution.py' : '<solution>',
    });

    const first = await this.nextState(20000);
    if (first.status === 'error') {
      const payload = first.error || {};
      const wrapped = attachDiagnostic(new Error(payload.message || 'Python could not start.'), {
        ...payload,
        category: payload.category || first.category || this.diagnosticFromEvent(payload).category,
        diagnostic: payload.diagnostic,
        diagnostics: payload.diagnostics,
        phase: payload.phase,
        line: payload.line ?? first.line,
      });
      throw wrapped;
    }
    this.emit(first);
  }

  onEvent(ev) {
    if (ev.event === 'ready') return;
    if (ev.event === 'paused') {
      const stderr = this.accumulateErr(ev.stderr);
      this.state = {
        status: 'paused',
        reason: ev.reason || 'step',
        line: ev.line,
        frames: (ev.frames || []).map((f) => ({
          id: f.id, name: f.name, line: f.line, depth: f.depth, user: f.user,
        })),
        scopes: ev.scopes || [],
        stdout: this.accumulate(ev.stdout),
        stderr,
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      };
      if (ev.error) {
        const diag = this.diagnosticFromEvent({ ...ev.error, line: ev.error.line ?? ev.line });
        this.state.error = {
          message: ev.error.message || 'Runtime error',
          traceback: ev.error.traceback || '',
          type: ev.error.type || ev.error.errorType,
          errorType: diag.errorType,
          phase: ev.error.phase || 'runtime',
          category: diag.category,
          file: diag.file,
          line: diag.line,
          column: diag.column,
          endLine: diag.endLine,
          endColumn: diag.endColumn,
          origin: diag.origin,
          sourceExcerpt: diag.sourceExcerpt,
          details: diag.details,
          diagnostic: diag,
          diagnostics: [diag],
        };
        this.state.diagnostic = diag;
        this.state.diagnostics = [diag];
      }
      this.emit(this.state);
      return;
    }
    if (ev.event === 'finished') {
      this.finishedEmitted = true;
      this.result = ev.result;
      this.exitCode = ev.exitCode ?? 0;
      this.emit({
        status: 'finished',
        reason: 'finished',
        line: null,
        frames: [],
        scopes: [],
        stdout: this.accumulate(ev.stdout),
        stderr: this.accumulateErr(ev.stderr),
        exitCode: this.exitCode,
        result: ev.result,
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      });
      return;
    }
    if (ev.event === 'error') {
      this.finishedEmitted = true;
      const diag = this.diagnosticFromEvent(ev);
      this.emit({
        status: 'error',
        reason: 'error',
        line: ev.line ?? diag.line ?? null,
        frames: [],
        scopes: [],
        stdout: this.accumulate(ev.stdout),
        stderr: this.accumulateErr(ev.stderr),
        exitCode: ev.exitCode ?? null,
        category: diag.category,
        diagnostic: diag,
        diagnostics: [diag],
        error: {
          message: ev.message || 'Runtime error',
          traceback: ev.traceback || '',
          type: ev.errorType,
          errorType: diag.errorType,
          phase: ev.phase,
          category: diag.category,
          file: diag.file,
          line: diag.line,
          column: diag.column,
          endLine: diag.endLine,
          endColumn: diag.endColumn,
          origin: diag.origin,
          sourceExcerpt: diag.sourceExcerpt,
          details: diag.details,
          diagnostic: diag,
          diagnostics: [diag],
        },
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      });
      return;
    }
    if (ev.event === 'evalResult') {
      this.emit({ status: 'eval', ok: !!ev.ok, value: ev.value, error: ev.error, stdout: this.stdout, stderr: this.stderr });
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

  accumulateErr(delta) {
    if (delta) this.appendStderr(delta);
    return this.stderr;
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
    const message = `Python exited unexpectedly (code ${code}).${err ? ' ' + err.slice(0, 800) : ''}`;
    const diagnostic = makeDiagnostic({
      category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
      errorType: 'DriverExitError',
      message,
      details: err || null,
      phase: 'driver',
    });
    this.fail(message, {
      code: 'DRIVER_EXITED',
      category: diagnostic.category,
      phase: 'driver',
      diagnostic,
      diagnostics: [diagnostic],
    });
  }

  async dispose() {
    const child = this.child;
    await super.dispose();
    if (!child) return;
    try { child.stdin.write(JSON.stringify({ cmd: 'stop' }) + '\n'); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
  }
}
