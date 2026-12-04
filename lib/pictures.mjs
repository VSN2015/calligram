import { writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ensureDir, readJsonFile, writeJsonExclusive } from './fsutil.mjs';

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

export function createPicture(paths, { range, style, image, now = new Date() }) {
  if (!rangeDays(range)) throw fail('bad_range');
  if (!STYLES.includes(style)) throw fail('bad_style');
  if (!/^(png|jpg|webp|gif)$/.test(image?.ext)) throw fail('bad_image');
  ensureDir(paths.subjects);
  ensureDir(paths.pictures);
  for (let tries = 0; tries < 5; tries++) {
    const id = newPictureId(now);
    const file = `subjects/${id}.${image.ext}`;
    const imagePath = join(paths.dir, file);
    const record = {
      v: 1, id, range: range.kind === 'all' ? { kind: 'all' } : { kind: range.kind, anchor: range.anchor },
      style, subject: { file }, created: now.toISOString(),
    };
    try {
      writeFileSync(imagePath, image.bytes, { mode: 0o600, flag: 'wx' });
    } catch (e) { if (e?.code === 'EEXIST') continue; throw e; }
    try {
      if (writeJsonExclusive(join(paths.pictures, `${id}.json`), record)) return record;
    } catch (e) { rmSync(imagePath, { force: true }); throw e; }
    rmSync(imagePath, { force: true });
  }
  throw fail('id_collision');
}

export function readPicture(paths, id) {
  if (!PICTURE_ID.test(id ?? '')) return null;
  const r = readJsonFile(join(paths.pictures, `${id}.json`));
  if (!r.ok || !r.value || r.value.v !== 1 || r.value.id !== id) return null;
  const file = r.value.subject?.file;
  if (typeof file !== 'string' || !new RegExp(`^subjects/${id}\\.(png|jpg|webp|gif)$`).test(file)) return null;
  return r.value;
}

export function listPictures(paths) {
  let names;
  try { names = readdirSync(paths.pictures); } catch { return []; }
  return names.filter((n) => n.endsWith('.json')).map((n) => readPicture(paths, n.slice(0, -5))).filter(Boolean)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}
