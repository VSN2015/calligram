import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, utimesSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive } from './helpers/sandbox.mjs';
import { slugOf } from './helpers/gitfix.mjs';
import { projectPaths } from '../lib/paths.mjs';

const CLI = fileURLToPath(new URL('../bin/sweep.mjs', import.meta.url));
const runCli = (sb, args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ...sb.env } });
  let out = ''; c.stdout.on('data', (d) => (out += d));
  c.on('close', (code) => resolve({ code, out }));
});
const fixture = (sb, n) => writeTranscript(sb, FOLDER, 's1', Array.from({ length: n }, (_, i) => asst({ uuid: `u${i}`, ts: ts(i), text: `reply ${i} SECRET-TEXT` })));

test('a bare folder name is read under CLAUDE_CONFIG_DIR; prints one JSON line of counts only and exits 0', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 3);
  const { code, out } = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  assert.equal(code, 0);
  assert.equal(out.trim().split('\n').length, 1);
  const r = JSON.parse(out);
  assert.equal(r.stats.written, 3); assert.equal(r.slug, slugOf(sb.cwd));
  assert.equal(out.includes('SECRET-TEXT'), false);
});
test('a transcript file path works the same way', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const f = fixture(sb, 2);
  const { code, out } = await runCli(sb, [f, '--cwd', sb.cwd]);
  assert.equal(code, 0); assert.equal(JSON.parse(out).stats.written, 2);
});
test('--start before or after the positional argument is accepted and does not change the swept file', async (t) => {
  for (const mk of [(f, sb) => ['--start', f, '--cwd', sb.cwd], (f, sb) => [f, '--start', '--cwd', sb.cwd], (f, sb) => [f, '--cwd', '--start', sb.cwd].filter((a, k) => k !== 2), (f, sb) => [f, '--cwd', sb.cwd, '--start']]) {
    const sb = makeSandbox(); t.after(sb.cleanup); const f = fixture(sb, 2);
    const { code, out } = await runCli(sb, mk(f, sb));
    assert.equal(code, 0); assert.equal(JSON.parse(out).stats.written, 2);
  }
});
test('two sweeps started at the same moment, including the first binding, do not duplicate', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 300);
  const results = await Promise.all([runCli(sb, [FOLDER, '--cwd', sb.cwd]), runCli(sb, [FOLDER, '--cwd', sb.cwd])]);
  assert.deepEqual(results.map((r) => r.code), [0, 0]);
  assert.equal(results.reduce((n, r) => n + JSON.parse(r.out).stats.written, 0), 300);
  const { records } = readArchive(sb, slugOf(sb.cwd));
  assert.equal(records.length, 300);
  assert.equal(new Set(records.map((r) => r.uuid)).size, 300);
});
test('a stale lock left by a crashed sweep is recovered and removed', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 2);
  const p = projectPaths(sb.home, slugOf(sb.cwd));
  mkdirSync(p.lock, { recursive: true });
  const old = new Date(Date.now() - 3 * 3600_000); utimesSync(p.lock, old, old);
  const { code, out } = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  assert.equal(code, 0); assert.equal(JSON.parse(out).stats.written, 2);
  assert.equal(existsSync(p.lock), false);
});
test('no argument is a usage error and creates nothing', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const { code } = await runCli(sb, []);
  assert.equal(code, 2);
  assert.equal(existsSync(sb.home), false);
});
test('an unsafe folder exits 1 with a reason', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const { code, out } = await runCli(sb, ['..']);
  assert.equal(code, 1); assert.equal(JSON.parse(out).reason, 'bad_folder');
});
