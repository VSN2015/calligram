// Pure helpers of headless-probe.mjs (kept apart so a unit test can import them without running claude).
// A var is breaking when dropping it ALONE makes the run pass; ok(dropList) runs with those vars removed.
export const breakingVars = (names, ok) => names.filter((k) => ok([k]));
export const countHookEvents = (stdout) => (stdout ?? '').split('\n').filter((l) => {
  try { const o = JSON.parse(l); return /hook/i.test(`${o.type} ${o.subtype}`); } catch { return false; }
}).length;
// Names and counts only, from the first system/init event of a stream-json run.
export function initIsolation(stdout) {
  for (const l of (stdout ?? '').split('\n')) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o?.type !== 'system' || o.subtype !== 'init') continue;
    const tools = (Array.isArray(o.tools) ? o.tools : []).map((t) => (typeof t === 'string' ? t : t?.name));
    const mcpServers = (Array.isArray(o.mcp_servers) ? o.mcp_servers : []).map((m) => (typeof m === 'string' ? m : m?.name));
    return { tools, toolCount: tools.length, mcpServers, mcpCount: mcpServers.length };
  }
  return null;
}
