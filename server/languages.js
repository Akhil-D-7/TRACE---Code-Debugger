/**
 * Language metadata + entry-point discovery.
 *
 * Scanning is intentionally lightweight: it finds candidate methods so the UI
 * can offer an entry-point picker. The actual call is always performed by the
 * language harness at runtime.
 */

export const LANGUAGES = [
  {
    id: 'python3',
    label: 'Python3',
    ext: '.py',
    adapter: 'python',
    prism: 'python',
    comment: '#',
    runtime: { candidates: ['python', 'python3', 'py'], args: ['--version'], versionPattern: /Python\s+([\d.]+)/i },
    template: `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, n in enumerate(nums):
            if target - n in seen:
                return [seen[target - n], i]
            seen[n] = i
        return []
`,
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    ext: '.js',
    adapter: 'javascript',
    prism: 'javascript',
    comment: '//',
    runtime: { candidates: ['node'], args: ['--version'], versionPattern: /v?([\d.]+)/ },
    template: `var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
    }
    return [];
};
`,
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    ext: '.ts',
    adapter: 'javascript',
    prism: 'typescript',
    comment: '//',
    runtime: { candidates: ['node'], args: ['--version'], versionPattern: /v?([\d.]+)/ },
    template: `function twoSum(nums: number[], target: number): number[] {
    const seen = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need)!, i];
        seen.set(nums[i], i);
    }
    return [];
}
`,
  },
  {
    id: 'java',
    label: 'Java',
    ext: '.java',
    adapter: 'java',
    prism: 'java',
    comment: '//',
    runtime: { candidates: ['javac'], args: ['-version'], versionPattern: /javac\s+([\d.]+)/i },
    template: `class Solution {
    public int[] twoSum(int[] nums, int target) {
        java.util.Map<Integer, Integer> seen = new java.util.HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int need = target - nums[i];
            if (seen.containsKey(need)) {
                return new int[]{seen.get(need), i};
            }
            seen.put(nums[i], i);
        }
        return new int[]{};
    }
}
`,
  },
  {
    id: 'cpp',
    label: 'C++',
    ext: '.cpp',
    adapter: 'native',
    prism: 'cpp',
    comment: '//',
    runtime: { candidates: ['g++', 'clang++'], args: ['--version'], versionPattern: /(?:g\+\+|clang\+\+)\s+(?:version\s+)?([\d.]+)/i },
    template: `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < (int)nums.size(); i++) {
            int need = target - nums[i];
            if (seen.count(need)) return {seen[need], i};
            seen[nums[i]] = i;
        }
        return {};
    }
};
`,
  },
  {
    id: 'c',
    label: 'C',
    ext: '.c',
    adapter: 'native',
    prism: 'c',
    comment: '//',
    runtime: { candidates: ['gcc', 'clang'], args: ['--version'], versionPattern: /(?:gcc|clang)\s+(?:version\s+)?([\d.]+)/i },
    template: `/**
 * Note: The returned array must be malloced, assume caller calls free().
 */
int* twoSum(int* nums, int numsSize, int target, int* returnSize) {
    *returnSize = 2;
    int* out = (int*)malloc(2 * sizeof(int));
    for (int i = 0; i < numsSize; i++) {
        for (int j = i + 1; j < numsSize; j++) {
            if (nums[i] + nums[j] == target) {
                out[0] = i;
                out[1] = j;
                return out;
            }
        }
    }
    *returnSize = 0;
    return out;
}
`,
  },
  {
    id: 'go',
    label: 'Go',
    ext: '.go',
    adapter: 'go',
    prism: 'go',
    comment: '//',
    runtime: { candidates: ['go'], args: ['version'], versionPattern: /go([\d.]+)/ },
    template: `func twoSum(nums []int, target int) []int {
    seen := make(map[int]int)
    for i, n := range nums {
        if j, ok := seen[target-n]; ok {
            return []int{j, i}
        }
        seen[n] = i
    }
    return []int{}
}
`,
  },
  {
    id: 'csharp',
    label: 'C#',
    ext: '.cs',
    adapter: null,
    prism: 'csharp',
    comment: '//',
    runtime: { candidates: ['dotnet'], args: ['--version'], versionPattern: /([\d.]+)/ },
    template: `public class Solution {
    public int[] TwoSum(int[] nums, int target) {
        var seen = new Dictionary<int, int>();
        for (int i = 0; i < nums.Length; i++) {
            int need = target - nums[i];
            if (seen.ContainsKey(need)) return new[] { seen[need], i };
            seen[nums[i]] = i;
        }
        return new int[0];
    }
}
`,
  },
  {
    id: 'ruby',
    label: 'Ruby',
    ext: '.rb',
    adapter: 'ruby',
    prism: 'ruby',
    comment: '#',
    runtime: { candidates: ['ruby'], args: ['--version'], versionPattern: /ruby\s+([\d.]+)/i },
    template: `def two_sum(nums, target)
  seen = {}
  nums.each_with_index do |n, i|
    return [seen[target - n], i] if seen.key?(target - n)
    seen[n] = i
  end
  []
end
`,
  },
  {
    id: 'swift',
    label: 'Swift',
    ext: '.swift',
    adapter: null,
    prism: 'swift',
    comment: '//',
    runtime: { candidates: ['swift'], args: ['--version'], versionPattern: /Swift version ([\d.]+)/i },
    template: `class Solution {
    func twoSum(_ nums: [Int], _ target: Int) -> [Int] {
        var seen = [Int: Int]()
        for (i, n) in nums.enumerated() {
            if let j = seen[target - n] { return [j, i] }
            seen[n] = i
        }
        return []
    }
}
`,
  },
  {
    id: 'kotlin',
    label: 'Kotlin',
    ext: '.kt',
    adapter: null,
    prism: 'kotlin',
    comment: '//',
    runtime: { candidates: ['kotlinc'], args: ['-version'], versionPattern: /kotlinc.*?([\d.]+)/i },
    template: `class Solution {
    fun twoSum(nums: IntArray, target: Int): IntArray {
        val seen = HashMap<Int, Int>()
        for (i in nums.indices) {
            val need = target - nums[i]
            if (seen.containsKey(need)) return intArrayOf(seen[need]!!, i)
            seen[nums[i]] = i
        }
        return intArrayOf()
    }
}
`,
  },
  {
    id: 'rust',
    label: 'Rust',
    ext: '.rs',
    adapter: null,
    prism: 'rust',
    comment: '//',
    runtime: { candidates: ['rustc'], args: ['--version'], versionPattern: /rustc\s+([\d.]+)/i },
    template: `impl Solution {
    pub fn two_sum(nums: Vec<i32>, target: i32) -> Vec<i32> {
        use std::collections::HashMap;
        let mut seen: HashMap<i32, i32> = HashMap::new();
        for (i, &n) in nums.iter().enumerate() {
            if let Some(&j) = seen.get(&(target - n)) {
                return vec![j, i as i32];
            }
            seen.insert(n, i as i32);
        }
        vec![]
    }
}
`,
  },
  {
    id: 'scala',
    label: 'Scala',
    ext: '.scala',
    adapter: null,
    prism: 'scala',
    comment: '//',
    runtime: { candidates: ['scala'], args: ['-version'], versionPattern: /version ([\d.]+)/i },
    template: `object Solution {
    def twoSum(nums: Array[Int], target: Int): Array[Int] = {
        val seen = scala.collection.mutable.Map[Int, Int]()
        for (i <- nums.indices) {
            val need = target - nums(i)
            if (seen.contains(need)) return Array(seen(need), i)
            seen(nums(i)) = i
        }
        Array.empty
    }
}
`,
  },
  {
    id: 'php',
    label: 'PHP',
    ext: '.php',
    adapter: null,
    prism: 'php',
    comment: '//',
    runtime: { candidates: ['php'], args: ['-v'], versionPattern: /PHP\s+([\d.]+)/i },
    template: `<?php
class Solution {
    function twoSum($nums, $target) {
        $seen = [];
        foreach ($nums as $i => $n) {
            $need = $target - $n;
            if (array_key_exists($need, $seen)) return [$seen[$need], $i];
            $seen[$n] = $i;
        }
        return [];
    }
}
`,
  },
  {
    id: 'dart',
    label: 'Dart',
    ext: '.dart',
    adapter: null,
    prism: 'dart',
    comment: '//',
    runtime: { candidates: ['dart'], args: ['--version'], versionPattern: /Dart SDK version: ([\d.]+)/i },
    template: `class Solution {
  List<int> twoSum(List<int> nums, int target) {
    final seen = <int, int>{};
    for (var i = 0; i < nums.length; i++) {
      final need = target - nums[i];
      if (seen.containsKey(need)) return [seen[need]!, i];
      seen[nums[i]] = i;
    }
    return [];
  }
}
`,
  },
  {
    id: 'racket',
    label: 'Racket',
    ext: '.rkt',
    adapter: null,
    prism: 'lisp',
    comment: ';',
    runtime: { candidates: ['racket'], args: ['--version'], versionPattern: /Welcome to Racket v([\d.]+)/i },
    template: `(define/contract (two-sum nums target)
  (-> (listof exact-integer?) exact-integer? (listof exact-integer?))
  (let loop ([rest nums] [i 0] [seen (hash)])
    (cond
      [(empty? rest) '()]
      [(hash-ref seen (- target (first rest)) #f) => (lambda (j) (list j i))]
      [else (loop (rest rest) (add1 i) (hash-set seen (first rest) i))])))
`,
  },
  {
    id: 'erlang',
    label: 'Erlang',
    ext: '.erl',
    adapter: null,
    prism: 'erlang',
    comment: '%',
    runtime: { candidates: ['erl'], args: ['-version'], versionPattern: /Erlang.*?([\d.]+)/i },
    template: `-module(solution).
-export([two_sum/2]).

two_sum(Nums, Target) ->
    two_sum(Nums, Target, 0, #{}).

two_sum([], _Target, _I, _Seen) -> [];
two_sum([N | Rest], Target, I, Seen) ->
    case maps:find(Target - N, Seen) of
        {ok, J} -> [J, I];
        error -> two_sum(Rest, Target, I + 1, Seen#{N => I})
    end.
`,
  },
  {
    id: 'elixir',
    label: 'Elixir',
    ext: '.exs',
    adapter: null,
    prism: 'elixir',
    comment: '#',
    runtime: { candidates: ['elixir'], args: ['--version'], versionPattern: /Elixir ([\d.]+)/i },
    template: `defmodule Solution do
  def two_sum(nums, target) do
    Enum.reduce_while(Enum.with_index(nums), %{}, fn {n, i}, seen ->
      case Map.fetch(seen, target - n) do
        {:ok, j} -> {:halt, [j, i]}
        :error -> {:cont, Map.put(seen, n, i)}
      end
    end)
    |> case do
      m when is_map(m) -> []
      result -> result
    end
  end
end
`,
  },
];

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));

export function getLanguage(id) {
  return BY_ID.get(id) || null;
}

export function languageIds() {
  return LANGUAGES.map((l) => l.id);
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function splitParams(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth--;
    if (c === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

function pythonParams(text) {
  return splitParams(text).map((p) => {
    const cleaned = p.replace(/^\*+/, '');
    const name = cleaned.split(/[:=]/)[0].trim();
    return { name };
  }).filter((p) => p.name && p.name !== 'self' && p.name !== 'cls');
}

function typedParams(text, lang) {
  return splitParams(text).map((p) => {
    let cleaned = p.replace(/@\w+/g, '').trim();
    if (!cleaned) return null;
    // Rust / Go: `name: type` vs `type name`
    if (lang === 'rust') {
      const name = cleaned.split(':')[0].trim().replace(/^mut\s+/, '');
      return { name };
    }
    if (lang === 'go') {
      const name = cleaned.split(/\s+/)[0];
      return { name };
    }
    if (lang === 'kotlin' || lang === 'swift') {
      const name = cleaned.split(':')[0].trim().replace(/^_+\s*/, '');
      return { name };
    }
    // Java / C++ / C#: last identifier before defaults
    cleaned = cleaned.split('=')[0].trim();
    const m = cleaned.match(/([A-Za-z_$][\w$]*)\s*(?:\[\s*\])?\s*$/);
    return m ? { name: m[1] } : null;
  }).filter(Boolean);
}

function findBlock(code, openBraceIndex) {
  let depth = 0;
  let inStr = null;
  let inLine = false;
  let inBlock = false;
  for (let i = openBraceIndex; i < code.length; i++) {
    const c = code[i];
    const n = code[i + 1];
    if (inLine) { if (c === '\n') inLine = false; continue; }
    if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '/' && n === '/') { inLine = true; i++; continue; }
    if (c === '/' && n === '*') { inBlock = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return code.length - 1;
}

const NOT_METHODS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'else', 'do', 'try',
  'constructor', 'function', 'class', 'super', 'typeof', 'sizeof', 'delete',
]);

const HELPER_NAMES = new Set([
  'main', 'helper', 'dfs', 'bfs', 'solve', 'search', 'build', 'init', 'run', 'test',
  '__init__', 'constructor', 'update', 'get', 'put', 'insert', 'remove', 'print',
]);

function lineOf(code, index) {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++) if (code[i] === '\n') line++;
  return line;
}

function rankMethods(methods) {
  return methods
    .filter((m) => m.name && !NOT_METHODS.has(m.name) && !m.name.startsWith('__') && m.name !== '#')
    .map((m, i) => ({ ...m, order: i }))
    .sort((a, b) => {
      const ah = HELPER_NAMES.has(a.name) ? 1 : 0;
      const bh = HELPER_NAMES.has(b.name) ? 1 : 0;
      if (ah !== bh) return ah - bh;
      return a.order - b.order;
    });
}

// ---------------------------------------------------------------------------
// per-language scanners
// ---------------------------------------------------------------------------
function scanPython(code) {
  const methods = [];
  const lines = code.split('\n');
  let classIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cm = line.match(/^(\s*)class\s+Solution\b/);
    if (cm) { classIndent = cm[1].length; continue; }
    if (classIndent >= 0) {
      if (line.trim() && !/^\s/.test(line)) { classIndent = -1; continue; }
      const indent = line.match(/^(\s*)/)[1].length;
      if (indent <= classIndent) { if (line.trim()) classIndent = -1; continue; }
      const dm = line.match(/^(\s*)def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/);
      if (dm) {
        methods.push({ name: dm[2], params: pythonParams(dm[3]), line: i + 1, inClass: true });
      }
    }
  }
  if (!methods.length) {
    for (let i = 0; i < lines.length; i++) {
      const dm = lines[i].match(/^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/);
      if (dm) methods.push({ name: dm[1], params: pythonParams(dm[2]), line: i + 1, inClass: false });
    }
  }
  return { methods: rankMethods(methods), className: /class\s+Solution\b/.test(code) ? 'Solution' : null };
}

function scanJs(code) {
  const methods = [];
  const classStart = code.search(/\bclass\s+Solution\b/);
  if (classStart >= 0) {
    const brace = code.indexOf('{', classStart);
    if (brace >= 0) {
      const end = findBlock(code, brace);
      const body = code.slice(brace + 1, end);
      const re = /(^|\n)([ \t]*)(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/g;
      let m;
      while ((m = re.exec(body))) {
        const name = m[3];
        if (NOT_METHODS.has(name)) continue;
        const paramText = m[4];
        methods.push({
          name,
          params: splitParams(paramText).map((p) => ({
            name: p.replace(/^\.\.\./, '').split(/[:=]/)[0].trim(),
          })).filter((p) => p.name),
          line: lineOf(code, brace + 1 + m.index + m[0].length),
          inClass: true,
        });
      }
    }
  }
  const funcRe = /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g;
  let fm;
  while ((fm = funcRe.exec(code))) {
    if (methods.some((x) => x.name === fm[1])) continue;
    methods.push({
      name: fm[1],
      params: splitParams(fm[2]).map((p) => ({ name: p.split(/[:=]/)[0].trim() })).filter((p) => p.name),
      line: lineOf(code, fm.index),
      inClass: false,
    });
  }
  const varRe = /(?:^|\n)\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\s*[A-Za-z_$\w$]*\s*)?\(([^)]*)\)/g;
  let vm;
  while ((vm = varRe.exec(code))) {
    if (methods.some((x) => x.name === vm[1])) continue;
    methods.push({
      name: vm[1],
      params: splitParams(vm[2]).map((p) => ({ name: p.split(/[:=]/)[0].trim() })).filter((p) => p.name),
      line: lineOf(code, vm.index),
      inClass: false,
    });
  }
  return { methods: rankMethods(methods), className: classStart >= 0 ? 'Solution' : null };
}

function scanJava(code) {
  const methods = [];
  const classStart = code.search(/\bclass\s+Solution\b/);
  let searchIn = code;
  let offset = 0;
  let inClass = false;
  if (classStart >= 0) {
    const brace = code.indexOf('{', classStart);
    const end = findBlock(code, brace);
    searchIn = code.slice(brace + 1, end);
    offset = brace + 1;
    inClass = true;
  }
  const re = /(^|\n)([ \t]*)(?:@\w+\s+)*(?:(?:public|private|protected|static|final|synchronized|native|abstract)\s+)*([A-Za-z_$][\w$<>\[\],.? \t]*?)\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*(?:throws [\w,.\s]+)?\{/g;
  let m;
  while ((m = re.exec(searchIn))) {
    const name = m[4];
    const type = (m[3] || '').trim();
    if (!type || NOT_METHODS.has(name) || type === 'return' || type === 'new') continue;
    methods.push({
      name,
      params: typedParams(m[5], 'java'),
      returnType: type,
      line: lineOf(code, offset + m.index + m[0].length),
      inClass,
    });
  }
  if (!methods.length) return scanGeneric(code, 'java');
  return { methods: rankMethods(methods), className: inClass ? 'Solution' : null };
}

function scanCpp(code) {
  const methods = [];
  const classStart = code.search(/\bclass\s+Solution\b/);
  let area = code;
  let offset = 0;
  let inClass = false;
  if (classStart >= 0) {
    const brace = code.indexOf('{', classStart);
    const end = findBlock(code, brace);
    area = code.slice(brace + 1, end);
    offset = brace + 1;
    inClass = true;
  }
  const re = /(^|\n)([ \t]*)(?:virtual\s+|static\s+|inline\s+)*([A-Za-z_$][\w$:<>,\*&\s]*?)\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*(?:const\s*)?(?:noexcept\s*)?\{/g;
  let m;
  while ((m = re.exec(area))) {
    const name = m[4];
    const type = (m[3] || '').trim();
    if (!type || NOT_METHODS.has(name) || type === 'return' || type === 'else') continue;
    methods.push({
      name,
      params: typedParams(m[5], 'cpp'),
      returnType: type,
      line: lineOf(code, offset + m.index + m[0].length),
      inClass,
    });
  }
  if (!methods.length) return scanGeneric(code, 'cpp');
  return { methods: rankMethods(methods), className: inClass ? 'Solution' : null };
}

function scanGo(code) {
  const methods = [];
  const re = /(^|\n)func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(code))) {
    if (m[2] === 'main') continue;
    methods.push({
      name: m[2],
      params: typedParams(m[3], 'go'),
      line: lineOf(code, m.index + m[0].length),
      inClass: false,
    });
  }
  return { methods: rankMethods(methods), className: null };
}

function scanGeneric(code, lang) {
  const methods = [];
  const patterns = {
    csharp: /(^|\n)\s*(?:(?:public|private|protected|internal|static|async|override)\s+)+([\w<>\[\],.?]+)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g,
    ruby: /(^|\n)\s*def\s+([A-Za-z_]\w*[?!=]?)\s*(?:\(([^)]*)\))?/g,
    kotlin: /(^|\n)\s*(?:private\s+|public\s+)?fun\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g,
    swift: /(^|\n)\s*func\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g,
    rust: /(^|\n)\s*(?:pub\s+)?fn\s+([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/g,
    php: /(^|\n)\s*(?:public\s+|private\s+|protected\s+|static\s+)*function\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g,
    scala: /(^|\n)\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g,
    dart: /(^|\n)\s*(?:static\s+)?([\w<>?,\s]+?)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{/g,
    java: /(^|\n)\s*(?:(?:public|private|protected|static|final)\s+)+([\w<>\[\],.?]+)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g,
    cpp: /(^|\n)\s*([\w:<>,*&\s]+?)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{/g,
    erlang: /(^|\n)([a-z]\w*)\s*\(/g,
    elixir: /(^|\n)\s*defp?\s+([a-z_]\w*[?!]?)\s*(?:\(([^)]*)\))?/g,
    racket: /\(define\/contract\s+\(([\w-]+)/g,
  };
  const re = patterns[lang];
  if (!re) return { methods: [], className: null };
  let m;
  while ((m = re.exec(code))) {
    let name;
    let params = [];
    let idx;
    if (lang === 'csharp' || lang === 'dart' || lang === 'java' || lang === 'cpp') {
      name = m[3];
      params = typedParams(m[4] || '', lang);
      idx = m.index + m[0].length;
    } else if (lang === 'racket') {
      name = m[2] || m[1];
      idx = m.index + m[0].length;
    } else {
      name = m[2];
      params = typedParams(m[3] || '', lang);
      idx = m.index + m[0].length;
    }
    if (!name || NOT_METHODS.has(name)) continue;
    methods.push({ name, params, line: lineOf(code, idx), inClass: false });
  }
  return { methods: rankMethods(methods), className: null };
}

export function scanMethods(languageId, code) {
  const lang = getLanguage(languageId);
  if (!lang) return { methods: [], className: null };
  try {
    switch (languageId) {
      case 'python3': return scanPython(code);
      case 'javascript':
      case 'typescript': return scanJs(code);
      case 'java': return scanJava(code);
      case 'cpp': return scanCpp(code);
      case 'go': return scanGo(code);
      default: return scanGeneric(code, languageId);
    }
  } catch {
    return { methods: [], className: null };
  }
}
