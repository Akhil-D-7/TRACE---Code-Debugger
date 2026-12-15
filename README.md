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

## Scripts

- `npm start` — Start the local TRACE server on `http://127.0.0.1:7331`
- `npm run dev` — Start in dev mode
- `npm run smoke` — Run the 4-engine stepping/expand/eval smoke test (`tools/smoke.mjs`)
- `npm test` — Run the regression suite (`tools/test.mjs`: `trace`, Java boundaries/recursion/exceptions, testcase parsing, edge-case generation, problem API)
- `npm run test:ui` — Run the headless-Chrome UI regression (`tools/ui-test.mjs`: typography, syntax, scrolling, indentation/undo, splitter, responsive layouts, mode transitions, paused/exception line alignment, result comparison, error categories, timeout handling, and stale-state invalidation across all four engines). Set `CHROME_PATH` if Chrome is not in a standard location.

## Architecture & Limitations

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DECISIONS.md](docs/DECISIONS.md), and [docs/CHECKLIST.md](docs/CHECKLIST.md).

- **Supported engines:** Java, Python3, JavaScript, TypeScript.
- **Design-problem sequences** (class-method operation arrays) are detected and rejected with a clear message.
- **Live LeetCode fetch:** Uses public problem pages (`__NEXT_DATA__`) with built-in offline catalog fallback, manual statement paste, and browser extension import.
- **Trace caps:** The UI records up to 3,000 steps per trace (server default 4,000, hard ceiling 8,000) to prevent runaway loops; truncated traces are flagged in the UI.
- **Local execution:** user code runs as a local child process. TRACE does not sandbox network access, so only run code you trust.
- **Extension:** optional and loaded unpacked manually. Branded Chrome 137+ silently ignores the `--load-extension` command-line flag.
