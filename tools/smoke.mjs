/**
 * End-to-end smoke test. Starts the server on a scratch port and drives a
 * small Python / JavaScript / TypeScript / Java session through the same HTTP
 * API the browser uses.
 *
 *   node tools/smoke.mjs
 */
import { spawn } from 'node:child_process';

const PORT = 7391;
const BASE = `http://127.0.0.1:${PORT}`;

const TWO_SUM = {
  python3: `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, n in enumerate(nums):
            need = target - n
            if need in seen:
                return [seen[need], i]
            seen[n] = i
        return []
`,
  javascript: `var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
    }
    return [];
};
`,
  typescript: `function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need)!, i];
        seen.set(nums[i], i);
    }
    return [];
}
`,
  java: `class Solution {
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
}
`,
};

const input = 'nums = [2,7,11,15], target = 9';

const server = spawn(process.execPath, ['server/index.js', '--port', String(PORT)], {
  cwd: process.cwd(),
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (d) => process.stdout.write('[server] ' + d));
server.stderr.on('data', (d) => process.stdout.write('[server:err] ' + d));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(BASE + '/api/bootstrap');
      if (r.ok) return r.json();
    } catch { /* not up yet */ }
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

function summarize(state) {
  return {
    status: state.status,
    reason: state.reason,
    line: state.line,
    vars: (state.scopes?.[0]?.variables || []).map((v) => `${v.name}=${v.value}`),
    result: state.result?.lc,
  };
}

async function runLanguage(lang) {
  console.log(`\n=== ${lang} ===`);
  const created = await post('/api/sessions', {
    language: lang,
    code: TWO_SUM[lang],
    input,
    breakpoints: [],
  });
  console.log('start:', summarize(created.state));
  const id = created.sessionId;

  let state = created.state;
  let expandTarget = null;
  for (let i = 0; i < 4; i++) {
    const r = await post(`/api/sessions/${id}/action`, { action: 'step', mode: 'over' });
    state = r.state;
    console.log(`step${i + 1}:`, summarize(state));
    const candidate = (state.scopes || []).flatMap((s) => s.variables || [])
      .find((v) => v.expandable && v.ref);
    if (candidate) expandTarget = candidate;
  }
  if (expandTarget) {
    const ex = await post(`/api/sessions/${id}/action`, { action: 'expand', ref: expandTarget.ref });
    console.log('expand', expandTarget.name, '->', (ex.children || []).map((c) => `${c.name}=${c.value}`));
  }
  const ev = await post(`/api/sessions/${id}/action`, { action: 'eval', expr: 'nums' });
  console.log('eval nums ->', ev.ok ? ev.value?.value : ev.error);

  const fin = await post(`/api/sessions/${id}/action`, { action: 'resume' });
  console.log('finish:', summarize(fin.state));
  await fetch(`${BASE}/api/sessions/${id}`, { method: 'DELETE' });
}

(async () => {
  try {
    const boot = await waitForServer();
    console.log('bootstrap languages:', boot.languages.map((l) => `${l.id}:${l.runtime?.available ? 'ok' : 'missing'}`).join(' '));
    for (const lang of ['python3', 'javascript', 'typescript', 'java']) {
      await runLanguage(lang);
    }
    console.log('\nSMOKE OK');
  } catch (e) {
    console.error('\nSMOKE FAILED:', e.message);
    process.exitCode = 1;
  } finally {
    server.kill();
    setTimeout(() => process.exit(), 400);
  }
})();
