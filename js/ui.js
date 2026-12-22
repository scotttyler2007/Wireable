// DOM chrome: top bar, left toolbar, hotkey HUD, inspector, help overlay.

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- icons ----------
// The toolbar's part icons (REV-251) follow one set of rules, in CSS pixels at the icon's size:
// - every stroke is ICON_LW wide;
// - strokes are at least ICON_GAP apart where they don't meet (a loop's inside, a zigzag's legs, a
//   plate to its neighbour), checked by eye at 2.5 times: a part is drawn from its own symbol at the
//   size that fits it, times its ICON_ZOOM, so its body reads; long leads run off the icon's edges;
// - text is at least ICON_TEXT tall.
// An LRU, a plug and jack connector, a relay and a text label have their own simple drawings, made to
// the same rules (REV-245, REV-248): the relay's own symbol is too tall to show its coil clearly.
const ICON_LW = 1.6, ICON_GAP = 2, ICON_TEXT = 9;
const ICON_ZOOM = { P: 1.15, C: 1.35, S: 1.1, H: 1.3, M: 1.3, R: 1.85, F: 1.25, L: 2.3, D: 1.5, T: 1.9 };
function iconCanvas(size) {
  const cv = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  cv.width = size * dpr; cv.height = size * dpr;
  cv.style.width = cv.style.height = `${size}px`;
  return [cv, cv.getContext('2d'), dpr];
}
function symbolIcon(seq, size = 34) {
  const r = resolveSeq(seq);
  if (r.params?.mate) return mateIcon(size);
  if (r.kind === 'box') return lruIcon(size);
  if (r.kind === 'text') return textIcon(size);
  if (seq === 'K') return relayIcon(size);
  const sym = buildSymbol(r.kind, r.params);
  const b = sym.bounds, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const sc = Math.min((size - 8) / bw, (size - 8) / bh, 10) * (ICON_ZOOM[seq] || 1);
  const [cv, ctx, dpr] = iconCanvas(size);
  ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (size / 2 - (b.x0 + bw / 2) * sc), dpr * (size / 2 - (b.y0 + bh / 2) * sc));
  ctx.lineWidth = ICON_LW / sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = ctx.fillStyle = COLORS.ink;
  sym.under?.(ctx);
  sym.draw(ctx);
  if (sym.glyphs) drawGlyphs(ctx, { ...sym, glyphs: sym.glyphs.map((g) => ({ ...g, size: Math.max(g.size, ICON_TEXT / sc) })) }, 0, false, sc);
  return cv;
}
// a relay: its coil (a box with a slash) linked by a dashed line to a switch blade
function relayIcon(size) {
  const [cv, ctx, dpr] = iconCanvas(size);
  ctx.setTransform(dpr * size / 34, 0, 0, dpr * size / 34, 0, 0);
  ctx.lineWidth = ICON_LW; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.ink;
  ctx.beginPath();
  ctx.rect(11.5, 20, 11, 8); ctx.moveTo(11.5, 28); ctx.lineTo(22.5, 20); // the coil
  ctx.moveTo(3, 24); ctx.lineTo(11.5, 24); ctx.moveTo(22.5, 24); ctx.lineTo(31, 24); // its leads
  ctx.moveTo(3, 12); ctx.lineTo(11, 12); ctx.lineTo(22, 6.5); // common lead and blade
  ctx.moveTo(25, 12); ctx.lineTo(31, 12); // the contact
  ctx.stroke();
  ctx.setLineDash([2, 2.2]);
  ctx.beginPath(); ctx.moveTo(17, 19); ctx.lineTo(17, 10.5); ctx.stroke(); // the link
  return cv;
}
// a text label: the word, bold, at a size that reads
function textIcon(size) {
  const [cv, ctx, dpr] = iconCanvas(size);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.max(ICON_TEXT, Math.round(size * 0.3))}px ${FF}`;
  ctx.fillText('Text', size / 2, size / 2 + 0.5);
  return cv;
}
// the plug and jack connector (REV-245): the plug (rounded outer corners) and the jack (square) side
// by side, three wires out of each, after the reference sketch
function mateIcon(size) {
  const [cv, ctx, dpr] = iconCanvas(size);
  ctx.setTransform(dpr * size / 34, 0, 0, dpr * size / 34, 0, 0);
  ctx.lineWidth = ICON_LW; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.ink;
  const x0 = 10.5, xm = 17, x1 = 23.5, y0 = 9.5, y1 = 24.5, rr = 4;
  ctx.beginPath();
  ctx.moveTo(xm, y0); ctx.lineTo(x0 + rr, y0); ctx.arcTo(x0, y0, x0, y0 + rr, rr); ctx.lineTo(x0, y1 - rr); ctx.arcTo(x0, y1, x0 + rr, y1, rr);
  ctx.lineTo(x1, y1); ctx.lineTo(x1, y0); ctx.closePath();
  ctx.moveTo(xm, y0); ctx.lineTo(xm, y1);
  for (const y of [13, 17, 21]) { ctx.moveTo(3.5, y); ctx.lineTo(x0, y); ctx.moveTo(x1, y); ctx.lineTo(30.5, y); }
  ctx.stroke();
  return cv;
}
// an LRU (REV-248): a body with a connector on each side (rounded outer corners), three wires out of
// each, after the reference sketch; the wires spaced to clear ICON_GAP
function lruIcon(size) {
  const [cv, ctx, dpr] = iconCanvas(size);
  ctx.setTransform(dpr * size / 34, 0, 0, dpr * size / 34, 0, 0);
  ctx.lineWidth = ICON_LW; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.ink;
  const step = ICON_LW + ICON_GAP + 0.2; // wire to wire
  const bx0 = 11.5, bx1 = 22.5, by0 = 17 - step - 3.6, by1 = 17 + step + 3.6, cw = 2.6, cy0 = 17 - step - 2, cy1 = 17 + step + 2, rr = 1.6;
  ctx.beginPath();
  ctx.rect(bx0, by0, bx1 - bx0, by1 - by0);
  ctx.moveTo(bx0, cy0); ctx.lineTo(bx0 - cw + rr, cy0); ctx.arcTo(bx0 - cw, cy0, bx0 - cw, cy0 + rr, rr);
  ctx.lineTo(bx0 - cw, cy1 - rr); ctx.arcTo(bx0 - cw, cy1, bx0 - cw + rr, cy1, rr); ctx.lineTo(bx0, cy1);
  ctx.moveTo(bx1, cy0); ctx.lineTo(bx1 + cw - rr, cy0); ctx.arcTo(bx1 + cw, cy0, bx1 + cw, cy0 + rr, rr);
  ctx.lineTo(bx1 + cw, cy1 - rr); ctx.arcTo(bx1 + cw, cy1, bx1 + cw - rr, cy1, rr); ctx.lineTo(bx1, cy1);
  for (const y of [17 - step, 17, 17 + step]) { ctx.moveTo(3, y); ctx.lineTo(bx0 - cw, y); ctx.moveTo(bx1 + cw, y); ctx.lineTo(31, y); }
  ctx.stroke();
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
  const fam = state.tool === 'place' ? state.place.seq[0] : state.tool === 'search' ? 'B' : null;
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
// The first run of digit options after a sequence: consecutive digits that count the same thing
// ("2 poles", "3 poles", ...), as { lo, hi, i, j } (i and j index nextOptions), or null.
function digitRun(seq, opts = nextOptions(seq), from = 0) {
  const noun = (x) => (/^[0-9]+\s/.test(x.hint) ? rangeNoun(x.hint).toLowerCase().replace(/s$/, '') : null);
  for (let i = from; i < opts.length; i++) {
    if (!/^[0-9]$/.test(opts[i].key)) continue;
    let j = i;
    while (j + 1 < opts.length && /^[0-9]$/.test(opts[j + 1].key) && Number(opts[j + 1].key) === Number(opts[j].key) + 1
      && noun(opts[j + 1]) && noun(opts[j + 1]) === noun(opts[j])) j++;
    if (j > i) return { lo: Number(opts[i].key), hi: Number(opts[j].key), i, j, noun: rangeNoun(opts[j].hint) };
  }
  return null;
}
// An option that places the same thing as the sequence before it (S1 is S)
const placesSame = (seq, k) => { const a = resolveSeq(seq), b = resolveSeq(seq + k); return !!(a && b && a.kind === b.kind && JSON.stringify(a.params) === JSON.stringify(b.params)); };
// The options after a key sequence, as bar chips. The bar's row already shows what the sequence
// places, so an option that would place the same thing is left out; and a run of digit options
// becomes one chip, e.g. [2]–[9] Poles (its click picks the first). A run that has its stepper
// (countChips) isn't repeated here.
function optionChips(seq) {
  const opts = nextOptions(seq), out = [], counted = countLevels(seq).some((l) => l.prefix === seq);
  for (let i = 0; i < opts.length; i++) {
    const o = opts[i], run = /^[0-9]$/.test(o.key) ? digitRun(seq, opts, i) : null;
    if (run && run.i === i) { // a run of digits stays whole, even if one of them is the current default
      if (!counted) {
        const first = opts.slice(i, run.j + 1).find((x) => !placesSame(seq, x.key)) || o;
        out.push(`<button data-key="${esc(first.key)}">${kbd(o.key)}–${kbd(opts[run.j].key)}${esc(run.noun)}</button>`);
      }
      i = run.j;
    } else if (!placesSame(seq, o.key)) {
      out.push(`<button data-key="${esc(o.key)}">${kbd(o.key)}${esc(o.hint)}</button>`);
    }
  }
  return out;
}
// The counts a sequence offers (REV-427), one per digit step from the family's letters on, as
// [{ prefix, lo, hi, noun, d, typed }]: d is the digit typed at that step, or else the count the part
// has without it (the option that places the same: S is S1, one pole). A step with neither ends the
// list. A slide switch has two: S S, then its poles, then its throws.
function countLevels(seq) {
  const base = seq.replace(/[0-9]+$/, ''), typed = seq.slice(base.length), out = [];
  let cur = base;
  for (let i = 0; i < 4; i++) {
    const run = digitRun(cur);
    if (!run) break;
    let d = i < typed.length ? Number(typed[i]) : null;
    if (d == null) for (let k = run.lo; k <= run.hi; k++) if (placesSame(cur, k)) { d = k; break; }
    if (d == null || d < run.lo || d > run.hi) break;
    out.push({ prefix: cur, lo: run.lo, hi: run.hi, noun: run.noun, d, typed: i < typed.length });
    cur += d;
  }
  return out;
}
// Each count as a stepper, from the start (REV-427): its range and value, with − and + either side.
// Its chip shows the count the part has; a number key or the stepper changes it.
function countChips(seq) {
  return countLevels(seq).map((l, i) => stepper(`<button class="${l.typed ? 'on' : ''}" data-lset="${i}:${l.d}">${kbd(l.lo)}–${kbd(l.hi)}${esc(resolveSeq(l.prefix + l.d)?.hint || l.noun)}</button>`, l.d, l.lo, l.hi, `data-lstep="${i}" data-dir`));
}
// Set the i-th count of the part being placed (REV-427). The counts after it are kept when the new
// sequence still has them.
function setCountLevel(i, d) {
  const p = state.place, lv = countLevels(p.seq)[i];
  if (!lv || d < lv.lo || d > lv.hi) return;
  const rest = p.seq.slice(p.seq.replace(/[0-9]+$/, '').length).slice(i + 1);
  let seq = lv.prefix + d;
  if (rest && resolveSeq(seq + rest)) seq += rest;
  if (!resolveSeq(seq)) return;
  p.seq = seq; p.committed = false; emit(); invalidate();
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
  // note flags being placed (REV-148)
  if (state.flagPlace) { const n = noteNumbers().get(state.flagPlace.note)?.n ?? '?'; return { keys: ['A', 'N'], name: `Flags for note ${n}`, status: 'click to place a flag', hints: [['Enter', 'done'], ['Right-click', 'done']], esc: 'done' }; }
  // Duplicate's copies following the mouse (REV-128)
  if (state.dup) return { keys: ['Ctrl', 'D'], name: 'Duplicate', status: 'move the copies · click to place', hints: [['Right-click', 'cancel']], esc: 'cancel' };
  if (state.tool === 'place' && state.place.template) {
    const t = state.place.template;
    return { keys: ['B'], name: t.name, after: `<span class="ver">v${esc(t.version)}</span>`, status: 'click to place',
      hints: [['B', 'another template']], esc: 'cancel' };
  }
  if (state.tool === 'place') {
    const seq = state.place.seq, r = resolveSeq(seq), done = state.place.committed;
    const chips = [...countChips(seq), ...(done ? [] : optionChips(seq))];
    if (r?.kind === 'box' && !done) chips.push(`<button data-templates="1">${kbd('B')}From a template</button>`);
    // a plain black box is picked up with B; B again opens the template search (REV-150)
    return { keys: [...seq], name: r?.name, status: done ? 'placed · click for another' : '',
      chips, hints: r?.kind === 'box' ? [] : [['Tab', 'rotate'], [['Shift', 'Tab'], 'mirror']], esc: 'done' };
  }
  if (state.tool === 'wire') {
    const n = state.cableN, cd = state.cableDraft;
    let status;
    // what to do next, in a few words (REV-46); the keys are on the hints row
    if (!n) status = state.wire ? 'click to bend · click a connection to end' : 'click or drag from a point to start';
    else if (!cd || cd.starts.length < n) status = `conductor ${(cd?.starts.length || 0) + 1} of ${n} · click its start`;
    else if (!cd.ends.length && !cd.routeDone) status = 'click to route the cable';
    else status = `conductor ${cd.ends.length + 1} of ${n} · click its end`;
    // the row says what's being drawn; the chips are only the other choices
    const mc = `<button data-cn="${n || 2}" class="${n ? 'on' : ''}">${kbd('2')}–${kbd('9')}Multi Conductor</button>`;
    const rows = n
      ? [{ label: 'Colors', html: CABLE_COLORS.slice(0, n).map(([c, t], i) =>
        `<span class="cond"><span class="cond-sw" style="--c:${colorHex(c)};--t:${colorHex(t) || colorHex(c)}"></span>${i + 1}</span>`).join('')
        + `<span class="sep"></span>${shieldChip(state.cableShield, 'data-cshield="1"')}` }]
      : [{ label: 'Color', html: swatches(state.wireColor, 'wcolor') }, { label: 'Tracer', html: swatches(state.wireTracer, 'wtracer') }];
    // the style copied from the selected wire (REV-2) is a note on the bottom line, not a row of its own
    const copied = !n && copiedStyleText();
    return { keys: n ? ['W', String(n)] : ['W'], name: n ? `${n}-conductor cable` : 'Wire', status,
      chips: [n ? stepper(mc, n, 2, 9, 'data-cstep') : mc], rows,
      note: copied ? `Copied: ${copied}` : '', esc: state.wire || cd ? 'cancel' : 'done',
      hints: state.wire ? [['Enter', 'loose end']] : cd && !cd.ends.length && !cd.routeDone && cd.starts.length >= n ? [['Enter', 'place the ends']] : [] };
  }
  if (state.tool === 'conductor' && state.cond) {
    const cd = state.cond, cb = getCable(cd.cable);
    const where = cd.phase === 1 && !cd.end ? 'the nearer cable end' : `cable end ${cd.end}`;
    return { keys: [], name: `Add conductor${cb ? ` ${cableMembers(cb).length + 1}` : ''}`, after: `<span class="phase">${cd.phase === 1 ? 'first end' : 'second end'}</span>`,
      status: `from ${where} · click to bend · click a connection to end`,
      hints: [['Enter', 'leave this end loose']], esc: 'cancel' };
  }
  return null;
}
// The rest of the style copied from the selected wire (REV-2), as the wire bar says it.
function copiedStyleText() {
  const x = state.wireExtra || {}, out = [];
  if (x.gauge) out.push(`${x.gauge}ga`);
  if (x.label) out.push(`label ${x.label}`);
  if (x.labelSide === -1) out.push('label below'); else if (x.labelSide === 0) out.push('label on the wire');
  if (x.labelFlip) out.push('label turned over');
  if (x.shield) out.push('shielded');
  return out.join(' · ');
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
  // the template search is a page of the bar; it is built once, so its field keeps what's typed
  hud.classList.toggle('searching', tplUI.open);
  if (tplUI.open) {
    if (!$('#tpl-q')) hud.innerHTML = tplHudHtml();
    hud.classList.add('placing', 'has-back');
    fitInspector();
    return;
  }
  const m = hudSpec();
  let html = '';
  if (m) {
    html += `<button class="hud-back" data-back="1" title="Back one step (⌫)" aria-label="Back">${BACK_ICON}</button>`;
    // each key pressed so far is a button that jumps back to that step
    const keys = m.keys.map((k, i) => `<button class="keystep${i === m.keys.length - 1 ? ' cur' : ''}" data-keystep="${i}" title="${i === m.keys.length - 1 ? 'This step' : 'Back to this step'}">${kbd(k)}</button>`).join('');
    // Four lines at most (REV-45): the mode and what to do (one line; the full text is its tooltip),
    // the choices (chips), the swatch rows side by side, and the key hints on a row of their own
    // the row: keys, name, anything beside it, the note (the copied style), then a separator and what
    // to do next (REV-46)
    html += `<div class="hud-row">${m.keys.length ? `<span class="keys">${keys}</span>` : ''}<span class="name">${esc(m.name)}</span>${m.after || ''}${m.note ? `<span class="hud-note" title="${esc(m.note)}">${esc(m.note)}</span>` : ''}${m.status ? `<span class="sep"></span><span class="muted status" title="${esc(m.status)}">${esc(m.status)}</span>` : ''}</div>`;
    const hints = [...(m.hints || []), ['Esc', m.esc || 'done']];
    if (m.chips?.length) html += `<div class="hud-choices"><div class="hud-next">${m.chips.join('')}</div></div>`;
    if (m.rows?.length) html += `<div class="hud-swatches">${m.rows.map((r) => `<div class="hud-colors"><span class="muted lbl">${esc(r.label)}</span>${r.html}</div>`).join('')}</div>`;
    html += `<div class="hud-hint">${hints.map(([k, t]) => `${[].concat(k).map(kbd).join('')} ${esc(t)}`).join(' ')}</div>`;
  } else {
    // Each key carries its family name as a small caption underneath, like a keycap legend.
    const cap = (key, name, attr = `data-key="${key}"`) => `<button class="cap" ${attr}>${kbd(key)}<span>${esc(name)}</span></button>`;
    // B picks up a plain black box; B B searches the templates for an LRU (REV-150)
    const groups = FAMILY_GROUPS.map((g) => g.map((f) => cap(f.key, f.name)).join(''));
    groups.push(cap('W', 'Wire', 'data-tool="wire"') + cap('?', 'All keys', 'data-help="1"'));
    html += `<div class="hud-row idle">${groups.map((g) => `<span class="cap-group">${g}</span>`).join('<span class="sep"></span>')}</div>`;
  }
  hud.innerHTML = html;
  hud.classList.toggle('placing', !!m);
  hud.classList.toggle('has-back', !!m);
  fitInspector(); // the bar may now reach under the inspector, or no longer (REV-55)
  if (state.flash !== lastFlash) {
    lastFlash = state.flash;
    hud.classList.remove('shake'); void hud.offsetWidth; hud.classList.add('shake');
  }
}
function bindHUD() {
  $('#hud').addEventListener('click', (e) => {
    if (onTemplateClick(e)) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.back) stepBack();
    else if ('keystep' in b.dataset) hudJump(Number(b.dataset.keystep));
    else if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.dataset.help) { actions.help(); return; }
    else if (b.dataset.templates) { actions.templates(); return; }
    else if (b.dataset.key) pressSeqKey(b.dataset.key);
    else if ('wcolor' in b.dataset) { state.wireColor = b.dataset.wcolor || null; emit(); }
    else if ('wtracer' in b.dataset) { state.wireTracer = b.dataset.wtracer || null; emit(); }
    else if ('cn' in b.dataset) setCableN(Number(b.dataset.cn));
    else if ('cstep' in b.dataset) setCableN(clamp(state.cableN + Number(b.dataset.cstep), 2, 9));
    else if ('lstep' in b.dataset) {
      // one more or fewer of a count (REV-427): its stepper's − and +
      const i = Number(b.dataset.lstep), lv = countLevels(state.place.seq)[i];
      if (lv) setCountLevel(i, lv.d + Number(b.dataset.dir));
    }
    else if (b.dataset.lset) { const [i, d] = b.dataset.lset.split(':').map(Number); setCountLevel(i, d); }
    else if (b.dataset.cshield) { state.cableShield = !state.cableShield; emit(); }
    focusCanvas();
  });
}
// Back to the canvas after a button, unless the button opened the template search (B): its search
// field keeps the focus.
function focusCanvas() { if (!tplUI.open) state.canvas.focus(); }

// ---------- notices ----------
// A short message over the bottom bar that fades on its own (a click dismisses it). For things the
// user should know but needn't answer: a template saved, a gesture a linked LRU doesn't allow.
let noticeTimer = 0;
function notify(msg, ms = 5000) {
  let el = $('#notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'notice';
    el.setAttribute('role', 'status');
    el.addEventListener('click', () => { el.hidden = true; });
    $('#stage').appendChild(el);
  }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.hidden = true; }, ms);
}
// A gesture that would change a linked LRU's reference data: a shake and the reason.
function lockHint(what = 'Its connectors, pins and groups') {
  flash();
  notify(`This LRU is linked to its template. ${what} change only through Edit template, in the LRU's panel.`);
}

// ---------- inspector ----------
let inspSig = '';
let listLast = null, listHold = null; // an inspector list's last clicked row, and the panel its pick keeps (REV-258)
const listSort = {}; // each list's sort (REV-294): { col, dir }, by the list's key; the first column up to start
let inspSnap = null;
function selectionSig() {
  const extra = inspItems().map((it) => {
    const w = it.t === 'wire' ? getWire(it.id) : null;
    const cb = w?.cable != null ? getCable(w.cable) : it.t === 'tp' ? getCable(it.id) : null;
    const wl = w ? `${w.labelHidden ? 'h' : ''}${w.labelFlip ? 'f' : ''}${w.labelSide ?? ''}${w.shield ? 'S' : ''}/${w.color || ''}/${w.tracer || ''}/${w.labelCopies?.length || 0}` : '';
    const cl = cb ? `${cb.labelHidden ? 'h' : ''}${cb.labelFlip ? 'f' : ''}${cb.labelSide ?? ''}/${cb.labelCopies?.length || 0}` : '';
    const bp = it.t === 'bpin' ? getComp(it.id)?.pins?.find((p) => p.id === it.pin) : null;
    const pd = bp ? JSON.stringify([bp.dir, bp.sig, bp.state, bp.req, bp.opts, !!bp.cfg, pinLinks(getComp(it.id), bp.id)]) : '';
    // several parts' shared style and dropdown values (REV-135)
    const c = it.t === 'comp' ? getComp(it.id) : null;
    const cs = c ? `${c.pos || 0}${c.labelHidden ? 'H' : ''}${kindOf(c) === 'text' ? `${c.align || ''}${c.bold ? 'b' : ''}${c.italic ? 'i' : ''}${c.frame ? 'f' : ''}${c.leader ? `l${c.leader.end || ''}${c.leader.pts?.length || 0}` : ''}${c.color || ''}` : ''}${partParams(c).filter((q) => q.type === 'select').map((q) => c[q.key] || '').join('/')}` : '';
    // a split and its references' hide and place (REV-326; not their text, which is being typed)
    const co = [...(w?.pts || []), ...(cb?.pts || [])].filter(isRefPt).map((p) => `${p.ref}${p.lab?.hid ? 'h' : ''}${p.lab?.pos || ''}${p.lab?.ang ?? ''}`).join(''); // and its angle round the squiggle (REV-415)
    // the Primary LRU button flips at once (REV-181)
    return co + (c?.primary ? 'P' : '') + (cb ? `${cb.id}${cb.shield ? 's' : ''}${cableMembers(cb).length}:${cb.pts.length}${cl}g${cb.gauge || ''}` : '') + wl + pd + cs;
  }).join(',');
  const sole = soleSel(), box = sole?.t === 'comp' ? getComp(sole.id) : null;
  // (text fields stay out: typing in one mustn't rebuild the panel; syncInspectorValues keeps them
  // in step)
  const grp = box?.pins ? JSON.stringify([boxPicks()?.pins, state.pick?.part || null, box.hiddenPins,
    (box.conns || []).map((g) => [g.id, g.type, g.gender, g.contacts, g.rot, g.hidden]),
    (box.groups || []).map((g) => [g.id, g.hidden, g.color, (g.subs || []).map((s) => [s.id, s.hidden])]),
    box.pins.map((p) => [p.id, p.dir || '', p.conn || '', p.group || '', p.sub || '', p.sig || '', p.state || '', !!p.req, p.opts || '', !!p.cfg]),
    box.links || [], [...boxLayout(box).hidden], [...boxWiredPins(box)]]) : '';
  const joints = (box && !isPointish(box) ? jointsOf(box).size : 0) + (box ? labelSide(box) + (box.labelAng ?? '') : '') + (box && kindOf(box) === 'text' ? `${state.fileName}|${masterDoc().rev || ''}|t${box.rot || 0}${box.align || ''}${box.bold ? 'b' : ''}${box.italic ? 'i' : ''}${box.frame ? 'f' : ''}${box.leader ? `l${box.leader.end || ''}${box.leader.pts?.length || 0}` : ''}${box.color || ''}` : ''); // a text label's turn button shows its direction
  // a linked LRU: its template, whether it's being edited, and what's moved from the template's order
  const lru = box?.pins ? JSON.stringify([box.template?.id, box.template?.version, box.template?.name, !!box.edit, box.edit?.meta.name, movedPins(box).size, box.labelPos || '']) : '';
  const views = typeof viewInspectorSig === 'function' ? viewInspectorSig() : '';
  return [...state.sel.keys()].join(',') + '|' + state.tool + '|' + extra + '|' + tplForm + '|' + grp + '|' + joints + '|' + lru + '|' + views + '|' + notesSig() + (arrangeApplies() ? '|A' : '') + `|t${tplState.repo.length}` + `|co${[...condOnly].join('.')}`; // the repository's list loaded: newer versions show (REV-174) // Arrange comes and goes with overlaps (REV-97)
}
// The cable the selection belongs to, if every selected item is part of one cable.
// The cables the selection is (REV-292): one or several whole cables, each selected as a cable (not
// as its conductors), and nothing else. Empty when the selection is anything else.
function pickedCables(items) {
  const one = selectedCable(items);
  if (one) return isCableSel(one) || items.some((it) => it.t === 'tp') ? [one] : [];
  if (!items.length || !items.every((it) => it.t === 'wire')) return [];
  const cbs = [...new Set(items.map((it) => getWire(it.id)?.cable))].map((id) => (id != null ? getCable(id) : null));
  if (cbs.some((cb) => !cb || isSolo(cb) || !isCableSel(cb))) return [];
  return cbs.reduce((n, cb) => n + cableMembers(cb).length, 0) === items.length ? cbs : [];
}
// The selected cable(s) the cable fields and buttons work on: the one cable, or every picked one.
const cablesOf = (items) => { const cb = selectedCable(items); return cb ? [cb] : pickedCables(items); };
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
function varTitle(name, text = (LABEL_VARS[name] || TEXT_VARS[name]).title) {
  return `<span class="var-title" draggable="true" data-var="${name}" title="Drag into a label to insert {${name}}">${esc(text)}</span>`;
}
function tokHtml(raw, kind, obj) {
  return String(raw || '').split(/(\{\w+\})/).map((part) => {
    const m = part.match(/^\{(\w+)\}$/);
    const v = m && obj ? varValue(m[1], kind, obj) : undefined;
    if (v === undefined) return esc(part);
    const t = (LABEL_VARS[m[1]] || TEXT_VARS[m[1]]).title;
    return `<span class="tok${v ? '' : ' empty'}" contenteditable="false" draggable="true" data-tok="${m[1]}" title="{${m[1]}}: ${esc(t)}. Drag to move it; drag it out or double-click to remove it.">${esc(v || t)}</span>`;
  }).join('');
}
// The label text a chip field holds: its text with each chip as {name}.
// A field marked data-multi (a text label's, REV-113) keeps its new lines.
function tokValue(el) {
  const walk = (p) => {
    let s = '';
    for (const n of p.childNodes) {
      if (n.nodeType !== 1) s += n.textContent;
      else if (n.dataset.tok) s += `{${n.dataset.tok}}`;
      else if (n.tagName === 'BR') s += '\n';
      else s += (s && !s.endsWith('\n') ? '\n' : '') + walk(n); // a line the browser wrapped in a div
    }
    return s;
  };
  const s = walk(el).replace(/[​\r]/g, '').replace(/ /g, ' ');
  // a text label never ends in a blank line: the browser leaves a line break behind at the end of
  // an edited field, and it would keep the label a line taller (REV-123)
  return el.dataset.multi ? s.replace(/\n+$/, '') : s.replace(/\n/g, ' ');
}
// What a label field labels: its kind (as label variables know it) and the thing itself.
function labelOwner(bind) {
  const items = inspItems(), it = items[0];
  if (!it) return {};
  if (bind === 'label') return { kind: 'comp', obj: getComp(it.id) };
  if (bind === 'ctext') return { kind: 'text', obj: getComp(it.id) };
  if (bind === 'wlabel') return { kind: 'wire', obj: getWire(it.id) };
  if (bind === 'cblabel') return { kind: 'cable', obj: cablesOf(items)[0] };
  if (bind === 'mlabel') { const o = labelItems(items)[0]; return o ? { kind: o.a != null ? 'wire' : 'comp', obj: o } : {}; }
  if (bind.startsWith('coref:')) return corefOf(bind, items); // a split's reference (REV-327)
  return {};
}
const AUTO_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13.5 10 6M9 3.2V1.6M12.8 7h1.6M11.7 4.3l1.1-1.1M6.3 4.3 5.2 3.2M11.7 9.7l1.1 1.1"/></svg>';
// A label field with its clear button at the end (REV-349); the button shows only while there's text.
function tokWrap(field, bind) {
  return `<div class="tok-wrap">${field}<button type="button" class="tok-clear" data-act="label-clear" data-for="${bind}" title="Clear" aria-label="Clear"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></div>`;
}
function labelField(bind, title, raw, kind, obj, placeholder, buttons = '') {
  // the auto label button sits in the title, small, like a key shown inline with text
  // the label's buttons (hide, place, turn over) sit in a row under the field, so the field has the
  // panel's full width (REV-216)
  return `<div class="field"><span class="field-title">${esc(title)}<button class="inline-btn" data-act="autolabel" data-for="${bind}" title="Auto label: add ${esc(autoLabel(kind, obj))}" aria-label="Auto label">${AUTO_ICON}</button></span><div class="field-row">
      ${tokWrap(`<div class="tok-field" contenteditable="true" spellcheck="false" role="textbox" aria-label="${esc(title)}" data-bind="${bind}" data-placeholder="${esc(placeholder)}">${tokHtml(raw, kind, obj)}</div>`, bind)}
    </div>${buttons ? `<div class="field-row label-btns">${buttons}</div>` : ''}</div>`;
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
// A row of choice chips under a title, the one in use lit (REV-421): an inline connector's Show, a
// switch's Position. `opts` are [value, name] pairs; each chip carries data-act and data-v.
function chipsField(title, act, opts, cur) {
  return `<div class="field"><span>${esc(title)}</span><div class="chip-row">${opts.map(([v, n]) => `<button class="toggle${String(cur) === String(v) ? ' on' : ''}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${String(cur) === String(v)}">${esc(n)}</button>`).join('')}</div></div>`;
}
// A switch's Position row (REV-421), or ''.
const switchPosField = (c) => { const ps = switchPositions(c); return ps ? chipsField('Position', 'switch-pos', ps.map((n, i) => [i, n]), switchPos(c)) : ''; };
// A dropdown part value (a lamp's light color): blank first, then the options.
function selectField(p, value) {
  const opts = [{ v: '', name: '' }, ...p.options].map((o) => `<option value="${esc(o.v)}"${(value || '') === o.v ? ' selected' : ''}>${esc(o.name)}</option>`).join('');
  return `<label class="field"><span>${esc(p.title)}</span><select data-pselect="${esc(p.key)}">${opts}</select></label>`;
}
// The Shielded chip for a wire or cable, with a reminder about grounding once it's on. `on` may be
// MIXED (several wires, some shielded). A wire's chip (wshield-toggle) shields that wire: a plain
// wire becomes a shielded one, and a cable's conductor gets its own shield inside the cable's (REV-3).
function shieldField(on, act = 'shield-toggle', own = false) {
  const note = on === MIXED ? 'mixed' : on ? (own ? 'its own, inside the cable\'s · wire either end to ground' : 'wire either shield end to ground') : '';
  return `<div class="field">${varTitle('shield', own ? 'Own shield' : undefined)}<div class="chip-row">${shieldChip(on === true, `data-act="${act}"`)}${note ? `<span class="muted">${note}</span>` : ''}</div></div>`;
}
// Several cables selected (REV-292): their shared label, gauge, color and shield, set on all of them.
const PICK_CONDS = '<button data-act="pick-conds" title="Select these conductors on their own, as Ctrl-clicking each would">Select conductors</button>';
function multiCableHtml(cbs) {
  const lab = wireVal(cbs, (o) => o.label || ''), g = wireVal(cbs, (o) => o.gauge || ''), col = wireVal(cbs, (o) => o.color || 'WHT');
  const sh = wireVal(cbs, (o) => !!o.shield), n = cbs.reduce((k, cb) => k + cableMembers(cb).length, 0);
  return `${titleSec(`${cbs.length} cables <span class="muted">${n} conductors</span>${infoTip('What you set here goes on every selected cable. A field the cables differ in says mixed. <b>Select conductors</b> selects their conductors on their own instead, to set conductor fields.')}`)}
    ${labelSec(labelField('cblabel', 'Cable label', lab === MIXED ? '' : lab, 'cable', cbs[0], lab === MIXED ? 'mixed' : 'e.g. 22ga 2C SHLD', wireLabelButtons(cbs[0], 'cl', 'cable')))}
    ${sec(`${secHead('Properties')}${stepField('Cable gauge', 'gauge', 'cbgauge', g === MIXED ? '' : g, g === MIXED ? 'mixed' : 'e.g. 22', 'ga')}
      <div class="field"><span>Cable color</span><div class="sw-grid">${swatches(col === MIXED ? '' : col, 'ccolor', false)}</div></div>
      ${shieldField(sh)}`)}
    ${orderRow()}
    ${actsSec(actRow(`${PICK_CONDS}<button data-act="tidy-route" title="Lay the route out square again">Tidy route</button><button data-act="clear-bends" title="Remove every bend point (Backspace)">Clear bends</button>`), actRow('<button data-act="delete" class="danger">Delete cables</button>'))}`;
}
const cableLabelField = (cb) => labelField('cblabel', 'Cable label', cb.label, 'cable', cb, 'e.g. 22ga 2C SHLD', wireLabelButtons(cb, 'cl', 'cable'));
// A cable's fields; the cable's own panel shows its label in the label section instead.
function cableFields(cb, withLabel = true) {
  const n = cableMembers(cb).length;
  return `${withLabel ? cableLabelField(cb) : ''}
    ${stepField('Cable gauge', 'gauge', 'cbgauge', cb.gauge || '', 'e.g. 22', 'ga')}
    <div class="field inline">${varTitle('conductors')}<span class="val">${n}</span></div>
    <div class="field"><span>Cable color</span><div class="sw-grid">${swatches(cb.color || 'WHT', 'ccolor', false)}</div></div>
    ${shieldField(cb.shield)}`;
}
// ---- LRU pin, connector and group fields ----
// Whether a connector's or group's panel shows its pins' fields (it stays as the user left it).
// The child lists (REV-188), each section open or closed as last left.
// One value the given objects share under `key`, or MIXED when they differ.
const MIXED = Symbol('mixed');
const sharedVal = (objs, key, dflt = '') => {
  const v = (o) => (o[key] == null ? dflt : o[key]);
  return objs.every((o) => v(o) === v(objs[0])) ? v(objs[0]) : MIXED;
};
// A dropdown of [value, name] options. A value the list doesn't know is kept, as written; several
// things with different values show "mixed".
function optSelect(attr, list, cur, blank = '—') {
  const known = cur === MIXED || cur === '' || list.some((o) => o[0] === cur);
  const opts = [
    ...(cur === MIXED ? ['<option value="" selected disabled>mixed</option>'] : []),
    ...(blank != null ? [`<option value=""${cur === '' ? ' selected' : ''}>${esc(blank)}</option>`] : []),
    ...list.filter((o) => o[0]).map(([v, n]) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(n)}</option>`),
    ...(known ? [] : [`<option value="${esc(cur)}" selected>${esc(cur)}</option>`]),
  ];
  return `<select ${attr}>${opts.join('')}</select>`;
}
const selField = (title, attr, list, cur, blank) => `<label class="field"><span>${esc(title)}</span>${optSelect(attr, list, cur, blank)}</label>`;
// A text field bound to the selection (see bound()); shows "mixed" when the values differ.
// A locked field (readonly or disabled) shows a dash when empty, not an example to type (REV-63).
// A notes field (REV-242): a text area the user can make taller by its corner, two lines to start.
// Enter is a new line; Ctrl Enter or Esc leaves it.
const notesField = (title, bind, cur, ph, extra = '') => `<label class="field"><span>${esc(title)}</span><textarea data-bind="${bind}" ${extra} rows="2" placeholder="${cur === MIXED ? 'mixed' : /\b(readonly|disabled)\b/.test(extra) ? '—' : esc(ph)}" spellcheck="false">${cur === MIXED ? '' : esc(cur)}</textarea></label>`;
const textField = (title, bind, cur, ph, extra = '') => `<label class="field"><span>${esc(title)}</span><input data-bind="${bind}" ${extra} value="${cur === MIXED ? '' : esc(cur)}" placeholder="${cur === MIXED ? 'mixed' : /\b(readonly|disabled)\b/.test(extra) ? '—' : esc(ph)}" autocomplete="off" spellcheck="false"></label>`;
// ---- linked LRUs: locked fields and overrides (12.5) ----
// A locked field shows its value, read-only. An overridden field shows the template's value under
// it with Reset; the line is drawn for every overridable text field and shown or hidden as the
// value changes (syncInspectorValues), so typing never rebuilds the panel.
const LOCK = ' disabled title="From the template: locked. Edit template to change it."';
const ROLOCK = ' readonly title="From the template: locked. Edit template to change it."';
// `always`: the line shows whatever the value, and only its Reset waits for a change (REV-64).
function ovLine(refText, reset, key = '', shown = true, always = false) {
  return `<p class="ov-line"${key ? ` data-ovfor="${esc(key)}"` : ''}${always ? ' data-ovalways="1"' : ''}${shown || always ? '' : ' hidden'}><span class="muted">Template:</span> <span class="ov-ref">${esc(refText === '' || refText == null ? '(none)' : refText)}</span> <button class="link" data-ovreset="${esc(JSON.stringify(reset))}" title="Back to the template's value"${always && !shown ? ' hidden' : ''}>Reset</button></p>`;
}
// The short note a locked panel starts with.
const lockNote = (what) => `<p class="insp-note lock">${esc(what)}: from the template, locked on this LRU. <button class="link" data-act="tpl-edit" title="Unlock the template's data on this LRU">Edit template</button> to change them.</p>`;
// Reset layout for some pins, when any of them moved from the template's order (LRU-73).
function resetLayoutBtn(c, ids) {
  if (!lruLinked(c) || c.edit || !movedPins(c, withSubs(c, ids)).size) return '';
  return `<button data-ovreset="${esc(JSON.stringify({ k: 'layout', pins: ids }))}" title="Put these pins back where the template has them">Reset layout</button>`;
}
// The fields every picked pin has (LRU-20 to 28): shown once, "mixed" where they differ, and set on
// every picked pin (Q17). On a linked LRU only the notes can change here (12.5).
function pinFieldsHtml(pins, locked = false) {
  // on a linked LRU (REV-99, REV-100): one pin's template values as a short list of the filled-in
  // ones, then Notes, the only field this job sets; several pins, only Notes
  if (locked) return `${pins.length === 1 ? pinPropsList(pins[0]) : ''}${notesField('Notes', 'pf:notes', sharedVal(pins, 'notes'), 'e.g. active low')}`;
  const req = sharedVal(pins, 'req', false), L = locked ? LOCK : '', RO = locked ? ROLOCK : '';
  return `<div class="field-pair">${selField('Direction', `data-pfsel="dir"${L}`, PIN_DIRS, sharedVal(pins, 'dir'), 'Not set')}
      ${selField('Signal type', `data-pfsel="sig"${L}`, SIGNAL_TYPES, sharedVal(pins, 'sig'), 'Not set')}</div>
    <div class="field-pair">${selField('State', `data-pfsel="state"${locked ? ' disabled title="From the template: locked"' : ''}`, PIN_STATES.filter((s) => s[0] !== 'used'), sharedVal(pins, 'state'), 'Used')}
      <label class="check field-check" title="The unit needs this pin to work"><input type="checkbox" data-pfreq ${req === true ? 'checked' : ''} ${req === MIXED ? 'data-mixed="1"' : ''}${L}> Required</label></div>
    <div class="field-trio">${textField('Voltage', 'pf:volt', sharedVal(pins, 'volt'), 'e.g. 28 V', RO)}${textField('Current', 'pf:amp', sharedVal(pins, 'amp'), 'e.g. 3 A', RO)}${textField('Gauge', 'pf:gauge', sharedVal(pins, 'gauge'), 'e.g. 22', RO)}</div>
    ${textField('Lead color', 'pf:lead', sharedVal(pins, 'lead'), 'flying lead, e.g. WHT/BLU', locked ? ROLOCK : 'title="The color of the unit\'s flying lead on this pin. A wire drawn to or from the pin takes it, and its gauge."')}
    ${notesField('Notes', 'pf:notes', sharedVal(pins, 'notes'), 'e.g. active low')}`;
}
// Read-only rows for what is filled in, from [title, value] pairs; '' when none are.
const roList = (rows) => rows.filter(([, v]) => (v || v === 0) && String(v).trim() !== '').map(([k, v]) => `<div class="field inline"><span>${esc(k)}</span><span class="val">${esc(v)}</span></div>`).join('');
// A linked pin's template properties, only those filled in (REV-99).
const pinPropsList = (p) => roList([['Direction', p.dir && optName(PIN_DIRS, p.dir)], ['Signal type', p.sig && optName(SIGNAL_TYPES, p.sig)],
  ['State', p.state && p.state !== 'used' && optName(PIN_STATES, p.state)], ['Required', p.req ? 'Yes' : ''], ['Voltage', p.volt], ['Current', p.amp],
  ['Gauge', p.gauge], ['Lead color', p.lead]]);
// A pin as text, for naming it in a link: its connector and number, or its function.
// (connector, number and function, as far ends are named: REV-65)
const pinRefText = (c, id) => {
  const p = c.pins.find((q) => q.id === id);
  if (!p) return '?';
  const k = boxConn(c, p.conn), num = p.label ? `${k ? `${k.name}-` : ''}${p.label}` : '';
  return [num, p.func].filter(Boolean).join(' ') || '?';
};
// The links a pin is in, each with its role, the other pins, and what can be changed (nothing, on
// a linked LRU: links are reference data).
function pinLinksHtml(c, p) {
  const ls = pinLinks(c, p.id), locked = lruLocked(c);
  if (!ls.length) return '';
  const rows = ls.map((l) => {
    const k = LINK_KINDS[l.kind];
    const role = l.shield === p.id ? 'shield' : k.roles[l.pins.indexOf(p.id)] || '';
    const others = [...l.pins, ...(l.shield ? [l.shield] : [])].filter((id) => id !== p.id).map((id) => esc(pinRefText(c, id))).join(', ');
    const end = l.kind === 'shield' ? `<label class="field inline"><span>Terminated</span>${optSelect(`data-lend="${l.id}"${locked ? LOCK : ''}`, SHIELD_ENDS, l.end || '', null)}</label>` : '';
    const swap = l.kind === 'pair' || l.kind === 'txrx' ? `<button data-lswap="${l.id}" title="Swap the order (${k.roles.join('/')})">Swap</button>` : '';
    return `<div class="link-row"><div><b>${esc(k.name)}</b>${role ? ` <span class="muted">(${esc(role)})</span>` : ''} with ${others}</div>${end}
      ${locked ? '' : `<div class="insp-actions">${swap}<button data-lremove="${l.id}" title="Remove the link; the pins stay">Unlink</button></div>`}</div>`;
  }).join('');
  return sec(`${secHead('Links', infoTip('Twisted pairs and triples, a shield and its drain, and TX/RX complements, tying this pin to others. A small capsule on the box\'s leaders marks each one: solid for a twist, dashed for a shield, dotted for TX/RX. Make one by picking the pins and choosing it under <b>Link</b>; click it there again, or <b>Unlink</b> here, to undo it. On a linked LRU links come from the template.'))}${rows}`);
}
// Link buttons for several picked pins (none on a linked LRU).
// Its own section (REV-87), each button a toggle (REV-86): pressed when the picked pins are exactly
// that link, and a click then unlinks them.
function linkSecHtml(c, ids) {
  const n = ids.length;
  if (!c || lruLocked(c) || n < 2) return '';
  const b = (kind, ok, make) => {
    const on = !!exactLink(c, kind, ids);
    if (!ok && !on) return '';
    return `<button class="toggle${on ? ' on' : ''}" data-link="${kind}" aria-pressed="${on}" title="${esc(on ? 'Linked: click to unlink these pins' : make)}">${esc(LINK_KINDS[kind].name)}</button>`;
  };
  const btns = b('pair', n === 2, 'Make the two picked pins a twisted pair, A then B in drawn order') + b('triple', n === 3, 'Make the three picked pins a twisted triple')
    + b('shield', n >= 2, 'Tie the picked signal pins to a shield: the pin whose signal type is shield, or whose function says SHIELD or DRAIN, else the last one, is the drain')
    + b('txrx', n === 2, 'Mark the two picked pins as TX and RX complements, in drawn order');
  const tip = infoTip('Links tie picked pins together: pick two pins for a <b>twisted pair</b> (or TX/RX), three for a <b>twisted triple</b>, or signal pins and their drain for a <b>shield</b>. A capsule across the pins\' leaders on the box marks each link: solid for a twist, dashed for a shield, dotted for TX/RX.<br><br>A button shows pressed when the picked pins are exactly that link; click it again to unlink them. Linking pins already in a link of the same kind takes them out of it.');
  return btns ? sec(`${secHead('Link', tip)}<div class="insp-actions">${btns}</div>`) : '';
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// The inspector is a column of sections (REV-74): every top-level block is an .insp-section, titled
// by an .insp-sub (the first by the panel's .insp-title), and only sections space and separate
// themselves. A section's role sets its place (REV-77 to REV-79): the title first, the label second,
// the selection's own sections in the order written, then Views, Arrange and the actions.
const sec = (body, cls = '') => `<section class="insp-section${cls ? ` ${cls}` : ''}">${body}</section>`;
// A section that folds under its heading (REV-239): the same body as sec, its secHead first, under
// `key`; open or closed as it was last left this session, else `open`. The heading's info tip
// doesn't fold it.
const secOpen = {};
function foldSec(body, key, open = false, cls = '') {
  const o = secOpen[key] ?? open;
  const m = /^\s*<div class="insp-sub">([\s\S]*?)<\/div>/.exec(body);
  const head = m ? m[1] : '', rest = m ? body.slice(m[0].length) : body;
  return sec(`<details class="insp-fold" data-fold="${esc(key)}"${o ? ' open' : ''}><summary class="insp-sub">${head}</summary>${rest}</details>`, `fold-sec${cls ? ` ${cls}` : ''}`);
}
const secHead = (name, tip = '') => `<div class="insp-sub">${name}${tip}</div>`;
// The title and its help i on one line; a pick adds a second, crumbLine (REV-83).
const titleSec = (inner, crumbs = '') => sec(`<div class="insp-title">${inner}</div>${crumbs}`, 'title-sec');
// "{what is picked} in {path}", the path from the lowest part to the highest (the LRU), each part a
// link. Each part keeps its separator and stays whole, so a long path wraps one part at a time.
const crumbLine = (lead, path) => `<div class="insp-crumbs"><span class="crumb">${lead} in</span> ${path.filter(Boolean).map((x, i) => `<span class="crumb">${i ? '<span class="sep">‹</span> ' : ''}${x}</span>`).join(' ')}</div>`;
const labelSec = (body) => sec(body, 'label-sec');
const SEC_RANK = [['tpl-edit-bar', -1], ['title-sec', 0], ['label-sec', 1], ['view-sec', 3], ['order-sec', 4], ['acts-sec', 5]];
const secRank = (s) => SEC_RANK.find(([c]) => s.classList.contains(c))?.[1] ?? 2;
function orderSections(el) {
  const all = [...el.querySelectorAll(':scope > .insp-section')];
  all.map((s, i) => [secRank(s), i, s]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(([, , s]) => el.appendChild(s));
}
// The actions section's buttons (REV-80, REV-81, REV-240, REV-241): each row a panel gives (actRow)
// is a group of related buttons, two abreast at equal width; a group's odd button out, or a
// group's only button, takes the full width. Groups are set apart by a plain line, no heading:
// what they share shows from the buttons. Delete (and any other danger button) comes last, full
// width, on its own. Buttons a view hides don't count. Every label fits half the panel's width.
function layoutActions(el) {
  const s = el.querySelector(':scope > .acts-sec');
  if (!s) return;
  const isDel = (b) => b.dataset.act === 'delete' || b.classList.contains('danger');
  const shownB = (b) => getComputedStyle(b).display !== 'none';
  const groups = [], dels = [], hidden = [];
  let loose = null; // buttons put straight into the section (a view's, REV-97) make one group
  for (const node of [...s.children]) {
    const bs = node.matches('button') ? [node] : [...node.querySelectorAll('button')];
    const g = node.matches('button') ? (loose ||= []) : [];
    if (!node.matches('button')) loose = null;
    for (const b of bs) { if (!shownB(b)) hidden.push(b); else if (isDel(b)) dels.push(b); else g.push(b); }
    if (g.length && !groups.includes(g)) groups.push(g);
  }
  const grid = (bs, cls) => {
    const d = document.createElement('div');
    d.className = `insp-actions acts-grid${cls ? ` ${cls}` : ''}`;
    bs.forEach((b, i) => { b.classList.toggle('acts-wide', i === bs.length - 1 && bs.length % 2 === 1); d.append(b); });
    return d;
  };
  const out = groups.filter((g) => g.length).map((g) => grid(g, ''));
  if (dels.length) out.push(grid(dels, 'acts-del'));
  if (hidden.length) { const d = grid(hidden, 'acts-del'); d.hidden = true; out.push(d); }
  s.replaceChildren(...out);
}
// what a view doesn't offer (REV-286): each would add, delete, connect or disconnect something
const VIEW_NO_ACTS = ['delete', 'make-cable', 'join-wires', 'add-cond', 'detach'];
const actsSec = (...rows) => { const r = rows.filter(Boolean); return r.length ? sec(r.join(''), 'acts-sec') : ''; };
const actRow = (btns, cls = '') => (btns ? `<div class="insp-actions${cls ? ` ${cls}` : ''}">${btns}</div>` : '');
// What an LRU, connector or group holds, one level down (REV-188): a collapsible list whose items
// pick that part's pins, as clicking its name on the box does. The crumbs go up; these go down.
// Each row is the way to pick its pins (REV-258): a click picks them, Ctrl-click adds or takes
// them out, Shift-click adds every row from the last one clicked in this list. A row shows picked
// when all its drawn pins are. Its count says how many of its pins are hidden.
// A table (REV-294): a heading row whose cells sort the list by that column (again: the other way),
// sorted by the first column to start. A list of pins has Pin, Function and Hidden; any other has
// Name, Pins and Hidden (how many of its pins are hidden).
const listCmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }));
const LIST_ARROW = (up) => `<svg viewBox="0 0 10 6" width="8" height="5"><path d="${up ? 'M1.5 5 5 1.5 8.5 5' : 'M1.5 1 5 4.5 8.5 1'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function childListSec(key, title, items, c, open = true) {
  if (!items.length) return '';
  const drawn = c ? boxLayout(c).rows : null, pk = c ? boxPicks() : null;
  const picked = pk && pk.comp === c ? new Set(pk.pins) : new Set();
  // a pin list: Pin, Function, Hidden; an inline connector's rows have no function (REV-300)
  const hasFunc = items.some((x) => x.func != null), pinList = hasFunc || items.some((x) => x.pin);
  // pins from more than one connector, whose numbers can repeat: a Connector column first (REV-336)
  const hasConn = pinList && items.some((x) => x.conn != null);
  const heads = [...(hasConn ? ['Connector'] : []), ...(hasFunc ? ['Pin', 'Function', 'Hidden'] : pinList ? ['Pin', 'Hidden'] : ['Name', 'Pins', 'Hidden'])];
  const link = hasConn ? 1 : 0; // the column holding the row's name, a link to open it
  const rows = items.map((x) => {
    const ids = x.ids || [], seen = drawn ? ids.filter((id) => drawn.has(id)) : ids, hid = ids.length - seen.length;
    const on = ids.length && (seen.length ? seen : ids).every((id) => picked.has(id));
    const vals = hasFunc ? [x.name || '', x.func || '', hid ? 1 : 0] : pinList ? [x.name || '', hid ? 1 : 0] : [x.name || '', ids.length, hid];
    return { x, ids, hid, on, vals: hasConn ? [x.conn || '', ...vals] : vals };
  });
  let so = listSort[key] || { col: 0, dir: 1 };
  if (so.col >= heads.length) so = { col: 0, dir: 1 }; // a sort kept from a list with more columns
  // ties go by the other columns left to right (by connector, then pin)
  const tie = (a, b) => { for (let k = 0; k < a.vals.length; k++) { const d = listCmp(a.vals[k], b.vals[k]); if (d) return d; } return 0; };
  rows.sort((a, b) => so.dir * listCmp(a.vals[so.col], b.vals[so.col]) || tie(a, b));
  const isNum = (h) => h === 'Pins' || h === 'Hidden';
  const th = heads.map((h, i) => `<th${isNum(h) ? ' class="num"' : ''}><button class="list-sort${so.col === i ? ' on' : ''}" data-lsort="${esc(key)}" data-col="${i}" title="Sort by ${h.toLowerCase()}${so.col === i ? `, ${so.dir > 0 ? 'the other way' : 'up'}` : ''}">${h}<span class="list-arrow">${LIST_ARROW(so.col !== i || so.dir > 0)}</span></button></th>`).join('');
  const row = (r, i) => {
    const { x, ids, hid, on } = r;
    const cells = hasFunc ? [esc(x.func || ''), hid ? 'yes' : ''] : pinList ? [hid ? 'yes' : ''] : [String(ids.length), hid ? String(hid) : ''];
    const kc = hasConn ? `<td class="muted kcell" title="${esc(x.conn || '')}">${esc(x.conn || '')}</td>` : '';
    return `<tr class="list-row${on ? ' on' : ''}" data-lpins="${esc(ids.join(' '))}" data-lkey="${esc(key)}" data-li="${i}" data-lcomp="${c ? c.id : ''}"${x.part ? ` data-lpkey="${esc(x.part.key)}" data-lpid="${esc(String(x.part.id))}"` : ''}>${kc}<td class="ncell"><button class="link" data-lnav="1" title="${x.nav || 'Open it in the inspector'} (Ctrl-click adds or takes out its pins, Shift-click adds the rows from the last one)">${x.color ? `<span class="sw-chip" style="background:${x.color}"></span>` : ''}${esc(x.name || '(no name)')}</button></td>${cells.map((v, k) => `<td class="${hasFunc && !k ? 'muted' : 'num muted'}">${v}</td>`).join('')}</tr>`;
  };
  // Select all and Deselect all (REV-259), right of the heading, shown while the list is open
  // icon buttons, as the label's (REV-261): a ticked box, an emptied one
  const box = (inner) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/>${inner}</svg>`;
  const btns = c ? `<span class="list-btns"><button class="icon" data-lall="1" title="Select all: add every row's pins to the pick" aria-label="Select all">${box('<path d="M5.2 8.2 7.1 10.1 10.8 6"/>')}</button><button class="icon" data-lnone="1" title="Deselect all: take every row's pins out of the pick" aria-label="Deselect all">${box('<path d="M5.5 8h5"/>')}</button></span>` : '';
  return foldSec(`${secHead(`${esc(title)} <span class="muted">${items.length}</span>${btns}`)}<table class="insp-list"><thead><tr>${th}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`, `list-${key}`, open, 'list-sec');
}
// The pins of an LRU, connector, group or sub-group, listed in drawn order (REV-257), under its
// other lists (REV-334): each pin's number, its function beside it; a click picks that pin. It
// starts folded on reaching a panel, unless `open` (a sub-group's, or a panel with no other list);
// folding or opening it holds while the panel stays the same one. key 'lru' lists every pin.
let pinListAt = null, pinListShown = null;
function pinListSec(c, key, id, open = false) {
  // a pick that is a connector and its one group (or a group and its one sub-group) shows both
  // panels: only the first has the list
  if (pinListShown) return '';
  if (pinListShown === false) pinListShown = true;
  const at = `${c.id}|${key}|${id}`;
  if (pinListAt !== at) { delete secOpen[`list-pins-${key}`]; pinListAt = at; }
  const ps = ['L', 'R'].flatMap((sd) => sidePins(c, sd)).filter((p) => key === 'lru' || p[key] === id);
  // pins from more than one connector (or some in none) get a Connector column, since their
  // numbers can repeat (REV-336)
  const kname = new Map((c.conns || []).map((k) => [k.id, k.name || 'Connector']));
  const many = new Set(ps.map((p) => p.conn ?? null)).size > 1;
  return childListSec(`pins-${key}`, 'Pins', ps.map((p) => ({ ids: [p.id], name: p.label || '(no number)', nav: 'Open this pin in the inspector', func: p.func || '', ...(many ? { conn: kname.get(p.conn) || '' } : {}) })), c, open);
}
// An inline connector's rows (REV-300): each row is a pin and its mate, picked together, by its number
function matePinListSec(c) {
  const m = c.mate;
  return childListSec('mate-pins', 'Pins', m.order.map((k) => ({ ids: c.pins.filter((p) => mateKeyOf(p.id) === k).map((p) => p.id), name: m.lab[k] || '', nav: 'Open this pin in the inspector', pin: true })), c);
}
// What the LRU panel's Pins section held (REV-268), in its Unit section now (REV-270): its counts,
// and how to pick and add pins
function unitCounts(c) {
  const lay = boxLayout(c), nc = (c.conns || []).length, ng = (c.groups || []).length;
  // the hidden count (REV-69): the pins on the LRU's hidden list (REV-151)
  return `${plural(c.pins.length, 'pin')}${lay.hiddenCount ? ` (${lay.hiddenCount} hidden)` : ''}${nc ? ` · ${plural(nc, 'connector')}` : ''}${ng ? ` · ${plural(ng, 'group')}` : ''}`;
}
function unitPinsHelp(c) {
  const linked = lruLinked(c) && !c.edit;
  return `<b>Pins:</b> inside an LRU only pins are picked. Click a pin's leader, number or function to pick it; <kbd>Ctrl</kbd>-click adds or removes one, <kbd>Shift</kbd>-click picks the run from the last picked pin. Click a connector's name, or a group's or sub-group's name on the box, to pick all its pins (hidden ones too), or drag a selection box over the leaders.<br><br>What you pick decides what this panel shows: exactly a connector's pins show the connector, exactly a group's or sub-group's pins that group, and anything else the pins themselves.<br><br>${linked ? 'On a linked LRU the template\'s connectors, pins and groups are locked: you can move pins, hide unused ones, override a pin\'s function and notes, and hide a pin with its red <b>−</b> (<b>Show hidden</b> brings it back).' : 'Hover either side of the box and click <b>+</b> (or press <kbd>+</kbd>) to add one pin; the red <b>−</b> beside a pin removes it.'}`;
}
const groupItems = (c, gs) => gs.map((g) => ({ ids: memberPins(c, 'group', g.id), name: g.name, part: { key: 'group', id: g.id }, color: g.color ? groupColorHex(g.color) : '' }));
const lruChildLists = (c) => {
  const kids = childListSec('conns', 'Connectors', (c.conns || []).map((k) => ({ ids: memberPins(c, 'conn', k.id), name: k.name, part: { key: 'conn', id: k.id } })), c)
    + childListSec('groups', (c.conns || []).length ? 'Groups in no connector' : 'Groups', groupItems(c, (c.groups || []).filter((g) => !groupConn(c, g.id))), c);
  return kids + pinListSec(c, 'lru', c.id, !kids);
};
// Hide unused and Show unused (REV-151), for these pins (the whole LRU's, or the picked ones): each
// with how many pins it would change, greyed out when none. Nothing else hides a pin.
// In a view, "unused" means no wire in the master, and the list is the view's own (REV-155).
const hideWiredPins = (c) => (typeof viewWiredPins === 'function' ? viewWiredPins(c) : boxWiredPins(c));
// Three buttons (REV-177), each on what's picked (a pin, a sub-group, a group, a connector: any pick),
// else on all the LRU's pins:
//  - Hide: the picked pins. On the master a pin with a wire stays (a wire never dangles); in a view
//    any pin can go, and its wires leave the view with it.
//  - Hide unused: those with no wire (in a view, no wire in the master).
//  - Show hidden: those hidden, back again (in a view, with the wires Hide took out).
const pinsInView = (c) => !!c.viewPins && typeof vw !== 'undefined' && !!vw.id;
function hideTargets(c, ids, how) {
  const wired = hideWiredPins(c), hs = hiddenSet(c) || new Set();
  if (how === 'show') return ids.filter((id) => hs.has(id));
  if (how === 'unused') return ids.filter((id) => !wired.has(id) && !hs.has(id));
  const onBox = boxWiredPins(c); // 'sel'
  return ids.filter((id) => !hs.has(id) && (pinsInView(c) || !onBox.has(id)));
}
function hideShowRow(c, ids) {
  const picked = ids.length !== c.pins.length, scope = picked ? 'the picked' : "the LRU's";
  if (c.viewPins) ids = ids.filter((id) => c.viewPins.includes(id)); // a view's own pins only
  const n = (how) => hideTargets(c, ids, how).length, btn = (act, how, label, tip) => {
    const k = n(how);
    return `<button data-act="${act}" title="${tip}"${k ? '' : ' disabled'}>${label}${k ? ` (${k})` : ''}</button>`;
  };
  const hideTip = pinsInView(c) ? 'Hide the picked pins in this view, with their wires. Show hidden brings them back.' : 'Hide the picked pins. A pin with a wire stays: take the wire off first.';
  // with pins picked, Hide (Hide unused would hide the same pins on the master); with none, the
  // LRU's Hide unused (Hide would be every pin) (REV-184)
  // pins the old − marked unused on a linked LRU (before REV-293): back as the template has them (REV-298)
  const ov = lruLocked(c) ? ids.filter((id) => { const p = c.pins.find((q) => q.id === id); return p && p.state === 'unused' && stateOverridden(c, p); }) : [];
  const unRow = ov.length ? actRow(`<button data-act="pins-unstate" title="Put ${scope} pins marked unused back as the template has them: their state, group and place, and shown">Mark used (${ov.length})</button>`) : '';
  return actRow(`${picked ? btn('pins-hidesel', 'sel', 'Hide', hideTip) : btn('pins-hide', 'unused', 'Hide unused', `Hide ${scope} pins that have no wire. They stay hidden until shown again; a wire put on one shows it.`)}${btn('pins-show', 'show', 'Show hidden', `Show ${scope} hidden pins again`)}`) + unRow;
}
// Are the picked pins exactly this connector's (key 'conn'), group's ('group') or sub-group's
// ('sub') pins?
// Its hidden pins don't count against it (REV-82): a hand pick can only take the drawn ones, and
// picking those by hand must show the same panel as clicking the part's name.
// A pick holding hidden pins came from a list or a name, not by hand: it must match exactly, or a
// group whose pins are all hidden would also match its connector when the rest of that is hidden
// too (REV-307).
function pickIsExactly(c, picked, key, id) {
  const drawn = boxLayout(c).rows, byHand = picked.every((x) => drawn.has(x));
  const is = (ids) => ids.length > 0 && picked.every((x) => ids.includes(x)) && ids.every((x) => picked.includes(x) || (byHand && !drawn.has(x)));
  if (is(memberPins(c, key, id))) return true;
  // a group (or connector, REV-401) split across the box's sides: its pins on one side count as it
  // too (REV-256); the pick's part still has to say it came from that part's own name or area
  const sides = new Set(c.pins.filter((p) => picked.includes(p.id)).map((p) => p.side));
  return sides.size === 1 && is(memberPins(c, key, id, [...sides][0]));
}
// A connector's own panel (LRU-151): its name, type, gender, contacts and harness parts. On a
// linked LRU it's all locked.
function connPanelHtml(c, conn, pins, back) {
  const wired = boxWiredPins(c), locked = lruLocked(c), L = locked ? LOCK : '', RO = locked ? ROLOCK : '';
  const n = pins.length, used = pins.filter((p) => wired.has(p.id) || (p.state || 'used') === 'used').length;
  const t = connType(conn.type), face = connFace(conn);
  const tip = infoTip('A connector is a plug on the unit. Its pins sit together on each side of the box, inside an outline with its name. Drag its name to move it, including to the other side; double-click the name to rename it. Moving some of its pins to the other side splits it, with an outline on each side.<br><br><b>Type</b> sets the contact count and the face layout; every contact then exists as a pin, the ones nothing uses in the hidden <i>Unused</i> group. <b>Mounted</b> turns the face over for a connector fitted upside down. The mating plug, crimp contact and backshell are the harness side.<br><br><b>Hide unused</b> stops drawing its pins that have no wire; <b>Show unused</b> brings them back. A connector is deleted only here, and its pins stay on the box. On a linked LRU a connector comes from the template: its pins can be hidden, it can be moved and reset, and changes otherwise only through <b>Edit template</b>.');
  const ref = locked ? refConn(c, conn.id) : null;
  const pinsRow = `<div class="field inline"><span>Pins</span><span class="val">${n}, ${used} used</span></div>`;
  const hide = '';
  const faceText = face ? `${face.map((r) => r.length).join(' / ')} contacts per row, ${face[0][0]} at the wide row's left` : '';
  const title = titleSec(`Connector${tip}`, crumbLine(esc(conn.name || 'Connector'), [back]));
  // on a linked LRU (REV-100): the template's values as a short list of the filled-in ones, no fields
  if (locked) {
    const harness = roList([['Mating plug', conn.plug], ['Crimp contact', conn.crimp], ['Backshell', conn.backshell], ['Notes', conn.notes]]);
    const html = title + labelSec(`<label class="field"><span>Name</span><input data-cname="${conn.id}" value="${esc(conn.name)}" aria-label="Connector name"${RO}></label>`)
      + foldSec(`${secHead('Properties')}${roList([['Type', conn.type && optName(CONN_TYPES.map((x) => [x.key, x.name]), conn.type)], ['Gender', conn.gender && optName(CONN_GENDERS, conn.gender)],
        ['Contacts', !t?.contacts && conn.contacts], ['Mounted', conn.rot ? 'Turned 180°' : ''], ['Face', faceText]])}${pinsRow}${hide}`, 'conn-props')
      + (harness ? foldSec(`${secHead('Harness side')}${harness}`, 'conn-harness') : '');
    return { html: html + connGroupsList(c, conn), btns: resetLayoutBtn(c, pins.map((p) => p.id)) };
  }
  const html = title
    + labelSec(`<label class="field"><span>Name</span><input data-cname="${conn.id}" value="${esc(conn.name)}" placeholder="connector" aria-label="Connector name"${RO}></label>`)
    + foldSec(`${secHead('Properties')}
    <div class="field-pair">${selField('Type', `data-cfsel="type" data-conn="${conn.id}"${L}`, CONN_TYPES.map((x) => [x.key, x.name]), conn.type || '', 'Not set')}
      ${selField('Gender', `data-cfsel="gender" data-conn="${conn.id}"${L}`, CONN_GENDERS, conn.gender || '', 'Not set')}</div>
    <div class="field-pair"><label class="field"><span>Contacts</span><input data-cfcount="${conn.id}" value="${esc(conn.contacts || '')}" placeholder="${t?.contacts || 'count'}" inputmode="numeric" ${t?.contacts || locked ? `disabled title="${locked ? 'From the template' : 'Set by the type'}"` : ''}></label>
      ${selField('Mounted', `data-cfsel="rot" data-conn="${conn.id}"${L}`, [['180', 'Turned 180°']], conn.rot ? String(conn.rot) : '', 'Upright')}</div>
    ${face ? `<p class="insp-note">Face, mating side: ${face.map((r) => r.length).join(' / ')} contacts per row, ${esc(face[0][0])} at the wide row's left.</p>` : ''}
    ${pinsRow}
    ${hide}`, 'conn-props')
    + foldSec(`${secHead('Harness side', infoTip('The parts that make up the harness end of this connector (LRU-14): the mating plug, the crimp contact for each wire, and the backshell, by part number, as the connector kit table in the manual gives them. They go into the tables and the parts list.'))}
    ${textField('Mating plug P/N', 'cf:plug', conn.plug || '', 'e.g. 330-00185-62', `data-conn="${conn.id}"${RO}`)}
    ${textField('Crimp contact P/N', 'cf:crimp', conn.crimp || '', 'e.g. 336-00021-00', `data-conn="${conn.id}"${RO}`)}
    ${textField('Backshell P/N', 'cf:backshell', conn.backshell || '', 'e.g. 125-00084-00', `data-conn="${conn.id}"${RO}`)}
    ${conn.notes || !locked ? notesField('Notes', 'cf:notes', conn.notes || '', 'kit, source', `data-conn="${conn.id}"${RO}`) : ''}`, 'conn-harness')
    + connGroupsList(c, conn);
  if (c.mate) return { html: mateConnPanelHtml(c, conn, back), btns: '' }; // a pair's half (REV-226)
  return { html, btns: `${resetLayoutBtn(c, pins.map((p) => p.id))}${locked ? '' : `<button class="danger" data-cremove="${conn.id}" title="Delete the connector; its pins stay on the box">Delete connector</button>`}` };
}
// The groups with pins in a connector (REV-188).
const connGroupsList = (c, conn) => {
  const kids = childListSec('groups', 'Groups', groupItems(c, (c.groups || []).filter((g) => c.pins.some((p) => p.conn === conn.id && p.group === g.id))), c);
  return kids + pinListSec(c, 'conn', conn.id, !kids);
};
// Color swatches for a group: none, then the group colors (shown, not buttons, when locked).
function groupColorsHtml(g, locked = false) {
  const sw = (v, name, hex) => `<button class="sw${(g.color || '') === v ? ' on' : ''}" data-gcolor="${esc(v)}" data-gid="${g.id}" title="${esc(name)}" style="background:${hex || '#fff'}"${locked ? ' disabled' : ''}>${v ? '' : '<span class="none"></span>'}</button>`;
  return `<div class="field"><span>Color</span><div class="sw-grid${locked ? ' locked' : ''}">${sw('', 'None', null)}${GROUP_COLORS.map(([v, n, h]) => sw(v, n, h)).join('')}</div></div>`;
}
// A linked group's color, as a chip (REV-100), or nothing when it has none.
function groupChipHtml(g) {
  const c = GROUP_COLORS.find(([v]) => v === g.color);
  return c ? `<div class="field inline"><span>Color</span><span class="val"><span class="sw-chip" style="background:${c[2]}"></span> ${esc(c[1])}</span></div>` : '';
}
// A group's own panel (LRU-152): name, color, pin count, hidden, and its sub-groups.
function groupPanelHtml(c, group, n, sub, back) {
  const lay = boxLayout(c), hid = lay.hidden.get(group.id) || 0, locked = lruLocked(c);
  const tip = infoTip('A group gathers pins by what they do (power, RS-232, ARINC 429...), the way a manual\'s interconnect drawings do. Inside each connector a group\'s pins sit together, with a blank row before the next group, and a group can span connectors. Drag its name on the box to move it.<br><br>Its <b>color</b> is the only color an LRU uses: it colors its sub-groups\' bars. A <b>sub-group</b> (an RS-232 port, say) is pins inside the group that always stay together, tied by a bar; pick some of the group\'s pins and press <kbd>Ctrl</kbd><kbd>G</kbd> to make one.<br><br><b>Hide unused</b> stops drawing its pins that have no wire; <b>Show unused</b> brings them back. A template\'s <i>Unused</i> group starts hidden. Removing a group keeps its pins. On a linked LRU a group comes from the template: it can be moved and reset.');
  const ref = locked ? refGroup(c, group.id) : null;
  const name = `<label class="field"><span>Name</span><input data-gname="${group.id}" value="${esc(group.name)}" placeholder="group" aria-label="Group name"${locked ? ROLOCK : ''}></label>`;
  // inside a connector's panel it's one section; picked alone it has the title and label sections
  const gk = groupConn(c, group.id), klink = gk && `<button class="link" data-cpick="${gk.id}" title="Pick the connector's pins">${esc(gk.name || 'Connector')}</button>`;
  const html = (sub ? '' : titleSec(`Group${tip}`, crumbLine(esc(group.name || 'Group'), [klink, back])) + labelSec(name))
    + (sub ? sec : foldSec)(`${sub ? secHead('Group', tip) : secHead('Properties')}
    ${sub ? name : ''}
    ${locked ? groupChipHtml(group) : groupColorsHtml(group)}
    <div class="field inline"><span>Pins</span><span class="val">${n}${hid ? `, ${hid} hidden` : ''}</span></div>
`, sub ? '' : 'group-props') + childListSec('subs', 'Sub-groups', (group.subs || []).map((s) => ({ ids: memberPins(c, 'sub', s.id), name: s.name, part: { key: 'sub', id: s.id } })), c)
    + pinListSec(c, 'group', group.id, !(group.subs || []).length);
  return { html, btns: `${resetLayoutBtn(c, memberPins(c, 'group', group.id))}${locked ? '' : `<button data-gremove="${group.id}" title="Remove the group; its pins stay, ungrouped">Ungroup</button>`}` };
}
// A sub-group's own panel: name, its group, pin count, hidden.
function subPanelHtml(c, s, g, n, sub, back) {
  const locked = lruLocked(c);
  const tip = infoTip('A sub-group is pins inside a group that always stay together (LRU-36), tied by a thin bar in the group\'s color. With all its pins picked it moves as one, by drag, arrow keys or Other side, and <kbd>Ctrl</kbd>-drag takes it to another group; its pins moved on their own reorder inside it. Its name sits by its bar while the LRU is selected; click it to pick its pins, or drag it. <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>G</kbd> takes picked pins out of it. A pin shared by several sub-groups belongs to the group itself, drawn after them.');
  const ref = locked ? refSub(c, s.id) : null;
  const glink = `<button class="link" data-gpick="${g.id}" title="Pick all the group's pins">${esc(g.name)}</button>`;
  const name = `<label class="field"><span>Name</span><input data-sname="${s.id}" value="${esc(s.name)}" placeholder="sub-group" aria-label="Sub-group name"${locked ? ROLOCK : ''}></label>`;
  const sk = groupConn(c, g.id), sklink = sk && `<button class="link" data-cpick="${sk.id}" title="Pick the connector's pins">${esc(sk.name || 'Connector')}</button>`;
  const html = (sub ? '' : titleSec(`Sub-group${tip}`, crumbLine(esc(s.name || 'Sub-group'), [glink, sklink, back])) + labelSec(name))
    + (sub ? sec : foldSec)(`${sub ? secHead('Sub-group', tip) : secHead('Properties')}${sub ? `<p class="insp-note">In ${glink}</p>` : ''}
    ${sub ? name : ''}
    <div class="field inline"><span>Pins</span><span class="val">${n}</span></div>
`, sub ? '' : 'sub-props')
    + pinListSec(c, 'sub', s.id, true)
    // how this job sets up the port the sub-group is (REV-240): this drawing's, never the template's
    + (sub ? '' : sec(`${secHead('Configuration', infoTip('How this port is set up on this job, as the installer enters it in the unit\'s configuration, for example <i>RS-232 1: MapMX</i>. It belongs to this drawing, not the template.'))}<label class="field"><textarea data-subcfg="${esc(s.id)}" rows="2" aria-label="Configuration" placeholder="e.g. MapMX, 9600 baud">${esc(c.subCfg?.[s.id] || '')}</textarea></label>`));
  return { html, btns: `${resetLayoutBtn(c, memberPins(c, 'sub', s.id))}${locked ? '' : `<button data-sremove="${s.id}" title="Remove the sub-group; its pins stay in the group">Ungroup</button>`}` };
}
// One pin's own fields (LRU-153): number, function, its configured function, then the shared ones.
// On a linked LRU the function, notes and configured function are this job's (each with the
// template's value and Reset when overridden); the rest is locked.
function onePinHtml(c, p) {
  const opts = p.opts || [], locked = lruLocked(c), r = locked ? refPin(c, p.id) : null;
  const cfgTip = infoTip('A configurable pin (LRU-28) lists the functions the manual allows. Until one is chosen the box shows the generic function; once chosen, or written in, the box shows it with a <i>cfg</i> mark. Each LRU is set on its own.');
  const listId = `cfg-opts-${c.id}`;
  const o = r ? pinOverrides(c, p) : {};
  const stateLine = r && o.state !== undefined ? ovLine(optName(PIN_STATES, o.state || 'used'), { k: 'state', pin: p.id }) : '';
  // (a linked pin's number is the template's, named in the title's path: no field for it, REV-99)
  return labelSec(`${locked ? '' : `<label class="field"><span>Number</span><input data-bind="pinlabel" value="${esc(p.label)}" placeholder="e.g. 12"></label>`}
    ${c.mate ? '' : `<label class="field"><span class="field-title">Function${infoTip('The function of the pin as the manual writes it, for example <i>RS-232 OUT 1</i>; the box shows it beside the pin. On a linked LRU this job can change it: the function from the template stays below it, with <b>Reset</b> once changed.')}</span><input data-bind="pinfunc" value="${esc(p.func)}" placeholder="e.g. 28V PWR"></label>`}
    ${r ? ovLine(r.func || '', { k: 'func', pin: p.id }, 'func', o.func !== undefined) : ''}
    ${stateLine ? `<div class="field"><span>State</span><span class="val">${esc(optName(PIN_STATES, p.state || 'used'))} on this job</span>${stateLine}</div>` : ''}`)
    + foldSec(`${secHead('Properties')}
    ${opts.length || p.cfg || p.state === 'config' ? `<label class="field"><span class="field-title">Configured as${cfgTip}</span><input data-bind="pincfg" list="${listId}" value="${esc(p.cfg || '')}" placeholder="not set: shows ${esc(p.func || 'the function')}" autocomplete="off"><datalist id="${listId}">${opts.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
    ${r ? ovLine('not set', { k: 'cfg', pin: p.id }, 'cfg', !!p.cfg) : ''}
    ${locked ? '' : textField('Possible functions', 'pinopts', opts.join('; '), 'from the manual, separated by ;')}` : ''}
    ${pinFieldsHtml([p], locked)}
    ${r ? ovLine(r.notes || '', { k: 'notes', pin: p.id }, 'notes', o.notes !== undefined) : ''}`, 'pin-props'); // (the state's Reset is out of the fold, REV-298)
}
// What a pin is wired to (LRU-153, LRU-107): its wires, and every far end (LRU, connector, pin,
// function, or another part), worked out on the whole master as the tables do (js/panels.js).
function pinWiring(c, pid) {
  return withMaster(() => {
    const doc = state.doc, nets = buildNets(doc), ref = { c: c.id, p: pid };
    const wires = doc.wires.filter((w) => [w.a, w.b].some((r) => r.c === c.id && r.p === pid)).map(tpWireInfo);
    const named = (r, text, other) => {
      const e = tpEndInfo(doc, nets, r, other);
      return { box: e.box, where: e.box ? `${e.lru} ${e.conn ? `${e.conn}-` : ''}${e.pin}` : text, fn: e.box ? e.fn : '' };
    };
    const far = tpFarEnds(doc, nets, ref).map((f) => ({ ref: f.ref, ...named(f.ref, f.text, ref) }));
    // this end, named the way its far ends are, so a tooltip can show both alike (REV-35)
    const self = tpIsBox(c) ? named(ref, '', null) : null;
    return { wires, far, self };
  });
}
const refKey = (r) => `${r.c}:${r.p}`;
// The one-pin panel's wiring: each wire (number, gauge, color) and each far end, with a jump to it.
function pinWiringHtml(c, p) {
  const { wires, far } = pinWiring(c, p.id);
  const tip = infoTip('The wires on this pin, and what they reach at the far end: another LRU\'s pin (its connector, number and function) or another part. Splices and junctions are followed through. Click the far end to select it, picking the pin on an LRU, and bring it into view.');
  const wireRows = wires.map((wi) => `<div class="field inline"><span>Wire</span><span class="val">${esc(tpWireText(wi) || 'no number')}</span></div>`).join('');
  const farRows = far.map((f) => `<div class="field inline far-end"><span>Far end</span><span class="val"><button class="link" data-farjump="${esc(refKey(f.ref))}" title="Jump to the far end">${esc(f.where)}</button>${f.fn ? ` <span class="muted">${esc(f.fn)}</span>` : ''}</span></div>`).join('');
  const body = wireRows || farRows ? wireRows + farRows : '<p class="insp-note">Not connected.</p>';
  return sec(`${secHead('Wire and far end', tip)}${body}`);
}
// Select a far end and pan it into view: an LRU is selected with that pin picked; any other part is
// selected. A far end outside the current view says so.
function jumpToRef(key) {
  const i = key.indexOf(':'), c = getComp(Number(key.slice(0, i))), pid = key.slice(i + 1);
  if (!c) { notify('The far end is not in this view.'); return; }
  // the pin we came from, so both ends of the connection are framed (REV-311)
  const from = boxPicks(), fromPts = from ? from.pins.map((id) => pinWorld({ c: from.comp.id ?? from.comp, p: id })) : [];
  state.pick = null;
  selectOnly({ t: 'comp', id: c.id });
  if (tpIsBox(c)) pickPins(c, [pid]);
  const b = worldBounds(c);
  frameWorld([pinWorld({ c: c.id, p: pid }) || { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, ...fromPts], { ifNeeded: true, maxZoom: 2 });
  emit(); invalidate();
  state.canvas.focus();
}
// Hovering a connection mark shows what the pin is (LRU-107): its number, function and signal type,
// and what it connects to. A small rounded tooltip by the pointer; it follows the hover, and goes
// while anything is dragged.
let pinTipKey = '';
function updatePinTip(hide = false) {
  const stage = $('#stage');
  let el = $('#pin-tip');
  let h = state.hover;
  // a wire's free end is hovered as the wire's end (REV-38): its tooltip is the free point's
  if (h && h.t === 'splice') h = { t: 'pin', comp: h.comp, pin: '1' }; // a splice's tooltip is its point's
  if (h && h.t === 'wend') { const r = h.wire[h.end], fc = !isShieldPin(r) && getComp(r.c); h = isFreePoint(fc) ? { t: 'pin', comp: fc, pin: r.p } : null; }
  const on = !hide && h && h.t === 'pin' && h.comp && !state.drag && state.mouse.inside && (state.tool === 'select' || state.tool === 'wire');
  if (!on) { if (el) el.hidden = true; pinTipKey = ''; return; }
  if (!el) { el = document.createElement('div'); el.id = 'pin-tip'; el.setAttribute('role', 'tooltip'); stage.appendChild(el); }
  const c = h.comp, key = `${c.id}:${h.pin}`;
  if (key !== pinTipKey) {
    pinTipKey = key;
    // both ends of a connection in one style (REV-35): the place, then its function, muted
    const end = (where, fn) => `${esc(where)}${fn ? ` <span class="muted">${esc(fn)}</span>` : ''}`;
    // a wire's free end is on nothing: it is not connected, whatever wire it ends (REV-35)
    const loose = typeof looseEndOf === 'function' && looseEndOf({ c: c.id, p: h.pin });
    const { far, self } = loose ? { far: [] } : pinWiring(c, h.pin);
    const conn = far.length ? far.map((f) => end(f.where, f.fn)).join('<br>') : '<span class="muted">Not connected</span>';
    let head;
    if (loose) head = end('Free wire end');
    else if (tpIsBox(c)) {
      const p = c.pins.find((q) => q.id === h.pin);
      const sig = p && optName(SIGNAL_TYPES, p.sig);
      head = `${end(self?.where || `${tpBoxName(c)} ${p ? tpPinNum(c, p) : h.pin}`, self?.fn || (p && tpPinFunc(c, p).text))}${sig ? `<div class="muted">${esc(sig)}</div>` : ''}`;
    } else head = end(tpPartName(c, h.pin));
    // "To" only before something to go to (REV-40): an unconnected point just says so
    el.innerHTML = `${head}<div class="pt-conn">${far.length ? `<span class="muted">To</span> ` : ''}${conn}</div>`;
  }
  el.hidden = false;
  // beside the pointer, kept inside the stage
  const W = stage.clientWidth, H = stage.clientHeight, w = el.offsetWidth, ht = el.offsetHeight;
  // the pointer is measured on the canvas, which the view tabs push down inside the stage
  const mx = state.mouse.sx + state.canvas.offsetLeft, my = state.mouse.sy + state.canvas.offsetTop;
  let x = mx + 14, y = my + 16;
  if (x + w > W - 4) x = mx - 14 - w;
  if (y + ht > H - 4) y = my - 12 - ht;
  el.style.left = `${Math.max(4, x)}px`; el.style.top = `${Math.max(4, y)}px`;
}
// The panel for picked pins. It works out what the pick is: exactly one connector's pins show
// that connector, exactly one group's or sub-group's pins that group (both, if both match); one
// pin shows the pin; any other pick shows the pins with their closest common connector, group or
// sub-group, and the fields they share. A partial pick never shows its parent's own fields.
function boxPickHtml(c, picked, heldPart) {
  const pins = ['L', 'R'].flatMap((s) => sidePins(c, s)).filter((p) => picked.includes(p.id));
  const locked = lruLocked(c);
  // a part's panel opens only when the pick came from that part's own name, area or link, and
  // still holds just its pins (REV-347)
  // (a pick changed from an inspector list keeps the part of the panel that list is in, REV-360)
  const part = heldPart !== undefined ? heldPart : state.pick?.comp === c.id ? state.pick.part : null;
  const is = (key, id) => part?.key === key && part.id === id && pickIsExactly(c, picked, key, id);
  const conn = (c.conns || []).find((g) => is('conn', g.id));
  const group = (c.groups || []).find((g) => is('group', g.id));
  const subHit = !group && (c.groups || []).flatMap((g) => (g.subs || []).map((s) => ({ s, g }))).find(({ s }) => is('sub', s.id));
  const name = c.label || c.template?.name || (c.mate ? 'Connector' : 'Black box');
  // the title's path ends with the LRU's name, a link back to it (REV-77, REV-83)
  const back = `<button class="link" data-act="pick-none" title="Back to the LRU (Esc)">${esc(name)}</button>`;
  let html = '', partBtns = '';
  // the connector, group and sub-group the pick is exactly: each its own sections, their buttons
  // with the pick's at the end
  const add = (o) => { html += o.html; partBtns += o.btns; };
  pinListShown = false;
  try {
  if (conn) add(connPanelHtml(c, conn, pins, back));
  // (counts are the part's, hidden pins too: a hand pick holds only the drawn ones)
  if (group) add(groupPanelHtml(c, group, memberPins(c, 'group', group.id).length, !!conn, back));
  if (subHit) add(subPanelHtml(c, subHit.s, subHit.g, memberPins(c, 'sub', subHit.s.id).length, !!conn, back));
  } finally { pinListShown = null; }
  const exact = !!(conn || group || subHit);
  const actions = () => {
    const side = '<button data-act="p-side" title="Move the picked pins to the other side of the box. Pins in a connector stay in it, splitting it across the box. A sub-group moves whole.">Other side <kbd>←</kbd><kbd>→</kbd></button>';
    // a pair's pins (REV-226): no groups, connectors or sides to change, only hiding
    if (c.mate) return actsSec(hideShowRow(c, picked), actRow(partBtns));
    // on a linked LRU groups and connectors are the template's: only moves and Reset layout
    if (locked) return actsSec(hideShowRow(c, picked), actRow(`${side}${exact ? '' : resetLayoutBtn(c, picked)}`, 'wrap'), actRow(partBtns));
    const grouped = pins.some((p) => p.group);
    // Ctrl+G by context: pins sharing a group become a sub-group in it, others a new group
    const g = sharedGroup(c, picked);
    // (a whole group or sub-group picked: nothing to make of it, REV-67)
    const grp = subHit || group ? '' : `<button data-act="p-group" title="${g ? 'Make the picked pins a sub-group inside their group' : 'Make the picked pins a group'}">${g ? 'Sub-group' : 'Group'} <kbd>Ctrl</kbd><kbd>G</kbd></button>`;
    const ungrp = grouped && !exact ? '<button data-act="p-ungroup" title="Take the picked pins out one level: out of their sub-group, else out of their group (Ctrl+Shift+G)">Ungroup</button>' : '';
    return actsSec(hideShowRow(c, picked), actRow(`${grp}${conn ? '' : '<button data-act="p-conn" title="Make the picked pins a connector">Connector <kbd>Ctrl</kbd><kbd>J</kbd></button>'}${ungrp}${side}${exact ? '' : resetLayoutBtn(c, picked)}`, 'wrap'), actRow(partBtns));
  };
  if (pins.length === 1 && !exact) {
    const p = pins[0];
    const s = pinSub(c, p), g = boxGroup(c, p.group), k = boxConn(c, p.conn);
    // each one picks all its pins, as with several pins picked (REV-66)
    const plink = (key, o) => `<button class="link" data-${key}pick="${o.id}" title="Pick all its pins">${esc(o.name)}</button>`;
    const path = [s && plink('s', s), g && plink('g', g), k && plink('c', k), back];
    const tip = infoTip(`<kbd>↑</kbd><kbd>↓</kbd> move the pin up and down the box${locked ? ', within its connector' : ', in and out of connectors'}; <kbd>←</kbd><kbd>→</kbd> take it to the other side (a pin in a sub-group takes its sub-group along). <kbd>Enter</kbd> types its ${locked ? 'function' : 'number and function'} on the box${locked ? '' : ' (<kbd>Tab</kbd> switches between them)'}. The red <b>−</b> beside it on the box removes it: a linked LRU's pin is hidden instead.<br><br><b>Signal type</b> is data for checks and tables: it never colors the drawing.${locked ? '<br><br>On a linked LRU the function, notes and configured function are this job\'s: each shows the template\'s value with <b>Reset</b> when changed. The rest comes from the template.' : ''}`);
    html += `${titleSec(`Pin${tip}`, crumbLine(`Pin ${esc(p.label || p.func || '')}`.trim(), path))}
      ${onePinHtml(c, p)}
      ${pinLinksHtml(c, p)}
      ${pinWiringHtml(c, p)}
      ${actions()}`;
    return html;
  }
  // several pins: their shared fields, shown once
  if (exact) {
    // (no fields for all its pins at once: a pin's own fields are set on the pin, REV-187)
    html += `${linkSecHtml(c, picked)}${actions()}`;
    return html;
  }
  // the closest common parents: the connector, group and sub-group every picked pin shares
  const g = sharedGroup(c, picked);
  const s = g && pins.every((p) => p.sub && p.sub === pins[0].sub) ? pinSub(c, pins[0]) : null;
  const k = pins.every((p) => p.conn && p.conn === pins[0].conn) ? boxConn(c, pins[0].conn) : null;
  const link = (key, o) => `<button class="link" data-${key}pick="${o.id}" title="Pick all its pins">${esc(o.name)}</button>`;
  const path = [s && link('s', s), g && link('g', g), k && link('c', k), back];
  const tip = infoTip('The fields these pins share show once, and <i>mixed</i> where their values differ. Setting one sets it on every picked pin. Click a name above to pick all of its pins.<br><br><kbd>↑</kbd><kbd>↓</kbd> step the picked pins through the box, <kbd>←</kbd><kbd>→</kbd> take them to the other side, and dragging any of them moves them all; a sub-group always moves whole. <kbd>Del</kbd> removes them, as their − buttons do.');
  html += `${titleSec(`Pins${tip}`, crumbLine(plural(pins.length, 'pin'), path))}${foldSec(`${secHead('Properties')}${pinFieldsHtml(pins, locked)}`, 'pin-props')}${linkSecHtml(c, picked)}${actions()}`;
  return html;
}

// The label-side button: an arrow pointing to the side the label is on; a click moves it round
// clockwise (above, right, below, left).
const SIDE_NAMES = { N: 'above', E: 'to the right', S: 'below', W: 'to the left' };
const SIDE_TURN = { N: 0, E: 90, S: 180, W: 270 };
// Hide label (REV-214): an eye, crossed out while the label is hidden. The label keeps its text.
const EYE_ICON = (hidden) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>${hidden ? '<path d="M2.5 13.5 13.5 2.5"/>' : ''}</svg>`;
const hideLabelButton = (o, act) => `<button class="icon lpos${o?.labelHidden ? ' on' : ''}" data-act="${act}" title="${o?.labelHidden ? 'Label hidden (click to show it)' : 'Hide the label'}" aria-label="${o?.labelHidden ? 'Show label' : 'Hide label'}" aria-pressed="${o?.labelHidden ? 'true' : 'false'}">${EYE_ICON(!!o?.labelHidden)}</button>`;
// A label's position button (REV-417: a part's label and a split's reference alike): an arrow to
// its side, or, placed round (ang, degrees as drawn, REV-315), an orbit with the label on it where it
// sits. `act` its action, `hold` whether a press and hold places it round, `noun` and `round` name
// the label and what it goes round in the tooltip, `attrs` more attributes.
function labelPosButtonHtml({ act, side, ang = null, hold = true, noun = 'Label', round = 'the part', attrs = '' }) {
  const how = hold ? `; press and hold, then circle the pointer round the button, to place it anywhere round ${round}` : '';
  if (ang != null) {
    const a = ang * Math.PI / 180, px = 8 + Math.cos(a) * 5.2, py = 8 + Math.sin(a) * 5.2;
    return `<button class="icon lpos on" data-act="${act}"${attrs} title="${noun} round ${round} at ${((Math.round(-ang) % 360) + 360) % 360}° (click to put it back above, right, below or left${how})" aria-label="${noun} position: round ${round}">
    <svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="1.6 1.9" stroke-linecap="round"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><rect x="${(px - 2.6).toFixed(2)}" y="${(py - 1.8).toFixed(2)}" width="5.2" height="3.6" rx="1" fill="currentColor"/></svg>
  </button>`;
  }
  return `<button class="icon lpos" data-act="${act}"${attrs} title="${noun} ${SIDE_NAMES[side]} (click to move it round${how})" aria-label="${noun} position: ${SIDE_NAMES[side]}">
    <svg viewBox="0 0 16 16" width="16" height="16" style="transform:rotate(${SIDE_TURN[side]}deg)"><rect x="4.5" y="8.5" width="7" height="5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7V1.8M5.6 4.2 8 1.8l2.4 2.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>`;
}
function labelPosButton(c) {
  const radial = radialLabelOk(c);
  return hideLabelButton(c, 'lhide') + labelPosButtonHtml({ act: 'labelpos', side: labelSide(c), ang: radial && typeof c.labelAng === 'number' ? labelAngle(c) : null, hold: radial });
}
// Press and hold a label's position button (REV-315): after 300 ms the press point is a pivot, and
// the label goes round at the angle from it to the pointer until the button comes up. `get` and
// `set` read and write the label's angle (degrees as drawn): a part's, or a split reference's
// (REV-417). One undo step.
let labelHeld = false;
function labelHoldStart(e, b, get, set) {
  if (e.button !== 0) return;
  const x0 = e.clientX, y0 = e.clientY;
  let on = false, snap = null, lx = x0, ly = y0;
  const aim = () => {
    if (Math.hypot(lx - x0, ly - y0) < 4) return;
    const a = Math.round(Math.atan2(ly - y0, lx - x0) * 180 / Math.PI);
    if (get() !== a) { set(a); touch(); }
  };
  const timer = setTimeout(() => { on = true; snap = snapshot(); b.classList.add('on'); document.body.style.cursor = 'crosshair'; aim(); }, 300);
  const move = (ev) => { lx = ev.clientX; ly = ev.clientY; if (on) aim(); };
  const up = () => {
    clearTimeout(timer);
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
    if (!on) return;
    document.body.style.cursor = '';
    labelHeld = true; setTimeout(() => { labelHeld = false; }, 0); // the click that follows isn't one
    pushUndoIfChanged(snap);
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
}

// A text label's turn button: an arrow along the way it reads; a click turns it a quarter,
// clockwise (REV-105).
const TURN_NAMES = ['left to right', 'top to bottom', 'upside down', 'bottom to top'];
function textTurnButton(c) {
  const r = c.rot || 0;
  return `<button class="icon lpos" data-act="rotate" title="Reads ${TURN_NAMES[r]} (click to turn it)" aria-label="Text direction: ${TURN_NAMES[r]}">
    <svg viewBox="0 0 16 16" width="16" height="16" style="transform:rotate(${r * 90}deg)"><path d="M2 8h11M9.6 4.6 13 8l-3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>`;
}

// A text label's style (REV-106 to REV-109, REV-111): alignment, bold, italic, color, frame and
// leader, all one click each.
const ALIGN_ICON = (a) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">${[[2, 14], [a === 'left' ? 2 : a === 'right' ? 6 : 4, a === 'left' ? 10 : a === 'right' ? 14 : 12], [2, 14], [a === 'left' ? 2 : a === 'right' ? 8 : 5, a === 'left' ? 8 : a === 'right' ? 14 : 11]].map(([x0, x1], i) => `<path d="M${x0} ${3.5 + i * 3}H${x1}"/>`).join('')}</svg>`;
const ALIGN_NAMES = { left: 'Left', center: 'Centred', right: 'Right' };
function textStyleHtml(c) {
  const al = c.align || 'left';
  const aligns = Object.keys(ALIGN_NAMES).map((a) => `<button class="icon lpos${al === a ? ' on' : ''}" data-act="talign" data-v="${a}" title="${ALIGN_NAMES[a]}-aligned lines" aria-label="${ALIGN_NAMES[a]}" aria-pressed="${al === a}">${ALIGN_ICON(a)}</button>`).join('');
  const tog = (act, on, label, title) => `<button class="toggle${on ? ' on' : ''}" data-act="${act}" aria-pressed="${!!on}" title="${title}">${label}</button>`;
  const colors = TEXT_COLORS.map(([v, name, hex]) => `<button class="sw${(c.color || '') === v ? ' on' : ''}" style="--c:${hex}" data-act="tcolor" data-v="${v}" title="${name}" aria-label="${name}"></button>`).join('');
  return `${secHead('Style')}
    <div class="chip-row">${aligns}${tog('tbold', c.bold, '<b>B</b>', 'Bold')}${tog('titalic', c.italic, '<i>I</i>', 'Italic')}</div>
    <div class="chip-row">${colors}</div>
    <div class="chip-row">${tog('tframe', c.frame, `${c.frame ? '✓ ' : ''}Frame`, 'A rounded box round the text')}${tog('tleader', c.leader, `${c.leader ? '✓ ' : ''}Leader`, 'A line from the label to an end mark; select the label and drag the end to aim it, or drag the line to bend it')}</div>
    ${c.leader ? `<div class="chip-row">${leaderEndButtons(c.leaderEnd ?? c.leader.end ?? 'dot')}</div>` : ''}`;
}
// A leader's end mark (REV-396): dot, box, arrow or none
const LEADER_END_NAMES = { dot: 'Dot', box: 'Box', arrow: 'Arrow', none: 'No mark' };
const LEADER_END_ICON = {
  dot: '<circle cx="12" cy="8" r="2.6" fill="currentColor" stroke="none"/>',
  box: '<rect x="9.5" y="5.5" width="5" height="5" rx="1" fill="currentColor" stroke="none"/>',
  arrow: '<path d="M14.5 8 9 4.8v6.4z" fill="currentColor"/>',
  none: '',
};
function leaderEndButtons(on) {
  return Object.keys(LEADER_END_NAMES).map((k) => `<button class="icon lpos${on === k ? ' on' : ''}" data-act="tlend" data-v="${k}" title="Leader end: ${LEADER_END_NAMES[k]}" aria-label="Leader end: ${LEADER_END_NAMES[k]}" aria-pressed="${on === k}"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8H${k === 'arrow' ? 10 : k === 'none' ? 14 : 12}"/>${LEADER_END_ICON[k]}</svg></button>`).join('');
}
// The drawing-wide variables a text label can hold (REV-110, REV-113): like any label's, each
// field's title can be dragged into the text. The drawing's name and the date only show here; the
// revision is the drawing's, edited here.
function textVarsHtml() {
  const ro = (k) => `<div class="field inline">${varTitle(k)}<span class="val">${esc(TEXT_VARS[k].value()) || '<span class="muted">none</span>'}</span></div>`;
  return `${ro('file')}${ro('date')}
    <label class="field">${varTitle('rev')}<input data-bind="docrev" value="${esc(masterDoc().rev || '')}" placeholder="e.g. A" autocomplete="off" spellcheck="false"></label>`;
}

// A wire's (or cable's) label buttons: turn the text over, and move it above, below or onto the line.
// `p` prefixes the actions: wl for a wire, cl for a cable.
function wireLabelButtons(w, p = 'wl', noun = 'wire', hide = true) {
  const flipped = !!w.labelFlip, side = w.labelSide === -1 ? 'below' : w.labelSide === 0 ? 'on' : 'above';
  const sideIcon = side === 'on'
    ? '<path d="M1.5 8h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="5.3" width="8" height="5.4" rx="1.2" fill="currentColor"/>'
    : `<g style="transform:rotate(${side === 'below' ? 180 : 0}deg);transform-origin:8px 8px"><path d="M1.5 11h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="4" y="3" width="8" height="4.5" rx="1.2" fill="currentColor"/></g>`;
  return (hide ? hideLabelButton(w, `${p}-hide`) : '') + `<button class="icon lpos" data-act="${p}-flip" title="Turn the label over (${flipped ? 'turned' : 'upright'})" aria-label="Turn label over">
      <svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 6.5a5 5 0 0 1 9.2-1.6M13 9.5a5 5 0 0 1-9.2 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12.6 1.8v3.3H9.3M3.4 14.2v-3.3h3.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <button class="icon lpos" data-act="${p}-side" title="Label ${side === 'on' ? 'centred on' : side} the ${noun} (click to move it: top, centre, bottom)" aria-label="Label position: ${side === 'on' ? 'centred on' : side} the ${noun}">
      <svg viewBox="0 0 16 16" width="16" height="16">${sideIcon}</svg>
    </button>${labelCopyButtons(w, p, noun)}`;
}
// A copy of the label on another stretch (REV-314), and taking the copies away again. Alt-drag a
// label on the canvas pulls a copy off it; Alt-click a copy takes it away.
function labelCopyButtons(o, p, noun) {
  const n = o.labelCopies?.length || 0;
  const add = `<button class="icon lpos" data-act="${p}-copy" title="Add a copy of the label on the longest stretch of the ${noun} without one (or Alt-drag the label)" aria-label="Add a label copy">
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="2" width="8" height="5" rx="1.2"/><rect x="6.5" y="9" width="8" height="5" rx="1.2"/><path d="M12.5 2v4.4M10.3 4.2h4.4"/></svg>
    </button>`;
  const del = n ? `<button class="icon lpos" data-act="${p}-uncopy" title="Take away the label's ${n} cop${n === 1 ? 'y' : 'ies'} (or Alt-click a copy)" aria-label="Remove label copies">
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="2" width="8" height="5" rx="1.2"/><rect x="6.5" y="9" width="8" height="5" rx="1.2" stroke-dasharray="2 2"/><path d="M10.3 4.2h4.4"/></svg>
    </button>` : '';
  return add + del;
}

// Parts attached pin to pin: how many, and a way to pull this one off.
function jointsHtml(c) {
  const n = isPointish(c) ? 0 : jointsOf(c).size;
  if (!n) return '';
  return sec(`${secHead('Attached', infoTip('Attached parts move together. <kbd>Ctrl</kbd>-drag (or <kbd>Ctrl</kbd> and the arrows) moves just this one, off everything, its wires\' ends left loose behind; <kbd>Shift</kbd>-drag moves them without the nearest bend points of their wires. <b>Detach</b> pulls it off.'))}<p class="insp-note">Attached pin to pin to ${n} part${n > 1 ? 's' : ''}.</p>
    <div class="insp-actions"><button data-act="detach">Detach</button></div>`);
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
  // a click on an open bubble's (i) closes it (REV-195): no focus, so it doesn't open again
  document.addEventListener('mousedown', (e) => {
    const i = iconOf(e);
    if (!i || tipFor !== i || $('#tip-bubble').hidden) return;
    e.preventDefault();
    hideTip(); i.blur();
  }, true);
  document.addEventListener('focusin', (e) => { const i = iconOf(e); if (i) showTip(i); });
  document.addEventListener('focusout', (e) => { if (iconOf(e)) hideTipSoon(); });
}

// ---- template notes panel ----
// A templated box's notes open in their own panel, docked beside the inspector along the top of the
// canvas: wide enough to read, and editable (the box keeps its own copy). It stays open until its
// close button, the inspector's Notes button, or the Checks panel opening (REV-126); opening it
// closes Checks. Each spell of typing in it is one undo step.
let notesSnap = null;
function openNotes(c) {
  if (typeof checks !== 'undefined' && checks.panel) toggleChecksPanel(false);
  tplNotesFor = c.id;
  const p = $('#notes-panel');
  const tp = c.template || {};
  p.querySelector('.notes-title').textContent = [tp.maker, tp.name].filter(Boolean).join(' ') || 'Template';
  const ta = p.querySelector('textarea');
  ta.value = templateNotes(c);
  // a linked LRU's template notes are the template's: read here, changed through Edit template
  ta.readOnly = lruLocked(c);
  p.querySelector('.notes-kicker').textContent = ta.readOnly ? 'Template notes (read only)' : 'Notes';
  p.hidden = false;
  notesSnap = snapshot();
  placeNotes();
  ta.focus();
  ta.setSelectionRange(0, 0);
  ta.scrollTop = 0;
  inspSig = ''; refreshInspector();
}
function syncNotes() {
  const c = getComp(tplNotesFor), p = $('#notes-panel'), ta = p.querySelector('textarea');
  if (!c?.template) { closeNotes(); return; }
  ta.readOnly = lruLocked(c);
  p.querySelector('.notes-kicker').textContent = ta.readOnly ? 'Template notes (read only)' : 'Notes';
  if (document.activeElement !== ta && ta.value !== templateNotes(c)) ta.value = templateNotes(c);
}
function closeNotes() {
  if (tplNotesFor == null) return;
  tplNotesFor = null;
  $('#notes-panel').hidden = true;
  if (notesSnap) pushUndoIfChanged(notesSnap);
  notesSnap = null;
  if (document.activeElement?.closest?.('#notes-panel')) state.canvas.focus();
  inspSig = ''; refreshInspector();
}
// The side panels dock by one rule (REV-119, REV-124): in this order, the ones showing sit flush at
// the top of the canvas (under the top bar or the views bar), side by side with no gap, the first
// against the right edge. The inspector's place is its own CSS (it's always first when shown); the
// others get theirs here. Then every docked panel gets the same edges: a border only on a side that
// faces the canvas, and a corner rounded only where it floats over the canvas, not where it meets
// the screen's edge, the top, the bottom of the canvas (or the Tables panel) or a taller neighbour.
const DOCK_ORDER = ['inspector', 'notes-panel', 'checks-panel'];
const DOCK_R = '12px', DOCK_GAP = 8; // a gap between neighbours (REV-126)
const dockWatched = new WeakSet();
function dockPanels() {
  const stage = $('#stage');
  if (!stage) return;
  // any of them showing, hiding or changing size (or the stage's tabs or tables coming and going)
  // docks them again
  for (const e of [stage, ...DOCK_ORDER.map((id) => document.getElementById(id))]) {
    if (!e || dockWatched.has(e)) continue;
    dockWatched.add(e);
    new MutationObserver(() => dockPanels()).observe(e, { attributes: true, attributeFilter: e === stage ? ['class'] : ['hidden'] });
    if (e !== stage && typeof ResizeObserver === 'function') new ResizeObserver(() => dockPanels()).observe(e);
  }
  const sr = stage.getBoundingClientRect(), tables = stage.classList.contains('tables-open') ? ' - var(--tables-h, 0px)' : '';
  const shown = DOCK_ORDER.map((id) => document.getElementById(id)).filter((p) => p && !p.hidden);
  let prev = null;
  for (const p of shown) {
    if (p.id !== 'inspector') {
      p.style.left = 'auto';
      p.style.top = 'var(--tabs-h, 0px)';
      p.style.right = prev ? `${sr.right - prev.getBoundingClientRect().left + DOCK_GAP}px` : '0px';
      p.style.maxHeight = `calc(100% - var(--tabs-h, 0px)${tables})`;
      if (p.id === 'notes-panel') p.style.width = `${Math.max(280, Math.min(680, (prev ? prev.getBoundingClientRect().left - DOCK_GAP : sr.right) - sr.left - 70))}px`;
    }
    prev = p;
  }
  // the canvas's bottom: the Tables panel's top when it's open
  const tp = document.getElementById('tables-panel');
  const floor = tp && !tp.hidden && tp.offsetHeight ? tp.getBoundingClientRect().top : sr.bottom;
  // a corner is square only against the screen's edge, the top or the floor (REV-126); every side
  // that faces the canvas has its border
  shown.forEach((p, i) => {
    const r = p.getBoundingClientRect(), onFloor = r.bottom >= floor - 1, edge = i === 0;
    p.style.borderRadius = `0 0 ${edge || onFloor ? '0' : DOCK_R} ${onFloor ? '0' : DOCK_R}`;
    p.style.borderTop = '0';
    p.style.borderRight = edge ? '0' : '';
    p.style.borderLeft = '';
    p.style.borderBottom = onFloor ? '0' : '';
  });
}
const placeNotes = dockPanels;
function bindNotes() {
  const p = $('#notes-panel'), ta = p.querySelector('textarea');
  ta.addEventListener('input', () => {
    const c = tplNotesFor != null && getComp(tplNotesFor);
    if (!c?.template || lruLocked(c)) return;
    c.template.notes = ta.value;
    touch();
  });
  // typing in it is one undo step from focus to blur; leaving it doesn't close it (REV-126)
  ta.addEventListener('focus', () => { notesSnap = snapshot(); });
  ta.addEventListener('blur', () => { if (notesSnap) pushUndoIfChanged(notesSnap); notesSnap = null; });
  p.querySelector('.notes-close').addEventListener('click', () => closeNotes());
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); state.canvas.focus(); }
  });
  // the Notes button toggles: pressing it mustn't take focus from the text first (that would
  // close the panel, and the click would open it again)
  $('#inspector').addEventListener('mousedown', (e) => { if (e.target.closest('.notes-btn') && tplNotesFor != null) e.preventDefault(); });
  addEventListener('resize', dockPanels);
}

// Save as template, on a box built from scratch: the box it's open for, and the form's fields
// (kept here, not in the drawing, until saved).
let tplForm = null, tplDraft = null;
// The box whose template notes are shown. They stay hidden until asked for: they're reference
// (the source manual, caveats), not something to read every time the box is selected.
let tplNotesFor = null;
const sourceText = (s) => (s ? [s.title, s.document && `doc. ${s.document}`, s.revision && `rev. ${s.revision}`, s.ref].filter(Boolean).join(', ') : '');
// A linked LRU's title is its template (REV-77): the name, which is the box's {part} variable (drag
// it into the label), its version and where it's kept.
const tplTitle = (tp) => `${varTitle('part', tp.name)} <span class="ver">v${esc(tp.version)}</span> <span class="src">${tp.source === 'repo' ? 'Repo' : 'My templates'}</span>`;
// The template's make and model, part number and source, in a section of their own.
function templateInfoSec(c) {
  const tp = c.template;
  const mm = [tp.maker, tp.model && tp.model !== tp.name ? tp.model : ''].filter(Boolean).join(' · ');
  const src = sourceText(tp.ref);
  if (!mm && !tp.partNumber && !src) return '';
  const tip = infoTip('The template this LRU was placed from is named in the title, with its version and where it came from (<i>Repo</i>, built into the app, or <i>My templates</i>, saved in this browser). <b>Make</b> and <b>Source</b> are the template\'s: the maker and model, and the manual its data was taken from. <b>Open source</b> opens that manual when the template links to it.');
  return sec(`${secHead('Template', tip)}
    ${mm ? `<div class="field inline"><span>Make</span><span class="val">${esc(mm)}</span></div>` : ''}
    ${tp.partNumber ? `<div class="field inline"><span>Part number</span><span class="val">${esc(tp.partNumber)}</span></div>` : ''}
    ${src ? `<div class="field inline"><span>Source</span><span class="val">${esc(src)}</span></div>` : ''}`);
}
// The template's maker and model, a muted line under a linked LRU's title (REV-96).
function templateMakeLine(c) {
  const tp = c.template;
  const mm = [tp.maker, tp.model && tp.model !== tp.name ? tp.model : ''].filter(Boolean).join(' ');
  return mm ? `<div class="insp-crumbs muted" title="The template's maker and model">${esc(mm)}</div>` : '';
}
// Template notes and Open source (LRU-150): actions on the template behind a linked LRU.
function templateNoteButtons(c) {
  const tp = c.template, open = tplNotesFor === c.id, has = !!templateNotes(c).trim();
  // each only when the template has something for it (REV-96)
  return `${has ? `<button class="notes-btn${open ? ' on' : ''}" data-act="tpl-notes" aria-pressed="${open}" title="The template's notes: its source and anything to know (read only on a linked LRU)">Template notes</button>` : ''}${openSourceButton(tp)}`;
}
// Open source (LRU-150): the source document online when the template links to it, else a dialog
// with the source's details to look it up by. Disabled when the template names no source.
function openSourceButton(tp) {
  const s = tp.ref || {}, url = sourceUrl(s), any = SOURCE_KEYS.some((k) => String(s[k] || '').trim());
  const title = url ? `Open the source document in a new tab: ${url}` : any ? 'Show the source document\'s title, number, revision and table, to look it up' : 'The template names no source document';
  return any ? `<button data-act="tpl-source" title="${esc(title)}">Open source</button>` : '';
}
function openSource(c) {
  const s = c.template?.ref;
  if (!s || !SOURCE_KEYS.some((k) => String(s[k] || '').trim())) return; // no source: the button is off
  const url = sourceUrl(s);
  if (url) { window.open(url, '_blank', 'noopener'); return; }
  showSourceDialog(c);
}
// The source's details, the template notes, and a button that copies the document number.
function showSourceDialog(c) {
  const tp = c.template, s = tp.ref || {};
  const row = (k, v) => (v ? `<div class="src-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>` : '');
  const notes = templateNotes(c).trim();
  const el = document.createElement('div');
  el.className = 'prj-ask src-dlg';
  el.innerHTML = `<div class="prj-ask-card" role="dialog" aria-modal="true" aria-label="Source document">
    <div class="src-head"><b>Source document</b>${infoTip('The manual this LRU\'s pinout was taken from (LRU-5), as the template names it. Check pins against it before relying on them.<br><br>The template has no link to the document online, so look it up by its number. <b>Edit template</b> can add one: <b>Link</b>, under Source.')}</div>
    <div class="src-sub">${esc([tp.maker, tp.name].filter(Boolean).join(' '))} <span class="muted">v${esc(tp.version || '')}</span></div>
    ${row('Title', s.title)}${row('Document number', s.document)}${row('Revision', s.revision)}${row('Table or figure', s.ref)}
    ${notes ? `<div class="src-notes-k">Template notes</div><div class="src-notes">${esc(notes)}</div>` : ''}
    <div class="prj-ask-btns">${s.document ? '<button data-k="copy">Copy document number</button>' : ''}<button data-k="close" class="primary">Close</button></div></div>`;
  const done = () => { window.removeEventListener('keydown', onKey, true); el.remove(); state.canvas.focus(); };
  // keys go to the dialog only, never on to the canvas or the panel
  const onKey = (e) => {
    if (el !== [...document.querySelectorAll('.prj-ask')].pop()) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); done(); }
  };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-k]');
    if (e.target === el || b?.dataset.k === 'close') { done(); return; }
    if (b?.dataset.k === 'copy') {
      try { await navigator.clipboard.writeText(s.document); notify(`Copied ${s.document}`); } catch { notify('Could not copy: the browser refused'); }
    }
  });
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(el);
  el.querySelector('button.primary')?.focus();
}
// The template-level fields (TPL-4): while a template is edited in place, or before a box built
// from scratch is saved as one. `m` is c.edit.meta or the draft.
function metaFormHtml(m, head, tail = '') {
  const f = (title, key, ph, v = m[key]) => `<label class="field"><span>${esc(title)}</span><input data-tm="${key}" value="${esc(v || '')}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false"></label>`;
  const s = m.source || {};
  return sec(`${head}${f('Name', 'name', 'e.g. GTX 345')}
    <div class="field-pair">${f('Maker', 'maker', 'e.g. Garmin')}${f('Model', 'model', 'e.g. GTX 345R')}</div>
    <div class="field-pair">${f('Part number', 'partNumber', 'e.g. 011-03302-00')}${f('Version', 'version', '1.0')}</div>
    ${f('Keywords', 'keywords', 'searched by B, comma separated')}`, 'tpl-form')
    + sec(`${secHead('Source', infoTip('The manual the pinout came from (LRU-5). A wrong pin in a template becomes a wrong pin in every drawing made from it.<br><br><b>Link</b> (optional) is where the document is online: <b>Open source</b> on a placed LRU opens it.'))}
    ${f('Manual title', 'source.title', 'e.g. GTX 345 Installation Manual', s.title)}
    <div class="field-trio">${f('Document', 'source.document', '190-01499-02', s.document)}${f('Revision', 'source.revision', 'e.g. 12', s.revision)}${f('Table or figure', 'source.ref', 'Table 4-2', s.ref)}</div>
    ${f('Link', 'source.url', 'optional: https://… where it is online', s.url)}`, 'tpl-form')
    + sec(`${secHead('Template notes')}<label class="field"><textarea data-tm="notes" rows="3" aria-label="Template notes" placeholder="Caveats, what was checked, anything an installer should know">${esc(m.notes || '')}</textarea></label>${tail}`, 'tpl-form');
}
// The template form's fields: the selected box's template being edited (in the drawing, so undo
// covers it), or the draft for saving a box built from scratch. Keys are paths ('source.title').
function templateFormMeta() {
  const c = getComp(soleSel()?.id);
  return c?.edit ? c.edit.meta : c && tplForm === c.id ? tplDraft : null;
}
const metaGet = (m, path) => { const [a, b] = path.split('.'); return String((b ? m[a]?.[b] : m[a]) ?? ''); };
function metaSet(m, path, v) { const [a, b] = path.split('.'); if (b) m[a] = { ...(m[a] || {}), [b]: v }; else m[a] = v; }
// The bar over a box whose template is being edited in place (TPL-3).
function editBarHtml(c) {
  return sec(`<div class="teb-name"><span class="kicker">Editing template</span> <b>${esc(c.edit.meta.name || c.template.name)}</b></div>
    <div class="insp-actions"><button class="primary" data-act="tpl-edit-save" title="Write a new version of the template to My templates, and relink this LRU to it">Save template</button><button data-act="tpl-edit-cancel" title="Throw away the changes to the template">Cancel</button></div>`, 'tpl-edit-bar');
}
// The LRU's own panel, with no pins picked (LRU-150): reference designator, label and its position,
// the template (make, model, version, source), pins and hide unused, job notes, then Compare with
// template, Reset layout and Edit template, or Save as template on a box built from scratch.
// The LRU's panel (LRU-150): the title (its template, REV-77), the label (REV-78), then the
// template's details, the unit, its pins, configuration, job notes, attached parts and open
// warnings, then Views, Arrange and the actions (REV-79).
function lruPanelHtml(c, title, rot) {
  const tp = c.template, ed = c.edit, linked = !!tp && !ed;
  const labelOv = linked ? ovLine(c.ref?.label || '', { k: 'label' }, 'label', (c.label || '') !== (c.ref?.label || '')) : '';
  const posOv = linked && c.labelPos && c.labelPos !== 'N' ? ovLine('above', { k: 'labelPos' }) : '';
  const lrTip = infoTip('An LRU: a black box for one unit, with its connectors, pins and groups.<br><br>A <b>linked LRU</b> was placed from a template (or saved as one). The template\'s data, its connectors, pin numbers, pin properties, groups and links, is locked. This job\'s own data can change: the label and reference designator, layout, hidden parts, a pin\'s function and notes, configured functions, and hiding pins. Each change shows the template\'s value with <b>Reset</b>.<br><br><b>Edit template</b> unlocks the template\'s data on this LRU; <b>Save template</b> then writes a new version to My templates and relinks this LRU to it. Other LRUs keep their version until you take its changes with <b>Compare</b>.');
  let tplPart = '';
  if (ed) tplPart = metaFormHtml(ed.meta, secHead('Template', infoTip('The template being edited: its name, maker and model, part number, version and the keywords <kbd>B</kbd> searches. <b>Save template</b> writes them as a new version.')));
  else if (!tp && tplForm === c.id) {
    tplPart = metaFormHtml(tplDraft, secHead('Save as template', infoTip('Saved to My templates in this browser, where <kbd>B</kbd> finds it. The box then becomes a linked LRU: you are asked first.')),
      '<div class="insp-actions"><button data-act="tpl-save" class="primary">Save template…</button><button data-act="tpl-cancel">Cancel</button></div>');
  }
  // (a black box's make and model are in the Save as template form, REV-98)
  const acts = linked
    // Compare and Edit template first, so they share a row (REV-241); a newer version shows as a tag
    ? `<button data-act="tpl-compare" title="Compare with template: list this LRU's differences from its template${newerTemplateVersion(c) ? `, and version ${esc(newerTemplateVersion(c))}'s changes (available)` : ', and a newer version\'s changes'}">Compare${newerTemplateVersion(c) ? ` <span class="tpl-new">v${esc(newerTemplateVersion(c))}</span>` : ''}</button><button data-act="tpl-edit" title="Unlock the template's data on this LRU, to change the template itself">Edit template</button>${templateNoteButtons(c)}${movedPins(c).size ? '<button data-act="layout-reset" title="Put every pin back where the template has it">Reset layout</button>' : ''}`
    : !tp && tplForm !== c.id ? '<button data-act="tpl-open" title="Save this box to My templates; it becomes a linked LRU">Save as template…</button>' : '';
  return `${titleSec(title.replace(TIP_SLOT, lrTip), linked ? templateMakeLine(c) : '')}
    ${labelSec(`${labelField('label', 'Label', c.label, 'comp', c, 'e.g. GTN 750', labelPosButton(c))}${labelOv}${posOv}`)}
    ${ed ? editBarHtml(c) : ''}
    ${foldSec(`${secHead('Unit', infoTip(`This unit on this job: its reference designator in the drawing, and the part number and mod level of the unit fitted.${linked && tp.partNumber ? ' The template part number shows in the field until one is written in.' : ''}<br><br>${unitPinsHelp(c)}`))}
    <p class="insp-note">${unitCounts(c)}</p>
    ${textField('Reference designator', 'refdes', c.refdes || '', 'e.g. A12')}<p class="insp-note warn" data-refdup hidden>Another part in this drawing has the same reference designator.</p>
    <div class="field-pair">${textField('Unit part number', 'unitpn', c.unitPn || '', linked && tp.partNumber ? tp.partNumber : 'e.g. 011-03303-00')}${textField('Mod level', 'modlevel', c.modLevel || '', 'e.g. Mod 2')}</div>`, 'lru-unit')}
    ${tplPart}
    ${lruChildLists(c)}
    ${jointsHtml(c)}
    ${orderRow()}
    ${actsSec(actRow(acts), hideShowRow(c, c.pins.map((p) => p.id)), actRow(primaryBtn(c)), actRow(rot ? '<button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button>' : '<button data-act="mirror" title="Swap the connectors to the other sides; the box stays where it is (Shift+Tab)">Mirror</button>'), actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
}
// ---- Compare with template (LRU-2) ----
// A dialog listing a linked LRU's differences from its template: this job's overrides, each with
// Reset, and, when this browser has a newer version of the template, that version's changes, each
// taken on its own with Take. Nothing is ever applied without a click. Every Reset and Take is one
// undo step; the list follows undo and redo while it's open.
const cmpUI = { comp: null, newer: undefined, el: null, sig: '' };
async function openCompare(c) {
  cmpUI.comp = c.id; cmpUI.newer = undefined;
  renderCompare();
  const t = await newerTemplate(c);
  if (cmpUI.comp !== c.id) return;
  cmpUI.newer = t;
  renderCompare();
}
function closeCompare() {
  cmpUI.comp = null;
  cmpUI.el?.remove();
  cmpUI.el = null;
  window.removeEventListener('keydown', cmpKey, true);
  state.canvas.focus();
}
function cmpKey(e) {
  if (!cmpUI.el || document.querySelector('.prj-ask:not(.cmp-dlg)')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeCompare(); return; }
  // undo and redo still work with the list open; other keys stay out of the canvas
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); e.stopImmediatePropagation(); if (k === 'y' || e.shiftKey) redo(); else undo(); return; }
  if (!e.target.closest?.('.cmp-dlg')) e.stopImmediatePropagation();
}
function renderCompare() {
  if (cmpUI.comp == null) return;
  const c = getComp(cmpUI.comp);
  if (!c?.template || c.edit) { closeCompare(); return; }
  if (!cmpUI.el) {
    const el = document.createElement('div');
    el.className = 'prj-ask cmp-dlg';
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target.closest('[data-cmp-close]')) { closeCompare(); return; }
      const b = e.target.closest('button');
      const cc = getComp(cmpUI.comp);
      if (!b || !cc) return;
      if (b.dataset.ovreset) {
        const snap = snapshot();
        resetOverride(cc, JSON.parse(b.dataset.ovreset));
        if (snapshot() !== snap) { pushUndo(snap); touch(); }
      } else if (b.dataset.take != null && cmpUI.newer) {
        const all = b.dataset.take === '*';
        const want = all ? null : JSON.parse(b.dataset.take);
        const snap = snapshot();
        // one change, or every change in turn (each worked out again after the last). A change
        // taking it doesn't clear (one this LRU can't show the way the template has it) is tried
        // once and passed over, never again: Take all used to retry it 5000 times, rebuilding the
        // whole comparison each time, and the page froze (REV-337).
        const newer = normTemplate(cmpUI.newer), tried = new Set(), sig = (x) => `${x.kind}\u0002${x.key}\u0002${x.from}\u0002${x.to}`;
        let took = 0;
        for (let n = 0; n < 5000; n++) {
          const list = diffTemplates(refTemplate(cc), newer);
          const ch = all ? list.find((x) => !tried.has(sig(x))) : n ? null : list.find((x) => x.kind === want[0] && x.key === want[1]);
          if (!ch) {
            // nothing (left) that can be taken: link the LRU to the newer version
            if (all && !took && !list.length) { cc.template.version = cmpUI.newer.version; if (findMine(cmpUI.newer.id) === cmpUI.newer) cc.template.source = 'mine'; }
            break;
          }
          tried.add(sig(ch));
          // a pin's change is keyed by its connector's new name: renames go first (REV-337)
          if (!all) for (const r of list.filter((x) => x.kind === 'conn-rename')) takeTemplateChange(cc, cmpUI.newer, r);
          takeTemplateChange(cc, cmpUI.newer, ch);
          took++;
          if (!all) break;
        }
        if (snapshot() !== snap) { pushUndo(snap); touch(); }
      }
    });
    window.addEventListener('keydown', cmpKey, true);
    document.body.appendChild(el);
    cmpUI.el = el;
  }
  // (redrawn only when the drawing or the newer version changed, so a click is never lost)
  const sig = `${snapshot()}|${cmpUI.newer === undefined ? '?' : cmpUI.newer?.version || '-'}`;
  if (sig === cmpUI.sig && cmpUI.el.firstChild) return;
  cmpUI.sig = sig;
  const tp = c.template, ov = lruOverrides(c);
  const ovRows = ov.map((o) => `<tr><td>${esc(o.where)}</td><td>${esc(o.what)}</td><td>${esc(o.ref)}</td><td>${esc(o.cur)}</td><td><button class="link" data-ovreset="${esc(JSON.stringify(o.reset))}">Reset</button></td></tr>`).join('');
  let newer;
  if (cmpUI.newer === undefined) newer = '<p class="muted">Looking for a newer version…</p>';
  else if (!cmpUI.newer || cmpVersion(cmpUI.newer.version, tp.version) <= 0) newer = `<p class="muted">No newer version of ${esc(tp.name)} than v${esc(tp.version)} in the repo or My templates.</p>`;
  else {
    const t = cmpUI.newer, d = diffTemplates(refTemplate(c), normTemplate(t));
    const rows = d.map((x) => `<tr><td>${esc(x.what)}</td><td>${esc(x.from)}</td><td>${esc(x.to)}</td><td><button class="link" data-take="${esc(JSON.stringify([x.kind, x.key]))}" title="Take this change onto this LRU">Take</button></td></tr>`).join('');
    newer = d.length
      ? `<p>${esc(t.name)} <b>v${esc(t.version)}</b> (${findMine(t.id) === t ? 'My templates' : 'repo'}) differs from this LRU's v${esc(tp.version)} in ${plural(d.length, 'way')}. Take the changes you want, one by one; your overrides stay. Once all are taken, the LRU is linked to v${esc(t.version)}.</p>
        <div class="cmp-scroll"><table class="cmp-table"><thead><tr><th>What</th><th>v${esc(tp.version)}</th><th>v${esc(t.version)}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="prj-ask-btns"><button data-take="*" title="Take every change listed, as one undo step">Take all ${d.length}</button></div>`
      : `<p>${esc(t.name)} <b>v${esc(t.version)}</b> has no changes from this LRU's v${esc(tp.version)} beyond its version number.</p><div class="prj-ask-btns"><button data-take="*" title="Record that this LRU is at the newer version">Link to v${esc(t.version)}</button></div>`;
  }
  cmpUI.el.innerHTML = `<div class="prj-ask-card cmp-card" role="dialog" aria-modal="true" aria-label="Compare with template">
    <header><b>Compare with template</b> <span class="muted">${esc(c.label || tp.name)} · ${esc(tp.name)} v${esc(tp.version)}</span></header>
    <h4>This LRU's overrides</h4>
    ${ov.length ? `<div class="cmp-scroll"><table class="cmp-table"><thead><tr><th>Where</th><th>What</th><th>Template</th><th>This LRU</th><th></th></tr></thead><tbody>${ovRows}</tbody></table></div>` : '<p class="muted">None: this LRU is just as its template has it.</p>'}
    <h4>Newer version</h4>
    ${newer}
    <div class="prj-ask-btns"><button class="primary" data-cmp-close="1">Close</button></div>
  </div>`;
}

// Several wires selected (REV-1): the same fields as one wire, each set on all of them at once (one
// undo step). A field whose values differ shows "mixed".
const wireVal = (ws, f) => { const v = ws.map(f); return v.every((x) => x === v[0]) ? v[0] : MIXED; };
function multiWireHtml(ws, title = `${ws.length} wires selected`) {
  const n = ws.length, bundle = canBundle(ws), join = n === 2 && !!joinPoint(ws[0], ws[1]);
  const label = wireVal(ws, (w) => w.label || ''), gauge = wireVal(ws, (w) => w.gauge || '');
  const color = wireVal(ws, (w) => w.color || null), tracer = wireVal(ws, (w) => w.tracer || null);
  const shield = wireVal(ws, wireShielded);
  const mixed = '<span class="muted"> mixed</span>';
  const tip = infoTip(`Each field sets every selected wire, as one undo step; a field whose values differ shows <i>mixed</i> until you set it. The gauge arrows step each wire's own gauge.<br><br>Drag any of them to move them all; the arrow keys step them. ${kbd('Ctrl')}-click adds or removes one, ${kbd('Shift')}-click adds one. ${kbd('Ctrl')}-drag moves them alone, off everything they are connected to. ${kbd('Del')} deletes them all; ${kbd('Backspace')} clears their bend points; ${kbd('Esc')} clears the selection.${bundle ? '<br><br><b>Make cable</b> bundles the selected wires into one multi-conductor cable. Each wire keeps its ends, color, tracer, gauge and label; its bend points give way to the route of the cable.' : ''}${join ? '<br><br><b>Join wires</b> makes the two wires one, through the free point where their ends meet. The joined wire keeps the label and style of the first. Two wires that make a loop become one wire whose ends lie on the same spot, not connected: a wire never connects to itself.' : ''}`);
  return `${titleSec(`${title}${tip}`)}
    ${labelSec(labelField('wlabel', 'Label', label === MIXED ? '' : label, 'wire', ws[0], 'e.g. 22ga WHT/BLU', wireLabelButtons(ws[0])))}
    ${sec(`${secHead('Properties')}
    ${stepField('Gauge', 'gauge', 'wgauge', gauge === MIXED ? '' : gauge, 'e.g. 22', 'ga')}
    <div class="field"><span>${varTitle('color')}${color === MIXED ? mixed : ''}</span><div class="sw-grid">${swatches(color, 'icolor')}</div></div>
    <div class="field"><span>Tracer${tracer === MIXED ? mixed : ''}</span><div class="sw-grid">${swatches(tracer, 'itracer')}</div></div>
    ${shieldField(shield, 'wshield-toggle')}`)}
    ${orderRow()}
    ${actsSec(actRow(`${join ? '<button data-act="join-wires">Join wires</button>' : ''}${bundle ? '<button data-act="make-cable">Make cable</button>' : ''}<button data-act="tidy-route" title="Lay the route out square again">Tidy route</button><button data-act="clear-bends" title="Remove every bend point (Backspace)">Clear bends</button>`), actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
}
// Several items of different kinds (REV-135): only what they all have. The wires' fields when the
// rest is only splices on them; the part values (a rating, a light color, a text size) all the
// parts have; a text label's style when all are text labels. No rotating or mirroring (REV-134).
// Their labels (REV-278): one field for all of them (it shows the label they share, or mixed; what's
// typed sets every one, e.g. a common start to finish one by one), and the label buttons.
const multiParts = (items) => items.filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter((c) => c && !isPointish(c));
// The selected things with a label of their own: every part, splices and terminals too (REV-280),
// but not text labels (their text is the label) or notes blocks, and wires.
const labelParts = (items) => items.filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter((c) => c && !isFreePoint(c) && kindOf(c) !== 'text' && kindOf(c) !== 'notes');
const labelItems = (items) => [...labelParts(items), ...items.filter((it) => it.t === 'wire').map((it) => getWire(it.id)).filter(Boolean)];
function multiLabelSec(items) {
  const os = labelItems(items);
  if (os.length < 2) return '';
  const parts = os.filter((o) => o.a == null), ws = os.filter((o) => o.a != null), v = wireVal(os, (o) => o.label || '');
  const allHidden = os.every((o) => o.labelHidden);
  const hide = `<button class="icon lpos${allHidden ? ' on' : ''}" data-act="m-lhide" title="${allHidden ? 'Labels hidden (click to show them all)' : 'Hide all their labels'}" aria-label="${allHidden ? 'Show labels' : 'Hide labels'}" aria-pressed="${allHidden}">${EYE_ICON(allHidden)}</button>`;
  const pos = parts.length ? labelPosButton(parts[0]).replace(/^[\s\S]*?<\/button>/, '').replace('data-act="labelpos"', 'data-act="m-labelpos"').replace(/title="Label [^"]*"/, 'title="Move every part\'s label round (above, right, below, left)"') : '';
  const wl = ws.length ? wireLabelButtons(ws[0], 'wl', 'wire', false) : '';
  return labelSec(labelField('mlabel', 'Labels', v === MIXED ? '' : v, parts.length ? 'comp' : 'wire', os[0], 'mixed', hide + pos + wl));
}
function multiHtml(items) {
  const ws = items.filter((it) => it.t === 'wire').map((it) => getWire(it.id)).filter(Boolean);
  const parts = multiParts(items), splices = items.filter((it) => it.t === 'comp' && kindOf(getComp(it.id)) === 'node').length;
  const others = items.length - ws.length - parts.length - splices; // terminals
  const what = [parts.length + others && plural(parts.length + others, 'part'), ws.length && plural(ws.length, 'wire'), splices > 0 && plural(splices, 'splice')].filter(Boolean).join(', ');
  // wires with only splices on them: the wires' own panel, whose label field already sets them all
  if (ws.length && !parts.length && !others) return multiWireHtml(ws, `${what} selected`);
  const tip = infoTip('Only what every selected item has shows here; each field sets all of them, as one undo step, and shows <i>mixed</i> where they differ. <b>Labels</b> sets every one\'s label to what you type, say a common start you then finish one item at a time.<br><br>Drag any of them to move them all; the arrow keys step them. <kbd>Ctrl</kbd>-click adds or removes one, <kbd>Shift</kbd>-click adds one. <kbd>Ctrl</kbd>-drag moves them alone, off everything they are connected to; <kbd>Shift</kbd>-drag moves them without the nearest bend points of their wires. <kbd>Del</kbd> deletes them all; <kbd>Esc</kbd> clears the selection.');
  let body = '';
  if (parts.length && !ws.length) {
    // the values every part has, the first part's description of each
    const keys = partParams(parts[0]).filter((p) => parts.every((c) => partParams(c).some((q) => q.key === p.key)));
    const val = (key) => wireVal(parts, (c) => (c[key] != null ? String(c[key]) : ''));
    const params = keys.map((p) => (p.type === 'select' ? selectField(p, val(p.key) === MIXED ? '' : val(p.key))
      : stepField(p.title, p.key, `param:${p.key}`, val(p.key) === MIXED ? '' : val(p.key), `e.g. ${p.from}`, p.unit))).join('');
    if (parts.every((c) => kindOf(c) === 'text')) {
      // the style the labels share; a style they differ in shows off, and a click sets it on all
      const same = (k) => { const v = wireVal(parts, (c) => c[k] ?? null); return v === MIXED ? undefined : v ?? undefined; };
      body = `${params ? sec(params) : ''}${sec(textStyleHtml({ align: same('align') ?? (wireVal(parts, (c) => c.align || 'left') === MIXED ? 'mixed' : undefined), bold: same('bold'), italic: same('italic'), color: wireVal(parts, (c) => c.color || '') === MIXED ? 'mixed' : same('color'), frame: same('frame'), leader: parts.every((c) => c.leader) || undefined, leaderEnd: wireVal(parts.filter((c) => c.leader), (c) => c.leader.end || 'dot') === MIXED ? 'mixed' : parts.find((c) => c.leader)?.leader.end || 'dot' }))}`;
    } else if (params) body = sec(`${secHead('Properties')}${params}`);
  }
  return `${titleSec(`${what} selected${tip}`)}${multiLabelSec(items)}${body}
      ${orderRow()}
    ${actsSec(ws.length ? actRow('<button data-act="tidy-route" title="Lay the route out square again">Tidy route</button><button data-act="clear-bends" title="Remove every bend point of the selected wires (Backspace)">Clear bends</button>') : '', actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
}
// A section with nothing showing (its buttons all hidden in a view, say) goes, separator and all.
function hideEmptySections(el) {
  for (const s of el.querySelectorAll(':scope > .insp-section')) {
    s.hidden = false;
    s.hidden = ![...s.children].some((k) => k.offsetHeight > 0);
  }
}
function refreshInspector() {
  const el = $('#inspector');
  const items = inspItems();
  // the notes panel belongs to its box: it goes when the box is no longer what's selected
  // the notes stay open whatever is selected (REV-126); they go only with their box, and follow it
  // otherwise (undo, a linked LRU locked or opened for editing)
  if (tplNotesFor != null) syncNotes();
  // a picked connector face (views.js, REV-185): its own panel
  if (!items.length && state.tool === 'select' && typeof vw !== 'undefined' && vw.faceSel && typeof faceInspectorHtml === 'function') {
    const sig = `face:${vw.faceSel.c}:${vw.faceSel.g}:${JSON.stringify(getComp(vw.faceSel.c)?.faceAt || {})}`;
    el.hidden = false;
    if (sig !== inspSig) { inspSig = sig; el.innerHTML = faceInspectorHtml(); }
    return;
  }
  if (!items.length || state.tool !== 'select') { el.hidden = true; inspSig = ''; return; }
  // mid-drag the panel holds still (attachments and the like are only settled on the drop)
  if (state.drag?.conn && !el.hidden && inspSig) { syncInspectorValues(); return; }
  el.hidden = false;
  const sig = `${selectionSig()}|${listHold ? 'hold' : ''}|${lockTargets().map((c) => (isLocked(c) ? 1 : 0)).join('')}`; // a list's hold keeps its panel (REV-258); a lock redraws it (REV-403)
  if (sig === inspSig) { syncInspectorValues(); return; }
  inspSig = sig;
  let html = '';
  const cbSel = selectedCable(items);
  if (cbSel && items.length > 1 && items.every((it) => it.t === 'wire') && items.length === cableMembers(cbSel).length && isCableSel(cbSel)) {
    const n = cableMembers(cbSel).length;
    html = `${titleSec(`Cable <span class="muted">${n} conductor${n > 1 ? 's' : ''}</span>${infoTip('Click a single conductor to change its color or label. Drag along the cable to add a route point.')}`)}
      ${labelSec(cableLabelField(cbSel))}
      ${sec(`${secHead('Properties')}${cableFields(cbSel, false)}`)}
      ${calloutSecHtml(cbSel, true)}
      ${orderRow()}
    ${actsSec(actRow('<button data-act="add-cond">Add conductor</button><button data-act="tidy-route" title="Lay the route out square again">Tidy route</button><button data-act="clear-bends" title="Remove every bend point (Backspace)">Clear bends</button>'), actRow(`${calloutButtons(cbSel, true)}`), actRow(PICK_CONDS), actRow('<button data-act="delete" class="danger">Delete cable</button>'))}`;
  } else if (pickedCables(items).length > 1) {
    html = multiCableHtml(pickedCables(items));
  } else if (items.length > 1 && items.every((it) => it.t === 'wire')) {
    html = multiWireHtml(items.map((it) => getWire(it.id)).filter(Boolean));
  } else if (items.length > 1) {
    html = multiHtml(items);
  } else {
    const it = items[0];
    if (it.t === 'comp') {
      const c = getComp(it.id);
      if (!c) { el.hidden = true; return; }
      const r = resolveSeq(c.seq);
      const rot = symbolFor(c).rotatable;
      const tp = c.template;
      const pk = r.kind === 'box' ? boxPicks() : null;
      // the part's name is its {part} variable: drag it into the label. A linked LRU's title is
      // its template (REV-77).
      const title = tp ? `${tplTitle(tp)}${TIP_SLOT}`
        : `${varTitle('part', r.name)}${TIP_SLOT}<span class="seq">${[...c.seq].map(kbd).join('')}</span>`;
      const params = partParams(c).map((p) => (p.type === 'select' ? selectField(p, c[p.key])
        : stepField(p.title, p.key, `param:${p.key}`, c[p.key] ?? '', `e.g. ${p.from}`, p.unit))).join('') + switchPosField(c);
      const tip = r.kind === 'box' ? infoTip('Hover either side of the box and click <b>+</b> (or press <kbd>+</kbd>) to add one pin: it\'s picked, and its number opens for typing. <kbd>Tab</kbd> switches between its number and function, <kbd>Enter</kbd> keeps it, <kbd>Ctrl</kbd><kbd>Enter</kbd> keeps it and adds the next one below, and <kbd>Esc</kbd> stops (a pin left with no number and no function goes). A pin needs a number or a function: one left with neither isn\'t made.<br><br>Drag a connector\'s or group\'s name up or down to move it freely (it pushes the ones below; <kbd>Shift</kbd> reorders, <kbd>Ctrl</kbd> moves it into or out of a connector).<br><br>Hover a pin and click its red <b>−</b> to remove it. Drag a pin\'s leader to move it, in or out of connectors. With pins picked, the arrow keys move the pins instead of the box.<br><br><b>Save as template</b> saves the box to My templates and makes it a linked LRU.') : '';
      // a pick made from an inspector list keeps the panel that list is in, so more rows can be
      // Ctrl- or Shift-clicked (REV-258); the panel the pick itself would show comes back once the
      // pick changes some other way
      const held = r.kind === 'box' && listHold?.comp === c.id ? listHeld(c, pk && pk.comp === c ? pk.pins : []) : undefined;
      if (r.kind === 'box' && ((pk && pk.comp === c && held !== null) || held)) html = (c.edit ? editBarHtml(c) : '') + (held ? boxPickHtml(c, held.pins, held.part) : boxPickHtml(c, pk.pins)); // (the bar goes first, pinned: orderSections, REV-332)
      else if (c.mate) html = matePanelHtml(c, title, rot); // a plug and receptacle pair (REV-226)
      else if (r.kind === 'box') html = lruPanelHtml(c, tp ? title : title.replace(TIP_SLOT, tip), rot); // with its open warnings (LRU-150)
      else if (r.kind === 'node') {
        // a splice (REV-41): its label, and Delete. It's part of its wire, so no layer order, no
        // rotating or mirroring, and no letter code
        const stip = infoTip('Drag the splice to move it along with its point on the wire. ' + kbd('Ctrl') + '-drag it to start a new wire from it. To take a wire off the splice, select that wire and drag its end away. Double-click the splice or its label to edit the label.');
        html = `${titleSec(`${varTitle('part', 'Splice')}${stip}`)}
        ${labelSec(labelField('label', 'Label', c.label, 'comp', c, 'e.g. SP1', labelPosButton(c)))}
    ${actsSec(actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
      }
      else if (r.kind === 'notes') html = notesInspectorHtml(c); // REV-148
      else if (r.kind === 'flag') html = flagInspectorHtml(c);
      else if (r.kind === 'text') {
        // a free text label (REV-105): its text, which way it reads, its size; no label of its own
        const ttip = infoTip(`Type the text; ${kbd('Enter')} starts a new line, ${kbd('Esc')} leaves the field. ${kbd('Tab')} (or the turn button) turns it a quarter, through all four directions. Drag it like any part; double-click it to edit its text.`);
        html = `${titleSec(`Text label${ttip}`)}
        ${labelSec(`<div class="field"><span>Text</span>${tokWrap(`<div class="tok-field" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Text" data-bind="ctext" data-multi="1" data-placeholder="Text">${tokHtml(c.text ?? '', 'text', c)}</div>`, 'ctext')}</div><div class="field-row">${textTurnButton(c)}</div>`)}
        ${sec(`${textVarsHtml()}${params}`)}
        ${sec(textStyleHtml(c))}
        ${orderRow()}
    ${actsSec(c.leader?.pts?.length ? actRow('<button data-act="clear-bends" title="Remove every bend of the leader (Backspace)">Clear bends</button>') : '', actRow('<button data-act="delete" class="danger">Delete</button>'))}`;
      }
      else html = `${titleSec(title.replace(TIP_SLOT, tip))}
        ${labelSec(labelField('label', 'Label', c.label, 'comp', c, `e.g. ${r.kind === 'box' ? 'GTN 750' : 'SW1'}`, labelPosButton(c)))}
        ${tp ? templateInfoSec(c) : ''}
        ${params ? sec(`${secHead('Properties')}${params}`) : ''}
        ${jointsHtml(c)}
        ${orderRow()}
    ${actsSec(actRow(tp && !c.edit ? templateNoteButtons(c) : '', 'wrap'), actRow(`${rot ? '<button data-act="rotate">Rotate</button><button data-act="mirror">Mirror</button>' : ''}<button data-act="delete" class="danger">Delete</button>`))}`;
    } else if (it.t === 'wire') {
      const w = getWire(it.id);
      if (!w) { el.hidden = true; return; }
      const cb = w.cable != null ? getCable(w.cable) : null;
      // a view's cable counts the master's conductors (REV-289)
      const n = cb ? masterConductors(cb) : 0;
      const solo = cb && isSolo(cb); // a shielded wire: still just a wire, with a shield
      const tip = cb && !solo ? infoTip('One conductor of a cable: its own label, gauge, color, tracer and shield, like any wire. <b>Own shield</b> shields just this conductor, inside the cable\'s shield: it shows round its leads where they leave the cable, and wires connect to its outer ends. Wire onto a lead to splice into it. The cable\'s own label, gauge and shield are in the cable\'s panel: click the cable band. Drag along the conductor lead to bend it; drag along the cable band to add a route point.')
        : infoTip('Drag a segment to bend it. Double-click a bend point to remove it. Drag the label along the wire. Drag an end to move it, onto another pin, wire or empty spot. ' + kbd('Ctrl') + '-drag an end to extend: a new wire from that point. ' + kbd('Shift') + '-drag an end to move every wire end on that point together; dropped on a pin that has wires, the two sets swap. New wires drawn with this wire selected copy all of it: color, tracer, gauge, label, label position and shield.');
      html = `${titleSec(`${solo ? 'Shielded wire' : cb ? `Conductor ${w.ci + 1} <span class="muted">of ${n}</span>` : 'Wire'}${tip}`)}
        ${labelSec(labelField('wlabel', 'Label', w.label, 'wire', w, 'e.g. 22ga WHT/BLU', wireLabelButtons(w)))}
        ${sec(`${secHead('Properties')}
        ${stepField('Gauge', 'gauge', 'wgauge', w.gauge || '', cb && !solo ? (cb.gauge ? `${cb.gauge} (cable)` : 'as the cable') : 'e.g. 22', 'ga')}
        <div class="field">${varTitle('color')}<div class="sw-grid">${swatches(w.color, 'icolor')}</div></div>
        <div class="field"><span>Tracer</span><div class="sw-grid">${swatches(w.tracer, 'itracer')}</div></div>
        ${shieldField(wireShielded(w), 'wshield-toggle', cb && !solo)}`)}
        ${calloutSecHtml(w, false)}
        ${orderRow()}
    ${actsSec(actRow(`${cb && !solo ? '<button data-act="add-cond">Add conductor</button>' : ''}<button data-act="tidy-route" title="Lay the route out square again">Tidy route</button><button data-act="clear-bends" title="Remove every bend point (Backspace)">Clear bends</button>`), actRow(calloutButtons(w, false)), actRow(`<button data-act="delete" class="danger">${cb && !solo ? 'Delete conductor' : 'Delete'}</button>`))}`;
    } else if (it.t === 'tp' || it.t === 'cp') {
      el.hidden = true; inspSig = ''; return; // nodes have no panel: double-click one to remove it
    } else if (it.t === 'bpin') {
      const c = getComp(it.id);
      const p = c?.pins.find((p) => p.id === it.pin);
      if (!p) { el.hidden = true; return; }
      html = `${titleSec(`Connection point${infoTip('<kbd>↑</kbd><kbd>↓</kbd> move the pin up and down the box, in and out of connectors; <kbd>←</kbd><kbd>→</kbd> take it to that side.')}`)}
        ${onePinHtml(c, p)}${pinLinksHtml(c, p)}`;
    }
  }
  // Rebuilding replaces every field, so a field being typed in or stepped keeps its focus and caret
  // (otherwise the next arrow key would go to the canvas and move the selection).
  const a = document.activeElement;
  const keep = el.contains(a) && a.matches('input[data-bind]') ? { bind: a.dataset.bind, s: a.selectionStart, e: a.selectionEnd } : null;
  // views.js: New view, Add to view, Remove from view (LRU-62 to 64)
  // the sections take their places by role (REV-77 to REV-79): Views, Arrange and the actions last
  const views = typeof viewInspectorHtml === 'function' ? viewInspectorHtml(items) : '';
  // the same panel rebuilt (same title) keeps where it was scrolled to (REV-335)
  const was = { top: el.scrollTop, title: el.querySelector('.title-sec')?.textContent ?? null };
  el.innerHTML = html + views;
  // the view buttons outside a view (REV-97) go into the panel's actions, before Delete
  const acts = el.querySelectorAll(':scope > .acts-sec');
  if (acts.length > 1) for (const x of [...acts].slice(1)) { acts[0].append(...x.querySelectorAll('button')); x.remove(); }
  // in a view, nothing that would add, delete, connect or disconnect is offered (REV-286)
  if (typeof vw !== 'undefined' && vw.id) {
    for (const b of el.querySelectorAll(VIEW_NO_ACTS.map((a) => `button[data-act="${a}"]`).join(','))) b.remove();
    for (const f of el.querySelectorAll('[data-bind="matecount"], [data-step-bind="matecount"]')) { f.disabled = true; f.title = 'Pins are added and removed on the Master tab'; }
  }
  lockInspector(el);
  orderSections(el);
  layoutActions(el);
  hideEmptySections(el);
  ensureBaseSections(el, items);
  orderSections(el);
  fitInspector();
  if (was.top && el.querySelector('.title-sec')?.textContent === was.title) el.scrollTop = was.top;
  // each field's own placeholder, for when it stops (or starts) being "mixed" (syncInspectorValues)
  el.querySelectorAll('[data-bind]').forEach((f) => { f.dataset.ph = f.dataset.placeholder ?? f.placeholder ?? ''; });
  syncMixed();
  syncHideCount();
  if (tipFor && !tipFor.isConnected) hideTip();
  // a Required box over pins that differ shows as neither ticked nor clear
  el.querySelectorAll('input[data-mixed]').forEach((x) => { x.indeterminate = true; });
  // a group just made with Ctrl+G: its name is ready to type
  if (state.focusGroup) {
    const id = CSS.escape(state.focusGroup), f = el.querySelector(`input[data-gname="${id}"], input[data-sname="${id}"]`);
    state.focusGroup = null;
    if (f) { f.focus(); f.select(); }
  }
  // a part (or a wire, REV-358) just placed: its label is ready to type (REV-348)
  if (state.focusLabel != null && soleSel()?.id === state.focusLabel) {
    const f = el.querySelector(`.tok-field[data-bind="${state.focusLabelBind || 'label'}"]`);
    state.focusLabel = null; state.focusLabelBind = null;
    if (f) {
      f.focus();
      const r = document.createRange(); r.selectNodeContents(f);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
  }
  placeNotes();
  const again = !document.activeElement?.closest?.('#inspector .tok-field') && keep && el.querySelector(`input[data-bind="${CSS.escape(keep.bind)}"]`);
  if (again) {
    const snap = inspSnap; // refocusing must not restart the field's undo step
    again.focus(); again.setSelectionRange(keep.s, keep.e);
    inspSnap = snap;
  }
}
// The value an inspector field (data-bind) edits on the selection: { get, set }, or null.
function bound(input) {
  const items = inspItems(), it = items[0];
  if (!it) return null;
  const b = input.dataset.bind;
  const nb = notesBound(b, it); // a notes block's title, a flag's text (REV-148)
  if (nb !== undefined) return nb;
  if (b === 'label') { const c = getComp(it.id); return c && { get: () => c.label, set: (v) => { c.label = v; } }; }
  // a pair's pin count: typed, it's taken when the field is left (the change handler), not per key
  if (b === 'matecount') { const c = getComp(it.id); return c?.mate && { get: () => String(c.mate.order.length), set: () => {} }; }
  if (b === 'docrev') return { get: () => masterDoc().rev || '', set: (v) => { masterDoc().rev = v; } };
  if (b === 'ctext') { const c = getComp(it.id); return c && { get: () => c.text ?? '', set: (v) => { c.text = v; } }; }
  if (b.startsWith('coref:')) return corefBound(b, items); // a split's reference (REV-327)
  // an LRU's reference designator, part number, mod level, configuration and job notes (LRU-4):
  // this job's, never the template's
  const JOB_KEYS = { refdes: 'refdes', unitpn: 'unitPn', modlevel: 'modLevel', maker: 'maker', model: 'model' };
  if (JOB_KEYS[b]) {
    const c = getComp(it.id), key = JOB_KEYS[b];
    return c && { get: () => c[key] || '', set: (v) => { if (v.trim()) c[key] = v; else delete c[key]; } };
  }
  // a wire's label and gauge: every selected wire's (REV-1); several that differ read '' (mixed)
  const ws = items.every((x) => x.t === 'wire') ? items.map((x) => getWire(x.id)).filter(Boolean) : [];
  const allWires = (f, set) => ws.length > 0 && { get: () => (wireVal(ws, f) === MIXED ? '' : f(ws[0])), set: (v) => ws.forEach((w) => set(w, v)), mixed: () => wireVal(ws, f) === MIXED };
  if (b === 'wlabel') return allWires((w) => w.label || '', (w, v) => { w.label = v; });
  if (b === 'mlabel') { const os = labelItems(items), f = (o) => o.label || ''; return os.length > 0 && { get: () => (wireVal(os, f) === MIXED ? '' : f(os[0])), set: (v) => os.forEach((o) => { o.label = v; }), mixed: () => wireVal(os, f) === MIXED }; }
  if (b === 'cblabel') {
    const cbs = cablesOf(items), f = (o) => o.label || '';
    return cbs.length > 0 && { get: () => (wireVal(cbs, f) === MIXED ? '' : f(cbs[0])), set: (v) => cbs.forEach((cb) => { cb.label = v; }), mixed: () => wireVal(cbs, f) === MIXED };
  }
  // a gauge takes any wire size typed (22, 4/0, 0000...); emptied, it goes back to none (or the cable's)
  const gaugeOf = (o) => o && { get: () => o.gauge || '', set: (v) => { const g = parseGauge(v); if (g) o.gauge = g; else if (!v.trim()) delete o.gauge; } };
  if (b === 'wgauge') return allWires((w) => w.gauge || '', (w, v) => gaugeOf(w).set(v));
  if (b === 'cbgauge') {
    const cbs = cablesOf(items), f = (o) => o.gauge || '';
    return cbs.length > 0 && { get: () => (wireVal(cbs, f) === MIXED ? '' : f(cbs[0])), set: (v) => cbs.forEach((cb) => gaugeOf(cb).set(v)), mixed: () => wireVal(cbs, f) === MIXED };
  }
  if (b.startsWith('param:')) {
    // the one part's value, or every selected part's (REV-135); parts that differ read '' (mixed)
    const key = b.slice(6), cs = paramParts(items, key), f = (c) => (c[key] != null ? String(c[key]) : '');
    return cs.length > 0 && { get: () => (wireVal(cs, f) === MIXED ? '' : f(cs[0])), mixed: () => wireVal(cs, f) === MIXED,
      set: (v) => { const n = parseFloat(v); cs.forEach((c) => { if (n > 0) c[key] = n; else if (!v.trim()) delete c[key]; }); } };
  }
  // a connector's harness parts and notes (the connector named by the field)
  if (b.startsWith('cf:')) {
    const c = getComp(it.id), g = c && !lruLocked(c) && boxConn(c, input.dataset.conn), key = b.slice(3);
    return g && { get: () => g[key] || '', set: (v) => { if (v.trim()) g[key] = v; else delete g[key]; } };
  }
  // A box pin's text fields. They edit the one selected pin, or the picked pins: number, function,
  // configured function and options only for a single pin; the rest (pf:...) for all of them, and
  // they show empty when they differ.
  const pins = pickedPinsOf(it);
  if (!pins.length) return null;
  // on a linked LRU only a pin's function, notes and configured function are this job's (12.5)
  if (lruLocked(getComp(it.id)) && !['pinfunc', 'pincfg', 'pf:notes'].includes(b)) return null;
  if (b === 'pinopts') {
    const p = pins[0];
    return pins.length === 1 && { get: () => (p.opts || []).join('; '), set: (v) => { const o = v.split(';').map((x) => x.trim()).filter(Boolean); if (o.length) p.opts = o; else delete p.opts; } };
  }
  const key = b.startsWith('pf:') ? b.slice(3) : { pinlabel: 'label', pinfunc: 'func', pincfg: 'cfg' }[b];
  if (!key || (!b.startsWith('pf:') && pins.length > 1)) return null;
  const optional = key !== 'label' && key !== 'func';
  return {
    get: () => (pins.every((p) => (p[key] || '') === (pins[0][key] || '')) ? pins[0][key] || '' : ''),
    set: (v) => { for (const p of pins) { if (optional && !v.trim()) delete p[key]; else p[key] = v; } },
  };
}
// The interconnect table's primary LRU (REV-160): taken first, its connections read from it. One per
// drawing; a view has its own. A plug and receptacle pair can be the primary too (REV-231).
// Make primary, or Clear primary: a button in the actions (REV-240; was a section of its own). The
// tables take LRUs and connectors left to right as drawn; the primary one is taken first wherever it
// is, its connections read from it. In a view, the view's own primary counts.
function primaryBtn(c) {
  const what = c.mate ? 'connector' : 'LRU';
  return c.primary ? `<button data-act="primary-off" title="Stop listing this ${what} first in the tables">Clear primary</button>`
    : `<button data-act="primary-on" title="List this ${what} first in the interconnect and pin tables, its connections read from it, wherever it's drawn">Make primary</button>`;
}
function setPrimary(it, on) {
  const c = it && getComp(it.id);
  if (!c) return;
  const snap = snapshot();
  for (const k of state.doc.comps) if (k.primary) delete k.primary;
  if (on) c.primary = true;
  pushUndoIfChanged(snap); touch();
}
// The box pins an inspector field edits: the one selected pin, or the picked pins.
function pinsHideShow(it, how) {
  const c = it && getComp(it.id);
  if (!c?.pins) return;
  const pk = boxPicks();
  // Hide takes the picked pins only, never the whole LRU's when the pick was emptied (REV-296)
  let ids = pk && pk.comp === c ? pk.pins : how === 'sel' ? [] : c.pins.map((p) => p.id);
  if (c.viewPins) ids = ids.filter((id) => c.viewPins.includes(id));
  const list = hideTargets(c, ids, how);
  if (!list.length) { flash(); return; }
  const snap = snapshot();
  if (how === 'show') showPins(c, list); else hidePins(c, list);
  // the pick stays as it was (hidden pins too), so Show hidden is right there to bring them back
  pushUndoIfChanged(snap); touch();
  // in a view, a pin hidden takes its wires out of the view, and one shown brings them back
  if (pinsInView(c) && how !== 'unused') viewPinWires(c, list, how === 'show');
}
function pickedPinsOf(it) {
  const c = it && getComp(it.id), pk = boxPicks();
  const ids = it?.t === 'bpin' ? [it.pin] : pk && pk.comp === c ? pk.pins : [];
  return c?.pins?.filter((p) => ids.includes(p.id)) || [];
}
// A field over several wires says "mixed" while their values differ (REV-1).
function syncMixed() {
  document.querySelectorAll('#inspector [data-bind]').forEach((inp) => {
    const b = (inp.dataset.bind === 'wlabel' || inp.dataset.bind === 'mlabel' || inp.dataset.bind === 'wgauge' || inp.dataset.bind.startsWith('param:')) && bound(inp);
    if (!b?.mixed) return;
    const ph = b.mixed() ? 'mixed' : inp.dataset.ph || '';
    if (inp.classList.contains('tok-field')) inp.dataset.placeholder = ph; else inp.placeholder = ph;
  });
}
// Hide counts and hides only the pins picked now (REV-296): a panel kept while the pick changes
// from its lists keeps its Hide button's count up to date.
// The LRU's own panel, kept while pins are picked from its lists, swaps its Hide unused for Hide
// while anything is picked, and back when nothing is (REV-297). Runs after every inspector refresh,
// a rebuild included, so the count is always the pick's.
function syncHideCount() {
  const it = inspItems()[0], c = it && getComp(it.id), pk = boxPicks();
  if (!c?.pins) return;
  // Show hidden counts what it would show: the picked pins' hidden ones, or with none picked the
  // LRU's (REV-305)
  const sb = document.querySelector('#inspector button[data-act="pins-show"]');
  if (sb) {
    let sids = pk && pk.comp === c ? pk.pins : c.pins.map((p) => p.id);
    if (c.viewPins) sids = sids.filter((id) => c.viewPins.includes(id));
    const k = hideTargets(c, sids, 'show').length, label = `Show hidden${k ? ` (${k})` : ''}`;
    if (sb.textContent !== label) sb.textContent = label;
    sb.disabled = !k;
  }
  const b = document.querySelector('#inspector button[data-act="pins-hidesel"], #inspector button[data-act="pins-hide"]');
  if (!b) return;
  if (!b.dataset.orig) b.dataset.orig = b.dataset.act;
  let ids = pk && pk.comp === c ? pk.pins : [];
  if (c.viewPins) ids = ids.filter((id) => c.viewPins.includes(id));
  let act = 'pins-hidesel', label, k;
  if (!ids.length && b.dataset.orig === 'pins-hide') {
    const all = c.viewPins ? c.pins.map((p) => p.id).filter((id) => c.viewPins.includes(id)) : c.pins.map((p) => p.id);
    act = 'pins-hide'; k = hideTargets(c, all, 'unused').length; label = `Hide unused${k ? ` (${k})` : ''}`;
  } else { k = hideTargets(c, ids, 'sel').length; label = `Hide${k ? ` (${k})` : ''}`; }
  if (b.dataset.act !== act) b.dataset.act = act;
  if (b.textContent !== label) b.textContent = label;
  b.disabled = !k;
}
function syncInspectorValues() {
  syncMixed();
  syncHideCount();
  document.querySelectorAll('#inspector [data-bind]').forEach((inp) => {
    if (inp === document.activeElement) return;
    const b = bound(inp);
    if (!b) return;
    if (inp.classList.contains('tok-field')) renderTokField(inp, b.get());
    else inp.value = b.get() || '';
  });
  // the template form's fields (they can change by undo)
  const fm = templateFormMeta();
  if (fm) document.querySelectorAll('#inspector [data-tm]').forEach((inp) => { if (inp !== document.activeElement) inp.value = metaGet(fm, inp.dataset.tm); });
  // a connector's or group's name, renamed on the canvas
  const box = getComp(inspItems()[0]?.id);
  if (box?.pins) {
    // an overridden text field shows the template's value beside it, with Reset
    const pk = pickedPinsOf(inspItems()[0]), p = pk.length === 1 ? pk[0] : null;
    document.querySelectorAll('#inspector [data-ovfor]').forEach((el) => {
      const k = el.dataset.ovfor;
      const same = k === 'label' ? (box.label || '') === (box.ref?.label || '') : !(p && pinOverrides(box, p)[k] !== undefined);
      // a line that always shows hides only its Reset (REV-64)
      if (el.dataset.ovalways) { const b = el.querySelector('[data-ovreset]'); if (b) b.hidden = same; } else el.hidden = same;
    });
    const dup = $('#inspector [data-refdup]'), rd = (box.refdes || '').trim().toLowerCase();
    if (dup) dup.hidden = !rd || !state.doc.comps.some((o) => o !== box && (o.refdes || '').trim().toLowerCase() === rd);
  }
  document.querySelectorAll('#inspector [data-cname], #inspector [data-gname], #inspector [data-sname]').forEach((inp) => {
    if (inp === document.activeElement || !box) return;
    const g = inp.dataset.cname ? boxConn(box, inp.dataset.cname) : inp.dataset.sname ? boxSub(box, inp.dataset.sname)?.sub : boxGroup(box, inp.dataset.gname);
    if (g) inp.value = g.name;
  });
  const items = inspItems(), it = items[0];
  if (it?.t === 'wire' && items.every((x) => x.t === 'wire')) {
    const ws = items.map((x) => getWire(x.id)).filter(Boolean);
    const color = ws.length ? wireVal(ws, (w) => w.color || null) : MIXED, tracer = ws.length ? wireVal(ws, (w) => w.tracer || null) : MIXED;
    document.querySelectorAll('#inspector [data-icolor]').forEach((s) => s.classList.toggle('on', (s.dataset.icolor || null) === color));
    document.querySelectorAll('#inspector [data-itracer]').forEach((s) => s.classList.toggle('on', (s.dataset.itracer || null) === tracer));
  }
  const cbs = cablesOf(items);
  if (cbs.length) { const col = wireVal(cbs, (o) => o.color || 'WHT'); document.querySelectorAll('#inspector [data-ccolor]').forEach((s) => s.classList.toggle('on', s.dataset.ccolor === col)); }
}
// Redraw a chip field from its label (only when something changed, so a drag in progress survives).
function renderTokField(f, raw) {
  const o = labelOwner(f.dataset.bind);
  const html = tokHtml(raw, o.kind, o.obj);
  if (f._html !== html) { f.innerHTML = html; f._html = html; }
}
// Chips sit between words, never inside one (REV-125), in every label field. The rules work on the
// label's text, with each chip as its {name}:
// - tokInsertAt: a chip put inside a word goes to the nearer end of it; it gets a space between
//   itself and a word either side (none at the start or end of a line);
// - tokRemoveAt: a chip taken out takes the spaces round it, leaving one if words are either side;
// - spaceChips: a chip typed against a word is given its spaces.
function tokInsertAt(s, k, tok) {
  if (k > 0 && k < s.length && /\S/.test(s[k - 1]) && /\S/.test(s[k])) {
    let a = k, b = k;
    while (a > 0 && /\S/.test(s[a - 1])) a--;
    while (b < s.length && /\S/.test(s[b])) b++;
    k = k - a <= b - k ? a : b;
  }
  const l = s.slice(0, k), r = s.slice(k);
  return l + (/\S$/.test(l) ? ' ' : '') + tok + (/^\S/.test(r) ? ' ' : '') + r;
}
// Returns the new text, and where a place in the old text (k) is in the new.
function tokRemoveAt(s, i, len) {
  const l = s.slice(0, i), r = s.slice(i + len);
  const l2 = l.replace(/[  ]+$/, ''), r2 = r.replace(/^[  ]+/, '');
  const join = l2 && !l2.endsWith('\n') && r2 && !r2.startsWith('\n') ? ' ' : '';
  const out = l2 + join + r2, cut = l.length + len + (r.length - r2.length);
  return { s: out, map: (k) => (k <= l2.length ? k : k >= cut ? k - (s.length - out.length) : l2.length + join.length) };
}
function spaceChips(v, isVar) {
  v = v.replace(/\{(\w+)\}/g, (m, n, at, str) => (isVar(n) && at > 0 && /\S/.test(str[at - 1]) ? ` ${m}` : m));
  return v.replace(/\{(\w+)\}/g, (m, n, at, str) => (isVar(n) && /\S/.test(str[at + m.length] || ' ') ? `${m} ` : m));
}
const fieldIsVar = (f) => { const o = labelOwner(f.dataset.bind); return (n) => varValue(n, o.kind, o.obj) !== undefined; };
// A field's text with a chip and/or a place (a range) marked: { s, from, len, at } (-1 where there's
// none). The chip's own {name} is in s.
const MOVING = '{__moving}', SPOT = '\u0000';
function tokMarks(f, chip, range) {
  const real = chip?.dataset.tok;
  if (chip) chip.dataset.tok = MOVING.slice(1, -1);
  let spot = null;
  if (range) { spot = document.createTextNode(SPOT); range.insertNode(spot); }
  let s = tokValue(f);
  if (chip) chip.dataset.tok = real;
  if (spot) { spot.remove(); f.normalize(); }
  let at = s.indexOf(SPOT);
  if (at >= 0) s = s.slice(0, at) + s.slice(at + 1);
  let from = s.indexOf(MOVING), len = 0;
  if (from >= 0) {
    if (at > from) at -= at < from + MOVING.length ? at - from : 0; // a place inside the chip: its start
    const tok = `{${real}}`;
    s = s.slice(0, from) + tok + s.slice(from + MOVING.length);
    if (at > from) at += tok.length - MOVING.length;
    len = tok.length;
  }
  return { s, from, len, at };
}
// Store a chip field's contents (or the text given) as its label, as one undo step.
function commitTokField(f, given) {
  const b = bound(f);
  if (!b) return;
  let v = spaceChips(given ?? tokValue(f), fieldIsVar(f));
  v = f.dataset.multi ? v.replace(/\n+$/, '') : v.replace(/ {2,}/g, ' ').trim();
  const snap = snapshot();
  if (v === (b.get() || '')) { f._html = null; renderTokField(f, v); return; }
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
// Step a number field up or down: a gauge through the wire sizes, a part value through its steps.
// The selected parts that have a part value (`key`): the one selected part, or several (REV-135).
const paramParts = (items, key) => (items.length > 1 ? multiParts(items) : items.filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter(Boolean))
  .filter((c) => partParams(c).some((q) => q.key === key));
function stepBound(bind, dir) {
  const items = inspItems(), it = items[0];
  if (!it) return;
  change(() => {
    if (bind === 'wgauge') { for (const w of selectedWires()) w.gauge = stepGauge(w.gauge || wireGauge(w), dir); } // each its own size (REV-1)
    else if (bind === 'matecount') {
      // a plug and receptacle pair's pin count, one at a time (REV-234); a pin with a wire never goes
      const c = getComp(it.id);
      if (c?.mate && !c.mate.type) { if (mateResize(c, c.mate.order.length + dir)) mateSync(c); else notify('That pin has a wire. Take the wire off first.'); }
    }
    else if (bind === 'cbgauge') { for (const cb of cablesOf(items)) cb.gauge = stepGauge(cb.gauge, dir); }
    else if (bind.startsWith('param:')) {
      // each part from its own value, as wire gauges step (REV-135)
      for (const c of paramParts(items, bind.slice(6))) {
        const p = partParams(c).find((q) => q.key === bind.slice(6));
        c[p.key] = stepNumber(c[p.key], dir, p.steps, p.from);
      }
    }
  });
}

// What the inspector's buttons do, by their data-act. Each gets the selection
// ({ items, it: the first item }) and the button.
// The LRU an inspector button acts on: the one selected box.
const lruOf = (it) => { const c = it?.t === 'comp' && getComp(it.id); return c?.pins ? c : null; };
// Arrange (REV-30): four symbol buttons in one row, on any selection of parts or wires. An arrow
// up or down moves one step; with a bar it goes all the way to the front or back.
const arrangeIcon = (d) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ORDER_BTNS = [
  ['z-back', 'M8 2.5v8M4.5 7 8 10.5 11.5 7M3.5 13.5h9', 'Send to back (Ctrl+Shift+[)'],
  ['z-backward', 'M8 3v10M4.5 9.5 8 13l3.5-3.5', 'Send backward (Ctrl+[)'],
  ['z-forward', 'M8 13V3M4.5 6.5 8 3l3.5 3.5', 'Bring forward (Ctrl+])'],
  ['z-front', 'M8 13.5v-8M4.5 9 8 5.5 11.5 9M3.5 2.5h9', 'Bring to front (Ctrl+Shift+])'],
];
// Arrange only matters where something overlaps (REV-97): a selected part over or under another
// part, or wires (which stack among themselves). Layer order is the master's, so not in a view.
function arrangeApplies() {
  if (typeof vw !== 'undefined' && vw.id) return false;
  if (boxPicks()) return false; // layer order is the LRU's, not its pins' (REV-186)
  if (selectedWires().length) return true;
  const cs = selectedComps();
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  return cs.some((c) => { const a = worldBounds(c); return state.doc.comps.some((o) => !cs.includes(o) && hit(a, worldBounds(o))); });
}
const ARRANGE_TIP = 'Which parts draw on top where they overlap: send this to the very back, back one step, forward one step, or to the very front. A part on top hides everything of what is under it (REV-50). Wires always draw above parts.';
// Arrange, live; or (off: why not) shown with its buttons disabled (REV-115)
const arrangeSec = (off = '') => sec(`${secHead('Arrange', infoTip(ARRANGE_TIP))}<div class="insp-actions order-row">${ORDER_BTNS.map(([a, d, tip]) => `<button data-act="${a}" title="${off ? esc(off) : tip}" aria-label="${tip}"${off ? ' disabled' : ''}>${arrangeIcon(d)}</button>`).join('')}</div>${off ? `<p class="off-note">${esc(off)}</p>` : ''}`, `order-sec${off ? ' off' : ''}`);
const orderRow = () => (arrangeApplies() ? arrangeSec() : '');
// Every panel has the same base sections (REV-115): title, label, Arrange and the actions. One that
// doesn't apply to the selection is still there, disabled, saying why.
function ensureBaseSections(el, items) {
  const has = (cls) => [...el.querySelectorAll(`:scope > .insp-section.${cls}`)].some((x) => !x.hidden);
  const add = (html) => el.insertAdjacentHTML('beforeend', html);
  // several items have no label section at all (REV-135): a label is one item's own
  if (!has('label-sec') && items.length <= 1) {
    const why = 'This has no label of its own.';
    add(sec(`<label class="field"><span>Label</span><input disabled placeholder="${esc(why)}" aria-label="Label (not available)"></label>`, 'label-sec off'));
  }
  if (!has('order-sec') && !boxPicks()) { // with pins picked, no Arrange at all: it's the LRU's (REV-192)
    const view = typeof vw !== 'undefined' && vw.id;
    const why = view ? 'Layer order is set in the whole drawing, not in a view.'
      : boxPicks() ? "Layer order is the whole LRU's, not its pins'."
      : selectedComps().some((c) => !isPointish(c)) || selectedWires().length ? 'Nothing overlaps the selection.'
      : 'Only parts and wires have a layer order.';
    add(arrangeSec(why));
  }
  if (!has('acts-sec')) add(sec(`${secHead('Actions')}<p class="off-note">No actions for this selection.</p>`, 'acts-sec off'));
}
const selTexts = () => selectedComps().filter((c) => kindOf(c) === 'text');
function toggleTexts(key) {
  const cs = selTexts(), on = !cs.every((c) => c[key]);
  if (cs.length) change(() => cs.forEach((c) => { c[key] = on || undefined; }));
}
// ---------- the lock (REV-403) ----------
// The lock button goes at the end of the panel's top row whenever the selection has a part that can
// lock. When every such part is locked, the panel is read-only: its fields are off, and so is every
// button but the lock and those that only pick, go somewhere or show something.
const lockIcon = (on) => `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7.5" width="10" height="6.5" rx="1.6"/><path d="${on ? 'M5.5 7.5V5.25a2.5 2.5 0 0 1 5 0V7.5' : 'M5.5 7.5V5.25a2.5 2.5 0 0 1 4.85-.85'}"/></svg>`;
const LOCK_SAFE = ['lock', 'view-new', 'view-add', 'tpl-open', 'tpl-notes', 'tpl-source', 'select-cable', 'pick-none', 'pick-conds', 'primary-on', 'primary-off', 'note-pick', 'note-selflags', 'face-pins', 'face-lru'];
const LOCK_KEEP = [...LOCK_SAFE.map((a) => `button[data-act="${a}"]`), 'button[data-lnav]', 'button[data-cpick]', 'button[data-gpick]', 'button[data-farjump]',
  'button[data-lall]', 'button[data-lnone]', 'button[data-lsort]', 'button.hud-back', '.insp-crumbs button', 'button.link[title^="Pick"]'].join(',');
function lockInspector(el) {
  el.classList.remove('is-locked');
  const cs = lockTargets();
  if (!cs.length) return;
  const on = cs.every(isLocked), word = on ? 'Unlock' : 'Lock';
  // a challenge's own parts can't be unlocked (REV-418)
  const kept = on && typeof chalKeepsLocked === 'function' && cs.some(chalKeepsLocked);
  const btn = `<button class="icon lock-btn${on ? ' on' : ''}" data-act="lock" aria-pressed="${on}" title="${kept ? 'Locked by the challenge' : `${word} (Ctrl+L)`}" aria-label="${word}"${kept ? ' disabled' : ''}>${lockIcon(on)}</button>`;
  const title = el.querySelector('.insp-title');
  if (title) title.insertAdjacentHTML('beforeend', btn);
  else el.insertAdjacentHTML('afterbegin', sec(`<div class="insp-title">${cs.length > 1 ? `${cs.length} parts` : 'Part'}${btn}</div>`, 'title-sec'));
  if (!on) return;
  el.classList.add('is-locked');
  for (const f of el.querySelectorAll('input, select, textarea')) f.disabled = true;
  for (const f of el.querySelectorAll('[contenteditable]:not([contenteditable="false"])')) f.contentEditable = 'false';
  for (const b of el.querySelectorAll('button')) if (!b.matches(LOCK_KEEP) && !b.closest('summary')) b.disabled = true;
}
// Tidy every route in the drawing (the top bar's Tidy)
function tidyAll() { if (!tidyRoutes(state.doc.wires.map((w) => ({ t: 'wire', id: w.id })))) flash(); }
// U (REV-410): the selection's routes when something is selected (its wires and cables, and the wires
// on its parts and picked pins), else every route
function tidyKey() {
  const items = selItems(), pk = typeof boxPicks === 'function' ? boxPicks() : null;
  if (!items.length && !pk) { tidyAll(); return; }
  const comps = new Set(items.filter((it) => it.t === 'comp').map((it) => it.id));
  const pins = new Set();
  if (pk) { const id = typeof pk.comp === 'object' ? pk.comp.id : pk.comp; for (const p of pk.pins) pins.add(`${id}:${p}`); }
  const ids = new Set(items.filter((it) => it.t === 'wire').map((it) => it.id));
  for (const w of state.doc.wires) {
    if ([w.a, w.b].some((e) => e && (comps.has(e.c) || pins.has(`${e.c}:${e.p}`)))) ids.add(w.id);
  }
  if (!tidyRoutes([...ids].map((id) => ({ t: 'wire', id })))) flash();
}
const INSPECTOR_ACTIONS = {
  lock() { toggleLockSel(); },
  // a switch's lever position (REV-421)
  'switch-pos'({ it }, b) { const c = getComp(it?.id); if (c) flipSwitch(c, Number(b.dataset.v)); },
  // a plug and receptacle pair: show both halves or one (REV-226); a half with wires stays
  'mate-show'({ it }, b) {
    const c = getComp(it?.id);
    if (!c?.mate || c.mate.show === b.dataset.v) return;
    const wired = mateWired(c), keep = b.dataset.v === 'both' ? ['rcpt', 'plug'] : [b.dataset.v];
    if (c.pins.some((p) => !keep.includes(mateHalfOf(p.id)) && wired.has(p.id))) { notify('That half has wires on it. Take them off first.'); return; }
    change(() => mateSetShow(c, b.dataset.v));
  },
  'z-front'() { reorderSel('front'); },
  'z-forward'() { reorderSel('forward'); },
  'z-backward'() { reorderSel('backward'); },
  'z-back'() { reorderSel('back'); },
  'select-cable'({ it }) { const cb = selectedCable([it]); if (cb) { selectCable(cb); emit(); invalidate(); } },
  'shield-toggle'({ items, it }) {
    // a cable (or shielded wire) switches its shield; a plain wire becomes a shielded one
    const cbs = cablesOf(items), w = it.t === 'wire' ? getWire(it.id) : null;
    if (!cbs.length && !w) return;
    change(() => {
      // several cables: all on, unless all are on already (REV-292)
      if (cbs.length) { const on = !cbs.every((cb) => cb.shield); cbs.forEach((cb) => { if (!!cb.shield !== on) setShield(cb, on); }); } else wireToCable(w);
      cleanupNodes();
    });
    state.canvas.focus();
  },
  // a wire's own Shielded chip, on one wire or several (REV-1, REV-3): all on, unless all are on already
  'wshield-toggle'() {
    const ws = selectedWires();
    if (!ws.length) return;
    const on = !ws.every(wireShielded);
    change(() => { ws.forEach((w) => setWireShield(w, on)); cleanupNodes(); });
    state.canvas.focus();
  },
  // two wires meeting end to end on a free point become one (REV-44)
  'join-wires'({ items }) {
    const ws = items.filter((it) => it.t === 'wire').map((it) => getWire(it.id));
    if (ws.length !== 2 || !joinPoint(ws[0], ws[1])) { flash(); return; }
    change(() => { joinWires(ws[0], ws[1]); });
    selectOnly({ t: 'wire', id: ws[0].id });
    emit(); invalidate();
  },
  'make-cable'({ items }) {
    const ws = items.filter((it) => it.t === 'wire').map((it) => getWire(it.id));
    if (!canBundle(ws)) { flash(); return; }
    let cb = null;
    change(() => { cb = wiresToCable(ws); cleanupNodes(); });
    if (cb) selectCable(cb);
    emit(); invalidate();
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
  // empty a label field (REV-349); the caret stays in it, ready to type
  'label-clear'(_, b) {
    const f = $(`#inspector .tok-field[data-bind="${b.dataset.for}"]`), bd = f && bound(f);
    if (!bd) return;
    change(() => bd.set(''));
    f._html = null;
    renderTokField(f, '');
    f.focus();
  },
  // a wire's or cable's label: turn it over, or move it round top (1, the default) -> centre (0) -> bottom (-1)
  'wl-flip'() { const ws = selectedWires(); if (ws.length) change(() => { const v = !ws[0].labelFlip; ws.forEach((w) => { w.labelFlip = v; }); }); },
  'cl-flip'({ items }) { const cbs = cablesOf(items); if (cbs.length) change(() => { const v = !cbs[0].labelFlip; cbs.forEach((cb) => { cb.labelFlip = v; }); }); },
  // hide or show the label (REV-214): on every selected wire, by the first one's state
  'wl-hide'() { const ws = selectedWires(); if (ws.length) change(() => { const v = !ws[0].labelHidden; ws.forEach((w) => { if (v) w.labelHidden = true; else delete w.labelHidden; }); }); },
  'cl-hide'({ items }) { const cbs = cablesOf(items); if (cbs.length) change(() => { const v = !cbs[0].labelHidden; cbs.forEach((cb) => { if (v) cb.labelHidden = true; else delete cb.labelHidden; }); }); },
  // the picked cables as conductors (REV-292): each conductor its own, as Ctrl-clicking them would
  'pick-conds'({ items }) { const cbs = cablesOf(items); if (cbs.length) { cbs.forEach((cb) => condOnly.add(cb.id)); emit(); invalidate(); } },
  lhide({ it }) { const c = getComp(it.id); if (c) change(() => { if (c.labelHidden) delete c.labelHidden; else c.labelHidden = true; }); },
  'wl-side'() {
    const ws = selectedWires(), s = ws[0]?.labelSide;
    if (ws.length) change(() => { const v = s === 0 ? -1 : s === -1 ? 1 : 0; ws.forEach((w) => { w.labelSide = v; }); });
  },
  // label copies (REV-314): one more on each selected wire or cable, or take them all away
  'wl-copy'() { addLabelCopies(selectedWires(), false); },
  'cl-copy'({ items }) { addLabelCopies(cablesOf(items), true); },
  'wl-uncopy'() { const ws = selectedWires().filter((w) => w.labelCopies); if (ws.length) change(() => ws.forEach((w) => delete w.labelCopies)); },
  'cl-uncopy'({ items }) { const cbs = cablesOf(items).filter((cb) => cb.labelCopies); if (cbs.length) change(() => cbs.forEach((cb) => delete cb.labelCopies)); },
  'cl-side'({ items }) { const cbs = cablesOf(items), s = cbs[0]?.labelSide; if (cbs.length) change(() => { const v = s === 0 ? -1 : s === -1 ? 1 : 0; cbs.forEach((cb) => { cb.labelSide = v; }); }); },
  // a text label's style (REV-106 to REV-111)
  // on every selected label (REV-135): a toggle goes on for all unless all have it already
  talign(_, b) { const cs = selTexts(); if (cs.length) change(() => cs.forEach((c) => { if (b.dataset.v === 'left') delete c.align; else c.align = b.dataset.v; })); },
  tbold() { toggleTexts('bold'); },
  titalic() { toggleTexts('italic'); },
  tframe() { toggleTexts('frame'); },
  tcolor(_, b) { const cs = selTexts(); if (cs.length) change(() => cs.forEach((c) => { if (b.dataset.v) c.color = b.dataset.v; else delete c.color; })); },
  // a new leader points down and to the left of the label, away from its text
  tleader() { const cs = selTexts(), on = !cs.every((c) => c.leader); if (cs.length) change(() => cs.forEach((c) => { if (!on) delete c.leader; else if (!c.leader) c.leader = { dx: -2, dy: 2 }; })); },

  'clear-bends'({ items }) { if (clearBends(items) === null) flash(); },
  // a leader's end mark (REV-396): dot is the default and isn't stored
  tlend(_, b) { const cs = selTexts().filter((c) => c.leader); if (cs.length) change(() => cs.forEach((c) => { if (b.dataset.v === 'dot') delete c.leader.end; else c.leader.end = b.dataset.v; })); },
  'tidy-route'({ items }) { if (tidyRoutes(items) === false) flash(); },
  // reference callouts (REV-326): split and join a wire, a conductor's lead or a cable; a reference's
  // hide and place. On the panel's wire, or the selected cable
  ...Object.fromEntries(['co-split', 'co-join', 'co-split-A', 'co-split-B', 'co-join-A', 'co-join-B', 'co-hide', 'co-pos'].map((act) => [act, ({ items }, b) => {
    const cb = selectedCable(items), whole = cb && isCableSel(cb) && items.length === cableMembers(cb).length && items.length > 1;
    const w = getWire(items[0]?.id);
    if (whole) calloutAct(act, cb, true, Number(b.dataset.co)); else if (w) calloutAct(act, w, false, Number(b.dataset.co));
  }])),
  'm-lhide'({ items }) { const os = labelItems(items), v = !os.every((o) => o.labelHidden); if (os.length) change(() => os.forEach((o) => { if (v) o.labelHidden = true; else delete o.labelHidden; })); },
  'm-labelpos'({ items }) {
    const cs = labelItems(items).filter((o) => o.a == null);
    if (cs.length) { const next = LABEL_SIDES[(LABEL_SIDES.indexOf(labelSide(cs[0])) + 1) % 4]; change(() => cs.forEach((c) => { setLabelSide(c, next); delete c.labelAng; })); }
  },
  labelpos({ it }) {
    const c = getComp(it.id);
    if (!c || labelHeld) return;
    // a label placed round the part goes back on the side it had (REV-315); otherwise on round
    if (typeof c.labelAng === 'number') change(() => { delete c.labelAng; });
    else change(() => setLabelSide(c, LABEL_SIDES[(LABEL_SIDES.indexOf(labelSide(c)) + 1) % 4]));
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
    // (each side's picked pins on their own, keeping what they belong to: 8.10, LRU-211)
    const on = (side) => pk.comp.pins.filter((p) => pk.pins.includes(p.id) && p.side === side).map((p) => p.id);
    const left = on('L'), right = on('R');
    const a = left.length ? sideMove(pk.comp, left, 'R') : false;
    const b = right.length ? sideMove(pk.comp, right, 'L') : false;
    if (a || b) { pushUndo(snap); touch(); } else flash();
    state.canvas.focus();
  },
  // back to the LRU's own panel, or every one of its pins
  'pick-none'() { state.pick = null; listHold = null; emit(); invalidate(); state.canvas.focus(); },
  // REV-151: on the picked pins, else every pin of the LRU
  'pins-hidesel'({ it }) { pinsHideShow(it, 'sel'); },
  // REV-298: pins marked unused by the old − go back to the template's state, group and place, shown
  'pins-unstate'({ it }) {
    const c = it && getComp(it.id), pk = boxPicks();
    if (!c?.pins) return;
    const ids = (pk && pk.comp === c ? pk.pins : c.pins.map((p) => p.id)).filter((id) => { const p = c.pins.find((q) => q.id === id); return p && p.state === 'unused' && stateOverridden(c, p); });
    if (!ids.length) { flash(); return; }
    change(() => { ids.forEach((id) => resetOverride(c, { k: 'state', pin: id })); showPins(c, ids); });
  },
  'face-reset'() { faceAction('face-reset'); },
  'face-pins'() { faceAction('face-pins'); },
  'face-lru'() { faceAction('face-lru'); },
  'pins-hide'({ it }) { pinsHideShow(it, 'unused'); },
  // REV-160: the interconnect table's primary LRU
  'primary-on'({ it }) { setPrimary(it, true); },
  'primary-off'({ it }) { setPrimary(it, false); },
  'pins-show'({ it }) { pinsHideShow(it, 'show'); },
  'pick-all'({ it }) { const c = getComp(it.id); if (c) pickPins(c, ['L', 'R'].flatMap((s) => sidePins(c, s)).map((p) => p.id)); state.canvas.focus(); },
  // Save as template, on a box built from scratch: the form, then (after a confirmation) the save
  'tpl-open'({ it }) {
    const c = lruOf(it);
    if (!c || c.template) return;
    tplForm = c.id; tplDraft = blankMeta(c);
    refreshInspector();
    const f = $('#inspector [data-tm="name"]'); f?.focus(); f?.select();
  },
  'tpl-cancel'() { tplForm = null; tplDraft = null; refreshInspector(); state.canvas.focus(); },
  async 'tpl-save'({ it }) {
    const c = lruOf(it);
    if (!c || !tplDraft) return;
    if (!tplDraft.name.trim()) { notify('The template needs a name.'); $('#inspector [data-tm="name"]')?.focus(); return; }
    try {
      const msg = await saveBoxAsTemplate(c, tplDraft);
      if (!msg) return;
      tplForm = null; tplDraft = null;
      notify(msg);
    } catch (err) { notify(err.message); }
    state.canvas.focus();
  },
  'tpl-notes'({ it }) {
    if (tplNotesFor === it.id) { state.canvas.focus(); closeNotes(); return; }
    const c = getComp(it.id);
    if (c?.template) openNotes(c);
  },
  // Edit template in place, then Save template (a new version) or Cancel (TPL-3)
  'tpl-edit'({ it }) { const c = lruOf(it); if (c) startEditTemplate(c); state.canvas.focus(); },
  'tpl-edit-cancel'({ it }) { const c = lruOf(it); if (c) cancelEditTemplate(c); state.canvas.focus(); },
  'tpl-edit-save'({ it }) {
    const c = lruOf(it);
    if (!c?.edit) return;
    try { notify(saveEditTemplate(c), 8000); } catch (err) { notify(err.message); $('#inspector [data-tm="name"]')?.focus(); return; }
    state.canvas.focus();
  },
  'tpl-source'({ it }) { const c = lruOf(it); if (c?.template) openSource(c); },
  'tpl-compare'({ it }) { const c = lruOf(it); if (c?.template) openCompare(c); },
  'layout-reset'({ it }) {
    const c = lruOf(it);
    if (!c) return;
    const snap = snapshot();
    if (resetLayout(c)) { pushUndo(snap); touch(); } else flash();
    state.canvas.focus();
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
  const c = getComp(it.id);
  if (d.farjump) { jumpToRef(d.farjump); return; }
  if (d.ovreset) {
    // back to the template's value (an override), or the template's layout for some pins
    let r;
    try { r = JSON.parse(d.ovreset); } catch { return; }
    if (!c?.ref) return;
    const snap = snapshot();
    resetOverride(c, r);
    if (r.k === 'state' && r.pin) showPins(c, [r.pin]); // a pin marked unused comes back into view too (REV-298)
    if (snapshot() !== snap) { pushUndo(snap); touch(); } else flash();
    inspSig = '';
    return;
  }
  // a linked LRU's links, group colors and parts stay as the template has them
  if (c && lruLocked(c) && (d.link || d.lremove || d.lswap || 'gcolor' in d || d.sremove || d.cremove || d.gremove)) { lockHint(); return; }
  if (d.link) {
    // link the picked pins: a twisted pair or triple, a shield, TX/RX
    const pk = boxPicks();
    if (!c || !pk) return;
    const snap = snapshot();
    // a toggle (REV-86): the picked pins already that link, so unlink them
    const on = exactLink(c, d.link, pk.pins);
    if (on) { c.links = c.links.filter((x) => x !== on); packBox(c); pushUndo(snap); touch(); inspSig = ''; return; }
    if (linkPins(c, d.link, pk.pins)) { pushUndo(snap); touch(); inspSig = ''; } else flash();
    return;
  }
  if (d.lremove || d.lswap) {
    const l = c?.links?.find((x) => x.id === (d.lremove || d.lswap));
    if (l) change(() => { if (d.lremove) { c.links = c.links.filter((x) => x !== l); packBox(c); } else l.pins.reverse(); });
    return;
  }
  if ('gcolor' in d) {
    const g = c && boxGroup(c, d.gid);
    if (g) change(() => { if (d.gcolor) g.color = d.gcolor; else delete g.color; });
    return;
  }
  if (d.sremove) { if (c) change(() => removeSub(c, d.sremove)); state.canvas.focus(); return; }
  if (d.spick) { if (c) pickPins(c, memberPins(c, 'sub', d.spick), null, false, { key: 'sub', id: d.spick }); state.canvas.focus(); return; }
  if (d.cremove || d.gremove) {
    // a connector (only on an LRU built from scratch) or a group goes; its pins stay
    if (c) change(() => { if (d.cremove) removeConn(c, d.cremove); else removeGroup(c, d.gremove); });
    state.canvas.focus();
    return;
  }
  if (d.cpick || d.gpick) {
    // pick the whole connector's (or group's) pins, hidden ones included
    if (c) pickPins(c, memberPins(c, d.cpick ? 'conn' : 'group', d.cpick || d.gpick), null, false, { key: d.cpick ? 'conn' : 'group', id: d.cpick || d.gpick });
    state.canvas.focus();
    return;
  }
  if ('ccolor' in d) { const cbs = cablesOf(items); if (cbs.length) change(() => cbs.forEach((cb) => { cb.color = d.ccolor; })); return; }
  if ('icolor' in d || 'itracer' in d) {
    const ws = selectedWires(); // one wire, or several at once (REV-1)
    if (!ws.length) return;
    // the wire tool takes the color picked last, for the next wire drawn
    change(() => {
      if ('icolor' in d) { state.wireColor = d.icolor || null; ws.forEach((w) => { w.color = state.wireColor; }); }
      else { state.wireTracer = d.itracer || null; ws.forEach((w) => { w.tracer = state.wireTracer; }); }
    });
  }
}
// The docked inspector (REV-48): while its content is taller than the canvas has room for, it
// reaches the bottom edge and scrolls, and squares its last rounded corner (.full). Where the tool
// bar reaches under it, it stops above the bar instead (REV-55).
function fitInspector() {
  const el = $('#inspector'), hud = $('#hud');
  if (!el) return;
  let room = '';
  if (!el.hidden && hud && hud.offsetParent) {
    const r = el.getBoundingClientRect(), h = hud.getBoundingClientRect();
    if (h.width && h.left < r.right && h.right > r.left) room = `${Math.max(80, Math.floor(h.top - r.top))}px`;
  }
  if (el.style.getPropertyValue('--hud-room') !== room) el.style.setProperty('--hud-room', room);
  el.classList.toggle('full', !el.hidden && el.scrollHeight > el.clientHeight + 1);
}
function bindInspector() {
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => fitInspector()); ro.observe($('#inspector')); ro.observe($('#hud')); }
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
    // worked out on the label's text, by the chip rules (REV-125): a chip moved within its field is
    // taken out of its old place first
    const r = caretRangeAt(e.clientX, e.clientY);
    const same = dragTok && dragTok.field === f ? dragTok.chip : null;
    const m = tokMarks(f, same, r && f.contains(r.startContainer) && !(same && same.contains(r.startContainer)) ? r : null);
    let s = m.s, at = m.at < 0 ? s.length : m.at;
    if (same && m.from >= 0) {
      if (at >= m.from && at <= m.from + m.len) { if (dragTok) dragTok.into = f; return; } // dropped on itself
      const rm = tokRemoveAt(s, m.from, m.len);
      s = rm.s; at = rm.map(at);
    }
    if (dragTok) dragTok.into = f;
    commitTokField(f, tokInsertAt(s, at, `{${name}}`));
  });
  el.addEventListener('dragend', () => {
    const d = dragTok;
    dragTok = null;
    // dropped outside its field (anywhere but another label field, or into another one): it leaves this one
    if (d && d.into !== d.field && d.chip.isConnected) { const m = tokMarks(d.field, d.chip, null); if (m.from >= 0) commitTokField(d.field, tokRemoveAt(m.s, m.from, m.len).s); }
  });
  el.addEventListener('dblclick', (e) => {
    const chip = e.target.closest?.('.tok');
    if (!chip) return;
    const f = chip.closest('.tok-field'), m = tokMarks(f, chip, null);
    if (m.from >= 0) commitTokField(f, tokRemoveAt(m.s, m.from, m.len).s);
  });
  el.addEventListener('paste', (e) => {
    if (!e.target.closest?.('.tok-field')) return;
    e.preventDefault(); // plain text only
    const t = (e.clipboardData.getData('text/plain') || '').replace(/\r\n?/g, '\n');
    document.execCommand('insertText', false, e.target.closest('.tok-field').dataset.multi ? t : t.replace(/\n+/g, ' '));
  });
  // typing in a field is one undo step, from focus to blur
  const named = (t) => t.dataset.bind || t.dataset.gname || t.dataset.cname || t.dataset.sname || t.dataset.tm;
  el.addEventListener('focusin', (e) => { if (named(e.target)) inspSnap = snapshot(); });
  el.addEventListener('focusout', (e) => {
    // a chip typed against a word gets its spaces when the field is left (REV-125)
    if (e.target.classList?.contains('tok-field')) {
      const b = bound(e.target), v = b && spaceChips(b.get() || '', fieldIsVar(e.target));
      if (b && v !== (b.get() || '')) { b.set(v); e.target._html = null; renderTokField(e.target, v); touch(); }
    }
    if (!named(e.target) || inspSnap == null) return;
    pushUndoIfChanged(inspSnap);
    inspSnap = null;
  });
  el.addEventListener('input', (e) => {
    if (e.target.dataset.tm) {
      // the template form: the template being edited is in the drawing; the draft isn't
      const m = templateFormMeta();
      if (!m) return;
      metaSet(m, e.target.dataset.tm, e.target.value);
      if (getComp(soleSel()?.id)?.edit) touch();
      if (e.target.dataset.tm === 'name') { const b = $('#inspector .tpl-edit-bar b'); if (b) b.textContent = e.target.value; }
      return;
    }
    if (e.target.dataset.subcfg) {
      // a sub-group's configuration, this job's (REV-240)
      const c = getComp(inspItems()[0]?.id), id = e.target.dataset.subcfg, v = e.target.value;
      if (c) { c.subCfg = { ...(c.subCfg || {}) }; if (v.trim()) c.subCfg[id] = v; else delete c.subCfg[id]; if (!Object.keys(c.subCfg).length) delete c.subCfg; touch(); }
      return;
    }
    if (e.target.dataset.gname || e.target.dataset.cname || e.target.dataset.sname) {
      const c = getComp(inspItems()[0]?.id), d = e.target.dataset;
      const g = c && !lruLocked(c) && (d.gname ? boxGroup(c, d.gname) : d.sname ? boxSub(c, d.sname)?.sub : boxConn(c, d.cname));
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
  el.addEventListener('toggle', (e) => { if (e.target.matches?.('details.insp-fold')) secOpen[e.target.dataset.fold] = e.target.open; }, true);
  // a folding section's info tip shows its help, never folds it
  el.addEventListener('click', (e) => { if (e.target.closest?.('summary .info-i')) e.preventDefault(); }, true);
  el.addEventListener('change', (e) => {
    if (e.target.dataset.pselect) {
      const key = e.target.dataset.pselect, v = e.target.value, cs = paramParts(inspItems(), key);
      if (cs.length) change(() => cs.forEach((c) => { if (v) c[key] = v; else delete c[key]; }));
      return;
    }
    const d = e.target.dataset, c = getComp(inspItems()[0]?.id);
    // a plug and receptacle pair's type and pin count (REV-226): refused, with why, when pins with
    // wires would go
    if (c?.mate && ('matetype' in d || 'matecount' in d)) {
      const snap = JSON.stringify(c), v = e.target.value.trim();
      const ok = 'matetype' in d ? mateSetType(c, v || null) : mateResize(c, Number(v) || c.mate.order.length);
      const after = JSON.stringify(c);
      Object.keys(c).forEach((k) => delete c[k]); Object.assign(c, JSON.parse(snap));
      if (!ok) { notify('Some of the pins that would go have wires. Take the wires off first.'); inspSig = ''; refreshInspector(); return; }
      change(() => { Object.keys(c).forEach((k) => delete c[k]); Object.assign(c, JSON.parse(after)); mateSync(c); });
      return;
    }
    if (c && lruLocked(c) && (d.pfsel || 'pfreq' in d || d.cfsel || d.cfcount || d.lend)) { lockHint('Its pin properties, connectors and links'); inspSig = ''; refreshInspector(); return; }
    if (d.pfsel || 'pfreq' in d) {
      // a pin field from a dropdown or the Required box: set on every picked pin
      const pins = pickedPinsOf(inspItems()[0]), key = d.pfsel || 'req', v = d.pfsel ? e.target.value : e.target.checked;
      if (pins.length) change(() => { for (const p of pins) { if (v) p[key] = v; else delete p[key]; } });
      return;
    }
    if (d.cfsel || d.cfcount) {
      // a connector's type, gender, mounting or contact count; every contact then exists (LRU-11)
      const g = c && boxConn(c, d.conn || d.cfcount);
      if (!g) return;
      // a pair's halves take their type and count from the pair (REV-226): only gender and mounting here
      if (c.mate) { change(() => { const v = e.target.value.trim(); if (d.cfsel === 'rot') { if (v) g.rot = Number(v); else delete g.rot; } else if (d.cfsel === 'gender') { if (v) g.gender = v; else delete g.gender; } }); return; }
      // a pick of the whole connector stays whole when new contacts are filled in, so the panel stays
      const whole = state.pick?.comp === c.id &&pickIsExactly(c, state.pick.pins, 'conn', g.id);
      change(() => {
        const v = e.target.value.trim();
        if (d.cfcount) { const n = Math.round(Number(v)); if (n > 0 && n <= 400) g.contacts = n; else if (!v) delete g.contacts; }
        else if (d.cfsel === 'rot') { if (v) g.rot = Number(v); else delete g.rot; }
        else if (v) g[d.cfsel] = v; else delete g[d.cfsel];
        // a standard type sets the count; a flying-leads connector has no contacts to fill in
        if (d.cfsel === 'type') { const t = connType(v); if (t?.contacts) g.contacts = t.contacts; if (v === 'flying' && !g.gender) g.gender = 'none'; }
        ensureContacts(c, g.id);
        if (whole) state.pick.pins = memberPins(c, 'conn', g.id);
      });
      return;
    }
    if (d.lend) {
      const l = c?.links?.find((x) => x.id === d.lend);
      if (l) change(() => { l.end = e.target.value; });
      return;
    }
  });
  el.addEventListener('keydown', (e) => {
    // the template form: Enter saves (Save template… on a box built from scratch, which asks first);
    // Esc leaves the field (and closes a save-as-template form)
    if (e.target.dataset.tm && e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && $('#inspector [data-act="tpl-save"]')) { e.preventDefault(); e.stopPropagation(); $('#inspector [data-act="tpl-save"]').click(); return; }
    if (e.target.dataset.tm && e.key === 'Escape' && $('#inspector [data-act="tpl-cancel"]')) { e.stopPropagation(); $('#inspector [data-act="tpl-cancel"]').click(); return; }
    const stepper = e.target.closest?.('.step-field') && e.target.dataset.bind;
    if (stepper && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); e.stopPropagation();
      stepBound(stepper, e.key === 'ArrowUp' ? 1 : -1);
      e.target.value = bound(e.target)?.get() || '';
      return;
    }
    // a text label's text: Enter is a new line; Ctrl Enter or Esc leaves it (REV-105)
    if (e.target.dataset.bind === 'ctext' && e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); document.execCommand('insertLineBreak'); return; }
    // a text area (notes, configuration): Enter is a new line; Ctrl Enter or Esc leaves it (REV-242)
    if (e.target.tagName === 'TEXTAREA' && e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) { e.stopPropagation(); return; }
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault(); e.target.blur(); state.canvas.focus();
      // a part just placed: Enter in its label picks up the next one to place (REV-348)
      const again = state.placeAgain; state.placeAgain = null;
      if (again && e.key === 'Enter' && e.target.dataset.bind === 'label' && soleSel()?.id === again.id && resolveSeq(again.seq)) { enterPlace(again.seq); Object.assign(state.place, { rot: again.rot, mir: again.mir }); invalidate(); }
      // a wire just drawn: the wire tool again, in its style but not its label (REV-358)
      else if (again?.wire && e.key === 'Enter' && e.target.dataset.bind === 'wlabel' && soleSel()?.id === again.id) { setTool('wire'); delete state.wireExtra?.label; emit(); }
    }
    e.stopPropagation();
  });
  // The mouse wheel over a number field steps it like its arrows: up a size wheeling up. A touchpad's
  // small deltas add up, so one swipe doesn't race through every size. Only a field that has focus
  // (clicked into) takes the wheel (REV-173): otherwise the wheel scrolls the panel, so scrolling
  // past a field never changes it.
  let wheelSum = 0;
  el.addEventListener('wheel', (e) => {
    const input = e.target.closest('.step-field')?.querySelector('input[data-bind]');
    if (!input || document.activeElement !== input) return;
    e.preventDefault();
    wheelSum += e.deltaMode ? e.deltaY * 40 : e.deltaY;
    if (Math.abs(wheelSum) < 40) return;
    const dir = wheelSum < 0 ? 1 : -1;
    wheelSum = 0;
    stepBound(input.dataset.bind, dir);
    const now = el.querySelector(`input[data-bind="${CSS.escape(input.dataset.bind)}"]`);
    if (now) now.value = bound(now)?.get() || '';
  }, { passive: false });
  el.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button[data-act="labelpos"]'), c = b && getComp(inspItems()[0]?.id);
    if (b && radialLabelOk(c)) labelHoldStart(e, b, () => labelAngle(c), (a) => setLabelAngle(c, a));
    // a split's reference, by the same code (REV-415, REV-417)
    const cb = e.target.closest('button[data-act="co-pos"]'), pt = cb && coPtOf(cb, inspItems());
    if (pt) labelHoldStart(e, cb, () => coAng(pt), (a) => { pt.lab = { ...pt.lab, ang: a }; });
  });
  el.addEventListener('click', (e) => {
    // a list's heading cell sorts it by that column; again, the other way (REV-294)
    const srt = e.target.closest('[data-lsort]');
    if (srt) {
      const k = srt.dataset.lsort, col = +srt.dataset.col, cur = listSort[k] || { col: 0, dir: 1 };
      listSort[k] = { col, dir: cur.col === col ? -cur.dir : 1 };
      listLast = null; inspSig = null; refreshInspector();
      return;
    }
    const all = e.target.closest('[data-lall], [data-lnone]');
    if (all) { e.preventDefault(); listAllClick(all); return; } // (in the fold's heading: don't fold)
    const row = e.target.closest('[data-lpins]');
    if (row) { listRowClick(row, e); return; }
    const b = e.target.closest('button');
    if (!b) return;
    const items = inspItems(), sel = { items, it: items[0] };
    const act = INSPECTOR_ACTIONS[b.dataset.act];
    if (act) act(sel, b); else inspectorValueButton(sel, b);
  });
}

// A click on an inspector list's row (REV-258): picks its pins; Ctrl toggles them, Shift adds
// every row from the last one clicked in the same list.

// The panel a list-made pick keeps: the pins the panel was showing (null: the LRU's own panel), or
// undefined when the pick isn't the one the list made.
function listHeld(c, pins) {
  const h = listHold;
  if (!h || h.comp !== c.id || h.now.length !== pins.length || !pins.every((id) => h.now.includes(id))) { listHold = null; return undefined; }
  return h.owner;
}
// The inspector's panel freezes once it has been put together for a pick (REV-259): a pick changed
// from its lists (a row, Select all, Deselect all) keeps it. Only a pick made on the canvas, or a
// row's name clicked (which opens that row's own panel), puts a new panel together.
// The panel showing now, as the pins it was put together for and the part (connector, group or
// sub-group) whose panel it is ({pins, part}; null: the LRU's own panel). REV-360: the part is kept
// too, so the panel stays a group's (say) while its lists change the pick.
function listOwner(c) {
  const pk = boxPicks(), was = pk && pk.comp === c ? pk.pins : [];
  const held = listHold?.comp === c.id ? listHeld(c, was) : undefined;
  return held !== undefined ? held : was.length ? { pins: [...was], part: state.pick?.part || null } : null;
}
// Set the pick from a list, keeping the panel
function listSetPick(c, pins, owner) {
  const rows = boxLayout(c).rows;
  state.pick = pins.length ? { comp: c.id, pins, anchor: pins.find((id) => rows.has(id)) ?? pins[0] } : null;
  listHold = { comp: c.id, owner, now: [...pins] };
  emit(); invalidate();
}
const listPinsOf = (r) => (r.dataset.lpins || '').split(' ').filter(Boolean);
// Select all, Deselect all: every row of that list
function listAllClick(b) {
  const sec = b.closest('.list-sec'), rows = sec ? [...sec.querySelectorAll('[data-lpins]')] : [];
  const c = rows[0] && getComp(+rows[0].dataset.lcomp);
  if (!c) return;
  const owner = listOwner(c), pk = boxPicks(), cur = pk && pk.comp === c ? pk.pins : [], all = rows.flatMap(listPinsOf);
  const pins = b.dataset.lall ? [...cur, ...all.filter((id) => !cur.includes(id))] : cur.filter((id) => !all.includes(id));
  listSetPick(c, c.mate ? [...new Set(pins.flatMap((id) => mateRow(c, id)))] : pins, owner);
  state.canvas.focus();
}
function listRowClick(row, e) {
  const c = getComp(+row.dataset.lcomp);
  if (!c) return;
  const mod = e.ctrlKey || e.metaKey || e.shiftKey;
  // a row's name opens that row in the inspector: a new pick, a new panel
  if (!mod && e.target.closest('[data-lnav]')) {
    listLast = { key: row.dataset.lkey, i: +row.dataset.li, comp: c.id };
    listHold = null;
    // a connector's, group's or sub-group's row opens that part's own panel (REV-360)
    const part = row.dataset.lpkey ? { key: row.dataset.lpkey, id: row.dataset.lpid } : null;
    pickPins(c, listPinsOf(row), null, false, part);
    state.canvas.focus();
    return;
  }
  const owner = listOwner(c);
  const key = row.dataset.lkey, i = +row.dataset.li, pinsOf = listPinsOf;
  let ids = pinsOf(row), mode = null;
  if (e.ctrlKey || e.metaKey) mode = 'toggle';
  else if (e.shiftKey) {
    mode = 'add';
    if (listLast && listLast.key === key && listLast.comp === c.id) {
      const [a, b] = [Math.min(listLast.i, i), Math.max(listLast.i, i)];
      ids = [...row.parentElement.querySelectorAll('[data-lpins]')].filter((r) => +r.dataset.li >= a && +r.dataset.li <= b).flatMap(pinsOf);
    }
  }
  listLast = { key, i, comp: c.id };
  if (!ids.length) return;
  // (any pick drops the list's hold: set it again after). Quiet, so the inspector is rebuilt
  // once, as the held panel, and never passes through the new pick's own panel, which lost the
  // panel's scroll and could fold its Pins list (REV-335)
  pickPins(c, ids, mode, true);
  const pk = boxPicks();
  listSetPick(c, pk && pk.comp === c ? [...pk.pins] : [], owner);
  state.canvas.focus();
}

// ---------- top bar ----------
const safeName = () => (state.fileName || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_');
// Before New, a demo or an opened file replaces the drawing: an open project is saved and closed
// (PRJ-1: they always give a one-off drawing), and unsaved one-off work is only thrown away once
// the user agrees, in the in-app dialog (projects.js leaveCurrent).
async function okToDiscard() {
  if (!(await leaveCurrent())) return false;
  if (prj.current) forgetCurrent();
  return true;
}
// Show a document (new, opened or a demo) in place of the current one.
function openDocument(doc, name) {
  closeEditor();
  loadDoc(doc, name);
  fitView({ instant: true });
}
const actions = {
  async new() {
    if (await okToDiscard()) openDocument(newDoc(), 'Untitled');
  },
  open() { $('#file-input').click(); },
  save() {
    closeEditor();
    download(`${safeName()}.wireable.json`, serialize(), 'application/json');
    state.dirty = false;
    emit();
  },
  exportPng() { closeEditor(); exportPNG(typeof outFileBase === 'function' ? outFileBase() : safeName()); }, // a view's PNG takes the view's name (REV-175)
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
  if (!(await okToDiscard())) return;
  try {
    openDocument(await fetchJson(DEMO_DIR + d.file), d.title);
  } catch (err) {
    prjAlert(`Could not open the demo: ${err.message}`);
  }
}
// A list flyout of the top bar's menu (REV-120): beside the menu, top level with its item; the menu
// stays. Shared by Demos and Challenges (REV-418): `load` gets the list, `row(d, i)` a row's inner
// HTML, `head(list)` an optional line above the rows, `pick(d)` opens one.
let flyoutAsk = 0, flyoutBtns = new Set(); // the latest flyout asked for: one still loading when another is asked for stays shut
function bindListFlyout({ btn, id, load, row, head = () => '', pick, empty }) {
  document.body.insertAdjacentHTML('beforeend', `<div id="${id}" class="list-flyout" hidden></div>`);
  const menu = document.getElementById(id);
  let list = [];
  const close = () => { menu.hidden = true; };
  const open = async () => {
    if (!menu.hidden) return;
    const ask = ++flyoutAsk;
    list = await load();
    if (ask !== flyoutAsk) return; // another item was hovered while the list loaded
    menu.innerHTML = list.length ? head(list) + list.map((d, i) => `<button data-li="${i}">${row(d, i)}</button>`).join('') : `<p class="muted">${empty}</p>`;
    if ($('#app-menu').hidden) return; // closed while the list loaded
    // one flyout at a time (REV-434): opening this one closes any other
    for (const m of document.querySelectorAll('.list-flyout')) if (m !== menu) m.hidden = true;
    showFlyout(menu, btn);
  };
  btn.onclick = (e) => { e.stopPropagation(); if (menu.hidden) open(); else close(); };
  btn.addEventListener('mouseenter', open);
  // moving onto another item of the menu closes this flyout, as menus do
  // (and stops one still loading from opening late; another flyout's button asks for its own)
  flyoutBtns.add(btn);
  $('#app-menu').addEventListener('mouseover', (e) => {
    const it = e.target.closest('button');
    if (!it || it === btn) return;
    if (!flyoutBtns.has(it)) flyoutAsk++;
    close();
  });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-li]');
    if (!b) return;
    close(); closeAppMenu();
    pick(list[Number(b.dataset.li)]);
  });
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) close(); }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.stopImmediatePropagation(); close(); } }, true);
}
function bindDemos() {
  bindListFlyout({
    btn: $('#btn-demos'), id: 'demo-menu', load: loadDemoList, pick: openDemo,
    row: (d) => `<b>${esc(d.title)}</b><span>${esc(d.description || '')}</span>`,
    empty: 'Demos load when the app is served (e.g. from GitHub Pages).',
  });
}

// The top bar's menu (REV-117): the menu button opens it; a click on an item does it and closes the
// menu; a click outside or Esc closes it; the arrow keys move between its items.
// Its flyouts (Demos) carry .flyout; any open one goes with it.
function closeAppMenu() {
  const m = $('#app-menu');
  if (!m || m.hidden) return;
  document.querySelectorAll('.flyout').forEach((f) => { f.hidden = true; });
  m.hidden = true;
  $('#btn-menu').setAttribute('aria-expanded', 'false');
}
// Show a flyout to the right of the menu, its top level with its item (a Windows submenu); on the
// left if there's no room on the right.
function showFlyout(fly, item) {
  fly.classList.add('flyout');
  const m = $('#app-menu').getBoundingClientRect(), r = item.getBoundingClientRect();
  fly.hidden = false;
  const w = fly.offsetWidth, h = fly.offsetHeight;
  const x = m.right + 4 + w <= innerWidth ? m.right + 4 : Math.max(4, m.left - 4 - w);
  fly.style.left = `${x}px`; fly.style.top = `${Math.max(4, Math.min(r.top - 6, innerHeight - h - 4))}px`;
}
function bindAppMenu() {
  const btn = $('#btn-menu'), m = $('#app-menu');
  const items = () => [...m.querySelectorAll('button')];
  btn.onclick = (e) => {
    e.stopPropagation();
    if (!m.hidden) { closeAppMenu(); return; }
    const r = btn.getBoundingClientRect();
    m.style.left = `${r.left}px`; m.style.top = `${r.bottom + 6}px`;
    m.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    items()[0]?.focus();
  };
  // every item but Demos (which opens its list) closes the menu once it has run
  // every item but one with a flyout (Demos) closes the menu once it's pressed (REV-120); capture,
  // so an item's own handler stopping the click can't keep the menu open
  m.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.getAttribute('aria-haspopup') !== 'true') closeAppMenu(); }, true);
  // hovering another item closes an open flyout
  m.addEventListener('mouseover', (e) => { const b = e.target.closest('button'); if (b && b.getAttribute('aria-haspopup') !== 'true') document.querySelectorAll('.flyout').forEach((f) => { f.hidden = true; }); });
  m.addEventListener('keydown', (e) => {
    const list = items(), i = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAppMenu(); btn.focus(); }
    else if (e.key === 'Tab') closeAppMenu();
  });
  document.addEventListener('pointerdown', (e) => { if (!m.hidden && !m.contains(e.target) && !btn.contains(e.target) && !e.target.closest?.('.flyout')) closeAppMenu(); }, true);
}

function bindTopbar() {
  bindAppMenu();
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
  // REV-375: every route in the drawing tidied at once; U does the same (REV-408)
  $('#btn-tidy').onclick = () => { tidyAll(); state.canvas.focus(); };
  $('#btn-help').onclick = actions.help;
  $('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('.close')) actions.help(); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#help').hidden) { e.stopImmediatePropagation(); actions.help(); }
  }, true);
  const fn = $('#file-name');
  // a text label's {file} follows the name as it's typed (REV-130)
  fn.addEventListener('input', () => { state.fileName = fn.value || 'Untitled'; state.dirty = true; emit(); invalidate(); });
  fn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { fn.blur(); state.canvas.focus(); } e.stopPropagation(); });
  $('#file-input').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (err) { prjAlert(`Could not open ${f.name}: it is not a JSON file (${err.message}).`); return; }
    // a project file (.wireable-project.json) opens as a project, as from the Projects panel (REV-178)
    if (data?.wireable === 'project' && typeof openProjectFile === 'function') { await openProjectFile(f); return; }
    if (!(await okToDiscard())) return;
    try {
      openDocument(data, f.name.replace(/\.wireable\.json$|\.json$/i, ''));
    } catch (err) {
      prjAlert(`Could not open ${f.name}: ${err.message}`);
    }
  });
  window.addEventListener('beforeunload', (e) => { if (state.dirty && state.doc.comps.length) { e.preventDefault(); } });
}
// The drawing's name is as wide as its text: CSS does it where the browser can (field-sizing);
// elsewhere it's measured here (REV-130).
const NAME_SIZING = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
function sizeNameField(fn) {
  if (NAME_SIZING) return;
  const cs = getComputedStyle(fn);
  mctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  fn.style.width = `${Math.ceil(mctx.measureText(fn.value || fn.placeholder || '').width) + 20}px`;
}
function refreshTopbar() {
  const fn = $('#file-name');
  if (fn !== document.activeElement) fn.value = state.fileName;
  sizeNameField(fn);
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
      <div class="help-row"><span class="seq">inspector</span><span>Shielded chip shields a wire or cable; Own shield shields one conductor inside its cable; Add conductor routes one more out of a cable</span></div>
      <div class="help-row"><span class="seq">drag any of a selection</span><span>Move the whole selection (beats a node's or wire's own drag)</span></div>
      <div class="help-row"><span class="seq">drag a wire</span><span>Pull out a bend point</span></div>
      <div class="help-row"><span class="seq">drag a cable</span><span>Pull out a route point</span></div>
      <div class="help-row"><span class="seq">drag a wire's end</span><span>Move that end (the selected wire's first, where ends stack)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}-drag a wire's end</span><span>Extend: a new wire from that point</span></div>
      <div class="help-row"><span class="seq">${kbd('Shift')}-drag a wire's end</span><span>Move every end on that point together; onto a pin with wires, swap them</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')} ${kbd(']')} / ${kbd('Ctrl')} ${kbd('[')}</span><span>Bring forward / send backward; with ${kbd('Shift')}, to the front / back</span></div>
      <div class="help-row"><span class="seq">wire end on a wire's end</span><span>Joins whatever that end is on (never a splice)</span></div>
      <div class="help-row"><span class="seq">move a part</span><span>Each wire's end and its node nearest the part come along (a cable's end too), so wires stay square</span></div>
      <div class="help-row"><span class="seq">several wires selected</span><span>Edit them all at once: label, gauge, color, tracer, shield (<i>mixed</i> where they differ)</span></div>
      <div class="help-row"><span class="seq">pin on pin</span><span>Attach parts with no wire; they move together</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}+drag · ${kbd('Ctrl')}+arrows</span><span>Move just the selection, off everything: attached parts stay, wire and cable ends stay behind, loose</span></div>
      <div class="help-row"><span class="seq">${kbd('Shift')}+drag · ${kbd('Shift')}+arrows</span><span>Move the selection without the wires' and cables' nearest bend points: only the wire ends on its pins follow</span></div>
      <div class="help-row"><span class="seq">select a wire, ${kbd('W')}</span><span>New wires copy all of it: color, tracer, gauge, label, label position, shield</span></div>
      <div class="help-row"><span class="seq">wire onto a wire</span><span>Splice: joins it there, a cable conductor's lead too (drag the splice to move that point)</span></div>
      <div class="help-row"><span class="seq">${kbd('B')}</span><span>Plain black box, to build an LRU from scratch</span></div>
      <div class="help-row"><span class="seq">${kbd('B')}${kbd('B')}</span><span>LRU from a template: search repo and My templates</span></div>
      <div class="help-row"><span class="seq">box selected</span><span>Click a side's <b>+</b> or press ${kbd('+')} to add one pin; drag a leader to reorder: a faint ghost stays where it was and it shows where it will land; ${kbd('Ctrl')}-drag moves it into another sub-group, group or connector, or out of one; ${kbd('Esc')} cancels</span></div>
      <div class="help-row"><span class="seq">red − on a pin · ${kbd('Del')}</span><span>Remove the pin (or the picked pins); on a linked LRU it is hidden instead (Show hidden brings it back)</span></div>
      <div class="help-row"><span class="seq">typing a new pin</span><span>${kbd('Tab')} number / function · ${kbd('Enter')} keep · ${kbd('Ctrl')}${kbd('Enter')} keep and add the next · ${kbd('Esc')} stop</span></div>
      <div class="help-row"><span class="seq">click / box-select leaders</span><span>Pick a box's pins: ${kbd('Ctrl')}-click toggles one, ${kbd('Shift')}-click picks the run from the last picked pin</span></div>
      <div class="help-row"><span class="seq">hover a connection mark</span><span>Tooltip: pin number, function, signal type and what it connects to</span></div>
      <div class="help-row"><span class="seq">click a connector's or group's name</span><span>Pick all its pins, on both sides, hidden ones too</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('G')}</span><span>Group the picked pins: a sub-group if they share a group, else a new group (not on a linked LRU)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('Shift')}${kbd('G')}</span><span>Take the picked pins out one level: out of their sub-group, else their group; a whole sub-group or group picked is removed (not on a linked LRU)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('J')}</span><span>Make the picked pins a connector (not on a linked LRU)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('Shift')}${kbd('J')}</span><span>Take the picked pins out of their connector; a whole connector picked is removed (not on a linked LRU)</span></div>
      <div class="help-row"><span class="seq">linked LRU</span><span>Placed from a template, or saved as one: its connectors, pin numbers and properties, groups and links are locked; label, layout, hiding, a pin's function and notes are this job's, each with Reset</span></div>
      <div class="help-row"><span class="seq">LRU panel</span><span>Template notes · Open source (its link, or the manual's number, revision and table) · Compare (with template) · Edit template · Reset layout, then Save template (a new version) or Cancel · Save as template on a box built from scratch</span></div>
      <div class="help-row"><span class="seq">drag a group's name</span><span>Move the group, or a sub-group by its name (box selected); with ${kbd('Ctrl')}, into another connector, or the sub-group into another group</span></div>
      <div class="help-row"><span class="seq">${kbd('↑')}${kbd('↓')} ${kbd('←')}${kbd('→')} on picked pins</span><span>Up and down: one place within their group or band (with ${kbd('Ctrl')}: one place at a time into and out of sub-groups, groups and connectors). Left and right: other side, keeping the connector (splits it)</span></div>
      <div class="help-row"><span class="seq">drag ↓</span><span>Select what's fully inside, plus bend points</span></div>
      <div class="help-row"><span class="seq">drag ↑</span><span>Select anything the box touches (dashed)</span></div>
      <div class="help-row"><span class="seq">double-click</span><span>Edit a label, or remove a bend point</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}-click · ${kbd('Shift')}-click</span><span>Toggle one item in the selection · add it to the selection</span></div>
      <div class="help-row"><span class="seq">right-click</span><span>Cancel or finish what you are doing; with nothing going on, clear the selection</span></div>
      <div class="help-row"><span class="seq">${kbd('Enter')}</span><span>Edit label of selection (picked pins: their text; ${kbd('Ctrl')}${kbd('Enter')} goes to the next)</span></div>
      <div class="help-row"><span class="seq">${kbd('Tab')} ${kbd('Shift')}${kbd('Tab')}</span><span>Rotate / mirror the part being placed, or the one selected part (an LRU only mirrors: its connectors swap sides)</span></div>
      <div class="help-row"><span class="seq">${kbd('←')}${kbd('→')}${kbd('↑')}${kbd('↓')}</span><span>Nudge selection (box pins picked: move the pins)</span></div>
      <div class="help-row"><span class="seq">${kbd('Del')}</span><span>Delete selection (picked pins first)</span></div>
      <div class="help-row"><span class="seq">${kbd('Backspace')}</span><span>Clear the selected wires', conductors' and cables' bend points (deletes when no wire is selected)</span></div>
      <div class="help-row"><span class="seq">${kbd('Esc')}</span><span>Cancel / back to select (picked pins: clear them first; during a drag: cancel it, putting everything back)</span></div>
      <div class="help-row"><span class="seq">wheel</span><span>Zoom at cursor</span></div>
      <div class="help-row"><span class="seq">middle-drag · ${kbd('Space')}+drag</span><span>Pan</span></div>
      <div class="help-row"><span class="seq">${kbd('Home')}</span><span>Fit diagram to view</span></div>
      <div class="help-row"><span class="seq">${kbd('U')}</span><span>Tidy up: the selection's routes, or every route when nothing is selected</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('Z')} / ${kbd('Ctrl')}${kbd('Y')}</span><span>Undo / redo</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('S')} / ${kbd('Ctrl')}${kbd('O')}</span><span>Save / open file</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('A')}</span><span>Select all (one LRU selected: pick all its pins, hidden ones too)</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('D')}</span><span>Duplicate the selection: the copies follow the mouse; click to place them, right-click or Esc to cancel</span></div>
      <div class="help-row"><span class="seq">${kbd('Ctrl')}${kbd('L')}</span><span>Lock or unlock the selected parts: a locked part can't be moved, turned, deleted or edited, but can still be wired to</span></div>
    </div></section>`;
}

// ---------- template search (B), a page of the bar (REV-52) ----------
// The search is one of the bar's pages, like any mode's: the B key and the field on its top row, the
// matches under it, the choices (plain box, import) and the key hints at the bottom.
// It is a tool like the wire or a family (state.tool 'search', REV-70): opening it ends any other tool
// and closes the inspector, as every tool does; closing it goes back to Select.
const tplUI = { get open() { return state.tool === 'search'; }, q: '', i: 0, results: [] };
const EXPORT_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.5h10"/></svg>';
function openTemplatePanel() {
  closeEditor();
  setTool('search');
  const input = $('#tpl-q');
  input.value = tplUI.q;
  renderTemplateList();
  input.focus(); input.select();
}
function closeTemplatePanel() {
  if (!tplUI.open) return;
  setTool('select');
  state.canvas.focus();
}
// The bar's search page: built once when it opens, so the field keeps its text, caret and focus.
function tplHudHtml() {
  return `<button class="hud-back" data-back="1" title="Back (Esc)" aria-label="Back">${BACK_ICON}</button>
    <div class="hud-row tpl-head"><span class="keys"><span class="keystep cur">${kbd('B')}</span></span><span class="name">LRU</span><input id="tpl-q" spellcheck="false" autocomplete="off" placeholder="Search templates: name, maker, model…"><span class="sep"></span><span id="tpl-status" class="muted status"></span></div>
    <div id="tpl-panel">
      <div class="tpl-cols"><span>Template</span><span>Maker</span><span>Version</span><span>Source</span><span></span></div>
      <div id="tpl-list"></div>
    </div>
    <div class="hud-choices"><div class="hud-next"><button data-act="plain" title="Build an LRU from scratch (B on the canvas)">${kbd('B')} Plain black box</button><button data-act="import" title="Add template files to My templates">Import template…</button></div></div>
    <div class="hud-hint">${kbd('↑')}${kbd('↓')} choose ${kbd('Enter')} place ${kbd('Esc')} done</div>`;
}
function renderTemplateList() {
  if (!tplUI.open || !$('#tpl-list')) return;
  tplUI.results = searchTemplates(tplUI.q);
  tplUI.i = clamp(tplUI.i, 0, Math.max(0, tplUI.results.length - 1));
  const rows = tplUI.results.map((e, i) => `<div class="tpl-row${i === tplUI.i ? ' on' : ''}" data-i="${i}">
      <span class="tpl-name" title="${esc(e.model && e.model !== e.name ? `${e.name} · ${e.model}` : e.name)}">${esc(e.name)}${e.model && e.model !== e.name ? `<span class="muted tpl-model">${esc(e.model)}</span>` : ''}</span>
      <span class="tpl-maker">${esc(e.maker || '')}</span>
      <span class="ver">v${esc(e.version)}</span>
      <span class="src ${e.source}">${e.source === 'repo' ? 'Repo' : 'My templates'}</span>
      <span class="tpl-acts"><button class="icon" data-dl="${i}" title="Export as a file, to share it or commit it to the repo">${EXPORT_ICON}</button>${e.source === 'mine' ? `<button class="icon" data-rm="${i}" title="Remove from My templates">×</button>` : ''}</span>
    </div>`).join('');
  const empty = tplState.repoStatus === 'loading' ? 'Loading templates…'
    : tplUI.q ? 'No templates match.' : 'No templates yet. Import one, or save a box as a template.';
  $('#tpl-list').innerHTML = rows || `<div class="tpl-empty muted">${empty}</div>`;
  const st = $('#tpl-status');
  st.textContent = tplState.repoStatus === 'unavailable'
    ? 'Repo templates could not be loaded (they need the app to be served)'
    : `${tplState.repo.length} in the repo · ${tplState.mine.length} mine`;
  st.title = tplState.repoStatus === 'unavailable' ? 'Repo templates could not be loaded (they need the app to be served, e.g. from GitHub Pages).' : `${tplState.repo.length} in the repo · ${tplState.mine.length} in My templates`;
  $('#tpl-list .tpl-row.on')?.scrollIntoView({ block: 'nearest' });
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
// A click on the search page; true when it was one (the bar's own buttons are handled by bindHUD).
function onTemplateClick(e) {
  if (!tplUI.open) return false;
  const input = $('#tpl-q');
  const dl = e.target.closest('[data-dl]'), rm = e.target.closest('[data-rm]');
  if (dl) { const en = tplUI.results[Number(dl.dataset.dl)]; if (en) exportTemplateEntry(en); input.focus(); return true; }
  if (rm) { const en = tplUI.results[Number(rm.dataset.rm)]; if (en) deleteMine(en.id); input.focus(); return true; }
  if (e.target.closest('[data-back]')) { closeTemplatePanel(); return true; }
  if (e.target.closest('[data-act="import"]')) { $('#tpl-input').click(); return true; }
  if (e.target.closest('[data-act="plain"]')) { closeTemplatePanel(); enterPlace('B'); return true; }
  const row = e.target.closest('.tpl-row');
  if (row) { pickTemplate(Number(row.dataset.i)); return true; }
  if (e.target !== input) input.focus();
  return true;
}
function bindTemplatePanel() {
  document.body.insertAdjacentHTML('beforeend', '<input id="tpl-input" type="file" accept=".json,application/json" multiple hidden>');
  const hud = $('#hud');
  hud.addEventListener('input', (e) => {
    if (e.target.id !== 'tpl-q') return;
    tplUI.q = e.target.value; tplUI.i = 0; renderTemplateList();
  });
  hud.addEventListener('keydown', (e) => {
    if (e.target.id !== 'tpl-q') return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeTemplatePanel(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); tplUI.i++; renderTemplateList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); tplUI.i = Math.max(0, tplUI.i - 1); renderTemplateList(); }
    else if (e.key === 'Enter') { e.preventDefault(); pickTemplate(tplUI.i); }
  });
  // pressing anywhere off the bar closes the search
  document.addEventListener('pointerdown', (e) => { if (tplUI.open && !hud.contains(e.target)) closeTemplatePanel(); }, true);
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
  subscribe(renderCompare);
  refresh();
}
