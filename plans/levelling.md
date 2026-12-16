# Levelling wires and cable bands with blank rows

**Status:** shelved on 16 December 2026, to pick up later. Nothing is built yet.

## Problem

Wires and cable bands slant when the pins at their two ends aren't on the same row. The app never
adds a step to fix this; that was the user's decision when the wire rules were reworked (REV-322,
REV-323). The user levels them by hand instead. They add blank rows on an LRU or inline connector
until the pins line up with the far end, then nudge the cable band ends.

That works, but it's tedious. The app could do the counting.

## The user's own technique

- Blank rows, pushed in with plain moves (the slot model, REV-320), move a group, a connector or a
  pin down until it's level with its far end.
- A cable band is level when its two ends are on the same row. Each end sits level with the middle
  conductor of its fan (REV-323), so levelling the middle conductors' pins levels the band.
- Slants are fine while a drawing is still being worked on. Levelling is a tidy-up step done
  afterwards, not something the app should force.

## Proposed behaviour (to discuss)

An action, **Level**, for a selected wire or cable, or for an LRU or inline connector as a whole:

1. Work out how many rows the near end is above or below the far end. For a cable, use each end's
   middle conductor, the same row its band end sits on.
2. Add blank rows above the lower part's pins on the higher side, using the same plain-move rule as
   a drag. Everything below gets pushed, and nothing is reordered.
3. If the part that has to move down can't (it would collide with something the user wants kept,
   or it's on the other part), try the other end instead. If neither end can move, refuse and say
   why.
4. Afterwards the cable band ends move to the new middle row, and the wire rules of REV-322 keep
   everything square. It's all one undo step.

For a whole box, **Level** would go through its cables and wires from top to bottom, levelling
each one in turn without un-levelling the ones above it.

## Questions to settle

- **Which end moves:** the end with fewer things below it? The selected part's end? Always the one
  that only needs blank rows added (never removed)?
- **Removing rows:** should Level also take away blank rows, moving a part up, when that's what
  lines it up?
- **Inline connectors:** their pins come in pairs, so a blank row there moves both halves. Is that
  acceptable, or should only LRUs be changed?
- **Views:** each view keeps its own blank rows (REV-287). Should Level work in views too, changing
  only that view? Probably yes, since views are where most tidy-up happens.
- **Several wires in one connector:** two cables leaving the same group can't both be levelled if
  their far ends are spaced differently. What should happen: the first one wins, or the closest
  fit for both?

## Where the code is

- **Slot model and plain moves:** `slotMove`, `slotUnits`, `slotSpan` in `js/pintree.js`, and
  `slotsOf`/`slotLayout` in `js/model.js`.
- **Cable fans:** `fanEnd` and `fanBend` in `js/model.js` (REV-323).
- **Keeping wires square after a move:** `squareFollow`, `idleBends`, `tidyBends` in `js/model.js`,
  `carryPinNodes` for pin moves, and `nearestNodes`/`tidyMoved` in `js/interact.js` for part moves
  (REV-322).
