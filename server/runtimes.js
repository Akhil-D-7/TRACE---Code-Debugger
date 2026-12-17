import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { LANGUAGES } from './languages.js';

let cache = null;
let cacheExpiresAt = 0;
const TTL = 60_000;
const FAILURE_TTL = 5_000;

function probe(command, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      const out = `${stdout || ''}${stderr || ''}`.trim();
      if (err && !out) resolve({ ok: false, output: '', error: err.message });
      else resolve({ ok: true, output: out });
    });
  });
}

async function candidatesFor(lang) {
  const base = [...(lang.runtime?.candidates || [])];
  if (lang.id !== 'java') return base;
  const out = [];
  if (process.env.JAVA_HOME) {
    const exe = process.platform === 'win32' ? 'javac.exe' : 'javac';
    out.push(path.join(process.env.JAVA_HOME, 'bin', exe));
  }
  out.push(...base);
  if (process.platform === 'win32') {
    for (const root of ['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium']) {
      try {
        const entries = await fs.readdir(root, { withFileTypes: true });
        for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))) {
          out.push(path.join(root, entry.name, 'bin', 'javac.exe'));
        }
      } catch { /* optional install location */ }
    }
  }
  return [...new Set(out)];
}

export async function detectRuntimes(force = false) {
  if (!force && cache && Date.now() < cacheExpiresAt) return cache;
  const results = await Promise.all(
    LANGUAGES.map(async (lang) => {
      const candidates = await candidatesFor(lang);
      let chosen = null;
      let version = null;
      // One retry: a cold or briefly overloaded host (common on small
      // containers) can make a healthy javac/Python probe fail transiently.
      // Declaring Java unavailable from a single probe disables it in the UI.
      for (let attempt = 0; attempt < 2 && !chosen; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 350));
        for (const cmd of candidates) {
          const r = await probe(cmd, lang.runtime.args || ['--version']);
          if (!r.ok) continue;
          chosen = cmd;
          const m = r.output.match(lang.runtime.versionPattern) || r.output.match(/(\d+\.\d+[\d.]*)/);
          version = m ? m[1] : r.output.split('\n')[0].slice(0, 60);
          break;
        }
      }
      return {
        id: lang.id,
        label: lang.label,
        available: !!chosen,
        command: chosen,
        version,
        adapter: lang.adapter,
        debugSupported: !!lang.adapter && !!chosen,
        reason: chosen
          ? null
          : `No ${candidates.join(' / ')} found on PATH. Install ${lang.label} to debug it here.`,
      };
    }),
  );
  cache = Object.fromEntries(results.map((r) => [r.id, r]));
  // Cache healthy results for a minute, but re-probe quickly after a
  // transient failure so a supported engine does not stay disabled in the UI.
  const hasMissingSupported = results.some((r) => r.debugSupported === false && !!r.adapter);
  cacheExpiresAt = Date.now() + (hasMissingSupported ? FAILURE_TTL : TTL);
  return cache;
}

export async function requireRuntime(id) {
  const all = await detectRuntimes();
  return all[id] || null;
}
