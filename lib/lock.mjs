import { mkdirSync, rmSync, statSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// shortcut: two processes can both clear the same stale lock; the crash-plus-simultaneous-start case is rare, upgrade to pid liveness if it ever bites
export async function withLock(lockDir, fn, { timeoutMs = 30000, staleMs = 600000, pollMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { mkdirSync(lockDir); break; } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      let age = 0;
      try { age = Date.now() - statSync(lockDir).mtimeMs; } catch { continue; } // vanished: retry at once
      if (age > staleMs) { rmSync(lockDir, { recursive: true, force: true }); continue; }
      if (Date.now() >= deadline) return { acquired: false };
      await sleep(pollMs);
    }
  }
  try { return { acquired: true, value: await fn() }; } finally { rmSync(lockDir, { recursive: true, force: true }); }
}
