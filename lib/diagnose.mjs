import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isSafeName, projectPaths } from './paths.mjs';
import { readJsonFile } from './fsutil.mjs';
import { checkProjectJson } from './project.mjs';
import { loadRemoved } from './removed.mjs';
import { readBinding } from './binding.mjs';
import { readHealth } from './health.mjs';
import { resolveProjectRoot } from './gitroot.mjs';

const nameOf = (r, slug) => (r.ok && typeof r.value?.name === 'string' && r.value.name !== '' ? r.value.name : slug);

export function listProjects(home) {
  let names;
  try { names = readdirSync(join(home, 'projects'), { withFileTypes: true }); } catch { return []; }
  return names.filter((e) => e.isDirectory() && isSafeName(e.name))
    .map((e) => ({ slug: e.name, name: nameOf(readJsonFile(projectPaths(home, e.name).projectJson), e.name) }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// Read-only mirror of what the collector refuses to do (loadProject, loadRemoved, resolveBinding, resolveProjectRoot); never writes.
export function diagnoseProject(home, slug, { userHome } = {}) {
  if (!isSafeName(slug)) return { exists: false, name: slug, blocked: [], health: null };
  const paths = projectPaths(home, slug);
  try { readdirSync(paths.dir); } catch { return { exists: false, name: slug, blocked: [], health: null }; }
  const pj = readJsonFile(paths.projectJson);
  const h = readHealth(paths);
  const out = { exists: true, name: nameOf(pj, slug), blocked: [], health: h ? { status: h.status === 'degraded' ? 'degraded' : 'ok', reason: h.reason ?? null, since: h.since ?? null } : null };
  if (!pj.ok && pj.code === 'ENOENT') return out; // no project.json: nothing captured yet
  const c = checkProjectJson(pj);
  if (!c.ok) out.blocked.push(c.reason === 'unreadable' ? 'project_unreadable' : c.reason);
  if (!loadRemoved(paths).ok) out.blocked.push('removed_unreadable');
  if (c.ok) {
    const p = pj.value;
    if ((Array.isArray(p.folders) ? p.folders : []).some((f) => isSafeName(f) && readBinding(home, f)?.ok === false)) out.blocked.push('binding_unreadable');
    if (typeof p.path === 'string' && p.path !== '' && resolveProjectRoot(p.path, { userHome }).code === 'bad_git_entry') out.blocked.push('bad_git_entry');
  }
  return out;
}
