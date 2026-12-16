import com.sun.jdi.*;
import com.sun.jdi.connect.AttachingConnector;
import com.sun.jdi.connect.Connector;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;

import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * JDI debug driver for LeetCode-style Java solutions.
 *
 * Process model:
 *   Node server  <-- stdin/stdout JSON -->  this driver
 *   this driver  <-- JDI (JDWP socket) -->  debuggee JVM running LcMain
 */
public final class LcDriver {
    static final String MARKER = "__LEETSCOPE_RESULT__";
    static final BlockingQueue<Map<String, Object>> CMDS = new LinkedBlockingQueue<>();

    static VirtualMachine vm;
    static EventRequestManager erm;
    static ThreadReference curThread;
    static StackFrame curFrame;
    static String targetMethod;
    static final Set<Integer> breakpointLines = new HashSet<>();
    static final List<BreakpointRequest> breakpointRequests = new ArrayList<>();
    static final Map<Long, ObjectReference> refs = new LinkedHashMap<>();
    static Process proc;
    static String javaBin;
    static Path sessionDir;
    static Path classesDir;
    static long startedAt;
    static volatile boolean paused;
    static volatile boolean entryHit;
    static volatile boolean finished;
    static boolean finishing;
    static Thread outPump;
    static Thread errPump;
    static boolean lastWasException;
    static int lastStepKind = StepRequest.STEP_OVER;
    static String executionMode = "leetcode";
    static String launchClass = "Solution";
    static String userFileName = "Solution.java";
    static int importShift = 0;
    static String stdinData = "";
    static final List<String> cliArgs = new ArrayList<>();
    static final Set<String> userClasses = new HashSet<>();
    static final StringBuilder outAll = new StringBuilder();
    static final StringBuilder outPending = new StringBuilder();
    static final StringBuilder errAll = new StringBuilder();
    static final StringBuilder errPending = new StringBuilder();
    static final Object outLock = new Object();
    static StepRequest stepReq;
    static MethodExitRequest exitReq;
    static ClassPrepareRequest classPrepareReq;
    static MethodEntryRequest entryReq;

    public static void main(String[] args) throws Exception {
        sessionDir = Path.of(args[0]);
        PrintStream proto = new PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true, StandardCharsets.UTF_8);
        System.setOut(proto);

        Thread reader = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    line = line.trim();
                    if (line.isEmpty()) continue;
                    try {
                        Object parsed = LcJson.parse(line);
                        if (parsed instanceof Map<?, ?> m) {
                            @SuppressWarnings("unchecked")
                            Map<String, Object> cmd = (Map<String, Object>) m;
                            CMDS.add(cmd);
                        }
                    } catch (Exception ignored) {
                    }
                }
            } catch (IOException ignored) {
            }
        }, "lc-cmd-reader");
        reader.setDaemon(true);
        reader.start();

        while (!finished) {
            Map<String, Object> cmd;
            try {
                cmd = CMDS.take();
            } catch (InterruptedException e) {
                break;
            }
            String action = str(cmd.get("cmd"));
            if ("start".equals(action)) {
                try {
                    start(cmd);
                } catch (Throwable t) {
                    emitError("start", message(t), 0, stackTrace(t));
                    finished = true;
                }
                // From here on the JDI event-loop thread owns command handling
                // (report()/awaitCommand()). If this thread kept calling
                // CMDS.take() the two consumers would race and drop commands.
                while (!finished) {
                    try {
                        Thread.sleep(100);
                    } catch (InterruptedException e) {
                        break;
                    }
                }
            } else if ("stop".equals(action) || "dispose".equals(action)) {
                kill();
                finished = true;
            }
        }
    }

    // ------------------------------------------------------------------
    // session setup
    // ------------------------------------------------------------------
    static void start(Map<String, Object> cfg) throws Exception {
        executionMode = "standard".equals(str(cfg.get("mode"))) ? "standard" : "leetcode";
        launchClass = str(cfg.get("launchClass"));
        targetMethod = str(cfg.get("method"));
        userFileName = str(cfg.get("fileName"));
        if (userFileName == null || userFileName.isBlank()) {
            userFileName = "standard".equals(executionMode) ? "Main.java" : "Solution.java";
        }
        if ("standard".equals(executionMode) && targetMethod == null) targetMethod = "main";
        if ("leetcode".equals(executionMode) || launchClass == null || launchClass.isBlank()) {
            launchClass = "Solution";
        }
        Object shift = cfg.get("importShift");
        importShift = shift instanceof Number n ? n.intValue() : 0;
        stdinData = cfg.get("stdin") == null ? "" : str(cfg.get("stdin"));
        cliArgs.clear();
        for (Object a : list(cfg.get("cliArgs"))) cliArgs.add(String.valueOf(a));
        userClasses.clear();
        for (Object c : list(cfg.get("userClasses"))) {
            if (c != null) userClasses.add(String.valueOf(c));
        }
        userClasses.add(launchClass);
        String simpleLaunch = launchClass.contains(".") ? launchClass.substring(launchClass.lastIndexOf('.') + 1) : launchClass;
        userClasses.add(simpleLaunch);
        if ("leetcode".equals(executionMode)) {
            userClasses.clear();
            userClasses.add("Solution");
        }

        startedAt = System.currentTimeMillis();
        for (Object o : list(cfg.get("breakpoints"))) {
            if (o instanceof Number n) breakpointLines.add(n.intValue());
        }

        Object compileError = compile();
        if (compileError != null) {
            @SuppressWarnings("unchecked")
            Map<String, Object> err = (Map<String, Object>) compileError;
            Map<String, Object> ev = new LinkedHashMap<>();
            ev.put("event", "error");
            ev.put("phase", "compile");
            ev.put("message", str(err.get("message")));
            ev.put("line", ((Number) err.getOrDefault("line", 0)).intValue());
            ev.put("traceback", str(err.getOrDefault("detail", "")));
            ev.put("detail", str(err.getOrDefault("detail", "")));
            ev.put("file", err.get("file"));
            ev.put("origin", err.get("origin"));
            ev.put("diagnostics", err.get("diagnostics"));
            ev.put("stdout", drainOut());
            ev.put("stderr", drainErr());
            ev.put("elapsedMs", System.currentTimeMillis() - startedAt);
            emit(LcJson.write(ev));
            finished = true;
            return;
        }

        int port = freePort();
        javaBin = Path.of(System.getProperty("java.home"), "bin",
                System.getProperty("os.name").toLowerCase().contains("win") ? "java.exe" : "java").toString();

        List<String> command = new ArrayList<>();
        command.add(javaBin);
        command.add("-agentlib:jdwp=transport=dt_socket,server=y,suspend=y,address=127.0.0.1:" + port);
        command.add("-Dfile.encoding=UTF-8");
        if ("standard".equals(executionMode)) {
            command.add("-cp");
            command.add(classesDir.toString());
            command.add(launchClass);
            command.addAll(cliArgs);
        } else {
            Path input = sessionDir.resolve("input.json");
            Files.writeString(input, LcJson.write(cfg), StandardCharsets.UTF_8);
            command.add("-cp");
            command.add(System.getProperty("java.class.path") + File.pathSeparator + classesDir);
            command.add("LcMain");
            command.add(input.toString());
        }
        ProcessBuilder pb = new ProcessBuilder(command);
        pb.directory(sessionDir.toFile());
        pb.redirectErrorStream(false);
        proc = pb.start();

        // Provide stdin for standard programs (or EOF for programs that probe it)
        // and close the stream so input-reading code sees a real end-of-file.
        try (OutputStream in = proc.getOutputStream()) {
            if ("standard".equals(executionMode) && stdinData != null && !stdinData.isEmpty()) {
                in.write(stdinData.getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException ignored) {
        }

        outPump = startPump(proc.getInputStream(), outAll, outPending);
        errPump = startPump(proc.getErrorStream(), errAll, errPending);

        AttachingConnector connector = Bootstrap.virtualMachineManager().attachingConnectors().stream()
                .filter(c -> c.name().equals("com.sun.jdi.SocketAttach"))
                .findFirst().orElseThrow(() -> new IllegalStateException("No JDWP socket connector available."));

        Map<String, Connector.Argument> connArgs = connector.defaultArguments();
        ((Connector.StringArgument) connArgs.get("hostname")).setValue("127.0.0.1");
        ((Connector.IntegerArgument) connArgs.get("port")).setValue(port);

        long deadline = System.currentTimeMillis() + 12000;
        while (true) {
            try {
                vm = connector.attach(connArgs);
                break;
            } catch (Exception e) {
                if (System.currentTimeMillis() > deadline) {
                    throw new IllegalStateException("Could not attach the Java debugger: " + e.getMessage());
                }
                Thread.sleep(120);
            }
        }

        erm = vm.eventRequestManager();

        entryReq = erm.createMethodEntryRequest();
        entryReq.addClassFilter("standard".equals(executionMode) ? launchClass : "Solution");
        entryReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
        entryReq.enable();

        ExceptionRequest exr = erm.createExceptionRequest(null, true, true);
        exr.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
        exr.enable();

        classPrepareReq = erm.createClassPrepareRequest();
        if ("standard".equals(executionMode)) {
            for (String c : userClasses) classPrepareReq.addClassFilter(c);
        } else {
            classPrepareReq.addClassFilter("Solution");
        }
        classPrepareReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
        classPrepareReq.enable();

        Thread evt = new Thread(LcDriver::eventLoop, "lc-event-loop");
        evt.setDaemon(true);
        evt.start();

        vm.resume();
    }

    static boolean isUserClass(String type) {
        if (type == null) return false;
        if (userClasses.contains(type)) return true;
        for (String c : userClasses) {
            if (type.equals(c)) return true;
            if (c.contains(".") && type.equals(c.substring(c.lastIndexOf('.') + 1))) return true;
            if (type.startsWith(c + "$")) return true;
        }
        if (type.contains(".")) {
            String simple = type.substring(type.lastIndexOf('.') + 1);
            for (String c : userClasses) {
                if (simple.equals(c) || simple.startsWith(c + "$")) return true;
            }
        }
        return "leetcode".equals(executionMode) && "Solution".equals(type);
    }

    static Thread startPump(java.io.InputStream in, StringBuilder all, StringBuilder pending) {
        Thread t = new Thread(() -> {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    synchronized (outLock) {
                        all.append(line).append('\n');
                        if (pending != null) pending.append(line).append('\n');
                        if (all.length() > 600_000) all.delete(0, all.length() - 400_000);
                        if (pending != null && pending.length() > 300_000) pending.delete(0, pending.length() - 200_000);
                    }
                }
            } catch (IOException ignored) {
            }
        }, "lc-output-pump");
        t.setDaemon(true);
        t.start();
        return t;
    }

    static boolean isSyntaxDiagnosticCode(String code) {
        if (code == null) return false;
        String c = code.toLowerCase();
        for (String s : List.of(
                "expected", "not.stmt", "illegal.start", "illegal.char", "unclosed",
                "premature.eof", "reached.end.of.file", "invalid.meth.decl",
                "class.not.allowed", "else.without.if", "catch.without.try",
                "finally.without.try", "orphaned.case", "illegal.esc.char",
                "illegal.line.end", "malformed", "not.a.statement")) {
            if (c.contains(s)) return true;
        }
        return false;
    }

    static String readFileCached(Path file, Map<Path, String> cache) {
        if (cache.containsKey(file)) return cache.get(file);
        String value = null;
        try {
            value = Files.readString(file, StandardCharsets.UTF_8);
        } catch (Exception ignored) {
        }
        cache.put(file, value);
        return value;
    }

    static int[] lineColAt(String content, long pos) {
        if (content == null || pos < 0) return null;
        int limit = (int) Math.min(pos, content.length());
        int line = 1;
        int lineStart = 0;
        for (int i = 0; i < limit; i++) {
            if (content.charAt(i) == '\n') {
                line++;
                lineStart = i + 1;
            }
        }
        return new int[]{line, limit - lineStart + 1};
    }

    static String sourceLineFrom(Path file, int line, String origin, Map<Path, String> cache) {
        if (line <= 0) return null;
        String content = readFileCached(file, cache);
        if (content == null) return null;
        String[] lines = content.split("\\r?\\n", -1);
        if (line > lines.length) return null;
        String text = lines[line - 1];
        if ("user".equals(origin) && line == 1 && importShift > 0 && text.length() >= importShift) {
            text = text.substring(importShift);
        }
        return text.length() > 500 ? text.substring(0, 500) : text;
    }

    static Object compile() throws Exception {
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) {
            return Map.of(
                    "message", "A full JDK is required to compile Java (javac was not found).",
                    "detail", "",
                    "line", 0,
                    "diagnostics", List.of());
        }
        DiagnosticCollector<JavaFileObject> diags = new DiagnosticCollector<>();
        try (StandardJavaFileManager fm = compiler.getStandardFileManager(diags, null, StandardCharsets.UTF_8)) {
            List<File> files;
            try (var stream = Files.list(sessionDir)) {
                files = stream.filter(p -> p.toString().endsWith(".java")).map(Path::toFile).collect(Collectors.toList());
            }
            if (files.isEmpty()) {
                return Map.of("message", "No Java source files were generated.", "detail", "", "line", 0,
                        "diagnostics", List.of());
            }

            classesDir = sessionDir.resolve("classes");
            Files.createDirectories(classesDir);

            Iterable<? extends JavaFileObject> units = fm.getJavaFileObjectsFromFiles(files);
            List<String> options = List.of("-g", "-nowarn", "-d", classesDir.toString(), "-encoding", "UTF-8",
                    "-classpath", System.getProperty("java.class.path"));
            boolean ok = compiler.getTask(null, fm, diags, options, null, units).call();
            if (ok) return null;

            Map<Path, String> cache = new LinkedHashMap<>();
            List<Map<String, Object>> diagnostics = new ArrayList<>();
            StringBuilder msgs = new StringBuilder();
            int firstLineNo = 0;
            String firstFile = null;
            String firstOrigin = null;
            for (Diagnostic<? extends JavaFileObject> d : diags.getDiagnostics()) {
                if (d.getKind() != Diagnostic.Kind.ERROR) continue;
                JavaFileObject src = d.getSource();
                Path sourcePath = null;
                String baseName = userFileName;
                if (src != null && src.getName() != null) {
                    try {
                        sourcePath = Path.of(src.getName());
                        baseName = sourcePath.getFileName().toString();
                    } catch (Exception ignored) {
                    }
                }
                String origin = userFileName.equals(baseName) ? "user" : "generated";
                String displayFile = "user".equals(origin) ? userFileName : baseName;
                String content = sourcePath == null ? null : readFileCached(sourcePath, cache);
                int line = d.getLineNumber() > 0 ? (int) d.getLineNumber() : 0;
                long colLong = d.getColumnNumber();
                int column = colLong > 0 ? (int) colLong : 0;
                int endLine = line;
                int endColumn = 0;
                if (sourcePath != null && d.getEndPosition() != Diagnostic.NOPOS) {
                    int[] end = lineColAt(content, d.getEndPosition());
                    if (end != null) {
                        endLine = end[0];
                        endColumn = end[1];
                    }
                }
                if (column <= 0 && sourcePath != null && d.getStartPosition() != Diagnostic.NOPOS) {
                    int[] start = lineColAt(content, d.getStartPosition());
                    if (start != null) {
                        line = start[0];
                        column = start[1];
                    }
                }
                if ("user".equals(origin) && line == 1 && importShift > 0) {
                    if (column > importShift) column -= importShift;
                    else column = 0;
                    if (endLine == 1 && endColumn > importShift) endColumn -= importShift;
                    else if (endLine == 1) endColumn = 0;
                }
                String code = d.getCode();
                boolean syntax = isSyntaxDiagnosticCode(code);
                String rawMessage = d.getMessage(null);
                String message = firstLine(rawMessage);
                String excerpt = sourcePath == null ? null : sourceLineFrom(sourcePath, line, origin, cache);
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("category", syntax ? "Syntax Error" : "Compilation Error");
                item.put("errorType", syntax ? "SyntaxError" : "CompilationError");
                item.put("message", message);
                item.put("file", displayFile);
                item.put("line", line > 0 ? line : null);
                item.put("column", column > 0 ? column : null);
                item.put("endLine", endLine > 0 ? endLine : null);
                item.put("endColumn", endColumn > 0 ? endColumn : null);
                item.put("origin", origin);
                item.put("sourceExcerpt", excerpt);
                item.put("code", code);
                item.put("details", rawMessage);
                diagnostics.add(item);
                if (firstLineNo == 0 && line > 0) {
                    firstLineNo = line;
                    firstFile = displayFile;
                    firstOrigin = origin;
                }
                msgs.append(rawMessage).append('\n');
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("message", firstLine(msgs.toString()));
            out.put("detail", msgs.toString());
            out.put("line", firstLineNo);
            out.put("file", firstFile);
            out.put("origin", firstOrigin);
            out.put("diagnostics", diagnostics);
            return out;
        }
    }

    // ------------------------------------------------------------------
    // event loop
    // ------------------------------------------------------------------
    static void eventLoop() {
        EventQueue queue = vm.eventQueue();
        while (!finished) {
            EventSet es;
            try {
                es = queue.remove();
            } catch (InterruptedException e) {
                return;
            } catch (VMDisconnectedException e) {
                finish();
                return;
            }

            for (Event ev : es) {
                try {
                    if (ev instanceof ClassPrepareEvent cpe) {
                        onClassPrepare(cpe);
                    } else if (ev instanceof MethodEntryEvent mee) {
                        String entryType = mee.method().declaringType().name();
                        boolean classMatch = "standard".equals(executionMode)
                                ? entryType.equals(launchClass)
                                : isUserClass(entryType);
                        if (targetMethod != null && targetMethod.equals(mee.method().name()) && classMatch) {
                            entryReq.disable();
                            curThread = mee.thread();
                            curFrame = curThread.frame(0);
                            paused = true;
                            report("entry");
                        } else {
                            // The class filter also matches constructors and other
                            // methods. MethodEntry events suspend the thread, so a
                            // non-target entry must be resumed.
                            try { mee.thread().resume(); } catch (Exception ignored) {}
                        }
                    } else if (ev instanceof BreakpointEvent bpe) {
                        curThread = bpe.thread();
                        curFrame = curThread.frame(0);
                        paused = true;
                        report("breakpoint");
                    } else if (ev instanceof StepEvent se) {
                        if (stepReq != null) {
                            try { erm.deleteEventRequest(stepReq); } catch (Exception ignored) {}
                            stepReq = null;
                        }
                        curThread = se.thread();
                        curFrame = curThread.frame(0);
                        paused = true;
                        report("step");
                    } else if (ev instanceof ExceptionEvent ee) {
                        handleException(ee);
                    } else if (ev instanceof VMDeathEvent) {
                        finish();
                        return;
                    }
                } catch (VMDisconnectedException de) {
                    finish();
                    return;
                } catch (Exception e) {
                    emitError("debugger", message(e), 0, stackTrace(e));
                    try { if (curThread != null) curThread.resume(); } catch (Exception ignored) {}
                }
            }
        }
    }

    static void onClassPrepare(ClassPrepareEvent cpe) {
        try {
            ReferenceType rt = cpe.referenceType();
            applyBreakpoints(rt);
        } catch (Exception ignored) {
        }
        try { cpe.thread().resume(); } catch (Exception ignored) {}
    }

    static void applyBreakpoints(ReferenceType rt) {
        breakpointRequests.removeIf(br -> {
            try {
                Location loc = br.location();
                if (loc != null && loc.declaringType().equals(rt)) {
                    try { erm.deleteEventRequest(br); } catch (Exception ignored) {}
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
        });
        for (int line : new HashSet<>(breakpointLines)) {
            try {
                List<Location> locs = rt.locationsOfLine(line);
                if (locs.isEmpty()) continue;
                BreakpointRequest br = erm.createBreakpointRequest(locs.get(0));
                br.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
                br.enable();
                breakpointRequests.add(br);
            } catch (AbsentInformationException ignored) {
            } catch (Exception ignored) {
            }
        }
    }

    static void applyAllBreakpoints() {
        for (BreakpointRequest br : new ArrayList<>(breakpointRequests)) {
            try { erm.deleteEventRequest(br); } catch (Exception ignored) {}
        }
        breakpointRequests.clear();
        if (vm == null) return;
        Set<String> seen = new HashSet<>();
        List<String> names = new ArrayList<>(userClasses);
        if (launchClass != null) names.add(launchClass);
        if ("leetcode".equals(executionMode)) names.add("Solution");
        for (String name : names) {
            try {
                for (ReferenceType rt : vm.classesByName(name)) {
                    if (seen.add(rt.name())) applyBreakpoints(rt);
                }
            } catch (Exception ignored) {
            }
        }
    }

    static String simpleName(String type) {
        if (type == null) return "Exception";
        int dot = type.lastIndexOf('.');
        return dot >= 0 ? type.substring(dot + 1) : type;
    }

    static boolean stackHasUser(ThreadReference thread) {
        try {
            for (StackFrame f : thread.frames()) {
                if (isUserClass(f.location().declaringType().name())) return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    static Location exceptionLocation(ThreadReference thread, Location throwLoc) {
        if (throwLoc != null && isUserClass(throwLoc.declaringType().name())) return throwLoc;
        try {
            for (StackFrame f : thread.frames()) {
                Location loc = f.location();
                if (isUserClass(loc.declaringType().name())) return loc;
            }
        } catch (Exception ignored) {
        }
        return throwLoc;
    }

    static String stackText(ThreadReference thread) {
        StringBuilder b = new StringBuilder();
        try {
            int n = 0;
            for (StackFrame f : thread.frames()) {
                if (n++ >= 30) break;
                Location loc = f.location();
                String cls = loc.declaringType().name();
                String method = loc.method().name();
                int line = loc.lineNumber();
                b.append("\tat ").append(cls).append('.').append(method);
                if (line > 0) b.append("(line ").append(line).append(')');
                b.append('\n');
            }
        } catch (Exception ignored) {
        }
        return b.toString();
    }

    static void handleException(ExceptionEvent ee) {
        try {
            Location throwLoc = ee.location();
            Location catchLoc = ee.catchLocation();
            String throwType = throwLoc == null ? "" : throwLoc.declaringType().name();
            String catchType = catchLoc == null ? "" : catchLoc.declaringType().name();
            boolean inUser = isUserClass(throwType);
            boolean caughtByUser = isUserClass(catchType);
            boolean caughtByHarness = "LcMain".equals(catchType);
            // User code that handles its own exception should keep running. If a
            // step is in flight, re-arm it so tracing continues in the handler.
            if (caughtByUser) {
                try {
                    if (stepReq != null) {
                        try { erm.deleteEventRequest(stepReq); } catch (Exception ignored) {}
                        stepReq = null;
                        startStep(lastStepKind);
                    } else {
                        ee.thread().resume();
                    }
                } catch (Exception ignored) {
                }
                return;
            }
            // Ignore exceptions handled entirely inside the JDK or the debugger.
            if (!inUser && !caughtByHarness && !stackHasUser(ee.thread())) {
                try { ee.thread().resume(); } catch (Exception ignored) {}
                return;
            }

            ObjectReference exc = ee.exception();
            String type = exc == null ? "Exception" : exc.referenceType().name();
            String msg = detailMessage(exc);
            curThread = ee.thread();
            curFrame = curThread.frame(0);
            paused = true;
            lastWasException = true;
            boolean terminal = !caughtByUser;
            String message = type + (msg.isEmpty() ? "" : ": " + msg);
            Location loc = exceptionLocation(curThread, throwLoc);
            int line = 0;
            try {
                if (loc != null) line = Math.max(0, loc.lineNumber());
            } catch (Exception ignored) {
            }
            String stack = stackText(curThread);
            String traceback = message + (stack.isEmpty() ? "" : "\n" + stack);
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("message", message);
            err.put("type", type);
            err.put("errorType", simpleName(type));
            err.put("terminal", terminal);
            err.put("traceback", traceback);
            err.put("stack", stack);
            err.put("line", line);
            err.put("file", userFileName);
            err.put("origin", "user");
            err.put("phase", "runtime");
            report("exception", LcJson.write(err));
        } catch (Exception e) {
            emitError("debugger", message(e), 0, stackTrace(e));
        }
    }

    // ------------------------------------------------------------------
    // pause / command handling
    // ------------------------------------------------------------------
    static void report(String reason) {
        report(reason, null);
    }

    static void report(String reason, String errorJson) {
        StringBuilder b = new StringBuilder(8192);
        try {
            b.append("{\"event\":\"paused\",\"reason\":").append(LcJson.quote(reason)).append(',');
            b.append("\"line\":").append(curFrame.location().lineNumber()).append(',');
            b.append("\"frames\":[");
            List<StackFrame> frames = curThread.frames();
            int n = Math.min(frames.size(), 30);
            for (int i = 0; i < n; i++) {
                StackFrame f = frames.get(i);
                if (i > 0) b.append(',');
                Location loc = f.location();
                String type = loc.declaringType().name();
                b.append('{')
                        .append("\"id\":").append(LcJson.quote(String.valueOf(i))).append(',')
                        .append("\"name\":").append(LcJson.quote(f.location().method().name())).append(',')
                        .append("\"line\":").append(loc.lineNumber()).append(',')
                        .append("\"depth\":").append(i).append(',')
                        .append("\"user\":").append(isUserClass(type)).append(',')
                        .append("\"class\":").append(LcJson.quote(type)).append('}');
            }
            b.append("],\"scopes\":[");
            b.append("{\"name\":\"Locals\",\"variables\":[");
            boolean first = true;
            try {
                List<LocalVariable> vars = curFrame.visibleVariables();
                Map<LocalVariable, Value> values = curFrame.getValues(vars);
                for (LocalVariable var : vars) {
                    Value v = values.get(var);
                    if (!first) b.append(',');
                    first = false;
                    b.append(describe(v, var.name()));
                }
            } catch (AbsentInformationException ignored) {
            }
            b.append("]}],");
            if (errorJson != null) {
                b.append("\"error\":").append(errorJson).append(',');
            }
            b.append("\"stdout\":").append(LcJson.quote(drainOut())).append(',');
            b.append("\"stderr\":").append(LcJson.quote(drainErr())).append(',');
            b.append("\"elapsedMs\":").append(System.currentTimeMillis() - startedAt).append('}');
            emit(b.toString());
        } catch (Exception e) {
            emitError("debugger", message(e), 0, stackTrace(e));
            return;
        }
        awaitCommand(false);
    }

    static void awaitCommand(boolean fromException) {
        while (true) {
            Map<String, Object> cmd;
            try {
                cmd = CMDS.take();
            } catch (InterruptedException e) {
                kill();
                return;
            }
            String action = str(cmd.get("cmd"));
            if (action == null) continue;
            try {
                switch (action) {
                    case "step" -> {
                        String mode = str(cmd.getOrDefault("mode", "over"));
                        lastWasException = false;
                        int kind = switch (mode) {
                            case "into" -> StepRequest.STEP_INTO;
                            case "out" -> StepRequest.STEP_OUT;
                            default -> StepRequest.STEP_OVER;
                        };
                        if (kind == StepRequest.STEP_OUT && !hasUserCaller()) {
                            entryReq.disable();
                            curThread.resume();
                            return;
                        }
                        lastStepKind = kind;
                        startStep(kind);
                        return;
                    }
                    case "resume" -> {
                        lastWasException = false;
                        curThread.resume();
                        return;
                    }
                    case "eval" -> {
                        String expr = str(cmd.getOrDefault("expr", ""));
                        try {
                            emit("{\"event\":\"evalResult\",\"ok\":true,\"value\":" + evalDescribe(expr) + "}");
                        } catch (Throwable t) {
                            emit("{\"event\":\"evalResult\",\"ok\":false,\"error\":"
                                    + LcJson.quote(message(t)) + "}");
                        }
                    }
                    case "expand" -> {
                        String ref = str(cmd.get("ref"));
                        emit("{\"event\":\"expanded\",\"ref\":" + LcJson.quote(ref)
                                + ",\"children\":[" + expand(ref) + "]}");
                    }
                    case "breakpoints" -> {
                        breakpointLines.clear();
                        for (Object o : list(cmd.get("lines"))) {
                            if (o instanceof Number num) breakpointLines.add(num.intValue());
                        }
                        if (vm != null) applyAllBreakpoints();
                    }
                    case "dispose" -> {
                        kill();
                        return;
                    }
                    default -> {
                    }
                }
            } catch (VMDisconnectedException de) {
                finish();
                return;
            } catch (Exception e) {
                emitError("debugger", message(e), 0, stackTrace(e));
            }
        }
    }

    static boolean hasUserCaller() {
        try {
            if (curThread.frameCount() < 2) return false;
            return isUserClass(curThread.frame(1).location().declaringType().name());
        } catch (Exception e) {
            return false;
        }
    }

    static void startStep(int kind) throws Exception {
        if (stepReq != null) {
            try { erm.deleteEventRequest(stepReq); } catch (Exception ignored) {}
            stepReq = null;
        }
        stepReq = erm.createStepRequest(curThread, StepRequest.STEP_LINE, kind);
        Set<String> filters = new HashSet<>(userClasses);
        if (launchClass != null) filters.add(launchClass);
        if ("leetcode".equals(executionMode) || filters.isEmpty()) filters.add("Solution");
        for (String f : filters) {
            try { stepReq.addClassFilter(f); } catch (Exception ignored) {}
        }
        stepReq.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD);
        stepReq.enable();
        curThread.resume();
    }

    // ------------------------------------------------------------------
    // values
    // ------------------------------------------------------------------
    static String describe(Value v, String name) {
        return describe(v, name, 0, 2);
    }

    static String describe(Value v, String name, int depth, int maxDepth) {
        StringBuilder b = new StringBuilder(256);
        b.append('{').append("\"name\":").append(LcJson.quote(name)).append(',');
        if (v == null || v instanceof VoidValue) {
            b.append("\"type\":\"null\",\"value\":\"null\",\"kind\":\"none\"}");
            return b.toString();
        }
        String typeName = v.type() == null ? "?" : v.type().name();
        if (v instanceof PrimitiveValue pv) {
            String val;
            if (v instanceof BooleanValue bv) {
                val = bv.booleanValue() ? "true" : "false";
                b.append("\"type\":\"boolean\",\"kind\":\"bool\"");
            } else if (v instanceof CharValue cv) {
                val = String.valueOf(cv.charValue());
                b.append("\"type\":\"char\",\"kind\":\"string\"");
            } else {
                val = pv.toString();
                b.append("\"type\":").append(LcJson.quote(typeName)).append(",\"kind\":\"number\"");
            }
            b.append(",\"value\":").append(LcJson.quote(val)).append('}');
            return b.toString();
        }
        if (v instanceof StringReference sr) {
            b.append("\"type\":\"String\",\"kind\":\"string\",\"value\":")
                    .append(LcJson.quote("\"" + sr.value() + "\"")).append('}');
            return b.toString();
        }
        if (v instanceof ArrayReference ar) {
            b.append("\"type\":").append(LcJson.quote(shortType(ar))).append(",\"kind\":\"collection\"");
            b.append(",\"value\":").append(LcJson.quote(previewArray(ar)));
            b.append(",\"expandable\":true,\"ref\":").append(LcJson.quote("r" + ar.uniqueID()));
            refs.put(ar.uniqueID(), ar);
            if (depth < maxDepth && ar.length() > 0) {
                b.append(",\"children\":[");
                int n = Math.min(ar.length(), 60);
                for (int i = 0; i < n; i++) {
                    if (i > 0) b.append(',');
                    b.append(describe(ar.getValue(i), String.valueOf(i), depth + 1, maxDepth));
                }
                b.append(']');
            }
            b.append('}');
            return b.toString();
        }
        if (v instanceof ObjectReference or) {
            b.append("\"type\":").append(LcJson.quote(shortType(or))).append(",\"kind\":\"object\"");
            b.append(",\"value\":").append(LcJson.quote(previewObject(or)));
            b.append(",\"expandable\":true,\"ref\":").append(LcJson.quote("r" + or.uniqueID()));
            refs.put(or.uniqueID(), or);
            if (depth < maxDepth) {
                String kids = childrenJson(or, depth + 1, maxDepth);
                if (!kids.isEmpty()) b.append(",\"children\":[").append(kids).append(']');
            }
            b.append('}');
            return b.toString();
        }
        b.append("\"type\":").append(LcJson.quote(typeName)).append(",\"kind\":\"unknown\",\"value\":")
                .append(LcJson.quote(String.valueOf(v))).append('}');
        return b.toString();
    }

    static String expand(String ref) {
        if (ref == null || ref.length() < 2) return "";
        long id;
        try {
            id = Long.parseLong(ref.substring(1));
        } catch (Exception e) {
            return "";
        }
        ObjectReference or = refs.get(id);
        if (or == null) return "";
        if (or instanceof ArrayReference ar) {
            StringBuilder b = new StringBuilder();
            int n = Math.min(ar.length(), 200);
            for (int i = 0; i < n; i++) {
                if (i > 0) b.append(',');
                b.append(describe(ar.getValue(i), String.valueOf(i), 1, 2));
            }
            return b.toString();
        }
        return childrenJson(or, 1, 2);
    }

    static String childrenJson(ObjectReference or, int depth, int maxDepth) {
        StringBuilder b = new StringBuilder();
        List<Field> fields = new ArrayList<>();
        for (Field f : or.referenceType().allFields()) {
            if (f.isStatic() || f.isSynthetic()) continue;
            fields.add(f);
        }
        boolean first = true;
        for (Field f : fields) {
            try {
                Value val = or.getValue(f);
                if (!first) b.append(',');
                first = false;
                b.append(describe(val, f.name(), depth, maxDepth));
            } catch (Exception ignored) {
            }
        }
        return b.toString();
    }

    static String previewArray(ArrayReference ar) {
        StringBuilder b = new StringBuilder("[");
        int n = Math.min(ar.length(), 12);
        for (int i = 0; i < n; i++) {
            if (i > 0) b.append(", ");
            b.append(simple(ar.getValue(i)));
        }
        if (ar.length() > n) b.append(", ...");
        return b.append(']').toString();
    }

    static String previewObject(ObjectReference or) {
        String type = shortType(or);
        if ("ListNode".equals(type)) return linkedPreview(or);
        if ("TreeNode".equals(type)) {
            StringBuilder b = new StringBuilder("TreeNode(");
            try {
                Field vf = or.referenceType().fieldByName("val");
                if (vf != null) b.append(simple(or.getValue(vf)));
            } catch (Exception ignored) {
            }
            return b.append(')').toString();
        }
        StringBuilder b = new StringBuilder(type).append('(');
        int count = 0;
        for (Field f : or.referenceType().allFields()) {
            if (f.isStatic() || f.isSynthetic()) continue;
            if (count >= 4) { b.append(", ..."); break; }
            if (count > 0) b.append(", ");
            try {
                b.append(f.name()).append('=').append(simple(or.getValue(f)));
            } catch (Exception e) {
                b.append(f.name()).append("=?");
            }
            count++;
        }
        return b.append(')').toString();
    }

    static String linkedPreview(ObjectReference or) {
        StringBuilder b = new StringBuilder("[");
        ObjectReference node = or;
        int guard = 0;
        while (node != null && guard++ < 12) {
            try {
                Field vf = node.referenceType().fieldByName("val");
                Value v = vf == null ? null : node.getValue(vf);
                if (guard > 1) b.append(", ");
                b.append(simple(v));
                Field nf = node.referenceType().fieldByName("next");
                Value next = nf == null ? null : node.getValue(nf);
                node = next instanceof ObjectReference o ? o : null;
            } catch (Exception e) {
                break;
            }
        }
        return b.append(']').toString();
    }

    static String simple(Value v) {
        if (v == null) return "null";
        if (v instanceof StringReference sr) return "\"" + sr.value() + "\"";
        if (v instanceof CharValue cv) return "'" + cv.charValue() + "'";
        if (v instanceof ObjectReference or) {
            if (or instanceof ArrayReference ar) return previewArray(ar);
            return shortType(or) + "@" + or.uniqueID();
        }
        return String.valueOf(v);
    }

    static String shortType(ObjectReference or) {
        String n = or.referenceType().name();
        int dot = n.lastIndexOf('.');
        return dot >= 0 ? n.substring(dot + 1) : n;
    }

    static String detailMessage(ObjectReference exc) {
        if (exc == null) return "";
        try {
            Field f = null;
            ReferenceType t = exc.referenceType();
            while (t != null) {
                f = t.fieldByName("detailMessage");
                if (f != null) break;
                if (!(t instanceof ClassType ct)) break;
                t = ct.superclass();
            }
            if (f != null) {
                Value v = exc.getValue(f);
                if (v instanceof StringReference sr) return sr.value();
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    // ------------------------------------------------------------------
    // tiny expression evaluator (paths, indexing, arithmetic)
    // ------------------------------------------------------------------
    static String evalDescribe(String expr) throws Exception {
        EvalParser p = new EvalParser(expr);
        Object v = p.parseExpression();
        p.ws();
        if (!p.eof()) throw new IllegalArgumentException("Unsupported expression: " + p.s.substring(p.i));
        if (v instanceof Value val) return describe(val, expr);
        return boxedDescribe(v, expr);
    }

    static String boxedDescribe(Object v, String name) {
        StringBuilder b = new StringBuilder("{");
        b.append("\"name\":").append(LcJson.quote(name));
        if (v == null) return b.append(",\"type\":\"null\",\"value\":\"null\",\"kind\":\"none\"}").toString();
        if (v instanceof Boolean bo) {
            return b.append(",\"type\":\"boolean\",\"kind\":\"bool\",\"value\":")
                    .append(LcJson.quote(bo ? "true" : "false")).append('}').toString();
        }
        if (v instanceof String str) {
            return b.append(",\"type\":\"String\",\"kind\":\"string\",\"value\":")
                    .append(LcJson.quote("\"" + str + "\"")).append('}').toString();
        }
        if (v instanceof Character ch) {
            return b.append(",\"type\":\"char\",\"kind\":\"string\",\"value\":")
                    .append(LcJson.quote(String.valueOf(ch))).append('}').toString();
        }
        if (v instanceof Number n) {
            double d = n.doubleValue();
            String val = (d == Math.rint(d) && Math.abs(d) < 9e15) ? String.valueOf((long) d) : String.valueOf(d);
            return b.append(",\"type\":\"number\",\"kind\":\"number\",\"value\":")
                    .append(LcJson.quote(val)).append('}').toString();
        }
        return b.append(",\"type\":\"object\",\"kind\":\"object\",\"value\":")
                .append(LcJson.quote(String.valueOf(v))).append('}').toString();
    }

    static final class EvalParser {
        final String s;
        int i;

        EvalParser(String s) { this.s = s; }

        boolean eof() { return i >= s.length(); }

        void ws() { while (!eof() && Character.isWhitespace(s.charAt(i))) i++; }

        String rest() { return s.substring(Math.min(i, s.length())); }

        Object parseExpression() {
            Object left = parseAdditive();
            while (true) {
                ws();
                String op = null;
                if (s.startsWith("==", i)) op = "==";
                else if (s.startsWith("!=", i)) op = "!=";
                else if (s.startsWith("<=", i)) op = "<=";
                else if (s.startsWith(">=", i)) op = ">=";
                else if (s.startsWith("&&", i)) op = "&&";
                else if (s.startsWith("||", i)) op = "||";
                if (op == null) return left;
                i += op.length();
                Object right = parseAdditive();
                left = binary(op, left, right);
            }
        }

        Object parseAdditive() {
            Object left = parseMultiplicative();
            while (true) {
                ws();
                if (eof()) return left;
                char c = s.charAt(i);
                if (c != '+' && c != '-') return left;
                i++;
                Object right = parseMultiplicative();
                left = c == '+' ? add(left, right) : num(left, right, '-');
            }
        }

        Object parseMultiplicative() {
            Object left = parseUnary();
            while (true) {
                ws();
                if (eof()) return left;
                char c = s.charAt(i);
                if (c != '*' && c != '/' && c != '%') return left;
                i++;
                Object right = parseUnary();
                left = num(left, right, c);
            }
        }

        Object parseUnary() {
            ws();
            if (!eof() && s.charAt(i) == '-') {
                i++;
                return -toNum(parseUnary());
            }
            if (!eof() && s.charAt(i) == '!') {
                i++;
                return !toBool(parseUnary());
            }
            return parsePostfix(parsePrimary());
        }

        Object parsePostfix(Object base) {
            while (true) {
                ws();
                if (eof()) return base;
                char c = s.charAt(i);
                if (c == '.') {
                    i++;
                    ws();
                    int start = i;
                    while (!eof() && (Character.isLetterOrDigit(s.charAt(i)) || s.charAt(i) == '_')) i++;
                    String field = s.substring(start, i);
                    base = field(base, field);
                } else if (c == '[') {
                    i++;
                    Object idx = parseExpression();
                    ws();
                    if (eof() || s.charAt(i) != ']') throw new IllegalArgumentException("Expected ']'");
                    i++;
                    base = index(base, idx);
                } else {
                    return base;
                }
            }
        }

        Object parsePrimary() {
            ws();
            if (eof()) throw new IllegalArgumentException("Unexpected end of expression");
            char c = s.charAt(i);
            if (c == '(') {
                i++;
                Object v = parseExpression();
                ws();
                if (eof() || s.charAt(i) != ')') throw new IllegalArgumentException("Expected ')'");
                i++;
                return v;
            }
            if (c == '"' || c == '\'') {
                char q = c;
                i++;
                StringBuilder b = new StringBuilder();
                while (!eof() && s.charAt(i) != q) {
                    char ch = s.charAt(i++);
                    if (ch == '\\' && !eof()) ch = s.charAt(i++);
                    b.append(ch);
                }
                if (eof()) throw new IllegalArgumentException("Unterminated string");
                i++;
                return q == '"' ? b.toString() : (b.length() > 0 ? b.charAt(0) : '\0');
            }
            if (Character.isDigit(c)) {
                int start = i;
                while (!eof() && (Character.isDigit(s.charAt(i)) || s.charAt(i) == '.')) i++;
                return Double.parseDouble(s.substring(start, i));
            }
            if (Character.isJavaIdentifierStart(c)) {
                int start = i;
                while (!eof() && Character.isJavaIdentifierPart(s.charAt(i))) i++;
                String id = s.substring(start, i);
                if (id.equals("true")) return Boolean.TRUE;
                if (id.equals("false")) return Boolean.FALSE;
                if (id.equals("null")) return null;
                return resolve(id);
            }
            throw new IllegalArgumentException("Unexpected character: " + c);
        }

        Object resolve(String name) {
            try {
                LocalVariable lv = curFrame.visibleVariableByName(name);
                if (lv != null) return curFrame.getValue(lv);
            } catch (Exception ignored) {
            }
            try {
                if (name.equals("this")) return curFrame.thisObject();
                ObjectReference self = curFrame.thisObject();
                if (self != null) {
                    Field f = findField(self, name);
                    if (f != null) return self.getValue(f);
                }
            } catch (Exception ignored) {
            }
            throw new IllegalArgumentException("Unknown variable: " + name);
        }

        static Field findField(ObjectReference or, String name) {
            ReferenceType t = or.referenceType();
            while (t != null) {
                Field f = t.fieldByName(name);
                if (f != null) return f;
                if (!(t instanceof ClassType ct)) break;
                t = ct.superclass();
            }
            return null;
        }

        static Object field(Object base, String name) {
            if (base instanceof ObjectReference or) {
                if (or instanceof ArrayReference ar) {
                    if (name.equals("length")) return (double) ar.length();
                    throw new IllegalArgumentException("Array has no field " + name);
                }
                Field f = findField(or, name);
                if (f == null) throw new IllegalArgumentException("No field " + name + " on " + shortType(or));
                try {
                    return or.getValue(f);
                } catch (Exception e) {
                    throw new IllegalArgumentException("Cannot read field " + name);
                }
            }
            if (base instanceof String str && name.equals("length")) return (double) str.length();
            if (base == null) throw new IllegalArgumentException("Cannot read field " + name + " of null");
            throw new IllegalArgumentException("Cannot read field " + name);
        }

        static Object index(Object base, Object idxObj) {
            int idx = (int) toNum(idxObj);
            if (base instanceof ArrayReference ar) {
                if (idx < 0 || idx >= ar.length()) throw new IllegalArgumentException("Index out of bounds: " + idx);
                return ar.getValue(idx);
            }
            if (base instanceof String str) {
                if (idx < 0 || idx >= str.length()) throw new IllegalArgumentException("Index out of bounds: " + idx);
                return str.charAt(idx);
            }
            throw new IllegalArgumentException("Cannot index this value");
        }

        static double toNum(Object v) {
            if (v instanceof PrimitiveValue pv) {
                if (pv instanceof BooleanValue bv) return bv.booleanValue() ? 1 : 0;
                if (pv instanceof CharValue cv) return cv.charValue();
                return Double.parseDouble(pv.toString());
            }
            if (v instanceof Number n) return n.doubleValue();
            if (v instanceof Character c) return c;
            if (v instanceof Boolean b) return b ? 1 : 0;
            throw new IllegalArgumentException("Not a number");
        }

        static boolean toBool(Object v) {
            if (v instanceof Boolean b) return b;
            if (v instanceof BooleanValue bv) return bv.booleanValue();
            return toNum(v) != 0;
        }

        static Object binary(String op, Object a, Object b) {
            switch (op) {
                case "==" -> { return eq(a, b); }
                case "!=" -> { return !eq(a, b); }
                case "<" -> { return toNum(a) < toNum(b); }
                case ">" -> { return toNum(a) > toNum(b); }
                case "<=" -> { return toNum(a) <= toNum(b); }
                case ">=" -> { return toNum(a) >= toNum(b); }
                case "&&" -> { return toBool(a) && toBool(b); }
                case "||" -> { return toBool(a) || toBool(b); }
                default -> throw new IllegalArgumentException("Unknown operator " + op);
            }
        }

        static boolean eq(Object a, Object b) {
            if (a == null || b == null) return a == b;
            if (a instanceof PrimitiveValue || b instanceof PrimitiveValue) return toNum(a) == toNum(b);
            if (a instanceof Number || b instanceof Number) return toNum(a) == toNum(b);
            if (a instanceof Boolean || b instanceof Boolean) return toBool(a) == toBool(b);
            return String.valueOf(a).equals(String.valueOf(b));
        }

        static Object add(Object a, Object b) {
            if (a instanceof String || b instanceof String) return str(a) + str(b);
            return toNum(a) + toNum(b);
        }

        static Object num(Object a, Object b, char op) {
            double x = toNum(a);
            double y = toNum(b);
            return switch (op) {
                case '-' -> x - y;
                case '*' -> x * y;
                case '/' -> x / y;
                case '%' -> x % y;
                default -> throw new IllegalArgumentException("Unknown operator " + op);
            };
        }

        static String str(Object v) {
            if (v instanceof String s) return s;
            if (v instanceof Character c) return String.valueOf(c);
            if (v == null) return "null";
            if (v instanceof PrimitiveValue pv) return pv.toString();
            return String.valueOf(v);
        }
    }

    // ------------------------------------------------------------------
    // lifecycle / io
    // ------------------------------------------------------------------
    static synchronized void finish() {
        if (finishing || finished) return;
        finishing = true;
        try {
            Integer exitCode = null;
            try {
                if (proc != null && proc.waitFor(1500, TimeUnit.MILLISECONDS)) {
                    exitCode = proc.exitValue();
                }
            } catch (Exception ignored) {
            }
            try { if (vm != null) vm.dispose(); } catch (Exception ignored) {}
            try { if (outPump != null) outPump.join(1500); } catch (InterruptedException ignored) {}
            try { if (errPump != null) errPump.join(1500); } catch (InterruptedException ignored) {}
            try { if (proc != null && proc.isAlive()) proc.destroy(); } catch (Exception ignored) {}

            String all;
            String errAllText;
            synchronized (outLock) {
                all = outAll.toString();
                errAllText = errAll.toString();
            }
            String pendingOut = drainOut();
            String pendingErr = drainErr();
            long elapsed = System.currentTimeMillis() - startedAt;

            if (!"standard".equals(executionMode)) {
                int idx = all.lastIndexOf(MARKER);
                String parsedJson = null;
                boolean markerOk = false;
                if (idx >= 0) {
                    int mi = pendingOut.lastIndexOf(MARKER);
                    if (mi >= 0) pendingOut = pendingOut.substring(0, mi);
                    int nl = all.indexOf('\n', idx);
                    String line = nl >= 0 ? all.substring(idx + MARKER.length(), nl) : all.substring(idx + MARKER.length());
                    try {
                        Object parsed = LcJson.parse(line);
                        if (parsed instanceof Map<?, ?> m) {
                            Map<String, Object> res = cast(m);
                            if (Boolean.TRUE.equals(res.get("ok"))) {
                                parsedJson = LcJson.write(res.get("value"));
                                markerOk = true;
                                Map<String, Object> ev = new LinkedHashMap<>();
                                ev.put("event", "finished");
                                Map<String, Object> result = new LinkedHashMap<>();
                                result.put("value", res.get("value"));
                                result.put("lc", res.get("value"));
                                ev.put("result", result);
                                ev.put("stdout", pendingOut);
                                ev.put("stderr", pendingErr);
                                ev.put("exitCode", 0);
                                ev.put("elapsedMs", elapsed);
                                emit(LcJson.write(ev));
                            } else {
                                parsedJson = str(res.get("error"));
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
                if (markerOk) return;
                String err = parsedJson != null ? parsedJson : errAllText.trim();
                if (err.isEmpty()) err = "The Java program exited without producing a result.";
                String errorType = "RuntimeException";
                int colon = err.indexOf(':');
                if (colon > 0) {
                    String head = err.substring(0, colon).trim();
                    if (!head.contains(" ")) {
                        errorType = simpleName(head);
                    }
                }
                Map<String, Object> ev = new LinkedHashMap<>();
                ev.put("event", "error");
                ev.put("phase", "runtime");
                ev.put("message", firstLine(err));
                ev.put("errorType", errorType);
                ev.put("traceback", err);
                ev.put("stdout", pendingOut);
                ev.put("stderr", pendingErr);
                ev.put("exitCode", exitCode);
                ev.put("file", userFileName);
                ev.put("origin", "user");
                ev.put("elapsedMs", elapsed);
                emit(LcJson.write(ev));
                return;
            }

            // Standard Mode: no result marker exists. The JVM's own uncaught
            // exception text is the only reliable source for a runtime failure.
            java.util.regex.Matcher uncaught = java.util.regex.Pattern
                    .compile("(?m)^Exception in thread \"[^\"]+\" ([^:\\r\\n]+)(?:: (.*))?$")
                    .matcher(errAllText);
            if ((exitCode == null || exitCode != 0) && uncaught.find()) {
                String type = uncaught.group(1).trim();
                String msg = uncaught.group(2) == null ? "" : uncaught.group(2).trim();
                int line = 0;
                try {
                    java.util.regex.Matcher lm = java.util.regex.Pattern
                            .compile(java.util.regex.Pattern.quote(userFileName) + ":(\\d+)")
                            .matcher(errAllText);
                    if (lm.find()) line = Integer.parseInt(lm.group(1));
                } catch (Exception ignored) {
                }
                Map<String, Object> ev = new LinkedHashMap<>();
                ev.put("event", "error");
                ev.put("phase", "runtime");
                ev.put("message", type + (msg.isEmpty() ? "" : ": " + msg));
                ev.put("errorType", simpleName(type));
                ev.put("traceback", errAllText);
                ev.put("stack", errAllText);
                ev.put("line", line);
                ev.put("file", userFileName);
                ev.put("origin", "user");
                ev.put("stdout", pendingOut);
                ev.put("stderr", pendingErr);
                ev.put("exitCode", exitCode);
                ev.put("elapsedMs", elapsed);
                emit(LcJson.write(ev));
                return;
            }
            Map<String, Object> ev = new LinkedHashMap<>();
            ev.put("event", "finished");
            ev.put("result", null);
            ev.put("stdout", pendingOut);
            ev.put("stderr", pendingErr);
            ev.put("exitCode", exitCode == null ? 0 : exitCode);
            ev.put("elapsedMs", elapsed);
            emit(LcJson.write(ev));
        } finally {
            finished = true;
        }
    }

    static void kill() {
        finished = true;
        try { if (vm != null) vm.exit(0); } catch (Exception ignored) {}
        try { if (proc != null) proc.destroyForcibly(); } catch (Exception ignored) {}
    }

    static void emit(String json) {
        synchronized (outLock) {
            System.out.println(json);
            System.out.flush();
        }
    }

    static void emitError(String phase, String message, int line, String detail) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("event", "error");
        ev.put("phase", phase);
        ev.put("message", message);
        ev.put("errorType", "Java" + (phase == null ? "Error" : Character.toUpperCase(phase.charAt(0)) + phase.substring(1) + "Error"));
        ev.put("line", line);
        ev.put("traceback", detail == null ? message : detail);
        ev.put("file", userFileName);
        ev.put("origin", "user");
        ev.put("stdout", drainOut());
        ev.put("stderr", drainErr());
        ev.put("elapsedMs", System.currentTimeMillis() - startedAt);
        emit(LcJson.write(ev));
    }

    static String drainOut() {
        synchronized (outLock) {
            String s = outPending.toString();
            outPending.setLength(0);
            return s;
        }
    }

    static String drainErr() {
        synchronized (outLock) {
            String s = errPending.toString();
            errPending.setLength(0);
            return s;
        }
    }

    static int freePort() throws IOException {
        try (ServerSocket s = new ServerSocket(0)) {
            s.setReuseAddress(true);
            return s.getLocalPort();
        }
    }

    @SuppressWarnings("unchecked")
    static List<Object> list(Object o) {
        if (o instanceof List<?> l) return (List<Object>) l;
        return List.of();
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> cast(Map<?, ?> m) {
        return (Map<String, Object>) m;
    }

    static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    static String message(Throwable t) {
        return t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage());
    }

    static String firstLine(String s) {
        if (s == null) return "Unknown error";
        for (String line : s.split("\n")) {
            if (!line.isBlank()) return line.trim();
        }
        return s;
    }

    static String stackTrace(Throwable t) {
        StringBuilder b = new StringBuilder();
        for (StackTraceElement e : t.getStackTrace()) {
            b.append("\tat ").append(e).append('\n');
        }
        return b.toString();
    }
}
