import { readFileSync } from 'node:fs';

const manifest = () => readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8');

export function pluginVersion(read = manifest) {
  try {
    const v = JSON.parse(read()).version;
    return typeof v === 'string' && v ? v : 'unknown';
  } catch { return 'unknown'; }
}
