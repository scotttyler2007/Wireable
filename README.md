# Wireable

A fast, keyboard-first wiring diagram tool for the browser. Proof of concept.

Instead of hunting through a parts list, you type a component's key. Keep typing to refine it: `S` is a switch, `S2` a double-throw switch, `S22` a DPDT switch. A bar at the bottom of the screen shows what you'll place and which keys come next. A mistyped count can be retyped (`PB4` then `6` gives a 6-cell battery), or stepped with the bar's − and + buttons.

## Use it

Use it from this repository's GitHub Pages site. (Opening `index.html` straight from disk still works for drawing, but can't load the repo's templates.)

New here? Open **Demos** in the top bar: a parts showcase with every symbol and its keys, a tour of the wiring features, an automotive starting/charging/lights circuit, and an avionics COM radio and audio panel with shielded cables.

Your work autosaves in the browser. **Save** downloads a `.wireable.json` file, which you can **Open** again later. **Export PNG** saves an image.

## Projects

A quick diagram doesn't need a project: **New** always opens a blank one-off drawing, which keeps **Open**, **Save** and the browser autosave above. A project is for a job: one aircraft in one configuration. It holds a master drawing plus project notes and its saved views (see **Views**), and later overrides.

- **Projects** in the top bar opens the project panel: **New project**, **Open from file**, and for each project **Rename**, **Duplicate** (a variant is a copy of the project), **Save to file** and **Delete**.
- Projects are kept in this browser (IndexedDB), and every change to the open project is saved as you work. Undo and redo work within the project's master.
- **Save to file** writes one `.wireable-project.json` file: readable JSON, the way to back a project up or share it. A project file carries the My templates its boxes came from, which are added to My templates when it's opened.
- In Chrome and Edge, **Save to folder** keeps a project's file in a folder on disk, updated as you work (after a reload, press **Save** or `Ctrl` `S` to let the browser write there again). **Open folder** brings in every project file in a folder.
- The top bar shows **Project** beside the open project's name (edit the name there to rename it). Its **×** closes the project and returns to a blank one-off drawing. **Save** (`Ctrl` `S`) saves the project to its folder, or to a file.
- **Make a project** (in the panel) turns the current one-off drawing into a new project's master; **Export drawing** saves the open project's master as a plain `.wireable.json` drawing.
- Leaving a one-off drawing with unsaved changes for a project asks first: save it to a file, make it a project, or discard it.

## Keys

| Key | Family | Refine with |
| --- | --- | --- |
| `P` | Power: DC source | `A` AC source · `B` battery (then `2`–`9` cells) · `I` current source |
| `C` | Circuit protection: fuse | `B` breaker · `P` pull-type breaker · `L` fusible link · `I` current limiter |
| `G` | Ground | `C` chassis ground |
| `S` | Switch: SPST | `2` double throw, then `2`–`4` poles · `M` push button (`MC` normally closed) · `R` rotary, then `2`–`9` positions, then `1`–`4` layers |
| `K` | Relay, 5-pin | `4` 4-pin |
| `H` | Lamp | `2` dual filament lamp (inputs numbered 1 and 2, shared return) · `T` push to test lamp · `B` buzzer · `S` horn / speaker |
| `J` | Connectors | `A` audio jack (TRS), then `2` mono (TS) · `4` TRRS. D-sub connectors are planned. |
| `M` | Motor | `B` brushed DC motor · `G` generator, then `A` alternator, or rear-view alternators `3` 3-wire (Chrysler), `6` 6-diode, `9` 9-diode |
| `R` | Resistor | `V` variable · `P` potentiometer |
| `F` | Capacitor | `P` polarized |
| `L` | Inductor | `S` solenoid |
| `D` | Diode | `L` LED · `Z` zener · `S` Schottky |
| `B` | LRU from a template | search the repo's templates and My templates (see **Templates** below) |
| `B` `B` | Plain black box (LRU), to build from scratch | press `B` twice quickly; see **Black boxes** below |
| `T` | Terminal: a labelled end point for a wire leaving the drawing (a bus, stud or external reference) | `2`–`9` terminal strip with that many poles (one connection point each) · `B` terminal block, then `2`–`9` poles (two connection points each) |
| `W` | Wire tool (always opens on a plain wire) | `2`–`9` multi-conductor cable (press another digit to change the count) |

`E` opens the tables (see **Tables**), `V` makes a new view of the selection (see **Views**), and `Ctrl` `P` prints (see **Printing and export**). Press `?` in the app for the full list and the mouse controls.

**The hotkey bar.** While you're placing a part or drawing, the bar at the bottom shows what you're making, the keys that refine it, and what `Esc` does. Its back button (top left, or `⌫`) steps back one level: one key of a part's sequence, or the last point of a wire. Each key shown in the bar is a button too: click one to jump back to that step.

**Parts list.** [`docs/parts-hierarchy.json`](docs/parts-hierarchy.json) lists every part by group, names only. It isn't read by the app: edit it to propose a new organisation or new parts.

## Black boxes

A black box (`B` `B`, or an LRU from a template with `B`) is an LRU drawn as a rectangle with pins down its left and right sides. Its pin controls work while it is the only thing selected. Inside a box, only pins are ever picked: connectors and groups are collections of pins, so clicking one picks its pins, and the panel works out what the pick is.

- **Add a pin:** click the **+** below the last pin on either side (or below a connector's outline, to add it inside the connector), or press `+` to add one at the end of the last connector. One pin is made at a time: it's picked, and its number opens for typing, with the next number suggested. `Tab` switches between its number and its function (it never ends the typing). `Enter` keeps the pin and stops. `Ctrl`+`Enter` keeps it and adds the next pin below it, in the same connector and group; `Ctrl`-click on a **+** keeps it and adds the next one there. A click anywhere else keeps it and then does what it normally does. `Esc` or a right-click stops, and removes the pin if both its number and function are empty.
- **Spaces:** a pin left with no name and no function is a space. It keeps its row but draws no leader and has no connection point. While the box is selected it shows as a faint dashed leader, so it can still be dragged or removed.
- **Pick pins:** click a pin's leader, its number or its function (or its connection mark), and it's picked alone. `Ctrl`-click adds a pin or takes it out; `Shift`-click picks every pin from the last picked one to this one, in drawn order (down the left side, then down the right). Click a connector's name (or the top edge of its outline) to pick all its pins, on both sides of the box and hidden ones included; click a group's name to pick all of its pins, in every connector. Where a pin and a name overlap, the pin wins. A selection box dragged over the leaders picks pins too, and only pins: dragged downwards it picks the leaders fully inside it, dragged upwards any leader it touches (`Shift` adds, `Ctrl` toggles). Picked pins glow. `Ctrl`+`A`, with the LRU the only thing selected, picks all its pins, hidden ones included (with anything else selected it selects the whole drawing). `Esc` clears the pick, and clicking the box's body selects it with nothing picked.
- **The panel follows the pick:** with nothing picked it shows the LRU: its reference designator (a warning shows if another part has the same one), label and label position, its template (make and model, part number, template and version, source), pins and **Hide unused pins**, this unit's part number, mod level and configuration settings (one per line, e.g. "RS-232 1: MapMX"; the part number and mod level also show in the pin table's LRU header), job notes, and **Compare with template**, **Reset layout** and **Edit template** on a linked LRU, or **Save as template…** on one built from scratch (see **Linked LRUs** below). When the picked pins are exactly one connector's pins it shows that connector: its name, its type (DE-9, DA-15, DB-25, DC-37, DD-50, the high-density DE-15HD to DD-78HD, other, or flying leads), gender, contact count, mounting (turned 180° or not), mating plug, crimp contact and backshell part numbers, notes, **Hide**, and **Delete connector** on a box built from scratch (which keeps the pins). Every contact of a connector exists: choosing a type or a contact count adds any missing contacts as unused pins in the hidden **Unused** group. Exactly one group's pins show the group (its name, color, pin count, **Hide** and **Remove group**), exactly one sub-group's pins show the sub-group, and more than one panel shows when the pick matches more than one. One pin shows the pin: number, function, direction (in, out, bidirectional, power in, power out, ground, passive), signal type, state (used, unused, reserved, no connect, configurable), required, voltage, current, gauge, lead color, notes, its links, its wires (number, gauge and color) and far ends (LRU, connector, pin and function, or another part) with **Jump to the far end**, which selects the far end (picking the pin on an LRU) and brings it into view, and for a configurable pin the possible functions and the one it's **Configured as** (shown on the box with a small "cfg" mark). Any other pick shows "*n* pins in" its closest common connector or group (click the name to pick all of it), the fields the pins share (set once for all of them; a field whose pins differ shows "mixed"), and **Group** or **Sub-group**, **Connector**, **Ungroup** and **Other side**. A partial pick never shows its connector's or group's own fields.
- **Links:** pick two or three pins to tie them as a **Twisted pair**, **Twisted triple** or **TX/RX** pair, or pick signal pins and their drain to make a **Shield** (the drain is the pin whose signal type is shield, or whose function says SHIELD or DRAIN, else the last picked; the panel sets where it's terminated). A link shows as a small round mark around its pins' leaders, just outside the box (as far out as the sub-group bars are in), with the pin numbers kept clear of it, and in each of its pins' panels, where it can be reordered or removed.
- **Edit pins' text:** `Enter` with pins picked types the first one's number on the box; `Tab` switches to its function, `Enter` stops, and `Ctrl`+`Enter` moves on to the next picked pin. Double-click a pin's number or function to edit it.
- **Direction:** with pins picked, the panel sets their direction. An input has an arrow on its leader pointing into the box, its point on the box's outline; an output's arrow points out, its point at the pin's connection mark; a bidirectional pin has both.
- **Remove a pin:** hover it and click the red **−** where its leader meets the box, or pick pins and press `Del`. With pins picked, `Del` removes the pins, not the box. On a box built from scratch the pins are deleted (their wires stay, with loose ends). On a linked LRU a pin is never deleted, since every contact of a connector exists: it's marked unused instead, by moving it into the box's **Unused** group (made, hidden, if the box has none), so it hides unless a wire is on it. The panel has no remove button for pins.
- **Reorder:** drag a pin's leader (or its name or function) up or down, or across to the other side. Pins always sit in consecutive rows; its wires stay attached. Dragging one of several picked pins moves them all, together. Dragged across to the other side, pins keep their connector (pins in none stay in none), so dragging some of a connector's pins across splits it; back on their own side, they go in and out of connectors as they pass.
- **Arrow keys:** with pins picked, the arrows move the pins instead of the box. `↑`/`↓` step them one place at a time, leaving a connector at its edge and joining the next one from just outside (pins picked in several connectors each step within their own); `←`/`→` take them to that side of the box, still in their connector (which splits it, if the rest stays behind).
- Dragging the tip of a leader draws a wire, as on any pin.

**Connectors and groups.** A box's pins are sorted two ways:

- **Connectors** are the plugs on the unit, such as `P1001`. They're the top level: each is drawn as a solid outline from the box's edge out to the pin tips, with its name on the top edge and a blank row before the next block.
- **Groups** sort pins by what they do (power, lighting, main indicator, RS-232, ARINC 429, DME...), the way a manual's interconnect drawings do. Inside each connector, a group's pins sit together, with one blank row before the next group, and nothing else is drawn for them. A group can span connectors (RS-232 ports in a main connector and a TAWS connector, say): it has a run in each. A group's color is the only color a box uses.
- **Sub-groups** are one level inside a group: pins that always stay together, such as one RS-232 port's OUT, IN and GND. They move as one (by drag, arrow keys or **Other side**), and a thin rounded bar in the group's color ties them, inside the box a little in from its outline. A pin the group's sub-groups share (a common ground, say) sits in the group itself, after its sub-groups.

- **Make a connector:** `Ctrl`+`J` (or **Connector** in the panel). The picked pins move together below any existing connectors, and a name field opens with a suggestion taken from the pin names. Nothing on the drawing removes a connector: pick its pins (click its name) and use **Delete connector** in the panel. Its pins stay. A linked LRU's connectors can't be deleted.
- **Make a group:** `Ctrl` `G` (or **Group**). The pins stay in their connectors and gather where the first of them is; the panel's name field for the new group is ready to type in, with a suggestion taken from the pins' functions. When the picked pins all share one group, `Ctrl` `G` makes a sub-group inside it instead (**Sub-group** in the panel), named from their functions (e.g. "Port 1"). `Ctrl` `Shift` `G` takes the picked pins out one level: out of their sub-group, else out of their group. **Remove group** in a group's panel removes it, and **Remove sub-group** in a sub-group's (their pins stay).
- **Edit:** double-click a connector's name to rename it (or rename it in its panel). Its own **+** adds a pin inside it, joining the group of the pin above. Drag a pin's leader into or out of a connector, and drag a connector's top edge to move the whole block, including to the other side. While you drag, nothing moves yet: the dragged pins stay where they were, faded, and an accent line marks where they will land (spanning a connector's outline when they'll go inside it, on the other side of the box when you cross). They move when you let go, as one undo step; with no line, letting go changes nothing. `Esc` cancels the drag. Dragging a group's or sub-group's name works the same way. A pin keeps its group wherever it goes: inside a connector it can only go where its group's pins are, or between groups.
- **Move a group:** while the box is selected, each group's name shows small and faint inside the box, in the free row above its pins. Drag the name to move that run of the group, within its connector or into another (to the other side too); click it to pick the whole group (in every connector). To move a group in every connector at once, pick all its pins (click its name) and press `↑`/`↓`: in each connector, it steps past the next group. Each sub-group's name sits in a column of its own, further in than the group names, so all of a side's sub-group names line up and none covers its bar: just above the sub-group's first pin (or in the group's row, for one that starts the group's run). Drag it to move the sub-group within the group, click it to pick its pins.
- **Split connectors:** a connector can have pins on both sides of the box (templates use this for, say, inputs on the left and outputs on the right). Each side has its own outline and name, and each half moves on its own; drop one half onto the other half's outline and they become one block again (dropped anywhere else on that side, the half stays where it was). A pin dragged into either half joins the connector. To split a connector, drag some of its pins across the box, or pick them and press `←`/`→` (or **Other side** in the panel): pins keep their connector when they change sides, so the connector gets a block on each side. Moving them back with the arrows joins them to the other half again.
- **Hide:** each group's panel (click the group's name to pick it) has a **Hide** box. A hidden group's pins aren't drawn, except any with a wire on them. A template's **Unused** group (spare, reserved and no-connect pins) starts hidden. **Hide unused pins**, in the box's own panel, hides every pin on the box that has no wire, which keeps a big templated box down to what the drawing uses. While it's on, no pins can be added (they'd be hidden at once). A box with hidden pins, for any of these reasons, shows how many at the bottom inside the box ("+12 hidden"), on screen and in print.

## Templates

Press `B` to search templates by name, maker or model (press `B` twice quickly, or click **Plain black box** in the search, for a plain black box instead); the **Source** column says whether each is from the repo or from **My templates**. `↑`/`↓` and `Enter` pick one; click to place it. This makes a *linked LRU*: its pins are copied into your drawing, laid out by connector and then by group, and its template version is shown small beside its label.

- **Template notes:** a linked LRU's panel has a **Template notes** button under its template. It opens the template's notes (the manual the pinout came from, and any caveats) in a wide panel along the top, beside the inspector, to read. They change only through **Edit template**.
- **Open source:** beside **Template notes**. If the template's source has a link (**Link**, under Source while editing a template or saving a box as one; `source.url` in a template file), it opens the document in a new tab. Otherwise it shows the source's manual title, document number, revision and table or figure, with the template notes and a button that copies the document number, to look the manual up by. It is greyed out when the template names no source.
- **Connector facts:** repo templates give each connector's type, gender, contact count and, where the manual names them, the mating plug, crimp contact and backshell part numbers (taken from the manuals; none are guessed). Every contact is in the template: ones the manual doesn't use are unused pins in the hidden **Unused** group.
- **Signal types and sub-groups** in the repo templates were assigned by rules on the function text (RS-232 ports, ARINC 429 channels...), not read from the manuals: check them against the manual before relying on them.
- **Lead colors:** a template can give the harness wire (or flying lead) color on each pin. Pick a pin to see it as **Lead color**. A wire drawn from such a pin takes its color and tracer (`WHT/BLU`, or names such as `white/blue`), ahead of the wire tool's color or a selected wire's; a wire drawn from a pin with no color to one with a color takes the far pin's. Cable conductors do the same.

- **Repo templates** live in `resources/templates/` (see its README for the format and how to add one).
- **My templates** are kept in this browser on this computer. Add one with **Import template…** in the `B` search, or save a box built from scratch with **Save as template…** in its panel. In the `B` search, the export button saves any template, repo or mine, as a file (to back it up, move it to another computer, or contribute it to the repo) and × removes one of My templates.

### Linked LRUs

An LRU keeps two kinds of data apart. **Reference data** describes the model of equipment, the same on every job: its connectors, pin numbers, pin properties (direction, signal type, required, voltage, current, gauge, lead color, possible functions), groups and sub-groups, links, and the template's own name, maker, model, part number, keywords, version, source and notes. **Job data** is this LRU on this job: its reference designator, label and label position, unit part number, mod level, configuration settings, job notes, hide unused pins, which connectors, groups and sub-groups are hidden, the layout (side and order of pins, sub-groups, groups and connectors), a pin's function text and notes, pins marked unused with their red **−**, and a configurable pin's chosen function.

- **Locked:** on a linked LRU the reference data shows, read-only. `Ctrl`+`G`, `Ctrl`+`Shift`+`G`, `Ctrl`+`J`, the **+** zones and the `+` key do nothing there, and say why; a connector's name and a pin's number can't be typed. Pins move only within their own connector.
- **Overrides:** a changed job field shows the template's value under it, with **Reset**. The LRU keeps the template's version as it was placed, so the template's value is always known, even offline. Overrides are kept in the drawing, never in the template.
- **Reset layout:** in the LRU's panel it puts every pin back in the template's order; in a connector's, group's or sub-group's panel, or with some pins picked, just those pins.
- **Compare with template** lists every override (each with **Reset**), and, when the repo or My templates has a newer version of the template, that version's changes: template fields, connector facts, group colors, pins added, changed or removed, links. **Take** takes one change (into the template data this LRU keeps, and into what's drawn wherever you haven't overridden it); **Take all** takes them all. Nothing is ever applied without a click. Once nothing is left to take, the LRU is linked to the newer version.
- **Edit template** unlocks the LRU's reference data in place: the box gets an accent outline and the panel a bar, *Editing template*, with **Save template** and **Cancel**. The LRU shows the bare template while you edit (connectors, pins, groups and links all editable, and the template's own fields: name, maker, model, part number, keywords, version, and the source as manual title, document number, revision and table or figure, plus notes). **Save template** writes a new version (the version is raised if you didn't) to My templates under the same id, relinks this LRU to it and puts its job data back (its layout too, unless the template's layout changed). A repo template saved this way goes to My templates under the repo template's id, and the app says so: export it and commit the file to change the repo. **Cancel** throws the changes away. Other LRUs from the same template don't change until you take the new version with **Compare with template**.
- **Save as template…** (on a box built from scratch) opens the same template fields, then asks first, every time: the box will become a linked LRU whose connectors, pins and groups change only through **Edit template**. Saving puts the template in My templates and links the box. One `Ctrl`+`Z` turns it back into a plain black box with the same pins and takes the template back out of My templates, unless an LRU has been placed from it since (then it stays, and the app says so). `Ctrl`+`Y` saves and links it again.
- A template's id never changes when its name does; each save is a new version.

## Cables and shields

A cable bundles several conductors along one shared route, drawn as one band twice the width of a wire. Every conductor's lead runs into the band's single end point at each end. Each conductor is still its own wire, with its own two endpoints, color and label.

- **Draw one:** press `W`, then the number of conductors. Click where each conductor starts, click the cable's route, then click where each conductor ends, in the same order. Clicking a pin starts the ends; to put ends on empty canvas instead, right-click (or press `Enter`) to finish the route first. The numbers beside each pick count them off.
- **Cable color:** white by default; change it in the inspector when the whole cable is selected.
- **Conductor colors:** all white. Conductor 1 has no tracer, 2 has a blue tracer, 3 orange, then green, red, black, yellow, violet, gray. Change any conductor in the inspector.
- **Edit:** click the band to select the whole cable. Drag along the band to pull out a new route point, drag a route point to move it, and double-click a route point to remove it. Drag a single conductor's lead to give that lead its own bend point. Click a lead to edit that conductor.
- **Add a conductor:** select a cable and click **Add conductor** in the panel. Route the new conductor out of one end of the band (whichever end the pointer is nearer when you first click): click to place points and click a connection to finish, or end it loose with `Esc`, `Enter`, a right-click or a double-click. Then do the same out of the other end. It can't connect to its own cable, but it can connect to the cable's shield. It takes the next standard conductor color.
- **Label:** like a wire's label, its buttons turn it over and move it top, centre or bottom of the band.
- **Drain wires:** a conductor wired to its own cable's shield, at the same end and with no bends on that lead, is drawn as a shepherd's hook: straight out of the band's end, then a hook that leaves the wire tangent to it, curls up and over, and comes down onto the shield. Several at one end nest inside each other. Drag one to give it a bend, and it's drawn as an ordinary lead again.
- **Shield:** switch the inspector's **Shielded** chip on a wire or cable (the same chip as in the wire bar when drawing a cable). The shield is drawn as a dotted capsule around the route, the same size on every wire and cable, with round ends and round outer corners. Its connection points are its two round ends: draw a wire from either end (the wire tool takes the whole end, the select tool its rim). A contact dot appears on the rim only once a wire is connected. Shields are drawn over the wires and cables they cross. Neighbouring shields may touch; where two are wired straight to each other at the point they touch, that joint is shown as one filled dot. Wire an end to ground where the shield terminates, or leave it open. Shielding a single wire turns it into a one-conductor cable.

## Gauge, ratings and labels

- **Gauge:** wires and cables have an AWG gauge in the inspector. Type a size (`22`, `4/0`, `0000`...), use the arrows or arrow keys, or scroll the mouse wheel over the field; these step through the standard sizes from 30 up to 4/0. A cable's gauge applies to all its conductors; a conductor can set its own instead. Lines are drawn in four widths: XS (24 and thinner), S (22 to 18, and when no gauge is set), M (16 to 12) and L (10 and thicker). A cable's band is twice the width of its wires.
- **Current rating:** fuses, breakers, fusible links and current limiters have a **Rating** in amps, with arrows that step through standard ratings. Other parts will get their own values the same way.
- **Light color:** lamps (`H`, and the push to test lamp `HT`) have a **Light color** dropdown: blank by default, or red, amber, yellow, green, blue, white or clear. When set, its letter (R, A, Y, G, B, W, C) is drawn inside the lamp's circle.
- **Label variables:** a label can hold variables in curly brackets, filled in from the thing it labels: `{gauge}` (22 AWG), `{color}` (WHT/BLU), `{shield}` (SHLD), `{conductors}` (2C, drain wires included), `{rating}` (5A) and `{part}` (the part's name). In the inspector each variable is a chip showing its value. Drag a chip to move it; drag it out of the field, or double-click it, to remove it. Typing `{gauge}` turns into a chip too. Field titles marked ⠿ (Gauge, Color, Shield, Conductors, Rating, and a part's name) can be dragged into a label to insert their variable.
- **Auto label:** the wand button beside a label adds a label made of variables: `{gauge} {color}` for a wire, `{gauge} {conductors} {shield}` for a cable, `{rating}` for circuit protection, `{part}` for other parts.

## Checks

Wireable warns about likely wiring mistakes as you draw, and never stops you drawing. The **Checks** button in the top bar shows how many warnings are open; click it for the panel listing each one with where it is.

- **Direction:** two outputs (or power outputs) wired together, an input with nothing on its wire that could drive it, and a power output wired to ground (a ground pin or a ground symbol).
- **Signal type:** pins of different types on one wire, for example ARINC 429 to RS-232, or audio to a discrete. Pins with no signal type (or Other) are left out; a discrete may meet power or ground, and a shield may meet ground.
- **Pairs and shields:** a twisted pair or triple whose wires go to different units or different pairs (split), one whose A meets the far pair's B (reversed), ARINC 429 A wired to B, a TX/RX link whose TX meets a TX (or RX an RX) or whose two legs reach two different TX/RX pairs on the far LRU (info, LRU-42), and a shield link whose set end has no termination (its drain pin unconnected at this unit, or at the far end no shielded cable, or a cable shield end left unconnected).
- **Required pins:** a pin marked Required with nothing connected.
- **Gauge:** a wire thinner than a pin's recommended gauge (a higher AWG number).
- **Template:** an LRU that differs from its template is listed for review, once template comparison is in.

Click a warning to select what it's about (on an LRU its pins are picked) and bring it into view. **Acknowledge…** keeps a note with the warning, saved in the drawing (`acks` in the file); acknowledged warnings move to a collapsed list, dimmed, and **Reopen** brings one back. Undo covers acknowledging too. On the canvas, a small amber dot sits just above each pin with an open warning; connection marks are unchanged. A selected LRU's inspector lists its own open warnings.

## Views

A view is a picture of part of a project's master, saved in the project as a tab beside it. The **Master** is always the first tab; each view is a tab after it. A view keeps only what it shows (its subject: LRUs, connectors or wires, by their ids in the master) and its own arrangement; what it draws always comes live from the master. Views need a project: in a one-off drawing, **New view** offers to make the drawing a project first.

- **New view** (`V`, the **+ New view** button on the tab bar, or **New view** in the inspector) makes a view of the selection. The type follows the selection, and a small dialog lets you pick another that fits:
  - **Interconnect diagram:** two or more LRUs (one LRU brings every LRU it's wired to), or some wires. It shows only the connections between them (the pins involved, the wires, and any splices on the way), laid out like a manual's interconnect drawing: the units in a row facing each other, lined up so wires run straight across where they can.
  - **Connector face:** pick a connector's pins (click its name). Each connector is drawn as its face, front (mating side) and rear (wire side), from its type's layout (sockets mirrored, the mounting rotation applied), with pin numbers. A contact is filled in its group's color when it's connected, an empty circle when not, and grey when nothing uses it. Click a contact to pick its pin. The LRU beside it lists the connector's pins.
  - **Power and ground map:** with nothing selected, every LRU; or the selected LRUs. Each LRU's power and ground pins (by direction or signal type, or because they go to a breaker, fuse, source or ground) with the breakers, buses and ground points they go to, and their ratings.
- In a view, **New view from this** makes a view of what's selected there. **Add to view…** adds the selection to another view; **Remove from view** takes it out of this one. **Turn round** shows a unit's pins on its other side, in this view only.
- **A view's layout is its own:** moving units, bending and routing wires and sliding labels change only the view. Text and data you change in a view (labels, a pin's function and fields, connector and group fields, wire color and gauge) change the master at once: a view keeps no data of its own, so it can never drift. Parts, wires, pins and connections are added, deleted and connected only on the **Master** tab; in a view those edits are put back with a hint. Undo in a view steps through the view's edits; back on the master, one undo takes back what the view changed there.
- **Selection is shared:** what's selected in a view is selected in the master, and the other way round; it carries over when you switch tabs.
- **Tabs:** click to show, double-click (or `F2`) to rename, drag to reorder, and **×** closes a view, which deletes it (after asking). Each tab keeps its own pan and zoom.
- The tables, **Print or PDF** and **Export PNG** work on the tab that's shown: in a view they list and print the view (its name is in the print's title block). The checks are always the master's.
- Views are saved with the project, in IndexedDB and in project files (`views` in the file). Projects from before views open with none.

## Tables

The **Tables** button in the top bar (or `E`) opens a panel under the canvas with two tables of what the current tab shows: on the master every LRU and wire, in a view only the view's LRUs and wires (with their far ends and connection status as the master has them). Drag the panel's top edge to resize it; `E` or × closes it.

- **Pins:** a full-width header row per LRU, then one per connector (its type, gender, contact count, mating plug and backshell, and how many pins are used), with sub-headings per group and sub-group (name and pin count). Each header's arrow collapses or expands its section; **Expand all** and **Collapse all** do every one. Each pin row shows its number, function (with the reference function beside it when the as-built one differs, such as a configured pin), direction, signal type, state, notes, its wire and its far end. Rows, connectors, groups and sub-groups come in the order the box draws them (left side top to bottom, then the right), so reordering pins on the canvas reorders the table.
- **Interconnect:** it starts at the LRUs: one row per connection from an LRU pin, read left to right as the instructions for making it: from LRU, connector, pin and function, then the wire on that pin (number, gauge, color, and its cable, shield or twisted pair), then where the wiring really goes: to LRU, connector, pin and function, or another part. Splices, nodes and stacked wire ends are followed through to the real far end (another LRU's pin, a breaker, a bus, a ground), never "splice": a second power pin spliced onto the first pin's wire to a breaker shows as going to the breaker too. A wire that branches gives a row per destination, each with the LRU-side wire. Pins spliced together on one LRU, or LRUs sharing a breaker through a splice, are listed against the breaker, not against each other. Wiring that touches no LRU isn't listed, and a connection between two LRUs is listed once. Rows follow the LRUs by name and each box's pin order. The pin table's far end, a pin's panel and its tooltip find far ends the same way.

When the pin table is long (more than about two panels tall), **page markers** appear along the panel's right edge, like tabs on binder pages: one per LRU and one per connector. Click one to jump to that section.

Click a row to select it on the canvas: a pin row selects its LRU and picks the pin (`Ctrl`-click toggles a pin, `Shift`-click picks the run from the last picked pin), and an interconnect row selects the wire. It works the other way too: whatever is selected or picked on the canvas is highlighted in the table.

## Printing and export

**Print or PDF** in the top bar (or `Ctrl` `P`) prints on Letter paper (8.5 × 11 in). Choose what to print and the orientation:

- **Drawing:** the current view fitted to one page, with a small title block (drawing name, view, date and sheet).
- **Pin table** or **Interconnect table:** every section, over as many pages as it takes, each LRU starting on a new page in the pin table. Column headings repeat on every page, and the name, date and page number sit in the bottom margin. Auto prints tables landscape.

**Export PDF** opens the same layout in the browser's print window: choose **Save as PDF** as the printer. Nothing is uploaded; the PDF is made by the browser. The tables panel has its own **Print or PDF** button, which starts on that table.

**CSV:** the tables panel's **CSV** button (or **Download CSV** in the print dialog) saves the open table as a CSV file that Excel opens, one row per pin (with its LRU, connector, group and sub-group) or one row per connection.

## Drawing and selecting

- **Connection marks:** every connection point shows an empty circle while nothing is connected to it, and a filled dot once something is. That covers part pins, black box pins, wire ends (a wire's loose end is an empty circle), splices (filled once two or more things meet), terminals (filled once anything connects) and shield contacts. Empty circles are only an editing aid: they're left out of **Export PNG**. Selection handles are blue rings drawn around a point, so its mark always shows through.
- **Attach parts directly:** place or drag a part so one of its pins sits on another part's pin, and they're connected with no wire in between (a capacitor or diode straight to ground, say). Attached parts move together: dragging or nudging one carries everything stacked on it. To separate them, `Ctrl`-drag (or `Ctrl`+arrows) moves just the selection and detaches it from everything: parts attached pin to pin stay put, and the ends of its wires and cables stay behind, loose, where its pins were. The same works for every kind of object: a `Ctrl`-dragged wire or cable takes its own ends off what they were on and moves whole. Or use **Detach** in the panel, which steps the part one grid off its neighbours. `Shift`-drag (or `Shift`+arrows) also moves just the selection, and leaves a new wire on every visible pin that has none: each new wire runs from the pin to where the pin was, its far end left loose there (a pin attached pin to pin is wired to the other part's pin instead). Pins that already have a wire keep it, and it stretches along; hidden pins get nothing. It's the quick way to pull the wires out of a small LRU, ready to connect. New wires are colored from a pin's harness color, else the selected wires' color, else the wire tool's.
- **Wires:** start on a pin, a wire, a loose end or empty canvas (click with the wire tool, or drag out of any pin with the select tool). Each click, or the end of a drag, on empty canvas places a control point and the wire keeps going; landing on a connection finishes it. `Esc`, `Enter` or a double-click finishes it where it is, leaving that end loose (an empty circle), and `⌫` steps back a point. Starting again from a loose end carries on the same wire instead of making a new one (cable conductors included). A wire's nodes (bend points, and a cable's route points) aren't selected on their own: pressing one selects its wire, dragging it moves just that point with the wire still selected, and double-clicking removes it. A selected splice or terminal moves when dragged; an unselected one starts a wire.
- **Copy a wire's style:** with a wire selected, every new wire takes its color and tracer, whether you press `W` or drag one out of a pin.
- **Reconnect a wire:** select it, then drag either end point (the round handles) to another pin, wire or empty spot. With `Ctrl` held you can drag any wire's end, selected or not; it comes off whatever it was on. (Without `Ctrl`, dragging from an unselected wire's end starts a new wire there.)
- **Move a wire:** `Ctrl`-drag a wire's body to move the whole wire, bends and all; its ends come off what they were on. (Without `Ctrl`, dragging the body pulls out a bend point.)
- **Splices:** there's no splice part to place: wiring onto a wire makes one. The wire isn't cut; it gets a control point there with the splice attached, and the splice is that point's handle (they move together, and the point stays hidden behind it). A splice can carry a label like any part. Delete a splice and its point stays as a bend; a splice whose own wire is deleted or disconnected removes itself.
- **Selected wires come first:** while a wire is selected, its end points and control points take priority over anything under them. That includes a point under a splice: drag it and the splice comes along.
- **Label position:** the button beside a part's **Label** field moves the label round the part (above, right, below, left). A wire's label runs along its segment; its two buttons turn the text over, and move it top, centre or bottom of the wire (in that order) (a centred label breaks the wire around it). Labels keep the same gap from the wire on either side. A black box's label grows with the box: never smaller than a part's usual label, and never wider than the box.
- **Deleting a part keeps its wires:** their ends come loose where its pins were (ends that met at one pin stay joined there). The same goes for removing a black box pin.
- **Selecting:** a click selects. The modifiers mean the same everywhere: `Ctrl`-click toggles one item (a part, a wire, a cable, or a black box's pin), and `Shift`-click extends: on the canvas it adds the object, and among a black box's pins it picks the run from the last picked pin. A drag isn't a click, so `Ctrl`-drag and `Shift`-drag keep their own meanings (see **Attach parts directly**). `Esc` clears the selection; during a drag (a move, a pin, connector or group being dragged, a wire's end, a selection box) it cancels the drag and puts everything back as it was, with no undo step. Hovering a pin's connection mark shows a tooltip: its number, function, signal type and what it connects to.
- **New objects are selected:** a part, an LRU, a wire or a cable is selected once it's placed or finished, and a new black box pin is picked.
- **Right-click** cancels or finishes what you're doing (it ends a wire, cancels a placement or a pin being typed), and with nothing in progress it clears the selection. There is no context menu.
- **Selection box:** drag top to bottom, left or right, to select only what is fully inside the box, plus any wire bend points and cable route points inside it, so they move together with the parts. Drag bottom to top, left or right, to select anything the box touches; this box has a dashed outline. Hold `Shift` (or `Ctrl`) to add to the selection. With a black box as the one thing selected, a selection box picks its pins instead.
- **Drag a selection by any of it:** with more than one thing selected, pressing any of them (a part, its pin or label, a wire's body, bend point, end or label, a cable's band or route point) and dragging moves the whole selection. That comes before the handle's own drag, so a wire's node or body won't pull out a single point. A click without dragging still does what it normally would (it selects just that wire, cable or part); `Ctrl` still toggles, `Shift` still adds, and both keep their own drags.
- **Overlapping nodes:** drag a wire's bend point and drop it on the point next to it (another bend, its end, or a cable's end) and the two become one when you let go (nudging with the arrow keys never merges them); the same goes for a cable's route points.

## Drawing style

Design rules for everything on the canvas, now and in new features:

- Rounded ends and corners: round line caps and joins, and rounded outlines.
- Connection points: an empty circle when nothing is connected, a filled dot when something is. Handles for editing are blue rings and never look like a connection mark.

## Hosting on GitHub Pages

The site is plain static files at the repository root. In the repository's **Settings → Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`. The empty `.nojekyll` file tells Pages to serve the files as they are.

## Code layout

The scripts are plain classic scripts with no modules and no bundler. `index.html` loads them in dependency order, and they share one global scope:

1. `js/symbols.js`: symbol drawings on the grid, plus the auto-sizing black box.
2. `js/catalog.js`: hotkey grammar. A component is stored as the key sequence that inserts it.
3. `js/model.js`: document model, transforms, undo/redo, autosave, file migration.
4. `js/render.js`: canvas rendering and label layout.
5. `js/interact.js`: tools, hit testing, selection, inline label editor.
6. `js/templates.js`: black box templates: repo index, My templates, search, import and export, linked LRUs (reference data, overrides, Reset layout), Edit template, Save as template and Compare with template.
7. `js/example.js`: the starter diagram shown on first launch.
8. `js/ui.js`: top bar, toolbar, hotkey bar, inspector, template search panel, help.
9. `js/main.js`: entry point.
10. `js/checks.js`: the checks (warnings), their panel, canvas marks and the LRU inspector's warnings. Loaded after `main.js`; it starts itself.
11. `js/panels.js`: the tables panel: pin and interconnect tables, page markers, row selection. Starts itself.
12. `js/output.js`: printing (drawing and tables on Letter), PDF through the browser, CSV export. Starts itself.
13. `js/views.js`: views: the tab bar, building a view's drawing from the master, its default arrangements (interconnect, connector face, power and ground map), settling a view's edits (layout to the view, data to the master, connections blocked), New view, Add to view and Remove from view. Starts itself.

`resources/demos/` holds the demo drawings (listed in its `index.json`); `resources/templates/` holds the repo's templates; `tools/index-templates.mjs` rebuilds their index (`node tools/index-templates.mjs`).

## License

Copyright (c) 2026 scotttyler2007 and Wireable contributors.

Licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).
