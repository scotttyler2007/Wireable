// Panels (design 6.3, LRU-160 to 166): tables of what the current view shows, in a panel docked
// under the canvas. Two tables:
//  - the pin table (LRU-161 to 164): a header row per LRU, then per connector, with sub-headings per
//    group and sub-group; every header collapses its section. Page markers along the panel's edge
//    (LRU-163) jump to each LRU and connector once the table is long enough to need them.
//  - the interconnect table (LRU-165): one row per wire, read left to right as the instructions
//    for making it.
// Clicking a row selects that pin or wire on the canvas (LRU-166), and the canvas selection
// highlights the matching rows. In a view the tables list what the view shows (panelSubject).
//
// The data functions (pinTableData, wireTableData) and the HTML builders (pinTableHtml,
// wireTableHtml) are shared with printing and CSV export (js/output.js). Connectivity comes from
// the checks' net walker (buildNets and netMembers in js/checks.js). Loads after checks.js and
// starts itself.

const TABLES_KEY = 'e'; // the key that opens and closes the panel (no part's key sequence uses E)
const TP_HEIGHT_KEY = 'wireable.tables.h';
const tp = {
  open: false,
  tab: 'pins', // pins | wires
  collapsed: new Set(), // section keys: L<comp>, L<comp>/K<conn>, .../G<group>, .../S<sub>
  dataSig: '', selSig: '', timer: 0,
  pins: null, wires: null, // the last built data
  fromTable: false, // the current selection came from a row click: don't scroll the table to it
};

// ---------- subject (LRU-160) ----------
// What the panel lists: the parts and wires the current view shows.
// In a view (js/views.js) that's the view's LRUs, parts and wires, taken from the master; the data
// (far ends, connection status) is always worked out on the whole master. Everything in the panel,
// printing and CSV goes through this one function. printBounds() in js/output.js is its twin for the
// drawing.
function panelSubject() {
  const v = typeof viewSubject === 'function' ? viewSubject() : null;
  return v || { kind: 'master', name: 'Master', comps: state.doc.comps, wires: state.doc.wires };
}

// ---------- names ----------
const tpEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const tpNat = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
const tpIsBox = (c) => Array.isArray(c?.pins) && kindOf(c) === 'box';
const tpBoxName = (c) => chkCompName(c);
// A part that isn't an LRU, at one of its pins: "CB1 5A" or "K1 pin 86" (only parts with several pins).
function tpPartName(c, pid) {
  const name = chkCompName(c);
  const n = symbolFor(c)?.pins?.length || 0;
  return n > 1 ? `${name} pin ${pid}` : name;
}
// A pin's function: the reference text (the manual's) and the as-built one, when they differ.
// TEMPLATE OVERRIDES HOOK: today the only as-built function is a configured one (pin.cfg, LRU-28).
// When per-job overrides land (12.5), return the overridden function as `built` and the template's
// as `ref`.
function tpPinFunc(c, p) {
  // reference = the template's function (LRU-27); as-built = this job's override or configured function
  const o = typeof pinOverrides === 'function' ? pinOverrides(c, p) : {};
  const ref = 'func' in o ? o.func : p.func || '';
  const job = p.cfg || p.func || '';
  const built = job !== ref ? job : '';
  return { ref, built, text: built || ref };
}
const tpPinNum = (c, p) => {
  const cn = boxConn(c, p.conn)?.name;
  return `${cn ? `${cn}-` : ''}${p.label || '?'}`;
};

// ---------- data ----------
function tpWiresByPin(wires) {
  const m = new Map();
  for (const w of wires) for (const r of [w.a, w.b]) {
    const k = `${r.c}:${r.p}`;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(w);
  }
  return m;
}
// What a wire is: its number (label), gauge, color, and the cable, shield or pair it belongs to.
function tpWireInfo(w) {
  const cb = w.cable != null ? getCable(w.cable) : null;
  const extra = [];
  if (cb) {
    const n = cableMembers(cb).length;
    const label = cableText(cb);
    if (n > 1) extra.push(label ? `cable ${label}${cb.shield && !/shld|shield/i.test(label) ? ', shielded' : ''}` : `${n}C cable${cb.shield ? ', shielded' : ''}`);
    else if (cb.shield) extra.push('shielded');
  }
  // a twisted pair or triple on an LRU it ends at
  for (const r of [w.a, w.b]) {
    const c = getComp(r.c);
    if (!tpIsBox(c)) continue;
    const l = pinLinks(c, r.p).find((k) => k.kind === 'pair' || k.kind === 'triple');
    if (l) { extra.push(LINK_KINDS[l.kind].name.toLowerCase()); break; }
  }
  return { id: w.id, num: wireText(w), gauge: wireGauge(w) || '', color: colorText(w), extra: extra.join(', ') };
}
// Everything a pin, or any point, is joined to by conductors, except itself: names.
function tpFarEnds(doc, nets, ref, skip = []) {
  const n = nets.netOf(ref);
  if (!n) return [];
  const own = `${ref.c}:${ref.p}`, skipK = new Set(skip.map((r) => `${r.c}:${r.p}`));
  const { box, parts } = netMembers(doc, n);
  const out = [];
  for (const m of box) {
    const k = `${m.c.id}:${m.p.id}`;
    if (k === own || skipK.has(k)) continue;
    out.push({ text: `${tpBoxName(m.c)} ${chkPinName(m.c, m.p)}`, ref: m.ref });
  }
  for (const m of parts) {
    const k = `${m.ref.c}:${m.ref.p}`;
    if (k === own || skipK.has(k)) continue;
    out.push({ text: tpPartName(m.c, m.ref.p), ref: m.ref });
  }
  return out.sort((a, b) => tpNat(a.text, b.text));
}

// The pin table: [{ c, key, name, model, pins, used, conns: [{ g, key, name, pins, used, loose:
// [pin rows], groups: [{ g, key, own: [rows], subs: [{ s, key, rows }] }] }] }]. Pins keep the
// box's drawn order (left side top to bottom, then the right) inside each section.
function pinTableData(subject = panelSubject()) { return withMaster(() => pinTableRows(subject)); }
function pinTableRows(subject) {
  const doc = state.doc, nets = buildNets(doc), status = connectionStatus(), byPin = tpWiresByPin(doc.wires);
  const lrus = subject.comps.filter(tpIsBox).sort((a, b) => tpNat(tpBoxName(a), tpBoxName(b)));
  const drawn = (a, b) => (a.side === b.side ? a.row - b.row : a.side === 'L' ? -1 : 1);
  return lrus.map((c) => {
    const L = `L${c.id}`;
    const row = (p) => {
      const ref = { c: c.id, p: p.id };
      return {
        c, p, key: `${c.id}:${p.id}`, num: p.label || '', fn: tpPinFunc(c, p),
        dir: optName(PIN_DIRS, p.dir), sig: optName(SIGNAL_TYPES, p.sig), state: optName(PIN_STATES, p.state || 'used'),
        req: !!p.req, notes: p.notes || '', volt: p.volt || '', amp: p.amp || '', gauge: p.gauge || '',
        wires: (byPin.get(`${c.id}:${p.id}`) || []).map(tpWireInfo),
        far: tpFarEnds(doc, nets, ref),
        used: !!status.get(`${c.id}:${p.id}`),
      };
    };
    const known = new Set((c.conns || []).map((g) => g.id));
    const units = [...(c.conns || []).map((g) => ({ g, pins: c.pins.filter((p) => p.conn === g.id) })),
      { g: null, pins: c.pins.filter((p) => !p.conn || !known.has(p.conn)) }].filter((u) => u.g || u.pins.length);
    const conns = units.map(({ g, pins }) => {
      const K = `${L}/K${g ? g.id : '-'}`;
      // a pin with no number and no function is a space on the box, not a pin (unless wired)
      const sorted = pins.filter((p) => p.label || p.func || byPin.has(`${c.id}:${p.id}`) || status.get(`${c.id}:${p.id}`)).sort(drawn);
      const gids = new Set((c.groups || []).map((x) => x.id));
      const loose = sorted.filter((p) => !p.group || !gids.has(p.group)).map(row);
      const groups = (c.groups || []).map((grp) => {
        const gp = sorted.filter((p) => p.group === grp.id);
        if (!gp.length) return null;
        const G = `${K}/G${grp.id}`;
        const sids = new Set((grp.subs || []).map((s) => s.id));
        const subs = (grp.subs || []).map((s) => ({ s, key: `${G}/S${s.id}`, rows: gp.filter((p) => p.sub === s.id).map(row) })).filter((s) => s.rows.length);
        return { g: grp, key: G, subs, own: gp.filter((p) => !p.sub || !sids.has(p.sub)).map(row), count: gp.length };
      }).filter(Boolean);
      const all = [...loose, ...groups.flatMap((x) => [...x.subs.flatMap((s) => s.rows), ...x.own])];
      return { g, key: K, name: g ? g.name || 'Connector' : 'No connector', loose, groups, count: all.length, used: all.filter((r) => r.used).length };
    });
    const total = conns.reduce((n, k) => n + k.count, 0), used = conns.reduce((n, k) => n + k.used, 0);
    return { c, key: L, name: tpBoxName(c), model: c.template?.name || '', conns, count: total, used };
  });
}

// One end of a wire, as the interconnect table shows it.
function tpEndInfo(doc, nets, ref, other) {
  if (isShieldPin(ref)) {
    const cb = getCable(ref.c);
    return { lru: `Shield${cb && cableText(cb) ? ` of ${cableText(cb)}` : ''}`, conn: '', pin: `end ${ref.p.slice(7)}`, fn: '', box: false, sort: 'zz', ref };
  }
  const c = getComp(ref.c);
  if (!c) return { lru: '?', conn: '', pin: '', fn: '', box: false, sort: 'zz', ref };
  if (tpIsBox(c)) {
    const p = c.pins.find((q) => q.id === ref.p);
    const conn = boxConn(c, p?.conn)?.name || '';
    return { lru: tpBoxName(c), conn, pin: p?.label || ref.p, fn: p ? tpPinFunc(c, p).text : '', box: true, c, p, ref,
      sort: `${tpBoxName(c)}\u0001${conn}\u0001${p?.label || ''}` };
  }
  if (isPointish(c)) {
    // a splice, node or terminal: say what else it joins, so each leg reads on its own
    const joins = tpFarEnds(doc, nets, ref, [other]).map((f) => f.text);
    return { lru: chkCompName(c), conn: '', pin: '', fn: joins.length ? `joins ${joins.join(', ')}` : '', box: false, splice: true, ref, sort: `zy${chkCompName(c)}` };
  }
  return { lru: chkCompName(c), conn: '', pin: (symbolFor(c)?.pins?.length || 0) > 1 ? ref.p : '', fn: '', box: false, ref, sort: `zx${chkCompName(c)}\u0001${ref.p}` };
}
// The interconnect table: one row per wire, its LRU end first ({ w, from, to, wire }).
function wireTableData(subject = panelSubject()) { return withMaster(() => wireTableRows(subject)); }
function wireTableRows(subject) {
  const doc = state.doc, nets = buildNets(doc);
  const rows = subject.wires.map((w) => {
    let from = tpEndInfo(doc, nets, w.a, w.b), to = tpEndInfo(doc, nets, w.b, w.a);
    if ((!from.box && to.box) || (from.box === to.box && tpNat(to.sort, from.sort) < 0)) [from, to] = [to, from];
    return { w, key: String(w.id), from, to, wire: tpWireInfo(w) };
  });
  return rows.sort((a, b) => tpNat(a.from.sort, b.from.sort) || tpNat(a.to.sort, b.to.sort));
}

// ---------- HTML ----------
const PIN_COLS = ['Pin', 'Function', 'Direction', 'Signal', 'State', 'Notes', 'Wire', 'Far end'];
const tpCaret = (key, open) => `<button class="tp-caret${open ? ' open' : ''}" data-tp-sec="${tpEsc(key)}" title="${open ? 'Collapse' : 'Expand'}" aria-expanded="${open}"><svg viewBox="0 0 10 10" width="10" height="10"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
const tpPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function tpFuncHtml(fn) {
  if (!fn.built) return tpEsc(fn.ref);
  return `${tpEsc(fn.built)} <span class="tp-ref" title="The reference (manual's) function">ref: ${tpEsc(fn.ref || '—')}</span>`;
}
// a label that already says the gauge or color (a "{gauge} {color}" label) isn't repeated
const tpWireText = (wi) => [wi.num, wi.gauge && !wi.num.includes(`${wi.gauge} AWG`) && `${wi.gauge} AWG`, wi.color && !wi.num.includes(wi.color) && wi.color, wi.extra].filter(Boolean).join(' · ');
function tpPinRowHtml(r) {
  const wires = r.wires.length ? r.wires.map(tpWireText).map((t) => tpEsc(t || 'wire')).join('<br>') : r.used ? '<span class="muted">pin to pin</span>' : '';
  const far = r.far.map((f) => tpEsc(f.text)).join('<br>');
  const st = `${tpEsc(r.state)}${r.req ? ' <span class="tp-req" title="Required for the unit to work">required</span>' : ''}`;
  const dim = /^(unused|nc|reserved)$/.test(r.p.state || '') ? ' dim' : '';
  return `<tr class="tp-pin${dim}" data-pin="${r.key}"><td class="tp-num">${tpEsc(r.num)}</td><td>${tpFuncHtml(r.fn)}</td><td>${tpEsc(r.dir)}</td><td>${tpEsc(r.sig)}</td><td>${st}</td><td class="tp-notes">${tpEsc(r.notes)}</td><td>${wires}</td><td>${far}</td></tr>`;
}
// The pin table as HTML. `print`: every section open, no carets.
function pinTableHtml(data, { print = false } = {}) {
  const open = (k) => print || !tp.collapsed.has(k);
  const n = PIN_COLS.length;
  const head = (cls, key, inner, attrs = '') => `<tr class="tp-h ${cls}" data-sec="${tpEsc(key)}"${attrs}><td colspan="${n}"><div class="tp-hc">${print ? '' : tpCaret(key, open(key))}${inner}</div></td></tr>`;
  let body = '';
  for (const L of data) {
    const sub = [L.model && L.model !== L.name ? tpEsc(L.model) : '', L.c.unitPn ? `P/N ${tpEsc(L.c.unitPn)}` : '', L.c.modLevel ? tpEsc(L.c.modLevel) : '', tpPlural(L.conns.filter((k) => k.g).length, 'connector'), `${L.used} of ${tpPlural(L.count, 'pin')} used`].filter(Boolean).join(' · ');
    body += `<tbody class="tp-lru">${head('tp-hl', L.key, `<span class="tp-name">${tpEsc(L.name)}</span><span class="tp-meta">${sub}</span>`, ` data-comp="${L.c.id}"`)}`;
    if (open(L.key)) {
      for (const K of L.conns) {
        const g = K.g, t = g && connType(g.type);
        const meta = g ? [t ? t.name : g.type, g.gender && optName(CONN_GENDERS, g.gender), g.contacts ? `${g.contacts} contacts` : '',
          g.plug && `mating plug ${g.plug}`, g.backshell && `backshell ${g.backshell}`] : [];
        meta.push(`${K.used} of ${K.count} used`);
        body += head('tp-hk', K.key, `<span class="tp-name">${tpEsc(K.name)}</span><span class="tp-meta">${meta.filter(Boolean).map(tpEsc).join(' · ')}</span>`);
        if (!open(K.key)) continue;
        body += K.loose.map(tpPinRowHtml).join('');
        for (const G of K.groups) {
          const hex = groupColorHex(G.g.color);
          const sw = `<span class="tp-sw"${hex ? ` style="background:${hex}"` : ''}></span>`;
          body += head('tp-hg', G.key, `${sw}<span class="tp-name">${tpEsc(G.g.name || 'Group')}</span><span class="tp-meta">${tpPlural(G.count, 'pin')}${G.g.hidden ? ' · hidden on the box' : ''}</span>`);
          if (!open(G.key)) continue;
          for (const S of G.subs) {
            body += head('tp-hs', S.key, `<span class="tp-bar"${hex ? ` style="background:${hex}"` : ''}></span><span class="tp-name">${tpEsc(S.s.name || 'Sub-group')}</span><span class="tp-meta">${tpPlural(S.rows.length, 'pin')}</span>`);
            if (open(S.key)) body += S.rows.map(tpPinRowHtml).join('');
          }
          body += G.own.map(tpPinRowHtml).join('');
        }
      }
    }
    body += '</tbody>';
  }
  if (!data.length) body = `<tbody><tr><td colspan="${n}" class="tp-empty">No LRUs in this view. Place one with B (template search) or B B (a plain black box).</td></tr></tbody>`;
  return `<table class="tp-table tp-pins"><thead><tr>${PIN_COLS.map((h) => `<th>${h}</th>`).join('')}</tr></thead>${body}</table>`;
}
const WIRE_COLS = [['LRU', 'from'], ['Conn', 'from'], ['Pin', 'from'], ['Function', 'from'], ['Wire', 'wire'], ['Gauge', 'wire'], ['Color', 'wire'], ['Cable, shield, pair', 'wire'], ['LRU', 'to'], ['Conn', 'to'], ['Pin', 'to'], ['Function', 'to']];
function wireTableHtml(data) {
  const end = (e) => `<td class="tp-e1">${tpEsc(e.lru)}</td><td>${tpEsc(e.conn)}</td><td class="tp-num">${tpEsc(e.pin)}</td><td class="tp-efn${e.splice ? ' muted' : ''}">${tpEsc(e.fn)}</td>`;
  const rows = data.map((r) => `<tr class="tp-wire" data-wire="${r.w.id}">${end(r.from)}<td class="tp-w1">${tpEsc(r.wire.num)}</td><td>${tpEsc(r.wire.gauge && `${r.wire.gauge} AWG`)}</td><td>${tpEsc(r.wire.color)}</td><td>${tpEsc(r.wire.extra)}</td>${end(r.to)}</tr>`).join('');
  const groups = '<tr class="tp-cols"><th colspan="4" class="tp-e1">From</th><th colspan="4" class="tp-w1">Wire</th><th colspan="4" class="tp-e1">To</th></tr>';
  return `<table class="tp-table tp-wires"><thead>${groups}<tr>${WIRE_COLS.map(([h, part]) => `<th class="${part === 'wire' && h === 'Wire' ? 'tp-w1' : (h === 'LRU' ? 'tp-e1' : '')}">${h}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="12" class="tp-empty">No wires in this view.</td></tr>`}</tbody></table>`;
}

// ---------- the panel ----------
const tpEl = () => document.getElementById('tables-panel');
const tpScroller = () => tpEl()?.querySelector('.tp-scroll');
function tpHeight() {
  const h = Number(localStorage.getItem(TP_HEIGHT_KEY));
  return h > 0 ? h : 300;
}
function tpSetHeight(h) {
  const stage = document.getElementById('stage');
  const max = Math.max(140, stage.clientHeight - 120);
  h = Math.round(clamp(h, 120, max));
  stage.style.setProperty('--tables-h', `${h}px`);
  return h;
}
function toggleTables(on = !tp.open) {
  tp.open = on;
  const stage = document.getElementById('stage'), el = tpEl();
  stage.classList.toggle('tables-open', on);
  el.hidden = !on;
  if (on) { tpSetHeight(tpHeight()); tp.dataSig = ''; tpRebuild(); }
  tpRefreshButton();
}
function tpRefreshButton() {
  const b = document.getElementById('btn-tables');
  if (!b) return;
  b.classList.toggle('on', tp.open);
  b.setAttribute('aria-pressed', tp.open);
}
function tpSetTab(tab) {
  tp.tab = tab;
  tp.dataSig = '';
  tpRebuild();
}

// Rebuild the open table if the drawing changed (or `force`), keeping the scroll.
function tpRebuild(force = false) {
  if (!tp.open) return;
  const sig = JSON.stringify([tp.tab, state.doc.comps, state.doc.wires, state.doc.cables]);
  if (!force && sig === tp.dataSig) { tpHighlight(); return; }
  tp.dataSig = sig;
  const el = tpEl(), sc = tpScroller(), top = sc.scrollTop;
  const subj = panelSubject();
  let html = '';
  try {
    if (tp.tab === 'pins') { tp.pins = pinTableData(subj); html = pinTableHtml(tp.pins); }
    else { tp.wires = wireTableData(subj); html = wireTableHtml(tp.wires); }
  } catch (err) {
    console.error('tables', err);
    html = '<p class="tp-empty">The table could not be built for this drawing.</p>';
  }
  sc.innerHTML = html;
  sc.scrollTop = top;
  for (const b of el.querySelectorAll('[data-tp-tab]')) b.classList.toggle('on', b.dataset.tpTab === tp.tab);
  for (const b of el.querySelectorAll('[data-tp-pinsonly]')) b.hidden = tp.tab !== 'pins';
  const nL = subj.comps.filter(tpIsBox).length;
  el.querySelector('.tp-subject').textContent = `${subj.name} · ${tp.tab === 'pins' ? tpPlural(nL, 'LRU') : tpPlural(subj.wires.length, 'wire')}`;
  tp.selSig = '';
  tpHighlight();
  tpMarkers();
}
function tpSchedule() {
  if (!tp.open) return;
  tpHighlight();
  clearTimeout(tp.timer);
  tp.timer = setTimeout(() => (state.drag ? tpSchedule() : tpRebuild()), 200);
}

// ---------- page markers (LRU-163) ----------
// One per LRU and per connector, shown only when the table is more than about two panels tall.
function tpMarkers() {
  const el = tpEl(), sc = tpScroller(), nav = el.querySelector('.tp-marks');
  const need = tp.tab === 'pins' && tp.pins?.length && sc.scrollHeight > sc.clientHeight * 2.1;
  nav.hidden = !need;
  el.classList.toggle('has-marks', !!need);
  if (!need) { nav.innerHTML = ''; return; }
  let html = '';
  for (const L of tp.pins) {
    html += `<button class="tp-mark lru" data-tp-mark="${tpEsc(L.key)}" title="${tpEsc(L.name)}">${tpEsc(L.name)}</button>`;
    for (const K of L.conns) if (K.g) html += `<button class="tp-mark conn" data-tp-mark="${tpEsc(K.key)}" title="${tpEsc(`${L.name} ${K.name}`)}">${tpEsc(K.name)}</button>`;
  }
  nav.innerHTML = html;
  tpMarkActive();
}
function tpMarkActive() {
  const el = tpEl(), sc = tpScroller(), nav = el?.querySelector('.tp-marks');
  if (!nav || nav.hidden) return;
  const headH = sc.querySelector('thead')?.offsetHeight || 0;
  let cur = null, curL = null;
  for (const tr of sc.querySelectorAll('tr.tp-hl, tr.tp-hk')) {
    if (tr.offsetTop - headH > sc.scrollTop + 4) break;
    if (tr.classList.contains('tp-hl')) { curL = tr.dataset.sec; cur = null; } else cur = tr.dataset.sec;
  }
  let active = null;
  for (const b of nav.children) {
    const on = b.dataset.tpMark === cur || (!cur && b.dataset.tpMark === curL);
    b.classList.toggle('on', on);
    b.classList.toggle('in', b.dataset.tpMark === curL);
    if (on) active = b;
  }
  if (active) {
    const r = active.getBoundingClientRect(), nr = nav.getBoundingClientRect();
    if (r.top < nr.top || r.bottom > nr.bottom) active.scrollIntoView({ block: 'nearest' });
  }
}
// Scroll the table to a section, opening it (and what it's in) first.
function tpGoTo(key) {
  let changed = false;
  const parts = key.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const k = parts.slice(0, i).join('/');
    if (tp.collapsed.delete(k)) changed = true;
  }
  if (changed) tpRebuild(true);
  const sc = tpScroller(), tr = sc.querySelector(`tr[data-sec="${CSS.escape(key)}"]`);
  if (!tr) return;
  const headH = sc.querySelector('thead')?.offsetHeight || 0;
  sc.scrollTo({ top: tr.offsetTop - headH, behavior: 'smooth' });
}

// ---------- selection (LRU-166) ----------
function tpHighlight() {
  if (!tp.open) return;
  const pick = state.pick && getComp(state.pick.comp) ? state.pick : null;
  const sel = [...state.sel.keys()].sort().join(',');
  const sig = `${sel}|${pick ? `${pick.comp}:${pick.pins.join(',')}` : ''}`;
  if (sig === tp.selSig) return;
  tp.selSig = sig;
  const sc = tpScroller();
  const picked = new Set(pick ? pick.pins.map((id) => `${pick.comp}:${id}`) : []);
  const comps = new Set(selItems().filter((it) => it.t === 'comp').map((it) => it.id));
  const wires = new Set(selItems().filter((it) => it.t === 'wire').map((it) => it.id));
  // pins on the selected wires' ends
  const wirePins = new Set();
  for (const id of wires) { const w = getWire(id); if (w) for (const r of [w.a, w.b]) wirePins.add(`${r.c}:${r.p}`); }
  let first = null;
  const mark = (tr, on, cls = 'sel') => { tr.classList.toggle(cls, on); if (on && !first) first = tr; };
  for (const tr of sc.querySelectorAll('tr[data-pin]')) {
    mark(tr, picked.has(tr.dataset.pin));
    tr.classList.toggle('wsel', !picked.has(tr.dataset.pin) && wirePins.has(tr.dataset.pin));
  }
  for (const tr of sc.querySelectorAll('tr[data-comp]')) mark(tr, comps.has(Number(tr.dataset.comp)) && !picked.size);
  // a picked pin's wires, in the interconnect table
  const pickWires = new Set();
  if (picked.size) for (const w of state.doc.wires) if (picked.has(`${w.a.c}:${w.a.p}`) || picked.has(`${w.b.c}:${w.b.p}`)) pickWires.add(w.id);
  for (const tr of sc.querySelectorAll('tr[data-wire]')) {
    const id = Number(tr.dataset.wire);
    mark(tr, wires.has(id) || pickWires.has(id));
  }
  if (!first && wirePins.size) first = sc.querySelector('tr.wsel');
  // bring the first match into view, unless the row was just clicked
  if (first && !tp.fromTable) {
    const headH = sc.querySelector('thead')?.offsetHeight || 0;
    const top = first.offsetTop - headH, bottom = first.offsetTop + first.offsetHeight;
    if (top < sc.scrollTop || bottom > sc.scrollTop + sc.clientHeight) sc.scrollTo({ top: Math.max(0, top - 30) });
  }
  tp.fromTable = false;
}
// Pan the canvas (no zoom change) so the given world points are in view.
function tpReveal(pts) {
  pts = pts.filter(Boolean);
  if (!pts.length) return;
  const cv = state.canvas, v = state.view, s = v.zoom * G, m = 40;
  const xs = pts.map((p) => p.x * s + v.px), ys = pts.map((p) => p.y * s + v.py);
  const W = cv.clientWidth - (cv.clientWidth > 700 && !document.getElementById('inspector').hidden ? 276 : 0), H = cv.clientHeight;
  const inside = Math.min(...xs) >= m && Math.max(...xs) <= W - m && Math.min(...ys) >= m && Math.max(...ys) <= H - m;
  if (inside) return;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  v.px += W / 2 - cx; v.py += H / 2 - cy;
  clampView();
}
function tpClickPin(key, e) {
  const i = key.indexOf(':'), c = getComp(Number(key.slice(0, i))), pid = key.slice(i + 1);
  if (!c) return;
  if (!editingBox(c)) selectOnly({ t: 'comp', id: c.id });
  const cur = boxPicks();
  if (e.shiftKey && cur && cur.comp === c) {
    // the run from the last picked pin, in table order (part 10)
    const order = [...tpScroller().querySelectorAll('tr[data-pin]')].map((tr) => tr.dataset.pin).filter((k) => k.startsWith(`${c.id}:`)).map((k) => k.slice(k.indexOf(':') + 1));
    const a = order.indexOf(state.pick.anchor), b = order.indexOf(pid);
    if (a >= 0 && b >= 0) {
      const run = order.slice(Math.min(a, b), Math.max(a, b) + 1);
      const anchor = state.pick.anchor;
      pickPins(c, run, 'add');
      state.pick.anchor = anchor;
    } else pickPins(c, [pid], 'add');
  } else pickPins(c, [pid], e.ctrlKey || e.metaKey ? 'toggle' : null);
  tpReveal([pinWorld({ c: c.id, p: pid }) || (() => { const b = worldBounds(c); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }; })()]);
  emit(); invalidate();
}
function tpClickWire(id, e) {
  const w = getWire(id);
  if (!w) return;
  if (e.ctrlKey || e.metaKey) { if (state.pick) state.pick = null; toggleSel({ t: 'wire', id }); }
  else if (e.shiftKey) { state.pick = null; state.sel.set(`w${id}`, { t: 'wire', id }); }
  else selectOnly({ t: 'wire', id });
  tpReveal(wirePath(w));
  emit(); invalidate();
}
function tpClickComp(id) {
  const c = getComp(id);
  if (!c) return;
  selectOnly({ t: 'comp', id });
  state.pick = null;
  const b = worldBounds(c);
  tpReveal([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }]);
  emit(); invalidate();
}

function onTablesClick(e) {
  const t = e.target.closest('[data-tp-sec],[data-tp-tab],[data-tp-mark],[data-tp],tr[data-pin],tr[data-wire],tr[data-comp]');
  if (!t) return;
  const d = t.dataset;
  if (d.tpSec) {
    e.stopPropagation();
    if (tp.collapsed.has(d.tpSec)) tp.collapsed.delete(d.tpSec); else tp.collapsed.add(d.tpSec);
    tpRebuild(true);
    return;
  }
  if (d.tpTab) { tpSetTab(d.tpTab); return; }
  if (d.tpMark) { tpGoTo(d.tpMark); return; }
  if (d.tp) {
    if (d.tp === 'close') { toggleTables(false); state.canvas.focus(); return; }
    if (d.tp === 'expand') { tp.collapsed.clear(); tpRebuild(true); return; }
    if (d.tp === 'collapse') {
      for (const L of tp.pins || []) { tp.collapsed.add(L.key); for (const K of L.conns) tp.collapsed.add(K.key); }
      tpRebuild(true);
      return;
    }
    if (d.tp === 'csv') { exportTableCsv(tp.tab); return; }
    if (d.tp === 'print') { openOutputDialog(tp.tab); return; }
    return;
  }
  if (window.getSelection()?.toString()) return; // selecting text to copy is not a click
  tp.fromTable = true;
  if (d.pin) tpClickPin(d.pin, e);
  else if (d.wire) tpClickWire(Number(d.wire), e);
  else if (d.comp) tpClickComp(Number(d.comp));
  state.canvas.focus({ preventScroll: true });
}

// Drag the top edge to resize.
function tpStartResize(e) {
  e.preventDefault();
  const y0 = e.clientY, h0 = tpEl().offsetHeight, bar = e.currentTarget;
  bar.setPointerCapture(e.pointerId);
  const move = (ev) => tpSetHeight(h0 + (y0 - ev.clientY));
  const up = () => {
    bar.removeEventListener('pointermove', move);
    bar.removeEventListener('pointerup', up);
    bar.removeEventListener('pointercancel', up);
    localStorage.setItem(TP_HEIGHT_KEY, String(tpEl().offsetHeight));
    tpMarkers();
  };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', up);
  bar.addEventListener('pointercancel', up);
}

// ---------- help ----------
// Rows for the key list (the help card is built by ui.js; these are added after it).
function tpAddHelp() {
  const grid = document.querySelector('#help-body .help-grid.controls');
  if (!grid || grid.querySelector('[data-tp-help]')) return;
  const k = (s) => `<kbd>${s}</kbd>`;
  grid.insertAdjacentHTML('beforeend',
    `<div class="help-row" data-tp-help><span class="seq">${k('E')}</span><span>Tables: the pin and interconnect tables of what the view shows</span></div>`
    + `<div class="help-row" data-tp-help><span class="seq">${k('Ctrl')}${k('P')}</span><span>Print or export PDF: the drawing or a table, on Letter</span></div>`
    + `<div class="help-row" data-tp-help><span class="seq">click a table row</span><span>Select that pin or wire (${k('Ctrl')}-click toggles, ${k('Shift')}-click picks the run)</span></div>`);
}

// ---------- start ----------
function initTables() {
  const help = document.getElementById('btn-help');
  if (help && !document.getElementById('btn-tables')) {
    const b = document.createElement('button');
    b.id = 'btn-tables';
    b.title = 'Tables: pin and interconnect tables (E)';
    b.innerHTML = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M2 6.5h12M2 10h12M6 6.5v7"/></svg>Tables';
    b.onclick = () => toggleTables();
    help.before(b);
  }
  const p = document.createElement('section');
  p.id = 'tables-panel';
  p.hidden = true;
  p.setAttribute('aria-label', 'Tables');
  p.innerHTML = `<div class="tp-resize" title="Drag to resize"></div>
    <header class="tp-head">
      <div class="tp-tabs" role="tablist"><button data-tp-tab="pins" role="tab">Pins</button><button data-tp-tab="wires" role="tab">Interconnect</button></div>
      <span class="tp-subject muted"></span>
      <span class="tp-spacer"></span>
      <button data-tp="expand" data-tp-pinsonly title="Open every section">Expand all</button>
      <button data-tp="collapse" data-tp-pinsonly title="Close every LRU and connector">Collapse all</button>
      <span class="tp-sep"></span>
      <button data-tp="csv" title="Download this table as CSV (opens in Excel)">CSV</button>
      <button data-tp="print" title="Print this table, or export it as PDF (Ctrl+P)">Print or PDF</button>
      <button class="tp-close" data-tp="close" title="Close (E)">×</button>
    </header>
    <div class="tp-wrap"><div class="tp-scroll"></div><nav class="tp-marks" hidden aria-label="Page markers"></nav></div>`;
  document.getElementById('stage').appendChild(p);
  p.addEventListener('click', onTablesClick);
  p.querySelector('.tp-resize').addEventListener('pointerdown', tpStartResize);
  const sc = p.querySelector('.tp-scroll');
  sc.addEventListener('scroll', () => tpMarkActive(), { passive: true });
  new ResizeObserver(() => { if (tp.open) tpMarkers(); }).observe(sc);
  addEventListener('resize', () => { if (tp.open) tpSetHeight(tpEl().offsetHeight); });

  window.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    if (!document.getElementById('help')?.hidden || document.querySelector('#tpl-panel:not([hidden])')) return;
    if (e.key.toLowerCase() === TABLES_KEY && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      toggleTables();
    }
  }, true);
  subscribe(tpSchedule);
  tpAddHelp();
  document.getElementById('btn-help')?.addEventListener('click', tpAddHelp);
}
initTables();
