import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { loadCursors, saveCursors } from '../lib/cursors.mjs';

const setup = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); const p = projectPaths(sb.home, 'a-0123456789'); ensureDir(p.state); return p; };

test('round-trips cursors keyed by folder and file', (t) => {
  const p = setup(t);
  assert.deepEqual(loadCursors(p), {});
  saveCursors(p, { '-a/x.jsonl': { offset: 12 }, '-b/x.jsonl': { offset: 3 } });
  assert.deepEqual(loadCursors(p), { '-a/x.jsonl': { offset: 12 }, '-b/x.jsonl': { offset: 3 } });
});
test('a corrupt or foreign-version cursor file means a full rescan, not a crash', (t) => {
  const p = setup(t);
  writeFileSync(p.cursors, '{nope'); assert.deepEqual(loadCursors(p), {});
  writeFileSync(p.cursors, '{"v":2,"files":{"a":{"offset":1}}}'); assert.deepEqual(loadCursors(p), {});
});
