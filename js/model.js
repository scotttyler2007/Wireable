// Document model, geometry, history and persistence.

const DOC_VERSION = 5;
function newDoc() {
  return { app: 'wireable', version: DOC_VERSION, comps: [], wires: [], cables: [], nextId: 1 };
}

// ---------- small geometry helpers ----------
const eqP = (a, b) => a && b && a.x === b.x && a.y === b.y;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const snapP = (w) => ({ x: Math.round(w.x), y: Math.round(w.y) });
// A polyline without consecutive repeated points.
const uniquePts = (pts) => pts.filter((p, i) => i === 0 || !eqP(p, pts[i - 1]));

// Bring older documents up to date and drop anything this version can't draw.
function normalizeDoc(doc) {
  const v = doc.version || 1;
  for (const c of doc.comps) c.seq = migrateSeq(c.seq, v);
  doc.cables = Array.isArray(doc.cables) ? doc.cables : [];
  const known = new Set(doc.comps.filter((c) => resolveSeq(c.seq)).map((c) => c.id));
  for (const cb of doc.cables) {
    known.add(cb.id); // shield ends are wireable
    cb.color = cb.color || 'WHT';
    const ms = doc.wires.filter((w) => w.cable === cb.id);
    if (ms.length === 1 && cb.label) { if (!ms[0].label) ms[0].label = cb.label; cb.label = ''; }
  }
  doc.comps = doc.comps.filter((c) => known.has(c.id));
  for (const w of doc.wires) if (w.shield) known.add(w.id); // so are a conductor's own shield's (REV-3)
  for (const c of doc.comps) {
    if (!Array.isArray(c.pins)) continue;
    if (v < 4) migrateBox(c);
    if (v < 5) migrateBox5(c);
    packBox(c);
    // a templated box from before reference data was kept takes what it has as its reference
    if (c.template && !c.ref) c.ref = refFromBox(c, c.label || c.template.name || '');
  }
  doc.wires = doc.wires.filter((w) => known.has(w.a?.c) && known.has(w.b?.c));
  doc.version = DOC_VERSION;
  return doc;
}

const state = {
  doc: newDoc(),
  view: { zoom: 1, px: 160, py: 140 },
  tool: 'select', // select | place | wire
  place: { seq: '', committed: false, rot: 0, mir: false },
  wire: null, // wire being drawn: { start: spec, pts: [] }
  cableN: 0, // conductors for the wire tool: 0 = plain wire, 1-9 = cable
  cableShield: false,
  cableDraft: null, // cable being drawn: { n, starts: [], pts: [], ends: [] }
  cond: null, // conductor being added to a cable (the 'conductor' tool)
  pick: null, // pins picked on the selected black box: { comp, pins: [], anchor }
  wireColor: null,
  wireTracer: null,
  wireExtra: {}, // the rest of a copied wire style: gauge, label, label side and turn, shield (REV-2)
  sel: new Map(),
  hover: null,
  mouse: { sx: 0, sy: 0, x: 0, y: 0, inside: false },
  drag: null,
  spaceDown: false,
  fileName: 'Untitled',
  dirty: false,
  canvas: null,
  editorEl: null,
  flash: 0,
  renderer: null,
  afterRender: null,
  actions: {},
};

// ---------- change notification ----------
const subs = [];
const subscribe = (f) => subs.push(f);
const emit = () => subs.forEach((f) => f());
let raf = 0;
function invalidate() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; state.renderer && state.renderer(); });
}

let compIndex = new Map();
let symCache = new Map();
function reindex() {
  compIndex = new Map(state.doc.comps.map((c) => [c.id, c]));
  symCache = new Map();
}
const getComp = (id) => compIndex.get(id);
// Views (js/views.js): while a view's tab is shown, state.doc is that view's drawing (built from the
// master, with the view's own arrangement) and the master waits here. Anything that must see the
// whole master (saving, the checks, the tables) goes through these.
let shownMaster = null;
const masterDoc = () => shownMaster || state.doc;
const masterSnapshot = () => JSON.stringify(masterDoc());
// Run fn with the master as the drawing (and back to the view after).
function withMaster(fn) {
  if (!shownMaster || state.doc === shownMaster) return fn();
  const cur = state.doc;
  state.doc = shownMaster; reindex();
  try { return fn(); } finally { state.doc = cur; reindex(); }
}
const getWire = (id) => state.doc.wires.find((w) => w.id === id);
const getCable = (id) => state.doc.cables.find((c) => c.id === id);
const uid = () => state.doc.nextId++;
const kindOf = (comp) => resolveSeq(comp.seq)?.kind;
const isPointish = (comp) => { const k = kindOf(comp); return k === 'node' || k === 'terminal'; };
// A free point: the automatic point a wire's loose end (or several wire ends meeting on nothing)
// is stored on. It is part of its wires, not an object of its own (REV-38): it isn't hit, selected,
// highlighted or labelled as a part. A splice (an automatic point with a host wire) is not one.
const isFreePoint = (comp) => !!comp && !!comp.auto && comp.host == null && kindOf(comp) === 'node';
const isShieldPin = (ref) => typeof ref.p === 'string' && ref.p.startsWith('shield:');
// The connection a shield end hit ({ t: 'spin', end, cable } or, for a conductor's own shield, { wire }) is.
const spinRef = (h) => ({ c: (h.wire || h.cable).id, p: `shield:${h.end}` });

// ---------- selection queries ----------
// state.sel maps a key (c12, w7, p7:2, q3:0, b12:pin) to { t, id, ... }; see selKey in interact.js.
const selItems = () => [...state.sel.values()];
// What the inspector counts (REV-42): the selection without wire ends and nodes. A selection box
// takes those too, so a batch move carries them, but they never stop a set of wires from being
// edited together: bend points, cable route points, and the free points wire ends lie on.
const inspItems = () => selItems().filter((it) => it.t !== 'cp' && it.t !== 'tp' && !(it.t === 'comp' && isFreePoint(getComp(it.id))));
const isWireSel = (w) => state.sel.has(`w${w.id}`);
const isCompSel = (c) => state.sel.has(`c${c.id}`);
// Every conductor of the cable is selected (the whole cable is).
const isCableSel = (cb) => cableMembers(cb).every(isWireSel);

let saveTimer = 0;
function touch() {
  reindex();
  syncSplices();
  if (typeof viewsAfterTouch === 'function') viewsAfterTouch(); // views.js: a view's edits go to its layout or the master
  state.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosave, 400);
  emit();
  invalidate();
}

// ---------- symbols & transforms ----------
function symbolFor(comp) {
  // a part's values that change its drawing (a lamp's light color) are part of the cache key
  const key = `${comp.seq}|${comp.light || ''}`;
  let s = symCache.get(comp);
  if (s && s._seq === key) return s;
  const r = resolveSeq(comp.seq);
  s = r.kind === 'box' ? buildBox(comp) : buildSymbol(r.kind, comp.light ? { ...r.params, light: comp.light } : r.params);
  s._seq = key;
  s.pinMap = new Map(s.pins.map((p) => [p.id, p]));
  symCache.set(comp, s);
  return s;
}

// local (grid units) -> world (grid units)
function xf(comp, sym, lx, ly) {
  let x = lx - sym.center.x, y = ly - sym.center.y;
  if (comp.mir) x = -x;
  for (let i = 0; i < (comp.rot || 0); i++) { const t = x; x = -y; y = t; }
  return { x: comp.x + x, y: comp.y + y };
}
function invXf(comp, sym, wx, wy) {
  let x = wx - comp.x, y = wy - comp.y;
  for (let i = 0; i < (comp.rot || 0); i++) { const t = x; x = y; y = -t; }
  if (comp.mir) x = -x;
  return { x: x + sym.center.x, y: y + sym.center.y };
}
function worldBounds(comp) {
  const sym = symbolFor(comp), b = sym.bounds;
  const pts = [xf(comp, sym, b.x0, b.y0), xf(comp, sym, b.x1, b.y1)];
  return {
    x0: Math.min(pts[0].x, pts[1].x), y0: Math.min(pts[0].y, pts[1].y),
    x1: Math.max(pts[0].x, pts[1].x), y1: Math.max(pts[0].y, pts[1].y),
  };
}
// A box's body (its outline, without the leaders), in grid units; null for any other part.
function boxBody(comp) {
  const sym = symbolFor(comp);
  if (!sym.box) return null;
  const a = xf(comp, sym, 0, 0), b = xf(comp, sym, sym.box.inner, sym.box.H);
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}
const rectsMeet = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
// The bodies of the boxes drawn over a part: those after it in the list that reach its bounds.
// Whatever of the part lies under them is hidden and can't be clicked (REV-50).
function boxesOver(comp, comps = state.doc.comps) {
  const i = comps.indexOf(comp), wb = worldBounds(comp), out = [];
  for (let j = i + 1; j < comps.length; j++) {
    const r = boxBody(comps[j]);
    if (r && rectsMeet(r, wb)) out.push(r);
  }
  return out;
}
const underBox = (pt, over) => over.some((r) => pt.x > r.x0 && pt.x < r.x1 && pt.y > r.y0 && pt.y < r.y1);
function pinWorld(ref) {
  if (isShieldPin(ref)) {
    const cb = getCable(ref.c);
    if (cb) return cb.shield ? shieldPinPos(cb, ref.p.slice(7)) : null;
    const run = condShieldRun(getWire(ref.c), ref.p.slice(7)); // a conductor's own shield (REV-3)
    return run ? run[run.length - 1] : null;
  }
  const comp = getComp(ref.c);
  if (!comp) return null;
  const sym = symbolFor(comp);
  const p = sym.pinMap.get(ref.p);
  return p ? xf(comp, sym, p.x, p.y) : null;
}
function wirePath(w) {
  const a = pinWorld(w.a), b = pinWorld(w.b);
  if (!a || !b) return [];
  const L = condLayout(w);
  if (L) return [a, ...w.pts.slice(0, L.mid), ...L.run, ...w.pts.slice(L.mid), b];
  return [a, ...w.pts, b];
}

// ---------- cables ----------
// A cable bundles conductor wires along one shared route (cable.pts, grid points). It draws as one
// band, twice a wire's width, in its own color. Every conductor's lead runs into the band's single
// end point at each end. Each conductor keeps its own endpoints, color, label and lead bend points;
// it is a wire with `cable` + `ci`. A one-conductor cable is a shielded wire: it draws as that wire,
// one continuous line through the shield.
const SHIELD_R = 0.5; // the shield capsule's radius, the same for every wire and cable
const COND_SHIELD_R = 0.3; // a conductor's own shield, inside its cable's (REV-3): slimmer, round one lead
// The radius of the shield a shield end ref is on.
const shieldR = (ref) => (getCable(ref.c) ? SHIELD_R : COND_SHIELD_R);

// ---------- wire gauge ----------
// Standard AWG sizes, thinnest first, so "up" goes towards 4/0 (0000). Stored as these strings.
const GAUGES = ['30', '28', '26', '24', '22', '20', '18', '16', '14', '12', '10', '8', '6', '4', '2', '1', '1/0', '2/0', '3/0', '4/0'];
// "0000", "4/0", "4-0" -> "4/0"; "22", "22 AWG" -> "22"; anything else -> null
function parseGauge(s) {
  const t = String(s ?? '').trim().toUpperCase().replace(/\s*AWG$/, '');
  if (!t) return null;
  if (/^0{1,4}$/.test(t)) return `${t.length}/0`;
  let m = t.match(/^([1-4])\s*[/-]\s*0$/);
  if (m) return `${m[1]}/0`;
  m = t.match(/^\d{1,2}$/);
  return m && Number(t) >= 1 && Number(t) <= 40 ? String(Number(t)) : null;
}
// A gauge as a number on the AWG scale: 22 -> 22, 1/0 -> 0, 4/0 -> -3.
const gaugeNum = (g) => (/\/0$/.test(g) ? 1 - Number(g[0]) : Number(g));
// The next standard size up (dir 1, thicker) or down (dir -1) from g; from nothing, `from` or 22.
function stepGauge(g, dir, from = '22') {
  if (!g) return from;
  const n = gaugeNum(g);
  const list = GAUGES.map(gaugeNum);
  if (dir > 0) { const i = list.findIndex((x) => x < n); return i < 0 ? g : GAUGES[i]; }
  for (let i = list.length - 1; i >= 0; i--) if (list[i] > n) return GAUGES[i];
  return g;
}
// The drawn width class: XS (24 and thinner), S (22 to 18, and no gauge set), M (16 to 12),
// L (10 and thicker).
function gaugeClass(g) {
  if (!g) return 'S';
  const n = gaugeNum(g);
  return n > 22 ? 'XS' : n > 16 ? 'S' : n > 10 ? 'M' : 'L';
}
// Line widths (world px) for each class: a plain wire, a colored wire's dark casing and its color.
const WIRE_W = {
  XS: { plain: 1.4, casing: 3.2, fill: 1.8 },
  S: { plain: 2, casing: 4.4, fill: 2.6 },
  M: { plain: 2.5, casing: 5.4, fill: 3.5 },
  L: { plain: 3, casing: 6.4, fill: 4.4 },
};
// A wire's gauge: its own, else its cable's (a conductor follows its cable unless it sets one).
const wireGauge = (w) => w.gauge || (w.cable != null ? getCable(w.cable)?.gauge : null) || null;
const wireWidths = (w) => WIRE_W[gaugeClass(wireGauge(w))];
// A cable's band is twice the width of a colored wire of its gauge class.
const cableWidth = (cb) => (2 * WIRE_W[gaugeClass(cb.gauge)].casing) / G;
const CABLE_W_S = (2 * WIRE_W.S.casing) / G; // the band an ungauged cable draws at

// ---------- label variables ----------
// A label may hold {name} variables, filled in from the thing it labels. Each belongs to a field
// in the inspector, whose title can be dragged into a label to insert it.
const colorText = (w) => [w.color, w.tracer].filter(Boolean).join('/');
const LABEL_VARS = {
  gauge: { title: 'Gauge', wire: (w) => (wireGauge(w) ? `${wireGauge(w)} AWG` : ''), cable: (cb) => (cb.gauge ? `${cb.gauge} AWG` : '') },
  color: { title: 'Color', wire: colorText },
  // every conductor counts, drain wires included
  conductors: { title: 'Conductors', cable: (cb) => `${cableMembers(cb).length}C` },
  shield: { title: 'Shield', wire: (w) => (wireShielded(w) ? 'SHLD' : ''), cable: (cb) => (cb.shield ? 'SHLD' : '') },
  rating: { title: 'Rating', comp: (c) => (c.rating ? `${c.rating}A` : '') },
  part: { title: 'Part', comp: (c) => c.template?.name || resolveSeq(c.seq)?.name || '' },
};
// What a variable reads for `obj` (a wire, cable or comp: `kind`), or undefined if it doesn't apply.
function varValue(name, kind, obj) {
  const f = LABEL_VARS[name]?.[kind];
  return f ? f(obj) : undefined;
}
// A label with its variables filled in. Unknown {words} stay as typed; spaces left by an empty
// variable are tidied up.
function labelText(raw, kind, obj) {
  if (!raw || !raw.includes('{')) return raw || '';
  let used = false;
  const s = raw.replace(/\{(\w+)\}/g, (m, name) => { const v = varValue(name, kind, obj); if (v === undefined) return m; used = true; return v; });
  return used ? s.replace(/[ \t]{2,}/g, ' ').trim() : s;
}
const wireText = (w) => labelText(w.label, 'wire', w);
const cableText = (cb) => labelText(cb.label, 'cable', cb);
const compText = (c) => labelText(c.label, 'comp', c);
// What the auto label button puts in, for each kind of thing.
function autoLabel(kind, obj) {
  if (kind === 'cable') return '{gauge} {conductors} {shield}';
  if (kind === 'wire') return varValue('shield', 'wire', obj) ? '{gauge} {color} {shield}' : '{gauge} {color}';
  return partParams(obj).some((p) => p.key === 'rating') ? '{rating}' : '{part}';
}

// ---------- part parameters ----------
// Values a part carries besides its label, by kind. A number shows in the inspector as a field with
// up/down arrows that step through `steps` (any value can be typed); a `type: 'select'` one as a
// dropdown of its `options` (plus a blank first choice).
const RATING_STEPS = [0.5, 1, 2, 3, 4, 5, 7.5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100, 125, 150, 175, 200, 225, 250, 300, 350, 400];
const RATING = { key: 'rating', title: 'Rating', unit: 'A', steps: RATING_STEPS, from: 5 };
// A lamp's light (lens) color: a dropdown, blank by default. When set, its letter is drawn in the
// lamp's circle.
const LIGHT_COLORS = [
  { v: 'red', name: 'Red', letter: 'R' },
  { v: 'amber', name: 'Amber', letter: 'A' },
  { v: 'yellow', name: 'Yellow', letter: 'Y' },
  { v: 'green', name: 'Green', letter: 'G' },
  { v: 'blue', name: 'Blue', letter: 'B' },
  { v: 'white', name: 'White', letter: 'W' },
  { v: 'clear', name: 'Clear', letter: 'C' },
];
const lightLetter = (v) => LIGHT_COLORS.find((o) => o.v === v)?.letter || '';
const LIGHT = { key: 'light', title: 'Light color', type: 'select', options: LIGHT_COLORS };
const PART_PARAMS = { fuse: [RATING], breaker: [RATING], fuselink: [RATING], limiter: [RATING], lamp: [LIGHT], pttlamp: [LIGHT] };
const partParams = (c) => PART_PARAMS[kindOf(c)] || [];
function stepNumber(v, dir, steps, from) {
  if (!(v > 0)) return from;
  if (dir > 0) return steps.find((x) => x > v + 1e-9) ?? v;
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < v - 1e-9) return steps[i];
  return v;
}
const CABLE_COLORS = [['WHT', null], ['WHT', 'BLU'], ['WHT', 'ORN'], ['WHT', 'GRN'], ['WHT', 'RED'], ['WHT', 'BLK'], ['WHT', 'YEL'], ['WHT', 'VIO'], ['WHT', 'GRY']];
const cableMembers = (cb) => state.doc.wires.filter((w) => w.cable === cb.id).sort((a, b) => a.ci - b.ci);
const isSolo = (cb) => cableMembers(cb).length === 1;
// Clearance from the route to whatever sits beside it: the shield, or the band's edge.
const cableRadius = (cb) => (cb.shield ? SHIELD_R : cableWidth(cb) / 2);

// Direction of travel, used when the route is a single point: the main axis from starts to ends.
const dirBusy = new Set();
function cableDir(cb) {
  if (dirBusy.has(cb.id)) return { x: 1, y: 0 }; // conductors wired to each other's shields
  dirBusy.add(cb.id);
  let ax = 0, ay = 0, bx = 0, by = 0, n = 0;
  try {
    for (const w of cableMembers(cb)) {
      const a = pinWorld(w.a), b = pinWorld(w.b);
      if (!a || !b) continue;
      ax += a.x; ay += a.y; bx += b.x; by += b.y; n++;
    }
  } finally { dirBusy.delete(cb.id); }
  const dx = bx - ax, dy = by - ay;
  if (!n || (!dx && !dy)) return { x: 1, y: 0 };
  return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
}
// The cable's centre line: the route, or a short stub through a single route point.
function cableSpine(cb) {
  const P = uniquePts(cb.pts);
  if (P.length > 1) return P;
  if (!P.length) return [];
  const d = cableDir(cb), h = 0.6;
  return [{ x: P[0].x - d.x * h, y: P[0].y - d.y * h }, { x: P[0].x + d.x * h, y: P[0].y + d.y * h }];
}

// How a conductor's path is built: its lead-A bends, then `run` (the whole route for a shielded
// wire, or just the band's two end points for a multi-conductor cable), then its lead-B bends.
function condLayout(w) {
  const cb = w.cable != null ? getCable(w.cable) : null;
  if (!cb) return null;
  const spine = cableSpine(cb);
  if (!spine.length) return null;
  const solo = isSolo(cb);
  const run = solo ? spine : [spine[0], spine[spine.length - 1]];
  return { cb, mid: legSplit(w), run, solo };
}
// A conductor's own bend points: pts[0..mid) are on its lead into end A, the rest on its lead out of end B.
const legSplit = (w) => Math.max(0, Math.min(w.pts.length, w.mid || 0));
// Index of the path segment hidden inside a cable's band (-1 when nothing is hidden).
function hiddenSeg(w) {
  const L = condLayout(w);
  return L && !L.solo ? L.mid + 1 : -1;
}
// Path index of bend point pts[i].
function ptPathIndex(w, i) {
  const L = condLayout(w);
  return L && i >= L.mid ? i + L.run.length + 1 : i + 1;
}
// What dragging path segment `seg` pulls out: a bend point in w.pts, a route point of the cable, or nothing.
function segTarget(w, seg) {
  const L = condLayout(w);
  if (!L) return { pt: seg };
  if (seg <= L.mid) return { pt: seg, legA: true };
  if (seg >= L.mid + L.run.length) return { pt: seg - L.run.length };
  return L.solo ? { route: seg - L.mid - 1, cb: L.cb } : null;
}
// Insert a bend at path segment `seg`; returns what to drag: { arr, i, item }, or null.
function insertBend(w, seg, P) {
  const t = segTarget(w, seg);
  if (!t) return null;
  if (t.cb) {
    const i = insertRoutePt(t.cb, t.route, P);
    return i < 0 ? null : { arr: t.cb.pts, i, item: { t: 'tp', id: t.cb.id, i } };
  }
  w.pts.splice(t.pt, 0, P);
  if (t.legA) w.mid = legSplit(w) + 1;
  if (w.labelSeg > seg) w.labelSeg++;
  return { arr: w.pts, i: t.pt, item: { t: 'cp', id: w.id, i: t.pt } };
}
// A shielded wire's path runs through its route, so route edits shift its label's segment.
function routeShift(cb, i, delta) {
  if (!isSolo(cb) || cb.pts.length < 2) return;
  const w = cableMembers(cb)[0], p = legSplit(w) + 1 + i;
  if (w.labelSeg >= p) w.labelSeg = Math.max(0, w.labelSeg + delta);
}
// Every cable has at least two route points, so its band always has a length to grab and bend.
const MIN_ROUTE_PTS = 2;
// Two distinct grid points between a and b, a third of the way in from each end.
function twoRoutePts(a, b) {
  const at = (f) => ({ x: Math.round(a.x + (b.x - a.x) * f), y: Math.round(a.y + (b.y - a.y) * f) });
  const p = at(1 / 3);
  let q = at(2 / 3);
  if (eqP(p, q)) {
    const dx = b.x - a.x, dy = b.y - a.y;
    q = Math.abs(dx) >= Math.abs(dy) ? { x: p.x + (Math.sign(dx) || 1), y: p.y } : { x: p.x, y: p.y + (Math.sign(dy) || 1) };
  }
  return [p, q];
}
// Older files could hold a cable with a single route point: stretch it into two along its run.
function upgradeCables() {
  for (const cb of state.doc.cables) {
    if (cb.pts.length !== 1) continue;
    const d = cableDir(cb), p = cb.pts[0];
    cb.pts = [{ x: p.x - d.x, y: p.y - d.y }, { x: p.x + d.x, y: p.y + d.y }];
  }
}
// Drag a new route point out of the cable at spine segment `seg`.
function insertRoutePt(cb, seg, P) {
  let i = seg + 1;
  if (cb.pts.length === 1) {
    const d = cableDir(cb), q = cb.pts[0];
    i = (P.x - q.x) * d.x + (P.y - q.y) * d.y < 0 ? 0 : 1;
  }
  if (eqP(cb.pts[i - 1], P) || eqP(cb.pts[i], P)) return -1;
  cb.pts.splice(i, 0, P);
  routeShift(cb, i, 1);
  if (cb.labelSeg >= i) cb.labelSeg++;
  return i;
}
function removeRoutePt(cb, i) {
  if (cb.pts.length <= MIN_ROUTE_PTS) return; // a cable always keeps two route points
  routeShift(cb, i, -1);
  cb.pts.splice(i, 1);
  if (cb.labelSeg >= i && cb.labelSeg > 0) cb.labelSeg--;
}

// Offset a polyline sideways by d (grid units), mitring the corners.
function offsetPolyline(pts, d) {
  const P = uniquePts(pts);
  if (P.length < 2) return P.map((p) => ({ ...p }));
  const nrm = [];
  for (let i = 0; i < P.length - 1; i++) {
    const dx = P[i + 1].x - P[i].x, dy = P[i + 1].y - P[i].y, l = Math.hypot(dx, dy);
    nrm.push({ x: -dy / l, y: dx / l });
  }
  return P.map((p, i) => {
    const n0 = nrm[Math.max(0, i - 1)], n1 = nrm[Math.min(nrm.length - 1, i)];
    let mx = n0.x + n1.x, my = n0.y + n1.y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1.x; my = n1.y; } else { mx /= ml; my /= ml; }
    const k = d / Math.max(0.3, mx * n1.x + my * n1.y);
    return { x: p.x + mx * k, y: p.y + my * k };
  });
}

// A shield's connection points are the two ends of its run. A wire attaches at the end's centre;
// it is drawn from the edge of the capsule's round end, where its contact dot sits.
function shieldPinPos(cb, end) {
  const P = cableSpine(cb);
  if (!P.length) return null;
  const p = end === 'A' ? P[0] : P[P.length - 1];
  return { x: p.x, y: p.y };
}

// ---------- a conductor's own shield (REV-3) ----------
// Some cables carry a conductor with its own shield inside the cable's: a conductor of a
// multi-conductor cable can be shielded on its own (w.shield). Inside the band it can't be seen;
// where its leads come out of the band's ends it shows as a short shield round each lead, drawn like
// any shield. Its connection points are those two stubs' outer ends: { c: the wire's id, p:
// 'shield:A' | 'shield:B' }. (A shielded single wire is a one-conductor cable: its shield is the
// cable's.)
const hasOwnShield = (w) => {
  const cb = w?.shield && w.cable != null ? getCable(w.cable) : null;
  return !!cb && !isSolo(cb);
};
// Is this wire shielded: a shielded single wire, or a conductor with its own shield?
const wireShielded = (w) => {
  const cb = w?.cable != null ? getCable(w.cable) : null;
  return !!cb && (isSolo(cb) ? !!cb.shield : !!w.shield);
};
// Is the shield this ref is on there (a cable's, or a conductor's own)?
const shieldOn = (ref) => isShieldPin(ref) && (getCable(ref.c) ? !!getCable(ref.c).shield : hasOwnShield(getWire(ref.c)));
const polyLen = (P) => P.reduce((s, p, i) => (i ? s + dist(P[i - 1], p) : 0), 0);
// The stretch of polyline P from length t0 to t1 along it.
function polyRange(P, t0, t1) {
  const at = (t) => {
    for (let i = 0, s = 0; i < P.length - 1; i++) {
      const l = dist(P[i], P[i + 1]);
      if (t <= s + l || i === P.length - 2) { const f = l ? Math.max(0, Math.min(1, (t - s) / l)) : 0; return { x: P[i].x + (P[i + 1].x - P[i].x) * f, y: P[i].y + (P[i + 1].y - P[i].y) * f }; }
      s += l;
    }
    return { ...P[0] };
  };
  const out = [at(t0)];
  for (let i = 1, s = 0; i < P.length; i++) {
    s += dist(P[i - 1], P[i]);
    if (s > t0 + 1e-6 && s < t1 - 1e-6) out.push({ ...P[i] });
  }
  out.push(at(t1));
  return out;
}
// The stub of a conductor's own shield at cable end 'A' or 'B': points along its lead, from the end
// nearer the band out to its connection point. Null when it has none.
const shieldBusy = new Set();
function condShieldRun(w, end) {
  if (!hasOwnShield(w) || shieldBusy.has(w.id)) return null; // (a conductor wired to its own shield)
  shieldBusy.add(w.id);
  try {
    const L = condLayout(w), path = wirePath(w);
    if (!L || path.length < 2) return null;
    const k = L.mid + 1; // the band's end A on the path; its end B is run.length - 1 further on
    const lead = end === 'A' ? path.slice(0, k + 1).reverse() : path.slice(k + L.run.length - 1);
    const len = polyLen(lead);
    if (len < 0.1) return null;
    // clear of the band's end, a grid long where the lead allows, and short of the lead's far end
    const t0 = Math.min(1.2, len * 0.3);
    const t1 = Math.max(t0 + 0.01, Math.min(t0 + 1, len - Math.min(0.6, len * 0.25)));
    return polyRange(lead, t0, t1);
  } finally { shieldBusy.delete(w.id); }
}

function newCable(pts, extra = {}) {
  const cb = { id: uid(), pts, label: '', labelSeg: 0, labelT: 0.5, shield: false, color: 'WHT', ...extra };
  state.doc.cables.push(cb);
  return cb;
}
function addCable(starts, ends, pts, extra = {}) {
  const cb = newCable(pts, extra);
  starts.forEach((a, i) => {
    const [color, tracer] = CABLE_COLORS[i % CABLE_COLORS.length];
    const pin = pinWireStyle(a) || pinWireStyle(ends[i]);
    addWire(a, ends[i], [], { cable: cb.id, ci: i, color, tracer, ...pin });
  });
  return cb;
}

// A box pin's lead color (pin.lead, e.g. "WHT/BLU" or "white/blue") as a wire style
// { color, tracer } in the app's codes, or null if the pin has none or its base color isn't one the
// app knows. A tracer it doesn't know is left off.
const COLOR_NAMES = { BLACK: 'BLK', BROWN: 'BRN', ORANGE: 'ORN', YELLOW: 'YEL', GREEN: 'GRN', BLUE: 'BLU', VIOLET: 'VIO', PURPLE: 'VIO', GRAY: 'GRY', GREY: 'GRY', WHITE: 'WHT', PINK: 'PNK' };
function colorCode(s) {
  const k = String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (WIRE_COLORS.some((c) => c[0] === k)) return k;
  return COLOR_NAMES[k] || WIRE_COLORS.find((c) => c[1].toUpperCase() === k)?.[0] || null;
}
function parseWireColor(s) {
  const [base, tracer] = String(s || '').split(/[/\\-]/);
  const color = colorCode(base);
  return color ? { color, tracer: colorCode(tracer) } : null;
}
function pinWireStyle(ref) {
  const c = ref && getComp(ref.c);
  const pin = c?.pins?.find((p) => p.id === ref.p);
  return pin?.lead ? parseWireColor(pin.lead) : null;
}

// Shield a plain wire: it becomes a one-conductor cable whose route is the wire's bends,
// or (with fewer than two bends) grid points a quarter of the way in from each end.
function wireToCable(w) {
  const path = wirePath(w);
  let pts = w.pts.map((p) => ({ ...p }));
  const bends = pts.length;
  if (pts.length < 2) {
    const segs = []; let total = 0;
    for (let i = 0; i < path.length - 1; i++) { const l = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y); segs.push(l); total += l; }
    const at = (f) => {
      let t = total * f;
      for (let i = 0; i < segs.length; i++) {
        if (t <= segs[i] || i === segs.length - 1) {
          const r = segs[i] ? t / segs[i] : 0;
          return { x: Math.round(path[i].x + (path[i + 1].x - path[i].x) * r), y: Math.round(path[i].y + (path[i + 1].y - path[i].y) * r) };
        }
        t -= segs[i];
      }
      return { x: Math.round(path[0].x), y: Math.round(path[0].y) };
    };
    pts = pts.length === 1 ? [at(0.15), pts[0], at(0.85)] : [at(0.25), at(0.75)];
    // keep route points off the wire's own end pins
    pts = uniquePts(pts).filter((p) => !eqP(p, path[0]) && !eqP(p, path[path.length - 1]));
    if (pts.length < MIN_ROUTE_PTS) pts = twoRoutePts(path[0], path[path.length - 1]);
  }
  const cb = newCable(pts, { shield: true });
  // the wire keeps its label on the same stretch: its path is unchanged, only the bends became the route
  Object.assign(w, { cable: cb.id, ci: 0, pts: [], mid: 0 });
  if (bends < 2) w.labelSeg = Math.min(pts.length, (w.labelSeg || 0) + (bends === 0 ? Math.floor(pts.length / 2) : 1));
  return cb;
}
// Un-shielding a one-conductor cable turns it back into a plain wire.
function cableToWire(cb) {
  const [w] = cableMembers(cb);
  if (!w) return;
  const mid = legSplit(w);
  w.pts = [...w.pts.slice(0, mid), ...cb.pts.map((p) => ({ ...p })), ...w.pts.slice(mid)];
  delete w.cable; delete w.ci; delete w.mid;
  state.doc.cables = state.doc.cables.filter((c) => c !== cb);
}
// Plain wires (two or more, none already in a cable) can be bundled into one cable.
// A wire holding a splice is left out: its bend points give way to the cable route, which would
// orphan the splice (REV-7).
const canBundle = (ws) => ws.length > 1 && ws.every((w) => w && w.cable == null && pinWorld(w.a) && pinWorld(w.b)
  && !w.pts.some((p) => p.splice && getComp(p.splice)));
// Bundle plain wires into one multi-conductor cable. Each wire keeps its endpoints, color, tracer,
// gauge, label and label style; only its bend points give way to the cable's route. Wires are
// turned to run the same way (A ends together) and numbered across the cable so leads don't cross.
function wiresToCable(ws) {
  if (!canBundle(ws)) return null;
  const P = (ref) => pinWorld(ref);
  const ref = ws[0], ra = P(ref.a), rb = P(ref.b);
  const d2 = (p, q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
  for (const w of ws.slice(1)) {
    const a = P(w.a), b = P(w.b);
    if (d2(a, rb) + d2(b, ra) < d2(a, ra) + d2(b, rb)) {
      // turn it round: its path reverses, so its label's segment and position mirror
      const segs = w.pts.length; // segments 0..segs
      [w.a, w.b] = [w.b, w.a];
      w.pts = [...w.pts].reverse();
      w.labelSeg = Math.max(0, segs - Math.min(segs, w.labelSeg || 0));
      w.labelT = 1 - (w.labelT ?? 0.5);
    }
  }
  const mean = (ps) => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
  const ca = mean(ws.map((w) => P(w.a))), cbp = mean(ws.map((w) => P(w.b)));
  // the route: the bends of the most-bent wire, if it has two or more, else two points between the ends
  const most = ws.reduce((m, w) => (w.pts.length > m.pts.length ? w : m), ws[0]);
  let pts = most.pts.length >= MIN_ROUTE_PTS ? most.pts.map((p) => ({ ...p })) : twoRoutePts(
    { x: Math.round(ca.x), y: Math.round(ca.y) }, { x: Math.round(cbp.x), y: Math.round(cbp.y) });
  pts = uniquePts(pts);
  if (pts.length < MIN_ROUTE_PTS) pts = twoRoutePts({ x: Math.round(ca.x), y: Math.round(ca.y) }, { x: Math.round(cbp.x), y: Math.round(cbp.y) });
  // conductor order: across the run, so the leads fan out without crossing
  const dx = cbp.x - ca.x, dy = cbp.y - ca.y;
  const across = (w) => { const a = P(w.a), b = P(w.b); return dx * ((a.y + b.y) / 2 - ca.y) - dy * ((a.x + b.x) / 2 - ca.x); };
  const order = [...ws].sort((p, q) => across(p) - across(q));
  const cb = newCable(pts);
  order.forEach((w, i) => {
    const last = w.pts.length; // the old path's last segment: a label there stays on the B lead
    const seg = w.labelSeg || 0;
    Object.assign(w, { cable: cb.id, ci: i, pts: [], mid: 0, labelSeg: seg >= last && last > 0 ? 2 : 0 });
  });
  return cb;
}
// Shield one wire, or take its shield off (REV-1, REV-3): a plain wire becomes a shielded wire (a
// one-conductor cable) and back; a multi-conductor cable's conductor gets its own shield, inside the
// cable's. Wires on a shield taken off go (cleanupNodes).
function setWireShield(w, on) {
  const cb = w.cable != null ? getCable(w.cable) : null;
  if (!cb) { if (on) wireToCable(w); return; }
  if (isSolo(cb)) { if (on) cb.shield = true; else setShield(cb, false); return; }
  if (on) w.shield = true; else delete w.shield;
}
// Drop the wires connected to the cable's shield ends.
function removeShieldWires(cb) {
  const onShield = (ref) => ref.c === cb.id && isShieldPin(ref);
  state.doc.wires = state.doc.wires.filter((w) => !onShield(w.a) && !onShield(w.b));
}
function setShield(cb, on) {
  cb.shield = !!on;
  if (!on) {
    removeShieldWires(cb);
    if (isSolo(cb)) cableToWire(cb);
  }
}
function contentBounds() {
  const { comps, wires } = state.doc;
  if (!comps.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const c of comps) {
    const b = worldBounds(c); add(b.x0, b.y0); add(b.x1, b.y1);
    // labels can sit well outside a part (beside it, or a long name): exports must not cut them off
    for (const it of compLabels(c)) if (it.text) { add(it.rect.x0 / G, it.rect.y0 / G); add(it.rect.x1 / G, it.rect.y1 / G); }
  }
  for (const w of wires) for (const p of w.pts) add(p.x, p.y);
  for (const cb of state.doc.cables) for (const p of cableSpine(cb)) add(p.x, p.y);
  if (typeof viewExtraBounds === 'function') for (const r of viewExtraBounds()) { add(r.x0, r.y0); add(r.x1, r.y1); } // a connector face view's faces
  return { x0, y0, x1, y1 };
}

// ---------- LRU data: connector types, pin fields, group colors, links ----------
// Standard connector types: contact count and the face's rows (contacts per row, the wide row
// first), from MIL-DTL-24308 (plans/research/connector-data.md, part 8). "other" and "flying" have
// no fixed count: a connector of either type says its own.
const CONN_TYPES = [
  { key: 'DE-9', name: 'D-sub DE-9', contacts: 9, rows: [5, 4] },
  { key: 'DA-15', name: 'D-sub DA-15', contacts: 15, rows: [8, 7] },
  { key: 'DB-25', name: 'D-sub DB-25', contacts: 25, rows: [13, 12] },
  { key: 'DC-37', name: 'D-sub DC-37', contacts: 37, rows: [19, 18] },
  { key: 'DD-50', name: 'D-sub DD-50', contacts: 50, rows: [17, 16, 17] },
  { key: 'DE-15HD', name: 'D-sub DE-15 high density', contacts: 15, rows: [5, 5, 5] },
  { key: 'DA-26HD', name: 'D-sub DA-26 high density', contacts: 26, rows: [9, 9, 8] },
  { key: 'DB-44HD', name: 'D-sub DB-44 high density', contacts: 44, rows: [15, 15, 14] },
  { key: 'DC-62HD', name: 'D-sub DC-62 high density', contacts: 62, rows: [21, 21, 20] },
  { key: 'DD-78HD', name: 'D-sub DD-78 high density', contacts: 78, rows: [20, 19, 20, 19] },
  { key: 'other', name: 'Other' },
  { key: 'flying', name: 'Flying leads' },
];
const connType = (key) => CONN_TYPES.find((t) => t.key === key) || null;
// The contact type on the unit's own connector.
const CONN_GENDERS = [['pins', 'Pins (male)'], ['sockets', 'Sockets (female)'], ['edge', 'Card edge'], ['none', 'None (flying leads)']];
// Pin direction (LRU-22). Today's in and out are kept as they were.
const PIN_DIRS = [['in', 'In'], ['out', 'Out'], ['bidir', 'Bidirectional'], ['pwrin', 'Power in'], ['pwrout', 'Power out'], ['gnd', 'Ground'], ['passive', 'Passive']];
// Signal type (LRU-23): data only, never a color on the drawing. Extend by adding to the list; a
// value the list doesn't know is kept as written.
const SIGNAL_TYPES = [
  ['power', 'Power'], ['ground', 'Ground'], ['lighting', 'Lighting'], ['discrete-in', 'Discrete in'], ['discrete-out', 'Discrete out'],
  ['analog', 'Analog'], ['audio', 'Audio'], ['arinc429-a', 'ARINC 429 A'], ['arinc429-b', 'ARINC 429 B'], ['rs232', 'RS-232'],
  ['rs422', 'RS-422/485'], ['can', 'CAN'], ['ethernet', 'Ethernet'], ['usb', 'USB'], ['rf', 'RF/coax'], ['synchro', 'Synchro'],
  ['shield', 'Shield/drain'], ['other', 'Other'],
];
// Pin state (LRU-24). No state means used.
const PIN_STATES = [['used', 'Used'], ['unused', 'Unused'], ['reserved', 'Reserved'], ['nc', 'No connect'], ['config', 'Configurable']];
// Links between pins (LRU-40 to 42): c.links = [{ id, kind, pins: [ids in order], shield?, end? }].
// A shield link ties its signal pins (pins) to a shield or drain pin (shield), terminated at `end`.
const LINK_KINDS = {
  pair: { name: 'Twisted pair', roles: ['A', 'B'], min: 2, max: 2 },
  triple: { name: 'Twisted triple', roles: ['A', 'B', 'C'], min: 3, max: 3 },
  shield: { name: 'Shield', roles: [], min: 1, max: 99 },
  txrx: { name: 'TX/RX', roles: ['TX', 'RX'], min: 2, max: 2 },
};
const SHIELD_ENDS = [['', 'Not stated'], ['unit', 'At this unit'], ['far', 'At the far end'], ['both', 'Both ends']];
// Group colors: the only color a box uses (LRU-35, Q7). Stored by name.
const GROUP_COLORS = [
  ['red', 'Red', '#d64541'], ['orange', 'Orange', '#e8822a'], ['yellow', 'Yellow', '#d9b21c'], ['green', 'Green', '#3a9b4f'],
  ['teal', 'Teal', '#1f9a96'], ['blue', 'Blue', '#2f6fdb'], ['violet', 'Violet', '#8250c8'], ['pink', 'Pink', '#d4569a'],
  ['brown', 'Brown', '#8a5a36'], ['gray', 'Gray', '#7d8288'],
];
const groupColorHex = (v) => GROUP_COLORS.find((g) => g[0] === v)?.[2] || null;
const optName = (list, v) => list.find((o) => o[0] === v)?.[1] || v || '';

// A connector's contact names, in order: its own list (a card edge's 1–25 and A–Z), else 1 to its
// count. Empty when the count isn't known.
function contactNames(g) {
  if (Array.isArray(g?.contactNames) && g.contactNames.length) return g.contactNames.map(String);
  const n = Number(g?.contacts) || 0;
  return n > 0 && n <= 400 ? Array.from({ length: n }, (_, i) => String(i + 1)) : [];
}
// The connector's face, looking at the unit's mating face, as rows of contact names (the wide row
// first). Pins number left to right; sockets are the mirror image; a connector mounted at 180°
// (Garmin's DD-78HD) is turned over. Null for a type with no standard face.
function connFace(g) {
  const t = connType(g?.type);
  if (!t?.rows) return null;
  let n = 0;
  let rows = t.rows.map((k) => Array.from({ length: k }, () => String(++n)));
  if (g.gender === 'sockets') rows = rows.map((r) => [...r].reverse());
  if (Number(g.rot) === 180) rows = rows.reverse().map((r) => [...r].reverse());
  return rows;
}
// The group and sub-group a pin is in (objects), or null.
const pinSub = (c, p) => (p.sub ? boxGroup(c, p.group)?.subs?.find((s) => s.id === p.sub) || null : null);
function boxSub(c, sid) {
  for (const g of c.groups || []) { const s = (g.subs || []).find((x) => x.id === sid); if (s) return { sub: s, group: g }; }
  return null;
}
// A box's "Unused" group (spare and reserved pins), made hidden if it has none and `make` is given
// (an id maker: prefix -> id).
const unusedGroup = (c) => (c.groups || []).find((g) => /^unused$/i.test((g.name || '').trim()));
function ensureUnusedGroup(c, mk = (k) => `${k}${uid()}`) {
  let g = unusedGroup(c);
  if (!g) { g = { id: mk('g'), name: 'Unused', hidden: true }; c.groups = [...(c.groups || []), g]; }
  return g;
}
// Every contact exists (LRU-11): each contact of connector `cid` with no pin gets one, unused, in the
// Unused group, after the connector's other pins on its side. Returns how many were made.
function ensureContacts(c, cid, mk = (k) => `${k}${uid()}`) {
  const g = boxConn(c, cid), names = contactNames(g);
  if (!names.length) return 0;
  const have = new Set(c.pins.filter((p) => p.conn === cid).map((p) => String(p.label || '').trim()));
  const missing = names.filter((n) => !have.has(n));
  if (!missing.length) return 0;
  const side = c.pins.find((p) => p.conn === cid)?.side || 'L';
  const ug = ensureUnusedGroup(c, mk);
  const list = sidePins(c, side);
  let at = list.length;
  list.forEach((p, i) => { if (p.conn === cid) at = i + 1; });
  const made = missing.map((label) => ({ id: mk('p'), side, label, func: '', conn: cid, group: ug.id, state: 'unused' }));
  c.pins.push(...made);
  list.splice(at, 0, ...made);
  list.forEach((p, i) => { p.row = i; });
  packBox(c);
  return made.length;
}
// Picked pins and every pin of the sub-groups they're in: a sub-group moves as one (LRU-36).
function withSubs(c, ids) {
  const subs = new Set(c.pins.filter((p) => ids.includes(p.id) && p.sub).map((p) => p.sub));
  if (!subs.size) return ids;
  return [...ids, ...c.pins.filter((p) => subs.has(p.sub) && !ids.includes(p.id)).map((p) => p.id)];
}

// ---------- black boxes ----------
// A box's pins are kept in an order on each side (pin.row = position in that side's list, 0..n-1).
// Pins are sorted two ways:
//  - Connectors, the physical plugs: c.conns = [{ id, name }], pin.conn = id. On each side a
//    connector's pins are consecutive (a block), drawn inside a solid outline with the connector's
//    name. A connector can have pins on both sides (split across the box): each side then has its
//    own block of it, with its own outline and name.
//  - Functional groups, what the pins are for (power, RS-232, ARINC 429...): c.groups =
//    [{ id, name, hidden }], pin.group = id. Inside each unit (a connector's block, or a run of
//    pins in no connector) a group's pins are consecutive, with one blank row between groups and
//    nothing else drawn. A group can span connectors: it has a run in each. A hidden group's pins
//    aren't drawn (unless wired).
// c.hideUnused hides every pin with no wire on it. The drawn layout (boxLayout) adds a header row
// above each connector block and a blank row between a block and whatever comes next.
const sidePins = (c, side) => c.pins.filter((p) => p.side === side).sort((a, b) => a.row - b.row);
const boxConn = (c, id) => (c.conns || []).find((g) => g.id === id);
const boxGroup = (c, id) => (c.groups || []).find((g) => g.id === id);

// Tidy a box: drop empty or unknown connectors and groups, keep each connector's pins together on
// each side and each group's pins together inside each unit, and renumber rows.
function packBox(c) {
  c.conns = Array.isArray(c.conns) ? c.conns : [];
  c.groups = Array.isArray(c.groups) ? c.groups : [];
  const conns = new Set(c.conns.map((g) => g.id)), groups = new Set(c.groups.map((g) => g.id));
  for (const p of c.pins) {
    if (p.conn && !conns.has(p.conn)) delete p.conn;
    if (p.group && !groups.has(p.group)) delete p.group;
    if (p.sub && !pinSub(c, p)) delete p.sub;
  }
  // Inside a group, each sub-group's pins sit together (where its first pin is), and the pins in
  // no sub-group come after the sub-groups (LRU-36, LRU-38).
  const subOrder = (pins) => {
    if (!pins.some((p) => p.sub)) return pins;
    const keys = [...new Set(pins.filter((p) => p.sub).map((p) => p.sub))];
    return [...keys.flatMap((k) => pins.filter((p) => p.sub === k)), ...pins.filter((p) => !p.sub)];
  };
  for (const side of ['L', 'R']) {
    // connector blocks, each where its first pin is
    const blocks = [], placed = new Set(), pins = sidePins(c, side);
    for (const p of pins) {
      if (placed.has(p)) continue;
      const block = p.conn ? pins.filter((q) => q.conn === p.conn) : [p];
      for (const q of block) placed.add(q);
      // consecutive pins in no connector make one unit
      const last = blocks[blocks.length - 1];
      if (!p.conn && last && !last[0].conn) last.push(p); else blocks.push(block);
    }
    // inside each unit, each group's pins (and the ungrouped ones) together, where the first is
    const order = [];
    for (const unit of blocks) {
      const keys = [...new Set(unit.map((p) => p.group || ''))];
      for (const k of keys) order.push(...subOrder(unit.filter((p) => (p.group || '') === k)));
    }
    order.forEach((p, i) => { p.row = i; });
  }
  const usedC = new Set(c.pins.map((p) => p.conn).filter(Boolean)), usedG = new Set(c.pins.map((p) => p.group).filter(Boolean));
  c.conns = c.conns.filter((g) => usedC.has(g.id));
  c.groups = c.groups.filter((g) => usedG.has(g.id));
  const usedS = new Set(c.pins.map((p) => p.sub).filter(Boolean));
  for (const g of c.groups) {
    if (!g.subs) continue;
    g.subs = g.subs.filter((s) => usedS.has(s.id));
    if (!g.subs.length) delete g.subs;
  }
  // links keep only pins that still exist, and go when too few are left
  if (c.links) {
    const ids = new Set(c.pins.map((p) => p.id));
    c.links = c.links.filter((l) => {
      l.pins = (l.pins || []).filter((id) => ids.has(id));
      if (l.shield && !ids.has(l.shield)) delete l.shield;
      const k = LINK_KINDS[l.kind];
      return k && (l.kind === 'shield' ? l.shield && l.pins.length >= 1 : l.pins.length >= k.min);
    });
    if (!c.links.length) delete c.links;
  }
}

// Pins with a wire on them (they're always drawn, whatever hides the others).
function boxWiredPins(c) {
  const used = new Set();
  for (const w of state.doc.wires) for (const r of [w.a, w.b]) if (r.c === c.id) used.add(r.p);
  return used;
}
// Is this pin hidden? (By the box's "hide unused pins", or its connector's, group's or sub-group's
// "hide"; never if wired.)
function pinHidden(c, p, wired) {
  // a box in a view shows the pins the view is about (c.viewPins, see js/views.js), and its wired ones
  if (c.viewPins) return !c.viewPins.includes(p.id) && !wired.has(p.id);
  if (!c.hideUnused && !boxGroup(c, p.group)?.hidden && !pinSub(c, p)?.hidden && !boxConn(c, p.conn)?.hidden) return false;
  return !wired.has(p.id);
}
// Does anything on the box hide pins? (Then the wired pins are needed to tell which show.)
const boxHides = (c) => !!c.viewPins || c.hideUnused || (c.groups || []).some((g) => g.hidden || (g.subs || []).some((s) => s.hidden)) || (c.conns || []).some((g) => g.hidden);
// Where everything goes on the drawn box. Returns:
//   rows: pin id -> display row (hidden pins are absent)
//   heads: [{ conn, side, row, last }] - each connector block's header row and its last row (= row
//          if no visible pins); a connector split across the box has one head on each side
//   end: { L, R } - first free row after each side's last block (where the side's + goes)
//   used: { L, R } - rows the side's pins and headers take up (sizes the box)
//   lastIsConn: { L, R }
//   hidden: group id ('' for no group) -> number of hidden pins; hiddenCount: all of them
function boxLayout(c) {
  const rows = new Map(), heads = [], end = {}, used = {}, lastIsConn = {}, hidden = new Map();
  const wired = boxHides(c) ? boxWiredPins(c) : null;
  let hiddenCount = 0;
  for (const side of ['L', 'R']) {
    let r = 0, prev = undefined, any = false, head = null, lastG = undefined;
    // a hidden connector with nothing showing on this side draws nothing there, not even its header
    const shows = new Set(wired ? sidePins(c, side).filter((p) => p.conn && !pinHidden(c, p, wired)).map((p) => p.conn) : []);
    for (const p of sidePins(c, side)) {
      if (wired && p.conn && (boxConn(c, p.conn)?.hidden || c.viewPins) && !shows.has(p.conn)) {
        const g = p.group && boxGroup(c, p.group) ? p.group : '';
        hidden.set(g, (hidden.get(g) || 0) + 1); hiddenCount++;
        continue;
      }
      const cn = p.conn && boxConn(c, p.conn) ? p.conn : null;
      if (cn !== prev) {
        if (any && (cn || prev)) r++; // a blank row on either side of a connector
        if (cn) { head = { conn: cn, side, row: r, last: r }; heads.push(head); r++; any = true; }
        prev = cn; lastG = undefined;
      }
      const g = p.group && boxGroup(c, p.group) ? p.group : '';
      if (wired && pinHidden(c, p, wired)) { hidden.set(g, (hidden.get(g) || 0) + 1); hiddenCount++; continue; }
      if (lastG !== undefined && g !== lastG) r++; // a blank row between groups
      lastG = g;
      rows.set(p.id, r);
      if (cn) head.last = r;
      r++; any = true;
    }
    lastIsConn[side] = !!prev;
    used[side] = r;
    end[side] = r + (prev ? 1 : 0);
  }
  return { rows, heads, end, used, lastIsConn, hidden, hiddenCount };
}

// Put `block` (pins of this box) into `list` (the side's pins, in order) at index `at`, on `side`,
// then renumber the rows of every side that changed and tidy the box.
function insertPins(c, list, at, block, side) {
  const from = new Set(block.map((p) => p.side));
  list.splice(at, 0, ...block);
  for (const p of block) p.side = side;
  list.forEach((p, i) => { p.row = i; });
  for (const s of from) if (s !== side) sidePins(c, s).forEach((p, i) => { p.row = i; });
  packBox(c);
}
// Where each block of `list` starts: a pin in no connector, or a connector's first pin. Returns
// that block's display row (a connector's header row), or null for a pin inside a connector.
function blockRow(list, lay, i) {
  const p = list[i];
  if (p.conn && list.findIndex((q) => q.conn === p.conn) !== i) return null;
  return p.conn ? lay.heads.find((h) => h.conn === p.conn && h.side === p.side)?.row : lay.rows.get(p.id);
}
// The pin layout, for telling whether a drop changed anything.
const pinOrder = (c) => JSON.stringify(c.pins.map((p) => [p.side, p.row, p.conn || '', p.group || '', p.sub || '']));

// Move a pin to where the pointer is: display row `y` (grid units, may be fractional) on `side`.
// Every nearby place it could go is tried (each gap between pins, in or out of the connectors on
// either side of the gap) and the one that draws the pin nearest the pointer wins, so the pin
// follows the pointer into a connector, out of it, above it or below it. A pin keeps its group:
// inside a connector it can only go where its group's pins are (or between groups).
// `origin` (from the drag's start: { side, at, conn, conns }) lets a pin go back into the
// connector it came from even if moving it out emptied that connector. Returns true if anything
// changed.
function dropPin(c, pinId, side, y, origin = null) { return dropPins(c, [pinId], pinId, side, y, origin); }

// Pins moved together (the picked pins), in their order: left side first, then top to bottom.
const pinBlock = (c, ids) => c.pins.filter((p) => ids.includes(p.id)).sort((a, b) => (a.side === b.side ? a.row - b.row : a.side === 'L' ? -1 : 1));
// The block's shared connector, or null if its pins aren't all in the same one.
const blockConn = (block) => (block.every((p) => p.conn && p.conn === block[0].conn) ? block[0].conn : null);
// Where a drag of these pins starts, for dropPins' `origin`.
function blockOrigin(c, ids) {
  const block = pinBlock(c, ids);
  if (!block.length) return null;
  const side = block[0].side;
  return { side, at: sidePins(c, side).filter((p) => !block.includes(p)).findIndex((p) => p.row > block[0].row), conn: blockConn(block), loose: block.every((p) => !p.conn), conns: [...(c.conns || [])] };
}
// What a drag takes the pins out of (REV-95): `strip` 1 takes them out of their sub-groups, 2 out
// of their groups too.
function stripPin(p, strip) { if (strip >= 1) delete p.sub; if (strip >= 2) delete p.group; }
// Put the block (one connector, or none) into its side's list at `at`, then tidy the box.
function placeBlock(c, block, side, at, conn, conns = c.conns, strip = 0) {
  const list = sidePins(c, side).filter((p) => !block.includes(p));
  c.conns = [...(conns || [])];
  for (const p of block) { if (conn) p.conn = conn; else delete p.conn; stripPin(p, strip); }
  insertPins(c, list, at < 0 ? list.length : at, block, side);
}
// What the box would look like with the block put at index `at` of `side`'s list (without it), in
// connector `conn`: a packed copy, or null if packing it there would move pins that weren't moved
// (a pin only goes where it fits without reshuffling the others).
function trialPlace(c, block, side, at, conn, conns = c.conns, strip = 0) {
  const ids = new Set(block.map((p) => p.id));
  const others = (pins) => ['L', 'R'].map((s) => pins.filter((p) => p.side === s && !ids.has(p.id)).sort((a, b) => a.row - b.row).map((p) => p.id).join(',')).join('|');
  const pins = c.pins.filter((p) => !ids.has(p.id) && p.side !== side).map((p) => ({ ...p }));
  const order = sidePins(c, side).filter((p) => !ids.has(p.id)).map((p) => ({ ...p }));
  const moved = block.map((p) => { const q = { ...p, side }; if (conn) q.conn = conn; else delete q.conn; stripPin(q, strip); return q; });
  order.splice(at, 0, ...moved);
  order.forEach((p, i) => { p.row = i; });
  const trial = { ...c, conns: [...(conns || [])], groups: [...(c.groups || [])], pins: [...pins, ...order] };
  const before = others(c.pins);
  packBox(trial);
  return others(trial.pins) === before ? trial : null;
}

// Whole groups or sub-groups in one connector (REV-89): pins on one side, all in connector K, each
// in a group, with every drawn pin of each one's sub-group (or, for a pin in none, of its group)
// in K on that side among them. Such a block moves as groups do: it stays in K. Returns
// { conn: K, ids } with the hidden pins of those groups and sub-groups added, or null.
function wholeRuns(c, ids) {
  const block = pinBlock(c, ids);
  if (!block.length) return null;
  const side = block[0].side, K = block[0].conn;
  if (!K || block.some((p) => p.side !== side || p.conn !== K || !p.group)) return null;
  const drawn = boxLayout(c).rows, has = new Set(ids);
  const mates = c.pins.filter((p) => p.side === side && p.conn === K && block.some((b) => (b.sub ? p.sub === b.sub : p.group === b.group)));
  if (mates.some((p) => drawn.has(p.id) && !has.has(p.id))) return null;
  return { conn: K, ids: mates.map((p) => p.id) };
}

// Move pins `ids` (kept together, in order, in one connector or none) so that pin `grab` is drawn
// where the pointer is: display row `y` on `side`. Same rules as for one pin; whole groups and
// sub-groups stay in their connector (wholeRuns).
function dropPins(c, ids, grab, side, y, origin = null) {
  const runs = wholeRuns(c, ids);
  if (runs) ids = runs.ids;
  const block = pinBlock(c, ids), pin = block.find((p) => p.id === grab);
  if (!pin) return false;
  // On a linked LRU a pin's connector is reference data: the pins only move within their own
  // connector (or among the pins in none), and pins of several connectors don't move as one.
  const fixed = typeof lruLocked === 'function' && lruLocked(c);
  if (fixed && !blockConn(block) && !block.every((p) => !p.conn)) return false;
  const before = pinOrder(c);
  const conns = origin?.conns || c.conns || [];
  const list = sidePins(c, side).filter((p) => !block.includes(p));
  const here = boxLayout({ ...c, conns, pins: c.pins.filter((p) => !block.includes(p)) }).rows;
  const near = (p) => p && here.has(p.id) && Math.abs(here.get(p.id) - y) <= 4 + block.length;
  let best = null;
  // Pins dragged clear of their sub-group or group leave it (REV-95): each place is also tried with
  // them out of their sub-group, then out of their group too, a little farther away each, so they
  // stay in while the pointer is over their group. Not on a linked LRU, for whole groups or
  // sub-groups, or across the box.
  const across = origin && side !== origin.side && (origin.conn || origin.loose);
  const strips = fixed || runs || across ? [0] : [0, ...(block.some((p) => p.sub) ? [1] : []), ...(block.some((p) => p.group) ? [2] : [])];
  const consider = (at, conn, d0 = 0) => {
    for (const strip of strips) {
      const trial = trialPlace(c, block, side, at, conn, conns, strip);
      const r = trial && boxLayout(trial).rows.get(pin.id);
      if (r == null) continue; // it doesn't fit there, or it would be hidden
      const d = Math.abs(r - y) + d0 + strip * 0.25;
      if (!best || d < best.d) best = { d, at, conn, strip };
    }
  };
  // A whole group or sub-group stays in its connector (REV-89) until it's dragged clear of the
  // connector's outline, when it leaves it (REV-94).
  const head = runs && boxLayout(c).heads.find((h) => h.conn === runs.conn && h.side === side);
  const outside = runs && (!head || y < head.row - 0.5 || y > head.last + 0.5);
  // staying put wins ties, so the pins don't flicker between two equally near places
  if (origin && block.every((p) => p.side === side)) {
    const g = blockConn(block);
    if (g || block.every((p) => !p.conn)) consider(list.findIndex((p) => p.row > block[0].row), g, -1e-6);
  }
  // Across the box from where the drag started, the pins keep the connector they were in (it's
  // still the same plug), so dragging some of a connector's pins across splits it; pins in no
  // connector stay in none. Back on their own side, they go in and out of connectors as usual.
  for (let at = 0; at <= list.length; at++) {
    const prev = list[at - 1], next = list[at];
    // (only places near the pointer are tried, except across the box, where the only places that
    // fit may be beside the connector's other half)
    if (!across && !(near(prev) || near(next) || at === 0 || at === list.length)) continue;
    const conns = across ? [origin.conn || null] : fixed || (runs && !outside) ? [blockConn(block)] : [null, prev?.conn || null, next?.conn || null];
    for (const g of new Set(conns)) consider(at, g);
  }
  // back where they started, in their own connector (which moving them out may have emptied)
  if (origin && origin.side === side) consider(origin.at < 0 ? list.length : origin.at, origin.conn || null);
  if (!best) return false;
  placeBlock(c, block, side, best.at, best.conn, conns, best.strip || 0);
  return pinOrder(c) !== before;
}

// One step for the arrow keys: move pins `ids` one place up (dir -1) or down (+1) on their side.
// Every place the pins could go is tried, and the nearest one in that direction wins: past the next
// pin, out of a connector at its edge, into the connector next to it. A whole connector's block
// steps past the next block as one. Returns true if anything changed.
function stepPins(c, ids, dir) {
  const block = pinBlock(c, ids);
  if (!block.length) return false;
  // Pins picked in several connectors (a whole group that spans them, say): each connector's share
  // steps on its own and stays in its connector, so the group moves up or down in each of them.
  const parts = new Map();
  for (const p of block) { const k = `${p.side}|${p.conn || ''}`; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(p.id); }
  if (parts.size > 1) {
    let any = false;
    for (const part of parts.values()) any = stepWithin(c, part, dir) || any;
    return any;
  }
  // whole groups and sub-groups stay in their connector (REV-89), as pins on a linked LRU do
  const runs = wholeRuns(c, ids);
  // ... until it's at the connector's end, when the next step takes it out (REV-94)
  if (runs) return stepBlock(c, pinBlock(c, runs.ids), dir, runs.conn) || stepBlock(c, pinBlock(c, runs.ids), dir);
  return stepBlock(c, block, dir, typeof lruLocked === 'function' && lruLocked(c) ? block[0].conn || null : undefined);
}
// Step pins that share a connector (or none) one place, keeping them in it.
function stepWithin(c, ids, dir) {
  const block = pinBlock(c, ids), conn = block[0].conn || null;
  return stepBlock(c, block, dir, conn);
}
// One step for a block of pins on one side; `keep` (a connector id, or null for none) holds the
// block in that connector instead of letting it step in or out.
function stepBlock(c, block, dir, keep) {
  const before = pinOrder(c);
  const side = block[0].side; // pins picked on both sides gather on the first one's side
  const lay = boxLayout(c), edge = dir < 0 ? block[0] : block[block.length - 1];
  const from = lay.rows.get(edge.id) ?? edge.row;
  const list = sidePins(c, side).filter((p) => !block.includes(p));
  const whole = blockConn(block) && c.pins.every((p) => p.conn !== block[0].conn || block.includes(p) || p.side !== side);
  const at0 = (() => { const i = list.findIndex((p) => p.row > block[0].row); return i < 0 ? list.length : i; })();
  let best = null;
  for (let at = 0; at <= list.length; at++) {
    const conns = keep !== undefined ? [keep] : whole ? [block[0].conn] : new Set([null, list[at - 1]?.conn || null, list[at]?.conn || null]);
    for (const conn of conns) {
      const trial = trialPlace(c, block, side, at, conn);
      if (!trial || pinOrder(trial) === before) continue;
      const r = boxLayout(trial).rows.get(edge.id);
      if (r == null || (r - from) * dir <= 0) continue;
      // nearest first; for the same row, the place nearest where the pins are now
      const d = Math.abs(r - from) * 1000 + Math.abs(at - at0);
      if (!best || d < best.d) best = { d, at, conn };
    }
  }
  if (!best) return false;
  placeBlock(c, block, side, best.at, best.conn);
  return pinOrder(c) !== before;
}

// Move pins `ids` to the other side of the box ('L' or 'R'), as near level with where they are now
// as fits. Each pin stays in its connector (it's still on the same plug): moving some of a
// connector's pins across splits the connector, with a block of it on each side; moving them into
// the connector's block already on that side, they join it. Pins in no connector stay in none.
function sidePinsTo(c, ids, side) {
  const moving = pinBlock(c, ids).filter((p) => p.side !== side);
  if (!moving.length) return false;
  const before = pinOrder(c);
  const lay = boxLayout(c);
  const parts = new Map();
  for (const p of moving) { const k = p.conn || ''; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(p); }
  for (const part of parts.values()) {
    const conn = part[0].conn || null, y = lay.rows.get(part[0].id) ?? part[0].row;
    const list = sidePins(c, side).filter((p) => !part.includes(p));
    let best = null;
    for (let at = 0; at <= list.length; at++) {
      const trial = trialPlace(c, part, side, at, conn);
      if (!trial) continue;
      const r = boxLayout(trial).rows.get(part[0].id);
      const d = r == null ? 1e6 + at : Math.abs(r - y); // a hidden pin just goes first place it fits
      if (!best || d < best.d) best = { d, at };
    }
    if (best) placeBlock(c, part, side, best.at, conn);
  }
  return pinOrder(c) !== before;
}

// Move a connector's block on side `from` to display row `y` on `side`, between blocks (never into
// another connector). Moved onto the side holding the connector's other block, the two become one
// again.
function dropConn(c, cid, from, side, y) {
  const before = pinOrder(c);
  const block = sidePins(c, from).filter((p) => p.conn === cid);
  if (!block.length) return false;
  // Onto the side holding the connector's other half, the halves join only when dropped on that
  // half's outline; anywhere else on that side this half stays where it is.
  if (side !== from) {
    const other = boxLayout(c).heads.find((h) => h.conn === cid && h.side === side);
    if (other && !(y >= other.row - 0.5 && y <= other.last + 0.5)) return false;
  }
  // every place between blocks is tried, and the one that draws the connector's header nearest row
  // `y` wins (REV-90: the connector follows the pointer while it's dragged)
  const ids = new Set(block.map((p) => p.id));
  const list = sidePins(c, side).filter((p) => !ids.has(p.id));
  let best = null;
  for (let i = 0; i <= list.length; i++) {
    if (i > 0 && i < list.length && list[i].conn && list[i].conn === list[i - 1].conn) continue; // inside another connector
    const t = JSON.parse(JSON.stringify(c));
    insertPins(t, sidePins(t, side).filter((p) => !ids.has(p.id)), i, pinBlock(t, [...ids]), side);
    const h = boxLayout(t).heads.find((x) => x.conn === cid && x.side === side);
    const d = h ? Math.abs(h.row - y) : 1e9;
    if (!best || d < best.d) best = { d, i };
  }
  insertPins(c, list, best ? best.i : list.length, block, side);
  return pinOrder(c) !== before;
}

// What a list of names starts with, trimmed at a separator (P1001-1, P1001-2 -> P1001), or ''.
function sharedStart(names) {
  names = names.filter(Boolean);
  if (!names.length) return '';
  let pre = names[0];
  for (const l of names) while (!l.startsWith(pre)) pre = pre.slice(0, -1);
  pre = pre.replace(/[-_.:\s]+$/, '');
  return pre && names.some((l) => l !== pre) ? pre : '';
}
// A starting name for a new connector: what its pin names share.
const suggestConnName = (pins) => sharedStart(pins.map((p) => p.label || '')) || 'CONN';
// A starting name for a new group: the whole words its pins' functions start with
// (RS-232 IN 1, RS-232 OUT 1 -> RS-232).
function suggestGroupName(pins) {
  const words = pins.map((p) => (p.func || '').trim().split(/\s+/)).filter((w) => w[0]);
  if (words.length < 2) return 'GROUP';
  let n = 0;
  while (words.every((w) => w.length > n && w[n] === words[0][n])) n++;
  return words[0].slice(0, n).join(' ') || 'GROUP';
}
// Make the given pins a new connector, placed after the box's other connectors on the first pin's
// side (so pins in no connector stay below them). Returns the new connector.
function connectPins(c, pinIds) {
  const picked = pinBlock(c, pinIds);
  if (!picked.length) return null;
  const side = picked[0].side;
  const g = { id: `k${uid()}`, name: suggestConnName(picked) };
  c.conns = [...(c.conns || []), g];
  for (const p of picked) p.conn = g.id;
  const rest = sidePins(c, side).filter((p) => !picked.includes(p));
  let at = 0;
  rest.forEach((p, i) => { if (p.conn) at = i + 1; }); // just below the last existing connector
  insertPins(c, rest, at, picked, side);
  return g;
}
// Take a connector away: the pins stay where they are (and keep their groups).
function removeConn(c, cid) {
  for (const p of c.pins) if (p.conn === cid) delete p.conn;
  packBox(c);
}
// Make the given pins a new functional group. They stay in their connectors; in each, they gather
// where the first of them is. Returns the new group.
function groupPins(c, pinIds) {
  const picked = pinBlock(c, pinIds);
  if (!picked.length) return null;
  const g = { id: `g${uid()}`, name: suggestGroupName(picked), hidden: false };
  c.groups = [...(c.groups || []), g];
  for (const p of picked) { p.group = g.id; delete p.sub; }
  packBox(c);
  return g;
}
// The group the given pins all share, or null.
function sharedGroup(c, pinIds) {
  const picked = c.pins.filter((p) => pinIds.includes(p.id));
  return picked.length && picked.every((p) => p.group && p.group === picked[0].group) ? boxGroup(c, picked[0].group) : null;
}
// Make pins that share a group a sub-group inside it (one level deep: they leave any sub-group
// they were in). Returns the new sub-group.
function subgroupPins(c, pinIds) {
  const g = sharedGroup(c, pinIds);
  if (!g) return null;
  const picked = pinBlock(c, pinIds);
  const words = suggestGroupName(picked);
  const num = [...new Set(picked.map((p) => (p.func || '').match(/(\d+)\s*[A-Z]?$/i)?.[1]).filter(Boolean))];
  const name = num.length === 1 ? `${words === 'GROUP' ? 'Port' : words} ${num[0]}` : words === 'GROUP' ? `${g.name} ${(g.subs || []).length + 1}` : words;
  const s = { id: `s${uid()}`, name, hidden: false };
  g.subs = [...(g.subs || []), s];
  for (const p of picked) p.sub = s.id;
  packBox(c);
  return s;
}
// Ctrl+G by context (LRU-139): pins that already share one group become a sub-group in it (unless
// they are exactly one sub-group already); anything else becomes a new group. Returns
// { group } or { sub }, or null if nothing changed.
function groupByContext(c, pinIds) {
  const g = sharedGroup(c, pinIds);
  if (g) {
    const picked = c.pins.filter((p) => pinIds.includes(p.id));
    const s = picked[0].sub;
    if (s && picked.every((p) => p.sub === s) && c.pins.filter((p) => p.sub === s).length === picked.length) return null;
    const sub = subgroupPins(c, pinIds);
    return sub ? { sub, group: g } : null;
  }
  const group = groupPins(c, pinIds);
  return group ? { group } : null;
}
// Take pins out of their groups (a group left with no pins goes).
function ungroupPins(c, pinIds) {
  for (const p of c.pins) if (pinIds.includes(p.id)) { delete p.group; delete p.sub; }
  packBox(c);
}
// Ctrl+Shift+G: one level out. Pins in a sub-group leave it (staying in the group); otherwise they
// leave their group. Returns true if anything changed.
function ungroupOneLevel(c, pinIds) {
  const picked = c.pins.filter((p) => pinIds.includes(p.id));
  if (picked.some((p) => p.sub)) { for (const p of picked) delete p.sub; packBox(c); return true; }
  if (!picked.some((p) => p.group)) return false;
  ungroupPins(c, pinIds);
  return true;
}
// Delete a group: its pins stay, ungrouped.
function removeGroup(c, gid) {
  for (const p of c.pins) if (p.group === gid) { delete p.group; delete p.sub; }
  packBox(c);
}
// Delete a sub-group: its pins stay in the group.
function removeSub(c, sid) {
  for (const p of c.pins) if (p.sub === sid) delete p.sub;
  packBox(c);
}
// Link the pins (in drawn order) as `kind`. A shield's drain is the picked pin whose signal type is
// shield, or whose function says SHIELD, SHLD or DRAIN, else the last one. Returns the link or null.
function linkPins(c, kind, pinIds) {
  const k = LINK_KINDS[kind], picked = pinBlock(c, pinIds);
  if (!k) return null;
  let pins = picked.map((p) => p.id), shield;
  if (kind === 'shield') {
    const d = picked.find((p) => p.sig === 'shield') || picked.find((p) => /SHIELD|SHLD|DRAIN/i.test(p.func || '')) || picked.at(-1);
    shield = d?.id;
    pins = pins.filter((id) => id !== shield);
  }
  if (pins.length < k.min || pins.length > k.max || (kind === 'shield' && !shield)) return null;
  // a pin is in at most one link of each kind: links of this kind give up the pins it takes, and
  // one left too short to be a link, or whose drain it takes, goes (REV-86)
  const taken = new Set([...pins, ...(shield ? [shield] : [])]);
  c.links = (c.links || []).map((l) => (l.kind === kind ? { ...l, pins: l.pins.filter((id) => !taken.has(id)) } : l))
    .filter((l) => l.kind !== kind || (l.pins.length >= k.min && !(l.shield && taken.has(l.shield))));
  const l = { id: `l${uid()}`, kind, pins };
  if (kind === 'shield') { l.shield = shield; l.end = ''; }
  c.links.push(l);
  packBox(c);
  return l;
}
// The link of this kind whose pins (and drain) are exactly these pins, if any: its Link button
// shows pressed, and a click unlinks it (REV-86).
function exactLink(c, kind, pinIds) {
  const ids = new Set(pinIds);
  return (c.links || []).find((l) => {
    if (l.kind !== kind) return false;
    const all = [...l.pins, ...(l.shield ? [l.shield] : [])];
    return all.length === ids.size && all.every((id) => ids.has(id));
  }) || null;
}
const pinLinks = (c, pid) => (c.links || []).filter((l) => l.pins.includes(pid) || l.shield === pid);
// Format 2 boxes (document version 4): a pin's "color" is the color of its flying lead: "lead".
function migrateBox5(c) {
  for (const p of c.pins || []) if (p.color != null) { if (p.color) p.lead = p.color; delete p.color; }
}
// Older documents had only connectors, kept as c.groups / pin.group with a per-connector
// "hide unused": they become c.conns / pin.conn, and any "hide unused" the box-wide one.
function migrateBox(c) {
  if (!Array.isArray(c.groups) || c.conns) return;
  c.conns = c.groups.map((g) => ({ id: g.id, name: g.name }));
  if (c.groups.some((g) => g.hideUnused)) c.hideUnused = true;
  c.groups = [];
  for (const p of c.pins || []) if (p.group) { p.conn = p.group; delete p.group; }
}

// ---------- joints: parts attached pin to pin ----------
// Two parts are joined where a pin of one sits on a pin of the other. Nothing is stored: the joint
// is the shared grid point, so moving the parts apart is all it takes to undo it.
const spotKey = (p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
// Every component pin, by position: key -> [{ c, pin, w }].
function pinSpots() {
  const m = new Map();
  for (const c of state.doc.comps) {
    const sym = symbolFor(c);
    for (const p of sym.pins) {
      const w = xf(c, sym, p.x, p.y), k = spotKey(w);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push({ c, pin: p.id, w });
    }
  }
  return m;
}
// The parts joined directly to c.
function jointsOf(c, spots = pinSpots()) {
  const out = new Set(), sym = symbolFor(c);
  for (const p of sym.pins) {
    for (const o of spots.get(spotKey(xf(c, sym, p.x, p.y))) || []) if (o.c !== c) out.add(o.c);
  }
  return out;
}
// Which connection points are connected: a Map "compId:pinId" -> true/false for every pin of every
// part. A splice is connected once two or more things meet at it, a terminal once anything does, any
// other pin once a wire or another part's pin is on it.
// While something is being dragged the drawing and the inspector use the status from the moment the
// drag started (state.drag.conn): nothing connects or disconnects until it's dropped. A point the
// drag made (a wire end pulled off its pin) isn't in that copy, so it shows as unconnected.
function connectionStatus() {
  const doc = state.doc, out = new Map(), spots = pinSpots(), counts = new Map();
  for (const w of doc.wires) for (const r of [w.a, w.b]) { const k = `${r.c}:${r.p}`; counts.set(k, (counts.get(k) || 0) + 1); }
  const othersAt = (c, p) => (spots.get(spotKey(p)) || []).filter((o) => o.c !== c).length;
  for (const c of doc.comps) {
    const sym = symbolFor(c);
    if (isPointish(c)) {
      // a wire's two free ends lying on one spot aren't connected to each other (REV-44)
      const sameWire = (o) => isFreePoint(c) && isFreePoint(o.c) && doc.wires.some((w) => (w.a.c === c.id && w.b.c === o.c.id) || (w.b.c === c.id && w.a.c === o.c.id));
      const others = (spots.get(spotKey(xf(c, sym, 0, 0))) || []).filter((o) => o.c !== c && !sameWire(o)).length;
      const n = (counts.get(`${c.id}:1`) || 0) + (c.host ? 1 : 0) + others;
      out.set(`${c.id}:1`, kindOf(c) === 'terminal' ? n >= 1 : n >= 2);
    } else {
      for (const p of sym.pins) out.set(`${c.id}:${p.id}`, othersAt(c, xf(c, sym, p.x, p.y)) > 0 || counts.has(`${c.id}:${p.id}`));
    }
  }
  return out;
}
const liveConnections = () => state.drag?.conn || connectionStatus();

// Everything attached to the given parts, through any chain of joints (the parts included).
function attachedCluster(comps, spots = pinSpots()) {
  const seen = new Set(comps), queue = [...comps];
  while (queue.length) for (const o of jointsOf(queue.pop(), spots)) if (!seen.has(o)) { seen.add(o); queue.push(o); }
  return seen;
}
// Step a part one grid off everything it's joined to (the first direction that frees all its pins).
function detachComp(c) {
  const spots = pinSpots();
  if (!jointsOf(c, spots).size) return false;
  const x = c.x, y = c.y;
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [2, 0]]) {
    c.x = x + dx; c.y = y + dy;
    const others = new Map([...spots].map(([k, v]) => [k, v.filter((o) => o.c !== c)]));
    if (!jointsOf(c, others).size) return true;
  }
  c.x = x; c.y = y;
  return false;
}

// ---------- document operations ----------
function addComp(seq, x, y, extra = {}) {
  const c = { id: uid(), seq, x, y, rot: 0, mir: false, label: '', pinLabels: {}, ...extra };
  if (resolveSeq(seq).kind === 'box' && !c.pins) c.pins = [];
  state.doc.comps.push(c);
  reindex();
  return c;
}
function addWire(a, b, pts = [], extra = {}) {
  const w = { id: uid(), a, b, pts, label: '', labelSeg: 0, labelT: 0.5, color: null, tracer: null, ...extra };
  state.doc.wires.push(w);
  return w;
}
function removeCp(wire, i) {
  if (wire.pts[i]?.splice && getComp(wire.pts[i].splice)) return; // it holds a splice
  const j = ptPathIndex(wire, i);
  if (condLayout(wire) && i < legSplit(wire)) wire.mid = legSplit(wire) - 1;
  wire.pts.splice(i, 1);
  if (wire.labelSeg >= j) wire.labelSeg--;
}
// Nodes that land on top of each other become one: a wire's bend point on the point before or after
// it along the wire (another bend, a cable's band end, the wire's own end) is removed, and so is a
// cable route point on its neighbour (a cable keeps its two). A bend holding a splice stays; the
// point on it goes instead. Returns true if anything was removed.
function collapseNodes() {
  let any = false;
  for (const w of state.doc.wires) {
    for (let again = true; again;) {
      again = false;
      const path = wirePath(w);
      if (path.length < 2) break;
      for (let i = 0; i < w.pts.length; i++) {
        const j = ptPathIndex(w, i), p = path[j];
        const near = [path[j - 1], path[j + 1]].filter(Boolean);
        if (!near.some((q) => eqP(q, p))) continue;
        // a splice's point stays: drop a plain neighbouring bend instead (the loop comes back to it)
        if (p.splice && getComp(p.splice)) continue;
        removeCp(w, i);
        any = again = true;
        break;
      }
    }
  }
  for (const cb of state.doc.cables) {
    for (let i = cb.pts.length - 1; i > 0 && cb.pts.length > MIN_ROUTE_PTS; i--) {
      if (eqP(cb.pts[i], cb.pts[i - 1])) { removeRoutePt(cb, i); any = true; }
    }
  }
  if (any) for (const [k, it] of state.sel) if (it.t === 'cp' || it.t === 'tp') state.sel.delete(k);
  if (seatLooseEnds()) any = true; // and wire ends dropped on a point join it (REV-40)
  return any;
}
// Remove auto-created splices that nothing connects to any more, and tidy cables:
// renumber their conductors, and drop cables (and their shield wires) left with none.
function cleanupNodes() {
  const doc = state.doc;
  for (const cb of [...doc.cables]) {
    const ms = cableMembers(cb);
    ms.forEach((w, i) => { w.ci = i; });
    if (!ms.length) {
      removeShieldWires(cb);
      doc.cables = doc.cables.filter((c) => c !== cb);
    }
  }
  doc.wires = doc.wires.filter((w) => w.cable == null || getCable(w.cable));
  // a conductor's own shield (REV-3): left alone in its cable, it becomes the cable's shield (what's
  // wired to it stays on); off a cable, it goes. Wires on a shield that's gone go with it.
  for (const w of doc.wires) {
    if (!w.shield) continue;
    const cb = w.cable != null ? getCable(w.cable) : null;
    if (cb && isSolo(cb)) {
      cb.shield = true;
      for (const x of doc.wires) for (const e of ['a', 'b']) if (x[e].c === w.id && isShieldPin(x[e])) x[e] = { c: cb.id, p: x[e].p };
    }
    if (!cb || isSolo(cb)) delete w.shield;
  }
  doc.wires = doc.wires.filter((w) => ![w.a, w.b].some((r) => isShieldPin(r) && !shieldOn(r)));
  const used = new Set();
  for (const w of doc.wires) { used.add(w.a.c); used.add(w.b.c); }
  const gone = doc.comps.filter((c) => c.auto && !used.has(c.id));
  doc.comps = doc.comps.filter((c) => !gone.includes(c));
  // A splice nothing connects to any more goes, and so does its point on the wire it was on, unless
  // that point is a real bend (the wire turns there).
  for (const s of gone) {
    const w = s.host != null && getWire(s.host);
    const i = w ? w.pts.findIndex((p) => p.splice === s.id) : -1;
    if (i < 0) continue;
    delete w.pts[i].splice;
    const path = wirePath(w), j = ptPathIndex(w, i), [a, p, b] = [path[j - 1], path[j], path[j + 1]];
    if (a && b && (b.x - a.x) * (p.y - a.y) === (b.y - a.y) * (p.x - a.x)) removeCp(w, i);
  }
  reindex();
}


// ---------- splices ----------
// Wiring onto a wire doesn't cut it: the wire gets a control point there, and a splice is attached
// to that point (point.splice = splice id, splice.host = wire id). The splice is the point's handle:
// they move together, and the point is hidden behind it. Deleting the splice leaves the point as a
// bend; a splice with no wire of its own left on it removes itself.
// Returns the ref new wires should attach to.
function spliceInto(w, seg, P) {
  if (eqP(pinWorld(w.a), P)) return w.a;
  if (eqP(pinWorld(w.b), P)) return w.b;
  let i = w.pts.findIndex((p) => eqP(p, P));
  if (i >= 0 && w.pts[i].splice && getComp(w.pts[i].splice)) return { c: w.pts[i].splice, p: '1' };
  if (i < 0) {
    const r = insertBend(w, seg, { x: P.x, y: P.y });
    if (!r || r.arr !== w.pts) return w.a; // not a plain stretch of wire (shouldn't happen: cables aren't spliced)
    i = r.i;
  }
  const n = addComp('N', P.x, P.y, { auto: true, host: w.id });
  w.pts[i].splice = n.id;
  return { c: n.id, p: '1' };
}
// Keep splices and their points in step: drop links to anything gone, and put each splice on its point.
function syncSplices() {
  const ids = new Set(state.doc.comps.map((c) => c.id));
  for (const w of state.doc.wires) for (const p of w.pts) if (p.splice && !ids.has(p.splice)) delete p.splice;
  for (const c of state.doc.comps) {
    if (!c.host) continue;
    const pt = getWire(c.host)?.pts.find((p) => p.splice === c.id);
    if (!pt) { delete c.host; continue; }
    c.x = pt.x; c.y = pt.y;
  }
}
// Wire ends on the matching refs come loose where they are, instead of being deleted with what they
// were on: ends at the same spot share one point, so wires that met there stay joined.
function loosenRefs(match) {
  const nodes = new Map();
  for (const w of state.doc.wires) {
    for (const end of ['a', 'b']) {
      const r = w[end];
      if (!match(r, w)) continue;
      const p = pinWorld(r);
      if (!p) continue;
      const P = { x: Math.round(p.x), y: Math.round(p.y) }, k = `${P.x},${P.y}`;
      if (!nodes.has(k)) nodes.set(k, addComp('N', P.x, P.y, { auto: true }));
      w[end] = { c: nodes.get(k).id, p: '1' };
    }
  }
  // a wire left with both ends on the same point and nowhere to go has nothing left to show
  state.doc.wires = state.doc.wires.filter((w) => !(w.a.c === w.b.c && w.a.p === w.b.p && !w.pts.length));
}

// Wire ends lying on a connection point without being on it (a part moved onto a free end, a free
// end moved onto a pin, or a drawing saved that way) are put on that point (REV-40): a pin first,
// then a splice, then another free point. Returns true if anything changed.
function seatLooseEnds() {
  const doc = state.doc;
  let any = false;
  for (const n of [...doc.comps]) {
    if (!isFreePoint(n) || !doc.comps.includes(n)) continue;
    const P = pinWorld({ c: n.id, p: '1' });
    const at = P ? (pinSpots().get(spotKey(P)) || []).filter((o) => o.c !== n && !symbolFor(o.c).pinMap.get(o.pin)?.blank) : [];
    if (!at.length) continue;
    const rank = (o) => (isFreePoint(o.c) ? 2 : o.c.host != null ? 1 : 0);
    const t = at.sort((x, y) => rank(x) - rank(y) || x.c.id - y.c.id)[0];
    if (isFreePoint(t.c) && t.c.id > n.id) continue; // two free points: the later one joins this one
    // never a wire to itself (REV-44): a wire with one end here and the other on the target stays apart
    if (doc.wires.some((w) => (w.a.c === n.id && w.b.c === t.c.id && w.b.p === t.pin) || (w.b.c === n.id && w.a.c === t.c.id && w.a.p === t.pin))) continue;
    for (const w of doc.wires) for (const e of ['a', 'b']) if (w[e].c === n.id) w[e] = { c: t.c.id, p: t.pin };
    any = true;
  }
  if (!any) return false;
  // a wire left with both ends on one point and no route between them has nothing left to show
  doc.wires = doc.wires.filter((w) => !(w.a.c === w.b.c && w.a.p === w.b.p && !w.pts.length));
  cleanupNodes();
  return true;
}

// Two wires whose ends meet on a free point, and nothing else does there, can be joined into one
// (REV-44). Not cable conductors or shielded wires: they run in a cable's route. Returns where they
// meet ({ ea, eb }: the end of each on that point), or null.
function joinPoint(A, B) {
  if (!A || !B || A === B || A.cable != null || B.cable != null) return null;
  for (const ea of ['a', 'b']) for (const eb of ['a', 'b']) {
    const r = A[ea], q = B[eb];
    if (isShieldPin(r) || r.c !== q.c || r.p !== q.p || !isFreePoint(getComp(r.c))) continue;
    const on = state.doc.wires.reduce((n, w) => n + (w.a.c === r.c) + (w.b.c === r.c), 0);
    if (on === 2) return { ea, eb };
  }
  return null;
}
// Join B onto A where they meet: A keeps its id, style and label and runs on along B's route; B goes.
// A wire never ends up connected to itself: if both its ends would land on one point (two wires
// joined into a loop), the second end gets a free point of its own there (REV-44).
function joinWires(A, B) {
  const j = joinPoint(A, B);
  if (!j) return false;
  const at = getComp(A[j.ea].c), P = { x: at.x, y: at.y };
  const aPts = j.ea === 'b' ? A.pts : [...A.pts].reverse(), aFar = A[j.ea === 'b' ? 'a' : 'b'];
  const bPts = j.eb === 'a' ? B.pts : [...B.pts].reverse(), bFar = B[j.eb === 'a' ? 'b' : 'a'];
  // the point where they met stays as a bend, unless the wire runs straight through it
  const before = aPts.length ? aPts[aPts.length - 1] : pinWorld(aFar), after = bPts.length ? bPts[0] : pinWorld(bFar);
  const straight = before && after && (after.x - before.x) * (P.y - before.y) === (after.y - before.y) * (P.x - before.x);
  A.a = { ...aFar };
  A.pts = [...aPts, ...(straight ? [] : [P]), ...bPts];
  A.b = { ...bFar };
  if (A.b.c === A.a.c && A.b.p === A.a.p) {
    const p = pinWorld(A.a);
    A.b = { c: addComp('N', p.x, p.y, { auto: true }).id, p: '1' };
  }
  A.labelSeg = 0; A.labelT = 0.5;
  delete A.mid;
  for (const c of state.doc.comps) if (c.host === B.id) c.host = A.id; // splices on B now sit on A
  state.doc.wires = state.doc.wires.filter((w) => w !== B);
  cleanupNodes();
  collapseNodes();
  return true;
}
// Would putting ref r on wire w's `end` connect the wire to itself?
const selfJoin = (w, end, r) => { const o = w[end === 'a' ? 'b' : 'a']; return !!r && o.c === r.c && o.p === r.p; };

// ---------- history ----------
// Undo steps are whole-document JSON snapshots. An edit either calls checkpoint() before changing
// anything, or (when it may turn out to change nothing) takes a snapshot() first and hands it to
// pushUndo / pushUndoIfChanged once it knows. A step that also changed something outside the
// document (a template saved to My templates) carries `fx`: { undo(), redo() }, run after the
// document is put back.
const undoStack = [], redoStack = [];
const snapshot = () => JSON.stringify(state.doc);
function pushUndo(snap, fx = null) {
  undoStack.push({ snap, fx });
  if (undoStack.length > 300) undoStack.shift();
  redoStack.length = 0;
}
function pushUndoIfChanged(snap) { if (snapshot() !== snap) pushUndo(snap); }
const checkpoint = () => pushUndo(snapshot());
// One undoable edit: checkpoint, make the change, then redraw and autosave.
function change(fn) { checkpoint(); fn(); touch(); }
// Put the document back to a snapshot without touching history (an edit abandoned part way).
function revertTo(snap) { state.doc = JSON.parse(snap); reindex(); }
function restore(json) {
  revertTo(json);
  state.sel.clear();
  state.wire = null;
  state.cableDraft = null;
  touch();
}
function undo() {
  if (!undoStack.length) return;
  const e = undoStack.pop();
  redoStack.push({ snap: snapshot(), fx: e.fx });
  restore(e.snap);
  e.fx?.undo();
}
function redo() {
  if (!redoStack.length) return;
  const e = redoStack.pop();
  undoStack.push({ snap: snapshot(), fx: e.fx });
  restore(e.snap);
  e.fx?.redo();
}
function resetHistory() { undoStack.length = 0; redoStack.length = 0; }
const canUndo = () => undoStack.length > 0;
const canRedo = () => redoStack.length > 0;

// ---------- persistence ----------
const AUTOSAVE_KEY = 'wireable.autosave.v1';
function autosave() {
  if (typeof projectAutosave === 'function' && projectAutosave()) return; // projects.js: an open project saves to IndexedDB instead
  try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ fileName: state.fileName, doc: state.doc })); } catch { /* storage full or blocked */ }
}
function loadAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (data?.doc?.app !== 'wireable') return false;
    adoptDoc(data.doc);
    state.fileName = data.fileName || 'Untitled';
    return true;
  } catch { return false; }
}
// Make a loaded document (a file, a demo, the autosave) the current one.
function adoptDoc(doc) {
  state.doc = normalizeDoc(doc);
  reindex();
  upgradeCables();
  seatLooseEnds(); // ends saved lying on a pin are put on it (REV-40)
}
function loadDoc(doc, fileName) {
  if (doc?.app !== 'wireable' || !Array.isArray(doc.comps) || !Array.isArray(doc.wires)) throw new Error('Not a Wireable file');
  if (typeof viewsBeforeLoad === 'function') viewsBeforeLoad(); // views.js: back to the master before it is replaced
  if (typeof projectBeforeLoad === 'function') projectBeforeLoad(); // projects.js: save and close an open project first
  adoptDoc(doc);
  state.fileName = fileName || 'Untitled';
  state.sel.clear();
  state.wire = null;
  resetHistory();
  touch();
  state.dirty = false;
  emit();
}
const serialize = () => JSON.stringify(masterDoc(), null, 1);

// ---------- files ----------
async function fetchJson(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: ${r.statusText}`);
  return r.json();
}
function downloadBlob(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const download = (name, text, type) => downloadBlob(name, new Blob([text], { type }));
