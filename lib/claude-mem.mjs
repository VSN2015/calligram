import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeConfigDir } from './paths.mjs';

// Read-only hint that the claude-mem plugin is around; never throws.
export function detectClaudeMem({ env, homedir = os.homedir }) {
  try {
    const plugins = JSON.parse(readFileSync(path.join(claudeConfigDir(env, homedir), 'plugins', 'installed_plugins.json'), 'utf8'))?.plugins;
    if (plugins && typeof plugins === 'object' && !Array.isArray(plugins) && Object.keys(plugins).some((k) => k.startsWith('claude-mem@'))) return true;
  } catch { /* missing or unreadable: fall through */ }
  try { return existsSync(path.join(homedir(), '.claude-mem')); } catch { return false; }
}
