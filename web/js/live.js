export const STAMP_POLL_MS = 5000;
export const MIN_RELOAD_MS = 30000;

export const isIdle = ({ scale, selected, query, inputFocused, dialogOpen = false }) => !dialogOpen && scale <= 1.001 && !selected && query.trim() === '' && !inputFocused;

export function updateAction({ changed, idle, sinceLoadMs }) {
  if (!changed) return 'none';
  if (!idle) return 'offer';
  return sinceLoadMs < MIN_RELOAD_MS ? 'none' : 'reload';
}
