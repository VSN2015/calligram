// Pure helpers of headless-probe.mjs (kept apart so a unit test can import them without running claude).
// A var is breaking when dropping it ALONE makes the run pass; ok(dropList) runs with those vars removed.
export const breakingVars = (names, ok) => names.filter((k) => ok([k]));
export const countHookEvents = (stdout) => (stdout ?? '').split('\n').filter((l) => {
  try { const o = JSON.parse(l); return /hook/i.test(`${o.type} ${o.subtype}`); } catch { return false; }
}).length;
