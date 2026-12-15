// Pin movement by rules (plans/design/lru.md 8.10, REV-101).
//
// Each side of a box is a tree. It is stored as the pins' order (pin.row) and what each pin
// belongs to (pin.conn, pin.group, pin.sub); parseSide reads the tree from them and flattenSide
// writes it back.
//   side       { kind: 'side', side, items: [container] }
//   container  { kind: 'conn', conn, bands } or { kind: 'run', bands }: a connector's block, or a
//              run of pins in no connector (above, below or between connectors)
//   band       { kind: 'groups', items: [group block] } or { kind: 'pins', items: [pin] }
//   group      { kind: 'group', group, bands }: bands { kind: 'subs', items: [sub] } and pins
//   sub        { kind: 'sub', sub, items: [pin] }
// A band's place among its owner's bands and the order inside it are free (LRU-193). Pins have no
// `kind`: anything with one is a node.
//
// Moves come in two kinds (LRU-196, LRU-197): a reorder keeps what everything belongs to; a
// re-home (Ctrl) changes it. Either way a move is: take the moving parts out (leaving ghosts, so
// the box holds still while dragging, LRU-202), then put them in at a slot: a place in the side's
// pin order with what they will belong to there.

const isNode = (x) => !!x.kind;
const nodeKids = (n) => (n.items ? n.items : n.bands.flatMap((b) => b.items));
function nodePins(n) { return isNode(n) ? nodeKids(n).flatMap(nodePins) : [n]; }
const subOf = (g, p) => (g && p.sub && (g.subs || []).some((s) => s.id === p.sub) ? p.sub : null);

// Split a container's or group's pins into its two bands, each where its first pin is: the pins
// with a key, gathered into a node per key where its first pin is, and the pins without one.
function splitBands(list, key, kind, make) {
  const bands = [], lists = new Map();
  let nb = null, pb = null;
  for (const p of list) {
    const k = key(p);
    if (k) {
      if (!nb) { nb = { kind, items: [] }; bands.push(nb); }
      if (!lists.has(k)) { lists.set(k, []); nb.items.push(k); }
      lists.get(k).push(p);
    } else {
      if (!pb) { pb = { kind: 'pins', items: [] }; bands.push(pb); }
      pb.items.push(p);
    }
  }
  if (nb) nb.items = nb.items.map((k) => make(k, lists.get(k)));
  return bands;
}
// The tree of one side, from its pins in order. Anything out of place (a connector's pins in two
// places on one side, a group's in two places in one container) joins where its first pin is.
function parseSide(c, side, pins = sidePins(c, side)) {
  const conns = new Set((c.conns || []).map((g) => g.id)), groups = new Map((c.groups || []).map((g) => [g.id, g]));
  const items = [], byConn = new Map();
  for (const p of pins) {
    const k = p.conn && conns.has(p.conn) ? p.conn : null;
    let box = k ? byConn.get(k) : items[items.length - 1];
    if (k && !box) { box = { kind: 'conn', conn: k, list: [] }; byConn.set(k, box); items.push(box); }
    if (!k && box?.kind !== 'run') { box = { kind: 'run', conn: null, list: [] }; items.push(box); }
    box.list.push(p);
  }
  const groupBands = (id, list) => ({ kind: 'group', group: id, bands: splitBands(list, (p) => subOf(groups.get(id), p), 'subs', (sid, l) => ({ kind: 'sub', sub: sid, items: l })) });
  for (const box of items) {
    box.bands = splitBands(box.list, (p) => (p.group && groups.has(p.group) ? p.group : null), 'groups', groupBands);
    delete box.list;
  }
  return { kind: 'side', side, items };
}
// Write a side's tree back to its pins: order, side, and what each belongs to. Returns the pins.
function flattenSide(t, side) {
  const out = [];
  const walk = (n, m) => {
    if (!isNode(n)) {
      n.side = side;
      for (const k of ['conn', 'group', 'sub']) { if (m[k]) n[k] = m[k]; else delete n[k]; }
      out.push(n);
      return;
    }
    const m2 = n.kind === 'conn' ? { conn: n.conn } : n.kind === 'run' ? {} : n.kind === 'group' ? { ...m, group: n.group } : n.kind === 'sub' ? { ...m, sub: n.sub } : m;
    for (const x of nodeKids(n)) walk(x, m2);
  };
  walk(t, {});
  out.forEach((p, i) => { p.row = i; });
  return out;
}

// ---------- what a pick moves ----------
// The pick read as its largest whole parts (LRU-206): a connector block, group block or sub-group
// every drawn pin of which is picked moves as that part, hidden pins and all. Each unit:
// { node, parent (the band or sub holding it), side, ctx: { container, group, sub } }.
function moveUnits(c, ids, drawn) {
  const has = new Set(ids), units = [], trees = {};
  const whole = (n) => {
    const ps = nodePins(n), vis = ps.filter((p) => drawn.has(p.id));
    return ps.length > 0 && (vis.length ? vis : ps).every((p) => has.has(p.id));
  };
  const visit = (x, parent, side, ctx) => {
    if (!isNode(x)) { if (has.has(x.id)) units.push({ node: x, parent, side, ctx }); return; }
    if (x.kind !== 'run' && x.kind !== 'side' && whole(x)) { units.push({ node: x, parent, side, ctx }); return; }
    const ctx2 = x.kind === 'conn' || x.kind === 'run' ? { container: x } : x.kind === 'group' ? { ...ctx, group: x } : x.kind === 'sub' ? { ...ctx, sub: x } : ctx;
    if (x.items) for (const y of x.items) visit(y, x, side, ctx2);
    else for (const b of x.bands) for (const y of b.items) visit(y, b, side, ctx2);
  };
  for (const side of ['L', 'R']) { trees[side] = parseSide(c, side); visit(trees[side], null, side, {}); }
  return { units, trees };
}
const unitKind = (u) => (isNode(u.node) ? u.node.kind : 'pin');
// What a unit of this kind belongs to, which a reorder keeps: a pin its connector, group and
// sub-group; a sub-group its connector and group; a group block its connector.
function unitMember(kind, p) {
  if (kind === 'conn') return {};
  const m = { conn: p.conn || null };
  if (kind === 'group') return m;
  m.group = p.group || null;
  if (kind === 'sub') return m;
  m.sub = p.sub || null;
  return m;
}
const sameMember = (a, b) => ['conn', 'group', 'sub'].every((k) => (a[k] || null) === (b[k] || null));
// Give moved pins what they belong to at a slot (only what their kind takes from where it goes).
function setMember(p, kind, m) {
  if (kind === 'conn') return p;
  for (const k of kind === 'group' ? ['conn'] : kind === 'sub' ? ['conn', 'group'] : ['conn', 'group', 'sub']) { if (m[k]) p[k] = m[k]; else delete p[k]; }
  return p;
}
const ghostOf = (p) => ({ id: `~g:${p.id}`, ghost: p.id, side: p.side, row: p.row, ...(p.conn ? { conn: p.conn } : {}), ...(p.group ? { group: p.group } : {}), ...(p.sub ? { sub: p.sub } : {}), label: '', func: '' });

// A move of box c's pins `ids`, grabbed by pin `grab`: what moves, and each side's pins with a ghost
// where each drawn moving pin was (a hidden one leaves nothing). Returns null when nothing moves.
function pinMove(c, ids, grab) {
  const lay = boxLayout(c), { units } = moveUnits(c, ids, lay.rows);
  if (!units.length) return null;
  const kinds = [...new Set(units.map(unitKind))];
  const kind = kinds.length === 1 ? kinds[0] : null;
  const moving = new Set(units.flatMap((u) => nodePins(u.node)).map((p) => p.id));
  const base = JSON.parse(JSON.stringify({ pins: c.pins, conns: c.conns || [], groups: c.groups || [] }));
  const byId = new Map(base.pins.map((p) => [p.id, p]));
  const pinsOf = (side) => base.pins.filter((p) => p.side === side).sort((a, b) => a.row - b.row);
  const seq = {}, skel = {}, at = {};
  for (const side of ['L', 'R']) {
    // a plug and jack pair's moved row leaves no gap behind it (REV-238)
    // the moving pins leave no ghost slot where they were (REV-263; a pair's never did, REV-238)
    seq[side] = pinsOf(side).filter((p) => !moving.has(p.id));
    skel[side] = parseSide({ ...base, pins: seq[side] }, side, seq[side]);
    at[side] = new Map(seq[side].map((p, i) => [p, i]));
  }
  // the moving pins in drawn order (left side first), copied from the box as it was
  const unitPins = ['L', 'R'].flatMap((s) => pinsOf(s).filter((p) => moving.has(p.id)));
  const first = unitPins.find((p) => lay.rows.has(p.id)) || unitPins[0];
  const g = byId.get(grab) && moving.has(grab) ? grab : first.id;
  // a reorder needs the parts to share one parent (LRU-208)
  const shared = units.every((u) => u.parent === units[0].parent);
  const m0 = kind ? unitMember(kind, byId.get(nodePins(units[0].node)[0].id)) : null;
  const sides = new Set(units.map((u) => u.side));
  // roughly where each place in a side's order is drawn (the row of the next drawn pin), so a drag
  // only tries the places near the pointer; and how far below the block's top the grabbed pin is
  const near = {};
  for (const side of ['L', 'R']) {
    const rs = seq[side].map((p) => lay.rows.get(p.ghost || p.id));
    let next = rs.reduce((m, r) => (r == null ? m : Math.max(m, r + 2)), 0);
    near[side] = [];
    for (let i = rs.length; i >= 0; i--) { if (i < rs.length && rs[i] != null) next = rs[i]; near[side][i] = next; }
  }
  const grabAt = Math.max(0, unitPins.filter((p) => lay.rows.has(p.id)).findIndex((p) => p.id === g));
  // a plug and jack pair's row order before the move: every step starts from it, so the half being
  // dragged leads and the other follows (mateSync, REV-238)
  const mateOrder = c.mate ? [...c.mate.order] : null;
  return { comp: c, base, byId, kind, near, grabAt, units, unitPins, seq, skel, at, grab: g, first: first.id, shared, m0, sides, mateOrder,
    connId: kind === 'conn' ? units[0].node.conn : null, groupId: kind === 'group' ? units[0].node.group : null,
    order: orderKey(base.pins), index: new Map(base.pins.map((p, i) => [p.id, i])), rows: lay.rows, depth0: unitDepth(units[0]),
    // the box's blank rows as the move found them, which every place it tries starts from (REV-265)
    gapBase: c.mate ? null : { cont: gapContainers(c), gaps: structuredClone(c.gaps || {}) } };
}
// The pins' order and what each belongs to, by id: two boxes with the same key draw the same.
const orderKey = (pins) => ['L', 'R'].map((s) => pins.filter((p) => p.side === s).sort((a, b) => a.row - b.row).map((p) => `${p.id}:${p.conn || ''}/${p.group || ''}/${p.sub || ''}`).join(',')).join('|');
// How deep a part sits: 3 in a sub-group, 2 in a group, 1 in a container, 0 at the side's level.
function unitDepth(u) { return u.ctx.sub ? 3 : u.ctx.group ? 2 : u.ctx.container ? 1 : 0; }

// ---------- where it can go ----------
// Every slot for the move: { side, at (index in that side's pins with ghosts), m (what the moved
// parts belong to there), depth }. `rehome`: the re-home places (LRU-198 to 201); otherwise the
// reorder places, which keep what the parts belong to (LRU-196).
function moveSlots(mv, rehome) {
  const out = [], kind = mv.kind;
  if (!kind) return out;
  if (!rehome && (!mv.shared || mv.sides.size > 1)) return out;
  if (kind === 'conn' && mv.units.length > 1) return out;
  for (const side of ['L', 'R']) {
    const t = mv.skel[side], idx = mv.at[side], n = mv.seq[side].length;
    const range = (node) => { const ps = nodePins(node); return [idx.get(ps[0]), idx.get(ps[ps.length - 1]) + 1]; };
    const ghostOnly = (node) => nodePins(node).every((p) => p.ghost);
    const add = (pos, m, depth) => out.push({ side, at: pos, m, depth });
    // each place in a band (or a sub-group's pins); and the owner's two ends when it has no such
    // band, or only the moving parts' ghosts in it (then the band itself can move, LRU-196)
    const inBand = (owner, bk, m, depth) => {
      const b = owner.bands.find((x) => x.kind === bk);
      if (b) b.items.forEach((x, i) => { add(range(x)[0], m, depth); if (i === b.items.length - 1) add(range(x)[1], m, depth); });
      if (!b || ghostOnly(b)) { const [s, e] = range(owner); add(s, m, depth); add(e, m, depth); }
    };
    const inItems = (node, m, depth) => { node.items.forEach((x, i) => { add(range(x)[0], m, depth); if (i === node.items.length - 1) add(range(x)[1], m, depth); }); };
    // the gaps between the side's containers: a new run there, or a connector block. A new run
    // never sits against a run (that would be that run).
    const gaps = (m, depth, notByRuns) => {
      const it = t.items;
      for (let i = 0; i <= it.length; i++) {
        const prev = it[i - 1], next = it[i];
        if (notByRuns && ((prev?.kind === 'run' && !ghostOnly(prev)) || (next?.kind === 'run' && !ghostOnly(next)))) continue;
        add(next ? range(next)[0] : prev ? range(prev)[1] : n, m, depth);
      }
    };
    const groupIn = (k, gid) => k.bands.find((b) => b.kind === 'groups')?.items.find((x) => x.group === gid);
    const live = (node) => node && !ghostOnly(node);
    if (kind === 'conn') {
      // a connector block: between the side's blocks and runs, or joining its other block
      const other = t.items.find((k) => k.kind === 'conn' && k.conn === mv.connId && live(k));
      if (other) add(range(other)[1], {}, 0); else gaps({}, 0, false);
      continue;
    }
    if (!rehome) {
      const M = mv.m0;
      const conts = t.items.filter((k) => (M.conn ? k.kind === 'conn' && k.conn === M.conn : k.kind === 'run'));
      for (const k of conts) {
        const m = { ...M };
        if (kind === 'group') {
          const same = groupIn(k, mv.groupId);
          if (live(same)) add(range(same)[1], m, 1); else inBand(k, 'groups', m, 1);
          continue;
        }
        if (!M.group) { inBand(k, 'pins', m, 1); continue; }
        const gb = groupIn(k, M.group);
        // its group's block on this side is made, except for a sub-group's pins (it never splits)
        if (!gb) { if (!(kind === 'pin' && M.sub)) inBand(k, 'groups', m, 1); continue; }
        if (kind === 'sub') inBand(gb, 'subs', m, 2);
        else if (M.sub) { const s = gb.bands.find((b) => b.kind === 'subs')?.items.find((x) => x.sub === M.sub); if (s) inItems(s, m, 3); }
        else inBand(gb, 'pins', m, 2);
      }
      // a sub-group's pins never leave it, so they make no block anywhere (LRU-190)
      if (!(kind === 'pin' && M.sub) && (!M.conn || !conts.length)) gaps({ ...M }, 0, !M.conn);
      continue;
    }
    // re-home places (LRU-198 to 200)
    for (const k of t.items) {
      const kc = k.conn || null;
      const gband = k.bands.find((b) => b.kind === 'groups');
      if (kind === 'group') {
        const same = groupIn(k, mv.groupId);
        if (live(same)) add(range(same)[1], { conn: kc }, 1); else inBand(k, 'groups', { conn: kc }, 1);
        continue;
      }
      for (const gb of gband ? gband.items : []) {
        if (kind === 'sub') { inBand(gb, 'subs', { conn: kc, group: gb.group }, 2); continue; }
        for (const s of gb.bands.find((b) => b.kind === 'subs')?.items || []) inItems(s, { conn: kc, group: gb.group, sub: s.sub }, 3);
        inBand(gb, 'pins', { conn: kc, group: gb.group }, 2);
      }
      if (kind === 'pin') inBand(k, 'pins', { conn: kc }, 1);
    }
    if (kind === 'pin' || kind === 'group') gaps({}, 0, true);
  }
  return out;
}

// The box's pins with the move put in at a slot: with the ghosts (`ghosts`, for showing while
// dragging) or without (the result). Every pin is a copy. Also the groups, with each moved
// sub-group's entry in the group it went to.
function placeMove(mv, slot, ghosts) {
  const seqs = {};
  for (const side of ['L', 'R']) seqs[side] = mv.seq[side].filter((p) => ghosts || !p.ghost).map((p) => ({ ...p }));
  let at = slot.at;
  if (!ghosts) at -= mv.seq[slot.side].slice(0, slot.at).filter((p) => p.ghost).length;
  seqs[slot.side].splice(at, 0, ...mv.unitPins.map((p) => setMember({ ...p }, mv.kind, slot.m)));
  const pins = [];
  for (const side of ['L', 'R']) seqs[side].forEach((p, i) => { p.side = side; p.row = i; pins.push(p); });
  // in the box's own order (the ghosts last), so only rows and memberships change
  const ix = mv.index;
  pins.sort((a, b) => (ix.get(a.id) ?? 1e9) - (ix.get(b.id) ?? 1e9));
  return { pins, groups: subsFollow(mv.base.groups, pins), conns: mv.base.conns };
}
// Each sub-group's entry sits in the group its pins are in (a sub-group re-homed to another group
// takes its name with it, LRU-199).
function subsFollow(groups, pins) {
  const gs = groups.map((g) => ({ ...g, subs: g.subs ? [...g.subs] : undefined }));
  const where = new Map();
  for (const p of pins) if (p.sub && p.group) where.set(p.sub, p.group);
  for (const [sid, gid] of where) {
    const from = gs.find((g) => (g.subs || []).some((s) => s.id === sid)), to = gs.find((g) => g.id === gid);
    if (!from || !to || from === to) continue;
    const s = from.subs.find((x) => x.id === sid);
    from.subs = from.subs.filter((x) => x !== s);
    to.subs = [...(to.subs || []), s];
  }
  for (const g of gs) if (!g.subs) delete g.subs;
  return gs;
}
// Is the slot where the parts already are (putting them there changes nothing)?
function homeSlot(mv, s) {
  if (mv.sides.size !== 1 || s.side !== mv.units[0].side || !mv.kind) return false;
  if (!mv.units.every((u) => sameMember(unitMember(mv.kind, nodePins(u.node)[0]), s.m))) return false;
  const gi = mv.seq[s.side].map((p, i) => (p.ghost ? i : -1)).filter((i) => i >= 0);
  if (!gi.length || gi[gi.length - 1] - gi[0] + 1 !== gi.length) return false;
  return s.at >= gi[0] && s.at <= gi[gi.length - 1] + 1;
}
// The row a pin is drawn at with the box's pins as given.
// (with the gaps as they'd come out from the box as the move found it: REV-265)
const rowIn = (mv, placed, id) => boxLayout({ ...mv.comp, ...placed, ...(mv.gapBase ? { gaps: gapsFrom(mv.comp, placed, mv.gapBase) } : {}) }).rows.get(id);

// While dragging: the slot nearest the pointer on `side` (display row `y` for the grabbed pin),
// trying the slots as they show with the ghosts. Two at the same height: the one nearest the depth
// the pointer's distance from the box asks for (LRU-205). Returns { slot, placed } or null (home).
function nearestSlot(mv, rehome, side, y, depth, all = false) {
  let best = null, tried = 0;
  for (const s of moveSlots(mv, rehome)) {
    if (s.side !== side) continue;
    if (!all && Math.abs(mv.near[side][s.at] + mv.grabAt - y) > 5) continue; // too far to be nearest
    tried++;
    const home = homeSlot(mv, s);
    const placed = home ? null : placeMove(mv, s, true);
    const r = home ? mv.rows.get(mv.grab) : rowIn(mv, placed, mv.grab);
    if (r == null) continue;
    const d = Math.abs(r - y), dd = Math.abs(s.depth - depth);
    if (!best || d < best.d - 0.01 || (Math.abs(d - best.d) <= 0.01 && dd < best.dd)) best = { d, dd, slot: s, placed, home };
  }
  if (!tried && !all) return nearestSlot(mv, rehome, side, y, depth, true); // the pointer is past them all
  return best && !best.home ? best : null;
}
// Put the result of a move into the box. Returns true if anything changed.
function commitMove(mv, slot) {
  const c = mv.comp, r = placeMove(mv, slot, false);
  c.pins = r.pins; c.groups = r.groups; c.conns = r.conns;
  packBox(c);
  moveGaps(mv);
  return orderKey(c.pins) !== mv.order;
}
// Put the box back as it was before the move (its ghosts gone).
function restoreMove(mv) {
  const c = mv.comp, b = JSON.parse(JSON.stringify(mv.base));
  c.pins = b.pins; c.groups = b.groups; c.conns = b.conns;
  moveGaps(mv);
}
// The box's gaps for where the move has put its pins, from the box as the move found it (REV-265)
function moveGaps(mv) {
  if (!mv.gapBase) return;
  const c = mv.comp, g = gapsFrom(c, {}, mv.gapBase);
  if (Object.keys(g).length) c.gaps = g; else delete c.gaps;
  gapsSettle(c);
}

// ---------- the keys ----------
// The result of each slot (no ghosts), its moved pin's row and how deep it lands, in drawn order.
function slotResults(mv, rehome, side) {
  const res = [], seen = new Set([mv.order]);
  for (const s of moveSlots(mv, rehome)) {
    if (side && s.side !== side) continue;
    const placed = placeMove(mv, s, false);
    const tmp = { ...mv.comp, ...placed };
    packBox(tmp);
    const o = orderKey(tmp.pins);
    if (seen.has(o)) continue;
    seen.add(o);
    const r = boxLayout(tmp).rows.get(mv.first);
    if (r != null) res.push({ s, r });
  }
  return res;
}
// ↑ ↓ (dir -1, +1): one place up or down. A reorder steps within the band (LRU-209); a re-home
// (Ctrl) steps through every place the parts could go, into and out of sub-groups, groups and
// connectors, one at a time (LRU-210). Returns true if anything moved.
function stepMove(c, ids, dir, rehome) {
  const mv = pinMove(c, ids);
  if (!mv) return false;
  const cur = mv.rows.get(mv.first);
  if (cur == null) return false;
  // in drawn order, and at the same height the deeper place first going down (out of a sub-group,
  // then out of its group): so a step down from a sub-group's last pin leaves it, and back up
  // goes back in
  const key = (r, depth) => r * 10 + (5 - depth);
  const home = key(cur, mv.depth0);
  let best = null;
  for (const x of slotResults(mv, rehome, mv.units[0].side)) {
    const k = key(x.r, x.s.depth);
    if ((k - home) * dir <= 0) continue;
    if (!best || Math.abs(k - home) < Math.abs(best.k - home)) best = { k, s: x.s };
  }
  return best ? commitMove(mv, best.s) : false;
}
// ← →: to that side, as near level as it fits, keeping what the parts belong to (LRU-211).
function sideMove(c, ids, side) {
  const mv = pinMove(c, ids);
  if (!mv || (mv.sides.size === 1 && mv.units[0].side === side)) return false;
  const cur = mv.rows.get(mv.first) ?? 0;
  let best = null;
  for (const x of slotResults(mv, false, side)) if (!best || Math.abs(x.r - cur) < best.d) best = { d: Math.abs(x.r - cur), s: x.s };
  return best ? commitMove(mv, best.s) : false;
}

// ---------- free movement (REV-217) ----------
// The block a pick is, when it's exactly one connector block on a side or one group block:
// { kind: 'conn' | 'group', id, side }, else null.
function pickBlock(c, ids) {
  const bs = pickBlocks(c, ids);
  return bs && bs.length === 1 ? bs[0] : null;
}
// The blocks a pick is, when every part of it is a whole connector block or group block (REV-252):
// [{ kind, id, side }], else null. Several move together, as one does.
function pickBlocks(c, ids) {
  const { units } = moveUnits(c, ids, boxLayout(c).rows);
  if (!units.length) return null;
  const out = [];
  for (const u of units) {
    const k = unitKind(u);
    if (k === 'conn') out.push({ kind: 'conn', id: u.node.conn, side: u.side });
    else if (k === 'group') out.push({ kind: 'group', id: u.node.group, side: u.side });
    else return null;
  }
  return out;
}
// Move several blocks `n` rows together (REV-252): the lowest first going down (so each pushes
// what's below it), the highest first going up. All or nothing: false (and nothing changed) if any
// can't go.
function freeMoveMany(c, blocks, n) {
  if (!n) return false;
  const base = structuredClone(c.gaps || {}), tops = boxLayout(c).tops;
  const top = (b) => tops.get(blockKey(b.kind, b.id, b.side)) ?? 0;
  // a connector's own groups go with it: don't move them twice
  const conns = new Set(blocks.filter((b) => b.kind === 'conn').map((b) => `${b.id}:${b.side}`));
  const list = blocks.filter((b) => b.kind !== 'group' || !c.pins.some((p) => p.group === b.id && p.side === b.side && conns.has(`${p.conn}:${b.side}`)))
    .sort((a, b) => (n > 0 ? top(b) - top(a) : top(a) - top(b)));
  for (const b of list) {
    if (!freeMove(c, b, n)) { c.gaps = base; if (!Object.keys(c.gaps).length) delete c.gaps; return false; }
  }
  return true;
}
// A partial pick spread over more than one group (or sub-group, or connector) steps each one's
// picked pins within it, as a partial pick in one does (REV-252). All or nothing.
function stepMoveEach(c, ids, dir, rehome) {
  const key = (p) => `${p.side}|${p.conn || ''}|${p.group || ''}|${p.sub || ''}`;
  const byKey = new Map();
  for (const p of c.pins) if (ids.includes(p.id)) { const k = key(p); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(p.id); }
  if (byKey.size < 2) return false;
  const base = JSON.parse(JSON.stringify({ pins: c.pins, conns: c.conns || [], groups: c.groups || [] }));
  for (const part of byKey.values()) {
    if (!stepMove(c, part, dir, rehome)) { c.pins = base.pins; c.conns = base.conns; c.groups = base.groups; return false; }
  }
  return true;
}
// ---------- blank rows between a group's pins (REV-264) ----------
// Inside a group, its pins (and its sub-groups, whole) move freely up and down, as groups do: a pick
// goes `dir` rows, leaving blank rows behind; going down it pushes the pins below it in the group,
// going up the ones above, as far as the group's first row (refused there). Nothing reorders. A
// sub-group's own pins stay together. The blocks below on that side stay put unless pushed.
// What a pick moves as: [{ key, side, cont, pins }] per pin or whole sub-group; null when a picked
// pin is in no group, or the pick holds only part of a sub-group (those move the old way, reordering).
function pinUnits(c, ids) {
  if (c.mate || !ids.length) return null;
  const out = new Map();
  // part of one sub-group on its own reorders as before; part of one picked with anything else moves
  // as the whole sub-group (REV-319)
  const picked = c.pins.filter((q) => ids.includes(q.id));
  const oneSub = picked.length && picked.every((q) => q.sub && q.sub === picked[0].sub && q.side === picked[0].side);
  for (const p of picked) {
    // a pin in no group moves among its connector's (or the box's) other pins in none (REV-267)
    const g = p.group && boxGroup(c, p.group) ? p.group : '';
    if (g && p.sub && oneSub) {
      const all = c.pins.filter((q) => q.sub === p.sub && q.side === p.side);
      if (!all.every((q) => ids.includes(q.id))) return null;
    }
    const key = g && p.sub ? blockKey('sub', p.sub, p.side) : blockKey('pin', p.id, p.side);
    const cn = p.conn && boxConn(c, p.conn) ? p.conn : '';
    if (!out.has(key)) out.set(key, { key, side: p.side, cont: `${p.side}|${cn}|${g}`, pins: [] });
    out.get(key).pins.push(p.id);
  }
  return [...out.values()];
}
function pinFreeMove(c, ids, dir) {
  const units = pinUnits(c, ids);
  if (!units) return units;
  if (!dir) return false;
  const base = structuredClone(c.gaps || {});
  const fail = () => { c.gaps = base; if (!Object.keys(c.gaps).length) delete c.gaps; return false; };
  // each run of a container's units with nothing else between them (pins in no group can sit
  // either side of a group: REV-267), as it stands now
  const runsOf = (cont) => {
    const [side, conn, group] = cont.split('|'), lay = boxLayout(c), out = [];
    let run = null;
    for (const p of sidePins(c, side)) {
      if (!lay.rows.has(p.id)) continue; // a hidden pin takes no row
      const cn = p.conn && boxConn(c, p.conn) ? p.conn : '', g = p.group && boxGroup(c, p.group) ? p.group : '';
      if (cn !== conn || g !== group) { run = null; continue; }
      const key = g && p.sub ? blockKey('sub', p.sub, side) : blockKey('pin', p.id, side);
      if (!run) out.push(run = []);
      const last = run[run.length - 1];
      if (last && last.key === key) { last.sz++; continue; }
      run.push({ key, pos: lay.rows.get(p.id), sz: 1, gap: Math.max(0, Math.round(c.gaps?.[key] || 0)) });
    }
    return out;
  };
  const jobs = [];
  for (const cont of new Set(units.map((u) => u.cont))) {
    const keys = new Set(units.filter((u) => u.cont === cont).map((u) => u.key));
    runsOf(cont).forEach((run, i) => { if (run.some((u) => keys.has(u.key))) jobs.push({ cont, i, keys }); });
  }
  for (const { cont, i, keys } of jobs) {
    const side = cont.split('|')[0], group = cont.split('|')[2], lay = boxLayout(c), before = lay.tops;
    const seq = runsOf(cont)[i];
    if (!seq) continue;
    const moving = keys;
    let floor = seq[0].pos - seq[0].gap;
    const np = seq.map((u) => u.pos + (moving.has(u.key) ? dir : 0));
    if (dir > 0) for (let i = 1; i < seq.length; i++) np[i] = Math.max(np[i], np[i - 1] + seq[i - 1].sz);
    else for (let i = seq.length - 1; i > 0; i--) np[i - 1] = Math.min(np[i - 1], np[i] - seq[i - 1].sz);
    // past the group's first row: the group grows upward into the blank rows above it, as it grows
    // downward (REV-319); refused when it has none
    if (np[0] < floor) {
      const gk = group && i === 0 ? blockKey('group', group, side) : null, room = gk ? Math.max(0, Math.round(c.gaps?.[gk] || 0)) : 0;
      if (!gk || room < floor - np[0]) return fail();
      setGap(c, gk, room - (floor - np[0]));
      floor = np[0];
    }
    seq.forEach((u, i) => setGap(c, u.key, np[i] - (i ? np[i - 1] + seq[i - 1].sz : floor)));
    // the blocks further down on this side stay where they were, unless pushed
    const end = seq[seq.length - 1].pos + seq[seq.length - 1].sz - 1;
    const after = [...before].filter(([k, r]) => (k.startsWith('k:') || k.startsWith('g:')) && k.endsWith(`:${side}`) && k !== blockKey('group', group, side) && r > end).sort((x, y) => x[1] - y[1]);
    for (const [k, r] of after) {
      const now = boxLayout(c).tops.get(k);
      if (now == null || now === r) continue;
      setGap(c, k, Math.max(0, Math.round(c.gaps?.[k] || 0) - (now - r)));
    }
  }
  const was = JSON.stringify(base), is = JSON.stringify(c.gaps || {});
  return was !== is;
}
const setGap = (c, key, n) => { if (n > 0) (c.gaps ||= {})[key] = n; else if (c.gaps) { delete c.gaps[key]; if (!Object.keys(c.gaps).length) delete c.gaps; } };
// Move a block `n` rows down (up when negative) with nothing reordered: the extra rows above it
// change. Going down it pushes the blocks below; going up, out of rows of its own, it pushes the
// block above it in the same container up too, and so on (REV-259), refused (false, nothing
// changed) when the top one can go no further. Every block below it on that side stays where it
// was, unless pushed down by it.
function freeMove(c, b, n) {
  if (!n) return false;
  const key = blockKey(b.kind, b.id, b.side), before = boxLayout(c).tops;
  if (!before.has(key)) return false;
  if (n < 0) {
    const base = structuredClone(c.gaps || {});
    for (let i = 0; i < -n; i++) {
      if (gapOf(c, b.kind, b.id, b.side) <= 0) {
        const up = blockAbove(c, b);
        if (!up || !freeMove(c, up, -1)) { c.gaps = base; if (!Object.keys(c.gaps).length) delete c.gaps; return false; }
      }
      if (gapOf(c, b.kind, b.id, b.side) <= 0) { c.gaps = base; if (!Object.keys(c.gaps).length) delete c.gaps; return false; }
      freeMoveBy(c, b, -1);
    }
    return true;
  }
  return freeMoveBy(c, b, n);
}
// The block just above `b` in the same container on its side (connectors on the side; a group's
// fellow groups in the same connector, or in none), or null.
function blockAbove(c, b) {
  const tops = boxLayout(c).tops, mine = tops.get(blockKey(b.kind, b.id, b.side));
  const connOf = (gid) => c.pins.find((p) => p.group === gid && p.side === b.side)?.conn || '';
  const ids = b.kind === 'conn' ? (c.conns || []).map((k) => k.id) : (c.groups || []).map((g) => g.id).filter((g) => connOf(g) === connOf(b.id));
  let best = null, bt = -Infinity;
  for (const id of ids) {
    if (id === b.id) continue;
    const t = tops.get(blockKey(b.kind, id, b.side));
    if (t != null && t < mine && t > bt) { bt = t; best = { kind: b.kind, id, side: b.side }; }
  }
  return best;
}
function freeMoveBy(c, b, n) {
  const key = blockKey(b.kind, b.id, b.side), before = boxLayout(c).tops;
  const g1 = gapOf(c, b.kind, b.id, b.side) + n;
  if (g1 < 0) return false;
  setGap(c, key, g1);
  // a connector's own groups go with it
  const inside = new Set(b.kind === 'conn' ? c.pins.filter((p) => p.side === b.side && p.conn === b.id && p.group).map((p) => blockKey('group', p.group, b.side)) : []);
  const after = [...before].filter(([k, r]) => k !== key && k.endsWith(`:${b.side}`) && !inside.has(k) && r > before.get(key)).sort((x, y) => x[1] - y[1]);
  for (const [k, r] of after) {
    const now = boxLayout(c).tops.get(k);
    if (now == null || now === r) continue;
    setGap(c, k, Math.max(0, Math.round(c.gaps?.[k] || 0) - (now - r)));
  }
  return true;
}

// ---------- the commands ----------
// Ctrl+Shift+G (LRU-212): one level out of a group. Pins in a sub-group become the group's free
// pins, at the top of them; free pins become the container's ungrouped pins, at the top of them.
// A whole sub-group or group block picked is taken apart where it is drawn: its pins go to the
// near end of the band they join. Returns true if anything changed.
function ungroupMove(c, ids) {
  const { units, trees } = moveUnits(c, ids, boxLayout(c).rows);
  let any = false;
  // the band of `kind` in `owner`, made just after the band `after` if there is none
  const bandOf = (owner, kind, after) => {
    let b = owner.bands.find((x) => x.kind === kind);
    if (!b) { b = { kind, items: [] }; const i = owner.bands.findIndex((x) => x.kind === after); owner.bands.splice(i + 1, 0, b); }
    return b;
  };
  const drop = (band, x) => { band.items.splice(band.items.indexOf(x), 1); };
  const tidy = (owner) => { owner.bands = owner.bands.filter((b) => b.items.length); };
  // pins taken out of `from` (a band or sub, inside `owner`) into `owner`'s band `kind`, at its top,
  // or at the end nearest where they were
  const outTo = (pins, owner, kind, after, near) => {
    const b = bandOf(owner, kind, after);
    const top = !near || owner.bands.indexOf(b) > owner.bands.findIndex((x) => x.kind === after);
    b.items.splice(top ? 0 : b.items.length, 0, ...pins);
  };
  const expand = (u) => (unitKind(u) === 'conn' ? u.node.bands.flatMap((b) => b.items.map((x) => ({ node: x, parent: b, side: u.side, ctx: { container: u.node } }))) : [u]);
  // (last first: pins going to the top of a band then keep their order)
  for (const u of units.flatMap(expand).reverse()) {
    const k = unitKind(u), { container, group, sub } = u.ctx;
    if (k === 'sub') { drop(u.parent, u.node); outTo(u.node.items, group, 'pins', 'subs', true); tidy(group); any = true; }
    else if (k === 'group') { drop(u.parent, u.node); outTo(nodePins(u.node), container, 'pins', 'groups', true); tidy(container); any = true; }
    else if (k === 'pin' && sub) { drop(sub, u.node); outTo([u.node], group, 'pins', 'subs'); if (!sub.items.length) { drop(group.bands.find((b) => b.kind === 'subs'), sub); } tidy(group); any = true; }
    else if (k === 'pin' && group) { drop(u.parent, u.node); outTo([u.node], container, 'pins', 'groups'); if (!nodePins(group).length) drop(container.bands.find((b) => b.kind === 'groups'), group); tidy(group); tidy(container); any = true; }
  }
  if (!any) return false;
  for (const side of ['L', 'R']) flattenSide(trees[side], side);
  packBox(c);
  return true;
}
// Ctrl+Shift+J (LRU-213): out of the connector. A whole connector block picked becomes a run of
// pins in no connector where it is; other picked pins go to a new run just below their connector's
// block, keeping their groups (a sub-group only when all of it goes). Returns true if anything
// changed.
function unconnectMove(c, ids) {
  const { units, trees } = moveUnits(c, ids, boxLayout(c).rows);
  const out = new Map(); // container -> pins leaving it
  let any = false;
  for (const u of units) {
    const k = unitKind(u), cont = u.ctx.container;
    if (k === 'conn') { u.node.kind = 'run'; u.node.conn = null; any = true; continue; }
    if (!cont || cont.kind !== 'conn') continue;
    const pins = nodePins(u.node);
    if (k === 'pin' && u.ctx.sub) for (const p of pins) delete p.sub; // a part of a sub-group leaves it
    if (!out.has(cont)) out.set(cont, []);
    out.get(cont).push(...pins);
  }
  for (const [cont, pins] of out) {
    const t = ['L', 'R'].map((s) => trees[s]).find((x) => x.items.includes(cont));
    const gone = new Set(pins);
    // take them out of the block
    const strip = (n) => {
      if (n.items) n.items = n.items.filter((x) => (isNode(x) ? (strip(x), nodePins(x).length) : !gone.has(x)));
      else { for (const b of n.bands) b.items = b.items.filter((x) => (isNode(x) ? (strip(x), nodePins(x).length) : !gone.has(x))); n.bands = n.bands.filter((b) => b.items.length); }
    };
    strip(cont);
    const run = parseSide({ ...c, conns: [] }, t.side, pins.map((p) => ({ ...p, conn: undefined }))).items[0];
    // (parseSide made copies to read the bands; put the real pins back in their places)
    const real = new Map(pins.map((p) => [p.id, p]));
    const swap = (n) => { if (n.items) n.items = n.items.map((x) => (isNode(x) ? (swap(x), x) : real.get(x.id))); else for (const b of n.bands) b.items = b.items.map((x) => (isNode(x) ? (swap(x), x) : real.get(x.id))); };
    swap(run);
    t.items.splice(t.items.indexOf(cont) + 1, 0, run);
    any = true;
  }
  if (!any) return false;
  for (const side of ['L', 'R']) flattenSide(trees[side], side);
  packBox(c);
  return true;
}
