import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, cookieHeader, CSP, SECURITY_HEADERS, TOKEN_COOKIE, TOKEN_HEADER } from '../lib/guard.mjs';

const ctx = { port: 47615, token: 'a'.repeat(64), session: 's'.repeat(64) };
const req = (o = {}) => ({ method: 'GET', url: '/api/ping', ...o, headers: { host: '127.0.0.1:47615', 'x-calligram-token': ctx.token, ...o.headers } });

test('a good request passes and reports how it was authorised', () => {
  assert.deepEqual(checkRequest(req(), ctx), { ok: true, via: 'header' });
  assert.deepEqual(checkRequest(req({ headers: { host: 'localhost:47615', 'x-calligram-token': undefined, cookie: `x=1; calligram_token=${ctx.session}` } }), ctx), { ok: true, via: 'cookie' });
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
  const r = checkRequest(req({ headers: { 'x-calligram-token': 'b'.repeat(64), cookie: `calligram_token=${ctx.session}` } }), ctx);
  assert.deepEqual(r, { ok: false, status: 401, code: 'bad_token' });
});
test('no token is 401 no_token, a wrong one 401 bad_token (also for a wrong same-length token)', () => {
  const t = (token) => checkRequest(req({ headers: { 'x-calligram-token': token } }), ctx);
  assert.deepEqual(t(undefined), { ok: false, status: 401, code: 'no_token' });
  for (const bad of ['b'.repeat(64), 'short']) assert.deepEqual(t(bad), { ok: false, status: 401, code: 'bad_token' });
});
test('the session secret works in a header or a cookie; the master token only in a header', () => {
  const h = (extra) => checkRequest({ method: 'GET', url: '/api/x', headers: { host: '127.0.0.1:47615', ...extra } }, ctx);
  assert.deepEqual(h({ 'x-calligram-token': ctx.session }), { ok: true, via: 'header' });
  assert.deepEqual(h({ 'x-calligram-token': ctx.token }), { ok: true, via: 'header' });
  assert.deepEqual(h({ cookie: `calligram_token=${ctx.session}` }), { ok: true, via: 'cookie' });
  assert.deepEqual(h({ cookie: `calligram_token=${ctx.token}` }), { ok: false, status: 401, code: 'bad_token' });
});
test('the c login code is offered only for GET / and GET /picture and k is no longer a login', () => {
  const q = (url, method = 'GET') => checkRequest({ method, url, headers: { host: '127.0.0.1:47615', origin: 'http://127.0.0.1:47615' } }, ctx);
  assert.deepEqual(q('/?c=abc'), { ok: true, via: 'code', code: 'abc' });
  assert.deepEqual(q('/picture?p=x&c=abc'), { ok: true, via: 'code', code: 'abc' });
  for (const bad of ['/api/ping?c=abc', '/app/js/a.js?c=abc', '//?c=x', '//evil.example/?c=abc']) assert.equal(q(bad).code, 'no_token', bad);
  assert.equal(q('/?c=abc', 'POST').code, 'no_token');
  assert.equal(q('/?c=abc', 'HEAD').code, 'no_token');
  assert.equal(q(`/?k=${ctx.token}`).code, 'no_token');
  assert.equal(q(`/picture?k=${ctx.token}`).code, 'no_token');
});
test('GET /api/ping?n=<32 hex> needs no token, but nothing else about it is loosened', () => {
  const n = 'ab'.repeat(16);
  const p = (url, o = {}) => checkRequest({ method: 'GET', url, headers: { host: '127.0.0.1:47615', ...o } }, ctx);
  assert.deepEqual(p(`/api/ping?n=${n}`), { ok: true, via: 'nonce' });
  for (const bad of ['/api/ping', '/api/ping?n=abc', `/api/ping?n=${n}0`, `/api/ping?n=${n.toUpperCase()}`, `/api/ping?n=${n}&x=1`, `/api/projects?n=${n}`, `/api/ping/x?n=${n}`])
    assert.equal(p(bad).code, 'no_token', bad);
  assert.equal(p(`/api/ping?n=${n}`, { host: 'evil.example' }).code, 'bad_host');
  assert.equal(checkRequest({ method: 'HEAD', url: `/api/ping?n=${n}`, headers: { host: '127.0.0.1:47615' } }, ctx).code, 'no_token');
});
test('POST /api/login-code from a local tool: master token header and no Origin; a browser Origin does not make it easier', () => {
  const post = (headers) => checkRequest({ method: 'POST', url: '/api/login-code', headers: { host: '127.0.0.1:47615', ...headers } }, ctx);
  assert.equal(post({ 'x-calligram-token': ctx.token }).ok, true);
  assert.equal(post({ 'x-calligram-token': ctx.session }).code, 'bad_origin');
  assert.equal(post({}).code, 'bad_origin');
  assert.equal(post({ 'x-calligram-token': 'b'.repeat(64) }).code, 'bad_origin');
  assert.equal(post({ origin: 'http://evil.example', 'x-calligram-token': ctx.token }).code, 'bad_origin');
  const other = checkRequest({ method: 'POST', url: '/api/projects', headers: { host: '127.0.0.1:47615', 'x-calligram-token': ctx.token } }, ctx);
  assert.equal(other.code, 'bad_origin');
});
test('the cookie is HttpOnly, SameSite=Strict and the CSP forbids inline script, remote loads and framing', () => {
  assert.equal(cookieHeader('t'), 'calligram_token=t; HttpOnly; SameSite=Strict; Path=/');
  assert.match(cookieHeader('t'), /; HttpOnly; SameSite=Strict; Path=\/$/);
  assert.match(CSP, /script-src 'self'(;|$)/); assert.doesNotMatch(CSP, /unsafe-inline|unsafe-eval|https?:/);
  assert.match(CSP, /frame-ancestors 'none'/);
  assert.equal(SECURITY_HEADERS['content-security-policy'], CSP);
  assert.equal(SECURITY_HEADERS['cache-control'], 'no-store');
  assert.equal(TOKEN_COOKIE, 'calligram_token'); assert.equal(TOKEN_HEADER, 'x-calligram-token');
});
