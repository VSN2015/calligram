import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakingVars, countHookEvents } from './tools/probe-lib.mjs';

test('breakingVars lists only vars whose removal alone fixes the run', () => {
  const ok = (drop) => drop.length === 1 && drop[0] === 'B';
  assert.deepEqual(breakingVars(['A', 'B', 'C'], ok), ['B']);
});

test('countHookEvents counts hook lines and tolerates null stdout', () => {
  const s = ['{"type":"system","subtype":"hook_started"}', 'junk', '{"type":"result"}'].join('\n');
  assert.equal(countHookEvents(s), 1);
  assert.equal(countHookEvents(null), 0);
});
