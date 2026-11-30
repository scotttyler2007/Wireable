# Black box templates

Each `.json` file here is one piece of equipment (an LRU). In the app, press `/` to search these together with your own **My templates**, then click to place a templated black box.

Organise files by maker, e.g. `garmin/gns-430w.json`. `examples/sample-lru.json` is a made-up unit that only shows the format.

## Adding or changing a template

1. Add or edit the `.json` file (the format is below). You can also build the box in the app, use **Save as template…**, then download it from the `/` list (⤓).
2. From the repo root, run `node tools/index-templates.mjs`. This rebuilds `index.json`, which is the list the app reads, because a web page can't list a folder on GitHub Pages.
3. Commit both the template and `index.json`.

Take pin data from the equipment's installation manual, and say which manual and revision in `notes`. A wrong pin in a template becomes a wrong pin in every diagram built from it.

## Format

```json
{
  "wireable": "template",
  "format": 1,
  "id": "garmin-gns-430w",
  "name": "GNS 430W",
  "maker": "Garmin",
  "model": "GNS 430W",
  "partNumber": "",
  "version": "1.0",
  "keywords": ["gps", "nav", "com"],
  "label": "GNS 430W",
  "notes": "Source: installation manual, document number and revision",
  "groups": [{ "name": "P4001" }],
  "pins": [
    { "side": "L", "group": "P4001", "label": "1", "func": "AIRCRAFT POWER" }
  ]
}
```

- `wireable`, `name` and `pins` are required. Each pin needs `side` (`"L"` or `"R"`); `label` (the pin name) and `func` (its function) are optional.
- Pins are drawn top to bottom in the order listed, on their side.
- `groups` (optional) lists the connectors in order. A pin joins one with `"group": "P4001"`; a group's pins are kept together on one side, under its name. Add `"hideUnused": true` to a group to start it showing only wired pins.
- `version` is shown, small, beside the box's label, so a drawing records which revision of the template it was built from.
- `label` is the box's starting label; it defaults to `name`.
