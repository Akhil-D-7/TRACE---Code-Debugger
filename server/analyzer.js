/**
 * Code analysis for GET TEST CASES.
 *
 * Suggestions are deliberately conservative: TRACE only generates input
 * examples when the parameter types can be read confidently from the source.
 * Expected outputs are always left empty. Nothing here guesses hidden tests or
 * invents expected values.
 */
import { resolveExecutionPlan, describeLeetCodeSignature } from './execution.js';

const STANDARD_INPUT_RE = /\b(?:(?:input|raw_input)\s*\(|sys\.stdin|System\.in|process\.stdin|readline|createInterface|argparse|sys\.argv|process\.argv|args\s*\[)/;

function normalizeType(raw) {
  return String(raw || '')
    .replace(/\b(final|readonly|public|private|protected)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function scalarValue(kind, variant = 0) {
  switch (kind) {
    case 'int': return variant === 0 ? 2 : 7;
    case 'float': return variant === 0 ? 1.5 : 0.5;
    case 'str': return variant === 0 ? '"abc"' : '"a"';
    case 'bool': return variant === 0 ? 'true' : 'false';
    case 'char': return variant === 0 ? '"a"' : '"b"';
    case 'list_int': return variant === 0 ? '[1, 2, 3]' : '[0]';
    case 'list_int2': return variant === 0 ? '[[1, 2], [3, 4]]' : '[[1]]';
    case 'list_str': return variant === 0 ? '["a", "b"]' : '[]';
    case 'list_list_int': return variant === 0 ? '[[1, 2], [3, 4]]' : '[[1]]';
    case 'list_str2': return variant === 0 ? '[["a", "b"], ["c"]]' : '[[]]';
    case 'list_bool': return variant === 0 ? '[true, false, true]' : '[false]';
    case 'list_float': return variant === 0 ? '[1.5, 2.5]' : '[0.0]';
    case 'dict': return variant === 0 ? '{"a": 1, "b": 2}' : '{}';
    case 'list_node': return variant === 0 ? '[1, 2, 3]' : '[1]';
    case 'tree_node': return variant === 0 ? '[1, 2, 3]' : '[1]';
    case 'graph_node': return variant === 0 ? '[[2, 4], [1, 3], [2, 4], [1, 3]]' : '[[]]';
    default: return null;
  }
}

function classifyType(language, rawType) {
  if (!rawType) return null;
  let t = normalizeType(rawType);
  if (language === 'python3') {
    t = t.replace(/^typing\./, '').replace(/^List\[/i, 'list[').replace(/^Dict\[/i, 'dict[');
    if (/^Optional\[(.*)\]$/i.test(t)) t = t.replace(/^Optional\[(.*)\]$/i, '$1');
    const lt = t.replace(/\s+/g, '').toLowerCase();
    if (['int', 'integer'].includes(lt)) return 'int';
    if (['float'].includes(lt)) return 'float';
    if (['str', 'string'].includes(lt)) return 'str';
    if (['bool', 'boolean'].includes(lt)) return 'bool';
    if (['list[int]', 'list[integer]', 'sequence[int]', 'tuple[int,...]'].includes(lt)) return 'list_int';
    if (['list[list[int]]', 'list[list[integer]]'].includes(lt)) return 'list_list_int';
    if (['list[str]', 'list[string]'].includes(lt)) return 'list_str';
    if (['list[list[str]]', 'list[list[string]]'].includes(lt)) return 'list_str2';
    if (['list[bool]', 'list[boolean]'].includes(lt)) return 'list_bool';
    if (['list[float]'].includes(lt)) return 'list_float';
    if (['dict', 'dict[int,int]', 'dict[str,int]', 'dict[str,str]', 'dict[str,any]'].includes(lt)) return 'dict';
    if (/^listnode\b/.test(lt)) return 'list_node';
    if (/^treenode\b/.test(lt)) return 'tree_node';
    if (/^node\b/.test(lt)) return 'graph_node';
    return null;
  }
  if (language === 'typescript' || language === 'javascript') {
    const lt = t.replace(/\s+/g, '').toLowerCase();
    if (lt === 'number') return 'int';
    if (lt === 'string') return 'str';
    if (lt === 'boolean') return 'bool';
    if (['number[]', 'array<number>', 'readonly number[]'].includes(lt)) return 'list_int';
    if (['number[][]', 'array<array<number>>'].includes(lt)) return 'list_list_int';
    if (['string[]', 'array<string>', 'readonly string[]'].includes(lt)) return 'list_str';
    if (['boolean[]', 'array<boolean>'].includes(lt)) return 'list_bool';
    if (['listnode', 'listnode|null'].includes(lt)) return 'list_node';
    if (['treenode', 'treenode|null'].includes(lt)) return 'tree_node';
    return null;
  }
  // Java / C-family style
  const compact = t.replace(/\s+/g, '');
  const generic = compact.match(/^(?:java\.util\.)?(?:List|ArrayList|LinkedList)<(.+)>$/);
  if (generic) {
    const inner = generic[1];
    if (/^(?:Integer|int|Long|long|Short|short)$/.test(inner)) return 'list_int';
    if (/^(?:List|ArrayList)<(?:Integer|int)>$/.test(inner)) return 'list_list_int';
    if (inner === 'String') return 'list_str';
    if (/^List<(?:List<)?String/.test(inner)) return 'list_str2';
    if (inner === 'Boolean') return 'list_bool';
    if (inner === 'Double' || inner === 'Float') return 'list_float';
    return null;
  }
  if (/^(?:int|Integer|long|Long|short|Short|byte|Byte)$/.test(compact)) return 'int';
  if (/^(?:double|Double|float|Float)$/.test(compact)) return 'float';
  if (/^(?:boolean|Boolean)$/.test(compact)) return 'bool';
  if (compact === 'char' || compact === 'Character') return 'char';
  if (compact === 'String' || compact === 'CharSequence') return 'str';
  if (/^(?:int|Integer|long|Long|short|Short)\[\]$/.test(compact)) return 'list_int';
  if (/^(?:int|Integer|long|Long|short|Short)\[\]\[\]$/.test(compact)) return 'list_list_int';
  if (/^String\[\]$/.test(compact)) return 'list_str';
  if (/^String\[\]\[\]$/.test(compact)) return 'list_str2';
  if (/^(?:boolean|Boolean)\[\]$/.test(compact)) return 'list_bool';
  if (/^(?:double|Double|float|Float)\[\]$/.test(compact)) return 'list_float';
  if (/^(?:ListNode)$/.test(compact)) return 'list_node';
  if (/^(?:TreeNode)$/.test(compact)) return 'tree_node';
  if (/^(?:Node)$/.test(compact)) return 'graph_node';
  if (/^(?:int|Integer|long|Long)$/.test(compact)) return 'int';
  return null;
}

function buildExamples(language, params) {
  const missing = [];
  const kinds = [];
  for (const p of params) {
    const kind = classifyType(language, p.rawType);
    if (!kind) {
      const label = p.rawType ? `unsupported type ${p.rawType}` : 'no type annotation';
      missing.push(`${p.name}: ${label}`);
    }
    kinds.push(kind);
  }
  if (!params.length) {
    return {
      suggestions: [{ name: 'Suggested 1', input: '', expected: '', source: 'generated' }],
      missing,
      kinds,
    };
  }
  if (missing.length) return { suggestions: [], missing, kinds };
  const suggestions = [];
  for (let v = 0; v < 2; v++) {
    const parts = [];
    params.forEach((p, i) => {
      const value = scalarValue(kinds[i], v);
      if (value == null) return;
      parts.push(`${p.name} = ${value}`);
    });
    if (parts.length === params.length) {
      suggestions.push({
        name: `Suggested ${v + 1}`,
        input: parts.join(', '),
        expected: '',
        source: 'generated',
      });
    }
  }
  return { suggestions, missing, kinds };
}

export function suggestTestcases({ language, code, mode: modeInput = 'leetcode' }) {
  const source = String(code || '');
  const mode = modeInput === 'standard' ? 'standard' : 'leetcode';
  const plan = resolveExecutionPlan(language, mode, source);
  if (!plan.ok) {
    return {
      ok: false,
      mode,
      language,
      entry: null,
      suggestions: [],
      missing: [plan.reason || 'No executable entry point was found.'],
      message: plan.reason || 'No executable entry point was found.',
    };
  }
  if (mode === 'standard') {
    if (STANDARD_INPUT_RE.test(source)) {
      const message = 'This standard program reads stdin, command-line arguments, or an interactive input source. TRACE cannot infer that input format from source code alone; add or edit the test case manually.';
      return {
        ok: true,
        mode,
        language,
        entry: plan,
        suggestions: [],
        missing: [message],
        message,
      };
    }
    return {
      ok: true,
      mode,
      language,
      entry: plan,
      suggestions: [{
        name: 'No-input run',
        input: '',
        stdin: '',
        args: [],
        expected: '',
        source: 'generated',
      }],
      missing: [],
      message: 'No stdin or command-line input was detected; one no-input example was suggested.',
    };
  }

  const sig = describeLeetCodeSignature(language, source, plan.method, plan.params);
  const params = sig.params.length ? sig.params : (plan.params || []).map((p) => ({ name: p.name, rawType: null }));
  const built = buildExamples(language, params);
  let message = '';
  if (built.missing.length) {
    if (language === 'javascript') {
      message = 'JavaScript has no type annotations here, so TRACE cannot confidently choose input shapes. Add TypeScript types or edit a test case manually.';
    } else if (language === 'python3') {
      message = `TRACE could not confidently infer input types (${built.missing.join('; ')}). Add type annotations or edit a test case manually.`;
    } else {
      message = `TRACE could not confidently infer input types (${built.missing.join('; ')}). Add or edit a test case manually.`;
    }
  } else if (!built.suggestions.length) {
    message = 'No basic example could be generated for this signature.';
  } else {
    message = 'Suggested input examples were generated from the signature. Expected outputs are intentionally blank.';
  }
  return {
    ok: true,
    mode,
    language,
    entry: {
      ...plan,
      signature: {
        params: params.map((p) => ({ name: p.name, rawType: p.rawType || null })),
        returnType: sig.returnType || null,
      },
    },
    suggestions: built.suggestions,
    missing: built.missing,
    message,
    confidence: built.missing.length ? 'unknown' : 'signature',
  };
}

export { classifyType };
