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
def('S', 'switch', { t: 1, p: 1 }, 'SPST switch', 'Switch');
def('S1', 'switch', { t: 1, p: 1 }, 'SPST switch', 'Single throw', false);
def('S2', 'switch', { t: 2, p: 1 }, 'SPDT switch', 'Double throw');
for (const t of [1, 2]) {
  for (const p of [1, 2, 3, 4]) {
    def(`S${t}${p}`, 'switch', { t, p }, `${poleName(p)}${t === 1 ? 'ST' : 'DT'} switch`, `${p} pole${p > 1 ? 's' : ''}`, p > 1);
  }
}
// Rotary: SR, then the position count (2–9), then the layer count (1–4).
const rotaryName = (n, l) => `Rotary switch, ${n} positions${l > 1 ? `, ${l} layers` : ''}`;
def('SR', 'rotary', { n: 4, layers: 1 }, rotaryName(4, 1), 'Rotary');
for (let n = 2; n <= 9; n++) {
  def(`SR${n}`, 'rotary', { n, layers: 1 }, rotaryName(n, 1), `${n} positions`, n === 2);
  for (let l = 1; l <= 4; l++) def(`SR${n}${l}`, 'rotary', { n, layers: l }, rotaryName(n, l), `${l} layer${l > 1 ? 's' : ''}`, n === 2 && l === 2);
}
Object.assign(SEQS.get('SR2'), { helpKeys: ['S', 'R', '2–9'], helpName: 'Rotary switch, 2–9 positions' });
Object.assign(SEQS.get('SR22'), { helpKeys: ['S', 'R', 'n', '1–4'], helpName: 'Rotary switch, 1–4 layers' });
// Momentary (push button) switches take the switch family's throws and poles (REV-47): SM, then the
// throw (1 single, 2 double), then the poles (1–4). A single throw contact is normally open, or
// normally closed (SMC…), picked with the Normally closed toggle in the bar rather than its own
// chip (C still types it). A double throw one has both contacts, like the push to test lamp's.
const pushName = (t, p, nc) => `Push button, ${poleName(p)}${t === 1 ? 'ST' : 'DT'}${t === 1 ? (nc ? ', normally closed' : ', normally open') : ''}`;
def('SM', 'push', {}, 'Push button, normally open', 'Momentary');
def('SM1', 'push', {}, 'Push button, normally open', 'Single throw', false);
def('SM2', 'push', { t: 2 }, pushName(2, 1), 'Double throw');
def('SMC', 'push', { nc: true }, 'Push button, normally closed', 'Norm. closed');
def('SMC1', 'push', { nc: true }, 'Push button, normally closed', 'Single throw', false);
for (const p of [1, 2, 3, 4]) {
  def(`SM1${p}`, 'push', p > 1 ? { p } : {}, pushName(1, p), `${p} pole${p > 1 ? 's' : ''}`, p > 1);
  def(`SMC1${p}`, 'push', p > 1 ? { nc: true, p } : { nc: true }, pushName(1, p, true), `${p} pole${p > 1 ? 's' : ''}`, false);
  def(`SM2${p}`, 'push', p > 1 ? { t: 2, p } : { t: 2 }, pushName(2, p), `${p} pole${p > 1 ? 's' : ''}`, p > 1);
}
// The toggle between each normally open part and its normally closed twin (a toggle chip in the bar,
// REV-47); the twin's key (C) is not offered as a chip of its own.
for (const [no, nc] of [['SM', 'SMC'], ['SM1', 'SMC1'], ...[1, 2, 3, 4].map((p) => [`SM1${p}`, `SMC1${p}`])]) {
  SEQS.get(no).toggle = { label: 'Normally closed', seq: nc, on: false };
  SEQS.get(nc).toggle = { label: 'Normally closed', seq: no, on: true };
}
SEQS.get('SMC').viaToggle = true;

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
