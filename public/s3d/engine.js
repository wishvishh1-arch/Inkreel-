// The 3D viewport: renderer, the editor view, looking through the scene camera, move/turn/resize handles and picking.
import { S, emit, byId } from './state.js';
import { initWorld, applyWorld, followCamera, world } from './world.js';
import { updateFrustum } from './objects.js';

export const E = { dirty: true, rect: { x: 0, y: 0, w: 1, h: 1 }, rt: new Map() };
export const invalidate = () => { E.dirty = true; };
S.invalidate = invalidate;

export function initEngine(canvas) {
  const T = S.T, coarse = matchMedia('(pointer:coarse)').matches;
  const r = E.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
  r.toneMapping = T.NeutralToneMapping; r.toneMappingExposure = 1;
  const gl = r.getContext();
  E.maxSize = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS), r.capabilities.maxTextureSize);

  const sc = E.scene = new T.Scene();
  E.content = new T.Group(); E.content.name = 'Inkreel scene'; sc.add(E.content);
  initWorld(sc, r);

  const grid = E.grid = new T.GridHelper(40, 40, 0x7c7a76, 0x7c7a76);
  grid.material.transparent = true; grid.material.opacity = .32; grid.material.depthWrite = false; grid.material.fog = true;
  grid.position.y = .004; grid.layers.set(1); sc.add(grid);

  E.selBox = new T.BoxHelper(undefined, 0x3d6fe0); E.selBox.material.depthTest = false; E.selBox.material.transparent = true; E.selBox.material.opacity = .7;
  E.selBox.layers.set(1); E.selBox.visible = false; E.selBox.renderOrder = 5; sc.add(E.selBox);

  E.edCam = new T.PerspectiveCamera(42, 1, .05, 2000);
  E.edCam.layers.enable(1);
  E.edCam.position.set(5.5, 3.6, 7.5);
  E.orbit = new T.OrbitControls(E.edCam, canvas);
  E.orbit.target.set(0, .9, 0); E.orbit.enableDamping = true; E.orbit.dampingFactor = .14; E.orbit.maxDistance = 400; E.orbit.minDistance = .2;
  E.orbit.addEventListener('change', invalidate);
  E.orbit.addEventListener('end', () => emit('viewMoved'));
  E.orbit.update();

  // in Camera view the same gestures move the scene camera itself
  E.camOrbit = null;

  E.tc = new T.TransformControls(E.edCam, canvas);
  E.tc.setSize(coarse ? 1.25 : .95);
  sc.add(E.tc.getHelper());
  E.tc.addEventListener('dragging-changed', e => {
    E.orbit.enabled = !e.value && !S.camView;
    if (E.camOrbit) E.camOrbit.enabled = !e.value && S.camView;
    emit(e.value ? 'gizmoStart' : 'gizmoEnd');
  });
  E.tc.addEventListener('objectChange', () => emit('gizmoMove'));
  E.tc.addEventListener('change', invalidate);

  E.ray = new T.Raycaster(); E.ray.layers.enableAll();

  const box = canvas.parentElement;
  new ResizeObserver(() => { resize(); }).observe(box);
  resize();

  // a tap or click that doesn't drag picks what's under it
  let down = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) { down = null; return; }
    down = { x: e.clientX, y: e.clientY, gizmo: E.tc.dragging || (E.tc.axis !== null && E.tc.object), multi: e.pointerType === 'touch' ? 0 : 1 };
  });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const d = Math.hypot(e.clientX - down.x, e.clientY - down.y), g = down.gizmo;
    down = null;
    if (d < 6 && !g && !E.tc.dragging) pick(e);
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
}

function resize() {
  const box = E.renderer.domElement.parentElement, w = Math.max(1, box.clientWidth), h = Math.max(1, box.clientHeight);
  E.renderer.setSize(w, h, false);
  E.renderer.domElement.style.width = w + 'px'; E.renderer.domElement.style.height = h + 'px';
  E.vw = w; E.vh = h;
  invalidate();
}

export const shotCam = () => { const c = S.doc && S.doc.objects.find(o => o.type === 'camera'); return c ? E.rt.get(c.id) : null; };
export const pageAspect = () => { const f = S.kit.FORMATS.find(x => x.id === S.doc.page) || S.kit.FORMATS[0]; return f.a / f.b; };

/** Where the camera's picture sits inside the viewport when looking through it. */
function letterbox() {
  const a = pageAspect(), pad = 16, W = E.vw - pad * 2, H = E.vh - pad * 2;
  let w = W, h = W / a; if (h > H) { h = H; w = H * a; }
  return { x: (E.vw - w) / 2, y: (E.vh - h) / 2, w, h };
}

export function render() {
  const r = E.renderer, cam = shotCam(), a = pageAspect();
  if (cam) { cam.aspect = a; cam.updateProjectionMatrix(); updateFrustum(cam, a); cam.userData.frustum.parent.visible = !S.camView; }
  if (S.camView && cam) {
    const b = E.rect = letterbox(), H = E.vh;
    r.setScissorTest(true);
    r.setViewport(0, 0, E.vw, E.vh); r.setScissor(0, 0, E.vw, E.vh);
    r.setClearColor(0x111114, 1); r.clear();
    r.setViewport(b.x, H - b.y - b.h, b.w, b.h); r.setScissor(b.x, H - b.y - b.h, b.w, b.h);
    followCamera(cam);
    E.selBox.visible = false;
    r.render(E.scene, cam);
    r.setScissorTest(false);
  } else {
    E.rect = { x: 0, y: 0, w: E.vw, h: E.vh };
    E.edCam.aspect = E.vw / E.vh; E.edCam.updateProjectionMatrix();
    r.setViewport(0, 0, E.vw, E.vh);
    followCamera(E.edCam);
    updateSelBox();
    r.render(E.scene, E.edCam);
  }
}

function updateSelBox() {
  const o = S.sel.length ? byId(S.sel[S.sel.length - 1]) : null;
  let target = o && E.rt.get(o.id);
  if (target && S.pose && S.joint && target.userData.joints) target = target.userData.joints[S.joint];
  if (target && o && o.type !== 'camera' && o.type !== 'lamp' && o.type !== 'spot' && target.visible) {
    E.selBox.setFromObject(target); E.selBox.visible = true;
  } else E.selBox.visible = false;
}

/* ---------- loop ---------- */
let last = 0;
function loop(now) {
  if (!S.active) { E.raf = 0; return; }
  E.raf = requestAnimationFrame(loop);
  const dt = Math.min(.25, (now - last) / 1000 || 0); last = now;
  if (E.busy) return; // an export is using the renderer
  if (S.playing) emit('frame', dt);
  const m1 = E.orbit.enabled && E.orbit.update();
  const m2 = E.camOrbit && E.camOrbit.enabled && E.camOrbit.update();
  if (E.dirty || m1 || m2 || S.playing || E.tc.dragging) { E.dirty = false; render(); }
}
export function startLoop() { if (!E.raf) { last = performance.now(); E.raf = requestAnimationFrame(loop); } }

/* ---------- views ---------- */
export function setCamView(on) {
  const T = S.T, cam = shotCam();
  S.camView = !!(on && cam);
  E.tc.camera = S.camView ? cam : E.edCam;
  if (S.camView) {
    if (!E.camOrbit) {
      E.camOrbit = new T.OrbitControls(cam, E.renderer.domElement);
      E.camOrbit.enableDamping = true; E.camOrbit.dampingFactor = .14;
      E.camOrbit.addEventListener('change', () => { invalidate(); emit('camMoved'); });
      E.camOrbit.addEventListener('end', () => emit('camMoveEnd'));
    }
    E.camOrbit.object = cam;
    const fwd = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const dist = Math.max(2, cam.position.distanceTo(E.orbit.target));
    E.camOrbit.target.copy(cam.position).addScaledVector(fwd, dist);
    E.camOrbit.enabled = !S.playing;
  } else if (E.camOrbit) E.camOrbit.enabled = false;
  E.orbit.enabled = !S.camView;
  if (S.camView && E.tc.object === cam) E.tc.detach();
  invalidate();
}

/** Point the 3D view (not the scene's camera) from `eye` at `at`. */
export function setEditView(eye, at) {
  E.orbit.target.set(...at); E.edCam.position.set(...eye); E.edCam.lookAt(E.orbit.target); E.orbit.update(); invalidate();
}

export function viewFrom(dir) {
  const T = S.T, t = E.orbit.target, d = E.edCam.position.distanceTo(t);
  const v = { front: [0, 0, 1], side: [1, 0, 0], top: [0, 1, .0001], home: [.55, .36, .75] }[dir];
  E.edCam.position.copy(t).add(new T.Vector3(...v).normalize().multiplyScalar(dir === 'home' ? Math.max(d, 6) : d));
  E.edCam.lookAt(t); E.orbit.update(); invalidate();
}

export function frameObject(obj) {
  const T = S.T, b = new T.Box3().setFromObject(obj);
  if (b.isEmpty()) b.setFromCenterAndSize(obj.getWorldPosition(new T.Vector3()), new T.Vector3(1, 1, 1));
  const c = b.getCenter(new T.Vector3()), r = Math.max(.4, b.getSize(new T.Vector3()).length() / 2);
  const dir = E.edCam.position.clone().sub(E.orbit.target).normalize();
  const dist = r / Math.sin(E.edCam.fov * Math.PI / 360) * 1.15;
  E.orbit.target.copy(c); E.edCam.position.copy(c).addScaledVector(dir, dist); E.orbit.update(); invalidate();
}

/** A point on the ground in front of the editor view, where new things appear. */
export function dropPoint() {
  const T = S.T, t = E.orbit.target.clone(); t.y = 0;
  if (S.camView) { const c = shotCam(); if (c) { const f = new T.Vector3(0, 0, -1).applyQuaternion(c.quaternion); const p = c.position.clone().addScaledVector(f, 4); p.y = 0; return p; } }
  return t;
}

/* ---------- picking ---------- */
function pick(e) {
  const T = S.T, rc = E.renderer.domElement.getBoundingClientRect(), b = E.rect;
  const x = e.clientX - rc.left, y = e.clientY - rc.top;
  if (x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h) { emit('pick', null, e); return; }
  const ndc = new T.Vector2(((x - b.x) / b.w) * 2 - 1, -((y - b.y) / b.h) * 2 + 1);
  const cam = S.camView ? shotCam() : E.edCam;
  E.ray.setFromCamera(ndc, cam);
  E.ray.layers.set(0); if (!S.camView) E.ray.layers.enable(1);
  const hits = E.ray.intersectObject(E.content, true).filter(h => {
    if (!h.object.userData.oid) return false;
    if (h.object.isLineSegments || h.object.isLine || h.object.isPoints) return false;
    for (let o = h.object; o; o = o.parent) if (!o.visible) return false;
    if (S.camView && h.object.userData.helper) return false;
    return true;
  });
  if (!hits.length) { emit('pick', null, e); return; }
  const h = hits[0];
  emit('pick', { oid: h.object.userData.oid, joint: h.object.userData.joint || null, point: h.point }, e);
}

/* ---------- export rendering ---------- */
// beginShot sizes the renderer once, shot() draws one picture through the scene camera, endShot puts everything back.
export function beginShot(w, h) {
  const T = S.T, r = E.renderer;
  const st = E.shot = { w, h, prevPR: r.getPixelRatio(), prev: r.getSize(new T.Vector2()), hidden: [] };
  E.busy = true;
  E.scene.traverse(o => { if (o.userData.helper && o.visible) { o.visible = false; st.hidden.push(o); } });
  st.tcv = E.tc.getHelper().visible; E.tc.getHelper().visible = false;
  st.sb = E.selBox.visible; E.selBox.visible = false;
  r.setPixelRatio(1); r.setSize(w, h, false); r.setScissorTest(false);
  st.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  st.ctx = st.canvas.getContext('2d');
}
export function shot() {
  const st = E.shot, r = E.renderer, cam = shotCam();
  r.setViewport(0, 0, st.w, st.h);
  cam.aspect = st.w / st.h; cam.updateProjectionMatrix();
  followCamera(cam);
  r.render(E.scene, cam);
  st.ctx.drawImage(r.domElement, 0, 0, st.w, st.h, 0, 0, st.w, st.h);
  return st.canvas;
}
export function endShot() {
  const st = E.shot, r = E.renderer; if (!st) return;
  st.hidden.forEach(o => { o.visible = true; });
  E.tc.getHelper().visible = st.tcv; E.selBox.visible = st.sb;
  r.setPixelRatio(st.prevPR); r.setSize(st.prev.x, st.prev.y, false);
  E.shot = null; E.busy = false;
  invalidate();
}
export function renderShot(w, h) { beginShot(w, h); try { return shot(); } finally { endShot(); } }

export { applyWorld, world };
