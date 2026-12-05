import test from 'node:test';
import assert from 'node:assert/strict';
import { canConfirm } from '../web/js/confirm.js';

test('canConfirm: null expect is always true; otherwise exact match only (case, trailing space, empty all refuse)', () => {
  assert.equal(canConfirm(null, ''), true);
  assert.equal(canConfirm(null, 'x'), true);
  assert.equal(canConfirm('Alpha', 'Alpha'), true);
  for (const typed of ['alpha', 'Alpha ', ' Alpha', '', 'Alph']) assert.equal(canConfirm('Alpha', typed), false, JSON.stringify(typed));
});
