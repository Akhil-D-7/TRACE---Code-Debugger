/**
 * Repeatable Phase 4 performance benchmark for TRACE.
 *
 * Runs an isolated local server plus headless Chrome (CDP) and measures:
 *   - server / API / browser startup
 *   - LeetCode and Standard execution for Python, JavaScript, TypeScript, Java
 *   - large trace history generation and browser Previous/Next navigation
 *   - large input data execution and board rendering
 *   - complete Light/Dark theme switching
 *   - splitter resize layout updates
 *   - large editor content highlight + gutter rebuild
 *   - multi-diagnostic error navigation
 *   - repeated session / debug lifecycle operations
 *
 * Usage:
 *   node tools/benchmark.mjs
 *   node tools/benchmark.mjs --json docs/benchmarks/latest.json
 *
 * All values are wall-clock milliseconds measured on the local machine. No
 * performance improvement is inferred from these numbers automatically; they
 * are captured evidence for the current run.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
let jsonOut = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json') {
    jsonOut = args[++i];
  } else if (args[i].startsWith('--json=')) {
    jsonOut = args[i].slice('--json='.length);
  }
}

const SERVER_PORT = Number(process.env.TRACE_BENCH_PORT || 7398);
const DEBUG_PORT = Number(process.env.TRACE_BENCH_DEBUG_PORT || 9268);
const BASE = `http://127.0.0.1:${SERVER_PORT}`;
const PROFILE = path.join(os.tmpdir(), `trace-bench-${Date.now()}`);
const LC_INPUT = 'nums = [2,7,11,15], target = 9';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

const metrics = [];
function round(value) {
  return Number.isFinite(value) ? Number(value.toFixed(3)) : null;
}
function summarize(samples) {
  const sorted = samples.filter((n) => Number.isFinite(n)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const quantile = (q) => {
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    const higher = sorted[base + 1];
    return higher === undefined ? sorted[base] : sorted[base] + (higher - sorted[base]) * rest;
  };
  return {
    samples: sorted.length,
    median: round(quantile(0.5)),
    p95: round(quantile(0.95)),
    min: round(sorted[0]),
    max: round(sorted[sorted.length - 1]),
  };
}
function addMetric(category, name, unit, samples, note = '') {
  const stats = summarize(samples);
  assert.ok(stats, `benchmark ${name} produced no samples`);
  metrics.push({
    category,
    name,
    unit,
    note,
    n: stats.samples,
    median: stats.median,
    p95: stats.p95,
    min: stats.min,
    max: stats.max,
    raw: samples.map(round),
  });
  console.log(
    `  ${name.padEnd(38)} n=${String(stats.samples).padStart(2)}  median=${String(stats.median).padStart(9)} ms  p95=${String(stats.p95).padStart(9)} ms  min=${String(stats.min).padStart(9)} ms`,
  );
  return stats;
}

/* --------------------------------------------------------------------------
   HTTP API helpers
   -------------------------------------------------------------------------- */
async function httpJson(method, route, body) {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); } catch { data = { error: text }; }
  }
  if (!res.ok) throw new Error(`${method} ${route} failed (${res.status}): ${JSON.stringify(data)}`);
  return data;
}

function extractResult(state) {
  const result = state?.result;
  if (result && typeof result === 'object' && !Array.isArray(result) && Object.prototype.hasOwnProperty.call(result, 'lc')) {
    return result.lc;
  }
  return result;
}

async function timedSession(body, verify, { maxResumes = 40 } = {}) {
  const t0 = performance.now();
  const created = await httpJson('POST', '/api/sessions', body);
  const sid = created.sessionId;
  let state = created.state;
  let guard = 0;
  try {
    while (state && state.status === 'paused' && guard++ < maxResumes) {
      const step = await httpJson('POST', `/api/sessions/${sid}/action`, { action: 'resume' });
      state = step.state;
    }
    const elapsed = performance.now() - t0;
    assert.ok(state && state.status !== 'paused', 'session did not reach a terminal state');
    if (verify) verify(state);
    return elapsed;
  } finally {
    await fetch(`${BASE}/api/sessions/${sid}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function measureSession(name, body, verify, { warmup = 1, samples = 3, note = '' } = {}) {
  for (let i = 0; i < warmup; i++) await timedSession(body, verify);
  const values = [];
  for (let i = 0; i < samples; i++) values.push(await timedSession(body, verify));
  addMetric('Execution (API)', name, 'ms', values, note);
}

/* --------------------------------------------------------------------------
   Source fixtures
   -------------------------------------------------------------------------- */
const PY_TWO_SUM = `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, n in enumerate(nums):
            need = target - n
            if need in seen:
                return [seen[need], i]
            seen[n] = i
        return []
`;

const JS_TWO_SUM = `var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
    }
    return [];
};
`;

const TS_TWO_SUM = `function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need)!, i];
        seen.set(nums[i], i);
    }
    return [];
}
`;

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
}
`;

const PY_STANDARD = `import sys
data = sys.stdin.read().split()
print(sum(int(x) for x in data))
`;

const JAVA_STANDARD = `import java.util.Scanner;
public class Main {
  public static void main(String[] args) {
    Scanner sc = new Scanner(System.in);
    int sum = 0;
    while (sc.hasNextInt()) sum += sc.nextInt();
    System.out.println(sum);
  }
}
`;

const PY_LOOP = `class Solution:
    def count(self, n: int) -> int:
        total = 0
        for i in range(n):
            total += i
        return total
`;

const PY_SUM_LIST = `class Solution:
    def summarize(self, nums: List[int]) -> int:
        total = 0
        for value in nums:
            total += value
        return total
`;

const JAVA_BROKEN = `class Solution {
    public int broken(int x) {
        int a = missingOne;
        int b = missingTwo;
        int c = missingThree;
        int d = missingFour;
        return x;
    }
}
`;

const verifyLeetcodeArray = (expected) => (state) => {
  assert.equal(state.status, 'finished', `unexpected status ${state.status}`);
  assert.deepEqual(extractResult(state), expected);
};

const verifyStandard = (stdout) => (state) => {
  assert.equal(state.status, 'finished', `unexpected status ${state.status}`);
  assert.equal(Number(state.exitCode), 0);
  assert.equal((state.stdout || '').trim(), stdout);
};

/* --------------------------------------------------------------------------
   Browser CDP helpers
   -------------------------------------------------------------------------- */
function createCdpClient(webSocketUrl, pageErrors) {
  const socket = new WebSocket(webSocketUrl);
  let nextId = 0;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails;
      pageErrors.push(details?.exception?.description || details?.text || 'page exception');
      return;
    }
    if (!message.id || !pending.has(message.id)) return;
    const entry = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
    else entry.resolve(message.result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || JSON.stringify(result.exceptionDetails));
    }
    return result.result?.value;
  }
  async function waitFor(expression, timeout = 25000, label = expression) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try {
        if (await evaluate(expression)) return;
      } catch { /* navigation may still be in progress */ }
      await wait(10);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }
  return { socket, ready, send, evaluate, waitFor };
}

/* --------------------------------------------------------------------------
   Main
   -------------------------------------------------------------------------- */
const CHROME = findChrome();
if (!CHROME) throw new Error('Chrome was not found. Set CHROME_PATH to run the benchmark.');
const server = spawn(process.execPath, ['server/index.js', '--port', String(SERVER_PORT)], {
  cwd: process.cwd(),
  stdio: 'ignore',
});
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--window-size=1366,768',
  'about:blank',
], { stdio: 'ignore' });

let cdp;
const pageErrors = [];
const startedAt = new Date().toISOString();
const benchmarkStart = performance.now();

try {
  console.log('TRACE Phase 4 benchmarks');
  console.log(`Node ${process.version} | ${process.platform} ${process.arch} | server:${SERVER_PORT} browser:${DEBUG_PORT}\n`);

  // ----------------------------------------------------------------------
  // Startup: server process → /api/bootstrap ready
  // ----------------------------------------------------------------------
  const serverStart = performance.now();
  let boot = null;
  for (let i = 0; i < 1500; i++) {
    try {
      const res = await fetch(`${BASE}/api/bootstrap`);
      if (res.ok) {
        boot = await res.json();
        break;
      }
    } catch { /* server is starting */ }
    await wait(10);
  }
  if (!boot) throw new Error('TRACE benchmark server did not become ready');
  const serverBootMs = performance.now() - serverStart;
  addMetric('Startup', 'startup.server', 'ms', [serverBootMs],
    'Spawn isolated node server until GET /api/bootstrap succeeds');

  const bootstrapValues = [];
  await httpJson('GET', '/api/bootstrap');
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    await httpJson('GET', '/api/bootstrap');
    bootstrapValues.push(performance.now() - t);
  }
  addMetric('Startup', 'startup.bootstrap-api', 'ms', bootstrapValues,
    'Warm GET /api/bootstrap including runtime inventory');

  // ----------------------------------------------------------------------
  // Execution (API): LeetCode Python/JS/TS/Java + Standard Python/Java
  // ----------------------------------------------------------------------
  const leetcodeBody = (language, code) => ({
    language, mode: 'leetcode', code, input: LC_INPUT, breakpoints: [],
  });
  await measureSession('exec.leetcode.python3', leetcodeBody('python3', PY_TWO_SUM),
    verifyLeetcodeArray([0, 1]), { note: 'session start + auto-resume to terminal (API)' });
  await measureSession('exec.leetcode.javascript', leetcodeBody('javascript', JS_TWO_SUM),
    verifyLeetcodeArray([0, 1]), { note: 'session start + auto-resume to terminal (API)' });
  await measureSession('exec.leetcode.typescript', leetcodeBody('typescript', TS_TWO_SUM),
    verifyLeetcodeArray([0, 1]), { note: 'session start + auto-resume to terminal (API)' });
  await measureSession('exec.leetcode.java', leetcodeBody('java', JAVA_TWO_SUM),
    verifyLeetcodeArray([0, 1]), { note: 'LeetCode Java compile + JDWP session to terminal (API)' });
  await measureSession('exec.standard.python3', {
    language: 'python3', mode: 'standard', code: PY_STANDARD, stdin: '1 2 3 4 5\n', args: [],
  }, verifyStandard('15'), { note: 'complete script with stdin/stdout/stderr/exit code' });
  await measureSession('exec.standard.java', {
    language: 'java', mode: 'standard', code: JAVA_STANDARD, stdin: '1 2 3 4 5\n', args: [],
  }, verifyStandard('15'), { note: 'actual main() with stdin/stdout/stderr/exit code' });

  // Large data execution.
  const BIG_NUMS = Array.from({ length: 500 }, (_, i) => i);
  const BIG_INPUT = `nums = [${BIG_NUMS.join(', ')}]`;
  const BIG_RESULT = BIG_NUMS.reduce((sum, value) => sum + value, 0);
  await measureSession('large-data.run.api', {
    language: 'python3', mode: 'leetcode', code: PY_SUM_LIST, input: BIG_INPUT, breakpoints: [],
  }, (state) => {
    assert.equal(state.status, 'finished');
    assert.equal(Number(extractResult(state)), BIG_RESULT);
  }, { note: 'Python LeetCode with a 500-element input array (API)', warmup: 1, samples: 3 });

  // ----------------------------------------------------------------------
  // History (API): trace recording of a loop
  // ----------------------------------------------------------------------
  async function timedTrace() {
    const created = await httpJson('POST', '/api/sessions', {
      language: 'python3', mode: 'leetcode', code: PY_LOOP, input: 'n = 40', breakpoints: [],
    });
    try {
      const t = performance.now();
      const result = await httpJson('POST', `/api/sessions/${created.sessionId}/action`, {
        action: 'trace', mode: 'into', maxSteps: 300,
      });
      const elapsed = performance.now() - t;
      assert.ok(Array.isArray(result.states) && result.states.length >= 50,
        `trace produced too few snapshots: ${result.states?.length}`);
      assert.equal(result.stopReason, 'finished');
      return elapsed;
    } finally {
      await fetch(`${BASE}/api/sessions/${created.sessionId}`, { method: 'DELETE' }).catch(() => {});
    }
  }
  await timedTrace();
  const traceValues = [];
  for (let i = 0; i < 3; i++) traceValues.push(await timedTrace());
  addMetric('History', 'history.trace.api', 'ms', traceValues,
    'Trace action recording >=50 real Python loop snapshots');

  // ----------------------------------------------------------------------
  // Repeated lifecycle (API): create → step → stopped/dispose
  // ----------------------------------------------------------------------
  async function timedApiLifecycle() {
    const t = performance.now();
    const created = await httpJson('POST', '/api/sessions', leetcodeBody('python3', PY_TWO_SUM));
    const step = await httpJson('POST', `/api/sessions/${created.sessionId}/action`, { action: 'step', mode: 'over' });
    assert.equal(step.state?.status, 'paused');
    const deleted = await fetch(`${BASE}/api/sessions/${created.sessionId}`, { method: 'DELETE' });
    assert.ok(deleted.ok, `dispose failed with HTTP ${deleted.status}`);
    return performance.now() - t;
  }
  for (let i = 0; i < 2; i++) await timedApiLifecycle();
  const apiLifecycleValues = [];
  for (let i = 0; i < 20; i++) apiLifecycleValues.push(await timedApiLifecycle());
  addMetric('Lifecycle', 'lifecycle.api.cycle', 'ms', apiLifecycleValues,
    'Python session create → step → DELETE cleanup, repeated 20x');

  // ----------------------------------------------------------------------
  // Browser setup
  // ----------------------------------------------------------------------
  let target = null;
  for (let i = 0; i < 150; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((res) => res.json());
      target = list.find((item) => item.type === 'page');
      if (target?.webSocketDebuggerUrl) break;
    } catch { /* browser is starting */ }
    await wait(80);
  }
  if (!target?.webSocketDebuggerUrl) throw new Error('Chrome page target did not appear');

  cdp = createCdpClient(target.webSocketDebuggerUrl, pageErrors);
  await cdp.ready;
  const { send, evaluate, waitFor } = cdp;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1366, height: 768, deviceScaleFactor: 1, mobile: false,
  });

  const bootExpression = `document.getElementById('languageSelect')?.options.length > 0 && document.getElementById('statusChip')?.textContent === 'Idle' && !document.body.classList.contains('busy')`;

  // Cold first load with cache disabled.
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url: `${BASE}/?bench=0` });
  await waitFor(`location.search === '?bench=0' && ${bootExpression}`, 30000, 'cold frontend boot');
  const coldFrontendMs = await evaluate(`performance.now()`);
  addMetric('Startup', 'startup.frontend.cold', 'ms', [coldFrontendMs],
    'First page load → booted app (network cache disabled, includes bootstrap fetch)');
  await send('Network.setCacheDisabled', { cacheDisabled: false });

  // Warm reloads with cache enabled.
  const warmFrontend = [];
  for (let i = 1; i <= 3; i++) {
    await send('Page.navigate', { url: `${BASE}/?bench=${i}` });
    await waitFor(`location.search === '?bench=${i}' && ${bootExpression}`, 20000, `warm frontend boot ${i}`);
    warmFrontend.push(await evaluate(`performance.now()`));
  }
  addMetric('Startup', 'startup.frontend.warm', 'ms', warmFrontend,
    'Repeat page load → booted app with warm browser cache');

  async function sleepInPage(ms) {
    await evaluate(`new Promise((resolve) => setTimeout(resolve, ${ms}))`);
  }
  async function setLanguage(language) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const select = document.getElementById('languageSelect');
      if (select.value !== ${JSON.stringify(language)}) {
        select.value = ${JSON.stringify(language)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(850);
      }
    })()`);
  }
  async function setMode(mode) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const select = document.getElementById('modeSelect');
      if (select.value !== ${JSON.stringify(mode)}) {
        select.value = ${JSON.stringify(mode)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(250);
      }
    })()`);
  }
  async function setCode(code) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const input = document.getElementById('codeInput');
      input.value = ${JSON.stringify(code)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(850);
    })()`);
  }
  async function setField(id, value) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const field = document.getElementById(${JSON.stringify(id)});
      field.value = ${JSON.stringify(value)};
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(100);
    })()`);
  }
  async function restoreDefaults() {
    await evaluate(`document.getElementById('restoreTestcasesBtn').click()`);
    await sleepInPage(180);
  }
  async function clickWait(id, conditionExpression, timeout = 40000) {
    const start = Date.now();
    await evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    await waitFor(`!document.body.classList.contains('busy') && (${conditionExpression})`, timeout, `${id} click`);
    return Date.now() - start;
  }
  async function timedClickWait(id, conditionExpression, timeout = 40000) {
    return evaluate(`(async () => {
      const start = performance.now();
      document.getElementById(${JSON.stringify(id)}).click();
      await new Promise((resolve, reject) => {
        const check = () => {
          if (!document.body.classList.contains('busy') && (${conditionExpression})) resolve();
          else if (performance.now() - start > ${timeout}) reject(new Error('timed out waiting after click'));
          else setTimeout(check, 0);
        };
        check();
      });
      return performance.now() - start;
    })()`);
  }
  const statusIs = (text) => `document.getElementById('statusChip').textContent === ${JSON.stringify(text)}`;

  // ----------------------------------------------------------------------
  // UI execution: Run click → Accepted for all four LeetCode languages
  // ----------------------------------------------------------------------
  const UI_CODES = { python3: PY_TWO_SUM, javascript: JS_TWO_SUM, typescript: TS_TWO_SUM, java: JAVA_TWO_SUM };
  for (const language of ['python3', 'javascript', 'typescript', 'java']) {
    await setMode('leetcode');
    await setLanguage(language);
    await restoreDefaults();
    await setCode(UI_CODES[language]);
    await setField('testcaseInput', LC_INPUT);
    await setField('expectedValue', '[0,1]');
    await timedClickWait('runBtn', statusIs('Accepted'), 50000);
    const resultText = await evaluate(`document.getElementById('resultValue').textContent.trim()`);
    assert.match(resultText, /\[\s*0,\s*1\s*\]/);
    const values = [];
    for (let i = 0; i < 3; i++) {
      values.push(await timedClickWait('runBtn', statusIs('Accepted'), 50000));
    }
    addMetric('Execution (UI)', `ui.run.${language}`, 'ms', values,
      language === 'java' ? 'Click Run → Accepted DOM state (Java compile + JDWP)' : 'Click Run → Accepted DOM state');
  }

  // ----------------------------------------------------------------------
  // History UI: Previous/Next navigation over real recorded snapshots
  // ----------------------------------------------------------------------
  await setLanguage('python3');
  await setMode('leetcode');
  await restoreDefaults();
  await setCode(PY_LOOP);
  await setField('testcaseInput', 'n = 6');
  await setField('expectedValue', '15');
  await timedClickWait('debugBtn', statusIs('At entry'), 30000);
  for (let guard = 0; guard < 80; guard++) {
    const info = await evaluate(`({
      nextDisabled: document.getElementById('nextBtn').disabled,
      busy: document.body.classList.contains('busy'),
    })`);
    if (info.nextDisabled) break;
    const before = await evaluate(`document.getElementById('stepCounter').textContent`);
    await evaluate(`document.getElementById('nextBtn').click()`);
    await waitFor(
      `!document.body.classList.contains('busy') && document.getElementById('stepCounter').textContent !== ${JSON.stringify(before)}`,
      20000,
      'history trace setup step',
    );
  }
  assert.ok(await evaluate(`document.getElementById('statusChip').textContent`) === 'Accepted',
    'debug setup did not reach Accepted');
  const historyUI = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    // Enter history view once, then alternate between the last two snapshots.
    document.getElementById('prevBtn').click();
    await sleep(10);
    const samples = [];
    let direction = 1;
    for (let i = 0; i < 20; i++) {
      const nextBtn = document.getElementById('nextBtn');
      const prevBtn = document.getElementById('prevBtn');
      let btn;
      if (direction > 0 && !nextBtn.disabled) btn = nextBtn;
      else if (direction < 0 && !prevBtn.disabled) btn = prevBtn;
      else {
        direction = -direction;
        btn = direction > 0 ? nextBtn : prevBtn;
      }
      if (!btn || btn.disabled) throw new Error('history buttons unavailable');
      const before = document.getElementById('stepCounter').textContent;
      const t = performance.now();
      btn.click();
      const after = document.getElementById('stepCounter').textContent;
      document.getElementById('boardPane').getBoundingClientRect();
      const elapsed = performance.now() - t;
      if (after === before) throw new Error('history navigation did not change snapshot');
      samples.push(elapsed);
      direction = btn.id === 'nextBtn' ? -1 : 1;
    }
    return {
      samples,
      step: document.getElementById('stepCounter').textContent.trim(),
      chip: document.getElementById('statusChip').textContent.trim(),
    };
  })()`);
  addMetric('History', 'ui.history.prev-next', 'ms', historyUI.samples,
    'Synchronous Previous/Next snapshot UI update (board + editor layout forced)');
  await clickWait('editCodeBtn', statusIs('Idle'));
  await restoreDefaults();

  // ----------------------------------------------------------------------
  // Large data UI: Debug pauses at entry with a 500-element array in scope
  // ----------------------------------------------------------------------
  await setLanguage('python3');
  await setCode(PY_SUM_LIST);
  await setField('testcaseInput', BIG_INPUT);
  await setField('expectedValue', String(BIG_RESULT));
  const largeDataUI = [];
  for (let i = 0; i < 4; i++) {
    const elapsed = await timedClickWait('debugBtn', statusIs('At entry'), 30000);
    const scopes = await evaluate(`({
      text: document.getElementById('scopes').innerText,
      rows: document.querySelectorAll('#scopes .var-row, #scopes [data-var-key]').length,
    })`);
    assert.match(scopes.text, /nums/);
    if (i > 0) largeDataUI.push(elapsed); // first run warms adapter/browser paths
    await clickWait('editCodeBtn', statusIs('Idle'));
  }
  addMetric('Large data', 'ui.large-data.debug-entry', 'ms', largeDataUI,
    'Click Debug → paused entry board with 500-element array (incl. state transfer)');
  await restoreDefaults();

  // ----------------------------------------------------------------------
  // Theme switching: synchronous toggle + full transition settle
  // ----------------------------------------------------------------------
  const themePerf = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const root = document.documentElement;
    const btn = document.getElementById('themeToggle');
    const pane = document.getElementById('editorPane');
    const sync = [];
    for (let i = 0; i < 8; i++) {
      const t = performance.now();
      btn.click();
      getComputedStyle(pane).backgroundColor;
      pane.getBoundingClientRect();
      sync.push(performance.now() - t);
      await sleep(30);
    }
    const settle = [];
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      btn.click();
      await new Promise((resolve) => {
        const check = () => {
          if (!root.classList.contains('theme-transition')) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });
      settle.push(performance.now() - t);
    }
    if (root.dataset.theme !== 'dark') btn.click();
    await sleep(280);
    return { sync, settle, finalTheme: root.dataset.theme, saved: localStorage.getItem('trace.theme') };
  })()`);
  addMetric('Theme', 'theme.toggle.sync', 'ms', themePerf.sync,
    'Theme click handler + forced style/layout recalculation');
  addMetric('Theme', 'theme.toggle.settle', 'ms', themePerf.settle,
    'Theme click → theme-transition class removed (configured ~260ms)');
  assert.equal(themePerf.finalTheme, 'dark');

  // ----------------------------------------------------------------------
  // Resizing: divider drag pointermove + forced layout
  // ----------------------------------------------------------------------
  const resizePerf = await evaluate(`(async () => {
    const split = document.getElementById('paneSplitter');
    const editor = document.getElementById('editorPane');
    const board = document.getElementById('boardPane');
    const initial = editor.getBoundingClientRect().width;
    const rect = split.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    const opts = (x) => ({
      bubbles: true, cancelable: true, clientX: x, clientY: startY,
      pointerId: 1, button: 0, pointerType: 'mouse',
    });
    split.dispatchEvent(new PointerEvent('pointerdown', opts(startX)));
    const samples = [];
    let minWidth = initial;
    let maxWidth = initial;
    for (let i = 0; i < 30; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const t = performance.now();
      split.dispatchEvent(new PointerEvent('pointermove', opts(startX + Math.sin(i / 3) * 140)));
      const width = editor.getBoundingClientRect().width;
      board.getBoundingClientRect();
      samples.push(performance.now() - t);
      minWidth = Math.min(minWidth, width);
      maxWidth = Math.max(maxWidth, width);
    }
    split.dispatchEvent(new PointerEvent('pointerup', opts(startX)));
    await new Promise((resolve) => setTimeout(resolve, 40));
    const resized = editor.getBoundingClientRect().width;
    split.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 220));
    const reset = editor.getBoundingClientRect().width;
    return { samples, initial, resized, reset, minWidth, maxWidth };
  })()`);
  addMetric('Resizing', 'resize.splitter.layout', 'ms', resizePerf.samples,
    'Divider pointermove → editor/board layout flush');
  assert.ok(resizePerf.maxWidth - resizePerf.minWidth > 20, 'splitter drag did not change pane width');
  assert.ok(Math.abs(resizePerf.reset - resizePerf.initial) < 1, 'double-click did not reset splitter');

  // ----------------------------------------------------------------------
  // Editor content: large source highlight + gutter rebuild
  // ----------------------------------------------------------------------
  const editorPerf = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const input = document.getElementById('codeInput');
    const results = [];
    for (let n = 0; n < 5; n++) {
      await sleep(90);
      const lines = [
        'class Solution:',
        '    def workload(self, nums: List[int]) -> int:',
        '        total = 0',
        '        for i, value in enumerate(nums):',
        '            if value > ' + n + ':',
        '                total += value * ' + (n + 1),
        '        return total',
      ];
      for (let i = 0; i < 1200; i++) {
        lines.push('        # filler comment line ' + (i + 1) + ' n=' + n + ' value=' + (i * 37) + ' label="candidate"');
      }
      const code = lines.join('\\n');
      const t = performance.now();
      input.value = code;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const sync = document.getElementById('highlightCode').textContent === code;
      const dt = performance.now() - t;
      if (!sync) {
        await new Promise((resolve) => {
          const started = performance.now();
          const check = () => {
            const done = document.getElementById('highlightCode').textContent === code
              || performance.now() - started > 3000;
            if (done) resolve();
            else requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        });
      }
      results.push({
        ms: sync ? dt : performance.now() - t,
        deferred: !sync,
        matched: document.getElementById('highlightCode').textContent === code,
        gutter: document.querySelectorAll('.gutter-line').length,
        lines: lines.length,
        bytes: code.length,
      });
    }
    return results;
  })()`);
  assert.ok(editorPerf.every((item) => item.matched && item.gutter === item.lines),
    `editor large-content render was incomplete: ${JSON.stringify(editorPerf)}`);
  addMetric('Editor', 'editor.large-content.render', 'ms', editorPerf.map((item) => item.ms),
    `Input event → highlight + ${editorPerf[0].lines} gutter lines (${Math.round(editorPerf[0].bytes / 1024)} KB source; includes render throttle)`);
  await setCode(PY_TWO_SUM);

  // ----------------------------------------------------------------------
  // Error navigation: Java multi-error compile diagnostics
  // ----------------------------------------------------------------------
  await setLanguage('java');
  await setMode('leetcode');
  await restoreDefaults();
  await setCode(JAVA_BROKEN);
  await setField('testcaseInput', 'x = 1');
  await setField('expectedValue', '');
  await timedClickWait('runBtn', statusIs('Compilation Error'), 50000);
  const diagSetup = await evaluate(`(() => {
    const count = Number(document.getElementById('diagCount').textContent.trim().split(' of ')[1]) || 1;
    return {
      count,
      markers: document.querySelectorAll('.gutter-line.has-diag').length,
      category: document.getElementById('errorBadge').textContent.trim(),
    };
  })()`);
  assert.equal(diagSetup.category, 'Compilation Error');
  assert.ok(diagSetup.count >= 3, `expected multiple compile diagnostics, got ${diagSetup.count}`);
  const diagPerf = await evaluate(`(async () => {
    const count = Number(document.getElementById('diagCount').textContent.trim().split(' of ')[1]) || 1;
    const nextBtn = document.getElementById('diagNext');
    const prevBtn = document.getElementById('diagPrev');
    const location = document.getElementById('diagLocation');
    const highlight = document.getElementById('diagHighlight');
    const samples = [];
    let index = 0;
    for (let i = 0; i < 20; i++) {
      const direction = index === 0 ? 1 : index === count - 1 ? -1 : (index < count / 2 ? 1 : -1);
      const btn = direction > 0 ? nextBtn : prevBtn;
      if (btn.disabled) throw new Error('diagnostic navigation button unexpectedly disabled');
      const before = location.textContent;
      const t = performance.now();
      btn.click();
      const after = location.textContent;
      highlight.getBoundingClientRect();
      samples.push(performance.now() - t);
      if (after === before) throw new Error('diagnostic navigation did not change selection');
      index += direction;
    }
    return { samples, count, markers: document.querySelectorAll('.gutter-line.has-diag').length };
  })()`);
  addMetric('Diagnostics', 'ui.error-navigation.click', 'ms', diagPerf.samples,
    `Click Next/Prev error → panel + highlight DOM/layout update (${diagPerf.count} diagnostics)`);
  assert.ok(diagPerf.markers >= diagPerf.count, 'not every diagnostic has a gutter marker');

  // ----------------------------------------------------------------------
  // Lifecycle UI: repeated Debug → Next → Stop → Edit Code
  // ----------------------------------------------------------------------
  await setLanguage('python3');
  await setMode('leetcode');
  await restoreDefaults();
  await setCode(PY_TWO_SUM);
  const lifecycleUI = await evaluate(`(async () => {
    const waitUntil = (predicate, timeout = 20000) => new Promise((resolve, reject) => {
      const started = performance.now();
      const tick = () => {
        let ok = false;
        try { ok = predicate(); } catch { ok = false; }
        if (ok) resolve();
        else if (performance.now() - started > timeout) reject(new Error('lifecycle wait timeout'));
        else setTimeout(tick, 0);
      };
      tick();
    });
    const busy = () => document.body.classList.contains('busy');
    const status = () => document.getElementById('statusChip').textContent;
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      document.getElementById('debugBtn').click();
      await waitUntil(() => !busy() && status() === 'At entry');
      document.getElementById('nextBtn').click();
      await waitUntil(() => !busy() && status() === 'Paused');
      document.getElementById('stopBtn').click();
      await waitUntil(() => !busy() && status() === 'Stopped');
      document.getElementById('editCodeBtn').click();
      await waitUntil(() => !busy() && status() === 'Idle');
      const elapsed = performance.now() - started;
      if (i > 0) samples.push(elapsed); // first cycle warms runtime/browser paths
    }
    return samples;
  })()`);
  addMetric('Lifecycle', 'ui.lifecycle.debug-stop-edit', 'ms', lifecycleUI,
    'Full Debug → Next → Stop → Edit cycle via UI controls, repeated 4x measured');

  assert.equal(pageErrors.length, 0, `page exceptions occurred: ${pageErrors.join(' | ')}`);

  const totalMs = performance.now() - benchmarkStart;
  const result = {
    application: 'TRACE',
    phase: 'Phase 4',
    generatedAt: startedAt,
    totalDurationMs: round(totalMs),
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      cpu: os.cpus()?.[0]?.model || 'unknown',
      cpuCount: os.cpus()?.length || 0,
      totalMemoryBytes: os.totalmem(),
      chrome: CHROME,
      serverPort: SERVER_PORT,
      debugPort: DEBUG_PORT,
      viewport: '1366x768',
    },
    metrics,
  };

  console.log('\n--- Summary table ---');
  let lastCategory = '';
  for (const metric of metrics) {
    if (metric.category !== lastCategory) {
      console.log(`\n[${metric.category}]`);
      lastCategory = metric.category;
    }
    console.log(
      `${metric.name.padEnd(36)} ${String(metric.n).padStart(2)}  median ${String(metric.median).padStart(9)} ms  p95 ${String(metric.p95).padStart(9)} ms  min ${String(metric.min).padStart(9)} ms  max ${String(metric.max).padStart(9)} ms`,
    );
  }
  console.log(`\nTotal benchmark duration: ${round(totalMs)} ms`);

  if (jsonOut) {
    const fullPath = path.resolve(jsonOut);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    console.log(`JSON written to ${fullPath}`);
  }
  console.log('\nBENCHMARK OK');
} finally {
  try { cdp?.socket?.close(); } catch { /* ignore */ }
  try { chrome.kill(); } catch { /* ignore */ }
  try { server.kill(); } catch { /* ignore */ }
  await wait(400);
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch { /* ignore */ }
}
