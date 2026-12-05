// New, open, autosave, project files, importing models and exporting pictures, video and 3D models.
import { S, on, emit, uid, r4, clamp, fmtT } from './state.js';
import { E, invalidate, beginShot, shot, endShot, setCamView, setEditView } from './engine.js';
import { applyWorld, defaultWorld, SKIES } from './world.js';
import { newObject, quatFromDeg, poseData, parseAsset, fitModel, forgetAsset, FINISHES, JOINTS, SHAPES, isLight } from './objects.js';
import { putKey, bakeClip, evalAt, hasKeys } from './anim.js';
import { PROPS } from './props.js';
import { SCENES, sceneDoc, editViewFor } from './scenes.js';
import * as ops from './ops.js';

const $ = s => document.querySelector(s);
let K;
const TYPES = new Set([...SHAPES.map(s => s[0]), 'text', 'character', 'lamp', 'spot', 'camera', 'group', 'model', 'prop']);
const MAX_OBJECTS = 400, MAX_MODEL = 80 * 1024 * 1024;

/* ---------- making scenes ---------- */
function lookRot(eye, at) {
  const T = S.T, m = new T.Matrix4().lookAt(new T.Vector3(...eye), new T.Vector3(...at), new T.Vector3(0, 1, 0));
  const q = new T.Quaternion().setFromRotationMatrix(m);
  return [r4(q.x), r4(q.y), r4(q.z), r4(q.w)];
}

export function blankDoc(page = '16:9') {
  const cam = newObject('camera');
  cam.pos = [0, 1.7, 7]; cam.rot = lookRot(cam.pos, [0, .9, 0]);
  return { v: 1, app: 'inkreel3d', name: 'My scene', fps: 24, dur: 5, motion: 'smooth', page, world: defaultWorld('day'), objects: [cam] };
}

function sampleDoc() {
  const d = blankDoc('16:9');
  d.name = 'Hello scene';
  S.doc = d; // keys snap to the scene's frame rate
  const cam = d.objects[0];
  cam.pos = [0, 1.75, 7.4]; cam.rot = lookRot(cam.pos, [0, .95, 0]);
  const camEnd = [1.7, 1.45, 5.4];
  putKey(cam, 0, { p: cam.pos.slice(), r: cam.rot.slice(), s: [1, 1, 1] });
  putKey(cam, 5, { p: camEnd, r: lookRot(camEnd, [0, .95, 0]), s: [1, 1, 1] });

  const kid = newObject('character', { name: 'Kai' });
  kid.char = { ...kid.char, top: '#e8443a', bottom: '#2f3340', shoes: '#f2b705', hair: '#4a3020' };
  const stand = poseData('stand'), wave = poseData('wave'), wave2 = poseData('wave');
  wave2.elbowR = quatFromDeg(0, 0, -78); wave2.wristR = quatFromDeg(0, 0, 14);
  const base = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };
  [[0, stand], [.5, wave], [.875, wave2], [1.25, wave], [1.625, wave2], [2.25, stand]].forEach(([t, j]) => putKey(kid, t, { ...base, j }));

  const ball = newObject('sphere', { name: 'Ball' }); ball.pos = [-2.0, .5, .8]; ball.mat = { color: '#3d6fe0', finish: 'shiny', shine: 85 };
  const cube = newObject('box', { name: 'Box' }); cube.pos = [2.3, .5, 1.4]; cube.rot = quatFromDeg(0, 28, 0); cube.mat = { color: '#f2b705', finish: 'plastic', shine: 55 };
  const cone = newObject('cone', { name: 'Cone' }); cone.pos = [-2.8, .5, -1.8]; cone.mat = { color: '#7bb662', finish: 'matte', shine: 8 };
  const word = newObject('text', { name: 'Hello' }); word.text = { value: 'Hello!', depth: .2, round: true }; word.pos = [0, 0, -3.4]; word.scl = [1.8, 1.8, 1.8]; word.mat = { color: '#e8443a', finish: 'plastic', shine: 55 };
  d.objects.push(kid, ball, cube, cone, word);
  return d;
}

/* ---------- reading scenes safely (from this device or a file) ---------- */
const isHex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const col = (v, d) => (isHex(v) ? v.toLowerCase() : d);
const nm = (v, d, a, b) => (Number.isFinite(+v) && v !== null && v !== '' ? clamp(+v, a, b) : d);
const vec = (v, def, a, b) => (Array.isArray(v) && v.length === def.length ? v.map((x, i) => r4(nm(x, def[i], a, b))) : def.slice());
const quat = v => { const q = vec(v, [0, 0, 0, 1], -1, 1), l = Math.hypot(...q); return l > 1e-6 ? q.map(x => r4(x / l)) : [0, 0, 0, 1]; };
const str = (v, d, n) => (typeof v === 'string' && v.trim() ? v.slice(0, n) : d);
const poseOf = (j, fallback) => { const out = {}; for (const [k] of JOINTS) out[k] = j && j[k] ? quat(j[k]) : (fallback ? fallback[k] : [0, 0, 0, 1]); return out; };

export function cleanDoc(d) {
  if (!d || d.app !== 'inkreel3d' || !Array.isArray(d.objects)) throw new Error(d && d.app === 'inkreel' ? 'That’s an Animate project. Open it in Animate.' : 'This file isn’t an Inkreel 3D scene');
  const F = S.kit.FORMATS, dur = nm(d.dur, 5, 1, 60), fps = Math.round(nm(d.fps, 24, 6, 60));
  const w = d.world || {}, sky = SKIES[w.sky] ? w.sky : 'day', dw = defaultWorld(sky);
  const out = {
    v: 1, app: 'inkreel3d', name: str(d.name, 'My scene', 60), fps, dur, motion: d.motion === 'linear' ? 'linear' : 'smooth',
    page: F.some(f => f.id === d.page) ? d.page : '16:9',
    world: { sky, bg: col(w.bg, dw.bg), ground: w.ground !== false, groundColor: col(w.groundColor, null), az: nm(w.az, dw.az, 0, 359), el: nm(w.el, dw.el, 2, 90), sun: nm(w.sun, 1, 0, 2), haze: nm(w.haze, dw.haze, 0, 1), shadows: w.shadows !== false },
    objects: [],
  };
  const ids = new Set(), fins = new Set(FINISHES.map(f => f[0]));
  let cams = 0;
  for (const s of d.objects.slice(0, MAX_OBJECTS)) {
    if (!s || !TYPES.has(s.type)) continue;
    if (s.type === 'prop' && !(s.prop && PROPS[s.prop.kind])) continue; // a thing this version doesn't know
    if (s.type === 'camera' && cams++) continue; // one camera films the scene
    const base = newObject(s.type, s.type === 'prop' ? { prop: { kind: s.prop.kind } } : {});
    let id = typeof s.id === 'string' && /^[\w-]{1,40}$/.test(s.id) && !ids.has(s.id) ? s.id : uid('o');
    ids.add(id);
    const o = { ...base, id, name: str(s.name, base.name, 40), parent: typeof s.parent === 'string' ? s.parent : null, vis: s.vis !== false,
      pos: vec(s.pos, base.pos, -1000, 1000), rot: quat(s.rot), scl: vec(s.scl, base.scl, .001, 1000), keys: [] };
    if (base.mat) { const m = s.mat || {}; o.mat = { color: col(m.color, base.mat.color), finish: fins.has(m.finish) ? m.finish : 'plastic', shine: Math.round(nm(m.shine, 55, 0, 100)) }; }
    if (s.type === 'text') { const t = s.text || {}; o.text = { value: typeof t.value === 'string' ? t.value.slice(0, 120) : 'Hello', depth: nm(t.depth, .16, .02, .6), round: t.round !== false }; }
    if (s.type === 'character') { const c = s.char || {}; o.char = { skin: col(c.skin, base.char.skin), hair: col(c.hair, base.char.hair), top: col(c.top, base.char.top), bottom: col(c.bottom, base.char.bottom), shoes: col(c.shoes, base.char.shoes), finish: ['clay', 'plastic', 'cartoon'].includes(c.finish) ? c.finish : 'clay', pose: poseOf(c.pose, base.char.pose) }; }
    if (isLight(s.type)) { const L = s.light || {}; o.light = { color: col(L.color, base.light.color), power: nm(L.power, base.light.power, 0, 400) }; if (s.type === 'spot') o.light.angle = Math.round(nm(L.angle, 35, 8, 80)); }
    if (s.type === 'camera') o.cam = { lens: Math.round(nm(s.cam && s.cam.lens, 35, 12, 135)) };
    if (s.type === 'prop') { const p = s.prop, c = p.cols || {}; o.prop = { kind: p.kind, cols: Object.fromEntries(PROPS[p.kind].slots.map(([k, , d]) => [k, col(c[k], d)])), finish: ['clay', 'plastic', 'cartoon'].includes(p.finish) ? p.finish : base.prop.finish }; }
    if (s.type === 'model') { const m = s.model || {}; o.model = { asset: typeof m.asset === 'string' ? m.asset.slice(0, 40) : null, fit: nm(m.fit, 1, 1e-4, 1e4), off: vec(m.off, [0, 0, 0], -1e4, 1e4) }; }
    if (Array.isArray(s.keys)) {
      const seen = new Set();
      for (const k of s.keys.slice(0, 3000)) {
        if (!k) continue;
        const t = r4(Math.round(nm(k.t, 0, 0, dur) * fps) / fps);
        if (seen.has(t)) continue; seen.add(t);
        const key = { t, p: vec(k.p, o.pos, -1000, 1000), r: quat(k.r), s: vec(k.s, o.scl, .001, 1000) };
        if (s.type === 'character') key.j = poseOf(k.j, o.char.pose);
        o.keys.push(key);
      }
      o.keys.sort((a, b) => a.t - b.t);
    }
    out.objects.push(o);
  }
  // parents must exist and must not loop
  const byIdMap = new Map(out.objects.map(o => [o.id, o]));
  for (const o of out.objects) {
    if (o.parent && (!byIdMap.has(o.parent) || o.type === 'camera')) o.parent = null;
    const seen = new Set([o.id]);
    for (let p = o.parent; p; p = byIdMap.get(p) && byIdMap.get(p).parent) { if (seen.has(p)) { o.parent = null; break; } seen.add(p); }
  }
  if (!cams) { const c = blankDoc().objects[0]; out.objects.unshift(c); }
  return out;
}

/* ---------- loading a scene into the studio ---------- */
export async function loadScene(doc, assets = []) {
  if (S.playing) ops.play(false);
  for (const id of S.assets.keys()) forgetAsset(id);
  S.assets = new Map();
  for (const a of assets) {
    if (!a || !a.id || !(a.data instanceof ArrayBuffer) || !['glb', 'gltf', 'obj', 'stl'].includes(a.type)) continue;
    const rec = { id: String(a.id).slice(0, 40), name: str(a.name, 'model', 80), type: a.type, data: a.data };
    try { await parseAsset(rec); S.assets.set(rec.id, rec); } catch (_) { /* a broken file: the model shows as a placeholder */ }
  }
  S.doc = doc; S.sel = []; S.world = false; S.pose = false; S.joint = null; S.time = 0;
  ops.rebuildAll(); applyWorld(); ops.setTime(0);
  setCamView(S.camView);
  ops.resetHistory();
  emit('loaded'); emit('selection');
  invalidate();
}

/* ---------- saving on this device ---------- */
const SAVED = { saving: ['Saving…', 'Saving your scene on this device'], ok: ['Saved', 'Saved on this device'], bad: ['Not saved', 'Couldn’t save on this device. Export a project file to keep your work.'] };
function setSaved(k) { const el = $('#saved3'), [t, full] = SAVED[k]; el.innerHTML = (k === 'ok' ? K.icon('check') : '') + `<span>${t}</span>`; el.title = full; el.classList.toggle('bad', k === 'bad'); }
const usedAssets = () => { const ids = new Set(S.doc.objects.filter(o => o.type === 'model').map(o => o.model.asset)); return [...S.assets.values()].filter(a => ids.has(a.id)); };
let saveT = 0, saving = false, again = false;
const stored = new Set(); // model files already kept on this device (each is saved once, under its own key)
const assetKey = id => 'scene3d-model:' + id;
export function saveSoon() { clearTimeout(saveT); setSaved('saving'); saveT = setTimeout(saveNow, 900); }
export async function saveNow() {
  clearTimeout(saveT);
  if (!S.doc) return;
  if (saving) { again = true; return; }
  saving = true;
  try {
    const used = usedAssets();
    for (const a of used) if (!stored.has(a.id)) { await K.idbSet(assetKey(a.id), a); stored.add(a.id); }
    await K.idbSet('scene3d', { doc: S.doc, models: used.map(a => a.id) });
    // let go of model files nothing uses any more
    for (const id of [...stored]) if (!used.some(a => a.id === id)) { await K.idbSet(assetKey(id), null); stored.delete(id); }
    setSaved('ok');
  } catch (_) { setSaved('bad'); }
  saving = false;
  if (again) { again = false; saveNow(); }
}

export async function restoreSaved() {
  try {
    const rec = await Promise.race([K.idbGet('scene3d'), new Promise(r => setTimeout(() => r(null), 2500))]);
    if (rec && rec.doc) {
      const assets = [];
      for (const id of Array.isArray(rec.models) ? rec.models.slice(0, 200) : []) {
        const a = await K.idbGet(assetKey(String(id))).catch(() => null);
        if (a) { assets.push(a); stored.add(a.id); }
      }
      await loadScene(cleanDoc(rec.doc), assets); setSaved('ok'); return true;
    }
  } catch (_) { /* fall back to the sample */ }
  return false;
}
export async function loadSample() { await loadScene(cleanDoc(sampleDoc())); S.sampleUntouched = true; emit('sample'); }

/* ---------- project files ---------- */
const fname = () => (S.doc.name || 'scene').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'scene';
function toB64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(s) { const bin = atob(s), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b.buffer; }

export async function openFile(file) {
  if (file.size > 200 * 1024 * 1024) { K.toast('That file is too big to open'); return; }
  try {
    const j = JSON.parse(await file.text());
    const doc = cleanDoc(j.doc || j);
    const assets = Array.isArray(j.assets) ? j.assets.filter(a => a && typeof a.b64 === 'string').map(a => ({ id: a.id, name: a.name, type: a.type, data: fromB64(a.b64) })) : [];
    await loadScene(doc, assets);
    S.sampleUntouched = false; emit('changed'); saveSoon();
    K.toast('Opened ' + doc.name);
  } catch (e) { K.toast(String(e && e.message && !/JSON|token/i.test(e.message) ? e.message : 'Couldn’t open that file. Pick an Inkreel 3D project (.inkreel3d.json).').slice(0, 140)); }
}

async function exportProject() {
  const data = { app: 'inkreel3d', v: 1, doc: S.doc, assets: usedAssets().map(a => ({ id: a.id, name: a.name, type: a.type, b64: toB64(a.data) })) };
  return K.saveFile(fname() + '.inkreel3d.json', JSON.stringify(data));
}

/* ---------- importing models ---------- */
export async function importModel(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['glb', 'gltf', 'obj', 'stl'].includes(ext)) { K.toast('Pick a GLB, glTF, OBJ or STL file'); return; }
  if (file.size > MAX_MODEL) { K.toast('That model is over 80 MB. Try a smaller or simplified version.'); return; }
  K.toast('Loading ' + file.name + '…');
  const a = { id: uid('a'), name: file.name.slice(0, 80), type: ext, data: await file.arrayBuffer() };
  let obj;
  try { obj = await parseAsset(a); }
  catch (_) { K.toast(ext === 'gltf' ? 'This .gltf needs other files next to it. Export it as one .glb file and try again.' : 'Couldn’t read that model. It may be damaged, or use a feature Inkreel can’t open.'); return; }
  S.assets.set(a.id, a);
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 30) || 'Model';
  const o = ops.addObject('model', { name: base, model: { asset: a.id, ...fitModel(obj) } });
  if (o) K.toast(`Added ${o.name}. Drag the handles to place it.`);
}

/* ---------- picture shape ---------- */
export function shapeDialog() {
  const F = S.kit.FORMATS;
  let pick = S.doc.page;
  const shp = f => { const sc = Math.min(64 / f.a, 44 / f.b); return `<span class="shp"><i style="width:${Math.round(f.a * sc)}px;height:${Math.round(f.b * sc)}px"></i></span>`; };
  K.modal(`<h2>Picture shape</h2><p class="m">The shape of what the camera films, for pictures and videos. Pick one for where you’ll share it.</p>
   <div class="fmts" role="radiogroup" aria-label="Picture shape" style="margin-top:16px">${F.map(f => `<button role="radio" data-f="${f.id}" aria-checked="${f.id === pick}">${shp(f)}<b>${f.id} ${f.name}</b><small>${f.use}</small></button>`).join('')}</div>
   <div class="acts"><button class="btn" data-close>Cancel</button><button class="btn pri" id="shOk">Apply</button></div>`, m => {
    const paint = () => m.querySelectorAll('.fmts button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.f === pick)));
    m.querySelector('.fmts').onclick = e => { const b = e.target.closest('button'); if (b) { pick = b.dataset.f; paint(); } };
    m.querySelector('#shOk').onclick = () => {
      K.closeModal();
      if (pick === S.doc.page) return;
      S.doc.page = pick; ops.commit(); invalidate(); emit('pageChanged');
      K.toast(`Picture shape is now ${pick}`);
    };
  }, 'sheet-lg');
}

/* ---------- new scene ---------- */
const hasWork = () => !S.sampleUntouched && (S.doc.objects.length > 1 || S.doc.objects.some(hasKeys));
export function newDialog() {
  const F = S.kit.FORMATS;
  let pick = S.doc.page, from = 'empty';
  const starts = [['empty', 'Empty stage', 'Ground, sky and a camera'], ...SCENES.map(x => [x.id, x.name, x.sub])];
  const shp = f => { const sc = Math.min(64 / f.a, 44 / f.b); return `<span class="shp"><i style="width:${Math.round(f.a * sc)}px;height:${Math.round(f.b * sc)}px"></i></span>`; };
  K.modal(`<h2>New scene</h2><p class="m">Start with an empty stage or a ready-made scene. Everything in a scene can be moved, recoloured or deleted.</p>
   <h4 class="mh">Start with</h4><div class="starts" role="radiogroup" aria-label="Start with">${starts.map(([id, n, sub], i) => `<button role="radio" data-s="${id}" aria-checked="${id === from}"><i class="pic" style="--i:${i}"></i><b>${n}</b><small>${sub}</small></button>`).join('')}</div>
   <h4 class="mh">Picture shape</h4><div class="fmts" role="radiogroup" aria-label="Picture shape">${F.map(f => `<button role="radio" data-f="${f.id}" aria-checked="${f.id === pick}">${shp(f)}<b>${f.id} ${f.name}</b><small>${f.use}</small></button>`).join('')}</div>
   ${hasWork() ? `<p class="warn">This replaces “${K.esc(S.doc.name)}” on this device. Export it as a project file first if you want to keep it.</p>` : ''}
   <div class="acts"><button class="btn" data-close>Cancel</button><button class="btn pri" id="nwOk">Create</button></div>`, m => {
    const paint = () => {
      m.querySelectorAll('.fmts button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.f === pick)));
      m.querySelectorAll('.starts button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.s === from)));
    };
    m.querySelector('.fmts').onclick = e => { const b = e.target.closest('button'); if (b) { pick = b.dataset.f; paint(); } };
    m.querySelector('.starts').onclick = e => { const b = e.target.closest('button'); if (b) { from = b.dataset.s; paint(); } };
    m.querySelector('.starts').ondblclick = e => { if (e.target.closest('button')) m.querySelector('#nwOk').click(); };
    m.querySelector('#nwOk').onclick = async () => {
      K.closeModal();
      const ready = from !== 'empty' && SCENES.find(x => x.id === from), doc = ready ? sceneDoc(from, pick) : blankDoc(pick);
      await loadScene(doc);
      const v = ready && editViewFor(doc); if (v) setEditView(v.eye, v.at);
      S.sampleUntouched = false; emit('changed'); saveSoon();
      K.toast(ready ? `Here’s your ${ready.name.toLowerCase()}. Tap anything in it to move it or change its colours.` : `New ${pick} scene. Press + to add things.`);
    };
  }, 'sheet-lg');
}

/* ---------- export ---------- */
const SIZES = [480, 720, 1080, 1440, 2160];
const fmt = () => S.kit.FORMATS.find(f => f.id === S.doc.page) || S.kit.FORMATS[0];
const dims = q => { const f = fmt(); return K.dimsFor(f.a, f.b, q); };
const phoneish = () => matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 900;
function sizeOk(q) { const d = dims(q); if (Math.max(d.w, d.h) > (E.maxSize || 4096)) return false; if (q > 1440 && phoneish()) return false; return true; }
function expPrefs() { try { return JSON.parse(localStorage.getItem('inkreel-export3d') || '{}') || {}; } catch (_) { return {}; } }

export function exportMenu() {
  if (S.playing) ops.play(false);
  const n = Math.max(1, Math.round(S.doc.dur * S.doc.fps));
  const items = [
    ['video', 'film', 'Video (MP4)', `What the camera films: ${S.doc.dur} s at ${S.doc.fps} fps, ${fmt().id}`],
    ['png', 'image', 'Picture (PNG)', `What the camera sees at ${fmtT(S.time)}`],
    ['glb', 'cube', '3D model (GLB)', 'For Blender, game engines and AR. Includes the movement.'],
    ['proj', 'file', 'Project file', 'Open it here again to keep editing'],
  ];
  K.modal(`<h2>Export</h2><p class="m">Save “${K.esc(S.doc.name)}” to your device.</p><div class="opts">${items.map(([k, i, t, s]) => `<button class="opt" data-x="${k}">${K.icon(i)}<span><b>${t}</b><small>${K.esc(s)}</small></span></button>`).join('')}</div><div class="prog" hidden><div class="bar"><i></i></div><small class="pt"></small></div><div class="acts"><button class="btn" data-close>Close</button></div>`, m => {
    m.querySelectorAll('.opt').forEach(b => b.onclick = async () => {
      const k = b.dataset.x;
      if (k === 'video' || k === 'png') { exportOptions(k); return; }
      const all = m.querySelectorAll('.opt'), pr = m.querySelector('.prog'), bar = pr.querySelector('i'), pt = pr.querySelector('.pt');
      all.forEach(o => o.disabled = true); pr.hidden = false; bar.style.width = '30%'; pt.textContent = 'Preparing…';
      try { const ok = k === 'glb' ? await exportGlb() : await exportProject(); bar.style.width = '100%'; pt.textContent = ok ? 'Done' : 'Not saved'; }
      catch (e) { pt.textContent = 'Export failed: ' + String(e && e.message || e); }
      all.forEach(o => o.disabled = false);
    });
  });
  void n;
}

function exportOptions(kind) {
  const pf = expPrefs(), n = Math.max(1, Math.round(S.doc.dur * S.doc.fps)), fps = S.doc.fps;
  let size = SIZES.includes(pf[kind]) && sizeOk(pf[kind]) ? pf[kind] : 1080, busy = false;
  if (!sizeOk(size)) size = SIZES.filter(sizeOk).pop() || 480;
  const bad = new Set(SIZES.filter(q => !sizeOk(q)));
  let noVideo = kind === 'video' && !('VideoEncoder' in window);
  const title = kind === 'video' ? 'Video (MP4)' : 'Picture (PNG)';
  const sub = kind === 'video' ? `“${K.esc(S.doc.name)}”, ${S.doc.dur} seconds at ${fps} fps, through the camera` : `What the camera sees at ${fmtT(S.time)}`;
  K.modal(`<button class="back" id="xBack">${K.icon('left')}All export options</button><h2>${title}</h2><p class="m">${sub}</p>
   <h4 class="mh">Size</h4><div class="seg" id="xSize" role="radiogroup" aria-label="Size">${SIZES.map(v => `<button role="radio" data-v="${v}" aria-checked="false">${K.qName(v)}</button>`).join('')}</div><p class="qinfo" id="xInfo"></p>
   <div class="prog" hidden style="margin-top:16px"><div class="bar"><i></i></div><small class="pt"></small></div>
   <div class="acts"><button class="btn" data-close id="xClose">Close</button><button class="btn pri" id="xGo">${K.icon('dl')}Export</button></div>`, m => {
    const go = m.querySelector('#xGo'), info = m.querySelector('#xInfo'), pr = m.querySelector('.prog'), bar = pr.querySelector('i'), pt = pr.querySelector('.pt');
    let cancel = false;
    const paint = () => {
      m.querySelectorAll('#xSize button').forEach(b => { const v = +b.dataset.v; b.setAttribute('aria-checked', String(v === size)); b.disabled = busy || bad.has(v); b.title = bad.has(v) ? 'Too big for this device' : ''; });
      const d = dims(size);
      let t = `<b>${d.w} × ${d.h}</b> pixels, ${fmt().id} ${fmt().name.toLowerCase()}.`;
      if (noVideo) t = 'Video export needs a newer browser, such as Chrome, Edge, Safari 17 or Firefox 130. You can export pictures instead.';
      else if (kind === 'video' && size >= 1440) t += '<span class="note">Big videos take a while to make. Keep this tab open until it’s done.</span>';
      if (bad.size && !noVideo) t += `<span class="note">${[...bad].map(K.qName).join(' and ')} ${bad.size > 1 ? 'are' : 'is'} too big for this device.</span>`;
      info.innerHTML = t;
      go.disabled = busy || noVideo || bad.has(size);
      m.querySelector('#xClose').textContent = busy ? 'Stop' : 'Close';
    };
    m.querySelector('#xSize').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) { size = +b.dataset.v; paint(); } };
    m.querySelector('#xBack').onclick = () => { if (!busy) exportMenu(); };
    m.querySelector('#xClose').onclick = () => { if (busy) cancel = true; else K.closeModal(); };
    if (kind === 'video' && !noVideo) {
      Promise.all(SIZES.map(async v => { const d = dims(v); if (!await K.pickCodec(d.w, d.h, fps)) bad.add(v); })).then(() => {
        if (bad.size === SIZES.length) noVideo = true;
        else if (bad.has(size)) size = SIZES.filter(v => !bad.has(v) && v <= size).pop() || SIZES.find(v => !bad.has(v));
        if (document.body.contains(go)) paint();
      });
    }
    go.onclick = async () => {
      busy = true; cancel = false; paint(); pr.hidden = false; bar.style.width = '2%'; pt.textContent = 'Preparing…';
      try { localStorage.setItem('inkreel-export3d', JSON.stringify({ ...expPrefs(), [kind]: size })); } catch (_) {}
      const step = f => { bar.style.width = Math.max(2, Math.round(f * 100)) + '%'; pt.textContent = `Making frame ${Math.min(n, Math.round(f * n))} of ${n}`; };
      try {
        const r = kind === 'video' ? await exportVideo(size, step, () => cancel) : await exportPng(size);
        bar.style.width = '100%';
        pt.textContent = r === 'stopped' ? 'Stopped' : r === 'vp9' ? 'Done. This video uses the VP9 format: it plays in browsers and on Android, but some Apple apps can’t open it.' : r ? 'Done' : 'Not saved';
      } catch (e) { pt.textContent = 'Export failed: ' + String(e && e.message || e); }
      busy = false; paint();
    };
    paint();
  }, 'sheet-lg');
}

async function exportPng(q) {
  const d = dims(q);
  let c;
  beginShot(d.w, d.h);
  try { c = shot(); } finally { endShot(); }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return K.saveFile(`${fname()}-${(Math.round(S.time * 100) / 100).toString().replace('.', '_')}s-${K.qName(q)}.png`, blob);
}

async function exportVideo(q, prog, stopped) {
  const { w, h } = dims(q), fps = S.doc.fps, n = Math.max(1, Math.round(S.doc.dur * fps));
  const pick = await K.pickCodec(w, h, fps);
  if (!pick) throw new Error('This size isn’t supported for video on this device. Try a smaller size.');
  const { Muxer, ArrayBufferTarget } = await K.muxLib();
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: pick.mux, width: w, height: h, frameRate: fps }, fastStart: 'in-memory' });
  let fail = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (e) { fail = e; } }, error: e => { fail = e; } });
  enc.configure(pick.config);
  const keep = S.time, dur = 1e6 / fps, keyEvery = Math.max(1, Math.round(fps * 2));
  beginShot(w, h);
  try {
    for (let k = 0; k < n; k++) {
      if (fail) throw fail;
      if (stopped()) return 'stopped';
      evalAt(Math.min(k / fps, S.doc.dur), E.rt);
      const c = shot();
      const vf = new VideoFrame(c, { timestamp: Math.round(k * dur), duration: Math.round(dur), alpha: 'discard' });
      enc.encode(vf, { keyFrame: k % keyEvery === 0 }); vf.close();
      while (enc.encodeQueueSize > 3 && !fail) await new Promise(r => setTimeout(r, 4));
      prog((k + 1) / n);
      if (k % 2 === 1) await new Promise(r => setTimeout(r, 0));
    }
    await enc.flush();
    if (fail) throw fail;
  } finally {
    if (enc.state !== 'closed') enc.close();
    endShot();
    ops.setTime(keep);
  }
  muxer.finalize();
  const ok = await K.saveFile(`${fname()}-${K.qName(q)}.mp4`, new Blob([muxer.target.buffer], { type: 'video/mp4' }));
  return ok && pick.mux === 'vp9' ? 'vp9' : ok;
}

async function exportGlb() {
  const T = S.T, keep = S.time;
  evalAt(0, E.rt);
  const hidden = [];
  E.content.traverse(o => { if (o.userData.helper && o.visible) { o.visible = false; hidden.push(o); } });
  let glb;
  try {
    E.content.updateMatrixWorld(true);
    const clip = bakeClip(E.rt, obj => obj.uuid);
    glb = await new T.GLTFExporter().parseAsync(E.content, { binary: true, onlyVisible: true, animations: clip ? [clip] : [], maxTextureSize: 2048 });
  } finally {
    hidden.forEach(o => { o.visible = true; });
    ops.setTime(keep);
  }
  return K.saveFile(fname() + '.glb', new Blob([glb], { type: 'model/gltf-binary' }));
}

export function initFiles(kit) {
  K = kit;
  on('changed', () => { if (S.sampleUntouched) { S.sampleUntouched = false; emit('sampleTouched'); } saveSoon(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.doc && saveT) saveNow(); });
}
