import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { loadRemoved, isRemoved } from '../lib/removed.mjs';

const mk = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.dir); return p; };
const item = (uuid, msg = null) => ({ uuid, msg, removedAt: '2026-12-03T07:00:00.000Z' });

test('a missing file means nothing is removed', (t) => {
  const r = loadRemoved(mk(t));
  assert.equal(r.ok, true); assert.equal(r.uuids.size, 0); assert.equal(r.msgs.size, 0);
});
test('reads uuids and msgs, ignores extra fields, and matches by uuid or by msg', (t) => {
  const p = mk(t);
  writeFileSync(p.removed, JSON.stringify({ v: 1, note: 'x', items: [{ ...item('u1', 'msg_A'), extra: 1 }, item('u2')] }));
  const r = loadRemoved(p);
  assert.deepEqual([r.ok, [...r.uuids], [...r.msgs]], [true, ['u1', 'u2'], ['msg_A']]);
  assert.equal(isRemoved(r, { uuid: 'u2', msg: 'msg_Z' }), true);
  assert.equal(isRemoved(r, { uuid: 'u9', msg: 'msg_A' }), true);   // a late block of a deleted reply
  assert.equal(isRemoved(r, { uuid: 'u9', msg: null }), false);
  assert.equal(isRemoved(r, { uuid: 'u9', msg: 'msg_B' }), false);
});
test('fails closed on anything unreadable', (t) => {
  const p = mk(t);
  for (const body of ['{nope', '[]', '{"v":2,"items":[]}', '{"v":1,"items":"x"}', '{"v":1}', JSON.stringify({ v: 1, items: [{ msg: 'm' }] }), JSON.stringify({ v: 1, items: [{ uuid: '' }] })]) {
    writeFileSync(p.removed, body);
    assert.deepEqual(loadRemoved(p), { ok: false, reason: 'unreadable' }, body);
  }
});
