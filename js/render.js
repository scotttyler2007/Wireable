// Canvas rendering. World space is in px (grid units * G); the view transform maps it to screen.
import { G, COLORS, FONTS, fontCss, measure, colorHex } from './symbols.js';
import { resolveSeq } from './catalog.js';
import {
  state, symbolFor, xf, worldBounds, pinWorld, wirePath, getComp, getWire, kindOf, isPointish, contentBounds,
} from './model.js';

// ---------- label layout (shared by render, hit testing, inline editor) ----------
const LINE_H = { comp: 15, pin: 12, func: 13, wire: 13 };

function rectFor(x, y, w, h, align) {
  const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  return { x0, y0: y - h / 2, x1: x0 + w, y1: y + h / 2 };
}

export function compLabels(comp) {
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
  for (const t of sym.texts || []) {
    const a = xf(comp, sym, t.x, t.y);
    const w = t.text ? measure(t.text, FONTS.func) : 10;
    out.push({ type: 'func', pin: t.pin, text: t.text, font: FONTS.func, align: t.align, x: a.x * G, y: a.y * G, w, rect: rectFor(a.x * G, a.y * G, w, LINE_H.func, t.align) });
  }
  const text = comp.label || '';
  const w = text ? measure(text, FONTS.comp) : 24;
  const vertical = !sym.labelAt && (comp.rot || 0) % 2 === 1 && sym.pins.length > 1;
  if (vertical) {
    // Vertical parts: wires leave from the top, so the label sits beside the symbol instead.
    const b = worldBounds(comp);
    let right = b.x1;
    for (const it of out) if (it.type === 'pin' && it.text) right = Math.max(right, (it.x + it.w / 2) / G);
    const x = right * G + 8, y = ((b.y0 + b.y1) / 2) * G;
    out.push({ type: 'comp', text, font: FONTS.comp, align: 'left', x, y, w, rect: rectFor(x, y, w, LINE_H.comp, 'left') });
    return out;
  }
  let cx;
  if (sym.labelAt) { const a = xf(comp, sym, sym.labelAt.x, sym.labelAt.y); cx = a.x; top = Math.min(top, a.y); }
  else { const b = worldBounds(comp); cx = (b.x0 + b.x1) / 2; }
  const y = top * G - 10;
  out.push({ type: 'comp', text, font: FONTS.comp, align: 'center', x: cx * G, y, w, rect: rectFor(cx * G, y, w, LINE_H.comp, 'center') });
  return out;
}

// Wire label sits half a grid "above" the chosen segment, rotated to it, never upside down.
export function wireLabelLayout(wire) {
  const path = wirePath(wire);
  if (path.length < 2) return null;
  const i = Math.min(Math.max(0, wire.labelSeg || 0), path.length - 2);
  const a = path[i], b = path[i + 1];
  const t = wire.labelT ?? 0.5;
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (ang > Math.PI / 2 - 1e-6) ang -= Math.PI; // vertical text always reads bottom-to-top
  if (ang < -Math.PI / 2 - 1e-6) ang += Math.PI;
  const mx = (a.x + (b.x - a.x) * t) * G, my = (a.y + (b.y - a.y) * t) * G;
  const off = G / 2;
  const x = mx + Math.sin(ang) * off, y = my - Math.cos(ang) * off;
  const w = wire.label ? measure(wire.label, FONTS.wire) : 24;
  return { x, y, angle: ang, w, h: LINE_H.wire, seg: i };
}

function haloText(ctx, text, x, y, font, align, color) {
  ctx.font = fontCss(font);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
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
  tracePath(ctx, pts);
  if (!col) {
    ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 2; ctx.stroke();
    return;
  }
  ctx.strokeStyle = '#2b2f33'; ctx.lineWidth = 4.4; ctx.stroke();
  ctx.strokeStyle = col; ctx.lineWidth = 2.6; ctx.stroke();
  const tr = colorHex(wire.tracer);
  if (tr) {
    ctx.save();
    ctx.setLineDash([6, 6]); ctx.lineCap = 'butt';
    ctx.strokeStyle = tr; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.restore();
  }
}

export function drawComp(ctx, comp, color, alpha = 1) {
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
  sym.draw(ctx);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

const selKeyComp = (id) => `c${id}`;

// ---------- scene ----------
export function drawScene(ctx, opts = {}) {
  const exp = !!opts.export;
  const { doc } = state;
  const sel = state.sel;
  const hov = exp ? null : state.hover;
  const isSelComp = (c) => !exp && sel.has(selKeyComp(c.id));

  // wire counts per pin (for junction dots)
  const counts = new Map();
  for (const w of doc.wires) for (const r of [w.a, w.b]) { const k = `${r.c}:${r.p}`; counts.set(k, (counts.get(k) || 0) + 1); }

  // hover underlay for components
  if (hov && (hov.t === 'comp' || hov.t === 'clabel' || hov.t === 'plabel' || hov.t === 'flabel') && !isSelComp(hov.comp)) {
    const b = worldBounds(hov.comp);
    ctx.fillStyle = COLORS.accentFaint;
    roundRect(ctx, (b.x0 - 0.3) * G, (b.y0 - 0.3) * G, (b.x1 - b.x0 + 0.6) * G, (b.y1 - b.y0 + 0.6) * G, 6);
    ctx.fill();
  }

  // wires
  for (const w of doc.wires) {
    const pts = wirePath(w);
    if (pts.length < 2) continue;
    const selected = !exp && sel.has(`w${w.id}`);
    const hovered = hov && (hov.t === 'wire' || hov.t === 'wlabel') && hov.wire === w;
    if (selected || hovered) {
      tracePath(ctx, pts);
      ctx.strokeStyle = selected ? COLORS.accentSoft : COLORS.accentFaint;
      ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    }
    drawWire(ctx, w, pts);
  }

  // components
  for (const c of doc.comps) drawComp(ctx, c, isSelComp(c) ? COLORS.accent : COLORS.ink);

  // junction dots where several wires meet a component pin
  ctx.fillStyle = COLORS.ink;
  for (const [k, n] of counts) {
    if (n < 2) continue;
    const [cid, pid] = k.split(':');
    const comp = getComp(Number(cid));
    if (!comp || isPointish(comp)) continue;
    const p = pinWorld({ c: comp.id, p: pid });
    if (!p) continue;
    ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 3.2, 0, Math.PI * 2); ctx.fill();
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
      const color = it.type === 'comp' ? (selected ? COLORS.accent : COLORS.ink) : it.type === 'pin' ? '#4a5058' : COLORS.ink;
      haloText(ctx, it.text, it.x, it.y, it.font, it.align, color);
    }
  }
  for (const w of doc.wires) {
    if (!w.label) continue;
    const L = wireLabelLayout(w);
    if (!L) continue;
    ctx.save();
    ctx.translate(L.x, L.y);
    ctx.rotate(L.angle);
    haloText(ctx, w.label, 0, 0, FONTS.wire, 'center', !exp && sel.has(`w${w.id}`) ? COLORS.accent : COLORS.ink);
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
      const s = state.sel.has(`p${w.id}:${i}`);
      const hot = hov && hov.t === 'cp' && hov.wire === w && hov.i === i;
      ctx.fillStyle = s ? COLORS.accent : '#fff';
      ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1.5;
      const r = hot ? 4.5 : 3.5;
      ctx.beginPath(); ctx.rect(p.x * G - r, p.y * G - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    });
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
  if (hov && hov.t === 'wire' && (state.tool === 'wire' || state.drag?.kind === 'pinwire')) {
    const x = Math.round(state.mouse.x), y = Math.round(state.mouse.y);
    ctx.fillStyle = COLORS.accent;
    ctx.beginPath(); ctx.arc(x * G, y * G, 4, 0, Math.PI * 2); ctx.fill();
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
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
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
    const pts = [startPos, ...state.wire.pts, end];
    const col = colorHex(state.wireColor);
    ctx.save();
    tracePath(ctx, pts);
    ctx.strokeStyle = col || COLORS.accent; ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2.4; ctx.setLineDash([6, 4]); ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = COLORS.accent;
    for (const p of [startPos, ...state.wire.pts]) { ctx.beginPath(); ctx.arc(p.x * G, p.y * G, 3, 0, Math.PI * 2); ctx.fill(); }
  }

  // marquee
  const d = state.drag;
  if (d && d.kind === 'marquee') {
    const x0 = Math.min(d.x0, d.x1) * G, y0 = Math.min(d.y0, d.y1) * G;
    const w = Math.abs(d.x1 - d.x0) * G, h = Math.abs(d.y1 - d.y0) * G;
    ctx.fillStyle = COLORS.accentFaint; ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = COLORS.accent; ctx.lineWidth = 1 / state.view.zoom; ctx.strokeRect(x0, y0, w, h);
  }

  // placement ghost
  if (state.tool === 'place' && state.mouse.inside) {
    const r = resolveSeq(state.place.seq);
    if (r) {
      const ghost = ghostComp();
      ghost.x = Math.round(state.mouse.x); ghost.y = Math.round(state.mouse.y);
      ghost.rot = r.kind === 'box' ? 0 : state.place.rot; ghost.mir = r.kind === 'box' ? false : state.place.mir;
      ghost.seq = state.place.seq;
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
export function render() {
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

export function exportPNG(fileName) {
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

export { getWire, kindOf };
