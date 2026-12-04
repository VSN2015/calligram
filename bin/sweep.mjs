#!/usr/bin/env node
import { sweep } from '../lib/sweep.mjs';

const raw = process.argv.slice(2);
const sessionStart = raw.includes('--start');
const args = raw.filter((a) => a !== '--start');
const i = args.indexOf('--cwd');
const cwd = i >= 0 ? args[i + 1] : undefined;
const pos = args.filter((a, k) => a !== '--cwd' && k !== i + 1 || (i < 0));
const arg = pos[0];
if (!arg || (i >= 0 && cwd === undefined)) process.exitCode = 2;
else {
  const target = /[\\/]/.test(arg) ? { transcriptPath: arg } : { folder: arg };
  const result = await sweep({ ...target, cwd, sessionStart, env: process.env });
  console.log(JSON.stringify(result));
  process.exitCode = result.ok ? 0 : 1;
}
