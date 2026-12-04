import { readFileSync } from 'node:fs';

export function pluginVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version;
  } catch { return 'unknown'; }
}
