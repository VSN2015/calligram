import test from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, makeT } from '../web/js/strings.js';
import { warningText, BLOCKED_CODES } from '../web/js/warn.js';

const CODES = ['project_unreadable', 'bad_forget_before', 'removed_unreadable', 'binding_unreadable', 'bad_git_entry', 'no_assistant', 'unknown_shape', 'no_text'];

test('every code diagnose can return has a plain-word string in en and vi', () => {
  assert.deepEqual([...BLOCKED_CODES].sort(), [...CODES].sort());
  for (const c of CODES) for (const l of ['en', 'vi']) {
    const s = STRINGS[l][`blocked.${c}`];
    assert.ok(s && !s.includes('_') && !s.includes(c), `${l} ${c}`);
  }
});
test('warningText shows words, never raw codes; unknown codes fall back to the degraded word; no problem means no text', () => {
  const t = makeT('en');
  assert.equal(warningText({ blocked: [], health: { status: 'ok' } }, t), '');
  assert.equal(warningText({ blocked: [], health: null }, t), '');
  const one = warningText({ blocked: ['project_unreadable'], health: null }, t);
  assert.equal(one, `${t('warn.notSaving')}: ${t('blocked.project_unreadable')}`);
  const many = warningText({ blocked: ['bad_git_entry', 'weird_new_code'], health: { status: 'degraded', reason: 'no_text' } }, t);
  assert.match(many, new RegExp(t('blocked.bad_git_entry')));
  assert.match(many, new RegExp(t('blocked.no_text')));
  assert.match(many, new RegExp(t('warn.degraded')));
  assert.doesNotMatch(many, /weird_new_code|bad_git_entry|no_text/);
  assert.equal(warningText({ blocked: [], health: { status: 'degraded', reason: null } }, t), `${t('warn.notSaving')}: ${t('warn.degraded')}`);
  assert.equal(warningText({ blocked: [], health: { status: 'degraded', reason: 'zzz' } }, t), `${t('warn.notSaving')}: ${t('warn.degraded')}`);
});
