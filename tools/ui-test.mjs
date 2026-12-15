/**
 * Browser-level editor regression test for TRACE.
 *
 * Starts an isolated TRACE server, drives headless Chrome through CDP, and
 * verifies editor metrics, syntax classes, scrolling, indentation, splitter,
 * mode transitions, responsive sizing, and paused-line alignment for all four
 * supported engines.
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

  async function waitFor(expression, timeout = 20000, label = expression) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try {
        if (await evaluate(expression)) return;
      } catch { /* page may still be booting */ }
      await wait(100);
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
  await send('Page.navigate', { url: `${BASE}/?ui-test=1` });
  await waitFor(`document.getElementById('languageSelect')?.options.length > 0 && document.getElementById('statusChip')?.textContent === 'Idle'`, 20000, 'app boot');

  async function setLanguage(language) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const select = document.getElementById('languageSelect');
      if (select.value !== ${JSON.stringify(language)}) {
        select.value = ${JSON.stringify(language)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(650);
      }
    })()`);
  }

  async function setCode(code, method) {
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const input = document.getElementById('codeInput');
      input.value = ${JSON.stringify(code)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(900);
    })()`);
    await waitFor(`Array.from(document.getElementById('methodSelect').options).some((option) => option.value === ${JSON.stringify(method)})`, 15000, `method ${method}`);
  }

  async function setArgs(args, expected, methodName = 'add') {
    await evaluate(`(() => {
      const method = document.getElementById('methodSelect');
      method.value = ${JSON.stringify(methodName)};
      method.dispatchEvent(new Event('change', { bubbles: true }));
      const input = document.getElementById('testcaseInput');
      input.value = ${JSON.stringify(args)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const output = document.getElementById('expectedValue');
      output.value = ${JSON.stringify(expected)};
      output.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  }

  async function runAndWaitForPause() {
    await evaluate(`document.getElementById('runBtn').click()`);
    await waitFor(`!document.body.classList.contains('busy') && document.body.classList.contains('debugging') && !document.getElementById('currentLine').hidden`, 35000, 'paused debug session');
  }

  async function editCode() {
    await evaluate(`document.getElementById('editCodeBtn').click()`);
    await waitFor(`!document.body.classList.contains('busy') && !document.body.classList.contains('debugging')`, 15000, 'editing mode');
  }

  async function lineAlignment() {
    return evaluate(`(() => {
      const input = document.getElementById('codeInput');
      const current = document.getElementById('currentLine');
      const highlight = document.getElementById('highlight');
      const row = Array.from(document.querySelectorAll('.gutter-line')).find((item) => item.classList.contains('current'));
      if (!row || current.hidden) return { aligned: false, reason: 'missing current row' };
      const line = Number(row.dataset.line);
      const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
      const currentRect = current.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const highlightRect = highlight.getBoundingClientRect();
      const expectedTop = highlightRect.top + ${PAD_Y} + (line - 1) * lineHeight;
      return {
        line,
        inputLineHeight: lineHeight,
        currentHeight: currentRect.height,
        currentTop: currentRect.top,
        rowTop: rowRect.top,
        highlightLineTop: expectedTop,
        currentRowDelta: Math.abs(currentRect.top - rowRect.top),
        currentHighlightDelta: Math.abs(currentRect.top - expectedTop),
        readOnly: input.readOnly,
        currentClasses: current.className,
        scrollTop: input.scrollTop,
        scrollLeft: input.scrollLeft,
      };
    })()`);
  }

  // -------------------------------------------------------------------------
  // Syntax and metrics in editing mode
  // -------------------------------------------------------------------------
  const pythonSyntax = `# keyword bank
class Solution:
    def add(self, a: int, b: int) -> int:
        enabled = True
        text = "escape: \\"quoted\\" and \\\\ slash"
        return a + b + 42
`;
  await setLanguage('python3');
  await setCode(pythonSyntax, 'add');

  const metrics = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    const highlight = document.getElementById('highlight');
    const gutter = document.querySelector('.gutter-line');
    const current = document.getElementById('currentLine');
    return {
      inputFont: getComputedStyle(input).fontSize,
      inputLineHeight: getComputedStyle(input).lineHeight,
      highlightFont: getComputedStyle(highlight).fontSize,
      highlightLineHeight: getComputedStyle(highlight).lineHeight,
      gutterHeight: gutter.getBoundingClientRect().height,
      currentHeight: getComputedStyle(current).height,
      modeBadge: document.getElementById('modeBadge').textContent,
      readOnly: input.readOnly,
    };
  })()`);
  check('font stays 13px', metrics.inputFont === '13px' && metrics.highlightFont === '13px', JSON.stringify(metrics));
  check('line height is 18px', metrics.inputLineHeight === '18px' && metrics.highlightLineHeight === '18px', JSON.stringify(metrics));
  check('gutter and current line use 18px rows', metrics.gutterHeight === LINE_H && metrics.currentHeight === `${LINE_H}px`, JSON.stringify(metrics));
  check('editing mode is visually labelled', metrics.modeBadge === 'Editing' && metrics.readOnly === false, JSON.stringify(metrics));

  const syntax = await evaluate(`(() => {
    const source = document.getElementById('codeInput').value;
    const view = document.getElementById('highlightCode');
    const classes = ['tok-kw', 'tok-str', 'tok-esc', 'tok-com', 'tok-num', 'tok-def', 'tok-type', 'tok-lit', 'tok-pre'];
    const counts = Object.fromEntries(classes.map((name) => [name, view.querySelectorAll('.' + name).length]));
    return { equalText: view.textContent === source, counts, html: view.innerHTML.slice(0, 500) };
  })()`);
  check('highlighted text exactly matches source', syntax.equalText);
  for (const token of ['tok-kw', 'tok-str', 'tok-esc', 'tok-com', 'tok-num', 'tok-def', 'tok-type', 'tok-lit']) {
    check(`syntax class ${token}`, syntax.counts[token] > 0, JSON.stringify(syntax.counts));
  }

  // -------------------------------------------------------------------------
  // Horizontal/vertical sync and breakpoint alignment
  // -------------------------------------------------------------------------
  const longLines = ['class Solution:', '    def add(self, a, b):'];
  for (let i = 1; i <= 160; i++) {
    longLines.push(`        step_${String(i).padStart(3, '0')} = a + b + ${i}`);
  }
  longLines.push(`        marker = "${'0123456789abcdef'.repeat(80)}"`);
  longLines.push('        return a + b');
  await setCode(longLines.join('\n'), 'add');

  await evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('.gutter-line')).find((item) => item.dataset.line === '12');
    row.click();
  })()`);
  const breakpointSet = await evaluate(`document.querySelector('.gutter-line.has-bp')?.dataset.line || null`);
  check('breakpoint can be added', breakpointSet === '12', String(breakpointSet));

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
  check('horizontal scroll sync', scrolled.highlightTransform === scrolled.expectedHighlight, JSON.stringify(scrolled));
  check('vertical scroll sync', scrolled.highlightTransform === scrolled.expectedHighlight && scrolled.gutterTransform === scrolled.expectedGutter, JSON.stringify(scrolled));
  check('first line stays aligned', Math.abs(scrolled.firstRowTop - scrolled.highlightFirstTop) < 1, JSON.stringify(scrolled));
  check('last line stays aligned', Math.abs(scrolled.lastRowTop - scrolled.highlightLastTop) < 1, JSON.stringify(scrolled));
  check('breakpoint stays aligned after scrolling', Math.abs(scrolled.bpTop - scrolled.bpExpectedTop) < 1, JSON.stringify(scrolled));
  check('no page-level horizontal overflow', scrolled.pageOverflowX === false);

  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.scrollTop = 0;
    input.scrollLeft = 0;
    input.dispatchEvent(new Event('scroll', { bubbles: true }));
    const row = Array.from(document.querySelectorAll('.gutter-line')).find((item) => item.dataset.line === '12');
    row.click();
  })()`);

  // -------------------------------------------------------------------------
  // Splitter
  // -------------------------------------------------------------------------
  const splitter = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const splitter = document.getElementById('paneSplitter');
    splitter.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await sleep(200);
    const before = {
      editor: document.getElementById('editorPane').getBoundingClientRect().width,
      board: document.getElementById('boardPane').getBoundingClientRect().width,
    };
    const rect = splitter.getBoundingClientRect();
    splitter.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: rect.left + 5, clientY: 300,
    }));
    splitter.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: rect.left + 125, clientY: 300,
    }));
    splitter.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: rect.left + 125, clientY: 300,
    }));
    await sleep(250);
    const after = {
      editor: document.getElementById('editorPane').getBoundingClientRect().width,
      board: document.getElementById('boardPane').getBoundingClientRect().width,
      pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
    splitter.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await sleep(200);
    const reset = {
      editor: document.getElementById('editorPane').getBoundingClientRect().width,
      board: document.getElementById('boardPane').getBoundingClientRect().width,
    };
    return { before, after, reset };
  })()`);
  check('splitter starts at 50/50', Math.abs(splitter.before.editor - splitter.before.board) < 2, JSON.stringify(splitter));
  check('splitter drag resizes both panes', splitter.after.editor > splitter.before.editor + 100 && splitter.after.board < splitter.before.board - 100, JSON.stringify(splitter));
  check('splitter drag does not overflow page', splitter.after.pageOverflowX === false, JSON.stringify(splitter));
  check('splitter double-click resets', Math.abs(splitter.reset.editor - splitter.reset.board) < 2, JSON.stringify(splitter));

  // -------------------------------------------------------------------------
  // Editing interactions and undo
  // -------------------------------------------------------------------------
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
  check('undo restores the previous text', undone.value === 'first\nsecond' || undone.value === '    first\nsecond', JSON.stringify(undone));

  const redone = await evaluate(`(() => {
    document.getElementById('codeInput').focus();
    const ok = document.execCommand('redo');
    return { ok, value: document.getElementById('codeInput').value };
  })()`);
  check('redo reapplies the text edit', redone.ok && redone.value === 'first\nsecond    ', JSON.stringify(redone));

  await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.value = 'if (ready) {';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  })()`);
  const autoIndented = await evaluate(`document.getElementById('codeInput').value`);
  check('Enter keeps the indentation and opens a block', autoIndented === 'if (ready) {\n    ', JSON.stringify(autoIndented));

  await waitFor(
    `document.getElementById('highlightCode').textContent === document.getElementById('codeInput').value`,
    4000,
    'highlight render after edit',
  );
  const syntaxAfterEdit = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    const view = document.getElementById('highlightCode');
    return { equalText: view.textContent === input.value, html: view.innerHTML };
  })()`);
  check('highlight layer stays in sync while editing', syntaxAfterEdit.equalText);

  const caretCode = ['class Solution:', '    def add(self, a, b):'];
  for (let i = 1; i <= 18; i++) caretCode.push(`        value_${i} = a + b + ${i}`);
  caretCode.push('        return a + b');
  await setCode(caretCode.join('\n'), 'add');
  const caretPoint = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    input.scrollTop = 0;
    input.scrollLeft = 0;
    input.dispatchEvent(new Event('scroll', { bubbles: true }));
    const area = document.getElementById('codeArea').getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
    return {
      x: area.left + 16 + 2,
      y: area.top + 12 + 9 * lineHeight + lineHeight / 2,
    };
  })()`);
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: caretPoint.x, y: caretPoint.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: caretPoint.x, y: caretPoint.y, button: 'left', buttons: 0, clickCount: 1,
  });
  const caret = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    return {
      line: input.value.slice(0, input.selectionStart).split('\\n').length,
      start: input.selectionStart,
    };
  })()`);
  check('caret lands on the clicked 18px row', caret.line === 10, JSON.stringify(caret));

  const testcaseWorkflow = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const count = () => Number(document.getElementById('testcaseCount').textContent);
    const before = count();
    document.getElementById('addTestcaseBtn').click();
    await sleep(100);
    const added = count();
    const active = document.querySelector('.case-chip.active');
    const custom = active?.classList.contains('active') && active?.textContent.includes('Case');
    active?.querySelector('.case-del')?.click();
    await sleep(100);
    return { before, added, after: count(), custom };
  })()`);
  check('test-case create/delete controls still work', testcaseWorkflow.added === testcaseWorkflow.before + 1 && testcaseWorkflow.after === testcaseWorkflow.before && testcaseWorkflow.custom, JSON.stringify(testcaseWorkflow));

  // -------------------------------------------------------------------------
  // Four-engine paused-line alignment and mode feedback
  // -------------------------------------------------------------------------
  const filler = (prefix) => Array.from(
    { length: 80 },
    (_, index) => `${prefix} scroll filler ${index}`,
  ).join('\n');
  const runs = [
    {
      language: 'python3',
      method: 'add',
      code: `# sum
class Solution:
    def add(self, a: int, b: int) -> int:
        note = "sum \\"value\\""
        total = a + b + 1
        return total - 1
${filler('#')}
`,
    },
    {
      language: 'javascript',
      method: 'add',
      code: `// sum
var add = function(a, b) {
    const note = "sum \\"value\\"";
    const total = a + b + 1;
    return total - 1;
};
${filler('//')}
`,
    },
    {
      language: 'typescript',
      method: 'add',
      code: `// sum
function add(a: number, b: number): number {
    const note: string = "sum \\"value\\"";
    const total: number = a + b + 1;
    return total - 1;
}
${filler('//')}
`,
    },
    {
      language: 'java',
      method: 'add',
      code: `class Solution {
    public int add(int a, int b) {
        // sum
        String note = "sum \\"value\\"";
        int total = a + b + 1;
        return total - 1;
    }
}
${filler('//')}
`,
    },
  ];

  for (const run of runs) {
    await setLanguage(run.language);
    await setCode(run.code, run.method);
    const runSyntax = await evaluate(`(() => {
      const source = document.getElementById('codeInput').value;
      const view = document.getElementById('highlightCode');
      return {
        equalText: view.textContent === source,
        classes: ['tok-kw', 'tok-str', 'tok-esc', 'tok-com', 'tok-num', 'tok-def'].every((name) => view.querySelector('.' + name)),
      };
    })()`);
    check(`${run.language} highlighting is complete`, runSyntax.equalText && runSyntax.classes, JSON.stringify(runSyntax));

    await setArgs('a = 1, b = 2', '3');
    await runAndWaitForPause();
    const active = await evaluate(`(() => ({
      readOnly: document.getElementById('codeInput').readOnly,
      debugging: document.body.classList.contains('debugging'),
      badge: document.getElementById('readonlyBadge').hidden === false,
      editButton: document.getElementById('editCodeBtn').hidden === false,
      modeBadge: document.getElementById('modeBadge').textContent,
      stepText: document.getElementById('stepCounter').textContent,
      position: document.getElementById('positionChip').textContent,
    }))()`);
    check(`${run.language} debugging mode is explicit`, active.readOnly && active.debugging && active.badge && active.editButton && active.modeBadge === 'Debugging', JSON.stringify(active));
    check(`${run.language} creates a snapshot`, /Step \d+ \/ \d+/.test(active.stepText) && /line \d+/.test(active.position), JSON.stringify(active));

    const idleLine = await lineAlignment();
    check(`${run.language} current line matches gutter`, idleLine.currentRowDelta < 1 && idleLine.currentHighlightDelta < 1, JSON.stringify(idleLine));
    check(`${run.language} current line uses 18px`, idleLine.currentHeight === LINE_H && idleLine.inputLineHeight === LINE_H, JSON.stringify(idleLine));

    const scrolledLine = await evaluate(`(async () => {
      const input = document.getElementById('codeInput');
      input.scrollTop = Math.min(250, input.scrollHeight - input.clientHeight);
      input.dispatchEvent(new Event('scroll', { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { scrollTop: input.scrollTop, scrollHeight: input.scrollHeight, clientHeight: input.clientHeight };
    })()`);
    check(`${run.language} has a scrollable debug file`, scrolledLine.scrollTop > 0, JSON.stringify(scrolledLine));
    const movedLine = await lineAlignment();
    check(`${run.language} scrolling preserves current line`, movedLine.currentRowDelta < 1 && movedLine.currentHighlightDelta < 1 && movedLine.scrollTop > 0, JSON.stringify(movedLine));

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1000,
      height: 700,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await wait(350);
    const resizedLine = await lineAlignment();
    const resizedLayout = await evaluate(`(() => ({
      editor: document.getElementById('editorPane').getBoundingClientRect().width,
      board: document.getElementById('boardPane').getBoundingClientRect().width,
      pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }))()`);
    check(`${run.language} resize preserves current line`, resizedLine.currentRowDelta < 1 && resizedLine.currentHighlightDelta < 1, JSON.stringify(resizedLine));
    check(`${run.language} resize keeps panes usable`, resizedLayout.editor >= 320 && resizedLayout.board >= 340 && resizedLayout.pageOverflowX === false, JSON.stringify(resizedLayout));
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await wait(350);

    const pausedSyntax = await evaluate(`(() => {
      const input = document.getElementById('codeInput');
      const view = document.getElementById('highlightCode');
      return { equalText: view.textContent === input.value, tokens: view.querySelectorAll('.tok-kw, .tok-str, .tok-com').length };
    })()`);
    check(`${run.language} highlighting persists while read-only`, pausedSyntax.equalText && pausedSyntax.tokens > 0, JSON.stringify(pausedSyntax));

    if (run.language === 'python3') {
      await evaluate(`document.getElementById('nextBtn').click()`);
      await waitFor(`!document.body.classList.contains('busy')`, 15000, 'step before stop');
      const beforeStop = await evaluate(`document.getElementById('stepCounter').textContent`);
      await evaluate(`document.getElementById('stopBtn').click()`);
      await waitFor(`!document.body.classList.contains('busy') && document.getElementById('statusChip').textContent === 'Stopped'`, 15000, 'stopped session');
      const stopped = await evaluate(`(() => ({
        status: document.getElementById('statusChip').textContent,
        steps: document.getElementById('stepCounter').textContent,
        readOnly: document.getElementById('codeInput').readOnly,
        currentVisible: !document.getElementById('currentLine').hidden,
      }))()`);
      check('Stop preserves the reviewable snapshot', stopped.status === 'Stopped' && stopped.steps === beforeStop && stopped.readOnly && stopped.currentVisible, JSON.stringify(stopped));

      await evaluate(`document.getElementById('prevBtn').click()`);
      await waitFor(`!document.body.classList.contains('busy')`, 10000, 'previous history step');
      const previous = await evaluate(`(() => ({
        status: document.getElementById('statusChip').textContent,
        steps: document.getElementById('stepCounter').textContent,
        side: document.getElementById('sideHint').textContent,
      }))()`);
      check('Previous restores recorded history after Stop', previous.steps !== beforeStop && /history/i.test(previous.side), JSON.stringify(previous));
    }

    await editCode();
    const cleared = await evaluate(`(() => ({
      readOnly: document.getElementById('codeInput').readOnly,
      mode: document.getElementById('modeBadge').textContent,
      status: document.getElementById('statusChip').textContent,
      steps: document.getElementById('stepCounter').textContent,
      currentHidden: document.getElementById('currentLine').hidden,
    }))()`);
    check(`${run.language} Edit Code clears history`, cleared.readOnly === false && cleared.mode === 'Editing' && cleared.status === 'Idle' && cleared.steps === 'Step 0 / 0' && cleared.currentHidden, JSON.stringify(cleared));
  }

  // -------------------------------------------------------------------------
  // A paused line far down the file is revealed without losing alignment
  // -------------------------------------------------------------------------
  const revealPrefix = Array.from({ length: 80 }, (_, index) => `# reveal filler ${index}`).join('\n');
  await setLanguage('python3');
  await setCode(`${revealPrefix}
class Solution:
    def add(self, a, b):
        return a + b
`, 'add');
  await setArgs('a = 1, b = 2', '3');
  await runAndWaitForPause();
  const revealed = await evaluate(`(() => {
    const input = document.getElementById('codeInput');
    const current = document.getElementById('currentLine');
    const row = Array.from(document.querySelectorAll('.gutter-line')).find((item) => item.classList.contains('current'));
    const inputRect = input.getBoundingClientRect();
    const currentRect = current.getBoundingClientRect();
    const rowRect = row?.getBoundingClientRect();
    return {
      scrollTop: input.scrollTop,
      line: Number(row?.dataset.line),
      currentTop: currentRect.top,
      rowTop: rowRect?.top,
      viewTop: inputRect.top,
      viewBottom: inputRect.bottom,
      currentRowDelta: rowRect ? Math.abs(currentRect.top - rowRect.top) : 999,
    };
  })()`);
  check('distant paused line auto-reveals', revealed.scrollTop > 0 && revealed.line > 80 && revealed.currentTop >= revealed.viewTop && revealed.currentTop <= revealed.viewBottom, JSON.stringify(revealed));
  check('auto-revealed line stays aligned', revealed.currentRowDelta < 1, JSON.stringify(revealed));
  await editCode();

  // -------------------------------------------------------------------------
  // Exception line mapping on every engine
  // -------------------------------------------------------------------------
  const exceptionRuns = [
    {
      language: 'python3',
      method: 'add',
      line: 3,
      code: `class Solution:
    def add(self, a, b):
        value = [a][5]
        return value
`,
    },
    {
      language: 'javascript',
      method: 'add',
      line: 2,
      code: `var add = function(a, b) {
    const value = [a][5].toString();
    return value;
};
`,
    },
    {
      language: 'typescript',
      method: 'add',
      line: 2,
      code: `function add(a: number, b: number): string {
    const value = [a][5].toString();
    return value;
}
`,
    },
    {
      language: 'java',
      method: 'add',
      line: 4,
      code: `class Solution {
    public int add(int a, int b) {
        int[] values = new int[1];
        return values[5];
    }
}
`,
    },
  ];

  for (const exceptionRun of exceptionRuns) {
    await setLanguage(exceptionRun.language);
    await setCode(exceptionRun.code, exceptionRun.method);
    await setArgs('a = 1, b = 2', '3');
    await runAndWaitForPause();
    for (let i = 0; i < 10; i++) {
      const status = await evaluate(`document.getElementById('statusChip').textContent`);
      if (status === 'Error') break;
      const disabled = await evaluate(`document.getElementById('nextBtn').disabled`);
      if (disabled) break;
      await evaluate(`document.getElementById('nextBtn').click()`);
      await waitFor(`!document.body.classList.contains('busy')`, 15000, 'step to exception');
    }
    const exception = await evaluate(`(() => {
      const current = document.getElementById('currentLine');
      const row = Array.from(document.querySelectorAll('.gutter-line')).find((item) => item.classList.contains('current'));
      const input = document.getElementById('codeInput');
      const highlight = document.getElementById('highlight');
      const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
      const currentRect = current.getBoundingClientRect();
      const rowRect = row?.getBoundingClientRect();
      const highlightRect = highlight.getBoundingClientRect();
      const line = Number(row?.dataset.line);
      return {
        status: document.getElementById('statusChip').textContent,
        line,
        exception: current.classList.contains('exception'),
        currentRowDelta: rowRect ? Math.abs(currentRect.top - rowRect.top) : 999,
        currentHighlightDelta: Math.abs(currentRect.top - (highlightRect.top + ${PAD_Y} + (line - 1) * lineHeight)),
        errorVisible: document.getElementById('errorBlock').hidden === false,
      };
    })()`);
    check(`${exceptionRun.language} exception maps to the source line`, exception.status === 'Runtime Error' && exception.line === exceptionRun.line && exception.exception && exception.errorVisible, JSON.stringify(exception));
    check(`${exceptionRun.language} exception line remains aligned`, exception.currentRowDelta < 1 && exception.currentHighlightDelta < 1, JSON.stringify(exception));
    await editCode();
  }

  // -------------------------------------------------------------------------
  // Phase 3: result comparison, error categories, and state invalidation
  // -------------------------------------------------------------------------
  const terminalStatuses = new Set([
    'Accepted', 'Wrong Answer', 'Finished', 'Runtime Error', 'Compilation Error',
    'Invalid Input', 'Could Not Start', 'Time Limit Exceeded', 'Debugger Error',
  ]);

  async function runToTerminal(maxSteps = 10) {
    let status = '';
    for (let i = 0; i < maxSteps; i++) {
      status = await evaluate(`document.getElementById('statusChip').textContent`);
      if (terminalStatuses.has(status)) return status;
      const disabled = await evaluate(`document.getElementById('nextBtn').disabled`);
      if (disabled) return status;
      await evaluate(`document.getElementById('nextBtn').click()`);
      await waitFor(`!document.body.classList.contains('busy')`, 20000, 'step toward terminal state');
      await wait(160);
    }
    return status;
  }

  async function setCodeRaw(code) {
    await evaluate(`(() => {
      const input = document.getElementById('codeInput');
      input.value = ${JSON.stringify(code)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await wait(250);
  }

  await setLanguage('python3');
  await setCode(`class Solution:
    def twoSum(self, nums, target):
        return [0, 0]
`, 'twoSum');
  await setArgs('nums = [2,7,11,15], target = 9', '[0,1]', 'twoSum');
  await runAndWaitForPause();
  await runToTerminal();
  const wrong = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    badge: document.getElementById('resultBadge').textContent,
    badgeHidden: document.getElementById('resultBadge').hidden,
    tone: document.getElementById('resultSection').dataset.tone,
    compareHidden: document.getElementById('resultCompare').hidden,
    expected: document.getElementById('expectedOutput').textContent,
    actual: document.getElementById('actualOutput').textContent,
    input: document.getElementById('resultInput').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
    boardTitle: document.getElementById('boardTitle').textContent,
    bannerTitle: document.getElementById('snapshotTitle').textContent,
    runMeta: document.getElementById('runMeta').textContent,
  }))()`);
  check(
    'wrong answer compares expected and actual as text',
    wrong.status === 'Wrong Answer'
      && wrong.chipClass.includes('wrong')
      && wrong.badge === 'Wrong Answer'
      && !wrong.badgeHidden
      && wrong.tone === 'wrong'
      && wrong.compareHidden === false
      && wrong.expected === '[0,1]'
      && wrong.actual === '[0,0]'
      && /nums = \[2,7,11,15\]/.test(wrong.input)
      && wrong.errorHidden
      && wrong.boardTitle === 'Wrong Answer'
      && /differs/i.test(wrong.bannerTitle)
      && /wrong answer/i.test(wrong.runMeta),
    JSON.stringify(wrong),
  );

  await editCode();
  const invalidated = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    compareHidden: document.getElementById('resultCompare').hidden,
    badgeHidden: document.getElementById('resultBadge').hidden,
    badge: document.getElementById('resultBadge').textContent,
    resultText: document.getElementById('resultValue').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
    mode: document.getElementById('modeBadge').textContent,
  }))()`);
  check(
    'Edit Code clears stale comparison and result state',
    invalidated.status === 'Idle'
      && invalidated.compareHidden
      && invalidated.badgeHidden
      && invalidated.badge === ''
      && /Shown when execution finishes/.test(invalidated.resultText)
      && invalidated.errorHidden
      && invalidated.mode === 'Editing',
    JSON.stringify(invalidated),
  );

  await setCode(`class Solution:
    def twoSum(self, nums, target):
        return [0, 1]
`, 'twoSum');
  await setArgs('nums = [2,7,11,15], target = 9', '[0,1]', 'twoSum');
  await runAndWaitForPause();
  await runToTerminal();
  const accepted = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    badge: document.getElementById('resultBadge').textContent,
    tone: document.getElementById('resultSection').dataset.tone,
    compareHidden: document.getElementById('resultCompare').hidden,
    value: document.getElementById('resultValue').textContent,
    expectedMatch: document.getElementById('expectedMatch').textContent,
    expectedMatchHidden: document.getElementById('expectedMatch').hidden,
    boardTitle: document.getElementById('boardTitle').textContent,
    bannerTitle: document.getElementById('snapshotTitle').textContent,
    bannerDetail: document.getElementById('snapshotDetail').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
  }))()`);
  check(
    'accepted output is labelled without a false comparison',
    accepted.status === 'Accepted'
      && accepted.chipClass.includes('accepted')
      && accepted.badge === 'Accepted'
      && accepted.tone === 'accepted'
      && accepted.compareHidden
      && /\[0,\s*1\]/.test(accepted.value)
      && accepted.expectedMatch === 'matches'
      && !accepted.expectedMatchHidden
      && accepted.boardTitle === 'Accepted'
      && /matches/i.test(accepted.bannerTitle)
      && /returned value is shown below/i.test(accepted.bannerDetail)
      && !/final variables/i.test(accepted.bannerDetail)
      && accepted.errorHidden,
    JSON.stringify(accepted),
  );
  await editCode();

  await setCode(`class Solution:
    def add(self, a, b):
        value = [a][5]
        return value
`, 'add');
  await setArgs('a = 1, b = 2', '3');
  await runAndWaitForPause();
  await runToTerminal();
  const runtimeError = await evaluate(`(() => {
    const details = document.getElementById('errorDetails');
    return {
      status: document.getElementById('statusChip').textContent,
      chipClass: document.getElementById('statusChip').className,
      badge: document.getElementById('errorBadge').textContent,
      tone: document.getElementById('errorBlock').dataset.tone,
      message: document.getElementById('errorMessage').textContent,
      explain: document.getElementById('errorExplain').textContent,
      meta: document.getElementById('errorMeta').textContent,
      detailsHidden: details.hidden,
      detailsOpen: details.open,
      trace: document.getElementById('errorTrace').textContent,
      result: document.getElementById('resultValue').textContent,
      boardTitle: document.getElementById('boardTitle').textContent,
    };
  })()`);
  check(
    'runtime error preserves the original message, line, and details',
    runtimeError.status === 'Runtime Error'
      && runtimeError.chipClass.includes('error')
      && runtimeError.badge === 'Runtime Error'
      && runtimeError.tone === 'error'
      && /IndexError: list index out of range/.test(runtimeError.message)
      && /outside the valid range/.test(runtimeError.explain)
      && /line 3/.test(runtimeError.meta)
      && runtimeError.detailsHidden === false
      && runtimeError.detailsOpen === false
      && /IndexError/.test(runtimeError.trace)
      && /execution stopped/i.test(runtimeError.result)
      && runtimeError.boardTitle === 'Execution stopped',
    JSON.stringify(runtimeError),
  );
  await evaluate(`document.getElementById('errorDetails').querySelector('summary').click()`);
  await wait(120);
  const detailsOpen = await evaluate(`(() => ({
    open: document.getElementById('errorDetails').open,
    traceVisible: document.getElementById('errorTrace').getBoundingClientRect().height > 0,
    message: document.getElementById('errorMessage').textContent,
  }))()`);
  check('technical details disclose without replacing the original message', detailsOpen.open && detailsOpen.traceVisible && /IndexError/.test(detailsOpen.message), JSON.stringify(detailsOpen));
  await editCode();

  await setCodeRaw(`class Solution:
    def add(self, a, b)
        return a + b
`);
  await setArgs('a = 1, b = 2', '3');
  await evaluate(`document.getElementById('runBtn').click()`);
  await waitFor(`document.getElementById('statusChip').textContent === 'Compilation Error'`, 25000, 'compilation error');
  await wait(250);
  const compileError = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    badge: document.getElementById('errorBadge').textContent,
    tone: document.getElementById('errorBlock').dataset.tone,
    message: document.getElementById('errorMessage').textContent,
    explain: document.getElementById('errorExplain').textContent,
    hint: document.getElementById('errorHint').textContent,
    meta: document.getElementById('errorMeta').textContent,
    result: document.getElementById('resultValue').textContent,
    boardTitle: document.getElementById('boardTitle').textContent,
    mode: document.getElementById('modeBadge').textContent,
    compareHidden: document.getElementById('resultCompare').hidden,
  }))()`);
  check(
    'compilation error is not mislabelled as a runtime failure',
    compileError.status === 'Compilation Error'
      && compileError.badge === 'Compilation Error'
      && compileError.tone === 'error'
      && /expected ':'/.test(compileError.message)
      && /rejected before it could run/.test(compileError.explain)
      && /did not include a source line/.test(compileError.hint)
      && /no session started/.test(compileError.meta)
      && /did not compile/.test(compileError.result)
      && compileError.boardTitle === 'Could not start'
      && compileError.mode === 'Editing'
      && compileError.compareHidden,
    JSON.stringify(compileError),
  );

  await setLanguage('python3');
  await setCode(`class Solution:
    def twoSum(self, nums, target):
        return [0, 1]
`, 'twoSum');
  await setArgs('nums = [', '[0,1]', 'twoSum');
  await evaluate(`document.getElementById('runBtn').click()`);
  await waitFor(`document.getElementById('statusChip').textContent === 'Invalid Input'`, 15000, 'invalid input');
  await wait(250);
  const invalidInput = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    badge: document.getElementById('errorBadge').textContent,
    tone: document.getElementById('errorBlock').dataset.tone,
    message: document.getElementById('errorMessage').textContent,
    explanation: document.getElementById('errorExplain').textContent,
    hint: document.getElementById('errorHint').textContent,
    context: document.getElementById('errorContext').textContent,
    result: document.getElementById('resultValue').textContent,
    mode: document.getElementById('modeBadge').textContent,
    compareHidden: document.getElementById('resultCompare').hidden,
  }))()`);
  check(
    'invalid input keeps the exact rejected test case',
    invalidInput.status === 'Invalid Input'
      && invalidInput.chipClass.includes('invalid')
      && invalidInput.badge === 'Invalid Input'
      && invalidInput.tone === 'warning'
      && /Testcase:/.test(invalidInput.message)
      && /argument list/i.test(invalidInput.explanation + invalidInput.hint)
      && /Input: nums = \[/.test(invalidInput.context)
      && /No program was started/.test(invalidInput.result)
      && invalidInput.mode === 'Editing'
      && invalidInput.compareHidden,
    JSON.stringify(invalidInput),
  );

  await setLanguage('javascript');
  await setCodeRaw(`var twoSum = function(nums, target) {
    return [0, 0;
};
`);
  await setArgs('nums = [2,7,11,15], target = 9', '[0,1]', 'twoSum');
  await evaluate(`document.getElementById('runBtn').click()`);
  await waitFor(`document.getElementById('statusChip').textContent === 'Could Not Start'`, 80000, 'javascript startup failure');
  const startupFailure = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    badge: document.getElementById('errorBadge').textContent,
    tone: document.getElementById('errorBlock').dataset.tone,
    message: document.getElementById('errorMessage').textContent,
    explain: document.getElementById('errorExplain').textContent,
    meta: document.getElementById('errorMeta').textContent,
    result: document.getElementById('resultValue').textContent,
    mode: document.getElementById('modeBadge').textContent,
  }))()`);
  check(
    'javascript startup failure is labelled honestly, not as a timeout verdict',
    startupFailure.status === 'Could Not Start'
      && startupFailure.badge === 'Could Not Start'
      && startupFailure.tone === 'error'
      && /selected method|did not reach/i.test(startupFailure.message + startupFailure.explain)
      && !/Time Limit Exceeded/.test(startupFailure.status)
      && /startup|did not start|no session/.test(startupFailure.meta)
      && startupFailure.mode === 'Editing',
    JSON.stringify(startupFailure),
  );

  await setLanguage('python3');
  await setCode(`class Solution:
    def add(self, a, b):
        return a + b
`, 'add');
  await setArgs('a = 1, b = 2', '3');
  await runAndWaitForPause();
  await evaluate(`(() => {
    window.__traceOriginalFetch = window.fetch;
    window.fetch = (url, options) => {
      if (String(url).includes('/action')) {
        window.fetch = window.__traceOriginalFetch;
        return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
      }
      return window.__traceOriginalFetch(url, options);
    };
    return true;
  })()`);
  await evaluate(`document.getElementById('nextBtn').click()`);
  await waitFor(`document.getElementById('statusChip').textContent === 'Time Limit Exceeded'`, 15000, 'timeout classification');
  await wait(400);
  const timedOut = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    chipClass: document.getElementById('statusChip').className,
    boardTitle: document.getElementById('boardTitle').textContent,
    bannerClass: document.getElementById('snapshotBanner').className,
    badge: document.getElementById('errorBadge').textContent,
    tone: document.getElementById('errorBlock').dataset.tone,
    message: document.getElementById('errorMessage').textContent,
    hint: document.getElementById('errorHint').textContent,
    meta: document.getElementById('errorMeta').textContent,
    result: document.getElementById('resultValue').textContent,
    stopDisabled: document.getElementById('stopBtn').disabled,
    runMeta: document.getElementById('runMeta').textContent,
  }))()`);
  check(
    'client timeout is classified as Time Limit Exceeded with a review path',
    timedOut.status === 'Time Limit Exceeded'
      && timedOut.chipClass.includes('timeout')
      && timedOut.boardTitle === 'Execution timed out'
      && /timeout/.test(timedOut.bannerClass)
      && timedOut.badge === 'Time Limit Exceeded'
      && timedOut.tone === 'timeout'
      && /did not respond in time/.test(timedOut.message)
      && /loop|blocking/i.test(timedOut.hint)
      && /execution deadline/.test(timedOut.meta)
      && /No return value was captured/.test(timedOut.result)
      && timedOut.stopDisabled === false
      && /Execution timed out/.test(timedOut.runMeta),
    JSON.stringify(timedOut),
  );
  await evaluate(`document.getElementById('stopBtn').click()`);
  await waitFor(`!document.body.classList.contains('busy') && document.getElementById('statusChip').textContent === 'Stopped'`, 15000, 'stop after timeout');
  const stopAfterTimeout = await evaluate(`(() => ({
    status: document.getElementById('statusChip').textContent,
    errorHidden: document.getElementById('errorBlock').hidden,
    badge: document.getElementById('errorBadge').textContent,
    readOnly: document.getElementById('codeInput').readOnly,
  }))()`);
  check(
    'Stop after a timeout keeps the timeout report for review',
    stopAfterTimeout.status === 'Stopped'
      && stopAfterTimeout.errorHidden === false
      && stopAfterTimeout.badge === 'Time Limit Exceeded'
      && stopAfterTimeout.readOnly,
    JSON.stringify(stopAfterTimeout),
  );
  await editCode();

  // -------------------------------------------------------------------------
  // Responsive editor usability
  // -------------------------------------------------------------------------
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
    { width: 1000, height: 700 },
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await wait(400);
    const layout = await evaluate(`(() => {
      const editor = document.getElementById('editorPane').getBoundingClientRect();
      const board = document.getElementById('boardPane').getBoundingClientRect();
      const code = document.getElementById('codeInput');
      const highlight = document.getElementById('highlight');
      const splitter = getComputedStyle(document.getElementById('paneSplitter'));
      const boardBody = document.getElementById('boardBody');
      const toolbar = document.querySelector('.topbar');
      const controlHeight = (id) => document.getElementById(id).getBoundingClientRect().height;
      return {
        editorWidth: editor.width,
        editorHeight: editor.height,
        boardWidth: board.width,
        boardHeight: board.height,
        codeHeight: code.getBoundingClientRect().height,
        highlightLineHeight: getComputedStyle(highlight).lineHeight,
        splitterDisplay: splitter.display,
        pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        boardOverflowX: boardBody.scrollWidth > boardBody.clientWidth + 1,
        toolbarOverflowX: toolbar.scrollWidth > toolbar.clientWidth + 1,
        controlHeights: [controlHeight('runBtn'), controlHeight('prevBtn'), controlHeight('nextBtn')],
        lines: code.value.split('\\n').length,
      };
    })()`);
    check(`${viewport.width}x${viewport.height} editor is usable`, layout.editorWidth >= 320 && layout.boardWidth >= 340 && layout.editorHeight > 200 && layout.codeHeight > 100, JSON.stringify(layout));
    check(`${viewport.width}x${viewport.height} has no page overflow`, layout.pageOverflowX === false, JSON.stringify(layout));
    check(`${viewport.width}x${viewport.height} splitter is active`, layout.splitterDisplay !== 'none', JSON.stringify(layout));
    check(`${viewport.width}x${viewport.height} keeps 18px code rows`, layout.highlightLineHeight === '18px', JSON.stringify(layout));
    check(`${viewport.width}x${viewport.height} board and toolbar do not overflow`, layout.boardOverflowX === false && layout.toolbarOverflowX === false, JSON.stringify(layout));
    check(`${viewport.width}x${viewport.height} controls keep a usable target`, layout.controlHeights.every((height) => height >= 24), JSON.stringify(layout.controlHeights));
  }

  // Result comparison survives resizing without losing the tested values.
  await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
  await wait(300);
  await setLanguage('python3');
  await setCode(`class Solution:
    def twoSum(self, nums, target):
        return [0, 0]
`, 'twoSum');
  await setArgs('nums = [2,7,11,15], target = 9', '[0,1]', 'twoSum');
  await runAndWaitForPause();
  await runToTerminal();
  const narrowCompare = await evaluate(`(() => {
    const boardBody = document.getElementById('boardBody');
    const compare = document.getElementById('resultCompare');
    return {
      status: document.getElementById('statusChip').textContent,
      visible: compare.hidden === false,
      expected: document.getElementById('expectedOutput').textContent,
      actual: document.getElementById('actualOutput').textContent,
      boardOverflowX: boardBody.scrollWidth > boardBody.clientWidth + 1,
      compareOverflowX: compare.scrollWidth > compare.clientWidth + 1,
    };
  })()`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await wait(350);
  const wideCompare = await evaluate(`(() => {
    const boardBody = document.getElementById('boardBody');
    const compare = document.getElementById('resultCompare');
    return {
      status: document.getElementById('statusChip').textContent,
      visible: compare.hidden === false,
      expected: document.getElementById('expectedOutput').textContent,
      actual: document.getElementById('actualOutput').textContent,
      boardOverflowX: boardBody.scrollWidth > boardBody.clientWidth + 1,
      compareOverflowX: compare.scrollWidth > compare.clientWidth + 1,
    };
  })()`);
  check(
    'wrong-answer comparison stays readable from 1000px to 1920px',
    narrowCompare.visible
      && narrowCompare.status === 'Wrong Answer'
      && narrowCompare.expected === '[0,1]'
      && narrowCompare.actual === '[0,0]'
      && !narrowCompare.boardOverflowX
      && !narrowCompare.compareOverflowX
      && wideCompare.visible
      && wideCompare.status === 'Wrong Answer'
      && wideCompare.expected === narrowCompare.expected
      && wideCompare.actual === narrowCompare.actual
      && !wideCompare.boardOverflowX
      && !wideCompare.compareOverflowX,
    JSON.stringify({ narrowCompare, wideCompare }),
  );
  await editCode();

  console.log(`\nUI TESTS OK (${results.length} checks)`);
} catch (error) {
  console.error('\nUI TESTS FAILED');
  console.error(error.stack || error.message);
  process.exitCode = 1;
} finally {
  try { cdp?.socket?.close(); } catch { /* ignore */ }
  chrome.kill();
  server.kill();
  await wait(500);
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch { /* profile may still be locked */ }
}
