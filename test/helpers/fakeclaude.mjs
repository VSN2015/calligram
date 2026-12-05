import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('./fakeclaude-bin.mjs', import.meta.url));

export const fakeCommand = () => ({ file: process.execPath, prefix: [BIN] });
// Env for the fake child: runClaude passes env through headlessEnv, which keeps these names.
export const fakeEnv = (mode, logFile, extra = {}) => ({ ...process.env, ...extra, FAKE_CLAUDE_MODE: mode, ...(logFile ? { FAKE_CLAUDE_LOG: logFile } : {}) });
