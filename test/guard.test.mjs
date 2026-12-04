import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, cookieHeader, CSP, SECURITY_HEADERS, TOKEN_COOKIE, TOKEN_HEADER } from '../lib/guard.mjs';

const ctx = { port: 47615, token: 'a'.repeat(64) };
const req = (o = {}) => ({ method: 'GET', url: '/api/ping', ...o, headers: { host: '127.0.0.1:47615', 'x-calligram-token': ctx.token, ...o.headers } });

test('a good request passes and reports how it was authorised', () => {
  assert.deepEqual(checkRequest(req(), ctx), { ok: true, via: 'header' });
  assert.deepEqual(checkRequest(req({ headers: { host: 'localhost:47615', 'x-calligram-token': undefined, cookie: `x=1; calligram_token=${ctx.token}` } }), ctx), { ok: true, via: 'cookie' });
});
test('a wrong or missing Host is refused whatever the token', () => {
  for (const host of ['evil.example', '127.0.0.1:1', '127.0.0.1', undefined, 'localhost:47615.evil.example'])
    assert.deepEqual(checkRequest(req({ headers: { host } }), ctx), { ok: false, status: 403, code: 'bad_host' }, String(host));
});
test('only GET, HEAD and POST; OPTIONS gets 405', () => {
  for (const method of ['OPTIONS', 'PUT', 'DELETE', 'PATCH']) assert.deepEqual(checkRequest(req({ method }), ctx), { ok: false, status: 405, code: 'bad_method' });
});
test('POST needs an Origin equal to http://<Host>', () => {
  const post = (origin) => checkRequest(req({ method: 'POST', headers: { origin } }), ctx);
  assert.equal(post('http://127.0.0.1:47615').ok, true);
  for (const o of [undefined, 'null', 'http://evil.example', 'http://127.0.0.1:1', 'https://127.0.0.1:47615']) assert.equal(post(o).code, 'bad_origin', String(o));
});
test('POST on localhost host passes with a matching Origin', () => {
  const r = checkRequest(req({ method: 'POST', headers: { host: 'localhost:47615', origin: 'http://localhost:47615' } }), ctx);
  assert.equal(r.ok, true);
});
test('a wrong header is bad_token even with a valid cookie (no fallthrough)', () => {
  const r = checkRequest(req({ headers: { 'x-calligram-token': 'b'.repeat(64), cookie: `calligram_token=${ctx.token}` } }), ctx);
  assert.deepEqual(r, { ok: false, status: 401, code: 'bad_token' });
});
test('no token is 401 no_token, a wrong one 401 bad_token (also for a wrong same-length token)', () => {
  const t = (token) => checkRequest(req({ headers: { 'x-calligram-token': token } }), ctx);
  assert.deepEqual(t(undefined), { ok: false, status: 401, code: 'no_token' });
  for (const bad of ['b'.repeat(64), 'short']) assert.deepEqual(t(bad), { ok: false, status: 401, code: 'bad_token' });
});
test('the k query parameter is honoured only for GET / and GET /picture', () => {
  const q = (url, method = 'GET') => checkRequest({ method, url, headers: { host: '127.0.0.1:47615', origin: 'http://127.0.0.1:47615' } }, ctx);
  assert.deepEqual(q(`/?k=${ctx.token}`), { ok: true, via: 'query' });
  assert.equal(q(`/picture?p=x&k=${ctx.token}`).ok, true);
  for (const bad of [`/api/ping?k=${ctx.token}`, `/app/js/a.js?k=${ctx.token}`]) assert.equal(q(bad).code, 'no_token');
  assert.equal(q(`/?k=${ctx.token}`, 'POST').code, 'no_token');
  assert.equal(q('/?k=wrong').code, 'bad_token');
  assert.equal(q('//?k=x').code, 'no_token');
  assert.equal(q(`//evil.example/?k=${ctx.token}`).code, 'no_token');
  assert.equal(q(`/?k=${ctx.token}`, 'HEAD').code, 'no_token');
  const withCookie = (cookie, url) => checkRequest({ method: 'GET', url, headers: { host: '127.0.0.1:47615', cookie } }, ctx);
  assert.deepEqual(withCookie('calligram_token=stale', `/?k=${ctx.token}`), { ok: true, via: 'query' });
  assert.deepEqual(withCookie(`calligram_token=${ctx.token}`, `/?k=${ctx.token}`), { ok: true, via: 'query' });
  assert.deepEqual(withCookie(`calligram_token=${ctx.token}`, '/?k=wrong'), { ok: true, via: 'cookie' });
  assert.deepEqual(withCookie('calligram_token=stale', '/?k=wrong'), { ok: false, status: 401, code: 'bad_token' });
});
test('the cookie is HttpOnly, SameSite=Strict and the CSP forbids inline script, remote loads and framing', () => {
  assert.equal(cookieHeader('t'), 'calligram_token=t; HttpOnly; SameSite=Strict; Path=/');
  assert.match(cookieHeader('t'), /; HttpOnly; SameSite=Strict; Path=\/$/);
  assert.match(CSP, /script-src 'self'(;|$)/); assert.doesNotMatch(CSP, /unsafe-inline|unsafe-eval|https?:/);
  assert.match(CSP, /frame-ancestors 'none'/);
  assert.equal(SECURITY_HEADERS['content-security-policy'], CSP);
  assert.equal(TOKEN_COOKIE, 'calligram_token'); assert.equal(TOKEN_HEADER, 'x-calligram-token');
});
