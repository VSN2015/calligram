// The sharpness line and the sharpness ladder. The two helpers up top are pure; renderLadder is the only DOM code.
import { ladderModel } from './sharpness.js';
import { renderThumb, cycleSource } from './renderer.js';

export function sharpnessLine(info, t, locale) {
  const parts = [info.level === 0 ? t('sharpness.sketch') : t('picture.sharpness', { level: info.level })];
  if (info.missing !== null) parts.push(t('sharpness.missing', { n: info.missing.toLocaleString(locale), level: info.next }));
  else if (info.level === 7 && info.next === null) parts.push(t('sharpness.top'));
  if (info.sessions !== null) parts.push(info.sessions === 1 ? t('sharpness.session1') : t('sharpness.sessions', { n: info.sessions.toLocaleString(locale) }));
  return parts.join(' · ');
}

export const rungText = (rung, t) => ({
  title: t('picture.sharpness', { level: rung.level }),
  tag: rung.state === 'current' ? t('ladder.here') : rung.state === 'next' ? t('ladder.next') : '',
});

const W = 50, H = 31; // CSS pixels, the small size of the mockup
let gen = 0;

// Rebuilds the ladder inside root. Thumbnails draw one per tick so opening the page never freezes.
export function renderLadder(root, { n, index, sampler, style, aspect, t }) {
  const mine = ++gen;
  const m = ladderModel(n);
  const dpr = window.devicePixelRatio || 1;
  const track = document.createElement('div'), fill = document.createElement('div'), knob = document.createElement('b');
  track.className = 'track';
  fill.style.height = `${m.fill * 100}%`; // fill jumps when a rung appears: no transition on purpose
  knob.style.bottom = `${m.fill * 100}%`;
  track.append(fill, knob);
  const list = document.createElement('ol');
  list.className = 'rungs';
  const jobs = [];
  for (const r of m.rungs) {
    const x = rungText(r, t), li = document.createElement('li'), label = document.createElement('strong');
    li.className = `rung ${r.state}`;
    label.textContent = x.title;
    li.append(label);
    if (x.tag) { const em = document.createElement('em'); em.textContent = x.tag; li.append(em); }
    if (r.thumb) {
      const c = document.createElement('canvas');
      c.className = 'thumb';
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      c.style.width = `${W}px`; c.style.height = `${H}px`;
      li.append(c);
      jobs.push(() => renderThumb(c, { source: cycleSource(index, r.cap, aspect), sampler, style }));
    }
    list.append(li);
  }
  root.replaceChildren(track, list);
  root.dataset.drawn = '0';
  const next = (i) => setTimeout(() => {
    if (mine !== gen || i >= jobs.length) return;
    jobs[i]();
    root.dataset.drawn = String(i + 1);
    next(i + 1);
  }, 0);
  next(0);
}
