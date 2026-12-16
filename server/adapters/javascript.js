/**
 * JavaScript / TypeScript debug engine.
 *
 * The user's code is embedded verbatim in a generated harness. A `debugger;`
 * statement is inserted on the method's opening-brace line (no line numbers
 * change), so the program stops exactly at method entry. From there the Node
 * inspector protocol provides real breakpoints, stepping, scopes and eval.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import vm from 'node:vm';
import Module from 'node:module';
import { SessionBase } from './base.js';
import {
  attachDiagnostic, makeDiagnostic, DIAGNOSTIC_CATEGORIES,
} from '../errors.js';

const RESULT_MARKER = '__LEETSCOPE_RESULT__';
const DONE_MARKER = '__LEETSCOPE_DONE__';

const STANDARD_PRELOAD = `'use strict';
const fs = require('fs');
let emitted = false;
function emitDone() {
  if (emitted) return;
  emitted = true;
  const code = Number.isInteger(process.exitCode) ? process.exitCode : 0;
  try { fs.writeSync(1, ${JSON.stringify(DONE_MARKER)} + JSON.stringify({ exitCode: code }) + '\\n'); } catch {}
}
process.on('exit', emitDone);
process.on('beforeExit', emitDone);
`;

// Harness globals and runtime/module bindings never belong in the user's
// variable panel. User declarations keep their own names.
const INTERNAL_JS_NAMES = new Set([
  'ListNode', 'TreeNode', 'Node', 'Employee',
  'module', 'exports', 'require', '__filename', '__dirname',
  'process', 'console', 'globalThis', 'Buffer', 'global',
  'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate',
  'fetch', 'URL', 'URLSearchParams', 'queueMicrotask', 'structuredClone',
  'TextEncoder', 'TextDecoder', 'performance', 'crypto',
]);

function isInternalJsName(name) {
  if (typeof name !== 'string') return false;
  return name.startsWith('__lc') || INTERNAL_JS_NAMES.has(name);
}

// ---------------------------------------------------------------------------
// harness generation
// ---------------------------------------------------------------------------
function buildHarness({ code, method, args, params, isTypeScript }) {
  const header = [
    '"use strict";',
    `const __lcSource = ${JSON.stringify(code)};`,
    `const __lcArgs = ${JSON.stringify(args.map((a) => a.value))};`,
    `const __lcParams = ${JSON.stringify(params.map((p) => p.name || ''))};`,
    `const __lcExtra = ${JSON.stringify(args.reduce((acc, a) => { if (a.name) acc[a.name] = a.value; return acc; }, {}))};`,
    '',
    'class ListNode {',
    '  constructor(val = 0, next = null) { this.val = val; this.next = next; }',
    '}',
    'class TreeNode {',
    '  constructor(val = 0, left = null, right = null) { this.val = val; this.left = left; this.right = right; }',
    '}',
    'class Node {',
    '  constructor(val = 0, neighbors = [], left = null, right = null, next = null, children = []) {',
    '    this.val = val; this.neighbors = neighbors; this.left = left;',
    '    this.right = right; this.next = next; this.children = children;',
    '  }',
    '}',
    '',
    'function __lcBuildList(vals, pos = null) {',
    '  if (!Array.isArray(vals) || !vals.length) return null;',
    '  const nodes = vals.map((v) => new ListNode(v));',
    '  for (let i = 0; i + 1 < nodes.length; i++) nodes[i].next = nodes[i + 1];',
    '  if (pos !== null && pos !== undefined && pos >= 0 && pos < nodes.length) nodes[nodes.length - 1].next = nodes[pos];',
    '  return nodes[0];',
    '}',
    'function __lcBuildTree(vals) {',
    '  if (!Array.isArray(vals) || !vals.length || vals[0] === null) return null;',
    '  const root = new TreeNode(vals[0]);',
    '  const q = [root]; let i = 1;',
    '  while (q.length && i < vals.length) {',
    '    const node = q.shift();',
    '    if (i < vals.length && vals[i] !== null) { node.left = new TreeNode(vals[i]); q.push(node.left); }',
    '    i++;',
    '    if (i < vals.length && vals[i] !== null) { node.right = new TreeNode(vals[i]); q.push(node.right); }',
    '    i++;',
    '  }',
    '  return root;',
    '}',
    'function __lcBuildGraph(adj) {',
    '  if (!Array.isArray(adj) || !adj.length) return null;',
    '  const nodes = adj.map((_, i) => new Node(i + 1));',
    '  adj.forEach((neigh, i) => { nodes[i].neighbors = (neigh || []).map((j) => nodes[j - 1]).filter(Boolean); });',
    '  return nodes[0];',
    '}',
    'function __lcCoerce(name, value) {',
    '  if (value === null || value === undefined) return value;',
    '  if (Array.isArray(value) && /\\bTreeNode\\b/.test(__lcSource) && /^(root|p|q|root1|root2|subRoot|rootA|rootB)$/i.test(name)) return __lcBuildTree(value);',
    '  if (Array.isArray(value) && /\\bListNode\\b/.test(__lcSource) && /^(head|l1|l2|list1|list2|headA|headB|head1|head2)$/i.test(name)) return __lcBuildList(value, __lcExtra.pos);',
    '  if (Array.isArray(value) && value.length && Array.isArray(value[0]) && /\\bNode\\b/.test(__lcSource) && /^(adjList|graph|node)$/i.test(name)) return __lcBuildGraph(value);',
    '  return value;',
    '}',
    'function __lcToLc(v) {',
    '  if (v === null || v === undefined) return null;',
    '  if (typeof v === "bigint") return v.toString();',
    '  if (typeof v !== "object") return v;',
    '  if (Array.isArray(v)) return v.map(__lcToLc);',
    '  if (v instanceof TreeNode) {',
    '    const out = []; const q = [v];',
    '    while (q.length) { const n = q.shift(); if (!n) { out.push(null); continue; } out.push(n.val); q.push(n.left, n.right); }',
    '    while (out.length && out[out.length - 1] === null) out.pop();',
    '    return out;',
    '  }',
    '  if (v instanceof ListNode) {',
    '    const out = []; let n = v, guard = 0;',
    '    while (n && guard++ < 10000) { out.push(n.val); n = n.next; }',
    '    return out;',
    '  }',
    '  if (v instanceof Node) {',
    '    if (v.neighbors && v.neighbors.length) return v.neighbors.map((n) => n && n.val);',
    '    return v.val;',
    '  }',
    '  if (typeof v.toString === "function" && v.toString !== Object.prototype.toString) {',
    '    const s = v.toString();',
    '    if (!/\\[object /.test(s)) return s;',
    '  }',
    '  try { return JSON.parse(JSON.stringify(v)); } catch { return String(v); }',
    '}',
    '',
  ];

  const invoke = [
    '',
    ';(async () => {',
    '  try {',
    '    let __inst = null;',
    '    let __fn = null;',
    `    const __name = ${JSON.stringify(method)};`,
    '    if (typeof Solution !== "undefined" && Solution) {',
    '      try { __inst = new Solution(); } catch (e) { throw e; }',
    '      if (typeof __inst[__name] === "function") __fn = __inst[__name];',
    '      else if (typeof Solution[__name] === "function") { __fn = Solution[__name]; __inst = Solution; }',
    '    }',
    '    // A top-level `var`/`function` lives in the module scope, not globalThis.',
    `    const __impl = (typeof ${/^[A-Za-z_$][\w$]*$/.test(method) ? method : 'undefined'} === "function") ? ${/^[A-Za-z_$][\w$]*$/.test(method) ? method : 'undefined'} : undefined;`,
    '    if (typeof __fn !== "function" && typeof __impl === "function") { __fn = __impl; __inst = null; }',
    '    if (typeof __fn !== "function") throw new Error("Could not find method \\"" + __name + "\\". Check the selected entry point.");',
    '    const __callArgs = __lcArgs.map((v, i) => __lcCoerce(__lcParams[i] || "", v));',
    '    const __ret = await __fn.apply(__inst, __callArgs);',
    `    process.stdout.write("\\n" + ${JSON.stringify(RESULT_MARKER)} + JSON.stringify({ ok: true, value: __lcToLc(__ret) }) + "\\n");`,
    '    process.exitCode = 0;',
    '  } catch (e) {',
    `    process.stdout.write("\\n" + ${JSON.stringify(RESULT_MARKER)} + JSON.stringify({ ok: false, error: (e && e.stack) ? e.stack : String(e) }) + "\\n");`,
    '    process.exitCode = 1;',
    '  }',
    '})();',
    '',
  ];

  return {
    headerLines: header.length,
    text: header.join('\n') + code + '\n' + invoke.join('\n'),
    userStartLine0: header.length - 1,
  };
}

/**
 * Insert `debugger;` immediately after the selected method's opening brace,
 * keeping every subsequent line at exactly the same line number.
 */
function injectDebugger(code, method) {
  const esc = method.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const findBraceForParen = (startIdx) => {
    // startIdx points at the '(' of the parameter list
    let depth = 0;
    let i = startIdx;
    let inStr = null;
    let inComment = null;
    for (; i < code.length; i++) {
      const c = code[i];
      const n = code[i + 1];
      if (inComment === 'line') { if (c === '\n') inComment = null; continue; }
      if (inComment === 'block') { if (c === '*' && n === '/') { inComment = null; i++; } continue; }
      if (inStr) {
        if (c === '\\') { i++; continue; }
        if (c === inStr) inStr = null;
        continue;
      }
      if (c === '/' && n === '/') { inComment = 'line'; i++; continue; }
      if (c === '/' && n === '*') { inComment = 'block'; i++; continue; }
      if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
      if (c === '(') depth++;
      else if (c === ')') {
        depth--;
        if (depth === 0) {
          // find the next '{' (skip return type annotations / whitespace)
          for (let j = i + 1; j < code.length; j++) {
            if (code[j] === '{') return j;
            if (code[j] === ';') return -1;
          }
          return -1;
        }
      }
    }
    return -1;
  };

  const candidates = [
    new RegExp(`\\b${esc}\\s*\\(`, 'm'),
    new RegExp(`(?:\\.|\\b)${esc}\\s*[:=]\\s*(?:async\\s*)?(?:function\\b[^(]*)?\\(`, 'm'),
    new RegExp(`\\b${esc}\\s*=\\s*(?:async\\s*)?\\(`, 'm'),
  ];

  for (const re of candidates) {
    const m = re.exec(code);
    if (!m) continue;
    const paren = code.indexOf('(', m.index + m[0].length - 1);
    if (paren < 0) continue;
    const brace = findBraceForParen(paren);
    if (brace < 0) continue;
    return code.slice(0, brace + 1) + ' debugger;' + code.slice(brace + 1);
  }
  return null;
}

// ---------------------------------------------------------------------------
// minimal CDP client
// ---------------------------------------------------------------------------
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', (ev) => this._onMessage(ev));
  }

  _onMessage(ev) {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
    } catch {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) {
      const hs = this.handlers.get(msg.method) || [];
      for (const h of hs) {
        try { h(msg.params); } catch { /* handler errors must not kill the client */ }
      }
    }
  }

  on(method, handler) {
    const list = this.handlers.get(method) || [];
    list.push(handler);
    this.handlers.set(method, list);
    return () => {
      const cur = this.handlers.get(method) || [];
      this.handlers.set(method, cur.filter((h) => h !== handler));
    };
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// value formatting
// ---------------------------------------------------------------------------
function previewFromRemote(obj) {
  if (!obj) return '';
  if (obj.type === 'undefined') return 'undefined';
  if (obj.subtype === 'null') return 'null';
  if (obj.type === 'string') return JSON.stringify(obj.value ?? '');
  if (obj.type === 'number' || obj.type === 'boolean' || obj.type === 'bigint') return String(obj.value);
  if (obj.type === 'symbol') return obj.description || 'Symbol()';
  if (obj.type === 'function') {
    const desc = obj.description || '';
    const name = desc.match(/^(?:async\s*)?function\s*\*?\s*([\w$]+)/)?.[1]
      || desc.match(/^([\w$]+)\s*=>/)?.[1]
      || 'anonymous';
    return `\u0192 ${name}()`;
  }
  const p = obj.preview;
  if (p) {
    const props = p.properties || [];
    if (obj.subtype === 'array' || obj.className === 'Array' || Array.isArray(obj.value)) {
      const items = props.map((x) => x.value);
      const more = p.overflow ? ', ...' : '';
      return `[${items.join(', ')}${more}]`;
    }
    if (obj.subtype === 'map' || obj.subtype === 'set') {
      return obj.description || (obj.subtype === 'set' ? 'Set' : 'Map');
    }
    const items = props.filter((x) => x.name !== '__proto__')
      .map((x) => `${x.name}: ${x.value}`);
    const more = p.overflow ? ', ...' : '';
    return `{${items.join(', ')}${more}}`;
  }
  if (obj.description) {
    const d = obj.description;
    if (obj.subtype === 'error') return d.split('\n')[0];
    return d.length > 200 ? d.slice(0, 200) + '…' : d;
  }
  if (obj.type === 'object' && obj.className) return `<${obj.className}>`;
  return String(obj.value ?? obj.type);
}

function kindOfRemote(obj) {
  if (!obj) return 'unknown';
  if (obj.type === 'undefined') return 'undefined';
  if (obj.subtype === 'null') return 'none';
  if (obj.type === 'string') return 'string';
  if (obj.type === 'number' || obj.type === 'bigint') return 'number';
  if (obj.type === 'boolean') return 'bool';
  if (obj.type === 'function') return 'function';
  if (obj.subtype === 'array' || obj.className === 'Array') return 'collection';
  if (obj.subtype === 'map' || obj.subtype === 'set') return 'collection';
  if (obj.subtype === 'error') return 'error';
  return 'object';
}

function describeRemote(obj, name) {
  const hidden = new Set(['__proto__', 'constructor']);
  const d = {
    name,
    type: obj?.subtype || obj?.className || obj?.type || 'unknown',
    value: previewFromRemote(obj),
    kind: kindOfRemote(obj),
  };
  if (obj && obj.objectId && obj.type !== 'string') {
    d.expandable = true;
    d.ref = obj.objectId;
  }
  return d;
}

// ---------------------------------------------------------------------------
// session
// ---------------------------------------------------------------------------
export class JsSession extends SessionBase {
  constructor(cfg) {
    super(cfg);
    this.child = null;
    this.cdp = null;
    this.scripts = new Map();
    this.userScriptId = null;
    this.userStartLine0 = 0;
    this.userLineCount = 0;
    this.userFile = null;
    this.args = cfg.args || [];
    this.params = cfg.params || [];
    this.method = cfg.method || '';
    this.breakpointLines = new Set(cfg.breakpoints || []);
    this.bpIds = [];
    this.rawOut = '';
    this.rawErr = '';
    this.result = null;
    this.exited = false;
    this.startPhase = true;
    this.lastPause = null;
    this.dir = null;
    this.pendingSetBreakpoints = false;
    this.exceptionText = null;
    this.exceptionEvents = new Map();
    this.reasonLabel = 'entry';
    this.standardMode = cfg.executionMode === 'standard';
    this.entryReached = false;
    this.doneInfo = null;
    this.standardFinishTimer = null;
    this.exitWaiters = [];
    this.userFileName = 'solution.js';
    this.typescript = cfg.language === 'typescript';
    this.launchError = null;
  }

  async start() {
    const isTypeScript = this.cfg.language === 'typescript';
    const ext = isTypeScript ? '.ts' : '.js';
    const method = this.method;
    this.userFileName = 'solution' + ext;
    this.dir = await fs.mkdtemp(path.join(os.tmpdir(), 'leetscope-js-'));
    const file = path.join(this.dir, this.userFileName);
    this.userFile = file;
    this.userCodeLines = (this.cfg.code || '').split('\n').length;
    try {
      await this.validateUserSyntax(this.cfg.code || '');
    } catch (e) {
      try { await fs.rm(this.dir, { recursive: true, force: true }); } catch { /* ignore */ }
      throw e;
    }

    let nodeArgs;
    if (this.standardMode) {
      // Standard Mode runs the complete script unchanged. A preload registers
      // completion reporting without shifting any user line numbers.
      await fs.writeFile(file, this.cfg.code || '', 'utf8');
      const preloadFile = path.join(this.dir, 'trace-preload.cjs');
      await fs.writeFile(preloadFile, STANDARD_PRELOAD, 'utf8');
      this.userStartLine0 = 0;
      this.userCodeLines = (this.cfg.code || '').split('\n').length;
      this.userLineCount = this.userCodeLines;
      nodeArgs = [
        '--inspect-brk=127.0.0.1:0',
        '--no-warnings',
        '--stack-size=2000',
        '--require', preloadFile,
        file,
        ...(this.cfg.cliArgs || []).map((a) => String(a)),
      ];
    } else {
      const injected = injectDebugger(this.cfg.code, method);
      if (!injected) {
        const diag = makeDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.INVALID_INPUT,
          errorType: 'EntryPointError',
          message: `Could not locate the body of "${method}". Select a method that has a block body.`,
          file: this.userFileName,
          phase: 'resolve',
        });
        throw attachDiagnostic(new Error(diag.message), {
          diagnostic: diag, diagnostics: [diag], category: diag.category, phase: 'resolve',
        });
      }

      const harness = buildHarness({
        code: injected,
        method,
        args: this.args,
        params: this.params,
        isTypeScript,
      });
      this.userStartLine0 = harness.userStartLine0;
      this.userCodeLines = injected.split('\n').length;
      this.userLineCount = harness.text.split('\n').length;
      await fs.writeFile(file, harness.text, 'utf8');
      nodeArgs = [
        '--inspect-brk=127.0.0.1:0',
        '--no-warnings',
        '--stack-size=2000',
        file,
      ];
    }

    this.child = spawn(process.execPath, nodeArgs, {
      cwd: this.dir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    try {
      if (this.standardMode && typeof this.cfg.stdin === 'string' && this.cfg.stdin.length) {
        this.child.stdin.write(this.cfg.stdin);
      }
      this.child.stdin.end();
    } catch { /* ignore */ }

    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (d) => {
      this.rawOut += d;
      if (this.rawOut.length > 800_000) this.rawOut = this.rawOut.slice(-600_000);
      this.maybeFinishFromStdout();
    });
    this.child.stderr.on('data', (d) => {
      this.rawErr += d;
      if (this.rawErr.length > 200_000) this.rawErr = this.rawErr.slice(-150_000);
    });
    this.child.on('exit', (code, signal) => this.onExit(code, signal));
    this.child.on('error', (e) => {
      const message = `Could not start Node: ${e.message}`;
      const diagnostic = makeDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
        errorType: 'LaunchError',
        message,
        phase: 'start',
      });
      this.launchError = attachDiagnostic(new Error(message), {
        diagnostic, diagnostics: [diagnostic], category: diagnostic.category, phase: 'start',
      });
      this.rejectExitWaiters(this.launchError);
      this.fail(message, {
        code: 'NODE_LAUNCH',
        category: diagnostic.category,
        phase: 'start',
        diagnostic,
        diagnostics: [diagnostic],
      });
    });

    let wsUrl;
    try {
      wsUrl = await this.waitForWsUrl(8000);
      await this.connect(wsUrl);
      await this.runToEntry();
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      if (!err.category) {
        const diag = makeDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.DEBUGGER,
          errorType: 'NodeInspectorError',
          message: err.message,
          phase: 'start',
        });
        err.category = diag.category;
        err.diagnostic = diag;
        err.diagnostics = [diag];
      }
      throw err;
    }
  }

  async validateUserSyntax(code) {
    if (!code.trim()) return;
    let checkCode = code;
    if (this.typescript && typeof Module.stripTypeScriptTypes === 'function') {
      const originalEmit = process.emitWarning;
      process.emitWarning = function suppressedStripWarning(warning, ...args) {
        const type = typeof args[0] === 'string' ? args[0] : args[0]?.type;
        const text = typeof warning === 'string' ? warning : warning?.message;
        if (type === 'ExperimentalWarning' && /stripTypeScriptTypes/i.test(String(text || ''))) return;
        return originalEmit.call(process, warning, ...args);
      };
      try {
        checkCode = Module.stripTypeScriptTypes(code, { mode: 'strip' });
      } catch (e) {
        const stack = String(e.stack || `${e.name || 'SyntaxError'}: ${e.message || e}`);
        const lines = stack.split(/\r?\n/);
        let line = null;
        let column = null;
        const li = lines.findIndex((l) => /^:\d+$/.test(l.trim()));
        if (li >= 0) {
          line = Number.parseInt(lines[li].trim().slice(1), 10);
          for (let j = li + 1; j < Math.min(lines.length, li + 4); j++) {
            const caret = lines[j].match(/^(\s*)\^/);
            if (caret) { column = caret[1].length + 1; break; }
          }
        }
        const message = `SyntaxError: ${e.message || 'Invalid TypeScript syntax'}`;
        const diag = makeDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.SYNTAX,
          errorType: 'SyntaxError',
          message,
          file: this.userFileName,
          line,
          column,
          origin: 'user',
          sourceExcerpt: this.sourceExcerpt(line),
          details: stack.slice(-4000),
          stackTrace: message,
          code: e.code,
          phase: 'compile',
        });
        throw attachDiagnostic(new Error(message), {
          diagnostic: diag, diagnostics: [diag], category: diag.category, phase: 'compile',
          line: diag.line, column: diag.column, file: diag.file,
        });
      } finally {
        process.emitWarning = originalEmit;
      }
    }
    if (typeof Module.stripTypeScriptTypes === 'function' && this.typescript) {
      // fall through to syntax-check the stripped JavaScript below
    }
    try {
      // Parsing only: this never executes user code.
      new vm.Script(checkCode, { filename: this.userFile });
    } catch (e) {
      const message = String(e.message || '');
      const moduleSyntax = /Cannot use import statement outside a module|Unexpected token 'export'|await is only valid/i.test(message);
      if (this.standardMode && moduleSyntax) {
        // Standard Mode runs complete scripts, including Node ESM syntax
        // (static imports/exports, top-level await). vm.Script only parses
        // classic scripts, so validate module syntax with Node's own parser.
        // --check parses without executing user code.
        await fs.writeFile(this.userFile, checkCode, 'utf8');
        const check = spawnSync(process.execPath, ['--check', this.userFile], {
          encoding: 'utf8',
          windowsHide: true,
        });
        if (check.error) throw check.error;
        if (check.status === 0) return;
        const raw = String(check.stderr || check.stdout || `${e.name || 'SyntaxError'}: ${message}`).trim();
        const diag = this.buildJsDiagnostic(raw, { syntax: true, phase: 'compile' });
        throw attachDiagnostic(new Error(diag.message), {
          diagnostic: diag, diagnostics: [diag], category: diag.category, phase: 'compile',
          line: diag.line, column: diag.column, file: diag.file,
        });
      }
      const raw = String(e.stack || `${e.name || 'SyntaxError'}: ${e.message || e}`);
      const diag = this.buildJsDiagnostic(raw, { syntax: true, phase: 'compile' });
      throw attachDiagnostic(new Error(diag.message), {
        diagnostic: diag, diagnostics: [diag], category: diag.category, phase: 'compile',
        line: diag.line, column: diag.column, file: diag.file,
      });
    }
  }

  waitForWsUrl(timeoutMs) {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const timer = setInterval(() => {
        const m = this.rawErr.match(/(ws:\/\/\S+)/);
        if (m) {
          clearInterval(timer);
          resolve(m[1]);
        } else if (this.exited) {
          clearInterval(timer);
          reject(new Error(this.cleanError() || 'Node exited before the debugger attached.'));
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(timer);
          reject(new Error('Timed out waiting for the Node inspector to start.'));
        }
      }, 40);
    });
  }

  async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out connecting to the Node inspector.')), 8000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Could not connect to the Node inspector.')); });
    });
    this.cdp = new Cdp(ws);

    this.cdp.on('Debugger.scriptParsed', (p) => {
      this.scripts.set(p.scriptId, p.url);
    });
    this.cdp.on('Debugger.paused', (p) => this.onPaused(p));
    this.cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails;
      const text = d?.exception?.description || d?.text || 'Runtime exception';
      if (d?.exceptionId != null) this.exceptionEvents.set(d.exceptionId, text);
      this.exceptionText = text;
    });
    this.cdp.on('Runtime.exceptionRevoked', (p) => {
      if (p?.exceptionId != null) this.exceptionEvents.delete(p.exceptionId);
      const remaining = [...this.exceptionEvents.values()];
      this.exceptionText = remaining.length ? remaining[remaining.length - 1] : null;
    });

    await this.cdp.send('Runtime.enable');
    await this.cdp.send('Debugger.enable');
    try {
      await this.cdp.send('Debugger.setBlackboxPatterns', {
        patterns: ['^node:', '^internal/', 'node_modules'],
      });
    } catch { /* older Node */ }
  }

  isUserScriptUrl(url) {
    if (!url || !this.userFile) return false;
    try {
      let resolved = url;
      if (/^file:\/\//i.test(resolved)) resolved = fileURLToPath(resolved);
      return path.resolve(resolved) === path.resolve(this.userFile);
    } catch {
      return false;
    }
  }

  async runToEntry() {
    const firstPause = this.waitForEvent('Debugger.paused', 12000);
    await this.cdp.send('Runtime.runIfWaitingForDebugger');
    let ev = await firstPause;
    if (this.standardMode) {
      // --inspect-brk pauses at the first executable line of the top-level
      // script, which is the real entry point for a standard program.
      const top = ev.callFrames?.[0];
      let url = this.scripts.get(top?.location?.scriptId) || top?.url || '';
      if (!this.isUserScriptUrl(url)) {
        // Some Node versions pause in bootstrap code first. Resume once and
        // accept the user-script pause; a syntax error rejects via onExit.
        const nextPause = this.waitForEvent('Debugger.paused', 12000);
        await this.cdp.send('Debugger.resume');
        ev = await nextPause;
      }
    } else {
      const entryPause = this.waitForEvent('Debugger.paused', 12000);
      await this.cdp.send('Debugger.resume');
      ev = await entryPause;
    }

    this.startPhase = false;
    this.entryReached = true;
    this.userScriptId = ev.callFrames[0]?.location?.scriptId || null;
    this.reasonLabel = 'entry';
    const state = await this.buildState(ev, 'entry');
    this.emit(state);
  }

  waitForEvent(name, timeoutMs) {
    return new Promise((resolve, reject) => {
      let done = false;
      const cleanup = () => {
        clearTimeout(timer);
        off();
        const i = this.exitWaiters.indexOf(onExit);
        if (i >= 0) this.exitWaiters.splice(i, 1);
      };
      const onExit = (err) => {
        if (done) return;
        done = true;
        cleanup();
        reject(err);
      };
      const off = this.cdp.on(name, (p) => {
        if (done) return;
        done = true;
        cleanup();
        resolve(p);
      });
      this.exitWaiters.push(onExit);
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        const error = new Error('Timed out waiting for the program to reach the selected entry point.');
        const diag = makeDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.TIMEOUT,
          errorType: 'TimeoutError',
          message: error.message,
          phase: 'startup',
        });
        attachDiagnostic(error, { diagnostic: diag, diagnostics: [diag], category: diag.category, phase: 'startup' });
        reject(error);
      }, timeoutMs);
    });
  }

  rejectExitWaiters(err) {
    const waiters = this.exitWaiters.splice(0);
    for (const reject of waiters) {
      try { reject(err); } catch { /* ignore */ }
    }
  }

  onPaused(ev) {
    if (this.startPhase) return;
    const top = ev.callFrames[0];
    const hit = ev.hitBreakpoints && ev.hitBreakpoints.length;
    let reason = 'step';
    if (hit) reason = 'breakpoint';
    if (ev.reason === 'exception' || ev.reason === 'promiseRejection') reason = 'exception';
    if (ev.reason === 'other' && !hit && this.lastPause === 'entry') reason = 'entry';

    this.lastPause = top?.location?.lineNumber ?? null;
    this.buildState(ev, reason).then((state) => {
      if (reason === 'exception') {
        const raw = this.exceptionText
          || ev.data?.description
          || (ev.data ? previewFromRemote(ev.data) : '')
          || 'Runtime exception';
        const diag = this.buildJsDiagnostic(raw, { syntax: false, phase: 'runtime' });
        state.error = {
          message: diag.message,
          traceback: diag.stackTrace || diag.details || raw,
          type: diag.errorType,
          errorType: diag.errorType,
          category: diag.category,
          file: diag.file,
          line: diag.line,
          column: diag.column,
          origin: diag.origin,
          sourceExcerpt: diag.sourceExcerpt,
          details: diag.details,
          stackTrace: diag.stackTrace,
          diagnostic: diag,
          diagnostics: [diag],
        };
        state.diagnostic = diag;
        state.diagnostics = [diag];
        state.category = diag.category;
        if (diag.line != null) state.line = diag.line;
      }
      this.emit(state);
    }).catch((e) => {
      this.fail(`Failed to read debugger state: ${e.message}`);
    });
  }

  async buildState(ev, reason) {
    const frames = [];
    const scripts = this.scripts;
    for (let i = 0; i < Math.min(ev.callFrames.length, 30); i++) {
      const f = ev.callFrames[i];
      const mapped = this.mapLine(f.location.lineNumber);
      const sameScript = f.location.scriptId === this.userScriptId;
      const inUserCode = mapped >= 1 && mapped <= this.userCodeLines;
      frames.push({
        id: String(i),
        name: f.functionName || (i === 0 ? '<entry>' : '<anonymous>'),
        line: mapped,
        depth: i,
        user: sameScript && inUserCode,
        url: scripts.get(f.location.scriptId) || '',
      });
    }

    const scopes = [];
    const top = ev.callFrames[0];
    this.frameId = top?.callFrameId || null;
    if (top) {
      const seenNames = new Set();
      for (const sc of top.scopeChain) {
        if (!sc.object?.objectId) continue;
        if (sc.type === 'global' || sc.type === 'with') continue;
        let props;
        try {
          props = await this.cdp.send('Runtime.getProperties', {
            objectId: sc.object.objectId,
            ownProperties: true,
            generatePreview: true,
          });
        } catch {
          continue;
        }
        const variables = [];
        for (const p of props.result || []) {
          if (!p.value) continue;
          if (p.name === '__proto__' || p.name === 'constructor') continue;
          if (isInternalJsName(p.name)) continue;
          if (p.name === 'this') {
            // LeetCode-style functions are called without a meaningful receiver.
            if (p.value.type === 'undefined' || p.value.subtype === 'null') continue;
          }
          const key = `${sc.type}:${p.name}`;
          if (seenNames.has(key)) continue;
          seenNames.add(key);
          variables.push(describeRemote(p.value, p.name));
        }
        if (variables.length) {
          scopes.push({
            name: sc.type === 'local' ? 'Locals' : sc.type === 'closure' ? 'Closure' : sc.type === 'block' ? 'Block' : sc.type,
            variables,
          });
        }
      }
    }

    const state = {
      status: 'paused',
      reason,
      line: top ? this.mapLine(top.location.lineNumber) : null,
      frames,
      scopes,
      stdout: this.cleanStdout(),
      stderr: this.cleanError(),
      elapsedMs: Date.now() - this.startedAt,
      runtime: isNaN(top?.location?.lineNumber) ? null : undefined,
    };
    delete state.runtime;
    return state;
  }

  mapLine(line0) {
    if (typeof line0 !== 'number') return null;
    return line0 - this.userStartLine0 + 1;
  }

  cleanStdout() {
    if (this.standardMode) {
      const idx = this.rawOut.lastIndexOf(DONE_MARKER);
      return idx >= 0 ? this.rawOut.slice(0, idx) : this.rawOut;
    }
    const idx = this.rawOut.indexOf(RESULT_MARKER);
    const out = idx >= 0 ? this.rawOut.slice(0, idx) : this.rawOut;
    return out.replace(/^\n/, '');
  }

  cleanError() {
    const raw = String(this.rawErr || '').replace(/\r\n/g, '\n');
    const isDebuggerNoise = (line) => {
      const trimmed = line.trim();
      return /^Debugger listening on ws:\/\/\S+$/.test(trimmed)
        || /^For help, see: https:\/\/nodejs\.org\/\S*debugging$/.test(trimmed)
        || trimmed === 'Debugger attached.'
        || trimmed === 'Waiting for the debugger to disconnect...';
    };
    return raw.split('\n').filter((line) => !isDebuggerNoise(line)).join('\n');
  }

  sourceExcerpt(line) {
    if (!line || line < 1) return null;
    const lines = String(this.cfg.code || '').split(/\r?\n/);
    const text = lines[line - 1];
    if (text == null) return null;
    return text.length > 500 ? text.slice(0, 500) : text;
  }

  parseUserLocation(text) {
    const raw = String(text || '').replace(/\r/g, '');
    const lines = raw.split('\n');
    // V8 stack frames carry line and column directly.
    for (const line of lines) {
      const m = line.match(/^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/);
      if (!m) continue;
      const [, , file, lineText, colText] = m;
      let resolved = file;
      try {
        if (/^file:\/\//i.test(resolved)) resolved = fileURLToPath(resolved);
      } catch {
        continue;
      }
      if (!this.userFile || path.resolve(resolved) !== path.resolve(this.userFile)) continue;
      const genLine = Number.parseInt(lineText, 10);
      const userLine = genLine - this.userStartLine0;
      if (!(userLine >= 1 && userLine <= this.userCodeLines)) continue;
      const col = Number.parseInt(colText, 10);
      return { line: userLine, column: Number.isInteger(col) && col > 0 ? col : null };
    }
    // Syntax errors point at `file:line` and then draw a caret line.
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].trim().match(/^(.+?\.[cm]?[jt]sx?):(\d+)$/);
      if (!m) continue;
      let resolved = m[1];
      try {
        if (/^file:\/\//i.test(resolved)) resolved = fileURLToPath(resolved);
      } catch { /* ignore */ }
      if (!this.userFile || path.resolve(resolved) !== path.resolve(this.userFile)) continue;
      const genLine = Number.parseInt(m[2], 10);
      const userLine = genLine - this.userStartLine0;
      if (!(userLine >= 1 && userLine <= this.userCodeLines)) continue;
      let column = null;
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
        const caret = lines[j].match(/^(\s*)\^/);
        if (caret) {
          column = caret[1].length + 1;
          break;
        }
      }
      return { line: userLine, column };
    }
    return { line: null, column: null };
  }

  buildJsDiagnostic(textInput, opts = {}) {
    const raw = String(textInput || '').replace(/\r/g, '');
    const lines = raw.split('\n');
    let header = lines.find((l) => /^[A-Za-z_$][\w$]*(?:Error|Exception)\b/.test(l.trim()))?.trim()
      || lines.find((l) => /^[A-Za-z_$][\w$]*(?:Error|Exception):/.test(l.trim()))?.trim()
      || firstMeaningfulLine(raw);
    let errorType = header.match(/^([A-Za-z_$][\w$]*(?:Error|Exception))\b/)?.[1] || 'Error';
    const loc = this.parseUserLocation(raw);
    const category = opts.syntax ? DIAGNOSTIC_CATEGORIES.SYNTAX : DIAGNOSTIC_CATEGORIES.RUNTIME;
    const formatted = this.formatUserStack(raw);
    const diag = makeDiagnostic({
      category,
      errorType,
      message: header,
      file: this.userFileName,
      line: loc.line,
      column: loc.column,
      origin: 'user',
      sourceExcerpt: this.sourceExcerpt(loc.line),
      details: raw.slice(-8000),
      stackTrace: formatted,
      phase: opts.phase || 'runtime',
    });
    return diag;
  }

  /**
   * Turn Node's generated-file stack into user-facing frames. The harness
   * prepends lines and appends invocation code, so filter to the generated
   * solution file and remap line numbers back to the editor.
   */
  formatUserStack(text) {
    if (!text) return 'Unknown error';
    const lines = String(text).replace(/\r/g, '').split('\n');
    const head = lines.find((l) => /^(?:[A-Za-z_$][\w$]*)?Error\b.*:/.test(l.trim()))
      || lines.find((l) => /^\s*at\s+/.test(l) === false && l.trim())
      || 'Runtime error';
    const out = [head.trim()];
    const seen = new Set();
    for (const line of lines) {
      const m = line.match(/^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/);
      if (!m) continue;
      const [, rawName, file, lineText, col] = m;
      if (!this.userFile) continue;
      let resolved = file;
      try {
        if (/^file:\/\//i.test(resolved)) resolved = fileURLToPath(resolved);
      } catch { continue; }
      if (path.resolve(resolved) !== path.resolve(this.userFile)) continue;
      const userLine = Number.parseInt(lineText, 10) - this.userStartLine0;
      if (!(userLine >= 1 && userLine <= this.userCodeLines)) continue;
      const name = (rawName || '<anonymous>').replace(/^Object\./, '');
      const key = `${name}:${userLine}:${col}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`    at ${name} (${path.basename(this.userFile)}:${userLine}:${col})`);
    }
    return out.length > 1 ? out.join('\n') : out[0];
  }

  parseResult() {
    if (this.result) return this.result;
    const idx = this.rawOut.indexOf(RESULT_MARKER);
    if (idx < 0) return null;
    const after = this.rawOut.slice(idx + RESULT_MARKER.length);
    const nl = after.indexOf('\n');
    const json = nl >= 0 ? after.slice(0, nl) : after;
    try {
      this.result = JSON.parse(json);
    } catch {
      this.result = { ok: false, error: 'Could not parse the program result.' };
    }
    return this.result;
  }

  /**
   * Node keeps the process alive after the script ends while an inspector
   * client is attached ("Waiting for the debugger to disconnect..."), so the
   * child 'exit' event may never fire on its own. We instead watch stdout for
   * the complete result record, finalize the session, and then disconnect the
   * inspector so the child can exit naturally.
   */
  parseDoneRecord() {
    const idx = this.rawOut.lastIndexOf(DONE_MARKER);
    if (idx < 0) return null;
    const after = this.rawOut.slice(idx + DONE_MARKER.length);
    const nl = after.indexOf('\n');
    if (nl < 0) return null;
    try {
      const parsed = JSON.parse(after.slice(0, nl));
      return parsed && typeof parsed === 'object' ? parsed : { exitCode: 0 };
    } catch {
      return { exitCode: 0 };
    }
  }

  scheduleStandardFinalize(delay = 60) {
    if (this.finishedEmitted || this.disposed || this.standardFinishTimer) return;
    this.standardFinishTimer = setTimeout(() => {
      this.standardFinishTimer = null;
      if (!this.finishedEmitted && !this.disposed) {
        this.finalizeStandard(this.child?.exitCode ?? null);
      }
    }, delay);
    this.standardFinishTimer.unref?.();
  }

  maybeFinishFromStdout() {
    if (this.finishedEmitted || this.disposed) return;
    if (this.standardMode) {
      if (this.startPhase || this.parseDoneRecord() == null) return;
      this.scheduleStandardFinalize(60);
      return;
    }
    const idx = this.rawOut.indexOf(RESULT_MARKER);
    if (idx < 0) return;
    const after = this.rawOut.slice(idx + RESULT_MARKER.length);
    if (after.indexOf('\n') < 0) return; // record not fully flushed yet
    this.finalize(null);
    // Disconnect so the child is allowed to terminate; kill as a fallback for
    // user code that leaves timers/handles running.
    try { this.cdp?.close(); } catch { /* ignore */ }
    setTimeout(() => {
      try { if (this.child && this.child.exitCode === null) this.child.kill('SIGKILL'); } catch { /* ignore */ }
    }, 300).unref?.();
  }

  async onExit(code) {
    this.exited = true;
    if (this.startPhase) {
      const raw = this.cleanError() || this.exceptionText
        || `The program exited with code ${code} before reaching the entry point.`;
      const syntax = /SyntaxError|Unexpected token|Missing initializer|Unexpected end of input|Unterminated/i.test(raw);
      const diag = this.buildJsDiagnostic(raw, { syntax, phase: 'startup' });
      const error = attachDiagnostic(new Error(diag.message), {
        diagnostic: diag,
        diagnostics: [diag],
        category: diag.category,
        phase: diag.phase,
        line: diag.line,
        column: diag.column,
        file: diag.file,
      });
      this.rejectExitWaiters(error);
      return;
    }
    // Give the pause handler / stdout marker a moment to win the race.
    await new Promise((r) => setTimeout(r, 45));
    if (this.disposed || this.finishedEmitted) return;
    if (this.standardMode) this.finalizeStandard(code);
    else this.finalize(code);
  }

  finalize(code) {
    if (this.finishedEmitted || this.disposed) return;
    this.finishedEmitted = true;
    const res = this.parseResult();
    if (res && res.ok) {
      this.emit({
        status: 'finished',
        reason: 'finished',
        line: null,
        frames: [],
        scopes: [],
        stdout: this.cleanStdout(),
        stderr: this.cleanError(),
        result: { value: res.value, lc: res.value },
        elapsedMs: Date.now() - this.startedAt,
        exitCode: code ?? 0,
      });
      return;
    }
    const errorText = res && res.error ? res.error : this.cleanError() || this.exceptionText || `Process exited with code ${code}.`;
    const syntax = !this.entryReached && /SyntaxError|Unexpected token|Unexpected end of input|Unterminated/i.test(errorText);
    const diag = this.buildJsDiagnostic(errorText, { syntax, phase: syntax ? 'compile' : 'runtime' });
    this.emit({
      status: 'error',
      reason: 'error',
      line: diag.line,
      column: diag.column,
      frames: [],
      scopes: [],
      stdout: this.cleanStdout(),
      stderr: this.cleanError(),
      category: diag.category,
      diagnostic: diag,
      diagnostics: [diag],
      exitCode: code,
      error: {
        message: diag.message,
        traceback: diag.stackTrace || diag.details || errorText,
        type: diag.errorType,
        errorType: diag.errorType,
        phase: diag.phase,
        category: diag.category,
        file: diag.file,
        line: diag.line,
        column: diag.column,
        origin: diag.origin,
        sourceExcerpt: diag.sourceExcerpt,
        details: diag.details,
        stackTrace: diag.stackTrace,
        diagnostic: diag,
        diagnostics: [diag],
      },
      elapsedMs: Date.now() - this.startedAt,
    });
  }

  finalizeStandard(code) {
    if (this.finishedEmitted || this.disposed) return;
    this.finishedEmitted = true;
    const done = this.parseDoneRecord();
    const exitCode = done && Number.isInteger(done.exitCode)
      ? done.exitCode
      : (Number.isInteger(code) ? code : null);
    const stdout = this.cleanStdout();
    const stderr = this.cleanError();
    const realizedCode = exitCode == null ? 0 : exitCode;
    // A non-zero exit is an error only when Node reported an uncaught
    // exception. An explicit process.exit(2) is an exit outcome.
    const hasException = !!this.exceptionText;
    if (realizedCode === 0 || !hasException) {
      this.emit({
        status: 'finished',
        reason: 'finished',
        line: null,
        frames: [],
        scopes: [],
        stdout,
        stderr,
        result: null,
        exitCode: realizedCode,
        elapsedMs: Date.now() - this.startedAt,
      });
    } else {
      const exception = this.exceptionText || '';
      const raw = (exception && exception.includes(this.userFileName))
        ? exception
        : (stderr || exception || `Process exited with code ${realizedCode}.`);
      const syntax = !this.entryReached && /SyntaxError|Unexpected token|Unexpected end of input|Unterminated/i.test(raw);
      const diag = this.buildJsDiagnostic(raw, { syntax, phase: syntax ? 'compile' : 'runtime' });
      this.emit({
        status: 'error',
        reason: 'error',
        line: diag.line,
        column: diag.column,
        frames: [],
        scopes: [],
        stdout,
        stderr,
        exitCode: realizedCode,
        category: diag.category,
        diagnostic: diag,
        diagnostics: [diag],
        error: {
          message: diag.message,
          traceback: diag.stackTrace || diag.details || raw,
          type: diag.errorType,
          errorType: diag.errorType,
          phase: diag.phase,
          category: diag.category,
          file: diag.file,
          line: diag.line,
          column: diag.column,
          origin: diag.origin,
          sourceExcerpt: diag.sourceExcerpt,
          details: diag.details,
          stackTrace: diag.stackTrace,
          diagnostic: diag,
          diagnostics: [diag],
        },
        elapsedMs: Date.now() - this.startedAt,
      });
    }
    try { this.cdp?.close(); } catch { /* ignore */ }
    setTimeout(() => {
      try { if (this.child && this.child.exitCode === null) this.child.kill('SIGKILL'); } catch { /* ignore */ }
    }, 400).unref?.();
  }

  async command(action, params = {}) {
    if (!this.cdp) throw new Error('Debugger is not ready.');
    if (this.exited && action !== 'dispose') {
      throw new Error('The program has already finished. Restart to debug again.');
    }
    switch (action) {
      case 'step': {
        const mode = params.mode || 'over';
        const method = mode === 'into' ? 'Debugger.stepInto' : mode === 'out' ? 'Debugger.stepOut' : 'Debugger.stepOver';
        await this.cdp.send(method, {});
        return this.nextState(20000);
      }
      case 'resume': {
        await this.cdp.send('Debugger.resume');
        return this.nextState(30000);
      }
      case 'pause':
        await this.cdp.send('Debugger.pause');
        return this.nextState(5000);
      case 'snapshot':
        return this.nextState(1000).catch(() => ({
          status: 'paused', line: null, frames: [], scopes: [], stdout: this.cleanStdout(),
        }));
      default:
        throw new Error(`Unknown action: ${action}`);
    }
  }

  async setBreakpoints(lines) {
    this.breakpointLines = new Set(lines || []);
    if (!this.cdp || !this.userScriptId) return { ok: true, pending: true };
    for (const id of this.bpIds) {
      try { await this.cdp.send('Debugger.removeBreakpoint', { breakpointId: id }); } catch { /* ignore */ }
    }
    this.bpIds = [];
    const applied = [];
    for (const line of this.breakpointLines) {
      const line0 = this.userStartLine0 + line - 1;
      try {
        const possible = await this.cdp.send('Debugger.getPossibleBreakpoints', {
          start: { scriptId: this.userScriptId, lineNumber: line0, columnNumber: 0 },
          end: { scriptId: this.userScriptId, lineNumber: line0 + 1, columnNumber: 0 },
          restrictToFunction: false,
        });
        const loc = (possible.locations || [])[0];
        if (!loc) continue;
        const bp = await this.cdp.send('Debugger.setBreakpoint', {
          location: { scriptId: loc.scriptId, lineNumber: loc.lineNumber, columnNumber: loc.columnNumber },
        });
        this.bpIds.push(bp.breakpointId);
        applied.push(line);
      } catch { /* line has no code */ }
    }
    return { ok: true, applied };
  }

  async expand(ref) {
    if (!this.cdp) return { children: [] };
    const props = await this.cdp.send('Runtime.getProperties', {
      objectId: ref,
      ownProperties: true,
      generatePreview: true,
    });
    const children = [];
    const obj = props.internalProperties?.find((p) => p.name === '[[Target]]');
    for (const p of props.result || []) {
      if (!p.value) continue;
      if (p.name === '__proto__' || p.name === 'constructor') continue;
      if (p.name === 'length' && p.value.type === 'number') continue;
      if (p.name === '[[Entries]]') {
        if (p.value.objectId) {
          const inner = await this.cdp.send('Runtime.getProperties', {
            objectId: p.value.objectId,
            ownProperties: true,
            generatePreview: true,
          });
          for (const q of inner.result || []) {
            if (q.value) children.push(describeRemote(q.value, q.name));
          }
        }
        continue;
      }
      children.push(describeRemote(p.value, p.name));
    }
    return { children };
  }

  async evaluate(expr) {
    if (!this.cdp || this.lastPause === null) return { ok: false, error: 'Not paused.' };
    const res = await this.cdp.send('Debugger.evaluateOnCallFrame', {
      callFrameId: this.frameId || undefined,
      expression: expr,
      generatePreview: true,
      silent: true,
    }).catch((e) => ({ __error: e.message }));
    if (res.__error) return { ok: false, error: res.__error };
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      return { ok: false, error: d.exception?.description || d.text || 'Evaluation failed' };
    }
    return { ok: true, value: describeRemote(res.result, expr) };
  }

  async currentFrameId() {
    // callFrameId is required for eval; stash it whenever we pause.
    return this.frameId;
  }

  async dispose() {
    await super.dispose();
    try { this.cdp?.close(); } catch { /* ignore */ }
    try {
      if (this.child && !this.exited) {
        this.child.kill('SIGKILL');
      }
    } catch { /* ignore */ }
    try {
      if (this.dir) await fs.rm(this.dir, { recursive: true, force: true });
    } catch { /* ignore */ }
  }
}

function firstMeaningfulLine(text) {
  if (!text) return 'Unknown error';
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => !/^(Error|TypeError|ReferenceError|RangeError|SyntaxError):?$/.test(l)) || lines[0];
  return line.length > 500 ? line.slice(0, 500) + '…' : line;
}
