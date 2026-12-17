# TRACE 🚀

## Watch your code think — step by step 🧠✨

**TRACE** turns invisible execution into a movie you can scrub, pause, and replay.

Instead of staring at a final output and guessing what went wrong, you can watch every variable change, every loop turn, every object grow — exactly as it happens inside Python, JavaScript, TypeScript, and Java.

> No fake traces. No made-up variables. No invented outputs.
> Just your real code, running for real. 🎯

🌐 **Try the live app:** https://trace-code-debugger.vercel.app/

---

## 😵‍💫 The problem

You run your solution… and get:

```text
Wrong Answer ❌
```

Okay… but **where**? Which variable flipped? Which loop iteration broke everything? Which edge case exposed the bug?

Printing endless `console.log()`s is slow. Re-running from the start every time is painful.

## ✨ Meet TRACE

TRACE opens like a coding moment: the logo draws itself, the name **TRACE** types itself in like code ⌨️, then the brand glides into the top-left corner and your workspace is ready.

From there, you get a beautiful two-pane debugger:

```text
┌─────────────────────────────┬─────────────────────────────┐
│  💻 Editor + Test Cases      │  🧪 Live Execution Board    │
│  Write / paste code          │  Variables • Stack • Output │
│  Add inputs                  │  Results • Errors • State   │
└─────────────────────────────┴─────────────────────────────┘
```

Editor on the left. The truth about your program on the right.

---

## 🦸 Superpowers

### ⏪ Time-travel debugging
Press **Debug**, pause at the very first real execution line, then step with **Next / Previous** — or simply use your **← → arrow keys** while debugging. Go backwards and watch variables rewind like a video. ⏮️▶️

### 🔍 See your data come alive
Arrays, lists, maps, objects, strings, numbers — inspect live values as they change. Expand collections and peek inside the exact snapshot you’re viewing. 🧬

### 🧭 Two modes, one debugger

**🎓 LeetCode Mode**
Perfect for interview practice and problem solving. Runs `Solution` methods in Java/Python and top-level functions in JavaScript/TypeScript using your test cases.

**💻 Standard Mode**
For complete programs. Run real entry points — Java `main`, Python scripts including `__main__`, and JavaScript/TypeScript programs — with **stdin**, **CLI args**, **stdout**, **stderr**, and **exit codes**.

### 🧪 Test cases without the guesswork
Use the built-in examples, add your own, or tap **GET TEST CASES** ✨

TRACE studies your signature/types and suggests editable input examples when it is confident. It will **never invent an expected output** for you — because fake data helps no one. 🚫🎭

You can edit, add, delete, or restore cases anytime.

### 🚦 Errors that actually explain themselves
No more one giant red wall of text. TRACE separates:

- 🛑 **Syntax Error**
- 🔨 **Compilation Error**
- 💥 **Runtime Error**
- ❌ **Wrong Answer**
- 📥 **Invalid Input**
- ⏱️ **Execution Timeout**
- 🧯 **Internal Debugger Error**

When the runtime gives a location, TRACE highlights the exact line/column in your editor and marks it in the gutter. Multiple errors? Step through them one by one. 🎯

### 🌗 A workspace that feels premium
- Complete **Light / Dark** themes across the entire workspace 🌙☀️
- Resizable editor + board split ↔️
- Click line numbers for **breakpoints** 🔴
- Find & replace right in the editor 🔎
- Smooth, modern dropdowns and buttons ✨
- Responsive layout for smaller screens 📱

---

## 🎯 Perfect for

- 🎓 **Interview preparation** — understand why your solution passes or fails
- 📚 **Learning programming** — finally *see* loops, recursion, and data structures move
- 🐛 **Debugging nasty edge cases** — empty arrays, negatives, off-by-one bugs, null traps
- 🧪 **Testing complete programs** — stdin, args, stderr, exit codes, the whole story
- 🧠 **Building intuition** — because watching execution beats memorizing it

---

## 💻 Works with

| Language | Vibe |
|---|---|
| 🐍 **Python 3** | Clean traces, friendly debugging |
| ⚡ **JavaScript** | Live Node execution snapshots |
| 🛠️ **TypeScript** | JS power + type annotations |
| ☕ **Java** | Real JVM debugging with JDWP |

---

## 🚀 Try it now

### 🌐 Online
Open the live app and start debugging:

**https://trace-code-debugger.vercel.app/**

### 🏠 Run it locally

You need Node.js installed, plus the language runtimes you want to debug — Python 3 and/or a JDK for Java. JavaScript/TypeScript use Node itself.

```bash
npm start
```

Then open:

```text
http://127.0.0.1:7331
```

No installs are needed in anyone’s browser when using the hosted version — the backend server runs the languages for you. 🖥️➡️🌐

### 🧩 Browser extension (optional)
Load the `extension/` folder as an unpacked extension to send your current LeetCode problem/code into TRACE with one click. 🧩✨

---

## ⚠️ Good to know

A few honest limitations so there are no surprises:

- 🖥️ **Execution needs the TRACE backend.** The pretty frontend alone cannot run Python/Java sessions — that’s why the live site pairs Vercel (frontend) with a hosted backend server.
- 📝 **Submit is practice-only.** In LeetCode Mode, Submit checks your visible test cases locally. It is not an official LeetCode submission and does not claim hidden-test results.
- 🛠️ **TypeScript type errors aren’t checked.** TRACE catches TypeScript syntax/runtime problems, but it is not a full TypeScript compiler.
- 🎲 **GET TEST CASES won’t guess.** If your Python/JavaScript parameters have no types, or a Standard program’s stdin format is unknown, TRACE will tell you instead of inventing inputs.
- 🧩 **Design-problem operation sequences aren’t supported yet.** Classic single-method problems work beautifully.
- 🎞️ **Very long traces are capped** to keep the app fast and safe; TRACE flags it when a trace is truncated.
- ✏️ **The editor is intentionally lightweight.** It’s a fast custom editor with highlighting and breakpoints — not a full IDE like VS Code.
- 🔒 **Hosted debugging should stay trusted.** Code runs on the backend server, so the hosted demo is meant for learning and practice — not untrusted production workloads.

---

## 💡 The TRACE promise

> If TRACE shows a variable, a line, an output, an error, or a result — it came from your code actually running.
> **Real execution. Real snapshots. Real understanding.** ✅

Now stop guessing why your code failed.
**Watch it happen.** 👀🚀
