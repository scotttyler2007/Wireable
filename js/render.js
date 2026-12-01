// Canvas rendering. World space is in px (grid units * G); the view transform maps it to screen.

// ---------- label layout (shared by render, hit testing, inline editor) ----------
// Labels sit close to what they name: a wire label's centre is this far (world px) from its wire,
// so it reads as belonging to its own wire, not the one on the next grid line.
const LABEL_GAP = 8;
// A wire label's letters stay this far (world px) from the wire's centre line: clear of a colored
// wire's casing (2.2) plus a small gap.
const WIRE_LABEL_CLEAR = 4.8;
// Pin connection marks (world px): a filled dot when connected, an open ring when not.
// One size for every connection mark: parts, black boxes, wire ends and splices alike.
const PIN_DOT = 3.2, PIN_RING = 3.4, PIN_RING_W = 1.4;
const LINE_H = { comp: 15, pin: 12, func: 13, wire: 13 };

function rectFor(x, y, w, h, align) {
  const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  return { x0, y0: y - h / 2, x1: x0 + w, y1: y + h / 2 };
}

function compLabels(comp) {
  const sym = symbolFor(comp);
  const out = [];
  const isBox = !!sym.box;
  let top = worldBounds(comp).y0;
  for (const p of sym.pins) {
    const text = isBox ? p.label : (comp.pinLabels?.[p.id] ?? p.label ?? '');
    const a = xf(comp, sym, p.la.x, p.la.y);
    const w = text ? measure(text, FONTS.pin) : 10;
    out.push({ type: 'pin', pin: p.id, text, font: FONTS.pin, align: 'center', x: a.x * G, y: a.y * G, w, rect: rectFor(a.x * G, a.y * G, w, LINE_H.pin, 'center') });
    if (text) top = Math.min(top, a.y - 0.35);
  }
  for (const t of sym.groupLabels || []) {
    const a = xf(comp, sym, t.x, t.y);
    const w = t.text ? measure(t.text, FONTS.group) : 24;
    out.push({ type: 'glabel', group: t.group, text: t.text, font: FONTS.group, align: 'center', x: a.x * G, y: a.y * G, w, rect: rectFor(a.x * G, a.y * G, w, LINE_H.pin, 'center') });
  }
  for (const t of sym.texts || []) {
    const a = xf(comp, sym, t.x, t.y);
    const w = t.text ? measure(t.text, FONTS.func) : 10;
    out.push({ type: 'func', pin: t.pin, text: t.text, font: FONTS.func, align: t.align, x: a.x * G, y: a.y * G, w, rect: rectFor(a.x * G, a.y * G, w, LINE_H.func, t.align) });
  }
  // The part's own label: on the side chosen in the inspector (labelPos N/E/S/W), or by default
  // above it, or beside it for a vertical part (its wires leave from the top).
  const text = compText(comp);
  const w = text ? measure(text, FONTS.comp) : 24;
  const pos = labelSide(comp);
  const b = worldBounds(comp);
  // pin names stick out of the part's outline; the label clears them too
  let left = b.x0, right = b.x1, bottom = b.y1;
  for (const it of out) {
    if (it.type !== 'pin' || !it.text) continue;
    left = Math.min(left, (it.x - it.w / 2) / G); right = Math.max(right, (it.x + it.w / 2) / G);
    bottom = Math.max(bottom, it.y / G + 0.35);
  }
  let x, y, align;
  if (pos === 'E') { x = right * G + 6; y = ((b.y0 + b.y1) / 2) * G; align = 'left'; }
  else if (pos === 'W') { x = left * G - 6; y = ((b.y0 + b.y1) / 2) * G; align = 'right'; }
  else if (pos === 'S') { x = ((b.x0 + b.x1) / 2) * G; y = bottom * G + 9; align = 'center'; }
  else {
    let cx = (b.x0 + b.x1) / 2;
    if (sym.labelAt) { const a = xf(comp, sym, sym.labelAt.x, sym.labelAt.y); cx = a.x; top = Math.min(top, a.y); }
    x = cx * G; y = top * G - 8; align = 'center';
  }
  out.push({ type: 'comp', text, font: FONTS.comp, align, x, y, w, rect: rectFor(x, y, w, LINE_H.comp, align) });
  // a templated box shows its template version, small and subdued, after its label
  const ver = comp.template?.version;
  if (ver) {
    const end = align === 'left' ? x + (text ? w : 0) : align === 'right' ? x : x + (text ? w / 2 : 0);
    const vt = `v${ver}`, vw = measure(vt, FONTS.ver), vx = end + 6;
    out.push({ type: 'ver', text: vt, font: FONTS.ver, align: 'left', x: vx, y: y + 1, w: vw, rect: rectFor(vx, y + 1, vw, 11, 'left') });
  }
  return out;
}

// Text along a segment, never upside down. Labels sit on the "upper" side of a sloped or level
// segment, and on the right of a vertical one. Returns the angle and the unit offset direction.
function labelFrame(a, b) {
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (ang > Math.PI / 2 - 1e-6) ang -= Math.PI;
  if (ang < -Math.PI / 2 - 1e-6) ang += Math.PI;
  const vertical = Math.abs(Math.cos(ang)) < 1e-6;
  if (vertical) ang = Math.PI / 2; // vertical text reads top-to-bottom, on the right of the wire
  return { ang, nx: vertical ? 1 : Math.sin(ang), ny: vertical ? 0 : -Math.cos(ang) };
}
// Where a part's label goes: its chosen side, or the default (above; beside a vertical part).
const LABEL_SIDES = ['N', 'E', 'S', 'W'];
function labelSide(comp) {
  if (LABEL_SIDES.includes(comp.labelPos)) return comp.labelPos;
  const sym = symbolFor(comp);
  return !sym.labelAt && (comp.rot || 0) % 2 === 1 && sym.pins.length > 1 ? 'E' : 'N';
}

// Wire label: LABEL_GAP off the chosen segment, rotated to it. Shielded or not, the gap is the same;
// labels are drawn last, with a paper halo, so one on a shielded stretch reads over the shield.
function wireLabelLayout(wire) {
  const path = wirePath(wire);
  if (path.length < 2) return null;
  let i = Math.min(Math.max(0, wire.labelSeg || 0), path.length - 2);
  if (i === hiddenSeg(wire)) i = i > 0 ? i - 1 : i + 1; // never inside a cable's band
  const a = path[i], b = path[i + 1];
  const t = wire.labelT ?? 0.5;
  // Along the segment, turned to read left to right (top to bottom on a vertical one), on the
  // side "above" that reading direction. The inspector can flip the text over (labelFlip) and
  // move it to the other side of the wire (labelSide = -1); nothing else is decided for you.
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (ang > Math.PI / 2 + 1e-6) ang -= Math.PI;
  if (ang <= -Math.PI / 2 + 1e-6) ang += Math.PI;
  // side: 1 above, -1 below, 0 centred on the wire
  const side = wire.labelSide === -1 ? -1 : wire.labelSide === 0 ? 0 : 1;
  const nx = Math.sin(ang), ny = -Math.cos(ang);
  if (wire.labelFlip) ang += Math.PI;
  const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
  // Placed by the letters actually drawn, so the text's near edge keeps the same gap from the wire
  // on either side (and centred really is centred), whatever the letters are.
  const text = wireText(wire);
  const ink = measureInk(text, FONTS.wire), half = (ink.asc + ink.desc) / 2;
  const off = side ? side * (WIRE_LABEL_CLEAR + half) : 0;
  const w = text ? measure(text, FONTS.wire) : 24;
  // `base`: where the baseline goes, in the label's own frame, to centre the letters on (x, y)
  return { x: px * G + nx * off, y: py * G + ny * off, angle: ang, w, h: Math.max(LINE_H.wire, ink.asc + ink.desc + 4), seg: i, base: (ink.asc - ink.desc) / 2 };
}

// Cable label: along the route, just outside the band (and its shield), never upside down.
function cableLabelLayout(cb) {
  const P = cableSpine(cb);
  const i = Math.min(Math.max(0, cb.labelSeg || 0), P.length - 2);
  const a = P[i], b = P[i + 1];
  const t = cb.labelT ?? 0.5;
  const f = labelFrame(a, b);
  const mx = (a.x + (b.x - a.x) * t) * G, my = (a.y + (b.y - a.y) * t) * G;
  // like a wire's label: on its usual side (1), the other side (-1) or centred on the band (0),
  // and turned over if asked
  const side = cb.labelSide === -1 ? -1 : cb.labelSide === 0 ? 0 : 1;
  const off = side * (cableRadius(cb) * G + 6);
  const text = cableText(cb);
  const w = text ? measure(text, FONTS.wire) : 24;
  return { x: mx + f.nx * off, y: my + f.ny * off, angle: f.ang + (cb.labelFlip ? Math.PI : 0), w, h: LINE_H.wire };
}

// Shield: a dotted capsule around the route, a constant SHIELD_R from it. Its ends and the outside
// of every corner are arcs of that same radius; the inside of a corner meets in a point.
function traceShield(ctx, cb) {
  const R = SHIELD_R, P = cableSpine(cb);
  ctx.beginPath();
  if (P.length < 2) return;
  const n = P.length;
  const dir = [], nrm = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = P[i + 1].x - P[i].x, dy = P[i + 1].y - P[i].y, l = Math.hypot(dx, dy);
    dir.push({ x: dx / l, y: dy / l }); nrm.push({ x: -dy / l, y: dx / l });
  }
  const at = (p, v, k = R) => ({ x: (p.x + v.x * k) * G, y: (p.y + v.y * k) * G });
  const angOf = (v) => Math.atan2(v.y, v.x);
  // arc of radius R about c, from direction u to direction v, passing through direction `via`
  const arc = (c, u, v, via) => {
    const a0 = angOf(u), a1 = angOf(v);
    let d = a1 - a0; while (d < 0) d += Math.PI * 2;
    const m = a0 + d / 2, cw = Math.cos(m) * via.x + Math.sin(m) * via.y > 0;
    ctx.arc(c.x * G, c.y * G, R * G, a0, a1, !cw);
  };
  // one side of the run, offset by s * normal, from vertex 0 to vertex n-1
  const side = (s, idx) => {
    for (const i of idx) {
      const segIn = s > 0 ? i - 1 : i, segOut = s > 0 ? i : i - 1; // segments before/after i in travel order
      const o = (k) => ({ x: nrm[k].x * s, y: nrm[k].y * s });
      if (segIn < 0 || segIn > n - 2 || segOut < 0 || segOut > n - 2) continue;
      const oi = o(segIn), oo = o(segOut);
      const tOut = s > 0 ? dir[segOut] : { x: -dir[segOut].x, y: -dir[segOut].y };
      // the run turns toward this side (or goes straight on): the inside of the bend
      if (tOut.x * oi.x + tOut.y * oi.y > 1e-6 || (Math.abs(oi.x * oo.y - oi.y * oo.x) < 1e-6 && oi.x * oo.x + oi.y * oo.y > 0)) {
        // offset lines meet at the mitre point
        let mx = oi.x + oo.x, my = oi.y + oo.y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
        const k = R / Math.max(0.2, mx * oo.x + my * oo.y);
        const q = at(P[i], { x: mx, y: my }, k);
        ctx.lineTo(q.x, q.y);
      } else {
        const q = at(P[i], oi);
        ctx.lineTo(q.x, q.y);
        arc(P[i], oi, oo, { x: oi.x + oo.x, y: oi.y + oo.y });
      }
    }
  };
  const fwd = [...Array(n).keys()], back = fwd.slice().reverse();
  const n0 = nrm[0], nL = nrm[n - 2];
  const neg = (v) => ({ x: -v.x, y: -v.y });
  let q = at(P[0], n0); ctx.moveTo(q.x, q.y);
  side(1, fwd);
  q = at(P[n - 1], nL); ctx.lineTo(q.x, q.y);
  arc(P[n - 1], nL, neg(nL), dir[n - 2]);
  side(-1, back);
  q = at(P[0], neg(n0)); ctx.lineTo(q.x, q.y);
  arc(P[0], neg(n0), n0, neg(dir[0]));
  ctx.closePath();
}
// The shield outline as separate pieces: straight lines and arcs (world px).
function shieldPieces(cb) {
  const out = [];
  let cur = null, start = null;
  const pen = {
    beginPath() {},
    moveTo(x, y) { cur = start = { x, y }; },
    lineTo(x, y) { if (cur && Math.hypot(x - cur.x, y - cur.y) > 1e-6) out.push({ t: 'L', a: cur, b: { x, y } }); cur = { x, y }; },
    arc(cx, cy, r, a0, a1, ccw) { out.push({ t: 'A', cx, cy, r, a0, a1, ccw }); cur = { x: cx + r * Math.cos(a1), y: cy + r * Math.sin(a1) }; },
    closePath() { if (cur && start) pen.lineTo(start.x, start.y); },
  };
  traceShield(pen, cb);
  return out;
}
// Stroke a shield's dotted outline. Each straight piece takes its dash phase from where it lies on
// the canvas, not from where the outline starts, so two shields whose edges lie on top of each other
// (neighbouring shielded wires) dash in step and read as one dotted edge, never as a solid wire.
const SHIELD_DASH = [2.5, 3];
function strokeShield(ctx, cb) {
  const period = SHIELD_DASH[0] + SHIELD_DASH[1];
  ctx.setLineDash(SHIELD_DASH);
  for (const pc of shieldPieces(cb)) {
    ctx.beginPath();
    if (pc.t === 'A') {
      ctx.lineDashOffset = 0;
      ctx.arc(pc.cx, pc.cy, pc.r, pc.a0, pc.a1, pc.ccw);
    } else {
      let { a, b } = pc;
      let ux = b.x - a.x, uy = b.y - a.y;
      const l = Math.hypot(ux, uy); ux /= l; uy /= l;
      if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) { [a, b] = [b, a]; ux = -ux; uy = -uy; } // one direction per line
      ctx.lineDashOffset = (((a.x * ux + a.y * uy) % period) + period) % period;
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]); ctx.lineDashOffset = 0;
}

// Where a wire leaves a shield end: it attaches at the end's centre, but is drawn only from the
// capsule's rim, where its contact dot sits. Trims `pts` (starting at the centre) to the rim.
function trimToRim(pts) {
  const c = pts[0], R = SHIELD_R;
  for (let i = 0; i < pts.length - 1; i++) {
    const b = pts[i + 1];
    if (Math.hypot(b.x - c.x, b.y - c.y) <= R) continue;
    const a = pts[i], dx = b.x - a.x, dy = b.y - a.y;
    const fx = a.x - c.x, fy = a.y - c.y;
    const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - R * R;
    const t = A ? (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A) : 0;
    return [{ x: a.x + dx * t, y: a.y + dy * t }, ...pts.slice(i + 1)];
  }
  return [pts[pts.length - 1]];
}
const shieldEndRef = (ref) => typeof ref.p === 'string' && ref.p.startsWith('shield:') && getCable(ref.c)?.shield;
// A wire as drawn: trimmed to the rim at any shield end, plus the contact dot(s) where it meets a shield.
// `hidden` is the index (in pts) of the stretch inside a cable's band, or -1.
function drawnPath(w) {
  let pts = wirePath(w);
  const contacts = [];
  let hidden = hiddenSeg(w);
  if (pts.length < 2) return { pts, contacts, hidden };
  const dr = drainArcs(w);
  if (dr.a) {
    pts = [...dr.a, ...pts.slice(1)];
    if (hidden >= 0) hidden += dr.a.length - 1;
    contacts.push({ p: dr.a[0], cb: getCable(w.cable), wire: w });
  }
  if (dr.b) {
    pts = [...pts.slice(0, -1), ...[...dr.b].reverse()];
    contacts.push({ p: dr.b[0], cb: getCable(w.cable), wire: w });
  }
  for (const [ref, atEnd] of [[w.a, false], [w.b, true]]) {
    if (!shieldEndRef(ref) || (atEnd ? dr.b : dr.a)) continue;
    if (atEnd) pts.reverse();
    const n = pts.length;
    pts = trimToRim(pts);
    if (atEnd) pts.reverse();
    else if (hidden >= 0) hidden = Math.max(-1, hidden - (n - pts.length));
    contacts.push({ p: atEnd ? pts[pts.length - 1] : pts[0], cb: getCable(ref.c), wire: w });
  }
  return { pts, contacts, hidden };
}

// A cable's conductor wired to that same cable's shield, at the same end and with no bends on that
// lead (a drain wire), is drawn as a shepherd's hook: a straight shaft out of the band's end, past
// the tip of the shield's round end, then a circular hook that leaves the shaft tangent to it,
// curls up and over, and comes down onto the shield. Several at one end nest: every hook starts at
// the same point on the shaft, each a size bigger, so they never cross. "Up" is the side of the
// cable towards the top of the page (the left of a vertical cable). Returns the hook as points from
// where it lands on the shield back to the band's end.
const DRAIN_SHAFT = 0.6, DRAIN_R0 = 0.48, DRAIN_STEP = 0.18;
function drainArc(cb, end, k) {
  const P = cableSpine(cb);
  if (P.length < 2) return null;
  const E = end === 'A' ? P[0] : P[P.length - 1], Q = end === 'A' ? P[1] : P[P.length - 2];
  let dx = E.x - Q.x, dy = E.y - Q.y;
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  let nx = dy, ny = -dx;
  if (ny > 1e-6 || (Math.abs(ny) <= 1e-6 && nx > 0)) { nx = -nx; ny = -ny; }
  // in the hook's own frame: origin at the band's end, x out along the cable, y up
  const R = SHIELD_R, s = DRAIN_SHAFT, rho = DRAIN_R0 + DRAIN_STEP * k;
  const at = (t) => ({ x: s + rho * Math.cos(t), y: rho + rho * Math.sin(t) }); // t = -90°: on the shaft
  // inside the shield's capsule: its round end, or under its straight top edge behind that
  const inside = (p) => (p.x >= 0 ? p.x * p.x + p.y * p.y <= R * R : p.y <= R);
  // follow the hook over the top until it first comes down into the shield, then pin that point down
  const t0 = -Math.PI / 2, step = Math.PI / 90;
  let hi = null;
  for (let t = Math.PI / 2; t <= 1.5 * Math.PI; t += step) if (inside(at(t))) { hi = t; break; }
  if (hi == null) hi = 1.5 * Math.PI;
  else {
    let lo = hi - step;
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (inside(at(m))) hi = m; else lo = m; }
  }
  const world = (p) => ({ x: E.x + dx * p.x + nx * p.y, y: E.y + dy * p.x + ny * p.y });
  const N = Math.max(12, Math.ceil((hi - t0) / (Math.PI / 24))), out = [];
  for (let i = N; i >= 0; i--) out.push(world(at(t0 + ((hi - t0) * i) / N)));
  out.push({ x: E.x, y: E.y }); // the shaft, straight back into the band's end
  return out;
}
const drainsAt = (w, end) => {
  const cb = w.cable != null && getCable(w.cable), ref = end === 'A' ? w.a : w.b;
  if (!cb || !cb.shield || isSolo(cb) || ref.c !== cb.id || ref.p !== `shield:${end}`) return false;
  const mid = legSplit(w);
  return end === 'A' ? mid === 0 : mid === w.pts.length;
};
function drainArcs(w) {
  const out = { a: null, b: null };
  if (w.cable == null) return out;
  const cb = getCable(w.cable);
  for (const end of ['A', 'B']) {
    if (!drainsAt(w, end)) continue;
    const k = cableMembers(cb).filter((m) => drainsAt(m, end)).indexOf(w);
    out[end === 'A' ? 'a' : 'b'] = drainArc(cb, end, k);
  }
  return out;
}

function haloText(ctx, text, x, y, font, align, color, baseline = 'middle', halo = 4) {
  ctx.font = fontCss(font);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.lineJoin = 'round';
  ctx.lineWidth = halo;
  ctx.strokeStyle = COLORS.paper;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// ---------- primitives ----------
function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x * G, pts[0].y * G);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x * G, pts[i].y * G);
}

function drawWire(ctx, wire, pts) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const col = colorHex(wire.color);
  const W = wireWidths(wire); // three widths, by gauge class
  tracePath(ctx, pts);
  if (!col) {
    ctx.strokeStyle = COLORS.ink; ctx.lineWidth = W.plain; ctx.stroke();
    return;
  }
  ctx.strokeStyle = '#2b2f33'; ctx.lineWidth = W.casing; ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = W.fill; ctx.stroke();
  const tr = colorHex(wire.tracer);
  if (tr) {
    ctx.save();
    ctx.setLineDash([6, 6]); ctx.lineCap = 'butt';
    ctx.strokeStyle = tr; ctx.lineWidth = W.fill; ctx.stroke();
    ctx.restore();
  }
}

// The cable: one band, twice a wire's width, in the cable's color, with round ends and corners
// like every other line on the canvas. A shielded single wire is drawn as the wire itself.
function drawBundle(ctx, cb, highlight) {
  const P = cableSpine(cb);
  if (P.length < 2 || cableMembers(cb).length < 2) return;
  const W = cableWidth(cb) * G;
  tracePath(ctx, P);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (highlight) { ctx.strokeStyle = highlight; ctx.lineWidth = W + 8; ctx.stroke(); }
  ctx.strokeStyle = '#2b2f33'; ctx.lineWidth = W; ctx.stroke();
  ctx.strokeStyle = colorHex(cb.color || 'WHT') || '#ffffff'; ctx.lineWidth = W - 3.2 * W / (CABLE_W_MED * G); ctx.stroke();
}
// A cable conductor is drawn as its two leads; the stretch inside the bundle is hidden.
function wireRuns(w, pts) {
  const h = hiddenSeg(w);
  return h < 0 ? [pts] : [pts.slice(0, h + 1), pts.slice(h + 1)];
}

// layer: 'all' | 'under' (the part beneath wires) | 'top' (everything else)
function drawComp(ctx, comp, color, alpha = 1, layer = 'all') {
  const sym = symbolFor(comp);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(comp.x * G, comp.y * G);
  ctx.rotate((comp.rot || 0) * Math.PI / 2);
  if (comp.mir) ctx.scale(-1, 1);
  ctx.scale(G, G);
  ctx.translate(-sym.center.x, -sym.center.y);
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = 2 / G; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (sym.under && layer !== 'top') sym.under(ctx);
  if (layer !== 'under') {
    sym.draw(ctx);
    drawGlyphs(ctx, sym, comp.rot || 0, !!comp.mir, G);
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

const selKeyComp = (id) => `c${id}`;

// ---------- scene ----------
function drawScene(ctx, opts = {}) {
  const exp = !!opts.export;
  const { doc } = state;
  const sel = state.sel;
  const hov = exp ? null : state.hover;
  const isSelComp = (c) => !exp && sel.has(selKeyComp(c.id));

  // wire counts per pin (for the pin connection marks)
  const counts = new Map();
  for (const w of doc.wires) for (const r of [w.a, w.b]) { const k = `${r.c}:${r.p}`; counts.set(k, (counts.get(k) || 0) + 1); }

  // hover underlay for components
  if (hov && (hov.t === 'comp' || hov.t === 'clabel' || hov.t === 'plabel' || hov.t === 'flabel') && !isSelComp(hov.comp)) {
    const b = worldBounds(hov.comp);
    ctx.fillStyle = COLORS.accentFaint;
    roundRect(ctx, (b.x0 - 0.3) * G, (b.y0 - 0.3) * G, (b.x1 - b.x0 + 0.6) * G, (b.y1 - b.y0 + 0.6) * G, 6);
    ctx.fill();
  }

  // component layers that sit beneath wires (e.g. an alternator's case)
  for (const c of doc.comps) {
    if (symbolFor(c).under) drawComp(ctx, c, isSelComp(c) ? COLORS.accent : COLORS.ink, 1, 'under');
  }

  const cableSel = (cb) => !exp && cableMembers(cb).some((w) => sel.has(`w${w.id}`));

  // wires (cable conductors as their two leads); wires on a shield end start at the capsule's rim
  const contacts = [];
  for (const w of doc.wires) {
    const dp = drawnPath(w), pts = dp.pts;
    contacts.push(...dp.contacts);
    if (pts.length < 2) continue;
    const runs = dp.hidden < 0 ? [pts] : [pts.slice(0, dp.hidden + 1), pts.slice(dp.hidden + 1)];
    const selected = !exp && sel.has(`w${w.id}`);
    const hovered = hov && (hov.t === 'wire' || hov.t === 'wlabel') && hov.wire === w;
    for (const run of runs) {
      if (run.length < 2) continue;
      if (selected || hovered) {
        tracePath(ctx, run);
        ctx.strokeStyle = selected ? COLORS.accentSoft : COLORS.accentFaint;
        ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      }
      drawWire(ctx, w, run);
    }
  }

  // cable bundles, over the ends of their leads
  for (const cb of doc.cables) {
    const ms = cableMembers(cb);
    const all = !exp && ms.length && ms.every((w) => sel.has(`w${w.id}`));
    const hovered = hov && hov.t === 'cable' && hov.cable === cb;
    drawBundle(ctx, cb, all ? COLORS.accentSoft : hovered || (!exp && cableSel(cb)) ? COLORS.accentFaint : null);
  }

  // cable shields, drawn over the wires and cables they wrap
  for (const cb of doc.cables) {
    if (!cb.shield) continue;
    ctx.save();
    ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.strokeStyle = cableSel(cb) ? COLORS.accent : COLORS.ink;
    strokeShield(ctx, cb);
    ctx.restore();
  }

  // shield contacts: a contact only exists where a wire is connected, so it's the ordinary filled
  // connection dot, on the capsule's rim (shields joined where they touch share one)
  ctx.fillStyle = COLORS.ink;
  for (const { p } of contacts) {
    ctx.beginPath(); ctx.arc(p.x * G, p.y * G, PIN_DOT, 0, Math.PI * 2); ctx.fill();
  }

  // components; splices and terminals are drawn by the connection rule below instead
  for (const c of doc.comps) if (!isPointish(c)) drawComp(ctx, c, isSelComp(c) ? COLORS.accent : COLORS.ink, 1, symbolFor(c).under ? 'top' : 'all');

  // Design rule: a connection point with nothing connected is an empty circle; a connected one is
  // filled. A splice (placed, or the automatic point where wires meet or a wire ends) is connected
  // once two or more things meet at it, so a wire's loose end is an empty circle. A terminal is
  // connected once anything is. Empty circles are an editing aid and are left out of exports.
  {
    const spots = pinSpots();
    for (const c of doc.comps) {
      if (!isPointish(c)) continue;
      const k = kindOf(c), at = xf(c, symbolFor(c), 0, 0);
      const n = (counts.get(`${c.id}:1`) || 0) + (c.host ? 1 : 0) + (spots.get(spotKey(at)) || []).filter((o) => o.c !== c).length;
      const on = k === 'terminal' ? n >= 1 : n >= 2;
      const col = isSelComp(c) ? COLORS.accent : COLORS.ink;
      const r = k === 'terminal' ? 0.2 * G : on ? PIN_DOT : PIN_RING;
      if (!on && exp && k !== 'terminal') continue;
      ctx.beginPath(); ctx.arc(at.x * G, at.y * G, r, 0, Math.PI * 2);
      if (on) { ctx.fillStyle = col; ctx.fill(); }
      else { ctx.fillStyle = COLORS.paper; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = k === 'terminal' ? 2 : PIN_RING_W; ctx.stroke(); }
    }
  }

  // connection status on every pin: a filled dot when something is connected (a wire, or another
  // part's pin stacked on it), an open circle when nothing is. Open circles are an editing aid and
  // stay out of exports. Splices and terminals are connection points themselves and draw their own.
  const spots = pinSpots();
  for (const c of doc.comps) {
    if (isPointish(c)) continue;
    const sym = symbolFor(c);
    for (const p of sym.pins) {
      if (p.blank) continue; // a blank box pin is a space, not a connection point
      const w = xf(c, sym, p.x, p.y);
      const joined = (spots.get(spotKey(w)) || []).some((o) => o.c !== c);
      const on = joined || counts.has(`${c.id}:${p.id}`);
      if (!on && exp) continue;
      ctx.beginPath(); ctx.arc(w.x * G, w.y * G, on ? PIN_DOT : PIN_RING, 0, Math.PI * 2);
      if (on) { ctx.fillStyle = COLORS.ink; ctx.fill(); }
      else { ctx.fillStyle = COLORS.paper; ctx.fill(); ctx.strokeStyle = isSelComp(c) ? COLORS.accent : COLORS.ink; ctx.lineWidth = PIN_RING_W; ctx.stroke(); }
    }
  }

  // selected box pins
  if (!exp) {
    for (const it of sel.values()) {
      if (it.t !== 'bpin') continue;
      const p = pinWorld({ c: it.id, p: it.pin });
      if (!p) continue;
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 6, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // labels (always on top, with paper halo so symbols and wires never obscure them)
  for (const c of doc.comps) {
    const selected = isSelComp(c);
    for (const it of compLabels(c)) {
      if (!it.text) continue;
      const color = it.type === 'comp' ? (selected ? COLORS.accent : COLORS.ink) : it.type === 'pin' ? '#4a5058' : it.type === 'ver' ? COLORS.version : COLORS.ink;
      haloText(ctx, it.text, it.x, it.y, it.font, it.align, color);
    }
  }
  for (const cb of doc.cables) {
    const text = cableText(cb);
    if (!text || isSolo(cb)) continue;
    const L = cableLabelLayout(cb);
    ctx.save();
    ctx.translate(L.x, L.y);
    ctx.rotate(L.angle);
    haloText(ctx, text, 0, 0, { weight: 600, size: 11 }, 'center', cableSel(cb) ? COLORS.accent : COLORS.ink);
    ctx.restore();
  }
  for (const w of doc.wires) {
    const text = wireText(w);
    if (!text) continue;
    const L = wireLabelLayout(w);
    if (!L) continue;
    ctx.save();
    ctx.translate(L.x, L.y);
    ctx.rotate(L.angle);
    // one halo for every label position, centred on the wire included
    haloText(ctx, text, 0, L.base, FONTS.wire, 'center', !exp && sel.has(`w${w.id}`) ? COLORS.accent : COLORS.ink, 'alphabetic');
    ctx.restore();
  }

  if (!exp) drawOverlays(ctx);
}

function drawOverlays(ctx) {
  const { doc } = state;
  const hov = state.hover;

  // control points on selected / hovered wires
  for (const w of doc.wires) {
    const show = state.sel.has(`w${w.id}`) || (hov && hov.wire === w) || w.pts.some((_, i) => state.sel.has(`p${w.id}:${i}`));
    if (!show) continue;
    w.pts.forEach((p, i) => {
      if (p.splice) return; // the splice on this point is its handle
      const s = state.sel.has(`p${w.id}:${i}`);
      const hot = hov && hov.t === 'cp' && hov.wire === w && hov.i === i;
      ctx.fillStyle = s ? COLORS.accent : '#fff';
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.5;
      const r = hot ? 4.5 : 3.5;
      ctx.beginPath(); ctx.rect(p.x * G - r, p.y * G - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    });
  }

  // a selected or hovered wire's shield contacts get a ring: a jumper between two touching shields
  // has nothing else to show
  for (const w of doc.wires) {
    const selected = state.sel.has(`w${w.id}`), hot = hov && hov.t === 'wire' && hov.wire === w;
    if (!selected && !hot) continue;
    for (const c of drawnPath(w).contacts) {
      ctx.strokeStyle = selected ? COLORS.accent : COLORS.accentSoft; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.p.x * G, c.p.y * G, 7, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // end point handles on selected wires: drag one to reconnect that end
  for (const w of doc.wires) {
    if (!state.sel.has(`w${w.id}`)) continue;
    for (const end of ['a', 'b']) {
      const p = pinWorld(w[end]);
      if (!p) continue;
      const hot = (hov && hov.t === 'wend' && hov.wire === w && hov.end === end) || (state.drag?.kind === 'wend' && state.drag.wire === w && state.drag.end === end);
      // a handle is a blue ring around the end, leaving its connection mark visible inside
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = hot ? 2.4 : 1.8;
      ctx.beginPath(); ctx.arc(p.x * G, p.y * G, hot ? 7.5 : 6.5, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // cable route handles, shown while any of its conductors is selected or hovered
  for (const cb of doc.cables) {
    const ms = cableMembers(cb);
    const show = ms.some((w) => state.sel.has(`w${w.id}`) || (hov && hov.wire === w)) || (hov && hov.cable === cb)
      || cb.pts.some((_, i) => state.sel.has(`q${cb.id}:${i}`));
    if (!show) continue;
    cb.pts.forEach((p, i) => {
      const s = state.sel.has(`q${cb.id}:${i}`);
      const hot = hov && hov.t === 'tp' && hov.cable === cb && hov.i === i;
      ctx.fillStyle = s ? COLORS.accent : '#fff';
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.5;
      const r = hot ? 5 : 4;
      ctx.beginPath(); ctx.arc(p.x * G, p.y * G, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
  }

  // hovered shield connection point
  if (hov && hov.t === 'spin') {
    const c = shieldPinPos(hov.cable, hov.end);
    const dx = state.mouse.x - c.x, dy = state.mouse.y - c.y, l = Math.hypot(dx, dy) || 1;
    const p = l > 0.05 ? { x: c.x + (dx / l) * SHIELD_R, y: c.y + (dy / l) * SHIELD_R } : c;
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 5.5, 0, Math.PI * 2); ctx.stroke();
  }

  // cable in progress: picked starts, route so far, picked ends
  const cd = state.cableDraft;
  if (cd) {
    const mouse = { x: Math.round(state.mouse.x), y: Math.round(state.mouse.y) };
    if (hov && hov.t === 'pin') Object.assign(mouse, pinWorld({ c: hov.comp.id, p: hov.pin }));
    const starts = cd.starts.map(specPosOf), ends = cd.ends.map(specPosOf);
    ctx.save();
    ctx.strokeStyle = COLORS.ghost; ctx.fillStyle = COLORS.accent; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    if (cd.pts.length) {
      const routing = !cd.ends.length && !cd.routeDone;
      const route = [...cd.pts, ...(routing ? [mouse] : [])];
      for (const s0 of starts) { tracePath(ctx, [s0, cd.pts[0]]); ctx.stroke(); }
      tracePath(ctx, route); ctx.stroke();
      for (const e of ends) { tracePath(ctx, [cd.pts[cd.pts.length - 1], e]); ctx.stroke(); }
      if (!routing) { tracePath(ctx, [cd.pts[cd.pts.length - 1], mouse]); ctx.stroke(); }
    } else if (starts.length === cd.n) {
      for (const s0 of starts) { tracePath(ctx, [s0, mouse]); ctx.stroke(); }
    }
    ctx.setLineDash([]);
    for (const q of [...starts, ...cd.pts, ...ends]) { ctx.beginPath(); ctx.arc(q.x * G, q.y * G, 3.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.font = fontCss({ weight: 700, size: 10 }); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [...starts, ...ends].forEach((q, i) => {
      const n = (i % cd.n) + 1;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q.x * G + 9, q.y * G - 9, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = COLORS.accent; ctx.fillText(String(n), q.x * G + 9, q.y * G - 8.5);
    });
    ctx.restore();
  }

  // hovered pin ring
  if (hov && hov.t === 'pin') {
    const p = pinWorld({ c: hov.comp.id, p: hov.pin });
    if (p) {
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 6, 0, Math.PI * 2); ctx.stroke();
    }
  }
  // split marker when wiring onto an existing wire
  if (hov && hov.t === 'wire' && (state.tool === 'wire' || state.drag?.kind === 'pinwire' || state.drag?.kind === 'wend')) {
    const x = Math.round(state.mouse.x), y = Math.round(state.mouse.y);
    ctx.fillStyle = COLORS.accent;
    ctx.beginPath(); ctx.arc(x * G, y * G, 4, 0, Math.PI * 2); ctx.fill();
  }

  // black box editing: picked pins, the pin or group being dragged, and the minus buttons
  const minus = (q, hot) => {
    ctx.save();
    ctx.fillStyle = hot ? COLORS.danger : '#fff';
    ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(q.x * G, q.y * G, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = hot ? '#fff' : COLORS.danger; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(q.x * G - 3.5, q.y * G); ctx.lineTo(q.x * G + 3.5, q.y * G); ctx.stroke();
    ctx.restore();
  };
  const leadGlow = (comp, pinId, color) => {
    const sym = symbolFor(comp), p = sym.pinMap.get(pinId);
    if (!p) return;
    const a = xf(comp, sym, p.x, p.y), b = xf(comp, sym, p.side === 'L' ? 0 : sym.box.inner, p.y);
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x * G, a.y * G); ctx.lineTo(b.x * G, b.y * G); ctx.stroke();
    // the pin's function label is part of the pin too: it glows with the leader
    const f = compLabels(comp).find((it) => it.type === 'func' && it.pin === pinId && it.text);
    if (f) { ctx.fillStyle = color; roundRect(ctx, f.rect.x0 - 4, f.rect.y0 - 1, f.rect.x1 - f.rect.x0 + 8, f.rect.y1 - f.rect.y0 + 2, 6); ctx.fill(); }
    ctx.restore();
  };
  // a selected box's blank pins (spaces) show as a faint dashed leader, so they can be found,
  // dragged and removed
  for (const c of state.doc.comps) {
    if (!editingBox(c)) continue;
    const sym = symbolFor(c);
    if (!sym.box) continue;
    ctx.save(); ctx.strokeStyle = COLORS.accent; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]); ctx.lineCap = 'round';
    for (const p of sym.pins) {
      if (!p.blank) continue;
      const a = xf(c, sym, p.x, p.y), b = xf(c, sym, p.side === 'L' ? 0 : sym.box.inner, p.y);
      ctx.beginPath(); ctx.moveTo(a.x * G, a.y * G); ctx.lineTo(b.x * G, b.y * G); ctx.stroke();
    }
    ctx.restore();
  }
  // a selected pin (its tip clicked) glows like a picked one
  for (const it of state.sel.values()) if (it.t === 'bpin') { const c = getComp(it.id); if (c && symbolFor(c).box) leadGlow(c, it.pin, COLORS.accentSoft); }
  const outlineGlow = (comp, gid, color) => {
    const sym = symbolFor(comp), o = sym.box.outlines.find((x) => x.group === gid);
    if (!o) return;
    const a = xf(comp, sym, o.x0, o.top), b = xf(comp, sym, o.x1, o.bottom);
    ctx.save(); ctx.fillStyle = color;
    roundRect(ctx, Math.min(a.x, b.x) * G - 3, Math.min(a.y, b.y) * G - 3, Math.abs(b.x - a.x) * G + 6, Math.abs(b.y - a.y) * G + 6, 4);
    ctx.fill(); ctx.restore();
  };
  const picks = boxPicks();
  if (picks) for (const id of picks.pins) leadGlow(picks.comp, id, COLORS.accentSoft);
  const rd = state.drag?.kind === 'reorder' ? state.drag : null;
  const gd = state.drag?.kind === 'gmove' ? state.drag : null;
  if (rd) leadGlow(rd.comp, rd.pin, COLORS.accentSoft);
  else if (hov && hov.t === 'blead') leadGlow(hov.comp, hov.pin, COLORS.accentFaint);
  if (gd) outlineGlow(gd.comp, gd.group, COLORS.accentSoft);
  else if (hov && (hov.t === 'ghead' || hov.t === 'gdel')) outlineGlow(hov.comp, hov.group, COLORS.accentFaint);
  if (!rd && !gd && hov) {
    // a pin's minus beside the hovered pin; a group's minus (ungroup) on the hovered group's top edge
    if (hov.t === 'boxdel' || hov.t === 'blead' || (hov.t === 'pin' && symbolFor(hov.comp).box && editingBox(hov.comp))) {
      const sym = symbolFor(hov.comp), p = sym.pinMap.get(hov.pin);
      if (p) minus(boxDelPos(hov.comp, sym, p), hov.t === 'boxdel');
    }
    if (hov.t === 'ghead' || hov.t === 'gdel') {
      const sym = symbolFor(hov.comp), o = sym.box.outlines.find((x) => x.group === hov.group);
      if (o) minus(groupDelPos(hov.comp, sym, o), hov.t === 'gdel');
    }
  }

  // black box "add pin" hot zone
  if (hov && hov.t === 'boxadd') {
    const sym = symbolFor(hov.comp);
    const { LL, RL, inner } = sym.box;
    const y = hov.row + 1;
    const from = hov.side === 'L' ? xf(hov.comp, sym, -LL, y) : xf(hov.comp, sym, inner + RL, y);
    const to = hov.side === 'L' ? xf(hov.comp, sym, 0, y) : xf(hov.comp, sym, inner, y);
    ctx.save();
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(from.x * G, from.y * G); ctx.lineTo(to.x * G, to.y * G); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = COLORS.accent;
    ctx.beginPath(); ctx.arc(from.x * G, from.y * G, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(from.x * G - 3.5, from.y * G); ctx.lineTo(from.x * G + 3.5, from.y * G);
    ctx.moveTo(from.x * G, from.y * G - 3.5); ctx.lineTo(from.x * G, from.y * G + 3.5);
    ctx.stroke();
    ctx.restore();
  }

  // wire in progress
  if (state.wire) {
    const startPos = state.wire.start.ref ? pinWorld(state.wire.start.ref) : state.wire.start.pos;
    let end = { x: Math.round(state.mouse.x), y: Math.round(state.mouse.y) };
    if (hov && hov.t === 'pin') end = pinWorld({ c: hov.comp.id, p: hov.pin }) || end;
    if (hov && hov.t === 'spin') end = shieldPinPos(hov.cable, hov.end);
    const pts = [startPos, ...state.wire.pts, end];
    ctx.save();
    tracePath(ctx, pts);
    ctx.strokeStyle = COLORS.ghost; ctx.globalAlpha = 0.85; // the wire takes its color once it's made
    ctx.lineWidth = 2.4; ctx.setLineDash([6, 4]); ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = COLORS.accent;
    for (const p of [startPos, ...state.wire.pts]) { ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 3, 0, Math.PI * 2); ctx.fill(); }
  }

  // a conductor being added to a cable: the finished first end, and the end being routed now, each
  // from its end of the band
  const cnd = state.cond, ccb = cnd && getCable(cnd.cable);
  if (ccb) {
    let to = { x: Math.round(state.mouse.x), y: Math.round(state.mouse.y) };
    if (hov && hov.t === 'pin') to = pinWorld({ c: hov.comp.id, p: hov.pin }) || to;
    if (hov && hov.t === 'spin') to = shieldPinPos(hov.cable, hov.end);
    const end = condEnd(), from = condEndPos(ccb, end);
    const legs = [[from, ...cnd.pts, to]];
    if (cnd.done) legs.push([condEndPos(ccb, cnd.done.end), ...cnd.done.pts, specPosOf(cnd.done.spec)]);
    ctx.save();
    ctx.strokeStyle = COLORS.ghost; ctx.globalAlpha = 0.85; ctx.lineWidth = 2.4; ctx.setLineDash([6, 4]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const P of legs) { tracePath(ctx, P); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = COLORS.accent;
    for (const P of legs) for (const p of P.slice(0, -1)) { ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 3, 0, Math.PI * 2); ctx.fill(); }
    if (cnd.done) { const p = specPosOf(cnd.done.spec); ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 3, 0, Math.PI * 2); ctx.fill(); }
    // the band end being routed out of
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(from.x * G, from.y * G, 7, 0, Math.PI * 2); ctx.stroke();
  }

  // marquee
  // marquee: dragged top to bottom selects what's fully inside (solid outline);
  // bottom to top selects anything it touches (dashed outline). Left or right doesn't matter.
  const d = state.drag;
  if (d && d.kind === 'marquee') {
    const x0 = Math.min(d.x0, d.x1) * G, y0 = Math.min(d.y0, d.y1) * G;
    const w = Math.abs(d.x1 - d.x0) * G, h = Math.abs(d.y1 - d.y0) * G;
    const z = state.view.zoom;
    ctx.save();
    ctx.fillStyle = COLORS.accentFaint; ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.2 / z;
    if (marqueeCrossing(d)) ctx.setLineDash([5 / z, 4 / z]);
    ctx.strokeRect(x0, y0, w, h);
    ctx.restore();
  }

  // placement ghost
  if (state.tool === 'place' && state.mouse.inside) {
    const r = resolveSeq(state.place.seq);
    if (r) {
      const ghost = ghostComp();
      ghost.x = Math.round(state.mouse.x); ghost.y = Math.round(state.mouse.y);
      ghost.rot = r.kind === 'box' ? 0 : state.place.rot; ghost.mir = r.kind === 'box' ? false : state.place.mir;
      ghost.seq = state.place.seq;
      ghost.pins = state.place.template ? state.place.template.boxPins : [];
      ghost.groups = state.place.template ? state.place.template.boxGroups : [];
      symCache.delete(ghost); // a template ghost's pins change while the seq stays 'B'
      drawComp(ctx, ghost, COLORS.accent, 0.7);
      const sym = symbolFor(ghost);
      ctx.fillStyle = COLORS.accent;
      for (const p of sym.pins) {
        const w = xf(ghost, sym, p.x, p.y);
        ctx.beginPath(); ctx.arc(w.x * G, w.y * G, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}

const specPosOf = (s) => (s.ref ? pinWorld(s.ref) : s.pos);

const _ghost = { id: -1, seq: 'R', x: 0, y: 0, rot: 0, mir: false, label: '', pinLabels: {}, pins: [] };
const ghostComp = () => _ghost;

// ---------- grid ----------
function drawGrid(ctx, W, H) {
  const v = state.view, s = G * v.zoom;
  const step = s < 7 ? 5 : 1;
  const i0 = Math.floor(-v.px / s / step) * step, i1 = Math.ceil((W - v.px) / s);
  const j0 = Math.floor(-v.py / s / step) * step, j1 = Math.ceil((H - v.py) / s);
  for (let i = i0; i <= i1; i += step) {
    const x = Math.round(v.px + i * s);
    for (let j = j0; j <= j1; j += step) {
      const y = Math.round(v.py + j * s);
      const major = i % 5 === 0 && j % 5 === 0;
      ctx.fillStyle = major ? COLORS.gridMajor : COLORS.grid;
      const r = major ? 1.5 : 1;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
}

// ---------- main render ----------
function render() {
  const cv = state.canvas;
  const ctx = cv.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, W, H);
  drawGrid(ctx, W, H);
  const v = state.view;
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.px, dpr * v.py);
  drawScene(ctx);
  state.afterRender && state.afterRender();
}

function exportPNG(fileName) {
  const b = contentBounds();
  if (!b) { alert('Nothing to export yet.'); return; }
  const pad = 2.5, scale = 2;
  const w = (b.x1 - b.x0 + pad * 2) * G, h = (b.y1 - b.y0 + pad * 2) * G;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * scale); cv.height = Math.ceil(h * scale);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, -(b.x0 - pad) * G * scale, -(b.y0 - pad) * G * scale);
  drawScene(ctx, { export: true });
  cv.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName || 'wireable'}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
}

