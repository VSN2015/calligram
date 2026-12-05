import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { writeProject, writeReplies } from './helpers/fakeproject.mjs';
import { writeSummary, deleteSummary } from '../lib/summary.mjs';
import { nextSteps, MAX_STEPS } from '../lib/suggest.mjs';

const NOW = { now: new Date('2026-12-20T12:00:00Z'), tz: 'UTC' };
const LONG = 'x'.repeat(1600);
const SUM = (session, open) => ({ v: 1, session, from: '2026-12-19T00:00:00.000Z', to: '2026-12-19T09:00:00.000Z', upto: 'u1', title: 't', done: [], decisions: [], open, refs: [] });
const rep = (session, h, text) => ({ session, text, ts: `2026-12-19T${h}:00:00.000Z` });
function setup(t, fields = { memory: 'ai' }) {
  const sb = makeSandbox(); t.after(() => sb.cleanup());
  return { sb, paths: writeProject(sb.home, 'a', fields) };
}

test('constant', () => assert.equal(MAX_STEPS, 3));
test('returns the first three open items of the newest session that is long enough to be summarised', (t) => {
  const { sb, paths } = setup(t);
  writeReplies(sb, 'a', '2026-12-19', [rep('s1', '05', LONG), rep('s2', '08', LONG)]);
  writeSummary(paths, SUM('s2', ['a', 'b', 'c', 'd']));
  assert.deepEqual(nextSteps(paths, NOW), ['a', 'b', 'c']);
});
test('a newest session that is too short is skipped and the next long one is used', (t) => {
  const { sb, paths } = setup(t);
  writeReplies(sb, 'a', '2026-12-19', [rep('s1', '05', LONG), rep('s2', '08', 'short')]);
  writeSummary(paths, SUM('s1', ['one']));
  writeSummary(paths, SUM('s2', ['two']));
  assert.deepEqual(nextSteps(paths, NOW), ['one']);
});
test('the newest long session without a summary gives nothing even when an older session has open items', (t) => {
  const { sb, paths } = setup(t);
  writeReplies(sb, 'a', '2026-12-19', [rep('s1', '05', LONG), rep('s2', '08', LONG)]);
  writeSummary(paths, SUM('s1', ['old']));
  assert.deepEqual(nextSteps(paths, NOW), []);
});
test('a summary with no open items gives nothing and does not fall back to an older session', (t) => {
  const { sb, paths } = setup(t);
  writeReplies(sb, 'a', '2026-12-19', [rep('s1', '05', LONG), rep('s2', '08', LONG)]);
  writeSummary(paths, SUM('s1', ['old']));
  writeSummary(paths, SUM('s2', []));
  assert.deepEqual(nextSteps(paths, NOW), []);
});
test('an excluded session and a session whose text was deleted (summary gone) give nothing; modes closing and off give nothing; an unreadable removed.json gives nothing', (t) => {
  const { sb, paths } = setup(t, { memory: 'ai', memoryExcluded: ['s2'] });
  writeReplies(sb, 'a', '2026-12-19', [rep('s1', '05', LONG), rep('s2', '08', LONG)]);
  writeSummary(paths, SUM('s1', ['old']));
  writeSummary(paths, SUM('s2', ['new']));
  assert.deepEqual(nextSteps(paths, NOW), ['old']); // s2 excluded: s1 is then the newest included session
  deleteSummary(paths, 's1');
  assert.deepEqual(nextSteps(paths, NOW), []);
  writeSummary(paths, SUM('s1', ['old']));
  for (const memory of ['closing', 'off']) {
    writeFileSync(paths.projectJson, JSON.stringify({ v: 1, slug: 'a', path: '/x', name: 'a', folders: [], memory }));
    assert.deepEqual(nextSteps(paths, NOW), []);
  }
  writeFileSync(paths.projectJson, JSON.stringify({ v: 1, slug: 'a', path: '/x', name: 'a', folders: [], memory: 'ai', memoryExcluded: ['s2'] }));
  assert.deepEqual(nextSteps(paths, NOW), ['old']);
  writeFileSync(paths.removed, '{corrupt');
  assert.deepEqual(nextSteps(paths, NOW), []);
});
