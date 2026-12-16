// Spacer (slot array) move tests, REV-320. Run in the app's page (served from the repo):
//   (0, eval)(await (await fetch('/tests/slot-moves.js', { cache: 'reload' })).text()); await runSlotTests()
// It opens a fresh drawing with linked LRUs from the repo's templates and returns
// { pass, fail, results }. Each result is [name, ok, detail].
async function runSlotTests() {
  if (typeof prj !== 'undefined' && prj.current) await closeProject();
  loadDoc(newDoc(), 'slot-tests');
  await loadRepoTemplates();
  const make = async (path, x) => {
    const t = await getTemplate(tplState.repo.find((e) => e.path.includes(path)));
    const c = boxFromTemplate(t, 'repo', x, 10);
    touch();
    const base = JSON.stringify({ pins: c.pins, conns: c.conns, groups: c.groups, hiddenPins: c.hiddenPins || null });
    const H = {
      c,
      reset() {
        const b = JSON.parse(base);
        c.pins = b.pins; c.conns = b.conns; c.groups = b.groups;
        if (b.hiddenPins) c.hiddenPins = b.hiddenPins; else delete c.hiddenPins;
        delete c.slots; delete c.gaps;
        touch();
      },
      rows: () => boxLayout(c).rows,
      G: (n) => c.groups.find((g) => g.name === n),
      // a group's pins on a side, shown ones only, top to bottom
      gp(n, side = 'L') {
        const r = H.rows();
        return c.pins.filter((p) => p.group === H.G(n)?.id && p.side === side && r.has(p.id)).sort((a, b) => r.get(a.id) - r.get(b.id)).map((p) => p.id);
      },
      subPins(g, s, side) {
        const gg = H.G(g), sid = gg.subs.find((x) => x.name === s).id, r = H.rows();
        return c.pins.filter((p) => p.sub === sid && (!side || p.side === side) && r.has(p.id)).sort((a, b) => r.get(a.id) - r.get(b.id)).map((p) => p.id);
      },
      // the arrow keys on a pick, as the canvas does it; true if the box changed
      arrow(ids, key, mods = {}) {
        selectOnly({ t: 'comp', id: c.id }); state.pick = null; pickPins(c, ids);
        const before = H.sig();
        arrowPins(key, !!mods.ctrl, !!mods.shift);
        return before !== H.sig();
      },
      sig: () => JSON.stringify([orderKey(c.pins), [...H.rows()].sort()]),
      top: (n, side = 'L') => boxLayout(c).tops.get(blockKey('group', H.G(n).id, side)),
      row: (id) => H.rows().get(id),
    };
    return H;
  };
  const results = [];
  const t = (name, fn) => { try { const r = fn(); results.push([name, r === true, r === true ? '' : JSON.stringify(r)]); } catch (e) { results.push([name, false, e.message]); } };
  const D = 'ArrowDown', U = 'ArrowUp';
  const A = await make('gns-430w', 10), X = await make('system-55x-programmer', 90);

  t('pin down and back up', () => {
    A.reset(); const ann = A.gp('Annunciators'), r0 = A.row(ann[3]);
    const ok = [A.arrow([ann[3]], D), A.arrow([ann[3]], D), A.arrow([ann[3]], U), A.arrow([ann[3]], U)];
    return ok.every(Boolean) && A.row(ann[3]) === r0 || { ok, r: A.row(ann[3]), r0 };
  });
  t('up with no blank row above is refused', () => { A.reset(); const ann = A.gp('Annunciators'); return A.arrow([ann[0]], U) === false; });
  t('a group pushed down, its top pin grows it back up', () => {
    A.reset(); const ann = A.gp('Annunciators'), t0 = A.top('Annunciators');
    A.arrow(ann, D); A.arrow(ann, D);
    const ok = [A.arrow([ann[0]], U), A.arrow([ann[0]], U)];
    return ok.every(Boolean) && A.row(ann[0]) === A.row(ann[1]) - 3 && A.top('Annunciators') === t0 || { ok, rows: ann.slice(0, 3).map(A.row), top: A.top('Annunciators'), t0 };
  });
  t('the second pin pushes the first up into the space', () => {
    A.reset(); const ann = A.gp('Annunciators');
    A.arrow(ann, D); A.arrow(ann, D);
    const r1 = A.row(ann[1]);
    return A.arrow([ann[1]], U) && A.row(ann[1]) === r1 - 1 && A.row(ann[0]) === r1 - 2 || ann.slice(0, 3).map(A.row);
  });
  t('a sub-group at the top of its group grows it up', () => {
    A.reset(); const mi = A.gp('Main indicator'), dev = A.subPins('Main indicator', 'Deviation', 'L');
    A.arrow(mi, D); A.arrow(mi, D);
    return A.arrow(dev, U) && A.arrow(dev, U) || 'refused';
  });
  t('hiding a pin keeps the blank rows above it', () => {
    A.reset(); const ann = A.gp('Annunciators');
    A.arrow([ann[5]], D); A.arrow([ann[5]], D);
    const r6 = A.row(ann[6]);
    hidePins(A.c, [ann[5]]); touch();
    const hid = A.row(ann[6]);
    showPins(A.c, [ann[5]]); touch();
    return hid === r6 - 1 && A.row(ann[6]) === r6 || { r6, hid, back: A.row(ann[6]) };
  });
  t('a hidden pin rides with the pin above it', () => {
    A.reset(); const ann = A.gp('Annunciators');
    hidePins(A.c, [ann[3]]); touch();
    const ok = A.arrow([ann[2]], D) && A.arrow([ann[2]], D);
    showPins(A.c, [ann[3]]); touch();
    return ok && A.row(ann[3]) === A.row(ann[2]) + 1 || { ok, r2: A.row(ann[2]), r3: A.row(ann[3]) };
  });
  t('part of a sub-group with another pin moves the whole sub-group', () => {
    A.reset(); const obs = A.subPins('VOR/LOC indicator', 'OBS', 'R');
    const free = A.c.pins.filter((p) => p.group === A.G('VOR/LOC indicator').id && p.side === 'R' && !p.sub && A.rows().has(p.id)).map((p) => p.id);
    const r0 = obs.map(A.row);
    const ok = A.arrow([obs[obs.length - 1], free[0]], D);
    return ok && obs.every((id, i) => A.row(id) === r0[i] + 1) || { ok, r0, r1: obs.map(A.row) };
  });
  t('one pin of a sub-group moves the whole sub-group (REV-321)', () => {
    A.reset(); const obs = A.subPins('VOR/LOC indicator', 'OBS', 'R'), o0 = orderKey(A.c.pins), r0 = obs.map(A.row);
    const ok = A.arrow([obs[0]], D);
    return ok && orderKey(A.c.pins) === o0 && obs.every((id, i) => A.row(id) === r0[i] + 1) || { ok, r0, r1: obs.map(A.row) };
  });
  t('Shift still reorders inside a sub-group', () => {
    A.reset(); const obs = A.subPins('VOR/LOC indicator', 'OBS', 'R'), o0 = orderKey(A.c.pins);
    return A.arrow([obs[0]], D, { shift: true }) && orderKey(A.c.pins) !== o0 || 'did not reorder';
  });
  t('Shift swaps pins across a blank row and keeps it whole', () => {
    A.reset(); const ann = A.gp('Annunciators');
    A.arrow([ann[5]], D); A.arrow([ann[5]], D);
    A.arrow([ann[4]], D, { shift: true });
    const r = [ann[4], ann[5]].map(A.row).sort((a, b) => a - b);
    return r[1] - r[0] === 3 || r;
  });
  t('Shift swaps groups across a blank row and keeps it whole', () => {
    A.reset(); A.arrow(A.gp('Annunciators'), D); A.arrow(A.gp('Annunciators'), D);
    A.arrow(A.gp('Lighting'), D, { shift: true });
    return Object.keys(A.c.slots ? { x: 1 } : {}).length === 1 && A.top('Lighting') - A.top('Annunciators') > 0 || { slots: A.c.slots };
  });
  // going down pushes what's below; coming back up leaves it there, with the blank rows under the
  // part that moved (the user's rule: a part only trades places with blank rows)
  t('a whole group down and back up', () => {
    A.reset(); const g = A.gp('Lighting'), r0 = g.map(A.row), below = A.gp('Annunciators').map(A.row);
    const ok = [A.arrow(g, D), A.arrow(g, D), A.arrow(g, U), A.arrow(g, U)];
    return ok.every(Boolean) && g.every((id, i) => A.row(id) === r0[i]) && A.gp('Annunciators').every((id, i) => A.row(id) === below[i] + 2) || { ok, r0, r: g.map(A.row) };
  });
  t('a whole connector down and back up', () => {
    X.reset(); const p1 = X.c.conns.find((k) => /^P1/.test(k.name));
    const ids = X.c.pins.filter((p) => p.conn === p1.id && X.rows().has(p.id)).map((p) => p.id), r0 = ids.map(X.row);
    const ok = [X.arrow(ids, D), X.arrow(ids, U)];
    return ok.every(Boolean) && ids.every((id, i) => X.row(id) === r0[i]) || ok;
  });
  t('two groups at once', () => {
    X.reset(); const ids = [...X.gp('Glideslope'), ...X.gp('GPSS')], r0 = ids.map(X.row);
    const ok = [X.arrow(ids, D), X.arrow(ids, U), X.arrow(ids, U)];
    return ok[0] && ok[1] && !ok[2] && ids.every((id, i) => X.row(id) === r0[i]) || ok;
  });
  t('two pins in different groups', () => {
    X.reset(); const ids = [X.gp('Glideslope')[1], X.gp('GPSS')[1]], r0 = ids.map(X.row);
    const ok = [X.arrow(ids, D), X.arrow(ids, U)];
    return ok.every(Boolean) && ids.every((id, i) => X.row(id) === r0[i]) || ok;
  });
  t('reset layout clears blank rows', () => {
    X.reset(); X.arrow(X.gp('GPSS'), D); const had = !!X.c.slots;
    resetLayout(X.c); touch();
    return had && !X.c.slots || { had, now: !!X.c.slots };
  });
  // random plain moves never reorder, never split a sub-group, and every pin keeps a row in order
  t('random plain moves keep order and sub-groups whole', () => {
    let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (const H of [A, X]) {
      H.reset();
      for (let i = 0; i < 150; i++) {
        const shown = H.c.pins.filter((p) => H.rows().has(p.id));
        const k = 1 + rnd(3), ids = [];
        for (let j = 0; j < k; j++) ids.push(shown[rnd(shown.length)].id);
        // a pick on both sides moves only the first pin's side (REV-179)
        const side0 = H.c.pins.find((p) => p.id === ids[0]).side;
        ids.splice(0, ids.length, ...ids.filter((id) => H.c.pins.find((p) => p.id === id).side === side0));
        const o0 = orderKey(H.c.pins);
        H.arrow([...new Set(ids)], rnd(2) ? D : U);
        if (orderKey(H.c.pins) !== o0) return `reordered at step ${i}`;
        for (const side of ['L', 'R']) {
          const sl = slotsOf(H.c, side);
          for (let j = 1; j < sl.length - 1; j++) {
            if (sl[j] !== SPACE) continue;
            const a = sl.slice(0, j).reverse().find((x) => x !== SPACE), b = sl.slice(j).find((x) => x !== SPACE);
            const sa = a && a[0] === 'p' ? a.split('|')[2] : '', sb = b && b[0] === 'p' ? b.split('|')[2] : '';
            if (sa && sa === sb) return `blank row inside a sub-group at step ${i}`;
          }
          const rs = sidePins(H.c, side).map((p) => H.rows().get(p.id)).filter((r) => r != null);
          if (rs.some((r, j) => j && r <= rs[j - 1])) return `rows out of order at step ${i}`;
        }
      }
    }
    return true;
  });
  const pass = results.filter((r) => r[1]).length;
  return { pass, fail: results.length - pass, results: results.filter((r) => !r[1]).concat(results.filter((r) => r[1]).map((r) => [r[0], true])) };
}
