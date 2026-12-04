import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { createServer, listenLocal } from '../lib/server.mjs';
import { CSP } from '../lib/guard.mjs';

async function up(t) {
  const sb = makeSandbox();
  const webDir = join(sb.root, 'web');
  mkdirSync(join(webDir, 'js'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>index</title>');
  writeFileSync(join(webDir, 'picture.html'), '<!doctype html><title>picture</title>');
  writeFileSync(join(webDir, 'js', 'a.js'), '// A_JS');
  writeFileSync(join(webDir, 'app.css'), 'body{}');
  writeFileSync(join(sb.root, 'secret.txt'), 'SECRET');
  const s = await startTestServer(sb, { webDir });
  t.after(async () => { await s.close(); sb.cleanup(); });
  return s;
}

test('without a token every path is refused, even static files', async (t) => {
  const s = await up(t);
  for (const p of ['/', '/picture', '/api/ping', '/app/js/a.js']) assert.equal((await s.req({ path: p, auth: false })).status, 401, p);
});
test('a wrong Host is refused even with the right token; localhost:<port> is accepted', async (t) => {
  const s = await up(t);
  assert.equal((await s.req({ path: '/api/ping', headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await s.req({ path: '/api/ping', headers: { host: `localhost:${s.port}` } })).status, 200);
});
test('POST from another origin or without one is refused; OPTIONS is 405 and nothing carries CORS headers', async (t) => {
  const s = await up(t);
  for (const origin of [undefined, 'http://evil.example']) assert.equal((await s.req({ method: 'POST', path: '/api/ping', headers: { origin } })).status, 403);
  const o = await s.req({ method: 'OPTIONS', path: '/api/ping' });
  assert.equal(o.status, 405);
  const ok = await s.req({ path: '/api/ping' });
  for (const r of [o, ok]) assert.ok(!Object.keys(r.headers).some((h) => h.startsWith('access-control-')));
});
test('?k= trades a valid token for an HttpOnly cookie and redirects without the token', async (t) => {
  const s = await up(t);
  const r = await s.req({ path: `/picture?p=a&i=b&k=${s.token}`, auth: false });
  assert.equal(r.status, 302); assert.equal(r.headers.location, '/picture?p=a&i=b');
  assert.match(r.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  const cookie = r.headers['set-cookie'][0].split(';')[0];
  assert.equal((await s.req({ path: '/api/ping', auth: false, headers: { cookie } })).status, 200);
  const bad = await s.req({ path: `/?k=${'0'.repeat(64)}`, auth: false });
  assert.equal(bad.status, 401); assert.equal(bad.headers['set-cookie'], undefined);
  const only = await s.req({ path: `/?k=${s.token}`, auth: false });
  assert.equal(only.headers.location, '/');
  const stale = await s.req({ path: `/?k=${s.token}`, auth: false, headers: { cookie: 'calligram_token=stale' } });
  assert.equal(stale.status, 302);
});
test('malformed targets are 400 and never accepted as a k login', async (t) => {
  const s = await up(t);
  for (const p of [`/\\evil.example/?k=${s.token}`, `//evil.example/?k=${s.token}`]) {
    const r = await s.req({ path: p, auth: false });
    assert.ok(r.status === 400 || r.status === 401, p);
    assert.equal(r.headers['set-cookie'], undefined, p);
    assert.equal(r.headers.location, undefined, p);
  }
  for (const p of [`/\\localhost/?k=${s.token}`, '/\\LOCALHOST:80/app/js/a.js', '/\\@localhost/picture']) {
    const r = await s.req({ path: p, auth: !p.includes('k=') });
    assert.equal(r.status, 400, p);
    assert.equal(r.headers['set-cookie'], undefined, p);
  }
  assert.equal((await s.req({ path: `/\\localhost/?k=${s.token}`, auth: false })).status, 400);
  for (const p of ['/\\evil.example/', '//x']) assert.equal((await s.req({ path: p })).status, 400, p);
  assert.equal((await s.req({ path: `/\\evil.example/?k=${s.token}`, auth: false })).status, 400);
});
test('pages carry the security headers; the token never appears in a body', async (t) => {
  const s = await up(t);
  const r = await s.req({ path: '/' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-security-policy'], CSP);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal(r.headers['x-frame-options'], 'DENY');
  for (const p of ['/', '/picture', '/api/ping', '/api/nope', '/app/app.css', '/nope']) {
    const x = await s.req({ path: p });
    assert.ok(!x.text.includes(s.token), p);
    assert.equal(x.headers['x-frame-options'], 'DENY', p);
  }
  assert.equal((await s.req({ path: '/api/ping' })).headers['cache-control'], 'no-store');
});
test('static serving: content types, and no way out of webDir', async (t) => {
  const s = await up(t);
  assert.equal((await s.req({ path: '/app/js/a.js' })).headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal((await s.req({ path: '/app/app.css' })).headers['content-type'], 'text/css; charset=utf-8');
  assert.equal((await s.req({ path: '/picture' })).headers['content-type'], 'text/html; charset=utf-8');
  for (const p of ['/app/../secret.txt', '/app/%2e%2e/secret.txt', '/app/js/..%2f..%2fsecret.txt', '/app//etc/passwd', '/app/js/a.js%00.css', '/app/js/', '/app/js/a.txt', '/app/js\\..\\..\\secret.txt', '/app/index.html', '/app/js/%2e%2e%2fa.js', '/app/CON.js', '/app/NUL.css', '/app/js/COM1.js', '/app/lpt2.js']) {
    const r = await s.req({ path: p }); assert.ok(r.status === 404 || r.status === 400, p); assert.doesNotMatch(r.text, /A_JS|SECRET/, p);
  }
});
test('it listens on loopback only; a busy port moves to the next one; port 0 works', async (t) => {
  const s = await up(t); assert.equal(s.server.address().address, '127.0.0.1');
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const P = blocker.address().port;
  const sb = makeSandbox();
  const second = createServer({ home: sb.home, token: 'a'.repeat(64), version: '1' });
  t.after(async () => { blocker.close(); second.listening && await new Promise((r) => second.close(r)); sb.cleanup(); });
  const got = await listenLocal(second, P);
  assert.ok(got > P && got <= P + 19, String(got));
  assert.equal(second.address().port, got);
  const third = createServer({ home: sb.home, token: 'a'.repeat(64), version: '1' });
  await assert.rejects(listenLocal(third, got, 1), { code: 'EADDRINUSE' });
});
test('ping reports the version and pid; an unknown /api path is a JSON 404 without paths', async (t) => {
  const s = await up(t);
  assert.deepEqual((await s.req({ path: '/api/ping' })).json(), { ok: true, version: '9.9.9', pid: process.pid });
  const r = await s.req({ path: '/api/nope/deeper' });
  assert.equal(r.status, 404); assert.deepEqual(r.json(), { error: 'not_found' });
  assert.equal((await s.req({ method: 'POST', path: '/api/nope' })).status, 404);
});
test('guard rejections of /api paths are not cacheable', async (t) => {
  const s = await up(t);
  for (const r of [await s.req({ path: '/api/ping', auth: false }), await s.req({ path: '/api/ping', headers: { host: 'evil.example' } }), await s.req({ method: 'OPTIONS', path: '/api/ping' })])
    assert.equal(r.headers['cache-control'], 'no-store');
});
