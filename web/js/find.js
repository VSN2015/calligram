// Pure helpers for the picture page search box (no DOM).
export const DEBOUNCE_MS = 250;

// Next (dir = 1) or previous (dir = -1) match index, wrapping around; -1 when there are no matches.
export function stepIndex(i, count, dir) {
  if (count <= 0) return -1;
  return i < 0 ? (dir > 0 ? 0 : count - 1) : (i + dir + count) % count;
}

export const isBlank = (q) => String(q ?? '').trim() === '';

// The ?q= value, read once on load; '' when absent.
export function queryFromSearch(search) {
  return new URLSearchParams(search).get('q') ?? '';
}

// Cell ranges and the current one for renderer.setHighlights; cells is the toCellRanges result.
export function highlightsFor(cells, i) {
  if (!cells || cells.length === 0) return { matches: null, current: null };
  return { matches: cells, current: i >= 0 && i < cells.length ? cells[i] : null };
}

export function countText(count, truncated, t) {
  if (truncated) return t('find.more');
  return count === 0 ? t('find.none') : count === 1 ? t('find.one') : t('find.count', { n: count });
}
