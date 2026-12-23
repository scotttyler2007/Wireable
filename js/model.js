// Document model, geometry, history and persistence.

const DOC_VERSION = 11;
function newDoc() {
  return { app: 'wireable', version: DOC_VERSION, comps: [], wires: [], cables: [], nextId: 1 };
}

// ---------- small geometry helpers ----------
const eqP = (a, b) => a && b && a.x === b.x && a.y === b.y;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const snapP = (w) => ({ x: Math.round(w.x), y: Math.round(w.y) });
// A polyline without consecutive repeated points.
// (a split's two ends always stay, even on top of each other: REV-326)
const uniquePts = (pts) => pts.filter((p, i) => i === 0 || isRefPt(p) || !eqP(p, pts[i - 1]));

// Bring older documents up to date and drop anything this version can't draw.
function normalizeDoc(doc) {
  const v = doc.version || 1;
  // an LRU's own configuration and job notes are gone (REV-240): configuration is a sub-group's now
  for (const c of doc.comps) { delete c.config; delete c.jobNotes; }
  for (const c of doc.comps) c.seq = migrateSeq(c.seq, v);
  // REV-373: a label's side is kept as the part has it unmirrored, and a turned part no longer puts
  // its label beside it by default: older drawings keep their labels where they were drawn
  if (v < 7) for (const c of doc.comps) {
    const sym = resolveSeq(c.seq) && symbolFor(c);
    if (!sym) continue;
    let s = ['N', 'E', 'S', 'W'].includes(c.labelPos) ? c.labelPos : !sym.labelAt && (c.rot || 0) % 2 === 1 && sym.pins.length > 1 ? 'E' : null;
    if (s && c.mir) s = { E: 'W', W: 'E', N: 'N', S: 'S' }[s];
    if (s) c.labelPos = s;
    if (c.mir && typeof c.labelAng === 'number') c.labelAng = ((((180 - c.labelAng) % 360) + 540) % 360) - 180;
  }
  // REV-394: the {rev} chip now puts in "Rev. A" itself; a "Rev." typed before it is dropped
  if (v < 8) for (const c of doc.comps) if (typeof c.text === 'string') c.text = c.text.replace(/\bRev\.?[ \t]*\{rev\}/gi, '{rev}');
  doc.cables = Array.isArray(doc.cables) ? doc.cables : [];
  const known = new Set(doc.comps.filter((c) => resolveSeq(c.seq)).map((c) => c.id));
  for (const cb of doc.cables) {
    known.add(cb.id); // shield ends are wireable
    cb.color = cb.color || 'WHT';
    const ms = doc.wires.filter((w) => w.cable === cb.id);
    // (not in a view, where a cable may show one of several conductors, REV-289)
    if (ms.length === 1 && cb.label && !(shownMaster && doc !== shownMaster)) { if (!ms[0].label) ms[0].label = cb.label; cb.label = ''; }
  }
  doc.comps = doc.comps.filter((c) => known.has(c.id));
  for (const w of doc.wires) if (w.shield) known.add(w.id); // so are a conductor's own shield's (REV-3)
  // a conductor's lead-A bend count can't be more than the bends it has (REV-229)
  for (const w of doc.wires) if (w.mid != null) w.mid = Math.max(0, Math.min(Array.isArray(w.pts) ? w.pts.length : 0, w.mid || 0));
  for (const c of doc.comps) {
    if (!Array.isArray(c.pins)) continue;
    if (v < 4) migrateBox(c);
    if (v < 5) migrateBox5(c);
    // blank "space" pins are gone (REV-217): a pin with no number, no function and no wire is dropped
    const wiredTo = new Set(doc.wires.flatMap((w) => [w.a, w.b]).filter((r) => r?.c === c.id).map((r) => r.p));
    c.pins = c.pins.filter((p) => String(p.label ?? '').trim() || String(p.func ?? '').trim() || wiredTo.has(p.id));
    packBox(c);
    if (c.mate && typeof mateSync === 'function') mateSync(c, doc);
    boxUpright(c); // REV-230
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
  raf = requestAnimationFrame(() => {
    raf = 0;
    // a re-route waiting on the edit just made goes in before this frame is drawn, so the broken
    // route is never seen (REV-354)
    if (rerouteTimer) { clearTimeout(rerouteTimer); rerouteTimer = 0; rerouteBroken(); }
    state.renderer && state.renderer();
  });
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
// Annotations: text labels, notes blocks and note flags (REV-148). They draw over everything, have
// no connection points and no labels of their own.
const isAnnot = (c) => { const k = kindOf(c); return k === 'text' || k === 'notes' || k === 'flag'; };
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
// Cables whose conductors are all selected as conductors, not as the cable (REV-278): a crossing
// box over their leads that misses the sheath, or Ctrl-clicks, one by one. Picking the cable itself
// (its band, a box over the sheath, Ctrl+A) or a fresh selection clears it.
const condOnly = new Set();
const isCableSel = (cb) => !condOnly.has(cb.id) && cableMembers(cb).every(isWireSel);

let saveTimer = 0;
// REV-380: saves wait for the page to be idle: a moment after the last change, with no drag on, when
// the browser has nothing else to do; and write only what changed since the last save
const SAVE_QUIET_MS = 1000;
function scheduleSave(delay = SAVE_QUIET_MS) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWhenIdle, delay);
}
function saveWhenIdle() {
  if (state.drag) { saveTimer = setTimeout(saveWhenIdle, SAVE_QUIET_MS); return; } // an action still on
  const run = () => { if (state.drag) { scheduleSave(); return; } saveTimer = 0; autosave(); };
  if (typeof requestIdleCallback === 'function') { saveTimer = -1; requestIdleCallback(run, { timeout: 2000 }); } else run();
}
// a save still waiting is made now (the page is being left or hidden)
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = 0;
  autosave();
}
addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
// An LRU doesn't turn or mirror: only parts whose symbol is rotatable do (a plug and receptacle pair
// does). A box mirrored or turned anyway, by a file or a script, draws its pin functions over its
// leaders and takes the arrow keys backwards, so it becomes the same box with its sides swapped,
// upright (REV-230). Returns whether it changed.
function boxUpright(c) {
  if (!Array.isArray(c?.pins) || c.mate || kindOf(c) !== 'box' || (!c.mir && !c.rot)) return false;
  const swap = !!c.mir !== (((c.rot || 0) % 4 + 4) % 4 === 2);
  delete c.mir; delete c.rot;
  if (swap) {
    for (const p of c.pins) p.side = p.side === 'L' ? 'R' : 'L';
    if (c.gaps) c.gaps = Object.fromEntries(Object.entries(c.gaps).map(([k, n]) => [k.replace(/:([LR])$/, (m, s) => (s === 'L' ? ':R' : ':L')), n]));
    slotsSwapSides(c);
    packBox(c);
  }
  return true;
}

function touch() {
  lockKeep(); // REV-403: a locked part's change is put back, however it was made
  liveRestore(); // a drag's live re-routes come off: the drag's own result is worked on (REV-354)
  reindex();
  for (const c of state.doc.comps) boxUpright(c); // before the pins' bends are carried: REV-230
  if (typeof matesSync === 'function') matesSync(); // plug and receptacle halves kept in step (REV-226)
  syncHiddenPins(); // REV-151: old hide settings become the list; a wired pin leaves it
  slotsStay(); // blank rows keep their place when what's around them is reordered (REV-264, REV-320)
  carryPinNodes();
  syncSplices();
  // REV-382: bend points on top of each other become one, however they got there (not mid-drag: a
  // dragged bend may pass over another)
  if (!state.drag) collapseNodes(false);
  if (typeof viewsAfterTouch === 'function') viewsAfterTouch(); // views.js: a view's edits go to its layout or the master
  // a move that broke a route: re-routed as its own undo step (REV-352); while a drag is on, shown
  // re-routed at once, and put back to the drag's own result before the next step (REV-354)
  if (state.drag) rerouteBroken(); else scheduleReroute();
  lockSettle();
  state.dirty = true;
  scheduleSave();
  emit();
  invalidate();
}

// ---------- locked parts (REV-403) ----------
// A part's lock (c.locked) is one state: the part keeps its place and everything it says, and the
// app never moves it either; it can still be picked, inspected, wired to and duplicated. Each drawing
// has its own locks (a view keeps them in its layout, views.js). Pins, wires and splices don't lock.
// The main ways of changing a part check the lock first (moves, turns, deletes, pin moves, grounds
// following); anything else that changes a locked part is put back by lockKeep() at the start of
// touch(), from the copy lockSettle() kept at the end of the touch before. Changes touch() makes
// itself (an LRU kept upright and the like) are part of the settled copy, so they stay.
const isLocked = (c) => !!c?.locked;
const canLock = (c) => !!c && c.id >= 0 && kindOf(c) !== 'node' && !isFreePoint(c);
// what a lock leaves free: the tables' primary LRU is a choice of view, not a change to the part
const lockJson = (c) => JSON.stringify(c, (k, v) => (k === 'primary' ? undefined : v));
let lockSeen = { doc: null, map: new Map() };
function lockSettle() {
  lockSeen = { doc: state.doc, map: new Map(state.doc.comps.filter(isLocked).map((c) => [c.id, lockJson(c)])) };
}
function lockKeep() {
  const doc = state.doc;
  if (lockSeen.doc !== doc) return; // a drawing loaded, undone or switched to: nothing to compare
  let kept = 0;
  for (const [id, json] of lockSeen.map) {
    const i = doc.comps.findIndex((c) => c.id === id);
    if (i < 0) { doc.comps.push(JSON.parse(json)); kept++; continue; }
    const c = doc.comps[i];
    if (!c.locked || lockJson(c) === json) continue; // unlocked, or unchanged
    const back = JSON.parse(json);
    if (c.primary) back.primary = c.primary;
    doc.comps[i] = back; kept++;
  }
  if (kept) lockNotice();
}
let lockNoticeAt = 0;
function lockNotice(text = 'Locked parts stay as they are. Unlock with Ctrl+L.') {
  if (Date.now() - lockNoticeAt < 2500) return;
  lockNoticeAt = Date.now();
  if (typeof notify === 'function') notify(text);
}

// ---------- the slot array (REV-320) ----------
// Each side of an LRU box is one array of slots, top to bottom, c.slots = { L: [...], R: [...] }:
//   'k|<conn>' a connector's run ('k|' for pins in none), drawn as its header row, with a blank row
//              above it when anything is drawn above
//   'g|<group>' a group's run inside it ('g|' for pins in no group), drawn as the blank row above the
//              group's name (none for the first group drawn in a connector: its name sits on the
//              row above its pins)
//   'p|<pin>|<sub>' a pin (a hidden one takes no row, and rides with the slot above it)
//   '_' a blank row.
// The pins' order (p.side, p.row) and what each belongs to stay the source of truth for everything
// else; the array adds where the blank rows are. A plain move only ever trades places with blank
// rows (slotMove), so nothing is reordered or changes what it belongs to; anything that does reorder
// or re-home pins (Shift, Ctrl, a template, a new pin) leaves the array to slotsOf, which keeps each
// blank row where it was among its neighbours. Plug and jack pairs keep their own (REV-253).
const SPACE = '_';
const slotKind = (t) => t[0];
const slotId = (t) => t.split('|')[1];
// The side's slots with no blank rows, from its pins as they are.
function slotFrame(c, side) {
  const out = [];
  let k, g;
  for (const p of sidePins(c, side)) {
    const cn = p.conn && boxConn(c, p.conn) ? p.conn : '', gr = p.group && boxGroup(c, p.group) ? p.group : '';
    if (k === undefined || cn !== k) { out.push(`k|${cn}`); k = cn; g = undefined; }
    if (g === undefined || gr !== g) { out.push(`g|${gr}`); g = gr; }
    out.push(`p|${p.id}|${gr && p.sub ? p.sub : ''}`);
  }
  return out;
}
// The key of the block that starts at each slot that isn't blank (null where a sub-group goes on),
// and the container it's a member of: a side's connector runs, a connector run's group runs, a
// group run's pins and sub-groups. A group run's own members are kept by the group (not by its
// connector), so a group moved elsewhere keeps its blank rows.
function slotKeys(tokens) {
  const out = [], seenK = new Map();
  let K = '', seenG = new Map(), G = '', U = '', lastSub = null;
  for (const t of tokens) {
    if (t === SPACE) { out.push(null); continue; }
    const [kind, id, sub] = t.split('|');
    if (kind === 'k') {
      const n = seenK.get(id) || 0; seenK.set(id, n + 1);
      K = `k|${id}#${n}`; seenG = new Map(); lastSub = null;
      out.push({ cont: 'K', key: `K>${K}` });
    } else if (kind === 'g') {
      const n = seenG.get(id) || 0; seenG.set(id, n + 1);
      G = `g|${id}#${n}`; lastSub = null;
      U = id ? `U|${id}#${n}` : `U|${K}|${G}`;
      out.push({ cont: `G|${K}`, key: `G|${K}>${G}` });
    } else {
      if (sub && sub === lastSub) { out.push(null); continue; }
      lastSub = sub || null;
      out.push({ cont: U, key: `${U}>${sub ? `s|${sub}` : `p|${id}`}` });
    }
  }
  return out;
}
// Containers (Map: container -> member keys) and the blank rows before each member, of an array.
function slotTree(tokens) {
  const keys = slotKeys(tokens), cont = new Map(), gaps = {};
  let pend = 0;
  tokens.forEach((t, i) => {
    if (t === SPACE) { pend++; return; }
    const k = keys[i];
    if (!k) { pend = 0; return; } // a blank row inside a sub-group can't be: dropped
    if (!cont.has(k.cont)) cont.set(k.cont, []);
    const a = cont.get(k.cont);
    if (!a.includes(k.key)) a.push(k.key);
    if (pend) gaps[k.key] = (gaps[k.key] || 0) + pend;
    pend = 0;
  });
  return { cont, gaps };
}
// A frame with each member's blank rows put back before it; none at the end.
function slotBuild(frame, gaps) {
  const keys = slotKeys(frame), out = [];
  frame.forEach((t, i) => {
    const n = keys[i] ? Math.max(0, Math.round(gaps[keys[i].key] || 0)) : 0;
    for (let j = 0; j < n; j++) out.push(SPACE);
    out.push(t);
  });
  return slotTrim(out);
}
const slotTrim = (a) => { let n = a.length; while (n && a[n - 1] === SPACE) n--; return n === a.length ? a : a.slice(0, n); };
const slotFrameOf = (a) => a.filter((t) => t !== SPACE);
const sameSlots = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
// A box's blank rows from the old way of keeping them (c.gaps: rows above each block, REV-217 and
// REV-264), placed so the box draws as it did.
function slotsFromGaps(c, side, frame) {
  const wired = boxHides(c) ? boxWiredPins(c) : null, byId = new Map(c.pins.map((p) => [p.id, p])), out = [];
  let lastSub = null;
  for (const t of frame) {
    const [kind, id, sub] = t.split('|');
    let n = 0;
    if (kind === 'k') { n = id ? gapOf(c, 'conn', id, side) : 0; lastSub = null; }
    else if (kind === 'g') { n = id ? gapOf(c, 'group', id, side) : 0; lastSub = null; }
    else {
      const p = byId.get(id), hid = p && wired && pinHidden(c, p, wired);
      if (sub) { if (sub !== lastSub && !hid) n = gapOf(c, 'sub', sub, side); if (!hid) lastSub = sub; }
      else { lastSub = null; if (!hid) n = gapOf(c, 'pin', id, side); }
    }
    for (let j = 0; j < n; j++) out.push(SPACE);
    out.push(t);
  }
  return slotTrim(out);
}
// Does this box keep its blank rows in slots? (LRU boxes; a plug and jack pair keeps its own.)
const slotBox = (c) => Array.isArray(c?.pins) && !c.mate;
// The side's slots as they stand: the box's array, its blank rows carried over to the pins as they
// are now when they've changed since (reordered: each place keeps its rows; a member gone: its rows
// go to the one after it; a newcomer: none, REV-264). Doesn't change the box.
function slotsOf(c, side) {
  const frame = slotFrame(c, side), old = c.slots?.[side];
  if (old) {
    if (sameSlots(slotFrameOf(old), frame)) return slotTrim(old);
    const ot = slotTree(old), nt = slotTree(frame);
    return slotBuild(frame, gapsRemapped(nt.cont, ot.cont, ot.gaps) || ot.gaps);
  }
  if (c.gaps && Object.keys(c.gaps).length) return slotsFromGaps(c, side, frame);
  return frame;
}
// Keep each box's slots for its pins as they are now (after every edit): an array only where there
// are blank rows; the old c.gaps go.
function slotsKeep(c) {
  if (!slotBox(c)) return;
  const s = { L: slotsOf(c, 'L'), R: slotsOf(c, 'R') };
  delete c.gaps;
  if (s.L.includes(SPACE) || s.R.includes(SPACE)) c.slots = s; else delete c.slots;
}
function slotsStay() { for (const c of state.doc.comps) slotsKeep(c); }
const slotsSwapSides = (c) => { if (c.slots) c.slots = { L: c.slots.R || [], R: c.slots.L || [] }; };

// The gaps `gaps` (kept for containers `old`) as they come out for containers `cur`; null when
// nothing changes. It reads nothing else, so a drag can work out any of its places from how the box
// stood when it started (REV-265).
function gapsRemapped(cur, old, gaps) {
  {
    const g0 = { ...(gaps || {}) }, gap = (k) => Math.max(0, Math.round(g0[k] || 0)), next = { ...g0 };
    let changed = false;
    const set = (k, n) => { if ((next[k] || 0) !== n) changed = true; if (n > 0) next[k] = n; else delete next[k]; };
    for (const [K, a] of cur) {
      const b = old.get(K);
      if (!b || (a.length === b.length && a.every((m, i) => m === b[i]))) continue;
      const same = a.length === b.length && a.every((m) => b.includes(m));
      if (same) { a.forEach((m, i) => set(m, gap(b[i]))); continue; } // reordered: each place keeps its rows
      // members left or came: a leaver's rows go to the member after it; a newcomer brings none
      const extra = new Map();
      b.forEach((m, i) => {
        if (a.includes(m) || !gap(m)) return;
        const to = b.slice(i + 1).find((x) => a.includes(x));
        if (to) extra.set(to, (extra.get(to) || 0) + gap(m));
      });
      for (const m of a) {
        if (!b.includes(m)) set(m, 0);
        else if (extra.has(m)) set(m, gap(m) + extra.get(m));
      }
    }
    return changed ? next : null;
  }
}

// REV-221: a pin that moves on its LRU, whatever moved it (its connector or group moved, the pins
// reordered, a pin added or taken out above it, a side changed), takes along its wires' nodes
// nearest it, as moving the whole part does (REV-6); a pin that changes sides mirrors them about
// itself. A cable conductor takes every bend on its lead, from the pin to the cable (REV-254), so a
// lead routed by hand keeps its shape; the cable's end node comes too only when every conductor
// that meets a part at that end moved: by their shared move, or when they moved differently, by
// the move of the conductor nearest it, on the grid (REV-254). Each LRU pin's place is kept from
// one edit to the next; a new drawing (undo, another tab, a file) starts afresh.
let pinWas = null, pinWasDoc = null, endWas = null;
function carryPinNodes() {
  const doc = state.doc, now = new Map();
  const ends = new Map(doc.wires.flatMap((w) => [[`${w.id}:a`, `${w.a.c}:${w.a.p}`], [`${w.id}:b`, `${w.b.c}:${w.b.p}`]]));
  const endsBefore = pinWasDoc === doc ? endWas : null;
  endWas = ends;
  for (const c of doc.comps) {
    if (!Array.isArray(c.pins) || kindOf(c) !== 'box') continue;
    const sig = `${c.x},${c.y},${c.rot || 0},${c.mir ? 1 : 0}`, odd = (c.rot || 0) % 2 !== 0, at = `${c.x},${c.y}`;
    for (const p of c.pins) {
      const P = pinWorld({ c: c.id, p: p.id });
      if (P) now.set(`${c.id}:${p.id}`, { x: P.x, y: P.y, side: p.side, sig, odd, at, rot: c.rot || 0, mir: !!c.mir });
    }
  }
  const was = pinWasDoc === doc ? pinWas : null;
  pinWas = now; pinWasDoc = doc;
  if (!was) return;
  // how a pin moved: { a (before), b (after), turn }, or null (it didn't, or its part moved as a
  // whole). REV-372: a part turned or mirrored where it stands (an inline connector) moves its pins
  // too, each one turned or mirrored with the part (turn), as an LRU pin that changes sides is
  const moved = (r) => {
    if (!r || isShieldPin(r)) return null;
    const k = `${r.c}:${r.p}`, a = was.get(k), b = now.get(k);
    if (!a || !b || (a.x === b.x && a.y === b.y && a.side === b.side && a.sig === b.sig)) return null;
    if (a.sig !== b.sig) return a.at === b.at ? { a, b, turn: true } : null;
    return { a, b };
  };
  // a node's place after its pin's move: the same offset from the pin, mirrored across the box's
  // sides if the pin changed sides, turned and mirrored as the part was if it turned (REV-372)
  const toLocal = (x, y, rot, mir) => { for (let i = 0; i < rot; i++) [x, y] = [y, -x]; return [mir ? -x : x, y]; };
  const toWorld = (x, y, rot, mir) => { if (mir) x = -x; for (let i = 0; i < rot; i++) [x, y] = [-y, x]; return [x, y]; };
  const carry = (pt, m) => {
    let dx = pt.x - m.a.x, dy = pt.y - m.a.y;
    if (m.turn) [dx, dy] = toWorld(...toLocal(dx, dy, m.a.rot, m.a.mir), m.b.rot, m.b.mir);
    else if (m.a.side !== m.b.side) { if (m.b.odd) dy = -dy; else dx = -dx; }
    return { ...pt, x: m.b.x + dx, y: m.b.y + dy };
  };
  const touched = new Map(); // wire -> its idle bends before (REV-322)
  const ptsWas = new Map(doc.wires.map((w) => [w, w.pts.map((p) => ({ ...p }))])), groundsMoved = new Set();
  for (const w of doc.wires) {
    const ma = moved(w.a), mb = moved(w.b);
    if (!ma && !mb) continue;
    // a ground on the end of it comes along, wire and all (REV-357), a straight wire with no bends
    // too (REV-361: it was skipped, so the ground stayed and the wire slanted)
    const gm = w.cable == null && (ma && !mb ? { m: ma, g: loneGround(w, 'b') } : mb && !ma ? { m: mb, g: loneGround(w, 'a') } : null);
    if (gm?.g) { carryGround(w, gm.g, (pt) => carry(pt, gm.m)); continue; }
    if (!w.pts?.length) continue;
    const L = condLayout(w), mid = L ? legSplit(w) : null, last = w.pts.length - 1;
    const P0 = wirePath(w);
    if (ma && P0.length) P0[0] = { x: ma.a.x, y: ma.a.y };
    if (mb && P0.length) P0[P0.length - 1] = { x: mb.a.x, y: mb.a.y };
    touched.set(w, idleBends(w, P0));
    if (L) { // a conductor: its whole lead on each end that moved (REV-254), up to a split (REV-326)
      if (ma) for (let i = 0; i < mid; i++) { const r = isRefPt(w.pts[i]); w.pts[i] = carry(w.pts[i], ma); if (r) break; }
      if (mb) for (let i = last; i >= Math.max(mid, 0); i--) { const r = isRefPt(w.pts[i]); w.pts[i] = carry(w.pts[i], mb); if (r) break; }
      continue;
    }
    const orig = w.pts.map((p) => ({ ...p }));
    // the rest of the move goes on along the wire as far as keeps it square (REV-322); not when the
    // pin changed sides (its nodes mirror)
    const follow = (i0, step, m, stop) => {
      const dx = w.pts[i0].x - orig[i0].x, dy = w.pts[i0].y - orig[i0].y;
      if (m.a.side !== m.b.side || m.turn || (!dx && !dy)) return;
      for (const [j, ax] of squareFollow(orig, i0, step)) {
        if (stop(j)) break;
        w.pts[j] = { ...w.pts[j], x: orig[j].x + (ax === 'x' ? dx : 0), y: orig[j].y + (ax === 'y' ? dy : 0) };
      }
    };
    const both = ma && mb && last === 0;
    if (ma) w.pts[0] = carry(w.pts[0], ma);
    if (mb && !both) w.pts[last] = carry(w.pts[last], mb);
    if (ma) follow(0, 1, ma, (j) => mb && j >= last);
    if (mb && !both) follow(last, -1, mb, (j) => ma && j <= 0);
  }
  for (const cb of doc.cables || []) {
    if (!cb.pts?.length) continue;
    const ms = doc.wires.filter((w) => w.cable === cb.id);
    for (const [end, i] of [['a', 0], ['b', cb.pts.length - 1]]) {
      const on = ms.filter((w) => !isShieldPin(w[end]) && now.has(`${w[end].c}:${w[end].p}`));
      const mv = on.map((w) => moved(w[end]));
      if (!on.length || mv.some((m) => !m)) continue;
      // every conductor at this end moved: the end node goes with them (REV-254). Moved alike, by
      // their shared move (mirrored about their middle when they all changed sides); moved
      // differently, by the move of the conductor nearest it, kept on the grid
      const dx = (m) => m.b.x - m.a.x, dy = (m) => m.b.y - m.a.y, flip = (m) => m.a.side !== m.b.side || !!m.turn;
      const alike = mv.every((m) => (m.turn || (dx(m) === dx(mv[0]) && dy(m) === dy(mv[0]))) && flip(m) === flip(mv[0]));
      const pt = cb.pts[i], band = cb.pts.map((p) => ({ ...p }));
      let M = null; // the end's move when it turned or changed sides: what its shield's ground does too (REV-372)
      if (alike && flip(mv[0])) {
        const mean = (k) => ({ x: mv.reduce((s, m) => s + m[k].x, 0) / mv.length, y: mv.reduce((s, m) => s + m[k].y, 0) / mv.length });
        // (turned with its part: about their middle, as the part turned, REV-372)
        M = mv[0].turn ? { a: { ...mv[0].a, ...mean('a') }, b: { ...mv[0].b, ...mean('b') }, turn: true }
          : { a: { ...mean('a'), side: 'L' }, b: { ...mean('b'), side: 'R', odd: mv[0].b.odd } };
        const q = carry(pt, M);
        cb.pts[i] = { ...q, x: Math.round(q.x), y: Math.round(q.y) };
      } else {
        const near = alike ? mv[0] : mv.reduce((best, m) => (Math.hypot(m.a.x - pt.x, m.a.y - pt.y) < Math.hypot(best.a.x - pt.x, best.a.y - pt.y) ? m : best));
        cb.pts[i] = { ...pt, x: Math.round(pt.x + dx(near)), y: Math.round(pt.y + dy(near)) };
      }
      // the band's bends in line with its end come along on their line (REV-353), and so do the
      // wires on its shield there (REV-356, REV-357)
      const sx = cb.pts[i].x - pt.x, sy = cb.pts[i].y - pt.y;
      if (!sx && !sy) continue;
      for (const [j, ax] of squareFollow(band, i, i ? -1 : 1)) {
        if (j === 0 || j === band.length - 1) break; // not the band's other end
        cb.pts[j] = { ...cb.pts[j], x: band[j].x + (ax === 'x' ? sx : 0), y: band[j].y + (ax === 'y' ? sy : 0) };
      }
      // (a ground there keeps its place by the end: shifted with it, or turned or mirrored with it)
      const shift = M ? (q) => { const r = carry(q, M); return { ...q, x: Math.round(r.x), y: Math.round(r.y) }; } : (q) => ({ ...q, x: q.x + sx, y: q.y + sy });
      for (const { w, s } of shieldWires(cb, i ? 'B' : 'A')) {
        // a ground on it follows the shield end, whatever else is wired to it (REV-357, REV-359)
        const g = groundOf(w, s === 'a' ? 'b' : 'a');
        if (!g) { followEnd(w, s, sx, sy); continue; }
        if (groundsMoved.has(g)) continue;
        groundsMoved.add(g);
        carryGround(w, g, shift);
        // its other wires: moved whole when their other end moved the same way, else bent at the ground
        for (const o of groundWires(g)) {
          if (o.w === w || o.w.cable != null) continue;
          const m = moved(o.w[o.far]);
          if (m && (M ? flip(m) : m.a.side === m.b.side && m.b.x - m.a.x === sx && m.b.y - m.a.y === sy)) o.w.pts = ptsWas.get(o.w).map(shift);
          else followEnd(o.w, o.s, sx, sy);
        }
      }
    }
  }
  for (const [w, was] of touched) tidyBends(w, was);
  // REV-381: a cable's end that moved (by any means) counts as a move of its conductors' leads there
  const cabNow = new Map((doc.cables || []).filter((cb) => cb.pts?.length).map((cb) => [cb.id, `${cb.pts[0].x},${cb.pts[0].y}|${cb.pts[cb.pts.length - 1].x},${cb.pts[cb.pts.length - 1].y}`]));
  const cabBefore = cabWasDoc === doc ? cabWas : null;
  cabWas = cabNow; cabWasDoc = doc;
  const endMoved = (w, end) => {
    if (w.cable == null || !cabBefore) return false;
    const a = cabBefore.get(w.cable), b = cabNow.get(w.cable);
    return !!a && !!b && a.split('|')[end === 'a' ? 0 : 1] !== b.split('|')[end === 'a' ? 0 : 1];
  };
  straightRuns(now, endsBefore, moved, null, endMoved);
}
let cabWas = null, cabWasDoc = null;

// REV-322: a move keeps wires square. When a wire's node nearest a moving pin or part moves with
// it, the move carries on along the wire as far as it takes to keep each straight stretch level or
// upright: past an upright stretch it goes on sideways only, past a level one up and down only, and
// it stops at the first stretch that turns the other way (it takes up the move by getting longer or
// shorter), at a slanted stretch or at a splice. A wire with no bend just slants. Returns, for the
// nodes after pts[i0] going `step` (+1 or -1): [index, 'x' | 'y'], the one way each moves.
function squareFollow(pts, i0, step) {
  const out = [];
  let ax = null;
  for (let i = i0; i + step >= 0 && i + step < pts.length; i += step) {
    const p = pts[i], q = pts[i + step];
    if (q.splice || (isRefPt(p) && isRefPt(q))) break; // nor across a split (REV-326)
    const seg = p.x === q.x && p.y !== q.y ? 'x' : p.y === q.y && p.x !== q.x ? 'y' : null; // upright passes sideways moves on
    if (!seg || (ax && ax !== seg)) break;
    ax = seg;
    out.push([i + step, ax]);
    if (isRefPt(q)) break; // a stub's end goes with it, and stops there
  }
  return out;
}
// Move wire w's node nearest its end `s` ('a' or 'b') by (dx, dy), and the move on along the wire as
// far as keeps it square (REV-322, REV-353).
function followEnd(w, s, dx, dy) {
  if (!w.pts.length) return;
  const orig = w.pts.map((p) => ({ ...p })), i0 = s === 'a' ? 0 : orig.length - 1;
  w.pts[i0] = { ...w.pts[i0], x: orig[i0].x + dx, y: orig[i0].y + dy };
  for (const [j, ax] of squareFollow(orig, i0, s === 'a' ? 1 : -1)) w.pts[j] = { ...w.pts[j], x: orig[j].x + (ax === 'x' ? dx : 0), y: orig[j].y + (ax === 'y' ? dy : 0) };
}
// REV-357: a ground part on the end of wire w (its end `far`) that has no other wire: it moves with
// the connection at w's other end. Null if there's none.
function loneGround(w, far) {
  if (!w || w.cable != null) return null;
  const g = getComp(w[far].c);
  if (!g || g.host != null || kindOf(g) !== 'ground' || isLocked(g)) return null; // (a locked ground stays: REV-403)
  return state.doc.wires.some((x) => x !== w && (x.a.c === g.id || x.b.c === g.id)) ? null : g;
}
// REV-359: the ground part on the end of wire w (its end `far`), however many wires it has; null if
// that end isn't on one.
function groundOf(w, far) {
  if (!w || w.cable != null) return null;
  const g = getComp(w[far].c);
  return g && g.host == null && kindOf(g) === 'ground' && !isLocked(g) ? g : null;
}
// The wires on ground g: [{ w, s, far }], s the wire's end on the ground, far its other end.
function groundWires(g) {
  const out = [];
  for (const w of state.doc.wires) for (const [s, far] of [['a', 'b'], ['b', 'a']]) if (w[s].c === g.id) out.push({ w, s, far });
  return out;
}
// Move a ground and its wire w: every node by `to`, and the part so that its pin lands where `to`
// puts it.
function carryGround(w, g, to) {
  w.pts = w.pts.map(to);
  const r = w.a.c === g.id ? w.a : w.b, G = pinWorld(r), H = G && to({ x: G.x, y: G.y });
  if (G) { g.x += Math.round(H.x - G.x); g.y += Math.round(H.y - G.y); }
}
// The wires on cable cb's shield end `end` ('A' or 'B'): [{ w, s }], s the wire's end that's on it.
function shieldWires(cb, end) {
  const p = `shield:${end}`, out = [];
  for (const w of state.doc.wires) for (const s of ['a', 'b']) if (w[s].c === cb.id && w[s].p === p) out.push({ w, s });
  return out;
}
// A wire's bends that do nothing (REV-322): on top of the point before or after them along the wire,
// or in line with both, the wire going straight through. `P` is the path to judge them on (by
// default the wire's path now). A bend holding a splice always does something.
function idleBends(w, P = wirePath(w)) {
  const out = new Set();
  w.pts.forEach((p, i) => {
    if (p.splice || isRefPt(p)) return; // a split's ends always do something (REV-326)
    const k = ptPathIndex(w, i), a = P[k - 1], b = P[k + 1], q = P[k];
    if (!a || !b || !q) return;
    const cross = (q.x - a.x) * (b.y - q.y) - (q.y - a.y) * (b.x - q.x);
    const dot = (q.x - a.x) * (b.x - q.x) + (q.y - a.y) * (b.y - q.y);
    if (eqP(q, a) || eqP(q, b) || (cross === 0 && dot > 0)) out.add(i);
  });
  return out;
}
// Take out bend pts[i], keeping every label of the wire where it is along the wire.
function dropBend(w, i) {
  const P = wirePath(w), k = ptPathIndex(w, i);
  const A = Math.hypot(P[k].x - P[k - 1].x, P[k].y - P[k - 1].y), B = Math.hypot(P[k + 1].x - P[k].x, P[k + 1].y - P[k].y), T = A + B || 1;
  for (const at of labelSpots(w)) {
    const s = at.labelSeg || 0, t = at.labelT ?? 0.5;
    if (s === k - 1) at.labelT = (t * A) / T;
    else if (s === k) { at.labelSeg = k - 1; at.labelT = (A + t * B) / T; }
    else if (s > k) at.labelSeg = s - 1;
  }
  if (condLayout(w) && i < legSplit(w)) w.mid = legSplit(w) - 1;
  w.pts.splice(i, 1);
}
// After an automatic change to wire w (REV-322): the bends it left doing nothing go (`was`: the bends
// that already did nothing before, by index, which stay: a bend put in by hand, say to hold a
// label, is the user's). A bend between two stretches that each hold a label stays, so every label
// keeps its own stretch. Returns true if any went.
function tidyBends(w, was) {
  const keep = w.pts.map((_, i) => was.has(i));
  let any = false;
  for (let again = true; again;) {
    again = false;
    const idle = idleBends(w), text = wireText(w);
    const held = text ? new Set(labelSpots(w).map((at) => at.labelSeg || 0)) : new Set();
    for (const i of [...idle].sort((a, b) => b - a)) {
      if (keep[i]) continue;
      const k = ptPathIndex(w, i);
      if (held.has(k - 1) && held.has(k)) continue;
      dropBend(w, i); keep.splice(i, 1);
      any = again = true;
      break;
    }
  }
  return any;
}

// REV-255: a wire leaves an LRU's (or a plug and jack pair's) pin in a straight run. When a wire
// end goes onto such a pin, or the pin moves, and the wire's next point isn't already straight out
// from the pin, a bend is put in STRAIGHT_RUN grid units straight out. A cable conductor gets it on
// its lead. A pin with more than one wire is left alone (its wires are routed by hand), and so is
// a pin whose part moved as a whole (its wires' nearest nodes move with it, REV-6).
const STRAIGHT_RUN = 3;
// A box pin's (an LRU's or an inline connector's) place and outward step, one grid unit, in world
// terms: { c, P, D }, or null for any other pin.
function pinOutward(r) {
  const c = getComp(r.c), sym = c && symbolFor(c), sp = sym?.pinMap.get(r.p), p = Array.isArray(c?.pins) ? c.pins.find((q) => q.id === r.p) : null;
  if (!sp || !p || !sym.box) return null;
  const a = xf(c, sym, sp.x, sp.y), b = xf(c, sym, sp.x + (p.side === 'L' ? -1 : 1), sp.y);
  return { c, P: a, D: { x: Math.round(b.x - a.x), y: Math.round(b.y - a.y) } };
}
// REV-323: a cable the app lays out fans out of a box the way it's drawn by hand: each conductor runs
// FAN_BEND squares straight out from its pin and bends into the cable's end, FAN_END squares out,
// level with the middle of its conductors (the upper of the two middle ones).
const FAN_BEND = STRAIGHT_RUN, FAN_END = 5, SHEATH_RUN = 2; // (the sheath's straight run out of its fan end, REV-363)
// The cable end for conductors `ws` at their end `end`: a grid point, or null unless they all leave
// the same side of one box.
function fanEnd(ws, end) {
  const os = ws.filter((w) => !isShieldPin(w[end])).map((w) => pinOutward(w[end]));
  if (!os.length || os.some((o) => !o || o.c !== os[0].c || o.D.x !== os[0].D.x || o.D.y !== os[0].D.y)) return null;
  const D = os[0].D, k = D.x ? 'x' : 'y', j = D.x ? 'y' : 'x', s = D.x || D.y;
  const tip = s > 0 ? Math.max(...os.map((o) => o.P[k])) : Math.min(...os.map((o) => o.P[k]));
  const cs = os.map((o) => o.P[j]).sort((a, b) => a - b), mid = cs[Math.floor((cs.length - 1) / 2)];
  return { [k]: Math.round(tip + s * FAN_END), [j]: Math.round(mid) };
}
// A conductor's lead bend for a fan into cable end `to` (REV-323): FAN_BEND squares straight out from
// its pin at `end`; null when the lead runs straight into the end anyway, or isn't on a box.
function fanBend(w, end, to) {
  const o = !isShieldPin(w[end]) && pinOutward(w[end]);
  if (!o || (to.x - o.P.x) * o.D.y - (to.y - o.P.y) * o.D.x === 0) return null;
  return { x: o.P.x + o.D.x * FAN_BEND, y: o.P.y + o.D.y * FAN_BEND };
}
// REV-351 (routing phase 2): new wires and cables come out square. squareRoute gives the points from
// A to B, A and B included, in level and upright runs only, preferring level: Da and Db are the
// directions the route must leave A and arrive back at B along (a box pin's outward step), or null.
// `bodies` are the boxes' bodies (world rectangles) a run across between two back-to-back pins goes
// round rather than through.
function squareRoute(A, Da, B, Db, bodies = []) {
  if (!Da && Db) return squareRoute(B, Db, A, null, bodies).reverse();
  if (eqP(A, B)) return [A];
  const k = Da && !Da.x ? 'y' : 'x', j = k === 'x' ? 'y' : 'x';
  const at = (kv, jv) => (k === 'x' ? { x: kv, y: jv } : { x: jv, y: kv });
  const mid = (a, b) => Math.round((a + b) / 2);
  const sa = Da ? Da[k] : Math.sign(B[k] - A[k]) || 1, toward = sa * (B[k] - A[k]) > 0;
  if (Db && Db[k]) {
    const sb = Db[k];
    // level with each other across, coming at each other: one run straight across (REV-366: this
    // was taken as back to back, and went round the boxes and back on itself)
    if (A[k] === B[k] && sa === -sb) return [A, B];
    if (toward && sb * (A[k] - B[k]) > 0) { // facing each other: a jog halfway
      if (A[j] === B[j]) return [A, B];
      const m = mid(A[k], B[k]);
      return [A, at(m, A[j]), at(m, B[j]), B];
    }
    if (sa === sb) { // both the same way: out to the farther one and back
      const m = sa > 0 ? Math.max(A[k], B[k]) : Math.min(A[k], B[k]);
      return [A, at(m, A[j]), at(m, B[j]), B];
    }
    // back to back: across between them, or round the boxes' bodies (above or below, the nearer way)
    let jm = Math.abs(A[j] - B[j]) < 2 ? Math.max(A[j], B[j]) + 4 : mid(A[j], B[j]);
    if (bodies.some((b) => b[j + '0'] - 1 <= jm && jm <= b[j + '1'] + 1)) {
      const lo = Math.min(...bodies.map((b) => b[j + '0'])) - 2, hi = Math.max(...bodies.map((b) => b[j + '1'])) + 2;
      const cost = (v) => Math.abs(A[j] - v) + Math.abs(B[j] - v);
      jm = Math.round(cost(lo) <= cost(hi) ? lo : hi);
    }
    return [A, at(A[k], jm), at(B[k], jm), B];
  }
  if (A[j] === B[j] && toward) return [A, B];
  return toward ? [A, at(B[k], A[j]), B] : [A, at(A[k], B[j]), B];
}
// REV-362: routes go round every LRU and inline connector, not just the ones at their own ends.
// What a route keeps out of: each box's body and its pins out to their tips (world rectangles).
function routeBlocks() {
  const out = [];
  for (const c of state.doc.comps) {
    const b = boxBody(c);
    if (!b) continue;
    let { x0, y0, x1, y1 } = b;
    for (const p of c.pins || []) {
      const q = pinWorld({ c: c.id, p: p.id });
      if (q) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    }
    out.push({ x0, y0, x1, y1 });
  }
  // REV-371: and each cable's conductor fans, from the pins' tips out to the cable's end
  for (const cb of state.doc.cables || []) {
    const ms = state.doc.wires.filter((w) => w.cable === cb.id);
    for (const end of ['a', 'b']) {
      const F = fanEnd(ms, end);
      if (!F) continue;
      const ps = ms.filter((w) => !isShieldPin(w[end])).map((w) => pinOutward(w[end])?.P).filter(Boolean);
      // up to a square short of the cable's end (REV-374): the end itself stays open, for its band and
      // the shield wires that leave it up or down
      const D = ms.map((w) => boxDir(w[end])).find(Boolean)?.D, E = D ? { x: F.x - D.x, y: F.y - D.y } : F;
      const xs = [E.x, ...ps.map((p) => p.x)], ys = [E.y, ...ps.map((p) => p.y)];
      out.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    }
  }
  return out;
}
// a bend's cost, a step's extra cost beside a box (small, REV-370: fewer bends come first; it only
// picks between routes with as many bends), the search's reach
const ROUTE_BEND = 5, ROUTE_NEAR = 0.25, ROUTE_MARGIN = 15;
// The square route from A to B (as squareRoute gives it) that goes round `blocks`, found on the grid:
// the fewest bends, then the shortest, keeping a square away from the boxes where it can. Da and Db
// as for squareRoute. Null when A or B isn't on the grid or there's no way round within reach.
function gridRoute(A, Da, B, Db, blocks) {
  if (![A.x, A.y, B.x, B.y].every(Number.isInteger)) return null;
  const X0 = Math.min(A.x, B.x) - ROUTE_MARGIN, Y0 = Math.min(A.y, B.y) - ROUTE_MARGIN;
  const W = Math.max(A.x, B.x) + ROUTE_MARGIN - X0 + 1, H = Math.max(A.y, B.y) + ROUTE_MARGIN - Y0 + 1;
  if (W * H > 60000) return null;
  const cell = new Uint8Array(W * H); // 0 open, 1 beside a box, 2 a box
  for (const r of blocks) {
    for (let y = Math.max(Y0, Math.floor(r.y0) - 1); y <= Math.min(Y0 + H - 1, Math.ceil(r.y1) + 1); y++) {
      for (let x = Math.max(X0, Math.floor(r.x0) - 1); x <= Math.min(X0 + W - 1, Math.ceil(r.x1) + 1); x++) {
        const k = (y - Y0) * W + (x - X0), inside = x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
        cell[k] = Math.max(cell[k], inside ? 2 : 1);
      }
    }
  }
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const dirOf = (D) => (D ? DIRS.findIndex(([x, y]) => x === Math.sign(D.x) && y === Math.sign(D.y)) : -1);
  const da = dirOf(Da), db = dirOf(Db), arrive = db >= 0 ? (db + 2) % 4 : -1;
  const N = W * H * 4, g = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const heap = []; // [f, state], a binary heap on f
  const push = (f, s) => {
    heap.push([f, s]);
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  const hcost = (x, y) => Math.abs(B.x - x) + Math.abs(B.y - y);
  const st = (x, y, d) => ((y - Y0) * W + (x - X0)) * 4 + d;
  for (const d of da >= 0 ? [da] : [0, 1, 2, 3]) { const s = st(A.x, A.y, d); g[s] = 0; push(hcost(A.x, A.y), s); }
  let best = Infinity, bestS = -1;
  while (heap.length) {
    const [f, s] = pop();
    if (f >= best) break;
    const d = s & 3, k = s >> 2, x = X0 + (k % W), y = Y0 + Math.floor(k / W), gs = g[s];
    if (f - hcost(x, y) > gs) continue; // a stale entry
    if (x === B.x && y === B.y) {
      const end = arrive < 0 || d === arrive ? 0 : d === db ? Infinity : ROUTE_BEND;
      if (gs + end < best) { best = gs + end; bestS = s; }
      continue;
    }
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (d + 2) % 4) continue;
      const nx = x + DIRS[nd][0], ny = y + DIRS[nd][1];
      if (nx < X0 || ny < Y0 || nx >= X0 + W || ny >= Y0 + H) continue;
      const c = cell[(ny - Y0) * W + (nx - X0)], goal = nx === B.x && ny === B.y;
      if (c === 2 && !goal) continue;
      const ns = st(nx, ny, nd), ng = gs + 1 + (c === 1 && !goal ? ROUTE_NEAR : 0) + (nd !== d ? ROUTE_BEND : 0);
      if (ng < g[ns]) { g[ns] = ng; prev[ns] = s; push(ng + hcost(nx, ny), ns); }
    }
  }
  if (bestS < 0) return null;
  const pts = [];
  for (let s = bestS; s >= 0; s = prev[s]) { const k = s >> 2; pts.push({ x: X0 + (k % W), y: Y0 + Math.floor(k / W) }); }
  return cleanRoute(pts.reverse());
}
// squareRoute, unless its route runs through a box (any LRU or inline connector, REV-362): then the
// way round them that gridRoute finds, if there is one.
function routeAround(A, Da, B, Db, bodies = []) {
  const plain = squareRoute(A, Da, B, Db, bodies), blocks = routeBlocks();
  const hits = (P) => P.some((p, i) => i && blocks.some((r) => segHitsRect(P[i - 1], p, r)));
  // REV-372: the plain shape can come into B the wrong way, back over its own end, when the two
  // ends point at right angles; the search below never does
  const way = (p, q) => ({ x: Math.sign(q.x - p.x), y: Math.sign(q.y - p.y) }), C = cleanRoute(plain);
  const back = (D, s) => D && D !== 'face' && s.x === D.x && s.y === D.y;
  const wrongWay = C.length > 1 && (back(Da && Da !== 'face' ? { x: -Da.x, y: -Da.y } : null, way(C[0], C[1])) || back(Db, way(C[C.length - 2], C[C.length - 1])));
  if (!wrongWay && (!blocks.length || !hits(plain))) return plain;
  const r = gridRoute(A, Da, B, Db, blocks);
  return r && r.length >= 2 ? r : plain;
}
// Points with repeats dropped and bends that do nothing (straight on) taken out, the ends kept.
function cleanRoute(ps) {
  const out = [];
  for (const p of ps) if (!eqP(p, out[out.length - 1])) out.push({ x: p.x, y: p.y });
  for (let i = out.length - 2; i > 0; i--) {
    const a = out[i - 1], b = out[i], c = out[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (cross === 0 && dot > 0) out.splice(i, 1);
  }
  return out;
}
const boxDir = (r) => (r && !isShieldPin(r) && pinOutward(r)) || null;
// REV-440: the way a part's pin points out (a battery's end, a breaker's side): toward the edge of
// its symbol's bounds nearest to it, side edges winning a tie, turned and mirrored with the part.
// null for a box pin (boxDir's), a shield, or a pin with no nearest edge (a terminal's one point);
// with `Q` (the wire's far end), null too unless Q is out in front of it: a part's body isn't
// something routes go round, so a wire to a point behind the pin chooses its own way, as before.
// Not for a ground (wired from any side) or a pin several wires share (only one can run straight
// out of it, REV-386).
function partPinDir(r, P, Q) {
  const c = r && !isShieldPin(r) && getComp(r.c), sym = c && symbolFor(c), sp = sym?.pinMap.get(r.p);
  if (!sp || sym.box || kindOf(c) === 'ground' || pinShared(r)) return null;
  const b = sym.bounds, d = [[sp.x - b.x0, -1, 0], [b.x1 - sp.x, 1, 0], [sp.y - b.y0, 0, -1], [b.y1 - sp.y, 0, 1]];
  const m = Math.min(...d.map((e) => e[0])), near = d.filter((e) => Math.abs(e[0] - m) < 1e-6);
  const side = near.filter((e) => e[1]), pick = side.length === 1 ? side[0] : side.length ? null : near.length === 1 ? near[0] : null;
  if (!pick) return null;
  const a = xf(c, sym, sp.x, sp.y), q = xf(c, sym, sp.x + pick[1], sp.y + pick[2]);
  const D = { x: Math.round(q.x - a.x), y: Math.round(q.y - a.y) };
  return !Q || D.x * (Q.x - P.x) + D.y * (Q.y - P.y) > 0 ? D : null;
}
// REV-356: a shield wire leaves its cable's end straight up or down, toward the wire's other end;
// down when that's level with it (REV-374)
const shieldDir = (r, P, Q) => (isShieldPin(r) ? { x: 0, y: Math.sign(Q.y - P.y) || 1 } : null);
// REV-386: where several wires meet one pin only one can run straight out of it; another leaves it
// on a 45 degree step: one square out, one across. The bend at the end of such a step on wire w's
// `end` (on a pin it shares), or null.
const pinShared = (r) => state.doc.wires.filter((u) => (u.a.c === r.c && u.a.p === r.p) || (u.b.c === r.c && u.b.p === r.p)).length > 1;
function diagLead(w, end) {
  const o = boxDir(w[end]);
  if (!o || !w.pts.length || !pinShared(w[end])) return null;
  const K = end === 'a' ? w.pts[0] : w.pts[w.pts.length - 1], P = o.P;
  if (K.splice || isRefPt(K)) return null;
  const dx = K.x - P.x, dy = K.y - P.y;
  return dx * o.D.x + dy * o.D.y === 1 && Math.abs(dx * o.D.y - dy * o.D.x) === 1 ? { x: K.x, y: K.y } : null;
}
// The 45 degree step wire w's `end` should take: its own (`keep`), or, when another wire already runs
// straight out of that pin, a new one, to the side of the wire's other end (the other side if a
// wire there already steps that way).
function diagStep(w, end, keep, Q) {
  if (keep) return keep;
  const o = boxDir(w[end]);
  if (!o || !pinShared(w[end])) return null;
  const others = state.doc.wires.filter((u) => u !== w && ['a', 'b'].some((e) => u[e].c === w[end].c && u[e].p === w[end].p));
  const firstOf = (u) => { const e = u.a.c === w[end].c && u.a.p === w[end].p ? 'a' : 'b', P = wirePath(u); return e === 'a' ? P[1] : P[P.length - 2]; };
  const rel = (X) => ({ along: (X.x - o.P.x) * o.D.x + (X.y - o.P.y) * o.D.y, perp: (X.x - o.P.x) * o.D.y - (X.y - o.P.y) * o.D.x });
  const firsts = others.map(firstOf).filter(Boolean).map(rel);
  if (!firsts.some((q) => q.along > 0 && q.perp === 0)) return null; // the straight-out place is free
  let s = Math.sign(rel(Q).perp) || 1;
  if (firsts.some((q) => q.along === 1 && Math.sign(q.perp) === s)) s = -s;
  // perp is measured along (D.y, -D.x)
  return { x: o.P.x + o.D.x + s * o.D.y, y: o.P.y + o.D.y - s * o.D.x };
}
// A wire just drawn with no bends of its own: straight out of each box pin (up or down from a shield
// end), square between them. `keep`: the 45 degree steps to keep at its ends (REV-386).
function shapeNewWire(w, keep = {}) {
  if (w.cable != null || w.pts.length) return;
  const A = pinWorld(w.a), B = pinWorld(w.b), oa = boxDir(w.a), ob = boxDir(w.b);
  if (!A || !B) return;
  const Ka = diagStep(w, 'a', keep.a, B), Kb = diagStep(w, 'b', keep.b, A);
  if (Ka || Kb) {
    const ra = Ka || (oa ? { x: A.x + oa.D.x * STRAIGHT_RUN, y: A.y + oa.D.y * STRAIGHT_RUN } : A);
    const rb = Kb || (ob ? { x: B.x + ob.D.x * STRAIGHT_RUN, y: B.y + ob.D.y * STRAIGHT_RUN } : B);
    const bodies = [oa, ob].filter(Boolean).map((o) => boxBody(o.c)).filter(Boolean);
    w.pts = cleanRoute([A, ...routeAround(ra, oa?.D || shieldDir(w.a, A, B) || partPinDir(w.a, A, B), rb, ob?.D || shieldDir(w.b, B, A) || partPinDir(w.b, B, A), bodies), B]).slice(1, -1);
    return;
  }
  const Da = oa?.D || shieldDir(w.a, A, B) || partPinDir(w.a, A, B), Db = ob?.D || shieldDir(w.b, B, A) || partPinDir(w.b, B, A);
  // already in a straight line that leaves each box pin straight out, through no box (REV-362): left as it is
  const dx = B.x - A.x, dy = B.y - A.y;
  const out = (o, sx, sy) => !o || (sx * o.D.y - sy * o.D.x === 0 && sx * o.D.x + sy * o.D.y > 0);
  const level = isShieldPin(w.a) || isShieldPin(w.b) ? dx === 0 : dx === 0 || dy === 0; // (a shield's, only up or down)
  if (level && out(oa, dx, dy) && out(ob, -dx, -dy) && !routeBlocks().some((r) => segHitsRect(A, B, r))) return;
  // a box pin's straight run, cut short (REV-440) where the other end faces it closer than that, so
  // the jog between them still fits: two squares short of the far pin, the jog a square in front of it
  const facing = (D, E) => D && E && D.x === -E.x && D.y === -E.y;
  const ex = (P, o, Q, Do) => {
    if (!o) return P;
    let n = STRAIGHT_RUN;
    if (facing(o.D, Do)) { const room = o.D.x * (Q.x - P.x) + o.D.y * (Q.y - P.y); while (n > 1 && room - n < 2) n--; }
    return { x: P.x + o.D.x * n, y: P.y + o.D.y * n };
  };
  const bodies = [oa, ob].filter(Boolean).map((o) => boxBody(o.c)).filter(Boolean);
  w.pts = cleanRoute([A, ...routeAround(ex(A, oa, B, Db), Da, ex(B, ob, A, Da), Db, bodies), B]).slice(1, -1);
}
// A cable just drawn: each end where all its conductors leave one side of one box fans out of it
// (REV-323), and with no route clicked (`clicked` false) its band runs square between its ends. A
// route the user clicked is kept: only its ends are put on the fans and joined to them square.
// `hold`: for an end not on a box, the way the band must leave it ({ a, b }, re-routing keeps the
// way it went before, so it doesn't turn back over the end's shield wires); 'face' when that isn't
// known: straight at the other end's way out, when it faces this end.
function shapeNewCable(cb, clicked, hold = null) {
  const ms = state.doc.wires.filter((w) => w.cable === cb.id);
  const fa = fanEnd(ms, 'a'), fb = fanEnd(ms, 'b');
  const dir = (end) => ms.map((w) => boxDir(w[end])).find(Boolean)?.D || null;
  let Da = fa ? dir('a') : hold?.a || null, Db = fb ? dir('b') : hold?.b || null;
  const A0 = fa || cb.pts[0], B0 = fb || cb.pts[cb.pts.length - 1];
  const facing = (D, P, Q) => D && D !== 'face' && D.x * (Q.x - P.x) + D.y * (Q.y - P.y) > 0;
  if (Da === 'face') Da = facing(Db, B0, A0) ? { x: -Db.x, y: -Db.y } : null;
  if (Db === 'face') Db = facing(Da, A0, B0) ? { x: -Da.x, y: -Da.y } : null;
  let pts;
  // REV-363: at a fanned end the sheath runs SHEATH_RUN squares straight on, away from its
  // conductors, before it may bend (unless the two ends are too close, facing, for both runs)
  const run = (F, D, n = SHEATH_RUN) => (n && F && D && D !== 'face' ? { x: F.x + D.x * n, y: F.y + D.y * n } : null);
  // the runs of length n at the two ends, or nulls
  const runs = (n) => {
    const qa = fa && run(fa, Da, n), qb = fb && run(fb, Db, n);
    // (REV-366: runs that meet head on, on one line across, are dropped too: the band jogs halfway
    // instead; only for ends that face each other, REV-369: ends that point the same way keep theirs)
    // (REV-370: and only when each points toward the other, not away)
    const headOn = qa && qb && Da.x === -Db.x && Da.y === -Db.y && (fb.x - fa.x) * Da.x + (fb.y - fa.y) * Da.y > 0;
    return headOn && (qb.x - qa.x) * Da.x + (qb.y - qa.y) * Da.y <= 0 ? [null, null] : [qa, qb];
  };
  const [ra, rb] = runs(SHEATH_RUN);
  const bodies = [...new Set(['a', 'b'].flatMap((e) => ms.map((w) => boxDir(w[e])?.c).filter(Boolean)))].map(boxBody).filter(Boolean);
  if (!clicked || !cb.pts.length) {
    // REV-371: in a tight spot the full runs can cost extra bends; shorter runs (1 square, then
    // none) are tried too, and one is kept only when its route has fewer bends (a route through a
    // box always loses); on a tie the longer run wins
    const blocks = routeBlocks();
    let best = null, bestScore = Infinity;
    for (let n = SHEATH_RUN; n >= 0; n--) {
      const [qa, qb] = runs(n);
      const p = cleanRoute([...(qa ? [fa] : []), ...routeAround(qa || fa || cb.pts[0], Da, qb || fb || cb.pts[cb.pts.length - 1], Db, bodies), ...(qb ? [fb] : [])]);
      const hit = p.some((q, i) => i && blocks.some((r) => segHitsRect(p[i - 1], q, r)));
      // its bends, a turn right at a fanned end too (the band not leaving it straight on)
      const off = (F, D, Q) => (F && D && D !== 'face' && Q && (Q.x - F.x) * D.y - (Q.y - F.y) * D.x !== 0 ? 1 : 0);
      const score = (hit ? 1000 : 0) + Math.max(0, p.length - 2) + off(fa, Da, p[1]) + off(fb, Db, p[p.length - 2]);
      if (score < bestScore) { best = p; bestScore = score; }
      if (!fa && !fb) break; // no fanned end: nothing to shorten
    }
    pts = best;
  } else {
    // a fan end joins the clicked route: it takes the place of a first point close by, else leads
    // into it (after its straight run, REV-363)
    const join = (F, D, U, R) => {
      if (!F) return [U];
      const near = (P) => Math.max(Math.abs(U.x - P.x), Math.abs(U.y - P.y)) <= STRAIGHT_RUN;
      if (R) return near(R) ? [F, R] : [F, ...squareRoute(R, D, U, null)];
      if (near(F)) return [F];
      return squareRoute(F, D, U, null);
    };
    const mid = cb.pts.slice(1, -1), U0 = cb.pts[0], U1 = cb.pts[cb.pts.length - 1];
    pts = cb.pts.length === 1 ? [...join(fa, Da, U0, ra), ...join(fb, Db, U0, rb).reverse()]
      : [...join(fa, Da, U0, ra), ...mid, ...join(fb, Db, U1, rb).reverse()];
  }
  pts = cleanRoute(pts);
  if (pts.length < MIN_ROUTE_PTS) pts = twoRoutePts(pts[0], pts[pts.length - 1] || pts[0]);
  cb.pts = pts;
  for (const w of ms) {
    // a fanned end gets its fan bend; at an end that isn't fanned the lead keeps its own bends
    const k = legSplit(w), la = fa ? [fanBend(w, 'a', fa)].filter(Boolean) : w.pts.slice(0, k), lb = fb ? [fanBend(w, 'b', fb)].filter(Boolean) : w.pts.slice(k);
    w.pts = [...la, ...lb];
    w.mid = la.length;
  }
}
// REV-352 (routing phase 3): a move that breaks a route re-routes it. After each edit (once a drag
// is over) every plain wire and cable is compared with the last check: one whose ends moved, and
// that the move left slanted where it was square or put through the body of a box (any box, REV-362),
// is laid out square again, as a new one is (REV-351). That is an undo step of its own, after the
// move's. A Shift-move or a wire end dragged elsewhere sets state.routeFree, and nothing is re-routed
// for it; nor is a wire with a splice or a split. A view's routes are kept square the same way (REV-444).
let routeMark = null, routeMarkDoc = null, rerouteTimer = 0;
// Whether segment a-b passes through the inside of rectangle r (not just along its edge).
function segHitsRect(a, b, r) {
  const e = 0.05, x0 = r.x0 + e, y0 = r.y0 + e, x1 = r.x1 - e, y1 = r.y1 - e, dx = b.x - a.x, dy = b.y - a.y;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t1 - t0 > 1e-6;
}
const routeShape = (P, bodies) => ({
  square: P.every((p, i) => !i || p.x === P[i - 1].x || p.y === P[i - 1].y),
  crosses: P.some((p, i) => i && bodies.some((b) => segHitsRect(P[i - 1], p, b))),
});
const endKey = (r) => { const q = pinWorld(r); return q ? `${q.x},${q.y}` : '?'; };
function routeInfo() {
  // REV-362: a route through the body of any LRU or inline connector is broken, not only one it connects to
  const m = new Map(), doc = state.doc, bodies = routeBlocks(); // (its pins out to their tips too)
  for (const w of doc.wires) {
    if (w.cable != null) continue;
    const P = wirePath(w);
    if (P.length < 2) continue;
    // a 45 degree step off a shared pin isn't a slant (REV-386)
    const sh = routeShape(P, bodies);
    if (!sh.square) {
      const da = diagLead(w, 'a'), db = diagLead(w, 'b');
      sh.square = P.every((p, i) => !i || p.x === P[i - 1].x || p.y === P[i - 1].y || (i === 1 && da) || (i === P.length - 1 && db));
    }
    m.set(`w${w.id}`, { w, ends: `${endKey(w.a)}|${endKey(w.b)}`, fixed: w.pts.some((p) => p.splice || isRefPt(p)), ...sh });
  }
  for (const cb of doc.cables || []) {
    const ms = doc.wires.filter((w) => w.cable === cb.id);
    if (!ms.length || cb.pts.length < 2) continue;
    m.set(`c${cb.id}`, { cb, ends: ms.map((w) => `${endKey(w.a)}|${endKey(w.b)}`).join(';'), runOk: sheathRunsOk(cb, ms),
      fixed: cb.pts.some(isRefPt) || ms.some((w) => w.pts.some((p) => p.splice || isRefPt(p))),
      ...routeShape(cb.pts, bodies) });
  }
  return m;
}
// REV-368: whether cable cb's band runs at least SHEATH_RUN squares straight on out of each end
// where its conductors fan out of a box (REV-363), before it turns or turns back.
function sheathRunsOk(cb, ms) {
  const P = cb.pts;
  for (const [end, i0, step] of [['a', 0, 1], ['b', P.length - 1, -1]]) {
    const D = ms.map((w) => boxDir(w[end])).find(Boolean)?.D;
    if (!D || !fanEnd(ms, end)) continue;
    const S = P[i0];
    let run = 0;
    for (let i = i0 + step; i >= 0 && i < P.length; i += step) {
      const dx = P[i].x - S.x, dy = P[i].y - S.y, along = dx * D.x + dy * D.y;
      if (dx * D.y - dy * D.x !== 0 || along < run) break; // off the line, or back on itself
      run = along;
    }
    if (run < SHEATH_RUN) return false;
  }
  return true;
}
// A wire laid out afresh, square; its labels kept on the stretches it still has.
function rerouteWire(w) {
  const keep = { a: diagLead(w, 'a'), b: diagLead(w, 'b') }; // its 45 degree steps stay (REV-386)
  w.pts = [];
  delete w.labelCopies;
  shapeNewWire(w, keep);
  if ((w.labelSeg || 0) > w.pts.length) w.labelSeg = w.pts.length;
}
function rerouteCable(cb) {
  const P = cb.pts, n = P.length;
  const way = (p, q) => (p.x === q.x) === (p.y === q.y) ? null : { x: Math.sign(q.x - p.x), y: Math.sign(q.y - p.y) };
  shapeNewCable(cb, false, n > 1 ? { a: way(P[0], P[1]) || 'face', b: way(P[n - 1], P[n - 2]) || 'face' } : null);
  delete cb.labelCopies;
  if ((cb.labelSeg || 0) > cb.pts.length - 2) cb.labelSeg = Math.max(0, cb.pts.length - 2);
  for (const w of state.doc.wires) if (w.cable === cb.id) { delete w.labelCopies; if ((w.labelSeg || 0) > w.pts.length) w.labelSeg = w.pts.length; }
}
function scheduleReroute() {
  clearTimeout(rerouteTimer);
  rerouteTimer = setTimeout(() => { rerouteTimer = 0; rerouteBroken(); }, 0);
  invalidate(); // the frame it's checked before (REV-354)
}
// The routes in `now` that the change since `was` broke.
const brokenRoutes = (was, now) => [...now].filter(([k, n]) => {
  const o = was.get(k);
  return o && o.ends !== n.ends && !n.fixed && ((n.crosses && !o.crosses) || (o.square && !n.square) || (o.runOk && n.runOk === false));
}).map(([, n]) => n);
// REV-354: while a drag is on, the routes it breaks are shown re-routed at once. What each was is
// kept (its point lists themselves, which the drag goes on moving), and put back at the start of
// the next edit (touch) and when the drag ends; the re-route that counts is made then, as its own
// undo step.
let livePrev = null;
const LIVE_KEYS = ['pts', 'mid', 'labelSeg', 'labelT', 'labelCopies'];
const LIVE_DRAGS = new Set(['move', 'pinfree', 'matefree', 'stepeach', 'reorder', 'freeblock']);
function liveRestore() {
  if (!livePrev) return;
  if (livePrev.doc === state.doc) for (const [o, s] of livePrev.saved) for (const k of LIVE_KEYS) { if (s[k] === undefined) delete o[k]; else o[k] = s[k]; }
  livePrev = null;
}
function reroutePreview() {
  const was = routeMarkDoc === state.doc ? routeMark : null;
  if (!was || state.routeFree) return;
  const bad = brokenRoutes(was, routeInfo());
  if (!bad.length) return;
  const saved = new Map(), keep = (o) => { if (!saved.has(o)) saved.set(o, Object.fromEntries(LIVE_KEYS.map((k) => [k, o[k]]))); };
  for (const n of bad) {
    if (n.w) { keep(n.w); rerouteWire(n.w); continue; }
    keep(n.cb);
    for (const w of state.doc.wires) if (w.cable === n.cb.id) keep(w);
    rerouteCable(n.cb);
  }
  livePrev = { doc: state.doc, saved };
}
function rerouteBroken() {
  if (state.drag) { if (LIVE_DRAGS.has(state.drag.kind)) reroutePreview(); return; } // made once it's over
  if (state.dup || state.wire || state.cableDraft || state.cond) return;
  const now = routeInfo(), was = routeMarkDoc === state.doc ? routeMark : null, free = state.routeFree;
  state.routeFree = false;
  routeMark = now; routeMarkDoc = state.doc;
  if (!was || free) return;
  const bad = brokenRoutes(was, now);
  if (!bad.length) return;
  const snap = snapshot();
  for (const n of bad) { if (n.w) rerouteWire(n.w); else rerouteCable(n.cb); }
  pushUndo(snap);
  touch();
}
// REV-350: each such pin owns a zone, PIN_ZONE_OUT grid squares straight out from it and PIN_ZONE_SIDE
// above and below. The wire's bends in the zone (nearest the pin first, up to a splice or a split's
// end) are the rule's, whoever put them there: when the pin is placed or moves, the last of them is
// slid across into line with the pin, the rest of the wire following on as far as keeps it square,
// and the zone's bends before it go. So a bend that already makes a straight run is used as it is
// (one put in by hand included), and a bend left a square off by a Shift-move is put back in line
// instead of a second bend being added beside it. Only a wire with no bend in the zone gets a new one.
const PIN_ZONE_OUT = 5, PIN_ZONE_SIDE = 1;
// Make wire w's end at `end` leave pin outward `o` straight, by the bends in its zone. Returns false
// when it has none there (the caller then puts one in).
function pinZoneRepair(w, end, o) {
  const L = condLayout(w), mid = L ? legSplit(w) : 0, n = w.pts.length;
  // the wire's own bends from this end, in order, no further than its lead on a cable conductor
  const order = end === 'a' ? [...Array(L ? mid : n).keys()] : [...Array(n).keys()].reverse().filter((i) => !L || i >= mid);
  const rel = (X) => { const dx = X.x - o.P.x, dy = X.y - o.P.y; return { along: dx * o.D.x + dy * o.D.y, perp: dx * o.D.y - dy * o.D.x }; };
  const zone = [];
  for (const i of order) {
    const p = w.pts[i], q = rel(p);
    if (p.splice || isRefPt(p) || !(q.along > 0 && q.along <= PIN_ZONE_OUT && Math.abs(q.perp) <= PIN_ZONE_SIDE)) break;
    zone.push(i);
  }
  if (!zone.length) return false;
  const B = zone[zone.length - 1], perp = rel(w.pts[B]).perp;
  if (!perp && zone.length === 1) return true; // already straight out
  const idleWas = new Set([...idleBends(w)].map((i) => w.pts[i]));
  const orig = w.pts.map((p) => ({ ...p }));
  // across, into line with the pin (perp is measured along (D.y, -D.x))
  const sx = -perp * o.D.y, sy = perp * o.D.x;
  if (perp) {
    w.pts[B] = { ...w.pts[B], x: orig[B].x + sx, y: orig[B].y + sy };
    for (const [j, ax] of squareFollow(orig, B, end === 'a' ? 1 : -1)) {
      if (L && (end === 'a' ? j >= mid : j < mid)) break; // a conductor's lead only
      w.pts[j] = { ...w.pts[j], x: orig[j].x + (ax === 'x' ? sx : 0), y: orig[j].y + (ax === 'y' ? sy : 0) };
    }
  }
  const turn = w.pts[B]; // the zone's bend stays, in line or not: it holds the run's place for next time
  for (const i of zone.slice(0, -1).sort((a, b) => b - a)) dropBend(w, i);
  tidyBends(w, new Set(w.pts.flatMap((p, i) => (idleWas.has(p) || p === turn ? [i] : []))));
  return true;
}
function straightRuns(now, endsBefore, moved, only = null, endMoved = () => false) {
  if (!endsBefore) return;
  const doc = state.doc, count = new Map();
  for (const w of doc.wires) for (const r of [w.a, w.b]) { const k = `${r.c}:${r.p}`; count.set(k, (count.get(k) || 0) + 1); }
  const outward = pinOutward;
  for (const w of doc.wires) {
    if (only && !only.has(w.id)) continue; // a view's new wires only (REV-285)
    for (const end of ['a', 'b']) {
      const r = w[end], k = `${r.c}:${r.p}`;
      if (isShieldPin(r) || !now.has(k) || count.get(k) !== 1) continue;
      if (endsBefore.get(`${w.id}:${end}`) === k && !moved(r) && !endMoved(w, end)) continue; // not new here, and not moved
      const o = outward(r);
      if (!o) continue;
      if (pinZoneRepair(w, end, o)) continue;
      const path = wirePath(w);
      if (path.length < 2) continue;
      const Q = end === 'a' ? path[1] : path[path.length - 2], dx = Q.x - o.P.x, dy = Q.y - o.P.y;
      if (dx * o.D.y - dy * o.D.x === 0 && dx * o.D.x + dy * o.D.y > 0) continue; // already straight out
      const N = { x: o.P.x + o.D.x * STRAIGHT_RUN, y: o.P.y + o.D.y * STRAIGHT_RUN };
      if (end === 'a') {
        const mid = legSplit(w);
        w.pts.unshift(N);
        if (w.cable != null) w.mid = mid + 1;
        for (const at of labelSpots(w)) if (at.labelSeg > 0) at.labelSeg++;
      } else w.pts.push(N);
    }
  }
}

// ---------- symbols & transforms ----------
function symbolFor(comp) {
  // a part's values that change its drawing (a lamp's light color) are part of the cache key
  const tx = comp.text != null ? textLabelText(comp.text) : '';
  const key = `${comp.seq}|${comp.pos || 0}|${comp.light || ''}|${tx}|${comp.size ?? ''}|${comp.w ?? ''}|${comp.align || ''}${comp.bold ? 'b' : ''}${comp.italic ? 'i' : ''}${comp.frame ? 'f' : ''}|${typeof notesSymKey === 'function' ? notesSymKey(comp) : ''}`;
  let s = symCache.get(comp);
  if (s && s._seq === key) return s;
  const r = resolveSeq(comp.seq);
  s = r.kind === 'box' ? buildBox(comp)
    : r.kind === 'notes' ? buildNotes(comp) : r.kind === 'flag' ? buildFlag(comp)
    : r.kind === 'text' ? buildSymbol('text', { text: tx, size: comp.size, align: comp.align, bold: comp.bold, italic: comp.italic, frame: comp.frame, w: comp.w })
    : buildSymbol(r.kind, comp.light || comp.pos ? { ...r.params, light: comp.light, pos: comp.pos || 0 } : r.params);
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
// Where a box can be clicked (REV-204, REV-205), in world grid units: three rectangles at most, its
// body and a flank on each side that has a connector. A flank runs from the box's edge out to the
// pin tips, from its first connector's name to the end of its last connector (the gaps between
// connectors included), and reaches a little into the body so there's no seam. A flank whose top or
// bottom is within BOX_HIT_SNAP (one grid) of the body's is taken to it, so there's no small step.
// Empty space beside a lopsided box isn't the box. Null for any other part.
const BOX_HIT_IN = 0.2, BOX_HIT_SNAP = 1; // grid units: the overlap, and one grid
function boxHitRects(comp) {
  const sym = symbolFor(comp), bx = sym.box;
  if (!bx) return null;
  const toW = (x0, y0, x1, y1) => {
    const a = xf(comp, sym, x0, y0), b = xf(comp, sym, x1, y1);
    return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
  };
  // a plug and receptacle pair is one area round whichever halves are drawn (REV-235)
  if (comp.mate) {
    const os = bx.outlines;
    if (!os.length) return [toW(0, 0, bx.inner, bx.H)];
    return [toW(Math.min(...os.map((o) => o.x0)), Math.min(...os.map((o) => o.top)), Math.max(...os.map((o) => o.x1)), Math.max(...os.map((o) => o.bottom)))];
  }
  const out = [toW(0, 0, bx.inner, bx.H)];
  for (const side of ['L', 'R']) {
    const os = bx.outlines.filter((o) => o.side === side);
    if (!os.length) continue; // no connector on this side: no flank
    let y0 = Math.min(...os.map((o) => o.top - 0.6)), y1 = Math.max(...os.map((o) => o.bottom));
    if (y0 - 0 <= BOX_HIT_SNAP) y0 = 0;
    // the "+N hidden" row at the body's foot doesn't count against the snap (REV-206)
    if (bx.H - (bx.hiddenNote ? 1 : 0) - y1 <= BOX_HIT_SNAP) y1 = bx.H;
    const [x0, x1] = side === 'L' ? [-bx.LL, BOX_HIT_IN] : [bx.inner - BOX_HIT_IN, bx.inner + bx.RL];
    out.push(toW(x0, y0, x1, y1));
  }
  return out;
}
const rectsMeet = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
// The bodies of the boxes drawn over a part: those after it in the list that reach its bounds.
// Whatever of the part lies under them is hidden and can't be clicked (REV-50).
// What hides the parts under it (REV-50): a box's body, or a framed text label's filled frame
// (REV-122). An unframed text label is see-through.
const coverOf = (c) => boxBody(c) || (c.frame && kindOf(c) === 'text' ? worldBounds(c) : null);
function boxesOver(comp, comps = state.doc.comps) {
  // a part's label and pin texts can reach past its outline: a cover near it counts (clipping one
  // that doesn't meet them changes nothing)
  const i = comps.indexOf(comp), b = worldBounds(comp), m = 6, out = [];
  const wb = { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m };
  // text labels are over every part (REV-127): a framed one covers whatever its order
  const isText = isAnnot(comp);
  comps.forEach((o, j) => {
    if (o === comp || (j < i && (isText || !isAnnot(o)))) return;
    if (!isText && j > i || isAnnot(o)) { const r = coverOf(o); if (r && rectsMeet(r, wb)) out.push(r); }
  });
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
// Standard wire gauge sizes (shown as 22ga, REV-283), thinnest first, so "up" goes towards 4/0 (0000). Stored as these strings.
const GAUGES = ['30', '28', '26', '24', '22', '20', '18', '16', '14', '12', '10', '8', '6', '4', '2', '1', '1/0', '2/0', '3/0', '4/0'];
// "0000", "4/0", "4-0" -> "4/0"; "22", "22ga", "22 GA", "22 AWG" -> "22"; anything else -> null
function parseGauge(s) {
  const t = String(s ?? '').trim().toUpperCase().replace(/\s*(AWG|GA)$/, '');
  if (!t) return null;
  if (/^0{1,4}$/.test(t)) return `${t.length}/0`;
  let m = t.match(/^([1-4])\s*[/-]\s*0$/);
  if (m) return `${m[1]}/0`;
  m = t.match(/^\d{1,2}$/);
  return m && Number(t) >= 1 && Number(t) <= 40 ? String(Number(t)) : null;
}
// A gauge as a number on the gauge scale: 22 -> 22, 1/0 -> 0, 4/0 -> -3.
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
  gauge: { title: 'Gauge', wire: (w) => (wireGauge(w) ? `${wireGauge(w)}ga` : ''), cable: (cb) => (cb.gauge ? `${cb.gauge}ga` : '') },
  color: { title: 'Color', wire: colorText },
  // every conductor counts, drain wires included
  conductors: { title: 'Conductors', cable: (cb) => `${masterConductors(cb)}C` }, // the master's count, in a view too (REV-289)
  shield: { title: 'Shield', wire: (w) => (wireShielded(w) ? 'SHLD' : ''), cable: (cb) => (cb.shield ? 'SHLD' : '') },
  rating: { title: 'Rating', comp: (c) => (c.rating ? `${c.rating}A` : '') },
  part: { title: 'Part', comp: (c) => c.template?.name || resolveSeq(c.seq)?.name || '' },
};
// What a variable reads for `obj` (a wire, cable or comp: `kind`), or undefined if it doesn't apply.
function varValue(name, kind, obj) {
  if (kind === 'text') return TEXT_VARS[name]?.value(); // a text label's are drawing-wide (REV-110)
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
// A text label's drawing-wide variables (REV-110): the drawing's name, today's date (as the printed
// title block writes it) and the drawing's revision. Unknown {words} stay as typed, and nothing else
// is tidied, so a label's spacing and lines stay as typed.
const TEXT_VARS = {
  file: { title: 'Drawing name', value: () => state.fileName || '' },
  date: { title: 'Date', value: () => new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) },
  rev: { title: 'Revision', value: () => (masterDoc().rev ? `Rev. ${masterDoc().rev}` : '') }, // the drawing's, in a view too (REV-394: "Rev. A")
};
const textLabelText = (raw) => String(raw ?? '').replace(/\n+$/, '').replace(/\{(\w+)\}/g, (m, n) => (TEXT_VARS[n] ? TEXT_VARS[n].value() : m));
// A text label's colors (REV-111): its text, frame and leader. The first is the default.
const TEXT_COLORS = [['', 'Black', '#1d2125'], ['muted', 'Grey', '#7a8089'], ['red', 'Red', '#c8423b'], ['blue', 'Blue', '#1c64d8'], ['green', 'Green', '#2f9e44']];
const textInk = (c) => (TEXT_COLORS.find((t) => t[0] === (c.color || '')) || TEXT_COLORS[0])[2];
const wireText = (w) => labelText(w.label, 'wire', w);
const cableText = (cb) => labelText(cb.label, 'cable', cb);
const compText = (c) => labelText(c.label, 'comp', c);
// What the auto label button puts in, for each kind of thing.
function autoLabel(kind, obj) {
  if (kind === 'ref') return 'To {far}'; // a split's reference (REV-327)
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
// a text label's size (REV-105)
const TEXT_SIZE_P = { key: 'size', title: 'Text size', unit: 'px', steps: [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96], from: 12 };
// A switch's lever positions (REV-421), the first being how it's drawn by default; c.pos is the
// index of the one it's in (left out at 0). Single throw: off or on; double throw: NC, off (centre)
// or NO; a push button: at rest or pressed; a rotary switch: each contact in turn.
function switchPositions(c) {
  const r = c && resolveSeq(c.seq), p = r?.params || {};
  if (r?.kind === 'switch') return (p.t || 1) === 1 ? ['Off', 'On'] : ['NC', 'Off', 'NO'];
  if (r?.kind === 'push') return ['At rest', 'Pressed'];
  if (r?.kind === 'rotary' || r?.kind === 'slide') return Array.from({ length: p.n || 4 }, (_, i) => String(i + 1));
  return null;
}
const switchPos = (c) => { const n = switchPositions(c)?.length || 1; return Math.min(n - 1, Math.max(0, Math.round(c.pos || 0))); };
// Put a switch in position i (wrapping round), or the next one.
function setSwitchPos(c, i = switchPos(c) + 1) {
  const n = switchPositions(c)?.length;
  if (!n) return;
  i = ((i % n) + n) % n;
  if (i) c.pos = i; else delete c.pos;
}
const PART_PARAMS = { fuse: [RATING], breaker: [RATING], fuselink: [RATING], limiter: [RATING], lamp: [LIGHT], pttlamp: [LIGHT], text: [TEXT_SIZE_P] };
const partParams = (c) => PART_PARAMS[kindOf(c)] || [];
function stepNumber(v, dir, steps, from) {
  if (!(v > 0)) return from;
  if (dir > 0) return steps.find((x) => x > v + 1e-9) ?? v;
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < v - 1e-9) return steps[i];
  return v;
}
const CABLE_COLORS = [['WHT', null], ['WHT', 'BLU'], ['WHT', 'ORN'], ['WHT', 'GRN'], ['WHT', 'RED'], ['WHT', 'BLK'], ['WHT', 'YEL'], ['WHT', 'VIO'], ['WHT', 'GRY']];
const cableMembers = (cb) => state.doc.wires.filter((w) => w.cable === cb.id).sort((a, b) => a.ci - b.ci);
// A shielded single wire: a cable of one conductor. In a view, a cable showing only one of its
// conductors is still a cable: it counts the master's conductors (REV-289).
const masterConductors = (cb) => masterDoc().wires.filter((w) => w.cable === cb.id).length;
const isSolo = (cb) => cableMembers(cb).length === 1 && masterConductors(cb) === 1;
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
  // the lead-A count as it's drawn (a stale, larger one would move the new bend to lead A: REV-229)
  const mid = legSplit(w);
  w.pts.splice(t.pt, 0, P);
  if (w.cable != null) w.mid = t.legA ? mid + 1 : mid;
  for (const at of labelSpots(w)) if (at.labelSeg > seg) at.labelSeg++;
  return { arr: w.pts, i: t.pt, item: { t: 'cp', id: w.id, i: t.pt } };
}
// A shielded wire's path runs through its route, so route edits shift its label's segment.
function routeShift(cb, i, delta) {
  if (!isSolo(cb) || cb.pts.length < 2) return;
  const w = cableMembers(cb)[0], p = legSplit(w) + 1 + i;
  for (const at of labelSpots(w)) if (at.labelSeg >= p) at.labelSeg = Math.max(0, at.labelSeg + delta);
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
  for (const at of labelSpots(cb)) if (at.labelSeg >= i) at.labelSeg++;
  return i;
}
function removeRoutePt(cb, i) {
  if (cb.pts.length <= MIN_ROUTE_PTS) return; // a cable always keeps two route points
  if (isRefPt(cb.pts[i])) return; // a split's end goes only with Join (REV-326)
  routeShift(cb, i, -1);
  cb.pts.splice(i, 1);
  for (const at of labelSpots(cb)) if (at.labelSeg >= i && at.labelSeg > 0) at.labelSeg--;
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
    const pin = pinsWireStyle(a, ends[i]);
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
// The wire properties a box pin defines (REV-333): its lead color (color and tracer) and its gauge,
// only those it has, or null when it has none. A wire drawn to or from the pin takes them over
// everything else; where both ends define one, the end the wire started at wins (pinsWireStyle).
function pinWireStyle(ref) {
  const c = ref && getComp(ref.c);
  const pin = c?.pins?.find((p) => p.id === ref.p);
  if (!pin) return null;
  const o = { ...(pin.lead ? parseWireColor(pin.lead) : null) };
  const g = String(pin.gauge || '').trim().toUpperCase().replace(/\s*(GA|AWG)\.?$/, '').trim();
  if (GAUGES.includes(g)) o.gauge = g;
  return Object.keys(o).length ? o : null;
}
// Both ends' properties, the start's winning each one both define.
const pinsWireStyle = (a, b) => { const s = { ...pinWireStyle(b), ...pinWireStyle(a) }; return Object.keys(s).length ? s : null; };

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
  delete w.labelCopies; // its copies' stretches are the route's now (REV-314)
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
      for (const at of labelSpots(w)) { at.labelSeg = Math.max(0, segs - Math.min(segs, at.labelSeg || 0)); at.labelT = 1 - (at.labelT ?? 0.5); }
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
  // an end where every conductor leaves one side of a box fans out of it (REV-323)
  const fa = fanEnd(ws, 'a'), fb = fanEnd(ws, 'b');
  if (fa && fb && !eqP(fa, fb)) pts = [fa, fb];
  else if (fa && !eqP(fa, pts[pts.length - 1])) pts[0] = fa;
  else if (fb && !eqP(fb, pts[0])) pts[pts.length - 1] = fb;
  const cb = newCable(pts);
  order.forEach((w, i) => {
    const last = w.pts.length; // the old path's last segment: a label there stays on the B lead
    const onB = (w.labelSeg || 0) >= last && last > 0;
    const ba = fa && fanBend(w, 'a', fa), bb = fb && fanBend(w, 'b', fb);
    Object.assign(w, { cable: cb.id, ci: i, pts: [...(ba ? [ba] : []), ...(bb ? [bb] : [])], mid: ba ? 1 : 0, labelSeg: 0 });
    if (onB) w.labelSeg = wirePath(w).length - 2;
    delete w.labelCopies;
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
  // high density: the middle row half a contact over towards contact 1, the last row under the
  // first (shift: each row's start, in half contacts, REV-198)
  { key: 'DE-15HD', name: 'D-sub DE-15 high density', contacts: 15, rows: [5, 5, 5], shift: [0, -1, 0] },
  { key: 'DA-26HD', name: 'D-sub DA-26 high density', contacts: 26, rows: [9, 9, 8], shift: [0, -1, 0] },
  { key: 'DB-44HD', name: 'D-sub DB-44 high density', contacts: 44, rows: [15, 15, 14], shift: [0, -1, 0] },
  { key: 'DC-62HD', name: 'D-sub DC-62 high density', contacts: 62, rows: [21, 21, 20], shift: [0, -1, 0] },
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
  ['brown', 'Brown', '#8a5a36'],
  // ten more, so a template's groups can each have their own (REV-162)
  ['sky', 'Sky', '#38a8e4'], ['navy', 'Navy', '#24408e'], ['lime', 'Lime', '#86c232'], ['coral', 'Coral', '#f07a62'],
  ['plum', 'Plum', '#6e2f70'], ['olive', 'Olive', '#717c26'], ['maroon', 'Maroon', '#8e2436'], ['mint', 'Mint', '#4fcaa8'],
  ['tan', 'Tan', '#c4a078'], ['slate', 'Slate', '#55667e'],
  ['gray', 'Gray', '#7d8288'], // last: kept for unused pins
];
const groupColorHex = (v) => GROUP_COLORS.find((g) => g[0] === v)?.[2] || null;
// A color mixed toward black (t < 0) or white (t > 0), as a hex.
function shadeHex(hex, t) {
  const n = parseInt(String(hex || '').slice(1), 16);
  if (!Number.isFinite(n) || String(hex).length !== 7) return hex;
  const to = t < 0 ? 0 : 255, k = t < 0 ? -t * 0.45 : t * 0.5;
  const ch = (v) => Math.round(v + (to - v) * k).toString(16).padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}
// A sub-group's color (REV-193): a shade of its group's, darkest first through lightest, so the
// sub-groups of one group read apart and still as that group. One sub-group alone is a dark shade,
// apart from the group's own pins.
function subColorHex(c, sid) {
  const g = (c.groups || []).find((x) => (x.subs || []).some((s) => s.id === sid)), hex = g && groupColorHex(g.color);
  if (!hex) return null;
  const n = g.subs.length, i = g.subs.findIndex((s) => s.id === sid);
  if (n === 1) return shadeHex(hex, -0.6);
  // n + 1 even steps from dark to light, less the one nearest the group's own color
  const ts = Array.from({ length: n + 1 }, (_, k) => -1 + (2 * k) / n);
  let mid = 0;
  ts.forEach((t, k) => { if (Math.abs(t) < Math.abs(ts[mid])) mid = k; });
  ts.splice(mid, 1);
  return shadeHex(hex, ts[i]);
}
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
// Where each of connFace's rows starts, in contacts from the face's left edge (REV-198): a type's
// own shift (high density), else each row centred on the widest. Turned with the rows for sockets
// and a 180° mounting.
function connFaceStarts(g) {
  const t = connType(g?.type);
  if (!t?.rows) return null;
  const K = Math.max(...t.rows);
  let st = t.shift ? t.rows.map((n, i) => t.shift[i] / 2) : t.rows.map((n) => (K - n) / 2);
  const min = Math.min(...st);
  st = st.map((s) => s - min);
  const W = Math.max(...t.rows.map((n, i) => st[i] + n));
  let rows = t.rows.map((n, i) => ({ s: st[i], n }));
  const flip = (r) => ({ s: W - r.s - r.n, n: r.n });
  if (g.gender === 'sockets') rows = rows.map(flip);
  if (Number(g.rot) === 180) rows = rows.reverse().map(flip);
  return { starts: rows.map((r) => r.s), width: W };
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
  if (!g) { g = { id: mk('g'), name: 'Unused' }; c.groups = [...(c.groups || []), g]; }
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
  hidePins(c, made.map((p) => p.id)); // unused contacts start hidden (REV-151)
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

// A group is in one connector (REV-189): LRU > connector > group > sub-group is one chain. A group
// with pins in several connectors (an older file or template, or pins moved to another connector)
// keeps the connector with most of its pins; its pins in each other connector become a group of
// their own there, "Name (connector)", with its color and its sub-groups. Ids follow from the
// group's and connector's, so the same split always makes the same groups (and a pin moved later
// joins the one already made).
function splitGroupsByConnector(c) {
  for (const g of [...c.groups]) {
    const by = new Map();
    for (const p of c.pins) if (p.group === g.id) { const k = p.conn || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
    if (by.size < 2) continue;
    const keys = [...by.keys()], main = keys.reduce((a, b) => (by.get(b).length > by.get(a).length ? b : a));
    for (const k of keys) {
      if (k === main) continue;
      const id = `${g.id}~${k || 'none'}`;
      let ng = boxGroup(c, id);
      if (!ng) {
        ng = { ...structuredClone(g), id, name: `${g.name || 'Group'} (${boxConn(c, k)?.name || 'no connector'})` };
        delete ng.subs;
        c.groups.splice(c.groups.indexOf(g) + 1, 0, ng);
      }
      for (const p of by.get(k)) {
        p.group = id;
        const s = p.sub && (g.subs || []).find((x) => x.id === p.sub);
        if (!s) { delete p.sub; continue; }
        const sid = `${s.id}~${k || 'none'}`;
        if (!(ng.subs || []).some((x) => x.id === sid)) ng.subs = [...(ng.subs || []), { ...structuredClone(s), id: sid }];
        p.sub = sid;
      }
    }
  }
}
// The connector a group is in (REV-189), or null for a group of pins in no connector.
const groupConn = (c, gid) => boxConn(c, c.pins.find((p) => p.group === gid && p.conn)?.conn);
// Tidy a box: drop empty or unknown connectors and groups, and put its pins in tree order (8.10):
// each connector's pins together on each side, each group's together in each container, each
// sub-group's together in its group, and rows renumbered.
function packBox(c) {
  c.conns = Array.isArray(c.conns) ? c.conns : [];
  c.groups = Array.isArray(c.groups) ? c.groups : [];
  const conns = new Set(c.conns.map((g) => g.id)), groups = new Set(c.groups.map((g) => g.id));
  for (const p of c.pins) {
    if (p.conn && !conns.has(p.conn)) delete p.conn;
    if (p.group && !groups.has(p.group)) delete p.group;
    if (p.sub && !pinSub(c, p)) delete p.sub;
  }
  splitGroupsByConnector(c);
  // the tree on each side (8.10, js/pintree.js): each connector's block, each group's block in a
  // container and each sub-group gathered where its first pin is, then numbered in drawn order
  for (const side of ['L', 'R']) flattenSide(parseSide(c, side), side);
  const usedC = new Set(c.pins.map((p) => p.conn).filter(Boolean)), usedG = new Set(c.pins.map((p) => p.group).filter(Boolean));
  c.conns = c.conns.filter((g) => usedC.has(g.id));
  c.groups = c.groups.filter((g) => usedG.has(g.id));
  // only real gaps (REV-217); those of blocks that are gone go in gapsStay, which first hands them
  // on to the block after (REV-264)
  if (c.gaps) {
    for (const k of Object.keys(c.gaps)) if (!(Math.round(c.gaps[k]) > 0)) delete c.gaps[k];
    if (!Object.keys(c.gaps).length) delete c.gaps;
  }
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
// ---------- hidden pins (REV-151) ----------
// A box keeps one list of hidden pins, c.hiddenPins (pin ids), changed only by Hide unused and Show
// unused (on the whole LRU, or on the picked pins). Nothing hides or shows by itself: a wire coming
// off a pin leaves it shown, and a wire landing on a listed pin takes it off the list. The list is
// always replaced, never changed in place (hiddenSet caches it as a set).
const hiddenSets = new WeakMap();
function hiddenSet(c) {
  const a = c.hiddenPins;
  if (!a?.length) return null;
  let s = hiddenSets.get(a);
  if (!s) { s = new Set(a); hiddenSets.set(a, s); }
  return s;
}
function setHiddenPins(c, ids) {
  const keep = new Set(c.pins.map((p) => p.id)), list = [...new Set(ids)].filter((id) => keep.has(id));
  if (list.length) c.hiddenPins = list; else delete c.hiddenPins;
}
// In a view (c.viewPins: the pins it's about), c.shownPins lists the others shown by hand (REV-441).
function setShownPins(c, ids) { if (ids.length) c.shownPins = [...new Set(ids)]; else delete c.shownPins; }
function hidePins(c, ids) {
  setHiddenPins(c, [...(c.hiddenPins || []), ...ids]);
  if (c.shownPins) setShownPins(c, c.shownPins.filter((id) => !ids.includes(id)));
}
function showPins(c, ids) {
  const out = new Set(ids);
  setHiddenPins(c, (c.hiddenPins || []).filter((id) => !out.has(id)));
  if (c.viewPins) setShownPins(c, [...(c.shownPins || []), ...ids.filter((id) => !c.viewPins.includes(id))]);
}
// The pins not drawn now, the way Hide and Show count them: the hidden list, or in a view every pin
// the view isn't showing (REV-441).
function pinsNotShown(c) {
  if (!c.viewPins) return hiddenSet(c) || new Set();
  const wired = boxWiredPins(c);
  return new Set(c.pins.filter((p) => pinHidden(c, p, wired)).map((p) => p.id));
}
// The old ways of hiding (the box's "Hide unused pins", a connector's, group's or sub-group's
// "Hide"), still in older files and templates: the pins they hid, unwired, go on the list, and the
// settings go.
function hidingToList(c, wired) {
  const old = c.hideUnused || (c.conns || []).some((g) => g.hidden) || (c.groups || []).some((g) => g.hidden || (g.subs || []).some((s) => s.hidden));
  if (!old) return false;
  const ids = (c.pins || []).filter((p) => !wired.has(p.id) && (c.hideUnused || boxGroup(c, p.group)?.hidden || pinSub(c, p)?.hidden || boxConn(c, p.conn)?.hidden)).map((p) => p.id);
  delete c.hideUnused;
  for (const g of c.conns || []) delete g.hidden;
  for (const g of c.groups || []) { delete g.hidden; for (const s of g.subs || []) delete s.hidden; }
  hidePins(c, ids);
  return true;
}
// After every edit: old settings into the list, and wired pins off it.
function syncHiddenPins() {
  if (shownMaster) return; // a view's boxes show the view's pins (c.viewPins)
  for (const c of state.doc.comps) {
    if (!Array.isArray(c.pins)) continue;
    const old = c.hideUnused || c.hiddenPins?.length || (c.conns || []).some((g) => g.hidden) || (c.groups || []).some((g) => g.hidden || (g.subs || []).some((s) => s.hidden));
    if (!old) continue;
    const wired = boxWiredPins(c);
    hidingToList(c, wired);
    if (c.hiddenPins?.some((id) => wired.has(id))) showPins(c, [...wired]);
  }
}
// Is this pin hidden? (On the box's list and not wired.)
function pinHidden(c, p, wired) {
  if (p.ghost) return false; // where a dragged pin was, drawn faintly while it's dragged (LRU-202)
  // a box in a view shows the pins the view is about (c.viewPins, see js/views.js) and those shown by
  // hand (c.shownPins, REV-441), less the ones on the view's own hidden list (REV-155), and its wired ones
  // a plug and receptacle pair's halves keep their rows together (REV-226): a pin shows while its
  // mating pin does
  const q = c.mate ? matePairId(c, p.id) : null;
  if (c.viewPins) {
    const on = (id) => wired.has(id) || ((c.viewPins.includes(id) || !!c.shownPins?.includes(id)) && !hiddenSet(c)?.has(id));
    return !on(p.id) && !(q && on(q));
  }
  return !!hiddenSet(c)?.has(p.id) && !wired.has(p.id) && !(q && wired.has(q));
}
// Does anything on the box hide pins? (Then the wired pins are needed to tell which show.)
const boxHides = (c) => !!c.viewPins || !!c.hiddenPins?.length;
// Where everything goes on the drawn box. Returns:
//   rows: pin id -> display row (hidden pins are absent)
//   heads: [{ conn, side, row, last }] - each connector block's header row and its last row (= row
//          if no visible pins); a connector split across the box has one head on each side
//   end: { L, R } - first free row after each side's last block (where the side's + goes)
//   used: { L, R } - rows the side's pins and headers take up (sizes the box)
//   lastIsConn: { L, R }
//   hidden: group id ('' for no group) -> number of hidden pins; hiddenCount: all of them
// A connector's block on a side, and a group's block, can sit lower than packed (REV-217): `c.gaps`
// holds the extra rows above each, by key (blockKey). Part of a box's arrangement, like pin order.
// The key of a block's blank rows above it: a connector (k), a group (g), and inside a group a pin
// in no sub-group (p) or a sub-group (s) (REV-264)
const blockKey = (kind, id, side) => `${{ conn: 'k', group: 'g', pin: 'p', sub: 's' }[kind] || 'g'}:${id}:${side}`;
const gapOf = (c, kind, id, side) => Math.max(0, Math.round(c.gaps?.[blockKey(kind, id, side)] || 0));
// An LRU box's layout from its slots (REV-320): the same rows the old layout drew. Also each side's
// slots (slots) and the rows each takes (heights: a blank row counts only in a block that shows).
function slotLayout(c) {
  const rows = new Map(), heads = [], end = {}, used = {}, lastIsConn = {}, hidden = new Map(), tops = new Map(), slots = {}, heights = {};
  const wired = boxHides(c) ? boxWiredPins(c) : null, byId = new Map(c.pins.map((p) => [p.id, p]));
  const shows = (p) => !!p && !(wired && pinHidden(c, p, wired));
  let hiddenCount = 0;
  for (const side of ['L', 'R']) {
    const sl = slotsOf(c, side), n = sl.length;
    // which connector runs and group runs show a pin
    const kr = [], gr = [], kShow = [], gShow = [];
    let ci = -1, gi = -1;
    sl.forEach((t, i) => {
      const k = slotKind(t);
      if (k === 'k') ci++; else if (k === 'g') gi++;
      kr[i] = ci; gr[i] = gi;
      if (k === 'p' && shows(byId.get(slotId(t)))) { kShow[ci] = true; gShow[gi] = true; }
    });
    // a blank row belongs to the block starting at the next slot that isn't blank, and is drawn
    // only if that block shows; none at the end
    const owner = new Array(n).fill(-1);
    for (let i = n - 1, o = -1; i >= 0; i--) { if (sl[i] === SPACE) owner[i] = o; else o = i; }
    const h = new Array(n).fill(0);
    let r = 0, any = false, head = null, lastConn = false, pinBefore = false;
    for (let i = 0; i < n; i++) {
      const t = sl[i], k = slotKind(t);
      if (t === SPACE) {
        const o = owner[i];
        if (o >= 0 && kShow[kr[o]] && (slotKind(sl[o]) === 'k' || gShow[gr[o]])) { h[i] = 1; r++; }
        continue;
      }
      if (k === 'k') {
        if (!kShow[kr[i]]) continue; // a connector with nothing showing on this side draws nothing there
        const cn = slotId(t), blank = any ? 1 : 0; // a blank row on either side of a connector
        h[i] = blank + (cn ? 1 : 0);
        r += blank;
        if (cn) { head = { conn: cn, side, row: r, last: r }; heads.push(head); tops.set(blockKey('conn', cn, side), r); r++; any = true; }
        else head = null;
        lastConn = !!cn; pinBefore = false;
        continue;
      }
      if (k === 'g') {
        if (!kShow[kr[i]] || !gShow[gr[i]]) continue;
        // a blank row between groups; a group's name on the row above its pins
        const sep = pinBefore ? 1 : 0, g = slotId(t);
        h[i] = sep; r += sep;
        if (g) tops.set(blockKey('group', g, side), r - 1);
        continue;
      }
      const p = byId.get(slotId(t));
      if (!p) continue;
      if (!kShow[kr[i]] || !shows(p)) {
        const g = p.group && boxGroup(c, p.group) ? p.group : '';
        hidden.set(g, (hidden.get(g) || 0) + 1); hiddenCount++;
        continue;
      }
      rows.set(p.id, r); h[i] = 1;
      if (head) head.last = r;
      r++; any = true; pinBefore = true;
    }
    lastIsConn[side] = lastConn;
    used[side] = r;
    end[side] = r + (lastConn ? 1 : 0);
    slots[side] = sl; heights[side] = h;
  }
  return { rows, heads, end, used, lastIsConn, hidden, hiddenCount, tops, slots, heights };
}
// A plug and jack pair's layout (and any box an older path reaches): rows from its gaps.
function boxLayout(c) {
  if (slotBox(c)) return slotLayout(c);
  const rows = new Map(), heads = [], end = {}, used = {}, lastIsConn = {}, hidden = new Map(), tops = new Map();
  const wired = boxHides(c) ? boxWiredPins(c) : null;
  let hiddenCount = 0;
  for (const side of ['L', 'R']) {
    let r = 0, prev = undefined, any = false, head = null, lastG = undefined, lastS = undefined;
    // a connector with nothing showing on this side draws nothing there, not even its header
    const shows = new Set(wired ? sidePins(c, side).filter((p) => p.conn && !pinHidden(c, p, wired)).map((p) => p.conn) : []);
    for (const p of sidePins(c, side)) {
      if (wired && p.conn && !shows.has(p.conn)) {
        const g = p.group && boxGroup(c, p.group) ? p.group : '';
        hidden.set(g, (hidden.get(g) || 0) + 1); hiddenCount++;
        continue;
      }
      const cn = p.conn && boxConn(c, p.conn) ? p.conn : null;
      if (cn !== prev) {
        if (any && (cn || prev)) r++; // a blank row on either side of a connector
        if (cn) { r += gapOf(c, 'conn', cn, side); head = { conn: cn, side, row: r, last: r }; heads.push(head); tops.set(blockKey('conn', cn, side), r); r++; any = true; }
        prev = cn; lastG = undefined; lastS = undefined;
      }
      const g = p.group && boxGroup(c, p.group) ? p.group : '';
      if (wired && pinHidden(c, p, wired)) { hidden.set(g, (hidden.get(g) || 0) + 1); hiddenCount++; continue; }
      if (lastG !== undefined && g !== lastG) r++; // a blank row between groups
      // a group's block: its extra rows above (REV-217); its top is its name's row, the one above its first pin
      if (g && g !== lastG) { r += gapOf(c, 'group', g, side); tops.set(blockKey('group', g, side), r - 1); }
      // inside a group, a pin (or a sub-group, at its first pin) can sit lower, with blank rows above
      // it (REV-264); a sub-group's own pins stay together
      const sub = p.sub || '';
      // pins in no group too, in a connector or free on the box (REV-267)
      if (!c.mate && (!g || !sub || sub !== lastS)) r += gapOf(c, g && sub ? 'sub' : 'pin', (g && sub) || p.id, side);
      lastS = g ? sub : undefined;
      lastG = g;
      // a plug and jack pair's row can sit lower, with blank rows above it (REV-253)
      if (c.mate && typeof mateRowGap === 'function') r += mateRowGap(c, mateKeyOf(p.id));
      rows.set(p.id, r);
      if (cn) head.last = r;
      r++; any = true;
    }
    lastIsConn[side] = !!prev;
    used[side] = r;
    end[side] = r + (prev ? 1 : 0);
  }
  return { rows, heads, end, used, lastIsConn, hidden, hiddenCount, tops };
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
// The pin layout, for telling whether a drop changed anything.
const pinOrder = (c) => JSON.stringify(c.pins.map((p) => [p.side, p.row, p.conn || '', p.group || '', p.sub || '']));

// Pins in drawn order: left side first, then top to bottom.
const pinBlock = (c, ids) => c.pins.filter((p) => ids.includes(p.id)).sort((a, b) => (a.side === b.side ? a.row - b.row : a.side === 'L' ? -1 : 1));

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
// (Ctrl+Shift+G is ungroupMove in js/pintree.js)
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
// In a view, pins that meet are joined only where the master joins them (REV-288): a view never
// connects anything, so two parts laid over each other there just overlap. vw.pinJoins holds the
// master's pin pairs; spots.joinOk is set only in a view.
const pinPairKey = (a, ap, b, bp) => { const x = `${a}:${ap}`, y = `${b}:${bp}`; return x < y ? `${x}|${y}` : `${y}|${x}`; };
function viewPinJoins() {
  return shownMaster && state.doc !== shownMaster && typeof vw !== 'undefined' && vw.id && vw.pinJoins ? vw.pinJoins : null;
}
// The others at a spot that a pin (c, pin) is joined to.
const spotOthers = (spots, k, c, pin) => (spots.get(k) || []).filter((o) => o.c !== c && (!spots.joinOk || spots.joinOk(c.id, pin, o)));
function pinSpots() {
  const m = new Map(), vj = viewPinJoins();
  if (vj) m.joinOk = (cid, pin, o) => vj.has(pinPairKey(cid, pin, o.c.id, o.pin));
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
  for (const p of sym.pins) for (const o of spotOthers(spots, spotKey(xf(c, sym, p.x, p.y)), c, p.id)) out.add(o.c);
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
  const othersAt = (c, p, pin) => spotOthers(spots, spotKey(p), c, pin).length;
  for (const c of doc.comps) {
    const sym = symbolFor(c);
    if (isPointish(c)) {
      // a wire's two free ends lying on one spot aren't connected to each other (REV-44)
      const sameWire = (o) => isFreePoint(c) && isFreePoint(o.c) && doc.wires.some((w) => (w.a.c === c.id && w.b.c === o.c.id) || (w.b.c === c.id && w.a.c === o.c.id));
      const others = spotOthers(spots, spotKey(xf(c, sym, 0, 0)), c, '1').filter((o) => !sameWire(o)).length;
      const n = (counts.get(`${c.id}:1`) || 0) + (c.host ? 1 : 0) + others;
      out.set(`${c.id}:1`, kindOf(c) === 'terminal' ? n >= 1 : n >= 2);
    } else {
      for (const p of sym.pins) out.set(`${c.id}:${p.id}`, othersAt(c, xf(c, sym, p.x, p.y), p.id) > 0 || counts.has(`${c.id}:${p.id}`));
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
  if (isRefPt(wire.pts[i])) return; // a split's end goes only with Join (REV-326)
  const j = ptPathIndex(wire, i);
  if (condLayout(wire) && i < legSplit(wire)) wire.mid = legSplit(wire) - 1;
  wire.pts.splice(i, 1);
  for (const at of labelSpots(wire)) if (at.labelSeg >= j) at.labelSeg--;
}
// Nodes that land on top of each other become one: a wire's bend point on the point before or after
// it along the wire (another bend, a cable's band end, the wire's own end) is removed, and so is a
// cable route point on its neighbour (a cable keeps its two). A bend holding a splice stays; the
// point on it goes instead. Returns true if anything was removed.
function collapseNodes(seat = true) {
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
        // a splice's point stays: drop a plain neighbouring bend instead (the loop comes back to it);
        // so does a split's end (REV-326)
        if ((p.splice && getComp(p.splice)) || isRefPt(p)) continue;
        removeCp(w, i);
        any = again = true;
        break;
      }
    }
  }
  for (const cb of state.doc.cables) {
    for (let i = cb.pts.length - 1; i > 0 && cb.pts.length > MIN_ROUTE_PTS; i--) {
      if (!eqP(cb.pts[i], cb.pts[i - 1])) continue;
      // a split's end stays: its plain neighbour goes instead (REV-326)
      const j = isRefPt(cb.pts[i]) ? (isRefPt(cb.pts[i - 1]) || i - 1 === 0 ? -1 : i - 1) : i;
      if (j > 0) { removeRoutePt(cb, j); any = true; }
    }
  }
  if (any) for (const [k, it] of state.sel) if (it.t === 'cp' || it.t === 'tp') state.sel.delete(k);
  if (seat && seatLooseEnds()) any = true; // and wire ends dropped on a point join it (REV-40)
  return any;
}
// Remove auto-created splices that nothing connects to any more, and tidy cables:
// renumber their conductors, and drop cables (and their shield wires) left with none.
function cleanupNodes() {
  const doc = state.doc;
  for (const cb of [...doc.cables]) {
    const ms = cableMembers(cb);
    // conductors are renumbered on the master only: a view may show some of a cable's conductors,
    // and renumbering those would read as reconnecting them (REV-213)
    if (typeof vw === 'undefined' || !vw.id) ms.forEach((w, i) => { w.ci = i; });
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
    const at = P ? spotOthers(pinSpots(), spotKey(P), n, '1').filter((o) => !symbolFor(o.c).pinMap.get(o.pin)?.blank) : [];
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
  A.labelSeg = 0; A.labelT = 0.5; delete A.labelCopies;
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
let autosavedJson = '';
function autosave() {
  if (typeof projectAutosave === 'function' && projectAutosave()) return; // projects.js: an open project saves to IndexedDB instead
  const json = JSON.stringify({ fileName: state.fileName, doc: state.doc });
  if (json === autosavedJson) return; // nothing changed (REV-380)
  try { localStorage.setItem(AUTOSAVE_KEY, json); autosavedJson = json; } catch { /* storage full or blocked */ }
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
  if (typeof challengeBeforeLoad === 'function') challengeBeforeLoad(); // challenges.js: another drawing ends a challenge (REV-418)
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
