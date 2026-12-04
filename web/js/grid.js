export const CW = 0.6;   // a cell is 0.6 wide and 1 tall

// aspect = width / height of the prompt image; rows round UP so no character is lost.
export function gridFor(cells, aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.6;
  const cols = Math.min(Math.max(1, cells), Math.max(1, Math.round(Math.sqrt(cells * a / CW))));
  return { cols, rows: Math.ceil(cells / cols) };
}
