# Code health backlog

Issues found in the December 2026 code review that were left unchanged on purpose. Each item
needs its own change and its own testing. They are listed most urgent first.

## 1. Undo memory — URGENT

**Problem.** `checkpoint()` in `js/model.js` pushes a full `JSON.stringify(state.doc)` onto
`state.undo` for every change, up to 300 entries (`redo` works the same way). Memory use grows with
the size of the drawing times the number of steps. A big harness drawing could hold hundreds of MB
of near-identical strings. Each checkpoint also serialises the whole document, which makes every
edit slower as drawings grow.

**Options.**
- *Structural sharing.* Keep documents immutable per change and store references. This needs every
  mutation to copy-on-write, which is a big rewrite of the model.
- *Diffs.* Store a JSON patch (forward and reverse) between consecutive snapshots instead of the full
  text. Snapshots stay simple, but each step needs a diff pass. Libraries exist, or a small custom
  diff over `comps`/`wires`/`cables` keyed by `id` will do.
- *Per-object snapshots (recommended to evaluate first).* Snapshot each comp, wire and cable
  separately and intern the strings: an undo step becomes a list of ids → string, and unchanged
  objects share the same string with the previous step. Memory then becomes roughly "changed objects
  per step" rather than "whole document per step". It fits the current `snapshot()` / `revertTo()`
  API with little change to callers.
- Add a byte budget (for example 50 MB) alongside the 300-step cap.

**Done when.** Memory for 300 steps on a large demo stays a small multiple of one document. Undo
and redo behave exactly as before (the 26-step interaction script from the refactor can check this).

## 2. One-letter globals

`S`, `F`, `L`, `O` and `G` in `js/symbols.js` live in the global scope that every script shares.
`L` is also used as a local variable name elsewhere, which shadows it. Rename them (for example to
`strokePath`, `fillPath`, `line`, `circle`, `GRID`), or move the app to ES modules so each file has
its own scope.

## 3. Inspector change detection

`selectionSig()` in `js/ui.js` builds a long string to decide when to rebuild the inspector. Every
new inspector field must remember to add its value to that string, or the panel goes stale. Replace
it with an explicit "inspector dirty" flag set by the mutations that matter, or by a per-section
render that compares the values it actually shows.

## 4. Repeated work per frame

`drawnPath` and `compLabels` (which calls `measureText`) run several times per frame: in
`drawScene`, in `drawOverlays` and in `hitTest`. Cache them per frame, keyed by the document version
that `touch()` increments. This matters once drawings get large.

## 5. Two "never upside down" label rules

`wireLabelLayout` and `labelFrame` in `js/render.js` each flip text to stay readable, with slightly
different thresholds. Merging them will move some existing labels by a few pixels, so it needs a
quick visual check of the demos.

## 6. Cable draft doesn't snap to shield ends

While a cable is being drawn, the preview line ignores a hovered shield end, though clicking there
works. `drawOverlays` should use the same target as the click handler.

## Other notes

- `ui.js` builds its panels from HTML strings. This is fine at this size, but a small `h()` element
  helper would make the escaping automatic.
- Selection keys are strings (`c12`, `w4`, `p4:2`, `q3:1`, `b7:5`) across files. The helpers in
  `model.js` (`selItems`, `isWireSel`...) should be the only place that knows the format.
