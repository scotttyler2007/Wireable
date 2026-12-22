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

// ---------- labels: one hit area and one hover halo (REV-153) ----------
// Every label has a frame: its centre, its text's width and height (world px) and its angle. The
// frame plus LABEL_PAD on every side is where the label is hit, and the halo drawn while it's hovered
// is exactly that area.
const LABEL_PAD = 3;
const labelH = (font) => Math.round(font.size * 1.25);
const rectFrame = (r) => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, w: r.x1 - r.x0, h: r.y1 - r.y0, angle: 0 });
// Is world point (grid units) on the frame's hit area?
function onLabel(F, wx, wy) {
  if (!F) return false;
  const dx = wx * G - F.x, dy = wy * G - F.y, cs = Math.cos(F.angle || 0), sn = Math.sin(F.angle || 0);
  return Math.abs(dx * cs + dy * sn) <= F.w / 2 + LABEL_PAD && Math.abs(-dx * sn + dy * cs) <= F.h / 2 + LABEL_PAD;
}
// Highlights (REV-220): every hover and selection tint is the label halo's, the accent at 0.3. They
// are drawn on one layer, solid, and the layer laid over the scene once at that strength (multiplied,
// so ink under a highlight stays ink): where two highlights overlap it's tinted once, never darker.
const HL_ALPHA = 0.3;
let hl = null, hlCanvas = null; // the layer's context while a scene is drawn, and its canvas
// open connection marks, white and kept clear of every highlight (REV-318): { m, x, y, r }
let hlHoles = [];
function hlBegin(ctx) {
  if (!ctx.canvas || typeof document === 'undefined') return;
  hlCanvas ||= document.createElement('canvas');
  if (hlCanvas.width !== ctx.canvas.width || hlCanvas.height !== ctx.canvas.height) { hlCanvas.width = ctx.canvas.width; hlCanvas.height = ctx.canvas.height; }
  hl = hlCanvas.getContext('2d');
  hl.setTransform(1, 0, 0, 1, 0, 0);
  hl.clearRect(0, 0, hlCanvas.width, hlCanvas.height);
  hlHoles = [];
}
function hlEnd(ctx) {
  if (!hl) return;
  // cut the open marks out of the layer, so they stay white under a highlight
  if (hlHoles.length) {
    hl.save(); hl.globalCompositeOperation = 'destination-out'; hl.fillStyle = '#000';
    for (const h of hlHoles) { hl.setTransform(h.m); hl.beginPath(); hl.arc(h.x, h.y, h.r, 0, Math.PI * 2); hl.fill(); }
    hl.restore(); hlHoles = [];
  }
  hl = null;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = HL_ALPHA; ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(hlCanvas, 0, 0);
  ctx.restore();
}
// Where a highlight goes and its color: the layer (at the canvas's current transform) in the solid
// accent, or with no layer the canvas itself in the tint.
function hlOn(ctx) {
  if (!hl) return [ctx, COLORS.accentSoft];
  hl.setTransform(ctx.getTransform());
  return [hl, COLORS.accent];
}
// A label's halo: a highlight, unless given another fill (a paper backing).
function drawLabelHalo(ctx, F, fill = null) {
  const [c, col] = fill ? [ctx, fill] : hlOn(ctx);
  c.save();
  c.translate(F.x, F.y); c.rotate(F.angle || 0);
  c.fillStyle = col;
  roundRect(c, -F.w / 2 - LABEL_PAD, -F.h / 2 - LABEL_PAD, F.w + 2 * LABEL_PAD, F.h + 2 * LABEL_PAD, 4);
  c.fill();
  c.restore();
}
// A box's group and sub-group names (REV-154): [{ run, sub, name, font, F }], F a label frame.
function handleFrames(c) {
  const sym = symbolFor(c), out = [];
  if (!sym.box) return out;
  for (const r of sym.box.runs) {
    const hd = r.handle;
    for (const t of [{ x0: hd.x0, x1: hd.x1, y: hd.y, name: hd.name, sub: null }, ...hd.subs.map((s) => ({ ...s, sub: s.id }))]) {
      const font = t.sub ? FONTS.sub : FONTS.grip;
      const a = xf(c, sym, t.x0, t.y), b = xf(c, sym, t.x1, t.y);
      const w = measure(t.name, font), left = Math.min(a.x, b.x) * G;
      out.push({ run: r, sub: t.sub, name: t.name, font, F: { x: left + w / 2, y: a.y * G, w, h: labelH(font), angle: 0 } });
    }
  }
  return out;
}

// How much bigger than the usual label a black box's label is drawn: with the square root of the
// box's area, never below 1 (the usual size), and capped so the text stays within the box's width.
const BOX_LABEL_K = 0.05, BOX_LABEL_MAX = 2.5;
const MATE_LABEL_SCALE = 1.25; // a pair's label: 15 px against its halves' 11 px names (REV-234)
function boxLabelScale(text, b) {
  const wpx = (b.x1 - b.x0) * G, hpx = (b.y1 - b.y0) * G;
  let s = (BOX_LABEL_K * Math.sqrt(wpx * hpx)) / FONTS.comp.size;
  const tw = text ? measure(text, FONTS.comp) : 0;
  if (tw) s = Math.min(s, (0.9 * wpx) / tw);
  return Math.max(1, Math.min(BOX_LABEL_MAX, s));
}

function rectFor(x, y, w, h, align) {
  const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  return { x0, y0: y - h / 2, x1: x0 + w, y1: y + h / 2 };
}

// Every text a part shows: pin names, connector names, box pin functions, its label and version.
// Each item: { type, text, font, align, x, y (world px), w, rect, pin?/conn? }.
function compLabels(comp) {
  if (isAnnot(comp)) return []; // a text label is its own text (REV-105), as are notes and flags
  const sym = symbolFor(comp);
  const out = [];
  const isBox = !!sym.box;
  let top = worldBounds(comp).y0;
  // a text at local point (lx, ly); `emptyW` is the hit width it keeps while it has no text
  const add = (type, extra, lx, ly, text, font, align, emptyW, lineH) => {
    const a = xf(comp, sym, lx, ly), x = a.x * G, y = a.y * G;
    const w = text ? measure(text, font) : emptyW;
    out.push({ type, ...extra, text, font, align, x, y, w, rect: rectFor(x, y, w, labelH(font), align) });
    return a;
  };
  // a free point (a wire's loose end) has no labels at all, and a splice no pin label: it is a
  // connection point itself, named by its own label only (REV-38, REV-39)
  if (isFreePoint(comp)) return out;
  for (const p of kindOf(comp) === 'node' ? [] : sym.pins) {
    const text = isBox ? p.label : (comp.pinLabels?.[p.id] ?? p.label ?? '');
    const a = add('pin', { pin: p.id }, p.la.x, p.la.y, text, FONTS.pin, 'center', 10, LINE_H.pin);
    if (text) top = Math.min(top, a.y - 0.35);
  }
  // a box's count of hidden pins, inside its bottom edge (LRU-76): drawn, fitted and printed like
  // any label, but not a target (a press there is on the box's move handle)
  const hn = sym.box?.hiddenNote;
  if (hn) add('hidden', {}, hn.x, hn.y, hn.text, FONTS.sub, 'center', 0, LINE_H.pin);
  for (const t of sym.connLabels || []) add('cnlabel', { conn: t.conn, side: t.side }, t.x, t.y, t.text, FONTS.conn, 'center', 24, LINE_H.pin);
  for (const t of sym.texts || []) {
    add('func', { pin: t.pin }, t.x, t.y, t.text, FONTS.func, t.align, 10, LINE_H.func);
    if (!t.cfg) continue;
    // a configured pin's mark: small and subdued, after its function text (before it on the right)
    const f = out[out.length - 1], mw = measure(CFG_MARK, FONTS.ver);
    const mx = t.align === 'left' ? f.rect.x1 + 5 : f.rect.x0 - 5 - mw;
    out.push({ type: 'cfg', pin: t.pin, text: CFG_MARK, font: FONTS.ver, align: 'left', x: mx, y: f.y + 1, w: mw, rect: rectFor(mx, f.y + 1, mw, 11, 'left') });
  }
  // The part's own label: on the side chosen in the inspector (labelPos N/E/S/W), or by default
  // above it, or beside it for a vertical part (its wires leave from the top).
  const text = comp.labelHidden ? '' : compText(comp); // hidden with the inspector's eye (REV-214)
  const pos = labelSide(comp);
  const b = worldBounds(comp);
  // a plug and jack pair's label centres over the halves it shows, not the room both would take
  // (REV-329)
  if (comp.mate && sym.box?.outlines.length) {
    const xs = [], ys = [];
    for (const o of sym.box.outlines) for (const [x, y] of [[o.x0, o.top], [o.x1, o.bottom]]) { const p = xf(comp, sym, x, y); xs.push(p.x); ys.push(p.y); }
    b.x0 = Math.min(...xs); b.x1 = Math.max(...xs); b.y0 = Math.min(...ys); b.y1 = Math.max(...ys);
  }
  // a black box's label grows with the box (never smaller than the usual label, never wider than the box)
  // a plug and receptacle pair's label is a size up from its halves' names, so the two never read
  // as one (REV-234)
  const scale = comp.mate ? MATE_LABEL_SCALE : isBox ? boxLabelScale(text, b) : 1;
  const font = scale === 1 ? FONTS.comp : { ...FONTS.comp, size: FONTS.comp.size * scale };
  const w = text ? measure(text, font) : 24;
  // A templated box's version, or a plug and jack pair's type, small and subdued: with the label
  // above or below the part it follows the label on its line; with the label beside the part it
  // goes on a line of its own, centred under the label, the two placed as one block (REV-364, REV-365)
  const ver = comp.template?.version, mtag = typeof mateTag === 'function' ? mateTag(comp) : '';
  const vt = ver ? `v${ver}` : mtag, vw = vt ? measure(vt, FONTS.ver) : 0;
  const under = !!vt && (pos === 'E' || pos === 'W') && !(radialLabelOk(comp) && typeof comp.labelAng === 'number');
  const subDy = under ? labelH(font) / 2 + 6 : 0; // the label's centre to the muted line's
  const bw = under ? Math.max(w, vw) : w; // the block's width
  // pin names stick out of the part's outline; the label clears them too
  let left = b.x0, right = b.x1, bottom = b.y1;
  for (const it of out) {
    // the hidden-pins note too, which an inline connector shows under its outline (REV-367)
    if (it.type === 'hidden' && it.text) { left = Math.min(left, it.rect.x0 / G); right = Math.max(right, it.rect.x1 / G); bottom = Math.max(bottom, it.rect.y1 / G); continue; }
    if (it.type !== 'pin' || !it.text) continue;
    left = Math.min(left, (it.x - it.w / 2) / G); right = Math.max(right, (it.x + it.w / 2) / G);
    bottom = Math.max(bottom, it.y / G + 0.35);
  }
  // placed anywhere round the part (REV-315), or on its side; a symbol's own label spot sets where a
  // label above it centres
  const ang = radialLabelOk(comp) && typeof comp.labelAng === 'number' ? labelAngle(comp) * Math.PI / 180 : null;
  let nx = (b.x0 + b.x1) / 2;
  if (ang == null && pos === 'N' && sym.labelAt) { const a = xf(comp, sym, sym.labelAt.x, sym.labelAt.y); if (!comp.mate) nx = a.x; top = Math.min(top, a.y); }
  const { x, y, align } = labelAround({ left, right, top, bottom, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, nx }, pos, ang, w, { scale, under, bw, subDy });
  out.push({ type: 'comp', text, font, align, x, y, w, rect: rectFor(x, y, w, labelH(font), align) });
  // the muted line (REV-226 for a pair's type), its own size whatever the label's
  if (under) {
    const vx = x, vy = y + subDy;
    out.push({ type: 'ver', text: vt, font: FONTS.ver, align: 'center', x: vx, y: vy, w: vw, rect: rectFor(vx, vy, vw, 11, 'center') });
  } else if (vt) {
    // on the label's right, on its baseline (a bigger label's too)
    const end = align === 'left' ? x + (text ? w : 0) : align === 'right' ? x : x + (text ? w / 2 : 0);
    const vx = text ? end + 6 : end - vw / 2, vy = y + 1 + (FONTS.comp.size * scale - FONTS.comp.size) * 0.35;
    out.push({ type: 'ver', text: vt, font: FONTS.ver, align: 'left', x: vx, y: vy, w: vw, rect: rectFor(vx, vy, vw, 11, 'left') });
  }
  return out;
}

// Where a label goes round an outline (REV-417): a part's label, and a split's reference round its
// squiggle (REV-415), placed by this one function. `o`: the outline's extent in grid units (left,
// right, top, bottom: the label clears all of it), cx the x a label below centres on, nx the one a
// label above does (a symbol's own spot), cy the y a label beside it centres on. `side` N/E/S/W, or
// `ang` (radians) for anywhere round it (REV-315), still reading level, just clear of the outline.
// `w` the label's width (px). A label beside it with a muted line under it (under, REV-365) is
// placed as one block, bw wide and subDy from the label's centre to the line's.
function labelAround(o, side, ang, w, { scale = 1, under = false, bw = w, subDy = 0 } = {}) {
  if (ang != null) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const cx = ((o.left + o.right) / 2) * G, cy = ((o.top + o.bottom) / 2) * G;
    const reachX = ((o.right - o.left) / 2) * G + 6 + bw / 2, reachY = ((o.bottom - o.top) / 2) * G + (dy < 0 ? 8 : 9) * scale + subDy / 2;
    const s = Math.min(Math.abs(dx) > 1e-6 ? reachX / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? reachY / Math.abs(dy) : Infinity);
    return { x: cx + dx * s, y: cy + dy * s - subDy / 2, align: 'center' };
  }
  if (side === 'E' || side === 'W') {
    // beside it: the block's near edge just clear, the label and its muted line centred on each
    // other, the two together level with the middle
    const s = side === 'E' ? 1 : -1;
    const x = (side === 'E' ? o.right : o.left) * G + s * 6, y = o.cy * G - subDy / 2;
    return under ? { x: x + s * bw / 2, y, align: 'center' } : { x, y, align: side === 'E' ? 'left' : 'right' };
  }
  if (side === 'S') return { x: o.cx * G, y: o.bottom * G + 9 * scale, align: 'center' };
  return { x: (o.nx ?? o.cx) * G, y: o.top * G - 8 * scale, align: 'center' };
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
// Parts whose label can go anywhere round them (REV-315): not an LRU or inline connector, whose
// labels keep to their sides, nor a text label, which is its own text.
const radialLabelOk = (c) => !!c && !isAnnot(c) && !c.mate && !symbolFor(c).box;
// REV-373: the side is kept as the part has it unmirrored, so mirroring a part swaps a label on its
// left or right (above and below stay); turning a part never moves its label (it used to go beside
// a turned part by default)
const MIRROR_SIDE = { E: 'W', W: 'E', N: 'N', S: 'S' };
function labelSide(comp) {
  const s = LABEL_SIDES.includes(comp.labelPos) ? comp.labelPos : 'N';
  return comp.mir ? MIRROR_SIDE[s] : s;
}
function setLabelSide(comp, side) { comp.labelPos = comp.mir ? MIRROR_SIDE[side] : side; }
// a label placed round the part (REV-315): its angle as drawn, mirrored with the part like a side
const mirrorAngle = (a) => ((((180 - a) % 360) + 540) % 360) - 180;
function labelAngle(comp) { return typeof comp.labelAng !== 'number' ? null : comp.mir ? mirrorAngle(comp.labelAng) : comp.labelAng; }
function setLabelAngle(comp, a) { comp.labelAng = comp.mir ? mirrorAngle(a) : a; }

// Wire label: LABEL_GAP off the chosen segment, rotated to it. Shielded or not, the gap is the same;
// labels are drawn last, with a paper halo, so one on a shielded stretch reads over the shield.
// `at`: which of its labels, the wire's own place or one of its copies (REV-314)
function wireLabelLayout(wire, at = wire) {
  const path = wirePath(wire);
  if (path.length < 2) return null;
  let i = Math.min(Math.max(0, at.labelSeg || 0), path.length - 2);
  // never inside a cable's band, nor across a split (REV-326): the nearest stretch that's drawn
  const hid = hiddenSegs(wire, path);
  if (hid.includes(i)) for (let k = 1; k < path.length; k++) { if (i - k >= 0 && !hid.includes(i - k)) { i -= k; break; } if (i + k <= path.length - 2 && !hid.includes(i + k)) { i += k; break; } }
  const a = path[i], b = path[i + 1];
  const t = at.labelT ?? 0.5;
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
function cableLabelLayout(cb, at = cb) {
  const P = cableSpine(cb);
  let i = Math.min(Math.max(0, at.labelSeg || 0), P.length - 2);
  const hid = calloutSegs(P); // never across a split (REV-326)
  if (hid.includes(i)) i = i > 0 ? i - 1 : Math.min(i + 1, P.length - 2);
  const a = P[i], b = P[i + 1];
  const t = at.labelT ?? 0.5;
  const f = labelFrame(a, b);
  const mx = (a.x + (b.x - a.x) * t) * G, my = (a.y + (b.y - a.y) * t) * G;
  // like a wire's label: on its usual side (1), the other side (-1) or centred on the band (0),
  // and turned over if asked
  const side = cb.labelSide === -1 ? -1 : cb.labelSide === 0 ? 0 : 1;
  const off = side * (cableRadius(cb) * G + 6);
  const text = cableText(cb);
  const w = text ? measure(text, FONTS.wire) : 24;
  return { x: mx + f.nx * off, y: my + f.ny * off, angle: f.ang + (cb.labelFlip ? Math.PI : 0), w, h: LINE_H.wire, seg: i };
}

// A wire's or cable's labels (REV-314): its own, then its copies, each { labelSeg, labelT } on a
// stretch of its own. A copy left on a stretch that already has one (after a bend came out) isn't
// drawn; the label being dragged always is. [{ L, at, k }], k -1 for its own label.
const labelSpots = (o) => [o, ...(o.labelCopies || [])];
function labelLayouts(o, isCable) {
  const spots = labelSpots(o), dragged = state.drag?.spot, used = new Set(), out = [];
  const lay = (at) => (isCable ? cableLabelLayout(o, at) : wireLabelLayout(o, at));
  const first = dragged && spots.includes(dragged) ? lay(dragged) : null;
  if (first) used.add(first.seg);
  spots.forEach((at, k) => {
    if (at === dragged) { if (first) out.push({ L: first, at, k: k - 1 }); return; }
    const L = lay(at);
    if (!L || (k > 0 && used.has(L.seg))) return;
    used.add(L.seg); out.push({ L, at, k: k - 1 });
  });
  return out;
}

// Shield: a dotted capsule around the route, a constant SHIELD_R from it. Its ends and the outside
// of every corner are arcs of that same radius; the inside of a corner meets in a point. `cb` is a
// cable, or the points of a conductor's own shield (condShieldRun).
// (`{ run, R }`: one piece of a split cable's, REV-326)
function traceShield(ctx, cb) {
  const R = cb.run ? cb.R : Array.isArray(cb) ? COND_SHIELD_R : SHIELD_R, P = cb.run ? uniquePts(cb.run) : Array.isArray(cb) ? uniquePts(cb) : cableSpine(cb);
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
  // a split cable's shield is drawn round each piece (REV-326)
  if (!Array.isArray(cb) && !cb.run && cableCallout(cb) >= 0) {
    const P = cableSpine(cb);
    for (const run of splitRuns(P, calloutSegs(P))) {
      if (run.length < 2) continue;
      const cut = clipPastSquiggles(ctx, [run]); // nothing past the squiggle (REV-415)
      strokeShield(ctx, { run, R: SHIELD_R });
      if (cut) ctx.restore();
    }
    return;
  }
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
function trimToRim(pts, R = SHIELD_R) {
  const c = pts[0];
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
const shieldEndRef = (ref) => shieldOn(ref); // a cable's shield, or a conductor's own (REV-3)
// A wire as drawn: trimmed to the rim at any shield end, plus the contact dot(s) where it meets a shield.
// `hidden` is the index (in pts) of the stretch inside a cable's band, or -1.
function drawnPath(w) {
  let pts = wirePath(w);
  const contacts = [];
  let hidden = hiddenSegs(w, pts); // inside its cable's band, and its splits (REV-326)
  if (pts.length < 2) return { pts, contacts, hidden };
  const dr = drainArcs(w);
  if (dr.a) {
    pts = [...dr.a, ...pts.slice(1)];
    hidden = hidden.map((h) => h + dr.a.length - 1);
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
    pts = trimToRim(pts, shieldR(ref));
    if (atEnd) pts.reverse();
    else hidden = hidden.map((h) => h - (n - pts.length)).filter((h) => h >= 0);
    contacts.push({ p: atEnd ? pts[pts.length - 1] : pts[0], cb: getCable(ref.c), wire: w });
  }
  return { pts, contacts, hidden };
}
// Where a wire's end is seen to be: its pin, or for an end on a shield, the contact where the wire
// meets the shield's rim (a drain's hook lands there, not at the cable's end point). A selected
// wire's end handle sits here, so it is grabbed where it's drawn.
function wireEndSpot(w, end) {
  if (!shieldEndRef(w[end])) return pinWorld(w[end]);
  const { pts } = drawnPath(w);
  return end === 'a' ? pts[0] : pts[pts.length - 1];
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
// Paths from points in grid units.
function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x * G, pts[0].y * G);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x * G, pts[i].y * G);
}
// A circle of radius r (world px) around grid point p.
function traceCircle(ctx, p, r) {
  ctx.beginPath();
  ctx.arc(p.x * G, p.y * G, r, 0, TAU);
}
const fillCircle = (ctx, p, r, color) => { traceCircle(ctx, p, r); if (color) ctx.fillStyle = color; ctx.fill(); };
const strokeCircle = (ctx, p, r, color, width) => { traceCircle(ctx, p, r); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
// A connection mark: a filled dot when connected, else an open ring on paper.
function connectionMark(ctx, p, on, { r, fill, ring, ringW }) {
  traceCircle(ctx, p, r);
  if (on) { ctx.fillStyle = fill; ctx.fill(); return; }
  // an open one is white, like a box, and no highlight shows through it (REV-318)
  ctx.fillStyle = COLORS.boxFill; ctx.fill();
  if (hl) hlHoles.push({ m: ctx.getTransform(), x: p.x * G, y: p.y * G, r: r + ringW / 2 });
  ctx.strokeStyle = ring; ctx.lineWidth = ringW; ctx.stroke();
}

function drawWire(ctx, wire, pts) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const col = colorHex(wire.color);
  const W = wireWidths(wire); // four widths, by gauge class (XS, S, M, L)
  tracePath(ctx, pts);
  if (!col) {
    ctx.strokeStyle = COLORS.ink; ctx.lineWidth = W.plain; ctx.stroke();
    return;
  }
  ctx.strokeStyle = COLORS.casing; ctx.lineWidth = W.casing; ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = W.fill; ctx.stroke();
  const tr = colorHex(wire.tracer);
  if (tr) {
    ctx.save();
    // the wire's own color shows in long dashes, the tracer in short ones, so they can't be
    // mistaken for each other (REV-132)
    ctx.setLineDash([5, 9]); ctx.lineDashOffset = -8; ctx.lineCap = 'butt';
    ctx.strokeStyle = tr; ctx.lineWidth = W.fill; ctx.stroke();
    ctx.restore();
  }
}

// The cable: one band, twice a wire's width, in the cable's color, with round ends and corners
// like every other line on the canvas. A shielded single wire is drawn as the wire itself.
function drawBundle(ctx, cb, highlight) {
  const P = cableSpine(cb);
  if (P.length < 2 || !cableMembers(cb).length || isSolo(cb)) return; // (a view's one-conductor cable is still a band, REV-289)
  const W = cableWidth(cb) * G;
  // a split cable is drawn as its two pieces (REV-326)
  const runs = splitRuns(P, calloutSegs(P)).filter((r) => r.length > 1);
  const trace = (c) => { c.beginPath(); for (const r of runs) { c.moveTo(r[0].x * G, r[0].y * G); for (let i = 1; i < r.length; i++) c.lineTo(r[i].x * G, r[i].y * G); } };
  if (highlight) {
    const [c, col] = hlOn(ctx);
    c.save(); const cut = clipPastSquiggles(c, runs); trace(c); c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = col; c.lineWidth = W + 8; c.stroke(); if (cut) c.restore(); c.restore();
  }
  const cut = clipPastSquiggles(ctx, runs); // nothing past a split's squiggle (REV-415)
  trace(ctx);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.casing; ctx.lineWidth = W; ctx.stroke();
  ctx.strokeStyle = colorHex(cb.color || 'WHT') || '#ffffff'; ctx.lineWidth = W - 3.2 * W / (CABLE_W_S * G); ctx.stroke();
  if (cut) ctx.restore();
}
// A cable conductor is drawn as its two leads: `pts` split around the stretches `hidden` (a segment
// index, or a list of them: inside the bundle, and each split, REV-326; -1 or [] for none).
function splitRuns(pts, hidden) {
  const hs = (Array.isArray(hidden) ? hidden : [hidden]).filter((h) => h >= 0).sort((a, b) => a - b);
  const out = [];
  let s = 0;
  for (const h of hs) { out.push(pts.slice(s, h + 1)); s = h + 1; }
  out.push(pts.slice(s));
  return out;
}
const wireRuns = (w, pts) => splitRuns(pts, hiddenSegs(w, pts));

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

// Clip away the given box bodies (grid units), each in turn, so nothing drawn next shows on them.
function clipOutBoxes(ctx, rects) {
  for (const r of rects || []) {
    ctx.beginPath();
    ctx.rect(-1e7, -1e7, 2e7, 2e7);
    ctx.rect(r.x0 * G, r.y0 * G, (r.x1 - r.x0) * G, (r.y1 - r.y0) * G);
    ctx.clip('evenodd');
  }
}

// A text label's leader (REV-109): a line from the label to its end mark: a dot, a box, an arrow or
// nothing (REV-396), through any bends (REV-397), which are kept as offsets from the label so they
// move with it. It starts on the label's rounded outline (the frame's, shown or not), round the
// corners' arcs too (REV-398), aimed at its first bend or its end. A selected label's end and bends
// get blue rings: they're handles.
const LEADER_ENDS = ['dot', 'box', 'arrow', 'none'];
const LEADER_CORNER = 0.3; // the frame's corner radius (symbols.js, text)
function leaderEnd(c) { return { x: c.x + c.leader.dx, y: c.y + c.leader.dy }; }
function leaderBends(c) { return (c.leader.pts || []).map((p) => ({ x: c.x + p.dx, y: c.y + p.dy })); }
// where the leader leaves the label's outline toward point t; null when t is on or inside it
function leaderStart(c, t) {
  const b = worldBounds(c), r = Math.min(LEADER_CORNER, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2);
  const q = { x: clamp(t.x, b.x0 + r, b.x1 - r), y: clamp(t.y, b.y0 + r, b.y1 - r) };
  const dx = t.x - q.x, dy = t.y - q.y, L = Math.hypot(dx, dy);
  return L > r + 0.01 ? { x: q.x + (dx / L) * r, y: q.y + (dy / L) * r } : null;
}
// the leader's whole path, world grid units: outline point (if any), bends, end
function leaderPath(c) {
  const bs = leaderBends(c), e = leaderEnd(c), s = leaderStart(c, bs[0] || e);
  return s ? [s, ...bs, e] : [...bs, e];
}
function drawLeader(ctx, c, color, sel) {
  const P = leaderPath(c), e = P[P.length - 1], kind = LEADER_ENDS.includes(c.leader.end) ? c.leader.end : 'dot';
  // the way the end points: along the last stretch, or away from the label's middle
  const b = worldBounds(c), from = P.length > 1 ? P[P.length - 2] : { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  let ux = e.x - from.x, uy = e.y - from.y; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  const AL = 9, AW = 4; // the arrowhead's length and half width (px)
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (P.length > 1) {
    ctx.beginPath(); ctx.moveTo(P[0].x * G, P[0].y * G);
    for (let i = 1; i < P.length - 1; i++) ctx.lineTo(P[i].x * G, P[i].y * G);
    // an arrow's line stops at its head's base, so the point stays sharp
    const back = kind === 'arrow' ? Math.min(AL - 1, ul * G) : 0;
    ctx.lineTo(e.x * G - ux * back, e.y * G - uy * back); ctx.stroke();
  }
  if (kind === 'dot') { ctx.beginPath(); ctx.arc(e.x * G, e.y * G, 3, 0, Math.PI * 2); ctx.fill(); }
  else if (kind === 'box') { roundRect(ctx, e.x * G - 3, e.y * G - 3, 6, 6, 1.2); ctx.fill(); }
  else if (kind === 'arrow') {
    const tx = e.x * G, ty = e.y * G, bx = tx - ux * AL, by = ty - uy * AL;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(bx - uy * AW, by + ux * AW); ctx.lineTo(bx + uy * AW, by - ux * AW); ctx.closePath();
    ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
  }
  if (sel) {
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(e.x * G, e.y * G, 6.5, 0, Math.PI * 2); ctx.stroke();
    for (const p of leaderBends(c)) { roundRect(ctx, p.x * G - 4, p.y * G - 4, 8, 8, 1.5); ctx.stroke(); }
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

// ---------- scene ----------
function drawScene(ctx, opts = {}) {
  const exp = !!opts.export;
  const { doc } = state;
  const hov = exp ? null : state.hover;
  if (!exp) hlBegin(ctx);
  // an export shows no selection
  const isSelComp = (c) => !exp && isCompSel(c);
  const isSelWire = (w) => !exp && isWireSel(w);
  const compColor = (c) => (isSelComp(c) || (!exp && typeof flagHot === 'function' && flagHot(c)) ? COLORS.accent : kindOf(c) === 'text' ? textInk(c) : COLORS.ink);

  // wire counts per pin (for the pin connection marks)
  const counts = new Map();
  for (const w of doc.wires) for (const r of [w.a, w.b]) { const k = `${r.c}:${r.p}`; counts.set(k, (counts.get(k) || 0) + 1); }

  // hover underlay for components
  if (hov && (hov.t === 'comp' || hov.t === 'clabel' || hov.t === 'plabel' || hov.t === 'flabel' || hov.t === 'barea') && !isSelComp(hov.comp)) {
    // an LRU's halo is its hit areas (REV-207): its body and the flanks it has, filled as one shape
    // (the rectangles wind the same way, so where they overlap is tinted once); anything else its bounds
    const R = boxHitRects(hov.comp) || [worldBounds(hov.comp)];
    const [c, col] = hlOn(ctx);
    c.save();
    // the box's own body stays white, as when this tint was drawn under it (REV-220), and so do its
    // connector outlines, filled white like it (REV-313), and an inline connector's halves: each
    // cut out with the very corners it's drawn with (REV-316)
    const sym = symbolFor(hov.comp);
    if (sym.box) {
      const mate = !!hov.comp.mate;
      // in the part's own frame, so turned and mirrored parts keep their corners where they're drawn
      const cut = (f) => { c.save(); c.translate(hov.comp.x * G, hov.comp.y * G); c.rotate((hov.comp.rot || 0) * Math.PI / 2); if (hov.comp.mir) c.scale(-1, 1); c.scale(G, G); c.translate(-sym.center.x, -sym.center.y); f(); c.restore(); };
      const shapes = [];
      if (!mate) shapes.push((c) => rrect(c, 0, 0, sym.box.inner, sym.box.H, BOX_R));
      for (const o of sym.box.outlines) shapes.push((c) => rrect(c, o.x0, o.top, o.x1 - o.x0, o.bottom - o.top, mate ? mateR(o) : connR(o)));
      for (const s of shapes) {
        c.beginPath();
        const m = c.getTransform(); c.setTransform(1, 0, 0, 1, 0, 0); c.rect(-1e7, -1e7, 2e7, 2e7); c.setTransform(m);
        cut(() => s(c));
        c.clip('evenodd');
      }
    }
    c.fillStyle = col;
    c.beginPath();
    for (const b of R) c.roundRect((b.x0 - 0.3) * G, (b.y0 - 0.3) * G, (b.x1 - b.x0 + 0.6) * G, (b.y1 - b.y0 + 0.6) * G, 6);
    c.fill('nonzero');
    c.restore();
  }

  // an LRU whose template is being edited in place (TPL-3): an accent outline, rounded, with a tag
  if (!exp) {
    for (const c of doc.comps) {
      if (!c.edit) continue;
      const b = worldBounds(c), x = (b.x0 - 0.45) * G, y = (b.y0 - 0.45) * G, w = (b.x1 - b.x0 + 0.9) * G, h = (b.y1 - b.y0 + 0.9) * G;
      ctx.save();
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([7, 5]);
      roundRect(ctx, x, y, w, h, 8); ctx.stroke();
      ctx.setLineDash([]);
      const tag = 'Editing template';
      ctx.font = fontCss(FONTS.grip);
      const tw = ctx.measureText(tag).width + 12;
      ctx.fillStyle = COLORS.accent; roundRect(ctx, x + 8, y - 8, tw, 16, 8); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(tag, x + 14, y);
      ctx.restore();
    }
  }

  // components, under every wire and cable (REV-30: wires are always above parts); splices and
  // terminals are drawn by the connection rule below instead
  // (text labels are drawn last, over the wires: below)
  for (const c of doc.comps) {
    if (isPointish(c) || isAnnot(c)) continue;
    drawComp(ctx, c, compColor(c), 1, 'all');
  }
  // the boxes over each part: its pin marks and labels, drawn later, stay hidden under them (REV-50)
  const over = new Map(doc.comps.map((c) => [c, isFreePoint(c) ? [] : boxesOver(c, doc.comps)]));

  // any of its conductors selected
  const cableSel = (cb) => !exp && cableMembers(cb).some(isWireSel);

  // wires (cable conductors as their two leads); wires on a shield end start at the capsule's rim
  const contacts = [];
  for (const w of doc.wires) {
    const dp = drawnPath(w), pts = dp.pts;
    contacts.push(...dp.contacts);
    if (pts.length < 2) continue;
    const runs = splitRuns(pts, dp.hidden);
    const selected = isSelWire(w);
    const hovered = hov && (hov.t === 'wire' || hov.t === 'wlabel') && hov.wire === w;
    for (const run of runs) {
      if (run.length < 2) continue;
      if (selected || hovered) {
        const [c, col] = hlOn(ctx);
        const cut = clipPastSquiggles(c, [run]); // nothing past a split's squiggle (REV-415)
        tracePath(c, run);
        c.strokeStyle = col;
        c.lineWidth = 10; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke();
        if (cut) c.restore();
      }
      const cut = clipPastSquiggles(ctx, [run]);
      drawWire(ctx, w, run);
      if (cut) ctx.restore();
    }
  }

  // cable bundles, over the ends of their leads
  for (const cb of doc.cables) {
    const all = !exp && cableMembers(cb).length && isCableSel(cb);
    const hovered = hov && hov.t === 'cable' && hov.cable === cb;
    drawBundle(ctx, cb, all || hovered || (!exp && cableSel(cb)));
  }

  // the squiggles where wires and cables are split (REV-326)
  drawCallouts(ctx, exp, 'marks');

  // cable shields, drawn over the wires and cables they wrap
  for (const cb of doc.cables) {
    if (!cb.shield) continue;
    ctx.save();
    ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.strokeStyle = cableSel(cb) ? COLORS.accent : COLORS.ink;
    strokeShield(ctx, cb);
    ctx.restore();
  }
  // a conductor's own shield, inside its cable's: a stub round each lead where it leaves the band
  for (const w of doc.wires) {
    if (!hasOwnShield(w)) continue;
    ctx.save();
    ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.strokeStyle = !exp && isWireSel(w) ? COLORS.accent : COLORS.ink;
    for (const end of ['A', 'B']) { const run = condShieldRun(w, end); if (run) strokeShield(ctx, run); }
    ctx.restore();
  }

  // shield contacts: a contact only exists where a wire is connected, so it's the ordinary filled
  // connection dot, on the capsule's rim (shields joined where they touch share one)
  for (const { p } of contacts) fillCircle(ctx, p, PIN_DOT, COLORS.ink);


  // Design rule: a connection point with nothing connected is an empty circle; a connected one is
  // filled. A splice (placed, or the automatic point where wires meet or a wire ends) is connected
  // once two or more things meet at it, so a wire's loose end is an empty circle. A terminal is
  // connected once anything is. Empty circles are an editing aid and are left out of exports.
  // (connectionStatus in model.js decides; mid-drag it's the status from the drag's start)
  // in a view, a pin connected in the master shows connected, even if its wire isn't in the view
  const conn = typeof viewConnections === 'function' ? viewConnections(liveConnections()) : liveConnections();
  for (const c of doc.comps) {
    if (!isPointish(c)) continue;
    const terminal = kindOf(c) === 'terminal', at = xf(c, symbolFor(c), 0, 0);
    const on = !!conn.get(`${c.id}:1`);
    if (!on && exp && !terminal) continue;
    const col = compColor(c);
    connectionMark(ctx, at, on, terminal
      ? { r: 0.2 * G, fill: col, ring: col, ringW: 2 }
      : { r: on ? PIN_DOT : PIN_RING, fill: col, ring: col, ringW: PIN_RING_W });
  }

  // connection status on every pin: a filled dot when something is connected (a wire, or another
  // part's pin stacked on it), an open circle when nothing is. Open circles are an editing aid and
  // stay out of exports. Splices and terminals are connection points themselves and draw their own.
  for (const c of doc.comps) {
    if (isPointish(c)) continue;
    const sym = symbolFor(c);
    ctx.save(); clipOutBoxes(ctx, over.get(c));
    for (const p of sym.pins) {
      if (p.blank) continue; // a blank box pin is a space, not a connection point
      const w = xf(c, sym, p.x, p.y);
      const on = !!conn.get(`${c.id}:${p.id}`);
      if (!on && exp) continue;
      // always ink: a blue ring means a handle, never connection status (selection shows otherwise)
      connectionMark(ctx, w, on, { r: on ? PIN_DOT : PIN_RING, fill: COLORS.ink, ring: COLORS.ink, ringW: PIN_RING_W });
    }
    ctx.restore();
  }

  // selected box pins
  if (!exp) {
    for (const it of state.sel.values()) {
      if (it.t !== 'bpin') continue;
      const p = pinWorld({ c: it.id, p: it.pin });
      if (p) strokeCircle(ctx, p, 6, COLORS.accent, 2);
    }
  }

  // the hovered label's halo: its hit area (REV-153). Its frame is found again under the pointer
  // each frame (REV-249): one kept from when it was hovered stayed behind when the label moved (a
  // drag, the arrow keys); now it follows the label, or goes once the label isn't under the pointer.
  if (hov?.F) {
    const f = typeof hoverAt === 'function' && state.mouse?.inside ? hoverAt(state.mouse) : null;
    const same = f?.F && f.t === hov.t && f.comp === hov.comp && f.wire === hov.wire && f.cable === hov.cable;
    if (same) drawLabelHalo(ctx, f.F);
  }
  // labels (always on top, with paper halo so symbols and wires never obscure them)
  for (const c of doc.comps) {
    const selected = isSelComp(c);
    ctx.save(); clipOutBoxes(ctx, over.get(c));
    for (const it of compLabels(c)) {
      if (!it.text) continue;
      const color = it.type === 'comp' ? (selected ? COLORS.accent : COLORS.ink) : it.type === 'pin' ? COLORS.pinText : it.type === 'ver' || it.type === 'cfg' || it.type === 'hidden' ? COLORS.version : COLORS.ink;
      haloText(ctx, it.text, it.x, it.y, it.font, it.align, color);
    }
    ctx.restore();
  }
  for (const cb of doc.cables) {
    const text = cableText(cb);
    if (!text || isSolo(cb) || cb.labelHidden) continue;
    for (const { L } of labelLayouts(cb, true)) {
      ctx.save();
      ctx.translate(L.x, L.y);
      ctx.rotate(L.angle);
      haloText(ctx, text, 0, 0, FONTS.cable, 'center', cableSel(cb) ? COLORS.accent : COLORS.ink);
      ctx.restore();
    }
  }
  for (const w of doc.wires) {
    const text = wireText(w);
    if (!text || w.labelHidden) continue;
    for (const { L } of labelLayouts(w, false)) {
      ctx.save();
      ctx.translate(L.x, L.y);
      ctx.rotate(L.angle);
      // one halo for every label position, centred on the wire included
      haloText(ctx, text, 0, L.base, FONTS.wire, 'center', isSelWire(w) ? COLORS.accent : COLORS.ink, 'alphabetic');
      ctx.restore();
    }
  }

  drawCallouts(ctx, exp, 'labels'); // the references at splits (REV-326)

  // text labels (REV-127): a layer of their own over the parts, wires and their labels, in their
  // layer order among themselves; a label's leader (REV-109) just under it
  for (const c of doc.comps) {
    if (!isAnnot(c)) continue;
    if (c.leader) drawLeader(ctx, c, compColor(c), isSelComp(c));
    if (!exp && typeof drawNotesUnder === 'function' && isNotes(c)) drawNotesUnder(ctx, c); // the picked note's row (REV-148)
    drawComp(ctx, c, compColor(c), 1, 'all');
  }

  // what a view draws besides its parts and wires (a connector's face, a part's rating)
  if (typeof drawViewExtras === 'function') drawViewExtras(ctx, exp);

  if (!exp) { drawOverlays(ctx); if (typeof drawNotesOverlays === 'function') drawNotesOverlays(ctx); }
}

// Where a wire being drawn would end now: the hovered pin or shield end, else the grid point under
// the pointer.
function pointerTarget(hov) {
  const p = snapP(state.mouse);
  if (hov?.t === 'pin') return pinWorld({ c: hov.comp.id, p: hov.pin }) || p;
  if (hov?.t === 'spin') return pinWorld(spinRef(hov));
  return p;
}
// A wire or conductor being drawn: dashed legs in the ghost color, a dot at each placed point.
function drawGhostLegs(ctx, legs) {
  ctx.save();
  ctx.strokeStyle = COLORS.ghost; ctx.globalAlpha = 0.85; // the wire takes its color once it's made
  ctx.lineWidth = 2.4; ctx.setLineDash([6, 4]); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const P of legs) { tracePath(ctx, P); ctx.stroke(); }
  ctx.restore();
  for (const P of legs) for (const p of P.slice(0, -1)) fillCircle(ctx, p, 3, COLORS.accent);
}
// A round button on the canvas: − (remove, red) or + (add, blue).
function roundButton(ctx, q, kind, hot) {
  const x = q.x * G, y = q.y * G;
  ctx.save();
  if (kind === 'minus') {
    ctx.fillStyle = hot ? COLORS.danger : '#fff';
    ctx.strokeStyle = COLORS.danger; ctx.lineWidth = 1.6;
    traceCircle(ctx, q, 7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = hot ? '#fff' : COLORS.danger;
  } else {
    fillCircle(ctx, q, 7, COLORS.accent);
    ctx.strokeStyle = '#fff';
  }
  ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 3.5, y); ctx.lineTo(x + 3.5, y);
  if (kind === 'plus') { ctx.moveTo(x, y - 3.5); ctx.lineTo(x, y + 3.5); }
  ctx.stroke();
  ctx.restore();
}

function drawOverlays(ctx) {
  const { doc } = state;
  const hov = state.hover;

  // control points on selected / hovered wires
  for (const w of doc.wires) {
    const show = isWireSel(w) || (hov && hov.wire === w) || w.pts.some((_, i) => state.sel.has(`p${w.id}:${i}`));
    if (!show) continue;
    w.pts.forEach((p, i) => {
      if (p.splice) return; // the splice on this point is its handle
      const s = state.sel.has(`p${w.id}:${i}`);
      const hot = hov && hov.t === 'cp' && hov.wire === w && hov.i === i;
      ctx.fillStyle = s ? COLORS.accent : '#fff';
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.5;
      const r = hot ? 4.5 : 3.5;
      // a node is a small square with rounded corners (REV-33): circles are for connection points
      ctx.beginPath(); roundRect(ctx, p.x * G - r, p.y * G - r, r * 2, r * 2, 1.5); ctx.fill(); ctx.stroke();
    });
  }

  // a hovered wire's shield contacts get a ring: a jumper between two touching shields has nothing
  // else to show (a selected wire's contacts are its end handles, drawn below)
  for (const w of doc.wires) {
    const hot = hov && hov.t === 'wire' && hov.wire === w;
    if (!hot || isWireSel(w)) continue;
    const [hc, col] = hlOn(ctx);
    for (const c of drawnPath(w).contacts) strokeCircle(hc, c.p, 7, col, 2);
  }

  // end point handles on selected wires: drag one to reconnect that end
  for (const w of doc.wires) {
    if (!isWireSel(w)) continue;
    for (const end of ['a', 'b']) {
      const p = wireEndSpot(w, end);
      if (!p) continue;
      const hot = (hov && hov.t === 'wend' && hov.wire === w && hov.end === end) || (state.drag?.kind === 'wend' && state.drag.wire === w && state.drag.end === end);
      // a handle is a blue ring around the end, leaving its connection mark visible inside
      strokeCircle(ctx, p, hot ? 7.5 : 6.5, COLORS.accent, hot ? 2.4 : 1.8);
    }
  }

  // cable route handles, shown while any of its conductors is selected or hovered
  for (const cb of doc.cables) {
    const ms = cableMembers(cb);
    const show = ms.some((w) => isWireSel(w) || (hov && hov.wire === w)) || (hov && hov.cable === cb)
      || cb.pts.some((_, i) => state.sel.has(`q${cb.id}:${i}`));
    if (!show) continue;
    cb.pts.forEach((p, i) => {
      const s = state.sel.has(`q${cb.id}:${i}`);
      const hot = hov && hov.t === 'tp' && hov.cable === cb && hov.i === i;
      ctx.fillStyle = s ? COLORS.accent : '#fff';
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.5;
      // a node is a small square with rounded corners, as a wire's is (REV-247)
      const r = hot ? 4.5 : 3.5;
      ctx.beginPath(); roundRect(ctx, p.x * G - r, p.y * G - r, r * 2, r * 2, 1.5); ctx.fill(); ctx.stroke();
    });
  }

  // hovered shield connection point
  if (hov && hov.t === 'spin' && pinWorld(spinRef(hov))) {
    const c = pinWorld(spinRef(hov));
    const dx = state.mouse.x - c.x, dy = state.mouse.y - c.y, l = Math.hypot(dx, dy) || 1;
    const R = shieldR(spinRef(hov));
    const p = l > 0.05 ? { x: c.x + (dx / l) * R, y: c.y + (dy / l) * R } : c;
    strokeCircle(ctx, p, 5.5, COLORS.accent, 2);
  }

  // cable in progress: picked starts, route so far, picked ends
  const cd = state.cableDraft;
  if (cd) {
    // (a cable's ends snap to pins only)
    const mouse = hov?.t === 'pin' ? pointerTarget(hov) : snapP(state.mouse);
    const starts = cd.starts.map(specPos), ends = cd.ends.map(specPos);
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
    for (const q of [...starts, ...cd.pts, ...ends]) fillCircle(ctx, q, 3.5);
    ctx.font = fontCss({ weight: 700, size: 10 }); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [...starts, ...ends].forEach((q, i) => {
      const n = (i % cd.n) + 1;
      fillCircle(ctx, { x: q.x + 9 / G, y: q.y - 9 / G }, 6.5, '#fff');
      ctx.fillStyle = COLORS.accent; ctx.fillText(String(n), q.x * G + 9, q.y * G - 8.5);
    });
    ctx.restore();
  }

  // hovered pin ring; an unselected wire's free end shows the same ring (REV-38; a selected wire's
  // ends have their own handles, above)
  if (hov && hov.t === 'pin') {
    const p = pinWorld({ c: hov.comp.id, p: hov.pin });
    if (p) strokeCircle(ctx, p, 6, COLORS.accent, 2);
  } else if (hov && hov.t === 'splice') {
    // a splice shows the same ring as every connection point, selected or not (REV-41)
    strokeCircle(ctx, hov.comp, 6, COLORS.accent, 2);
  } else if (hov && hov.t === 'wend' && !isWireSel(hov.wire)) {
    const p = wireEndSpot(hov.wire, hov.end);
    if (p) strokeCircle(ctx, p, 6, COLORS.accent, 2);
  }
  // split marker when wiring onto an existing wire
  if (hov && hov.t === 'wire' && (state.tool === 'wire' || state.drag?.kind === 'pinwire' || state.drag?.kind === 'wend')) {
    fillCircle(ctx, snapP(state.mouse), 4, COLORS.accent);
  }

  // black box editing: picked pins, the pin or connector being dragged, and the minus buttons
  const leadGlow = (comp, pinId) => {
    const sym = symbolFor(comp), p = sym.pinMap.get(pinId);
    if (!p) return;
    const [c, col] = hlOn(ctx);
    c.save(); c.strokeStyle = col; c.lineWidth = 12; c.lineCap = 'round';
    tracePath(c, leaderEnds(comp, sym, p)); c.stroke();
    // the pin's function label is part of the pin too: it glows with the leader
    const f = compLabels(comp).find((it) => it.type === 'func' && it.pin === pinId && it.text);
    if (f) { c.fillStyle = col; roundRect(c, f.rect.x0 - 4, f.rect.y0 - 1, f.rect.x1 - f.rect.x0 + 8, f.rect.y1 - f.rect.y0 + 2, 6); c.fill(); }
    c.restore();
  };
  // (a pin drag no longer leaves faint ghosts where its pins were: REV-263)
  // a selected box's blank pins (spaces) show as a faint dashed leader, so they can be found,
  // dragged and removed
  for (const c of state.doc.comps) {
    if (!editingBox(c)) continue;
    const sym = symbolFor(c);
    if (!sym.box) continue;
    ctx.save(); ctx.strokeStyle = COLORS.accent; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]); ctx.lineCap = 'round';
    for (const p of sym.pins) if (p.blank && !p.id.startsWith('~g:')) { tracePath(ctx, leaderEnds(c, sym, p)); ctx.stroke(); }
    ctx.restore();
    // each group's handle: its name, small, in the free row above its run of pins (hovered or being
    // dragged, on a soft pill)
    ctx.save(); ctx.font = fontCss(FONTS.grip); ctx.textBaseline = 'middle';
    const dragged = state.drag?.kind === 'reorder' && state.drag.comp === c ? state.drag.pins : null;
    const draggedSub = state.drag?.kind === 'reorder' && state.drag.comp === c && state.drag.sub;
    // the group's name, then each sub-group's name by its own bar (on a pill the size of its hit
    // area, so it reads between two pins' texts); hovered or dragged, the pill is the label's halo
    for (const h of handleFrames(c)) {
      const r = h.run, t = h;
      const hot = hov && hov.t === 'grun' && hov.comp === c && hov.run.pin === r.pin && (hov.sub || null) === t.sub;
      const on = hot || (dragged && (t.sub ? draggedSub === t.sub : !draggedSub && dragged.includes(r.pin)));
      if (on) { ctx.globalAlpha = 1; drawLabelHalo(ctx, h.F); } else if (t.sub) { ctx.globalAlpha = 0.9; drawLabelHalo(ctx, h.F, COLORS.boxFill); }
      ctx.globalAlpha = on ? 1 : 0.7; ctx.fillStyle = COLORS.accent;
      ctx.textAlign = 'center';
      ctx.font = fontCss(h.font);
      ctx.fillText(t.name, h.F.x, h.F.y);
    }
    ctx.restore();
  }
  // a selected pin (its tip clicked) glows like a picked one
  for (const it of state.sel.values()) if (it.t === 'bpin') { const c = getComp(it.id); if (c && symbolFor(c).box) leadGlow(c, it.pin); }
  // a connector's block on one side (a connector split across the box has one on each side)
  const outlineGlow = (comp, gid, side) => {
    const sym = symbolFor(comp), o = sym.box.outlines.find((x) => x.conn === gid && x.side === side);
    if (!o) return;
    const a = xf(comp, sym, o.x0, o.top), b = xf(comp, sym, o.x1, o.bottom);
    const [c, col] = hlOn(ctx);
    c.save(); c.fillStyle = col;
    roundRect(c, Math.min(a.x, b.x) * G - 3, Math.min(a.y, b.y) * G - 3, Math.abs(b.x - a.x) * G + 6, Math.abs(b.y - a.y) * G + 6, 4);
    c.fill(); c.restore();
  };
  // a pin, group or connector drag moves them live (REV-90): what is being dragged glows
  const rd = state.drag?.kind === 'reorder' ? state.drag : null;
  const gd = rd?.cid ? rd : null; // a connector dragged by its name: its outline glows too
  if (rd) for (const id of rd.pins) leadGlow(rd.comp, id);
  if (gd) for (const side of ['L', 'R']) outlineGlow(gd.comp, gd.cid, side);
  const picks = rd ? null : boxPicks();
  if (picks) for (const id of picks.pins) leadGlow(picks.comp, id);
  else if (hov && hov.t === 'blead') for (const id of mateRow(hov.comp, hov.pin)) leadGlow(hov.comp, id); // a pair's row glows whole (REV-235)
  // a group's handle picks the whole group (every connector, both sides): all of it glows
  else if (hov && hov.t === 'grun') for (const p of hov.comp.pins) if (hov.sub ? p.sub === hov.sub : p.group === hov.run.group) leadGlow(hov.comp, p.id);
  if (!gd && hov && hov.t === 'chead') {
    // a connector's header acts on all its pins, on both sides: every block of it glows
    for (const side of hov.area ? [hov.side] : ['L', 'R']) outlineGlow(hov.comp, hov.conn, side); // a connector's area: its side only (REV-342)
  }
  if (!rd && !gd && hov) {
    // a pin's minus beside the hovered pin (a connector has no remove button on the drawing)
    if (!hov.comp?.mate && (hov.t === 'boxdel' || hov.t === 'blead' || (hov.t === 'pin' && symbolFor(hov.comp).box && editingBox(hov.comp)))) {
      const sym = symbolFor(hov.comp), p = sym.pinMap.get(hov.pin);
      if (p) roundButton(ctx, boxDelPos(hov.comp, sym, p), 'minus', hov.t === 'boxdel');
    }
  }

  // black box "add pin" hot zone: a dashed leader where the pin would go, a + at its tip
  if (hov && hov.t === 'boxadd') {
    const sym = symbolFor(hov.comp);
    const { LL, RL, inner, H } = sym.box;
    const y = hov.row + 1;
    const from = hov.side === 'L' ? xf(hov.comp, sym, -LL, y) : xf(hov.comp, sym, inner + RL, y);
    const to = hov.side === 'L' ? xf(hov.comp, sym, 0, y) : xf(hov.comp, sym, inner, y);
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
    tracePath(ctx, [from, to]); ctx.stroke();
    // a free pin below the box's bottom edge: the box, grown down to hold it
    if (!hov.conn && y + 1 > H) {
      ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      tracePath(ctx, [xf(hov.comp, sym, 0, H), xf(hov.comp, sym, 0, y + 1), xf(hov.comp, sym, inner, y + 1), xf(hov.comp, sym, inner, H)]);
      ctx.stroke();
    }
    // added to a connector: its outline, grown down around the new pin, says the pin goes inside
    const o = hov.conn && sym.box.outlines.find((x) => x.conn === hov.conn && x.side === hov.side);
    if (o) {
      ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.lineJoin = 'round';
      tracePath(ctx, [xf(hov.comp, sym, o.x0, o.bottom), xf(hov.comp, sym, o.x0, y + 0.5), xf(hov.comp, sym, o.x1, y + 0.5), xf(hov.comp, sym, o.x1, o.bottom)]);
      ctx.stroke();
    }
    ctx.restore();
    roundButton(ctx, from, 'plus');
  }

  // wire in progress
  if (state.wire) drawGhostLegs(ctx, [[specPos(state.wire.start), ...state.wire.pts, pointerTarget(hov)]]);

  // a conductor being added to a cable: the finished first end, and the end being routed now, each
  // from its end of the band
  const cnd = state.cond, ccb = cnd && getCable(cnd.cable);
  if (ccb) {
    const from = condEndPos(ccb, condEnd());
    const legs = [[from, ...cnd.pts, pointerTarget(hov)]];
    if (cnd.done) legs.push([condEndPos(ccb, cnd.done.end), ...cnd.done.pts, specPos(cnd.done.spec)]);
    drawGhostLegs(ctx, legs);
    if (cnd.done) fillCircle(ctx, specPos(cnd.done.spec), 3);
    // the band end being routed out of
    strokeCircle(ctx, from, 7, COLORS.accent, 2);
  }

  // marquee: dragged top to bottom selects what's fully inside (solid outline);
  // bottom to top selects anything it touches (dashed outline). Left or right doesn't matter.
  const d = state.drag;
  if (d && d.kind === 'marquee') {
    const x0 = Math.min(d.x0, d.x1) * G, y0 = Math.min(d.y0, d.y1) * G;
    const w = Math.abs(d.x1 - d.x0) * G, h = Math.abs(d.y1 - d.y0) * G;
    const z = state.view.zoom;
    ctx.save();
    roundRect(ctx, x0, y0, w, h, Math.min(4 / z, w / 2, h / 2));
    ctx.fillStyle = COLORS.accentFaint; ctx.fill();
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.2 / z; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (marqueeCrossing(d)) ctx.setLineDash([5 / z, 4 / z]);
    ctx.stroke();
    ctx.restore();
  }

  // placement ghost
  if (state.tool === 'place' && state.mouse.inside) {
    const r = resolveSeq(state.place.seq);
    if (r) {
      const mate = !!r.params?.mate, box = r.kind === 'box' && !mate, tpl = state.place.template;
      Object.assign(ghost, {
        ...snapP(state.mouse), seq: state.place.seq,
        rot: box ? 0 : state.place.rot, mir: box ? false : state.place.mir,
        pins: tpl ? tpl.boxPins : [], conns: tpl ? tpl.boxConns : [], groups: tpl ? tpl.boxGroups : [], links: tpl?.boxLinks, hiddenPins: tpl?.boxHiddenPins,
        ...(mate ? mateSample() : { mate: undefined }),
      });
      symCache.delete(ghost); // a template ghost's pins change while the seq stays 'B'
      drawComp(ctx, ghost, COLORS.accent, 0.7);
      const sym = symbolFor(ghost);
      // a part not yet placed has nothing connected: its pins show as empty circles
      ctx.save(); ctx.globalAlpha = 0.7;
      for (const p of sym.pins) if (!p.blank) connectionMark(ctx, xf(ghost, sym, p.x, p.y), false, { r: PIN_RING, fill: COLORS.ink, ring: COLORS.ink, ringW: PIN_RING_W });
      ctx.restore();
    }
  }
  // a locked part's lock (REV-403): by its top right corner while it's picked or under the pointer
  for (const c of doc.comps) if (isLocked(c) && (isCompSel(c) || hov?.comp === c || (typeof boxPicks === 'function' && boxPicks()?.comp === c))) drawLockMark(ctx, c);
  hlEnd(ctx); // the highlights, laid over all at once (REV-220)
}
function drawLockMark(ctx, c) {
  const b = worldBounds(c), s = 0.5 * G, x = (b.x1 + 0.2) * G, y = (b.y0 - 0.2) * G - s;
  ctx.save();
  ctx.translate(x, y); ctx.scale(s / 16, s / 16);
  ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.fillStyle = COLORS.accent; ctx.strokeStyle = COLORS.accent;
  ctx.beginPath(); ctx.moveTo(5.5, 7.5); ctx.lineTo(5.5, 5.25); ctx.arc(8, 5.25, 2.5, Math.PI, 0); ctx.lineTo(10.5, 7.5); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(3, 7.5, 10, 6.5, 1.6); ctx.fill();
  ctx.restore();
}

// The part under the pointer while placing (one object, reused).
const ghost = { id: -1, seq: 'R', x: 0, y: 0, rot: 0, mir: false, label: '', pinLabels: {}, pins: [] };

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
  if (!b) { prjAlert('Nothing to export yet.'); return; }
  const pad = 2.5, scale = 2;
  const w = (b.x1 - b.x0 + pad * 2) * G, h = (b.y1 - b.y0 + pad * 2) * G;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * scale); cv.height = Math.ceil(h * scale);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, -(b.x0 - pad) * G * scale, -(b.y0 - pad) * G * scale);
  drawScene(ctx, { export: true });
  cv.toBlob((blob) => downloadBlob(`${fileName || 'wireable'}.png`, blob));
}
