import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { writeSummary } from '../lib/summary.mjs';
import {
  isDue, writeEndedMark, readEnded, pruneEnded, planSummaries,
  MIN_SESSION_CHARS, RESUMMARIZE_GROWTH_CHARS, QUIET_MS, ENDED_SETTLE_MS, ENDED_KEEP_MS,
} from '../lib/summary-plan.mjs';

const sb0 = (t) => { const sb = makeSandbox(); t.after(() => sb.cleanup()); return sb; };
const NONE = { uuids: new Set(), msgs: new Set() };
const base = { hasSummary: false, totalChars: 5000, pendingChars: 5000, lastMs: 0, endedMs: null, nowMs: QUIET_MS };

test('constants', () => { assert.deepEqual([MIN_SESSION_CHARS, RESUMMARIZE_GROWTH_CHARS, QUIET_MS, ENDED_SETTLE_MS, ENDED_KEEP_MS], [1500, 3000, 900000, 30000, 259200000]); });
test('isDue: short sessions never, a first summary needs 1500 pending characters, a resummary needs 3000 more', () => {
  assert.equal(isDue({ ...base, totalChars: 1499, pendingChars: 1499 }), false);
  assert.equal(isDue({ ...base, totalChars: 1500, pendingChars: 1499 }), false);
  assert.equal(isDue({ ...base, totalChars: 1500, pendingChars: 1500 }), true);
  assert.equal(isDue({ ...base, hasSummary: true, pendingChars: 2999 }), false);
  assert.equal(isDue({ ...base, hasSummary: true, pendingChars: 3000 }), true);
});
test('isDue: quiet for 15 minutes, or ended at least 30 seconds ago and not before the last reply; a marker older than the last reply does not count', () => {
  assert.equal(isDue({ ...base, nowMs: 899999 }), false);
  assert.equal(isDue({ ...base, nowMs: 900000 }), true);
  const e = { ...base, lastMs: 1000, nowMs: 31000 };
  assert.equal(isDue({ ...e, endedMs: 1000, nowMs: 30999 }), false);
  assert.equal(isDue({ ...e, endedMs: 1000 }), true);
  assert.equal(isDue({ ...e, endedMs: 999 }), false);
  assert.equal(isDue({ ...e, endedMs: null }), false);
});
test('ended marks: write, read, refuse bad ids, prune the old and the corrupt only', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  const now = new Date('2026-12-20T12:00:00Z');
  assert.equal(writeEndedMark(p, 'S1', now), true);
  assert.equal(readEnded(p, 'S1'), now.getTime());
  assert.equal(readEnded(p, 'missing'), null);
  assert.equal(readEnded(p, '../x'), null);
  assert.equal(writeEndedMark(p, '../x', now), false);
  assert.equal(writeEndedMark(p, '', now), false);
  writeEndedMark(p, 'old', new Date(now.getTime() - ENDED_KEEP_MS - 1));
  writeEndedMark(p, 'edge', new Date(now.getTime() - ENDED_KEEP_MS));
  writeFileSync(join(p.ended, 'bad.json'), '{nope');
  assert.equal(pruneEnded(p, now.getTime()), 2);
  assert.equal(readEnded(p, 'old'), null);
  assert.equal(readEnded(p, 'edge'), now.getTime() - ENDED_KEEP_MS);
  assert.equal(readEnded(p, 'S1'), now.getTime());
  assert.equal(existsSync(join(p.ended, 'bad.json')), false);
  assert.equal(pruneEnded(p, now.getTime()), 0);
});

const NOW = new Date('2026-12-20T12:00:00Z');
const plan = (p, o = {}) => planSummaries({ paths: p, settings: { mode: 'ai', excluded: new Set() }, removed: NONE, now: NOW, tz: 'UTC', ...o });
const bulk = (sb, session, ts, uuid = session) => writeReplies(sb, 'a', ts.slice(0, 10), [{ text: 'x'.repeat(2000), session, ts, uuid }]);

test('planSummaries: only the four newest sessions are candidates, so a freshly enabled project with ten long quiet sessions plans at most four', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  const items = Array.from({ length: 10 }, (_, i) => ({ text: 'x'.repeat(2000), session: `s${i}`, ts: `2026-12-19T0${i}:00:00.000Z`, uuid: `u${i}` }));
  items[9].ts = '2026-12-19T10:00:00.000Z';
  writeReplies(sb, 'a', '2026-12-19', items);
  const r = plan(p);
  assert.deepEqual(r.due.map((d) => d.session), ['s9', 's8', 's7', 's6']);
  assert.deepEqual([...r.keep], ['s9', 's8', 's7', 's6']);
  assert.deepEqual(r.due[0], { session: 's9', previous: null, afterUuid: null });
});
test('planSummaries: excluded sessions and removed text never plan; mode closing and off plan nothing but still return keep; a session already summarised and not grown plans nothing', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-19', [
    { text: 'x'.repeat(2000), session: 'ok', ts: '2026-12-19T01:00:00.000Z', uuid: 'ok1' },
    { text: 'x'.repeat(2000), session: 'ex', ts: '2026-12-19T02:00:00.000Z', uuid: 'ex1' },
    { text: 'x'.repeat(2000), session: 'rm', ts: '2026-12-19T03:00:00.000Z', uuid: 'rm1' },
    { text: 'x'.repeat(2000), session: 'done', ts: '2026-12-19T04:00:00.000Z', uuid: 'd1' },
    { text: 'x'.repeat(1000), session: 'done', ts: '2026-12-19T05:00:00.000Z', uuid: 'd2' },
  ]);
  const prev = { v: 1, session: 'done', from: '2026-12-19T04:00:00.000Z', to: '2026-12-19T04:00:00.000Z', upto: 'd1', title: 't', done: [], decisions: [], open: [], refs: [] };
  writeSummary(p, prev);
  const r = plan(p, { settings: { mode: 'ai', excluded: new Set(['ex']) }, removed: { uuids: new Set(['rm1']), msgs: new Set() } });
  assert.deepEqual(r.due.map((d) => d.session), ['ok']);
  assert.deepEqual([...r.keep].sort(), ['done', 'ok']);
  for (const mode of ['closing', 'off']) {
    const q = plan(p, { settings: { mode, excluded: new Set() } });
    assert.deepEqual(q.due, []);
    assert.deepEqual([...q.keep].sort(), ['done', 'ex', 'ok', 'rm']);
  }
  writeReplies(sb, 'a', '2026-12-18', [{ text: 'x'.repeat(3000), session: 'done', ts: '2026-12-18T01:00:00.000Z', uuid: 'd0' }]);
  const g = plan(p);
  assert.deepEqual(g.due.find((d) => d.session === 'done'), undefined); // upto d1: pending is d2 only (1000)
});
test('planSummaries: a session whose id writeSummary would refuse is never due, so it cannot cost a call every tick', (t) => {
  const sb = sb0(t); const p = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-19', [
    { text: 'x'.repeat(2000), session: 'bad id/..', ts: '2026-12-19T01:00:00.000Z', uuid: 'b1' },
    { text: 'x'.repeat(2000), session: 'good', ts: '2026-12-19T02:00:00.000Z', uuid: 'g1' },
  ]);
  assert.deepEqual(plan(p).due.map((d) => d.session), ['good']);
});
