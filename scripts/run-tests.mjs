// `npm test`: everything but the headless-browser tests in parallel, then the browser tests one file at a time
// (several Chrome processes on top of the parallel suite starve each other and time out).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = readdirSync(join(root, 'test'), { recursive: true }).filter((f) => f.endsWith('.test.mjs')).map((f) => join('test', f));
const browser = files.filter((f) => basename(f).startsWith('browser-'));
const rest = files.filter((f) => !browser.includes(f));
const run = (args) => spawnSync(process.execPath, ['--test', ...args], { cwd: root, stdio: 'inherit' }).status ?? 1;
const a = run(rest);
const b = run(['--test-concurrency=1', ...browser]);
process.exit(a || b ? 1 : 0);
