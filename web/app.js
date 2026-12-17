/* ==========================================================================
   TRACE — Phase 4 front-end
   A zero-dependency LeetCode-inspired workspace with a visual execution board.
   All execution, test-case, theme, diagnostic and submission state lives in
   one reducer store (web/store.js); this file renders and orchestrates it.
   ========================================================================== */
import { createStore } from './store.js';

const STORAGE_KEY = 'trace.v1';
const LEGACY_STORAGE_KEY = 'leetscope.v1';
const THEME_KEY = 'trace.theme';
// Versioned so users who previously dismissed the older help card receive the
// new getting-started experience once, without resetting it on every refresh.
const GUIDE_KEY = 'trace.onboarding.seen.v2';
// Ephemeral QA route: preview first-run UI without reading or writing the saved preference.
const ONBOARDING_PREVIEW = new URLSearchParams(location.search).get('onboardingPreview') === '1';
// Configure these after the public GitHub repository and Vercel hostname are finalized.
const TRACE_CONFIG = Object.freeze({
  repositoryUrl: '', // TODO: https://github.com/<owner>/<repository>
  deployedUrl: 'https://trace-code-debugger.vercel.app/',
});
// Empty for local same-origin development. Hosted frontends set window.TRACE_API_BASE
// in web/config.js (e.g. https://trace-backend.onrender.com) to reach the deployed backend.
const API_BASE = String(window.TRACE_API_BASE || '').replace(/\/+$/, '');
function apiUrl(path) {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}
const LINE_H = 18;
const PAD_Y = 12;
const PAD_X = 16;
const INDENT = '    ';
const MIN_EDITOR_WIDTH = 320;
const MIN_BOARD_WIDTH = 340;
const SPLITTER_KEY_STEP = 24;
const STANDARD = 'standard';
const LEETCODE = 'leetcode';
const DIAG = Object.freeze({
  SYNTAX: 'Syntax Error',
  COMPILE: 'Compilation Error',
  RUNTIME: 'Runtime Error',
  WRONG: 'Wrong Answer',
  INVALID: 'Invalid Input',
  TIMEOUT: 'Execution Timeout',
  DEBUGGER: 'Internal Debugger Error',
});
const DIAG_CATEGORY_SET = new Set(Object.values(DIAG));

const $ = (id) => document.getElementById(id);

const els = {
  welcomeOverlay: $('welcomeOverlay'),
  welcomeBrand: $('welcomeBrand'),
  welcomeLogo: $('introLogo'),
  welcomeName: $('introName'),
  languageSelect: $('languageSelect'),
  modeSelect: $('modeSelect'),
  runBtn: $('runBtn'),
  submitBtn: $('submitBtn'),
  debugBtn: $('debugBtn'),
  prevBtn: $('prevBtn'),
  nextBtn: $('nextBtn'),
  stopBtn: $('stopBtn'),
  editCodeBtn: $('editCodeBtn'),
  themeToggle: $('themeToggle'),
  themeLabel: $('themeLabel'),
  helpToggle: $('helpToggle'),
  footerGithub: $('footerGithub'),
  footerIssues: $('footerIssues'),
  footerShare: $('footerShare'),
  footerGuide: $('footerGuide'),
  guideOverlay: $('guideOverlay'),
  guideDialog: $('guideDialog'),
  guideClose: $('guideClose'),
  guideSkip: $('guideSkip'),
  guideDone: $('guideDone'),
  guideIntro: $('guideIntro'),
  statusChip: $('statusChip'),
  positionChip: $('positionChip'),
  stepCounter: $('stepCounter'),

  fileName: $('fileName'),
  dirtyDot: $('dirtyDot'),
  readonlyBadge: $('readonlyBadge'),
  bpCount: $('bpCount'),
  findToggle: $('findToggle'),
  editorFind: $('editorFind'),
  findInput: $('findInput'),
  replaceInput: $('replaceInput'),
  findNextBtn: $('findNextBtn'),
  replaceBtn: $('replaceBtn'),
  replaceAllBtn: $('replaceAllBtn'),
  findClose: $('findClose'),
  modeBadge: $('modeBadge'),
  editorModeHint: $('editorModeHint'),

  testcaseList: $('testcaseList'),
  testcaseCount: $('testcaseCount'),
  getTestcasesBtn: $('getTestcasesBtn'),
  restoreTestcasesBtn: $('restoreTestcasesBtn'),
  addTestcaseBtn: $('addTestcaseBtn'),
  testcaseNotice: $('testcaseNotice'),
  testcaseRunInfo: $('testcaseRunInfo'),
  argsField: $('argsField'),
  stdinField: $('stdinField'),
  cliArgsField: $('cliArgsField'),
  testcaseInput: $('testcaseInput'),
  stdinInput: $('stdinInput'),
  cliArgsInput: $('cliArgsInput'),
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
  diagHighlight: $('diagHighlight'),

  boardTitle: $('boardTitle'),
  boardStep: $('boardStep'),
  runMeta: $('runMeta'),
  boardBody: $('boardBody'),
  snapshotBanner: $('snapshotBanner'),
  snapshotTitle: $('snapshotTitle'),
  snapshotDetail: $('snapshotDetail'),
  submitReportSection: $('submitReportSection'),
  submitReportHeading: $('submitReportHeading'),
  submitReportBadge: $('submitReportBadge'),
  submitReportMeta: $('submitReportMeta'),
  submitReportBody: $('submitReportBody'),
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
  stdoutMeta: $('stdoutMeta'),
  stderrSection: $('stderrSection'),
  stderrMeta: $('stderrMeta'),
  stderr: $('stderr'),
  errorBlock: $('errorBlock'),
  errorHeading: $('errorHeading'),
  errorBadge: $('errorBadge'),
  errorExplain: $('errorExplain'),
  errorContext: $('errorContext'),
  errorHint: $('errorHint'),
  errorMessage: $('errorMessage'),
  errorMeta: $('errorMeta'),
  errorDetails: $('errorDetails'),
  errorDetailsSummary: $('errorDetailsSummary'),
  errorTrace: $('errorTrace'),
  errorStackDetails: $('errorStackDetails'),
  errorStack: $('errorStack'),
  diagSummary: $('diagSummary'),
  diagType: $('diagType'),
  diagLocation: $('diagLocation'),
  diagOrigin: $('diagOrigin'),
  diagNav: $('diagNav'),
  diagPrev: $('diagPrev'),
  diagNext: $('diagNext'),
  diagCount: $('diagCount'),
  diagSource: $('diagSource'),
  sideHint: $('sideHint'),
  engineInfo: $('engineInfo'),

  toastHost: $('toastHost'),
};

function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url : null;
  } catch { return null; }
}

function configureFooterLinks() {
  const repository = safeHttpsUrl(TRACE_CONFIG.repositoryUrl);
  const repositoryPath = repository?.pathname.replace(/\/+$/, '');
  const links = [
    [els.footerGithub, repository?.href],
    [els.footerIssues, repository && repositoryPath ? new URL(`${repositoryPath}/issues`, repository.origin).href : null],
  ];
  for (const [link, href] of links) {
    if (!link) continue;
    if (href && new URL(href).hostname === 'github.com') {
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.removeAttribute('aria-disabled');
      link.removeAttribute('tabindex');
      link.classList.remove('is-unconfigured');
    }
  }
}

function deployedShareUrl() {
  const configured = safeHttpsUrl(TRACE_CONFIG.deployedUrl);
  if (configured) return configured.href;
  if (location.protocol === 'https:' && location.hostname.endsWith('.vercel.app')) {
    return `${location.origin}/`;
  }
  return null;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Clipboard is unavailable');
}

async function shareTrace() {
  const url = deployedShareUrl();
  if (!url) {
    showToast('TRACE sharing is unavailable until the Vercel URL is configured.', 'info', 4500);
    return;
  }
  const shareData = { title: 'TRACE', text: 'Try TRACE, a visual debugging workspace.', url };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      showToast('TRACE shared.', 'success', 2500);
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }
  try {
    await copyText(url);
    showToast('TRACE link copied.', 'success', 3000);
  } catch {
    showToast('Could not copy the TRACE link.', 'error', 4000);
  }
}

let welcomeTimer = null;
let welcomeFinished = false;
function startWelcome(onDone) {
  const overlay = els.welcomeOverlay;
  const movingLogo = els.welcomeLogo;
  const movingName = els.welcomeName;
  const brand = document.querySelector('.topbar .brand');
  const targetLogo = $('headerLogo');
  const targetName = $('headerName');
  if (!overlay || !movingLogo || !movingName || !brand || !targetLogo || !targetName) {
    document.body.classList.remove('welcome-active');
    onDone?.();
    return;
  }
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finish = () => {
    if (welcomeFinished) return;
    welcomeFinished = true;
    clearTimeout(welcomeTimer);
    movingLogo.getAnimations().forEach((animation) => animation.cancel());
    movingName.getAnimations().forEach((animation) => animation.cancel());
    movingLogo.style.cssText = '';
    movingName.style.cssText = '';
    movingLogo.style.opacity = '0';
    movingName.style.opacity = '0';
    overlay.classList.add('complete');
    document.body.classList.remove('welcome-active');
    welcomeTimer = setTimeout(() => { overlay.remove(); onDone?.(); }, reduced ? 0 : 180);
  };
  if (reduced) { finish(); return; }
  const beginFlight = () => {
    // Hold the formed identity briefly so the user can register it before it travels.
    welcomeTimer = setTimeout(() => requestAnimationFrame(() => {
      const sources = [movingLogo, movingName];
      const targets = [targetLogo, targetName];
      const start = sources.map((node) => node.getBoundingClientRect());
      const destination = targets.map((node) => node.getBoundingClientRect());
      const duration = 1800;
      const animations = sources.map((node, i) => {
        const a = start[i];
        const b = destination[i];
        const dx = b.left - a.left;
        const dy = b.top - a.top;
        const sx = b.width / a.width;
        const sy = b.height / a.height;
        // Transform-only flight from the node's own top-left: no width/height
        // animation (and therefore no reflow or squish), landing exactly on
        // the header logo/name rectangles for a seamless handoff.
        node.style.transformOrigin = '0 0';
        return node.animate([
          { transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 1 },
        ], { duration, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'forwards' });
      });
      overlay.classList.add('flight');
      Promise.allSettled(animations.map((animation) => animation.finished)).then(finish);
      welcomeTimer = setTimeout(finish, duration + 500);
    }), 400);
  };
  const animatedNodes = [
    movingLogo,
    movingName,
    ...overlay.querySelectorAll('.welcome-logo path, .welcome-logo circle, .welcome-letter'),
  ];
  const entranceAnimations = animatedNodes.flatMap((node) => node.getAnimations?.() || []);
  if (entranceAnimations.length) {
    Promise.allSettled(entranceAnimations.map((animation) => animation.finished)).then(beginFlight);
  } else {
    beginFlight();
  }
}

const initialTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
const store = createStore({ theme: initialTheme });
const getState = () => store.getState();
const dispatch = (action) => store.dispatch(action);

const app = {
  boot: null,
  language: 'python3',
  exampleId: 'two-sum',
  methods: [],
  method: '',
  params: [],
  codeByLang: {},
  autoCode: {},
  bpByLang: {},
  methodByLang: {},
  input: '',
  expected: '',
  scanToken: 0,
  queue: Promise.resolve(),
  ready: false,
  suggesting: false,
  problem: null,
  currentLine: null,
  lastState: null,

  splitRatio: null,
  splitDragging: false,
};

/* Store-backed views used throughout the UI. The reducer is the single owner
   of these values, so editor state, test cases, diagnostics and board always
   describe the same run. */
Object.defineProperties(app, {
  theme: { get: () => getState().theme },
  executionMode: { get: () => getState().executionMode },
  testcases: { get: () => getState().testcaseSets[getState().executionMode].items },
  activeTestcase: { get: () => getState().testcaseSets[getState().executionMode].active },
  sessionId: { get: () => getState().session.id },
  status: {
    get: () => getState().session.status,
    set: (value) => dispatch({ type: 'SESSION_STATUS', status: value }),
  },
  mode: { get: () => getState().session.mode },
  busy: {
    get: () => getState().session.busy,
    set: (value) => dispatch({ type: 'SESSION_BUSY', busy: value }),
  },
  stopped: {
    get: () => getState().session.stopped,
    set: (value) => dispatch({ type: 'SESSION_STOPPED_FLAG', stopped: value }),
  },
  runKind: { get: () => getState().session.runKind },
  runToken: { get: () => getState().session.runToken },
  lastRun: { get: () => getState().session.lastRun },
  trace: { get: () => getState().session.trace },
  traceIndex: { get: () => getState().session.traceIndex },
  historyMode: { get: () => getState().session.historyMode },
  viewState: { get: () => getState().session.viewState },
  activeDiagnostics: { get: () => getState().diagnostics.items },
  diagIndex: { get: () => getState().diagnostics.activeIndex },
});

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
    const state = getState();
    const currentSet = state.testcaseSets[state.executionMode];
    const active = currentSet.items[currentSet.active];
    if (active) {
      app.input = active.input || '';
      app.expected = active.expected || '';
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 4,
      language: app.language,
      exampleId: app.exampleId,
      executionMode: state.executionMode,
      codeByLang: app.codeByLang,
      bpByLang: app.bpByLang,
      methodByLang: app.methodByLang,
      problem: trimProblem(app.problem),
      testcaseSets: state.testcaseSets,
      // Kept for older TRACE builds / migration only.
      input: app.input,
      expected: app.expected,
      testcases: currentSet.items,
      activeTestcase: currentSet.active,
    }));
  } catch { /* storage can be full or unavailable */ }
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 350);
}

/* --------------------------------------------------------------------------
   full light/dark theme
   -------------------------------------------------------------------------- */
let themeTimer = null;

function updateThemeControl() {
  if (!els.themeToggle) return;
  const current = app.theme;
  const target = current === 'dark' ? 'light' : 'dark';
  els.themeLabel.textContent = target === 'light' ? 'Light' : 'Dark';
  els.themeToggle.setAttribute('aria-label', `Switch to ${target} theme`);
  els.themeToggle.title = `Switch to ${target} theme`;
  els.themeToggle.setAttribute('aria-pressed', current === 'light' ? 'true' : 'false');
}

function applyTheme(theme, { animate = false, persist = true } = {}) {
  const next = theme === 'light' ? 'light' : 'dark';
  const current = document.documentElement.dataset.theme;
  if (animate && next !== current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('theme-transition');
    clearTimeout(themeTimer);
    themeTimer = setTimeout(() => document.documentElement.classList.remove('theme-transition'), 260);
  }
  document.documentElement.dataset.theme = next;
  document.documentElement.style.colorScheme = next;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = next;
  dispatch({ type: 'THEME_SET', theme: next });
  if (persist) {
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage unavailable */ }
  }
  updateThemeControl();
}

function toggleTheme() {
  applyTheme(app.theme === 'dark' ? 'light' : 'dark', { animate: true, persist: true });
}

function setGuideOpen(open, { firstRun = false } = {}) {
  if (!els.guideOverlay) return;
  els.guideOverlay.hidden = !open;
  els.guideOverlay.classList.toggle('first-run', !!firstRun);
  if (open) {
    els.guideIntro.textContent = firstRun
      ? 'Your visual debugging workspace.'
      : 'Use this quick guide to find the editor, run controls, test cases, and execution board.';
    els.guideDone.textContent = firstRun ? 'Start Coding' : 'Done';
    els.guideClose.hidden = firstRun;
    els.guideSkip.hidden = !firstRun;
    els.guideDone.focus({ preventScroll: true });
  }
}

function closeGuide({ remember = true } = {}) {
  if (remember && !ONBOARDING_PREVIEW) {
    try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* storage unavailable */ }
  }
  setGuideOpen(false);
}

function startCodingFromGuide() {
  closeGuide();
  els.codeInput?.focus({ preventScroll: true });
}

function maybeShowGuide() {
  if (ONBOARDING_PREVIEW) {
    setGuideOpen(true, { firstRun: true });
    return;
  }
  try {
    if (localStorage.getItem(GUIDE_KEY) !== '1') setGuideOpen(true, { firstRun: true });
  } catch { setGuideOpen(true, { firstRun: true }); }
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

/** Parse a compact CLI-argument string into argv tokens (quotes supported). */
function parseCliArgs(text) {
  const src = String(text ?? '');
  const out = [];
  let cur = '';
  let quote = null;
  let escaped = false;
  let started = false;
  for (const ch of src) {
    if (escaped) {
      cur += ch;
      escaped = false;
      started = true;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      started = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      started = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) {
        out.push(cur);
        cur = '';
        started = false;
      }
    } else {
      cur += ch;
      started = true;
    }
  }
  if (started || cur) out.push(cur);
  return out;
}

function quoteCliArg(arg) {
  const text = String(arg ?? '');
  if (!text) return '""';
  if (!/[\s"'\\]/.test(text)) return text;
  return `"${text.replace(/(["\\])/g, '\\$1')}"`;
}

function formatCliArgs(args) {
  return (Array.isArray(args) ? args : []).map(quoteCliArg).join(' ');
}

function normalizeTestcase(tc, i) {
  const source = tc.source === 'custom' ? 'custom'
    : tc.source === 'generated' ? 'generated'
      : 'official';
  const args = Array.isArray(tc.args)
    ? tc.args.map((a) => String(a ?? ''))
    : parseCliArgs(tc.argsText ?? tc.cliArgs ?? '');
  const argsText = tc.argsText != null ? String(tc.argsText) : formatCliArgs(args);
  return {
    id: tc.id || newTestcaseId(),
    name: tc.name || `Case ${i + 1}`,
    input: String(tc.input ?? ''),
    stdin: String(tc.stdin ?? ''),
    args,
    argsText,
    expected: String(tc.expected ?? ''),
    source,
    note: String(tc.note ?? ''),
    status: tc.status || null,
    actual: tc.actual == null ? null : String(tc.actual),
    message: String(tc.message ?? ''),
    exitCode: Number.isInteger(tc.exitCode) ? tc.exitCode : null,
  };
}

function getActiveTestcase() {
  return app.testcases[app.activeTestcase] || null;
}

function buildTestcasesFromProblem(problem) {
  const examples = Array.isArray(problem?.examples) ? problem.examples : [];
  if (examples.length) {
    return examples.map((ex, i) => normalizeTestcase({
      id: ex.id || newTestcaseId(),
      name: ex.name || `Example ${i + 1}`,
      input: ex.input || '',
      stdin: '',
      args: [],
      expected: ex.output || ex.expected || '',
      source: ex.source === 'generated' ? 'generated' : 'official',
      note: ex.source === 'generated'
        ? 'Generated example. Verify the expected output.'
        : 'Public example from the problem statement. It is not re-verified against edited code until you run.',
    }, i));
  }
  return [normalizeTestcase({
    name: 'Case 1',
    input: problem?.testcase || '',
    stdin: '',
    args: [],
    expected: problem?.expected || '',
    source: 'custom',
    note: 'No public examples were available; this editable case starts empty.',
  }, 0)];
}

function defaultTestcasesForMode(mode) {
  if (mode === STANDARD) {
    return [normalizeTestcase({
      name: 'Program run 1',
      input: '',
      stdin: '',
      args: [],
      expected: '',
      source: 'custom',
      note: 'Standard Mode program run. Stdin, CLI args and expected stdout are optional.',
    }, 0)];
  }
  const problem = app.problem || problemFromExample(currentExample());
  return buildTestcasesFromProblem(problem);
}

function showTestcaseNotice(message, tone = 'info') {
  if (!message) {
    els.testcaseNotice.hidden = true;
    els.testcaseNotice.textContent = '';
    els.testcaseNotice.className = 'testcase-notice';
    return;
  }
  els.testcaseNotice.hidden = false;
  els.testcaseNotice.className = `testcase-notice ${tone}`;
  els.testcaseNotice.textContent = message;
}

function testcaseKey(tc, mode = app.executionMode) {
  if (mode === STANDARD) {
    return JSON.stringify([tc.stdin || '', tc.argsText || formatCliArgs(tc.args || []), tc.input || '']);
  }
  return JSON.stringify([tc.input || '']);
}

function updateArgsHint() {
  if (app.executionMode === STANDARD) {
    els.argsHint.textContent = '';
    els.stdinInput.placeholder = 'Input passed to standard input (optional)';
    els.cliArgsInput.placeholder = 'e.g. --count 3 input.txt';
    return;
  }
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

function renderTestcaseRunInfo() {
  const tc = getActiveTestcase();
  const hasInfo = !!(tc && (tc.status || tc.actual != null || tc.message));
  els.testcaseRunInfo.hidden = !hasInfo;
  if (!hasInfo) {
    els.testcaseRunInfo.textContent = '';
    els.testcaseRunInfo.className = 'testcase-run-info';
    return;
  }
  const label = {
    pass: 'Passed',
    fail: 'Wrong output',
    error: 'Execution error',
    ran: 'Ran · no expected output',
    running: 'Running…',
  }[tc.status] || tc.status || 'Ran';
  const lines = [`${tc.name}: ${label}`];
  if (tc.status === 'running') lines.push('Executing this test case…');
  if (tc.actual != null) lines.push(`Actual: ${tc.actual}`);
  if (tc.message) lines.push(tc.message);
  els.testcaseRunInfo.className = `testcase-run-info ${tc.status || ''}`.trim();
  els.testcaseRunInfo.textContent = lines.join('\n');
}

function loadActiveTestcase() {
  const tc = getActiveTestcase();
  if (!tc) return;
  els.testcaseInput.value = tc.input || '';
  els.stdinInput.value = tc.stdin || '';
  els.cliArgsInput.value = tc.argsText || formatCliArgs(tc.args || []);
  els.expectedValue.value = tc.expected || '';
  app.input = tc.input || '';
  app.expected = tc.expected || '';
  els.expectedMatch.hidden = true;
  els.testcaseCount.textContent = String(app.testcases.length);
  renderTestcaseRunInfo();
  updateArgsHint();
}

function setTestcases(list, { active = 0, invalidate = true, notice } = {}) {
  let items = (list || []).filter(Boolean).map(normalizeTestcase);
  if (!items.length) items = defaultTestcasesForMode(app.executionMode);
  items = items.slice(0, 50);
  dispatch({ type: 'TESTCASE_SET', items, active });
  renderTestcases();
  loadActiveTestcase();
  if (notice !== undefined) showTestcaseNotice(notice, 'info');
  if (invalidate) invalidateRun('Test case changed. Run to start a fresh session.');
}

function renderTestcases() {
  els.testcaseList.innerHTML = '';
  const srcTitles = {
    official: 'Public problem example (from the loaded problem statement)',
    custom: 'Custom test case',
    generated: 'Suggested example generated by TRACE — verify input; expected output is not invented',
  };
  const locked = app.mode === 'debugging' || app.busy;
  app.testcases.forEach((tc, i) => {
    const chip = el('div', 'case-chip' + (i === app.activeTestcase ? ' active' : ''));
    chip.setAttribute('role', 'tab');
    chip.setAttribute('aria-selected', i === app.activeTestcase ? 'true' : 'false');
    chip.tabIndex = locked ? -1 : 0;
    chip.classList.toggle('locked', locked);
    const infoBits = [srcTitles[tc.source] || 'Test case', tc.name];
    if (tc.note) infoBits.push(tc.note);
    if (tc.expected) infoBits.push(`Expected: ${tc.expected}`);
    if (tc.actual != null) infoBits.push(`Actual: ${tc.actual}`);
    if (tc.status) infoBits.push(`Status: ${tc.status}`);
    chip.title = infoBits.join('\n');
    chip.append(el('span', `case-src ${tc.source}`));
    chip.append(el('span', 'case-name', tc.name));
    if (tc.status) {
      const sym = tc.status === 'pass' ? '✓'
        : tc.status === 'fail' || tc.status === 'error' ? '✕'
          : tc.status === 'running' ? '…' : '•';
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
  renderTestcaseRunInfo();
}

function selectTestcase(i) {
  if (app.mode === 'debugging' || app.busy) return;
  if (i === app.activeTestcase || !app.testcases[i]) return;
  dispatch({ type: 'TESTCASE_SELECT', index: i, force: true });
  renderTestcases();
  loadActiveTestcase();
  invalidateRun('Test case changed. Run to start a fresh session.');
  save();
}

function renumberDefaultTestcases(items) {
  items.forEach((tc, i) => {
    if (/^Case \d+$/.test(tc.name)) tc.name = `Case ${i + 1}`;
  });
  return items;
}

function deleteTestcase(i) {
  if (app.mode === 'debugging' || app.busy) return;
  if (app.testcases.length === 1) {
    showToast('Keep at least one test case.', 'info');
    return;
  }
  const items = app.testcases.map((tc) => ({ ...tc }));
  items.splice(i, 1);
  let active = app.activeTestcase;
  if (active >= items.length) active = items.length - 1;
  else if (active > i) active -= 1;
  renumberDefaultTestcases(items);
  dispatch({ type: 'TESTCASE_SET', items, active });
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
    stdin: '',
    args: [],
    argsText: '',
    expected: '',
    source: 'custom',
    note: 'Custom test case. Expected output is optional; Run never invents it.',
  }, app.testcases.length);
  dispatch({ type: 'TESTCASE_ADD', tc });
  showTestcaseNotice('');
  renderTestcases();
  loadActiveTestcase();
  invalidateRun('Custom test case added. Run when ready.');
  save();
  (app.executionMode === STANDARD ? els.stdinInput : els.testcaseInput).focus();
}

function updateActiveTestcaseFromEditor() {
  const tc = getActiveTestcase();
  if (!tc) return;
  const argsText = els.cliArgsInput.value;
  const patch = {
    input: els.testcaseInput.value,
    stdin: els.stdinInput.value,
    argsText,
    args: parseCliArgs(argsText),
    expected: els.expectedValue.value,
    status: null,
    actual: null,
    message: '',
    exitCode: null,
  };
  dispatch({ type: 'TESTCASE_UPDATE', index: app.activeTestcase, patch });
  app.input = patch.input;
  app.expected = patch.expected;
  renderTestcaseRunInfo();
  saveSoon();
}

function clearTestcaseStatuses() {
  dispatch({ type: 'TESTCASE_CLEAR_STATUSES' });
  renderTestcases();
  renderTestcaseRunInfo();
}

function restoreTestcases() {
  if (app.mode === 'debugging' || app.busy) return;
  const items = defaultTestcasesForMode(app.executionMode);
  const msg = app.executionMode === STANDARD
    ? 'Restored the default empty Standard Mode program run.'
    : (app.problem?.examples?.length
      ? 'Restored public problem examples from the loaded problem statement. They are not re-verified against edited code.'
      : 'Restored the default empty test case.');
  dispatch({ type: 'TESTCASE_SET', items, active: 0 });
  renderTestcases();
  loadActiveTestcase();
  showTestcaseNotice(msg, 'info');
  invalidateRun('Test cases restored. Run to start a fresh session.');
  save();
  showToast(msg, 'info', 4200);
}

async function suggestTestcases() {
  if (app.mode === 'debugging' || app.busy || app.suggesting) return;
  app.suggesting = true;
  updateControls();
  showTestcaseNotice('Analysing the current code and types…', 'info');
  try {
    const res = await api('POST', '/api/testcases/suggest', {
      language: app.language,
      code: els.codeInput.value,
      executionMode: app.executionMode,
      mode: app.executionMode,
    }, 20000);
    const suggestions = Array.isArray(res.suggestions) ? res.suggestions : [];
    if (!res.ok || !suggestions.length) {
      const message = res.message || 'TRACE could not confidently infer input examples from the current code and types.';
      showTestcaseNotice(message, 'warn');
      showToast(res.ok ? 'No confident examples could be generated.' : message, res.ok ? 'warning' : 'error', 6500);
      return;
    }
    const existing = app.testcases;
    const keys = new Set(existing.map((tc) => testcaseKey(tc)));
    const added = [];
    for (const s of suggestions) {
      const cand = normalizeTestcase({
        id: newTestcaseId(),
        name: s.name || `Suggested ${existing.length + added.length + 1}`,
        input: s.input || '',
        stdin: s.stdin || '',
        args: Array.isArray(s.args) ? s.args : [],
        argsText: s.argsText != null ? s.argsText : formatCliArgs(s.args || []),
        expected: '',
        source: 'generated',
        note: s.reason || 'Generated from the current code and confident types. Editable; expected output is left blank.',
      }, existing.length + added.length);
      const key = testcaseKey(cand);
      if (keys.has(key)) continue;
      keys.add(key);
      added.push(cand);
    }
    if (!added.length) {
      showTestcaseNotice('The generated examples are already present in this mode. Edit them freely or run them as-is; expected outputs were not guessed.', 'info');
      return;
    }
    const items = [...existing, ...added].slice(0, 50);
    const firstNew = existing.length;
    dispatch({ type: 'TESTCASE_SET', items, active: firstNew });
    renderTestcases();
    loadActiveTestcase();
    const provenance = 'Suggested examples were generated from the current code and confident types. Verify inputs; expected outputs remain blank — nothing was fabricated.';
    showTestcaseNotice(res.message ? `${res.message}\n${provenance}` : provenance, 'info');
    invalidateRun('Suggested test cases added. Run to start a fresh session.');
    save();
  } catch (e) {
    const message = e.message || 'GET TEST CASES failed.';
    showTestcaseNotice(message, 'error');
    showToast(message, 'error', 8000);
  } finally {
    app.suggesting = false;
    updateControls();
  }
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
  dispatch({ type: 'SESSION_TRACE_RESET' });
  updateTraceUI();
}

function pushTrace(state) {
  if (!state) return;
  dispatch({ type: 'SESSION_PUSH', token: app.runToken, state });
  updateTraceUI();
}

function goToTrace(i, { focus = false } = {}) {
  if (!app.trace.length) return;
  const idx = Math.max(0, Math.min(i, app.trace.length - 1));
  if (idx !== app.traceIndex) dispatch({ type: 'HISTORY_MOVE', index: idx });
  applyState(app.viewState, { history: app.historyMode, focus });
  if (app.historyMode) {
    setSideHint(`Viewing history: snapshot ${idx + 1} of ${app.trace.length}. The live session is unchanged.`);
  }
  updateTraceUI();
  updateControls();
}

function canPrevious() {
  return !app.busy && app.traceIndex > 0;
}

function canNext() {
  if (app.busy) return false;
  const canHistoryNext = app.traceIndex < app.trace.length - 1;
  const canLiveNext = !!app.sessionId && app.status === 'paused' && !app.historyMode && !app.stopped;
  return canHistoryNext || canLiveNext;
}

function previousStep() {
  if (!canPrevious()) return;
  goToTrace(app.traceIndex - 1);
}

function nextStep() {
  if (!canNext()) {
    // A terminal session has no live id, but its last snapshot remains a
    // valid render target. Repaint it when Next is pressed at the boundary.
    if (app.traceIndex === app.trace.length - 1 && app.viewState) {
      applyState(app.viewState, { history: app.historyMode });
      updateTraceUI();
    }
    return;
  }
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
    const res = await fetch(apiUrl(path), {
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
      for (const key of [
        'code', 'category', 'phase', 'diagnostic', 'diagnostics', 'line', 'column',
        'endLine', 'endColumn', 'file', 'origin', 'sourceExcerpt', 'details',
        'stackTrace', 'errorType',
      ]) {
        if (json[key] !== undefined) err[key] = json[key];
      }
      err.payload = json;
      throw err;
    }
    return json;
  } catch (e) {
    if (e.name === 'AbortError') {
      const timeout = new Error('The debugger did not respond in time. The program may be stuck in a long loop or a blocking operation.');
      timeout.name = 'TimeoutError';
      timeout.category = 'Execution Timeout';
      timeout.errorType = 'TimeoutError';
      timeout.phase = 'execution';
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

function isIdentifierToken(token) {
  if (!token) return false;
  const first = token.charCodeAt(0);
  const firstOk = (first >= 65 && first <= 90)
    || (first >= 97 && first <= 122)
    || first === 95
    || first === 36;
  if (!firstOk) return false;
  for (let i = 1; i < token.length; i++) {
    const c = token.charCodeAt(i);
    const ok = (c >= 65 && c <= 90)
      || (c >= 97 && c <= 122)
      || (c >= 48 && c <= 57)
      || c === 95
      || c === 36;
    if (!ok) return false;
  }
  return true;
}

function classifyToken(t, lang, kw, prevWord) {
  if (t.startsWith('//') || t.startsWith('/*')) return 'com';
  if (t.startsWith('#')) return (lang === 'python3' || lang === 'ruby') ? 'com' : 'pre';
  if (t.startsWith('"') || t.startsWith("'") || t.startsWith('`')) return 'str';
  if (NUMBER_RE.test(t)) return 'num';
  if (isIdentifierToken(t)) {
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

const highlightRegexCache = new Map();

function highlightRegex(lang) {
  let re = highlightRegexCache.get(lang);
  if (re) return re;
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
  re = new RegExp(parts.join('|'), 'g');
  highlightRegexCache.set(lang, re);
  return re;
}

function highlightCode(code, lang) {
  const kw = KEYWORDS[lang] || KEYWORDS.javascript;
  const re = highlightRegex(lang);
  re.lastIndex = 0;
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
    if (isIdentifierToken(token)) prevWord = token;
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

function currentDiagnostic() {
  return app.activeDiagnostics[app.diagIndex] || null;
}

function diagLineNumber(diag) {
  return diag && Number.isInteger(diag.line) && diag.line > 0 ? diag.line : null;
}

let charMeasureCanvas = null;
let charMeasureCache = null;
function measureEditorCharWidth() {
  try {
    const cs = getComputedStyle(els.codeInput);
    const font = `${cs.fontSize} ${cs.fontFamily}`;
    if (charMeasureCache && charMeasureCache.font === font) return charMeasureCache.width;
    if (!charMeasureCanvas) charMeasureCanvas = document.createElement('canvas');
    const ctx = charMeasureCanvas.getContext('2d');
    ctx.font = font;
    const width = ctx.measureText('M').width || 7.8;
    charMeasureCache = { font, width };
    return width;
  } catch {
    return 7.8;
  }
}

function applyDiagnosticHighlight() {
  const diag = currentDiagnostic();
  if (!els.diagHighlight) return;
  const line = diagLineNumber(diag);
  if (!line || line > editorLineCount()) {
    els.diagHighlight.hidden = true;
    els.diagHighlight.classList.remove('line-only');
    return;
  }
  const top = PAD_Y + (line - 1) * LINE_H;
  const hasCol = Number.isInteger(diag.column) && diag.column >= 0;
  els.diagHighlight.hidden = false;
  els.diagHighlight.classList.toggle('line-only', !hasCol);
  els.diagHighlight.style.top = `${top}px`;
  if (!hasCol) {
    els.diagHighlight.style.left = '0px';
    els.diagHighlight.style.width = '100%';
  } else {
    const cw = measureEditorCharWidth();
    const startCol = Math.max(0, diag.column === 0 ? 0 : diag.column - 1);
    let cols = 1;
    const sameLineEnd = diag.endLine == null || diag.endLine === line;
    if (sameLineEnd && Number.isInteger(diag.endColumn)) {
      const endCol = Math.max(0, diag.endColumn === 0 ? 0 : diag.endColumn - 1);
      if (endCol > startCol) cols = endCol - startCol;
    }
    els.diagHighlight.style.left = `${PAD_X + startCol * cw}px`;
    els.diagHighlight.style.width = `${Math.max(4, cols * cw)}px`;
  }
  const left = els.codeInput.scrollLeft;
  const topScroll = els.codeInput.scrollTop;
  els.diagHighlight.style.transform = hasCol
    ? `translate3d(${-left}px, ${-topScroll}px, 0)`
    : `translate3d(0, ${-topScroll}px, 0)`;
}

function renderEditor() {
  const code = els.codeInput.value;
  els.highlightCode.innerHTML = highlightCode(code, app.language);
  renderGutter();
  applyDiagnosticHighlight();
  syncScroll({ immediate: true });
}

function editorLineCount() {
  const value = els.codeInput.value;
  let count = 1;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) === 10) count++;
  }
  // Match the previous split/pop semantics for a trailing newline without
  // allocating a line array for large files.
  if (value.endsWith('\n')) count--;
  return Math.max(1, count);
}

function renderGutter() {
  const count = editorLineCount();
  const bps = currentBpSet();
  const diags = app.activeDiagnostics || [];
  const diagLines = new Set();
  for (const d of diags) {
    const line = diagLineNumber(d);
    if (line) diagLines.add(line);
  }
  const currentDiagLine = diagLineNumber(currentDiagnostic());
  const rows = [];
  for (let i = 1; i <= count; i++) {
    const cls = 'gutter-line'
      + (bps.has(i) ? ' has-bp' : '')
      + (app.currentLine === i ? ' current' : '')
      + (diagLines.has(i) ? ' has-diag' : '')
      + (currentDiagLine === i ? ' diag-current' : '');
    rows.push(`<div class="${cls}" data-line="${i}"><span class="bp-dot"></span><span class="ln">${i}</span></div>`);
  }
  els.gutterInner.innerHTML = rows.join('');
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
  if (els.diagHighlight && !els.diagHighlight.hidden) {
    els.diagHighlight.style.transform = els.diagHighlight.classList.contains('line-only')
      ? `translate3d(0, ${-top}px, 0)`
      : `translate3d(${-left}px, ${-top}px, 0)`;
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
  const minEditor = Math.min(MIN_EDITOR_WIDTH, Math.max(0, available / 2));
  const minBoard = Math.min(MIN_BOARD_WIDTH, Math.max(0, available - minEditor));
  const maxEditor = Math.max(minEditor, available - minBoard);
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
  const next = Math.max(bounds.minEditor, Math.min(bounds.maxEditor, Number(width) || 0));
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

function endSplitDrag(pointerId, finalX) {
  if (!splitDrag) return;
  if (pointerId != null && splitDrag.pointerId !== pointerId) return;
  if (Number.isFinite(finalX)) splitDrag.latestX = finalX;
  const capturedId = splitDrag.pointerId;
  if (splitDrag.frameId) cancelAnimationFrame(splitDrag.frameId);
  if (Number.isFinite(splitDrag.latestX)) {
    setSplitWidth(splitDrag.startWidth + splitDrag.latestX - splitDrag.startX);
  }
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
      latestX: e.clientX,
      frameId: 0,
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
    splitDrag.latestX = e.clientX;
    if (!splitDrag.frameId) {
      splitDrag.frameId = requestAnimationFrame(() => {
        if (!splitDrag) return;
        splitDrag.frameId = 0;
        setSplitWidth(splitDrag.startWidth + splitDrag.latestX - splitDrag.startX);
      });
    }
  });

  splitter.addEventListener('pointerup', (e) => endSplitDrag(e.pointerId, e.clientX));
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
  showTestcaseNotice('');
  const hasResults = app.testcases.some((tc) => tc.status || tc.actual != null || tc.message);
  if (hasResults) clearTestcaseStatuses();
  if (app.sessionId || app.trace.length || getState().submit.summary) {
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
  updateArgsHint();
  updateControls();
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
  const locked = app.busy || app.suggesting || app.mode === 'debugging';
  for (const chip of els.testcaseList.children) {
    chip.tabIndex = locked ? -1 : 0;
    chip.classList.toggle('locked', locked);
    const del = chip.querySelector('.case-del');
    if (del) del.disabled = locked || app.testcases.length === 1;
  }
}

function updateControls() {
  const busy = app.busy || app.suggesting;
  const locked = app.mode === 'debugging';
  const standard = app.executionMode === STANDARD;

  if (els.modeSelect) els.modeSelect.value = app.executionMode;
  els.runBtn.disabled = busy || locked;
  els.submitBtn.hidden = standard;
  els.submitBtn.disabled = busy || standard || locked;
  els.debugBtn.disabled = busy || locked;
  els.prevBtn.disabled = !canPrevious();
  els.nextBtn.disabled = !canNext();
  els.stopBtn.disabled = busy || !app.sessionId;
  els.editCodeBtn.disabled = busy;

  els.languageSelect.disabled = busy || locked;
  els.modeSelect.disabled = busy || locked;
  els.testcaseInput.disabled = busy || locked || standard;
  els.stdinInput.disabled = busy || locked;
  els.cliArgsInput.disabled = busy || locked || !standard;
  els.expectedValue.disabled = busy || locked;
  els.addTestcaseBtn.disabled = busy || locked;
  els.restoreTestcasesBtn.disabled = busy || locked;
  els.getTestcasesBtn.disabled = busy || locked || app.suggesting;
  if (els.codeInput) els.codeInput.readOnly = locked;

  syncTestcaseLock();
  document.body.classList.toggle('busy', busy);
  document.body.classList.toggle('debugging', locked);
  updateTraceUI();
}

function setMode(mode) {
  dispatch({ type: 'SESSION_MODE', mode: mode === 'debugging' ? 'debugging' : 'editing' });
  const locked = app.mode === 'debugging';
  els.readonlyBadge.hidden = !locked;
  els.editCodeBtn.hidden = !locked;
  if (els.modeBadge) {
    els.modeBadge.textContent = locked ? 'Debugging' : 'Editing';
    els.modeBadge.className = `mode-badge ${locked ? 'debugging' : 'editing'}`;
  }
  els.editorModeHint.textContent = locked
    ? 'Code is read-only. Choose Edit Code to make changes.'
    : (app.executionMode === STANDARD
      ? 'Standard Mode runs the complete program entry point.'
      : 'Write or paste your solution.');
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
    const compare = compareStateOutput(state, runExpected());
    const hasVars = (state.scopes || []).some((scope) => scope.variables?.length);
    const resultNote = hasVars ? 'The returned value or output and final variables are shown below.' : 'The returned value or output is shown below.';
    if (compare?.ok === true) {
      els.boardTitle.textContent = 'Accepted';
      setBoardBanner('finished', 'Output matches the expected output', resultNote);
    } else if (compare?.ok === false) {
      els.boardTitle.textContent = 'Wrong Answer';
      setBoardBanner('wrong', 'Your output differs from the expected output', 'Review the expected and actual values below, then edit and run again.');
    } else if (isStandardRun() && Number.isInteger(state.exitCode) && state.exitCode !== 0) {
      els.boardTitle.textContent = 'Program exited';
      setBoardBanner('error', `Process exited with code ${state.exitCode}`, 'The exit status and output are shown below. No exception diagnostic was reported.');
    } else if (isStandardRun()) {
      els.boardTitle.textContent = 'Execution finished';
      setBoardBanner('finished', 'Program completed', `${state.exitCode == null ? '' : `Exit code ${state.exitCode}. `}${hasVars ? 'Final program variables are shown below.' : 'Standard output is shown below.'}`);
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
      'The execution stopped with a diagnostic',
      'See the execution report below for the category, original message, location and technical details.',
    );
    return;
  }

  if (state.status === 'paused') {
    const reason = state.reason === 'entry' ? 'Paused at entry'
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
function ensureRuntimeReady() {
  const meta = langMeta(app.language);
  if (!meta || !meta.adapter) {
    showToast('This language does not have a debugger engine yet.', 'error');
    return false;
  }
  if (!meta.runtime?.available) {
    showToast(`${meta.label} runtime was not found on PATH.`, 'error');
    return false;
  }
  return true;
}

function buildRunContext(tc) {
  const mode = app.executionMode;
  const standard = mode === STANDARD;
  const args = standard
    ? (Array.isArray(tc.args) ? tc.args.map(String) : parseCliArgs(tc.argsText ?? ''))
    : [];
  return {
    language: app.language,
    executionMode: mode,
    method: mode === LEETCODE ? (app.method || '') : '',
    input: mode === LEETCODE ? String(tc.input ?? '') : '',
    stdin: standard ? String(tc.stdin ?? '') : '',
    cliArgs: args,
    expected: String(tc.expected ?? ''),
    testcaseId: tc.id || '',
    testcaseName: tc.name || '',
    code: els.codeInput.value,
  };
}

function sessionRequestBody(ctx, { breakpoints = [] } = {}) {
  const body = {
    language: ctx.language,
    code: ctx.code,
    mode: ctx.executionMode,
    executionMode: ctx.executionMode,
    breakpoints,
  };
  if (ctx.executionMode === LEETCODE) {
    body.input = ctx.input;
    if (ctx.method) body.method = ctx.method;
  } else {
    body.stdin = ctx.stdin;
    body.cliArgs = ctx.cliArgs;
  }
  return body;
}

async function disposeSessionInternal() {
  const id = app.sessionId;
  dispatch({ type: 'SESSION_ID_SET', id: null });
  if (id) {
    try { await api('DELETE', `/api/sessions/${id}`, undefined, 10000); } catch { /* ignore */ }
  }
}

function endSession() {
  const id = app.sessionId;
  dispatch({ type: 'SESSION_ID_SET', id: null });
  if (id) api('DELETE', `/api/sessions/${id}`, undefined, 10000).catch(() => {});
  updateControls();
}

/** Drop the live session, snapshots, diagnostics and submission report when
    the code or input it ran on changes. A stale async response carries an old
    run token and can no longer mutate the store. */
function invalidateRun(hint = 'Input changed. Run to start a fresh session.') {
  if (app.busy || app.suggesting) return;
  const oldId = app.sessionId;
  dispatch({ type: 'SESSION_INVALIDATE' });
  if (oldId) api('DELETE', `/api/sessions/${oldId}`, undefined, 10000).catch(() => {});
  resetInspection();
  setStatusChip('idle', 'Idle');
  setSideHint(hint);
  updateControls();
}

function computeTestcaseOutcome(tc, state, ctx = app.lastRun) {
  if (!tc || !state) return null;
  const standard = ctx?.executionMode === STANDARD
    || (!ctx && app.executionMode === STANDARD);
  const expected = String(tc.expected ?? '').trim();
  let actual = null;
  if (state.status === 'finished') {
    if (standard) actual = String(state.stdout ?? '');
    else if (state.result && typeof state.result === 'object') actual = fmtValue(resultValueOf(state.result));
  } else if (state.status === 'error') {
    if (standard && state.stdout) actual = String(state.stdout);
    else if (!standard && state.result && typeof state.result === 'object') actual = fmtValue(resultValueOf(state.result));
  }
  if (state.status === 'error') {
    const diag = collectDiagnostics(state, state.error)[0];
    const category = diag?.category || inferDiagnosticCategory(state.error, state);
    const message = diag?.message || state.error?.message || 'Execution stopped with a diagnostic.';
    return {
      status: 'error',
      actual,
      message: `${category}: ${message}`,
      exitCode: Number.isInteger(state.exitCode) ? state.exitCode : null,
    };
  }
  if (state.status !== 'finished') return null;
  const exitCode = Number.isInteger(state.exitCode) ? state.exitCode : null;
  if (!expected) {
    const extra = standard && exitCode != null && exitCode !== 0 ? `Exit code ${exitCode}. ` : '';
    return {
      status: 'ran',
      actual,
      message: `${extra}No expected output was provided; comparison skipped.`,
      exitCode,
    };
  }
  const ok = normalizeCompareText(actual ?? '') === normalizeCompareText(expected);
  return {
    status: ok ? 'pass' : 'fail',
    actual,
    message: ok ? 'Matches expected output (whitespace-insensitive).' : `Expected ${expected}`,
    exitCode,
  };
}

function recordActiveTestcaseOutcome(state, ctx = app.lastRun) {
  if (!state) return;
  const tc = getActiveTestcase();
  if (!tc) return;
  if (ctx?.testcaseId && tc.id !== ctx.testcaseId) return;
  const outcome = computeTestcaseOutcome(tc, state, ctx);
  if (!outcome) return;
  dispatch({ type: 'TESTCASE_STATUS', index: app.activeTestcase, patch: outcome });
  renderTestcases();
  save();
}

async function startRun(kind = 'run') {
  if (app.busy || app.suggesting) return;
  if (!ensureRuntimeReady()) return;

  updateActiveTestcaseFromEditor();
  const tc = getActiveTestcase();
  if (!tc) { showToast('Add a test case first.', 'info'); return; }
  const ctx = buildRunContext(tc);
  const index = app.activeTestcase;
  const token = dispatch({
    type: 'SESSION_BEGIN',
    runKind: kind,
    lock: kind === 'debug',
    lastRun: ctx,
  }).session.runToken;

  if (kind === 'debug') setMode('debugging');
  else setMode('editing');
  resetInspection();
  showTestcaseNotice('');
  dispatch({
    type: 'TESTCASE_STATUS',
    index,
    patch: { status: 'running', actual: null, message: '', exitCode: null },
  });
  renderTestcases();
  setRunning(kind === 'debug' ? 'Starting debugger…' : 'Running…');
  els.boardTitle.textContent = kind === 'debug' ? 'Starting debug session' : 'Running test case';
  setBoardBanner(
    'paused',
    kind === 'debug' ? 'Preparing the debugger' : 'Executing to completion',
    kind === 'debug'
      ? 'Creating a fresh session and pausing at the real entry point.'
      : 'Running the selected test case. Breakpoints are ignored when running to completion.',
  );
  updateControls();

  const breakpoints = kind === 'debug'
    ? Array.from(currentBpSet()).sort((a, b) => a - b)
    : [];

  try {
    await serial(async () => {
      await disposeSessionInternal();
      if (token !== app.runToken) return;
      const res = await api('POST', '/api/sessions', sessionRequestBody(ctx, { breakpoints }), 70000);
      if (token !== app.runToken) {
        if (res?.sessionId) api('DELETE', `/api/sessions/${res.sessionId}`, undefined, 10000).catch(() => {});
        return;
      }
      dispatch({ type: 'SESSION_ATTACH', token, sessionId: res.sessionId, state: res.state });
      if (res.method) {
        app.method = res.method;
        app.methodByLang[app.language] = res.method;
      }
      if (Array.isArray(res.methods) && res.methods.length) applyMethods(res.methods);
      app.params = res.params || [];

      if (kind === 'debug') {
        applyState(res.state, { focus: false });
        return;
      }

      let finalState = res.state;
      let guard = 0;
      while (finalState && finalState.status === 'paused' && guard++ < 500) {
        if (token !== app.runToken) return;
        const actionRes = await api('POST', `/api/sessions/${res.sessionId}/action`, {
          action: 'resume',
        }, 60000);
        if (token !== app.runToken) return;
        finalState = actionRes.state;
      }
      if (!finalState) throw new Error('No execution state was returned by the debugger.');
      if (finalState.status === 'paused') {
        const err = new Error('Execution exceeded the run-to-completion stepping safety limit.');
        err.name = 'TimeoutError';
        err.category = DIAG.TIMEOUT;
        err.errorType = 'TimeoutError';
        err.phase = 'execution';
        throw err;
      }

      dispatch({ type: 'SESSION_TRACE_RESET' });
      dispatch({ type: 'SESSION_PUSH', token, state: finalState });
      applyState(finalState, { focus: false });
      dispatch({ type: 'SESSION_ID_SET', id: null });
      api('DELETE', `/api/sessions/${res.sessionId}`, undefined, 10000).catch(() => {});
      recordActiveTestcaseOutcome(finalState, app.lastRun);
    });
  } catch (e) {
    if (token !== app.runToken) return;
    const sid = app.sessionId;
    dispatch({ type: 'SESSION_ID_SET', id: null });
    if (sid) api('DELETE', `/api/sessions/${sid}`, undefined, 10000).catch(() => {});
    dispatch({ type: 'SESSION_FAIL', token, clearId: true, unlock: true });
    setMode('editing');
    const category = inferDiagnosticCategory(e, null);
    dispatch({
      type: 'TESTCASE_STATUS',
      index,
      patch: { status: 'error', actual: null, message: `${category}: ${e.message}`, exitCode: null },
    });
    renderTestcases();
    renderFailure(e, { during: kind === 'debug' ? 'start' : 'run' });
    showToast(e.message, 'error', 9000);
  } finally {
    if (token === app.runToken) dispatch({ type: 'SESSION_BUSY', busy: false });
    updateControls();
    save();
  }
}

async function doAction(kind, params = {}, label = 'Running…') {
  if (!app.sessionId || app.busy || app.suggesting) return;
  const token = app.runToken;
  const sessionId = app.sessionId;
  dispatch({ type: 'SESSION_ACTION_BEGIN', token });
  setRunning(label);
  updateControls();
  const timeout = kind === 'resume' ? 60000 : 30000;
  try {
    const res = await serial(() => api('POST', `/api/sessions/${sessionId}/action`, {
      action: kind,
      ...params,
    }, timeout));
    if (token !== app.runToken || app.sessionId !== sessionId) return;
    if (res.state) {
      const terminal = res.state.status === 'finished' || res.state.status === 'error';
      dispatch({ type: 'SESSION_PUSH', token, state: res.state });
      applyState(res.state, { focus: false });
      if (terminal) {
        dispatch({ type: 'SESSION_ID_SET', id: null });
        api('DELETE', `/api/sessions/${sessionId}`, undefined, 10000).catch(() => {});
        recordActiveTestcaseOutcome(res.state, app.lastRun);
      }
    }
  } catch (e) {
    if (token !== app.runToken || app.sessionId !== sessionId) return;
    dispatch({ type: 'SESSION_FAIL', token, clearId: false, unlock: false });
    renderFailure(e, { during: 'action' });
    showToast(e.message, 'error', 9000);
  } finally {
    if (token === app.runToken) dispatch({ type: 'SESSION_BUSY', busy: false });
    updateControls();
    save();
  }
}

async function stopSession() {
  if (app.busy || app.suggesting || !app.sessionId) return;
  const token = app.runToken;
  dispatch({ type: 'SESSION_BUSY', busy: true });
  updateControls();
  setRunning('Stopping…');
  try {
    await serial(disposeSessionInternal);
    if (token !== app.runToken) return;
    dispatch({ type: 'SESSION_STOPPED', token });
    // Refresh the status chip, board banner, run metadata and review controls
    // from the single stored snapshot now that the live session is closed.
    applyState(app.viewState, { history: app.historyMode });
    setSideHint('Session stopped. Use Previous and Next to review, or choose Edit Code.');
  } finally {
    if (token === app.runToken) dispatch({ type: 'SESSION_BUSY', busy: false });
    updateControls();
    save();
  }
}

async function editCode() {
  if (app.busy || app.suggesting) return;
  dispatch({ type: 'SESSION_BUSY', busy: true });
  updateControls();
  setSideHint('Ending the debug session…');
  try {
    await serial(disposeSessionInternal);
    dispatch({ type: 'SESSION_EDIT' });
    resetInspection();
    clearTestcaseStatuses();
    setMode('editing');
    setStatus('idle', 'Idle');
    setSideHint('Debug session ended. Previous execution history was cleared — edit your code, then Run again.');
    showToast('Debug session ended. You can edit your code now.', 'info', 4200);
  } finally {
    dispatch({ type: 'SESSION_BUSY', busy: false });
    updateControls();
    save();
  }
}

/* --------------------------------------------------------------------------
   local submission (all visible LeetCode test cases)
   -------------------------------------------------------------------------- */
const SUBMIT_SOURCE_LABELS = {
  official: 'Public problem example',
  generated: 'Suggested example',
  custom: 'Custom test case',
};

async function executeIsolatedCase(ctx, token) {
  const res = await api('POST', '/api/sessions', sessionRequestBody(ctx, { breakpoints: [] }), 70000);
  if (token !== app.runToken) {
    if (res?.sessionId) api('DELETE', `/api/sessions/${res.sessionId}`, undefined, 10000).catch(() => {});
    return null;
  }
  const sid = res.sessionId;
  let state = res.state;
  try {
    let guard = 0;
    while (state && state.status === 'paused' && guard++ < 500) {
      if (token !== app.runToken) return null;
      const step = await api('POST', `/api/sessions/${sid}/action`, { action: 'resume' }, 60000);
      state = step.state;
    }
    if (state && state.status === 'paused') {
      const err = new Error('Execution exceeded the submission stepping safety limit.');
      err.name = 'TimeoutError';
      err.category = DIAG.TIMEOUT;
      err.errorType = 'TimeoutError';
      err.phase = 'execution';
      throw err;
    }
    return { state, session: res };
  } finally {
    api('DELETE', `/api/sessions/${sid}`, undefined, 10000).catch(() => {});
  }
}

function renderSubmitReport() {
  const { summary, results } = getState().submit;
  if (!summary) {
    els.submitReportSection.hidden = true;
    els.submitReportBody.innerHTML = '';
    els.submitReportBadge.hidden = true;
    els.submitReportMeta.textContent = '';
    return;
  }
  els.submitReportSection.hidden = false;
  els.submitReportBadge.hidden = false;
  els.submitReportBadge.className = `result-badge ${summary.verdictKind || 'info'}`;
  els.submitReportBadge.textContent = summary.verdict;
  const counts = [
    `${summary.passed}/${summary.total} matched`,
    summary.failed ? `${summary.failed} wrong` : '',
    summary.errors ? `${summary.errors} error` : '',
    summary.missing ? `${summary.missing} missing expected` : '',
    summary.skipped ? `${summary.skipped} not run` : '',
  ].filter(Boolean);
  els.submitReportMeta.textContent = `Local evaluation (not sent to LeetCode) · ${counts.join(' · ')}`;
  els.submitReportBody.innerHTML = '';
  results.forEach((r) => {
    const row = el('div', `submit-row ${r.status}`);
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.setAttribute('aria-label', `${r.name || `Case ${r.index + 1}`}: ${r.status}. Select this test case.`);
    const jumpToCase = () => {
      if (app.busy || !app.testcases[r.index]) return;
      dispatch({ type: 'TESTCASE_SELECT', index: r.index, force: true });
      renderTestcases();
      loadActiveTestcase();
      els.testcaseInput.focus();
    };
    row.addEventListener('click', jumpToCase);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jumpToCase(); }
    });
    const head = el('div', 'submit-row-head');
    head.append(el('span', `case-src ${r.source || 'custom'}`));
    head.append(el('span', 'submit-row-name', r.name || 'Case'));
    head.append(el('span', 'submit-row-src', SUBMIT_SOURCE_LABELS[r.source] || 'Test case'));
    row.appendChild(head);
    const statusText = r.status === 'pass' ? 'Passed'
      : r.status === 'fail' ? DIAG.WRONG
        : r.status === 'error' ? (r.category || DIAG.RUNTIME)
          : r.status === 'skipped' ? 'Not run'
            : 'Missing expected output';
    const statusNode = el('span', 'submit-row-status', statusText);
    row.appendChild(statusNode);
    const detail = el('div', 'submit-row-detail');
    const bits = [];
    if (r.expected !== undefined) bits.push(`Expected: ${r.expected || '(missing — not generated)'}`);
    if (r.actual !== undefined && r.actual !== null) bits.push(`Actual: ${r.actual}`);
    if (r.message) bits.push(r.message);
    detail.textContent = bits.join('\n');
    row.appendChild(detail);
    els.submitReportBody.appendChild(row);
  });
}

async function submitAll() {
  if (app.busy || app.suggesting || app.executionMode !== LEETCODE) return;
  if (!ensureRuntimeReady()) return;
  updateActiveTestcaseFromEditor();
  const cases = app.testcases.map((tc) => ({ ...tc }));
  if (!cases.length) { showToast('Add a test case first.', 'info'); return; }

  const stateAfterBegin = dispatch({
    type: 'SESSION_BEGIN',
    runKind: 'submit',
    lock: false,
    lastRun: null,
  });
  const token = stateAfterBegin.session.runToken;
  setMode('editing');
  resetInspection();
  showTestcaseNotice('');
  const total = cases.length;
  setRunning(`Submitting 1 / ${total}…`);
  els.boardTitle.textContent = 'Running visible test cases';
  setBoardBanner('paused', 'Local submission in progress', `Evaluating ${total} visible test case${total === 1 ? '' : 's'} locally. Nothing is sent to LeetCode.`);
  updateControls();

  const results = [];
  let lastState = null;
  let lastError = null;
  let stopEarly = false;
  let stopReason = '';

  try {
    for (let i = 0; i < cases.length; i++) {
      if (token !== app.runToken) return;
      const tc = cases[i];
      if (stopEarly) {
        const skipped = {
          index: i,
          id: tc.id,
          name: tc.name,
          source: tc.source,
          status: 'skipped',
          expected: tc.expected || '',
          actual: null,
          message: stopReason,
          category: null,
        };
        results.push(skipped);
        dispatch({ type: 'SUBMIT_PROGRESS', token, result: skipped });
        dispatch({
          type: 'TESTCASE_STATUS',
          index: i,
          patch: { status: 'ran', actual: null, message: stopReason, exitCode: null },
        });
        continue;
      }

      dispatch({ type: 'TESTCASE_STATUS', index: i, patch: { status: 'running', actual: null, message: '', exitCode: null } });
      renderTestcases();
      setRunning(`Submitting ${i + 1} / ${total}…`);
      setSideHint(`Submitting case ${i + 1} of ${total}: ${tc.name}…`);
      const ctx = buildRunContext(tc);
      dispatch({ type: 'LAST_RUN_SET', lastRun: ctx });

      try {
        const executed = await executeIsolatedCase(ctx, token);
        if (!executed || token !== app.runToken) return;
        const { state } = executed;
        lastState = state;
        const outcome = computeTestcaseOutcome(tc, state, ctx) || {
          status: 'error',
          actual: null,
          message: 'No final execution state was returned.',
          exitCode: null,
        };
        const diag = state.status === 'error' ? collectDiagnostics(state, state.error)[0] : null;
        const result = {
          index: i,
          id: tc.id,
          name: tc.name,
          source: tc.source,
          status: outcome.status,
          expected: tc.expected || '',
          actual: outcome.actual,
          message: outcome.message,
          exitCode: outcome.exitCode,
          category: diag?.category || (outcome.status === 'error' ? DIAG.RUNTIME : null),
        };
        results.push(result);
        dispatch({ type: 'SUBMIT_PROGRESS', token, result });
        dispatch({
          type: 'TESTCASE_STATUS',
          index: i,
          patch: {
            status: outcome.status,
            actual: outcome.actual,
            message: outcome.message,
            exitCode: outcome.exitCode,
          },
        });
        renderTestcases();
      } catch (e) {
        if (token !== app.runToken) return;
        const category = inferDiagnosticCategory(e, null);
        const msg = e.message || 'Execution failed.';
        const result = {
          index: i,
          id: tc.id,
          name: tc.name,
          source: tc.source,
          status: 'error',
          expected: tc.expected || '',
          actual: null,
          message: `${category}: ${msg}`,
          category,
        };
        results.push(result);
        lastError = e;
        dispatch({ type: 'SUBMIT_PROGRESS', token, result });
        dispatch({
          type: 'TESTCASE_STATUS',
          index: i,
          patch: { status: 'error', actual: null, message: result.message, exitCode: null },
        });
        renderTestcases();
        if (category === DIAG.SYNTAX || category === DIAG.COMPILE || category === DIAG.DEBUGGER) {
          stopEarly = true;
          stopReason = `Not run: case ${i + 1} stopped with ${category}.`;
        }
      }
    }
    if (token !== app.runToken) return;

    let passed = 0; let failed = 0; let errors = 0; let missing = 0; let skipped = 0;
    for (const r of results) {
      if (r.status === 'pass') passed += 1;
      else if (r.status === 'fail') failed += 1;
      else if (r.status === 'error') errors += 1;
      else if (r.status === 'skipped') skipped += 1;
      else missing += 1;
    }
    const firstError = results.find((r) => r.status === 'error');
    let verdict; let verdictKind; let summaryMessage;
    if (errors > 0) {
      verdict = firstError?.category || DIAG.RUNTIME;
      verdictKind = verdict === DIAG.TIMEOUT ? 'timeout'
        : verdict === DIAG.INVALID ? 'invalid'
          : verdict === DIAG.SYNTAX || verdict === DIAG.COMPILE ? 'compile' : 'error';
      summaryMessage = `${errors} case${errors === 1 ? '' : 's'} stopped with ${verdict}. ${passed} matched, ${failed} wrong, ${missing} missing expected${skipped ? `, ${skipped} not run` : ''}.`;
    } else if (failed > 0) {
      verdict = DIAG.WRONG;
      verdictKind = 'wrong';
      summaryMessage = `${failed} case${failed === 1 ? '' : 's'} differed from expected output. ${passed} matched${missing ? `, ${missing} missing expected` : ''}.`;
    } else if (missing > 0) {
      verdict = 'Incomplete';
      verdictKind = 'warning';
      summaryMessage = `${missing} visible case${missing === 1 ? '' : 's'} have no expected output. Provide expected outputs to evaluate a verdict; ${passed} case${passed === 1 ? '' : 's'} already matched.`;
    } else if (passed === total && total > 0) {
      verdict = 'Accepted';
      verdictKind = 'accepted';
      summaryMessage = `All ${total} visible test case${total === 1 ? '' : 's'} matched their expected outputs (local check only; hidden LeetCode tests were not run).`;
    } else {
      verdict = 'Incomplete';
      verdictKind = 'warning';
      summaryMessage = 'No comparison could be completed.';
    }
    const summary = { total, passed, failed, errors, missing, skipped, verdict, verdictKind, message: summaryMessage, firstErrorCategory: firstError?.category || null };
    dispatch({ type: 'SUBMIT_END', token, state: lastState, summary });
    renderSubmitReport();

    if (lastState) {
      applyState(lastState, { focus: false });
      // applyState may have rendered the last case's own status; restore the
      // submission summary and badge so the board reflects all visible cases.
      els.statusChip.className = `status-chip ${verdictKind}`;
      els.statusChip.textContent = verdict;
      els.boardTitle.textContent = verdict === 'Accepted' ? 'Accepted'
        : verdict === DIAG.WRONG ? DIAG.WRONG
          : errors > 0 ? 'Submission failed'
            : 'Submission incomplete';
      setBoardBanner(
        verdictKind === 'accepted' ? 'finished'
          : verdictKind === 'wrong' || errors > 0 ? 'wrong'
            : 'stopped',
        `${passed} / ${total} matched expected output`,
        summaryMessage,
      );
    } else if (lastError) {
      renderFailure(lastError, { during: 'submit' });
      els.statusChip.className = `status-chip ${verdictKind}`;
      els.statusChip.textContent = verdict;
      els.boardTitle.textContent = 'Submission failed';
      setBoardBanner('error', `${errors} case${errors === 1 ? '' : 's'} stopped with ${verdict}`, summaryMessage);
    }
    renderSubmitReport();
    setSideHint(summaryMessage);
    if (verdict === 'Accepted') showToast(summaryMessage, 'success', 7000);
    else showToast(summaryMessage, verdictKind === 'warning' ? 'warning' : 'error', 8000);
  } catch (e) {
    if (token !== app.runToken) return;
    dispatch({
      type: 'SUBMIT_END',
      token,
      state: null,
      summary: {
        total,
        passed: 0, failed: 0, errors: 1, missing: 0, skipped: Math.max(0, total - 1),
        verdict: inferDiagnosticCategory(e, null),
        verdictKind: 'error',
        message: e.message || 'Submission failed.',
        firstErrorCategory: inferDiagnosticCategory(e, null),
      },
    });
    renderFailure(e, { during: 'submit' });
    renderSubmitReport();
    showToast(e.message || 'Submission failed.', 'error', 9000);
  } finally {
    if (token === app.runToken) dispatch({ type: 'SESSION_BUSY', busy: false });
    renderTestcases();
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

function isStandardRun() {
  return app.lastRun?.executionMode === STANDARD || (!app.lastRun && app.executionMode === STANDARD);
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

/** The real displayed output for a finished state: stdin/stdout for Standard
    Mode programs, the returned value for LeetCode method calls. */
function actualOutputOf(state) {
  if (!state || state.status !== 'finished') return '';
  if (isStandardRun()) return String(state.stdout ?? '');
  return fmtValue(resultValueOf(state.result));
}

/**
 * Compare a finished run with the expected value captured when it started.
 * This is a text comparison after whitespace normalization; it never invents
 * an expected output, re-orders arrays, or reinterprets the program's output.
 */
function compareStateOutput(state, expected = runExpected()) {
  if (!state || state.status !== 'finished') return null;
  const expectedText = String(expected ?? '').trim();
  if (!isStandardRun() && (!state.result || typeof state.result !== 'object')) return null;
  const actualText = actualOutputOf(state);
  if (!expectedText) return { ok: null, expected: '', actual: actualText };
  return {
    ok: normalizeCompareText(actualText) === normalizeCompareText(expectedText),
    expected: expectedText,
    actual: actualText,
  };
}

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
    const compare = compareStateOutput(state, runExpected());
    if (compare?.ok === true) return ['accepted', 'Accepted'];
    if (compare?.ok === false) return ['wrong', DIAG.WRONG];
    if (isStandardRun() && Number.isInteger(state.exitCode) && state.exitCode !== 0) {
      return ['error', `Exited · code ${state.exitCode}`];
    }
    return ['finished', 'Finished'];
  }
  if (state.status === 'error') {
    const diag = collectDiagnostics(state, state.error)[0];
    const category = diag?.category || inferDiagnosticCategory(state.error, state);
    const kind = category === DIAG.SYNTAX || category === DIAG.COMPILE ? 'compile'
      : category === DIAG.TIMEOUT ? 'timeout'
        : category === DIAG.INVALID ? 'invalid'
          : 'error';
    return [kind, category];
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
  dispatch({ type: 'VIEW_STATE_SET', state });
  if (!history) app.lastState = state;

  const [kind, label] = statusPresentation(state, { history });
  setStatusChip(kind, label);

  els.positionChip.textContent = positionText(state);
  setCurrentLine(stateLine(state), state.reason === 'exception' || state.status === 'error');

  renderScopes(state.scopes || []);
  renderStdout(state);
  renderResult(state, { history });
  renderError(asErrorObject(state.error), state, { history });
  updateExpectedMatch(state);
  updateRunMeta(state);
  renderBoardStatus(state, { history });
  updateSideHintForState(state);
  updateControls();

  if (!history && state.status === 'paused') {
    // Keep the current snapshot (banner + variables) in view while stepping.
    // A stale downward scroll position can otherwise leave the last paused
    // snapshot apparently missing above the fold. Exception/error reveals
    // below are scheduled in rAF and still run after this reset.
    els.boardBody.scrollTop = 0;
  }

  if (!history && (state.status === 'finished' || state.status === 'error')) {
    // Always bring the terminal section into view: the diagnostic for errors,
    // stderr when a finished program wrote to it (otherwise it sits below the
    // fold under Result/Stdout), and the result otherwise.
    const terminalTarget = state.status === 'error'
      ? els.errorBlock
      : (els.stderrSection && !els.stderrSection.hidden ? els.stderrSection : els.resultSection);
    revealBoardSection(terminalTarget);
  }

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
    const reason = s.reason === 'entry' ? 'at entry'
      : s.reason === 'breakpoint' ? 'on a breakpoint'
        : s.reason === 'exception' ? 'on an exception'
          : 'after stepping';
    setSideHint(`Paused ${reason}${s.line ? ` at line ${s.line}` : ''}.${isStandardRun() ? ' Stdin and stdout are separate.' : ''}`);
  } else if (s.status === 'finished') {
    const compare = compareStateOutput(s, runExpected());
    if (compare?.ok === true) setSideHint('Accepted: output matches the expected output.');
    else if (compare?.ok === false) setSideHint('Wrong Answer: output differs from the expected output.');
    else if (isStandardRun() && Number.isInteger(s.exitCode) && s.exitCode !== 0) {
      setSideHint(`Program exited with code ${s.exitCode}. Review stdout, stderr and the exit status.`);
    } else setSideHint(`Finished${s.elapsedMs != null ? ` in ${fmtMs(s.elapsedMs)}` : ''}${isStandardRun() && s.exitCode != null ? ` · exit code ${s.exitCode}` : ''}.`);
  } else if (s.status === 'error') {
    const diag = collectDiagnostics(s, s.error)[0];
    setSideHint(diag ? `${diag.category}${diag.line ? ` at line ${diag.line}` : ''}. Review the diagnostic below.` : 'The program stopped with an error.');
  }
}

function updateRunMeta(s) {
  if (app.stopped) {
    els.runMeta.textContent = 'Session stopped';
  } else if (s.status === 'finished') {
    const compare = compareStateOutput(s, runExpected());
    const outcome = compare?.ok === true ? 'accepted' : compare?.ok === false ? 'wrong answer' : 'finished';
    els.runMeta.textContent = `${outcome}${s.elapsedMs != null ? ` · ${fmtMs(s.elapsedMs)}` : ''}${s.exitCode != null ? ` · exit ${s.exitCode}` : ''}`;
  } else if (s.status === 'error') {
    const diag = collectDiagnostics(s, s.error)[0];
    els.runMeta.textContent = `stopped${diag?.category ? ` · ${diag.category}` : ''}${s.elapsedMs != null ? ` · ${fmtMs(s.elapsedMs)}` : ''}${s.exitCode != null ? ` · exit ${s.exitCode}` : ''}`;
  } else if (s.status === 'paused') {
    els.runMeta.textContent = `paused${s.elapsedMs != null ? ` · ${fmtMs(s.elapsedMs)}` : ''}`;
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
    // In the stacked layout the board body itself does not scroll; bring the
    // section into the page viewport instead.
    if (isStackedLayout()) {
      node.scrollIntoView({ block: 'start', behavior: 'auto' });
      return;
    }
    const bodyRect = els.boardBody.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    if (rect.top >= bodyRect.top + 8 && rect.bottom <= bodyRect.bottom - 8) return;
    const target = els.boardBody.scrollTop + rect.top - bodyRect.top - 1;
    // Terminal reveals must land immediately and reliably; a smooth scroll
    // can be interrupted by the next render and leave the final snapshot
    // apparently missing below the fold.
    els.boardBody.scrollTo({ top: Math.max(0, target), behavior: 'auto' });
  });
}

function phaseLabel(phase) {
  return {
    compile: 'compile phase',
    runtime: 'runtime phase',
    load: 'load phase',
    construct: 'setup phase',
    resolve: 'setup phase',
    start: 'startup',
    debugger: 'debugger',
    input: 'input validation',
    execution: 'execution',
    action: 'debug action',
  }[String(phase || '').toLowerCase()] || '';
}

function asErrorObject(value) {
  if (!value) return null;
  if (typeof value === 'string') return { message: value };
  return typeof value === 'object' ? value : null;
}

/** Choose one of TRACE's exact diagnostic categories from structured data,
    using documented runtime evidence only. No location or category is invented. */
function inferDiagnosticCategory(error, state, fallbackPhase) {
  const e = asErrorObject(error) || {};
  const sErr = asErrorObject(state?.error) || {};
  const candidates = [
    e.category, e.diagnostic?.category, e.payload?.category,
    state?.category, state?.diagnostic?.category, sErr.category, sErr.diagnostic?.category,
  ];
  for (const cat of candidates) {
    if (typeof cat === 'string' && DIAG_CATEGORY_SET.has(cat) && cat !== DIAG.WRONG) return cat;
  }
  const phase = String(fallbackPhase || e.phase || sErr.phase || '').toLowerCase();
  const type = String(e.errorType || e.type || sErr.type || sErr.name || '');
  const name = String(e.name || '');
  const message = String(e.message || sErr.message || '');
  if (name === 'TimeoutError' || /did not respond in time|timed out|execution deadline|safety limit/i.test(message)) {
    return DIAG.TIMEOUT;
  }
  if (/^(?:SyntaxError|IndentationError|TabError)$/.test(type)
    || (phase === 'compile' && /SyntaxError|IndentationError|TabError/.test(message))) {
    return DIAG.SYNTAX;
  }
  if (phase === 'compile' || /Compilation failed|javac|compiler output/i.test(message)) {
    return DIAG.COMPILE;
  }
  if (phase === 'input' || /^Testcase:|Invalid input|Unknown language|No conventional|entry point|design-problem testcases/i.test(message)) {
    return DIAG.INVALID;
  }
  if (state?.status === 'paused' && state?.reason === 'exception') return DIAG.RUNTIME;
  if (phase === 'runtime' || sErr.message) return DIAG.RUNTIME;
  if (e.status >= 500 || phase === 'start' || phase === 'debugger' || phase === 'action') return DIAG.DEBUGGER;
  if (e.status === 400) return DIAG.INVALID;
  return DIAG.DEBUGGER;
}

function normalizeDiagnostic(raw, error = null, state = null) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const err = asErrorObject(error) || {};
  const sErr = asErrorObject(state?.error) || {};
  const category = (typeof d.category === 'string' && DIAG_CATEGORY_SET.has(d.category) && d.category !== DIAG.WRONG)
    ? d.category
    : inferDiagnosticCategory({
      ...err,
      errorType: d.errorType || err.errorType,
      message: d.message || err.message,
      phase: d.phase || err.phase,
    }, state, d.phase || err.phase);
  const pickInt = (...vals) => {
    for (const v of vals) if (Number.isInteger(v)) return v;
    return null;
  };
  const lineRaw = pickInt(d.line, err.line, sErr.line);
  const colRaw = pickInt(d.column, err.column, sErr.column);
  const endLineRaw = pickInt(d.endLine, err.endLine, sErr.endLine);
  const endColRaw = pickInt(d.endColumn, err.endColumn, sErr.endColumn);
  const originRaw = d.origin || err.origin || sErr.origin || null;
  const origin = originRaw === 'generated' || originRaw === 'unknown' || originRaw === 'user' ? originRaw : null;
  return {
    category,
    errorType: d.errorType || d.type || err.errorType || err.type || sErr.type || sErr.errorType || sErr.name || null,
    message: String(d.message || err.message || sErr.message || ''),
    file: d.file || err.file || sErr.file || null,
    line: lineRaw != null && lineRaw > 0 ? lineRaw : null,
    column: colRaw != null && colRaw >= 0 ? colRaw : null,
    endLine: endLineRaw != null && endLineRaw > 0 ? endLineRaw : null,
    endColumn: endColRaw != null && endColRaw >= 0 ? endColRaw : null,
    origin,
    sourceExcerpt: d.sourceExcerpt ?? err.sourceExcerpt ?? sErr.sourceExcerpt ?? null,
    code: d.code ?? err.code ?? sErr.code ?? null,
    details: d.details ?? err.details ?? sErr.details ?? null,
    stackTrace: d.stackTrace ?? err.stackTrace ?? sErr.stackTrace ?? sErr.traceback ?? err.traceback ?? null,
    phase: d.phase || err.phase || sErr.phase || null,
  };
}

/** Return every structured diagnostic for a state or thrown request error. */
function collectDiagnostics(state, error = null) {
  const e = asErrorObject(error);
  const sErr = asErrorObject(state?.error);
  const arrays = [
    state?.diagnostics,
    e?.diagnostics,
    sErr?.diagnostics,
    e?.payload?.diagnostics,
  ];
  for (const arr of arrays) {
    if (Array.isArray(arr) && arr.length) {
      return arr.filter((d) => d && typeof d === 'object').map((d) => normalizeDiagnostic(d, e, state));
    }
  }
  const singles = [
    state?.diagnostic,
    sErr?.diagnostic,
    e?.diagnostic,
    e?.payload?.diagnostic,
  ];
  for (const single of singles) {
    if (single && typeof single === 'object') return [normalizeDiagnostic(single, e, state)];
  }
  const hasError = !!e?.message || !!e?.name || !!e?.category || !!sErr?.message || !!sErr?.type || !!sErr?.name
    || state?.status === 'error' || (state?.status === 'paused' && state?.reason === 'exception');
  if (hasError) {
    const fallbackError = e || sErr;
    if (fallbackError && (fallbackError.message || fallbackError.type || fallbackError.name || fallbackError.category)) {
      return [normalizeDiagnostic({}, fallbackError, state)];
    }
  }
  return [];
}

function diagnosticToneFor(category) {
  if (category === DIAG.TIMEOUT) return { kind: 'timeout', tone: 'warning' };
  if (category === DIAG.INVALID) return { kind: 'invalid', tone: 'warning' };
  if (category === DIAG.SYNTAX || category === DIAG.COMPILE) return { kind: 'compile', tone: 'error' };
  if (category === DIAG.RUNTIME) return { kind: 'error', tone: 'error' };
  return { kind: 'error', tone: 'error' };
}

function explainForCategory(category, diag, ctx) {
  const pausedOnException = ctx?.state?.status === 'paused' && ctx?.state?.reason === 'exception';
  if (pausedOnException && category === DIAG.RUNTIME) {
    return 'The program is paused on an exception. Continue stepping to see whether your code handles it.';
  }
  switch (category) {
    case DIAG.SYNTAX:
      return 'The source could not be parsed, so no program ran. The original parser message is preserved below.';
    case DIAG.COMPILE:
      return 'The compiler rejected the code before it could execute. The original compiler message is preserved below.';
    case DIAG.RUNTIME:
      return explainException(
        { type: diag.errorType || ctx?.error?.type || '', message: diag.message },
        'The program raised an exception at runtime. Review the original message, source location and stack trace when available.',
      );
    case DIAG.INVALID:
      return 'TRACE could not use the current input or start the requested entry point, so no executable program was started. The original message is preserved below.';
    case DIAG.TIMEOUT:
      return 'The program did not respond within the debugger execution deadline. It may be stuck in an infinite loop, a very long computation, or a blocking operation.';
    case DIAG.DEBUGGER:
      return 'The local debugger reported an internal failure while starting or handling this action. This is not a verdict on your algorithm.';
    default:
      return 'The execution stopped with a diagnostic. The original message is preserved below.';
  }
}

function hintForCategory(category, diag, ctx) {
  if (category === DIAG.SYNTAX || category === DIAG.COMPILE) {
    return diag.line
      ? 'Fix the reported source location, then run again.'
      : 'This engine response did not include a source location. Check the original message and the file before running again.';
  }
  if (category === DIAG.INVALID) {
    return 'Check the test case input format and the program or method entry point, then run again.';
  }
  if (category === DIAG.TIMEOUT) {
    return 'Check loop conditions and blocking calls. Stop the active session if one is still open.';
  }
  if (category === DIAG.DEBUGGER) {
    return 'The code was not judged wrong by this message. Review the technical details, then restart the action.';
  }
  if (ctx?.state?.status === 'paused' && ctx?.state?.reason === 'exception') {
    return 'Use Next or the Right arrow to step and see whether the exception is caught.';
  }
  return '';
}

function locationText(diag) {
  if (!diag || (!diag.file && !diag.line && diag.column == null)) return '';
  let text = '';
  if (diag.file) {
    text = diag.file;
    if (diag.line != null) text += `:${diag.line}`;
    if (diag.line != null && diag.column != null) text += `:${diag.column}`;
  } else {
    if (diag.line != null) text = `line ${diag.line}`;
    if (diag.column != null) text += `${text ? ', ' : ''}column ${diag.column}`;
  }
  return text;
}

let activeErrorContext = null;

function buildDiagnosticInfo(diag, ctx, index, count) {
  const category = diag.category || inferDiagnosticCategory(ctx?.error, ctx?.state);
  const { kind, tone } = diagnosticToneFor(category);
  const metaBits = [];
  if (ctx?.history && app.historyMode) metaBits.push('recorded snapshot');
  if (ctx?.during === 'start') metaBits.push('startup');
  else if (ctx?.during === 'run') metaBits.push('run');
  else if (ctx?.during === 'action') metaBits.push('debug action');
  else if (ctx?.during === 'submit') metaBits.push('local submission');
  if (diag.phase) {
    const phase = phaseLabel(diag.phase);
    if (phase) metaBits.push(phase);
  }
  if (ctx?.state?.status === 'paused' && ctx?.state?.reason === 'exception') metaBits.push('paused on exception');
  if (ctx?.metaText) metaBits.push(ctx.metaText);

  const loc = locationText(diag);
  const originText = diag.origin === 'generated'
    ? 'Generated wrapper location — not user code'
    : diag.origin === 'unknown'
      ? 'Source location origin unknown'
      : '';
  const linePrefix = diag.line != null
    ? `line ${diag.line}${diag.column != null ? `, column ${diag.column}` : ''}`
    : '';
  const sourceText = diag.sourceExcerpt
    ? `${linePrefix ? `${linePrefix}\n` : ''}${diag.sourceExcerpt}`
    : '';
  const detailBits = [];
  if (diag.code) detailBits.push(`Code: ${diag.code}`);
  if (diag.details) detailBits.push(String(diag.details));
  const detailText = detailBits.join('\n');
  const stackText = diag.stackTrace ? String(diag.stackTrace) : '';

  return {
    label: category,
    kind,
    tone,
    explain: explainForCategory(category, diag, ctx),
    hint: hintForCategory(category, diag, ctx),
    message: diag.message || 'No message was provided by the runtime.',
    meta: metaBits.join(' · '),
    context: ctx?.contextText || '',
    diag,
    locationText: loc || 'Location not reported by the runtime',
    locationMissing: !loc,
    originText,
    sourceText,
    errorTypeText: `Type: ${diag.errorType || 'not reported'}`,
    details: detailText,
    detailsLabel: category === DIAG.COMPILE ? 'Compiler output' : 'Technical details',
    stackTrace: stackText,
    diagIndex: index,
    diagCount: count,
  };
}

function renderErrorPanel(info) {
  if (!info) {
    els.errorBlock.hidden = true;
    els.errorBlock.dataset.tone = '';
    els.errorBadge.hidden = true;
    els.errorBadge.textContent = '';
    els.errorExplain.textContent = '';
    els.errorExplain.hidden = true;
    els.errorContext.hidden = true;
    els.errorContext.textContent = '';
    els.errorHint.hidden = true;
    els.errorHint.textContent = '';
    els.errorMessage.textContent = '';
    els.errorMeta.textContent = '';
    els.errorDetails.hidden = true;
    els.errorDetails.open = false;
    els.errorDetailsSummary.textContent = 'Technical details';
    els.errorTrace.textContent = '';
    els.errorStackDetails.hidden = true;
    els.errorStackDetails.open = false;
    els.errorStack.textContent = '';
    els.diagSummary.hidden = true;
    els.diagNav.hidden = true;
    els.diagSource.hidden = true;
    els.diagType.textContent = '';
    els.diagLocation.textContent = '';
    els.diagLocation.className = 'diag-chip location missing';
    els.diagOrigin.hidden = true;
    els.diagOrigin.textContent = '';
    els.diagCount.textContent = '';
    els.diagSource.textContent = '';
    return;
  }

  els.errorBlock.hidden = false;
  els.errorBlock.dataset.tone = info.tone || 'error';
  els.errorBadge.hidden = false;
  els.errorBadge.className = `result-badge ${info.kind || info.tone || 'error'}`;
  els.errorBadge.textContent = info.label || 'Error';
  els.errorExplain.textContent = info.explain || '';
  els.errorExplain.hidden = !info.explain;
  els.errorMeta.textContent = info.meta || '';

  els.diagSummary.hidden = false;
  els.diagType.textContent = info.errorTypeText;
  els.diagType.title = 'Exception or error type reported by the engine (or not reported)';
  els.diagLocation.textContent = info.locationText;
  els.diagLocation.className = `diag-chip location${info.locationMissing ? ' missing' : ''}`;
  els.diagOrigin.hidden = !info.originText;
  els.diagOrigin.textContent = info.originText || '';
  els.diagNav.hidden = !(info.diagCount > 1);
  if (info.diagCount > 1) {
    els.diagCount.textContent = `${info.diagIndex + 1} of ${info.diagCount}`;
    els.diagPrev.disabled = info.diagIndex <= 0;
    els.diagNext.disabled = info.diagIndex >= info.diagCount - 1;
  }
  els.diagSource.hidden = !info.sourceText;
  els.diagSource.textContent = info.sourceText || '';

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

  const stack = String(info.stackTrace || '').trim();
  if (stack) {
    els.errorStackDetails.hidden = false;
    els.errorStackDetails.open = false;
    els.errorStack.textContent = stack;
  } else {
    els.errorStackDetails.hidden = true;
    els.errorStackDetails.open = false;
    els.errorStack.textContent = '';
  }

  if (!app.historyMode) revealBoardSection(els.errorBlock);
}

function renderFromDiagnostics() {
  const items = app.activeDiagnostics;
  const diag = currentDiagnostic();
  if (!diag || !activeErrorContext) {
    renderErrorPanel(null);
    return null;
  }
  const info = buildDiagnosticInfo(diag, activeErrorContext, app.diagIndex, items.length);
  renderErrorPanel(info);
  return diag;
}

function selectDiagnostic(index) {
  const count = app.activeDiagnostics.length;
  if (count <= 1) return;
  const next = Math.max(0, Math.min(index, count - 1));
  if (next === app.diagIndex) return;
  dispatch({ type: 'DIAGNOSTIC_SELECT', index: next });
  renderGutter();
  applyDiagnosticHighlight();
  const diag = renderFromDiagnostics();
  if (diag && diag.line) {
    revealLine(diag.line);
    syncScroll({ immediate: true });
  }
}

function currentTestcaseContext() {
  const run = app.lastRun;
  const tc = getActiveTestcase();
  const name = run?.testcaseName || tc?.name;
  const mode = run?.executionMode || app.executionMode;
  let input = '';
  if (mode === STANDARD) {
    const stdin = run?.stdin ?? tc?.stdin ?? '';
    const args = run?.cliArgs ?? tc?.args ?? [];
    const bits = [];
    if (stdin) bits.push(`stdin: ${stdin}`);
    if (args.length) bits.push(`CLI args: ${args.join(' ')}`);
    input = bits.join('\n');
  } else {
    input = run?.input ?? tc?.input ?? els.testcaseInput.value;
  }
  return { name, input };
}

function renderFailure(error, { during = 'start' } = {}) {
  const errObj = asErrorObject(error) || { message: 'The operation could not be completed.' };
  const ctx = {
    source: 'failure',
    error: errObj,
    state: null,
    during,
    history: false,
    metaText: during === 'start' ? 'no session started'
      : during === 'action' ? 'action failed'
        : during === 'submit' ? 'local submission' : '',
  };
  const diags = collectDiagnostics(null, errObj);
  dispatch({ type: 'DIAGNOSTICS_SET', items: diags, activeIndex: 0 });
  const { name, input } = currentTestcaseContext();
  if (diags[0]?.category === DIAG.INVALID) {
    ctx.contextText = [name ? `Test case: ${name}` : '', input ? `Input: ${input}` : ''].filter(Boolean).join('\n');
  }
  activeErrorContext = diags.length ? ctx : null;
  renderGutter();
  applyDiagnosticHighlight();

  const primary = diags[0];
  const category = primary?.category || inferDiagnosticCategory(errObj, null);
  const { kind } = diagnosticToneFor(category);
  setStatusChip(kind, category);
  const emptyMessage = during === 'submit'
    ? 'No final snapshot. The local submission did not finish.'
    : during === 'start'
      ? 'No program ran. The session did not start.'
      : during === 'action'
        ? 'No return value was captured for this action.'
        : 'No final snapshot. The run did not finish.';
  const meta = during === 'start' ? 'No session started'
    : during === 'action' ? 'Action failed'
      : during === 'submit' ? 'Local submission' : 'Run failed';
  setResultEmpty(emptyMessage, meta);

  if (during === 'action') {
    els.boardTitle.textContent = 'Execution interrupted';
    setBoardBanner('error', 'The debugger reported a failure', 'The previous snapshot, if any, remains available for review.');
    els.runMeta.textContent = 'Action failed';
  } else if (during === 'submit') {
    els.boardTitle.textContent = 'Submission failed';
    setBoardBanner('error', category, primary?.message || errObj.message || 'See the diagnostic below.');
    els.runMeta.textContent = 'Local submission failed';
  } else {
    els.boardTitle.textContent = during === 'start' ? 'Could not start' : 'Execution failed';
    setBoardBanner('error', category, primary?.message || errObj.message || 'See the diagnostic below.');
    els.runMeta.textContent = during === 'start' ? 'Session did not start' : 'Run failed';
  }
  renderFromDiagnostics();
  const hint = {
    start: 'The debug session did not start. Review the diagnostic, then try again.',
    action: 'The debugger action failed. Stop the active session or edit code.',
    run: 'The run failed. Review the diagnostic, fix the code or input, then run again.',
    submit: 'The local submission failed. Review the diagnostic and visible test cases.',
  }[during] || 'Review the diagnostic.';
  setSideHint(hint);
}

/* --------------------------------------------------------------------------
   variables
   -------------------------------------------------------------------------- */
let renderedVariableValues = null;

function variableSnapshot(scopes) {
  const values = new Map();
  for (const scope of scopes || []) {
    for (const variable of scope.variables || []) {
      const key = `${scope.name || 'Scope'}\u0000${variable.name ?? ''}`;
      values.set(key, `${variable.kind || ''}\u0000${variable.value ?? ''}\u0000${variable.ref ?? ''}`);
    }
  }
  return values;
}

function renderScopes(scopes) {
  const previousValues = renderedVariableValues;
  const currentValues = variableSnapshot(scopes);
  els.scopes.innerHTML = '';
  const total = scopes.reduce((n, s) => n + (s.variables?.length || 0), 0);
  els.variablesEmpty.hidden = total > 0;
  const scopeCount = scopes.filter((s) => s.variables?.length).length;
  els.scopeSummary.textContent = total
    ? `${total} value${total === 1 ? '' : 's'} · ${scopeCount} scope${scopeCount === 1 ? '' : 's'}`
    : 'No values recorded';
  if (!total) {
    renderedVariableValues = currentValues;
    return;
  }

  const scopeFrag = document.createDocumentFragment();
  for (const scope of scopes) {
    if (!scope.variables || !scope.variables.length) continue;
    const box = el('div', 'scope');
    const head = el('div', 'scope-head');
    head.appendChild(el('span', null, scope.name || 'Scope'));
    head.appendChild(el('span', 'scope-count', `${scope.variables.length}`));
    box.appendChild(head);
    const body = el('div', 'scope-body');
    for (const v of scope.variables) {
      const key = `${scope.name || 'Scope'}\u0000${v.name ?? ''}`;
      const oldValue = previousValues?.get(key);
      const change = oldValue == null ? (previousValues ? 'new' : '')
        : oldValue !== currentValues.get(key) ? 'changed' : '';
      body.appendChild(makeVarNode(v, 0, { change }));
    }
    box.appendChild(body);
    scopeFrag.appendChild(box);
  }
  els.scopes.appendChild(scopeFrag);
  renderedVariableValues = currentValues;
}

function makeVarNode(v, depth, presentation = {}) {
  const wrap = el('div', `var-node${presentation.change ? ` is-${presentation.change}` : ''}${presentation.collectionCell ? ' collection-cell' : ''}`);
  const hasChildren = !!(v.expandable || v.ref || (v.children && v.children.length));
  const row = el('div', 'var-row' + (hasChildren ? ' expandable' : ''));
  if (depth && !presentation.collectionCell) row.style.paddingLeft = `${5 + depth * 13}px`;

  row.appendChild(el('span', 'chev', hasChildren ? '▶' : ''));
  row.appendChild(el('span', 'var-name', v.name ?? ''));
  row.appendChild(el('span', 'var-link', '→'));
  const valueNode = el('span', `var-value kind-${v.kind || 'object'}`, v.value ?? '');
  valueNode.title = `${v.name ?? ''} = ${v.value ?? ''}`;
  row.appendChild(valueNode);
  if (v.ref) {
    const reference = el('span', 'var-reference', 'ref');
    reference.title = 'Expandable object reference';
    row.appendChild(reference);
  }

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
    const indexed = v.kind === 'collection' && children.every((child) => /^\[?\d+\]?$/.test(String(child.name ?? '')));
    if (indexed) host.classList.add('collection-grid');
    for (const child of children) host.appendChild(makeVarNode(child, depth + 1, { collectionCell: indexed }));
  });

  return wrap;
}

/* --------------------------------------------------------------------------
   output
   -------------------------------------------------------------------------- */
function renderStdout(state) {
  const text = state?.stdout || '';
  const has = text.length > 0;
  els.stdout.textContent = has ? text : 'No stdout output yet.';
  els.stdout.classList.toggle('placeholder', !has);
  const stderr = String(state?.stderr || '');
  els.stderrSection.hidden = !stderr.length;
  if (stderr.length) {
    els.stderr.textContent = stderr;
    els.stderrMeta.textContent = `${stderr.length} char${stderr.length === 1 ? '' : 's'}`;
  } else {
    els.stderr.textContent = '';
    els.stderrMeta.textContent = '';
  }
  const bits = [];
  if (has) bits.push(`${text.length} char${text.length === 1 ? '' : 's'}`);
  if (state && state.status === 'finished' && state.exitCode != null) bits.push(`exit code ${state.exitCode}`);
  els.stdoutMeta.textContent = bits.join(' · ');
}

function renderResult(state, { history = false } = {}) {
  const standard = isStandardRun();
  const snapshotNote = history && app.historyMode ? 'recorded snapshot' : '';
  const result = state?.result;
  const finishedStandard = standard && state?.status === 'finished';

  if (!state || (!finishedStandard && (!result || typeof result !== 'object'))) {
    let message = 'Shown when execution finishes.';
    if (history && app.historyMode) message = 'No return value in this snapshot.';
    else if (state?.status === 'error') message = 'No return value. Execution stopped with an error.';
    else if (state?.status === 'paused') message = 'No return value yet in this snapshot.';
    else if (state?.status === 'finished' && standard) message = 'Program finished without stdout.';
    setResultEmpty(message, snapshotNote);
    return;
  }

  const actual = standard ? String(state.stdout ?? '') : fmtValue(resultValueOf(result));
  const compare = state?.status === 'finished' ? compareStateOutput(state, runExpected()) : null;
  const metaPrefix = snapshotNote ? `${snapshotNote} · ` : '';
  const label = standard ? 'stdout' : 'return value';
  const exitSuffix = standard && state?.exitCode != null ? ` · exit code ${state.exitCode}` : '';

  if (compare?.ok === false) {
    const { name, input } = currentTestcaseContext();
    els.resultSection.dataset.tone = 'wrong';
    els.resultValue.hidden = true;
    els.resultMeta.textContent = `${metaPrefix}${label} · compare${exitSuffix}`;
    setResultBadge(DIAG.WRONG, 'wrong');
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
  els.resultValue.textContent = standard && actual === '' ? '(no stdout output)' : actual;
  els.resultValue.className = standard && actual === '' ? 'result-value empty' : 'result-value';
  els.resultCompare.hidden = true;
  els.resultMeta.textContent = `${metaPrefix}${label}${exitSuffix}`;

  if (compare?.ok === true) {
    els.resultSection.dataset.tone = 'accepted';
    setResultBadge('Accepted', 'accepted');
  } else if (state?.status === 'finished') {
    if (standard && Number.isInteger(state.exitCode) && state.exitCode !== 0) {
      els.resultSection.dataset.tone = 'error';
      setResultBadge(`Exit code ${state.exitCode}`, 'error');
    } else {
      els.resultSection.dataset.tone = 'finished';
      setResultBadge('Finished', 'finished');
    }
  } else {
    els.resultSection.dataset.tone = 'idle';
    setResultBadge('', '');
  }

  if (!history && state?.status === 'finished') revealBoardSection(els.resultSection);
}

function renderError(error, state, { history = false } = {}) {
  const ctx = {
    source: 'state',
    error: asErrorObject(error),
    state,
    history,
    during: null,
  };
  const diags = collectDiagnostics(state, asErrorObject(error));
  dispatch({ type: 'DIAGNOSTICS_SET', items: diags, activeIndex: 0 });
  activeErrorContext = diags.length ? ctx : null;
  renderGutter();
  applyDiagnosticHighlight();
  if (!diags.length) {
    renderErrorPanel(null);
    return;
  }
  renderFromDiagnostics();
}

function updateExpectedMatch(state) {
  if (!runExpected() || !state || state.status !== 'finished') {
    els.expectedMatch.hidden = true;
    return;
  }
  const compare = compareStateOutput(state, runExpected());
  if (!compare || compare.ok === null) {
    els.expectedMatch.hidden = true;
    return;
  }
  els.expectedMatch.hidden = false;
  els.expectedMatch.className = `match-badge ${compare.ok ? 'ok' : 'bad'}`;
  els.expectedMatch.textContent = compare.ok ? 'matches' : 'differs';
}

function resetInspection() {
  dispatch({ type: 'VIEW_STATE_SET', state: null });
  renderScopes([]);
  renderStdout(null);
  renderResult(null);
  els.expectedMatch.hidden = true;
  els.runMeta.textContent = 'Not started';
  els.positionChip.textContent = '—';
  setCurrentLine(null);
  app.lastState = null;
  renderError(null, null);
  renderSubmitReport();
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

function applyModeUI() {
  const standard = app.executionMode === STANDARD;
  els.argsField.hidden = standard;
  els.stdinField.hidden = !standard;
  els.cliArgsField.hidden = !standard;
  updateArgsHint();
  updateControls();
}

function switchExecutionMode(next) {
  const mode = next === STANDARD ? STANDARD : LEETCODE;
  if (mode === app.executionMode) return;
  if (app.busy || app.suggesting || app.mode === 'debugging') {
    if (els.modeSelect) els.modeSelect.value = app.executionMode;
    return;
  }
  const oldId = app.sessionId;
  if (oldId) api('DELETE', `/api/sessions/${oldId}`, undefined, 10000).catch(() => {});
  dispatch({ type: 'EXECUTION_MODE_SET', mode });
  if (!app.testcases.length) {
    dispatch({ type: 'TESTCASE_SET', items: defaultTestcasesForMode(mode), active: 0 });
  }
  resetInspection();
  setMode('editing');
  setStatus('idle', 'Idle');
  applyModeUI();
  renderTestcases();
  loadActiveTestcase();
  showTestcaseNotice('');
  setSideHint(mode === STANDARD
    ? 'Standard Mode runs the complete program entry point with optional stdin and CLI arguments.'
    : 'LeetCode Mode runs the selected method on the active test case.');
  updateExpected();
  scheduleEditorRender();
  refreshMethods({ quiet: true });
  save();
}

function changeLanguage(next) {
  if (app.busy || app.suggesting || app.mode === 'debugging') return;
  if (!next || next === app.language) return;
  const meta = langMeta(next);
  if (!meta || !meta.adapter || !meta.runtime?.available) {
    els.languageSelect.value = app.language;
    showToast('That language does not have an available debugger engine.', 'error');
    return;
  }
  app.codeByLang[app.language] = els.codeInput.value;
  const oldId = app.sessionId;
  if (oldId) api('DELETE', `/api/sessions/${oldId}`, undefined, 10000).catch(() => {});
  dispatch({ type: 'SESSION_INVALIDATE' });
  clearTestcaseStatuses();
  showTestcaseNotice('');

  app.language = next;
  els.languageSelect.value = next;
  app.method = app.methodByLang[next] || '';

  loadLanguageCode(next);
  updateFileName();
  updateEngineInfo();
  updateBpCount();
  resetInspection();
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
  else updateExpectedMatch(null);
}

/* --------------------------------------------------------------------------
   initialization
   -------------------------------------------------------------------------- */
function isEditableForArrowStepping(target) {
  if (!(target instanceof Element)) return false;
  return !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="separator"]');
}

function handleTestcaseFieldEdit(hint) {
  if (app.mode === 'debugging' || app.busy || app.suggesting) return;
  updateActiveTestcaseFromEditor();
  els.expectedMatch.hidden = true;
  clearTestcaseStatuses();
  updateExpected();
  const hadSession = !!(app.sessionId || app.trace.length || getState().submit.summary || app.lastRun);
  if (hadSession) invalidateRun(hint);
  else setSideHint(hint);
  saveSoon();
}

function bindEvents() {
  initPaneSplitter();

  els.codeInput.addEventListener('input', onCodeInput);
  els.codeInput.addEventListener('scroll', () => syncScroll(), { passive: true });
  els.codeInput.addEventListener('keydown', onCodeKeydown);
  const toggleFind = (open = true) => {
    els.editorFind.hidden = !open;
    els.findToggle.setAttribute('aria-expanded', String(open));
    if (open) { els.findInput.focus(); els.findInput.select(); }
    else els.codeInput.focus();
  };
  const findNext = () => {
    const query = els.findInput.value;
    if (!query) return;
    const source = els.codeInput.value;
    const from = els.codeInput.selectionEnd;
    const index = source.indexOf(query, from >= source.length ? 0 : from);
    if (index < 0) { showToast('No more matches.', 'info'); return; }
    els.codeInput.focus();
    els.codeInput.setSelectionRange(index, index + query.length);
    syncScroll({ immediate: true });
  };
  els.findToggle.addEventListener('click', () => toggleFind(els.editorFind.hidden));
  els.findClose.addEventListener('click', () => toggleFind(false));
  els.findNextBtn.addEventListener('click', findNext);
  els.findInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findNext(); } });
  els.replaceBtn.addEventListener('click', () => {
    const query = els.findInput.value;
    const start = els.codeInput.selectionStart;
    const end = els.codeInput.selectionEnd;
    if (query && els.codeInput.value.slice(start, end) === query) {
      replaceEditorRange(start, end, els.replaceInput.value);
      findNext();
    } else findNext();
  });
  els.replaceAllBtn.addEventListener('click', () => {
    const query = els.findInput.value;
    if (!query) return;
    const source = els.codeInput.value;
    const replacement = source.split(query).join(els.replaceInput.value);
    if (source !== replacement) replaceEditorRange(0, source.length, replacement);
    showToast(`Replaced ${source.split(query).length - 1} match(es).`, 'info');
  });

  els.gutter.addEventListener('click', (e) => {
    const row = e.target.closest('.gutter-line');
    if (!row) return;
    toggleBreakpoint(Number(row.dataset.line));
  });

  els.languageSelect.addEventListener('change', () => changeLanguage(els.languageSelect.value));
  if (els.modeSelect) els.modeSelect.addEventListener('change', () => switchExecutionMode(els.modeSelect.value));
  if (els.themeToggle) els.themeToggle.addEventListener('click', toggleTheme);
  if (els.helpToggle) els.helpToggle.addEventListener('click', () => setGuideOpen(true));
  if (els.footerGuide) els.footerGuide.addEventListener('click', () => setGuideOpen(true));
  if (els.footerShare) els.footerShare.addEventListener('click', shareTrace);
  if (els.guideClose) els.guideClose.addEventListener('click', () => closeGuide());
  if (els.guideSkip) els.guideSkip.addEventListener('click', () => closeGuide());
  if (els.guideDone) els.guideDone.addEventListener('click', startCodingFromGuide);
  if (els.guideOverlay) els.guideOverlay.addEventListener('click', (e) => {
    if (e.target === els.guideOverlay && !els.guideOverlay.classList.contains('first-run')) closeGuide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.guideOverlay && !els.guideOverlay.hidden && !els.guideOverlay.classList.contains('first-run')) closeGuide();
  });

  els.testcaseInput.addEventListener('input', () => handleTestcaseFieldEdit('Arguments changed. Run to start a fresh session.'));
  els.stdinInput.addEventListener('input', () => handleTestcaseFieldEdit('Stdin changed. Run to start a fresh session.'));
  els.cliArgsInput.addEventListener('input', () => handleTestcaseFieldEdit('CLI arguments changed. Run to start a fresh session.'));
  els.expectedValue.addEventListener('input', () => handleTestcaseFieldEdit('Expected output changed. Run to start a fresh session.'));

  els.addTestcaseBtn.addEventListener('click', addTestcase);
  els.getTestcasesBtn.addEventListener('click', suggestTestcases);
  els.restoreTestcasesBtn.addEventListener('click', restoreTestcases);
  els.runBtn.addEventListener('click', () => startRun('run'));
  els.submitBtn.addEventListener('click', submitAll);
  els.debugBtn.addEventListener('click', () => startRun('debug'));
  els.prevBtn.addEventListener('click', previousStep);
  els.nextBtn.addEventListener('click', nextStep);
  els.stopBtn.addEventListener('click', stopSession);
  els.editCodeBtn.addEventListener('click', editCode);

  if (els.diagPrev) els.diagPrev.addEventListener('click', () => selectDiagnostic(app.diagIndex - 1));
  if (els.diagNext) els.diagNext.addEventListener('click', () => selectDiagnostic(app.diagIndex + 1));
  const jumpToDiagnostic = () => {
    const diag = currentDiagnostic();
    if (!diag?.line) return;
    revealLine(diag.line);
    els.codeInput.focus({ preventScroll: true });
    syncScroll({ immediate: true });
  };
  if (els.diagLocation) els.diagLocation.addEventListener('click', jumpToDiagnostic);
  if (els.diagSource) els.diagSource.addEventListener('click', jumpToDiagnostic);

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'f' && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      toggleFind(true);
      return;
    }
    if (mod && e.key === 'Enter' && !e.altKey && !e.shiftKey) {
      if (app.mode === 'debugging' || app.busy || app.suggesting) return;
      e.preventDefault();
      startRun('run');
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
    if (app.mode !== 'debugging') return;
    if (isEditableForArrowStepping(e.target)) return;
    if (e.key === 'ArrowLeft') {
      if (!canPrevious()) return;
      e.preventDefault();
      previousStep();
    } else {
      if (!canNext()) return;
      e.preventDefault();
      nextStep();
    }
  });

  window.addEventListener('resize', () => {
    requestAnimationFrame(() => syncScroll({ immediate: true }));
  });

  window.addEventListener('pagehide', () => {
    if (!app.sessionId) return;
    try {
      fetch(apiUrl(`/api/sessions/${app.sessionId}`), { method: 'DELETE', keepalive: true });
    } catch { /* ignore */ }
  });
}

function clampIndex(index, count) {
  if (!count) return 0;
  const n = Number.isInteger(index) ? index : 0;
  return Math.max(0, Math.min(n, count - 1));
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

  const activeMode = saved.executionMode === STANDARD ? STANDARD : LEETCODE;
  const savedSets = saved.testcaseSets && typeof saved.testcaseSets === 'object' ? saved.testcaseSets : null;
  const normalizeItems = (list) => (Array.isArray(list)
    ? list.filter(Boolean).map((tc, i) => normalizeTestcase(tc, i)).slice(0, 50)
    : []);
  let leetItems = savedSets ? normalizeItems(savedSets.leetcode?.items) : [];
  let stdItems = savedSets ? normalizeItems(savedSets.standard?.items) : [];
  if (!leetItems.length) {
    if (!savedSets && Array.isArray(saved.testcases) && saved.testcases.length) {
      leetItems = normalizeItems(saved.testcases);
      if (leetItems.length) {
        const first = { ...leetItems[0] };
        if (typeof saved.input === 'string') first.input = saved.input;
        if (typeof saved.expected === 'string') first.expected = saved.expected;
        leetItems[0] = first;
      }
    }
    if (!leetItems.length) {
      leetItems = buildTestcasesFromProblem(app.problem || problemFromExample(currentExample()));
    }
  }
  if (!stdItems.length) stdItems = defaultTestcasesForMode(STANDARD);

  const leetActive = clampIndex(
    savedSets ? savedSets.leetcode?.active : saved.activeTestcase,
    leetItems.length,
  );
  const stdActive = clampIndex(savedSets ? savedSets.standard?.active : 0, stdItems.length);

  dispatch({
    type: 'HYDRATE',
    theme: getState().theme,
    executionMode: activeMode,
    testcaseSets: {
      leetcode: { items: leetItems, active: leetActive },
      standard: { items: stdItems, active: stdActive },
    },
  });
}

function initializeFromSaved() {
  els.languageSelect.value = app.language;

  loadLanguageCode(app.language);

  const ex = currentExample();
  if (!app.problem && ex) app.problem = problemFromExample(ex);

  if (!app.testcases.length) {
    dispatch({ type: 'TESTCASE_SET', items: defaultTestcasesForMode(app.executionMode), active: 0 });
  }
  applyModeUI();
  renderTestcases();
  loadActiveTestcase();

  updateFileName();
  updateEngineInfo();
  updateBpCount();
  resetInspection();
  setMode('editing');
  setStatus('idle', 'Idle');
  setSideHint(app.executionMode === STANDARD
    ? 'Ready. Provide optional stdin or CLI arguments, then press Run.'
    : 'Ready. Press Run to execute the selected test case, or Debug to pause at the entry point.');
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

  dispatch({ type: 'SESSION_INVALIDATE' });
  clearTestcaseStatuses();
  resetInspection();
  setMode('editing');
  setStatus('idle', 'Idle');
  updateExpected();
  save();
}

async function init() {
  applyTheme(initialTheme, { persist: false });
  configureFooterLinks();
  bindEvents();

  try {
    app.boot = await api('GET', '/api/bootstrap', undefined, 20000);
  } catch (e) {
    els.engineInfo.textContent = 'Local server unavailable';
    setStatus('error', 'Offline');
    setSideHint('Could not reach the local TRACE server.');
    showToast(`Could not load TRACE: ${e.message}`, 'error', 12000);
    startWelcome(() => maybeShowGuide());
    return;
  }

  buildLanguageOptions();
  restoreSaved();
  initializeFromSaved();
  await applyDeepLink();
  await refreshMethods({ quiet: true });
  setSideHint(app.executionMode === STANDARD
    ? 'Ready. Provide optional stdin or CLI arguments, then press Run.'
    : 'Ready. Press Run to start a session.');
  startWelcome(() => maybeShowGuide());
}

init();
