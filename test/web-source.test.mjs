import test from 'node:test';
import assert from 'node:assert/strict';
import { readEmbedded, liveSource, embeddedSource } from '../web/js/source.js';

const good = { v: 1, exportedAt: '2026-12-06T10:00:00.000Z', version: '1.2.3', record: { id: 'p' }, data: { blocks: [] }, imageUrl: 'data:image/png;base64,AA==' };
const docWith = (text) => ({ getElementById: (id) => (id === 'calligram-data' && text !== null ? { textContent: text } : null) });

test('readEmbedded returns null for a missing block, bad JSON, a wrong version and a missing field, and the parsed object otherwise', () => {
  assert.equal(readEmbedded(docWith(null)), null);
  assert.equal(readEmbedded(docWith('{nope')), null);
  assert.equal(readEmbedded(docWith('null')), null);
  assert.equal(readEmbedded(docWith(JSON.stringify({ ...good, v: 2 }))), null);
  for (const k of ['record', 'data', 'imageUrl']) {
    const { [k]: _, ...rest } = good;
    assert.equal(readEmbedded(docWith(JSON.stringify(rest))), null, k);
  }
  assert.deepEqual(readEmbedded(docWith(JSON.stringify(good))), good);
});

test('liveSource asks the two routes and exposes the subject URL; embeddedSource answers from memory and says it is not live', async () => {
  const seen = [];
  const live = liveSource('/api/x', { getJson: async (p) => { seen.push(p); return { p }; } });
  assert.equal(live.live, true);
  assert.deepEqual(await live.record(), { p: '/api/x' });
  assert.deepEqual(await live.data(), { p: '/api/x/data' });
  assert.equal(live.imageUrl, '/api/x/subject');
  assert.deepEqual(seen, ['/api/x', '/api/x/data']);
  const emb = embeddedSource(good);
  assert.equal(emb.live, false);
  assert.equal(await emb.record(), good.record);
  assert.equal(await emb.data(), good.data);
  assert.equal(emb.imageUrl, good.imageUrl);
  assert.equal(emb.exportedAt, good.exportedAt);
  assert.equal(emb.version, '1.2.3');
});
