import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectPaths } from '../../lib/paths.mjs';

export function writeProject(home, slug, fields = {}) {
  const p = projectPaths(home, slug);
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.projectJson, JSON.stringify({ v: 1, slug, path: join(home, 'src', slug), name: slug, folders: [], ...fields }));
  return p;
}
