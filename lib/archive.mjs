import { appendFileSync, readFileSync, openSync, readSync, closeSync, fstatSync } from 'node:fs';
import path from 'node:path';
import { ensureDir } from './fsutil.mjs';

const formats = new Map();
export function localDay(ts, tz) {
  let f = formats.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); formats.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function neighbourDays(ts) {
  const t = Date.parse(ts);
  return [-1, 0, 1].map((d) => new Date(t + d * 86400000).toISOString().slice(0, 10));
}

export function createDedupe(repliesDir) {
  const seen = new Set();
  const loaded = new Set();
  const load = (day) => {
    if (loaded.has(day)) return;
    let text;
    try { text = readFileSync(path.join(repliesDir, `${day}.jsonl`), 'utf8'); } catch (e) {
      if (e?.code === 'ENOENT') { loaded.add(day); return; }
      throw e; // fail closed: an unread day file could hide a duplicate
    }
    loaded.add(day);
    for (const line of text.split('\n')) {
      try { const u = JSON.parse(line)?.uuid; if (typeof u === 'string') seen.add(u); } catch { /* torn or foreign line */ }
    }
  };
  return {
    has(reply) { neighbourDays(reply.ts).forEach(load); return seen.has(reply.uuid); },
    add(reply) { seen.add(reply.uuid); },
  };
}

function endsWithNewlineOrEmpty(file) {
  let fd;
  try { fd = openSync(file, 'r'); } catch (e) { if (e?.code === 'ENOENT') return true; throw e; }
  try {
    const size = fstatSync(fd).size;
    if (size === 0) return true;
    const b = Buffer.alloc(1);
    readSync(fd, b, 0, 1, size - 1);
    return b[0] === 0x0a;
  } finally { closeSync(fd); }
}

export function appendRecords(repliesDir, replies, tz) {
  ensureDir(repliesDir);
  const sorted = [...replies].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)); // stable
  const days = new Map();
  for (const r of sorted) {
    const day = localDay(r.ts, tz);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(JSON.stringify({ v: 1, uuid: r.uuid, msg: r.msg, session: r.session, ts: r.ts, text: r.text }) + '\n');
  }
  for (const [day, lines] of days) {
    const file = path.join(repliesDir, `${day}.jsonl`);
    const repair = endsWithNewlineOrEmpty(file) ? '' : '\n';
    appendFileSync(file, repair + lines.join(''), { mode: 0o600 });
  }
  return sorted.length;
}
