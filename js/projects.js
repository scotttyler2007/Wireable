// Projects (plans/design/lru.md, part 13).
//  - A one-off drawing is what the app has always had: New, Open, Save (a .wireable.json file) and
//    the autosave in localStorage. Nobody has to make a project to draw a diagram (PRJ-1).
//  - A project holds a master build plus what a one-off drawing doesn't need: saved views,
//    overrides, notes and the project's own templates (PRJ-3). Its working copy lives in IndexedDB
//    and every change to its master is saved there automatically (PRJ-5). It can also be saved as a
//    single .wireable-project.json file, or to a folder where the browser can write one (Chrome, Edge).
//  - A project file is plain, readable JSON (PRJ-10):
//      { wireable: 'project', format: 1, id, name, created, modified,
//        master: <drawing doc>, views: [], overrides: {}, notes: '', templates: [] }
//    `views` holds the project's saved views (js/views.js, LRU-60 to 68): each is
//    { id, name, type, subject, layout }; a project from before views has none. `overrides` is kept
//    for a later phase (12.5) and carried through untouched. `templates` holds the My templates the master's boxes came from, so a
//    shared project file brings them along (PRJ-8).
// Hooks into the rest of the app (kept to a few lines there):
//  - model.js autosave(): projectAutosave() saves an open project instead of the one-off autosave.
//  - model.js loadDoc(): projectBeforeLoad() closes the open project when a drawing is loaded from
//    outside it (New, Open, a demo), after saving it.
//  - main.js: initProjects().
//  - views.js: while a view's tab is shown, state.doc is the view's drawing; everything here saves
//    the master (masterSnapshot) and the views (prj.current.views).

const PROJECT_FORMAT = 1;
const PRJ_DB = 'wireable';
const PRJ_OPEN_KEY = 'wireable.project.open'; // id of the project open when the page was left
const PRJ_PENDING_KEY = 'wireable.project.pending'; // the open project's last changes, kept as the page closes
const prjFolderSupported = typeof window.showDirectoryPicker === 'function';
const HOME_FOLDER = '~projects'; // the projects folder's record in the folders store (REV-378)

const prj = {
  db: null,
  current: null, // the open project's record, without its master (that is state.doc)
  lastJson: '', // the master as last saved, to tell a real change from a redraw
  metaDirty: false, // name or notes changed since the last save
  pending: false, // the open project has changes not yet saved to IndexedDB
  loading: false, // a project's master is being loaded: loadDoc must not close it
  folder: null, // { id, dir, file } where the open project is also written, or null
  home: null, // the projects folder (REV-378): the last folder opened, where a project with no folder file is saved
  folderState: '', // '' | 'ok' | 'needs-permission' | 'error'
  folderTimer: 0,
  list: [],
};

// ---------- IndexedDB ----------
function prjOpenDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PRJ_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      // folder handles are kept apart from projects, so a project record stays plain JSON
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
// One request on a store, as a promise. The request is made at once (in the caller's turn), so a
// put() has its data copied before the caller goes on to change the drawing.
function prjReq(store, mode, fn) {
  return new Promise((resolve, reject) => {
    if (!prj.db) { reject(new Error('project storage is not available in this browser')); return; }
    const tx = prj.db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('storage aborted'));
  });
}
const prjGet = (id) => prjReq('projects', 'readonly', (s) => s.get(id));
const prjPut = (p) => prjReq('projects', 'readwrite', (s) => s.put(p));
const prjDelete = (id) => prjReq('projects', 'readwrite', (s) => s.delete(id));
const prjAll = () => prjReq('projects', 'readonly', (s) => s.getAll());
const folderGet = (id) => prjReq('folders', 'readonly', (s) => s.get(id));
const folderPut = (f) => prjReq('folders', 'readwrite', (s) => s.put(f));
const folderDelete = (id) => prjReq('folders', 'readwrite', (s) => s.delete(id));

// ---------- project records ----------
const prjNow = () => new Date().toISOString();
const prjNewId = () => (crypto.randomUUID ? crypto.randomUUID() : `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
const prjSafe = (s) => (s || 'Untitled').replace(/[\\/:*?"<>|]+/g, '_');
const prjFileName = (name) => `${prjSafe(name)}.wireable-project.json`;
function makeProject(name, master) {
  const t = prjNow();
  return { wireable: 'project', format: PROJECT_FORMAT, id: prjNewId(), name, created: t, modified: t, master, views: [], overrides: {}, notes: '', templates: [] };
}
// Check a project read from a file and return it in the current format, or throw saying what's wrong.
function checkProject(p) {
  if (!p || typeof p !== 'object' || p.wireable !== 'project') throw new Error('not a Wireable project (missing "wireable": "project")');
  if ((p.format || 1) > PROJECT_FORMAT) throw new Error('made by a newer version of Wireable');
  const m = p.master;
  if (m?.app !== 'wireable' || !Array.isArray(m.comps) || !Array.isArray(m.wires)) throw new Error('the project has no master drawing');
  const t = prjNow();
  return {
    wireable: 'project', format: PROJECT_FORMAT,
    id: String(p.id || prjNewId()),
    name: String(p.name || 'Untitled').trim() || 'Untitled',
    created: String(p.created || t),
    modified: String(p.modified || t),
    master: m,
    views: Array.isArray(p.views) ? (typeof checkViews === 'function' ? checkViews(p.views) : p.views) : [],
    overrides: p.overrides && typeof p.overrides === 'object' ? p.overrides : {},
    notes: String(p.notes || ''),
    templates: Array.isArray(p.templates) ? p.templates : [],
  };
}
// The My templates the master's boxes came from, merged with those the project already carries.
function projectTemplates(doc, have) {
  const out = new Map((have || []).filter((t) => t?.id).map((t) => [t.id, t]));
  for (const c of doc.comps) {
    const tp = c.template;
    if (tp?.source !== 'mine') continue;
    const t = findMine(tp.id);
    if (t) out.set(t.id, t);
  }
  return [...out.values()];
}
// Templates a project brings that aren't in My templates yet are added there (a shared project).
function adoptProjectTemplates(p) {
  let added = 0;
  for (const raw of p.templates || []) {
    try {
      const t = checkTemplate(raw);
      if (findMine(t.id)) continue;
      tplState.mine.push(t);
      added++;
    } catch { /* a broken template is left in the project, not imported */ }
  }
  if (added) storeMine();
  return added;
}
// The open project as a full record, with the master as it is now.
function currentRecord(json = masterSnapshot()) {
  const c = prj.current;
  const master = JSON.parse(json);
  return {
    wireable: 'project', format: PROJECT_FORMAT, id: c.id, name: c.name, created: c.created, modified: c.modified,
    master, views: c.views, overrides: c.overrides, notes: c.notes, templates: projectTemplates(master, c.templates),
  };
}
const projectText = (p) => JSON.stringify(p, null, 1);

// ---------- saving the open project ----------
// Save the open project to IndexedDB now, if anything changed. Returns the put's promise.
function prjSaveNow() {
  const c = prj.current;
  if (!c) return Promise.resolve();
  const json = masterSnapshot();
  if (state.fileName && state.fileName !== c.name) { c.name = state.fileName; prj.metaDirty = true; }
  state.dirty = false;
  prj.pending = false;
  if (json === prj.lastJson && !prj.metaDirty) return Promise.resolve();
  if (json !== prj.lastJson) c.modified = prjNow();
  prj.lastJson = json;
  prj.metaDirty = false;
  const rec = currentRecord(json);
  c.templates = rec.templates;
  const done = prjPut(rec).catch((err) => { prj.pending = true; refreshProjectUI(); prjAlert(`Could not save the project in this browser: ${err.message}`); });
  scheduleFolderWrite();
  return done;
}
// model.js autosave() calls this first: an open project is saved to IndexedDB, and the one-off
// autosave in localStorage is left alone (it is the last one-off drawing). True when it handled it.
function projectAutosave() {
  if (!prj.current) return false;
  prjSaveNow();
  emit();
  return true;
}
// model.js loadDoc() calls this before a drawing replaces the current one. A drawing loaded from
// outside the project (New, Open, a demo) is a one-off: the project is saved and closed first.
function projectBeforeLoad() {
  if (prj.loading || !prj.current) return;
  prjSaveNow();
  forgetCurrent();
}
function forgetCurrent() {
  prj.current = null;
  prj.folder = null;
  prj.folderState = '';
  clearTimeout(prj.folderTimer);
  try { localStorage.removeItem(PRJ_OPEN_KEY); } catch { /* storage blocked */ }
  refreshProjectUI();
}

// ---------- folders (File System Access API) ----------
async function folderPermission(dir, ask) {
  const opts = { mode: 'readwrite' };
  if ((await dir.queryPermission(opts)) === 'granted') return true;
  return ask ? (await dir.requestPermission(opts)) === 'granted' : false;
}
async function writeToFolder(f, text) {
  const fh = await f.dir.getFileHandle(f.file, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}
// While a project linked to a folder is open, its file there follows each change (once the browser
// has given permission: after a reload that takes a click on Save).
function scheduleFolderWrite() {
  if (!prj.folder) return;
  clearTimeout(prj.folderTimer);
  // (the project was just saved at an idle moment, REV-380: its file follows straight after)
  prj.folderTimer = setTimeout(() => writeOpenToFolder(false), 0);
}
async function writeOpenToFolder(ask) {
  const f = prj.folder;
  if (!f || !prj.current) return false;
  try {
    if (!(await folderPermission(f.dir, ask))) { prj.folderState = 'needs-permission'; refreshProjectUI(); return false; }
    // REV-376: the file is named for the project: renamed, it's written under the new name and the
    // file under the old name goes
    const want = prjFileName(prj.current.name), old = f.file;
    f.file = want;
    try { await writeToFolder(f, projectText(currentRecord())); } catch (err) { f.file = old; throw err; }
    if (old && old !== want) {
      try { await f.dir.removeEntry(old); } catch { /* already gone */ }
      try { await folderPut(f); } catch { /* kept for this visit */ }
    }
    prj.folderState = 'ok';
  } catch (err) {
    prj.folderState = 'error';
    if (ask) prjAlert(`Could not write to the folder: ${err.message}`);
  }
  refreshProjectUI();
  return prj.folderState === 'ok';
}
// The open project, with no folder file yet, is put in the projects folder (REV-378). False when
// there is no projects folder or the browser won't write there.
async function saveToHomeFolder() {
  if (!prjFolderSupported || !prj.home || !prj.current) return false;
  const f = { id: prj.current.id, dir: prj.home, file: prjFileName(prj.current.name) };
  try {
    if (!(await folderPermission(f.dir, true))) return false;
    await writeToFolder(f, projectText(currentRecord()));
    await folderPut(f);
    prj.folder = f; prj.folderState = 'ok';
  } catch (err) { prjAlert(`Could not save to the projects folder: ${err.message}`); return false; }
  refreshProjectUI();
  return true;
}
// Every project file in a folder is brought into this browser: new ones are added, and ones this
// browser already has are updated when the file is newer. The folder is remembered for each.
async function openFolder() {
  if (!prjFolderSupported) return;
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'wireable-projects', mode: 'readwrite' }); } catch (err) {
    if (err.name !== 'AbortError') prjAlert(`Could not open the folder: ${err.message}`);
    return;
  }
  // it's the projects folder from now on (REV-378)
  prj.home = dir;
  try { await folderPut({ id: HOME_FOLDER, dir, file: '' }); } catch { /* kept for this visit only */ }
  const added = [], updated = [], kept = [], failed = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !/\.wireable-project\.json$/i.test(name)) continue;
    try {
      const p = checkProject(JSON.parse(await (await h.getFile()).text()));
      const have = await prjGet(p.id);
      if (have && have.modified >= p.modified) { kept.push(p.name); } else {
        if (prj.current?.id === p.id) { kept.push(`${p.name} (open: close it first)`); continue; }
        await prjPut(p);
        adoptProjectTemplates(p);
        (have ? updated : added).push(p.name);
      }
      await folderPut({ id: p.id, dir, file: name });
    } catch (err) { failed.push(`${name}: ${err.message}`); }
  }
  await renderProjectList();
  const lines = [];
  if (added.length) lines.push(`Added: ${added.join(', ')}`);
  if (updated.length) lines.push(`Updated from the folder: ${updated.join(', ')}`);
  if (kept.length) lines.push(`Already up to date here: ${kept.join(', ')}`);
  if (failed.length) lines.push(`Could not read:\n${failed.join('\n')}`);
  prjAlert(lines.length ? lines.join('\n') : 'No project files (.wireable-project.json) in that folder.');
}

// ---------- switching ----------
// Before another project or a blank canvas replaces what's open, make sure nothing is lost: an open
// project is saved; a one-off drawing with unsaved changes is saved to a file, made a project, or
// discarded, as the user chooses. Resolves false if the user cancels.
async function leaveCurrent() {
  closeEditor();
  if (prj.current) { await prjSaveNow(); return true; }
  if (!(state.doc.comps.length && state.dirty)) return true;
  const a = await prjAsk(`"${state.fileName}" has changes that are not saved to a file. It is kept only as the browser's one-off autosave, which the next one-off drawing replaces.`, [
    { key: 'file', label: 'Download' },
    { key: 'project', label: 'Make a project' },
    { key: 'discard', label: 'Discard', cls: 'danger' },
    { key: 'cancel', label: 'Cancel' },
  ]);
  if (a === 'file') { state.actions.saveDrawing(); return true; }
  if (a === 'project') { if (!(await makeProjectFromDrawing())) return false; await prjSaveNow(); return true; }
  return a === 'discard';
}
// Show a project's master as the drawing. Undo starts afresh, within this master.
function showProject(p) {
  // the caller has saved whatever was open; from here the name field belongs to the new project
  prj.current = null;
  prj.loading = true;
  try { openDocument(p.master, p.name); } finally { prj.loading = false; }
  const { master, ...rest } = p;
  prj.current = rest;
  prj.lastJson = snapshot();
  prj.metaDirty = false;
  prj.folder = null;
  prj.folderState = '';
  try { localStorage.setItem(PRJ_OPEN_KEY, p.id); } catch { /* storage blocked */ }
  folderGet(p.id).then((f) => {
    if (prj.current?.id !== p.id || !f) return;
    prj.folder = f;
    folderPermission(f.dir, false).then((ok) => { prj.folderState = ok ? 'ok' : 'needs-permission'; refreshProjectUI(); }, () => {});
  }).catch(() => {});
  refreshProjectUI();
  emit();
}
async function openProject(id) {
  if (prj.current?.id === id) { closeProjectPanel(); return; }
  if (!(await leaveCurrent())) return;
  const p = await prjGet(id);
  if (!p) { prjAlert('That project is no longer in this browser.'); renderProjectList(); return; }
  try { showProject(p); } catch (err) { prjAlert(`Could not open the project: ${err.message}`); return; }
  closeProjectPanel();
}
// Closing a project returns to a blank one-off canvas.
async function closeProject() {
  if (!prj.current) return;
  await prjSaveNow();
  forgetCurrent();
  openDocument(newDoc(), 'Untitled');
  renderProjectList();
}

// ---------- panel actions ----------
async function newProject() {
  if (!(await leaveCurrent())) return;
  const name = await prjPrompt('Name of the new project (one aircraft in one configuration):', 'New project', 'Create');
  if (name == null) return;
  const p = makeProject(name.trim() || 'New project', newDoc());
  try { await prjPut(p); } catch (err) { prjAlert(`Could not create the project: ${err.message}`); return; }
  showProject(p);
  closeProjectPanel();
}
// PRJ-7: the one-off drawing becomes a new project's master, keeping its undo history.
async function makeProjectFromDrawing() {
  if (prj.current) return false;
  closeEditor();
  const name = await prjPrompt('Make this drawing a project. Name of the project:', state.fileName && state.fileName !== 'Untitled' ? state.fileName : 'New project', 'Make project');
  if (name == null) return false;
  const p = makeProject(name.trim() || 'New project', JSON.parse(snapshot()));
  p.templates = projectTemplates(p.master, []);
  try { await prjPut(p); } catch (err) { prjAlert(`Could not create the project: ${err.message}`); return false; }
  const { master, ...rest } = p;
  prj.current = rest;
  prj.lastJson = snapshot();
  prj.metaDirty = false;
  state.fileName = p.name;
  state.dirty = false;
  try { localStorage.setItem(PRJ_OPEN_KEY, p.id); } catch { /* storage blocked */ }
  refreshProjectUI();
  emit();
  return true;
}
// PRJ-7: the open project's master as a plain drawing file.
function exportDrawing() {
  if (!prj.current) return;
  closeEditor();
  download(`${prjSafe(prj.current.name)}.wireable.json`, serialize(), 'application/json');
}
async function renameProject(id) {
  const p = prj.current?.id === id ? prj.current : await prjGet(id);
  if (!p) return;
  const name = await prjPrompt('Rename the project:', p.name, 'Rename');
  if (name == null || !name.trim() || name.trim() === p.name) return;
  if (prj.current?.id === id) {
    state.fileName = prj.current.name = name.trim();
    prj.metaDirty = true;
    await prjSaveNow();
    emit();
  } else {
    p.name = name.trim();
    await prjPut(p);
  }
  renderProjectList();
}
// PRJ-6: a variant is a copy of the project.
async function duplicateProject(id) {
  if (prj.current?.id === id) await prjSaveNow();
  const p = await prjGet(id);
  if (!p) return;
  const name = await prjPrompt('Name of the copy (a variant of this project):', `${p.name} (copy)`, 'Duplicate');
  if (name == null) return;
  const t = prjNow();
  const copy = { ...structuredClone(p), id: prjNewId(), name: name.trim() || `${p.name} (copy)`, created: t, modified: t };
  try { await prjPut(copy); } catch (err) { prjAlert(`Could not copy the project: ${err.message}`); return; }
  renderProjectList();
}
async function deleteProject(id) {
  const p = await prjGet(id);
  if (!p) return;
  const a = await prjAsk(`Delete the project "${p.name}" from this browser? This cannot be undone. Any file or folder copy you saved is not affected.`, [
    { key: 'file', label: 'Download first' },
    { key: 'delete', label: 'Delete', cls: 'danger' },
    { key: 'cancel', label: 'Cancel' },
  ]);
  if (a === 'file') { await saveProjectToFile(id); return; }
  if (a !== 'delete') return;
  if (prj.current?.id === id) {
    forgetCurrent();
    openDocument(newDoc(), 'Untitled');
  }
  try { await prjDelete(id); await folderDelete(id); } catch (err) { prjAlert(`Could not delete the project: ${err.message}`); }
  renderProjectList();
}
async function saveProjectToFile(id) {
  const open = prj.current?.id === id;
  if (open) { closeEditor(); await prjSaveNow(); }
  const p = open ? currentRecord() : await prjGet(id);
  if (!p) return;
  download(prjFileName(p.name), projectText(p), 'application/json');
}
// Ctrl+S and the Save button in a project: to its folder if it has one, else to a file.
async function saveOpenProject() {
  if (!prj.current) return;
  closeEditor();
  await prjSaveNow();
  if (prj.folder && (await writeOpenToFolder(true))) return;
  if (!prj.folder && (await saveToHomeFolder())) return;
  saveProjectToFile(prj.current.id);
}
async function openProjectFile(file) {
  let p;
  try { p = checkProject(JSON.parse(await file.text())); } catch (err) { prjAlert(`Could not open ${file.name}: ${err.message}`); return; }
  const have = await prjGet(p.id).catch(() => null);
  if (have) {
    const a = await prjAsk(`This browser already has the project "${have.name}" (changed ${prjWhen(have.modified)}). The file was changed ${prjWhen(p.modified)}.`, [
      { key: 'replace', label: 'Replace it with the file', cls: 'danger' },
      { key: 'both', label: 'Keep both' },
      { key: 'cancel', label: 'Cancel' },
    ]);
    if (a === 'cancel' || a == null) return;
    if (a === 'both') { p.id = prjNewId(); p.name = `${p.name} (from file)`; }
    else if (prj.current?.id === p.id) { forgetCurrent(); openDocument(newDoc(), 'Untitled'); }
  }
  try { await prjPut(p); } catch (err) { prjAlert(`Could not store the project: ${err.message}`); return; }
  adoptProjectTemplates(p);
  await openProject(p.id);
  renderProjectList();
}

// ---------- in-app dialogs (no native prompt, confirm or alert) ----------
// A message with buttons; with `input`, also a text field (Enter is OK). Resolves to the chosen
// button's key, or with a field to { key, value }; Esc, Cancel or a click outside resolve to null.
function prjDialog(message, buttons, input) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'prj-ask';
    el.innerHTML = `<div class="prj-ask-card" role="dialog" aria-modal="true"><p>${esc(message)}</p>${input ? `<input class="prj-ask-input" spellcheck="false" autocomplete="off" value="${esc(input.value || '')}">` : ''}<div class="prj-ask-btns${buttons.length > 3 ? ' list' : ''}">${buttons.map((b) => `<button data-k="${b.key}" class="${b.cls || ''}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const field = el.querySelector('.prj-ask-input');
    const done = (k) => {
      window.removeEventListener('keydown', onKey, true);
      el.remove();
      resolve(k == null || k === 'cancel' ? null : field ? { key: k, value: field.value } : k);
    };
    // keys go to the dialog only, never on to the canvas or the panel
    const onKey = (e) => {
      if (el !== [...document.querySelectorAll('.prj-ask')].pop()) return; // the topmost dialog takes them
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(null); }
      else if (e.key === 'Enter' && field && e.target === field) { e.preventDefault(); done(buttons.find((b) => b.primary)?.key || buttons[0].key); }
    };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) done(b.dataset.k); else if (e.target === el) done(null); });
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(el);
    if (field) { field.focus(); field.select(); } else (el.querySelector('button.primary') || el.querySelector('button'))?.focus();
  });
}
const prjAsk = (message, buttons) => prjDialog(message, buttons);
// A name: resolves to the trimmed text, or null when cancelled.
async function prjPrompt(message, value, okLabel = 'OK') {
  const r = await prjDialog(message, [{ key: 'ok', label: okLabel, cls: 'primary', primary: true }, { key: 'cancel', label: 'Cancel' }], { value });
  return r ? r.value.trim() : null;
}
const prjAlert = (message) => prjDialog(message, [{ key: 'ok', label: 'OK', cls: 'primary', primary: true }]);

// ---------- panel ----------
function prjWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? `today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function openProjectPanel() {
  closeEditor();
  $('#prj').hidden = false;
  renderProjectList();
}
function closeProjectPanel() {
  $('#prj').hidden = true;
  state.canvas.focus();
}
function currentSectionHtml() {
  const c = prj.current;
  if (!c) {
    return `<section class="prj-current one-off">
      <div class="prj-cur-head"><span class="prj-badge plain">One-off drawing</span><b>${esc(state.fileName)}</b></div>
      <p class="muted">A one-off drawing keeps the top bar's New, Open, Save and the browser's autosave. Make it a project to keep it in this browser's project store, with notes and views (pictures of parts of the master, each a tab beside it).</p>
      ${revFieldHtml()}
      <div class="prj-btns"><button data-pa="make" class="primary">Make a project</button></div>
    </section>`;
  }
  const folder = prj.folder
    ? `<p class="muted prj-folder">Also saved to the folder file <b>${esc(prj.folder.file)}</b>${prj.folderState === 'needs-permission' ? ' (press Save, or <kbd>Ctrl</kbd><kbd>S</kbd>, to let the browser write there again)' : prj.folderState === 'error' ? ' (the last write failed)' : ''}.</p>`
    : '';
  return `<section class="prj-current">
    <div class="prj-cur-head"><span class="prj-badge">Open project</span><b>${esc(c.name)}</b><span class="muted">changed ${esc(prjWhen(c.modified))}</span></div>
    ${folder}
    ${revFieldHtml()}
    <label class="prj-notes-label" for="prj-notes">Project notes</label>
    <textarea id="prj-notes" spellcheck="true" placeholder="The aircraft, its configuration, the job, and anything the team should know.">${esc(c.notes)}</textarea>
    <div class="prj-btns">
      <button data-pa="save-file" data-id="${esc(c.id)}" title="Download a copy as a .wireable-project.json file, to the browser's downloads folder">Download</button>
      <button data-pa="export">Export drawing</button>
      <span class="spacer"></span>
      <button data-pa="close">Close project</button>
    </div>
  </section>`;
}
// REV-395: the drawing's revision (the PDF title block's and a text label's {rev}), set here too
function revFieldHtml() {
  return `<label class="prj-rev"><span>Revision</span><input id="prj-rev" value="${esc(masterDoc().rev || '')}" placeholder="e.g. A" autocomplete="off" spellcheck="false"></label>`;
}
// REV-385: the notes field is as tall as its text (no handle): never under its usual height, and
// scrolling once it reaches its most (the CSS min- and max-height)
function fitNotes(el = $('#prj-notes')) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
}
async function renderProjectList() {
  const panel = $('#prj');
  if (!panel || panel.hidden) return;
  $('#prj-current').innerHTML = currentSectionHtml();
  fitNotes();
  const home = $('#prj-home');
  if (home) {
    home.textContent = prj.home ? `Projects folder: ${prj.home.name}` : 'Choose projects folder';
    home.title = prj.home
      ? `Projects are also saved in the folder "${prj.home.name}". Click to choose another, and bring in the project files in it`
      : 'Choose a folder to keep project files in: its project files are brought in, and projects are saved there as well as in this browser';
  }
  try { prj.list = await prjAll(); } catch { prj.list = null; }
  const list = $('#prj-list');
  if (!prj.list) { list.innerHTML = '<p class="prj-empty muted">Projects need IndexedDB, which this browser has blocked here.</p>'; return; }
  prj.list.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
  // REV-384: a table, so the headings line up with their columns; the actions are icons
  const act = (pa, id, title, path, cls = '') => `<button class="prj-ib${cls}" data-pa="${pa}" data-id="${esc(id)}" title="${title}" aria-label="${title.split(':')[0]}"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${path}</svg></button>`;
  list.innerHTML = prj.list.length ? `<table class="prj-table">
    <thead><tr><th>Project</th><th class="num">Parts</th><th>Changed</th><th><span class="vh">Actions</span></th></tr></thead>
    <tbody>${prj.list.map((p) => {
    const open = prj.current?.id === p.id;
    const parts = p.master?.comps?.length || 0;
    return `<tr class="${open ? 'on' : ''}" data-id="${esc(p.id)}">
      <td><button class="prj-name" data-pa="open" data-id="${esc(p.id)}" title="${open ? 'This project is open' : 'Open this project'}">${esc(p.name)}${open ? ' <span class="prj-badge">Open</span>' : ''}</button></td>
      <td class="num muted">${parts}</td>
      <td class="muted">${esc(prjWhen(p.modified))}</td>
      <td class="prj-acts">${act('rename', p.id, 'Rename', '<path d="M10.5 2.8l2.7 2.7L6 12.7l-3.3.6.6-3.3z"/><path d="M9.2 4.1l2.7 2.7"/>')}${act('duplicate', p.id, 'Duplicate: copy the project (a variant)', '<rect x="5.5" y="5.5" width="8" height="8" rx="1.8"/><path d="M10.5 3.6V3.3a1.8 1.8 0 0 0-1.8-1.8H4.3a1.8 1.8 0 0 0-1.8 1.8v4.4a1.8 1.8 0 0 0 1.8 1.8h.3"/>')}${act('save-file', p.id, "Download: a copy as a .wireable-project.json file, to the browser's downloads folder", '<path d="M8 2v8M4.8 7 8 10.2 11.2 7M2.5 12.5v.8a.7.7 0 0 0 .7.7h9.6a.7.7 0 0 0 .7-.7v-.8"/>')}${act('delete', p.id, 'Delete from this browser', '<path d="M2.5 4.2h11M6.3 4.2V2.8h3.4v1.4M4 4.2l.7 9h6.6l.7-9M6.7 6.8v4M9.3 6.8v4"/>', ' danger')}</td>
    </tr>`;
  }).join('')}</tbody></table>` : '<p class="prj-empty muted">No projects in this browser yet. Make one with <b>New project</b>, from the current drawing with <b>Make a project</b>, or open a project file.</p>';
}
function bindProjectPanel() {
  document.body.insertAdjacentHTML('beforeend', `
    <div id="prj" hidden>
      <div class="prj-card" role="dialog" aria-label="Projects">
        <header>
          <h2>Projects</h2>
          <button data-pa="new" class="primary">New project</button>
          <button data-pa="open-file">Open from file</button>
          <span class="muted prj-hint">Kept in this browser, saved as you work.</span>
          <span class="spacer"></span>
          ${prjFolderSupported ? '<button id="prj-home" class="prj-link" data-pa="open-folder"></button>' : ''}
          <button class="close icon" title="Close (Esc)">×</button>
        </header>
        <div id="prj-current"></div>
        <div id="prj-list"></div>
      </div>
      <input id="prj-file" type="file" accept=".json,application/json" hidden>
    </div>`);
  const panel = $('#prj');
  panel.addEventListener('click', async (e) => {
    if (e.target === panel || e.target.closest('.close')) { closeProjectPanel(); return; }
    const b = e.target.closest('[data-pa]');
    if (!b) return;
    const id = b.dataset.id;
    switch (b.dataset.pa) {
      case 'new': await newProject(); break;
      case 'open': await openProject(id); break;
      case 'open-file': $('#prj-file').click(); break;
      case 'open-folder': await openFolder(); break;
      case 'make': await makeProjectFromDrawing(); break;
      case 'export': exportDrawing(); break;
      case 'close': await closeProject(); break;
      case 'rename': await renameProject(id); break;
      case 'duplicate': await duplicateProject(id); break;
      case 'delete': await deleteProject(id); break;
      case 'save-file': await saveProjectToFile(id); break;
    }
    renderProjectList();
  });
  // the revision: one undo step from focus to leaving the field (REV-395)
  let revSnap = null;
  panel.addEventListener('focusin', (e) => { if (e.target.id === 'prj-rev') revSnap = snapshot(); });
  panel.addEventListener('change', (e) => { if (e.target.id === 'prj-rev' && revSnap != null) { pushUndoIfChanged(revSnap); revSnap = null; } });
  panel.addEventListener('input', (e) => {
    if (e.target.id === 'prj-rev') { masterDoc().rev = e.target.value.trim(); touch(); return; }
    if (e.target.id !== 'prj-notes' || !prj.current) return;
    fitNotes(e.target);
    prj.current.notes = e.target.value;
    prj.metaDirty = true;
    scheduleSave(); // when the page is idle (REV-380)
  });
  $('#prj-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) await openProjectFile(f);
  });
  // while the panel is open, keys belong to it, not the canvas
  window.addEventListener('keydown', (e) => {
    if (panel.hidden || document.querySelector('.prj-ask')) return;
    if (e.key === 'Escape') { e.preventDefault(); closeProjectPanel(); }
    e.stopImmediatePropagation();
  }, true);
}

// ---------- top bar ----------
function refreshProjectUI() {
  const c = prj.current;
  document.body.classList.toggle('project-open', !!c);
  const badge = $('#prj-chip');
  if (badge) badge.hidden = !c;
  const save = $('#btn-save');
  if (save) save.title = c ? `Save the project ${prj.folder ? 'to its folder file' : prj.home ? 'to the projects folder' : 'by downloading a .wireable-project.json file'} (Ctrl+S)` : 'Download as .wireable.json (Ctrl+S)';
  const fn = $('#file-name');
  if (fn) fn.title = c ? 'Project name' : 'File name';
  const st = $('#file-status');
  if (c && st) {
    const where = prj.folder && prj.folderState === 'ok' ? 'Saved in this browser and its folder' : 'Saved in this browser';
    st.textContent = prj.pending ? 'Saving…' : prj.folderState === 'needs-permission' ? `${where} · press Save to update the folder` : where;
    st.classList.toggle('dirty', prj.pending);
  }
}

function initProjects() {
  // the top bar: a chip naming the open project (its name is the file name field), with a close button
  $('#file-name').insertAdjacentHTML('beforebegin', '<span id="prj-chip" hidden><button id="prj-chip-open" title="Projects">Project</button><button id="prj-chip-close" class="icon" title="Close the project (back to a blank one-off drawing)">×</button></span>');
  $('#prj-chip-open').onclick = openProjectPanel;
  $('#prj-chip-close').onclick = () => closeProject();
  $('#btn-projects').onclick = openProjectPanel;
  bindProjectPanel();
  // Save in a project saves the project; the one-off Save stays as it was
  const saveDrawing = state.actions.save;
  state.actions.saveDrawing = saveDrawing;
  state.actions.save = () => (prj.current ? saveOpenProject() : saveDrawing());
  state.actions.projects = openProjectPanel;
  $('#btn-save').onclick = () => state.actions.save();
  // the file name field names the project while one is open
  subscribe(() => {
    // In a project, "dirty" only means "not yet in IndexedDB", which the debounced save takes care
    // of; it is cleared at once so the one-off "discard changes?" prompts (New, a demo) and the
    // page's unsaved-changes warning never fire for a project. Anything not yet stored is saved
    // before the project is closed (projectBeforeLoad) or the page is left (keepPending below).
    if (prj.current && state.dirty) { state.dirty = false; prj.pending = true; }
    if (prj.current && state.fileName && state.fileName !== prj.current.name) {
      prj.current.name = state.fileName;
      prj.metaDirty = true;
      scheduleSave();
    }
    refreshProjectUI();
  });
  // Leaving the page: IndexedDB may not finish a write while the page unloads, so the last changes
  // are also kept in localStorage (which writes at once) and stored in IndexedDB on the next visit.
  const keepPending = () => {
    if (!prj.current) return;
    const json = masterSnapshot();
    if (json === prj.lastJson && !prj.metaDirty && state.fileName === prj.current.name) return;
    const rec = currentRecord(json);
    rec.modified = prjNow();
    try { localStorage.setItem(PRJ_PENDING_KEY, JSON.stringify(rec)); } catch { /* storage full or blocked */ }
    prjSaveNow();
  };
  window.addEventListener('beforeunload', keepPending, true); // capture: runs before ui.js's unsaved-changes warning
  window.addEventListener('pagehide', keepPending);
  if (!window.indexedDB) return;
  prjOpenDb().then(async (db) => {
    prj.db = db;
    try { prj.home = (await folderGet(HOME_FOLDER))?.dir || null; } catch { /* none */ }
    try {
      const pending = JSON.parse(localStorage.getItem(PRJ_PENDING_KEY) || 'null');
      if (pending) {
        const have = await prjGet(pending.id);
        if (have && String(pending.modified) >= String(have.modified)) await prjPut(checkProject(pending));
        localStorage.removeItem(PRJ_PENDING_KEY);
      }
    } catch (err) { console.warn('Could not restore the last project changes:', err); }
    // reopen the project that was open when the page was left
    let id = null;
    try { id = localStorage.getItem(PRJ_OPEN_KEY); } catch { /* storage blocked */ }
    if (!id || prj.current) return;
    const p = await prjGet(id);
    if (p) showProject(p); else localStorage.removeItem(PRJ_OPEN_KEY);
  }).catch((err) => { console.warn('Projects unavailable:', err); });
}
