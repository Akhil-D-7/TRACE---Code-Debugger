# TRACE — Architecture

## Product

TRACE is a local visual debugging platform for LeetCode-style solutions. The
central promise is *real execution*: every displayed line, variable, frame, and
result comes from a language runtime, never from a simulation.

## Runtime topology

```
┌──────────────────────────── Browser ────────────────────────────┐
│ web/index.html + app.js + styles.css                             │
│  • Problem panel (metadata, examples, hints)                     │
│  • Code editor (highlight overlay + textarea, breakpoints)       │
│  • Test-case manager (official / custom)                         │
│  • Trace timeline (recorded snapshots, time travel)              │
│  • Inspector (Variables / Watch / Call Stack / Output)           │
└───────────────────────────────┬──────────────────────────────────┘
                                │ JSON over localhost HTTP
┌───────────────────────────────▼──────────────────────────────────┐
│ server/index.js                                                  │
│  GET  /api/bootstrap      languages, runtimes, examples          │
│  POST /api/methods        method scan for the editor             │
│  GET  /api/problem        slug/url → problem metadata + examples │
│  POST /api/sessions       start a real debug session             │
│  POST /api/sessions/:id/action                                    │
│        step | resume | setBreakpoints | expand | eval | trace     │
│  DELETE /api/sessions/:id  dispose                                │
└───────┬──────────────────┬───────────────────┬───────────────────┘
        │                  │                   │
  PythonSession       JsSession            JavaSession
  settrace driver     Node inspector       JDI driver + LcMain
  (child process)     (child + CDP)        (JVM + JDWP socket)
```

## Unified state model

Every adapter emits the same paused/finished/error shape:

```ts
interface DebugState {
  status: 'paused' | 'finished' | 'error';
  reason?: 'entry' | 'step' | 'breakpoint' | 'exception' | 'finished' | 'error';
  line: number | null;
  frames: { id: string; name: string; line: number; depth: number; user?: boolean }[];
  scopes: { name: string; variables: Variable[] }[];
  stdout: string;
  result?: { value: unknown; lc?: unknown };
  error?: { message: string; traceback?: string; phase?: string };
  elapsedMs: number;
}
```

`elapsedMs` is execution-only time. `SessionBase` runs a clock only while a
command is in flight (`beginActive`/`endActive`), so pauses never inflate it.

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
