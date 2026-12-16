#!/usr/bin/env python3
"""
LeetScope - Python debug engine.

Runs a LeetCode-style solution unchanged and implements real line-level
debugging with sys.settrace. Communicates with the Node server using
newline-delimited JSON on stdout / stdin.

Events (stdout):
  {"event":"ready"}
  {"event":"paused","line":N,"frames":[...],"scopes":[...],"stdout":"..."}
  {"event":"finished","result":{...},"stdout":"...","elapsedMs":N}
  {"event":"error","message":...,"line":N,"traceback":"..."}
  {"event":"evalResult","ok":true,"value":{...}}
  {"event":"expanded","children":[...]}
"""

import sys
import json
import threading
import queue
import io
import time
import types
import traceback as tb_mod
import inspect as inspect_mod
import collections as collections_mod

PROTO = sys.__stdout__
USER_FILE = "<solution>"

# ---------------------------------------------------------------------------
# protocol
# ---------------------------------------------------------------------------
_emit_lock = threading.Lock()


def _json_default(o):
    if isinstance(o, (set, frozenset)):
        return list(o)
    try:
        return repr(o)
    except Exception:
        return "<unserializable>"


def emit(obj):
    try:
        data = json.dumps(obj, default=_json_default, ensure_ascii=False)
    except Exception:
        data = json.dumps({"event": "error", "message": "unserializable event"})
    with _emit_lock:
        PROTO.write(data + "\n")
        PROTO.flush()


def format_user_exception(exc_type, exc_value, exc_tb):
    """Format a traceback without exposing the debugger's own driver frames."""
    try:
        frames = [f for f in tb_mod.extract_tb(exc_tb) if f.filename == USER_FILE]
    except Exception:
        frames = []
    parts = []
    if frames:
        parts.append("Traceback (most recent call last):\n")
        parts.extend(tb_mod.format_list(frames))
    parts.extend(tb_mod.format_exception_only(exc_type, exc_value))
    return "".join(parts)[-8000:]


def exception_location(exc_tb):
    """Return the deepest user frame location without inventing missing data."""
    try:
        frames = [f for f in tb_mod.extract_tb(exc_tb) if f.filename == USER_FILE]
    except Exception:
        frames = []
    if not frames:
        return {"line": None, "column": None, "endLine": None, "endColumn": None}
    last = frames[-1]
    colno = getattr(last, "colno", None)
    end_colno = getattr(last, "end_colno", None)
    # Python colno is 0-based; convert to 1-based columns for UI/editor use.
    column = colno + 1 if isinstance(colno, int) else None
    end_column = end_colno + 1 if isinstance(end_colno, int) else None
    return {
        "line": last.lineno,
        "column": column,
        "endLine": last.lineno,
        "endColumn": end_column,
    }


def user_stack_text(exc_tb):
    try:
        frames = [f for f in tb_mod.extract_tb(exc_tb) if f.filename == USER_FILE]
    except Exception:
        frames = []
    return "".join(tb_mod.format_list(frames))


# ---------------------------------------------------------------------------
# stdout capture
# ---------------------------------------------------------------------------
class Tee(io.TextIOBase):
    def __init__(self):
        self.buf = []
        self.size = 0
        self.lock = threading.Lock()
        self.limit = 400_000

    def write(self, s):
        if not isinstance(s, str):
            s = str(s)
        with self.lock:
            if self.size < self.limit:
                self.buf.append(s)
                self.size += len(s)
        return len(s)

    def flush(self):
        pass

    def drain(self):
        with self.lock:
            out = "".join(self.buf)
            self.buf = []
            self.size = 0
            return out


STDOUT = Tee()
STDERR = Tee()


# ---------------------------------------------------------------------------
# types injected into the user's namespace (LeetCode provides these for free)
# ---------------------------------------------------------------------------
PRELUDE = r"""
from typing import *
import typing
import collections
import heapq
import bisect
import itertools
import functools
import math
import re
import string
import random
import sys

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

class Node:
    def __init__(self, val=0, neighbors=None, left=None, right=None, next=None, children=None):
        self.val = val
        self.neighbors = neighbors if neighbors is not None else []
        self.left = left
        self.right = right
        self.next = next
        self.children = children if children is not None else []

class Employee:
    def __init__(self, id=0, importance=0, subordinates=None):
        self.id = id
        self.importance = importance
        self.subordinates = subordinates if subordinates is not None else []
"""


# ---------------------------------------------------------------------------
# value introspection
# ---------------------------------------------------------------------------
MAX_PREVIEW_ITEMS = 12
MAX_STRING = 400


def type_name(v):
    if v is None:
        return "None"
    if isinstance(v, bool):
        return "bool"
    if isinstance(v, int):
        return "int"
    if isinstance(v, float):
        return "float"
    if isinstance(v, str):
        return "str"
    if isinstance(v, list):
        return "list"
    if isinstance(v, tuple):
        return "tuple"
    if isinstance(v, dict):
        return "dict"
    if isinstance(v, (set, frozenset)):
        return "set"
    if isinstance(v, type):
        return "type"
    if callable(v):
        return "function"
    return type(v).__name__


def short_repr(v, limit=MAX_STRING):
    try:
        r = repr(v)
    except Exception:
        r = "<unrepr-able>"
    if len(r) > limit:
        r = r[:limit] + "..."
    return r


def preview_collection(v):
    try:
        if isinstance(v, dict):
            items = list(v.items())[:MAX_PREVIEW_ITEMS]
            inside = ", ".join(f"{short_repr(k, 30)}: {short_repr(val, 40)}" for k, val in items)
            more = ", ..." if len(v) > MAX_PREVIEW_ITEMS else ""
            return "{" + inside + more + "}"
        seq = list(v)[:MAX_PREVIEW_ITEMS]
        inside = ", ".join(short_repr(x, 60) for x in seq)
        more = ", ..." if len(v) > MAX_PREVIEW_ITEMS else ""
        if isinstance(v, tuple):
            return "(" + inside + ("," if len(v) == 1 else "") + more + ")"
        if isinstance(v, (set, frozenset)):
            return "{" + inside + more + "}"
        return "[" + inside + more + "]"
    except Exception:
        return short_repr(v)


class Registry:
    def __init__(self):
        self.objects = {}
        self.counter = 0

    def add(self, obj):
        self.counter += 1
        rid = f"r{self.counter}"
        if len(self.objects) > 6000:
            self.objects.clear()
        self.objects[rid] = obj
        return rid

    def get(self, rid):
        return self.objects.get(rid)


REGISTRY = Registry()


def object_fields(v):
    fields = getattr(v, "__dict__", None)
    if isinstance(fields, dict) and fields:
        return [(k, val) for k, val in fields.items() if not k.startswith("__")]
    return None


def object_children(v, depth=0, max_depth=3):
    out = []
    fields = object_fields(v)
    if fields:
        for k, val in fields[:80]:
            out.append(describe(val, k, depth, max_depth))
        return out
    try:
        for i, val in enumerate(list(v)[:80]):
            out.append(describe(val, str(i), depth, max_depth))
    except Exception:
        pass
    return out


def describe(v, name=None, depth=0, max_depth=2):
    t = type_name(v)
    d = {"name": name, "type": t}

    if v is None:
        d.update(value="None", kind="none")
        return d
    if isinstance(v, bool):
        d.update(value="True" if v else "False", kind="bool")
        return d
    if isinstance(v, (int, float)):
        d.update(value=repr(v), kind="number")
        return d
    if isinstance(v, str):
        d.update(value=json.dumps(v) if len(v) <= MAX_STRING else json.dumps(v[:MAX_STRING]) + '..."',
                 kind="string")
        return d
    if isinstance(v, (bytes, bytearray)):
        d.update(value=short_repr(v), kind="string")
        return d
    if isinstance(v, type):
        d.update(value=f"<class {v.__name__}>", kind="type")
        return d
    if isinstance(v, (types.FunctionType, types.BuiltinFunctionType, types.MethodType)):
        d.update(value=f"<function {getattr(v, '__name__', '?')}>", kind="function")
        return d

    if isinstance(v, (list, tuple, dict, set, frozenset)):
        d.update(value=preview_collection(v), kind="collection")
        try:
            n = len(v)
        except Exception:
            n = 0
        if n:
            d["expandable"] = True
            d["ref"] = REGISTRY.add(v)
            if depth < max_depth:
                d["children"] = (
                    [describe(val, str(k), depth + 1, max_depth)
                     for k, val in list(v.items())[:60]]
                    if isinstance(v, dict)
                    else [describe(x, str(i), depth + 1, max_depth)
                          for i, x in enumerate(list(v)[:60])]
                )
        return d

    cls = type(v).__name__
    if cls in ("ListNode", "TreeNode", "Node") or (hasattr(v, "val") and hasattr(v, "next")):
        d.update(value=short_repr(v, 300), kind="object")
    elif object_fields(v) is not None:
        inner = ", ".join(f"{k}={short_repr(val, 40)}" for k, val in (object_fields(v) or [])[:6])
        d.update(value=f"{cls}({inner})" if inner else f"<{cls} object>", kind="object")
    else:
        d.update(value=short_repr(v, 300), kind="object")

    d["expandable"] = True
    d["ref"] = REGISTRY.add(v)
    if depth < max_depth:
        d["children"] = object_children(v, depth + 1, max_depth)
    return d


# ---------------------------------------------------------------------------
# LeetCode formatting of the return value
# ---------------------------------------------------------------------------
def to_lc(v, depth=0, seen=None):
    if depth > 80:
        return "<deep>"
    if seen is None:
        seen = set()
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, (list, tuple)):
        return [to_lc(x, depth + 1, seen) for x in v]
    if isinstance(v, (set, frozenset)):
        return [to_lc(x, depth + 1, seen) for x in v]
    if isinstance(v, dict):
        return {str(k): to_lc(val, depth + 1, seen) for k, val in v.items()}

    oid = id(v)
    if oid in seen:
        return "<cycle>"
    seen = seen | {oid}

    if hasattr(v, "val") and hasattr(v, "next") and not hasattr(v, "left") and not hasattr(v, "children"):
        arr, node, guard = [], v, 0
        while node is not None and guard < 20000:
            arr.append(to_lc(getattr(node, "val", None), depth + 1, seen))
            node = getattr(node, "next", None)
            guard += 1
        if node is not None:
            arr.append("<cycle>")
        return arr

    if hasattr(v, "val") and hasattr(v, "left") and hasattr(v, "right"):
        out, q, guard = [], collections_mod.deque([v]), 0
        while q and guard < 200000:
            node = q.popleft()
            guard += 1
            if node is None:
                out.append(None)
                continue
            out.append(to_lc(getattr(node, "val", None), depth + 1, seen))
            q.append(getattr(node, "left", None))
            q.append(getattr(node, "right", None))
        while out and out[-1] is None:
            out.pop()
        return out

    try:
        return repr(v)
    except Exception:
        return "<object>"


# ---------------------------------------------------------------------------
# testcase value -> Python value
# ---------------------------------------------------------------------------
def build_linked_list(vals, pos, ns):
    if not vals:
        return None
    NodeCls = ns.get("ListNode") or ns.get("Node")
    nodes = [NodeCls(x) for x in vals]
    for i in range(len(nodes) - 1):
        nodes[i].next = nodes[i + 1]
    if pos is not None and -1 <= pos < len(nodes):
        nodes[-1].next = nodes[pos] if pos >= 0 else None
    return nodes[0]


def build_tree(vals, ns):
    if not vals:
        return None
    Tree = ns.get("TreeNode") or ns.get("Node")
    root = Tree(vals[0])
    q = collections_mod.deque([root])
    i = 1
    while q and i < len(vals):
        node = q.popleft()
        if i < len(vals) and vals[i] is not None:
            node.left = Tree(vals[i])
            q.append(node.left)
        i += 1
        if i < len(vals) and vals[i] is not None:
            node.right = Tree(vals[i])
            q.append(node.right)
        i += 1
    return root


def build_graph(adj, ns):
    if not adj:
        return None
    NodeCls = ns.get("Node")
    nodes = [NodeCls(i + 1) for i in range(len(adj))]
    for i, neigh in enumerate(adj):
        nodes[i].neighbors = [nodes[j - 1] for j in neigh if 0 < j <= len(nodes)]
    return nodes[0]


def build_nary_tree(vals, ns):
    if not vals:
        return None
    NodeCls = ns.get("Node")
    root = NodeCls(vals[0])
    q = collections_mod.deque([root])
    i = 1
    while q and i < len(vals):
        node = q.popleft()
        children = []
        while i < len(vals) and vals[i] is not None:
            child = NodeCls(vals[i])
            children.append(child)
            q.append(child)
            i += 1
        i += 1
        node.children = children
    return root


def annotation_text(ann):
    if ann is inspect_mod.Parameter.empty:
        return ""
    if isinstance(ann, str):
        return ann
    try:
        s = str(ann)
        if "[" in s:
            return s
        return getattr(ann, "__name__", s)
    except Exception:
        return ""


def coerce(value, ann_text, ns, pos=None):
    low = ann_text.lower()
    if value is None:
        return None
    if "treenode" in low:
        return build_tree(value, ns)
    if "listnode" in low:
        return build_linked_list(value, pos, ns)
    if low == "node" or low.endswith(".node"):
        if isinstance(value, list) and value and isinstance(value[0], list):
            return build_graph(value, ns)
        if isinstance(value, list):
            return build_nary_tree(value, ns)
    return value


# ---------------------------------------------------------------------------
# debugger
# ---------------------------------------------------------------------------
class DebugAbort(Exception):
    pass


class Debugger:
    def __init__(self):
        self.cmd_queue = queue.Queue()
        self.mode = "entry"
        self.step_depth = 0
        self.entry_frame = None
        self.entry_depth = 0
        self.target_frame = None
        self.target_code = None
        self.breakpoints = set()
        self.last_stop = None
        self.finished = False
        self.exception_seen = set()
        self.exception_active = False
        self.start_ts = 0.0
        self.max_events = 6_000_000
        self.event_count = 0
        self.aborted = False
        self.fn = None
        self.call_args = []
        self.ns = {}
        self.standard_mode = False
        self.script_code = None
        self.script_ns = {}
        self.stdin_data = ""
        self.argv = []
        self.source_lines = []

    @staticmethod
    def depth_of(frame):
        d, f = 0, frame
        while f is not None:
            d += 1
            f = f.f_back
        return d

    @staticmethod
    def is_user(frame):
        return frame.f_code.co_filename == USER_FILE

    # -- trace -------------------------------------------------------------
    def tracer(self, frame, event, arg):
        if not self.is_user(frame):
            return None

        self.event_count += 1
        if self.event_count > self.max_events:
            emit({
                "event": "error",
                "message": "Execution limit reached (possible infinite loop).",
                "errorType": "TimeoutError",
                "line": frame.f_lineno,
                "sourceLine": self.source_line(frame.f_lineno),
                "traceback": "Stopped after 6,000,000 traced operations.",
                "phase": "execution",
                "stdout": STDOUT.drain(),
                "stderr": STDERR.drain(),
            })
            self.aborted = True
            raise DebugAbort()

        depth = self.depth_of(frame)

        if event == "exception":
            exc_type, exc_value, exc_tb = arg
            key = id(exc_value)
            if key not in self.exception_seen:
                self.exception_seen.add(key)
                self.exception_active = True
                trace_text = format_user_exception(exc_type, exc_value, exc_tb)
                loc = exception_location(exc_tb)
                self.pause(frame, depth, "exception", {
                    "message": f"{exc_type.__name__}: {exc_value}",
                    "type": exc_type.__name__,
                    "errorType": exc_type.__name__,
                    "traceback": trace_text,
                    "phase": "runtime",
                    "line": loc["line"],
                    "column": loc["column"],
                    "endLine": loc["endLine"],
                    "endColumn": loc["endColumn"],
                    "sourceLine": self.source_line(loc["line"]),
                })
            else:
                self.exception_active = True
            return self.tracer

        if event == "line":
            # A line event after an exception means user code caught it.
            self.exception_active = False
            if self.mode == "entry":
                if self.target_frame is None and frame.f_code is self.target_code:
                    self.target_frame = frame
                if frame is self.target_frame:
                    self.pause(frame, depth, "entry")
            elif self.should_stop(frame, depth):
                reason = "breakpoint" if self.mode == "run" else "step"
                self.pause(frame, depth, reason)
        elif event == "return":
            if not self.standard_mode and frame is self.entry_frame and not self.exception_active:
                self.finish(arg)

        return self.tracer

    def source_line(self, line):
        try:
            if line and 1 <= line <= len(self.source_lines):
                return self.source_lines[line - 1].strip()[:500]
        except Exception:
            pass
        return None

    def should_stop(self, frame, depth):
        mode = self.mode
        if mode == "into":
            return True
        if mode == "over":
            return depth <= self.step_depth
        if mode == "out":
            return depth < self.step_depth
        if mode == "run":
            if frame.f_lineno in self.breakpoints:
                return self.last_stop != (id(frame), frame.f_lineno)
            return False
        return False

    def pause(self, frame, depth, reason="step", error=None):
        if self.mode == "entry" and frame is self.target_frame:
            self.entry_frame = frame
            self.entry_depth = depth
        self.step_depth = depth
        self.last_stop = (id(frame), frame.f_lineno)
        self.mode = "hold"

        emit(self.snapshot(frame, depth, "paused", reason, error))

        while True:
            try:
                cmd = self.cmd_queue.get(timeout=0.2)
            except queue.Empty:
                if self.aborted:
                    raise DebugAbort()
                continue
            if self.aborted:
                raise DebugAbort()
            action = cmd.get("cmd")
            if action == "step":
                self.mode = {"over": "over", "into": "into", "out": "out"}.get(
                    cmd.get("mode"), "over")
                return
            if action == "resume":
                self.mode = "run"
                return
            if action == "eval":
                self.handle_eval(frame, cmd)
                continue
            if action == "expand":
                self.handle_expand(cmd)
                continue
            if action == "breakpoints":
                self.breakpoints = set(int(x) for x in cmd.get("lines", []))
                continue
            if action == "snapshot":
                emit(self.snapshot(frame, depth, "paused"))
                continue
            if action == "dispose":
                raise DebugAbort()

    # -- state -------------------------------------------------------------
    def snapshot(self, frame, depth, event_name, reason="step", error=None):
        frames, f, d = [], frame, depth
        while f is not None and len(frames) < 40:
            frames.append({
                "id": f"{id(f)}:{d}",
                "name": f.f_code.co_name,
                "line": f.f_lineno,
                "depth": d,
                "user": self.is_user(f),
            })
            f = f.f_back
            d -= 1

        snap = {
            "event": event_name,
            "reason": reason,
            "line": frame.f_lineno,
            "frames": frames,
            "scopes": self.scopes_for(frame),
            "stdout": STDOUT.drain(),
            "stderr": STDERR.drain(),
            "elapsedMs": int((time.time() - self.start_ts) * 1000),
        }
        if error:
            snap["error"] = error
        return snap

    def scopes_for(self, frame):
        out = []
        try:
            loc = dict(frame.f_locals)
        except Exception:
            loc = {}
        variables = []
        for k, v in loc.items():
            if k.startswith("__") and k.endswith("__"):
                continue
            if k == "self":
                continue
            try:
                variables.append(describe(v, k))
            except Exception:
                variables.append({"name": k, "type": "?", "value": "<unreadable>", "kind": "unknown"})
        out.append({"name": "Locals", "variables": variables})
        if "self" in loc and hasattr(loc["self"], "__dict__"):
            try:
                fv = [describe(v, k) for k, v in loc["self"].__dict__.items()
                      if not k.startswith("__")]
                if fv:
                    out.append({"name": "this", "variables": fv})
            except Exception:
                pass
        return out

    def handle_eval(self, frame, cmd):
        expr = cmd.get("expr", "")
        try:
            value = eval(expr, frame.f_globals, frame.f_locals)  # noqa: S307
            emit({"event": "evalResult", "ok": True, "value": describe(value, expr)})
        except Exception as e:
            emit({"event": "evalResult", "ok": False, "error": f"{type(e).__name__}: {e}"})

    def handle_expand(self, cmd):
        rid = cmd.get("ref")
        obj = REGISTRY.get(rid)
        if obj is None:
            emit({"event": "expanded", "ref": rid, "children": []})
            return
        try:
            if isinstance(obj, dict):
                children = [describe(v, str(k), 1, 3) for k, v in list(obj.items())[:200]]
            elif isinstance(obj, (list, tuple, set, frozenset)):
                children = [describe(x, str(i), 1, 3) for i, x in enumerate(list(obj)[:200])]
            else:
                children = object_children(obj, 1, 3)[:200]
            emit({"event": "expanded", "ref": rid, "children": children})
        except Exception as e:
            emit({"event": "expanded", "ref": rid, "children": [], "error": str(e)})

    def finish(self, value):
        if self.finished:
            return
        self.finished = True
        emit({
            "event": "finished",
            "result": {"value": describe(value, "return"), "lc": to_lc(value)},
            "stdout": STDOUT.drain(),
            "stderr": STDERR.drain(),
            "exitCode": 0,
            "elapsedMs": int((time.time() - self.start_ts) * 1000),
        })
        raise DebugAbort()

    # -- preparation -------------------------------------------------------
    def prepare(self, cfg):
        code = cfg.get("code", "")
        method_name = cfg.get("method") or None
        arg_specs = cfg.get("args") or []
        self.source_lines = code.splitlines()
        self.breakpoints = set(int(x) for x in (cfg.get("breakpoints") or []))

        if cfg.get("mode") == "standard":
            self.standard_mode = True
            try:
                compiled = compile(code, USER_FILE, "exec")
            except SyntaxError as e:
                emit({
                    "event": "error",
                    "message": f"{type(e).__name__}: {e.msg}",
                    "errorType": type(e).__name__,
                    "line": e.lineno or 1,
                    "column": e.offset,
                    "endLine": getattr(e, "end_lineno", None) or e.lineno or 1,
                    "endColumn": getattr(e, "end_offset", None),
                    "sourceLine": (e.text or "").strip()[:500],
                    "traceback": tb_mod.format_exception_only(type(e), e)[-1].strip(),
                    "phase": "compile",
                    "stdout": STDOUT.drain(),
                    "stderr": STDERR.drain(),
                })
                return False
            except Exception as e:
                loc = exception_location(e.__traceback__)
                emit({
                    "event": "error",
                    "message": f"{type(e).__name__}: {e}",
                    "errorType": type(e).__name__,
                    "line": loc["line"] or 1,
                    "column": loc["column"],
                    "traceback": tb_mod.format_exc()[-6000:],
                    "phase": "compile",
                    "stdout": STDOUT.drain(),
                })
                return False
            self.script_code = compiled
            self.script_ns = {
                "__name__": "__main__",
                "__builtins__": __builtins__,
                "__file__": cfg.get("fileName") or "solution.py",
                "__package__": None,
                "__spec__": None,
            }
            self.target_code = compiled
            self.start_ts = time.time()
            self.stdin_data = cfg.get("stdin") or ""
            self.argv = [cfg.get("fileName") or "solution.py"] + [str(x) for x in (cfg.get("cliArgs") or [])]
            return True

        ns = {"__name__": "__solution__", "__builtins__": __builtins__}
        try:
            exec(compile(PRELUDE, "<prelude>", "exec"), ns)
            exec(compile(code, USER_FILE, "exec"), ns)
        except SyntaxError as e:
            emit({
                "event": "error",
                "message": f"{type(e).__name__}: {e.msg}",
                "errorType": type(e).__name__,
                "line": e.lineno or 1,
                "column": e.offset,
                "endLine": getattr(e, "end_lineno", None) or e.lineno or 1,
                "endColumn": getattr(e, "end_offset", None),
                "sourceLine": (e.text or "").strip()[:500],
                "traceback": f'  File "{USER_FILE}", line {e.lineno}\n    {e.text or ""}',
                "phase": "compile",
                "stdout": STDOUT.drain(),
            })
            return False
        except Exception as e:
            loc = exception_location(e.__traceback__)
            emit({
                "event": "error",
                "message": f"{type(e).__name__}: {e}",
                "errorType": type(e).__name__,
                "line": loc["line"] or 1,
                "column": loc["column"],
                "endLine": loc["endLine"],
                "endColumn": loc["endColumn"],
                "sourceLine": self.source_line(loc["line"]),
                "traceback": format_user_exception(type(e), e, e.__traceback__) or tb_mod.format_exc()[-6000:],
                "phase": "load",
                "stdout": STDOUT.drain(),
            })
            return False

        receiver = None
        fn = None
        if "Solution" in ns and isinstance(ns["Solution"], type):
            try:
                receiver = ns["Solution"]()
            except Exception as e:
                loc = exception_location(e.__traceback__)
                emit({
                    "event": "error",
                    "message": f"Solution() could not be constructed: {type(e).__name__}: {e}",
                    "errorType": type(e).__name__,
                    "line": loc["line"] or 1,
                    "column": loc["column"],
                    "sourceLine": self.source_line(loc["line"]),
                    "traceback": format_user_exception(type(e), e, e.__traceback__) or tb_mod.format_exc()[-4000:],
                    "phase": "construct",
                    "stdout": STDOUT.drain(),
                })
                return False
            if method_name:
                fn = getattr(receiver, method_name, None)
            if fn is None:
                for name, member in inspect_mod.getmembers(receiver, predicate=inspect_mod.ismethod):
                    if not name.startswith("_"):
                        fn = member
                        break
        if fn is None and method_name and callable(ns.get(method_name)):
            fn = ns[method_name]
        if fn is None:
            for name, obj in ns.items():
                if inspect_mod.isfunction(obj) and not name.startswith("_") and \
                        getattr(obj, "__module__", None) == "__solution__":
                    fn = obj
                    break
        if fn is None:
            emit({
                "event": "error",
                "message": "Could not find a function or Solution method to debug. "
                           "Make sure the code defines `class Solution` with a method.",
                "errorType": "EntryPointError",
                "line": 1,
                "phase": "resolve",
                "stdout": STDOUT.drain(),
            })
            return False

        try:
            sig = inspect_mod.signature(fn)
            params = [p for p in sig.parameters.values() if p.name not in ("self", "cls")]
        except Exception:
            params = []

        by_name, positional = {}, []
        for item in arg_specs:
            if item.get("name"):
                by_name[item["name"]] = item.get("value")
            else:
                positional.append(item.get("value"))

        pos = by_name.get("pos")
        call_args = []
        for p in params:
            has = p.name in by_name
            raw = by_name.get(p.name) if has else (positional.pop(0) if positional else None)
            if not has and not positional and p.default is not p.empty:
                continue
            call_args.append(coerce(raw, annotation_text(p.annotation), ns, pos))

        self.fn = fn
        self.call_args = call_args
        self.ns = ns
        self.target_code = getattr(fn, "__code__", None)
        self.start_ts = time.time()

        if self.target_code is None:
            emit({
                "event": "error",
                "message": "The selected entry point has no Python bytecode to trace "
                           "(builtins / partials are not supported).",
                "errorType": "EntryPointError",
                "line": 1,
                "phase": "resolve",
            })
            return False
        return True

    # -- run ---------------------------------------------------------------
    def run(self, cfg):
        if not self.prepare(cfg):
            return

        old_out, old_err, old_in = sys.stdout, sys.stderr, sys.stdin
        sys.stdout = STDOUT
        sys.stderr = STDERR

        def standard_worker():
            exit_code = 0
            sys.stdin = io.StringIO(self.stdin_data)
            sys.argv = list(self.argv)
            try:
                self.mode = "entry"
                sys.settrace(self.tracer)
                try:
                    try:
                        exec(self.script_code, self.script_ns)
                    except SystemExit as e:
                        if e.code is None:
                            exit_code = 0
                        elif isinstance(e.code, int):
                            exit_code = e.code
                        else:
                            exit_code = 1
                            STDERR.write(str(e.code) + "\n")
                    if not self.finished and not self.aborted:
                        self.finished = True
                        emit({
                            "event": "finished",
                            "result": None,
                            "stdout": STDOUT.drain(),
                            "stderr": STDERR.drain(),
                            "exitCode": exit_code,
                            "elapsedMs": int((time.time() - self.start_ts) * 1000),
                        })
                finally:
                    sys.settrace(None)
            except DebugAbort:
                pass
            except BaseException as e:
                if not self.finished and not self.aborted:
                    self.finished = True
                    loc = exception_location(e.__traceback__)
                    emit({
                        "event": "error",
                        "message": f"{type(e).__name__}: {e}",
                        "errorType": type(e).__name__,
                        "line": loc["line"],
                        "column": loc["column"],
                        "endLine": loc["endLine"],
                        "endColumn": loc["endColumn"],
                        "sourceLine": self.source_line(loc["line"]),
                        "traceback": format_user_exception(type(e), e, e.__traceback__),
                        "phase": "runtime",
                        "stdout": STDOUT.drain(),
                        "stderr": STDERR.drain(),
                        "exitCode": 1,
                    })
            finally:
                sys.stdout, sys.stderr, sys.stdin = old_out, old_err, old_in

        def worker():
            try:
                self.mode = "entry"
                sys.settrace(self.tracer)
                try:
                    result = self.fn(*self.call_args)
                    if not self.finished:
                        self.finish(result)
                finally:
                    sys.settrace(None)
            except DebugAbort:
                pass
            except BaseException as e:
                if not self.finished:
                    self.finished = True
                    loc = exception_location(e.__traceback__)
                    emit({
                        "event": "error",
                        "message": f"{type(e).__name__}: {e}",
                        "errorType": type(e).__name__,
                        "line": loc["line"],
                        "column": loc["column"],
                        "sourceLine": self.source_line(loc["line"]),
                        "traceback": format_user_exception(type(e), e, e.__traceback__),
                        "phase": "runtime",
                        "stdout": STDOUT.drain(),
                        "stderr": STDERR.drain(),
                    })

        target = standard_worker if self.standard_mode else worker
        threading.Thread(target=target, daemon=True, name="leetscope-worker").start()


def main():
    dbg = Debugger()
    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        try:
            cmd = json.loads(raw)
        except Exception:
            continue
        action = cmd.get("cmd")
        if action == "start":
            emit({"event": "ready"})
            dbg.run(cmd)
        elif action == "stop":
            dbg.aborted = True
            dbg.cmd_queue.put({"cmd": "dispose"})
            break
        else:
            dbg.cmd_queue.put(cmd)


if __name__ == "__main__":
    main()
