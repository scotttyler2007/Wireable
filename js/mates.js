// Plug and receptacle connectors (REV-226, plans/missing-features.md feature 6).
//
// A connector pair is a box (an LRU's kind, seq J) with no groups and no functions: the receptacle
// on its left side, the plug on its right, each one connector holding that half's pins. Either half
// can be left out (comp.mate.show): the drawing then ends at that connector, and the other half
// doesn't exist on the canvas, so nothing can connect to it.
//
// The two halves' pins are separate pins (a wire lands on one or the other, and each is a row in the
// tables), but they stay paired, row for row: receptacle pin r<k> mates with plug pin p<k>. After
// every edit matesSync puts the halves back in step: the same order, labels, hidden pins and gaps on
// both sides. Whichever half was changed leads, against the last synced state kept in comp.mate.
//
// The type comes from a list of common pairs (MATE_TYPES); it sets the pin count, the contact
// numbers and each half's connector type (a D-sub type also gives the face layout). With no type
// the pair is generic, and its pin count and the halves' data are set by hand.

const MATE_HALVES = {
  rcpt: { pre: 'r', conn: 'kJ', side: 'L', gender: 'sockets', word: 'Jack', letter: 'J' }, // the receptacle, called a jack in the app (REV-235)
  plug: { pre: 'p', conn: 'kP', side: 'R', gender: 'pins', word: 'Plug', letter: 'P' },
};
const MATE_SHOWS = [['both', 'Both'], ['rcpt', 'Jack'], ['plug', 'Plug']];
const MATE_DEFAULT_N = 4, MATE_MAX_N = 128;

// Common plug and receptacle pairs. `conn` is the connector type the halves take (CONN_TYPES: a
// D-sub's gives the face layout); `labels` numbers the contacts when they aren't 1..n.
const MATE_TYPES = [];
{
  const add = (key, name, contacts, extra = {}) => MATE_TYPES.push({ key, name, contacts, family: extra.family || '', conn: extra.conn || 'other', labels: extra.labels || null });
  for (const t of CONN_TYPES) if (t.contacts) add(t.key, t.name, t.contacts, { family: 'D-sub', conn: t.key });
  for (const n of [2, 3, 4, 6, 8, 12]) add(`DT-${n}`, `Deutsch DT, ${n} way`, n, { family: 'Deutsch' });
  for (const n of [2, 3, 4, 6, 8, 12]) add(`DTM-${n}`, `Deutsch DTM, ${n} way`, n, { family: 'Deutsch' });
  for (const n of [2, 4]) add(`DTP-${n}`, `Deutsch DTP, ${n} way`, n, { family: 'Deutsch' });
  for (const n of [1, 2, 3, 4, 5, 6]) add(`WP-${n}`, `Weather Pack, ${n} way`, n, { family: 'Delphi' });
  for (const n of [1, 2, 3, 4, 6, 8, 10, 12]) add(`MP150-${n}`, `Metri-Pack 150, ${n} way`, n, { family: 'Delphi' });
  for (const n of [2, 3, 4, 6, 9, 12, 15]) add(`MNL-${n}`, `TE Mate-N-Lok, ${n} way`, n, { family: 'TE' });
  for (const n of [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]) add(`MFJ-${n}`, `Molex Mini-Fit Jr., ${n} way`, n, { family: 'Molex' });
  for (const n of [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]) add(`MF3-${n}`, `Molex Micro-Fit 3.0, ${n} way`, n, { family: 'Molex' });
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12]) add(`JST-XH-${n}`, `JST XH, ${n} way`, n, { family: 'JST' });
  // circular: the common MS3106 / MS3102 (MIL-DTL-5015) inserts, contacts lettered
  const letters = (n) => 'ABCDEFGHJKLMNPRSTUVWXYZ'.slice(0, n).split('');
  for (const [ins, n] of [['10SL-3', 3], ['10SL-4', 2], ['14S-2', 4], ['14S-5', 5], ['14S-6', 6], ['16S-1', 7], ['16S-8', 5], ['18-1', 10], ['20-27', 14], ['24-28', 24]]) {
    add(`MS-${ins}`, `MS3106 / MS3102, ${ins} (${n} contacts)`, n, { family: 'MIL circular', labels: letters(n) });
  }
  add('BNC', 'BNC (centre and shield)', 2, { family: 'RF', labels: ['C', 'S'] });
}
const mateType = (key) => MATE_TYPES.find((t) => t.key === key) || null;
// The name shown under the label, small and subdued (as a template's version is): the type's key.
const mateTag = (c) => (c?.mate?.type ? (mateType(c.mate.type)?.key || c.mate.type) : '');

const isMate = (c) => !!c?.mate && Array.isArray(c.pins);
const mateHalfOf = (id) => (String(id)[0] === 'r' ? 'rcpt' : String(id)[0] === 'p' ? 'plug' : null);
const mateKeyOf = (id) => String(id).slice(1);
// A pin's row on a pair: its own id and the other half's matching pin, the two always taken as one
// (REV-235). Any other part's pin is just itself.
const mateRow = (c, id) => (c?.mate ? c.pins.filter((p) => mateKeyOf(p.id) === mateKeyOf(id)).map((p) => p.id) : [id]);
// Every pin in the rows from one pin's to another's, in the pair's order.
function mateRun(c, a, b) {
  const o = c.mate.order, i = o.indexOf(mateKeyOf(a)), j = o.indexOf(mateKeyOf(b));
  if (i < 0 || j < 0) return mateRow(c, b);
  const keys = new Set(o.slice(Math.min(i, j), Math.max(i, j) + 1));
  return c.pins.filter((p) => keys.has(mateKeyOf(p.id))).map((p) => p.id);
}
const mateShown = (c) => (c.mate.show === 'rcpt' ? ['rcpt'] : c.mate.show === 'plug' ? ['plug'] : ['rcpt', 'plug']);
// The mating pin's id (it may not exist when only one half is shown).
const matePairId = (c, id) => (c?.mate && /^[rp]\d+$/.test(id) ? `${id[0] === 'r' ? 'p' : 'r'}${id.slice(1)}` : null);
const mateLabelFor = (c, i) => mateType(c.mate.type)?.labels?.[i] ?? String(i + 1);

function mateWired(c, doc = state.doc) {
  const used = new Set();
  for (const w of doc.wires) for (const r of [w.a, w.b]) if (r?.c === c.id) used.add(r.p);
  return used;
}

// A new pair: n pins each side, J<k> and P<k> named after the pairs already in the drawing.
function mateInit(c, n = MATE_DEFAULT_N, doc = state.doc) {
  const k = doc.comps.filter((x) => x !== c && isMate(x)).length + 1;
  c.mate = { show: 'both', type: null, order: [], lab: {}, hid: [], gap: 0, next: 1 };
  c.conns = [{ id: 'kJ', name: `J${k}`, gender: 'sockets' }, { id: 'kP', name: `P${k}`, gender: 'pins' }];
  c.groups = [];
  c.pins = [];
  mateResize(c, n);
  mateSync(c, doc);
}
// Set the pin count: keys added at the end, or the last ones taken away. Returns false (and changes
// nothing) when a pin that would go has a wire.
function mateResize(c, n, doc = state.doc) {
  const m = c.mate;
  n = Math.max(1, Math.min(MATE_MAX_N, Math.round(n)));
  const order = m.order.length ? [...m.order] : [];
  if (n < order.length) {
    const gone = new Set(order.slice(n)), wired = mateWired(c, doc);
    if (c.pins.some((p) => gone.has(mateKeyOf(p.id)) && wired.has(p.id))) return false;
    c.pins = c.pins.filter((p) => !gone.has(mateKeyOf(p.id)));
    m.order = order.slice(0, n);
  } else {
    while (order.length < n) {
      const key = String(m.next++), i = order.length;
      order.push(key);
      for (const h of mateShown(c)) c.pins.push({ id: `${MATE_HALVES[h].pre}${key}`, side: MATE_HALVES[h].side, row: i, conn: MATE_HALVES[h].conn, label: mateLabelFor(c, i) });
      m.lab[key] = mateLabelFor(c, i);
    }
    m.order = order;
  }
  return true;
}
// Choose a type (or none, generic): the count and contact numbers follow, and each half's
// connector takes the type. Returns false when pins with wires would go.
function mateSetType(c, key, doc = state.doc) {
  const t = mateType(key);
  if (t && !mateResize(c, t.contacts, doc)) return false;
  c.mate.type = t ? t.key : null;
  for (const h of Object.values(MATE_HALVES)) {
    const g = boxConn(c, h.conn) || c.mate.saved?.[h.conn];
    if (!g) continue;
    if (t) { g.type = t.conn; g.contacts = t.contacts; } else { delete g.type; delete g.contacts; }
  }
  if (t) {
    // the contact numbers, in order
    c.mate.order.forEach((k, i) => { const lb = mateLabelFor(c, i); c.mate.lab[k] = lb; for (const p of c.pins) if (mateKeyOf(p.id) === k) p.label = lb; });
  }
  return true;
}
// Show both halves, or one. A half with wires on it can't go. Its connector's data is kept, for
// when it comes back.
function mateSetShow(c, show, doc = state.doc) {
  const m = c.mate, keep = show === 'rcpt' ? ['rcpt'] : show === 'plug' ? ['plug'] : ['rcpt', 'plug'];
  const wired = mateWired(c, doc);
  if (c.pins.some((p) => !keep.includes(mateHalfOf(p.id)) && wired.has(p.id))) return false;
  m.saved = m.saved || {};
  for (const [h, H] of Object.entries(MATE_HALVES)) {
    const g = boxConn(c, H.conn);
    if (!keep.includes(h) && g) { m.saved[H.conn] = g; c.conns = c.conns.filter((x) => x !== g); }
  }
  c.pins = c.pins.filter((p) => keep.includes(mateHalfOf(p.id)));
  m.show = show;
  mateSync(c, doc);
  return true;
}

// Which of several candidate lists differs from the canonical one (the half that was edited).
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Put a pair's halves back in step (see the top of the file). `doc` is the drawing it's in.
function mateSync(c, doc = state.doc) {
  const m = c.mate;
  if (!m) return;
  m.order = Array.isArray(m.order) ? m.order : [];
  m.lab = m.lab || {}; m.hid = Array.isArray(m.hid) ? m.hid : [];
  const shown = mateShown(c);
  c.groups = [];
  const wired = mateWired(c, doc);
  // connectors: one per shown half (brought back from the saved data, or made), none for the other
  c.conns = (c.conns || []).filter((g) => Object.values(MATE_HALVES).some((H) => H.conn === g.id));
  for (const h of shown) {
    const H = MATE_HALVES[h];
    if (!boxConn(c, H.conn)) {
      const k = (c.conns[0]?.name || '').replace(/^[A-Za-z]+/, '') || '1';
      c.conns.push(m.saved?.[H.conn] || { id: H.conn, name: `${H.letter}${k}`, gender: H.gender });
      if (m.saved) delete m.saved[H.conn];
    }
  }
  c.conns.sort((a, b) => (a.id === 'kJ' ? -1 : 1) - (b.id === 'kJ' ? -1 : 1));
  // a pin added on the box (its + button) gets a pair key, on the half of the side it was added on
  for (const p of c.pins) {
    if (/^[rp]\d+$/.test(p.id) && shown.includes(mateHalfOf(p.id))) continue;
    const h = shown.find((x) => MATE_HALVES[x].side === p.side) || shown[0];
    const id = `${MATE_HALVES[h].pre}${m.next++}`;
    for (const w of doc.wires) for (const r of [w.a, w.b]) if (r?.c === c.id && r.p === p.id) r.p = id;
    if (c.hiddenPins) c.hiddenPins = c.hiddenPins.map((x) => (x === p.id ? id : x));
    p.id = id;
  }
  // order: the half whose order changed leads. A key it lost goes from the other half too, unless
  // that pin has a wire (then it stays, on both).
  const byHalf = {};
  for (const h of shown) byHalf[h] = c.pins.filter((p) => mateHalfOf(p.id) === h).sort((a, b) => a.row - b.row || (a.side === MATE_HALVES[h].side ? -1 : 1)).map((p) => mateKeyOf(p.id));
  // (a half that has just come back has no pins yet: it follows, never leads)
  const back = new Set(shown.filter((h) => !byHalf[h].length && m.order.length));
  const lead = shown.find((h) => !back.has(h) && !sameList(byHalf[h], m.order));
  let order = lead ? [...byHalf[lead]] : [...m.order];
  for (const h of shown) {
    if (h === lead || back.has(h)) continue;
    byHalf[h].forEach((k, i) => {
      if (order.includes(k)) return;
      const keepIt = !lead || wired.has(`${MATE_HALVES[h].pre}${k}`) || !m.order.includes(k);
      if (keepIt) order.splice(Math.min(i, order.length), 0, k);
    });
  }
  // a key the lead half lost whose pin on the lead half had a wire can't happen (the pin had to go
  // with its wire); a key the other half still needs keeps its place
  order = [...new Set(order)];
  // labels: per key, the pin whose label changed leads
  const pinOf = new Map(c.pins.map((p) => [p.id, p]));
  for (const k of order) {
    const labs = shown.map((h) => pinOf.get(`${MATE_HALVES[h].pre}${k}`)?.label).filter((x) => x != null);
    const changed = labs.find((x) => x !== m.lab[k]);
    m.lab[k] = changed ?? labs[0] ?? m.lab[k] ?? String(order.indexOf(k) + 1);
  }
  // pins: one per key on each shown half, its own side, connector and row; data kept
  const pins = [];
  for (const h of shown) {
    const H = MATE_HALVES[h];
    order.forEach((k, i) => {
      const id = `${H.pre}${k}`;
      const p = pinOf.get(id) || { id };
      Object.assign(p, { side: H.side, row: i, conn: H.conn, label: m.lab[k] });
      delete p.group; delete p.sub; delete p.func; delete p.cfg;
      pins.push(p);
    });
  }
  c.pins = pins;
  for (const k of Object.keys(m.lab)) if (!order.includes(k)) delete m.lab[k];
  m.order = order;
  // blank rows above a row (REV-253) go with rows that are gone
  if (m.gaps) { for (const k of Object.keys(m.gaps)) if (!order.includes(k) || !(m.gaps[k] > 0)) delete m.gaps[k]; if (!Object.keys(m.gaps).length) delete m.gaps; }
  // hidden pins: by key, the half whose hidden list changed leads; both halves' pins listed
  const hidHalf = {};
  const hs = new Set(c.hiddenPins || []);
  for (const h of shown) hidHalf[h] = order.filter((k) => hs.has(`${MATE_HALVES[h].pre}${k}`));
  const hlead = shown.find((h) => !back.has(h) && !sameList(hidHalf[h], m.hid.filter((k) => order.includes(k))));
  const hid = hlead ? hidHalf[hlead] : m.hid.filter((k) => order.includes(k));
  m.hid = hid;
  const list = shown.flatMap((h) => hid.map((k) => `${MATE_HALVES[h].pre}${k}`));
  if (list.length) c.hiddenPins = list; else delete c.hiddenPins;
  // gaps above each connector (REV-217): the half whose gap changed leads
  c.gaps = c.gaps || {};
  const gk = (h) => blockKey('conn', MATE_HALVES[h].conn, MATE_HALVES[h].side);
  const gaps = shown.filter((h) => !back.has(h)).map((h) => Math.max(0, Math.round(c.gaps[gk(h)] || 0)));
  const g = gaps.find((x) => x !== (m.gap || 0)) ?? (m.gap || 0);
  m.gap = g;
  c.gaps = {};
  if (g) for (const h of shown) c.gaps[gk(h)] = g;
  // a pair has no groups, links between halves or a template
  delete c.template; delete c.ref;
}
function matesSync() {
  if (typeof shownMaster !== 'undefined' && shownMaster) return; // a view's boxes come from the master
  for (const c of state.doc.comps) if (isMate(c)) mateSync(c);
}
// ---------- free movement (REV-253) ----------
// A pair's rows move freely up and down, as an LRU's groups do: the picked rows go `dir` rows (one
// up or down), leaving blank rows behind; going down they push the rows below them, going up the
// rows above them (REV-259), as far as the top. Nothing is reordered. A row's blank rows above it are
// c.mate.gaps[key].
const mateRowGap = (c, key) => Math.max(0, Math.round(c.mate?.gaps?.[key] || 0));
function mateFreeMove(c, ids, dir) {
  const m = c.mate, order = m?.order || [], keys = new Set(ids.map(mateKeyOf));
  if (!keys.size || !dir) return false;
  const pos = [];
  order.forEach((k, i) => pos.push((i ? pos[i - 1] + 1 : 0) + mateRowGap(c, k)));
  const np = order.map((k, i) => pos[i] + (keys.has(k) ? dir : 0));
  // down: the rows below are pushed along; up: the rows above are pushed up (REV-259), refused
  // when the top row can go no higher
  if (dir > 0) for (let i = 1; i < order.length; i++) { if (np[i] <= np[i - 1]) np[i] = np[i - 1] + 1; }
  else for (let i = order.length - 1; i > 0; i--) { if (np[i - 1] >= np[i]) np[i - 1] = np[i] - 1; }
  if (np.some((v) => v < 0)) return false;
  const gaps = {};
  order.forEach((k, i) => { const g = np[i] - (i ? np[i - 1] + 1 : 0); if (g > 0) gaps[k] = g; });
  if (Object.keys(gaps).length) m.gaps = gaps; else delete m.gaps;
  return np.some((v, i) => v !== pos[i]);
}
// A pair to show before one is placed (the placing ghost, the toolbar's icon).
function mateSample(n = MATE_DEFAULT_N) {
  const pins = [];
  for (let i = 0; i < n; i++) for (const H of Object.values(MATE_HALVES)) pins.push({ id: `${H.pre}${i + 1}`, side: H.side, row: i, conn: H.conn, label: String(i + 1) });
  return { mate: { show: 'both', type: null, order: [], lab: {}, hid: [] }, conns: [{ id: 'kJ', name: 'J' }, { id: 'kP', name: 'P' }], groups: [], pins, links: undefined, hiddenPins: undefined };
}

// ---------- the inspector (js/ui.js calls these) ----------
// The pair's panel: label, its type (or generic, with a pin count), which halves show, each half's
// connector data, its pins with Hide unused and Show hidden, then Rotate, Mirror and Delete.
function matePanelHtml(c, title, rot) {
  const m = c.mate, t = mateType(m.type);
  const tip = infoTip('A plug and jack pair: the jack on one side, the plug on the other, their pins paired row for row. Each pin is its own connection point and its own row in the tables; a wire goes on the jack\'s pin or the plug\'s.<br><br><b>Type</b> picks a common pair: its pin count and contact numbers follow. With no type it\'s generic: set the pin count, and each half\'s data, by hand.<br><br><b>Show</b> one half when the drawing ends at the connector (another drawing shows the other half): the half not shown isn\'t there, so nothing connects to it.<br><br>Click a pin to pick it: a pin and its mate are one row, picked together. <kbd>Tab</kbd> turns the pair, <kbd>Shift</kbd><kbd>Tab</kbd> mirrors it.');
  const fams = [...new Set(MATE_TYPES.map((x) => x.family))];
  const typeSel = `<label class="field"><span>Type</span><select data-matetype="1" aria-label="Connector type"><option value=""${t ? '' : ' selected'}>Generic</option>${fams.map((f) => `<optgroup label="${esc(f)}">${MATE_TYPES.filter((x) => x.family === f).map((x) => `<option value="${esc(x.key)}"${x.key === m.type ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
  // the pin count steps like a gauge (REV-234): arrows, the arrow keys, the wheel once clicked into;
  // a typed count is taken when the field is left
  let count = stepField('Pins', null, 'matecount', String(m.order.length), '', '')
    .replace('<input ', `<input data-matecount="1" inputmode="numeric" ${t ? 'disabled title="Set by the type"' : `title="1 to ${MATE_MAX_N}"`} `);
  if (t) count = count.replace(/<button /g, '<button disabled ');
  const show = `<div class="field"><span>Show</span><div class="chip-row">${MATE_SHOWS.map(([v, n]) => `<button class="toggle${m.show === v ? ' on' : ''}" data-act="mate-show" data-v="${v}" aria-pressed="${m.show === v}">${esc(n)}</button>`).join('')}</div></div>`;
  const halves = mateShown(c).map((h) => { const g = boxConn(c, MATE_HALVES[h].conn); return g ? mateHalfSec(c, g, h) : ''; }).join('');
  return `${titleSec(title.replace(TIP_SLOT, tip))}
    ${labelSec(labelField('label', 'Label', c.label, 'comp', c, 'e.g. Adapter harness', labelPosButton(c)))}
    ${foldSec(`${secHead('Connector')}${typeSel}<div class="field-pair">${count}</div>${show}`, 'mate-conn')}
    ${halves}
    ${typeof matePinListSec === 'function' ? matePinListSec(c) : ''}
    ${orderRow()}
    ${actsSec(hideShowRow(c, c.pins.map((p) => p.id)), actRow(primaryBtn(c)), actRow(rot ? '<button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button>' : ''), actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
}
// One half's connector data: its name, contacts, part numbers and notes (as an LRU connector's).
// A half's section: folded by default in the pair's panel (REV-242), open in the half's own panel.
function mateHalfSec(c, g, h, fold = true) {
  const H = MATE_HALVES[h];
  return (fold ? foldSec : sec)(`${secHead(H.word)}
    <div class="field-pair"><label class="field"><span>Name</span><input data-cname="${g.id}" value="${esc(g.name)}" placeholder="${H.letter}1" aria-label="${H.word} name"></label>
      ${selField('Contacts', `data-cfsel="gender" data-conn="${g.id}"`, CONN_GENDERS, g.gender || '', 'Not set')}</div>
    ${textField('Part number', 'cf:pn', g.pn || '', 'e.g. M24308/2-283', `data-conn="${g.id}"`)}
    <div class="field-pair">${textField('Crimp contact P/N', 'cf:crimp', g.crimp || '', 'e.g. M39029/63-368', `data-conn="${g.id}"`)}${textField('Backshell P/N', 'cf:backshell', g.backshell || '', 'e.g. M85049/48', `data-conn="${g.id}"`)}</div>
    ${notesField('Notes', 'cf:notes', g.notes || '', 'kit, source', `data-conn="${g.id}"`)}`, fold ? `mate-${h}` : '');
}
// A half picked on the canvas (its name clicked): the same data, with the path back to the pair.
function mateConnPanelHtml(c, g, back) {
  const h = g.id === MATE_HALVES.plug.conn ? 'plug' : 'rcpt';
  return titleSec(MATE_HALVES[h].word, crumbLine(esc(g.name || MATE_HALVES[h].word), [back])) + mateHalfSec(c, g, h, false);
}

