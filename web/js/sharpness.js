// Sharpness levels, the sharpness line and the ladder model. Pure: no DOM.
// n is the page's grapheme count (index.n), not raw characters.
export const LEVELS = [2000, 8000, 32000, 128000, 512000, 2000000, 8000000];

const levelOf = (n) => LEVELS.filter((l) => n >= l).length;

export function sharpnessInfo(n, { ongoing, sessionMedian }) {
  const level = levelOf(n);
  if (!ongoing || level === 7) return { level, next: null, missing: null, sessions: null };
  const missing = LEVELS[level] - n;
  const sessions = sessionMedian > 0 ? Math.ceil(missing / sessionMedian) : null;
  return { level, next: level + 1, missing, sessions };
}

export function ladderModel(n) {
  const level = levelOf(n);
  const shown = Math.min(7, level + 2);
  const centre = (i) => (i + 0.5) / shown;
  const rungs = Array.from({ length: shown }, (_, i) => {
    const state = i < level - 1 ? 'reached' : i === level - 1 ? 'current' : i === level ? 'next' : 'upcoming';
    return { index: i, level: i + 1, cap: LEVELS[i], state, thumb: state === 'current' || state === 'next' };
  });
  let fill;
  if (level === 0) fill = (centre(0) * n) / LEVELS[0];
  else if (level === 7) fill = centre(6);
  else {
    const lo = LEVELS[level - 1], hi = LEVELS[level];
    fill = centre(level - 1) + (centre(level) - centre(level - 1)) * Math.log(n / lo) / Math.log(hi / lo);
  }
  return { level, shown, fill, rungs };
}

export const rightColumnFor = (selectedReplyKey) => (selectedReplyKey ? 'panel' : 'ladder');
