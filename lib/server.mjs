import http from 'node:http';
import { randomBytes, createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRequest, cookieHeader, SECURITY_HEADERS } from './guard.mjs';
import { route, sendJson } from './routes.mjs';
import { logEvent } from './log.mjs';
import { createAi } from './ai.mjs';
import { createBudget } from './budget.mjs';
import { createSummarizer } from './summarizer.mjs';

export const DEFAULT_WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const SEGMENT = /^[A-Za-z0-9._-]+$/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i; // Windows device names, refused on every OS

async function sendFile(res, file, type) {
  let data;
  try { data = await readFile(file); } catch { return sendJson(res, 404, { error: 'not_found' }); }
  res.writeHead(200, { 'content-type': type });
  res.end(data);
}

async function sendApp(res, webDir, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname.slice('/app/'.length)); } catch { return sendJson(res, 404, { error: 'not_found' }); }
  const parts = rel.split('/');
  const type = TYPES[path.extname(rel)];
  if (!type || type === TYPES['.html'] || !parts.every((p) => SEGMENT.test(p) && !RESERVED.test(p) && p !== '.' && p !== '..')) return sendJson(res, 404, { error: 'not_found' });
  const root = path.resolve(webDir);
  const file = path.resolve(root, ...parts);
  if (!file.startsWith(root + path.sep)) return sendJson(res, 404, { error: 'not_found' });
  return sendFile(res, file, type);
}

export function createServer({ home, token, version, webDir = DEFAULT_WEB_DIR, tz, userHome, homedir, maxChars, now = Date.now, env = process.env, drawTimeoutMs, ai = createAi({ home, env, homedir, timeoutMs: drawTimeoutMs }), budget = createBudget({ home, tz }), summarizer = createSummarizer({ home, env, resolve: ai.resolve, run: ai.run, jobs: ai.jobs, budget, tz }) }) {
  const session = randomBytes(32).toString('hex'); // in memory only: the cookie never carries the master token
  const codes = new Map(); // single-use login codes -> expiry (ms)
  const consume = (code) => {
    const exp = codes.get(code); codes.delete(code);
    return exp !== undefined && exp > now();
  };
  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    try {
      // Port is read at request time so port 0 and listenLocal's retries work.
      if (req.url.startsWith('/api/')) res.setHeader('cache-control', 'no-store');
      const ctx = { home, version, tz, userHome, homedir, maxChars, ai, summarizer, budget, port: server.address().port, mac: (n) => createHmac('sha256', token).update(n).digest('hex') };
      const verdict = checkRequest({ method: req.method, url: req.url, headers: req.headers }, { port: ctx.port, token, session });
      if (!verdict.ok) return sendJson(res, verdict.status, { error: verdict.code });

      // Refuse on the raw target (`//x`, `/\x`: WHATWG reads `\` as `/`, so `/\localhost/` keeps origin localhost), then parse as guard.mjs does.
      let url = null;
      if (/^\/(?![/\\])/.test(req.url)) {
        try { url = new URL(req.url, 'http://localhost'); } catch { /* malformed */ }
      }
      if (!url || url.origin !== 'http://localhost') return sendJson(res, 400, { error: 'bad_target' });

      if (verdict.via === 'code') {
        if (!consume(verdict.code)) return sendJson(res, 401, { error: 'bad_token' });
        url.searchParams.delete('c');
        res.writeHead(302, { location: url.pathname + url.search, 'set-cookie': cookieHeader(session) });
        return res.end();
      }
      if (req.method === 'POST' && url.pathname === '/api/login-code') {
        for (const [c, exp] of codes) if (exp <= now()) codes.delete(c);
        const code = randomBytes(16).toString('hex');
        codes.set(code, now() + 60_000);
        return sendJson(res, 200, { code });
      }
      if (url.pathname.startsWith('/api/')) res.setHeader('cache-control', 'no-store');
      if (await route(ctx, req, res, url)) return;
      if (req.method === 'POST') return sendJson(res, 404, { error: 'not_found' });
      if (url.pathname === '/') return await sendFile(res, path.join(webDir, 'index.html'), TYPES['.html']);
      if (url.pathname === '/picture') return await sendFile(res, path.join(webDir, 'picture.html'), TYPES['.html']);
      if (url.pathname.startsWith('/app/')) return await sendApp(res, webDir, url.pathname);
      return sendJson(res, 404, { error: 'not_found' });
    } catch (err) {
      logEvent(home, 'server_error', { code: typeof err?.code === 'string' ? err.code : 'internal' });
      if (!res.headersSent) sendJson(res, 500, { error: 'internal' }); else res.destroy();
    }
  });
  server.ai = ai;
  server.summarizer = summarizer;
  return server;
}

// Listens on 127.0.0.1; a busy port moves to the next (port 0 = any free port, no retry).
export async function listenLocal(server, port, tries = 20) {
  for (let i = 0; ; i++) {
    try {
      return await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port === 0 ? 0 : port + i, '127.0.0.1', () => { server.off('error', reject); resolve(server.address().port); });
      });
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || port === 0 || i + 1 >= tries) throw err;
    }
  }
}
