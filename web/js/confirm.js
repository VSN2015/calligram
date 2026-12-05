// A reusable in-page confirm box (no window.confirm). All text goes through textContent.
export const canConfirm = (expect, typed) => expect === null || typed === expect;

export function createConfirm(root, { message, confirmLabel, cancelLabel, expect = null, inputLabel, onConfirm, onCancel, persistent = false }) {
  const doc = root.ownerDocument;
  const el = (tag, props = {}) => Object.assign(doc.createElement(tag), props);
  const alert = el('p', { textContent: message });
  alert.setAttribute('role', 'alert');
  const ok = el('button', { type: 'button', textContent: confirmLabel });
  const cancel = el('button', { type: 'button', textContent: cancelLabel });
  const box = el('div');
  let input = null;
  if (expect !== null) {
    input = el('input', { type: 'text', id: `confirm-${Math.random().toString(36).slice(2)}`, autocomplete: 'off' });
    box.append(el('label', { htmlFor: input.id, textContent: inputLabel }), ' ', input, ' ');
  }
  const sync = () => { ok.disabled = !canConfirm(expect, input ? input.value : ''); };
  const lock = (on) => { cancel.disabled = on; ok.disabled = on || !canConfirm(expect, input ? input.value : ''); if (input) input.disabled = on; };
  input?.addEventListener('input', sync);
  cancel.addEventListener('click', () => { if (persistent) open({ focus: false }); else close(); onCancel?.(); }); // persistent: a box with no opener button only resets
  ok.addEventListener('click', async () => {
    if (ok.disabled) return;
    lock(true);
    try { await onConfirm(); close(); } catch (e) { alert.textContent = e?.message || message; lock(false); }
  });
  box.append(ok, ' ', cancel);
  root.hidden = true;
  root.append(alert, box);
  function open({ focus = true } = {}) { alert.textContent = message; if (input) input.value = ''; lock(false); root.hidden = false; if (focus) (input ?? ok).focus(); }
  function close() { root.hidden = true; }
  return { open, close };
}
