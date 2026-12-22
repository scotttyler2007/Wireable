// The hints line (REV-404): one line at the top of the drawing that says what can be done right now,
// from what's going on: the tool, a drag, what's under the pointer, what's picked, the view, an open
// panel. It never takes a click.
//
// Every hint is in HINT_RULES below, in order: the first rule whose `when` matches is shown. To change
// what a hint says, change its text here; to teach something new, add a rule where it belongs. A rule's
// text marks keys as {Ctrl}, {Shift}, {Esc} ... (drawn as keys), and parts of the hint with " · ".
//
// It's on unless turned off: the bulb button in the top bar turns it off; Menu → Show hints turns it
// back on. The choice is kept in this browser.

const HINTS_KEY = 'wireable.hints';
const hints = { on: localStorage.getItem(HINTS_KEY) !== '0', text: null, raf: 0 };

// ---------- what's going on ----------
function hintCtx() {
  const items = selItems();
  const comps = items.filter((it) => it.t === 'comp').map((it) => getComp(it.id)).filter(Boolean);
  const wires = items.filter((it) => it.t === 'wire').map((it) => getWire(it.id)).filter(Boolean);
  const nodes = items.filter((it) => it.t === 'cp' || it.t === 'tp');
  const pk = typeof boxPicks === 'function' ? boxPicks() : null;
  const c1 = comps.length === 1 && items.length === 1 ? comps[0] : null;
  const hov = state.hover || null, hc = hov?.comp || null;
  const cable = items.length && typeof selectedCable === 'function' ? selectedCable(items) : null;
  const shown = (id) => { const el = document.getElementById(id); return !!el && !el.hidden; };
  return {
    tool: state.tool, drag: state.drag?.kind || '', dup: !!state.dup, flags: !!state.flagPlace,
    tpl: typeof tplUI !== 'undefined' && tplUI.open, place: state.place, wiring: !!state.wire, cableN: state.cableN || 0,
    cableDraft: state.cableDraft || null, cond: !!state.cond,
    hov, ht: hov?.t || '', hk: hc ? kindOf(hc) : '', hc, hovSel: !!hc && comps.includes(hc),
    n: items.length, items, comps, wires, nodes, pk, c1, k1: c1 ? kindOf(c1) : '', cable,
    locked: comps.some(isLocked) || (!!pk && isLocked(pk.comp)),
    kept: typeof chalKeepsLocked === 'function' && (comps.some(chalKeepsLocked) || (!!pk && chalKeepsLocked(pk.comp))), // a challenge's own part (REV-418)
    view: viewOn() && typeof activeView === 'function' ? activeView()?.type || 'view' : '',
    empty: !state.doc.comps.length && !state.doc.wires.length,
    help: shown('help'), prj: shown('prj'), out: shown('out-dlg'),
    tables: typeof tp !== 'undefined' && tp.open, checks: typeof checks !== 'undefined' && !!checks.panel,
    notes: shown('notes-panel'),
  };
}

// ---------- the rules, first match wins ----------
const hintRule = (when, text) => ({ when, text });
const HINT_RULES = [
  // dialogs and panels that cover the drawing
  hintRule((s) => s.help, 'Every key and gesture is listed here · {Esc} closes'),
  hintRule((s) => s.prj, "Click a project's name to open it · New project starts one · Download saves a copy to your downloads folder · its notes and revision are kept with it"),
  hintRule((s) => s.out, 'Pick what to export: the drawing or a table, and the page direction · the PDF opens in a new tab, to save or print from there'),
  hintRule((s) => s.tpl, 'Type a maker, model or part number to find a template · {↑}{↓} pick · {Enter} places it · {Esc} goes back'),

  // modes that hold everything else
  hintRule((s) => s.dup, 'Move the copies where you want them · click to place · right-click or {Esc} cancels'),
  hintRule((s) => s.flags, 'Click to place a flag for the note · each click places another · {Enter} or right-click when done'),

  // drags, while they're happening
  hintRule((s) => s.drag === 'marquee' && state.drag.y1 < state.drag.y0, 'Dragging up: everything the box touches is picked · drag down instead to pick only what is wholly inside · {Shift} adds to the selection'),
  hintRule((s) => s.drag === 'marquee', 'Dragging down: everything wholly inside the box is picked · drag up instead to pick what it touches · {Shift} adds to the selection'),
  hintRule((s) => s.drag === 'move' && s.nodes.length === 1, 'Bends in line with this one come along · hold {Shift} when you start to move it alone · {Esc} puts it back'),
  hintRule((s) => s.drag === 'move', 'Release to drop · wires follow the pins they are on · {Esc} puts everything back'),
  hintRule((s) => s.drag === 'reorder', 'Drop the pins where they should go · {Shift} reorders without leaving spaces · {Ctrl} moves them into or out of a connector'),
  hintRule((s) => s.drag === 'wiredrag' || s.drag === 'pinwire', 'Release on a connection point to wire to it · release anywhere else for a loose end · {Esc} cancels'),
  hintRule((s) => s.drag === 'wend', 'Drop the end on a connection point to connect it there · drop it on nothing to leave it loose'),
  hintRule((s) => s.drag === 'leader', 'Drop the leader where it should point · drag its line for a bend · double-click a bend to remove it'),
  hintRule((s) => s.drag === 'pan', 'Release to stop panning · the wheel zooms · {Home} fits the drawing'),
  hintRule((s) => s.drag === 'gang', 'Release to set the group · {Esc} cancels'),
  hintRule((s) => s.drag && !s.drag.startsWith('pending') && s.drag !== 'none', 'Release to finish · {Esc} cancels'),

  // the tools
  hintRule((s) => s.tool === 'place' && s.place?.template, 'Click to place this LRU · {B} searches the templates again · {Esc} cancels'),
  hintRule((s) => s.tool === 'place' && s.place?.committed, 'Type its label now · {Enter} places another · {Esc} or right-click when done'),
  hintRule((s) => s.tool === 'place' && resolveSeq(s.place?.seq)?.kind === 'box', 'Click to place a plain LRU, then add its pins · press {B} again to search the templates instead'),
  hintRule((s) => s.tool === 'place', 'Click to place · the chips below pick the exact part (or keep typing its keys) · {Tab} rotates · {Shift}+{Tab} mirrors · {Esc} cancels'),
  hintRule((s) => s.tool === 'wire' && s.cableN && s.cableDraft && s.cableDraft.starts?.length >= s.cableN && !s.cableDraft.ends?.length && !s.cableDraft.routeDone, 'Click to lay the cable\'s route · {Enter} when the route is done, then click each conductor\'s end'),
  hintRule((s) => s.tool === 'wire' && s.cableN, 'Click each conductor\'s connection point in turn, then lay the route · {2}–{9} changes the count · the Shielded chip adds a shield'),
  hintRule((s) => s.tool === 'wire' && s.wiring, 'Each click bends the wire · click a connection point to finish · {Enter} leaves the end loose · {Esc} cancels'),
  hintRule((s) => s.tool === 'wire', 'Click or drag from a connection point to start a wire · the swatches set its color · {2}–{9} draws a cable instead · {Esc} when done'),
  hintRule((s) => s.tool === 'conductor', 'Click to bend the new conductor · click a connection point to end it · {Enter} leaves this end loose · {Esc} cancels'),

  // what's under the pointer (when it isn't what's picked)
  hintRule((s) => s.ht === 'boxadd', 'Click {+} to add a pin here: type its number, {Tab} to its function, {Ctrl}+{Enter} adds the next one'),
  hintRule((s) => s.ht === 'boxdel', 'Click {−} to remove this pin'),
  hintRule((s) => s.ht === 'pin' && s.hc && isLocked(s.hc), 'Drag from here to draw a wire: a locked part can still be wired to'),
  hintRule((s) => s.ht === 'pin', 'Drag from this connection point to draw a wire · click to pick the pin'),
  hintRule((s) => s.ht === 'wend', 'Drag this end onto a connection point to connect it · drag it off to disconnect'),
  hintRule((s) => s.ht === 'cp', 'Drag to move this bend: bends in line come along · {Shift}+drag moves it alone'),
  hintRule((s) => s.ht === 'tp', 'Drag to move this route point of the cable · {Shift}+drag moves it alone'),
  hintRule((s) => s.ht === 'spin', 'A shield: click to pick its cable · with the wire tool, start a wire here to ground it'),
  hintRule((s) => s.ht === 'splice', 'A splice: drag to slide it along its wire · {Ctrl}+drag starts a new wire from it'),
  hintRule((s) => s.ht === 'leader' && s.hov.node != null, 'Drag to move this bend · double-click to remove it'),
  hintRule((s) => s.ht === 'leader' && s.hov.insert != null, "Drag the leader's line to pull out a bend"),
  hintRule((s) => s.ht === 'leader', "Drag the leader's end to where it should point · the end mark is set in the panel"),
  hintRule((s) => s.ht === 'resize', 'Drag to set the text width · double-click to fit the text again'),
  hintRule((s) => s.ht === 'wlabel' || s.ht === 'cblabel', 'Drag the label along its wire · it moves to the next run as it passes a bend · double-click to edit it'),
  hintRule((s) => s.ht === 'colabel', 'A reference callout: the wire carries on at the other break · click to pick the wire · Join in its panel puts it back together'),
  hintRule((s) => s.ht === 'wire' && s.hov?.wire?.cable != null, 'Click to pick the cable · {Ctrl}+click picks single conductors · drag to add a route point'),
  hintRule((s) => s.ht === 'wire', 'Click to pick the wire · drag it to pull out a bend · double-click to edit its label'),
  hintRule((s) => s.ht === 'grun', "Click to pick this group's pins on this side · drag to move the group · {Shift}+drag reorders · {Ctrl}+drag moves it into or out of a connector"),
  hintRule((s) => s.ht === 'chead', "Click to pick this connector's pins on this side and open the connector's panel · drag its name to move it"),
  hintRule((s) => s.ht === 'blead', 'Drag the pin to move it · double-click its number or function to edit it'),
  hintRule((s) => s.ht === 'facepin' || s.ht === 'faceblock', "Click to pick this contact's pin · drag the face to move it"),
  // a part's own pin names and label (REV-422): the LRU hint below is only for LRUs
  hintRule((s) => s.ht === 'plabel' && s.hk !== 'box' && !s.hovSel, "Click to pick the part · drag from the pin's circle to draw a wire · double-click the name to edit it"),
  hintRule((s) => s.ht === 'clabel' && s.hk !== 'box' && !s.hovSel, 'Click to pick the part · double-click to edit its label · the panel sets which side of the part it sits'),
  hintRule((s) => (s.ht === 'barea' || s.ht === 'clabel' || s.ht === 'plabel' || s.ht === 'flabel') && !s.hovSel, 'Click to pick the LRU · drag to move it · double-click a pin name or function to edit it'),
  hintRule((s) => s.ht === 'comp' && s.hc && !s.hovSel && typeof chalKeepsLocked === 'function' && chalKeepsLocked(s.hc), 'Part of the challenge: it stays where it is, but it can be wired to · click to pick and inspect it'),
  hintRule((s) => s.ht === 'comp' && s.hc && !s.hovSel && isLocked(s.hc), 'Locked: click to pick and inspect it · it stays where it is · {Ctrl}+{L} unlocks it once picked'),
  hintRule((s) => s.ht === 'comp' && s.hk === 'text' && !s.hovSel, 'Click to pick the text · double-click to edit it · drag to move it'),
  hintRule((s) => s.ht === 'comp' && (s.hk === 'notes' || s.hk === 'flag') && !s.hovSel, 'Click to pick · drag to move · double-click to edit the note'),
  hintRule((s) => s.ht === 'comp' && s.hk === 'ground' && !s.hovSel, 'Click to pick the ground · drag to move it · a ground wired to a pin follows that pin when it moves'),
  hintRule((s) => s.ht === 'comp' && !!s.hc?.mate && !s.hovSel, 'Click to pick the connector · its plug and jack pins pair up: click a pair to pick both'),
  hintRule((s) => s.ht === 'comp' && !s.hovSel && !!switchPositions(s.hc), 'Click to pick · drag to move · double-click flips it to its next position'),
  hintRule((s) => s.ht === 'comp' && !s.hovSel, 'Click to pick · drag to move · {Ctrl}+click adds it to the selection'),

  // what's picked
  hintRule((s) => s.kept && s.n === 1, 'Part of the challenge: it stays where it is and its panel is read only · it can still be wired to'),
  hintRule((s) => s.locked && s.n === 1, 'Locked: it stays where it is and its panel is read only · it can still be wired to · {Ctrl}+{L} unlocks it'),
  hintRule((s) => s.pk && s.pk.pins.length > 1, '{↑}{↓} move the pins, leaving spaces · {Shift}+{↑}{↓} reorders · {Ctrl}+{G} groups them · {Ctrl}+{J} puts them in a connector · {Delete} removes them'),
  hintRule((s) => s.pk, '{↑}{↓} move the pin, leaving a space · {Shift}+{↑}{↓} reorders · {Ctrl}+click or {Shift}+click picks more · double-click its number to edit it'),
  hintRule((s) => s.k1 === 'box' && s.view, 'In a view, an LRU shows only the pins this view needs · move it and its pins freely · {Shift}+{Tab} mirrors it here only · {Delete} takes it out of this view'),
  hintRule((s) => s.k1 === 'box' && s.c1?.edit, 'Editing the template: add, remove and arrange its pins, then Save in the panel · changes go to every LRU made from it'),
  hintRule((s) => s.k1 === 'box' && s.c1?.template, 'Click a connector or group name to pick its pins · {Shift}+{Tab} mirrors it, swapping its sides · {V} makes a view of it · {Ctrl}+{L} locks it · the panel compares it with its template'),
  hintRule((s) => s.k1 === 'box' && !!s.c1?.mate, 'Drag to move · {Tab} turns it · {Shift}+{Tab} mirrors it · Show in the panel draws the plug, the jack or both'),
  hintRule((s) => s.k1 === 'box', 'Hover a side and click {+} to add pins · click a connector or group name to pick its pins · {Shift}+{Tab} mirrors it · {Ctrl}+{L} locks it · Save as template keeps it for reuse'),
  hintRule((s) => s.k1 === 'text', 'Double-click to edit · {Tab} turns it · drag its corner to set the width · the panel adds a frame, a leader, and chips for the date and revision'),
  hintRule((s) => s.k1 === 'notes', 'Double-click to edit a note · Add flags in the panel puts its numbered flags on the drawing'),
  hintRule((s) => s.k1 === 'flag', 'Drag the flag to where it points · its number follows its note'),
  hintRule((s) => s.k1 === 'node', 'Drag to slide the splice along its wire · {Ctrl}+drag starts a new wire from it · {Delete} removes it'),
  hintRule((s) => s.k1 === 'ground', '{Tab} turns it · it follows the pin it is wired to · {Delete} removes it'),
  hintRule((s) => s.c1 && !!switchPositions(s.c1) && !!switchPoleSeqs(s.c1), 'Double-click it to flip it to its next position, or pick one under Position in the panel · Poles and Type there change the switch, its wires kept · {Tab} turns it · {Shift}+{Tab} mirrors it'),
  hintRule((s) => s.c1 && !!switchPositions(s.c1), 'Double-click it to flip it to its next position, or pick one under Position in the panel · {Tab} turns it · {Shift}+{Tab} mirrors it'),
  hintRule((s) => s.c1, '{Tab} turns it · {Shift}+{Tab} mirrors it · {Ctrl}+{D} duplicates · {Ctrl}+{L} locks · {Delete} removes it'),
  hintRule((s) => s.cable && s.wires.length > 1 && s.n === s.wires.length, 'Drag along the cable to add a route point · click one conductor to change only it · {Backspace} clears its bends'),
  hintRule((s) => s.n === 1 && s.wires.length === 1 && s.wires[0].cable != null, 'A single conductor: its color and label are its own · drag it to bend its lead · {Backspace} clears its bends'),
  hintRule((s) => s.n === 1 && s.wires.length === 1, 'Drag the wire to bend it · drag its label along it · {Backspace} clears its bends · Split in the panel breaks it into a reference callout'),
  hintRule((s) => s.wires.length > 1 && s.n === s.wires.length, 'The panel sets the color, gauge and label of every picked wire at once · {Backspace} clears all their bends'),
  hintRule((s) => s.nodes.length === 1, 'Drag or {↑}{↓}{←}{→}: bends in line come along · {Shift} moves it alone · {Delete} removes it'),
  hintRule((s) => s.nodes.length > 1 && s.n === s.nodes.length, 'Drag or use the arrows to move the picked bends together · {Delete} removes them'),
  hintRule((s) => s.n > 1 && s.locked, 'Moves and deletes leave the locked parts where they are · {Ctrl}+{L} locks or unlocks them all'),
  hintRule((s) => s.n > 1, 'Drag or use the arrows to move them all · {Ctrl}+click adds or takes one out · {Ctrl}+{D} duplicates · {Ctrl}+{L} locks · {Delete} removes'),

  // nothing in particular
  hintRule((s) => s.tables, 'Click a row to find it on the drawing · {↑}{↓} steps through the rows · the header buttons switch tables and export them'),
  // a challenge's Goals tab (REV-419)
  hintRule((s) => s.checks && typeof chalShowsGoals === 'function' && chalShowsGoals(), 'Goals tick themselves off as the drawing meets them · Hint shows how to do one · the Checks tab beside it lists the usual checks'),
  hintRule((s) => s.checks, "Click a check to go to what it's about · fix it, or acknowledge it if it's meant to be that way"),
  hintRule((s) => s.view, 'A view shows part of the master: move parts, arrange pins and route wires freely · connections are made on the Master tab'),
  hintRule((s) => s.empty, 'Pick a part from the bar on the left, or press its letter ({B} LRU, {S} switch, {G} ground) · {W} draws wires · {?} lists every key'),
  hintRule(() => true, 'Click to pick · drag down for a box that picks what is inside, up for what it touches · {Space}+drag pans · the wheel zooms · {U} tidies every route · {E} tables · {X} checks'),
];

// ---------- drawing it ----------
const hintHtml = (t) => esc(t).replace(/\{([^}]+)\}/g, (_, k) => kbd(k));
function hintText() {
  const s = hintCtx();
  for (const r of HINT_RULES) { try { if (r.when(s)) return r.text; } catch { /* a rule that can't tell: skip it */ } }
  return '';
}
function refreshHints() {
  hints.raf = 0;
  const el = document.getElementById('hints');
  if (!el) return;
  el.hidden = !hints.on;
  if (!hints.on) return;
  const t = hintText();
  if (t !== hints.text) { hints.text = t; el.innerHTML = hintHtml(t); }
  placeHints(el);
}
const scheduleHints = () => { if (!hints.raf) hints.raf = requestAnimationFrame(refreshHints); };
// Centered in the widest gap the panels leave at the top of the drawing, below the view tabs. If no
// gap is wide enough, it goes under the panels that float at the top (the checks and notes panels),
// beside the inspector, which runs the full height.
const HINTS_MIN_W = 280;
function placeHints(el) {
  const stage = document.getElementById('stage');
  if (!stage) return;
  const S = stage.getBoundingClientRect(), pad = 12;
  const rect = (id) => { const p = document.getElementById(id); if (!p || p.hidden) return null; const r = p.getBoundingClientRect(); return r.width && r.height ? r : null; };
  // a dialog over the drawing (projects, export, keys): the line sits over it, at the top of the window
  const dlg = ['prj', 'out-dlg', 'help'].some((id) => !!rect(id));
  el.classList.toggle('over', dlg);
  if (dlg) { el.style.top = '12px'; el.style.left = '50%'; el.style.maxWidth = 'min(760px, calc(100vw - 32px))'; return; }
  const insp = rect('inspector'), floats = ['checks-panel', 'notes-panel'].map(rect).filter(Boolean);
  const tabsH = parseFloat(getComputedStyle(stage).getPropertyValue('--tabs-h')) || 0;
  const band = S.top + tabsH + 60; // the line's own height at the top
  // the widest stretch of [S.left, S.right] that none of `rs` covers
  const widest = (rs) => {
    let gaps = [[S.left + pad, S.right - pad]];
    for (const r of rs) gaps = gaps.flatMap(([a, b]) => [[a, Math.min(b, r.left - pad)], [Math.max(a, r.right + pad), b]]).filter(([a, b]) => b - a > 0);
    return gaps.reduce((m, g) => (g[1] - g[0] > m[1] - m[0] ? g : m), [0, 0]);
  };
  let g = widest([insp, ...floats.filter((r) => r.top < band)].filter(Boolean)), top = `${S.top + tabsH + 8}px`;
  if (g[1] - g[0] < HINTS_MIN_W && floats.length) {
    // under the floating panels
    top = `${Math.max(...floats.map((r) => r.bottom)) + 8}px`;
    g = widest([insp].filter(Boolean));
  }
  el.style.top = top;
  el.style.left = `${(g[0] + g[1]) / 2}px`;
  el.style.maxWidth = `${Math.max(160, g[1] - g[0])}px`;
}
function setHintsOn(on) {
  hints.on = on;
  localStorage.setItem(HINTS_KEY, on ? '1' : '0');
  const b = document.getElementById('btn-hints');
  if (b) b.hidden = !on;
  const m = document.getElementById('btn-hints-menu');
  if (m) m.querySelector('span').textContent = on ? 'Hide hints' : 'Show hints';
  hints.text = null;
  refreshHints();
}

// ---------- start ----------
const BULB_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.5h4M6.6 14.5h2.8M5.6 10.5C4.4 9.6 3.6 8.3 3.6 6.8a4.4 4.4 0 0 1 8.8 0c0 1.5-.8 2.8-2 3.7v.6H5.6z"/></svg>';
function initHints() {
  if (!document.getElementById('hints')) {
    const el = document.createElement('div');
    el.id = 'hints';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el); // (on the page, not in the drawing's layer, so it can sit over a dialog)
  }
  const help = document.getElementById('btn-help');
  if (help && !document.getElementById('btn-hints')) {
    const b = document.createElement('button');
    b.id = 'btn-hints';
    b.className = 'icon';
    b.title = 'Hints are on: click to turn them off (Menu → Show hints turns them back on)';
    b.setAttribute('aria-label', 'Turn hints off');
    b.innerHTML = BULB_ICON;
    b.onclick = () => setHintsOn(false);
    help.before(b);
  }
  const menu = document.getElementById('app-menu');
  if (menu && !document.getElementById('btn-hints-menu')) {
    menu.insertAdjacentHTML('beforeend', '<hr><button id="btn-hints-menu" role="menuitem" title="The line at the top of the drawing that says what you can do right now"><span>Show hints</span></button>');
    document.getElementById('btn-hints-menu').addEventListener('click', () => { setHintsOn(!hints.on); menu.hidden = true; document.getElementById('btn-menu')?.setAttribute('aria-expanded', 'false'); });
  }
  subscribe(scheduleHints);
  for (const ev of ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'click', 'resize']) window.addEventListener(ev, scheduleHints, { passive: true });
  setInterval(scheduleHints, 500); // panels that open and close without telling anyone
  setHintsOn(hints.on);
}
initHints();
