import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseProblems } from '../scripts/check-release.mjs';

const GOOD_PLUGIN = { name: 'calligram', author: { name: 'Ann' }, license: 'MIT', repository: 'https://example.com/r' };

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'rel-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), typeof c === 'string' ? c : JSON.stringify(c));
  }
  return root;
}
const withTree = (files, fn) => {
  const root = tree(files);
  try { fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
};

test('releaseProblems is empty for a tree with owner, author, license, repository and a README without placeholders', () => {
  withTree({
    '.claude-plugin/plugin.json': GOOD_PLUGIN,
    '.claude-plugin/marketplace.json': { name: 'calligram', owner: { name: 'Ann' } },
    'README.md': '# Calligram\n',
    'docs/guide.md': 'fine\n',
  }, (root) => assert.deepEqual(releaseProblems(root), []));
});

test('releaseProblems names each of: a REPLACE-ME marker in any .claude-plugin/*.json, README.md or docs/*.md (one line per file); no LICENSE file and no license field; no repository field; no README.md', () => {
  withTree({
    '.claude-plugin/plugin.json': { name: 'calligram', author: { name: 'REPLACE-ME-OWNER' } },
    '.claude-plugin/marketplace.json': { owner: { name: 'REPLACE-ME-OWNER' } },
    'docs/guide.md': 'REPLACE-ME-URL\n',
  }, (root) => {
    const p = releaseProblems(root);
    assert.ok(p.every((l) => !l.includes('\n')));
    for (const f of ['plugin.json', 'marketplace.json', 'guide.md']) {
      assert.equal(p.filter((l) => l.includes('REPLACE-ME') && l.includes(f)).length, 1, f);
    }
    assert.equal(p.filter((l) => /license/i.test(l)).length, 1);
    assert.equal(p.filter((l) => /repository/i.test(l)).length, 1);
    assert.equal(p.filter((l) => /README/.test(l)).length, 1);
    assert.equal(p.length, 6);
  });
});

test('a LICENSE file alone, or a plugin.json license alone, satisfies the license check', () => {
  const base = { 'README.md': 'ok\n' };
  const noLic = { name: 'calligram', repository: 'x' };
  withTree({ ...base, '.claude-plugin/plugin.json': noLic, LICENSE: 'MIT text' },
    (root) => assert.deepEqual(releaseProblems(root), []));
  withTree({ ...base, '.claude-plugin/plugin.json': { ...noLic, license: 'MIT' } },
    (root) => assert.deepEqual(releaseProblems(root), []));
});

test('the CLI still reports problems and exits 1 when run through a symlinked path', { skip: process.platform === 'win32' }, () => {
  // A private tree with known problems: the copy's `..` is its root, so the real repo is not involved.
  withTree({ 'scripts/check-release.mjs': readFileSync(new URL('../scripts/check-release.mjs', import.meta.url), 'utf8') }, (root) => {
    const link = join(root, 'link.mjs');
    symlinkSync(join(root, 'scripts/check-release.mjs'), link);
    const r = spawnSync(process.execPath, [link], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.deepEqual(r.stdout.trim().split('\n').sort(), [
      'plugin.json has no repository field.',
      'There is no LICENSE file and no license field in plugin.json.',
      'There is no README.md.',
    ].sort());
  });
});
