import { getJson, postJson } from './api.js';
import { memoryView, memoryErrorKey } from './memory.js';

const MODES = ['ai', 'closing', 'off'];
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// Draws the memory section into root (which already holds its <h2>). `stale()` says the project changed meanwhile.
export async function mountMemory(root, { slug, t, locale, stale = () => false }) {
  root.querySelector('.memory-body')?.remove();
  const url = `/api/projects/${encodeURIComponent(slug)}/memory`;
  const alert = el('p', { role: 'alert' });
  const radios = MODES.map((m) => el('input', { type: 'radio', name: 'memory-mode', value: m }));
  radios.forEach((r, i) => r.setAttribute('aria-describedby', `memory-hint-${MODES[i]}`));
  const fieldset = el('fieldset', {}, el('legend', { textContent: t('memory.title') }), ...radios.map((r, i) => el('div', {},
    el('label', {}, r, ' ', el('span', { textContent: t(`memory.mode.${MODES[i]}`) })),
    el('p', { className: 'hint', id: `memory-hint-${MODES[i]}`, textContent: t(`memory.mode.${MODES[i]}.desc`) }))));
  const box = el('input', { type: 'checkbox' });
  const dyn = el('div');
  const body = el('div', { className: 'memory-body' }, fieldset, el('p', {}, el('label', {}, box, ' ', el('span', { textContent: t('memory.reminders') }))), dyn, alert);
  root.append(body);
  let view = null;
  const lock = (on) => body.querySelectorAll('button, input').forEach((b) => { b.disabled = on; });
  const line = (text) => el('p', { textContent: text });

  const post = async (patch) => {
    if (patch.exclude !== undefined && !view.canExclude) { alert.textContent = t('memory.err.tooMany', { n: view.maxExcluded }); return; }
    alert.textContent = '';
    lock(true);
    try {
      const state = await postJson(url, patch);
      if (stale()) return;
      draw(state);
    } catch (e) {
      if (stale()) return;
      const { key } = memoryErrorKey(e);
      alert.textContent = t(key, { n: view.maxExcluded });
      radios.forEach((r) => { r.checked = r.value === view.mode; }); // a refused switch snaps back
      box.checked = view.reminders;
    } finally { if (!stale()) lock(false); }
  };

  const button = (text, patch, describedBy) => {
    const b = el('button', { type: 'button', textContent: text });
    if (describedBy) b.setAttribute('aria-describedby', describedBy);
    b.addEventListener('click', () => post(patch));
    return b;
  };

  function draw(state) {
    view = { ...memoryView(state), maxExcluded: state.maxExcluded };
    radios.forEach((r) => { r.checked = r.value === view.mode; });
    box.checked = view.reminders;
    const kids = [];
    kids.push(view.listKind === 'none' ? line(t('memory.list.none')) : el('h3', { textContent: t(`memory.list.${view.listKind}`) }));
    if (view.mode !== 'ai' && state.summaries.length > 0) kids.push(line(t('memory.list.unused')));
    if (view.listKind !== 'none' && view.sessions.length === 0) kids.push(line(t('memory.list.empty')));
    else if (view.listKind !== 'none') {
      kids.push(el('ul', {}, ...view.sessions.map((s, i) => {
        const label = el('span', { id: `mem-s-${i}`, textContent: `${new Date(s.last).toLocaleString(locale)} · ${t('memory.session', { id: s.short })} · ${s.title ?? t('memory.closingReply')}` });
        return el('li', {}, label, ' ', button(t('memory.exclude'), { exclude: s.session }, label.id));
      })));
    }
    if (view.excluded.length > 0) {
      kids.push(el('h3', { textContent: t('memory.excluded') }));
      kids.push(el('ul', {}, ...view.excluded.map((s, i) => {
        const label = el('span', { id: `mem-x-${i}`, textContent: t('memory.session', { id: s.short }) });
        return el('li', {}, label, ' ', button(t('memory.include'), { include: s.session }, label.id));
      })));
    }
    const c = view.calls;
    kids.push(line(!c.show ? t('memory.calls.none') : !c.trusted ? t('memory.calls.untrusted') : c.exhausted ? t('memory.calls.exhausted')
      : t('memory.calls', { project: c.project, projectLimit: c.projectLimit, global: c.global, globalLimit: c.globalLimit })));
    if (view.mode === 'ai' && view.pauseKey) kids.push(line(t(view.pauseKey)));
    if (view.mode === 'ai' && view.noClaude) kids.push(line(t('memory.noClaude')));
    if (view.claudeMem) kids.push(line(t('memory.claudeMem')));
    dyn.replaceChildren(...kids);
  }

  radios.forEach((r) => r.addEventListener('change', () => post({ mode: r.value })));
  box.addEventListener('change', () => post({ reminders: box.checked }));
  lock(true);
  try {
    const state = await getJson(url);
    if (stale()) return;
    draw(state);
    lock(false);
  } catch (e) {
    if (stale()) return;
    alert.textContent = t(e?.code === 'project_unreadable' ? 'memory.err.load' : memoryErrorKey(e).key);
  }
}
