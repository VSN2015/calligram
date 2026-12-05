import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths, globalCallsPath } from '../lib/paths.mjs';
import { createBudget, MAX_CALLS_PER_PROJECT_PER_DAY, MAX_CALLS_PER_DAY } from '../lib/budget.mjs';

const noon = (iso) => () => new Date(iso);
function setup() {
  const sb = makeSandbox();
  const a = projectPaths(sb.home, 'a'); const b = projectPaths(sb.home, 'b');
  for (const p of [a, b]) mkdirSync(p.state, { recursive: true });
  return { sb, a, b };
}

test('spend counts per project and per machine, and canSpend turns false exactly at each limit', () => {
  const { sb, a, b } = setup();
  try {
    const bud = createBudget({ home: sb.home, now: noon('2026-12-05T12:00:00Z'), tz: 'UTC', projectLimit: 2, globalLimit: 3 });
    assert.equal(bud.canSpend(a), true);
    bud.spend(a);
    assert.equal(bud.canSpend(a), true);
    bud.spend(a);
    assert.equal(bud.canSpend(a), false);
    assert.equal(bud.canSpend(b), true);
    bud.spend(b);
    assert.equal(bud.canSpend(b), false);
    assert.deepEqual(bud.usage(b), { day: '2026-12-05', project: 1, projectLimit: 2, global: 3, globalLimit: 3, trusted: true });
  } finally { sb.cleanup(); }
});

test('a new local day starts from zero, counters from another day are ignored, and the day follows the machine timezone', () => {
  const { sb, a } = setup();
  try {
    const at = (iso, tz) => createBudget({ home: sb.home, now: noon(iso), tz, projectLimit: 1, globalLimit: 1 });
    at('2026-12-05T12:00:00Z', 'UTC').spend(a);
    assert.equal(at('2026-12-05T23:00:00Z', 'UTC').canSpend(a), false);
    assert.equal(at('2026-12-06T00:30:00Z', 'UTC').canSpend(a), true);
    // 23:00Z on the 5th is already the 6th in Tokyo
    assert.equal(at('2026-12-05T23:00:00Z', 'Asia/Tokyo').canSpend(a), true);
    assert.equal(at('2026-12-05T23:00:00Z', 'Asia/Tokyo').usage(a).day, '2026-12-06');
  } finally { sb.cleanup(); }
});

test('a corrupt, foreign-version or negative counter file refuses to spend, and usage reports the limit as reached', () => {
  const { sb, a } = setup();
  try {
    const bud = createBudget({ home: sb.home, now: noon('2026-12-05T12:00:00Z'), tz: 'UTC' });
    const bads = ['{corrupt', '{"v":2,"day":"2026-12-05","count":0}', '{"v":1,"day":"2026-12-05","count":-1}',
      '{"v":1,"day":"2026-12-05","count":"3"}', '{"v":1,"day":"2026-12-05","count":1.5}', '{"v":1,"day":"soon","count":0}',
      '{"v":1,"day":"2026-12-09","count":0}', '[]', 'null'];
    for (const bad of bads) {
      for (const file of [a.memoryCalls, globalCallsPath(sb.home)]) {
        writeFileSync(a.memoryCalls, '{"v":1,"day":"2026-12-05","count":0}');
        writeFileSync(globalCallsPath(sb.home), '{"v":1,"day":"2026-12-05","count":0}');
        writeFileSync(file, bad);
        assert.equal(bud.canSpend(a), false, `${bad} in ${path.basename(file)}`);
        const u = bud.usage(a);
        assert.ok(u.project >= u.projectLimit || u.global >= u.globalLimit, bad);
      }
    }
  } finally { sb.cleanup(); }
});

test('the counts survive a new budget object (they live on disk) and a failed write throws', () => {
  const { sb, a } = setup();
  try {
    const opts = { home: sb.home, now: noon('2026-12-05T12:00:00Z'), tz: 'UTC' };
    createBudget(opts).spend(a);
    assert.equal(createBudget(opts).usage(a).project, 1);
    assert.deepEqual(JSON.parse(readFileSync(a.memoryCalls, 'utf8')), { v: 1, day: '2026-12-05', count: 1 });
    const orphan = projectPaths(sb.home, 'nope'); // state dir missing: the write cannot succeed
    assert.throws(() => createBudget(opts).spend(orphan));
  } finally { sb.cleanup(); }
});

test('the defaults are 10 per project and 30 per machine', () => {
  assert.equal(MAX_CALLS_PER_PROJECT_PER_DAY, 10);
  assert.equal(MAX_CALLS_PER_DAY, 30);
  const { sb, a } = setup();
  try {
    const u = createBudget({ home: sb.home, tz: 'UTC' }).usage(a);
    assert.deepEqual([u.projectLimit, u.globalLimit], [10, 30]);
  } finally { sb.cleanup(); }
});

test('usage reports trusted true for a missing file, a used-up day and a stale day; false for a corrupt file or a day from the future, whose counts then equal the limits', () => {
  const { sb, a } = setup();
  try {
    const bud = createBudget({ home: sb.home, now: noon('2026-12-05T12:00:00Z'), tz: 'UTC', projectLimit: 2, globalLimit: 3 });
    assert.equal(bud.usage(a).trusted, true); // missing
    const put = (p, g) => { writeFileSync(a.memoryCalls, p); writeFileSync(globalCallsPath(sb.home), g); };
    put('{"v":1,"day":"2026-12-05","count":2}', '{"v":1,"day":"2026-12-05","count":3}');
    assert.equal(bud.usage(a).trusted, true); // used up
    put('{"v":1,"day":"2026-12-01","count":2}', '{"v":1,"day":"2026-12-04","count":3}');
    assert.equal(bud.usage(a).trusted, true); // stale
    for (const bad of ['{corrupt', '{"v":1,"day":"2026-12-09","count":0}']) {
      put(bad, '{"v":1,"day":"2026-12-05","count":0}');
      let u = bud.usage(a); assert.deepEqual([u.trusted, u.project], [false, 2]);
      put('{"v":1,"day":"2026-12-05","count":0}', bad);
      u = bud.usage(a); assert.deepEqual([u.trusted, u.global], [false, 3]);
    }
  } finally { sb.cleanup(); }
});
