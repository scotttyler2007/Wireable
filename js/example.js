// A small starter diagram shown on first launch (when there is no autosave).
import { state, newDoc, addComp, addWire, reindex } from './model.js';

export function buildExample() {
  state.doc = newDoc();
  reindex();
  const C = (seq, x, y, extra) => addComp(seq, x, y, extra);
  const W = (a, ap, b, bp, pts = [], extra = {}) => addWire({ c: a.id, p: ap }, { c: b.id, p: bp }, pts.map(([x, y]) => ({ x, y })), extra);

  // --- a simple relay-switched lamp circuit: power on top, ground on the bottom ---
  const bat = C('P2', 4, 8, { rot: 1, label: 'BAT 12V' });
  const g1 = C('G', 4, 11);
  const cb = C('FB', 8, 3, { label: 'CB1 5A' });
  const n1 = C('N', 11, 3, { auto: true });
  const sw = C('S', 14, 3, { label: 'SW1' });
  const k1 = C('K', 21, 7, { label: 'K1' });
  const g2 = C('G', 23, 11);
  const lamp = C('H', 28, 5, { label: 'LANDING LT' });
  const g3 = C('G', 31, 9);

  W(bat, '1', cb, '1', [[4, 3]], { color: 'RED', label: '18 AWG RED' });
  W(cb, '2', n1, '1', [], { color: 'RED' });
  W(n1, '1', sw, 'A0', [], { color: 'RED' });
  W(n1, '1', k1, '30', [[11, 6]], { color: 'RED' });
  W(sw, 'B0', k1, '86', [[18, 3], [18, 9]], { color: 'YEL', tracer: 'BLK', label: '22 AWG YEL/BLK', labelSeg: 1 });
  W(k1, '85', g2, '1', [], { color: 'BLK' });
  W(k1, '87', lamp, '1', [], { color: 'ORN', label: 'ORN' });
  W(lamp, '2', g3, '1', [[31, 5]], { color: 'BLK' });
  W(bat, '2', g1, '1', [], { color: 'BLK' });

  // --- two black boxes (LRUs) wired point to point ---
  const bus = C('T', -4, 17, { label: '28V BUS' });
  const cb2 = C('FBP', 0, 17, { label: 'CB2 3A' });
  const gtn = C('B', 8, 16, {
    label: 'NAV/COM #1',
    pins: [
      { id: 'a1', side: 'L', row: 0, label: 'P1001-1', func: '28V PWR' },
      { id: 'a2', side: 'L', row: 1, label: 'P1001-2', func: 'PWR GND' },
      { id: 'a3', side: 'R', row: 0, label: 'P1001-21', func: 'COM AUDIO HI' },
      { id: 'a4', side: 'R', row: 1, label: 'P1001-22', func: 'COM AUDIO LO' },
      { id: 'a5', side: 'R', row: 3, label: 'P1001-45', func: 'MIC KEY' },
    ],
  });
  const gma = C('B', 30, 16, {
    label: 'AUDIO PANEL',
    pins: [
      { id: 'b1', side: 'L', row: 0, label: 'J2-7', func: 'COM1 AUDIO HI' },
      { id: 'b2', side: 'L', row: 1, label: 'J2-8', func: 'COM1 AUDIO LO' },
      { id: 'b3', side: 'L', row: 3, label: 'J2-30', func: 'COM1 PTT' },
    ],
  });
  const g4 = C('G', 3, 20);
  W(bus, '1', cb2, '1', [], { color: 'RED' });
  W(cb2, '2', gtn, 'a1', [], { color: 'RED', label: '22 AWG' });
  W(gtn, 'a2', g4, '1', [[3, 18]], { color: 'BLK' });
  W(gtn, 'a3', gma, 'b1', [], { color: 'WHT', label: '24 AWG SHLD TWP' });
  W(gtn, 'a4', gma, 'b2', [], { color: 'WHT', tracer: 'BLU' });
  W(gtn, 'a5', gma, 'b3', [], { color: 'WHT', tracer: 'ORN', label: 'WHT/ORN' });
  reindex();
}
