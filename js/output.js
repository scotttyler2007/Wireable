// Output (design 6.4, LRU-56 to 58): print the drawing or a table on Letter (8.5 × 11 in), export
// the same layout as a PDF file opened in a new tab (js/pdf.js, no libraries, no server), and
// export each table as CSV (Excel opens it).
//
// Printing builds a separate document in a hidden frame and prints that, so the app's own page is
// never what's printed. The drawing is fitted to one page with a small title block (drawing name,
// view, date, sheet); tables run over as many pages as they need, with their column headings
// repeated and the name, date and page number in each page's margin.
// Loads after panels.js (it uses the table data and HTML built there) and starts itself.

const outState = { what: 'drawing', orient: 'auto' };
const OUT_WHAT = [['drawing', 'Drawing'], ['pins', 'Pin table'], ['wires', 'Interconnect table']];
const OUT_ORIENT = [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']];
// Letter, in inches, and the margins used for each kind of page.
const LETTER = { w: 8.5, h: 11 };
const SHEET_MARGIN = 0.35, TITLE_H = 0.62, DRAW_DPI = 220;

// The world area the printed drawing shows: what the open tab draws. In a view (js/views.js)
// state.doc is the view's own drawing, so that's the view's subject in its own arrangement (a
// connector face view's faces included), and the title block names the view (panelSubject).
function printBounds() { return contentBounds(); }

const outName = () => (typeof prj !== 'undefined' && prj.current?.name) || state.fileName || 'Untitled';
const outFileName = () => outName().replace(/[\\/:*?"<>|]+/g, '_');
// An exported file's name (REV-175): the master's is the project's (or file's) name, a view's is
// the view's own name.
const outFileBase = (subj = panelSubject()) => (subj.kind === 'view' ? String(subj.name || 'View').replace(/[\\/:*?"<>|]+/g, '_') : outFileName());
const outDate = () => new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const outCssStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;

// ---------- the drawing ----------
// The drawing rendered for paper: no selection or editing marks, sized for `wIn` × `hIn` inches.
function outDrawingImage(wIn, hIn) {
  const d = outDrawingCanvas(wIn, hIn);
  return d && { url: d.cv.toDataURL('image/png'), aspect: d.aspect };
}
// The same, as a canvas (the PDF export takes its pixels, js/pdf.js).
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
function drawingPrintHtml(orient) {
  const b = printBounds();
  const wide = b ? (b.x1 - b.x0) >= (b.y1 - b.y0) * 0.9 : true;
  const land = orient === 'landscape' || (orient === 'auto' && wide);
  const pw = (land ? LETTER.h : LETTER.w) - SHEET_MARGIN * 2, ph = (land ? LETTER.w : LETTER.h) - SHEET_MARGIN * 2 - 0.05;
  const img = outDrawingImage(pw, ph - TITLE_H - 0.1);
  const subj = panelSubject();
  const body = `<div class="sheet" style="width:${pw}in;height:${ph}in">
    <div class="art">${img ? `<img src="${img.url}" alt="">` : '<p class="none">Nothing drawn yet.</p>'}</div>
    <div class="tblock">
      <div class="cell grow"><span>Drawing</span><b>${tpEsc(outName())}</b></div>
      <div class="cell"><span>View</span><b>${tpEsc(subj.name)}</b></div>
      ${masterDoc().rev ? `<div class="cell"><span>Revision</span><b>${tpEsc(masterDoc().rev)}</b></div>` : ''}
      <div class="cell"><span>Date</span><b>${tpEsc(outDate())}</b></div>
      <div class="cell"><span>Sheet</span><b>1 of 1</b></div>
      <div class="cell brand"><span>Made with</span><b>Wireable</b></div>
    </div></div>`;
  const css = `@page { size: letter ${land ? 'landscape' : 'portrait'}; margin: ${SHEET_MARGIN}in; }
    .sheet { display: flex; flex-direction: column; gap: 0.1in; overflow: hidden; }
    .art { flex: 1; min-height: 0; display: grid; place-items: center; border: 1px solid #c9ccc6; border-radius: 10px; overflow: hidden; }
    .art img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .none { color: #6b7178; }
    .tblock { height: ${TITLE_H}in; display: flex; border: 1px solid #9aa0a6; border-radius: 10px; overflow: hidden; }
    .cell { display: flex; flex-direction: column; justify-content: center; gap: 1px; padding: 0 12px; border-left: 1px solid #c9ccc6; white-space: nowrap; }
    .cell:first-child { border-left: 0; }
    .cell.grow { flex: 1; min-width: 0; }
    .cell.grow b { overflow: hidden; text-overflow: ellipsis; font-size: 13pt; }
    .cell span { font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.5px; color: #6b7178; }
    .cell b { font-size: 10pt; }
    .cell.brand b { font-weight: 600; color: #2563eb; }`;
  return outDoc(`${outName()} - drawing`, css, body);
}

// ---------- tables ----------
const TABLE_TITLES = { pins: 'Pin table', wires: 'Interconnect table' };
function tablePrintHtml(kind, orient) {
  const subj = panelSubject();
  const land = orient !== 'portrait'; // a table is wide: landscape unless portrait is asked for
  const rows = kind === 'pins' ? null : wireTableData(subj);
  const table = kind === 'pins' ? pinTableHtml(pinTableData(subj), { print: true }) : wireTableHtml(rows);
  const title = TABLE_TITLES[kind];
  const foot = (pos, content) => `@${pos} { content: ${content}; font: 7.5pt "Segoe UI", system-ui, sans-serif; color: #6b7178; }`;
  const css = `@page { size: letter ${land ? 'landscape' : 'portrait'}; margin: 0.4in 0.4in 0.55in;
      ${foot('bottom-left', outCssStr(`${outName()} · ${subj.name} · ${title}`))}
      ${foot('bottom-center', outCssStr(outDate()))}
      ${foot('bottom-right', '"Page " counter(page) " of " counter(pages)')} }
    h1 { margin: 0 0 2px; font-size: 14pt; }
    .sub { margin: 0 0 10px; color: #6b7178; font-size: 8.5pt; }
    .tp-table { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
    thead { display: table-header-group; }
    th { text-align: left; font-size: 6.8pt; text-transform: uppercase; letter-spacing: 0.3px; color: #6b7178; padding: 3px 5px; border-bottom: 1.2px solid #9aa0a6; }
    td { padding: 2.5px 5px; border-bottom: 0.6px solid #e2e2dc; vertical-align: top; overflow-wrap: anywhere; }
    tr { break-inside: avoid; }
    .tp-pins tbody.tp-lru + tbody.tp-lru { break-before: page; }
    .tp-h td { padding: 0; border-bottom: 0; }
    .tp-hc { display: flex; align-items: baseline; gap: 8px; padding: 4px 6px; }
    .tp-hl .tp-hc { margin-top: 4px; background: #1d2125; color: #fff; border-radius: 6px; font-size: 10pt; }
    .tp-hl .tp-meta { color: #c9ccc6; }
    .tp-hk .tp-hc { margin-top: 6px; background: #e9f0ff; border-radius: 6px; font-size: 8.5pt; }
    .tp-hg .tp-hc { padding-left: 12px; font-size: 8pt; border-bottom: 0.8px solid #c9ccc6; }
    .tp-hs .tp-hc { padding-left: 22px; font-size: 7.5pt; color: #3b4148; }
    .tp-name { font-weight: 600; }
    .tp-meta { font-size: 7pt; color: #6b7178; }
    .tp-sw { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #c9ccc6; }
    .tp-bar { display: inline-block; width: 3px; height: 9px; border-radius: 2px; background: #c9ccc6; }
    .tp-num { font-weight: 600; white-space: nowrap; }
    .tp-run { position: relative; }
    .tp-run::before { content: ''; position: absolute; left: 9px; top: 0; bottom: 0; border-left: 1px solid #9aa0a6; }
    .tp-run.end::before { bottom: 5px; }
    .tp-run.end::after { content: ''; position: absolute; left: 6.5px; bottom: 2px; border: 3px solid transparent; border-bottom: 0; border-top: 4px solid #9aa0a6; }
    .tp-ref, .tp-req, .muted { color: #6b7178; }
    .tp-ref { font-size: 6.5pt; }
    .tp-req { font-size: 6.5pt; text-transform: uppercase; }
    .tp-pin.dim td { color: #8a8f95; }
    .tp-cols th { border-bottom: 0; color: #1d2125; font-size: 7.5pt; }
    .tp-e1, .tp-w1 { border-left: 1.2px solid #c9ccc6; }
    .tp-empty { color: #6b7178; padding: 10px; }`;
  const count = kind === 'pins' ? tpPlural(subj.comps.filter(tpIsBox).length, 'LRU') : tpPlural(rows.length, 'connection');
  const body = `<h1>${tpEsc(title)}</h1><p class="sub">${tpEsc(outName())} · ${tpEsc(subj.name)} · ${count} · ${tpEsc(outDate())}</p>${table}`;
  return outDoc(`${outName()} - ${title.toLowerCase()}`, css, body);
}

function outDoc(title, css, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${tpEsc(title)}</title><style>
    html, body { margin: 0; background: #fff; color: #1d2125; font: 9pt/1.35 "Segoe UI", Inter, system-ui, -apple-system, sans-serif; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    ${css}</style></head><body>${body}</body></html>`;
}

// Print a document from a hidden frame. The title names the PDF when saved as one.
function printHtml(html, title) {
  document.getElementById('print-frame')?.remove();
  const f = document.createElement('iframe');
  f.id = 'print-frame';
  f.setAttribute('aria-hidden', 'true');
  f.tabIndex = -1;
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
  f.onload = () => {
    const prev = document.title;
    document.title = title;
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch (err) { console.error('print', err); }
    setTimeout(() => { document.title = prev; }, 1500);
    state.canvas.focus({ preventScroll: true });
  };
  f.srcdoc = html;
  document.body.appendChild(f);
}
function printOutput(what = outState.what, orient = outState.orient) {
  closeEditor();
  const html = what === 'drawing' ? drawingPrintHtml(orient) : tablePrintHtml(what, orient);
  const subj = panelSubject(); // a view's printout is named after the view
  const title = `${outFileBase(subj)} - ${what === 'drawing' ? 'drawing' : TABLE_TITLES[what].toLowerCase()}`;
  printHtml(html, title);
}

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
    'Pin', 'Function', 'As-built function', 'Direction', 'Signal type', 'State', 'Required', 'Notes', 'Voltage', 'Current', 'Recommended gauge',
    'Wire', 'Wire gauge', 'Wire color', 'Cable, shield, pair', 'Far end']];
  for (const L of data) for (const K of L.conns) {
    const g = K.g || {};
    const add = (r, grp, sub) => rows.push([L.name, L.model, K.g ? K.name : '', g.type ? connType(g.type)?.name || g.type : '', g.gender ? optName(CONN_GENDERS, g.gender) : '',
      g.contacts || '', g.plug || '', g.backshell || '', grp?.name || '', sub?.name || '', r.num, r.fn.ref, r.fn.built, r.dir, r.sig, r.state, r.req ? 'yes' : '', r.notes,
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
  const rows = [['From LRU', 'From connector', 'From pin', 'From function', 'To LRU', 'To connector', 'To pin', 'To function', 'Wire', 'Gauge', 'Color', 'Cable, shield, pair']];
  for (const r of data) rows.push([r.from.lru, r.from.conn, r.from.pin, r.from.fn, r.to.lru, r.to.conn, r.to.pin, r.to.fn, r.wire.num, r.wire.gauge, r.wire.color, r.wire.extra]);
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
    ? `Every ${outState.what === 'pins' ? 'LRU, connector and pin' : 'wire'} in the ${tpEsc(subj.name.toLowerCase())}, over as many pages as it takes. Column headings repeat on each page; the name, date and page number are in the margin.${outState.orient === 'auto' ? ' Auto prints tables landscape.' : ''}`
    : `The ${tpEsc(subj.name.toLowerCase())} drawing fitted to one page, with a title block: drawing name, view, date and sheet.`;
  outEl().querySelector('.out-body').innerHTML = `
    <div class="out-field"><span>What</span>${seg('what', OUT_WHAT, outState.what)}</div>
    <div class="out-field"><span>Orientation</span>${seg('orient', OUT_ORIENT, outState.orient)}</div>
    <p class="out-about">Letter, 8.5 × 11 in. ${about}</p>
    <p class="out-pdf"><b>Export PDF</b> makes a PDF of this same layout and opens it in a new tab, to save or share. Nothing is uploaded.</p>`;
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
  if (d.out === 'pdf') { outEl().hidden = true; exportPdf(); return; }
  if (d.out === 'print') { outEl().hidden = true; printOutput(); }
}

// ---------- start ----------
function initOutput() {
  const exp = document.getElementById('btn-export');
  if (exp && !document.getElementById('btn-print')) {
    const b = document.createElement('button');
    b.id = 'btn-print';
    b.title = 'Print, or export PDF, on Letter paper';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = '<span>Print or PDF…</span><kbd>Ctrl</kbd><kbd>P</kbd>'; // in the top bar's menu (REV-117)
    b.onclick = () => openOutputDialog();
    exp.after(b);
  }
  const d = document.createElement('div');
  d.id = 'out-dlg';
  d.hidden = true;
  d.innerHTML = `<div class="out-card" role="dialog" aria-modal="true" aria-labelledby="out-h">
    <header><h2 id="out-h">Print and export</h2><button class="close" data-out="close" title="Close (Esc)">×</button></header>
    <div class="out-body"></div>
    <footer><button data-out="csv" title="Download the table as CSV (opens in Excel)">Download CSV</button><span class="out-spacer"></span>
      <button data-out="pdf" title="A PDF of this layout, opened in a new tab">Export PDF</button>
      <button class="primary" data-out="print">Print</button></footer></div>`;
  document.body.appendChild(d);
  d.addEventListener('click', onOutputClick);
  window.addEventListener('keydown', (e) => {
    // Ctrl+P prints the drawing or a table, not the app's page
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p') {
      if (document.getElementById('prj') && !document.getElementById('prj').hidden) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (outEl().hidden) openOutputDialog(); else printOutput();
      return;
    }
    if (outEl().hidden) return;
    // while the dialog is open, keys belong to it
    if (e.key === 'Escape') { e.preventDefault(); closeOutputDialog(); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); outEl().hidden = true; printOutput(); }
    e.stopImmediatePropagation();
  }, true);
}
initOutput();
