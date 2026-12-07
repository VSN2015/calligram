import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, statSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { makeSandbox, FOLDER, ts, asst, userRec, writeTranscript, appendTranscript, readArchive, readLogs } from './helpers/sandbox.mjs';
import { mkRepo, mkWorktree, slugOf } from './helpers/gitfix.mjs';
import { sweep } from '../lib/sweep.mjs';
import { projectPaths } from '../lib/paths.mjs';
import { canonicalize } from '../lib/gitroot.mjs';
import { loadCursors } from '../lib/cursors.mjs';
import { readJsonFile, ensurePrivateRoot } from '../lib/fsutil.mjs';

const T = (t) => { const sb = makeSandbox(); t.after(sb.cleanup); return sb; };
const run = (sb, o = {}) => sweep({ folder: FOLDER, cwd: sb.cwd, env: sb.env, homedir: sb.homedir, tz: 'UTC', ...o });
const rec = (n, text, o = {}) => asst({ uuid: `u${n}`, ts: ts(n), text, ...o });
const pick = (s, ks) => Object.fromEntries(ks.map((k) => [k, s[k]]));
const slug = (sb) => slugOf(sb.cwd);

test('blocks of one message are linked through msg; thinking and tool_use between them are skipped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'first', { msg: 'msg_A' }),
    asst({ uuid: 'u2', ts: ts(2), msg: 'msg_A', block: { type: 'thinking', thinking: 'x', signature: 's' } }),
    asst({ uuid: 'u3', ts: ts(3), msg: 'msg_A', block: { type: 'tool_use', id: 't', name: 'Bash', input: {} } }),
    rec(4, 'second', { msg: 'msg_A' }), rec(5, 'third', { msg: 'msg_B' })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => [x.uuid, x.msg, x.text]), [['u1', 'msg_A', 'first'], ['u4', 'msg_A', 'second'], ['u5', 'msg_B', 'third']]);
  assert.deepEqual(pick(r.stats, ['written', 'nonText']), { written: 3, nonText: 2 });
});
test('a uuid repeated across two transcript files is archived once', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a'), rec(2, 'b')]);
  writeTranscript(sb, FOLDER, 's2', [rec(1, 'a'), rec(3, 'c')]); // resumed copy repeats u1
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
  assert.deepEqual(pick(r.stats, ['written', 'duplicates']), { written: 3, duplicates: 1 });
});
test('sidechain, user, synthetic and API-error records are skipped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'keep'), rec(2, 'agent', { sidechain: true }), userRec({ uuid: 'u3', ts: ts(3), text: 'q' }),
    rec(4, 'API Error', { extra: { isApiErrorMessage: true } })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['keep']);
  assert.deepEqual(pick(r.stats, ['sidechain', 'ignored', 'synthetic']), { sidechain: 1, ignored: 1, synthetic: 1 });
});
test('a half-written last line is skipped, then picked up by the next sweep', async (t) => {
  const sb = T(t);
  const full = JSON.stringify(rec(3, 'third'));
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'one'), rec(2, 'two'), full.slice(0, 40)], { finalNewline: false });
  const r1 = await run(sb);
  assert.deepEqual(pick(r1.stats, ['written', 'partialTail', 'invalid']), { written: 2, partialTail: 1, invalid: 0 });
  appendTranscript(f, [full.slice(40)], { finalNewline: true });
  const r2 = await run(sb);
  assert.equal(r2.stats.written, 1);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
});
test('a complete last line that only lacks its newline is accepted once', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'one'), rec(2, 'two')], { finalNewline: false });
  assert.equal((await run(sb)).stats.written, 2);
  appendTranscript(f, [], { finalNewline: true }); // the newline arrives late
  assert.equal((await run(sb)).stats.written, 0);
});
test('unknown record shapes are skipped and counted without crashing', async (t) => {
  const sb = T(t);
  const noUuid = rec(9, 'x'); delete noUuid.uuid;
  writeTranscript(sb, FOLDER, 's1', ['42', JSON.stringify(noUuid), JSON.stringify(rec(8, 'x', { extra: { timestamp: 'nope' } })),
    JSON.stringify({ type: 'assistant', uuid: 'c', timestamp: ts(7), message: { content: 'str' } }),
    '{"type":"hologram"}', '{oops', JSON.stringify(rec(1, 'ok'))]);
  const r = await run(sb);
  assert.deepEqual(pick(r.stats, ['unknown', 'invalid', 'ignored', 'written']), { unknown: 4, invalid: 1, ignored: 1, written: 1 });
});
test('days are partitioned by the local calendar day under two time zones', async (t) => {
  const mk = () => { const sb = T(t); writeTranscript(sb, FOLDER, 's1', [asst({ uuid: 'a', ts: '2026-12-03T23:30:00.000Z', text: 'late' }), asst({ uuid: 'b', ts: '2026-12-03T02:00:00.000Z', text: 'early' })]); return sb; };
  const vn = mk(); await run(vn, { tz: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(readArchive(vn, slug(vn)).files, ['2026-12-03.jsonl', '2026-12-04.jsonl']);
  const la = mk(); await run(la, { tz: 'America/Los_Angeles' });
  assert.deepEqual(readArchive(la, slug(la)).files, ['2026-12-02.jsonl', '2026-12-03.jsonl']);
});
test('running the sweep twice adds nothing and leaves the files byte-identical', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a'), rec(2, 'b')]);
  await run(sb);
  const dir = projectPaths(sb.home, slug(sb)).replies;
  const before = readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8'));
  const r = await run(sb);
  assert.equal(r.stats.written, 0);
  assert.deepEqual(readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8')), before);
});
test('a reply appended later is archived by the next sweep, once', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  await run(sb);
  appendTranscript(f, [rec(2, 'b')]);
  assert.equal((await run(sb)).stats.written, 1);
  assert.equal((await run(sb)).stats.written, 0);
  assert.equal(readArchive(sb, slug(sb)).records.length, 2);
});
test('forgetBefore is honoured, inclusive, even though transcripts still hold older text', async (t) => {
  const sb = T(t);
  const p = projectPaths(sb.home, slug(sb));
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug: slug(sb), forgetBefore: ts(2) }));
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'gone'), rec(2, 'gone too (equal)'), rec(3, 'kept')]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['kept']);
  assert.equal(r.stats.forgotten, 2);
});
test('the first sweep of a newly enabled project imports everything the transcripts hold', async (t) => {
  const sb = T(t);
  const day = (d, n) => asst({ uuid: `d${d}-${n}`, ts: `2026-11-${String(d).padStart(2, '0')}T09:0${n}:00.000Z`, text: `day ${d} reply ${n}` });
  writeTranscript(sb, FOLDER, 'a', [day(8, 1), day(8, 2), day(20, 1)]);
  writeTranscript(sb, FOLDER, 'b', [day(25, 1), day(30, 1)]);
  writeTranscript(sb, FOLDER, 'c', [asst({ uuid: 'dec', ts: '2026-12-03T09:00:00.000Z', text: 'today' }), day(8, 1)]);
  const r = await run(sb);
  assert.deepEqual(pick(r.stats, ['files', 'written', 'duplicates']), { files: 3, written: 6, duplicates: 1 });
  assert.deepEqual(readArchive(sb, slug(sb)).files, ['2026-11-08.jsonl', '2026-11-20.jsonl', '2026-11-25.jsonl', '2026-11-30.jsonl', '2026-12-03.jsonl']);
  assert.deepEqual(JSON.parse(readFileSync(projectPaths(sb.home, slug(sb)).projectJson, 'utf8')),
    { v: 1, slug: slug(sb), path: canonicalize(sb.cwd), name: 'plain', folders: [FOLDER] });
});
test('logs contain counts but never reply text', async (t) => {
  const sb = T(t);
  const SECRET = 'ZEBRA-SECRET-42';
  writeTranscript(sb, FOLDER, 's1', [rec(1, `reply ${SECRET}`), `{"text":"${SECRET}`, JSON.stringify({ type: 'assistant', uuid: 'x', timestamp: ts(2), message: { content: `${SECRET}` } })]);
  await run(sb); await run(sb);
  const logs = readLogs(sb);
  assert.match(logs, /"event":"sweep_done"/);
  assert.equal(logs.includes(SECRET), false);
});
test('transcripts come from CLAUDE_CONFIG_DIR and the archive goes under CALLIGRAM_HOME, nowhere else', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  await run(sb);
  assert.equal(readArchive(sb, slug(sb)).records.length, 1);
  assert.deepEqual(readdirSync(sb.root).sort(), ['claude', 'home', 'userhome', 'work']);
});
test('two repos with the same name stay apart', async (t) => {
  const sb = T(t);
  const a = mkRepo(sb, 'app'); const other = path.join(sb.root, 'work', 'other'); mkdirSync(path.join(other, 'app', '.git'), { recursive: true });
  const b = path.join(other, 'app');
  writeTranscript(sb, '-a', 's1', [rec(1, 'text of A', { cwd: a })]);
  writeTranscript(sb, '-b', 's2', [rec(2, 'text of B', { cwd: b })]);
  await run(sb, { folder: '-a' });
  assert.deepEqual(readArchive(sb, slugOf(a)).records.map((x) => x.text), ['text of A']);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(a)]);
  await run(sb, { folder: '-b' });
  assert.notEqual(slugOf(a), slugOf(b));
  assert.deepEqual(readArchive(sb, slugOf(b)).records.map((x) => x.text), ['text of B']);
});
test('two worktrees of one repo share one project without duplicates, and a sweep reads only its own folder', async (t) => {
  const sb = T(t);
  const repo = mkRepo(sb, 'app'); const wt = mkWorktree(path.join(repo, '.git'), path.join(sb.root, 'work', 'app-wt'), 'wt');
  writeTranscript(sb, '-app', 's1', [rec(1, 'main one', { cwd: repo }), rec(2, 'shared', { cwd: repo })]);
  writeTranscript(sb, '-app-wt', 's2', [rec(2, 'shared', { cwd: wt }), rec(3, 'worktree three', { cwd: wt })]);
  const ra = await run(sb, { folder: '-app' });
  assert.equal(ra.slug, slugOf(repo));
  assert.deepEqual(readArchive(sb, slugOf(repo)).records.map((x) => x.uuid), ['u1', 'u2']); // the other folder is not read
  const rb = await run(sb, { folder: '-app-wt' });
  assert.equal(rb.slug, slugOf(repo));
  assert.deepEqual(pick(rb.stats, ['written', 'duplicates']), { written: 1, duplicates: 1 });
  assert.deepEqual(readArchive(sb, slugOf(repo)).records.map((x) => x.uuid), ['u1', 'u2', 'u3']);
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(repo)]);
  const p = projectPaths(sb.home, slugOf(repo));
  assert.deepEqual(JSON.parse(readFileSync(p.projectJson, 'utf8')).folders, ['-app', '-app-wt']);
  assert.deepEqual(Object.keys(loadCursors(p)).sort(), ['-app-wt/s2.jsonl', '-app/s1.jsonl']); // a later sweep of one folder keeps the other's cursors
});
test('a session whose cwd moved into another repo still archives into its starting directory\'s project', async (t) => {
  const sb = T(t);
  const a = mkRepo(sb, 'a'), b = mkRepo(sb, 'b');
  const f = writeTranscript(sb, '-a', 's1', [{ type: 'mode' }, rec(1, 'in a', { cwd: a }), rec(2, 'moved to b', { cwd: b })]);
  const r = await run(sb, { transcriptPath: f, folder: undefined, cwd: b });
  assert.equal(r.slug, slugOf(a));
  assert.deepEqual(readdirSync(path.join(sb.home, 'projects')), [slugOf(a)]);
  assert.equal(readArchive(sb, slugOf(a)).records.length, 2);
});
test('Vietnamese, emoji and newlines inside a reply are stored verbatim', async (t) => {
  const sb = T(t);
  const text = 'Mình đã sửa lỗi 👋\n\n- dòng một\r\n- dòng hai\t“trích dẫn”\u2028x';
  writeTranscript(sb, FOLDER, 's1', [rec(1, text)]);
  await run(sb);
  assert.equal(readArchive(sb, slug(sb)).records[0].text, text);
});
test('a transcript that shrinks is re-read without duplicates; one that vanishes is dropped from the cursors', async (t) => {
  const sb = T(t);
  const a = writeTranscript(sb, FOLDER, 'a', [rec(1, 'one'), rec(2, 'two'), rec(3, 'three')]);
  const b = writeTranscript(sb, FOLDER, 'b', [rec(4, 'four')]);
  await run(sb);
  writeFileSync(a, JSON.stringify(rec(1, 'one')) + '\n'); // replaced by a shorter file
  rmSync(b);
  const r = await run(sb);
  assert.equal(r.ok, true);
  assert.equal(r.stats.written, 0);
  assert.equal(readArchive(sb, slug(sb)).records.length, 4);
  assert.deepEqual(Object.keys(loadCursors(projectPaths(sb.home, slug(sb)))), [`${FOLDER}/a.jsonl`]);
});
test('fails closed when project.json is unreadable or its forgetBefore is bad', async (t) => {
  for (const [body, reason] of [['{"v":1,"forge', 'project_unreadable'], ['{"forgetBefore":"soon"}', 'bad_forget_before']]) {
    const sb = T(t);
    const p = projectPaths(sb.home, slug(sb));
    mkdirSync(p.dir, { recursive: true }); writeFileSync(p.projectJson, body);
    writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
    assert.deepEqual(await run(sb), { ok: false, reason });
    assert.deepEqual(readArchive(sb, slug(sb)).records, []);
    assert.equal(readFileSync(p.projectJson, 'utf8'), body);
  }
});
test('a malformed .git entry fails closed: nothing archived, nothing bound, the failure logged', async (t) => {
  const sb = T(t);
  const bad = path.join(sb.root, 'work', 'bad'); mkdirSync(bad); writeFileSync(path.join(bad, '.git'), 'nonsense');
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a', { cwd: bad })]);
  assert.deepEqual(await run(sb), { ok: false, reason: 'bad_git_entry' });
  assert.deepEqual(readdirSync(sb.home).sort(), ['logs']);
  assert.match(readLogs(sb), /sweep_failed/);
});
test('a time-zone change between sweeps does not archive a resumed copy twice', async (t) => {
  const sb = T(t);
  const r0 = asst({ uuid: 'u', ts: '2026-12-03T23:30:00.000Z', text: 'x' });
  writeTranscript(sb, FOLDER, 's1', [r0]);
  await run(sb, { tz: 'America/Los_Angeles' });
  writeTranscript(sb, FOLDER, 's2', [r0]);
  const r = await run(sb, { tz: 'Asia/Ho_Chi_Minh' });
  assert.deepEqual(pick(r.stats, ['written', 'duplicates']), { written: 0, duplicates: 1 });
});
test('an unsafe folder and a missing transcript folder are handled', async (t) => {
  const sb = T(t);
  assert.deepEqual(await run(sb, { folder: '..' }), { ok: false, reason: 'bad_folder' });
  const r = await run(sb); // no transcripts at all
  assert.equal(r.ok, true); assert.equal(r.stats.files, 0);
});
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('secrets are masked to the same length before writing, and the original exists nowhere under the data root', async (t) => {
  const sb = T(t);
  const SECRET = 'ghp_' + 'zQ9'.repeat(12); // 40 characters, built at run time
  const partial = '{"type":"assistant","uuid":"u9","message":{"content":[{"type":"text","text":"' + SECRET; // half-written tail
  writeTranscript(sb, FOLDER, 's1', [rec(1, `token: ${SECRET} ok`), `{"text":"${SECRET}`,
    JSON.stringify({ type: 'assistant', uuid: 'x', timestamp: ts(2), message: { content: SECRET } }), partial], { finalNewline: false });
  const r = await run(sb); await run(sb);
  assert.equal(r.stats.masked, 1);
  assert.equal(readArchive(sb, slug(sb)).records[0].text, `token: ${'*'.repeat(40)} ok`);
  for (const f of walk(sb.home)) assert.equal(readFileSync(f).includes(SECRET), false, f); // archive, logs, binding, cursors, health
});
test('replies listed in removed.json are never archived, by uuid or by msg, while the transcript still holds them', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb)); mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.removed, JSON.stringify({ v: 1, items: [{ uuid: 'u2', msg: null, removedAt: ts(0) }, { uuid: 'u3', msg: 'msg_B', removedAt: ts(0) }] }));
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'keep', { msg: 'msg_A' }), rec(2, 'gone by uuid', { msg: 'msg_A' }), rec(3, 'gone', { msg: 'msg_B' }),
    rec(4, 'late block of the deleted reply', { msg: 'msg_B' }), rec(5, 'keep too', { msg: 'msg_C' })]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u5']);
  assert.equal(r.stats.removed, 3);
  assert.equal((await run(sb)).stats.written, 0);
});
test('fails closed when removed.json is unreadable', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb)); mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.removed, '{nope');
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  assert.deepEqual(await run(sb), { ok: false, reason: 'removed_unreadable' });
  assert.deepEqual(readArchive(sb, slug(sb)).records, []);
});
test('a sweep that reads lots of data but recognises no assistant record degrades health after two sweeps, and clears when a reply appears', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb));
  const junk = (n) => Array.from({ length: n }, () => ({ type: 'attachment', x: 1 }));
  const f = writeTranscript(sb, FOLDER, 's1', junk(120));
  await run(sb); assert.equal(readJsonFile(p.health).value.status, 'ok');
  appendTranscript(f, junk(120)); await run(sb);
  assert.deepEqual(pick(readJsonFile(p.health).value, ['status', 'reason']), { status: 'degraded', reason: 'no_assistant' });
  appendTranscript(f, [rec(1, 'back')]); await run(sb);
  assert.deepEqual(pick(readJsonFile(p.health).value, ['status', 'reason']), { status: 'ok', reason: null });
});
test('a short session that only ran tools never degrades health', async (t) => {
  const sb = T(t); const p = projectPaths(sb.home, slug(sb));
  const tool = (n) => asst({ uuid: `t${n}`, ts: ts(n), block: { type: 'tool_use', id: `x${n}`, name: 'Bash', input: {} } });
  const f = writeTranscript(sb, FOLDER, 's1', Array.from({ length: 15 }, (_, i) => tool(i)));
  await run(sb);
  appendTranscript(f, Array.from({ length: 15 }, (_, i) => tool(100 + i))); await run(sb);
  assert.equal(readJsonFile(p.health).value.status, 'ok');
});
test('a dotfiles repo at the home directory does not merge the folders under it into one project', async (t) => {
  const sb = T(t); mkdirSync(path.join(sb.userHome, '.git'));
  const a = path.join(sb.userHome, 'a'), b = path.join(sb.userHome, 'b'); mkdirSync(a); mkdirSync(b);
  writeTranscript(sb, '-a', 's1', [rec(1, 'in a', { cwd: a })]); writeTranscript(sb, '-b', 's2', [rec(2, 'in b', { cwd: b })]);
  const ra = await run(sb, { folder: '-a' }), rb = await run(sb, { folder: '-b' });
  assert.deepEqual([ra.slug, rb.slug], [slugOf(a), slugOf(b)]);
  assert.notEqual(ra.slug, rb.slug);
});
test('archive and state are owner-only on POSIX', { skip: process.platform === 'win32' }, async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  await run(sb);
  const p = projectPaths(sb.home, slug(sb));
  for (const x of [sb.home, path.join(sb.home, 'folders'), p.dir, p.replies, path.join(p.replies, readdirSync(p.replies)[0]), p.projectJson]) assert.equal(statSync(x).mode & 0o077, 0, x);
});

test('a transcript folder shared with another start directory: foreign sessions are not archived and not reopened', async (t) => {
  const sb = T(t);
  const other = path.join(sb.root, 'work', 'plain_');
  mkdirSync(other, { recursive: true });
  const mineF = writeTranscript(sb, FOLDER, 's1', [rec(1, 'mine', { cwd: sb.cwd })]);
  const foreignF = writeTranscript(sb, FOLDER, 's2', [rec(2, 'foreign', { cwd: other })]);
  const r1 = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['mine']);
  assert.equal(r1.stats.foreignStart, 1);
  const cur = loadCursors(projectPaths(sb.home, slug(sb)));
  assert.equal(cur[`${FOLDER}/s2.jsonl`].foreign, true);
  assert.equal(cur[`${FOLDER}/s1.jsonl`].startOk, true);
  rmSync(foreignF); writeFileSync(foreignF, ''); // would be archived if it were read again
  appendTranscript(foreignF, [rec(3, 'foreign again', { cwd: sb.cwd })]);
  appendTranscript(mineF, [rec(4, 'mine two', { cwd: sb.cwd })]);
  const r2 = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['mine', 'mine two']);
  assert.equal(r2.stats.foreignStart, 0);
});
test('a transcript without any cwd is still archived and not marked', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'no cwd')]);
  await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['no cwd']);
  assert.equal(loadCursors(projectPaths(sb.home, slug(sb)))[`${FOLDER}/s1.jsonl`].startOk, undefined);
});

test('a data root with loose permissions is tightened to 0700 by a sweep', async (t) => {
  if (process.platform === 'win32') return t.skip('POSIX modes');
  const sb = T(t);
  mkdirSync(sb.home, { mode: 0o755 }); chmodSync(sb.home, 0o755);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  assert.equal((await run(sb)).ok, true);
  assert.equal(statSync(sb.home).mode & 0o777, 0o700);
});
test('a data root that is a regular file is unsafe: nothing is written', async (t) => {
  const sb = T(t);
  writeFileSync(sb.home, 'x');
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a')]);
  assert.deepEqual(await run(sb), { ok: false, reason: 'unsafe_home' });
  assert.equal(readFileSync(sb.home, 'utf8'), 'x');
  assert.equal(ensurePrivateRoot(sb.home), false);
});

test('a line that makes processing throw is counted invalid and does not stall the rest of the file', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'before'), asst({ uuid: 'ux', ts: '+275760-09-13T00:00:00.000Z', text: 'edge' }), rec(3, 'after')]);
  const r = await run(sb);
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.text), ['before', 'after']);
  assert.equal(r.stats.invalid, 1);
  assert.match(readLogs(sb), /"code":"RangeError".*"event":"line_failed"/);
  const r2 = await run(sb);
  assert.equal(r2.stats.invalid, 0); // the cursor moved past the bad line
});

// off means off: sessions that ran while the plugin was off are never captured
const tp = (sb, name) => path.join(sb.claude, 'projects', FOLDER, `${name}.jsonl`);
test('an existing project: a sweep triggered by one file does not open the other files', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]);
  await run(sb, { transcriptPath: tp(sb, 's1') }); // first sweep creates the project
  writeTranscript(sb, FOLDER, 's2', [rec(2, 'ran while off')]);
  const r = await run(sb, { transcriptPath: tp(sb, 's1') });
  assert.deepEqual(pick(r.stats, ['files', 'written', 'notTriggered']), { files: 1, written: 0, notTriggered: 1 });
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1']);
  assert.equal(`${FOLDER}/s2.jsonl` in loadCursors(projectPaths(sb.home, slug(sb))), false);
});
test('untriggered files keep their cursor entries', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]); writeTranscript(sb, FOLDER, 's2', [rec(2, 'two')]);
  await run(sb, { transcriptPath: tp(sb, 's1') }); // backfill reads both
  const before = loadCursors(projectPaths(sb.home, slug(sb)))[`${FOLDER}/s2.jsonl`];
  await run(sb, { transcriptPath: tp(sb, 's1') });
  assert.deepEqual(loadCursors(projectPaths(sb.home, slug(sb)))[`${FOLDER}/s2.jsonl`], before);
});
test('the first-ever sweep triggered by one file still archives every file', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]); writeTranscript(sb, FOLDER, 's2', [rec(2, 'two')]);
  const r = await run(sb, { transcriptPath: tp(sb, 's1') });
  assert.deepEqual(pick(r.stats, ['written', 'notTriggered']), { written: 2, notTriggered: 0 });
});
test('a new triggering file in an existing project: replies from before now() are not archived, later ones are', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]);
  await run(sb, { transcriptPath: tp(sb, 's1') });
  const f = writeTranscript(sb, FOLDER, 's2', [rec(2, 'while off'), rec(3, 'also off')]);
  const r = await run(sb, { transcriptPath: f, now: () => new Date(ts(10)) });
  assert.deepEqual(pick(r.stats, ['written', 'beforeEnable', 'repliesSeen']), { written: 0, beforeEnable: 2, repliesSeen: 2 });
  appendTranscript(f, [JSON.stringify(rec(11, 'after'))], { finalNewline: true });
  const r2 = await run(sb, { transcriptPath: f, now: () => new Date(ts(12)) });
  assert.deepEqual(pick(r2.stats, ['written', 'beforeEnable']), { written: 1, beforeEnable: 0 });
  assert.deepEqual(readArchive(sb, slug(sb)).records.map((x) => x.uuid), ['u1', 'u11']);
  assert.equal(loadCursors(projectPaths(sb.home, slug(sb)))[`${FOLDER}/s2.jsonl`].since, ts(10));
});
const markPath = (sb, name) => path.join(projectPaths(sb.home, slug(sb)).state, 'start', `${name}.jsonl.json`);
const writeMark = (sb, name, since) => { mkdirSync(path.dirname(markPath(sb, name)), { recursive: true }); writeFileSync(markPath(sb, name), JSON.stringify({ v: 1, since })); };
test('a start mark newer than unread replies skips them even though the session-start sweep never ran', async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]);
  await run(sb, { transcriptPath: f });
  appendTranscript(f, [JSON.stringify(rec(2, 'while off'))], { finalNewline: true });
  writeMark(sb, 's1', ts(10));
  const r = await run(sb, { transcriptPath: f, now: () => new Date(ts(12)) });
  assert.deepEqual(pick(r.stats, ['written', 'beforeEnable']), { written: 0, beforeEnable: 1 });
  assert.equal(loadCursors(projectPaths(sb.home, slug(sb)))[`${FOLDER}/s1.jsonl`].since, ts(10));
});
test('a mark written before the transcript exists does not cost turn 1 of the new session', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]);
  await run(sb, { transcriptPath: tp(sb, 's1') });
  writeMark(sb, 's2', ts(10));
  await run(sb, { transcriptPath: tp(sb, 's2') }); // no such file yet
  const f = writeTranscript(sb, FOLDER, 's2', [rec(11, 'turn 1')]);
  const r = await run(sb, { transcriptPath: f, now: () => new Date(ts(12)) });
  assert.deepEqual(pick(r.stats, ['written', 'beforeEnable']), { written: 1, beforeEnable: 0 });
});
test('a read error keeps the since of the triggering file', { skip: (process.platform === 'win32' && 'chmod 000 does not block reads on Windows') || (process.getuid?.() === 0 && 'root ignores chmod 000') }, async (t) => {
  const sb = T(t);
  const f = writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]);
  await run(sb, { transcriptPath: f });
  writeMark(sb, 's1', ts(10));
  chmodSync(f, 0o000);
  try { await run(sb, { transcriptPath: f, now: () => new Date(ts(12)) }); } finally { chmodSync(f, 0o600); }
  assert.equal(loadCursors(projectPaths(sb.home, slug(sb)))[`${FOLDER}/s1.jsonl`].since, ts(10));
});
test('cursor entries of untriggered files that no longer exist are dropped', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'one')]); writeTranscript(sb, FOLDER, 's2', [rec(2, 'two')]);
  await run(sb, { transcriptPath: tp(sb, 's1') });
  rmSync(tp(sb, 's2'));
  await run(sb, { transcriptPath: tp(sb, 's1') });
  assert.equal(`${FOLDER}/s2.jsonl` in loadCursors(projectPaths(sb.home, slug(sb))), false);
});

test('a project folder deleted by hand is not re-imported: the next sweep skips every reply written before the deletion although the transcript still holds it', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'old'), rec(2, 'older')]);
  await run(sb);
  rmSync(projectPaths(sb.home, slug(sb)).dir, { recursive: true });
  const r = await run(sb);
  assert.equal(r.stats.written, 0);
  assert.equal(r.stats.forgotten, 2);
  assert.deepEqual(readArchive(sb, slug(sb)).records, []);
});
test('deleting only replies/ keeps the project and re-imports nothing it already had (cursors survive); a brand-new project still imports the 30 days', async (t) => {
  const sb = T(t);
  writeTranscript(sb, FOLDER, 's1', [rec(1, 'a'), rec(2, 'b')]);
  await run(sb);
  rmSync(projectPaths(sb.home, slug(sb)).replies, { recursive: true });
  assert.equal((await run(sb)).stats.written, 0);
  const fresh = T(t);
  writeTranscript(fresh, FOLDER, 's1', [rec(1, 'a'), rec(2, 'b')]);
  assert.equal((await run(fresh)).stats.written, 2);
});
