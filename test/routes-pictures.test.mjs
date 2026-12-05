import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, PNG_1PX } from './helpers/fakeproject.mjs';
import { MAX_UPLOAD_BYTES } from '../lib/images.mjs';
import { DEFAULT_STYLE } from '../lib/pictures.mjs';

async function up(t) {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a');
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  return { sb, s, paths };
}
const post = (s, qs, body, headers) => s.req({ method: 'POST', path: `/api/projects/a/pictures?${qs}`, body, headers });
const Q = 'range=day&anchor=2026-12-03&style=fill';
const subjectsEmpty = (paths) => { try { return readdirSync(paths.subjects).length === 0; } catch (e) { if (e.code === 'ENOENT') return true; throw e; } };

test('uploading a PNG creates a picture whose subject is served back byte for byte with nosniff', async (t) => {
  const { s } = await up(t);
  const r = await post(s, Q, PNG_1PX);
  assert.equal(r.status, 201);
  const rec = r.json();
  assert.equal(rec.style, 'fill');
  const g = await s.req({ path: `/api/projects/a/pictures/${rec.id}/subject` });
  assert.equal(g.status, 200);
  assert.deepEqual(g.body, PNG_1PX);
  assert.equal(g.headers['content-type'], 'image/png');
  assert.equal(g.headers['x-content-type-options'], 'nosniff');
  for (const leaf of ['subject', 'data']) assert.equal((await s.req({ path: `/api/projects/a/pictures/${rec.id}/${leaf}` })).headers['cache-control'], 'no-store', leaf);
  assert.deepEqual((await s.req({ path: `/api/projects/a/pictures/${rec.id}` })).json(), rec);
  assert.deepEqual((await s.req({ path: '/api/projects/a/pictures' })).json(), [{ ...rec, ongoing: false }]); // Q is a past day
});
test('without a style the picture gets DEFAULT_STYLE', async (t) => {
  const { s } = await up(t);
  const r = await post(s, 'range=all', PNG_1PX);
  assert.equal(r.status, 201); assert.equal(r.json().style, DEFAULT_STYLE);
});
test('the type comes from the content, not from the header or the name', async (t) => {
  const { s } = await up(t);
  const a = await post(s, Q, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { 'content-type': 'image/png' });
  assert.equal(a.status, 415); assert.equal(a.json().error, 'unsupported_type');
  assert.equal((await post(s, Q, PNG_1PX, { 'content-type': 'text/plain' })).status, 201);
});
test('too large, empty, bad range, bad anchor, bad style, unknown project are refused and leave no files', async (t) => {
  const { s, paths } = await up(t);
  const big = Buffer.concat([PNG_1PX, Buffer.alloc(MAX_UPLOAD_BYTES)]);
  try { assert.equal((await post(s, Q, big)).status, 413); } catch (e) { assert.match(e.code ?? '', /ECONNRESET|EPIPE/); }
  const code = async (qs, body = PNG_1PX) => { const r = await post(s, qs, body); return [r.status, r.json().error]; };
  assert.deepEqual(await code(Q, ''), [400, 'empty']);
  assert.deepEqual(await code('range=year&anchor=2026-12-03'), [400, 'bad_range']);
  assert.deepEqual(await code('range=day&anchor=2026-02-30'), [400, 'bad_range']);
  assert.deepEqual(await code('range=day&style=glow'), [400, 'bad_range']);
  assert.deepEqual(await code('range=day&anchor=2026-12-03&style=A'), [400, 'bad_style']);
  const u = await s.req({ method: 'POST', path: `/api/projects/nope/pictures?${Q}`, body: PNG_1PX });
  assert.deepEqual([u.status, u.json().error], [404, 'not_found']);
  assert.ok(subjectsEmpty(paths));
  assert.ok(!existsSync(paths.pictures) || readdirSync(paths.pictures).length === 0);
});
test('slug and id are validated: traversal gives 404, never a file', async (t) => {
  const { s } = await up(t);
  for (const p of ['/api/projects/..%2f..%2ftoken/pictures', '/api/projects/a/pictures/..%2f..%2ftoken', '/api/projects/a/pictures/p-1/subject']) {
    const r = await s.req({ path: p });
    assert.ok([400, 404].includes(r.status), p);
    assert.ok(!r.text.includes(s.token));
  }
});
test('a record whose subject.file was edited to point outside the project is never served', async (t) => {
  const { s, paths } = await up(t);
  const rec = (await post(s, Q, PNG_1PX)).json();
  writeFileSync(join(paths.pictures, `${rec.id}.json`), JSON.stringify({ ...rec, subject: { file: '../../token' } }));
  const g = await s.req({ path: `/api/projects/a/pictures/${rec.id}/subject` });
  assert.equal(g.status, 404); assert.ok(!g.text.includes(s.token));
  assert.ok(readFileSync(join(paths.dir, '..', '..', 'token'), 'utf8').includes(s.token));
});
test('a slug that looks like a prototype key is just an unknown project', async (t) => {
  const { s } = await up(t);
  const r = await s.req({ path: '/api/projects/__proto__/pictures' });
  assert.equal(r.status, 404); assert.equal(r.json().error, 'not_found');
});

test('the default test server never finds a real claude', async (t) => {
  const sb = makeSandbox(); const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  const r = (await s.req({ path: '/api/ai' })).json();
  assert.equal(r.available, false);
});
