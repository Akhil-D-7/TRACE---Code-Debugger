# TRACE — Milestone 0 Project Audit

> Historical name: this repository was built as **LeetScope**. It is the working
> foundation for **TRACE**. This audit was produced before any TRACE changes.
> Date: 2026-12-10.

## 1. What exists today

| Area | File(s) | Classification | Notes |
| --- | --- | --- | --- |
| HTTP API + static server | `server/index.js` | Working, reusable | Zero dependencies. Session lifecycle, bootstrap, methods, actions. |
| Language metadata + entry-point scanners | `server/languages.js` | Working, reusable | Templates + method scanners for 18 languages; engines only for 4. |
| Testcase parser | `server/testcase.js` | Working, reusable | LeetCode named/positional/JSON formats; design sequences detected but unsupported. |
| Built-in examples | `server/examples.js` | Working, needs extension | 6 problems with per-language starter code; no description/examples metadata. |
| Runtime detection | `server/runtimes.js` | Working, reusable | Probes installed toolchains and caches versions. |
| Python engine | `server/adapters/python.js`, `drivers/python_driver.py` | Working | Real `sys.settrace` stepping, variables, expand, eval. |
| JavaScript / TypeScript engine | `server/adapters/javascript.js` | Working | Real Node inspector (CDP) stepping, scopes, breakpoints, eval. TS via Node type stripping. |
| Java engine | `server/adapters/java.js`, `drivers/java/LcDriver.java`, `LcMain.java`, `LcJson.java` | Working | Real JDI/JDWP stepping + reflection harness; compiles user code unchanged. |
| Web UI | `web/index.html`, `web/app.js`, `web/styles.css` | Working, needs extension | Custom highlighted editor, breakpoints, current line, variables/watch/stack/output, dark/light, localStorage. |
| End-to-end smoke test | `tools/smoke.mjs` | Working, reusable | Runs all four engines through entry/step/expand/eval/finish. |

### Verified working (before TRACE work)

- Entry pause, 4 step-overs, nested expand, eval, and final result `[0,1]` on
  **Python3, JavaScript, TypeScript, and Java** (`SMOKE OK`).
- UI loads the editor, highlights code, restores localStorage, toggles theme,
  shows variables, watch, eval, call stack, output, and expected-match badge.
- Breakpoints pause on the correct line; Continue runs to the breakpoint.

### Working but improved during this audit

- Toolbar elapsed time counted wall-clock time spent paused. Replaced with
  execution-only time (`SessionBase.beginActive/endActive`).
- Python pauses always reported `reason: step`. Now reports `entry`, `step`, or
  `breakpoint`.
- Stop left the current-line highlight and old variables on screen. Now resets
  inspection state.

### Incomplete / missing vs the TRACE vision

1. **No time-travel timeline.** The UI can only step forward. Backward,
   first/last, play, and scrubbing do not exist.
2. **No problem panel.** Only a small "Example" dropdown; no title, difficulty,
   description, examples, constraints, or hints.
3. **No problem detection.** Cannot take a LeetCode URL/slug or receive a
   problem from an extension.
4. **No test-case manager.** One textarea for one case; no official/custom
   distinction, list, or run-all.
5. **No browser extension.**
6. **No resizable/collapsible workspace panes.**
7. **No project documentation** (this audit is the first).
8. **Variables are noisy.** JavaScript exposes harness internals (`__lc*`,
   `ListNode`, `TreeNode`, `Node`); call stacks include runtime frames.
9. **Java output noise.** The JVM `Listening for transport dt_socket...` line
   leaks into the Output panel.
10. **Branding is LeetScope**, not TRACE; the decorative aurora/orb background
    conflicts with the requested restrained developer-tool aesthetic.

## 2. Reference research

### LeetCode (public pages, inspected via server-side fetch)

- Problem page is server-rendered and includes a `__NEXT_DATA__` JSON script.
- Path to problem data:
  `props.pageProps.dehydratedState.queries[].state.data.question`.
- Useful public fields: `title`, `titleSlug`, `questionFrontendId`,
  `difficulty`, `content` (HTML description), `exampleTestcaseList`,
  `exampleTestcaseList` inputs, `codeSnippets` (starter code per language),
  `metaData` (method signature), `hints`, `topicTags`, `isPaidOnly`.
- Example blocks in `content` follow the pattern
  `<strong>Input:</strong> <code>...</code>` / `<strong>Output:</strong> <code>...</code>`
  and can be extracted.
- Observable workspace: split problem/editor panes, language selector in the
  editor header, Run/Submit, testcase panel with per-case input/expected output,
  result panel separating expected vs actual, compact technical typography.
- We will recreate interaction patterns with original code/assets only.

### Python Tutor (Java visualizer)

- Sequential execution model: a recorded list of steps with first/previous/
  next/last, play/pause, and a speed control.
- Selecting any step restores that step's source line, locals, stack frames, and
  heap visualization — not just a highlighted line.
- Explicit function call/return transitions and error states.
- Flat, restrained visual language; the visualization is the product.
- TRACE strategy: record real debugger snapshots, store them client-side, and
  reconstruct panels from the selected snapshot. No fabricated state.

## 3. Target architecture (delta)

```
Browser UI (web/)
  ├─ Problem panel  ← GET /api/problem?slug|url
  ├─ Editor + testcase manager
  ├─ Trace timeline (client-side history of real snapshots)
  └─ Inspector (variables/watch/stack/output)
        │  JSON over HTTP
Server (server/)
  ├─ index.js            sessions, actions (step/resume/trace), problem API
  ├─ problem.js          LeetCode public-page adapter + builtin fallback
  ├─ testcase.js         (reused)
  └─ adapters/           python | javascript | java  (reused)
Browser extension (extension/)  ← reads slug/editor, hands off to TRACE
```

The trace model stays language-independent: every engine already normalizes to
`{status, reason, line, frames, scopes, stdout, result, error, elapsedMs}`.

## 4. Milestone plan

- **M0 (done)** Audit, reference research, architecture, decisions, checklist.
- **M1** TRACE visual foundation: branding, restrained theme, problem panel,
  test-case manager, resizable panes.
- **M2** Java execution (already working; harden + verify).
- **M3** Real trace capture across engines (new `trace` action).
- **M4** Timeline: first/prev/play/next/last, scrubbing, backward state restore.
- **M5** Problem detection + official example retrieval + custom/generated cases.
- **M6** Chrome MV3 extension (detect slug/editor, hand off).
- **M7** Reliability, security, docs, usage tests.

Only the Java path must be reliable before broadening; the other three engines
already work and will remain supported.
