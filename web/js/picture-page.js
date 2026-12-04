import { applyStrings, makeT, pickLocale } from './strings.js';
import { getJson } from './api.js';
import { buildTextIndex, layoutText, groupReplies } from './text.js';
import { gridFor } from './grid.js';
import { createSampler } from './sampler.js';
import { createRenderer } from './renderer.js';
import { toCellRanges } from './search.js';
import { sharpnessInfo, rightColumnFor } from './sharpness.js';

const locale = pickLocale(navigator.languages);
const t = makeT(locale);
const $ = (id) => document.getElementById(id);
const seg = encodeURIComponent;
const RANGE = { day: 'range.day', week: 'range.week', month: 'range.month', all: 'range.all' };
const CLICK_PX = 4, PING_MS = 10000, STEP = 1.25, PAN = 60;
const DEFAULT_STYLE = 'glow'; // equals DEFAULT_STYLE in lib/pictures.mjs; the record normally carries its own style

const params = new URLSearchParams(location.search);
const slug = params.get('p'), id = params.get('i');
const base = `/api/projects/${seg(slug)}/pictures/${seg(id)}`;

const say = (msg) => { $('message').textContent = msg; $('message').hidden = !msg; };
const stop = (state, msg, back = false) => {
  document.body.dataset.state = state;
  say(msg);
  $('stage').hidden = true;
  $('back2').hidden = !back;
};
const failure = (e) => stop(`error:${e.code ?? 'unknown'}`, t(e.status === 401 ? 'err.auth' : 'err.generic'));

async function showStatus() {
  try {
    const s = await getJson(`/api/projects/${seg(slug)}/status`);
    const reasons = [...s.blocked, ...(s.health?.status === 'degraded' && s.health.reason ? [s.health.reason] : [])];
    if (s.blocked.length > 0 || s.health?.status === 'degraded') {
      $('notice').textContent = `${t('warn.notSaving')}: ${reasons.join(', ') || t('warn.degraded')}`;
      $('notice').hidden = false;
    }
  } catch { /* the page itself reports failures; a missing banner is not one */ }
}

function watchWorker() {
  let misses = 0;
  setInterval(async () => {
    let ok = true;
    try { await getJson('/api/ping'); } catch { ok = false; }
    misses = ok ? 0 : misses + 1;
    $('stopped').hidden = misses < 2; // two failures in a row
  }, PING_MS);
}

const loadImage = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
  img.onerror = () => resolve(null);
  img.src = src;
});

async function main() {
  applyStrings(document, t);
  document.documentElement.lang = locale;
  $('stopped').textContent = t('picture.stopped');
  if (!slug || !id) return stop('error:bad_link', t('err.generic'), true);
  $('back').setAttribute('href', `/?p=${seg(slug)}`);
  $('back2').firstElementChild.setAttribute('href', `/?p=${seg(slug)}`);
  watchWorker();
  const status = showStatus();

  let data;
  try { data = await getJson(`${base}/data`); } catch (e) {
    await status;
    if (e.code === 'too_big') return stop('too_big', t('picture.tooBig'), true); // e.chars is only a lower bound: never shown
    return failure(e);
  }
  const range = data.picture.range;
  $('title').textContent = `${data.project.name} · ${t(RANGE[range.kind])}${range.anchor ? ` · ${range.anchor}` : ''}`;
  const index = buildTextIndex(data.blocks);
  if (data.blocks.length === 0 || index.n === 0) { await status; return stop('empty', t('picture.empty'), true); }

  const img = await loadImage(`${base}/subject`);
  if (!img) { await status; return stop('no_image', t('picture.noImage'), true); }

  const sampler = createSampler(img, img.naturalWidth, img.naturalHeight);
  const layout = layoutText(index, gridFor(index.cellsNeeded, sampler.aspect).cols);
  const groups = groupReplies(data.blocks);
  const canvas = $('picture');
  let style = data.picture.style ?? DEFAULT_STYLE;
  const renderer = createRenderer({ canvas, source: layout, sampler, style });
  const info = sharpnessInfo(index.n, { ongoing: data.ongoing, sessionMedian: data.sessionMedian });
  document.body.dataset.level = String(info.level);
  $('sharpness').textContent = t('picture.sharpness', { level: info.level });

  renderer.onChange = () => {
    const h = renderer.info().hint;
    $('hint').textContent = h?.kind === 'represent' ? t('picture.hint.represent', { n: h.perBlock }) : h?.kind === 'almost' ? t('picture.hint.almost') : '';
  };

  // Paint style: not saved, so reopening follows the picture record again
  const buttons = [...document.querySelectorAll('#styles button')];
  const press = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === style)));
  for (const b of buttons) b.addEventListener('click', () => { style = b.dataset.style; renderer.setStyle(style); press(); });
  press();

  // Reading a reply: untrusted text goes in through textContent only
  let selected = null;
  const select = (key) => {
    selected = key;
    const column = rightColumnFor(selected);
    $('panel').hidden = column !== 'panel';
    $('ladder').hidden = column !== 'ladder';
    if (!selected) return renderer.setHighlights({ reply: null, matches: null, current: null });
    const blocks = groups.blocksOf(selected);
    const first = data.blocks[blocks[0]];
    $('meta').textContent = `${new Date(first.ts).toLocaleString(locale)} · ${t('picture.session', { id: String(first.session ?? '').slice(0, 8) })}`;
    $('reply').textContent = blocks.map((b) => data.blocks[b].text).join('\n\n');
    const ranges = blocks.map((b) => index.blockRange(b)).filter(Boolean); // ascending, as the range set needs
    renderer.setHighlights({ reply: ranges.length ? toCellRanges(layout, ranges) : null, matches: null, current: null });
  };
  $('panel-close').addEventListener('click', () => select(null));
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const clickAt = (x, y) => {
    const cell = renderer.cellAt(x, y);
    if (cell < 0 || cell >= layout.cols * layout.rows) return;
    const g = layout.graphemeAtCell(cell);
    const b = g < 0 ? -1 : index.blockOf(g);
    if (b >= 0) select(groups.keyOf(b)); // an empty cell or the area outside keeps things as they are
  };

  // Pointer: a drag pans; a press that moves under 4 px is a click
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture?.(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX; drag.y = e.clientY;
    renderer.panBy(dx, dy);
  });
  const release = (e) => { if (drag && e.type === 'pointerup' && drag.moved < CLICK_PX) clickAt(...local(e)); drag = null; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); renderer.zoomBy(x, y, Math.exp(-e.deltaY * 0.002)); }, { passive: false });
  canvas.addEventListener('dblclick', (e) => { const [x, y] = local(e); renderer.zoomToReading(x, y); });

  // Buttons and keys
  const mid = () => [canvas.clientWidth / 2, canvas.clientHeight / 2];
  const actions = {
    zoomIn: () => renderer.zoomBy(...mid(), STEP), zoomOut: () => renderer.zoomBy(...mid(), 1 / STEP),
    fit: () => renderer.fit(), reading: () => renderer.zoomToReading(),
  };
  $('zoom-in').addEventListener('click', actions.zoomIn);
  $('zoom-out').addEventListener('click', actions.zoomOut);
  $('zoom-fit').addEventListener('click', actions.fit);
  $('zoom-read').addEventListener('click', actions.reading);
  const KEYS = {
    '+': actions.zoomIn, '=': actions.zoomIn, '-': actions.zoomOut, 0: actions.fit,
    ArrowLeft: () => renderer.panBy(PAN, 0), ArrowRight: () => renderer.panBy(-PAN, 0), ArrowUp: () => renderer.panBy(0, PAN), ArrowDown: () => renderer.panBy(0, -PAN),
  };
  canvas.addEventListener('keydown', (e) => { const f = KEYS[e.key]; if (f && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); f(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected) select(null); });

  $('stage').hidden = false;
  select(null);
  renderer.resize();
  new ResizeObserver(() => renderer.resize()).observe(canvas); // resize() ignores a zero-size canvas
  await status;
  document.body.dataset.state = 'ready';
  say('');
}

main().catch(failure);
