// Pure helpers for the picture page: which reply is under a point, what the panel shows, the zoom hint.
import { toCellRanges } from './search.js';

export const DEFAULT_STYLE = 'glow'; // a test checks it equals DEFAULT_STYLE in lib/pictures.mjs

// Key of the reply at (x, y) in CSS pixels, or null (outside, past the text, or an empty cell).
export function keyAtPoint(renderer, layout, index, groups, x, y) {
  const cell = renderer.cellAt(x, y);
  if (!(cell >= 0 && cell < layout.cols * layout.rows)) return null; // cells past the text exist in the last row
  const g = layout.graphemeAtCell(cell);
  const b = g < 0 ? -1 : index.blockOf(g);
  return b >= 0 ? groups.keyOf(b) : null;
}

// What the side panel shows for a reply. text is the verbatim reply: callers must set it with textContent.
export function replyView(blocks, groups, index, layout, key, locale, t) {
  const ids = groups.blocksOf(key);
  if (ids.length === 0) return null;
  const first = blocks[ids[0]];
  const ranges = ids.map((b) => index.blockRange(b)).filter(Boolean); // ascending, as the range set needs
  return {
    meta: `${new Date(first.ts).toLocaleString(locale)} · ${t('picture.session', { id: String(first.session ?? '').slice(0, 8) })}`,
    text: ids.map((b) => blocks[b].text).join('\n\n'),
    cells: ranges.length ? toCellRanges(layout, ranges) : null,
  };
}

export function hintText(h, t) {
  if (h?.kind === 'represent') return t('picture.hint.represent', { n: h.perBlock, times: h.zoomMore });
  return h?.kind === 'almost' ? t('picture.hint.almost') : '';
}

// Body for the delete route: the reply's msg when its first block has one, else that block's uuid; null for an unknown key.
export function deleteBodyFor(blocks, groups, key) {
  const first = blocks[groups.blocksOf(key)[0]];
  if (!first) return null;
  return typeof first.msg === 'string' ? { msg: first.msg } : { uuid: first.uuid };
}

const DELETE_ERR = { busy: 'reply.err.busy', removed_unreadable: 'picture.removed', not_found: 'reply.err.gone' };
export const deleteErrorKey = (err) => DELETE_ERR[err?.code] ?? 'err.generic';
