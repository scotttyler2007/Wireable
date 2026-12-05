// One-off: converted the repo's format 2 templates to format 3 (December 2026). Kept as the record
// of how the new fields were filled in; running it again on format 3 files changes nothing.
//   node tools/upgrade-templates-3.mjs
//
// - Connector facts (type, gender, contact count, mounting, mating plug, crimp contact, backshell)
//   come from plans/research/connector-data.md, read from each template's own manual. A value the
//   research didn't find is left out: nothing is guessed.
// - Every contact of a connector with a known count gets a pin: the ones a template left out are
//   added at the end of the file, unused, in the hidden Unused group (LRU-11).
// - A pin's "color" becomes "lead" (the color of a flying lead).
// - Signal types, states and sub-groups are ASSIGNED BY RULES on the function text and group name
//   (below), not read from the manuals. Only clear cases are assigned; the rest are left unset.
// - Sub-groups are only made where the pins are already listed together, so the drawn pin order
//   doesn't change.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'resources/templates';
const D = (type, gender, extra = {}) => ({ type, gender, ...extra });
const MIL_SOCKET = 'M39029/63-368', MIL_PIN = 'M39029/64-369';
// plans/research/connector-data.md, by file and connector name
const FACTS = {
  'ack/a-30.json': { 'J1 (DB-15)': D('DA-15', 'pins', { plug: 'A30.11.01', notes: 'Cable assembly A30.11.01, supplied with the unit and pre-wired; add-on wire kit A30.11.02 (Mod 8 and up) adds the wires for pins 1, 7 and 14. Gender derived from Figure 3 (the cable\'s connector is female). A30M Rev 06, Section 3, Figure 3.' }) },
  'ack/e-04.json': { 'GPS DIN': D('other', 'pins', { contacts: 4, plug: 'E-04.10.6', notes: 'Mini-DIN, 4 pin. E-04.10.6: 4 pin mini DIN jack (female), gold plated solder contacts (no crimp contacts); the jack\'s housing is sealed with RTV. Unit-side gender derived. E04M Rev 1.6, Section 6, Figures 11 to 13.' }) },
  'bendix-king/kx-155a.json': {
    P155A1: D('other', 'edge', { contacts: 50, contactNames: edgeNames(25, 'ABCDEFHJKLMNPRSTUVWXYZ', 'abc'), plug: '030-01094-0088', crimp: '030-01107-0078', notes: 'Molex PCB edge connector, 2 rows of 25 (1-25 and A-Z without G, I, O, Q; after Z, underlined A, B, C, written a, b, c), polarizing key between 3 and 4. Housing derived from its size. Contacts 030-01107-0078 (kit -0000) or -0068 (kit -0001). Strain relief 047-05959-0002 / 047-05960-0001 (which goes where not given). IM 006-10542-0003 Rev 3, Table 1-4, 2.3.4, Figure 2-7.' }),
    P155A2: D('other', 'edge', { contacts: 36, contactNames: edgeNames(18, 'ABCDEFHJKLMNPRSTUV', ''), plug: '030-01094-0060', crimp: '030-01107-0078', notes: 'Molex PCB edge connector, 2 rows of 18 (1-18 and A-V without G, I, O, Q), keys between A-B and T-V. Housing derived from its size. Contacts 030-01107-0078 (kit -0000) or -0068 (kit -0001). IM 006-10542-0003 Rev 3, Figure 2-8.' }),
  },
  'bendix-king/kx-165a.json': {
    P165A1: D('other', 'edge', { contacts: 50, contactNames: edgeNames(25, 'ABCDEFHJKLMNPRSTUVWXYZ', 'abc'), plug: '030-01094-0088', crimp: '030-01107-0078', notes: 'As the KX 155A P155A1: Molex PCB edge connector, 2 rows of 25, key between 3 and 4. Contacts 030-01107-0078 or -0068. IM 006-10542-0003 Rev 3, Figure 2-7.' }),
    P165A2: D('other', 'edge', { contacts: 36, contactNames: edgeNames(18, 'ABCDEFHJKLMNPRSTUV', ''), plug: '030-01094-0060', crimp: '030-01107-0078', notes: 'As the KX 155A P155A2: Molex PCB edge connector, 2 rows of 18. Contacts 030-01107-0078 or -0068. IM 006-10542-0003 Rev 3, Figure 2-9.' }),
  },
  'dynon/skyview-hdx-display.json': { D37: D('DC-37', 'pins', { plug: 'SV-HARNESS-D37', crimp: MIL_SOCKET, notes: 'SV-HARNESS-D37: pre-wired D37F harness, normally bundled with the display. HDX IM 103261-000 Rev P, 31.5, 31.6.2 Table 72, 31.3 Table 64.' }) },
  'dynon/sv-adahrs-200.json': { 'NETWORK D9': D('DE-9', 'pins', { plug: 'SV-NET-xxCC / xxCP', crimp: MIL_SOCKET, notes: 'SkyView Network cables (D9F). HDX IM Rev P, 31.5, 31.6.4 Table 73.' }) },
  'dynon/sv-adsb-472.json': { D9: D('DE-9', 'sockets', { plug: 'SV-HARNESS-ADSB', crimp: MIL_PIN, notes: 'D9F on the module, D9M on the harness. HDX IM Rev P, 16.2.1, 31.6.7 Table 77.' }) },
  'dynon/sv-ap-panel.json': { D15: D('DA-15', 'pins', { crimp: MIL_SOCKET, notes: 'Installer-built D15F harness; Dynon offers none. HDX IM Rev P, 31.6.9 Table 79.' }) },
  'dynon/sv-arinc-429.json': { D25: D('DB-25', 'sockets', { crimp: MIL_PIN, notes: 'Installer-built D25M harness. HDX IM Rev P, 15.2.1, 31.6.6 Table 76.' }) },
  'dynon/sv-ems-220.json': {
    D37: D('DC-37', 'pins', { plug: '503424-000', crimp: MIL_SOCKET, notes: '503424-000: EMS D37F main sensor harness. HDX IM Rev P, Table 17, 31.6.5 Table 74.' }),
    'D25 TC': D('DB-25', 'sockets', { plug: '503528-000', crimp: MIL_PIN, notes: '503528-000: EMS D25M EGT/CHT thermocouple harness, 4-cylinder (the 6-cylinder harness P/N wasn\'t captured). HDX IM Rev P, Table 17, 31.6.5 Table 75.' }),
  },
  'dynon/sv-net-servo.json': { D9: D('DE-9', 'pins', { plug: 'SV-NET-SERVO', crimp: MIL_PIN, notes: 'The servo has seven unterminated flying leads; the installer fits the D9M supplied with the SV-NET-SERVO harness (contacts M39029/64-369). HDX IM Rev P, 31.5, 31.6.1 Table 71.' }) },
  'dynon/sv-xpndr-261.json': { D25: D('DB-25', 'sockets', { plug: 'SV-HARNESS-XPNDR', crimp: MIL_PIN, notes: 'SV-HARNESS-XPNDR: D25M, pre-wired, 15 ft, optional. HDX IM Rev P, 14.2.1, 31.6.8 Table 78.' }) },
  'garmin/g5.json': { J51: D('DE-9', 'pins', { plug: '330-00625-09', crimp: '336-00022-02', backshell: '011-01855-20', notes: 'Connector kit 011-03002-20 (with LPM), in install kit 011-03892-01. Contact also M39029/63-368. Backshell 011-01855-20 (backshell 125-00171-00, clamp 115-01078-00, cover 115-01079-00). Gender derived. G5 IM 190-01112-10 Rev 29, Tables 3-1, 3-4, 4-4.' }) },
  'garmin/gmu-11.json': { J111: D('DE-9', 'pins', { plug: '330-00625-09', crimp: '336-00022-02', backshell: '011-01855-00', notes: 'Connector kit 011-03002-00 (in GMU 11 install kit 011-04349-90). Contact also M39029/63-368. Gender derived. G5 IM 190-01112-10 Rev 29, Tables 3-2, 3-3, 4-4.' }) },
  'garmin/gad-13.json': { J131: D('DE-9', 'pins', { plug: '330-00625-09', crimp: '336-00022-02', backshell: '011-01855-00', notes: 'Connector kit 011-03002-10 (ordered separately). Contact also M39029/63-368. Gender derived. G5 IM 190-01112-10 Rev 29, Tables 3-3, 4-4.' }) },
  'garmin/gad-29.json': {
    J291: D('DE-9', 'pins', { plug: '330-00625-09', crimp: '336-00022-02', backshell: '011-01855-00', notes: 'Connector kit 011-03271-00. Contact also M39029/63-368. Gender derived. G5 IM 190-01112-10 Rev 29, Tables 3-5, 4-5.' }),
    J292: D('DB-25', 'sockets', { plug: '330-00624-25', crimp: '336-00024-00', backshell: '011-01855-02', notes: 'Contact also M39029/64-369. Backshell 011-01855-02 (125-00173-00, clamp 115-01078-02, cover 115-01079-02). Table 4-6 calls the plug "MIL Crimp Socket", which looks like a copy error. Gender derived. G5 IM 190-01112-10 Rev 29, Tables 3-5, 4-6.' }),
  },
  'garmin/gma-340.json': {
    J1: D('DB-44HD', 'sockets', { plug: '330-00185-44', crimp: '336-00021-00', backshell: '330-00220-25', notes: 'Connector/rack kit 011-00403-00 (connector kit 011-00652-00); nutplate 125-00046-00. Gender derived. GMA 340 IM 190-00149-01 Rev L, Figure B2, Figure 2-1.' }),
    J2: D('DB-44HD', 'sockets', { plug: '330-00185-44', crimp: '336-00021-00', backshell: '330-00220-25', notes: 'As J1. GMA 340 IM 190-00149-01 Rev L, Figure B2, Figure 2-1.' }),
  },
  'garmin/gma-345.json': {
    J3401: D('DB-44HD', 'sockets', { plug: '330-00185-44', crimp: '336-00021-00', backshell: '011-00950-02', notes: 'Connector kit 011-02302-00. Contact M39029/58-360 for 22-28 AWG; 336-00044-00 for 18-20 AWG power and ground (not in the kit). Ground adapter 011-01169-00. Gender derived. GMA 342/345 IM 190-01878-02 Rev 6, Tables 2-5, 3-1, Figure 4-2.' }),
    J3402: D('DB-44HD', 'sockets', { plug: '330-00185-44', crimp: '336-00021-00', backshell: '011-00950-02', notes: 'As J3401. GMA 342/345 IM 190-01878-02 Rev 6.' }),
  },
  'garmin/gns-430w.json': {
    P4001: D('DD-78HD', 'sockets', { rot: 180, plug: '330-00185-78', crimp: '336-00021-00', backshell: '330-00220-50', notes: 'Connector kit 011-00351-00; nutplate 125-00045-00. Garmin draws this face with its wide side down (mounted 180°). Backshell read from the drawing\'s leader lines. Gender derived. 400W IM 190-00356-02 Rev E, Table 3-4, Figure F-2, 4.1.1.' }),
    P4002: D('DB-25', 'pins', { plug: '330-00184-25', crimp: '336-00022-00', backshell: '330-00220-25', notes: 'Contact M39029/63-368, 20-24 AWG; 336-00023-00 for the 18 AWG power and ground pins 11, 12, 21, 22. Nutplate 125-00046-00. Backshell read from the drawing. Gender derived. 400W IM Rev E, Table 3-4, Figure F-2, 4.1.2.' }),
    P4006: D('DB-44HD', 'sockets', { plug: '330-00185-44', crimp: '336-00021-00', backshell: '330-00220-25', notes: 'Nutplate 125-00046-00. Backshell read from the drawing. Gender derived. 400W IM Rev E, Figure F-2, 4.1.3.' }),
  },
  'garmin/gns-530w.json': {
    P5001: D('DD-78HD', 'sockets', { rot: 180, plug: '330-00185-78', crimp: '336-00021-00', backshell: '330-00220-50', notes: 'Connector kit 011-00351-00; nutplate 125-00045-00. Garmin draws this face with its wide side down (mounted 180°). Backshell read from the drawing. Gender derived. 500W IM 190-00357-02 Rev E, Table 3-4, Figure F-2, 4.1.1.' }),
    P5002: D('DB-25', 'pins', { plug: '330-00184-25', crimp: '336-00022-00', backshell: '330-00220-25', notes: '336-00023-00 for the power and ground pins 11, 12, 21, 22. Nutplate 125-00046-00. Gender derived. 500W IM Rev E, 4.1.4.' }),
    P5006: D('DB-44HD', 'sockets', { plug: '330-00185-44', crimp: '336-00021-00', backshell: '330-00220-25', notes: 'Nutplate 125-00046-00. Gender derived. 500W IM Rev E, 4.1.5.' }),
  },
  'garmin/gtx-327.json': { P3271: D('DB-25', 'pins', { plug: '330-00184-25', crimp: '336-00022-00', backshell: '330-00220-25', notes: 'Kit 011-00651-01; 336-00023-00 (size 20-18) for 5 contacts; nutplate 125-00046-00. Conflict in the source: Table 3-1 lists high-density pin contacts, Figure B-2 and Figure 4-1 a standard-density socket connector. GTX 327 IM 190-00187-02 Rev K.' }) },
  'garmin/gtx-330.json': { P3301: D('DC-62HD', 'sockets', { plug: '330-00185-62', crimp: '336-00021-00', backshell: '330-00220-37', notes: 'Connector kit 011-00583-00. 336-00044-00 for 18-20 AWG power, 336-00044-01 for 16 AWG. Nutplate 125-00056-00. Gender derived. GTX 330 IM 190-00207-02 Rev K, Table 3-1, Figure B-2, Figure 4-1.' }) },
  'garmin/gtx-335.json': { P3251: D('DC-62HD', 'sockets', { plug: '330-00185-62', crimp: '336-00021-00', backshell: '125-00084-00', notes: 'Connector kit 011-02977-00; backshell kit 011-00950-03 (strain relief 115-00499-03, cover 115-00500-03); shield block 117-00147-01 in ground adapter kit 011-01169-01. Gender derived. GTX 3X5 IM 190-01499-02 Rev 25, Table 4-1, 5.2.' }) },
  'garmin/gtx-345.json': {
    P3251: D('DC-62HD', 'sockets', { plug: '330-00185-62', crimp: '336-00021-00', backshell: '125-00084-00', notes: 'Connector kit 011-02977-01; backshell kit 011-00950-03. Gender derived. GTX 3X5 IM 190-01499-02 Rev 25, Table 4-1, 5.2.' }),
    P3252: D('DE-15HD', 'sockets', { plug: '330-00185-15', crimp: '336-00021-00', backshell: '125-00081-00', notes: 'Backshell kit 011-00950-00 (strain relief 115-00499-00, cover 115-00500-00); shield block 117-00147-00 in ground adapter kit 011-01169-00. GTX 3X5 IM Rev 25, Table 4-1, 5.3.' }),
  },
  'ps-engineering/pma8000bt.json': {
    J1: D('DB-44HD', 'sockets', { backshell: '625-025-2465', notes: '44-pin connector kit printed as "120-891-2045-" (truncated in the manual); retainer 431-881-0100. High density inferred: a 44-contact D-sub only exists as DB-44HD, and the listed tooling uses HD positioners. "Male on tray" (Appendix C). PMA8000BT IM 200-890-1702 (April 2011), 1.6, 2.3.4, Table 2-1.' }),
    J2: D('DB-44HD', 'sockets', { backshell: '625-025-2465', notes: 'As J1 (Appendix D). Kit printed as "120-891-2045-"; retainer 431-881-0100.' }),
  },
  'trig/tt22.json': { '25-WAY D': D('DB-25', 'sockets', { plug: '00728-00', crimp: '00729-00', backshell: '00726-00', notes: 'MIL-C-24308, crimp contacts. Kit 00668-00. Contact also MIL M39029/64-369 (20-24 AWG). TT21/TT22 IM 00560-00 Issue AI, 4.4, 5.5, 5.9.' }) },
  'trig/tc20.json': { '9-WAY D': D('DE-9', 'pins', { plug: '00727-00', crimp: '00730-00', backshell: '00725-00', notes: 'MIL-C-24308, crimp contacts. Kit 00668-00. Contact also MIL M39029/63-368. TT21/TT22 IM 00560-00 Issue AI, 4.4, 5.7, 5.9.' }) },
};
// A card edge's contacts: numbers on one side, letters on the other.
function edgeNames(n, letters, extra) { return [...Array.from({ length: n }, (_, i) => String(i + 1)), ...letters, ...extra]; }
const COUNT = { 'DE-9': 9, 'DA-15': 15, 'DB-25': 25, 'DC-37': 37, 'DD-50': 50, 'DE-15HD': 15, 'DA-26HD': 26, 'DB-44HD': 44, 'DC-62HD': 62, 'DD-78HD': 78 };

// ---- rules on the function text ----
function stateOf(p) {
  const f = (p.func || '').toUpperCase();
  if (/DO NOT CONNECT|NO CONNECT|\(NC\)|^NC$/.test(f)) return 'nc';
  if (/RESERVED/.test(f)) return 'reserved';
  if (/^SPARE|NOT USED/.test(f) || /^unused$/i.test(p.group || '')) return 'unused';
  if (/CONFIGURABLE/.test(f)) return 'config';
  return '';
}
const AUDIO_GROUPS = /^(Audio|NAV audio|COM( \d)?|COM 3 \/ telephone|Pilot|Copilot|Passengers|Music|Speaker|Receivers)$/;
const ANALOG_GROUPS = /^(CHT \/ EGT|Thermocouples|Manifold pressure|Current|Voltmeters|General purpose inputs)$/;
const IND_GROUPS = /^(Main indicator|VOR\/LOC indicator|Glideslope indicator|Nav indicator|Glideslope|Heading \/ course.*)$/;
const discrete = (p) => (p.dir === 'in' ? 'discrete-in' : p.dir === 'out' ? 'discrete-out' : '');
function signalOf(p) {
  const f = (p.func || '').toUpperCase(), g = p.group || '';
  const ground = /^(SIGNAL |POWER |AIRCRAFT |A\/C |AUDIO )?(GROUND|GND)$|SIGNAL GROUND|\bGND\b|\bGROUND\b/.test(f) && !/FLAG|ROTOR|STATOR|LO \(GROUND\)/.test(f);
  if (/SHIELD|SHLD|DRAIN/.test(f)) return 'shield';
  if (/ARINC|\b429\b/.test(f)) return /A$/.test(f) ? 'arinc429-a' : /B$/.test(f) ? 'arinc429-b' : '';
  if (/RS[-\s]?232/.test(f) || /^(RS-232|Serial ports|Serial)$/.test(g)) return 'rs232';
  if (/RS[-\s]?(422|485)/.test(f) || g === 'RS-422') return 'rs422';
  if (/\bCAN[-\s]?(H|L|HI|LO)\b|CAN TERM/.test(f) || g === 'CAN bus') return 'can';
  if (/ETHERNET/.test(f) || g === 'Ethernet') return 'ethernet';
  if (/\bUSB\b/.test(f) || g === 'USB') return 'usb';
  if (/ANTENNA|\bANT\b|COAX/.test(f)) return 'rf';
  if (g === 'Lighting' || /LIGHTING|\bLGT\b|\bDIM (INPUT|OUTPUT)\b|LIGHTS/.test(f)) return 'lighting';
  if (ground || g === 'Signal ground') return 'ground';
  if (/^(Power|Sensor power|Config module|Temperature probe|Controller bus|SkyView network)$/.test(g) || /POWER/.test(f)) {
    if (/MASTER|CONTROL|CONFIG\b|\bON\b|SELECT/.test(f) && !/CONFIG MODULE/.test(f)) return discrete(p);
    if (/POWER|\bPWR\b|VDC|\bVOLTS\b|V DC|\b\d+V\b|\bBAT\b|BAT-|KEEP ALIVE|\+\d/.test(f)) return 'power';
  }
  if (IND_GROUPS.test(g)) {
    if (/RESOLVER|ROTOR|STATOR/.test(f)) return 'synchro';
    if (/VALID|ENERGIZE/.test(f)) return discrete(p);
    if (/LEFT|RIGHT|\+UP|\+DN|\+DOWN|\+TO|\+FROM|FLAG|DEVIATION|COMPOSITE|ERROR|REFERENCE/.test(f)) return 'analog';
    return '';
  }
  if (ANALOG_GROUPS.test(g)) return 'analog';
  if (g === 'Temperature probe') return 'analog';
  if (AUDIO_GROUPS.test(g) || /AUDIO|INTERCOM/.test(f)) {
    if (/KEY|PTT|SELECT|MUTE|INHIBIT|SWAP|ENABLE|LAMP|SENSE|INTERLOCK|TRANSFER|RECALL|AGC|MKR|MARKER/.test(f)) return discrete(p);
    return 'audio';
  }
  if (g === 'Marker beacon') return /LAMP|SENSE/.test(f) ? discrete(p) : '';
  if (g === 'Altitude encoder') return /(^|ALTITUDE )[ABCD][124]\b/.test(f) ? discrete(p) : '';
  if (g === 'Contact inputs') return 'discrete-in';
  if (g === 'Annunciators') return discrete(p);
  if (g === 'Discretes' || g === 'Control') return discrete(p) || (/\bIN$/.test(f) ? 'discrete-in' : '');
  return '';
}
// The sub-group a pin belongs to, by its group: an RS-232 port's number, an ARINC 429 or Ethernet
// channel (its A and B), a SkyView network channel.
function subOf(p) {
  const f = (p.func || '').toUpperCase(), g = p.group || '';
  if (/^(RS-232|Serial ports|Serial)$/.test(g)) {
    const m = f.match(/(?:RS[-\s]?232|SERIAL PORT)\b.*?(\d+)$/) || f.match(/SERIAL PORT (\d+)/);
    return m ? `Port ${m[1]}` : '';
  }
  if (g === 'ARINC 429' || g === 'Ethernet') {
    const m = f.match(/^(.*?)\s*[AB]$/);
    if (!m) return '';
    const name = m[1].replace(/ARINC( 429)?\s*/, '').replace(/ETHERNET\s*/, '').replace(/\s+/g, ' ').trim();
    return name ? name.split(' ').map((w) => (/^(TX|RX|VOR\/ILS|GPS)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(' ') : (g === 'Ethernet' ? 'Port' : 'Channel');
  }
  if (g === 'SkyView network') { const m = f.match(/NETWORK \w+ (\d)/); return m ? `Network ${m[1]}` : ''; }
  return '';
}

// ---- the conversion ----
const KEY_ORDER = ['side', 'connector', 'group', 'sub', 'label', 'func', 'dir', 'sig', 'state', 'req', 'volt', 'amp', 'gauge', 'lead', 'notes', 'opts'];
const ordered = (p) => Object.fromEntries(KEY_ORDER.filter((k) => p[k] != null && p[k] !== '').map((k) => [k, p[k]]));
// The drawn order a template gives (as the app lays it out: connector, group, sub-group, file order)
function drawnOrder(t) {
  const ci = (n) => (n ? t.connectors.findIndex((c) => c.name === n) : 1e9), gi = (n) => (n ? t.groups.findIndex((g) => g.name === n) : 1e9);
  const si = (p) => (p.sub ? t.groups.find((g) => g.name === p.group).subs.findIndex((s) => s.name === p.sub) : 1e9);
  return ['L', 'R'].map((side) => t.pins.map((p, i) => ({ p, i })).filter((q) => q.p.side === side)
    .sort((a, b) => ci(a.p.connector) - ci(b.p.connector) || gi(a.p.group) - gi(b.p.group) || si(a.p) - si(b.p) || a.i - b.i)
    .map((q) => q.i).join(',')).join('|');
}
function convert(rel, t) {
  if (t.format >= 3) return null;
  const facts = FACTS[rel] || {};
  const out = { ...t, format: 3 };
  out.connectors = (t.connectors || []).map((c) => {
    const f = facts[c.name];
    if (!f) return c;
    const n = f.contacts || COUNT[f.type];
    return { name: c.name, type: f.type, gender: f.gender, ...(n ? { contacts: n } : {}), ...(f.contactNames ? { contactNames: f.contactNames } : {}), ...(f.rot ? { rot: f.rot } : {}),
      ...(f.plug ? { plug: f.plug } : {}), ...(f.crimp ? { crimp: f.crimp } : {}), ...(f.backshell ? { backshell: f.backshell } : {}), ...(f.notes ? { notes: f.notes } : {}) };
  });
  out.groups = (t.groups || []).map((g) => ({ ...g }));
  out.pins = t.pins.map((p) => {
    const q = { ...p };
    if (q.color) { q.lead = q.color; delete q.color; }
    const st = stateOf(q);
    if (st) q.state = st;
    if (!st || st === 'config') { const s = signalOf(q); if (s) q.sig = s; }
    return q;
  });
  // every contact exists
  for (const c of out.connectors) {
    const names = c.contactNames || (c.contacts ? Array.from({ length: c.contacts }, (_, i) => String(i + 1)) : []);
    const have = new Set(out.pins.filter((p) => p.connector === c.name).map((p) => String(p.label)));
    const missing = names.filter((n) => !have.has(n));
    if (!missing.length) continue;
    if (!out.groups.some((g) => /^unused$/i.test(g.name))) out.groups.push({ name: 'Unused', hidden: true });
    const ug = out.groups.find((g) => /^unused$/i.test(g.name)).name;
    const side = out.pins.find((p) => p.connector === c.name)?.side || 'L';
    let at = -1;
    out.pins.forEach((p, i) => { if (p.connector === c.name) at = i; });
    out.pins.splice(at + 1, 0, ...missing.map((label) => ({ side, connector: c.name, group: ug, label, func: '', state: 'unused' })));
  }
  // sub-groups, kept only where the drawn order stays the same
  const before = drawnOrder({ ...out, groups: out.groups.map((g) => ({ ...g, subs: [] })) });
  for (const g of out.groups) {
    const members = out.pins.filter((p) => p.group === g.name);
    const keys = new Map();
    for (const p of members) { const k = subOf(p); if (k) keys.set(k, (keys.get(k) || 0) + 1); }
    const subs = [...keys].filter(([, n]) => n >= 2).map(([k]) => k);
    // one sub-group holding the whole group adds nothing
    if (!subs.length || (subs.length === 1 && keys.get(subs[0]) === members.length)) continue;
    const trial = out.pins.map((p) => (p.group === g.name && subs.includes(subOf(p)) ? { ...p, sub: subOf(p) } : p));
    const tg = out.groups.map((x) => (x === g ? { ...x, subs: subs.map((name) => ({ name })) } : { ...x, subs: x.subs || [] }));
    if (drawnOrder({ ...out, groups: tg, pins: trial }) !== before) { console.log(`  ${rel}: ${g.name}: sub-groups would reorder pins, left out`); continue; }
    g.subs = subs.map((name) => ({ name }));
    out.pins = trial;
  }
  out.pins = out.pins.map(ordered);
  // key order: as before, with the new fields where they belong
  const { wireable, format, id, name, maker, model, partNumber, version, keywords, label, notes, hideUnused, connectors, groups, pins, ...rest } = out;
  return { wireable, format, id, name, maker, model, partNumber, version, keywords, label, notes, ...(hideUnused != null ? { hideUnused } : {}), ...rest, connectors, groups, pins };
}

const files = [];
(function walk(dir) {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.json') && n !== 'index.json') files.push(p); }
})(ROOT);
for (const f of files.sort()) {
  const raw = readFileSync(f, 'utf8'), eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const rel = f.slice(ROOT.length + 1).split('\\').join('/');
  const t = convert(rel, JSON.parse(raw));
  if (!t) continue;
  const added = t.pins.length - JSON.parse(raw).pins.length;
  writeFileSync(f, JSON.stringify(t, null, 1).replace(/\n/g, eol) + eol);
  const sigs = t.pins.filter((p) => p.sig).length, subs = t.groups.reduce((n, g) => n + (g.subs?.length || 0), 0);
  console.log(`${rel}: ${added ? `${added} contacts added, ` : ''}${sigs}/${t.pins.length} signal types, ${subs} sub-groups${FACTS[rel] ? '' : ', no connector facts'}`);
}
