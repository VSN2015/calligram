// Pure helpers for the start page's sentence box. Keep MAX_PHRASE_CHARS and FAIL_CODES equal to the server's (a test checks).
export const MAX_PHRASE_CHARS = 200;
export const FAIL_CODES = ['spawn_failed', 'unsupported_claude', 'not_logged_in', 'model_unavailable', 'rate_limited', 'timeout', 'too_big', 'wrong_model', 'bad_json', 'claude_failed', 'bad_output', 'interrupted'];
const DRAW_ERRORS = ['bad_phrase', 'queue_full', 'no_claude', 'not_failed', 'not_a_drawing'];
const AI_REASONS = ['no_claude'];

export function phraseState(raw) {
  const n = Array.from(String(raw).trim()).length;
  return n === 0 ? 'empty' : n > MAX_PHRASE_CHARS ? 'too_long' : 'ok';
}
export const failureKey = (code) => `draw.fail.${FAIL_CODES.includes(code) ? code : 'claude_failed'}`;
export const aiReasonKey = (status) => (status.available ? null : AI_REASONS.includes(status.reason) ? `ai.${status.reason}` : 'err.generic');
export const drawErrorKey = (code) => (DRAW_ERRORS.includes(code) ? `draw.err.${code}` : code === 'bad_range' ? 'err.range' : 'err.generic');
export const canDraw = ({ hasFile, phrase, busy }) => !busy && (hasFile || phraseState(phrase) === 'ok');
export const minutes = (ms) => Math.max(1, Math.ceil(ms / 60000));

// Picture page: which state a record puts the page in, and which recovery buttons go with it.
export function subjectView(record) {
  const s = record?.subject;
  if (s?.kind !== 'phrase') return { state: 'ready', code: null, canRetry: false, canReplace: false };
  if (s.status === 'drawing') return { state: 'drawing', code: null, canRetry: false, canReplace: false };
  if (s.status === 'failed') return { state: 'failed', code: s.error ?? 'claude_failed', canRetry: true, canReplace: true };
  return { state: 'ready', code: null, canRetry: false, canReplace: false };
}
export const polling = (view) => view.state === 'drawing';
// kind 'upload' is the replacement image; anything unknown reads as the generic error, never a raw code.
export const actionErrorKey = (err, kind = 'retry') => {
  if (kind === 'upload') {
    if (err?.status === 413) return 'err.big';
    if (err?.status === 415) return 'err.type';
    if (err?.code === 'empty') return 'err.empty';
  }
  return drawErrorKey(err?.code);
};

// While polling, a dropped connection is retried this many times in a row before the page reports failure; any other error fails at once.
export const MAX_POLL_MISSES = 2;
export const pollMissAllowed = (misses, err) => err?.status === 0 && misses < MAX_POLL_MISSES;
