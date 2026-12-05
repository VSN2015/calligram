import { mountMemory } from '/web/js/memory-section.js';
import { makeT } from '/web/js/strings.js';

const HOSTILE = '<img src=x onerror=alert(1)>';
const base = (o = {}) => ({
  mode: 'ai', excluded: [], summaries: [], maxExcluded: 200, paused: null, pausedUntil: null, available: true, claudeMem: false,
  sessions: [{ session: 'aaaaaaaa11', last: '2026-12-03T07:00:00.000Z', title: 'First title' }],
  calls: { day: '2026-12-03', project: 3, projectLimit: 20, global: 4, globalLimit: 50, trusted: true }, ...o,
});
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const SCENARIOS = {
  switch: { get: base(), post: (b) => json(200, base({ mode: b.mode, sessions: b.mode === 'off' ? [] : base().sessions })) },
  closing: { get: base({ mode: 'closing', summaries: [{ session: 'old', title: 'OLD SUMMARY TITLE' }], sessions: [{ session: HOSTILE, last: '2026-12-03T07:00:00.000Z', title: null }] }) },
  hostile: { get: base({ sessions: [{ session: HOSTILE, last: '2026-12-03T07:00:00.000Z', title: HOSTILE }], excluded: [HOSTILE] }) },
  busy: { get: base(), post: () => json(503, { error: 'busy' }) },
  many: { get: base(), post: () => json(409, { error: 'too_many_excluded' }) },
  extras: { get: base({ claudeMem: true, paused: 'rate_limited', available: false }) },
  extrasClosing: { get: base({ mode: 'closing', paused: 'rate_limited', available: false }) },
  emptyAi: { get: base({ sessions: [] }) },
  off: { get: base({ mode: 'off', sessions: [] }) },
  loadFail: { get: { error: 'project_unreadable' }, status: 409 },
  plain: { get: base() },
  reminders: { get: base({ reminders: true }), post: (b) => json(200, base({ reminders: b.reminders })) },
  remindersOff: { get: base({ reminders: false }) },
  remindersBusy: { get: base({ reminders: true }), post: () => json(503, { error: 'busy' }) },
  untrusted: { get: base({ calls: { ...base().calls, trusted: false } }) },
};

const sc = SCENARIOS[new URLSearchParams(location.search).get('s')];
const posts = [];
window.fetch = async (url, init) => {
  if (init?.method === 'POST') { const b = JSON.parse(init.body); posts.push(b); return sc.post(b); }
  return json(sc.status ?? 200, sc.get);
};
const root = document.getElementById('memory');
const t = makeT('en');
const done = mountMemory(root, { slug: 'alpha', t, locale: 'en' });
await done;
const out = { posts, busyDuring: null };
const radio = (m) => root.querySelector(`input[value="${m}"]`);
const q = new URLSearchParams(location.search).get('s');
if (q === 'switch') {
  radio('closing').click();
  out.busyDuring = [...root.querySelectorAll('button, input')].every((b) => b.disabled);
  await new Promise((r) => setTimeout(r, 50));
  out.checkedAfter = root.querySelector('input:checked')?.value;
} else if (q === 'reminders' || q === 'remindersBusy') {
  const box = root.querySelector('input[type=checkbox]');
  box.click();
  out.busyDuring = [...root.querySelectorAll('button, input')].every((b) => b.disabled);
  await new Promise((r) => setTimeout(r, 50));
  out.checkedAfter = box.checked;
} else if (q === 'busy' || q === 'many') {
  root.querySelector('button').click();
  await new Promise((r) => setTimeout(r, 50));
}
out.alert = root.querySelector('[role="alert"]').textContent;
out.enabled = [...root.querySelectorAll('button, input')].every((b) => !b.disabled);
out.h3 = [...root.querySelectorAll('h3')].map((h) => h.textContent);
out.hints = [...root.querySelectorAll('input[type=radio]')].map((r) => { const d = document.getElementById(r.getAttribute('aria-describedby') ?? ''); return d && d.textContent; });
out.uls = root.querySelectorAll('ul').length;
out.imgs = root.querySelectorAll('img').length;
out.text = root.textContent;
out.boxes = [...root.querySelectorAll('input[type=checkbox]')].map((c) => [c.checked, c.labels[0]?.textContent.trim()]);
out.radios = [...root.querySelectorAll('input[type=radio]')].map((r) => [r.value, r.checked, r.labels[0]?.textContent.trim()]);
document.getElementById('result').textContent = JSON.stringify(out);
