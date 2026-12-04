// The one definition of "matches" for search: no case, no accents, đ = d.
export function foldGrapheme(g) {
  return g.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/ς/g, 'σ'); // final sigma: lowercasing a whole word differs from per-grapheme
}

export function foldText(s) {
  return foldGrapheme(s);
}
