// DOM chrome: top bar, left toolbar, hotkey HUD, inspector, help overlay.
import { COLORS, WIRE_COLORS, buildSymbol, buildBox } from './symbols.js';
import { resolveSeq, nextOptions, FAMILY_LIST, helpEntries } from './catalog.js';
import {
  state, subscribe, emit, invalidate, getComp, getWire, symbolFor, checkpoint, pushUndo, touch,
  serialize, loadDoc, newDoc, resetHistory, undo, redo, canUndo, canRedo,
} from './model.js';
import {
  setTool, pressSeqKey, rotateSel, mirrorSel, deleteSelection, fitView, zoomCenter, closeEditor,
} from './interact.js';
import { exportPNG } from './render.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- icons ----------
function symbolIcon(seq, size = 34) {
  const cv = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  cv.width = size * dpr; cv.height = size * dpr;
  cv.style.width = cv.style.height = `${size}px`;
  const ctx = cv.getContext('2d');
  const r = resolveSeq(seq);
  const sym = r.kind === 'box'
    ? buildBox({ pins: [{ id: 'a', side: 'L', row: 0 }, { id: 'b', side: 'R', row: 1 }] })
    : buildSymbol(r.kind, r.params);
  const b = sym.bounds, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const sc = Math.min((size - 8) / bw, (size - 8) / bh, 10);
  ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (size / 2 - (b.x0 + bw / 2) * sc), dpr * (size / 2 - (b.y0 + bh / 2) * sc));
  ctx.lineWidth = 1.5 / sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = COLORS.ink;
  sym.draw(ctx);
  return cv;
}
const SVG = {
  select: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M5 3l13 8.5-6 1.2 3.4 6.6-2.6 1.3-3.4-6.6L5 18z" fill="#1d2125"/></svg>',
  wire: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#1d2125" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="4.5" cy="18.5" r="2"/><circle cx="19.5" cy="5.5" r="2"/><path d="M6.5 18.5H12V5.5h5.5"/></svg>',
};

// ---------- toolbar ----------
function toolButton({ id, title, key, icon, onClick }) {
  const b = document.createElement('button');
  b.className = 'tool';
  b.dataset.id = id;
  b.title = key ? `${title}  (${key})` : title;
  if (typeof icon === 'string') b.innerHTML = icon; else b.appendChild(icon);
  if (key) { const k = document.createElement('span'); k.className = 'k'; k.textContent = key; b.appendChild(k); }
  b.addEventListener('click', () => { onClick(); state.canvas.focus(); });
  return b;
}
function buildToolbar() {
  const tb = $('#toolbar');
  tb.innerHTML = '';
  const group = (items) => {
    const g = document.createElement('div');
    g.className = 'tool-group';
    items.forEach((it) => g.appendChild(toolButton(it)));
    tb.appendChild(g);
  };
  group([
    { id: 'select', title: 'Select / move', key: 'Esc', icon: SVG.select, onClick: () => setTool('select') },
    { id: 'wire', title: 'Wire', key: 'W', icon: SVG.wire, onClick: () => setTool('wire') },
    { id: 'fam-N', title: 'Junction point', key: 'N', icon: symbolIcon('N'), onClick: () => pressSeqKey('N') },
    { id: 'fam-T', title: 'Terminal', key: 'T', icon: symbolIcon('T'), onClick: () => pressSeqKey('T') },
  ]);
  group(FAMILY_LIST.map((f) => ({ id: `fam-${f.key}`, title: f.title, key: f.key, icon: symbolIcon(f.key), onClick: () => pressSeqKey(f.key) })));
  group([{ id: 'fam-B', title: 'Black box (LRU)', key: 'B', icon: symbolIcon('B'), onClick: () => pressSeqKey('B') }]);
}
function refreshToolbar() {
  const fam = state.tool === 'place' ? state.place.seq[0] : null;
  document.querySelectorAll('#toolbar .tool').forEach((b) => {
    const id = b.dataset.id;
    const on = id === state.tool || (fam && id === `fam-${fam}`);
    b.classList.toggle('active', !!on);
  });
}

// ---------- HUD ----------
const kbd = (s) => `<kbd>${esc(s)}</kbd>`;
function swatches(current, attr, allowNone = true) {
  const items = (allowNone ? [[null, 'None', null]] : []).concat(WIRE_COLORS);
  return items.map(([code, name, hex]) =>
    `<button class="sw${current === code ? ' on' : ''}" data-${attr}="${code ?? ''}" title="${esc(code ? `${code} · ${name}` : 'Plain (no color)')}"${hex ? ` style="--c:${hex}"` : ''}>${code ? '' : '<span class="none"></span>'}</button>`).join('');
}
let lastFlash = 0;
function refreshHUD() {
  const hud = $('#hud');
  let html = '';
  if (state.tool === 'place') {
    const seq = state.place.seq;
    const r = resolveSeq(seq);
    const next = state.place.committed ? [] : nextOptions(seq);
    html += `<div class="hud-row"><span class="keys">${[...seq].map(kbd).join('')}</span><span class="name">${esc(r?.name)}</span>`;
    if (state.place.committed) html += '<span class="muted">placed · click to place another, or type a new key</span>';
    html += '</div>';
    if (next.length) html += `<div class="hud-next">${next.map((n) => `<button data-key="${esc(n.key)}">${kbd(n.key)}${esc(n.hint)}</button>`).join('')}</div>`;
    html += `<div class="hud-hint">${r?.kind === 'box' ? '' : `${kbd('Tab')} rotate ${kbd('⇧ Tab')} mirror `}${kbd('⌫')} back ${kbd('Esc')} done</div>`;
  } else if (state.tool === 'wire') {
    html += `<div class="hud-row"><span class="keys">${kbd('W')}</span><span class="name">Wire</span><span class="muted">${state.wire ? 'click to bend · click a pin or wire to finish · double-click to end on a point' : 'click a pin, a wire, or the canvas to start'}</span></div>`;
    html += `<div class="hud-colors"><span class="muted">Color</span>${swatches(state.wireColor, 'wcolor')}</div>`;
    html += `<div class="hud-colors"><span class="muted">Tracer</span>${swatches(state.wireTracer, 'wtracer')}</div>`;
    html += `<div class="hud-hint">${kbd('Esc')} ${state.wire ? 'cancel wire' : 'done'}</div>`;
  } else {
    const keys = ['R', 'C', 'L', 'D', 'F', 'S', 'P', 'K', 'H', 'M', 'G', 'B', 'N', 'T'];
    html += `<div class="hud-row idle"><span class="muted">Type to place</span><span class="hud-keys">${keys.map((k) => `<button data-key="${k}">${kbd(k)}</button>`).join('')}</span><span class="sep"></span>${kbd('W')}<span class="muted">wire</span><span class="sep"></span>${kbd('?')}<span class="muted">all keys</span></div>`;
  }
  hud.innerHTML = html;
  hud.classList.toggle('placing', state.tool !== 'select');
  if (state.flash !== lastFlash) {
    lastFlash = state.flash;
    hud.classList.remove('shake'); void hud.offsetWidth; hud.classList.add('shake');
  }
}
function bindHUD() {
  $('#hud').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.key) pressSeqKey(b.dataset.key);
    else if ('wcolor' in b.dataset) { state.wireColor = b.dataset.wcolor || null; emit(); }
    else if ('wtracer' in b.dataset) { state.wireTracer = b.dataset.wtracer || null; emit(); }
    state.canvas.focus();
  });
}

// ---------- inspector ----------
let inspSig = '';
let inspSnap = null;
function selectionSig() { return [...state.sel.keys()].join(',') + '|' + state.tool; }
function refreshInspector() {
  const el = $('#inspector');
  const items = [...state.sel.values()];
  if (!items.length || state.tool !== 'select') { el.hidden = true; inspSig = ''; return; }
  el.hidden = false;
  const sig = selectionSig();
  if (sig === inspSig) { syncInspectorValues(); return; }
  inspSig = sig;
  let html = '';
  if (items.length > 1) {
    html = `<div class="insp-title">${items.length} items selected</div>
      <div class="insp-actions"><button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button><button data-act="delete" class="danger">Delete</button></div>`;
  } else {
    const it = items[0];
    if (it.t === 'comp') {
      const c = getComp(it.id);
      if (!c) { el.hidden = true; return; }
      const r = resolveSeq(c.seq);
      const rot = symbolFor(c).rotatable;
      html = `<div class="insp-title">${esc(r.name)} <span class="seq">${[...c.seq].map(kbd).join('')}</span></div>
        <label class="field"><span>Label</span><input data-bind="label" value="${esc(c.label)}" placeholder="e.g. ${r.kind === 'box' ? 'GTN 750' : 'SW1'}"></label>
        ${r.kind === 'box' ? '<p class="insp-note">Hover either side of the box and click <b>+</b> to add a pin. Type the pin name, <kbd>Enter</kbd> for its function, <kbd>Enter</kbd> again for the next pin. <kbd>Esc</kbd> stops.</p>' : ''}
        <div class="insp-actions">${rot ? '<button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button>' : ''}<button data-act="delete" class="danger">Delete</button></div>`;
    } else if (it.t === 'wire') {
      const w = getWire(it.id);
      if (!w) { el.hidden = true; return; }
      html = `<div class="insp-title">Wire</div>
        <label class="field"><span>Label</span><input data-bind="wlabel" value="${esc(w.label)}" placeholder="e.g. 22 AWG WHT/BLU"></label>
        <div class="field"><span>Color</span><div class="sw-grid">${swatches(w.color, 'icolor')}</div></div>
        <div class="field"><span>Tracer</span><div class="sw-grid">${swatches(w.tracer, 'itracer')}</div></div>
        <p class="insp-note">Drag a segment to bend it. Double-click a bend point to remove it. Drag the label along the wire.</p>
        <div class="insp-actions"><button data-act="delete" class="danger">Delete</button></div>`;
    } else if (it.t === 'cp') {
      html = `<div class="insp-title">Bend point</div><div class="insp-actions"><button data-act="delete" class="danger">Remove</button></div>`;
    } else if (it.t === 'bpin') {
      const c = getComp(it.id);
      const p = c?.pins.find((p) => p.id === it.pin);
      if (!p) { el.hidden = true; return; }
      html = `<div class="insp-title">Connection point</div>
        <label class="field"><span>Pin</span><input data-bind="pinlabel" value="${esc(p.label)}" placeholder="e.g. J1-12"></label>
        <label class="field"><span>Function</span><input data-bind="pinfunc" value="${esc(p.func)}" placeholder="e.g. 28V PWR"></label>
        <div class="insp-actions"><button data-act="delete" class="danger">Delete pin</button></div>`;
    }
  }
  el.innerHTML = html;
}
function bound(input) {
  const it = [...state.sel.values()][0];
  if (!it) return null;
  const b = input.dataset.bind;
  if (b === 'label') { const c = getComp(it.id); return c && { get: () => c.label, set: (v) => { c.label = v; } }; }
  if (b === 'wlabel') { const w = getWire(it.id); return w && { get: () => w.label, set: (v) => { w.label = v; } }; }
  const c = getComp(it.id);
  const p = c?.pins?.find((p) => p.id === it.pin);
  if (!p) return null;
  return b === 'pinlabel' ? { get: () => p.label, set: (v) => { p.label = v; } } : { get: () => p.func, set: (v) => { p.func = v; } };
}
function syncInspectorValues() {
  document.querySelectorAll('#inspector [data-bind]').forEach((inp) => {
    if (inp === document.activeElement) return;
    const b = bound(inp);
    if (b) inp.value = b.get() || '';
  });
  const it = [...state.sel.values()][0];
  if (it?.t === 'wire') {
    const w = getWire(it.id);
    document.querySelectorAll('#inspector [data-icolor]').forEach((s) => s.classList.toggle('on', (s.dataset.icolor || null) === w?.color));
    document.querySelectorAll('#inspector [data-itracer]').forEach((s) => s.classList.toggle('on', (s.dataset.itracer || null) === w?.tracer));
  }
}
function bindInspector() {
  const el = $('#inspector');
  el.addEventListener('focusin', (e) => { if (e.target.dataset.bind) inspSnap = JSON.stringify(state.doc); });
  el.addEventListener('focusout', (e) => {
    if (!e.target.dataset.bind || inspSnap == null) return;
    if (JSON.stringify(state.doc) !== inspSnap) pushUndo(inspSnap);
    inspSnap = null;
  });
  el.addEventListener('input', (e) => {
    const b = e.target.dataset.bind && bound(e.target);
    if (b) { b.set(e.target.value); touch(); }
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') { e.target.blur(); state.canvas.focus(); }
    e.stopPropagation();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const it = [...state.sel.values()][0];
    if (b.dataset.act === 'rotate') rotateSel(1);
    else if (b.dataset.act === 'mirror') mirrorSel();
    else if (b.dataset.act === 'delete') deleteSelection();
    else if ('icolor' in b.dataset || 'itracer' in b.dataset) {
      const w = getWire(it.id);
      if (!w) return;
      checkpoint();
      if ('icolor' in b.dataset) { w.color = b.dataset.icolor || null; state.wireColor = w.color; }
      else { w.tracer = b.dataset.itracer || null; state.wireTracer = w.tracer; }
      touch();
    }
  });
}

// ---------- top bar ----------
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const safeName = () => (state.fileName || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_');
const actions = {
  new() {
    if (state.doc.comps.length && state.dirty && !confirm('Discard the current diagram and start a new one?')) return;
    closeEditor();
    loadDoc(newDoc(), 'Untitled');
    fitView();
  },
  open() { $('#file-input').click(); },
  save() {
    closeEditor();
    download(`${safeName()}.wireable.json`, serialize(), 'application/json');
    state.dirty = false;
    emit();
  },
  exportPng() { closeEditor(); exportPNG(safeName()); },
  help() { const h = $('#help'); h.hidden = !h.hidden; },
};
function bindTopbar() {
  state.actions = actions;
  $('#btn-new').onclick = actions.new;
  $('#btn-open').onclick = actions.open;
  $('#btn-save').onclick = actions.save;
  $('#btn-export').onclick = actions.exportPng;
  $('#btn-undo').onclick = () => { undo(); state.canvas.focus(); };
  $('#btn-redo').onclick = () => { redo(); state.canvas.focus(); };
  $('#btn-zoom-out').onclick = () => zoomCenter(1 / 1.25);
  $('#btn-zoom-in').onclick = () => zoomCenter(1.25);
  $('#btn-fit').onclick = () => { fitView(); state.canvas.focus(); };
  $('#btn-help').onclick = actions.help;
  $('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('.close')) actions.help(); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#help').hidden) { e.stopImmediatePropagation(); actions.help(); }
  }, true);
  const fn = $('#file-name');
  fn.addEventListener('input', () => { state.fileName = fn.value || 'Untitled'; state.dirty = true; emit(); });
  fn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { fn.blur(); state.canvas.focus(); } e.stopPropagation(); });
  $('#file-input').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const doc = JSON.parse(await f.text());
      loadDoc(doc, f.name.replace(/\.wireable\.json$|\.json$/i, ''));
      fitView();
    } catch (err) {
      alert(`Could not open ${f.name}: ${err.message}`);
    }
  });
  window.addEventListener('beforeunload', (e) => { if (state.dirty && state.doc.comps.length) { e.preventDefault(); } });
}
function refreshTopbar() {
  const fn = $('#file-name');
  if (fn !== document.activeElement) fn.value = state.fileName;
  $('#file-status').textContent = state.dirty ? 'Unsaved changes · autosaved locally' : 'Saved';
  $('#file-status').classList.toggle('dirty', state.dirty);
  $('#zoom-label').textContent = `${Math.round(state.view.zoom * 100)}%`;
  $('#btn-undo').disabled = !canUndo();
  $('#btn-redo').disabled = !canRedo();
}

// ---------- help ----------
function buildHelp() {
  const groups = helpEntries();
  const fam = [...groups.entries()].map(([, list]) => `<div class="help-fam">${list.map((v) =>
    `<div class="help-row"><span class="seq">${(v.helpKeys || [...v.seq]).map(kbd).join('')}</span><span>${esc(v.helpName || v.name)}</span></div>`).join('')}</div>`).join('');
  $('#help-body').innerHTML = `
    <section><h3>Insert components</h3><p class="muted">Press a letter to pick up a component, then keep typing to refine it. Click to place. The bar at the bottom shows which keys come next.</p><div class="help-grid">${fam}</div></section>
    <section><h3>Controls</h3><div class="help-grid controls">
      <div class="help-row"><span class="seq">${kbd('W')}</span><span>Wire tool</span></div>
      <div class="help-row"><span class="seq">drag a pin</span><span>Draw a wire from any pin</span></div>
      <div class="help-row"><span class="seq">drag a wire</span><span>Pull out a bend point</span></div>
      <div class="help-row"><span class="seq">double-click</span><span>Edit a label, or remove a bend point</span></div>
      <div class="help-row"><span class="seq">${kbd('Enter')}</span><span>Edit label of selection</span></div>
      <div class="help-row"><span class="seq">${kbd('Tab')} ${kbd('⇧ Tab')}</span><span>Rotate / mirror</span></div>
      <div class="help-row"><span class="seq">${kbd('←')}${kbd('→')}${kbd('↑')}${kbd('↓')}</span><span>Nudge selection</span></div>
      <div class="help-row"><span class="seq">${kbd('Del')}</span><span>Delete selection</span></div>
      <div class="help-row"><span class="seq">${kbd('Esc')}</span><span>Cancel / back to select</span></div>
      <div class="help-row"><span class="seq">wheel</span><span>Zoom at cursor</span></div>
      <div class="help-row"><span class="seq">middle-drag · ${kbd('Space')}+drag</span><span>Pan</span></div>
      <div class="help-row"><span class="seq">${kbd('Home')}</span><span>Fit diagram to view</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('Z')} / ${kbd('Ctrl')}${kbd('Y')}</span><span>Undo / redo</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('S')} / ${kbd('Ctrl')}${kbd('O')}</span><span>Save / open file</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('A')}</span><span>Select all</span></div>
    </div></section>`;
}

function refresh() {
  refreshToolbar();
  refreshHUD();
  refreshInspector();
  refreshTopbar();
}

export function initUI() {
  buildToolbar();
  buildHelp();
  bindTopbar();
  bindHUD();
  bindInspector();
  subscribe(refresh);
  refresh();
  void invalidate; void resetHistory;
}
