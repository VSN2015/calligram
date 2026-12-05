// Pure helpers for the start page's sentence box. Keep MAX_PHRASE_CHARS and FAIL_CODES equal to the server's (a test checks).
export const MAX_PHRASE_CHARS = 200;
export const FAIL_CODES = ['spawn_failed', 'unsupported_claude', 'not_logged_in', 'model_unavailable', 'rate_limited', 'timeout', 'too_big', 'wrong_model', 'bad_json', 'claude_failed', 'bad_output', 'interrupted'];
const DRAW_ERRORS = ['bad_phrase', 'queue_full', 'no_claude'];

export function phraseState(raw) {
  const n = Array.from(String(raw).trim()).length;
  return n === 0 ? 'empty' : n > MAX_PHRASE_CHARS ? 'too_long' : 'ok';
}
export const failureKey = (code) => `draw.fail.${FAIL_CODES.includes(code) ? code : 'claude_failed'}`;
export const aiReasonKey = (status) => (status.available ? null : `ai.${status.reason}`);
export const drawErrorKey = (code) => (DRAW_ERRORS.includes(code) ? `draw.err.${code}` : code === 'bad_range' ? 'err.range' : 'err.generic');
export const canDraw = ({ hasFile, phrase, busy }) => !busy && (hasFile || phraseState(phrase) === 'ok');
export const minutes = (ms) => Math.max(1, Math.ceil(ms / 60000));
