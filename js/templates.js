// Black box templates.
//  - Repo templates: JSON files under resources/templates/, listed in resources/templates/index.json
//    (regenerate it with `node tools/index-templates.mjs` after adding or changing a file).
//  - My templates: the user's own, kept in this browser's storage. Added by importing a file or by
//    saving a box as a template; each can be downloaded back out as a file.
// A templated box is a black box created from a template: its pins are copied into the drawing,
// and it remembers which template (and version) it came from. A plain box never becomes one.

const TEMPLATE_FORMAT = 3;
const TPL_DIR = 'resources/templates/';
const MY_TPL_KEY = 'wireable.templates.v1';
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const tplState = { repo: [], repoStatus: 'loading', mine: [], cache: new Map() };

// ---------- pin, connector and group fields (format 3) ----------
// The same fields are kept on a template's pins and connectors and on a box's: these copy the ones
// that are set, cleaned, from `src` onto `out`. Empty values are left out.
const str = (v) => (v == null ? '' : String(v).trim());
const PIN_DIR_KEYS = PIN_DIRS.map((d) => d[0]);
const PIN_STATE_KEYS = PIN_STATES.map((d) => d[0]);
const PIN_TEXT_FIELDS = ['sig', 'notes', 'volt', 'amp', 'gauge', 'lead'];
function copyPinFields(src, out, { cfg = false } = {}) {
  if (PIN_DIR_KEYS.includes(src.dir)) out.dir = src.dir;
  if (PIN_STATE_KEYS.includes(src.state) && src.state !== 'used') out.state = src.state;
  for (const k of PIN_TEXT_FIELDS) { const v = str(src[k]); if (v) out[k] = v; }
  if (src.req) out.req = true;
  const opts = Array.isArray(src.opts) ? src.opts.map(str).filter(Boolean) : [];
  if (opts.length) out.opts = opts;
  if (cfg && str(src.cfg)) out.cfg = str(src.cfg); // a configured function is job data: never in a template
  return out;
}
const CONN_TEXT_FIELDS = ['type', 'plug', 'crimp', 'backshell', 'notes'];
const CONN_GENDER_KEYS = CONN_GENDERS.map((g) => g[0]);
function copyConnFields(src, out) {
  for (const k of CONN_TEXT_FIELDS) { const v = str(src[k]); if (v) out[k] = v; }
  if (CONN_GENDER_KEYS.includes(src.gender)) out.gender = src.gender;
  const n = Math.round(Number(src.contacts));
  if (n > 0 && n <= 400) out.contacts = n;
  const names = Array.isArray(src.contactNames) ? src.contactNames.map(str).filter(Boolean) : [];
  if (names.length) out.contactNames = names;
  if (Number(src.rot) === 180) out.rot = 180;
  if (src.hidden) out.hidden = true;
  return out;
}
const groupColorKey = (v) => (GROUP_COLORS.some((g) => g[0] === v) ? v : '');

// Check a template object and return a clean copy, or throw an Error saying what's wrong.
function checkTemplate(t) {
  if (!t || typeof t !== 'object' || t.wireable !== 'template') throw new Error('not a Wireable template (missing "wireable": "template")');
  if ((t.format || 1) > TEMPLATE_FORMAT) throw new Error('made by a newer version of Wireable');
  const name = String(t.name || '').trim();
  if (!name) throw new Error('the template has no name');
  if (!Array.isArray(t.pins)) throw new Error('the template has no "pins" list');
  // Format 3 adds connector types and harness parts, group colors and sub-groups, the pin fields
  // (direction, signal type, state, notes, limits, configurable options, lead color) and links.
  // Format 2: "connectors" (the plugs) and "groups" (what the pins are for), each a list of names in
  // the order they're drawn; a pin names its "connector" and its "group". A group can be "hidden"
  // (an "Unused" group of spare and reserved pins, say): its pins are kept but not drawn.
  // Format 1 had only connectors, called "groups", each with its own "hideUnused".
  const fmt = t.format || 1, v1 = fmt < 2;
  const named = (list, more) => (Array.isArray(list) ? list : []).map((g) => ({ name: String(g?.name ?? g ?? '').trim(), ...more(g || {}) })).filter((g) => g.name);
  const connectors = named(v1 ? t.groups : t.connectors, (g) => copyConnFields(g, {}));
  const groups = v1 ? [] : named(t.groups, (g) => {
    const out = {};
    if (g.hidden) out.hidden = true;
    if (groupColorKey(g.color)) out.color = g.color;
    const subs = named(g.subs, (s) => (s.hidden ? { hidden: true } : {}));
    if (subs.length) out.subs = subs;
    return out;
  });
  const hideUnused = v1 ? (Array.isArray(t.groups) && t.groups.some((g) => g?.hideUnused)) : !!t.hideUnused;
  const nameIn = (list, v) => {
    const n = v == null ? '' : String(v).trim();
    if (n && !list.some((g) => g.name === n)) list.push({ name: n });
    return n;
  };
  const pins = t.pins.map((p, i) => {
    if (p?.side !== 'L' && p?.side !== 'R') throw new Error(`pin ${i + 1} needs "side": "L" or "R"`);
    const out = { side: p.side, label: String(p.label ?? ''), func: String(p.func ?? '') };
    // before format 3 only "in" and "out" were kept, and the lead color was called "color"
    copyPinFields(fmt < 3 ? { dir: p.dir === 'in' || p.dir === 'out' ? p.dir : '', lead: p.color } : p, out);
    const cname = nameIn(connectors, v1 ? p.group : p.connector);
    if (cname) out.connector = cname;
    const gname = v1 ? '' : nameIn(groups, p.group);
    if (gname) out.group = gname;
    const sname = str(p.sub);
    if (gname && sname) {
      const g = groups.find((x) => x.name === gname);
      if (!(g.subs || []).some((s) => s.name === sname)) g.subs = [...(g.subs || []), { name: sname }];
      out.sub = sname;
    }
    return out;
  });
  // links name their pins by connector and number: ["J1", "12"], or just "12" for a pin in no connector
  const pinRef = (r) => {
    const [cn, lb] = Array.isArray(r) ? [str(r[0]), str(r[1])] : ['', str(r)];
    return pins.some((p) => (p.connector || '') === cn && p.label === lb) ? (cn ? [cn, lb] : lb) : null;
  };
  const links = (Array.isArray(t.links) ? t.links : []).flatMap((l) => {
    const k = LINK_KINDS[l?.kind];
    if (!k) return [];
    const ps = (Array.isArray(l.pins) ? l.pins : []).map(pinRef).filter(Boolean);
    const out = { kind: l.kind, pins: ps };
    if (l.kind === 'shield') {
      out.shield = pinRef(l.shield);
      if (SHIELD_ENDS.some((e) => e[0] === l.end && e[0])) out.end = l.end;
      if (!out.shield || !ps.length) return [];
    } else if (ps.length < k.min || ps.length > k.max) return [];
    return [out];
  });
  const src = t.source && typeof t.source === 'object' ? t.source : {};
  const source = {};
  for (const k of ['title', 'document', 'revision', 'ref']) if (str(src[k])) source[k] = str(src[k]);
  const maker = String(t.maker || '').trim();
  const out = {
    wireable: 'template', format: TEMPLATE_FORMAT,
    id: slug(t.id) || slug(`${maker} ${name}`),
    name, maker,
    model: String(t.model || ''),
    partNumber: String(t.partNumber || ''),
    version: String(t.version || '1.0'),
    keywords: Array.isArray(t.keywords) ? t.keywords.map(String) : [],
    label: String(t.label || name),
    notes: String(t.notes || ''),
  };
  if (Object.keys(source).length) out.source = source;
  Object.assign(out, { hideUnused, connectors, groups, pins });
  if (links.length) out.links = links;
  return out;
}

// ---------- My templates (browser storage) ----------
function loadMine() {
  try {
    const list = JSON.parse(localStorage.getItem(MY_TPL_KEY) || '[]');
    tplState.mine = (Array.isArray(list) ? list : []).flatMap((t) => { try { return [checkTemplate(t)]; } catch { return []; } });
  } catch { tplState.mine = []; }
}
function storeMine() {
  try { localStorage.setItem(MY_TPL_KEY, JSON.stringify(tplState.mine)); return true; } catch { return false; }
}
const findMine = (id) => tplState.mine.find((t) => t.id === id);
// Add or replace a template in My templates. Asks before replacing one with the same name.
function saveMine(t) {
  const i = tplState.mine.findIndex((x) => x.id === t.id);
  if (i >= 0 && !confirm(`"${t.name}" is already in My templates. Replace it?`)) return false;
  if (i >= 0) tplState.mine[i] = t; else tplState.mine.push(t);
  if (!storeMine()) { alert('Could not save: this browser\'s storage is full or blocked.'); return false; }
  emit();
  return true;
}
function deleteMine(id) {
  const t = findMine(id);
  if (!t || !confirm(`Remove "${t.name}" from My templates? Boxes already placed from it are not affected.`)) return;
  tplState.mine = tplState.mine.filter((x) => x !== t);
  storeMine();
  emit();
}
const templateFileName = (t) => `${slug(t.maker ? `${t.maker} ${t.name}` : t.name) || 'template'}.json`;
function downloadTemplate(t) { download(templateFileName(t), JSON.stringify(t, null, 2), 'application/json'); }

// Import template files picked by the user; returns the names that were added.
async function importTemplateFiles(files) {
  const added = [], failed = [];
  for (const f of files) {
    try {
      const t = checkTemplate(JSON.parse(await f.text()));
      if (saveMine(t)) added.push(t.name);
    } catch (err) { failed.push(`${f.name}: ${err.message}`); }
  }
  if (failed.length) alert(`Could not import:\n${failed.join('\n')}`);
  return added;
}

// ---------- repo templates ----------
async function loadRepoTemplates() {
  try {
    const idx = await fetchJson(`${TPL_DIR}index.json`);
    tplState.repo = (idx.templates || []).filter((t) => t.path && t.name);
    tplState.repoStatus = 'ok';
  } catch {
    tplState.repoStatus = 'unavailable';
  }
  emit();
}

// ---------- search ----------
// Every template, repo and mine, as list entries: { id, name, maker, model, version, source, ... }.
function templateEntries() {
  const mine = tplState.mine.map((t) => ({ id: t.id, name: t.name, maker: t.maker, model: t.model, partNumber: t.partNumber, version: t.version, keywords: t.keywords, source: 'mine' }));
  const repo = tplState.repo.map((t) => ({ ...t, id: t.id || slug(`${t.maker} ${t.name}`), source: 'repo' }));
  return [...mine, ...repo];
}
function searchTemplates(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return templateEntries()
    .filter((e) => {
      const hay = [e.name, e.maker, e.model, e.partNumber, ...(e.keywords || [])].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => (a.maker || '').localeCompare(b.maker || '') || a.name.localeCompare(b.name) || (a.source === 'mine' ? -1 : 1));
}
async function getTemplate(entry) {
  if (entry.source === 'mine') return findMine(entry.id);
  if (tplState.cache.has(entry.path)) return tplState.cache.get(entry.path);
  const t = checkTemplate(await fetchJson(TPL_DIR + entry.path));
  tplState.cache.set(entry.path, t);
  return t;
}

// ---------- boxes from templates, templates from boxes ----------
// The template's connectors, groups, pins and links as a box's. The template only says which
// connector, group and sub-group each pin is in: on each side the pins are laid out connector by
// connector (in the template's connector order, pins in no connector last), and inside each
// connector group by group (in its group order, ungrouped pins last), sub-group by sub-group,
// keeping the template's pin order within a group. Every contact of a connector with a contact
// count exists: any the template leaves out is added, unused (LRU-11).
function templateBox(t) {
  const conns = (t.connectors || []).map((g, i) => copyConnFields(g, { id: `tk${i + 1}`, name: g.name }));
  let sn = 0;
  const groups = (t.groups || []).map((g, i) => {
    const out = { id: `tg${i + 1}`, name: g.name, hidden: !!g.hidden };
    if (g.color) out.color = g.color;
    if (g.subs?.length) out.subs = g.subs.map((s) => ({ id: `ts${++sn}`, name: s.name, hidden: !!s.hidden }));
    return out;
  });
  const cid = new Map(conns.map((g) => [g.name, g.id])), gid = new Map(groups.map((g) => [g.name, g.id]));
  const at = (ids, id) => (id ? [...ids.values()].indexOf(id) : Infinity);
  const pins = t.pins.map((p, i) => {
    const pin = copyPinFields(p, { id: `t${i + 1}`, side: p.side, label: p.label, func: p.func });
    if (p.connector && cid.has(p.connector)) pin.conn = cid.get(p.connector);
    if (p.group && gid.has(p.group)) pin.group = gid.get(p.group);
    const g = groups.find((x) => x.id === pin.group);
    const s = p.sub && g?.subs?.find((x) => x.name === p.sub);
    if (s) pin.sub = s.id;
    return { pin, key: [at(cid, pin.conn), at(gid, pin.group), s ? g.subs.indexOf(s) : Infinity, i] };
  });
  const cmp = (a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2] || a.key[3] - b.key[3];
  for (const side of ['L', 'R']) pins.filter((q) => q.pin.side === side).sort(cmp).forEach((q, r) => { q.pin.row = r; });
  const box = { pins: pins.map((q) => q.pin), conns, groups, hideUnused: !!t.hideUnused };
  // links: each pin reference (connector and number) as the pin's id
  const find = (r) => {
    const [cn, lb] = Array.isArray(r) ? r : ['', r];
    return box.pins.find((p) => (cn ? p.conn === cid.get(cn) : !p.conn) && p.label === lb)?.id;
  };
  const links = (t.links || []).map((l, i) => {
    const out = { id: `tl${i + 1}`, kind: l.kind, pins: l.pins.map(find).filter(Boolean) };
    if (l.kind === 'shield') { out.shield = find(l.shield); out.end = l.end || ''; }
    return out;
  });
  if (links.length) box.links = links;
  packBox(box);
  let n = 0;
  for (const g of conns) ensureContacts(box, g.id, (k) => `t${k}x${++n}`);
  return box;
}
// What a box carries over from its template, for placing it.
const boxParts = (b) => ({ pins: b.pins, conns: b.conns, groups: b.groups, hideUnused: b.hideUnused, ...(b.links ? { links: b.links } : {}) });
function boxFromTemplate(t, source, x, y) {
  const box = boxParts(t.box || templateBox(t));
  return addComp('B', x, y, {
    label: t.label,
    ...JSON.parse(JSON.stringify(box)),
    template: { id: t.id, name: t.name, maker: t.maker, version: t.version, source, notes: t.notes || '', ...(t.source ? { ref: t.source } : {}) },
  });
}
// One order for things seen in several runs (each run in its own order): every thing comes after
// whatever comes before it in some run, else in the order first seen. A contradiction (A before B
// in one run, B before A in another) is settled by first seen.
function mergeOrders(runs) {
  const seen = [...new Set(runs.flat())];
  const before = new Map(seen.map((x) => [x, new Set()]));
  for (const run of runs) for (let i = 1; i < run.length; i++) if (run[i] !== run[i - 1]) before.get(run[i]).add(run[i - 1]);
  const out = [], done = new Set();
  while (out.length < seen.length) {
    const next = seen.find((x) => !done.has(x) && [...before.get(x)].every((y) => done.has(y))) || seen.find((x) => !done.has(x));
    out.push(next); done.add(next);
  }
  return out;
}
// A box as a template. Connectors and groups are listed in an order that lays the template out the
// way the box is drawn: connectors in their order on each side, groups in their order in each
// connector (as near as one order for the whole box allows).
function templateFromBox(c, meta) {
  const ordered = ['L', 'R'].flatMap((side) => sidePins(c, side));
  const runs = (key, unit) => {
    const m = new Map();
    for (const p of ordered) {
      if (!p[key]) continue;
      const u = unit(p);
      if (!m.has(u)) m.set(u, []);
      if (m.get(u).at(-1) !== p[key]) m.get(u).push(p[key]);
    }
    return [...m.values()];
  };
  const firstSeen = (list, key) => mergeOrders(runs(key, key === 'conn' ? (p) => p.side : (p) => `${p.side}|${p.conn || ''}`))
    .map((id) => list.find((g) => g.id === id)).filter(Boolean);
  const ref = (id) => {
    const p = c.pins.find((q) => q.id === id), cn = boxConn(c, p?.conn)?.name;
    return p ? (cn ? [cn, p.label || ''] : p.label || '') : null;
  };
  const pins = ordered.map((p) => {
    const out = copyPinFields(p, { side: p.side, label: p.label || '', func: p.func || '' });
    if (boxConn(c, p.conn)) out.connector = boxConn(c, p.conn).name;
    if (boxGroup(c, p.group)) out.group = boxGroup(c, p.group).name;
    const s = pinSub(c, p);
    if (s) out.sub = s.name;
    return out;
  });
  const connectors = firstSeen(c.conns || [], 'conn').map((g) => copyConnFields(g, { name: g.name }));
  const groups = firstSeen(c.groups || [], 'group').map((g) => {
    const out = { name: g.name };
    if (g.hidden) out.hidden = true;
    if (g.color) out.color = g.color;
    if (g.subs?.length) out.subs = g.subs.map((s) => (s.hidden ? { name: s.name, hidden: true } : { name: s.name }));
    return out;
  });
  const links = (c.links || []).map((l) => {
    const out = { kind: l.kind, pins: l.pins.map(ref).filter(Boolean) };
    if (l.kind === 'shield') { out.shield = ref(l.shield); if (l.end) out.end = l.end; }
    return out;
  });
  const source = c.template?.ref;
  return checkTemplate({ wireable: 'template', format: TEMPLATE_FORMAT, ...(source ? { source } : {}), ...meta, label: c.label || meta.name, hideUnused: !!c.hideUnused, connectors, groups, pins, links });
}

// A placed box's template notes (its source manual and so on). Boxes placed before notes were kept
// on the box fall back to the template itself, if it's loaded or one of My templates.
function templateNotes(c) {
  const tp = c.template;
  if (!tp) return '';
  if (tp.notes != null) return tp.notes;
  const t = [...tplState.cache.values()].find((t) => t?.id === tp.id) || findMine(tp.id);
  return t?.notes || '';
}

// Pick up a template for placing: the next click on the canvas places a templated box.
async function startTemplatePlace(entry) {
  let t;
  try { t = await getTemplate(entry); } catch (err) { alert(`Could not load the template: ${err.message}`); return; }
  if (!t) return;
  closeEditor();
  const box = templateBox(t);
  enterPlace('B', { ...t, from: entry.source, box, boxPins: box.pins, boxConns: box.conns, boxGroups: box.groups, boxHideUnused: box.hideUnused, boxLinks: box.links });
}

function initTemplates() {
  loadMine();
  loadRepoTemplates();
}
