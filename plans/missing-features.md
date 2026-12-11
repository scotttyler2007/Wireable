# Missing features

Features the app needs but doesn't have yet. Each has a short problem statement and the ideas so
far.

## 1. Splitting a connector across both sides of a black box

**Done.** Picked pins, a whole connector or one half of it go to the other side with **Other side**
in the inspector, the left and right arrow keys, or a drag across the box; pins in a connector stay
in it, splitting it, and a half dropped onto the other half joins it again (REV-179 made the arrows
move the half clicked, as a drag does).

**Still open:** should the halves be able to show different names (e.g. "J1 (cont.)" on the
right)? Today both halves show the connector's name. A per-side suffix could be a display option
rather than a second group.

## 2. Pin wire colors on the canvas

Templates can now carry the harness wire color of each pin (`pin.color`), shown and edited in the
pin's inspector. A wire (or cable conductor) drawn from such a pin takes that color and tracer
(done: `pinWireStyle` in `js/model.js`). Next steps to consider:
- Optionally show the color as a small swatch at the pin tip, or in the pin label.
- A check that lists wires whose color differs from their pin's harness color.

## 3. D-sub connectors

Folded into feature 6 (plug and receptacle connectors), which covers D-subs and every other
connector type as a part of its own.

## 4. Momentary switches, revised

**Where it stands** (REV-47 in `plans/design/lru.md`, December 2026). The momentary (push button)
family takes the switch family's keys: `S` `M`, then the throw (`1` single, `2` double), then the
poles (`1`–`4`). A single throw part is normally open or normally closed, picked with a
**Normally closed** toggle chip in the bar (the first part option shown as a toggle; `C` still
types it, as `SMC…`). A double throw part has a normally closed and a normally open contact from
one common, moved by one stem like the push to test lamp's switch (pins `C`, `NC`, `NO` per pole).
Further poles are linked to the first, which carries the button, by a dashed line. Existing `SM`
and `SMC` parts keep their pins (`1`, `2`) and look.

**What's missing.** The user wants the family revised further; we'll come back to it. Points
already known:
- After `S` `M` the bar offers **2 Double throw** but no **1 Single throw** chip, so single throw
  poles are reached only by typing `1` (the plain switches do the same).
- Normally open / closed can't be changed once a part is placed: the toggle is only in the bar
  while placing, not in the inspector.
- The symbols (bar positions, the double throw's common branch, label places) haven't been
  reviewed against a reference drawing.

## 5. Diagrams made by other agents, from one prompt

**The goal.** A user asks any coding agent (Claude Code, Codex, Cursor...) for a diagram in one
prompt, in one of two ways:
- **The outcome:** "a GNS 430W and GMA 340 audio interconnect". The agent finds the units in the
  repo's templates, reads the manuals' interconnect drawings for the connections, and makes the
  diagram.
- **A reference diagram:** the user gives a drawing (a manual's interconnect figure, a photo of a
  hand sketch) and the agent transcribes it.

**Why instructions alone aren't enough.** A drawing file holds what an agent can't produce well: each
LRU's internal pin and connector ids, places, wire bend points, cable members. An agent writing that
by hand guesses ids and lays out badly. What it does well is the connection list.

**The plan** (three parts, in this order):
1. **A netlist file**, `name.wireable-netlist.json`: what a person would name and nothing more.
   LRUs by template id with a reference designator and label; wires as `"A1 P4006-15"` to
   `"A2 J1-10"` (unit, connector, contact, as manuals name them), with gauge, color, cable, and a
   `source` (where each wire came from); the views wanted.

   ```json
   {
     "wireable": "netlist",
     "name": "GNS 430W to GMA 340 audio",
     "lrus": [
       { "ref": "A1", "template": "garmin-gns-430w", "label": "GNS 430W" },
       { "ref": "A2", "template": "garmin-gma-340" }
     ],
     "wires": [
       { "from": "A1 P4006-15", "to": "A2 J1-10", "gauge": "22", "cable": "C1", "source": "GMA 340 IM fig 2-3" }
     ],
     "views": [{ "type": "power" }, { "type": "interconnect", "lrus": ["A1", "A2"] }]
   }
   ```

   With it, `node tools/check-netlist.mjs file`: checks the file against the repo's templates
   without the browser (unknown template, a pin that doesn't exist, a pin used twice, a wire with
   no source) and says exactly what's wrong, so the agent fixes and reruns until it's clean. That
   loop is what makes one prompt reliable.
2. **An importer in the app:** **Open** takes a netlist as it takes a project file (REV-178). It
   places each LRU from its template, lays the boxes out (the views' arrangement code), draws the
   wires and cables, makes the views, and stores the result as a project. The real work is a
   layout that reads well.
3. **The instructions:** `AGENTS.md` at the repo root (read by most agents) and a `CLAUDE.md`
   pointing to a full guide, `docs/agent-diagrams.md`: the two workflows; finding units in
   `resources/templates/index.json`; the template rules of `plans/templates.md` (a missing unit's
   template is made only from a real manual, recorded in its source and marked unchecked; a pin that
   can't be confirmed is left out and listed for the user, never guessed); one worked example and
   the checker command. Tested by having an agent rebuild the GNS 430W / GMA 340 example from its
   manual.

**Also decide:** whether unconfirmed wires should come in marked (a Checks item, like REV-148's
flags) rather than left out; and whether a Claude Code skill is wanted too (skills live in
`.claude/`, which is kept out of the repo, so `AGENTS.md` comes first).

## 6. Plug and receptacle connectors

**The need.** Terminal strips are too simple for in-line harness connectors. A drawing needs a
connector set: a plug and its receptacle, mated, with the wires on each side.

**What it is.** A new part that behaves like an LRU's connector on its own:
- **Pins, no groups:** it has pins like an LRU's (numbers only: no function text, no groups or
  sub-groups). They do everything an LRU's pins do otherwise: wire to them, pick them, move them,
  hide unused ones, the same connection rules.
- **Pin count from the inspector:** the count sets how many pins it has, and the pins set its size,
  as a connector's pins size its outline on an LRU.
- **Plug, receptacle or both:** the inspector picks which halves are drawn. Drawn together, the two
  halves sit side by side and each plug pin stays level with its receptacle pin.
- **Hide buttons:** the same hide controls as the LRU inspector (hide unused pins, show hidden).
- **Connector data:** the same fields as an LRU's connectors (type, gender, contact count, mating
  plug, crimp contact, backshell...).
- **Templates:** a curated list of common plug/receptacle pairs (DD-50, DE-9, DA-15, DB-25, DC-37,
  MS circular and so on) sets the type, pin count and contact names. The chosen template's name shows
  under the part's label as a muted sub-header, in the style of an LRU's template version text
  (`type: 'ver'`, `FONTS.ver`, `COLORS.version` in js/render.js `compLabels`), reusing that code.
  With no template the connector is generic, and every field is set by hand.

**Built (REV-226).** `J` places a pair (`J` `A` still goes to the audio jacks, REV-225). How the
questions were settled, in the user's words where they gave them:
1. **Separate pins:** a plug pin and its receptacle pin are two pins, two rows in the tables. Only
   the power map follows the wiring through a pair (as an adapter harness carries power).
2. **Orientation:** the pair turns and mirrors like any part. The receptacle starts on the left.
3. **One half shown:** the other half doesn't exist on the canvas: nothing connects to it, and it
   can't be taken away while it has wires.
4. **Key:** `J`, the connector family's default; `J` `A` is the audio jacks.
5. **The list:** the common pairs (js/mates.js `MATE_TYPES`): every D-sub in `CONN_TYPES`, Deutsch
   DT, DTM and DTP, Weather Pack, Metri-Pack 150, TE Mate-N-Lok, Molex Mini-Fit Jr. and Micro-Fit
   3.0, JST XH, the common MS3106/MS3102 inserts (contacts lettered) and BNC.

How it's made: a pair is a box (seq `J`, `comp.mate`) with one connector per half and no groups, so
it has an LRU's pin fields, hiding, tables and harness data. `mateSync` keeps the halves' rows,
numbers, hidden pins and gaps in step after every edit.

**Still open:** a pin's function and groups are left out on purpose. A pair's own face view (the
D-sub face) comes from its connector type, as an LRU connector's does, but hasn't been checked.
