# LRU redesign: first implementation, review notes

Status: **for review.** This compares the first build of `plans/design/lru.md` (draft 7) with the
doc. It is input for draft 8. The code is on branch `lru-redesign` and is not merged into main yet.

## 1. What was built

The build went in phases, each on its own branch and merged into `lru-redesign`:

| Phase | What it covers | Requirements |
|---|---|---|
| 1. Interactions | Pin picking (click, `Ctrl` toggles, `Shift` runs), header and handle clicks pick pins, an inspector worked out from the pick, one-pin creation, `Ctrl`-drag detach, `Shift`-drag leave wires, `B` and `B` `B` | LRU-100…147, 150…154, 170…175, 180…182 |
| Projects | IndexedDB store, project panel, project files, folders (Chrome and Edge), in-app dialogs | PRJ-1…8, 10 |
| 2a. Data model | Template format 3: connectors as parts, every contact, 7 directions, signal type, state, limits, lead color, sub-groups, links | LRU-10…14, 20…28, 30…43 |
| 2b. Linking | Linked LRUs lock their reference data; job overrides with Reset; Edit template in place; compare with the template; Save as template links the box | LRU-1…3, 27, TPL-1…13 |
| 3. Checks | Direction, type, pairs and shields, required pins, gauge, template differences; the Checks panel with Acknowledge | LRU-80…86 |
| 4a. Panels and output | Pin table and interconnect table, page markers, print to Letter, PDF, CSV | LRU-56…58, 160…166 |
| 4b. Views | Tabs beside the master, a new view from a selection or from a view, each view's own layout, interconnect diagram, connector face, power and ground map | LRU-52…54, 60…68 |

The 29 repo templates were converted to format 3 (`tools/upgrade-templates-3.mjs`).

## 2. Decisions the build made that the doc doesn't settle

Each needs a yes, a change or a new requirement in draft 8.

1. **Editing inside a view.**
   - A view keeps only positions and routes, and every other edit goes straight to the master.
   - Layout stays in the view: unit position, rotate, mirror, "Turn round", wire and cable routes, label places.
   - Data goes to the master: labels, pin functions and fields, connector and group fields, wire color and gauge, acknowledgements. So a pin's function can be fixed from a connector face.
   - Structure is blocked with a hint: adding or deleting parts, wires, cables or pins, and changing a wire's ends. Connections are made only on the Master tab (LRU-50).
   - Undo in a view covers the view's own edits. Back on the master, one undo step takes back everything the view changed there.
   - Closing a view can't be undone; a confirmation comes first.
2. **`V` makes a new view.** The suggested type follows the selection:
   - picked connector pins → connector face
   - LRUs or wires → interconnect diagram
   - nothing selected → power and ground map of every LRU
   A small dialog offers every valid type. With no project open, `V` offers "Make a project" first (LRU-68).
3. **Interconnect layout (LRU-52).**
   - Units sit in a row in their left-to-right order on the master, with the end units' pins turned to face in.
   - Wires get square routes. Cables get level bands.
   - One LRU alone brings in every LRU it's wired to.
   - Parts joined pin to pin with no wire aren't followed into a view.
4. **Power and ground map (LRU-54).**
   - A pin counts as power or ground by its direction or signal type, or because it reaches a breaker, fuse, source or ground.
   - A bus shows only if the master has one beyond the breaker.
5. **Connector face (LRU-53).**
   - Contacts are filled in the group color when connected and drawn as an empty circle when not; grey means nothing uses the contact.
   - Clicking a contact picks its pin.
   - A type with no standard face lists its contacts in order.
6. **New, Demos and Open close an open project** (after saving it) and give a one-off drawing (PRJ-1). With unsaved one-off work, the in-app dialog offers Save to file, Make a project, Discard or Cancel.
7. **`Ctrl`-drag on a splice** takes it off the wire it sits on: that wire keeps its route, and the splice carries its branch wires away as a free junction (LRU-103, "every kind of object").
8. **Marquee direction (LRU-122, 123).** Only up versus down decides window or crossing selection, so a down-left drag also selects only what's fully inside.
9. **Duplicate reference designators** get a warning but aren't prevented (warn, don't block).
10. **Pin numbers beyond the contact count.** For example, the demo's J1 uses pins up to 32 but can be set to DB-25. Nothing warns. Should a check flag it?
11. **Changing a connector's type adds its missing contacts** as unused pins (LRU-11). The pick and the Connector panel stay on the whole connector.

## 3. Gaps still open

### Code

An audit read the code behind every Must and Should requirement. It found 8 partial and 1 missing. All the code ones are now fixed and merged:

- **LRU-136:** with one LRU selected, `Ctrl` `A` picks all its pins.
- **LRU-153:** the pin panel shows its wire and far end, with "Jump to the far end".
- **LRU-76:** a "+N hidden" count is drawn on the box.
- **LRU-107:** hovering a connection mark shows a tooltip.
- **LRU-110, 115, 119:** `Esc` cancels any drag with no undo step.
- **LRU-42:** a TX/RX check, at info level.
- **Part 10 and 8.6:** a selected part's empty circles are no longer blue, and the placement ghost's pins are empty circles. Bend handles, the selection box and box outlines are rounded. Cursors are grab and plus. Three panels got their missing help bubbles.

Still open in code:

- **LRU-150:** there's no "Open the source document" action. It waits on templates having a structured source (LRU-5).
- **LRU-110:** a pin drag moves the pins live. There's no ghost or insertion line as 8.3 describes. Is live movement acceptable?

Decisions these fixes made:

- **The hidden-pin count** takes one extra row at the bottom of the box, and counts pins hidden for any reason.
- **The tooltip** lists the far ends, or "Not connected".

### Template data (content work, not code)

- **LRU-5:** none of the 29 templates has a structured `source` yet. Their sources are only in free notes.
- **LRU-32:** the groups were assigned by script and haven't been reviewed against the manuals.
- **LRU-35, 40, 41:** no template has group colors, pairs or shields yet. 13 of 29 have sub-groups.
- **LRU-14:** mating plugs, crimp contacts and backshells are in `plans/research/connector-data.md` (61 connectors: 26 full, 24 partial, 11 not found). They haven't been written into the templates yet.

### Should items left partial

- **LRU-4:** there is only a free-text Job notes field. There are no structured fields for configuration settings, part number or mod level.

## 4. Not tested

- Printing and PDF were built but not run end to end: Ctrl+P handling depends on the browser.
- Saving a project to a folder needs Chrome or Edge's folder access and wasn't tried.
- Dragging and renaming view tabs, and the "Turn round" button, weren't driven with the mouse.
