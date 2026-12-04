#!/usr/bin/env node
import { runOpen, formatOpenResult, openUrl } from '../lib/open.mjs';

let r;
try { r = await runOpen({ env: process.env, cwd: process.cwd(), openBrowser: openUrl }); } catch { r = { ok: false, reason: 'worker_unavailable' }; } // no stack, path or token may reach Claude's output
console.log(formatOpenResult(r));
process.exitCode = r.ok ? 0 : 1;
