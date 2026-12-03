const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// The transcript format is undocumented, so every field is checked.
export function parseTranscriptLine(line, fileSession) {
  let rec;
  try { rec = JSON.parse(line); } catch { return { kind: 'invalid' }; }
  if (!isObj(rec)) return { kind: 'unknown', assistant: false };
  if (rec.type !== 'assistant') return { kind: 'skip', reason: 'ignored' };
  if (rec.isSidechain === true) return { kind: 'skip', reason: 'sidechain' };
  const m = rec.message;
  if (rec.isApiErrorMessage === true || (isObj(m) && m.model === '<synthetic>')) return { kind: 'skip', reason: 'synthetic' };
  const unknown = { kind: 'unknown', assistant: true };
  if (typeof rec.uuid !== 'string' || rec.uuid === '' || !isObj(m) || !Array.isArray(m.content)
    || typeof rec.timestamp !== 'string' || Number.isNaN(Date.parse(rec.timestamp))) return unknown;
  const texts = [];
  for (const b of m.content) {
    if (!isObj(b)) return unknown;
    if (b.type === 'text') {
      if (typeof b.text !== 'string') return unknown;
      texts.push(b.text);
    }
  }
  if (texts.length === 0) return { kind: 'skip', reason: 'nonText' };
  const text = texts.join('\n\n');
  if (text.trim() === '') return { kind: 'skip', reason: 'empty' };
  return {
    kind: 'reply',
    reply: {
      uuid: rec.uuid,
      msg: typeof m.id === 'string' ? m.id : null,
      session: typeof rec.sessionId === 'string' && rec.sessionId !== '' ? rec.sessionId : fileSession,
      ts: rec.timestamp,
      text,
    },
  };
}
