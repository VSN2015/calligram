import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryView, memoryErrorKey } from '../web/js/memory.js';
import { ApiError } from '../web/js/api.js';
import { PAUSE_CODES } from '../lib/summarizer.mjs';
import { STRINGS } from '../web/js/strings.js';
import { nextStepPrompt, shouldAskSteps } from '../web/js/steps.js';

const base = (o = {}) => ({
  mode: 'ai', excluded: [], summaries: [{ session: 'old1', title: 'Old' }], maxExcluded: 200, paused: null, pausedUntil: null, available: true, claudeMem: false,
  sessions: [{ session: '0123456789abcdef', last: '2026-12-03T07:00:00.000Z', title: 'T' }],
  calls: { day: '2026-12-03', project: 1, projectLimit: 20, global: 2, globalLimit: 50, trusted: true }, ...o,
});

test('memoryView: mode ai lists sessions as summaries, closing as closings, off as none with no sessions even if summaries exist on disk', () => {
  assert.equal(memoryView(base()).listKind, 'summaries');
  assert.equal(memoryView(base({ mode: 'closing' })).listKind, 'closings');
  const off = memoryView(base({ mode: 'off' }));
  assert.equal(off.listKind, 'none');
  assert.deepEqual(off.sessions, []);
  assert.equal(memoryView(base()).sessions.length, 1);
});

test('memoryView carries reminders: false only for an explicit false', () => {
  assert.equal(memoryView(base({ reminders: false })).reminders, false);
  assert.equal(memoryView(base({ reminders: true })).reminders, true);
  assert.equal(memoryView(base()).reminders, true);
});

test('memoryView: calls are shown only in ai; an untrusted counter is not "exhausted"; a trusted full counter is', () => {
  assert.equal(memoryView(base()).calls.show, true);
  assert.equal(memoryView(base({ mode: 'closing' })).calls.show, false);
  assert.equal(memoryView(base()).calls.exhausted, false);
  const full = (o) => memoryView(base({ calls: { ...base().calls, ...o } })).calls.exhausted;
  assert.equal(full({ project: 20 }), true);
  assert.equal(full({ global: 50 }), true);
  assert.equal(full({ project: 20, trusted: false }), false);
  assert.equal(memoryView(base({ calls: { ...base().calls, trusted: false } })).calls.trusted, false);
});

test('memoryView: canExclude turns false at maxExcluded; short is the first 8 characters; every PAUSE_CODES entry and rate_limited maps to an existing memory.pause key and an unknown code to memory.pause.unknown', () => {
  assert.equal(memoryView(base({ excluded: ['a'], maxExcluded: 2 })).canExclude, true);
  assert.equal(memoryView(base({ excluded: ['a', 'b'], maxExcluded: 2 })).canExclude, false);
  assert.equal(memoryView(base()).sessions[0].short, '01234567');
  assert.equal(memoryView(base({ excluded: ['abcdefghijk'] })).excluded[0].short, 'abcdefgh');
  for (const code of [...PAUSE_CODES, 'rate_limited']) {
    const k = memoryView(base({ paused: code })).pauseKey;
    assert.equal(k, `memory.pause.${code}`);
    assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
  }
  assert.equal(memoryView(base({ paused: 'weird' })).pauseKey, 'memory.pause.unknown');
  assert.equal(memoryView(base()).pauseKey, null);
  assert.equal(memoryView(base({ available: false })).noClaude, true);
});

test('memoryErrorKey maps busy, too_many_excluded and project_unreadable and falls back to err.generic for status 0 and unknown codes', () => {
  assert.deepEqual(memoryErrorKey(new ApiError(503, 'busy')), { key: 'memory.err.busy' });
  assert.deepEqual(memoryErrorKey(new ApiError(409, 'too_many_excluded')), { key: 'memory.err.tooMany' });
  assert.deepEqual(memoryErrorKey(new ApiError(409, 'project_unreadable')), { key: 'memory.err.unreadable' });
  assert.deepEqual(memoryErrorKey(new ApiError(0, 'network')), { key: 'err.generic' });
  assert.deepEqual(memoryErrorKey(new ApiError(500, 'weird')), { key: 'err.generic' });
});

test('every new memory key exists in en and vi', () => {
  const keys = ['title', 'mode.ai', 'mode.closing', 'mode.off', 'mode.ai.desc', 'mode.closing.desc', 'mode.off.desc', 'list.summaries', 'list.closings', 'list.none', 'list.unused', 'session', 'closingReply', 'exclude', 'excluded', 'include', 'calls', 'calls.exhausted', 'calls.untrusted', 'calls.none', 'pause.unknown', 'noClaude', 'claudeMem', 'err.busy', 'err.tooMany', 'err.unreadable', 'reminders'];
  for (const k of keys) assert.ok(STRINGS.en[`memory.${k}`] && STRINGS.vi[`memory.${k}`], k);
});

test('nextStepPrompt wraps the item verbatim, in Vietnamese for vi and English otherwise, as one sentence', () => {
  const item = '<b>fix</b> "the" parser & more';
  assert.equal(nextStepPrompt(item, 'en'), `Let's continue the open item from my last session: ${item}`);
  assert.equal(nextStepPrompt(item, 'vi'), `Hãy làm tiếp việc còn dở của phiên trước: ${item}`);
  assert.equal(nextStepPrompt(item, 'fr'), nextStepPrompt(item, 'en'));
  assert.equal(nextStepPrompt('a', 'en').includes('\n'), false);
  for (const k of ['steps.title', 'steps.copy', 'steps.copied', 'steps.manual']) assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('shouldAskSteps is true only for an ongoing picture on a live page', () => {
  assert.equal(shouldAskSteps({ ongoing: true, live: true }), true);
  assert.equal(shouldAskSteps({ ongoing: false, live: true }), false);
  assert.equal(shouldAskSteps({ ongoing: true, live: false }), false);
  assert.equal(shouldAskSteps({}), false);
});
