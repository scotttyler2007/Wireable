// Checks (design part 9, LRU-80 to 86): warnings about the drawing, never blocking it (principle 4).
//
// computeWarnings(doc) is pure: it reads the document (and the symbols it draws with) and returns
// [{ id, kind, severity, message, where: { comp, pins, wires, refs } }]. `id` is stable across
// sessions (built from saved ids), so an acknowledgement (doc.acks[id] = { note, at }) sticks to it.
// where.comp is the LRU the warning is about (if any), where.pins that LRU's pin ids, where.wires
// the wires involved, and where.refs every pin involved as { c, p } (on any part).
//
// The rest of the file is the warnings panel and the canvas marks (REV-84: not in the inspector). It
// loads after main.js and starts itself.

// Each check has a level (REV-310):
//  - warning: the wiring as drawn would damage something or can't work (red)
//  - alert: probably wrong or unfinished, worth a look (amber)
//  - note: for the record; folded away and not counted (grey)
const CHECK_KINDS = {
  'out-out': { req: 'LRU-80', title: 'Outputs tied together', level: 'warning' },
  'pwr-gnd': { req: 'LRU-80', title: 'Power output into ground', level: 'warning' },
  'undriven': { req: 'LRU-80', title: 'Input with nothing driving it', level: 'alert' },
  'type': { req: 'LRU-81', title: 'Signal type mismatch', level: 'warning' },
  'pair-split': { req: 'LRU-82', title: 'Pair split', level: 'alert' },
  'pair-reversed': { req: 'LRU-82', title: 'Pair reversed', level: 'warning' },
  'shield': { req: 'LRU-82', title: 'Shield not terminated', level: 'alert' },
  'txrx': { req: 'LRU-42', title: 'TX/RX not complementary', level: 'alert' },
  'required': { req: 'LRU-83', title: 'Required pin unconnected', level: 'warning' },
  'gauge': { req: 'LRU-84', title: 'Wire thinner than recommended', level: 'warning' },
  'overlap': { req: 'REV-51', title: 'LRUs overlap', level: 'alert' },
  'template': { req: 'LRU-85', title: 'Differs from its template', level: 'note' },
  'template-newer': { req: 'REV-174', title: 'Newer template version', level: 'note' },
  'flag-orphan': { req: 'REV-148', title: 'Flag without a note', level: 'alert' },
  'note-empty': { req: 'REV-148', title: 'Empty note', level: 'note' },
};
const CHECK_LEVELS = [['warning', 'Warnings'], ['alert', 'Alerts'], ['note', 'Notes']];

// ---------- names ----------
// (an unnamed plug and receptacle pair goes by its connectors' names, J1/P1: REV-226)
const chkCompName = (c) => (c ? compText(c) || c.template?.name || (c.mate && (c.conns || []).map((g) => g.name).filter(Boolean).join('/')) || resolveSeq(c.seq)?.name || 'Part' : '?');
function chkPinName(c, p) {
  const cn = boxConn(c, p.conn)?.name;
  const num = `${cn ? `${cn}-` : ''}${p.label || '?'}`;
  return p.func ? `${num} (${p.func})` : num;
}
// A shield end named by the part it's nearest on the drawing (REV-302): "GMA 340". The parts its
// own conductors land on at that end come first; failing those, any part. Where both ends are
// nearest the same part, each end takes the part that is most on its own side.
function shieldEndPart(ref) {
  const side = ref.p.slice(7), here = pinWorld(ref), there = pinWorld({ c: ref.c, p: `shield:${side === 'A' ? 'B' : 'A'}` });
  if (!here) return '';
  const cb = getCable(ref.c), conds = cb ? cableMembers(cb) : [getWire(ref.c)].filter(Boolean);
  const isPart = (c) => !!c && !isPointish(c) && !isAnnot(c);
  const landed = [...new Set(conds.map((w) => getComp((side === 'A' ? w.a : w.b).c)).filter(isPart))];
  const parts = landed.length ? landed : state.doc.comps.filter(isPart);
  const gap = (c, pt) => { if (!pt) return 0; let b; try { b = worldBounds(c); } catch { return Infinity; } return Math.hypot(Math.max(b.x0 - pt.x, 0, pt.x - b.x1), Math.max(b.y0 - pt.y, 0, pt.y - b.y1)); };
  const best = (score) => parts.reduce((m, c) => { const s = score(c); return s < m.s ? { c, s } : m; }, { c: null, s: Infinity }).c;
  let c = best((x) => gap(x, here));
  if (c && there && best((x) => gap(x, there)) === c) c = best((x) => gap(x, here) - gap(x, there)) || c;
  return c ? chkCompName(c) : '';
}
// "the GMA 340 end", or "end B" where there's no part to go by
const shieldEndText = (ref) => { const n = shieldEndPart(ref); return n ? `${n} end` : `end ${ref.p.slice(7)}`; };
const chkRefName = (doc, ref) => {
  if (isShieldPin(ref)) { const cb = getCable(ref.c); return `shield${cb && cableText(cb) ? ` of ${cableText(cb)}` : ''}, ${shieldEndText(ref)}`; }
  const c = doc.comps.find((x) => x.id === ref.c);
  const p = c?.pins?.find((q) => q.id === ref.p);
  return p ? `${chkCompName(c)} ${chkPinName(c, p)}` : `${chkCompName(c)} pin ${c && typeof tpPartPin === 'function' ? tpPartPin(c, ref.p) : ref.p}`;
};

// ---------- nets ----------
// Everything joined by conductors: wires, splices and nodes, shields (one conductor from end to
// end) and pins touching pins. A part's own pins (a fuse's two ends) are not joined through it.
function buildNets(doc) {
  const parent = new Map();
  const find = (k) => {
    if (!parent.has(k)) parent.set(k, k);
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; }
    return r;
  };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const key = (r) => `${r.c}:${r.p}`;
  for (const w of doc.wires) union(key(w.a), key(w.b));
  for (const c of doc.comps) {
    if (!isPointish(c)) continue;
    find(`${c.id}:1`);
    const host = c.host != null && doc.wires.find((w) => w.id === c.host);
    if (host) union(`${c.id}:1`, key(host.a));
  }
  for (const cb of doc.cables) if (cb.shield) union(`${cb.id}:shield:A`, `${cb.id}:shield:B`);
  for (const w of doc.wires) if (w.shield && w.cable != null) union(`${w.id}:shield:A`, `${w.id}:shield:B`); // a conductor's own shield (REV-3)
  for (const list of pinSpots().values()) for (let i = 1; i < list.length; i++) union(`${list[0].c.id}:${list[0].pin}`, `${list[i].c.id}:${list[i].pin}`);
  const nets = new Map();
  const net = (k) => { const r = find(k); if (!nets.has(r)) nets.set(r, { keys: new Set(), wires: [] }); return nets.get(r); };
  for (const k of [...parent.keys()]) net(k).keys.add(k);
  for (const w of doc.wires) net(key(w.a)).wires.push(w);
  return { netOf: (ref) => (parent.has(key(ref)) ? net(key(ref)) : null), nets: [...nets.values()] };
}

// What sits in a net, sorted by what it is.
function netMembers(doc, n) {
  const box = [], parts = [];
  for (const k of n.keys) {
    const i = k.indexOf(':'), cid = Number(k.slice(0, i)), pid = k.slice(i + 1);
    if (pid.startsWith('shield:')) continue;
    const c = doc.comps.find((x) => x.id === cid);
    if (!c || isPointish(c)) continue;
    const p = Array.isArray(c.pins) ? c.pins.find((q) => q.id === pid) : null;
    if (p) box.push({ c, p, ref: { c: c.id, p: p.id } });
    else parts.push({ c, kind: kindOf(c), ref: { c: c.id, p: pid } });
  }
  return { box, parts };
}

// ---------- signal types ----------
const SIG_CLASS = { power: 'power', lighting: 'power', ground: 'ground', 'discrete-in': 'discrete', 'discrete-out': 'discrete', 'arinc429-a': 'arinc429', 'arinc429-b': 'arinc429', shield: 'shield' };
const sigClass = (s) => (!s || s === 'other' ? null : SIG_CLASS[s] || s);
// Classes that may meet: a discrete strapped to power or ground, a shield or drain to ground.
const SIG_OK = new Set(['discrete|power', 'discrete|ground', 'ground|shield']);
const sigOk = (a, b) => a === b || SIG_OK.has([a, b].sort().join('|'));

// A pin's recommended gauge as one size: the thinnest it allows ("20-24" -> 24), or null.
function pinGaugeLimit(s) {
  const one = parseGauge(s);
  if (one) return one;
  const all = String(s ?? '').match(/\d\/0|\d+/g)?.map(parseGauge).filter(Boolean) || [];
  return all.length ? all.reduce((a, b) => (gaugeNum(b) > gaugeNum(a) ? b : a)) : null;
}

// A pin's place in a TX/RX link on its LRU (LRU-42): { l, role: 'TX' | 'RX' }, or null.
function txrxRole(c, pid) {
  for (const l of c.links || []) {
    if (l.kind !== 'txrx') continue;
    const i = l.pins.indexOf(pid);
    if (i === 0 || i === 1) return { l, role: i ? 'RX' : 'TX' };
  }
  return null;
}

// ---------- the checks ----------
function computeWarnings(doc = state.doc) {
  const out = new Map();
  const add = (id, kind, message, where, severity = 'warning') => {
    severity = CHECK_KINDS[kind]?.level || (severity === 'info' ? 'note' : severity);
    if (out.has(id)) return;
    out.set(id, { id, kind, severity, message, where: { comp: null, pins: [], wires: [], refs: [], ...where } });
  };
  const { netOf, nets } = buildNets(doc);
  const status = connectionStatus();
  const wireIds = (n) => n.wires.map((w) => w.id);
  const sortedKey = (refs) => refs.map((r) => `${r.c}:${r.p}`).sort().join(',');
  // where for a list of box members: the first LRU and its pins, and every ref
  const whereOf = (mem, n) => {
    const c = mem[0]?.c;
    return { comp: c?.id ?? null, pins: mem.filter((m) => m.c === c).map((m) => m.p.id), wires: n ? wireIds(n) : [], refs: mem.map((m) => m.ref) };
  };
  const list = (mem) => mem.map((m) => `${chkCompName(m.c)} ${chkPinName(m.c, m.p)}`).join(', ');

  // LRU-80, LRU-81 and ARINC A to B, per net
  for (const n of nets) {
    if (n.keys.size < 2) continue;
    const { box, parts } = netMembers(doc, n);
    if (!box.length) continue;
    const outs = box.filter((m) => m.p.dir === 'out' || m.p.dir === 'pwrout');
    if (outs.length >= 2) add(`out-out:${sortedKey(outs.map((m) => m.ref))}`, 'out-out', `Outputs wired together: ${list(outs)}.`, whereOf(outs, n));
    const pwr = box.filter((m) => m.p.dir === 'pwrout');
    const gnds = box.filter((m) => m.p.dir === 'gnd' || m.p.sig === 'ground');
    const gndParts = parts.filter((m) => m.kind === 'ground');
    const pwrGnd = !!(pwr.length && (gnds.length || gndParts.length));
    if (pwrGnd) {
      const to = [...gnds.map((m) => `${chkCompName(m.c)} ${chkPinName(m.c, m.p)}`), ...gndParts.map(() => 'a ground symbol')].join(', ');
      add(`pwr-gnd:${sortedKey([...pwr, ...gnds, ...gndParts].map((m) => m.ref))}`, 'pwr-gnd', `Power output ${list(pwr)} is wired to ground (${to}).`, { ...whereOf([...pwr, ...gnds], n), refs: [...pwr, ...gnds, ...gndParts].map((m) => m.ref) });
    }
    const ins = box.filter((m) => m.p.dir === 'in' || m.p.dir === 'pwrin');
    const drivers = box.filter((m) => m.p.dir !== 'in' && m.p.dir !== 'pwrin').length + parts.filter((m) => m.kind !== 'ground' || ins.some((i) => i.p.dir === 'in')).length;
    // a Terminal is an off-sheet end: the wire goes on to something this drawing doesn't show, which
    // may well drive it (REV-306)
    const offSheet = [...n.keys].some((k) => { const c = doc.comps.find((x) => x.id === Number(k.slice(0, k.indexOf(':')))); return !!c && kindOf(c) === 'terminal'; });
    if (ins.length && !drivers && !offSheet) {
      const id = `undriven:${sortedKey(ins.map((m) => m.ref))}`;
      add(id, 'undriven', `${ins.length > 1 ? 'Inputs' : 'Input'} ${list(ins)} ${ins.length > 1 ? 'have' : 'has'} nothing driving ${ins.length > 1 ? 'them' : 'it'}: no output on the wire.`, whereOf(ins, n));
    }
    const typed = box.filter((m) => sigClass(m.p.sig));
    // power meeting ground is already said above, as a power output into ground
    const clash = (a, b) => !sigOk(a, b) && !(pwrGnd && [a, b].sort().join('|') === 'ground|power');
    const bad = typed.filter((m) => typed.some((o) => clash(sigClass(m.p.sig), sigClass(o.p.sig))));
    if (bad.length) {
      const types = [...new Set(bad.map((m) => optName(SIGNAL_TYPES, m.p.sig)))].join(' to ');
      add(`type:${sortedKey(bad.map((m) => m.ref))}`, 'type', `Signal types don't match (${types}): ${list(bad)}.`, whereOf(bad, n));
    }
    const aa = box.filter((m) => m.p.sig === 'arinc429-a'), bb = box.filter((m) => m.p.sig === 'arinc429-b');
    // pins in a pair or triple are checked as the link (below), not by their types
    const inLink = (m) => (m.c.links || []).some((l) => (l.kind === 'pair' || l.kind === 'triple') && l.pins.includes(m.p.id));
    if (aa.length && bb.length && ![...aa, ...bb].every(inLink)) add(`pair-reversed:sig:${sortedKey([...aa, ...bb].map((m) => m.ref))}`, 'pair-reversed', `ARINC 429 A wired to B: ${list([...aa, ...bb])}.`, whereOf([...aa, ...bb], n));
  }

  for (const c of doc.comps) {
    if (!Array.isArray(c.pins)) continue;
    const pinOf = (id) => c.pins.find((p) => p.id === id);
    // LRU-82: pairs and triples split or reversed
    for (const l of c.links || []) {
      if (l.kind !== 'pair' && l.kind !== 'triple') continue;
      const legs = l.pins.map((id) => {
        const n = netOf({ c: c.id, p: id });
        return { id, n, far: n ? netMembers(doc, n).box.filter((m) => m.c !== c) : [] };
      });
      if (legs.some((g) => !g.far.length)) continue; // a leg not wired yet: nothing to compare
      const pins = legs.map((g) => g.id), wires = [...new Set(legs.flatMap((g) => wireIds(g.n)))];
      const refs = [...pins.map((p) => ({ c: c.id, p })), ...legs.flatMap((g) => g.far.map((m) => m.ref))];
      const name = `${l.kind === 'pair' ? 'Twisted pair' : 'Twisted triple'} ${l.pins.map((id) => chkPinName(c, pinOf(id) || {})).join(' / ')} on ${chkCompName(c)}`;
      const farComps = new Set(legs.flatMap((g) => g.far.map((m) => m.c)));
      const split = [...farComps].filter((x) => legs.some((g) => !g.far.some((m) => m.c === x)));
      const apart = [];
      let reversed = false, farLink = null;
      for (const x of farComps) {
        if (split.includes(x)) continue;
        const at = legs.map((g) => g.far.filter((m) => m.c === x).map((m) => m.p.id));
        const fl = (x.links || []).find((k) => (k.kind === 'pair' || k.kind === 'triple') && at.some((ids) => ids.some((id) => k.pins.includes(id))));
        if (!fl) continue;
        farLink = farLink || { x, fl };
        if (!at.every((ids) => ids.some((id) => fl.pins.includes(id)))) { apart.push(x); continue; }
        if (at.some((ids, i) => !ids.includes(fl.pins[i]))) reversed = true;
      }
      const pairId = farLink ? [`${c.id}:${l.id}`, `${farLink.x.id}:${farLink.fl.id}`].sort().join('|') : `${c.id}:${l.id}`;
      if (split.length || apart.length) {
        const why = split.length ? `its wires go to different units (${[...farComps].map(chkCompName).join(', ')})` : `its wires go to different pairs at ${apart.map(chkCompName).join(', ')}`;
        add(`pair-split:${pairId}`, 'pair-split', `${name} is split: ${why}.`, { comp: c.id, pins, wires, refs });
      }
      if (!split.length && !apart.length && reversed) add(`pair-reversed:${pairId}`, 'pair-reversed', `${name} is reversed: A meets B at ${chkCompName(farLink.x)}.`, { comp: c.id, pins, wires, refs });
    }
    // LRU-42: a TX/RX link's TX should meet an RX on the far LRU, and its RX a TX. Says so (info)
    // when a TX meets a TX (or an RX an RX), or when the two legs reach two different TX/RX links.
    for (const l of c.links || []) {
      if (l.kind !== 'txrx' || l.pins.length < 2) continue;
      const legs = l.pins.slice(0, 2).map((id, i) => {
        const n = netOf({ c: c.id, p: id });
        const far = n ? netMembers(doc, n).box.filter((m) => m.c !== c).map((m) => ({ ...m, link: txrxRole(m.c, m.p.id) })) : [];
        return { id, role: i ? 'RX' : 'TX', n, far };
      });
      for (const g of legs) {
        const same = g.far.filter((m) => m.link?.role === g.role);
        if (!same.length) continue;
        const refs = [{ c: c.id, p: g.id }, ...same.map((m) => m.ref)];
        add(`txrx:same:${sortedKey(refs)}`, 'txrx', `${g.role} wired to ${g.role}: ${chkCompName(c)} ${chkPinName(c, pinOf(g.id) || {})} meets ${list(same)}. ${g.role === 'TX' ? 'A TX should meet an RX' : 'An RX should meet a TX'}.`,
          { comp: c.id, pins: [g.id], wires: wireIds(g.n), refs }, 'info');
      }
      // both legs on one far LRU, each on a TX/RX link there, but not the same link
      const [tx, rx] = legs;
      for (const a of tx.far) {
        const b = rx.far.find((m) => m.c === a.c && m.link && a.link && m.link.l !== a.link.l);
        if (!b || a.link.role !== 'RX' || b.link.role !== 'TX') continue;
        const refs = [...l.pins.slice(0, 2).map((p) => ({ c: c.id, p })), a.ref, b.ref];
        add(`txrx:apart:${sortedKey(refs)}`, 'txrx', `TX/RX ${chkPinName(c, pinOf(tx.id) || {})} / ${chkPinName(c, pinOf(rx.id) || {})} on ${chkCompName(c)} reaches two different TX/RX pairs on ${chkCompName(a.c)} (${chkPinName(a.c, a.p)} and ${chkPinName(b.c, b.p)}).`,
          { comp: c.id, pins: l.pins.slice(0, 2), wires: [...new Set([...wireIds(tx.n), ...wireIds(rx.n)])], refs }, 'info');
      }
    }
    // LRU-82: a shield terminated at its set end
    for (const l of c.links || []) {
      if (l.kind !== 'shield' || !l.end) continue;
      const drain = pinOf(l.shield);
      const sigWires = doc.wires.filter((w) => l.pins.some((id) => (w.a.c === c.id && w.a.p === id) || (w.b.c === c.id && w.b.p === id)));
      const base = { comp: c.id, pins: [l.shield, ...l.pins], wires: sigWires.map((w) => w.id), refs: [{ c: c.id, p: l.shield }] };
      const what = `Shield on ${chkCompName(c)} ${drain ? chkPinName(c, drain) : ''}`.trim();
      if ((l.end === 'unit' || l.end === 'both') && !status.get(`${c.id}:${l.shield}`)) {
        add(`shield:unit:${c.id}:${l.id}`, 'shield', `${what} is set to terminate at this unit, but its drain pin isn't connected.`, base);
      }
      if ((l.end === 'far' || l.end === 'both') && sigWires.length) {
        const open = [];
        for (const w of sigWires) {
          const cb = w.cable != null ? doc.cables.find((x) => x.id === w.cable) : null;
          // the conductor's own shield (REV-3) or its cable's
          const sh = cb && w.shield ? w : cb?.shield ? cb : null;
          if (!sh) { open.push(w); continue; }
          const far = w.a.c === c.id && l.pins.includes(w.a.p) ? 'B' : 'A';
          if (!doc.wires.some((x) => [x.a, x.b].some((r) => r.c === sh.id && r.p === `shield:${far}`))) open.push(w);
        }
        if (open.length) {
          add(`shield:far:${c.id}:${l.id}`, 'shield', `${what} is set to terminate at the far end, but ${open.some((w) => w.cable == null || !(w.shield || doc.cables.find((x) => x.id === w.cable)?.shield)) ? 'its wires are not in a shielded cable' : 'the cable shield\'s far end is not connected'}.`, { ...base, wires: open.map((w) => w.id) });
        }
      }
    }
    // LRU-83: a required pin left unconnected
    for (const p of c.pins) {
      if (!p.req || p.state === 'nc' || p.state === 'unused') continue;
      if (status.get(`${c.id}:${p.id}`)) continue;
      add(`required:${c.id}:${p.id}`, 'required', `Required pin ${chkPinName(c, p)} on ${chkCompName(c)} is not connected.`, { comp: c.id, pins: [p.id], refs: [{ c: c.id, p: p.id }] });
    }
    // REV-174: its template has a newer version; Compare with template takes its changes
    const nv = c.template && typeof newerTemplateVersion === 'function' ? newerTemplateVersion(c) : null;
    if (nv) add(`template-newer:${c.id}`, 'template-newer', `${chkCompName(c)}: its template ${c.template.name || ''} has a newer version, v${nv} (this LRU has v${c.template.version}). Select it and use Compare to take the changes.`, { comp: c.id }, 'info');
    // LRU-85: differs from its template (a review list, not an error), once template comparison exists
    if (c.template && typeof templateDiffs === 'function') {
      let d = null;
      try { d = templateDiffs(c); } catch { d = null; }
      const n = Array.isArray(d) ? d.length : typeof d === 'number' ? d : 0;
      if (n > 0) {
        const items = Array.isArray(d) ? d.slice(0, 3).map((x) => (typeof x === 'string' ? x : x?.message || x?.text || x?.field || x?.key || '')).filter(Boolean) : [];
        add(`template:${c.id}`, 'template', `${chkCompName(c)} differs from its template in ${n} place${n === 1 ? '' : 's'}${items.length ? `: ${items.join('; ')}${n > items.length ? '…' : ''}` : ''}.`, { comp: c.id }, 'info');
      }
    }
  }

  // REV-51: two LRUs overlapping (one's body over the other, leaders included), which can hide pins
  const boxes = doc.comps.filter((c) => symbolFor(c).box);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (!rectsMeet(boxBody(a), worldBounds(b)) && !rectsMeet(boxBody(b), worldBounds(a))) continue;
      add(`overlap:${a.id}:${b.id}`, 'overlap', `${chkCompName(a)} and ${chkCompName(b)} overlap.`, { comp: a.id, comps: [b.id] });
    }
  }

  // LRU-84: a wire thinner than a pin's recommended gauge
  for (const w of doc.wires) {
    const g = wireGauge(w);
    if (!g) continue;
    for (const end of ['a', 'b']) {
      const r = w[end], c = doc.comps.find((x) => x.id === r.c), p = c?.pins?.find((q) => q.id === r.p);
      const lim = p?.gauge && pinGaugeLimit(p.gauge);
      if (!lim || gaugeNum(g) <= gaugeNum(lim)) continue;
      add(`gauge:${w.id}:${end}`, 'gauge', `${g}ga wire on ${chkCompName(c)} ${chkPinName(c, p)}, which recommends ${p.gauge}ga.`, { comp: c.id, pins: [p.id], wires: [w.id], refs: [r] });
    }
  }
  // notes (REV-148): a flag whose note is gone, a note with no text
  if (typeof noteWarnings === 'function') for (const x of noteWarnings(doc)) add(x.id, x.kind, x.message, x.where);
  return [...out.values()];
}

// ---------- state ----------
const checks = { list: [], open: [], sig: '', timer: 0, panel: false, ackFor: null, showAcked: false, folded: { warning: false, alert: false, note: true } };
// Notes are only for the record: folded away and not counted on the button (REV-309, REV-310).
const isNote = (w) => w.severity === 'note';
const acksOf = (doc = state.doc) => (doc.acks && typeof doc.acks === 'object' ? doc.acks : {});
const isAcked = (w) => !!acksOf()[w.id];
// This LRU's open (unacknowledged) warnings: for the LRU inspector (LRU-150).
function warningsFor(comp) {
  const id = typeof comp === 'object' ? comp?.id : comp;
  return checks.open.filter((w) => w.where.comp === id || w.where.refs.some((r) => r.c === id));
}

function recomputeChecks() {
  if (state.drag) { scheduleChecks(); return; } // settle once the drag is dropped
  // the checks are always the master's, in a view too (js/views.js)
  const doc = masterDoc();
  const sig = JSON.stringify([doc.comps, doc.wires, doc.cables, doc.acks || null]);
  if (sig === checks.sig) return;
  checks.sig = sig;
  try { checks.list = withMaster(() => computeWarnings(doc)); } catch (err) { console.error('checks', err); checks.list = []; }
  checks.open = checks.list.filter((w) => !isAcked(w));
  refreshChecksUI();
  invalidate();
  if (typeof chalQueue === 'function') chalQueue(); // a challenge goal may read the checks (REV-420)
}
function scheduleChecks() {
  clearTimeout(checks.timer);
  checks.timer = setTimeout(recomputeChecks, 180);
}

// ---------- acting on a warning ----------
function chkAck(id, note) {
  change(() => { state.doc.acks = { ...acksOf(), [id]: { note: note.trim(), at: new Date().toISOString() } }; });
  state.canvas.focus();
}
function chkUnack(id) {
  change(() => {
    const a = { ...acksOf() };
    delete a[id];
    if (Object.keys(a).length) state.doc.acks = a; else delete state.doc.acks;
  });
}
// Select what the warning is about (and pick its pins on the LRU), then bring it into view.
function focusWarning(w) {
  const c = w.where.comp != null ? getComp(w.where.comp) : null;
  state.sel.clear();
  state.pick = null;
  if (c) {
    state.sel.set(`c${c.id}`, { t: 'comp', id: c.id });
    const ids = w.where.pins.filter((id) => c.pins?.some((p) => p.id === id));
    if (ids.length) pickPins(c, ids);
  } else {
    for (const id of w.where.wires) if (getWire(id)) state.sel.set(`w${id}`, { t: 'wire', id });
  }
  // the inspector and the panels take their new size first, so the free canvas is known
  emit();
  // frame the problem and its context (REV-85, REV-311): the pins it is about and the wires
  // involved; else its parts (both of an overlap). A glide, zoomed to fit.
  const pts = w.where.refs.map(pinWorld).filter(Boolean);
  for (const id of w.where.wires) { const wr = getWire(id); if (wr) pts.push(...wirePath(wr)); }
  if (!pts.length) {
    for (const id of [w.where.comp, ...(w.where.comps || [])]) {
      const p = id != null && getComp(id);
      if (p) { const b = worldBounds(p); pts.push({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }); }
    }
  }
  frameWorld(pts, { maxZoom: 2 });
  invalidate();
}

// ---------- the panel (LRU-86) ----------
const chkEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function chkWhere(w) {
  const c = w.where.comp != null ? getComp(w.where.comp) : null;
  if (c) return chkCompName(c);
  if (w.where.wires.length) return `${w.where.wires.length > 1 ? `${w.where.wires.length} wires` : 'Wire'}`;
  return '';
}
function warningRowHtml(w, compact = false) {
  const ack = acksOf()[w.id], k = CHECK_KINDS[w.kind] || { title: w.kind, req: '' };
  const editing = checks.ackFor === w.id;
  const body = `<button class="chk-go" data-chk-go="${chkEsc(w.id)}" title="Select it on the drawing">
      <span class="chk-dot ${w.severity}"></span>
      <span class="chk-text"><span class="chk-kind">${chkEsc(k.title)}${compact ? '' : ` <span class="chk-req">${chkEsc(k.req)}</span>`}</span>
      <span class="chk-msg">${chkEsc(w.message)}</span>
      ${compact ? '' : `<span class="chk-loc">${chkEsc(chkWhere(w))}</span>`}</span></button>`;
  const note = ack ? `<div class="chk-note">${ack.note ? chkEsc(ack.note) : '<span class="muted">No note</span>'} <span class="muted">· ${chkEsc(new Date(ack.at).toLocaleDateString())}</span></div>` : '';
  const actions = editing
    ? `<div class="chk-ackform"><input data-chk-note="${chkEsc(w.id)}" placeholder="Why this is fine (kept with the drawing)" spellcheck="true" autocomplete="off"><div class="chk-btns"><button class="primary" data-chk-save="${chkEsc(w.id)}">Acknowledge</button><button data-chk-cancel>Cancel</button></div></div>`
    : `<div class="chk-btns">${ack ? `<button data-chk-reopen="${chkEsc(w.id)}">Reopen</button>` : `<button data-chk-ack="${chkEsc(w.id)}">Acknowledge…</button>`}</div>`;
  return `<li class="chk-row${ack ? ' acked' : ''}${checks.cur === w.id ? ' cur' : ''}">${body}${note}${actions}</li>`;
}
function checksPanelHtml() {
  const open = checks.open.filter((w) => !isNote(w)), acked = checks.list.filter(isAcked);
  const empty = !checks.list.length ? '<p class="chk-empty">No warnings. Checks run as you draw: directions, signal types, pairs and shields, required pins and wire gauges.</p>'
    : !open.length ? `<p class="chk-empty">${checks.list.some((w) => !isNote(w)) ? 'Every warning and alert is acknowledged.' : 'No warnings or alerts.'}</p>` : '';
  // a section per level (REV-310): Warnings and Alerts open, Notes folded
  const secs = CHECK_LEVELS.map(([lv, name]) => {
    const ws = checks.open.filter((w) => w.severity === lv);
    return ws.length ? `<details class="chk-sec chk-${lv}" data-chk-level="${lv}"${checks.folded[lv] ? '' : ' open'}><summary><span class="chk-dot ${lv}"></span>${name} (${ws.length})</summary><ul class="chk-list">${ws.map((w) => warningRowHtml(w)).join('')}</ul></details>` : '';
  }).join('');
  // a challenge's goals share the panel, as a tab (REV-418)
  const tabs = typeof challengeTabs === 'function' ? challengeTabs() : '';
  const head = `<header>${tabs || '<span class="chk-title">Checks</span>'}<span class="muted">${tabs && chalShowsGoals() ? '' : `${open.length} open${acked.length ? `, ${acked.length} acknowledged` : ''}`}</span><button class="chk-close" data-chk-close title="Close">×</button></header>`;
  if (tabs && chalShowsGoals()) return head + challengeGoalsHtml();
  return `${head}
    <div class="chk-body">${empty}${secs}
    ${acked.length ? `<details class="chk-acked"${checks.showAcked ? ' open' : ''}><summary>Acknowledged (${acked.length})</summary><ul class="chk-list">${acked.map((w) => warningRowHtml(w)).join('')}</ul></details>` : ''}</div>`;
}
// The LRU inspector's section (LRU-150): this LRU's open warnings.
function refreshChecksUI() {
  const btn = document.getElementById('btn-checks');
  if (btn) {
    const n = checks.open.filter((w) => !isNote(w)).length;
    btn.classList.toggle('warn', checks.open.some((w) => w.severity === 'warning'));
    btn.querySelector('.chk-badge').textContent = n;
    btn.classList.toggle('has', n > 0);
    btn.classList.toggle('on', checks.panel);
    btn.setAttribute('aria-pressed', checks.panel);
    btn.title = `${n ? `Checks: ${n} open warning${n === 1 ? '' : 's'}` : 'Checks: no open warnings'} (X)`;
  }
  const panel = document.getElementById('checks-panel');
  if (panel) {
    panel.hidden = !checks.panel;
    if (typeof dockPanels === 'function') dockPanels(); // beside the inspector, or on the right edge (REV-119)
    // a note being typed is left alone
    if (checks.panel && !(checks.ackFor && panel.contains(document.activeElement))) panel.innerHTML = checksPanelHtml();
  }
}
function rerenderChecks() {
  const panel = document.getElementById('checks-panel');
  if (panel && checks.panel) panel.innerHTML = checksPanelHtml();
  const f = checks.ackFor && document.querySelector(`[data-chk-note="${CSS.escape(checks.ackFor)}"]`);
  if (f) f.focus();
}
function toggleChecksPanel(on = !checks.panel) {
  checks.panel = on;
  if (on && typeof closeNotes === 'function') closeNotes(); // panels dismiss each other (REV-126)
  checks.ackFor = null;
  refreshChecksUI();
  if (on) rerenderChecks();
}

// Clicks in the panel.
function onChecksClick(e) {
  const ch = e.target.closest('[data-chal]');
  if (ch) { e.preventDefault(); e.stopPropagation(); challengeClick(ch); return; } // REV-418
  const t = e.target.closest('[data-chk-go],[data-chk-ack],[data-chk-save],[data-chk-cancel],[data-chk-reopen],[data-chk-close]');
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const d = t.dataset, byId = (id) => checks.list.find((w) => w.id === id);
  if (d.chkClose != null) { toggleChecksPanel(false); state.canvas.focus(); return; }
  if (d.chkGo) { const w = byId(d.chkGo); if (w) { checks.cur = w.id; rerenderChecks(); focusWarning(w); } return; }
  if (d.chkAck) { checks.ackFor = d.chkAck; rerenderChecks(); return; }
  if (d.chkCancel != null) { checks.ackFor = null; rerenderChecks(); return; }
  if (d.chkSave) {
    const inp = document.querySelector(`[data-chk-note="${CSS.escape(d.chkSave)}"]`);
    checks.ackFor = null;
    chkAck(d.chkSave, inp?.value || '');
    return;
  }
  if (d.chkReopen) { chkUnack(d.chkReopen); }
}
function onChecksKey(e) {
  const inp = e.target.closest?.('[data-chk-note]');
  if (!inp) return;
  e.stopPropagation();
  if (e.key === 'Enter') { e.preventDefault(); const id = inp.dataset.chkNote; checks.ackFor = null; chkAck(id, inp.value); }
  else if (e.key === 'Escape') { e.preventDefault(); checks.ackFor = null; rerenderChecks(); }
}

// ---------- canvas marks ----------
// A dot half a square up and out from each pin with an open warning or alert, in its level's color (red over
// amber where both meet), at the middle of a wire whose check names no pin, or at the top corner of
// a part whose check names neither (an overlap). Connection marks stay as they are; this sits beside
// them. Each dot is a button (REV-312): a click opens Checks and frames what it's about.
const CHK_MARK = { warning: '#d93a2b', alert: '#e0a100' };
const CHK_R = 5, CHK_OFF = 0.5; // dot radius (world px) and its offset from what it marks (squares)
function drawCheckMarks() {
  checks.marks = [];
  if (!checks.open.length) return;
  const cv = state.canvas, ctx = cv.getContext('2d'), dpr = window.devicePixelRatio || 1, v = state.view;
  ctx.save();
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.px, dpr * v.py);
  const seen = new Map();
  const dot = (x, y, w) => {
    const k = `${Math.round(x)},${Math.round(y)}`;
    if (seen.has(k)) { seen.get(k).ws.push(w); return; }
    const m = { x, y, ws: [w] };
    seen.set(k, m); checks.marks.push(m);
    ctx.beginPath(); ctx.arc(x, y, CHK_R, 0, Math.PI * 2);
    ctx.fillStyle = CHK_MARK[w.severity]; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
  };
  // warnings first, so a spot with both shows red
  for (const lv of ['warning', 'alert']) {
    for (const w of checks.open) {
      if (w.severity !== lv) continue;
      const refs = w.where.refs.filter((r) => !isShieldPin(r));
      // half a square out past the pin's end and half a square up: off the connection mark, the
      // wire and the pin's name, in the gap between rows (REV-331)
      for (const r of refs) {
        const p = pinWorld(r); if (!p) continue;
        const o = pinOutward(r), dx = o && o.D.x ? Math.sign(o.D.x) : 1;
        dot((p.x + dx * CHK_OFF) * G, (p.y - CHK_OFF) * G, w);
      }
      if (refs.length) continue;
      let any = false;
      for (const id of w.where.wires) {
        const wr = getWire(id), P = wr ? wirePath(wr) : [];
        if (P.length < 2) continue;
        const i = Math.floor((P.length - 1) / 2), a = P[i], b = P[i + 1];
        dot(((a.x + b.x) / 2) * G, ((a.y + b.y) / 2 - CHK_OFF) * G, w); any = true;
      }
      const c = !any && w.where.comp != null ? getComp(w.where.comp) : null;
      if (c) { const b = worldBounds(c); dot(b.x1 * G, b.y0 * G, w); }
    }
  }
  ctx.restore();
}
// The check dot under a canvas point (canvas pixels), or null. Its hit area is a little larger than
// the dot, and at least 8 px round when zoomed out, but never reaches the connection mark it sits
// beside (REV-331).
function checkMarkAt(sx, sy) {
  const v = state.view, r = Math.max((CHK_R + 2) * v.zoom, Math.min(8, 9 * v.zoom));
  for (const m of checks.marks || []) if (Math.hypot(m.x * v.zoom + v.px - sx, m.y * v.zoom + v.py - sy) <= r) return m;
  return null;
}
// A click on a check dot: Checks opens on that check, and the view frames it (REV-312).
function checkMarkClick(sx, sy) {
  const m = checkMarkAt(sx, sy);
  if (!m) return false;
  const w = m.ws[0];
  checks.cur = w.id;
  if (checks.folded[w.severity]) checks.folded[w.severity] = false;
  toggleChecksPanel(true);
  focusWarning(w);
  requestAnimationFrame(() => document.querySelector(`#checks-panel [data-chk-go="${CSS.escape(w.id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  return true;
}

// ---------- start ----------
function initChecks() {
  const help = document.getElementById('btn-help');
  if (help && !document.getElementById('btn-checks')) {
    const b = document.createElement('button');
    b.id = 'btn-checks';
    b.innerHTML = 'Checks <span class="chk-badge">0</span>';
    b.onclick = () => toggleChecksPanel();
    help.before(b);
  }
  if (!document.getElementById('checks-panel')) {
    const p = document.createElement('section');
    p.id = 'checks-panel';
    p.hidden = true;
    p.setAttribute('aria-label', 'Checks');
    document.getElementById('stage').appendChild(p);
    p.addEventListener('click', onChecksClick);
    p.addEventListener('keydown', onChecksKey);
    p.addEventListener('toggle', (e) => {
      if (e.target.matches('details.chk-sec')) checks.folded[e.target.dataset.chkLevel] = !e.target.open;
      else if (e.target.matches('details.chk-acked')) checks.showAcked = e.target.open;
    }, true);
  }
  const prev = state.afterRender;
  state.afterRender = () => { prev && prev(); drawCheckMarks(); };
  subscribe(scheduleChecks);
  // X opens and closes the panel (REV-308; no part's key sequence uses X)
  window.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
    if (!document.getElementById('help')?.hidden || (typeof tplUI !== 'undefined' && tplUI.open)) return;
    if (e.key.toLowerCase() === 'x' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      toggleChecksPanel();
      if (!checks.panel) state.canvas.focus();
    }
  }, true);
  recomputeChecks();
  refreshChecksUI();
}
initChecks();
