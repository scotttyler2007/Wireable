# LRU redesign: first implementation, review notes

Status: **for review.** This compares the first build of `plans/design/lru.md` (draft 7) with the
doc. It is input for draft 8. The code is on branch `lru-redesign` and is not merged into main yet.

## 1. What was built

The build went in phases, each on its own branch and merged into `lru-redesign`:

| Phase                 | What it covers                                                                                                                                                                                                | Requirements                           |
|-----------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------|
| 1. Interactions       | Pin picking (click, `Ctrl` toggles, `Shift` runs), header and handle clicks pick pins, an inspector worked out from the pick, one-pin creation, `Ctrl`-drag detach, `Shift`-drag leave wires, `B` and `B` `B` | LRU-100…147, 150…154, 170…175, 180…182 |
| Projects              | IndexedDB store, project panel, project files, folders (Chrome and Edge), in-app dialogs                                                                                                                      | PRJ-1…8, 10                            |
| 2a. Data model        | Template format 3: connectors as parts, every contact, 7 directions, signal type, state, limits, lead color, sub-groups, links                                                                                | LRU-10…14, 20…28, 30…43                |
| 2b. Linking           | Linked LRUs lock their reference data; job overrides with Reset; Edit template in place; compare with the template; Save as template links the box                                                            | LRU-1…3, 27, TPL-1…13                  |
| 3. Checks             | Direction, type, pairs and shields, required pins, gauge, template differences; the Checks panel with Acknowledge                                                                                             | LRU-80…86                              |
| 4a. Panels and output | Pin table and interconnect table, page markers, print to Letter, PDF, CSV                                                                                                                                     | LRU-56…58, 160…166                     |
| 4b. Views             | Tabs beside the master, a new view from a selection or from a view, each view's own layout, interconnect diagram, connector face, power and ground map                                                        | LRU-52…54, 60…68                       |

The 29 repo templates were converted to format 3 (`tools/upgrade-templates-3.mjs`).

## 2. Decisions the build made that the doc doesn't settle

Each needs a yes, a change or a new requirement in draft 8.

1. **Editing inside a view.**
    - A view keeps only positions and routes, and every other edit goes straight to the master.
    - Layout stays in the view: unit position, rotate, mirror, "Turn round", wire and cable routes, label places.
    - Data goes to the master: labels, pin functions and fields, connector and group fields, wire color and gauge, acknowledgements. So a pin's
      function can be fixed from a connector face.
    - Structure is blocked with a hint: adding or deleting parts, wires, cables or pins, and changing a wire's ends. Connections are made only on the
      Master tab (LRU-50).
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
6. **New, Demos and Open close an open project** (after saving it) and give a one-off drawing (PRJ-1). With unsaved one-off work, the in-app dialog
   offers Save to file, Make a project, Discard or Cancel.
7. **`Ctrl`-drag on a splice** takes it off the wire it sits on: that wire keeps its route, and the splice carries its branch wires away as a free
   junction (LRU-103, "every kind of object").
8. **Marquee direction (LRU-122, 123).** Only up versus down decides window or crossing selection, so a down-left drag also selects only what's fully
   inside.
9. **Duplicate reference designators** get a warning but aren't prevented (warn, don't block).
10. **Pin numbers beyond the contact count.** For example, the demo's J1 uses pins up to 32 but can be set to DB-25. Nothing warns. Should a check
    flag it?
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
- **Part 10 and 8.6:** a selected part's empty circles are no longer blue, and the placement ghost's pins are empty circles. Bend handles, the
  selection box and box outlines are rounded. Cursors are grab and plus. Three panels got their missing help bubbles.

Then the rest was finished:

- **LRU-150:** "Open source" on the LRU panel. With a link (the new optional `source.url`, http or https only) it opens the document. Without one, a
  dialog shows the title, document number, revision, table and the template notes, with **Copy document number**. It is greyed out when the template
  names no source.
- **LRU-110, 115, 119 and 8.3:** dragging pins, a connector or a group no longer moves them live. They stay in place, faded, while a rounded accent
  line marks where they will land. The move happens on release, as one undo step. A drag that changes nothing adds no step.
- **LRU-4:** each LRU has its own unit part number, mod level and configuration settings (one per line). The part number and mod level also show in
  the pin table's LRU header.

Decisions these fixes made:

- **The hidden-pin count** takes one extra row at the bottom of the box, and counts pins hidden for any reason.
- **The tooltip** lists the far ends, or "Not connected".
- **Drag line:** the pointer's row is measured against the pins as they are drawn now, so the line sits where the pointer is.
- **"Open source" without a link** shows the source instead of searching the web for it.
- **The configuration settings** are free text, one per line, rather than a field per setting.

### Template data

`tools/fill-templates.mjs` filled the 29 repo templates. Running it again changes nothing, and each template went to version 1.1.

- **LRU-5 sources:** 28 of 29 are filled in from each template's notes. The made-up sample has none. No document numbers or links were invented, so no
  template has a link yet.
- **LRU-14 connector parts:** 21 of 29 connectors have all three part numbers. The rest are partial where the research found nothing or the manual
  contradicts itself:
    - the Dynon backshells;
    - the A-30, E-04, KX 155A/165A and PMA8000BT parts;
    - the GTX 327's crimp contact and gender, where Table 3-1 and Figure B-2 disagree.
      The gaps are listed in `plans/research/connector-data.md`.
- **LRU-35 group colors:** every group has one, chosen by function so the same function is the same color in every template:

  | Color | Function |
    |---|---|
  | red | power |
  | brown | signal ground |
  | yellow | lighting |
  | green | audio |
  | blue | ARINC 429 |
  | violet | serial |
  | teal | buses |
  | orange | discretes |
  | pink | analog |
  | grey | unused |

- **LRU-40, 42 links:** 162 pairs, 15 triples and 31 TX/RX pairs, found from the function text.
- **LRU-41 shields:** there are no shield links, because no template has a shield or drain pin.
- **LRU-32 groups:** the groups still need a check against the manuals, which aren't in the repo (only the S-TEC ones are). `plans/templates.md` lists
  the most likely errors, template by template. Two were fixed: in the G5 and GMU 11, "Config module" held only a strap input, so it was renamed
  Discretes.

## 4. Testing

Every change was tried in the browser on the Avionics demo with a GTX 345 placed from its template. Also checked:

- **Print and PDF pages:** the drawing with its title block, the pin table and the interconnect table, rendered from the generated print pages.
- **CSV:** both tables.
- **View tabs:** renaming, reordering (kept after a reload) and **Turn round**.

Not tested:

- **The browser's own print dialog**, and so the saved PDF itself.
- **Saving a project to a folder**, which opens the operating system's folder picker.
