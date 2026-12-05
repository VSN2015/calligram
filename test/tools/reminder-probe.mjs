// Manual early check 5 (does the reminder reach the right person); NOT part of `npm test`. Usage:
//   node test/tools/reminder-probe.mjs prepare --out <dir>
// then:  cd <a scratch folder> && claude --plugin-dir "<dir>/probe"
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { buildProbePlugin } from './reminder-probe-lib.mjs';

const A = process.argv.slice(2);
const out = A.includes('--out') ? A[A.indexOf('--out') + 1] : undefined;
if (A[0] !== 'prepare' || !out) {
  console.error('usage: reminder-probe.mjs prepare --out <dir>');
  process.exit(2);
}
const base = resolve(out);
const dir = join(base, 'probe');
const { pluginJson, hooksJson, hookSource } = buildProbePlugin({ code: randomBytes(4).toString('hex') });
mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
mkdirSync(join(dir, 'hooks'), { recursive: true });
writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify(pluginJson, null, 2) + '\n');
writeFileSync(join(dir, 'hooks', 'hooks.json'), JSON.stringify(hooksJson, null, 2) + '\n');
writeFileSync(join(dir, 'probe-hook.mjs'), hookSource);
console.log(`Probe written to ${dir}\nRun it in a scratch folder:\n  claude --plugin-dir "${dir}"\nThen read ${join(base, 'probe.log')} (one "<event> <source>" line per hook run).`);
