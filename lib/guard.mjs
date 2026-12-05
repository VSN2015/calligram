import { tokenEquals } from './token.mjs';

export const TOKEN_COOKIE = 'calligram_token';
export const TOKEN_HEADER = 'x-calligram-token';
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store', // private text and photos: never kept by the browser or a proxy
};

export const cookieHeader = (token) => `${TOKEN_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`;

function cookieValue(header, name) {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

const fail = (status, code) => ({ ok: false, status, code });

const NONCE = /^[0-9a-f]{32}$/;
const LOGIN_CODE_PATH = '/api/login-code';

// Pure: checks Host, method, Origin (POST) and credentials, in that order.
// `session` is the per-start secret the browser cookie carries; `token` is the master token (local tools, header only).
// via 'code' means only "a login code was offered": the caller must consume it and may refuse it.
export function checkRequest({ method, url, headers }, { port, token, session }) {
  const host = headers.host;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return fail(403, 'bad_host');
  if (!['GET', 'HEAD', 'POST'].includes(method)) return fail(405, 'bad_method');

  let u = null;
  if (!url.startsWith('//')) { try { u = new URL(url, 'http://localhost'); } catch { /* malformed target: no query credentials */ } }
  const header = headers[TOKEN_HEADER];

  if (method === 'POST' && headers.origin !== `http://${host}`) {
    // A local tool (not a browser: browsers always send Origin on POST) may ask for a login code with the master token.
    const local = headers.origin === undefined && u?.pathname === LOGIN_CODE_PATH && tokenEquals(header, token);
    if (!local) return fail(403, 'bad_origin');
  }

  if (method === 'GET' && u) {
    // c is checked first so a stale cookie cannot lock the user out of a fresh login.
    if (u.pathname === '/' || u.pathname === '/picture') {
      const c = u.searchParams.get('c');
      if (c !== null) return { ok: true, via: 'code', code: c };
    }
    const keys = [...u.searchParams.keys()];
    if (u.pathname === '/api/ping' && keys.length === 1 && keys[0] === 'n' && NONCE.test(u.searchParams.get('n'))) return { ok: true, via: 'nonce' };
  }

  if (header !== undefined) return tokenEquals(header, session) || tokenEquals(header, token) ? { ok: true, via: 'header' } : fail(401, 'bad_token');
  const cookie = cookieValue(headers.cookie, TOKEN_COOKIE);
  if (cookie === undefined) return fail(401, 'no_token');
  return tokenEquals(cookie, session) ? { ok: true, via: 'cookie' } : fail(401, 'bad_token');
}
