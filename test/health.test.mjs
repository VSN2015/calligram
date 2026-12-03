import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir, readJsonFile } from '../lib/fsutil.mjs';
import { THRESHOLDS, HEALTH_WARNING, evaluateHealth, readHealth, updateHealth, healthWarningDue, markHealthWarned } from '../lib/health.mjs';

const now = (m = 0) => new Date(Date.parse('2026-12-03T07:00:00.000Z') + m * 60000);
const obs = (o = {}) => ({ lines: 0, recognised: 0, unknownAssistant: 0, replies: 0, ...o });
const run = (steps) => steps.reduce((s, o, i) => evaluateHealth(s, obs(o), now(i)), null);

test('a brand-new short session or a quiet start is not a problem', () => {
  assert.equal(run([{ lines: 30 }, { lines: 40 }]).status, 'ok');            // below 200 lines
  assert.equal(run([{ lines: 500 }]).status, 'ok');                           // one sweep is never enough
});
test('a short tool-only session never degrades, however many sweeps see it', () => {
  const s = run([{ lines: 60, recognised: 30 }, { lines: 60, recognised: 30 }, { lines: 60, recognised: 30 }]);
  assert.equal(s.status, 'ok');                                               // 90 < 100 recognised records
});
test('no assistant record in 200+ lines over two sweeps degrades with no_assistant', () => {
  const s = run([{ lines: 120 }, { lines: 120 }]);
  assert.deepEqual([s.status, s.reason, s.since], ['degraded', 'no_assistant', now(1).toISOString()]);
});
test('mostly unknown assistant shapes degrade with unknown_shape; a minority does not', () => {
  assert.equal(run([{ lines: 80, recognised: 2, unknownAssistant: 15 }, { lines: 80, unknownAssistant: 10 }]).reason, 'unknown_shape');
  assert.equal(run([{ lines: 80, recognised: 40, unknownAssistant: 15 }, { lines: 80, recognised: 40, unknownAssistant: 10 }]).status, 'ok');
});
test('understood assistant records that never carry text degrade with no_text', () => {
  assert.equal(run([{ lines: 90, recognised: 60 }, { lines: 90, recognised: 50 }]).reason, 'no_text');
});
test('a reply clears the state and the evidence, and a quiet sweep keeps a degraded state', () => {
  const bad = run([{ lines: 120 }, { lines: 120 }]);
  assert.equal(evaluateHealth(bad, obs({ lines: 1, recognised: 1 }), now(5)).status, 'degraded');
  const good = evaluateHealth(bad, obs({ lines: 4, recognised: 3, replies: 1 }), now(9));
  assert.deepEqual(good, { v: 1, status: 'ok', reason: null, since: null, checkedAt: now(9).toISOString(), lastGoodAt: now(9).toISOString(),
    evidence: { sweeps: 0, lines: 0, recognised: 0, unknownAssistant: 0, replies: 0 } });
});
test('THRESHOLDS are the documented values', () => {
  assert.deepEqual(THRESHOLDS, { minSweeps: 2, noAssistantLines: 200, unknownAssistant: 20, noTextRecords: 100 });
});
test('updateHealth writes health.json only when there was new data, and it holds counts only', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.dir);
  assert.equal(updateHealth(p, obs(), now()), null);
  assert.equal(readHealth(p), null);
  updateHealth(p, obs({ lines: 120 }), now(1)); updateHealth(p, obs({ lines: 120 }), now(2));
  const s = readJsonFile(p.health).value;
  assert.equal(s.status, 'degraded');
  assert.deepEqual(Object.keys(s).sort(), ['checkedAt', 'evidence', 'lastGoodAt', 'reason', 'since', 'status', 'v']);
  writeFileSync(p.health, '{corrupt'); assert.equal(readHealth(p), null);
});
test('the warning is due once per local day while degraded, and never when healthy', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.state);
  assert.equal(healthWarningDue(p, '2026-12-03'), false);                    // no health file
  writeFileSync(p.health, JSON.stringify({ v: 1, status: 'degraded', reason: 'no_text', since: now().toISOString(), checkedAt: now().toISOString(), lastGoodAt: null, evidence: {} }));
  assert.equal(healthWarningDue(p, '2026-12-03'), true);
  assert.equal(markHealthWarned(p, '2026-12-03', now()), true);
  assert.equal(healthWarningDue(p, '2026-12-03'), false);
  assert.equal(healthWarningDue(p, '2026-12-04'), true);
  writeFileSync(p.health, JSON.stringify({ v: 1, status: 'ok' }));
  assert.equal(healthWarningDue(p, '2026-12-04'), false);
  assert.match(HEALTH_WARNING, /not saving/); assert.match(HEALTH_WARNING, /30 days/);
  assert.equal(markHealthWarned({ ...p, healthWarned: '/nonexistent-dir/x/w.json' }, '2026-12-03', now()), false);
});
