import { writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ensureDir, readJsonFile, writeJsonAtomic, writeJsonExclusive, writeTextAtomic } from './fsutil.mjs';

export const RANGE_KINDS = ['day', 'week', 'month', 'all'];
export const STYLES = ['glow', 'fill', 'paper'];
export const DEFAULT_STYLE = 'glow'; // PENDING the user's choice of default paint style
export const PICTURE_ID = /^p-\d{8}-\d{6}-[a-z0-9]{4}$/;

const pad = (n, w = 2) => String(n).padStart(w, '0');
const fmt = (ms) => { const d = new Date(ms); return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

function parseDay(s) {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const t = new Date(ms);
  // Date.UTC rolls 02-30 over to March; a day that does not read back the same is not real.
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? { y, mo, d, ms } : null;
}

export function rangeDays(range) {
  if (!range || !RANGE_KINDS.includes(range.kind)) return null;
  if (range.kind === 'all') return { from: null, to: null };
  const a = parseDay(range.anchor);
  if (!a) return null;
  if (range.kind === 'day') return { from: range.anchor, to: range.anchor };
  if (range.kind === 'week') {
    const back = (new Date(a.ms).getUTCDay() + 6) % 7; // Monday = 0
    return { from: fmt(a.ms - back * 86400000), to: fmt(a.ms + (6 - back) * 86400000) };
  }
  return { from: fmt(Date.UTC(a.y, a.mo - 1, 1)), to: fmt(Date.UTC(a.y, a.mo, 0)) };
}

export function isOngoing(range, today) {
  const r = rangeDays(range);
  if (!r) return false;
  return r.to === null || (today >= r.from && today <= r.to);
}

export const newPictureId = (now) =>
  `p-${pad(now.getFullYear(), 4)}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${randomBytes(3).toString('hex').slice(0, 4)}`;

const fail = (code) => Object.assign(new Error(code), { code });

export const MAX_PHRASE_CHARS = 200;
export const SUBJECT_STATUSES = ['drawing', 'ready', 'failed'];
const ERROR_CODE = /^[a-z_]{1,30}$/;

export function cleanPhrase(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.toWellFormed().replace(/\s+/g, ' ').replace(/[\p{Cc}<>]/gu, '').replace(/\s+/g, ' ').trim();
  return s === '' || Array.from(s).length > MAX_PHRASE_CHARS ? null : s;
}

// Validates range and style, then claims a fresh id by writing the record (and the image, when there is one).
function insertRecord(paths, { range, style, now }, subjectFor, image) {
  if (!rangeDays(range)) throw fail('bad_range');
  if (!STYLES.includes(style)) throw fail('bad_style');
  ensureDir(paths.subjects);
  ensureDir(paths.pictures);
  for (let tries = 0; tries < 5; tries++) {
    const id = newPictureId(now);
    const subject = subjectFor(id);
    const imagePath = image && join(paths.dir, subject.file);
    const record = {
      v: 1, id, range: range.kind === 'all' ? { kind: 'all' } : { kind: range.kind, anchor: range.anchor },
      style, subject, created: now.toISOString(),
    };
    if (image) {
      try {
        writeFileSync(imagePath, image.bytes, { mode: 0o600, flag: 'wx' });
      } catch (e) { if (e?.code === 'EEXIST') continue; throw e; }
    }
    try {
      if (writeJsonExclusive(join(paths.pictures, `${id}.json`), record)) return record;
    } catch (e) { if (image) rmSync(imagePath, { force: true }); throw e; }
    if (image) rmSync(imagePath, { force: true });
  }
  throw fail('id_collision');
}

export function createPicture(paths, { range, style, image, now = new Date() }) {
  if (!/^(png|jpg|webp|gif)$/.test(image?.ext)) throw fail('bad_image');
  return insertRecord(paths, { range, style, now }, (id) => ({ file: `subjects/${id}.${image.ext}` }), image);
}

export function createDrawing(paths, { range, style, phrase, now = new Date() }) {
  if (typeof phrase !== 'string' || phrase !== cleanPhrase(phrase)) throw fail('bad_phrase');
  return insertRecord(paths, { range, style, now }, (id) =>
    ({ kind: 'phrase', phrase, file: `subjects/${id}.svg`, status: 'drawing' }));
}

export function readPicture(paths, id) {
  if (!PICTURE_ID.test(id ?? '')) return null;
  const r = readJsonFile(join(paths.pictures, `${id}.json`));
  if (!r.ok || !r.value || r.value.v !== 1 || r.value.id !== id) return null;
  const { kind, file, phrase, status, error } = r.value.subject ?? {};
  if (typeof file !== 'string') return null;
  if (kind === undefined || kind === 'upload') {
    if (!new RegExp(`^subjects/${id}\\.(png|jpg|webp|gif)$`).test(file)) return null;
  } else if (kind === 'phrase') {
    if (typeof phrase !== 'string' || phrase !== cleanPhrase(phrase) || !SUBJECT_STATUSES.includes(status) || file !== `subjects/${id}.svg`) return null;
    if (error !== undefined && (status !== 'failed' || typeof error !== 'string' || !ERROR_CODE.test(error))) return null;
  } else return null;
  return r.value;
}

// Moves a phrase record from one status to another; null when it is not in `from`.
function transition(paths, id, from, change) {
  const rec = readPicture(paths, id);
  if (rec?.subject.kind !== 'phrase' || rec.subject.status !== from) return null;
  const next = { ...rec, subject: change(rec.subject) };
  writeJsonAtomic(join(paths.pictures, `${id}.json`), next);
  return next;
}

export function finishDrawing(paths, id, svg) {
  const rec = readPicture(paths, id);
  if (rec?.subject.kind !== 'phrase' || rec.subject.status !== 'drawing') return null;
  writeTextAtomic(join(paths.dir, rec.subject.file), svg); // the picture first, so a ready record never lacks it
  return transition(paths, id, 'drawing', (s) => ({ ...s, status: 'ready' }));
}

export function failDrawing(paths, id, code) {
  if (typeof code !== 'string' || !ERROR_CODE.test(code)) throw fail('bad_code');
  return transition(paths, id, 'drawing', (s) => ({ ...s, status: 'failed', error: code }));
}

export function restartDrawing(paths, id) {
  return transition(paths, id, 'failed', ({ error, ...s }) => {
    rmSync(join(paths.dir, s.file), { force: true });
    return { ...s, status: 'drawing' };
  });
}

export function attachUpload(paths, id, image) {
  if (!/^(png|jpg|webp|gif)$/.test(image?.ext)) throw fail('bad_image');
  return transition(paths, id, 'failed', (s) => {
    const file = `subjects/${id}.${image.ext}`;
    writeFileSync(join(paths.dir, file), image.bytes, { mode: 0o600 });
    rmSync(join(paths.dir, s.file), { force: true });
    return { kind: 'upload', file };
  });
}

export function listPictures(paths) {
  let names;
  try { names = readdirSync(paths.pictures); } catch { return []; }
  return names.filter((n) => n.endsWith('.json')).map((n) => readPicture(paths, n.slice(0, -5))).filter(Boolean)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

// Removes one picture's record and its subject file; never touches text. False when there is no such picture.
export function deletePicture(paths, id) {
  const rec = readPicture(paths, id);
  if (!rec) return false;
  // Photos first: if one cannot go, the record stays and the delete can be retried; a private photo is never orphaned.
  let all = [];
  try { all = readdirSync(paths.subjects); } catch { /* no subjects folder yet */ }
  for (const n of all.filter((n) => n.startsWith(`${id}.`) && !n.slice(id.length + 1).includes('.'))) rmSync(join(paths.subjects, n), { force: true });
  rmSync(join(paths.dir, rec.subject.file), { force: true });
  rmSync(join(paths.pictures, `${id}.json`), { force: true });
  return true;
}
