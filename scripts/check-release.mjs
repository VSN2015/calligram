import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null);
const list = (d, ext) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(ext)).sort() : []);

// Pre-release gate: lists the decisions still left to the owner.
export function releaseProblems(root) {
  const problems = [];
  const files = [
    ...list(join(root, '.claude-plugin'), '.json').map((f) => `.claude-plugin/${f}`),
    'README.md',
    ...list(join(root, 'docs'), '.md').map((f) => `docs/${f}`),
  ];
  for (const f of files) {
    if (read(join(root, f))?.includes('REPLACE-ME')) problems.push(`${f} still contains a REPLACE-ME placeholder.`);
  }
  let plugin = {};
  try { plugin = JSON.parse(read(join(root, '.claude-plugin/plugin.json')) ?? '{}'); } catch { problems.push('.claude-plugin/plugin.json is not valid JSON.'); }
  const hasLicenseFile = readdirSync(root).some((f) => /^LICEN[CS]E(\..+)?$/i.test(f));
  if (!hasLicenseFile && !plugin.license) problems.push('There is no LICENSE file and no license field in plugin.json.');
  if (!plugin.repository) problems.push('plugin.json has no repository field.');
  if (read(join(root, 'README.md')) === null) problems.push('There is no README.md.');
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const problems = releaseProblems(join(fileURLToPath(import.meta.url), '../..'));
  for (const p of problems) console.log(p);
  process.exit(problems.length ? 1 : 0);
}
