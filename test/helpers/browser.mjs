import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFile, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const NO_BROWSER = 'no Chrome, Edge or Chromium found (set CALLIGRAM_BROWSER)';

const FIXED = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ...['LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)'].flatMap((v) => (process.env[v] ? [
    path.join(process.env[v], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env[v], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env[v], 'Chromium', 'Application', 'chrome.exe'),
  ] : [])),
];

export function findBrowser(env = process.env) {
  if (env.CALLIGRAM_BROWSER) return existsSync(env.CALLIGRAM_BROWSER) ? env.CALLIGRAM_BROWSER : null;
  for (const p of FIXED) if (existsSync(p)) return p;
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    for (const name of ['google-chrome', 'chromium', 'microsoft-edge']) if (dir && existsSync(path.join(dir, name))) return path.join(dir, name);
  }
  return null;
}

// Runs the page in headless Chrome and returns the DOM after it ran. A page that dumped while its own result was still "pending" (a loaded machine
// ran out of virtual time first) or that dumped no complete page (the browser hung or was killed) is run again with twice the budget, up to three runs in all.
// shortcut: a rerun loads the same URL, so a page that already spent its single-use login code (?c=) comes back as bad_token; take a URL factory if that ever hides a real failure.
export async function runPage(url, opts = {}) {
  let out;
  for (let n = 0, budgetMs = opts.budgetMs ?? 20000; n < 3; n++, budgetMs *= 2) {
    out = await runOnce(url, { ...opts, budgetMs });
    if (/<\/html>\s*$/.test(out) && !/<pre id="result">pending<\/pre>/.test(out)) break;
  }
  return out;
}

function runOnce(url, { timeoutMs = 60000, budgetMs = 20000, windowSize = null } = {}) {
  const exe = findBrowser();
  if (!exe) return Promise.reject(new Error(NO_BROWSER));
  const dir = mkdtempSync(path.join(tmpdir(), 'calligram-browser-'));
  const args = ['--headless', '--disable-gpu', '--hide-scrollbars', `--virtual-time-budget=${budgetMs}`, '--dump-dom', `--user-data-dir=${dir}`, ...(windowSize ? [`--window-size=${windowSize}`] : []), url];
  if (process.getuid?.() === 0 || process.env.CALLIGRAM_BROWSER_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); p.kill('SIGKILL'); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* temp dir; helper processes may still be exiting */ } resolve(out); };
    p.stdout.on('data', (d) => { out += d; if (/<\/html>\s*$/.test(out)) finish(); }); // the browser can linger after dumping the DOM
    p.on('error', reject);
    p.on('close', finish);
  });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

// Read-only static files under root, on 127.0.0.1, no token: for tests only, not the product server.
// extra: { '/path': { type, body, headers?, onHit? } } answers those paths instead of files.
export function staticServer(root, { extra = {} } = {}) {
  const base = path.resolve(root);
  const server = createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { rel = null; }
    const hit = req.method === 'GET' && rel !== null && Object.hasOwn(extra, rel) ? extra[rel] : null;
    if (hit) { hit.onHit?.(); res.writeHead(200, { 'content-type': hit.type, ...hit.headers }).end(hit.body); return; }
    const file = rel === null ? null : path.resolve(base, '.' + rel);
    if (req.method !== 'GET' || !file || (file !== base && !file.startsWith(base + path.sep))) { res.writeHead(404).end(); return; }
    readFile(file, (err, buf) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(buf);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
  })));
}

export function extractResult(html) {
  const m = /<pre id="result">([\s\S]*?)<\/pre>/.exec(html);
  if (!m) throw new Error('no <pre id="result"> in the page');
  return m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
}
