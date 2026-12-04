import os from 'node:os';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { calligramHome, projectPaths } from './paths.mjs';
import { ensurePrivateRoot } from './fsutil.mjs';
import { ensureToken } from './token.mjs';
import { resolveProjectRoot, projectSlug } from './gitroot.mjs';
import { readWorkerInfo, pingWorker, spawnDetachedWorker } from './worker.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPort(home, token) {
  const info = readWorkerInfo(home);
  return info && await pingWorker({ port: info.port, token }) ? info.port : null;
}

export async function runOpen({ env, homedir = os.homedir, cwd, openBrowser, spawnWorker = spawnDetachedWorker, waitMs = 5000 }) {
  const home = calligramHome(env, homedir);
  if (!ensurePrivateRoot(home)) return { ok: false, reason: 'unsafe_home' };
  const token = ensureToken(home);
  let port = await findPort(home, token);
  if (port === null) {
    try { spawnWorker({ env }); } catch { return { ok: false, reason: 'worker_unavailable' }; }
    const end = Date.now() + waitMs;
    while (port === null && Date.now() < end) { await sleep(100); port = await findPort(home, token); }
    if (port === null) return { ok: false, reason: 'worker_unavailable' };
  }
  let url = `http://127.0.0.1:${port}/?k=${token}`;
  const r = resolveProjectRoot(cwd, { userHome: homedir() });
  if (r.ok) {
    const slug = projectSlug(r.root);
    if (existsSync(projectPaths(home, slug).projectJson)) url += `&p=${slug}`;
  }
  try { openBrowser(url); } catch { return { ok: false, reason: 'browser_failed' }; }
  return { ok: true, url };
}

const MESSAGES = {
  unsafe_home: 'Calligram could not open: its data folder is not private to you.',
  worker_unavailable: 'Calligram could not start its background worker.',
  browser_failed: 'Calligram is running but could not open your browser.',
};
export const formatOpenResult = (r) => (r.ok ? 'Calligram is open in your browser.' : MESSAGES[r.reason]);

export function openUrl(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}
