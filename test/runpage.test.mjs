import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPage } from './helpers/browser.mjs';

test('runPage runs a page again with a bigger budget when it dumped while its result was still pending', { skip: process.platform === 'win32' && 'needs a shell script' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'calligram-fakebrowser-'));
  const was = process.env.CALLIGRAM_BROWSER;
  t.after(() => { if (was === undefined) delete process.env.CALLIGRAM_BROWSER; else process.env.CALLIGRAM_BROWSER = was; rmSync(dir, { recursive: true, force: true }); });
  const log = join(dir, 'log');
  const exe = join(dir, 'fake');
  writeFileSync(exe, `#!/bin/sh\necho "$*" >> '${log}'\nif [ "$(wc -l < '${log}')" -lt 2 ]; then echo '<html><pre id="result">pending</pre></html>'; else echo '<html><pre id="result">{}</pre></html>'; fi\n`);
  chmodSync(exe, 0o755);
  process.env.CALLIGRAM_BROWSER = exe;
  const out = await runPage('http://127.0.0.1:1/', { budgetMs: 1000 });
  assert.match(out, /<pre id="result">\{\}<\/pre>/);
  const budgets = readFileSync(log, 'utf8').match(/virtual-time-budget=(\d+)/g);
  assert.deepEqual(budgets, ['virtual-time-budget=1000', 'virtual-time-budget=2000']);
});

test('runPage runs a page again when the browser dumped no complete page', { skip: process.platform === 'win32' && 'needs a shell script' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'calligram-fakebrowser-'));
  const was = process.env.CALLIGRAM_BROWSER;
  t.after(() => { if (was === undefined) delete process.env.CALLIGRAM_BROWSER; else process.env.CALLIGRAM_BROWSER = was; rmSync(dir, { recursive: true, force: true }); });
  const log = join(dir, 'log');
  const exe = join(dir, 'fake');
  writeFileSync(exe, `#!/bin/sh\necho "$*" >> '${log}'\nif [ "$(wc -l < '${log}')" -ge 2 ]; then echo '<html><pre id="result">{}</pre></html>'; fi\n`);
  chmodSync(exe, 0o755);
  process.env.CALLIGRAM_BROWSER = exe;
  const out = await runPage('http://127.0.0.1:1/', { budgetMs: 1000 });
  assert.match(out, /<pre id="result">\{\}<\/pre>/);
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2);
});
