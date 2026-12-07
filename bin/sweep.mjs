#!/usr/bin/env node
import { sweep } from '../lib/sweep.mjs';
import { refreshReminder } from '../lib/reminder-refresh.mjs';
import { calligramHome, projectPaths } from '../lib/paths.mjs';

const args = process.argv.slice(2);
const i = args.indexOf('--cwd');
const cwd = i >= 0 ? args[i + 1] : undefined;
const pos = args.filter((a, k) => a !== '--cwd' && k !== i + 1 || (i < 0));
const arg = pos[0];
if (!arg || (i >= 0 && cwd === undefined)) process.exitCode = 2;
else {
  const target = /[\\/]/.test(arg) ? { transcriptPath: arg } : { folder: arg };
  const result = await sweep({ ...target, cwd, env: process.env });
  // The heavy text work belongs here, in the detached sweep: never in the hook or the worker. A failure changes nothing.
  // shortcut: the reminder is recomputed after every successful sweep, even when nothing changed (up to 10M characters read in this detached process); add a change check if sweep timings on large whole-project pictures become a complaint.
  if (result.ok) try { await refreshReminder(projectPaths(calligramHome(process.env), result.slug), { now: new Date() }); } catch { /* the reminder is optional */ }
  console.log(JSON.stringify(result));
  process.exitCode = result.ok ? 0 : 1;
}
