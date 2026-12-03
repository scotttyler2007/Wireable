// Rebuilds resources/templates/index.json, the list the app searches.
// Run from the repo root after adding, renaming or changing a template:
//   node tools/index-templates.mjs
// The browser can't list a folder on GitHub Pages, so the app reads this index instead.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = 'resources/templates';
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.json') && p !== join(ROOT, 'index.json')) files.push(p);
  }
})(ROOT);

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const templates = [];
let bad = 0;
for (const f of files.sort()) {
  try {
    const t = JSON.parse(readFileSync(f, 'utf8'));
    if (t.wireable !== 'template' || !t.name || !Array.isArray(t.pins)) throw new Error('not a Wireable template');
    for (const [i, p] of t.pins.entries()) {
      if (p.side !== 'L' && p.side !== 'R') throw new Error(`pin ${i + 1} needs side L or R`);
      // the app ignores these when wrong; here they're reported, so a typo doesn't go unnoticed
      if (p.dir != null && p.dir !== 'in' && p.dir !== 'out') throw new Error(`pin ${i + 1}: dir must be "in" or "out"`);
      if (p.color != null && typeof p.color !== 'string') throw new Error(`pin ${i + 1}: color must be text, e.g. "WHT/BLU"`);
    }
    templates.push({
      id: slug(t.id) || slug(`${t.maker || ''} ${t.name}`),
      name: t.name, maker: t.maker || '', model: t.model || '', partNumber: t.partNumber || '',
      version: String(t.version || '1.0'), keywords: t.keywords || [], pins: t.pins.length,
      path: relative(ROOT, f).split(sep).join('/'),
    });
  } catch (err) {
    bad++;
    console.error(`skipped ${f}: ${err.message}`);
  }
}
writeFileSync(join(ROOT, 'index.json'), `${JSON.stringify({ format: 1, templates }, null, 1)}\n`);
console.log(`indexed ${templates.length} template${templates.length === 1 ? '' : 's'}${bad ? `, skipped ${bad}` : ''}`);
process.exitCode = bad ? 1 : 0;
