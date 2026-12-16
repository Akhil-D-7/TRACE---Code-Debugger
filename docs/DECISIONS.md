# TRACE — Decision Log

Newest first. Each entry records context, decision, and consequences.

## D-018 — Local Submit only in LeetCode Mode
- **Context:** LeetCode Mode needs a Submit affordance, but TRACE is local and
  must not claim official judging or hidden tests.
- **Decision:** Show Submit only in LeetCode Mode and evaluate all visible test
  cases locally in isolated sessions. Label the report explicitly as local
  evaluation not sent to LeetCode; blank expected outputs are not compared.
- **Consequences:** Standard Mode hides Submit. Local Submit is a convenience
  over visible inputs, not LeetCode parity.

## D-017 — Conservative `GET TEST CASES`
- **Context:** Generated examples must not fabricate inputs, expected outputs, or
  hidden test knowledge.
- **Decision:** Generate only from confidently known types/annotations/shapes,
  append non-duplicate `generated` cases with blank expected outputs, and keep
  public problem examples separate. Unannotated Python/JavaScript parameters or
  Standard stdin/args without a known format produce an explicit explanation.
- **Consequences:** Some useful helper flows show fewer suggestions, but every
  suggested input is defensible and editable; actual output/status is recorded
  only after a real run.

## D-016 — Exact diagnostic categories and honest locations
- **Context:** Raw compiler/runtime failures were previously flattened or
  misclassified.
- **Decision:** Normalize diagnostics to `Syntax Error`, `Compilation Error`,
  `Runtime Error`, `Wrong Answer`, `Invalid Input`, `Execution Timeout`, and
  `Internal Debugger Error`; preserve category, type/name, message, file,
  line/column/range when available, source excerpt, details, stack trace, and
  `user` vs generated-wrapper origin. Never fabricate missing fields.
- **Consequences:** Wrong Answer remains separate from runtime errors; generated
  wrapper locations are labeled honestly; editor gutter markers/highlights only
  appear where real locations exist.

## D-015 — Shared execution architecture for LeetCode and Standard modes
- **Context:** Standard Mode must run complete programs while LeetCode Mode keeps
  `Solution` methods and existing test-case behavior.
- **Decision:** Keep one session API and one `DebugState` snapshot shape across
  modes; `server/execution.js` resolves mode-specific entry metadata and
  adapters/drivers resolve actual entry points. Standard Mode launches Java
  `main`, Python top-level/guarded `__main__`, and direct JS/TS scripts with
  stdin, args, stdout, stderr, and exit codes.
- **Consequences:** Both modes share Run/Debug/Submit, history, diagnostics, and
  visual debugging; no second execution engine was introduced.

## D-014 — Run, Debug, and Submit semantics
- **Context:** Run/Debug/Submit needed unambiguous behavior across paused states.
- **Decision:** Run executes the selected case to completion (auto-resuming as
  needed); Debug pauses at the real entry for stepping/history; Submit locally
  evaluates all visible LeetCode-mode test cases in isolated sessions.
- **Consequences:** Standard nonzero exit without an uncaught exception is a
  finished result with `exitCode`, not a fabricated runtime diagnostic.

## D-013 — Full-workspace Light and Dark themes
- **Context:** The earlier dark-shell/light-board split no longer matched the
  LeetCode-inspired workspace or theme expectations.
- **Decision:** Complete both Light and Dark themes across the entire workspace
  using shared semantic tokens, prepaint the persisted theme before first paint,
  switch over ~220–260 ms without layout shift, and respect
  `prefers-reduced-motion`.
- **Consequences:** Every component uses semantic tokens; theme preference lives
  in `localStorage['trace.theme']`.

## D-012 — Debug-scoped arrow-key stepping and toolbar cleanup
- **Context:** The toolbar needed Previous/Next without crowding, and the Entry
  Method dropdown was redundant in the two-pane UI.
- **Decision:** Remove the Entry Method dropdown from the UI while keeping
  internal wrapper/entry resolution intact. Plain Left/Right arrows mirror
  Previous/Next only while debugging is active and available, never in
  editor/input/select/textarea contexts, respecting boundaries, with no
  duplicate listeners or unrelated shortcuts.
- **Consequences:** Keyboard stepping uses the exact same actions as the
  Previous/Next buttons; method selection no longer confuses users.

## D-011 — TypeScript diagnostics scope
- **Context:** Node type stripping runs TypeScript without adding a compiler
  dependency.
- **Decision:** Support TypeScript syntax and runtime diagnostics only; do not
  add a TypeScript compiler or claim type checking.
- **Consequences:** Type errors remain outside TRACE's TypeScript diagnostic
  coverage unless a compiler dependency is approved later.

## D-010 — Trace recording via repeated engine steps
- **Context:** Backward navigation needs earlier real states; engines are
  forward-only.
- **Decision:** Add a `trace` action that steps the existing engines (default
  `into`) and collects normalized snapshots. Store them client-side.
- **Consequences:** True time travel without new debugger protocols. Bounded by
  a step cap; large programs may truncate. Heap expansion while scrubbing is
  limited to already-recorded children.

## D-009 — LeetCode public page (`__NEXT_DATA__`) as problem source
- **Context:** Detection needs title/difficulty/examples without private APIs or
  authentication.
- **Decision:** Server-side fetch the public problem page and read the
  server-rendered hydration JSON. Fall back to the built-in catalog and manual
  entry.
- **Consequences:** No credentials, no undocumented GraphQL dependency. Selector
  logic is isolated in `server/problem.js` and may need updating if LeetCode
  changes its page.

## D-008 — Keep the zero-dependency custom editor for now
- **Context:** Monaco would add a large dependency and build step.
- **Decision:** Retain the existing highlighted textarea. It already supports
  highlighting, line numbers, breakpoints, current line, and indentation.
- **Consequences:** Find/replace and folding are not yet available. Revisit if
  editing becomes a priority over debugging accuracy.

## D-007 — First-class dark UI, light theme retained
- **Context:** Developer tools are predominantly dark; LeetCode supports both.
- **Decision:** Dark remains default; light remains a complete token set.
- **Consequences:** All new components must use design tokens, not literals.

## D-006 — Execution-only elapsed time
- **Context:** Paused debugging inflated the timer to minutes.
- **Decision:** Count time only while a command is in flight.
- **Consequences:** Timer reflects program execution; paused time is excluded.

## D-005 — Java-first, but keep working engines
- **Context:** The prompt prioritizes Java; Python/JS/TS already work.
- **Decision:** Treat Java as the reference engine for new features and tests,
  but never regress the other three.
- **Consequences:** Every shared feature is smoke-tested on all four engines.

## D-004 — No fake data, ever
- **Context:** Visual debuggers often simulate states.
- **Decision:** All panes render engine output; unsupported things are reported
  as limitations.
- **Consequences:** Some advanced visualizations (pointers, heaps) wait for real
  engine data.

## D-003 — Isolate language logic behind adapters
- **Context:** The frontend must not know about JDI/CDP/settrace.
- **Decision:** Adapters normalize to `DebugState`; the UI is language-agnostic.
- **Consequences:** Adding a language means adding an adapter, not UI branches.

## D-002 — Keep the local HTTP server + vanilla UI
- **Context:** Local execution and zero npm dependencies are explicit goals.
- **Decision:** Node HTTP server and plain ES modules.
- **Consequences:** No framework churn; easy to run offline.

## D-001 — Rebrand LeetScope → TRACE
- **Context:** New product identity and expanded scope.
- **Decision:** Update user-facing branding, package metadata, and docs while
  preserving the working codebase and file structure.
- **Consequences:** Internal adapter/file names may keep `Lc` prefixes where they
  describe the LeetCode harness; user-facing text becomes TRACE.
