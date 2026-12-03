import { readJsonFile, writeJsonAtomic } from './fsutil.mjs';

export const THRESHOLDS = { minSweeps: 2, noAssistantLines: 200, unknownAssistant: 20, noTextRecords: 100 };

export const HEALTH_WARNING = "Calligram is not saving Claude's replies for this project: recent transcript data was read but no replies could be recognised, so Claude Code may have changed its transcript format. Claude Code deletes transcripts after 30 days, so text that is not saved before then is lost.";

const KEYS = ['lines', 'recognised', 'unknownAssistant', 'replies'];
const ZERO = { sweeps: 0, lines: 0, recognised: 0, unknownAssistant: 0, replies: 0 };

export function evaluateHealth(prev, obs, now) {
  const at = now.toISOString();
  if (obs.replies >= 1) {
    return { v: 1, status: 'ok', reason: null, since: null, checkedAt: at, lastGoodAt: at, evidence: { ...ZERO } };
  }
  const evidence = { ...ZERO, sweeps: (prev?.evidence?.sweeps || 0) + 1 };
  for (const k of KEYS) evidence[k] = (prev?.evidence?.[k] || 0) + (obs[k] || 0);
  let reason = null;
  if (evidence.sweeps >= THRESHOLDS.minSweeps) {
    if (evidence.recognised + evidence.unknownAssistant === 0 && evidence.lines >= THRESHOLDS.noAssistantLines) reason = 'no_assistant';
    else if (evidence.unknownAssistant >= THRESHOLDS.unknownAssistant && evidence.unknownAssistant > evidence.recognised) reason = 'unknown_shape';
    else if (evidence.recognised >= THRESHOLDS.noTextRecords && evidence.replies === 0) reason = 'no_text';
  }
  const wasDegraded = prev?.status === 'degraded';
  const degraded = reason !== null || wasDegraded;
  return {
    v: 1,
    status: degraded ? 'degraded' : 'ok',
    reason: reason ?? (wasDegraded ? prev.reason : null),
    since: degraded ? (prev?.since ?? at) : null,
    checkedAt: at,
    lastGoodAt: prev?.lastGoodAt ?? null,
    evidence,
  };
}

export function readHealth(paths) {
  const r = readJsonFile(paths.health);
  return r.ok && r.value && typeof r.value === 'object' ? r.value : null;
}

export function updateHealth(paths, obs, now) {
  const prev = readHealth(paths);
  if (obs.lines === 0) return prev;
  const state = evaluateHealth(prev, obs, now);
  writeJsonAtomic(paths.health, state);
  return state;
}

export function healthWarningDue(paths, day) {
  if (readHealth(paths)?.status !== 'degraded') return false;
  const w = readJsonFile(paths.healthWarned);
  return !(w.ok && w.value?.day === day);
}

export function markHealthWarned(paths, day, now) {
  try { writeJsonAtomic(paths.healthWarned, { v: 1, day, warnedAt: now.toISOString() }); return true; } catch { return false; }
}
