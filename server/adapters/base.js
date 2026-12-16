/**
 * Shared session plumbing for every language engine.
 *
 * Engines emit plain state objects. The HTTP layer awaits `nextState()` after
 * each user action, so the protocol is request/response even though the
 * underlying debugger is asynchronous.
 */
import { timeoutError } from '../errors.js';

export class SessionBase {
  constructor(cfg = {}) {
    this.cfg = cfg;
    this.queue = [];
    this.waiters = [];
    this.closed = false;
    this.disposed = false;
    this.stdout = '';
    this.stderr = '';
    this.exitCode = null;
    this.startedAt = Date.now();
    this.lastActivity = Date.now();
    // Execution time only: the clock runs while a command is in flight and
    // freezes while the program is paused, so the UI never shows wall-clock
    // time spent sitting on a breakpoint.
    this.activeMs = 0;
    this.activeSince = null;
  }

  /** Start counting execution time (program is about to run). */
  beginActive() {
    if (this.activeSince == null) this.activeSince = Date.now();
  }

  /** Stop counting execution time (program reached a paused/finished state). */
  endActive() {
    if (this.activeSince == null) return;
    this.activeMs += Date.now() - this.activeSince;
    this.activeSince = null;
  }

  /** Milliseconds the program has actually executed so far. */
  activeElapsed() {
    const live = this.activeSince == null ? 0 : Date.now() - this.activeSince;
    return Math.round(this.activeMs + live);
  }

  emit(state) {
    if (this.disposed) return;
    this.lastActivity = Date.now();
    const waiter = this.waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(state);
    } else {
      this.queue.push(state);
      if (this.queue.length > 50) this.queue.shift();
    }
  }

  nextState(timeoutMs = 20000) {
    this.lastActivity = Date.now();
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(timeoutError('Debugger did not respond in time. The program may be stuck in a long-running loop.', {
          phase: 'execution',
        }));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  /** Wake any pending waiter so the HTTP request can fail cleanly. */
  fail(message, extra = {}) {
    this.emit({
      status: 'error',
      reason: 'error',
      line: extra.line ?? null,
      frames: [],
      scopes: [],
      stdout: this.stdout,
      stderr: this.stderr,
      exitCode: this.exitCode,
      error: { message, ...extra },
      elapsedMs: this.activeElapsed(),
    });
  }

  appendStdout(text) {
    if (!text) return;
    this.stdout += text;
    if (this.stdout.length > 400_000) this.stdout = this.stdout.slice(-300_000);
  }

  appendStderr(text) {
    if (!text) return;
    this.stderr += text;
    if (this.stderr.length > 400_000) this.stderr = this.stderr.slice(-300_000);
  }

  async command() {
    throw new Error('not implemented');
  }

  async setBreakpoints() {
    return { ok: true };
  }

  async expand() {
    return { children: [] };
  }

  async evaluate() {
    return { ok: false, error: 'Evaluation is not supported for this language.' };
  }

  async dispose() {
    this.disposed = true;
    this.closed = true;
    for (const w of this.waiters.splice(0)) {
      clearTimeout(w.timer);
      w.reject(new Error('Session closed'));
    }
  }
}
