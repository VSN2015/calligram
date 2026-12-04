// Every visible string of the web UI. Page tasks add the keys they use to BOTH languages.
export const STRINGS = {
  en: {
    'app.name': 'Calligram',
    'nav.library': 'Library',
    // Added here for the ladder; the sharpness task must not add it again.
    'sharpness.missing': '{n} more characters to sharpness {level}',
  },
  vi: {
    'app.name': 'Calligram',
    'nav.library': 'Thư viện',
    'sharpness.missing': 'còn {n} chữ nữa tới độ nét {level}',
  },
};

export function pickLocale(languages) {
  return (languages ?? []).some((l) => /^vi(-|$)/i.test(l)) ? 'vi' : 'en';
}

export function makeT(locale) {
  return (key, params = {}) => {
    const s = Object.hasOwn(STRINGS[locale] ?? {}, key) ? STRINGS[locale][key] : undefined;
    return s === undefined ? key : s.replace(/\{(\w+)\}/g, (m, n) => (Object.hasOwn(params, n) ? String(params[n]) : m));
  };
}

export function applyStrings(root, t) {
  const set = (attr, fn) => root.querySelectorAll(`[${attr}]`).forEach((el) => fn(el, t(el.getAttribute(attr))));
  set('data-i18n', (el, v) => { el.textContent = v; });
  set('data-i18n-label', (el, v) => el.setAttribute('aria-label', v));
  set('data-i18n-placeholder', (el, v) => el.setAttribute('placeholder', v));
  set('data-i18n-title', (el, v) => el.setAttribute('title', v));
}
