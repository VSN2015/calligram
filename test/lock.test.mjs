import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { withLock } from '../lib/lock.mjs';

const lockPath = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return path.join(sb.root, 'sweep.lock'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('runs fn under the lock and releases it, also when fn throws', async (t) => {
  const l = lockPath(t);
  assert.deepEqual(await withLock(l, () => { assert.ok(existsSync(l)); return 7; }), { acquired: true, value: 7 });
  assert.equal(existsSync(l), false);
  await assert.rejects(withLock(l, () => { throw new Error('boom'); }), /boom/);
  assert.equal(existsSync(l), false);
});
test('a second caller waits for the first and never overlaps it', async (t) => {
  const l = lockPath(t); const order = [];
  const a = withLock(l, async () => { order.push('a1'); await sleep(150); order.push('a2'); });
  await sleep(20);
  const b = withLock(l, () => { order.push('b'); }, { pollMs: 10 });
  await Promise.all([a, b]);
  assert.deepEqual(order, ['a1', 'a2', 'b']);
});
test('gives up after timeoutMs without running fn', async (t) => {
  const l = lockPath(t); mkdirSync(l);
  let ran = false;
  assert.deepEqual(await withLock(l, () => { ran = true; }, { timeoutMs: 100, pollMs: 10 }), { acquired: false });
  assert.equal(ran, false);
});
test('recovers a stale lock left by a crashed sweep', async (t) => {
  const l = lockPath(t); mkdirSync(l);
  const old = new Date(Date.now() - 3600_000); utimesSync(l, old, old);
  assert.deepEqual(await withLock(l, () => 'ok', { staleMs: 60_000 }), { acquired: true, value: 'ok' });
});
