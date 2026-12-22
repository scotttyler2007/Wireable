// Panels (design 6.3, LRU-160 to 166): tables of what the current view shows, in a panel docked
// under the canvas. Two tables:
//  - the pin table (LRU-161 to 164): a header row per LRU, then per connector, with sub-headings per
//    group and sub-group; every header collapses its section. Page markers along the panel's edge
//    (LRU-163) jump to each LRU and connector once the table is long enough to need them.
//  - the interconnect table (LRU-165, REV-21, REV-22): one row per connection from an LRU pin to
//    the real far end its wiring leads to (through splices and junctions), read left to right as
//    the instructions for making it.
// Clicking a row selects that pin or wire on the canvas (LRU-166), and the canvas selection
// highlights the matching rows. In a view the tables list what the view shows (panelSubject).
//
// The data functions (pinTableData, wireTableData) and the HTML builders (pinTableHtml,
// wireTableHtml) are shared with the PDF and CSV export (js/output.js, js/pdf.js). Far ends come from the
// routing walker (tpRouting); rows follow the boxes' drawn pin order (REV-20). Loads after checks.js and
// starts itself.

const TABLES_KEY = 'e'; // the key that opens and closes the panel (no part's key sequence uses E)
const TP_HEIGHT_KEY = 'wireable.tables.h';
const TP_LRU_KEY = 'wireable.tables.lruOnly';
const TP_FREE_KEY = 'wireable.tables.unconnected';
const tp = {
  open: false,
  tab: 'pins', // pins | wires
  // the interconnect table lists only connections that start at an LRU (on, the default), or all the
  // wiring between parts (off) (REV-131)
  lruOnly: localStorage.getItem(TP_LRU_KEY) !== '0',
  // the pin table lists unconnected pins too (on, the default), or only pins with a connection (off);
  // the CSV and PDF follow it (REV-243)
  unconnected: localStorage.getItem(TP_FREE_KEY) !== '0',
  collapsed: new Set(), // section keys: L<comp>, L<comp>/K<conn>, .../G<group>, .../S<sub>
  dataSig: '', selSig: '', timer: 0,
  pins: null, wires: null, // the last built data
  fromTable: false, // the current selection came from a row click: don't scroll the table to it
};

// ---------- subject (LRU-160) ----------
// What the panel lists: the parts and wires the current view shows.
// In a view (js/views.js) that's the view's LRUs, parts and wires, taken from the master; the data
// (far ends, connection status) is always worked out on the whole master. Everything in the panel,
// the PDF and CSV go through this one function. printBounds() in js/output.js is its twin for the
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
// What kind of part starts a run of interconnect rows (REV-281): an LRU, an inline connector
// ("Connector"), or the part's type, which titles the From column for its rows.
const TP_TYPES = { switch: 'Switch', rotary: 'Rotary switch', push: 'Push button', relay: 'Relay', breaker: 'Breaker', fuse: 'Fuse',
  fuselink: 'Fusible link', limiter: 'Current limiter', resistor: 'Resistor', pot: 'Potentiometer', cap: 'Capacitor', inductor: 'Inductor',
  solenoid: 'Solenoid', diode: 'Diode', source: 'Power source', battery: 'Battery', ground: 'Ground', lamp: 'Lamp', pttlamp: 'Push to test lamp',
  buzzer: 'Buzzer', horn: 'Horn', probe: 'Temp probe', motor: 'Motor', altrear: 'Alternator', jack: 'Audio jack', tblock: 'Terminal block', terminal: 'Terminal' };
const tpTypeOf = (c) => (isMate(c) ? 'Connector' : tpIsBox(c) ? 'LRU' : TP_TYPES[kindOf(c)] || kindOf(c).replace(/^./, (x) => x.toUpperCase()));
// The To column's heading for a far end (REV-409): its part's type, or Shield for a cable's shield
const tpToType = (ref, c) => (isShieldPin(ref) ? 'Shield' : c && resolveSeq(c.seq) ? tpTypeOf(c) : 'Part');
// A part that isn't an LRU, at one of its pins: "CB1 5A" or "K1 pin 86" (only parts with several pins).
// A part's pin as the drawing names it (REV-282): its own label when it has one, else the symbol's
// default label, else the pin's id.
const tpPartPin = (c, pid) => c.pinLabels?.[pid] || symbolFor(c)?.pinMap?.get(pid)?.label || String(pid);
function tpPartName(c, pid) {
  const name = chkCompName(c);
  const n = symbolFor(c)?.pins?.length || 0;
  return n > 1 ? `${name} pin ${tpPartPin(c, pid)}` : name;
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
    if (hasOwnShield(w)) extra.push('own shield'); // a conductor shielded inside its cable (REV-3)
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
// ---------- routing (REV-21, REV-22) ----------
// Where a connection really goes. From a pin (or any point) along one of its wires, the wiring is
// followed through splices, nodes, terminals, stacked wire ends, pins sitting on pins and cable
// shields, to the real far ends: a pin of an LRU or of any other part (a breaker, a bus, a ground).
// A wire is one conductor from end to end, so its two ends and every splice on it meet on it.
// A part's own pins are not joined through it.
// Built once per table (cached on the nets the caller worked out, so every row shares it).
const tpRouteCache = new WeakMap();
function tpRouting(doc, nets) {
  if (nets && tpRouteCache.has(nets)) return tpRouteCache.get(nets);
  const key = (r) => `${r.c}:${r.p}`;
  const comps = new Map(doc.comps.map((c) => [c.id, c]));
  const wireKeys = new Map(doc.wires.map((w) => [w.id, [key(w.a), key(w.b)]]));
  for (const c of doc.comps) if (c.host != null && isPointish(c) && wireKeys.has(c.host)) wireKeys.get(c.host).push(`${c.id}:1`);
  const touch = new Map();
  for (const w of doc.wires) for (const k of wireKeys.get(w.id)) { if (!touch.has(k)) touch.set(k, []); touch.get(k).push(w); }
  const spots = new Map();
  for (const list of pinSpots().values()) {
    if (list.length < 2) continue;
    const ks = list.map((o) => `${o.c.id}:${o.pin}`);
    for (const k of ks) spots.set(k, ks);
  }
  const parse = (k) => { const i = k.indexOf(':'); return { c: Number(k.slice(0, i)), p: k.slice(i + 1) }; };
  // a real far end: a pin of an LRU or another part (not a splice, node or terminal, nor a shield end)
  const isEnd = (k) => { const r = parse(k); if (isShieldPin(r)) return false; const c = comps.get(r.c); return !!c && !isPointish(c); };
  // A shield end is a far end in its own right, like a pin (REV-304): a wire on it is listed as going
  // to that end, and the shield isn't followed through to its other end (that end's wires list it
  // from there). The wires on a shield end still lead on, so shields chained end to end are each
  // listed (REV-301).
  const next = (k) => [...(touch.get(k) || []).flatMap((w) => wireKeys.get(w.id).map((n) => ({ n, w: w.id }))), ...(spots.get(k) || []).map((n) => ({ n, w: null }))];
  const shieldStop = (k) => isShieldPin(parse(k));
  // Out from `fromK` through `seeds` ([{ k, direct }]): the far ends reached, [{ ref, direct }].
  // `direct`: reached without passing a junction (the wire's own other end, or a pin on the pin).
  // Each far end also carries `wires`: the ids of every wire on the way to it (REV-302).
  const reach = (fromK, seeds) => {
    const seen = new Set([fromK]), found = new Map(), queue = seeds.map((s) => ({ ...s, wires: s.wires || [] }));
    while (queue.length) {
      const { k, direct, wires } = queue.shift();
      if (seen.has(k)) { if (direct && found.has(k)) found.get(k).direct = true; continue; }
      seen.add(k);
      if (isEnd(k)) { found.set(k, { ref: parse(k), direct, wires }); continue; }
      if (shieldStop(k)) found.set(k, { ref: parse(k), direct, wires });
      for (const { n, w } of next(k)) if (!seen.has(n)) queue.push({ k: n, direct: false, wires: w == null || wires.includes(w) ? wires : [...wires, w] });
    }
    return [...found.values()];
  };
  // Which far ends a connection is listed as going to. An LRU pin reached only through a junction
  // shares that junction with the start: where the junction also leads on to a part (a breaker, a
  // bus, a ground), the part is the destination and the LRU pins on it are only siblings (two
  // power pins spliced together both go to the breaker, not to each other). The start's own LRU's
  // pins are siblings too, unless they are all there is (a strap between two of its pins).
  const destinations = (fromRef, found) => {
    const box = (d) => tpIsBox(comps.get(d.ref.c));
    const anyPart = found.some((d) => !box(d)), other = found.some((d) => d.ref.c !== fromRef.c);
    return found.filter((d) => d.direct || !box(d) || (!anyPart && !(d.ref.c === fromRef.c && other)));
  };
  const rt = {
    // the far ends of one wire on this pin; a wire that leads nowhere gives its own far end
    along(ref, w) {
      const fromK = key(ref), ends = [key(w.a), key(w.b)];
      const seeds = wireKeys.get(w.id).filter((k) => k !== fromK).map((k) => ({ k, direct: ends.includes(k), wires: [w.id] }));
      const out = destinations(ref, reach(fromK, seeds));
      if (out.length) return out;
      const far = ends.find((k) => k !== fromK) || ends[0];
      return [{ ref: parse(far), direct: true, wires: [w.id] }];
    },
    // every far end of a pin or point: through each of its wires, and anything sitting on it
    all(ref) {
      const fromK = key(ref), out = new Map();
      const put = (d) => { const k = key(d.ref); if (k !== fromK && !out.has(k)) out.set(k, d); };
      for (const w of touch.get(fromK) || []) for (const d of rt.along(ref, w)) put(d);
      const seeds = (spots.get(fromK) || []).filter((k) => k !== fromK).map((k) => ({ k, direct: true }));
      if (seeds.length) for (const d of destinations(ref, reach(fromK, seeds))) put(d);
      return [...out.values()];
    },
  };
  if (nets) tpRouteCache.set(nets, rt);
  return rt;
}
// A far end's name: "GNS 530W P5001-21 (AIRCRAFT POWER)", "CB1 5A", or a splice's, a shield end's.
function tpFarText(doc, ref) {
  if (isShieldPin(ref)) return chkRefName(doc, ref);
  const c = getComp(ref.c);
  if (!c) return '?';
  const p = tpIsBox(c) ? c.pins.find((q) => q.id === ref.p) : null;
  if (p) return `${tpBoxName(c)} ${chkPinName(c, p)}`;
  // a wire's free end is no splice: nothing is there (REV-35)
  if (isPointish(c) && typeof looseEndOf === 'function' && looseEndOf(ref)) return 'Free wire end';
  return isPointish(c) ? chkCompName(c) : tpPartName(c, ref.p);
}
// Everything a pin, or any point, really connects to (REV-22): its far ends' names, by name.
function tpFarEnds(doc, nets, ref, skip = []) {
  const skipK = new Set(skip.filter(Boolean).map((r) => `${r.c}:${r.p}`));
  return tpRouting(doc, nets).all(ref).filter((d) => !skipK.has(`${d.ref.c}:${d.ref.p}`))
    .map((d) => ({ text: tpFarText(doc, d.ref), ref: d.ref }))
    .sort((a, b) => tpNat(a.text, b.text));
}
// A box's pins in the order they're drawn: the left side top to bottom, then the right (REV-20).
const tpDrawn = (a, b) => (a.side === b.side ? a.row - b.row : a.side === 'L' ? -1 : 1);

// The pin table: [{ c, key, name, model, pins, used, conns: [{ g, key, name, pins, used, loose:
// [pin rows], groups: [{ g, key, own: [rows], subs: [{ s, key, rows }] }] }] }]. Pins keep the
// box's drawn order (left side top to bottom, then the right) inside each section.
// The LRUs in the interconnect table's order (REV-165): the primary first, then left to right as drawn.
function pinTableData(subject = panelSubject()) {
  const rank = tpPartRanks(); // from the drawing on screen: in a view, the view's places
  return withMaster(() => pinTableRows(subject, rank));
}
function pinTableRows(subject, rank = tpPartRanks()) {
  const doc = state.doc, nets = buildNets(doc), status = connectionStatus(), byPin = tpWiresByPin(doc.wires);
  const rk = (id) => rank.get(id) ?? Infinity;
  const lrus = subject.comps.filter(tpIsBox).sort((a, b) => rk(a.id) - rk(b.id));
  const drawn = tpDrawn;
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
    // Every section follows the box (REV-20): connectors, groups, sub-groups and loose pins come in
    // the order their first pin is drawn, so reordering pins on the canvas reorders the table.
    const known = new Set((c.conns || []).map((g) => g.id));
    const pos = new Map([...c.pins].sort(drawn).map((p, i) => [p.id, i]));
    const firstAt = (ps) => (ps.length ? Math.min(...ps.map((p) => pos.get(p.id))) : Infinity);
    const units = [...(c.conns || []).map((g) => ({ g, pins: c.pins.filter((p) => p.conn === g.id) })),
      { g: null, pins: c.pins.filter((p) => !p.conn || !known.has(p.conn)) }].filter((u) => u.g || u.pins.length)
      .map((u, i) => ({ ...u, i })).sort((a, b) => firstAt(a.pins) - firstAt(b.pins) || a.i - b.i);
    const conns = units.map(({ g, pins }) => {
      const K = `${L}/K${g ? g.id : '-'}`;
      // a pin with no number and no function is a space on the box, not a pin (unless wired)
      const listed = pins.filter((p) => p.label || p.func || byPin.has(`${c.id}:${p.id}`) || status.get(`${c.id}:${p.id}`)).sort(drawn);
      const gids = new Set((c.groups || []).map((x) => x.id));
      const rowOf = new Map(listed.map((p) => [p.id, row(p)]));
      // the rows shown: every pin, or only connected ones (REV-243); the counts stay of every pin
      const sorted = tp.unconnected ? listed : listed.filter((p) => rowOf.get(p.id).used);
      const loose = sorted.filter((p) => !p.group || !gids.has(p.group)).map((p) => rowOf.get(p.id));
      // `items`: what the section shows, in drawn order: pin rows ({ row }) and group sections
      // ({ G }); a group's own items likewise hold its pin rows and its sub-group sections ({ S })
      const items = [], groups = [], seenG = new Map(), seenS = new Map();
      for (const p of sorted) {
        const grp = p.group && gids.has(p.group) ? (c.groups || []).find((x) => x.id === p.group) : null;
        const r = rowOf.get(p.id);
        if (!grp) { items.push({ row: r }); continue; }
        let G = seenG.get(grp.id);
        if (!G) {
          G = { g: grp, key: `${K}/G${grp.id}`, subs: [], own: [], items: [], count: 0 };
          seenG.set(grp.id, G); groups.push(G); items.push({ G });
        }
        G.count++;
        const s = p.sub && (grp.subs || []).find((x) => x.id === p.sub);
        if (!s) { G.own.push(r); G.items.push({ row: r }); continue; }
        let S = seenS.get(`${grp.id}/${s.id}`);
        if (!S) { S = { s, key: `${G.key}/S${s.id}`, rows: [] }; seenS.set(`${grp.id}/${s.id}`, S); G.subs.push(S); G.items.push({ S }); }
        S.rows.push(r);
      }
      const all = [...rowOf.values()];
      return { g, key: K, name: g ? g.name || 'Connector' : 'No connector', loose, groups, items, count: all.length, used: all.filter((r) => r.used).length };
    }).filter((k) => tp.unconnected || k.used); // with unconnected pins hidden, a connector with none connected goes too
    // the LRU's counts stay of every pin, shown or not (REV-243)
    const total = c.pins.filter((p) => p.label || p.func || byPin.has(`${c.id}:${p.id}`) || status.get(`${c.id}:${p.id}`)).length;
    const used = c.pins.filter((p) => status.get(`${c.id}:${p.id}`)).length;
    return { c, key: L, name: tpBoxName(c), model: c.template?.name || '', conns, count: total, used };
  });
}

// One end of a wire, as the interconnect table shows it.
function tpEndInfo(doc, nets, ref, other) {
  if (isShieldPin(ref)) {
    const cb = getCable(ref.c);
    return { lru: `Shield${cb && cableText(cb) ? ` of ${cableText(cb)}` : ''}`, conn: '', pin: '', fn: shieldEndText(ref), box: false, sort: 'zz', ref };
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
  return { lru: chkCompName(c), conn: '', pin: (symbolFor(c)?.pins?.length || 0) > 1 ? tpPartPin(c, ref.p) : '', fn: '', box: false, ref, sort: `zx${chkCompName(c)}\u0001${ref.p}` };
}
// The interconnect table (LRU-165, REV-20 to REV-22) starts at the LRUs: one row per connection
// from an LRU pin, read as the instructions for making it: the pin, the wire on that pin, and the
// real far end its wiring leads to through splices, nodes and stacked ends. A wire that fans out
// gives a row per destination, each with the LRU-side wire. Wiring that touches no LRU is not
// listed. The LRUs are taken left to right as drawn (REV-160; the primary LRU first): a connection
// between two LRUs is listed once, from the one further left, and the rows go by that pair, A to B,
// then A to C, then B to C, each in the From LRU's drawn pin order.
// With `lruOnly` off (REV-131) every part is a start, after the LRUs and also left to right: all the
// wiring between real ends is listed, each connection once. [{ w, key, from, to, wire }]
function wireTableData(subject = panelSubject(), lruOnly = tp.lruOnly) {
  const rank = tpPartRanks(); // from the drawing on screen: in a view, the view's places
  return withMaster(() => wireTableRows(subject, lruOnly, rank));
}
// Every part's place in the table's order (REV-160): the primary LRU (c.primary) first, then the
// LRUs left to right (top to bottom when level), then the other parts the same way. Map id -> rank.
function tpPartRanks(doc = state.doc) {
  const at = (c) => { try { return worldBounds(c); } catch { return { x0: c.x || 0, y0: c.y || 0 }; } };
  const key = (c) => [tpIsBox(c) ? (c.primary ? 0 : 1) : 2, at(c).x0, at(c).y0];
  const list = doc.comps.map((c) => ({ c, k: key(c) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2] || tpNat(chkCompName(a.c), chkCompName(b.c)));
  return new Map(list.map((x, i) => [x.c.id, i]));
}
function wireTableRows(subject, lruOnly = true, rank = tpPartRanks()) {
  const doc = state.doc, nets = buildNets(doc), rt = tpRouting(doc, nets);
  const inView = new Set(subject.wires.map((w) => w.id)), byPin = tpWiresByPin(doc.wires);
  const rk = (id) => rank.get(id) ?? Infinity, byRank = (a, b) => rk(a.id) - rk(b.id);
  const lrus = subject.comps.filter(tpIsBox).sort(byRank); // with the inline connectors
  const others = lruOnly ? [] : subject.comps.filter((c) => !tpIsBox(c) && !isPointish(c) && kindOf(c) !== 'text' && kindOf(c) !== 'notes').sort(byRank);
  // the parts' rows come by type (REV-281): the LRUs, then the inline connectors, then each other type
  // in the order its first part is drawn; the primary part's type first. A connection between two
  // types is listed under the earlier one.
  const secs = [];
  const prim = [...lrus, ...others].find((c) => c.primary);
  for (const t of [prim && tpTypeOf(prim), 'LRU', 'Connector', ...others.map(tpTypeOf)]) if (t && !secs.includes(t)) secs.push(t);
  const si = (c) => secs.indexOf(tpTypeOf(c));
  const starts = [...lrus, ...others].sort((a, b) => si(a) - si(b) || rk(a.id) - rk(b.id));
  // a part's pins that have wires, in order (an LRU's in its drawn order)
  const pinsOf = (c) => tpIsBox(c) ? [...c.pins].sort(tpDrawn).map((p) => p.id)
    : [...new Set(doc.wires.flatMap((w) => [w.a, w.b]).filter((r) => r.c === c.id).map((r) => r.p))].sort((a, b) => tpNat(String(a), String(b)));
  const rows = [], pairs = new Set();
  for (const c of starts) {
    for (const pid of pinsOf(c)) {
      const ref = { c: c.id, p: pid }, pk = `${c.id}:${pid}`;
      const wires = (byPin.get(pk) || []).filter((w) => inView.has(w.id));
      if (!wires.length) continue;
      const from = tpEndInfo(doc, nets, ref, null);
      for (const w of wires) {
        for (const d of rt.along(ref, w)) {
          const dk = `${d.ref.c}:${d.ref.p}`;
          const dc = getComp(d.ref.c);
          if (tpIsBox(dc) || (!lruOnly && dc && !isPointish(dc))) {
            const pair = [pk, dk].sort().join('|');
            if (pairs.has(pair)) continue;
            pairs.add(pair);
          }
          rows.push({ w, ws: d.wires?.length ? d.wires : [w.id], key: `${w.id}>${dk}`, from, to: tpEndInfo(doc, nets, d.ref, ref), wire: tpWireInfo(w), ra: rk(c.id), rb: rk(d.ref.c), si: si(c), type: tpTypeOf(c), toType: tpToType(d.ref, dc) });
        }
      }
    }
  }
  // by type, From part, then To part; within a pair the From part's pin order stays (a stable sort).
  // A new heading row starts wherever the From or To type changes (REV-409, REV-411)
  for (const r of rows) r.sec = r.type; // the To part's type is in its cell (REV-412)
  return rows.sort((a, b) => a.si - b.si || a.ra - b.ra || a.rb - b.rb);
}

// ---------- HTML ----------
const PIN_COLS = ['Pin', 'Function', 'Direction', 'Signal', 'State', 'Notes', 'Wire', 'Far end'];
// REV-413: the State column is shown only with unconnected pins listed, and only they fill it
const pinColsShown = () => (tp.unconnected ? PIN_COLS : PIN_COLS.filter((h) => h !== 'State'));
const tpStateText = (r) => (r.used ? '' : `${r.state}${r.req ? ' (required)' : ''}`);
// the far part's type after its name in a To cell (REV-412)
const tpTypeTag = (t) => (t ? ` <span class="tp-ttag">· ${tpEsc(t)}</span>` : '');
const tpCaret = (key, open) => `<button class="tp-caret${open ? ' open' : ''}" data-tp-sec="${tpEsc(key)}" title="${open ? 'Collapse' : 'Expand'}" aria-expanded="${open}"><svg viewBox="0 0 10 10" width="10" height="10"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
const tpPlural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function tpFuncHtml(fn) {
  if (!fn.built) return tpEsc(fn.ref);
  return `${tpEsc(fn.built)} <span class="tp-ref" title="The reference (manual's) function">ref: ${tpEsc(fn.ref || '—')}</span>`;
}
// a label that already says the gauge or color (a "{gauge} {color}" label) isn't repeated
const tpWireText = (wi) => [wi.num, wi.gauge && !wi.num.includes(`${wi.gauge}ga`) && !wi.num.includes(`${wi.gauge} AWG`) && `${wi.gauge}ga`, wi.color && !wi.num.includes(wi.color) && wi.color, wi.extra].filter(Boolean).join(' · ');
function tpPinRowHtml(r) {
  const wires = r.wires.length ? r.wires.map(tpWireText).map((t) => tpEsc(t || 'wire')).join('<br>') : r.used ? '<span class="muted">pin to pin</span>' : '';
  const far = r.far.map((f) => tpEsc(f.text)).join('<br>');
  const st = r.used ? '' : `${tpEsc(r.state)}${r.req ? ' <span class="tp-req" title="Required for the unit to work">required</span>' : ''}`;
  const dim = /^(unused|nc|reserved)$/.test(r.p.state || '') ? ' dim' : '';
  return `<tr class="tp-pin${dim}" data-pin="${r.key}"><td class="tp-num">${tpEsc(r.num)}</td><td>${tpFuncHtml(r.fn)}</td><td class="tp-short">${tpEsc(r.dir)}</td><td class="tp-short">${tpEsc(r.sig)}</td>${tp.unconnected ? `<td class="tp-short">${st}</td>` : ''}<td class="tp-notes">${tpEsc(r.notes)}</td><td>${wires}</td><td>${far}</td></tr>`;
}
// The pin table as HTML.
function pinTableHtml(data) {
  const open = (k) => !tp.collapsed.has(k);
  const n = pinColsShown().length;
  const head = (cls, key, inner, attrs = '') => `<tr class="tp-h ${cls}" data-sec="${tpEsc(key)}"${attrs}><td colspan="${n}"><div class="tp-hc">${tpCaret(key, open(key))}${inner}</div></td></tr>`;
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
        const hs = ` data-hsec="${tpEsc(K.key)}"`;
        body += head('tp-hk', K.key, `<span class="tp-name">${tpEsc(K.name)}</span><span class="tp-meta">${meta.filter(Boolean).map(tpEsc).join(' · ')}</span>`, hs);
        if (!open(K.key)) continue;
        for (const it of K.items) {
          if (it.row) { body += tpPinRowHtml(it.row); continue; }
          const G = it.G, hex = groupColorHex(G.g.color);
          const sw = `<span class="tp-sw"${hex ? ` style="background:${hex}"` : ''}></span>`;
          body += head('tp-hg', G.key, `${sw}<span class="tp-name">${tpEsc(G.g.name || 'Group')}</span><span class="tp-meta">${tpPlural(G.count, 'pin')}</span>`, ` data-hsec="${tpEsc(G.key)}"`);
          if (!open(G.key)) continue;
          for (const gi of G.items) {
            if (gi.row) { body += tpPinRowHtml(gi.row); continue; }
            const S = gi.S;
            body += head('tp-hs', S.key, `<span class="tp-bar"${hex ? ` style="background:${hex}"` : ''}></span><span class="tp-name">${tpEsc(S.s.name || 'Sub-group')}</span><span class="tp-meta">${tpPlural(S.rows.length, 'pin')}</span>`, ` data-hsec="${tpEsc(S.key)}"`);
            if (open(S.key)) body += S.rows.map(tpPinRowHtml).join('');
          }
        }
      }
    }
    body += '</tbody>';
  }
  if (!data.length) body = `<tbody><tr><td colspan="${n}" class="tp-empty">No LRUs in this view. Place one with B (a plain black box) or B B (template search).</td></tr></tbody>`;
  return `<table class="tp-table tp-pins"><thead><tr>${pinColsShown().map((h) => `<th>${h}</th>`).join('')}</tr></thead>${body}</table>`;
}
// Runs (REV-166): where a column has the same value in RUN_MIN or more rows in a row, the first row
// shows it and the rest a vertical line, with a down arrow head at the run's last row. In the From
// and To sections a cell only continues a run while the cells to its left in the section do too (the
// same pin number on another connector is not a run); the wire's columns run on their own.
// Returns, per row, a mark per column: '' (show the value), 'mid' or 'end'.
const RUN_MIN = 3;
const wireCells = (r) => [r.from.lru, r.from.conn, r.from.pin, r.from.fn, r.to.lru, r.to.conn, r.to.pin, r.to.fn,
  r.wire.num, r.wire.gauge ? `${r.wire.gauge}ga` : '', r.wire.color, r.wire.extra];
function tableRuns(data) {
  const vals = data.map(wireCells), n = 12, marks = data.map(() => Array(n).fill(''));
  const cont = data.map(() => Array(n).fill(false));
  for (let i = 1; i < vals.length; i++) {
    for (let k = 0; k < n; k++) {
      const v = vals[i][k];
      if (!v || v !== vals[i - 1][k] || data[i].sec !== data[i - 1].sec) continue; // a run stops at a type's end
      const s = k < 8 ? k - (k % 4) : k; // the section's first column (each wire column on its own)
      if (k > s && !cont[i][k - 1]) continue;
      cont[i][k] = true;
    }
  }
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < vals.length; ) {
      let j = i;
      while (j + 1 < vals.length && cont[j + 1][k]) j++;
      if (j - i + 1 >= RUN_MIN) { for (let x = i + 1; x < j; x++) marks[x][k] = 'mid'; marks[j][k] = 'end'; }
      i = j + 1;
    }
  }
  return marks;
}
// From, To, then Wire (REV-161)
const WIRE_COLS = [['LRU', 'from'], ['Conn', 'from'], ['Pin', 'from'], ['Function', 'from'], ['LRU', 'to'], ['Conn', 'to'], ['Pin', 'to'], ['Function', 'to'], ['Wire', 'wire'], ['Gauge', 'wire'], ['Color', 'wire'], ['Cable, shield, pair', 'wire']];
const WIRE_TD = ['tp-e1', '', 'tp-num', 'tp-efn', 'tp-e1', '', 'tp-num', 'tp-efn', 'tp-w1', '', '', ''];
// The column headings, the From column titled by its rows' type (REV-281); the To column's parts
// are of any type, which each cell names (REV-412).
const wireHeads = (type = 'LRU') => WIRE_COLS.map(([h, part], k) => (k === 0 ? type : k === 4 ? 'Part' : h));
function wireTableHtml(data) {
  const runs = tableRuns(data);
  const headRow = (type) => wireHeads(type).map((h, k) => `<th class="${k === 8 ? 'tp-w1' : k === 0 || k === 4 ? 'tp-e1' : ''}${k === 0 ? ' tp-ftype' : ''}">${tpEsc(h)}</th>`).join('');
  const rows = data.map((r, i) => {
    const cells = wireCells(r).map((v, k) => {
      const m = runs[i][k], cls = [WIRE_TD[k], (k === 3 && r.from.splice) || (k === 7 && r.to.splice) ? 'muted' : '', m ? `tp-run${m === 'end' ? ' end' : ''}` : ''].filter(Boolean).join(' ');
      // a run's cell keeps its value, for when it's the run's top row on screen (REV-271)
      const tag = k === 4 ? tpTypeTag(r.toType) : '', tt = k === 4 ? ` data-tt="${tpEsc(r.toType)}"` : '';
      return `<td${cls ? ` class="${cls}"` : ''}${m ? ` data-v="${tpEsc(v)}"` : ''}${tt}>${m ? '' : tpEsc(v) + tag}</td>`;
    }).join('');
    // each type after the first starts with its own headings
    const head = i > 0 && r.sec !== data[i - 1].sec ? `<tr class="tp-type-head">${headRow(r.type)}</tr>` : '';
    return `${head}<tr class="tp-wire" data-wire="${r.w.id}" data-ws="${(r.ws || [r.w.id]).join(',')}" data-type="${tpEsc(r.type)}">${cells}</tr>`;
  }).join('');
  const groups = '<tr class="tp-cols"><th colspan="4" class="tp-e1">From</th><th colspan="4" class="tp-e1">To</th><th colspan="4" class="tp-w1">Wire</th></tr>';
  return `<table class="tp-table tp-wires"><thead>${groups}<tr>${headRow(data[0]?.type)}</tr></thead><tbody>${rows || `<tr><td colspan="12" class="tp-empty">${tp.lruOnly ? 'No connections from LRUs in this view. Turn off <b>LRUs only</b> to list all the wiring.' : 'No connections in this view.'}</td></tr>`}</tbody></table>`;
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
  tpStickyTops(sc);
  sc.scrollTop = top;
  for (const b of el.querySelectorAll('[data-tp-tab]')) b.classList.toggle('on', b.dataset.tpTab === tp.tab);
  for (const b of el.querySelectorAll('[data-tp-pinsonly]')) b.hidden = tp.tab !== 'pins';
  for (const b of el.querySelectorAll('[data-tp-wiresonly]')) b.hidden = tp.tab !== 'wires';
  const lb = el.querySelector('[data-tp="lru"]');
  if (lb) { lb.classList.toggle('on', tp.lruOnly); lb.setAttribute('aria-pressed', tp.lruOnly); }
  const ub = el.querySelector('[data-tp="unconnected"]');
  if (ub) { ub.classList.toggle('on', tp.unconnected); ub.setAttribute('aria-pressed', tp.unconnected); }
  const nL = subj.comps.filter(tpIsBox).length;
  el.querySelector('.tp-subject').textContent = `${subj.name} · ${tp.tab === 'pins' ? tpPlural(nL, 'LRU') : tpPlural(tp.wires?.length || 0, 'connection')}`;
  tp.selSig = '';
  tpHighlight();
  tpMarkers();
  tpCarry();
}
// A run's value never leaves the screen (REV-271): when the row that shows it scrolls up under the
// column headings, the run's first row still on screen shows the value in place of the line. A
// selected row always shows its own values (REV-275).
function tpCarry(sc = tpScroller()) {
  const t = sc?.querySelector('table.tp-wires');
  if (!t) return;
  for (const td of t.querySelectorAll('td.tp-carry')) { td.classList.remove('tp-carry'); td.textContent = ''; }
  // (the heading cells are sticky, the thead itself isn't: measure the cells)
  const top = Math.max(sc.getBoundingClientRect().top, ...[...t.tHead?.querySelectorAll('th') || []].map((th) => th.getBoundingClientRect().bottom)) - 2;
  // the first body row whose top is at or below the headings' bottom
  const tr = [...t.tBodies[0]?.rows || []].find((r) => r.classList.contains('tp-wire') && r.getBoundingClientRect().top >= top);
  // the From column's heading names the type of the rows under it (REV-281)
  const ft = t.tHead?.querySelector('th.tp-ftype');
  if (ft && tr?.dataset.type && ft.textContent !== tr.dataset.type) ft.textContent = tr.dataset.type;
  const show = new Set(t.querySelectorAll('tbody tr.sel'));
  if (tr) show.add(tr);
  for (const row of show) for (const td of row.querySelectorAll('td.tp-run')) { td.classList.add('tp-carry'); td.innerHTML = tpEsc(td.dataset.v || '') + (td.dataset.tt ? tpTypeTag(td.dataset.tt) : ''); }
}
// Where the pin table's sticky LRU and connector headings sit (REV-232): under the column headings,
// and the connector's under the LRU's, measured since the rows' heights follow the fonts.
function tpStickyTops(sc = tpScroller()) {
  const t = sc?.querySelector('table.tp-pins');
  if (!t) return;
  const head = t.tHead?.getBoundingClientRect().height || 0, hl = t.querySelector('tr.tp-hl')?.getBoundingClientRect().height || 0;
  t.style.setProperty('--tp-top1', `${head}px`);
  t.style.setProperty('--tp-top2', `${head + hl}px`);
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
  // a connector, group or sub-group header whose pins are all picked (REV-203)
  for (const tr of sc.querySelectorAll('tr[data-hsec]')) {
    const s = picked.size && tpSecPins(tr.dataset.hsec);
    tr.classList.toggle('sel', !!s && s.ids.length > 0 && s.ids.every((id) => picked.has(`${s.c.id}:${id}`)));
  }
  // a picked pin's wires, in the interconnect table
  const pickWires = new Set();
  if (picked.size) for (const w of state.doc.wires) if (picked.has(`${w.a.c}:${w.a.p}`) || picked.has(`${w.b.c}:${w.b.p}`)) pickWires.add(w.id);
  // a row is marked when all the wires on its way are selected, and no longer row of the same wire
  // is: clicking a shield chain's row marks that row only, not the shorter rows inside it (REV-303)
  const wrows = [...sc.querySelectorAll('tr[data-wire]')].map((tr) => ({ tr, id: Number(tr.dataset.wire), ws: (tr.dataset.ws || tr.dataset.wire).split(',').map(Number) }));
  const full = (r) => r.ws.every((x) => wires.has(x));
  const on = new Set(wrows.filter((r) => full(r) && !wrows.some((o) => o !== r && o.id === r.id && o.ws.length > r.ws.length && full(o) && r.ws.every((x) => o.ws.includes(x)))));
  // a selected wire no marked row covers marks the shortest rows it's on (REV-324): one wire of a
  // connection made through a splice marks that connection's row
  const covered = new Set([...on].flatMap((r) => r.ws));
  for (const id of wires) {
    if (covered.has(id)) continue;
    const rs = wrows.filter((r) => r.ws.includes(id));
    const min = Math.min(...rs.map((r) => r.ws.length));
    for (const r of rs) if (r.ws.length === min) on.add(r);
  }
  for (const r of wrows) mark(r.tr, on.has(r) || pickWires.has(r.id));
  if (!first && wirePins.size) first = sc.querySelector('tr.wsel');
  // bring the first match into view, unless the row was just clicked
  if (first && !tp.fromTable) {
    const headH = sc.querySelector('thead')?.offsetHeight || 0;
    const top = first.offsetTop - headH, bottom = first.offsetTop + first.offsetHeight;
    if (top < sc.scrollTop || bottom > sc.scrollTop + sc.clientHeight) sc.scrollTo({ top: Math.max(0, top - 30) });
  }
  tp.fromTable = false;
  tpCarry(sc);
}
// Pan the canvas (no zoom change) so the given world points are in view.
// A glide that frames them (REV-311), left alone while they're already in sight: ↑ ↓ through the
// rows only moves the view when the next row's pins or wires are off screen.
function tpReveal(pts) {
  frameWorld(pts, { ifNeeded: true, maxZoom: 2 });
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
// The pins under a connector, group or sub-group header of the pin table, by its section key:
// { c, ids } or null (REV-203).
function tpSecPins(key) {
  const rowsOf = (items) => items.flatMap((it) => (it.row ? [it.row] : it.G ? rowsOf(it.G.items) : it.S ? it.S.rows : []));
  for (const L of tp.pins || []) for (const K of L.conns) {
    let rows = K.key === key ? rowsOf(K.items) : null;
    for (const it of rows ? [] : K.items) {
      if (!it.G) continue;
      if (it.G.key === key) { rows = rowsOf(it.G.items); break; }
      const S = it.G.items.find((gi) => gi.S && gi.S.key === key);
      if (S) { rows = S.S.rows; break; }
    }
    if (rows) return { c: L.c, ids: rows.map((r) => r.p.id) };
  }
  return null;
}
// A header row clicked: pick its pins, as the inspector's lists do (Ctrl toggles them, Shift adds them).
function tpClickSec(key, e) {
  const s = tpSecPins(key), c = s && getComp(s.c.id);
  if (!c || !s.ids.length) return;
  if (!editingBox(c)) selectOnly({ t: 'comp', id: c.id });
  // a header row is that connector's, group's or sub-group's own: its panel opens (REV-347)
  const part = [['conn', c.conns], ['group', c.groups], ['sub', (c.groups || []).flatMap((g) => g.subs || [])]]
    .flatMap(([key, list]) => (list || []).map((o) => ({ key, id: o.id })))
    .find((p) => { const m = memberPins(c, p.key, p.id); return m.length === s.ids.length && s.ids.every((id) => m.includes(id)); }) || null;
  pickPins(c, s.ids, e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : null, false, part);
  tpReveal(s.ids.map((id) => pinWorld({ c: c.id, p: id })).filter(Boolean));
  emit(); invalidate();
}
// A connection's row picks every wire on its way to the far end: a shield chain's links too (REV-302).
function tpClickWire(id, e, ids = [id]) {
  const w = getWire(id), ws = ids.map(getWire).filter(Boolean);
  if (!w) return;
  if (e.ctrlKey || e.metaKey) {
    if (state.pick) state.pick = null;
    const on = state.sel.has(`w${id}`);
    for (const x of ws) if (on) state.sel.delete(`w${x.id}`); else state.sel.set(`w${x.id}`, { t: 'wire', id: x.id });
  } else {
    if (!e.shiftKey) selectOnly({ t: 'wire', id });
    state.pick = null;
    for (const x of ws) state.sel.set(`w${x.id}`, { t: 'wire', id: x.id });
  }
  tpReveal(ws.flatMap(wirePath));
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
  const t = e.target.closest('[data-tp-sec],[data-tp-tab],[data-tp-mark],[data-tp],tr[data-pin],tr[data-wire],tr[data-comp],tr[data-hsec]');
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
    if (d.tp === 'unconnected') { tp.unconnected = !tp.unconnected; localStorage.setItem(TP_FREE_KEY, tp.unconnected ? '1' : '0'); tp.dataSig = ''; tpRebuild(); return; }
    if (d.tp === 'lru') { tp.lruOnly = !tp.lruOnly; localStorage.setItem(TP_LRU_KEY, tp.lruOnly ? '1' : '0'); tp.dataSig = ''; tpRebuild(); return; }
    if (d.tp === 'csv') { exportTableCsv(tp.tab); return; }
    if (d.tp === 'pdf') { openOutputDialog(tp.tab); return; }
    return;
  }
  if (window.getSelection()?.toString()) return; // selecting text to copy is not a click
  tp.fromTable = true;
  if (d.pin) tpClickPin(d.pin, e);
  else if (d.wire) tpClickWire(Number(d.wire), e, (d.ws || d.wire).split(',').map(Number));
  else if (d.comp) tpClickComp(Number(d.comp));
  else if (d.hsec) tpClickSec(d.hsec, e);
  // a pin or wire row: the table keeps the keys, so ↑ ↓ step through its rows (REV-273)
  if (d.pin || d.wire) { tpSetCursor(t); tpScroller().focus({ preventScroll: true }); }
  else state.canvas.focus({ preventScroll: true });
}
// The row ↑ and ↓ step from (REV-273): its key, and which of the rows with that key (a wire that
// branches has a row per far end), so it's found again after the table is rebuilt.
const TP_STEP_ROWS = 'tr[data-pin],tr[data-wire]';
function tpSetCursor(tr) {
  const rows = [...tpScroller().querySelectorAll(TP_STEP_ROWS)], key = tr.dataset.pin || `w${tr.dataset.wire}`;
  const same = rows.filter((r) => (r.dataset.pin || `w${r.dataset.wire}`) === key);
  tp.cursor = { key, n: same.indexOf(tr) };
  for (const r of tpScroller().querySelectorAll('tr.tp-cursor')) r.classList.remove('tp-cursor');
  tr.classList.add('tp-cursor');
}
function tpCursorRow() {
  if (!tp.cursor) return null;
  const same = [...tpScroller().querySelectorAll(TP_STEP_ROWS)].filter((r) => (r.dataset.pin || `w${r.dataset.wire}`) === tp.cursor.key);
  return same[tp.cursor.n] || same[0] || null;
}
// ↑ ↓ with the table focused: select the row above or below, as a click would (Shift extends the
// pick, as Shift-click does), and keep it in view below the sticky headings
function tpStep(dir, e) {
  const rows = [...tpScroller().querySelectorAll(TP_STEP_ROWS)], cur = tpCursorRow();
  if (!rows.length) return;
  const i = cur ? rows.indexOf(cur) : -1;
  const tr = rows[i < 0 ? (dir > 0 ? 0 : rows.length - 1) : clamp(i + dir, 0, rows.length - 1)];
  if (tr === cur) return;
  tp.fromTable = true;
  const ev = { shiftKey: e.shiftKey, ctrlKey: false, metaKey: false };
  if (tr.dataset.pin) tpClickPin(tr.dataset.pin, ev); else tpClickWire(Number(tr.dataset.wire), ev);
  tpSetCursor(tr);
  const sc = tpScroller(), r = tr.getBoundingClientRect(), box = sc.getBoundingClientRect();
  // what's stuck at the top: the column headings, and in the pin table its LRU and connector rows
  // (a sticky cell is stuck when it sits at its own top offset from the panel's top)
  const stuckAt = (x) => { const t = parseFloat(getComputedStyle(x).top), y = x.getBoundingClientRect().top; return !isNaN(t) && Math.abs(y - (box.top + t)) < 1.5; };
  const stuck = Math.max(box.top, ...[...sc.querySelectorAll('thead th, tr.tp-hl td:first-child, tr.tp-hk td:first-child')].filter(stuckAt).map((x) => x.getBoundingClientRect().bottom));
  if (r.top < stuck) sc.scrollTop -= stuck - r.top;
  else if (r.bottom > box.bottom) sc.scrollTop += r.bottom - box.bottom;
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
    + `<div class="help-row" data-tp-help><span class="seq">${k('X')}</span><span>Checks: the warnings about the drawing</span></div>`
    + `<div class="help-row" data-tp-help><span class="seq">${k('Ctrl')}${k('P')}</span><span>Export PDF: the drawing or a table, on Letter</span></div>`
    + `<div class="help-row" data-tp-help><span class="seq">Interconnect table</span><span>One row per connection from an LRU pin, to the real far end through splices; rows follow each box's pin order</span></div>`
    + `<div class="help-row" data-tp-help><span class="seq">click a table row</span><span>Select that pin or wire (${k('Ctrl')}-click toggles, ${k('Shift')}-click picks the run); then ${k('↑')} ${k('↓')} step through the rows</span></div>`);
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
      <div class="tp-tabs" role="tablist"><button data-tp-tab="pins" role="tab">Pins</button><button data-tp-tab="wires" role="tab">Interconnects</button></div>
      ${typeof infoTip === 'function' ? infoTip('<b>Pins</b>: every pin of each LRU, in the order the box draws them (left side top to bottom, then the right), under its connector, group and sub-group. Reorder pins on the canvas and the table follows.<br><br><b>Interconnects</b>: one row per connection from an LRU pin: the pin, the wire on it, and where the wiring really goes. Splices, nodes and stacked wire ends are followed through to the far end (another LRU\'s pin, a breaker, a bus, a ground); a wire that branches gives a row per destination. With <b>LRUs only</b> off, the connections of every part are listed, LRU or not, each once.<br><br>Click a row to select it on the canvas.') : ''}
      <span class="tp-subject muted"></span>
      <button class="tp-toggle" data-tp="lru" data-tp-wiresonly aria-pressed="true" title="On: only connections from LRUs (to anything). Off: all the wiring between parts">LRUs only</button>
      <button class="tp-toggle" data-tp="unconnected" data-tp-pinsonly aria-pressed="true" title="On: every pin. Off: only pins with a connection (the CSV and PDF follow)">Unconnected</button>
      <span class="tp-spacer"></span>
      <button data-tp="expand" data-tp-pinsonly title="Open every section">Expand all</button>
      <button data-tp="collapse" data-tp-pinsonly title="Close every LRU and connector">Collapse all</button>
      <span class="tp-sep"></span>
      <button data-tp="csv" title="Download this table as CSV (opens in Excel)">CSV</button>
      <button data-tp="pdf" title="Export this table as PDF (Ctrl+P)">PDF</button>
      <button class="tp-close" data-tp="close" title="Close (E)">×</button>
    </header>
    <div class="tp-wrap"><nav class="tp-marks" hidden aria-label="Page markers"></nav><div class="tp-scroll"></div></div>`;
  document.getElementById('stage').appendChild(p);
  p.addEventListener('click', onTablesClick);
  p.querySelector('.tp-resize').addEventListener('pointerdown', tpStartResize);
  const sc = p.querySelector('.tp-scroll');
  sc.addEventListener('scroll', () => { tpMarkActive(); tpCarry(); }, { passive: true });
  new ResizeObserver(() => { if (tp.open) tpMarkers(); }).observe(sc);
  addEventListener('resize', () => { if (tp.open) tpSetHeight(tpEl().offsetHeight); });

  // ↑ ↓ step through the rows while the table has the keys (REV-273), before the drawing's own keys
  sc.tabIndex = -1;
  window.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !tp.open || document.activeElement !== tpScroller()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    tpStep(e.key === 'ArrowDown' ? 1 : -1, e);
  }, true);
  window.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    if (!document.getElementById('help')?.hidden || tplUI.open) return;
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
