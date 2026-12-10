import http from 'node:http';
import { ensureToken } from '../../lib/token.mjs';
import { createServer, listenLocal } from '../../lib/server.mjs';
import { createAi } from '../../lib/ai.mjs';
import { mkdirSync } from 'node:fs';

// findClaude's fixed fallbacks ignore the sandbox env, so tests never get the default ai: it resolves no claude.
export const noClaudeAi = (sb) => createAi({ home: sb.home, env: sb.env, resolve: () => null });

export async function startTestServer(sb, { webDir, token, maxChars, ai } = {}) {
  mkdirSync(sb.home, { recursive: true });
  token ??= ensureToken(sb.home);
  ai ??= noClaudeAi(sb);
  const server = createServer({ home: sb.home, token, version: '9.9.9', webDir, tz: 'UTC', userHome: sb.userHome, homedir: sb.homedir, maxChars, env: sb.env, ai });
  const port = await listenLocal(server, 0);
  const req = ({ method = 'GET', path = '/', headers = {}, body, auth = true } = {}) => new Promise((resolve, reject) => {
    const h = { host: `127.0.0.1:${port}`, ...(auth ? { 'x-calligram-token': token } : {}), ...(method === 'POST' ? { origin: `http://127.0.0.1:${port}` } : {}) };
    for (const [k, v] of Object.entries(headers)) { if (v === undefined) delete h[k.toLowerCase()]; else h[k.toLowerCase()] = v; }
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: buf, text: buf.toString('utf8'), json: () => JSON.parse(buf.toString('utf8')) });
      });
    });
    r.on('error', reject);
    r.end(body);
  });
  // A fresh single-use login code, as scripts/open.mjs gets one: master token header, no Origin.
  const loginCode = async () => (await req({ method: 'POST', path: '/api/login-code', headers: { origin: undefined } })).json().code;
  return { port, token, server, req, loginCode, close: async () => { await server.ai.shutdown(); await new Promise((res) => { server.closeAllConnections(); server.close(() => res()); }); } };
}
