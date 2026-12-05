// Everything that changes the scene goes through here, so undo, saving and the panels stay in step.
import { S, emit, byId, primary, kids, descendants, uid, r4, clamp, fmtT } from './state.js';
import { E, invalidate, shotCam, dropPoint, setCamView } from './engine.js';
import { applyWorld, lightShadows } from './world.js';
import { build, refresh, newObject, isLight, parseAsset, readPose } from './objects.js';
import { hasKeys, evalAt, writeBack, touched, sample } from './anim.js';
import { PROPS, propRoom } from './props.js';

/* ---------- undo ---------- */
const undo = [], redo = [];
let snap = '';
export function resetHistory() { undo.length = 0; redo.length = 0; snap = JSON.stringify(S.doc); emit('history'); }
export function commit() {
  const s = JSON.stringify(S.doc);
  if (s === snap) return;
  undo.push(snap); if (undo.length > 150) undo.shift();
  redo.length = 0; snap = s;
  emit('history'); emit('changed');
}
export const canUndo = () => undo.length > 0, canRedo = () => redo.length > 0;
export function doUndo() { if (!undo.length || S.playing) return; redo.push(snap); snap = undo.pop(); restore(); }
export function doRedo() { if (!redo.length || S.playing) return; undo.push(snap); snap = redo.pop(); restore(); }
function restore() {
  S.doc = JSON.parse(snap);
  rebuildAll(); applyWorld(); setTime(S.time);
  emit('history'); emit('changed'); emit('selection');
}

/* ---------- building the three.js scene from the data ---------- */
function disposeTree(obj) {
  obj.traverse(c => {
    if (c.userData.oid && c.material && !c.userData.shared && c.isMesh && !c.userData.fromAsset) {
      (Array.isArray(c.material) ? c.material : [c.material]).forEach(m => m.dispose && m.dispose());
    }
  });
}
export function rebuildAll() {
  E.tc.detach();
  for (const obj of E.content.children.slice()) { disposeTree(obj); E.content.remove(obj); }
  E.rt.clear();
  const done = new Set(), list = S.doc.objects;
  const place = o => {
    if (done.has(o.id)) return; done.add(o.id);
    if (o.parent && !byId(o.parent)) o.parent = null;
    if (o.parent) place(byId(o.parent));
    const obj = build(o); E.rt.set(o.id, obj);
    (o.parent ? E.rt.get(o.parent) : E.content).add(obj);
  };
  list.forEach(place);
  S.sel = S.sel.filter(id => byId(id));
  if (S.joint && !(primary() && primary().type === 'character')) S.joint = null;
  evalAt(S.time, E.rt);
  if (S.camView) setCamView(true); // the camera object was rebuilt: look through the new one
  lightShadows();
  attachGizmo(); invalidate();
}

/** After an object's settings change (colour, text, light…), update it in place or rebuild it. */
export function objectChanged(o) {
  const obj = E.rt.get(o.id);
  if (!obj) return;
  if (!refresh(o, obj)) {
    const parent = obj.parent, fresh = build(o);
    for (const c of obj.children.slice()) if (c.userData.oid && c.userData.oid !== o.id) fresh.add(c);
    disposeTree(obj); parent.remove(obj); parent.add(fresh); E.rt.set(o.id, fresh);
    if (hasKeys(o)) evalAt(S.time, E.rt);
    attachGizmo();
  }
  if (isLight(o.type)) lightShadows();
  invalidate();
}

/* ---------- selection and the handles ---------- */
export function select(ids, opts = {}) {
  S.sel = ids.filter(id => byId(id));
  S.world = !!opts.world;
  if (!opts.keepJoint) S.joint = null;
  attachGizmo(); invalidate();
  emit('selection');
}
export function attachGizmo() {
  const T = S.T, tc = E.tc, o = primary();
  tc.setTranslationSnap(S.snap ? .25 : null);
  tc.setRotationSnap(S.snap ? Math.PI / 12 : null);
  tc.setScaleSnap(S.snap ? .1 : null);
  let target = o && E.rt.get(o.id);
  if (!o || !target || !o.vis || S.playing || (S.camView && o.type === 'camera')) { tc.detach(); invalidate(); return; }
  if (o.type === 'character' && S.pose) {
    if (S.joint && target.userData.joints) { tc.setMode('rotate'); tc.setSpace('local'); tc.attach(target.userData.joints[S.joint]); }
    else tc.detach();
    invalidate(); return;
  }
  let mode = S.mode;
  if ((o.type === 'camera' || isLight(o.type)) && mode === 'scale') mode = 'translate';
  if (o.type === 'lamp' && mode === 'rotate') mode = 'translate';
  tc.setMode(mode); tc.setSpace(mode === 'translate' ? 'world' : 'local');
  tc.attach(target);
  invalidate();
}

/** Save the pose of the edited object after a drag or a typed number. On an animated object this adds or updates a key. */
export function settle(o, tell = true) {
  const obj = E.rt.get(o.id);
  if (!obj) return null;
  const n = (o.keys || []).length, how = writeBack(o, obj);
  commit();
  if (tell && how === 'key' && o.keys.length > n) S.kit.toast(`New key for ${o.name} at ${fmtT(S.time)}`);
  return how;
}

/* ---------- time ---------- */
export function setTime(t) {
  S.time = clamp(t, 0, S.doc.dur);
  evalAt(S.time, E.rt);
  invalidate(); emit('time');
}
export function play(on) {
  if (on === S.playing) return;
  S.playing = on;
  if (on && S.time >= S.doc.dur - 1e-6) S.time = 0;
  if (E.camOrbit) E.camOrbit.enabled = !on && S.camView;
  attachGizmo(); emit('playing');
}

/* ---------- adding and removing ---------- */
const LIGHT_LIMIT = 8;
export function addObject(type, extra) {
  if (isLight(type) && S.doc.objects.filter(o => isLight(o.type)).length >= LIGHT_LIMIT) { S.kit.toast(`A scene can have up to ${LIGHT_LIMIT} lamps and spotlights`); return null; }
  const o = newObject(type, extra);
  const on = type === 'prop' ? onSurface(o) : null;
  if (on) { o.pos = [r4(on.x), r4(on.y), r4(on.z)]; o._on = on.name; }
  else { const spot = freeSpot(type, o); o.pos[0] = r4(spot.x); o.pos[2] = r4(spot.z + (type === 'spot' ? 2 : 0)); }
  o.name = uniqueName(o.name);
  S.doc.objects.push(o);
  const obj = build(o); E.rt.set(o.id, obj); E.content.add(obj);
  if (isLight(type)) lightShadows();
  S.landedOn = o._on || null; delete o._on; // just for the message; not part of the scene
  commit(); select([o.id]);
  return o;
}

/** Room each new thing needs on the floor, roughly (metres from its middle). */
const ROOM = { plane: 1.42, text: .8, torus: .55, character: .4, model: .9 };
/** The nearest clear patch of floor to the middle of the view, so new things don't land inside others. */
function freeSpot(type, o) {
  const T = S.T, p = dropPoint();
  if (isLight(type)) return p;
  const def = type === 'prop' && PROPS[o.prop.kind];
  if (def && def.size[1] < .2) return p; // rugs, roads and water go under things, so they can overlap
  const need = def ? propRoom(o.prop.kind) : ROOM[type] ?? .55, box = new T.Box3(), v = new T.Vector3();
  const taken = [];
  for (const o of S.doc.objects) {
    if (o.parent || o.type === 'camera' || isLight(o.type) || !o.vis) continue;
    const obj = E.rt.get(o.id); if (!obj) continue;
    box.setFromObject(obj); if (box.isEmpty()) continue;
    const c = box.getCenter(new T.Vector3()), s = box.getSize(v);
    taken.push({ x: c.x, z: c.z, r: Math.max(.2, Math.hypot(s.x, s.z) / 2) });
  }
  const free = (x, z) => taken.every(t => Math.hypot(t.x - x, t.z - z) >= t.r + need + .08);
  for (let ring = 0; ring < 18; ring++) {
    const rad = ring * .5, steps = ring ? Math.max(6, Math.round(2 * Math.PI * rad / .5)) : 1;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2 + ring * .7, x = p.x + Math.cos(a) * rad, z = p.z + Math.sin(a) * rad;
      if (free(x, z)) return { x, z };
    }
  }
  return p;
}

/* ---------- resting things on surfaces ---------- */
/** Solid, visible scene meshes a downward ray can land on (not lights, cameras or helpers), minus `skip`'s own parts. */
function solids(skip) {
  const out = [], own = new Set(skip ? [skip.id, ...descendants(skip.id)] : []);
  for (const o of S.doc.objects) {
    if (own.has(o.id) || !o.vis || o.type === 'camera' || isLight(o.type)) continue;
    const obj = E.rt.get(o.id); if (!obj) continue;
    let shown = true; for (let p = obj; p && p !== E.content; p = p.parent) if (!p.visible) shown = false;
    if (!shown) continue;
    obj.traverse(c => { if (c.isMesh && c.visible && (c.layers.mask & 1) && c.userData.oid === o.id) out.push(c); });
  }
  return out;
}
const DOWN = () => new S.T.Vector3(0, -1, 0);
function firstHit(x, y, z, meshes) {
  E.ray.set(new S.T.Vector3(x, y, z), DOWN()); E.ray.near = 0; E.ray.far = 1000;
  const h = E.ray.intersectObjects(meshes, false)[0];
  E.ray.far = Infinity;
  return h || null;
}

/** When a table, desk, counter or plate is selected, small new things land on it. */
function onSurface(o) {
  if (S.sel.length !== 1) return null;
  const s = byId(S.sel[0]), sd = s && s.type === 'prop' && PROPS[s.prop.kind], nd = PROPS[o.prop.kind];
  if (!sd || !sd.top || !nd) return null;
  const T = S.T, obj = E.rt.get(s.id); if (!obj) return null;
  const b = new T.Box3().setFromObject(obj), sz = b.getSize(new T.Vector3()), c = b.getCenter(new T.Vector3());
  const r = Math.max(nd.size[0], nd.size[2]) / 2;
  if (r * 2 > Math.min(sz.x, sz.z) * .92) return null; // too big to sit on it
  const meshes = solids(null), from = b.max.y + 2;
  const ok = (x, z) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => { const h = firstHit(x + dx, from, z + dz, meshes); return h && h.object.userData.oid === s.id; });
  for (let ring = 0; ring < 8; ring++) {
    const rad = ring * .08, steps = ring ? Math.max(6, Math.round(2 * Math.PI * rad / .08)) : 1;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2, x = c.x + Math.cos(a) * rad, z = c.z + Math.sin(a) * rad;
      if (ok(x, z)) { const h = firstHit(x, from, z, meshes); return { x, y: h.point.y, z, name: s.name }; }
    }
  }
  return null;
}

/** Let the selected things fall straight down until they rest on the floor or on whatever is under them. */
export function dropSelected() {
  const T = S.T, ids = S.sel.filter(id => { const o = byId(id); return o && o.type !== 'camera' && !isLight(o.type); });
  if (!ids.length) return;
  const names = [];
  for (const id of ids) {
    const o = byId(id), obj = E.rt.get(id); if (!obj) continue;
    obj.updateMatrixWorld(true);
    const b = new T.Box3().setFromObject(obj); if (b.isEmpty()) continue;
    const meshes = solids(o), c = b.getCenter(new T.Vector3()), sz = b.getSize(new T.Vector3());
    let best = null, on = null;
    for (const [fx, fz] of [[0, 0], [-.3, -.3], [.3, -.3], [-.3, .3], [.3, .3]]) {
      const h = firstHit(c.x + fx * sz.x, b.max.y + .001, c.z + fz * sz.z, meshes);
      if (h && (best === null || h.point.y > best)) { best = h.point.y; on = h.object.userData.oid; }
    }
    if (best === null) { best = 0; on = null; }
    const dy = best - b.min.y;
    if (Math.abs(dy) < 1e-4) { names.push(null); continue; }
    const w = obj.getWorldPosition(new T.Vector3()); w.y += dy;
    if (obj.parent) obj.parent.worldToLocal(w);
    obj.position.copy(w);
    writeBack(o, obj);
    const under = on && byId(on);
    names.push(under ? under.name : 'the floor');
  }
  commit(); invalidate(); emit('selection');
  const moved = names.filter(Boolean);
  if (!moved.length) S.kit.toast(ids.length > 1 ? 'They are already resting on something.' : 'It is already resting on something.');
  else S.kit.toast(ids.length > 1 ? `Dropped ${moved.length} thing${moved.length > 1 ? 's' : ''} down` : `Dropped onto ${moved[0]}`);
}

export function uniqueName(base) {
  const names = new Set(S.doc.objects.map(o => o.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}

export function removeSelected() {
  const cam = S.doc.objects.find(o => o.type === 'camera');
  let ids = S.sel.filter(id => !cam || id !== cam.id);
  if (S.sel.length && !ids.length) { S.kit.toast('The camera stays: it films your scene'); return; }
  if (!ids.length) return;
  const all = new Set(); ids.forEach(id => { all.add(id); descendants(id).forEach(d => all.add(d)); });
  if (cam) all.delete(cam.id);
  const n = all.size;
  S.doc.objects = S.doc.objects.filter(o => !all.has(o.id));
  if (cam && all.has(cam.parent)) cam.parent = null;
  S.sel = []; S.joint = null;
  rebuildAll(); commit(); emit('selection');
  S.kit.toast(n > 1 ? `Deleted ${n} things. Undo brings them back.` : 'Deleted. Undo brings it back.');
}

export function duplicateSelected() {
  const tops = topLevel(S.sel).filter(id => byId(id).type !== 'camera');
  if (!tops.length) return;
  const made = [];
  for (const id of tops) {
    const map = new Map(), group = [id, ...descendants(id)];
    group.forEach(g => map.set(g, uid('o')));
    for (const g of group) {
      const src = byId(g), c = JSON.parse(JSON.stringify(src));
      c.id = map.get(g); c.parent = g === id ? src.parent : map.get(src.parent);
      if (g === id) {
        c.name = uniqueName(src.name);
        c.pos[0] = r4(c.pos[0] + .8);
        for (const k of c.keys || []) k.p[0] = r4(k.p[0] + .8);
      }
      S.doc.objects.push(c);
    }
    made.push(map.get(id));
  }
  rebuildAll(); commit(); select(made);
}

/** Of a set of ids, only those whose parent isn't also in the set. */
function topLevel(ids) { const set = new Set(ids); return ids.filter(id => { for (let p = byId(id).parent; p; p = byId(p).parent) if (set.has(p)) return false; return true; }); }

export function groupSelected() {
  const T = S.T, tops = topLevel(S.sel).filter(id => byId(id).type !== 'camera');
  if (tops.length < 2) { S.kit.toast('Select two or more things first (Shift + click), then group them'); return; }
  const parent = byId(tops[0]).parent;
  if (tops.some(id => byId(id).parent !== parent)) { S.kit.toast('Those things are in different groups. Pick things from the same group.'); return; }
  const c = new T.Vector3();
  tops.forEach(id => c.add(E.rt.get(id).position)); c.divideScalar(tops.length);
  const g = newObject('group'); g.name = uniqueName('Group'); g.parent = parent; g.pos = [r4(c.x), r4(c.y), r4(c.z)];
  S.doc.objects.push(g);
  for (const id of tops) {
    const o = byId(id); o.parent = g.id;
    o.pos = [r4(o.pos[0] - c.x), r4(o.pos[1] - c.y), r4(o.pos[2] - c.z)];
    for (const k of o.keys || []) k.p = [r4(k.p[0] - c.x), r4(k.p[1] - c.y), r4(k.p[2] - c.z)];
    touched(o);
  }
  rebuildAll(); commit(); select([g.id]);
  S.kit.toast(`Grouped ${tops.length} things. They now move together.`);
}

export function ungroupSelected() {
  const T = S.T, g = primary();
  if (!g || g.type !== 'group') return;
  const gObj = E.rt.get(g.id), Mg = new T.Matrix4().compose(gObj.position, gObj.quaternion, gObj.scale);
  const mat = (p, r, s) => new T.Matrix4().compose(new T.Vector3().fromArray(p), new T.Quaternion().fromArray(r), new T.Vector3().fromArray(s));
  const put = (M, into) => { const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(); M.decompose(p, q, s); into.p = p.toArray().map(r4); into.r = q.toArray().map(r4); into.s = s.toArray().map(r4); };
  const ch = kids(g.id);
  for (const o of ch) {
    const b = {}; put(Mg.clone().multiply(mat(o.pos, o.rot, o.scl)), b); o.pos = b.p; o.rot = b.r; o.scl = b.s;
    for (const k of o.keys || []) { const n = {}; put(Mg.clone().multiply(mat(k.p, k.r, k.s)), n); k.p = n.p; k.r = n.r; k.s = n.s; }
    o.parent = g.parent; touched(o);
  }
  S.doc.objects = S.doc.objects.filter(o => o.id !== g.id);
  rebuildAll(); commit(); select(ch.map(o => o.id));
  if (hasKeys(g)) S.kit.toast('Ungrouped. The group’s own movement was removed.');
}

/* ---------- characters ---------- */
export function applyPoseTo(o, pose) {
  const obj = E.rt.get(o.id);
  if (!obj || !obj.userData.joints) return;
  for (const j in pose) obj.userData.joints[j].quaternion.fromArray(pose[j]);
  return settle(o);
}

/* ---------- camera ---------- */
export function cameraToView() {
  const c = S.doc.objects.find(o => o.type === 'camera'), cam = c && E.rt.get(c.id);
  if (!cam) return;
  cam.position.copy(E.edCam.position); cam.quaternion.copy(E.edCam.quaternion); cam.scale.set(1, 1, 1);
  const how = settle(c, false);
  S.kit.toast(how === 'key' ? `The camera films this view from ${fmtT(S.time)} (key saved)` : 'The camera now films this view');
}

export { sample, readPose, shotCam, parseAsset };
