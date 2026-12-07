import { readdirSync, rmSync } from 'node:fs';
import { ensureDir, readJsonFile, writeJsonAtomic } from './fsutil.mjs';
import { PICTURE_ID, readPicture, isOngoing, rangeDays } from './pictures.mjs';
import { MAX_CHARS, loadCorpus, sessionMedian } from './corpus.mjs';
import { isRemoved, loadRemoved } from './removed.mjs';
import { readMemorySettings } from './memory-settings.mjs';
import { nextSteps } from './suggest.mjs';
import { localDay } from './archive.mjs';
import { buildTextIndex } from '../web/js/text.js';
import { sharpnessInfo } from '../web/js/sharpness.js';

const KEEP = 20;

const readOpened = (paths) => {
  const r = readJsonFile(paths.opened);
  const items = r.ok && r.value?.v === 1 && r.value.items && typeof r.value.items === 'object' ? r.value.items : {};
  return Object.entries(items).filter(([id, at]) => PICTURE_ID.test(id) && Number.isFinite(Date.parse(at)));
};

// Own file, own atomic write, no project lock: a lost update only forgets one open, which the next visit repeats.
export function noteOpened(paths, id, now) {
  try {
    if (!PICTURE_ID.test(id ?? '')) return;
    const items = [...readOpened(paths).filter(([k]) => k !== id), [id, now.toISOString()]]
      .sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).slice(0, KEEP);
    ensureDir(paths.state);
    writeJsonAtomic(paths.opened, { v: 1, items: Object.fromEntries(items) });
  } catch { /* a missed mark only delays a reminder */ }
}

export function pickOpened(paths, { today }) {
  const best = readOpened(paths).filter(([id]) => { const p = readPicture(paths, id); return p && isOngoing(p.range, today); })
    .sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0))[0];
  return best ? best[0] : null;
}

export function rangeName(range) {
  const r = rangeDays(range);
  if (range.kind === 'day') return `your picture for ${r.from}`;
  if (range.kind === 'week') return `your picture for the week of ${r.from}`;
  if (range.kind === 'month') return `your picture for ${r.from.slice(0, 7)}`;
  return 'your picture of the whole project';
}

function clear(paths) {
  let had = true;
  try { readdirSync(paths.state); had = readJsonFile(paths.reminder).code !== 'ENOENT'; } catch { had = false; }
  if (had) rmSync(paths.reminder, { force: true });
  return had ? 'cleared' : 'unchanged';
}

// maxChars exists for tests; the sweep never passes it.
export async function refreshReminder(paths, { now, tz, maxChars = MAX_CHARS }) {
  const s = readMemorySettings(paths);
  if (!s.ok) return 'skipped';
  if (!s.reminders) return clear(paths);
  const id = pickOpened(paths, { today: localDay(now.toISOString(), tz) });
  const removed = loadRemoved(paths);
  if (!id || !removed.ok) return clear(paths);
  const exclude = (b) => isRemoved(removed, b);
  const pic = readPicture(paths, id);
  if (!pic) return clear(paths); // vanished after pickOpened
  const range = pic.range;
  const corpus = loadCorpus(paths, range, { maxChars, exclude });
  if (!corpus.ok) return clear(paths);
  const n = buildTextIndex(corpus.blocks).n;
  const { level, missing, sessions } = sharpnessInfo(n, { ongoing: true, sessionMedian: sessionMedian(paths, { exclude }) });
  const open = nextSteps(paths, { now, tz })[0] ?? null;
  const next = { v: 1, picture: id, name: rangeName(range), level, n, missing, sessions, open };
  const old = readJsonFile(paths.reminder);
  if (old.ok && JSON.stringify({ ...old.value, at: undefined }) === JSON.stringify({ ...next, at: undefined })) return 'unchanged';
  ensureDir(paths.state);
  writeJsonAtomic(paths.reminder, { ...next, at: now.toISOString() });
  return 'written';
}
