import { tokenEquals } from './token.mjs';

export const TOKEN_COOKIE = 'calligram_token';
export const TOKEN_HEADER = 'x-calligram-token';
export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
export const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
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

// Pure: checks Host, method, Origin (POST) and token, in that order.
export function checkRequest({ method, url, headers }, { port, token }) {
  const host = headers.host;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return fail(403, 'bad_host');
  if (!['GET', 'HEAD', 'POST'].includes(method)) return fail(405, 'bad_method');
  if (method === 'POST' && headers.origin !== `http://${host}`) return fail(403, 'bad_origin');

  // k on GET / or /picture is checked first so a stale cookie cannot lock the user out and Task 4 can strip k.
  let k;
  if (method === 'GET' && !url.startsWith('//')) {
    let u; try { u = new URL(url, 'http://localhost'); } catch { u = null; } // malformed target: no query token
    if (u && (u.pathname === '/' || u.pathname === '/picture')) k = u.searchParams.get('k') ?? undefined;
  }
  if (tokenEquals(k, token)) return { ok: true, via: 'query' };

  let via = 'header', given = headers[TOKEN_HEADER];
  if (given === undefined) { via = 'cookie'; given = cookieValue(headers.cookie, TOKEN_COOKIE); }
  if (given === undefined) { via = 'query'; given = k; }
  if (given === undefined) return fail(401, 'no_token');
  return tokenEquals(given, token) ? { ok: true, via } : fail(401, 'bad_token');
}
