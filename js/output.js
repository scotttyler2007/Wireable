// Output (design 6.4, LRU-56 to 58): the drawing or a table on Letter (8.5 × 11 in) as a PDF file
// opened in a new tab (js/pdf.js, no libraries, no server), to save, share or print from there, and
// each table as CSV (Excel opens it). The app's own print is gone (REV-233): the PDF is what's printed.
// The drawing is fitted to one page with a small title block (drawing name, view, date, sheet);
// tables run over as many pages as they need, with their column headings repeated and the name,
// date and page number in each page's margin.
// Loads after panels.js (it uses the table data built there) and starts itself.

const outState = { what: 'drawing', orient: 'auto' };
const OUT_WHAT = [['drawing', 'Drawing'], ['pins', 'Pin table'], ['wires', 'Interconnect table']];
const OUT_ORIENT = [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']];
// The margins used for a drawing's page (js/pdf.js).
const SHEET_MARGIN = 0.35, TITLE_H = 0.62, DRAW_DPI = 220;

// The world area the drawing's page shows: what the open tab draws. In a view (js/views.js)
// state.doc is the view's own drawing, so that's the view's subject in its own arrangement (a
// connector face view's faces included), and the title block names the view (panelSubject).
function printBounds() { return contentBounds(); }

const outName = () => (typeof prj !== 'undefined' && prj.current?.name) || state.fileName || 'Untitled';
const outFileName = () => outName().replace(/[\\/:*?"<>|]+/g, '_');
// An exported file's name (REV-175): the master's is the project's (or file's) name, a view's is
// the view's own name.
const outFileBase = (subj = panelSubject()) => (subj.kind === 'view' ? String(subj.name || 'View').replace(/[\\/:*?"<>|]+/g, '_') : outFileName());
const outDate = () => new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

// ---------- the drawing ----------
// The drawing rendered for paper, as a canvas: no selection or editing marks, sized for `wIn` × `hIn`
// inches (the PDF export takes its pixels, js/pdf.js).
function outDrawingCanvas(wIn, hIn) {
  const b = printBounds();
  if (!b) return null;
  const pad = 1.5;
  const w = (b.x1 - b.x0 + pad * 2) * G, h = (b.y1 - b.y0 + pad * 2) * G;
  const scale = Math.min((wIn * DRAW_DPI) / w, (hIn * DRAW_DPI) / h, 8);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(w * scale)); cv.height = Math.max(1, Math.ceil(h * scale));
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, -(b.x0 - pad) * G * scale, -(b.y0 - pad) * G * scale);
  drawScene(ctx, { export: true });
  return { cv, aspect: w / h };
}
// ---------- tables ----------
const TABLE_TITLES = { pins: 'Pin table', wires: 'Interconnect table' };
// ---------- CSV (LRU-58) ----------
// Text a spreadsheet won't read as a formula, quoted where needed.
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvLines = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
function pinTableCsv(data = pinTableData()) {
  const rows = [['LRU', 'Model', 'Connector', 'Connector type', 'Gender', 'Contacts', 'Mating plug', 'Backshell', 'Group', 'Sub-group',
    'Pin', 'Function', 'As-built function', 'Direction', 'Signal type', ...(tp.unconnected ? ['State'] : []), 'Required', 'Notes', 'Voltage', 'Current', 'Recommended gauge',
    'Wire', 'Wire gauge', 'Wire color', 'Cable, shield, pair', 'Far end']];
  for (const L of data) for (const K of L.conns) {
    const g = K.g || {};
    const add = (r, grp, sub) => rows.push([L.name, L.model, K.g ? K.name : '', g.type ? connType(g.type)?.name || g.type : '', g.gender ? optName(CONN_GENDERS, g.gender) : '',
      g.contacts || '', g.plug || '', g.backshell || '', grp?.name || '', sub?.name || '', r.num, r.fn.ref, r.fn.built, r.dir, r.sig, ...(tp.unconnected ? [r.used ? '' : r.state] : []), r.req ? 'yes' : '', r.notes,
      r.volt, r.amp, r.gauge, r.wires.map((w) => w.num).join('; '), r.wires.map((w) => w.gauge).join('; '), r.wires.map((w) => w.color).join('; '),
      r.wires.map((w) => w.extra).filter(Boolean).join('; '), r.far.map((f) => f.text).join('; ')]);
    // in the box's drawn order, as the table shows them (REV-20)
    for (const it of K.items) {
      if (it.row) { add(it.row, null, null); continue; }
      for (const gi of it.G.items) {
        if (gi.row) add(gi.row, it.G.g, null);
        else for (const r of gi.S.rows) add(r, it.G.g, gi.S.s);
      }
    }
  }
  return csvLines(rows);
}
function wireTableCsv(data = wireTableData()) {
  const rows = [['From type', 'From LRU or part', 'From connector', 'From pin', 'From function', 'To type', 'To LRU or part', 'To connector', 'To pin', 'To function', 'Wire', 'Gauge', 'Color', 'Cable, shield, pair']];
  for (const r of data) rows.push([r.type, r.from.lru, r.from.conn, r.from.pin, r.from.fn, r.toType, r.to.lru, r.to.conn, r.to.pin, r.to.fn, r.wire.num, r.wire.gauge, r.wire.color, r.wire.extra]);
  return csvLines(rows);
}
function exportTableCsv(kind) {
  const subj = panelSubject();
  const text = kind === 'pins' ? pinTableCsv(pinTableData(subj)) : wireTableCsv(wireTableData(subj));
  // a byte order mark, so Excel reads it as UTF-8
  download(`${outFileBase(subj)} - ${kind === 'pins' ? 'pins' : 'interconnect'}.csv`, `\ufeff${text}\r\n`, 'text/csv;charset=utf-8');
}

// ---------- the dialog ----------
const outEl = () => document.getElementById('out-dlg');
function openOutputDialog(what) {
  closeEditor();
  if (what) outState.what = what;
  else if (tp.open) outState.what = tp.tab;
  outRender();
  outEl().hidden = false;
  outEl().querySelector('button.primary')?.focus();
}
function closeOutputDialog() {
  outEl().hidden = true;
  state.canvas.focus({ preventScroll: true });
}
function outRender() {
  const seg = (name, list, cur) => `<div class="out-seg" role="radiogroup">${list.map(([k, t]) => `<button role="radio" aria-checked="${k === cur}" class="${k === cur ? 'on' : ''}" data-out-${name}="${k}">${t}</button>`).join('')}</div>`;
  const subj = panelSubject();
  const isTable = outState.what !== 'drawing';
  const about = isTable
    ? `Every ${outState.what === 'pins' ? 'LRU, connector and pin' : 'wire'} in the ${tpEsc(subj.name.toLowerCase())}, over as many pages as it takes. Column headings repeat on each page; the name, date and page number are in the margin.${outState.orient === 'auto' ? ' Auto puts tables landscape.' : ''}`
    : `The ${tpEsc(subj.name.toLowerCase())} drawing fitted to one page, with a title block: drawing name, view, date and sheet.`;
  outEl().querySelector('.out-body').innerHTML = `
    <div class="out-field"><span>What</span>${seg('what', OUT_WHAT, outState.what)}</div>
    <div class="out-field"><span>Orientation</span>${seg('orient', OUT_ORIENT, outState.orient)}</div>
    <p class="out-about">Letter, 8.5 × 11 in. ${about}</p>
    <p class="out-pdf"><b>Export PDF</b> opens the PDF in a new tab, to save, share or print from there. Nothing is uploaded.</p>`;
  outEl().querySelector('[data-out="csv"]').hidden = !isTable;
}
function onOutputClick(e) {
  if (e.target.id === 'out-dlg') { closeOutputDialog(); return; }
  const t = e.target.closest('[data-out],[data-out-what],[data-out-orient]');
  if (!t) return;
  const d = t.dataset;
  if (d.outWhat) { outState.what = d.outWhat; outRender(); return; }
  if (d.outOrient) { outState.orient = d.outOrient; outRender(); return; }
  if (d.out === 'close') { closeOutputDialog(); return; }
  if (d.out === 'csv') { exportTableCsv(outState.what); return; }
  if (d.out === 'pdf') { outEl().hidden = true; exportPdf(); }
}

// ---------- start ----------
function initOutput() {
  const exp = document.getElementById('btn-export');
  if (exp && !document.getElementById('btn-pdf')) {
    const b = document.createElement('button');
    b.id = 'btn-pdf';
    b.title = 'Export the drawing or a table as PDF, on Letter paper';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = '<span>Export PDF…</span><kbd>Ctrl</kbd><kbd>P</kbd>'; // in the top bar's menu (REV-117)
    b.onclick = () => openOutputDialog();
    exp.after(b);
  }
  const d = document.createElement('div');
  d.id = 'out-dlg';
  d.hidden = true;
  d.innerHTML = `<div class="out-card" role="dialog" aria-modal="true" aria-labelledby="out-h">
    <header><h2 id="out-h">Export PDF</h2><button class="close" data-out="close" title="Close (Esc)">×</button></header>
    <div class="out-body"></div>
    <footer><button data-out="csv" title="Download the table as CSV (opens in Excel)">Download CSV</button><span class="out-spacer"></span>
      <button class="primary" data-out="pdf" title="A PDF of this layout, opened in a new tab">Export PDF</button></footer></div>`;
  document.body.appendChild(d);
  d.addEventListener('click', onOutputClick);
  window.addEventListener('keydown', (e) => {
    // Ctrl+P opens the PDF export (REV-233: the app no longer prints its own page or a print layout)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p') {
      if (document.getElementById('prj') && !document.getElementById('prj').hidden) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (outEl().hidden) openOutputDialog(); else { outEl().hidden = true; exportPdf(); }
      return;
    }
    if (outEl().hidden) return;
    // while the dialog is open, keys belong to it
    if (e.key === 'Escape') { e.preventDefault(); closeOutputDialog(); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); outEl().hidden = true; exportPdf(); }
    e.stopImmediatePropagation();
  }, true);
}
initOutput();
