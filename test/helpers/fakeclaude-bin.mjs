// Fake `claude` for tests: records argv/stdin/env names/pid, then behaves per FAKE_CLAUDE_MODE.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const mode = process.env.FAKE_CLAUDE_MODE ?? 'ok';
let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { stdin += c; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ argv: process.argv.slice(2), stdin, envNames: Object.keys(process.env), pid: process.pid })}\n`);
  const ok = (usage) => ({ type: 'result', is_error: false, result: '<svg/>', total_cost_usd: 0.001, modelUsage: usage });
  const say = (o) => process.stdout.write(JSON.stringify(o));
  if (mode === 'ok') say(ok({ 'claude-haiku-fake': {} }));
  else if (mode === 'nomodels') say(ok({}));
  else if (mode.startsWith('models:')) say(ok(Object.fromEntries(mode.slice(7).split(',').map((m) => [m, {}]))));
  else if (mode === 'error') { say({ is_error: true, result: 'x' }); process.exitCode = 1; }
  else if (mode === 'bad-json') process.stdout.write('not json at all');
  else if (mode === 'big') { process.stdout.write('x'.repeat(3 * 1024 * 1024)); setTimeout(() => {}, 60000); }
  else if (mode === 'grandchild') { // a descendant that inherits stdio and outlives us
    const gc = spawn(process.execPath, ['-e', 'setTimeout(()=>{},6000)'], { stdio: 'inherit' });
    writeFileSync(process.env.FAKE_GC_PID, String(gc.pid)); setTimeout(() => {}, 60000);
  }
  else if (mode === 'escaper') { // exits by itself while a descendant in its OWN group still holds stdout
    const gc = spawn(process.execPath, ['-e', 'setTimeout(()=>{},8000)'], { stdio: 'inherit', detached: true });
    writeFileSync(process.env.FAKE_GC_PID, String(gc.pid)); gc.unref(); process.exitCode = 0;
  }
  else if (mode === 'hang') setTimeout(() => {}, 60000);
  else if (mode.startsWith('sample:')) {
    const s = JSON.parse(readFileSync(new URL(`../fixtures/claude-errors/${mode.slice(7)}.json`, import.meta.url), 'utf8'));
    process.stdout.write(s.stdout); process.stderr.write(s.stderr); process.exitCode = s.exit;
  }
});
