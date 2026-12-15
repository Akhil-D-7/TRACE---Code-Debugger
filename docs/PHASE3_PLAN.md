# TRACE — Phase 3 Design Plan

Date: 2026-12-14
Scope: UI refinement, LeetCode-inspired visual consistency, execution-result and
error presentation, and cross-component state synchronization. No execution
engine changes are planned.

## 1. Audit summary

### Working foundations (preserve)

- Two-pane workspace, draggable splitter, minimum pane widths, stacked layout
  below 820px.
- Custom textarea editor with a byte-for-byte syntax layer, 13px code and
  18px rows; gutter, caret, selection, current line, and breakpoints are aligned.
- Four real engines (Python3, JavaScript, TypeScript, Java), session lifecycle,
  snapshot history, Stop/Previous/Next, breakpoint toggling.
- Test-case selection, add/delete, expected-output entry, method/language
  selectors.
- Editing/debugging mode transition through **Edit Code**; code changes clear
  the previous session and history.

### Inconsistencies found

1. **Control hierarchy is muddy.** Run is a saturated green block, Stop is a
   bordered red block, and Previous/Next look equally prominent. Heights vary
   between 23, 29, 30, and 32px; radii vary between 3, 4, 5, 6, 8, and 999px.
2. **Typography is fragmented.** The UI uses 8, 8.5, 9, 9.5, 10, 10.5, 11,
   11.5, 12, 13, 15, and 16px with unrelated weights. Micro all-caps labels
   (8.5–10px) are used for section headings, field labels, and metadata.
3. **Panel headers do not share a rhythm.** The editor header is 38px, the
   board header is 60px, section headers are 31px, and the result/stdout rows
   use different paddings. Header content is not vertically consistent.
4. **The light execution board is visually separate from the dark shell.**
   The near-white cards and pure-white header compete with the code pane. The
   board needs a calmer paper surface, consistent borders, and stronger
   information hierarchy while keeping TRACE's light-board identity.
5. **Result hierarchy is weak.** A finished run always says "Finished"; an
   expected-output mismatch only appears as a small "differs" badge. There is
   no expected/actual comparison, no input echo, and no Accepted/Wrong Answer
   distinction.
6. **Errors are one undifferentiated red block.** The raw message and traceback
   are shown together. Compilation, runtime, invalid-input, and timeout
   conditions are not labelled or explained. Start failures reuse the same
   surface without context.
7. **Transport errors lose HTTP status.** `api()` throws only the server
   message, so invalid input (HTTP 400) and an internal failure (HTTP 500)
   cannot be distinguished reliably.
8. **Run context is not frozen.** Results are compared against the current
   expected field and current test case rather than a captured run context.
   The state is normally invalidated on edits, but the invariant is implicit.
9. **Keyboard/focus coverage is incomplete.** Test-case chips support keyboard
   selection, but new result/error disclosure controls need explicit focus
   styles and keyboard semantics.
10. **Responsive risks.** At 1000px the topbar wraps fields, board metadata can
    clip, and any new expected/actual comparison must stack rather than
    overflow.

### State-synchronization audit

The existing invalidation path is sound: code input, test-case selection,
test-case edit, method change, and language change all call `invalidateRun()`,
which disposes the session, clears recorded history, clears the inspector, and
returns to Idle. `app.busy` serializes actions and disables conflicting controls.

Remaining gaps to close in Phase 3:

- Capture `lastRun` (language, method, input, expected, test-case name) when a
  session starts and use it for result comparison; clear it on invalidation.
- Preserve the HTTP status/code on API errors for honest categorization.
- Make start failures and action failures enter the same structured result
  model instead of writing raw text into separate ad-hoc paths.
- Ensure a stale async response cannot overwrite a newer run (existing serial
  queue is kept; add an explicit run token for start/action completion).

## 2. LeetCode reference observations

Inspected `https://leetcode.com/problems/two-sum/` anonymously in Chrome and
read its public computed styles. The logged-in Run/Submit result panel could not
be exercised because anonymous Run/Submit is gated by login; the support article
confirms that Run Code Result shows input, your output, expected output, and any
compile/other errors.

Observed workspace measurements at 800×670:

- Top navigation: 48px high; action controls 32px high; 14px / 500 UI type.
- Workspace inset: 10px; panes separated by ~10px; pane radius 8px.
- Tab bars: 36px high, 4px inset; selected/unselected tab buttons 28px high,
  5px radius, 14px text; selected text `#f5f5f5`, unselected `rgba(255,255,255,.6)`.
- Dark surfaces: body `#1a1a1a`, editor `#262626`, deeper layer `#323232`;
  borders are white at ~10% opacity.
- Test-case buttons: 29px high, 8px radius, 4px 16px padding, 14px / 500.
- Language selector: compact 23px row inside the Code tab bar, 14px / 400.
- Brand orange `#ffa116`; accepted green `#28c244`; muted text is 60–75%
  white. Primary Submit is green text, not a filled block.
- The public workspace exposes **Code** and **Testcase / Test Result** tab
  groups, with a visible editor header and bottom console region. It does not
  use a third column at this width.

Adaptation for TRACE:

- Keep the two-pane architecture and the dark editor / light execution-paper
  split as TRACE identity.
- Adopt LeetCode's restrained control sizing, 8px panel radius, 5–6px control
  radius, 1px low-contrast borders, 10px pane gutters, and clear selected/
  unselected states.
- Keep TRACE's 13px code font and 18px line rhythm.
- Do not copy LeetCode assets, logo, or exact colors wholesale; use the observed
  principles and TRACE's existing palette.

## 3. Proposed implementation

### 3.1 Shared tokens

Add tokens for:

- Type scale: 10, 11, 12, 13, 15, 18px with defined line heights.
- Control heights: 24 (compact), 30 (default), 34 (prominent).
- Radii: 4 (micro), 6 (control), 8 (panel), 10 (large surface).
- Spacing: 4, 6, 8, 10, 12, 14, 16px.
- Motion: 120ms / 160ms with a standard ease; all already covered by the
  reduced-motion rule.
- Dark shell and light-board surface/border/text tokens.

Existing palette tokens stay. New rules use tokens; conflicting one-off values
in touched sections are replaced rather than layered.

### 3.2 Toolbar and controls

- 52px topbar with three clear zones; 8px outer padding.
- Primary Run: compact filled green-tinted control, 32px high, 6px radius.
- Previous/Next: quiet secondary controls in a subtle group.
- Stop: quiet destructive ghost, red only on hover/focus.
- Language and method selects: 30px, shared label style, consistent chevron.
- Status chip and step counter: one horizontal meta group; status tone remains
  distinct for Idle/Running/Paused/Finished/Accepted/Wrong/Error/Timeout.
- Disabled, hover, active, and focus-visible states defined once for all
  buttons, selects, inputs, chips, and disclosure summaries.

### 3.3 Panels

- Editor header and board header share a 40px compact rhythm (board may expand
  to 64px for its title/meta block, but internal padding and typography align).
- Test-case bar: 26px chips, 30px inputs, 10px labels, consistent 6px radius.
- Preserve editor metrics exactly: 13px code, 18px rows, 12px vertical padding,
  16px horizontal padding.
- Editor footer: 28px, 11px text, clear Editing/Debugging badge.
- Board: paper background `#f7f8fa`; 8px cards with `#e2e7ee` borders; 34px
  section headers; 11px semibold section titles (no 9px all-caps heading);
  12px body text; 12px mono values.
- Board header: 10px kicker, 18px title, 11px meta; wraps on narrow widths.
- Board footer: 32px, 11px text.

### 3.4 Result model

Add a single presentation model derived from real state:

```js
{
  kind: 'idle' | 'paused' | 'finished' | 'accepted' | 'wrong-answer' |
        'runtime-error' | 'compilation-error' | 'invalid-input' |
        'time-limit' | 'startup-error' | 'debugger-error' | 'stopped',
  label, tone, explanation, message, details, line, phase,
  expected, actual, input, testcaseName, history
}
```

Rules:

- **Accepted**: finished and an expected value exists and matches.
- **Wrong Answer**: finished, expected exists, and the displayed result differs.
  Show the captured input, expected value, actual value, and a text-comparison
  note. Never invent either side.
- **Finished**: finished and no expected value was provided.
- **Runtime Error**: engine error state with a runtime exception, or a paused
  terminal exception.
- **Compilation Error**: error phase `compile`, or a start failure whose message
  is an identifiable compiler/syntax error. Java's short javac message is
  preserved verbatim.
- **Invalid Input**: HTTP 400 test-case parsing/missing-argument errors. Show
  the input and a syntax hint.
- **Time Limit Exceeded**: execution action did not respond within the debugger
  deadline. Do not use this label for startup wait failures.
- **Startup / Debugger Error**: honest catch-all for failures whose cause cannot
  be established from the available data. Never relabel a generic startup
  timeout as compilation or execution timeout.
- **Stopped**: user-stopped session; history remains reviewable.

The original compiler/runtime message is always visible. Stack traces and
technical detail go in a keyboard-accessible disclosure. The result card shows
expected/actual and input only when the underlying data exists.

### 3.5 Error presentation

- Add category badge, plain-language explanation, source location, original
  message, and collapsible technical details to the existing error section.
- Add specific explanations for common exception types (ZeroDivisionError,
  IndexError, KeyError, TypeError, NameError, AttributeError, RecursionError,
  NullPointerException, ArithmeticException, ArrayIndexOutOfBoundsException,
  StackOverflowError, JS TypeError/ReferenceError/RangeError) without changing
  the original message.
- Invalid input shows the active input and an argument-syntax hint.
- Compilation errors show that the program never ran and preserve the compiler
  message.
- Timeouts explain the deadline and suggest checking loops/blocking calls.
- If exact cause/line is unavailable (for example, Python/Java start errors that
  the current API flattens to a message), the UI states that honestly.

### 3.6 State synchronization

- Capture `lastRun` on start; use it for comparison and result context.
- Attach HTTP status/code to API errors.
- Add a run token so late start/action responses cannot update a newer run.
- Clear `lastRun`, expected match, and result comparison on any invalidation.
- Keep the existing serialized action queue and busy guards.
- Verify Run/steps/Stop/Edit Code/test-case/language flows after the change.

### 3.7 Motion and accessibility

- 120–160ms transitions for hover/pressed/focus and disclosure affordances.
- No editor/scroll/typing animation.
- Respect `prefers-reduced-motion` (existing global rule).
- Add `aria-live` status updates, `aria-expanded`/native `details`, consistent
  focus rings, and labels for comparison/disclosure regions.

## 4. Verification plan

- Keep `tools/ui-test.mjs` green; update only labels that Phase 3 intentionally
  changes (for example, the exception chip becomes **Runtime Error**).
- Add Phase 3 checks for:
  - control heights/radii/typography tokens and header alignment;
  - Accepted and Wrong Answer result cards with expected/actual/input;
  - compile error (Python and Java), runtime error, invalid input, and a
    timeout classification path;
  - error technical-details disclosure and preserved raw message;
  - state sync: editing, test-case change, language change, Stop, Edit Code;
  - responsive layouts at 1366×768, 1920×1080, 1000×700 with no overflow.
- Run `npm test`, `npm run smoke`, `npm run test:ui`.
- Capture before/after screenshots (idle, paused, wrong answer, runtime error,
  compile error, invalid input) and a contact sheet.

## 5. Risks and limits

- Status-label changes may require test updates; behavior remains the same.
- The 13/18 editor metrics and scroll transforms are fragile; no editor layout
  change is allowed.
- JavaScript/TypeScript syntax errors currently surface as a generic startup
  timeout through the existing engine API. Phase 3 will label this honestly
  rather than guessing "compilation error".
- Python/Java start errors flatten compiler details in the existing adapter/
  server path. Phase 3 will show the available message and state that the line/
  traceback is unavailable; engine changes are out of scope without approval.
- Real execution timeouts take up to the server deadline; UI tests will use a
  bounded transport simulation for the classification path and a separate real
  probe for verification.
- The light execution board is intentionally preserved as TRACE identity; it
  will be refined, not replaced with a dark clone of LeetCode.

## 6. Implementation result

Implemented without engine changes. Result comparison, error categories, run
context invalidation, auto-reveal, shared control/metrics tokens, and the
component refinements are in `web/app.js`, `web/styles.css`, and
`web/index.html`.

Verification:

- `npm test` — **ALL TESTS OK**
- `npm run smoke` — **SMOKE OK**
- `npm run test:ui` — **UI TESTS OK (118 checks)**
- Real Python blocking-step probe — **Time Limit Exceeded** after the server
  deadline; the UI preserved the last snapshot and offered Stop/review.
- Visual checks at 1366×768, 1920×1080, and 1000×700; no page, toolbar, board,
  or comparison overflow.
