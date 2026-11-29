import { state, loadAutosave, reindex, emit, invalidate } from './model.js';
import { initInteraction, fitView, clampView } from './interact.js';
import { render } from './render.js';
import { initUI } from './ui.js';
import { buildExample } from './example.js';

const canvas = document.getElementById('canvas');
initInteraction(canvas, document.getElementById('inline-editor'));
state.renderer = render;
initUI();

if (!loadAutosave()) {
  buildExample();
  state.fileName = 'Example';
}
reindex();
state.dirty = false;
emit();

let fitted = false;
new ResizeObserver(() => {
  if (!canvas.clientWidth) return;
  if (!fitted) { fitted = true; fitView(); }
  clampView(); invalidate();
}).observe(canvas);
canvas.focus();

// Debug handle for poking at the app from the devtools console.
import * as model from './model.js';
window.wireable = { state, model };
