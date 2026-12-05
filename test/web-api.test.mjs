import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, getJson, getBlob, postImage, MAX_UPLOAD_BYTES } from '../web/js/api.js';
import { MAX_UPLOAD_BYTES as SERVER_MAX } from '../lib/images.mjs';

const stub = async (impl, fn) => {
  const real = globalThis.fetch;
  globalThis.fetch = impl;
  try { return await fn(); } finally { globalThis.fetch = real; }
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('the client-side upload limit equals the server limit', () => assert.equal(MAX_UPLOAD_BYTES, SERVER_MAX));

test('postImage sends a POST with the Blob as body and no Content-Type', async () => {
  let seen;
  const blob = new Blob(['x']);
  const out = await stub(async (path, init) => { seen = { path, init }; return json(201, { id: 'p' }); }, () => postImage('/api/x', blob));
  assert.deepEqual(out, { id: 'p' });
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.body, blob);
  assert.equal(seen.init.headers, undefined);
});

test('a rejected fetch is ApiError status 0 code network; a 413 JSON body gives its code', async () => {
  await stub(async () => { throw new TypeError('x'); }, async () => {
    await assert.rejects(getJson('/a'), (e) => e instanceof ApiError && e.status === 0 && e.code === 'network');
  });
  await stub(async () => json(413, { error: 'too_large' }), async () => {
    await assert.rejects(postImage('/a', new Blob([])), (e) => e.status === 413 && e.code === 'too_large');
  });
});

test('getBlob returns the body as a Blob, and a failure gives the ApiError code from the JSON body', async () => {
  const blob = await stub(async () => new Response('<html>', { status: 200 }), () => getBlob('/a'));
  assert.equal(await blob.text(), '<html>');
  await stub(async () => json(413, { error: 'too_big_to_export' }), async () => {
    await assert.rejects(getBlob('/a'), (e) => e instanceof ApiError && e.status === 413 && e.code === 'too_big_to_export');
  });
});
