# TRACE

A local, zero-dependency visual debugger for LeetCode-style solutions. Combines a LeetCode-inspired workspace with real runtime execution tracing (Java JDI/JDWP, Python `sys.settrace`, Node.js CDP for JavaScript/TypeScript).

Every displayed line, variable, stack frame, stdout, and return value comes from an actual language runtime — never from simulated or fabricated traces.

## Requirements

- **Node.js** `>= 20`
- Language runtimes (only available languages are enabled in the UI):
  - **Java**: Full JDK (`javac` + `java`) on `PATH` or via `JAVA_HOME`
  - **Python3**: `python` / `python3`
  - **JavaScript / TypeScript**: Node.js (built-in)

## Quick Start

```bash
npm start
```

Open `http://127.0.0.1:7331` in your browser.

### Browser Extension (Optional)

Load `extension/` as an unpacked Manifest V3 extension in Chrome/Edge/Brave (`chrome://extensions` → Developer mode → **Load unpacked**). See [extension/README.md](extension/README.md) for details.

## Phase 4 Workspace

TRACE is a two-pane, LeetCode-inspired visual debugger: editor and test controls
on the left, and the live debugging board (variables, objects, arrays, call
stack, output, results, diagnostics) on the right. The custom highlighted
textarea editor and draggable/resizable divider are preserved.

### Execution modes

- **LeetCode Mode** runs `Solution` methods for Java/Python and top-level
  functions for JavaScript/TypeScript, using the selected test case. **Submit**
  is available only in this mode and performs a **local evaluation of the
  visible test cases** — nothing is sent to LeetCode and no hidden tests are
  claimed. Cases without expected output are reported as not compared.
- **Standard Mode** runs complete programs through their real entry points:
  Java conventional `main(String[] args)` / `main(String args[])` or another
  conventional `main`, Python top-level/guarded `__main__` scripts, and
  JavaScript/TypeScript scripts. It supports stdin, CLI arguments, stdout,
  stderr, and exit codes while keeping visual debugging available. Standard
  Mode hides **Submit**.
- Both modes share one execution architecture and compatible `DebugState`
  snapshots. Each mode keeps its own editable test-case set.

### Controls and shortcuts

- The toolbar contains TRACE branding, language, execution mode, **Run**,
  **Submit** (LeetCode Mode only), **Debug**, **Previous**, **Next**, **Stop**,
  and the Light/Dark theme toggle. The redundant Entry Method dropdown was
  removed; method selection remains internal to the engines.
- **Run** executes the selected case to completion. **Debug** pauses at the real
  entry point for stepping and history. **Submit** locally evaluates all visible
  LeetCode-mode test cases in isolated sessions.
- Plain **Left/Right arrow** keys invoke Previous/Next through the same actions
  only while debugging is active and the action is available. Arrows are never
  intercepted inside the editor, inputs, selects, or textareas, and no unrelated
  shortcuts were added.

### Themes and diagnostics

- Complete **Light** and **Dark** themes cover the whole workspace, including
  the board, with shared semantic tokens. The theme is pre-applied before first
  paint, persisted in `localStorage`, switches smoothly over ~220–260 ms without
  layout shift, and respects `prefers-reduced-motion`.
- Structured diagnostics use the exact categories **Syntax Error**,
  **Compilation Error**, **Runtime Error**, **Wrong Answer**, **Invalid Input**,
  **Execution Timeout**, and **Internal Debugger Error**. They show category,
  error type/name, message, file, line/column when available, source location,
  technical details, and stack trace without fabricating missing fields.
- The editor highlights diagnostic ranges when available, adds gutter markers,
  supports Next/Previous navigation across multiple diagnostics, preserves user
  code, and honestly labels generated-wrapper locations when they cannot be
  mapped to user source. Wrong Answer remains a separate result category.

### Test case generation

- **GET TEST CASES** analyzes the current code/signature/annotations and appends
  editable generated examples only when input types or program invocation can
  be confidently determined. Unannotated Python/JavaScript parameters or
  Standard programs consuming unknown stdin/arguments produce an explicit
  missing-information explanation instead of guessed inputs.
- Generated cases are labelled as suggested examples, separate from public
  problem examples, and start with blank expected outputs. They support edit,
  add, delete, and Restore defaults. After execution, actual output/status is
  shown; TRACE never fabricates expected outputs or claims hidden LeetCode tests.

## Scripts

- `npm start` — Start the local TRACE server on `http://127.0.0.1:7331`
- `npm run dev` — Start in dev mode
- `npm run smoke` — Run the 4-engine stepping/expand/eval smoke test (`tools/smoke.mjs`)
- `npm test` — Run the Phase 4 backend regression suite (`tools/test.mjs`: engine traces, Java boundaries/recursion/exceptions, structured diagnostics, Standard Mode stdin/args/stdout/stderr/exit codes, testcase parsing/generation/suggestions, and problem API)
- `npm run test:ui` — Run the headless-Chrome UI regression (`tools/ui-test.mjs`: 108 checks covering toolbar/controls, complete themes/prepaint/reduced motion, editor metrics/editing/splitter/responsive layouts, testcase CRUD and GET TEST CASES, LeetCode Run/Wrong Answer/Debug/arrows/Stop/history, all diagnostic categories and multi-error navigation, Standard Mode, local Submit, and reload persistence). Set `CHROME_PATH` if Chrome is not in a standard location.
- `npm run benchmark` — Run the repeatable Phase 4 benchmark suite (`tools/benchmark.mjs`: startup, API and UI execution for Java/Python/JS/TS and LeetCode Java, histories, large data, theme switching, resizing, editor content, error navigation, and repeated lifecycle operations). Add `-- --json docs/benchmarks/latest.json` to save raw samples. Measured results and methodology are in [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Architecture & Limitations

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DECISIONS.md](docs/DECISIONS.md), [docs/CHECKLIST.md](docs/CHECKLIST.md), and [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

- **Supported engines:** Java, Python3, JavaScript, TypeScript.
- **TypeScript diagnostics:** TRACE uses Node's existing type stripping, so
  TypeScript diagnostics cover syntax and runtime errors only; full type
  checking is not performed and no compiler dependency was added.
- **Design-problem sequences** (class-method operation arrays) are detected and rejected with a clear message.
- **Live LeetCode fetch:** Uses public problem pages (`__NEXT_DATA__`) with built-in offline catalog fallback, manual statement paste, and browser extension import. Authenticated LeetCode Run/Submit panels were not inspected without login.
- **Trace caps:** The UI records up to 3,000 steps per trace (server default 4,000, hard ceiling 8,000) to prevent runaway loops; truncated traces are flagged in the UI.
- **Local execution:** user code runs as a local child process. TRACE does not sandbox network access, so only run code you trust.
- **Local Submit:** Submit is a local comparison over visible test cases, not an official LeetCode submission and not a judge for hidden tests.
- **Extension:** optional and loaded unpacked manually. Branded Chrome 137+ silently ignores the `--load-extension` command-line flag.
