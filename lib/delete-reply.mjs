import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ensureDir, writeTextAtomic } from './fsutil.mjs';
import { withLock } from './lock.mjs';
import { dayFiles } from './corpus.mjs';
import { loadRemoved, addRemoved, isRemoved } from './removed.mjs';
import { deleteSummary } from './summary.mjs';

const okValue = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200;
const parse = (line) => { try { const o = JSON.parse(line); return o && typeof o === 'object' ? o : null; } catch { return null; } }; // torn lines stay

// Removes every block of one reply: removed.json first (so a failed rewrite still hides it), then the day files.
export async function deleteReply(paths, key, { timeoutMs = 5000, now = new Date() } = {}) {
  const ks = key && typeof key === 'object' ? ['msg', 'uuid'].filter((k) => key[k] !== undefined) : [];
  if (ks.length !== 1 || !okValue(key[ks[0]])) return { ok: false, code: 'bad_key' };
  const [field] = ks;
  ensureDir(paths.state);
  const r = await withLock(paths.lock, () => {
    const before = loadRemoved(paths);
    if (!before.ok) return { ok: false, code: 'removed_unreadable' };
    const files = dayFiles(paths).map((d) => { const f = join(paths.replies, `${d}.jsonl`); return { f, lines: readFileSync(f, 'utf8').split('\n') }; });
    const hits = files.flatMap(({ lines }) => lines.map(parse).filter((o) => o && typeof o.uuid === 'string' && o[field] === key[field]));
    if (!hits.length) return { ok: false, code: 'not_found' };
    const fresh = hits.filter((o) => !before.uuids.has(o.uuid));
    if (fresh.length) addRemoved(paths, fresh.map((o) => ({ uuid: o.uuid, msg: typeof o.msg === 'string' ? o.msg : null })), now);
    const removed = loadRemoved(paths); // the whole list, so a line left by a crashed delete goes too
    const sessions = new Set();
    const drops = files.map(({ f, lines }) => {
      const keep = lines.filter((l) => {
        const o = parse(l);
        if (!o || typeof o.uuid !== 'string' || !isRemoved(removed, o)) return true;
        if (typeof o.session === 'string') sessions.add(o.session);
        return false;
      });
      return { f, keep, changed: keep.length !== lines.length };
    });
    for (const s of sessions) deleteSummary(paths, s); // before the rewrite: a crash after it must not leave the old summary behind
    for (const { f, keep, changed } of drops) {
      if (!changed) continue;
      if (keep.every((l) => l === '')) rmSync(f, { force: true }); else writeTextAtomic(f, keep.join('\n'));
    }
    return { ok: true, blocks: hits.length, sessions: [...sessions] };
  }, { timeoutMs });
  return r.acquired ? r.value : { ok: false, code: 'busy' };
}
