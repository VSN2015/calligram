import { MAX_CALLS_PER_PROJECT_PER_DAY } from './budget.mjs';
import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';

export const NOTICE_VERSION = 3;

export const NOTICE_TEMPLATE = "Calligram is saving Claude's replies for this project (a git repository with all its worktrees, or else the folder itself), word for word, to {dir}. At the start of each new session, the closing replies of the last few sessions are put into Claude's context (so they pass through Claude Code like the rest of the session), so Claude can pick up where you left off, and Claude can search the saved replies when you ask about earlier work. Saved text leaves your machine only that way, through Claude Code. To stop, disable the calligram plugin (run /plugin, or set it to false under enabledPlugins in .claude/settings.local.json), or keep saving but load nothing at session start by setting \"memory\": \"off\" in {projectJson}. By default, finished sessions are also summarized in the background by Claude Code on your own account, using its smallest model, and the text of those sessions is sent to Claude to do that, at most {limit} times a day for each project and only after this notice. To keep the closing replies word for word without any AI call, set \"memory\": \"closing\" in {projectJson}; \"off\" loads nothing. Text already saved stays until you delete that folder.";

export const noticeMessage = (paths) => NOTICE_TEMPLATE.replace('{dir}', () => paths.replies).replace(/\{projectJson\}/g, () => paths.projectJson).replace('{limit}', String(MAX_CALLS_PER_PROJECT_PER_DAY));

export function noticePending(paths) {
  const r = readJsonFile(paths.notice);
  return !(r.ok && typeof r.value?.version === 'number' && r.value.version >= NOTICE_VERSION);
}

export function markNoticeShown(paths, now) {
  try { writeJsonAtomic(paths.notice, { v: 1, version: NOTICE_VERSION, shownAt: now.toISOString() }); return true; } catch { return false; }
}
