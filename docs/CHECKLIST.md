# TRACE — Development Checklist

Living document. Update after every milestone. `[x]` verified, `[~]` partial,
`[ ]` not started.

## M0 — Audit & research (complete)
- [x] Inventory every file and classify working / improve / incomplete / replace.
- [x] Run four-engine smoke test before changes (`SMOKE OK`).
- [x] Inspect LeetCode public problem page for metadata/examples path.
- [x] Inspect Python Tutor Java visualizer interaction model.
- [x] Write `docs/PROJECT_AUDIT.md`, `ARCHITECTURE.md`, `DECISIONS.md`.
- [x] Record target architecture and milestone plan.

## M1 — Visual foundation
> Historical milestone. The three-pane layout below was later superseded by the
> two-pane TRACE V1 shell (M9); the execution and test-case work remains valid.

- [x] Rebrand UI + package from LeetScope to TRACE.
- [x] Replace decorative aurora/orbs with a restrained developer-tool background.
- [x] Three-pane workspace: Problem | Editor + Testcases | Inspector.
- [x] Resizable/collapsible problem and inspector panes.
- [x] Problem panel: title, number, difficulty, description, examples, hints.
- [x] Test-case manager: official / custom / generated list, select, add, delete, run, run-all.
- [x] Empty/loading/error states for the problem panel.
- [x] Responsive check at 1366×768 and 1920×1080 (headless Chrome; compact drawer also checked at 1000×700).

## M2 — Java execution (working, hardened)
- [x] Method scan, wrapper generation, compile, JDI execution.
- [x] Constructor entry-event fix; single command consumer.
- [x] Entry/step/finish verified end to end.
- [x] Remove JVM `dt_socket` line from Output.
- [x] Fix `LcDriver.finish()` race condition on fast/recursive termination.
- [x] Support `JAVA_HOME` in runtime detection (`server/runtimes.js`).
- [x] Boundary test programs (empty array, negatives, exceptions, recursion, overloaded arity).

## M3 — Real trace capture
- [x] `trace` action across Python / JS / TS / Java.
- [x] Skip non-user frames; step cap; truncation flag.
- [x] Store `lastState` per session to resume tracing.
- [x] Smoke-test trace counts and final result on all engines.

## M4 — Interactive timeline
- [x] Client trace history + selected index.
- [x] First / previous / play / pause / next / last controls.
- [x] Range scrubber + `step N / total` counter.
- [x] Backward navigation restores line, variables, frames, output.
- [x] History mode disables live-only actions safely.
- [x] Keyboard shortcuts for prev/next.
- [x] Playback speed control.

## M5 — Problem detection & test cases
- [x] `GET /api/problem?slug|url`.
- [x] Parse title/frontend id/difficulty/content/examples/hints/starter code.
- [x] Official vs custom vs generated test-case labels + deterministic edge-case generator.
- [x] Expected-output comparison per selected case + Run All batch runner.
- [x] Manual fallback when fetch fails.
- [x] URL/slug input in the UI.
- [x] Extension handoff params (`slug`, `code`, `lang`) consumed on load.

## M6 — Browser extension (MV3)
- [x] `manifest.json`, service worker, content script, popup.
- [x] Detect `/problems/<slug>/`, language, editor code on user action.
- [x] Open TRACE with slug/code/lang.
- [x] Clear errors + manual fallback.

## M7 — Reliability & release
- [x] Security/limits review (timeouts, caps, isolation).
- [x] README with run instructions and limitations matrix.
- [x] Automated regression suite (`tools/test.mjs` + `tools/smoke.mjs`).
- [x] Package scripts and TRACE branding.

## M8 — Post-release stabilization
- [x] Trace recording opens on the final snapshot, so the result or exception is
      visible immediately; selecting an earlier step switches back to Variables.
- [x] Testcase toolbar and debug transport stay on one row at 1366×768 without
      clipping or overflow; full layout verified at 1920×1080.
- [x] Compact problem drawer dims the workspace and closes on backdrop click or
      Escape.
- [x] Python exception tracebacks filter out debugger driver frames.
- [x] JavaScript/TypeScript exception stacks are remapped to editor lines and
      no longer expose generated temp paths or Node internals.
- [x] `[hidden]` empty states no longer leak under populated Variables/Stack/Watch
      panels.
- [x] Regression coverage for Python, JavaScript, TypeScript, and extension
      manifest validation.
- [x] Extension host permissions corrected (Chrome match patterns cannot include
      ports) and manifest/file references validated.
- [x] Content extraction, server import, and app URL handoff validated with a DOM
      harness and live test server.
- [~] Manual unpacked-extension smoke test in a normal Chrome profile. Automated
      loading is unavailable in branded Chrome 137+, which silently ignores
      `--load-extension`; the component paths above were validated instead.

## M9 — TRACE V1 two-pane shell (complete)
- [x] Remove problem, inspector, dashboard, and timeline surfaces from V1.
- [x] Exactly two panes at approximately 50/50: code editor and execution board.
- [x] Toolbar: Run, Previous, Next, Stop, language, entry method, status, step count. (Entry Method dropdown later removed from the UI in M13.)
- [x] Compact test-case create/edit/delete/select workflow; only the selected case runs.
- [x] Editing mode and read-only debugging mode with explicit **Edit Code** transition.
- [x] Edit Code disposes the session, clears history, restores editing, and requires a fresh Run.
- [x] Stop preserves the current snapshot/history for review.

## M10 — Phase 1 scrolling and splitter (complete)
- [x] Move the highlight transform to the positioned `<pre>`; the inline `<code>`
      wrapper could not be transformed.
- [x] Coalesce scroll synchronization with `requestAnimationFrame`; flush after render.
- [x] Keep the gutter fixed horizontally while both layers follow vertical scroll.
- [x] Three-track workspace grid with a draggable splitter and pane minimums.
- [x] Default 50/50 split; drag ratio survives resizes and resets on reload.
- [x] Pointer, touch, keyboard (`Arrow`, `Shift`, `Home`, `End`), and double-click reset.
- [x] Splitter hidden at `≤820px`; stacked responsive layout remains available.
- [x] No backend, adapter, extension, or execution-engine changes.

## M11 — Phase 2 editor fidelity (complete)
- [x] Keep the 13px code font and change line height to 18px everywhere.
- [x] Align gutter rows, code text, caret, selection, highlight layer, current-line
      band, and breakpoints at 18px.
- [x] Disable ligatures/kerning differences between the textarea and highlight layer.
- [x] Improve highlighting for keywords, literals, declarations, types, comments,
      strings, escaped sequences, and numeric literals in Python/JS/TS/Java.
- [x] Add multi-line Tab/Shift+Tab indentation and smarter Enter indentation,
      including blank lines between opening/closing brackets.
- [x] Preserve native undo/redo for programmatic indentation via `execCommand`,
      with a direct-range fallback.
- [x] Keep the syntax layer byte-for-byte synchronized while editing and debugging.
- [x] Recover JavaScript/TypeScript exception display lines from the runtime
      traceback when the error snapshot omits `line`.
- [x] Verify current-line, breakpoint, scrolled, resized, auto-revealed, and
      exception alignment on Python, JavaScript, TypeScript, and Java.
- [x] Verify responsive layouts at 1366×768, 1920×1080, and 1000×700.
- [x] Add `tools/ui-test.mjs` (101 headless-Chrome checks); existing
      `tools/test.mjs` and `tools/smoke.mjs` remain green.

## M12 — Phase 3 result, error, and UI cohesion (complete)
- [x] Add shared Phase 3 type, control-height, radius, spacing, focus, and motion
      tokens while keeping the 13px/18px editor typography unchanged.
- [x] Refine the toolbar, editor header, test-case controls, execution board
      headers, cards, paper surfaces, buttons, and status chips toward the
      measured LeetCode rhythm without copying proprietary assets.
- [x] Distinguish Accepted, Wrong Answer, Finished, Compilation Error, Runtime
      Error, Invalid Input, Time Limit Exceeded, Could Not Start, Debugger Error,
      and Stopped states with consistent labels and tones.
- [x] Show expected, actual, and input for wrong answers as a text comparison
      after whitespace normalization; never reorder or reinterpret values.
- [x] Preserve original compiler/runtime messages in an error report with plain
      language explanation, available source line/context, and disclosure for
      technical details.
- [x] Auto-reveal new result/error cards without leaving partial banner slivers.
- [x] Capture run context (language, method, input, expected, test-case name,
      code) at start and clear it when an edit, language change, or test-case
      change invalidates the result.
- [x] Clear stale result badges/compare panels when a run is invalidated.
- [x] Label JavaScript/TypeScript startup failures honestly as **Could Not Start**
      rather than **Time Limit Exceeded** or **Compilation Error**.
- [x] Verify client transport timeouts are shown as **Time Limit Exceeded** with
      a Stop/review path; validate a real 20-second engine timeout separately.
- [x] Extend `tools/ui-test.mjs` to 118 checks covering wrong/accepted results,
      runtime/compilation/invalid-input/startup categories, details disclosure,
      timeout classification, stale-state clearing, and comparison resizing.
- [x] `npm test` (`ALL TESTS OK`), `npm run smoke` (`SMOKE OK`), and
      `npm run test:ui` (`UI TESTS OK (118 checks)`) remain green.
- [x] Verify at 1366×768, 1920×1080, and 1000×700 with no page, toolbar, board,
      or comparison overflow.

## M13 — Phase 4 LeetCode workspace, Standard Mode, diagnostics, themes, benchmarks (complete)
- [x] Add mode-aware execution architecture shared by **LeetCode Mode** and
      **Standard Mode** with compatible `DebugState` snapshots.
- [x] Keep `Solution` method execution for Java/Python and function execution
      for JavaScript/TypeScript in LeetCode Mode; preserve existing test-case
      behavior.
- [x] Run complete programs in Standard Mode: Java conventional `main`
      (`String[] args` / `String args[]`), Python top-level/guarded `__main__`,
      and direct JavaScript/TypeScript scripts.
- [x] Support Standard Mode stdin, CLI arguments, stdout, stderr, and exit
      codes; nonzero exit without uncaught exception stays a finished result with
      `exitCode`.
- [x] Redesign the workspace toward LeetCode's visual language while preserving
      TRACE's visual-debugging identity, two panes, custom textarea editor,
      heuristic tokenizer, and draggable/resizable divider.
- [x] Toolbar includes TRACE branding, language, execution mode, Run, Submit
      (LeetCode Mode only), Debug, Previous, Next, Stop, and theme toggle without
      overflow; remove redundant Entry Method dropdown from the UI while keeping
      internal method resolution.
- [x] Run = selected case to completion; Debug = pause at real entry and enable
      stepping/history; Submit = local evaluation of all visible LeetCode-mode
      test cases, explicitly not sent to LeetCode and not hidden tests; Standard
      Mode hides Submit.
- [x] Complete Light and Dark themes across the whole workspace with shared
      semantic tokens, sun/moon toggle, prepaint before first paint, persisted
      preference, ~220–260 ms smooth transition, no layout shift, and
      `prefers-reduced-motion` support.
- [x] Add structured diagnostics with exact categories: **Syntax Error**,
      **Compilation Error**, **Runtime Error**, **Wrong Answer**,
      **Invalid Input**, **Execution Timeout**, and **Internal Debugger Error**.
- [x] Diagnostics show available category, type/name, message, file,
      line/column/range, source location/excerpt, technical details, and stack
      trace; wrong answers remain separate and missing fields are never
      fabricated.
- [x] Editor gutter markers, line/column/range highlight, multi-error
      Next/Previous navigation, user code preservation, and honest
      generated-wrapper location labeling.
- [x] `GET TEST CASES` analyzes code/signature/types conservatively, appends
      editable `generated` examples with blank expected outputs separate from
      public examples, supports edit/add/delete/restore, shows actual
      output/status after execution, and refuses to guess unannotated
      Python/JavaScript inputs or unknown Standard stdin/args.
- [x] Plain Left/Right arrows invoke the same Previous/Next actions only while
      debugging is active and available; never intercepted in
      editor/inputs/selects/textareas; boundaries respected; no duplicate
      listeners or unrelated shortcuts.
- [x] Central `web/store.js` reducer store with generation/token guards keeps
      editor, engine, test cases, diagnostics, theme, and board state coherent.
- [x] Full-workspace visual debugging board renders variables, objects, arrays,
      execution state, stdout/stderr, results, diagnostics, and local Submit
      report.
- [x] Extend backend regression suite (`tools/test.mjs`) with structured
      diagnostics, Standard Mode execution across engines, and testcase
      suggestion coverage — `npm.cmd test` reports `ALL TESTS OK`.
- [x] Rewrite headless-Chrome UI regression (`tools/ui-test.mjs`) with 108
      checks across toolbar/themes, editor metrics/editing/splitter/responsive
      layouts, test-case CRUD and generated cases, LeetCode Run/Wrong Answer/
      Debug/arrows/Stop/history, all diagnostic categories and navigation,
      Standard Mode, local Submit, and reload persistence — `ALL UI TESTS OK`.
- [x] Add repeatable measured benchmark suite (`tools/benchmark.mjs`,
      `npm run benchmark`) covering startup, Java/Python/JS/TS API and UI
      execution including LeetCode Java, histories, large data, theme switching,
      resizing, editor content, error navigation, and repeated lifecycle
      operations.
- [x] Capture measured results and methodology in
      [docs/BENCHMARKS.md](BENCHMARKS.md) and
      [docs/benchmarks/latest.json](benchmarks/latest.json) without claiming
      unmeasured performance improvements.
- [x] Update `README.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and this
      checklist; scripts, tests, and docs remain green after the Phase 4
      changes.

## Known limitations (current)
- Live LeetCode page fetches can be blocked by Cloudflare (HTTP 403). Built-in
  problem data, pasted statements, and the browser extension are the fallbacks.
- The extension is optional and must be loaded unpacked; the standalone app does
  not depend on it. Branded Chrome 137+ silently ignores `--load-extension`, so
  automated browser tests must use Chromium/Chrome for Testing or a manual
  unpacked install.
- Design-problem (class operation) sequences are not supported.
- Debug engines exist for Python 3, JavaScript, TypeScript, and Java only; other
  detected runtimes are not debug-enabled.
- The UI records up to 3,000 steps per trace (server ceiling 8,000). Long or
  infinite runs are truncated and flagged.
- Heap/collection expansion while scrubbing an earlier snapshot is limited to
  children already recorded; new expansion requires returning to the live pause.
- The editor is a highlighted textarea: no find/replace, folding, or multi-file
  editing. Syntax highlighting is a lightweight tokenizer, not a full language
  parser; JavaScript/TypeScript regex literals and Java text blocks are colored
  heuristically.
- Tab/Enter indentation uses the browser's `execCommand('insertText')` path when
  available so native undo/redo is preserved. Browsers that reject it fall back
  to direct range edits, which may not enter the native undo stack.
- JavaScript/TypeScript error snapshots normally omit `line`; the UI recovers
  the user line from the filtered runtime traceback. If a future runtime omits
  both, the exception band cannot be positioned.
- Wrong-answer comparison is intentionally text-based after whitespace removal.
  It does not perform deep semantic or type-aware LeetCode judging.
- **Local Submit:** Submit is only available in LeetCode Mode and performs local
  evaluation of visible test cases; it is not an official LeetCode submission
  and never claims hidden tests. Cases with blank expected output are reported
  as not compared.
- **TypeScript diagnostics:** Node's existing type stripping produces syntax and
  runtime diagnostics only; full TypeScript type checking is unavailable without
  adding a compiler dependency.
- **Generated test cases:** `GET TEST CASES` only generates suggestions from
  confidently known types/annotations/shapes; unannotated Python/JavaScript
  parameters and unknown Standard Mode stdin/arguments produce an explanation
  instead of guessed inputs. Expected outputs always start blank.
- **Diagnostic locations:** Some compiler/runtime messages do not report a line,
  column, file, or user-mappable location (for example generated wrappers or
  certain startup failures). The UI shows only what the runtime provided and
  explicitly labels missing or generated-wrapper locations.
- The authenticated LeetCode workspace Run/Submit panels could not be inspected
  without login. TRACE's layout is an adapted original based on public workspace
  observations and LeetCode support documentation, not a copy of proprietary
  authenticated UI.
- The real engine timeout path was exercised with a blocking Python program and
  the server's ~20-second deadline. Automated UI coverage simulates the transport
  abort so the suite stays fast; both paths use the same client classification.
- **Benchmarks:** Results in [BENCHMARKS.md](BENCHMARKS.md) are single-machine
  wall-clock measurements from one saved run. They are repeatable evidence, not
  a guarantee of performance on other hardware or a claimed improvement over an
  unmeasured baseline.
- The app is a local single-user tool; it is not hardened as a public server.
