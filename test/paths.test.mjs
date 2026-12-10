import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { calligramHome, claudeConfigDir, logsDir, projectPaths, foldersDir, bindingPath, transcriptDir, tokenPath, workerJsonPath, workerLockPath, isSafeName, splitTranscriptPath, globalCallsPath } from '../lib/paths.mjs';

const boom = () => { throw new Error('homedir must not be called'); };

test('CALLIGRAM_HOME overrides the home without asking the OS', () => {
  assert.equal(calligramHome({ CALLIGRAM_HOME: '/tmp/x' }, boom), path.resolve('/tmp/x'));
});
test('default data root is <homedir>/.calligram; an empty env var counts as unset', () => {
  assert.equal(calligramHome({}, () => '/h'), path.join('/h', '.calligram'));
  assert.equal(calligramHome({ CALLIGRAM_HOME: '' }, () => '/h'), path.join('/h', '.calligram'));
});
test('CLAUDE_CONFIG_DIR overrides ~/.claude', () => {
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: '/c' }, boom), path.resolve('/c'));
  assert.equal(claudeConfigDir({}, () => '/h'), path.join('/h', '.claude'));
});
test('token and worker paths sit directly under the home', () => {
  assert.equal(tokenPath('/h'), path.join('/h', 'token'));
  assert.equal(workerJsonPath('/h'), path.join('/h', 'worker.json'));
  assert.equal(workerLockPath('/h'), path.join('/h', 'worker.lock'));
});
test('project, binding, log and transcript paths lay out the tree', () => {
  const p = projectPaths('/h', 'app-0123456789');
  const dir = path.join('/h', 'projects', 'app-0123456789');
  assert.deepEqual(p, { dir, projectJson: path.join(dir, 'project.json'), replies: path.join(dir, 'replies'),
    removed: path.join(dir, 'removed.json'), health: path.join(dir, 'health.json'),
    state: path.join(dir, 'state'), cursors: path.join(dir, 'state', 'cursors.json'),
    notice: path.join(dir, 'state', 'notice.json'), healthWarned: path.join(dir, 'state', 'health-warned.json'),
    lock: path.join(dir, 'state', 'sweep.lock'),
    known: path.join('/h', 'known', 'app-0123456789'),
    pictures: path.join(dir, 'pictures'), subjects: path.join(dir, 'subjects'),
    summaries: path.join(dir, 'summaries'), ended: path.join(dir, 'state', 'ended'), start: path.join(dir, 'state', 'start'), memoryCalls: path.join(dir, 'state', 'memory-calls.json'),
    opened: path.join(dir, 'state', 'opened.json'), reminder: path.join(dir, 'state', 'reminder.json'), reminded: path.join(dir, 'state', 'reminded.json') });
  assert.equal(globalCallsPath('/h'), path.join('/h', 'memory-calls.json'));
  assert.equal(logsDir('/h'), path.join('/h', 'logs'));
  assert.equal(foldersDir('/h'), path.join('/h', 'folders'));
  assert.equal(bindingPath('/h', '-a-b'), path.join('/h', 'folders', '-a-b.json'));
  assert.equal(transcriptDir('/c', '-a-b'), path.join('/c', 'projects', '-a-b'));
});
test('isSafeName accepts real folder names and rejects traversal', () => {
  for (const ok of ['-Users-alex-Projects-demo-app', 'C--Users-x', 'app-0123456789']) assert.equal(isSafeName(ok), true, ok);
  for (const bad of ['', '.', '..', '../x', 'a/b', 'a\\b', 'a b', 'é', 'x'.repeat(256), null, 5]) assert.equal(isSafeName(bad), false, String(bad));
});
test('splitTranscriptPath handles POSIX and Windows paths and rejects bad input', () => {
  assert.deepEqual(splitTranscriptPath('/home/u/.claude/projects/-home-u-app/0fb0e58a.jsonl'),
    { dir: '/home/u/.claude/projects/-home-u-app', folder: '-home-u-app', session: '0fb0e58a' });
  assert.deepEqual(splitTranscriptPath('C:\\Users\\u\\.claude\\projects\\C--Users-u-app\\abc.jsonl'),
    { dir: 'C:\\Users\\u\\.claude\\projects\\C--Users-u-app', folder: 'C--Users-u-app', session: 'abc' });
  for (const bad of ['/a/../x.jsonl', 'x.jsonl', 'rel/dir/x.jsonl', '/a/b/x.txt', '', undefined, 7, {}]) assert.equal(splitTranscriptPath(bad), null, String(bad));
});
test('a relative CALLIGRAM_HOME is ignored', () => {
  const abs = path.resolve('/h');
  assert.equal(calligramHome({ CALLIGRAM_HOME: 'rel/dir' }, () => abs), path.join(abs, '.calligram'));
});
