/* ==========================================================================
   TRACE — Version 1 front-end
   A zero-dependency LeetCode-style workspace with a visual execution board.
   ========================================================================== */

const STORAGE_KEY = 'trace.v1';
const LEGACY_STORAGE_KEY = 'leetscope.v1';
const LINE_H = 18;
const PAD_Y = 12;
const INDENT = '    ';
const MIN_EDITOR_WIDTH = 320;
const MIN_BOARD_WIDTH = 340;
const SPLITTER_KEY_STEP = 24;

const $ = (id) => document.getElementById(id);

const els = {
  languageSelect: $('languageSelect'),
  methodSelect: $('methodSelect'),
  runBtn: $('runBtn'),
  prevBtn: $('prevBtn'),
  nextBtn: $('nextBtn'),
  stopBtn: $('stopBtn'),
  editCodeBtn: $('editCodeBtn'),
  statusChip: $('statusChip'),
  positionChip: $('positionChip'),
  stepCounter: $('stepCounter'),

  fileName: $('fileName'),
  dirtyDot: $('dirtyDot'),
  readonlyBadge: $('readonlyBadge'),
  bpCount: $('bpCount'),
  modeBadge: $('modeBadge'),
  editorModeHint: $('editorModeHint'),

  testcaseList: $('testcaseList'),
  testcaseCount: $('testcaseCount'),
  addTestcaseBtn: $('addTestcaseBtn'),
  testcaseInput: $('testcaseInput'),
  expectedValue: $('expectedValue'),
  expectedMatch: $('expectedMatch'),
  argsHint: $('argsHint'),

  workspace: $('workspace'),
  editorPane: $('editorPane'),
  boardPane: $('boardPane'),
  paneSplitter: $('paneSplitter'),

  codeInput: $('codeInput'),
  highlight: $('highlight'),
  highlightCode: $('highlightCode'),
  gutter: $('gutter'),
  gutterInner: $('gutterInner'),
  codeArea: $('codeArea'),
  currentLine: $('currentLine'),

  boardTitle: $('boardTitle'),
  boardStep: $('boardStep'),
  runMeta: $('runMeta'),
  boardBody: $('boardBody'),
  snapshotBanner: $('snapshotBanner'),
  snapshotTitle: $('snapshotTitle'),
  snapshotDetail: $('snapshotDetail'),
  scopes: $('scopes'),
  scopeSummary: $('scopeSummary'),
  variablesEmpty: $('variablesEmpty'),
  resultSection: $('resultSection'),
  resultValue: $('resultValue'),
  resultMeta: $('resultMeta'),
  resultBadge: $('resultBadge'),
  resultCompare: $('resultCompare'),
  expectedOutput: $('expectedOutput'),
  actualOutput: $('actualOutput'),
  resultInput: $('resultInput'),
  resultInputRow: $('resultInputRow'),
  compareNote: $('compareNote'),
  stdout: $('stdout'),
  errorBlock: $('errorBlock'),
  errorBadge: $('errorBadge'),
  errorExplain: $('errorExplain'),
  errorContext: $('errorContext'),
  errorHint: $('errorHint'),
  errorMessage: $('errorMessage'),
  errorMeta: $('errorMeta'),
  errorDetails: $('errorDetails'),
  errorDetailsSummary: $('errorDetailsSummary'),
  errorTrace: $('errorTrace'),
  sideHint: $('sideHint'),
  engineInfo: $('engineInfo'),

  toastHost: $('toastHost'),
};

const app = {
  boot: null,
  sessionId: null,
  language: 'python3',
  exampleId: 'two-sum',
  methods: [],
  method: '',
  params: [],
  status: 'idle',
  mode: 'editing',
  busy: false,
  stopped: false,
  lastState: null,
  viewState: null,
  currentLine: null,
  codeByLang: {},
  autoCode: {},
  bpByLang: {},
  methodByLang: {},
  input: '',
  expected: '',
  lastRun: null,
  runToken: 0,
  scanToken: 0,
  queue: Promise.resolve(),
  ready: false,

  problem: null,
  testcases: [],
  activeTestcase: 0,

  trace: [],
  traceIndex: -1,
  historyMode: false,

  splitRatio: null,
  splitDragging: false,
};

/* --------------------------------------------------------------------------
   storage
   -------------------------------------------------------------------------- */
let saveTimer = null;

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function save() {
  if (!app.ready) return;
  try {
    app.codeByLang[app.language] = els.codeInput.value;
    app.input = els.testcaseInput.value;
    app.expected = els.expectedValue.value;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 3,
      language: app.language,
      exampleId: app.exampleId,
      codeByLang: app.codeByLang,
      input: app.input,
      expected: app.expected,
      bpByLang: app.bpByLang,
      methodByLang: app.methodByLang,
      problem: trimProblem(app.problem),
      testcases: app.testcases,
      activeTestcase: app.activeTestcase,
    }));
  } catch { /* storage can be full or unavailable */ }
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 350);
}

/* --------------------------------------------------------------------------
   tiny helpers
   -------------------------------------------------------------------------- */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtMs(ms) {
  if (ms == null || Number.isNaN(ms)) return '';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function fmtValue(v) {
  if (v === undefined) return '—';
  if (v === null) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  if (Array.isArray(v)) return `[${v.map(fmtValue).join(',')}]`;
  try { return JSON.stringify(v); } catch { return String(v); }
}

function describeValue(desc) {
  if (desc == null) return 'undefined';
  if (typeof desc === 'string') return desc;
  if (typeof desc !== 'object') return String(desc);
  if ('value' in desc) return String(desc.value);
  return fmtValue(desc);
}

function langMeta(id) {
  return (app.boot?.languages || []).find((l) => l.id === id) || null;
}

function templateFor(id) {
  return langMeta(id)?.template || '';
}

function currentExample() {
  return (app.boot?.examples || []).find((e) => e.id === app.exampleId) || null;
}

function isDirtyNow() {
  return els.codeInput.value !== (app.autoCode[app.language] ?? '');
}

function currentBpSet() {
  const list = app.bpByLang[app.language] || [];
  return new Set(list.filter((n) => Number.isInteger(n) && n > 0));
}

function slugFromInput(input) {
  const raw = String(input || '').trim();
  const fromUrl = raw.match(/leetcode\.com\/problems\/([A-Za-z0-9-]+)/i);
  if (fromUrl) return fromUrl[1].toLowerCase();
  const bare = raw.match(/^([A-Za-z0-9][A-Za-z0-9-]*)$/);
  return bare ? bare[1].toLowerCase() : '';
}

/* --------------------------------------------------------------------------
   problem handoff model (no problem panel in Version 1)
   -------------------------------------------------------------------------- */
function trimProblem(p) {
  if (!p) return null;
  return {
    slug: p.slug,
    url: p.url,
    source: p.source,
    title: p.title,
    frontendId: p.frontendId,
    difficulty: p.difficulty,
    descriptionText: '',
    descriptionHtml: '',
    examples: (p.examples || []).slice(0, 8),
    starterCode: p.starterCode || undefined,
    metaData: p.metaData || null,
    notice: p.notice || '',
    offline: !!p.offline,
  };
}

function problemFromExample(ex) {
  if (!ex) return null;
  const title = String(ex.title || '');
  return {
    slug: ex.slug || ex.id,
    url: ex.url,
    source: 'builtin',
    title: title.replace(/^\d+\.\s*/, ''),
    frontendId: (title.match(/^(\d+)\./) || [])[1] || null,
    difficulty: ex.difficulty || null,
    descriptionText: '',
    descriptionHtml: '',
    examples: ex.examples || [],
    starterCode: ex.code || {},
    offline: !!ex.offline,
  };
}

/* --------------------------------------------------------------------------
   testcases
   -------------------------------------------------------------------------- */
function newTestcaseId() {
  return 'tc_' + Math.random().toString(36).slice(2, 9);
}

function normalizeTestcase(tc, i) {
  const source = tc.source === 'custom' ? 'custom'
    : tc.source === 'generated' ? 'generated'
      : 'official';
  return {
    id: tc.id || newTestcaseId(),
    name: tc.name || `Case ${i + 1}`,
    input: String(tc.input ?? ''),
    expected: String(tc.expected ?? ''),
    source,
  };
}

function getActiveTestcase() {
  return app.testcases[app.activeTestcase] || null;
}

function buildTestcasesFromProblem(problem) {
  const examples = Array.isArray(problem?.examples) ? problem.examples : [];
  if (examples.length) {
    return examples.map((ex, i) => ({
      name: ex.name || `Example ${i + 1}`,
      input: ex.input || '',
      expected: ex.output || ex.expected || '',
      source: ex.source === 'generated' ? 'generated' : 'official',
    }));
  }
  return [{
    name: 'Case 1',
    input: problem?.testcase || '',
    expected: problem?.expected || '',
    source: 'official',
  }];
}

function loadActiveTestcase() {
  const tc = getActiveTestcase();
  if (!tc) return;
  els.testcaseInput.value = tc.input;
  els.expectedValue.value = tc.expected;
  app.input = tc.input;
  app.expected = tc.expected;
  els.expectedMatch.hidden = true;
  els.testcaseCount.textContent = String(app.testcases.length);
}

function setTestcases(list, { active = 0 } = {}) {
  app.testcases = (list || []).filter(Boolean).map(normalizeTestcase);
  if (!app.testcases.length) {
    app.testcases = [normalizeTestcase({ name: 'Case 1', input: '', expected: '' }, 0)];
  }
  app.activeTestcase = Math.max(0, Math.min(active, app.testcases.length - 1));
  renderTestcases();
  loadActiveTestcase();
  invalidateRun('Test case changed. Run to start a fresh session.');
}

function renderTestcases() {
  els.testcaseList.innerHTML = '';
  const srcTitles = {
    official: 'Problem example',
    custom: 'Custom test case',
    generated: 'Generated edge case',
  };
  const locked = app.mode === 'debugging' || app.busy;
  app.testcases.forEach((tc, i) => {
    const chip = el('div', 'case-chip' + (i === app.activeTestcase ? ' active' : ''));
    chip.setAttribute('role', 'tab');
    chip.setAttribute('aria-selected', i === app.activeTestcase ? 'true' : 'false');
    chip.tabIndex = locked ? -1 : 0;
    chip.classList.toggle('locked', locked);
    chip.title = `${srcTitles[tc.source] || 'Test case'}: ${tc.name}`;
    chip.append(el('span', `case-src ${tc.source}`));
    chip.append(el('span', 'case-name', tc.name));
    if (tc.status) {
      const sym = tc.status === 'pass' ? '✓' : tc.status === 'fail' || tc.status === 'error' ? '✕' : '•';
      chip.append(el('span', `case-status ${tc.status}`, sym));
    }
    const del = el('button', 'case-del', '×');
    del.type = 'button';
    del.title = 'Delete test case';
    del.disabled = locked || app.testcases.length === 1;
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteTestcase(i);
    });
    chip.appendChild(del);
    chip.addEventListener('click', () => selectTestcase(i));
    chip.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectTestcase(i);
      }
    });
    els.testcaseList.appendChild(chip);
  });
  els.testcaseCount.textContent = String(app.testcases.length);
}

function selectTestcase(i) {
  if (app.mode === 'debugging' || app.busy) return;
  if (i === app.activeTestcase || !app.testcases[i]) return;
  app.activeTestcase = i;
  renderTestcases();
  loadActiveTestcase();
  invalidateRun('Test case changed. Run to start a fresh session.');
  save();
}

function renumberDefaultTestcases() {
  app.testcases.forEach((tc, i) => {
    if (/^Case \d+$/.test(tc.name)) tc.name = `Case ${i + 1}`;
  });
}

function deleteTestcase(i) {
  if (app.mode === 'debugging' || app.busy) return;
  if (app.testcases.length === 1) {
    showToast('Keep at least one test case.', 'info');
    return;
  }
  app.testcases.splice(i, 1);
  if (app.activeTestcase >= app.testcases.length) app.activeTestcase = app.testcases.length - 1;
  else if (app.activeTestcase > i) app.activeTestcase -= 1;
  renumberDefaultTestcases();
  renderTestcases();
  loadActiveTestcase();
  invalidateRun('Test case deleted. Run to start a fresh session.');
  save();
}

function addTestcase() {
  if (app.mode === 'debugging' || app.busy) return;
  const tc = normalizeTestcase({
    name: `Case ${app.testcases.length + 1}`,
    input: '',
    expected: '',
    source: 'custom',
  }, app.testcases.length);
  app.testcases.push(tc);
  app.activeTestcase = app.testcases.length - 1;
  renderTestcases();
  loadActiveTestcase();
  invalidateRun('Custom test case added. Run when ready.');
  save();
  els.testcaseInput.focus();
}

function updateActiveTestcaseFromEditor() {
  const tc = getActiveTestcase();
  if (!tc) return;
  tc.input = els.testcaseInput.value;
  tc.expected = els.expectedValue.value;
  tc.status = null;
  app.input = tc.input;
  app.expected = tc.expected;
  saveSoon();
}

/* --------------------------------------------------------------------------
   trace / state history
   -------------------------------------------------------------------------- */
function updateTraceUI() {
  const total = app.trace.length;
  const idx = app.traceIndex;
  els.stepCounter.textContent = total ? `Step ${Math.max(0, idx) + 1} / ${total}` : 'Step 0 / 0';
  els.boardStep.textContent = total ? `Snapshot ${Math.max(0, idx) + 1} of ${total}` : 'No snapshot';
}

function resetTrace() {
  app.trace = [];
  app.traceIndex = -1;
  app.historyMode = false;
  updateTraceUI();
}

function pushTrace(state) {
  if (!state) return;
  if (app.traceIndex < app.trace.length - 1) {
    app.trace = app.trace.slice(0, app.traceIndex + 1);
  }
  const last = app.trace[app.trace.length - 1];
  if (last !== state) app.trace.push(state);
  app.traceIndex = app.trace.length - 1;
  app.viewState = state;
  app.historyMode = false;
  updateTraceUI();
}

function goToTrace(i, { focus = false } = {}) {
  if (!app.trace.length) return;
  const idx = Math.max(0, Math.min(i, app.trace.length - 1));
  const atLiveState = idx >= app.trace.length - 1;
  app.traceIndex = idx;
  app.viewState = app.trace[idx];
  app.historyMode = !atLiveState;
  applyState(app.viewState, { history: !atLiveState, focus });
  if (app.historyMode) {
    setSideHint(`Viewing history: snapshot ${idx + 1} of ${app.trace.length}. The live session is unchanged.`);
  }
  updateTraceUI();
  updateControls();
}

function previousStep() {
  if (app.busy) return;
  if (app.traceIndex > 0) goToTrace(app.traceIndex - 1);
}

function nextStep() {
  if (app.busy) return;
  if (app.traceIndex < app.trace.length - 1) {
    goToTrace(app.traceIndex + 1);
    return;
  }
  if (!app.sessionId || app.status !== 'paused' || app.historyMode) return;
  doAction('step', { mode: 'over' }, 'Stepping over…');
}

/* --------------------------------------------------------------------------
   HTTP + serialized session access
   -------------------------------------------------------------------------- */
async function api(method, path, body, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = {};
    if (text) {
      try { json = JSON.parse(text); } catch { json = { error: text }; }
    }
    if (!res.ok) {
      const err = new Error(json.error || `Request failed (${res.status})`);
      err.status = res.status;
      if (json.phase) err.phase = json.phase;
      throw err;
    }
    return json;
  } catch (e) {
    if (e.name === 'AbortError') {
      const timeout = new Error('The debugger did not respond in time. The program may be stuck in a long loop.');
      timeout.name = 'TimeoutError';
      throw timeout;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function serial(fn) {
  const run = app.queue.then(fn, fn);
  app.queue = run.then(() => {}, () => {});
  return run;
}

/* --------------------------------------------------------------------------
   toasts
   -------------------------------------------------------------------------- */
function showToast(message, kind = 'info', ttl = 6000) {
  const node = el('div', `toast ${kind}`, message);
  els.toastHost.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateY(8px)';
    node.style.transition = 'opacity .2s, transform .2s';
    setTimeout(() => node.remove(), 220);
  }, ttl);
}

/* --------------------------------------------------------------------------
   syntax highlighting
   -------------------------------------------------------------------------- */
const KEYWORDS = {
  python3: new Set(('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case').split(' ')),
  javascript: new Set(('var let const function return if else for while do switch case break continue new class extends super this try catch finally throw typeof instanceof in of delete void yield async await import export from default static get set true false null undefined NaN Infinity').split(' ')),
  typescript: new Set(('var let const function return if else for while do switch case break continue new class extends super this try catch finally throw typeof instanceof in of delete void yield async await import export from default static get set interface type enum implements public private protected readonly namespace declare as satisfies keyof infer never unknown any string number boolean object symbol bigint true false null undefined').split(' ')),
  java: new Set(('public private protected class interface enum extends implements static final abstract synchronized native transient volatile void int long short byte char float double boolean if else for while do switch case break continue return new this super try catch finally throw throws instanceof import package true false null var record sealed permits').split(' ')),
  cpp: new Set(('auto bool break case char class const constexpr continue default delete do double else enum explicit extern false float for friend goto if inline int long mutable namespace new nullptr operator private protected public register return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while std string vector unordered_map unordered_set map set pair size_t').split(' ')),
  c: new Set(('auto break case char const continue default do double else enum extern false float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while true false NULL size_t').split(' ')),
  go: new Set(('func package import var const type struct interface map chan go defer select case default if else for range switch break continue return fallthrough goto true false nil make new len cap append copy delete panic recover int int64 int32 string bool byte rune float64 float32').split(' ')),
  ruby: new Set(('def end if elsif else unless while until for in do return yield true false nil and or not class module self begin rescue ensure raise attr_accessor attr_reader attr_writer new').split(' ')),
};
const LITERALS = new Set(('true false null undefined None True False nullptr nil NaN Infinity').split(' '));
const TYPE_NAMES = {
  python3: new Set(('int float complex bool str bytes bytearray list tuple dict set frozenset object range type memoryview').split(' ')),
  javascript: new Set(('Array ArrayBuffer BigInt Boolean DataView Date Error Function Map Number Object Promise Proxy RegExp Set String Symbol WeakMap WeakSet Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array').split(' ')),
  typescript: new Set(('any unknown never string number boolean bigint symbol object void undefined null Array ArrayBuffer Boolean Date Error Function Map Number Object Promise Record Partial Pick Omit Readonly Required Exclude Extract NonNullable ReturnType Parameters ConstructorParameters InstanceType Awaited Set String Symbol WeakMap WeakSet').split(' ')),
  java: new Set(('String Integer Long Short Byte Double Float Boolean Character Object List ArrayList LinkedList Map HashMap LinkedHashMap Set HashSet TreeSet Queue Deque ArrayDeque StringBuilder StringBuffer Exception RuntimeException IOException Math System int long short byte char float double boolean void').split(' ')),
  cpp: new Set(('int long short byte char float double bool void string vector map set unordered_map unordered_set pair size_t').split(' ')),
  c: new Set(('int long short char float double void size_t').split(' ')),
  go: new Set(('int int64 int32 string bool byte rune float64 float32 error any').split(' ')),
};
const DECLARATION_WORDS = new Set(('class interface enum record def function func type struct namespace').split(' '));
const NUMBER_RE = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)[fFdDlLjJ]?$/;
const ESCAPE_RE = /\\(?:x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|[0-7]{1,3}|[\s\S])/g;

function classifyToken(t, lang, kw, prevWord) {
  if (t.startsWith('//') || t.startsWith('/*')) return 'com';
  if (t.startsWith('#')) return (lang === 'python3' || lang === 'ruby') ? 'com' : 'pre';
  if (t.startsWith('"') || t.startsWith("'") || t.startsWith('`')) return 'str';
  if (NUMBER_RE.test(t)) return 'num';
  if (/^[A-Za-z_$][\w$]*$/.test(t)) {
    if (LITERALS.has(t)) return 'lit';
    if (TYPE_NAMES[lang]?.has(t)) return 'type';
    if (DECLARATION_WORDS.has(prevWord)) return 'def';
    if (kw.has(t)) return 'kw';
    if (/^[A-Z]/.test(t)) return 'type';
    return null;
  }
  return null;
}

function highlightString(token) {
  ESCAPE_RE.lastIndex = 0;
  let out = '';
  let last = 0;
  let m;
  while ((m = ESCAPE_RE.exec(token))) {
    if (m.index > last) out += escHtml(token.slice(last, m.index));
    out += `<span class="tok-esc">${escHtml(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  if (last < token.length) out += escHtml(token.slice(last));
  return `<span class="tok-str">${out}</span>`;
}

function highlightCode(code, lang) {
  const kw = KEYWORDS[lang] || KEYWORDS.javascript;
  const isHashComment = lang === 'python3' || lang === 'ruby';
  const isC = lang === 'c' || lang === 'cpp';
  const parts = [
    '\\/\\/[^\\n]*',
    '\\/\\*[\\s\\S]*?\\*\\/',
  ];
  if (isHashComment || isC) parts.push('#[^\\n]*');
  if (lang === 'python3') parts.push('"""[\\s\\S]*?"""', "'''[\\s\\S]*?'''");
  parts.push(
    '"(?:\\\\.|[^"\\\\\\n])*"',
    "'(?:\\\\.|[^'\\\\\\n])*'",
    '`(?:\\\\.|[^`\\\\])*`',
    '0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\\d[\\d_]*(?:\\.[\\d_]*)?|\\.\\d[\\d_]*)(?:[eE][+-]?[\\d_]+)?[fFdDlLjJ]?',
    '[A-Za-z_$][\\w$]*',
    '[\\s\\S]',
  );
  const re = new RegExp(parts.join('|'), 'g');
  let out = '';
  let last = 0;
  let prevWord = '';
  let m;
  while ((m = re.exec(code))) {
    if (m.index > last) out += escHtml(code.slice(last, m.index));
    const token = m[0];
    if (!token) { re.lastIndex++; continue; }
    const cls = classifyToken(token, lang, kw, prevWord);
    if (cls === 'str') out += highlightString(token);
    else out += cls ? `<span class="tok-${cls}">${escHtml(token)}</span>` : escHtml(token);
    if (/^[A-Za-z_$][\w$]*$/.test(token)) prevWord = token;
    last = m.index + token.length;
  }
  if (last < code.length) out += escHtml(code.slice(last));
  return out;
}

/* --------------------------------------------------------------------------
   editor rendering
   -------------------------------------------------------------------------- */
let renderQueued = false;

function scheduleEditorRender() {
  if (document.hidden) {
    renderQueued = false;
    renderEditor();
    return;
  }
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderEditor();
  });
}

function renderEditor() {
  const code = els.codeInput.value;
  els.highlightCode.innerHTML = highlightCode(code, app.language);
  renderGutter();
  syncScroll({ immediate: true });
}

function editorLineCount() {
  const lines = els.codeInput.value.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return Math.max(lines.length, 1);
}

function renderGutter() {
  const count = editorLineCount();
  const bps = currentBpSet();
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= count; i++) {
    const row = el('div', 'gutter-line' + (bps.has(i) ? ' has-bp' : '') + (app.currentLine === i ? ' current' : ''));
    row.dataset.line = String(i);
    row.appendChild(el('span', 'bp-dot'));
    row.appendChild(el('span', 'ln', String(i)));
    frag.appendChild(row);
  }
  els.gutterInner.innerHTML = '';
  els.gutterInner.appendChild(frag);
}

let scrollFrame = 0;

function applyScrollPosition() {
  const top = els.codeInput.scrollTop;
  const left = els.codeInput.scrollLeft;
  els.highlight.style.transform = `translate3d(${-left}px, ${-top}px, 0)`;
  els.gutterInner.style.transform = `translate3d(0, ${-top}px, 0)`;
  if (app.currentLine) {
    els.currentLine.style.transform = `translate3d(0, ${-top}px, 0)`;
  }
}

/**
 * The textarea owns both scrollbars. The highlight layer and gutter are moved
 * with transforms rather than by scrolling separate elements, which keeps the
 * caret/selection on the textarea while all layers use one scroll position.
 */
function syncScroll({ immediate = false } = {}) {
  if (immediate) {
    if (scrollFrame) {
      cancelAnimationFrame(scrollFrame);
      scrollFrame = 0;
    }
    applyScrollPosition();
    return;
  }
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    applyScrollPosition();
  });
}

/* --------------------------------------------------------------------------
   resizable two-pane splitter
   -------------------------------------------------------------------------- */
let splitDrag = null;

function isStackedLayout() {
  return window.matchMedia('(max-width: 820px)').matches;
}

function splitAvailableWidth() {
  if (!els.workspace) return 0;
  const style = getComputedStyle(els.workspace);
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const splitterWidth = els.paneSplitter?.offsetWidth || 0;
  return Math.max(0, els.workspace.clientWidth - padding - splitterWidth);
}

function splitBounds(available = splitAvailableWidth()) {
  const minEditor = Math.min(MIN_EDITOR_WIDTH, Math.max(0, available - MIN_BOARD_WIDTH));
  const maxEditor = Math.max(minEditor, available - MIN_BOARD_WIDTH);
  return { available, minEditor, maxEditor };
}

function updateSplitterAria(editorWidth, bounds = splitBounds()) {
  if (!els.paneSplitter || !bounds.available) return;
  const percent = Math.round((editorWidth / bounds.available) * 100);
  const minPercent = Math.round((bounds.minEditor / bounds.available) * 100);
  const maxPercent = Math.round((bounds.maxEditor / bounds.available) * 100);
  els.paneSplitter.setAttribute('aria-valuemin', String(minPercent));
  els.paneSplitter.setAttribute('aria-valuemax', String(maxPercent));
  els.paneSplitter.setAttribute('aria-valuenow', String(percent));
  els.paneSplitter.setAttribute('aria-valuetext', `${percent}% editor, ${100 - percent}% execution board`);
}

function setSplitWidth(width, { remember = true } = {}) {
  if (!els.workspace || !els.editorPane) return;
  const bounds = splitBounds();
  if (!bounds.available) return;
  const next = Math.max(bounds.minEditor, Math.min(bounds.maxEditor, width));
  els.workspace.style.setProperty('--editor-width', `${Math.round(next)}px`);
  if (remember) app.splitRatio = next / bounds.available;
  updateSplitterAria(next, bounds);
  requestAnimationFrame(() => syncScroll({ immediate: true }));
}

function resetSplit() {
  if (!els.workspace) return;
  app.splitRatio = null;
  els.workspace.style.removeProperty('--editor-width');
  requestAnimationFrame(() => {
    const bounds = splitBounds();
    if (bounds.available) updateSplitterAria(els.editorPane.getBoundingClientRect().width, bounds);
    syncScroll({ immediate: true });
  });
}

function applySplitterOnResize() {
  if (isStackedLayout()) {
    syncScroll();
    return;
  }
  if (app.splitRatio == null) {
    const bounds = splitBounds();
    if (bounds.available) updateSplitterAria(els.editorPane.getBoundingClientRect().width, bounds);
    syncScroll();
    return;
  }
  setSplitWidth(app.splitRatio * splitAvailableWidth(), { remember: false });
}

function endSplitDrag(pointerId) {
  if (!splitDrag) return;
  if (pointerId != null && splitDrag.pointerId !== pointerId) return;
  const capturedId = splitDrag.pointerId;
  splitDrag = null;
  app.splitDragging = false;
  document.body.classList.remove('resizing-panes');
  els.paneSplitter.classList.remove('dragging');
  try { els.paneSplitter.releasePointerCapture(capturedId); } catch { /* already released */ }
  syncScroll({ immediate: true });
}

function initPaneSplitter() {
  const splitter = els.paneSplitter;
  if (!splitter) return;

  splitter.addEventListener('pointerdown', (e) => {
    if (app.splitDragging || isStackedLayout()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const available = splitAvailableWidth();
    const startWidth = els.editorPane.getBoundingClientRect().width;
    splitDrag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth,
    };
    app.splitDragging = true;
    app.splitRatio = available ? startWidth / available : 0.5;
    document.body.classList.add('resizing-panes');
    splitter.classList.add('dragging');
    try { splitter.setPointerCapture(e.pointerId); } catch { /* capture is optional */ }
    splitter.focus({ preventScroll: true });
  });

  splitter.addEventListener('pointermove', (e) => {
    if (!splitDrag || e.pointerId !== splitDrag.pointerId) return;
    e.preventDefault();
    setSplitWidth(splitDrag.startWidth + e.clientX - splitDrag.startX);
  });

  splitter.addEventListener('pointerup', (e) => endSplitDrag(e.pointerId));
  splitter.addEventListener('pointercancel', (e) => endSplitDrag(e.pointerId));
  splitter.addEventListener('lostpointercapture', (e) => endSplitDrag(e.pointerId));

  splitter.addEventListener('keydown', (e) => {
    if (isStackedLayout()) return;
    const bounds = splitBounds();
    if (!bounds.available) return;
    const current = els.editorPane.getBoundingClientRect().width;
    const step = e.shiftKey ? SPLITTER_KEY_STEP * 4 : SPLITTER_KEY_STEP;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitWidth(current - step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitWidth(current + step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      resetSplit();
    } else if (e.key === 'End') {
      e.preventDefault();
      setSplitWidth(bounds.maxEditor);
    }
  });

  splitter.addEventListener('dblclick', () => {
    if (!isStackedLayout()) resetSplit();
  });

  window.addEventListener('resize', applySplitterOnResize);

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => {
      if (!app.splitDragging) applySplitterOnResize();
    });
    observer.observe(els.workspace);
  }

  requestAnimationFrame(() => {
    const bounds = splitBounds();
    if (bounds.available) updateSplitterAria(els.editorPane.getBoundingClientRect().width, bounds);
  });
}

function updateGutterCurrent() {
  const rows = els.gutterInner.children;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.classList) continue;
    row.classList.toggle('current', Number(row.dataset.line) === app.currentLine);
  }
}

function setCurrentLine(line, isException = false, { reveal = true } = {}) {
  const valid = Number.isInteger(line) && line > 0 && line <= editorLineCount();
  app.currentLine = valid ? line : null;
  if (!app.currentLine) {
    els.currentLine.hidden = true;
    updateGutterCurrent();
    syncScroll({ immediate: true });
    return;
  }
  els.currentLine.hidden = false;
  els.currentLine.classList.toggle('exception', !!isException);
  els.currentLine.style.top = `${PAD_Y + (app.currentLine - 1) * LINE_H}px`;
  updateGutterCurrent();
  if (reveal) revealLine(app.currentLine);
  syncScroll({ immediate: true });
}

function revealLine(line) {
  const viewH = els.codeInput.clientHeight;
  if (!viewH) return;
  const lineTop = PAD_Y + (line - 1) * LINE_H;
  const lineBottom = lineTop + LINE_H;
  const scrollTop = els.codeInput.scrollTop;
  let top = scrollTop;
  if (lineTop < scrollTop + PAD_Y) {
    top = lineTop - PAD_Y;
  } else if (lineBottom > scrollTop + viewH - PAD_Y) {
    top = lineBottom - viewH + PAD_Y;
  }
  top = Math.max(0, Math.min(top, els.codeInput.scrollHeight - viewH));
  if (top !== scrollTop) els.codeInput.scrollTop = top;
}

/* --------------------------------------------------------------------------
   editor interaction
   -------------------------------------------------------------------------- */
function onCodeInput() {
  if (app.mode === 'debugging') return;
  app.codeByLang[app.language] = els.codeInput.value;
  els.dirtyDot.hidden = !isDirtyNow();
  if (app.sessionId || app.trace.length) {
    invalidateRun('Code changed. The previous execution history was cleared.');
  }
  scheduleEditorRender();
  scheduleMethodScan();
  saveSoon();
}

function replaceEditorRange(start, end, text, { caret = null, selectionStart = null, selectionEnd = null } = {}) {
  const input = els.codeInput;
  input.focus();
  input.setSelectionRange(start, end);
  const beforeValue = input.value;
  let inputFired = false;
  const markInput = () => { inputFired = true; };
  input.addEventListener('input', markInput, { once: true });
  try {
    if (text) document.execCommand('insertText', false, text);
    else document.execCommand('delete');
  } catch { /* fall through to the direct-range fallback */ }
  input.removeEventListener('input', markInput);

  if (input.value === beforeValue) {
    input.setRangeText(text, start, end, 'end');
  }
  if (!inputFired) onCodeInput();

  if (caret != null) input.setSelectionRange(caret, caret);
  else if (selectionStart != null) {
    input.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
  }
}

function selectedLineBlock(value, start, end) {
  const blockStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  let endProbe = end;
  if (end > start && value[end - 1] === '\n') endProbe = end - 1;
  const nextBreak = value.indexOf('\n', endProbe);
  const blockEnd = nextBreak === -1 ? value.length : nextBreak;
  return { blockStart, blockEnd };
}

function indentSelection(direction) {
  const input = els.codeInput;
  const value = input.value;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const lineBreak = value.indexOf('\n', end);

  if (start === end && direction < 0) {
    const lineEnd = lineBreak === -1 ? value.length : lineBreak;
    const lineText = value.slice(lineStart, lineEnd);
    const match = lineText.match(/^(?: {1,4}|\t)/);
    if (!match) return;
    replaceEditorRange(lineStart, lineStart + match[0].length, '', {
      caret: Math.max(lineStart, start - match[0].length),
    });
    return;
  }

  if (start === end) {
    replaceEditorRange(start, end, INDENT, { caret: start + INDENT.length });
    return;
  }

  const { blockStart, blockEnd } = selectedLineBlock(value, start, end);
  const block = value.slice(blockStart, blockEnd);
  const lines = block.split('\n');
  const nextLines = direction > 0
    ? lines.map((line) => INDENT + line)
    : lines.map((line) => line.replace(/^(?: {1,4}|\t)/, ''));
  const replacement = nextLines.join('\n');
  if (replacement === block) return;
  replaceEditorRange(blockStart, blockEnd, replacement, {
    selectionStart: blockStart,
    selectionEnd: blockStart + replacement.length,
  });
}

function onCodeKeydown(e) {
  if (app.mode === 'debugging' || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    indentSelection(e.shiftKey ? -1 : 1);
    return;
  }
  if (e.key === 'Enter') {
    const start = els.codeInput.selectionStart;
    const end = els.codeInput.selectionEnd;
    const value = els.codeInput.value;
    const before = value.slice(0, start);
    const lineStart = before.lastIndexOf('\n') + 1;
    const line = before.slice(lineStart);
    const indent = (line.match(/^[ \t]*/) || [''])[0];
    const trimmed = line.replace(/\s+$/, '');
    const opens = /[{:[(]$/.test(trimmed);
    const after = value.slice(end);
    const nextChar = after.charAt(0);
    if (!indent && !opens) return;

    const lineBreak = after.indexOf('\n');
    const afterLine = lineBreak === -1 ? after : after.slice(0, lineBreak);
    const atLineEnd = /^[ \t]*$/.test(afterLine);
    const pairs = { '{': '}', '[': ']', '(': ')' };
    const close = pairs[trimmed.slice(-1)];
    const pair = start === end && atLineEnd && close && nextChar === close;

    e.preventDefault();
    const extra = opens && atLineEnd ? INDENT : '';
    const insert = pair
      ? `\n${indent}${extra}\n${indent}`
      : `\n${indent}${extra}`;
    const caret = start + 1 + indent.length + extra.length;
    replaceEditorRange(start, end, insert, { caret });
  }
}

function toggleBreakpoint(line) {
  if (app.mode === 'debugging' || app.busy) return;
  if (!Number.isInteger(line) || line < 1) return;
  const set = currentBpSet();
  if (set.has(line)) set.delete(line);
  else set.add(line);
  app.bpByLang[app.language] = Array.from(set).sort((a, b) => a - b);
  renderGutter();
  updateBpCount();
  save();
}

function updateBpCount() {
  const n = currentBpSet().size;
  els.bpCount.textContent = `${n} breakpoint${n === 1 ? '' : 's'}`;
  els.bpCount.classList.toggle('bp-active', n > 0);
}

/* --------------------------------------------------------------------------
   methods
   -------------------------------------------------------------------------- */
let scanTimer = null;

function scheduleMethodScan() {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(() => refreshMethods({ quiet: true }), 500);
}

async function refreshMethods({ quiet = false } = {}) {
  const token = ++app.scanToken;
  try {
    const res = await api('POST', '/api/methods', {
      language: app.language,
      code: els.codeInput.value,
    }, 12000);
    if (token !== app.scanToken) return;
    applyMethods(res.methods || []);
  } catch (e) {
    if (!quiet) showToast(`Could not scan methods: ${e.message}`, 'error');
  }
}

function applyMethods(methods) {
  app.methods = methods;
  const names = methods.map((m) => m.name);
  const remembered = app.methodByLang[app.language];
  app.method = names.includes(remembered) ? remembered : (names[0] || '');
  if (app.method) app.methodByLang[app.language] = app.method;
  populateMethodSelect();
  updateArgsHint();
  updateControls();
}

function populateMethodSelect() {
  els.methodSelect.innerHTML = '';
  if (!app.methods.length) {
    const opt = el('option', null, 'No entry point');
    opt.disabled = true;
    opt.selected = true;
    els.methodSelect.appendChild(opt);
    return;
  }
  for (const m of app.methods) {
    const signature = `${m.name}(${(m.params || []).map((p) => p.name).join(', ')})`;
    const opt = el('option', null, signature);
    opt.value = m.name;
    els.methodSelect.appendChild(opt);
  }
  if (app.methods.some((m) => m.name === app.method)) els.methodSelect.value = app.method;
  else {
    app.method = app.methods[0].name;
    els.methodSelect.value = app.method;
  }
}

function updateArgsHint() {
  const selected = app.methods.find((m) => m.name === app.method);
  const names = (selected?.params || []).map((p) => p.name).filter(Boolean);
  if (names.length) {
    els.argsHint.textContent = names.join(', ');
    els.testcaseInput.placeholder = names.map((n) => `${n} = `).join(', ');
  } else if (app.methods.length) {
    els.argsHint.textContent = 'none';
    els.testcaseInput.placeholder = 'No arguments needed';
  } else {
    els.argsHint.textContent = '';
    els.testcaseInput.placeholder = 'Arguments, e.g. nums = [2,7,11,15], target = 9';
  }
}

/* --------------------------------------------------------------------------
   status / controls
   -------------------------------------------------------------------------- */
const STATUS_LABELS = {
  idle: 'Idle',
  paused: 'Paused',
  running: 'Running',
  finished: 'Finished',
  error: 'Error',
  stopped: 'Stopped',
};

function setStatus(kind, label) {
  app.status = kind;
  els.statusChip.className = `status-chip ${kind}`;
  els.statusChip.textContent = label || STATUS_LABELS[kind] || kind;
}

function setSideHint(text) {
  els.sideHint.textContent = text;
}

function syncTestcaseLock() {
  const locked = app.busy || app.mode === 'debugging';
  for (const chip of els.testcaseList.children) {
    chip.tabIndex = locked ? -1 : 0;
    chip.classList.toggle('locked', locked);
    const del = chip.querySelector('.case-del');
    if (del) del.disabled = locked || app.testcases.length === 1;
  }
}

function updateControls() {
  const busy = app.busy;
  const locked = app.mode === 'debugging';
  const total = app.trace.length;
  const canHistoryNext = app.traceIndex < total - 1;
  const canLiveNext = !!app.sessionId && app.status === 'paused' && !app.historyMode && !app.stopped;

  els.runBtn.disabled = busy;
  els.prevBtn.disabled = busy || app.traceIndex <= 0;
  els.nextBtn.disabled = busy || (!canHistoryNext && !canLiveNext);
  els.stopBtn.disabled = busy || !app.sessionId;
  els.editCodeBtn.disabled = busy;

  els.languageSelect.disabled = busy || locked;
  els.methodSelect.disabled = busy || locked || !app.methods.length;
  els.testcaseInput.disabled = busy || locked;
  els.expectedValue.disabled = busy || locked;
  els.addTestcaseBtn.disabled = busy || locked;
  if (els.codeInput) els.codeInput.readOnly = locked;

  syncTestcaseLock();
  document.body.classList.toggle('busy', busy);
  document.body.classList.toggle('debugging', locked);
  updateTraceUI();
}

function setMode(mode) {
  app.mode = mode === 'debugging' ? 'debugging' : 'editing';
  const locked = app.mode === 'debugging';
  els.readonlyBadge.hidden = !locked;
  els.editCodeBtn.hidden = !locked;
  if (els.modeBadge) {
    els.modeBadge.textContent = locked ? 'Debugging' : 'Editing';
    els.modeBadge.className = `mode-badge ${locked ? 'debugging' : 'editing'}`;
  }
  els.editorModeHint.textContent = locked
    ? 'Code is read-only. Choose Edit Code to make changes.'
    : 'Write or paste your solution.';
  renderTestcases();
  updateControls();
}

function setRunning(label) {
  setStatus('running', label || 'Running');
  setSideHint(label || 'Running…');
  updateControls();
}

function positionText(s) {
  if (!s) return '—';
  if (s.status === 'paused' && s.line) {
    const bits = [`line ${s.line}`];
    if (s.elapsedMs != null) bits.push(fmtMs(s.elapsedMs));
    return bits.join(' · ');
  }
  if (s.status === 'finished') return s.elapsedMs != null ? `done in ${fmtMs(s.elapsedMs)}` : 'done';
  if (s.status === 'error') {
    const line = stateLine(s);
    return line ? `line ${line}` : 'error';
  }
  return '—';
}

/* --------------------------------------------------------------------------
   board summary
   -------------------------------------------------------------------------- */
function setBoardBanner(tone, title, detail) {
  els.snapshotBanner.className = `snapshot-banner ${tone || 'idle'}`;
  els.snapshotTitle.textContent = title;
  els.snapshotDetail.textContent = detail;
}

function renderBoardStatus(state, { history = false } = {}) {
  if (history) {
    els.boardTitle.textContent = 'Reviewing history';
    setBoardBanner(
      'history',
      `Recorded snapshot ${app.traceIndex + 1} of ${app.trace.length}`,
      app.stopped
        ? 'The live session is closed. Previous and Next review recorded snapshots; Edit Code clears them.'
        : 'This is a recorded state. Next moves forward through history; at the latest snapshot, Next steps the live program.',
    );
    return;
  }

  if (app.stopped) {
    els.boardTitle.textContent = 'Session stopped';
    setBoardBanner(
      'stopped',
      app.trace.length ? 'Reviewing the last captured state' : 'No captured state',
      app.trace.length
        ? 'The live session is closed. Use Previous and Next to review recorded snapshots, or choose Edit Code.'
        : 'The debug session ended. Choose Edit Code to make changes, then Run again.',
    );
    return;
  }

  if (!state) {
    els.boardTitle.textContent = 'Ready to run';
    setBoardBanner('idle', 'No active session', 'Run your solution to capture real execution snapshots.');
    return;
  }

  if (state.status === 'finished') {
    const compare = compareRunOutput(state.result, runExpected());
    const hasVars = (state.scopes || []).some((scope) => scope.variables?.length);
    const resultNote = hasVars ? 'The returned value and final variables are shown below.' : 'The returned value is shown below.';
    if (compare?.ok === true) {
      els.boardTitle.textContent = 'Accepted';
      setBoardBanner('finished', 'Output matches the expected value', resultNote);
    } else if (compare?.ok === false) {
      els.boardTitle.textContent = 'Wrong Answer';
      setBoardBanner('wrong', 'Your output differs from the expected value', 'Review the expected and actual values below, then edit and run again.');
    } else {
      els.boardTitle.textContent = 'Execution finished';
      setBoardBanner('finished', 'Run complete', hasVars ? 'The result and final variables are shown below.' : 'The result is shown below.');
    }
    return;
  }

  if (state.status === 'error') {
    els.boardTitle.textContent = 'Execution stopped';
    setBoardBanner(
      'error',
      state.error?.message ? 'The program raised an error' : 'The program stopped with an error',
      'See the execution report below for the original message and any available source location.',
    );
    return;
  }

  if (state.status === 'paused') {
    const reason = state.reason === 'entry' ? 'Paused at method entry'
      : state.reason === 'exception' ? 'Paused on an exception'
        : state.reason === 'breakpoint' ? 'Paused on a breakpoint'
          : 'Execution paused';
    els.boardTitle.textContent = reason;
    const where = state.line ? ` line ${state.line}` : '';
    setBoardBanner(
      'paused',
      state.reason === 'entry' ? 'Ready at the first executable line' : `Paused at${where}`,
      'The highlighted editor line and this board describe the same execution snapshot.',
    );
    return;
  }

  els.boardTitle.textContent = 'Execution';
  setBoardBanner('idle', 'Waiting for a snapshot', 'The debugger has not produced a displayable state yet.');
}

/* --------------------------------------------------------------------------
   session lifecycle
   -------------------------------------------------------------------------- */
async function disposeSessionInternal() {
  const id = app.sessionId;
  app.sessionId = null;
  if (id) {
    try { await api('DELETE', `/api/sessions/${id}`, undefined, 10000); } catch { /* ignore */ }
  }
}

function endSession() {
  const id = app.sessionId;
  app.sessionId = null;
  if (id) api('DELETE', `/api/sessions/${id}`, undefined, 10000).catch(() => {});
  updateControls();
}

/** Drop the live session and recorded history when the input it ran on changes. */
function invalidateRun(hint = 'Input changed. Run to start a fresh session.') {
  if (app.busy) return;
  app.runToken += 1;
  app.lastRun = null;
  if (app.sessionId) endSession();
  app.stopped = false;
  if (!app.trace.length && app.status === 'idle' && app.mode === 'editing') {
    setSideHint(hint);
    return;
  }
  resetTrace();
  resetInspection();
  setStatus('idle', 'Idle');
  setSideHint(hint);
  updateControls();
}

async function startSession() {
  if (app.busy) return;
  const meta = langMeta(app.language);
  if (!meta || !meta.adapter) {
    showToast('This language does not have a debugger engine yet.', 'error');
    return;
  }
  if (!meta.runtime?.available) {
    showToast(`${meta.label} runtime was not found on PATH.`, 'error');
    return;
  }

  updateActiveTestcaseFromEditor();
  app.busy = true;
  app.stopped = false;
  const runToken = ++app.runToken;
  resetInspection();
  resetTrace();
  setMode('debugging');
  setRunning('Starting debugger…');
  els.boardTitle.textContent = 'Starting session';
  setBoardBanner('paused', 'Preparing the debugger', 'Creating a fresh session from the selected test case.');
  updateControls();

  const code = els.codeInput.value;
  const activeTestcase = getActiveTestcase();
  const input = activeTestcase?.input ?? els.testcaseInput.value;
  const breakpoints = Array.from(currentBpSet()).sort((a, b) => a - b);
  const method = app.method || undefined;
  app.lastRun = {
    language: app.language,
    method: method || '',
    input,
    expected: app.expected || '',
    testcaseName: activeTestcase?.name || '',
    code,
  };

  try {
    await serial(async () => {
      await disposeSessionInternal();
      const res = await api('POST', '/api/sessions', {
        language: app.language,
        code,
        input,
        breakpoints,
        method,
      }, 70000);
      if (runToken !== app.runToken) return;
      app.sessionId = res.sessionId;
      if (res.method) {
        app.method = res.method;
        app.methodByLang[app.language] = res.method;
      }
      if (Array.isArray(res.methods) && res.methods.length) applyMethods(res.methods);
      app.params = res.params || [];
      pushTrace(res.state);
      applyState(res.state, { focus: false });
    });
  } catch (e) {
    if (runToken !== app.runToken) return;
    app.sessionId = null;
    app.stopped = false;
    app.status = 'error';
    setMode('editing');
    setSideHint(e.message);
    els.boardTitle.textContent = 'Could not start';
    setBoardBanner('error', 'The debug session did not start', e.message);
    renderFailure(e, { during: 'start' });
    showToast(e.message, 'error', 9000);
  } finally {
    app.busy = false;
    updateControls();
    save();
  }
}

async function doAction(kind, params = {}, label = 'Running…') {
  if (!app.sessionId || app.busy) return;
  app.busy = true;
  const runToken = app.runToken;
  const sessionId = app.sessionId;
  setRunning(label);
  updateControls();
  const timeout = kind === 'resume' ? 60000 : 30000;
  try {
    const res = await serial(() => api('POST', `/api/sessions/${sessionId}/action`, {
      action: kind,
      ...params,
    }, timeout));
    if (runToken !== app.runToken || app.sessionId !== sessionId) return;
    if (res.state) {
      pushTrace(res.state);
      applyState(res.state, { focus: false });
      if (res.state.status === 'finished' || res.state.status === 'error') endSession();
    }
  } catch (e) {
    if (runToken !== app.runToken || (app.sessionId && app.sessionId !== sessionId)) return;
    app.status = 'error';
    setSideHint(e.message);
    showToast(e.message, 'error', 9000);
    renderFailure(e, { during: 'action' });
  } finally {
    app.busy = false;
    updateControls();
    save();
  }
}

async function stopSession() {
  if (app.busy || !app.sessionId) return;
  app.busy = true;
  updateControls();
  setRunning('Stopping…');
  try {
    await serial(disposeSessionInternal);
    app.stopped = true;
    setStatus('stopped', 'Stopped');
    els.runMeta.textContent = 'Session stopped';
    renderBoardStatus(app.viewState, { history: app.historyMode });
    setSideHint('Session stopped. Use Previous and Next to review, or choose Edit Code.');
  } finally {
    app.busy = false;
    updateControls();
    save();
  }
}

async function editCode() {
  if (app.busy) return;
  app.busy = true;
  updateControls();
  setSideHint('Ending the debug session…');
  try {
    await serial(disposeSessionInternal);
    app.stopped = false;
    app.runToken += 1;
    app.lastRun = null;
    resetTrace();
    resetInspection();
    setMode('editing');
    setStatus('idle', 'Idle');
    setSideHint('Debug session ended. Previous execution history was cleared — edit your code, then Run again.');
    showToast('Debug session ended. You can edit your code now.', 'info', 4200);
  } finally {
    app.busy = false;
    updateControls();
    save();
  }
}

/* --------------------------------------------------------------------------
   state application
   -------------------------------------------------------------------------- */
function runExpected() {
  return app.lastRun?.expected ?? app.expected ?? '';
}

function resultValueOf(result) {
  if (!result || typeof result !== 'object') return undefined;
  if ('lc' in result && result.lc !== undefined) return result.lc;
  if (result.value && typeof result.value === 'object' && 'value' in result.value) return result.value.value;
  return result.value;
}

function normalizeCompareText(value) {
  return String(value).replace(/\s+/g, '');
}

/**
 * Compare a finished run with the expected value captured when it started.
 * This is a text comparison after whitespace normalization; it does not
 * re-order arrays or otherwise reinterpret the user's output.
 */
function compareRunOutput(result, expected) {
  if (!result || typeof result !== 'object') return null;
  const expectedText = String(expected ?? '').trim();
  const actualText = fmtValue(resultValueOf(result));
  if (!expectedText) return { ok: null, expected: '', actual: actualText };
  return {
    ok: normalizeCompareText(actualText) === normalizeCompareText(expectedText),
    expected: expectedText,
    actual: actualText,
  };
}

const EXCEPTION_HINTS = [
  [/ZeroDivisionError|ArithmeticException[^\n]*(?:divide by zero|\/ by zero)|division by zero/i,
    'The code divided by zero. Check the divisor before performing the division.'],
  [/IndexError|ArrayIndexOutOfBoundsException|IndexOutOfBoundsException|RangeError[^\n]*index/i,
    'An index was outside the valid range of the collection or array.'],
  [/KeyError|NoSuchElementException/i,
    'A key or element was requested but does not exist in the collection.'],
  [/TypeError|ClassCastException|NumberFormatException/i,
    'A value of an unexpected type reached this operation. Check the value and the expected type.'],
  [/NameError|ReferenceError/i,
    'A name was used before it was defined, or it is outside the current scope.'],
  [/AttributeError|NullPointerException/i,
    'The code accessed a member of a value that was null or did not provide that member.'],
  [/ValueError|IllegalArgumentException/i,
    'A value was not valid for this operation. Check the value and the operation\u2019s requirements.'],
  [/RecursionError|StackOverflowError/i,
    'Recursion went deeper than the runtime allows. Check the base case and recursion depth.'],
  [/ImportError|ModuleNotFoundError|FileNotFoundError|IOException/i,
    'A required module, file, or resource could not be loaded.'],
];

function explainException(error, fallback) {
  const haystack = `${error?.type || ''} ${error?.message || ''}`;
  for (const [pattern, text] of EXCEPTION_HINTS) {
    if (pattern.test(haystack)) return text;
  }
  return fallback;
}

function errorCategory(error) {
  const phase = String(error?.phase || '').toLowerCase();
  const message = String(error?.message || '');
  if (phase === 'compile') return 'compile';
  if (/SyntaxError|IndentationError|TabError/.test(message)) return 'compile';
  if (/Compilation failed|compiler|javac|';' expected|'\)' expected|'\}' expected|cannot find symbol|illegal start|incompatible types|reached end of file|unclosed (?:string|comment)|class, interface, (?:enum, )?or record expected|identifier expected/i.test(message)) {
    return 'compile';
  }
  if (phase === 'start' || phase === 'resolve' || phase === 'construct' || phase === 'load') return 'startup';
  if (phase === 'debugger') return 'debugger';
  return 'runtime';
}

function statusPresentation(state, { history = false } = {}) {
  if (!state) return ['idle', 'Idle'];
  if (app.stopped) return ['stopped', 'Stopped'];
  if (history && app.historyMode) return ['paused', 'History'];
  if (state.status === 'finished') {
    const compare = compareRunOutput(state.result, runExpected());
    if (compare?.ok === true) return ['accepted', 'Accepted'];
    if (compare?.ok === false) return ['wrong', 'Wrong Answer'];
    return ['finished', 'Finished'];
  }
  if (state.status === 'error') {
    if (errorCategory(state.error) === 'compile') return ['compile', 'Compilation Error'];
    if (state.error?.phase === 'debugger') return ['error', 'Debugger Error'];
    if (state.error?.phase && state.error.phase !== 'runtime') return ['error', 'Could Not Start'];
    return ['error', 'Runtime Error'];
  }
  const reason = state.reason || 'paused';
  const label = reason === 'exception' ? 'Exception'
    : reason === 'breakpoint' ? 'Breakpoint'
      : reason === 'entry' ? 'At entry'
        : 'Paused';
  return ['paused', label];
}

function setStatusChip(kind, label) {
  els.statusChip.className = `status-chip ${kind}`;
  els.statusChip.textContent = label;
}

/**
 * JavaScript/TypeScript error snapshots can omit `line` even though the
 * filtered runtime traceback still names the user source location. Recover
 * that line so exception highlighting stays attached to the real source.
 */
function exceptionLineFromTraceback(traceback) {
  const text = String(traceback || '');
  const patterns = [
    /(?:^|[\\/ (])(?:solution|main)\.[A-Za-z0-9]+:(\d+)/i,
    /<solution>:(\d+)/i,
    /\bline\s+(\d+)\b/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const line = Number(match[1]);
      if (Number.isInteger(line) && line > 0) return line;
    }
  }
  return null;
}

function stateLine(state) {
  if (!state) return null;
  if (Number.isInteger(state.line) && state.line > 0) return state.line;
  return exceptionLineFromTraceback(state.error?.traceback);
}

function applyState(state, { focus = false, history = false } = {}) {
  if (!state) return;
  app.viewState = state;
  if (!history) {
    app.lastState = state;
    if (!app.stopped) app.status = state.status;
  }

  const [kind, label] = statusPresentation(state, { history });
  setStatusChip(kind, label);

  els.positionChip.textContent = positionText(state);
  setCurrentLine(stateLine(state), state.reason === 'exception' || state.status === 'error');

  renderScopes(state.scopes || []);
  renderStdout(state.stdout || '');
  renderResult(state, { history });
  renderError(state.error, state, { history });
  updateExpectedMatch(state);
  updateRunMeta(state);
  renderBoardStatus(state, { history });
  updateSideHintForState(state);
  updateControls();

  if (focus && state.status === 'paused') {
    // The board is always visible; current-line reveal happens above.
    revealLine(state.line || app.currentLine || 1);
  }
}

function updateSideHintForState(s) {
  if (app.stopped) {
    setSideHint('Session stopped. Use Previous and Next to review, or choose Edit Code.');
    return;
  }
  if (s.status === 'paused') {
    const reason = s.reason === 'entry' ? 'at method entry'
      : s.reason === 'breakpoint' ? 'on a breakpoint'
        : s.reason === 'exception' ? 'on an exception'
          : 'after stepping';
    setSideHint(`Paused ${reason}${s.line ? ` at line ${s.line}` : ''}.`);
  } else if (s.status === 'finished') {
    const compare = compareRunOutput(s.result, runExpected());
    if (compare?.ok === true) setSideHint('Accepted: your output matches the expected value.');
    else if (compare?.ok === false) setSideHint('Wrong Answer: your output differs from the expected value.');
    else setSideHint(`Finished${s.elapsedMs != null ? ` in ${fmtMs(s.elapsedMs)}` : ''}.`);
  } else if (s.status === 'error') {
    setSideHint(s.error?.message ? `Error: ${s.error.message}` : 'The program stopped with an error.');
  }
}

function updateRunMeta(s) {
  if (app.stopped) {
    els.runMeta.textContent = 'Session stopped';
  } else if (s.status === 'finished') {
    const compare = compareRunOutput(s.result, runExpected());
    const outcome = compare?.ok === true ? 'accepted' : compare?.ok === false ? 'wrong answer' : 'finished';
    els.runMeta.textContent = `${outcome}${s.elapsedMs != null ? ` · ${fmtMs(s.elapsedMs)}` : ''}${s.exitCode != null ? ` · exit ${s.exitCode}` : ''}`;
  } else if (s.status === 'error') {
    els.runMeta.textContent = `Stopped${s.elapsedMs != null ? ` · ${fmtMs(s.elapsedMs)}` : ''}`;
  } else if (s.status === 'paused') {
    els.runMeta.textContent = `Running${s.elapsedMs != null ? ` · ${fmtMs(s.elapsedMs)}` : ''}`;
  }
}

function setResultEmpty(message, meta = '') {
  els.resultSection.dataset.tone = 'idle';
  els.resultValue.hidden = false;
  els.resultValue.textContent = message;
  els.resultValue.className = 'result-value empty';
  els.resultMeta.textContent = meta;
  els.resultBadge.hidden = true;
  els.resultBadge.textContent = '';
  els.resultCompare.hidden = true;
}

function setResultBadge(label, tone) {
  els.resultBadge.hidden = !label;
  els.resultBadge.textContent = label || '';
  if (!label) return;
  els.resultBadge.className = `result-badge ${tone || ''}`.trim();
}

function revealBoardSection(node) {
  if (!node || node.hidden || !els.boardBody) return;
  requestAnimationFrame(() => {
    if (!node.isConnected || node.hidden) return;
    const bodyRect = els.boardBody.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    if (rect.top >= bodyRect.top + 8 && rect.bottom <= bodyRect.bottom - 8) return;
    const target = els.boardBody.scrollTop + rect.top - bodyRect.top - 1;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    els.boardBody.scrollTo({ top: Math.max(0, target), behavior: reduced ? 'auto' : 'smooth' });
  });
}

function errorMetaText(line, phase) {
  const bits = [];
  if (Number.isInteger(line) && line > 0) bits.push(`line ${line}`);
  const phaseLabel = {
    compile: 'compile phase',
    runtime: 'runtime phase',
    load: 'load phase',
    construct: 'setup phase',
    resolve: 'setup phase',
    start: 'startup',
    debugger: 'debugger',
  }[String(phase || '').toLowerCase()];
  if (phaseLabel) bits.push(phaseLabel);
  return bits.join(' · ');
}

function renderErrorPanel(info) {
  if (!info) {
    els.errorBlock.hidden = true;
    els.errorBlock.dataset.tone = '';
    els.errorBadge.hidden = true;
    els.errorBadge.textContent = '';
    els.errorExplain.textContent = '';
    els.errorContext.hidden = true;
    els.errorContext.textContent = '';
    els.errorHint.hidden = true;
    els.errorHint.textContent = '';
    els.errorMessage.textContent = '';
    els.errorMeta.textContent = '';
    els.errorDetails.hidden = true;
    els.errorDetails.open = false;
    els.errorTrace.textContent = '';
    return;
  }

  els.errorBlock.hidden = false;
  els.errorBlock.dataset.tone = info.tone || 'error';
  els.errorBadge.hidden = false;
  els.errorBadge.className = `result-badge ${info.tone || 'error'}`;
  els.errorBadge.textContent = info.label || 'Error';
  els.errorExplain.textContent = info.explain || '';
  els.errorExplain.hidden = !info.explain;
  els.errorMeta.textContent = info.meta || '';

  els.errorContext.hidden = !info.context;
  els.errorContext.textContent = info.context || '';

  els.errorHint.hidden = !info.hint;
  els.errorHint.textContent = info.hint || '';

  els.errorMessage.textContent = info.message || 'No message was provided by the runtime.';

  const detail = String(info.details || '').trim();
  const message = String(info.message || '').trim();
  if (detail && detail !== message) {
    els.errorDetails.hidden = false;
    els.errorDetails.open = false;
    els.errorDetailsSummary.textContent = info.detailsLabel || 'Technical details';
    els.errorTrace.textContent = detail;
  } else {
    els.errorDetails.hidden = true;
    els.errorDetails.open = false;
    els.errorDetailsSummary.textContent = info.detailsLabel || 'Technical details';
    els.errorTrace.textContent = '';
  }

  if (!app.historyMode) revealBoardSection(els.errorBlock);
}

function currentTestcaseContext() {
  const run = app.lastRun;
  const tc = getActiveTestcase();
  const name = run?.testcaseName || tc?.name;
  const input = run?.input ?? tc?.input ?? els.testcaseInput.value;
  return { name, input };
}

function renderFailure(error, { during = 'start' } = {}) {
  const message = error?.message || 'The operation could not be completed.';
  const isTimeout = error?.name === 'TimeoutError' || /did not respond in time|timed out/i.test(message);

  if (error?.status === 400 || /^Testcase:|Missing testcase|Design-problem testcases/i.test(message)) {
    const { name, input } = currentTestcaseContext();
    setStatusChip('invalid', 'Invalid Input');
    setResultEmpty('No program was started.', 'Invalid test case');
    renderErrorPanel({
      label: 'Invalid Input',
      tone: 'warning',
      explain: 'TRACE could not use the current test case, so no program was started. The original parser message is preserved below.',
      context: [name ? `Test case: ${name}` : '', input ? `Input: ${input}` : ''].filter(Boolean).join('\n'),
      hint: 'Check the argument list: names, brackets, and commas. For example: nums = [2,7,11,15], target = 9.',
      message,
      meta: 'no session started',
    });
    setSideHint('Invalid test case. Fix the arguments and run again.');
    return;
  }

  if (/^SyntaxError|IndentationError|TabError|Compilation failed|compiler|javac|';' expected|cannot find symbol|illegal start|incompatible types/i.test(message)) {
    setStatusChip('compile', 'Compilation Error');
    setResultEmpty('No return value. The code did not compile.', 'Compilation failed');
    renderErrorPanel({
      label: 'Compilation Error',
      tone: 'error',
      explain: 'Your code was rejected before it could run. The compiler message below is preserved exactly.',
      hint: /line\s+\d+/i.test(message) ? '' : 'This engine did not include a source line in its compile response.',
      message,
      meta: 'no session started',
      detailsLabel: 'Compiler output',
    });
    setSideHint('Compilation failed. Fix the reported error and run again.');
    return;
  }

  if (during === 'start' && isTimeout) {
    setStatusChip('error', 'Could Not Start');
    setResultEmpty('No return value. The session did not start.', 'Startup did not complete');
    renderErrorPanel({
      label: 'Could Not Start',
      tone: 'error',
      explain: 'The debugger did not reach the selected method within the startup window. The file may contain a syntax error, or the entry point may not execute. TRACE cannot distinguish those causes from the message this engine returned.',
      hint: 'Fix any syntax errors, then confirm the selected entry method has a block body and is reachable.',
      message,
      meta: 'startup incomplete',
      detailsLabel: 'Startup details',
    });
    setSideHint('The debug session did not start. Check the file and entry method.');
    return;
  }

  if (during === 'action' && isTimeout) {
    setStatusChip('timeout', 'Time Limit Exceeded');
    setResultEmpty('No return value was captured.', 'Execution timed out');
    els.boardTitle.textContent = 'Execution timed out';
    setBoardBanner('timeout', 'Time Limit Exceeded', 'The last recorded snapshot remains below. Stop the session or review it, then edit and run again.');
    els.runMeta.textContent = 'Execution timed out';
    const lastLine = app.viewState ? stateLine(app.viewState) : null;
    els.positionChip.textContent = lastLine ? `line ${lastLine}` : 'timeout';
    renderErrorPanel({
      label: 'Time Limit Exceeded',
      tone: 'timeout',
      explain: 'The program did not respond within the debugger\u2019s execution deadline. It may be stuck in an infinite loop, a very long computation, or a blocking operation.',
      hint: 'Check loop conditions and recursive calls. Stop the session when you are ready to review or edit.',
      message,
      meta: 'execution deadline',
      detailsLabel: 'Timeout details',
    });
    setSideHint('Execution timed out. Check loops and blocking calls.');
    return;
  }

  const label = during === 'start' ? 'Could Not Start' : 'Debugger Error';
  setStatusChip('error', label);
  setResultEmpty('No return value was captured.', during === 'start' ? 'Session did not start' : 'Execution interrupted');
  if (during === 'action') {
    els.boardTitle.textContent = 'Debugger error';
    setBoardBanner('error', 'The debugger reported an error', 'The last recorded snapshot, if any, remains below for review.');
    els.runMeta.textContent = 'Action failed';
  }
  renderErrorPanel({
    label,
    tone: 'error',
    explain: during === 'start'
      ? 'The local debugger could not start this session. The original message is preserved below.'
      : 'The debugger reported a failure while handling this action. The previous snapshot, if any, remains available for review.',
    message,
    meta: during === 'start' ? 'no session started' : 'action failed',
    detailsLabel: 'Technical details',
  });
  setSideHint(during === 'start' ? 'The debug session did not start.' : 'The debugger reported an error.');
}

/* --------------------------------------------------------------------------
   variables
   -------------------------------------------------------------------------- */
function renderScopes(scopes) {
  els.scopes.innerHTML = '';
  const total = scopes.reduce((n, s) => n + (s.variables?.length || 0), 0);
  els.variablesEmpty.hidden = total > 0;
  const scopeCount = scopes.filter((s) => s.variables?.length).length;
  els.scopeSummary.textContent = total
    ? `${total} value${total === 1 ? '' : 's'} · ${scopeCount} scope${scopeCount === 1 ? '' : 's'}`
    : 'No values recorded';
  if (!total) return;

  for (const scope of scopes) {
    if (!scope.variables || !scope.variables.length) continue;
    const box = el('div', 'scope');
    const head = el('div', 'scope-head');
    head.appendChild(el('span', null, scope.name || 'Scope'));
    head.appendChild(el('span', 'scope-count', `${scope.variables.length}`));
    box.appendChild(head);
    const body = el('div', 'scope-body');
    for (const v of scope.variables) body.appendChild(makeVarNode(v, 0));
    box.appendChild(body);
    els.scopes.appendChild(box);
  }
}

function makeVarNode(v, depth) {
  const wrap = el('div', 'var-node');
  const hasChildren = !!(v.expandable || v.ref || (v.children && v.children.length));
  const row = el('div', 'var-row' + (hasChildren ? ' expandable' : ''));
  if (depth) row.style.paddingLeft = `${5 + depth * 13}px`;

  row.appendChild(el('span', 'chev', hasChildren ? '▶' : ''));
  row.appendChild(el('span', 'var-name', v.name ?? ''));
  const valueNode = el('span', `var-value kind-${v.kind || 'object'}`, v.value ?? '');
  valueNode.title = `${v.name ?? ''} = ${v.value ?? ''}`;
  row.appendChild(valueNode);

  wrap.appendChild(row);
  if (!hasChildren) return wrap;

  let host = null;
  let loaded = false;
  let open = false;
  let loading = false;

  row.addEventListener('click', async () => {
    if (loading) return;
    open = !open;
    row.classList.toggle('open', open);
    if (!host) {
      host = el('div', 'var-children');
      wrap.appendChild(host);
    }
    host.hidden = !open;
    if (!open || loaded) return;

    let children = Array.isArray(v.children) ? v.children : null;
    if ((!children || !children.length) && v.ref) {
      if (!app.sessionId || app.historyMode || app.stopped) {
        host.innerHTML = '';
        host.appendChild(el('div', 'var-loading', '(not recorded in this snapshot)'));
        loaded = true;
        return;
      }
      loading = true;
      host.innerHTML = '';
      host.appendChild(el('div', 'var-loading', 'Loading…'));
      try {
        const res = await serial(() => api('POST', `/api/sessions/${app.sessionId}/action`, {
          action: 'expand',
          ref: v.ref,
        }, 15000));
        children = res.children || [];
        loaded = true;
      } catch (e) {
        host.innerHTML = '';
        host.appendChild(el('div', 'var-error', e.message));
        loading = false;
        open = false;
        row.classList.remove('open');
        return;
      }
      loading = false;
    } else {
      loaded = true;
    }

    host.innerHTML = '';
    if (!children || !children.length) {
      host.appendChild(el('div', 'var-loading', '(empty)'));
      return;
    }
    for (const child of children) host.appendChild(makeVarNode(child, depth + 1));
  });

  return wrap;
}

/* --------------------------------------------------------------------------
   output
   -------------------------------------------------------------------------- */
function renderStdout(text) {
  const has = !!(text && text.trim());
  els.stdout.textContent = has ? text : 'No output yet.';
  els.stdout.classList.toggle('placeholder', !has);
}

function renderResult(state, { history = false } = {}) {
  const result = state?.result;
  const snapshotNote = history && app.historyMode ? 'recorded snapshot' : '';

  if (!result || typeof result !== 'object') {
    let message = 'Shown when execution finishes.';
    if (history && app.historyMode) message = 'No return value in this snapshot.';
    else if (state?.status === 'error') message = 'No return value. Execution stopped with an error.';
    else if (state?.status === 'paused') message = 'No return value yet in this snapshot.';
    setResultEmpty(message, snapshotNote);
    return;
  }

  const actual = fmtValue(resultValueOf(result));
  const compare = state?.status === 'finished' ? compareRunOutput(result, runExpected()) : null;
  const metaPrefix = snapshotNote ? `${snapshotNote} · ` : '';

  if (compare?.ok === false) {
    const { name, input } = currentTestcaseContext();
    els.resultSection.dataset.tone = 'wrong';
    els.resultValue.hidden = true;
    els.resultMeta.textContent = `${metaPrefix}return value`;
    setResultBadge('Wrong Answer', 'wrong');
    els.resultCompare.hidden = false;
    els.expectedOutput.textContent = compare.expected;
    els.actualOutput.textContent = compare.actual;
    els.resultInputRow.hidden = !input;
    els.resultInput.textContent = input || '';
    els.compareNote.textContent = `Compared as text after removing whitespace${name ? ` · ${name}` : ''}.`;
    if (!history) revealBoardSection(els.resultSection);
    return;
  }

  els.resultValue.hidden = false;
  els.resultValue.textContent = actual;
  els.resultValue.className = 'result-value';
  els.resultCompare.hidden = true;
  els.resultMeta.textContent = `${metaPrefix}return value`;

  if (compare?.ok === true) {
    els.resultSection.dataset.tone = 'accepted';
    setResultBadge('Accepted', 'accepted');
  } else if (state?.status === 'finished') {
    els.resultSection.dataset.tone = 'finished';
    setResultBadge('Finished', 'finished');
  } else {
    els.resultSection.dataset.tone = 'idle';
    setResultBadge('', '');
  }

  if (!history && state?.status === 'finished') revealBoardSection(els.resultSection);
}

function renderError(error, state, { history = false } = {}) {
  if (!error) {
    renderErrorPanel(null);
    return;
  }

  const category = errorCategory(error);
  const line = state ? stateLine(state) : null;
  const metaBits = [];
  if (history && app.historyMode) metaBits.push('recorded snapshot');
  const location = errorMetaText(line, error.phase);
  if (location) metaBits.push(location);

  let info;
  if (category === 'compile') {
    info = {
      label: 'Compilation Error',
      tone: 'error',
      explain: 'Your code was rejected before it could run. The compiler message below is preserved exactly.',
      hint: line ? '' : 'The engine response did not include a source line for this compilation error.',
      message: error.message || 'Compilation failed.',
      details: error.traceback,
      detailsLabel: 'Compiler output',
    };
  } else if (category === 'startup') {
    info = {
      label: error.phase === 'load' ? 'Load Error' : 'Could Not Start',
      tone: 'error',
      explain: error.phase === 'load'
        ? 'The code raised an exception while loading, before the selected method could run.'
        : 'The selected method could not be prepared, so the session did not start. The original message is preserved below.',
      message: error.message || 'The session could not start.',
      details: error.traceback,
      detailsLabel: 'Technical details',
    };
  } else if (category === 'debugger') {
    info = {
      label: 'Debugger Error',
      tone: 'error',
      explain: 'The debugger itself reported a failure. This is not a verdict on your algorithm.',
      message: error.message || 'The debugger reported an error.',
      details: error.traceback,
      detailsLabel: 'Debugger details',
    };
  } else {
    const pausedOnException = state?.status === 'paused' && state?.reason === 'exception';
    info = {
      label: pausedOnException ? 'Exception' : 'Runtime Error',
      tone: pausedOnException ? 'warning' : 'error',
      explain: pausedOnException
        ? 'The program is paused on an exception. Continue stepping to see whether your code handles it.'
        : explainException(error, 'The program raised an exception at runtime. Review the original message and the highlighted line when available.'),
      message: error.message || 'Runtime error.',
      details: error.traceback,
      detailsLabel: 'Stack trace',
    };
  }

  info.meta = metaBits.join(' · ');
  renderErrorPanel(info);
}

function updateExpectedMatch(state) {
  if (!runExpected() || !state || state.status !== 'finished' || !state.result || typeof state.result !== 'object') {
    els.expectedMatch.hidden = true;
    return;
  }
  const compare = compareRunOutput(state.result, runExpected());
  if (!compare || compare.ok === null) {
    els.expectedMatch.hidden = true;
    return;
  }
  els.expectedMatch.hidden = false;
  els.expectedMatch.className = `match-badge ${compare.ok ? 'ok' : 'bad'}`;
  els.expectedMatch.textContent = compare.ok ? 'matches' : 'differs';
}

function resetInspection() {
  renderScopes([]);
  renderStdout('');
  renderResult(null);
  renderError(null);
  els.expectedMatch.hidden = true;
  els.runMeta.textContent = 'Not started';
  els.positionChip.textContent = '—';
  setCurrentLine(null);
  app.lastState = null;
  app.viewState = null;
  renderBoardStatus(null);
  updateTraceUI();
}

/* --------------------------------------------------------------------------
   language / file / engine
   -------------------------------------------------------------------------- */
function buildLanguageOptions() {
  els.languageSelect.innerHTML = '';
  const ready = document.createElement('optgroup');
  ready.label = 'Ready to debug';
  const off = document.createElement('optgroup');
  off.label = 'Not available';

  for (const lang of app.boot.languages) {
    const supported = !!lang.adapter && !!lang.runtime?.available;
    const opt = el('option');
    opt.value = lang.id;
    if (supported) {
      opt.textContent = lang.label + (lang.runtime?.version ? ` · ${lang.runtime.version}` : '');
      ready.appendChild(opt);
    } else {
      opt.textContent = lang.label + (lang.adapter ? ' — runtime missing' : ' — engine not available');
      opt.disabled = true;
      off.appendChild(opt);
    }
  }
  els.languageSelect.appendChild(ready);
  if (off.childElementCount) els.languageSelect.appendChild(off);
}

function updateFileName() {
  const meta = langMeta(app.language);
  els.fileName.textContent = `solution${meta?.ext || '.txt'}`;
}

function updateEngineInfo() {
  const meta = langMeta(app.language);
  if (!meta) { els.engineInfo.textContent = ''; return; }
  const runtime = meta.runtime?.available ? (meta.runtime.version || 'installed') : 'runtime missing';
  const engine = meta.adapter ? 'debug engine ready' : 'engine unavailable';
  els.engineInfo.textContent = `${meta.label} · ${runtime} · ${engine}`;
}

function loadLanguageCode(next) {
  const ex = currentExample();
  let code = app.codeByLang[next];
  if (code == null) {
    code = app.problem?.starterCode?.[next] || (ex?.code && ex.code[next]) || templateFor(next);
    app.codeByLang[next] = code;
  }
  if (app.autoCode[next] == null) {
    app.autoCode[next] = app.problem?.starterCode?.[next] || (ex?.code && ex.code[next]) || templateFor(next);
  }
  els.codeInput.value = code;
  els.dirtyDot.hidden = !isDirtyNow();
}

function changeLanguage(next) {
  if (app.busy || app.mode === 'debugging') return;
  if (!next || next === app.language) return;
  const meta = langMeta(next);
  if (!meta || !meta.adapter || !meta.runtime?.available) {
    els.languageSelect.value = app.language;
    showToast('That language does not have an available debugger engine.', 'error');
    return;
  }
  app.codeByLang[app.language] = els.codeInput.value;
  if (app.sessionId) endSession();
  app.runToken += 1;
  app.lastRun = null;

  app.language = next;
  els.languageSelect.value = next;
  app.method = app.methodByLang[next] || '';

  loadLanguageCode(next);
  updateFileName();
  updateEngineInfo();
  updateBpCount();
  resetInspection();
  resetTrace();
  setMode('editing');
  setStatus('idle', 'Idle');
  setSideHint(`Ready. Write ${meta.label} code, then press Run.`);
  scheduleEditorRender();
  refreshMethods({ quiet: true });
  updateExpected();
  save();
}

function updateExpected() {
  app.expected = els.expectedValue.value.trim();
  if (!app.expected) {
    els.expectedMatch.hidden = true;
    return;
  }
  if (app.viewState) updateExpectedMatch(app.viewState);
  else updateExpectedMatch(app.lastState || { status: 'idle' });
}

/* --------------------------------------------------------------------------
   initialization
   -------------------------------------------------------------------------- */
function bindEvents() {
  initPaneSplitter();

  els.codeInput.addEventListener('input', onCodeInput);
  els.codeInput.addEventListener('scroll', () => syncScroll(), { passive: true });
  els.codeInput.addEventListener('keydown', onCodeKeydown);

  els.gutter.addEventListener('click', (e) => {
    const row = e.target.closest('.gutter-line');
    if (!row) return;
    toggleBreakpoint(Number(row.dataset.line));
  });

  els.languageSelect.addEventListener('change', () => changeLanguage(els.languageSelect.value));

  els.methodSelect.addEventListener('change', () => {
    if (app.mode === 'debugging' || app.busy) return;
    app.method = els.methodSelect.value;
    if (app.method) app.methodByLang[app.language] = app.method;
    updateArgsHint();
    invalidateRun('Entry method changed. Run to start a fresh session.');
    save();
  });

  els.testcaseInput.addEventListener('input', () => {
    if (app.mode === 'debugging') return;
    app.input = els.testcaseInput.value;
    updateActiveTestcaseFromEditor();
    els.expectedMatch.hidden = true;
    saveSoon();
    invalidateRun('Test case changed. Run to start a fresh session.');
  });

  els.expectedValue.addEventListener('input', () => {
    if (app.mode === 'debugging') return;
    updateActiveTestcaseFromEditor();
    updateExpected();
    saveSoon();
  });

  els.addTestcaseBtn.addEventListener('click', addTestcase);
  els.runBtn.addEventListener('click', startSession);
  els.prevBtn.addEventListener('click', previousStep);
  els.nextBtn.addEventListener('click', nextStep);
  els.stopBtn.addEventListener('click', stopSession);
  els.editCodeBtn.addEventListener('click', editCode);

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      startSession();
      return;
    }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      if (e.key === 'ArrowLeft') previousStep();
      else nextStep();
    }
  });

  window.addEventListener('resize', () => {
    requestAnimationFrame(() => syncScroll({ immediate: true }));
  });

  window.addEventListener('pagehide', () => {
    if (!app.sessionId) return;
    try {
      fetch(`/api/sessions/${app.sessionId}`, { method: 'DELETE', keepalive: true });
    } catch { /* ignore */ }
  });
}

function restoreSaved() {
  const saved = loadSaved();
  app.codeByLang = saved.codeByLang && typeof saved.codeByLang === 'object' ? saved.codeByLang : {};
  app.autoCode = { ...app.codeByLang };
  app.bpByLang = saved.bpByLang && typeof saved.bpByLang === 'object' ? saved.bpByLang : {};
  app.methodByLang = saved.methodByLang && typeof saved.methodByLang === 'object' ? saved.methodByLang : {};
  app.input = typeof saved.input === 'string' ? saved.input : '';
  app.expected = typeof saved.expected === 'string' ? saved.expected : '';
  app.problem = saved.problem && typeof saved.problem === 'object' ? saved.problem : null;
  app.testcases = Array.isArray(saved.testcases)
    ? saved.testcases.filter(Boolean).map(normalizeTestcase).slice(0, 50)
    : [];
  app.activeTestcase = Number.isInteger(saved.activeTestcase) ? saved.activeTestcase : 0;

  const supported = (id) => {
    const meta = langMeta(id);
    return !!meta && !!meta.adapter && !!meta.runtime?.available;
  };
  app.language = supported(saved.language) ? saved.language : null;
  if (!app.language) {
    const first = app.boot.languages.find((l) => l.adapter && l.runtime?.available);
    app.language = first?.id || app.boot.languages[0]?.id || 'python3';
  }

  app.exampleId = (app.boot.examples || []).some((e) => e.id === saved.exampleId)
    ? saved.exampleId
    : (app.boot.examples[0]?.id || 'two-sum');
}

function initializeFromSaved() {
  els.languageSelect.value = app.language;

  const savedInput = app.input;
  const savedExpected = app.expected;

  loadLanguageCode(app.language);

  const ex = currentExample();
  if (!app.problem && ex) app.problem = problemFromExample(ex);

  if (app.testcases.length) {
    app.activeTestcase = Math.max(0, Math.min(app.activeTestcase, app.testcases.length - 1));
    renderTestcases();
    loadActiveTestcase();
  } else {
    const problem = app.problem || problemFromExample(ex);
    const list = buildTestcasesFromProblem(problem);
    if (savedInput && savedInput.trim()) list[0].input = savedInput;
    if (savedExpected) list[0].expected = savedExpected;
    setTestcases(list, { active: 0 });
  }

  if (savedInput && savedInput.trim() && els.testcaseInput.value !== savedInput) {
    els.testcaseInput.value = savedInput;
    const tc = getActiveTestcase();
    if (tc) tc.input = savedInput;
  }
  if (savedExpected) els.expectedValue.value = savedExpected;
  app.input = els.testcaseInput.value;
  app.expected = els.expectedValue.value;

  updateFileName();
  updateEngineInfo();
  updateBpCount();
  resetInspection();
  resetTrace();
  setMode('editing');
  setStatus('idle', 'Idle');
  setSideHint('Ready. Press Run to start a session.');
  renderEditor();
  updateExpected();
  updateControls();
  app.ready = true;
  save();
}

async function loadProblemHandoff(slug, { keepCode = false, quiet = true } = {}) {
  const clean = slugFromInput(slug);
  if (!clean) return;
  try {
    const q = new URLSearchParams();
    q.set('slug', clean);
    const res = await api('GET', `/api/problem?${q.toString()}`, undefined, 22000);
    if (!res?.problem) return;
    app.problem = trimProblem(res.problem);
    setTestcases(buildTestcasesFromProblem(app.problem), { active: 0 });
    const starter = app.problem.starterCode?.[app.language];
    if (!keepCode && starter && !els.codeInput.value.trim()) {
      els.codeInput.value = starter;
      app.codeByLang[app.language] = starter;
      app.autoCode[app.language] = starter;
      els.dirtyDot.hidden = true;
      scheduleEditorRender();
    }
    if (!quiet) showToast(`Loaded ${app.problem.title || clean}.`, 'info', 3500);
    save();
  } catch (e) {
    if (!quiet) showToast(`Could not load ${clean}: ${e.message}`, 'error', 8000);
  }
}

async function applyDeepLink() {
  const params = new URLSearchParams(location.search);
  const wantSlug = slugFromInput(params.get('slug') || params.get('url') || '');
  const wantCode = params.get('code');
  const rawLang = (params.get('lang') || params.get('language') || '').toLowerCase();
  const langAlias = { python: 'python3', py: 'python3', js: 'javascript', ts: 'typescript' };
  const wantLang = langAlias[rawLang] || rawLang;

  if (wantLang && langMeta(wantLang)?.adapter && langMeta(wantLang)?.runtime?.available && wantLang !== app.language) {
    app.codeByLang[app.language] = els.codeInput.value;
    app.language = wantLang;
    els.languageSelect.value = wantLang;
    app.method = app.methodByLang[wantLang] || '';
    loadLanguageCode(wantLang);
    updateFileName();
    updateEngineInfo();
    updateBpCount();
    scheduleEditorRender();
  }
  if (wantCode) {
    els.codeInput.value = wantCode;
    app.codeByLang[app.language] = wantCode;
    app.autoCode[app.language] = wantCode;
    els.dirtyDot.hidden = true;
    scheduleEditorRender();
  }
  if (wantSlug) await loadProblemHandoff(wantSlug, { keepCode: !!wantCode, quiet: false });

  resetInspection();
  resetTrace();
  setMode('editing');
  setStatus('idle', 'Idle');
  updateExpected();
  save();
}

async function init() {
  bindEvents();

  try {
    app.boot = await api('GET', '/api/bootstrap', undefined, 20000);
  } catch (e) {
    els.engineInfo.textContent = 'Local server unavailable';
    setStatus('error', 'Offline');
    setSideHint('Could not reach the local TRACE server.');
    showToast(`Could not load TRACE: ${e.message}`, 'error', 12000);
    return;
  }

  buildLanguageOptions();
  restoreSaved();
  initializeFromSaved();
  await applyDeepLink();
  await refreshMethods({ quiet: true });
  setSideHint('Ready. Press Run to start a session.');
}

init();
