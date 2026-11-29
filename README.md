# Wireable

A fast, keyboard-first wiring diagram tool for the browser. Proof of concept.

## Run

```
node serve.js
```

Then open http://localhost:5173. No install step and no dependencies: just plain ES modules.

## Layout

- `js/catalog.js`: hotkey grammar. Each component is identified by the key sequence that inserts it (`S22` = DPDT switch).
- `js/symbols.js`: symbol drawings on the grid, plus the auto-sizing black box.
- `js/model.js`: document model, transforms, undo/redo, autosave.
- `js/render.js`: canvas rendering and label layout.
- `js/interact.js`: tools, hit testing, selection, inline label editor.
- `js/ui.js`: top bar, toolbar, hotkey HUD, inspector, help.
- `js/example.js`: the starter diagram shown on first launch.

Work is autosaved to the browser's localStorage. **Save** downloads a `.wireable.json` file.
