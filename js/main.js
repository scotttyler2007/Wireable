// Entry point. Loaded last; every other script has already defined its globals.
const canvas = document.getElementById('canvas');
initInteraction(canvas, document.getElementById('inline-editor'));
state.renderer = render;
initUI();
initNotes();
initTemplates();
initProjects();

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
  if (!fitted) { fitted = true; fitView({ instant: true }); }
  clampView(); invalidate();
}).observe(canvas);
canvas.focus();

