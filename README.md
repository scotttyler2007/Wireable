# Wireable

A fast, keyboard-first wiring diagram tool for the browser. Proof of concept.

Instead of hunting through a parts list, you type a component's key. Keep typing to refine it: `S` is a switch, `S2` a double-throw switch, `S22` a DPDT switch. A bar at the bottom of the screen shows what you'll place and which keys come next. A mistyped count can be retyped (`PB4` then `6` gives a 6-cell battery), or stepped with the bar's − and + buttons.

## Use it

Use it from this repository's GitHub Pages site. (Opening `index.html` straight from disk still works for drawing, but can't load the repo's templates.)

New here? Open **Demos** in the top bar: a parts showcase with every symbol and its keys, a tour of the wiring features, an automotive starting/charging/lights circuit, and an avionics COM radio and audio panel with shielded cables.

Your work autosaves in the browser. **Save** downloads a `.wireable.json` file, which you can **Open** again later. **Export PNG** saves an image.

## Keys

| Key | Family | Refine with |
| --- | --- | --- |
| `P` | Power: DC source | `A` AC source · `B` battery (then `2`–`9` cells) · `I` current source · `G` generator, then `A` alternator, or rear-view alternators `3` 3-wire (Chrysler), `6` 6-diode, `9` 9-diode |
| `C` | Circuit protection: fuse | `B` breaker · `P` pull-type breaker · `L` fusible link · `I` current limiter |
| `G` | Ground | `C` chassis ground |
| `S` | Switch: SPST | `2` double throw, then `2`–`4` poles · `M` push button (`MC` normally closed) · `R` rotary, then `2`–`9` positions, then `1`–`4` layers |
| `K` | Relay, 5-pin | `4` 4-pin |
| `H` | Lamp | `B` buzzer · `S` horn / speaker |
| `A` | Audio jack: TRS | `2` mono (TS) · `4` TRRS |
| `M` | Motor | `B` brushed DC motor |
| `R` | Resistor | `V` variable · `P` potentiometer |
| `F` | Capacitor | `P` polarized |
| `L` | Inductor | `S` solenoid |
| `D` | Diode | `L` LED · `Z` zener · `S` Schottky |
| `B` | Black box (LRU) | see **Black boxes** below |
| `/` | Templated black box | search the repo's templates and My templates |
| `T` | Terminal: a labelled end point for a wire leaving the drawing (a bus, stud or external reference) | `2`–`9` terminal strip with that many poles (one connection point each) · `B` terminal block, then `2`–`9` poles (two connection points each) |
| `W` | Wire tool (always opens on a plain wire) | `2`–`9` multi-conductor cable (press another digit to change the count) |
| `⇧W` | Shield tool | click a wire or cable to shield it, or a shielded one to remove its shield |

Press `?` in the app for the full list and the mouse controls.

## Black boxes

A black box (`B`) is an LRU drawn as a rectangle with pins down its left and right sides. Its pin controls work while it is the only thing selected:

- **Add a pin:** click the **+** below the last pin on either side. Type the pin name, `Enter` for its function, `Enter` again for the next pin. Names are optional: a pin added with **+** stays even if you skip them.
- **Remove a pin:** hover it and click the **−** where its leader meets the box.
- **Reorder:** drag a pin's leader (or its name) up or down, or across to the other side. Pins always sit in consecutive rows; its wires stay attached.
- Dragging the tip of a leader draws a wire, as on any pin.

**Connectors (pin groups).** Group a box's pins into connectors such as `P1001`. Each is drawn as a solid outline from the box's edge out to the pin tips, with its name on the top edge and a blank row before the next block.

- **Pick pins:** click a leader (`Shift`-click adds, or takes the run from the last pick), or drag a selection box over the leaders. A left-to-right box picks the leaders fully inside it; a right-to-left box picks any leader it touches. `Esc` clears the picks.
- **Group:** `Ctrl`+`G` (or **Group pins** in the panel). The picked pins move together below any existing groups, and a name field opens with a suggestion taken from the pin names. `Ctrl`+`Shift`+`G` ungroups the picked pins' groups.
- **Edit:** double-click a connector's name to rename it. Its own **+** adds a pin inside it, and the **−** on its top edge ungroups it (the pins stay). Drag a pin's leader into or out of a connector, and drag a connector's top edge to move the whole group, including to the other side.
- **Hide unused:** each connector in the panel can show only its wired pins, which keeps big templated connectors short. The panel shows how many are hidden.

## Templates

Press `/` to search templates by name, maker or model; the **Source** column says whether each is from the repo or from **My templates**. `↑`/`↓` and `Enter` pick one; click to place it. This makes a *templated* black box: its pins are copied into your drawing, and its template version is shown small beside its label. A plain black box can't be turned into a templated one, and editing a template later never changes drawings already made.

- **Repo templates** live in `resources/templates/` (see its README for the format and how to add one).
- **My templates** are kept in this browser on this computer. Add one with **Import template…** (in the `/` panel or a selected box's panel), or select a box and use **Save as template…**. In the `/` list, ⤓ downloads one as a file (to back it up, move it to another computer, or contribute it to the repo) and × removes it.

## Cables and shields

A cable bundles several conductors along one shared route, drawn as one band twice the width of a wire. Every conductor's lead runs into the band's single end point at each end. Each conductor is still its own wire, with its own two endpoints, color and label.

- **Draw one:** press `W`, then the number of conductors. Click where each conductor starts, click the cable's route, then click where each conductor ends, in the same order. Clicking a pin starts the ends; to put ends on empty canvas instead, right-click (or press `Enter`) to finish the route first. The numbers beside each pick count them off.
- **Cable color:** white by default; change it in the inspector when the whole cable is selected.
- **Conductor colors:** all white. Conductor 1 has no tracer, 2 has a blue tracer, 3 orange, then green, red, black, yellow, violet, gray. Change any conductor in the inspector.
- **Edit:** click the band to select the whole cable. Drag along the band to pull out a new route point, drag a route point to move it, and double-click a route point to remove it. Drag a single conductor's lead to give that lead its own bend point. Click a lead to edit that conductor.
- **Shield:** use the shield tool (`⇧W`) or the inspector's **Shielded** checkbox. The shield is drawn as a dotted capsule around the route, the same size on every wire and cable, with round ends and round outer corners. Its connection points are its two round ends: draw a wire from either end (the wire tool takes the whole end, the select tool its rim). A contact dot appears on the rim only once a wire is connected. Shields are drawn over the wires and cables they cross. Neighbouring shields may touch; where two are wired straight to each other at the point they touch, that joint is shown as one filled dot. Wire an end to ground where the shield terminates, or leave it open. Shielding a single wire turns it into a one-conductor cable.

## Drawing and selecting

- **Connection marks:** every connection point shows an empty circle while nothing is connected to it, and a filled dot once something is. That covers part pins, black box pins, wire ends (a wire's loose end is an empty circle), splices (filled once two or more things meet), terminals (filled once anything connects) and shield contacts. Empty circles are only an editing aid: they're left out of **Export PNG**. Selection handles are blue rings drawn around a point, so its mark always shows through.
- **Attach parts directly:** place or drag a part so one of its pins sits on another part's pin, and they're connected with no wire in between (a capacitor or diode straight to ground, say). Attached parts move together: dragging or nudging one carries everything stacked on it. To separate them, `Ctrl`-drag (or `Ctrl`+arrow) moves just the selected part, or use **Detach** in the panel, which steps the part one grid off its neighbours.
- **Wires:** start on a pin, a wire, a loose end or empty canvas (click with the wire tool, or drag out of any pin with the select tool). Each click, or the end of a drag, on empty canvas places a control point and the wire keeps going; landing on a connection finishes it. `Esc`, `Enter` or a double-click finishes it where it is, leaving that end loose (an empty circle), and `⌫` steps back a point. Starting again from a loose end carries on the same wire instead of making a new one (cable conductors included). A wire's nodes (bend points, and a cable's route points) aren't selected on their own: pressing one selects its wire, dragging it moves just that point with the wire still selected, and double-clicking removes it. A selected splice or terminal moves when dragged; an unselected one starts a wire.
- **Copy a wire's style:** with a wire selected, every new wire takes its color and tracer, whether you press `W` or drag one out of a pin.
- **Reconnect a wire:** select it, then drag either end point (the round handles) to another pin, wire or empty spot.
- **Splices:** there's no splice part to place: wiring onto a wire makes one. The wire isn't cut; it gets a control point there with the splice attached, and the splice is that point's handle (they move together, and the point stays hidden behind it). A splice can carry a label like any part. Delete a splice and its point stays as a bend; a splice whose own wire is deleted or disconnected removes itself.
- **Selected wires come first:** while a wire is selected, its end points and control points take priority over anything under them. That includes a point under a splice: drag it and the splice comes along.
- **Label position:** the button beside a part's **Label** field moves the label round the part (above, right, below, left). A wire's label runs along its segment; its two buttons turn the text over, and move it above, below or centred on the wire (a centred label breaks the wire around it). Labels keep the same gap from the wire on either side.
- **Deleting a part keeps its wires:** their ends come loose where its pins were (ends that met at one pin stay joined there). The same goes for removing a black box pin.
- **Selection box:** drag left to right, up or down, to select only what is fully inside the box, plus any wire bend points and cable route points inside it, so they move together with the parts. Drag right to left, up or down, to select anything the box touches; this box has a dashed outline. Hold `Shift` to add to the selection.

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
6. `js/templates.js`: black box templates: repo index, My templates, search, import and save.
7. `js/example.js`: the starter diagram shown on first launch.
8. `js/ui.js`: top bar, toolbar, hotkey bar, inspector, template search panel, help.
9. `js/main.js`: entry point.

`resources/demos/` holds the demo drawings (listed in its `index.json`); `resources/templates/` holds the repo's templates; `tools/index-templates.mjs` rebuilds their index (`node tools/index-templates.mjs`).

## License

[MIT](LICENSE)
