# Black box templates

Each `.json` file here is one piece of equipment (an LRU). In the app, press `B` to search these together with your own **My templates**, then click to place a linked LRU.

Files are organised by maker, e.g. `garmin/gtx-345.json` or `bendix-king/kx-155a.json`. `examples/sample-lru.json` is a made-up unit that only shows the format. [`plans/templates.md`](../../plans/templates.md) lists what's here, where each pinout came from, and the manuals still needed for units not yet added.

## Adding or changing a template

1. Add or edit the `.json` file (the format is below). You can also do it in the app: build a box from scratch and use **Save as template…** in its panel, or place a template and use **Edit template**, then **Save template** (a new version, in My templates, with the same `id`). Then export it from the `B` search with its export button and put the file here.
2. From the repo root, run `node tools/index-templates.mjs`. This rebuilds `index.json`, the list the app reads (a web page can't list a folder on GitHub Pages). It reports any file it skips.
3. Commit both the template and `index.json`.

Take pin data from the equipment's installation manual, and name the manual, its document number and revision, and the table or figure in `source` (and in `notes`, for people reading the file). A wrong pin in a template becomes a wrong pin in every diagram built from it. If you could only check some connectors or pins, include just those and say so in `notes`.

## Format

```json
{
  "wireable": "template",
  "format": 3,
  "id": "example-co-xr-1",
  "name": "XR-1",
  "maker": "Example Co.",
  "model": "XR-1 radio",
  "partNumber": "000-0001-00",
  "version": "1.0",
  "keywords": ["com", "radio"],
  "label": "XR-1",
  "notes": "Made-up unit, for the format only. A real template names its source here: Source: XR-1 installation manual 000-0002-00 Rev C, Table 4-1, J1.",
  "source": { "title": "XR-1 Installation Manual", "document": "000-0002-00", "revision": "C", "ref": "Table 4-1" },
  "connectors": [
    { "name": "J1", "type": "DE-9", "gender": "pins", "contacts": 9, "plug": "000-0003-09", "crimp": "000-0004-00", "backshell": "000-0005-00" }
  ],
  "groups": [
    { "name": "Power", "color": "red" },
    { "name": "Serial", "color": "violet", "subs": [{ "name": "Port 1" }] },
    { "name": "Unused", "hidden": true }
  ],
  "pins": [
    { "side": "L", "connector": "J1", "group": "Power", "label": "1", "func": "AIRCRAFT POWER", "dir": "pwrin", "sig": "power", "volt": "14/28 V", "amp": "1.5 A", "gauge": "22", "lead": "RED" },
    { "side": "L", "connector": "J1", "group": "Power", "label": "2", "func": "POWER GROUND", "dir": "gnd", "sig": "ground", "lead": "BLK" },
    { "side": "R", "connector": "J1", "group": "Serial", "sub": "Port 1", "label": "3", "func": "RS-232 OUT 1", "dir": "out", "sig": "rs232" },
    { "side": "R", "connector": "J1", "group": "Serial", "sub": "Port 1", "label": "4", "func": "RS-232 IN 1", "dir": "in", "sig": "rs232" },
    { "side": "R", "connector": "J1", "group": "Serial", "label": "5", "func": "SIGNAL GROUND", "dir": "gnd", "sig": "ground" },
    { "side": "R", "connector": "J1", "group": "Unused", "label": "6", "func": "CONFIGURABLE INPUT 1", "state": "config", "opts": ["SQUAT SWITCH", "EXTERNAL STANDBY"] },
    { "side": "R", "connector": "J1", "group": "Unused", "label": "7", "func": "SPARE", "state": "unused" }
  ],
  "links": [
    { "kind": "txrx", "pins": [["J1", "3"], ["J1", "4"]] }
  ]
}
```

Pins 8 and 9 aren't listed: the connector has 9 contacts, so the app adds them, unused, in the Unused group.

**Required:** `wireable` (always `"template"`), `name`, and `pins`.

**About the unit:**
- `id`: a unique id. It defaults to the maker and name, e.g. `garmin-g5`, but once a template exists its id never changes, even if its name does: a placed LRU finds newer versions of its template by id. The app gives a new template from **Save as template…** an id no other template has.
- `maker`, `model`, `partNumber` and `keywords` are searched by `/`, along with `name`.
- `label`: the box's starting label. It defaults to `name`.
- `version`: the template's own revision, not the equipment's, as numbers separated by dots (`1.0`, `1.1`, `2.0`; `1.10` comes after `1.9`). It's shown small beside the box's label, so a drawing records which revision of the template it was built from. Raise it whenever you change the template: **Compare with template** offers a placed LRU the changes of any version newer than its own. **Save template** in the app raises it for you.
- `notes`: where the pinout came from, and anything an installer should know. A placed LRU keeps a copy, shown from its panel with **Template notes**.
- `source` (optional): the manual the pinout came from, as `title`, `document` (its number), `revision` and `ref` (the table or figure), e.g. `{ "title": "GTX 345 Installation Manual", "document": "190-01499-02", "revision": "13", "ref": "Table 4-2" }`. Optionally `url`: where the document is online (http or https), opened by **Open source** on a placed LRU. A placed LRU shows the source in its panel. Leave out any part the manual doesn't give.
- `format`: the template format, currently `3`. The app refuses a template from a newer format. Older files still load: format 2 (no connector types, sub-groups, links or pin fields beyond `dir` and `color`; `color` is read as `lead`), and format 1 (connectors listed as `groups`, each pin's connector as its `group`).
- `hideUnused` (optional): `true` starts the box showing only pins with a wire.

**Pins** each say which connector and group they're in; the app works out where they go (see **Layout**). Each pin has:
- `side`: `"L"` or `"R"` (required).
- `label`: the pin name, e.g. `"12"` or `"P1001-12"`.
- `func`: its function, e.g. `"AIRCRAFT POWER"`.
- `connector` (optional): the name of the connector (the plug) the pin is on.
- `group` (optional): the name of its functional group: what it's for, e.g. `"Power"`, `"RS-232"`, `"Main indicator"`.
- `sub` (optional): the name of a sub-group inside `group`, e.g. `"Port 1"` of `"RS-232"`.
- `dir` (optional): the pin's direction, as the manual gives it: `"in"`, `"out"`, `"bidir"` (both), `"pwrin"` (power in), `"pwrout"` (power out), `"gnd"` (ground) or `"passive"`. In and out draw an arrow on the leader, bidir draws both. Leave it out where the manual doesn't say.
- `sig` (optional): the signal type: `power`, `ground`, `lighting`, `discrete-in`, `discrete-out`, `analog`, `audio`, `arinc429-a`, `arinc429-b`, `rs232`, `rs422` (RS-422/485), `can`, `ethernet`, `usb`, `rf`, `synchro`, `shield` or `other`. It's data only: it never colors the drawing.
- `state` (optional): `"unused"`, `"reserved"`, `"nc"` (no connect) or `"config"` (configurable). Left out, the pin is used.
- `req` (optional): `true` when the pin must be connected for the unit to work.
- `volt`, `amp`, `gauge` (optional): the voltage, the current and the wire gauge (e.g. `"22"`, shown as 22ga), as text, e.g. `"28 V"`, `"3 A"`, `"22"`.
- `lead` (optional): the color of the wire that lands on this pin in the maker's harness, or of a flying lead, e.g. `"RED"` or `"WHT/BLU"` (base color / tracer). Use the app's codes where they fit: BLK, BRN, RED, ORN, YEL, GRN, BLU, VIO, GRY, WHT, PNK, TAN. Any other text (e.g. `"LT BRN"`) is kept as written. Format 2 called this `color`.
- `notes` (optional): anything about this one pin.
- `opts` (optional): for a configurable pin, the functions it can be set to, e.g. `["SQUAT SWITCH", "EXTERNAL STANDBY"]`. In a drawing, the chosen (or written-in) function is shown on the box with a small "cfg" mark.

**Connectors.** `connectors` (optional) lists the connectors in the order they're drawn. A pin naming a connector that isn't listed adds it at the end. Besides `name`, a connector can say:
- `type`: a standard shell, `DE-9`, `DA-15`, `DB-25`, `DC-37`, `DD-50`, `DE-15HD`, `DA-26HD`, `DB-44HD`, `DC-62HD` or `DD-78HD`, or `"other"`, or `"flying"` (flying leads, no connector).
- `gender`: the unit's own connector: `"pins"` (male), `"sockets"` (female), `"edge"` (a card edge) or `"none"`.
- `contacts`: how many contacts it has (a standard type gives its own count). Every contact exists: any the template doesn't list are added as unused pins in the hidden `Unused` group.
- `contactNames` (optional): the contacts' names, for a connector not numbered 1 to n (a card edge's `1`...`25`, `A`...`Z`, say).
- `rot`: `180` when the maker draws the face turned over (wide side down).
- `plug`, `crimp`, `backshell`: the part numbers of the mating plug, its crimp contact and its backshell, as the manual gives them. Leave out any the manual doesn't give: never guess one.
- `notes`: anything else (connector kits, other contact sizes, where the facts came from).
- `hidden`: `true` starts the connector's pins hidden.

**Groups.** `groups` (optional) lists the functional groups in the order they're drawn inside each connector. Add `"hidden": true` to a group to start it hidden: its pins stay in the template (so the pinout is complete) but aren't drawn until someone unticks **Hide**, or wires one. Put spare, reserved and no-connect pins in a hidden group called `Unused`. A pin naming a group that isn't listed adds it at the end. A group can have:
- `color`: `red`, `orange`, `yellow`, `green`, `teal`, `blue`, `violet`, `pink`, `brown` or `gray`. It's the only color a box uses: the group's sub-group bars and name are drawn in it.
- `subs`: its sub-groups, one level deep, in the order they're drawn, e.g. `[{ "name": "Port 1" }, { "name": "Port 2" }]` (each may be `"hidden": true`). A sub-group's pins are drawn together, with a thin bar beside them; the group's pins in no sub-group (a shared ground, say) come after its sub-groups.

**Links** (optional) tie pins together. Each names its pins by connector and number, `["J1", "12"]` (or just `"12"` for a pin in no connector):
- `{ "kind": "pair", "pins": [a, b] }` and `{ "kind": "triple", "pins": [a, b, c] }`: twisted wires, in order.
- `{ "kind": "txrx", "pins": [tx, rx] }`: a transmit and receive pair.
- `{ "kind": "shield", "pins": [signal pins...], "shield": drain, "end": "unit" }`: a shield over the signal pins, its drain on `shield`, terminated at `"unit"`, `"far"` or `"both"` ends.

**Layout.** On each side, pins are drawn connector by connector, in `connectors` order (pins in no connector last). Inside each connector they're drawn group by group, in `groups` order (ungrouped pins last), with a blank row between groups. Within one connector's share of a group, pins keep the order they're listed in, so list them in the order that reads best (an RS-232 port's OUT, IN and GND together, the altitude code A1 to D4). A connector can have pins on both sides of the box: for example power, ground and inputs on the left and outputs on the right. Each side then draws its own outline with the connector's name. A group can span connectors: it gets a run in each.

**What a template doesn't hold.** A drawing's own changes to a placed LRU (its label, reference designator, layout, hidden parts, a pin's function or notes, pins marked unused, configured functions) are *overrides*, kept in the drawing with a copy of the template version it was placed from, never in the template. So a template only ever holds the reference data from the manual, and `label`, `hideUnused`, `hidden` and `side` are only where a new LRU starts.

`tools/group-templates.py` converted the format 1 templates, sorting pins into groups by rules on their function text. `tools/upgrade-templates-3.mjs` took them to format 3: connector facts from `plans/research/connector-data.md`, and signal types, states and sub-groups by rules on the function text. Check its groups, signal types and sub-groups against the manual when you next touch a template.

`tools/fill-templates.mjs` then added each template's `source` (read from its notes), the group colors below, and links found by rules on the function text: twisted pairs (HI/LO or RETURN, A/B, +/−, CAN-H/L, an indicator's +LEFT/+RIGHT, +TO/+FROM, +UP/+DOWN and +FLAG/−FLAG, a thermocouple's two leads), stereo triples (L, R and LO) and RS-232 TX/RX complements. Check the links against the manual's wiring diagrams too.

**Group colors by function.** Give the same function the same color in every template, so boxes read alike:

| Color | Groups |
|---|---|
| red | Power, sensor power, trim motor |
| brown | Signal ground |
| yellow | Lighting |
| green | Audio: COM, NAV audio, receivers, marker beacon, pilot, copilot, passengers, music, speaker |
| blue | ARINC 429 |
| violet | RS-232, RS-422, serial ports |
| teal | Buses: CAN, Ethernet, USB, SkyView network, Trig controller bus, config module, OBI, DME |
| orange | Discretes: contact inputs, annunciators, audio panel control, altitude encoder, time mark, loopback, trim switches |
| pink | Analog: CDI and nav indicators, glideslope, heading/course, temperature probe, engine sensors |
| gray | Unused |
