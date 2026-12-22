// ---------- reference callouts (REV-326) ----------
// A wire, a cable, or one lead of a cable's conductor can be split on the drawing: where a run
// across the sheet isn't wanted, it stops in a squiggle and a label naming where it carries on, and
// starts again elsewhere. Only the drawing changes. The wire stays one wire, joined end to end:
// connections, tables and checks are as before.
//
// A split is two neighbouring points in the route (w.pts, or a cable's cb.pts): { ref: 'a' } ends
// the stub on the wire's A side, { ref: 'b' } starts the stub on its B side. The stretch between them
// isn't drawn or hit. Each is an ordinary bend point otherwise: dragged, carried along, kept square.
// The 'a' point keeps the route it hid (`keep`), so Join puts the wire back as it was. Each end's
// label: `lab` { text (blank: the far end's name), hid, pos (N, E, S, W; none: straight on) }.
// A wire or cable takes one split; a conductor one on each lead.
const isRefPt = (p) => !!p && (p.ref === 'a' || p.ref === 'b');
const CO_STUB = 3; // a stub runs this far out from its end, or to its first bend if that's nearer

// Path segments between a split's two ends: [i], P[i] the 'a' end and P[i + 1] the 'b' end.
function calloutSegs(P) {
  const out = [];
  for (let i = 0; i < P.length - 1; i++) if (P[i].ref === 'a' && P[i + 1].ref === 'b') out.push(i);
  return out;
}
// Every stretch of a wire's path that isn't drawn: inside its cable's band, and each split.
function hiddenSegs(w, P = wirePath(w)) {
  const out = calloutSegs(P), h = hiddenSeg(w);
  if (h >= 0 && !out.includes(h)) out.push(h);
  return out.sort((a, b) => a - b);
}
const skipSeg = (skip, i) => (Array.isArray(skip) ? skip.includes(i) : i === skip);

// A wire's splits: [{ i (its 'a' point in w.pts), lead ('A', 'B', or null: the wire's own) }].
// A shielded wire's split is its cable's.
function wireCallouts(w) {
  const L = condLayout(w), mid = L ? legSplit(w) : 0, out = [];
  w.pts.forEach((p, i) => { if (p.ref === 'a' && w.pts[i + 1]?.ref === 'b') out.push({ i, lead: L ? (i < mid ? 'A' : 'B') : null }); });
  return out;
}
const cableCallout = (cb) => cb.pts.findIndex((p, i) => p.ref === 'a' && cb.pts[i + 1]?.ref === 'b');
const hasCallout = (o, lead = null, isCable = false) => (isCable ? cableCallout(o) >= 0 : wireCallouts(o).some((c) => c.lead === lead));

// Where a split goes on route P (its end on the A side first): each stub keeps its route out to its
// first bend, or CO_STUB out where that bend is further; what's between is hidden. Returns the two
// ends and the bends they hide, or null where a splice sits on what would be hidden.
function placeBreak(P) {
  const n = P.length, B = P.slice(1, -1);
  const toward = (p, q, d) => { const l = dist(p, q) || 1; return { x: p.x + ((q.x - p.x) * d) / l, y: p.y + ((q.y - p.y) * d) / l }; };
  // a break end sits on the grid (REV-328): on a level or upright stretch it's rounded along the
  // stretch and stays on it; on a slanted one (a conductor's lead into its cable end) it goes to the
  // nearest grid point, so the piece left drawn ends square on the grid
  const snap = (p, q, r) => (p.y === q.y ? { x: Math.round(r.x), y: p.y } : p.x === q.x ? { x: p.x, y: Math.round(r.y) } : { x: Math.round(r.x), y: Math.round(r.y) });
  const out = (p, q, d) => snap(p, q, toward(p, q, d));
  let a, b, from = 0, to = B.length;
  if (!B.length) {
    const L = dist(P[0], P[1]), d = L >= 2 * CO_STUB + 2 ? CO_STUB : L / 3;
    a = out(P[0], P[1], d); b = out(P[1], P[0], d);
  } else {
    const L0 = dist(P[0], P[1]), Ln = dist(P[n - 1], P[n - 2]);
    if (L0 > CO_STUB) a = out(P[0], P[1], CO_STUB); else { a = { x: B[0].x, y: B[0].y }; from = 1; }
    if (Ln > CO_STUB) b = out(P[n - 1], P[n - 2], CO_STUB); else { b = { x: B[B.length - 1].x, y: B[B.length - 1].y }; to = B.length - 1; }
    if (to < from || eqP(a, b)) { // one bend, both stretches short: halfway along each
      a = out(P[0], P[1], L0 / 2); b = out(P[n - 1], P[n - 2], Ln / 2); from = 0; to = B.length;
    }
  }
  // rounding can't put both ends on one point, or an end on the wire's own end
  if (eqP(a, b) || eqP(a, P[0]) || eqP(b, P[n - 1])) {
    const L = dist(P[0], P[1]), M = dist(P[n - 1], P[n - 2]);
    a = toward(P[0], P[1], Math.min(CO_STUB, L / 2)); b = toward(P[n - 1], P[n - 2], Math.min(CO_STUB, M / 2));
  }
  const keep = B.slice(from, to);
  if (keep.some((p) => p.splice && getComp(p.splice))) return null;
  return { a: { x: a.x, y: a.y, ref: 'a', keep: keep.map((p) => ({ x: p.x, y: p.y })) }, b: { x: b.x, y: b.y, ref: 'b' } };
}

// ---------- labels kept in place ----------
// Where each of a wire's or cable's labels is (its own, then its copies), as points on the drawing.
function labelPoints(o, isCable) {
  const P = isCable ? cableSpine(o) : wirePath(o);
  if (P.length < 2) return labelSpots(o).map(() => null);
  return labelSpots(o).map((at) => {
    const i = Math.min(Math.max(0, at.labelSeg || 0), P.length - 2), t = at.labelT ?? 0.5;
    return { x: P[i].x + (P[i + 1].x - P[i].x) * t, y: P[i].y + (P[i + 1].y - P[i].y) * t };
  });
}
// The drawn stretches of a route, as runs of segment indices.
function segRuns(P, hid) {
  const runs = [];
  let cur = [];
  for (let i = 0; i < P.length - 1; i++) {
    if (hid.includes(i)) { if (cur.length) runs.push(cur); cur = []; continue; }
    cur.push(i);
  }
  if (cur.length) runs.push(cur);
  return runs;
}
// Put the labels back where they were (`before`, from labelPoints) on the route as it is now. A copy
// with nowhere to go, or on a stretch another label has, goes; the wire's own label, with nowhere to
// go, goes on `fallback` (a segment index). Each of `stubs` (segment indices) gets a label: a copy
// on its longest stretch when it has none (a split wire's label shows on both its pieces).
function respot(o, isCable, before, fallback = 0, stubs = []) {
  const P = isCable ? cableSpine(o) : wirePath(o);
  if (P.length < 2) return;
  const hid = isCable ? calloutSegs(P) : hiddenSegs(o, P), runs = segRuns(P, hid);
  const find = (q) => {
    if (!q) return null;
    let best = null;
    for (let i = 0; i < P.length - 1; i++) {
      if (hid.includes(i)) continue;
      const r = distSeg(q, P[i], P[i + 1]);
      if (r.d < 1e-6 && (!best || r.d < best.d)) best = { i, t: r.t, d: r.d };
    }
    return best;
  };
  const used = new Set(), copies = [];
  labelSpots(o).forEach((at, k) => {
    const f = find(before[k]);
    if (k === 0) {
      if (f) { at.labelSeg = f.i; at.labelT = f.t; } else { at.labelSeg = hid.includes(fallback) ? runs[0]?.[0] ?? 0 : fallback; at.labelT = 0.5; }
      used.add(at.labelSeg);
      return;
    }
    if (f && !used.has(f.i)) { at.labelSeg = f.i; at.labelT = f.t; used.add(f.i); copies.push(at); }
  });
  const text = isCable ? cableText(o) : wireText(o);
  if (text) {
    for (const s of stubs) {
      const run = runs.find((r) => r.includes(s));
      if (!run || run.some((i) => used.has(i))) continue;
      const best = run.reduce((m, i) => (dist(P[i], P[i + 1]) > dist(P[m], P[m + 1]) ? i : m), run[0]);
      copies.push({ labelSeg: best, labelT: 0.5 }); used.add(best);
    }
  }
  if (copies.length) o.labelCopies = copies; else delete o.labelCopies;
}

// ---------- split and join ----------
// The labels as they were before a split, kept on its 'a' point with the route then: a join that
// gives back that same route gives them back too.
const routeKey = (arr) => JSON.stringify(arr.map((p) => [p.x, p.y]));
const labelState = (o) => ({ labelSeg: o.labelSeg, labelT: o.labelT, labelCopies: o.labelCopies ? structuredClone(o.labelCopies) : undefined });
function restoreLabels(o, was) {
  for (const k of ['labelSeg', 'labelT', 'labelCopies']) { if (was[k] === undefined) delete o[k]; else o[k] = structuredClone(was[k]); }
}
// Split wire w (a conductor: its lead 'A' or 'B'; a shielded wire: its cable). False when it can't.
function splitWire(w, lead = null) {
  const L = condLayout(w);
  if (L?.solo) return splitCable(L.cb);
  if (L && lead !== 'A' && lead !== 'B') return false;
  if (!L) lead = null;
  if (hasCallout(w, lead)) return false;
  const path = wirePath(w);
  if (path.length < 2) return false;
  const mid = L ? legSplit(w) : 0;
  let s, e, P;
  if (!L) { s = 0; e = w.pts.length; P = path; }
  else if (lead === 'A') { s = 0; e = mid; P = path.slice(0, mid + 2); }
  else { s = mid; e = w.pts.length; P = path.slice(path.length - (w.pts.length - mid) - 2); }
  const br = placeBreak(P);
  if (!br) return false;
  const before = labelPoints(w, false);
  br.a.was = { route: routeKey(w.pts), labels: labelState(w), pts: structuredClone(w.pts), mid: w.mid };
  w.pts.splice(s, e - s, br.a, br.b);
  if (L && lead === 'A') w.mid = 2;
  else if (L) w.mid = mid;
  br.a.was.snap = routeKey(w.pts); // the route as split: joined unchanged, the original comes back exactly
  const k = wireCallouts(w).find((c) => c.lead === lead).i, ia = ptPathIndex(w, k);
  respot(w, false, before, ia - 1, [ia - 1, ia + 1]);
  return true;
}
function splitCable(cb) {
  if (cableCallout(cb) >= 0 || cb.pts.length < 2) return false;
  const br = placeBreak(cb.pts);
  if (!br) return false;
  const ms = cableMembers(cb), solo = isSolo(cb);
  const before = labelPoints(cb, true), mBefore = ms.map((w) => labelPoints(w, false));
  br.a.was = { route: routeKey(cb.pts), labels: labelState(cb), members: ms.map((w) => [w.id, labelState(w)]), pts: structuredClone(cb.pts) };
  cb.pts.splice(1, cb.pts.length - 2, br.a, br.b);
  br.a.was.snap = routeKey(cb.pts);
  respot(cb, true, before, 0, [0, 2]);
  // a shielded wire's own label is on its route: it shows on both pieces too
  ms.forEach((w, j) => { if (solo) { const ia = legSplit(w) + 2; respot(w, false, mBefore[j], ia - 1, [ia - 1, ia + 1]); } else respot(w, false, mBefore[j]); });
  return true;
}
// Points [i, i + 1] of route `arr` back into one: the hidden route goes back between them.
function joinPts(arr, i) {
  const a = arr[i], b = arr[i + 1], keep = (a.keep || []).map((p) => ({ x: p.x, y: p.y }));
  arr.splice(i, 2, { x: a.x, y: a.y }, ...keep, { x: b.x, y: b.y });
  return keep.length + 2;
}
// Bends of `arr` in [s, s + n) that do nothing (in line with both neighbours, or on one): their
// indices, last first. `P(i)` the neighbours' path, as [before, point, after].
function idleIn(nb, s, n) {
  const out = [];
  for (let i = s + n - 1; i >= s; i--) {
    const [a, q, b] = nb(i);
    if (!a || !b || !q) continue;
    const cross = (q.x - a.x) * (b.y - q.y) - (q.y - a.y) * (b.x - q.x);
    const dot = (q.x - a.x) * (b.x - q.x) + (q.y - a.y) * (b.y - q.y);
    if (eqP(q, a) || eqP(q, b) || (Math.abs(cross) < 1e-9 && dot > 0)) out.push(i);
  }
  return out;
}
function joinWire(w, lead = null) {
  const L = condLayout(w);
  if (L?.solo) return joinCable(L.cb);
  const co = wireCallouts(w).find((c) => c.lead === (L ? lead : null));
  if (!co) return false;
  const before = labelPoints(w, false), was = w.pts[co.i].was;
  // nothing moved since the split: the route goes back exactly as it was, bends and all (REV-328)
  if (was?.pts && was.snap === routeKey(w.pts)) {
    w.pts = structuredClone(was.pts);
    if (was.mid === undefined) delete w.mid; else w.mid = was.mid;
    restoreLabels(w, was.labels);
    return true;
  }
  const n = joinPts(w.pts, co.i);
  if (L && co.lead === 'A') w.mid = legSplit(w) + n - 2;
  // the points the join left doing nothing go (one at a time: each changes its neighbours)
  for (let left = n; left > 0;) {
    const P = wirePath(w);
    const at = idleIn((i) => { const k = ptPathIndex(w, i); return [P[k - 1], P[k], P[k + 1]]; }, co.i, Math.min(left, w.pts.length - co.i));
    if (!at.length) break;
    removeCp(w, at[0]); left--;
  }
  if (was && was.route === routeKey(w.pts)) restoreLabels(w, was.labels); else respot(w, false, before);
  return true;
}
function joinCable(cb) {
  const i = cableCallout(cb);
  if (i < 0) return false;
  const ms = cableMembers(cb), solo = isSolo(cb);
  const before = labelPoints(cb, true), mBefore = ms.map((w) => labelPoints(w, false)), was = cb.pts[i].was;
  if (was?.pts && was.snap === routeKey(cb.pts)) {
    cb.pts = structuredClone(was.pts);
    restoreLabels(cb, was.labels);
    for (const [id, st] of was.members || []) { const w = getWire(id); if (w) restoreLabels(w, st); }
    return true;
  }
  for (let left = joinPts(cb.pts, i); left > 0 && cb.pts.length > MIN_ROUTE_PTS;) {
    const at = idleIn((k) => [cb.pts[k - 1], cb.pts[k], cb.pts[k + 1]], i, Math.min(left, cb.pts.length - i)).filter((k) => k > 0 && k < cb.pts.length - 1);
    if (!at.length) break;
    cb.pts.splice(at[0], 1); left--;
  }
  if (was && was.route === routeKey(cb.pts)) {
    restoreLabels(cb, was.labels);
    for (const [id, st] of was.members || []) { const w = getWire(id); if (w && solo) restoreLabels(w, st); }
  } else respot(cb, true, before);
  ms.forEach((w, j) => { if (!(was && was.route === routeKey(cb.pts) && solo)) respot(w, false, mBefore[j]); });
  return true;
}

// ---------- the far end's name ----------
// What a split's label says, unless typed: where the wire goes on past the break. At the 'a' end
// (the stub on the A side) that's the far end on the B side, and the other way round. A cable's
// names the parts its conductors go to on that side.
let coNames = null;
subscribe(() => { coNames = null; });
function coPinName(ref) {
  if (isShieldPin(ref)) return chkRefName(state.doc, ref);
  const c = getComp(ref.c);
  if (!c) return '';
  if (isPointish(c)) return typeof looseEndOf === 'function' && looseEndOf(ref) ? '' : chkCompName(c);
  const p = Array.isArray(c.pins) && kindOf(c) === 'box' ? c.pins.find((q) => q.id === ref.p) : null;
  if (p) { const cn = boxConn(c, p.conn)?.name; return `${chkCompName(c)} ${cn ? `${cn}-` : ''}${p.label || '?'}`; }
  return tpPartName(c, ref.p);
}
function coPartName(ref) {
  if (isShieldPin(ref)) return '';
  const c = getComp(ref.c);
  if (!c) return '';
  if (isPointish(c)) return coPinName(ref); // an off-sheet terminal by its name; a loose end, nothing
  const p = Array.isArray(c.pins) && kindOf(c) === 'box' ? c.pins.find((q) => q.id === ref.p) : null;
  const cn = p && boxConn(c, p.conn)?.name;
  return cn ? `${chkCompName(c)} ${cn}` : chkCompName(c);
}
// far ends of wire w from its end `from` ('a' or 'b'), going along it: their refs
function coFarRefs(w, from) {
  const doc = state.doc, rt = tpRouting(doc, buildNets(doc));
  const ref = w[from], out = rt.along(ref, w).map((d) => d.ref);
  return out.filter((r) => !(r.c === ref.c && r.p === ref.p));
}
// The far end's parts, connectors, pins and functions, as the reference's chips read them (REV-327):
// { far, part, conn, pin, func }, several far ends listed once each, by ", ".
function coFarInfo(o, end, isCable) {
  const key = `${isCable ? 'c' : 'w'}${o.id}:${end}`;
  if (!coNames) coNames = new Map();
  if (coNames.has(key)) return coNames.get(key);
  const info = { far: '', part: '', conn: '', pin: '', func: '' };
  try {
    withMaster(() => {
      // 'a': the stub on the A side, so the far end is the B side's (got by going from A)
      const from = end === 'a' ? 'a' : 'b';
      let refs = [];
      if (isCable) { const cb = getCable(o.id); if (cb) refs = cableMembers(cb).flatMap((m) => coFarRefs(m, from)); }
      else { const w = getWire(o.id); if (w) refs = coFarRefs(w, from); }
      const solo = isCable && getCable(o.id) && isSolo(getCable(o.id));
      const L = { far: [], part: [], conn: [], pin: [], func: [] };
      for (const r of refs) {
        const c = getComp(r.c);
        const p = c && Array.isArray(c.pins) && kindOf(c) === 'box' ? c.pins.find((q) => q.id === r.p) : null;
        // a cable's far end is the part (and connector) its conductors go to; a wire's, the pin
        L.far.push(isCable && !solo ? coPartName(r) : coPinName(r));
        if (!c || (isPointish(c) && !coPinName(r))) continue;
        L.part.push(chkCompName(c));
        if (p) { L.conn.push(boxConn(c, p.conn)?.name || ''); L.pin.push(p.label || ''); L.func.push(p.func || ''); }
        else if (!isPointish(c) && !isShieldPin(r)) L.pin.push(tpPartPin(c, r.p));
      }
      for (const k of Object.keys(L)) info[k] = [...new Set(L[k].filter(Boolean))].join(', ');
    });
  } catch { /* nothing to name */ }
  coNames.set(key, info);
  return info;
}
// A reference's text as typed, with its chips: by default "To {far}" (REV-327).
const CO_DEFAULT = 'To {far}';
const coRaw = (pt) => pt.lab?.text ?? CO_DEFAULT;
// The chips a reference can hold: the far end and its parts, as label chips are (labelText).
for (const [name, title, k] of [['far', 'Far end', 'far'], ['conn', 'Connector', 'conn'], ['pin', 'Pin', 'pin'], ['func', 'Function', 'func']]) LABEL_VARS[name] = { title, ref: (x) => coFarInfo(x.o, x.pt.ref, x.isCable)[k] };
LABEL_VARS.part.ref = (x) => coFarInfo(x.o, x.pt.ref, x.isCable).part;
// the default reference, with no far end to name, says nothing
const calloutText = (o, pt, isCable) => {
  if (pt.lab?.hid) return '';
  if (pt.lab?.text == null && !coFarInfo(o, pt.ref, isCable).far) return '';
  return labelText(coRaw(pt), 'ref', { o, pt, isCable });
};

// ---------- drawing ----------
const CO_SIDES = ['N', 'E', 'S', 'W'];
// Each split end on route P: { pt, E (where), d (the way out of the stub, unit), i (segment) }.
function calloutEnds(P) {
  const out = [], unit = (x, y) => { const l = Math.hypot(x, y); return l > 1e-9 ? { x: x / l, y: y / l } : null; };
  for (const i of calloutSegs(P)) {
    const A = P[i], B = P[i + 1], across = unit(B.x - A.x, B.y - A.y) || { x: 1, y: 0 };
    const pa = P[i - 1], pb = P[i + 2];
    const da = (pa && unit(A.x - pa.x, A.y - pa.y)) || across, db = (pb && unit(B.x - pb.x, B.y - pb.y)) || { x: -across.x, y: -across.y };
    out.push({ pt: A, E: A, d: da, i }, { pt: B, E: B, d: db, i });
  }
  return out;
}
// The squiggle across a stub's end: one S-curve, across the line, `h` out to each side.
function traceSquiggle(ctx, E, d, h) {
  const n = { x: -d.y, y: d.x }, amp = Math.min(0.22, h * 0.4), N = 16;
  ctx.beginPath();
  for (let k = 0; k <= N; k++) {
    const s = -1 + (2 * k) / N, along = amp * Math.sin(Math.PI * s);
    const x = (E.x + n.x * h * s + d.x * along) * G, y = (E.y + n.y * h * s + d.y * along) * G;
    if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
}
// REV-415: a reference sits as a part's label does: above, right, below or left of its squiggle
// (lab.pos; none: the side its stub runs toward), or anywhere round it (lab.ang, degrees), always
// reading level, just clear of the squiggle.
const coSide = (end) => (CO_SIDES.includes(end.pt.lab?.pos) ? end.pt.lab.pos : Math.abs(end.d.x) >= Math.abs(end.d.y) ? (end.d.x > 0 ? 'E' : 'W') : end.d.y > 0 ? 'S' : 'N');
const coAng = (pt) => (typeof pt.lab?.ang === 'number' ? pt.lab.ang : null);
// The squiggle's bounds (grid units): `clear` across the line, its sway along it.
function squiggleBox(E, d, h) {
  const n = { x: -d.y, y: d.x }, amp = Math.min(0.22, h * 0.4);
  const xs = [-1, 1].flatMap((s) => [-1, 1].map((t) => E.x + n.x * h * s + d.x * amp * t)), ys = [-1, 1].flatMap((s) => [-1, 1].map((t) => E.y + n.y * h * s + d.y * amp * t));
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}
// The label beside a split end: { x, y (world px), align, w, rect }.
function calloutLabelLayout(end, text, clear) {
  const b = squiggleBox(end.E, end.d, clear), w = measure(text, FONTS.wire), ang = coAng(end.pt);
  let x, y, align;
  if (ang != null) {
    // round the squiggle, as a part's label goes round the part (REV-315)
    const a = ang * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const cx = ((b.x0 + b.x1) / 2) * G, cy = ((b.y0 + b.y1) / 2) * G;
    const reachX = ((b.x1 - b.x0) / 2) * G + 6 + w / 2, reachY = ((b.y1 - b.y0) / 2) * G + (dy < 0 ? 8 : 9);
    const s = Math.min(Math.abs(dx) > 1e-6 ? reachX / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? reachY / Math.abs(dy) : Infinity);
    x = cx + dx * s; y = cy + dy * s; align = 'center';
  } else {
    const side = coSide(end);
    if (side === 'N') { x = ((b.x0 + b.x1) / 2) * G; y = b.y0 * G - 8; align = 'center'; }
    else if (side === 'S') { x = ((b.x0 + b.x1) / 2) * G; y = b.y1 * G + 9; align = 'center'; }
    else if (side === 'E') { x = b.x1 * G + 6; y = ((b.y0 + b.y1) / 2) * G; align = 'left'; }
    else { x = b.x0 * G - 6; y = ((b.y0 + b.y1) / 2) * G; align = 'right'; }
  }
  return { x, y, align, w, rect: rectFor(x, y, w, LINE_H.wire, align) };
}
// REV-415: nothing of a split wire or cable shows past its squiggle. Clips ctx to leave out, at
// each split end among `runs`' ends, what lies beyond the squiggle, the squiggle's own curve the
// edge. Returns whether it clipped (the caller restores).
function clipPastSquiggles(ctx, runs) {
  const at0 = runs.filter((r) => r.length > 1).flatMap((r) => [r[0], r[r.length - 1]]).filter(isRefPt);
  if (!at0.length) return false;
  const m = new Map(calloutItems().map((it) => [`${it.end.E.x},${it.end.E.y}`, it]));
  const ends = at0.map((p) => m.get(`${p.x},${p.y}`)).filter(Boolean);
  if (!ends.length) return false;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e7, -1e7, 2e7, 2e7);
  for (const it of ends) {
    const { E, d } = it.end, h = it.clear, n = { x: -d.y, y: d.x }, amp = Math.min(0.22, h * 0.4), N = 16, wide = h + 1, far = h + 2;
    const at = (x, y) => [x * G, y * G];
    ctx.moveTo(...at(E.x - n.x * wide, E.y - n.y * wide));
    for (let k = 0; k <= N; k++) {
      const s = -1 + (2 * k) / N, along = amp * Math.sin(Math.PI * s);
      ctx.lineTo(...at(E.x + n.x * h * s + d.x * along, E.y + n.y * h * s + d.y * along));
    }
    ctx.lineTo(...at(E.x + n.x * wide, E.y + n.y * wide));
    ctx.lineTo(...at(E.x + n.x * wide + d.x * far, E.y + n.y * wide + d.y * far));
    ctx.lineTo(...at(E.x - n.x * wide + d.x * far, E.y - n.y * wide + d.y * far));
    ctx.closePath();
  }
  ctx.clip('evenodd');
  return true;
}
// Every split's ends and labels on the drawing: [{ o, isCable, end, text, L }].
function calloutItems() {
  const out = [];
  for (const w of state.doc.wires) {
    const L = condLayout(w);
    if (!w.pts?.some(isRefPt) && !(L?.solo && L.cb.pts.some(isRefPt))) continue;
    const P = wirePath(w);
    for (const end of calloutEnds(P)) {
      // a shielded wire's split is its cable's: drawn and named as the cable
      const own = w.pts.includes(end.pt);
      const o = own ? w : L?.cb, isCable = !own;
      if (!o) continue;
      const text = calloutText(o, end.pt, isCable), clear = isCable ? SHIELD_R + 0.1 : 0.45;
      out.push({ o, isCable, end, text, clear, L: text ? calloutLabelLayout(end, text, clear) : null });
    }
  }
  for (const cb of state.doc.cables) {
    if (isSolo(cb) || cableCallout(cb) < 0) continue;
    for (const end of calloutEnds(cableSpine(cb))) {
      const text = calloutText(cb, end.pt, true), clear = cableWidth(cb) / 2 + (cb.shield ? SHIELD_R - cableWidth(cb) / 2 + 0.15 : 0.3);
      out.push({ o: cb, isCable: true, end, text, clear, L: text ? calloutLabelLayout(end, text, clear) : null });
    }
  }
  return out;
}
// The squiggles and labels, over the wires and cables (labels with the other labels, on top).
function drawCallouts(ctx, exp, layer) {
  for (const it of calloutItems()) {
    const sel = !exp && (it.isCable ? cableMembers(it.o).some(isWireSel) : isWireSel(it.o));
    const col = sel ? COLORS.accent : COLORS.ink;
    if (layer === 'marks') {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = col; ctx.lineWidth = 1.8;
      traceSquiggle(ctx, it.end.E, it.end.d, it.clear);
      ctx.stroke();
      ctx.restore();
    } else if (it.L) haloText(ctx, it.text, it.L.x, it.L.y, FONTS.wire, it.L.align, col);
  }
}
// A split's label under the pointer: { t: 'colabel', wire | cable, pt, F }.
function hitCalloutLabel(w) {
  for (const it of calloutItems().reverse()) {
    if (!it.L) continue;
    const F = rectFrame(it.L.rect);
    if (onLabel(F, w.x, w.y)) return it.isCable ? { t: 'colabel', cable: it.o, pt: it.end.pt, F } : { t: 'colabel', wire: it.o, pt: it.end.pt, F };
  }
  return null;
}

// ---------- inspector ----------
// The split buttons for a wire or conductor (lead names by the part nearest each end), a cable.
function calloutButtons(o, isCable) {
  const b = (act, label, title) => `<button data-act="${act}" title="${esc(title)}">${label}</button>`;
  if (isCable) return hasCallout(o, null, true) ? b('co-join', 'Join', 'Draw the cable in one piece again') : b('co-split', 'Split', 'Break the cable on the drawing, with a reference at each end (it stays connected)');
  const L = condLayout(o);
  if (L?.solo) return hasCallout(L.cb, null, true) ? b('co-join', 'Join', 'Draw the wire in one piece again') : b('co-split', 'Split', 'Break the wire on the drawing, with a reference at each end (it stays connected)');
  if (!L) return hasCallout(o) ? b('co-join', 'Join', 'Draw the wire in one piece again') : b('co-split', 'Split', 'Break the wire on the drawing, with a reference at each end (it stays connected)');
  const name = (end) => shieldEndPart({ c: L.cb.id, p: `shield:${end}` }) || `end ${end}`;
  return ['A', 'B'].map((e) => (hasCallout(o, e) ? b(`co-join-${e}`, `Join at ${esc(name(e))}`, `Draw this conductor's lead at the ${name(e)} end in one piece again`) : b(`co-split-${e}`, `Split at ${esc(name(e))}`, `Break this conductor's lead at the ${name(e)} end on the drawing (it stays connected)`))).join('');
}
// The split ends of a wire or cable shown in the inspector: [{ pt, o, isCable, name }].
function calloutPts(o, isCable) {
  const own = (arr, x, cab) => arr.filter(isRefPt).map((pt) => ({ pt, o: x, isCable: cab }));
  if (isCable) return own(o.pts, o, true);
  const L = condLayout(o);
  if (L?.solo) return own(L.cb.pts, L.cb, true);
  return own(o.pts, o, false);
}
// One row per split end: its reference's text (blank: the far end's name), hide, and where it sits.
function calloutSecHtml(o, isCable) {
  const ends = calloutPts(o, isCable);
  if (!ends.length) return '';
  const rows = ends.map(({ pt, o: x, isCable: cab }, k) => {
    const lab = pt.lab || {}, end = coEndOf(x, pt, cab), side = end ? coSide(end) : 'E', ang = coAng(pt);
    const eye = `<button class="icon lpos${lab.hid ? ' on' : ''}" data-act="co-hide" data-co="${k}" title="${lab.hid ? 'Reference hidden (click to show it)' : 'Hide the reference'}" aria-pressed="${!!lab.hid}">${EYE_ICON(!!lab.hid)}</button>`;
    const hold = '; press and hold, then circle the pointer round the button, to place it anywhere round the squiggle';
    let posBtn;
    if (ang != null) {
      const a = ang * Math.PI / 180, px = 8 + Math.cos(a) * 5.2, py = 8 + Math.sin(a) * 5.2;
      posBtn = `<button class="icon lpos on" data-act="co-pos" data-co="${k}" title="Reference round the squiggle at ${((Math.round(-ang) % 360) + 360) % 360}° (click to put it back above, right, below or left${hold})" aria-label="Reference position: round the squiggle"><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="1.6 1.9" stroke-linecap="round"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><rect x="${(px - 2.6).toFixed(2)}" y="${(py - 1.8).toFixed(2)}" width="5.2" height="3.6" rx="1" fill="currentColor"/></svg></button>`;
    } else posBtn = `<button class="icon lpos" data-act="co-pos" data-co="${k}" title="Reference ${SIDE_NAMES[side]} (click to move it round: above, right, below, left${hold})" aria-label="Reference position: ${SIDE_NAMES[side]}"><svg viewBox="0 0 16 16" width="16" height="16" style="transform:rotate(${SIDE_TURN[side]}deg)"><rect x="4.5" y="8.5" width="7" height="5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7V1.8M5.6 4.2 8 1.8l2.4 2.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    const title = pt.ref === 'a' ? 'The reference on the piece from end A' : 'The reference on the piece from end B';
    const bind = `coref:${k}`, obj = { o: x, pt, isCable: cab };
    return `<div class="field"><span class="field-title" title="${title}">${pt.ref === 'a' ? 'Piece A' : 'Piece B'}<button class="inline-btn" data-act="autolabel" data-for="${bind}" title="Auto reference: add ${esc(CO_DEFAULT)}" aria-label="Auto reference">${AUTO_ICON}</button></span><div class="field-row">${tokWrap(`<div class="tok-field" contenteditable="true" spellcheck="false" role="textbox" aria-label="${pt.ref === 'a' ? 'Piece A' : 'Piece B'} reference" data-bind="${bind}" data-placeholder="No reference">${tokHtml(coRaw(pt), 'ref', obj)}</div>`, bind)}</div><div class="field-row label-btns">${eye}${posBtn}</div></div>`;
  }).join('');
  const chips = ['far', 'part', 'conn', 'pin', 'func'].map((n) => varTitle(n)).join(' ');
  return sec(`${secHead('References', infoTip('Where the wire is split on the drawing: each piece ends in a squiggle and a reference to where it carries on. It stays connected. A reference is typed like a label: its chips read the far end, and stay up to date. Drag one in from the names below, or type {far}, {part}, {conn}, {pin} or {func}.'))}<div class="field co-chips"><span>${chips}</span></div>${rows}`);
}
// The inspector's actions on splits; `o` the wire (or cable) shown.
function calloutAct(act, o, isCable, k) {
  const ends = calloutPts(o, isCable);
  if (act === 'co-split' || act === 'co-join' || /^co-(split|join)-[AB]$/.test(act)) {
    const lead = act.endsWith('-A') ? 'A' : act.endsWith('-B') ? 'B' : null, join = act.startsWith('co-join');
    let ok = false;
    change(() => { ok = isCable ? (join ? joinCable(o) : splitCable(o)) : join ? joinWire(o, lead) : splitWire(o, lead); });
    if (!ok) { flash(); if (!join && typeof notify === 'function') notify('That stretch can\'t be split: a splice sits on what would be hidden.'); }
    return;
  }
  const e = ends[k];
  if (!e) return;
  if (act === 'co-hide') change(() => { e.pt.lab = { ...e.pt.lab, hid: !e.pt.lab?.hid }; });
  if (act === 'co-pos') {
    if (labelHeld) return;
    const end = coEndOf(e.o, e.pt, e.isCable), side = end ? coSide(end) : 'N';
    // placed round the squiggle: back on the side it had; otherwise on round (REV-415)
    change(() => {
      const lab = { ...e.pt.lab };
      if (coAng(e.pt) != null) { delete lab.ang; lab.pos = side; } else lab.pos = CO_SIDES[(CO_SIDES.indexOf(side) + 1) % 4];
      e.pt.lab = lab;
    });
  }
}
// A split end's place on the drawing (calloutEnds), for the reference at pt.
function coEndOf(o, pt, isCable) {
  const P = isCable ? cableSpine(o) : wirePath(o);
  return calloutEnds(P).find((x) => x.pt === pt || (x.pt.x === pt.x && x.pt.y === pt.y && x.pt.ref === pt.ref)) || null;
}
// Press and hold a reference's position button (REV-415): after 300 ms the press point is a pivot,
// and the reference goes round its squiggle at the angle from it to the pointer, as a part's label does.
function coHoldStart(e, b, items) {
  if (e.button !== 0) return;
  const cb = selectedCable(items), whole = cb && isCableSel(cb) && items.length === cableMembers(cb).length && items.length > 1;
  const w = !whole && getWire(items[0]?.id), k = Number(b.dataset.co);
  const en = whole ? calloutPts(cb, true)[k] : w ? calloutPts(w, false)[k] : null;
  if (!en) return;
  const x0 = e.clientX, y0 = e.clientY;
  let on = false, snap = null, lx = x0, ly = y0;
  const aim = () => {
    if (Math.hypot(lx - x0, ly - y0) < 4) return;
    const a = Math.round(Math.atan2(ly - y0, lx - x0) * 180 / Math.PI);
    if (coAng(en.pt) !== a) { en.pt.lab = { ...en.pt.lab, ang: a }; touch(); }
  };
  const timer = setTimeout(() => { on = true; snap = snapshot(); b.classList.add('on'); document.body.style.cursor = 'crosshair'; aim(); }, 300);
  const move = (ev) => { lx = ev.clientX; ly = ev.clientY; if (on) aim(); };
  const up = () => {
    clearTimeout(timer);
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
    if (!on) return;
    document.body.style.cursor = '';
    labelHeld = true; setTimeout(() => { labelHeld = false; }, 0);
    pushUndoIfChanged(snap);
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
}
// A reference's chip field (`coref:K`, the K-th split end shown): its text, and what it labels.
function corefOf(bind, items) {
  const k = Number(bind.slice(6)), cb = selectedCable(items);
  const whole = cb && isCableSel(cb) && items.length === cableMembers(cb).length && items.length > 1;
  const w = !whole && getWire(items[0]?.id);
  const e = whole ? calloutPts(cb, true)[k] : w ? calloutPts(w, false)[k] : null;
  return e ? { kind: 'ref', obj: { o: e.o, pt: e.pt, isCable: e.isCable } } : {};
}
function corefBound(bind, items) {
  const { obj } = corefOf(bind, items);
  if (!obj) return null;
  const pt = obj.pt;
  // the default goes back to no text of its own, so it follows the default
  return { get: () => coRaw(pt), set: (v) => { pt.lab = { ...pt.lab, text: v }; if (v === CO_DEFAULT) delete pt.lab.text; } };
}
