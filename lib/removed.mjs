import path from 'node:path';
import { readJsonFile, writeJsonAtomic, ensureDir } from './fsutil.mjs';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export function loadRemoved(paths) {
  const r = readJsonFile(paths.removed);
  if (!r.ok) return r.code === 'ENOENT' ? { ok: true, uuids: new Set(), msgs: new Set() } : { ok: false, reason: 'unreadable' };
  const d = r.value;
  if (!isObj(d) || d.v !== 1 || !Array.isArray(d.items)) return { ok: false, reason: 'unreadable' };
  const uuids = new Set(), msgs = new Set();
  for (const it of d.items) {
    if (!isObj(it) || typeof it.uuid !== 'string' || it.uuid === '') return { ok: false, reason: 'unreadable' };
    uuids.add(it.uuid);
    if (typeof it.msg === 'string') msgs.add(it.msg);
  }
  return { ok: true, uuids, msgs };
}

export const isRemoved = (removed, reply) =>
  removed.uuids.has(reply.uuid) || (typeof reply.msg === 'string' && removed.msgs.has(reply.msg));

// Appends to the existing list; an unreadable file throws so a corrupt list is never overwritten.
export function addRemoved(paths, items, now) {
  const r = readJsonFile(paths.removed);
  let old = [];
  if (r.ok) {
    if (!loadRemoved(paths).ok) throw new Error('removed.json unreadable');
    old = r.value.items;
  } else if (r.code !== 'ENOENT') throw new Error('removed.json unreadable');
  ensureDir(path.dirname(paths.removed));
  writeJsonAtomic(paths.removed, { v: 1, items: [...old, ...items.map((i) => ({ uuid: i.uuid, msg: i.msg, at: now.toISOString() }))] });
}
