import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { startTestServer } from './helpers/server.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { projectOverview } from '../lib/overview.mjs';
import { loadRemoved } from '../lib/removed.mjs';

const none = { removed: { ok: true, uuids: new Set(), msgs: new Set() } };

test('overview counts replies not blocks, skips removed ones, and reports the earliest ts; an empty project gives { replies: 0, since: null }', (t) => {
  const sb = makeSandbox(); t.after(() => sb.cleanup());
  const paths = writeProject(sb.home, 'a');
  assert.deepEqual(projectOverview(paths, none), { replies: 0, since: null });
  writeReplies(sb, 'a', '2026-12-02', [{ text: 'x', uuid: 'u1', msg: 'm1' }, { text: 'y', uuid: 'u2', msg: 'm2' }]);
  writeReplies(sb, 'a', '2026-12-03', [{ text: 'z', uuid: 'u3', msg: 'm3' }]);
  assert.deepEqual(projectOverview(paths, none), { replies: 3, since: '2026-12-02T07:00:00.000Z' });
  writeFileSync(paths.removed, JSON.stringify({ v: 1, items: [{ uuid: 'u1', msg: 'm1' }] }));
  assert.deepEqual(projectOverview(paths, { removed: loadRemoved(paths) }), { replies: 2, since: '2026-12-02T07:01:00.000Z' });
});

test('a reply split over three blocks and over midnight counts once; two replies with msg null count twice', (t) => {
  const sb = makeSandbox(); t.after(() => sb.cleanup());
  const paths = writeProject(sb.home, 'a');
  writeReplies(sb, 'a', '2026-12-02', [
    { text: '1', uuid: 'a1', msg: 'M', ts: '2026-12-02T23:58:00.000Z' }, { text: '2', uuid: 'a2', msg: 'M', ts: '2026-12-02T23:59:00.000Z' },
    { text: 'n', uuid: 'n1', msg: null }, { text: 'n', uuid: 'n2', msg: null },
  ]);
  writeReplies(sb, 'a', '2026-12-03', [{ text: '3', uuid: 'a3', msg: 'M', ts: '2026-12-03T00:01:00.000Z' }]);
  assert.equal(projectOverview(paths, none).replies, 3);
});

test('overview answers 503 removed_unreadable when removed.json is corrupt and 404 for an unknown project', async (t) => {
  const sb = makeSandbox();
  const paths = writeProject(sb.home, 'a');
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  writeReplies(sb, 'a', '2026-12-02', ['hi']);
  const ok = await s.req({ path: '/api/projects/a/overview' });
  assert.deepEqual([ok.status, ok.json()], [200, { replies: 1, since: '2026-12-02T07:00:00.000Z' }]);
  writeFileSync(paths.removed, '{oops');
  const bad = await s.req({ path: '/api/projects/a/overview' });
  assert.deepEqual([bad.status, bad.json().error], [503, 'removed_unreadable']);
  const u = await s.req({ path: '/api/projects/nope/overview' });
  assert.deepEqual([u.status, u.json().error], [404, 'not_found']);
});

test('the list marks a day picture of today ongoing and one of last month not; an all-time picture is ongoing', async (t) => {
  const sb = makeSandbox();
  writeProject(sb.home, 'a');
  const s = await startTestServer(sb);
  t.after(async () => { await s.close(); sb.cleanup(); });
  const today = new Date().toISOString().slice(0, 10);
  for (const qs of [`range=day&anchor=${today}`, 'range=day&anchor=2020-01-05', 'range=all'])
    await s.req({ method: 'POST', path: `/api/projects/a/pictures?${qs}`, body: PNG_1PX });
  const list = (await s.req({ path: '/api/projects/a/pictures' })).json();
  const by = (f) => list.find(f).ongoing;
  assert.equal(by((r) => r.range.anchor === today), true);
  assert.equal(by((r) => r.range.anchor === '2020-01-05'), false);
  assert.equal(by((r) => r.range.kind === 'all'), true);
});
