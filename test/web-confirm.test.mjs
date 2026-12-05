import test from 'node:test';
import assert from 'node:assert/strict';
import { canConfirm, createConfirm } from '../web/js/confirm.js';

test('canConfirm: null expect is always true; otherwise exact match only (case, trailing space, empty all refuse)', () => {
  assert.equal(canConfirm(null, ''), true);
  assert.equal(canConfirm(null, 'x'), true);
  assert.equal(canConfirm('Alpha', 'Alpha'), true);
  for (const typed of ['alpha', 'Alpha ', ' Alpha', '', 'Alph']) assert.equal(canConfirm('Alpha', typed), false, JSON.stringify(typed));
});

// A just-enough DOM: elements keep their listeners so the test can click and type.
function fakeDoc() {
  const mk = (tag) => ({ tag, children: [], handlers: {}, attrs: {}, hidden: false, disabled: false, value: '', textContent: '',
    append(...c) { this.children.push(...c); }, setAttribute(k, v) { this.attrs[k] = v; }, focus() { fakeDoc.focused = this; },
    addEventListener(e, f) { this.handlers[e] = f; }, fire(e) { return this.handlers[e]?.(); } });
  const root = mk('div'); root.ownerDocument = { createElement: mk };
  const all = (el) => [el, ...el.children.flatMap((c) => (typeof c === 'object' ? all(c) : []))];
  return { root, find: (tag, text) => all(root).find((e) => e.tag === tag && (text === undefined || e.textContent === text)) };
}

test('a persistent confirm box survives Cancel: it stays visible and usable, input cleared; a wrong name keeps the button disabled, the exact name enables it', async () => {
  const { root, find } = fakeDoc();
  let cancelled = 0;
  createConfirm(root, { message: '', confirmLabel: 'Go', cancelLabel: 'No', expect: 'Alpha', inputLabel: 'Name', persistent: true, onCancel: () => cancelled++, onConfirm: async () => {} }).open({ focus: false });
  const input = find('input'), ok = find('button', 'Go'), cancel = find('button', 'No');
  assert.equal(root.hidden, false);
  assert.equal(ok.disabled, true);
  input.value = 'alpha'; input.fire('input'); assert.equal(ok.disabled, true);
  input.value = 'Alpha'; input.fire('input'); assert.equal(ok.disabled, false);
  cancel.fire('click');
  assert.equal(root.hidden, false);
  assert.equal(input.value, '');
  assert.equal(ok.disabled, true);
  assert.equal(cancelled, 1);
});

test('a non-persistent confirm box hides on Cancel', () => {
  const { root, find } = fakeDoc();
  createConfirm(root, { message: 'm', confirmLabel: 'Go', cancelLabel: 'No', onConfirm: async () => {} }).open({ focus: false });
  find('button', 'No').fire('click');
  assert.equal(root.hidden, true);
});
