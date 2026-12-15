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

async function post(url, body) {
  const r = await fetch(BASE + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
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
