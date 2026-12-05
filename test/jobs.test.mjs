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
test('a background job waits behind every normal job, and normal jobs keep their own order', async () => {
  const jobs = createJobs(); const g = gate(); const order = [];
  const job = (n) => async () => { order.push(n); await g.p; };
  assert.equal(jobs.submit('run', job('run')), 'started');
  assert.equal(jobs.submit('bg1', job('bg1'), { background: true }), 'queued');
  assert.equal(jobs.submit('bg2', job('bg2'), { background: true }), 'queued');
  assert.equal(jobs.submit('n1', job('n1')), 'queued');
  assert.equal(jobs.submit('n2', job('n2')), 'queued');
  g.open(); for (let i = 0; i < 10; i++) await tick();
  assert.deepEqual(order, ['run', 'n1', 'n2', 'bg1', 'bg2']);
});
test('background jobs never make a normal submit full: with the maximum of background jobs waiting a normal job is still queued', () => {
  const jobs = createJobs({ maxPending: 1, maxBackground: 2 }); const g = gate(); const job = () => () => g.p;
  jobs.submit('run', job());
  jobs.submit('bg1', job(), { background: true });
  jobs.submit('bg2', job(), { background: true });
  assert.equal(jobs.canAccept(), true);
  assert.equal(jobs.submit('n1', job()), 'queued');
  assert.equal(jobs.canAccept(), false);
  assert.equal(jobs.submit('n2', job()), 'full');
  assert.equal(jobs.size(), 4);
  g.open();
});
test('the background lane has its own limit, and a running job is never interrupted by a newer normal job', async () => {
  const jobs = createJobs({ maxBackground: 1 }); const g = gate(); let aborted = false;
  assert.equal(jobs.submit('bg0', (s) => { s.addEventListener('abort', () => { aborted = true; }); return g.p; }, { background: true }), 'started');
  assert.equal(jobs.canAccept(true), true);
  assert.equal(jobs.submit('bg1', () => g.p, { background: true }), 'queued');
  assert.equal(jobs.canAccept(true), false);
  assert.equal(jobs.submit('bg2', () => g.p, { background: true }), 'full');
  assert.equal(jobs.submit('bg1', () => g.p, { background: true }), 'duplicate');
  assert.equal(jobs.submit('n1', () => g.p), 'queued');
  await tick();
  assert.equal(aborted, false);
  g.open();
});
test('shutdown aborts the running job whichever lane it came from and drops both lanes', async () => {
  const jobs = createJobs(); let aborted = false; const ran = [];
  jobs.submit('bg0', (s) => new Promise((r) => s.addEventListener('abort', () => { aborted = true; r(); })), { background: true });
  jobs.submit('bg1', async () => { ran.push('bg1'); }, { background: true });
  jobs.submit('n1', async () => { ran.push('n1'); });
  await tick();
  await jobs.shutdown();
  assert.deepEqual([aborted, ran, jobs.size(), jobs.canAccept(true)], [true, [], 0, false]);
  assert.equal(jobs.submit('x', async () => {}, { background: true }), 'full');
});

test('lanes counts a running background job and waiting jobs by lane', async () => {
  const jobs = createJobs(); const g = gate();
  assert.deepEqual(jobs.lanes(), { normal: 0, background: 0 });
  jobs.submit('bg0', () => g.p, { background: true });
  jobs.submit('bg1', async () => {}, { background: true });
  jobs.submit('n1', async () => {});
  jobs.submit('n2', async () => {});
  assert.deepEqual(jobs.lanes(), { normal: 2, background: 2 });
  g.open(); await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(jobs.lanes(), { normal: 0, background: 0 });
  const h = gate();
  jobs.submit('n3', () => h.p);
  jobs.submit('bg2', async () => {}, { background: true });
  assert.deepEqual(jobs.lanes(), { normal: 1, background: 1 });
  h.open(); await jobs.shutdown();
});
