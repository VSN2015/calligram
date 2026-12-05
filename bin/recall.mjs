#!/usr/bin/env node
import { runRecall } from '../lib/recall.mjs';

let r;
try { r = runRecall({ argv: process.argv.slice(2), env: process.env, cwd: process.cwd() }); } catch { r = { code: 1, out: 'Calligram could not run the lookup.' }; } // no stack or path may reach Claude's output
process.stdout.write(r.out + '\n');
process.exitCode = r.code;
