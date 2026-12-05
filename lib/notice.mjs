import { MAX_CALLS_PER_PROJECT_PER_DAY } from './budget.mjs';
import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';

export const NOTICE_VERSION = 3;

export const NOTICE_TEMPLATE = "Calligram is saving Claude's replies for this project (a git repository with all its worktrees, or else the folder itself), word for word, to {dir}. At the start of each new session, summaries of recent sessions (or their closing replies when no summary exists yet) are put into Claude's context, so Claude can pick up where you left off, and Claude can search the archive when you ask about earlier work. By default, finished sessions are also summarised in the background by Claude Code on your own account, using its smallest model, at most {limit} calls a day per project, and the session text is sent to Claude for that, only after this notice. Saved text leaves your machine only in these ways, through Claude Code. To make no AI calls and keep closing replies only, set \"memory\": \"closing\" in {projectJson}; set \"memory\": \"off\" to load nothing at session start. To stop saving new text, disable the calligram plugin (run /plugin, or set it to false under enabledPlugins in .claude/settings.local.json); background summaries of what is already saved then stop only with \"closing\" or \"off\". Saved text stays until you delete that folder.";

export const noticeMessage = (paths) => NOTICE_TEMPLATE.replace('{dir}', () => paths.replies).replace(/\{projectJson\}/g, () => paths.projectJson).replace('{limit}', String(MAX_CALLS_PER_PROJECT_PER_DAY));

export function noticePending(paths) {
  const r = readJsonFile(paths.notice);
  return !(r.ok && typeof r.value?.version === 'number' && r.value.version >= NOTICE_VERSION);
}

export function markNoticeShown(paths, now) {
  try { writeJsonAtomic(paths.notice, { v: 1, version: NOTICE_VERSION, shownAt: now.toISOString() }); return true; } catch { return false; }
}
