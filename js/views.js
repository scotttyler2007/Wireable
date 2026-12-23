// Views (plans/design/lru.md 6.2: LRU-52 to 54, LRU-60 to 68): pictorial pages of a project, each a
// tab beside the master.
//
// A view is saved in the project (prj.current.views) as
//   { id, name, type, subject, layout }
//   type:    'interconnect' (LRU-52) | 'face' (LRU-53) | 'power' (LRU-54)
//   subject: what it shows, by master ids: { lrus: [comp ids], conns: [{ c, conn }], wires: [wire ids],
//            omit: [wire ids taken out], hide: [part ids taken out], parts: [other parts put in],
//            all: true for "every LRU" (a power map made from nothing) }
//   layout:  its own arrangement: { comps: { id: { x, y, rot, mir, flip } }, wires: { id: { pts, mid,
//            labelSeg, labelT } }, cables: { id: { pts, labelSeg, labelT } } }
//            and what else is the view's own: hidden and shown pins, faces, box arrangements, locks,
//            layer order, and its own texts and notes (own) (LAYOUT_KEYS)
// Nothing else is kept: what a view draws always comes live from the master (LRU-61).
// What a view may do (REV-441 to REV-446): anything but change the wiring. Only what would add,
// delete, connect or disconnect parts, wires or pins in the master is refused.
//
// While a view's tab is shown, state.doc is the view's drawing: a copy of the master's parts and wires
// the subject takes in, placed by the view's layout (anything not placed yet gets the type's default
// arrangement), and the master waits in shownMaster (model.js). Every edit made in the view is settled
// once it's made (touch() calls viewsAfterTouch):
//  - Moving units, bending and routing wires, moving labels along wires: the view's own layout (LRU-65).
//  - Text and data (labels, a pin's function and fields, connector and group fields, wire color and
//    gauge, acknowledgements): applied to the master at once. The view holds no copy of any data, so
//    there is nothing that could drift from the master.
//  - What exists and what connects to what (adding or deleting parts, wires, cables or pins, making or
//    breaking a connection): blocked, put back at once with a hint. Connections are made only in the
//    master (LRU-50); a view only shows them.
// Undo inside a view steps through the view's own edits (layout and data both); back on the master, one
// undo step takes back everything the view changed in the master.
// Selection is by id, so it carries across tabs: what's selected in a view is selected in the master and
// the other way round (LRU-66).
//
// Hooks elsewhere (each a line or two): model.js touch(), loadDoc(), pinHidden()/boxLayout() (viewPins),
// contentBounds() (viewExtraBounds); render.js drawScene() (viewConnections, drawViewExtras); ui.js
// refreshInspector() (viewInspectorHtml, viewInspectorSig); projects.js (masterSnapshot, checkViews);
// panels.js panelSubject() (viewSubject); checks.js (withMaster). Loads last and starts itself.

const VIEW_TYPES = {
  interconnect: { name: 'Interconnect diagram', req: 'LRU-52', about: 'the LRUs and only the connections between them, facing each other' },
  face: { name: 'Connector face', req: 'LRU-53', about: 'each connector drawn as its face, front and rear, pins colored by group' },
  power: { name: 'Power and ground map', req: 'LRU-54', about: "every LRU's power and ground pins with the breakers, buses and grounds they go to" },
};
const VIEW_KEY = 'v'; // New view (no part's key sequence uses V)
const PROTECT_KINDS = new Set(['fuse', 'breaker', 'fuselink', 'limiter']);
const SUPPLY_KINDS = new Set(['source', 'battery', 'altrear', 'terminal', 'tstrip', 'tblock']);
// A power map walks through a switch, along the pole it came in on (REV-211): an A/P master switch
// between an LRU and its breaker. A switch pin's pole is its number (A0/B0, C1/NO1/NC1); a plain
// two-pin part's pins are one pole.
const SWITCH_KINDS = new Set(['switch', 'push']);
const poleOf = (pid) => /^[A-Z]+(\d+)$/.exec(pid)?.[1] ?? '';
// pos: a switch's position, each view its own (REV-421)
const COMP_LAYOUT = ['x', 'y', 'rot', 'mir', 'viewFlip', 'pos'];
// the view's own copy of these is never sent to the master; hiddenPins is the view's own hidden list (REV-155)
// primary: the view's own primary LRU for the interconnect table (REV-160)
// locked: each drawing's own locks (REV-403)
const COMP_KEEP = ['viewPins', 'shownPins', 'hiddenPins', 'primary', 'host', 'auto', 'faceAt', 'locked'];
const WIRE_LAYOUT = ['pts', 'mid', 'labelSeg', 'labelT', 'labelCopies'];
const CABLE_LAYOUT = ['pts', 'labelSeg', 'labelT', 'labelCopies'];

// everything a view's layout can hold (comps, wires and cables always)
const LAYOUT_KEYS = ['hidden', 'shown', 'locked', 'faces', 'boxes', 'order'];

const vw = {
  id: null, // the view whose tab is shown; null on the master
  good: '', // the view's drawing as last settled (JSON)
  masterAtEnter: '', // the master as it was when the view was entered
  mUndo: null, mRedo: null, // the master's undo history, kept while a view is shown
  pending: false, // an edit made during a drag, settled when it's dropped
  cams: new Map(), // each tab's pan and zoom
  masterConn: null, // the master's connection status, for a view's connection marks
  sig: '',
};

const isBoxComp = (c) => Array.isArray(c?.pins) && kindOf(c) === 'box';
const projectViews = () => (typeof prj !== 'undefined' && prj.current ? (prj.current.views ||= []) : []);
const activeView = () => (vw.id ? projectViews().find((v) => v.id === vw.id) || null : null);
const viewNewId = () => `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const emptyLayout = () => ({ comps: {}, wires: {}, cables: {} });
const masterComp = (id) => masterDoc().comps.find((c) => c.id === id) || null;
const lruName = (c) => (c ? chkCompName(c) : '?');

// ---------- saved views ----------
// Views read from a project (IndexedDB or a file), checked and in the current shape. Anything that
// isn't a view is dropped.
function checkViews(list) {
  const ids = (a) => (Array.isArray(a) ? [...new Set(a.map(Number).filter(Number.isFinite))] : []);
  const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    if (!v || typeof v !== 'object' || !VIEW_TYPES[v.type]) continue;
    const s = obj(v.subject);
    out.push({
      id: String(v.id || viewNewId()),
      name: String(v.name || VIEW_TYPES[v.type].name).trim() || VIEW_TYPES[v.type].name,
      type: v.type,
      subject: {
        all: !!s.all, lrus: ids(s.lrus), wires: ids(s.wires), omit: ids(s.omit), hide: ids(s.hide), parts: ids(s.parts),
        conns: (Array.isArray(s.conns) ? s.conns : []).filter((k) => k && Number.isFinite(Number(k.c)) && k.conn != null).map((k) => ({ c: Number(k.c), conn: String(k.conn) })),
      },
      // all of the view's own arrangement (REV-442: only places and routes were kept, so opening a
      // project file lost its views' hidden pins, pin orders, moved faces and locks)
      layout: { comps: obj(v.layout?.comps), wires: obj(v.layout?.wires), cables: obj(v.layout?.cables),
        ...Object.fromEntries(LAYOUT_KEYS.filter((k) => v.layout?.[k]).map((k) => [k, obj(v.layout[k])])),
        ...(Number.isFinite(v.layout?.primary) ? { primary: v.layout.primary } : {}),
        ...(Array.isArray(v.layout?.own) ? { own: v.layout.own.filter((c) => c && isAnnot(c)) } : {}) },
    });
  }
  return out;
}
function viewsChanged() {
  if (typeof prj === 'undefined' || !prj.current) return;
  prj.metaDirty = true;
  scheduleSave(); // when the page is idle (REV-380)
}

// ---------- the master's connections, as a graph ----------
// Every pin (key "comp:pin") and what joins it: wires, and a splice to the two ends of the wire it sits
// on. With `through`, a fuse's or breaker's pins are joined through it, and a switch's along each
// pole (for laying out a power map, REV-211).
function connGraph(doc, through = false, mates = through) {
  const comps = new Map(doc.comps.map((c) => [c.id, c]));
  const adj = new Map();
  const key = (r) => `${r.c}:${r.p}`;
  const link = (a, b, w) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push({ to: b, w }); adj.get(b).push({ to: a, w });
  };
  for (const w of doc.wires) link(key(w.a), key(w.b), w.id);
  for (const c of doc.comps) {
    if (c.host == null || !isPointish(c)) continue;
    const h = doc.wires.find((w) => w.id === c.host);
    if (h) for (const r of [h.a, h.b]) link(`${c.id}:1`, key(r), h.id);
  }
  // a plug and receptacle pair's mating pins carry on through it (REV-226; for power views too, REV-227)
  if (mates) for (const c of doc.comps) if (c.mate && Array.isArray(c.pins)) for (const p of c.pins) if (p.id[0] === 'r' && c.pins.some((q) => q.id === matePairId(c, p.id))) link(`${c.id}:${p.id}`, `${c.id}:${matePairId(c, p.id)}`, null);
  if (through) {
    for (const c of doc.comps) {
      const sw = SWITCH_KINDS.has(kindOf(c));
      if (!sw && !PROTECT_KINDS.has(kindOf(c))) continue;
      const poles = new Map();
      for (const p of symbolFor(c).pins) {
        const k = sw ? poleOf(p.id) : '';
        if (!poles.has(k)) poles.set(k, []);
        poles.get(k).push(`${c.id}:${p.id}`);
      }
      for (const ps of poles.values()) for (let i = 1; i < ps.length; i++) link(ps[0], ps[i], null);
    }
  }
  return { comps, adj };
}
const keyComp = (g, k) => g.comps.get(Number(k.slice(0, k.indexOf(':')))) || null;
const keyPin = (k) => k.slice(k.indexOf(':') + 1);
// Splices and loose ends are passed through; anything else is where a walk stops.
const passable = (g, k) => kindOf(keyComp(g, k) || {}) === 'node';
// Walk out from one pin. Returns the pins it stops at (nearest first) and the path to each: the wires
// and the splices on the way.
function walkFrom(g, start, pass = (k) => passable(g, k)) {
  const prev = new Map([[start, null]]), queue = [start], stops = [];
  while (queue.length) {
    const cur = queue.shift();
    if (cur !== start && !pass(cur)) { stops.push(cur); continue; }
    for (const e of g.adj.get(cur) || []) {
      if (prev.has(e.to)) continue;
      prev.set(e.to, { from: cur, w: e.w });
      queue.push(e.to);
    }
  }
  const pathTo = (k) => {
    const wires = new Set(), nodes = new Set();
    for (let p = prev.get(k); p; p = prev.get(p.from)) {
      if (p.w != null) wires.add(p.w);
      if (p.from !== start && keyComp(g, p.from)) nodes.add(keyComp(g, p.from).id);
    }
    return { wires, nodes };
  };
  return { stops, pathTo, prev };
}
// A pin the power map is about: by its data, else by where it goes.
const PWR_DIRS = new Set(['pwrin', 'pwrout', 'gnd']), PWR_SIGS = new Set(['power', 'ground']);
const isPowerPin = (p) => PWR_DIRS.has(p.dir) || PWR_SIGS.has(p.sig);
// A terminal (or strip) is an off-sheet end: a power end only for a power pin, or when its name
// says power (a bus, a battery, a voltage, ground); a NAV flag or a GPS output on a terminal is not
// (REV-176).
const TERMINAL_KINDS = new Set(['terminal', 'tstrip', 'tblock']);
const POWER_NAME = /\b(bus|batt|battery|power|pwr|ground|gnd|essential|avionics master)\b|\d\s*v(dc|ac)?\b/i;
const powerStop = (c, pin = null) => {
  const k = kindOf(c);
  if (TERMINAL_KINDS.has(k)) return (!!pin && isPowerPin(pin)) || POWER_NAME.test(chkCompName(c));
  return PROTECT_KINDS.has(k) || SUPPLY_KINDS.has(k) || k === 'ground';
};
// The LRUs a box is wired to (through splices), in the master.
function partnersOf(M, id) {
  const g = connGraph(M), c = g.comps.get(id), out = new Set();
  for (const p of c?.pins || []) {
    for (const s of walkFrom(g, `${id}:${p.id}`).stops) {
      const sc = keyComp(g, s);
      if (isBoxComp(sc) && sc.id !== id) out.add(sc.id);
    }
  }
  return [...out];
}

// ---------- what a view shows ----------
// The master's parts, wires and cables the view takes in: { comps: Map(id -> Set of pin ids shown, for
// a box), wires: Set, cables: Set }.
function viewContent(v, M0) {
  // parts taken out of the view aren't there for it, nor are the wires on them (REV-441)
  const gone = new Set(v.subject.hide || []);
  const M = gone.size ? { ...M0, comps: M0.comps.filter((c) => !gone.has(c.id)), wires: M0.wires.filter((w) => ![w.a, w.b].some((r) => !isShieldPin(r) && gone.has(r.c))) } : M0;
  const g = connGraph(M, false, v.type === 'power'), s = v.subject;
  const comps = new Map(), wires = new Set(), cables = new Set();
  const show = (id, pid) => {
    if (!g.comps.has(id)) return;
    if (!comps.has(id)) comps.set(id, new Set());
    if (pid != null) comps.get(id).add(pid);
  };
  const takePath = (path) => { path.wires.forEach((w) => wires.add(w)); path.nodes.forEach((n) => show(n)); };
  if (v.type === 'interconnect') {
    const S = new Set(s.lrus.filter((id) => isBoxComp(g.comps.get(id))));
    for (const id of S) {
      show(id);
      for (const p of g.comps.get(id).pins) {
        const start = `${id}:${p.id}`, walk = walkFrom(g, start);
        for (const st of walk.stops) {
          const sc = keyComp(g, st);
          // another LRU in the view; a jumper between two of an LRU's own pins isn't an interconnect (REV-176)
          if (!sc || !S.has(sc.id) || sc.id === id) continue;
          takePath(walk.pathTo(st));
          show(id, p.id); show(sc.id, keyPin(st));
        }
      }
    }
  } else if (v.type === 'power') {
    // (a plug and receptacle pair is something the wiring passes through, not a unit: REV-226)
    const S = new Set(s.all ? M.comps.filter((c) => isBoxComp(c) && !c.mate).map((c) => c.id) : s.lrus.filter((id) => isBoxComp(g.comps.get(id)) && !g.comps.get(id).mate));
    for (const id of S) {
      show(id);
      for (const p of g.comps.get(id).pins) {
        const start = `${id}:${p.id}`, seen = new Set([start]), hits = [];
        // what the pin reaches: power stops and the view's LRUs, through any switches on the way, and
        // through a terminal the wiring carries on past (an in-line disconnect, such as a trim
        // connector), unless its name says it's a power point (a bus): REV-212
        const pass = (k) => {
          if (passable(g, k)) return true;
          const kc = keyComp(g, k);
          if (kc?.mate) return true; // through a plug and receptacle pair (an adapter harness)
          return !!kc && TERMINAL_KINDS.has(kindOf(kc)) && !POWER_NAME.test(chkCompName(kc)) && (g.adj.get(k) || []).length > 1;
        };
        const reach = (from) => {
          const walk = walkFrom(g, from, pass);
          for (const st of walk.stops) {
            if (seen.has(st)) continue;
            seen.add(st);
            const sc = keyComp(g, st);
            if (!sc) continue;
            if (SWITCH_KINDS.has(kindOf(sc))) {
              const pole = poleOf(keyPin(st));
              const outs = symbolFor(sc).pins.map((q) => `${sc.id}:${q.id}`).filter((k) => !seen.has(k) && poleOf(keyPin(k)) === pole);
              outs.forEach((k) => seen.add(k));
              hits.push({ st, path: walk.pathTo(st), sw: true });
              outs.forEach(reach);
            } else if (powerStop(sc, p) || (S.has(sc.id) && st !== start)) hits.push({ st, path: walk.pathTo(st) });
          }
        };
        reach(start);
        if (!isPowerPin(p) && !hits.some((h) => !h.sw && powerStop(keyComp(g, h.st), p))) continue;
        show(id, p.id);
        for (const { st, path, sw } of hits) {
          const sc = keyComp(g, st);
          takePath(path);
          show(sc.id, isBoxComp(sc) ? keyPin(st) : null);
          if (sw || !PROTECT_KINDS.has(kindOf(sc))) continue;
          // past a breaker or fuse: the bus or source it's on (the nearest)
          for (const sp of symbolFor(sc).pins) {
            const k = `${sc.id}:${sp.id}`;
            if (k === st) continue;
            const on = walkFrom(g, k), bus = on.stops.find((x) => { const bc = keyComp(g, x); return bc && !isBoxComp(bc) && !PROTECT_KINDS.has(kindOf(bc)); });
            if (bus) { takePath(on.pathTo(bus)); show(keyComp(g, bus).id); }
          }
        }
      }
    }
  } else if (v.type === 'face') {
    for (const k of s.conns) {
      const c = g.comps.get(k.c);
      if (!isBoxComp(c) || !boxConn(c, k.conn)) continue;
      const pins = c.pins.filter((p) => p.conn === k.conn);
      const used = pins.filter((p) => !['unused', 'nc'].includes(p.state));
      show(c.id);
      for (const p of used.length ? used : pins) show(c.id, p.id);
    }
  }
  if (v.type !== 'face') for (const id of s.wires) if (M.wires.some((w) => w.id === id)) wires.add(id);
  // what was put in or shown by hand (REV-441): other parts, and pins the view isn't about, each with
  // its connections to what the view shows
  const omit = new Set(s.omit || []), hand = [];
  for (const id of s.parts || []) {
    const c = g.comps.get(id);
    if (!c) continue;
    show(id);
    for (const p of isBoxComp(c) ? c.pins : symbolFor(c).pins) hand.push([c, p.id, false]);
  }
  for (const [id, pins] of Object.entries(v.layout?.shown || {})) {
    const c = g.comps.get(Number(id));
    if (c && comps.has(c.id)) for (const p of c.pins || []) if (pins.includes(p.id)) { show(c.id, p.id); hand.push([c, p.id, true]); }
  }
  if (v.type !== 'face') for (const [c, pid, pinned] of hand) {
    const walk = walkFrom(g, `${c.id}:${pid}`);
    for (const st of walk.stops) {
      const sc = keyComp(g, st);
      // a shown pin's wire comes with it when its other end is drawn; a part's comes to any part here
      if (!sc || !comps.has(sc.id) || (pinned && isBoxComp(sc) && !comps.get(sc.id).has(keyPin(st)))) continue;
      const path = walk.pathTo(st);
      if ([...path.wires].some((w) => omit.has(w))) continue;
      takePath(path);
      show(c.id, isBoxComp(c) ? pid : null); show(sc.id, isBoxComp(sc) ? keyPin(st) : null);
    }
  }
  for (const id of omit) wires.delete(id);
  // a taken-out wire's other pieces, past a splice, don't stay hanging (REV-441)
  if (omit.size) for (let more = true; more;) {
    more = false;
    for (const id of [...comps.keys()]) {
      const c = g.comps.get(id);
      if (kindOf(c) !== 'node') continue;
      const on = (w) => [w.a, w.b].some((r) => !isShieldPin(r) && r.c === id), all = M.wires.filter(on), here = all.filter((w) => wires.has(w.id));
      const host = c.host != null, hosted = host && wires.has(c.host);
      if (here.some((w) => s.wires.includes(w.id)) || here.length + (hosted ? 1 : 0) >= Math.min(2, all.length + (host ? 1 : 0))) continue;
      comps.delete(id); here.forEach((w) => wires.delete(w.id)); more = true;
    }
  }
  // every wire's ends, and the cables its conductors and shield ends belong to
  for (const w of M.wires) {
    if (!wires.has(w.id)) continue;
    if (w.cable != null) cables.add(w.cable);
    for (const r of [w.a, w.b]) {
      if (isShieldPin(r)) { cables.add(r.c); continue; }
      const c = g.comps.get(r.c);
      if (c) show(c.id, isBoxComp(c) ? r.p : null);
    }
  }
  // a cable in the view brings its shield drains to parts the view already shows (REV-228)
  for (const w of M.wires) {
    if (wires.has(w.id) || (s.omit || []).includes(w.id)) continue;
    const [sh, o] = isShieldPin(w.a) ? [w.a, w.b] : isShieldPin(w.b) ? [w.b, w.a] : [];
    if (!sh || !cables.has(sh.c) || isShieldPin(o) || !comps.has(o.c)) continue;
    const c = g.comps.get(o.c);
    wires.add(w.id);
    show(c.id, isBoxComp(c) ? o.p : null);
  }
  // a cable's every conductor in the view is the cable in the view: a part of one can't be drawn
  for (const cb of M.cables) if (!M.wires.some((w) => w.cable === cb.id)) cables.delete(cb.id);
  return { comps, wires, cables };
}

// ---------- the view's drawing ----------
// A box's arrangement (REV-163): each pin's side and row, and the order of its connectors, groups and
// sub-groups. A view keeps its own when it differs from the master's; the master keeps its own.
// `flip`: as drawn in a view that shows the box flipped (sides swapped).
function boxArrangement(c, flip = false) {
  const sw = (s) => (flip ? (s === 'L' ? 'R' : 'L') : s);
  const pins = {};
  for (const p of c.pins || []) pins[p.id] = [sw(p.side), p.row];
  const subs = {};
  for (const g of c.groups || []) if (g.subs?.length) subs[g.id] = g.subs.map((s) => s.id);
  // the blocks' extra rows (REV-217), their keys' sides swapped with the box's
  const gaps = {};
  for (const [k, n] of Object.entries(c.gaps || {})) gaps[flip ? k.replace(/:([LR])$/, (m, s) => `:${sw(s)}`) : k] = n;
  const A = { pins, order: (c.pins || []).map((p) => p.id), conns: (c.conns || []).map((g) => g.id), groups: (c.groups || []).map((g) => g.id), subs, gaps };
  // an LRU's slots (its blank rows, REV-320), sides swapped with the box's
  if (c.slots) A.slots = flip ? { L: [...(c.slots.R || [])], R: [...(c.slots.L || [])] } : structuredClone(c.slots);
  // a plug and jack pair's row order and blank rows are its arrangement too (REV-287)
  if (c.mate) A.mate = { order: [...(c.mate.order || [])], gaps: { ...(c.mate.gaps || {}) } };
  return A;
}
// a list in the order of `ids`, anything not in it after, as it was
const orderLike = (list, ids) => {
  const at = (x) => { const i = ids.indexOf(x.id); return i < 0 ? ids.length : i; };
  return list.map((x, i) => [x, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((e) => e[0]);
};
function applyArrangement(c, A) {
  for (const p of c.pins || []) { const s = A.pins?.[p.id]; if (s) { p.side = s[0]; p.row = s[1]; } }
  if (A.order) c.pins = orderLike(c.pins || [], A.order);
  if (A.conns) c.conns = orderLike(c.conns || [], A.conns);
  if (A.groups) c.groups = orderLike(c.groups || [], A.groups);
  for (const g of c.groups || []) if (g.subs && A.subs?.[g.id]) g.subs = orderLike(g.subs, A.subs[g.id]);
  if (A.gaps) { if (Object.keys(A.gaps).length) c.gaps = structuredClone(A.gaps); else delete c.gaps; }
  if (!c.mate) { if (A.slots) { c.slots = structuredClone(A.slots); delete c.gaps; } else delete c.slots; }
  if (A.mate && c.mate) {
    // the rows the pair has now: the arrangement's order, then any row added since, as the pair has it
    const have = c.mate.order || [], order = A.mate.order.filter((k) => have.includes(k));
    for (const k of have) if (!order.includes(k)) order.push(k);
    c.mate.order = order;
    const gaps = Object.fromEntries(Object.entries(A.mate.gaps || {}).filter(([k, n]) => have.includes(k) && n > 0));
    if (Object.keys(gaps).length) c.mate.gaps = gaps; else delete c.mate.gaps;
  }
  packBox(c);
}
function flipPins(c) {
  // a plug and jack pair turns round by mirroring: its halves' outlines follow their sides, so
  // swapping just its pins' sides put the plug's rounded corners against the jack (REV-291)
  if (c.mate) { c.mir = !c.mir; if (!c.mir) delete c.mir; delete c.viewFlip; return; }
  for (const p of c.pins || []) p.side = p.side === 'L' ? 'R' : 'L';
  if (c.gaps) c.gaps = Object.fromEntries(Object.entries(c.gaps).map(([k, n]) => [k.replace(/:([LR])$/, (m, s) => (s === 'L' ? ':R' : ':L')), n]));
  slotsSwapSides(c);
  c.viewFlip = !c.viewFlip;
  if (!c.viewFlip) delete c.viewFlip;
}
// A copy of the master's parts and wires that the view shows, placed where the view keeps them.
// Returns the drawing and what had a place already.
function buildViewDoc(v, M) {
  const inc = viewContent(v, M), L = v.layout || (v.layout = emptyLayout());
  const { comps, wires, cables, ...rest } = M;
  const doc = { ...structuredClone(rest), comps: [], wires: [], cables: [] };
  const placed = { comps: new Set(), wires: new Set(), cables: new Set() };
  for (const c of comps) {
    if (!inc.comps.has(c.id)) continue;
    const k = structuredClone(c), at = L.comps[c.id];
    if (isBoxComp(k)) {
      k.viewPins = [...inc.comps.get(c.id)];
      // the view's own hidden list, not the master's (REV-155)
      const hid = L.hidden?.[c.id], sh = L.shown?.[c.id];
      if (hid?.length) k.hiddenPins = [...hid]; else delete k.hiddenPins;
      if (sh?.length) k.shownPins = [...sh]; else delete k.shownPins; // and its shown one (REV-441)
    }
    if (L.primary === c.id) k.primary = true; else delete k.primary;
    if (L.locked?.[c.id]) k.locked = true; else delete k.locked; // the view's own lock (REV-403)
    // where the view's connector faces were moved to (REV-180)
    if (L.faces?.[c.id]) k.faceAt = structuredClone(L.faces[c.id]); else delete k.faceAt;
    if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
      k.x = at.x; k.y = at.y;
      if (at.rot != null) k.rot = at.rot;
      if (at.mir != null) k.mir = !!at.mir;
      if (at.pos) k.pos = at.pos; else delete k.pos; // the view's own switch position (REV-421)
      // a box doesn't mirror (REV-230): a view's mirrored box shows flipped instead
      if (isBoxComp(k) && !k.mate && (k.mir || k.rot)) { if (!!k.mir !== ((k.rot || 0) % 4 === 2)) flipPins(k); delete k.mir; delete k.rot; }
      if (at.flip && isBoxComp(k)) flipPins(k);
      placed.comps.add(c.id);
    }
    // the view's own arrangement of the box, if it has one (REV-163); a box new to the view starts
    // packed, without the master's blank rows (REV-285)
    const arr = L.boxes?.[c.id];
    if (arr && isBoxComp(k)) applyArrangement(k, arr);
    else if (isBoxComp(k) && !placed.comps.has(c.id)) {
      if (k.gaps) { delete k.gaps; packBox(k); }
      if (!k.mate) delete k.slots;
      if (k.mate?.gaps) delete k.mate.gaps;
    }
    doc.comps.push(k);
  }
  for (const w of wires) {
    if (!inc.wires.has(w.id)) continue;
    const k = structuredClone(w), at = L.wires[w.id];
    if (at && Array.isArray(at.pts)) {
      k.pts = structuredClone(at.pts);
      for (const f of ['mid', 'labelSeg', 'labelT']) if (at[f] != null) k[f] = at[f];
      // a view's label copies are its own (REV-314)
      if (at.labelCopies) k.labelCopies = structuredClone(at.labelCopies); else delete k.labelCopies;
      placed.wires.add(w.id);
    }
    doc.wires.push(k);
  }
  for (const cb of cables) {
    if (!inc.cables.has(cb.id)) continue;
    const k = structuredClone(cb), at = L.cables[cb.id];
    if (at && Array.isArray(at.pts) && at.pts.length) {
      k.pts = structuredClone(at.pts);
      for (const f of ['labelSeg', 'labelT']) if (at[f] != null) k[f] = at[f];
      if (at.labelCopies) k.labelCopies = structuredClone(at.labelCopies); else delete k.labelCopies;
      placed.cables.add(cb.id);
    }
    doc.cables.push(k);
  }
  // the view's own texts and notes (REV-445); one whose id the master has since used gets another
  const taken = new Set([...comps, ...wires, ...cables].map((o) => o.id));
  doc.nextId = Math.max(M.nextId || 1, ...(L.own || []).map((c) => c.id + 1));
  for (const o of L.own || []) {
    const k = { ...structuredClone(o), viewOwn: true };
    if (taken.has(k.id)) k.id = doc.nextId++;
    doc.comps.push(k); placed.comps.add(k.id);
  }
  // the view's own layer order (REV-443); what it doesn't list yet goes on top
  for (const k of DRAWN_LISTS) if (L.order?.[k]) doc[k] = orderLike(doc[k], L.order[k]);
  doc.viewSubject = structuredClone(v.subject); // so an undo step takes back what was removed too (REV-446)
  return { doc, placed };
}
const DRAWN_LISTS = ['comps', 'wires', 'cables'];
// What the view keeps of its drawing: places and routes.
function storeLayout(v, doc) {
  const L = emptyLayout();
  for (const c of doc.comps) {
    if (c.viewOwn) { (L.own ||= []).push(structuredClone(c)); continue; }
    const at = { x: c.x, y: c.y };
    if (c.rot) at.rot = c.rot;
    if (c.mir) at.mir = true;
    if (c.viewFlip) at.flip = true;
    if (c.pos) at.pos = c.pos;
    L.comps[c.id] = at;
    if (c.hiddenPins?.length) (L.hidden ||= {})[c.id] = [...c.hiddenPins];
    if (c.shownPins?.length) (L.shown ||= {})[c.id] = [...c.shownPins];
    if (c.primary) L.primary = c.id;
    if (c.locked) (L.locked ||= {})[c.id] = true;
    if (c.faceAt && Object.keys(c.faceAt).length) (L.faces ||= {})[c.id] = structuredClone(c.faceAt);
    // a box's arrangement is always the view's own (REV-163, REV-287): its pins' places, blank rows
    // and order, whatever the master does with its own
    if (isBoxComp(c)) (L.boxes ||= {})[c.id] = boxArrangement(c);
  }
  for (const w of doc.wires) {
    L.wires[w.id] = { pts: structuredClone(w.pts) };
    for (const f of ['mid', 'labelSeg', 'labelT']) if (w[f] != null) L.wires[w.id][f] = w[f];
    if (w.labelCopies?.length) L.wires[w.id].labelCopies = structuredClone(w.labelCopies);
  }
  for (const cb of doc.cables) {
    L.cables[cb.id] = { pts: structuredClone(cb.pts) };
    for (const f of ['labelSeg', 'labelT']) if (cb[f] != null) L.cables[cb.id][f] = cb[f];
    if (cb.labelCopies?.length) L.cables[cb.id].labelCopies = structuredClone(cb.labelCopies);
  }
  for (const k of DRAWN_LISTS) {
    const ids = doc[k].map((o) => o.id), rank = new Map(shownMaster[k].map((o, i) => [o.id, i]));
    if (ids.some((id, i) => i && (rank.get(id) ?? Infinity) < (rank.get(ids[i - 1]) ?? Infinity))) (L.order ||= {})[k] = ids;
  }
  const changed = JSON.stringify(L) !== JSON.stringify(v.layout);
  v.layout = L;
  return changed;
}

// ---------- default arrangements ----------
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const pinAt = (c, pid) => pinWorld({ c: c.id, p: pid });
// Lay out whatever has no place in the view yet, as the view's type draws it.
function defaultLayout(v, placed) {
  const fresh = new Set(state.doc.comps.filter((c) => !placed.comps.has(c.id)).map((c) => c.id));
  if (v.type === 'interconnect') layoutInterconnect(placed);
  else if (v.type === 'power') layoutPower(placed);
  else layoutFaces(placed);
  placeLoose(placed);
  if (v.type !== 'faces') spreadParts(fresh);
  routeWires(placed);
}
// ---------- room to breathe (REV-285) ----------
// Parts are joined where their pins meet (jointsOf), so a view must never put one part's pin on
// another's unless the master joins them there: that would connect them in the view only. Parts the
// master joins move as one, kept as the master has them. Each part new to the view (and any part
// that meets another the master doesn't join it to) is moved down until it stands clear of every
// other, texts included, by VIEW_GAP grid units all round.
const VIEW_GAP = 3;
// a part's extent with its texts (label, pin names), in grid units
function partExtent(c) {
  const b = { ...worldBounds(c) };
  for (const t of compLabels(c)) {
    if (!t.text || !t.rect) continue;
    b.x0 = Math.min(b.x0, t.rect.x0 / G); b.y0 = Math.min(b.y0, t.rect.y0 / G);
    b.x1 = Math.max(b.x1, t.rect.x1 / G); b.y1 = Math.max(b.y1, t.rect.y1 / G);
  }
  return b;
}
// Parts joined pin to pin, as a key: the view's must stay the master's (REV-286)
const joinsKey = (pairs) => pairs.map((p) => p.join('|')).sort().join(',');
function viewJoins() {
  const parts = state.doc.comps.filter((c) => kindOf(c) !== 'node'), ids = new Set(parts.map((c) => c.id)), spots = pinSpots(), out = [];
  for (const c of parts) for (const o of jointsOf(c, spots)) if (ids.has(o.id) && c.id < o.id) out.push([c.id, o.id]);
  return out;
}
// interact.js: a move in a view that would join two parts pin to pin, or part two the master joins,
// doesn't happen (REV-286)
// (or leaves them as they were when the move began, `start`, so nothing is stuck)
const viewJoinsNow = () => joinsKey(viewJoins());
function viewJointsOk(start = null) {
  if (!vw.id || vw.joins == null) return true;
  const k = viewJoinsNow();
  return k === vw.joins || (start != null && k === start);
}
function masterJoins(ids) {
  return withMaster(() => {
    const spots = pinSpots(), out = [];
    for (const c of state.doc.comps) if (ids.has(c.id)) for (const o of jointsOf(c, spots)) if (ids.has(o.id) && c.id < o.id) out.push([c.id, o.id]);
    return out;
  });
}
function spreadParts(fresh) {
  const doc = state.doc, M = shownMaster;
  const parts = doc.comps.filter((c) => kindOf(c) !== 'node'); // a splice sits on its wire
  const ids = new Set(parts.map((c) => c.id));
  // the master's joined groups
  const root = new Map(parts.map((c) => [c.id, c.id]));
  const find = (id) => { while (root.get(id) !== id) id = root.get(id); return id; };
  const joins = masterJoins(ids), joined = new Set(joins.map((p) => p.join('|')));
  for (const [a, b] of joins) root.set(find(a), find(b));
  const units = new Map();
  for (const c of parts) { const r = find(c.id); if (!units.has(r)) units.set(r, []); units.get(r).push(c); }
  const mc = (id) => M.comps.find((x) => x.id === id);
  for (const u of units.values()) {
    if (u.length < 2 || !u.some((c) => fresh.has(c.id))) continue;
    // laid out as the master has them, from a part already placed (or the first box, or the first)
    const anchor = u.find((c) => !fresh.has(c.id)) || u.find(isBoxComp) || u[0], ma = mc(anchor.id);
    for (const c of u) {
      const m = mc(c.id);
      if (c === anchor || !fresh.has(c.id) || !m || !ma) continue;
      c.x = anchor.x + (m.x - ma.x); c.y = anchor.y + (m.y - ma.y);
    }
  }
  reindex();
  // parts meeting pin to pin where the master doesn't join them
  const spots = pinSpots(), wrong = new Set();
  for (const c of parts) for (const o of jointsOf(c, spots)) if (ids.has(o.id) && !joined.has([c.id, o.id].sort((x, y) => x - y).join('|'))) wrong.add(isBoxComp(c) && !isBoxComp(o) ? o.id : c.id);
  const rect = (u, g) => u.map(partExtent).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0) - g, y0: Math.min(a.y0, b.y0) - g, x1: Math.max(a.x1, b.x1) + g, y1: Math.max(a.y1, b.y1) + g }));
  const hits = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const list = [...units.values()];
  const moving = (u) => u.some((c) => fresh.has(c.id) || wrong.has(c.id));
  const fixed = list.filter((u) => !moving(u)).map((u) => rect(u, 0));
  // boxes first, then the other parts in the order they were laid out
  const todo = list.filter(moving).sort((a, b) => Number(!a.some(isBoxComp)) - Number(!b.some(isBoxComp)));
  for (const u of todo) {
    let r = rect(u, VIEW_GAP), n = 0;
    while (fixed.some((f) => hits(r, f)) && n++ < 2000) { for (const c of u) c.y += 1; r = rect(u, VIEW_GAP); }
    fixed.push(rect(u, 0));
  }
  reindex();
}
// Interconnect (LRU-52): the LRUs in a row, left to right as they are in the master, facing each other
// (the end units' pins turned to face in), each lined up with the one before it so wires run straight
// across where they can.
function layoutInterconnect(placed) {
  const doc = state.doc, M = shownMaster;
  const mx = (c) => M.comps.find((x) => x.id === c.id)?.x ?? c.x;
  const boxes = doc.comps.filter(isBoxComp).sort((a, b) => mx(a) - mx(b));
  if (!boxes.some((c) => !placed.comps.has(c.id))) return;
  const wired = (c) => {
    const n = { L: 0, R: 0 };
    for (const w of doc.wires) for (const r of [w.a, w.b]) if (r.c === c.id) { const p = c.pins.find((q) => q.id === r.p); if (p) n[p.side]++; }
    return n;
  };
  boxes.forEach((c, i) => {
    if (placed.comps.has(c.id) || boxes.length < 2 || (i > 0 && i < boxes.length - 1)) return;
    const n = wired(c), want = i === 0 ? 'R' : 'L', other = want === 'R' ? 'L' : 'R';
    if (n[other] > n[want]) flipPins(c);
  });
  reindex();
  const between = (a, b) => doc.wires.filter((w) => (w.a.c === a.id && w.b.c === b.id) || (w.a.c === b.id && w.b.c === a.id));
  let x = 0;
  const fixed = boxes.filter((c) => placed.comps.has(c.id));
  if (fixed.length) x = Math.max(...fixed.map((c) => worldBounds(c).x1)) + 12;
  boxes.forEach((c, i) => {
    if (placed.comps.has(c.id)) return;
    const b = symbolFor(c).bounds;
    c.x = Math.round(x - b.x0); c.y = 0;
    const next = boxes[i + 1];
    const n = next ? between(c, next).length : 0;
    x += (b.x1 - b.x0) + Math.round(clamp(8 + n * 0.7, 12, 26));
  });
  // each unit lined up with the ones before it: the middle of its wires' height differences
  for (let i = 1; i < boxes.length; i++) {
    const c = boxes[i];
    if (placed.comps.has(c.id)) continue;
    const d = [];
    for (const o of boxes.slice(0, i)) {
      for (const w of between(c, o)) {
        const mine = w.a.c === c.id ? w.a : w.b, theirs = w.a.c === c.id ? w.b : w.a;
        const a = pinWorld(mine), b = pinWorld(theirs);
        if (a && b) d.push(b.y - a.y);
      }
    }
    if (d.length) c.y += Math.round(median(d));
  }
}
// Power and ground map (LRU-54, REV-223): the LRUs in a row, left to right as in the master, each
// lined up with the ones before it so wires between them run level; what each power or ground pin
// goes to stands off on that pin's side, level with the pin, breakers and fuses first, then the bus
// or source beyond them. The gap between two LRUs leaves room for what stands off both.
function layoutPower(placed) {
  const doc = state.doc, M = shownMaster;
  const mpos = (c) => M.comps.find((x) => x.id === c.id) || c;
  const boxes = doc.comps.filter(isBoxComp).sort((a, b) => mpos(a).x - mpos(b).x || mpos(a).y - mpos(b).y);
  const g = connGraph(doc, true);
  // what each pin reaches: [{ box, pin, side, kc, depth }], a step further out for each part on the way
  const reach = [];
  for (const c of boxes) {
    for (const p of c.pins) {
      const walk = walkFrom(g, `${c.id}:${p.id}`, (k) => { const kc = keyComp(g, k); return kc && !isBoxComp(kc); });
      for (const [k, step] of walk.prev) {
        if (!step) continue;
        const kc = keyComp(g, k);
        if (!kc || isBoxComp(kc)) continue;
        // how many parts out from the pin (splices count half)
        const on = new Set();
        for (let q = k; walk.prev.get(q); q = walk.prev.get(q).from) { const qc = keyComp(g, q); if (qc && !isBoxComp(qc)) on.add(qc); }
        reach.push({ c, pin: p.id, kc, depth: [...on].reduce((n, qc) => n + (kindOf(qc) === 'node' ? 0.5 : 1), 0) });
      }
    }
  }
  const STEP = 7, sideOf = (c, pid) => c.pins.find((q) => q.id === pid)?.side;
  // how far a box's parts stand off on each side
  const out = (c, side) => {
    const ds = reach.filter((r) => r.c === c && sideOf(c, r.pin) === side && !placed.comps.has(r.kc.id)).map((r) => r.depth);
    return ds.length ? 2 + STEP * Math.max(...ds) + 4 : 0;
  };
  const between = (a, b) => doc.wires.filter((w) => (w.a.c === a.id && w.b.c === b.id) || (w.a.c === b.id && w.b.c === a.id));
  const todo = boxes.filter((c) => !placed.comps.has(c.id));
  if (todo.length) {
    let x = 0;
    const fixed = boxes.filter((c) => placed.comps.has(c.id));
    if (fixed.length) x = Math.max(...fixed.map((c) => worldBounds(c).x1)) + 12;
    for (const c of todo) {
      const b = symbolFor(c).bounds;
      x += out(c, 'L');
      c.x = Math.round(x - b.x0); c.y = 0;
      x += (b.x1 - b.x0) + out(c, 'R') + 8;
    }
    // lined up from the hub out: the LRU with the most wires to the others stays put, then each LRU
    // wired to one already lined up goes level with it (the middle of its wires' height
    // differences), most wires first, so a unit's wires to its hub run level
    const links = (c) => boxes.reduce((n, o) => n + (o === c ? 0 : between(c, o).length), 0);
    const hub = [...boxes].sort((a, b) => links(b) - links(a))[0];
    const done = [hub, ...boxes.filter((c) => c !== hub && placed.comps.has(c.id))];
    for (;;) {
      const rest = boxes.filter((c) => !done.includes(c));
      if (!rest.length) break;
      const n = (c) => done.reduce((s, o) => s + between(c, o).length, 0);
      const c = rest.sort((a, b) => n(b) - n(a))[0];
      done.push(c);
      if (placed.comps.has(c.id)) continue;
      const d = [];
      for (const o of done.slice(0, -1)) {
        for (const w of between(c, o)) {
          const mine = w.a.c === c.id ? w.a : w.b, theirs = w.a.c === c.id ? w.b : w.a;
          const a = pinWorld(mine), b = pinWorld(theirs);
          if (a && b) d.push(b.y - a.y);
        }
      }
      if (d.length) c.y += Math.round(median(d));
    }
  }
  // the parts, level with their pins where there's room (else a little below)
  const used = new Set();
  const free = (x, y0) => { let yy = y0; while (used.has(`${x},${yy}`)) yy += 3; used.add(`${x},${yy}`); return yy; };
  for (const r of reach) {
    if (placed.comps.has(r.kc.id)) continue;
    const at = pinAt(r.c, r.pin);
    if (!at) continue;
    const bb = worldBounds(r.c), dir = sideOf(r.c, r.pin) === 'L' ? -1 : 1, edge = dir < 0 ? bb.x0 : bb.x1;
    const x = Math.round(edge + dir * (2 + STEP * r.depth));
    r.kc.x = x; r.kc.y = free(x, Math.round(at.y));
    placed.comps.add(r.kc.id);
  }
}
// Connector faces (LRU-53): each LRU in a column; its faces are drawn beside it (faceSpecs).
function layoutFaces(placed) {
  const doc = state.doc;
  let y = 0;
  const fixed = doc.comps.filter((c) => placed.comps.has(c.id));
  if (fixed.length) y = Math.max(...fixed.map((c) => faceBottom(c))) + 4;
  for (const c of doc.comps.filter(isBoxComp)) {
    if (placed.comps.has(c.id)) continue;
    const b = symbolFor(c).bounds;
    c.x = Math.round(-b.x0); c.y = Math.round(y - b.y0);
    placed.comps.add(c.id);
    y = faceBottom(c) + 4;
  }
}
// Parts and splices with no place yet: between what they're wired to.
function placeLoose(placed) {
  const doc = state.doc, M = shownMaster;
  const first = doc.comps.find((c) => placed.comps.has(c.id) || isBoxComp(c));
  const m0 = first && M.comps.find((x) => x.id === first.id);
  const dx = first && m0 ? first.x - m0.x : 0, dy = first && m0 ? first.y - m0.y : 0;
  const todo = doc.comps.filter((c) => !isBoxComp(c) && !placed.comps.has(c.id));
  const done = (c) => isBoxComp(c) || placed.comps.has(c.id);
  for (let pass = 0; pass < 4 && todo.length; pass++) {
    for (const c of [...todo]) {
      const pts = [];
      for (const w of doc.wires) {
        for (const [mine, far] of [[w.a, w.b], [w.b, w.a]]) {
          if (mine.c !== c.id || isShieldPin(far)) continue;
          const fc = getComp(far.c);
          if (fc && done(fc)) { const p = pinWorld(far); if (p) pts.push(p); }
        }
      }
      // a splice sits on its wire: between that wire's ends too
      const host = c.host != null && getWire(c.host);
      if (host) for (const r of [host.a, host.b]) { const fc = getComp(r.c); if (fc && done(fc)) { const p = pinWorld(r); if (p) pts.push(p); } }
      if (!pts.length && pass < 3) continue;
      if (pts.length) {
        c.x = Math.round(pts.reduce((s, p) => s + p.x, 0) / pts.length);
        c.y = Math.round(pts.reduce((s, p) => s + p.y, 0) / pts.length);
      } else { c.x += dx; c.y += dy; }
      placed.comps.add(c.id);
      todo.splice(todo.indexOf(c), 1);
    }
  }
}
// Wires with no route yet: square across, each jog in its own column; a wire carrying splices runs
// through them. Cable conductors run straight into their cable, which runs between their ends.
function routeWires(placed) {
  const doc = state.doc, fresh = new Set();
  for (const w of doc.wires) {
    if (placed.wires.has(w.id)) continue;
    fresh.add(w.id);
    w.mid = 0; w.labelSeg = 0; w.labelT = 0.5; delete w.labelCopies;
    if (w.cable != null && getCable(w.cable)) { w.pts = []; continue; }
    const a = pinWorld(w.a), b = pinWorld(w.b);
    if (!a || !b) { w.pts = []; continue; }
    const splices = doc.comps.filter((c) => c.host === w.id && isPointish(c));
    // point to point (REV-285): none of the master's bends; a wire through splices runs through them
    let pts = [];
    if (splices.length) {
      const sx = Math.round(splices[0].x);
      const ys = splices.map((s) => ({ s, y: Math.round(s.y) })).sort((p, q) => Math.abs(p.y - a.y) - Math.abs(q.y - a.y));
      pts = [{ x: sx, y: Math.round(a.y) }, ...ys.map(({ s, y }) => { s.x = sx; s.y = y; return { x: sx, y, splice: s.id }; }), { x: sx, y: Math.round(b.y) }];
    }
    // no point on an end, and no point twice in a row (a splice's point always stays)
    w.pts = pts.filter((p, i) => p.splice || (!eqP(p, a) && !eqP(p, b) && !(i && eqP(p, pts[i - 1]))));
  }
  const bands = []; // the level bands laid so far: { y, x0, x1 }
  for (const cb of doc.cables) {
    if (placed.cables.has(cb.id)) continue;
    const ms = doc.wires.filter((w) => w.cable === cb.id);
    const avg = (end) => {
      const ps = ms.map((w) => pinWorld(w[end])).filter(Boolean);
      return ps.length ? { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length } : null;
    };
    const A = avg('a'), B = avg('b'), fa = fanEnd(ms, 'a'), fb = fanEnd(ms, 'b');
    // ends where every conductor leaves one side of a box fan out of it (REV-323); the band runs
    // straight between them, slanted if it must
    if (fa && fb && !eqP(fa, fb)) cb.pts = [fa, fb];
    // else a level band across the middle (level with its ends when they're level, REV-223), moved down
    // only as far as it takes to clear the bands already laid
    else if (A && B) {
      const x0 = Math.min(A.x, B.x), x1 = Math.max(A.x, B.x);
      let y = Math.round((A.y + B.y) / 2);
      while (bands.some((o) => Math.abs(o.y - y) < 2 && o.x0 < x1 && x0 < o.x1)) y += 2;
      bands.push({ y, x0, x1 });
      cb.pts = twoRoutePts({ x: A.x, y }, { x: B.x, y });
      if (fa && !eqP(fa, cb.pts[1])) cb.pts[0] = fa;
      if (fb && !eqP(fb, cb.pts[0])) cb.pts[1] = fb;
    }
    cb.labelSeg = 0; cb.labelT = 0.5; delete cb.labelCopies;
  }
  // the new wires leave LRU and inline connector pins straight out, as on the master (REV-255, REV-285)
  const boxPins = new Set(doc.comps.filter(isBoxComp).flatMap((c) => c.pins.map((p) => `${c.id}:${p.id}`)));
  if (fresh.size) straightRuns(boxPins, new Map(), () => true, fresh);
}

// A box's connected pins, for Hide unused (REV-155): on the master, its own wires; in a view, what's
// connected to something the view shows (REV-441); a face view draws no wires, so there the master's.
function viewWiredPins(c) {
  if (!vw.id || !shownMaster) return boxWiredPins(c);
  const conn = activeView()?.type === 'face' ? vw.masterConn || new Map() : connectionStatus();
  return new Set((c.pins || []).filter((p) => conn.get(`${c.id}:${p.id}`)).map((p) => p.id));
}

// ---------- connector faces (LRU-53) ----------
const FACE_P = 1.8; // contact pitch, grid units
const FACE_R = 0.62; // a contact's radius
const FACE_PAD = 0.5; // from the outline to the outermost contacts: room for a picked contact's ring (REV-157)
const FACE_CORNER = 1.5; // a face outline's corner radius, grid units (REV-219: was 0.6)
const FENCE_R = FACE_R + 0.2; // a group's fence around each of its contacts (REV-158)
const FENCE_INSET = 0.1; // a sub-group's fence sits this far inside its group's (REV-198)
const FENCE_SUB_TINT = 0.55; // how much of its shade a sub-group's fence fill takes (the group's takes 0.3)
// The faces' text, sized to the contacts and outlines (REV-156)
const LEG_ROW = 0.9, LEG_SUB_IN = 10; // the face legend: a row's height (grid units), a sub-group's indent (px) (REV-262)
const FACE_FONTS = {
  title: { weight: 700, size: 15 },
  info: { weight: 500, size: 12 },
  legend: { weight: 600, size: 12 },
  contact: { weight: 600, size: 12 },
  contactSmall: { weight: 600, size: 10 },
};
// The contact rows of a connector's face: its type's (connFace: the wide row first, sockets mirrored,
// mounting rotation applied), or for a type with no standard face, its contacts in rows of up to 12.
function faceRows(c, g) {
  const std = connFace(g);
  if (std) return { rows: std, std: true };
  let names = contactNames(g);
  if (!names.length) {
    names = [...new Set(c.pins.filter((p) => p.conn === g.id && String(p.label || '').trim()).map((p) => String(p.label).trim()))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }
  const n = Math.max(1, Math.ceil(names.length / 12)), per = Math.ceil(names.length / n) || 1;
  const rows = [];
  for (let i = 0; i < names.length; i += per) rows.push(names.slice(i, i + per));
  return { rows, std: false };
}
// The face view's subject connectors on one LRU, in the LRU's order.
function faceConnsOf(c) {
  const v = activeView();
  if (!v || v.type !== 'face') return [];
  const ids = new Set(v.subject.conns.filter((k) => k.c === c.id).map((k) => k.conn));
  return (c.conns || []).filter((g) => ids.has(g.id));
}
// Where each face goes: beside its LRU, front over rear, one connector under the other; or where it
// was moved to in this view (c.faceAt[connector id]: the front face's top left, REV-180).
function faceSpecs(c) {
  const out = [], b = worldBounds(c);
  let right = b.x1;
  for (const it of compLabels(c)) if (it.text && it.type !== 'comp' && it.type !== 'ver') right = Math.max(right, it.rect.x1 / G);
  let y = b.y0;
  for (const g of faceConnsOf(c)) {
    const { rows, std } = faceRows(c, g);
    // each row's start in contacts from the left: a standard type's (a high density D-sub's rows
    // are offset), else centred
    const fs = std ? connFaceStarts(g) : null;
    const K = fs ? fs.width : Math.max(1, ...rows.map((r) => r.length));
    const starts = rows.map((r, i) => (fs ? fs.starts[i] : (K - r.length) / 2));
    // staggered rows (each half a contact over from the last, a D-sub's) are close packed: a
    // honeycomb, rows sqrt(3)/2 of a pitch apart, so a contact's neighbours are level or at 60° (REV-198)
    const stagger = rows.length > 1 && starts.every((s, i) => !i || Math.abs(Math.abs(s - starts[i - 1]) % 1 - 0.5) < 1e-6);
    const RP = stagger ? (FACE_P * Math.sqrt(3)) / 2 : FACE_P;
    const w = K * FACE_P + 2 * FACE_PAD, h = (Math.max(1, rows.length) - 1) * RP + FACE_P + 2 * FACE_PAD;
    const at = c.faceAt?.[g.id];
    const x0 = at ? at.x : Math.ceil(right + 4), top = at ? at.y : y + 2;
    const pins = new Map();
    for (const p of c.pins) if (p.conn === g.id && String(p.label || '').trim()) pins.set(String(p.label).trim(), p);
    // the rear face sits under the front one, below the front's info line and its own title (REV-218)
    const rTop = top + h + 3.6;
    const contacts = (mirror, x, top) => rows.flatMap((row, i) => row.map((name, j) => {
      const jj = mirror ? row.length - 1 - j : j;
      const st = mirror ? K - starts[i] - row.length : starts[i];
      return { name, c, pin: pins.get(name) || null, x: x + FACE_PAD + FACE_P / 2 + st * FACE_P + jj * FACE_P, y: top + FACE_PAD + FACE_P / 2 + i * RP };
    }));
    // a D-sub's shell: its sides at 60°, as the contacts are packed, set out from the contacts by the
    // margin all round, wide on the side of contact 1's row (the bottom when mounted at 180°) (REV-200)
    const dsub = std && /^D/.test(g.type || '');
    const face = (mirror, fx, top) => {
      if (!dsub) return { x: fx, y: top, w, h, contacts: contacts(mirror, fx, top) };
      const ks = contacts(mirror, 0, top), y1 = top + h, s = 1 / Math.sqrt(3), m = (FACE_PAD + FACE_P / 2) * (2 / Math.sqrt(3));
      const wb = Number(g.rot) === 180, d = (k) => (wb ? y1 - k.y : k.y - top); // how far in from the wide side
      const a = Math.min(...ks.map((k) => k.x - s * d(k))) - m, bx = Math.max(...ks.map((k) => k.x + s * d(k))) + m;
      const shift = fx - a;
      for (const k of ks) k.x += shift;
      const L = a + shift, R = bx + shift, n = s * h;
      const poly = wb ? [[L + n, top], [R - n, top], [R, y1], [L, y1]] : [[L, top], [R, top], [R - n, y1], [L + n, y1]];
      return { x: fx, y: top, w: R - L, h, contacts: ks, poly };
    };
    const front = { ...face(false, x0, top), title: `${g.name || 'Connector'} front (mating side)` };
    const rear = { ...face(true, x0, rTop), title: `${g.name || 'Connector'} rear (wire side)` };
    const info = [g.type ? connType(g.type)?.name || g.type : 'No connector type', g.gender ? optName(CONN_GENDERS, g.gender) : '', Number(g.rot) === 180 ? 'mounted at 180°' : '', std ? '' : 'contacts in order (no standard face)'].filter(Boolean).join(' · ');
    // the groups on this connector with a color: a legend under the faces, one column per group, its
    // sub-groups in their shades stacked under it (REV-193, REV-262)
    const legend = (c.groups || []).filter((gr) => gr.color && c.pins.some((p) => p.conn === g.id && p.group === gr.id)).map((gr) => {
      const items = [{ name: gr.name || 'Group', color: groupColorHex(gr.color) },
        ...(gr.subs || []).filter((s) => c.pins.some((p) => p.conn === g.id && p.sub === s.id)).map((s) => ({ name: s.name || 'Sub-group', color: tintHex(subColorHex(c, s.id), FENCE_SUB_TINT), sub: true }))];
      return { items, w: Math.max(...items.map((l) => (l.sub ? LEG_SUB_IN : 0) + 16 + measure(l.name, FACE_FONTS.legend))) + 14 };
    });
    // the columns wrap onto new lines at the faces' width, each line as tall as its tallest column
    const legMax = Math.max(front.w, rear.w, measure(info, FACE_FONTS.info) / G) * G;
    let lx = 0, ly = 0, lineRows = 0;
    for (const col of legend) {
      if (lx > 0 && lx + col.w - 14 > legMax) { lx = 0; ly += lineRows; lineRows = 0; }
      col.dx = lx; col.dy = ly; lx += col.w; lineRows = Math.max(lineRows, col.items.length);
    }
    const legRows = ly + lineRows;
    const bottom = rTop + h + (legend.length ? 1.8 + (legRows - 1) * LEG_ROW : 0.4);
    out.push({ c, g, front, rear, info, legend, x0, x1: x0 + Math.max(front.w, rear.w, measure(info, FACE_FONTS.info) / G, Math.max(0, ...legend.map((col) => (col.dx + col.w - 14) / G))), y0: at ? top - 2 : y, y1: bottom, std, rows, K });
    if (!at) y = bottom + 1.6; // a moved face leaves no gap in the column
  }
  return out;
}
// A face's titles as label frames (render.js rectFrame): the handle that picks and drags the face
// block (REV-185), with the hover halo every label has.
function faceTitleFrames(f) {
  return [f.front, f.rear].map((s) => {
    const w = measure(s.title, FACE_FONTS.title), h = labelH(FACE_FONTS.title), x0 = s.x * G, y = (s.y - 0.9) * G;
    return rectFrame({ x0, x1: x0 + w, y0: y - h / 2, y1: y + h / 2 });
  });
}
// interact.js hitTest: in a face view, a contact ('facepin', the normal cursor: a click picks its
// pin) or a face's title ('faceblock', the four-way cursor: a click picks the face, a drag moves it).
// The rest of a face is not a handle, so clicking round the contacts never moves it (REV-183, REV-185).
function faceHitTest(w) {
  if (!vw.id || activeView()?.type !== 'face') return null;
  const k = faceHit(w);
  if (k) return { t: 'facepin', comp: k.c, face: k };
  const fs = allFaces();
  for (let i = fs.length - 1; i >= 0; i--) {
    const Fs = faceTitleFrames(fs[i]), si = Fs.findIndex((x) => onLabel(x, w.x, w.y));
    if (si >= 0) return { t: 'faceblock', comp: fs[i].c, face: fs[i], F: Fs[si], si };
  }
  return null;
}
// The inspector for a picked face (REV-185): what it shows, where it sits, Reset place.
function faceInspectorHtml() {
  const c = getComp(vw.faceSel.c), f = c && faceSpecs(c).find((x) => x.g.id === vw.faceSel.g);
  if (!f) return '';
  const g = f.g, back = `<button class="link" data-act="face-lru" title="Select the LRU">${esc(lruName(c))}</button>`;
  const tip = infoTip("A connector's faces in this view: the mating side and the wire side, its contacts colored by group (a sub-group's in a shade of its group's). Drag its title to move it, or use the arrow keys; where it goes is this view's own. Click a contact to pick its pin. <b>Reset place</b>, or a double-click on its title, puts it back beside its LRU.");
  const rows = [['Type', g.type ? connType(g.type)?.name || g.type : 'Not set'], ['Gender', g.gender ? optName(CONN_GENDERS, g.gender) : 'Not set'], ['Mounted', Number(g.rot) === 180 ? 'Turned 180°' : 'Upright'], ['Contacts', String(f.front.contacts.length)]];
  return titleSec(`Connector face${tip}`, crumbLine(esc(g.name || 'Connector'), [back]))
    + sec(`${secHead('Properties')}${rows.map(([k, v]) => `<div class="field inline"><span>${esc(k)}</span><span class="val">${esc(v)}</span></div>`).join('')}`)
    + sec(`${secHead('Actions')}<div class="insp-actions wrap"><button data-act="face-pins" title="Select the LRU with this connector's pins picked">Pick its pins</button><button data-act="face-reset" title="Put the face back beside its LRU"${c.faceAt?.[g.id] ? '' : ' disabled'}>Reset place</button></div>`, 'acts-sec');
}
function faceAction(act) {
  const fs = vw.faceSel, c = fs && getComp(fs.c);
  if (!c) return;
  if (act === 'face-reset') {
    if (!c.faceAt?.[fs.g]) return;
    const snap = snapshot();
    const { [fs.g]: _, ...rest } = c.faceAt;
    if (Object.keys(rest).length) c.faceAt = rest; else delete c.faceAt;
    pushUndo(snap); touch();
    return;
  }
  vw.faceSel = null;
  selectOnly({ t: 'comp', id: c.id });
  if (act === 'face-pins') pickPins(c, memberPins(c, 'conn', fs.g), null, false, { key: 'conn', id: fs.g });
  emit(); invalidate();
}
// Put a face block at the front face's top left (grid units), in this view only.
function setFaceAt(c, gid, x, y) {
  c.faceAt = { ...(c.faceAt || {}), [gid]: { x: Math.round(x), y: Math.round(y) } };
}
function faceBottom(c) {
  const f = faceSpecs(c);
  return Math.max(worldBounds(c).y1, ...f.map((s) => s.y1));
}
function allFaces() {
  const v = activeView();
  if (!v || v.type !== 'face') return [];
  return state.doc.comps.filter(isBoxComp).flatMap(faceSpecs);
}
function faceHit(w) {
  for (const f of allFaces()) {
    for (const side of [f.front, f.rear]) {
      if (w.x < side.x - 0.3 || w.x > side.x + side.w + 0.3 || w.y < side.y - 0.3 || w.y > side.y + side.h + 0.3) continue;
      for (const k of side.contacts) if (Math.hypot(w.x - k.x, w.y - k.y) <= FACE_R + 0.15) return { c: f.c, g: f.g, ...k };
    }
  }
  return null;
}
// A connector's outline: a D-sub's shell is a trapezoid, wide on the side of its longest row (the
// bottom for one mounted at 180°, REV-157); anything else a rounded rectangle. Corners are rounded
// either way.
function traceFace(ctx, s, dsub, wideBottom) {
  const x0 = s.x * G, y0 = s.y * G, x1 = (s.x + s.w) * G, y1 = (s.y + s.h) * G, r = FACE_CORNER * G;
  // a D-sub's shell is worked out with its contacts (faceSpecs: s.poly); anything else a rectangle
  const P = s.poly ? s.poly.map(([x, y]) => [x * G, y * G]) : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  ctx.beginPath();
  ctx.moveTo((P[0][0] + P[1][0]) / 2, y0);
  for (let i = 1; i <= 4; i++) { const a = P[i % 4], b = P[(i + 1) % 4]; ctx.arcTo(a[0], a[1], b[0], b[1], r); }
  ctx.closePath();
}
function drawFaces(ctx, exp) {
  const pk = !exp && state.pick ? state.pick : null;
  const conn = vw.masterConn || new Map();
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const f of allFaces()) {
    const dsub = f.std && /^D/.test(f.g.type || '');
    const wideBottom = f.rows.length > 1 && f.rows[f.rows.length - 1].length > f.rows[0].length;
    const hid = hiddenSet(f.c); // pins hidden in this view aren't colored or fenced (REV-155)
    const groupOf = (pin) => (pin && !hid?.has(pin.id) ? boxGroup(f.c, pin.group) : null);
    const picked = !exp && vw.faceSel && vw.faceSel.c === f.c.id && vw.faceSel.g === f.g.id;
    const hov = !exp && state.hover?.t === 'faceblock' && state.hover.face.c === f.c && state.hover.face.g.id === f.g.id;
    const frames = faceTitleFrames(f);
    [f.front, f.rear].forEach((s, si) => {
      traceFace(ctx, s, dsub, wideBottom);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 1.6; ctx.stroke();
      // the title is the face's handle: a label's hover halo, and the selected color when picked
      const on = hov && state.hover.si === si, tc = picked ? COLORS.accent : COLORS.ink;
      if (on) drawLabelHalo(ctx, frames[si]);
      if (on) { ctx.font = fontCss(FACE_FONTS.title); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = tc; ctx.fillText(s.title, s.x * G, (s.y - 0.9) * G); }
      else haloText(ctx, s.title, s.x * G, (s.y - 0.9) * G, FACE_FONTS.title, 'left', tc);
      drawFences(ctx, s.contacts, groupOf);
      for (const k of s.contacts) {
        const p = { x: k.x, y: k.y }, r = FACE_R * G; // grid point, radius in px
        const pin = k.pin, gr = groupOf(pin);
        const color = (gr && groupColorHex(gr.color)) || COLORS.ink; // a sub-group's shade is its fence's (REV-198)
        const unused = !pin || ['unused', 'nc'].includes(pin.state) || !!hid?.has(pin.id);
        const on = !unused && !!conn.get(`${f.c.id}:${pin.id}`);
        // the connection-mark rule: filled when connected, an empty circle when not; a contact with
        // nothing assigned (or hidden in this view) is an empty grey circle
        if (on) { fillCircle(ctx, p, r, color); }
        else { fillCircle(ctx, p, r, '#ffffff'); strokeCircle(ctx, p, r - 0.8, unused ? '#b8bcc2' : color, 1.8); }
        ctx.font = fontCss(k.name.length > 2 ? FACE_FONTS.contactSmall : FACE_FONTS.contact);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = on ? '#ffffff' : unused ? '#9aa0a6' : COLORS.ink;
        ctx.fillText(k.name, p.x * G, p.y * G + 0.5);
      }
      // picked contacts (REV-201), drawn after every contact so none covers a ring: a white gap then
      // a thick accent ring, which reads on any fence color
      if (pk && pk.comp === f.c.id) for (const k of s.contacts) {
        if (!k.pin || !pk.pins.includes(k.pin.id)) continue;
        const p = { x: k.x, y: k.y }, r = FACE_R * G;
        strokeCircle(ctx, p, r + 3.5, '#ffffff', 5);
        strokeCircle(ctx, p, r + 3.5, COLORS.accent, 3);
      }
    });
    // the face block picked to move (REV-180): a rounded accent outline round it
    if (!exp && vw.faceSel && vw.faceSel.c === f.c.id && vw.faceSel.g === f.g.id) {
      const x0 = (f.x0 - 0.6) * G, y0 = (f.front.y - 2) * G, x1 = (f.x1 + 0.6) * G, y1 = (f.y1 + 0.4) * G;
      ctx.beginPath(); ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 8);
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
    }
    haloText(ctx, f.info, f.front.x * G, (f.front.y + f.front.h + 0.9) * G, FACE_FONTS.info, 'left', COLORS.muted);
    const lx = f.rear.x * G;
    const ly = (f.rear.y + f.rear.h + 1.0) * G; // the legend under the rear face (REV-218)
    for (const col of f.legend) {
      col.items.forEach((l, i) => {
        const x = lx + col.dx + (l.sub ? LEG_SUB_IN : 0), y = ly + (col.dy + i) * LEG_ROW * G;
        fillCircle(ctx, { x: (x + 6) / G, y: y / G }, l.sub ? 4.5 : 6, l.color);
        haloText(ctx, l.name, x + 16, y, FACE_FONTS.legend, 'left', COLORS.ink);
      });
    }
  }
  ctx.restore();
}
// A group's fence (REV-158): its contacts on one face wrapped in one rounded fill, a light tint of the
// group's legend color, so the groups read at a glance. Neighbours in the group (the next contact in a
// row, or one half a pitch over in the next row) are joined. Pre-mixed with white, so overlaps don't
// darken.
const tintHex = (hex, k = 0.3) => {
  const n = parseInt(String(hex).slice(1), 16);
  if (!Number.isFinite(n) || String(hex).length !== 7) return null;
  const mix = (v) => Math.round(255 - (255 - v) * k);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
};
function drawFences(ctx, contacts, groupOf) {
  const byGroup = new Map();
  for (const k of contacts) {
    const gr = groupOf(k.pin);
    if (!gr?.color || ['unused', 'nc'].includes(k.pin.state)) continue;
    if (!byGroup.has(gr)) byGroup.set(gr, []);
    byGroup.get(gr).push(k);
  }
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [gr, ks] of byGroup) {
    const fill = tintHex(groupColorHex(gr.color));
    if (!fill) continue;
    fenceShape(ctx, ks, FENCE_R, fill);
    // each sub-group fenced inside it, filled with its shade of the group's color (REV-198)
    const c = ks[0].c;
    for (const s of gr.subs || []) {
      const sk = ks.filter((k) => k.pin.sub === s.id);
      const shade = c && sk.length ? subColorHex(c, s.id) : null;
      if (shade) fenceShape(ctx, sk, FENCE_R - FENCE_INSET, tintHex(shade, FENCE_SUB_TINT));
    }
  }
  ctx.restore();
}
// One fence: the contacts given, each a circle of radius R, neighbours (a contact pitch apart, which
// on a honeycomb face is level or at 60°) joined by a band as wide, and the triangles (and squares,
// on a grid) between neighbours that all join filled. Its walls are so at 0° and 60° with round
// ends, as Garmin fences its contacts (REV-182, REV-198).
function fenceShape(ctx, ks, R, fill) {
  ctx.fillStyle = ctx.strokeStyle = fill;
  ctx.lineWidth = 2 * R * G;
  const near = ks.map(() => new Set());
  for (let i = 0; i < ks.length; i++) {
    fillCircle(ctx, ks[i], R * G, fill);
    for (let j = i + 1; j < ks.length; j++) {
      if (Math.hypot(ks[i].x - ks[j].x, ks[i].y - ks[j].y) > 1.05 * FACE_P) continue;
      near[i].add(j); near[j].add(i);
      ctx.beginPath(); ctx.moveTo(ks[i].x * G, ks[i].y * G); ctx.lineTo(ks[j].x * G, ks[j].y * G); ctx.stroke();
    }
  }
  const poly = (ids) => { ctx.beginPath(); ids.forEach((n, m) => ctx[m ? 'lineTo' : 'moveTo'](ks[n].x * G, ks[n].y * G)); ctx.closePath(); ctx.fill(); };
  for (let i = 0; i < ks.length; i++) {
    for (const j of near[i]) {
      if (j <= i) continue;
      for (const k of near[j]) {
        if (k === i) continue;
        if (k > j && near[i].has(k)) poly([i, j, k]); // a triangle, once
        else if (!near[i].has(k)) {
          for (const l of near[k]) if (l !== j && l > i && near[i].has(l) && !near[j].has(l)) poly([i, j, k, l]); // a ring of four
        }
      }
    }
  }
}
// A breaker's or fuse's rating, by the part, when its label doesn't already say it (LRU-54).
function drawRatings(ctx) {
  for (const c of state.doc.comps) {
    if (!c.rating || !partParams(c).some((p) => p.key === 'rating')) continue;
    const t = `${c.rating}A`;
    if (compText(c).includes(t)) continue;
    const b = worldBounds(c);
    haloText(ctx, t, ((b.x0 + b.x1) / 2) * G, (b.y1 + 0.75) * G, FONTS.func, 'center', COLORS.ink);
  }
}
// render.js: drawn after the parts and wires
function drawViewExtras(ctx, exp) {
  const v = activeView();
  if (!v || !shownMaster) return;
  if (v.type === 'face') drawFaces(ctx, exp);
  if (v.type === 'power') drawRatings(ctx);
}
// model.js contentBounds(): the faces are part of what's drawn (fit, print, PNG)
function viewExtraBounds() {
  if (!shownMaster) return [];
  return allFaces().map((f) => ({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 }));
}
// render.js: a pin connected in the master shows connected in a view
function viewConnections(conn) {
  if (!vw.id || !vw.masterConn) return conn;
  const out = new Map(conn);
  for (const [k, on] of vw.masterConn) if (on && out.has(k)) out.set(k, true);
  return out;
}

// ---------- settling an edit made in a view ----------
function compData(c) {
  const d = { ...c };
  for (const k of [...COMP_LAYOUT, ...COMP_KEEP]) delete d[k];
  // a box's arrangement is the view's own (REV-163): only what its pins, connectors and groups say
  if (Array.isArray(c.pins)) {
    const byId = (a, b) => String(a.id).localeCompare(String(b.id));
    d.pins = c.pins.map((p) => omit(p, ['side', 'row'])).sort(byId);
    if (Array.isArray(c.conns)) d.conns = [...c.conns].sort(byId);
    if (Array.isArray(c.groups)) d.groups = c.groups.map((g) => (g.subs ? { ...g, subs: [...g.subs].sort(byId) } : g)).sort(byId);
    if (c.mate) d.mate = omit(c.mate, ['order', 'gaps', 'hid']); // the pair's rows are the view's own (REV-287)
  }
  return d;
}
const omit = (o, keys) => { const d = { ...o }; for (const k of keys) delete d[k]; return d; };
const sameIds = (a, b) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));
// What changed that a view can't change, as the hint to show; '' if nothing did.
// (the view's own texts and notes come and go: REV-445)
function structureChange(before, after) {
  const parts = (d) => d.comps.filter((c) => !c.viewOwn);
  if (!sameIds(parts(before), parts(after)) || !sameIds(before.cables, after.cables) || !sameIds(before.wires, after.wires)) {
    return 'A view only arranges what it shows: parts, wires and cables are added and deleted on the Master tab.';
  }
  for (const w of after.wires) {
    const o = before.wires.find((x) => x.id === w.id);
    if (JSON.stringify([w.a, w.b, w.cable, w.ci]) !== JSON.stringify([o.a, o.b, o.cable, o.ci])) {
      return 'Connections are made on the Master tab (LRU-50). A view shows them, and its wires can be bent and moved, not reconnected.';
    }
  }
  for (const c of after.comps) {
    if (c.viewOwn) continue;
    const o = before.comps.find((x) => x.id === c.id);
    if (c.seq !== o.seq) return 'Parts are changed on the Master tab.';
    if (Array.isArray(c.pins) && JSON.stringify(c.pins.map((p) => p.id).sort()) !== JSON.stringify((o.pins || []).map((p) => p.id).sort())) {
      return "An LRU's pins are added and removed on the Master tab. In a view you can change what they say and how they're grouped.";
    }
  }
  return '';
}
// Send the view's data edits to the master. Returns a hint if one can't go (and changes nothing).
function applyData(before, after) {
  const M = shownMaster, edits = [];
  const find = (list, id) => list.find((x) => x.id === id);
  for (const c of after.comps) {
    const d = compData(c), was = find(before.comps, c.id);
    // (a part back by undo is as the master has it: REV-446)
    if (c.viewOwn || !was || JSON.stringify(d) === JSON.stringify(compData(was))) continue;
    const i = M.comps.findIndex((x) => x.id === c.id);
    if (i < 0) continue;
    const m = M.comps[i], next = structuredClone(d);
    // the master keeps its own places, hidden pins and primary (REV-164)
    for (const k of ['x', 'y', 'rot', 'mir', 'pos', ...COMP_KEEP]) { if (k in m) next[k] = structuredClone(m[k]); else delete next[k]; }
    // and its own arrangement of a box (REV-163)
    if (next.mate && m.mate) for (const k of ['order', 'gaps', 'hid']) { if (k in m.mate) next.mate[k] = structuredClone(m.mate[k]); else delete next.mate[k]; }
    if (Array.isArray(next.pins) && Array.isArray(m.pins)) applyArrangement(next, boxArrangement(m));
    if (Array.isArray(next.pins)) {
      const ids = new Set(next.pins.map((p) => p.id));
      if (M.wires.some((w) => [w.a, w.b].some((r) => r.c === c.id && !isShieldPin(r) && !ids.has(r.p)))) return 'That pin has a wire in the master: remove the wire there first.';
    }
    edits.push(() => { M.comps[i] = next; });
  }
  for (const [list, keys] of [['wires', WIRE_LAYOUT], ['cables', CABLE_LAYOUT]]) {
    for (const o of after[list]) {
      const d = omit(o, keys), was = find(before[list], o.id);
      if (!was || JSON.stringify(d) === JSON.stringify(omit(was, keys))) continue;
      const i = M[list].findIndex((x) => x.id === o.id);
      if (i < 0) continue;
      const m = M[list][i], next = structuredClone(d);
      for (const k of keys) { if (k in m) next[k] = m[k]; }
      edits.push(() => { M[list][i] = next; });
    }
  }
  // the drawing's own data (acknowledged warnings)
  for (const k of new Set([...Object.keys(after), ...Object.keys(before)])) {
    if (['comps', 'wires', 'cables', 'nextId', 'viewSubject'].includes(k)) continue;
    if (JSON.stringify(after[k]) === JSON.stringify(before[k])) continue;
    edits.push(() => { if (k in after) M[k] = structuredClone(after[k]); else delete M[k]; });
  }
  edits.forEach((f) => f());
  M.nextId = Math.max(M.nextId || 1, after.nextId || 1);
  return '';
}
// model.js touch(): settle the edit (mid-drag, once the drag is dropped)
function viewsAfterTouch() {
  if (!vw.id || !shownMaster) return;
  if (state.drag) { vw.pending = true; return; }
  settleView();
}
function settleView() {
  vw.pending = false;
  const v = activeView();
  if (!v || !shownMaster) return;
  const before = JSON.parse(vw.good), after = state.doc;
  for (const c of after.comps) if (!c.viewOwn && isAnnot(c) && !before.comps.some((o) => o.id === c.id)) c.viewOwn = true;
  // an undo or redo past a change of what the view shows: that comes back with it (REV-446)
  const turned = JSON.stringify(before.viewSubject) !== JSON.stringify(after.viewSubject);
  if (turned) { v.subject = structuredClone(after.viewSubject); viewJoinsRefresh(); }
  // (a safety net: what would change a connection is stopped before it starts, REV-286)
  const why = (turned ? '' : structureChange(before, after)) || (turned || viewJointsOk() ? '' : 'Parts are joined and taken apart on the Master tab.') || applyData(before, after);
  if (why) { blockViewEdit(why); return; }
  if (storeLayout(v, after) || JSON.stringify(compareKey(before)) !== JSON.stringify(compareKey(after))) viewsChanged();
  vw.good = snapshot();
}
const compareKey = (d) => [d.comps.map(compData), d.wires, d.cables];
// Put the view back as it was, and say why.
function blockViewEdit(why) {
  const top = undoStack[undoStack.length - 1];
  if (top && top.snap === vw.good) undoStack.pop();
  revertTo(vw.good);
  state.wire = null; state.cableDraft = null; state.cond = null;
  pruneSelection();
  notify(why, 7000);
  flash();
  invalidate();
}
// Only what's there: selection items and picked pins of things the drawing doesn't have are dropped.
function pruneSelection() {
  for (const [k, it] of [...state.sel]) {
    const ok = it.t === 'comp' ? getComp(it.id) : it.t === 'wire' ? getWire(it.id) : it.t === 'bpin' ? getComp(it.id)?.pins?.some((p) => p.id === it.pin) : false;
    if (!ok) state.sel.delete(k);
  }
  const pk = state.pick, c = pk && getComp(pk.comp);
  if (pk && (!c || !state.sel.has(`c${c.id}`))) state.pick = null;
  else if (pk) { pk.pins = pk.pins.filter((id) => c.pins.some((p) => p.id === id)); if (!pk.pins.length) state.pick = null; }
}

// ---------- tabs ----------
function buildActive(v) {
  const { doc, placed } = buildViewDoc(v, shownMaster);
  state.doc = doc;
  reindex();
  defaultLayout(v, placed);
  reindex();
  syncSplices();
  if (storeLayout(v, state.doc)) viewsChanged();
  vw.good = snapshot();
  vw.masterConn = withMaster(() => connectionStatus());
  // the master's pin-to-pin joins: the only ones a view has, wherever its parts sit (REV-288)
  vw.pinJoins = withMaster(() => {
    const s = new Set();
    for (const l of pinSpots().values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (l[i].c !== l[j].c) s.add(pinPairKey(l[i].c.id, l[i].pin, l[j].c.id, l[j].pin));
    return s;
  });
  viewJoinsRefresh();
}
function viewJoinsRefresh() { vw.joins = joinsKey(masterJoins(new Set(state.doc.comps.filter((c) => kindOf(c) !== 'node').map((c) => c.id)))); }
function enterView(id) {
  const v = projectViews().find((x) => x.id === id);
  if (!v) return false;
  vw.masterAtEnter = snapshot();
  vw.mUndo = undoStack.splice(0); vw.mRedo = redoStack.splice(0);
  shownMaster = state.doc;
  vw.id = id;
  buildActive(v);
  return true;
}
function leaveView() {
  if (!vw.id) return;
  if (vw.pending) settleView();
  if (shownMaster) { state.doc = shownMaster; shownMaster = null; reindex(); }
  undoStack.splice(0, undoStack.length, ...(vw.mUndo || []));
  redoStack.splice(0, redoStack.length, ...(vw.mRedo || []));
  // one undo step on the master takes back what the view changed there
  const data = (s) => JSON.stringify({ ...JSON.parse(s), nextId: 0 }); // (a new id alone is no change)
  if (vw.masterAtEnter && data(masterSnapshot()) !== data(vw.masterAtEnter)) pushUndo(vw.masterAtEnter);
  vw.id = null; vw.mUndo = vw.mRedo = null; vw.masterConn = null; vw.pinJoins = null; vw.masterAtEnter = '';
}
// Show a tab: a view's id, or null for the master. The selection comes along (LRU-66).
function showTab(id) {
  id = id || null;
  if (id === vw.id) return;
  closeEditor();
  if (state.tool !== 'select') setTool('select');
  state.wire = null; state.cableDraft = null; state.cond = null; state.drag = null;
  vw.cams.set(vw.id || 'master', { ...state.view });
  leaveView();
  if (id && !enterView(id)) id = null;
  pruneSelection();
  document.body.classList.toggle('in-view', !!vw.id);
  const cam = vw.cams.get(id || 'master');
  stopCamera();
  if (cam) { Object.assign(state.view, cam); clampView(); } else fitView({ instant: true });
  inspSig = '';
  emit(); invalidate();
  state.canvas.focus({ preventScroll: true });
}
// model.js loadDoc(): another drawing is coming; the master is the drawing again first
function viewsBeforeLoad() {
  if (vw.id) { leaveView(); document.body.classList.remove('in-view'); }
  vw.cams.clear();
  vw.sig = '';
}
// Rebuild the shown view after its subject changed. Its undo history carries on: each step holds the
// subject it had (REV-446).
function rebuildActive() {
  const v = activeView();
  if (!v) return;
  buildActive(v);
  pruneSelection();
  inspSig = '';
  emit(); invalidate();
}

// ---------- making views ----------
// What the selection says, for a new view: LRUs, connectors (from picked pins) and wires.
function selectionParts() {
  const lrus = new Set(), conns = [], wires = new Set(), parts = new Set();
  const addConn = (c, conn) => { if (!conns.some((k) => k.c === c && k.conn === conn)) conns.push({ c, conn }); };
  const pk = boxPicks();
  for (const it of selItems()) {
    if (it.t === 'comp') {
      const c = getComp(it.id);
      if (isBoxComp(c)) { if (!(pk && pk.comp === c)) lrus.add(c.id); }
      else if (c && !c.viewOwn && kindOf(c) !== 'node') parts.add(c.id); // any other part (REV-441)
    } else if (it.t === 'wire') wires.add(it.id);
    else if (it.t === 'bpin') {
      const p = getComp(it.id)?.pins?.find((q) => q.id === it.pin);
      if (p?.conn) addConn(it.id, p.conn); else lrus.add(it.id);
    }
  }
  if (pk) {
    const ids = [...new Set(pk.comp.pins.filter((p) => pk.pins.includes(p.id) && p.conn).map((p) => p.conn))];
    if (ids.length) ids.forEach((conn) => addConn(pk.comp.id, conn)); else lrus.add(pk.comp.id);
  }
  return { lrus: [...lrus], conns, wires: [...wires], parts: [...parts] };
}
const selEmpty = (s) => !s.lrus.length && !s.conns.length && !s.wires.length && !s.parts.length;
// Is the selection all the view's own texts and notes? (Those can be deleted: REV-445.)
const viewOwnSel = () => { const cs = selectedComps(); return cs.length > 0 && !selectedWires().length && cs.every((c) => c.viewOwn); };
// The view types that fit a selection, the one it suggests first.
function typesFor(s) {
  if (s.conns.length) return ['face', 'interconnect', 'power'];
  if (s.lrus.length > 1) return ['interconnect', 'power', 'face'];
  if (s.lrus.length === 1) return s.wires.length || s.parts.length ? ['interconnect'] : ['interconnect', 'face', 'power'];
  if (s.wires.length || s.parts.length) return ['interconnect'];
  return masterDoc().comps.some(isBoxComp) ? ['power'] : [];
}
function subjectFor(type, s) {
  const M = masterDoc();
  const lrus = [...new Set([...s.lrus, ...s.conns.map((k) => k.c)])];
  const out = { all: false, lrus: [], conns: [], wires: [], omit: [], hide: [], parts: [] };
  if (type !== 'face') out.parts = [...s.parts];
  if (type === 'interconnect') {
    out.lrus = lrus;
    out.wires = [...s.wires];
    // one LRU on its own: it and every LRU it's wired to
    if (lrus.length === 1 && !s.wires.length && !s.parts.length) out.lrus = [lrus[0], ...partnersOf(M, lrus[0])];
  } else if (type === 'face') {
    out.conns = s.conns.length ? [...s.conns] : lrus.flatMap((id) => (M.comps.find((c) => c.id === id)?.conns || []).map((g) => ({ c: id, conn: g.id })));
  } else {
    out.lrus = lrus;
    out.all = !lrus.length;
  }
  return out;
}
function viewName(type, sub) {
  const names = (ids) => ids.map((id) => lruName(masterComp(id)));
  const list = (a, sep) => (a.length > 3 ? `${a.slice(0, 3).join(sep)} +${a.length - 3}` : a.join(sep));
  const shown = [...sub.lrus, ...sub.parts];
  if (type === 'interconnect') return shown.length ? `Interconnect: ${list(names(shown), ' – ')}` : `Interconnect: ${sub.wires.length} wire${sub.wires.length === 1 ? '' : 's'}`;
  if (type === 'face') {
    const k = sub.conns.map((x) => `${lruName(masterComp(x.c))} ${boxConn(masterComp(x.c) || {}, x.conn)?.name || ''}`.trim());
    return `Face: ${list(k, ', ')}`;
  }
  return sub.all ? 'Power and ground' : `Power and ground: ${list(names(sub.lrus), ', ')}`;
}
function describeSel(s) {
  const bits = [];
  if (s.lrus.length) bits.push(`${s.lrus.length} LRU${s.lrus.length === 1 ? '' : 's'}`);
  if (s.conns.length) bits.push(`${s.conns.length} connector${s.conns.length === 1 ? '' : 's'}`);
  if (s.parts.length) bits.push(`${s.parts.length} other part${s.parts.length === 1 ? '' : 's'}`);
  if (s.wires.length) bits.push(`${s.wires.length} wire${s.wires.length === 1 ? '' : 's'}`);
  return bits.length ? bits.join(', ') : 'every LRU (nothing is selected)';
}
// New view (LRU-62), and from a view, New view from this (LRU-63): of what's selected, as the type
// the selection suggests or another that fits. Views need a project (LRU-68).
async function newView() {
  closeEditor();
  if (typeof prj === 'undefined') return;
  if (!prj.current) {
    const a = await prjAsk('Views are saved in a project, as tabs beside its master. Make this drawing a project first?', [
      { key: 'make', label: 'Make a project', cls: 'primary' }, { key: 'cancel', label: 'Cancel' },
    ]);
    if (a !== 'make' || !(await makeProjectFromDrawing())) return;
  }
  const s = selectionParts(), types = typesFor(s);
  if (!types.length) { notify('Select LRUs, a connector (click its name to pick its pins) or wires, then choose New view.'); return; }
  const type = await prjAsk(`New view of ${describeSel(s)}. What kind of view?`, [
    ...types.map((t, i) => ({ key: t, label: VIEW_TYPES[t].name, cls: i === 0 ? 'primary' : '' })),
    { key: 'cancel', label: 'Cancel' },
  ]);
  if (!type) { state.canvas.focus(); return; }
  const subject = subjectFor(type, s);
  const v = { id: viewNewId(), name: viewName(type, subject), type, subject, layout: emptyLayout() };
  projectViews().push(v);
  viewsChanged();
  showTab(v.id);
  if (!state.doc.comps.length) notify('Nothing to show yet: this view has nothing from the master in it.');
  else if (type === 'interconnect' && !state.doc.wires.length) notify('These LRUs have no connections between them in the master.');
}
// Add to view… (LRU-64): the selection joins another view's subject.
async function addToView() {
  closeEditor();
  const views = projectViews().filter((x) => x.id !== vw.id);
  if (!views.length) { notify('There is no other view yet. Make one with New view (V).'); return; }
  const s = selectionParts();
  if (selEmpty(s)) { notify('Select parts, a connector or wires to add.'); return; }
  const id = await prjAsk(`Add ${describeSel(s)} to which view?`, [...views.slice(0, 14).map((x) => ({ key: x.id, label: x.name })), { key: 'cancel', label: 'Cancel' }]);
  const v = id && views.find((x) => x.id === id);
  if (!v) { state.canvas.focus(); return; }
  const sub = v.subject, before = JSON.stringify(sub);
  const lrus = [...new Set([...s.lrus, ...s.conns.map((k) => k.c)])];
  // any part or wire can go in any diagram (REV-441); a connector face is made of connectors
  if (v.type === 'face' && !lrus.length) {
    notify(`"${v.name}" shows connector faces. Add an LRU or one of its connectors.`);
    state.canvas.focus(); return;
  }
  if (v.type === 'face') {
    const M = masterDoc();
    const add = s.conns.length ? s.conns : lrus.flatMap((cid) => (M.comps.find((c) => c.id === cid)?.conns || []).map((g) => ({ c: cid, conn: g.id })));
    for (const k of add) if (!sub.conns.some((x) => x.c === k.c && x.conn === k.conn)) sub.conns.push(k);
  } else {
    const M = masterDoc(), put = (list, id2) => { if (!list.includes(id2)) list.push(id2); };
    sub.parts ||= []; sub.hide ||= [];
    // a power map takes an inline connector as a part: it's on the way, not a unit (REV-226)
    for (const id2 of lrus) if (v.type === 'power' && masterComp(id2)?.mate) put(sub.parts, id2); else if (!sub.all) put(sub.lrus, id2);
    for (const id2 of s.parts) put(sub.parts, id2);
    for (const w of s.wires) put(sub.wires, w);
    sub.omit = sub.omit.filter((w) => !s.wires.includes(w));
    // what was taken out before comes back, a wire's ends with it
    const back = new Set([...lrus, ...s.parts, ...M.wires.filter((w) => s.wires.includes(w.id)).flatMap((w) => [w.a, w.b]).filter((r) => !isShieldPin(r)).map((r) => r.c)]);
    sub.hide = sub.hide.filter((id2) => !back.has(id2));
  }
  if (JSON.stringify(sub) === before) { notify(`"${v.name}" already shows that.`); state.canvas.focus(); return; }
  viewsChanged();
  notify(`Added to "${v.name}".`);
  state.canvas.focus();
}
// Remove from view (LRU-64): the selection leaves the shown view's subject.
function removeFromView() {
  const v = activeView();
  if (!v) return;
  if (viewOwnSel()) { deleteSelection(); return; }
  const s = selectionParts();
  if (selEmpty(s)) { notify('Select what to take out of this view.'); return; }
  const sub = v.subject, before = JSON.stringify(sub), snap = snapshot();
  if (v.type === 'face') {
    sub.conns = sub.conns.filter((k) => !s.lrus.includes(k.c) && !s.conns.some((x) => x.c === k.c && x.conn === k.conn));
  } else {
    // any part shown can go, whatever brought it in (REV-441)
    const out = [...s.lrus, ...s.parts];
    sub.lrus = sub.lrus.filter((id) => !out.includes(id));
    sub.parts = (sub.parts || []).filter((id) => !out.includes(id));
    sub.hide = [...new Set([...(sub.hide || []), ...out])];
    for (const w of s.wires) {
      if (sub.wires.includes(w)) sub.wires = sub.wires.filter((x) => x !== w);
      if (!sub.omit.includes(w)) sub.omit.push(w);
    }
  }
  if (JSON.stringify(sub) === before) { notify('That is not part of what this view is made of.'); return; }
  const own = new Set(selectedComps().filter((c) => c.viewOwn).map((c) => c.id));
  if (own.size) { state.doc.comps = state.doc.comps.filter((c) => !own.has(c.id)); reindex(); storeLayout(v, state.doc); }
  state.sel.clear(); state.pick = null;
  viewsChanged();
  rebuildActive();
  pushUndo(snap); // one undo step (REV-446)
  emit();
}
// Hide or Show hidden on a box's pins in a view (REV-177): the wires on those pins leave the view
// (onto its omit list) or come back. The view is then built again.
function viewPinWires(c, ids, show) {
  const v = activeView();
  if (!v || !shownMaster) return;
  const on = new Set(ids), sub = v.subject, before = JSON.stringify(sub.omit || []);
  const touches = (w) => [w.a, w.b].some((r) => r.c === c.id && on.has(r.p));
  sub.omit ||= [];
  if (show) { const back = new Set(shownMaster.wires.filter(touches).map((w) => w.id)); sub.omit = sub.omit.filter((id) => !back.has(id)); }
  else for (const w of state.doc.wires) if (touches(w) && !sub.omit.includes(w.id)) sub.omit.push(w.id);
  storeLayout(v, state.doc); // the hidden and shown lists, before the view is built again
  const same = (a, b) => a.size === b.length && b.every((o) => a.has(o.id));
  const now = viewContent(v, shownMaster);
  if (JSON.stringify(sub.omit) === before && same(now.wires, state.doc.wires) && same(now.comps, state.doc.comps.filter((o) => !o.viewOwn))) return;
  viewsChanged();
  rebuildActive();
}
// An interconnect view's unit turned round: its pins on the other side, in this view only.

// ---------- inspector ----------
function viewInspectorSig() { return `${vw.id || ''}:${projectViews().length}`; }
function viewInspectorHtml(items) {
  if (!items.length || state.tool !== 'select' || items.every((it) => it.t === 'cp' || it.t === 'tp')) return '';
  // with an LRU's pins picked, a view can be made only of exactly one connector (a face) (REV-61)
  const pk = typeof boxPicks === 'function' ? boxPicks() : null;
  if (pk) { const pc = typeof pk.comp === 'object' ? pk.comp : getComp(pk.comp); if (!pc || !(pc.conns || []).some((k) => pickIsExactly(pc, pk.pins, 'conn', k.id))) return ''; }
  const v = activeView();
  const b = [`<button data-act="view-new" title="${v ? 'A new view of what\'s selected in this view (V)' : 'A new view of the selection (V)'}">New view</button>`];
  if (projectViews().some((x) => x.id !== vw.id)) b.push('<button data-act="view-add" title="Add the selection to another view">Add to view…</button>');
  if (v) b.push('<button data-act="view-remove" title="Take the selection out of this view (the master keeps it)">Remove from view</button>');
  const sole = soleSel(), box = sole?.t === 'comp' && isBoxComp(getComp(sole.id));
  const tip = infoTip(v
    ? `<b>${esc(VIEW_TYPES[v.type].name)}</b>: ${esc(VIEW_TYPES[v.type].about)}.<br><br>Moves stay in this view; text and pin data go to the master. Moving units and bending wires changes this view only. Text and pin data you change here (labels, functions, pin and connector fields, groups) change the master. Parts, wires, pins and connections are added, deleted and connected on the <b>Master</b> tab.<br><br>The selection is shared with the master and every view.`
    : 'A view is a picture of part of the master, saved in the project as a tab: an <b>interconnect diagram</b> of LRUs, a <b>connector face</b> or a <b>power and ground map</b>. Select LRUs, a connector (click its name to pick its pins) or wires, then <b>New view</b> (<kbd>V</kbd>). It always shows the master as it is now, in its own arrangement.');
  // outside a view its buttons join the actions, with no section of their own (REV-97)
  if (!v) return `<section class="insp-section acts-sec view-acts">${b.join('')}</section>`;
  // headed View, its explanation in the (i) only (REV-194)
  return `<div class="insp-section view-sec"><div class="insp-sub">View${tip}</div>
    <div class="insp-actions view-acts">${b.join('')}</div></div>`;
}
Object.assign(INSPECTOR_ACTIONS, {
  'view-new'() { newView(); },
  'view-add'() { addToView(); },
  'view-remove'() { removeFromView(); },
});

// ---------- tables (LRU-160) ----------
// panels.js panelSubject(): in a view, the view's LRUs, parts and wires, as the master has them.
function viewSubject() {
  const v = activeView();
  if (!v || !shownMaster) return null;
  const comps = new Set(state.doc.comps.map((c) => c.id)), wires = new Set(state.doc.wires.map((w) => w.id));
  return { kind: 'view', name: v.name, comps: shownMaster.comps.filter((c) => comps.has(c.id)), wires: shownMaster.wires.filter((w) => wires.has(w.id)) };
}

// ---------- the tab bar (LRU-67) ----------
const VIEW_ICONS = {
  master: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M5 6h2.5v4H11"/></svg>',
  interconnect: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="3" width="4" height="10" rx="1.2"/><rect x="10.5" y="3" width="4" height="10" rx="1.2"/><path d="M5.5 6h5M5.5 10h5"/></svg>',
  face: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5h12l-1.6 7H3.6z"/><circle cx="5.5" cy="7" r=".6"/><circle cx="8" cy="7" r=".6"/><circle cx="10.5" cy="7" r=".6"/><circle cx="6.8" cy="9.3" r=".6"/><circle cx="9.2" cy="9.3" r=".6"/></svg>',
  power: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 1.5 4.5 8.5h3.5l-1 6 4.5-7.5H8z"/></svg>',
};
const vtEl = () => document.getElementById('view-tabs');
function renderTabs() {
  const bar = vtEl();
  if (!bar) return;
  const on = typeof prj !== 'undefined' && !!prj.current;
  document.getElementById('stage').classList.toggle('has-tabs', on);
  bar.hidden = !on;
  if (!on) { vw.sig = ''; return; }
  const views = projectViews();
  const sig = JSON.stringify([vw.id, views.map((v) => [v.id, v.name, v.type])]);
  if (sig === vw.sig) return;
  vw.sig = sig;
  const tab = (v) => `<div class="vt-tab${vw.id === v.id ? ' on' : ''}" role="tab" aria-selected="${vw.id === v.id}" tabindex="0" draggable="true" data-vt="${esc(v.id)}"
      title="${esc(VIEW_TYPES[v.type].name)}: ${esc(v.name)}. Double-click to rename, drag to reorder.">
      <span class="vt-ico">${VIEW_ICONS[v.type]}</span><span class="vt-name">${esc(v.name)}</span>
      <button class="vt-close" data-vt-close="${esc(v.id)}" title="Close the view (deletes it)" aria-label="Close ${esc(v.name)}">×</button></div>`;
  bar.innerHTML = `<div class="vt-list" role="tablist" aria-label="Master and views">
      <div class="vt-tab master${vw.id ? '' : ' on'}" role="tab" aria-selected="${!vw.id}" tabindex="0" data-vt="" title="The master: every unit and connection in the project. Connections are made here.">
        <span class="vt-ico">${VIEW_ICONS.master}</span><span class="vt-name">Master</span></div>
      ${views.map(tab).join('')}
    </div>
    <button class="vt-new" data-vt-new title="New view of the selection (V)"><span aria-hidden="true">+</span> New view</button>`;
  bar.querySelector('.vt-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
async function renameView(id) {
  const v = projectViews().find((x) => x.id === id);
  if (!v) return;
  const name = await prjPrompt('Rename the view:', v.name, 'Rename');
  if (name && name !== v.name) { v.name = name; viewsChanged(); emit(); }
  state.canvas.focus();
}
// Closing a view's tab deletes the view, once confirmed (the master is never changed by it).
async function closeViewTab(id) {
  const v = projectViews().find((x) => x.id === id);
  if (!v) return;
  const a = await prjAsk(`Close the view "${v.name}"? Closing a view deletes it and its arrangement. The master and the other views are not changed.`, [
    { key: 'delete', label: 'Delete view', cls: 'danger' }, { key: 'cancel', label: 'Cancel' },
  ]);
  if (a !== 'delete') { state.canvas.focus(); return; }
  if (vw.id === id) showTab(null);
  const list = projectViews(), i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1);
  vw.cams.delete(id);
  viewsChanged();
  emit();
  state.canvas.focus();
}
function bindTabs() {
  const bar = document.createElement('div');
  bar.id = 'view-tabs';
  bar.hidden = true;
  document.getElementById('stage').prepend(bar);
  bar.addEventListener('click', (e) => {
    const close = e.target.closest('[data-vt-close]');
    if (close) { e.stopPropagation(); closeViewTab(close.dataset.vtClose); return; }
    if (e.target.closest('[data-vt-new]')) { newView(); return; }
    const t = e.target.closest('[data-vt]');
    if (t) showTab(t.dataset.vt || null);
  });
  bar.addEventListener('dblclick', (e) => {
    const t = e.target.closest('[data-vt]');
    if (t?.dataset.vt && !e.target.closest('[data-vt-close]')) renameView(t.dataset.vt);
  });
  bar.addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-vt]');
    if (!t) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showTab(t.dataset.vt || null); }
    else if (e.key === 'F2' && t.dataset.vt) { e.preventDefault(); renameView(t.dataset.vt); }
    e.stopPropagation();
  });
  // drag a view's tab to reorder (the master stays first)
  let dragId = null;
  bar.addEventListener('dragstart', (e) => {
    const t = e.target.closest?.('[data-vt]');
    if (!t?.dataset.vt) { e.preventDefault(); return; }
    dragId = t.dataset.vt;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', t.querySelector('.vt-name')?.textContent || '');
    t.classList.add('dragging');
  });
  const target = (e) => e.target.closest?.('[data-vt]');
  bar.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    bar.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    const t = target(e);
    if (!t || t.dataset.vt === dragId) return;
    const r = t.getBoundingClientRect(), after = !t.dataset.vt || e.clientX > r.left + r.width / 2;
    t.classList.add(after ? 'drop-after' : 'drop-before');
  });
  bar.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const t = target(e), list = projectViews(), from = list.findIndex((x) => x.id === dragId);
    if (t && from >= 0 && t.dataset.vt !== dragId) {
      const [v] = list.splice(from, 1);
      let to = t.dataset.vt ? list.findIndex((x) => x.id === t.dataset.vt) : -1;
      const r = t.getBoundingClientRect();
      if (!t.dataset.vt || e.clientX > r.left + r.width / 2) to++;
      list.splice(Math.max(0, to), 0, v);
      viewsChanged();
      vw.sig = '';
      renderTabs();
    }
  });
  bar.addEventListener('dragend', () => {
    dragId = null;
    bar.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after'));
  });
}

// ---------- keys and clicks ----------
function viewHint(msg) { flash(); notify(msg, 6000); }
function bindViewInput() {
  window.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    if (document.querySelector('.prj-ask') || !document.getElementById('help')?.hidden) return;
    // a picked connector face moves one grid step with the arrows (REV-180)
    if (vw.faceSel && e.key.startsWith('Arrow') && !e.ctrlKey && !e.metaKey && !e.altKey && activeView()?.type === 'face') {
      const c = getComp(vw.faceSel.c), f = c && faceSpecs(c).find((x) => x.g.id === vw.faceSel.g);
      if (f) {
        e.preventDefault(); e.stopImmediatePropagation();
        const [dx, dy] = arrowDelta(e.key), snap = snapshot();
        setFaceAt(c, f.g.id, f.front.x + dx, f.front.y + dy);
        pushUndo(snap); touch();
        return;
      }
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const k = e.key.toLowerCase();
    // (letters for parts and wires are refused where they start: setTool, enterPlace)
    if (k === VIEW_KEY && state.tool === 'select' && !editorOpen()) { e.preventDefault(); e.stopImmediatePropagation(); newView(); return; }
    if (!vw.id) return;
    // a view adds nothing: parts, wires and pins are added on the master
    if (e.key === '+') { e.preventDefault(); e.stopImmediatePropagation(); viewHint("An LRU's pins are added on the Master tab."); }
  }, true);
  // a double-click on a face's title puts it back where it was worked out to go (REV-197)
  window.addEventListener('dblclick', (e) => {
    if (!vw.id || e.target !== state.canvas || state.tool !== 'select') return;
    const h = faceHitTest(eventPos(e).w);
    if (h?.t !== 'faceblock') return;
    e.preventDefault(); e.stopImmediatePropagation();
    vw.faceSel = { c: h.face.c.id, g: h.face.g.id };
    faceAction('face-reset');
    emit(); invalidate();
  }, true);
  // a connector face's contact picks that pin; an LRU's + adds nothing in a view
  window.addEventListener('pointerdown', (e) => {
    if (!vw.id || e.target !== state.canvas || e.button !== 0 || state.spaceDown || state.tool !== 'select') return;
    const { w } = eventPos(e);
    const h = activeView()?.type === 'face' ? faceHit(w) : null;
    if (h) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (editorOpen()) closeEditor();
      state.canvas.focus();
      if (!h.pin) { viewHint(`Contact ${h.name} has no pin on this LRU.`); return; }
      const mode = modOf(e);
      vw.faceSel = null;
      if (!editingBox(h.c)) { selectOnly({ t: 'comp', id: h.c.id }); pickPin(h.c, h.pin.id); } else pickPin(h.c, h.pin.id, mode);
      return;
    }
    // a face's title: pick the face, and drag it (REV-180, REV-185)
    const th = faceHitTest(w);
    if (th?.t === 'faceblock') {
      const fb = th.face;
      e.preventDefault(); e.stopImmediatePropagation();
      if (editorOpen()) closeEditor();
      state.canvas.focus();
      selectOnly(null);
      vw.faceSel = { c: fb.c.id, g: fb.g.id };
      faceDrag(e, fb, w);
      emit(); invalidate();
      return;
    }
    if (vw.faceSel) { vw.faceSel = null; emit(); invalidate(); }
    if (hitTest(w)?.t === 'boxadd') {
      e.preventDefault(); e.stopImmediatePropagation();
      viewHint("An LRU's pins are added on the Master tab.");
    }
  }, true);
}

// Dragging a face block: it follows the pointer on the grid; one undo step for the move.
function faceDrag(e0, f, w0) {
  const c = f.c, gid = f.g.id, x0 = f.front.x, y0 = f.front.y, snap = snapshot();
  let moved = false;
  state.canvas.setPointerCapture?.(e0.pointerId);
  const move = (e) => {
    const { w } = eventPos(e);
    const x = Math.round(x0 + w.x - w0.x), y = Math.round(y0 + w.y - w0.y), at = c.faceAt?.[gid];
    if (!moved && x === x0 && y === y0) return;
    if (at && at.x === x && at.y === y) return;
    moved = true;
    setFaceAt(c, gid, x, y);
    invalidate();
  };
  const up = () => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    if (moved) { pushUndoIfChanged(snap); touch(); }
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
}

// ---------- help ----------
function viewsAddHelp() {
  const grid = document.querySelector('#help-body .help-grid.controls');
  if (!grid || grid.querySelector('[data-vw-help]')) return;
  const k = (s) => `<kbd>${s}</kbd>`;
  grid.insertAdjacentHTML('beforeend',
    `<div class="help-row" data-vw-help><span class="seq">${k('V')}</span><span>New view of the selection: LRUs (interconnect diagram), a connector's picked pins (connector face), wires, or nothing (power and ground map). In a view: a new view from this one. Needs a project</span></div>`
    + `<div class="help-row" data-vw-help><span class="seq">view tabs</span><span>Master first, then each view: click to show, double-click (or ${k('F2')}) to rename, drag to reorder, × closes (deletes the view)</span></div>`
    + `<div class="help-row" data-vw-help><span class="seq">in a view</span><span>Moves, wire routes, hidden and shown pins, layer order, and texts and notes added here stay in the view; labels and pin data go to the master; parts, wires, pins and connections change only on the Master tab</span></div>`
    + `<div class="help-row" data-vw-help><span class="seq">connector face</span><span>Click a contact to pick its pin (${k('Ctrl')}-click toggles, ${k('Shift')}-click picks the run)</span></div>`);
}

// ---------- start ----------
function initViews() {
  bindTabs();
  bindViewInput();
  subscribe(() => {
    if (vw.pending && !state.drag) settleView(); // an edit made while dragging, now it's dropped
    renderTabs();
  });
  viewsAddHelp();
  document.getElementById('btn-help')?.addEventListener('click', viewsAddHelp);
  renderTabs();
}
initViews();
