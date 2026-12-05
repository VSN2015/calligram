// Pure view model of the memory section: no DOM.
const LIST = { ai: 'summaries', closing: 'closings', off: 'none' };
const PAUSES = ['spawn_failed', 'unsupported_claude', 'not_logged_in', 'model_unavailable', 'wrong_model', 'rate_limited'];
const short = (session) => String(session).slice(0, 8);

export function memoryView(state) {
  const listKind = LIST[state.mode] ?? 'none';
  const c = state.calls ?? {};
  const excluded = state.excluded ?? [];
  return {
    mode: state.mode,
    reminders: state.reminders !== false,
    listKind,
    sessions: listKind === 'none' ? [] : state.sessions.map((s) => ({ session: s.session, short: short(s.session), last: s.last, title: s.title ?? null })),
    excluded: excluded.map((session) => ({ session, short: short(session) })),
    canExclude: excluded.length < state.maxExcluded,
    calls: {
      show: state.mode === 'ai', project: c.project, projectLimit: c.projectLimit, global: c.global, globalLimit: c.globalLimit, trusted: c.trusted === true,
      exhausted: c.trusted === true && (c.project >= c.projectLimit || c.global >= c.globalLimit),
    },
    pauseKey: state.paused ? `memory.pause.${PAUSES.includes(state.paused) ? state.paused : 'unknown'}` : null,
    pausedUntil: state.pausedUntil ?? null,
    noClaude: state.available === false,
    claudeMem: state.claudeMem === true,
  };
}

export function memoryErrorKey(err) {
  if (err?.status === 503 && err.code === 'busy') return { key: 'memory.err.busy' };
  if (err?.code === 'too_many_excluded') return { key: 'memory.err.tooMany' };
  if (err?.code === 'project_unreadable') return { key: 'memory.err.unreadable' };
  return { key: 'err.generic' };
}
