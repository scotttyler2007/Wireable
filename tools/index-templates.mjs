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

// The values format 3 allows (js/model.js: PIN_DIRS, SIGNAL_TYPES, PIN_STATES, CONN_TYPES, CONN_GENDERS)
const DIRS = ['in', 'out', 'bidir', 'pwrin', 'pwrout', 'gnd', 'passive'];
const SIGS = ['power', 'ground', 'lighting', 'discrete-in', 'discrete-out', 'analog', 'audio', 'arinc429-a', 'arinc429-b', 'rs232',
  'rs422', 'can', 'ethernet', 'usb', 'rf', 'synchro', 'shield', 'other'];
const STATES = ['used', 'unused', 'reserved', 'nc', 'config'];
const CONN_TYPES = ['DE-9', 'DA-15', 'DB-25', 'DC-37', 'DD-50', 'DE-15HD', 'DA-26HD', 'DB-44HD', 'DC-62HD', 'DD-78HD', 'other', 'flying'];
const GENDERS = ['pins', 'sockets', 'edge', 'none'];
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const templates = [];
let bad = 0;
for (const f of files.sort()) {
  try {
    const t = JSON.parse(readFileSync(f, 'utf8'));
    if (t.wireable !== 'template' || !t.name || !Array.isArray(t.pins)) throw new Error('not a Wireable template');
    const f3 = t.format >= 3;
    const dirs = f3 ? DIRS : ['in', 'out'];
    const conns = new Set((t.connectors || []).map((c) => c.name));
    for (const c of t.connectors || []) {
      if (c.type != null && !CONN_TYPES.includes(c.type)) throw new Error(`connector ${c.name}: type must be one of ${CONN_TYPES.join(', ')}`);
      if (c.gender != null && !GENDERS.includes(c.gender)) throw new Error(`connector ${c.name}: gender must be one of ${GENDERS.join(', ')}`);
    }
    for (const [i, p] of t.pins.entries()) {
      if (p.side !== 'L' && p.side !== 'R') throw new Error(`pin ${i + 1} needs side L or R`);
      // the app ignores these when wrong; here they're reported, so a typo doesn't go unnoticed
      if (p.dir != null && !dirs.includes(p.dir)) throw new Error(`pin ${i + 1}: dir must be one of ${dirs.join(', ')}`);
      if (p.color != null && typeof p.color !== 'string') throw new Error(`pin ${i + 1}: color must be text, e.g. "WHT/BLU"`);
      if (p.lead != null && typeof p.lead !== 'string') throw new Error(`pin ${i + 1}: lead must be text, e.g. "WHT/BLU"`);
      if (p.sig != null && !SIGS.includes(p.sig)) throw new Error(`pin ${i + 1}: sig must be one of ${SIGS.join(', ')}`);
      if (p.state != null && !STATES.includes(p.state)) throw new Error(`pin ${i + 1}: state must be one of ${STATES.join(', ')}`);
      if (p.connector != null && !conns.has(p.connector)) throw new Error(`pin ${i + 1}: no connector "${p.connector}"`);
      if (p.sub != null && !(t.groups || []).find((g) => g.name === p.group)?.subs?.some((s) => s.name === p.sub)) throw new Error(`pin ${i + 1}: no sub-group "${p.sub}" in group "${p.group}"`);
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
