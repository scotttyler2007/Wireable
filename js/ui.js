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
  // a black box: a tall body with a row of pins down each side, unlike a resistor's single rectangle
  const sym = r.kind === 'box'
    ? buildBox({ pins: ['L', 'L', 'L', 'R', 'R', 'R'].map((side, i) => ({ id: `p${i}`, side, row: i % 3, label: '1' })) })
    : buildSymbol(r.kind, r.params);
  const b = sym.bounds, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const sc = Math.min((size - 8) / bw, (size - 8) / bh, 10);
  ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (size / 2 - (b.x0 + bw / 2) * sc), dpr * (size / 2 - (b.y0 + bh / 2) * sc));
  ctx.lineWidth = 1.5 / sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = COLORS.ink;
  sym.under?.(ctx);
  sym.draw(ctx);
  drawGlyphs(ctx, sym, 0, false, sc);
  if (sym.box) for (const p of sym.pins) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.4 / sc, 0, Math.PI * 2); ctx.fill(); }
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
  b.addEventListener('click', () => { onClick(); focusCanvas(); });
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
// The Shielded switch, wherever it appears (the wire bar, the inspector): one chip, one look.
function shieldChip(on, attr) {
  return `<button class="toggle${on ? ' on' : ''}" ${attr} aria-pressed="${on}">${on ? '✓ ' : ''}Shielded</button>`;
}
// What the bar shows for the current mode. Every mode is described the same way and drawn by
// refreshHUD, so each one gets the back button, the hint line and its Esc hint for free:
//   keys, name, after (html beside the name), status, chips (html), rows ([{ label, html }]),
//   hints ([[key or [keys], text]]), esc (what Esc does). Null means the idle bar listing every family.
function hudSpec() {
  if (state.tool === 'place' && state.place.template) {
    const t = state.place.template;
    return { keys: ['B'], name: t.name, after: `<span class="ver">v${esc(t.version)}</span>`, status: 'templated LRU · click to place',
      hints: [['B', 'another template']], esc: 'cancel' };
  }
  if (state.tool === 'place') {
    const seq = state.place.seq, r = resolveSeq(seq), done = state.place.committed;
    const chips = [...countChip(seq), ...(done ? [] : optionChips(seq))];
    if (r?.kind === 'box' && !done) chips.push(`<button data-templates="1">${kbd('B')}From a template</button>`);
    // a plain black box is picked up with B B (a single B opens the template search)
    return { keys: r?.kind === 'box' ? ['B', 'B'] : [...seq], name: r?.name, status: done ? 'placed · click to place another, or type a new key' : '',
      chips, hints: r?.kind === 'box' ? [] : [['Tab', 'rotate'], [['Shift', 'Tab'], 'mirror']], esc: 'done' };
  }
  if (state.tool === 'wire') {
    const n = state.cableN, cd = state.cableDraft;
    let status;
    if (!n) status = state.wire ? 'click empty canvas to place a point · click a connection to finish · Enter or double-click leaves the end loose' : 'click a pin, a wire, a loose end or the canvas to start · or drag out from it';
    else if (!cd || cd.starts.length < n) status = `click where conductor ${(cd?.starts.length || 0) + 1} of ${n} starts`;
    else if (!cd.ends.length && !cd.routeDone) status = 'click to route the cable · right-click or Enter to place the ends · or click a pin to start them';
    else status = `click where conductor ${cd.ends.length + 1} of ${n} ends`;
    // the row says what's being drawn; the chips are only the other choices
    const mc = `<button data-cn="${n || 2}" class="${n ? 'on' : ''}">${kbd('2')}–${kbd('9')}Multi Conductor</button>`;
    const rows = n
      ? [{ label: 'Colors', html: CABLE_COLORS.slice(0, n).map(([c, t], i) =>
        `<span class="cond"><span class="cond-sw" style="--c:${colorHex(c)};--t:${colorHex(t) || colorHex(c)}"></span>${i + 1}</span>`).join('')
        + `<span class="sep"></span>${shieldChip(state.cableShield, 'data-cshield="1"')}` }]
      : [{ label: 'Color', html: swatches(state.wireColor, 'wcolor') }, { label: 'Tracer', html: swatches(state.wireTracer, 'wtracer') }];
    return { keys: n ? ['W', String(n)] : ['W'], name: n ? `${n}-conductor cable` : 'Wire', status,
      chips: [n ? stepper(mc, n, 2, 9, 'data-cstep') : mc], rows,
      hints: [['2–9', 'conductors']], esc: state.wire ? 'finish here' : cd ? 'cancel' : 'done' };
  }
  if (state.tool === 'conductor' && state.cond) {
    const cd = state.cond, cb = getCable(cd.cable);
    const where = cd.phase === 1 && !cd.end ? 'whichever end of the cable is nearer' : `end ${cd.end} of the cable`;
    return { keys: [], name: `Add conductor${cb ? ` ${cableMembers(cb).length + 1}` : ''}`, after: `<span class="phase">${cd.phase === 1 ? 'first end' : 'second end'}</span>`,
      status: `route it out of ${where}: click to place points, click a connection to finish`,
      hints: [['Enter', 'leave this end loose']], esc: cd.pts.length || cd.phase === 2 ? 'leave this end loose' : 'cancel' };
  }
  return null;
}
// A click on the i-th key in the bar: go back to the step that key made.
function hudJump(i) {
  if (state.tool === 'place' && state.place.template) { actions.templates(); return; }
  if (state.tool === 'place') {
    const p = state.place;
    if (i < p.seq.length - 1 || p.committed) { p.seq = p.seq.slice(0, i + 1); p.committed = false; emit(); invalidate(); }
    return;
  }
  if (state.tool === 'wire' && i === 0 && state.cableN) setCableN(0);
}
const BACK_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8H3.5M7.5 3.5 3 8l4.5 4.5"/></svg>';
function refreshHUD() {
  const hud = $('#hud');
  const m = hudSpec();
  let html = '';
  if (m) {
    html += `<button class="hud-back" data-back="1" title="Back one step (⌫)" aria-label="Back">${BACK_ICON}</button>`;
    // each key pressed so far is a button that jumps back to that step
    const keys = m.keys.map((k, i) => `<button class="keystep${i === m.keys.length - 1 ? ' cur' : ''}" data-keystep="${i}" title="${i === m.keys.length - 1 ? 'This step' : 'Back to this step'}">${kbd(k)}</button>`).join('');
    html += `<div class="hud-row">${m.keys.length ? `<span class="keys">${keys}</span>` : ''}<span class="name">${esc(m.name)}</span>${m.after || ''}${m.status ? `<span class="muted">${esc(m.status)}</span>` : ''}</div>`;
    if (m.chips?.length) html += `<div class="hud-next">${m.chips.join('')}</div>`;
    for (const r of m.rows || []) html += `<div class="hud-colors"><span class="muted">${esc(r.label)}</span>${r.html}</div>`;
    const hints = [...(m.hints || []), ['Esc', m.esc || 'done']];
    html += `<div class="hud-hint">${hints.map(([k, t]) => `${[].concat(k).map(kbd).join('')} ${esc(t)}`).join(' ')}</div>`;
  } else {
    // Each key carries its family name as a small caption underneath, like a keycap legend.
    const cap = (key, name, attr = `data-key="${key}"`) => `<button class="cap" ${attr}>${kbd(key)}<span>${esc(name)}</span></button>`;
    // B searches the templates for an LRU; B B (a second B straight away) is a plain black box
    const plain = `<button class="cap" data-plainbox="1" title="A plain black box, to build an LRU from scratch"><span class="cap-keys">${kbd('B')}${kbd('B')}</span><span>Black box</span></button>`;
    const groups = FAMILY_GROUPS.map((g) => g.map((f) => cap(f.key, f.name) + (f.key === 'B' ? plain : '')).join(''));
    groups.push(cap('W', 'Wire', 'data-tool="wire"') + cap('?', 'All keys', 'data-help="1"'));
    html += `<div class="hud-row idle">${groups.map((g) => `<span class="cap-group">${g}</span>`).join('<span class="sep"></span>')}</div>`;
  }
  hud.innerHTML = html;
  hud.classList.toggle('placing', !!m);
  hud.classList.toggle('has-back', !!m);
  if (state.flash !== lastFlash) {
    lastFlash = state.flash;
    hud.classList.remove('shake'); void hud.offsetWidth; hud.classList.add('shake');
  }
}
function bindHUD() {
  $('#hud').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.back) stepBack();
    else if ('keystep' in b.dataset) hudJump(Number(b.dataset.keystep));
    else if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.dataset.help) { actions.help(); return; }
    else if (b.dataset.templates) { actions.templates(); return; }
    else if (b.dataset.plainbox) enterPlace('B');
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
    focusCanvas();
  });
}
// Back to the canvas after a button, unless the button opened the template search (B): its search
// field keeps the focus.
function focusCanvas() { if ($('#tpl-panel')?.hidden !== false) state.canvas.focus(); }

// ---------- inspector ----------
let inspSig = '';
let inspSnap = null;
function selectionSig() {
  const extra = selItems().map((it) => {
    const w = it.t === 'wire' ? getWire(it.id) : null;
    const cb = w?.cable != null ? getCable(w.cable) : it.t === 'tp' ? getCable(it.id) : null;
    const wl = w ? `${w.labelFlip ? 'f' : ''}${w.labelSide ?? ''}` : '';
    const cl = cb ? `${cb.labelFlip ? 'f' : ''}${cb.labelSide ?? ''}` : '';
    const pd = it.t === 'bpin' ? getComp(it.id)?.pins?.find((p) => p.id === it.pin)?.dir || '-' : '';
    return (cb ? `${cb.id}${cb.shield ? 's' : ''}${cableMembers(cb).length}:${cb.pts.length}${cl}g${cb.gauge || ''}` : '') + wl + pd;
  }).join(',');
  const sole = soleSel(), box = sole?.t === 'comp' ? getComp(sole.id) : null;
  const grp = box?.pins ? JSON.stringify([boxPicks()?.pins, box.hideUnused, (box.conns || []).map((g) => g.id), (box.groups || []).map((g) => [g.id, g.hidden]), box.pins.map((p) => [p.id, p.dir || '', p.conn || '', p.group || '']), [...boxLayout(box).hidden], [...boxWiredPins(box)]]) : '';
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
// ---------- label fields with variables ----------
// A label can hold {variables}. In its field each one is a chip showing its current value: drag a
// chip to move it, drag it out of the field or double-click it to remove it. A field title with a
// variable behind it (Gauge, Color...) can be dragged into a label to insert that variable, and
// typing {name} turns into a chip too.
const VAR_MIME = 'application/x-wireable-var';
// A field title that is also a variable: drag it into a label field.
function varTitle(name, text = LABEL_VARS[name].title) {
  return `<span class="var-title" draggable="true" data-var="${name}" title="Drag into a label to insert {${name}}">${esc(text)}</span>`;
}
function tokHtml(raw, kind, obj) {
  return String(raw || '').split(/(\{\w+\})/).map((part) => {
    const m = part.match(/^\{(\w+)\}$/);
    const v = m && obj ? varValue(m[1], kind, obj) : undefined;
    if (v === undefined) return esc(part);
    const t = LABEL_VARS[m[1]].title;
    return `<span class="tok${v ? '' : ' empty'}" contenteditable="false" draggable="true" data-tok="${m[1]}" title="{${m[1]}}: ${esc(t)}. Drag to move it; drag it out or double-click to remove it.">${esc(v || t)}</span>`;
  }).join('');
}
// The label text a chip field holds: its text with each chip as {name}.
function tokValue(el) {
  let s = '';
  for (const n of el.childNodes) s += n.nodeType === 1 && n.dataset.tok ? `{${n.dataset.tok}}` : n.textContent;
  return s.replace(/[​\r\n]/g, ' ').replace(/ /g, ' ');
}
// What a label field labels: its kind (as label variables know it) and the thing itself.
function labelOwner(bind) {
  const items = selItems(), it = items[0];
  if (!it) return {};
  if (bind === 'label') return { kind: 'comp', obj: getComp(it.id) };
  if (bind === 'wlabel') return { kind: 'wire', obj: getWire(it.id) };
  if (bind === 'cblabel') return { kind: 'cable', obj: selectedCable(items) };
  return {};
}
const AUTO_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5 10 6M9 3.2V1.6M12.8 7h1.6M11.7 4.3l1.1-1.1M6.3 4.3 5.2 3.2M11.7 9.7l1.1 1.1"/></svg>';
function labelField(bind, title, raw, kind, obj, placeholder, buttons = '') {
  // the auto label button sits in the title, small, like a key shown inline with text
  return `<div class="field"><span class="field-title">${esc(title)}<button class="inline-btn" data-act="autolabel" data-for="${bind}" title="Auto label: add ${esc(autoLabel(kind, obj))}" aria-label="Auto label">${AUTO_ICON}</button></span><div class="field-row">
      <div class="tok-field" contenteditable="true" spellcheck="false" role="textbox" aria-label="${esc(title)}" data-bind="${bind}" data-placeholder="${esc(placeholder)}">${tokHtml(raw, kind, obj)}</div>${buttons}
    </div></div>`;
}
// A number field with up and down arrows (also the arrow keys), e.g. a gauge or a current rating.
const ARROW = (up) => `<svg viewBox="0 0 10 6" width="10" height="6"><path d="${up ? 'M1.5 5 5 1.5 8.5 5' : 'M1.5 1 5 4.5 8.5 1'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function stepField(title, varName, bind, value, placeholder, unit) {
  return `<div class="field">${varName ? varTitle(varName, title) : `<span>${esc(title)}</span>`}<div class="step-field">
      <input data-bind="${bind}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">
      <span class="unit">${esc(unit)}</span>
      <span class="step-btns"><button data-step-bind="${bind}" data-dir="1" title="Up a size" aria-label="Up">${ARROW(true)}</button><button data-step-bind="${bind}" data-dir="-1" title="Down a size" aria-label="Down">${ARROW(false)}</button></span>
    </div></div>`;
}
// A dropdown part value (a lamp's light color): blank first, then the options.
function selectField(p, value) {
  const opts = [{ v: '', name: '' }, ...p.options].map((o) => `<option value="${esc(o.v)}"${(value || '') === o.v ? ' selected' : ''}>${esc(o.name)}</option>`).join('');
  return `<label class="field"><span>${esc(p.title)}</span><select data-pselect="${esc(p.key)}">${opts}</select></label>`;
}
// The Shielded chip for a wire or cable, with a reminder about grounding once it's on.
function shieldField(on) {
  return `<div class="field">${varTitle('shield')}<div class="chip-row">${shieldChip(on, 'data-act="shield-toggle"')}${on ? '<span class="muted">wire either shield end to ground</span>' : ''}</div></div>`;
}
function cableFields(cb) {
  const n = cableMembers(cb).length;
  return `${labelField('cblabel', 'Cable label', cb.label, 'cable', cb, 'e.g. 22 AWG 2C SHLD', wireLabelButtons(cb, 'cl', 'cable'))}
    ${stepField('Cable gauge', 'gauge', 'cbgauge', cb.gauge || '', 'e.g. 22', 'AWG')}
    <div class="field inline">${varTitle('conductors')}<span class="val">${n}</span></div>
    <div class="field"><span>Cable color</span><div class="sw-grid">${swatches(cb.color || 'WHT', 'ccolor', false)}</div></div>
    ${shieldField(cb.shield)}`;
}
// A box pin's direction: input, output or not set. Mixed picks show no chip as on.
const PIN_DIRS = [['in', 'Input'], ['out', 'Output'], ['', 'Not set']];
function pinDirField(pins) {
  const cur = pins.every((p) => (p.dir || '') === (pins[0].dir || '')) ? pins[0].dir || '' : null;
  return `<div class="field"><span>Direction</span><div class="chip-row">${PIN_DIRS.map(([v, name]) =>
    `<button class="toggle${cur === v ? ' on' : ''}" data-pdir="${v}" aria-pressed="${cur === v}">${name}</button>`).join('')}</div></div>`;
}
// The selected box's pins: what's picked and what to do with it, "hide unused pins", then its
// connectors and its groups, each with its options.
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// The LRU's own panel, with no pins picked: hide unused pins, and how to pick. Connectors and
// groups aren't listed: picking a connector's or a group's pins (click its header on the box)
// shows its own panel.
function boxPinsHtml(c) {
  const lay = boxLayout(c);
  const pinsTip = infoTip('Inside an LRU only pins are picked. Click a pin\'s leader, number or function to pick it; <kbd>Ctrl</kbd>-click adds or removes one, <kbd>Shift</kbd>-click picks the run from the last picked pin. Click a connector\'s name or a group\'s name on the box to pick all its pins (hidden ones too), or drag a selection box over the leaders.<br><br>What you pick decides what this panel shows: exactly a connector\'s pins show the connector, exactly a group\'s pins the group, and anything else the pins themselves.<br><br>Hover either side of the box and click <b>+</b> (or press <kbd>+</kbd>) to add one pin; the red <b>−</b> beside a pin removes it.');
  const nc = (c.conns || []).length, ng = (c.groups || []).length;
  const counts = `${plural(c.pins.length, 'pin')}${nc ? ` · ${plural(nc, 'connector')}` : ''}${ng ? ` · ${plural(ng, 'group')}` : ''}`;
  const hideAll = `<label class="check"><input type="checkbox" data-hideunused ${c.hideUnused ? 'checked' : ''}> Hide unused pins${c.hideUnused && lay.hiddenCount ? ` <span class="muted">(${lay.hiddenCount} hidden)</span>` : ''}</label>`;
  return `<div class="insp-section"><div class="insp-sub">Pins${pinsTip}</div><p class="insp-note">${counts}. Click a pin, a connector's name or a group's name to pick pins.</p>${hideAll}</div>`;
}
// Are the picked pins exactly this connector's (key 'conn') or group's (key 'group') pins?
function pickIsExactly(c, picked, key, id) {
  const ids = memberPins(c, key, id);
  return ids.length === picked.length && ids.every((x) => picked.includes(x));
}
// The panel for picked pins. It works out what the pick is: exactly one connector's pins show
// that connector, exactly one group's pins that group (both, if both match); one pin shows the pin;
// any other pick shows the pins with their closest common connector or group, and the fields they
// share. A partial pick never shows its parent's own fields.
function boxPickHtml(c, picked) {
  const pins = ['L', 'R'].flatMap((s) => sidePins(c, s)).filter((p) => picked.includes(p.id));
  const conn = (c.conns || []).find((g) => pickIsExactly(c, picked, 'conn', g.id));
  const group = (c.groups || []).find((g) => pickIsExactly(c, picked, 'group', g.id));
  const lay = boxLayout(c), wired = boxWiredPins(c);
  const name = c.label || c.template?.name || 'Black box';
  const back = `<p class="insp-note">On <button class="link" data-act="pick-none" title="Back to the LRU (Esc)">${esc(name)}</button>. <kbd>Esc</kbd> clears the pick.</p>`;
  let html = '';
  if (conn) {
    const n = picked.length, used = pins.filter((p) => wired.has(p.id)).length;
    const tip = infoTip('A connector is a plug on the unit. Its pins sit together on each side of the box, inside an outline with its name. Drag its name to move it, including to the other side; double-click the name to rename it. Moving some of its pins to the other side splits it, with an outline on each side.<br><br>A connector is deleted only here, and its pins stay on the box. A templated LRU\'s connectors can\'t be deleted.');
    html += `<div class="insp-title">Connector${tip}</div>${back}
      <label class="field"><span>Name</span><input data-cname="${conn.id}" value="${esc(conn.name)}" placeholder="connector" aria-label="Connector name"></label>
      <div class="field inline"><span>Pins</span><span class="val">${n}, ${used} used</span></div>
      ${c.template ? '' : `<div class="insp-actions"><button class="danger" data-cremove="${conn.id}" title="Delete the connector; its pins stay on the box">Delete connector</button></div>`}`;
  }
  if (group) {
    const hid = lay.hidden.get(group.id) || 0;
    const tip = infoTip('A group gathers pins by what they do (power, RS-232, ARINC 429...), the way a manual\'s interconnect drawings do. Inside each connector a group\'s pins sit together, with a blank row before the next group, and a group can span connectors. Drag its name on the box to move it.<br><br><b>Hide</b> stops drawing its pins, though a pin with a wire always shows. A template\'s <i>Unused</i> group starts hidden. Removing a group keeps its pins.');
    html += `${conn ? '<div class="insp-section">' : ''}<div class="${conn ? 'insp-sub' : 'insp-title'}">Group${tip}</div>${conn ? '' : back}
      <label class="field"><span>Name</span><input data-gname="${group.id}" value="${esc(group.name)}" placeholder="group" aria-label="Group name"></label>
      <div class="field inline"><span>Pins</span><span class="val">${picked.length}${hid ? `, ${hid} hidden` : ''}</span></div>
      <label class="check" title="Don't draw this group's pins (pins with a wire still show)"><input type="checkbox" data-ghide="${group.id}" ${group.hidden ? 'checked' : ''}> Hide</label>
      <div class="insp-actions"><button data-gremove="${group.id}" title="Remove the group; its pins stay, ungrouped">Remove group</button></div>${conn ? '</div>' : ''}`;
  }
  const actions = (exact) => {
    const grouped = pins.some((p) => p.group);
    return `<div class="insp-actions wrap">${group ? '' : '<button data-act="p-group" title="Make the picked pins a group">Group <kbd>Ctrl</kbd><kbd>G</kbd></button>'}${conn ? '' : '<button data-act="p-conn" title="Make the picked pins a connector">Connector <kbd>Ctrl</kbd><kbd>J</kbd></button>'}${grouped && !exact ? '<button data-act="p-ungroup" title="Take the picked pins out of their groups">Ungroup <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>G</kbd></button>' : ''}<button data-act="p-side" title="Move the picked pins to the other side of the box. Pins in a connector stay in it, splitting it across the box.">Other side <kbd>←</kbd><kbd>→</kbd></button></div>`;
  };
  const exact = !!(conn || group);
  if (pins.length === 1 && !exact) {
    const p = pins[0];
    const tip = infoTip('<kbd>↑</kbd><kbd>↓</kbd> move the pin up and down the box, in and out of connectors; <kbd>←</kbd><kbd>→</kbd> take it to the other side. <kbd>Enter</kbd> types its number and function on the box (<kbd>Tab</kbd> switches between them). The red <b>−</b> beside it on the box removes it: a templated LRU\'s pin is marked unused instead. <b>Wire color</b> is the harness color: a wire drawn from this pin takes it.');
    html += `<div class="insp-title">Pin${tip}</div>${back}
      <label class="field"><span>Number</span><input data-bind="pinlabel" value="${esc(p.label)}" placeholder="e.g. J1-12"></label>
      <label class="field"><span>Function</span><input data-bind="pinfunc" value="${esc(p.func)}" placeholder="e.g. 28V PWR"></label>
      ${pinDirField([p])}
      <label class="field"><span>Wire color</span><input data-bind="pincolor" value="${esc(p.color || '')}" placeholder="e.g. WHT/BLU"></label>
      ${actions(false)}`;
    return html;
  }
  // several pins (or a whole connector or group): their shared fields, shown once
  const colors = new Set(pins.map((p) => p.color || ''));
  const shared = `${pinDirField(pins)}
    <label class="field"><span>Wire color</span><input data-bind="pincolor" value="${colors.size === 1 ? esc(pins[0].color || '') : ''}" placeholder="${colors.size === 1 ? 'e.g. WHT/BLU' : 'mixed'}"></label>`;
  if (exact) {
    html += `<div class="insp-section"><div class="insp-sub">Its ${plural(pins.length, 'pin')}${infoTip('Setting a field here sets it on every one of these pins.')}</div>${shared}${actions(true)}</div>`;
    return html;
  }
  // the closest common parents: the group and the connector every picked pin shares
  const g = pins.every((p) => p.group && p.group === pins[0].group) ? boxGroup(c, pins[0].group) : null;
  const k = pins.every((p) => p.conn && p.conn === pins[0].conn) ? boxConn(c, pins[0].conn) : null;
  const link = (key, o) => `<button class="link" data-${key}pick="${o.id}" title="Pick all its pins">${esc(o.name)}</button>`;
  const parents = [k && link('c', k), g && link('g', g)].filter(Boolean);
  const where = parents.length ? parents.join(' › ') : `<button class="link" data-act="pick-all" title="Pick all its pins">${esc(name)}</button>`;
  const tip = infoTip('The fields these pins share show once, and <i>mixed</i> where their values differ. Setting one sets it on every picked pin. Click the connector\'s or group\'s name above to pick all of its pins.<br><br><kbd>↑</kbd><kbd>↓</kbd> step the picked pins through the box, <kbd>←</kbd><kbd>→</kbd> take them to the other side, and dragging any of them moves them all. <kbd>Del</kbd> removes them, as their − buttons do.');
  html += `<div class="insp-title">${plural(pins.length, 'pin')} in ${where}${tip}</div>${parents.length ? back : '<p class="insp-note"><kbd>Esc</kbd> clears the pick.</p>'}${shared}${actions(false)}`;
  return html;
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

// A wire's (or cable's) label buttons: turn the text over, and move it above, below or onto the line.
// `p` prefixes the actions: wl for a wire, cl for a cable.
function wireLabelButtons(w, p = 'wl', noun = 'wire') {
  const flipped = !!w.labelFlip, side = w.labelSide === -1 ? 'below' : w.labelSide === 0 ? 'on' : 'above';
  const sideIcon = side === 'on'
    ? '<path d="M1.5 8h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="5.3" width="8" height="5.4" rx="1.2" fill="currentColor"/>'
    : `<g style="transform:rotate(${side === 'below' ? 180 : 0}deg);transform-origin:8px 8px"><path d="M1.5 11h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="3" width="8" height="4.5" rx="1.2" fill="currentColor"/></g>`;
  return `<button class="icon lpos" data-act="${p}-flip" title="Turn the label over (${flipped ? 'turned' : 'upright'})" aria-label="Turn label over">
      <svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 6.5a5 5 0 0 1 9.2-1.6M13 9.5a5 5 0 0 1-9.2 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12.6 1.8v3.3H9.3M3.4 14.2v-3.3h3.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <button class="icon lpos" data-act="${p}-side" title="Label ${side === 'on' ? 'centred on' : side} the ${noun} (click to move it: top, centre, bottom)" aria-label="Label position: ${side === 'on' ? 'centred on' : side} the ${noun}">
      <svg viewBox="0 0 16 16" width="16" height="16">${sideIcon}</svg>
    </button>`;
}

// Parts attached pin to pin: how many, and a way to pull this one off.
function jointsHtml(c) {
  const n = isPointish(c) ? 0 : jointsOf(c).size;
  if (!n) return '';
  return `<div class="insp-section"><p class="insp-note">Attached pin to pin to ${n} part${n > 1 ? 's' : ''}.${infoTip('Attached parts move together. <kbd>Ctrl</kbd>-drag (or <kbd>Ctrl</kbd> and the arrows) moves just this one, off everything, its wires\' ends left loose behind; <kbd>Shift</kbd>-drag moves just this one and leaves a wire on each pin that had none. <b>Detach</b> pulls it off.')}</p>
    <div class="insp-actions"><button data-act="detach">Detach</button></div></div>`;
}

// ---- help bubbles ----
// The inspector's help text sits behind a small "i" beside a section's label. Hovering (or
// focusing) it opens a bubble with the text; the pointer can move onto the bubble, and it closes
// TIP_HIDE_MS after the pointer has left both. It opens only after resting TIP_SHOW_MS on the "i".
const TIP_SLOT = '\u0000tip\u0000';
const TIP_SHOW_MS = 300, TIP_HIDE_MS = 500;
const infoTip = (html) => `<span class="info-i" tabindex="0" role="button" aria-label="Help" data-tip="${esc(html)}">i</span>`;
let tipFor = null, tipTimer = 0;
function showTipSoon(icon) {
  clearTimeout(tipTimer);
  if (tipFor === icon) return;
  tipTimer = setTimeout(() => showTip(icon), TIP_SHOW_MS);
}
function showTip(icon) {
  clearTimeout(tipTimer);
  if (!icon.isConnected) return;
  const b = $('#tip-bubble');
  if (tipFor !== icon) {
    tipFor = icon;
    b.innerHTML = icon.dataset.tip;
    b.hidden = false;
    // below the icon, kept inside the window
    const r = icon.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
    const below = r.bottom + 6 + h <= innerHeight - 8;
    b.style.left = `${x}px`;
    b.style.top = `${below ? r.bottom + 6 : r.top - 6 - h}px`;
  }
  icon.classList.add('on');
}
function hideTipSoon() {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(hideTip, TIP_HIDE_MS);
}
function hideTip() {
  clearTimeout(tipTimer);
  tipFor?.classList.remove('on');
  tipFor = null;
  $('#tip-bubble').hidden = true;
}
function bindTips() {
  const b = document.createElement('div');
  b.id = 'tip-bubble'; b.hidden = true; b.setAttribute('role', 'tooltip');
  document.body.appendChild(b);
  const iconOf = (e) => e.target.closest?.('.info-i');
  document.addEventListener('pointerover', (e) => {
    const i = iconOf(e);
    if (i) showTipSoon(i);
    else if (e.target.closest?.('#tip-bubble')) clearTimeout(tipTimer);
  });
  document.addEventListener('pointerout', (e) => {
    const from = iconOf(e) || e.target.closest?.('#tip-bubble');
    const to = e.relatedTarget?.closest?.('.info-i, #tip-bubble');
    // left before it opened: it doesn't open
    if (from && !to) { if (tipFor) hideTipSoon(); else clearTimeout(tipTimer); }
  });
  document.addEventListener('focusin', (e) => { const i = iconOf(e); if (i) showTip(i); });
  document.addEventListener('focusout', (e) => { if (iconOf(e)) hideTipSoon(); });
}

// ---- template notes panel ----
// A templated box's notes open in their own panel, docked to the inspector's left along the top of
// the canvas: wide enough to read, and editable (the box keeps its own copy). It closes when its
// text loses focus (Tab, a click anywhere else, Esc).
let notesSnap = null;
function openNotes(c) {
  tplNotesFor = c.id;
  notesSnap = snapshot();
  const p = $('#notes-panel');
  const tp = c.template || {};
  p.querySelector('.notes-title').textContent = [tp.maker, tp.name].filter(Boolean).join(' ') || 'Template';
  const ta = p.querySelector('textarea');
  ta.value = templateNotes(c);
  p.hidden = false;
  placeNotes();
  ta.focus();
  ta.setSelectionRange(0, 0);
  ta.scrollTop = 0;
  inspSig = ''; refreshInspector();
}
function closeNotes() {
  if (tplNotesFor == null) return;
  tplNotesFor = null;
  $('#notes-panel').hidden = true;
  if (notesSnap) pushUndoIfChanged(notesSnap);
  notesSnap = null;
  inspSig = ''; refreshInspector();
}
// Left of the inspector, its top level with the inspector's.
function placeNotes() {
  const p = $('#notes-panel'), insp = $('#inspector');
  if (p.hidden || insp.hidden) return;
  const stage = $('#stage').getBoundingClientRect(), r = insp.getBoundingClientRect();
  const right = stage.right - r.left + 8;
  p.style.right = `${right}px`;
  p.style.width = `${Math.max(280, Math.min(680, stage.width - right - 70))}px`;
}
function bindNotes() {
  const p = $('#notes-panel'), ta = p.querySelector('textarea');
  ta.addEventListener('input', () => {
    const c = tplNotesFor != null && getComp(tplNotesFor);
    if (!c?.template) return;
    c.template.notes = ta.value;
    touch();
  });
  ta.addEventListener('blur', () => closeNotes());
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); state.canvas.focus(); }
  });
  // the Notes button toggles: pressing it mustn't take focus from the text first (that would
  // close the panel, and the click would open it again)
  $('#inspector').addEventListener('mousedown', (e) => { if (e.target.closest('.notes-btn') && tplNotesFor != null) e.preventDefault(); });
  addEventListener('resize', placeNotes);
}

// Save-as-template form state: the box it's open for.
let tplForm = null, tplSavedFor = null;
// The box whose template notes are shown. They stay hidden until asked for: they're reference
// (the source manual, caveats), not something to read every time the box is selected.
let tplNotesFor = null;
function templateKindHtml(c) {
  const tp = c.template, open = tplNotesFor === c.id, has = !!templateNotes(c).trim();
  // the template's name is the box's {part} variable: drag it into the label
  return `<div class="insp-kind">${varTitle('part', tp.name)} <span class="ver">v${esc(tp.version)}</span> <span class="src">${tp.source === 'repo' ? 'Repo' : 'My templates'}</span></div>
    <div class="insp-actions notes-row"><button class="notes-btn${open ? ' on' : ''}" data-act="tpl-notes" aria-pressed="${open}" title="${has ? 'The template\'s notes: its source and anything to know' : 'No notes yet: click to add some'}">Notes${has ? '' : ' <span class="muted">(none)</span>'}</button></div>`;
}
function boxTemplateHtml(c) {
  if (tplForm === c.id) {
    const t = c.template || {};
    return `<div class="insp-section tpl-form">
      <div class="insp-sub">Save as template${infoTip('Saved to My templates in this browser. Find it with <kbd>B</kbd>, the template search.')}</div>
      <label class="field"><span>Name</span><input data-tf="name" value="${esc(t.name || c.label || '')}" placeholder="e.g. GNS 430W"></label>
      <label class="field"><span>Maker</span><input data-tf="maker" value="${esc(t.maker || '')}" placeholder="e.g. Garmin"></label>
      <label class="field"><span>Version</span><input data-tf="version" value="${esc(t.version || '1.0')}"></label>
      <label class="field"><span>Notes</span><textarea data-tf="notes" rows="3" placeholder="Source: installation manual, document number and revision">${esc(templateNotes(c))}</textarea></label>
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
  const items = selItems();
  // the notes panel belongs to its box: it goes when the box is no longer what's selected
  if (tplNotesFor != null && (soleSel()?.t !== 'comp' || soleSel().id !== tplNotesFor || state.tool !== 'select')) closeNotes();
  if (!items.length || state.tool !== 'select') { el.hidden = true; inspSig = ''; return; }
  // mid-drag the panel holds still (attachments and the like are only settled on the drop)
  if (state.drag?.conn && !el.hidden && inspSig) { syncInspectorValues(); return; }
  el.hidden = false;
  const sig = selectionSig();
  if (sig === inspSig) { syncInspectorValues(); return; }
  inspSig = sig;
  let html = '';
  const cbSel = selectedCable(items);
  if (cbSel && items.length > 1 && items.every((it) => it.t === 'wire') && items.length === cableMembers(cbSel).length) {
    const n = cableMembers(cbSel).length;
    html = `<div class="insp-title">Cable <span class="muted">${n} conductor${n > 1 ? 's' : ''}</span>${infoTip('Click a single conductor to change its color or label. Drag along the cable to add a route point.')}</div>
      ${cableFields(cbSel)}
      <div class="insp-actions"><button data-act="add-cond">Add conductor</button><button data-act="delete" class="danger">Delete cable</button></div>`;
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
      const pk = r.kind === 'box' ? boxPicks() : null;
      // the part's name is its {part} variable: drag it into the label
      // a templated box's title says what kind of part it is; the template's name goes below it
      const title = tp ? `<span>Templated black box (LRU)</span>${TIP_SLOT}`
        : `${varTitle('part', r.name)}${TIP_SLOT}<span class="seq">${(r.kind === 'box' ? ['B', 'B'] : [...c.seq]).map(kbd).join('')}</span>`;
      const params = partParams(c).map((p) => (p.type === 'select' ? selectField(p, c[p.key])
        : stepField(p.title, p.key, `param:${p.key}`, c[p.key] ?? '', `e.g. ${p.from}`, p.unit))).join('');
      const tip = r.kind === 'box' ? infoTip('Hover either side of the box and click <b>+</b> (or press <kbd>+</kbd>) to add one pin: it\'s picked, and its number opens for typing. <kbd>Tab</kbd> switches between its number and function, <kbd>Enter</kbd> keeps it, <kbd>Ctrl</kbd><kbd>Enter</kbd> keeps it and adds the next one below, and <kbd>Esc</kbd> stops (a pin left with no number and no function goes). A pin with no number and no function is a space.<br><br>Hover a pin and click its red <b>−</b> to remove it: a templated LRU\'s pin is marked unused instead (it moves to the <i>Unused</i> group). Drag a pin\'s leader to move it, in or out of connectors. With pins picked, the arrow keys move the pins instead of the box.') : '';
      if (pk && pk.comp === c) html = boxPickHtml(c, pk.pins);
      else html = `<div class="insp-title">${title.replace(TIP_SLOT, tip)}</div>${tp ? templateKindHtml(c) : ''}
        ${labelField('label', 'Label', c.label, 'comp', c, `e.g. ${r.kind === 'box' ? 'GTN 750' : 'SW1'}`, labelPosButton(c))}
        ${params}
        ${jointsHtml(c)}
        ${r.kind === 'box' ? boxPinsHtml(c) + boxTemplateHtml(c) : ''}
        <div class="insp-actions">${rot ? '<button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button>' : ''}<button data-act="delete" class="danger">Delete</button></div>`;
    } else if (it.t === 'wire') {
      const w = getWire(it.id);
      if (!w) { el.hidden = true; return; }
      const cb = w.cable != null ? getCable(w.cable) : null;
      const n = cb ? cableMembers(cb).length : 0;
      const solo = cb && n === 1; // a shielded wire: still just a wire, with a shield
      const tip = cb ? '' : infoTip('Drag a segment to bend it. Double-click a bend point to remove it. Drag the label along the wire. Drag an end (when selected) to reconnect it.');
      html = `<div class="insp-title">${solo ? 'Shielded wire' : cb ? `Conductor ${w.ci + 1} <span class="muted">of ${n}</span>` : 'Wire'}${tip}</div>
        ${labelField('wlabel', 'Label', w.label, 'wire', w, 'e.g. 22 AWG WHT/BLU', wireLabelButtons(w))}
        ${stepField('Gauge', 'gauge', 'wgauge', w.gauge || '', cb && !solo ? (cb.gauge ? `${cb.gauge} (cable)` : 'as the cable') : 'e.g. 22', 'AWG')}
        <div class="field">${varTitle('color')}<div class="sw-grid">${swatches(w.color, 'icolor')}</div></div>
        <div class="field"><span>Tracer</span><div class="sw-grid">${swatches(w.tracer, 'itracer')}</div></div>
        ${solo || !cb ? shieldField(!!cb) : ''}
        ${cb && !solo ? `<div class="insp-section">${cableFields(cb)}<button class="link" data-act="select-cable">Select whole cable</button></div>` : ''}
        <div class="insp-actions">${cb && !solo ? '<button data-act="add-cond">Add conductor</button>' : ''}<button data-act="delete" class="danger">${cb && !solo ? 'Delete conductor' : 'Delete'}</button></div>`;
    } else if (it.t === 'tp' || it.t === 'cp') {
      el.hidden = true; inspSig = ''; return; // nodes have no panel: double-click one to remove it
    } else if (it.t === 'bpin') {
      const c = getComp(it.id);
      const p = c?.pins.find((p) => p.id === it.pin);
      if (!p) { el.hidden = true; return; }
      html = `<div class="insp-title">Connection point${infoTip('<kbd>↑</kbd><kbd>↓</kbd> move the pin up and down the box, in and out of connectors; <kbd>←</kbd><kbd>→</kbd> take it to that side. <b>Wire color</b> is the harness color: a wire drawn from this pin takes it.')}</div>
        <label class="field"><span>Pin</span><input data-bind="pinlabel" value="${esc(p.label)}" placeholder="e.g. J1-12"></label>
        <label class="field"><span>Function</span><input data-bind="pinfunc" value="${esc(p.func)}" placeholder="e.g. 28V PWR"></label>
        <label class="field"><span>Wire color</span><input data-bind="pincolor" value="${esc(p.color || '')}" placeholder="e.g. WHT/BLU"></label>
        ${pinDirField([p])}`;
    }
  }
  // Rebuilding replaces every field, so a field being typed in or stepped keeps its focus and caret
  // (otherwise the next arrow key would go to the canvas and move the selection).
  const a = document.activeElement;
  const keep = el.contains(a) && a.matches('input[data-bind]') ? { bind: a.dataset.bind, s: a.selectionStart, e: a.selectionEnd } : null;
  el.innerHTML = html;
  if (tipFor && !tipFor.isConnected) hideTip();
  // a group just made with Ctrl+G: its name is ready to type
  if (state.focusGroup) {
    const f = el.querySelector(`input[data-gname="${CSS.escape(state.focusGroup)}"]`);
    state.focusGroup = null;
    if (f) { f.focus(); f.select(); }
  }
  placeNotes();
  const again = keep && el.querySelector(`input[data-bind="${CSS.escape(keep.bind)}"]`);
  if (again) {
    const snap = inspSnap; // refocusing must not restart the field's undo step
    again.focus(); again.setSelectionRange(keep.s, keep.e);
    inspSnap = snap;
  }
}
// The value an inspector field (data-bind) edits on the selection: { get, set }, or null.
function bound(input) {
  const items = selItems(), it = items[0];
  if (!it) return null;
  const b = input.dataset.bind;
  if (b === 'label') { const c = getComp(it.id); return c && { get: () => c.label, set: (v) => { c.label = v; } }; }
  if (b === 'wlabel') { const w = getWire(it.id); return w && { get: () => w.label, set: (v) => { w.label = v; } }; }
  if (b === 'cblabel') { const cb = selectedCable([it]); return cb && { get: () => cb.label, set: (v) => { cb.label = v; } }; }
  // a gauge takes any AWG size typed (22, 4/0, 0000...); emptied, it goes back to none (or the cable's)
  const gaugeOf = (o) => o && { get: () => o.gauge || '', set: (v) => { const g = parseGauge(v); if (g) o.gauge = g; else if (!v.trim()) delete o.gauge; } };
  if (b === 'wgauge') return gaugeOf(getWire(it.id));
  if (b === 'cbgauge') return gaugeOf(selectedCable(items));
  if (b.startsWith('param:')) {
    const c = getComp(it.id), key = b.slice(6);
    return c && { get: () => (c[key] != null ? String(c[key]) : ''), set: (v) => { const n = parseFloat(v); if (n > 0) c[key] = n; else if (!v.trim()) delete c[key]; } };
  }
  // a box pin's text fields: its number, its function, and the harness wire color that lands on it.
  // They edit the one selected pin, or the picked pins: number and function only for a single pin;
  // the wire color for all of them (it shows empty when they differ)
  const key = { pinlabel: 'label', pinfunc: 'func', pincolor: 'color' }[b];
  if (!key) return null;
  const c = getComp(it.id), pk = boxPicks();
  const ids = it.t === 'bpin' ? [it.pin] : pk && pk.comp === c ? pk.pins : [];
  const pins = c?.pins?.filter((p) => ids.includes(p.id)) || [];
  if (!pins.length || (key !== 'color' && pins.length > 1)) return null;
  return {
    get: () => (pins.every((p) => (p[key] || '') === (pins[0][key] || '')) ? pins[0][key] || '' : ''),
    set: (v) => { for (const p of pins) { if (key === 'color' && !v.trim()) delete p.color; else p[key] = v; } },
  };
}
function syncInspectorValues() {
  document.querySelectorAll('#inspector [data-bind]').forEach((inp) => {
    if (inp === document.activeElement) return;
    const b = bound(inp);
    if (!b) return;
    if (inp.classList.contains('tok-field')) renderTokField(inp, b.get());
    else inp.value = b.get() || '';
  });
  // a connector's or group's name, renamed on the canvas
  const box = getComp(selItems()[0]?.id);
  document.querySelectorAll('#inspector [data-cname], #inspector [data-gname]').forEach((inp) => {
    if (inp === document.activeElement || !box) return;
    const g = inp.dataset.cname ? boxConn(box, inp.dataset.cname) : boxGroup(box, inp.dataset.gname);
    if (g) inp.value = g.name;
  });
  const items = selItems(), it = items[0];
  if (it?.t === 'wire') {
    const w = getWire(it.id);
    document.querySelectorAll('#inspector [data-icolor]').forEach((s) => s.classList.toggle('on', (s.dataset.icolor || null) === w?.color));
    document.querySelectorAll('#inspector [data-itracer]').forEach((s) => s.classList.toggle('on', (s.dataset.itracer || null) === w?.tracer));
  }
  const cb = selectedCable(items);
  if (cb) document.querySelectorAll('#inspector [data-ccolor]').forEach((s) => s.classList.toggle('on', s.dataset.ccolor === (cb.color || 'WHT')));
}
// Redraw a chip field from its label (only when something changed, so a drag in progress survives).
function renderTokField(f, raw) {
  const o = labelOwner(f.dataset.bind);
  const html = tokHtml(raw, o.kind, o.obj);
  if (f._html !== html) { f.innerHTML = html; f._html = html; }
}
// Store a chip field's contents as its label, as one undo step.
function commitTokField(f) {
  const b = bound(f);
  if (!b) return;
  const v = tokValue(f).replace(/ {2,}/g, ' ').trim(), snap = snapshot();
  if (v === (b.get() || '')) { renderTokField(f, v); return; }
  b.set(v);
  pushUndo(snap);
  f._html = null;
  renderTokField(f, v);
  touch();
}
function caretRangeAt(x, y) {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const p = document.caretPositionFromPoint?.(x, y);
  if (!p) return null;
  const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r;
}
// Step a number field up or down: a gauge through the AWG sizes, a part value through its steps.
function stepBound(bind, dir) {
  const items = selItems(), it = items[0];
  if (!it) return;
  change(() => {
    if (bind === 'wgauge') { const w = getWire(it.id); if (w) w.gauge = stepGauge(w.gauge || wireGauge(w), dir); }
    else if (bind === 'cbgauge') { const cb = selectedCable(items); if (cb) cb.gauge = stepGauge(cb.gauge, dir); }
    else if (bind.startsWith('param:')) {
      const c = getComp(it.id), p = c && partParams(c).find((q) => q.key === bind.slice(6));
      if (p) c[p.key] = stepNumber(c[p.key], dir, p.steps, p.from);
    }
  });
}

// What the inspector's buttons do, by their data-act. Each gets the selection
// ({ items, it: the first item }) and the button.
const tplField = (k) => $(`#inspector [data-tf="${k}"]`);
const INSPECTOR_ACTIONS = {
  'select-cable'({ it }) { const cb = selectedCable([it]); if (cb) { selectCable(cb); emit(); invalidate(); } },
  'shield-toggle'({ items, it }) {
    // a cable (or shielded wire) switches its shield; a plain wire becomes a shielded one
    const cb = selectedCable(items), w = it.t === 'wire' ? getWire(it.id) : null;
    if (!cb && !w) return;
    change(() => {
      if (cb) setShield(cb, !cb.shield); else wireToCable(w);
      cleanupNodes();
    });
    state.canvas.focus();
  },
  'add-cond'({ items }) { const cb = selectedCable(items); if (cb) startAddConductor(cb); },
  autolabel(_, b) {
    // the generated label goes in as variables: into an empty label, or after what's there
    const f = $(`#inspector .tok-field[data-bind="${b.dataset.for}"]`), bd = f && bound(f), o = f && labelOwner(f.dataset.bind);
    if (!bd || !o.obj) return;
    const auto = autoLabel(o.kind, o.obj), cur = (bd.get() || '').trim();
    if (cur.includes(auto)) return;
    change(() => bd.set(cur ? `${cur} ${auto}` : auto));
    f._html = null;
    renderTokField(f, bd.get());
  },
  // a wire's or cable's label: turn it over, or move it round top (1, the default) -> centre (0) -> bottom (-1)
  'wl-flip'({ it }) { flipLabel(getWire(it.id)); },
  'cl-flip'({ items }) { flipLabel(selectedCable(items)); },
  'wl-side'({ it }) { cycleLabelSide(getWire(it.id)); },
  'cl-side'({ items }) { cycleLabelSide(selectedCable(items)); },
  labelpos({ it }) {
    const c = getComp(it.id);
    if (c) change(() => { c.labelPos = LABEL_SIDES[(LABEL_SIDES.indexOf(labelSide(c)) + 1) % 4]; });
  },
  detach({ it }) {
    const c = getComp(it.id);
    if (!c) return;
    const snap = snapshot();
    if (detachComp(c)) { pushUndo(snap); touch(); } else flash();
  },
  'p-group'() { groupPicked(); },
  'p-conn'() { connectPicked(); },
  'p-ungroup'() { ungroupPicked(); },
  'p-side'() {
    // each picked pin to the side it isn't on
    const pk = boxPicks();
    if (!pk) return;
    const snap = snapshot();
    const on = (side) => pk.comp.pins.filter((p) => pk.pins.includes(p.id) && p.side === side).map((p) => p.id);
    const left = on('L'), right = on('R');
    const a = left.length ? sidePinsTo(pk.comp, left, 'R') : false;
    const b = right.length ? sidePinsTo(pk.comp, right, 'L') : false;
    if (a || b) { pushUndo(snap); touch(); } else flash();
    state.canvas.focus();
  },
  // back to the LRU's own panel, or every one of its pins
  'pick-none'() { state.pick = null; emit(); invalidate(); state.canvas.focus(); },
  'pick-all'({ it }) { const c = getComp(it.id); if (c) pickPins(c, ['L', 'R'].flatMap((s) => sidePins(c, s)).map((p) => p.id)); state.canvas.focus(); },
  'tpl-open'({ it }) { tplForm = it.id; tplSavedFor = null; refreshInspector(); tplField('name')?.select(); },
  'tpl-cancel'() { tplForm = null; refreshInspector(); state.canvas.focus(); },
  'tpl-import'() { $('#tpl-input').click(); },
  'tpl-notes'({ it }) {
    if (tplNotesFor === it.id) { state.canvas.focus(); closeNotes(); return; }
    const c = getComp(it.id);
    if (c?.template) openNotes(c);
  },
  'tpl-save'({ it }) {
    const c = getComp(it.id);
    const val = (k) => tplField(k)?.value.trim() || '';
    if (!c || !val('name')) { tplField('name')?.focus(); return; }
    let t;
    try { t = templateFromBox(c, { name: val('name'), maker: val('maker'), version: val('version') || '1.0', notes: val('notes') }); } catch (err) { alert(err.message); return; }
    if (saveMine(t)) { tplForm = null; tplSavedFor = c.id; refreshInspector(); state.canvas.focus(); }
  },
  rotate() { rotateSel(1); },
  mirror() { mirrorSel(); },
  // the panel's Delete button deletes what the panel is for (the box), whatever pins are picked
  delete() { state.pick = null; deleteSelection(); },
};
function flipLabel(o) { if (o) change(() => { o.labelFlip = !o.labelFlip; }); }
function cycleLabelSide(o) { if (o) change(() => { o.labelSide = o.labelSide === 0 ? -1 : o.labelSide === -1 ? 1 : 0; }); }
// Buttons that carry their value in a data attribute instead of a data-act.
function inspectorValueButton({ items, it }, b) {
  const d = b.dataset;
  if (d.stepBind) { stepBound(d.stepBind, Number(d.dir)); return; }
  if ('pdir' in d) {
    // the picked pins, or the one selected pin
    const c = getComp(it.id), pk = boxPicks();
    const ids = it.t === 'bpin' ? [it.pin] : pk && pk.comp === c ? pk.pins : [];
    const pins = c?.pins?.filter((p) => ids.includes(p.id)) || [];
    if (!pins.length) return;
    change(() => { for (const p of pins) { if (d.pdir) p.dir = d.pdir; else delete p.dir; } });
    state.canvas.focus();
    return;
  }
  if (d.cremove || d.gremove) {
    // a connector (only on an LRU built from scratch) or a group goes; its pins stay
    const c = getComp(it.id);
    if (c && !(d.cremove && c.template)) change(() => { if (d.cremove) removeConn(c, d.cremove); else removeGroup(c, d.gremove); });
    state.canvas.focus();
    return;
  }
  if (d.cpick || d.gpick) {
    // pick the whole connector's (or group's) pins, hidden ones included
    const c = getComp(it.id);
    if (c) pickPins(c, memberPins(c, d.cpick ? 'conn' : 'group', d.cpick || d.gpick));
    state.canvas.focus();
    return;
  }
  if ('ccolor' in d) { const cb = selectedCable(items); if (cb) change(() => { cb.color = d.ccolor; }); return; }
  if ('icolor' in d || 'itracer' in d) {
    const w = getWire(it.id);
    if (!w) return;
    // the wire tool takes the color picked last, for the next wire drawn
    change(() => {
      if ('icolor' in d) { w.color = d.icolor || null; state.wireColor = w.color; }
      else { w.tracer = d.itracer || null; state.wireTracer = w.tracer; }
    });
  }
}
function bindInspector() {
  const el = $('#inspector');
  // ---- variable chips: drag to move, drag out or double-click to remove; titles drag in ----
  let dragTok = null; // the chip being dragged, its field, and where it was dropped
  el.addEventListener('dragstart', (e) => {
    const chip = e.target.closest?.('.tok'), title = e.target.closest?.('.var-title');
    const name = chip?.dataset.tok || title?.dataset.var;
    if (!name) return;
    e.dataTransfer.setData(VAR_MIME, name);
    e.dataTransfer.setData('text/plain', `{${name}}`);
    e.dataTransfer.effectAllowed = chip ? 'move' : 'copy';
    dragTok = chip ? { chip, field: chip.closest('.tok-field'), into: null } : null;
  });
  el.addEventListener('dragover', (e) => {
    const f = e.target.closest?.('.tok-field');
    if (!f || !e.dataTransfer.types.includes(VAR_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = dragTok ? 'move' : 'copy';
  });
  el.addEventListener('drop', (e) => {
    const f = e.target.closest?.('.tok-field');
    const name = f && e.dataTransfer.getData(VAR_MIME);
    if (!name) return;
    e.preventDefault();
    const o = labelOwner(f.dataset.bind);
    if (varValue(name, o.kind, o.obj) === undefined) { flash(); return; } // not a variable this thing has
    const chip = document.createElement('span');
    chip.dataset.tok = name;
    const r = caretRangeAt(e.clientX, e.clientY);
    if (r && f.contains(r.startContainer)) r.insertNode(chip); else f.appendChild(chip);
    if (dragTok) { dragTok.into = f; if (dragTok.field === f) dragTok.chip.remove(); }
    // a dropped variable keeps a space between it and whatever is either side
    const near = (n, dir) => { while (n && n.nodeType === 3 && !n.textContent) n = n[dir]; return n; };
    const prev = near(chip.previousSibling, 'previousSibling'), next = near(chip.nextSibling, 'nextSibling');
    if (prev && !(prev.nodeType === 3 && /\s$/.test(prev.textContent))) chip.before(' ');
    if (next && !(next.nodeType === 3 && /^\s/.test(next.textContent))) chip.after(' ');
    commitTokField(f);
  });
  el.addEventListener('dragend', () => {
    const d = dragTok;
    dragTok = null;
    // dropped outside its field (anywhere but another label field, or into another one): it leaves this one
    if (d && d.into !== d.field && d.chip.isConnected) { d.chip.remove(); commitTokField(d.field); }
  });
  el.addEventListener('dblclick', (e) => {
    const chip = e.target.closest?.('.tok');
    if (!chip) return;
    const f = chip.closest('.tok-field');
    chip.remove();
    commitTokField(f);
  });
  el.addEventListener('paste', (e) => {
    if (!e.target.closest?.('.tok-field')) return;
    e.preventDefault(); // plain text only
    document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/[\r\n]+/g, ' '));
  });
  // typing in a field is one undo step, from focus to blur
  const named = (t) => t.dataset.bind || t.dataset.gname || t.dataset.cname;
  el.addEventListener('focusin', (e) => { if (named(e.target)) inspSnap = snapshot(); });
  el.addEventListener('focusout', (e) => {
    if (!named(e.target) || inspSnap == null) return;
    pushUndoIfChanged(inspSnap);
    inspSnap = null;
  });
  el.addEventListener('input', (e) => {
    if (e.target.dataset.gname || e.target.dataset.cname) {
      const c = getComp(selItems()[0]?.id), d = e.target.dataset;
      const g = c && (d.gname ? boxGroup(c, d.gname) : boxConn(c, d.cname));
      if (g) { g.name = e.target.value; touch(); }
      return;
    }
    const b = e.target.dataset.bind && bound(e.target);
    if (!b) return;
    if (e.target.classList.contains('tok-field')) {
      const f = e.target, v = tokValue(f);
      b.set(v);
      // a {variable} typed out in full becomes a chip (the caret goes to the end)
      const o = labelOwner(f.dataset.bind);
      if ([...v.matchAll(/\{(\w+)\}/g)].some((m) => varValue(m[1], o.kind, o.obj) !== undefined) && [...f.childNodes].some((n) => n.nodeType === 3 && /\{\w+\}/.test(n.textContent))) {
        f._html = null; renderTokField(f, v);
        const r = document.createRange(); r.selectNodeContents(f); r.collapse(false);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      }
    } else b.set(e.target.value);
    touch();
  });
  el.addEventListener('change', (e) => {
    if (e.target.dataset.pselect) {
      const c = getComp(selItems()[0]?.id), key = e.target.dataset.pselect, v = e.target.value;
      if (c) change(() => { if (v) c[key] = v; else delete c[key]; });
      return;
    }
    if (e.target.dataset.ghide) {
      const c = getComp(selItems()[0]?.id), g = c && boxGroup(c, e.target.dataset.ghide);
      if (g) change(() => { g.hidden = e.target.checked; });
      state.canvas.focus();
      return;
    }
    if ('hideunused' in e.target.dataset) {
      const c = getComp(selItems()[0]?.id);
      if (c) change(() => { c.hideUnused = e.target.checked; });
      state.canvas.focus();
      return;
    }
  });
  el.addEventListener('keydown', (e) => {
    if (e.target.dataset.tf && e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); $('#inspector [data-act="tpl-save"]')?.click(); e.stopPropagation(); return; }
    if (e.target.dataset.tf && e.key === 'Escape') { $('#inspector [data-act="tpl-cancel"]')?.click(); e.stopPropagation(); return; }
    const stepper = e.target.closest?.('.step-field') && e.target.dataset.bind;
    if (stepper && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); e.stopPropagation();
      stepBound(stepper, e.key === 'ArrowUp' ? 1 : -1);
      e.target.value = bound(e.target)?.get() || '';
      return;
    }
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.target.blur(); state.canvas.focus(); }
    e.stopPropagation();
  });
  // The mouse wheel over a number field steps it like its arrows: up a size wheeling up. A touchpad's
  // small deltas add up, so one swipe doesn't race through every size.
  let wheelSum = 0;
  el.addEventListener('wheel', (e) => {
    const input = e.target.closest('.step-field')?.querySelector('input[data-bind]');
    if (!input) return;
    e.preventDefault();
    wheelSum += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    if (Math.abs(wheelSum) < 40) return;
    const dir = wheelSum < 0 ? 1 : -1;
    wheelSum = 0;
    stepBound(input.dataset.bind, dir);
    const now = el.querySelector(`input[data-bind="${CSS.escape(input.dataset.bind)}"]`);
    if (now) now.value = bound(now)?.get() || '';
  }, { passive: false });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const items = selItems(), sel = { items, it: items[0] };
    const act = INSPECTOR_ACTIONS[b.dataset.act];
    if (act) act(sel, b); else inspectorValueButton(sel, b);
  });
}

// ---------- top bar ----------
const safeName = () => (state.fileName || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_');
// Unsaved work is only thrown away once the user agrees.
const okToDiscard = (question) => !(state.doc.comps.length && state.dirty) || confirm(question);
// Show a document (new, opened or a demo) in place of the current one.
function openDocument(doc, name) {
  closeEditor();
  loadDoc(doc, name);
  fitView();
}
const actions = {
  new() {
    if (okToDiscard('Discard the current diagram and start a new one?')) openDocument(newDoc(), 'Untitled');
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
  try { demoList = (await fetchJson(`${DEMO_DIR}index.json`)).demos || []; } catch { demoList = []; }
  return demoList;
}
async function openDemo(d) {
  if (!okToDiscard(`Open the "${d.title}" demo? Unsaved changes to the current drawing will be lost.`)) return;
  try {
    openDocument(await fetchJson(DEMO_DIR + d.file), d.title);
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
      openDocument(JSON.parse(await f.text()), f.name.replace(/\.wireable\.json$|\.json$/i, ''));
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
      <div class="help-row"><span class="seq">inspector</span><span>Shielded chip shields a wire or cable; Add conductor routes one more out of a cable</span></div>
      <div class="help-row"><span class="seq">drag any of a selection</span><span>Move the whole selection (beats a node's or wire's own drag)</span></div>
      <div class="help-row"><span class="seq">drag a wire</span><span>Pull out a bend point</span></div>
      <div class="help-row"><span class="seq">drag a cable</span><span>Pull out a route point</span></div>
      <div class="help-row"><span class="seq">drag a selected wire's end</span><span>Reconnect that end</span></div>
      <div class="help-row"><span class="seq">pin on pin</span><span>Attach parts with no wire; they move together</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}+drag · ${kbd('Ctrl')}+arrows</span><span>Move just the selection, off everything: attached parts stay, wire and cable ends stay behind, loose</span></div>
      <div class="help-row"><span class="seq">${kbd('Shift')}+drag · ${kbd('Shift')}+arrows</span><span>Move just the selection, leaving a new wire on each visible pin with none (its far end loose where the pin was)</span></div>
      <div class="help-row"><span class="seq">select a wire, ${kbd('W')}</span><span>New wires copy its color</span></div>
      <div class="help-row"><span class="seq">wire onto a wire</span><span>Splice: joins it there (drag the splice to move that point)</span></div>
      <div class="help-row"><span class="seq">${kbd('B')}</span><span>LRU from a template: search repo and My templates</span></div>
      <div class="help-row"><span class="seq">${kbd('B')}${kbd('B')}</span><span>Plain black box, to build an LRU from scratch (press B twice quickly)</span></div>
      <div class="help-row"><span class="seq">box selected</span><span>Click a side's <b>+</b> or press ${kbd('+')} to add one pin; drag a leader to reorder</span></div>
      <div class="help-row"><span class="seq">red − on a pin · ${kbd('Del')}</span><span>Remove the pin (or the picked pins); on a templated LRU it is marked unused instead</span></div>
      <div class="help-row"><span class="seq">typing a new pin</span><span>${kbd('Tab')} number / function · ${kbd('Enter')} keep · ${kbd('Ctrl')}${kbd('Enter')} keep and add the next · ${kbd('Esc')} stop</span></div>
      <div class="help-row"><span class="seq">click / box-select leaders</span><span>Pick a box's pins: ${kbd('Ctrl')}-click toggles one, ${kbd('Shift')}-click picks the run from the last picked pin</span></div>
      <div class="help-row"><span class="seq">click a connector's or group's name</span><span>Pick all its pins, on both sides, hidden ones too</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('G')}</span><span>Make the picked pins a group (${kbd('Shift')} takes them out)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('J')}</span><span>Make the picked pins a connector</span></div>
      <div class="help-row"><span class="seq">drag a group's name</span><span>Move the group (box selected)</span></div>
      <div class="help-row"><span class="seq">${kbd('←')}${kbd('→')} on picked pins</span><span>Other side, keeping the connector (splits it)</span></div>
      <div class="help-row"><span class="seq">drag ↓</span><span>Select what's fully inside, plus bend points</span></div>
      <div class="help-row"><span class="seq">drag ↑</span><span>Select anything the box touches (dashed)</span></div>
      <div class="help-row"><span class="seq">double-click</span><span>Edit a label, or remove a bend point</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}-click · ${kbd('Shift')}-click</span><span>Toggle one item in the selection · add it to the selection</span></div>
      <div class="help-row"><span class="seq">right-click</span><span>Cancel or finish what you are doing; with nothing going on, clear the selection</span></div>
      <div class="help-row"><span class="seq">${kbd('Enter')}</span><span>Edit label of selection (picked pins: their text; ${kbd('Ctrl')}${kbd('Enter')} goes to the next)</span></div>
      <div class="help-row"><span class="seq">${kbd('Tab')} ${kbd('Shift')}${kbd('Tab')}</span><span>Rotate / mirror</span></div>
      <div class="help-row"><span class="seq">${kbd('←')}${kbd('→')}${kbd('↑')}${kbd('↓')}</span><span>Nudge selection (box pins picked: move the pins)</span></div>
      <div class="help-row"><span class="seq">${kbd('Del')}</span><span>Delete selection (picked pins first)</span></div>
      <div class="help-row"><span class="seq">${kbd('Esc')}</span><span>Cancel / back to select (picked pins: clear them first)</span></div>
      <div class="help-row"><span class="seq">wheel</span><span>Zoom at cursor</span></div>
      <div class="help-row"><span class="seq">middle-drag · ${kbd('Space')}+drag</span><span>Pan</span></div>
      <div class="help-row"><span class="seq">${kbd('Home')}</span><span>Fit diagram to view</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('Z')} / ${kbd('Ctrl')}${kbd('Y')}</span><span>Undo / redo</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('S')} / ${kbd('Ctrl')}${kbd('O')}</span><span>Save / open file</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('A')}</span><span>Select all</span></div>
    </div></section>`;
}

// ---------- template search panel (B) ----------
// `opened`: when the panel last opened, for B B (a second B straight away picks up a plain box).
const tplUI = { q: '', i: 0, results: [], opened: 0, fresh: false };
const BB_MS = 600;
function openTemplatePanel() {
  closeEditor();
  const p = $('#tpl-panel');
  tplUI.opened = performance.now();
  tplUI.fresh = true;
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
    <div class="tpl-head"><span class="keys"><kbd>B</kbd></span><input id="tpl-q" spellcheck="false" autocomplete="off" placeholder="Search templates: name, maker, model…"></div>
    <div class="tpl-cols"><span>Template</span><span>Maker</span><span>Version</span><span>Source</span><span></span></div>
    <div id="tpl-list"></div>
    <div class="tpl-foot"><span id="tpl-status" class="muted"></span><span class="spacer"></span><button data-act="plain" title="Build an LRU from scratch (press B twice)"><kbd>B</kbd><kbd>B</kbd> Plain black box</button><button data-act="import">Import template…</button></div>
  </div>`);
  document.body.insertAdjacentHTML('beforeend', '<input id="tpl-input" type="file" accept=".json,application/json" multiple hidden>');
  const p = $('#tpl-panel'), input = $('#tpl-q');
  input.addEventListener('input', () => { tplUI.fresh = false; tplUI.q = input.value; tplUI.i = 0; renderTemplateList(); });
  const plainBox = () => { closeTemplatePanel(); enterPlace('B'); };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    // B B: a second B straight after the one that opened the panel, before anything is typed
    if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && tplUI.fresh && performance.now() - tplUI.opened < BB_MS) {
      e.preventDefault(); plainBox(); return;
    }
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
    if (e.target.closest('[data-act="plain"]')) { plainBox(); return; }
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
  bindTips();
  bindNotes();
  subscribe(refresh);
  refresh();
}
