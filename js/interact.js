// Input handling: view navigation, hit testing, tools, selection, inline label editing.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- view ----------
const ZMIN = 0.3, ZMAX = 4;
function toWorld(sx, sy) {
  const v = state.view, s = v.zoom * G;
  return { x: (sx - v.px) / s, y: (sy - v.py) / s };
}
function clampView() {
  const cv = state.canvas;
  const W = cv.clientWidth, H = cv.clientHeight;
  const b = contentBounds() || { x0: 0, y0: 0, x1: 0, y1: 0 };
  const v = state.view, s = v.zoom * G, m = 80;
  const sx0 = b.x0 * s + v.px, sx1 = b.x1 * s + v.px, sy0 = b.y0 * s + v.py, sy1 = b.y1 * s + v.py;
  if (sx1 < m) v.px += m - sx1;
  if (sx0 > W - m) v.px -= sx0 - (W - m);
  if (sy1 < m) v.py += m - sy1;
  if (sy0 > H - m) v.py -= sy0 - (H - m);
}
function zoomAt(sx, sy, factor) {
  stopCamera(); // a wheel turn takes over from a glide (REV-311)
  const v = state.view;
  const w = toWorld(sx, sy);
  v.zoom = clamp(v.zoom * factor, ZMIN, ZMAX);
  v.px = sx - w.x * v.zoom * G;
  v.py = sy - w.y * v.zoom * G;
  clampView(); invalidate(); emit();
}
// The zoom buttons glide about the clear canvas's centre (REV-311); a run of clicks builds on where
// the last one was going.
function zoomCenter(factor) {
  const f = viewFree(), sx = (f.L + f.R) / 2, sy = (f.T + f.B) / 2;
  const from = camAnim?.to || state.view, s = from.zoom * G;
  const w = { x: (sx - from.px) / s, y: (sy - from.py) / s };
  const zoom = clamp(from.zoom * factor, ZMIN, ZMAX);
  const to = { zoom, px: sx - w.x * zoom * G, py: sy - w.y * zoom * G };
  const keep = { ...state.view };
  Object.assign(state.view, to); clampView(); Object.assign(to, { px: state.view.px, py: state.view.py }); Object.assign(state.view, keep);
  animateView(to, { ms: 200 });
}
// Fit the drawing in the canvas left clear by the panels: a glide, or `instant` (a drawing opening).
function fitView(opts = {}) {
  const v = state.view;
  const b = contentBounds();
  if (!b) { const f = viewFree(); animateView({ zoom: 1, px: (f.L + f.R) / 2, py: (f.T + f.B) / 2 }, opts); return; }
  frameWorld([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }], { ...opts, maxZoom: 2 });
  if (opts.instant) { clampView(); invalidate(); emit(); }
}

// ---------- hit testing ----------
function distSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
  return { d: Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)), t };
}
const inRect = (x, y, r, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;
// The segment of `path` nearest to w (skipping index `skip`): { d, i, t }, or null.
// Where a label drag grabbed it, from the point on the wire its centre stands for (REV-277): the
// drag moves that point, not the pointer's own place beside the wire.
function labelGrab(P, o, w, skip = -1) { // o: the label's place, { labelSeg, labelT }
  if (!P || P.length < 2) return { x: 0, y: 0 };
  let i = Math.min(Math.max(0, o.labelSeg || 0), P.length - 2);
  if (skipSeg(skip, i)) i = i > 0 ? i - 1 : i + 1;
  const a = P[i], b = P[i + 1], t = o.labelT ?? 0.5;
  return { x: w.x - (a.x + (b.x - a.x) * t), y: w.y - (a.y + (b.y - a.y) * t) };
}
// A label drag (REV-314): the label pressed, or with Alt a copy of it pulled off it.
function startLabelDrag(d, o, isCable) {
  checkpoint();
  let at = d.k >= 0 ? o.labelCopies?.[d.k] || o : o;
  if (d.alt) { const c = { labelSeg: at.labelSeg || 0, labelT: at.labelT ?? 0.5 }; (o.labelCopies ||= []).push(c); at = c; }
  const P = isCable ? cableSpine(o) : wirePath(o);
  return { kind: isCable ? 'cblabel' : 'label', [isCable ? 'cable' : 'wire']: o, spot: at, copied: !!d.alt, off: labelGrab(P, at, down.w, isCable ? calloutSegs(P) : hiddenSegs(o, P)) };
}
// A copy dropped on a stretch that already has a label isn't kept: one label to a stretch.
function keepLabelCopy(d) {
  const o = d.wire || d.cable, isCable = !d.wire;
  const lay = (at) => (isCable ? cableLabelLayout(o, at) : wireLabelLayout(o, at));
  const seg = lay(d.spot)?.seg;
  if (labelSpots(o).some((at) => at !== d.spot && lay(at)?.seg === seg)) {
    o.labelCopies = o.labelCopies.filter((c) => c !== d.spot);
    if (!o.labelCopies.length) delete o.labelCopies;
    touch(); flash();
  }
}
// A copy on the longest stretch without a label, false when every stretch has one.
function addLabelCopy(o, isCable) {
  const P = isCable ? cableSpine(o) : wirePath(o), hid = isCable ? calloutSegs(P) : hiddenSegs(o, P);
  const used = new Set(labelLayouts(o, isCable).map((x) => x.L.seg));
  let best = -1, bl = 0;
  for (let i = 0; i < P.length - 1; i++) { if (hid.includes(i) || used.has(i)) continue; const l = dist(P[i], P[i + 1]); if (l > bl) { bl = l; best = i; } }
  if (best < 0) return false;
  (o.labelCopies ||= []).push({ labelSeg: best, labelT: 0.5 });
  return true;
}
function addLabelCopies(os, isCable) {
  const snap = snapshot();
  if (os.filter((o) => addLabelCopy(o, isCable)).length) { pushUndo(snap); touch(); } else flash();
}
function dropLabelCopy(o, k) {
  if (!(k >= 0) || !o.labelCopies?.[k]) { flash(); return; }
  change(() => { o.labelCopies.splice(k, 1); if (!o.labelCopies.length) delete o.labelCopies; });
}
function nearestSeg(path, w, skip = -1) {
  let best = null;
  for (let i = 0; i < path.length - 1; i++) {
    if (skipSeg(skip, i)) continue;
    const r = distSeg(w, path[i], path[i + 1]);
    if (!best || r.d < best.d) best = { d: r.d, i, t: r.t };
  }
  return best;
}
// Is world point w on a label laid out along a line (wireLabelLayout / cableLabelLayout)?
// A wire's or cable's label layout as a label frame (REV-153)
const layoutFrame = (L) => (L ? { x: L.x, y: L.y, w: L.w, h: L.h, angle: L.angle } : null);

// Pin grab radius: at least ~9 screen px, but under half a grid so neighbouring pins never overlap.
const pinRadius = () => clamp(9 / (G * state.view.zoom), 0.34, 0.45);
// The grab radius of a connection point on part c: splices and terminals are small targets and get a
// slightly bigger one. A wire end on that point has the same reach, so it has one hit area (REV-37).
const pinReach = (c) => (c && isPointish(c) ? Math.max(0.45, pinRadius()) : pinRadius());
// includePoints: true = splices and terminals count as pins; 'unselected' = only when not selected
// (a selected splice or terminal is dragged to move it).
function hitPin(w, includePoints) {
  let best = null, bd = pinRadius();
  const comps = state.doc.comps;
  for (let i = comps.length - 1; i >= 0; i--) {
    const c = comps[i];
    const pointish = isPointish(c);
    if (pointish && (!includePoints || (includePoints === 'unselected' && isCompSel(c)))) continue;
    // in the select tool a splice is hit as itself (hitSplice) and a free point as its wires' ends
    // (REV-38), never as a pin
    if (includePoints === 'unselected' && kindOf(c) === 'node') continue;
    const sym = symbolFor(c), over = pointish ? [] : boxesOver(c, comps);
    for (const p of sym.pins) {
      // a box pin's connection point is its tip, like any pin: the leader isn't part of it.
      // A blank pin (no name, no function) is a space, with no connection point. A pin hidden
      // under another box's body isn't there to hit (REV-50).
      if (p.blank) continue;
      const at = xf(c, sym, p.x, p.y);
      if (over.length && underBox(at, over)) continue;
      const d = dist(at, w);
      // splices and terminals are small targets: they get a slightly bigger grab radius
      if (d < Math.max(pinReach(c), bd) && (!best || d < bd)) { bd = d; best = { t: 'pin', comp: c, pin: p.id }; }
    }
  }
  return best;
}

// A shield's connection points are its run's round ends. The wire tool takes the whole end;
// the select tool only its rim, so the wire inside stays draggable.
function hitShieldPin(w, rimOnly = false) {
  const near = (p, R = SHIELD_R) => { const d = p && dist(p, w); return d != null && d <= R + 0.2 && (!rimOnly || d >= R - 0.22); };
  for (const cb of state.doc.cables) {
    if (!cb.shield) continue;
    for (const end of ['A', 'B']) if (near(shieldPinPos(cb, end))) return { t: 'spin', cable: cb, end };
  }
  // a conductor's own shield (REV-3): the outer ends of its stubs
  for (const wire of state.doc.wires) {
    if (!hasOwnShield(wire)) continue;
    for (const end of ['A', 'B']) if (near(pinWorld({ c: wire.id, p: `shield:${end}` }), COND_SHIELD_R)) return { t: 'spin', wire, cable: null, end };
  }
  return null;
}

function hitCableLabel(w) {
  for (const cb of state.doc.cables) {
    if (!cableText(cb) || isSolo(cb) || cb.labelHidden) continue;
    for (const { L, k } of labelLayouts(cb, true)) { const F = layoutFrame(L); if (onLabel(F, w.x, w.y)) return { t: 'cblabel', cable: cb, F, k }; }
  }
  return null;
}
function hitWireLabel(w) {
  for (const wire of state.doc.wires) {
    if (!wireText(wire) || wire.labelHidden) continue;
    for (const { L, k } of labelLayouts(wire, false)) { const F = layoutFrame(L); if (onLabel(F, w.x, w.y)) return { t: 'wlabel', wire, F, k }; }
  }
  return null;
}

// spliceable: only stretches a wire end can splice onto (the wire tool, a dropped end). Every wire's,
// cable conductors' leads included (REV-4); not the stretch inside a cable's band or a shielded
// wire's shield, nor a drain's hook.
function hitWireSeg(w, spliceable = false) {
  let best = null, bd = 0.3;
  // top first (drawn last, REV-30): on a tie the wire on top wins
  for (const wire of [...state.doc.wires].reverse()) {
    const path = wirePath(wire), hid = hiddenSegs(wire, path); // and not across a split (REV-326)
    const ends = [wire.a, wire.b].filter(shieldEndRef).map((r) => ({ p: pinWorld(r), R: shieldR(r) })).filter((e) => e.p);
    for (let i = 0; i < path.length - 1; i++) {
      if (hid.includes(i)) continue;
      if (spliceable && wire.cable != null) { const t = segTarget(wire, i); if (!t || t.cb) continue; }
      const r = distSeg(w, path[i], path[i + 1]);
      if (r.d >= bd) continue;
      // the stretch inside a shield's round end isn't drawn, so it isn't clickable either
      const q = { x: path[i].x + (path[i + 1].x - path[i].x) * r.t, y: path[i].y + (path[i + 1].y - path[i].y) * r.t };
      if (ends.some((e) => dist(q, e.p) < e.R)) continue;
      bd = r.d; best = { t: 'wire', wire, seg: i, segT: r.t };
    }
    // a drain wire's curl onto its shield: dragging it pulls a bend out of that lead
    if (wire.cable == null || spliceable) continue;
    const dr = drainArcs(wire);
    for (const [arc, seg] of [[dr.a, 0], [dr.b, path.length - 2]]) {
      if (!arc) continue;
      for (let i = 0; i < arc.length - 1; i++) {
        const r = distSeg(w, arc[i], arc[i + 1]);
        if (r.d < bd) { bd = r.d; best = { t: 'wire', wire, seg, segT: 0 }; }
      }
    }
  }
  return best;
}

// The wide bundle of a cable, along its route.
function hitCableBand(w) {
  let best = null, bd = Infinity;
  for (const cb of [...state.doc.cables].reverse()) { // top first (REV-30)
    if (isSolo(cb)) continue; // a shielded wire is hit as the wire itself
    const P = cableSpine(cb), lim = cableWidth(cb) / 2 + 0.15, hid = calloutSegs(P);
    for (let i = 0; i < P.length - 1; i++) {
      if (hid.includes(i)) continue; // a split's hidden stretch (REV-326)
      const r = distSeg(w, P[i], P[i + 1]);
      if (r.d < lim && r.d < bd) { bd = r.d; best = { t: 'cable', cable: cb, seg: i, segT: r.t }; }
    }
  }
  return best;
}

// A wire end placed on another wire's end goes where that end is: on its pin (or shield end, or the
// loose end or splice it's on), never into a splice on that wire (REV-5). Only a wire's body splices.
// The end counts within a grab radius that keeps a few pixels whatever the zoom. A hit for that pin.
function hitStackedEnd(w) {
  const reach = clamp(12 / (G * state.view.zoom), pinRadius(), 0.6);
  let best = null, bd = reach;
  for (const wire of state.doc.wires) {
    for (const end of ['a', 'b']) {
      const p = wireEndSpot(wire, end), d = p && dist(p, w);
      if (d == null || d >= bd) continue;
      const r = wire[end], c = !isShieldPin(r) && getComp(r.c);
      const h = isShieldPin(r) ? (getCable(r.c) ? { t: 'spin', cable: getCable(r.c), end: r.p.slice(7) } : { t: 'spin', wire: getWire(r.c), cable: null, end: r.p.slice(7) })
        : c ? { t: 'pin', comp: c, pin: r.p } : null;
      if (h) { bd = d; best = h; }
    }
  }
  return best;
}

// A box's pin controls (+, −, leader drag) are only live while it is the one thing selected.
const editingBox = (c) => state.sel.size === 1 && isCompSel(c);
// The single selected item, if exactly one is selected.
const soleSel = () => (state.sel.size === 1 ? selItems()[0] : null);
// The black box being edited (the one thing selected), if any.
function editedBox() {
  const it = soleSel(), c = it?.t === 'comp' && getComp(it.id);
  return c && symbolFor(c).box ? c : null;
}
// A selected box shows a remove (minus) button where each pin's leader meets the box's edge.
function boxDelPos(comp, sym, p) {
  return xf(comp, sym, p.side === 'L' ? 0 : sym.box.inner, p.y);
}
// A box pin's leader, from its tip to the box's edge (world grid units).
const leaderEnds = (comp, sym, p) => [xf(comp, sym, p.x, p.y), boxDelPos(comp, sym, p)];
const BOX_DEL_R = 0.3, BOX_TIP = 0.35;
function hitBoxDel(w) {
  const c = editedBox();
  if (!c || c.mate) return null; // a pair's pins come and go with its Pins count (REV-235)
  const sym = symbolFor(c);
  const p = sym.pins.find((p) => dist(boxDelPos(c, sym, p), w) < BOX_DEL_R);
  return p ? { t: 'boxdel', comp: c, pin: p.id } : null;
}
// On a selected box, a pin's leader (between the minus and the tip), its name and its function are
// handles: click to pick the pin, drag to reorder. The tip itself still starts a wire. Pins come
// first: where a pin and a connector's or group's header overlap, the pin wins. A connector's
// header is its name and the top edge of its outline; a group's is its name handle. There is no
// remove button on a connector: connectors are removed in the inspector.
function hitBoxLead(w) {
  const c = editedBox();
  if (!c) return null;
  const sym = symbolFor(c);
  const l = invXf(c, sym, w.x, w.y), { inner } = sym.box;
  const labels = compLabels(c);
  // a group's or sub-group's name (its handle), then the pins' own labels: every one hit on its
  // label frame (REV-153). Before the rows below, since a pin's name sits over its neighbour's row.
  for (const h of handleFrames(c)) if (onLabel(h.F, w.x, w.y)) return h.sub ? { t: 'grun', comp: c, run: h.run, sub: h.sub, F: h.F } : { t: 'grun', comp: c, run: h.run, F: h.F };
  for (const it of labels) {
    if ((it.type === 'pin' || it.type === 'func') && it.text) { const F = rectFrame(it.rect); if (onLabel(F, w.x, w.y)) return { t: 'blead', comp: c, pin: it.pin, F }; }
  }
  // a pin's row is a whole grid row tall (REV-325), so a pick of neighbouring pins has no gaps
  // between them where a drag would take the box instead
  for (const p of sym.pins) {
    if (Math.abs(l.y - p.y) > 0.5) continue;
    // a pair's row is one pin across both halves, tip to tip (REV-235)
    // with one half left out, only across the half that's drawn (REV-355)
    if (c.mate) {
      const os = sym.box.outlines, x0 = Math.min(...os.map((o) => o.x0)), x1 = Math.max(...os.map((o) => o.x1));
      const lo = x0 + (os.some((o) => o.side === 'L') ? BOX_TIP : 0), hi = x1 - (os.some((o) => o.side === 'R') ? BOX_TIP : 0);
      if (os.length && l.x >= lo && l.x <= hi) return { t: 'blead', comp: c, pin: p.id };
      continue;
    }
    const [lo, hi] = p.side === 'L' ? [p.x + BOX_TIP, -BOX_DEL_R] : [inner + BOX_DEL_R, p.x - BOX_TIP];
    if (l.x >= lo && l.x <= hi) return { t: 'blead', comp: c, pin: p.id };
  }
  // a pair's plug and receptacle names and edges are only drawing: the pair is one part (REV-235)
  if (c.mate) return null;
  // only a connector's name moves its connector (REV-340): its outline is area, not a handle
  for (const it of labels) {
    if (it.type === 'cnlabel') { const F = rectFrame(it.rect); if (onLabel(F, w.x, w.y)) return { t: 'chead', comp: c, conn: it.conn, side: it.side, F }; }
  }
  return null;
}
// An LRU's areas outside its body (REV-340): its connector flanks, and the pin numbers, functions
// and connector names on them. They never move the LRU: only its body and its name do. With the LRU
// not selected they are all just the LRU (a click selects it); on the selected LRU a click there
// picks the connector's pins, and a drag starts a selection box that picks pins.
function boxAreaAt(c, w) {
  if (kindOf(c) !== 'box' || c.mate) return null;
  const sym = symbolFor(c), l = invXf(c, sym, w.x, w.y), { inner, H } = sym.box;
  if (l.x >= 0 && l.x <= inner && l.y >= 0 && l.y <= H) return null; // the body: the LRU's move handle
  const o = sym.box.outlines.find((o) => l.x >= o.x0 && l.x <= o.x1 && l.y >= o.top && l.y <= o.bottom);
  return { t: 'barea', comp: c, conn: o ? o.conn : null, side: o ? o.side : l.x < 0 ? 'L' : 'R' };
}
// The "add pin" zones of the box being edited. Around a connector's bottom edge (from just inside
// it to the next grid row) a pin is added at the end of that connector: the hint shows the outline
// grown around it. Past that, at the side's end, a pin is added outside any connector.
function hitBoxAdd(w) {
  const c = editedBox();
  if (!c) return null;
  const sym = symbolFor(c);
  const l = invXf(c, sym, w.x, w.y);
  const { LL, RL, inner, lay } = sym.box;
  if (lruLocked(c)) return null; // a linked LRU's pins are the template's (every contact exists)
  let side = null;
  // the pin leaders' strip on each side, not the box itself
  if (l.x >= -LL - 0.4 && l.x <= 0) side = 'L';
  else if (l.x >= inner && l.x <= inner + RL + 0.4) side = 'R';
  if (!side) return null;
  for (const h of lay.heads) {
    const bottom = h.last + 1.5; // the outline's bottom edge
    if (h.side === side && l.y >= bottom - 0.3 && l.y < bottom + 1) return { t: 'boxadd', comp: c, side, row: h.last + 1, conn: h.conn };
  }
  if (c.mate) return null; // a pair has no free pins: only the add at its connector's end (REV-238)
  const row = lay.end[side];
  return Math.abs(l.y - (row + 1)) <= 0.5 ? { t: 'boxadd', comp: c, side, row, conn: null } : null;
}
// A point of `pts` within r of w: { i } of the first, or null.
function hitPoint(pts, w, r, skip = () => false) {
  const i = pts.findIndex((p) => !skip(p) && dist(p, w) < r);
  return i < 0 ? null : i;
}

// A splice, in the select tool (REV-41): one round hit area, the grab radius of its point. It sits on
// its wire, so it is hit before the wire. { t: 'splice', comp, wire, i } (i: its point on the wire).
function hitSplice(w) {
  const comps = state.doc.comps;
  for (let k = comps.length - 1; k >= 0; k--) {
    const c = comps[k];
    if (c.host == null || kindOf(c) !== 'node' || dist(c, w) >= pinReach(c)) continue;
    const wire = getWire(c.host), i = wire ? wire.pts.findIndex((p) => p.splice === c.id) : -1;
    if (i >= 0) return { t: 'splice', comp: c, wire, i };
  }
  return null;
}
// Hover priority (select tool): bend point > pin > box add-zone > wire label > text labels > component body > wire.
function hitTest(w, mode = 'select') {
  const doc = state.doc;
  if (mode === 'wire') return hitShieldPin(w) || hitPin(w, true) || hitStackedEnd(w) || hitWireSeg(w, true);
  // a face view's connector faces (views.js): a contact, or the block around it (REV-183)
  const fh = typeof faceHitTest === 'function' ? faceHitTest(w) : null;
  if (fh) return fh;

  // a selected wire's controls take priority: its end points can be dragged to reconnect them
  for (const wire of selectedWires()) {
    for (const end of ['a', 'b']) {
      const p = wireEndSpot(wire, end); // on a shield, where the wire is seen to meet it
      if (p && dist(p, w) < endReach(wire[end])) return { t: 'wend', wire, end };
    }
    // and its control points; one under a splice hides behind it: the splice is hit as itself
    const i = hitPoint(wire.pts, w, 0.35, (p) => p.splice && getComp(p.splice));
    if (i != null) return { t: 'cp', wire, i };
  }

  // a selected text label's leader dot (REV-109) can be dragged
  for (const c of selectedComps()) if (c.leader && kindOf(c) === 'text' && dist(leaderEnd(c), w) < 0.4) return { t: 'leader', comp: c };
  // its bends, then its line: dragging the line pulls a new bend out of it (REV-397)
  for (const c of selectedComps()) {
    if (!c.leader || kindOf(c) !== 'text') continue;
    const bi = leaderBends(c).findIndex((p) => dist(p, w) < 0.35);
    if (bi >= 0) return { t: 'leader', comp: c, node: bi };
    const P = leaderPath(c), off = P.length - 1 - (c.leader.pts?.length || 0); // 1 when it starts on the outline
    for (let k = 0; k < P.length - 1; k++) if (distSeg(w, P[k], P[k + 1]).d < 0.25) return { t: 'leader', comp: c, insert: k + 1 - off };
  }
  // the resize handles of the one part selected (REV-148)
  const rz = resizeHit(w);
  if (rz) return rz;

  // a shield contact dot selects the wire attached there (all that shows of a jumper between touching shields)
  for (const wire of doc.wires) {
    if (drawnPath(wire).contacts.some((c) => dist(c.p, w) < 0.22)) return { t: 'wire', wire, seg: 0, segT: 0 };
  }
  for (const cb of doc.cables) {
    const i = hitPoint(cb.pts, w, 0.3);
    if (i != null) return { t: 'tp', cable: cb, i };
  }
  const spin = hitShieldPin(w, true);
  if (spin) return spin;

  for (const wire of doc.wires) {
    const i = hitPoint(wire.pts, w, 0.3, (p) => p.splice); // a splice's point hides behind it: the splice is the handle
    if (i != null) return { t: 'cp', wire, i };
  }
  // text labels are drawn over everything else (REV-127): the topmost one under the pointer wins
  for (let i = doc.comps.length - 1; i >= 0; i--) {
    const c = doc.comps[i];
    if (isAnnot(c) && inRect(w.x, w.y, worldBounds(c), 0.1)) return isNotes(c) ? { t: 'comp', comp: c, note: noteAt(c, w) } : { t: 'comp', comp: c };
  }
  const boxHit = hitBoxDel(w) || hitBoxLead(w) || hitPin(w, 'unselected') || hitBoxAdd(w);
  if (boxHit) return boxHit;
  const sp = hitSplice(w);
  if (sp) return sp;
  // a wire's end on a free point (a loose end, or ends meeting on nothing) is hit as the wire's end,
  // with the one hit area every wire end has (REV-37, REV-38)
  const we = wireEndAt(w);
  if (we) return { t: 'wend', wire: we.wire, end: we.end };
  // a wire's or cable's label wins over the wires under it (REV-209: was the wire, REV-32, REV-153),
  // so a label sitting on its own conductor can be grabbed and moved; it still yields to parts,
  // pins and a selected wire's ends and bend points, which are tested above
  const wlab = hitCableLabel(w) || hitWireLabel(w) || hitCalloutLabel(w);
  if (wlab) return wlab;
  // Wires and cables are drawn above parts (REV-30): a wire is hit before any part.
  const wireHit = hitWireSeg(w) || hitCableBand(w);
  if (wireHit) return wireHit;

  // a part's own text (a box's pin numbers and functions, its name) is part of the part, but
  // never takes a click meant for another part's body
  const mx = w.x * G, my = w.y * G;
  // a free point has no body and no labels: it is its wires' ends (REV-38)
  // a box is its body and its connectors' areas, not the whole rectangle round them (REV-204)
  const inPart = (pt, c) => (boxHitRects(c) || [worldBounds(c)]).some((r) => inRect(pt.x, pt.y, r, 0.15));
  const bodyOf = (pt) => { for (let i = doc.comps.length - 1; i >= 0; i--) if (kindOf(doc.comps[i]) !== 'node' && inPart(pt, doc.comps[i])) return doc.comps[i]; return null; };
  const body = bodyOf(w);
  for (let i = doc.comps.length - 1; i >= 0; i--) {
    const c = doc.comps[i];
    if ((body && body !== c) || isFreePoint(c)) continue;
    for (const it of compLabels(c)) {
      if (!it.text || it.type === 'ver' || it.type === 'hidden' || (c.mate && it.type === 'cnlabel')) continue;
      const F = rectFrame(it.rect);
      if (!onLabel(F, w.x, w.y)) continue;
      if (it.type !== 'comp' && kindOf(c) === 'box' && !c.mate) return { t: 'barea', comp: c, conn: it.conn ?? null, side: it.side ?? null, pin: it.pin, F }; // REV-340
      if (it.type === 'cnlabel') return { t: 'comp', comp: c, F };
      return { t: it.type === 'comp' ? 'clabel' : it.type === 'pin' ? 'plabel' : 'flabel', comp: c, pin: it.pin, F };
    }
  }
  if (body) return boxAreaAt(body, w) || { t: 'comp', comp: body };
  // labels of wires and cables: only where nothing else is
  return hitCableLabel(w) || hitWireLabel(w);
}

// ---------- selection ----------
const selKey = (it) =>
  it.t === 'comp' ? `c${it.id}` : it.t === 'wire' ? `w${it.id}` : it.t === 'cp' ? `p${it.id}:${it.i}`
    : it.t === 'tp' ? `q${it.id}:${it.i}` : `b${it.id}:${it.pin}`;
function itemFromHit(h) {
  switch (h.t) {
    case 'cp': return { t: 'cp', id: h.wire.id, i: h.i };
    case 'tp': return { t: 'tp', id: h.cable.id, i: h.i };
    case 'spin': if (h.wire) return { t: 'wire', id: h.wire.id }; // a conductor's own shield
    // falls through: a cable's shield selects its cable
    case 'colabel': if (h.wire) return { t: 'wire', id: h.wire.id }; // a split's reference (REV-326)
    // falls through: a cable's selects its cable
    case 'cblabel': case 'cable': return { t: 'wire', id: cableMembers(h.cable)[0]?.id };
    case 'wire': case 'wlabel': case 'wend': return { t: 'wire', id: h.wire.id };
    default: return { t: 'comp', id: h.comp.id }; // a box's pins are picked, not selected (see pickPin)
  }
}
// Selecting anything but the box the pins are picked on drops the picked pins.
function selectOnly(it) {
  state.sel.clear();
  condOnly.clear();
  if (it) state.sel.set(selKey(it), it);
  if (state.pick && !(it?.t === 'comp' && it.id === state.pick.comp)) state.pick = null;
}
// Select every conductor of a cable (adding to the selection with `add`).
function selectCable(cb, add = false) {
  if (!add) { state.sel.clear(); condOnly.clear(); }
  condOnly.delete(cb.id);
  for (const w of cableMembers(cb)) state.sel.set(`w${w.id}`, { t: 'wire', id: w.id });
}
function toggleSel(it) { const k = selKey(it); if (state.sel.has(k)) state.sel.delete(k); else state.sel.set(k, it); }
const isSel = (it) => state.sel.has(selKey(it));
// A selection of more than one thing (a whole cable counts as one; so does a part with its pins).
function manySelected() {
  const things = new Set();
  for (const it of selItems()) {
    const w = it.t === 'wire' && getWire(it.id);
    things.add(it.t === 'comp' || it.t === 'bpin' ? `c${it.id}` : w && w.cable != null ? `cb${w.cable}` : it.t === 'tp' ? `cb${it.id}` : `${it.t}${it.id}:${it.i ?? ''}`);
    if (things.size > 1) return true;
  }
  return false;
}
// Is what the pointer is on part of the selection? (A part's pin, label or body for a selected part;
// a wire's body, node, end or label for a selected wire, or a node picked on its own; the same for
// cables.)
function hitInSelection(h) {
  if (!h || h.t === 'barea') return false; // an LRU's flank never moves anything (REV-340)
  if (h.comp) return isCompSel(h.comp);
  if (h.cable && (h.t === 'cable' || h.t === 'tp' || h.t === 'cblabel' || h.t === 'spin')) return isCableSel(h.cable) || (h.t === 'tp' && state.sel.has(`q${h.cable.id}:${h.i}`));
  // a wire's end counts when the free point it lies on is selected (a selection box takes those)
  if (h.t === 'wend') { const r = h.wire[h.end], c = !isShieldPin(r) && getComp(r.c); if (c && isFreePoint(c) && isCompSel(c)) return true; }
  if (h.wire) return isWireSel(h.wire) || (h.t === 'cp' && state.sel.has(`p${h.wire.id}:${h.i}`));
  return false;
}
// With several things selected, pressing any of them drags the whole selection: that wins over the
// handle under the pointer (a wire's node or body, a pin, a label), which only acts with one thing
// selected, or with nothing.
const dragsSelection = (h, e) => !e.shiftKey && manySelected() && hitInSelection(h);
// A press on a member of a group selection that ended without a drag: it does what a click on
// that handle would have done.
function clickHandle(h) {
  if (h.cable && (h.t === 'cable' || h.t === 'tp' || h.t === 'cblabel')) selectCable(h.cable);
  else if (h.wire) selectOnly({ t: 'wire', id: h.wire.id });
  else selectOnly(itemFromHit(h));
}
// The modifiers mean the same everywhere: Ctrl-click toggles one item, Shift-click extends (on the
// canvas it adds the object; among an LRU's pins it picks the run from the last picked pin).
const modOf = (e) => (e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : null);
// Select the item a click hit: 'toggle' adds or removes it, 'add' adds it, and a plain click
// selects only it (unless it already is).
function clickSel(it, mode = null) {
  const was = isSel(it);
  if (mode === 'toggle') toggleSel(it);
  else if (mode === 'add') state.sel.set(selKey(it), it);
  else if (!isSel(it)) selectOnly(it);
  // a cable's conductors Ctrl- or Shift-clicked one by one stay conductors, all of them too (REV-278)
  const cb = mode && it.t === 'wire' ? getCable(getWire(it.id)?.cable) : null;
  if (cb && !was && cableMembers(cb).every(isWireSel)) condOnly.add(cb.id);
}
// The same for a whole cable.
function clickCable(cb, mode = null) {
  if (mode === 'toggle' && isCableSel(cb)) for (const m of cableMembers(cb)) state.sel.delete(`w${m.id}`);
  else if (mode) selectCable(cb, true);
  else ensureCableSel(cb);
}
// The whole cable, unless it's already selected.
function ensureCableSel(cb, add = false) { if (!isCableSel(cb)) selectCable(cb, add); }
// A press with Ctrl or Shift held decides what it does once it's a click or a drag. `m` is the
// item pressed: a selection item, or { cable } for a whole cable.
const modSelected = (m) => (m.cable ? isCableSel(m.cable) : isSel(m));
function modClick(m, mode) { if (m.cable) clickCable(m.cable, mode); else clickSel(m, mode); }
// A drag moves what's selected: dragging something that isn't selects it alone first.
function modDragSel(m) {
  if (modSelected(m)) return;
  if (m.cable) selectCable(m.cable); else selectOnly(m);
}
const selectedWires = () => selItems().filter((it) => it.t === 'wire').map((it) => getWire(it.id)).filter(Boolean);
const selectedComps = () => selItems().filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter(Boolean);
// Ctrl+A: with one LRU the only thing selected it picks all that LRU's pins, hidden ones included
// (as a header click does, LRU-136, LRU-175); otherwise it selects the whole drawing.
function selectAll() {
  const box = editedBox();
  if (box && kindOf(box) === 'box') {
    if (box.pins.length) pickPins(box, ['L', 'R'].flatMap((s) => sidePins(box, s)).map((p) => p.id));
    return;
  }
  state.sel.clear();
  condOnly.clear();
  for (const c of state.doc.comps) state.sel.set(`c${c.id}`, { t: 'comp', id: c.id });
  for (const w of state.doc.wires) state.sel.set(`w${w.id}`, { t: 'wire', id: w.id });
  emit(); invalidate();
}

// ---------- tools ----------
// Views (REV-286): a view arranges the master and never changes its connections. Parts move, pins
// and their connectors and groups move and reorder, wires and cables route freely; nothing that
// would connect or disconnect anything starts: no new wires or parts, no wire end pulled off or put
// on, nothing detached or deleted (a bend point can go), and no move that would put one part's pin
// on another's, or take apart parts the master joins pin to pin.
const viewOn = () => typeof vw !== 'undefined' && !!vw.id;
const VIEW_CONN = 'Connections are made on the Master tab: a view moves parts and routes wires, but never connects or disconnects anything.';
function viewRefuse(why = VIEW_CONN) {
  if (!viewOn()) return false;
  if (typeof viewHint === 'function') viewHint(why); else flash();
  return true;
}
const viewJoinsOk = (start = null) => !viewOn() || typeof viewJointsOk !== 'function' || viewJointsOk(start);
const viewJoinsAt = () => (viewOn() && typeof viewJoinsNow === 'function' ? viewJoinsNow() : null);
function setTool(t) {
  if ((t === 'wire' || t === 'conductor' || t === 'place') && viewRefuse('Parts and wires are added on the Master tab: a view shows the master and arranges it.')) return;
  if (t === 'wire' && state.tool !== 'wire') copySelectedWireStyle();
  // menus start fresh every time: the wire tool always opens on a plain wire
  if (t === 'wire') { state.cableN = 0; state.cableShield = false; state.cableDraft = null; }
  if (t !== 'wire') { state.wire = null; state.cableDraft = null; }
  if (t !== 'conductor') state.cond = null;
  if (t !== 'select') { state.flagPlace = null; closeNoteEditor(); }
  state.tool = t;
  if (t !== 'place') { state.place.seq = ''; state.place.committed = false; state.place.template = null; }
  state.hover = null;
  emit(); invalidate(); updateCursor();
}

// A wire's style: every parameter a new wire copies from it (REV-2). Its color and tracer, its gauge
// (a conductor's own, else its cable's), its label as written (variables and all, so they read the
// new wire), how the label sits (turned over, above, on or below the wire), and its shield.
const WIRE_STYLE_KEYS = ['color', 'tracer', 'gauge', 'label', 'labelFlip', 'labelSide', 'shield'];
const wireStyleOf = (w) => ({ color: w.color || null, tracer: w.tracer || null, gauge: wireGauge(w) || null,
  label: w.label || '', labelFlip: !!w.labelFlip, labelSide: w.labelSide ?? null, shield: wireShielded(w) });
// The style new wires take from the selected wires: each parameter they all share (null with none).
function selectedWireStyle() {
  const all = selectedWires().map(wireStyleOf);
  if (!all.length) return null;
  const out = {};
  for (const k of WIRE_STYLE_KEYS) if (all.every((s) => s[k] === all[0][k])) out[k] = all[0][k];
  return out;
}
// The style the next wire is drawn in: the wire tool's color and tracer, then what was copied.
const toolWireStyle = () => ({ color: state.wireColor, tracer: state.wireTracer, ...state.wireExtra });
// Starting the wire tool with wires selected draws new wires in their style: the bar's color and
// tracer, and the rest (state.wireExtra, shown in the bar). Without, the rest is dropped.
function copySelectedWireStyle() {
  const style = selectedWireStyle() || {};
  state.wireExtra = {};
  for (const k of WIRE_STYLE_KEYS) {
    if (!(k in style)) continue;
    if (k === 'color') state.wireColor = style.color;
    else if (k === 'tracer') state.wireTracer = style.tracer;
    else if (style[k] && style[k] !== '') state.wireExtra[k] = style[k];
    else if (k === 'labelSide' && style[k] === 0) state.wireExtra[k] = 0;
  }
}
// The fields a new wire gets from a style (only what differs from a plain new wire).
function styledWire(s) {
  const o = { color: s.color ?? null, tracer: s.tracer ?? null };
  if (s.gauge) o.gauge = s.gauge;
  if (s.label) o.label = s.label;
  if (s.labelFlip) o.labelFlip = true;
  if (s.labelSide != null) o.labelSide = s.labelSide;
  return o;
}

function flash() { state.flash = performance.now(); emit(); }

// One step back in whatever the bar is showing: its back button and Backspace both do this. Each
// mode undoes its last step (a point, a picked end, a key), and from its first step goes back to
// the bar of every family.
function stepBack() {
  if (state.tool === 'conductor') { condBack(); return; }
  if (state.tool === 'wire') {
    if (state.cableDraft) undoCableStep();
    else if (state.wire) undoWireStep();
    else if (state.cableN) setCableN(0);
    else setTool('select');
    return;
  }
  if (state.tool === 'place') {
    const p = state.place;
    if (!p.template && p.seq.length > 1) { p.seq = p.seq.slice(0, -1); p.committed = false; emit(); invalidate(); }
    else setTool('select');
  }
}

function pressSeqKey(k) {
  k = k.toUpperCase();
  const p = state.place;
  // a part's toggle key (REV-423: a push button's D and C) flips the part being placed, even once
  // one is placed, and keeps the rest of it (its pole count)
  const tg = state.tool === 'place' && !p.template ? resolveSeq(p.seq)?.toggles?.find((t) => t.key === k) : null;
  if (tg && resolveSeq(tg.seq)) { p.seq = tg.seq; p.committed = false; emit(); invalidate(); return true; }
  if (state.tool === 'place' && !p.committed && p.seq && resolveSeq(p.seq + k)) {
    p.seq += k;
    emit(); invalidate();
    return true;
  }
  // A count can be retyped: a digit that doesn't extend the sequence replaces the digit before it
  // (a mistyped battery cell count, say), even after a part has been placed.
  if (state.tool === 'place' && /^[0-9]$/.test(k) && /[0-9]$/.test(p.seq)) {
    const alt = p.seq.slice(0, -1) + k;
    if (resolveSeq(alt)) {
      p.seq = alt; p.committed = false;
      emit(); invalidate();
      return true;
    }
  }
  // B picks up a plain black box; B again while placing a box (plain or from a template) opens the
  // template search, to place a templated LRU (REV-150). T B is still a terminal block: that B
  // extends the sequence, above.
  if (k === 'B' && state.tool === 'place' && resolveSeq(p.seq)?.kind === 'box') {
    state.actions.templates?.();
    return true;
  }
  if (resolveSeq(k) && !NOT_PLACEABLE.has(k)) {
    enterPlace(k);
    return true;
  }
  flash();
  return false;
}
// Pick up a part to place: `seq`, or a templated box. Rotation and mirroring carry over while the
// family stays the same.
function enterPlace(seq, template = null) {
  state.wire = null;
  state.cableDraft = null;
  state.cond = null;
  state.tool = 'place';
  const p = state.place;
  if (template || p.seq[0] !== seq[0]) { p.rot = 0; p.mir = false; }
  Object.assign(p, { seq, committed: false, template });
  selectOnly(null);
  emit(); invalidate(); updateCursor();
}

function placeAt(w) {
  const r = resolveSeq(state.place.seq);
  if (!r) return;
  checkpoint();
  const tpl = state.place.template;
  if (tpl) {
    // a templated box: its pins come from the template, so there's nothing to type
    const c = boxFromTemplate(tpl, tpl.from, Math.round(w.x), Math.round(w.y));
    state.focusLabel = c.id; state.focusLabelBind = null; // its label ready to type (REV-348)
    setTool('select');
    selectOnly({ t: 'comp', id: c.id });
    touch();
    return;
  }
  const isBox = r.kind === 'box';
  if (r.kind === 'notes') { placeNotesBlock(w); return; } // its first note opens for typing (REV-148)
  if (r.kind === 'text') {
    // a text label: placed, selected, its text ready to type (REV-105)
    const c = addComp('A', Math.round(w.x), Math.round(w.y), { rot: state.place.rot || 0, text: 'Text', size: TEXT_SIZE });
    setTool('select');
    selectOnly({ t: 'comp', id: c.id });
    touch();
    focusLabelText();
    return;
  }
  // a plug and receptacle pair (REV-226) is placed like any part: turned and mirrored as the bar has
  // it, with another to place on the next click
  const mate = !!r.params?.mate;
  const c = addComp(state.place.seq, Math.round(w.x), Math.round(w.y), { rot: isBox && !mate ? 0 : state.place.rot, mir: isBox && !mate ? false : state.place.mir });
  if (mate) mateInit(c);
  state.place.committed = true;
  selectOnly({ t: 'comp', id: c.id });
  touch();
  if (isBox && !mate) { setTool('select'); selectOnly({ t: 'comp', id: c.id }); openEditor({ kind: 'comp', id: c.id }); return; }
  // its label ready to type (REV-348): Enter goes back to placing another, Esc stops there
  const seq = state.place.seq;
  state.focusLabel = c.id; state.focusLabelBind = null;
  state.placeAgain = { seq, id: c.id, rot: state.place.rot, mir: state.place.mir };
  setTool('select');
  selectOnly({ t: 'comp', id: c.id });
}


// ----- wiring -----
// Drawing a wire: start on a connection point (or empty canvas), then every click on empty canvas
// places a control point and the wire keeps going. Landing on a connection (a pin, another wire, a
// shield end, a loose end) finishes it. Enter, a double-click or a right-click finishes it where it
// is, and that end is left loose: an empty circle; Esc throws the wire away (REV-147). Starting again from a loose end carries on the same wire.
function specFromHit(h, w) {
  if (h && h.t === 'pin') return { ref: { c: h.comp.id, p: h.pin } };
  if (h && h.t === 'spin') return { ref: spinRef(h) };
  const pos = snapP(w);
  if (h && h.t === 'wire') return { split: { wire: h.wire.id, seg: h.seg }, pos };
  return { pos };
}
// A spec (where a wire end will go: { ref } a connection, { pos } a grid point, { split } a wire)
// as a grid point.
const specPos = (s) => (s.ref ? pinWorld(s.ref) : s.pos);
function materialize(s) {
  if (s.ref) return s.ref;
  if (s.split) { const wire = getWire(s.split.wire); if (wire) return spliceInto(wire, s.split.seg, s.pos); }
  const ex = state.doc.comps.find((c) => isPointish(c) && c.x === s.pos.x && c.y === s.pos.y);
  if (ex) return { c: ex.id, p: '1' };
  const n = addComp('N', s.pos.x, s.pos.y, { auto: true });
  return { c: n.id, p: '1' };
}
// The wire whose loose end is at this ref, if it is one: an automatic end point with just one
// plain wire on it.
function looseEndOf(ref) {
  const c = ref && getComp(ref.c);
  if (!c || !c.auto || c.host) return null;
  const on = state.doc.wires.filter((w) => w.a.c === c.id || w.b.c === c.id);
  if (on.length !== 1) return null;
  const w = on[0];
  return { wire: w, end: w.a.c === c.id ? 'a' : 'b' };
}
function startWire(spec, back = null) {
  const ext = spec.ref ? looseEndOf(spec.ref) : null;
  // A wire drawn from a box pin with a harness color takes that color (before the selected wires'
  // style or the wire tool's color); one ending on such a pin takes the end pin's, see commitWire.
  const pin = spec.ref && pinWireStyle(spec.ref);
  const style = { ...(state.tool === 'wire' ? toolWireStyle() : { color: state.wireColor, tracer: state.wireTracer, ...selectedWireStyle() }), ...pin };
  state.wire = { start: spec, pts: [], style, fromPin: Object.keys(pin || {}), extend: ext && { wire: ext.wire.id, end: ext.end }, back };
  invalidate(); emit();
}
// A click (or the end of a drag) while drawing: a connection finishes the wire, empty canvas adds
// a control point and the wire carries on.
function wireStep(w) {
  const spec = specFromHit(hitTest(w, 'wire'), w);
  if (spec.ref || spec.split) { commitWire(spec); return; }
  const last = state.wire.pts.at(-1) || specPos(state.wire.start);
  if (!eqP(last, spec.pos)) state.wire.pts.push(spec.pos);
  invalidate(); emit();
}
function wireClick(w) {
  if (state.cableN > 0) { cableClick(w); return; }
  if (!state.wire) { startWire(specFromHit(hitTest(w, 'wire'), w)); return; }
  wireStep(w);
}
// Finish where the wire is: its last control point becomes a loose end. With no control points
// yet there is nothing to keep, so the wire is dropped.
function finishLoose() {
  const ws = state.wire;
  if (!ws) return;
  if (!ws.pts.length) { cancelWire(); return; }
  const end = ws.pts.pop();
  commitWire({ pos: end });
}
function cancelWire() {
  const back = state.wire?.back;
  state.wire = null;
  if (back) setTool(back);
  invalidate(); emit();
}
// Step back while drawing: drop the last control point, or the whole wire if there are none.
function undoWireStep() {
  if (!state.wire) return false;
  if (state.wire.pts.length) { state.wire.pts.pop(); invalidate(); emit(); } else cancelWire();
  return true;
}
// A wire's bend points without repeats, and without any that sit on its end points a and b.
const dedupePts = (pts, a, b) => pts.filter((p, i) => !eqP(p, i ? pts[i - 1] : a) && !(i === pts.length - 1 && eqP(p, b)));
function commitWire(endSpec) {
  const ws = state.wire;
  if (!ws) return;
  state.wire = null;
  const snap = snapshot();
  const revert = () => { revertTo(snap); if (ws.back) setTool(ws.back); invalidate(); emit(); };
  const ext = ws.extend && getWire(ws.extend.wire);
  let wire;
  if (ext) {
    // carry on the same wire from its loose end: that end point becomes a control point
    const end = ws.extend.end, oldRef = ext[end], oldPos = pinWorld(oldRef);
    const b = materialize(endSpec);
    if ((b.c === oldRef.c && b.p === oldRef.p) || b.c === ext.id) { revert(); return; } // (or onto its own shield)
    if (end === 'b') {
      ext.pts = dedupePts([...ext.pts, oldPos, ...ws.pts], pinWorld(ext.a), pinWorld(b));
      ext.b = b;
    } else {
      const added = [...ws.pts].reverse();
      const pts = dedupePts([...added, oldPos, ...ext.pts], pinWorld(b), pinWorld(ext.b));
      for (const at of labelSpots(ext)) at.labelSeg = (at.labelSeg || 0) + (pts.length - ext.pts.length);
      // a cable conductor's new points belong to its lead into the cable
      if (ext.cable != null) ext.mid = (ext.mid || 0) + (pts.length - ext.pts.length);
      ext.pts = pts;
      ext.a = b;
    }
    wire = ext;
  } else {
    const a = materialize(ws.start);
    const b = materialize(endSpec);
    const pts = dedupePts(ws.pts.slice(), pinWorld(a), pinWorld(b));
    if (a.c === b.c && a.p === b.p && !pts.length) { revert(); return; }
    // the end pin's properties fill in what the start pin didn't define (REV-333)
    const endPin = Object.fromEntries(Object.entries(pinWireStyle(b) || {}).filter(([k]) => !(ws.fromPin || []).includes(k)));
    const style = { ...ws.style, ...endPin };
    wire = addWire(a, b, pts, styledWire(style));
    shapeNewWire(wire); // no bends of its own: laid out square (REV-351)
    if (style.shield) wireToCable(wire); // a copied shield: a shielded wire
  }
  cleanupNodes();
  pushUndo(snap);
  // placed like a part (REV-358): selected, its label ready to type; Enter there picks up the wire
  // tool for the next one, Esc (or a right-click) stops
  setTool('select');
  selectOnly({ t: 'wire', id: wire.id });
  state.focusLabel = wire.id; state.focusLabelBind = 'wlabel';
  state.placeAgain = { wire: true, id: wire.id };
  touch();
}

// Cable drawing: pick each conductor's start, click the route, then pick each conductor's end.
const sameSpec = (a, b) => (a.ref && b.ref ? a.ref.c === b.ref.c && a.ref.p === b.ref.p : !a.ref && !b.ref && eqP(a.pos, b.pos));
function cableClick(w) {
  const h = hitTest(w, 'wire');
  const onPin = h && (h.t === 'pin' || h.t === 'spin');
  const spec = onPin ? specFromHit(h, w) : { pos: snapP(w) };
  let cd = state.cableDraft;
  if (!cd) cd = state.cableDraft = { n: state.cableN, starts: [], pts: [], ends: [] };
  if (cd.starts.length < cd.n) {
    if (cd.starts.some((s0) => sameSpec(s0, spec))) { flash(); return; }
    cd.starts.push(spec);
  } else if (!cd.ends.length && !onPin && !cd.routeDone) {
    if (!eqP(cd.pts.at(-1), spec.pos)) cd.pts.push(spec.pos);
  } else {
    if (cd.ends.some((e0) => sameSpec(e0, spec)) || cd.starts.some((s0) => sameSpec(s0, spec))) { flash(); return; }
    if (!cd.pts.length) {
      // no route clicked: give it two route points between both ends, a third of the way in from each
      const a = cd.starts.map(specPos), b = specPos(spec);
      const ax = a.reduce((t, q) => t + q.x, 0) / a.length, ay = a.reduce((t, q) => t + q.y, 0) / a.length;
      cd.pts.push(...twoRoutePts({ x: ax, y: ay }, b));
      cd.autoRoute = true; // the app's route, squared up once the ends are known (REV-351)
    }
    cd.ends.push(spec);
    if (cd.ends.length === cd.n) { finishCable(); return; }
  }
  emit(); invalidate();
}
function undoCableStep() {
  const cd = state.cableDraft;
  if (!cd) return false;
  if (cd.ends.length) cd.ends.pop(); else if (cd.pts.length) cd.pts.pop(); else if (cd.starts.length) cd.starts.pop();
  if (!cd.starts.length) state.cableDraft = null;
  emit(); invalidate();
  return true;
}
function finishCable() {
  const cd = state.cableDraft;
  state.cableDraft = null;
  const snap = snapshot();
  const starts = cd.starts.map(materialize);
  const ends = cd.ends.map(materialize);
  const cb = addCable(starts, ends, cd.pts.map((q) => ({ ...q })), { shield: state.cableShield });
  shapeNewCable(cb, !cd.autoRoute); // fanned out of each box, square (REV-351)
  cleanupNodes();
  pushUndo(snap);
  selectCable(cb); // a new object is selected once placed
  touch();
}
// Routing a cable ends when its far ends start: a click on a pin, or a right-click / Enter, after
// which clicks on empty canvas place the ends too.
function endCableRoute() {
  const cd = state.cableDraft;
  if (!cd || cd.starts.length < cd.n || cd.ends.length || cd.routeDone) return false;
  cd.routeDone = true;
  emit(); invalidate();
  return true;
}
function setCableN(n) {
  if (state.cableN !== n) state.cableDraft = null;
  state.cableN = n;
  state.wire = null;
  emit(); invalidate();
}
// ----- adding a conductor to a cable -----
// Two phases, one per end: the new conductor is routed out of one end of the cable's band, then out
// of the other. Each phase draws like a wire: a click on empty canvas places a point, a click on a
// connection finishes that end, and Enter, right-click or a double-click leave it loose; Esc throws
// the new conductor away (REV-147). The
// cable itself (its band, its conductors and their loose ends) is no place to connect it; the
// cable's shield ends are. Nothing is added until both ends are done.
function startAddConductor(cb) {
  setTool('conductor');
  state.cond = { cable: cb.id, phase: 1, end: null, pts: [], done: null, at: 0 };
  emit(); invalidate(); updateCursor();
}
const condCable = () => (state.cond ? getCable(state.cond.cable) : null);
const condEndPos = (cb, end) => { const P = cableSpine(cb); return end === 'A' ? P[0] : P[P.length - 1]; };
// The band end this phase routes out of. Until the first click, phase one follows whichever end the
// pointer is nearer.
function condEnd() {
  const cd = state.cond, cb = condCable();
  if (!cd || !cb) return 'A';
  if (cd.end) return cd.end;
  const a = condEndPos(cb, 'A'), b = condEndPos(cb, 'B'), m = state.mouse;
  return Math.hypot(a.x - m.x, a.y - m.y) <= Math.hypot(b.x - m.x, b.y - m.y) ? 'A' : 'B';
}
// What a click there would connect to: a hit, null for empty canvas, or false for the cable itself.
function condHit(w) {
  const cb = condCable();
  if (!cb) return null;
  const h = hitTest(w, 'wire');
  if (h?.t === 'pin') {
    const le = looseEndOf({ c: h.comp.id, p: h.pin });
    if (le && le.wire.cable === cb.id) return false;
  }
  if (h?.t === 'wire' && h.wire.cable === cb.id) return false; // its own conductors
  if (h?.t === 'spin' && h.wire?.cable === cb.id) return false; // and their own shields
  if (h) return h;
  if (hitCableBand(w)?.cable === cb || hitWireSeg(w)?.wire.cable === cb.id) return false;
  return null;
}
function condClick(w) {
  const cd = state.cond, cb = condCable();
  if (!cd || !cb) return;
  const h = condHit(w);
  if (h === false) { flash(); return; }
  const spec = h ? specFromHit(h, w) : null;
  // the second click of a double-click that finished phase one lands on the same spot: ignore it
  if (cd.phase === 2 && !cd.pts.length && spec && sameSpec(spec, cd.done.spec)) return;
  if (!cd.end) cd.end = condEnd();
  if (spec && (spec.ref || spec.split)) { condPhaseDone(spec); return; }
  const P = snapP(w), last = cd.pts.at(-1) || condEndPos(cb, cd.end);
  if (!eqP(last, P)) cd.pts.push(P);
  emit(); invalidate();
}
// End this phase where it is: its last point becomes a loose end. Phase one with nothing placed
// cancels; phase two with nothing placed leaves a short loose end straight out of the band.
function condFinishLoose() {
  const cd = state.cond, cb = condCable();
  if (!cd || !cb) return;
  if (cd.pts.length) { condPhaseDone({ pos: cd.pts.pop() }); return; }
  if (cd.phase === 1) { cancelConductor(); return; }
  if (performance.now() - cd.at < 450) return; // the double-click that finished phase one
  const P = cableSpine(cb), [q, r] = cd.end === 'A' ? [P[0], P[1]] : [P[P.length - 1], P[P.length - 2]];
  let dx = Math.sign(q.x - r.x), dy = Math.sign(q.y - r.y);
  if (!dx && !dy) dx = 1;
  condPhaseDone({ pos: { x: Math.round(q.x + dx * 2), y: Math.round(q.y + dy * 2) } });
}
function condPhaseDone(spec) {
  const cd = state.cond;
  const leg = { end: cd.end || condEnd(), pts: cd.pts, spec };
  if (cd.phase === 1) {
    Object.assign(cd, { done: leg, phase: 2, end: leg.end === 'A' ? 'B' : 'A', pts: [], at: performance.now() });
    emit(); invalidate();
    return;
  }
  commitConductor(cd.done, leg);
}
// A wire spliced in phase one may have gained a bend there: find phase two's segment again.
function resplit(s) {
  if (!s.split) return s;
  const wire = getWire(s.split.wire);
  if (!wire) return { pos: s.pos };
  return { ...s, split: { wire: wire.id, seg: nearestSeg(wirePath(wire), s.pos)?.i ?? 0 } };
}
function commitConductor(l1, l2) {
  const cb = condCable();
  state.cond = null;
  if (!cb) { setTool('select'); return; }
  const snap = snapshot();
  const [A, B] = l1.end === 'A' ? [l1, l2] : [l2, l1];
  const a = materialize(A.spec);
  const b = materialize(resplit(B.spec));
  // a conductor's path: end a, its lead into band end A, the band, its lead out of band end B, end b
  const legA = [...A.pts].reverse(), legB = [...B.pts];
  const ms = cableMembers(cb);
  const ci = ms.reduce((m, w) => Math.max(m, w.ci ?? 0), -1) + 1;
  // the first standard conductor color the cable doesn't use yet
  const free = CABLE_COLORS.find(([c, t]) => !ms.some((w) => w.color === c && (w.tracer || null) === t)) || CABLE_COLORS[ci % CABLE_COLORS.length];
  // a pin's harness color wins over the cable's next standard color
  const pin = pinsWireStyle(a, b);
  const wire = addWire(a, b, [...legA, ...legB], { cable: cb.id, ci, mid: legA.length, color: free[0], tracer: free[1], ...pin });
  cleanupNodes();
  pushUndo(snap);
  setTool('select');
  selectOnly({ t: 'wire', id: wire.id });
  touch();
}
function cancelConductor() {
  const cb = condCable();
  setTool('select');
  if (cb) selectCable(cb);
  emit(); invalidate();
}
// Back: drop the last point; at the start of phase two, return to phase one as it was.
function condBack() {
  const cd = state.cond;
  if (!cd) { setTool('select'); return; }
  if (cd.pts.length) cd.pts.pop();
  else if (cd.phase === 2) {
    const l = cd.done;
    // a loose end was phase one's last point: it comes back as a point
    Object.assign(cd, { phase: 1, end: l.end, pts: [...l.pts, ...(l.spec.ref || l.spec.split ? [] : [l.spec.pos])], done: null });
  } else { cancelConductor(); return; }
  emit(); invalidate();
}

// ----- moving -----
// What a move takes along: the selected parts, everything joined to them pin to pin (unless `solo`,
// Ctrl-drag, which moves just the selection), and the bend points of wires between moving parts.
// A plain move also brings, for a wire with just one end on a moving part, its node nearest that
// part, and for a cable its end on that side, so wires squared up to the pins stay square (REV-6);
// see nearestNodes. `noNodes` (Shift-drag, REV-93) leaves those nodes where they are.
function collectMovable(solo = false, noNodes = false) {
  const comps = [], compIds = new Set(), pts = new Map();
  const picked = [];
  for (const it of selItems()) {
    const c = (it.t === 'comp' || it.t === 'bpin') && getComp(it.id);
    if (c && !picked.includes(c)) picked.push(c);
  }
  // REV-403: a locked part stays put, and so does a part joined pin to pin with one (moving it
  // would pull the two apart)
  const lockedLeft = picked.filter(isLocked).length;
  const free = picked.filter((c) => !isLocked(c) && (solo || ![...attachedCluster([c])].some(isLocked)));
  picked.length = 0; picked.push(...free);
  for (const c of solo ? picked : attachedCluster(picked)) { comps.push({ c, x: c.x, y: c.y }); compIds.add(c.id); }
  // (`ax`: the point moves one way only, to keep its wire square, REV-322; a full move wins)
  const add = (key, arr, i, ax) => { if (ax && pts.has(key)) return; pts.set(key, { arr, i, x: arr[i].x, y: arr[i].y, ...(ax ? { ax } : {}) }); };
  const endsMove = (w) => compIds.has(w.a.c) && compIds.has(w.b.c);
  for (const wire of state.doc.wires) {
    if (isWireSel(wire) || endsMove(wire)) wire.pts.forEach((_, i) => add(`p${wire.id}:${i}`, wire.pts, i));
  }
  // a cable's route moves when all its conductors are selected, or everything they connect to moves
  for (const cb of state.doc.cables) {
    const ms = cableMembers(cb);
    const all = ms.length && (isCableSel(cb) || ms.every(endsMove));
    if (all) cb.pts.forEach((_, i) => add(`q${cb.id}:${i}`, cb.pts, i));
  }
  const nodes = selItems().filter((it) => it.t === 'cp' || it.t === 'tp');
  for (const it of nodes) {
    if (it.t === 'cp') { const wire = getWire(it.id); if (wire && wire.pts[it.i]) add(`p${wire.id}:${it.i}`, wire.pts, it.i); }
    if (it.t === 'tp') { const cb = getCable(it.id); if (cb && cb.pts[it.i]) add(`q${cb.id}:${it.i}`, cb.pts, it.i); }
  }
  // one node moved on its own (not several): the nodes next to it that line up with it come along
  // on their line (REV-353); not with Shift
  if (nodes.length === 1 && !noNodes) {
    const it = nodes[0], o = it.t === 'cp' ? getWire(it.id) : getCable(it.id);
    if (o?.pts[it.i]) for (const n of alignedNext(o.pts, it.i, it.t === 'cp' ? o : null)) add(`${it.t === 'cp' ? 'p' : 'q'}${o.id}:${n.i}`, o.pts, n.i, n.ax);
  }
  const take = (c) => { if (c && !isLocked(c) && !compIds.has(c.id)) { comps.push({ c, x: c.x, y: c.y }); compIds.add(c.id); } };
  // the wires the move reshapes, with the bends that already did nothing (REV-322: tidyMoved)
  const before = new Map();
  for (const w of state.doc.wires) if (w.pts.length && (compIds.has(w.a.c) || compIds.has(w.b.c))) before.set(w, idleBends(w));
  if (!solo && !noNodes) nearestNodes(compIds, endsMove, add, take);
  for (const o of [...comps]) {
    const w = o.c.host && getWire(o.c.host), i = w ? w.pts.findIndex((p) => p.splice === o.c.id) : -1;
    if (i >= 0) add(`p${w.id}:${i}`, w.pts, i);
  }
  // splices on moving points come along; then (unless `solo`) so does every wire whose ends now
  // both move, such as a branch from the part to a splice on another wire's nearest node, with any
  // splices on it in turn
  for (let again = true; again;) {
    again = false;
    for (const o of [...pts.values()]) {
      const s = o.arr[o.i].splice && getComp(o.arr[o.i].splice);
      if (s && !compIds.has(s.id)) { comps.push({ c: s, x: s.x, y: s.y }); compIds.add(s.id); again = !solo; }
    }
    if (!again) break;
    for (const wire of state.doc.wires) if (endsMove(wire)) wire.pts.forEach((_, i) => { if (!pts.has(`p${wire.id}:${i}`)) add(`p${wire.id}:${i}`, wire.pts, i); });
  }
  return { comps, pts: [...pts.values()], before, lockedLeft };
}
// After a move (REV-322): the bends it left doing nothing on the wires it reshaped go. True if any did.
function tidyMoved(m) {
  let any = false;
  for (const [w, was] of m?.before || []) if (state.doc.wires.includes(w) && tidyBends(w, was)) any = true;
  return any;
}
// REV-6: moving a part (an LRU, or any other part) takes along, for each wire with one end on it, the
// end (it's on the pin) and the wire's node nearest the part, so a wire squared up to the pin stays
// square; nodes further out stay put. A cable conductor's nearest node is its lead's first bend, and
// the cable's end on that side comes too, once every part its conductors meet there moves. Splices
// and loose ends are wire, not parts: moving one of them doesn't do this.
// REV-353: a cable's band bends in line with a moving end come along on their line. REV-356: the
// wires on a moving cable end's shield take their nearest node along, as a pin's wires do. REV-357:
// a ground whose only wire is on a moving LRU or inline connector pin, or a moving shield end, comes
// along, wire and all.
function nearestNodes(compIds, endsMove, add, take = () => {}) {
  const isPart = (c) => c && !c.auto && c.host == null && kindOf(c) !== 'node';
  const onPart = (r) => !isShieldPin(r) && isPart(getComp(r.c));
  const moves = (r) => onPart(r) && compIds.has(r.c);
  const allPts = (wire) => wire.pts.forEach((_, i) => add(`p${wire.id}:${i}`, wire.pts, i));
  // the cables' ends that move, and their shield ends
  const shields = new Set();
  for (const cb of state.doc.cables) {
    const ms = cableMembers(cb), last = cb.pts.length - 1;
    for (const [end, i] of [['a', 0], ['b', last]]) {
      const on = ms.filter((w) => onPart(w[end]));
      if (!on.length || !on.every((w) => moves(w[end]))) continue;
      add(`q${cb.id}:${i}`, cb.pts, i);
      for (const [j, ax] of squareFollow(cb.pts, i, i ? -1 : 1)) { if (j === 0 || j === last) break; add(`q${cb.id}:${j}`, cb.pts, j, ax); }
      shields.add(`${cb.id}:shield:${end === 'a' ? 'A' : 'B'}`);
    }
  }
  const shieldMoves = (r) => isShieldPin(r) && shields.has(`${r.c}:${r.p}`);
  // the grounds that come along (REV-357, REV-359): one wired to a moving shield end, whatever else
  // is wired to it, or one whose only wire is on a moving LRU or inline connector pin. Each of its
  // wires moves whole when its other end moves too, else bends where it meets the ground.
  const done = new Set();
  for (const g of state.doc.comps) {
    if (kindOf(g) !== 'ground' || g.host != null || compIds.has(g.id)) continue;
    const gw = groundWires(g).filter((o) => o.w.cable == null);
    const goes = gw.some((o) => shieldMoves(o.w[o.far])) || (gw.length === 1 && moves(gw[0].w[gw[0].far]) && isBoxPin(gw[0].w[gw[0].far]));
    if (!goes) continue;
    take(g);
    for (const o of gw) {
      done.add(o.w);
      if (isWireSel(o.w)) continue;
      const r = o.w[o.far];
      if (shieldMoves(r) || compIds.has(r.c)) { allPts(o.w); continue; }
      if (!o.w.pts.length) continue;
      const i = o.s === 'a' ? 0 : o.w.pts.length - 1;
      add(`p${o.w.id}:${i}`, o.w.pts, i);
      for (const [j, ax] of squareFollow(o.w.pts, i, o.s === 'a' ? 1 : -1)) add(`p${o.w.id}:${j}`, o.w.pts, j, ax);
    }
  }
  for (const wire of state.doc.wires) {
    if (isWireSel(wire) || endsMove(wire) || done.has(wire)) continue;
    if (!wire.pts.length) continue;
    if (shieldMoves(wire.a) && shieldMoves(wire.b)) { allPts(wire); continue; } // shield to shield, both moving
    const n = wire.pts.length - 1;
    if (shieldMoves(wire.a)) { add(`p${wire.id}:0`, wire.pts, 0); for (const [j, ax] of squareFollow(wire.pts, 0, 1)) add(`p${wire.id}:${j}`, wire.pts, j, ax); }
    if (shieldMoves(wire.b)) { add(`p${wire.id}:${n}`, wire.pts, n); for (const [j, ax] of squareFollow(wire.pts, n, -1)) add(`p${wire.id}:${j}`, wire.pts, j, ax); }
    const L = condLayout(wire), mid = L ? legSplit(wire) : null, last = wire.pts.length - 1;
    if (L) { // a conductor: its whole lead, pin to cable (REV-254)
      if (moves(wire.a)) for (let i = 0; i < mid; i++) add(`p${wire.id}:${i}`, wire.pts, i);
      if (moves(wire.b)) for (let i = Math.max(mid, 0); i <= last; i++) add(`p${wire.id}:${i}`, wire.pts, i);
      continue;
    }
    // the nearest node moves with the part, and the move carries on as far as keeps the wire square
    // (REV-322)
    if (moves(wire.a)) { add(`p${wire.id}:0`, wire.pts, 0); for (const [j, ax] of squareFollow(wire.pts, 0, 1)) { if (moves(wire.b) && j >= last) break; add(`p${wire.id}:${j}`, wire.pts, j, ax); } }
    if (moves(wire.b)) { add(`p${wire.id}:${last}`, wire.pts, last); for (const [j, ax] of squareFollow(wire.pts, last, -1)) { if (moves(wire.a) && j <= 0) break; add(`p${wire.id}:${j}`, wire.pts, j, ax); } }
  }
}
// An LRU's or inline connector's pin (REV-357).
const isBoxPin = (r) => !isShieldPin(r) && Array.isArray(getComp(r.c)?.pins) && kindOf(getComp(r.c)) === 'box';
// The nodes next to pts[i] that line up with it, level or upright, each with the one way it moves to
// keep its line (REV-290, REV-353): [{ i, ax }]. On a conductor (w), only on the same lead.
function alignedNext(pts, i, w = null) {
  const p = pts[i], leg = w && w.cable != null ? legSplit(w) : null, out = [];
  for (const j of [i - 1, i + 1]) {
    const q = pts[j];
    if (!q || (leg != null && (j < leg) !== (i < leg)) || (q.x !== p.x && q.y !== p.y)) continue;
    if (isRefPt(p) && isRefPt(q)) continue; // a split's two ends are separate pieces (REV-414)
    out.push({ i: j, ax: q.x === p.x && q.y === p.y ? null : q.y === p.y ? 'y' : 'x' });
  }
  return out;
}
// The wire end nearest w (within reach), on any wire: selected wires first. { wire, end } or null.
function hitAnyWireEnd(w) {
  let best = null;
  for (const wire of state.doc.wires) {
    for (const end of ['a', 'b']) {
      const p = wireEndSpot(wire, end), d = p && dist(p, w);
      if (d == null || d > 0.35) continue;
      const score = d - (isWireSel(wire) ? 1 : 0);
      if (!best || score < best.score) best = { wire, end, score };
    }
  }
  return best;
}
// Ready a plain wire to move as a whole: each end comes off what it's on (an end that's already a
// loose end of this wire just comes along). Ends that `keep` matches stay on. Returns the move:
// its end points, bends and splices.
function freeWire(wire, keep = () => false) {
  const comps = [];
  for (const end of ['a', 'b']) {
    if (keep(wire[end])) continue;
    const le = looseEndOf(wire[end]);
    let node = le && le.wire === wire ? getComp(wire[end].c) : null;
    if (!node) {
      const P = snapP(pinWorld(wire[end]));
      node = addComp('N', P.x, P.y, { auto: true });
      wire[end] = { c: node.id, p: '1' };
    }
    comps.push({ c: node, x: node.x, y: node.y });
  }
  cleanupNodes();
  const pts = wire.pts.map((p, i) => ({ arr: wire.pts, i, x: p.x, y: p.y }));
  for (const p of wire.pts) {
    const s = p.splice && getComp(p.splice);
    if (s) comps.push({ c: s, x: s.x, y: s.y });
  }
  return { comps, pts };
}
// Ready a whole cable to move: its route, and every conductor with its ends off what they're on
// (a conductor's end on the cable's own shield stays). Wires from elsewhere on its shield ends come
// off, their ends left loose where the shield was.
// `keepWire(w)`: a wire on its shield that stays on (it moves with the selection); `keep(r)`: a
// conductor's end that stays on (REV-210).
function freeCable(cb, keepWire = () => false, keep = () => false) {
  const members = new Set(cableMembers(cb));
  loosenRefs((r, w) => r.c === cb.id && !members.has(w) && !keepWire(w));
  const m = { comps: [], pts: cb.pts.map((p, i) => ({ arr: cb.pts, i, x: p.x, y: p.y })) };
  for (const w of members) {
    const f = freeWire(w, (r) => r.c === cb.id || keep(r));
    m.comps.push(...f.comps); m.pts.push(...f.pts);
  }
  return m;
}
// Ctrl-drag and Ctrl+arrows: the selection moves alone and comes off everything outside it. A part
// leaves the ends of its wires and cables behind, loose, where its pins were, and parts attached to
// it pin to pin stay put; a selected wire or cable takes its own ends off what they're on and moves
// whole. A connection inside the selection holds (REV-210): a selected wire's end on a selected
// part, on a selected cable's shield, or on a junction only selected wires meet at stays on, and a
// wire between two things that move comes along whole. Returns the move.
function detachSelection() {
  // a selected splice comes off the wire it sits on (LRU-103 for every kind of object): that wire
  // keeps its route, and the splice takes its own branch wires along as a free junction
  for (const s of selectedComps().filter((c) => c.host != null)) {
    const w = getWire(s.host), i = w ? w.pts.findIndex((p) => p.splice === s.id) : -1;
    if (i >= 0) {
      delete w.pts[i].splice;
      const path = wirePath(w), j = ptPathIndex(w, i), [a, p, b] = [path[j - 1], path[j], path[j + 1]];
      if (a && b && (b.x - a.x) * (p.y - a.y) === (b.y - a.y) * (p.x - a.x)) removeCp(w, i);
    }
    delete s.host;
  }
  const ids = new Set(selectedComps().filter((c) => !c.auto && !c.host && !isLocked(c)).map((c) => c.id)); // (a locked part stays on: REV-403)
  // what moves whole: a selected plain wire, or a conductor of a wholly selected cable
  const wMoves = (w) => (w.cable == null ? isWireSel(w) : !!getCable(w.cable) && isCableSel(getCable(w.cable)));
  const wiresAt = (id) => state.doc.wires.filter((w) => w.a.c === id || w.b.c === id);
  const keptNodes = new Set();
  // is this end on something in the selection?
  const inSel = (r) => {
    if (isShieldPin(r)) { const cb = getCable(r.c), w = !cb && getWire(r.c); return cb ? isCableSel(cb) : !!w && wMoves(w); }
    if (ids.has(r.c)) return true;
    const c = getComp(r.c);
    if (c && kindOf(c) === 'node' && !c.host) {
      const ws = wiresAt(c.id);
      if (ws.length > 1 && ws.every(wMoves)) { keptNodes.add(c); return true; }
    }
    return false;
  };
  // a wire that isn't selected but runs between two things in the selection comes along whole
  const carried = state.doc.wires.filter((w) => !wMoves(w) && inSel(w.a) && inSel(w.b));
  const carriedSet = new Set(carried);
  if (ids.size) loosenRefs((r, w) => ids.has(r.c) && !wMoves(w) && !carriedSet.has(w));
  const extra = [], cabs = new Set();
  for (const w of selectedWires()) {
    if (w.cable == null) { extra.push(freeWire(w, inSel)); continue; }
    const cb = getCable(w.cable);
    if (cb && isCableSel(cb) && !cabs.has(cb)) { cabs.add(cb); extra.push(freeCable(cb, (x) => wMoves(x) || carriedSet.has(x), inSel)); }
  }
  for (const w of carried) extra.push({ comps: [], pts: w.pts.map((p, i) => ({ arr: w.pts, i, x: p.x, y: p.y })) });
  extra.push({ comps: [...keptNodes].map((c) => ({ c, x: c.x, y: c.y })), pts: [] });
  const m = collectMovable(true);
  for (const e of extra) {
    for (const o of e.comps) if (!m.comps.some((q) => q.c === o.c)) m.comps.push(o);
    for (const o of e.pts) if (!m.pts.some((q) => q.arr === o.arr && q.i === o.i)) m.pts.push(o);
  }
  return m;
}
// (o.ax: 'y' moves it up and down only, 'x' sideways only, REV-290)
function applyMove(m, dx, dy) {
  const mx = (o) => (o.ax === 'y' ? 0 : dx), my = (o) => (o.ax === 'x' ? 0 : dy);
  for (const o of m.comps) { o.c.x = o.x + mx(o); o.c.y = o.y + my(o); }
  for (const o of m.pts) o.arr[o.i] = { ...o.arr[o.i], x: o.x + mx(o), y: o.y + my(o) };
}
// The arrow keys: one grid step. mode 'detach' (Ctrl) moves the selection alone, off everything;
// 'nonodes' (Shift) moves it without the nearest wire and cable nodes (REV-93).
// ---------- layer order (REV-30) ----------
// Bring to front, bring forward, send backward, send to back: the selection moves within its own
// list (parts among parts, wires among wires, cables among cables; wires are always above parts). What
// is later in a list is drawn on top and hit first. One undo step; nothing if nothing moves.
function restack(arr, isSel, how) {
  const out = arr.slice();
  if (how === 'front') return [...out.filter((x) => !isSel(x)), ...out.filter(isSel)];
  if (how === 'back') return [...out.filter(isSel), ...out.filter((x) => !isSel(x))];
  if (how === 'forward') {
    for (let i = out.length - 2; i >= 0; i--) if (isSel(out[i]) && !isSel(out[i + 1])) [out[i], out[i + 1]] = [out[i + 1], out[i]];
  } else {
    for (let i = 1; i < out.length; i++) if (isSel(out[i]) && !isSel(out[i - 1])) [out[i], out[i - 1]] = [out[i - 1], out[i]];
  }
  return out;
}
function reorderSel(how) {
  if (typeof vw !== 'undefined' && vw.id) { if (typeof viewHint === 'function') viewHint('Layer order is set on the Master tab.'); return; }
  const comps = new Set(selectedComps()), wires = new Set(selectedWires());
  const cables = new Set([...wires].filter((w) => w.cable != null).map((w) => getCable(w.cable)).filter(Boolean));
  if (!comps.size && !wires.size) { flash(); return; }
  const doc = state.doc;
  const next = { comps: restack(doc.comps, (c) => comps.has(c), how), wires: restack(doc.wires, (w) => wires.has(w), how), cables: restack(doc.cables, (c) => cables.has(c), how) };
  if (['comps', 'wires', 'cables'].every((k) => next[k].every((x, i) => x === doc[k][i]))) return;
  change(() => { doc.comps = next.comps; doc.wires = next.wires; doc.cables = next.cables; reindex(); });
  emit(); invalidate();
}
function nudge(dx, dy, mode = null) {
  if (!state.sel.size) return;
  if (mode === 'detach' && viewOn()) mode = null; // nothing comes off anything in a view (REV-286)
  const snap = snapshot(), j0 = viewJoinsAt();
  const m = mode === 'detach' ? detachSelection() : collectMovable(false, mode === 'nonodes');
  if (!m.comps.length && !m.pts.length) { revertTo(snap); if (m.lockedLeft) lockNotice(); return; }
  // REV-383: only note flags: half a grid step
  if (!m.pts.length && m.comps.every((o) => isFlag(o.c))) { dx /= 2; dy /= 2; }
  applyMove(m, dx, dy);
  if (!viewJoinsOk(j0)) { revertTo(snap); viewRefuse(); return; }
  tidyMoved(m);
  cleanupNodes();
  pushUndo(snap);
  if (mode === 'nonodes') state.routeFree = true; // a Shift-move: nothing re-routed (REV-352)
  touch();
}

// ----- edit operations -----
// Rotate or mirror: the part being placed, else the selected parts that can turn.
function transformSel(fn, mirror = false) {
  if (state.tool === 'place') { if (!(mirror && resolveSeq(state.place.seq)?.kind === 'text')) fn(state.place); invalidate(); emit(); return; }
  // one part at a time: turning several, each about its own centre, rarely makes sense (REV-134)
  if (inspItems().length > 1) { if (typeof flash === 'function') flash(); return; }
  // a text label turns but is never mirrored: it would read backwards (REV-105)
  // an LRU doesn't turn, but mirrors: its pins swap sides where it stands (REV-405, boxUpright)
  const turnable = selectedComps().filter((c) => (symbolFor(c).rotatable || (mirror && lruMirrors(c))) && !(mirror && kindOf(c) === 'text'));
  const ids = turnable.filter((c) => !isLocked(c)).map((c) => c.id); // (a locked part doesn't turn: REV-403)
  if (!ids.length) { if (turnable.length) lockNotice(); return; }
  if (viewOn()) { // not if it would take apart parts the master joins (REV-286)
    const snap = snapshot(), j0 = viewJoinsAt();
    ids.forEach((id) => fn(getComp(id))); reindex();
    const ok = viewJoinsOk(j0);
    revertTo(snap); // (a fresh copy of the drawing: the parts are looked up again below, REV-288)
    if (!ok) { viewRefuse(); return; }
  }
  change(() => ids.forEach((id) => fn(getComp(id))));
}
const rotateSel = (dir = 1) => transformSel((c) => { c.rot = ((c.rot || 0) + dir + 4) % 4; });
const lruMirrors = (c) => kindOf(c) === 'box' && !c.mate;
// an LRU's label on its left or right swaps too, as a mirrored part's does (REV-373): boxUpright
// takes the mirror off at once, so the label's side is swapped here
const mirrorSel = () => transformSel((c) => { if (lruMirrors(c) && (c.labelPos === 'E' || c.labelPos === 'W')) c.labelPos = c.labelPos === 'E' ? 'W' : 'E'; c.mir = !c.mir; }, true);
// Duplicate (Ctrl D, REV-114): copies of the selected parts, wires and cables, two grid steps down
// and right, selected in their place. Wires between copied parts come along (with the splices and
// free points they need); a wire to a part left behind doesn't. A cable comes along only with all
// its conductors; a conductor copied without its cable is a plain wire. One undo step.
const DUP_STEP = 2;
function duplicateSel() {
  if (state.tool !== 'select' || state.drag || state.dup) return;
  if (viewRefuse('Parts and wires are added on the Master tab: a view shows the master and arranges it.')) return;
  const doc = state.doc, comps = new Set(selectedComps().filter((c) => !isFreePoint(c) && !c.edit));
  const wireIds = new Set(selectedWires().map((w) => w.id));
  // wires selected themselves are copied even when what they connect to isn't (REV-344): their
  // copies' ends that were on a part left behind come loose, on free points of their own
  const own = new Set(wireIds), loose = (w, r) => own.has(w.id) && !!pinWorld(r);
  const isAuto = (c) => !!c && !!c.auto && kindOf(c) === 'node';
  // a wire's end: a part being copied (true), an automatic point it can bring (the comp), or neither
  const endOk = (r) => (isShieldPin(r) ? true : comps.has(getComp(r.c)) || isAuto(getComp(r.c)));
  for (const w of doc.wires) {
    const ends = [w.a, w.b].filter((r) => !isShieldPin(r)).map((r) => getComp(r.c));
    if (ends.length && ends.every((c) => comps.has(c))) wireIds.add(w.id);
  }
  // automatic points: free ends and splices of the copied wires; then wires through them, settled
  for (let more = true; more;) {
    more = false;
    for (const w of doc.wires) {
      if (!wireIds.has(w.id)) continue;
      if (![w.a, w.b].every((r) => endOk(r) || loose(w, r))) { wireIds.delete(w.id); more = true; continue; }
      for (const r of [w.a, w.b]) { const c = !isShieldPin(r) && getComp(r.c); if (c && !comps.has(c) && isAuto(c)) { comps.add(c); more = true; } }
    }
    // a shield end on something not copied: that wire stays behind
    for (const w of doc.wires) {
      if (wireIds.has(w.id) && !own.has(w.id) && [w.a, w.b].some((r) => isShieldPin(r) && !wireIds.has(r.c) && !doc.cables.some((cb) => cb.id === r.c && cableMembers(cb).every((m) => wireIds.has(m.id))))) { wireIds.delete(w.id); more = true; }
    }
    // an automatic point none of the copied wires uses stays behind
    for (const c of [...comps]) if (isAuto(c) && !doc.wires.some((w) => wireIds.has(w.id) && (w.a.c === c.id || w.b.c === c.id))) { comps.delete(c); more = true; }
  }
  if (!comps.size && !wireIds.size) { flash(); return; }
  const snap = snapshot(), ids = new Map(), nid = (old) => { if (!ids.has(old)) ids.set(old, uid()); return ids.get(old); };
  const cables = doc.cables.filter((cb) => { const m = cableMembers(cb); return m.length && m.every((w) => wireIds.has(w.id)); });
  const cableIds = new Set(cables.map((cb) => cb.id));
  const shift = (p) => ({ ...p, x: p.x + DUP_STEP, y: p.y + DUP_STEP });
  const made = { comps: [], wires: [] };
  for (const c of doc.comps.filter((o) => comps.has(o))) {
    const n = JSON.parse(JSON.stringify(c));
    n.id = nid(c.id); n.x += DUP_STEP; n.y += DUP_STEP;
    delete n.locked; // a copy starts unlocked (REV-403)
    if (n.host != null) { if (wireIds.has(n.host)) n.host = nid(n.host); else delete n.host; }
    made.comps.push(n);
  }
  for (const cb of cables) doc.cables.push({ ...JSON.parse(JSON.stringify(cb)), id: nid(cb.id), pts: cb.pts.map(shift) });
  // an end on something copied goes to its copy; one on a part left behind gets a free point where
  // the end was, moved with the copies (REV-344), a shield left behind as much as a part
  const freed = [];
  const ref = (r) => {
    if (isShieldPin(r) ? wireIds.has(r.c) || cableIds.has(r.c) : comps.has(getComp(r.c))) return { ...r, c: nid(r.c) };
    const P = shift(pinWorld(r)), n = { id: uid(), seq: 'N', x: P.x, y: P.y, rot: 0, mir: false, label: '', pinLabels: {}, auto: true };
    freed.push(n);
    return { c: n.id, p: '1' };
  };
  for (const w of doc.wires.filter((o) => wireIds.has(o.id))) {
    const n = JSON.parse(JSON.stringify(w));
    n.id = nid(w.id); n.a = ref(w.a); n.b = ref(w.b);
    n.pts = n.pts.map((p) => { const q = shift(p); if (q.splice != null) { if (comps.has(getComp(q.splice))) q.splice = nid(q.splice); else delete q.splice; } return q; });
    if (n.cable != null) { if (cableIds.has(n.cable)) n.cable = nid(n.cable); else { delete n.cable; delete n.ci; } }
    made.wires.push(n);
  }
  notesDup(made.comps);
  made.comps.push(...freed);
  doc.comps.push(...made.comps); doc.wires.push(...made.wires);
  reindex();
  const preSel = new Map(state.sel);
  state.sel.clear();
  for (const c of made.comps) if (!isFreePoint(c)) state.sel.set(`c${c.id}`, { t: 'comp', id: c.id });
  for (const w of made.wires) state.sel.set(`w${w.id}`, { t: 'wire', id: w.id });
  // the copies follow the mouse until a click places them; a right-click or Esc takes them away
  // again, leaving no undo step (REV-128)
  const newCables = doc.cables.slice(-cables.length || doc.cables.length);
  state.dup = {
    snap, preSel, start: state.mouse?.inside ? snapP(state.mouse) : null,
    comps: made.comps.map((c) => ({ c, x: c.x, y: c.y })),
    wires: made.wires.map((w) => ({ w, pts: w.pts.map((p) => ({ x: p.x, y: p.y })) })),
    cables: cables.length ? newCables.map((cb) => ({ cb, pts: cb.pts.map((p) => ({ x: p.x, y: p.y })) })) : [],
  };
  touch(); emit(); invalidate(); updateCursor();
}
// Move the copies with the mouse, a grid step at a time.
function moveDup(w) {
  const d = state.dup, P = snapP(w);
  if (!d.start) d.start = P;
  const dx = P.x - d.start.x, dy = P.y - d.start.y;
  if (d.dx === dx && d.dy === dy) return;
  d.dx = dx; d.dy = dy;
  for (const o of d.comps) { o.c.x = o.x + dx; o.c.y = o.y + dy; }
  for (const o of d.wires) o.pts.forEach((p, i) => { o.w.pts[i].x = p.x + dx; o.w.pts[i].y = p.y + dy; });
  for (const o of d.cables) o.pts.forEach((p, i) => { o.cb.pts[i].x = p.x + dx; o.cb.pts[i].y = p.y + dy; });
  touch(); invalidate();
}
function placeDup() {
  const d = state.dup;
  state.dup = null;
  pushUndo(d.snap);
  touch(); emit(); invalidate(); updateCursor();
}
function cancelDup() {
  const d = state.dup;
  state.dup = null;
  revertTo(d.snap);
  state.sel = d.preSel;
  touch(); emit(); invalidate(); updateCursor();
}

// Put the caret in the selected text label's text field, its text selected, ready to type over.
// It's done at once (the inspector drawn now if it isn't yet), so a key typed straight after placing
// a label goes into its text, not to the canvas (REV-130).
function focusLabelText(bind = 'ctext') {
  const go = () => {
    const f = document.querySelector(`#inspector .tok-field[data-bind="${bind}"]`);
    if (!f) return false;
    f.focus();
    const r = document.createRange(); r.selectNodeContents(f);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    return true;
  };
  if (typeof refreshInspector === 'function') { inspSig = ''; refreshInspector(); }
  if (!go()) requestAnimationFrame(go);
}
// Remove the picked pins of the selected box, as their − buttons do (see removePins).
function deletePickedPins() {
  const pk = boxPicks();
  if (!pk) return false;
  removePinsUndoable(pk.comp, pk.pins);
  return true;
}
// Clear bends (REV-284): every bend point of the selected wires and conductors goes, as one undo
// step; a selected cable (or a shielded wire's) keeps only the two route points at its ends, and its
// conductors lose their lead bends. Returns false when no wire is selected, null when there was
// nothing to clear.
// Tidy route (REV-352): the selected wires, and the cables of selected conductors, laid out square
// afresh, as new ones are; one undo step. Returns false when no wire is selected.
function tidyRoutes(items = selItems()) {
  const ws = items.filter((it) => it.t === 'wire').map((it) => getWire(it.id)).filter(Boolean);
  if (!ws.length) return false;
  change(() => {
    const cbs = new Set();
    for (const w of ws) { if (w.cable != null) cbs.add(getCable(w.cable)); else if (!w.pts.some((p) => p.splice || isRefPt(p))) rerouteWire(w); }
    for (const cb of cbs) if (cb && !cb.pts.some(isRefPt)) rerouteCable(cb);
  });
  return true;
}
// After a leader's bend or end is dropped (REV-397): a bend on its neighbour, on the end, or in line
// between its neighbours does nothing and goes.
function tidyLeader(c) {
  const L = c.leader;
  if (!L?.pts?.length) return;
  const eq = (a, b) => a.dx === b.dx && a.dy === b.dy;
  let pts = L.pts.filter((p, i, a) => !(i && eq(p, a[i - 1])));
  while (pts.length && eq(pts[pts.length - 1], L)) pts.pop();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1] || L;
    const cross = (p.dx - a.dx) * (b.dy - a.dy) - (p.dy - a.dy) * (b.dx - a.dx);
    const dot = (p.dx - a.dx) * (b.dx - p.dx) + (p.dy - a.dy) * (b.dy - p.dy);
    if (Math.abs(cross) < 1e-9 && dot >= 0) { pts.splice(i, 1); i--; }
  }
  if (pts.length === L.pts.length) return;
  if (pts.length) L.pts = pts; else delete L.pts;
  touch();
}
function clearBends(items = selItems()) {
  const ws = items.filter((it) => it.t === 'wire').map((it) => getWire(it.id)).filter(Boolean);
  // a text label's leader bends go too (REV-397)
  const ts = items.filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter((c) => c && kindOf(c) === 'text' && c.leader);
  if (!ws.length && ts.length) {
    if (!ts.some((c) => c.leader.pts?.length)) return null;
    change(() => ts.forEach((c) => delete c.leader.pts));
    return true;
  }
  if (!ws.length) return false;
  const cables = new Set();
  for (const w of ws) { const cb = getCable(w.cable); if (cb && (isSolo(cb) || isCableSel(cb))) cables.add(cb); }
  if (!ws.some((w) => w.pts?.length) && ![...cables].some((cb) => cb.pts.length > MIN_ROUTE_PTS)) return null;
  change(() => {
    // one stretch left, so one label: the copies go (REV-314). A split stays (REV-326): its ends are
    // all that's left, and the label shows on both pieces again
    for (const w of ws) {
      const mid = legSplit(w);
      if (w.mid != null) w.mid = w.pts.slice(0, mid).filter(isRefPt).length;
      w.pts = w.pts.filter(isRefPt);
      if (w.labelSeg) w.labelSeg = 0;
      delete w.labelCopies;
      for (const co of wireCallouts(w)) { const ia = ptPathIndex(w, co.i); respot(w, false, [], ia - 1, [ia - 1, ia + 1]); }
    }
    for (const cb of cables) {
      if (cb.pts.length > MIN_ROUTE_PTS) { cb.pts = [cb.pts[0], ...cb.pts.slice(1, -1).filter(isRefPt), cb.pts[cb.pts.length - 1]]; delete cb.labelCopies; }
      if (cb.labelSeg) cb.labelSeg = 0;
      if (cableCallout(cb) >= 0) respot(cb, true, [], 0, [0, 2]);
    }
  });
  return true;
}
// Lock or unlock (REV-403): the parts in the selection that can lock (a pick of pins counts as its
// part). If any is unlocked they all lock, else they all unlock. One undo step.
function lockTargets() {
  const out = [];
  for (const it of selItems()) {
    if (it.t !== 'comp' && it.t !== 'bpin') continue;
    const c = getComp(it.id);
    if (canLock(c) && !out.includes(c)) out.push(c);
  }
  return out;
}
function toggleLockSel() {
  const cs = lockTargets();
  if (!cs.length) { if (typeof flash === 'function') flash(); return; }
  const on = cs.some((c) => !isLocked(c)), ids = cs.map((c) => c.id);
  // a challenge's own parts stay locked (REV-418)
  if (!on && typeof chalKeepsLocked === 'function' && cs.some(chalKeepsLocked)) { lockNotice('This challenge keeps its given parts locked.'); return; }
  change(() => ids.forEach((id) => { const c = getComp(id); if (on) c.locked = true; else delete c.locked; }));
}
// Put a switch in a position, or step it to the next one (REV-421): one undo step. A locked one stays.
function flipSwitch(c, i) {
  if (!switchPositions(c)) return false;
  if (isLocked(c)) { lockNotice(); return true; }
  change(() => setSwitchPos(c, i));
  return true;
}
// Change a placed switch or push button to another type of its family (REV-424): its poles, double
// throw, normally closed. Wires and pin names go to the same contact on the same pole. A change that
// would leave a wire on a contact the new type doesn't have is refused, saying which; so is one in a
// view (parts change on the Master tab) or on a locked part.
function retypeSwitch(c, seq) {
  const to = resolveSeq(seq), from = resolveSeq(c.seq);
  if (!to || !from || to.kind !== from.kind || seq === c.seq) return;
  if (isLocked(c)) { lockNotice(); return; }
  if (viewOn()) { notify('Parts are changed on the Master tab.'); return; }
  const ids = new Set(symbolFor({ ...c, seq }).pins.map((p) => p.id)), map = new Map(), lost = [];
  for (const p of symbolFor(c).pins) {
    const n = switchPinFor(p.id, from.params, to.params, ids);
    if (n) map.set(p.id, n);
    else if (state.doc.wires.some((w) => (w.a.c === c.id && w.a.p === p.id) || (w.b.c === c.id && w.b.p === p.id))) lost.push(p.id);
  }
  if (lost.length) {
    const what = [...new Set(lost.map((id) => switchContactName(id, from.params, to.params)))].join(', ');
    const type = to.name.replace(/^Push button, /, '').replace(/ switch$/, '');
    notify(`Take the wires off ${what} first: a${/^S/.test(type) ? 'n' : ''} ${type} ${to.kind === 'push' ? 'push button' : 'switch'} has no ${/pole/.test(what) ? 'such pole' : 'such contact'}.`);
    return;
  }
  change(() => {
    for (const w of state.doc.wires) for (const r of [w.a, w.b]) if (r.c === c.id && map.has(r.p)) r.p = map.get(r.p);
    if (c.pinLabels) c.pinLabels = Object.fromEntries(Object.entries(c.pinLabels).filter(([k]) => map.has(k)).map(([k, v]) => [map.get(k), v]));
    c.seq = seq;
    if (c.pos && c.pos >= switchPositions(c).length) delete c.pos;
  });
}
function deleteSelection() {
  // in a view nothing is deleted from the master (REV-286): Delete takes the selection out of the
  // view instead (REV-346). Picked pins are hidden in the view, with their wires, as Hide does;
  // parts and wires are removed from the view, as Remove from view does. Bend points still go.
  // REV-403: a locked part stays, and so do its pins
  const lockedSel = selItems().filter((it) => (it.t === 'comp' || it.t === 'bpin') && isLocked(getComp(it.id)));
  if (boxPicks() && isLocked(boxPicks().comp)) { lockNotice(); return; }
  if (lockedSel.length && viewOn()) { lockNotice(); return; }
  if (viewOn()) {
    const pk = boxPicks();
    if (pk?.pins?.length) { pinsHideShow({ t: 'comp', id: pk.comp.id }, 'sel'); return; }
    if (selItems().some((it) => it.t === 'comp' || it.t === 'wire')) { removeFromView(); return; }
  }
  if (deletePickedPins()) return; // picked pins go before the box they're on
  if (deleteSelNote()) return; // and a picked note before its notes block
  if (!state.sel.size) return;
  checkpoint();
  const doc = state.doc;
  const compIds = new Set(), wireIds = new Set(), cps = new Map(), tps = new Map();
  const push = (m, id, i) => { if (!m.has(id)) m.set(id, []); m.get(id).push(i); };
  for (const it of selItems()) {
    if (it.t === 'comp') { if (!isLocked(getComp(it.id))) compIds.add(it.id); }
    else if (it.t === 'wire') wireIds.add(it.id);
    else if (it.t === 'cp') push(cps, it.id, it.i);
    else if (it.t === 'tp') push(tps, it.id, it.i);
    else if (it.t === 'bpin') {
      const c = getComp(it.id);
      if (c) removePins(c, [it.pin]);
    }
  }
  // points go last first, so the earlier indices stay right
  const removeAll = (m, get, remove) => {
    for (const [id, idx] of m) { const o = get(id); if (o) idx.sort((a, b) => b - a).forEach((i) => remove(o, i)); }
  };
  notesDeleting(compIds); // a notes block's flags go with it
  removeAll(cps, getWire, removeCp);
  removeAll(tps, getCable, removeRoutePt);
  // wires stay: deleting a part leaves the ends that were on it loose
  doc.wires = doc.wires.filter((w) => !wireIds.has(w.id));
  loosenRefs((r) => compIds.has(r.c));
  doc.comps = doc.comps.filter((c) => !compIds.has(c.id));
  cleanupNodes();
  state.sel.clear();
  touch();
  const kept = new Set(lockedSel.filter((it) => it.t === 'comp').map((it) => it.id)).size;
  if (kept) notify(`${kept} locked part${kept > 1 ? 's' : ''} kept. Unlock with Ctrl+L to delete.`);
}
// Esc, and a right-click: cancel or finish the current action. With nothing in progress, Esc clears
// the picked pins first and then the selection; a right-click (`all`) clears the selection at once.
function cancelAction(all = false) {
  // Esc throws away a wire or conductor being drawn (REV-147): Enter, a double-click or a
  // right-click ends it loose instead
  if (state.cond) { cancelConductor(); return; }
  if (stopFlags()) return;
  // a picked connector face (views.js): Esc lets it go; a right-click lets everything go (REV-183)
  if (typeof vw !== 'undefined' && vw.faceSel) { vw.faceSel = null; emit(); invalidate(); if (!all) return; }
  if (!all && boxPicks()) { state.pick = null; invalidate(); emit(); return; }
  if (!all && selNote()) { state.noteSel = null; invalidate(); emit(); return; }
  if (state.wire) { cancelWire(); return; }
  if (state.cableDraft) { state.cableDraft = null; invalidate(); emit(); return; }
  if (state.tool !== 'select') { setTool('select'); return; }
  state.pick = null;
  selectOnly(null); emit(); invalidate();
}
function editSelected() {
  if (editPickedPins()) return;
  const it = soleSel();
  if (!it) return;
  // a notes block: the picked note (else the first) opens for typing; a flag: its text (REV-148)
  const nc = it.t === 'comp' && getComp(it.id);
  if (isNotes(nc)) { const id = selNote()?.note.id ?? nc.notes?.[0]?.id; if (id != null) openNoteEditor(nc, id); return; }
  if (isFlag(nc)) { focusFlagText(); return; }
  if (it.t === 'comp' && kindOf(getComp(it.id)) === 'text') focusLabelText();
  else if (it.t === 'comp') openEditor({ kind: 'comp', id: it.id });
  else if (it.t === 'wire') openEditor({ kind: 'wire', id: it.id, seg: getWire(it.id)?.labelSeg ?? 0 });
  else if (it.t === 'bpin') openEditor({ kind: 'bpin', id: it.id, pin: it.pin, field: 'label' });
}

// ----- black box pins -----
function incLabel(s) {
  if (!s) return '';
  let m = s.match(/^(.*?)(\d+)$/);
  if (m) return m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0');
  m = s.match(/^(.*?)([A-Ya-y])$/);
  if (m) return m[1] + String.fromCharCode(m[2].charCodeAt(0) + 1);
  return '';
}
// Inside a black box only pins are picked, and only while the box is the one thing selected: click
// a pin (its leader, number or function) to pick it, a connector's header or a group's name to pick
// all its pins, or drag a selection box over the leaders. Ctrl+G then makes them a group, Ctrl+J a
// connector, and the inspector works out what the pick is.
function boxPicks() {
  const pk = state.pick, c = pk && getComp(pk.comp);
  if (!c || !editingBox(c)) return null;
  const ids = pk.pins.filter((id) => c.pins.some((p) => p.id === id));
  return ids.length ? { comp: c, pins: ids, side: pk.side || null, anchor: pk.anchor } : null;
}
// The box's pins in drawn order: the left side top to bottom, then the right; hidden pins left out.
function drawnPins(c) {
  const rows = boxLayout(c).rows;
  return ['L', 'R'].flatMap((s) => sidePins(c, s)).filter((p) => rows.has(p.id));
}
// All of a connector's (or a group's) pins, on both sides, hidden ones included.
const memberPins = (c, key, id, side = null) => (side ? [side] : ['L', 'R']).flatMap((s) => sidePins(c, s)).filter((p) => p[key] === id).map((p) => p.id);
// Pick one pin. mode: null picks just this pin; 'toggle' (Ctrl) adds or removes it; 'add' (Shift)
// picks every pin from the last picked one to this one, in drawn order.
function pickPin(c, pinId, mode = null) {
  const cur = boxPicks();
  // a pair's pin is its row, both halves at once (REV-235)
  if (c.mate) {
    const anchor = cur && cur.comp === c ? state.pick.anchor : null;
    if (mode === 'add' && anchor) { pickPins(c, mateRun(c, anchor, pinId), 'add'); if (state.pick) state.pick.anchor = pinId; }
    else pickPins(c, mateRow(c, pinId), mode);
    return;
  }
  let pins = cur && cur.comp === c ? [...cur.pins] : [];
  const add = (ids) => { for (const id of ids) if (!pins.includes(id)) pins.push(id); };
  const anchor = cur && cur.comp === c ? state.pick.anchor : null;
  if (mode === 'add') {
    const order = drawnPins(c).map((p) => p.id), i = order.indexOf(anchor), j = order.indexOf(pinId);
    add(i >= 0 && j >= 0 ? order.slice(Math.min(i, j), Math.max(i, j) + 1) : [pinId]);
  } else if (mode === 'toggle') {
    pins = pins.includes(pinId) ? pins.filter((id) => id !== pinId) : [...pins, pinId];
  } else {
    pins = [pinId];
  }
  // a pin Ctrl-clicked off isn't picked, so the last picked pin stays the run's start
  const last = mode === 'toggle' && !pins.includes(pinId) && pins.includes(anchor) ? anchor : pinId;
  state.pick = pins.length ? { comp: c.id, pins, anchor: last } : null;
  emit(); invalidate();
}
// Pick a set of pins (a connector's or a group's): plain replaces the pick, 'add' adds them, and
// 'toggle' takes them out if they're all picked already, else adds them.
// quiet: don't redraw yet (an inspector list sets its hold first, then redraws once: REV-335)
// part: the connector, group or sub-group whose own name, area or link made the pick ({key, id}).
// Only such a pick opens that part's panel; pins picked one by one open as pins, even when they
// are all the part draws (REV-347).
function pickPins(c, ids, mode = null, quiet = false, part = null) {
  if (typeof listHold !== 'undefined') listHold = null; // a pick ends an inspector list's hold (REV-258)
  if (c.mate) ids = [...new Set(ids.flatMap((id) => mateRow(c, id)))]; // both halves of each row (REV-235)
  if (!ids.length) return;
  const cur = boxPicks();
  let pins = cur && cur.comp === c ? [...cur.pins] : [];
  if (mode === 'toggle' && ids.every((id) => pins.includes(id))) pins = pins.filter((id) => !ids.includes(id));
  else if (mode) pins = [...pins, ...ids.filter((id) => !pins.includes(id))];
  else pins = [...ids];
  const rows = boxLayout(c).rows;
  state.pick = pins.length ? { comp: c.id, pins, anchor: ids.find((id) => rows.has(id)) ?? ids[0], part } : null;
  if (!quiet) { emit(); invalidate(); }
}
// The box pins the arrow keys move: the picked pins, or a pin selected on its own.
function selectedBoxPins() {
  const pk = boxPicks();
  if (pk) return pk;
  const it = soleSel();
  const c = it?.t === 'bpin' && getComp(it.id);
  return c && c.pins.some((p) => p.id === it.pin) ? { comp: c, pins: [it.pin] } : null;
}
// With box pins selected the arrows move them, not the box (8.10): up and down reorder them one
// place (with Ctrl, re-home them one place, LRU-210), left and right take them to that side.
// Returns false if no pins are selected.
function arrowPins(k, rehome = false, reorder = false) {
  const sp = selectedBoxPins();
  if (!sp) return false;
  if (isLocked(sp.comp)) { lockNotice(); return true; } // a locked box's pins stay (REV-403)
  // a pick on both sides (a connector or group split across the box) moves as a drag does: the
  // half on the side clicked, else the side of the first pin picked (REV-179)
  const sideOf = (id) => sp.comp.pins.find((p) => p.id === id)?.side;
  if (new Set(sp.pins.map(sideOf)).size > 1) {
    const s = sp.side || sideOf(sp.anchor) || sideOf(sp.pins[0]);
    sp.pins = sp.pins.filter((id) => sideOf(id) === s);
  }
  if (rehome && lruLocked(sp.comp)) { lockHint('What its pins belong to'); return true; }
  const snap = snapshot();
  // a whole connector block or group block moves freely, a row at a time, nothing reordered
  // (REV-217); Shift reorders it among its neighbours, as before; Ctrl moves it out
  const vert = k === 'ArrowUp' || k === 'ArrowDown', dir = k === 'ArrowUp' ? -1 : 1;
  // a plug and jack pair's rows move freely too, leaving a blank row behind (REV-253)
  if (vert && !rehome && !reorder && sp.comp.mate) {
    if (mateFreeMove(sp.comp, sp.pins, dir)) { pushUndo(snap); touch(); } else flash();
    return true;
  }
  // connectors, groups, sub-groups and pins, one or several, move freely, trading places with blank
  // rows (REV-252, REV-264, REV-320)
  if (vert && !rehome && !reorder) {
    const r = slotMove(sp.comp, sp.pins, dir);
    if (r !== null) { if (r) { pushUndo(snap); touch(); } else flash(); return true; }
  }
  const moved = vert ? stepMove(sp.comp, sp.pins, dir, rehome) || stepMoveEach(sp.comp, sp.pins, dir, rehome)
    : rehome ? false : sideMove(sp.comp, sp.pins, k === 'ArrowLeft' ? 'L' : 'R');
  if (moved) { pushUndo(snap); touch(); } else flash();
  return true;
}
// Ctrl+G, by context: picked pins that already share one group become a sub-group inside it,
// anything else a new group. Either way the panel shows it with its name ready to type.
function groupPicked() {
  const pk = boxPicks();
  if (!pk) { flash(); return; }
  // a group is in one connector (REV-189)
  const conns = new Set(pk.comp.pins.filter((p) => pk.pins.includes(p.id)).map((p) => p.conn || ''));
  if (conns.size > 1) { flash(); notify('A group stays inside one connector: pick pins of one connector to group them.'); return; }
  if (lruLocked(pk.comp)) { lockHint('Its groups and sub-groups'); return; }
  const snap = snapshot();
  const r = groupByContext(pk.comp, pk.pins);
  if (!r) { flash(); return; }
  state.focusGroup = (r.sub || r.group).id; // set before the change redraws the panel
  pushUndo(snap);
  touch();
}
// Ctrl+Shift+G: the picked pins come out one level: out of their sub-group, else out of their group.
function ungroupPicked() {
  const pk = boxPicks();
  if (!pk) { flash(); return; }
  if (lruLocked(pk.comp)) { lockHint('Its groups and sub-groups'); return; }
  const snap = snapshot();
  if (!ungroupMove(pk.comp, pk.pins)) { flash(); return; }
  pushUndo(snap);
  touch();
}
// Ctrl+Shift+J (LRU-213): the picked pins come out of their connector; a whole connector picked
// is removed, its pins staying where they are.
function unconnectPicked() {
  const pk = boxPicks();
  if (!pk) { flash(); return; }
  if (lruLocked(pk.comp)) { lockHint('Its connectors'); return; }
  const snap = snapshot();
  if (!unconnectMove(pk.comp, pk.pins)) { flash(); return; }
  pushUndo(snap);
  touch();
}
// Ctrl+J: the picked pins become a connector, named on the canvas.
function connectPicked() {
  const pk = boxPicks();
  if (!pk) { flash(); return; }
  if (lruLocked(pk.comp)) { lockHint('Its connectors'); return; }
  const snap = snapshot();
  const g = connectPins(pk.comp, pk.pins);
  state.pick = null;
  if (!g) return;
  touch();
  openEditor({ kind: 'conn', id: pk.comp.id, conn: g.id, isNew: true }, snap);
}

// Remove a box pin; the wires attached to it stay, with their ends loose.
// A group's run (from the box symbol's runs) as pin ids: the group's pins on that side in that
// connector (or in none), hidden ones included, so they move with it. Given a sub-group, just its
// pins in that run.
function runPins(c, run, sub = null) {
  // the group's block in the container holding the run's first pin (a group can have a block in
  // several runs of pins in no connector on one side, 8.10)
  const t = parseSide(c, run.side), k = t.items.find((x) => nodePins(x).some((p) => p.id === run.pin));
  const gb = k?.bands.find((b) => b.kind === 'groups')?.items.find((x) => x.group === run.group);
  return gb ? nodePins(gb).filter((p) => !sub || p.sub === sub).map((p) => p.id) : [];
}
function removeBoxPin(c, pinId) {
  loosenRefs((r) => r.c === c.id && r.p === pinId);
  c.pins = c.pins.filter((p) => p.id !== pinId);
  packBox(c);
  cleanupNodes();
}
// Remove pins the way their − button does. A linked LRU never loses a pin (every contact of
// its connectors exists): the pin is hidden instead, as Hide does, and stays where it is, in its
// group (REV-293: it used to be moved into an "Unused" group). Show hidden brings it back. On a box
// built from scratch, or one whose template is being edited, the pins are deleted; their wires
// stay, with loose ends. The removed pins leave the pick.
function removePins(c, ids) {
  if (lruLocked(c)) {
    hidePins(c, ids);
    packBox(c);
  } else {
    for (const id of ids) removeBoxPin(c, id);
  }
  if (state.pick?.comp === c.id) {
    state.pick.pins = state.pick.pins.filter((id) => !ids.includes(id));
    if (!state.pick.pins.length) state.pick = null;
  }
}
// The same as one undo step (a shake if nothing changed: the pins were already hidden).
function removePinsUndoable(c, ids) {
  const snap = snapshot();
  removePins(c, ids);
  if (snapshot() !== snap) { pushUndo(snap); touch(); } else { flash(); emit(); invalidate(); }
}
// A new pin on `side`: at the end of connector `conn` (or of the side, in no connector), or, given
// `below`, just under that pin, in its connector. It joins the group of the pin above it, unless
// that group is hidden. Its number follows the number above (J1-3 after J1-2).
function insertBoxPin(comp, side, conn, below = null) {
  const list = sidePins(comp, side);
  let above, at;
  if (below) { above = below; at = list.indexOf(below) + 1; conn = below.conn || null; }
  else {
    const members = conn ? list.filter((p) => p.conn === conn) : list;
    above = members[members.length - 1];
    at = conn && above ? list.indexOf(above) + 1 : list.length;
  }
  for (const p of list) if (p.row >= at) p.row++;
  const pin = { id: `p${uid()}`, side, row: at, label: incLabel(above?.label), func: '' };
  if (conn) pin.conn = conn;
  if (above?.group && (above.conn || null) === (conn || null)) {
    pin.group = above.group;
    if (above.sub) pin.sub = above.sub; // it stays inside the sub-group too
  }
  comp.pins.push(pin);
  packBox(comp);
  return pin;
}
// Create one pin (an add-pin zone, +, or Ctrl+Enter / Ctrl-click going on to the next): like any
// newly placed object it's selected, that is picked, and its number opens for typing (see
// bindEditor for the keys that end it). The pin is one undo step.
function addBoxPin(comp, side, conn, below = null) {
  if (lruLocked(comp)) { lockHint('Its pins'); return; }
  const snap = snapshot();
  const pin = insertBoxPin(comp, side, conn, below);
  selectOnly({ t: 'comp', id: comp.id });
  state.pick = { comp: comp.id, pins: [pin.id], anchor: pin.id };
  touch();
  if (comp.mate) state.pick.pins = mateRow(comp, pin.id); // its new row, both halves (REV-238)
  openEditor({ kind: 'bpin', id: comp.id, pin: pin.id, field: 'label', isNew: true }, snap);
}
// The + key: one pin at the end of the box's last connector (or of its pins, with no connectors).
function addPinAtEnd() {
  const c = editedBox();
  if (!c) { flash(); return; }
  if (lruLocked(c)) { lockHint('Its pins'); return; }
  // a pair: one more row, as its Pins field's up arrow (REV-236)
  if (c.mate) {
    if (c.mate.type) { notify('Its pins are set by its type. Choose no type to set the count.'); return; }
    change(() => { if (mateResize(c, c.mate.order.length + 1)) mateSync(c); });
    return;
  }
  const last = (c.conns || []).filter((g) => c.pins.some((p) => p.conn === g.id)).at(-1);
  if (last) {
    const side = boxLayout(c).heads.filter((h) => h.conn === last.id).at(-1)?.side || c.pins.find((p) => p.conn === last.id).side;
    addBoxPin(c, side, last.id);
  } else addBoxPin(c, c.pins.length && !c.pins.some((p) => p.side === 'L') ? 'R' : 'L', null);
}

// ---------- inline label editor ----------
let ed = null;
const editorOpen = () => !!ed;

function targetText(t) {
  if (t.kind === 'wire') return getWire(t.id)?.label || '';
  if (t.kind === 'cable') return getCable(t.id)?.label || '';
  const c = getComp(t.id);
  if (!c) return '';
  if (t.kind === 'conn') return boxConn(c, t.conn)?.name || '';
  if (t.kind === 'comp') return c.label || '';
  if (t.kind === 'pin') return c.pinLabels?.[t.pin] ?? symbolFor(c).pinMap.get(t.pin)?.label ?? '';
  const p = c.pins.find((p) => p.id === t.pin);
  return (t.field === 'label' ? p?.label : p?.func) || '';
}
function setTargetText(t, v) {
  if (t.kind === 'wire') { const w = getWire(t.id); if (w) w.label = v; return; }
  if (t.kind === 'cable') { const cb = getCable(t.id); if (cb) cb.label = v; return; }
  const c = getComp(t.id);
  if (!c) return;
  if (t.kind === 'conn') { const g = boxConn(c, t.conn); if (g) g.name = v; return; }
  if (t.kind === 'comp') c.label = v;
  else if (t.kind === 'pin') c.pinLabels = { ...c.pinLabels, [t.pin]: v };
  else { const p = c.pins.find((p) => p.id === t.pin); if (p) p[t.field === 'label' ? 'label' : 'func'] = v; }
}

function openEditor(target, snap) {
  closeEditor();
  // on a linked LRU a connector's name and a pin's number are the template's; a pin's function is
  // this job's to change
  const lc = (target.kind === 'conn' || target.kind === 'bpin') && getComp(target.id);
  if (lc && lruLocked(lc)) {
    if (target.kind === 'conn') { lockHint('Its connector names'); return; }
    if (target.field === 'label') target = { ...target, field: 'func' };
  }
  if (target.kind === 'wire') {
    const w = getWire(target.id);
    if (!w) return;
    if (!w.label && target.seg != null) { w.labelSeg = target.seg; w.labelT = 0.5; }
  }
  ed = { target, snap: snap ?? snapshot(), isNew: !!target.isNew };
  const input = state.editorEl;
  input.value = targetText(target);
  input.style.display = 'block';
  positionEditor();
  input.focus({ preventScroll: true }); // the stage never scrolls: the view pans instead (REV-54)
  input.select();
  invalidate(); emit();
}

function closeEditor(revert = false) {
  if (!ed) return;
  const e = ed;
  // a pin being created and left with no number and no function isn't made (REV-217: no spaces)
  if (!revert && e.isNew && e.target.kind === 'bpin') {
    const p = getComp(e.target.id)?.pins.find((q) => q.id === e.target.pin);
    if (p && !String(p.label ?? '').trim() && !String(p.func ?? '').trim()) revert = true;
  }
  ed = null;
  state.editorEl.style.display = 'none';
  if (revert) {
    revertTo(e.snap);
    touch();
    return;
  }
  pushUndoIfChanged(e.snap);
  touch();
  state.canvas.focus();
}
// Esc (or a right-click) while typing. A pin being created stops where it is, and is removed if
// both its number and function are empty; a pin's existing text keeps what was typed; anything
// else (a label, a wire's text) goes back to how it was, except a connector just made, which keeps
// its suggested name.
function cancelEditor() {
  if (!ed) return;
  const t = ed.target;
  if (t.kind === 'bpin') {
    const p = ed.isNew && getComp(t.id)?.pins.find((q) => q.id === t.pin);
    closeEditor(!!p && !p.label && !p.func);
    state.canvas.focus();
    return;
  }
  closeEditor(!(t.kind === 'conn' && t.isNew));
  state.canvas.focus();
}

function switchField(field) {
  if (field === 'label' && lruLocked(getComp(ed.target.id))) return; // the number is the template's
  ed.target = { ...ed.target, field };
  state.editorEl.value = targetText(ed.target);
  positionEditor();
  state.editorEl.select();
}
// Ctrl+Enter on a pin's text: keep it and go on. A pin being created adds the next one below it,
// in the same connector and group; an existing pin moves on to the next picked pin (in drawn order).
function nextBoxPin() {
  const t = ed.target, isNew = ed.isNew;
  const c = getComp(t.id), p = c?.pins.find((q) => q.id === t.pin);
  const blank = isNew && p && !String(p.label ?? '').trim() && !String(p.func ?? '').trim();
  closeEditor();
  if (!c || !p || blank) return; // a blank new pin went: no next one (REV-217)
  if (isNew) { addBoxPin(c, p.side, null, p); return; }
  const pk = boxPicks();
  if (!pk || pk.comp !== c) return;
  const order = drawnPins(c).filter((q) => pk.pins.includes(q.id)), i = order.indexOf(p);
  const next = i >= 0 ? order[i + 1] : order[0];
  if (next) openEditor({ kind: 'bpin', id: c.id, pin: next.id, field: 'label' });
}
// Enter on picked pins: edit the first one's text (Ctrl+Enter goes on to the next).
function editPickedPins() {
  const pk = boxPicks();
  const first = pk && drawnPins(pk.comp).find((p) => pk.pins.includes(p.id));
  if (!first) return false;
  openEditor({ kind: 'bpin', id: pk.comp.id, pin: first.id, field: 'label' });
  return true;
}

// Pan so a point on the canvas (in canvas pixels) is in the part of it left clear by the inspector
// and the tool bar. The text being typed always stays in sight, even as Ctrl+Enter adds pin after
// pin past the edge (REV-54).
function keepInView(x, y) {
  const cv = state.canvas, v = state.view, cr = cv.getBoundingClientRect(), pad = 48;
  let x1 = cr.width, y1 = cr.height;
  const insp = $('#inspector'), hud = $('#hud');
  if (insp && !insp.hidden) x1 = Math.min(x1, insp.getBoundingClientRect().left - cr.left);
  if (hud && hud.offsetParent) y1 = Math.min(y1, hud.getBoundingClientRect().top - cr.top);
  const dx = x < pad ? pad - x : x > x1 - pad ? x1 - pad - x : 0;
  const dy = y < pad ? pad - y : y > y1 - pad ? y1 - pad - y : 0;
  if (!dx && !dy) return;
  v.px += dx; v.py += dy;
  invalidate();
}
function positionEditor() {
  if (!ed) return;
  const input = state.editorEl, t = ed.target, v = state.view;
  let L = null, font = FONTS.comp, align = 'center', angle = 0;
  if (t.kind === 'wire') {
    const w = getWire(t.id);
    const wl = w && wireLabelLayout(w);
    if (wl) { L = { x: wl.x, y: wl.y }; angle = wl.angle; font = FONTS.wire; }
  } else if (t.kind === 'cable') {
    const cb = getCable(t.id);
    const cl = cb && cableLabelLayout(cb);
    if (cl) { L = { x: cl.x, y: cl.y }; angle = cl.angle; font = FONTS.cable; }
  } else {
    const c = getComp(t.id);
    if (c) {
      const items = compLabels(c);
      const want = t.kind === 'comp' ? 'comp' : t.kind === 'conn' ? 'cnlabel' : t.kind === 'pin' || t.field === 'label' ? 'pin' : 'func';
      const it = items.find((i) => i.type === want && (want === 'comp' || (want === 'cnlabel' ? i.conn === t.conn && (!t.side || i.side === t.side) : i.pin === t.pin)));
      if (it) { L = it; font = it.font; align = it.align; }
    }
  }
  if (!L) return;
  // the editor sits in the stage, and the canvas may not start at the stage's corner (the view
  // tabs push it down): measure from the canvas (REV-34)
  const cv = state.canvas;
  keepInView(L.x * v.zoom + v.px, L.y * v.zoom + v.py);
  const sx = L.x * v.zoom + v.px + cv.offsetLeft, sy = L.y * v.zoom + v.py + cv.offsetTop;
  const z = Math.max(v.zoom, 0.8);
  input.style.font = fontCss(font, z);
  input.placeholder = t.kind === 'bpin' ? (t.field === 'label' ? 'pin' : 'function') : t.kind === 'conn' ? 'connector' : 'label';
  // wide enough for the text, or for the hint while it's empty
  input.style.width = `${Math.max(48, measure(input.value || input.placeholder || 'M', font) * z + 22)}px`;
  input.style.left = `${sx}px`;
  input.style.top = `${sy}px`;
  input.style.textAlign = align;
  const tx = align === 'left' ? '-6px' : align === 'right' ? 'calc(-100% + 6px)' : '-50%';
  input.style.transform = `translate(${tx}, -50%) rotate(${angle}rad)`;
  input.style.transformOrigin = align === 'left' ? '6px 50%' : align === 'right' ? 'calc(100% - 6px) 50%' : '50% 50%';
}

function bindEditor(input) {
  input.addEventListener('input', () => {
    if (!ed) return;
    setTargetText(ed.target, input.value);
    touch();
    positionEditor();
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (!ed) return;
    const t = ed.target;
    if (e.key === 'Escape') { e.preventDefault(); cancelEditor(); return; }
    // A pin's text: Tab cycles its number and function (it never ends the editing), Enter keeps it
    // and stops, Ctrl+Enter keeps it and goes on to the next pin (see nextBoxPin).
    if (t.kind === 'bpin') {
      if (e.key === 'Tab') { e.preventDefault(); switchField(t.field === 'label' ? 'func' : 'label'); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) nextBoxPin(); else closeEditor();
      }
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); closeEditor(); }
  });
  input.addEventListener('blur', () => { if (ed) closeEditor(); });
}

// ---------- cursor ----------
// The select tool's cursor over each kind of hit (anything else: move), as 8.6 sets out: a grab
// hand on a pin, connector or group handle, a crosshair on a connection mark, a plus on an add-pin zone.
// A plus with round caps: dark strokes over a white halo, so it shows on any background.
const PLUS_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" stroke-linecap="round"><path d="M10 3v14M3 10h14" stroke="#fff" stroke-width="5"/><path d="M10 3v14M3 10h14" stroke="#222" stroke-width="2"/></svg>')}") 10 10, copy`;
const HOVER_CURSORS = {
  pin: 'crosshair', spin: 'crosshair',
  boxadd: PLUS_CURSOR, boxdel: 'pointer', wire: 'pointer', cable: 'pointer',
  facepin: 'default', faceblock: 'move', // a face's contact picks its pin; the block around it drags (REV-183)
  blead: 'grab', chead: 'grab', grun: 'grab', leader: 'grab', resize: 'ew-resize',
  cblabel: 'ew-resize', wlabel: 'ew-resize',
};
function updateCursor() {
  const h = state.hover;
  let cur = 'default';
  if (['pan', 'reorder', 'freeblock', 'matefree', 'stepeach', 'pinfree'].includes(state.drag?.kind)) cur = 'grabbing';
  else if (state.spaceDown) cur = 'grab';
  else if (state.dup) cur = 'move';
  else if (state.flagPlace) cur = 'copy';
  else if (state.tool === 'place') cur = 'copy';
  else if (state.tool === 'wire') cur = 'crosshair';
  else if (state.tool === 'conductor') cur = state.mouse.inside && condHit(state.mouse) === false ? 'not-allowed' : 'crosshair';
  else if (state.tool === 'select' && state.mouse?.inside && h && END_PRESS_HITS.has(h.t) && !(h.t === 'pin' && h.comp?.host != null) && wireEndAt(state.mouse)) {
    // over a wire's end (REV-31): Ctrl extends (plus), a plain or Shift drag moves (four-way)
    cur = state.modCtrl ? 'crosshair' : 'move';
  }
  else if (state.tool === 'select' && h?.t === 'splice') cur = state.modCtrl ? 'crosshair' : 'move'; // REV-41: Ctrl extends, a drag moves
  // a wire or a cable with Ctrl held: Ctrl-drag moves the whole wire or cable alone, off what it's
  // connected to (REV-136). Not a cable's conductor, which has no such drag (a shielded single wire
  // is just a wire)
  else if (state.tool === 'select' && state.modCtrl && (h?.t === 'cable' || h?.t === 'wire')) cur = 'move'; // a conductor moves its cable (REV-208)
  else if (h && manySelected() && hitInSelection(h) && !state.spaceDown) cur = 'move'; // drags the selection
  else if (h?.area || h?.t === 'barea') cur = 'pointer'; // an LRU's flank: clicks pick, it never moves (REV-340)
  else if (h) cur = HOVER_CURSORS[h.t] || 'move';
  if (state.tool === 'select' && !state.drag && state.mouse?.inside && typeof checkMarkAt === 'function' && checkMarkAt(state.mouse.sx, state.mouse.sy)) cur = 'pointer';
  state.canvas.style.cursor = cur;
}

// ---------- pointer events ----------
let down = null;
function eventPos(e) {
  const r = state.canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  return { sx, sy, w: toWorld(sx, sy) };
}

// A wire's end (REV-8; a cable's conductors are wires too): a plain drag moves that end, whatever
// it is on; Ctrl-drag extends from it (a new wire from that point, or the same wire carried on
// from its loose end); Shift-drag moves every end on that point together, swapping them with the
// ends already on the point they're dropped on. A click without a drag does what it did before
// (picks the pin, selects the part or wire). A splice isn't a wire end here: it drags as itself.
// Where several ends share a point, the selected wire's wins, then the wire on top (drawn last).
// A wire end's reach is the grab radius of the point it is on (REV-37): one hit area, whichever
// way the pointer comes in.
const endReach = (r) => (isShieldPin(r) ? pinRadius() : pinReach(getComp(r.c)));
function wireEndAt(w) {
  let best = null;
  state.doc.wires.forEach((wire, idx) => {
    for (const end of ['a', 'b']) {
      const p = wireEndSpot(wire, end), d = p && dist(p, w);
      if (d == null || d >= endReach(wire[end])) continue;
      const r = wire[end], c = !isShieldPin(r) && getComp(r.c);
      // on a splice: only a selected wire's end (a press elsewhere on the splice moves the splice, REV-41)
      if (c && c.host != null && !isWireSel(wire)) continue;
      const score = [isWireSel(wire) ? 0 : 1, Math.round(d * 100), -idx];
      const lower = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
      if (!best || lower(score, best.score)) best = { wire, end, score };
    }
  });
  return best;
}
// The connection point a wire end is on, as a hit (a pin, shield end, loose end or junction).
function endPointHit(wire, end) {
  const r = wire[end];
  if (isShieldPin(r)) return getCable(r.c) ? { t: 'spin', cable: getCable(r.c), end: r.p.slice(7) } : { t: 'spin', wire: getWire(r.c), cable: null, end: r.p.slice(7) };
  const c = getComp(r.c);
  return c ? { t: 'pin', comp: c, pin: r.p } : null;
}
const END_PRESS_HITS = new Set(['pin', 'spin', 'wend', 'wire']);
const END_PRESS_KINDS = new Set(['pendingPin', 'pendingEnd', 'pendingBend', 'pendingMove']);
function onPointerDown(e) {
  // a check's dot is a button (REV-312)
  if (e.button === 0 && state.tool === 'select' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !state.spaceDown && typeof checkMarkClick === 'function') {
    const { sx, sy } = eventPos(e);
    if (checkMarkClick(sx, sy)) { e.preventDefault(); return; }
  }
  pressDown(e);
  const d = state.drag, h = down?.hit;
  if (state.tool !== 'select' || !down || !d || d !== state.drag || !END_PRESS_KINDS.has(d.kind)) return;
  if (h ? !END_PRESS_HITS.has(h.t) || (h.t === 'pin' && h.comp?.host != null) : d.kind !== 'pendingEnd') return;
  if (d.kind === 'pendingMove' && !(h && (h.t === 'pin' || h.t === 'spin' || h.t === 'wend'))) return;
  if (d.kind === 'pendingMove' && d.handle) return; // a press on the selection drags the selection (REV-43)
  const we = wireEndAt(down.w);
  if (!we) return;
  const fallback = d.kind === 'pendingEnd' && !d.click ? null : d;
  if (down.ctrl) {
    const at = endPointHit(we.wire, we.end);
    state.drag = at ? { kind: 'pendingPin', hit: at, keep: true, mod: { t: 'wire', id: we.wire.id } } : { kind: 'pendingEnd', wire: we.wire, end: we.end, mod: { t: 'wire', id: we.wire.id } };
  } else if (down.shift) state.drag = { kind: 'pendingGang', wire: we.wire, end: we.end, fallback };
  else state.drag = { kind: 'pendingEnd', wire: we.wire, end: we.end, fallback };
}
function pressDown(e) {
  const { sx, sy, w } = eventPos(e);
  if (typeof updatePinTip === 'function') updatePinTip(true); // a press hides the pin tooltip
  // Suppress the browser's own focus change so an inline editor opened by this click keeps focus.
  e.preventDefault();
  // panning with the middle button leaves focus where it is, so a text box being typed in (the
  // template notes) stays open while the canvas moves under it
  const pan = e.button === 1;
  // flags being placed (REV-148): a click puts one down, a right-click stops
  if (state.flagPlace && !pan && !(e.button === 0 && state.spaceDown)) { if (e.button === 0) placeFlag(w); else if (e.button === 2) stopFlags(); return; }
  // copies being placed (REV-128): a click puts them down, a right-click takes them away
  if (state.dup && !pan && !(e.button === 0 && state.spaceDown)) { if (e.button === 0) placeDup(); else if (e.button === 2) cancelDup(); return; }
  // A right-click while typing cancels the typing, as Esc does. Any other press keeps what was
  // typed, then acts as it normally would.
  if (ed && e.button === 2) { cancelEditor(); return; }
  // a press anywhere leaves the note being typed; a right-click does only that (REV-148)
  if (noteEd) { closeNoteEditor(); if (e.button === 2) { state.canvas.focus(); return; } }
  if (ed) closeEditor();
  else if (!pan) state.canvas.focus();
  state.canvas.setPointerCapture(e.pointerId);
  if (e.button === 1 || (e.button === 0 && state.spaceDown)) {
    stopCamera(); // a hand pan takes over from a glide (REV-311)
    state.drag = { kind: 'pan', sx, sy, px: state.view.px, py: state.view.py };
    updateCursor();
    return;
  }
  // right-click: cancel or continue the current action; with nothing in progress, clear the selection
  // a right-click ends a wire or conductor being drawn loose where it is (Esc throws it away, REV-147)
  if (e.button === 2) { if (state.tool === 'wire' && endCableRoute()) return; if (state.cond) { condFinishLoose(); return; } if (state.wire) { finishLoose(); return; } cancelAction(true); return; }
  if (e.button !== 0) return;
  if (state.tool === 'place') { placeAt(w); return; }
  if (state.tool === 'conductor') { condClick(w); return; }
  if (state.tool === 'wire') {
    // Smart wiring: a click starts (or continues) a point-to-point wire; pressing and dragging
    // out of a point instead ends the wire wherever the button is released.
    wireClick(w);
    if (state.cableN === 0 && state.wire) state.drag = { kind: 'wiredrag', sx, sy, moved: false };
    return;
  }

  const h = hitTest(w);
  const mode = modOf(e); // Ctrl-click toggles, Shift-click extends
  if (!(h?.t === 'comp' && h.note != null) && h?.t !== 'resize') state.noteSel = null;
  down = { sx, sy, w, hit: h, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, mode };
  // an add-pin zone adds one pin (Ctrl-click too: it keeps the pin being typed and adds the next)
  if (h?.t === 'boxadd') { addBoxPin(h.comp, h.side, h.conn); return; }
  if (dragsSelection(h, e) && !down.ctrl) { state.drag = { kind: 'pendingMove', handle: h }; return; }
  // Ctrl on a wire's end extends from it (onPointerDown, REV-8); Ctrl on a
  // wire's body or a cable's band moves it whole (Ctrl-drag), its ends coming off what they're on.
  // A Ctrl-click on any of them, without a drag, toggles the wire or cable in the selection.
  if (down.ctrl) {
    // Ctrl on a splice: a drag starts a new wire from it, as from any connection point; a click
    // toggles the splice in the selection (REV-41)
    if (h?.t === 'splice') { state.drag = { kind: 'pendingPin', hit: { t: 'pin', comp: h.comp, pin: '1' }, mod: { t: 'comp', id: h.comp.id } }; return; }
    const we = hitAnyWireEnd(w);
    if (we) { state.drag = { kind: 'pendingEnd', wire: we.wire, end: we.end, mod: { t: 'wire', id: we.wire.id } }; return; }
    if (h?.t === 'wire' && h.wire.cable == null) { state.drag = { kind: 'pendingMove', mod: { t: 'wire', id: h.wire.id } }; return; }
    // a cable's conductor moves its whole cable, as its band does (REV-208)
    const hc = h?.t === 'wire' && getCable(h.wire.cable);
    if (hc) { state.drag = { kind: 'pendingMove', mod: { cable: hc } }; return; }
    if (h?.t === 'cable') { state.drag = { kind: 'pendingMove', mod: { cable: h.cable } }; return; }
  }
  if (!h) {
    // With a black box as the one thing selected, a selection box picks that box's pins, and only
    // them (a plain click on empty canvas still deselects, when the button comes up).
    const box = editedBox();
    if (box) {
      state.drag = { kind: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y, pickBox: box, mode, pre: dragPre(false) };
      invalidate();
      return;
    }
    const pre = dragPre(false);
    if (!mode) selectOnly(null);
    state.drag = { kind: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y, base: new Map(state.sel), pre };
    emit(); invalidate();
    return;
  }
  // Inside the selected box: a connector's header, a group's name or a pin picks pins on a click
  // (see onPointerUp) and moves them on a drag; the red minus removes its pin.
  if (h.t === 'chead') { state.drag = { kind: 'pendingConn', comp: h.comp, cid: h.conn, side: h.side, mode }; return; }
  if (h.t === 'barea') { state.drag = { kind: 'pendingArea', comp: h.comp, conn: h.conn, side: h.side, mode }; return; }
  if (h.t === 'boxdel') { removePinsUndoable(h.comp, [h.pin]); return; }
  if (h.t === 'blead') { state.drag = { kind: 'pendingReorder', comp: h.comp, pin: h.pin, mode }; return; }
  if (h.t === 'grun') {
    const run = runPins(h.comp, h.run, h.sub);
    state.drag = { kind: 'pendingReorder', comp: h.comp, pin: run[0] || h.run.pin, run, group: h.run.group, sub: h.sub, side: h.run.side, mode };
    return;
  }
  if (h.t === 'wend') {
    // A selected wire's end: a click keeps the wire selected. A drag is taken over by onPointerDown
    // (REV-8): a plain drag moves the end, Ctrl-drag extends from it, Shift-drag moves every end there.
    const r = h.wire[h.end], le = looseEndOf(r), c = !isShieldPin(r) && getComp(r.c);
    const at = isShieldPin(r) ? (getCable(r.c) ? { t: 'spin', cable: getCable(r.c), end: r.p.slice(7) } : { t: 'spin', wire: getWire(r.c), cable: null, end: r.p.slice(7) })
      : c && !(le && le.wire === h.wire) ? { t: 'pin', comp: c, pin: r.p } : null;
    // an unselected wire's end (on a free point, REV-38): a click selects the wire
    if (!isWireSel(h.wire)) { state.drag = { kind: 'pendingEnd', wire: h.wire, end: h.end, click: { t: 'wire', id: h.wire.id }, mode }; return; }
    state.drag = at ? { kind: 'pendingPin', hit: at, keep: true } : { kind: 'pendingEnd', wire: h.wire, end: h.end };
    return;
  }
  if (h.t === 'pin' || h.t === 'spin') { state.drag = { kind: 'pendingPin', hit: h }; return; }
  if (h.t === 'leader') { state.drag = { kind: 'pendingLeader', comp: h.comp, node: h.node, insert: h.insert }; return; }
  // a resize handle (REV-148); a note's row in a notes block picks the note, and drags it
  if (h.t === 'resize') { state.drag = { kind: 'pendingResize', comp: h.comp, axis: h.axis }; return; }
  if (notesPress(h, mode)) return;
  // With Ctrl or Shift held, nothing joins the selection until the button comes up (REV-172): a
  // click then toggles or adds it (modSel); a drag takes it alone, as a part's does.
  const modSel = (m) => (mode ? { m, mode } : null);
  if (h.t === 'cblabel') {
    if (!mode) clickCable(h.cable);
    emit(); invalidate();
    state.drag = { kind: 'pendingCableLabel', cable: h.cable, k: h.k ?? -1, alt: down.alt, modSel: modSel({ cable: h.cable }) };
    return;
  }
  if (h.t === 'cable') {
    if (!mode) clickCable(h.cable);
    emit(); invalidate();
    state.drag = { kind: 'pendingRoute', cable: h.cable, seg: h.seg, modSel: modSel({ cable: h.cable }) };
    return;
  }
  if (h.t === 'splice') {
    // A splice (REV-41): a click selects it, a drag moves it along with its point on the wire. A
    // drag never takes wires off it: a wire's end comes off a splice only with that wire selected.
    // Shift-drag takes every wire off it together, as from any connection point (REV-8)
    const br = down.shift && state.doc.wires.flatMap((x) => ['a', 'b'].filter((e2) => x[e2].c === h.comp.id).map((e2) => ({ wire: x, end: e2 }))).at(-1); // the top one
    if (br) { state.drag = { kind: 'pendingGang', wire: br.wire, end: br.end, splice: h.comp }; return; }
    if (!mode) { clickSel({ t: 'comp', id: h.comp.id }); emit(); invalidate(); }
    state.drag = { kind: 'pendingSplice', hit: h, mode };
    return;
  }
  if (h.t === 'cp' || h.t === 'tp') {
    // a wire's (or cable's) node isn't a selection of its own: pressing it selects the wire, and
    // dragging it moves just that node, leaving the wire selected
    if (!mode) { if (h.t === 'cp') clickSel({ t: 'wire', id: h.wire.id }); else clickCable(h.cable); }
    emit(); invalidate();
    state.drag = { kind: 'pendingNode', hit: h, modSel: modSel(h.t === 'cp' ? { t: 'wire', id: h.wire.id } : { cable: h.cable }) };
    return;
  }
  // a split's reference (REV-326) selects its wire or cable; it isn't dragged
  if (h.t === 'colabel') {
    if (h.cable) clickCable(h.cable, mode);
    else if (!mode) clickSel({ t: 'wire', id: h.wire.id });
    else { const k = `w${h.wire.id}`; if (mode === 'toggle' && state.sel.has(k)) state.sel.delete(k); else state.sel.set(k, { t: 'wire', id: h.wire.id }); }
    emit(); invalidate();
    return;
  }
  const it = itemFromHit(h);
  if (h.t === 'wlabel' || h.t === 'wire') {
    if (!mode) clickSel(it);
    emit(); invalidate();
    state.drag = h.t === 'wlabel' ? { kind: 'pendingLabel', wire: h.wire, k: h.k ?? -1, alt: down.alt, modSel: modSel(it) } : { kind: 'pendingBend', wire: h.wire, seg: h.seg, modSel: modSel(it) };
    return;
  }
  // A part with Ctrl or Shift held: a click toggles it (Ctrl) or adds it (Shift) when the button
  // comes up; a drag moves it alone (Ctrl detaches it from everything; Shift leaves the wires' nearest bend points).
  if (mode) { state.drag = { kind: 'pendingMove', mod: it }; return; }
  clickSel(it);
  emit(); invalidate();
  state.drag = { kind: 'pendingMove' };
}

function onPointerMove(e) {
  const { sx, sy, w } = eventPos(e);
  state.mouse = { sx, sy, x: w.x, y: w.y, inside: true };
  state.modCtrl = !!(e.ctrlKey || e.metaKey); state.modShift = !!e.shiftKey;
  const d = state.drag;
  if (state.dup && !d) { moveDup(w); return; }
  if (!d) {
    state.hover = hoverAt(w);
    updateCursor(); invalidate();
    if (typeof updatePinTip === 'function') updatePinTip(); // ui.js: a connection mark's tooltip (LRU-107)
    return;
  }
  if (d.kind === 'wiredrag') {
    if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) >= 6) d.moved = true;
    state.hover = hitTest(w, 'wire');
    invalidate();
    return;
  }
  if (d.kind === 'pan') {
    state.view.px = d.px + (sx - d.sx);
    state.view.py = d.py + (sy - d.sy);
    clampView(); invalidate(); emit();
    return;
  }
  if (d.kind.startsWith('pending')) {
    if (!down || Math.hypot(sx - down.sx, sy - down.sy) < 4) return; // not a drag yet
    if (d.modSel) modDragSel(d.modSel.m); // a Ctrl or Shift press that became a drag (REV-172)
    if (d.kind === 'pendingSplice') { const h = d.hit; d.kind = 'pendingNode'; d.hit = { t: 'cp', wire: h.wire, i: h.i }; }
    // connection status holds still for the whole drag (see connectionStatus)
    const conn = connectionStatus();
    // how things stood before the drag, so Esc can put them back with no undo step (cancelDrag)
    const pre = dragPre();
    const nd = notesDragStart(d); // a note being reordered, a part resized (REV-148)
    if (d.kind === 'pendingArea') {
      // a drag on an LRU's flank never moves it (REV-340): it draws a selection box, picking the
      // selected LRU's pins, or selecting as on empty canvas
      const p0 = down.w;
      if (editedBox() === d.comp) state.drag = { kind: 'marquee', x0: p0.x, y0: p0.y, x1: w.x, y1: w.y, pickBox: d.comp, mode: d.mode, pre };
      else { if (!d.mode) selectOnly(null); state.drag = { kind: 'marquee', x0: p0.x, y0: p0.y, x1: w.x, y1: w.y, base: new Map(state.sel), pre }; }
      emit(); invalidate();
      return;
    }
    if (nd) state.drag = nd;
    else if (d.kind === 'pendingMove') {
      // Ctrl moves just the selection, off everything it's connected to (detachSelection); Shift
      // moves it without the nearest wire and cable nodes a plain drag takes along (REV-93).
      if (d.mod) modDragSel(d.mod);
      const detach = down.ctrl && !viewOn(), noNodes = down.shift && !down.ctrl; // in a view nothing comes off (REV-286)
      state.drag = { kind: 'move', start: snapP(down.w), raw: { ...down.w }, m: detach ? null : collectMovable(false, noNodes), moved: false, detach };
      if (noNodes) state.routeFree = true; // a Shift-drag: nothing re-routed (REV-352)
    } else if (d.kind === 'pendingNode') {
      const h = d.hit, arr = h.t === 'cp' ? h.wire.pts : h.cable.pts, p = arr[h.i];
      const s = p.splice && getComp(p.splice); // a splice on the node goes with it
      if (s && down.ctrl && !viewOn()) {
        // Ctrl-drag on a splice takes it off its wire, with its branch wires (detachSelection)
        selectOnly({ t: 'comp', id: s.id });
        state.drag = { kind: 'move', start: snapP(down.w), m: null, moved: false, leave: false, detach: true };
      } else {
        const pts = [{ arr, i: h.i, x: p.x, y: p.y }];
        // the bend points next to it that line up with it, level or upright, come along on that line
        // (a level one moves up and down with it, an upright one sideways), so its straight runs stay
        // straight (REV-290; with no key held since REV-353, Shift moving it alone). Which ones is
        // settled now, as the drag starts.
        if (!down.shift && !down.ctrl) {
          for (const n of alignedNext(arr, h.i, h.t === 'cp' ? h.wire : null)) {
            const q = arr[n.i], qs = q.splice && getComp(q.splice);
            pts.push({ arr, i: n.i, x: q.x, y: q.y, ax: n.ax, splice: qs ? { c: qs, x: qs.x, y: qs.y } : null });
          }
        }
        const comps = [...(s ? [{ c: s, x: s.x, y: s.y }] : []), ...pts.slice(1).filter((o) => o.splice).map((o) => ({ ...o.splice, ax: o.ax }))];
        state.drag = { kind: 'move', start: snapP(down.w), moved: false, m: { comps, pts } };
      }
    } else if (d.kind === 'pendingPin' && viewRefuse()) {
      state.drag = { kind: 'none' }; // no new wire in a view (REV-286)
    } else if ((d.kind === 'pendingEnd' || d.kind === 'pendingGang') && viewRefuse()) {
      state.drag = { kind: 'none' }; // no wire end comes off in a view (REV-286)
    } else if (d.kind === 'pendingPin') {
      // the wire tool (and its bar) comes up as soon as the drag starts; finishing the wire goes
      // back to select. The wire's style is taken first, while the selection still counts.
      startWire(specFromHit(d.hit, down.w));
      const ws = state.wire;
      ws.back = 'select';
      setTool('wire');
      state.wire = ws;
      state.drag = { kind: 'pinwire' };
    } else if (d.kind === 'pendingReorder' || d.kind === 'pendingConn') {
      // what moves (8.10): a picked pin drags all the picked pins; a group's or sub-group's name
      // drags its block; a connector's name its block on that side
      const pk = boxPicks();
      let pins = d.kind === 'pendingConn' ? sidePins(d.comp, d.side).filter((p) => p.conn === d.cid).map((p) => p.id)
        : d.run || (pk && pk.comp === d.comp && pk.pins.includes(d.pin) ? pk.pins : [d.pin]);
      // a plug and jack pair: the grabbed half's rows move, and the other half follows them
      // (mateSync), so a row reorders as one (REV-238)
      if (d.comp.mate) { const h = mateHalfOf(d.pin); pins = [...new Set(pins.flatMap((id) => mateRow(d.comp, id)))].filter((id) => mateHalfOf(id) === h); }
      const lay = boxLayout(d.comp);
      const plain = !state.modCtrl && !state.modShift;
      const y0 = invXf(d.comp, symbolFor(d.comp), down.w.x, down.w.y).y;
      // a name dragged that's part of the pick takes the whole pick along (REV-252)
      if (plain && pk && pk.comp === d.comp && pins.every((id) => pk.pins.includes(id))) pins = d.comp.mate ? pins : pk.pins;
      // a plug and jack pair's rows dragged with no key held move freely, leaving blank rows (REV-253)
      if (plain && d.comp.mate) {
        state.drag = { kind: 'matefree', comp: d.comp, pins, y0, n: 0, base: structuredClone(d.comp.mate), pre: dragPre() };
        return;
      }
      // whole connector and group blocks (by a name or a picked pin), one or several, dragged with no
      // key held move freely up and down, nothing reordered (REV-217, REV-252); Shift reorders,
      // Ctrl moves out of where it is
      // pins (or whole sub-groups, groups and connectors) dragged with no key held move freely up
      // and down, trading places with blank rows (REV-264, REV-320); Shift reorders, Ctrl moves them out
      if (plain && slotUnits(d.comp, pins)) {
        state.drag = { kind: 'pinfree', comp: d.comp, pins, y0, n: 0, base: { slots: d.comp.slots ? structuredClone(d.comp.slots) : null, gaps: d.comp.gaps ? structuredClone(d.comp.gaps) : null }, pre: dragPre() };
        return;
      }
      // a partial pick over more than one group steps each group's pins, a row at a time (REV-252)
      const pkIds = pk && pk.comp === d.comp && pk.pins.includes(d.pin) ? pk.pins : null;
      if (plain && pkIds && new Set(d.comp.pins.filter((p) => pkIds.includes(p.id)).map((p) => `${p.side}|${p.conn || ''}|${p.group || ''}|${p.sub || ''}`)).size > 1) {
        state.drag = { kind: 'stepeach', comp: d.comp, pins: pkIds, y0, n: 0, base: JSON.parse(JSON.stringify({ pins: d.comp.pins, conns: d.comp.conns || [], groups: d.comp.groups || [] })), pre: dragPre() };
        return;
      }
      const grab = d.kind === 'pendingConn' ? pins.find((id) => lay.rows.has(id)) : d.pin;
      const mv = grab != null && pinMove(d.comp, pins, grab);
      if (mv) {
        const gp = d.comp.pins.find((p) => p.id === mv.grab);
        state.drag = { kind: 'reorder', comp: d.comp, pin: mv.grab, pins: mv.unitPins.map((p) => p.id), sub: d.sub || null, cid: d.cid || null, mv, ghosts: true,
          snap: snapshot(), ...liveGrab(d.comp, lay.rows.get(mv.grab) ?? 0, gp?.side || 'L') };
      } else state.drag = { kind: 'none' };
    } else if (d.kind === 'pendingEnd') {
      // pull the end off its connection: it rides on a temporary loose end until released
      const snap = snapshot();
      const P = snapP(w);
      const node = addComp('N', P.x, P.y, { auto: true });
      d.wire[d.end] = { c: node.id, p: '1' };
      cleanupNodes();
      state.drag = { kind: 'wend', wire: d.wire, end: d.end, node, snap };
      touch();
    } else if (d.kind === 'pendingGang') {
      // every wire end on the point comes off it together, riding on one temporary end (REV-8)
      const snap = snapshot(), src = { ...d.wire[d.end] }, srcPos = wireEndSpot(d.wire, d.end);
      const ends = [];
      for (const x of state.doc.wires) for (const e2 of ['a', 'b']) if (x[e2].c === src.c && x[e2].p === src.p) ends.push({ wire: x, end: e2 });
      const P = snapP(w);
      const node = addComp('N', P.x, P.y, { auto: true });
      for (const o of ends) o.wire[o.end] = { c: node.id, p: '1' };
      cleanupNodes();
      state.drag = { kind: 'gang', ends, src, srcPos: { x: srcPos.x, y: srcPos.y }, node, snap, wire: null };
      touch();
    } else if (d.kind === 'pendingLeader') {
      checkpoint();
      // a press on the line pulls a new bend out of it there (REV-397)
      let node = d.node;
      if (d.insert != null) {
        const c = d.comp, pts = (c.leader.pts = [...(c.leader.pts || [])]);
        node = Math.max(0, Math.min(pts.length, d.insert));
        pts.splice(node, 0, { dx: Math.round(w.x * 2) / 2 - c.x, dy: Math.round(w.y * 2) / 2 - c.y });
      }
      state.drag = { kind: 'leader', comp: d.comp, node };
    } else if (d.kind === 'pendingCableLabel') {
      state.drag = startLabelDrag(d, d.cable, true);
    } else if (d.kind === 'pendingRoute') {
      // dragging along a cable's bundle pulls a new route point out of it
      const snap = snapshot();
      const P = snapP(down.w);
      const i = insertRoutePt(d.cable, d.seg, P);
      if (i < 0) { state.drag = { kind: 'move', start: P, m: collectMovable(), moved: false, pre }; return; }
      pushUndo(snap);
      ensureCableSel(d.cable);
      state.drag = { kind: 'move', start: P, m: { comps: [], pts: [{ arr: d.cable.pts, i, x: P.x, y: P.y }] }, moved: true };
      touch();
    } else if (d.kind === 'pendingBend') {
      // dragging a wire (or a cable conductor's lead) pulls a new bend point out of it
      const snap = snapshot();
      const P = snapP(down.w);
      const r = insertBend(d.wire, d.seg, P);
      if (!r) { state.drag = { kind: 'none' }; return; }
      pushUndo(snap);
      if (r.item.t === 'cp') clickSel({ t: 'wire', id: d.wire.id }, false);
      else { const cb = getCable(r.item.id); if (cb) ensureCableSel(cb); }
      state.drag = { kind: 'move', start: P, m: { comps: [], pts: [{ arr: r.arr, i: r.i, x: P.x, y: P.y }] }, moved: true };
      touch();
    } else if (d.kind === 'pendingLabel') {
      state.drag = startLabelDrag(d, d.wire, false);
    }
    if (state.drag && state.drag !== d) { state.drag.conn = conn; state.drag.pre = pre; updateCursor(); }
  }
  const dd = state.drag;
  if (notesDragMove(dd, w)) { /* notes.js */ } else if (dd.kind === 'move') {
    // REV-383: only note flags moving: half a grid step at a time
    const half = !!dd.m?.comps.length && !dd.m.pts.length && dd.m.comps.every((o) => isFlag(o.c));
    const R = dd.raw || dd.start, P = snapP(w), dx = half ? Math.round((w.x - R.x) * 2) / 2 : P.x - dd.start.x, dy = half ? Math.round((w.y - R.y) * 2) / 2 : P.y - dd.start.y;
    if (!dd.moved) {
      if (!dx && !dy) return;
      checkpoint(); dd.moved = true;
      if (dd.detach) dd.m = detachSelection();
      dd.ok = { dx: 0, dy: 0 }; dd.j0 = viewJoinsAt();
    }
    applyMove(dd.m, dx, dy);
    // in a view the parts stop where their pins would meet another's, or part from a joined one (REV-286)
    if (viewOn() && dd.ok) {
      reindex();
      if (viewJoinsOk(dd.j0)) dd.ok = { dx, dy };
      else { applyMove(dd.m, dd.ok.dx, dd.ok.dy); if (!dd.refused) { dd.refused = true; flash(); } }
    }
    touch();
  } else if (dd.kind === 'leader') {
    // a leader's dot snaps to half a grid step (REV-109)
    const c = dd.comp, dx = Math.round(w.x * 2) / 2 - c.x, dy = Math.round(w.y * 2) / 2 - c.y;
    const p = dd.node != null ? c.leader.pts?.[dd.node] : c.leader; // a bend (REV-397) or the end
    if (p && (dx !== p.dx || dy !== p.dy)) { p.dx = dx; p.dy = dy; touch(); }
  } else if (dd.kind === 'label' || dd.kind === 'cblabel') {
    // a label slides along its wire (or cable), onto whichever stretch the pointer is nearest
    const o = dd.kind === 'label' ? dd.wire : dd.cable;
    // the label's centre follows the pointer along the wire, from where it was grabbed, right up to
    // and onto a bend point; past the bend it turns onto the next stretch (REV-277: no limits short
    // of the ends, REV-269, and no offset from where the label sits beside the wire)
    // one label to a stretch (REV-314): on a stretch another label has, it stays at the end of its own
    const P = dd.kind === 'label' ? wirePath(o) : cableSpine(o), at = dd.spot || o;
    const q = { x: w.x - (dd.off?.x || 0), y: w.y - (dd.off?.y || 0) };
    let best = dd.kind === 'label' ? nearestSeg(P, q, hiddenSegs(o, P)) : nearestSeg(P, q, calloutSegs(P));
    const all = labelLayouts(o, dd.kind === 'cblabel'), mine = all.find((x) => x.at === at)?.L.seg;
    if (best && mine != null && best.i !== mine && all.some((x) => x.at !== at && x.L.seg === best.i)) best = { i: mine, t: distSeg(q, P[mine], P[mine + 1]).t };
    if (best && (best.i !== at.labelSeg || best.t !== at.labelT)) { at.labelSeg = best.i; at.labelT = best.t; touch(); }
  } else if (dd.kind === 'freeblock' || dd.kind === 'matefree' || dd.kind === 'stepeach' || dd.kind === 'pinfree') {
    // to the grid row under the pointer, worked out from the box as the drag found it; as far as
    // it can go when the pointer is past that (REV-217, REV-252, REV-253)
    const c = dd.comp, l = invXf(c, symbolFor(c), w.x, w.y);
    const want = Math.round(l.y - dd.y0);
    if (want !== dd.n) {
      const reset = () => {
        if (dd.kind === 'pinfree') {
          if (dd.base.slots) c.slots = structuredClone(dd.base.slots); else delete c.slots;
          if (dd.base.gaps) c.gaps = structuredClone(dd.base.gaps); else delete c.gaps;
        }
        else if (dd.kind === 'matefree') c.mate = structuredClone(dd.base);
        else { const b = JSON.parse(JSON.stringify(dd.base)); c.pins = b.pins; c.conns = b.conns; c.groups = b.groups; }
      };
      reset();
      const dir = Math.sign(want);
      let got = 0;
      for (let i = 0; i < Math.abs(want); i++) {
        const ok = dd.kind === 'matefree' ? mateFreeMove(c, dd.pins, dir)
          : dd.kind === 'pinfree' ? slotMove(c, dd.pins, dir) : stepMoveEach(c, dd.pins, dir, false);
        if (!ok) break;
        got += dir;
      }
      dd.n = want;
      touch();
    }
  } else if (dd.kind === 'reorder') {
    // the pins (or the connector) show at the valid place nearest the pointer (LRU-203)
    liveDrag(dd, w);
  } else if (dd.kind === 'wend' || dd.kind === 'gang') {
    const P = snapP(w);
    if (dd.node.x !== P.x || dd.node.y !== P.y) { dd.node.x = P.x; dd.node.y = P.y; touch(); }
    state.hover = endTargetAt(dd, w);
    invalidate();
  } else if (dd.kind === 'marquee') {
    dd.x1 = w.x; dd.y1 = w.y;
    invalidate();
  } else if (dd.kind === 'pinwire') {
    state.hover = hitTest(w, 'wire');
    invalidate();
  }
}

// A pin, group or connector drag (8.10): a ghost of what moves stays where it was, and it shows
// put in at the valid place nearest the pointer, worked out afresh from the box as it was when the
// drag started (mv), so the result depends only on where the pointer is. A plain drag reorders;
// with Ctrl down it re-homes (LRU-204). The drop makes it final (dropMove).
// liveGrab: where on the dragged thing it was grabbed, kept for the whole drag. `row` is the grabbed
// pin's display row and `side` its side; dy is the pointer's height above that row, and dx its
// distance in from the box's edge on that side, so the block only goes to the other side once it
// is dragged across the middle from where it was grabbed (REV-91).
function liveGrab(c, row, side) {
  const sym = symbolFor(c), l = invXf(c, sym, down.w.x, down.w.y);
  return { dy: l.y - row, dx: side === 'L' ? Math.max(0, l.x) : Math.min(0, l.x - sym.box.inner), geo: { ...sym.box } };
}
function liveDrag(dd, w) {
  const c = dd.comp, mv = dd.mv, sym = symbolFor(c), l = invXf(c, sym, w.x, w.y), g = dd.geo;
  // a plug and jack pair's rows stay on the half they're dragged on: only the height counts (REV-238)
  const side = c.mate ? mv.unitPins[0].side : l.x - dd.dx < g.inner / 2 ? 'L' : 'R', y = l.y - dd.dy;
  // how deep the pointer asks for (LRU-205): over the box, a sub-group; on the leaders' inner half,
  // a group; their outer half, a connector; past the pin tips, out of the connector
  const out = side === 'L' ? -l.x : l.x - g.inner, lead = side === 'L' ? g.LL : g.RL;
  const depth = out < 0 ? 3 : out < lead / 2 ? 2 : out <= lead ? 1 : 0;
  const rehome = !!state.modCtrl && !lruLocked(c) && !c.mate;
  const best = nearestSlot(mv, rehome, side, y, depth);
  const key = best ? JSON.stringify(best.slot) : 'home';
  if (key === dd.key) return;
  dd.key = key; dd.slot = best ? best.slot : null;
  if (best) { c.pins = best.placed.pins; c.groups = best.placed.groups; c.conns = best.placed.conns; moveGaps(mv); } else restoreMove(mv); // (its blank rows from the box as the drag found it: REV-265)
  if (mv.mateOrder) c.mate.order = [...mv.mateOrder];
  touch();
}
// The drop: the move made final (no ghosts), as one undo step, none if it changed nothing. Parts
// that a plain drag can't move together say how to.
function dropMove(d) {
  const mv = d.mv;
  if (d.slot) commitMove(mv, d.slot); else restoreMove(mv);
  if (mv.mateOrder) mv.comp.mate.order = [...mv.mateOrder];
  d.ghosts = false;
  touch();
  if (!d.slot && !mv.kind) notify('These are different kinds of parts: pick pins, sub-groups or groups alone to move them.');
  else if (!d.slot && (!mv.shared || mv.sides.size > 1) && !state.modCtrl) notify('These pins are in different places: hold Ctrl to move them all to one place.');
  pushUndoIfChanged(d.snap);
}

// What a drag may change, taken as it starts: the drawing (unless `doc` is false), the history and
// the selection.
function dragPre(doc = true) {
  return { snap: doc ? snapshot() : null, undoLen: undoStack.length, redo: redoStack.slice(),
    sel: new Map(state.sel), pick: state.pick };
}
// Esc during a drag cancels it: the drawing, the selection and the history go back to how they were
// before it started, leaving no undo step (8.3). A wire being dragged out of a pin is dropped.
function cancelDrag() {
  const d = state.drag;
  if (!d || d.kind.startsWith('pending') || d.kind === 'wiredrag' || !d.pre) { state.drag = null; down = null; updateCursor(); return !!d; }
  state.drag = null; down = null;
  const pre = d.pre;
  if (d.kind === 'pinwire') { state.wire = null; setTool('select'); }
  if (pre.snap) {
    revertTo(pre.snap);
    undoStack.length = Math.min(undoStack.length, pre.undoLen);
    redoStack.length = 0; redoStack.push(...pre.redo);
  }
  state.sel = pre.sel; state.pick = pre.pick;
  state.hover = null;
  if (pre.snap) touch();
  emit(); invalidate(); updateCursor();
  return true;
}

function onPointerUp(e) {
  let d = state.drag;
  state.drag = null;
  liveRestore(); // the drag's live re-routes off: its own result is what's kept (REV-354)
  if (typeof scheduleReroute === 'function') scheduleReroute(); // a finished move is checked now (REV-352)
  // Shift-click on a selected wire's end pulls it off (REV-9); on an unselected wire it adds the
  // wire to the selection, as any Shift-click does
  // Shift-click on a connection with wires on it (REV-9): with nothing selected it pulls the top
  // wire's end off; once anything is selected, Shift-click adds to the selection instead, as it
  // does everywhere (the splice, the part, or the wire whose end was clicked)
  if (d && d.kind === 'pendingGang') {
    if (!state.sel.size) { pullEndOff(d.wire, d.end); return; }
    if (d.splice) { clickSel({ t: 'comp', id: d.splice.id }, 'add'); emit(); invalidate(); return; }
    if (!d.fallback) { clickSel({ t: 'wire', id: d.wire.id }, 'add'); emit(); invalidate(); return; }
  }
  // a press on a wire's end that didn't become a drag: the click it would have been (REV-8)
  if (d && (d.kind === 'pendingEnd' || d.kind === 'pendingGang') && d.fallback) d = d.fallback;
  const { w } = eventPos(e);
  // a click or marquee on the canvas is a pick made there: an inspector list's hold ends, so the
  // panel follows the canvas even when the pick comes out the same (REV-360)
  if (d && (d.kind.startsWith('pending') || d.kind === 'marquee') && typeof listHold !== 'undefined') listHold = null;
  if (d && d.kind === 'leader') tidyLeader(d.comp); // REV-397
  if (d) {
    if (notesUp(d)) { /* notes.js: a note moved, a part resized */ } else if (d.kind === 'pinwire' && state.wire) {
      // dragged out of a pin: a connection finishes the wire; empty canvas places a control point
      // and drawing carries on with the wire tool, returning to select when the wire is done
      const spec = specFromHit(hitTest(w, 'wire'), w);
      if (spec.ref || spec.split) commitWire(spec);
      else {
        const ws = state.wire;
        ws.back = 'select';
        if (!eqP(specPos(ws.start), spec.pos)) ws.pts.push(spec.pos);
        setTool('wire');
        state.wire = ws;
      }
    }
    else if ((d.kind === 'pendingLabel' || d.kind === 'pendingCableLabel') && d.alt) dropLabelCopy(d.wire || d.cable, d.k); // an Alt-click on a copy takes it away (REV-314)
    else if ((d.kind === 'label' || d.kind === 'cblabel') && d.copied) keepLabelCopy(d);
    else if (d.modSel && d.kind.startsWith('pending')) modClick(d.modSel.m, d.modSel.mode); // a Ctrl or Shift click (REV-172)
    else if (d.kind === 'wend') { finishEndDrag(d, w); if (collapseNodes()) touch(); }
    else if (d.kind === 'gang') { finishGangDrag(d, w); if (collapseNodes()) touch(); }
    else if (d.kind === 'move' && d.moved) { if (tidyMoved(d.m) | collapseNodes()) touch(); } // nodes dropped on each other become one
    else if (d.kind === 'reorder') dropMove(d);
    else if (['freeblock', 'matefree', 'stepeach', 'pinfree'].includes(d.kind)) pushUndoIfChanged(d.pre.snap);
    // a click on a group's name picks the group's pins on that side of the box (REV-256), in every
    // connector there, hidden pins included;
    // a click on a connector's header picks all its pins, on both sides, hidden ones included
    else if (d.kind === 'pendingReorder' && d.run) pickPins(d.comp, d.sub ? memberPins(d.comp, 'sub', d.sub, d.side) : memberPins(d.comp, 'group', d.group, d.side), d.mode, false, d.sub ? { key: 'sub', id: d.sub } : { key: 'group', id: d.group });
    else if (d.kind === 'pendingArea') {
      // REV-340: the LRU not selected is selected (alone, nothing picked); on the selected LRU a
      // connector's area picks all its pins, and the space between connectors picks none
      if (!editingBox(d.comp)) { if (d.mode) clickSel({ t: 'comp', id: d.comp.id }, d.mode); else { selectOnly({ t: 'comp', id: d.comp.id }); state.pick = null; } }
      // only that side's part of the connector, as a group's name picks its own side (REV-342)
      else if (d.conn) { pickPins(d.comp, memberPins(d.comp, 'conn', d.conn, d.side), d.mode, false, { key: 'conn', id: d.conn }); if (state.pick) state.pick.side = d.side; }
      else if (!d.mode) state.pick = null;
    }
    else if (d.kind === 'pendingConn') {
      pickPins(d.comp, memberPins(d.comp, 'conn', d.cid), d.mode, false, { key: 'conn', id: d.cid });
      if (state.pick) state.pick.side = d.side; // the half clicked: the one the arrows move (REV-179)
    }
    else if (d.kind === 'pendingReorder') pickPin(d.comp, d.pin, d.mode);
    else if (d.kind === 'wiredrag') {
      // released somewhere else after dragging out: the wire ends here
      const last = state.wire && (state.wire.pts.at(-1) || specPos(state.wire.start));
      if (d.moved && state.wire && !eqP(last, snapP(w))) wireStep(w);
    }
    else if (d.kind === 'pendingEnd' && d.mod) modClick(d.mod, 'toggle'); // a Ctrl-click on a wire's end
    else if (d.kind === 'pendingEnd' && d.click) clickSel(d.click, d.mode); // a click on a free wire end selects its wire
    else if (d.kind === 'pendingSplice' && d.mode) clickSel({ t: 'comp', id: d.hit.comp.id }, d.mode); // Ctrl/Shift-click on a splice
    else if (d.kind === 'pendingPin' && d.mod) modClick(d.mod, 'toggle'); // a Ctrl-click on a wire's end
    else if (d.kind === 'pendingPin' && d.keep) { /* a click on a selected wire's end: it stays selected */ }
    else if (d.kind === 'pendingPin' && d.hit.t === 'spin' && d.hit.wire) clickSel({ t: 'wire', id: d.hit.wire.id }, down?.mode);
    else if (d.kind === 'pendingPin' && d.hit.t === 'spin') { if (down?.mode) clickCable(d.hit.cable, down.mode); else selectCable(d.hit.cable); }
    else if (d.kind === 'pendingPin') {
      // a click on a pin's connection mark: on a black box it picks the pin (selecting the box if it
      // isn't the one thing selected); on any other part it selects the part
      const c = d.hit.comp, it = itemFromHit(d.hit);
      if (kindOf(c) === 'box' && editingBox(c)) pickPin(c, d.hit.pin, down?.mode);
      else if (down?.mode) clickSel(it, down.mode);
      else { selectOnly(it); if (kindOf(c) === 'box') pickPin(c, d.hit.pin); }
    } else if (d.kind === 'pendingMove' && d.mod) {
      modClick(d.mod, down?.mode); // Ctrl-click toggles, Shift-click adds
    } else if (d.kind === 'pendingMove' && (down?.hit?.t === 'flabel' || down?.hit?.t === 'plabel') && kindOf(down.hit.comp) === 'box') {
      // a click on a box's pin number or function selects the box with that pin picked
      selectOnly({ t: 'comp', id: down.hit.comp.id });
      pickPin(down.hit.comp, down.hit.pin);
    } else if (d.kind === 'pendingMove' && d.handle) {
      clickHandle(d.handle);
    } else if (d.kind === 'pendingMove' && state.sel.size > 1) {
      selectOnly(itemFromHit(down.hit));
    } else if (d.kind === 'pendingMove' && down?.hit?.comp && kindOf(down.hit.comp) === 'box') {
      state.pick = null; // a click on the box's body (its move handle) selects it alone, with no pins picked
    } else if (d.kind === 'marquee') {
      const r = marqueeRect(d), dragged = r.x1 - r.x0 > 0.2 || r.y1 - r.y0 > 0.2;
      if (d.pickBox) {
        // a box that takes no pin at all acts as if the LRU weren't selected (REV-340): the LRU is
        // dropped and the box selects whatever it would on empty canvas
        if (dragged) { if (!marqueePick(d.pickBox, r, marqueeCrossing(d), d.mode)) { state.pick = null; selectOnly(null); marqueeSelect(r, marqueeCrossing(d)); } }
        else if (!d.mode) { state.pick = null; selectOnly(null); }
      } else if (dragged) {
        state.sel = new Map(d.base);
        marqueeSelect(r, marqueeCrossing(d));
      }
    }
  }
  down = null;
  state.hover = hoverAt(w);
  emit(); invalidate(); updateCursor();
}

// Only the vertical direction counts: dragging top to bottom (left or right) selects what's fully
// inside; dragging bottom to top makes a crossing selection.
const marqueeCrossing = (d) => d.y1 < d.y0;
const marqueeRect = (d) => ({ x0: Math.min(d.x0, d.x1), y0: Math.min(d.y0, d.y1), x1: Math.max(d.x0, d.x1), y1: Math.max(d.y0, d.y1) });
// Does segment a-b touch rectangle r? (Liang-Barsky clip)
function segHitsRect(a, b, r) {
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - r.x0], [dx, r.x1 - a.x], [-dy, a.y - r.y0], [dy, r.y1 - a.y]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
// Pick a box's pins with a selection box: a window takes leaders fully inside it, a crossing box
// takes any leader it touches. It picks pins only, never other objects. Shift adds to the pins
// already picked; Ctrl toggles the pins it takes.
function marqueePick(c, r, crossing, mode) {
  const sym = symbolFor(c);
  const inside = (p) => inRect(p.x, p.y, r);
  const hits = sym.pins.filter((p) => {
    const [tip, edge] = leaderEnds(c, sym, p);
    return crossing ? segHitsRect(tip, edge, r) : inside(tip) && inside(edge);
  }).map((p) => p.id);
  const cur = mode ? boxPicks()?.pins || [] : [];
  const pins = mode === 'toggle' ? [...cur.filter((id) => !hits.includes(id)), ...hits.filter((id) => !cur.includes(id))]
    : [...cur, ...hits.filter((id) => !cur.includes(id))];
  state.pick = pins.length ? { comp: c.id, pins, anchor: hits[hits.length - 1] ?? state.pick?.anchor } : null;
  return hits.length;
}
// Window selection takes what lies fully inside r; crossing selection takes anything that touches it.
function marqueeSelect(r, crossing) {
  const inside = (p) => inRect(p.x, p.y, r), wasSel = new Set(state.sel.keys());
  const touches = (P) => P.some((p, i) => i < P.length - 1 && segHitsRect(p, P[i + 1], r));
  for (const c of state.doc.comps) {
    const b = worldBounds(c);
    const hit = crossing ? b.x0 <= r.x1 && b.x1 >= r.x0 && b.y0 <= r.y1 && b.y1 >= r.y0
      : inside({ x: b.x0, y: b.y0 }) && inside({ x: b.x1, y: b.y1 });
    if (hit && !isLocked(c)) state.sel.set(`c${c.id}`, { t: 'comp', id: c.id }); // (a locked part is clicked to pick it: REV-403)
  }
  const pick = (wire) => state.sel.set(`w${wire.id}`, { t: 'wire', id: wire.id });
  for (const wire of state.doc.wires) {
    const path = wirePath(wire);
    if (!path.length) continue;
    const cb = wire.cable != null ? getCable(wire.cable) : null;
    if (crossing) { if (wireRuns(wire, path).some(touches)) pick(wire); }
    else if (path.every(inside) && (!cb || cableSpine(cb).every(inside))) pick(wire);
  }
  // a crossing box that touches a cable's bundle takes the whole cable; one that only crosses its
  // conductors' leads takes those conductors, all of them too, as conductors (REV-278)
  for (const cb of state.doc.cables) {
    const ms = cableMembers(cb);
    if (!ms.length) continue;
    const sheath = crossing ? touches(cableSpine(cb)) : cableSpine(cb).every(inside);
    if (sheath) { ms.forEach(pick); condOnly.delete(cb.id); }
    else if (ms.every(isWireSel)) { if (!isCableSel(cb) || ms.some((m) => !wasSel.has(`w${m.id}`))) condOnly.add(cb.id); }
  }
  if (crossing) return;
  // A window box also takes the bend points (and cable route points) inside it, so they move
  // together with the selected parts. Not for a crossing box: it selects the whole wire instead.
  for (const wire of state.doc.wires) {
    if (isWireSel(wire)) continue;
    wire.pts.forEach((p, i) => { if (inside(p)) state.sel.set(`p${wire.id}:${i}`, { t: 'cp', id: wire.id, i }); });
  }
  for (const cb of state.doc.cables) {
    if (isCableSel(cb)) continue;
    cb.pts.forEach((p, i) => { if (inside(p)) state.sel.set(`q${cb.id}:${i}`, { t: 'tp', id: cb.id, i }); });
  }
}

// What a dragged wire end would connect to, ignoring the wire itself and its loose end.
function endTargetAt(d, w) {
  const { comps, wires } = state.doc;
  state.doc.comps = comps.filter((c) => c !== d.node);
  state.doc.wires = wires.filter((x) => x !== d.wire);
  // the boxes are drawn for this look without the dragged wire, so a pin only it was on hides:
  // those drawings go in a scratch cache, never the one the canvas draws from (REV-152)
  const cache = symCache;
  symCache = new Map();
  try { return hitTest(w, 'wire'); } finally { state.doc.comps = comps; state.doc.wires = wires; symCache = cache; }
}
// Shift-drag's drop (REV-8): onto a pin or shield end that already has wire ends on it, the two
// sets swap (the ends that were there go back to where the drag started); anywhere else the ends
// simply move there, together. Dropped on empty canvas they stay joined at a loose point.
// Take a wire's end off what it is on and leave it loose, one grid step back along the wire so it
// shows clear of the point it left (REV-9). A wire too short for that is left alone.
function pullEndOff(wire, end) {
  const path = wirePath(wire);
  if (path.length < 2) { flash(); return; }
  const P = end === 'a' ? path[0] : path[path.length - 1], Q = end === 'a' ? path[1] : path[path.length - 2];
  const L = dist(P, Q);
  if (L <= 1) { flash(); return; }
  const at = { x: Math.round(P.x + (Q.x - P.x) / L), y: Math.round(P.y + (Q.y - P.y) / L) };
  if (eqP(at, P)) { flash(); return; }
  change(() => {
    const n = addComp('N', at.x, at.y, { auto: true });
    wire[end] = { c: n.id, p: '1' };
    cleanupNodes();
  });
  emit(); invalidate();
}
function finishGangDrag(d, w) {
  state.routeFree = true; // (REV-352)
  const moving = new Set(d.ends.map((o) => o.wire));
  const { comps, wires } = state.doc;
  state.doc.comps = comps.filter((c) => c !== d.node);
  state.doc.wires = wires.filter((x) => !moving.has(x));
  let h;
  try { h = hitTest(w, 'wire'); } finally { state.doc.comps = comps; state.doc.wires = wires; }
  const P = snapP(w);
  let ref = null;
  if (h && (h.t === 'pin' || h.t === 'spin')) ref = specFromHit(h, w).ref;
  else if (h && h.t === 'wire') ref = spliceInto(h.wire, h.seg, P);
  else {
    const ex = state.doc.comps.find((c) => c !== d.node && isPointish(c) && c.x === P.x && c.y === P.y);
    if (ex) ref = { c: ex.id, p: '1' };
  }
  if (ref && moving.has(getWire(ref.c))) ref = null; // not onto a moving wire's own shield
  if (ref && d.ends.some((o) => selfJoin(o.wire, o.end, ref))) ref = null; // no wire onto its own other end (REV-44)
  const same = ref && ref.c === d.src.c && ref.p === d.src.p;
  if (!ref || same) {
    if (same) { revertTo(d.snap); touch(); return; } // back where it started: nothing changes
  } else {
    // ends already on the target (other wires) go to where the drag started: a swap
    if (h && (h.t === 'pin' || h.t === 'spin')) {
      let back = d.src;
      if (!isShieldPin(back) && !getComp(back.c)) back = { c: addComp('N', d.srcPos.x, d.srcPos.y, { auto: true }).id, p: '1' };
      for (const x of state.doc.wires) {
        if (moving.has(x)) continue;
        for (const e2 of ['a', 'b']) if (x[e2].c === ref.c && x[e2].p === ref.p) x[e2] = { ...back };
      }
    }
    for (const o of d.ends) o.wire[o.end] = { ...ref };
  }
  // a wire whose two ends now meet with no route between them would shrink to nothing
  if (state.doc.wires.some((x) => x.a.c === x.b.c && x.a.p === x.b.p && !x.pts.length)) { revertTo(d.snap); touch(); return; }
  cleanupNodes();
  pushUndo(d.snap);
  touch();
}
function finishEndDrag(d, w) {
  state.routeFree = true; // a wire end put somewhere else is the user's route (REV-352)
  const h = endTargetAt(d, w), P = snapP(w);
  let ref = null;
  if (h && (h.t === 'pin' || h.t === 'spin')) ref = specFromHit(h, w).ref;
  else if (h && h.t === 'wire') ref = spliceInto(h.wire, h.seg, P);
  else {
    const ex = state.doc.comps.find((c) => c !== d.node && isPointish(c) && c.x === P.x && c.y === P.y);
    if (ex) ref = { c: ex.id, p: '1' };
  }
  if (ref && ref.c === d.wire.id) ref = null; // not onto its own shield
  if (selfJoin(d.wire, d.end, ref)) ref = null; // nor onto its own other end: a wire never connects to itself (REV-44)
  if (ref) d.wire[d.end] = ref;
  const other = d.wire[d.end === 'a' ? 'b' : 'a'], mine = d.wire[d.end];
  if (!d.wire.pts.length && ((other.c === mine.c && other.p === mine.p) || eqP(pinWorld(other), pinWorld(mine)))) { // shrank to nothing
    revertTo(d.snap); touch();
    return;
  }
  cleanupNodes();
  pushUndo(d.snap);
  selectOnly({ t: 'wire', id: d.wire.id });
  touch();
}

function hoverAt(w) {
  if (state.tool === 'wire') return hitTest(w, 'wire');
  if (state.tool === 'conductor') return condHit(w) || null;
  if (state.tool !== 'select') return null;
  const h = hitTest(w);
  // an LRU not selected is one thing (REV-340): its numbers, functions and connectors all show the
  // LRU's halo, as a click on any of them selects it. Its pins' connection points stay live, as
  // before (REV-343): one lights on hover, a drag from it starts a wire, a click picks it
  if (h?.comp && kindOf(h.comp) === 'box' && !h.comp.mate && !editingBox(h.comp) && h.t === 'barea') return { t: 'barea', comp: h.comp };
  // on the selected LRU a connector's area picks its pins on that side: that side's block glows,
  // without a grab (REV-342)
  if (h?.t === 'barea' && h.conn) return { t: 'chead', comp: h.comp, conn: h.conn, side: h.side, area: true };
  return h;
}

function onDblClick(e) {
  const { w } = eventPos(e);
  if (state.tool === 'wire') { if (state.wire) finishLoose(); return; }
  if (state.tool === 'conductor') { condFinishLoose(); return; }
  if (state.tool !== 'select') return;
  // a text block's resize handle: set width or fit the text (REV-170)
  const rh = resizeHit(w);
  if (rh && kindOf(rh.comp) === 'text') { toggleTextWidth(rh.comp); return; }
  // a leader's bend: double-click removes it (REV-397)
  const lh = hitTest(w);
  if (lh?.t === 'leader' && lh.node != null) { change(() => { lh.comp.leader.pts.splice(lh.node, 1); if (!lh.comp.leader.pts.length) delete lh.comp.leader.pts; }); return; }
  // A black box's pin names and function labels edit the same way whether or not the box is
  // selected: double-click the text (or a pin's leader, for its name).
  for (let i = state.doc.comps.length - 1; i >= 0; i--) {
    const c = state.doc.comps[i];
    if (kindOf(c) !== 'box') continue;
    for (const it of compLabels(c)) {
      if (!onLabel(rectFrame(it.rect), w.x, w.y)) continue;
      if (it.type === 'pin') { openEditor({ kind: 'bpin', id: c.id, pin: it.pin, field: 'label' }); return; }
      if (it.type === 'func' && it.text) { openEditor({ kind: 'bpin', id: c.id, pin: it.pin, field: 'func' }); return; }
      if (it.type === 'cnlabel' && !c.mate) { openEditor({ kind: 'conn', id: c.id, conn: it.conn, side: it.side }); return; }
    }
  }
  const h = hitTest(w);
  if (!h) return;
  if (h.t === 'blead') { openEditor({ kind: 'bpin', id: h.comp.id, pin: h.pin, field: 'label' }); return; }
  const isBox = h.comp && kindOf(h.comp) === 'box';
  switch (h.t) {
    case 'cp': change(() => { removeCp(h.wire, h.i); state.sel.clear(); }); break;
    case 'tp': if (h.cable.pts.length > MIN_ROUTE_PTS) change(() => { removeRoutePt(h.cable, h.i); state.sel.clear(); }); break;
    case 'cblabel': case 'cable': openEditor({ kind: 'cable', id: h.cable.id }); break;
    case 'chead': openEditor({ kind: 'conn', id: h.comp.id, conn: h.conn, side: h.side }); break;
    case 'pin': case 'plabel':
      // a splice has no pin label of its own: its point edits the splice's name (REV-39)
      if (kindOf(h.comp) === 'node') { if (!isFreePoint(h.comp)) openEditor({ kind: 'comp', id: h.comp.id }); break; }
      openEditor(isBox ? { kind: 'bpin', id: h.comp.id, pin: h.pin, field: 'label' } : { kind: 'pin', id: h.comp.id, pin: h.pin });
      break;
    case 'flabel': openEditor({ kind: 'bpin', id: h.comp.id, pin: h.pin, field: 'func' }); break;
    case 'wire': openEditor({ kind: 'wire', id: h.wire.id, seg: h.seg }); break;
    case 'wlabel': openEditor({ kind: 'wire', id: h.wire.id }); break;
    case 'splice': openEditor({ kind: 'comp', id: h.comp.id }); break;
    case 'comp': case 'clabel': {
      if (kindOf(h.comp) === 'text') { focusLabelText(); break; }
      // a switch's body flips it to its next position; its label still edits the label (REV-421)
      if (h.t === 'comp' && flipSwitch(h.comp)) break;
      if (isNotes(h.comp)) { if (h.note != null) openNoteEditor(h.comp, h.note); break; }
      if (isFlag(h.comp)) { focusFlagText(); break; }
      if (isBox && h.t === 'comp') {
        const sym = symbolFor(h.comp);
        const l = invXf(h.comp, sym, w.x, w.y);
        const side = l.x < sym.box.inner / 2 ? 'L' : 'R';
        const p = h.comp.pins.find((p) => p.side === side && p.row === Math.round(l.y - 1));
        if (p) { openEditor({ kind: 'bpin', id: h.comp.id, pin: p.id, field: 'func' }); break; }
      }
      openEditor({ kind: 'comp', id: h.comp.id });
      break;
    }
  }
}

// ---------- keyboard ----------
// An arrow key as a one-grid step: [dx, dy].
const arrowDelta = (k) => [k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0];
function onKeyDown(e) {
  if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') trackMods(e);
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
  const k = e.key;
  if (e.ctrlKey || e.metaKey) {
    if (state.dup) { e.preventDefault(); return; } // copies being placed (REV-128): place or cancel first
    const kl = k.toLowerCase();
    if (kl === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (kl === 'y' || (kl === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    else if (kl === 's') { e.preventDefault(); state.actions.save?.(); }
    else if (kl === 'o') { e.preventDefault(); state.actions.open?.(); }
    else if (kl === 'a') { e.preventDefault(); selectAll(); }
    else if (kl === 'd') { e.preventDefault(); duplicateSel(); }
    else if (kl === 'l') { e.preventDefault(); toggleLockSel(); }
    else if (kl === 'g') { e.preventDefault(); if (e.shiftKey) ungroupPicked(); else groupPicked(); }
    else if (kl === 'j') { e.preventDefault(); if (e.shiftKey) unconnectPicked(); else connectPicked(); }
    // Ctrl + arrows: picked pins re-home one place (LRU-210); anything else moves alone, detached
    else if (k.startsWith('Arrow')) { e.preventDefault(); if (!arrowPins(k, true)) nudge(...arrowDelta(k), 'detach'); }
    // layer order (REV-30): Ctrl ] forward, Ctrl [ backward; with Shift, to the front or back
    else if (e.code === 'BracketRight') { e.preventDefault(); reorderSel(e.shiftKey ? 'front' : 'forward'); }
    else if (e.code === 'BracketLeft') { e.preventDefault(); reorderSel(e.shiftKey ? 'back' : 'backward'); }
    return;
  }
  if (e.altKey) return;
  // flags being placed (REV-148): Enter or Esc stops; nothing else but a space for panning
  if (state.flagPlace && (k === 'Enter' || k === 'Escape')) { e.preventDefault(); stopFlags(); return; }
  if (state.flagPlace && k !== ' ') { e.preventDefault(); return; }
  if (k === ' ') { e.preventDefault(); if (!state.spaceDown) { state.spaceDown = true; updateCursor(); } return; }
  if (k === 'Escape') { if (state.dup) cancelDup(); else if (state.drag) cancelDrag(); else cancelAction(); return; }
  if (state.dup) return; // copies being placed: nothing else until they're down or gone
  if (k === 'Tab') { e.preventDefault(); if (e.shiftKey) mirrorSel(); else rotateSel(1); return; }
  // Backspace is the bar's back button, in any mode that has one
  if (k === 'Backspace' && (state.tool === 'wire' || state.tool === 'conductor' || (state.tool === 'place' && !state.place.committed))) {
    e.preventDefault(); stepBack(); return;
  }
  if (k === 'Enter' && state.cond) { e.preventDefault(); condFinishLoose(); return; }
  if (k === 'Enter' && state.wire) { e.preventDefault(); finishLoose(); return; }
  if (k === 'Enter' && state.cableDraft) { e.preventDefault(); endCableRoute(); return; }
  if (state.tool === 'wire' && /^[0-9]$/.test(k)) {
    e.preventDefault();
    if (k === '1') flash(); // a one-conductor "cable" is just a wire
    else setCableN(Number(k));
    return;
  }
  // Backspace clears the selected wires' bends (REV-284); with no wire selected it deletes, like Delete
  if (k === 'Backspace' && !state.pick) { const r = clearBends(); if (r !== false) { e.preventDefault(); if (r === null) flash(); return; } }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
  if (k === 'Home') { e.preventDefault(); fitView(); return; }
  if ((k === 'u' || k === 'U') && state.tool === 'select' && !state.drag) { e.preventDefault(); tidyKey(); return; } // REV-408, REV-410
  if (k === 'Enter') { e.preventDefault(); editSelected(); return; }
  if (k === '?' || (k === '/' && e.shiftKey)) { state.actions.help?.(); return; }
  if (k === '/') { e.preventDefault(); return; } // kept for a general part search, not built yet
  if (k === '+') { e.preventDefault(); addPinAtEnd(); return; }
  // Shift+arrows move the selection without the nearest wire and cable nodes (REV-93)
  if (k.startsWith('Arrow')) { e.preventDefault(); if (!arrowPins(k, false, e.shiftKey) && !arrowNote(k)) nudge(...arrowDelta(k), e.shiftKey ? 'nonodes' : null); return; }
  if (k.length === 1 && /[a-z0-9]/i.test(k)) {
    e.preventDefault();
    if (k.toLowerCase() === 'w') { setTool('wire'); return; }
    pressSeqKey(k);
  }
}
function onKeyUp(e) {
  if (e.key === ' ') { state.spaceDown = false; updateCursor(); }
  if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') trackMods(e);
}
// Ctrl and Shift as they are now, so the cursor over a wire's end shows what a press would do
// (REV-31), changing as the key goes down or up.
function trackMods(e) {
  const ctrl = !!(e.ctrlKey || e.metaKey), shift = !!e.shiftKey;
  if (state.modCtrl === ctrl && state.modShift === shift) return;
  state.modCtrl = ctrl; state.modShift = shift;
  updateCursor();
  // Ctrl down or up mid-drag switches a pin drag between reorder and re-home at once
  if (state.drag?.kind === 'reorder' && state.mouse) liveDrag(state.drag, { x: state.mouse.x, y: state.mouse.y });
}

function initInteraction(canvas, editorEl) {
  state.canvas = canvas;
  state.editorEl = editorEl;
  canvas.tabIndex = 0;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', () => { state.drag = null; down = null; });
  canvas.addEventListener('pointerleave', () => { state.mouse.inside = false; if (!state.drag) { state.hover = null; invalidate(); } if (typeof updatePinTip === 'function') updatePinTip(); });
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => e.preventDefault());
  // a middle-button pan keeps focus where it is (see onPointerDown)
  canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const { sx, sy } = eventPos(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(sx, sy, Math.exp(-dy * 0.0015));
  }, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => { state.spaceDown = false; state.modCtrl = state.modShift = false; });
  bindEditor(editorEl);
  state.afterRender = positionEditor;
}
