import java.lang.reflect.Array;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Reflection harness. Reads a JSON document describing the method + arguments,
 * converts LeetCode testcase values into real Java objects, invokes the
 * solution method and prints a JSON result marker on stdout.
 */
public final class LcMain {
    static final String MARKER = "__LEETSCOPE_RESULT__";

    @SuppressWarnings("unchecked")
    public static void main(String[] args) {
        try {
            String json = Files.readString(Path.of(args[0]));
            Map<String, Object> cfg = (Map<String, Object>) LcJson.parse(json);
            String methodName = (String) cfg.get("method");
            List<Object> rawArgs = (List<Object>) cfg.get("args");
            Map<String, Object> extra = (Map<String, Object>) cfg.getOrDefault("extra", new LinkedHashMap<>());

            Class<?> cls = Class.forName("Solution");
            Object instance;
            try {
                var ctor = cls.getDeclaredConstructor();
                ctor.setAccessible(true);
                instance = ctor.newInstance();
            } catch (NoSuchMethodException ignored) {
                instance = cls.getDeclaredConstructor().newInstance();
            }

            Method target = null;
            for (Method m : cls.getDeclaredMethods()) {
                if (!m.getName().equals(methodName) || m.isSynthetic() || m.isBridge()) continue;
                if (m.getParameterCount() != rawArgs.size()) continue;
                target = m;
                break;
            }
            if (target == null) {
                for (Method m : cls.getDeclaredMethods()) {
                    if (m.getName().equals(methodName) && m.getParameterCount() == rawArgs.size()) {
                        target = m;
                        break;
                    }
                }
            }
            if (target == null) {
                throw new IllegalStateException("Method " + methodName + " with " + rawArgs.size()
                        + " parameter(s) was not found in Solution.");
            }
            target.setAccessible(true);

            Class<?>[] types = target.getParameterTypes();
            Type[] genericTypes = target.getGenericParameterTypes();
            Object[] converted = new Object[types.length];
            for (int i = 0; i < types.length; i++) {
                converted[i] = convert(rawArgs.get(i), types[i],
                        i < genericTypes.length ? genericTypes[i] : null, extra);
            }

            Object result;
            try {
                result = target.invoke(instance, converted);
            } catch (InvocationTargetException ite) {
                throw ite.getCause() != null ? (Exception) ite.getCause() : ite;
            }

            System.out.println();
            System.out.println(MARKER + "{\"ok\":true,\"value\":" + toJson(result) + "}");
            System.out.flush();
            System.exit(0);
        } catch (Throwable t) {
            String trace = stackTrace(t);
            System.out.println();
            System.out.println(MARKER + "{\"ok\":false,\"error\":" + LcJson.quote(trace) + "}");
            System.out.flush();
            System.exit(1);
        }
    }

    // ------------------------------------------------------------------
    // conversion
    // ------------------------------------------------------------------
    @SuppressWarnings("unchecked")
    static Object convert(Object v, Class<?> type, Type generic, Map<String, Object> extra) {
        if (v == null) {
            if (type.isPrimitive()) return defaults(type);
            return null;
        }
        String simple = type.getSimpleName();
        if (type == int.class || type == Integer.class) return ((Number) v).intValue();
        if (type == long.class || type == Long.class) return ((Number) v).longValue();
        if (type == short.class || type == Short.class) return ((Number) v).shortValue();
        if (type == byte.class || type == Byte.class) return ((Number) v).byteValue();
        if (type == double.class || type == Double.class) return ((Number) v).doubleValue();
        if (type == float.class || type == Float.class) return ((Number) v).floatValue();
        if (type == boolean.class || type == Boolean.class) return (Boolean) v;
        if (type == char.class || type == Character.class) {
            String s = String.valueOf(v);
            return s.isEmpty() ? '\0' : s.charAt(0);
        }
        if (type == String.class) return String.valueOf(v);
        if (type == Object.class) return v;

        if (type.isArray()) {
            List<Object> list = (List<Object>) v;
            Class<?> comp = type.getComponentType();
            Object arr = Array.newInstance(comp, list.size());
            Type compGeneric = generic instanceof java.lang.reflect.GenericArrayType ga
                    ? ga.getGenericComponentType() : null;
            for (int i = 0; i < list.size(); i++) {
                Array.set(arr, i, convert(list.get(i), comp, compGeneric, extra));
            }
            return arr;
        }

        if (List.class.isAssignableFrom(type) || type == Iterable.class) {
            List<Object> list = (List<Object>) v;
            List<Object> out = new ArrayList<>();
            Type itemType = null;
            if (generic instanceof ParameterizedType pt) {
                Type[] ta = pt.getActualTypeArguments();
                if (ta.length == 1) itemType = ta[0];
            }
            for (Object item : list) {
                out.add(itemType == null ? item : convert(item, erase(itemType), itemType, extra));
            }
            return out;
        }

        if (simple.equals("ListNode")) return buildList((List<Object>) v, extra.get("pos"));
        if (simple.equals("TreeNode")) return buildTree((List<Object>) v);
        if (simple.equals("Node")) {
            List<Object> list = (List<Object>) v;
            if (!list.isEmpty() && list.get(0) instanceof List) return buildGraph(list);
            return buildNary(list);
        }
        return v;
    }

    static Class<?> erase(Type t) {
        if (t instanceof Class<?> c) return c;
        if (t instanceof ParameterizedType pt && pt.getRawType() instanceof Class<?> c) return c;
        return Object.class;
    }

    static Object defaults(Class<?> t) {
        if (t == boolean.class) return false;
        if (t == char.class) return '\0';
        if (t == byte.class) return (byte) 0;
        if (t == short.class) return (short) 0;
        if (t == int.class) return 0;
        if (t == long.class) return 0L;
        if (t == float.class) return 0f;
        if (t == double.class) return 0d;
        return null;
    }

    static ListNode buildList(List<Object> vals, Object posObj) {
        if (vals == null || vals.isEmpty()) return null;
        List<ListNode> nodes = new ArrayList<>();
        for (Object v : vals) nodes.add(new ListNode(((Number) v).intValue()));
        for (int i = 0; i + 1 < nodes.size(); i++) nodes.get(i).next = nodes.get(i + 1);
        if (posObj instanceof Number n) {
            int pos = n.intValue();
            if (pos >= 0 && pos < nodes.size()) nodes.get(nodes.size() - 1).next = nodes.get(pos);
        }
        return nodes.get(0);
    }

    static TreeNode buildTree(List<Object> vals) {
        if (vals == null || vals.isEmpty() || vals.get(0) == null) return null;
        TreeNode root = new TreeNode(((Number) vals.get(0)).intValue());
        Deque<TreeNode> q = new ArrayDeque<>();
        q.add(root);
        int i = 1;
        while (!q.isEmpty() && i < vals.size()) {
            TreeNode node = q.poll();
            if (i < vals.size() && vals.get(i) != null) {
                node.left = new TreeNode(((Number) vals.get(i)).intValue());
                q.add(node.left);
            }
            i++;
            if (i < vals.size() && vals.get(i) != null) {
                node.right = new TreeNode(((Number) vals.get(i)).intValue());
                q.add(node.right);
            }
            i++;
        }
        return root;
    }

    @SuppressWarnings("unchecked")
    static Node buildGraph(List<Object> adj) {
        if (adj == null || adj.isEmpty()) return null;
        List<Node> nodes = new ArrayList<>();
        for (int i = 0; i < adj.size(); i++) nodes.add(new Node(i + 1));
        for (int i = 0; i < adj.size(); i++) {
            List<Object> neigh = (List<Object>) adj.get(i);
            List<Node> ns = new ArrayList<>();
            for (Object j : neigh) {
                int idx = ((Number) j).intValue() - 1;
                if (idx >= 0 && idx < nodes.size()) ns.add(nodes.get(idx));
            }
            nodes.get(i).neighbors = ns;
        }
        return nodes.get(0);
    }

    static Node buildNary(List<Object> vals) {
        if (vals == null || vals.isEmpty()) return null;
        Node root = new Node(((Number) vals.get(0)).intValue());
        Deque<Node> q = new ArrayDeque<>();
        q.add(root);
        int i = 1;
        while (!q.isEmpty() && i < vals.size()) {
            Node node = q.poll();
            List<Node> children = new ArrayList<>();
            while (i < vals.size() && vals.get(i) != null) {
                Node c = new Node(((Number) vals.get(i)).intValue());
                children.add(c);
                q.add(c);
                i++;
            }
            i++;
            node.children = children;
        }
        return root;
    }

    // ------------------------------------------------------------------
    // result serialization
    // ------------------------------------------------------------------
    static String toJson(Object v) {
        if (v == null) return "null";
        if (v instanceof String s) return LcJson.quote(s);
        if (v instanceof Character c) return LcJson.quote(String.valueOf(c));
        if (v instanceof Boolean b) return b ? "true" : "false";
        if (v instanceof Number n) {
            double d = n.doubleValue();
            if (d == Math.rint(d) && !Double.isInfinite(d) && Math.abs(d) < 9e15) return String.valueOf(n.longValue());
            return String.valueOf(d);
        }
        if (v.getClass().isArray()) {
            StringBuilder b = new StringBuilder("[");
            int len = Array.getLength(v);
            for (int i = 0; i < len; i++) {
                if (i > 0) b.append(',');
                b.append(toJson(Array.get(v, i)));
            }
            return b.append(']').toString();
        }
        if (v instanceof Iterable<?> it) {
            StringBuilder b = new StringBuilder("[");
            boolean first = true;
            for (Object x : it) {
                if (!first) b.append(',');
                first = false;
                b.append(toJson(x));
            }
            return b.append(']').toString();
        }
        if (v instanceof Map<?, ?> m) {
            StringBuilder b = new StringBuilder("{");
            boolean first = true;
            for (Map.Entry<?, ?> e : m.entrySet()) {
                if (!first) b.append(',');
                first = false;
                b.append(LcJson.quote(String.valueOf(e.getKey()))).append(':').append(toJson(e.getValue()));
            }
            return b.append('}').toString();
        }
        if (v instanceof ListNode node) {
            StringBuilder b = new StringBuilder("[");
            int guard = 0;
            while (node != null && guard++ < 10000) {
                if (b.length() > 1) b.append(',');
                b.append(node.val);
                node = node.next;
            }
            return b.append(']').toString();
        }
        if (v instanceof TreeNode node) {
            List<String> out = new ArrayList<>();
            Deque<TreeNode> q = new ArrayDeque<>();
            q.add(node);
            int guard = 0;
            while (!q.isEmpty() && guard++ < 100000) {
                TreeNode n = q.poll();
                if (n == null) { out.add("null"); continue; }
                out.add(String.valueOf(n.val));
                q.add(n.left);
                q.add(n.right);
            }
            while (!out.isEmpty() && out.get(out.size() - 1).equals("null")) out.remove(out.size() - 1);
            return "[" + String.join(",", out) + "]";
        }
        if (v instanceof Node node) {
            if (node.neighbors != null && !node.neighbors.isEmpty()) {
                List<String> vals = new ArrayList<>();
                for (Node n : node.neighbors) vals.add(n == null ? "null" : String.valueOf(n.val));
                return "[" + String.join(",", vals) + "]";
            }
            return String.valueOf(node.val);
        }
        return LcJson.quote(String.valueOf(v));
    }

    static String stackTrace(Throwable t) {
        StringBuilder b = new StringBuilder();
        b.append(t.toString()).append('\n');
        StackTraceElement[] els = t.getStackTrace();
        int shown = 0;
        for (StackTraceElement e : els) {
            String cn = e.getClassName();
            if (cn.equals("LcMain") || cn.startsWith("java.") || cn.startsWith("jdk.") || cn.startsWith("sun.")) continue;
            b.append("\tat ").append(e).append('\n');
            if (++shown > 20) break;
        }
        return b.toString();
    }
}
