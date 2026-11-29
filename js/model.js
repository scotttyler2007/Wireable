// Document model, geometry, history and persistence.
import { G, buildSymbol, buildBox } from './symbols.js';
import { resolveSeq } from './catalog.js';

export function newDoc() {
  return { app: 'wireable', version: 1, comps: [], wires: [], nextId: 1 };
}

export const state = {
  doc: newDoc(),
  view: { zoom: 1, px: 160, py: 140 },
  tool: 'select', // select | place | wire
  place: { seq: '', committed: false, rot: 0, mir: false },
  wire: null, // wire being drawn: { start: spec, pts: [] }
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
export const subscribe = (f) => subs.push(f);
export const emit = () => subs.forEach((f) => f());
let raf = 0;
export function invalidate() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; state.renderer && state.renderer(); });
}

let compIndex = new Map();
let symCache = new Map();
export function reindex() {
  compIndex = new Map(state.doc.comps.map((c) => [c.id, c]));
  symCache = new Map();
}
export const getComp = (id) => compIndex.get(id);
export const getWire = (id) => state.doc.wires.find((w) => w.id === id);
export const uid = () => state.doc.nextId++;
export const kindOf = (comp) => resolveSeq(comp.seq)?.kind;
export const isPointish = (comp) => { const k = kindOf(comp); return k === 'node' || k === 'terminal'; };

let saveTimer = 0;
export function touch() {
  reindex();
  state.dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosave, 400);
  emit();
  invalidate();
}

// ---------- symbols & transforms ----------
export function symbolFor(comp) {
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
export function xf(comp, sym, lx, ly) {
  let x = lx - sym.center.x, y = ly - sym.center.y;
  if (comp.mir) x = -x;
  for (let i = 0; i < (comp.rot || 0); i++) { const t = x; x = -y; y = t; }
  return { x: comp.x + x, y: comp.y + y };
}
export function invXf(comp, sym, wx, wy) {
  let x = wx - comp.x, y = wy - comp.y;
  for (let i = 0; i < (comp.rot || 0); i++) { const t = x; x = y; y = -t; }
  if (comp.mir) x = -x;
  return { x: x + sym.center.x, y: y + sym.center.y };
}
export function worldBounds(comp) {
  const sym = symbolFor(comp), b = sym.bounds;
  const pts = [xf(comp, sym, b.x0, b.y0), xf(comp, sym, b.x1, b.y1)];
  return {
    x0: Math.min(pts[0].x, pts[1].x), y0: Math.min(pts[0].y, pts[1].y),
    x1: Math.max(pts[0].x, pts[1].x), y1: Math.max(pts[0].y, pts[1].y),
  };
}
export function pinWorld(ref) {
  const comp = getComp(ref.c);
  if (!comp) return null;
  const sym = symbolFor(comp);
  const p = sym.pinMap.get(ref.p);
  return p ? xf(comp, sym, p.x, p.y) : null;
}
export function wirePath(w) {
  const a = pinWorld(w.a), b = pinWorld(w.b);
  if (!a || !b) return [];
  return [a, ...w.pts, b];
}
export function contentBounds() {
  const { comps, wires } = state.doc;
  if (!comps.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const c of comps) { const b = worldBounds(c); add(b.x0, b.y0); add(b.x1, b.y1); }
  for (const w of wires) for (const p of w.pts) add(p.x, p.y);
  return { x0, y0, x1, y1 };
}

// ---------- document operations ----------
export function addComp(seq, x, y, extra = {}) {
  const c = { id: uid(), seq, x, y, rot: 0, mir: false, label: '', pinLabels: {}, ...extra };
  if (resolveSeq(seq).kind === 'box' && !c.pins) c.pins = [];
  state.doc.comps.push(c);
  reindex();
  return c;
}
export function addWire(a, b, pts = [], extra = {}) {
  const w = { id: uid(), a, b, pts, label: '', labelSeg: 0, labelT: 0.5, color: null, tracer: null, ...extra };
  state.doc.wires.push(w);
  return w;
}
export function removeCp(wire, i) {
  wire.pts.splice(i, 1);
  if (wire.labelSeg > i) wire.labelSeg--;
}
// Remove auto-created junction points that nothing connects to any more.
export function cleanupNodes() {
  const used = new Set();
  for (const w of state.doc.wires) { used.add(w.a.c); used.add(w.b.c); }
  state.doc.comps = state.doc.comps.filter((c) => !(c.auto && !used.has(c.id)));
  reindex();
}
const eqP = (a, b) => a && b && a.x === b.x && a.y === b.y;
export { eqP };

// Split a wire at grid point P on segment `seg`, joining both halves at a new junction.
// Returns the endpoint ref that new wires should attach to.
export function splitWire(w, seg, P) {
  if (eqP(pinWorld(w.a), P)) return w.a;
  if (eqP(pinWorld(w.b), P)) return w.b;
  const before = w.pts.slice(0, seg), after = w.pts.slice(seg);
  if (before.length && eqP(before[before.length - 1], P)) before.pop();
  if (after.length && eqP(after[0], P)) after.shift();
  const node = addComp('N', P.x, P.y, { auto: true });
  const ref = { c: node.id, p: '1' };
  const labelInFirst = w.labelSeg <= seg;
  const w2 = addWire(ref, w.b, after, {
    color: w.color, tracer: w.tracer,
    label: labelInFirst ? '' : w.label,
    labelSeg: labelInFirst ? 0 : Math.max(0, w.labelSeg - seg), labelT: w.labelT,
  });
  w.b = ref;
  w.pts = before;
  if (!labelInFirst) w.label = '';
  void w2;
  return ref;
}

// ---------- history ----------
const undoStack = [], redoStack = [];
export function pushUndo(snap) {
  undoStack.push(snap);
  if (undoStack.length > 300) undoStack.shift();
  redoStack.length = 0;
}
export const checkpoint = () => pushUndo(JSON.stringify(state.doc));
function restore(json) {
  state.doc = JSON.parse(json);
  state.sel.clear();
  state.wire = null;
  touch();
}
export function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(state.doc));
  restore(undoStack.pop());
}
export function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(state.doc));
  restore(redoStack.pop());
}
export function resetHistory() { undoStack.length = 0; redoStack.length = 0; }
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

// ---------- persistence ----------
const AUTOSAVE_KEY = 'wireable.autosave.v1';
function autosave() {
  try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ fileName: state.fileName, doc: state.doc })); } catch { /* storage full or blocked */ }
}
export function loadAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (data?.doc?.app !== 'wireable') return false;
    state.doc = data.doc;
    state.fileName = data.fileName || 'Untitled';
    reindex();
    return true;
  } catch { return false; }
}
export function loadDoc(doc, fileName) {
  if (doc?.app !== 'wireable' || !Array.isArray(doc.comps) || !Array.isArray(doc.wires)) throw new Error('Not a Wireable file');
  state.doc = doc;
  state.fileName = fileName || 'Untitled';
  state.sel.clear();
  state.wire = null;
  resetHistory();
  touch();
  state.dirty = false;
  emit();
}
export const serialize = () => JSON.stringify(state.doc, null, 1);
export { G };
