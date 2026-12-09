import { applyStrings, makeT, pickLocale } from './strings.js';
import { getJson, getBlob, postJson, postImage, MAX_UPLOAD_BYTES } from './api.js';
import { subjectView, polling, actionErrorKey, failureKey, minutes, pollMissAllowed } from './phrase.js';
import { buildTextIndex, groupReplies } from './text.js';
import { loadImage, makeScene } from './scene.js';
import { createRenderer } from './renderer.js';
import { sharpnessInfo, rightColumnFor } from './sharpness.js';
import { sharpnessLine, renderLadder } from './ladder.js';
import { buildSearchIndex, findMatches, toCellRanges } from './search.js';
import { stepIndex, isBlank, queryFromSearch, highlightsFor, countText, goTo, applyGo, DEBOUNCE_MS } from './find.js';
import { warningText } from './warn.js';
import { exportPng, exportName, downloadBlob, localDay } from './export.js';
import { createConfirm } from './confirm.js';
import { readEmbedded, liveSource, embeddedSource } from './source.js';
import { STAMP_POLL_MS, isIdle, updateAction } from './live.js';
import { nextStepPrompt, shouldAskSteps } from './steps.js';
import { replyView, keyAtPoint, hintText, deleteBodyFor, deleteErrorKey, DEFAULT_STYLE } from './reply.js';

const locale = pickLocale(navigator.languages);
const t = makeT(locale);
const $ = (id) => document.getElementById(id);
const seg = encodeURIComponent;
const RANGE = { day: 'range.day', week: 'range.week', month: 'range.month', all: 'range.all' };
const FRAME_WAIT_MS = 100, CLICK_PX = 4, PING_MS = 10000, POLL_MS = 2000, STEP = 1.25, PAN = 60;

const params = new URLSearchParams(location.search);
const slug = params.get('p'), id = params.get('i');
const base = `/api/projects/${seg(slug)}/pictures/${seg(id)}`;
const embedded = readEmbedded(document); // present only inside an exported file: then nothing is fetched
const source = embedded ? embeddedSource(embedded) : liveSource(base);

const say = (msg) => { $('message').textContent = msg; $('message').hidden = !msg; };
const stop = (state, msg, back = false) => {
  document.body.dataset.state = state;
  say(msg);
  $('stage').hidden = true;
  $('back2').hidden = !back;
  $('styles').hidden = $('zoom').hidden = true;
};
const rangeText = (range) => `${t(RANGE[range.kind])}${range.anchor ? ` · ${range.anchor}` : ''}`;
const phraseTail = (record) => (record.subject?.phrase ? ` · “${record.subject.phrase}”` : ''); // textContent only
const failure = (e) => stop(`error:${e.code ?? 'unknown'}`, t(e.status === 401 ? 'err.auth' : e.code === 'removed_unreadable' ? 'picture.removed' : 'err.generic'));

async function showStatus() {
  try {
    const s = await getJson(`/api/projects/${seg(slug)}/status`);
    const warning = warningText(s, t);
    $('warning').textContent = warning;
    $('warning').hidden = warning === '';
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shown = () => new Promise((r) => { const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); r(); } }; document.addEventListener('visibilitychange', f); });

// Recovery controls (retry, replacement image) for a failed drawing; each guarded against a second press.
let acting = false;
const oops = (msg) => { $('action-error').textContent = msg; $('action-error').hidden = !msg; };
async function act(work, kind) {
  if (acting) return;
  acting = true; oops('');
  $('retry').disabled = $('alt').disabled = true;
  try { await work(); location.reload(); } catch (e) { oops(t(actionErrorKey(e, kind))); acting = false; $('retry').disabled = $('alt').disabled = false; }
}
function wireRecovery() {
  $('retry').addEventListener('click', () => act(() => postJson(`${base}/retry`, {}), 'retry'));
  $('alt').addEventListener('change', () => {
    const file = $('alt').files[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) { $('alt').value = ''; return oops(t('err.big')); }
    act(() => postImage(`${base}/subject`, file), 'upload');
  });
  addEventListener('pageshow', (e) => { if (e.persisted) { acting = false; $('retry').disabled = $('alt').disabled = false; $('alt').value = ''; } });
}

// Polls the record while Claude draws (one sequential loop: no overlap, no stale answers). Pauses while the page is hidden.
async function untilSettled(record) {
  let view = subjectView(record), misses = 0;
  while (polling(view)) {
    await sleep(POLL_MS);
    if (document.hidden) await shown();
    try { record = await getJson(base); misses = 0; } catch (e) { if (!pollMissAllowed(misses, e)) throw e; misses++; continue; }
    view = subjectView(record);
  }
  return { record, view };
}

async function main() {
  applyStrings(document, t);
  document.documentElement.lang = locale;
  $('stopped').textContent = t('picture.stopped');
  let status = Promise.resolve();
  if (source.live) {
    if (!slug || !id) return stop('error:bad_link', t('err.generic'), true);
    $('back').setAttribute('href', `/?p=${seg(slug)}`);
    $('back2').firstElementChild.setAttribute('href', `/?p=${seg(slug)}`);
    watchWorker();
    wireRecovery();
    status = showStatus();
  } else {
    document.body.dataset.mode = 'export';
    $('exported-line').textContent = t('export.line', { date: localDay(source.exportedAt), version: source.version });
    $('exported-line').hidden = false;
  }

  let record;
  try { record = await source.record(); } catch (e) { await status; return failure(e); }
  let view = subjectView(record);
  if (polling(view)) {
    $('title').textContent = rangeText(record.range) + phraseTail(record);
    let wait = t('picture.drawingShort');
    try { wait = t('picture.drawing', { minutes: minutes((await getJson('/api/ai')).timeoutMs) }); } catch { /* the short text is still true */ }
    stop('drawing', wait);
    ({ record, view } = await untilSettled(record).catch((e) => { failure(e); return { view: { state: 'error' } }; }));
  }
  if (view.state === 'error') return;
  if (view.state === 'failed') {
    await status;
    stop('failed', t(failureKey(view.code)));
    document.body.dataset.error = view.code;
    $('title').textContent = rangeText(record.range) + phraseTail(record);
    $('retry').hidden = !view.canRetry;
    $('alt-row').hidden = !view.canReplace;
    return;
  }

  const stamp0 = source.live ? await getJson(`/api/projects/${seg(slug)}/stamp`).then((r) => r.stamp, () => null) : null; // before /data: a change in between is not missed
  let data;
  try { data = await source.data(); } catch (e) {
    await status;
    if (e.code === 'too_big') return stop('too_big', t('picture.tooBig'), true); // e.chars is only a lower bound: never shown
    return failure(e);
  }
  const range = data.picture.range;
  $('title').textContent = `${data.project.name} · ${rangeText(range)}${phraseTail(record)}`;
  const index = buildTextIndex(data.blocks);
  if (data.blocks.length === 0 || index.n === 0) {
    await status;
    stop('empty', t('picture.empty'), true);
    if (source.live && data.ongoing) watchStamp(stamp0, () => true); // nothing on screen to lose: new text fills the picture in
    return;
  }

  const img = await loadImage(source.imageUrl);
  if (!img) { await status; return stop('no_image', t('picture.noImage'), true); }

  let scene;
  try { scene = makeScene(index, img); } catch { await status; return stop('canvas_blocked', t('picture.canvasBlocked'), true); }
  const { sampler, layout } = scene;
  const groups = groupReplies(data.blocks);
  const canvas = $('picture');
  let style = data.picture.style ?? DEFAULT_STYLE;
  const renderer = createRenderer({ canvas, source: layout, sampler, style });
  const info = sharpnessInfo(index.n, { ongoing: data.ongoing, sessionMedian: data.sessionMedian });
  document.body.dataset.level = String(info.level);
  $('sharpness-line').textContent = sharpnessLine(info, t, locale);
  const drawLadder = () => renderLadder($('ladder'), { n: index.n, index, sampler, style, aspect: sampler.aspect, t });

  renderer.onChange = () => {
    const text = hintText(renderer.info().hint, t);
    if ($('hint').textContent !== text) $('hint').textContent = text; // aria-live: write only on change
  };

  // Paint style: not saved, so reopening follows the picture record again
  const buttons = [...document.querySelectorAll('#styles button')];
  const press = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === style)));
  for (const b of buttons) b.addEventListener('click', () => { style = b.dataset.style; renderer.setStyle(style); press(); drawLadder(); });
  press();

  // Reading a reply: untrusted text goes in through textContent only
  let selected = null, replyCells = null, cells = null, cur = -1;
  // One place sets highlights so a reply and search matches coexist (the renderer ranks current > match > reply)
  const paint = () => renderer.setHighlights({ reply: replyCells, ...highlightsFor(cells, cur) });
  const select = (key) => {
    selected = key;
    delBox?.close(); $('delete-reply').disabled = false; // a box opened for another reply must not act on this one
    const column = rightColumnFor(selected);
    $('panel').hidden = column !== 'panel';
    $('ladder').hidden = column !== 'ladder';
    if (!selected) { replyCells = null; return paint(); }
    const v = replyView(data.blocks, groups, index, layout, selected, locale, t);
    $('meta').textContent = v.meta;
    $('reply').textContent = v.text;
    $('reply').scrollTop = 0;
    replyCells = v.cells;
    paint();
  };
  $('panel-close').addEventListener('click', () => { select(null); canvas.focus(); });
  const delBox = !source.live ? null : createConfirm($('delete-box'), { // an exported file never wires a delete
    message: t('reply.deleteMessage'), confirmLabel: t('reply.deleteConfirm'), cancelLabel: t('library.cancel'),
    onCancel: () => { $('delete-reply').disabled = false; $('delete-reply').focus(); },
    onConfirm: async () => {
      const body = deleteBodyFor(data.blocks, groups, selected);
      if (!body) return location.reload();
      try { await postJson(`/api/projects/${seg(slug)}/replies/delete`, body); } catch (e) {
        if (e.code === 'not_found') return location.reload(); // already gone
        throw new Error(t(deleteErrorKey(e)));
      }
      location.reload();
    },
  });
  if (delBox) $('delete-reply').addEventListener('click', () => { $('delete-reply').disabled = true; delBox.open(); });
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const clickAt = (x, y) => { const k = keyAtPoint(renderer, layout, index, groups, x, y); if (k !== null) select(k); }; // empty cell or outside: unchanged

  // Pointer: a drag pans; a press that moves under 4 px is a click
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture?.(e.pointerId); });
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
  const exportBtn = $('export-png');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true; oops('');
    try { downloadBlob(await exportPng({ layout, sampler, style }), exportName(range, 'png')); } catch { oops(t('picture.pngFailed')); }
    exportBtn.disabled = false;
  });
  if (source.live) {
    const warnBox = createConfirm($('export-warning'), {
      message: t('export.warning'), confirmLabel: t('export.confirm'), cancelLabel: t('library.cancel'),
      onCancel: () => { $('export-html').disabled = false; $('export-html').focus(); },
      onConfirm: async () => {
        try { downloadBlob(await getBlob(`${base}/export.html`), exportName(range, 'html')); } catch (e) {
          throw new Error(t(e.status === 413 ? 'export.tooBig' : e.status === 503 ? 'reply.err.busy' : 'err.generic'));
        }
        $('export-html').disabled = false;
      },
    });
    $('export-html').addEventListener('click', () => { $('export-html').disabled = true; warnBox.open(); });
  }
  const KEYS = {
    '+': actions.zoomIn, '=': actions.zoomIn, '-': actions.zoomOut, 0: actions.fit,
    Enter: () => clickAt(...mid()), ' ': () => clickAt(...mid()),
    ArrowLeft: () => renderer.panBy(PAN, 0), ArrowRight: () => renderer.panBy(-PAN, 0), ArrowUp: () => renderer.panBy(0, PAN), ArrowDown: () => renderer.panBy(0, -PAN),
  };
  canvas.addEventListener('keydown', (e) => { const f = KEYS[e.key]; if (f && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); f(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected && e.target !== $('query')) select(null); });

  // Search: the index folds lazily on the first query; older results are dropped
  const si = buildSearchIndex(index);
  const input = $('query'), prev = $('find-prev'), next = $('find-next');
  let seq = 0, timer = null, folded = false;
  const show = (msg, n) => { $('find-count').textContent = msg; document.body.dataset.matches = String(n); prev.disabled = next.disabled = n === 0; };
  const go = (dir) => { const g = goTo(cells, cur, dir); cur = g.cur; applyGo(renderer, replyCells, g); };
  // Resolves when this query's results are shown (or dropped as stale).
  // shortcut: the first search still blocks ~2 s at 10M; the follow-up moves the fold to a Web Worker (R6).
  const search = (q) => new Promise((done) => {
    const mine = ++seq;
    if (source.live) { const u = new URL(location.href); if (isBlank(q)) u.searchParams.delete('q'); else u.searchParams.set('q', q); history.replaceState(null, '', u); } // a reload keeps the current search
    if (isBlank(q)) { cells = null; cur = -1; paint(); show('', 0); return done(); }
    if (!folded) $('find-count').textContent = t('find.searching'); // only the slow first fold; later searches would just chatter in the live region
    const run = () => {
      if (mine !== seq) return done();
      try { // a throw must still settle the promise, or the page never reaches ready
        const r = findMatches(si, q);
        folded = true;
        cells = toCellRanges(layout, r.ranges);
        cur = -1;
        paint();
        show(countText(r.ranges.length, r.truncated, t), r.ranges.length);
      } catch { show(t('err.generic'), 0); } finally { done(); }
    };
    // Yield past a frame so "Searching…" paints before the fold; a hidden tab or a headless window runs no frames, so a short timer also ends the wait.
    if (folded) run(); else new Promise((go) => { requestAnimationFrame(go); setTimeout(go, FRAME_WAIT_MS); }).then(() => setTimeout(run, 0));
  });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { timer = null; search(input.value); }, DEBOUNCE_MS); });
  input.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const dir = e.shiftKey ? -1 : 1;
    if (timer !== null) { clearTimeout(timer); timer = null; await search(input.value); } // Enter during the debounce: search now, then walk the new results
    go(dir);
  });
  next.addEventListener('click', () => go(1));
  prev.addEventListener('click', () => go(-1));
  input.disabled = false;
  show('', 0);
  const q0 = queryFromSearch(location.search);
  let firstSearch = null;
  if (q0) { input.value = q0; document.body.dataset.query = q0; firstSearch = search(q0); }

  $('stage').hidden = false;
  select(null);
  drawLadder();
  renderer.resize();
  new ResizeObserver(() => renderer.resize()).observe(canvas); // resize() ignores a zero-size canvas
  await status;
  await firstSearch; // ready means the ?q= result is on the page, not still "Searching…"
  exportBtn.hidden = false; // revealed last, so a throw above never leaves export buttons beside an error
  if (source.live) $('export-html').hidden = false;
  document.body.dataset.state = 'ready';
  say('');
  if (source.live && data.ongoing) postJson(`${base}/opened`, {}).catch(() => {}); // once, after ready; the reminder is optional
  if (shouldAskSteps({ ongoing: data.ongoing, live: source.live })) showSteps(); // once, after ready; no await: it never delays the stamp watch
  if (source.live && data.ongoing) watchStamp(stamp0, () => isIdle({ scale: renderer.info().scale, selected, query: input.value, inputFocused: /^(input|textarea|select)$/i.test(document.activeElement?.tagName ?? ''),
    dialogOpen: !$('export-warning').hidden || !$('delete-box').hidden || exportBtn.disabled || $('export-html').disabled }));
}

// Open items of the newest summary, each with a button that copies a prompt; any failure leaves the panel hidden.
async function showSteps() {
  let items;
  try { items = (await getJson(`/api/projects/${seg(slug)}/next-steps`)).items; } catch { return; }
  if (!Array.isArray(items) || items.length === 0) return;
  const list = $('steps');
  for (const item of items) {
    const li = document.createElement('li'), text = document.createElement('span'), btn = document.createElement('button');
    text.textContent = item; // model-written: text only
    btn.type = 'button'; btn.textContent = t('steps.copy');
    btn.addEventListener('click', async () => {
      const prompt = nextStepPrompt(item, locale);
      list.querySelectorAll('code').forEach((c) => c.remove());
      try { await navigator.clipboard.writeText(prompt); $('steps-status').textContent = t('steps.copied'); } catch {
        const code = document.createElement('code');
        code.textContent = prompt;
        li.append(code);
        $('steps-status').textContent = t('steps.manual');
      }
    });
    li.append(text, ' ', btn);
    list.append(li);
  }
  $('next-steps').hidden = false;
}

// Sequential poll of the reply stamp while the picture is ongoing; a change reloads when the reader is idle, else offers a button.
async function watchStamp(last, idle) {
  const loaded = Date.now();
  $('live').hidden = false;
  while (true) {
    await sleep(STAMP_POLL_MS);
    if (document.hidden) await shown();
    let now;
    try { now = (await getJson(`/api/projects/${seg(slug)}/stamp`)).stamp; } catch { continue; }
    if (last === null) { last = now; continue; }
    const act = updateAction({ changed: now !== last, idle: idle(), sinceLoadMs: Date.now() - loaded });
    if (act === 'reload') return location.reload();
    if (act === 'offer') {
      $('live').hidden = true;
      $('update-offer').hidden = false;
      $('update-btn').addEventListener('click', () => location.reload());
      return;
    }
  }
}

main().catch(failure);
