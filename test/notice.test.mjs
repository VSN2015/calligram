import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { MAX_CALLS_PER_PROJECT_PER_DAY } from '../lib/budget.mjs';
import { NOTICE_VERSION, NOTICE_TEMPLATE, noticeMessage, noticePending, markNoticeShown } from '../lib/notice.mjs';

const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.state); return p; };

test('the notice says where text is saved and how to turn the plugin off', () => {
  const p = projectPaths('/h', 'a-0123456789');
  const m = noticeMessage(p);
  assert.ok(NOTICE_TEMPLATE.includes('{dir}'));
  assert.ok(m.includes(p.replies));
  assert.match(m, /saving Claude's replies/);
  assert.match(m, /\/plugin/);
  assert.match(m, /disable/);
  assert.equal(m.includes('{dir}'), false);
});
test('the notice says closing replies enter Claude\'s context, how to switch that off, and no longer claims nothing leaves the machine', () => {
  const p = projectPaths('/h', 'a-0123456789');
  const m = noticeMessage(p);
  assert.match(m, /start of each new session/);
  assert.match(m, /context/);
  assert.ok(m.includes('"memory": "off"'));
  assert.ok(m.includes(p.projectJson));
  assert.equal(m.includes('Nothing leaves your machine'), false);
  assert.equal(NOTICE_VERSION, 3);
});
test('pending until marked, then not pending; an older version is pending again', (t) => {
  const p = setup(t);
  assert.equal(noticePending(p), true);
  assert.equal(markNoticeShown(p, new Date('2026-12-03T00:00:00.000Z')), true);
  assert.equal(noticePending(p), false);
  writeFileSync(p.notice, JSON.stringify({ v: 1, version: 1 }));
  assert.equal(noticePending(p), true);
  writeFileSync(p.notice, '{corrupt');
  assert.equal(noticePending(p), true);
});
test('markNoticeShown returns false instead of throwing when it cannot write', (t) => {
  const p = setup(t);
  assert.equal(markNoticeShown({ ...p, notice: '/nonexistent-dir/x/notice.json' }, new Date()), false);
});
test('the notice says session text is sent to Claude for summaries, names the daily limit and how to choose closing or off; version 3 is pending after version 2', (t) => {
  const p = setup(t);
  const m = noticeMessage(p);
  assert.match(m, /sent to Claude/);
  assert.match(m, /summar/);
  assert.ok(m.includes(`${MAX_CALLS_PER_PROJECT_PER_DAY} calls a day`) && !m.includes('{limit}'));
  assert.ok(m.includes('"memory": "closing"') && m.includes('"memory": "off"'));
  writeFileSync(p.notice, JSON.stringify({ v: 1, version: 2 }));
  assert.equal(noticePending(p), true);
});
test('the notice is one coherent paragraph that names summaries before saying how text leaves the machine', () => {
  const p = projectPaths('/h', 'a-0123456789');
  const m = noticeMessage(p);
  assert.ok(m.includes(p.replies));
  assert.match(m, /summaries of recent sessions/);
  assert.match(m, /closing replies when no summary exists yet/);
  assert.match(m, /search the archive/);
  assert.match(m, /smallest model/);
  assert.ok(m.includes(`at most ${MAX_CALLS_PER_PROJECT_PER_DAY} calls a day per project`));
  assert.match(m, /only after this notice/);
  assert.match(m, /through Claude Code/);
  assert.equal(m.includes('only that way'), false);
  assert.ok(m.indexOf('summar') < m.indexOf('leaves your machine'));
  assert.ok(m.includes('"memory": "closing"') && m.includes('"memory": "off"'));
  assert.equal(m.split('to load nothing').length - 1, 1);
  assert.match(m, /enabledPlugins/);
  assert.match(m, /then stop only with "closing" or "off"/);
  assert.match(m, /until you delete that folder/);
});
