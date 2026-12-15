// The camera (REV-311): smooth pans and zooms, shared by everything that moves the view to something
// (Fit, the zoom buttons, a check, a table row, a far end). One animation at a time: a new move, a
// wheel turn or a drag takes over from it.
//
//   viewFree()                 the canvas left clear by the docked panels, the key bar and the tables,
//                              in canvas pixels: { L, T, R, B }
//   animateView(target, opts)  glide to { zoom, px, py } (opts.ms, opts.instant)
//   frameWorld(pts, opts)      frame world points (grid units) in the clear canvas:
//                                opts.maxZoom  never closer than this (default 2)
//                                opts.minZoom  never further than this (default ZMIN)
//                                opts.pad      grid units kept round them (default 3)
//                                opts.ifNeeded leave the view alone while they're all in sight at a
//                                              zoom that reads (for stepping through rows)
//                              One point (a pin) comes in to at least 1.25x, never further out.

const CAM_MS = 320;
let camAnim = null;

function viewFree() {
  const cv = state.canvas, cr = cv.getBoundingClientRect();
  let R = cr.width, B = cr.height;
  const box = (el) => (el && !el.hidden && el.offsetWidth ? el.getBoundingClientRect() : null);
  // the docked panels sit at the right: the clear canvas ends at the leftmost of them
  for (const id of ['inspector', 'checks-panel', 'notes-panel']) {
    const r = box(document.getElementById(id));
    if (r && r.left < cr.right && r.right > cr.left && r.left - cr.left > cr.width / 3) R = Math.min(R, r.left - cr.left);
  }
  // the key bar and the tables panel sit at the bottom
  for (const id of ['hud', 'tables-panel']) {
    const r = box(document.getElementById(id));
    if (r && r.top < cr.bottom && r.top > cr.top + cr.height / 3) B = Math.min(B, r.top - cr.top);
  }
  return { L: 0, T: 0, R: Math.max(120, R), B: Math.max(100, B) };
}

const camEase = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function stopCamera() { if (camAnim) { cancelAnimationFrame(camAnim.raf); camAnim = null; } }

// Glide the view to `to` ({ zoom, px, py }). The point at the clear canvas's centre travels in a
// straight line while the zoom changes evenly (in its log), so nothing swings about on the way.
function animateView(to, opts = {}) {
  stopCamera();
  const v = state.view;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (opts.instant || reduce) { Object.assign(v, to); invalidate(); emit(); if (opts.retarget) settleFrame(opts); return; }
  const f = viewFree(), cx = (f.L + f.R) / 2, cy = (f.T + f.B) / 2;
  const at = (view) => ({ x: (cx - view.px) / (view.zoom * G), y: (cy - view.py) / (view.zoom * G) });
  const a = at(v);
  let b = at(to), z1 = Math.log(to.zoom);
  const z0 = Math.log(v.zoom);
  if (!opts.retarget && Math.abs(z0 - z1) < 1e-4 && Math.hypot(v.px - to.px, v.py - to.py) < 0.5) { Object.assign(v, to); invalidate(); emit(); return; }
  const t0 = performance.now(), ms = opts.ms ?? CAM_MS;
  const step = (now) => {
    // a framing move measures the clear canvas again on every frame (REV-317): the inspector, a panel
    // or the tables that open with the same click take their room only after it started
    if (opts.retarget) { const n = opts.retarget(); if (n) { to = n; b = at(to); z1 = Math.log(to.zoom); camAnim.to = to; } }
    const t = Math.min(1, (now - t0) / ms), e = camEase(t);
    const z = Math.exp(z0 + (z1 - z0) * e), x = a.x + (b.x - a.x) * e, y = a.y + (b.y - a.y) * e;
    v.zoom = z; v.px = cx - x * z * G; v.py = cy - y * z * G;
    if (t >= 1) { Object.assign(v, to); camAnim = null; emit(); if (opts.retarget) settleFrame(opts); } else camAnim.raf = requestAnimationFrame(step);
    invalidate();
  };
  camAnim = { raf: requestAnimationFrame(step), to };
}

// Where the view would end up framing these world points, kept on the drawing as clampView keeps it.
function frameTarget(pts, opts = {}) {
  pts = pts.filter(Boolean);
  if (!pts.length) return null;
  const v = state.view, f = viewFree(), pad = opts.pad ?? 3;
  const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  const W = f.R - f.L, H = f.B - f.T, maxZ = opts.maxZoom ?? 2, minZ = opts.minZoom ?? ZMIN;
  const single = x1 - x0 < 0.5 && y1 - y0 < 0.5;
  const fit = Math.min(W / ((x1 - x0 + pad * 2) * G), H / ((y1 - y0 + pad * 2) * G));
  const zoom = clamp(single ? Math.max(v.zoom, 1.25) : fit, minZ, Math.min(ZMAX, single ? Math.max(maxZ, v.zoom) : maxZ));
  const t = { zoom, px: (f.L + f.R) / 2 - ((x0 + x1) / 2) * G * zoom, py: (f.T + f.B) / 2 - ((y0 + y1) / 2) * G * zoom };
  // keep the drawing on screen, as a hand pan would be kept
  const keep = { ...v };
  Object.assign(v, t); clampView(); Object.assign(t, { px: v.px, py: v.py }); Object.assign(v, keep);
  return { t, box: { x0, y0, x1, y1 }, fit };
}

// Once more on the next frame, for a panel that only opened as the move ended (or an instant one).
function settleFrame(opts) {
  requestAnimationFrame(() => {
    if (camAnim) return;
    const n = opts.retarget?.(), v = state.view;
    if (n && (Math.abs(n.zoom - v.zoom) > 1e-4 || Math.hypot(n.px - v.px, n.py - v.py) > 0.5)) { Object.assign(v, n); invalidate(); emit(); }
  });
}
function frameWorld(pts, opts = {}) {
  const r = frameTarget(pts, opts);
  if (!r) return;
  if (opts.ifNeeded) {
    // already in sight, and at a zoom that reads: stay put
    const v = state.view, f = viewFree(), s = v.zoom * G, m = 24, b = r.box;
    const inside = b.x0 * s + v.px >= f.L + m && b.x1 * s + v.px <= f.R - m && b.y0 * s + v.py >= f.T + m && b.y1 * s + v.py <= f.B - m;
    if (inside && v.zoom >= Math.min(0.75, r.t.zoom)) return;
  }
  const o = { ...opts, retarget: () => frameTarget(pts, opts)?.t };
  animateView(r.t, o);
}
