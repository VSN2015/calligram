import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { makeSandbox, FOLDER, ts, asst, writeTranscript, readLogs } from './helpers/sandbox.mjs';
import { mkRepo, mkWorktree, slugOf } from './helpers/gitfix.mjs';
import { handleHook, readStdin, HOOK_EVENTS } from '../lib/hook.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { noticeMessage, markNoticeShown } from '../lib/notice.mjs';
import { writeProject, writeReplies, PNG_1PX } from './helpers/fakeproject.mjs';
import { createPicture } from '../lib/pictures.mjs';
import { ensureDir, writeJsonAtomic } from '../lib/fsutil.mjs';
import { HEALTH_WARNING } from '../lib/health.mjs';

const tpath = (sb, folder = FOLDER, session = 's1') => path.join(sb.claude, 'projects', folder, `${session}.jsonl`);
const input = (sb, o = {}) => JSON.stringify({ session_id: 's1', cwd: sb.cwd, hook_event_name: 'x', transcript_path: tpath(sb, o.folder, o.session), ...o.extra });
const call = (sb, event, stdinText, spawns = []) => handleHook({ event, stdinText, env: sb.env, homedir: sb.homedir, spawnSweep: (a) => spawns.push(a) });
const rec = (n, cwd) => asst({ uuid: `u${n}`, ts: ts(n), text: 't', cwd });

test('events are session-start, stop, session-end', () => assert.deepEqual(HOOK_EVENTS, ['session-start', 'stop', 'session-end']));

test('session-start spawns one sweep for the session and shows the notice once', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const r1 = call(sb, 'session-start', input(sb), spawns);
  assert.deepEqual(JSON.parse(r1.stdout), { systemMessage: noticeMessage(projectPaths(sb.home, slugOf(sb.cwd))) });
  assert.deepEqual(spawns, [{ transcriptPath: tpath(sb), cwd: sb.cwd, env: sb.env, homedir: sb.homedir }]);
  const r2 = call(sb, 'session-start', input(sb), spawns);
  assert.equal(r2.stdout, ''); assert.equal(spawns.length, 2);
});
test('stop shows the notice when the plugin was enabled mid-session', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  assert.match(JSON.parse(call(sb, 'stop', input(sb)).stdout).systemMessage, /saving Claude's replies/);
  assert.equal(call(sb, 'stop', input(sb)).stdout, '');
});
const markFile = (sb) => path.join(projectPaths(sb.home, slugOf(sb.cwd)).state, 'start', 's1.jsonl.json');
test('session-start with source startup or resume (or none) writes a start mark before spawning; compact, clear and stop do not', (t) => {
  for (const [event, source, want, existing] of [['session-start', 'startup', true], ['session-start', 'resume', true], ['session-start', undefined, true],
    ['session-start', 'compact', false], ['session-start', 'clear', true], ['session-start', 'clear', false, true], ['session-start', 'compact', false, false], ['stop', undefined, false]]) {
    const sb = makeSandbox(); t.after(sb.cleanup);
    if (existing) writeTranscript(sb, FOLDER, 's1', []);
    let markAtSpawn = null;
    handleHook({ event, stdinText: JSON.stringify({ transcript_path: tpath(sb), cwd: sb.cwd, source }), env: sb.env, homedir: sb.homedir, now: () => new Date('2026-12-03T08:00:00.000Z'),
      spawnSweep: () => { markAtSpawn = existsSync(markFile(sb)); } });
    assert.equal(existsSync(markFile(sb)), want, `${event} ${source}`);
    if (want) { assert.equal(markAtSpawn, true); assert.deepEqual(JSON.parse(readFileSync(markFile(sb), 'utf8')), { v: 1, since: '2026-12-03T08:00:00.000Z' }); }
  }
});
test('session-end spawns a sweep but never prints or marks the notice', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  assert.equal(call(sb, 'session-end', input(sb), spawns).stdout, '');
  assert.equal(spawns.length, 1);
  assert.equal(existsSync(projectPaths(sb.home, slugOf(sb.cwd)).notice), false);
});
test('session-end leaves state/ended/<session>.json with the time and prints nothing; start and stop leave none; an unwritable state folder is logged and never breaks the hook', (t) => {
  const mark = (sb) => path.join(projectPaths(sb.home, slugOf(sb.cwd)).state, 'ended', 's1.json');
  const at = (sb, event) => handleHook({ event, stdinText: input(sb), env: sb.env, homedir: sb.homedir, now: () => new Date('2026-12-03T08:00:00.000Z'), spawnSweep: () => {} });
  const sb = makeSandbox(); t.after(sb.cleanup);
  assert.equal(at(sb, 'session-end').stdout, '');
  assert.deepEqual(JSON.parse(readFileSync(mark(sb), 'utf8')), { v: 1, at: '2026-12-03T08:00:00.000Z' });
  for (const event of ['session-start', 'stop']) {
    const s2 = makeSandbox(); t.after(s2.cleanup);
    at(s2, event); assert.equal(existsSync(mark(s2)), false, event);
  }
  const s3 = makeSandbox(); t.after(s3.cleanup);
  const st = projectPaths(s3.home, slugOf(s3.cwd)).state;
  ensureDir(st); writeFileSync(path.join(st, 'ended'), 'a file, not a folder');
  assert.equal(at(s3, 'session-end').stdout, '');
  assert.match(readLogs(s3), /ended_mark_failed/);
});
test('bad input prints nothing, spawns nothing, creates nothing, and is logged', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  for (const bad of ['', 'not json', '[]', '{}', '{"transcript_path":5}', '{"transcript_path":"/a/../x.jsonl"}', '{"transcript_path":"x.jsonl"}'])
    assert.deepEqual(call(sb, 'session-start', bad, spawns), { stdout: '' }, bad);
  assert.equal(spawns.length, 0);
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
  assert.match(readLogs(sb), /hook_bad_input/);
});
test('Windows-style transcript paths are accepted', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const p = 'C:\\Users\\u\\.claude\\projects\\C--Users-u-app\\abc.jsonl';
  call(sb, 'stop', JSON.stringify({ transcript_path: p, cwd: sb.cwd }), spawns);
  assert.equal(spawns[0].transcriptPath, p);
});
test('a failing spawn is logged and the notice still works', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const r = handleHook({ event: 'session-start', stdinText: input(sb), env: sb.env, homedir: sb.homedir, spawnSweep: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } });
  assert.match(JSON.parse(r.stdout).systemMessage, /Calligram/);
  assert.match(readLogs(sb), /hook_spawn_failed/);
});
test('readStdin returns what arrived and gives up on a stream that never ends', async () => {
  assert.equal(await readStdin(Readable.from(['{"a":', '1}']), 1000), '{"a":1}');
  const never = new Readable({ read() {} }); never.push('{"a":1}');
  assert.equal(await readStdin(never, 100), '{"a":1}');
});
test('a hook cwd that moved into another repo still uses the project of the starting directory', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, a), rec(2, b)]);
  const r = call(sb, 'stop', input(sb, { folder: '-a', extra: { cwd: b } }), spawns);
  assert.ok(JSON.parse(r.stdout).systemMessage.includes(slugOf(a)));
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(a)]);
  assert.equal(spawns.length, 1);
});
test('the notice is shown once per repo, not once per worktree', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const repo = mkRepo(sb, 'app'); const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-wt'), 'wt');
  writeTranscript(sb, '-app', 's1', [{ type: 'mode' }, rec(1, repo)]);
  writeTranscript(sb, '-app-wt', 's2', [{ type: 'mode' }, rec(2, wt)]);
  const first = call(sb, 'session-start', input(sb, { folder: '-app', session: 's1', extra: { cwd: repo } }), spawns);
  const second = call(sb, 'session-start', input(sb, { folder: '-app-wt', session: 's2', extra: { cwd: wt } }), spawns);
  assert.match(JSON.parse(first.stdout).systemMessage, /saving Claude's replies/);
  assert.equal(second.stdout, '');
  assert.equal(spawns.length, 2);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(repo)]);
});
test('a degraded project shows the capture warning once per local day, never at session-end, and not once healthy again', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const p = projectPaths(sb.home, slugOf(sb.cwd));
  const at = (iso, event = 'stop') => handleHook({ event, stdinText: input(sb), env: sb.env, homedir: sb.homedir, now: () => new Date(iso), tz: 'UTC', spawnSweep: () => {} });
  const state = (status) => ({ v: 1, status, reason: status === 'ok' ? null : 'no_text', since: null, checkedAt: '2026-12-03T07:00:00.000Z', lastGoodAt: null, evidence: {} });
  at('2026-12-03T08:00:00.000Z');                                    // consumes the one-time notice
  writeJsonAtomic(p.health, state('degraded'));
  assert.deepEqual(JSON.parse(at('2026-12-03T09:00:00.000Z').stdout), { systemMessage: HEALTH_WARNING });
  assert.equal(at('2026-12-03T10:00:00.000Z').stdout, '');            // same local day
  assert.equal(at('2026-12-03T11:00:00.000Z', 'session-end').stdout, '');
  assert.deepEqual(JSON.parse(at('2026-12-04T09:00:00.000Z', 'session-start').stdout), { systemMessage: HEALTH_WARNING }); // next day
  writeJsonAtomic(p.health, state('ok'));
  assert.equal(at('2026-12-05T09:00:00.000Z').stdout, '');            // cleared by itself
});
test('the one-time notice goes first; the capture warning waits for the next hook', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const p = projectPaths(sb.home, slugOf(sb.cwd)); ensureDir(p.dir);
  writeJsonAtomic(p.health, { v: 1, status: 'degraded', reason: 'no_text', since: null, checkedAt: '2026-12-03T07:00:00.000Z', lastGoodAt: null, evidence: {} });
  const at = (iso) => handleHook({ event: 'stop', stdinText: input(sb), env: sb.env, homedir: sb.homedir, now: () => new Date(iso), tz: 'UTC', spawnSweep: () => {} });
  assert.match(JSON.parse(at('2026-12-03T08:00:00.000Z').stdout).systemMessage, /saving Claude's replies/);
  assert.deepEqual(JSON.parse(at('2026-12-03T08:05:00.000Z').stdout), { systemMessage: HEALTH_WARNING });
});
test('a malformed .git entry fails closed: nothing spawned, no notice, the failure logged', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  writeTranscript(sb, '-bad', 's1', [{ type: 'mode' }, rec(1, bad)]);
  assert.deepEqual(call(sb, 'session-start', input(sb, { folder: '-bad' }), spawns), { stdout: '' });
  assert.equal(spawns.length, 0);
  assert.equal(existsSync(path.join(sb.home, 'projects')), false);
  assert.match(readLogs(sb), /hook_bind_failed/);
});
test('an unsafe data root (a regular file): nothing spawned, nothing written, not even a log', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const spawns = [];
  writeFileSync(sb.home, 'x');
  writeTranscript(sb, FOLDER, 's1', [rec(1, sb.cwd)]);
  assert.deepEqual(call(sb, 'session-start', input(sb), spawns), { stdout: '' });
  assert.equal(spawns.length, 0);
  assert.equal(readFileSync(sb.home, 'utf8'), 'x');
});
test('readStdin keeps a multi-byte character that is split across two chunks', async () => {
  const b = Buffer.from('{"a":"é"}');
  const cut = b.indexOf(0xc3) + 1;
  assert.equal(await readStdin(Readable.from([b.subarray(0, cut), b.subarray(cut)], { objectMode: false }), 1000), '{"a":"é"}');
});

const wcall = (sb, event, stdinText, extra) => handleHook({ event, stdinText, env: sb.env, homedir: sb.homedir, spawnSweep: () => {}, ...extra });
test('session-start starts the worker once when none is alive, and only then', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const started = [];
  const run = (event, alive) => wcall(sb, event, input(sb), { env: { ...sb.env, CALLIGRAM_NO_WORKER: undefined },
    spawnWorker: (a) => started.push(a), workerAlive: () => alive });
  run('session-start', false); assert.equal(started.length, 1);
  assert.deepEqual(started[0], { env: { ...sb.env, CALLIGRAM_NO_WORKER: undefined }, homedir: sb.homedir });
  run('session-start', true); assert.equal(started.length, 1);
  run('stop', false); run('session-end', false); assert.equal(started.length, 1);
});
test('no worker is started for bad input, a failed binding, or when CALLIGRAM_NO_WORKER is set', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const started = [];
  writeTranscript(sb, '-bad', 's1', [{ type: 'mode' }, rec(1, path.join(sb.root, 'work', 'bad'))]);
  const extra = { env: { ...sb.env, CALLIGRAM_NO_WORKER: undefined }, spawnWorker: (a) => started.push(a), workerAlive: () => false };
  wcall(sb, 'session-start', 'not json', extra);
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  wcall(sb, 'session-start', input(sb, { folder: '-bad' }), extra);
  wcall(sb, 'session-start', input(sb), { ...extra, env: sb.env });
  assert.equal(started.length, 0);
});
test('a worker that cannot be spawned is logged and never breaks the hook', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup);
  const r = wcall(sb, 'session-start', input(sb), { env: { ...sb.env, CALLIGRAM_NO_WORKER: undefined },
    spawnWorker: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); }, workerAlive: () => false });
  assert.match(JSON.parse(r.stdout).systemMessage, /saving Claude's replies/);
  assert.match(readLogs(sb), /"code":"EACCES".*"event":"worker_spawn_failed"/);
});

test('CALLIGRAM_HEADLESS makes the hook a no-op: no sweep, no worker, no home, empty output', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const started = []; const spawns = [];
  const r = handleHook({ event: 'session-start', stdinText: input(sb), env: { ...sb.env, CALLIGRAM_HEADLESS: '1', CALLIGRAM_NO_WORKER: undefined }, homedir: sb.homedir, spawnSweep: (a) => spawns.push(a), spawnWorker: (a) => started.push(a), workerAlive: () => false });
  assert.deepEqual(r, { stdout: '' });
  assert.deepEqual([spawns, started], [[], []]);
  assert.equal(existsSync(sb.home), false);
});

const memProject = (sb, fields = {}) => {
  const slug = slugOf(sb.cwd);
  writeProject(sb.home, slug, fields);
  writeReplies(sb, slug, '2026-12-02', [{ text: `CANARY-MEMORY ${'word '.repeat(60)}`, session: 'old-session' }]);
  const p = projectPaths(sb.home, slug); ensureDir(p.state);
  return p;
};
const withSource = (sb, source) => JSON.stringify({ transcript_path: tpath(sb), cwd: sb.cwd, source });
const NOW = () => new Date('2026-12-03T08:00:00.000Z');
const startAt = (sb, source) => handleHook({ event: 'session-start', stdinText: withSource(sb, source), env: sb.env, homedir: sb.homedir, now: NOW, tz: 'UTC', spawnSweep: () => {} });
test('session-start with startup or clear carries the saved closing replies as additionalContext; resume and compact do not', (t) => {
  for (const source of ['startup', 'clear', undefined]) {
    const sb = makeSandbox(); t.after(sb.cleanup); const p = memProject(sb); markNoticeShown(p, NOW());
    const o = JSON.parse(startAt(sb, source).stdout);
    assert.equal(o.hookSpecificOutput.hookEventName, 'SessionStart', String(source));
    assert.match(o.hookSpecificOutput.additionalContext, /CANARY-MEMORY/);
    assert.equal('systemMessage' in o, false);
  }
  for (const source of ['resume', 'compact']) {
    const sb = makeSandbox(); t.after(sb.cleanup); const p = memProject(sb); markNoticeShown(p, NOW());
    assert.equal(startAt(sb, source).stdout, '', source);
  }
});
test('first run: the notice and the context go out in one JSON with exactly two keys', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = memProject(sb);
  const o = JSON.parse(startAt(sb, 'startup').stdout);
  assert.deepEqual(Object.keys(o).sort(), ['hookSpecificOutput', 'systemMessage']);
  assert.equal(o.systemMessage, noticeMessage(p));
  assert.match(o.hookSpecificOutput.additionalContext, /CANARY-MEMORY/);
});
test('the capture warning and the context also share one JSON', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = memProject(sb); markNoticeShown(p, NOW());
  writeJsonAtomic(p.health, { v: 1, status: 'degraded', reason: 'no_text', since: null, checkedAt: '2026-12-03T07:00:00.000Z', lastGoodAt: null, evidence: {} });
  const o = JSON.parse(startAt(sb, 'startup').stdout);
  assert.equal(o.systemMessage, HEALTH_WARNING);
  assert.match(o.hookSpecificOutput.additionalContext, /CANARY-MEMORY/);
});
test('an unexpected memory error is logged as memory_failed with a code or name only, and the hook still prints its other output', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = memProject(sb);
  const boom = () => { throw new TypeError('SECRET-STORED-TEXT'); };
  const r = handleHook({ event: 'session-start', stdinText: withSource(sb, 'startup'), env: sb.env, homedir: sb.homedir, now: NOW, tz: 'UTC', spawnSweep: () => {}, memory: boom });
  assert.deepEqual(JSON.parse(r.stdout), { systemMessage: noticeMessage(p) });
  const logs = readLogs(sb);
  assert.match(logs, /"code":"TypeError"/); assert.ok(logs.includes('memory_failed')); assert.ok(!logs.includes('SECRET-STORED-TEXT'));
});
test('memory off gives only the systemMessage; an empty archive gives nothing once the notice is shown', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); memProject(sb, { memory: 'off' });
  assert.deepEqual(Object.keys(JSON.parse(startAt(sb, 'startup').stdout)), ['systemMessage']);
  const sb2 = makeSandbox(); t.after(sb2.cleanup);
  const p2 = projectPaths(sb2.home, slugOf(sb2.cwd)); ensureDir(p2.state); markNoticeShown(p2, NOW());
  assert.equal(startAt(sb2, 'startup').stdout, '');
});
test('the session being started is not loaded into its own context', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const p = memProject(sb); markNoticeShown(p, NOW());
  assert.equal(handleHook({ event: 'session-start', stdinText: JSON.stringify({ transcript_path: tpath(sb, FOLDER, 'old-session'), cwd: sb.cwd, source: 'startup' }), env: sb.env, homedir: sb.homedir, now: NOW, tz: 'UTC', spawnSweep: () => {} }).stdout, '');
});

const remProject = (sb, range, rem = {}) => {
  const p = memProject(sb); markNoticeShown(p, NOW());
  const id = createPicture(p, { range, style: 'fill', image: { ext: 'png', bytes: PNG_1PX }, now: new Date(2026, 11, 3, 10) }).id;
  const put = (o = {}) => writeJsonAtomic(p.reminder, { v: 1, picture: id, name: 'your picture for 2026-12-03', level: 2, n: 9000, missing: 23000, sessions: 5, open: 'CANARY-OPEN', at: NOW().toISOString(), ...rem, ...o });
  put();
  return { p, put };
};
const stopAt = (sb) => handleHook({ event: 'stop', stdinText: withSource(sb, undefined), env: sb.env, homedir: sb.homedir, now: NOW, tz: 'UTC', spawnSweep: () => {} });
test('on session-start the JSON has the reminder only in systemMessage and additionalContext holds none of its words; on stop only a level-up line, in systemMessage', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const { put } = remProject(sb, { kind: 'day', anchor: '2026-12-03' });
  const o = JSON.parse(startAt(sb, 'startup').stdout);
  assert.deepEqual(Object.keys(o).sort(), ['hookSpecificOutput', 'systemMessage']);
  assert.match(o.systemMessage, /^Calligram: your picture for 2026-12-03 is at sharpness 2 .*CANARY-OPEN"$/);
  assert.match(o.hookSpecificOutput.additionalContext, /CANARY-MEMORY/);
  for (const w of ['sharpness', 'CANARY-OPEN', 'Calligram:', '23,000']) assert.ok(!o.hookSpecificOutput.additionalContext.includes(w), w);
  assert.equal(stopAt(sb).stdout, '');
  put({ level: 3, missing: 50 });
  assert.deepEqual(JSON.parse(stopAt(sb).stdout), { systemMessage: 'Calligram: your picture for 2026-12-03 just reached sharpness 3. 50 more characters to sharpness 4.' });
  assert.equal(startAt(sb, 'startup').stdout.includes('"systemMessage"'), false); // already reminded today
});
test('the first-use notice and the health warning still take the systemMessage slot before a reminder', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); const { p } = remProject(sb, { kind: 'day', anchor: '2026-12-03' });
  writeJsonAtomic(p.health, { v: 1, status: 'degraded', reason: 'no_text', since: null, checkedAt: '2026-12-03T07:00:00.000Z', lastGoodAt: null, evidence: {} });
  assert.equal(JSON.parse(startAt(sb, 'startup').stdout).systemMessage, HEALTH_WARNING);
  const sb2 = makeSandbox(); t.after(sb2.cleanup); const r2 = remProject(sb2, { kind: 'day', anchor: '2026-12-03' });
  rmSync(r2.p.notice, { force: true });
  const o = JSON.parse(startAt(sb2, 'startup').stdout);
  assert.equal(o.systemMessage, noticeMessage(r2.p));
});
