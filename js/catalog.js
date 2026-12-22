// Hotkey grammar. A component is identified by the key sequence that inserts it
// (e.g. "S22" = DPDT switch). Files store the sequence; everything else derives from it.

const SEQS = new Map();
function def(seq, kind, params, name, hint, doc = true) {
  SEQS.set(seq, { seq, kind, params, name, hint, doc });
}

def('R', 'resistor', {}, 'Resistor', 'Resistor');
def('RV', 'resistor', { variable: true }, 'Variable resistor', 'Variable');
def('RP', 'pot', {}, 'Potentiometer', 'Potentiometer');

// F for farad: C is taken by circuit protection.
def('F', 'cap', {}, 'Capacitor', 'Capacitor');
def('FP', 'cap', { polar: true }, 'Polarized capacitor', 'Polarized');

def('L', 'inductor', {}, 'Inductor / coil', 'Inductor');
def('LS', 'solenoid', {}, 'Solenoid', 'Solenoid');

def('D', 'diode', {}, 'Diode', 'Diode');
def('DL', 'diode', { led: true }, 'LED', 'LED');
def('DZ', 'diode', { zener: true }, 'Zener diode', 'Zener');
def('DS', 'diode', { schottky: true }, 'Schottky diode', 'Schottky');

// C = circuit protection
def('C', 'fuse', {}, 'Fuse', 'Protection');
def('CB', 'breaker', {}, 'Circuit breaker', 'Breaker');
def('CP', 'breaker', { pull: true }, 'Pull-type circuit breaker', 'Pullable breaker');
def('CL', 'fuselink', {}, 'Fusible link', 'Fusible link');
def('CI', 'limiter', {}, 'Current limiter', 'Current limiter');

const poleName = (p) => (p === 1 ? 'SP' : p === 2 ? 'DP' : `${p}P`);
const throwName = (t) => (t === 1 ? 'ST' : t === 2 ? 'DT' : `${t}T`);
const polesHint = (p) => `${p} pole${p > 1 ? 's' : ''}`;
// A switch family (REV-425, REV-426): its letters, then 1–4 for the poles. Its flavors (D double
// throw, C normally closed) are ordinary options of the first step, each with its own 1–4 poles:
// S, S2, SD, SD3, SM, SMC2, SMD4…
function poleFamily(pre, kind, flavors, name, help) {
  for (const [f, fp, hint] of flavors) {
    const t = fp.t || 1;
    def(`${pre}${f}`, kind, fp, name(t, 1, fp.nc), hint, !f);
    for (const p of [1, 2, 3, 4]) def(`${pre}${f}${p}`, kind, p > 1 ? { ...fp, p } : fp, name(t, p, fp.nc), polesHint(p), !f && p === 2);
  }
  Object.assign(SEQS.get(`${pre}2`), help);
}
const DOUBLE_THROW = ['D', { t: 2 }, 'Double throw'];
poleFamily('S', 'switch', [['', {}, 'Switch'], DOUBLE_THROW], (t, p) => `${poleName(p)}${throwName(t)} switch`,
  { helpKeys: ['S', '1–4'], helpName: 'Switch, 1–4 poles (S D: double throw)' });
// Momentary (push button) switches (REV-423): single throw is normally open, or normally closed
// (C); a double throw one (D) has both contacts, each with its own pair of points (REV-429).
const pushName = (t, p, nc) => `Push button, ${poleName(p)}${throwName(t)}${t === 1 ? (nc ? ', normally closed' : ', normally open') : ''}`;
poleFamily('SM', 'push', [['', {}, 'Momentary'], DOUBLE_THROW, ['C', { nc: true }, 'Normally closed']], pushName,
  { helpKeys: ['S', 'M', '1–4'], helpName: 'Push button, 1–4 poles (S M D: double throw, S M C: normally closed)' });
// Switches with more throws (REV-428): their letters, then the poles (1–4), then the throws. A
// rotary switch's poles are its layers and its throws its positions (2–9); a slide switch's
// throws are 2–6. Each step's default places the same as the step before it.
function throwFamily(pre, kind, word, hint, dt, maxT) {
  const name = (p, t) => `${word} switch, ${poleName(p)}${throwName(t)}`;
  def(pre, kind, { n: dt, layers: 1 }, name(1, dt), hint);
  for (let p = 1; p <= 4; p++) {
    def(`${pre}${p}`, kind, { n: dt, layers: p }, name(p, dt), polesHint(p), p === 2);
    for (let t = 2; t <= maxT; t++) def(`${pre}${p}${t}`, kind, { n: t, layers: p }, name(p, t), `${t} throws`, p === 2 && t === 3);
  }
  Object.assign(SEQS.get(`${pre}2`), { helpKeys: [...pre, '1–4'], helpName: `${word} switch, 1–4 poles` });
  Object.assign(SEQS.get(`${pre}23`), { helpKeys: [...pre, 'p', `2–${maxT}`], helpName: `${word} switch, then 2–${maxT} throws` });
}
throwFamily('SR', 'rotary', 'Rotary', 'Rotary', 4, 9);
throwFamily('SS', 'slide', 'Slide', 'Slide', 2, 6);

// P = power sources
def('P', 'source', { type: 'dc' }, 'DC power source', 'Power');
def('PA', 'source', { type: 'ac' }, 'AC power source', 'AC source');
def('PB', 'battery', { n: 1 }, 'Battery, 1 cell', 'Battery');
for (let n = 1; n <= 9; n++) def(`PB${n}`, 'battery', { n }, `Battery, ${n} cell${n > 1 ? 's' : ''}`, `${n} cell${n > 1 ? 's' : ''}`, n === 2);
Object.assign(SEQS.get('PB2'), { helpKeys: ['P', 'B', '2–9'], helpName: 'Battery, 2–9 cells' });
def('PI', 'source', { type: 'current' }, 'Current source', 'Current source');

def('K', 'relay', { n: 5 }, 'Relay, 5-pin SPDT', 'Relay');
def('K5', 'relay', { n: 5 }, 'Relay, 5-pin SPDT', '5-pin', false);
def('K4', 'relay', { n: 4 }, 'Relay, 4-pin SPST', '4-pin');

def('G', 'ground', {}, 'Ground', 'Ground');
def('GC', 'ground', { chassis: true }, 'Chassis ground', 'Chassis');

def('H', 'lamp', {}, 'Lamp', 'Lamp');
// the digit is the filament count: a dual filament lamp (e.g. a 1157 stop/tail bulb) numbers its inputs
def('H1', 'lamp', {}, 'Lamp', 'Single filament', false);
def('H2', 'lamp', { n: 2 }, 'Lamp, dual filament', 'Dual filament');
def('HT', 'pttlamp', {}, 'Push to test lamp', 'Push to test');
def('HB', 'buzzer', {}, 'Buzzer', 'Buzzer');
def('HS', 'horn', {}, 'Horn / speaker', 'Horn');
// HP = temperature probes (REV-330): a resistive one (an RTD or thermistor sensing element), or a
// thermocouple (T), whose two leads are its + and − alloys
def('HP', 'probe', {}, 'Temperature probe, resistive', 'Temp probe');
def('HPR', 'probe', {}, 'Temperature probe, resistive', 'Resistive', false);
def('HPT', 'probe', { tc: true }, 'Temperature probe, thermocouple', 'Thermocouple');
// J = connectors (J for jack, the usual reference designator). J on its own is a plug and
// receptacle pair (REV-226, js/mates.js): an LRU-like box of pins, its type from a list of common
// pairs. JA = audio jacks, the digit is the conductor count.
def('J', 'box', { mate: true }, 'Connector, plug and jack', 'Connector');
def('JA', 'jack', { n: 3 }, 'Audio jack, TRS', 'Audio jack');
def('JA2', 'jack', { n: 2 }, 'Audio jack, mono (TS)', 'Mono TS');
def('JA3', 'jack', { n: 3 }, 'Audio jack, TRS', 'TRS', false);
def('JA4', 'jack', { n: 4 }, 'Audio jack, TRRS', 'TRRS');
// M = motors and generators
def('M', 'motor', {}, 'Motor', 'Motor');
def('MB', 'motor', { brushed: true }, 'Brushed DC motor', 'Brushed');
def('MG', 'source', { type: 'gen' }, 'Generator', 'Generator');
def('MGA', 'source', { type: 'alt' }, 'Alternator (schematic)', 'Alternator');
// Rear-view alternators: terminal studs laid out around the case.
def('MG3', 'altrear', { type: 3 }, 'Alternator, 3-wire (Chrysler style)', '3-wire');
def('MG6', 'altrear', { type: 6 }, 'Alternator, 6-diode', '6-diode');
def('MG9', 'altrear', { type: 9 }, 'Alternator, 9-diode', '9-diode');
// Splices aren't placed by hand: wiring onto a wire makes one. 'N' stays defined because every
// splice and loose wire end is stored as one.
def('N', 'node', {}, 'Splice', 'Splice', false);
const NOT_PLACEABLE = new Set(['N']);
// T = terminal: a labelled anchor for a wire leaving the drawing (a bus, stud or external
// reference). A digit makes a terminal strip with that many poles.
def('T', 'terminal', {}, 'Terminal', 'Terminal');
for (let n = 2; n <= 9; n++) def(`T${n}`, 'tstrip', { n }, `Terminal strip, ${n} poles`, `${n} poles`, n === 2);
// TB = terminal block: two connection points per pole (a wire in, a wire out); a digit sets the poles
def('TB', 'tblock', { n: 2 }, 'Terminal block, 2 poles', 'Block');
for (let n = 2; n <= 9; n++) def(`TB${n}`, 'tblock', { n }, `Terminal block, ${n} poles`, `${n} poles`, n === 2);
Object.assign(SEQS.get('T2'), { helpKeys: ['T', '2–9'], helpName: 'Terminal strip, 2–9 poles' });
Object.assign(SEQS.get('TB2'), { helpKeys: ['T', 'B', '2–9'], helpName: 'Terminal block, 2–9 poles' });
// B = LRUs. The B key itself opens the template search (a templated LRU); a second B straight away
// picks up this plain black box, to build an LRU from scratch (see pressSeqKey).
def('B', 'box', {}, 'Black box (LRU)', 'Black box');
Object.assign(SEQS.get('B'), { helpKeys: ['B'], helpName: 'Black box (LRU), plain: build it from scratch (B B: from a template)' });

// A = a free text label (annotation, REV-105): a part with no connection points
def('A', 'text', {}, 'Text label', 'Text');
// A N = a notes block (REV-148, plans/design/lru.md part 17); its flags (A~) are placed from the
// block, never typed
def('AN', 'notes', {}, 'Notes block', 'Notes');
def('A~', 'flag', {}, 'Note flag', 'Flag', false);
SEQS.get('A~').hidden = true;

const resolveSeq = (seq) => SEQS.get(seq) || null;

// Keys that would extend the current sequence, for the HUD.
function nextOptions(seq) {
  const out = [];
  for (const [k, v] of SEQS) {
    if (k.length === seq.length + 1 && k.startsWith(seq) && !v.hidden) out.push({ key: k.slice(-1), hint: v.hint });
  }
  return out;
}

// Families grouped for the toolbar and the idle hotkey bar. `name` is the short caption under the key.
const FAMILY_GROUPS = [
  [{ key: 'P', name: 'Power', title: 'Power sources' }, { key: 'C', name: 'Protection', title: 'Circuit protection' }, { key: 'G', name: 'Ground', title: 'Ground' }],
  [{ key: 'S', name: 'Switch', title: 'Switches' }, { key: 'K', name: 'Relay', title: 'Relays' }],
  [{ key: 'H', name: 'Indicator', title: 'Indicators & probes' }, { key: 'M', name: 'Motor', title: 'Motors & generators' }],
  [{ key: 'R', name: 'Resistor', title: 'Resistors' }, { key: 'F', name: 'Capacitor', title: 'Capacitors' }, { key: 'L', name: 'Inductor', title: 'Inductor / solenoid' }, { key: 'D', name: 'Diode', title: 'Diodes' }],
  // where wiring ends or joins (REV-250): LRUs, connectors and terminals together
  [{ key: 'B', name: 'LRU', title: 'LRU: a plain black box (B B: search the templates)' }, { key: 'J', name: 'Connector', title: 'Connector: plug and jack (J A: audio jacks)' }, { key: 'T', name: 'Terminal', title: 'Terminal (digit: terminal strip)' }],
  [{ key: 'A', name: 'Text', title: 'Text label (A N: notes)' }],
];

// Documents saved before the key remap (version 1) used other sequences.
const V1_SEQS = { F: 'C', FB: 'CB', FBP: 'CP', C: 'F', CP: 'FP', P: 'PB' };
function migrateSeq(seq, version) {
  if (version < 2) {
    if (V1_SEQS[seq]) seq = V1_SEQS[seq];
    else if (/^P\d$/.test(seq)) seq = `PB${seq.slice(1)}`;
  }
  // version 2 -> 3: generators and alternators moved from power (PG...) to motors (MG...), and
  // audio jacks (A, A2...) became connectors (JA, JA2...)
  if (version < 3) {
    if (/^PG/.test(seq)) seq = `MG${seq.slice(2)}`;
    else if (/^A\d?$/.test(seq)) seq = `JA${seq.slice(1)}`;
  }
  // version 5 -> 6: J on its own was a TRS audio jack; it's now the plug and receptacle (REV-226)
  if (version < 6 && seq === 'J') seq = 'JA3';
  // version 8 -> 9: push buttons were SM, then the throw (1 or 2), then the poles; the throw is now
  // the D option and the poles follow SM directly (REV-423)
  if (version < 9) {
    const m = /^SM(C?)([12])?([1-4])?$/.exec(seq);
    if (m) { const p = Number(m[3] || 1); seq = `SM${m[2] === '2' ? 'D' : m[1]}${p > 1 ? p : ''}`; }
  }
  // version 9 -> 10: switches were S, then the throw (1 or 2), then the poles; the throw is now the
  // D option and the poles follow S directly, as on the push buttons (REV-425)
  if (version < 10) {
    const m = /^S([12])?([1-4])?$/.exec(seq);
    if (m) { const p = Number(m[2] || 1); seq = `S${m[1] === '2' ? 'D' : ''}${p > 1 ? p : ''}`; }
  }
  // version 10 -> 11: rotary switches were SR, then the positions, then the layers; now the poles
  // (its layers) come first, then the throws (its positions), as on the slide switch (REV-428)
  if (version < 11) {
    const m = /^SR([2-9])([1-4])?$/.exec(seq);
    if (m) seq = `SR${m[2] || 1}${m[1]}`;
  }
  return seq;
}

function helpEntries() {
  const groups = new Map();
  for (const v of SEQS.values()) {
    if (!v.doc) continue;
    const f = v.seq[0];
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(v);
  }
  return groups;
}
