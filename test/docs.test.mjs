import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { DEFAULT_PORT } from '../lib/worker.mjs';
import { MAX_UPLOAD_BYTES } from '../lib/images.mjs';
import { SMALLEST_MODEL } from '../lib/claude-run.mjs';
import { MAX_CALLS_PER_DAY, MAX_CALLS_PER_PROJECT_PER_DAY } from '../lib/budget.mjs';
import { MIN_SESSION_CHARS } from '../lib/summary-plan.mjs';
import { MEMORY_SESSIONS } from '../lib/sessions.mjs';
import * as P from '../lib/paths.mjs';
import { maskSecrets } from '../lib/mask.mjs';
import path from 'node:path';

const url = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(url(p), 'utf8');
const headings = (md) => new Set(md.split('\n').filter((l) => l.startsWith('## ')));
const missing = (text, needles) => needles.filter((n) => !text.toLowerCase().includes(n.toLowerCase()));
const section = (md, title) => md.split(/^## /m).find((s) => s.startsWith(title + '\n')) ?? '';

test('README opens with a one-paragraph summary of at least 40 words and has every required heading', () => {
  const md = read('README.md');
  const required = ['Requirements', 'Install', 'Turn it on for a project', 'Use', 'Your data', 'Troubleshooting', 'Known limitations', 'Development', 'License'];
  assert.deepEqual(required.filter((h) => !headings(md).has(`## ${h}`)), []);
  const lines = md.split('\n');
  const first = lines.findIndex((l, i) => i > 0 && l.trim() !== '' && !l.startsWith('#'));
  assert.ok(lines[0].startsWith('# '), 'title first');
  assert.ok(lines[first].split(/\s+/).length >= 40, 'summary paragraph is at least 40 words');
});

test('every relative markdown link in README.md and docs/*.md points at a file that exists', () => {
  const files = ['README.md', ...readdirSync(url('docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
  const broken = [];
  for (const f of files) {
    const dir = new URL('.', url(f));
    for (const m of read(f).matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].split('#')[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      if (!existsSync(new URL(target, dir))) broken.push(`${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
  assert.ok(read('README.md').includes('](docs/privacy-and-data.md)'));
});

test('README names the commands, the install and enable commands, and every required known limitation', () => {
  const md = read('README.md');
  assert.deepEqual(missing(md, ['/calligram:open', '/calligram:recall', 'claude plugin enable calligram@calligram --scope local',
    '/plugin install calligram@calligram', 'Node.js 22', 'Git for Windows', '--print-url', '~/.calligram', 'CALLIGRAM_HOME']), []);
  const limits = section(md, 'Known limitations');
  assert.deepEqual(missing(limits, ['right-to-left', 'rename', 'new project', 'submodule', 'separate-git-dir', 'folder name',
    'Chrome', 'not measured', 'claude.cmd', '10 million']), []);
  assert.ok(/turned on in the middle|enabled in the middle/i.test(limits));
});

test('README states the constants the code uses: default port, daily AI call caps, upload size in MB, smallest model', () => {
  const md = read('README.md');
  assert.deepEqual(missing(md, [String(DEFAULT_PORT), String(MAX_CALLS_PER_DAY), String(MAX_CALLS_PER_PROJECT_PER_DAY),
    `${MAX_UPLOAD_BYTES / 1048576} MB`, SMALLEST_MODEL]), []);
});

test('privacy doc has every required heading', () => {
  const md = read('docs/privacy-and-data.md');
  const required = ['What is stored', 'Where it lives', 'Secret masking', 'Deleting', 'When text leaves your machine',
    'Whose account the AI calls use', 'The memory block and untrusted text', 'Updating and uninstalling'];
  assert.deepEqual(required.filter((h) => !headings(md).has(`## ${h}`)), []);
});

test('privacy doc lists exactly the four cases in which text leaves the machine and says there is no telemetry and no network call of its own', () => {
  const md = read('docs/privacy-and-data.md');
  const s = section(md, 'When text leaves your machine');
  assert.deepEqual(missing(s, ['the phrase you type', 'a session summary', 'the memory block', 'search and read results']), []);
  assert.equal(s.split('\n').filter((l) => /^\d+\. /.test(l)).length, 4);
  assert.deepEqual(missing(md, ['no telemetry', '127.0.0.1']), []);
});

test('privacy doc says how to delete and what deleting does not cover', () => {
  const s = section(read('docs/privacy-and-data.md'), 'Deleting');
  assert.deepEqual(missing(s, ['type the project name', 'exported', 'turn the plugin off', 'whole ~/.calligram', '30 days']), []);
});

test('privacy doc states the masking limits', () => {
  const s = section(read('docs/privacy-and-data.md'), 'Secret masking');
  assert.deepEqual(missing(s, ['does not catch every secret', 'one-way', 'not masked again', '4,096', '&']), []);
});

test('privacy doc states constants: DEFAULT_PORT, both daily caps, SMALLEST_MODEL, MIN_SESSION_CHARS', () => {
  const md = read('docs/privacy-and-data.md');
  assert.deepEqual(missing(md, [String(DEFAULT_PORT), String(MAX_CALLS_PER_DAY), String(MAX_CALLS_PER_PROJECT_PER_DAY),
    SMALLEST_MODEL, MIN_SESSION_CHARS.toLocaleString('en-US')]), []);
});

test('privacy doc has no REPLACE-ME marker', () => {
  assert.ok(!read('docs/privacy-and-data.md').includes('REPLACE-ME'));
});

test('"Where it lives" names every file and folder the code builds under the data root', () => {
  const pp = P.projectPaths('/h', 'slug');
  const names = new Set(['projects', 'known']);
  for (const [k, v] of Object.entries(pp)) if (k !== 'dir' && k !== 'known') names.add(path.basename(v));
  for (const f of [P.tokenPath, P.workerJsonPath, P.workerLockPath, P.logsDir, P.globalCallsPath, P.foldersDir, P.runDir]) names.add(path.basename(f('/h')));
  assert.deepEqual(missing(section(read('docs/privacy-and-data.md'), 'Where it lives'), [...names]), []);
});

test('both docs say the daily caps cover session summaries and that a drawing is not counted; summaries are limited to MEMORY_SESSIONS', () => {
  for (const f of ['README.md', 'docs/privacy-and-data.md']) {
    const para = read(f).split(/\n\s*\n|\n(?=- )/).find((p) => p.includes(String(MAX_CALLS_PER_DAY)) && p.includes(String(MAX_CALLS_PER_PROJECT_PER_DAY)) && /summar/i.test(p));
    assert.ok(para && /summar/i.test(para) && /not counted/i.test(para), f);
    assert.ok(!/drawings? (are|is) counted/i.test(para), f);
  }
  assert.ok(read('docs/privacy-and-data.md').includes(`At most ${MEMORY_SESSIONS} recent sessions`));
});

test('the privacy doc states the masking limits that maskSecrets really has', () => {
  const unmasked = ['password=correcthorsebatterystaple', 'password=Ab1234', 'password=S3cret?word99',
    'password=Tr0ub|dor&x9', 'password=ab1&cdefghij9', 'password=Abcdefgh1?x'];
  for (const s of unmasked) assert.deepEqual(maskSecrets(s), { text: s, count: 0 }, s);
  assert.equal(maskSecrets('password=Tr0ub4dor9&x').count, 1);
  assert.equal(maskSecrets('password="Correct1 horse"').text, 'password="******** horse"');
  const doc = read('docs/privacy-and-data.md').toLowerCase();
  assert.deepEqual(missing(doc, ['8 to 4,096 characters', 'at least one letter and at least one digit',
    'ends at whitespace, a quote, or one of', 'only the part before that point', 'first word', 'any other character before its end']), []);
});
