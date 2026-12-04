import { applyStrings, makeT, pickLocale } from './strings.js';
import { getJson, postImage } from './api.js';

const locale = pickLocale(navigator.languages);
const t = makeT(locale);
const $ = (id) => document.getElementById(id);
const checked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const RANGE = { day: 'range.day', week: 'range.week', month: 'range.month', all: 'range.all' };
const UPLOAD_ERROR = { 413: 'err.big', 415: 'err.type' };
const seg = encodeURIComponent;

const notice = (msg) => { $('notice').textContent = msg; $('notice').hidden = !msg; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function loadProject(slug) {
  const [status, pictures] = await Promise.all([getJson(`/api/projects/${seg(slug)}/status`), getJson(`/api/projects/${seg(slug)}/pictures`)]);
  const reasons = [...status.blocked, ...(status.health?.status === 'degraded' && status.health.reason ? [status.health.reason] : [])];
  const degraded = status.blocked.length > 0 || status.health?.status === 'degraded';
  notice(degraded ? `${t('warn.notSaving')}: ${reasons.join(', ') || 'degraded'}` : '');
  const list = $('pictures');
  list.replaceChildren(...pictures.map((p) => {
    const a = document.createElement('a');
    a.setAttribute('href', `/picture?p=${seg(slug)}&i=${seg(p.id)}`);
    a.textContent = `${t(RANGE[p.range.kind])}${p.range.anchor ? ` · ${p.range.anchor}` : ''}`;
    const li = document.createElement('li');
    li.append(a, ` — ${t('start.created', { when: new Date(p.created).toLocaleString(locale) })}`);
    return li;
  }));
  $('none').hidden = pictures.length > 0;
}

async function draw(slug) {
  const q = new URLSearchParams({ range: checked('range'), anchor: $('anchor').value });
  if (checked('style')) q.set('style', checked('style')); // "Default" sends no style
  $('draw').disabled = true;
  notice('');
  try {
    const rec = await postImage(`/api/projects/${seg(slug)}/pictures?${q}`, $('file').files[0]);
    const next = new URLSearchParams({ p: slug, i: rec.id });
    const keep = new URLSearchParams(location.search).get('q');
    if (keep !== null) next.set('q', keep);
    location.assign(`/picture?${next}`);
  } catch (err) {
    notice(t(err.code === 'bad_range' ? 'err.range' : UPLOAD_ERROR[err.status] ?? 'err.generic'));
    $('draw').disabled = false;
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
  const sync = () => { $('draw').disabled = $('file').files.length === 0; };
  $('file').addEventListener('change', sync);
  for (const r of document.querySelectorAll('input[name="range"]')) r.addEventListener('change', () => { $('anchor').disabled = checked('range') === 'all'; });
  select.addEventListener('change', () => loadProject(select.value).catch((e) => notice(t('err.generic') + ` (${e.code})`)));
  $('draw').addEventListener('click', () => draw(select.value));
  $('content').hidden = false;
  await loadProject(select.value);
}

main().then(() => { document.body.dataset.state = 'ready'; }, (e) => { document.body.dataset.state = `error:${e.code ?? 'unknown'}`; });
