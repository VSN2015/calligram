// Every visible string of the web UI. Page tasks add the keys they use to BOTH languages.
export const STRINGS = {
  en: {
    'app.name': 'Calligram',
    'nav.library': 'Library',
    // Added here for the ladder; the sharpness task must not add it again.
    'start.title': 'Pictures from your Claude replies',
    'start.empty': 'No project yet. Turn Calligram on for a project in Claude Code, then reload this page.',
    'start.project': 'Project',
    'start.new': 'New picture',
    'start.range': 'Time range',
    'start.date': 'Day, or any day inside the week or month',
    'start.style': 'Paint style',
    'start.file': 'Image',
    'start.privacy': 'Your image stays on this computer. Nothing is uploaded anywhere else.',
    'start.draw': 'Draw picture',
    'start.drawing': 'Drawing…',
    'start.library': 'Your pictures',
    'start.none': 'No pictures yet.',
    'start.created': 'created {when}',
    'range.day': 'Day',
    'range.week': 'Week',
    'range.month': 'Month',
    'range.all': 'All time',
    'style.default': 'Default',
    'style.glow': 'Glow',
    'style.fill': 'Fill',
    'style.paper': 'Paper',
    'warn.notSaving': "Calligram is not saving this project's text",
    'err.big': 'That image is too large. Choose one under 10 MB.',
    'err.type': 'That file type is not supported. Use PNG, JPEG, WebP or GIF.',
    'err.range': 'That time range is not valid. Pick the range and the day again.',
    'err.generic': 'Something went wrong. Please try again.',
    'err.auth': 'Open Calligram again from Claude Code.',
    'err.empty': 'That file is empty. Choose an image.',
    'warn.degraded': 'degraded',
    'sharpness.missing': '{n} more characters to sharpness {level}',
  },
  vi: {
    'app.name': 'Calligram',
    'nav.library': 'Thư viện',
    'start.title': 'Tranh từ các câu trả lời của Claude',
    'start.empty': 'Chưa có dự án nào. Hãy bật Calligram cho một dự án trong Claude Code, rồi tải lại trang này.',
    'start.project': 'Dự án',
    'start.new': 'Tranh mới',
    'start.range': 'Khoảng thời gian',
    'start.date': 'Ngày, hoặc một ngày bất kỳ trong tuần hay tháng',
    'start.style': 'Cách tô',
    'start.file': 'Ảnh',
    'start.privacy': 'Ảnh của bạn ở lại trên máy này. Không có gì được tải lên nơi nào khác.',
    'start.draw': 'Vẽ tranh',
    'start.drawing': 'Đang vẽ…',
    'start.library': 'Tranh của bạn',
    'start.none': 'Chưa có tranh nào.',
    'start.created': 'tạo lúc {when}',
    'range.day': 'Ngày',
    'range.week': 'Tuần',
    'range.month': 'Tháng',
    'range.all': 'Toàn bộ',
    'style.default': 'Mặc định',
    'style.glow': 'Phát sáng',
    'style.fill': 'Tô đầy',
    'style.paper': 'Giấy',
    'warn.notSaving': 'Calligram không lưu chữ của dự án này',
    'err.big': 'Ảnh quá lớn. Hãy chọn ảnh dưới 10 MB.',
    'err.type': 'Không hỗ trợ định dạng này. Dùng PNG, JPEG, WebP hoặc GIF.',
    'err.range': 'Khoảng thời gian không hợp lệ. Hãy chọn lại khoảng và ngày.',
    'err.generic': 'Đã có lỗi. Hãy thử lại.',
    'err.auth': 'Hãy mở lại Calligram từ Claude Code.',
    'err.empty': 'Tệp trống. Hãy chọn một ảnh.',
    'warn.degraded': 'bị suy giảm',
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
