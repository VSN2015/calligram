import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, utimesSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive } from './helpers/sandbox.mjs';
import { slugOf } from './helpers/gitfix.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { createPicture } from '../lib/pictures.mjs';
import { noteOpened } from '../lib/reminder-refresh.mjs';
import { PNG_1PX } from './helpers/fakeproject.mjs';

const CLI = fileURLToPath(new URL('../scripts/sweep.mjs', import.meta.url));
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
test('the real scripts/sweep.mjs writes reminder.json after a sweep and never changes its exit code or output when the refresh throws', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); fixture(sb, 3);
  const first = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  const p = projectPaths(sb.home, slugOf(sb.cwd));
  const pic = createPicture(p, { range: { kind: 'all' }, style: 'fill', image: { ext: 'png', bytes: PNG_1PX } });
  noteOpened(p, pic.id, new Date());
  const second = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  assert.equal(second.code, 0);
  const r = JSON.parse(readFileSync(p.reminder, 'utf8'));
  assert.equal(r.picture, pic.id); assert.equal(r.name, 'your picture of the whole project'); assert.ok(r.n > 0);
  assert.equal(second.out.includes('SECRET-TEXT'), false); assert.equal(second.out.trim().split('\n').length, 1);
  rmSync(p.reminder); mkdirSync(p.reminder); // a directory where the file belongs: the write throws
  const third = await runCli(sb, [FOLDER, '--cwd', sb.cwd]);
  assert.equal(third.code, 0); assert.equal(third.out.trim().split('\n').length, 1); assert.equal(JSON.parse(third.out).ok, true);
  assert.equal(first.code, 0);
});
