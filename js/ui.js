// DOM chrome: top bar, left toolbar, hotkey HUD, inspector, help overlay.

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
  sym.under?.(ctx);
  sym.draw(ctx);
  drawGlyphs(ctx, sym, 0, false, sc);
  return cv;
}
const SVG = {
  select: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M5 3l13 8.5-6 1.2 3.4 6.6-2.6 1.3-3.4-6.6L5 18z" fill="#1d2125"/></svg>',
  wire: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#1d2125" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="4.5" cy="18.5" r="2"/><circle cx="19.5" cy="5.5" r="2"/><path d="M6.5 18.5H12V5.5h5.5"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#1d2125" stroke-linecap="round"><path d="M2 10.5h20M2 13.5h20" stroke-width="1.8"/><rect x="4.5" y="7" width="15" height="10" rx="5" stroke-width="1.5" stroke-dasharray="1.2 2.2"/></svg>',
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
    { id: 'wire', title: 'Wire / cable (digits pick conductors)', key: 'W', icon: SVG.wire, onClick: () => setTool('wire') },
    { id: 'shield', title: 'Shield a wire or cable', key: '⇧W', icon: SVG.shield, onClick: () => setTool('shield') },
  ]);
  for (const g of FAMILY_GROUPS) {
    group(g.map((f) => ({ id: `fam-${f.key}`, title: f.title, key: f.key, icon: symbolIcon(f.key), onClick: () => pressSeqKey(f.key) })));
  }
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
// The options after a key sequence, as bar chips. The bar's row already shows what the sequence
// places, so an option that would place the same thing is left out; and a run of digit options
// becomes one chip, e.g. [2]–[9] Poles (its click picks the first).
function optionChips(seq) {
  const cur = resolveSeq(seq), same = (k) => { const r = resolveSeq(seq + k); return r && cur && r.kind === cur.kind && JSON.stringify(r.params) === JSON.stringify(cur.params); };
  const opts = nextOptions(seq);
  const out = [];
  for (let i = 0; i < opts.length; i++) {
    const o = opts[i];
    let j = i;
    // a run: consecutive digits that count the same thing ("2 poles", "3 poles", ...)
    const noun = (x) => (/^[0-9]+\s/.test(x.hint) ? rangeNoun(x.hint).toLowerCase().replace(/s$/, '') : null);
    if (/^[0-9]$/.test(o.key)) {
      while (j + 1 < opts.length && /^[0-9]$/.test(opts[j + 1].key) && Number(opts[j + 1].key) === Number(opts[j].key) + 1
        && noun(opts[j + 1]) && noun(opts[j + 1]) === noun(opts[j])) j++;
    }
    if (j > i) { // a run of digits stays whole, even if one of them is the current default
      const first = opts.slice(i, j + 1).find((x) => !same(x.key)) || o;
      out.push(`<button data-key="${esc(first.key)}">${kbd(o.key)}–${kbd(opts[j].key)}${esc(rangeNoun(opts[j].hint))}</button>`);
      i = j;
    } else if (!same(o.key)) {
      out.push(`<button data-key="${esc(o.key)}">${kbd(o.key)}${esc(o.hint)}</button>`);
    }
  }
  return out;
}
// After a count is typed (PB4, T6...), the bar keeps that count's run, highlighted: typing another
// digit, or clicking the chip, changes the count without starting over.
function countChip(seq) {
  if (!/[0-9]$/.test(seq)) return [];
  const parent = seq.slice(0, -1), d = Number(seq.at(-1));
  let lo = 0, hi = 0;
  const run = optionChips(parent).find((h) => {
    const m = h.match(/<kbd>([0-9])<\/kbd>–<kbd>([0-9])<\/kbd>/);
    if (m && d >= Number(m[1]) && d <= Number(m[2])) { lo = Number(m[1]); hi = Number(m[2]); return true; }
    return false;
  });
  return run ? [stepper(run.replace('<button ', '<button class="on" '), d, lo, hi, 'data-step')] : [];
}
// A count chip with − and + buttons either side, so a count can be changed without the keyboard.
function stepper(chip, n, lo, hi, attr) {
  return `<span class="stepper"><button ${attr}="-1" ${n <= lo ? 'disabled' : ''} title="One fewer" aria-label="One fewer">−</button>${chip}<button ${attr}="1" ${n >= hi ? 'disabled' : ''} title="One more" aria-label="One more">+</button></span>`;
}
// "9 poles" -> "Poles", "Strip: 2–9 poles" -> "Poles"
function rangeNoun(hint) {
  const w = String(hint).replace(/^.*?[0-9–-]+\s*/, '').trim() || String(hint);
  return w.charAt(0).toUpperCase() + w.slice(1);
}

let lastFlash = 0;
function refreshHUD() {
  const hud = $('#hud');
  let html = '';
  if (state.tool === 'place' && state.place.template) {
    const t = state.place.template;
    html += `<div class="hud-row"><span class="keys">${kbd('/')}</span><span class="name">${esc(t.name)}</span><span class="ver">v${esc(t.version)}</span><span class="muted">templated box · click to place</span></div>`;
    html += `<div class="hud-hint">${kbd('/')} another template ${kbd('Esc')} cancel</div>`;
  } else if (state.tool === 'place') {
    const seq = state.place.seq;
    const r = resolveSeq(seq);
    const next = state.place.committed ? [] : nextOptions(seq);
    html += `<div class="hud-row"><span class="keys">${[...seq].map(kbd).join('')}</span><span class="name">${esc(r?.name)}</span>`;
    if (state.place.committed) html += '<span class="muted">placed · click to place another, or type a new key</span>';
    html += '</div>';
    const chips = [...countChip(seq), ...(state.place.committed ? [] : optionChips(seq))];
    if (r?.kind === 'box' && !state.place.committed) chips.push(`<button data-templates="1">${kbd('/')}From a template</button>`);
    if (chips.length) html += `<div class="hud-next">${chips.join('')}</div>`;
    html += `<div class="hud-hint">${r?.kind === 'box' ? '' : `${kbd('Tab')} rotate ${kbd('⇧ Tab')} mirror `}${kbd('⌫')} back ${kbd('Esc')} done</div>`;
  } else if (state.tool === 'wire') {
    const n = state.cableN;
    const cd = state.cableDraft;
    let status;
    if (!n) status = state.wire ? 'click empty canvas to place a point · click a connection to finish · Esc, Enter or double-click leaves the end loose' : 'click a pin, a wire, a loose end or the canvas to start · or drag out from it';
    else if (!cd || cd.starts.length < n) status = `click where conductor ${(cd?.starts.length || 0) + 1} of ${n} starts`;
    else if (!cd.ends.length && !cd.routeDone) status = 'click to route the cable · right-click or Enter to place the ends · or click a pin to start them';
    else status = `click where conductor ${cd.ends.length + 1} of ${n} ends`;
    html += `<div class="hud-row"><span class="keys">${kbd('W')}${n ? kbd(String(n)) : ''}</span><span class="name">${n ? `${n}-conductor cable` : 'Wire'}</span><span class="muted">${status}</span></div>`;
    // the row says what's being drawn; the chips are only the other choices
    const mc = `<button data-cn="${n || 2}" class="${n ? 'on' : ''}">${kbd('2')}–${kbd('9')}Multi Conductor</button>`;
    html += `<div class="hud-next">${n ? stepper(mc, n, 2, 9, 'data-cstep') : mc}</div>`;
    if (!n) {
      html += `<div class="hud-colors"><span class="muted">Color</span>${swatches(state.wireColor, 'wcolor')}</div>`;
      html += `<div class="hud-colors"><span class="muted">Tracer</span>${swatches(state.wireTracer, 'wtracer')}</div>`;
    } else {
      const legend = CABLE_COLORS.slice(0, n).map(([c, t], i) =>
        `<span class="cond"><span class="cond-sw" style="--c:${colorHex(c)};--t:${colorHex(t) || colorHex(c)}"></span>${i + 1}</span>`).join('');
      html += `<div class="hud-colors"><span class="muted">Colors</span>${legend}<span class="sep"></span><button class="toggle${state.cableShield ? ' on' : ''}" data-cshield="1">${state.cableShield ? '✓ ' : ''}Shielded</button></div>`;
    }
    html += `<div class="hud-hint">${kbd('0')}–${kbd('9')} conductors ${state.cableDraft || state.wire ? `${kbd('⌫')} back ` : ''}${kbd('Esc')} ${state.wire ? 'finish here' : state.cableDraft ? 'cancel' : 'done'}</div>`;
  } else if (state.tool === 'shield') {
    html += `<div class="hud-row"><span class="keys">${kbd('⇧')}${kbd('W')}</span><span class="name">Shield</span><span class="muted">click a wire or cable to shield it · click a shielded one to remove it</span></div>`;
    html += `<div class="hud-hint">Each shield end has a connection point: wire it to ground where the shield terminates. ${kbd('Esc')} done</div>`;
  } else {
    // Each key carries its family name as a small caption underneath, like a keycap legend.
    const cap = (key, name, attr = `data-key="${key}"`) => `<button class="cap" ${attr}>${kbd(key)}<span>${esc(name)}</span></button>`;
    const groups = FAMILY_GROUPS.map((g) => g.map((f) => cap(f.key, f.name)).join(''));
    groups.push(cap('/', 'Templates', 'data-templates="1"') + cap('W', 'Wire', 'data-tool="wire"') + cap('⇧W', 'Shield', 'data-tool="shield"') + cap('?', 'All keys', 'data-help="1"'));
    html += `<div class="hud-row idle">${groups.map((g) => `<span class="cap-group">${g}</span>`).join('<span class="sep"></span>')}</div>`;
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
    if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.dataset.help) { actions.help(); return; }
    else if (b.dataset.templates) { actions.templates(); return; }
    else if (b.dataset.key) pressSeqKey(b.dataset.key);
    else if ('wcolor' in b.dataset) { state.wireColor = b.dataset.wcolor || null; emit(); }
    else if ('wtracer' in b.dataset) { state.wireTracer = b.dataset.wtracer || null; emit(); }
    else if ('cn' in b.dataset) setCableN(Number(b.dataset.cn));
    else if ('cstep' in b.dataset) setCableN(clamp(state.cableN + Number(b.dataset.cstep), 2, 9));
    else if ('step' in b.dataset) {
      // one more or fewer of the count just typed (the bar only shows these within its range)
      // replaces the count itself (a digit key could instead extend the sequence: SR3 then 2 = 2 layers)
      const p = state.place, d = Number(p.seq.at(-1)) + Number(b.dataset.step), alt = p.seq.slice(0, -1) + d;
      if (/[0-9]$/.test(p.seq) && d >= 0 && d <= 9 && resolveSeq(alt)) { p.seq = alt; p.committed = false; emit(); invalidate(); }
    }
    else if (b.dataset.cshield) { state.cableShield = !state.cableShield; emit(); }
    state.canvas.focus();
  });
}

// ---------- inspector ----------
let inspSig = '';
let inspSnap = null;
function selectionSig() {
  const extra = [...state.sel.values()].map((it) => {
    const w = it.t === 'wire' ? getWire(it.id) : null;
    const cb = w?.cable != null ? getCable(w.cable) : it.t === 'tp' ? getCable(it.id) : null;
    const wl = w ? `${w.labelFlip ? 'f' : ''}${w.labelSide ?? ''}` : '';
    return (cb ? `${cb.id}${cb.shield ? 's' : ''}${cableMembers(cb).length}:${cb.pts.length}` : '') + wl;
  }).join(',');
  const box = state.sel.size === 1 && [...state.sel.values()][0].t === 'comp' ? getComp([...state.sel.values()][0].id) : null;
  const grp = box?.pins ? JSON.stringify([boxPicks()?.pins, (box.groups || []).map((g) => [g.id, g.hideUnused, box.pins.filter((p) => p.group === g.id).length]), [...boxLayout(box).hidden]]) : '';
  const joints = (box && !isPointish(box) ? jointsOf(box).size : 0) + (box ? labelSide(box) : '');
  return [...state.sel.keys()].join(',') + '|' + state.tool + '|' + extra + '|' + tplForm + '|' + tplSavedFor + '|' + grp + '|' + joints;
}
// The cable the selection belongs to, if every selected item is part of one cable.
function selectedCable(items) {
  let cb = null;
  for (const it of items) {
    const c = it.t === 'wire' ? getCable(getWire(it.id)?.cable) : it.t === 'tp' ? getCable(it.id) : null;
    if (!c || (cb && c !== cb)) return null;
    cb = c;
  }
  return cb;
}
function shieldField(cb) {
  return `<label class="check"><input type="checkbox" data-cshield-toggle ${cb.shield ? 'checked' : ''}> Shielded${cb.shield ? ' <span class="muted">· wire either shield end to ground</span>' : ''}</label>`;
}
function cableFields(cb) {
  return `<label class="field"><span>Cable label</span><input data-bind="cblabel" value="${esc(cb.label)}" placeholder="e.g. 22 AWG 2C SHLD"></label>
    <div class="field"><span>Cable color</span><div class="sw-grid">${swatches(cb.color || 'WHT', 'ccolor', false)}</div></div>
    <label class="check"><input type="checkbox" data-cshield-toggle ${cb.shield ? 'checked' : ''}> Shielded${cb.shield ? ' <span class="muted">· wire either shield end to ground</span>' : ''}</label>`;
}
// Connector groups on the selected box: picked pins, then each group with its options.
function boxGroupsHtml(c) {
  const pk = boxPicks();
  const picked = pk && pk.comp === c ? pk.pins : [];
  const lay = boxLayout(c);
  const anyGrouped = c.pins.some((p) => picked.includes(p.id) && p.group);
  const head = picked.length
    ? `<p class="insp-note"><b>${picked.length} pin${picked.length > 1 ? 's' : ''} picked.</b> <kbd>Esc</kbd> clears.</p>
       <div class="insp-actions"><button data-act="g-group" class="primary">Group pins <kbd>Ctrl</kbd><kbd>G</kbd></button>${anyGrouped ? '<button data-act="g-ungroup">Ungroup</button>' : ''}</div>`
    : '<p class="insp-note">Click pin leaders to pick pins (<kbd>Shift</kbd> adds, or picks a run), then <kbd>Ctrl</kbd><kbd>G</kbd> groups them into a connector.</p>';
  const rows = (c.groups || []).map((g) => {
    const n = c.pins.filter((p) => p.group === g.id).length, hid = lay.hidden.get(g.id) || 0;
    return `<div class="grp-row">
      <input data-gname="${g.id}" value="${esc(g.name)}" placeholder="connector">
      <span class="muted">${n} pin${n === 1 ? '' : 's'}</span>
      <label class="check" title="Show only pins with a wire"><input type="checkbox" data-ghide="${g.id}" ${g.hideUnused ? 'checked' : ''}> Hide unused${hid ? ` <span class="muted">(${hid})</span>` : ''}</label>
      <button class="icon" data-gungroup="${g.id}" title="Ungroup (the pins stay)">×</button>
    </div>`;
  }).join('');
  return `<div class="insp-section"><div class="insp-sub">Connectors</div>${head}${rows}</div>`;
}

// The label-side button: an arrow pointing to the side the label is on; a click moves it round
// clockwise (above, right, below, left).
const SIDE_NAMES = { N: 'above', E: 'to the right', S: 'below', W: 'to the left' };
const SIDE_TURN = { N: 0, E: 90, S: 180, W: 270 };
function labelPosButton(c) {
  const side = labelSide(c);
  return `<button class="icon lpos" data-act="labelpos" title="Label ${SIDE_NAMES[side]} (click to move it round)" aria-label="Label position: ${SIDE_NAMES[side]}">
    <svg viewBox="0 0 16 16" width="16" height="16" style="transform:rotate(${SIDE_TURN[side]}deg)"><rect x="4.5" y="8.5" width="7" height="5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7V1.8M5.6 4.2 8 1.8l2.4 2.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>`;
}

// A wire label's two buttons: turn the text over, and put it on the other side of the wire.
function wireLabelButtons(w) {
  const flipped = !!w.labelFlip, side = w.labelSide === -1 ? 'below' : w.labelSide === 0 ? 'on' : 'above';
  const sideIcon = side === 'on'
    ? '<path d="M1.5 8h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="5.3" width="8" height="5.4" rx="1.2" fill="currentColor"/>'
    : `<g style="transform:rotate(${side === 'below' ? 180 : 0}deg);transform-origin:8px 8px"><path d="M1.5 11h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="3" width="8" height="4.5" rx="1.2" fill="currentColor"/></g>`;
  return `<button class="icon lpos" data-act="wl-flip" title="Turn the label over (${flipped ? 'turned' : 'upright'})" aria-label="Turn label over">
      <svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 6.5a5 5 0 0 1 9.2-1.6M13 9.5a5 5 0 0 1-9.2 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12.6 1.8v3.3H9.3M3.4 14.2v-3.3h3.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <button class="icon lpos" data-act="wl-side" title="Label ${side === 'on' ? 'centred on' : side} the wire (click to move it: above, below, centred)" aria-label="Label position: ${side === 'on' ? 'centred on' : side} the wire">
      <svg viewBox="0 0 16 16" width="16" height="16">${sideIcon}</svg>
    </button>`;
}

// Parts attached pin to pin: how many, and a way to pull this one off.
function jointsHtml(c) {
  const n = isPointish(c) ? 0 : jointsOf(c).size;
  if (!n) return '';
  return `<div class="insp-section"><p class="insp-note">Attached pin to pin to ${n} part${n > 1 ? 's' : ''}: they move together. <kbd>Ctrl</kbd>-drag moves just this one.</p>
    <div class="insp-actions"><button data-act="detach">Detach</button></div></div>`;
}

// Save-as-template form state: the box it's open for.
let tplForm = null, tplSavedFor = null;
function boxTemplateHtml(c) {
  if (tplForm === c.id) {
    const t = c.template || {};
    return `<div class="insp-section tpl-form">
      <div class="insp-sub">Save as template</div>
      <label class="field"><span>Name</span><input data-tf="name" value="${esc(t.name || c.label || '')}" placeholder="e.g. GNS 430W"></label>
      <label class="field"><span>Maker</span><input data-tf="maker" value="${esc(t.maker || '')}" placeholder="e.g. Garmin"></label>
      <label class="field"><span>Version</span><input data-tf="version" value="${esc(t.version || '1.0')}"></label>
      <p class="insp-note">Saved to My templates in this browser. Find it with <kbd>/</kbd>.</p>
      <div class="insp-actions"><button data-act="tpl-save" class="primary">Save</button><button data-act="tpl-cancel">Cancel</button></div>
    </div>`;
  }
  return `<div class="insp-section">
      ${tplSavedFor === c.id ? '<p class="insp-note ok">Saved to My templates.</p>' : ''}
      <div class="insp-actions stack"><button data-act="tpl-open">Save as template…</button><button data-act="tpl-import">Import template…</button></div>
    </div>`;
}
function refreshInspector() {
  const el = $('#inspector');
  const items = [...state.sel.values()];
  if (!items.length || state.tool !== 'select') { el.hidden = true; inspSig = ''; return; }
  el.hidden = false;
  const sig = selectionSig();
  if (sig === inspSig) { syncInspectorValues(); return; }
  inspSig = sig;
  let html = '';
  const cbSel = selectedCable(items);
  if (cbSel && items.length > 1 && items.every((it) => it.t === 'wire') && items.length === cableMembers(cbSel).length) {
    const n = cableMembers(cbSel).length;
    html = `<div class="insp-title">Cable <span class="muted">${n} conductor${n > 1 ? 's' : ''}</span></div>
      ${cableFields(cbSel)}
      <p class="insp-note">Click a single conductor to change its color or label. Drag along the cable to add a route point.</p>
      <div class="insp-actions"><button data-act="delete" class="danger">Delete cable</button></div>`;
  } else if (items.length > 1) {
    html = `<div class="insp-title">${items.length} items selected</div>
      <div class="insp-actions"><button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button><button data-act="delete" class="danger">Delete</button></div>`;
  } else {
    const it = items[0];
    if (it.t === 'comp') {
      const c = getComp(it.id);
      if (!c) { el.hidden = true; return; }
      const r = resolveSeq(c.seq);
      const rot = symbolFor(c).rotatable;
      const tp = c.template;
      const title = tp ? `${esc(tp.name)} <span class="ver">v${esc(tp.version)}</span> <span class="src">${tp.source === 'repo' ? 'Repo' : 'My templates'}</span>`
        : `${esc(r.name)} <span class="seq">${[...c.seq].map(kbd).join('')}</span>`;
      html = `<div class="insp-title">${title}</div>${tp ? '<div class="insp-kind">Templated black box</div>' : ''}
        <div class="field"><span>Label</span><div class="field-row"><input data-bind="label" value="${esc(c.label)}" placeholder="e.g. ${r.kind === 'box' ? 'GTN 750' : 'SW1'}">${labelPosButton(c)}</div></div>
        ${r.kind === 'box' ? '<p class="insp-note">Hover either side of the box and click <b>+</b> to add a pin; hover a pin and click <b>−</b> to remove it. Type the pin name, <kbd>Enter</kbd> for its function, <kbd>Enter</kbd> again for the next pin. Names are optional. <kbd>Esc</kbd> stops.</p>' : ''}
        ${jointsHtml(c)}
        ${r.kind === 'box' ? boxGroupsHtml(c) + boxTemplateHtml(c) : ''}
        <div class="insp-actions">${rot ? '<button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button>' : ''}<button data-act="delete" class="danger">Delete</button></div>`;
    } else if (it.t === 'wire') {
      const w = getWire(it.id);
      if (!w) { el.hidden = true; return; }
      const cb = w.cable != null ? getCable(w.cable) : null;
      const n = cb ? cableMembers(cb).length : 0;
      const solo = cb && n === 1; // a shielded wire: still just a wire, with a shield
      html = `<div class="insp-title">${solo ? 'Shielded wire' : cb ? `Conductor ${w.ci + 1} <span class="muted">of ${n}</span>` : 'Wire'}</div>
        <div class="field"><span>Label</span><div class="field-row"><input data-bind="wlabel" value="${esc(w.label)}" placeholder="e.g. 22 AWG WHT/BLU">${wireLabelButtons(w)}</div></div>
        <div class="field"><span>Color</span><div class="sw-grid">${swatches(w.color, 'icolor')}</div></div>
        <div class="field"><span>Tracer</span><div class="sw-grid">${swatches(w.tracer, 'itracer')}</div></div>
        ${solo ? `<div class="insp-section">${shieldField(cb)}</div>`
          : cb ? `<div class="insp-section">${cableFields(cb)}<button class="link" data-act="select-cable">Select whole cable</button></div>`
          : '<p class="insp-note">Drag a segment to bend it. Double-click a bend point to remove it. Drag the label along the wire.</p>'}
        <div class="insp-actions">${cb ? '' : '<button data-act="shield">Add shield</button>'}<button data-act="delete" class="danger">${cb && !solo ? 'Delete conductor' : 'Delete'}</button></div>`;
    } else if (it.t === 'tp' || it.t === 'cp') {
      el.hidden = true; inspSig = ''; return; // nodes have no panel: double-click one to remove it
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
  if (b === 'cblabel') { const cb = selectedCable([it]); return cb && { get: () => cb.label, set: (v) => { cb.label = v; } }; }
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
  const cb = selectedCable([...state.sel.values()]);
  if (cb) document.querySelectorAll('#inspector [data-ccolor]').forEach((s) => s.classList.toggle('on', s.dataset.ccolor === (cb.color || 'WHT')));
}
function bindInspector() {
  const el = $('#inspector');
  el.addEventListener('focusin', (e) => { if (e.target.dataset.bind || e.target.dataset.gname) inspSnap = JSON.stringify(state.doc); });
  el.addEventListener('focusout', (e) => {
    if (!(e.target.dataset.bind || e.target.dataset.gname) || inspSnap == null) return;
    if (JSON.stringify(state.doc) !== inspSnap) pushUndo(inspSnap);
    inspSnap = null;
  });
  el.addEventListener('input', (e) => {
    if (e.target.dataset.gname) {
      const c = getComp([...state.sel.values()][0]?.id), g = c && boxGroup(c, e.target.dataset.gname);
      if (g) { g.name = e.target.value; touch(); }
      return;
    }
    const b = e.target.dataset.bind && bound(e.target);
    if (b) { b.set(e.target.value); touch(); }
  });
  el.addEventListener('change', (e) => {
    if (e.target.dataset.ghide) {
      const c = getComp([...state.sel.values()][0]?.id), g = c && boxGroup(c, e.target.dataset.ghide);
      if (g) { checkpoint(); g.hideUnused = e.target.checked; touch(); }
      state.canvas.focus();
      return;
    }
    if (!('cshieldToggle' in e.target.dataset)) return;
    const cb = selectedCable([...state.sel.values()]);
    if (!cb) return;
    checkpoint();
    setShield(cb, e.target.checked);
    cleanupNodes();
    touch();
    state.canvas.focus();
  });
  el.addEventListener('keydown', (e) => {
    if (e.target.dataset.tf && e.key === 'Enter') { e.preventDefault(); $('#inspector [data-act="tpl-save"]')?.click(); e.stopPropagation(); return; }
    if (e.target.dataset.tf && e.key === 'Escape') { $('#inspector [data-act="tpl-cancel"]')?.click(); e.stopPropagation(); return; }
    if (e.key === 'Enter' || e.key === 'Escape') { e.target.blur(); state.canvas.focus(); }
    e.stopPropagation();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const it = [...state.sel.values()][0];
    if (b.dataset.act === 'select-cable') { const cb = selectedCable([it]); if (cb) { selectCable(cb); emit(); invalidate(); } return; }
    if (b.dataset.act === 'shield') { const w = getWire(it.id); if (w) { checkpoint(); wireToCable(w); touch(); } return; }
    if (b.dataset.act === 'wl-flip' || b.dataset.act === 'wl-side') {
      const w = getWire(it.id);
      if (w) {
        checkpoint();
        // side cycles above (1) -> below (-1) -> centred on the wire (0) -> above
        if (b.dataset.act === 'wl-flip') w.labelFlip = !w.labelFlip;
        else w.labelSide = w.labelSide === -1 ? 0 : w.labelSide === 0 ? 1 : -1;
        touch();
      }
      return;
    }
    if (b.dataset.act === 'labelpos') {
      const c = getComp(it.id);
      if (c) { checkpoint(); c.labelPos = LABEL_SIDES[(LABEL_SIDES.indexOf(labelSide(c)) + 1) % 4]; touch(); }
      return;
    }
    if (b.dataset.act === 'detach') {
      const c = getComp(it.id);
      if (c) { const snap = JSON.stringify(state.doc); if (detachComp(c)) { pushUndo(snap); touch(); } else flash(); }
      return;
    }
    if (b.dataset.act === 'g-group') { groupPicked(); return; }
    if (b.dataset.act === 'g-ungroup') { ungroupPicked(); return; }
    if (b.dataset.gungroup) { const c = getComp(it.id); if (c) { checkpoint(); ungroup(c, b.dataset.gungroup); touch(); } return; }
    if (b.dataset.act === 'tpl-open') { tplForm = it.id; tplSavedFor = null; refreshInspector(); $('#inspector [data-tf="name"]')?.select(); return; }
    if (b.dataset.act === 'tpl-cancel') { tplForm = null; refreshInspector(); state.canvas.focus(); return; }
    if (b.dataset.act === 'tpl-import') { $('#tpl-input').click(); return; }
    if (b.dataset.act === 'tpl-save') {
      const c = getComp(it.id);
      const val = (k) => $(`#inspector [data-tf="${k}"]`)?.value.trim() || '';
      if (!c || !val('name')) { $('#inspector [data-tf="name"]')?.focus(); return; }
      let t;
      try { t = templateFromBox(c, { name: val('name'), maker: val('maker'), version: val('version') || '1.0' }); } catch (err) { alert(err.message); return; }
      if (saveMine(t)) { tplForm = null; tplSavedFor = c.id; refreshInspector(); state.canvas.focus(); }
      return;
    }
    if ('ccolor' in b.dataset) {
      const cb = selectedCable([...state.sel.values()]);
      if (cb) { checkpoint(); cb.color = b.dataset.ccolor; touch(); }
      return;
    }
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
  templates() { openTemplatePanel(); },
};
// ---------- demos ----------
// Example drawings in resources/demos (listed in its index.json), opened from the top bar's Demos menu.
const DEMO_DIR = 'resources/demos/';
let demoList = null;
async function loadDemoList() {
  if (demoList) return demoList;
  try {
    const r = await fetch(`${DEMO_DIR}index.json`, { cache: 'no-cache' });
    demoList = r.ok ? (await r.json()).demos || [] : [];
  } catch { demoList = []; }
  return demoList;
}
async function openDemo(d) {
  if (state.doc.comps.length && state.dirty && !confirm(`Open the "${d.title}" demo? Unsaved changes to the current drawing will be lost.`)) return;
  try {
    const r = await fetch(DEMO_DIR + d.file, { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.statusText);
    closeEditor();
    loadDoc(await r.json(), d.title);
    fitView();
  } catch (err) {
    alert(`Could not open the demo: ${err.message}`);
  }
}
function bindDemos() {
  const btn = $('#btn-demos');
  document.body.insertAdjacentHTML('beforeend', '<div id="demo-menu" hidden></div>');
  const menu = $('#demo-menu');
  const close = () => { menu.hidden = true; };
  btn.onclick = async (e) => {
    e.stopPropagation();
    if (!menu.hidden) { close(); return; }
    const list = await loadDemoList();
    menu.innerHTML = list.length
      ? list.map((d, i) => `<button data-demo="${i}"><b>${esc(d.title)}</b><span>${esc(d.description || '')}</span></button>`).join('')
      : '<p class="muted">Demos load when the app is served (e.g. from GitHub Pages).</p>';
    const r = btn.getBoundingClientRect();
    menu.style.left = `${r.left}px`; menu.style.top = `${r.bottom + 6}px`;
    menu.hidden = false;
  };
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-demo]');
    if (!b) return;
    close();
    openDemo(demoList[Number(b.dataset.demo)]);
  });
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) close(); }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.stopImmediatePropagation(); close(); } }, true);
}

function bindTopbar() {
  state.actions = actions;
  $('#btn-new').onclick = actions.new;
  $('#btn-open').onclick = actions.open;
  $('#btn-save').onclick = actions.save;
  $('#btn-export').onclick = actions.exportPng;
  bindDemos();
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
      <div class="help-row"><span class="seq">drag a pin</span><span>Draw a wire from any pin (wire tool: click or drag)</span></div>
      <div class="help-row"><span class="seq">${kbd('W')} then ${kbd('2')}–${kbd('9')}</span><span>Cable: pick each start, click the route, pick each end</span></div>
      <div class="help-row"><span class="seq">${kbd('⇧')}${kbd('W')}</span><span>Shield tool: click a wire or cable</span></div>
      <div class="help-row"><span class="seq">drag a wire</span><span>Pull out a bend point</span></div>
      <div class="help-row"><span class="seq">drag a cable</span><span>Pull out a route point</span></div>
      <div class="help-row"><span class="seq">drag a selected wire's end</span><span>Reconnect that end</span></div>
      <div class="help-row"><span class="seq">pin on pin</span><span>Attach parts with no wire; they move together</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}+drag · ${kbd('Ctrl')}+arrows</span><span>Move just the selected part (separate attached parts)</span></div>
      <div class="help-row"><span class="seq">select a wire, ${kbd('W')}</span><span>New wires copy its color</span></div>
      <div class="help-row"><span class="seq">wire onto a wire</span><span>Splice: joins it there (drag the splice to move that point)</span></div>
      <div class="help-row"><span class="seq">${kbd('/')}</span><span>Templated black box: search repo and My templates</span></div>
      <div class="help-row"><span class="seq">box selected</span><span>${kbd('+')} adds a pin, ${kbd('−')} removes one, drag a leader to reorder</span></div>
      <div class="help-row"><span class="seq">click / box-select leaders</span><span>Pick a box's pins (${kbd('⇧')} adds)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('G')}</span><span>Group picked pins into a connector (${kbd('⇧')} ungroups)</span></div>
      <div class="help-row"><span class="seq">drag →</span><span>Select what's fully inside, plus bend points</span></div>
      <div class="help-row"><span class="seq">drag ←</span><span>Select anything the box touches (dashed)</span></div>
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

// ---------- template search panel ("/") ----------
const tplUI = { q: '', i: 0, results: [] };
function openTemplatePanel() {
  closeEditor();
  const p = $('#tpl-panel');
  p.hidden = false;
  const input = $('#tpl-q');
  input.value = tplUI.q;
  renderTemplateList();
  input.focus(); input.select();
}
function closeTemplatePanel() {
  $('#tpl-panel').hidden = true;
  state.canvas.focus();
}
function renderTemplateList() {
  const p = $('#tpl-panel');
  if (p.hidden) return;
  tplUI.results = searchTemplates(tplUI.q);
  tplUI.i = clamp(tplUI.i, 0, Math.max(0, tplUI.results.length - 1));
  const rows = tplUI.results.map((e, i) => `<div class="tpl-row${i === tplUI.i ? ' on' : ''}" data-i="${i}">
      <span class="tpl-name">${esc(e.name)}${e.model && e.model !== e.name ? ` <span class="muted">${esc(e.model)}</span>` : ''}</span>
      <span class="tpl-maker">${esc(e.maker || '')}</span>
      <span class="ver">v${esc(e.version)}</span>
      <span class="src ${e.source}">${e.source === 'repo' ? 'Repo' : 'My templates'}</span>
      <span class="tpl-acts">${e.source === 'mine' ? `<button class="icon" data-dl="${i}" title="Download as a file">⤓</button><button class="icon" data-rm="${i}" title="Remove from My templates">×</button>` : ''}</span>
    </div>`).join('');
  const empty = tplState.repoStatus === 'loading' ? 'Loading templates…'
    : tplUI.q ? 'No templates match.' : 'No templates yet. Import one, or save a box as a template.';
  $('#tpl-list').innerHTML = rows || `<div class="tpl-empty muted">${empty}</div>`;
  $('#tpl-status').textContent = tplState.repoStatus === 'unavailable'
    ? 'Repo templates could not be loaded (they need the app to be served, e.g. from GitHub Pages).'
    : `${tplState.repo.length} in the repo · ${tplState.mine.length} in My templates`;
  p.querySelector('.tpl-row.on')?.scrollIntoView({ block: 'nearest' });
  // fetch the highlighted repo template ahead of time, so it's ready to place when picked
  const cur = tplUI.results[tplUI.i];
  if (cur?.source === 'repo') getTemplate(cur).catch(() => {});
}
function pickTemplate(i) {
  const e = tplUI.results[i];
  if (!e) return;
  closeTemplatePanel();
  startTemplatePlace(e);
}
function bindTemplatePanel() {
  const stage = $('#stage');
  stage.insertAdjacentHTML('beforeend', `<div id="tpl-panel" hidden>
    <div class="tpl-head"><span class="keys"><kbd>/</kbd></span><input id="tpl-q" spellcheck="false" autocomplete="off" placeholder="Search templates: name, maker, model…"></div>
    <div class="tpl-cols"><span>Template</span><span>Maker</span><span>Version</span><span>Source</span><span></span></div>
    <div id="tpl-list"></div>
    <div class="tpl-foot"><span id="tpl-status" class="muted"></span><span class="spacer"></span><button data-act="import">Import template…</button></div>
  </div>`);
  document.body.insertAdjacentHTML('beforeend', '<input id="tpl-input" type="file" accept=".json,application/json" multiple hidden>');
  const p = $('#tpl-panel'), input = $('#tpl-q');
  input.addEventListener('input', () => { tplUI.q = input.value; tplUI.i = 0; renderTemplateList(); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeTemplatePanel(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); tplUI.i++; renderTemplateList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); tplUI.i = Math.max(0, tplUI.i - 1); renderTemplateList(); }
    else if (e.key === 'Enter') { e.preventDefault(); pickTemplate(tplUI.i); }
  });
  p.addEventListener('click', (e) => {
    const dl = e.target.closest('[data-dl]'), rm = e.target.closest('[data-rm]');
    if (dl) { const en = tplUI.results[Number(dl.dataset.dl)]; const t = en && findMine(en.id); if (t) downloadTemplate(t); return; }
    if (rm) { const en = tplUI.results[Number(rm.dataset.rm)]; if (en) deleteMine(en.id); input.focus(); return; }
    if (e.target.closest('[data-act="import"]')) { $('#tpl-input').click(); return; }
    const row = e.target.closest('.tpl-row');
    if (row) pickTemplate(Number(row.dataset.i));
  });
  // clicking anywhere outside the panel closes it
  document.addEventListener('pointerdown', (e) => { if (!p.hidden && !p.contains(e.target)) closeTemplatePanel(); }, true);
  $('#tpl-input').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const added = await importTemplateFiles(files);
    if (added.length) { tplUI.q = added.length === 1 ? added[0] : ''; tplUI.i = 0; openTemplatePanel(); }
  });
  subscribe(renderTemplateList);
}

function refresh() {
  refreshToolbar();
  refreshHUD();
  refreshInspector();
  refreshTopbar();
}

function initUI() {
  buildToolbar();
  buildHelp();
  bindTopbar();
  bindHUD();
  bindInspector();
  bindTemplatePanel();
  subscribe(refresh);
  refresh();
}
