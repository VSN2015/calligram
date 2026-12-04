#!/usr/bin/env node
import { runOpen, formatOpenResult, openUrl } from '../lib/open.mjs';

const r = await runOpen({ env: process.env, cwd: process.cwd(), openBrowser: openUrl });
console.log(formatOpenResult(r));
process.exitCode = r.ok ? 0 : 1;
