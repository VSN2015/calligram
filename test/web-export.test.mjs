import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSize, exportName } from '../web/js/export.js';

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
