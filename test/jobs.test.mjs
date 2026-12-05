import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobs } from '../lib/jobs.mjs';

const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
const tick = () => new Promise((r) => setImmediate(r));

test('jobs run one at a time in arrival order; submit reports started, queued, duplicate, full', async () => {
  const jobs = createJobs({ maxPending: 2 });
  const g = gate(); const order = []; let now = 0; let max = 0;
  const job = (n) => async () => { now++; max = Math.max(max, now); order.push(n); await g.p; now--; };
  assert.equal(jobs.submit('a', job('a')), 'started');
  assert.equal(jobs.submit('b', job('b')), 'queued');
  assert.equal(jobs.submit('b', job('b')), 'duplicate');
  assert.equal(jobs.submit('a', job('a')), 'duplicate');
  assert.equal(jobs.submit('c', job('c')), 'queued');
  assert.equal(jobs.canAccept(), false);
  assert.equal(jobs.submit('d', job('d')), 'full');
  assert.deepEqual([jobs.size(), jobs.busy(), jobs.has('c'), jobs.has('d')], [3, true, true, false]);
  g.open(); await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(order, ['a', 'b', 'c']); assert.equal(max, 1);
  assert.deepEqual([jobs.size(), jobs.busy(), jobs.canAccept()], [0, false, true]);
});
test('a job that throws does not stop the next one', async () => {
  const jobs = createJobs(); let ran = false;
  jobs.submit('a', async () => { throw new Error('x'); });
  jobs.submit('b', async () => { ran = true; });
  await tick(); await tick(); await tick();
  assert.equal(ran, true);
});
test('shutdown aborts the running signal, drops waiting jobs, resolves, and later submits are full', async () => {
  const jobs = createJobs(); let aborted = false; let ranB = false; let ended = false;
  jobs.submit('a', (signal) => new Promise((r) => signal.addEventListener('abort', () => { aborted = true; setTimeout(() => { ended = true; r(); }, 20); })));
  jobs.submit('b', async () => { ranB = true; });
  await tick();
  await jobs.shutdown();
  assert.deepEqual([aborted, ended, ranB, jobs.size()], [true, true, false, 0]);
  assert.equal(jobs.submit('c', async () => {}), 'full');
  assert.equal(jobs.canAccept(), false);
});
