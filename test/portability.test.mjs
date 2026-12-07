import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', '.git', '.superpowers', 'docs']);
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return SKIP.has(e.name) ? [] : sources(p);
    return /\.(mjs|js)$/.test(e.name) ? [p] : [];
  });
}
const files = ['scripts', 'test', 'lib', 'bin'].flatMap((d) => sources(join(root, d)))
  .filter((p) => p !== fileURLToPath(import.meta.url));
const rel = (p) => relative(root, p).split('\\').join('/');

test('no file turns import.meta.url into a path with .pathname (it gives /C:/... on Windows)', () => {
  const hits = [];
  for (const p of files) readFileSync(p, 'utf8').split('\n').forEach((l, i) => { if (/import\.meta\.url\)\s*\.pathname/.test(l)) hits.push(`${rel(p)}:${i + 1}`); });
  assert.deepEqual(hits, []);
});

test('a test that sets HOME in a child env also sets USERPROFILE (os.homedir reads USERPROFILE on Windows)', () => {
  const hits = files.filter((p) => { const s = readFileSync(p, 'utf8'); return /\bHOME:\s/.test(s.replace(/CALLIGRAM_HOME:/g, '')) && !/\bUSERPROFILE:/.test(s); }).map(rel);
  assert.deepEqual(hits, []);
});
