// Pure part of the reminder probe: builds the throwaway plugin's files as data.
const hook = (event) => ({ hooks: [{ type: 'command', timeout: 10, command: `node "\${CLAUDE_PLUGIN_ROOT}/probe-hook.mjs" ${event}` }] });

// The hook is self-contained (it runs from a temp folder) and must print only the one JSON object.
const HOOK_SOURCE = `import { readFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const event = process.argv[2];
let source = '-';
try { const s = JSON.parse(readFileSync(0, 'utf8')).source; if (typeof s === 'string' && s) source = s; } catch {}
try { appendFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'probe.log'), event + ' ' + source + '\\n'); } catch {}
process.stdout.write(JSON.stringify({ systemMessage: 'CALLIGRAM-PROBE ' + event + ' ' + CODE }));
`;

export function buildProbePlugin({ code }) {
  return {
    pluginJson: { name: 'calligram-probe', version: '0.0.0', description: 'Throwaway probe: does a systemMessage reach only the user?' },
    hooksJson: { hooks: { SessionStart: [hook('session-start')], Stop: [hook('stop')] } },
    hookSource: `const CODE = ${JSON.stringify(code)};\n${HOOK_SOURCE}`,
  };
}
