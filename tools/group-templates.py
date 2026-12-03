"""One-off conversion of the repo templates to template format 2: connectors and functional groups.

Format 1 called connectors "groups". This moves them to "connectors" (pin.connector) and gives each
pin a functional group from its function text, by rules, the way installation manuals' interconnect
drawings sort pins (power, lighting, indicator, serial, ARINC 429...). Spare, reserved and
no-connect pins go into a hidden "Unused" group. Within a few groups the pins are put in a useful
order (serial ports by channel, the altitude code A1..D4); otherwise they keep the manual's order.

Run from the repo root: python tools/group-templates.py [--dry]
It only converts format 1 files; check the result, then run node tools/index-templates.mjs.
"""
import glob
import json
import re
import sys

UNUSED = r'^\(?(SPARE|RESERVED|NC|NO CONNECT(ION)?|DO NOT CONNECT)\b|\((NO CONNECTION|NC)\)$'

# (group, pattern); the first match wins. Patterns are matched against the upper-case function.
GENERIC = [
    ('Unused', UNUSED),
    ('Annunciators', r'ANNUNCIATE'),
    ('Config module', r'CONFIG MODULE|^UNIT ID'),
    ('USB', r'^USB'),
    ('SkyView network', r'SKYVIEW NETWORK'),
    ('CAN bus', r'^CAN[- ]'),
    ('Ethernet', r'ETHERNET'),
    ('DME', r'DME'),
    ('ARINC 429', r'ARINC'),
    ('RS-422', r'RS-?422'),
    ('RS-232', r'RS[- ]?232|SERIAL|GPS DATA|GPS POSITION IN|TIS TRAFFIC OUT'),
    ('Controller bus', r'^TMAP'),
    ('Loopback', r'LOOPBACK'),
    ('Altitude encoder', r'^ALTITUDE ([A-D][124]|COMMON|GROUND)|^[A-D][124]$|^STROBE$'),
    ('Main indicator', r'^MAIN '),
    ('Audio', r'^500 VOR/ILS AUDIO|^AUDIO [12] |AUDIO (OUT|OUTPUT)|AUDIO GROUND'),
    ('COM', r'^(500 )?COM\b|INTERCOM|TRANSMIT INTERLOCK'),
    ('VOR/LOC indicator', r'^VOR|VLOC REMOTE|ILS ENERGIZE'),
    ('Glideslope indicator', r'GLIDESLOPE'),
    ('DME', r'DME'),
    ('Lighting', r'LIGHTING|\bLGT\b|LIGHTS|^DIM '),
    ('Temperature probe', r'TEMP'),
    ('Time mark', r'TIME MARK'),
    ('Power', r'POWER|\bPWR\b|GROUND|\bGND\b|VDC|V DC|VOLTS|^\+|^1[01]-3[03]V|AVIONICS MASTER|SV-BAT|KEEP ALIVE'),
    ('Discretes', r'.'),
]

AUDIO_PANEL = [
    ('Unused', UNUSED + r'|\(NC\)'),
    ('Lighting', r'LIGHTING|\bLGT\b|LIGHTS'),
    ('Power', r'AIRCRAFT POWER|AIRCRAFT GROUND|POWER GROUND|^GROUND$'),
    ('COM 1', r'COM ?1\b'),
    ('COM 2', r'COM ?2\b'),
    ('COM 3 / telephone', r'COM ?3\b|TEL\b|TELEPHONE'),
    ('Copilot', r'CO-?PILOT'),
    ('Pilot', r'PILOT'),
    ('Passengers', r'^PASS'),
    ('Music', r'MUSIC|PLAY KEY|PLAYBACK'),
    ('Speaker', r'SPKR|SPEAKER'),
    ('Marker beacon', r'MKR|MARKER|MM SENSE'),
    ('Receivers', r'NAV|ADF|DME|RCVR|AUX|UNSWITCHED|ALERT|ALT WRN|FAILSAFE'),
    ('Serial', r'RS-?232'),
    ('Control', r'.'),
]

NAV_COM = [
    ('Unused', UNUSED),
    ('Lighting', r'LIGHTING'),
    ('Power', r'PWR|A/C GROUND'),
    ('Glideslope', r'^GS '),
    ('Nav indicator', r'^NAV [+-]|COURSE DEVIATION|OBS RESOLVER|VOR/LOC COMPOSITE|LOC ENERGIZE|NAV IF AGC'),
    ('OBI', r'OBI'),
    ('DME', r'DME|RNAV|CHAN REQUEST'),
    ('RS-232', r'RS 232'),
    ('Audio', r'AUDIO (LO|IN)|OHM AUDIO|SUMMED AUDIO|AUX \d AUDIO|COMM AUD OLD|INTERCOM MIC (KEY|IN)'),
    ('COM', r'COM|MIC|INTERCOM|SIDETONE|TRANSMIT'),
    ('NAV audio', r'NAV AUD|AUDIO ALERT'),
    ('Discretes', r'.'),
]

EMS = [
    ('Unused', UNUSED),
    ('CHT / EGT', r'^(CHT|EGT)\d'),
    ('Thermocouples', r'THERMOCOUPLE|TC INPUT'),
    ('RPM', r'RPM'),
    ('Fuel flow', r'FUEL FLOW'),
    ('Manifold pressure', r'MANIFOLD'),
    ('Current', r'^AMPS'),
    ('Voltmeters', r'VOLTMETER'),
    ('General purpose inputs', r'GENERAL PURPOSE INPUT'),
    ('Sensor power', r'AUXILIARY POWER OUTPUT'),
    ('Signal ground', r'SIGNAL GROUND'),
    ('Discretes', r'.'),
]

SKYVIEW_DISPLAY = [
    ('Unused', UNUSED),
    ('USB', r'^USB'),
    ('Serial ports', r'SERIAL PORT'),
    ('Audio', r'AUDIO'),
    ('Lighting', r'^DIM '),
    ('Contact inputs', r'CONTACT INPUT'),
    ('Power', r'.'),
]

RULES = {
    'garmin-gma-340': AUDIO_PANEL, 'garmin-gma-345': AUDIO_PANEL, 'ps-engineering-pma8000bt': AUDIO_PANEL,
    'bendix-king-kx-155a': NAV_COM, 'bendix-king-kx-165a': NAV_COM,
    'dynon-sv-ems-220': EMS,
    'dynon-skyview-hdx-display': SKYVIEW_DISPLAY,
}
# A few pins the rules can't tell apart by name.
OVERRIDES = {
    ('trig-tc20', 'ALTITUDE OUT'): 'Discretes',
    ('trig-tc20', 'REMOTE ON'): 'Power',
    ('trig-tt22', 'POWER ON'): 'Power',
    ('trig-tt22', 'CONTROLLER POWER'): 'Controller bus',
    ('dynon-sv-ap-panel', 'MOTOR 1 A'): 'Trim motor',
    ('dynon-sv-ap-panel', 'MOTOR 1 B'): 'Trim motor',
    ('ack-e-04', 'GPS DATA VERIFY (TEST)'): 'Discretes',
    ('dynon-sv-adahrs-200', 'SKYVIEW EMS AUXILIARY VOLTAGE'): 'Power',
    ('ps-engineering-pma8000bt', 'MISC (AUX) LOGIC OUTPUT'): 'Control',
}
ORDER = ['Power', 'Lighting', 'Annunciators', 'Main indicator', 'Nav indicator', 'VOR/LOC indicator', 'Glideslope indicator',
         'Glideslope', 'OBI', 'COM', 'NAV audio', 'COM 1', 'COM 2', 'COM 3 / telephone', 'Receivers', 'Marker beacon',
         'Pilot', 'Copilot', 'Passengers', 'Music', 'Speaker', 'Control', 'Audio', 'DME', 'Altitude encoder',
         'ARINC 429', 'RS-232', 'Serial', 'Serial ports', 'RS-422', 'Controller bus', 'CAN bus', 'Ethernet', 'USB',
         'SkyView network', 'CHT / EGT', 'Thermocouples', 'RPM', 'Fuel flow', 'Manifold pressure', 'Current',
         'Voltmeters', 'General purpose inputs', 'Sensor power', 'Signal ground', 'Trim', 'Trim motor', 'Heading / course (29B, 29D)', 'Temperature probe',
         'Time mark', 'Contact inputs', 'Loopback', 'Config module', 'Discretes', 'Unused']

num = lambda s: int(m.group(1)) if (m := re.search(r'(\d+)\s*[AB]?\b(?!.*\d)', s)) else 0
def kind(s):
    if re.search(r'\b(OUT|TX)\b', s): return 0
    if re.search(r'\b(IN|RX|INPUT)\b', s): return 1
    return 2
ALT = ['A1', 'A2', 'A4', 'B1', 'B2', 'B4', 'C1', 'C2', 'C4', 'D4']
def within(group, func):
    f = func.upper()
    if group in ('RS-232', 'Serial', 'Serial ports', 'RS-422'):
        return (num(f), kind(f))
    if group in ('ARINC 429', 'Ethernet'):
        ab = 1 if re.search(r'B\b', f) else 0
        return (f.split('ARINC')[0].split('ETHERNET')[0], kind(f), num(f), ab)
    if group == 'Altitude encoder':
        m = re.search(r'\b([A-D][124])\b', f)
        return (ALT.index(m.group(1)) if m else 99,)
    return (0,)

def group_of(tid, func):
    f = func.upper().strip()
    if (tid, f) in OVERRIDES: return OVERRIDES[(tid, f)]
    if tid == 'garmin-gad-29' and '(GAD 29B/29D ONLY)' in f: return 'Heading / course (29B, 29D)'
    if tid == 'dynon-sv-ap-panel' and 'TRIM' in f and 'NO CONNECTION' not in f: return 'Trim'
    for g, pat in RULES.get(tid, GENERIC):
        if re.search(pat, f): return g
    return 'Discretes'

def convert(path, dry):
    t = json.load(open(path, encoding='utf-8'))
    if t.get('format', 1) >= 2: return None
    conns = [g['name'] if isinstance(g, dict) else g for g in t.get('groups', [])]
    pins = []
    for i, p in enumerate(t['pins']):
        q = {k: v for k, v in p.items() if k != 'group'}
        out = {'side': q.pop('side')}
        if p.get('group'): out['connector'] = p['group']
        out['group'] = group_of(t['id'], p.get('func', ''))
        out.update(q)
        pins.append((i, out))
    used = {o['group'] for _, o in pins}
    groups = [g for g in ORDER if g in used] + sorted(used - set(ORDER))
    # pins within a group in a useful order; the layout keeps file order within a connector's group
    pins.sort(key=lambda ip: (groups.index(ip[1]['group']), within(ip[1]['group'], ip[1].get('func', '')), ip[0]))
    t2 = {}
    for k, v in t.items():
        if k == 'format': t2[k] = 2
        elif k == 'groups':
            t2['connectors'] = [{'name': n} for n in conns]
            t2['groups'] = [{'name': g, 'hidden': True} if g == 'Unused' else {'name': g} for g in groups]
        elif k == 'pins': t2['pins'] = [o for _, o in pins]
        else: t2[k] = v
    if 'groups' not in t:
        t2['connectors'] = []
        t2['groups'] = [{'name': g, 'hidden': True} if g == 'Unused' else {'name': g} for g in groups]
        t2['pins'] = t2.pop('pins')
    if not dry:
        with open(path, 'w', encoding='utf-8', newline='\r\n') as f:
            json.dump(t2, f, indent=1, ensure_ascii=False)
            f.write('\n')
    return t2

if __name__ == '__main__':
    dry = '--dry' in sys.argv
    for path in sorted(glob.glob('resources/templates/*/*.json')):
        if path.endswith('index.json'): continue
        t2 = convert(path, dry)
        if not t2: continue
        print(f'\n## {t2["id"]}')
        for g in t2['groups']:
            fs = [p.get('func', '') for p in t2['pins'] if p['group'] == g['name']]
            print(f'  {g["name"]} ({len(fs)}): ' + ' | '.join(fs))
