import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { logEvent } from '../lib/log.mjs';

test('writes one JSON line to logs/collector-<UTC date>.log', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'sweep_done', { written: 3, ok: true, slug: 'a-0123456789' }, new Date('2026-12-03T23:59:59.000Z'));
  assert.deepEqual(readdirSync(path.join(sb.home, 'logs')), ['collector-2026-12-03.log']);
  const line = JSON.parse(readFileSync(path.join(sb.home, 'logs', 'collector-2026-12-03.log'), 'utf8').trim());
  assert.deepEqual(line, { ts: '2026-12-03T23:59:59.000Z', event: 'sweep_done', written: 3, ok: true, slug: 'a-0123456789' });
});
test('drops long strings, multi-line strings and objects so reply text cannot leak', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'x', { a: 'y'.repeat(81), b: 'two\nlines', c: { text: 'hi' }, d: [1], n: NaN, keep: 'ok' });
  const line = JSON.parse(readFileSync(path.join(sb.home, 'logs', readdirSync(path.join(sb.home, 'logs'))[0]), 'utf8').trim());
  assert.deepEqual(Object.keys(line).sort(), ['event', 'keep', 'ts']);
});
test('never throws, even when the log directory cannot be created', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const blocker = path.join(sb.root, 'file'); writeFileSync(blocker, 'x');
  assert.doesNotThrow(() => logEvent(blocker, 'x', {}));
});
test('log files are owner-only on POSIX', { skip: process.platform === 'win32' }, (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'x');
  const dir = path.join(sb.home, 'logs');
  assert.equal(statSync(dir).mode & 0o077, 0);
  assert.equal(statSync(path.join(dir, readdirSync(dir)[0])).mode & 0o077, 0);
});
test('a caller field named ts or event cannot replace the real ones', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  logEvent(sb.home, 'real', { ts: 'fake', event: 'fake' }, new Date('2026-12-03T01:00:00.000Z'));
  const line = JSON.parse(readFileSync(path.join(sb.home, 'logs', 'collector-2026-12-03.log'), 'utf8').trim());
  assert.deepEqual(line, { ts: '2026-12-03T01:00:00.000Z', event: 'real' });
});
