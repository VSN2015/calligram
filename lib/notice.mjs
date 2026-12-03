import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';

export const NOTICE_VERSION = 1;

export const NOTICE_TEMPLATE = "Calligram is saving Claude's replies for this project (a git repository with all its worktrees, or else the folder itself), word for word, to {dir}. Nothing leaves your machine. To stop, disable the calligram plugin (run /plugin, or set it to false under enabledPlugins in .claude/settings.local.json). Text already saved stays until you delete that folder.";

export const noticeMessage = (replyDir) => NOTICE_TEMPLATE.replace('{dir}', () => replyDir);

export function noticePending(paths) {
  const r = readJsonFile(paths.notice);
  return !(r.ok && typeof r.value?.version === 'number' && r.value.version >= NOTICE_VERSION);
}

export function markNoticeShown(paths, now) {
  try { writeJsonAtomic(paths.notice, { v: 1, version: NOTICE_VERSION, shownAt: now.toISOString() }); return true; } catch { return false; }
}
