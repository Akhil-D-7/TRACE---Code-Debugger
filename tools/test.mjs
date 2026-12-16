/**
 * Regression test suite for TRACE.
 * Covers testcase parsing, edge-case generation, problem API, trace recording
 * across all 4 engines, and Java boundary/recursion/exception/overload cases.
 *
 *   node tools/test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseTestcase, generateEdgeCases } from '../server/testcase.js';
import {
  DIAGNOSTIC_CATEGORIES, makeDiagnostic, timeoutError, userInputError, errorEnvelope,
} from '../server/errors.js';

const PORT = 7393;
const BASE = `http://127.0.0.1:${PORT}`;

// Unit checks: testcase parsing + generated edge cases
{
  const p = parseTestcase('nums = [2,7,11,15], target = 9');
  assert.equal(p.named, true);
  assert.equal(p.args.length, 2);
  assert.deepEqual(p.args[0].value, [2, 7, 11, 15]);
  assert.equal(p.args[1].value, 9);

  const edges = generateEdgeCases('nums = [2,7,11,15], target = 9', ['nums = [2,7,11,15], target = 9']);
  assert.ok(edges.length >= 2, 'should generate edge cases');
  assert.ok(edges.every((e) => e.source === 'generated' && e.expected === ''), 'generated cases must be labeled and have no fabricated expected output');
  console.log('UNIT testcase/edge-gen OK');
}

// Unit checks: Phase 4 structured diagnostic categories and envelopes.
{
  assert.deepEqual(DIAGNOSTIC_CATEGORIES, {
    SYNTAX: 'Syntax Error',
    COMPILE: 'Compilation Error',
    RUNTIME: 'Runtime Error',
    INVALID_INPUT: 'Invalid Input',
    TIMEOUT: 'Execution Timeout',
    DEBUGGER: 'Internal Debugger Error',
  });
  const timeout = errorEnvelope(timeoutError('Execution deadline reached.'));
  assert.equal(timeout.status, 504);
  assert.equal(timeout.payload.category, 'Execution Timeout');
  assert.equal(timeout.payload.code, 'EXECUTION_TIMEOUT');
  const invalid = errorEnvelope(userInputError('Bad input', { phase: 'input' }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.payload.category, 'Invalid Input');
  const diagnostic = makeDiagnostic({
    category: DIAGNOSTIC_CATEGORIES.SYNTAX,
    errorType: 'SyntaxError',
    message: 'invalid syntax',
    file: 'solution.py',
    line: 2,
    column: 4,
    sourceExcerpt: 'x =',
    origin: 'user',
    phase: 'compile',
  });
  assert.equal(diagnostic.line, 2);
  assert.equal(diagnostic.column, 4);
  assert.equal(diagnostic.origin, 'user');
  assert.equal(diagnostic.flow, undefined);
  console.log('UNIT structured diagnostics OK');
}

// Unit checks: the MV3 manifest must be loadable and reference existing files.
{
  const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions?.includes('scripting'));
  assert.ok(manifest.permissions?.includes('tabs'));
  for (const pattern of manifest.host_permissions || []) {
    assert.doesNotMatch(pattern, /:\d+\//, `host permission must not include a port: ${pattern}`);
  }
  assert.ok(manifest.host_permissions?.includes('http://127.0.0.1/*'));
  assert.deepEqual(manifest.content_scripts?.[0]?.matches, ['https://leetcode.com/problems/*']);
  const files = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    ...(manifest.content_scripts || []).flatMap((c) => c.js || []),
  ].filter(Boolean);
  for (const file of files) {
    assert.ok(existsSync(new URL(`../extension/${file}`, import.meta.url)), `missing extension file: ${file}`);
  }
  console.log('UNIT extension manifest OK');
}

const server = spawn(process.execPath, ['server/index.js', '--port', String(PORT)], {
  cwd: process.cwd(),
  stdio: ['ignore', 'pipe', 'pipe'],
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(BASE + '/api/bootstrap');
      if (r.ok) return r.json();
    } catch { /* wait */ }
    await wait(150);
  }
  throw new Error('server did not start');
}

async function requestJson(url, body) {
  const r = await fetch(BASE + url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, data };
}

async function post(url, body) {
  const res = await requestJson(url, body);
  if (!res.ok) {
    const e = new Error(res.data.error || `HTTP ${res.status}`);
    e.payload = res.data;
    e.status = res.status;
    throw e;
  }
  return res.data;
}

async function runSessionToEnd(body, { maxResumes = 30 } = {}) {
  const res = await requestJson('/api/sessions', body);
  assert.equal(res.status, 200, `session start failed: ${JSON.stringify(res.data)}`);
  const created = res.data;
  const events = [created.state];
  let state = created.state;
  let guard = 0;
  while (state && state.status === 'paused' && guard++ < maxResumes) {
    const step = await requestJson(`/api/sessions/${created.sessionId}/action`, { action: 'resume' });
    assert.equal(step.status, 200, `resume failed: ${JSON.stringify(step.data)}`);
    state = step.data.state;
    events.push(state);
  }
  assert.ok(guard < maxResumes, 'session did not reach a terminal state');
  await fetch(`${BASE}/api/sessions/${created.sessionId}`, { method: 'DELETE' });
  return { created, events, final: state };
}

async function expectStartError(label, body, expectedCategory, expectedStatus = 400) {
  const res = await requestJson('/api/sessions', body);
  assert.equal(res.status, expectedStatus, `${label}: expected HTTP ${expectedStatus}, got ${res.status} ${JSON.stringify(res.data)}`);
  assert.equal(res.data.category, expectedCategory, `${label}: ${JSON.stringify(res.data)}`);
  assert.ok(res.data.error, `${label}: error message should be present`);
  return res.data;
}

async function runTrace(label, language, code, input) {
  const s = await post('/api/sessions', { language, code, input, breakpoints: [] });
  const t = await post(`/api/sessions/${s.sessionId}/action`, { action: 'trace', mode: 'into', maxSteps: 500 });
  await fetch(`${BASE}/api/sessions/${s.sessionId}`, { method: 'DELETE' });
  const last = t.states[t.states.length - 1];
  console.log(`TRACE ${label}: steps=${t.totalSteps} stopReason=${t.stopReason} result=${JSON.stringify(last?.result?.lc)}`);
  return { t, last };
}

const JAVA_TWO_SUM = `class Solution {
    public int[] twoSum(int[] nums, int target) {
        java.util.Map<Integer, Integer> seen = new java.util.HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int need = target - nums[i];
            if (seen.containsKey(need)) {
                return new int[]{seen.get(need), i};
            }
            seen.put(nums[i], i);
        }
        return new int[]{};
    }
}`;
const PY_TWO_SUM = `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []`;
const JS_TWO_SUM = `var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
    }
    return [];
};`;
const TS_TWO_SUM = `function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need)!, i];
        seen.set(nums[i], i);
    }
    return [];
}`;

try {
  await waitForServer();

  // 4-engine trace tests
  for (const [lang, code] of [
    ['python3', PY_TWO_SUM],
    ['javascript', JS_TWO_SUM],
    ['typescript', TS_TWO_SUM],
    ['java', JAVA_TWO_SUM],
  ]) {
    const { t, last } = await runTrace(lang, lang, code, 'nums = [2,7,11,15], target = 9');
    assert.equal(t.stopReason, 'finished');
    assert.deepEqual(last?.result?.lc, [0, 1]);
  }

  // Exception snapshots must not expose driver/harness frames.
  {
    const exc = `class Solution:\n    def boom(self, nums):\n        return nums[5]\n`;
    const { t, last } = await runTrace('python-exception', 'python3', exc, 'nums = [1]');
    assert.equal(t.stopReason, 'error');
    assert.match(String(last?.error?.message || ''), /IndexError/);
    assert.match(String(last?.error?.traceback || ''), /<solution>/);
    assert.doesNotMatch(String(last?.error?.traceback || ''), /python_driver\.py/);
  }
  for (const [lang, code, ext] of [
    ['javascript', `var boom = function(nums) {\n    return nums[5].toString();\n};`, 'js'],
    ['typescript', `function boom(nums: number[]): string {\n    return nums[5].toString();\n}`, 'ts'],
  ]) {
    const { t, last } = await runTrace(`${lang}-exception`, lang, code, 'nums = [1]');
    assert.equal(t.stopReason, 'error');
    assert.match(String(last?.error?.message || ''), /TypeError/);
    const tb = String(last?.error?.traceback || '');
    assert.match(tb, new RegExp(`solution\\.${ext}:2:`));
    assert.doesNotMatch(tb, /leetscope-js-|node:internal|Module\._compile/);
  }

  // Java boundaries: empty array, negatives, recursion, exception, overload
  {
    const { t, last } = await runTrace('java-empty', 'java', JAVA_TWO_SUM, 'nums = [], target = 0');
    assert.equal(t.stopReason, 'finished');
    assert.deepEqual(last?.result?.lc, []);
  }
  {
    const { t, last } = await runTrace('java-negatives', 'java', JAVA_TWO_SUM, 'nums = [-3,4,3,90], target = 0');
    assert.equal(t.stopReason, 'finished');
    assert.deepEqual(last?.result?.lc, [0, 2]);
  }
  {
    const rec = `class Solution {\n    public int fib(int n) {\n        if (n <= 1) return n;\n        return fib(n - 1) + fib(n - 2);\n    }\n}`;
    const { t, last } = await runTrace('java-recursion', 'java', rec, 'n = 4');
    assert.equal(t.stopReason, 'finished');
    assert.equal(last?.result?.lc, 3);
  }
  {
    const exc = `class Solution {\n    public int boom(int[] nums) {\n        return nums[5];\n    }\n}`;
    const { t, last } = await runTrace('java-exception', 'java', exc, 'nums = [1]');
    assert.equal(t.stopReason, 'error');
    assert.match(String(last?.error?.message || ''), /ArrayIndexOutOfBoundsException/);
  }
  {
    const ov = `class Solution {\n    public int solve(int a) { return a + 1; }\n    public int solve(int a, int b) { return a + b; }\n}`;
    const { t, last } = await runTrace('java-overload', 'java', ov, 'a = 2, b = 3');
    assert.equal(t.stopReason, 'finished');
    assert.equal(last?.result?.lc, 5);
  }

  // -------------------------------------------------------------------------
  // Phase 4: Standard Mode, structured diagnostics and testcase suggestions
  // -------------------------------------------------------------------------
  {
    const py = await runSessionToEnd({
      language: 'python3',
      mode: 'standard',
      code: `import sys
name = sys.stdin.read().strip()
print("hi", name, sys.argv[1:])
print("warn", file=sys.stderr)
`,
      stdin: 'Akhil\n',
      args: ['x', '2'],
    });
    assert.equal(py.created.mode, 'standard');
    assert.equal(py.created.state.status, 'paused');
    assert.equal(py.created.state.reason, 'entry');
    assert.equal(py.created.state.line, 1);
    assert.equal(py.final.status, 'finished');
    assert.equal(py.final.stdout, "hi Akhil ['x', '2']\n");
    assert.equal(py.final.stderr, 'warn\n');
    assert.equal(py.final.exitCode, 0);
    assert.equal(py.final.result, null);
    console.log('STANDARD python3 args/stdin/stdout/stderr OK');

    const guarded = await runSessionToEnd({
      language: 'python3',
      mode: 'standard',
      code: `def solve():
    return 6

if __name__ == "__main__":
    print(solve())
`,
    });
    assert.equal(guarded.final.status, 'finished');
    assert.equal(guarded.final.stdout.trim(), '6');
  }

  {
    const pyRuntime = await runSessionToEnd({
      language: 'python3',
      mode: 'standard',
      code: `x = 1
y = 0
print("before")
z = x / y
`,
    });
    const pausedException = pyRuntime.events.find((s) => s.status === 'paused' && s.reason === 'exception');
    assert.ok(pausedException, 'Debug should pause on the non-terminal Python exception state');
    assert.equal(pausedException.diagnostic?.category, 'Runtime Error');
    assert.equal(pausedException.error?.category, 'Runtime Error');
    assert.equal(pausedException.diagnostic?.line, 4);
    assert.equal(pyRuntime.final.status, 'error');
    assert.equal(pyRuntime.final.stdout, 'before\n');
    assert.equal(pyRuntime.final.error.category, 'Runtime Error');
    assert.equal(pyRuntime.final.error.line, 4);
    assert.equal(pyRuntime.final.diagnostic?.category, 'Runtime Error');
    assert.ok(Array.isArray(pyRuntime.final.diagnostics) && pyRuntime.final.diagnostics.length === 1);
    console.log('STANDARD python3 runtime diagnostic OK');

    const syntax = await expectStartError('python std syntax', {
      language: 'python3', mode: 'standard', code: 'def main(:\n  pass\n',
    }, 'Syntax Error');
    assert.equal(syntax.phase, 'compile');
    assert.ok(syntax.line >= 1);
    assert.ok(Array.isArray(syntax.diagnostics) && syntax.diagnostics[0].category === 'Syntax Error');
    assert.equal(syntax.diagnostics[0].origin, 'user');

    const invalid = await expectStartError('invalid testcase', {
      language: 'python3',
      mode: 'leetcode',
      code: 'class Solution:\n    def f(self, x):\n        return x\n',
      input: 'nonsense = [;',
    }, 'Invalid Input');
    assert.equal(invalid.phase, 'input');
  }

  {
    const jsOk = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `const x = 2;
console.log("hello", x, process.argv.slice(2).join(","));
console.error("warn");
`,
      args: ['a', 'b'],
    });
    assert.equal(jsOk.final.status, 'finished');
    assert.equal(jsOk.final.stdout, 'hello 2 a,b\n');
    assert.equal(jsOk.final.stderr, 'warn\n');
    assert.equal(jsOk.final.exitCode, 0);
    assert.equal(jsOk.final.result, null);

    const jsModule = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `import fs from 'node:fs';\nconsole.log(fs.existsSync(process.execPath), process.argv.slice(2).join(','));\nconsole.error('module-err');\n`,
      args: ['m1'],
    });
    assert.equal(jsModule.final.status, 'finished');
    assert.equal(jsModule.final.stdout, 'true m1\n');
    assert.equal(jsModule.final.stderr, 'module-err\n');
    assert.equal(jsModule.final.exitCode, 0);

    const jsStdin = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `const fs = require('fs');
const data = fs.readFileSync(0, 'utf8');
console.log('got:' + data.trim());
`,
      stdin: 'hello\n',
    });
    assert.equal(jsStdin.final.stdout.trim(), 'got:hello');

    const exit2 = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `console.log('bye'); console.error('bad'); process.exit(2);`,
    });
    assert.equal(exit2.final.status, 'finished');
    assert.equal(exit2.final.reason, 'finished');
    assert.equal(exit2.final.exitCode, 2);
    assert.equal(exit2.final.stdout, 'bye\n');
    assert.match(exit2.final.stderr, /bad/);
    assert.equal(exit2.final.error, undefined, 'explicit process.exit is an exit outcome, not an uncaught exception');
    assert.equal(exit2.final.diagnostics, undefined);

    const caught = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `try { throw new Error('handled'); } catch (e) { console.log('caught', e.message); process.exitCode = 3; }`,
    });
    assert.equal(caught.final.status, 'finished');
    assert.equal(caught.final.exitCode, 3);
    assert.equal(caught.final.stdout, 'caught handled\n');

    const jsRuntime = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `function f() {\n  return nope.x;\n}\nf();\n`,
    });
    assert.equal(jsRuntime.final.status, 'error');
    assert.equal(jsRuntime.final.error.category, 'Runtime Error');
    assert.equal(jsRuntime.final.error.line, 2);
    assert.equal(jsRuntime.final.diagnostics?.[0]?.category, 'Runtime Error');
    assert.equal(jsRuntime.final.diagnostics?.[0]?.file, 'solution.js');

    const asyncRuntime = await runSessionToEnd({
      language: 'javascript',
      mode: 'standard',
      code: `setTimeout(() => { throw new Error('later'); }, 10);`,
    });
    assert.equal(asyncRuntime.final.status, 'error');
    assert.equal(asyncRuntime.final.exitCode, 1);
    assert.equal(asyncRuntime.final.error.category, 'Runtime Error');

    const jsSyntax = await expectStartError('js std syntax', {
      language: 'javascript', mode: 'standard', code: 'const x = ;\n',
    }, 'Syntax Error');
    assert.equal(jsSyntax.line, 1);
    assert.ok(jsSyntax.column >= 1);
    assert.equal(jsSyntax.origin, 'user');
    assert.equal(jsSyntax.diagnostics?.[0]?.file, 'solution.js');
    console.log('STANDARD javascript + diagnostics OK');
  }

  {
    const tsOk = await runSessionToEnd({
      language: 'typescript',
      mode: 'standard',
      code: `const nums: number[] = [1, 2, 3];\nconsole.log(nums.reduce((a, b) => a + b, 0));\n`,
    });
    assert.equal(tsOk.final.status, 'finished');
    assert.equal(tsOk.final.stdout.trim(), '6');
    assert.equal(tsOk.final.exitCode, 0);

    const tsModule = await runSessionToEnd({
      language: 'typescript',
      mode: 'standard',
      code: `import * as fs from 'node:fs';\nconst sum: number = [1, 2, 3].reduce((a: number, b: number) => a + b, 0);\nconsole.log(sum, fs.existsSync(process.execPath), process.argv.slice(2).join(','));\nconsole.error('module-err');\n`,
      args: ['m1'],
    });
    assert.equal(tsModule.final.status, 'finished');
    assert.equal(tsModule.final.stdout, '6 true m1\n');
    assert.equal(tsModule.final.stderr, 'module-err\n');
    assert.equal(tsModule.final.exitCode, 0);

    const tsSyntax = await expectStartError('ts std syntax', {
      language: 'typescript', mode: 'standard', code: 'const x: number = ;\n',
    }, 'Syntax Error');
    assert.equal(tsSyntax.line, 1);
    assert.equal(tsSyntax.diagnostics?.[0]?.errorType, 'SyntaxError');

    const tsModuleSyntax = await expectStartError('ts std module syntax', {
      language: 'typescript',
      mode: 'standard',
      code: `import * as fs from 'node:fs';\nconst x: number = ;\n`,
    }, 'Syntax Error');
    assert.equal(tsModuleSyntax.line, 2);
    assert.equal(tsModuleSyntax.diagnostics?.[0]?.file, 'solution.ts');
    console.log('STANDARD typescript diagnostics OK');
  }

  {
    const javaArgs = await runSessionToEnd({
      language: 'java',
      mode: 'standard',
      code: `import java.util.Scanner;
public class Main {
  public static void main(String args[]) {
    Scanner sc = new Scanner(System.in);
    String s = sc.hasNextLine() ? sc.nextLine() : "";
    System.out.println("hello " + s + " " + (args.length > 0 ? args[0] : ""));
    System.err.println("warn");
  }
}
`,
      stdin: 'Akhil\n',
      args: ['z'],
    });
    assert.equal(javaArgs.created.mode, 'standard');
    assert.equal(javaArgs.created.state.status, 'paused');
    assert.equal(javaArgs.final.status, 'finished');
    assert.equal(javaArgs.final.stdout, 'hello Akhil z\n');
    assert.equal(javaArgs.final.stderr, 'warn\n');
    assert.equal(javaArgs.final.exitCode, 0);
    assert.equal(javaArgs.final.result, null);

    const javaExit = await runSessionToEnd({
      language: 'java',
      mode: 'standard',
      code: `public class Main {
  public static void main(String[] args) {
    System.out.println("ok");
    System.exit(4);
  }
}
`,
    });
    assert.equal(javaExit.final.status, 'finished');
    assert.equal(javaExit.final.exitCode, 4);
    assert.equal(javaExit.final.stdout, 'ok\n');
    assert.equal(javaExit.final.error, undefined);
    console.log('STANDARD java args/stdin/exit OK');

    const compile = await expectStartError('java compile multi', {
      language: 'java',
      mode: 'standard',
      code: `public class Main {
  public static void main(String[] a) {
    int x = "bad";
    Unknown y = 2;
  }
}
`,
    }, 'Compilation Error');
    assert.equal(compile.phase, 'compile');
    assert.ok(Array.isArray(compile.diagnostics) && compile.diagnostics.length >= 2);
    assert.ok(compile.diagnostics.every((d) => d.category === 'Compilation Error' && d.file === 'Main.java' && d.origin === 'user'));
    assert.ok(compile.diagnostics.some((d) => d.line === 3));
    assert.ok(compile.diagnostics.some((d) => d.line === 4));

    const syntax = await expectStartError('java syntax', {
      language: 'java',
      mode: 'standard',
      code: `public class Main {\n  public static void main(String[] a) {\n    int x = ;\n  }\n}\n`,
    }, 'Syntax Error');
    assert.equal(syntax.line, 3);
    assert.equal(syntax.diagnostics?.[0]?.file, 'Main.java');

    const noMain = await expectStartError('java no main', {
      language: 'java',
      mode: 'standard',
      code: 'class Main {\n  int f() { return 1; }\n}\n',
    }, 'Invalid Input');
    assert.equal(noMain.phase, 'resolve');

    const javaRuntime = await runSessionToEnd({
      language: 'java',
      mode: 'standard',
      code: `public class Main {
  public static void main(String[] args) {
    int x = 1 / 0;
  }
}
`,
    });
    assert.equal(javaRuntime.final.status, 'error');
    assert.equal(javaRuntime.final.error.category, 'Runtime Error');
    assert.equal(javaRuntime.final.error.line, 3);
    console.log('STANDARD java compile/runtime diagnostics OK');
  }

  {
    const jsSyntax = await expectStartError('js leetcode syntax', {
      language: 'javascript',
      mode: 'leetcode',
      code: 'var twoSum = function(nums, target) { return [; };',
      input: 'nums = [1, 2], target = 3',
    }, 'Syntax Error');
    assert.equal(jsSyntax.diagnostics?.[0]?.file, 'solution.js');
    assert.ok(jsSyntax.line >= 1);
  }

  // Mode-aware suggestions: confident types only; never invent expected outputs.
  {
    const javaSuggest = await post('/api/testcases/suggest', {
      language: 'java',
      code: 'class Solution { public int add(int a, int b) { return a + b; } }',
      mode: 'leetcode',
    });
    assert.equal(javaSuggest.ok, true);
    assert.ok(javaSuggest.suggestions.length >= 1);
    assert.ok(javaSuggest.suggestions.every((s) => s.source === 'generated' && s.expected === '' && /a\s*=/.test(s.input)));

    const pyTyped = await post('/api/testcases/suggest', {
      language: 'python3',
      code: 'class Solution:\n    def add(self, a: int, b: int = 2) -> int:\n        return a + b\n',
      mode: 'leetcode',
    });
    assert.equal(pyTyped.ok, true);
    assert.ok(pyTyped.suggestions.length >= 1);
    assert.ok(pyTyped.suggestions.every((s) => s.expected === ''));

    const pyUntyped = await post('/api/testcases/suggest', {
      language: 'python3',
      code: 'class Solution:\n    def add(self, a, b):\n        return a + b\n',
      mode: 'leetcode',
    });
    assert.equal(pyUntyped.ok, true);
    assert.equal(pyUntyped.suggestions.length, 0);
    assert.ok(pyUntyped.missing.some((m) => /a: no type annotation/.test(m)));
    assert.match(pyUntyped.message, /could not confidently infer/i);

    const jsUntyped = await post('/api/testcases/suggest', {
      language: 'javascript',
      code: 'var twoSum = function(nums, target) { return []; };',
      mode: 'leetcode',
    });
    assert.equal(jsUntyped.ok, true);
    assert.equal(jsUntyped.suggestions.length, 0);
    assert.ok(jsUntyped.missing.length >= 2);

    const stdSuggest = await post('/api/testcases/suggest', {
      language: 'python3',
      code: 'print("hello")',
      mode: 'standard',
    });
    assert.equal(stdSuggest.ok, true);
    assert.equal(stdSuggest.suggestions.length, 1);
    assert.equal(stdSuggest.suggestions[0].expected, '');
    assert.equal(stdSuggest.suggestions[0].source, 'generated');

    const badLang = await requestJson('/api/testcases/suggest', { language: 'cobol', code: 'DISPLAY 1', mode: 'leetcode' });
    assert.equal(badLang.status, 400);
    assert.equal(badLang.data.category, 'Invalid Input');
    console.log('PHASE4 suggestions OK');
  }

  // Problem API + import + edge generation
  {
    const p = await (await fetch(BASE + '/api/problem?slug=two-sum')).json();
    assert.equal(p.problem?.slug, 'two-sum');
    assert.ok(p.problem?.examples?.length >= 3);

    const imp = await post('/api/problem/import', {
      slug: 'sample-prob',
      title: 'Sample',
      text: 'Example 1:\nInput: nums = [1,2]\nOutput: 3',
    });
    assert.equal(imp.problem?.slug, 'sample-prob');
    assert.equal(imp.problem?.examples?.length, 1);

    const gen = await post('/api/testcases/generate', { input: 'nums = [1,2], target = 3', existing: ['nums = [1,2], target = 3'] });
    assert.ok(gen.cases.length >= 2);
  }

  console.log('\nALL TESTS OK');
} finally {
  server.kill();
  setTimeout(() => process.exit(), 300);
}
