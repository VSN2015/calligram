import { mkdirSync, rmSync, lstatSync, writeFileSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// shortcut: two processes can both clear the same stale lock; the crash-plus-simultaneous-start case is rare, upgrade to pid liveness if it ever bites
export async function withLock(lockDir, fn, { timeoutMs = 30000, staleMs = 600000, pollMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { mkdirSync(lockDir, { mode: 0o700 }); break; } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      let age = 0;
      try { age = Date.now() - lstatSync(lockDir).mtimeMs; } catch (err) { if (err?.code === 'ENOENT') continue; } // vanished: retry at once; else wait
      if (age > staleMs) { rmSync(lockDir, { recursive: true, force: true }); continue; }
      if (Date.now() >= deadline) return { acquired: false };
      await sleep(pollMs);
    }
  }
  const token = randomUUID();
  const owner = path.join(lockDir, 'owner');
  try { writeFileSync(owner, token, { mode: 0o600 }); } catch (e) { rmSync(lockDir, { recursive: true, force: true }); throw e; }
  try { return { acquired: true, value: await fn() }; } finally {
    // Only remove what is still ours: a stale-lock taker has written its own token.
    try { if (readFileSync(owner, 'utf8') === token) rmSync(lockDir, { recursive: true, force: true }); } catch { /* must not replace fn's outcome */ }
  }
}
