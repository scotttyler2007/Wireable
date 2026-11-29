// Input handling: view navigation, hit testing, tools, selection, inline label editing.
import { G, FONTS, fontCss, measure } from './symbols.js';
import { resolveSeq } from './catalog.js';
import {
  state, getComp, getWire, symbolFor, xf, invXf, pinWorld, wirePath, worldBounds, kindOf, isPointish,
  touch, invalidate, emit, checkpoint, pushUndo, undo, redo, addComp, addWire, splitWire, cleanupNodes,
  removeCp, uid, contentBounds, reindex, eqP,
} from './model.js';
import { compLabels, wireLabelLayout } from './render.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const snapP = (w) => ({ x: Math.round(w.x), y: Math.round(w.y) });

// ---------- view ----------
export const ZMIN = 0.3, ZMAX = 4;
export function toWorld(sx, sy) {
  const v = state.view, s = v.zoom * G;
  return { x: (sx - v.px) / s, y: (sy - v.py) / s };
}
export function clampView() {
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
export function zoomAt(sx, sy, factor) {
  const v = state.view;
  const w = toWorld(sx, sy);
  v.zoom = clamp(v.zoom * factor, ZMIN, ZMAX);
  v.px = sx - w.x * v.zoom * G;
  v.py = sy - w.y * v.zoom * G;
  clampView(); invalidate(); emit();
}
export function zoomCenter(factor) {
  const cv = state.canvas;
  zoomAt(cv.clientWidth / 2, cv.clientHeight / 2, factor);
}
export function fitView() {
  const cv = state.canvas, v = state.view;
  const W = cv.clientWidth, H = cv.clientHeight;
  const b = contentBounds();
  if (!b) { v.zoom = 1; v.px = W / 2; v.py = H / 2; }
  else {
    const pad = 3;
    const z = clamp(Math.min(W / ((b.x1 - b.x0 + pad * 2) * G), H / ((b.y1 - b.y0 + pad * 2) * G)), ZMIN, 2);
    v.zoom = z;
    v.px = W / 2 - ((b.x0 + b.x1) / 2) * G * z;
    v.py = H / 2 - ((b.y0 + b.y1) / 2) * G * z;
  }
  clampView(); invalidate(); emit();
}

// ---------- hit testing ----------
function distSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
  return { d: Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)), t };
}
const inRect = (x, y, r, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;

function hitPin(w, includePoints) {
  let best = null, bd = 0.34;
  const comps = state.doc.comps;
  for (let i = comps.length - 1; i >= 0; i--) {
    const c = comps[i];
    const pointish = isPointish(c);
    if (pointish && !includePoints) continue;
    const sym = symbolFor(c);
    if (sym.box) {
      const l = invXf(c, sym, w.x, w.y);
      for (const p of sym.pins) {
        const inLead = p.side === 'L' ? l.x >= p.x - 0.3 && l.x <= 0.05 : l.x >= sym.box.inner - 0.05 && l.x <= p.x + 0.3;
        if (inLead && Math.abs(l.y - p.y) < 0.34) return { t: 'pin', comp: c, pin: p.id };
      }
      continue;
    }
    for (const p of sym.pins) {
      const pw = xf(c, sym, p.x, p.y);
      const d = Math.hypot(pw.x - w.x, pw.y - w.y);
      if (d < (pointish ? 0.45 : bd)) { bd = d; best = { t: 'pin', comp: c, pin: p.id }; }
    }
  }
  return best;
}

function hitWireSeg(w) {
  let best = null, bd = 0.3;
  for (const wire of state.doc.wires) {
    const path = wirePath(wire);
    for (let i = 0; i < path.length - 1; i++) {
      const r = distSeg(w, path[i], path[i + 1]);
      if (r.d < bd) { bd = r.d; best = { t: 'wire', wire, seg: i, segT: r.t }; }
    }
  }
  return best;
}

// Hover priority (select tool): bend point > pin > box add-zone > wire label > text labels > component body > wire.
export function hitTest(w, mode = 'select') {
  const doc = state.doc;
  if (mode === 'wire') return hitPin(w, true) || hitWireSeg(w);

  for (const wire of doc.wires) {
    for (let i = 0; i < wire.pts.length; i++) {
      const p = wire.pts[i];
      if (Math.hypot(p.x - w.x, p.y - w.y) < 0.3) return { t: 'cp', wire, i };
    }
  }
  const pin = hitPin(w, false);
  if (pin) return pin;

  for (let i = doc.comps.length - 1; i >= 0; i--) {
    const c = doc.comps[i];
    const sym = symbolFor(c);
    if (!sym.box) continue;
    const l = invXf(c, sym, w.x, w.y);
    const { LL, RL, inner, maxRow } = sym.box;
    if (l.y < 0.5 || l.y > maxRow + 2.5) continue;
    const row = clamp(Math.round(l.y - 1), 0, maxRow + 1);
    let side = null;
    if (l.x >= -LL - 0.4 && l.x <= 0.6) side = 'L';
    else if (l.x >= inner - 0.6 && l.x <= inner + RL + 0.4) side = 'R';
    if (side && !c.pins.some((p) => p.side === side && p.row === row)) return { t: 'boxadd', comp: c, side, row };
  }

  const mx = w.x * G, my = w.y * G;
  for (const wire of doc.wires) {
    if (!wire.label) continue;
    const L = wireLabelLayout(wire);
    if (!L) continue;
    const dx = mx - L.x, dy = my - L.y, cs = Math.cos(L.angle), sn = Math.sin(L.angle);
    const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
    if (Math.abs(lx) <= L.w / 2 + 3 && Math.abs(ly) <= L.h / 2 + 2) return { t: 'wlabel', wire };
  }

  for (let i = doc.comps.length - 1; i >= 0; i--) {
    const c = doc.comps[i];
    for (const it of compLabels(c)) {
      if (!it.text || !inRect(mx, my, it.rect, 2)) continue;
      return { t: it.type === 'comp' ? 'clabel' : it.type === 'pin' ? 'plabel' : 'flabel', comp: c, pin: it.pin };
    }
  }
  for (let i = doc.comps.length - 1; i >= 0; i--) {
    const c = doc.comps[i];
    if (inRect(w.x, w.y, worldBounds(c), 0.15)) return { t: 'comp', comp: c };
  }
  return hitWireSeg(w);
}

// ---------- selection ----------
export const selKey = (it) =>
  it.t === 'comp' ? `c${it.id}` : it.t === 'wire' ? `w${it.id}` : it.t === 'cp' ? `p${it.id}:${it.i}` : `b${it.id}:${it.pin}`;
function itemFromHit(h) {
  switch (h.t) {
    case 'cp': return { t: 'cp', id: h.wire.id, i: h.i };
    case 'wire': case 'wlabel': return { t: 'wire', id: h.wire.id };
    case 'pin': return kindOf(h.comp) === 'box' ? { t: 'bpin', id: h.comp.id, pin: h.pin } : { t: 'comp', id: h.comp.id };
    default: return { t: 'comp', id: h.comp.id };
  }
}
export function selectOnly(it) { state.sel.clear(); if (it) state.sel.set(selKey(it), it); }
function toggleSel(it) { const k = selKey(it); if (state.sel.has(k)) state.sel.delete(k); else state.sel.set(k, it); }
export const isSel = (it) => state.sel.has(selKey(it));
export function selectAll() {
  state.sel.clear();
  for (const c of state.doc.comps) state.sel.set(`c${c.id}`, { t: 'comp', id: c.id });
  for (const w of state.doc.wires) state.sel.set(`w${w.id}`, { t: 'wire', id: w.id });
  emit(); invalidate();
}

// ---------- tools ----------
export function setTool(t) {
  if (t !== 'wire') state.wire = null;
  state.tool = t;
  if (t !== 'place') { state.place.seq = ''; state.place.committed = false; }
  state.hover = null;
  emit(); invalidate(); updateCursor();
}

export function flash() { state.flash = performance.now(); emit(); }

export function pressSeqKey(k) {
  k = k.toUpperCase();
  const p = state.place;
  if (state.tool === 'place' && !p.committed && p.seq && resolveSeq(p.seq + k)) {
    p.seq += k;
    emit(); invalidate();
    return true;
  }
  if (resolveSeq(k)) {
    state.wire = null;
    state.tool = 'place';
    if (p.seq[0] !== k) { p.rot = 0; p.mir = false; }
    p.seq = k; p.committed = false;
    selectOnly(null);
    emit(); invalidate(); updateCursor();
    return true;
  }
  flash();
  return false;
}

function placeAt(w) {
  const r = resolveSeq(state.place.seq);
  if (!r) return;
  checkpoint();
  const isBox = r.kind === 'box';
  const c = addComp(state.place.seq, Math.round(w.x), Math.round(w.y), { rot: isBox ? 0 : state.place.rot, mir: isBox ? false : state.place.mir });
  state.place.committed = true;
  selectOnly({ t: 'comp', id: c.id });
  touch();
  if (isBox) { setTool('select'); selectOnly({ t: 'comp', id: c.id }); openEditor({ kind: 'comp', id: c.id }); }
}

// ----- wiring -----
function specFromHit(h, w) {
  if (h && h.t === 'pin') return { ref: { c: h.comp.id, p: h.pin } };
  const pos = snapP(w);
  if (h && h.t === 'wire') return { split: { wire: h.wire.id, seg: h.seg }, pos };
  return { pos };
}
const specPos = (s) => (s.ref ? pinWorld(s.ref) : s.pos);
function materialize(s) {
  if (s.ref) return s.ref;
  if (s.split) { const wire = getWire(s.split.wire); if (wire) return splitWire(wire, s.split.seg, s.pos); }
  const ex = state.doc.comps.find((c) => isPointish(c) && c.x === s.pos.x && c.y === s.pos.y);
  if (ex) return { c: ex.id, p: '1' };
  const n = addComp('N', s.pos.x, s.pos.y, { auto: true });
  return { c: n.id, p: '1' };
}
function wireClick(w) {
  const spec = specFromHit(hitTest(w, 'wire'), w);
  if (!state.wire) { state.wire = { start: spec, pts: [] }; invalidate(); emit(); return; }
  if (spec.ref || spec.split) { finishWire(w); return; }
  const last = state.wire.pts.at(-1) || specPos(state.wire.start);
  if (eqP(last, spec.pos)) return;
  state.wire.pts.push(spec.pos);
  invalidate();
}
function finishWire(w) {
  const ws = state.wire;
  if (!ws) return;
  state.wire = null;
  const snap = JSON.stringify(state.doc);
  const a = materialize(ws.start);
  const b = materialize(specFromHit(hitTest(w, 'wire'), w));
  const pts = ws.pts.slice();
  const pa = pinWorld(a), pb = pinWorld(b);
  while (pts.length && eqP(pts.at(-1), pb)) pts.pop();
  while (pts.length && eqP(pts[0], pa)) pts.shift();
  if (a.c === b.c && a.p === b.p && !pts.length) {
    state.doc = JSON.parse(snap); reindex(); invalidate(); emit();
    return;
  }
  const wire = addWire(a, b, pts, { color: state.wireColor, tracer: state.wireTracer });
  cleanupNodes();
  pushUndo(snap);
  if (state.tool === 'select') selectOnly({ t: 'wire', id: wire.id });
  touch();
}

// ----- moving -----
function collectMovable() {
  const comps = [], compIds = new Set(), pts = new Map();
  for (const it of state.sel.values()) {
    const id = it.t === 'comp' || it.t === 'bpin' ? it.id : null;
    if (id == null || compIds.has(id)) continue;
    const c = getComp(id);
    if (c) { comps.push({ c, x: c.x, y: c.y }); compIds.add(id); }
  }
  for (const wire of state.doc.wires) {
    const all = state.sel.has(`w${wire.id}`) || (compIds.has(wire.a.c) && compIds.has(wire.b.c));
    if (all) wire.pts.forEach((p, i) => pts.set(`${wire.id}:${i}`, { wire, i, x: p.x, y: p.y }));
  }
  for (const it of state.sel.values()) {
    if (it.t !== 'cp') continue;
    const wire = getWire(it.id);
    if (wire && wire.pts[it.i]) pts.set(`${wire.id}:${it.i}`, { wire, i: it.i, x: wire.pts[it.i].x, y: wire.pts[it.i].y });
  }
  return { comps, pts: [...pts.values()] };
}
function applyMove(m, dx, dy) {
  for (const o of m.comps) { o.c.x = o.x + dx; o.c.y = o.y + dy; }
  for (const o of m.pts) o.wire.pts[o.i] = { x: o.x + dx, y: o.y + dy };
}
function nudge(dx, dy) {
  const m = collectMovable();
  if (!m.comps.length && !m.pts.length) return;
  checkpoint(); applyMove(m, dx, dy); touch();
}

// ----- edit operations -----
export function rotateSel(dir = 1) {
  if (state.tool === 'place') { state.place.rot = (state.place.rot + dir + 4) % 4; invalidate(); emit(); return; }
  const comps = [...state.sel.values()].filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter((c) => c && symbolFor(c).rotatable);
  if (!comps.length) return;
  checkpoint();
  for (const c of comps) c.rot = ((c.rot || 0) + dir + 4) % 4;
  touch();
}
export function mirrorSel() {
  if (state.tool === 'place') { state.place.mir = !state.place.mir; invalidate(); emit(); return; }
  const comps = [...state.sel.values()].filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter((c) => c && symbolFor(c).rotatable);
  if (!comps.length) return;
  checkpoint();
  for (const c of comps) c.mir = !c.mir;
  touch();
}
export function deleteSelection() {
  if (!state.sel.size) return;
  checkpoint();
  const doc = state.doc;
  const compIds = new Set(), wireIds = new Set(), cps = new Map();
  for (const it of state.sel.values()) {
    if (it.t === 'comp') compIds.add(it.id);
    else if (it.t === 'wire') wireIds.add(it.id);
    else if (it.t === 'cp') { if (!cps.has(it.id)) cps.set(it.id, []); cps.get(it.id).push(it.i); }
    else if (it.t === 'bpin') {
      const c = getComp(it.id);
      if (c) {
        c.pins = c.pins.filter((p) => p.id !== it.pin);
        doc.wires = doc.wires.filter((w) => !((w.a.c === c.id && w.a.p === it.pin) || (w.b.c === c.id && w.b.p === it.pin)));
      }
    }
  }
  for (const [wid, idx] of cps) {
    const w = getWire(wid);
    if (w) idx.sort((a, b) => b - a).forEach((i) => removeCp(w, i));
  }
  doc.wires = doc.wires.filter((w) => !wireIds.has(w.id) && !compIds.has(w.a.c) && !compIds.has(w.b.c));
  doc.comps = doc.comps.filter((c) => !compIds.has(c.id));
  cleanupNodes();
  state.sel.clear();
  touch();
}
export function cancelAction() {
  if (state.wire) { state.wire = null; invalidate(); emit(); return; }
  if (state.tool !== 'select') { setTool('select'); return; }
  selectOnly(null); emit(); invalidate();
}
function editSelected() {
  if (state.sel.size !== 1) return;
  const it = [...state.sel.values()][0];
  if (it.t === 'comp') openEditor({ kind: 'comp', id: it.id });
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
function addBoxPin(comp, side, row) {
  const snap = JSON.stringify(state.doc);
  const above = comp.pins.filter((p) => p.side === side && p.row < row).sort((a, b) => b.row - a.row)[0];
  const pin = { id: `p${uid()}`, side, row, label: incLabel(above?.label), func: '' };
  comp.pins.push(pin);
  selectOnly({ t: 'comp', id: comp.id });
  touch();
  openEditor({ kind: 'bpin', id: comp.id, pin: pin.id, field: 'label', isNew: true }, snap);
}

// ---------- inline label editor ----------
let ed = null;
export const editorOpen = () => !!ed;

function targetText(t) {
  if (t.kind === 'wire') return getWire(t.id)?.label || '';
  const c = getComp(t.id);
  if (!c) return '';
  if (t.kind === 'comp') return c.label || '';
  if (t.kind === 'pin') return c.pinLabels?.[t.pin] ?? symbolFor(c).pinMap.get(t.pin)?.label ?? '';
  const p = c.pins.find((p) => p.id === t.pin);
  return (t.field === 'label' ? p?.label : p?.func) || '';
}
function setTargetText(t, v) {
  if (t.kind === 'wire') { const w = getWire(t.id); if (w) w.label = v; return; }
  const c = getComp(t.id);
  if (!c) return;
  if (t.kind === 'comp') c.label = v;
  else if (t.kind === 'pin') c.pinLabels = { ...c.pinLabels, [t.pin]: v };
  else { const p = c.pins.find((p) => p.id === t.pin); if (p) p[t.field === 'label' ? 'label' : 'func'] = v; }
}

export function openEditor(target, snap) {
  closeEditor();
  if (target.kind === 'wire') {
    const w = getWire(target.id);
    if (!w) return;
    if (!w.label && target.seg != null) { w.labelSeg = target.seg; w.labelT = 0.5; }
  }
  ed = { target, snap: snap ?? JSON.stringify(state.doc), created: new Set(target.isNew ? [target.pin] : []), prefill: new Map() };
  const input = state.editorEl;
  input.value = targetText(target);
  if (target.isNew) ed.prefill.set(target.pin, input.value);
  input.style.display = 'block';
  positionEditor();
  input.focus();
  input.select();
  invalidate(); emit();
}

export function closeEditor(revert = false) {
  if (!ed) return;
  const e = ed;
  ed = null;
  state.editorEl.style.display = 'none';
  if (revert) {
    state.doc = JSON.parse(e.snap);
    reindex(); touch();
    return;
  }
  // a freshly added box pin left untouched (blank, or only its auto-filled name) is discarded
  if (e.target.kind === 'bpin' && e.created.has(e.target.pin)) {
    const c = getComp(e.target.id);
    const p = c?.pins.find((p) => p.id === e.target.pin);
    if (p && !p.func && (!p.label || p.label === e.prefill.get(p.id))) c.pins = c.pins.filter((q) => q !== p);
  }
  if (JSON.stringify(state.doc) !== e.snap) pushUndo(e.snap);
  touch();
  state.canvas.focus();
}

function switchField(field) {
  ed.target = { ...ed.target, field };
  state.editorEl.value = targetText(ed.target);
  positionEditor();
  state.editorEl.select();
}
function nextBoxPin() {
  const t = ed.target;
  const c = getComp(t.id);
  const p = c.pins.find((p) => p.id === t.pin);
  let row = p.row + 1;
  while (c.pins.some((q) => q.side === p.side && q.row === row)) row++;
  const np = { id: `p${uid()}`, side: p.side, row, label: incLabel(p.label), func: '' };
  c.pins.push(np);
  ed.created.add(np.id);
  ed.prefill.set(np.id, np.label);
  ed.target = { kind: 'bpin', id: c.id, pin: np.id, field: 'label' };
  touch();
  state.editorEl.value = np.label;
  positionEditor();
  state.editorEl.select();
}

export function positionEditor() {
  if (!ed) return;
  const input = state.editorEl, t = ed.target, v = state.view;
  let L = null, font = FONTS.comp, align = 'center', angle = 0;
  if (t.kind === 'wire') {
    const w = getWire(t.id);
    const wl = w && wireLabelLayout(w);
    if (wl) { L = { x: wl.x, y: wl.y }; angle = wl.angle; font = FONTS.wire; }
  } else {
    const c = getComp(t.id);
    if (c) {
      const items = compLabels(c);
      const want = t.kind === 'comp' ? 'comp' : t.kind === 'pin' || t.field === 'label' ? 'pin' : 'func';
      const it = items.find((i) => i.type === want && (want === 'comp' || i.pin === t.pin));
      if (it) { L = it; font = it.font; align = it.align; }
    }
  }
  if (!L) return;
  const sx = L.x * v.zoom + v.px, sy = L.y * v.zoom + v.py;
  const z = Math.max(v.zoom, 0.8);
  input.style.font = fontCss(font, z);
  input.style.width = `${Math.max(48, measure(input.value || 'M', font) * z + 18)}px`;
  input.style.left = `${sx}px`;
  input.style.top = `${sy}px`;
  input.style.textAlign = align;
  const tx = align === 'left' ? '-6px' : align === 'right' ? 'calc(-100% + 6px)' : '-50%';
  input.style.transform = `translate(${tx}, -50%) rotate(${angle}rad)`;
  input.style.transformOrigin = align === 'left' ? '6px 50%' : align === 'right' ? 'calc(100% - 6px) 50%' : '50% 50%';
  input.placeholder = t.kind === 'bpin' ? (t.field === 'label' ? 'pin' : 'function') : 'label';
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
    if (e.key === 'Escape') { e.preventDefault(); closeEditor(t.kind !== 'bpin'); return; }
    if (t.kind === 'bpin') {
      if (e.key === 'Tab') { e.preventDefault(); switchField(t.field === 'label' ? 'func' : 'label'); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (t.field === 'label') switchField('func');
        else if (ed.created.has(t.pin)) nextBoxPin();
        else closeEditor();
      }
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); closeEditor(); }
  });
  input.addEventListener('blur', () => { if (ed) closeEditor(); });
}

// ---------- cursor ----------
export function updateCursor() {
  const cv = state.canvas;
  const h = state.hover;
  let cur = 'default';
  if (state.drag?.kind === 'pan') cur = 'grabbing';
  else if (state.spaceDown) cur = 'grab';
  else if (state.tool === 'place') cur = 'copy';
  else if (state.tool === 'wire') cur = 'crosshair';
  else if (h) {
    if (h.t === 'pin') cur = 'crosshair';
    else if (h.t === 'boxadd') cur = 'cell';
    else if (h.t === 'cp') cur = 'move';
    else if (h.t === 'wire') cur = 'pointer';
    else if (h.t === 'wlabel') cur = 'ew-resize';
    else cur = 'move';
  }
  cv.style.cursor = cur;
}

// ---------- pointer events ----------
let down = null;
function eventPos(e) {
  const r = state.canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  return { sx, sy, w: toWorld(sx, sy) };
}

function onPointerDown(e) {
  const { sx, sy, w } = eventPos(e);
  // Suppress the browser's own focus change so an inline editor opened by this click keeps focus.
  e.preventDefault();
  if (!ed) state.canvas.focus();
  else closeEditor();
  state.canvas.setPointerCapture(e.pointerId);
  if (e.button === 1 || (e.button === 0 && state.spaceDown)) {
    e.preventDefault();
    state.drag = { kind: 'pan', sx, sy, px: state.view.px, py: state.view.py };
    updateCursor();
    return;
  }
  if (e.button === 2) { cancelAction(); return; }
  if (e.button !== 0) return;
  if (state.tool === 'place') { placeAt(w); return; }
  if (state.tool === 'wire') { wireClick(w); return; }

  const h = hitTest(w);
  down = { sx, sy, w, hit: h, shift: e.shiftKey };
  if (!h) {
    if (!e.shiftKey) selectOnly(null);
    state.drag = { kind: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y, base: new Map(state.sel) };
    emit(); invalidate();
    return;
  }
  if (h.t === 'boxadd') { addBoxPin(h.comp, h.side, h.row); return; }
  if (h.t === 'pin') { state.drag = { kind: 'pendingPin', hit: h }; return; }
  const it = itemFromHit(h);
  if (e.shiftKey) toggleSel(it); else if (!isSel(it)) selectOnly(it);
  emit(); invalidate();
  if (h.t === 'wlabel') state.drag = { kind: 'pendingLabel', wire: h.wire };
  else if (h.t === 'wire') state.drag = { kind: 'pendingBend', wire: h.wire, seg: h.seg };
  else state.drag = { kind: 'pendingMove' };
}

function onPointerMove(e) {
  const { sx, sy, w } = eventPos(e);
  state.mouse = { sx, sy, x: w.x, y: w.y, inside: true };
  const d = state.drag;
  if (!d) {
    state.hover = state.tool === 'wire' ? hitTest(w, 'wire') : state.tool === 'select' ? hitTest(w) : null;
    updateCursor(); invalidate();
    return;
  }
  if (d.kind === 'pan') {
    state.view.px = d.px + (sx - d.sx);
    state.view.py = d.py + (sy - d.sy);
    clampView(); invalidate(); emit();
    return;
  }
  if (d.kind.startsWith('pending')) {
    if (!down || Math.hypot(sx - down.sx, sy - down.sy) < 4) return;
    if (d.kind === 'pendingMove') {
      state.drag = { kind: 'move', start: snapP(down.w), m: collectMovable(), moved: false };
    } else if (d.kind === 'pendingPin') {
      state.wire = { start: { ref: { c: d.hit.comp.id, p: d.hit.pin } }, pts: [] };
      state.drag = { kind: 'pinwire' };
    } else if (d.kind === 'pendingBend') {
      checkpoint();
      const P = snapP(down.w);
      d.wire.pts.splice(d.seg, 0, P);
      if (d.wire.labelSeg > d.seg) d.wire.labelSeg++;
      selectOnly({ t: 'cp', id: d.wire.id, i: d.seg });
      state.drag = { kind: 'move', start: P, m: { comps: [], pts: [{ wire: d.wire, i: d.seg, x: P.x, y: P.y }] }, moved: true };
      touch();
    } else if (d.kind === 'pendingLabel') {
      checkpoint();
      state.drag = { kind: 'label', wire: d.wire };
    }
  }
  const dd = state.drag;
  if (dd.kind === 'move') {
    const P = snapP(w), dx = P.x - dd.start.x, dy = P.y - dd.start.y;
    if (!dd.moved) { if (!dx && !dy) return; checkpoint(); dd.moved = true; }
    applyMove(dd.m, dx, dy);
    touch();
  } else if (dd.kind === 'label') {
    const path = wirePath(dd.wire);
    let best = null;
    for (let i = 0; i < path.length - 1; i++) {
      const r = distSeg(w, path[i], path[i + 1]);
      if (!best || r.d < best.d) best = { d: r.d, i, t: r.t };
    }
    if (best) { dd.wire.labelSeg = best.i; dd.wire.labelT = clamp(best.t, 0.08, 0.92); touch(); }
  } else if (dd.kind === 'marquee') {
    dd.x1 = w.x; dd.y1 = w.y;
    invalidate();
  } else if (dd.kind === 'pinwire') {
    state.hover = hitTest(w, 'wire');
    invalidate();
  }
}

function onPointerUp(e) {
  const d = state.drag;
  state.drag = null;
  const { w } = eventPos(e);
  if (d) {
    if (d.kind === 'pinwire') finishWire(w);
    else if (d.kind === 'pendingPin') {
      const it = itemFromHit(d.hit);
      if (down?.shift) toggleSel(it); else selectOnly(it);
    } else if (d.kind === 'pendingMove' && !down?.shift && state.sel.size > 1) {
      selectOnly(itemFromHit(down.hit));
    } else if (d.kind === 'marquee') {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if (x1 - x0 > 0.2 || y1 - y0 > 0.2) {
        state.sel = new Map(d.base);
        const inside = (p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
        for (const c of state.doc.comps) {
          const b = worldBounds(c);
          if (inside({ x: b.x0, y: b.y0 }) && inside({ x: b.x1, y: b.y1 })) state.sel.set(`c${c.id}`, { t: 'comp', id: c.id });
        }
        for (const wire of state.doc.wires) {
          const path = wirePath(wire);
          if (path.length && path.every(inside)) state.sel.set(`w${wire.id}`, { t: 'wire', id: wire.id });
        }
      }
    }
  }
  down = null;
  state.hover = state.tool === 'wire' ? hitTest(w, 'wire') : state.tool === 'select' ? hitTest(w) : null;
  emit(); invalidate(); updateCursor();
}

function onDblClick(e) {
  const { w } = eventPos(e);
  if (state.tool === 'wire') { if (state.wire) finishWire(w); return; }
  if (state.tool !== 'select') return;
  const h = hitTest(w);
  if (!h) return;
  const isBox = h.comp && kindOf(h.comp) === 'box';
  switch (h.t) {
    case 'cp': checkpoint(); removeCp(h.wire, h.i); state.sel.clear(); touch(); break;
    case 'pin': case 'plabel':
      openEditor(isBox ? { kind: 'bpin', id: h.comp.id, pin: h.pin, field: 'label' } : { kind: 'pin', id: h.comp.id, pin: h.pin });
      break;
    case 'flabel': openEditor({ kind: 'bpin', id: h.comp.id, pin: h.pin, field: 'func' }); break;
    case 'wire': openEditor({ kind: 'wire', id: h.wire.id, seg: h.seg }); break;
    case 'wlabel': openEditor({ kind: 'wire', id: h.wire.id }); break;
    case 'comp': case 'clabel': {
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
function onKeyDown(e) {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
  const k = e.key;
  if (e.ctrlKey || e.metaKey) {
    const kl = k.toLowerCase();
    if (kl === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (kl === 'y' || (kl === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    else if (kl === 's') { e.preventDefault(); state.actions.save?.(); }
    else if (kl === 'o') { e.preventDefault(); state.actions.open?.(); }
    else if (kl === 'a') { e.preventDefault(); selectAll(); }
    return;
  }
  if (e.altKey) return;
  if (k === ' ') { e.preventDefault(); if (!state.spaceDown) { state.spaceDown = true; updateCursor(); } return; }
  if (k === 'Escape') { cancelAction(); return; }
  if (k === 'Tab') { e.preventDefault(); if (e.shiftKey) mirrorSel(); else rotateSel(1); return; }
  if (k === 'Backspace' && state.tool === 'place' && !state.place.committed) {
    e.preventDefault();
    if (state.place.seq.length > 1) { state.place.seq = state.place.seq.slice(0, -1); emit(); invalidate(); }
    else setTool('select');
    return;
  }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSelection(); return; }
  if (k === 'Home') { e.preventDefault(); fitView(); return; }
  if (k === 'Enter') { e.preventDefault(); editSelected(); return; }
  if (k === '?' || (k === '/' && e.shiftKey)) { state.actions.help?.(); return; }
  if (k.startsWith('Arrow')) {
    e.preventDefault();
    const dx = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, dy = k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0;
    nudge(dx, dy);
    return;
  }
  if (k.length === 1 && /[a-z0-9]/i.test(k)) {
    e.preventDefault();
    if (k.toLowerCase() === 'w') { setTool('wire'); return; }
    pressSeqKey(k);
  }
}
function onKeyUp(e) {
  if (e.key === ' ') { state.spaceDown = false; updateCursor(); }
}

export function initInteraction(canvas, editorEl) {
  state.canvas = canvas;
  state.editorEl = editorEl;
  canvas.tabIndex = 0;
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', () => { state.drag = null; down = null; });
  canvas.addEventListener('pointerleave', () => { state.mouse.inside = false; if (!state.drag) { state.hover = null; invalidate(); } });
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const { sx, sy } = eventPos(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(sx, sy, Math.exp(-dy * 0.0015));
  }, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => { state.spaceDown = false; });
  bindEditor(editorEl);
  state.afterRender = positionEditor;
}
