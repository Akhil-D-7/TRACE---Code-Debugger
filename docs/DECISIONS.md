# TRACE — Decision Log

Newest first. Each entry records context, decision, and consequences.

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
