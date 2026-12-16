/**
 * Execution-mode and entry-point planning.
 *
 * Both LeetCode Mode and Standard Mode use the same language adapters and
 * snapshot protocol. This module only decides what the adapter should execute.
 */
import { scanMethods } from './languages.js';

export const EXECUTION_MODES = Object.freeze(['leetcode', 'standard']);

export function normalizeExecutionMode(value) {
  return value === 'standard' ? 'standard' : 'leetcode';
}

/** Replace comments and string/char contents with spaces while keeping indexes/newlines. */
export function maskCode(code, language = '') {
  const text = String(code || '');
  let out = '';
  let i = 0;
  let state = null; // line, block, single, double, template, backtick
  const hashComments = language === 'python3';
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (state === 'line') {
      if (c === '\n') { state = null; out += '\n'; }
      else out += ' ';
      i++;
      continue;
    }
    if (state === 'block') {
      if (c === '*' && n === '/') { state = null; out += '  '; i += 2; continue; }
      out += c === '\n' ? '\n' : ' ';
      i++;
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'backtick') {
      const close = state === 'single' ? "'" : state === 'double' ? '"' : '`';
      if (c === '\\') {
        out += n === '\n' ? ' \n' : '  ';
        i += 2;
        continue;
      }
      if (c === close) { state = null; out += ' '; i++; continue; }
      out += c === '\n' && state !== 'backtick' ? '\n' : ' ';
      i++;
      continue;
    }
    if (c === '/' && n === '/') { state = 'line'; out += '  '; i += 2; continue; }
    if (c === '/' && n === '*') { state = 'block'; out += '  '; i += 2; continue; }
    if (hashComments && c === '#') { state = 'line'; out += ' '; i++; continue; }
    if (c === "'") {
      // In Java/JS a single quote starts a char/string. In Python it is a string.
      state = 'single'; out += ' '; i++; continue;
    }
    if (c === '"') { state = 'double'; out += ' '; i++; continue; }
    if (c === '`' && language !== 'python3') { state = 'backtick'; out += ' '; i++; continue; }
    out += c;
    i++;
  }
  return out;
}

export function bracePairs(masked) {
  const stack = [];
  const pairs = new Map();
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === '{') stack.push(i);
    else if (c === '}' && stack.length) {
      const open = stack.pop();
      pairs.set(open, i);
    }
  }
  return pairs;
}

export function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') line++;
  return line;
}

function findJavaTopClasses(code) {
  const masked = maskCode(code, 'java');
  const pairs = bracePairs(masked);
  const classes = [];
  const re = /\b((?:(?:public|abstract|final|sealed|non-sealed|strictfp)\s+)*)(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g;
  let depth = 0;
  let lastIndex = 0;
  let m;
  while ((m = re.exec(masked))) {
    // Compute brace depth at this position.
    for (let i = lastIndex; i < m.index; i++) {
      if (masked[i] === '{') depth++;
      else if (masked[i] === '}') depth = Math.max(0, depth - 1);
    }
    lastIndex = m.index;
    if (depth !== 0) continue;
    const open = masked.indexOf('{', re.lastIndex);
    if (open < 0) continue;
    const close = pairs.get(open) ?? masked.length;
    const modifiers = m[1] || '';
    classes.push({
      name: m[3],
      kind: m[2],
      isPublic: /\bpublic\b/.test(modifiers),
      start: m.index,
      open,
      close,
      line: lineNumberAt(code, m.index),
    });
  }
  return classes;
}

const JAVA_MAIN_RE = /\bvoid\s+main\s*\(\s*(?:final\s+)?String\s*(?:\[\s*\]\s*([A-Za-z_$][\w$]*)|([A-Za-z_$][\w$]*)\s*\[\s*\])\s*\)\s*(?:throws\s+[\w.,\s<>?]+)?\s*\{/g;

function findJavaMain(code, classes) {
  const masked = maskCode(code, 'java');
  for (const cls of classes) {
    const body = masked.slice(cls.open + 1, cls.close);
    JAVA_MAIN_RE.lastIndex = 0;
    let m;
    while ((m = JAVA_MAIN_RE.exec(body))) {
      const before = masked.slice(cls.open + 1, cls.open + 1 + m.index);
      // Look back to the previous statement boundary for the modifier list.
      const boundary = Math.max(before.lastIndexOf(';'), before.lastIndexOf('}'), before.lastIndexOf('{'));
      const mods = before.slice(boundary + 1);
      if (!/\bpublic\b/.test(mods) || !/\bstatic\b/.test(mods)) continue;
      const abs = cls.open + 1 + m.index;
      return {
        className: cls.name,
        method: 'main',
        line: lineNumberAt(code, abs),
      };
    }
  }
  return null;
}

export function detectJavaProgram(code) {
  const classes = findJavaTopClasses(code);
  const main = findJavaMain(code, classes);
  const publicClass = classes.find((c) => c.isPublic && c.kind === 'class') || classes.find((c) => c.isPublic);
  const masked = maskCode(code, 'java');
  const pkg = masked.match(/\bpackage\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*;/);
  const packageName = pkg ? pkg[1] : '';
  const userClasses = classes.map((c) => c.name);
  if (!main) return { ok: false, classes, publicClass, packageName, userClasses };
  const fileName = publicClass ? `${publicClass.name}.java` : `${main.className}.java`;
  const launchClass = packageName ? `${packageName}.${main.className}` : main.className;
  return {
    ok: true,
    kind: 'main',
    className: main.className,
    launchClass,
    fileName,
    packageName,
    entryLine: main.line,
    publicClass: publicClass?.name || null,
    userClasses: Array.from(new Set([...userClasses, main.className])),
  };
}

function firstExecutablePythonLine(code) {
  const lines = String(code || '').split(/\r?\n/);
  let inDoc = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (!inDoc && (t.startsWith('"""') || t.startsWith("'''"))) {
      const q = t.slice(0, 3);
      if (t.length < 6 || !t.endsWith(q)) inDoc = true;
      continue;
    }
    if (inDoc) {
      if (t.includes('"""') || t.includes("'''")) inDoc = false;
      continue;
    }
    if (t.startsWith('#')) continue;
    if (/^(?:import|from)\b/.test(t)) continue;
    if (/^(?:async\s+)?def\b/.test(t) || /^class\b/.test(t)) return i + 1;
    if (/^if\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(t)) return i + 1;
    return i + 1;
  }
  return 1;
}

export function resolveExecutionPlan(languageId, modeInput, code, options = {}) {
  const mode = normalizeExecutionMode(modeInput);
  const source = String(code || '');
  if (mode === 'standard') {
    if (languageId === 'java') {
      const java = detectJavaProgram(source);
      if (!java.ok) {
        return {
          ok: false,
          mode,
          language: languageId,
          reason: 'No conventional Java entry point found. Define `public static void main(String[] args)` or `public static void main(String args[])` in a class.',
        };
      }
      return { ok: true, mode, language: languageId, ...java };
    }
    if (languageId === 'python3') {
      return {
        ok: true,
        mode,
        language: languageId,
        kind: 'script',
        entryLine: firstExecutablePythonLine(source),
        entryLabel: 'top-level script / __main__',
      };
    }
    if (languageId === 'javascript' || languageId === 'typescript') {
      return {
        ok: true,
        mode,
        language: languageId,
        kind: 'script',
        entryLine: 1,
        entryLabel: 'top-level script',
      };
    }
    return {
      ok: false,
      mode,
      language: languageId,
      reason: `${languageId} does not have a debugger engine in this build.`,
    };
  }

  const scan = scanMethods(languageId, source);
  const method = options.method || appFirstMethod(scan.methods);
  if (!method) {
    return {
      ok: false,
      mode,
      language: languageId,
      reason: 'Could not find an entry method. Define a `class Solution` method or a top-level function.',
      methods: scan.methods,
      className: scan.className,
    };
  }
  const found = scan.methods.find((m) => m.name === method) || null;
  if (!found) {
    return {
      ok: false,
      mode,
      language: languageId,
      reason: `Could not find method "${method}" in the current code.`,
      methods: scan.methods,
      className: scan.className,
    };
  }
  return {
    ok: true,
    mode,
    language: languageId,
    kind: 'method',
    method: found.name,
    params: found.params || [],
    methods: scan.methods,
    className: scan.className,
    entryLabel: `${scan.className ? scan.className + '.' : ''}${found.name}()`,
  };
}

function appFirstMethod(methods) {
  return methods?.[0]?.name || '';
}

function splitTopLevel(text, separator = ',') {
  const out = [];
  let depth = 0;
  let quote = null;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (quote) {
      cur += c;
      if (c === '\\') { if (n != null) { cur += n; i++; } continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; cur += c; continue; }
    if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth = Math.max(0, depth - 1);
    if (c === separator && depth === 0) {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cur.trim() || out.length) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

function extractParenContent(code, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return code.slice(openIndex + 1, i);
    }
  }
  return '';
}

function findSignatureOpen(code, name) {
  const patterns = [
    new RegExp(`\\bdef\\s+${escapeRe(name)}\\s*\\(`),
    new RegExp(`\\b${escapeRe(name)}\\s*\\(`),
  ];
  for (const re of patterns) {
    const m = re.exec(code);
    if (m) return code.indexOf('(', m.index);
  }
  return -1;
}

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extract rich parameter/type metadata for the resolved LeetCode method.
 * Missing annotations stay missing; callers must not guess.
 */
export function describeLeetCodeSignature(language, code, method, params = []) {
  const source = String(code || '');
  const names = params.map((p) => p?.name).filter(Boolean);
  if (!method) return { params: [], returnType: null };
  let open = -1;
  if (language === 'python3') {
    const re = new RegExp(`\\bdef\\s+${escapeRe(method)}\\s*\\(`);
    const m = re.exec(source);
    if (m) open = source.indexOf('(', m.index);
  } else {
    // Prefer a declaration containing the selected method name and its params.
    open = findSignatureOpen(source, method);
  }
  if (open < 0) return { params: names.map((name) => ({ name, rawType: null })), returnType: null };
  const paren = extractParenContent(source, open);
  const rawParts = splitTopLevel(paren, ',');
  const described = [];
  for (const part of rawParts) {
    if (language === 'python3') {
      const cleaned = part.trim();
      const colon = topLevelColon(cleaned);
      const left = colon >= 0 ? cleaned.slice(0, colon).trim() : cleaned.split('=')[0].trim();
      const name = left.replace(/^\*+/, '').trim();
      if (!name || name === 'self' || name === 'cls') continue;
      const after = colon >= 0 ? cleaned.slice(colon + 1) : '';
      const rawType = (after ? after.split('=')[0] : '').trim() || null;
      described.push({ name, rawType });
    } else {
      const cleaned = part.trim();
      if (!cleaned) continue;
      if (language === 'javascript' || language === 'typescript') {
        const colon = topLevelColon(cleaned);
        const left = colon >= 0 ? cleaned.slice(0, colon) : cleaned;
        const name = left.split('=')[0].replace(/^\.\.\./, '').trim();
        const rawType = colon >= 0 ? cleaned.slice(colon + 1).split('=')[0].trim() : null;
        if (name) described.push({ name, rawType: rawType || null });
      } else {
        // Java/C++/C# style: `Type name`, possibly arrays.
        const noDefault = cleaned.split('=')[0].trim();
        const m = noDefault.match(/^(.*?)\s*([A-Za-z_$][\w$]*)\s*((?:\[\s*\])*)$/);
        if (!m) continue;
        const name = m[2];
        const rawType = `${m[1].trim()}${(m[3] || '').replace(/\s+/g, '')}`.trim();
        if (name) described.push({ name, rawType: rawType || null });
      }
    }
  }
  let returnType = null;
  const closeIndex = findMatchingParen(source, open);
  if (closeIndex >= 0) {
    const after = source.slice(closeIndex + 1);
    if (language === 'python3') {
      const rm = after.match(/^\s*->\s*([^:\n]+)/);
      if (rm) returnType = rm[1].trim();
    } else {
      const rm = after.match(/^\s*(?:throws\s+[^{]+)?:\s*([^{;\n]+)/) || after.match(/^\s*(?:throws\s+[^{]+)?(?:\{)/);
      if (rm && rm[1]) returnType = rm[1].trim();
    }
  }
  if (!described.length && names.length) return { params: names.map((name) => ({ name, rawType: null })), returnType };
  return { params: described, returnType };
}

function findMatchingParen(code, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function topLevelColon(text) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth = Math.max(0, depth - 1);
    if (c === ':' && depth === 0) return i;
  }
  return -1;
}

export function splitParameterList(text) {
  return splitTopLevel(text, ',');
}
