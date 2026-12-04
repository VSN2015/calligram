import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSandbox, readLogs } from './helpers/sandbox.mjs';
import { writeProject } from './helpers/fakeproject.mjs';
import { runOpen, formatOpenResult } from '../lib/open.mjs';
import { startWorker } from '../lib/worker.mjs';
import { readToken } from '../lib/token.mjs';
import { resolveProjectRoot, projectSlug } from '../lib/gitroot.mjs';

function setup(t) {
  const sb = makeSandbox(); const workers = [];
  t.after(async () => { for (const w of workers) await w.stop(); sb.cleanup(); });
  const spawnWorker = () => { startWorker({ home: sb.home, version: '1.0.0', codeFile: import.meta.filename, port: 0, tz: 'UTC', homedir: sb.homedir }).then((w) => w.ok && workers.push(w)); };
  const urls = [];
  const base = { env: sb.env, homedir: sb.homedir, cwd: sb.cwd, openBrowser: (u) => urls.push(u), spawnWorker, waitMs: 5000 };
  return { sb, urls, base, workers };
}
const slugOf = (sb) => projectSlug(resolveProjectRoot(sb.cwd, { userHome: sb.userHome }).root);

test('runOpen starts the worker when none answers, then opens the URL with the token and the current project', async (t) => {
  const { sb, urls, base, workers } = setup(t);
  const slug = slugOf(sb); writeProject(sb.home, slug);
  const r = await runOpen(base);
  assert.equal(r.ok, true);
  assert.equal(urls.length, 1);
  assert.equal(urls[0], `http://127.0.0.1:${workers[0].port}/?k=${readToken(sb.home)}&p=${slug}`);
});
test('runOpen skips the project when the current directory has no saved text', async (t) => {
  const { urls, base, workers } = setup(t);
  assert.equal((await runOpen(base)).ok, true);
  assert.match(urls[0], new RegExp(`^http://127\\.0\\.0\\.1:${workers[0].port}/\\?k=[0-9a-f]+$`));
});
test('runOpen reports worker_unavailable instead of hanging when nothing ever starts', async (t) => {
  const { base } = setup(t); const t0 = Date.now();
  assert.deepEqual(await runOpen({ ...base, spawnWorker: () => {}, waitMs: 100 }), { ok: false, reason: 'worker_unavailable' });
  assert.ok(Date.now() - t0 < 1000);
});
test('runOpen reports browser_failed when the browser cannot be opened', async (t) => {
  const { base } = setup(t);
  assert.deepEqual(await runOpen({ ...base, openBrowser: () => { throw new Error('x'); } }), { ok: false, reason: 'browser_failed' });
});
test('formatOpenResult never contains the token or an address', () => {
  for (const r of [{ ok: true, url: `http://127.0.0.1:1/?k=${'a'.repeat(64)}` }, { ok: false, reason: 'worker_unavailable' }, { ok: false, reason: 'unsafe_home' }, { ok: false, reason: 'browser_failed' }])
    assert.doesNotMatch(formatOpenResult(r), /a{8}|127\.0\.0\.1|http/);
});
test('the open skill runs bin/open.mjs, is user-only and tells Claude not to repeat the output', () => {
  const s = readFileSync(new URL('../skills/open/SKILL.md', import.meta.url), 'utf8');
  assert.match(s, /^---\nname: open\n/);
  assert.match(s, /disable-model-invocation: true/);
  assert.match(s, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/open\.mjs"/);
  assert.match(s, /not (repeat|print)/i);
});
