import os from 'node:os';
import path from 'node:path';

const root = (value, fallback) => (value ? path.resolve(value) : fallback());

export const calligramHome = (env, homedir = os.homedir) =>
  root(path.isAbsolute(env.CALLIGRAM_HOME ?? '') ? env.CALLIGRAM_HOME : '', () => path.join(homedir(), '.calligram'));
export const claudeConfigDir = (env, homedir = os.homedir) =>
  root(env.CLAUDE_CONFIG_DIR, () => path.join(homedir(), '.claude'));

export const tokenPath = (home) => path.join(home, 'token');
export const workerJsonPath = (home) => path.join(home, 'worker.json');
export const workerLockPath = (home) => path.join(home, 'worker.lock');
export const logsDir = (home) => path.join(home, 'logs');
export const globalCallsPath = (home) => path.join(home, 'memory-calls.json');
export const runDir = (home) => path.join(home, 'run');

export function projectPaths(home, slug) {
  const dir = path.join(home, 'projects', slug);
  const state = path.join(dir, 'state');
  return {
    dir, projectJson: path.join(dir, 'project.json'), replies: path.join(dir, 'replies'),
    removed: path.join(dir, 'removed.json'), health: path.join(dir, 'health.json'), state,
    cursors: path.join(state, 'cursors.json'), notice: path.join(state, 'notice.json'),
    healthWarned: path.join(state, 'health-warned.json'), lock: path.join(state, 'sweep.lock'),
    known: path.join(home, 'known', slug),
    pictures: path.join(dir, 'pictures'), subjects: path.join(dir, 'subjects'),
    summaries: path.join(dir, 'summaries'), ended: path.join(state, 'ended'), start: path.join(state, 'start'), memoryCalls: path.join(state, 'memory-calls.json'),
    opened: path.join(state, 'opened.json'), reminder: path.join(state, 'reminder.json'), reminded: path.join(state, 'reminded.json'),
  };
}

export const foldersDir = (home) => path.join(home, 'folders');
export const bindingPath = (home, folder) => path.join(foldersDir(home), folder + '.json');
export const transcriptDir = (claudeDir, folder) => path.join(claudeDir, 'projects', folder);

export const isSafeName = (name) =>
  typeof name === 'string' && name.length <= 255 && /^[A-Za-z0-9._-]+$/.test(name) && name !== '.' && name !== '..';

export function splitTranscriptPath(p) {
  if (typeof p !== 'string' || !/^([/\\]|[A-Za-z][:][/\\])/.test(p)) return null;
  const parts = p.split(/[/\\]/);
  const file = parts[parts.length - 1];
  const folder = parts[parts.length - 2];
  if (!file.endsWith('.jsonl') || !isSafeName(folder)) return null;
  return { dir: p.slice(0, p.length - file.length - 1), folder, session: file.slice(0, -'.jsonl'.length) };
}
