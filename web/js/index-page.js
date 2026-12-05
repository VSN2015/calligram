import { applyStrings, makeT, pickLocale } from './strings.js';
import { getJson, postImage, postJson, MAX_UPLOAD_BYTES } from './api.js';
import { createConfirm } from './confirm.js';
import { createSerialQueue, drawThumb } from './thumb.js';
import { phraseState, subjectView, aiReasonKey, drawErrorKey, canDraw, minutes } from './phrase.js';
import { warningText } from './warn.js';
import { mountMemory } from './memory-section.js';

const locale = pickLocale(navigator.languages);
const t = makeT(locale);
const $ = (id) => document.getElementById(id);
const checked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const RANGE = { day: 'range.day', week: 'range.week', month: 'range.month', all: 'range.all' };
const UPLOAD_ERROR = { 413: 'err.big', 415: 'err.type' };
const seg = encodeURIComponent;

const notice = (msg) => { $('notice').textContent = msg; $('notice').hidden = !msg; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let busy = false;
let observer = null;
const queue = createSerialQueue();

const sync = () => {
  $('draw').disabled = !canDraw({ hasFile: $('file').files.length > 0, phrase: $('phrase').value, busy });
  document.body.dataset.subject = $('file').files.length ? 'file' : phraseState($('phrase').value) === 'empty' ? 'none' : 'phrase';
};

async function loadAi() {
  let status;
  try { status = await getJson('/api/ai'); } catch (e) {
    status = { available: false, reason: null, failed: e.status === 401 ? 'err.auth' : 'err.generic' };
  }
  const aiOn = status.available;
  document.body.dataset.ai = aiOn ? 'on' : 'off';
  $('phrase').disabled = !aiOn;
  $('ai-off').textContent = aiOn ? '' : t(status.failed ?? aiReasonKey(status));
  $('ai-off').hidden = aiOn;
  const known = aiOn && Number.isFinite(status.timeoutMs);
  $('ai-cost').textContent = known ? t('start.aiCost', { minutes: minutes(status.timeoutMs) }) : '';
  $('ai-cost').hidden = !known;
}

async function loadProject(slug) {
  const stale = () => $('project').value !== slug;
  $('pictures').replaceChildren(); $('wipe').replaceChildren(); $('imported').hidden = true; $('none').hidden = true; // a failed switch never leaves the old project's buttons
  $('memory').querySelector('.memory-body')?.remove(); // the previous project's switches never stay
  const memory = mountMemory($('memory'), { slug, t, locale, stale }); // its own failures show in its own alert
  const status = await getJson(`/api/projects/${seg(slug)}/status`);
  if (stale()) return;
  const warning = warningText(status, t);
  const degraded = warning !== '';
  $('warning').textContent = warning; // its own element: a transient notice never wipes it
  $('warning').hidden = !degraded;
  let pictures = null;
  try { pictures = await getJson(`/api/projects/${seg(slug)}/pictures`); } catch (e) { if (!degraded) notice(t('err.generic') + ` (${e.code})`); }
  if (stale()) return;
  pictures ??= [];
  const list = $('pictures');
  observer?.disconnect();
  observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); e.target.load(); }
  }, { rootMargin: '200px' }) : null;
  const lazy = [];
  list.replaceChildren(...pictures.map((p) => card(slug, p, stale, lazy)));
  // Cards already within 200px of the viewport load now, without waiting for the observer's first frame.
  for (const li of lazy) if (!observer || li.getBoundingClientRect().top < innerHeight + 200) li.load(); else observer.observe(li);
  $('none').hidden = pictures.length > 0;
  showImported(slug, stale);
  wipeBox(slug);
  await memory;
}

function card(slug, p, stale, lazy) {
  const base = `/api/projects/${seg(slug)}/pictures/${seg(p.id)}`;
  const view = subjectView(p);
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 100 });
  canvas.setAttribute('aria-hidden', 'true');
  const a = document.createElement('a');
  a.setAttribute('href', `/picture?p=${seg(slug)}&i=${seg(p.id)}`);
  const label = document.createElement('span');
  label.id = `lbl-${p.id}`;
  label.textContent = `${t(RANGE[p.range.kind])}${p.range.anchor ? ` · ${p.range.anchor}` : ''}`;
  a.append(canvas, label);
  if (p.ongoing) {
    const dot = Object.assign(document.createElement('span'), { textContent: '●' });
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', t('library.live'));
    label.append(' ', dot);
  }
  const sharp = document.createElement('p');
  const state = document.createElement('p');
  const when = document.createElement('p');
  when.textContent = t('start.created', { when: new Date(p.created).toLocaleString(locale) });
  const li = document.createElement('li');
  li.append(a, sharp, when);
  if (p.subject?.phrase) li.append(Object.assign(document.createElement('p'), { textContent: `“${p.subject.phrase}”` })); // text, never markup
  const conf = document.createElement('div');
  const del = Object.assign(document.createElement('button'), { type: 'button', textContent: t('library.delete') });
  del.setAttribute('aria-describedby', label.id);
  li.append(state, del, conf);
  const box = createConfirm(conf, {
    message: t('library.deleteMessage'), confirmLabel: t('library.deleteConfirm'), cancelLabel: t('library.cancel'),
    onCancel: () => del.focus(),
    onConfirm: async () => {
      try { await postJson(`${base}/delete`, {}); } catch (e) {
        if (e.status !== 404) throw new Error(t(e.code === 'drawing_in_progress' ? 'library.drawing' : 'err.generic'));
      }
      const next = li.nextElementSibling?.querySelector('a') ?? $('library-title');
      li.remove();
      next.focus();
      $('none').hidden = $('pictures').children.length > 0;
    },
  });
  del.addEventListener('click', () => box.open());
  const done = (st, text = '') => { li.dataset.thumb = st; state.textContent = text; };
  if (view.state !== 'ready') { done(view.state, t(`library.${view.state}`)); return li; }
  li.dataset.thumb = 'pending';
  li.load = () => queue.add(async () => {
    if (stale()) return;
    let r;
    try { r = await drawThumb(canvas, { base, record: p, dpr: window.devicePixelRatio || 1, t, locale }); } catch { r = { state: 'error' }; }
    if (r.state === 'drawn') { sharp.textContent = r.text; done('drawn'); } else done(r.state, t(`thumb.${r.state}`));
  });
  lazy.push(li);
  return li;
}

async function showImported(slug, stale) {
  const key = `calligram.imported.${slug}`;
  let seen = true;
  try { seen = localStorage.getItem(key) !== null; } catch { /* storage blocked: stay quiet */ }
  $('imported').hidden = true;
  if (seen) return;
  let o;
  try { o = await getJson(`/api/projects/${seg(slug)}/overview`); } catch { return; }
  if (stale() || !(o.replies > 0) || !o.since) return;
  $('imported').textContent = t('imported.line', { n: o.replies.toLocaleString(locale), date: new Date(o.since).toLocaleDateString(locale) });
  $('imported').hidden = false;
  try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
}

function wipeBox(slug) {
  const root = $('wipe');
  root.replaceChildren();
  const name = $('project').selectedOptions[0].textContent;
  createConfirm(root, {
    message: '', persistent: true, confirmLabel: t('danger.confirm'), cancelLabel: t('library.cancel'), expect: name, inputLabel: t('danger.typeName'),
    onConfirm: async () => {
      try { await postJson(`/api/projects/${seg(slug)}/wipe`, { confirm: name }); } catch (e) {
        throw new Error(t(e.code === 'confirm_mismatch' ? 'danger.mismatch' : e.code === 'busy' ? 'danger.busy' : 'err.generic'));
      }
      const next = new URLSearchParams(location.search);
      next.set('p', slug); next.set('wiped', '1');
      location.assign(`/?${next}`);
      await new Promise(() => {}); // the page is leaving: keep the box locked
    },
  }).open({ focus: false });
}

async function draw(slug) {
  const file = $('file').files[0];
  const phrase = file ? '' : $('phrase').value.trim();
  if (!canDraw({ hasFile: !!file, phrase, busy })) return;
  if (file && file.size > MAX_UPLOAD_BYTES) return notice(t('err.big'));
  const q = new URLSearchParams({ range: checked('range'), anchor: $('anchor').value });
  if (checked('style')) q.set('style', checked('style')); // "Default" sends no style
  busy = true;
  $('draw').disabled = true;
  $('draw').textContent = t('start.drawing');
  notice('');
  try {
    const rec = file ? await postImage(`/api/projects/${seg(slug)}/pictures?${q}`, file)
      : await postJson(`/api/projects/${seg(slug)}/drawings?${q}`, { phrase });
    const next = new URLSearchParams({ p: slug, i: rec.id });
    const keep = new URLSearchParams(location.search).get('q');
    if (keep !== null) next.set('q', keep);
    location.assign(`/picture?${next}`);
  } catch (err) {
    notice(t(file ? (err.code === 'bad_range' ? 'err.range' : err.code === 'empty' ? 'err.empty' : UPLOAD_ERROR[err.status] ?? 'err.generic') : drawErrorKey(err.code)));
    busy = false;
    $('draw').textContent = t('start.draw');
    sync();
  }
}

async function main() {
  applyStrings(document, t);
  document.documentElement.lang = locale;
  $('anchor').value = today();
  if (new URLSearchParams(location.search).get('wiped')) {
    notice(t('danger.done'));
    const q = new URLSearchParams(location.search); q.delete('wiped');
    history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
  }
  const projects = await getJson('/api/projects');
  if (projects.length === 0) { $('empty').hidden = false; return; }
  const select = $('project');
  select.replaceChildren(...projects.map((p) => Object.assign(document.createElement('option'), { value: p.slug, textContent: p.name })));
  const wanted = new URLSearchParams(location.search).get('p');
  if (projects.some((p) => p.slug === wanted)) select.value = wanted;
  await loadAi();
  // The last one touched wins: the other is cleared.
  $('file').addEventListener('change', () => { if ($('file').files.length) $('phrase').value = ''; sync(); });
  $('phrase').addEventListener('input', () => { if ($('phrase').value !== '') $('file').value = ''; sync(); });
  for (const r of document.querySelectorAll('input[name="range"]')) r.addEventListener('change', () => { $('anchor').disabled = checked('range') === 'all'; });
  select.addEventListener('change', () => loadProject(select.value).catch((e) => notice(t('err.generic') + ` (${e.code})`)));
  $('draw').addEventListener('click', () => draw(select.value));
  $('content').hidden = false;
  sync();
  await loadProject(select.value);
}

// Back/forward cache restores the page with the script state frozen mid-draw.
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  busy = false;
  $('draw').textContent = t('start.draw');
  sync();
});

main().then(() => { document.body.dataset.state = 'ready'; }, (e) => {
  document.body.dataset.state = `error:${e.code ?? 'unknown'}`;
  notice(t(e.status === 401 ? 'err.auth' : 'err.generic'));
});
