/**
 * TRACE LeetCode content script.
 *
 * Runs only on problem pages. It reads the public page content and the user's
 * editor text when the popup explicitly asks, then returns a plain object to
 * the extension. It never reads credentials and never writes to the page.
 */

const LANGUAGE_LABELS = {
  'python3': 'python3',
  'python': 'python3',
  'java': 'java',
  'javascript': 'javascript',
  'typescript': 'typescript',
  'c++': 'cpp',
  'c': 'c',
  'c#': 'csharp',
  'go': 'go',
  'golang': 'go',
  'ruby': 'ruby',
  'swift': 'swift',
  'kotlin': 'kotlin',
  'rust': 'rust',
  'scala': 'scala',
  'php': 'php',
  'dart': 'dart',
  'racket': 'racket',
  'erlang': 'erlang',
  'elixir': 'elixir',
};

function slugFromLocation() {
  const m = location.pathname.match(/\/problems\/([A-Za-z0-9-]+)/);
  return m ? m[1] : null;
}

function readNextQuestion() {
  const node = document.getElementById('__NEXT_DATA__');
  if (!node || !node.textContent) return null;
  try {
    const data = JSON.parse(node.textContent);
    const queries = data?.props?.pageProps?.dehydratedState?.queries;
    if (!Array.isArray(queries)) return null;
    for (const entry of queries) {
      const q = entry?.state?.data?.question;
      if (q && typeof q === 'object') return q;
    }
  } catch {
    return null;
  }
  return null;
}

function isVisible(node) {
  if (!node) return false;
  const rect = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
}

function detectLanguage(question) {
  const candidates = [];
  for (const node of document.querySelectorAll('button, [role="button"], [role="combobox"]')) {
    const text = (node.innerText || '').trim();
    if (!text || text.length > 16) continue;
    const id = LANGUAGE_LABELS[text.toLowerCase()];
    if (id && isVisible(node)) candidates.push({ id, label: text, rect: node.getBoundingClientRect() });
  }
  if (candidates.length) {
    // Prefer a selector near the editor.
    const editor = document.querySelector('.cm-content, .monaco-editor, [data-cy="code-editor"]');
    if (editor) {
      const top = editor.getBoundingClientRect().top;
      candidates.sort((a, b) => Math.abs(a.rect.top - top) - Math.abs(b.rect.top - top));
    }
    return { id: candidates[0].id, label: candidates[0].label };
  }
  // Fall back to the first starter language LeetCode exposes.
  const first = question?.codeSnippets?.[0];
  if (first?.langSlug) {
    return { id: LANGUAGE_LABELS[String(first.langSlug).toLowerCase()] || first.langSlug, label: first.lang };
  }
  return { id: 'python3', label: 'Python3' };
}

function readEditorCode() {
  // LeetCode currently renders CodeMirror 6. Reading .cm-line text keeps
  // leading indentation because the lines use white-space: pre.
  const cm = document.querySelector('.cm-content');
  if (cm) {
    const lines = [...cm.querySelectorAll('.cm-line')].map((line) => line.textContent ?? '');
    if (lines.length) return lines.join('\n');
    const text = cm.innerText;
    if (text) return text;
  }
  const monaco = document.querySelector('.monaco-editor');
  if (monaco) {
    const lines = [...monaco.querySelectorAll('.view-line')].map((line) => line.textContent ?? '');
    if (lines.length) return lines.join('\n');
  }
  const textarea = document.querySelector('textarea');
  return textarea?.value || '';
}

function starterCodeMap(question) {
  const out = {};
  for (const snippet of question?.codeSnippets || []) {
    if (!snippet?.langSlug || !snippet.code) continue;
    const id = LANGUAGE_LABELS[String(snippet.langSlug).toLowerCase()] || snippet.langSlug;
    out[id] = snippet.code;
  }
  return out;
}

function capture() {
  const slug = slugFromLocation();
  if (!slug) {
    return { ok: false, error: 'Open a LeetCode problem page first (leetcode.com/problems/…).' };
  }
  const question = readNextQuestion();
  if (!question) {
    return {
      ok: false,
      error: 'Could not read the public problem data on this page. Reload the page and try again.',
      slug,
      url: location.href,
    };
  }
  const language = detectLanguage(question);
  const code = readEditorCode();
  return {
    ok: true,
    payload: {
      source: 'extension',
      slug,
      url: `https://leetcode.com/problems/${slug}/`,
      title: question.title || question.questionTitle || slug,
      frontendId: question.questionFrontendId || question.questionId || null,
      difficulty: question.difficulty || null,
      category: question.categoryTitle || null,
      descriptionHtml: question.content || '',
      hints: Array.isArray(question.hints) ? question.hints : [],
      starterCode: starterCodeMap(question),
      metaData: question.metaData || null,
      code,
      language: language.id,
      languageLabel: language.label,
    },
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'TRACE_CAPTURE') return undefined;
  let result;
  try {
    result = capture();
  } catch (e) {
    result = { ok: false, error: e?.message || String(e) };
  }
  sendResponse(result);
  return true;
});
