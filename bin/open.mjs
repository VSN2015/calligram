#!/usr/bin/env node
import { runOpen, formatOpenResult, openUrl } from '../lib/open.mjs';

const printUrl = process.argv.includes('--print-url'); // for the user's own terminal: the login URL goes to stdout only then
let r;
try { r = await runOpen({ env: process.env, cwd: process.cwd(), openBrowser: printUrl ? () => {} : openUrl }); } catch { r = { ok: false, reason: 'worker_unavailable' }; } // no stack, token or address may reach Claude's output (the plugin path in the browser_failed hint is allowed)
console.log(printUrl && r.ok ? r.url : formatOpenResult(r));
process.exitCode = r.ok ? 0 : 1;
