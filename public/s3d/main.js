// The 3D studio: loads three.js on first visit, then wires the viewport, tools, panel, timeline and files together.
import { S, on, emit, byId, primary } from './state.js';
import { loadThree } from './three.js';
import { E, initEngine, startLoop, invalidate, setCamView, viewFrom, frameObject, shotCam } from './engine.js';
import { SHAPES, TYPE_ICONS, fontReady, jointName } from './objects.js';
import * as ops from './ops.js';
import { initPanel, renderProps, renderList, syncNumbers } from './panel.js';
import { initTimeline, renderTrack, syncSettings, togglePlay, keyNow, nextKey, prevKey, stepFrame } from './timeline.js';
import { initFiles, restoreSaved, loadSample, saveNow, openFile, importModel, newDialog, exportMenu, shapeDialog } from './files.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
let K, started = null;
const coarse = () => matchMedia('(pointer:coarse)').matches;
const small = () => matchMedia('(max-width:1000px)').matches;

/** Called by the page whenever the 3D tab is shown or hidden. */
export function show(visible, kit) {
  if (visible) {
    S.active = true;
    (started ||= start(kit)).then(ok => { if (ok && S.active) { startLoop(); invalidate(); } });
  } else {
    S.active = false;
    if (S.doc) { if (S.playing) ops.play(false); saveNow(); }
  }
}

async function start(kit) {
  K = kit; S.kit = kit;
  const load = $('#v3load');
  load.hidden = false;
  load.innerHTML = `<div class="spin"></div><p>Loading the 3D studio…</p>`;
  try { S.T = await loadThree(); }
  catch (_) { fail('Couldn’t load the 3D studio. Check your connection, then try again.', true); return false; }
  try { initEngine($('#cv3')); }
  catch (_) { fail('The 3D studio needs WebGL, which is turned off or missing in this browser. Try the latest Chrome, Edge, Firefox or Safari, and turn on hardware acceleration in its settings.'); return false; }
  fontReady();
  initPanel(kit); initTimeline(kit); initFiles(kit);
  bindTools(); bindHeader(); bindViewport(); bindKeys();
  if (!(await restoreSaved())) await loadSample();
  load.hidden = true;
  window.s3dHelp = help;
  return true;
}

function fail(msg, retry) {
  const load = $('#v3load');
  load.hidden = false;
  load.innerHTML = `<div class="card fail3">${K.icon('cube')}<h2>3D studio</h2><p>${K.esc(msg)}</p>${retry ? '<button class="btn pri" id="v3retry">Try again</button>' : ''}</div>`;
  const b = $('#v3retry');
  if (b) b.onclick = () => { started = null; show(true, K); };
}

/* ---------- tool rail ---------- */
function setMode(m) {
  if (S.pose) { S.pose = false; S.joint = null; emit('selection'); }
  S.mode = m; ops.attachGizmo(); paintTools();
}
function paintTools() {
  for (const [id, m] of [['#r3move', 'translate'], ['#r3turn', 'rotate'], ['#r3size', 'scale']]) $(id).setAttribute('aria-pressed', String(!S.pose && S.mode === m));
  $('#r3snap').setAttribute('aria-pressed', String(S.snap));
}
function focusSel() {
  const o = primary(), obj = o && E.rt.get(o.id);
  if (S.camView) { K.toast('Switch to 3D view to zoom in on things'); return; }
  frameObject(obj && !(o.type === 'camera') ? (S.pose && S.joint ? obj.userData.joints[S.joint] : obj) : E.content.children.length ? E.content : E.grid);
}
function bindTools() {
  $('#r3add').onclick = addDialog;
  $('#r3move').onclick = () => setMode('translate');
  $('#r3turn').onclick = () => setMode('rotate');
  $('#r3size').onclick = () => setMode('scale');
  $('#r3snap').onclick = () => { S.snap = !S.snap; ops.attachGizmo(); paintTools(); K.toast(S.snap ? 'Snap on: moves in 25 cm steps and turns in 15° steps' : 'Snap off'); };
  $('#r3focus').onclick = focusSel;
  $('#r3panel').onclick = () => $('#side3').classList.toggle('open');
  $('#side3close').onclick = () => $('#side3').classList.remove('open');
  paintTools();
}

/* ---------- adding things ---------- */
function addDialog() {
  if (S.playing) ops.play(false);
  const tile = (t, n, i) => `<button data-add="${t}">${K.icon(i)}<span>${n}</span></button>`;
  K.modal(`<h2>Add to the scene</h2><p class="m">New things appear in the middle of your view.</p>
   <h4 class="mh">Shapes</h4><div class="adds">${SHAPES.map(([t, n, i]) => tile(t, n, i)).join('')}</div>
   <h4 class="mh">More</h4><div class="adds">${tile('text', '3D text', 'text')}${tile('character', 'Character', 'person')}${tile('lamp', 'Lamp', 'bulb')}${tile('spot', 'Spotlight', 'spot')}</div>
   <h4 class="mh">From a file</h4><button class="opt" data-add="import">${K.icon('import')}<span><b>Import a 3D model</b><small>GLB, glTF, OBJ or STL, up to 80 MB</small></span></button>
   <div class="acts"><button class="btn" data-close>Close</button></div>`, m => {
    // the dialog box is new each time it opens, so this listener goes away with it
    m.querySelector('.sheet').addEventListener('click', e => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      K.closeModal();
      const t = b.dataset.add;
      if (t === 'import') { $('#model3').click(); return; }
      if (S.pose) { S.pose = false; S.joint = null; }
      const o = ops.addObject(t);
      if (!o) return;
      if (t === 'character') K.toast('Added a character. Pick a pose in the panel, or bend its arms and legs.');
      else if (t === 'text') { if (!small()) { const i = document.querySelector('#props3 [data-v="text.value"]'); if (i) { i.focus(); i.select(); } } else K.toast('Added text. Tap Edit to change the words.'); }
      else if (t === 'lamp' || t === 'spot') K.toast(`Added a ${t === 'lamp' ? 'lamp' : 'spotlight'}. Lights look best with a darker sky, like Sunset or Night.`);
    });
  }, 'sheet-lg');
}

/* ---------- header ---------- */
function paintHistory() { $('#undo3').disabled = !ops.canUndo(); $('#redo3').disabled = !ops.canRedo(); }
function paintPage() { const f = S.kit.FORMATS.find(x => x.id === S.doc.page) || S.kit.FORMATS[0]; $('#page3lbl').textContent = f.id; $('#page3').title = `Picture shape: ${f.id} ${f.name}`; }
function bindHeader() {
  $('#undo3').onclick = ops.doUndo; $('#redo3').onclick = ops.doRedo;
  $('#new3').onclick = () => { if (S.playing) ops.play(false); newDialog(); };
  $('#open3').onclick = () => $('#file3').click();
  $('#exp3').onclick = exportMenu;
  $('#help3').onclick = help;
  $('#page3').onclick = shapeDialog;
  K.dlP.then(d => { $('#exp3').hidden = !d; });
  const nm = $('#p3name');
  nm.addEventListener('input', () => { S.doc.name = nm.value.slice(0, 60); });
  nm.addEventListener('change', () => { if (!nm.value.trim()) { nm.value = 'My scene'; S.doc.name = 'My scene'; } ops.commit(); });
  nm.addEventListener('keydown', e => { if (e.key === 'Enter') nm.blur(); });
  $('#file3').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) openFile(f); });
  $('#model3').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) importModel(f); });
  on('history', paintHistory);
  on('loaded', () => { nm.value = S.doc.name; paintPage(); syncSettings(); renderTrack(); paintHistory(); paintCamSeg(); });
  on('pageChanged', () => { paintPage(); const o = primary(); if (o && o.type === 'camera') renderProps(); });
  on('history', () => { if (document.activeElement !== nm) nm.value = S.doc.name; paintPage(); });
}

/* ---------- viewport ---------- */
function setCam(onIt) {
  if (onIt && !shotCam()) return;
  if (S.playing && onIt !== S.camView) { /* fine to switch while playing */ }
  setCamView(onIt); ops.attachGizmo(); paintCamSeg(); paintHint();
  const o = primary(); if (o && o.type === 'camera') renderProps();
}
function paintCamSeg() {
  $$('#v3seg button').forEach(b => b.setAttribute('aria-checked', String((b.dataset.cv === '1') === S.camView)));
  $('#v3views').hidden = S.camView;
  $('#v3stage').classList.toggle('camview', S.camView);
}
const hinted = k => { try { return localStorage.getItem('inkreel-3d-' + k) === '1'; } catch (_) { return false; } };
const setHinted = k => { try { localStorage.setItem('inkreel-3d-' + k, '1'); } catch (_) {} };
function paintHint() {
  const h = $('#v3hint');
  if (S.camView) { h.textContent = coarse() ? 'Drag to aim the camera · pinch to move it closer' : 'Drag to aim the camera · scroll to move it closer · right-drag to slide it'; h.hidden = hinted('cam'); }
  else { h.textContent = coarse() ? 'Drag to look around · two fingers to zoom and slide' : 'Drag to look around · right-drag or Shift-drag to slide · scroll to zoom'; h.hidden = hinted('orbit'); }
}
function paintPoseBar() {
  const o = primary(), bar = $('#v3pose');
  const on_ = S.pose && o && o.type === 'character';
  bar.hidden = !on_;
  if (on_) $('#v3posetxt').innerHTML = S.joint ? `Bending <b>${K.esc(jointLabel(S.joint))}</b>. Drag the rings, or tap another body part.` : `Posing <b>${K.esc(o.name)}</b>. Tap a body part, then drag the rings to bend it.`;
}
const jointLabel = j => jointName(j).toLowerCase();
function paintChip() {
  const c = $('#v3chip'), o = primary(), n = S.sel.length;
  if (!n && !S.world) { c.hidden = true; return; }
  c.hidden = false;
  c.innerHTML = n > 1 ? `${K.icon('group')}<span>${n} selected</span><b>Edit</b>` : S.world && !n ? `${K.icon('globe')}<span>World</span><b>Edit</b>` : `${K.icon(TYPE_ICONS[o.type] || 'cube')}<span>${K.esc(o.name)}</span><b>Edit</b>`;
}

function bindViewport() {
  $('#v3seg').onclick = e => { const b = e.target.closest('button'); if (b) setCam(b.dataset.cv === '1'); };
  $('#v3views').onclick = e => { const b = e.target.closest('button'); if (b) viewFrom(b.dataset.view); };
  $('#v3poseDone').onclick = () => { S.pose = false; S.joint = null; ops.attachGizmo(); emit('selection'); };
  $('#v3chip').onclick = () => $('#side3').classList.add('open');
  $('#v3sampleNew').onclick = newDialog;
  paintHint(); paintCamSeg();

  on('pick', (info, e) => {
    const add = S.multi || (e && (e.shiftKey || e.ctrlKey || e.metaKey));
    if (!info) {
      if (add) return;
      if (S.pose && S.joint) { S.joint = null; ops.attachGizmo(); emit('selection'); return; }
      if (S.sel.length || S.world) { S.pose = false; ops.select([]); }
      return;
    }
    const o = byId(info.oid); if (!o) return;
    const p = primary();
    if (S.pose && p && p.id === o.id && o.type === 'character') {
      if (info.joint) { S.joint = info.joint; ops.select(S.sel, { keepJoint: true }); }
      return;
    }
    // pick the outermost group first; tapping again inside a selected group picks the part
    const path = []; for (let x = o; x; x = x.parent ? byId(x.parent) : null) path.unshift(x);
    let id = path[0].id;
    if (!add) { const i = path.findIndex(x => S.sel.includes(x.id)); if (i >= 0) id = path[Math.min(i + 1, path.length - 1)].id; }
    if (add) { ops.select(S.sel.includes(id) ? S.sel.filter(x => x !== id) : [...S.sel, id]); return; }
    if (S.pose && (!p || p.id !== id)) { S.pose = false; S.joint = null; }
    ops.select([id]);
  });
  on('gizmoStart', () => { if (S.playing) ops.play(false); });
  on('gizmoEnd', () => {
    const o = primary(); if (!o) return;
    const obj = E.rt.get(o.id);
    if (obj && !S.pose) for (let i = 0; i < 3; i++) { const v = obj.scale.getComponent(i); if (!(Math.abs(v) >= .01)) obj.scale.setComponent(i, .01); else if (v < 0) obj.scale.setComponent(i, -v); }
    ops.settle(o);
    syncNumbers(); renderList();
  });
  on('viewMoved', () => { if (!hinted('orbit')) { setHinted('orbit'); paintHint(); } });
  on('camMoveEnd', () => {
    if (!hinted('cam')) { setHinted('cam'); paintHint(); }
    const c = S.doc.objects.find(o => o.type === 'camera'); if (c) { ops.settle(c); syncNumbers(); }
  });
  on('setCamView', v => setCam(v));
  on('askShape', shapeDialog);
  on('selection', () => { paintPoseBar(); paintChip(); paintTools(); });
  on('poseMode', () => { paintPoseBar(); paintTools(); });
  on('renamed', () => { paintChip(); renderTrack(); });
  on('loaded', () => { paintPoseBar(); paintChip(); $('#v3sample').hidden = true; });
  on('sample', () => { $('#v3sample').hidden = false; });
  on('sampleTouched', () => { $('#v3sample').hidden = true; });
}

/* ---------- keyboard ---------- */
const KEYS3 = [['Drag', 'Look around'], ['Right-drag or Shift-drag', 'Slide the view'], ['Scroll', 'Zoom in and out'], ['W  E  R', 'Move, turn, resize'], ['F', 'Zoom to the selected thing'], ['S', 'Snap on / off'], ['C', 'Look through the camera'], ['K', 'Save a key at the playhead'], ['Space', 'Play / pause'], [',  .  or  ← →', 'Previous / next frame'], ['[  ]', 'Previous / next key'], ['Shift + click', 'Select several things'], ['Ctrl D', 'Duplicate'], ['Ctrl G', 'Group (Ctrl Shift G ungroups)'], ['Delete', 'Delete'], ['Esc', 'Stop posing, then deselect'], ['Ctrl Z', 'Undo'], ['Ctrl Shift Z', 'Redo']];
function help() {
  K.modal(`<h2>3D studio shortcuts</h2><p class="m">On a phone or tablet: one finger looks around, two fingers zoom and slide.</p><dl class="keys">${KEYS3.map(([k, v]) => `<dt><kbd>${k}</kbd></dt><dd>${v}</dd>`).join('')}</dl><div class="acts"><button class="btn" data-close>Done</button></div>`);
}
function bindKeys() {
  document.addEventListener('keydown', e => {
    if (!S.active || !S.doc || E.busy) return;
    if (K.modalOpen() || K.menuOpen()) return;
    if (e.target.closest && e.target.closest('input,select,textarea,[contenteditable]')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? ops.doRedo() : ops.doUndo(); return; }
    if (mod && k === 'y') { e.preventDefault(); ops.doRedo(); return; }
    if (mod && k === 'd') { e.preventDefault(); ops.duplicateSelected(); return; }
    if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? ops.ungroupSelected() : ops.groupSelected(); return; }
    if (mod || e.altKey) return;
    if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (k === 'w') setMode('translate');
    else if (k === 'e') setMode('rotate');
    else if (k === 'r') setMode('scale');
    else if (k === 's') $('#r3snap').click();
    else if (k === 'f') focusSel();
    else if (k === 'c') setCam(!S.camView);
    else if (k === 'k') keyNow();
    else if (k === ',' || k === 'arrowleft') { e.preventDefault(); stepFrame(-1); }
    else if (k === '.' || k === 'arrowright') { e.preventDefault(); stepFrame(1); }
    else if (k === '[') prevKey();
    else if (k === ']') nextKey();
    else if (k === 'home') ops.setTime(0);
    else if (k === 'delete' || k === 'backspace') { if (S.sel.length) { e.preventDefault(); ops.removeSelected(); } }
    else if (k === 'escape') {
      if ($('#side3').classList.contains('open')) $('#side3').classList.remove('open');
      else if (S.pose) { S.pose = false; S.joint = null; ops.attachGizmo(); emit('selection'); }
      else if (S.sel.length || S.world) ops.select([]);
    }
  });
}
