# LRUs, connectors, groups and pins: design

Status: **draft 7, first build done; review issues in part 16.** The first build is merged; `plans/design/lru-review-1.md` compares it with this document. The current app is the starting point; where it already does something right, this document says so and keeps it.

This is the first part of a unified design for the whole app. Once LRUs work as described here, the same UI rules (part 10) extend to wires, cables, parts and sheets.

Requirement IDs (`LRU-…`) are stable, so they can be cited in reviews, commits and issues. Priority: **Must** is needed for the redesign to ship, **Should** follows soon after, **Later** keeps the design open for it.

---

## 1. Why this matters

LRUs and their pin assignments are the core of the app's value. A wrong pin in a drawing is a wrong pin in the aircraft.

Manuals present the same pin data several ways: a master pin table per connector, a connector face drawing (front and rear) with groups colored, and interconnect drawings of two units side by side. Each is the best a static page can do, and none covers every configuration. The app bridges the idealized manual and the real job:

- **References are key.** Layout, grouping and order come from the manufacturer's data by default, so a drawing reads the way the team already expects.
- **Customization is key.** Every installation differs, so every default can be overridden per job, and the override is kept.
- **They coexist.** The app always knows what came from the reference and what the user changed, and it can show the difference.
- **No pen and paper.** Discrepancies are caught and corrected in the app, not by marking up printed pages.

## 2. Principles

1. **One source of truth.** There is one master build per project. Every view, list and export comes from it, so they can't disagree.
2. **Data first, drawing second.** A pin's identity and properties live in the data. Its position on the drawing is derived from that data, plus the user's overrides.
3. **Traceable.** Every template value can be traced to its source document, revision and table or figure.
4. **Warn, don't block.** The app flags problems but never prevents drawing. Every warning can be acknowledged, with a note, and the acknowledgement is kept.
5. **Same action, same gesture.** One interaction model throughout the app (part 10).

## 3. Who uses it, and for what

All four uses are in scope:

| Use | What it needs most |
|---|---|
| Install wiring diagrams | Clear, correctly ordered boxes, readable at print size |
| Wire and pin lists | Complete data: every contact, wire, gauge, color and end point |
| Checking against manuals | Source traceability, and showing reference versus as-built |
| Planning and quoting | Fast placement, and connections drawn before every pin is decided |

## 4. Glossary

- **LRU (unit):** one piece of equipment in the project, such as "GTX 345 #1". It is created from a template or from scratch.
- **Template:** the reference data for a model: its connectors, contacts, groups and source documents.
- **Connector:** a physical connector on the unit (J1, P3251). It has a type and every one of its contacts.
- **Contact:** a numbered position in a connector, whether or not anything uses it.
- **Pin:** a contact's function on this unit: name, signal type, direction and notes. Pin and contact are one-to-one. "Pin" is the word used in the UI.
- **Group:** a functional set of pins (power, RS-232, ARINC 429 in, unused). A group can span connectors and can hold one level of sub-groups.
- **Sub-group:** a set of pins inside a group that always stay together, such as RS-232 Port 1 (in, out, ground).
- **Link:** a relationship between pins: a twisted pair or triple, a shield and its drain, or a TX matched with an RX.
- **Master build:** the single canvas holding every unit and connection in the project.
- **View:** a saved pictorial page drawn from part of the master build, such as two units' interconnect or a connector face. Its layout is its own, but its content is never edited apart from the master (part 6).
- **Panel:** a table opened beside a view, listing the pins or connections of what that view shows.
- **Override:** a per-job change to a reference default.

## 5. Data model

### 5.1 Unit

| ID | Requirement | Priority |
|---|---|---|
| LRU-1 | A unit has a reference designator (unique in the project), a display label, a make and model, and a link to its template and template version. | Must |
| LRU-2 | A unit created from a template keeps a link to it. The app can show the differences from the template and offer the newer template version's changes, one by one, but never applies them silently. *(Today editing a template never changes drawings; keep that, and add the comparison.)* | Must |
| LRU-3 | A unit can also be built from scratch, and saved as a template ("My templates"), as now. | Must |
| LRU-4 | Per-unit installation notes, configuration settings (for example "RS-232 1 set to MapMX") and part numbers or mod level. | Should |
| LRU-5 | A template records its source: the manual's title, document number, revision and table or figure. There is no "verified by" sign-off (Q5). | Must |

### 5.2 Connector

| ID | Requirement | Priority |
|---|---|---|
| LRU-10 | A connector is a physical part: a reference (J1, P3251), a connector type (D-sub 15, 44HD, 62HD, circular and so on), a gender, and a contact count and layout. | Must |
| LRU-14 | The harness side is a property of the connector, not a separate part (Q3): the mating plug's part number, its crimp contact part number and its backshell part number. Templates take them from the manual's connector kit table where the manual gives one. | Must |
| LRU-11 | Every contact exists in the data, even unused ones. "Unused", "reserved" and "no connect" are explicit pin states, not missing pins. | Must |
| LRU-12 | The connector type defines the face layout (rows and the position of each contact), so a face drawing can be generated (LRU-53). | Must |
| LRU-13 | Shield termination and keying are recorded. | Later |

### 5.3 Pin

| ID | Requirement | Priority |
|---|---|---|
| LRU-20 | Identity: connector and contact number. These never change when the pin moves on the drawing. | Must |
| LRU-21 | Name and function text as the manual writes them (for example "RS-232 OUT 1"). | Must |
| LRU-22 | Direction: in, out, bidirectional, power in, power out, ground, or passive. *(Today: in, out, bidirectional.)* | Must |
| LRU-23 | Signal type from a fixed, extendable list: power, ground, lighting, discrete in or out, analog, audio, ARINC 429 (A or B), RS-232, RS-422 or 485, CAN, Ethernet, USB, RF or coax, synchro, and so on. The type is data: it drives checks, tables and filtering, and gives no color on the drawing (Q7; color belongs to groups, LRU-35). | Must |
| LRU-24 | Pin state: used, unused, reserved, no connect, or configurable. | Must |
| LRU-25 | Notes: the manual's footnotes, "active low", "configurable", and whether the pin is required for the unit to work. | Must |
| LRU-26 | Electrical limits: voltage, current and recommended wire gauge, where the manual gives them. | Should |
| LRU-27 | Per-job overrides to name, notes or state are stored as overrides, so the reference value stays visible (LRU-2). | Must |
| LRU-28 | **Configurable pins** (Q6): the pin lists its possible functions from the manual. Until one is chosen, it shows the manual's generic name. Once the user picks one for this LRU, it shows that function with a "configured" mark. If the manual's list isn't complete, the user can write in a function instead. Each LRU in the project is set separately, so two of the same model can differ. | Must |

### 5.4 Group

| ID | Requirement | Priority |
|---|---|---|
| LRU-30 | A group has a name, an order, a color and a hidden flag. Pins belong to at most one group. *(Kept from today.)* | Must |
| LRU-31 | A group can span connectors. *(Kept.)* | Must |
| LRU-32 | Templates define groups from the manual's interconnect sections. The groups assigned by script today get reviewed against the manuals. | Must |
| LRU-33 | An "Unused" group starts hidden, and there is a per-unit "hide unused pins" toggle. *(Kept.)* | Must |
| LRU-34 | **Sub-groups** (Q4): a group can hold sub-groups, one level deep, for example RS-232 → Port 1, Port 2. | Must |
| LRU-35 | A group's color shows on its sub-group bars and on the connector face (LRU-53). It is the only color a box uses (Q7). | Must |
| LRU-36 | A sub-group's pins are always adjacent. With all its pins picked it moves as one; a pin of it moved alone reorders inside it, and is never separated from it by a plain drag or an arrow key (8.10, REV-101). | Must |
| LRU-37 | On the box, pins keep the manual's function text (for example "RS-232 IN 1", "RS-232 OUT 1", "RS-232 GND 1"). A single thin, rounded bar, in the group's color, ties the sub-group together. It sits near the box's outer edge, between the outline and the function texts. The sub-group's name is shown with the group handles while the LRU is selected (8.2). | Must |
| LRU-38 | A pin shared by several sub-groups, like a legacy RS-232 common ground, belongs to the parent group, outside any sub-group. It is drawn right after the sub-groups. A pin is in at most one sub-group. | Must |

### 5.5 Links

| ID | Requirement | Priority |
|---|---|---|
| LRU-40 | Twisted pairs and triples are links between pins, with their order (A/B, HI/LO, +/−). | Must |
| LRU-41 | A shield group links signal pins to their shield or drain pin, with the termination end. | Must |
| LRU-42 | TX/RX and output/input complements, so the checks know what should meet. | Should |
| LRU-43 | Links are drawn on the box (a small bracket or a shared mark), in the round style used across the app. | Should |

## 6. Master build, views and panels

The master build is the one source of truth. **Views** are pictorial pages drawn from it, and **panels** are tables of whatever a view shows. Eventually views become the printed pages the team takes to the job.

### 6.1 Master build

| ID | Requirement | Priority |
|---|---|---|
| LRU-50 | **Master build:** one canvas holds every unit and connection in the project. It is the only place connections are made. A project is one aircraft in one configuration; a variant is a copy of the project (Q2). | Must |
| LRU-51 | **Box:** the LRU's symbol on the canvas and in views: connector blocks, groups in order with a blank row between them, sub-group bars, pin numbers, function text and connection marks. *(Kept from today, refined by part 7.)* | Must |

### 6.2 Views (pictorial)

| ID | Requirement | Priority |
|---|---|---|
| LRU-60 | Views only show pictures: drawings like the canvas, never tables. Tables are panels (6.3). | Must |
| LRU-61 | **Views are saved in the project.** A view stores what it shows (its subject: a set of LRUs, connectors or connections) and its own arrangement. Its content always comes live from the master. | Must |
| LRU-62 | **A view is made from a selection:** select LRUs, connectors or wires, and choose "New view". | Must |
| LRU-63 | **A view can be made from a view:** for example, a new view of just one connector of an interconnect view. | Must |
| LRU-64 | Things can be added to or taken out of a view's subject after it is made. | Must |
| LRU-65 | **A view's layout is its own.** Units and wire routes can be moved in a view without moving them in the master. Connections and pin data are changed only in the master, so a view can't drift from it. | Must |
| LRU-66 | Selecting something in a view selects it in the master too, and the reverse. | Must |
| LRU-67 | **Views are tabs beside the master.** The master is always the first tab, and each saved view is a tab after it. | Must |
| LRU-68 | Views need a project (part 13). A one-off drawing has only the master canvas. | Must |
| LRU-69 | *Possible later:* dragging an LRU or connector from the outliner (`plans/outliner.md`) into a view adds it to the view's subject. This is not part of the design yet. | Later |

The pictorial view types:

| ID | View | What it shows | Priority |
|---|---|---|---|
| LRU-52 | **Interconnect diagram** | Two or more LRUs and only the connections between them, like a manual's interconnect drawing. | Must |
| LRU-53 | **Connector face** | The connector drawn as its face, front and rear, with pin numbers, and pins colored by group (LRU-35). | Must |
| LRU-54 | **Power and ground map** | Every LRU's power and ground pins, with the breakers, buses and ground points they connect to, and their ratings. Used to vet each LRU's power and grounds before the first power-on test during return to service. | Should |

### 6.3 Panels (tabular)

| ID | Requirement | Priority |
|---|---|---|
| LRU-160 | A panel is a table that the user opens beside any view, the master included. It lists only what the view shows: everything on the master, and only the view's LRUs in a view. | Must |
| LRU-161 | **Pin table:** a hierarchical list of pin data. A full-width header row per LRU, then per connector, with sub-headings per group and sub-group (name and pin count). Every header row can collapse or expand its section. | Must |
| LRU-162 | The pin table's connector header also shows the connector's type, gender and contact count (LRU-10), its mating plug and backshell (LRU-14, not the contacts), and how many pins are used. | Must |
| LRU-163 | **Page markers:** like the tabs stuck on the pages of a binder, a strip of markers along the panel's edge, one per LRU and one per connector. Clicking a marker scrolls the table to that section. The markers appear only when the table is long enough to need real scrolling, as on the master, and stay hidden otherwise. | Must |
| LRU-169 | Whether groups and sub-groups also get page markers is decided once a real pin list can be seen live, since a marker on every section stops being useful. | Later |
| LRU-164 | Each pin row shows number, function (reference and as-built), direction, signal type, state, notes, its wire and its far end. | Must |
| LRU-165 | **Interconnect table:** one row per connection, read left to right as the instructions for making it: from LRU, connector and pin, then the wire (number, gauge, color, shield or pair), then to LRU, connector and pin. | Must |
| LRU-166 | Clicking a row selects that pin or wire in the view. | Must |

### 6.4 Output

| ID | Requirement | Priority |
|---|---|---|
| LRU-56 | Views print to Letter (8.5 × 11 in). Other sizes may come later (Q8). | Must |
| LRU-57 | Views and panels export to PDF, readable on a phone or tablet in the aircraft. | Must |
| LRU-58 | Panels export to CSV or Excel. | Should |
| LRU-59 | **BOM:** a parts list of connectors, mating plugs, contacts, backshells and splices, to help with quoting and billing. It uses the harness side recorded on each connector (LRU-14). | Later |
| LRU-167 | **Configuration sheet:** each LRU's configuration settings, as the installer enters them (LRU-4). | Later |
| LRU-168 | **Wire lengths:** calculated from each LRU's physical location and size in the aircraft. | Later |

## 7. Layout of a box

| ID | Requirement | Priority |
|---|---|---|
| LRU-70 | The default layout comes from the data: connectors in template order, groups in template order within each connector, and pins in contact or manual order within each group. | Must |
| LRU-71 | Which side a pin goes on comes from the template, by direction or by the manual's drawing, and can be overridden. | Must |
| LRU-72 | Manual overrides: move a pin, group or connector up, down or to the other side; split a connector across sides. *(Kept from today: arrow keys, the Other side button, mouse drags and group handles.)* | Must |
| LRU-73 | Overrides are kept as overrides. "Reset layout" returns a pin, group, connector or the whole unit to the reference order. | Must |
| LRU-74 | Spacing: one blank row between groups and around connector blocks, and no other separators. *(Kept.)* A sub-group is tied by its bar (LRU-37), not by spacing. | Must |
| LRU-75 | The box size follows its content, and the unit label scales with the box but never goes below the normal size. *(Kept.)* | Must |
| LRU-76 | Hidden pins leave no gap, but a wired pin is never hidden. A count of hidden pins stays visible on the box. | Must |

## 8. Interactions

This part lists every way the mouse, keyboard and inspector act on an LRU. Where it describes today's app it says **Today**. Everything else is the proposed design. The decisions on I1 to I5 are in 8.7.

### 8.1 States

An LRU is in one of three states. Each state shows more controls than the last, so an idle drawing stays clean.

| State | How you get there | What the box shows |
|---|---|---|
| **Idle** | Not selected, or selected together with other objects | Box, label, connector outlines, pins, connection marks |
| **Selected** | The only selected object | Idle, plus edit controls: a pin's remove button (red −), group and sub-group name handles, and add-pin zones. There is no remove button on a connector (I2). |
| **Pins picked** | Selected, with one or more of its pins picked (8.8). Pins can only be picked while the LRU is the only selected object, so a pick never spans two LRUs (I5). | Selected, plus the picked pins highlighted |

### 8.2 Targets on the box

What is under the pointer decides what a press does. When targets overlap, the one higher in this list wins.

| # | Target | Exists in state | Part of the box |
|---|---|---|---|
| 1 | Connection mark (pin tip) | All | The empty or filled circle at the end of a pin's leader |
| 2 | Pin remove button | Selected | Red − where the leader meets the box edge |
| 3 | Pin leader, pin number, function text | Selected | The line from the box to the tip, and the pin's two texts |
| 4 | Connector header | Selected | The connector's name and the top edge of its outline |
| 5 | Group or sub-group handle | Selected | The group's or sub-group's name, drawn small inside the box above its pins |
| 6 | Add-pin zone | Selected | Just below a connector's outline, or below the last pin on a side |
| 7 | **Move handle** | All | The box's outline area and the unit's label, minus every target above |

**Move handle rule:** an object's move handle is any space within its primary bounds that holds no other handle or interactive element. For an LRU the primary bounds are the box outline plus its label. Connector outlines, leaders and pin texts sit outside the box outline and are not part of the move handle. A press on them never moves the LRU.

### 8.3 Mouse

| ID | Target | Action | Result |
|---|---|---|---|
| LRU-100 | Move handle | Click | Selects the LRU alone. Clears any picked pins. |
| LRU-101 | Move handle | `Shift`-click | Adds the LRU to the selection (the shared rule: `Shift` extends). |
| LRU-127 | Move handle | `Ctrl`-click | Adds the LRU to the selection, or removes it (the shared rule: `Ctrl` toggles). |
| LRU-102 | Move handle | Drag | Moves the LRU, or the whole selection if the LRU is part of one. Attached wires follow. |
| LRU-103 | Move handle | `Ctrl`-drag | Moves only this LRU and detaches **every** connection from it: parts attached pin to pin, and the ends of wires and cables, which stay where they were. The same for every kind of object (part 10). *(Today: only pin-to-pin attachments are detached.)* |
| LRU-104 | Move handle | `Shift`-drag | Moves the LRU (with any part attached pin to pin) without taking the nearest wire and cable nodes along: only the wire ends on its pins move, and the wires stretch to them (REV-93). *(Was: moved it alone and left a new wire on every unwired pin; removed.)* |
| LRU-105 | Label | Double-click | Edits the label in place. |
| LRU-106 | Connection mark | Drag, or click with the wire tool | Starts a wire from that pin. |
| LRU-107 | Connection mark | Hover | Glows the pin and shows a tooltip: number, function, signal type, connection. |
| LRU-108 | Pin leader or texts | Click | Picks that pin only. |
| LRU-109 | Pin leader or texts | `Ctrl`-click | Adds the pin to the picked pins, or removes it (I4). |
| LRU-125 | Pin leader or texts | `Shift`-click | Picks every pin from the last picked one to this one, in drawn order (I4). |
| LRU-110 | Pin leader or texts | Drag | Moves the picked pins, or this pin if it isn't picked, by the rules in 8.10: a plain drag reorders, a `Ctrl`-drag re-homes. Pins of a sub-group reorder inside it; the whole sub-group moves when all its pins are picked. |
| LRU-111 | Pin number | Double-click | Edits the pin number (for a pin built from scratch; a templated pin's number is fixed, see LRU-20). |
| LRU-112 | Function text | Double-click | Edits the function text, stored as an override on a templated pin (LRU-27). |
| LRU-113 | Pin remove button | Click | On a templated pin, marks it unused: it moves to the Unused group and hides while "hide unused" is on. On a pin built from scratch, deletes it (I1). This button is the only way to remove a pin. |
| LRU-114 | Connector header | Click | Picks all the connector's pins, on both sides, hidden ones included (LRU-175). |
| LRU-115 | Connector header | Drag | Moves the connector's block among the side's blocks and runs, or to the other side (8.10). |
| LRU-116 | Connector name | Double-click | Renames the connector. |
| LRU-117 | Connector | — | Nothing on the drawing removes a connector. That is done in the inspector (LRU-153, I2). |
| LRU-118 | Group or sub-group handle | Click | Picks all its pins, hidden ones included (LRU-175). |
| LRU-119 | Group or sub-group handle | Drag | Moves it by the rules in 8.10: a plain drag reorders it in its band, a `Ctrl`-drag re-homes it (a group to another connector, a sub-group to another group). |
| LRU-120 | Add-pin zone | Hover | Shows the new pin's place, and the connector outline grown around it. |
| LRU-121 | Add-pin zone | Click | Adds one pin there, inheriting the connector and the group of the pin above (unless that group is hidden). The new pin is picked, like any newly placed object, and its text opens for typing (8.9). `Ctrl`-click on an add-pin zone while a new pin's text is open keeps that pin and adds the next one there. |
| LRU-122 | Empty canvas | Drag down-right | Selects objects fully inside the box. With an LRU selected and the box only over its leaders, picks those pins. |
| LRU-123 | Empty canvas | Drag up-left | Selects anything the box touches. |
| LRU-124 | Empty canvas | Click | Clears the selection. |
| LRU-126 | Anywhere | Right-click | Cancels or continues the current action, as today: for example, ends a wire or cancels a placement. With nothing in progress, it clears the selection, as it does today. There is no context menu (I3). |

A drag moves what is dragged live, snapping to each place it can go as the pointer passes it; releasing keeps it where it is, with nothing moving after the release (REV-90). A drag that changes nothing adds no undo step. `Esc` during a drag cancels it.

### 8.4 Keyboard

| ID | State | Key | Result |
|---|---|---|---|
| LRU-130 | Selected | `←` `→` `↑` `↓` | Nudges the LRU one grid step. |
| LRU-131 | Selected | `Ctrl` + arrows | Nudges only this LRU and detaches every connection from it, as `Ctrl`-drag does (LRU-103). |
| LRU-146 | Selected | `Shift` + arrows | Nudges the LRU without the nearest wire and cable nodes, as `Shift`-drag does (LRU-104, REV-93). |
| LRU-132 | Selected | `Enter` | Edits the label. |
| LRU-133 | Selected | `Del` | Deletes the LRU and the wire ends on it. |
| LRU-134 | Selected | `+` | Adds one pin at the end of the last connector, picked and open for typing (8.9). |
| LRU-135 | Selected | `Esc` | Clears the selection. |
| LRU-136 | Selected | `Ctrl` `A` | Picks all the LRU's pins. *(Proposed; today it selects the whole drawing.)* |
| LRU-137 | Pins picked | `↑` `↓` | Reorders the picked pins one place (8.10, LRU-209). `Ctrl` + `↑` `↓` re-homes them one place (LRU-210). |
| LRU-138 | Pins picked | `←` `→` | Moves the picked pins to the other side, keeping their connector. |
| LRU-139 | Pins picked | `Ctrl` `G` | If the picked pins already share one group, makes them a sub-group inside it. Otherwise makes them a new group. Either way, puts the cursor in its name. |
| LRU-140 | Pins picked | `Ctrl` `Shift` `G` | Takes the picked pins out one level: out of their sub-group if they're in one, otherwise out of their group. With all of a sub-group's or group's pins picked, removes it (LRU-212). `Ctrl` `Shift` `J` does the same for a connector (LRU-213). |
| LRU-141 | Pins picked | `Ctrl` `J` | Makes the picked pins a new connector. |
| LRU-142 | Pins picked | `Del` | Does the same as each picked pin's − button: marks templated pins unused and deletes pins built from scratch (I1). |
| LRU-143 | Pins picked | `Enter` | Edits the first picked pin's text. `Tab` moves between its number and function; `Ctrl` `Enter` keeps it and moves on to the next picked pin (8.9). |
| LRU-144 | Pins picked | `Esc` | Clears the picked pins. A second `Esc` clears the selection. |
| LRU-145 | Any | `B` | Opens template search, to place a templated LRU. *(Today `/` does this. In the redesign `/` becomes the general search for every kind of part, not designed yet.)* |
| LRU-147 | Any | `B` `B` | Picks up a plain black box, to build an LRU from scratch. *(Today `B` does this.)* |

### 8.5 Inspector

The inspector shows only what the current selection needs (part 10). Inside an LRU, only pins are ever picked (8.8), and the inspector works out what the pick is from the pins: a whole connector, a whole group or sub-group, or some pins. The order within each panel is the shared one: identity, properties, relationships, actions. Each section has a help bubble.

| ID | When | Shows | Actions |
|---|---|---|---|
| LRU-150 | **The LRU is selected, no pins picked** | Reference designator, label, label position; on a linked LRU the template and version in the title with its maker and model as a muted line under it, and its part number as the Unit part number placeholder; the pin counts and hide unused pins; Configuration only for a unit with configurable pins (REV-96). A black box's make and model are in the Save as template form (REV-98). | Edit the label and job notes. Toggle hide unused. Open the source document, and the template notes, each only when the template has them (REV-96). New view among the actions; Arrange only when the LRU overlaps another part (REV-97). Compare with the template (LRU-2). Reset the whole layout. Save as template, or Edit template (12.4). Open warnings are only in the Checks panel (REV-84). |
| LRU-151 | **The picked pins are exactly one connector** | Name, type, gender, contact count, mating plug, crimp contact and backshell, pins used | Hide or show. On a linked LRU its filled-in fields are a short read-only list (REV-100). On an LRU built from scratch, or while editing a template: edit every field, and delete the connector (its pins stay, I2). |
| LRU-152 | **The picked pins are exactly one group or sub-group** | Name, color, pin count, hidden, and for a group its sub-groups | Hide or show. Reset its layout. On a linked LRU its color is a chip (REV-100). While editing a template: rename, recolor, remove. |
| LRU-153 | **One pin is picked** | Number, function (reference and as-built), direction, signal type, state, notes, limits, links, lead color, its wire and far end, and for a configurable pin its possible functions (LRU-28) | Edit the overridable fields (12.5); once changed, each shows its reference value with Reset. On a linked LRU no Number field, and the template's properties are a short read-only list of the filled-in ones; possible functions only in Edit template (REV-99). Choose or write in a configured function. Click the far end to jump to it. |
| LRU-154 | **Several pins are picked** | A heading naming the count and their closest common parent, for example "2 pins in RS-232 › Port 1", with a link that picks that whole parent. Below it, every pin field they share, shown once, and "mixed" where their values differ (Q17). | Setting a shared field sets it on every picked pin. Actions: Group, Connector, Ungroup, Other side, Reset layout. |

**Exact matches.** A pick shows a connector's or group's panel only when it is exactly that part's pins. Its hidden pins don't count against it: a pick of every pin of the part that is drawn, and nothing else, matches, so picking a group's pins by hand shows the group just as clicking its name does (REV-82). When it matches a connector *and* a group (for example a connector holding a single group), both panels show. A partial pick shows the pin fields and names the parent (LRU-154), but never the parent's own fields, so nobody renames a group while meaning to edit two of its pins. *(Today: the inspector lists every connector and group, and a row highlights when exactly its pins are picked. The redesign turns that same rule into the main mechanism.)*

### 8.6 Feedback

- Hovering any target glows what it acts on: a pin, a connector's pins, or a group's pins.
- The cursor shows the action: a move cursor on the move handle, a grab cursor on a pin, connector or group handle, a crosshair on a connection mark, and a plus on an add-pin zone.
- The status bar at the bottom names the keys that apply in the current state.

### 8.7 Interaction decisions

- **I1. Removing a pin.** The − button on the drawn pin is the only way to remove a pin; the inspector has none. On a templated pin it marks the pin unused, since every contact exists (LRU-11). On a pin built from scratch it deletes the pin.
- **I2. Removing a connector.** There is no remove button on a connector on the drawing. In the inspector, a templated unit's connector can only be hidden. A connector of a unit built from scratch can be deleted, and its pins stay on the unit.
- **I3. Right-click.** No context menu. Right-click stays the general cancel or continue button, as today.
- **I4. Picking with modifiers.** `Ctrl`-click toggles one pin, and `Shift`-click picks the run from the last picked pin, as in a file manager. This follows the shared rule for the whole app (part 10).
- **I6. Sub-group key.** `Ctrl` `G` works by context: on pins that already share a group it makes a sub-group, otherwise a group. `Ctrl` `Shift` `G` undoes one level at a time.
- **I5. Picking across LRUs.** Never. Pins can only be picked while their LRU is the only selected object.

### 8.8 Picking pins: the only selection inside an LRU

A connector, group or sub-group is just a collection of pins, so the pins are what get picked. Clicking a part's header picks its pins, and the inspector works out what was picked (8.5).

| ID | Requirement | Priority |
|---|---|---|
| LRU-170 | Inside an LRU, only pins can be picked. Connectors, groups and sub-groups are never selected themselves: clicking one picks its pins. Pins can only be picked while their LRU is the only selected object. | Must |
| LRU-171 | **Pins come first.** Where a pin and a header overlap, the pin wins. | Must |
| LRU-172 | **Headers have small hit areas,** to avoid mis-clicks: a connector's is its name and the top edge of its outline, and a group's or sub-group's is its name handle. These are the same areas as their move handles (8.2). | Must |
| LRU-173 | **A marquee picks pins only,** and only inside the selected LRU. | Must |
| LRU-174 | The inspector is worked out from the picked pins, in both hierarchies: physical (LRU › connector › pin) and functional (LRU › group › sub-group › pin), since a group can span connectors (8.5). | Must |
| LRU-175 | A header click picks all the part's pins: a connector's on both sides of the box, and hidden pins too, since they are members. Moves, `Ctrl` `G`, `Ctrl` `J` and Other side then act on them like any pick, and hidden pins move along unseen. | Must |

### 8.9 Creating pins

A pin is created one at a time. Adding several in a row is possible, but only with `Ctrl`. *(Today, after typing a pin, `Enter` goes on to the next pin automatically, and `Tab` can end the entry.)*

| ID | Requirement | Priority |
|---|---|---|
| LRU-180 | Clicking an add-pin zone, or pressing `+`, creates one pin. It is picked straight away, like any newly placed object, and its number opens for typing. | Must |
| LRU-181 | `Tab` cycles between the pin's number and its function, and back. It never ends the creation. | Must |
| LRU-182 | How the creation ends decides what happens next: | Must |

| Ends with | Result |
|---|---|
| `Enter` | Keeps the pin and stops. The pin stays picked. |
| `Ctrl` `Enter` | Keeps the pin and adds the next one below it, in the same connector and group, open for typing. |
| Click elsewhere | Keeps the pin and stops. The click then does what it normally does. |
| `Ctrl`-click on an add-pin zone | Keeps the pin and adds the next one there, open for typing. |
| `Esc` | Stops. A pin whose number and function are both empty is removed. |
| Right-click | The same as `Esc`: cancels. |

Editing the text of existing pins follows the same keys: `Tab` cycles the fields, `Enter` stops, and `Ctrl` `Enter` moves on to the next picked pin.

### 8.10 Pin movement and order (REV-101)

This part replaces every earlier rule on moving pins, groups and connectors (REV-89, REV-94, REV-95 and the drop rules in LRU-110, 115, 119, 137 and 138). A move never guesses what a pin belongs to from where it is dropped: what something belongs to changes only when you ask for it.

**The tree.** Each side of the box is a tree, and its order is kept at every level:

| Level | Holds, in order |
|---|---|
| Side (left or right) | Connector blocks and runs of pins in no connector, in any order: a run can sit above, below or between connectors. Two runs with nothing between them are one run. |
| Connector block, or a run in no connector | Two bands: its group blocks, and its ungrouped pins. |
| Group block | Two bands: its sub-groups, and its free pins (in no sub-group). |
| Sub-group | Its pins. |

A **block** is the part of a connector or group in one place. A connector split across the box has a block on each side; a group spread over two connectors has a block in each. A **band** is all of one kind together: the groups in one band, the ungrouped pins in another. Which band comes first in its container is up to you, and so is the order inside each band.

**Rules that always hold**

| ID | Rule |
|---|---|
| LRU-190 | A sub-group never splits: it is one unbroken run in one group block, on one side. |
| LRU-191 | A group has at most one block in each connector block or run. Two blocks of the same group in one container join into one. |
| LRU-192 | A connector has at most one block on each side. Two blocks on one side join into one. |
| LRU-193 | Bands stay whole: nothing sits inside another band. |
| LRU-194 | Connectors never nest, and there is only one level of sub-group. |
| LRU-195 | Spacing, headers and rows are worked out from the tree. Nothing is stored as a row number. |

**Two kinds of move**

| ID | Move | What changes | How |
|---|---|---|---|
| LRU-196 | **Reorder** | Position only: a place in its own band, or its band's place in its container. Across the box it goes to the same container's block on the other side, made if there is none (that splits a connector). | Plain drag, `↑` `↓`, `←` `→` |
| LRU-197 | **Re-home** | What it belongs to: sub-group, group or connector. | `Ctrl`-drag, `Ctrl` + `↑` `↓`, or a command |

**What can go where when re-homed**

| ID | Moving | Valid places |
|---|---|---|
| LRU-198 | Pins | A sub-group, a group's free pins, a connector's or run's ungrouped pins, or a new run in no connector above, below or between connectors. |
| LRU-199 | A whole sub-group | The sub-group band of any group block, its own group's or another's: it moves whole, with no ungroup and regroup. Nowhere outside a group: a sub-group is a part of a group. |
| LRU-200 | A whole group block | The group band of any connector block or run, on either side. It joins that group's block there if one exists. |
| LRU-201 | A connector block | Its place among the side's connector blocks and runs, or the other side, where it joins its other block. |

**Dragging**

| ID | Requirement |
|---|---|
| LRU-202 | When a drag starts, a ghost of the selection stays at its source, so the box does not close up and nothing jumps under the pointer. |
| LRU-203 | While dragging, the selection is shown inserted at the valid place nearest the pointer. This is display only. Releasing makes it final, as one undo step; `Esc` puts everything back. There are no placeholder rows for places that could take it. |
| LRU-204 | A plain drag offers only reorder places (LRU-196). A `Ctrl`-drag offers every valid re-home place (LRU-198 to 201). |
| LRU-205 | Where two places draw the selection at the same height (the end of a sub-group and the start of the free pins below it, say), the pointer's distance out from the box picks the level, as drawn: over the sub-group bars it goes into the sub-group, inside the connector outline to the group level, outside the outline out of the connector. |

**Picks**

| ID | Requirement |
|---|---|
| LRU-206 | A pick is first read as its largest whole parts: every pin of a sub-group is that sub-group, every pin of a group block is that group block, and so on. A sub-group's name is its drag handle, and clicking it picks all its pins. |
| LRU-207 | Pins of a sub-group picked without the rest reorder inside the sub-group; a sub-group moves only when all its pins are picked. |
| LRU-208 | Parts that share one parent move as one block, gathered at the part grabbed. Parts with different parents: a plain drag is refused with a hint, `↑` `↓` step each within its own parent, and a `Ctrl`-drag re-homes them all to the destination if every one may go there. |

**Keyboard**

| ID | Keys | Result |
|---|---|---|
| LRU-209 | `↑` `↓` | Reorder one place within the band, or the band one place within its container. At the end it stops, with a flash. |
| LRU-210 | `Ctrl` + `↑` `↓` | Re-home one place at a time, through the same places a `Ctrl`-drag offers. |
| LRU-211 | `←` `→` | Other side, keeping what it belongs to. |
| LRU-212 | `Ctrl` `Shift` `G` | One level out of a group: pins in a sub-group become free pins in the group, at the top of the free pins; free pins become ungrouped pins at the top of the connector's ungrouped pins. With every pin of a sub-group or group picked, it removes that sub-group or group, and its pins stay where they are drawn. |
| LRU-213 | `Ctrl` `Shift` `J` | Out of the connector: the picked pins become a run in no connector just below the connector block. With every pin of a connector picked, it removes the connector, and its pins stay where they are drawn. |

**Linked LRUs and hidden pins**

| ID | Requirement |
|---|---|
| LRU-214 | On a linked LRU what a pin belongs to is template data: only reorders and Other side, which are layout overrides (Reset layout returns them). Re-homing says to use Edit template. |
| LRU-215 | Hidden pins keep their place in the tree and move with their container. Dropped between two drawn pins, the selection goes right after the upper one. |

## 9. Checks

Checks warn and never block (principle 4).

| ID | Requirement | Priority |
|---|---|---|
| LRU-80 | Direction: output to output, a lone input, a power output into ground. | Must |
| LRU-81 | Type mismatch: for example ARINC 429 to RS-232, or audio to a discrete. | Must |
| LRU-82 | A pair split or reversed (A to B), or a shield not terminated. | Must |
| LRU-83 | A required pin left unconnected. | Must |
| LRU-84 | A wire gauge below a pin's rating. | Should |
| LRU-85 | A unit that differs from its template, as a review list (not an error). | Must |
| LRU-86 | A warnings panel listing each issue with its location. Clicking one selects it. Acknowledging one keeps a note with it. | Must |

## 10. Unified UI rules (seed for the whole app)

These start with LRUs and later apply everywhere.

- **One inspector layout:** identity, then properties, then relationships, then actions, in the same order for every kind of object.
- **Selection:** click selects, a box selection selects, and `Esc` clears. Modifiers mean the same everywhere: `Ctrl`-click toggles one item, and `Shift`-click extends. On the canvas, extending adds the object. In anything ordered (an LRU's pins, a table, the outliner), it picks the run from the last picked item. A drag is not a click, so `Ctrl`-drag can still detach.
- **Move handle:** any space within an object's primary bounds that holds no other handle or interactive element. For an LRU, that is the box outline plus its label; its connector outlines are not part of it (8.2).
- **Movement:** dragging moves and arrow keys step. `Ctrl`-drag (and `Ctrl` + arrows) moves an object alone and detaches every connection from it, wires and cables included. `Shift`-drag (and `Shift` + arrows) moves it without the nearest wire and cable nodes, which a plain drag takes along (REV-6, REV-93).
- **The inspector shows only what the selection needs.** One selected thing shows its own fields. Several selected things show a count and the actions that apply to all of them.
- **Interacting selects.** Pressing, dragging or editing an object selects it.
- **New objects are selected once placed:** parts, LRUs, wires, cables, an LRU's new pins (picked), and anything else that can be selected. *(Today a wire is not selected when you finish drawing it.)*
- **`Ctrl` repeats a creation:** where finishing an object could go straight on to the next one (a pin, and later perhaps others), plain finishing stops and `Ctrl` continues.
- **Right-click cancels or continues the current action and, with nothing in progress, clears the selection.** It never opens a menu.
- **Inside an object, only its main targets are picked** (an LRU's pins), and only while that object is the only one selected. Clicking a collection's header (a connector, group or sub-group) picks its members, and the inspector works out what the pick is. Headers have small hit areas so the main targets win, and only the main targets respond to a marquee.
- **Keys are named in words** (`Shift`, `Ctrl`), each in its own key cap.
- **Marks:** an empty circle is unconnected, a filled one is connected, and a blue ring is a handle. Everything has rounded caps, joins and corners.
- **Every reference value can be overridden, and every override can be reset**, with the same control everywhere.
- **Help:** every inspector section has a help bubble, and every shortcut appears in the key list.

## 11. What the current app already does

The redesign starts from the app as it is. This section lists what it already does for LRUs, and whether the redesign keeps or changes it.

### 11.1 Data and templates

| Feature | What it does today | Redesign |
|---|---|---|
| Templates | A template is a JSON file describing one model of LRU: its pins, their connectors and groups, and the source manual in its notes. There are 29 in the repo, listed in `plans/templates.md`. Users can also save their own ("My templates"). | Kept. Extended with connector types, every contact, signal types, links and limits (part 5). |
| Template format 2 | The version number of that JSON layout. Format 1 listed only "groups", which were really connectors. Format 2 lists connectors and groups separately, and each pin names its connector and its group. Older format 1 files still load. | Kept as the base. The new fields will make it format 3, and format 2 files will still load. |
| Template version | Each template has its own version number, shown small after the LRU's label. Changing a template never changes drawings already made from it. | Kept, and the comparison with a newer version is added (LRU-2). |
| Script-assigned groups | The groups in today's templates were assigned by a script that reads the function text (`tools/group-templates.py`), not taken from the manuals' interconnect drawings. | Replaced: groups come from the manuals and are reviewed (LRU-32). |

### 11.2 Box and layout

| Feature | What it does today | Redesign |
|---|---|---|
| Connectors on a box | Each connector's pins are drawn together, inside an outline with the connector's name. A grey × on the outline dissolves the connector. | The outline is kept (LRU-51). The × goes: connectors are removed only in the inspector (I2). |
| Groups on a box | Within a connector, pins are ordered by group, with one blank row between groups. No other separators are drawn. | Kept (LRU-74). |
| Hidden groups | Each group has a Hide checkbox. A group named "Unused" starts hidden. A hidden pin that is wired still shows. | Kept (LRU-33, LRU-76). |
| Hide unused pins | One checkbox per LRU hides every pin with no wire. | Kept (LRU-33). |
| Label size | The LRU's label grows with the box and never goes below the normal size or wider than the box. | Kept (LRU-75). |

### 11.3 Editing

| Feature | What it does today | Redesign |
|---|---|---|
| Picking pins | With the LRU selected, clicking a pin's leader or texts picks it; a selection box over the leaders picks several. | Kept (LRU-108, LRU-122). `Ctrl`-click toggles a pin and `Shift`-click picks a run (I4). |
| Group and connector keys | `Ctrl` `G` groups the picked pins, `Ctrl` `Shift` `G` ungroups them, `Ctrl` `J` makes them a connector. | Kept, and `Ctrl` `G` also makes sub-groups by context (LRU-139 to 141). |
| Splitting a connector | Moving picked pins to the other side keeps their connector, so it ends up on both sides. Works with `←` `→`, the Other side button and dragging. | Kept (LRU-110, LRU-138). |
| Group handles | With the LRU selected, each group's name is drawn small above its pins. Dragging it moves the group, and clicking it picks the group's pins. | Kept (LRU-118, LRU-119). |
| Inspector highlights | A group or connector row is highlighted when exactly its pins are picked. Clicking a group's name or count picks its pins. | The rule becomes the main mechanism: picking exactly a part's pins shows that part in the inspector (8.5). The lists of rows go. |

## 12. Templates and authoring

This part lists every field of a template, where today's app lets you edit it, what the redesign adds, and how each is edited without overloading the inspector.

### 12.1 Two kinds of data

An LRU carries two kinds of data, and they belong in different places:

- **Reference data** describes the model of equipment, the same for every job: its connectors, contacts, pin functions, groups and source manual. It lives in the template.
- **Job data** describes this LRU on this job: its label, layout overrides, configured functions, hidden groups and notes. It lives in the project.

Both are edited on the canvas, in the inspector, which follows which pins are picked (8.5, 8.8), so no single panel shows everything at once. On a templated LRU, reference data is locked and job data can be overridden (12.5).

### 12.2 Today's template file (format 2) and how the app edits it

| Field | What it holds | How today's app sets it | Problem |
|---|---|---|---|
| `wireable`, `format` | The file's type and layout version | Written automatically | — |
| `id` | The template's identity | Made from maker + name | Renaming a template makes a new one. Two templates with the same maker and name overwrite each other. |
| `name` | Display name, for example "GTX 345" | Save as template form | — |
| `maker` | Manufacturer | Save as template form | — |
| `model` | Model text, for example "G5 (certified)" | **Nowhere.** Only by editing the JSON | Can't be set for My templates. |
| `partNumber` | Unit part number | **Nowhere** | Can't be set; it's searchable, so My templates are harder to find. |
| `version` | Template's own version | Save as template form, free text | Nothing links versions, so a newer version can't be compared (LRU-2). |
| `keywords` | Extra search words | **Nowhere** | Can't be set for My templates. |
| `label` | The label a new box gets | Taken from the box's label when saved | A job's label (for example "GTX 345 #2") can end up in the template. |
| `notes` | Source manual and caveats, as free text | Save as template form; the Notes button on a templated box | Source, revision, table and per-pin footnotes are all mixed into one text. |
| `hideUnused` | Hide unused pins | Display checkbox on the box | A display preference stored as reference data. |
| `connectors[].name` | Connector names, in order | `Ctrl` `J`, the Connectors section, double-click a connector name | Name only. No type, gender or contact count. |
| `groups[].name`, `hidden` | Groups, in order, and whether hidden | `Ctrl` `G`, the Groups section, Hide checkbox | No color, no sub-groups. |
| `pins[].side` | Left or right | Drag, `←` `→`, Other side button | A layout choice stored as reference data. |
| `pins[].label` | **Pin number** | Double-click the pin number | The field is called "label" but holds the number. Duplicate numbers are allowed. |
| `pins[].func` | Function text | Double-click the function text | — |
| `pins[].dir` | Direction | Pins section: Input, Output or Not set | Bidirectional exists on the canvas but isn't saved; only in or out survive. |
| `pins[].color` | Wire color at the pin | The single-pin inspector ("Wire color") | Only meaningful for units with flying leads (S-TEC servos, A-30). Should be named "lead color". |
| `pins[].connector`, `group` | Membership | `Ctrl` `J`, `Ctrl` `G`, pin moves | — |
| *(unused contacts)* | — | **Not stored.** Only listed pins exist | Conflicts with LRU-11. |

Other gaps in today's workflow:

- **No way to edit a template directly.** The only path is: place it, edit the box, then "Save as template". Built-in templates can't be changed from the app at all.
- **Exporting My templates** is a download button in the template search, and only for My templates.
- **"Save as template" and "Import template" sit on every box's inspector**, even though most users rarely use them.

### 12.3 Fields the redesign adds (format 3)

| Level | New fields | From |
|---|---|---|
| Template | Source as structured fields (manual title, document number, revision, table or figure), separate from free notes | LRU-5 |
| Connector | Type, gender, contact count and face layout; mating plug, crimp contact and backshell part numbers | LRU-10, 12, 14 |
| Contact | Every contact, including unused, reserved and no-connect | LRU-11, 24 |
| Pin | Direction (7 kinds), signal type, state, per-pin notes, required flag, voltage, current, recommended gauge, configurable options, lead color | LRU-22 to 28 |
| Group | Color, sub-groups, default hidden | LRU-34 to 38 |
| Links | Pairs and triples, shields with drains, TX/RX complements | LRU-40 to 42 |
| Layout | Default side and order (a default, overridable per job) | LRU-70, 71 |

### 12.4 Editing templates on the canvas

There is no separate template editor (Q14). Templates are built and changed on the canvas, through the selection-driven inspector (8.5, 8.8), or written by Claude from the manual (Q16).

| ID | Requirement | Priority |
|---|---|---|
| TPL-1 | **An LRU built from scratch** is fully editable: every field of every part, through the inspector of whatever pins are picked. "Save as template" on the LRU's inspector saves it to My templates. | Must |
| TPL-11 | **Saving links the box.** Saving a black box built from scratch as a template turns it into a templated LRU, linked to the template just saved, so its reference data locks (12.5). | Must |
| TPL-12 | **A confirmation comes first, every time.** It says that the box will become a linked LRU, that its connectors, pins and groups will then change only through Edit template (TPL-3), and that undo reverses both the link and the save. | Must |
| TPL-13 | **Undo reverses both.** One undo turns the LRU back into a plain black box with the same pins, and deletes the template it just saved from My templates. If another LRU has used the template since, the template is kept and the undo says so. Redo saves it again and relinks. | Must |
| TPL-2 | **A templated LRU is linked:** its reference data is locked, and only the overridable fields (12.5) can change, as job overrides. | Must |
| TPL-3 | **"Edit template"** on a linked LRU's inspector unlocks its reference data in place. The LRU shows a clear editing state. "Save template" writes a new version of the template and relinks the LRU to it; "Cancel" discards the changes. Other LRUs made from the template are not changed (LRU-2). | Must |
| TPL-4 | Template-level fields (name, maker, model, part number, keywords, version, source, notes) are edited in the LRU's inspector while it is being edited as a template, or before saving one from scratch. | Must |
| TPL-5 | The template's ID stays fixed when its name changes. Saving writes a new version, not a new template. | Must |
| TPL-6 | A template can be exported as a file and imported, whether it's built in or one of My templates. Built-in templates are changed by exporting the file and committing it to the repo. | Must |
| TPL-7 | Templates written by Claude from a manual, as with today's 29, stay a main source. The file format is documented well enough for that (`resources/templates/README.md`). | Must |
| TPL-8 | Pasting a pin table copied from a manual. | Later |

### 12.5 What a job can override

On a linked LRU, only the fields in the first list can be changed, and each shows its reference value beside it with Reset (LRU-27). Everything in the second list is locked, and changes only through "Edit template" (TPL-3).

**Overridable on a linked LRU (job data):**

- The LRU's label, reference designator, label position and job notes.
- Hide unused pins, and each group's or sub-group's hidden state.
- Layout: the side and order of pins, sub-groups, groups and connectors (LRU-72, LRU-73).
- A pin's function text and its notes.
- A pin's state, through its − button: marked unused (I1).
- A configurable pin's chosen or written-in function (LRU-28).

**Locked on a linked LRU (reference data):**

- Template identity and source: name, maker, model, part number, keywords, version, source and template notes.
- Connectors: adding, deleting, renaming, type, gender, contact count and layout, mating plug, crimp contact and backshell. (A connector can still be hidden, I2.)
- Contacts: adding or removing pins, and pin numbers.
- Pin properties: direction, signal type, required flag, voltage, current, recommended gauge, lead color, and the list of configurable functions.
- Groups and sub-groups: making, removing, renaming, recoloring, and which pins belong to them.
- Links: pairs, triples, shields and complements.

So `Ctrl` `G`, `Ctrl` `Shift` `G`, `Ctrl` `J` and the add-pin zones apply only to an LRU built from scratch, or one being edited as a template.

## 13. Projects

Status: **outline only.** Projects need their own design pass; this records what is decided so far.

The app serves simple one-off drawings and large projects at the same time. Nobody is forced into a project to draw a simple diagram.

| ID | Requirement | Priority |
|---|---|---|
| PRJ-1 | **New** always opens a new blank canvas, with no project. | Must |
| PRJ-2 | Projects are created, opened and managed from their own **project panel**, separate from the canvas toolbar. | Must |
| PRJ-3 | A project holds what a one-off drawing doesn't need: the master build, saved views, overrides, sheets, notes and the project's own templates. | Must |
| PRJ-4 | The app stays purely browser based and runs directly from the repo, with no server and no install. | Must |
| PRJ-5 | **Storage** (Q10): IndexedDB holds the working copy of every project and saves each change automatically. A project can also be saved as a single project file, which works in every browser, or to a folder on disk where the browser supports it (Chrome and Edge). | Must |
| PRJ-6 | **One master per job** (Q2): a project is one aircraft in one configuration. A variant is a copy of the project. | Must |
| PRJ-7 | **Both ways** (Q11): "Make a project" turns a one-off drawing into a project's master, and "Export drawing" saves a project's master as a plain drawing file. | Must |
| PRJ-8 | **Sharing** (Q12): for now, projects are shared as project files. The team works at one workstation or together in person, so there is no merging or simultaneous editing. | Must |
| PRJ-9 | Storing project files in Google Drive, through its API. | Later |
| PRJ-10 | The project file format stays readable text, so a later move to Drive or to another store is a change of where the file lives, not what is in it. | Should |

## 14. Decisions

Every question raised so far is settled. Each one points to the requirements it produced.

| # | Question | Decision |
|---|---|---|
| Q1 | How are views made and kept? | Saved in the project, made from a selection or from another view, with their own layout, as tabs beside the master (LRU-60 to 68). |
| Q2 | Configurations? | One master per job. A variant is a copy of the project (PRJ-6). |
| Q3 | Harness side of a connector? | A property of the connector: mating plug, crimp contacts and backshell, from the manual's connector kit table. The pin table header shows the plug and backshell (LRU-14, LRU-162). |
| Q4 | Sub-groups? | One level. Pins of a sub-group stay adjacent and move as one, tied by a single bar; shared pins belong to the parent group (LRU-34 to 38). |
| Q5 | Template sign-off? | No sign-off. A template records its source only (LRU-5). |
| Q6 | Configurable pins? | Chosen for each LRU from the manual's list, or written in, and marked "configured" (LRU-28). |
| Q7 | Signal type on the drawing? | No color. Signal type is data. Color belongs to groups (LRU-23, LRU-35). |
| Q8 | Print sizes? | Letter only for now, plus PDF export for phones and tablets (LRU-56, LRU-57). |
| Q9 | View types? | Views are pictorial only: interconnect diagram, connector face, and later a power and ground map. Pin and interconnect tables are panels on any view (LRU-52 to 54, LRU-160 to 166). BOM and configuration sheet come later, separately (LRU-59, LRU-167). |
| Q10 | Storage? | IndexedDB working copy, plus a project file, plus a folder where supported (PRJ-5). |
| Q11 | Drawing to project and back? | Both ways (PRJ-7). |
| Q12 | Sharing? | Project files for now; Google Drive later (PRJ-8, PRJ-9). |
| Q14 | Where are templates edited? | In the inspector, worked out from which pins are picked. No separate editor (8.5, 8.8, 12.4). |
| Q17 | Several pins picked? | The inspector shows their shared fields once, "mixed" where they differ; setting one sets them all (LRU-154). |
| Q18 | How is a template changed? | In place: Edit template unlocks a linked LRU, Save template writes a new version and relinks it, Cancel discards (TPL-3). |
| — | Creating pins | One at a time; `Ctrl` `Enter` or `Ctrl`-click adds the next. `Tab` cycles the fields. A new pin is picked (8.9). |
| — | Template search key | `B` opens template search, `B` `B` picks up a plain black box; `/` becomes the general part search (LRU-145, LRU-147). |
| — | Undoing a save as template | One undo unlinks the box and deletes the new template, after a confirmation before saving (TPL-11 to 13). |
| — | Selecting parts of an LRU | Only pins are ever picked. A header click picks the part's pins, and the inspector shows the part when the pick matches it exactly (8.5, 8.8). |
| Q15 | Can a job override reference data? | Some fields, listed explicitly; the rest are locked (12.5). |
| Q16 | How are templates made? | Drawn on the canvas, or written by Claude from the manual. Pasting from a manual is later (TPL-7, TPL-8). |
| I1 to I6 | Interaction points | See 8.7. |
| — | Modifier keys across the app | `Ctrl`-click toggles, `Shift`-click extends: adds on the canvas, picks a run in ordered lists (part 10, I4). |

## 15. Open questions

None at the moment. New ones are added here as the design continues.

## 16. Issues from review

Issues found while reviewing the first build (`plans/design/lru-review-1.md`). Every issue found from now on is recorded here with a stable `REV-…` ID, so commits and fixes can cite it. Each one is a requirement: once fixed, it stays true.

### 16.1 Wires and cables

| ID | Issue and required behaviour | Priority |
|---|---|---|
| REV-1 | **Batch editing wires.** Selecting several wires shows the same inspector fields as one wire: label, gauge, color, tracer and every other wire parameter. A field whose values differ shows *mixed*, and setting it sets it on every selected wire, as one undo step. | Must |
| REV-2 | **Wire inheritance copies everything.** A new wire drawn from an existing one inherits every wire parameter (gauge, color, tracer, label pattern and the rest), not only its color. | Must |
| REV-3 | **Cable conductors can do everything a wire can.** Nothing a plain wire can do is missing for a cable conductor: every inspector field and action, splicing onto it, and its own shield, since some cables carry a conductor with its own shielding inside the cable shield. | Must |
| REV-4 | **Splicing onto a cable conductor.** A wire end dropped on a conductor's body splices onto it, as it does on a plain wire. | Must |
| REV-5 | **Stacked wire ends share a connection point.** A wire end dropped on another wire's end joins it at that point: it never makes a splice. Only an end dropped on a wire's body splices into it. Two wires fanned out from one breaker terminal are both connected to the breaker. | Must |
| REV-6 | **Wires and cables keep their tidy routing when a part moves.** Moving a part (an LRU or anything else) moves, with it, each attached wire's end and that wire's nearest node to the part. For a cable it also moves the cable end and the cable's nearest route point. A splice on that nearest node comes along with it, so a branch spliced near the connector follows too. Nodes further out stay where they are. This keeps hand-aligned wires square to the pins instead of punishing neat routing. | Must |
| REV-7 | **Make cable never orphans a splice.** Bundling wires into a cable replaces their bend points with the cable's route, so a wire that holds a splice can't be bundled: Make cable is not offered while any selected wire holds one. Splices go on a conductor's leads after the cable is made (REV-4). A conductor's own shield shows as "own shield" in the tables' cable column (REV-3). Found in testing: bundling a wire with a branch spliced onto it left the splice loose and the branch's far end lost. | Must |
| REV-8 | **Dragging a wire's end moves it; `Ctrl`-drag extends.** "Wire" here and from now on includes a cable's conductors. A plain drag on a wire's end always moves that end, selected or not, whatever it is on: a pin, a shield end, a splice, another wire's end, or nothing. `Ctrl`-drag on a wire's end always extends: it starts a new wire from that point, joined to whatever the end is on (REV-5), with the wire's style copied (REV-2). A plain drag from a pin with no wire on it still starts a new wire. A splice is part of the wire it sits on, not a wire end: dragging it moves it (REV-41 now sets how a splice handles presses). A click without a drag does what it did before: it picks the pin, or selects the part or wire. Where several wire ends share one point, a plain drag moves the selected wire's end (selected objects take priority); with none of them selected, the most recently drawn wire's end. `Shift`-drag on a wire's end moves every wire end on that point together, so a whole fan-out is re-pinned in one drag. Dropped on a point that already holds other wires' ends, the two sets swap: the ends that were there go to where the drag started. Dropped on a free pin or empty canvas, they simply move. Replaces the gesture chosen with REV-5, where a plain drag on a selected wire's end fanned out a new wire and `Ctrl`-drag reconnected it. | Must |
| REV-9 | **`Shift`-click pulls a wire's end off, only with nothing selected.** With nothing selected, `Shift`-click on any connection point with wires on it (a pin, a shield end, a splice, a free point where ends meet) takes the top wire's end off it and leaves it loose, nudged one grid step back along the wire so it shows clear of the point; each further `Shift`-click takes the next one. Once anything is selected, even one item, `Shift`-click adds to the selection instead, as it does everywhere (LRU-121): the splice, the part, or the wire whose end was clicked. (Revised: it first pulled off a selected wire's end, and with wires selected it kept pulling wires off.) | Should |
| REV-31 | **Cursors follow the action.** Over a wire's end, selected or not, the cursor shows what a press will do: the four-way move cursor for a drag (move the end), the plus while `Ctrl` is held (extend), and the move cursor with `Shift` (move every end there). The cursor changes as soon as `Ctrl` or `Shift` goes down or up, without moving the mouse. | Must |
| REV-37 | **A wire end has one hit area.** A wire's end, connected or not, has exactly one hit area, the same size whatever the end is on, so the cursor over it is the one REV-31 gives and doesn't flip between the plus and the four-way cursor as the pointer closes in. Found: a loose end (and the point where wire ends meet) is stored as a hidden automatic point, and that point was hit as a part on its own, with a pin ring larger than the wire end's grab radius and a square body box around it. | Must |
| REV-38 | **A free wire end is never a splice.** A wire's end on nothing (and the point where two or more wire ends meet on nothing) is part of its wires, not an object of its own: hovering it shows the wire end's ring, never a part's square highlight; a click selects its wire, never a "Splice" in the inspector; it has no label and no hit area other than the wire end's (REV-37). Only a point on a wire's body is a splice (REV-5). Found: the hidden point under a loose end was hit, highlighted, selected and labelled as a part, through every path the automatic points weren't explicitly left out of. | Must |
| REV-39 | **A splice has one label.** A splice (and a free wire end) has no pin labels: only its own name, drawn like every other part's label. Found: a double-click on a splice's connection point opened the pin label editor that parts with named pins use, which added a second, grey, off-centre label in the pin-name style beside the splice's name. | Must |
| REV-40 | **A wire end on a pin is connected to the pin.** A wire end left lying on a pin (a part moved onto a free end, or a free end moved onto a pin) is connected to that pin when the move is dropped, so it never shows as connected while the tooltip and tables say "Free wire end / Not connected". Ends lying on a splice or on another free end join it the same way. Drawings saved with such ends are fixed when opened. The tooltip's "To" line is left out when there is nothing to connect to. | Must |
| REV-41 | **A splice: click selects, drag moves, `Ctrl`-drag wires.** A splice has one round hit area, the size of a connection point's, so the cursor over it doesn't change as the pointer closes in: the four-way cursor, or the plus while `Ctrl` is held. Hovering it shows the blue ring every connection point shows, selected or not (found after the first fix: the ring had gone, because drawing it failed with an error). A click selects it (`Ctrl`-click toggles it, `Shift`-click adds it), and its inspector panel has its **Label** field and Delete, with no layer order, rotate or mirror and no letter code. Double-clicking the splice or its label edits the label. A drag moves the splice, with its point on the wire, whether or not it is selected. `Ctrl`-drag starts a new wire from it, as from any other connection point. Unlike other connection points, a plain drag on a splice never takes wires off it: it moves the splice. `Shift`-drag on a splice does what it does on any connection point (REV-8): every wire on it comes off together and moves away with the pointer (the splice, left with no wires, goes, and its wire runs straight on). One wire's end comes off a splice with that wire selected first, then dragged away: selected objects take priority, so a plain drag moves that end. `Shift`-click on a selected wire's end there pulls it off (REV-9). (Revised: `Shift`-drag first moved the splice, and on a selected wire's end moved just that end.) Found: a plain or `Shift` drag on a splice started a new wire instead of moving it; a selected splice couldn't be dragged at all; the splice had a round pin area inside a square body area, so the cursor flipped; a selected wire's end on a splice could not be moved; the inspector offered Arrange, Rotate and Mirror and showed the letter code "N". | Must |
| REV-42 | **Wire ends and nodes in a selection don't count in the inspector.** A selection box still takes wire ends (the free points they lie on), bend points and cable route points along with what it selects, so batch moves carry them; that stays as it is. The inspector leaves them out: what it shows, and what its fields edit, is the rest of the selection. So a crossing box over some wires and a free end shows the wires' panel, and their color, gauge and the rest can be set together. A selection of only ends and nodes shows no panel. Found: a crossing box that picked up a wire's free end showed "2 items selected" instead of the wires' panel, and the end couldn't be `Ctrl`-clicked out of the selection. | Must |
| REV-43 | **A selection drags from any of its handles.** With several things selected, pressing any of them and dragging moves the whole selection, whichever handle is pressed: a part, a wire, a bend point, a wire's end or a cable's end. The selection drag takes priority over re-selecting. Found: with wire ends and nodes selected by a selection box, dragging from a wire's end (a cable conductor's too) dropped the selection and moved only the topmost wire's end; dragging from a node worked. | Must |
| REV-44 | **Join two wires.** With exactly two wires selected whose ends meet on a free point (nothing else on it), the inspector offers **Join wires**: the two become one wire running through that point, with the first wire's label and style, as one undo step. Cable conductors and shielded wires aren't joined (they run in a cable's route). **A wire never connects to itself**: two wires forming a loop join into one wire whose two ends lie on the same spot without being connected (each shows as an unconnected end), and no drag, drop or tidy-up connects a wire's end to its own other end. | Should |

**Wire and cable conductor compared (REV-3, REV-4).** Each field and action of a plain wire, and whether a cable conductor had it before the fix:

| Wire field or action | Conductor before | Now |
|---|---|---|
| Label (with variables), label slide, turn over, above / on / below | Present | Present |
| Gauge, color, tracer | Present (gauge falls back to the cable's) | Present |
| Shield | **Missing**: only the whole cable could be shielded | **Added**: *Own shield*, inside the cable's. It shows as a slimmer dotted stub round each lead where it leaves the band; its connection points are the stubs' outer ends (`{ c: wire id, p: 'shield:A' }`), and the checks treat it like a cable shield. Left alone in its cable, it becomes the cable's shield. |
| Splice onto its body; start a wire on its body | **Missing**: the wire tool skipped conductors | **Added** on its leads. The stretch inside the band, inside a shield, and a drain's hook still take no splice. |
| Batch editing with other wires (REV-1) | Missing (for every wire) | Added |
| Copying its style to new wires (REV-2) | Color and tracer only (for every wire) | Every parameter, its shield included |
| Reconnect an end, carry on from a loose end, bend a lead, double-click to edit, delete | Present | Present |
| Tidy moves (REV-6) | Missing (for every wire) | Added: its lead's nearest bend, and the cable's end on that side |
| `Ctrl`-drag the body to move it whole | Not applicable: a conductor runs in its cable's route, so `Ctrl`-dragging the band moves the cable whole | Unchanged |
| Bundle into a cable (**Make cable**) | Not applicable: already in one | Unchanged |

Decisions with the fixes: a wire end counts as placed on another wire's end within a small grab radius that keeps a few pixels at any zoom (REV-5). (Superseded by REV-8: a plain drag on a wire's end moves it and `Ctrl`-drag extends.) A cable's "nearest route point" (REV-6) is its end on that side; it moves once every part its conductors meet there moves. Moving a splice or a loose end does not pull nodes along, and `Ctrl`-drag and `Shift`-drag keep their own behaviour.

### 16.2 The box

| ID | Issue and required behaviour | Priority |
|---|---|---|
| REV-10 | **Sub-group headers get their own column.** Group and sub-group headers no longer share a line. Group headers stay where they are; every sub-group header moves inwards to its own vertical alignment, with its own space, so all sub-group headers line up with each other. | Must |
| REV-11 | **Sub-group bars are never covered.** A sub-group header's halo must not cover its bar, so separate sub-groups never look like one long bar. | Must |
| REV-12 | **Sub-group bars sit further inside the box,** away from the LRU outline. | Must |
| REV-13 | **The shield hint mirrors the sub-group bars.** The mark for pins to be shielded together sits the same distance from the LRU outline as the sub-group bars, on the other side of the outline, and is never covered by the pin labels. | Must |

### 16.3 Tables

| ID | Issue and required behaviour | Priority |
|---|---|---|
| REV-20 | **Tables follow the box's order.** Pin table and interconnect table rows are in the order the pins are drawn on the LRU, not by pin number. Reordering pins on the canvas reorders the tables. | Must |
| REV-21 | **The interconnect table is about LRUs.** Every row starts at an LRU pin and branches out from it. Connections that don't touch an LRU are not listed. | Must |
| REV-22 | **Splice-aware destinations.** A row's far end is found by following the wiring through splices, nodes and stacked ends to the real destination (another LRU pin, a breaker, a bus, a ground), never "splice". If a second power pin is wired to a splice on the first pin's wire, the table shows the second pin connected to the breaker too. Where one connection fans out to several destinations, each gets its own row. | Must |
| REV-23 | **The HUD condenses while the tables are open.** There isn't room for both at full size. With the tables panel open, the key bar (the HUD shown when no tool is active) is hidden, and a tool's HUD (wire, placing and the rest) shows only its top row: the tool, its keys and its name. The rest (color rows, next steps, hints) comes back when the panel closes. | Must |

### 16.4 Drawing

| ID | Issue and required behaviour | Priority |
|---|---|---|
| REV-30 | **Arrange (layer order).** Bring to front, Bring forward, Send backward and Send to back, as in any drawing app, from a row of four symbol buttons (no text; each has a tooltip naming it and its keys) under the inspector heading **Arrange**, and from `Ctrl` `]`, `Ctrl` `[`, `Ctrl` `Shift` `]`, `Ctrl` `Shift` `[`. They act on the selection: parts among parts, wires among wires, cables among cables. Wires (and cables) are always drawn above parts. What is on top is drawn last and is hit first. Each change is one undo step. | Should |
| REV-32 | **Labels never get in the way of objects.** A label's hit area never takes a click meant for an object: where a wire (or a part) and a label overlap, the object wins, and the label is picked only where nothing else is. A wire's own label no longer covers the wire it labels. | Must |
| REV-33 | **Wire nodes are squares.** A wire's bend points (nodes) are drawn as small squares with rounded corners, as they were, not circles. Circles are for connection points (8.6). | Must |
| REV-34 | **The label editor sits on the label.** Editing an object's label in place opens the text box exactly over the label text, as it did before; it had drifted well away from it. Find what moved it and fix the cause. | Must |
| REV-35 | **The connection tooltip is consistent and correct.** Hovering a connection mark (LRU-107) shows both ends of each connection in the same style (neither end bold). A free wire end, on nothing, says **Not connected**, as an LRU pin does; it never says Splice. | Must |
| REV-36 | **More room for the canvas.** The top bar is 40 px high and the view tabs 26 px. | Should |
| REV-45 | **The tool bars stay short.** A tool's bar (the HUD) is four lines at most: the tool and what to do next, on one line (cut short with an ellipsis when there isn't room, the whole text in its tooltip); the choices (Multi Conductor and the like) with any note; the swatch rows side by side (Color and Tracer on one line, stacking only when the canvas is too narrow); and the key hints, always on a row of their own so they're never mistaken for choices. The style copied from the selected wire (REV-2) is a note on the choices line, never a row of its own. The wire bar went from about 160 px to about 110 px. Found: extending a placed wire with a styled wire selected added a Copied row whose text was squeezed into the 46 px label column, wrapping it over four lines and making the bar about 250 px tall. | Must |
| REV-46 | **The bar's top row says it briefly.** The top row of a tool's bar reads: the keys, the name, anything that belongs beside it (the copied wire style, REV-2, in the normal text colour, not muted), then a separator, then what to do next in a few words. Every such hint is cut to the essentials ("click or drag from a point to start", "click to bend · click a connection to end", "placed · click for another"); keys go on the hints row (`Enter` loose end, `Enter` place the ends). | Should |
| REV-47 | **Momentary switches have throws and poles; Normally closed is a toggle.** The momentary (push button) family takes the same expansion as the other switches: `S` `M`, then the throw (`1` single, `2` double), then the poles (`1`–`4`). A single throw momentary is normally open or normally closed; which is a **toggle** chip in the bar (**Normally closed**), not a chip of its own (`C` still types it). This is the first part option shown as a toggle: any part with an on/off option can offer one the same way. A double throw momentary has a normally closed and a normally open contact from one common, moved together by one stem, like the push to test lamp's switch (pins C, NC, NO, numbered by pole). More poles are linked to the first, which carries the button, by a dashed line, as on a switch. | Should |
| REV-48 | **The inspector and the tool bar are docked to the canvas edges.** The inspector sits solidly in the top right corner (under the view tabs when they show), touching the top and right edges, with only its bottom left corner rounded. When its content is taller than the canvas has room for, it stops at the bottom edge (above the tables when they are open), scrolls, and squares all its corners. The tool bar (HUD) sits solidly on the bottom edge (on top of the tables when they are open), centred, with only its top two corners rounded. | Should |
| REV-49 | **The inspector returns to full height when the tables close.** Closing the tables panel left the inspector capped at the height it had above the tables. Only while the tables are open does the inspector leave room for them. | Must |
| REV-50 | **A box placed over another hides everything of the one beneath.** With two LRUs overlapping, the lower box's pin numbers, pin functions, connector names, name and pin connection marks were drawn over the upper box, overprinting its own text. Whatever lies under a box's body (its outline, not its leaders) is hidden now, and a pin hidden there can't be clicked or wired; the box on top is the one placed (or brought forward) last. | Must |
| REV-51 | **Checks warn when two LRUs overlap.** Overlapping boxes showed no warning, though a pin can be hidden under the other box or stacked on its pins. A warning names both LRUs and selects the first. | Should |
| REV-52 | **The template search (B) is a page of the tool bar.** It opened as a panel of its own floating over the bar. It is one of the bar's pages now, like any mode's: a back button, the B key, the LRU name and the search field with the template count on the top row; the matches under it; the plain black box and import choices; then the key hints. The bar widens for the list. | Should |
| REV-53 | **The template search is wide enough for the names.** Long template names (with their model numbers) were cut off. The search page is wider (up to 920px), the template column takes most of it, and each template's model (often a long description) sits on a smaller line of its own under the name, wrapping as needed, so nothing is cut off. | Should |
| REV-54 | **Adding pins with Ctrl+Enter past the screen edge doesn't break the screen.** On a black box zoomed to fit, adding pin after pin with Ctrl+Enter broke the layout once the pins ran off the edge of the screen. | Must |
| REV-55 | **The tool bar never covers the inspector.** Docked full height, the inspector's last rows sat under the tool bar where the two met at the bottom right. Where the bar reaches under the inspector, the inspector now stops above it. | Must |
| REV-56 | **The inspector is solid.** Its slightly see-through background let the box's pin names show as ghost text behind its fields. | Must |
| REV-57 | **Edit template shows the template's identity once.** The read-only name, version, make and source stayed above the form that edits the same fields; while editing, only the form shows. | Must |
| REV-58 | **The LRU panel keeps its identity together** (part 10). Unit part number and mod level sit with the reference designator and label, before the Pins section, not after it. | Should |
| REV-59 | **Template notes and Open source are actions,** with Compare with template and Edit template at the end of the LRU panel, not in its identity block. | Should |
| REV-60 | **Checks and Views come before the actions** (part 10: relationships, then actions). They were after Delete. | Should |
| REV-61 | **Views shows only for what a view can be made of.** With pins picked it shows only when they are exactly one connector (a connector face); any other pick hides it. | Should |
| REV-62 | **Every inspector section has a help bubble** (8.5): the template block, Arrange, Checks, the connector's harness part numbers and a pin's function. | Should |
| REV-63 | **Locked empty fields don't invite typing.** On a linked LRU an empty locked field shows a dash, not an example such as "e.g. 28 V". | Should |
| REV-64 | **A linked pin's function and notes always show the template's value** (12.5, LRU-27), with Reset only once this job has changed it. | Should |
| REV-65 | **A pin's links name the other pins in full:** connector, number and function, as far ends are named, not just a number. | Should |
| REV-66 | **A single picked pin's connector, group and sub-group are links,** as they are with several pins picked: each picks all that part's pins. | Should |
| REV-67 | **Ctrl+G isn't offered on a whole group.** Picking exactly a group's pins no longer offers to make them a sub-group of that same group. | Should |
| REV-68 | **A black box has make and model fields** (LRU-1), before it is saved as a template; Save as template starts from them. | Should |
| REV-69 | **The hidden pin count shows whenever pins are hidden** (LRU-150): by Hide unused pins, or by a hidden group, sub-group or connector. | Should |
| REV-70 | **The template search is a tool,** like the wire and every family: opening it ends any other tool and closes the inspector, and closing it goes back to Select. It no longer leaves the inspector open and shortened under the bar. | Must |
| REV-71 | **One vertical rhythm in the inspector:** 10px between blocks (title, template line, fields, sections, button rows, Arrange), no trailing space inside a section. | Should |
| REV-72 | **Views is a section like the others:** the same heading as Pins and Checks, and placed before the actions on every panel, not after them. | Should |
| REV-73 | **The tool bar has no B B key:** B opens the search, whose page offers the plain black box. | Should |
| REV-74 | **The inspector is a column of sections:** every top-level block is an `insp-section` (identity, pins, configuration, job notes, attached, checks, views, Arrange, actions; a pick's connector, harness side, group, links, wiring; the template form's template, source and notes), and only sections space and separate: 12px and a line between sections, 10px between blocks inside one. No other inspector element carries a margin for this. An empty section (its buttons all hidden in a view) goes. | Must |
| REV-75 | **Every section is titled alike:** Arrange, Configuration, Job notes, Attached, a conductor's Cable and the template form's Template and Template notes take the same section title as Pins and Checks, not a field label. | Should |
| REV-76 | **The help icon is a lowercase i** everywhere, in an uppercase field label too. | Should |
| REV-77 | **The title is always the first section, on its own:** the title row (the var-title, the key sequence and the help i) is a section of its own at the top of every panel. A linked LRU's title is its template: name, version and where it's kept; the template's make, part number and source move to a Template section below. A pick's "On GTX 345. Esc clears the pick." note becomes the title's path, which starts with the LRU's name (a link back to the LRU). | Must |
| REV-78 | **The label is always the second section, on its own:** the Label field (a part, splice, wire or cable), or a connector's, group's or sub-group's Name, or a pin's Number and Function, is its own section right under the title. It was inside the title's section, so it wasn't wrapped as a section of its own. | Must |
| REV-79 | **Views, Arrange and the actions are always last, in that order:** everything about the selection comes between the label and them (the edit-template bar too). One function orders the sections by their role, so no panel can put them elsewhere. | Must |
| REV-80 | **An actions row holds at most two buttons:** buttons go two to a row, at equal width; a button alone in its row takes the full width. | Should |
| REV-81 | **Delete is always the actions' last button, full width,** on its own row (Delete, Delete cable, Delete conductor, Delete connector). | Should |
| REV-82 | **The pick alone decides the panel:** inside an LRU only pins are picked, and clicking a connector's, group's or sub-group's name only picks its pins (LRU-170). The inspector works out the panel from the picked pins, so picking the same pins by hand shows the same panel. Found: a part's hidden pins (unused pins, say) can't be picked by hand, so a hand pick never matched a part that had any; hidden pins no longer count against a match. | Must |
| REV-83 | **A pick's title is two lines:** the title and its help i always on the first line; under it "{what is picked} in {path}", the path from the lowest part to the highest, left to right (sub-group, group, connector, LRU), each a link. A path too long for the line wraps one part at a time, never the whole path at once. | Should |
| REV-84 | **No Checks section in the inspector:** warnings are listed only in the Checks panel. | Should |
| REV-85 | **Checks goes straight to the problem:** clicking a warning centres and zooms on the pins it is about (else its wires, else its parts, both parts of an overlap), in the canvas left free by the Checks panel and the inspector as they actually are. Found: it framed the whole LRU, so on a tall LRU the pins could sit far from the centre at a low zoom; it ignored the wires on an LRU's warnings; it framed only one of two overlapping parts; and it assumed the inspector's width. | Must |
| REV-86 | **The Link buttons are toggles:** with pins picked, Twisted pair, Twisted triple, Shield and TX/RX each show pressed when the picked pins are exactly that link, and a click on a pressed one unlinks them. Found: they only ever made links, so clicking Shield again stacked a second shield link and left the first behind with no signal pins; the only way back was Unlink on one pin's panel. Making a link now also drops any link of the same kind it takes every pin from, and a shield link whose drain is taken. | Must |
| REV-87 | **Link is a section of its own** on every pick of two or more pins of a black box (or a template being edited), not a row hidden in the collapsed "Its N pins" fields of a connector's, group's or sub-group's panel. Its help says how a link is made and how it shows on the box. | Should |
| REV-88 | **Sub-group bars hug the outline:** a sub-group's bar sits just inside the box's outline (0.3 grid from it, was 0.6), and the function texts beside it move out with it, so the bar reads as part of the box edge, not a mark in the middle of the box. The link capsules outside the box stay where they are. | Should |
| REV-89 | **A group lands where it is put:** a group (or sub-group) moved by its name, by the arrow keys, or as its whole picked pins stays in its connector, going above or below the other groups there; it never drops out of the connector. Only single pins and partial picks move in and out of connectors. A drag lands the group where the point it was grabbed by is, not its first pin. Found: every move took whichever place put its first pin nearest, and just outside the connector was often nearer than below the next group, so a group at a connector's foot fell out of it, and a drop by the name (above the first pin) landed a row off, so the foot of a connector was hard to reach. | Must |
| REV-90 | **Drags are live:** pins, groups, sub-groups and connectors move with the pointer while dragged, snapping to each place they can go; on release they stay exactly where they are and nothing moves afterwards. The faded pins and the blue insertion line are gone. (Reverses the drop preview of the first design review, 8.3.) | Must |
| REV-91 | **Group and sub-group names by the box's edge:** a sub-group's name sits by its bar at the box's edge, like the group's name, not in a column further into the box: the first sub-group of a run after the group's name on the group's row, each other one just above its first pin. A pin, group or sub-group dragged by its name only goes to the other side once it is dragged across the middle from where it was grabbed, so a name further in no longer sends it across. | Should |
| REV-92 | **Pin numbers stay put; link marks further out:** every side's leaders keep the room link marks take, whether or not there are any, so a pin's number never moves when a link is made. The number is placed from the connector's outer outline (the pin tips), so a long connector name that widens the outline doesn't pull it in. Link marks sit further from the box (0.9 grid from its outline), still inside the middle of the connector's outline. | Should |
| REV-93 | **`Shift`-drag no longer leaves wires:** a plain drag moves the selection with the nearest wire and cable nodes (REV-6); `Ctrl`-drag moves it alone, off everything; `Shift`-drag moves it without those nodes, only the wire ends on its pins following. The same with the arrow keys. Leaving a new wire on each unwired pin (LRU-104, LRU-146) is removed. | Must |
| REV-94 | **Groups leave connectors again:** a whole group or sub-group (moved by its name, or as its whole picked pins) stays in its connector while the pointer is over the connector's outline (REV-89), and leaves it once dragged clear of the outline. With the arrow keys, a step past the connector's end takes it out. Found: since REV-89 nothing took a group out of a connector. | Must |
| REV-95 | **Pins leave groups by dragging:** a pin, or part of a group, dragged clear of its sub-group leaves the sub-group and stays in the group; dragged clear of its group it leaves the group too. While the pointer is over its own group it stays in. Leaving a connector keeps the group, since a group can span connectors. `Ctrl` `Shift` `G` and Ungroup still take pins out one level. Not on a linked LRU. Found: a drag always kept a pin in its group, so only Ungroup took it out. | Must |
| REV-96 | **The linked LRU panel is trimmed:** the template's make and model are a muted line under the title, and its Template section goes. Its part number is the Unit part number field's placeholder. The Source row is removed: Open source covers it, and Open source shows only when the template names a source. Template notes shows only when the template has notes. The Pins section gives only the counts. Configuration shows only when the unit has configurable pins or already has configuration text. | Should |
| REV-97 | *(Arrange part replaced, REV-115: Arrange always shows, disabled when nothing overlaps.)* **Views and Arrange only when they apply:** outside a view, New view and Add to view are buttons in the actions, with no Views section; inside a view the In this view section stays. Arrange shows only when a selected part overlaps another part, or wires are selected. | Should |
| REV-98 | **A black box's make and model are in Save as template:** the Unit section no longer has them; the Save as template form's Maker and Model fields hold them (replacing REV-68). The title keeps its `B` `B` keys, as the title rule (REV-77) asks. | Should |
| REV-99 | **A linked pin shows only what it has:** no Number field (the number is in the title's path); the template's pin properties are a short read-only list of the filled-in ones, the full fields only in Edit template; Possible functions only in Edit template; the "Template:" line under a field only once this job changed it (replacing REV-64); and one Jump to the far end, the far end's link. | Should |
| REV-100 | **Linked connectors and groups show only what they have:** no locked-fields note; a connector's type, gender, contacts, mounting, face and harness side part numbers are a short read-only list without the empty ones; a group shows its color as a chip; several pins picked on a linked LRU show only Notes. The full fields only in Edit template. | Should |
| REV-101 | **Pin movement starts again from rules (8.10):** each side of the box is a tree of connector blocks, runs in no connector, groups, sub-groups and pins, with its order kept at every level. A plain move only reorders; only `Ctrl`-drag, `Ctrl` + arrows and the commands change what a pin belongs to. A drag leaves a ghost at the source and shows the selection inserted at the nearest valid place until it is dropped. A sub-group's pins reorder inside it, and a whole sub-group can move to another group. `Ctrl` `Shift` `G` and `Ctrl` `Shift` `J` remove a whole sub-group, group or connector picked. Replaces REV-89, REV-94 and REV-95. Found: dropping by nearest row guessed wrongly what pins belonged to at every boundary. | Must |
| REV-102 | *(Reverted, REV-104.)* **Bigger group and sub-group names:** a group's name is 11 px and a sub-group's 10 px (both were 9 px), and each name's hit box is at least as tall as a pin's text's, with a little room either side, so they are easy to grab. Found: the names were too small to grab reliably. | Should |
| REV-103 | *(Reverted, REV-104.)* **A sub-group's name has a row of its own:** the layout leaves a free row above each sub-group, as it does between groups, and the sub-group's name sits there, lined up with its pins' functions. A group that starts with a sub-group has its name in the row above that. Replaces the placement of REV-91 (on the group's row, or squeezed between two pins). Found: neither earlier place read well. | Should |
| REV-104 | **A sub-group's name sits beside its function texts:** REV-102 and REV-103 are undone (names back to 9 px, no extra row above a sub-group). A sub-group's name sits in line with its pins' function texts, just past the longest of them, further into the box (on a right-side connector, to the left of the texts), and centred on the sub-group's rows. The box widens to fit it. Replaces the placement of REV-91. Found: a row of its own for the name read worse. | Should |
| REV-105 | **Free text labels:** a Text tool (`A`, for annotation) places a text label on the canvas. It behaves like a part (select, drag, nudge, delete, layer order, undo) but has no connection points and no label of its own. Its text keeps new lines (`Enter` in its text field starts a new line), it has a text size (px, stepped like a rating), and `Tab` or its turn button turns it to any of the four directions. It isn't mirrored. Placing one selects it with its text ready to type; double-clicking it opens its text. Found: the app had no plain text labels. | Must |
| REV-106 | **Text label alignment:** a text label's lines line up left, centred or right (a three-way button in its inspector). Left is the default. Found: a label of several lines could only be left-aligned. | Should |
| REV-107 | **Bold and italic text labels:** two toggles in a text label's inspector make its text bold, italic or both. | Should |
| REV-108 | **A frame round a text label:** a toggle draws a rounded box round the text, for notes and callouts. The frame counts toward the label's bounds, so it selects and moves with it. | Should |
| REV-109 | **A text label's leader:** a toggle adds a line from the label to a filled dot. With the label selected, its dot shows a blue ring and can be dragged (it snaps to half a grid step); the line starts at the nearest edge of the label (or its frame). The dot moves with the label. | Should |
| REV-110 | **Drawing variables in text labels:** a text label's text may hold `{file}` (the drawing's name), `{date}` (today's date, as the printed title block shows it) and `{rev}` (the drawing's revision). Buttons under its text field insert each one at the caret. The drawing's revision is a new field, kept with the drawing and edited in any text label's inspector. Unknown `{words}` stay as typed. | Should |
| REV-111 | **Text label colour:** a text label is black, grey (muted, for side notes), red, blue or green; its frame and leader take the same colour. A selected label still shows blue. | Should |
| REV-112 | **A framed text label is filled:** its frame has a white background, so the label stays readable over the grid, wires and parts beneath it. | Should |
| REV-113 | **A text label's variables are chips:** its text field works like every other label field. Each variable shows as a chip with its value; drag a chip to move it, and drag it out or double-click it to remove it. The field titles Drawing name, Date and Revision can be dragged into the text to insert their variable, and typing `{file}`, `{date}` or `{rev}` makes a chip too. Unlike other labels it keeps new lines (`Enter`). Replaces REV-110's insert buttons. | Should |
| REV-114 | **Duplicate (`Ctrl` `D`):** copies the selected parts, wires and cables two grid steps down and to the right, and selects the copies. Wires between copied parts (and their splices and free ends) come along; a wire to a part left behind doesn't. A cable comes along only with all its conductors; a conductor copied without its cable is a plain wire. One undo step. Copy and paste was dropped: with one canvas, it would do no more than Duplicate. | Must |
| REV-115 | **Every inspector panel has the same base sections:** the title, the label, Arrange and the actions, always in that order. One that doesn't apply is still shown, disabled, with a line saying why (e.g. "Nothing overlaps the selection.", "Select one item to edit its label."). Arrange no longer comes and goes (this replaces REV-97's rule for Arrange). A text label's text is its label section. Found: the text label's panel had no Arrange. | Must |
| REV-116 | **Favicons:** the page has an icon (the Wireable mark) for browser tabs, bookmarks and a pinned or installed app, in SVG with PNG fallbacks. | Should |
| REV-117 | **The top bar, redesigned:** a menu button (☰) holds Projects, New, Open, Save, Export PNG, Print or PDF and Demos, each with its shortcut. The Wireable mark and name stay. The drawing's name comes right after them, larger and bold, with its save status beside it; in a project, the project's crumb (with its close ×) is before it. Undo and Redo move to the right beside zoom; Checks, Tables and help stay. Found: on a 1920 × 1080 screen at Windows scaling the bar was cramped and the save status was cut off. | Must |
| REV-118 | **A text label's box sits on the grid, its text centred in it:** the box (framed or not) is a whole number of grid steps wide and tall, just big enough for the text and its padding, with its top-left corner on the label's grid point. The text block is centred in the box both ways (its lines still line up left, centred or right among themselves); vertically it centres on the capitals. Turning it keeps the box on the grid. Found: the text sat at no clear grid place, and in a frame it wasn't centred. | Must |
| REV-119 | **Side panels dock by one rule:** the inspector, the template notes and the Checks panel are laid out by one function. The first visible one docks to the right edge of the canvas (flush with the edge and the top, like the inspector); each next one attaches to the left of the one before it, tops level. So Checks attaches beside the inspector (or the notes) when the inspector is open, and docks to the right edge when it isn't. Checks used to float at the left. | Must |
| REV-120 | **Menu flyouts open beside the menu:** an item that opens a list (Demos) keeps the menu open and shows its list to the right of the menu, top level with the item, like a Windows submenu; hovering the item opens it too. Any other item runs and closes the menu. Picking from the list, Esc or a click outside closes both. | Must |
| REV-121 | **Moving a chip leaves no stray spaces:** taking a chip out of a label (dragging it away, dragging it out, double-clicking it) also takes out the space it leaves doubled; dropping one adds a space only beside a letter, not beside a space or a line break. Found: dragging chips around a text label's text left arbitrary spaces. | Must |
| REV-122 | **A framed text label hides what's under it:** its filled frame covers the labels, pin texts and connection marks of the parts beneath it in the layer order, as an LRU's body does (REV-50); a part's texts that reach past its outline are covered too. An unframed label stays see-through. Found: a part's text drew over a text label arranged to the front. | Must |
| REV-123 | **A text label shrinks back when a line break is deleted:** its text never ends in a blank line, so the line break the browser leaves at the end of the field after an edit no longer keeps the frame, and the label's hit box, a line taller. Found: after typing a new line and deleting it, the frame and hit box stayed tall. | Must |
| REV-124 | **Docked panels follow one rule for edges and corners:** the inspector, the template notes and the Checks panel all sit flush at the top of the canvas (under the top bar, or the views bar when there is one), side by side with no gap, the first against the right edge. A corner is rounded only where it floats over the canvas; a corner against the screen edge, the top, the bottom of the canvas, the Tables panel or a taller neighbour is square. Borders show only on sides that face the canvas. Found: the inspector squared its corner when it ran down to the Tables panel, but Checks didn't. | Must |
| REV-125 | **Chips sit between words, never inside one, in every label field:** a chip dropped inside a word goes to the nearer end of that word; it may also go at the very start or end. Wherever it lands it has a space between itself and a word on either side (none at the start or end of a line). Taking a chip out (dragging it elsewhere or out, or double-clicking it) removes it and the spaces round it, leaving one space if words are on both sides. A chip typed against a word gets its spaces when the field is left. Found: dragging a chip into a word and out again left stray spaces. | Must |
| REV-126 | **Panels keep their gap and dismiss each other:** docked panels are 8 px apart again (still flush with the top); a corner is square only against the screen edge, the top or the bottom of the canvas (or the Tables panel). Opening the Checks panel closes the template notes, and opening the notes closes Checks; the inspector neither closes nor is closed by them. The notes panel has a close button (×) like Checks and goes away only by it, by opening Checks, or by the inspector's Notes button; changing the selection, clicking elsewhere or leaving its text no longer closes it (each spell of typing in it is one undo step). Replaces REV-124's flush, gapless neighbours. | Must |
| REV-127 | **Text labels draw over wires:** text labels are a layer of their own above the parts, the wires and cables and their labels; among themselves they keep their layer order. A framed one hides what is under it; a click on a label picks it before the wire or part under it. | Must |
| REV-128 | **Duplicate follows the mouse:** `Ctrl` `D` makes the copies and they follow the mouse, a grid step at a time, until a click places them (one undo step); a right-click or `Esc` takes them away again, leaving no undo step and the old selection. Other shortcuts wait until they're placed or gone. The bar shows how. Replaces REV-114's fixed two-step offset. | Must |
| REV-129 | **The drawing's revision in the title block:** the printed or PDF sheet's title block shows the drawing's revision (REV-110) when it has one. The revision belongs to the whole drawing, views included. | Should |
| REV-130 | **Small text label fixes:** the Drawing name and Date shown in a text label's panel, and `{file}` on the canvas, update as the drawing is renamed; a new label's text field takes the keyboard at once, so the first key typed after placing it goes into the text; the drawing's name in the top bar sizes to its text in browsers without CSS field sizing too. | Should |
| REV-131 | **Interconnect table: LRUs only, or everything:** an *LRUs only* switch in the table's header, on by default. On, the table lists the connections that start at an LRU, to anything (as REV-21/22 had it). Off, it lists all the wiring between parts, LRU or not, each connection once, so a drawing with no LRUs has a table too. The choice is remembered, and printing, PDF and CSV follow it. | Must |
| REV-132 | **Wire color and tracer tell apart:** on a wire with a tracer, the wire's own color shows in long dashes and the tracer in short ones, 5 : 2 (10 and 4 drawing units); before, both were the same length and it was unclear which was which. | Should |
| REV-133 | **Export PDF makes a PDF:** Export PDF made the same print dialog as Print. It now makes a PDF file and opens it in a new tab: the drawing as an image with a vector title block, the tables as text over as many pages as they need, with column headings repeated and the name, date and page number on each page. No library and no server; if no tab can open, the PDF is downloaded. | Must |
| REV-134 | **No rotating or mirroring several items:** Rotate and Mirror (and `Tab` / `Shift` `Tab`) work on the part being placed or one selected part; with several items selected they do nothing, and the panel has no buttons for them. | Should |
| REV-135 | **Several items show what they share:** the panel for a selection of several items no longer has a Label section. It shows what every selected item has, each field setting all of them as one undo step and reading *mixed* where they differ: wires (with any splices on them) get label, gauge, color, tracer and shield; parts get the values they all have (a rating, a light color, a text size); text labels get their style (alignment, bold, italic, color, frame, leader). | Should |
| REV-136 | **Ctrl over a wire shows the move cursor:** hovering a wire (or a shielded single wire) or a cable with `Ctrl` held shows the four-way move cursor, since a `Ctrl`-drag moves the whole wire or cable; a cable's conductors don't, as they have no `Ctrl`-drag; it changes as `Ctrl` is pressed or let go, without moving the mouse. | Should |
| REV-137 | **Note flags:** manuals mark pins, wires and parts with numbered triangles that point to a notes list. The app has no such mark; the H-19 example fakes them with "△4" text that isn't tied to any note. Found recreating 400W manual Figure H-19 (`resources/examples`). Built by REV-148: the example now uses real flags. | Should |
| REV-138 | **Ends that go off the sheet:** a wire to other equipment ("to other COM mic keys", an optional intercom mic) can end on a labelled terminal, but the checks still call its input undriven (LRU-80). The app needs a way to say an end goes to equipment not drawn, which the checks then trust. Found in the H-19 example (3 warnings). | Must |
| REV-139 | **Shared return pin reads as a split pair:** when one pin is the return for two signals (GMA 340 J1-10 is COM audio LO and mic LO, as the manual has it), the pair check (LRU-82) says the mic pair is split. A pin shared on purpose should not count. Found in the H-19 example. | Should |
| REV-140 | **Display choices aren't template differences:** hiding unused pins, hiding a connector and moving pins or groups for the drawing each count as "differs from its template" (LRU-85), which buries real overrides. The moved-pins line also prints an empty value: "(template: )". Found in the H-19 example (2 warnings). | Should |
| REV-141 | **Connector names across templates:** the GMA 340 template names its connector J1 (the unit's jack) where the manual's drawings say P1 (the harness plug); the GNS 430W template uses plug names (P4002). One rule for all templates, or both names shown. | Should |
| REV-142 | **One drawing, several options:** manuals often draw one interconnect for many units (H-19 has nine audio panels in a pin table) or give alternatives inline ("9/(13)": COM 1 / COM 2). The app draws one concrete case; the rest can only go into a note. | Could |
| REV-143 | **Conductor colors the source doesn't give:** a new cable colors its conductors WHT, WHT/BLU, WHT/ORN... automatically. Recreating a manual drawing that gives no colors, they are invented; a cable needs a way to have none. | Could |
| REV-144 | **A notes list:** notes are free text in a text label, with no numbering or links from flags (REV-137), wires or parts to a note. Built by REV-148. | Could |
| REV-145 | **A cable with a label and under two route points throws:** cableLabelLayout fails on every draw and hover. The UI can't make such a cable, but a script or an edited file can; it should draw without the label instead. | Should |
| REV-146 | **Conductor leads fan out diagonally:** a cable's conductors run straight from their pins to the cable's end; drawing them square, as manuals do, takes hand-placed bend points on every conductor (the user's edit of the H-19 example). A square default, or a one-click tidy, would save that. | Should |
| REV-147 | **Esc throws away a wire being drawn:** a wire started by accident had to be finished and then deleted. Now `Esc` cancels the wire (or a new cable conductor) being drawn, adding nothing; `Enter`, a double-click or a right-click still end it loose where it is. | Must |
| REV-148 | **Notes tool:** a numbered notes block (`A` `N`) with flags that point at the drawing, replacing free-text notes (REV-137, REV-144). Design in part 17; built in `js/notes.js`, with the general resize handles (17.6). The H-19 example uses it. | Must |
| REV-149 | **Notes and flags in views:** a view shows only LRUs and wires (text labels don't show either), so 17.7's rule (a flag shows in a view whose area it falls in, a block if added) is not built yet. | Should |
| REV-150 | **B keys swapped:** `B` picks up a plain black box; `B` again while placing a box (plain or from a template) opens the template search. Replaces the timed B B (a second B within 600 ms in the search field) and supersedes REV-73's order. | Must |
| REV-151 | **Hidden pins vanish mid-edit:** with Hide unused pins on, a pin's visibility follows whether a wire is on it right now, so pulling a wire off a pin to move it makes that pin disappear at once, and the box's layout shifts under the drag (other pins, and the wires on them, move). Pins should not hide while the user is working on them. Agreed fix (2026-12-07): each LRU keeps one list of hidden pins (`c.hiddenPins`), changed only by its two buttons. **Hide unused** puts the pins with no wire on the list; **Show unused** takes them off. With the LRU selected they act on all its pins; with pins picked (a pin, or a group's, sub-group's or connector's header) on those only. Nothing hides or shows by itself: a wire coming off a pin leaves it shown, and a wire landing on a listed pin takes it off the list. The Hide unused pins checkbox and the connector, group and sub-group Hide toggles go; drawings and templates that used them start with those pins on the list. The list is the drawing's display choice, not a difference from the template. | Must |
| REV-152 | **A conductor's lead vanishes while its end is dragged:** dragging the end of a cable conductor off its pin, the conductor isn't drawn until the drag ends. | Must |
| REV-153 | **One way to draw and hit a label:** labels were drawn and hit-tested several ways: some had a hover halo, some didn't, and their hit areas had different padding. Every label (a part's name, pin numbers and functions, connector, group and sub-group names, wire and cable labels) has one hit area: its text's box plus the same padding on every side, and hovering any label shows a halo that is exactly that hit area. One code path makes the hit area and draws the halo. | Must |
| REV-154 | **LRU labels one size, group names easier to hit:** a box's own labels (pin numbers, pin functions, connector names, group and sub-group names) are all one font size, which makes group and sub-group names larger than before. A group's name sits in the blank row above its pins, so its hit area no longer overlaps the hit areas of the pins below it. Groups and sub-groups are made-up groupings, not real things like pins and connectors, so their names keep their own (accent) color. | Must |
| REV-155 | **Hide pins in a connector face view:** in a face view the LRU shows the view's own pins, not the master's hidden list, so its hidden count differs from the master's. A view keeps its own hidden list per LRU (in the view's layout), with the same Hide unused and Show unused buttons acting on it (unused here: no wire in the master), so the LRU can be made shorter in the view. A pin hidden in the view is not colored on the connector faces. | Must |
| REV-156 | **Connector face text too small:** contact numbers, face titles, the connector line and the legend are larger, in proportion to the contacts and the outline. | Must |
| REV-157 | **Contacts outside the 78-pin face:** on the GNS 430W's 78-pin high-density D-sub, contacts sit on or past the outline, worst when they're highlighted. The face outline is sized from its widest row plus the highlight ring, and the D-sub's slanted sides are inset only as far as its shorter rows allow. Check the 78-pin layout (rows of 20, 19, 20, 19). | Must |
| REV-158 | **Group fences on connector faces:** as in Garmin's drawings, each group's contacts on a face are wrapped in a rounded fill (a fence) in the group's legend color, so groups stand out; the contact rings alone were too subtle. | Should |
| REV-159 | **Dialog buttons fit their text:** in Add to view (and every other project dialog), a long view name overran its button; buttons grow and wrap to fit their label, and a dialog with many choices scrolls inside the window. | Must |
| REV-160 | **Interconnect table reads left to right:** the LRUs are taken in their order on the canvas (the view's, in a view), left to right; a connection between two LRUs is listed from the one further left, and rows are grouped by that pair: A to B, then A to C, then B to C. With LRUs only off, the other parts follow, also left to right. An LRU can be made the primary in the inspector: it's taken first, whatever its place. A view keeps its own primary. Before this, LRUs were taken by name. | Must |
| REV-161 | **Interconnect table sections:** From, To, then Wire (was From, Wire, To), on screen, in the PDF and in the CSV. | Must |
| REV-162 | **Template groups have unique colors:** every group of a template gets its own color from the palette when the template is made or read, so a connector face tells its groups apart. A color already given is kept when no earlier group has it; the palette grows to 20 colors, gray kept for unused pins. The repository's templates are updated. | Must |
| REV-163 | **Arranging a box in a view leaves the master alone:** moving connectors, groups or pins inside an LRU in a view (to the other side, or up and down) moved them in the master too, because a view sent the box's whole pin list, sides and order included. A view keeps its own arrangement of each box (pin sides and order, connector, group and sub-group order) when it differs from the master's; only what pins say and how they're grouped goes to the master, which keeps its own arrangement. Found in the S-TEC 55X project. | Must |
| REV-164 | **A view's data edit kept the master's hidden pins and primary:** with REV-155, sending a view's edit to the master dropped the master's own hidden-pin list (and REV-160's primary) for that LRU. The master keeps its own. | Must |
| REV-165 | **Pin table in the interconnect table's order** (REV-160 continued): the LRUs are listed the same way, the primary first, then left to right as drawn. | Must |
| REV-166 | **Interconnect table runs:** where a column has the same value in several rows in a row, the first shows it and the rest show a vertical line ending in a down arrow head at the run's last row, so long runs read at a glance. On screen and in print; the CSV keeps every value. | Should |
| REV-167 | **Group colors unique per connector** (REV-162 revised): templates have up to 19 groups, more than the palette reads well. A color is unique among the groups on each connector, and may repeat on another connector; a group that spans connectors keeps one color on all of them. A group keeps its color when no earlier group on its connectors has it. The repository's templates are recolored this way, starting from their colors before REV-162. | Must |
| REV-168 | **Primary LRU section wording:** the inspector section is headed "Primary LRU" and has only its button; the explanation is in its (i), with no note under the heading. | Should |
| REV-169 | **Page markers on the left:** the tables' page markers (LRU-163) sit on the panel's left edge, left of the table, their tabs facing the table. | Should |
| REV-170 | **Text blocks resize like the notes block:** a text block's width can be dragged on its right edge (the blue ring handle); the text then wraps inside it and the block grows downward. A block never resized keeps fitting its text. The width is optional: double-clicking the handle switches between a set width (wrapping) and none (the block fits its text, growing sideways). | Must |
| REV-171 | **S-TEC System 55X programmer/computer template:** P1 (39123) and P2 (39122) are DD-50 connectors, pins (male). Template version 1.4. | Must |
| REV-172 | **Ctrl- and Shift-clicks select on release:** nothing joins the selection until the mouse button comes up. Parts already worked this way; a wire, a wire's label or bend point, a cable, its label or its route now do too. A press that becomes a drag takes the thing alone, as a part's does. | Must |
| REV-173 | **The wheel changes a number field only when it has focus:** scrolling the inspector over a full-width number field (text size, say) changed its value by accident. A field takes the wheel only once clicked into; otherwise the wheel scrolls the panel. | Must |
| REV-174 | **Flag LRUs whose template has a newer version:** a linked LRU never updates itself; when My templates or the repository has a newer version of its template, Checks lists it (info) and its Compare with template button says which version is available. | Must |
| REV-175 | **Exports take the view's name in a view:** PNG, print, PDF and CSV files from the master are named after the project (or file); from a view, after the view. | Must |
| REV-176 | **Views take in only what they're about:** a power view counted every terminal as a power end, so signal pins wired to off-sheet terminals (NAV, G/S, GPS, audio) came in; a terminal is a power end only for a power pin or when its name says power (a bus, a battery, a voltage, ground). An interconnect view took an LRU's own jumpers (pin to pin on the same LRU) as connections; they're left out. Found in the S-TEC 55X project. | Must |
| REV-177 | **Hide, Hide unused, Show hidden:** three buttons on an LRU's pins, each on what's picked (a pin, sub-group, group, connector) or else every pin. Hide hides the picked pins (on the master a wired pin stays; in a view any pin goes, its wires leaving the view with it). Hide unused as before. Show hidden brings back the hidden pins in scope (in a view, with the wires Hide took out). Replaces Show unused. | Must |
| REV-178 | **Open takes a project file too:** opening a .wireable-project.json with the menu's Open said "Not a Wireable file", since Open read only drawings and a project opened only from the Projects panel. Open now sees a project file and opens it as a project (stored in this browser, as from the Projects panel). | Must |
| REV-179 | **Arrow keys move a split connector as a drag does:** a connector (or group) with pins on both sides of an LRU dragged fine with the mouse, which moves the half grabbed, but the arrow keys did nothing, since they tried to move both halves at once. The arrows now move the half on the side of the name clicked (else the side of the first pin picked). Found on the S-TEC 55X's P1 and P2. | Must |
| REV-180 | **Connector faces can be rearranged in a face view:** a face view put each connector's faces beside its LRU, one under the other, with no way to move them. A click on a face block (anywhere but a contact) picks it, outlined; a drag moves it on the grid and the arrow keys move it a step. Where it was put is the view's own, saved with the view; the master is untouched. Clicking a contact still picks its pin. | Must |
| REV-181 | **Make primary updates at once:** after Make primary (or Clear primary) the inspector kept the old button until it was rebuilt some other way; it now flips straight away. | Must |
| REV-182 | **Group fences fill solid:** a group's fence on a connector face joined neighbouring contacts with thick lines, which left a small unfilled spot where three contacts all neighbour each other (staggered rows) or four make a square; obvious on the GTX 345. Those spots are filled now. | Must |
| REV-183 | **Connector faces move like parts:** hovering a face block shows the four-way cursor (a drag moves it); over a contact the cursor is the normal one (a click picks its pin). Esc lets a picked face go, and a right-click does too, as for everything else: faces now go through the drawing's own hover and cancel. | Must |
| REV-184 | **One Hide button at a time:** with pins picked, Hide and Hide unused hid the same pins on the master (the picked pins with no wire), and with no pins picked Hide had nothing of its own to do. Picked pins now get Hide and Show hidden; the LRU alone gets Hide unused and Show hidden. | Must |
| REV-185 | **A connector face is picked and moved by its title:** clicking round the contacts picked and dragged the whole face, too easy to do by accident. Now only a face's titles are its handle, with a label's hover halo and the four-way cursor; the rest of the face does nothing, and a contact still picks its pin. A picked face has its own inspector: its connector's type, gender, mounting and contacts, Pick its pins, and Reset place. | Must |
| REV-186 | **Arrange is off with pins picked:** layer order is the whole LRU's, so with pins picked inside it the Arrange section shows disabled, saying why. | Must |
| REV-187 | **No Its pins section:** a whole connector or group picked showed a collapsible "Its pins" with every pin field, setting them on all its pins at once. Gone: a pin's fields, notes included, are set on the pin. (Several pins picked by hand still share their fields.) | Must |
| REV-188 | **Child lists in the inspector:** an LRU lists its Connectors and its Groups, a connector the groups in it, and a group its Sub-groups, each a collapsible section whose items pick that part's pins, as clicking its name on the box does. The crumbs go up the hierarchy; the lists go down. | Must |
| REV-189 | **A group is in one connector:** LRU > connector > group > sub-group is one chain, so the crumbs go up it a step at a time (a group sits in its connector, a sub-group in its group in its connector) and the child lists go down it (an LRU lists its connectors, plus any groups in no connector; a connector its groups; a group its sub-groups). A group with pins in several connectors is split: the connector with most of its pins keeps it, and each other's pins become "Name (connector)" with its color and sub-groups. This is done when a box is tidied and when a template is read, and was done to the 12 templates that had such groups (new versions). Ctrl+G on pins of several connectors says to pick one connector's. | Must |
| REV-190 | **Crumb separators had a grey bar:** the separators took the toolbar divider's style (a 1 px grey fill); now they're plain text. | Must |
| REV-191 | **A pin's crumbs say Pin:** "Pin 12 in J1 ‹ LRU", not just "12 in ...". | Must |
| REV-192 | **No Arrange with pins picked:** not even disabled (REV-186): Arrange is the LRU's, shown with the LRU alone selected. | Must |
| REV-193 | **Sub-groups in shades of their group's color:** each sub-group takes a shade of its group's color, darkest first through lightest (one alone a dark shade, apart from the group's own pins). Its bar beside the pin names on the box, its contacts on a connector face, and its entry under its group in the face's legend all use it. | Must |
| REV-194 | **The view section is headed View:** not "In this view"; its note (moves stay in the view, text and pin data go to the master) is in the (i). | Must |
| REV-195 | **A second click on an (i) closes its bubble.** | Must |
| REV-196 | **Steeper D-sub sides:** a D-sub face's outline comes in less towards its narrow side. | Must |
| REV-197 | **Double-click a face's title to put it back:** where it was worked out to go beside its LRU, as Reset place does. | Must |
| REV-198 | **Honeycomb faces and Garmin-style fences:** a D-sub's staggered rows are close packed, rows sqrt(3)/2 of a pitch apart, so each contact's neighbours are level or at 60°, and a fence's walls run at 0° and 60° with round ends, as Garmin fences its contacts (reference/garmin pin fencing style.png). High density types now offset their middle row half a contact (the last row under the first), as the real connectors are. Each sub-group is fenced inside its group's fence, filled with its shade of the group's color (REV-193); contacts keep the group's color, and the legend's sub-group dots show the fence fill. | Must |
| REV-199 | **More slant on D-sub sides:** REV-196 read "steeper" the wrong way; a D-sub's outline now comes in more towards its narrow side. | Must |
| REV-200 | **D-sub sides at 60°, as the contacts are packed:** a D-sub's shell is worked out from its contacts: its sides run at 60°, set out from the contacts by the same margin as its top and bottom, so no contact, highlight or fence runs over the outline (the DE-15 high density's did). The face is as wide as that shell needs. | Must |
| REV-201 | **Highlights too subtle to see:** picked pins on a connector face were a thin ring that was hard to find, and highlighting through the app was faint. The canvas highlight colors are about twice as strong (selected and hover), as is the panels' selected background; a picked contact on a face gets a thick accent ring with a white gap, drawn after every contact so it reads on any fence color. | Must |
| REV-202 | **Tables too tall for a 1080p screen:** the tables panel is denser: less padding in the bar, the header rows and the cells (a pin row is 17 px, was about 25), and direction, signal and state stay on one line. | Must |
| REV-203 | **Every table header row selects:** only an LRU's header row selected it; now a connector, group or sub-group header picks its pins (Ctrl toggles them, Shift adds them), and shows selected when all its pins are picked. | Must |
| REV-204 | **An LRU's hit area follows its content:** an LRU was one rectangle round its body and both sides' connectors, so a lopsided box took clicks in the empty space beside its shorter side. Now it is hit on its body and, beside it, one area per connector (box edge to pin tips, its name's row included) and per run of pins in no connector, each reaching a little into the body so there's no seam; a top or bottom edge within 24 px (1.2 grid) of the body's is taken to it. These areas are the LRU's only: a connector is still picked by its own name label. | Must |
| REV-205 | **LRU hit areas, as meant:** REV-204 made an area per connector; it is three rectangles at most: the body, and a flank on each side that has a connector (none on a side without one). A flank covers all that side's connectors, the gaps between them included, from the box's edge to the pin tips, its bottom at the end of the side's last connector; when that is within one grid of the body's bottom (or its top of the body's top) it is taken to it, so there's no small step. | Must |
| REV-206 | **Flanks snap past the hidden count:** a box showing "+N hidden" has an extra row at its foot, which left its flanks 1.5 grid short of the body and unsnapped; that row no longer counts against the one-grid snap. | Must |
| REV-207 | **The hover halo follows the hit areas:** an LRU's hover halo was still drawn round its whole bounds, so it covered empty canvas on a side with no connector. It is now drawn from the same areas the pointer hits (REV-205): the body and the flanks it has, as one shape. | Must |
| REV-208 | **Ctrl+drag a conductor moves its cable:** Ctrl+drag on a wire moves it whole, and on a cable's band moves the cable, but Ctrl+drag on one of a cable's conductors fell through to a plain drag and bent that conductor alone. It now moves the whole cable, as the band does (a Ctrl+click still toggles it in the selection). | Must |
| REV-209 | **Wire and cable labels before wires:** a label centred on its conductor was hard to grab, since the wire under it took the click (REV-32, REV-153). A wire's or cable's label now wins over any wire or cable band under it, so it can be dragged anywhere on it; parts, pins, and a selected wire's ends and bend points still come first. | Must |
| REV-210 | **Ctrl+drag keeps connections inside the selection:** Ctrl+drag (and Ctrl+arrows) took everything off everything, so a cable dragged with its shield's ground wire selected lost that wire. Now only connections to things outside the selection come off: a selected wire's end on a selected part, on a selected cable's shield, or on a junction only selected wires meet at stays on, and a wire between two things in the selection comes along whole. | Must |
| REV-211 | **A power map walks through switches:** a power map follows each LRU's power pins out to the breakers, buses and grounds they reach, but a walk stopped at any other part, so an A/P master switch between the 55X and its AUTOPILOT 5A breaker hid the switch, the breaker, the bus and their wires; Add to view then said the view "already shows that", since a power map takes only LRUs. The walk now passes through a switch (or push button) along the pole it came in on, showing it, and the layout steps each part out in turn (bus, breaker, switch, LRU). Add to view with no LRU selected now says a power map is made of LRUs. | Must |
| REV-212 | **A power map walks through in-line terminals:** the 55X's trim power (P2-50 and P2-14) runs through a terminal strip (TRIM CONN) to the TRIM MASTER switch, the A/P DISC TRIM INTR button and the TRIM 2A breaker, but a power map's walk ended at any terminal, so none of them showed. A terminal the wiring carries on past is now passed through, unless its name says it's a power point (a bus, a battery, a voltage, ground), which stays an end. | Must |
| REV-213 | **Arrow keys in a power map:** moving a part with the arrow keys in a power map always said "Connections are made on the Master tab". A power map shows only some of a cable's conductors, and the tidy-up after every move renumbered them, which read as reconnecting them. Conductors are now renumbered on the master only. | Must |
| REV-214 | **Hide label:** every part, wire and cable with a label has an eye button beside its label in the inspector; it hides the label from the drawing and from clicks (the text is kept, and still shows in the tables), and turns accent while hidden. | Must |
| REV-215 | **Tables halfway back:** REV-202 squashed the tables too much; their padding is now about halfway between the old and REV-202's (a pin row is 22 px: it was 25, then 17). | Must |
| REV-216 | **Label buttons under the field:** with the hide button (REV-214), a label's buttons left its field too narrow; they now sit in a row under the field, which takes the panel's full width. | Must |
| REV-217 | **Free vertical movement for connectors and groups:** plain drag or `↑`/`↓` on a connector's or group's name moves it a grid row at a time with nothing reordered: down pushes the blocks below when it reaches them and grows the box or connector; up stops at the block above (never swaps). `Shift` reorders (the old plain behaviour); `Ctrl` moves it out of its container. Stored per box as extra rows above each block (`gaps`), part of a view's arrangement. Blank "space" pins are retired: a new pin left with no number and no function isn't made, and old files drop them on load (the gap closes). | Must |
| REV-218 | **Faces stacked:** a connector's front and rear faces sat side by side; the rear now sits under the front (below the front's info line), with the group legend at the bottom, under the rear. Both titles name the connector. | Must |
| REV-219 | **Rounder face corners:** a connector face's outline corners doubled in radius, 0.6 to 1.2 grid units, now the one constant `FACE_CORNER` in js/views.js. | Should |
| REV-220 | **One highlight:** parts, wires, cables, pins, connectors and notes were tinted at two strengths (0.3 selected, 0.14 hovered) while labels always used 0.3. Every hover and selection tint is now the label's: the accent at 0.3, rounded. They're drawn solid on one layer laid over the scene once (multiplied, so ink stays ink), so where highlights overlap they're tinted once, never darker. A hovered LRU's body stays white, as before. | Must |
| REV-221 | **Pin moves carry wire nodes:** any move of an LRU's pin (its connector or group moved, the pins reordered, a pin added or removed above it, a side change) takes its wires' nearest nodes along, as a part move does (REV-6); a side change mirrors them about the pin. A cable conductor's lead bend moves with its pin; the cable's end node moves only when every conductor meeting a part at that end moved. | Must |
| REV-222 | **Connector outline corners:** an LRU connector outline's outside corners (away from the box) are rounded at 0.5 grid (`CONN_OUT_R` in js/symbols.js), as connectors are drawn; its corners on the box stay slightly rounded. | Should |
| REV-223 | **Power maps laid out across:** a power and ground view stacked its LRUs in a column, so wires between them ran long and vertical. The LRUs now go in a row (as in the master, left to right), spaced for the parts standing off each side, and are lined up from the hub out: the LRU most wired to the others stays put and each other LRU goes level with what it's wired to. A cable's band is level with its ends when they're level, and only moves down to clear another band. | Must |
| REV-224 | **Exports round the same corners:** exports (PNG, PDF, print) are drawn by the same canvas code as the screen, so a connector's rounded corners were already in them; a drawing context with no `roundRect` now draws the same rounded corners with arcs (`rrect` in js/symbols.js) rather than square ones, so no output can differ from the canvas. | Must |
| REV-225 | **Audio jacks unreachable from the bar:** plain `J` placed the same TRS jack as `J` `A`, so the bar hid the **A Audio jack** chip and the mono and TRRS jacks couldn't be picked by mouse. `J` is now the plug and receptacle pair (REV-226), so the bar offers **A Audio jack** again; files with a plain `J` jack open as `J` `A` `3`. | Must |
| REV-226 | **Plug and receptacle pair:** a new part, `J` (missing-features feature 6): a receptacle and a plug side by side, pins paired row for row, no groups or functions. Its type comes from a list of common pairs (count and contact numbers follow, shown under the label in the version style) or it's generic with a pin count. Show both halves or one; a half not shown doesn't exist, so nothing connects to it. Each half has an LRU connector's data. It turns and mirrors like any part; its connectors have every corner rounded. Power maps follow wiring through it. | Must |
| REV-227 | **Power views stopped at a plug and receptacle pair:** a power view's walk didn't join a pair's mating pins, so a unit fed through an adapter harness showed its power pins with nothing on them. The walk now carries on through the pair. Also the System 40/50 template's pin 28 is the panel cable's shield (drawing 1013), moved from the Nav receiver group to Panel. | Must |
| REV-228 | **Views left out shield drains:** a view that showed a cable didn't show the wires from its shield to the parts at either end, so an adapter harness's shields looked unconnected. A cable in a view now brings its shield drains to any part the view already shows. | Must |
| REV-229 | **A conductor's first new bend could land on its other lead:** a conductor keeps a count of how many of its bends are on its lead into end A. When that count was more than the bends it had (left over from bends removed another way), the drawing ignored the extra, but a bend dragged out of the end-B lead was then counted as lead A and jumped to the far side of the cable. Adding a bend now starts from the count as drawn, and opening a file corrects any count that's too high. | Must |
| REV-230 | **Mirrored LRUs:** the app never lets an LRU turn or mirror, but a file (here one written by a script) could hold a mirrored one. It drew its pin functions over the leaders and took the arrow keys backwards (Right moved a connector left). A mirrored or turned LRU now becomes the same LRU with its sides swapped, upright: when a file opens, after any edit, and in views. A plug and receptacle pair still mirrors, as its symbol allows. | Must |
| REV-231 | **A plug and receptacle pair can be the primary:** its inspector now has **Primary connector** with **Make primary**, like an LRU's **Primary LRU**. The primary pair is taken first in the interconnect and pin tables, its connections read from it; a view keeps its own, as for LRUs. | Should |
| REV-232 | **Tables over pages and scrolling:** in a PDF, a run of repeated values carried onto a new page left that page starting with only a line, so the value was on the page before. The first row on each page now shows its values again. The pin table's LRU, connector, group and sub-group headings are repeated, marked continued, at the top of a page the table runs onto (the column headings already were). In the app, the pin table's LRU and connector headings stay in sight under the column headings while their pins scroll by. | Must |
| REV-233 | **Print retired:** the app's own print (a print layout in a hidden frame, through the browser's print window) is gone; the PDF export, which opens in a new tab to save, share or print from, replaces it. The top bar's menu has **Export PDF…**, the dialog is **Export PDF** with Export PDF as its main button, the tables panel's button is **PDF**, and `Ctrl` `P` opens the dialog (again, or `Enter`, exports). CSV is unchanged. | Should |
| REV-234 | **Plug and receptacle look:** the pair is drawn like an LRU's connectors: each pin a leader from its tip to the mating face, its number above the leader, no direction arrows, and no marks between the halves. The two halves share their mating face; the receptacle's outline is square, the plug's rounded. Each half is at least 2 grid wide and grows in whole grid steps for its name and pin numbers; the pair's label doesn't widen it, and is a size up (15 px) from the halves' names (11 px). The inspector's Pins field steps like a gauge (arrows, arrow keys, the wheel once clicked into). | Should |
| REV-235 | **Plug and jack as one part:** the receptacle is called a **jack** in the app. The plug's outline is rounded on its outer corners only, square on the face it shares with the jack. The pair has one hit area, round whichever halves are drawn; the plug's and jack's names aren't click targets (the pair's own label still is). A plug pin and its jack pin are one row: hovering lights both, and every way of picking pins (click, Ctrl, Shift runs, the tables, the inspector) picks both. A row has no remove (minus) button: the Pins count sets the pins. | Should |
| REV-236 | **No add-pin zones on a plug and jack pair:** the LRU's add-pin zones (and their ghost pin) showed under a selected pair, though a pair has no free pins. They're gone; its Pins count sets its rows. The `+` key adds one row to a generic pair, like the Pins field's up arrow, and says why not on a typed one. | Should |
| REV-237 | **No drag ghost on a plug and jack pair:** dragging a pair's pins no longer draws the faint ghost of their leaders and numbers where they were. LRU connectors keep theirs. | Should |
| REV-238 | **Plug and jack pin drags and adding rows fixed:** REV-236 took away the add-pin zone at the end of each half, which is how rows are added on the canvas; it's back, and only the free-pin zone (pins outside a connector) stays off. A new row is picked on both halves. Dragging a row: it stays on the half it was grabbed on whatever the pointer's left-right position (it jumped to the other half as the pointer crossed the middle), leaves no empty slot where it was, and both halves follow it. The drop no longer snaps back (each step of the move now starts from the pair's row order before the drag, so the dragged half leads), and dragging from the plug side works too. Ctrl doesn't re-home a pair's rows. | Must |
| REV-239 | **Folding inspector sections:** one code path (`foldSec` in js/ui.js) makes any inspector section fold under its heading, with a default per section; a section stays open or closed as it was last left, for the session. Folded by default: a plug and jack pair's Connector section; an LRU's Unit; a connector's Properties and Harness side; a group's, sub-group's and pin's Properties. Open by default: the Connectors, Groups and Sub-groups lists (which now use the same path). A heading's info tip shows its help without folding the section. | Should |
| REV-240 | **LRU inspector tidied; actions grouped:** an LRU's **Configuration** and **Job notes** sections are gone, and opening a file drops their data (`config`, `jobNotes`). Configuration belongs to a configurable port, so a sub-group (which groups a port's pins) has a **Configuration** field, this job's (`subCfg` on the LRU, by sub-group). **Make primary** / **Clear primary** is a button in the actions, not a section (LRU and plug and jack pair). The actions section: each set of related buttons a group, two abreast at equal width (a button too long for half the width takes its row alone, the rest still pairing up), groups set apart by a plain line with no heading, and Delete last, full width. | Should |
| REV-241 | **Action buttons fit two abreast:** a group's only button, or its odd button out, takes the full width; every other button sits two abreast (no button takes a row alone for being long). The inspector is 288 px wide (was 252), and long labels are reworded to fit half of it: **Compare with template** is **Compare** (a newer template version shows as a small tag), **New view from this** is **New view**, **Remove group** and **Remove sub-group** are **Ungroup**, and the pin pick's **Ungroup** keeps its Ctrl Shift G in its tooltip. **Compare** and **Edit template** come first, so they share a row. | Should |
| REV-242 | **Notes fields are text areas; Plug and Jack fold:** every notes field in the inspector (a pin's, a connector's, a plug's or jack's; the template notes already were) is a text area two lines tall that the user can drag taller. In any inspector text area Enter is a new line and Ctrl Enter or Esc leaves it. A plug and jack pair's **Jack** and **Plug** sections fold, folded by default (a half's own panel keeps its section open). | Should |
| REV-243 | **Pin table: show or hide unconnected pins:** an **Unconnected** toggle in the Pins bar, on by default. Off, the table lists only pins with a connection (a wire, or pin to pin), and a connector with none connected is left out; groups and sub-groups with none show no heading. The LRU and connector headers keep counting every pin. The CSV and PDF follow the table, and the setting is remembered. | Should |
| REV-244 | **Pin table PDF packs short LRUs:** pages are planned per LRU from each LRU's measured height. The primary LRU comes first (on its own page or pages), then LRUs taller than a page, each starting a page and running on, then the rest, each placed whole on the first shared page with room (first fit). A page holds whole LRUs only, or part of one tall LRU, never both. Every pin table page starts with a **Showing:** line listing its LRUs. The interconnect table is unchanged. | Should |
| REV-245 | **Connector tool icon redrawn:** the plug and jack icon is its own simple drawing, after the reference sketch: the plug (rounded outer corners) and the jack (square) side by side, three wires out of each, with no pin points or leaders. | Should |
| REV-246 | **Unconnected sits by the subject:** the pin table's **Unconnected** toggle is right after the bar's subject text ("Master · 8 LRUs"), not among the buttons at the right. | Could |
| REV-247 | **Cable bend points are squares:** a cable's route points are drawn as small rounded squares, the same as a wire's bend points; circles stay for connection points. | Should |
| REV-248 | **LRU tool icon redrawn:** the LRU icon is its own simple drawing, after the reference sketch: a square body with a connector on each side (rounded outer corners) and three wires out of each. | Should |
| REV-249 | **A label's hover halo was left behind:** the halo was drawn from the label's place when it was hovered, so moving the part or wire (a drag, the arrow keys) left it at the old spot until the pointer moved. The halo is now found under the pointer each frame: it follows the label, or goes once the label isn't under the pointer. | Must |
| REV-250 | **Connector joins LRU and Terminal:** the Connector (J) key moves from the Lamp and Motor group to the LRU and Terminal group, between them, in the parts bar and the left toolbar. | Could |
| REV-251 | **One set of rules for the part icons:** every toolbar icon's strokes are 1.6 px (ICON_LW; parts drawn from their symbol were 1.5), strokes that don't meet are at least 2 px apart (ICON_GAP: a loop's inside, a zigzag's legs, plates), and text is at least 9 px (ICON_TEXT). A part drawn from its symbol is fitted, then zoomed per part (ICON_ZOOM) so its body reads, its long leads running off the edges; the gap is checked by eye at 2.5 times. The relay and text label get their own simple drawings, like the LRU and connector: the relay's symbol is too tall to show its coil clearly, and the text label's word was too small. | Should |
| REV-252 | **Picks over several groups moved wrongly:** several whole groups or connectors picked fell back to the Shift reorder, and a partial pick over more than one group was refused. Now several whole blocks move freely together (drag by any of their names or pins, or `↑`/`↓`), and a partial pick over several groups, sub-groups or connectors steps each one's pins within it, as a pick in one does. | Must |
| REV-253 | **Plug and jack rows move freely:** a pair's picked rows move up and down with a drag or `↑`/`↓`, leaving blank rows behind (kept per row in the pair, c.mate.gaps, shared by both halves); going down they push the rows below, going up they stop at the row above. `Shift` reorders, as before. | Should |
| REV-254 | **Conductor leads and cable ends follow pins better:** a moved pin (and a moved part) takes every bend on a conductor's lead, from the pin to the cable, not just the first, so a lead routed by hand keeps its shape. A cable's end, once all its conductors at that end moved, goes by their shared move when they moved alike, or by the move of the conductor nearest it, on the grid; before, it went by their average. | Should |
| REV-255 | **Straight runs from pins:** when a wire end goes onto an LRU's or plug and jack pair's pin, or the pin moves on its box (not the whole part), and the wire's next point isn't straight out from the pin, a bend is put in 3 grid units straight out (STRAIGHT_RUN in model.js); a conductor gets it on its lead. A pin with more than one wire is skipped (the user's option 1). Opening a file or undoing adds nothing. | Should |
| REV-256 | **A split group's name picked both sides:** with a group's pins on both sides of an LRU, clicking either side's name picked all of them. Now each name picks only its own side's pins, and the inspector still shows the group's panel for that pick. Picking a group from the inspector's Groups list still picks the whole group. | Should |
| REV-257 | **Groups and sub-groups list their pins:** a group's and a sub-group's inspector panels end with a Pins list, as a connector's has a Groups list: each pin's number with its function beside it (and "hidden" for a hidden pin), in drawn order. A click picks that pin. | Should |
| REV-258 | **Inspector lists pick with Ctrl and Shift:** every row of the inspector's lists (Connectors, Groups, Sub-groups, Pins) is a way to pick its pins: a click picks them, Ctrl-click adds or takes them out, Shift-click adds every row from the last one clicked in that list. A row shows picked when all its drawn pins are, and each count says how many are hidden ("50 pins, 12 hidden"). A pick made from a list keeps the panel the list is in until the pick changes some other way, so more rows can be clicked. | Should |
| REV-259 | **Inspector lists walk the tree, and the panel freezes:** a list row's name opens that connector, group, sub-group or pin in the inspector (a plain click; Ctrl or Shift on it still adds or takes out). Each open list's heading has **Select all** and **Deselect all**, right-aligned, hidden while the list is folded. Once the inspector has put its panel together for a pick it freezes: a pick changed from its lists (rows, Select all, Deselect all) keeps it, even with nothing left picked; only a pick on the canvas or a row's name puts a new panel together. | Should |
| REV-260 | **Moving up pushes too:** a connector or group moved up freely, out of blank rows of its own, now pushes the one above it in the same container up as well, and so on, as far as the top (refused there, leaving no undo step); before, it stopped at the one above. A plug and jack pair's rows do the same. Removing a wrong blank row no longer needs moving each block up in turn. | Should |
| REV-261 | **List Select all and Deselect all looked out of place:** they're now small icon buttons styled like the label buttons (white, bordered, blue on hover): a ticked box for Select all and a box with a dash for Deselect all, their names in the tooltips. | Should |
| REV-262 | **Face legend too wide:** the legend under a connector face is now one column per group, its sub-groups' shades stacked under it, and the columns wrap onto new lines at the faces' width. | Should |
| REV-263 | **No more ghost pins:** a Shift-drag or Shift-arrow reorder on an LRU no longer leaves faint ghosts or empty ghost slots where the moving pins were; the last place the app drew them. | Should |
| REV-264 | **Blank rows stay put, and can go between a group's pins:** reordering connectors, groups or pins now leaves each blank row where it was, taken by whatever comes to that place (a block that leaves hands its rows to the one after it). Inside a group, pins (and whole sub-groups) move freely with a plain drag or `↑`/`↓`, leaving blank rows and pushing their neighbours either way, as far as the group's first row; `Shift` reorders. A sub-group's own pins stay together, and pins in no group move as before. The blocks below stay put unless pushed. | Should |
| REV-265 | **A Shift-drag flickered between places with big gaps:** with several blank rows between groups, holding the pointer still during a Shift-drag reorder could make the group jump back and forth between two places on every pointer event. Each step worked out where the group would land from the blank rows as the drag had last left them, and REV-264 had moved them; the next step's answer then pointed back. Now every place a drag (or a Shift-arrow step) tries is worked out, and put in, from the box's blank rows as the move found them. | Must |
| REV-266 | **A group's name drawn twice:** blank rows between a group's pins (REV-264) split its run, so the group's name was drawn again above the pins after the gap. A group's run now carries on across blank rows, so it has one name (and one handle) per connector. | Should |
| REV-267 | **No blank rows between pins in no group:** on a black box, pins in no group (in a connector, or free on the box in none) couldn't take blank rows: a plain drag or `↑`/`↓` reordered them instead. They now move freely like a group's pins, among the other pins in no group in the same connector (or among the box's free pins), with blank rows that stay put when they're reordered. A review of every pin move on a black box (free pins, a connector's ungrouped pins, groups, sub-groups, connectors; arrows, plain, Shift and Ctrl drags, Delete, Undo) found nothing else. | Must |
| REV-268 | **No Pins section on the LRU panel:** its **Hide unused** and **Show hidden** buttons are now a pair in the panel's actions, after the template buttons, like the LRU's other actions. Its pin, connector and group counts are gone with it (the Connectors list shows each connector's pin and hidden counts). | Should |
| REV-269 | **Dead zones at a wire label's ends:** a dragged wire or cable label was kept 8% of its stretch away from each end, so the longer the stretch, the wider the band beside each bend point where it couldn't go (on a 119-grid stretch, 190 px). Now it slides until its own end is a few pixels from the stretch's end, whatever the stretch's length; on a stretch shorter than the label, it stays centred. | Should |
| REV-270 | **What the Pins section said, in Unit:** the LRU's counts (pins, hidden pins, connectors, groups) are the first line of its **Unit** section, and the help on picking and adding pins is in the Unit heading's **i**, after its own. | Should |
| REV-271 | **A repeated value scrolled out of sight:** in the interconnect table a run of the same value shows it once, then a line down the rest; scrolled past its first row, nothing on screen said which LRU, connector or cable the rows belonged to. Now the top row on screen under the column headings shows the run's value in place of the line, in every column that runs there; it goes back to a line as soon as the row isn't the top one. (Tried instead of sticky cells, to compare.) | Should |
| REV-272 | **Repo templates missing when run from disk:** opening `index.html` as a file, the browser blocks the app from reading `resources/templates/`, so only My templates showed. **Start Wireable.cmd** in the repository's folder serves it at `localhost:8123` with Python and opens it; the README says why. | Should |
| REV-273 | **Arrow keys in the tables:** after a pin or interconnect row is clicked, the table keeps the keys: `↓` and `↑` select the next or previous row as a click would, and scroll it into view clear of the sticky headings; `Shift` with them extends a pin pick. Clicking the canvas gives the keys back to the drawing, whose arrows move things as before. | Should |
| REV-274 | **Pin table headings scroll; Interconnects:** the pin table's LRU and connector heading rows no longer stick under the column headings (REV-232 undone on screen; the PDF still repeats them on each page), and the Tables panel's second tab is now called **Interconnects**. | Should |
| REV-275 | **A selected row shows its values:** in the interconnect table a selected row shows the real value in every column that runs through it, in place of the run's line; deselected, it goes back to the line. | Should |
| REV-276 | **LRUs only beside the subject:** the Interconnects tab's **LRUs only** toggle now sits right after the table's subject text ("Master · 86 connections"), where the Pins tab's **Unconnected** sits (REV-246), instead of among the buttons on the right. | Should |
| REV-277 | **A dragged label stopped short of a bend:** a wire or cable label stopped half its width before each bend point (REV-269), and since the drag followed the pointer's own place beside the wire, it took a lot of movement past the bend before the label jumped to the next stretch. Now the drag moves the point on the wire the label's centre stands for, from where it was grabbed: the centre slides right up to the bend, even centred over it, and turns onto the next stretch as soon as the pointer passes it. | Should |
| REV-278 | **Crossing box over a cable's leads:** a crossing selection box that crossed every conductor's lead of a cable, but not its band, selected the cable, since all its conductors selected meant the cable. Now only touching the band (sheath) selects the cable; crossing only leads selects those conductors, all of them too, as Ctrl-clicking them one by one does (also now kept as conductors). Clicking the band, a box over it, or Ctrl+A selects the cable again. | Should |
| REV-279 | **Labels on a multi-select:** several parts, or parts and wires, had no label section. They now get one: a **Labels** field showing the label they share (or *mixed*), whose text sets every one's label, e.g. a common start to finish one by one; the hide eye (all of them), the label position arrow (every part's) and the wire label buttons (the wires'). Each is one undo step. | Should |
| REV-280 | **Multi-select labels for every part:** the shared **Labels** section (REV-279) left out terminals and splices, and a terminal selected with wires showed only the wires' panel. Every part with a label now joins in: LRUs, terminals, splices and the rest (not text labels or notes blocks), alone or with wires. | Should |
| REV-281 | **Interconnects by part type:** rows from breakers, switches and other parts sat under the "LRU" column heading, mixed in drawn order, and inline connectors counted as LRUs. Rows are now grouped by the From part's type: the LRUs, then the inline connectors, then each other type (the primary part's type first). Each type after the first starts with a headings row whose From column names the type (Connector, Breaker, Switch); the sticky From heading follows the type at the top as you scroll. Runs stop at a type's end; the PDF repeats the headings per type, and the CSV gains a From type column. | Should |
| REV-282 | **Part pin labels in the tables:** a switch's or other part's pins showed their internal ids in the tables (NC0, C1), which aren't what the drawing shows (NC1, C2) and ignored a pin label the user typed. The tables, far ends and Checks now name a part's pin by its own label if it has one, else the symbol's default label. | Should |
| REV-283 | **Gauge as ga:** wire sizes read "22 AWG" everywhere. They now read "22ga": the gauge fields' unit, the {gauge} label variable, the tables and PDF, the wire bar, Checks messages, placeholders, the built-in example, the repo's examples and template notes, and the README. Typing "22ga", "22 GA" or "22 AWG" in a gauge field still gives 22. | Should |
| REV-284 | **Clear bends:** removing a wire's bend points meant double-clicking each one. A **Clear bends** action button (on wires, conductors, cables, several wires, and mixed selections with wires) and `Backspace` now remove every bend point of the selected wires and conductors as one undo step; a selected cable also keeps only the two route points at its ends. With no wire selected, Backspace still deletes. | Should |
| REV-285 | **Views start simplified and spaced:** a new view copied the master's blank pin rows, and its power layout stacked parts so closely that in the 55X project's power view three switches sat on each other, their pins meeting and so connected in the view only. Now what's new to a view (made, or added to) starts packed, without the master's blank rows; its wires run point to point, with only the 3-grid straight run out of LRU and inline connector pins (REV-255); and each new part is moved down until it stands VIEW_GAP (3) grid units clear of the others, labels included. Parts the master joins pin to pin move together as the master has them; parts a view joins that the master doesn't are moved apart when the view opens. | Must |
| REV-286 | **Views never change connections, up front:** a view let you pull wire ends, start wires, Ctrl-detach, delete or overlap parts' pins, then put it all back with a warning to read. Now nothing that would connect or disconnect anything starts in a view: no wire tool, placing or copying; dragging out of a pin or pulling a wire end does nothing; Ctrl-drag and Ctrl+arrows move without detaching; Delete takes only bend points; Make cable, Join wires, Add conductor, Detach and Delete aren't offered, and an inline connector's pin count is fixed. A move or turn that would put a pin on another part's pin, or part parts the master joins, stops short. Guideline: parts move, pins and their connectors and groups move and reorder, wires and cables route freely; connections never change. The old revert stays as a safety net. | Must |
| REV-287 | **A view's pin rows are its own:** moving an inline connector's rows in a view changed the master, and the master's changes showed in the view, since a pair's row order and blank rows weren't part of a view's arrangement and went back to the master as data. Now each view keeps its own row order and blank rows for every LRU and inline connector (always saved with the view, not only when they differ), and neither is sent to the master. Rows added on the master since join the view's at the end. | Must |
| REV-288 | **Views: overlapping pins don't connect, and parts turn:** REV-286 stopped a part short of another's pin; the user wants overlaps allowed and harmless. In a view, pins that meet are joined only where the master joins them (vw.pinJoins, filtered in pinSpots/jointsOf/connectionStatus), so parts can lie over each other and nothing connects. Parts the master joins still can't be pulled apart. Rotate and mirror did nothing in a view (the check worked on parts the revert had replaced); now they work and are saved with the view. | Must |
| REV-289 | **A cable stays a cable in a view:** a view showing one conductor of a several-conductor cable drew it as a shielded wire, with that panel and a 1C label, because a one-conductor cable counted as a shielded wire. Now that counts the master's conductors (masterConductors), so the view draws the cable band, its inspector says Conductor n of N with the Cable section, and {conductors} gives the master's count. | Must |
| REV-290 | **Shift-drag a bend point takes its aligned neighbours:** the bend points just before and after it that share its row or column come along, a level one moving only up and down and an upright one only sideways, so the straight runs stay straight. Settled when the drag starts; a conductor's two leads stay apart. | Should |
| REV-291 | **Inline connectors: inspector and view drawing:** (1) the pair's inspector panel still called the Pins section REV-268 removed, so selecting a pair threw an error and the inspector kept showing whatever was there before, different on each tab. The panel now has Hide unused and Show hidden in its actions, as an LRU's does. (2) A view that turns a box round (an interconnect view's flip) swapped a pair's pin sides, but a pair's outlines follow its halves, so the plug's rounded corners faced the jack. A pair is now turned round by mirroring it, saved with the view. | Must |
| REV-292 | **Several cables in the inspector:** selecting several cables showed them as a pile of wires. Now several whole cables get their own panel: cable label (with its hide, turn and move buttons), cable gauge, cable color and shield, set on every one (mixed where they differ), plus Clear bends and Delete cables. **Select conductors**, on one cable's panel or several, turns the selection into just their conductors, to edit as wires. | Must |

## 17. Notes and flags (REV-148)

Agreed with the user 2026-12-07.

### 17.1 Parts

- **Notes block:** a canvas object listing numbered notes, like an LRU lists its pins. Each note has an id, its text and a flag shape. The block is the first resizable object in the app (17.6).
- **Flag:** a separate canvas object that stores the id of its note; its number is computed, never stored. A flag is a small shape with the note number inside, plus any extra label text.
- Several blocks can exist. They share one counter, in the order the blocks were created, so numbers run on from one block to the next.
- Tool: a sub-option of the Text tool, keys `A` `N` (as `G` `C` is chassis ground). Nothing else uses `A N`.

### 17.2 Numbering

- Automatic, in list order. Reordering notes renumbers them and every flag follows.
- A note with flags shows its number in its flag shape (△ 1); a note with none shows a plain "1.".
- Flag shapes: triangle, circle or square, chosen per block.

### 17.3 Editing notes

- Double-click a note on the canvas to edit its text in place (notes can be long, so not in the inspector).
- `Enter` starts a new line within the note. `Esc`, a right-click or a click elsewhere leaves the editor. `Tab` goes to the next note; `Ctrl+Enter` adds a new note after this one.
- Chips ({file}, {date}, {rev}) work in note text, as in text labels.
- Reorder notes like LRU pins: drag a note with the mouse, or the up and down arrow keys. No move buttons in the inspector.

### 17.4 Inspector

- **Block:** Add note, Remove note, Add flag, flag shape, and per note a flag count with "select its flags".
- **Flag:** a label field holding a permanent chip with the note number; the user can type extra text after it. A flag can't be moved to another note.
- Removing a note removes its flags (asks first if it has any). Deleting a block removes all its flags.

### 17.5 Placing flags

- Add flag places several flags in a row, one per click. A right-click, `Esc` or `Enter` stops.
- Flags stay where they are put; they are not attached to wires or parts (for now).
- Selecting a note highlights its flags, and selecting a flag highlights its note.

### 17.6 Resizing (generalized)

The notes block is the first resizable part, but the mechanism is general so later parts use it without much fuss:

- A part type declares that it resizes, with its minimum size and which edges move (here: width only, or width and height).
- Selecting such a part shows resize handles (blue rings, per the handle rule); dragging one changes the part's stored size, snapped to the grid, with undo.
- Drawing, hit testing, the inspector and the PDF all read the stored size, not a fixed one.
- The notes block wraps its text to its width; its height follows the text unless set.

### 17.7 Views and checks

- Notes and flags are drawing-wide. A flag shows in a view whose area it falls in; a block shows in a view if added to it. Not built yet: views show only LRUs and wires (REV-149).
- Checks: a flag whose note is gone (orphan); an empty note.
- First test: redo the H-19 example's △ text labels as a real block and flags.

### 17.8 Settled

1. `Enter` is a new line inside a note; it does not leave the editor (2026-12-07).
2. Blocks number in creation order, so moving a block never renumbers (2026-12-07).
