# TRACE — Phase 4 Benchmarks

Repeatable performance evidence for the Phase 4 workspace. These numbers are
measurements of the current code, not a comparison against a prior revision and
not a claim that any metric improved. Re-run the suite on the same machine to
compare revisions under the same environment.

## Run the suite

```bash
npm run benchmark
# Optional: save the complete machine-readable run, including raw samples
npm run benchmark -- --json docs/benchmarks/latest.json
```

The suite starts an isolated TRACE server (port `7398`) and a headless Chrome
instance with a temporary profile (debug port `9268`), drives the real API and
UI, validates each result, closes all sessions, and removes the temporary
profile. Set `CHROME_PATH` if Chrome is not in a standard location. Override the
ports with `TRACE_BENCH_PORT` / `TRACE_BENCH_DEBUG_PORT` if needed.

Latest saved run: **2026-12-15T17:04:15.293Z** · total suite duration
**76,995.655 ms** · raw data: [latest.json](benchmarks/latest.json).

Environment from that run: Windows `10.0.26300` x64, Node `v26.14.0`,
12th Gen Intel(R) Core(TM) i5-12450HX (12 logical CPUs), 16 GB RAM, system
Chrome, `1366×768` viewport.

## Measured results

All values are wall-clock milliseconds. `n` is the number of measured samples
(warm-ups are excluded). Medians are reported for central tendency; p95 and
min/max show spread.

| Category | Metric | n | Median (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---:|---:|---:|---:|---:|
| Startup | `startup.server` — spawn isolated server → `GET /api/bootstrap` ready | 1 | 1626.905 | 1626.905 | 1626.905 | 1626.905 |
| Startup | `startup.bootstrap-api` — warm `GET /api/bootstrap` | 5 | 3.626 | 4.702 | 3.186 | 4.847 |
| Startup | `startup.frontend.cold` — first page load → booted app, cache disabled | 1 | 227.200 | 227.200 | 227.200 | 227.200 |
| Startup | `startup.frontend.warm` — repeat page load → booted app, warm cache | 3 | 83.700 | 85.590 | 80.100 | 85.800 |
| Execution (API) | `exec.leetcode.python3` — LeetCode session start + resume → terminal | 3 | 253.286 | 281.029 | 232.109 | 284.112 |
| Execution (API) | `exec.leetcode.javascript` — LeetCode session start + resume → terminal | 3 | 245.656 | 247.497 | 231.912 | 247.701 |
| Execution (API) | `exec.leetcode.typescript` — LeetCode session start + resume → terminal | 3 | 389.312 | 404.001 | 384.556 | 405.633 |
| Execution (API) | `exec.leetcode.java` — **LeetCode Java** compile + JDWP → terminal | 3 | 3283.120 | 4218.276 | 3169.107 | 4322.183 |
| Execution (API) | `exec.standard.python3` — complete script, stdin/stdout/stderr/exit | 3 | 273.965 | 282.791 | 242.998 | 283.772 |
| Execution (API) | `exec.standard.java` — actual `main()`, stdin/stdout/stderr/exit | 3 | 1611.008 | 1646.269 | 1581.308 | 1650.187 |
| Execution (UI) | `ui.run.python3` — Run click → Accepted DOM state | 3 | 243.400 | 261.040 | 235.600 | 263.000 |
| Execution (UI) | `ui.run.javascript` — Run click → Accepted DOM state | 3 | 257.500 | 260.740 | 251.700 | 261.100 |
| Execution (UI) | `ui.run.typescript` — Run click → Accepted DOM state | 3 | 397.000 | 595.540 | 372.800 | 617.600 |
| Execution (UI) | `ui.run.java` — Run click → Accepted DOM state (compile + JDWP) | 3 | 2998.000 | 3075.850 | 2852.200 | 3084.500 |
| History | `history.trace.api` — `trace` action recording ≥50 real Python loop snapshots | 3 | 28.815 | 40.654 | 27.922 | 41.970 |
| History | `ui.history.prev-next` — synchronous Previous/Next board + editor update | 20 | 3.000 | 3.530 | 2.700 | 4.100 |
| Large data | `large-data.run.api` — Python LeetCode with a 500-element input array | 3 | 270.330 | 296.086 | 228.396 | 298.947 |
| Large data | `ui.large-data.debug-entry` — Debug → paused entry board with 500-element array | 3 | 250.600 | 251.950 | 248.000 | 252.100 |
| Theme | `theme.toggle.sync` — click handler + forced style/layout recalculation | 8 | 23.700 | 29.825 | 15.500 | 31.400 |
| Theme | `theme.toggle.settle` — click → transition class removed (~260 ms transition) | 3 | 275.200 | 277.450 | 264.400 | 277.700 |
| Resizing | `resize.splitter.layout` — divider pointermove → editor/board layout flush | 30 | 4.800 | 5.410 | 4.100 | 5.900 |
| Editor | `editor.large-content.render` — input event → highlight + 1,207 gutter lines (80 KB source) | 5 | 88.100 | 111.540 | 80.000 | 113.200 |
| Diagnostics | `ui.error-navigation.click` — Next/Prev error → panel + highlight/layout update (4 diagnostics) | 20 | 2.650 | 3.080 | 2.100 | 4.600 |
| Lifecycle | `lifecycle.api.cycle` — Python session create → step → delete, 20 repeats | 20 | 223.975 | 237.617 | 188.504 | 238.597 |
| Lifecycle | `ui.lifecycle.debug-stop-edit` — Debug → Next → Stop → Edit UI cycle | 4 | 255.050 | 271.505 | 246.300 | 273.500 |

## What each benchmark exercises

- **Startup:** server process boot until the first successful `/api/bootstrap`
  response; warm bootstrap API latency; cold frontend load with browser cache
  disabled; warm frontend loads after navigation. Frontend values are
  `performance.now()` recorded when the shell is booted (language options
  populated, status `Idle`, not busy).
- **Execution:** API timings cover session creation plus resume actions until
  the terminal state, excluding cleanup, and validate the actual result/output
  for LeetCode Python/JavaScript/TypeScript/Java and Standard Python/Java.
  UI timings measure from a real Run click until the rendered status chip
  reaches `Accepted`.
- **Histories:** API timing measures the `trace` action generating and returning
  at least 50 real snapshots from a Python loop. UI timing measures 20
  alternating Previous/Next updates across recorded snapshots with the board
  and editor layout forced after each control click.
- **Large data:** API run with a 500-integer input array; UI timing from a Debug
  click until the paused entry board renders the large array in scope.
- **Theme switching:** synchronous click-handler cost with a forced style and
  layout read, plus click-to-settle time until the `.theme-transition` class is
  removed (the transition is configured for ~260 ms; `prefers-reduced-motion`
  collapses it).
- **Resizing:** 30 divider pointermove events, one per animation frame, including
  a forced editor/board layout flush each frame; the drag is verified and reset
  with a double-click.
- **Editor content:** setting a ~80 KB, 1,207-line Python source through the real
  input event and waiting until the highlight layer matches the exact text and
  all gutter lines are built. This includes the editor's 48 ms render throttle
  when it applies.
- **Error navigation:** compiling Java code with four real compiler errors, then
  20 alternating Next/Previous diagnostic navigations with the selection panel
  and highlight layout flushed each time; every diagnostic is verified to have
  a gutter marker.
- **Repeated lifecycle:** 20 API session create → step → delete cycles and four
  full UI Debug → Next → Stop → Edit cycles after one warm-up cycle.

## Methodology notes

- Each measured execution sample starts a fresh real session, runs to a terminal
  state, and verifies the expected result or output before being included.
- One warm-up sample is excluded from the reported API/UI execution and
  lifecycle measurements unless stated otherwise.
- The suite is intentionally local and machine-dependent. Java metrics include
  `javac` compilation and JVM/JDWP startup, so they are naturally larger than
  Python/JavaScript metrics, especially on the first run.
- No performance change is claimed without a same-environment before/after run
  using this suite.
