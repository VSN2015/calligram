import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { MAX_CHARS } from './corpus.mjs';

export const MAX_EXPORT_CHARS = MAX_CHARS;

const MIME = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const IMPORT = /^import \{([^}]*)\} from '\.\/([\w-]+\.js)';$/;
const EXPORT = /^export (const|function|class|async function) ([A-Za-z_$][\w$]*)/;

// True when a line has a comma outside brackets and quotes: a second declarator the bundler would not export.
function topLevelComma(line) {
  let depth = 0, q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; } // shortcut: template ${} not tracked, fine for one-line consts
    else if (c === "'" || c === '"' || c === '`') q = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) return true;
  }
  return false;
}

// Turns one module into a function body; understands only the syntax web/js uses and throws on the rest.
function transform(name, src) {
  const deps = [], names = [];
  const body = src.split('\n').map((line, i) => {
    const where = `${name}:${i + 1}`;
    let m = IMPORT.exec(line);
    if (m) {
      deps.push(m[2]);
      return `const {${m[1].replace(/\s+as\s+/g, ': ')}} = __m[${JSON.stringify(m[2])}];`;
    }
    if (/^\s*(import|export)\b/.test(line) && !(m = EXPORT.exec(line))) throw new Error(`unsupported module syntax at ${where}: ${line.trim()}`);
    if (/\bimport\s*\(|\bimport\.meta\b/.test(line)) throw new Error(`unsupported module syntax at ${where}: ${line.trim()}`);
    if (m && m[1] === 'const' && topLevelComma(line)) throw new Error(`unsupported module syntax at ${where}: one declarator per export const`);
    if (m) { names.push(m[2]); return line.slice('export '.length); }
    return line;
  }).join('\n');
  return { deps, code: `__m[${JSON.stringify(name)}] = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();` };
}

export function bundleModules(webDir, entry) {
  const done = new Set(), active = [], out = [];
  const visit = (name) => {
    if (active.includes(name)) throw new Error(`module cycle: ${[...active, name].join(' -> ')}`);
    if (done.has(name)) return;
    active.push(name);
    const { deps, code } = transform(name, readFileSync(join(webDir, 'js', name), 'utf8'));
    deps.forEach(visit);
    active.pop(); done.add(name); out.push(code);
  };
  visit(entry);
  return `'use strict';\nconst __m = {};\n${out.join('\n')}\n`;
}

const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const once = (html, tag) => {
  if (html.split(tag).length !== 2) throw new Error(`picture.html must contain exactly one ${tag}`);
};
// "<" and the two line separators are escaped so no text can end the block or break a script parser.
const safeJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const slim = (p) => ({ id: p.id, range: p.range, style: p.style, subject: { kind: p.subject.kind, ...(p.subject.phrase === undefined ? {} : { phrase: p.subject.phrase }) } });

export function buildExportHtml({ webDir, version, exportedAt, data, subject }) {
  const MODULE_TAG = '<script type="module" src="/app/js/picture-page.js"></script>';
  const CSS_TAG = '<link rel="stylesheet" href="/app/app.css">';
  let html = readFileSync(join(webDir, 'picture.html'), 'utf8');
  once(html, MODULE_TAG); once(html, CSS_TAG); once(html, '<head>'); once(html, '</body>');
  const css = readFileSync(join(webDir, 'app.css'), 'utf8');
  const bundle = bundleModules(webDir, 'picture-page.js');
  for (const s of [css, bundle]) if (/<\/(script|style|body)|<!--/i.test(s)) throw new Error('inline block would end early');
  const record = slim(data.picture);
  const block = safeJson({
    v: 1, exportedAt: exportedAt.toISOString(), version, record,
    data: { ...data, project: { name: data.project.name }, picture: record, ongoing: false, sessionMedian: null },
    imageUrl: `data:${MIME[subject.ext]};base64,${subject.bytes.toString('base64')}`,
  });
  const csp = `default-src 'none'; script-src ${sha(bundle)}; style-src ${sha(css)}; img-src data:; base-uri 'none'; form-action 'none'`;
  html = html.replace(MODULE_TAG, () => '').replace(CSS_TAG, () => `<style>${css}</style>`)
    .replace('<head>', () => `<head>\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`)
    .replace('</body>', () => `<script type="application/json" id="calligram-data">${block}</script>\n<script>${bundle}</script>\n</body>`);
  return html;
}
