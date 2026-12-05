import { dayFiles, readDay } from './corpus.mjs';
import { isRemoved } from './removed.mjs';

// A reply is the blocks sharing one msg; a block without msg is its own reply.
export function projectOverview(paths, { removed }) {
  const replies = new Set();
  let since = null;
  for (const day of dayFiles(paths)) {
    for (const b of readDay(paths, day)) {
      if (isRemoved(removed, b)) continue;
      replies.add(b.msg === null ? `u:${b.uuid}` : `m:${b.msg}`);
      if (since === null || Date.parse(b.ts) < Date.parse(since)) since = b.ts;
    }
  }
  return { replies: replies.size, since };
}
