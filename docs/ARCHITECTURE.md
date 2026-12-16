# TRACE — Architecture

## Product

TRACE is a local visual debugging platform for LeetCode-style solutions. The
central promise is *real execution*: every displayed line, variable, frame, and
result comes from a language runtime, never from a simulation.

## Runtime topology

```
┌──────────────────────────── Browser ────────────────────────────┐
│ web/index.html + app.js + store.js + styles.css                  │
│  • Toolbar (brand, language, mode, Run/Submit/Debug, transport)  │
│  • Left pane: highlighted textarea editor + test-case controls   │
│  • Right pane: debugging board (scopes, stack, output, results,  │
│    structured diagnostics, local Submit report)                  │
│  • Complete Light/Dark semantic token themes + prepaint script   │
└───────────────────────────────┬──────────────────────────────────┘
                                │ JSON over localhost HTTP
┌───────────────────────────────▼──────────────────────────────────┐
│ server/index.js                                                  │
│  GET  /api/bootstrap             languages, runtimes, examples   │
│  POST /api/methods               method scan for the editor      │
│  GET  /api/problem               slug/url → problem metadata     │
│  POST /api/testcases/suggest     conservative GET TEST CASES     │
│  POST /api/testcases/generate    deterministic edge-case gen     │
│  POST /api/sessions              start a real debug session      │
│  POST /api/sessions/:id/action                                    │
│        step | resume | setBreakpoints | expand | eval | trace     │
│  DELETE /api/sessions/:id        dispose                         │
└───────┬──────────────────┬───────────────────┬───────────────────┘
        │                  │                   │
  PythonSession       JsSession            JavaSession
  settrace driver     Node inspector       JDI driver + driver
  (child process)     (child + CDP)        (JVM + JDWP socket)
```

Supporting server modules: `server/execution.js` resolves execution mode
(`leetcode`/`standard`), entry methods, signatures, and wrapper metadata;
`server/analyzer.js` implements conservative test-case suggestions;
`server/errors.js` normalizes the seven diagnostic categories, keeps the original
compiler/runtime message/details, and maps diagnostic envelopes to HTTP status
codes.

## Unified state model

Both execution modes emit the same paused/finished/error shape from every
adapter:

```ts
interface DebugState {
  status: 'paused' | 'finished' | 'error';
  reason?: 'entry' | 'step' | 'breakpoint' | 'exception' | 'finished' | 'error';
  line: number | null;
  frames: { id: string; name: string; line: number; depth: number; user?: boolean }[];
  scopes: { name: string; variables: Variable[] }[];
  stdout: string;
  stderr?: string;
  exitCode?: number | null;
  result?: { value: unknown; lc?: unknown };
  error?: {
    message: string;
    traceback?: string;
    phase?: string;
    category?: string;
    diagnostic?: Diagnostic;
  };
  diagnostics?: Diagnostic[];
  elapsedMs: number;
}
```

Diagnostic categories are exactly: `Syntax Error`, `Compilation Error`,
`Runtime Error`, `Wrong Answer`, `Invalid Input`, `Execution Timeout`, and
`Internal Debugger Error`. Diagnostics carry available type/name, message, file,
line/column/range, origin (`user` or generated wrapper), source excerpt,
technical details, and stack trace; absent fields are represented as absent
rather than invented. `stderr` and `exitCode` are optional Standard Mode fields.
`elapsedMs` is execution-only time. `SessionBase` runs a clock only while a
command is in flight (`beginActive`/`endActive`), so pauses never inflate it.

## Execution modes

- **LeetCode Mode** resolves a `Solution` method (Java/Python) or top-level
  function (JavaScript/TypeScript), synthesizes the real wrapper/driver input,
  and runs the selected test case. Standard Mode runs complete programs through
  actual entry points: conventional Java `main`, Python top-level or guarded
  `__main__` scripts, and direct JavaScript/TypeScript scripts. Standard input,
  CLI arguments, stdout, stderr, and exit code are passed through/returned.
- **Run**, **Debug**, and **Submit** share the same session API and snapshots:
  Run auto-resumes to terminal, Debug pauses at the real entry and enables
  stepping/history, and Submit (LeetCode Mode only) executes every visible test
  case in isolated sessions and renders a local report. Submit never uploads to
  LeetCode, never asserts hidden tests, and marks blank expected outputs as not
  compared. Standard Mode hides Submit.
- **GET TEST CASES** calls `/api/testcases/suggest`; it only generates examples
  from confidently known parameter types (or a no-input Standard program). It
  never guesses unannotated Python/JavaScript inputs or unknown stdin/args and
  always creates `generated` cases with blank expected outputs, separate from
  public problem examples.

## Frontend state and themes

`web/store.js` owns the central reducer store and generation/token guards so
editor state, session state, trace history, diagnostics, test cases, theme, and
the board cannot display conflicting snapshots. Each mode keeps an independent
test-case set while sharing the execution snapshot shape. Editor diagnostics
render gutter markers and an active highlight with measured monospace metrics;
diagnostic navigation and arrow-key Previous/Next both dispatch the same
underlying stepping actions, with arrows ignored in editor/input/select/textarea
contexts.

`web/styles.css` uses shared semantic tokens for complete Light and Dark themes.
`web/index.html` applies the persisted theme before first paint; toggling adds a
short semantic-color transition (~220–260 ms) that collapses under
`prefers-reduced-motion` without layout shift.

## Trace / time travel

TRACE records the real snapshots returned by the engines.

1. `POST /api/sessions/:id/action { action: 'trace', mode: 'into', maxSteps }`
   drives the engine forward one line at a time, collecting states.
2. The server skips snapshots whose top frame is not user code, applies a step
   cap, and returns `{ states, truncated, stopReason }`.
3. The browser stores `states` and renders any index without calling the engine.
4. Scrubbing/previous/first/next/last/play only change the selected snapshot.
5. The live session remains the source of truth while stepping manually; manual
   steps are appended to the same history array.

Known limitation: heap expansion (`expand`) is a live engine call. While viewing
an earlier snapshot, only children already recorded can be shown; new expansion
requires returning to the live pause.

## Problem adapter

`server/problem.js` isolates LeetCode-specific logic:

- Normalize `url`/`slug`.
- Built-in catalog first (offline-safe), then a public-page fetch.
- Fetch `https://leetcode.com/problems/<slug>/`, parse `__NEXT_DATA__`, read
  `question` from the dehydrated React Query state.
- Extract `title`, `questionFrontendId`, `difficulty`, `content`, official
  example inputs/outputs, `codeSnippets`, `metaData`, `hints`.
- Cache results in memory for the process lifetime.
- Never require authentication; on failure return a structured error that the
  UI turns into a manual fallback. LeetCode may answer automated fetches with
  HTTP 403 via Cloudflare; built-in data, paste import, and the extension work
  without it.

The adapter is intentionally one file so a LeetCode redesign only touches it.

## Isolation and limits

- Each session is a separate child process/JVM.
- Per-language timeouts on start/step/resume/trace.
- Trace step caps (API default 4000, hard ceiling 8000; the UI requests 3000).
- Output buffers are truncated.
- Sessions are reaped after 30 minutes idle.
- User programs run as ordinary local child processes in a temporary working
  directory. TRACE does not sandbox their network access; run untrusted code only
  if that is acceptable for your machine.

## Extension handoff

`extension/` (Manifest V3) reads the active LeetCode slug, optional editor code,
and language, then opens
`http://127.0.0.1:7331/?slug=<slug>&code=<encoded>&lang=<lang>`.
The standalone app must remain fully usable without the extension.
