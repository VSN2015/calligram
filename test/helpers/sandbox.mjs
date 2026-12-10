import { mkdtempSync, mkdirSync, rmSync, writeFileSync, appendFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// rmSync's own retries skip EBUSY on a directory, and Windows keeps a just-exited process's cwd busy a moment longer.
export function removeTree(root) {
  for (let i = 0; ; i++) {
    try { return rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) {
      if (e?.code !== 'EBUSY' || i >= 50) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

export const FOLDER = '-tmp-proj';

export function makeSandbox() {
  const root = mkdtempSync(join(tmpdir(), 'calligram-'));
  const cwd = join(root, 'work', 'plain');
  const userHome = join(root, 'userhome');
  mkdirSync(cwd, { recursive: true });
  mkdirSync(userHome);
  const home = join(root, 'home');
  const claude = join(root, 'claude');
  return {
    root, home, claude, cwd, userHome,
    env: { CALLIGRAM_HOME: home, CLAUDE_CONFIG_DIR: claude, CALLIGRAM_NO_WORKER: '1' },
    homedir: () => userHome,
    cleanup: () => removeTree(root),
  };
}

export function ts(minutes, base = '2026-12-03T07:00:00.000Z') {
  return new Date(Date.parse(base) + minutes * 60000).toISOString();
}

export function asst({ uuid, ts, text, msg = 'msg_1', session = 's1', block, sidechain = false, cwd, extra = {} }) {
  const rec = {
    type: 'assistant', uuid, sessionId: session, timestamp: ts, isSidechain: sidechain,
    message: { id: msg, role: 'assistant', content: [block ?? { type: 'text', text }] },
  };
  if (cwd !== undefined) rec.cwd = cwd;
  return { ...rec, ...extra };
}

export function userRec({ uuid, ts, text }) {
  return { type: 'user', uuid, timestamp: ts, message: { role: 'user', content: text } };
}

const join_ = (lines, finalNewline) =>
  lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + (finalNewline ? '\n' : '');

export function writeTranscript(sb, folder, session, lines, { finalNewline = true } = {}) {
  const dir = join(sb.claude, 'projects', folder);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${session}.jsonl`);
  writeFileSync(path, join_(lines, finalNewline));
  return path;
}

export function appendTranscript(path, lines, { finalNewline = true } = {}) {
  appendFileSync(path, join_(lines, finalNewline));
}

export function readArchive(sb, slug) {
  const dir = join(sb.home, 'projects', slug, 'replies');
  if (!existsSync(dir)) return { files: [], records: [] };
  const files = readdirSync(dir).sort();
  const records = [];
  for (const f of files) {
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      try { records.push(JSON.parse(line)); } catch { /* skip unparsable */ }
    }
  }
  return { files, records };
}

export function readLogs(sb) {
  const dir = join(sb.home, 'logs');
  if (!existsSync(dir)) return '';
  return readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('');
}

export async function waitFor(fn, timeoutMs = 10000, stepMs = 50) {
  const end = Date.now() + timeoutMs;
  while (!fn()) {
    if (Date.now() > end) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, stepMs));
  }
}
