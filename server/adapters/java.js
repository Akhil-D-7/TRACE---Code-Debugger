import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { SessionBase } from './base.js';
import {
  attachDiagnostic, makeDiagnostic, DIAGNOSTIC_CATEGORIES,
} from '../errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRIVER_DIR = path.join(__dirname, '..', 'drivers', 'java');
const CLASSES_DIR = path.join(__dirname, '..', 'drivers', 'java-classes');

let compilePromise = null;

function javaBin(runtimeCmd) {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  if (process.env.JAVA_HOME) {
    return path.join(process.env.JAVA_HOME, 'bin', exe);
  }
  if (runtimeCmd && path.isAbsolute(runtimeCmd)) {
    return path.join(path.dirname(runtimeCmd), exe);
  }
  return 'java';
}

function javacBin(runtimeCmd) {
  const exe = process.platform === 'win32' ? 'javac.exe' : 'javac';
  if (process.env.JAVA_HOME) {
    return path.join(process.env.JAVA_HOME, 'bin', exe);
  }
  if (runtimeCmd && path.isAbsolute(runtimeCmd)) {
    return runtimeCmd;
  }
  return 'javac';
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts });
    let out = '';
    let err = '';
    p.stdout?.on('data', (d) => { out += d; });
    p.stderr?.on('data', (d) => { err += d; });
    p.on('error', (e) => resolve({ code: -1, out, err: e.message }));
    p.on('exit', (code) => resolve({ code, out, err }));
  });
}

/** Compile the reusable JDI driver once (lazily). */
export function ensureJavaDriver(runtimeCmd) {
  if (!compilePromise) {
    compilePromise = (async () => {
      await fs.mkdir(CLASSES_DIR, { recursive: true });
      const check = path.join(CLASSES_DIR, 'LcDriver.class');
      let need = true;
      try {
        const [dst, src] = await Promise.all([fs.stat(check), fs.stat(path.join(DRIVER_DIR, 'LcDriver.java'))]);
        need = dst.mtimeMs < src.mtimeMs;
      } catch { need = true; }
      if (!need) return;
      const r = await run(javacBin(runtimeCmd), [
        '-g', '-nowarn', '-encoding', 'UTF-8',
        '-d', CLASSES_DIR,
        path.join(DRIVER_DIR, 'LcJson.java'),
        path.join(DRIVER_DIR, 'LcDriver.java'),
      ], { windowsHide: true });
      if (r.code !== 0) {
        compilePromise = null;
        throw new Error(`Could not compile the Java debug driver: ${(r.err || r.out).slice(0, 1200)}`);
      }
    })();
  }
  return compilePromise;
}

const HELPERS = {
  ListNode: `class ListNode {
    int val;
    ListNode next;
    ListNode() {}
    ListNode(int val) { this.val = val; }
    ListNode(int val, ListNode next) { this.val = val; this.next = next; }
}
`,
  TreeNode: `class TreeNode {
    int val;
    TreeNode left;
    TreeNode right;
    TreeNode() {}
    TreeNode(int val) { this.val = val; }
    TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; }
}
`,
  Node: `class Node {
    public int val;
    public java.util.List<Node> neighbors = new java.util.ArrayList<>();
    public java.util.List<Node> children = new java.util.ArrayList<>();
    public Node left;
    public Node right;
    public Node next;
    public Node() {}
    public Node(int val) { this.val = val; }
    public Node(int val, java.util.List<Node> neighbors) { this.val = val; this.neighbors = neighbors; }
}
`,
};

const JAVA_IMPORTS = 'import java.util.*; import java.util.function.*; import java.util.stream.*; ';

export class JavaSession extends SessionBase {
  constructor(cfg) {
    super(cfg);
    this.child = null;
    this.dir = null;
    this.buffer = '';
    this.rawErr = '';
    this.exited = false;
    this.finishedEmitted = false;
    this.lastErrorPause = false;
  }

  javaFileName() {
    return this.cfg.entry?.fileName || (this.cfg.executionMode === 'standard' ? 'Main.java' : 'Solution.java');
  }

  diagnosticFromEvent(ev) {
    const err = ev.error || ev;
    const phase = err.phase || ev.phase || 'runtime';
    const errorType = err.errorType || err.type || 'JavaError';
    let category = DIAGNOSTIC_CATEGORIES.RUNTIME;
    if (ev.event === 'error' && ev.phase === 'compile') {
      category = DIAGNOSTIC_CATEGORIES.COMPILE;
      if (Array.isArray(ev.diagnostics) && ev.diagnostics.length) {
        const first = ev.diagnostics[0];
        category = first.category || category;
      }
    } else if (phase === 'resolve') {
      category = DIAGNOSTIC_CATEGORIES.INVALID_INPUT;
    } else if (phase === 'execution' || phase === 'timeout') {
      category = DIAGNOSTIC_CATEGORIES.TIMEOUT;
    } else if (phase === 'debugger' || phase === 'start' || phase === 'driver') {
      category = DIAGNOSTIC_CATEGORIES.DEBUGGER;
    } else if (ev.category) {
      category = ev.category;
    }
    return makeDiagnostic({
      category,
      errorType,
      message: err.message || (ev.message || 'Java execution failed.'),
      file: err.file || (ev.event === 'error' ? ev.file : null) || this.javaFileName(),
      line: err.line ?? ev.line ?? null,
      column: err.column ?? ev.column ?? null,
      endLine: err.endLine ?? ev.endLine ?? null,
      endColumn: err.endColumn ?? ev.endColumn ?? null,
      origin: err.origin || ev.origin || 'user',
      sourceExcerpt: err.sourceExcerpt || ev.sourceExcerpt || null,
      details: err.traceback || err.details || ev.traceback || ev.detail || null,
      stackTrace: err.stack || err.stackTrace || err.traceback || ev.stack || ev.traceback || null,
      phase,
    });
  }

  compileDiagnostics(ev) {
    if (Array.isArray(ev.diagnostics) && ev.diagnostics.length) {
      return ev.diagnostics.map((d) => makeDiagnostic({
        category: d.category || DIAGNOSTIC_CATEGORIES.COMPILE,
        errorType: d.errorType || 'CompilationError',
        message: d.message || 'Java compilation failed.',
        file: d.file || this.javaFileName(),
        line: d.line,
        column: d.column,
        endLine: d.endLine,
        endColumn: d.endColumn,
        origin: d.origin || 'user',
        sourceExcerpt: d.sourceExcerpt,
        code: d.code,
        details: d.details,
        phase: 'compile',
      }));
    }
    if (ev.message) return [this.diagnosticFromEvent(ev)];
    return [];
  }

  async start() {
    await ensureJavaDriver(this.cfg.runtime?.command);

    this.dir = await fs.mkdtemp(path.join(os.tmpdir(), 'leetscope-java-'));
    const code = this.cfg.code || '';
    const standard = this.cfg.executionMode === 'standard';

    if (standard) {
      // Standard Mode compiles the user's complete program exactly as written:
      // no injected imports, helpers, or harness classes.
      const fileName = this.javaFileName();
      await fs.writeFile(path.join(this.dir, fileName), code, 'utf8');
    } else {
      // Imports are placed on the same line as the first user line so that the
      // editor's line numbers remain exact.
      await fs.writeFile(path.join(this.dir, 'Solution.java'), JAVA_IMPORTS + code, 'utf8');
      await fs.copyFile(path.join(DRIVER_DIR, 'LcMain.java'), path.join(this.dir, 'LcMain.java'));

      for (const [name, src] of Object.entries(HELPERS)) {
        const defined = new RegExp(`\\bclass\\s+${name}\\b`).test(code);
        if (!defined) await fs.writeFile(path.join(this.dir, `${name}.java`), src, 'utf8');
      }

      await fs.writeFile(path.join(this.dir, 'input.json'), JSON.stringify({
        method: this.cfg.method,
        args: (this.cfg.args || []).map((a) => a.value),
        extra: (this.cfg.args || []).reduce((acc, a) => {
          if (a.name) acc[a.name] = a.value;
          return acc;
        }, {}),
      }), 'utf8');
    }

    this.child = spawn(javaBin(this.cfg.runtime?.command), [
      '-Dfile.encoding=UTF-8',
      '-cp', CLASSES_DIR,
      'LcDriver',
      this.dir,
    ], {
      cwd: this.dir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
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
      if (this.rawErr.length > 120_000) this.rawErr = this.rawErr.slice(-80_000);
    });
    this.child.on('exit', (code) => {
      this.exited = true;
      if (this.disposed || this.finishedEmitted) return;
      this.finishedEmitted = true;
      const err = this.rawErr.trim();
      const message = `Java debugger exited (code ${code}).${err ? ' ' + err.slice(0, 700) : ''}`;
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
    });
    this.child.on('error', (e) => {
      const message = `Could not start Java: ${e.message}`;
      const diagnostic = makeDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
        errorType: 'LaunchError',
        message,
        phase: 'start',
      });
      this.fail(message, {
        code: 'JAVA_LAUNCH',
        category: diagnostic.category,
        phase: 'start',
        diagnostic,
        diagnostics: [diagnostic],
      });
    });

    const mode = standard ? 'standard' : 'leetcode';
    this.send({
      cmd: 'start',
      mode,
      method: this.cfg.method,
      args: (this.cfg.args || []).map((a) => a.value),
      breakpoints: this.cfg.breakpoints || [],
      extra: (this.cfg.args || []).reduce((acc, a) => {
        if (a.name) acc[a.name] = a.value;
        return acc;
      }, {}),
      launchClass: standard ? this.cfg.entry?.launchClass : null,
      userClasses: standard ? (this.cfg.entry?.userClasses || []) : ['Solution'],
      fileName: this.javaFileName(),
      importShift: standard ? 0 : JAVA_IMPORTS.length,
      stdin: this.cfg.stdin || '',
      cliArgs: this.cfg.cliArgs || [],
    });

    const first = await this.nextState(30000);
    if (first.status === 'error' && first.error?.phase && first.error.phase !== 'runtime') {
      const payload = first.error || {};
      throw attachDiagnostic(new Error(payload.message || 'Java could not start.'), {
        ...payload,
        diagnostic: payload.diagnostic,
        diagnostics: payload.diagnostics || first.diagnostics,
        category: payload.category || first.category,
        phase: payload.phase,
      });
    }
    this.emit(first);
  }

  onEvent(ev) {
    if (ev.event === 'paused') {
      this.lastErrorPause = false;
      const isException = ev.reason === 'exception';
      const terminal = isException && ev.error?.terminal === true;
      const state = {
        status: terminal ? 'error' : 'paused',
        reason: ev.reason || 'step',
        line: ev.line,
        frames: (ev.frames || []).map((f) => ({
          ...f,
          file: f.user ? this.javaFileName() : f.file,
        })),
        scopes: ev.scopes || [],
        stdout: this.accumulate(ev.stdout),
        stderr: this.accumulateErr(ev.stderr),
        exitCode: ev.exitCode ?? null,
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      };
      if (ev.error) {
        const rawDiag = ev.error.diagnostic || makeDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.RUNTIME,
          errorType: ev.error.type || ev.error.errorType || 'RuntimeException',
          message: ev.error.message || 'Runtime exception',
          file: this.javaFileName(),
          line: ev.error.line ?? ev.line,
          column: ev.error.column ?? null,
          origin: 'user',
          details: ev.error.traceback || null,
          stackTrace: ev.error.stack || ev.error.traceback || null,
          phase: 'runtime',
        });
        state.error = {
          message: ev.error.message || 'Runtime exception',
          traceback: ev.error.traceback || '',
          type: ev.error.type || ev.error.errorType,
          terminal: ev.error.terminal === true,
          category: rawDiag.category,
          file: rawDiag.file,
          line: rawDiag.line,
          column: rawDiag.column,
          endLine: rawDiag.endLine,
          endColumn: rawDiag.endColumn,
          origin: rawDiag.origin,
          sourceExcerpt: rawDiag.sourceExcerpt,
          details: rawDiag.details,
          stackTrace: rawDiag.stackTrace,
          diagnostic: rawDiag,
          diagnostics: [rawDiag],
        };
        state.diagnostic = rawDiag;
        state.diagnostics = [rawDiag];
        if (terminal) state.category = rawDiag.category;
      }
      this.emit(state);
      return;
    }
    if (ev.event === 'error') {
      const compile = ev.phase === 'compile';
      const diagnostics = compile ? this.compileDiagnostics(ev) : [this.diagnosticFromEvent(ev)];
      const diag = diagnostics[0] || this.diagnosticFromEvent(ev);
      this.emit({
        status: 'error',
        reason: 'error',
        line: diag.line ?? ev.line ?? null,
        frames: [],
        scopes: [],
        stdout: this.accumulate(ev.stdout),
        stderr: this.accumulateErr(ev.stderr),
        exitCode: ev.exitCode ?? null,
        category: diag.category,
        diagnostic: diag,
        diagnostics,
        error: {
          message: ev.message || diag.message || 'Error',
          traceback: ev.traceback || ev.detail || diag.details || '',
          type: ev.errorType || diag.errorType,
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
          diagnostics,
        },
        elapsedMs: ev.elapsedMs || Date.now() - this.startedAt,
      });
      return;
    }
    if (ev.event === 'finished') {
      this.finishedEmitted = true;
      this.exitCode = ev.exitCode ?? null;
      this.emit({
        status: 'finished',
        reason: 'finished',
        line: null,
        frames: [],
        scopes: [],
        stdout: this.accumulate(ev.stdout),
        stderr: this.accumulateErr(ev.stderr),
        exitCode: this.exitCode,
        result: ev.result ?? null,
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
    // The JVM prints this diagnostic on the same stream; it is not user output.
    const cleaned = String(delta || '').replace(/^Listening for transport dt_socket at address:.*(?:\r?\n)?/gm, '');
    if (cleaned) this.appendStdout(cleaned);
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
    if (this.exited && action !== 'dispose') {
      const error = new Error('The program has already finished. Restart to debug again.');
      error.code = 'SESSION_FINISHED';
      throw error;
    }
    if (action === 'step') {
      this.send({ cmd: 'step', mode: params.mode || 'over' });
      return this.nextState(25000);
    }
    if (action === 'resume') {
      this.send({ cmd: 'resume' });
      return this.nextState(30000);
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

  async dispose() {
    const child = this.child;
    await super.dispose();
    try { child?.stdin.write(JSON.stringify({ cmd: 'dispose' }) + '\n'); } catch { /* ignore */ }
    try { child?.kill(); } catch { /* ignore */ }
    try { if (this.dir) await fs.rm(this.dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
