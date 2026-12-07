import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeSandbox, waitFor } from './helpers/sandbox.mjs';
import { readWorkerInfo, pingWorker } from '../lib/worker.mjs';
import { readToken } from '../lib/token.mjs';
import { pluginVersion } from '../lib/version.mjs';
import { workerJsonPath, workerLockPath } from '../lib/paths.mjs';

const BIN = fileURLToPath(new URL('../bin/worker.mjs', import.meta.url));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function setup(t) {
  const sb = makeSandbox();
  const { CALLIGRAM_NO_WORKER, ...rest } = sb.env;
  const env = { ...process.env, ...rest, CALLIGRAM_PORT: '0' };
  const pids = new Set();
  t.after(async () => {
    const info = readWorkerInfo(sb.home);
    if (info) pids.add(info.pid);
    for (const pid of pids) { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    try { await waitFor(() => [...pids].every((p) => !alive(p)), 5000); } catch { for (const p of pids) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } } }
    sb.cleanup();
  });
  const launch = (extra = {}) => {
    const child = spawn(process.execPath, [BIN], { env: { ...env, ...extra }, detached: true, stdio: 'ignore' });
    pids.add(child.pid);
    return child;
  };
  const ping = (info) => pingWorker({ port: info.port, token: readToken(sb.home) });
  return { sb, env, pids, launch, ping };
}

test('a worker started detached keeps running after its parent exits', async (t) => {
  const { sb, env, ping } = setup(t);
  const parent = spawn(process.execPath, ['-e', `require('node:child_process').spawn(process.execPath, [${JSON.stringify(BIN)}], { detached: true, stdio: 'ignore' }).unref()`], { env, stdio: 'ignore' });
  await new Promise((r) => parent.on('exit', r));
  await waitFor(() => existsSync(workerJsonPath(sb.home)));
  await waitFor(() => readWorkerInfo(sb.home));
  const info = readWorkerInfo(sb.home);
  assert.notEqual(info.pid, parent.pid);
  assert.equal((await ping(info)).pid, info.pid);
});

test('a worker of another version is replaced by the new one; the old one exits', async (t) => {
  const { sb, pids, launch } = setup(t);
  launch({ CALLIGRAM_TEST_VERSION: '0.0.1' }).unref();
  await waitFor(() => readWorkerInfo(sb.home)?.version === '0.0.1');
  const first = readWorkerInfo(sb.home).pid;
  pids.add(first);
  launch().unref();
  await waitFor(() => readWorkerInfo(sb.home)?.version === pluginVersion());
  assert.notEqual(readWorkerInfo(sb.home).pid, first);
  await waitFor(() => !alive(first));
});

test('a newer running worker is never replaced by an older plugin version', async (t) => {
  const { sb, launch, ping } = setup(t);
  launch({ CALLIGRAM_TEST_VERSION: '99.0.0' }).unref();
  await waitFor(() => readWorkerInfo(sb.home)?.version === '99.0.0');
  const info = readWorkerInfo(sb.home);
  const code = await new Promise((r) => launch().on('exit', r));
  assert.equal(code, 0);
  assert.deepEqual(readWorkerInfo(sb.home), info);
  assert.equal((await ping(info)).version, '99.0.0');
});

test('a second bin/worker.mjs of the same version exits at once and leaves the first running', async (t) => {
  const { sb, launch, ping } = setup(t);
  launch().unref();
  await waitFor(() => readWorkerInfo(sb.home));
  const info = readWorkerInfo(sb.home);
  const second = launch();
  const code = await new Promise((r) => second.on('exit', r));
  assert.equal(code, 0);
  assert.deepEqual(readWorkerInfo(sb.home), info);
  assert.equal((await ping(info)).pid, info.pid);
});

test('bin/worker.mjs prints nothing', async (t) => {
  const { sb, env } = setup(t);
  const first = spawn(process.execPath, [BIN], { env, detached: true, stdio: 'ignore' });
  first.unref();
  await waitFor(() => readWorkerInfo(sb.home));
  // second instance exits at once; its output must be empty
  const r = spawnSync(process.execPath, [BIN], { env, encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '');
});

test('SIGHUP stops the worker cleanly, like SIGTERM', { skip: process.platform === 'win32' && 'Windows has no signals: process.kill ends the process without running handlers' }, async (t) => {
  const { sb, launch } = setup(t);
  const child = launch();
  await waitFor(() => readWorkerInfo(sb.home));
  const exited = new Promise((r) => child.on('exit', r));
  process.kill(child.pid, 'SIGHUP');
  assert.equal(await exited, 0);
  assert.equal(readWorkerInfo(sb.home), null);
});

test('SIGHUP while the worker is still starting ends cleanly and leaves no worker.json', { skip: process.platform === 'win32' && 'Windows has no signals: process.kill ends the process without running handlers' }, async (t) => {
  const { sb, launch } = setup(t);
  mkdirSync(workerLockPath(sb.home), { recursive: true, mode: 0o700 }); // startWorker waits on the lock: a stretched startup window
  const child = launch();
  const exited = new Promise((r) => child.on('exit', (code, signal) => r({ code, signal })));
  await new Promise((r) => setTimeout(r, 400));
  process.kill(child.pid, 'SIGHUP');
  await new Promise((r) => setTimeout(r, 150));
  rmSync(workerLockPath(sb.home), { recursive: true, force: true });
  assert.deepEqual(await exited, { code: 0, signal: null });
  assert.equal(existsSync(workerJsonPath(sb.home)), false);
});
