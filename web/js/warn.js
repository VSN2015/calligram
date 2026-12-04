// Pure: the text of the "not saving" warning, in words, from a project status ({ blocked, health }).
export const BLOCKED_CODES = ['project_unreadable', 'bad_forget_before', 'removed_unreadable', 'binding_unreadable', 'bad_git_entry', 'no_assistant', 'unknown_shape', 'no_text'];

export function warningText(status, t) {
  const codes = [...status.blocked, ...(status.health?.status === 'degraded' ? [status.health.reason ?? ''] : [])];
  if (status.blocked.length === 0 && status.health?.status !== 'degraded') return '';
  const words = [...new Set(codes.map((c) => (BLOCKED_CODES.includes(c) ? t(`blocked.${c}`) : t('warn.degraded'))))];
  return `${t('warn.notSaving')}: ${words.join(', ')}`;
}
