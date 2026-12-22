// Challenges (REV-418): short hands-on drawings from the menu. Each is a file in resources/challenges
// holding a drawing (its given parts locked) and a few goals. A goal names a test below and what it
// tests; the tests only read the drawing, never drive the app, so a challenge doesn't break when the
// app's buttons move. The goals show in a Goals tab of the Checks panel and tick themselves off; each
// has a hint behind a button. Progress is kept in this browser.
const CHAL_DIR = 'resources/challenges/';
const CHAL_KEY = 'wireable.challenges';
const chal = { list: null, cur: null, done: [], shown: new Set(), tab: 'goals', given: new Set(), queued: false };

async function loadChallengeList() {
  if (chal.list) return chal.list;
  try { chal.list = (await fetchJson(`${CHAL_DIR}index.json`)).challenges || []; } catch { chal.list = []; }
  return chal.list;
}
const chalProgress = () => { try { return JSON.parse(localStorage.getItem(CHAL_KEY)) || {}; } catch { return {}; } };
const chalSolved = (id) => !!chalProgress()[id]?.solved;
function chalMarkSolved(id) {
  const p = chalProgress();
  p[id] = { ...p[id], solved: true, at: Date.now() };
  try { localStorage.setItem(CHAL_KEY, JSON.stringify(p)); } catch { /* private window: progress isn't kept */ }
}

// ---------- goal tests ----------
// What a goal names: a pin, as ["BATTERY", "1"] (a part by its label: the given parts are locked, so
// their labels stay put); a part, as { part: "LAMP" }; or any part of a kind, as { kind: "ground" }.
const chalComp = (label) => state.doc.comps.find((x) => (x.label || '').trim() === label);
const chalNetOf = (N, r) => { const c = chalComp(r[0]); return c ? N.netOf({ c: c.id, p: String(r[1]) }) : null; };
// a net's [part, pin] pairs
const chalPins = (net) => [...net.keys].map((k) => { const i = k.indexOf(':'); return [getComp(Number(k.slice(0, i))), k.slice(i + 1)]; }).filter(([c]) => c);
const chalIs = (spec, c) => (spec.kind ? kindOf(c) === spec.kind : (c.label || '').trim() === spec.part);
// whether a net reaches what `spec` names
const chalReaches = (N, net, spec) => (Array.isArray(spec) ? net === chalNetOf(N, spec) : chalPins(net).some(([c]) => chalIs(spec, c)));
const CHAL_TESTS = {
  // a pin wired (through any wires, splices and terminals) to a pin, a part, or a part of a kind
  link: (g, N) => { const a = chalNetOf(N, g.from); return !!a && chalReaches(N, a, g.to); },
  // a pin wired through a part (a lamp, a breaker, a switch) to what `to` names: one of the part's
  // pins on the near side, another on the far side
  via: (g, N) => {
    const a = chalNetOf(N, g.from);
    if (!a) return false;
    return chalPins(a).some(([c, p]) => chalIs(g.through, c) && symbolFor(c).pins.some((q) => {
      const b = q.id !== p && N.netOf({ c: c.id, p: q.id });
      return b && b !== a && chalReaches(N, b, g.to);
    }));
  },
  // a part of a kind with this rating
  rating: (g) => state.doc.comps.some((c) => kindOf(c) === g.kind && Number(c.rating) === g.value),
  // a part of a kind whose label says this
  labelled: (g) => state.doc.comps.some((c) => kindOf(c) === g.kind && (c.label || '').toLowerCase().includes(g.text.toLowerCase())),
  // every wire runs square and clear of the parts
  square: () => state.doc.wires.length > 0 && [...routeInfo().values()].every((r) => r.square && !r.crosses),
  // a wire on this pin's circuit has a label
  wireLabel: (g, N) => !!chalNetOf(N, g.from)?.wires.some((w) => (w.label || '').trim()),
  // no open warnings in Checks
  noWarnings: () => !checks.open.some((w) => w.severity === 'warning'),
};
function chalEvaluate() {
  chal.queued = false;
  const c = chal.cur;
  if (!c) return;
  const N = buildNets(state.doc);
  const done = c.goals.map((g) => { try { return !!CHAL_TESTS[g.test.t]?.(g.test, N); } catch { return false; } });
  if (done.join() === chal.done.join()) return;
  const was = chal.done.every(Boolean) && chal.done.length;
  chal.done = done;
  if (done.every(Boolean) && !was) {
    chalMarkSolved(c.id);
    if (typeof notify === 'function') notify(`Challenge solved: ${c.title}`);
  }
  if (typeof rerenderChecks === 'function') rerenderChecks();
}
const chalQueue = () => { if (chal.cur && !chal.queued) { chal.queued = true; setTimeout(chalEvaluate, 0); } };

// ---------- opening and leaving ----------
async function openChallenge(meta) {
  if (!(await okToDiscard())) return;
  let data;
  try { data = await fetchJson(CHAL_DIR + meta.file); } catch (err) { prjAlert(`Could not open the challenge: ${err.message}`); return; }
  const n = (chal.list || []).indexOf(meta) + 1;
  openDocument(data.doc, `Challenge ${n}: ${data.title}`); // leaves any challenge open before (challengeBeforeLoad)
  chal.cur = { id: meta.id, n, meta, title: data.title, blurb: data.blurb || '', goals: data.goals || [] };
  chal.given = new Set(state.doc.comps.filter(isLocked).map((c) => c.id));
  chal.done = []; chal.shown = new Set(); chal.tab = 'goals';
  chalEvaluate();
  toggleChecksPanel(true);
}
// Any other drawing opening ends the challenge (loadDoc calls this).
function challengeBeforeLoad() {
  const was = !!chal.cur;
  chal.cur = null; chal.given = new Set(); chal.done = [];
  if (was) setTimeout(() => rerenderChecks(), 0); // the panel loses its Goals tab
}
// The challenge's own parts stay locked: Ctrl+L can't unlock them.
const chalKeepsLocked = (c) => !!chal.cur && chal.given.has(c?.id);

// ---------- the Goals tab of Checks ----------
// The tabs that take the place of the Checks panel's title while a challenge is open, or ''.
function challengeTabs() {
  if (!chal.cur) return '';
  const left = chal.done.filter((d) => !d).length;
  return `<div class="tp-tabs chal-tabs" role="tablist"><button data-chal="tab" data-v="goals" role="tab" class="${chal.tab === 'goals' ? 'on' : ''}">Goals${left ? ` (${left})` : ' ✓'}</button><button data-chal="tab" data-v="checks" role="tab" class="${chal.tab === 'checks' ? 'on' : ''}">Checks</button></div>`;
}
const chalShowsGoals = () => !!chal.cur && chal.tab === 'goals';
function challengeGoalsHtml() {
  const c = chal.cur, n = c.goals.length, k = chal.done.filter(Boolean).length, solved = n && k === n;
  const next = (chal.list || [])[c.n];
  const goals = c.goals.map((g, i) => `<li class="chal-goal${chal.done[i] ? ' done' : ''}">
      <span class="chal-tick" aria-label="${chal.done[i] ? 'Done' : 'Not done yet'}"></span>
      <div class="chal-text">${hintHtml(g.text)}${g.hint && !chal.done[i] ? (chal.shown.has(i) ? `<p class="chal-hint">${hintHtml(g.hint)}</p>` : `<button class="chal-hint-btn" data-chal="hint" data-i="${i}">Hint</button>`) : ''}</div>
    </li>`).join('');
  return `<div class="chk-body chal-body">
    <p class="chal-kicker">Challenge ${c.n}</p><h3 class="chal-title">${esc(c.title)}</h3>
    ${c.blurb ? `<p class="chal-blurb">${hintHtml(c.blurb)}</p>` : ''}
    <div class="chal-meter" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${k}"><span style="width:${n ? (100 * k) / n : 0}%"></span></div>
    <p class="chal-count">${k} of ${n} goals</p>
    <ol class="chal-goals">${goals}</ol>
    ${solved ? `<div class="chal-solved"><b>Solved.</b>${next ? ` <button class="chal-next" data-chal="next">Next: ${esc(next.title)}</button>` : ' That was the last one.'}</div>` : ''}
    <div class="chal-foot"><button data-chal="restart">Start over</button></div>
  </div>`;
}
function challengeClick(el) {
  const a = el.dataset.chal;
  if (a === 'tab') chal.tab = el.dataset.v;
  else if (a === 'hint') chal.shown.add(Number(el.dataset.i));
  else if (a === 'next') { const m = chal.list[chal.cur.n]; if (m) openChallenge(m); return; }
  else if (a === 'restart') { openChallenge(chal.cur.meta); return; }
  rerenderChecks();
}

// ---------- the menu's list ----------
function bindChallenges() {
  bindListFlyout({
    btn: $('#btn-challenges'), id: 'chal-menu', load: loadChallengeList, pick: openChallenge,
    head: (list) => { const k = list.filter((d) => chalSolved(d.id)).length; return `<div class="chal-progress"><span>${k} of ${list.length} solved</span><div class="chal-meter"><span style="width:${(100 * k) / list.length}%"></span></div></div>`; },
    row: (d, i) => `<b><span class="chal-no${chalSolved(d.id) ? ' done' : ''}">${chalSolved(d.id) ? '✓' : i + 1}</span>${esc(d.title)}</b><span>${esc(d.blurb || '')}</span>`,
    empty: 'Challenges load when the app is served (e.g. from GitHub Pages).',
  });
}
function initChallenges() {
  bindChallenges();
  subscribe(chalQueue);
}
initChallenges();
