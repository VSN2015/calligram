import { renderThumb } from './renderer.js';

export const PNG_LONG_SIDE = 2400;

export function exportSize(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.6;
  return a >= 1
    ? { w: PNG_LONG_SIDE, h: Math.max(1, Math.round(PNG_LONG_SIDE / a)) }
    : { w: Math.max(1, Math.round(PNG_LONG_SIDE * a)), h: PNG_LONG_SIDE };
}

// The name is built from a whitelist only: nothing from a record reaches it unchecked.
export function exportName(range, ext) {
  const e = ext === 'html' ? 'html' : 'png';
  const kind = ['day', 'week', 'month', 'all'].includes(range?.kind) ? range.kind : null;
  const has = range?.anchor != null;
  if (!kind || (has && !(typeof range.anchor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(range.anchor)))) return `calligram-picture.${e}`;
  return `calligram-${kind}${has ? `-${range.anchor}` : ''}.${e}`;
}

export async function exportPng({ layout, sampler, style }) {
  const { w, h } = exportSize(sampler.aspect);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  renderThumb(canvas, { source: layout, sampler, style });
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('png_failed');
  return blob;
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 40000); // a slow download may still be reading the blob
}

// The reader's own calendar day (YYYY-MM-DD) of an ISO instant.
export function localDay(iso) {
  const d = new Date(iso), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
