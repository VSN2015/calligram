import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PHRASE_CHARS, FAIL_CODES, phraseState, failureKey, aiReasonKey, drawErrorKey, canDraw } from '../web/js/phrase.js';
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
