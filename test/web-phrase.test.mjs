import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PHRASE_CHARS, FAIL_CODES, phraseState, failureKey, aiReasonKey, drawErrorKey, canDraw, subjectView, polling, actionErrorKey, pollMissAllowed, MAX_POLL_MISSES } from '../web/js/phrase.js';
import { MAX_PHRASE_CHARS as SERVER_MAX } from '../lib/pictures.mjs';
import { AI_FAIL_CODES } from '../lib/ai.mjs';
import { STRINGS } from '../web/js/strings.js';

test('phraseState trims, counts code points and caps at the server limit', () => {
  assert.equal(phraseState(''), 'empty');
  assert.equal(phraseState('  '), 'empty');
  assert.equal(phraseState('a'), 'ok');
  assert.equal(phraseState('😀'.repeat(200)), 'ok');
  assert.equal(phraseState(` ${'😀'.repeat(201)} `), 'too_long');
});

test('failureKey maps known codes and falls back to claude_failed', () => {
  assert.equal(failureKey('timeout'), 'draw.fail.timeout');
  for (const c of ['nope', '__proto__', 'constructor', undefined]) assert.equal(failureKey(c), 'draw.fail.claude_failed');
});

test('aiReasonKey, drawErrorKey and canDraw', () => {
  assert.equal(aiReasonKey({ available: true, reason: null }), null);
  assert.equal(aiReasonKey({ available: false, reason: 'no_claude' }), 'ai.no_claude');
  assert.equal(drawErrorKey('queue_full'), 'draw.err.queue_full');
  assert.equal(drawErrorKey('bad_range'), 'err.range');
  assert.equal(drawErrorKey('__proto__'), 'err.generic');
  assert.equal(canDraw({ hasFile: true, phrase: '', busy: false }), true);
  assert.equal(canDraw({ hasFile: false, phrase: ' x ', busy: false }), true);
  assert.equal(canDraw({ hasFile: false, phrase: ' ', busy: false }), false);
  assert.equal(canDraw({ hasFile: true, phrase: '', busy: true }), false);
});

test('the page constants equal the server ones, and every failure code has text in both languages', () => {
  assert.equal(MAX_PHRASE_CHARS, SERVER_MAX);
  assert.deepEqual(FAIL_CODES, AI_FAIL_CODES);
  for (const c of [...AI_FAIL_CODES, 'claude_failed']) for (const l of ['en', 'vi']) assert.ok(STRINGS[l][`draw.fail.${c}`], `${l} draw.fail.${c}`);
  for (const k of ['draw.err.bad_phrase', 'draw.err.queue_full', 'draw.err.no_claude', 'ai.no_claude', 'start.phrase', 'start.phraseHint', 'start.aiCost']) assert.ok(STRINGS.en[k] && STRINGS.vi[k], k);
});

test('subjectView reads the page state from a record, and only a failed drawing offers retry and replacement', () => {
  const rec = (subject) => ({ subject });
  assert.deepEqual(subjectView(rec({ kind: 'phrase', status: 'drawing' })), { state: 'drawing', code: null, canRetry: false, canReplace: false });
  assert.deepEqual(subjectView(rec({ kind: 'phrase', status: 'failed', error: 'timeout' })), { state: 'failed', code: 'timeout', canRetry: true, canReplace: true });
  assert.equal(subjectView(rec({ kind: 'phrase', status: 'failed' })).code, 'claude_failed');
  for (const s of [{ kind: 'phrase', status: 'ready' }, { file: 'x.png' }, { kind: 'upload' }]) assert.deepEqual(subjectView(rec(s)), { state: 'ready', code: null, canRetry: false, canReplace: false });
  assert.equal(subjectView(null).state, 'ready');
  assert.equal(polling(subjectView(rec({ kind: 'phrase', status: 'drawing' }))), true);
  assert.equal(polling(subjectView(rec({ kind: 'phrase', status: 'failed' }))), false);
});

test('actionErrorKey never returns a raw code', () => {
  assert.equal(actionErrorKey({ status: 409, code: 'not_failed' }), 'draw.err.not_failed');
  assert.equal(actionErrorKey({ status: 400, code: 'not_a_drawing' }), 'draw.err.not_a_drawing');
  assert.equal(actionErrorKey({ status: 429, code: 'queue_full' }), 'draw.err.queue_full');
  assert.equal(actionErrorKey({ status: 503, code: 'no_claude' }), 'draw.err.no_claude');
  assert.equal(actionErrorKey({ status: 413, code: 'too_big' }, 'upload'), 'err.big');
  assert.equal(actionErrorKey({ status: 415, code: 'x' }, 'upload'), 'err.type');
  assert.equal(actionErrorKey({ status: 400, code: 'empty' }, 'upload'), 'err.empty');
  for (const e of [{ status: 500, code: '__proto__' }, {}, null, undefined]) assert.equal(actionErrorKey(e), 'err.generic');
});

test('aiReasonKey only returns keys that exist; the new failure and error strings exist in both languages', () => {
  assert.equal(aiReasonKey({ available: false, reason: '__proto__' }), 'err.generic');
  assert.equal(aiReasonKey({ available: false, reason: null }), 'err.generic');
  for (const k of ['draw.err.not_failed', 'draw.err.not_a_drawing', 'picture.drawing', 'picture.drawingShort', 'picture.retry', 'picture.alt', 'picture.canvasBlocked']) for (const l of ['en', 'vi']) assert.ok(STRINGS[l][k], `${l} ${k}`);
});

test('pollMissAllowed tolerates up to two consecutive network misses and nothing else', () => {
  const net = { status: 0, code: 'network' };
  assert.equal(MAX_POLL_MISSES, 2);
  assert.equal(pollMissAllowed(0, net), true);
  assert.equal(pollMissAllowed(1, net), true);
  assert.equal(pollMissAllowed(2, net), false);
  for (const e of [{ status: 401, code: 'unauthorized' }, { status: 404, code: 'not_found' }, { status: 500, code: 'http' }, new Error('x'), null]) assert.equal(pollMissAllowed(0, e), false);
});
