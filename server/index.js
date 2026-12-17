import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

import { LANGUAGES, getLanguage, scanMethods } from './languages.js';
import { parseTestcase, generateEdgeCases, TestcaseError } from './testcase.js';
import { detectRuntimes } from './runtimes.js';
import { EXAMPLES } from './examples.js';
import { resolveProblem, importProblem, ProblemError } from './problem.js';
import { PythonSession } from './adapters/python.js';
import { JsSession } from './adapters/javascript.js';
import { JavaSession } from './adapters/java.js';
import { normalizeExecutionMode, resolveExecutionPlan, describeLeetCodeSignature } from './execution.js';
import { suggestTestcases } from './analyzer.js';
import {
  TraceError, userInputError, debuggerError, errorEnvelope,
  DIAGNOSTIC_CATEGORIES,
} from './errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(__dirname, '..', 'web');

const PORT = Number(
  process.argv.includes('--port')
    ? process.argv[process.argv.indexOf('--port') + 1]
    : process.env.PORT || 7331,
);
const HOST = process.env.HOST || '127.0.0.1';

const ALLOWED_ORIGINS = new Set(
  String(process.env.TRACE_ALLOWED_ORIGINS || process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean),
);
// The deployed Vercel frontend is the intended cross-origin caller for the hosted backend.
ALLOWED_ORIGINS.add('https://trace-code-debugger.vercel.app');

const sessions = new Map();
const MAX_BODY = 2 * 1024 * 1024;
const MAX_CODE = 256 * 1024;
const MAX_SESSIONS = 8;
const IDLE_MS = 30 * 60 * 1000;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function isAllowedOrigin(origin) {
  if (!origin) return true; // curl, smoke tests, same-process clients
  if (origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://')) return true;
  const normalizedOrigin = origin.replace(/\/$/, '');
  if (ALLOWED_ORIGINS.has(normalizedOrigin)) return true;
  try {
    const u = new URL(normalizedOrigin);
    for (const allowed of ALLOWED_ORIGINS) {
      if (allowed.startsWith('*.') && u.protocol === 'https:' && u.hostname.endsWith(allowed.slice(1))) return true;
    }
  } catch { /* fall through to the local-development check */ }
  try {
    const u = new URL(origin);
    return (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
      && String(u.port || '80') === String(PORT);
  } catch {
    return false;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Request body must be valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function createSession(lang, cfg) {
  switch (lang.adapter) {
    case 'python': return new PythonSession(cfg);
    case 'javascript': return new JsSession(cfg);
    case 'java': return new JavaSession(cfg);
    default:
      throw debuggerError(`No debugger engine is available for ${lang.label} yet.`, { status: 400, code: 'NO_ENGINE' });
  }
}

/**
 * Reorder named testcase values to match the selected method's parameters so
 * the JS / Java harnesses (which are positional) receive them correctly.
 */
function alignArgs(args, params) {
  if (!params.length) return args;
  const named = args.filter((a) => a.name);
  if (!named.length) return args;
  const byName = new Map(named.map((a) => [a.name, a]));
  const ordered = [];
  const missing = [];
  for (const p of params) {
    const found = byName.get(p.name);
    if (found) ordered.push(found);
    else missing.push(p.name);
  }
  const extras = args.filter((a) => !a.name || !params.some((p) => p.name === a.name));
  if (missing.length && ordered.length) {
    const small = missing.filter((m) => !['pos', 'k', 'n'].includes(m));
    if (small.length) {
      throw new Error(`Missing testcase value${small.length > 1 ? 's' : ''} for: ${small.join(', ')}.`);
    }
  }
  return [...ordered, ...extras];
}

// ---------------------------------------------------------------------------
// API handlers
// ---------------------------------------------------------------------------
async function bootstrap() {
  const runtimes = await detectRuntimes();
  return {
    languages: LANGUAGES.map((l) => ({
      id: l.id,
      label: l.label,
      ext: l.ext,
      prism: l.prism,
      adapter: l.adapter,
      runtime: runtimes[l.id] || null,
      template: l.template,
    })),
    examples: EXAMPLES.map((e) => ({
      id: e.id,
      slug: e.slug || e.id,
      title: e.title,
      difficulty: e.difficulty,
      url: e.url || `https://leetcode.com/problems/${e.slug || e.id}/`,
      description: e.description || '',
      examples: e.examples || [],
      hints: e.hints || [],
      testcase: e.testcase,
      expected: e.expected,
      code: e.code,
      languages: Object.keys(e.code),
    })),
  };
}

async function startSession(body) {
  const languageId = body.language;
  const lang = getLanguage(languageId);
  if (!lang) throw userInputError(`Unknown language: ${languageId}`, { code: 'UNKNOWN_LANGUAGE' });
  const code = String(body.code || '');
  if (!code.trim()) throw userInputError('Write some code first.', { code: 'EMPTY_CODE' });
  if (Buffer.byteLength(code, 'utf8') > MAX_CODE) {
    throw userInputError('Code is too large (limit: 256 KB).', { code: 'CODE_TOO_LARGE' });
  }
  const rejectSessionLimit = () => {
    throw debuggerError('Too many active debug sessions. Stop or close one before starting another.', {
      status: 429, code: 'SESSION_LIMIT', phase: 'start',
    });
  };
  if (sessions.size >= MAX_SESSIONS) rejectSessionLimit();

  const runtime = (await detectRuntimes())[languageId];
  if (!lang.adapter) {
    throw userInputError(`${lang.label} does not have a debugger engine in this build yet. ` +
      'Supported engines: Python3, JavaScript, TypeScript, Java.', { code: 'NO_ENGINE' });
  }
  if (runtime && !runtime.available) {
    throw debuggerError(runtime.reason || `${lang.label} is not installed.`, {
      status: 503, code: 'RUNTIME_UNAVAILABLE', phase: 'start',
    });
  }

  const mode = normalizeExecutionMode(body.mode ?? body.executionMode);
  const plan = resolveExecutionPlan(languageId, mode, code, { method: body.method });
  if (!plan.ok) {
    throw userInputError(plan.reason, {
      code: mode === 'standard' ? 'NO_STANDARD_ENTRY' : 'NO_ENTRY_POINT',
      phase: 'resolve',
    });
  }

  let method = '';
  let methods = [];
  let params = [];
  let args = [];
  let parsed = null;

  if (mode === 'leetcode') {
    method = plan.method;
    methods = plan.methods || scanMethods(languageId, code).methods;
    params = plan.params || [];
    try {
      parsed = parseTestcase(body.input || '');
      if (parsed.design) {
        throw new UserFacingTestcaseError('Design-problem testcases (operation arrays) are not supported yet. ' +
          'Paste the arguments for a single method call instead.');
      }
      args = alignArgs(parsed.args || [], params);
    } catch (e) {
      throw userInputError(`Testcase: ${e.message}`, { code: 'INVALID_TESTCASE', phase: 'input' });
    }
    const sig = describeLeetCodeSignature(languageId, code, method, params);
    if (sig.params.length) params = sig.params;
  } else {
    const rawArgs = Array.isArray(body.args) ? body.args : Array.isArray(body.cliArgs) ? body.cliArgs : [];
    args = rawArgs.map((a) => String(a ?? ''));
  }

  const cfg = {
    language: languageId,
    code,
    executionMode: mode,
    entry: plan,
    breakpoints: Array.isArray(body.breakpoints) ? body.breakpoints.filter((n) => Number.isInteger(n)) : [],
    stdin: typeof body.stdin === 'string' ? body.stdin : '',
    cliArgs: mode === 'standard' ? args.map((a) => String(a ?? '')) : [],
    runtime,
  };
  if (mode === 'leetcode') {
    cfg.method = method;
    cfg.args = args;
    cfg.params = params;
  }

  // Recheck after asynchronous runtime detection so simultaneous starts cannot
  // exceed the configured process budget.
  if (sessions.size >= MAX_SESSIONS) rejectSessionLimit();
  const session = createSession(lang, cfg);
  const id = 'ses_' + crypto.randomUUID();
  sessions.set(id, {
    id, session, lang, code, method, mode, entry: plan,
    input: mode === 'leetcode' ? (body.input || '') : '',
    stdin: cfg.stdin,
    cliArgs: cfg.cliArgs,
    breakpoints: cfg.breakpoints, createdAt: Date.now(), lastUsed: Date.now(),
    lastState: null,
  });

  try {
    session.beginActive();
    await session.start();
  } catch (e) {
    sessions.delete(id);
    await session.dispose().catch(() => {});
    throw e;
  }

  let state;
  try {
    state = await session.nextState(20000);
  } finally {
    session.endActive();
  }
  if (state) state.elapsedMs = session.activeElapsed();
  const rec = sessions.get(id);
  if (rec) rec.lastState = state;
  return {
    sessionId: id,
    state,
    mode,
    entry: plan,
    method,
    methods,
    params,
    args,
    language: languageId,
  };
}

class UserFacingTestcaseError extends Error {}

async function action(id, body) {
  const rec = sessions.get(id);
  if (!rec) {
    throw new TraceError('Session not found (it may have expired). Start a new debug session.', {
      status: 404, code: 'SESSION_NOT_FOUND', category: DIAGNOSTIC_CATEGORIES.DEBUGGER, phase: 'action',
    });
  }
  rec.lastUsed = Date.now();
  const act = body.action;

  if (act === 'dispose') {
    sessions.delete(id);
    await rec.session.dispose().catch(() => {});
    return { ok: true };
  }

  if (act === 'step') {
    rec.session.beginActive();
    try {
      const state = await rec.session.command('step', { mode: body.mode || 'over' });
      if (state) state.elapsedMs = rec.session.activeElapsed();
      if (state) rec.lastState = state;
      return { state };
    } finally {
      rec.session.endActive();
    }
  }
  if (act === 'resume') {
    rec.session.beginActive();
    try {
      const state = await rec.session.command('resume');
      if (state) state.elapsedMs = rec.session.activeElapsed();
      if (state) rec.lastState = state;
      return { state };
    } finally {
      rec.session.endActive();
    }
  }
  if (act === 'setBreakpoints') {
    const lines = Array.isArray(body.lines) ? body.lines.filter((n) => Number.isInteger(n)) : [];
    rec.breakpoints = lines;
    const r = await rec.session.setBreakpoints(lines);
    return { ok: true, ...r, breakpoints: lines };
  }
  if (act === 'trace') {
    const maxSteps = Math.min(Math.max(Number.parseInt(body.maxSteps, 10) || 4000, 1), 8000);
    const jsLike = rec.lang?.id === 'javascript' || rec.lang?.id === 'typescript';
    const mode = body.mode === 'over' ? 'over' : 'into';
    const start = rec.lastState;
    if (!start) throw new Error('Start a debug session before recording a trace.');
    if (start.status === 'finished' || start.status === 'error') {
      return { states: [start], truncated: false, stopReason: start.status, totalSteps: 1 };
    }
    const states = [start];
    let cur = start;
    let truncated = false;
    let stopReason = 'running';
    let guard = 0;
    let leftUserCode = false;
    let lastLine = null;
    let sameLine = 0;
    const codeLines = String(rec.code || '').split('\n');
    rec.session.beginActive();
    try {
      while (cur && cur.status === 'paused' && guard < maxSteps) {
        guard += 1;
        let stepMode = mode;
        if (jsLike) {
          const lineText = cur.line ? (codeLines[cur.line - 1] || '') : '';
          // V8 can re-pause on the same return line forever under stepOver.
          // Once a return line has repeated, step out to its caller instead.
          if (sameLine >= 2 && /\breturn\b/.test(lineText)) {
            stepMode = 'out';
          }
        }
        let next;
        try {
          next = await rec.session.command('step', { mode: stepMode });
        } catch (e) {
          stopReason = 'error';
          truncated = true;
          rec.traceError = e.message;
          break;
        }
        if (!next) { stopReason = 'empty'; break; }
        next.elapsedMs = rec.session.activeElapsed();
        cur = next;
        if (next.line != null && next.line === lastLine) sameLine += 1;
        else { sameLine = 0; lastLine = next.line; }
        if (next.status !== 'paused') { sameLine = 0; }
        const top = next.frames && next.frames[0];
        const anyUserFrame = (next.frames || []).some((f) => f.user !== false);
        const internal = next.status === 'paused' && top && top.user === false;
        if (internal) {
          // JavaScript's harness shares the user's script. Once the user
          // function has returned, no user frame remains; resume instead of
          // stepping through the async wrapper until the cap.
          if (jsLike && !anyUserFrame) {
            leftUserCode = true;
            break;
          }
          continue;
        }
        states.push(next);
      }

      if (leftUserCode && cur && cur.status === 'paused') {
        try {
          const fin = await rec.session.command('resume');
          if (fin) {
            fin.elapsedMs = rec.session.activeElapsed();
            states.push(fin);
            cur = fin;
          }
        } catch (e) {
          rec.traceError = e.message;
        }
      }

      rec.lastState = cur;
      if (cur && cur.status === 'paused') {
        truncated = true;
        stopReason = stopReason === 'running' ? 'limit' : stopReason;
      } else if (cur) {
        stopReason = cur.status;
      }
    } finally {
      rec.session.endActive();
    }
    return {
      states,
      truncated,
      stopReason,
      totalSteps: states.length,
      error: rec.traceError || undefined,
    };
  }
  if (act === 'expand') {
    const r = await rec.session.expand(String(body.ref || ''));
    return r;
  }
  if (act === 'eval') {
    const r = await rec.session.evaluate(String(body.expr || ''));
    return r;
  }
  throw userInputError(`Unknown action: ${act}`, { code: 'UNKNOWN_ACTION' });
}

// ---------------------------------------------------------------------------
// static files
// ---------------------------------------------------------------------------
async function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(WEB_DIR, rel));
  if (!file.startsWith(WEB_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  try {
    const data = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(data);
  } catch {
    // SPA fallback
    try {
      const data = await fs.readFile(path.join(WEB_DIR, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('Not found');
    }
  }
}

// ---------------------------------------------------------------------------
// server
// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;

  // Only the local UI and installed extensions may call the execution API.
  // This blocks a random website from creating sessions against localhost.
  const origin = req.headers.origin || '';
  if (!isAllowedOrigin(origin)) {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Origin not allowed.' }));
    return;
  }
  if (origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('vary', 'Origin');
  }

  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (p === '/api/bootstrap' && req.method === 'GET') {
      return sendJson(res, 200, await bootstrap());
    }
    if (p === '/api/health' && req.method === 'GET') {
      const runtimes = await detectRuntimes();
      return sendJson(res, 200, {
        status: 'ok',
        activeSessions: sessions.size,
        sessionLimit: MAX_SESSIONS,
        codeLimitBytes: MAX_CODE,
        runtimes: Object.fromEntries(Object.entries(runtimes).map(([id, runtime]) => [id, {
          available: runtime.available, version: runtime.version,
          debugSupported: runtime.debugSupported, reason: runtime.reason,
        }])),
      });
    }

    if (p === '/api/problem' && req.method === 'GET') {
      const problem = await resolveProblem({
        slug: url.searchParams.get('slug') || undefined,
        url: url.searchParams.get('url') || undefined,
        force: url.searchParams.get('force') === '1',
      });
      return sendJson(res, 200, { problem });
    }

    if (p === '/api/problem/import' && req.method === 'POST') {
      const body = await readBody(req);
      const problem = importProblem(body || {});
      return sendJson(res, 200, { problem });
    }

    if (p === '/api/sessions' && req.method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, await startSession(body));
    }

    if (p === '/api/methods' && req.method === 'POST') {
      const body = await readBody(req);
      const scan = scanMethods(String(body.language || ''), String(body.code || ''));
      return sendJson(res, 200, { methods: scan.methods, className: scan.className });
    }

    if (p === '/api/testcases/generate' && req.method === 'POST') {
      const body = await readBody(req);
      const cases = generateEdgeCases(String(body.input || ''), Array.isArray(body.existing) ? body.existing : []);
      return sendJson(res, 200, { cases });
    }

    if (p === '/api/testcases/suggest' && req.method === 'POST') {
      const body = await readBody(req);
      const languageId = String(body.language || '');
      if (!getLanguage(languageId)) {
        throw userInputError(`Unknown language: ${languageId}`, { code: 'UNKNOWN_LANGUAGE' });
      }
      return sendJson(res, 200, suggestTestcases({
        language: languageId,
        code: String(body.code || ''),
        mode: body.mode,
      }));
    }

    const m = p.match(/^\/api\/sessions\/([^/]+)\/action$/);
    if (m && req.method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, await action(m[1], body));
    }

    const d = p.match(/^\/api\/sessions\/([^/]+)$/);
    if (d && req.method === 'DELETE') {
      const rec = sessions.get(d[1]);
      if (rec) {
        sessions.delete(d[1]);
        await rec.session.dispose().catch(() => {});
      }
      return sendJson(res, 200, { ok: true });
    }

    if (p.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'Unknown API route.' });
    }

    return serveStatic(req, res, p);
  } catch (e) {
    if (e instanceof ProblemError && !e.category) {
      e.status = 400;
      e.code = 'PROBLEM_LOOKUP';
      e.category = DIAGNOSTIC_CATEGORIES.INVALID_INPUT;
    }
    if (e instanceof TestcaseError && !e.category) {
      e.status = 400;
      e.code = 'INVALID_TESTCASE';
      e.category = DIAGNOSTIC_CATEGORIES.INVALID_INPUT;
    }
    const { status, payload } = errorEnvelope(e);
    if (status >= 500) console.error('[trace]', e);
    sendJson(res, status, payload);
  }
});

// Idle session reaper
setInterval(() => {
  const now = Date.now();
  for (const [id, rec] of sessions) {
    if (now - rec.lastUsed > IDLE_MS) {
      sessions.delete(id);
      rec.session.dispose().catch(() => {});
    }
  }
}, 60_000).unref();

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  \x1b[1m\x1b[36mTRACE\x1b[0m  visual debugger for LeetCode-style code');
  console.log(`  \x1b[2mhttp://${HOST}:${PORT}\x1b[0m`);
  console.log('');
  console.log('  Engines: Python3, JavaScript, TypeScript, Java');
  console.log('  Press Ctrl+C to stop.');
  console.log('');
});

// Warm up the Java driver in the background so the first Java run is instant.
import('./adapters/java.js').then(({ ensureJavaDriver }) => ensureJavaDriver()).catch(() => {});
