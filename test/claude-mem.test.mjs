import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox } from './helpers/sandbox.mjs';
import { detectClaudeMem } from '../lib/claude-mem.mjs';

test('detects claude-mem from installed_plugins.json or from ~/.claude-mem, and answers false for corrupt, empty, array and missing files and for a file where the directory should be', () => {
  const sb = makeSandbox();
  try {
    const d = () => detectClaudeMem({ env: sb.env, homedir: sb.homedir });
    const file = join(sb.claude, 'plugins', 'installed_plugins.json');
    assert.equal(d(), false); // nothing
    mkdirSync(join(sb.claude, 'plugins'), { recursive: true });
    for (const bad of ['{corrupt', '', '[]', 'null', '{"plugins":[]}', '{"plugins":{"other@x":[]}}', '{"plugins":{"xclaude-mem@a":[]}}']) {
      writeFileSync(file, bad); assert.equal(d(), false, bad);
    }
    writeFileSync(file, '{"version":2,"plugins":{"calligram@m":[],"claude-mem@thedotmack":[{}]}}');
    assert.equal(d(), true);
    writeFileSync(file, '{}');
    mkdirSync(join(sb.userHome, '.claude-mem'));
    assert.equal(d(), true);
  } finally { sb.cleanup(); }
  const sb2 = makeSandbox();
  try { // a file where the directory should be
    writeFileSync(join(sb2.claude), 'x');
    assert.equal(detectClaudeMem({ env: sb2.env, homedir: sb2.homedir }), false);
  } finally { sb2.cleanup(); }
});
