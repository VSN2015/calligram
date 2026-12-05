import test from 'node:test';
import assert from 'node:assert/strict';
import { thumbSize, createSerialQueue } from '../web/js/thumb.js';

test('thumbSize is 160 wide with the height clamped to 60..240 and falls back to 1.6 for a bad aspect', () => {
  assert.deepEqual(thumbSize(1), { w: 160, h: 160 });
  assert.deepEqual(thumbSize(100), { w: 160, h: 60 });
  assert.deepEqual(thumbSize(0.1), { w: 160, h: 240 });
  for (const a of [NaN, 0, -1, Infinity, undefined]) assert.deepEqual(thumbSize(a), { w: 160, h: 100 }, String(a));
});

test('createSerialQueue never runs two tasks at once, keeps arrival order, and survives a task that throws', async () => {
  const q = createSerialQueue(), log = [];
  let running = 0, max = 0;
  const task = (name, ms, fail) => () => new Promise((res, rej) => {
    running++; max = Math.max(max, running); log.push(name);
    setTimeout(() => { running--; fail ? rej(new Error(name)) : res(name); }, ms);
  });
  const results = await Promise.allSettled([q.add(task('a', 20)), q.add(task('b', 5, true)), q.add(task('c', 1))]);
  assert.equal(max, 1);
  assert.deepEqual(log, ['a', 'b', 'c']);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.equal(results[2].value, 'c');
});
