import test from 'node:test';
import assert from 'node:assert/strict';
import { STAMP_POLL_MS, MIN_RELOAD_MS, isIdle, updateAction } from '../web/js/live.js';

test('updateAction table: unchanged -> none; changed and busy -> offer; changed, idle, under 30 s -> none; changed, idle, 30 s or more -> reload', () => {
  assert.equal(STAMP_POLL_MS, 5000); assert.equal(MIN_RELOAD_MS, 30000);
  assert.equal(updateAction({ changed: false, idle: true, sinceLoadMs: 99999 }), 'none');
  assert.equal(updateAction({ changed: false, idle: false, sinceLoadMs: 99999 }), 'none');
  assert.equal(updateAction({ changed: true, idle: false, sinceLoadMs: 0 }), 'offer');
  assert.equal(updateAction({ changed: true, idle: true, sinceLoadMs: 29999 }), 'none');
  assert.equal(updateAction({ changed: true, idle: true, sinceLoadMs: 30000 }), 'reload');
});
test('isIdle is false when zoomed, when a reply is selected, when the query is not blank, or when an input has focus', () => {
  const base = { scale: 1, selected: null, query: '', inputFocused: false };
  assert.equal(isIdle(base), true);
  assert.equal(isIdle({ ...base, scale: 1.001 }), true);
  assert.equal(isIdle({ ...base, scale: 1.5 }), false);
  assert.equal(isIdle({ ...base, selected: 'k' }), false);
  assert.equal(isIdle({ ...base, query: 'cat' }), false);
  assert.equal(isIdle({ ...base, query: '   ' }), true);
  assert.equal(isIdle({ ...base, inputFocused: true }), false);
  assert.equal(isIdle({ ...base, dialogOpen: true }), false); // an export warning, a running export or a confirm box is open
});
