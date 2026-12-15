/**
 * LeetCode problem adapter.
 *
 * This is the only module that knows how LeetCode exposes public problem data.
 * It fetches the server-rendered problem page and reads the hydration JSON in
 * `__NEXT_DATA__`. No authentication, cookies, or private API is used. If the
 * page cannot be read we fall back to the built-in catalog so TRACE still works
 * offline, and finally to a clear manual-entry error.
 */
import { EXAMPLES } from './examples.js';

export class ProblemError extends Error {}

const CACHE = new Map();
const CACHE_TTL = 30 * 60 * 1000;
const FETCH_TIMEOUT = 9000;
const MAX_EXAMPLES = 8;

export function slugFromInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const fromUrl = raw.match(/leetcode\.com\/problems\/([A-Za-z0-9-]+)/i);
  if (fromUrl) return fromUrl[1].toLowerCase();
  const bare = raw.match(/^([A-Za-z0-9][A-Za-z0-9-]*)$/);
  return bare ? bare[1].toLowerCase() : null;
}

export async function resolveProblem({ url, slug, force = false } = {}) {
  const key = slugFromInput(slug || url);
  if (!key) {
    throw new ProblemError(
      'Enter a LeetCode problem URL or slug, for example https://leetcode.com/problems/two-sum/',
    );
  }

  const cached = CACHE.get(key);
  if (!force && cached && Date.now() - cached.cachedAt < CACHE_TTL) {
    return cached.problem;
  }

  const builtin = EXAMPLES.find((e) => e.id === key || e.slug === key) || null;

  try {
    const problem = await fetchFromLeetCode(key);
    const merged = mergeBuiltin(problem, builtin);
    CACHE.set(key, { problem: merged, cachedAt: Date.now() });
    return merged;
  } catch (e) {
    if (builtin) {
      const problem = builtinProblem(builtin, e);
      CACHE.set(key, { problem, cachedAt: Date.now() });
      return problem;
    }
    if (e instanceof ProblemError) throw e;
    throw new ProblemError(
      `Could not load "${key}" from LeetCode (${e.message}). ` +
      'Check the slug or paste the testcase manually.',
    );
  }
}

// ---------------------------------------------------------------------------
// network
// ---------------------------------------------------------------------------
async function fetchFromLeetCode(slug) {
  const url = `https://leetcode.com/problems/${slug}/`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  let res;
  try {
    res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; TRACE/1.0; +local visual debugger)',
        'accept-language': 'en-US,en;q=0.9',
        accept: 'text/html,application/xhtml+xml',
      },
    });
  } catch (e) {
    throw new ProblemError(e.name === 'AbortError'
      ? 'LeetCode did not respond in time.'
      : `network error (${e.message})`);
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404) throw new ProblemError('LeetCode returned 404 for this slug.');
  if (!res.ok) throw new ProblemError(`LeetCode returned HTTP ${res.status}.`);

  const html = await res.text();
  const data = extractNextData(html);
  const question = findQuestion(data);
  if (!question) throw new ProblemError('Could not find problem data on the page.');

  return normalizeQuestion(slug, url, question);
}

function extractNextData(html) {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new ProblemError('The problem page did not contain hydration data.');
  try {
    return JSON.parse(m[1]);
  } catch {
    throw new ProblemError('The problem page data could not be parsed.');
  }
}

function findQuestion(data) {
  const queries = data?.props?.pageProps?.dehydratedState?.queries;
  if (!Array.isArray(queries)) return null;
  for (const q of queries) {
    const question = q?.state?.data?.question;
    if (question && typeof question === 'object') return question;
  }
  return null;
}

function normalizeQuestion(slug, url, q) {
  let meta = null;
  if (typeof q.metaData === 'string' && q.metaData.trim()) {
    try { meta = JSON.parse(q.metaData); } catch { meta = null; }
  } else if (q.metaData && typeof q.metaData === 'object') {
    meta = q.metaData;
  }

  const starterCode = {};
  for (const snippet of q.codeSnippets || []) {
    if (!snippet?.langSlug || !snippet.code) continue;
    const lang = snippet.langSlug === 'golang' ? 'go' : snippet.langSlug;
    starterCode[lang] = snippet.code;
  }

  const examples = parseExamples(q.content, q.exampleTestcaseList);

  return {
    slug,
    url,
    source: 'leetcode',
    title: q.title || q.questionTitle || humanize(slug),
    frontendId: q.questionFrontendId || q.questionId || null,
    difficulty: q.difficulty || null,
    category: q.categoryTitle || null,
    isPaidOnly: !!q.isPaidOnly,
    descriptionHtml: q.content || '',
    descriptionText: htmlToText(q.content || ''),
    examples,
    hints: Array.isArray(q.hints) ? q.hints.filter(Boolean).slice(0, 8) : [],
    starterCode,
    metaData: meta,
    fetchedAt: new Date().toISOString(),
  };
}

/** Parse "Example N: Input: ... Output: ... Explanation: ..." blocks from HTML. */
export function parseExamples(contentHtml, fallbackInputs) {
  return parseExamplesFromText(htmlToText(contentHtml || ''), fallbackInputs);
}

export function parseExamplesFromText(text, fallbackInputs) {
  const out = [];
  const re = /Example\s+(\d+)\s*:\s*([\s\S]*?)(?=Example\s+\d+\s*:|Constraints\s*:|Follow-up\s*:|$)/gi;
  let m;
  while ((m = re.exec(text)) && out.length < MAX_EXAMPLES) {
    const body = m[2].trim();
    const inputMatch = body.match(/Input\s*:\s*([\s\S]*?)\s*Output\s*:/i);
    const outputMatch = body.match(/Output\s*:\s*([\s\S]*?)(?:\s*Explanation\s*:|$)/i);
    const explainMatch = body.match(/Explanation\s*:\s*([\s\S]*)$/i);
    if (!inputMatch) continue;
    out.push({
      name: `Example ${m[1]}`,
      input: cleanExample(inputMatch[1]),
      output: outputMatch ? cleanExample(outputMatch[1]) : '',
      explanation: explainMatch ? cleanExample(explainMatch[1]) : '',
      source: 'official_example',
    });
  }

  if (!out.length && Array.isArray(fallbackInputs)) {
    fallbackInputs.slice(0, MAX_EXAMPLES).forEach((input, i) => {
      const textInput = String(input || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join(', ');
      if (!textInput) return;
      out.push({
        name: `Example ${i + 1}`,
        input: textInput,
        output: '',
        explanation: '',
        source: 'official_example',
      });
    });
  }
  return out;
}

function cleanExample(s) {
  return String(s)
    .replace(/\s*\n\s*/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/=\s*,/g, '=')
    .trim();
}

export function htmlToText(html) {
  return String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|pre|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&mdash;/gi, '—')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------------------
// built-in fallback
// ---------------------------------------------------------------------------
function mergeBuiltin(problem, builtin) {
  if (!builtin) return problem;
  const examples = problem.examples && problem.examples.length
    ? problem.examples
    : (builtin.examples || []).map((ex) => ({ ...ex, source: 'official_example' }));
  return {
    ...problem,
    title: problem.title || builtin.title.replace(/^\d+\.\s*/, ''),
    frontendId: problem.frontendId || (builtin.title.match(/^(\d+)\./) || [])[1] || null,
    difficulty: problem.difficulty || builtin.difficulty,
    descriptionText: problem.descriptionText || builtin.description || '',
    descriptionHtml: problem.descriptionHtml || '',
    examples,
    url: problem.url || builtin.url || `https://leetcode.com/problems/${builtin.id}/`,
  };
}

function builtinProblem(builtin, cause) {
  const slug = builtin.slug || builtin.id;
  return {
    slug,
    url: builtin.url || `https://leetcode.com/problems/${slug}/`,
    source: 'builtin',
    title: builtin.title.replace(/^\d+\.\s*/, ''),
    frontendId: (builtin.title.match(/^(\d+)\./) || [])[1] || null,
    difficulty: builtin.difficulty || null,
    category: null,
    isPaidOnly: false,
    descriptionHtml: '',
    descriptionText: builtin.description || '',
    examples: (builtin.examples || []).map((ex) => ({ ...ex, source: 'official_example' })),
    hints: builtin.hints || [],
    starterCode: builtin.code || {},
    metaData: null,
    offline: true,
    notice: cause ? `Loaded built-in data (${cause.message}).` : 'Loaded built-in data.',
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Import a problem from pasted statement text or from the browser extension.
 * This is the reliable fallback when LeetCode blocks server-side requests.
 */
export function importProblem(payload = {}) {
  const rawText = String(payload.text || '').trim();
  const slug = slugFromInput(payload.slug || payload.url || '')
    || (rawText ? `imported-${Date.now().toString(36)}` : '');
  if (!slug) {
    throw new ProblemError('Provide a LeetCode slug, URL, or the problem statement text.');
  }

  const examples = Array.isArray(payload.examples) && payload.examples.length
    ? payload.examples.slice(0, MAX_EXAMPLES).map((ex, i) => ({
      name: ex.name || `Example ${i + 1}`,
      input: String(ex.input ?? ''),
      output: String(ex.output ?? ex.expected ?? ''),
      explanation: String(ex.explanation ?? ''),
      source: ex.source === 'generated' ? 'generated' : 'official_example',
    }))
    : (payload.descriptionHtml ? parseExamples(payload.descriptionHtml) : parseExamplesFromText(rawText));

  const sourceText = payload.descriptionHtml ? htmlToText(payload.descriptionHtml) : rawText;
  const titleMatch = sourceText.match(/^\s*(?:(\d+)\.\s+)?([A-Z][^\n]{2,120})$/m);
  const title = String(payload.title || '').trim()
    || (titleMatch && !/^(Example|Input|Output|Constraints)\b/i.test(titleMatch[2])
      ? titleMatch[2].trim()
      : humanize(slug));
  const frontendId = payload.frontendId
    || (titleMatch && titleMatch[1])
    || (sourceText.match(/^\s*(\d+)\.\s+/m) || [])[1]
    || null;
  const difficulty = payload.difficulty
    || (sourceText.match(/\b(Easy|Medium|Hard)\b/) || [])[1]
    || null;

  let descriptionText = String(payload.descriptionText || '').trim();
  if (!descriptionText && sourceText) {
    const idx = sourceText.search(/Example\s+1\s*:/i);
    descriptionText = (idx > 0 ? sourceText.slice(0, idx) : sourceText).trim();
    descriptionText = descriptionText.replace(/^\s*\d+\.\s+[^\n]+\n?/, '').trim();
  }
  if (!examples.length && !descriptionText) {
    throw new ProblemError('Could not find a description or examples in the pasted text.');
  }

  const url = /^https?:\/\//i.test(String(payload.url || ''))
    ? String(payload.url)
    : (slug.startsWith('imported-') ? null : `https://leetcode.com/problems/${slug}/`);

  const problem = {
    slug,
    url,
    source: payload.source === 'extension' ? 'extension' : 'imported',
    title,
    frontendId,
    difficulty,
    category: payload.category || null,
    isPaidOnly: false,
    descriptionHtml: String(payload.descriptionHtml || ''),
    descriptionText: descriptionText || '',
    examples,
    hints: Array.isArray(payload.hints) ? payload.hints.filter(Boolean).slice(0, 8) : [],
    starterCode: payload.starterCode && typeof payload.starterCode === 'object' ? payload.starterCode : {},
    metaData: payload.metaData || null,
    offline: false,
    notice: payload.notice || (payload.source === 'extension'
      ? 'Imported from the LeetCode page by the browser extension.'
      : 'Imported from pasted text. Examples and expected outputs are parsed from it.'),
    fetchedAt: new Date().toISOString(),
  };

  CACHE.set(slug, { problem, cachedAt: Date.now() });
  return problem;
}

function humanize(slug) {
  return String(slug).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
