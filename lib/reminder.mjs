import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';
import { readPicture, isOngoing } from './pictures.mjs';
import { readMemorySettings } from './memory-settings.mjs';
import { localDay } from './archive.mjs';
import { MEMORY_SOURCES } from './memory.mjs';

const MAX_OPEN = 120;
const num = (n) => n.toLocaleString('en-US');
const MAX_NAME = 80;
const MAX_COUNT = 1e9; // a sane upper bound for a counter read from a file
const isCount = (x) => Number.isInteger(x) && x >= 0 && x <= MAX_COUNT;
const cut = (s, n) => Array.from(s).slice(0, n).join(''); // by code points: never a lone surrogate
// The line is printed to a terminal: no control, ESC or format characters, one line.
const oneLine = (s) => s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim();

function readReminder(paths) {
  const r = readJsonFile(paths.reminder);
  const d = r.ok ? r.value : null;
  if (!d || typeof d !== 'object' || d.v !== 1 || typeof d.picture !== 'string' || typeof d.name !== 'string') return null;
  if (!Number.isInteger(d.level) || d.level < 0 || d.level > 7) return null;
  if (d.missing !== null && !isCount(d.missing)) return null;
  if (d.sessions !== null && d.sessions !== undefined && !isCount(d.sessions)) return null;
  if (d.open !== null && d.open !== undefined && typeof d.open !== 'string') return null;
  if (d.n !== null && d.n !== undefined && !isCount(d.n)) return null;
  const name = cut(oneLine(d.name), MAX_NAME).trim();
  return name ? { ...d, name } : null;
}

function readReminded(paths) {
  const r = readJsonFile(paths.reminded);
  const d = r.ok ? r.value : null;
  const ok = d && typeof d === 'object' && d.v === 1 && d.levels && typeof d.levels === 'object' && !Array.isArray(d.levels);
  const levels = {};
  if (ok) for (const [k, v] of Object.entries(d.levels)) if (isCount(v)) levels[k] = v;
  return { day: ok && typeof d.day === 'string' ? d.day : null, levels };
}

// shortcut: no lock on reminded.json, so two sessions starting at the same moment can both show the same line; add a lock if that is ever reported.
export function reminderLine({ paths, event, source, now, tz }) {
  try {
    const s = readMemorySettings(paths);
    if (!s.ok || !s.reminders) return null;
    const r = readReminder(paths);
    const today = localDay(now.toISOString(), tz);
    const pic = r && readPicture(paths, r.picture);
    if (!pic || !isOngoing(pic.range, today)) return null;
    const { day, levels } = readReminded(paths);
    const known = levels[r.picture];
    const next = r.level < 7 && r.missing !== null ? r.level + 1 : null;
    const more = next ? `${num(r.missing)} more characters to sharpness ${next}` : '';
    let line = null, newDay = day, write = known === undefined;
    // Auto-compaction fires SessionStart('compact') inside a turn: never a level-up there.
    const midTurn = event === 'session-start' && source === 'compact';
    if (known !== undefined && r.level > known && !midTurn) line = `Calligram: ${r.name} just reached sharpness ${r.level}.${more ? ` ${more}.` : ''}`;
    else if (event === 'session-start' && MEMORY_SOURCES.includes(source) && day !== today) {
      const k = r.sessions ? `, about ${num(r.sessions)} more session${r.sessions === 1 ? '' : 's'}` : '';
      const open = s.mode === 'ai' && typeof r.open === 'string' ? cut(oneLine(r.open), MAX_OPEN).trim() : '';
      line = `Calligram: ${r.name} is ${r.level === 0 ? 'still a sketch' : `at sharpness ${r.level}`}${more ? ` (${more}${k})` : ''}.${open ? ` Still open from last time: "${open}"` : ''}`;
      newDay = today;
    }
    if (line || write) {
      write = true;
      levels[r.picture] = Math.max(known ?? 0, r.level);
    }
    if (write) { ensureDir(paths.state); writeJsonAtomic(paths.reminded, { v: 1, day: newDay, levels }); }
    return line;
  } catch { return null; }
}
