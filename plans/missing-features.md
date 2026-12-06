# Missing features

Features the app needs but doesn't have yet. Each has a short problem statement and the ideas so
far.

## 1. Splitting a connector across both sides of a black box

**Where it stands.** The model, drawing and templates support split connectors: a group can have
pins on both sides, and each side draws its own outline and name (`packBox` and `boxLayout` in
`js/model.js`). Once a connector is split, it can be edited by drag: a pin dragged into either half
joins it, each half's top edge drags that half on its own, and dropping one half onto the other
half's outline makes them one block again (dropped anywhere else on that side, it stays put, so
the halves don't merge by surprise).

**What's missing** is a way to *create* the split in the app. Today only a template can. Dragging a
pin to the other side doesn't work: outside a group's outline a dropped pin leaves the group, which
is right for every other case.

**Ideas** (best guesses first):

1. **A modifier on the drag (recommended).** Holding `Alt` while dragging a grouped pin keeps it in
   its connector wherever it's dropped. On the other side it starts the connector's second half
   (with its own outline and name), or joins that half if one exists. While `Alt` is held, the
   drop preview shows the outline it will make. This is cheap to build (one flag passed to
   `dropPin`) and also works for a run of picked pins. It's hidden, though: it needs a hint in the
   pin's tooltip and in the inspector's connector note.
2. **"Move to other side" in the inspector.** With pins picked (the existing pin-pick flow), a
   button **Move to other side (keep connector)** moves them across as the connector's other half.
   Discoverable, works on many pins at once, and pairs with idea 1 for people who prefer the
   mouse. A matching `Ctrl`+`→`/`Ctrl`+`←` shortcut could do the same.
3. **A split handle on the outline.** Hovering a connector's outline shows a small ⇄ button on its
   bottom edge. Clicking it splits the connector at the hovered row: the rows below move to the
   other side. Very visual, but it only splits at one place, and the outline already has a −
   button, so the two could be confused.
4. **Drop zones on the other side.** While a grouped pin is dragged, the other side shows a dashed
   "J1 (other side)" ghost outline as a drop target. Dropping inside it keeps the group, and
   anywhere else ungroups as now. No modifier is needed and it's self-explaining, but it adds a
   ghost outline per connector during every pin drag, which could clutter a big box.
5. **A per-pin side in the connectors panel.** Each connector row in the inspector expands to its
   pin list with an L/R toggle per pin. Precise and good for large connectors, but it's slow for
   many pins and duplicates what the canvas already shows.

**Suggested first version:** ideas 1 and 2 together. They share one model function, something like
`movePinsAcross(c, pinIds, keepGroup)`, built on `insertPins`. Idea 4 can be tried later if the
modifier turns out too hidden.

**Also decide:** should the halves be able to show different names (e.g. "J1 (cont.)" on the
right)? Today both halves show the connector's name. A per-side suffix could be a display option
rather than a second group.

## 2. Pin wire colors on the canvas

Templates can now carry the harness wire color of each pin (`pin.color`), shown and edited in the
pin's inspector. A wire (or cable conductor) drawn from such a pin takes that color and tracer
(done: `pinWireStyle` in `js/model.js`). Next steps to consider:
- Optionally show the color as a small swatch at the pin tip, or in the pin label.
- A check that lists wires whose color differs from their pin's harness color.

## 3. D-sub connectors

The parts list (`docs/parts-hierarchy.json`) now has a **Connectors** group with an empty **D-Sub**
slot beside the audio jacks. In the app, connectors are the `J` family (`JA` audio jacks), so D-subs
would go in as `JD`, with the pin count (9, 15, 25, 37, 50) as the next keys. Still to decide: the
symbol (a numbered pin column in a D-shaped outline, or a plain connector strip) and male/female.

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
