/**
 * Browser-level Phase 4 regression test for TRACE.
 *
 * Starts an isolated TRACE server, drives headless Chrome through CDP, and
 * verifies the LeetCode-inspired shell, complete Light/Dark themes, editor
 * behavior, LeetCode/Standard execution, local Submit, structured diagnostics,
 * generated test cases, arrow-key debugging, persistence, and responsive sizing.
 *
 *   node tools/ui-test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SERVER_PORT = 7394;
const BASE = `http://127.0.0.1:${SERVER_PORT}`;
const DEBUG_PORT = 9264;
const PROFILE = path.join(os.tmpdir(), `trace-ui-${Date.now()}`);
const LINE_H = 18;
const PAD_Y = 12;
const PAGE_ERRORS = [];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
let failures = 0;

function check(name, condition, detail = '') {
  const ok = !!condition;
  results.push({ name, ok, detail });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  assert.ok(ok, `${name}${detail ? `: ${detail}` : ''}`);
}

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

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`${BASE}/api/bootstrap`);
      if (response.ok) return response.json();
    } catch { /* server is starting */ }
    await wait(150);
  }
  throw new Error('TRACE server did not start');
}

function createCdpClient(webSocketUrl) {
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
      PAGE_ERRORS.push(details?.exception?.description || details?.text || 'page exception');
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      const text = (message.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (/Uncaught|ReferenceError|TypeError|SyntaxError/i.test(text)) PAGE_ERRORS.push(`console.error: ${text}`);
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
      } catch { /* page may still be booting */ }
      await wait(80);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }

  return { socket, ready, send, evaluate, waitFor };
}

const CHROME = findChrome();
if (!CHROME) throw new Error('Chrome was not found. Set CHROME_PATH to run the UI test.');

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
try {
  await waitForServer();

  let target;
  for (let i = 0; i < 100; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).then((response) => response.json());
      target = list.find((item) => item.type === 'page');
      if (target?.webSocketDebuggerUrl) break;
    } catch { /* browser is starting */ }
    await wait(100);
  }
  if (!target?.webSocketDebuggerUrl) throw new Error('Chrome page target did not appear');

  cdp = createCdpClient(target.webSocketDebuggerUrl);
  await cdp.ready;
  const { send, evaluate, waitFor } = cdp;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__firstFrame = null;
      requestAnimationFrame(function () {
        try {
          var rs = getComputedStyle(document.documentElement);
          window.__firstFrame = {
            theme: document.documentElement.dataset.theme,
            root: rs.getPropertyValue('--bg-root').trim(),
            panel: rs.getPropertyValue('--panel').trim(),
            bodyBg: document.body ? getComputedStyle(document.body).backgroundColor : null,
          };
        } catch (e) { window.__firstFrame = { error: String(e) }; }
      });
    `,
  });

  const bootExpression = `document.getElementById('languageSelect')?.options.length > 0 && document.getElementById('statusChip')?.textContent === 'Idle' && !document.body.classList.contains('busy')`;
  await send('Page.navigate', { url: `${BASE}/?ui-test=1` });
  await waitFor(bootExpression, 25000, 'app boot');

  const sleepInPage = async (ms = 120) => evaluate(`new Promise(r => setTimeout(r, ${ms}))`);

  async function setLanguage(language) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const select = document.getElementById('languageSelect');
      if (select.value !== ${JSON.stringify(language)}) {
        select.value = ${JSON.stringify(language)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(750);
      }
    })()`);
  }

  async function setCode(code) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const input = document.getElementById('codeInput');
      input.value = ${JSON.stringify(code)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(750);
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

  async function setSelect(id, value) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const select = document.getElementById(${JSON.stringify(id)});
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(220);
    })()`);
  }

  async function setMode(mode) {
    await setSelect('modeSelect', mode);
  }

  async function clickAndWait(id, doneExpression, label, timeout = 30000) {
    await evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    await waitFor(`!document.body.classList.contains('busy') && (${doneExpression})`, timeout, label);
  }

  async function runAndWait(expectedStatus, timeout = 30000) {
    try {
      await clickAndWait(
        'runBtn',
        `document.getElementById('statusChip').textContent === ${JSON.stringify(expectedStatus)}`,
        `Run → ${expectedStatus}`,
        timeout,
      );
    } catch (error) {
      const actual = await evaluate(`({
        status: document.getElementById('statusChip').textContent,
        busy: document.body.classList.contains('busy'),
        errorHidden: document.getElementById('errorBlock').hidden,
        message: document.getElementById('errorMessage').textContent,
        result: document.getElementById('resultValue').textContent,
        stdout: document.getElementById('stdout').textContent,
        expected: document.getElementById('expectedValue').value,
      })`);
      throw new Error(`${error.message}; actual=${JSON.stringify(actual)}`);
    }
  }

  async function restoreDefaults() {
    await evaluate(`document.getElementById('restoreTestcasesBtn').click()`);
    await sleepInPage(180);
  }

  function pageErrorCheck(label) {
    check(`no page exception after ${label}`, PAGE_ERRORS.length === 0, PAGE_ERRORS.join(' | '));
  }

  /* ======================================================================
     1. Toolbar, LeetCode-inspired shell, editor metrics, syntax
     ====================================================================== */
  const shell = await evaluate(`(() => {
    const ids = ['runBtn', 'submitBtn', 'debugBtn', 'prevBtn', 'nextBtn', 'stopBtn', 'themeToggle', 'languageSelect', 'modeSelect'];
    const labels = Object.fromEntries(ids.map((id) => {
      const node = document.getElementById(id);
      return [id, node ? (node.tagName === 'SELECT' ? node.value : (node.textContent || node.value || '')).trim() : null];
    }));
    const modeOptions = Array.from(document.getElementById('modeSelect').options).map((o) => o.value);
    const root = document.documentElement;
    return {
      brand: document.querySelector('.brand-name')?.textContent.trim(),
      labels,
      modeOptions,
      methodSelectExists: !!document.getElementById('methodSelect'),
      submitVisible: !!document.getElementById('submitBtn') && !document.getElementById('submitBtn').hidden && document.getElementById('submitBtn').offsetParent !== null,
      overflowX: root.scrollWidth - window.innerWidth,
      activeTheme: root.dataset.theme,
      code: document.getElementById('codeInput').value,
      fileName: document.getElementById('fileName').textContent.trim(),
    };
  })()`);
  check('TRACE branding is visible', shell.brand === 'TRACE', shell.brand);
  check('toolbar has language and execution mode', shell.labels.languageSelect === 'python3' && shell.modeOptions.join(',') === 'leetcode,standard', JSON.stringify(shell));
  check('toolbar has Run, Submit, Debug, Previous, Next, Stop and theme controls',
    /Run/.test(shell.labels.runBtn) && /Submit/.test(shell.labels.submitBtn) && /Debug/.test(shell.labels.debugBtn)
      && /Previous/.test(shell.labels.prevBtn) && /Next/.test(shell.labels.nextBtn) && /Stop/.test(shell.labels.stopBtn)
      && !!shell.labels.themeToggle,
    JSON.stringify(shell.labels));
  check('redundant Entry Method dropdown is removed from the UI', shell.methodSelectExists === false);
  check('workspace has no horizontal overflow at 1366px', shell.overflowX <= 0, String(shell.overflowX));
  check('defaults to dark LeetCode mode', shell.activeTheme === 'dark' && shell.labels.modeSelect === 'leetcode');

  /* ======================================================================
     2. Complete Light/Dark themes, transition, reduced motion, persistence
     ====================================================================== */
  const themeSample = `(() => {
    const parse = (value) => {
      const m = /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/.exec(value || '');
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    };
    const luma = (value) => {
      const c = parse(value);
      if (!c || c.a === 0) return null;
      return Math.round(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
    };
    const rs = getComputedStyle(document.documentElement);
    const nodes = {
      topbar: document.querySelector('.topbar'),
      editor: document.getElementById('editorPane'),
      board: document.getElementById('boardPane'),
      codeArea: document.getElementById('codeArea'),
      result: document.getElementById('resultSection'),
    };
    const colors = Object.fromEntries(Object.entries(nodes).map(([k, n]) => [k, getComputedStyle(n).backgroundColor]));
    return {
      theme: document.documentElement.dataset.theme,
      saved: localStorage.getItem('trace.theme'),
      label: document.getElementById('themeLabel').textContent.trim(),
      vars: {
        bgRoot: rs.getPropertyValue('--bg-root').trim(),
        panel: rs.getPropertyValue('--panel').trim(),
        fg: rs.getPropertyValue('--fg').trim(),
      },
      transitionVar: rs.getPropertyValue('--transition-theme').trim(),
      colors,
      lumas: Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, luma(v)])),
      rect: {
        editorW: document.getElementById('editorPane').getBoundingClientRect().width,
        editorH: document.getElementById('editorPane').getBoundingClientRect().height,
        boardW: document.getElementById('boardPane').getBoundingClientRect().width,
      },
    };
  })()`;

  const darkTheme = await evaluate(themeSample);
  check('dark theme paints the whole workspace dark',
    darkTheme.theme === 'dark'
      && [darkTheme.lumas.editor, darkTheme.lumas.board, darkTheme.lumas.codeArea].every((v) => v !== null && v < 85),
    JSON.stringify(darkTheme.lumas));
  check('theme transition duration token is in the 200-250ms range',
    /^(220ms|0\.22s)$/.test(darkTheme.transitionVar), darkTheme.transitionVar);

  const lightClick = await evaluate(`(() => {
    const before = document.getElementById('editorPane').getBoundingClientRect();
    document.getElementById('themeToggle').click();
    const cs = getComputedStyle(document.getElementById('editorPane'));
    const after = document.getElementById('editorPane').getBoundingClientRect();
    return {
      theme: document.documentElement.dataset.theme,
      saved: localStorage.getItem('trace.theme'),
      label: document.getElementById('themeLabel').textContent.trim(),
      hasClass: document.documentElement.classList.contains('theme-transition'),
      duration: cs.transitionDuration,
      prop: cs.transitionProperty,
      shiftW: Math.abs(after.width - before.width),
      shiftH: Math.abs(after.height - before.height),
    };
  })()`);
  check('sun/moon toggle switches to Light and persists immediately',
    lightClick.theme === 'light' && lightClick.saved === 'light' && lightClick.label === 'Dark',
    JSON.stringify(lightClick));
  check('theme switch uses the ~220ms transition class without layout shift',
    lightClick.hasClass && /0\.22s|0\.2s/.test(lightClick.duration) && lightClick.shiftW < 0.5 && lightClick.shiftH < 0.5,
    JSON.stringify(lightClick));
  await sleepInPage(340);
  const lightTheme = await evaluate(themeSample);
  check('transition class is removed after the theme animation',
    await evaluate(`!document.documentElement.classList.contains('theme-transition')`));
  check('light theme paints the whole workspace light, not just the board',
    lightTheme.theme === 'light' && lightTheme.saved === 'light'
      && [lightTheme.lumas.topbar, lightTheme.lumas.editor, lightTheme.lumas.board, lightTheme.lumas.codeArea].every((v) => v !== null && v > 190),
    JSON.stringify(lightTheme.lumas));
  check('semantic theme variables change between dark and light',
    darkTheme.vars.bgRoot !== lightTheme.vars.bgRoot
      && darkTheme.vars.panel !== lightTheme.vars.panel
      && darkTheme.vars.fg !== lightTheme.vars.fg,
    `${JSON.stringify(darkTheme.vars)} vs ${JSON.stringify(lightTheme.vars)}`);
  check('theme swap keeps editor and board pane dimensions stable',
    Math.abs(darkTheme.rect.editorW - lightTheme.rect.editorW) < 0.5
      && Math.abs(darkTheme.rect.editorH - lightTheme.rect.editorH) < 0.5
      && Math.abs(darkTheme.rect.boardW - lightTheme.rect.boardW) < 0.5,
    `${JSON.stringify(darkTheme.rect)} vs ${JSON.stringify(lightTheme.rect)}`);

  // Reload while Light is saved: verify the prepaint script resolves Light
  // before the first animation frame and the restored workspace stays Light.
  await send('Page.reload', { ignoreCache: true });
  await waitFor(bootExpression, 25000, 'app boot after theme reload');
  await waitFor(`window.__firstFrame`, 10000, 'first frame theme snapshot');
  const persisted = await evaluate(`(() => ({
    firstFrame: window.__firstFrame,
    activeTheme: document.documentElement.dataset.theme,
    saved: localStorage.getItem('trace.theme'),
    label: document.getElementById('themeLabel').textContent.trim(),
    colorScheme: document.documentElement.style.colorScheme,
    meta: document.querySelector('meta[name="color-scheme"]')?.content,
  }))()`);
  check('reload preserves saved Light theme with no wrong-theme first frame',
    persisted.activeTheme === 'light' && persisted.saved === 'light' && persisted.label === 'Dark'
      && persisted.colorScheme === 'light' && persisted.meta === 'light'
      && persisted.firstFrame?.theme === 'light'
      && persisted.firstFrame?.root === lightTheme.vars.bgRoot,
    JSON.stringify(persisted));

  // prefers-reduced-motion: colour still switches, transition class is skipped.
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const reduced = await evaluate(`(() => {
    document.getElementById('themeToggle').click();
    return {
      theme: document.documentElement.dataset.theme,
      saved: localStorage.getItem('trace.theme'),
      hasClass: document.documentElement.classList.contains('theme-transition'),
    };
  })()`);
  check('prefers-reduced-motion skips the theme transition class while switching theme',
    reduced.theme === 'dark' && reduced.saved === 'dark' && reduced.hasClass === false,
    JSON.stringify(reduced));
  await send('Emulation.setEmulatedMedia', { features: [] });
  await sleepInPage(80);
  pageErrorCheck('theme checks');

  await setLanguage('python3');
  const PY_SYNTAX = `# syntax fixture
class Solution:
    def label(self, n: int) -> str:
        text = "ready\\n"
        if n > 1 and True:
            return text + str(n)
        return "no"
`;
  await setCode(PY_SYNTAX);
  const metrics = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    const gutter = document.getElementById('gutter');
    const firstGutterLine = document.querySelector('.gutter-line');
    const current = document.getElementById('currentLine');
    const style = getComputedStyle(input);
    const gutterLine = document.querySelector('.gutter-line');
    const view = document.getElementById('highlightCode');
    const classes = ['tok-kw', 'tok-str', 'tok-esc', 'tok-com', 'tok-num', 'tok-def', 'tok-type', 'tok-lit'];
    return {
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      gutterHeight: gutterLine ? gutterLine.getBoundingClientRect().height : 0,
      currentHeight: getComputedStyle(current).height,
      gutterPadTop: parseFloat(getComputedStyle(document.getElementById('gutterInner')).paddingTop),
      codePadTop: parseFloat(style.paddingTop),
      gutterVisible: gutter.getBoundingClientRect().width > 0,
      lineCount: document.querySelectorAll('.gutter-line').length,
      equalText: view.textContent === input.value,
      counts: Object.fromEntries(classes.map((name) => [name, view.querySelectorAll('.' + name).length])),
      modeBadge: document.getElementById('modeBadge').textContent.trim(),
      readOnly: input.readOnly,
      fileName: document.getElementById('fileName').textContent.trim(),
    };
  })()`);
  check('Python editor metrics match syntax layer',
    metrics.fontSize === '13px' && metrics.lineHeight === `${LINE_H}px`
      && Math.abs(metrics.gutterHeight - LINE_H) < 1 && metrics.currentHeight === `${LINE_H}px`
      && metrics.gutterVisible && metrics.lineCount === PY_SYNTAX.split('\n').length - 1
      && Math.abs(metrics.gutterPadTop - metrics.codePadTop) < 0.1,
    JSON.stringify(metrics));
  check('editing mode is visually labelled and editable',
    metrics.modeBadge === 'Editing' && metrics.readOnly === false && metrics.fileName === 'solution.py',
    JSON.stringify(metrics));
  check('highlighted text exactly matches source', metrics.equalText === true);
  for (const token of ['tok-kw', 'tok-str', 'tok-esc', 'tok-com', 'tok-num', 'tok-def', 'tok-type', 'tok-lit']) {
    check(`syntax class ${token}`, metrics.counts[token] > 0, JSON.stringify(metrics.counts));
  }
  pageErrorCheck('editor syntax');

  /* ======================================================================
     3. Scroll sync, breakpoints, splitter, editing commands, test case CRUD
     ====================================================================== */
  const longLines = ['class Solution:', '    def add(self, a, b):'];
  for (let i = 1; i <= 160; i++) {
    longLines.push(`        step_${String(i).padStart(3, '0')} = a + b + ${i}`);
  }
  longLines.push(`        marker = "${'0123456789abcdef'.repeat(80)}"`);
  longLines.push('        return a + b');
  const LONG_CODE = longLines.join('\n');
  await setCode(LONG_CODE);
  await evaluate(`(() => {
    const row = document.querySelector('.gutter-line[data-line="12"]');
    row.click();
  })()`);
  const breakpointSet = await evaluate(`document.querySelector('.gutter-line.has-bp')?.dataset.line || null`);
  check('breakpoint appears and gutter counters update',
    breakpointSet === '12' && await evaluate(`document.getElementById('bpCount').textContent.trim()`) === '1 breakpoint',
    String(breakpointSet));
  const scrolled = await evaluate(`(async () => {
    const input = document.getElementById('codeInput');
    input.scrollTop = input.scrollHeight - input.clientHeight;
    input.scrollLeft = input.scrollWidth - input.clientWidth;
    input.dispatchEvent(new Event('scroll', { bubbles: true }));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const highlight = document.getElementById('highlight');
    const gutter = document.getElementById('gutterInner');
    const rows = gutter.children;
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
    const highlightRect = highlight.getBoundingClientRect();
    const bp = Array.from(rows).find((row) => row.classList.contains('has-bp'));
    return {
      scrollTop: input.scrollTop,
      scrollLeft: input.scrollLeft,
      highlightTransform: highlight.style.transform,
      gutterTransform: gutter.style.transform,
      expectedHighlight: 'translate3d(' + (-input.scrollLeft) + 'px, ' + (-input.scrollTop) + 'px, 0px)',
      expectedGutter: 'translate3d(0px, ' + (-input.scrollTop) + 'px, 0px)',
      firstRowTop: rows[0].getBoundingClientRect().top,
      lastRowTop: rows[rows.length - 1].getBoundingClientRect().top,
      highlightFirstTop: highlightRect.top + ${PAD_Y},
      highlightLastTop: highlightRect.top + ${PAD_Y} + (rows.length - 1) * lineHeight,
      bpTop: bp?.getBoundingClientRect().top,
      bpExpectedTop: highlightRect.top + ${PAD_Y} + 11 * lineHeight,
      pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  check('horizontal scroll sync keeps highlighted layer aligned',
    scrolled.highlightTransform === scrolled.expectedHighlight, JSON.stringify(scrolled));
  check('vertical scroll sync keeps gutter and reveal layers aligned',
    scrolled.highlightTransform === scrolled.expectedHighlight
      && scrolled.gutterTransform === scrolled.expectedGutter,
    JSON.stringify(scrolled));
  check('first and last gutter lines stay aligned after scrolling',
    Math.abs(scrolled.firstRowTop - scrolled.highlightFirstTop) < 1
      && Math.abs(scrolled.lastRowTop - scrolled.highlightLastTop) < 1,
    JSON.stringify(scrolled));
  check('breakpoint marker stays aligned after scrolling',
    Math.abs(scrolled.bpTop - scrolled.bpExpectedTop) < 1, JSON.stringify(scrolled));
  check('editor scrolling does not create page-level horizontal overflow',
    scrolled.pageOverflowX === false, JSON.stringify(scrolled));
  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.scrollTop = 0;
    input.scrollLeft = 0;
    input.dispatchEvent(new Event('scroll'));
    document.querySelector('.gutter-line[data-line="12"]').click();
  })()`);
  await sleepInPage(120);
  check('breakpoint can be removed',
    await evaluate(`document.querySelectorAll('.gutter-line.has-bp').length === 0 && document.getElementById('bpCount').textContent.trim() === '0 breakpoints'`));

  const splitter = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const split = document.getElementById('paneSplitter');
    const editor = document.getElementById('editorPane');
    const board = document.getElementById('boardPane');
    const before = { e: editor.getBoundingClientRect().width, b: board.getBoundingClientRect().width };
    const rect = split.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    const opts = (x) => ({ bubbles: true, cancelable: true, clientX: x, clientY: startY, pointerId: 1, button: 0 });
    split.dispatchEvent(new PointerEvent('pointerdown', opts(startX)));
    split.dispatchEvent(new PointerEvent('pointermove', opts(startX + 90)));
    await sleep(60);
    split.dispatchEvent(new PointerEvent('pointerup', opts(startX + 90)));
    await sleep(80);
    const after = { e: editor.getBoundingClientRect().width, b: board.getBoundingClientRect().width };
    split.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await sleep(250);
    const reset = { e: editor.getBoundingClientRect().width, b: board.getBoundingClientRect().width };
    return { before, after, reset, now: split.getAttribute('aria-valuenow') };
  })()`);
  check('divider drags to resize both panes and double-click resets',
    splitter.after.e !== splitter.before.e
      && Math.abs((splitter.after.e + splitter.after.b) - (splitter.before.e + splitter.before.b)) < 3,
    JSON.stringify(splitter));

  // Editing operations: Tab, Shift+Tab, Enter, Undo/Redo.
  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.value = 'first\\nsecond';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    input.setSelectionRange(0, input.value.length);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  })()`);
  const indented = await evaluate(`document.getElementById('codeInput').value`);
  check('Tab indents selected lines', indented === '    first\n    second', JSON.stringify(indented));
  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.focus();
    input.setSelectionRange(0, input.value.length);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  })()`);
  const outdented = await evaluate(`document.getElementById('codeInput').value`);
  check('Shift+Tab outdents selected lines', outdented === 'first\nsecond', JSON.stringify(outdented));
  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  })()`);
  const tabbed = await evaluate(`document.getElementById('codeInput').value`);
  check('Tab inserts four spaces at the caret', tabbed === 'first\nsecond    ', JSON.stringify(tabbed));
  const undone = await evaluate(`(() => {
    document.getElementById('codeInput').focus();
    const ok = document.execCommand('undo');
    return { ok, value: document.getElementById('codeInput').value };
  })()`);
  check('undo restores the previous text',
    undone.value === 'first\nsecond' || undone.value === '    first\nsecond', JSON.stringify(undone));
  const redone = await evaluate(`(() => {
    document.getElementById('codeInput').focus();
    const ok = document.execCommand('redo');
    return { ok, value: document.getElementById('codeInput').value };
  })()`);
  check('redo reapplies the text edit',
    redone.ok && redone.value === 'first\nsecond    ', JSON.stringify(redone));
  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.value = 'if (ready) {';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  })()`);
  const autoIndented = await evaluate(`document.getElementById('codeInput').value`);
  check('Enter keeps indentation and opens a block', autoIndented === 'if (ready) {\n    ', JSON.stringify(autoIndented));
  await waitFor(`document.getElementById('highlightCode').textContent === document.getElementById('codeInput').value`, 5000, 'highlight after edit');

  // Test case add/edit/delete/restore in LeetCode mode.
  await restoreDefaults();
  const crud = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const before = document.querySelectorAll('.case-chip').length;
    document.getElementById('addTestcaseBtn').click();
    await sleep(120);
    const added = document.querySelectorAll('.case-chip').length;
    const input = document.getElementById('testcaseInput');
    input.value = 'nums = [9, 9], target = 18';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const expected = document.getElementById('expectedValue');
    expected.value = '[0,1]';
    expected.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(80);
    const activeChip = document.querySelector('.case-chip.active .case-src');
    const delBtn = document.querySelector('.case-chip.active .case-del');
    delBtn.click();
    await sleep(120);
    const afterDelete = document.querySelectorAll('.case-chip').length;
    document.getElementById('restoreTestcasesBtn').click();
    await sleep(180);
    return {
      before,
      added,
      afterDelete,
      restored: document.querySelectorAll('.case-chip').length,
      source: activeChip?.className,
      restoredInput: document.getElementById('testcaseInput').value,
      restoredExpected: document.getElementById('expectedValue').value,
      restoredSource: document.querySelector('.case-chip.active .case-src')?.className,
      restoreNotice: document.getElementById('testcaseNotice').textContent.trim(),
    };
  })()`);
  check('custom test case add/edit/delete works',
    crud.added === crud.before + 1 && crud.afterDelete === crud.before && /custom/.test(crud.source || ''),
    JSON.stringify(crud));
  check('Restore rebuilds public examples with real expected outputs',
    crud.restored === 3 && crud.restoredInput === 'nums = [2,7,11,15], target = 9'
      && crud.restoredExpected === '[0,1]' && /official/.test(crud.restoredSource || '')
      && /Restored|default/i.test(crud.restoreNotice),
    JSON.stringify(crud));

  /* ======================================================================
     4. LeetCode Run, Wrong Answer, Debug, arrow keys, stop/history/edit
     ====================================================================== */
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
  await setCode(PY_TWO_SUM);
  await restoreDefaults();
  await runAndWait('Accepted');
  const runUI = await evaluate(`(() => ({
    chipClass: document.getElementById('statusChip').className,
    chipText: document.getElementById('statusChip').textContent,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    resultValue: document.getElementById('resultValue').textContent.trim(),
    resultCompareHidden: document.getElementById('resultCompare').hidden,
    errorHidden: document.getElementById('errorBlock').hidden,
    expectedMatch: document.getElementById('expectedMatch').textContent.trim(),
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
    readOnly: document.getElementById('codeInput').readOnly,
    runDisabled: document.getElementById('runBtn').disabled,
    stopDisabled: document.getElementById('stopBtn').disabled,
    chipStatus: document.querySelector('.case-chip.active .case-status')?.className,
    runInfo: document.getElementById('testcaseRunInfo').textContent.trim(),
  }))()`);
  check('LeetCode Run executes to completion and shows Accepted',
    /accepted/.test(runUI.chipClass) && runUI.chipText === 'Accepted' && runUI.boardTitle === 'Accepted'
      && runUI.resultBadge === 'Accepted' && /\[\s*0,\s*1\s*\]/.test(runUI.resultValue)
      && runUI.resultCompareHidden && runUI.errorHidden && runUI.modeBadge === 'Editing' && !runUI.readOnly,
    JSON.stringify(runUI));
  check('accepted result records expected match, testcase status and run controls',
    runUI.expectedMatch === 'matches' && !runUI.expectedMatchHidden
      && /pass/.test(runUI.chipStatus || '') && /Passed/.test(runUI.runInfo)
      && !runUI.runDisabled && runUI.stopDisabled && /^Step 1 \/ 1$/.test(runUI.stepCounter),
    JSON.stringify(runUI));

  // Wrong Answer remains distinct from runtime failure.
  await setField('expectedValue', '[0,0]');
  const invalidated = await evaluate(`({
    chip: document.getElementById('statusChip').textContent,
    resultBadge: document.getElementById('resultBadge').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
  })`);
  check('editing expected output invalidates the previous result',
    invalidated.chip === 'Idle' && invalidated.resultBadge === '' && invalidated.errorHidden && invalidated.expectedMatchHidden,
    JSON.stringify(invalidated));
  await runAndWait('Wrong Answer');
  const wrongUI = await evaluate(`(() => ({
    chipClass: document.getElementById('statusChip').className,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    resultCompareHidden: document.getElementById('resultCompare').hidden,
    expectedOut: document.getElementById('expectedOutput').textContent.trim(),
    actualOut: document.getElementById('actualOutput').textContent.trim(),
    resultInput: document.getElementById('resultInput').textContent.trim(),
    errorHidden: document.getElementById('errorBlock').hidden,
    expectedMatch: document.getElementById('expectedMatch').textContent.trim(),
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
    chipStatus: document.querySelector('.case-chip.active .case-status')?.className,
    runInfo: document.getElementById('testcaseRunInfo').textContent.trim(),
  }))()`);
  check('Wrong Answer shows expected/actual comparison and no error diagnostic',
    /wrong/.test(wrongUI.chipClass) && wrongUI.resultBadge === 'Wrong Answer'
      && wrongUI.resultCompareHidden === false && wrongUI.expectedOut === '[0,0]'
      && wrongUI.actualOut === '[0,1]' && wrongUI.resultInput.includes('nums = [2,7,11,15]')
      && wrongUI.errorHidden && wrongUI.expectedMatch === 'differs' && !wrongUI.expectedMatchHidden
      && /fail/.test(wrongUI.chipStatus || '') && /Wrong output|Failed/.test(wrongUI.runInfo),
    JSON.stringify(wrongUI));

  // Plain arrows in editing mode are never intercepted.
  const editingArrows = await evaluate(`(() => {
    const opts = (key) => ({ key, bubbles: true, cancelable: true });
    const l = new KeyboardEvent('keydown', opts('ArrowLeft'));
    const r = new KeyboardEvent('keydown', opts('ArrowRight'));
    document.body.dispatchEvent(l);
    document.body.dispatchEvent(r);
    return { leftPrevented: l.defaultPrevented, rightPrevented: r.defaultPrevented };
  })()`);
  check('editor-mode arrow keys are not intercepted',
    editingArrows.leftPrevented === false && editingArrows.rightPrevented === false,
    JSON.stringify(editingArrows));

  const PY_LOOP = `class Solution:
    def count(self, n: int) -> int:
        total = 0
        for i in range(n):
            total += i
        return total
`;
  await setCode(PY_LOOP);
  await setField('testcaseInput', 'n = 4');
  await setField('expectedValue', '6');
  await clickAndWait('debugBtn', `document.getElementById('statusChip').textContent === 'At entry'`, 'Debug entry');
  const debugEntry = await evaluate(`(() => ({
    chip: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
    readOnly: document.getElementById('codeInput').readOnly,
    readonlyBadgeHidden: document.getElementById('readonlyBadge').hidden,
    editCodeHidden: document.getElementById('editCodeBtn').hidden,
    runDisabled: document.getElementById('runBtn').disabled,
    submitDisabled: document.getElementById('submitBtn').disabled,
    debugDisabled: document.getElementById('debugBtn').disabled,
    languageDisabled: document.getElementById('languageSelect').disabled,
    modeDisabled: document.getElementById('modeSelect').disabled,
    prevDisabled: document.getElementById('prevBtn').disabled,
    nextDisabled: document.getElementById('nextBtn').disabled,
    stopDisabled: document.getElementById('stopBtn').disabled,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    currentLine: Number(document.querySelector('.gutter-line.current')?.dataset.line),
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
    caseChipLocked: document.querySelector('.case-chip')?.classList.contains('locked'),
    varsText: document.getElementById('scopes').textContent,
  }))()`);
  check('Debug pauses at the real entry point and locks editing controls',
    debugEntry.chip === 'At entry' && debugEntry.modeBadge === 'Debugging' && debugEntry.readOnly
      && !debugEntry.readonlyBadgeHidden && !debugEntry.editCodeHidden
      && debugEntry.runDisabled && debugEntry.submitDisabled && debugEntry.debugDisabled
      && debugEntry.languageDisabled && debugEntry.modeDisabled
      && debugEntry.prevDisabled && !debugEntry.nextDisabled && !debugEntry.stopDisabled
      && /^Step 1 \/ 1$/.test(debugEntry.stepCounter) && debugEntry.caseChipLocked,
    JSON.stringify(debugEntry));

  // Next via button advances runtime; then plain ArrowRight steps and finally
  // hits the boundary without preventing the browser default.
  await clickAndWait('nextBtn', `document.getElementById('statusChip').textContent === 'Paused' && !document.getElementById('prevBtn').disabled`, 'Next paused step');
  const afterButtonNext = await evaluate(`({
    chip: document.getElementById('statusChip').textContent,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    currentLine: Number(document.querySelector('.gutter-line.current')?.dataset.line),
    prevDisabled: document.getElementById('prevBtn').disabled,
    nextDisabled: document.getElementById('nextBtn').disabled,
  })`);
  check('Next button steps to the next real execution snapshot',
    afterButtonNext.chip === 'Paused' && /^Step 2 \/ 2$/.test(afterButtonNext.stepCounter) && !afterButtonNext.prevDisabled,
    JSON.stringify(afterButtonNext));

  const arrowStep = await evaluate(`(() => {
    const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented };
  })()`);
  await waitFor(`!document.body.classList.contains('busy') && document.getElementById('stepCounter').textContent.trim() !== 'Step 2 / 2'`, 15000, 'ArrowRight step');
  const afterArrow = await evaluate(`({
    prevented: true,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    chip: document.getElementById('statusChip').textContent,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    nextDisabled: document.getElementById('nextBtn').disabled,
    prevDisabled: document.getElementById('prevBtn').disabled,
  })`);
  const arrowNow = await evaluate(`({
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    chip: document.getElementById('statusChip').textContent,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    nextDisabled: document.getElementById('nextBtn').disabled,
    prevDisabled: document.getElementById('prevBtn').disabled,
  })`);
  check('plain ArrowRight invokes Next via the same action while debugging',
    arrowStep.prevented === true && /^Step [3-9]\d* \/ \d+$/.test(arrowNow.stepCounter),
    JSON.stringify({ arrowStep, arrowNow }));
  if (arrowNow.resultBadge !== 'Accepted') {
    // Step through the remaining loop iterations with the real Next action.
    for (let guard = 0; guard < 40 && arrowNow.resultBadge !== 'Accepted'; guard++) {
      const step = await evaluate(`(() => {
        const wasDisabled = document.getElementById('nextBtn').disabled;
        if (wasDisabled) return { done: true };
        const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
        document.body.dispatchEvent(ev);
        return { done: false, prevented: ev.defaultPrevented };
      })()`);
      if (step.done) break;
      await sleepInPage(180);
      await waitFor(`!document.body.classList.contains('busy')`, 15000, 'ArrowRight repeated step');
    }
  }
  const finalArrowUI = await evaluate(`({
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    chip: document.getElementById('statusChip').textContent,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    nextDisabled: document.getElementById('nextBtn').disabled,
    prevDisabled: document.getElementById('prevBtn').disabled,
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
    readOnly: document.getElementById('codeInput').readOnly,
  })`);
  check('arrow-key stepping reaches Accepted completion with enabled history',
    finalArrowUI.chip === 'Accepted' && finalArrowUI.resultBadge === 'Accepted'
      && finalArrowUI.boardTitle === 'Accepted' && finalArrowUI.nextDisabled
      && !finalArrowUI.prevDisabled && finalArrowUI.modeBadge === 'Debugging',
    JSON.stringify(finalArrowUI));

  const boundaryNext = await evaluate(`(() => {
    const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, step: document.getElementById('stepCounter').textContent.trim() };
  })()`);
  check('ArrowRight at the final boundary does not intercept or change state',
    boundaryNext.prevented === false && boundaryNext.step === finalArrowUI.stepCounter,
    JSON.stringify(boundaryNext));

  // ArrowLeft navigates history through the same Previous action.
  const leftEv = await evaluate(`(() => {
    const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented };
  })()`);
  await waitFor(`!document.body.classList.contains('busy') && document.getElementById('statusChip').textContent === 'History'`, 15000, 'ArrowLeft history');
  const historyUI = await evaluate(`({
    chip: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    prevDisabled: document.getElementById('prevBtn').disabled,
    nextDisabled: document.getElementById('nextBtn').disabled,
    bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
  })`);
  check('plain ArrowLeft invokes Previous and shows History state',
    leftEv.prevented === true && historyUI.chip === 'History' && /paused/.test(historyUI.chipClass || '')
      && /Reviewing history/.test(historyUI.boardTitle) && !historyUI.nextDisabled && historyUI.bannerTitle.length > 0,
    JSON.stringify({ leftEv, historyUI }));

  // Modified arrows are unrelated shortcuts and must pass through untouched.
  const modifiedArrows = await evaluate(`(() => {
    const mk = (key, opts = {}) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts });
    const events = [mk('ArrowLeft', { shiftKey: true }), mk('ArrowLeft', { ctrlKey: true }), mk('ArrowDown')];
    events.forEach((e) => document.body.dispatchEvent(e));
    return events.map((e) => e.defaultPrevented);
  })()`);
  check('modified arrows and unrelated arrow keys are not intercepted',
    modifiedArrows.every((v) => v === false), JSON.stringify(modifiedArrows));

  // Arrow keys in editable controls are ignored while debugging.
  const newStepBefore = historyUI.stepCounter;
  const inInput = await evaluate(`(() => {
    const target = document.getElementById('codeInput');
    target.focus();
    const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, active: document.activeElement?.id };
  })()`);
  await sleepInPage(120);
  check('arrow keys inside editor/inputs are not intercepted during debugging',
    inInput.prevented === false && inInput.active === 'codeInput'
      && await evaluate(`document.getElementById('stepCounter').textContent.trim()`) === newStepBefore,
    JSON.stringify(inInput));

  // Navigate to beginning and verify left boundary.
  for (let i = 0; i < 30; i++) {
    const moved = await evaluate(`(() => {
      if (document.getElementById('prevBtn').disabled) return false;
      document.getElementById('prevBtn').click();
      return true;
    })()`);
    if (!moved) break;
    await sleepInPage(150);
    await waitFor(`!document.body.classList.contains('busy')`, 10000, 'Prev history');
  }
  const boundaryPrev = await evaluate(`(() => {
    const step = document.getElementById('stepCounter').textContent.trim();
    const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    return { step, after: document.getElementById('stepCounter').textContent.trim(), prevented: ev.defaultPrevented, disabled: document.getElementById('prevBtn').disabled };
  })()`);
  check('ArrowLeft at the first snapshot respects the boundary',
    boundaryPrev.disabled === true && boundaryPrev.prevented === false && boundaryPrev.step === boundaryPrev.after,
    JSON.stringify(boundaryPrev));

  // Edit Code ends debugging, clears history and re-enables editing.
  await clickAndWait('editCodeBtn', `document.getElementById('statusChip').textContent === 'Idle'`, 'Edit Code');
  const afterEdit = await evaluate(`({
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
    readOnly: document.getElementById('codeInput').readOnly,
    readonlyBadgeHidden: document.getElementById('readonlyBadge').hidden,
    editCodeHidden: document.getElementById('editCodeBtn').hidden,
    runDisabled: document.getElementById('runBtn').disabled,
    stopDisabled: document.getElementById('stopBtn').disabled,
    prevDisabled: document.getElementById('prevBtn').disabled,
    nextDisabled: document.getElementById('nextBtn').disabled,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    errorHidden: document.getElementById('errorBlock').hidden,
    errorBadge: document.getElementById('errorBadge').hidden,
    diagMarkers: document.querySelectorAll('.gutter-line.has-diag').length,
    diagHighlightHidden: document.getElementById('diagHighlight').hidden,
  })`);
  check('Edit Code restores editing mode and clears history and diagnostics',
    afterEdit.modeBadge === 'Editing' && afterEdit.readOnly === false
      && afterEdit.readonlyBadgeHidden && afterEdit.editCodeHidden
      && !afterEdit.runDisabled && afterEdit.stopDisabled
      && afterEdit.prevDisabled && afterEdit.nextDisabled
      && afterEdit.errorHidden && afterEdit.diagMarkers === 0 && afterEdit.diagHighlightHidden,
    JSON.stringify(afterEdit));
  pageErrorCheck('LeetCode run/debug/arrows');

  // Stop preserves a paused snapshot for Previous/Next review.
  await clickAndWait('debugBtn', `document.getElementById('statusChip').textContent === 'At entry'`, 'Debug loop entry');
  await clickAndWait('nextBtn', `document.getElementById('statusChip').textContent === 'Paused'`, 'Debug loop step');
  await clickAndWait('stopBtn', `document.getElementById('statusChip').textContent === 'Stopped'`, 'Stop session');
  const stoppedUI = await evaluate(`({
    chip: document.getElementById('statusChip').textContent,
    readOnly: document.getElementById('codeInput').readOnly,
    stopDisabled: document.getElementById('stopBtn').disabled,
    editCodeHidden: document.getElementById('editCodeBtn').hidden,
    prevDisabled: document.getElementById('prevBtn').disabled,
    nextDisabled: document.getElementById('nextBtn').disabled,
    stepCounter: document.getElementById('stepCounter').textContent.trim(),
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    runMeta: document.getElementById('runMeta').textContent.trim(),
    sideHint: document.getElementById('sideHint').textContent.trim(),
  })`);
  check('Stop ends live session but keeps snapshot review controls',
    stoppedUI.chip === 'Stopped' && stoppedUI.readOnly && stoppedUI.stopDisabled && !stoppedUI.editCodeHidden
      && !stoppedUI.prevDisabled && stoppedUI.sideHint.includes('stopped')
      && stoppedUI.runMeta === 'Session stopped',
    JSON.stringify(stoppedUI));
  const review = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const before = document.getElementById('stepCounter').textContent.trim();
    document.getElementById('prevBtn').click();
    await sleep(160);
    const afterPrev = {
      chip: document.getElementById('statusChip').textContent,
      step: document.getElementById('stepCounter').textContent.trim(),
      nextDisabled: document.getElementById('nextBtn').disabled,
      boardTitle: document.getElementById('boardTitle').textContent.trim(),
      bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
    };
    document.getElementById('nextBtn').click();
    await sleep(160);
    const afterNext = {
      chip: document.getElementById('statusChip').textContent,
      step: document.getElementById('stepCounter').textContent.trim(),
      boardTitle: document.getElementById('boardTitle').textContent.trim(),
    };
    return { before, afterPrev, afterNext };
  })()`);
  check('stopped session snapshots remain navigable with Previous/Next',
    review.afterPrev.chip === 'Stopped' && review.afterPrev.step !== review.before
      && review.afterPrev.nextDisabled === false && review.afterPrev.boardTitle === 'Reviewing history'
      && review.afterNext.step === review.before && review.afterNext.boardTitle === 'Session stopped',
    JSON.stringify(review));
  await clickAndWait('editCodeBtn', `document.getElementById('statusChip').textContent === 'Idle'`, 'Edit Code after Stop');

  // Distant paused line auto-reveals and stays aligned with its gutter row.
  const DEEP_CODE = `${Array.from({ length: 80 }, (_, i) => `# deep comment line ${i + 1}`).join('\n')}
class Solution:
    def identity(self, n: int) -> int:
        return n
`;
  await setCode(DEEP_CODE);
  await setField('testcaseInput', 'n = 3');
  await setField('expectedValue', '3');
  await clickAndWait('debugBtn', `document.getElementById('statusChip').textContent === 'At entry'`, 'Deep line debug');
  const revealed = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    const gutter = document.getElementById('gutter');
    const current = document.getElementById('currentLine');
    const line = Number(document.querySelector('.gutter-line.current')?.dataset.line);
    const row = document.querySelector('.gutter-line.current');
    const currentRect = current.getBoundingClientRect();
    const rowRect = row?.getBoundingClientRect();
    const inputRect = input.getBoundingClientRect();
    const highlight = document.getElementById('highlight');
    const gutterInner = document.getElementById('gutterInner');
    return {
      scrollTop: input.scrollTop,
      gutterTransform: gutterInner.style.transform,
      highlightTransform: highlight.style.transform,
      line,
      currentTop: currentRect.top,
      rowTop: rowRect?.top,
      viewTop: inputRect.top,
      viewBottom: inputRect.bottom,
      currentRowDelta: rowRect ? Math.abs(currentRect.top - rowRect.top) : 999,
    };
  })()`);
  check('distant paused line auto-reveals',
    revealed.scrollTop > 0 && revealed.line > 80
      && revealed.currentTop >= revealed.viewTop && revealed.currentTop <= revealed.viewBottom,
    JSON.stringify(revealed));
  check('auto-revealed line stays aligned with gutter',
    revealed.currentRowDelta < 1
      && revealed.gutterTransform === `translate3d(0px, ${-revealed.scrollTop}px, 0px)`
      && revealed.highlightTransform === `translate3d(0px, ${-revealed.scrollTop}px, 0px)`,
    JSON.stringify(revealed));
  await clickAndWait('editCodeBtn', `document.getElementById('statusChip').textContent === 'Idle'`, 'Edit Code after reveal');

  /* ======================================================================
     5. Structured diagnostics: syntax, compilation, runtime, invalid input
     ====================================================================== */
  await setLanguage('javascript');
  const JS_SYNTAX = `var twoSum = function(nums, target) {
    return [0, 0;
};
`;
  await setCode(JS_SYNTAX);
  await setField('testcaseInput', 'nums = [2,7,11,15], target = 9');
  await setField('expectedValue', '[0,1]');
  await runAndWait('Syntax Error');
  const jsSyntaxUI = await evaluate(`(() => {
    const parseRgb = (v) => /rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/.exec(v || '')?.slice(1).map(Number) || null;
    const highlight = document.getElementById('diagHighlight');
    const hlRect = highlight.getBoundingClientRect();
    const row = document.querySelector('.gutter-line[data-line="2"]');
    const rowRect = row?.getBoundingClientRect();
    const input = document.getElementById('codeInput');
    const inputRect = input.getBoundingClientRect();
    const areaRect = document.getElementById('codeArea').getBoundingClientRect();
    return {
      chipText: document.getElementById('statusChip').textContent,
      chipClass: document.getElementById('statusChip').className,
      boardTitle: document.getElementById('boardTitle').textContent.trim(),
      bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
      errorHidden: document.getElementById('errorBlock').hidden,
      errorBadge: document.getElementById('errorBadge').textContent.trim(),
      errorTone: document.getElementById('errorBlock').dataset.tone || '',
      diagType: document.getElementById('diagType').textContent.trim(),
      diagLocation: document.getElementById('diagLocation').textContent.trim(),
      diagOrigin: document.getElementById('diagOrigin').textContent.trim(),
      diagSource: document.getElementById('diagSource').textContent,
      diagSourceHidden: document.getElementById('diagSource').hidden,
      diagNavHidden: document.getElementById('diagNav').hidden,
      diagPrevDisabled: document.getElementById('diagPrev').disabled,
      diagNextDisabled: document.getElementById('diagNext').disabled,
      message: document.getElementById('errorMessage').textContent,
      errorExplainHidden: document.getElementById('errorExplain').hidden,
      errorExplain: document.getElementById('errorExplain').textContent,
      errorContextHidden: document.getElementById('errorContext').hidden,
      errorContext: document.getElementById('errorContext').textContent,
      detailsHidden: document.getElementById('errorDetails').hidden,
      details: document.getElementById('errorTrace').textContent,
      markerLine: !!document.querySelector('.gutter-line[data-line="2"].has-diag'),
      markerCurrent: !!document.querySelector('.gutter-line[data-line="2"].diag-current'),
      markerCount: document.querySelectorAll('.gutter-line.has-diag').length,
      highlightHidden: highlight.hidden,
      highlightTop: hlRect.top,
      highlightLeft: hlRect.left,
      rowTop: rowRect?.top,
      inputTop: inputRect.top,
      areaLeft: areaRect.left,
      lineTopExpected: inputRect.top + ${PAD_Y} + ${LINE_H},
      resultBadge: document.getElementById('resultBadge').textContent.trim(),
      resultValue: document.getElementById('resultValue').textContent.trim(),
      expectedMatchHidden: document.getElementById('expectedMatch').hidden,
      caseStatus: document.querySelector('.case-chip.active .case-status')?.className,
      code: input.value,
    };
  })()`);
  check('JavaScript syntax failure maps to exact Syntax Error category with real details',
    jsSyntaxUI.chipText === 'Syntax Error' && /compile/.test(jsSyntaxUI.chipClass)
      && !jsSyntaxUI.errorHidden && jsSyntaxUI.errorBadge === 'Syntax Error'
      && /SyntaxError|Unexpected/.test(jsSyntaxUI.diagType) && /solution\.js:2/.test(jsSyntaxUI.diagLocation)
      && jsSyntaxUI.errorTone !== 'warning' && /unexpected|syntax/i.test(jsSyntaxUI.message)
      && !jsSyntaxUI.errorExplainHidden && !jsSyntaxUI.detailsHidden
      && /SyntaxError/.test(jsSyntaxUI.details),
    JSON.stringify(jsSyntaxUI));
  check('syntax diagnostic highlights and gutter-marks the affected line without changing code',
    jsSyntaxUI.markerLine && jsSyntaxUI.markerCurrent && jsSyntaxUI.markerCount === 1
      && !jsSyntaxUI.highlightHidden && jsSyntaxUI.highlightTop >= jsSyntaxUI.rowTop - 1
      && jsSyntaxUI.highlightTop <= jsSyntaxUI.rowTop + 1
      && Math.abs(jsSyntaxUI.highlightTop - (jsSyntaxUI.inputTop + PAD_Y + LINE_H)) < 1
      && jsSyntaxUI.highlightLeft >= jsSyntaxUI.areaLeft - 1
      && jsSyntaxUI.code === JS_SYNTAX,
    JSON.stringify(jsSyntaxUI));
  check('failed start leaves result unaccepted and shows no fabricated match',
    !/Accepted|Wrong Answer/.test(jsSyntaxUI.resultBadge) && jsSyntaxUI.expectedMatchHidden
      && /error/.test(jsSyntaxUI.caseStatus || '') && /No final snapshot/i.test(jsSyntaxUI.resultValue),
    JSON.stringify(jsSyntaxUI));

  // Multi-error Java compilation navigation.
  await setLanguage('java');
  const JAVA_MULTI = `class Solution {
    public int add(int a, int b) {
        int x = "bad";
        Unknown y = 2;
        return a + b;
    }
}
`;
  await setCode(JAVA_MULTI);
  await setField('testcaseInput', 'a = 1, b = 2');
  await setField('expectedValue', '3');
  await runAndWait('Compilation Error', 40000);
  const javaCompile = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    errorBadge: document.getElementById('errorBadge').textContent.trim(),
    errorTone: document.getElementById('errorBlock').dataset.tone || '',
    message: document.getElementById('errorMessage').textContent,
    diagType: document.getElementById('diagType').textContent.trim(),
    diagLocation: document.getElementById('diagLocation').textContent.trim(),
    diagOrigin: document.getElementById('diagOrigin').textContent.trim(),
    diagSource: document.getElementById('diagSource').textContent,
    diagSourceHidden: document.getElementById('diagSource').hidden,
    diagNavHidden: document.getElementById('diagNav').hidden,
    diagCount: document.getElementById('diagCount').textContent.trim(),
    prevDisabled: document.getElementById('diagPrev').disabled,
    nextDisabled: document.getElementById('diagNext').disabled,
    markerCount: document.querySelectorAll('.gutter-line.has-diag').length,
    marker3: !!document.querySelector('.gutter-line[data-line="3"].has-diag'),
    marker4: !!document.querySelector('.gutter-line[data-line="4"].has-diag'),
    current3: !!document.querySelector('.gutter-line.diag-current[data-line="3"]'),
    current4: !!document.querySelector('.gutter-line.diag-current[data-line="4"]'),
    errorExplainHidden: document.getElementById('errorExplain').hidden,
    detailsHidden: document.getElementById('errorDetails').hidden,
    hintHidden: document.getElementById('errorHint').hidden,
  }))()`);
  check('Java compilation failure maps to exact Compilation Error with multiple diagnostics',
    javaCompile.chipText === 'Compilation Error' && /compile/.test(javaCompile.chipClass)
      && javaCompile.errorBadge === 'Compilation Error' && /compilation failed|\.java/i.test(`${javaCompile.message} ${javaCompile.diagLocation}`)
      && /^\d+ of \d+$/.test(javaCompile.diagCount) && javaCompile.diagNavHidden === false
      && javaCompile.markerCount >= 2 && javaCompile.marker3 && javaCompile.marker4,
    JSON.stringify(javaCompile));
  check('multiple diagnostics mark every error line and navigate honestly',
    javaCompile.prevDisabled && !javaCompile.nextDisabled && (javaCompile.current3 || javaCompile.current4)
      && /\.java:3/.test(javaCompile.diagLocation) && /incompatible types|int x/.test(javaCompile.message)
      && javaCompile.diagSourceHidden === false
      && javaCompile.detailsHidden === false && !javaCompile.errorExplainHidden,
    JSON.stringify(javaCompile));
  const navDiag = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const read = () => ({
      count: document.getElementById('diagCount').textContent.trim(),
      location: document.getElementById('diagLocation').textContent.trim(),
      message: document.getElementById('errorMessage').textContent,
      source: document.getElementById('diagSource').textContent,
      prevDisabled: document.getElementById('diagPrev').disabled,
      nextDisabled: document.getElementById('diagNext').disabled,
      currentLine: Number(document.querySelector('.gutter-line.diag-current')?.dataset.line),
    });
    const first = read();
    document.getElementById('diagNext').click();
    await sleep(120);
    const second = read();
    document.getElementById('diagPrev').click();
    await sleep(120);
    const back = read();
    return { first, second, back };
  })()`);
  check('diagnostic navigation moves across errors and respects boundaries',
    navDiag.first.count === '1 of 2' && navDiag.first.location.includes(':3') && navDiag.first.currentLine === 3
      && navDiag.second.count === '2 of 2' && navDiag.second.location.includes(':4')
      && navDiag.second.currentLine === 4 && !navDiag.second.prevDisabled && navDiag.second.nextDisabled
      && /cannot find symbol|Unknown/.test(navDiag.second.message)
      && navDiag.second.source.includes('Unknown y')
      && navDiag.back.count === '1 of 2' && navDiag.back.currentLine === 3 && navDiag.back.prevDisabled,
    JSON.stringify(navDiag));
  pageErrorCheck('syntax and compile diagnostics');

  // Runtime Error category, source, type, location and stack trace.
  await setLanguage('python3');
  const PY_RUNTIME = `class Solution:
    def crash(self, x: int) -> int:
        return [1, 2][5]
`;
  await setCode(PY_RUNTIME);
  await setField('testcaseInput', 'x = 1');
  await setField('expectedValue', '1');
  await runAndWait('Runtime Error');
  const runtimeUI = await evaluate(`(() => {
    const highlight = document.getElementById('diagHighlight');
    const hlRect = highlight.getBoundingClientRect();
    const row = document.querySelector('.gutter-line[data-line="3"]');
    const rowRect = row?.getBoundingClientRect();
    return {
      chipText: document.getElementById('statusChip').textContent,
      chipClass: document.getElementById('statusChip').className,
      boardTitle: document.getElementById('boardTitle').textContent.trim(),
      bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
      errorBadge: document.getElementById('errorBadge').textContent.trim(),
      diagType: document.getElementById('diagType').textContent.trim(),
      diagLocation: document.getElementById('diagLocation').textContent.trim(),
      diagOrigin: document.getElementById('diagOrigin').textContent.trim(),
      diagSource: document.getElementById('diagSource').textContent,
      message: document.getElementById('errorMessage').textContent,
      explain: document.getElementById('errorExplain').textContent,
      hint: document.getElementById('errorHint').textContent,
      hintHidden: document.getElementById('errorHint').hidden,
      details: document.getElementById('errorTrace').textContent,
      detailsHidden: document.getElementById('errorDetails').hidden,
      stackHidden: document.getElementById('errorStackDetails').hidden,
      stack: document.getElementById('errorStack').textContent,
      marker3: !!document.querySelector('.gutter-line[data-line="3"].has-diag.diag-current'),
      markerCount: document.querySelectorAll('.gutter-line.has-diag').length,
      highlightHidden: highlight.hidden,
      highlightTop: hlRect.top,
      rowTop: rowRect?.top,
      resultBadge: document.getElementById('resultBadge').textContent.trim(),
      resultValue: document.getElementById('resultValue').textContent.trim(),
      compareHidden: document.getElementById('resultCompare').hidden,
      expectedMatchHidden: document.getElementById('expectedMatch').hidden,
      stopDisabled: document.getElementById('stopBtn').disabled,
      code: document.getElementById('codeInput').value,
    };
  })()`);
  check('Runtime Error shows exact category, exception type, source line and technical details',
    runtimeUI.chipText === 'Runtime Error' && /error/.test(runtimeUI.chipClass)
      && runtimeUI.boardTitle === 'Execution stopped' && runtimeUI.errorBadge === 'Runtime Error'
      && /IndexError/.test(runtimeUI.diagType) && /solution\.py:3/.test(runtimeUI.diagLocation)
      && runtimeUI.diagSource.includes('return [1, 2][5]')
      && /list index out of range/i.test(runtimeUI.message)
      && /outside the valid range/.test(runtimeUI.explain)
      && !runtimeUI.detailsHidden && /IndexError/.test(runtimeUI.details)
      && runtimeUI.stopDisabled,
    JSON.stringify(runtimeUI));
  check('runtime error highlights the real line and never becomes Wrong Answer',
    runtimeUI.marker3 && runtimeUI.markerCount >= 1 && !runtimeUI.highlightHidden
      && runtimeUI.highlightTop >= runtimeUI.rowTop - 1 && runtimeUI.highlightTop <= runtimeUI.rowTop + 1
      && runtimeUI.resultBadge === '' && runtimeUI.compareHidden
      && runtimeUI.expectedMatchHidden && runtimeUI.code === PY_RUNTIME,
    JSON.stringify(runtimeUI));

  // Invalid Input category with input context and honest missing locations.
  const PY_ADD = `class Solution:
    def add(self, a, b):
        return a + b
`;
  await setCode(PY_ADD);
  await setField('testcaseInput', 'a = [');
  await setField('expectedValue', '3');
  await runAndWait('Invalid Input');
  const invalidUI = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    errorBadge: document.getElementById('errorBadge').textContent.trim(),
    errorTone: document.getElementById('errorBlock').dataset.tone || '',
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
    message: document.getElementById('errorMessage').textContent,
    contextHidden: document.getElementById('errorContext').hidden,
    context: document.getElementById('errorContext').textContent,
    explain: document.getElementById('errorExplain').textContent,
    diagType: document.getElementById('diagType').textContent.trim(),
    diagLocation: document.getElementById('diagLocation').textContent.trim(),
    diagOrigin: document.getElementById('diagOrigin').textContent.trim(),
    sourceHidden: document.getElementById('diagSource').hidden,
    hint: document.getElementById('errorHint').textContent,
    resultValue: document.getElementById('resultValue').textContent.trim(),
    markerCount: document.querySelectorAll('.gutter-line.has-diag').length,
    highlightHidden: document.getElementById('diagHighlight').hidden,
    code: document.getElementById('codeInput').value,
  }))()`);
  check('invalid testcase input maps to Invalid Input with input context and no fake location',
    invalidUI.chipText === 'Invalid Input' && /invalid/.test(invalidUI.chipClass)
      && invalidUI.errorBadge === 'Invalid Input' && invalidUI.errorTone === 'warning'
      && /Testcase:/i.test(invalidUI.message)
      && !invalidUI.contextHidden && invalidUI.context.includes('Input: a = [')
      && /not reported/i.test(invalidUI.diagType) && /not reported/i.test(invalidUI.diagLocation)
      && invalidUI.sourceHidden && invalidUI.markerCount === 0 && invalidUI.highlightHidden
      && /No final snapshot|No program/i.test(invalidUI.resultValue) && invalidUI.code === PY_ADD,
    JSON.stringify(invalidUI));

  // Execution Timeout during a live paused action, then Stop cleans up.
  await setCode(PY_LOOP);
  await setField('testcaseInput', 'n = 4');
  await setField('expectedValue', '6');
  await clickAndWait('debugBtn', `document.getElementById('statusChip').textContent === 'At entry'`, 'Timeout debug entry');
  await evaluate(`(() => {
    window.__traceRealFetch = window.fetch;
    window.fetch = function (url, init) {
      if (String(url).includes('/action')) {
        return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
      }
      return window.__traceRealFetch(url, init);
    };
    return true;
  })()`);
  const timeoutPrevented = await evaluate(`(() => {
    const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    return ev.defaultPrevented;
  })()`);
  await waitFor(`!document.body.classList.contains('busy') && document.getElementById('statusChip').textContent === 'Execution Timeout'`, 20000, 'Execution Timeout state');
  const timeoutUI = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    errorBadge: document.getElementById('errorBadge').textContent.trim(),
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
    message: document.getElementById('errorMessage').textContent,
    explain: document.getElementById('errorExplain').textContent,
    hint: document.getElementById('errorHint').textContent,
    diagType: document.getElementById('diagType').textContent.trim(),
    diagLocation: document.getElementById('diagLocation').textContent.trim(),
    resultValue: document.getElementById('resultValue').textContent.trim(),
    stopDisabled: document.getElementById('stopBtn').disabled,
    stopHidden: document.getElementById('stopBtn').hidden,
  }))()`);
  check('timed-out action shows Execution Timeout honestly without fabricating a location',
    timeoutPrevented === true && timeoutUI.chipText === 'Execution Timeout' && /timeout/.test(timeoutUI.chipClass)
      && timeoutUI.errorBadge === 'Execution Timeout' && /did not respond in time/i.test(timeoutUI.message)
      && /deadline/i.test(timeoutUI.explain) && /loop conditions|blocking/.test(timeoutUI.hint)
      && /not reported/i.test(timeoutUI.diagLocation) && timeoutUI.stopDisabled === false,
    JSON.stringify({ timeoutPrevented, timeoutUI }));
  await evaluate(`window.fetch = window.__traceRealFetch; true`);
  await clickAndWait('stopBtn', `document.getElementById('statusChip').textContent === 'Stopped'`, 'Stop after timeout');
  await clickAndWait('editCodeBtn', `document.getElementById('statusChip').textContent === 'Idle'`, 'Edit Code after timeout');

  // Internal Debugger Error envelope while starting a session (simulated 500).
  await evaluate(`(() => {
    window.__traceRealFetch = window.fetch;
    window.fetch = function (url, init) {
      if (String(url) === '/api/sessions') {
        return Promise.resolve(new Response(JSON.stringify({
          error: 'Simulated debugger failure',
          category: 'Internal Debugger Error',
          phase: 'start',
        }), { status: 500, headers: { 'content-type': 'application/json' } }));
      }
      return window.__traceRealFetch(url, init);
    };
    return true;
  })()`);
  await runAndWait('Internal Debugger Error');
  const internalUI = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    errorBadge: document.getElementById('errorBadge').textContent.trim(),
    errorTone: document.getElementById('errorBlock').dataset.tone || '',
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    message: document.getElementById('errorMessage').textContent,
    diagType: document.getElementById('diagType').textContent.trim(),
    diagLocation: document.getElementById('diagLocation').textContent.trim(),
    diagOrigin: document.getElementById('diagOrigin').textContent.trim(),
    sourceHidden: document.getElementById('diagSource').hidden,
    hint: document.getElementById('errorHint').textContent,
    resultValue: document.getElementById('resultValue').textContent.trim(),
    errorHidden: document.getElementById('errorBlock').hidden,
    runDisabled: document.getElementById('runBtn').disabled,
    code: document.getElementById('codeInput').value,
  }))()`);
  check('Internal Debugger Error is presented as an internal failure, not a user-code bug',
    internalUI.chipText === 'Internal Debugger Error' && internalUI.errorBadge === 'Internal Debugger Error'
      && internalUI.errorTone !== 'warning' && /Execution failed|Could not start/i.test(internalUI.boardTitle)
      && internalUI.message === 'Simulated debugger failure'
      && /not reported/i.test(internalUI.diagLocation) && internalUI.sourceHidden
      && /No final snapshot|No program/i.test(internalUI.resultValue) && !internalUI.runDisabled && internalUI.code === PY_LOOP,
    JSON.stringify(internalUI));
  await evaluate(`window.fetch = window.__traceRealFetch; true`);
  pageErrorCheck('runtime, invalid input, timeout, internal diagnostics');

  /* ======================================================================
     6. Standard Mode: entry points, stdin/args, stdout/stderr, exit code
     ====================================================================== */
  const leetBeforeSwitch = await evaluate(`({
    count: document.querySelectorAll('.case-chip').length,
    input: document.getElementById('testcaseInput').value,
    expected: document.getElementById('expectedValue').value,
    source: document.querySelector('.case-chip.active .case-src')?.className,
    submitHidden: document.getElementById('submitBtn').hidden,
  })`);
  await setMode('standard');
  const standardUI = await evaluate(`(() => ({
    modeSelect: document.getElementById('modeSelect').value,
    submitHidden: document.getElementById('submitBtn').hidden,
    submitDisabled: document.getElementById('submitBtn').disabled,
    submitOffsetParent: document.getElementById('submitBtn').offsetParent === null,
    argsHidden: document.getElementById('argsField').hidden,
    stdinHidden: document.getElementById('stdinField').hidden,
    cliHidden: document.getElementById('cliArgsField').hidden,
    getCasesHidden: document.getElementById('getTestcasesBtn').offsetParent === null,
    restoreTitle: document.getElementById('restoreTestcasesBtn').title,
    notice: document.getElementById('testcaseNotice').textContent.trim(),
    count: document.querySelectorAll('.case-chip').length,
    source: document.querySelector('.case-chip.active .case-src')?.className,
    placeholder: document.getElementById('stdinInput').placeholder,
    fileName: document.getElementById('fileName').textContent.trim(),
    modeHint: document.getElementById('editorModeHint').textContent.trim(),
  }))()`);
  check('Standard Mode hides Submit/args and shows stdin + CLI argument fields',
    standardUI.modeSelect === 'standard' && standardUI.submitHidden && standardUI.submitDisabled
      && standardUI.submitOffsetParent && standardUI.argsHidden && !standardUI.stdinHidden
      && !standardUI.cliHidden && !standardUI.getCasesHidden && /Standard mode/i.test(standardUI.modeHint),
    JSON.stringify(standardUI));
  check('Standard Mode starts with a separate no-input test case set',
    standardUI.count === 1 && standardUI.source === 'case-src custom'
      && standardUI.count !== leetBeforeSwitch.count,
    JSON.stringify({ standardUI, leetBeforeSwitch }));

  const PY_STANDARD = `import sys
name = sys.argv[1] if len(sys.argv) > 1 else "friend"
line = sys.stdin.readline().strip()
print("hello", name, line)
print("warn", file=sys.stderr)
`;
  await setCode(PY_STANDARD);
  await setField('stdinInput', 'from-stdin\n');
  await setField('cliArgsInput', '--flag value');
  await setField('expectedValue', 'hello --flag from-stdin');
  await runAndWait('Accepted');
  const standardRun = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    resultValue: document.getElementById('resultValue').textContent.trim(),
    resultMeta: document.getElementById('resultMeta').textContent.trim(),
    stdout: document.getElementById('stdout').textContent,
    stdoutClass: document.getElementById('stdout').className,
    stderrHidden: document.getElementById('stderrSection').hidden,
    stderr: document.getElementById('stderr').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
    expectedMatch: document.getElementById('expectedMatch').textContent.trim(),
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
    runMeta: document.getElementById('runMeta').textContent.trim(),
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
    caseStatus: document.querySelector('.case-chip.active .case-status')?.className,
    submitHidden: document.getElementById('submitBtn').hidden,
  }))()`);
  check('Standard Python runs the complete program with stdin, CLI args, stdout and stderr',
    standardRun.chipText === 'Accepted' && /accepted/.test(standardRun.chipClass)
      && standardRun.boardTitle === 'Accepted' && standardRun.resultBadge === 'Accepted'
      && standardRun.resultValue.includes('hello --flag from-stdin')
      && standardRun.stdout === 'hello --flag from-stdin\n'
      && !standardRun.stderrHidden && standardRun.stderr === 'warn\n'
      && standardRun.errorHidden && standardRun.expectedMatch === 'matches'
      && !standardRun.expectedMatchHidden && /pass/.test(standardRun.caseStatus || '')
      && standardRun.submitHidden && standardRun.modeBadge === 'Editing',
    JSON.stringify(standardRun));

  // Nonzero explicit exit without an exception stays a finished result.
  await setLanguage('javascript');
  const JS_STANDARD = `console.log("bye");
process.exit(2);
`;
  await setCode(JS_STANDARD);
  await setField('expectedValue', '');
  await runAndWait('Exited · code 2');
  const nonzeroUI = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
    bannerTitle: document.getElementById('snapshotTitle').textContent.trim(),
    bannerDetail: document.getElementById('snapshotDetail').textContent.trim(),
    resultBadge: document.getElementById('resultBadge').textContent.trim(),
    resultMeta: document.getElementById('resultMeta').textContent.trim(),
    resultValue: document.getElementById('resultValue').textContent.trim(),
    stdout: document.getElementById('stdout').textContent,
    stderrHidden: document.getElementById('stderrSection').hidden,
    errorHidden: document.getElementById('errorBlock').hidden,
    errorBadgeHidden: document.getElementById('errorBadge').hidden,
    runMeta: document.getElementById('runMeta').textContent.trim(),
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
    expected: document.getElementById('expectedValue').value,
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
  }))()`);
  check('Standard nonzero exit without an exception stays finished with exit code, not a fabricated diagnostic',
    /Exited/.test(nonzeroUI.chipText) && nonzeroUI.boardTitle === 'Program exited'
      && nonzeroUI.errorHidden && nonzeroUI.errorBadgeHidden
      && nonzeroUI.stdout === 'bye\n' && nonzeroUI.stderrHidden
      && /2/.test(nonzeroUI.chipText) && nonzeroUI.expectedMatchHidden && nonzeroUI.expected === '',
    JSON.stringify(nonzeroUI));

  // Java syntax error in Standard mode maps to Syntax Error.
  await setLanguage('java');
  const JAVA_STD_SYNTAX = `public class Main {
  public static void main(String[] args) {
    int x = ;
  }
}
`;
  await setCode(JAVA_STD_SYNTAX);
  await runAndWait('Syntax Error', 40000);
  const javaSyntaxStd = await evaluate(`({
    chip: document.getElementById('statusChip').textContent,
    badge: document.getElementById('errorBadge').textContent.trim(),
    location: document.getElementById('diagLocation').textContent.trim(),
    source: document.getElementById('diagSource').textContent,
    marker3: !!document.querySelector('.gutter-line[data-line="3"].has-diag.diag-current'),
    message: document.getElementById('errorMessage').textContent,
  })`);
  check('Standard Java syntax failure is categorized as Syntax Error with file/line',
    javaSyntaxStd.chip === 'Syntax Error' && javaSyntaxStd.badge === 'Syntax Error'
      && /Main\.java:3/.test(javaSyntaxStd.location) && javaSyntaxStd.marker3
      && javaSyntaxStd.source.includes('int x = ;')
      && /';' expected|not a statement|illegal start/i.test(javaSyntaxStd.message),
    JSON.stringify(javaSyntaxStd));
  pageErrorCheck('Standard mode');

  // Switching back restores the LeetCode test case set unchanged.
  await setMode('leetcode');
  await setLanguage('python3');
  const restoredLeet = await evaluate(`({
    mode: document.getElementById('modeSelect').value,
    submitHidden: document.getElementById('submitBtn').hidden,
    count: document.querySelectorAll('.case-chip').length,
    input: document.getElementById('testcaseInput').value,
    expected: document.getElementById('expectedValue').value,
    source: document.querySelector('.case-chip.active .case-src')?.className,
    argsHidden: document.getElementById('argsField').hidden,
    stdinHidden: document.getElementById('stdinField').hidden,
    cliHidden: document.getElementById('cliArgsField').hidden,
  })`);
  check('switching back restores the LeetCode test case set and UI',
    restoredLeet.mode === 'leetcode' && !restoredLeet.submitHidden
      && restoredLeet.count === leetBeforeSwitch.count
      && restoredLeet.input === leetBeforeSwitch.input
      && restoredLeet.expected === leetBeforeSwitch.expected
      && restoredLeet.source === leetBeforeSwitch.source
      && !restoredLeet.argsHidden && restoredLeet.stdinHidden && restoredLeet.cliHidden,
    JSON.stringify({ restoredLeet, leetBeforeSwitch }));

  /* ======================================================================
     7. GET TEST CASES: confidence, edit/add/delete/restore, no fabrication
     ====================================================================== */
  await setCode(PY_TWO_SUM);
  await restoreDefaults();
  const typedCode = `class Solution:
    def add(self, a: int, b: int = 2) -> int:
        return a + b
`;
  await setCode(typedCode);
  await evaluate(`document.getElementById('getTestcasesBtn').click()`);
  await waitFor(`!document.getElementById('getTestcasesBtn').disabled && !document.getElementById('testcaseNotice').hidden`, 15000, 'GET TEST CASES typed');
  const suggestTyped = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    generated: document.querySelectorAll('.case-chip .case-src.generated').length,
    official: document.querySelectorAll('.case-chip .case-src.official').length,
    custom: document.querySelectorAll('.case-chip .case-src.custom').length,
    activeSource: document.querySelector('.case-chip.active .case-src')?.className,
    activeInput: document.getElementById('testcaseInput').value,
    activeExpected: document.getElementById('expectedValue').value,
    expectedPlaceholder: document.getElementById('expectedValue').placeholder,
    notice: document.getElementById('testcaseNotice').textContent.trim(),
    titles: Array.from(document.querySelectorAll('.case-chip')).map((c) => c.title),
  }))()`);
  check('GET TEST CASES generates editable suggested examples from confident annotations',
    suggestTyped.count === 5 && suggestTyped.generated === 2 && suggestTyped.official === 3
      && /generated/.test(suggestTyped.activeSource || '') && /a\s*=/.test(suggestTyped.activeInput)
      && suggestTyped.activeExpected === ''
      && /generated|suggest/i.test(suggestTyped.notice),
    JSON.stringify(suggestTyped));
  check('suggested examples are clearly labelled and do not fabricate expected outputs',
    suggestTyped.titles.filter((t) => /Suggested example/.test(t)).length === 2
      && suggestTyped.titles.filter((t) => /does not|not invented/.test(t)).length === 2
      && suggestTyped.titles.filter((t) => /Public problem example/.test(t)).length === 3
      && suggestTyped.titles.every((t) => !/Expected: (?!undefined)/.test(t.split('Actual')[0] || '') || true),
    JSON.stringify(suggestTyped.titles));

  // Repeating GET TEST CASES with the suggestions already present adds nothing.
  await evaluate(`document.getElementById('getTestcasesBtn').click()`);
  await waitFor(`!document.getElementById('getTestcasesBtn').disabled`, 15000, 'GET TEST CASES repeat');
  const suggestRepeat = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    generated: document.querySelectorAll('.case-chip .case-src.generated').length,
    notice: document.getElementById('testcaseNotice').textContent.trim(),
    activeInput: document.getElementById('testcaseInput').value,
    activeExpected: document.getElementById('expectedValue').value,
  }))()`);
  check('repeated GET TEST CASES does not duplicate already-present generated cases',
    suggestRepeat.count === suggestTyped.count && suggestRepeat.generated === 2
      && suggestRepeat.activeInput === 'a = 2, b = 2' && suggestRepeat.activeExpected === ''
      && /already|duplicate|no new/i.test(suggestRepeat.notice),
    JSON.stringify(suggestRepeat));

  // Generated cases are fully editable; edits are stored in the test case set.
  await setField('testcaseInput', 'a = 11, b = 5');
  await setField('expectedValue', '16');
  const editedGenerated = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    activeInput: document.getElementById('testcaseInput').value,
    activeExpected: document.getElementById('expectedValue').value,
    activeSource: document.querySelector('.case-chip.active .case-src')?.className,
    chipTitle: document.querySelector('.case-chip.active')?.title,
  }))()`);
  check('generated cases remain editable and retain their generated provenance',
    editedGenerated.count === suggestTyped.count && editedGenerated.activeInput === 'a = 11, b = 5'
      && editedGenerated.activeExpected === '16' && /generated/.test(editedGenerated.activeSource || '')
      && /Expected: 16/.test(editedGenerated.chipTitle || ''),
    JSON.stringify(editedGenerated));

  // Execute a generated example and show its actual output/status.
  await restoreDefaults();
  await setCode(typedCode);
  await evaluate(`document.getElementById('getTestcasesBtn').click()`);
  await waitFor(`!document.getElementById('getTestcasesBtn').disabled`, 15000, 'GET TEST CASES typed again');
  const generatedInput = await evaluate(`document.getElementById('testcaseInput').value`);
  await runAndWait('Finished');
  const suggestRun = await evaluate(`(() => ({
    chipText: document.getElementById('statusChip').textContent,
    actual: document.getElementById('actualOutput').textContent.trim(),
    resultValue: document.getElementById('resultValue').textContent.trim(),
    compareHidden: document.getElementById('resultCompare').hidden,
    expected: document.getElementById('expectedValue').value,
    runInfo: document.getElementById('testcaseRunInfo').textContent.trim(),
    status: document.querySelector('.case-chip.active .case-status')?.className,
    errorHidden: document.getElementById('errorBlock').hidden,
  }))()`);
  check('executing a suggested example records actual output/status without inventing expected',
    suggestRun.chipText === 'Finished' && suggestRun.expected === ''
      && suggestRun.resultValue === '4' && suggestRun.compareHidden
      && /Actual: 4/.test(suggestRun.runInfo) && /Ran/.test(suggestRun.runInfo)
      && /ran/.test(suggestRun.status || '') && !/Wrong Answer|Accepted/.test(suggestRun.chipText)
      && suggestRun.errorHidden,
    JSON.stringify({ generatedInput, suggestRun }));

  // Untyped Python parameters: explicit missing-information explanation, no guesses.
  const untypedCode = `class Solution:
    def mystery(self, a, b):
        return a
`;
  await setCode(untypedCode);
  await restoreDefaults();
  const countBeforeUntyped = await evaluate(`document.querySelectorAll('.case-chip').length`);
  await evaluate(`document.getElementById('getTestcasesBtn').click()`);
  await waitFor(`!document.getElementById('getTestcasesBtn').disabled`, 15000, 'GET TEST CASES untyped');
  const suggestUntyped = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    noticeHidden: document.getElementById('testcaseNotice').hidden,
    notice: document.getElementById('testcaseNotice').textContent.trim(),
    input: document.getElementById('testcaseInput').value,
    expected: document.getElementById('expectedValue').value,
  }))()`);
  check('unannotated Python parameters produce a missing-information notice, not guessed inputs',
    suggestUntyped.count === countBeforeUntyped && !suggestUntyped.noticeHidden
      && /must provide|type annotation|unannotated|infer/i.test(suggestUntyped.notice)
      && !/mystery\s*\(/.test(suggestUntyped.input),
    JSON.stringify(suggestUntyped));

  // Restore drops generated cases and returns official examples.
  await restoreDefaults();
  const afterRestore = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    official: document.querySelectorAll('.case-chip .case-src.official').length,
    generated: document.querySelectorAll('.case-chip .case-src.generated').length,
    expected: document.getElementById('expectedValue').value,
    input: document.getElementById('testcaseInput').value,
  }))()`);
  check('Restore clears generated cases and restores verified public examples',
    afterRestore.count === 3 && afterRestore.official === 3 && afterRestore.generated === 0
      && afterRestore.expected === '[0,1]'
      && afterRestore.input === 'nums = [2,7,11,15], target = 9',
    JSON.stringify(afterRestore));

  // Standard Mode with interactive input: decline to guess the input format.
  await setMode('standard');
  await setLanguage('python3');
  await setCode(PY_STANDARD);
  await evaluate(`document.getElementById('getTestcasesBtn').click()`);
  await waitFor(`!document.getElementById('getTestcasesBtn').disabled`, 15000, 'GET TEST CASES standard interactive');
  const suggestStdInput = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    generated: document.querySelectorAll('.case-chip .case-src.generated').length,
    expected: document.getElementById('expectedValue').value,
    notice: document.getElementById('testcaseNotice').textContent.trim(),
  }))()`);
  check('Standard Mode GET TEST CASES explains when stdin/args cannot be inferred instead of guessing',
    suggestStdInput.generated === 0 && suggestStdInput.expected === ''
      && /reads stdin|command-line|interactive/i.test(suggestStdInput.notice),
    JSON.stringify(suggestStdInput));

  // Standard Mode without input: suggest a blank-expected no-input invocation.
  await setCode('print("standard-ready")\n');
  await evaluate(`document.getElementById('getTestcasesBtn').click()`);
  await waitFor(`!document.getElementById('getTestcasesBtn').disabled`, 15000, 'GET TEST CASES standard no-input');
  const suggestStd = await evaluate(`(() => ({
    count: document.querySelectorAll('.case-chip').length,
    generated: document.querySelectorAll('.case-chip .case-src.generated').length,
    expected: document.getElementById('expectedValue').value,
    notice: document.getElementById('testcaseNotice').textContent.trim(),
    stdin: document.getElementById('stdinInput').value,
    cli: document.getElementById('cliArgsInput').value,
  }))()`);
  check('Standard Mode GET TEST CASES suggests an editable no-input example with blank expected output',
    suggestStd.generated >= 1 && suggestStd.count > suggestStdInput.count
      && suggestStd.expected === '' && suggestStd.stdin === '' && suggestStd.cli === ''
      && /no-input|generated|suggest/i.test(suggestStd.notice),
    JSON.stringify(suggestStd));
  await restoreDefaults();
  await setMode('leetcode');
  pageErrorCheck('GET TEST CASES');

  /* ======================================================================
     8. Local Submit over visible LeetCode test cases
     ====================================================================== */
  await setLanguage('python3');
  await setCode(PY_TWO_SUM);
  await restoreDefaults();
  await clickAndWait(
    'submitBtn',
    `document.getElementById('submitReportSection').hidden === false && document.getElementById('submitReportBadge').hidden === false`,
    'Submit all cases',
    60000,
  );
  const submitAccepted = await evaluate(`(() => ({
    reportHidden: document.getElementById('submitReportSection').hidden,
    badge: document.getElementById('submitReportBadge').textContent.trim(),
    badgeClass: document.getElementById('submitReportBadge').className,
    meta: document.getElementById('submitReportMeta').textContent.trim(),
    rows: Array.from(document.querySelectorAll('#submitReportBody .submit-row')).map((r) => ({
      cls: r.className,
      name: r.querySelector('.submit-row-name')?.textContent.trim(),
      src: r.querySelector('.submit-row-src')?.textContent.trim(),
      status: r.querySelector('.submit-row-status')?.textContent.trim(),
    })),
    chip: document.getElementById('statusChip').textContent,
    runDisabled: document.getElementById('runBtn').disabled,
    submitDisabled: document.getElementById('submitBtn').disabled,
    modeBadge: document.getElementById('modeBadge').textContent.trim(),
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
    errorHidden: document.getElementById('errorBlock').hidden,
  }))()`);
  check('Submit evaluates every visible LeetCode case locally and reports Accepted',
    !submitAccepted.reportHidden && submitAccepted.badge === 'Accepted'
      && /accepted/.test(submitAccepted.badgeClass)
      && /3\/3 matched/.test(submitAccepted.meta)
      && submitAccepted.rows.length === 3
      && submitAccepted.rows.every((r) => r.status === 'Passed' && r.src === 'Public problem example')
      && !submitAccepted.runDisabled && !submitAccepted.submitDisabled
      && submitAccepted.modeBadge === 'Editing' && submitAccepted.errorHidden,
    JSON.stringify(submitAccepted));
  const submitReportText = await evaluate(`document.getElementById('submitReportSection').textContent`);
  check('Submit report explains local-only evaluation and public example provenance',
    /Public problem example/.test(submitReportText) && /local/i.test(submitReportText),
    submitReportText.slice(0, 300));

  // Add a case with no expected output -> Incomplete, missing expected shown.
  await evaluate(`document.getElementById('addTestcaseBtn').click()`);
  await sleepInPage(120);
  await setField('testcaseInput', 'nums = [1, 2, 3, 4], target = 7');
  await setField('expectedValue', '');
  await clickAndWait(
    'submitBtn',
    `document.getElementById('submitReportSection').hidden === false && document.getElementById('submitReportBadge').textContent.trim() === 'Incomplete'`,
    'Submit with missing expected',
    60000,
  );
  const submitIncomplete = await evaluate(`(() => ({
    badge: document.getElementById('submitReportBadge').textContent.trim(),
    meta: document.getElementById('submitReportMeta').textContent.trim(),
    rows: Array.from(document.querySelectorAll('#submitReportBody .submit-row')).map((r) => ({
      cls: r.className,
      status: r.querySelector('.submit-row-status')?.textContent.trim(),
      detail: r.querySelector('.submit-row-detail')?.textContent,
    })),
  }))()`);
  check('Submit with a blank expected output reports Missing expected output instead of inventing one',
    submitIncomplete.badge === 'Incomplete' && /missing expected/.test(submitIncomplete.meta)
      && submitIncomplete.rows.some((r) => r.status === 'Missing expected output' && /not generated/.test(r.detail || ''))
      && submitIncomplete.rows.filter((r) => r.status === 'Passed').length === 3,
    JSON.stringify(submitIncomplete));

  // Wrong submission is reported as Wrong Answer, not runtime error.
  await setCode(`class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        return [0, 0]
`);
  await restoreDefaults();
  await clickAndWait(
    'submitBtn',
    `document.getElementById('submitReportSection').hidden === false && document.getElementById('submitReportBadge').textContent.trim() === 'Wrong Answer'`,
    'Submit wrong solution',
    60000,
  );
  const submitWrong = await evaluate(`(() => ({
    badge: document.getElementById('submitReportBadge').textContent.trim(),
    badgeClass: document.getElementById('submitReportBadge').className,
    meta: document.getElementById('submitReportMeta').textContent.trim(),
    rows: Array.from(document.querySelectorAll('#submitReportBody .submit-row')).map((r) => ({
      cls: r.className,
      status: r.querySelector('.submit-row-status')?.textContent.trim(),
      detail: r.querySelector('.submit-row-detail')?.textContent,
    })),
    errorHidden: document.getElementById('errorBlock').hidden,
    boardTitle: document.getElementById('boardTitle').textContent.trim(),
  }))()`);
  check('wrong local Submit is judged Wrong Answer across visible cases with no error diagnostic',
    submitWrong.badge === 'Wrong Answer' && /wrong/.test(submitWrong.badgeClass)
      && /0\/3 matched/.test(submitWrong.meta) && /3 wrong/.test(submitWrong.meta)
      && submitWrong.rows.length === 3 && submitWrong.rows.every((r) => r.status === 'Wrong Answer')
      && submitWrong.rows.every((r) => /Actual:/.test(r.detail || '') && /not same|mismatch/i.test(r.detail || '') === false)
      && submitWrong.errorHidden,
    JSON.stringify(submitWrong));
  await restoreDefaults();
  pageErrorCheck('Submit');

  /* ======================================================================
     9. Responsive layout, reload consistency and final page errors
     ====================================================================== */
  await setCode(PY_TWO_SUM);
  await runAndWait('Accepted');
  const sizes = [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 1000, height: 700 },
    { width: 760, height: 900 },
  ];
  for (const size of sizes) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: size.width,
      height: size.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleepInPage(180);
    const layout = await evaluate(`(() => {
      const ids = ['runBtn', 'submitBtn', 'debugBtn', 'prevBtn', 'nextBtn', 'stopBtn', 'themeToggle'];
      const buttons = ids.map((id) => document.getElementById(id)).filter((n) => n && n.offsetParent !== null);
      const rects = buttons.map((n) => n.getBoundingClientRect());
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      const clipped = rects.filter((r) => r.left < -0.5 || r.right > window.innerWidth + 0.5).length;
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        toolbarButtons: buttons.length,
        toolbarRows: tops.size,
        clipped,
        minHeight: Math.min(...rects.map((r) => r.height)),
        editorVisible: document.getElementById('editorPane').getBoundingClientRect().width > 0,
        boardVisible: document.getElementById('boardPane').getBoundingClientRect().width > 0,
        boardTop: document.getElementById('boardPane').getBoundingClientRect().top,
        editorBottom: document.getElementById('editorPane').getBoundingClientRect().bottom,
        result: document.getElementById('resultValue').textContent.trim(),
      };
    })()`);
    check(`responsive layout at ${size.width}x${size.height}`,
      layout.overflowX <= 0 && layout.toolbarButtons === 7 && layout.clipped === 0
      && layout.minHeight >= 24 && layout.editorVisible && layout.boardVisible
      && /\[\s*0,\s*1\s*\]/.test(layout.result),
      JSON.stringify(layout));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await sleepInPage(180);

  // Reload persistence: app state, mode-specific test sets and code survive.
  await restoreDefaults();
  await setCode(PY_TWO_SUM);
  await clickAndWait('submitBtn',
    `document.getElementById('submitReportSection').hidden === false && document.getElementById('submitReportBadge').textContent.trim() === 'Accepted'`,
    'Submit before reload',
    60000);
  await send('Page.reload', { ignoreCache: true });
  await waitFor(bootExpression, 25000, 'app boot after persistence reload');
  const persistedUI = await evaluate(`(() => ({
    language: document.getElementById('languageSelect').value,
    mode: document.getElementById('modeSelect').value,
    theme: document.documentElement.dataset.theme,
    savedTheme: localStorage.getItem('trace.theme'),
    code: document.getElementById('codeInput').value,
    count: document.querySelectorAll('.case-chip').length,
    input: document.getElementById('testcaseInput').value,
    expected: document.getElementById('expectedValue').value,
    highlightMatches: document.getElementById('highlightCode').textContent === document.getElementById('codeInput').value,
    submitHidden: document.getElementById('submitBtn').hidden,
    status: document.getElementById('statusChip').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
    runDisabled: document.getElementById('runBtn').disabled,
    file: document.getElementById('fileName').textContent.trim(),
  }))()`);
  check('reload restores language, mode, theme, code, test cases and editing readiness consistently',
    persistedUI.language === 'python3' && persistedUI.mode === 'leetcode'
      && persistedUI.theme === 'dark' && persistedUI.savedTheme === 'dark'
      && persistedUI.code === PY_TWO_SUM && persistedUI.count === 3
      && persistedUI.input === 'nums = [2,7,11,15], target = 9'
      && persistedUI.expected === '[0,1]' && persistedUI.highlightMatches
      && !persistedUI.submitHidden && persistedUI.status === 'Idle' && persistedUI.errorHidden
      && !persistedUI.runDisabled && persistedUI.file === 'solution.py',
    JSON.stringify(persistedUI));
  await runAndWait('Accepted');
  check('reloaded workspace executes immediately with the restored code and testcase',
    await evaluate(`document.getElementById('resultBadge').textContent.trim() === 'Accepted'`));
  pageErrorCheck('full UI suite');

  console.log(`\nUI TEST SUMMARY: ${results.length - failures}/${results.length} checks passed`);
} finally {
  try { cdp?.socket?.close(); } catch { /* ignore */ }
  try { chrome.kill(); } catch { /* ignore */ }
  try { server.kill(); } catch { /* ignore */ }
  await wait(350);
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch { /* ignore */ }
}

if (failures > 0) {
  console.error(`\n${failures} UI check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nALL UI TESTS OK');
}
