import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';
import { localDay } from './archive.mjs';
import { globalCallsPath } from './paths.mjs';

export const MAX_CALLS_PER_PROJECT_PER_DAY = 10;
export const MAX_CALLS_PER_DAY = 30;

// Counter file: { v: 1, day, count }. Returns the count for `today`, or null when the file cannot be trusted.
function readCount(file, today) {
  const r = readJsonFile(file);
  if (!r.ok) return r.code === 'ENOENT' ? 0 : null; // missing = first run
  const { v, day, count } = r.value ?? {};
  if (v !== 1 || !Number.isInteger(count) || count < 0 || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  if (day > today) return null; // from the future: the clock or the file is wrong
  return day < today ? 0 : count;
}

// Fails closed: an untrustworthy counter reads as "limit reached", so a broken file never lets calls through.
export function createBudget({ home, now = () => new Date(), tz, projectLimit = MAX_CALLS_PER_PROJECT_PER_DAY, globalLimit = MAX_CALLS_PER_DAY }) {
  const files = (paths) => [paths.memoryCalls, globalCallsPath(home)];
  function usage(paths) {
    const day = localDay(now(), tz);
    const [p, g] = files(paths).map((f) => readCount(f, day));
    return { day, project: p ?? projectLimit, projectLimit, global: g ?? globalLimit, globalLimit, trusted: p !== null && g !== null };
  }
  const canSpend = (paths) => { const u = usage(paths); return u.project < u.projectLimit && u.global < u.globalLimit; };
  function spend(paths) {
    const u = usage(paths);
    const [pf, gf] = files(paths);
    writeJsonAtomic(pf, { v: 1, day: u.day, count: u.project + 1 });
    writeJsonAtomic(gf, { v: 1, day: u.day, count: u.global + 1 });
  }
  return { canSpend, spend, usage };
}
