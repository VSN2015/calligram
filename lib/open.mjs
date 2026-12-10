import os from 'node:os';
import { existsSync } from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calligramHome, projectPaths } from './paths.mjs';
import { ensurePrivateRoot } from './fsutil.mjs';
import { ensureToken } from './token.mjs';
import { resolveProjectRoot, projectSlug } from './gitroot.mjs';
import { findWorker, spawnDetachedWorker } from './worker.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const findPort = async (home, token) => (await findWorker(home, token))?.port ?? null;

// Local tool call (master token header, no Origin): asks the worker for a single-use login code.
function fetchLoginCode(port, token) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/login-code', method: 'POST', timeout: 2000,
      headers: { host: `127.0.0.1:${port}`, 'x-calligram-token': token } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { const c = JSON.parse(Buffer.concat(chunks).toString('utf8')).code; resolve(res.statusCode === 200 && /^[0-9a-f]{32}$/.test(c) ? c : null); } catch { resolve(null); }
      });
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
    req.end();
  });
}

export async function runOpen({ env, homedir = os.homedir, cwd, openBrowser, spawnWorker = spawnDetachedWorker, waitMs = 5000 }) {
  const home = calligramHome(env, homedir);
  if (!ensurePrivateRoot(home)) return { ok: false, reason: 'unsafe_home' };
  const token = ensureToken(home);
  let port = await findPort(home, token);
  if (port === null) {
    try { spawnWorker({ env, homedir }); } catch { return { ok: false, reason: 'worker_unavailable' }; }
    const end = Date.now() + waitMs;
    while (port === null && Date.now() < end) { await sleep(100); port = await findPort(home, token); }
    if (port === null) return { ok: false, reason: 'worker_unavailable' };
  }
  const code = await fetchLoginCode(port, token);
  if (code === null) return { ok: false, reason: 'worker_unavailable' };
  let url = `http://127.0.0.1:${port}/?c=${code}`;
  const r = resolveProjectRoot(cwd, { userHome: homedir() });
  if (r.ok) {
    const slug = projectSlug(r.root);
    if (existsSync(projectPaths(home, slug).projectJson)) url += `&p=${slug}`;
  }
  try { await openBrowser(url); } catch { return { ok: false, reason: 'browser_failed' }; }
  return { ok: true, url };
}

const MESSAGES = {
  unsafe_home: 'Calligram could not open: its data folder is not private to you.',
  worker_unavailable: 'Calligram could not start its background worker.',
  browser_failed: `Calligram is running but could not open your browser. In your own terminal (not through Claude), from your project folder, run node "${fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '')}/scripts/open.mjs" --print-url and open the address it prints.`,
};
export const formatOpenResult = (r) => (r.ok ? 'Calligram is open in your browser.' : MESSAGES[r.reason]);

// Resolves once the launcher has started; rejects if it cannot (e.g. no xdg-open).
export function openUrl(url, spawnFn = spawn, platform = process.platform, env = process.env) {
  // xdg-open without a display starts fine and then finds no browser, so refuse up front (SSH, containers)
  if (platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return Promise.reject(new Error('no display'));
  const [cmd, args] = platform === 'darwin' ? ['open', [url]]
    : platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  return new Promise((resolve, reject) => {
    // the launcher and a browser it starts must not keep the caller's project folder as working folder (Windows locks it)
    const child = spawnFn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true, cwd: os.homedir() });
    child.once('error', reject);
    child.once('spawn', () => { child.on('error', () => {}); child.unref(); resolve(); });
  });
}
