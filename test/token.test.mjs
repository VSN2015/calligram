import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync, writeFileSync, readFileSync } from 'node:fs';
import { makeSandbox } from './helpers/sandbox.mjs';
import { ensureDir } from '../lib/fsutil.mjs';
import { tokenPath } from '../lib/paths.mjs';
import { ensureToken, readToken, tokenEquals } from '../lib/token.mjs';

test('ensureToken creates a 64-hex token once and returns the same one afterwards', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); ensureDir(sb.home);
  const a = ensureToken(sb.home);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(ensureToken(sb.home), a);
  assert.equal(readToken(sb.home), a);
  assert.equal(readFileSync(tokenPath(sb.home), 'utf8'), a);
});
test('the token file is owner-only on POSIX', { skip: process.platform === 'win32' }, (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); ensureDir(sb.home);
  ensureToken(sb.home);
  assert.equal(statSync(tokenPath(sb.home)).mode & 0o077, 0);
});
test('a malformed token file is replaced, never reused', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); ensureDir(sb.home);
  writeFileSync(tokenPath(sb.home), 'short');
  const a = ensureToken(sb.home);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(readFileSync(tokenPath(sb.home), 'utf8'), a);
});
test('readToken returns null when there is no file', (t) => {
  const sb = makeSandbox(); t.after(sb.cleanup); ensureDir(sb.home);
  assert.equal(readToken(sb.home), null);
});
test('tokenEquals is true only for equal strings and never throws', () => {
  assert.equal(tokenEquals('ab', 'ab'), true);
  for (const [a, b] of [['ab', 'abc'], ['ab', undefined], [null, 'ab'], [1, 1], ['', ''], ['é', 'a']]) assert.equal(tokenEquals(a, b), false);
});
