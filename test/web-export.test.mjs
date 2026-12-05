import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportSize, exportName, localDay, downloadBlob } from '../web/js/export.js';

test('exportSize gives a 2400 long side for any aspect: 1.6 -> 2400x1500, 100 -> 2400x24, 0.01 -> 24x2400, NaN -> 2400x1500; the short side is never below 1', () => {
  assert.deepEqual(exportSize(1.6), { w: 2400, h: 1500 });
  assert.deepEqual(exportSize(100), { w: 2400, h: 24 });
  assert.deepEqual(exportSize(0.01), { w: 24, h: 2400 });
  assert.deepEqual(exportSize(NaN), { w: 2400, h: 1500 });
  assert.deepEqual(exportSize(-2), { w: 2400, h: 1500 });
  assert.deepEqual(exportSize(1e9), { w: 2400, h: 1 });
  assert.deepEqual(exportSize(1e-9), { w: 1, h: 2400 });
});
test('exportName follows the range and refuses anything else: day/2026-12-03 -> calligram-day-2026-12-03.png, all -> calligram-all.png, a hostile anchor or kind -> calligram-picture.png, ext html or png only', () => {
  assert.equal(exportName({ kind: 'day', anchor: '2026-12-03' }, 'png'), 'calligram-day-2026-12-03.png');
  assert.equal(exportName({ kind: 'all' }, 'png'), 'calligram-all.png');
  assert.equal(exportName({ kind: 'week', anchor: '2026-12-03' }, 'html'), 'calligram-week-2026-12-03.html');
  assert.equal(exportName({ kind: 'day', anchor: '../../x"\n' }, 'png'), 'calligram-picture.png');
  assert.equal(exportName({ kind: '../etc', anchor: '2026-12-03' }, 'png'), 'calligram-picture.png');
  assert.equal(exportName(null, 'png'), 'calligram-picture.png');
  assert.equal(exportName({ kind: 'all' }, 'exe'), 'calligram-all.png');
  assert.equal(exportName({ kind: 'all' }, 'html'), 'calligram-all.html');
});

test('localDay shows the reader\'s own calendar day, not the UTC one', () => {
  const was = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Ho_Chi_Minh';
    assert.equal(localDay('2026-12-06T23:30:00.000Z'), '2026-12-07');
    process.env.TZ = 'America/Los_Angeles';
    assert.equal(localDay('2026-12-06T03:30:00.000Z'), '2026-12-05');
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('downloadBlob keeps the object URL alive for 40 seconds before revoking it', () => {
  const g = globalThis, saved = { document: g.document, URL: g.URL, setTimeout: g.setTimeout };
  const delays = [], revoked = [];
  const a = { click() {}, remove() {} };
  try {
    g.document = { createElement: () => a, body: { append() {} } };
    g.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: (u) => revoked.push(u) };
    g.setTimeout = (f, ms) => { delays.push(ms); f(); };
    downloadBlob({}, 'n.png');
  } finally { Object.assign(g, saved); }
  assert.deepEqual(delays, [40000]); assert.deepEqual(revoked, ['blob:x']);
});

test('the PNG and HTML export buttons are revealed only after everything that can throw, right before data-state ready', () => {
  const src = readFileSync(new URL('../web/js/picture-page.js', import.meta.url), 'utf8');
  const ready = src.indexOf("dataset.state = 'ready'");
  for (const reveal of ["exportBtn.hidden = false", "$('export-html').hidden = false"]) {
    const at = src.indexOf(reveal);
    assert.ok(at > src.indexOf('await status;') && at < ready, reveal);
  }
  assert.equal(src.split("exportBtn.hidden = false").length, 2);
});
