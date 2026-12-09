// Notes and flags (plans/design/lru.md part 17, REV-148).
//
// A notes block (seq AN, kind 'notes') lists numbered notes, as an LRU lists its pins:
//   { notes: [{ id, text }], w (width, grid units), title, shape: 'tri' | 'circle' | 'square', size }
// A flag (seq A~, kind 'flag') is its own part, put near what a note is about:
//   { note: the note's id, text: extra label text after the number }
// Numbers are never stored: they run through every block's notes, the blocks in the order they were
// made (their ids), so moving a block never renumbers. A note with flags shows its number in its
// block's flag shape; one with none shows a plain "1.".
//
// The notes block is the first part that resizes. Any part can: its symbol declares
// `resize: { x: true, y: false, minW, minH }` and keeps its size in the part (comp.w, comp.h, grid
// units). Selected alone, it shows a blue ring handle on each edge that resizes; dragging one sets
// the size on the grid, as one undo step (resizeHit, resizeHandles, the 'resize' drag below).
//
// Hooks elsewhere (each a line or two): model.js symbolFor (notesSymKey, buildNotes, buildFlag),
// isAnnot; render.js drawScene (drawNotesUnder, compColor) and drawOverlays (drawNotesOverlays);
// interact.js hitTest, pressDown, onPointerMove, onPointerUp, onDblClick, onKeyDown, cancelAction,
// deleteSelection, duplicateSel, placeAt, updateCursor; ui.js hudSpec, refreshInspector, bound,
// selectionSig; checks.js computeWarnings (noteWarnings).

const NOTES_W = 24, NOTES_MIN_W = 8, NOTES_SIZE = 12;
const NOTE_SHAPES = [['tri', 'Triangle', '△'], ['circle', 'Circle', '○'], ['square', 'Square', '□']];
const FLAG_PX = 20; // a flag's shape, px across
const noteShapeGlyph = (s) => (NOTE_SHAPES.find((x) => x[0] === s) || NOTE_SHAPES[0])[2];

const isNotes = (c) => !!c && kindOf(c) === 'notes';
const isFlag = (c) => !!c && kindOf(c) === 'flag';

// ---------- numbering ----------
const noteBlocks = (doc = state.doc) => doc.comps.filter(isNotes).sort((a, b) => a.id - b.id);
// note id -> { n, block, note }
function noteNumbers(doc = state.doc) {
  const m = new Map();
  let n = 0;
  for (const b of noteBlocks(doc)) for (const note of b.notes || []) m.set(note.id, { n: ++n, block: b, note });
  return m;
}
function flagCounts(doc = state.doc) {
  const m = new Map();
  for (const c of doc.comps) if (isFlag(c)) m.set(c.note, (m.get(c.note) || 0) + 1);
  return m;
}
const flagsOf = (noteId, doc = state.doc) => doc.comps.filter((c) => isFlag(c) && c.note === noteId);
const noteText = (note) => textLabelText(note?.text ?? '');

// ---------- symbols ----------
// What changes a notes block's or a flag's drawing, for the symbol cache (model.js symbolFor).
function notesSymKey(c) {
  const k = kindOf(c);
  if (k === 'notes') {
    const nums = noteNumbers(), counts = flagCounts();
    return JSON.stringify([c.w, c.title, c.shape, c.size, (c.notes || []).map((n) => [nums.get(n.id)?.n, noteText(n), !!counts.get(n.id)])]);
  }
  if (k === 'flag') {
    const info = noteNumbers().get(c.note);
    return JSON.stringify([info?.n, info?.block.shape, c.text]);
  }
  return '';
}
// Lines of text no wider than maxW (px); a word longer than that stands alone on its line.
function wrapText(text, font, maxW) {
  mctx.font = font;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (!line || mctx.measureText(t).width <= maxW) line = t;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}
// A flag's shape, centred on (cx, cy), `s` px across, its number inside (px units).
function drawFlagShape(c, shape, cx, cy, s, num) {
  c.save();
  c.lineWidth = 1.5; c.lineJoin = 'round'; c.lineCap = 'round';
  c.beginPath();
  let ty = cy;
  if (shape === 'circle') c.arc(cx, cy, s / 2, 0, TAU);
  else if (shape === 'square') roundRect(c, cx - s / 2, cy - s / 2, s, s, s * 0.15);
  else {
    // an equilateral triangle, point up; the number sits low, where the triangle is widest
    const h = s * 0.92;
    c.moveTo(cx, cy - h / 2); c.lineTo(cx + s / 2, cy + h / 2); c.lineTo(cx - s / 2, cy + h / 2); c.closePath();
    ty = cy + h * 0.14;
  }
  const ink = c.strokeStyle;
  c.fillStyle = COLORS.paper; c.fill(); c.stroke();
  const fs = Math.round(s * (shape === 'tri' ? 0.46 : 0.55));
  c.fillStyle = ink; c.font = `700 ${fs}px ${FF}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(num, cx, ty + 0.5);
  c.restore();
}
// The notes block: its title, then each note, its mark (number) in a column at the left and its text
// wrapped to the block's width. Its top-left corner is on the part's point. `nl` keeps the layout
// (px, local) for hit testing and the note editor.
function buildNotes(comp) {
  const nums = noteNumbers(), counts = flagCounts();
  const size = comp.size > 0 ? comp.size : NOTES_SIZE;
  const W = Math.max(NOTES_MIN_W, comp.w || NOTES_W);
  const font = `500 ${size}px ${FF}`, bold = `700 ${size}px ${FF}`;
  mctx.font = font;
  const capH = mctx.measureText('H').actualBoundingBoxAscent || size * 0.7;
  const lh = Math.round(size * 1.35), padX = 4, padY = 5, markW = Math.round(size * 2.4), gap = Math.round(size * 0.45);
  const textX = padX + markW, textW = W * G - textX - padX;
  const title = comp.title ?? 'NOTES';
  let y = padY;
  const titleRow = title ? { y0: y, y1: y + lh } : null;
  if (title) y += lh + gap;
  const rows = (comp.notes || []).map((note) => {
    const lines = wrapText(noteText(note), font, textW);
    const r = { id: note.id, n: nums.get(note.id)?.n ?? '?', flagged: !!counts.get(note.id), lines, y0: y, y1: y + lines.length * lh };
    y = r.y1 + gap;
    return r;
  });
  const H = Math.max(1, Math.ceil((y - gap + padY) / G));
  const base = (y0, i = 0) => y0 + i * lh + (lh + capH) / 2;
  const s = sym([], { x0: 0, y0: 0, x1: W, y1: H }, (c) => {
    c.save(); c.scale(1 / G, 1 / G);
    c.textBaseline = 'alphabetic';
    if (titleRow) { c.font = bold; c.textAlign = 'left'; c.fillText(title, padX, base(titleRow.y0)); }
    for (const r of rows) {
      if (r.flagged) {
        c.save(); c.strokeStyle = c.fillStyle;
        drawFlagShape(c, comp.shape || 'tri', padX + markW / 2 - 2, r.y0 + lh / 2, Math.min(FLAG_PX, lh * 1.05), String(r.n));
        c.restore();
      } else { c.font = font; c.textAlign = 'right'; c.fillText(`${r.n}.`, textX - gap, base(r.y0)); }
      c.font = font; c.textAlign = 'left';
      r.lines.forEach((t, i) => c.fillText(t, textX, base(r.y0, i)));
    }
    c.restore();
  }, { center: { x: 0, y: 0 }, rotatable: false });
  s.resize = { x: true, minW: NOTES_MIN_W };
  s.nl = { size, lh, font, padX, textX, textW, rows, titleRow, W };
  return s;
}
// A flag: its shape with the number inside, then any extra text.
function buildFlag(comp) {
  const info = noteNumbers().get(comp.note);
  const num = info ? String(info.n) : '?', shape = info?.block.shape || 'tri';
  const extra = textLabelText(comp.text ?? '');
  const font = `500 ${NOTES_SIZE}px ${FF}`;
  mctx.font = font;
  const tw = extra ? mctx.measureText(extra).width : 0, s = FLAG_PX, r = s / 2 / G;
  return sym([], { x0: -r - 0.1, y0: -r - 0.1, x1: (s / 2 + (extra ? 5 + tw : 0)) / G + 0.1, y1: r + 0.1 }, (c) => {
    c.save(); c.scale(1 / G, 1 / G);
    c.strokeStyle = c.fillStyle;
    drawFlagShape(c, shape, 0, 0, s, num);
    if (extra) { c.font = font; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(extra, s / 2 + 5, 0.5); }
    c.restore();
  }, { center: { x: 0, y: 0 }, rotatable: false });
}

// ---------- the note picked in a block ----------
// state.noteSel = { comp, note }: counts only while that block is the one thing selected.
function selNote() {
  const ns = state.noteSel, it = ns && soleSel();
  if (!it || it.t !== 'comp' || it.id !== ns.comp) return null;
  const c = getComp(ns.comp), note = c?.notes?.find((n) => n.id === ns.note);
  return note ? { comp: c, note } : null;
}
function pickNote(c, noteId) {
  selectOnly({ t: 'comp', id: c.id });
  state.noteSel = { comp: c.id, note: noteId };
  emit(); invalidate();
}
// The notes shown highlighted: the picked one (or the one being typed), and those of selected flags.
function hotNotes() {
  const s = new Set(), p = selNote();
  if (p) s.add(p.note.id);
  if (noteEd) s.add(noteEd.note);
  for (const c of selectedComps()) if (isFlag(c)) s.add(c.note);
  return s;
}
// A flag shown in the accent: its note is picked or being typed (not merely another flag selected).
function flagHot(c) {
  if (!isFlag(c)) return false;
  const p = selNote();
  return (p && p.note.id === c.note) || (noteEd && noteEd.note === c.note) || !!state.flagPlace && state.flagPlace.note === c.note;
}
// The note row under a world point, in a block: its id, or null (the title, the margins).
function noteAt(c, w) {
  const sym = symbolFor(c), l = invXf(c, sym, w.x, w.y), y = l.y * G;
  return sym.nl?.rows.find((r) => y >= r.y0 - 3 && y < r.y1 + 3)?.id ?? null;
}

// ---------- resizing (any part whose symbol says it resizes) ----------
function resizeHandles(c) {
  const sym = symbolFor(c), rz = sym.resize;
  if (!rz) return [];
  const b = sym.bounds, out = [];
  if (rz.x) out.push({ axis: 'x', p: xf(c, sym, b.x1, (b.y0 + b.y1) / 2) });
  if (rz.y) out.push({ axis: 'y', p: xf(c, sym, (b.x0 + b.x1) / 2, b.y1) });
  if (rz.x && rz.y) out.push({ axis: 'xy', p: xf(c, sym, b.x1, b.y1) });
  return out;
}
function resizeHit(w) {
  const it = soleSel();
  const c = it?.t === 'comp' && getComp(it.id);
  if (!c) return null;
  const h = resizeHandles(c).find((q) => dist(q.p, w) < 0.4);
  return h ? { t: 'resize', comp: c, axis: h.axis } : null;
}
function resizeTo(c, axis, w) {
  const sym = symbolFor(c), rz = sym.resize, l = invXf(c, sym, w.x, w.y);
  let changed = false;
  if (axis.includes('x')) { const v = Math.max(rz.minW || 1, Math.round(l.x)); if (v !== c.w) { c.w = v; changed = true; } }
  if (axis.includes('y')) { const v = Math.max(rz.minH || 1, Math.round(l.y)); if (v !== c.h) { c.h = v; changed = true; } }
  if (changed) touch();
}

// A text block's width is optional (REV-170): double-click its resize handle to switch between a
// set width (the text wraps, the block grows downward) and none (the block fits its text, growing
// sideways). Set, it starts at the width the block has now.
function toggleTextWidth(c) {
  const snap = snapshot();
  if (c.w > 0) delete c.w; else c.w = Math.max(2, Math.round(symbolFor(c).bounds.x1));
  pushUndo(snap); touch();
}

// ---------- placing ----------
function placeNotesBlock(w) {
  const c = addComp('AN', Math.round(w.x), Math.round(w.y), { w: NOTES_W, title: 'NOTES', shape: 'tri', notes: [{ id: uid(), text: '' }] });
  setTool('select');
  touch();
  openNoteEditor(c, c.notes[0].id);
  return c;
}

// ---------- flags ----------
// Add flags: one per click until a right-click, Esc or Enter (state.flagPlace).
function startFlags(c, noteId) {
  if (!c?.notes?.some((n) => n.id === noteId)) { flash(); return; }
  closeNoteEditor();
  state.flagPlace = { comp: c.id, note: noteId, ghost: { id: -1, seq: 'A~', x: 0, y: 0, rot: 0, note: noteId } };
  pickNote(c, noteId);
  updateCursor();
}
function stopFlags() {
  if (!state.flagPlace) return false;
  state.flagPlace = null;
  emit(); invalidate(); updateCursor();
  return true;
}
const halfSnap = (w) => ({ x: Math.round(w.x * 2) / 2, y: Math.round(w.y * 2) / 2 });
function placeFlag(w) {
  const fp = state.flagPlace, P = halfSnap(w);
  checkpoint();
  addComp('A~', P.x, P.y, { note: fp.note, text: '' });
  touch();
}
// A flag's extra text, ready to type (Enter or a double-click on a flag).
function focusFlagText() {
  const go = () => { const f = document.querySelector('#inspector input[data-bind="flagtext"]'); if (!f) return false; f.focus(); f.select(); return true; };
  if (typeof refreshInspector === 'function') { inspSig = ''; refreshInspector(); }
  if (!go()) requestAnimationFrame(go);
}
function selectFlagsOf(noteId) {
  const fs = flagsOf(noteId);
  if (!fs.length) { flash(); return; }
  state.sel.clear();
  for (const f of fs) state.sel.set(`c${f.id}`, { t: 'comp', id: f.id });
  emit(); invalidate();
}

// ---------- notes: add, remove, reorder ----------
function addNote(c, after = null) {
  const note = { id: uid(), text: '' };
  c.notes ||= [];
  const i = after ? c.notes.findIndex((n) => n.id === after) : -1;
  c.notes.splice(i >= 0 ? i + 1 : c.notes.length, 0, note);
  return note;
}
function addNoteUndoable(c, after = null) {
  const snap = snapshot();
  const note = addNote(c, after);
  touch();
  openNoteEditor(c, note.id, snap);
}
// Remove a note, and its flags (asking first if it has any).
async function removeNote(c, noteId) {
  const fs = flagsOf(noteId), n = noteNumbers().get(noteId)?.n;
  if (fs.length) {
    const a = await prjAsk(`Note ${n} has ${fs.length} flag${fs.length > 1 ? 's' : ''} on the drawing. Removing the note removes ${fs.length > 1 ? 'them' : 'it'} too.`, [
      { key: 'remove', label: 'Remove note and flags', cls: 'danger' }, { key: 'cancel', label: 'Cancel' }]);
    if (a !== 'remove') return;
  }
  closeNoteEditor();
  change(() => {
    const ids = new Set(fs.map((f) => f.id));
    state.doc.comps = state.doc.comps.filter((x) => !ids.has(x.id));
    c.notes = c.notes.filter((x) => x.id !== noteId);
    state.noteSel = null;
    reindex();
  });
}
// Delete with a note picked removes that note (as picked pins go before their box).
function deleteSelNote() {
  const p = selNote();
  if (!p) return false;
  removeNote(p.comp, p.note.id);
  return true;
}
// Deleting blocks takes their notes' flags with them.
function notesDeleting(compIds) {
  for (const c of state.doc.comps) {
    if (!isNotes(c) || !compIds.has(c.id)) continue;
    for (const n of c.notes || []) for (const f of flagsOf(n.id)) compIds.add(f.id);
  }
}
// Copies of blocks get their own notes; flags copied with their block follow the copies.
function notesDup(made) {
  const ids = new Map();
  for (const c of made) if (isNotes(c)) for (const n of c.notes || []) { const id = uid(); ids.set(n.id, id); n.id = id; }
  for (const c of made) if (isFlag(c) && ids.has(c.note)) c.note = ids.get(c.note);
}
function moveNote(c, noteId, to) {
  const i = c.notes.findIndex((n) => n.id === noteId);
  if (i < 0 || to === i || to < 0 || to >= c.notes.length) return false;
  const [n] = c.notes.splice(i, 1);
  c.notes.splice(to, 0, n);
  return true;
}
// Up and down arrows move the picked note.
function arrowNote(k) {
  const p = selNote();
  if (!p || (k !== 'ArrowUp' && k !== 'ArrowDown')) return false;
  const i = p.comp.notes.indexOf(p.note), to = i + (k === 'ArrowUp' ? -1 : 1);
  if (to < 0 || to >= p.comp.notes.length) { flash(); return true; }
  change(() => moveNote(p.comp, p.note.id, to));
  return true;
}
// A drag on a note row reorders: the note goes where the pointer is.
function dragNote(d, w) {
  const c = d.comp, sym = symbolFor(c), y = invXf(c, sym, w.x, w.y).y * G, rows = sym.nl.rows;
  let to = rows.findIndex((r) => y < (r.y0 + r.y1) / 2);
  if (to < 0) to = rows.length - 1;
  const from = rows.findIndex((r) => r.id === d.note);
  if (to > from) to = Math.max(from, to - 1 + (y > (rows[to].y0 + rows[to].y1) / 2 ? 1 : 0));
  if (moveNote(c, d.note, clamp(to, 0, rows.length - 1))) touch();
}

// ---------- pointer hooks (interact.js) ----------
// A press on a note row: with the block the one thing selected, it picks the note and a drag
// reorders; otherwise it selects the block with the note picked, and a drag moves the block.
function notesPress(h, mode) {
  if (mode || h.t !== 'comp' || !isNotes(h.comp) || h.note == null) return false;
  const it = soleSel();
  const sole = it?.t === 'comp' && it.id === h.comp.id;
  pickNote(h.comp, h.note);
  state.drag = sole ? { kind: 'pendingNote', comp: h.comp, note: h.note } : { kind: 'pendingMove' };
  return true;
}
// A pending drag becoming a real one.
function notesDragStart(d) {
  if (d.kind === 'pendingNote') return { kind: 'noteDrag', comp: d.comp, note: d.note, snap: snapshot() };
  if (d.kind === 'pendingResize') return { kind: 'resize', comp: d.comp, axis: d.axis, snap: snapshot() };
  return null;
}
function notesDragMove(dd, w) {
  if (dd.kind === 'noteDrag') { dragNote(dd, w); return true; }
  if (dd.kind === 'resize') { resizeTo(dd.comp, dd.axis, w); return true; }
  return false;
}
function notesUp(d) {
  if (d.kind === 'noteDrag' || d.kind === 'resize') { pushUndoIfChanged(d.snap); return true; }
  return d.kind === 'pendingNote' || d.kind === 'pendingResize';
}

// ---------- the note editor ----------
// Notes are typed on the canvas, in a box over the note's text. Enter starts a new line; Esc, a
// right-click or a click anywhere else leaves it; Tab goes on to the next note (Shift+Tab back);
// Ctrl+Enter adds a new note after this one.
let noteEd = null;
let noteTa = null;
function noteEditorEl() {
  if (noteTa) return noteTa;
  noteTa = document.createElement('textarea');
  noteTa.id = 'note-editor';
  noteTa.spellcheck = true;
  noteTa.setAttribute('aria-label', 'Note text');
  state.editorEl.parentElement.appendChild(noteTa);
  noteTa.addEventListener('input', () => {
    const c = noteEd && getComp(noteEd.comp), n = c?.notes?.find((x) => x.id === noteEd.note);
    if (!n) return;
    n.text = noteTa.value;
    touch();
  });
  noteTa.addEventListener('keydown', (e) => {
    if (!noteEd) return;
    if (e.key === 'Escape') { e.preventDefault(); closeNoteEditor(true); }
    else if (e.key === 'Tab') { e.preventDefault(); nextNote(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const c = getComp(noteEd.comp), after = noteEd.note;
      closeNoteEditor();
      if (c) addNoteUndoable(c, after);
    }
  });
  noteTa.addEventListener('blur', () => { if (noteEd) closeNoteEditor(); });
  return noteTa;
}
function openNoteEditor(c, noteId, snap = null) {
  if (typeof closeEditor === 'function') closeEditor();
  closeNoteEditor();
  const note = c?.notes?.find((n) => n.id === noteId);
  if (!note) return;
  selectOnly({ t: 'comp', id: c.id });
  state.noteSel = { comp: c.id, note: noteId };
  noteEd = { comp: c.id, note: noteId, snap: snap ?? snapshot() };
  const ta = noteEditorEl();
  ta.value = note.text || '';
  ta.style.display = 'block';
  positionNoteEditor();
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(ta.value.length, ta.value.length);
  emit(); invalidate();
}
function closeNoteEditor(focusCanvas = false) {
  if (!noteEd) return;
  const e = noteEd;
  noteEd = null;
  noteTa.style.display = 'none';
  pushUndoIfChanged(e.snap);
  touch();
  if (focusCanvas) state.canvas.focus();
}
function nextNote(dir) {
  const c = getComp(noteEd.comp);
  const order = [...noteNumbers().values()];
  const i = order.findIndex((x) => x.note.id === noteEd.note), nx = order[i + dir];
  closeNoteEditor(!nx);
  if (nx) openNoteEditor(nx.block, nx.note.id);
  else if (c) pickNote(c, order[i]?.note.id);
}
function positionNoteEditor() {
  if (!noteEd) return;
  const c = getComp(noteEd.comp);
  if (!c) { closeNoteEditor(); return; }
  const sym = symbolFor(c), nl = sym.nl, r = nl?.rows.find((x) => x.id === noteEd.note);
  if (!r) { closeNoteEditor(); return; }
  const v = state.view, cv = state.canvas, z = v.zoom, ta = noteTa;
  const o = xf(c, sym, 0, 0);
  const sx = (o.x * G + nl.textX) * z + v.px + cv.offsetLeft, sy = (o.y * G + r.y0) * z + v.py + cv.offsetTop;
  Object.assign(ta.style, {
    left: `${Math.round(sx) - 3}px`, top: `${Math.round(sy) - 2}px`, width: `${Math.round(nl.textW * z) + 8}px`,
    font: `500 ${nl.size * z}px ${FF}`, lineHeight: `${nl.lh * z}px`,
  });
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(nl.lh * z, ta.scrollHeight) + 2}px`;
}

// ---------- drawing (render.js) ----------
// Under a block's text: the highlighted notes' rows.
function drawNotesUnder(ctx, c) {
  const hot = hotNotes(), sym = symbolFor(c), nl = sym.nl;
  if (!hot.size || !nl) return;
  const picked = selNote()?.note.id;
  for (const r of nl.rows) {
    if (!hot.has(r.id)) continue;
    const a = xf(c, sym, 0, 0);
    ctx.fillStyle = r.id === picked || r.id === noteEd?.note ? COLORS.accentSoft : COLORS.accentFaint;
    roundRect(ctx, a.x * G + 1, a.y * G + r.y0 - 2, nl.W * G - 2, r.y1 - r.y0 + 4, 4);
    ctx.fill();
  }
}
function drawNotesOverlays(ctx) {
  // the handles of the one part selected that resizes: blue rings
  const it = soleSel(), c = it?.t === 'comp' && getComp(it.id);
  if (c && !state.dup) {
    for (const h of resizeHandles(c)) {
      const hot = state.hover?.t === 'resize' && state.hover.comp === c && state.hover.axis === h.axis;
      fillCircle(ctx, h.p, hot ? 6 : 5, '#fff');
      strokeCircle(ctx, h.p, hot ? 6 : 5, COLORS.accent, 2);
    }
  }
  // the flag about to be placed, under the pointer
  const fp = state.flagPlace;
  if (fp && state.mouse?.inside) {
    const P = halfSnap(state.mouse);
    fp.ghost.x = P.x; fp.ghost.y = P.y;
    drawComp(ctx, fp.ghost, COLORS.accent, 0.6);
  }
}

// ---------- the inspector (ui.js) ----------
const noteExcerpt = (note) => { const t = noteText(note).replace(/\s+/g, ' ').trim(); return t.length > 60 ? `${t.slice(0, 58)}…` : t; };
function notesInspectorHtml(c) {
  const nums = noteNumbers(), counts = flagCounts(), p = selNote(), picked = p?.note.id;
  const tip = infoTip(`Double-click a note to type it on the canvas: ${kbd('Enter')} starts a new line, ${kbd('Tab')} goes to the next note, ${kbd('Ctrl')}${kbd('Enter')} adds a note after it, ${kbd('Esc')} or a click elsewhere leaves it.<br><br>Click a note to pick it; drag it, or use ${kbd('↑')}${kbd('↓')}, to move it. Drag the blue ring on the right edge to make the block wider or narrower.<br><br><b>Add flags</b> places flags for the picked note, one per click, until a right-click, ${kbd('Esc')} or ${kbd('Enter')}. Numbers run on through every notes block, in the order the blocks were made.`);
  const rows = (c.notes || []).map((n) => {
    const k = counts.get(n.id) || 0, num = nums.get(n.id)?.n ?? '?';
    return `<button class="note-row${n.id === picked ? ' on' : ''}" data-act="note-pick" data-note="${n.id}">
      <span class="note-num">${k ? `${noteShapeGlyph(c.shape)}${num}` : `${num}.`}</span>
      <span class="note-txt">${esc(noteExcerpt(n)) || '<i>empty</i>'}</span>
      <span class="note-k">${k ? `${k} flag${k > 1 ? 's' : ''}` : ''}</span></button>`;
  }).join('');
  const k = picked != null ? counts.get(picked) || 0 : 0, dis = picked == null ? ' disabled' : '';
  const shapes = NOTE_SHAPES.map(([id, name, g]) => `<button class="seg${(c.shape || 'tri') === id ? ' on' : ''}" data-act="note-shape" data-shape="${id}" title="${name}" aria-label="${name}">${g}</button>`).join('');
  return `${titleSec(`Notes${tip}`)}
    ${labelSec(`<div class="field"><span>Title</span><input type="text" data-bind="notestitle" placeholder="NOTES" value="${esc(c.title ?? '')}"></div>`)}
    ${sec(`${secHead('Notes')}<div class="note-list">${rows || '<p class="insp-note">No notes yet.</p>'}</div>
      ${actRow(`<button data-act="note-add">Add note</button><button data-act="note-flags"${dis}>Add flags</button>`)}
      ${actRow(`<button data-act="note-selflags"${picked == null || !k ? ' disabled' : ''}>Select flags${k ? ` (${k})` : ''}</button><button data-act="note-remove" class="danger"${dis}>Remove note</button>`)}`)}
    ${sec(`<div class="field"><span>Flag shape</span><div class="seg-row">${shapes}</div></div>`)}
    ${orderRow()}
    ${actsSec(actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
}
function flagInspectorHtml(c) {
  const info = noteNumbers().get(c.note);
  const chip = info ? `${noteShapeGlyph(info.block.shape)}${info.n}` : '?';
  const tip = infoTip('A flag points at what a note is about. Its number follows the note: it changes when notes are moved or removed. Type any extra text after the number.');
  return `${titleSec(`Note flag${tip}`)}
    ${labelSec(`<div class="field"><span>Label</span><div class="flag-field"><span class="flag-chip" title="Note ${info ? info.n : '(gone)'}">${esc(chip)}</span><input type="text" data-bind="flagtext" placeholder="more text" value="${esc(c.text ?? '')}"></div></div>`)}
    ${sec(info ? `<p class="insp-note">${esc(noteExcerpt(info.note)) || '<i>The note is empty.</i>'}</p>${actRow('<button data-act="flag-note">Select note</button>')}` : '<p class="insp-note">Its note is gone: this flag points at nothing.</p>')}
    ${orderRow()}
    ${actsSec(actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
}
// The panel is rebuilt when any of this changes.
function notesSig() {
  const out = [];
  for (const c of selectedComps()) {
    if (isNotes(c)) { const k = flagCounts(); out.push(notesSymKey(c), c.shape, c.notes?.map((n) => `${n.id}:${k.get(n.id) || 0}`).join('.'), selNote()?.note.id, c.title ?? ''); }
    else if (isFlag(c)) { const info = noteNumbers().get(c.note); out.push(c.note, info?.n, info?.block.shape, info && noteExcerpt(info.note)); }
  }
  return out.length ? JSON.stringify(out) : '';
}
function notesBound(b, it) {
  const c = it?.t === 'comp' ? getComp(it.id) : null;
  if (b === 'notestitle') return isNotes(c) ? { get: () => c.title ?? '', set: (v) => { c.title = v; } } : null;
  if (b === 'flagtext') return isFlag(c) ? { get: () => c.text ?? '', set: (v) => { c.text = v; } } : null;
  return undefined;
}
const notesComp = ({ it }) => (it?.t === 'comp' ? getComp(it.id) : null);
Object.assign(INSPECTOR_ACTIONS, {
  'note-pick'(sel, b) { const c = notesComp(sel); if (isNotes(c)) pickNote(c, Number(b.dataset.note)); },
  'note-add'(sel) { const c = notesComp(sel); if (isNotes(c)) addNoteUndoable(c, selNote()?.note.id ?? c.notes?.at(-1)?.id); },
  'note-remove'(sel) { const p = selNote(); if (p) removeNote(p.comp, p.note.id); },
  'note-flags'(sel) { const p = selNote(); if (p) startFlags(p.comp, p.note.id); },
  'note-selflags'(sel) { const p = selNote(); if (p) selectFlagsOf(p.note.id); },
  'note-shape'(sel, b) { const c = notesComp(sel); if (isNotes(c) && c.shape !== b.dataset.shape) change(() => { c.shape = b.dataset.shape; }); },
  'flag-note'(sel) { const c = notesComp(sel), info = isFlag(c) && noteNumbers().get(c.note); if (info) pickNote(info.block, info.note.id); },
});

// ---------- checks (checks.js: the kinds are in CHECK_KINDS) ----------
function noteWarnings(doc) {
  const out = [], nums = noteNumbers(doc);
  for (const c of doc.comps) {
    if (isFlag(c) && !nums.has(c.note)) out.push({ id: `flag-orphan:${c.id}`, kind: 'flag-orphan', message: 'A note flag points at a note that is gone.', where: { comp: c.id } });
  }
  for (const [id, x] of nums) {
    if (!String(x.note.text ?? '').trim()) out.push({ id: `note-empty:${id}`, kind: 'note-empty', message: `Note ${x.n} has no text.`, where: { comp: x.block.id } });
  }
  return out;
}

// ---------- start ----------
// Loads before main.js (a saved drawing with notes is drawn as it loads); main.js calls this once the
// canvas is set up.
function initNotes() {
  const prev = state.afterRender;
  state.afterRender = () => { prev && prev(); positionNoteEditor(); };
}
