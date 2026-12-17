// Black box templates.
//  - Repo templates: JSON files under resources/templates/, listed in resources/templates/index.json
//    (regenerate it with `node tools/index-templates.mjs` after adding or changing a file).
//  - My templates: the user's own, kept in this browser's storage. Added by importing a file or by
//    saving a box as a template or a template edited in place; any template, repo or mine, can be
//    exported as a file.
// A linked LRU is a black box created from a template (or saved as one): its pins are copied into
// the drawing, with the template version as its reference data (see "linked LRUs" below), and it
// remembers which template (id and version) it came from.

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
// A template's group colors (REV-162, REV-167): unique among the groups on each connector, so a
// connector face tells its groups apart; a color may repeat on another connector, and a group that
// spans connectors has one color on all of them. A group keeps its color unless an earlier group on
// one of its connectors has it; the rest take the palette's first color free on all their
// connectors. Gray goes to a hidden or "Unused" group first, and to the others only when nothing
// else is free; past the palette's length colors repeat. Pins in no connector count as one.
function groupColorsByConnector(groups, pins) {
  const connsOf = new Map(groups.map((g) => [g.name, new Set()]));
  for (const p of pins) if (p.group && connsOf.has(p.group)) connsOf.get(p.group).add(p.connector || '');
  const usedOn = new Map(); // connector -> colors taken there
  const keys = GROUP_COLORS.map((c) => c[0]), plain = keys.filter((k) => k !== 'gray');
  const spare = (g) => g.hidden || /^unused/i.test(g.name || '');
  for (const g of groups) {
    const cs = [...connsOf.get(g.name)];
    const taken = (k) => cs.some((cn) => usedOn.get(cn)?.has(k));
    if (!g.color || taken(g.color)) {
      const order = spare(g) ? ['gray', ...plain] : [...plain, 'gray'];
      g.color = order.find((k) => !taken(k)) || plain[groups.indexOf(g) % plain.length];
    }
    for (const cn of cs) { if (!usedOn.has(cn)) usedOn.set(cn, new Set()); usedOn.get(cn).add(g.color); }
  }
  return groups;
}

// A group is in one connector (REV-189), as on a box (model.js splitGroupsByConnector): a template
// group with pins in several connectors keeps the one with most of them, and its pins in each other
// become "Name (connector)", with its color and the sub-groups they use.
function splitTemplateGroups(groups, pins) {
  for (const g of [...groups]) {
    const by = new Map();
    for (const p of pins) if (p.group === g.name) { const k = p.connector || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
    if (by.size < 2) continue;
    const keys = [...by.keys()], main = keys.reduce((a, b) => (by.get(b).length > by.get(a).length ? b : a));
    for (const k of keys) {
      if (k === main) continue;
      const name = `${g.name} (${k || 'no connector'})`;
      let ng = groups.find((x) => x.name === name);
      if (!ng) { ng = { ...structuredClone(g), name }; delete ng.subs; groups.splice(groups.indexOf(g) + 1, 0, ng); }
      for (const p of by.get(k)) {
        p.group = name;
        if (p.sub && !(ng.subs || []).some((s) => s.name === p.sub)) {
          const s = (g.subs || []).find((x) => x.name === p.sub);
          ng.subs = [...(ng.subs || []), s ? structuredClone(s) : { name: p.sub }];
        }
      }
    }
  }
  // a sub-group none of its group's pins use any more goes
  for (const g of groups) if (g.subs) { g.subs = g.subs.filter((s) => pins.some((p) => p.group === g.name && p.sub === s.name)); if (!g.subs.length) delete g.subs; }
}
// Check a template object and return a clean copy, or throw an Error saying what's wrong.
// A template's source (LRU-5): the manual's title, document number, revision, the table or figure,
// and optionally a link to the document online (LRU-150).
const SOURCE_KEYS = ['title', 'document', 'revision', 'ref', 'url'];
// The source's link, if it's a web address that can be opened (http or https only).
function sourceUrl(s) {
  const u = str(s?.url);
  if (!u) return '';
  try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
}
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
  splitTemplateGroups(groups, pins);
  groupColorsByConnector(groups, pins);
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
  for (const k of SOURCE_KEYS) if (str(src[k])) source[k] = str(src[k]);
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
// One entry per template id: the latest version saved in this browser. A placed LRU keeps its own
// copy of the version it was made from (c.ref), so older versions need not be kept here.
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
// Put a template in My templates, replacing any with its id, with no questions (the callers ask).
function putMine(t) {
  const i = tplState.mine.findIndex((x) => x.id === t.id);
  if (i >= 0) tplState.mine[i] = t; else tplState.mine.push(t);
  const ok = storeMine();
  if (!ok) tplSay('Could not save to My templates: this browser\'s storage is full or blocked.');
  emit();
  return ok;
}
function dropMine(id) {
  tplState.mine = tplState.mine.filter((x) => x.id !== id);
  storeMine();
  emit();
}
// A message to the user: the app's notice if the UI is up, else nothing.
const tplSay = (msg) => { if (typeof notify === 'function') notify(msg); };
// Add a template to My templates (an import). One with the same id already there is replaced only
// if the user says so. Resolves to true if it was added.
async function saveMine(t) {
  const have = findMine(t.id);
  if (have) {
    const same = have.version === t.version;
    const a = await prjAsk(`"${have.name}" v${have.version} is already in My templates. ${same ? 'Replace it with the imported copy?' : `Replace it with v${t.version} from the file?`} LRUs already placed keep the version they were made from.`, [
      { key: 'replace', label: 'Replace', cls: 'primary', primary: true }, { key: 'cancel', label: 'Keep mine' },
    ]);
    if (a !== 'replace') return false;
  }
  return putMine(t);
}
async function deleteMine(id) {
  const t = findMine(id);
  if (!t) return;
  const a = await prjAsk(`Remove "${t.name}" from My templates? LRUs already placed from it keep their own copy. Export it first if you may want it back.`, [
    { key: 'rm', label: 'Remove', cls: 'danger' }, { key: 'cancel', label: 'Cancel', cls: 'primary', primary: true },
  ]);
  if (a === 'rm') dropMine(id);
}
const templateFileName = (t) => `${slug(t.maker ? `${t.maker} ${t.name}` : t.name) || 'template'}.json`;
function downloadTemplate(t) { download(templateFileName(t), JSON.stringify(t, null, 2), 'application/json'); }
// Export any template, a repo one or one of My templates, as a file (TPL-6).
async function exportTemplateEntry(entry) {
  try { const t = await getTemplate(entry); if (t) downloadTemplate(t); } catch (err) { tplSay(`Could not export the template: ${err.message}`); }
}

// When each template was last used to place an LRU (template id -> time), in this browser: undoing
// a save as template keeps the template if another LRU has used it since (TPL-13).
const TPL_USED_KEY = 'wireable.templates.used.v1';
function tplUsedAt(id) {
  try { return JSON.parse(localStorage.getItem(TPL_USED_KEY) || '{}')[id] || 0; } catch { return 0; }
}
function markTemplateUsed(id) {
  try {
    const m = JSON.parse(localStorage.getItem(TPL_USED_KEY) || '{}');
    m[id] = Date.now();
    localStorage.setItem(TPL_USED_KEY, JSON.stringify(m));
  } catch { /* storage blocked: undo then always removes */ }
}

// Import template files picked by the user; returns the names that were added.
async function importTemplateFiles(files) {
  const added = [], failed = [];
  for (const f of files) {
    try {
      const t = checkTemplate(JSON.parse(await f.text()));
      if (await saveMine(t)) added.push(t.name);
    } catch (err) { failed.push(`${f.name}: ${err.message}`); }
  }
  if (failed.length) prjAlert(`Could not import:\n${failed.join('\n')}`);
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
  if (!entry.path) entry = tplState.repo.find((e) => (e.id || slug(`${e.maker} ${e.name}`)) === entry.id) || entry;
  if (!entry.path) return null;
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
const boxParts = (b) => ({ pins: b.pins, conns: b.conns, groups: b.groups, hideUnused: b.hideUnused, ...(b.hiddenPins ? { hiddenPins: b.hiddenPins } : {}), ...(b.links ? { links: b.links } : {}) });
// What a linked box records about its template: identity, version and the template-level fields.
function templateLink(t, source) {
  return {
    id: t.id, name: t.name, maker: t.maker, model: t.model || '', partNumber: t.partNumber || '', keywords: [...(t.keywords || [])],
    version: t.version, source, notes: t.notes || '', ...(t.source ? { ref: { ...t.source } } : {}),
  };
}
function boxFromTemplate(t, source, x, y) {
  const box = JSON.parse(JSON.stringify(boxParts(t.box || templateBox(t))));
  markTemplateUsed(t.id);
  const c = addComp('B', x, y, { label: t.label, ...box, template: templateLink(t, source) });
  c.ref = refFromBox(c, t.label);
  hidingToList(c, new Set()); // the template's starting hiding, as the box's list (REV-151)
  return c;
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
  // the template's starting hiding, from the box's list (REV-151): a group or sub-group whose pins
  // are all hidden starts hidden; hide unused when every unwired pin is hidden
  const hs = hiddenSet(c) || new Set(), wiredNow = boxWiredPins(c);
  const allHidden = (ids) => ids.length > 0 && ids.every((id) => hs.has(id));
  const hideUnused = hs.size > 0 && c.pins.every((p) => hs.has(p.id) || wiredNow.has(p.id));
  const groups = firstSeen(c.groups || [], 'group').map((g) => {
    const out = { name: g.name };
    if (!hideUnused && allHidden(memberPins(c, 'group', g.id))) out.hidden = true;
    if (g.color) out.color = g.color;
    if (g.subs?.length) out.subs = g.subs.map((s) => (!hideUnused && !out.hidden && allHidden(memberPins(c, 'sub', s.id)) ? { name: s.name, hidden: true } : { name: s.name }));
    return out;
  });
  const links = (c.links || []).map((l) => {
    const out = { kind: l.kind, pins: l.pins.map(ref).filter(Boolean) };
    if (l.kind === 'shield') { out.shield = ref(l.shield); if (l.end) out.end = l.end; }
    return out;
  });
  const source = c.template?.ref;
  return checkTemplate({ wireable: 'template', format: TEMPLATE_FORMAT, ...(source ? { source } : {}), ...meta, label: meta.label || c.label || meta.name, hideUnused, connectors, groups, pins, links });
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
  try { t = await getTemplate(entry); } catch (err) { prjAlert(`Could not load the template: ${err.message}`); return; }
  if (!t) return;
  closeEditor();
  const box = templateBox(t);
  enterPlace('B', { ...t, from: entry.source, box, boxPins: box.pins, boxConns: box.conns, boxGroups: box.groups, boxHideUnused: box.hideUnused, boxHiddenPins: startHidden(box), boxLinks: box.links });
}
// The pins a template's box starts with hidden, for its ghost while placing (REV-151).
function startHidden(box) {
  const tmp = JSON.parse(JSON.stringify({ pins: box.pins, conns: box.conns, groups: box.groups, hideUnused: box.hideUnused, hiddenPins: box.hiddenPins }));
  hidingToList(tmp, new Set());
  return tmp.hiddenPins || [];
}

function initTemplates() {
  loadMine();
  loadRepoTemplates();
}

// ---------- linked LRUs: reference data and job overrides (12.1, 12.5, LRU-27) ----------
// A templated LRU is linked to its template. It keeps two kinds of data apart:
//  - c.ref, the reference: the template's version as placed (or as last saved from this box), in
//    the box's own form, with the box's pin ids: { label, hideUnused, pins, conns, groups, links }.
//    It changes only through Edit template, or by taking a newer version's changes.
//  - the box itself (c.pins, c.groups...), which is what's drawn: the reference plus this job's
//    overrides. Only the overridable fields (12.5) may differ from the reference, so every override
//    is known by comparing the two, and Reset copies the reference value back.
// The overrides live in the drawing, never in the template. While a template is being edited in
// place (c.edit), the box shows the bare reference and nothing is locked.
const lruLinked = (c) => !!c?.template;
const lruLocked = (c) => !!c?.template && !c.edit;
const clone = (o) => JSON.parse(JSON.stringify(o));
// A box's reference data, taken from what it is now (a configured function is job data: left out).
function refFromBox(c, label) {
  const pins = clone(c.pins || []);
  for (const p of pins) delete p.cfg;
  return { label: String(label ?? ''), hideUnused: !!c.hideUnused, pins, conns: clone(c.conns || []), groups: clone(c.groups || []), links: clone(c.links || []) };
}
const refPin = (c, id) => c.ref?.pins.find((q) => q.id === id) || null;
const refGroup = (c, id) => c.ref?.groups.find((g) => g.id === id) || null;
const refConn = (c, id) => c.ref?.conns.find((g) => g.id === id) || null;
function refSub(c, sid) {
  for (const g of c.ref?.groups || []) { const s = (g.subs || []).find((x) => x.id === sid); if (s) return s; }
  return null;
}
// A pin whose state was overridden (marked unused with its − button) has left its reference group.
const stateOverridden = (c, p, r = refPin(c, p.id)) => !!r && ((p.state || '') !== (r.state || '') || (p.group || '') !== (r.group || '') || (p.sub || '') !== (r.sub || ''));
// One pin's overrides: field -> its reference value (layout is counted for the whole box).
function pinOverrides(c, p) {
  const r = c.edit ? null : refPin(c, p.id), o = {};
  if (!r) return o;
  if ((p.func || '') !== (r.func || '')) o.func = r.func || '';
  if ((p.notes || '') !== (r.notes || '')) o.notes = r.notes || '';
  if (stateOverridden(c, p, r)) o.state = r.state || '';
  if (p.cfg) o.cfg = '';
  return o;
}
// The longest run of a sequence that's already in increasing order, as a set of its indices.
function keptInOrder(seq) {
  const tails = [], prev = new Array(seq.length);
  seq.forEach((v, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (seq[tails[m]] < v) lo = m + 1; else hi = m; }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}
// The pins moved from the reference order (LRU-72): those on the other side, and the fewest whose
// moving explains the order on each side. Pins marked unused count under their state instead.
function movedPins(c, ids = null) {
  const moved = new Set();
  if (!c.ref || c.edit) return moved;
  for (const side of ['L', 'R']) {
    const order = new Map(c.ref.pins.filter((r) => r.side === side).sort((a, b) => a.row - b.row).map((r, i) => [r.id, i]));
    const cur = sidePins(c, side).filter((p) => refPin(c, p.id) && !stateOverridden(c, p));
    for (const p of cur) if (!order.has(p.id)) moved.add(p.id);
    const seq = cur.filter((p) => order.has(p.id));
    const keep = keptInOrder(seq.map((p) => order.get(p.id)));
    seq.forEach((p, i) => { if (!keep.has(i)) moved.add(p.id); });
  }
  if (ids) for (const id of [...moved]) if (!ids.includes(id)) moved.delete(id);
  return moved;
}
// Every override on the box, for Compare with template: [{ where, what, ref, cur, reset }], where
// `reset` is what resetOverride takes.
// LRU-85: how a linked LRU differs from its template, as a review list for the checks panel.
function templateDiffs(c) {
  return lruOverrides(c).map((o) => `${o.where}: ${o.what} (template: ${o.ref})`);
}
function lruOverrides(c) {
  if (!c.ref || c.edit) return [];
  const out = [];
  const shown = (v) => (v === '' || v == null ? '(none)' : String(v));
  if ((c.label || '') !== (c.ref.label || '')) out.push({ where: 'LRU', what: 'Label', ref: shown(c.ref.label), cur: shown(c.label), reset: { k: 'label' } });
  if (c.labelPos && c.labelPos !== 'N') out.push({ where: 'LRU', what: 'Label position', ref: 'above', cur: { E: 'right', S: 'below', W: 'left' }[c.labelPos] || c.labelPos, reset: { k: 'labelPos' } });
  // (hidden pins are the drawing's own display choice, not a difference from the template: REV-151)
  const NAMES = { func: 'Function', notes: 'Notes', state: 'State', cfg: 'Configured as' };
  for (const p of ['L', 'R'].flatMap((s) => sidePins(c, s))) {
    const o = pinOverrides(c, p);
    const where = `Pin ${[boxConn(c, p.conn)?.name, p.label].filter(Boolean).join('-') || p.func || '?'}`;
    for (const k of Object.keys(o)) {
      const cur = k === 'state' ? optName(PIN_STATES, p.state || 'used') : p[k];
      const ref = k === 'state' ? optName(PIN_STATES, o.state || 'used') : o[k];
      out.push({ where, what: NAMES[k], ref: shown(ref), cur: shown(cur), reset: { k, pin: p.id } });
    }
  }
  const n = movedPins(c).size;
  if (n) out.push({ where: 'Layout', what: `${n} pin${n === 1 ? '' : 's'} moved from the template's order`, ref: '', cur: '', reset: { k: 'layout' } });
  return out;
}
// Put a reference group (and sub-group) back on the box if it went when its last pin left it.
function restoreRefGroup(c, gid, sid) {
  const rg = gid && refGroup(c, gid);
  if (!rg) return;
  let g = boxGroup(c, gid);
  const order = (list, ref) => list.sort((a, b) => { const i = ref.findIndex((x) => x.id === a.id), j = ref.findIndex((x) => x.id === b.id); return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j); });
  if (!g) { g = clone(rg); delete g.subs; c.groups = order([...(c.groups || []), g], c.ref.groups); }
  const rs = sid && (rg.subs || []).find((s) => s.id === sid);
  if (rs && !(g.subs || []).some((s) => s.id === sid)) g.subs = order([...(g.subs || []), clone(rs)], rg.subs);
}
// Put pins (or, with no ids, the whole box) back in the reference order (LRU-73). A picked set goes
// back beside its reference neighbours, wherever they are now. Returns true if anything moved.
function resetLayout(c, ids = null) {
  if (!c.ref) return false;
  const before = pinOrder(c);
  const refBy = new Map(c.ref.pins.map((r) => [r.id, r]));
  if (!ids) {
    for (const p of c.pins) { const r = refBy.get(p.id); if (r) { p.side = r.side; p.row = r.row; } else p.row += 1e4; }
    for (const side of ['L', 'R']) sidePins(c, side).forEach((p, i) => { p.row = i; });
    packBox(c);
    // the whole box back as the template has it: no blank rows (REV-320)
    const had = !!(c.slots || c.gaps);
    if (!c.mate) { delete c.slots; delete c.gaps; }
    return pinOrder(c) !== before || had;
  }
  const set = new Set(withSubs(c, ids).filter((id) => refBy.has(id)));
  const lists = { L: sidePins(c, 'L').filter((p) => !set.has(p.id)), R: sidePins(c, 'R').filter((p) => !set.has(p.id)) };
  const refOrder = { L: [], R: [] };
  for (const r of [...c.ref.pins].sort((a, b) => a.row - b.row)) refOrder[r.side]?.push(r.id);
  const moving = c.pins.filter((p) => set.has(p.id)).sort((a, b) => refBy.get(a.id).row - refBy.get(b.id).row);
  for (const p of moving) {
    const r = refBy.get(p.id), list = lists[r.side], order = refOrder[r.side], i = order.indexOf(p.id);
    let at = -1;
    for (let k = i - 1; k >= 0 && at < 0; k--) { const j = list.findIndex((q) => q.id === order[k]); if (j >= 0) at = j + 1; }
    for (let k = i + 1; k < order.length && at < 0; k++) { const j = list.findIndex((q) => q.id === order[k]); if (j >= 0) at = j; }
    list.splice(Math.max(0, at), 0, p);
    p.side = r.side;
  }
  for (const side of ['L', 'R']) lists[side].forEach((p, i) => { p.row = i; });
  packBox(c);
  return pinOrder(c) !== before;
}
// Undo one override (an entry's `reset` from lruOverrides).
function resetOverride(c, r) {
  if (!c.ref) return;
  if (r.k === 'label') c.label = c.ref.label;
  else if (r.k === 'labelPos') delete c.labelPos;
  else if (r.k === 'hideUnused') c.hideUnused = !!c.ref.hideUnused;
  else if (r.k === 'layout') resetLayout(c, r.pins || null);
  else if (r.k === 'hide') {
    const [o, ref] = r.conn ? [boxConn(c, r.conn), refConn(c, r.conn)] : r.group ? [boxGroup(c, r.group), refGroup(c, r.group)] : [boxSub(c, r.sub)?.sub, refSub(c, r.sub)];
    if (o && ref) o.hidden = !!ref.hidden;
  } else if (r.pin) {
    const p = c.pins.find((q) => q.id === r.pin), ref = refPin(c, r.pin);
    if (!p || !ref) return;
    if (r.k === 'func') p.func = ref.func || '';
    else if (r.k === 'notes') { if (ref.notes) p.notes = ref.notes; else delete p.notes; }
    else if (r.k === 'cfg') delete p.cfg;
    else if (r.k === 'state') {
      if (ref.state) p.state = ref.state; else delete p.state;
      restoreRefGroup(c, ref.group, ref.sub);
      if (ref.group) p.group = ref.group; else delete p.group;
      if (ref.sub) p.sub = ref.sub; else delete p.sub;
      packBox(c);
      resetLayout(c, [p.id]);
    }
  }
}

// ---------- Edit template, in place (TPL-3, TPL-4, Q18) ----------
// "1.0" -> "1.1", "2" -> "3", "A" -> "A.1".
function bumpVersion(v) {
  const m = String(v || '').match(/^(.*?)(\d+)(\D*)$/);
  return m ? `${m[1]}${Number(m[2]) + 1}${m[3]}` : `${v || '1.0'}.1`;
}
// -1, 0 or 1: versions compared number by number ("1.10" is after "1.9").
function cmpVersion(a, b) {
  const pa = String(a || '').split(/\D+/).filter(Boolean).map(Number), pb = String(b || '').split(/\D+/).filter(Boolean).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return Math.sign(d); }
  return Math.sign(String(a || '').localeCompare(String(b || '')));
}
const loadedTemplate = (id) => findMine(id) || [...tplState.cache.values()].find((t) => t?.id === id) || null;
// The template-level fields of a linked box, for the form (keywords as one comma list).
function templateMeta(c) {
  const tp = c.template || {}, t = loadedTemplate(tp.id);
  return {
    name: tp.name || '', maker: tp.maker || '', model: tp.model ?? t?.model ?? '', partNumber: tp.partNumber ?? t?.partNumber ?? '',
    keywords: (tp.keywords ?? t?.keywords ?? []).join(', '), version: tp.version || '1.0', notes: templateNotes(c),
    source: { title: '', document: '', revision: '', ref: '', url: '', ...(tp.ref || t?.source || {}) },
  };
}
// A blank form, for saving a box built from scratch.
const blankMeta = (c) => ({ name: c.label || '', maker: c.maker || '', model: c.model || '', partNumber: c.unitPn || '', keywords: '', version: '1.0', notes: '', source: { title: '', document: '', revision: '', ref: '', url: '' } });
// The form's fields as a template's.
function metaFields(m) {
  const source = {};
  for (const k of SOURCE_KEYS) if (str(m.source?.[k])) source[k] = str(m.source[k]);
  return {
    name: str(m.name), maker: str(m.maker), model: str(m.model), partNumber: str(m.partNumber),
    keywords: String(m.keywords || '').split(',').map((k) => k.trim()).filter(Boolean),
    version: str(m.version) || '1.0', notes: String(m.notes || ''), ...(Object.keys(source).length ? { source } : {}),
  };
}
// The parts of a box that Edit template can change, and Cancel puts back.
const BOX_REF_KEYS = ['pins', 'conns', 'groups', 'links', 'hideUnused', 'hiddenPins', 'template', 'ref'];
function startEditTemplate(c) {
  if (!lruLinked(c) || c.edit) return;
  change(() => {
    const before = {};
    for (const k of BOX_REF_KEYS) if (c[k] !== undefined) before[k] = clone(c[k]);
    c.edit = { before, meta: { ...templateMeta(c), version: bumpVersion(c.template.version) } };
    // the bare reference, in place of this job's overrides
    const r = clone(c.ref);
    c.pins = r.pins; c.conns = r.conns; c.groups = r.groups; c.hideUnused = r.hideUnused;
    delete c.hiddenPins; // (touch turns the template's starting hiding into the list)
    if (r.links.length) c.links = r.links; else delete c.links;
    packBox(c);
    if (state.pick?.comp === c.id) state.pick = null;
  });
}
function cancelEditTemplate(c) {
  if (!c?.edit) return;
  change(() => {
    const b = c.edit.before;
    for (const k of BOX_REF_KEYS) { if (b[k] !== undefined) c[k] = clone(b[k]); else delete c[k]; }
    delete c.edit;
    packBox(c);
    if (state.pick?.comp === c.id) state.pick = null;
  });
}
// Put this job's overrides (from `job`, the box before editing, over `oldRef`) back on the box after
// its template was saved. A pin's text, state and configured function, hidden flags and hide unused
// come back for every pin and part that's still there; the layout comes back only if the template's
// own layout didn't change. Returns false if the layout overrides had to go.
function reapplyJob(c, job, oldRef) {
  const jp = new Map((job.pins || []).map((p) => [p.id, p])), op = new Map((oldRef.pins || []).map((p) => [p.id, p]));
  for (const p of c.pins) {
    const j = jp.get(p.id), o = op.get(p.id);
    if (!j || !o) continue;
    for (const k of ['func', 'notes']) if ((j[k] || '') !== (o[k] || '')) { if (j[k]) p[k] = j[k]; else if (k === 'func') p.func = ''; else delete p.notes; }
    if (j.cfg) p.cfg = j.cfg;
    const wasUnused = j.state === 'unused' && ((o.state || '') !== 'unused' || j.group !== o.group);
    if (wasUnused) { const g = ensureUnusedGroup(c); p.group = g.id; delete p.sub; p.state = 'unused'; }
  }
  const hid = (list, ref, cur) => {
    for (const x of list || []) {
      const r = (ref || []).find((y) => y.id === x.id), now = (cur || []).find((y) => y.id === x.id);
      if (r && now && !!x.hidden !== !!r.hidden) now.hidden = !!x.hidden;
    }
  };
  hid(job.conns, oldRef.conns, c.conns);
  hid(job.groups, oldRef.groups, c.groups);
  for (const g of job.groups || []) {
    const rg = (oldRef.groups || []).find((y) => y.id === g.id), cg = boxGroup(c, g.id);
    if (rg && cg) hid(g.subs, rg.subs, cg.subs);
  }
  // the job's own hidden pins (REV-151), in place of the template's starting hiding
  delete c.hideUnused;
  for (const g of c.conns || []) delete g.hidden;
  for (const g of c.groups || []) { delete g.hidden; for (const s of g.subs || []) delete s.hidden; }
  setHiddenPins(c, job.hiddenPins || []);
  packBox(c);
  // the template's layout as it was, and as saved: the job's own layout only fits the first
  const lay = (pins) => JSON.stringify([...pins].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => [p.id, p.side, p.row]));
  if (lay(c.ref.pins) !== lay(oldRef.pins)) return false;
  for (const p of c.pins) { const j = jp.get(p.id); if (j) { p.side = j.side; p.row = j.row; } }
  for (const side of ['L', 'R']) sidePins(c, side).forEach((p, i) => { p.row = i; });
  packBox(c);
  return true;
}
// Save template: a new version of the template, with the same id, to My templates; the box is
// relinked to it with this job's overrides put back (TPL-3, TPL-5). Returns a message for the user,
// or throws.
function saveEditTemplate(c) {
  const e = c?.edit;
  if (!e) return '';
  const meta = metaFields(e.meta);
  if (!meta.name) throw new Error('The template needs a name.');
  const was = c.template.version, fromRepo = c.template.source === 'repo';
  let bumped = false;
  if (cmpVersion(meta.version, was) <= 0) { meta.version = bumpVersion(was); bumped = true; }
  // the box is the bare reference while editing (the job's overrides came off on Edit template)
  const t = templateFromBox({ ...c, template: { ref: meta.source } }, { ...meta, id: c.template.id, label: c.ref.label });
  const prev = findMine(t.id) || null;
  const snap = snapshot();
  c.ref = refFromBox(c, c.ref.label);
  const layoutKept = reapplyJob(c, e.before, e.before.ref);
  c.template = templateLink(t, 'mine');
  delete c.edit;
  if (state.pick?.comp === c.id) state.pick = null;
  const savedAt = Date.now();
  putMine(t);
  pushUndo(snap, { undo: () => restoreMineAfterUndo(t, prev, savedAt), redo: () => putMine(t) });
  touch();
  return [
    `Saved ${t.name} v${t.version} to My templates${fromRepo ? ', under the built-in template\'s id (export it to change the repo\'s file)' : ''}. This LRU is linked to it; other LRUs keep their version.`,
    bumped ? `The version was raised from v${was}.` : '',
    layoutKept ? '' : 'The template\'s layout changed, so this LRU\'s own layout changes were dropped.',
  ].filter(Boolean).join(' ');
}
// Undoing a save to My templates: put back what was there (or nothing), unless an LRU has been
// placed from the saved template since, in which case it stays and the user is told.
function restoreMineAfterUndo(t, prev, savedAt) {
  const cur = findMine(t.id);
  if (!cur || cur.version !== t.version) return;
  const usedElsewhere = tplUsedAt(t.id) > savedAt || state.doc.comps.some((c) => c.template?.id === t.id && c.template.version === t.version);
  if (usedElsewhere) { tplSay(`${t.name} v${t.version} stays in My templates: another LRU has used it since it was saved.`); return; }
  if (prev) { putMine(prev); tplSay(`Undone: My templates has ${prev.name} v${prev.version} again.`); }
  else { dropMine(t.id); tplSay(`Undone: ${t.name} is no longer in My templates.`); }
}
// A template id no other template has: from the maker and name, with -2, -3... if taken.
function freshTemplateId(base) {
  const taken = (id) => !!findMine(id) || tplState.repo.some((e) => (e.id || slug(`${e.maker} ${e.name}`)) === id);
  let id = base || 'template', n = 2;
  while (taken(id)) id = `${base || 'template'}-${n++}`;
  return id;
}
// Save as template, from a box built from scratch (TPL-1, TPL-11 to 13): asks first, every time;
// then saves to My templates and links the box, as one undo step that also takes the template back
// out of My templates. Resolves to a message, or '' if the user said no.
async function saveBoxAsTemplate(c, m) {
  const meta = metaFields(m);
  if (!meta.name) throw new Error('The template needs a name.');
  const a = await prjAsk(`Save "${meta.name}" as a template?\n\nThis box becomes a linked LRU. Its connectors, pins and groups will then change only through Edit template; its label, layout, pin functions and notes stay yours to change on this job.\n\nUndo (Ctrl+Z) takes back both the link and the save.`, [
    { key: 'save', label: 'Save and link', cls: 'primary', primary: true }, { key: 'cancel', label: 'Cancel' },
  ]);
  if (a !== 'save' || !getComp(c.id) || c.template) return '';
  const snap = snapshot();
  for (const p of c.pins) delete p.cfg; // a configured function is job data, never the template's
  const t = templateFromBox({ ...c, template: { ref: meta.source } }, { ...meta, id: freshTemplateId(slug(`${meta.maker} ${meta.name}`)) });
  // the box takes the template's group colors, each group its own (REV-162)
  for (const g of c.groups || []) { const tg = t.groups.find((x) => x.name === g.name); if (tg?.color) g.color = tg.color; }
  c.template = templateLink(t, 'mine');
  c.ref = refFromBox(c, t.label);
  const savedAt = Date.now();
  putMine(t);
  pushUndo(snap, { undo: () => restoreMineAfterUndo(t, null, savedAt), redo: () => putMine(t) });
  touch();
  return `Saved ${t.name} v${t.version} to My templates, and linked this LRU to it.`;
}

// ---------- Compare with template (LRU-2, TPL-5) ----------
// Both sides as format 3 templates with every contact listed, so they compare like for like.
function metaOfTemplate(t) {
  return { id: t.id, name: t.name, maker: t.maker, model: t.model, partNumber: t.partNumber, version: t.version, keywords: t.keywords, notes: t.notes, label: t.label, ...(t.source ? { source: t.source } : {}) };
}
function normTemplate(t) {
  return templateFromBox({ ...templateBox(t), template: null }, metaOfTemplate(t));
}
function refTemplate(c) {
  const tp = c.template;
  return templateFromBox({ ...clone(c.ref), template: null }, {
    id: tp.id, name: tp.name, maker: tp.maker, model: tp.model || '', partNumber: tp.partNumber || '', version: tp.version,
    keywords: tp.keywords || [], notes: tp.notes || '', label: c.ref.label, ...(tp.ref ? { source: tp.ref } : {}),
  });
}
// The newest version of the box's template that this browser has, if newer than the box's: My
// templates', or the repo's (loaded on demand).
// The newest version of a linked box's template this browser knows of, when newer than the box's:
// My templates' copy, or the repository's index (REV-174). Sync, for Checks and the inspector; the
// template itself is loaded when Compare with template opens.
function newerTemplateVersion(c) {
  const tp = c?.template;
  if (!tp) return null;
  const vs = [findMine(tp.id)?.version, tplState.repo.find((e) => (e.id || slug(`${e.maker} ${e.name}`)) === tp.id)?.version].filter(Boolean);
  const best = vs.sort((a, b) => cmpVersion(b, a))[0];
  return best && cmpVersion(best, tp.version) > 0 ? best : null;
}
async function newerTemplate(c) {
  const tp = c.template;
  if (!tp) return null;
  const cands = [];
  const mine = findMine(tp.id);
  if (mine) cands.push(mine);
  const entry = tplState.repo.find((e) => (e.id || slug(`${e.maker} ${e.name}`)) === tp.id);
  if (entry) { try { const t = await getTemplate({ ...entry, id: tp.id, source: 'repo' }); if (t) cands.push(t); } catch { /* not served */ } }
  return cands.filter((t) => cmpVersion(t.version, tp.version) > 0).sort((a, b) => cmpVersion(b.version, a.version))[0] || null;
}
const PIN_CMP = [['side', 'Side'], ['func', 'Function'], ['dir', 'Direction'], ['sig', 'Signal type'], ['state', 'State'], ['req', 'Required'], ['volt', 'Voltage'], ['amp', 'Current'], ['gauge', 'Gauge'], ['lead', 'Lead color'], ['notes', 'Notes'], ['opts', 'Possible functions'], ['group', 'Group'], ['sub', 'Sub-group']];
const CONN_CMP = [['type', 'Type'], ['gender', 'Gender'], ['contacts', 'Contacts'], ['contactNames', 'Contact names'], ['rot', 'Mounted'], ['plug', 'Mating plug'], ['crimp', 'Crimp contact'], ['backshell', 'Backshell'], ['notes', 'Notes']];
const pinKeyOf = (p) => `${p.connector || ''}\u0001${p.label}`;
const pinName = (p) => [p.connector, p.label].filter(Boolean).join('-') || p.func || '?';
const valText = (v) => (v == null || v === '' ? '(none)' : Array.isArray(v) ? v.join('; ') : v === true ? 'yes' : v === false ? 'no' : String(v));
const sameVal = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const linkKey = (l) => JSON.stringify([l.kind, l.pins, l.shield || null]);
// Connectors renamed from template `a` to `b` (REV-337): one only in `a` and one only in `b` of the
// same type whose pin numbers mostly match (at least 80% of the larger set). Old name → new name.
function connRenames(a, b) {
  const has = (t, n) => t.connectors.some((x) => x.name === n);
  const labels = (t, n) => new Set(t.pins.filter((p) => (p.connector || '') === n).map((p) => p.label));
  const ren = new Map(), used = new Set();
  for (const o of a.connectors) {
    if (has(b, o.name)) continue;
    const la = labels(a, o.name);
    const g = b.connectors.find((x) => !has(a, x.name) && !used.has(x.name) && (x.type || '') === (o.type || '') && (() => {
      const lb = labels(b, x.name), n = [...la].filter((l) => lb.has(l)).length;
      return n > 0 && n >= 0.8 * Math.max(la.size, lb.size);
    })());
    if (g) { ren.set(o.name, g.name); used.add(g.name); }
  }
  return ren;
}
// What changed from template `a` to template `b`: [{ kind, key, what, from, to }]. A renamed
// connector is one change, listed first, and its pins compare under the new name (REV-337): taken
// as removing and adding every pin, it lost every wire on them.
function diffTemplates(a0, b) {
  const out = [];
  const ren = connRenames(a0, b), rn = (n) => (n != null && ren.has(n) ? ren.get(n) : n);
  // a group named for a renamed connector ("Unused (P2 (39122))") compares under the new name too
  const rg = (s) => { if (!s) return s; for (const [o, n] of ren) if (s.endsWith(` (${o})`)) return `${s.slice(0, -o.length - 3)} (${n})`; return s; };
  for (const [o, n] of ren) out.push({ kind: 'conn-rename', key: JSON.stringify([o, n]), what: `Connector ${o} renamed`, from: o, to: n });
  const a = !ren.size ? a0 : {
    ...a0,
    connectors: a0.connectors.map((x) => ({ ...x, name: rn(x.name) })),
    groups: a0.groups.map((g) => ({ ...g, name: rg(g.name), ...(g.subs ? { subs: g.subs.map((s) => ({ ...s, name: rg(s.name) })) } : {}) })),
    pins: a0.pins.map((p) => ({ ...p, connector: rn(p.connector), group: rg(p.group), ...(p.sub ? { sub: rg(p.sub) } : {}) })),
    links: (a0.links || []).map((l) => ({ ...l, pins: l.pins.map((r) => (Array.isArray(r) ? [rn(r[0]), r[1]] : r)), ...(Array.isArray(l.shield) ? { shield: [rn(l.shield[0]), l.shield[1]] } : {}) })),
  };
  const fieldsText = (o, n, list) => list.map(([k, name]) => `${name}: ${valText(o[k])}`).join(', ');
  for (const [k, n] of [['name', 'name'], ['maker', 'maker'], ['model', 'model'], ['partNumber', 'part number'], ['label', 'starting label'], ['notes', 'notes'], ['keywords', 'keywords']]) {
    if (!sameVal(a[k], b[k])) out.push({ kind: 'field', key: k, what: `Template ${n}`, from: valText(a[k]), to: valText(b[k]) });
  }
  if (!sameVal(a.source, b.source)) {
    const s = (x) => (x ? [x.title, x.document, x.revision, x.ref, x.url].filter(Boolean).join(', ') : '');
    out.push({ kind: 'field', key: 'source', what: 'Source', from: valText(s(a.source)), to: valText(s(b.source)) });
  }
  if (!!a.hideUnused !== !!b.hideUnused) out.push({ kind: 'field', key: 'hideUnused', what: 'Hide unused pins (starting value)', from: valText(!!a.hideUnused), to: valText(!!b.hideUnused) });
  for (const g of b.connectors) {
    const o = a.connectors.find((x) => x.name === g.name);
    if (!o) continue; // a new connector comes with its pins
    const fs = CONN_CMP.filter(([k]) => !sameVal(o[k], g[k]));
    if (fs.length) out.push({ kind: 'conn', key: g.name, what: `Connector ${g.name}`, from: fieldsText(o, 0, fs), to: fieldsText(g, 0, fs) });
  }
  for (const g of b.groups) {
    const o = a.groups.find((x) => x.name === g.name);
    if (!o) continue; // a new group comes with its pins
    const fs = [['color', 'Color'], ['hidden', 'Starts hidden']].filter(([k]) => !sameVal(o[k] || '', g[k] || ''));
    if (fs.length) out.push({ kind: 'group', key: g.name, what: `Group ${g.name}`, from: fieldsText(o, 0, fs), to: fieldsText(g, 0, fs) });
  }
  const ap = new Map(a.pins.map((p) => [pinKeyOf(p), p])), bp = new Map(b.pins.map((p) => [pinKeyOf(p), p]));
  for (const [k, p] of bp) {
    const o = ap.get(k);
    if (!o) { out.push({ kind: 'pin', key: k, what: `Pin ${pinName(p)} added`, from: '', to: [p.func, p.group].filter(Boolean).join(' · ') || '(no function)' }); continue; }
    const fs = PIN_CMP.filter(([f]) => !sameVal(o[f], p[f]));
    if (fs.length) out.push({ kind: 'pin', key: k, what: `Pin ${pinName(p)}`, from: fieldsText(o, 0, fs), to: fieldsText(p, 0, fs) });
  }
  for (const [k, o] of ap) if (!bp.has(k)) out.push({ kind: 'pin-remove', key: k, what: `Pin ${pinName(o)} removed`, from: o.func || '(no function)', to: '' });
  const al = new Set((a.links || []).map(linkKey)), bl = new Set((b.links || []).map(linkKey));
  const lname = (l) => `${LINK_KINDS[l.kind]?.name || l.kind}: ${[...l.pins, ...(l.shield ? [l.shield] : [])].map((r) => (Array.isArray(r) ? r.join('-') : r)).join(', ')}`;
  for (const l of b.links || []) if (!al.has(linkKey(l))) out.push({ kind: 'link-add', key: linkKey(l), what: 'Link added', from: '', to: lname(l) });
  for (const l of a.links || []) if (!bl.has(linkKey(l))) out.push({ kind: 'link-remove', key: linkKey(l), what: 'Link removed', from: lname(l), to: '' });
  return out;
}
// The box's pin for a template pin key (connector name and number), and its reference copy.
function boxPinByKey(c, key) {
  const [cn, lb] = key.split('\u0001');
  const p = c.pins.find((q) => (cn ? boxConn(c, q.conn)?.name === cn : !q.conn) && (q.label || '') === lb);
  return p ? { p, r: refPin(c, p.id) } : null;
}
// A group, sub-group or connector (by name, from template `b`) on both the box and its reference,
// made if missing. Returns its id.
function groupByName(c, b, name) {
  if (!name) return null;
  let g = c.ref.groups.find((x) => x.name === name);
  if (!g) {
    const src = b.groups.find((x) => x.name === name) || { name };
    g = { id: `g${uid()}`, name, hidden: !!src.hidden, ...(src.color ? { color: src.color } : {}) };
    c.ref.groups.push(clone(g));
  }
  if (!boxGroup(c, g.id)) { const bg = clone(g); delete bg.subs; c.groups = [...(c.groups || []), bg]; }
  return g.id;
}
function subByName(c, gid, name) {
  if (!gid || !name) return null;
  const rg = refGroup(c, gid), bg = boxGroup(c, gid);
  let s = (rg.subs || []).find((x) => x.name === name);
  if (!s) { s = { id: `s${uid()}`, name, hidden: false }; rg.subs = [...(rg.subs || []), s]; }
  if (!(bg.subs || []).some((x) => x.id === s.id)) bg.subs = [...(bg.subs || []), clone(s)];
  return s.id;
}
function connByName(c, b, name) {
  if (!name) return null;
  let g = c.ref.conns.find((x) => x.name === name);
  if (!g) {
    g = copyConnFields(b.connectors.find((x) => x.name === name) || {}, { id: `k${uid()}`, name });
    delete g.hidden;
    c.ref.conns.push(clone(g));
  }
  if (!boxConn(c, g.id)) c.conns = [...(c.conns || []), clone(g)];
  return g.id;
}
// Take one change (from diffTemplates(refTemplate(c), normTemplate(b))) onto the box: into its
// reference, and into what's drawn wherever the job hasn't overridden that field. When nothing is
// left to take, the box is linked to `b`'s version.
// A template as the comparison reads it (normTemplate: the Unused group and its pins, a group's part
// on a second connector), made once per template object (REV-339).
const normCache = new WeakMap();
const normOnce = (b) => { let n = normCache.get(b); if (!n) { n = normTemplate(b); normCache.set(b, n); } return n; };
// A group's part on a second connector (id "group~connector") is named "Name (Connector)": after a
// connector is renamed the name is worked out again, on the box and its reference (REV-339). A
// rename taken earlier, before this, left "Unused (P2 (39122))" behind.
function syncSplitGroupNames(box) {
  for (const g of box.groups || []) {
    const i = g.id.lastIndexOf('~');
    if (i < 0) continue;
    const base = (box.groups || []).find((x) => x.id === g.id.slice(0, i)), k = g.id.slice(i + 1);
    if (!base) continue;
    const name = `${base.name || 'Group'} (${(box.conns || []).find((x) => x.id === k)?.name || 'no connector'})`;
    if (g.name !== name) g.name = name;
  }
}
function takeTemplateChange(c, b, ch) {
  const tp = c.template;
  syncSplitGroupNames(c); syncSplitGroupNames(c.ref);
  if (ch.kind === 'conn-rename') {
    const [o, n] = JSON.parse(ch.key);
    for (const g of [...c.ref.conns, ...(c.conns || [])]) if (g.name === o) g.name = n;
    // a group named for its connector ("Unused (P2 (39122))", a group's part on a second
    // connector) takes the new name too, or its pins never match the newer template's (REV-338)
    const sfx = ` (${o})`;
    for (const g of [...c.ref.groups, ...(c.groups || [])]) {
      if (g.name.endsWith(sfx)) g.name = `${g.name.slice(0, -sfx.length)} (${n})`;
      for (const s of g.subs || []) if (s.name.endsWith(sfx)) s.name = `${s.name.slice(0, -sfx.length)} (${n})`;
    }
  } else if (ch.kind === 'field') {
    if (ch.key === 'source') { if (b.source) tp.ref = clone(b.source); else delete tp.ref; }
    else if (ch.key === 'label') { if ((c.label || '') === (c.ref.label || '')) c.label = b.label; c.ref.label = b.label; }
    else if (ch.key === 'hideUnused') { if (!!c.hideUnused === !!c.ref.hideUnused) c.hideUnused = !!b.hideUnused; c.ref.hideUnused = !!b.hideUnused; }
    else if (ch.key === 'keywords') tp.keywords = [...(b.keywords || [])];
    else tp[ch.key] = b[ch.key] || '';
  } else if (ch.kind === 'conn') {
    const src = b.connectors.find((x) => x.name === ch.key);
    for (const g of [c.ref.conns.find((x) => x.name === ch.key), (c.conns || []).find((x) => x.name === ch.key)]) {
      if (!g || !src) continue;
      for (const [k] of CONN_CMP) delete g[k];
      const hidden = g.hidden;
      copyConnFields({ ...src, hidden }, g);
    }
  } else if (ch.kind === 'group') {
    // the change was worked out on the normalized template (which makes the Unused group, and
    // names a group's part on a second connector "Name (Connector)"): look it up the same way (REV-337)
    const src = normOnce(b).groups.find((x) => x.name === ch.key) || b.groups.find((x) => x.name === ch.key);
    let r = c.ref.groups.find((x) => x.name === ch.key), onConn = null;
    if (!r) {
      const m = /^(.*) \((.+)\)$/.exec(ch.key), k = m && c.ref.conns.find((x) => x.name === m[2]);
      if (k) { r = c.ref.groups.find((x) => x.name === m[1]); onConn = k.id; }
    }
    const g = r && boxGroup(c, r.id);
    if (src && r) {
      if (g) { if (!!g.hidden === !!r.hidden) g.hidden = !!src.hidden; if (src.color) g.color = src.color; else delete g.color; }
      r.hidden = !!src.hidden;
      if (src.color) r.color = src.color; else delete r.color;
      // the reference's starting hiding is its hidden-pin list (templateFromBox reads that, not the
      // flag): its pins go on or off it, so the change clears (REV-337)
      const ids = c.ref.pins.filter((p) => p.group === r.id && (onConn == null || p.conn === onConn)).map((p) => p.id);
      const hs = new Set(c.ref.hiddenPins || []);
      for (const id of ids) { if (src.hidden) hs.add(id); else hs.delete(id); }
      if (hs.size) c.ref.hiddenPins = [...hs]; else delete c.ref.hiddenPins;
    }
  } else if (ch.kind === 'pin') {
    // the normalized template, as the change was worked out on: it has the unused pins and the
    // Unused group, which the file itself leaves out (REV-339)
    b = normOnce(b);
    const src = b.pins.find((p) => pinKeyOf(p) === ch.key);
    if (!src) return;
    let hit = boxPinByKey(c, ch.key);
    if (!hit) {
      // a new pin: at the end of its connector on its side (or of the side)
      const conn = connByName(c, b, src.connector);
      const p = { id: `p${uid()}`, side: src.side, row: 1e4, label: src.label, func: '' };
      if (conn) p.conn = conn;
      const last = conn ? sidePins(c, src.side).filter((q) => q.conn === conn).at(-1) : null;
      if (last) p.row = last.row + 0.5;
      c.pins.push(p);
      const rp = clone(p);
      const rlast = conn ? c.ref.pins.filter((q) => q.side === src.side && q.conn === conn).sort((x, y) => x.row - y.row).at(-1) : null;
      rp.row = rlast ? rlast.row + 0.5 : 1e4;
      c.ref.pins.push(rp);
      hit = { p, r: rp };
    }
    const { p, r } = hit;
    const ov = pinOverrides(c, p);
    for (const [f] of PIN_CMP) {
      if (f === 'group' || f === 'sub' || f === 'side') continue;
      const v = src[f];
      for (const o of [r, ...(ov[f] !== undefined ? [] : [p])]) { if (v === undefined || v === '') { if (f === 'func') o.func = ''; else delete o[f]; } else o[f] = clone(v); }
    }
    if (r.side !== src.side) { if (p.side === r.side) { p.side = src.side; p.row = 1e4; } r.side = src.side; r.row = 1e4; }
    const gid = groupByName(c, b, src.group), sid = subByName(c, gid, src.sub);
    for (const o of [r, ...(ov.state !== undefined ? [] : [p])]) { if (gid) o.group = gid; else delete o.group; if (sid) o.sub = sid; else delete o.sub; }
  } else if (ch.kind === 'pin-remove') {
    const hit = boxPinByKey(c, ch.key);
    if (hit) { removeBoxPin(c, hit.p.id); c.ref.pins = c.ref.pins.filter((q) => q.id !== hit.p.id); }
  } else if (ch.kind === 'link-add' || ch.kind === 'link-remove') {
    const [kind, refs, shield] = JSON.parse(ch.key);
    const idOf = (x) => boxPinByKey(c, Array.isArray(x) ? `${x[0]}\u0001${x[1]}` : `\u0001${x}`)?.p.id;
    const ids = refs.map(idOf), sh = shield ? idOf(shield) : null;
    const match = (x) => x.kind === kind && sameVal(x.pins, ids) && (x.shield || null) === (sh || null);
    if (ch.kind === 'link-remove') {
      c.links = (c.links || []).filter((x) => !match(x));
      c.ref.links = c.ref.links.filter((x) => !match(x));
    } else if (ids.every(Boolean) && (!shield || sh)) {
      const nl = { id: `l${uid()}`, kind, pins: ids, ...(shield ? { shield: sh, end: '' } : {}) };
      c.links = [...(c.links || []), nl];
      c.ref.links.push(clone(nl));
    }
  }
  // tidy both, as boxes
  for (const side of ['L', 'R']) {
    sidePins(c, side).forEach((p, i) => { p.row = i; });
    c.ref.pins.filter((p) => p.side === side).sort((x, y) => x.row - y.row).forEach((p, i) => { p.row = i; });
  }
  packBox(c);
  const ref = { pins: c.ref.pins, conns: c.ref.conns, groups: c.ref.groups, links: c.ref.links };
  packBox(ref);
  Object.assign(c.ref, { pins: ref.pins, conns: ref.conns, groups: ref.groups, links: ref.links || [] });
  if (!diffTemplates(refTemplate(c), normTemplate(b)).length) { tp.version = b.version; if (findMine(b.id) === b) tp.source = 'mine'; }
}
