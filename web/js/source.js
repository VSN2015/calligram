import { getJson } from './api.js';

// Where the picture page gets its data: the server (live) or the block inside an exported file (embedded).
export function readEmbedded(doc) {
  try {
    const e = JSON.parse(doc.getElementById('calligram-data').textContent);
    return e.v === 1 && e.record && e.data && e.imageUrl ? e : null;
  } catch { return null; }
}

export const liveSource = (base, api = { getJson }) => ({
  live: true, record: () => api.getJson(base), data: () => api.getJson(`${base}/data`), imageUrl: `${base}/subject`,
});

export const embeddedSource = (e) => ({
  live: false, record: async () => e.record, data: async () => e.data, imageUrl: e.imageUrl, exportedAt: e.exportedAt, version: e.version,
});
