import { applyStrings, makeT, pickLocale } from './strings.js';
import { getJson, postImage, postJson, MAX_UPLOAD_BYTES } from './api.js';
import { phraseState, aiReasonKey, drawErrorKey, canDraw, minutes } from './phrase.js';
import { warningText } from './warn.js';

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
  list.replaceChildren(...pictures.map((p) => {
    const a = document.createElement('a');
    a.setAttribute('href', `/picture?p=${seg(slug)}&i=${seg(p.id)}`);
    a.textContent = `${t(RANGE[p.range.kind])}${p.range.anchor ? ` · ${p.range.anchor}` : ''}`;
    const li = document.createElement('li');
    li.append(a, ` — ${t('start.created', { when: new Date(p.created).toLocaleString(locale) })}`);
    if (p.subject?.phrase) li.append(` — “${p.subject.phrase}”`); // text node, never markup
    return li;
  }));
  $('none').hidden = pictures.length > 0;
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
