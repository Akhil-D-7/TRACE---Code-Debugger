/**
 * LeetCode testcase parsing.
 *
 * Accepts the formats LeetCode shows in its "Testcase" panel:
 *   nums = [2,7,11,15], target = 9
 *   [[1,2],[3,4]]
 *   s = "abc", k = 2
 *   head = [1,2,3], pos = -1
 *
 * Also accepts a JSON array / object for people who prefer that.
 */

export class TestcaseError extends Error {}

const IDENT = /[A-Za-z_$][A-Za-z0-9_$]*/;

function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

export function parseTestcase(text) {
  if (text == null) return { args: [], named: false, raw: '' };
  let src = stripComments(String(text)).trim();
  if (!src) return { args: [], named: false, raw: '' };

  // A design-problem testcase has two (or more) top-level arrays on separate
  // lines. Treat those as operations + arguments.
  const design = tryParseDesign(src);
  if (design) return design;

  // JSON object: {"nums": [...], "target": 9}
  if (src.startsWith('{')) {
    try {
      const obj = JSON.parse(src);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        return {
          args: Object.entries(obj).map(([name, value]) => ({ name, value })),
          named: true,
          raw: src,
        };
      }
    } catch { /* fall through to leetcode parser */ }
  }

  if (src.startsWith('[')) {
    try {
      const arr = JSON.parse(src);
      if (Array.isArray(arr)) {
        return { args: arr.map((value) => ({ value })), named: false, raw: src };
      }
    } catch { /* fall through */ }
  }

  const parser = new Parser(src);
  const args = [];
  parser.skipWs();
  while (!parser.eof()) {
    let name = null;
    const save = parser.pos;
    const m = parser.matchIdent();
    if (m) {
      parser.skipWs();
      if (parser.peek() === '=' && parser.peek(1) !== '=') {
        name = m;
        parser.next();
        parser.skipWs();
      } else {
        parser.pos = save;
      }
    }
    const value = parser.parseValue();
    args.push(name ? { name, value } : { value });
    parser.skipWs();
    if (parser.peek() === ',') {
      parser.next();
      parser.skipWs();
    } else if (!parser.eof()) {
      throw new TestcaseError(`Unexpected "${parser.peek()}" at position ${parser.pos + 1}.`);
    }
  }
  return { args, named: args.some((a) => a.name), raw: src };
}

function tryParseDesign(src) {
  const lines = src.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  const first = lines[0];
  const second = lines[1];
  if (!first.startsWith('[') || !second.startsWith('[')) return null;
  let ops;
  let argLists;
  try {
    ops = JSON.parse(first);
    argLists = JSON.parse(second);
  } catch {
    return null;
  }
  if (!Array.isArray(ops) || !Array.isArray(argLists)) return null;
  if (!ops.every((x) => typeof x === 'string')) return null;
  if (!argLists.every((x) => Array.isArray(x))) return null;
  if (ops.length !== argLists.length) {
    throw new TestcaseError('Design testcase needs the same number of operations and argument lists.');
  }
  return {
    args: [],
    named: false,
    raw: src,
    design: {
      className: ops[0],
      ops: ops.slice(1).map((op, i) => ({ op, args: argLists[i + 1] })),
      constructorArgs: argLists[0] || [],
    },
  };
}

class Parser {
  constructor(src) {
    this.src = src;
    this.pos = 0;
  }

  eof() { return this.pos >= this.src.length; }
  peek(offset = 0) { return this.src[this.pos + offset]; }
  next() { return this.src[this.pos++]; }
  skipWs() { while (!this.eof() && /\s/.test(this.src[this.pos])) this.pos++; }

  matchIdent() {
    const rest = this.src.slice(this.pos);
    const m = rest.match(IDENT);
    if (!m) return null;
    this.pos += m[0].length;
    return m[0];
  }

  parseValue() {
    this.skipWs();
    if (this.eof()) throw new TestcaseError('Unexpected end of testcase.');
    const c = this.peek();

    if (c === '[') return this.parseArray();
    if (c === '{') return this.parseObject();
    if (c === '"' || c === "'") return this.parseString(c);
    if (c === '-' || c === '+' || c === '.' || /[0-9]/.test(c)) return this.parseNumber();

    if (IDENT.test(c)) {
      const ident = this.matchIdent();
      if (ident === 'null' || ident === 'None' || ident === 'nullptr') return null;
      if (ident === 'true' || ident === 'True') return true;
      if (ident === 'false' || ident === 'False') return false;
      if (ident === 'Infinity') return Infinity;
      if (ident === 'NaN') return null;
      throw new TestcaseError(`Unknown literal "${ident}". Quote strings with "quotes".`);
    }

    throw new TestcaseError(`Unexpected "${c}" at position ${this.pos + 1}.`);
  }

  parseArray() {
    this.next(); // [
    const out = [];
    this.skipWs();
    if (this.peek() === ']') { this.next(); return out; }
    let guard = 0;
    while (true) {
      out.push(this.parseValue());
      if (++guard > 500000) throw new TestcaseError('Array is too large.');
      this.skipWs();
      const c = this.next();
      if (c === ']') break;
      if (c !== ',') throw new TestcaseError(`Expected "," or "]" at position ${this.pos}.`);
      this.skipWs();
      if (this.peek() === ']') { this.next(); break; } // trailing comma
    }
    return out;
  }

  parseObject() {
    this.next(); // {
    const out = {};
    this.skipWs();
    if (this.peek() === '}') { this.next(); return out; }
    while (true) {
      this.skipWs();
      let key;
      if (this.peek() === '"' || this.peek() === "'") key = this.parseString(this.peek());
      else key = this.matchIdent();
      if (!key) throw new TestcaseError(`Expected a key at position ${this.pos}.`);
      this.skipWs();
      if (this.next() !== ':') throw new TestcaseError('Expected ":" in object.');
      out[key] = this.parseValue();
      this.skipWs();
      const c = this.next();
      if (c === '}') break;
      if (c !== ',') throw new TestcaseError('Expected "," or "}" in object.');
    }
    return out;
  }

  parseString(quote) {
    this.next();
    let out = '';
    while (!this.eof()) {
      const c = this.next();
      if (c === '\\') {
        const e = this.next();
        const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\\': '\\', '"': '"', "'": "'", '/': '/' };
        if (e in map) out += map[e];
        else if (e === 'u') {
          const hex = this.src.slice(this.pos, this.pos + 4);
          this.pos += 4;
          out += String.fromCharCode(parseInt(hex, 16));
        } else out += e;
      } else if (c === quote) {
        return out;
      } else {
        out += c;
      }
    }
    throw new TestcaseError('Unterminated string.');
  }

  parseNumber() {
    const rest = this.src.slice(this.pos);
    const m = rest.match(/^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/);
    if (!m) throw new TestcaseError(`Invalid number at position ${this.pos + 1}.`);
    this.pos += m[0].length;
    const raw = m[0];
    if (/^[+-]?0[xX]/.test(raw)) return parseInt(raw, 16);
    const n = Number(raw);
    if (Number.isNaN(n)) throw new TestcaseError(`Invalid number "${raw}".`);
    return n;
  }
}

/** Format a JS value the way LeetCode's "Output" panel does. */
export function formatLcValue(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return '[' + v.map(formatLcValue).join(',') + ']';
  if (typeof v === 'object') {
    try { return JSON.stringify(v); } catch { return String(v); }
  }
  return String(v);
}

function formatArgs(args) {
  return args.map((a) => (a.name ? `${a.name} = ${formatLcValue(a.value)}` : formatLcValue(a.value))).join(', ');
}

/**
 * Deterministically generate edge-case inputs from a sample testcase.
 * Never fabricates expected outputs (leaves expected empty).
 */
export function generateEdgeCases(sampleInput, existingInputs = []) {
  let parsed;
  try {
    parsed = parseTestcase(sampleInput || '');
  } catch {
    return [];
  }
  if (!parsed || parsed.design || !parsed.args?.length) return [];

  const seen = new Set(existingInputs.map((s) => String(s || '').replace(/\s+/g, '')));
  const out = [];
  const add = (label, args) => {
    const text = formatArgs(args);
    const key = text.replace(/\s+/g, '');
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ name: label, input: text, expected: '', source: 'generated' });
  };

  const base = parsed.args;
  const cloneWith = (idx, val) => base.map((a, i) => (i === idx ? { ...a, value: val } : { ...a }));

  base.forEach((arg, idx) => {
    const v = arg.value;
    if (Array.isArray(v)) {
      const is2d = v.some((x) => Array.isArray(x));
      add(`Edge: empty ${arg.name || 'list'}`, cloneWith(idx, []));
      if (v.length > 1) {
        add(`Edge: single ${arg.name || 'item'}`, cloneWith(idx, [v[0]]));
      }
      if (!is2d && v.every((x) => typeof x === 'number')) {
        add(`Edge: negatives/zeros`, cloneWith(idx, [-1, 0, 1, -1]));
      }
    } else if (typeof v === 'string') {
      add(`Edge: empty ${arg.name || 'str'}`, cloneWith(idx, ''));
      if (v.length > 1) {
        add(`Edge: single char`, cloneWith(idx, v.slice(0, 1)));
      }
    } else if (typeof v === 'number' && Number.isInteger(v)) {
      if (v !== 0) add(`Edge: ${arg.name || 'n'}=0`, cloneWith(idx, 0));
      if (v !== 1 && v !== 0) add(`Edge: ${arg.name || 'n'}=1`, cloneWith(idx, 1));
    }
  });

  return out.slice(0, 4);
}
