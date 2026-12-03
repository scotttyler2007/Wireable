# Black box templates

Each `.json` file here is one piece of equipment (an LRU). In the app, press `/` to search these together with your own **My templates**, then click to place a templated black box.

Files are organised by maker, e.g. `garmin/gtx-345.json` or `bendix-king/kx-155a.json`. `examples/sample-lru.json` is a made-up unit that only shows the format. [`plans/templates.md`](../../plans/templates.md) lists what's here, where each pinout came from, and the manuals still needed for units not yet added.

## Adding or changing a template

1. Add or edit the `.json` file (the format is below). You can also build the box in the app, select it and use **Save as template…** (it goes to My templates), then download it from the `/` list with ⤓.
2. From the repo root, run `node tools/index-templates.mjs`. This rebuilds `index.json`, the list the app reads (a web page can't list a folder on GitHub Pages). It reports any file it skips.
3. Commit both the template and `index.json`.

Take pin data from the equipment's installation manual, and name the manual, its document number and revision, and the table or figure in `notes`. A wrong pin in a template becomes a wrong pin in every diagram built from it. If you could only check some connectors or pins, include just those and say so in `notes`.

## Format

```json
{
  "wireable": "template",
  "format": 2,
  "id": "example-co-xr-1",
  "name": "XR-1",
  "maker": "Example Co.",
  "model": "XR-1 radio",
  "partNumber": "000-0001-00",
  "version": "1.0",
  "keywords": ["com", "radio"],
  "label": "XR-1",
  "notes": "Made-up unit, for the format only. A real template names its source here: Source: XR-1 installation manual 000-0002-00 Rev C, Table 4-1, J1.",
  "connectors": [{ "name": "J1" }],
  "groups": [{ "name": "Power" }, { "name": "Audio" }, { "name": "Unused", "hidden": true }],
  "pins": [
    { "side": "L", "connector": "J1", "group": "Power", "label": "1", "func": "AIRCRAFT POWER", "dir": "in", "color": "RED" },
    { "side": "L", "connector": "J1", "group": "Power", "label": "2", "func": "POWER GROUND", "color": "BLK" },
    { "side": "R", "connector": "J1", "group": "Audio", "label": "3", "func": "AUDIO OUT", "dir": "out", "color": "WHT/BLU" },
    { "side": "R", "connector": "J1", "group": "Unused", "label": "4", "func": "SPARE" }
  ]
}
```

**Required:** `wireable` (always `"template"`), `name`, and `pins`.

**About the unit:**
- `id`: a unique id. It defaults to the maker and name, e.g. `garmin-g5`.
- `maker`, `model`, `partNumber` and `keywords` are searched by `/`, along with `name`.
- `label`: the box's starting label. It defaults to `name`.
- `version`: the template's own revision, not the equipment's. It's shown small beside the box's label, so a drawing records which revision of the template it was built from. Raise it when you change pins.
- `notes`: where the pinout came from, and anything an installer should know. A placed box keeps a copy, shown in the inspector under **Notes**.
- `format`: the template format, currently `2`. The app refuses a template from a newer format. Format 1 files (connectors listed as `groups`, each pin's connector as its `group`) still load.
- `hideUnused` (optional): `true` starts the box showing only pins with a wire.

**Pins** each say which connector and group they're in; the app works out where they go (see **Layout**). Each pin has:
- `side`: `"L"` or `"R"` (required).
- `label`: the pin name, e.g. `"12"` or `"P1001-12"`.
- `func`: its function, e.g. `"AIRCRAFT POWER"`.
- `dir` (optional): `"in"` or `"out"` draws an arrow on the pin's leader. Leave it out for power returns, grounds, spares, and anywhere the manual doesn't say.
- `color` (optional): the color of the wire that lands on this pin in the maker's harness, e.g. `"RED"` or `"WHT/BLU"` (base color / tracer). Use the app's codes where they fit: BLK, BRN, RED, ORN, YEL, GRN, BLU, VIO, GRY, WHT, PNK, TAN. Any other text (e.g. `"LT BRN"`) is kept as written. It's shown, and can be edited, in a pin's inspector.
- `connector` (optional): the name of the connector (the plug) the pin is on.
- `group` (optional): the name of its functional group: what it's for, e.g. `"Power"`, `"RS-232"`, `"Main indicator"`.

**Connectors.** `connectors` (optional) lists the connectors in the order they're drawn. A pin naming a connector that isn't listed adds it at the end.

**Groups.** `groups` (optional) lists the functional groups in the order they're drawn inside each connector. Add `"hidden": true` to a group to start it hidden: its pins stay in the template (so the pinout is complete) but aren't drawn until someone unticks **Hide**, or wires one. Put spare, reserved and no-connect pins in a hidden group called `Unused`. A pin naming a group that isn't listed adds it at the end.

**Layout.** On each side, pins are drawn connector by connector, in `connectors` order (pins in no connector last). Inside each connector they're drawn group by group, in `groups` order (ungrouped pins last), with a blank row between groups. Within one connector's share of a group, pins keep the order they're listed in, so list them in the order that reads best (an RS-232 port's OUT, IN and GND together, the altitude code A1 to D4). A connector can have pins on both sides of the box: for example power, ground and inputs on the left and outputs on the right. Each side then draws its own outline with the connector's name. A group can span connectors: it gets a run in each.

`tools/group-templates.py` converted the format 1 templates, sorting pins into groups by rules on their function text. Check its groups against the manual when you next touch a template.
