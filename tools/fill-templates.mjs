// Fills in the LRU data of the repo's templates (December 2026): structured sources (LRU-5), group
// colors by function (LRU-35), twisted pairs and triples and TX/RX complements (LRU-40, LRU-42), and a
// few group and connector fixes. Run from the repo root; running it again changes nothing.
//   node tools/fill-templates.mjs
//
// - source: read from each template's own notes (the manual's title, number, revision and table).
//   Nothing is added that the notes don't say.
// - Group colors: one color per function, the same in every template (COLOR_OF below).
// - Links: ASSIGNED BY RULES on the function text (HI/LO and RETURN, A/B, +/-, CAN-H/L, stereo
//   L/R/LO, an indicator's +LEFT/+RIGHT and so on), only where each pin has exactly one partner in its
//   group. Not read from the manuals' wiring diagrams. No template has a shield or drain pin, so there
//   are no shield links.
// - Every contact exists (LRU-11): checked; any missing one is added unused, as the app would.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'resources/templates';

// ---- sources (LRU-5), from each template's notes ----
const HDX = { title: 'SkyView HDX System Installation Manual', document: '103261-000', revision: 'P' };
const G5 = { title: 'G5 Electronic Flight Instrument Part 23 AML STC Installation Manual', document: '190-01112-10', revision: '29' };
const GTX3X5 = { title: 'GTX 3X5 Transponder TSO Installation Manual', document: '190-01499-02', revision: '25' };
const KX = { title: 'KX 155A/165A COMM/NAV System Installation Manual', document: '006-10542-0003', revision: '3' };
const TRIG = { title: 'TT21/TT22 Mode S Transponder Installation Manual', document: '00560-00', revision: 'Issue AI' };
const SOURCES = {
  'ack/a-30.json': { title: 'Model A-30 Altitude Digitizer Operation and Installation Manual', document: 'A30M', revision: '06', ref: 'Section 3, Figure 3' },
  'ack/e-04.json': { title: 'Model E-04 ELT Installation Manual / Operation Manual', document: 'E04M', revision: '1.6', ref: 'Section 6, GPS Interface Installation' },
  'bendix-king/kx-155a.json': { ...KX, ref: 'Figures 2-7 and 2-8' },
  'bendix-king/kx-165a.json': { ...KX, ref: 'Figures 2-7 and 2-9' },
  'dynon/skyview-hdx-display.json': { ...HDX, ref: 'Section 31.6.2, Table 72' },
  'dynon/sv-adahrs-200.json': { ...HDX, ref: 'Section 31.6.4, Table 73; Section 9.2' },
  'dynon/sv-adsb-472.json': { ...HDX, ref: 'Section 31.6.7, Table 77' },
  'dynon/sv-ap-panel.json': { ...HDX, ref: 'Section 31.6.9, Table 79' },
  'dynon/sv-arinc-429.json': { ...HDX, ref: 'Section 31.6.6, Table 76' },
  'dynon/sv-ems-220.json': { ...HDX, ref: 'Section 31.6.5, Tables 74 and 75' },
  'dynon/sv-net-servo.json': { ...HDX, ref: 'Section 31.6.1, Table 71' },
  'dynon/sv-xpndr-261.json': { ...HDX, ref: 'Section 31.6.8, Table 78' },
  'garmin/config-module.json': { title: 'GTN 6XX/7XX Part 23 AML STC System Maintenance Manual', document: '190-01007-A1', revision: '5', ref: 'Section 6.6, Tables 6-2 and 6-3' },
  'garmin/g5.json': { ...G5, ref: 'Appendix A, A.1.1 (J51)' },
  'garmin/gmu-11.json': { ...G5, ref: 'Appendix A, A.2.1 (J111)' },
  'garmin/gad-29.json': { ...G5, ref: 'Appendix A, A.3.1 (J291) and A.3.2 (J292)' },
  'garmin/gad-13.json': { ...G5, ref: 'Appendix A, A.4.1 (J131)' },
  'garmin/gma-340.json': { title: 'GMA 340 Audio Panel Installation Manual', document: '190-00149-01', revision: 'L', ref: 'Section 2.5, Table 2-1' },
  'garmin/gma-345.json': { title: 'GMA 342/345 Installation Manual', document: '190-01878-02', revision: '6', ref: 'Section 4.2, Tables 4-1 and 4-2' },
  'garmin/gns-430w.json': { title: '400W Series Installation Manual', document: '190-00356-02', revision: 'E', ref: 'Sections 4.1.1, 4.1.2 and 4.1.3' },
  'garmin/gns-530w.json': { title: '500W Series Installation Manual', document: '190-00357-02', revision: 'E', ref: 'Sections 4.1.1, 4.1.4 and 4.1.5' },
  'garmin/gtx-327.json': { title: 'GTX 327 Transponder Installation Manual', document: '190-00187-02', revision: 'K', ref: 'Section 4, Table 4-1' },
  'garmin/gtx-330.json': { title: 'GTX 330/330D Transponder Installation Manual', document: '190-00207-02', revision: 'K', ref: 'Table 4-1' },
  'garmin/gtx-335.json': { ...GTX3X5, ref: 'Section 5.2, Table 5-1' },
  'garmin/gtx-345.json': { ...GTX3X5, ref: 'Sections 5.2 and 5.3, Tables 5-1 and 5-2' },
  'ps-engineering/pma8000bt.json': { title: 'PMA8000BT Installation and Operator\'s Manual', document: '200-890-1702', revision: 'New (April 2011)', ref: 'Section 2.9' },
  'trig/tc20.json': { ...TRIG, ref: 'Section 5.7.1' },
  'trig/tt22.json': { ...TRIG, ref: 'Section 5.5.1' },
};

// ---- group colors (LRU-35): one per function, in every template ----
const COLOR_OF = [
  ['red', /^(Power|Sensor power|Trim motor)$/],
  ['brown', /^(Signal ground)$/],
  ['yellow', /^(Lighting)$/],
  ['green', /^(Audio|NAV audio|COM( \d)?|COM 3 \/ telephone|Receivers|Marker beacon|Pilot|Copilot|Passengers|Music|Speaker)$/],
  ['blue', /^(ARINC 429)$/],
  ['violet', /^(RS-232|RS-422|Serial|Serial ports)$/],
  ['teal', /^(CAN bus|Ethernet|USB|SkyView network|Controller bus|Config module|OBI|DME)$/],
  ['orange', /^(Discretes|Contact inputs|Annunciators|Control|Altitude encoder|Time mark|Loopback|Trim)$/],
  ['pink', /^(Main indicator|VOR\/LOC indicator|Glideslope indicator|Nav indicator|Glideslope|Heading \/ course.*|Temperature probe|CHT \/ EGT|Thermocouples|RPM|Fuel flow|Manifold pressure|Current|Voltmeters|General purpose inputs)$/],
  ['gray', /^(Unused)$/],
];
const colorOf = (name) => COLOR_OF.find(([, re]) => re.test(name))?.[0] || null;

// ---- per-template fixes ----
const FIX = {
  // UNIT ID is a strap input (open or grounded), not a config module pin: the group was misnamed.
  'garmin/g5.json': (t) => renameGroup(t, 'Config module', 'Discretes'),
  'garmin/gmu-11.json': (t) => renameGroup(t, 'Config module', 'Discretes'),
  // The source contradicts itself on this connector's contacts (Table 3-1: high-density pin
  // contacts; Figure B-2 and Figure 4-1: standard-density socket connector), so the crimp contact
  // and the gender it implies are left out.
  'garmin/gtx-327.json': (t) => {
    const c = t.connectors.find((x) => x.name === 'P3271');
    if (!c) return;
    delete c.gender; delete c.crimp;
    c.notes = 'Kit 011-00651-01; nutplate 125-00046-00. Figure B-2 lists contacts 336-00022-00 (socket, size 20) and 336-00023-00 (size 20-18, 5 of them). Conflict in the source: Table 3-1 lists high-density pin contacts for P3271, while Figure B-2 and Figure 4-1 show a standard-density socket connector, so the crimp contact and the unit\'s gender are left out until a later revision settles it. GTX 327 IM 190-00187-02 Rev K.';
  },
};
function renameGroup(t, from, to) {
  const g = t.groups.find((x) => x.name === from);
  if (!g || t.groups.some((x) => x.name === to)) return;
  g.name = to;
  for (const p of t.pins) if (p.group === from) p.group = to;
}

// Links the rules can't find (a pin's partner isn't named the same way), and ones they'd find wrongly.
const EXTRA_LINKS = {
  'dynon/skyview-hdx-display.json': [{ kind: 'triple', pins: [['D37', '13'], ['D37', '31'], ['D37', '30']] }], // AUDIO OUTPUT LEFT, RIGHT, AUDIO GROUND
  'dynon/sv-xpndr-261.json': [{ kind: 'txrx', pins: [['D25', '7'], ['D25', '5']] }], // SERIAL TX, SERIAL RX (GPS SERIAL INPUT is a second input)
  'bendix-king/kx-155a.json': [{ kind: 'pair', pins: [['P155A1', '9'], ['P155A1', 'K']] }], // COM AUD/SIDETONE/INTERCOM OUT and its LO
  'bendix-king/kx-165a.json': [{ kind: 'pair', pins: [['P165A1', '9'], ['P165A1', 'K']] }],
};
const SKIP_TXRX = { 'trig/tt22.json': true }; // TIS TRAFFIC OUT and GPS POSITION IN are separate ports

// ---- link rules ----
const NO_LINK_GROUPS = /^(Power|Lighting|Sensor power|Signal ground|Unused|Trim motor)$/;
const linkable = (p) => !['unused', 'reserved', 'nc'].includes(p.state) && !NO_LINK_GROUPS.test(p.group || '');
const ref = (p) => (p.connector ? [p.connector, p.label] : p.label);
// The function text, cleaned: no "*" or footnote marks, no parenthetical notes but (L) and (R).
const clean = (f) => (f || '').toUpperCase().replace(/\*/g, '').replace(/\[\d+\]/g, '').replace(/\((?![LR]\))[^)]*\)/g, '')
  .replace(/#\s+/g, '#').replace(/\s+/g, ' ').trim();
// Each rule gives a pin a [key, role] or null. Pins with the same key in a group form a link when
// the roles are exactly the rule's set, one pin each; the link's pins go in the rule's role order.
const DROP = new Set(['HI', 'LO', 'LOW', 'RETURN', 'L', 'R', '(L)', '(R)', 'LEFT', 'RIGHT', 'IN', 'OUT', 'INPUT', 'OUTPUT', 'AUDIO']);
const HILO_SIGS = new Set(['audio', 'analog', 'rf', 'usb']);
const RULES = [
  { // stereo: left, right and their low
    kind: 'triple', roles: ['L', 'R', 'LO'],
    of: (p, f) => {
      if (p.sig !== 'audio') return null;
      const w = f.split(' ');
      const role = w.some((x) => ['L', 'LEFT', '(L)'].includes(x)) ? 'L' : w.some((x) => ['R', 'RIGHT', '(R)'].includes(x)) ? 'R'
        : w.some((x) => ['LO', 'LOW', 'RETURN'].includes(x)) ? 'LO' : null;
      return role ? [w.filter((x) => !DROP.has(x)).join(' '), role] : null;
    },
  },
  { // a signal and its low or return
    kind: 'pair', roles: ['HI', 'LO'],
    of: (p, f) => {
      if (!HILO_SIGS.has(p.sig) || /,/.test(f)) return null;
      const w = f.split(' ');
      if (w.some((x) => ['L', 'R', 'LEFT', 'RIGHT', '(L)', '(R)'].includes(x))) return null;
      const role = w.some((x) => ['LO', 'LOW', 'RETURN'].includes(x)) ? 'LO' : 'HI';
      return [w.filter((x) => !DROP.has(x)).join(' '), role];
    },
  },
  { // a differential pair named A and B (ARINC 429, RS-422, Ethernet, SkyView network, Trig TMAP, time mark)
    kind: 'pair', roles: ['A', 'B'],
    of: (p, f) => {
      if (/RESOLVER|ROTOR|STATOR|LAMP|ANNUNCIATE/.test(f)) return null;
      // the letter on its own, or after a channel number (1A) or Trig's TMAP (TMAPA): not DATA's last A
      const m = f.match(/^(.*?)(?:\s|(?<=\d)|(?<=TMAP))([AB])$/);
      return m && m[1] ? [m[1], m[2]] : null;
    },
  },
  { kind: 'pair', roles: ['H', 'L'], of: (p, f) => { const m = f.match(/^(.*)-([HL])$/); return m ? [m[1], m[2]] : null; } }, // CAN-H, CAN-L
  { // + and -: a thermocouple input, a current shunt, USB data
    kind: 'pair', roles: ['+', '-'],
    of: (p, f) => { const m = f.match(/^(.*?\S)\s?([+-])( .*)?$/); return m && !/^[+-]/.test(f) ? [`${m[1]}${m[3] || ''}`, m[2]] : null; },
  },
  { // a thermocouple's leads by the ANSI color code: red is the negative lead
    kind: 'pair', roles: ['+', '-'],
    of: (p, f) => { const m = f.match(/^((?:CHT|EGT)\d) (RED|WHITE|YELLOW)$/); return m ? [m[1], m[2] === 'RED' ? '-' : '+'] : null; },
  },
  { // an indicator's deviation, to/from and flag outputs
    kind: 'pair', roles: ['A', 'B'],
    of: (p, f) => {
      const pairs = [['+LEFT', '+RIGHT'], ['+TO', '+FROM'], ['+UP', '+DOWN'], ['+UP', '+DN'], ['+FLAG', '-FLAG']];
      const w = f.split(' ');
      for (const [a, b] of pairs) {
        const i = w.findIndex((x) => x === a || x === b);
        if (i >= 0) return [`${w.filter((_, j) => j !== i).join(' ')}|${a}`, w[i] === a ? 'A' : 'B'];
      }
      return null;
    },
  },
];
function txrxRole(f) {
  const w = f.split(' ');
  if (w.some((x) => ['TX', 'OUT', 'OUTPUT'].includes(x))) return 'TX';
  if (w.some((x) => ['RX', 'IN', 'INPUT'].includes(x))) return 'RX';
  return null;
}
function findLinks(rel, t) {
  const used = new Set(), links = [];
  const pins = t.pins.filter(linkable);
  const byGroup = new Map();
  for (const p of pins) { const k = `${p.group || ''}`; if (!byGroup.has(k)) byGroup.set(k, []); byGroup.get(k).push(p); }
  // ARINC 429 sub-groups: A and B, a repeated output paired in listed order (12/24 and 13/25, say)
  for (const g of t.groups) for (const s of g.subs || []) {
    const ps = pins.filter((p) => p.group === g.name && p.sub === s.name);
    const a = ps.filter((p) => p.sig === 'arinc429-a'), b = ps.filter((p) => p.sig === 'arinc429-b');
    if (!a.length || a.length !== b.length) continue;
    a.forEach((p, i) => { links.push({ kind: 'pair', pins: [ref(p), ref(b[i])] }); used.add(p); used.add(b[i]); });
  }
  for (const rule of RULES) {
    for (const ps of byGroup.values()) {
      const keys = new Map();
      for (const p of ps) {
        if (used.has(p)) continue;
        const r = rule.of(p, clean(p.func));
        if (!r) continue;
        if (!keys.has(r[0])) keys.set(r[0], []);
        keys.get(r[0]).push({ p, role: r[1] });
      }
      for (const list of keys.values()) {
        if (list.length !== rule.roles.length) continue;
        const ordered = rule.roles.map((role) => list.filter((x) => x.role === role));
        if (ordered.some((x) => x.length !== 1)) continue;
        links.push({ kind: rule.kind, pins: ordered.map((x) => ref(x[0].p)) });
        for (const x of ordered) used.add(x[0].p);
      }
    }
  }
  // TX/RX complements (LRU-42): an RS-232 port's transmit and receive, by sub-group or port number
  if (!SKIP_TXRX[rel]) {
    for (const ps of byGroup.values()) {
      const ports = new Map();
      for (const p of ps) {
        if (p.sig !== 'rs232') continue;
        const f = clean(p.func), role = txrxRole(f);
        if (!role) continue;
        const k = p.sub || (f.match(/(\d+)$/)?.[1] ?? '');
        if (!ports.has(k)) ports.set(k, []);
        ports.get(k).push({ p, role });
      }
      for (const list of ports.values()) {
        const tx = list.filter((x) => x.role === 'TX'), rx = list.filter((x) => x.role === 'RX');
        if (tx.length === 1 && rx.length === 1) links.push({ kind: 'txrx', pins: [ref(tx[0].p), ref(rx[0].p)] });
      }
    }
  }
  const key = (l) => JSON.stringify(l.pins);
  for (const l of EXTRA_LINKS[rel] || []) if (!links.some((x) => x.pins.some((r) => l.pins.some((q) => JSON.stringify(q) === JSON.stringify(r))))) links.push(l);
  return links.filter((l, i) => links.findIndex((x) => key(x) === key(l)) === i);
}

// ---- every contact exists (LRU-11), as the app's ensureContacts makes them ----
function ensureContacts(t) {
  let added = 0;
  for (const c of t.connectors || []) {
    const names = c.contactNames || (c.contacts ? Array.from({ length: c.contacts }, (_, i) => String(i + 1)) : []);
    const have = new Set(t.pins.filter((p) => p.connector === c.name).map((p) => String(p.label)));
    const missing = names.filter((n) => !have.has(n));
    if (!missing.length) continue;
    if (!t.groups.some((g) => /^unused$/i.test(g.name))) t.groups.push({ name: 'Unused', hidden: true });
    const ug = t.groups.find((g) => /^unused$/i.test(g.name)).name;
    const side = t.pins.find((p) => p.connector === c.name)?.side || 'L';
    let at = -1;
    t.pins.forEach((p, i) => { if (p.connector === c.name) at = i; });
    t.pins.splice(at + 1, 0, ...missing.map((label) => ({ side, connector: c.name, group: ug, label, func: '', state: 'unused' })));
    added += missing.length;
  }
  return added;
}

// ---- the run ----
const bump = (v) => (String(v || '1.0') === '1.0' ? '1.1' : v);
function fill(rel, t0) {
  const t = structuredClone(t0);
  FIX[rel]?.(t);
  const added = ensureContacts(t);
  t.groups = (t.groups || []).map((g) => {
    const color = colorOf(g.name);
    const { name, color: _c, ...rest } = g;
    return color ? { name, color, ...rest } : { name, ...rest };
  });
  const links = findLinks(rel, t);
  const { wireable, format, id, name, maker, model, partNumber, version, keywords, label, notes, source: _s, connectors, groups, pins, links: _l, ...rest } = t;
  const source = SOURCES[rel];
  const out = { wireable, format, id, name, maker, model, partNumber, version, keywords, label, notes, ...(source ? { source } : {}), ...rest,
    ...(connectors ? { connectors } : {}), groups, pins, ...(links.length ? { links } : {}) };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  const changed = JSON.stringify({ ...out, version: 0 }) !== JSON.stringify({ ...t0, version: 0 });
  if (changed) out.version = bump(version);
  return { out, changed, added, links };
}

// As the other tools write templates (one-space indent), but each pin reference of a link on one line.
function serialize(t) {
  const s = JSON.stringify(t, null, 1), at = s.indexOf('\n "links": [');
  if (at < 0) return s;
  return s.slice(0, at) + s.slice(at).replace(/\[\n\s+("(?:[^"\\]|\\.)*"),\n\s+("(?:[^"\\]|\\.)*")\n\s+\]/g, '[$1, $2]');
}
const files = [];
(function walk(dir) {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.json') && n !== 'index.json') files.push(p); }
})(ROOT);
const tally = { sources: 0, colored: 0, links: {} };
for (const f of files.sort()) {
  const raw = readFileSync(f, 'utf8'), eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const rel = f.slice(ROOT.length + 1).split('\\').join('/');
  const { out, changed, added, links } = fill(rel, JSON.parse(raw));
  if (out.source) tally.sources++;
  tally.colored += out.groups.filter((g) => g.color).length;
  for (const l of links) tally.links[l.kind] = (tally.links[l.kind] || 0) + 1;
  const kinds = Object.entries(links.reduce((m, l) => ({ ...m, [l.kind]: (m[l.kind] || 0) + 1 }), {})).map(([k, n]) => `${n} ${k}`).join(', ');
  console.log(`${rel}: ${changed ? `v${out.version}` : 'unchanged'}${added ? `, ${added} contacts added` : ''}${out.source ? '' : ', no source'}, links: ${kinds || 'none'}`);
  const uncolored = out.groups.filter((g) => !g.color).map((g) => g.name);
  if (uncolored.length) console.log(`  no color for: ${uncolored.join(', ')}`);
  const text = serialize(out).replace(/\n/g, eol) + eol;
  if (text !== raw) writeFileSync(f, text);
}
console.log(`\n${tally.sources} sources, ${tally.colored} groups colored, links: ${JSON.stringify(tally.links)}`);
