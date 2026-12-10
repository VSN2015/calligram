import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readArchive, readLogs, waitFor } from './helpers/sandbox.mjs';
import { slugOf } from './helpers/gitfix.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { createPicture } from '../lib/pictures.mjs';
import { writeJsonAtomic } from '../lib/fsutil.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { noticeMessage, markNoticeShown } from '../lib/notice.mjs';

const HOOK = fileURLToPath(new URL('../scripts/hook.mjs', import.meta.url));
const EXIT_MARK = new URL('./helpers/exit-mark.mjs', import.meta.url).href;
// Every node process the hook starts (the detached sweep too) appends its script to this log as it exits, so a test can wait for the sweeps it caused.
const EXIT_LOG = (sb) => path.join(sb.userHome, 'exits.log');
const sweepsExited = (sb, n) => waitFor(() => existsSync(EXIT_LOG(sb)) && readFileSync(EXIT_LOG(sb), 'utf8').split('\n').filter((l) => l.endsWith('sweep.mjs')).length >= n);
const run = (sb, event, stdin, extraEnv = {}) => new Promise((resolve) => {
  const started = Date.now();
  const c = spawn(process.execPath, [HOOK, event], { env: { ...process.env, ...sb.env, NODE_OPTIONS: `--import=${EXIT_MARK}`, CALLIGRAM_TEST_EXIT_LOG: EXIT_LOG(sb), ...extraEnv } });
  let out = ''; c.stdout.on('data', (d) => (out += d)); c.stdin.end(stdin);
  c.on('close', (code) => resolve({ code, out, ms: Date.now() - started }));
});
const payload = (sb) => JSON.stringify({ session_id: 's1', cwd: sb.cwd, hook_event_name: 'x', transcript_path: path.join(sb.claude, 'projects', FOLDER, 's1.jsonl') });
const sweepsDone = (sb) => (readLogs(sb).match(/"event":"sweep_done"/g) ?? []).length;

test('session-start returns at once with the notice, and a detached sweep archives the reply', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'hello from Claude' })]);
  const r = await run(sb, 'session-start', payload(sb));
  assert.equal(r.code, 0);
  assert.ok(r.ms < 8000, `took ${r.ms} ms`); // guards a hang or a full archive scan, not speed: a loaded parallel suite adds seconds
  const slug = slugOf(sb.cwd);
  assert.deepEqual(JSON.parse(r.out), { systemMessage: noticeMessage(projectPaths(sb.home, slug)) });
  await waitFor(() => readArchive(sb, slug).records.length === 1);
  assert.equal(readArchive(sb, slug).records[0].text, 'hello from Claude');
  await waitFor(() => sweepsDone(sb) === 1);
  await sweepsExited(sb, 1);
  const again = await run(sb, 'stop', payload(sb));
  assert.equal(again.out, '');
  await waitFor(() => sweepsDone(sb) === 2);
  await sweepsExited(sb, 2);
});
test('garbage stdin and unknown events exit 0 with no output and no project files', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  for (const [event, stdin] of [['session-start', ''], ['session-start', 'not json'], ['stop', '{}'], ['bogus', payload(sb)], ['', payload(sb)]]) {
    const r = await run(sb, event, stdin);
    assert.equal(r.code, 0); assert.equal(r.out, '', `${event} ${stdin}`);
  }
  assert.ok(readdirSync(sb.root).every((d) => ['home', 'claude', 'userhome', 'work'].includes(d)));
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
});
test('Node older than 22: session-start prints the install message, other events print nothing, exit 0, nothing written', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const old = { CALLIGRAM_TEST_NODE_MAJOR: '18' };
  const a = await run(sb, 'session-start', payload(sb), old);
  assert.equal(a.code, 0); assert.match(JSON.parse(a.out).systemMessage, /Node\.js 22/);
  for (const ev of ['stop', 'session-end']) { const r = await run(sb, ev, payload(sb), old); assert.equal(r.code, 0); assert.equal(r.out, ''); }
  assert.equal(existsSync(sb.home), false);
});
test('session-end on a new project sweeps but prints nothing', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'last words' })]);
  const r = await run(sb, 'session-end', payload(sb));
  assert.equal(r.code, 0); assert.equal(r.out, '');
  await waitFor(() => readArchive(sb, slugOf(sb.cwd)).records.length === 1);
  await waitFor(() => sweepsDone(sb) === 1);
  await sweepsExited(sb, 1);
});
test('session-end with stdin that never closes still exits 0, prints nothing and is quick', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const started = Date.now();
  const c = spawn(process.execPath, [HOOK, 'session-end'], { env: { ...process.env, ...sb.env } });
  t.after(() => c.stdin.end());
  let out = ''; c.stdout.on('data', (d) => (out += d));
  const code = await new Promise((resolve) => c.on('close', resolve));
  assert.equal(code, 0); assert.equal(out, '');
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
});
test('session-start with a saved archive returns additionalContext promptly', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const slug = slugOf(sb.cwd);
  writeProject(sb.home, slug);
  writeReplies(sb, slug, '2026-12-02', [{ text: `CANARY-ENTRY ${'word '.repeat(60)}`, session: 'old-session' }]);
  const r = await run(sb, 'session-start', JSON.stringify({ ...JSON.parse(payload(sb)), source: 'startup' }));
  assert.equal(r.code, 0);
  assert.ok(r.ms < 8000, `took ${r.ms} ms`); // guards a hang or a full archive scan, not speed: a loaded parallel suite adds seconds
  assert.match(JSON.parse(r.out).hookSpecificOutput.additionalContext, /CANARY-ENTRY/);
  await sweepsExited(sb, 1);
});
test('the real scripts/hook.mjs session-end returns in under 2 seconds and writes the mark', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'u1', ts: ts(1), text: 'bye' })]);
  const r = await run(sb, 'session-end', payload(sb));
  assert.equal(r.code, 0); assert.equal(r.out, '');
  assert.ok(r.ms < 2000, `took ${r.ms} ms`);
  assert.equal(existsSync(path.join(projectPaths(sb.home, slugOf(sb.cwd)).state, 'ended', 's1.json')), true);
  await waitFor(() => sweepsDone(sb) === 1);
  await sweepsExited(sb, 1);
});
test('the real scripts/hook.mjs with a precomputed reminder returns in under 1.5 seconds and lib/reminder.mjs imports neither corpus.mjs nor text.js', async (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const slug = slugOf(sb.cwd);
  const p = writeProject(sb.home, slug, { memory: 'off' });
  mkdirSync(p.state, { recursive: true });
  const id = createPicture(p, { range: { kind: 'all' }, style: 'fill', image: { ext: 'png', bytes: PNG_1PX }, now: new Date() }).id;
  writeJsonAtomic(p.reminder, { v: 1, picture: id, name: 'your picture of the whole project', level: 2, n: 9000, missing: 23000, sessions: null, open: null, at: new Date().toISOString() });
  markNoticeShown(p, new Date());
  const r = await run(sb, 'session-start', JSON.stringify({ ...JSON.parse(payload(sb)), source: 'startup' }));
  assert.equal(r.code, 0);
  assert.ok(r.ms < 1500, `took ${r.ms} ms`);
  assert.deepEqual(JSON.parse(r.out), { systemMessage: 'Calligram: your picture of the whole project is at sharpness 2 (23,000 more characters to sharpness 3).' });
  const src = readFileSync(fileURLToPath(new URL('../lib/reminder.mjs', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /corpus|text\.js/);
  await sweepsExited(sb, 1);
});
