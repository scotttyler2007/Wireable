// PDF export (REV-133): Export PDF makes a real PDF file and opens it in a new tab, where it can be
// saved or printed. No libraries and no server: a small PDF writer of its own.
//  - the drawing: one Letter page, the drawing as vector paths and text (REV-387: drawn by the same
//    scene code as the canvas, through PdfCtx below), the title block as vector shapes and text;
//  - the tables: real text in Helvetica, over as many pages as they need, the column headings
//    repeated on every page, and the name, date and page number in each page's margin.
// Loads after output.js (it uses outDrawingCanvas, outName, the table data and names there).

const PDF_LETTER = { w: 612, h: 792 }; // points
const PDF_MUTED = '#6b7178', PDF_INK = '#1d2125', PDF_LINE = '#e2e2dc', PDF_RULE = '#9aa0a6', PDF_SOFT = '#c9ccc6';

// ---------- text ----------
// WinAnsi (the standard fonts' encoding) for the characters above Latin-1 that it has.
const PDF_WIN = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142,
  '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
function pdfStr(s) {
  let out = '';
  for (const ch of String(s ?? '')) {
    let c = PDF_WIN[ch] ?? ch.codePointAt(0);
    if (!PDF_WIN[ch] && (c > 255 || (c >= 127 && c < 160))) c = 63; // ?
    if (c < 32) c = 32;
    out += (c === 40 || c === 41 || c === 92 ? '\\' : '') + String.fromCharCode(c);
  }
  return `(${out})`;
}
// Characters Helvetica lacks that the standard Symbol font has (REV-391): its codes for them.
const PDF_SYMBOL = { 'Α': 0x41, 'Β': 0x42, 'Γ': 0x47, 'Δ': 0x44, 'Θ': 0x51, 'Λ': 0x4c, 'Π': 0x50, 'Σ': 0x53, 'Φ': 0x46, 'Ψ': 0x59, 'Ω': 0x57,
  'α': 0x61, 'β': 0x62, 'γ': 0x67, 'δ': 0x64, 'ε': 0x65, 'θ': 0x71, 'λ': 0x6c, 'μ': 0x6d, 'π': 0x70, 'ρ': 0x72, 'σ': 0x73, 'τ': 0x74, 'φ': 0x66, 'ω': 0x77,
  '≤': 0xa3, '≥': 0xb3, '≠': 0xb9, '≈': 0xbb, '∞': 0xa5, '√': 0xd6, '∑': 0xe5, '∆': 0x44, 'Ω': 0x57, '∂': 0xb6, '∠': 0xd0,
  '←': 0xac, '↑': 0xad, '→': 0xae, '↓': 0xaf, '↔': 0xab, '⟷': 0xab, '⟶': 0xae, '⟵': 0xac, '⇒': 0xde, '⇐': 0xdc, '⇔': 0xdb,
  '−': 0x2d }; // the minus sign (REV-435): a battery's or a probe's − mark
// Text as PDF show operators in font `font`: runs of the characters Helvetica lacks are shown in Symbol (/F5)
// where it has them, then the font is set back (REV-391).
function pdfShow(s, font, size) {
  const out = [];
  let run = '', sym = false;
  const flush = () => {
    if (!run) return;
    out.push(sym ? `/F5 ${size} Tf <${[...run].map((ch) => PDF_SYMBOL[ch].toString(16).padStart(2, '0')).join('')}> Tj /${font} ${size} Tf` : `${pdfStr(run)} Tj`);
    run = '';
  };
  for (const ch of String(s ?? '')) {
    const isSym = PDF_SYMBOL[ch] != null;
    if (isSym !== sym) { flush(); sym = isSym; }
    run += ch;
  }
  flush();
  return out.join(' ');
}
// Text widths in points, measured with Arial (Helvetica's metrics).
const pdfMeasureCtx = document.createElement('canvas').getContext('2d');
function pdfWidth(s, size, bold) {
  pdfMeasureCtx.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`;
  return pdfMeasureCtx.measureText(String(s ?? '')).width;
}
// Wrap text to a width: by words, a word longer than the line broken where it must be.
function pdfWrap(text, w, size, bold) {
  const lines = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(/ +/)) {
      const t = line ? `${line} ${word}` : word;
      if (pdfWidth(t, size, bold) <= w || !line && pdfWidth(word, size, bold) <= w) { line = t; continue; }
      if (line) lines.push(line);
      line = '';
      let rest = word;
      while (pdfWidth(rest, size, bold) > w && rest.length > 1) {
        let n = rest.length - 1;
        while (n > 1 && pdfWidth(rest.slice(0, n), size, bold) > w) n--;
        lines.push(rest.slice(0, n)); rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}
// Shorten text to a width with an ellipsis.
function pdfFit(text, w, size, bold) {
  let s = String(text ?? '');
  if (pdfWidth(s, size, bold) <= w) return s;
  while (s.length > 1 && pdfWidth(`${s}…`, size, bold) > w) s = s.slice(0, -1);
  return `${s}…`;
}

// ---------- a page ----------
// Coordinates are points from the page's top left; the writer turns them round for PDF.
class PdfPage {
  constructor(w, h) { this.w = w; this.h = h; this.ops = []; this.images = []; this.gs = new Map(); }
  // a graphics state with this opacity (fill and stroke), by name
  alpha(a) {
    const k = Math.round(a * 1000) / 1000;
    if (!this.gs.has(k)) this.gs.set(k, `GS${this.gs.size + 1}`);
    return this.gs.get(k);
  }
  rgb(hex, op) {
    const n = parseInt(String(hex).slice(1), 16);
    const f = (v) => +(v / 255).toFixed(3);
    return `${f((n >> 16) & 255)} ${f((n >> 8) & 255)} ${f(n & 255)} ${op}`;
  }
  text(x, y, s, { size = 7.5, bold = false, color = PDF_INK } = {}) {
    if (s === '' || s == null) return;
    const f = bold ? 'F2' : 'F1';
    this.ops.push(`BT ${this.rgb(color, 'rg')} /${f} ${size} Tf ${x.toFixed(2)} ${(this.h - y).toFixed(2)} Td ${pdfShow(s, f, size)} ET`);
  }
  path(d) { this.ops.push(d); }
  // a rectangle, its corners rounded by r
  rect(x, y, w, h, { fill = null, stroke = null, lw = 0.6, r = 0 } = {}) {
    const Y = this.h - y - h, k = 0.5523 * r, f = (v) => v.toFixed(2);
    let d;
    if (!r) d = `${f(x)} ${f(Y)} ${f(w)} ${f(h)} re`;
    else {
      const x1 = x + w, y1 = Y + h;
      d = `${f(x + r)} ${f(Y)} m ${f(x1 - r)} ${f(Y)} l ${f(x1 - r + k)} ${f(Y)} ${f(x1)} ${f(Y + r - k)} ${f(x1)} ${f(Y + r)} c `
        + `${f(x1)} ${f(y1 - r)} l ${f(x1)} ${f(y1 - r + k)} ${f(x1 - r + k)} ${f(y1)} ${f(x1 - r)} ${f(y1)} c `
        + `${f(x + r)} ${f(y1)} l ${f(x + r - k)} ${f(y1)} ${f(x)} ${f(y1 - r + k)} ${f(x)} ${f(y1 - r)} c `
        + `${f(x)} ${f(Y + r)} l ${f(x)} ${f(Y + r - k)} ${f(x + r - k)} ${f(Y)} ${f(x + r)} ${f(Y)} c h`;
    }
    const paint = fill && stroke ? 'B' : fill ? 'f' : 'S';
    this.ops.push(`${fill ? this.rgb(fill, 'rg') : ''} ${stroke ? `${this.rgb(stroke, 'RG')} ${+lw.toFixed(3)} w` : ''} ${d} ${paint}`);
  }
  line(x0, y0, x1, y1, color = PDF_LINE, lw = 0.6) {
    this.ops.push(`${this.rgb(color, 'RG')} ${+lw.toFixed(3)} w 1 J ${x0.toFixed(2)} ${(this.h - y0).toFixed(2)} m ${x1.toFixed(2)} ${(this.h - y1).toFixed(2)} l S`);
  }
  dot(x, y, r, color) { this.rect(x - r, y - r, r * 2, r * 2, { fill: color, r }); }
  image(img, x, y, w, h) {
    const name = `Im${this.images.length + 1}`;
    this.images.push({ name, img });
    this.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.h - y - h).toFixed(2)} cm /${name} Do Q`);
  }
}

// ---------- the scene as vectors (REV-387) ----------
// A stand-in for a canvas's 2D context that writes what is drawn on it into a PdfPage as PDF paths
// and text, so the drawing comes out as vectors from the very code that draws the canvas. Points
// are taken through the current transform as they're added (so a path keeps the transform it was
// built under, as on a canvas); the page's points run from its top left, turned round for PDF here.
const pdfProbe = document.createElement('canvas').getContext('2d');
function pdfColor(v) {
  if (typeof v !== 'string') return { rgb: [0, 0, 0], a: 1 };
  pdfProbe.fillStyle = '#000'; pdfProbe.fillStyle = v;
  const s = pdfProbe.fillStyle;
  if (s[0] === '#') { const n = parseInt(s.slice(1), 16); return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], a: 1 }; }
  const m = s.match(/[\d.]+/g) || [0, 0, 0, 1];
  return { rgb: [+m[0], +m[1], +m[2]], a: m[3] != null ? +m[3] : 1 };
}
class PdfCtx {
  constructor(page) {
    this.pg = page;
    this.st = { m: [1, 0, 0, 1, 0, 0], fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10,
      dash: [], lineDashOffset: 0, globalAlpha: 1, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', globalCompositeOperation: 'source-over' };
    this.stack = [];
    this.d = []; // the path, in page points: PDF operators
    this.cur = null; this.start = null; // the current point and the subpath's start, local
  }
  // state, as properties
  get fillStyle() { return this.st.fillStyle; } set fillStyle(v) { this.st.fillStyle = v; }
  get strokeStyle() { return this.st.strokeStyle; } set strokeStyle(v) { this.st.strokeStyle = v; }
  get lineWidth() { return this.st.lineWidth; } set lineWidth(v) { if (v > 0 && Number.isFinite(v)) this.st.lineWidth = v; }
  get lineCap() { return this.st.lineCap; } set lineCap(v) { this.st.lineCap = v; }
  get lineJoin() { return this.st.lineJoin; } set lineJoin(v) { this.st.lineJoin = v; }
  get miterLimit() { return this.st.miterLimit; } set miterLimit(v) { this.st.miterLimit = v; }
  get lineDashOffset() { return this.st.lineDashOffset; } set lineDashOffset(v) { this.st.lineDashOffset = v; }
  get globalAlpha() { return this.st.globalAlpha; } set globalAlpha(v) { if (v >= 0 && v <= 1) this.st.globalAlpha = v; }
  get font() { return this.st.font; } set font(v) { this.st.font = v; }
  get textAlign() { return this.st.textAlign; } set textAlign(v) { this.st.textAlign = v; }
  get textBaseline() { return this.st.textBaseline; } set textBaseline(v) { this.st.textBaseline = v; }
  get globalCompositeOperation() { return this.st.globalCompositeOperation; } set globalCompositeOperation(v) { this.st.globalCompositeOperation = v; }
  setLineDash(a) { this.st.dash = Array.isArray(a) ? a.slice() : []; }
  getLineDash() { return this.st.dash.slice(); }
  save() { this.stack.push({ ...this.st, m: this.st.m.slice(), dash: this.st.dash.slice() }); this.pg.ops.push('q'); }
  restore() { if (!this.stack.length) return; this.st = this.stack.pop(); this.pg.ops.push('Q'); }
  // the transform: [a b c d e f], x' = a x + c y + e, y' = b x + d y + f
  setTransform(a, b, c, d, e, f) {
    if (typeof a === 'object' && a) ({ a, b, c, d, e, f } = a);
    this.st.m = [a, b, c, d, e, f];
  }
  resetTransform() { this.st.m = [1, 0, 0, 1, 0, 0]; }
  getTransform() { const [a, b, c, d, e, f] = this.st.m; return new DOMMatrix([a, b, c, d, e, f]); }
  transform(a, b, c, d, e, f) {
    const [A, B, C, D, E, F] = this.st.m;
    this.st.m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
  }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(t) { const c = Math.cos(t), s = Math.sin(t); this.transform(c, s, -s, c, 0, 0); }
  // a local point on the page, in PDF's own (upward) coordinates. Held to within a page's size of the
  // page (REV-447): the scene's "everywhere" clips reach millions of points out, which a screen reader
  // copes with but a printer's own numbers can't hold.
  P(x, y) {
    const [a, b, c, d, e, f] = this.st.m, { w, h } = this.pg, near = (v, n) => Math.min(2 * n, Math.max(-n, v)).toFixed(3);
    return `${near(a * x + c * y + e, w)} ${near(h - (b * x + d * y + f), h)}`;
  }
  k() { const [a, b, c, d] = this.st.m; return Math.sqrt(Math.abs(a * d - b * c)) || 1; } // the transform's scale
  // the path
  beginPath() { this.d = []; this.cur = this.start = null; }
  moveTo(x, y) { this.d.push(`${this.P(x, y)} m`); this.cur = this.start = { x, y }; }
  lineTo(x, y) { if (!this.cur) { this.moveTo(x, y); return; } this.d.push(`${this.P(x, y)} l`); this.cur = { x, y }; }
  closePath() { if (this.cur) { this.d.push('h'); this.cur = this.start; } }
  bezierCurveTo(x1, y1, x2, y2, x, y) {
    if (!this.cur) this.moveTo(x1, y1);
    this.d.push(`${this.P(x1, y1)} ${this.P(x2, y2)} ${this.P(x, y)} c`); this.cur = { x, y };
  }
  quadraticCurveTo(qx, qy, x, y) {
    const p = this.cur || { x: qx, y: qy };
    this.bezierCurveTo(p.x + (2 / 3) * (qx - p.x), p.y + (2 / 3) * (qy - p.y), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
  }
  arc(x, y, r, a0, a1, ccw = false) {
    if (r < 0) return;
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = (sweep % (2 * Math.PI)) + 2 * Math.PI;
    if (ccw && sweep > 0) sweep = (sweep % (2 * Math.PI)) - 2 * Math.PI;
    if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
    const sx = x + r * Math.cos(a0), sy = y + r * Math.sin(a0);
    if (this.cur) this.lineTo(sx, sy); else this.moveTo(sx, sy);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), step = sweep / n, kk = (4 / 3) * Math.tan(step / 4);
    let t = a0;
    for (let i = 0; i < n; i++) {
      const t1 = t + step, c0 = Math.cos(t), s0 = Math.sin(t), c1 = Math.cos(t1), s1 = Math.sin(t1);
      this.bezierCurveTo(x + r * (c0 - kk * s0), y + r * (s0 + kk * c0), x + r * (c1 + kk * s1), y + r * (s1 - kk * c1), x + r * c1, y + r * s1);
      t = t1;
    }
  }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw) {
    const m = this.st.m.slice();
    this.translate(x, y); this.rotate(rot); this.scale(rx, ry);
    const cur = this.cur; this.cur = cur ? { x: 0, y: 0 } : null; // (its line in goes to the arc's start)
    this.arc(0, 0, 1, a0, a1, ccw);
    this.st.m = m; this.cur = null;
  }
  arcTo(x1, y1, x2, y2, r) {
    const p = this.cur;
    if (!p) { this.moveTo(x1, y1); return; }
    const v1 = { x: p.x - x1, y: p.y - y1 }, v2 = { x: x2 - x1, y: y2 - y1 };
    const l1 = Math.hypot(v1.x, v1.y), l2 = Math.hypot(v2.x, v2.y);
    const cross = v1.x * v2.y - v1.y * v2.x;
    if (!r || !l1 || !l2 || Math.abs(cross) < 1e-9) { this.lineTo(x1, y1); return; }
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (l1 * l2)))), t = r / Math.tan(ang / 2);
    const s = { x: x1 + (v1.x / l1) * t, y: y1 + (v1.y / l1) * t }, e = { x: x1 + (v2.x / l2) * t, y: y1 + (v2.y / l2) * t };
    // the circle's centre, off the corner along the bisector
    const bx = v1.x / l1 + v2.x / l2, by = v1.y / l1 + v2.y / l2, bl = Math.hypot(bx, by), dc = r / Math.sin(ang / 2);
    const cx = x1 + (bx / bl) * dc, cy = y1 + (by / bl) * dc;
    this.lineTo(s.x, s.y);
    this.arc(cx, cy, r, Math.atan2(s.y - cy, s.x - cx), Math.atan2(e.y - cy, e.x - cx), cross > 0);
  }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  roundRect(x, y, w, h, r = 0) {
    let rr = Array.isArray(r) ? (typeof r[0] === 'object' ? r[0].x : r[0]) ?? 0 : typeof r === 'object' ? r.x : r;
    if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    rr = Math.max(0, Math.min(rr || 0, w / 2, h / 2));
    if (!rr) { this.rect(x, y, w, h); return; }
    this.moveTo(x + rr, y);
    this.arcTo(x + w, y, x + w, y + h, rr); this.arcTo(x + w, y + h, x, y + h, rr);
    this.arcTo(x, y + h, x, y, rr); this.arcTo(x, y, x + w, y, rr);
    this.closePath();
  }
  // painting
  paint(kind, style, a) {
    const c = pdfColor(style), al = c.a * this.st.globalAlpha * (a ?? 1);
    if (al <= 0) return null;
    const col = c.rgb.map((v) => (v / 255).toFixed(3)).join(' ');
    return `${al < 1 ? `/${this.pg.alpha(al)} gs ` : ''}${col} ${kind}`;
  }
  strokeState() {
    const k = this.k(), caps = { butt: 0, round: 1, square: 2 }, joins = { miter: 0, round: 1, bevel: 2 };
    // the dash's start as the same place within its first repeat: PDF wants it 0 or more (REV-447)
    const D = this.st.dash, len = D.reduce((n, v) => n + v, 0) * (D.length % 2 ? 2 : 1), at = len ? ((this.st.lineDashOffset % len) + len) % len : 0;
    const dash = D.length ? `[${D.map((v) => (v * k).toFixed(3)).join(' ')}] ${(at * k).toFixed(3)} d` : '[] 0 d';
    return `${(this.st.lineWidth * k).toFixed(3)} w ${caps[this.st.lineCap] ?? 0} J ${joins[this.st.lineJoin] ?? 0} j ${this.st.miterLimit} M ${dash}`;
  }
  fill(rule) {
    if (!this.d.length) return;
    const p = this.paint('rg', this.st.fillStyle);
    if (p) this.pg.ops.push(`q ${p} ${this.d.join(' ')} ${rule === 'evenodd' ? 'f*' : 'f'} Q`);
  }
  stroke() {
    if (!this.d.length) return;
    const p = this.paint('RG', this.st.strokeStyle);
    if (p) this.pg.ops.push(`q ${p} ${this.strokeState()} ${this.d.join(' ')} S Q`);
  }
  clip(rule) {
    if (!this.d.length) return;
    this.pg.ops.push(`${this.d.join(' ')} ${rule === 'evenodd' ? 'W*' : 'W'} n`);
  }
  fillRect(x, y, w, h) { const d = this.d, c = this.cur, s = this.start; this.beginPath(); this.rect(x, y, w, h); this.fill(); this.d = d; this.cur = c; this.start = s; }
  strokeRect(x, y, w, h) { const d = this.d, c = this.cur, s = this.start; this.beginPath(); this.rect(x, y, w, h); this.stroke(); this.d = d; this.cur = c; this.start = s; }
  clearRect(x, y, w, h) { const f = this.st.fillStyle, a = this.st.globalAlpha; this.st.fillStyle = '#fff'; this.st.globalAlpha = 1; this.fillRect(x, y, w, h); this.st.fillStyle = f; this.st.globalAlpha = a; }
  drawImage() { /* (only the screen's highlight layer, which a page doesn't have) */ }
  // text, in Helvetica: the font's size, weight and slant from the canvas font
  fontOf() {
    const f = this.st.font, size = parseFloat((f.match(/([\d.]+)px/) || [0, 10])[1]);
    const w = (f.match(/\b(bold|bolder|[5-9]00)\b/) || [])[1];
    const bold = !!w && w !== '500', italic = /\b(italic|oblique)\b/.test(f);
    return { size, bold, italic, name: bold ? (italic ? 'F4' : 'F2') : italic ? 'F3' : 'F1' };
  }
  measureText(s) { pdfProbe.font = this.st.font; return pdfProbe.measureText(s); }
  text(s, x, y, mode) {
    s = String(s ?? '');
    if (!s.trim()) return;
    const ft = this.fontOf(), w = pdfWidth(s, ft.size, ft.bold);
    const al = this.st.textAlign, dx = al === 'center' ? -w / 2 : al === 'right' || al === 'end' ? -w : 0;
    const bl = this.st.textBaseline;
    const dy = bl === 'middle' ? 0.3465 * ft.size : bl === 'top' ? 0.905 * ft.size : bl === 'hanging' ? 0.8 * ft.size : bl === 'bottom' || bl === 'ideographic' ? -0.212 * ft.size : 0;
    const [a, b, c, d, e, f] = this.st.m, ox = x + dx, oy = y + dy;
    const E = a * ox + c * oy + e, F = b * ox + d * oy + f;
    const tm = [a, -b, -c, d, E, this.pg.h - F].map((v) => v.toFixed(4)).join(' ');
    const p = mode === 1 ? `${this.paint('RG', this.st.strokeStyle)} ${this.strokeState()}` : this.paint('rg', this.st.fillStyle);
    if (!p || p.startsWith('null')) return;
    const sz = ft.size.toFixed(3);
    this.pg.ops.push(`q ${p} BT /${ft.name} ${sz} Tf ${mode} Tr ${tm} Tm ${pdfShow(s, ft.name, sz)} ET Q`);
  }
  fillText(s, x, y) { this.text(s, x, y, 0); }
  strokeText(s, x, y) { this.text(s, x, y, 1); }
}

// ---------- the file ----------
async function pdfDeflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
// A canvas as an image the PDF can hold: its RGB pixels, deflated.
async function pdfCanvasImage(cv) {
  const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const rgb = new Uint8Array(cv.width * cv.height * 3);
  for (let i = 0, j = 0; i < px.length; i += 4) { rgb[j++] = px[i]; rgb[j++] = px[i + 1]; rgb[j++] = px[i + 2]; }
  return { w: cv.width, h: cv.height, data: await pdfDeflate(rgb) };
}
// REV-402: a printer's own PDF reader can drop a page whose commands run on very long lines, so
// a content stream breaks its lines before 200 characters, at a space outside any (text) or <hex>,
// and a long (text) breaks with a backslash at the line's end, which PDF reads as no character.
function pdfShortLines(s, max = 200) {
  let out = '', col = 0, depth = 0, hex = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (depth && col >= max) { out += '\\\n'; col = 0; }
    if (depth) { if (ch === '\\') { out += ch + s[++i]; col += 2; continue; } if (ch === '(') depth++; else if (ch === ')') depth--; }
    else if (hex) { if (ch === '>') hex = false; }
    else if (ch === '(') depth = 1;
    else if (ch === '<' && s[i + 1] !== '<') hex = true;
    else if (ch === ' ' && col >= max - 20) { out += '\n'; col = 0; continue; }
    if (ch === '\n') col = 0; else col++;
    out += ch;
  }
  return out;
}
const pdfBytes = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
async function pdfBuild(pages, title) {
  const parts = [], offsets = [];
  let size = 0;
  const put = (x) => { const b = typeof x === 'string' ? pdfBytes(x) : x; parts.push(b); size += b.length; };
  const objs = []; // [string | (Uint8Array header, stream bytes)]
  const add = (o) => { objs.push(o); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  const f4 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>');
  const f5 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>');
  const info = add(`<< /Title ${pdfStr(title)} /Producer (Wireable) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>`);
  const kids = [];
  for (const pg of pages) {
    const xo = [];
    for (const im of pg.images) {
      const id = add({ head: `<< /Type /XObject /Subtype /Image /Width ${im.img.w} /Height ${im.img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${im.img.data.length} >>`, data: im.img.data });
      xo.push(`/${im.name} ${id} 0 R`);
    }
    const gs = [...pg.gs].map(([a, name]) => `/${name} ${add(`<< /Type /ExtGState /ca ${+(+a).toFixed(3)} /CA ${+(+a).toFixed(3)} >>`)} 0 R`);
    const content = await pdfDeflate(pdfBytes(pdfShortLines(pg.ops.join('\n'))));
    const cid = add({ head: `<< /Length ${content.length} /Filter /FlateDecode >>`, data: content });
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${pg.w} ${pg.h}] /Contents ${cid} 0 R /Resources << /ProcSet [/PDF /Text${xo.length ? ' /ImageC' : ''}] /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R /F4 ${f4} 0 R /F5 ${f5} 0 R >>${xo.length ? ` /XObject << ${xo.join(' ')} >>` : ''}${gs.length ? ` /ExtGState << ${gs.join(' ')} >>` : ''} >> >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  objs.forEach((o, i) => {
    offsets.push(size);
    if (typeof o === 'string') put(`${i + 1} 0 obj\n${o}\nendobj\n`);
    else { put(`${i + 1} 0 obj\n${o.head}\nstream\n`); put(o.data); put('\nendstream\nendobj\n'); }
  });
  const xref = size;
  put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// ---------- the drawing ----------
async function pdfDrawingPages(orient) {
  const b = printBounds();
  const wide = b ? (b.x1 - b.x0) >= (b.y1 - b.y0) * 0.9 : true;
  const land = orient === 'landscape' || (orient === 'auto' && wide);
  const pg = new PdfPage(land ? PDF_LETTER.h : PDF_LETTER.w, land ? PDF_LETTER.w : PDF_LETTER.h);
  const m = SHEET_MARGIN * 72, tb = TITLE_H * 72, gap = 7;
  const aw = pg.w - m * 2, ah = pg.h - m * 2 - tb - gap;
  // the drawing, fitted inside its frame
  pg.rect(m, m, aw, ah, { stroke: PDF_SOFT, lw: 0.75, r: 7 });
  if (b) {
    // REV-387: the scene drawn straight onto the page as vectors, fitted inside the frame
    const pad = 1.5, w = (b.x1 - b.x0 + pad * 2) * G, h = (b.y1 - b.y0 + pad * 2) * G;
    const s = Math.min((aw - 12) / w, (ah - 12) / h, 8 * 72 / DRAW_DPI);
    const ox = m + (aw - w * s) / 2, oy = m + (ah - h * s) / 2;
    const ctx = new PdfCtx(pg);
    pg.path(`q ${m.toFixed(2)} ${(pg.h - m - ah).toFixed(2)} ${aw.toFixed(2)} ${ah.toFixed(2)} re W n`);
    ctx.setTransform(s, 0, 0, s, ox - (b.x0 - pad) * G * s, oy - (b.y0 - pad) * G * s);
    drawScene(ctx, { export: true });
    pg.path('Q');
  } else pg.text(m + aw / 2 - 40, m + ah / 2, 'Nothing drawn yet.', { size: 10, color: PDF_MUTED });
  // the title block: the same cells as on paper
  const ty = m + ah + gap, subj = panelSubject(), rev = masterDoc().rev;
  // the last cell is the app's icon alone (REV-392), as big as the cell's height allows less a
  // little padding, centered in the cell (REV-393); `icon` marks it
  const ICON = tb - 14;
  const cells = [['Drawing', outName(), true], ['View', subj.name], rev ? ['Revision', rev] : null, ['Date', outDate()], ['Sheet', '1 of 1'], ['Made with', '', false, true]].filter(Boolean);
  const pad = 9, widths = cells.map(([k, v, grow, icon]) => grow ? 0 : icon ? ICON + 14 : Math.max(pdfWidth(k.toUpperCase(), 5, false), pdfWidth(v, 7.5, true)) + pad * 2);
  const growW = aw - widths.reduce((a, x) => a + x, 0);
  pg.rect(m, ty, aw, tb, { stroke: PDF_RULE, lw: 0.75, r: 7 });
  let x = m;
  cells.forEach(([k, v, grow, icon], i) => {
    const w = grow ? Math.max(growW, 60) : widths[i];
    if (i) pg.line(x, ty, x, ty + tb, PDF_SOFT, 0.75);
    const big = grow ? 10 : 7.5;
    if (icon) pdfAppIcon(pg, x + (w - ICON) / 2, ty + (tb - ICON) / 2, ICON);
    else pg.text(x + pad, ty + tb / 2 - 3, k.toUpperCase(), { size: 5, color: PDF_MUTED });
    if (!icon) pg.text(x + pad, ty + tb / 2 + big * 0.85, pdfFit(v, w - pad * 2, big, true), { size: big, bold: true, color: PDF_INK });
    x += w;
  });
  return [pg];
}

// Wireable's icon (icons/favicon.svg) as vectors, `s` points square, its top left at x, y (REV-392).
function pdfAppIcon(pg, x, y, s) {
  const c = new PdfCtx(pg), k = s / 24;
  c.setTransform(k, 0, 0, k, x, y);
  c.fillStyle = '#2563eb'; c.beginPath(); c.roundRect(0, 0, 24, 24, 5.5); c.fill();
  c.translate(12, 12); c.scale(0.78, 0.78); c.translate(-12, -12);
  c.strokeStyle = '#ffffff'; c.lineWidth = 2.2; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.arc(5, 6, 2.2, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.arc(19, 18, 2.2, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.moveTo(7.2, 6); c.lineTo(12, 6); c.lineTo(12, 18); c.lineTo(16.8, 18); c.stroke();
}

// ---------- tables ----------
// Lay out a table over pages. cols: [{ title, group?, bold? }]; rows: { cells: [text | [lines]],
// muted? } or { band: 'L'|'K'|'G'|'S', name, meta, color } or { pageBreak: true }.
function pdfTablePages({ title, sub, foot, cols, groups, rows, land }) {
  const W = land ? PDF_LETTER.h : PDF_LETTER.w, H = land ? PDF_LETTER.w : PDF_LETTER.h;
  const mx = 29, top = 29, bottom = H - 40, avail = W - mx * 2;
  const fs = 7, lh = 8.6, padX = 3.5, padY = 2.4;
  // column widths: what each column's longest line needs, shared out to fit the page
  const need = cols.map((c, i) => {
    let w = pdfWidth(c.title.toUpperCase(), 5.6, true);
    for (const r of rows) if (r.cells) for (const l of [].concat(r.cells[i] ?? '')) w = Math.max(w, Math.min(pdfWidth(l, fs, c.bold), 170));
    return w + padX * 2;
  });
  let widths = need.slice();
  const total = need.reduce((a, x) => a + x, 0);
  if (total > avail) {
    const floor = need.map((n) => Math.min(n, 34));
    const spare = avail - floor.reduce((a, x) => a + x, 0), over = need.map((n, i) => n - floor[i]), overT = over.reduce((a, x) => a + x, 0);
    widths = floor.map((f, i) => f + (overT ? over[i] * spare / overT : 0));
  } else widths = need.map((n) => n * avail / total);
  const xs = widths.reduce((a, w, i) => (a.push(a[i] + w), a), [mx]);
  const pages = [];
  let pg = null, y = 0;
  let titles = cols.map((c) => c.title); // a heads row (REV-281) retitles the columns from there on
  const titleRow = () => {
    titles.forEach((t, i) => pg.text(xs[i] + padX, y + 7, pdfFit(t.toUpperCase(), widths[i] - padX * 2, 5.6, true), { size: 5.6, bold: true, color: PDF_MUTED }));
    y += 10;
  };
  const header = () => {
    if (groups) {
      for (const g of groups) pg.text(xs[g.from] + padX, y + 7, g.title, { size: 7, bold: true });
      y += 10;
    }
    titleRow();
    pg.line(mx, y, mx + avail, y, PDF_RULE, 1);
    for (const g of groups || []) if (g.from) pg.line(xs[g.from], y - 20, xs[g.from], y, PDF_SOFT, 0.8);
  };
  const bandH = (b) => (b === 'L' ? 16 : b === 'K' ? 13 : 12);
  const drawBand = (r, name = r.name) => {
    const h = bandH(r.band);
    y += r.band === 'L' ? 4 : r.band === 'K' ? 3 : 1;
    const size = r.band === 'L' ? 9 : r.band === 'K' ? 7.8 : 7.2, ind = r.band === 'G' ? 10 : r.band === 'S' ? 20 : 5;
    if (r.band === 'L') pg.rect(mx, y, avail, h, { fill: PDF_INK, r: 4 });
    if (r.band === 'K') pg.rect(mx, y, avail, h, { fill: '#e9f0ff', r: 4 });
    if (r.band === 'G') { pg.dot(mx + ind - 4, y + h / 2, 2.4, r.color || PDF_SOFT); pg.line(mx, y + h, mx + avail, y + h, PDF_SOFT, 0.7); }
    if (r.band === 'S') pg.rect(mx + ind - 6, y + 2.5, 2.2, h - 5, { fill: r.color || PDF_SOFT, r: 1 });
    const base = y + h / 2 + size * 0.35, nameW = pdfWidth(name, size, true);
    pg.text(mx + ind, base, name, { size, bold: true, color: r.band === 'L' ? '#ffffff' : PDF_INK });
    if (r.meta) pg.text(mx + ind + nameW + 7, base, pdfFit(r.meta, avail - ind - nameW - 14, 6.3), { size: 6.3, color: r.band === 'L' ? PDF_SOFT : PDF_MUTED });
    y += h;
  };
  // the headings a page carries on from (REV-232): the LRU, connector, group and sub-group last
  // begun. A page that a table runs onto repeats the ones above what starts it, marked continued.
  const LEVELS = ['L', 'K', 'G', 'S'], within = {};
  let fresh = true; // nothing drawn under the column headings on this page yet
  let showing = null; // the LRUs on the page being drawn (REV-244)
  const newPage = (carry = null) => {
    pg = new PdfPage(W, H); pages.push(pg); y = top; fresh = true;
    if (pages.length === 1) {
      pg.text(mx, y + 12, title, { size: 13, bold: true }); y += 18;
      pg.text(mx, y + 8, sub, { size: 8, color: PDF_MUTED }); y += 16;
    }
    if (showing) {
      const lead = 'Showing: ', lw = pdfWidth(lead, 8, true);
      pg.text(mx, y + 9, lead, { size: 8, bold: true });
      pg.text(mx + lw, y + 9, pdfFit(showing.join(', '), avail - lw, 8), { size: 8 });
      y += SHOW_H;
    }
    header();
    if (carry == null) return;
    for (const b of carry === 'row' ? LEVELS : LEVELS.slice(0, LEVELS.indexOf(carry))) if (within[b]) drawBand(within[b], `${within[b].name} (continued)`);
  };
  // ---- page plan (REV-244) ----
  // With LRU sections (the pin table), each LRU's height is measured first. The primary LRU comes
  // first, then LRUs taller than a page, then the rest. A tall LRU starts a page of its own and runs
  // on; a short one is never split: it goes whole onto the first page of short LRUs with room left.
  // A page holds whole LRUs only, or a part of one tall LRU, never both.
  const linesOf = (cells) => cells.map((c, i) => [].concat(c ?? '').flatMap((t) => pdfWrap(t, widths[i] - padX * 2, fs, cols[i].bold)));
  const rowH = (r) => (r.heads ? 16 : r.band ? bandH(r.band) + (r.band === 'L' ? 4 : r.band === 'K' ? 3 : 1) : Math.max(...linesOf(r.full || r.cells).map((l) => l.length)) * lh + padY * 2);
  const SHOW_H = 14, headH = (groups ? 10 : 0) + 10, FIRST_H = 34;
  const capOf = (i) => bottom - top - SHOW_H - headH - (i === 0 ? FIRST_H : 0) - 2;
  const secs = [];
  for (const r of rows) {
    if (r.section != null) { secs.push({ name: r.section, primary: r.primary, rows: [], h: 0 }); continue; }
    if (!secs.length) secs.push({ name: null, rows: [], h: 0 });
    const s = secs[secs.length - 1]; s.rows.push(r); s.h += rowH(r);
  }
  const named = secs.some((s) => s.name != null);
  const plan = []; // each: { secs, tall }
  if (named) {
    const prim = secs.filter((s) => s.primary), rest = secs.filter((s) => !s.primary);
    const tall = rest.filter((s) => s.h > capOf(1)), short = rest.filter((s) => s.h <= capOf(1));
    for (const s of prim) plan.push({ secs: [s], tall: true });
    for (const s of tall) plan.push({ secs: [s], tall: true });
    const open = []; // pages of short LRUs, with room left
    for (const s of short) {
      let p = open.find((q) => q.left >= s.h);
      if (!p) { p = { secs: [], tall: false, left: capOf(plan.length) }; plan.push(p); open.push(p); }
      p.secs.push(s); p.left -= s.h;
    }
  } else plan.push({ secs, tall: true });
  let any = false;
  const flat = [];
  plan.forEach((p, i) => { flat.push({ pagePlan: p, first: i === 0 }); for (const s of p.secs) { flat.push({ secStart: true }); flat.push(...s.rows); } });
  for (let r of flat) {
    if (r.pagePlan) { showing = named ? r.pagePlan.secs.map((s) => s.name) : null; newPage(); LEVELS.forEach((b) => delete within[b]); continue; }
    if (r.secStart) { LEVELS.forEach((b) => delete within[b]); continue; }
    if (r.heads) {
      titles = r.heads;
      if (y + 16 + lh + padY * 2 > bottom) { newPage('row'); continue; } // the new page's headings say it
      y += 6; titleRow();
      pg.line(mx, y, mx + avail, y, PDF_RULE, 1);
      fresh = true;
      continue;
    }
    if (r.band) {
      const h = bandH(r.band);
      if (y + h + (r.band === 'L' ? 4 : 2) + lh > bottom) newPage(r.band);
      drawBand(r);
      within[r.band] = r;
      LEVELS.slice(LEVELS.indexOf(r.band) + 1).forEach((b) => delete within[b]);
      any = true; fresh = false;
      continue;
    }
    let lines = linesOf(r.cells), h = Math.max(...lines.map((l) => l.length)) * lh + padY * 2;
    if (y + h > bottom) newPage('row');
    // a run carried onto a new page shows its value again on the page's first row (REV-232)
    if (fresh && r.full && r.runs?.some(Boolean)) {
      r = { ...r, cells: r.cells.map((c, i) => (r.runs[i] ? r.full[i] : c)), runs: r.runs.map(() => '') };
      lines = linesOf(r.cells); h = Math.max(...lines.map((l) => l.length)) * lh + padY * 2;
    }
    fresh = false;
    lines.forEach((ls, i) => ls.forEach((l, k) => pg.text(xs[i] + padX, y + padY + k * lh + fs * 0.85, l,
      { size: fs, bold: cols[i].bold, color: r.muted || r.mutedCols?.includes(i) ? PDF_MUTED : PDF_INK })));
    // a run's repeats (REV-166): a line down the cell, ending in an arrow head on the run's last row
    (r.runs || []).forEach((m, i) => {
      if (!m) return;
      const x = xs[i] + padX + 3, y1 = m === 'end' ? y + h - padY : y + h;
      pg.line(x, y, x, y1, PDF_MUTED, 0.7);
      if (m === 'end') { pg.line(x - 2.2, y1 - 3, x, y1, PDF_MUTED, 0.7); pg.line(x + 2.2, y1 - 3, x, y1, PDF_MUTED, 0.7); }
    });
    y += h;
    pg.line(mx, y, mx + avail, y, PDF_LINE, 0.5);
    for (const g of groups || []) if (g.from) pg.line(xs[g.from], y - h, xs[g.from], y, PDF_SOFT, 0.8);
    any = true;
  }
  if (!any) pg.text(mx + padX, y + 14, r0Empty(rows), { size: 8, color: PDF_MUTED });
  // each page's margin: what it is, the date, the page number
  pages.forEach((p, i) => {
    p.text(mx, H - 22, pdfFit(foot, avail * 0.6, 6.5), { size: 6.5, color: PDF_MUTED });
    const d = outDate();
    p.text(W / 2 - pdfWidth(d, 6.5) / 2, H - 22, d, { size: 6.5, color: PDF_MUTED });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.text(W - mx - pdfWidth(n, 6.5), H - 22, n, { size: 6.5, color: PDF_MUTED });
  });
  return pages;
}
const r0Empty = (rows) => rows.empty || 'Nothing to list.';

function pdfPinRows(data) {
  const rows = [];
  rows.empty = 'No LRUs in this view.';
  const pinRow = (r) => ({
    muted: /^(unused|nc|reserved)$/.test(r.p.state || ''),
    cells: [r.num, r.fn.built ? [r.fn.built, `ref: ${r.fn.ref || '—'}`] : r.fn.ref, r.dir, r.sig, ...(tp.unconnected ? [tpStateText(r)] : []), r.notes,
      r.wires.length ? r.wires.map((w) => tpWireText(w) || 'wire') : r.used ? 'pin to pin' : '', r.far.map((f) => f.text)],
  });
  data.forEach((L) => {
    rows.push({ section: L.name, primary: !!L.c.primary }); // REV-244: pages are planned per LRU
    const sub = [L.model && L.model !== L.name ? L.model : '', L.c.unitPn ? `P/N ${L.c.unitPn}` : '', L.c.modLevel || '', tpPlural(L.conns.filter((k) => k.g).length, 'connector'), `${L.used} of ${tpPlural(L.count, 'pin')} used`].filter(Boolean).join(' · ');
    rows.push({ band: 'L', name: L.name, meta: sub });
    for (const K of L.conns) {
      const g = K.g, t = g && connType(g.type);
      const meta = g ? [t ? t.name : g.type, g.gender && optName(CONN_GENDERS, g.gender), g.contacts ? `${g.contacts} contacts` : '', g.plug && `mating plug ${g.plug}`, g.backshell && `backshell ${g.backshell}`] : [];
      meta.push(`${K.used} of ${K.count} used`);
      rows.push({ band: 'K', name: K.name, meta: meta.filter(Boolean).join(' · ') });
      for (const it of K.items) {
        if (it.row) { rows.push(pinRow(it.row)); continue; }
        const G = it.G, hex = groupColorHex(G.g.color);
        rows.push({ band: 'G', name: G.g.name || 'Group', meta: `${tpPlural(G.count, 'pin')}`, color: hex });
        for (const gi of G.items) {
          if (gi.row) { rows.push(pinRow(gi.row)); continue; }
          rows.push({ band: 'S', name: gi.S.s.name || 'Sub-group', meta: tpPlural(gi.S.rows.length, 'pin'), color: hex });
          for (const r of gi.S.rows) rows.push(pinRow(r));
        }
      }
    }
  });
  return rows;
}
function pdfWireRows(data) {
  const runs = tableRuns(data); // REV-166: a run's repeats drawn as a line and a down arrow
  // each type after the first starts with its own headings (REV-281)
  // the far part's type after its name in the To cell (REV-412)
  const cellsOf = (r) => wireCells(r).map((v, k) => (k === 4 && v && r.toType ? `${v} · ${r.toType}` : v));
  const rows = data.flatMap((r, i) => [...(i > 0 && r.sec !== data[i - 1].sec ? [{ heads: wireHeads(r.type) }] : []), {
    mutedCols: [r.from.splice ? 3 : -1, r.to.splice ? 7 : -1],
    runs: runs[i],
    full: cellsOf(r),
    cells: cellsOf(r).map((v, k) => (runs[i][k] ? '' : v)),
  }]);
  rows.empty = tp.lruOnly ? 'No connections from LRUs in this view.' : 'No connections in this view.';
  return rows;
}
function pdfTableDoc(kind, orient) {
  const subj = panelSubject(), title = TABLE_TITLES[kind];
  const land = orient !== 'portrait';
  let cols, groups = null, rows, count;
  if (kind === 'pins') {
    const data = pinTableData(subj);
    cols = pinColsShown().map((t, i) => ({ title: t, bold: i === 0 }));
    rows = pdfPinRows(data);
    count = tpPlural(data.length, 'LRU');
  } else {
    const data = wireTableData(subj);
    cols = wireHeads(data[0]?.type).map((t, i) => ({ title: t, bold: i === 2 || i === 6 || i === 8 }));
    groups = [{ title: 'From', from: 0 }, { title: 'To', from: 4 }, { title: 'Wire', from: 8 }];
    rows = pdfWireRows(data);
    count = tpPlural(data.length, 'connection');
  }
  return pdfTablePages({ title, sub: `${outName()} · ${subj.name} · ${count} · ${outDate()}`, foot: `${outName()} · ${subj.name} · ${title}`, cols, groups, rows, land });
}

// ---------- export ----------
// Opens a tab at once (a tab opened later, after the PDF is made, would be blocked as a pop-up),
// then shows the PDF in it. Without a tab, the PDF is downloaded instead.
async function exportPdf(what = outState.what, orient = outState.orient) {
  closeEditor();
  const subj = panelSubject();
  const name = `${outFileBase(subj)} - ${what === 'drawing' ? 'drawing' : TABLE_TITLES[what].toLowerCase()}`;
  const win = window.open('', '_blank');
  if (win) { try { win.document.title = name; win.document.body.style.font = '14px system-ui, sans-serif'; win.document.body.textContent = 'Making the PDF…'; } catch { /* not ours to write */ } }
  try {
    const pages = what === 'drawing' ? await pdfDrawingPages(orient) : pdfTableDoc(what, orient);
    const blob = await pdfBuild(pages, name);
    if (win && !win.closed) {
      const url = URL.createObjectURL(blob);
      win.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    } else downloadBlob(`${name}.pdf`, blob);
  } catch (err) {
    console.error('pdf', err);
    win?.close();
    if (typeof notify === 'function') notify('The PDF could not be made.');
  }
}
