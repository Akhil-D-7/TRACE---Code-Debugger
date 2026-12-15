/* global chrome */

const DEFAULT_BASE = 'http://127.0.0.1:7331';
let capture = null;
let baseUrl = DEFAULT_BASE;

const $ = (id) => document.getElementById(id);
const statusBox = $('statusBox');
const statusEl = $('status');
const details = $('details');

function setStatus(text, kind = 'info') {
  statusEl.className = `status ${kind}`;
  statusEl.textContent = text;
  statusBox.classList.remove('hidden');
}

function setDetails(payload) {
  $('problemTitle').textContent = payload.title || payload.slug;
  $('problemSlug').textContent = payload.slug || '—';
  const diff = $('problemDifficulty');
  diff.textContent = payload.difficulty || '—';
  diff.className = `badge ${String(payload.difficulty || '').toLowerCase()}`;
  $('problemLanguage').textContent = payload.languageLabel || payload.language || '—';
  $('codeLength').textContent = payload.code ? `${payload.code.length.toLocaleString()} chars` : 'empty';
  details.classList.remove('hidden');
  $('openBtn').disabled = false;
  $('openNoCodeBtn').disabled = false;
}

async function loadBase() {
  const stored = await chrome.storage.local.get({ traceBase: DEFAULT_BASE });
  baseUrl = normalizeBase(stored.traceBase);
  $('baseUrl').value = baseUrl;
}

async function saveBase() {
  baseUrl = normalizeBase($('baseUrl').value);
  $('baseUrl').value = baseUrl;
  await chrome.storage.local.set({ traceBase: baseUrl });
}

function normalizeBase(value) {
  let out = String(value || DEFAULT_BASE).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(out)) out = `http://${out}`;
  return out || DEFAULT_BASE;
}

async function openTrace({ includeCode }) {
  if (!capture?.payload) return;
  await saveBase();
  const payload = capture.payload;
  $('openBtn').disabled = true;
  $('openNoCodeBtn').disabled = true;

  try {
    // Store the full problem (description + examples) in the local TRACE server
    // so the standalone app can render it, then hand the code over via URL.
    const res = await fetch(`${baseUrl}/api/problem/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        // The server parses examples from the description HTML if needed.
        text: payload.descriptionHtml || '',
      }),
    });
    if (!res.ok) {
      let message = `TRACE returned HTTP ${res.status}.`;
      try {
        const body = await res.json();
        if (body?.error) message = body.error;
      } catch { /* ignore */ }
      throw new Error(message);
    }
    const data = await res.json();
    const problem = data.problem || {};
    const slug = problem.slug || payload.slug;

    const params = new URLSearchParams();
    params.set('slug', slug);
    if (includeCode && payload.code) params.set('code', payload.code);
    if (payload.language) params.set('lang', payload.language);
    const url = `${baseUrl}/?${params.toString()}`;

    if (url.length > 1_500_000) {
      params.delete('code');
      const fallback = `${baseUrl}/?${params.toString()}`;
      await chrome.tabs.create({ url: fallback });
      setStatus('The editor code was too large for a handoff URL. Opened the problem without code.', 'info');
      return;
    }

    await chrome.tabs.create({ url });
    setStatus(`Opened ${problem.title || slug} in TRACE.`, 'ok');
    window.close();
  } catch (e) {
    setStatus(`Could not reach TRACE at ${baseUrl}. Start the server with "npm start" and try again. (${e.message})`, 'error');
    $('openBtn').disabled = false;
    $('openNoCodeBtn').disabled = false;
  }
}

function captureFromTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || !/^https:\/\/leetcode\.com\/problems\//.test(tab.url || '')) {
      setStatus('Open a LeetCode problem page first (leetcode.com/problems/…).', 'error');
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: 'TRACE_CAPTURE' }, (result) => {
      if (chrome.runtime.lastError) {
        setStatus('The page reader is not loaded. Reload the LeetCode tab, then open this popup again.', 'error');
        return;
      }
      if (!result?.ok) {
        setStatus(result?.error || 'Could not read this problem page.', 'error');
        return;
      }
      capture = result;
      setStatus('Problem detected. Ready to hand off.', 'ok');
      setDetails(result.payload);
    });
  });
}

$('openBtn').addEventListener('click', () => openTrace({ includeCode: true }));
$('openNoCodeBtn').addEventListener('click', () => openTrace({ includeCode: false }));

document.addEventListener('DOMContentLoaded', async () => {
  await loadBase();
  captureFromTab();
});
