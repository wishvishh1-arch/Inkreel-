// Builds three.js objects from scene data: shapes, text, characters, lights, the camera, groups and imported models.
import { S, uid, r4 } from './state.js';
import { loadFont } from './three.js';
import { PROPS, PROP_LIST, propDefaults, propIcon, buildProp, refreshProp } from './props.js';

export const PALETTE = ['#e8443a', '#3d6fe0', '#f2b705', '#7bb662', '#7b5ce0', '#ff8c42', '#2bb3a3', '#e05ca7'];

export const SHAPES = [
  ['box', 'Cube', 'cube'], ['sphere', 'Ball', 'sphere'], ['cylinder', 'Cylinder', 'cylinder'], ['cone', 'Cone', 'cone'],
  ['pyramid', 'Pyramid', 'pyramid'], ['torus', 'Donut', 'torus'], ['capsule', 'Capsule', 'capsule'], ['plane', 'Flat square', 'plane'],
];
const LIFT = { box: .5, sphere: .5, cylinder: .5, cone: .5, pyramid: .5, torus: .16, capsule: .55, plane: .005 };

export const FINISHES = [
  ['matte', 'Matte', 8], ['plastic', 'Plastic', 55], ['shiny', 'Shiny', 85], ['metal', 'Metal', 72],
  ['glass', 'Glass', 95], ['glow', 'Glow', 40], ['cartoon', 'Cartoon', 0],
];
export const finishDefault = f => (FINISHES.find(x => x[0] === f) || FINISHES[1])[2];

export const TYPE_NAMES = { box: 'Cube', sphere: 'Ball', cylinder: 'Cylinder', cone: 'Cone', pyramid: 'Pyramid', torus: 'Donut', capsule: 'Capsule', plane: 'Flat square', text: 'Text', character: 'Character', lamp: 'Lamp', spot: 'Spotlight', camera: 'Camera', group: 'Group', model: 'Model', prop: 'Object' };
export const TYPE_ICONS = { box: 'cube', sphere: 'sphere', cylinder: 'cylinder', cone: 'cone', pyramid: 'pyramid', torus: 'torus', capsule: 'capsule', plane: 'plane', text: 'text', character: 'person', lamp: 'bulb', spot: 'spot', camera: 'camera', group: 'group', model: 'import', prop: 'cube' };
/** The icon and the kind of thing, as shown in the scene list and the settings panel. */
export const objIcon = o => (o.type === 'prop' ? propIcon(o.prop.kind) : TYPE_ICONS[o.type] || 'cube');
export const objKind = o => (o.type === 'prop' ? (PROPS[o.prop.kind] || {}).name || 'Object' : TYPE_NAMES[o.type] || '');
export const isMeshType = t => SHAPES.some(s => s[0] === t) || t === 'text' || t === 'model';
export const isLight = t => t === 'lamp' || t === 'spot';

/* ---------- scene data ---------- */
let colourTurn = 0;
export function newObject(type, extra = {}) {
  const { prop, ...rest } = extra;
  const o = { id: uid('o'), type, name: TYPE_NAMES[type] || 'Object', parent: null, vis: true, pos: [0, 0, 0], rot: [0, 0, 0, 1], scl: [1, 1, 1], keys: [] };
  if (LIFT[type] != null) o.pos[1] = LIFT[type];
  if (isMeshType(type)) o.mat = { color: PALETTE[colourTurn++ % PALETTE.length], finish: 'plastic', shine: finishDefault('plastic') };
  if (type === 'text') { o.text = { value: 'Text', depth: .16, round: true }; o.pos[1] = 0; }
  if (type === 'character') o.char = { skin: '#f1c6a3', hair: '#3a2a22', top: '#3d6fe0', bottom: '#2f3340', shoes: '#e8443a', finish: 'clay', pose: poseData('stand') };
  if (type === 'lamp') { o.light = { color: '#ffd9a8', power: 60 }; o.pos = [0, 2.6, 0]; }
  if (type === 'spot') { o.light = { color: '#ffffff', power: 120, angle: 35 }; o.pos = [0, 3.6, 2]; o.rot = quatFromDeg(-60, 0, 0); }
  if (type === 'camera') { o.cam = { lens: 35 }; o.name = 'Camera'; }
  if (type === 'model') o.model = { asset: null, fit: 1, off: [0, 0, 0] };
  if (type === 'prop') {
    const kind = prop && PROPS[prop.kind] ? prop.kind : PROP_LIST[0], def = PROPS[kind];
    o.prop = { kind, cols: { ...propDefaults(kind), ...((prop && prop.cols) || {}) }, finish: (prop && prop.finish) || def.fin || 'clay' };
    o.name = def.name; if (def.lift) o.pos[1] = def.lift;
  }
  return Object.assign(o, rest);
}

export function quatFromDeg(x, y, z) {
  const q = new S.T.Quaternion().setFromEuler(new S.T.Euler(x * Math.PI / 180, y * Math.PI / 180, z * Math.PI / 180, 'XYZ'));
  return [r4(q.x), r4(q.y), r4(q.z), r4(q.w)];
}

/* ---------- geometry (shared, built once) ---------- */
const geoCache = {};
function geo(type) {
  if (geoCache[type]) return geoCache[type];
  const T = S.T;
  let g;
  switch (type) {
    case 'box': g = new T.RoundedBoxGeometry(1, 1, 1, 3, .045); break;
    case 'sphere': g = new T.SphereGeometry(.5, 64, 40); break;
    case 'cylinder': g = new T.CylinderGeometry(.5, .5, 1, 64); break;
    case 'cone': g = new T.ConeGeometry(.5, 1, 64); break;
    case 'pyramid': g = new T.ConeGeometry(.62, 1, 4).rotateY(Math.PI / 4).toNonIndexed(); g.computeVertexNormals(); break;
    case 'torus': g = new T.TorusGeometry(.36, .16, 32, 96).rotateX(Math.PI / 2); break;
    case 'capsule': g = new T.CapsuleGeometry(.3, .5, 12, 40); break;
    case 'plane': g = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); break;
  }
  return (geoCache[type] = g);
}

/* ---------- materials ---------- */
let toonRamp = null;
function ramp() {
  if (toonRamp) return toonRamp;
  const T = S.T, d = new Uint8Array([90, 170, 255]);
  toonRamp = new T.DataTexture(d, 3, 1, T.RedFormat);
  toonRamp.minFilter = toonRamp.magFilter = T.NearestFilter; toonRamp.needsUpdate = true;
  return toonRamp;
}

export function makeMaterial(m) {
  const T = S.T;
  if (m.finish === 'cartoon') return new T.MeshToonMaterial({ color: m.color, gradientMap: ramp() });
  const mat = new T.MeshPhysicalMaterial({ color: m.color });
  tuneMaterial(mat, m);
  return mat;
}

/** Update a material in place when only colour or shine changed (fast, no shader rebuild if the kind stays). */
export function tuneMaterial(mat, m) {
  mat.color.set(m.color);
  if (mat.isMeshToonMaterial) return;
  const shine = (m.shine ?? finishDefault(m.finish)) / 100;
  mat.roughness = Math.max(.02, 1 - shine);
  mat.metalness = m.finish === 'metal' ? 1 : 0;
  mat.clearcoat = m.finish === 'shiny' ? .8 : 0;
  mat.clearcoatRoughness = .08;
  const glass = m.finish === 'glass';
  mat.transmission = glass ? 1 : 0;
  mat.thickness = glass ? .6 : 0;
  mat.ior = 1.45;
  mat.emissive.set(m.finish === 'glow' ? m.color : '#000000');
  mat.emissiveIntensity = m.finish === 'glow' ? 2.2 : 1;
  mat.side = S.T.FrontSide;
  mat.needsUpdate = true;
}

/* ---------- text ---------- */
let font = null, fontWait = null;
export function fontReady() {
  if (font) return Promise.resolve(font);
  return (fontWait ||= loadFont().then(j => (font = new S.T.Font(j))).catch(() => { fontWait = null; return null; }));
}
function textGeometry(t) {
  const T = S.T;
  const value = (t.value || ' ').slice(0, 120);
  const g = new T.TextGeometry(value, {
    font, size: .5, depth: Math.max(.01, t.depth), curveSegments: 7,
    bevelEnabled: !!t.round, bevelThickness: .025, bevelSize: .018, bevelSegments: 4,
  });
  g.computeBoundingBox();
  const b = g.boundingBox;
  g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  g.computeBoundingBox();
  return g;
}

/* ---------- the character ---------- */
export const JOINTS = [
  ['hips', null, [0, .95, 0], 'Hips'], ['spine', 'hips', [0, .1, 0], 'Waist'], ['chest', 'spine', [0, .18, 0], 'Chest'],
  ['neck', 'chest', [0, .3, 0], 'Neck'], ['head', 'neck', [0, .08, 0], 'Head'],
  ['shoulderL', 'chest', [.2, .25, 0], 'Left shoulder'], ['elbowL', 'shoulderL', [0, -.29, 0], 'Left elbow'], ['wristL', 'elbowL', [0, -.26, 0], 'Left hand'],
  ['shoulderR', 'chest', [-.2, .25, 0], 'Right shoulder'], ['elbowR', 'shoulderR', [0, -.29, 0], 'Right elbow'], ['wristR', 'elbowR', [0, -.26, 0], 'Right hand'],
  ['hipL', 'hips', [.1, -.06, 0], 'Left hip'], ['kneeL', 'hipL', [0, -.43, 0], 'Left knee'], ['ankleL', 'kneeL', [0, -.41, 0], 'Left foot'],
  ['hipR', 'hips', [-.1, -.06, 0], 'Right hip'], ['kneeR', 'hipR', [0, -.43, 0], 'Right knee'], ['ankleR', 'kneeR', [0, -.41, 0], 'Right foot'],
];
export const jointName = j => (JOINTS.find(x => x[0] === j) || [, , , j])[3];

// [joint, shape, size, offset, colour part, scale]
const PARTS = [
  ['hips', 'rbox', [.32, .17, .2, .06], [0, -.02, 0], 'bottom'],
  ['spine', 'caps', [.125, .08], [0, .08, 0], 'top'],
  ['chest', 'rbox', [.38, .32, .22, .09], [0, .15, 0], 'top'],
  ['neck', 'cyl', [.05, .055, .1], [0, .03, 0], 'skin'],
  ['head', 'ball', [.13], [0, .12, 0], 'skin', [1, 1.12, 1.05]],
  ['head', 'cap', [.136, .6], [0, .124, -.006], 'hair', [1, 1.12, 1.06], [-26, 0, 0]],
  ['head', 'ball', [.021], [.048, .135, .118], 'eyes'], ['head', 'ball', [.021], [-.048, .135, .118], 'eyes'],
  ['shoulderL', 'caps', [.055, .17], [0, -.14, 0], 'top'], ['elbowL', 'caps', [.047, .16], [0, -.13, 0], 'skin'], ['wristL', 'ball', [.055], [0, -.06, 0], 'skin', [.85, 1.15, .62]],
  ['shoulderR', 'caps', [.055, .17], [0, -.14, 0], 'top'], ['elbowR', 'caps', [.047, .16], [0, -.13, 0], 'skin'], ['wristR', 'ball', [.055], [0, -.06, 0], 'skin', [.85, 1.15, .62]],
  ['hipL', 'caps', [.075, .28], [0, -.21, 0], 'bottom'], ['kneeL', 'caps', [.058, .29], [0, -.205, 0], 'bottom'], ['ankleL', 'rbox', [.11, .07, .24, .03], [0, -.015, .05], 'shoes'],
  ['hipR', 'caps', [.075, .28], [0, -.21, 0], 'bottom'], ['kneeR', 'caps', [.058, .29], [0, -.205, 0], 'bottom'], ['ankleR', 'rbox', [.11, .07, .24, .03], [0, -.015, .05], 'shoes'],
];
const partGeo = {};
function pgeo(kind, s) {
  const key = kind + s.join(',');
  if (partGeo[key]) return partGeo[key];
  const T = S.T;
  const g = kind === 'rbox' ? new T.RoundedBoxGeometry(s[0], s[1], s[2], 3, s[3])
    : kind === 'caps' ? new T.CapsuleGeometry(s[0], s[1], 10, 24)
    : kind === 'cyl' ? new T.CylinderGeometry(s[0], s[1], s[2], 24)
    : kind === 'cap' ? new T.SphereGeometry(s[0], 40, 20, 0, Math.PI * 2, 0, Math.PI * s[1])
    : new T.SphereGeometry(s[0], 40, 28);
  return (partGeo[key] = g);
}

export const POSES = {
  stand: { name: 'Stand', j: { shoulderL: [0, 0, 7], shoulderR: [0, 0, -7], elbowL: [-12, 0, 0], elbowR: [-12, 0, 0] } },
  tpose: { name: 'Arms out', j: { shoulderL: [0, 0, 88], shoulderR: [0, 0, -88] } },
  walk: { name: 'Step', j: { hipL: [-24, 0, 0], kneeL: [8, 0, 0], ankleL: [-6, 0, 0], hipR: [16, 0, 0], kneeR: [26, 0, 0], ankleR: [12, 0, 0], shoulderL: [22, 0, 6], elbowL: [-14, 0, 0], shoulderR: [-26, 0, -6], elbowR: [-32, 0, 0], spine: [4, 0, 0] } },
  walk2: { name: 'Other step', j: { hipR: [-24, 0, 0], kneeR: [8, 0, 0], ankleR: [-6, 0, 0], hipL: [16, 0, 0], kneeL: [26, 0, 0], ankleL: [12, 0, 0], shoulderR: [22, 0, -6], elbowR: [-14, 0, 0], shoulderL: [-26, 0, 6], elbowL: [-32, 0, 0], spine: [4, 0, 0] } },
  run: { name: 'Run', j: { spine: [12, 0, 0], hipL: [-58, 0, 0], kneeL: [32, 0, 0], hipR: [28, 0, 0], kneeR: [86, 0, 0], ankleR: [20, 0, 0], shoulderL: [48, 0, 10], elbowL: [-82, 0, 0], shoulderR: [-62, 0, -10], elbowR: [-88, 0, 0] } },
  wave: { name: 'Wave', j: { shoulderL: [0, 0, 7], elbowL: [-12, 0, 0], shoulderR: [0, 0, -148], elbowR: [0, 0, -34], wristR: [0, 0, -10], head: [0, -8, 4] } },
  cheer: { name: 'Cheer', j: { shoulderL: [0, 0, 152], shoulderR: [0, 0, -152], elbowL: [0, 0, 12], elbowR: [0, 0, -12], head: [-10, 0, 0] } },
  jump: { name: 'Jump', j: { spine: [-6, 0, 0], shoulderL: [-20, 0, 140], shoulderR: [-20, 0, -140], hipL: [-38, 0, 0], kneeL: [62, 0, 0], hipR: [-30, 0, 0], kneeR: [54, 0, 0], ankleL: [24, 0, 0], ankleR: [24, 0, 0] } },
  sit: { name: 'Sit', j: { hipL: [-88, 0, 4], hipR: [-88, 0, -4], kneeL: [88, 0, 0], kneeR: [88, 0, 0], shoulderL: [-30, 0, 8], shoulderR: [-30, 0, -8], elbowL: [-40, 0, 0], elbowR: [-40, 0, 0] } },
};
export function poseData(name) {
  const p = POSES[name] || POSES.stand, out = {};
  for (const [j] of JOINTS) { const e = p.j[j] || [0, 0, 0]; out[j] = quatFromDeg(e[0], e[1], e[2]); }
  return out;
}

const CHAR_ROUGH = { clay: .82, plastic: .32, cartoon: 0 };
export const CHAR_COLOURS = ['skin', 'hair', 'top', 'bottom', 'shoes'];
function charMaterial(color, finish) {
  const T = S.T;
  if (finish === 'cartoon') return new T.MeshToonMaterial({ color, gradientMap: ramp() });
  return new T.MeshPhysicalMaterial({ color, roughness: CHAR_ROUGH[finish] ?? .8, clearcoat: finish === 'plastic' ? .4 : 0, clearcoatRoughness: .2 });
}

function buildCharacter(o) {
  const T = S.T, root = new T.Group(), joints = {};
  const mats = { eyes: new T.MeshPhysicalMaterial({ color: '#16161c', roughness: .2, clearcoat: 1 }) };
  for (const k of CHAR_COLOURS) mats[k] = charMaterial(o.char[k] || '#3a2a22', o.char.finish);
  for (const [name, parent, off] of JOINTS) {
    const j = new T.Group(); j.name = name; j.position.fromArray(off); j.userData.joint = name;
    (parent ? joints[parent] : root).add(j); joints[name] = j;
  }
  for (const [jn, kind, size, off, part, scl, rot] of PARTS) {
    const m = new T.Mesh(pgeo(kind, size), mats[part]);
    m.position.fromArray(off); if (scl) m.scale.fromArray(scl);
    if (rot) m.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
    m.castShadow = m.receiveShadow = true;
    m.userData.joint = jn; m.userData.part = part; m.name = jn + '-' + part;
    joints[jn].add(m);
  }
  root.userData.joints = joints; root.userData.mats = mats;
  setPose(root, o.char.pose);
  return root;
}

export function setPose(root, pose) {
  const J = root.userData.joints;
  for (const k in J) { const q = pose && pose[k]; if (q) J[k].quaternion.fromArray(q); else J[k].quaternion.identity(); }
}
export function readPose(root) {
  const out = {}, J = root.userData.joints;
  for (const k in J) { const q = J[k].quaternion; out[k] = [r4(q.x), r4(q.y), r4(q.z), r4(q.w)]; }
  return out;
}

/* ---------- light, camera and helper looks ---------- */
const helperMat = () => new S.T.MeshBasicMaterial({ color: '#ffcf5a', toneMapped: false, fog: false });
function helper(mesh) {
  mesh.userData.helper = true; mesh.layers.set(1); mesh.castShadow = false;
  mesh.traverse(c => { c.layers.set(1); c.userData.helper = true; c.castShadow = false; });
  return mesh;
}

function buildLamp(o) {
  const T = S.T, l = new T.PointLight(o.light.color, o.light.power, 0, 2);
  l.shadow.mapSize.set(512, 512); l.shadow.bias = -.002; l.shadow.radius = 3;
  const bulb = new T.Mesh(new T.SphereGeometry(.12, 20, 14), helperMat());
  l.add(helper(bulb));
  return l;
}
function buildSpot(o) {
  const T = S.T, l = new T.SpotLight(o.light.color, o.light.power, 0, o.light.angle * Math.PI / 180, .35, 2);
  l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -.0008;
  l.target.position.set(0, 0, -1); l.add(l.target);
  const g = new T.Group();
  const body = new T.Mesh(new T.CylinderGeometry(.09, .16, .26, 20).rotateX(Math.PI / 2), helperMat());
  g.add(body);
  const beam = new T.LineSegments(new T.EdgesGeometry(new T.ConeGeometry(Math.tan(o.light.angle * Math.PI / 180) * 1.2, 1.2, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -.6)), new T.LineBasicMaterial({ color: '#ffcf5a', transparent: true, opacity: .55, fog: false }));
  g.add(beam);
  l.add(helper(g));
  return l;
}
function buildCamera(o) {
  const T = S.T, c = new T.PerspectiveCamera(40, 16 / 9, .05, 2000);
  c.filmGauge = 35; c.setFocalLength(o.cam.lens);
  const g = new T.Group(), m = new T.MeshBasicMaterial({ color: '#3d6fe0', toneMapped: false, fog: false });
  g.add(new T.Mesh(new T.BoxGeometry(.32, .22, .36).translate(0, 0, .18), m));
  g.add(new T.Mesh(new T.CylinderGeometry(.08, .1, .14, 18).rotateX(Math.PI / 2).translate(0, 0, -.06), m));
  g.add(new T.Mesh(new T.CylinderGeometry(.09, .09, .06, 18).rotateZ(Math.PI / 2).translate(0, .17, .1), m));
  g.add(new T.Mesh(new T.CylinderGeometry(.09, .09, .06, 18).rotateZ(Math.PI / 2).translate(0, .17, .26), m));
  const fr = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: '#3d6fe0', fog: false }));
  fr.name = 'frustum'; g.add(fr);
  c.add(helper(g));
  c.userData.frustum = fr;
  return c;
}
/** Draw the camera's view as a wire pyramid, so you can see what it films. */
export function updateFrustum(cam, aspect) {
  const fr = cam.userData.frustum, key = cam.fov.toFixed(4) + ':' + aspect.toFixed(4);
  if (fr.userData.key === key) return;
  fr.userData.key = key;
  const T = S.T, d = 1.4, h = Math.tan(cam.fov * Math.PI / 360) * d, w = h * aspect;
  const p = [[-w, -h, -d], [w, -h, -d], [w, h, -d], [-w, h, -d]], v = [];
  for (let i = 0; i < 4; i++) { v.push(0, 0, 0, ...p[i]); v.push(...p[i], ...p[(i + 1) % 4]); }
  v.push(-w * .35, h * 1.1, -d, 0, h * 1.45, -d, 0, h * 1.45, -d, w * .35, h * 1.1, -d, w * .35, h * 1.1, -d, -w * .35, h * 1.1, -d);
  fr.geometry.dispose(); fr.geometry = new T.BufferGeometry(); fr.geometry.setAttribute('position', new T.Float32BufferAttribute(v, 3));
}

/* ---------- imported models ---------- */
const assetCache = new Map(); // asset id -> parsed object to clone
export async function parseAsset(a) {
  if (assetCache.has(a.id)) return assetCache.get(a.id);
  const T = S.T;
  let obj;
  if (a.type === 'glb' || a.type === 'gltf') {
    const data = a.type === 'gltf' ? new TextDecoder().decode(a.data) : a.data;
    const g = await new T.GLTFLoader().parseAsync(data, '');
    obj = g.scene;
  } else if (a.type === 'obj') {
    obj = new T.OBJLoader().parse(new TextDecoder().decode(a.data));
    obj.userData.plain = true;
  } else if (a.type === 'stl') {
    const g = new T.STLLoader().parse(a.data);
    g.computeVertexNormals();
    obj = new T.Mesh(g); obj.userData.plain = true;
  } else throw new Error('type');
  obj.traverse(c => { if (c.isMesh) { c.castShadow = c.receiveShadow = true; } });
  assetCache.set(a.id, obj);
  return obj;
}
export const forgetAsset = id => assetCache.delete(id);

/** Work out a scale and offset that stand a model on the ground at a sensible size. */
export function fitModel(obj) {
  const T = S.T, b = new T.Box3().setFromObject(obj), size = b.getSize(new T.Vector3()), big = Math.max(size.x, size.y, size.z) || 1;
  const fit = big > 12 || big < .15 ? 1.6 / big : 1;
  const c = b.getCenter(new T.Vector3());
  return { fit: r4(fit), off: [r4(-c.x * fit), r4(-b.min.y * fit), r4(-c.z * fit)] };
}

function buildModel(o) {
  const T = S.T, root = new T.Group(), inner = new T.Group();
  inner.scale.setScalar(o.model.fit); inner.position.fromArray(o.model.off);
  root.add(inner);
  const src = assetCache.get(o.model.asset);
  if (src) {
    let skinned = false; src.traverse(c => { if (c.isSkinnedMesh) skinned = true; });
    const copy = skinned ? T.cloneSkinned(src) : src.clone(true);
    if (src.userData.plain) copy.traverse(c => { if (c.isMesh) c.material = makeMaterial(o.mat); });
    else copy.traverse(c => { c.userData.fromAsset = true; });
    inner.add(copy);
  } else {
    const m = new T.Mesh(new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), new T.MeshBasicMaterial({ color: '#888', wireframe: true }));
    inner.add(m);
  }
  root.userData.inner = inner;
  return root;
}

/* ---------- build + refresh ---------- */
export function build(o) {
  const T = S.T;
  let obj;
  if (SHAPES.some(s => s[0] === o.type)) {
    obj = new T.Mesh(geo(o.type), makeMaterial(o.mat));
    if (o.type === 'plane') obj.material.side = T.DoubleSide;
    obj.castShadow = obj.receiveShadow = true;
  } else if (o.type === 'text') {
    obj = new T.Mesh(font ? textGeometry(o.text) : new T.BufferGeometry(), makeMaterial(o.mat));
    obj.castShadow = obj.receiveShadow = true;
    if (!font) fontReady().then(f => { if (f && obj.parent) { obj.geometry = textGeometry(o.text); S.kit && S.invalidate && S.invalidate(); } });
  } else if (o.type === 'character') obj = buildCharacter(o);
  else if (o.type === 'lamp') obj = buildLamp(o);
  else if (o.type === 'spot') obj = buildSpot(o);
  else if (o.type === 'camera') obj = buildCamera(o);
  else if (o.type === 'model') obj = buildModel(o);
  else if (o.type === 'prop') obj = buildProp(o, ramp());
  else obj = new T.Group();
  obj.name = o.name;
  obj.userData.oid = o.id;
  obj.traverse(c => { if (c !== obj) c.userData.oid = o.id; });
  applyBase(o, obj);
  obj.visible = o.vis;
  return obj;
}

export function applyBase(o, obj) {
  obj.position.fromArray(o.pos); obj.quaternion.fromArray(o.rot); obj.scale.fromArray(o.scl);
  if (o.type === 'character' && !(o.keys && o.keys.length)) setPose(obj, o.char.pose);
}

/** Bring an existing object's look up to date after its settings changed. Returns false if it must be rebuilt. */
export function refresh(o, obj) {
  obj.name = o.name; obj.visible = o.vis;
  if (o.mat && obj.isMesh) {
    const wantToon = o.mat.finish === 'cartoon';
    if (wantToon !== !!obj.material.isMeshToonMaterial) { obj.material.dispose(); obj.material = makeMaterial(o.mat); if (o.type === 'plane') obj.material.side = S.T.DoubleSide; }
    else { tuneMaterial(obj.material, o.mat); if (o.type === 'plane') obj.material.side = S.T.DoubleSide; }
  }
  if (o.type === 'model' && o.mat) {
    const src = assetCache.get(o.model.asset);
    if (src && src.userData.plain) obj.traverse(c => { if (c.isMesh && c.material && !c.userData.helper) { if (!!c.material.isMeshToonMaterial !== (o.mat.finish === 'cartoon')) c.material = makeMaterial(o.mat); else tuneMaterial(c.material, o.mat); } });
  }
  if (o.type === 'text' && font) { const sig = JSON.stringify(o.text); if (obj.userData.tsig !== sig) { obj.userData.tsig = sig; obj.geometry.dispose(); obj.geometry = textGeometry(o.text); } }
  if (o.type === 'character') {
    const M = obj.userData.mats, toon = o.char.finish === 'cartoon';
    for (const k of CHAR_COLOURS) {
      if (!!M[k].isMeshToonMaterial !== toon) return false;
      M[k].color.set(o.char[k] || '#3a2a22');
      if (!toon) { M[k].roughness = CHAR_ROUGH[o.char.finish] ?? .8; M[k].clearcoat = o.char.finish === 'plastic' ? .4 : 0; }
    }
  }
  if (isLight(o.type)) {
    obj.color.set(o.light.color); obj.intensity = o.light.power;
    if (o.type === 'spot') {
      if (Math.abs(obj.angle - o.light.angle * Math.PI / 180) > 1e-6) return false;
    }
  }
  if (o.type === 'camera') obj.setFocalLength(o.cam.lens);
  if (o.type === 'prop' && !refreshProp(o, obj)) return false;
  return true;
}
