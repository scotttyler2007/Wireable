// Document model, geometry, history and persistence.

const DOC_VERSION = 2;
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
  for (const c of doc.comps) if (Array.isArray(c.pins)) packBox(c);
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
const getWire = (id) => state.doc.wires.find((w) => w.id === id);
const getCable = (id) => state.doc.cables.find((c) => c.id === id);
const uid = () => state.doc.nextId++;
const kindOf = (comp) => resolveSeq(comp.seq)?.kind;
const isPointish = (comp) => { const k = kindOf(comp); return k === 'node' || k === 'terminal'; };
const isShieldPin = (ref) => typeof ref.p === 'string' && ref.p.startsWith('shield:');

// ---------- selection queries ----------
// state.sel maps a key (c12, w7, p7:2, q3:0, b12:pin) to { t, id, ... }; see selKey in interact.js.
const selItems = () => [...state.sel.values()];
const isWireSel = (w) => state.sel.has(`w${w.id}`);
const isCompSel = (c) => state.sel.has(`c${c.id}`);
// Every conductor of the cable is selected (the whole cable is).
const isCableSel = (cb) => cableMembers(cb).every(isWireSel);

let saveTimer = 0;
function touch() {
  reindex();
  syncSplices();
  state.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosave, 400);
  emit();
  invalidate();
}

// ---------- symbols & transforms ----------
function symbolFor(comp) {
  let s = symCache.get(comp);
  if (s && s._seq === comp.seq) return s;
  const r = resolveSeq(comp.seq);
  s = r.kind === 'box' ? buildBox(comp) : buildSymbol(r.kind, r.params);
  s._seq = comp.seq;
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
function pinWorld(ref) {
  if (isShieldPin(ref)) {
    const cb = getCable(ref.c);
    return cb && cb.shield ? shieldPinPos(cb, ref.p.slice(7)) : null;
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
// The drawn width class: small (22 and thinner), medium (20 to 12, and no gauge set), large (10 and thicker).
function gaugeClass(g) {
  if (!g) return 'medium';
  const n = gaugeNum(g);
  return n > 20 ? 'small' : n > 10 ? 'medium' : 'large';
}
// Line widths (world px) for each class: a plain wire, a colored wire's dark casing and its color.
const WIRE_W = {
  small: { plain: 1.4, casing: 3.2, fill: 1.8 },
  medium: { plain: 2, casing: 4.4, fill: 2.6 },
  large: { plain: 3, casing: 6.4, fill: 4.4 },
};
// A wire's gauge: its own, else its cable's (a conductor follows its cable unless it sets one).
const wireGauge = (w) => w.gauge || (w.cable != null ? getCable(w.cable)?.gauge : null) || null;
const wireWidths = (w) => WIRE_W[gaugeClass(wireGauge(w))];
// A cable's band is twice the width of a colored wire of its gauge class.
const cableWidth = (cb) => (2 * WIRE_W[gaugeClass(cb.gauge)].casing) / G;
const CABLE_W_MED = (2 * WIRE_W.medium.casing) / G;

// ---------- label variables ----------
// A label may hold {name} variables, filled in from the thing it labels. Each belongs to a field
// in the inspector, whose title can be dragged into a label to insert it.
const colorText = (w) => [w.color, w.tracer].filter(Boolean).join('/');
const LABEL_VARS = {
  gauge: { title: 'Gauge', wire: (w) => (wireGauge(w) ? `${wireGauge(w)} AWG` : ''), cable: (cb) => (cb.gauge ? `${cb.gauge} AWG` : '') },
  color: { title: 'Color', wire: colorText },
  // every conductor counts, drain wires included
  conductors: { title: 'Conductors', cable: (cb) => `${cableMembers(cb).length}C` },
  shield: { title: 'Shield', wire: (w) => (w.cable != null && getCable(w.cable)?.shield && isSolo(getCable(w.cable)) ? 'SHLD' : ''), cable: (cb) => (cb.shield ? 'SHLD' : '') },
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
// Values a part carries besides its label, by kind. Each shows in the inspector as a number field
// with up/down arrows that step through `steps` (any value can be typed). Start: circuit protection.
const RATING_STEPS = [0.5, 1, 2, 3, 4, 5, 7.5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 100, 125, 150, 175, 200, 225, 250, 300, 350, 400];
const RATING = { key: 'rating', title: 'Rating', unit: 'A', steps: RATING_STEPS, from: 5 };
const PART_PARAMS = { fuse: [RATING], breaker: [RATING], fuselink: [RATING], limiter: [RATING] };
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

function newCable(pts, extra = {}) {
  const cb = { id: uid(), pts, label: '', labelSeg: 0, labelT: 0.5, shield: false, color: 'WHT', ...extra };
  state.doc.cables.push(cb);
  return cb;
}
function addCable(starts, ends, pts, extra = {}) {
  const cb = newCable(pts, extra);
  starts.forEach((a, i) => {
    const [color, tracer] = CABLE_COLORS[i % CABLE_COLORS.length];
    addWire(a, ends[i], [], { cable: cb.id, ci: i, color, tracer });
  });
  return cb;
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
  return { x0, y0, x1, y1 };
}

// ---------- black boxes ----------
// A box's pins are kept in an order on each side (pin.row = position in that side's list, 0..n-1).
// Pins can belong to a group (a connector): c.groups = [{ id, name, hideUnused }], pin.group = id.
// A group's pins are always consecutive and on one side. The drawn layout (boxLayout) adds a
// header row above each group and a blank row between a group and whatever comes next.
const sidePins = (c, side) => c.pins.filter((p) => p.side === side).sort((a, b) => a.row - b.row);
const boxGroup = (c, id) => (c.groups || []).find((g) => g.id === id);

// Tidy a box: drop empty or unknown groups, keep each group on one side with its pins together,
// and renumber rows.
function packBox(c) {
  c.groups = Array.isArray(c.groups) ? c.groups : [];
  const known = new Set(c.groups.map((g) => g.id));
  for (const p of c.pins) if (p.group && !known.has(p.group)) delete p.group;
  // a group lives on the side of its first pin
  const home = new Map();
  for (const side of ['L', 'R']) for (const p of sidePins(c, side)) if (p.group && !home.has(p.group)) home.set(p.group, side);
  for (const p of c.pins) if (p.group) p.side = home.get(p.group);
  for (const side of ['L', 'R']) {
    const order = [], placed = new Set();
    for (const p of sidePins(c, side)) {
      if (placed.has(p)) continue;
      const block = p.group ? sidePins(c, side).filter((q) => q.group === p.group) : [p];
      for (const q of block) { order.push(q); placed.add(q); }
    }
    order.forEach((p, i) => { p.row = i; });
  }
  const used = new Set(c.pins.map((p) => p.group).filter(Boolean));
  c.groups = c.groups.filter((g) => used.has(g.id));
}

// Pins with a wire on them (hidden pins in a group set to hide unused ones must stay visible).
function boxWiredPins(c) {
  const used = new Set();
  for (const w of state.doc.wires) for (const r of [w.a, w.b]) if (r.c === c.id) used.add(r.p);
  return used;
}
// Where everything goes on the drawn box. Returns:
//   rows: pin id -> display row (pins hidden by "hide unused" are absent)
//   heads: [{ group, side, row, last }] - header row and the group's last row (= row if no visible pins)
//   end: { L, R } - first free row after each side's last block (where the side's + goes)
//   used: { L, R } - rows the side's pins and headers take up (sizes the box)
//   lastIsGroup: { L, R }, hidden: group id -> number of hidden pins
function boxLayout(c) {
  const rows = new Map(), heads = [], end = {}, used = {}, lastIsGroup = {}, hidden = new Map();
  const wired = c.groups?.some((g) => g.hideUnused) ? boxWiredPins(c) : null;
  for (const side of ['L', 'R']) {
    let r = 0, prev = undefined, any = false, head = null;
    for (const p of sidePins(c, side)) {
      const g = p.group && boxGroup(c, p.group) ? p.group : null;
      if (g !== prev) {
        if (any && (g || prev)) r++; // a blank row on either side of a group
        if (g) { head = { group: g, side, row: r, last: r }; heads.push(head); r++; any = true; }
        prev = g;
      }
      if (g && boxGroup(c, g).hideUnused && !wired.has(p.id)) { hidden.set(g, (hidden.get(g) || 0) + 1); continue; }
      rows.set(p.id, r);
      if (g) head.last = r;
      r++; any = true;
    }
    lastIsGroup[side] = !!prev;
    used[side] = r;
    end[side] = r + (prev ? 1 : 0);
  }
  return { rows, heads, end, used, lastIsGroup, hidden };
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
// Where each block of `list` starts: an ungrouped pin, or a group's first pin. Returns that block's
// display row (a group's header row), or null for a pin inside a group.
function blockRow(list, lay, i) {
  const p = list[i];
  if (p.group && list.findIndex((q) => q.group === p.group) !== i) return null;
  return p.group ? lay.heads.find((h) => h.group === p.group)?.row : lay.rows.get(p.id);
}
// The pin layout, for telling whether a drop changed anything.
const pinOrder = (c) => JSON.stringify(c.pins.map((p) => [p.side, p.row, p.group || '']));

// Move a pin to display row `y` (grid units, may be fractional) on `side`: into the group whose
// outline that row falls in, or ungrouped otherwise. Returns true if anything changed.
function dropPin(c, pinId, side, y) {
  const pin = c.pins.find((p) => p.id === pinId);
  if (!pin) return false;
  const before = pinOrder(c);
  const rest = { ...c, pins: c.pins.filter((p) => p !== pin) };
  const lay = boxLayout(rest);
  const head = lay.heads.find((h) => h.side === side && y > h.row + 0.5 && y <= h.last + 1);
  const list = sidePins(rest, side);
  let at = list.length;
  if (head) {
    const members = list.filter((p) => p.group === head.group);
    const next = members.find((p) => lay.rows.has(p.id) && lay.rows.get(p.id) >= y);
    at = next ? list.indexOf(next) : list.indexOf(members[members.length - 1]) + 1;
  } else {
    // before the first block (an ungrouped pin, or a whole group from its header) below the pointer
    const i = list.findIndex((_, i) => { const ref = blockRow(list, lay, i); return ref != null && ref >= y; });
    if (i >= 0) at = i;
  }
  if (head) pin.group = head.group; else delete pin.group;
  insertPins(c, list, at, [pin], side);
  return pinOrder(c) !== before;
}

// Move a whole group to display row `y` on `side`, between blocks (never into another group).
function dropGroup(c, gid, side, y) {
  const before = pinOrder(c);
  const block = c.pins.filter((p) => p.group === gid).sort((a, b) => a.row - b.row);
  if (!block.length) return false;
  const rest = { ...c, pins: c.pins.filter((p) => p.group !== gid) };
  const lay = boxLayout(rest);
  const list = sidePins(rest, side);
  const i = list.findIndex((_, i) => { const ref = blockRow(list, lay, i); return ref != null && y < ref + 0.5; });
  insertPins(c, list, i >= 0 ? i : list.length, block, side);
  return pinOrder(c) !== before;
}

// A starting name for a new group: what its pin names share (P1001-1, P1001-2 -> P1001).
function suggestGroupName(pins) {
  const labels = pins.map((p) => p.label || '').filter(Boolean);
  if (labels.length) {
    let pre = labels[0];
    for (const l of labels) while (!l.startsWith(pre)) pre = pre.slice(0, -1);
    pre = pre.replace(/[-_.:\s]+$/, '');
    if (pre && labels.some((l) => l !== pre)) return pre;
  }
  return 'CONN';
}
// Group the given pins into a new connector, placed after the box's other groups on the first
// pin's side (so ungrouped pins stay below the groups). Returns the new group.
function groupPins(c, pinIds) {
  const picked = c.pins.filter((p) => pinIds.includes(p.id)).sort((a, b) => (a.side === b.side ? a.row - b.row : a.side === 'L' ? -1 : 1));
  if (!picked.length) return null;
  const side = picked[0].side;
  const g = { id: `g${uid()}`, name: suggestGroupName(picked), hideUnused: false };
  c.groups = [...(c.groups || []), g];
  for (const p of picked) p.group = g.id;
  const rest = sidePins(c, side).filter((p) => !picked.includes(p));
  let at = 0;
  rest.forEach((p, i) => { if (p.group) at = i + 1; }); // just below the last existing group
  insertPins(c, rest, at, picked, side);
  return g;
}
// Ungroup: the pins stay where they are, only the grouping goes.
function ungroup(c, gid) {
  for (const p of c.pins) if (p.group === gid) delete p.group;
  packBox(c);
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
  const used = new Set();
  for (const w of doc.wires) { used.add(w.a.c); used.add(w.b.c); }
  doc.comps = doc.comps.filter((c) => !(c.auto && !used.has(c.id)));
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
      if (!match(r)) continue;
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

// ---------- history ----------
// Undo steps are whole-document JSON snapshots. An edit either calls checkpoint() before changing
// anything, or (when it may turn out to change nothing) takes a snapshot() first and hands it to
// pushUndo / pushUndoIfChanged once it knows.
const undoStack = [], redoStack = [];
const snapshot = () => JSON.stringify(state.doc);
function pushUndo(snap) {
  undoStack.push(snap);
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
  redoStack.push(snapshot());
  restore(undoStack.pop());
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  restore(redoStack.pop());
}
function resetHistory() { undoStack.length = 0; redoStack.length = 0; }
const canUndo = () => undoStack.length > 0;
const canRedo = () => redoStack.length > 0;

// ---------- persistence ----------
const AUTOSAVE_KEY = 'wireable.autosave.v1';
function autosave() {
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
}
function loadDoc(doc, fileName) {
  if (doc?.app !== 'wireable' || !Array.isArray(doc.comps) || !Array.isArray(doc.wires)) throw new Error('Not a Wireable file');
  adoptDoc(doc);
  state.fileName = fileName || 'Untitled';
  state.sel.clear();
  state.wire = null;
  resetHistory();
  touch();
  state.dirty = false;
  emit();
}
const serialize = () => JSON.stringify(state.doc, null, 1);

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
