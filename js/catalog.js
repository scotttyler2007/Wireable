// Hotkey grammar. A component is identified by the key sequence that inserts it
// (e.g. "S22" = DPDT switch). Files store the sequence; everything else derives from it.

const SEQS = new Map();
function def(seq, kind, params, name, hint, doc = true) {
  SEQS.set(seq, { seq, kind, params, name, hint, doc });
}

def('R', 'resistor', {}, 'Resistor', 'Resistor');
def('RV', 'resistor', { variable: true }, 'Variable resistor', 'Variable');
def('RP', 'pot', {}, 'Potentiometer', 'Potentiometer');

def('C', 'cap', {}, 'Capacitor', 'Capacitor');
def('CP', 'cap', { polar: true }, 'Polarized capacitor', 'Polarized');

def('L', 'inductor', {}, 'Inductor / coil', 'Inductor');

def('D', 'diode', {}, 'Diode', 'Diode');
def('DL', 'diode', { led: true }, 'LED', 'LED');
def('DZ', 'diode', { zener: true }, 'Zener diode', 'Zener');

def('F', 'fuse', {}, 'Fuse', 'Fuse');
def('FB', 'breaker', {}, 'Circuit breaker', 'Breaker');
def('FBP', 'breaker', { pull: true }, 'Pull-type circuit breaker', 'Pullable');

const poleName = (p) => (p === 1 ? 'SP' : p === 2 ? 'DP' : `${p}P`);
def('S', 'switch', { t: 1, p: 1 }, 'SPST switch', 'Switch');
def('S1', 'switch', { t: 1, p: 1 }, 'SPST switch', 'Single throw', false);
def('S2', 'switch', { t: 2, p: 1 }, 'SPDT switch', 'Double throw');
for (const t of [1, 2]) {
  for (const p of [1, 2, 3, 4]) {
    def(`S${t}${p}`, 'switch', { t, p }, `${poleName(p)}${t === 1 ? 'ST' : 'DT'} switch`, `${p} pole${p > 1 ? 's' : ''}`, p > 1);
  }
}
def('SM', 'push', {}, 'Push button, normally open', 'Momentary');
def('SMC', 'push', { nc: true }, 'Push button, normally closed', 'Norm. closed');

def('P', 'battery', { n: 1 }, 'Battery, 1 cell', 'Battery');
for (let n = 1; n <= 9; n++) def(`P${n}`, 'battery', { n }, `Battery, ${n} cell${n > 1 ? 's' : ''}`, `${n} cell${n > 1 ? 's' : ''}`, n === 2);
Object.assign(SEQS.get('P2'), { helpKeys: ['P', '2–9'], helpName: 'Battery, 2–9 cells' });

def('K', 'relay', { n: 5 }, 'Relay, 5-pin SPDT', 'Relay');
def('K5', 'relay', { n: 5 }, 'Relay, 5-pin SPDT', '5-pin', false);
def('K4', 'relay', { n: 4 }, 'Relay, 4-pin SPST', '4-pin');

def('G', 'ground', {}, 'Ground', 'Ground');
def('GC', 'ground', { chassis: true }, 'Chassis ground', 'Chassis');

def('H', 'lamp', {}, 'Lamp', 'Lamp');
def('M', 'motor', {}, 'Motor', 'Motor');
def('N', 'node', {}, 'Junction point', 'Junction');
def('T', 'terminal', {}, 'Terminal', 'Terminal');
def('B', 'box', {}, 'Black box (LRU)', 'Black box');

export const resolveSeq = (seq) => SEQS.get(seq) || null;

// Keys that would extend the current sequence, for the HUD.
export function nextOptions(seq) {
  const out = [];
  for (const [k, v] of SEQS) {
    if (k.length === seq.length + 1 && k.startsWith(seq)) out.push({ key: k.slice(-1), hint: v.hint });
  }
  return out;
}

export const FAMILY_LIST = [
  { key: 'R', title: 'Resistor' },
  { key: 'C', title: 'Capacitor' },
  { key: 'L', title: 'Inductor' },
  { key: 'D', title: 'Diode' },
  { key: 'F', title: 'Fuse / breaker' },
  { key: 'S', title: 'Switch' },
  { key: 'P', title: 'Battery' },
  { key: 'K', title: 'Relay' },
  { key: 'H', title: 'Lamp' },
  { key: 'M', title: 'Motor' },
  { key: 'G', title: 'Ground' },
];

export function helpEntries() {
  const groups = new Map();
  for (const v of SEQS.values()) {
    if (!v.doc) continue;
    const f = v.seq[0];
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(v);
  }
  return groups;
}
