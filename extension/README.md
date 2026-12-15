# TRACE — LeetCode browser extension

A small Manifest V3 companion that sends the active LeetCode problem, its
public examples, and your current editor code to the local TRACE app.

## Install (Chrome / Edge / Brave)

1. Start TRACE locally: `npm start` (default `http://127.0.0.1:7331`).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select this `extension/` folder.
4. Open a LeetCode problem, e.g.
   `https://leetcode.com/problems/two-sum/`.
5. Click the TRACE extension icon, confirm the detected problem, then
   **Open in TRACE**.

## What it reads

- The problem slug from the URL.
- Public problem data already present in the page's `__NEXT_DATA__` script
  (title, difficulty, description HTML, hints, starter code).
- Your current editor text from CodeMirror (or Monaco/textarea fallback).
- The visible language selector label.

It only runs on `https://leetcode.com/problems/*`, only captures after you
click the popup, and never reads cookies, passwords, or account data.

## Flow

```
LeetCode tab (content script)
   │  capture on popup request
   ▼
Popup ──POST /api/problem/import──▶ local TRACE server
   │                                   (stores description + examples)
   ▼
chrome.tabs.create(?slug=…&code=…&lang=…)
   ▼
TRACE workspace loads the problem and editor code
```

The standalone TRACE app remains fully usable without the extension. If the
server-side LeetCode fetch is blocked by bot protection, the extension is the
reliable way to import an arbitrary problem.
