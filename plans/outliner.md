# Outliner — plan (draft)

A panel that lists every object in the diagram as a tree, so a big drawing can be navigated,
searched and selected without hunting on the canvas. Status: **draft, decisions needed** (see the
end).

## What it shows

A tree built from `state.doc`, grouped by kind:

```
▾ Parts (24)
   ▾ Black boxes
      ▾ GTN 650Xi  (U1)
         ▾ P1001
              1  AIRCRAFT POWER 1    → W12 (22 AWG RED)
              2  AIRCRAFT POWER 2    —  (unwired)
         ▸ P1002
   ▸ Switches
   ▸ Circuit protection
▾ Cables (3)
   ▾ C1  22 AWG 3C shielded
        W14  WHT
        W15  WHT/BLU
        W16  WHT/ORN
        shield ends A / B
▾ Wires (41)
     W12  22 AWG RED   CB1:2 → U1:P1001-1
```

- **Parts** grouped by family (the catalog's `FAMILY_GROUPS`), each named by its label, else its
  part name. A black box expands to its connectors (groups) and pins; each pin shows what wire
  lands on it, so the outliner doubles as a pin-out check.
- **Cables** expand to their conductors and shield ends.
- **Wires** that aren't in a cable, each shown as its label/gauge/color and its two ends (`from → to`).
- Splices and loose-end nodes (the hidden `N` parts) are not listed as parts. They appear as a wire
  end ("splice S3").

## What it does

- **Select-sync both ways.** Clicking a row selects that object (shift/ctrl adds) and pans the view
  to it if it's off screen. Selecting on the canvas highlights and scrolls to the rows.
- **Hover** a row → the object glows on the canvas (the same highlight as canvas hover).
- **Search box** at the top filters by label, part name, pin name/function, wire color or gauge.
- **Double-click** a name to rename it in place (it edits the same label as the inspector).
- **Keyboard**: up/down to move, left/right to collapse/expand, Enter to frame the object,
  Delete to delete (with undo).
- Later, maybe: drag rows to reorder pins inside a black box, eye/lock toggles per object or
  per layer, and a "problems" filter (unwired pins, wires with no gauge, dangling ends).

## How it fits the code

- New file `js/outline.js`, loaded after `ui.js`. It subscribes to `emit()` like the other
  panels.
- `buildOutline(doc)` returns a plain tree (`{ key, label, detail, selKey, children }`). It is
  rebuilt only when the document changes (`touch()`), and rendering just diffs the expanded state.
  Each row's `selKey` uses the existing selection keys (`c12`, `w4`, `b7:5`), so selecting is
  `selectOnly`/`toggleSel` + `emit()`.
- A "frame object" helper (`frameRect(rect)`) next to `fitView` in `interact.js` pans and zooms to a
  box; the canvas's Home key can share it.
- Expanded/collapsed state lives in `state.outline` (not in the document, so it isn't saved or
  undone).
- Size: large drawings may have thousands of rows. Render only the visible rows (a simple windowed
  list) once that becomes a problem. Plain DOM is fine to start.
- Pairs well with backlog item 3 in `code-health.md` (inspector change detection): the outliner
  needs a cheap "document changed" signal too, so it makes sense to add a document version counter
  in `touch()` for both.

## Decisions needed

1. **Where it lives.** A collapsible panel on the left, beside the part toolbar (the inspector
   stays on the right)? Or a tab that shares the inspector's side?
2. **Top-level grouping.** By kind (as above), or by connectivity (each black box with what wires
   to it, then everything else)? By kind is simpler and predictable; connectivity reads more like
   a wiring list.
3. **Wire naming.** Should wires get automatic ids (W1, W2...) shown in the outliner and usable in
   labels as a `{wireNo}` variable? This is common on aircraft wiring diagrams but is a new
   document field.
4. **Scope of the first version.** Suggested: tree, select-sync, hover, search, rename. Leave
   drag-reorder, visibility/lock and the problems filter for later.
