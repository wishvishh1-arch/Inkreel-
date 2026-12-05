// Ready-made scenes to start from: a few objects from the library, laid out with a camera already pointing at them.
// Everything in them is ordinary: move, recolour or delete any of it.
import { S, r4 } from './state.js';
import { newObject, quatFromDeg, poseData } from './objects.js';
import { defaultWorld } from './world.js';

function lookRot(eye, at) {
  const T = S.T, m = new T.Matrix4().lookAt(new T.Vector3(...eye), new T.Vector3(...at), new T.Vector3(0, 1, 0));
  const q = new T.Quaternion().setFromRotationMatrix(m);
  return [r4(q.x), r4(q.y), r4(q.z), r4(q.w)];
}

/** A scene-maker: put things down, then return the finished scene. */
function maker(name, page, sky) {
  const cam = newObject('camera');
  const d = { v: 1, app: 'inkreel3d', name, fps: 24, dur: 5, motion: 'smooth', page, world: defaultWorld(sky), objects: [cam] };
  const add = o => { d.objects.push(o); return o; };
  return {
    d,
    camera(eye, at) { cam.pos = eye; cam.rot = lookRot(eye, at); d._at = at; },
    /** an object from the library: at [x, y, z], turned `turn` degrees, with any colours changed */
    put(kind, at, turn = 0, cols = {}, more = {}) {
      const o = newObject('prop', { prop: { kind, cols } });
      o.pos = at.map(r4); if (turn) o.rot = quatFromDeg(0, turn, 0);
      if (more.scl) o.scl = more.scl;
      if (more.name) o.name = more.name;
      return add(o);
    },
    kai(at, turn = 0, pose = 'stand') {
      const o = newObject('character', { name: 'Kai' });
      o.char = { ...o.char, top: '#e8443a', bottom: '#2f3340', shoes: '#f2b705', hair: '#4a3020', pose: typeof pose === 'string' ? poseData(pose) : pose };
      o.pos = at.map(r4); if (turn) o.rot = quatFromDeg(0, turn, 0);
      return add(o);
    },
  };
}

// Where Kai's feet go so that sitting puts him on the seat: seat height minus how far a sitting body reaches below the hips.
const SIT = .795, SEAT = { sofa: .57 - SIT, bench: .47 - SIT };
function sitting(waving) {
  const p = poseData('sit');
  if (waving) { const w = poseData('wave'); for (const j of ['shoulderR', 'elbowR', 'wristR', 'head']) p[j] = w[j]; }
  return p;
}

/** Names are unique within a scene, like the studio makes them when you add things one by one. */
function tidyNames(d) {
  const seen = {};
  for (const o of d.objects) {
    const n = (seen[o.name] = (seen[o.name] || 0) + 1);
    if (n > 1) o.name = `${o.name} ${n}`;
  }
  return d;
}

export const SCENES = [
  { id: 'living', name: 'Living room', sub: 'Sofa, TV, plants and a lamp', make(page) {
    const m = maker('Living room', page, 'studio'), F = .02; // the room's floor is 2 cm thick
    m.put('room', [0, 0, 0]);
    m.put('rug', [.2, F, -.35]);
    m.put('sofa', [.2, F, -1.88]);
    m.put('coffeeTable', [.2, F, -.35]);
    m.put('mug', [.42, F + .42, -.3], -20);
    m.put('tv', [-3.12, F, -.1], 90);
    m.put('clock', [-3.32, 1.95, -.1], 90);
    m.put('armchair', [2.2, F, -.45], -115, { body: '#e8b04b', cushion: '#f3c96b' });
    m.put('plant', [-2.95, F, -1.95]);
    m.put('bookshelf', [-1.75, F, -2.17]);
    m.put('floorLamp', [1.65, F, -2.0]);
    m.put('picture', [.2, 1.65, -2.32]);
    m.kai([-.25, F + SEAT.sofa, -1.88], 0, sitting());
    m.camera([3.9, 1.65, 4.4], [-.55, .95, -.6]);
    return m.d;
  } },
  { id: 'park', name: 'Park', sub: 'Trees, a bench, a pond and flowers', make(page) {
    const m = maker('Park', page, 'day');
    m.put('bench', [0, 0, 0]);
    m.put('streetLight', [-2.95, 0, -.3]);
    m.put('bin', [1.2, 0, -.05]);
    m.put('tree', [-3.6, 0, -3.6]);
    m.put('tree', [4.4, 0, -4.6], 40);
    m.put('pine', [-7.5, 0, -8]);
    m.put('pine', [8.5, 0, -9.5], 30);
    m.put('pine', [1.5, 0, -11]);
    m.put('bush', [-1.9, 0, -1.6]);
    m.put('bush', [2.6, 0, -1.8], 30);
    m.put('flowers', [-.9, 0, 2.7]);
    m.put('flowers', [2.2, 0, 1.4], 70);
    m.put('flowers', [3.6, 0, -.2], 150);
    m.put('pond', [-3.3, 0, 2.3], 15);
    m.put('rock', [-6.4, 0, -.6], 30);
    m.put('cloud', [-6, 7, -16]);
    m.put('cloud', [7, 8.5, -20], 20);
    m.put('mountain', [-18, 0, -42], 0, {}, { scl: [2, 2, 2] });
    m.put('mountain', [10, 0, -48], 40, {}, { scl: [2.6, 2.4, 2.6] });
    m.kai([.2, SEAT.bench, -.05], 0, sitting(true));
    m.camera([0, 2.1, 9.5], [0, 1.15, -1]);
    return m.d;
  } },
  { id: 'street', name: 'Street', sub: 'Road, shops, houses, a car and a bus', make(page) {
    const m = maker('Street', page, 'day'), P = .16; // pavements are 16 cm high
    for (const x of [-16, -8, 8, 16]) m.put('road', [x, 0, 0]);
    m.put('crossing', [0, 0, 0]);
    m.put('house', [-12.5, 0, -6.6]);
    m.put('shop', [-4.6, 0, -6.5]);
    m.put('apartment', [3.2, 0, -7.2]);
    m.put('house', [11, 0, -6.6], 0, { walls: '#d6e4ef', roof: '#3d6fe0' });
    m.put('tree', [-8.4, 0, -5.6]);
    m.put('tree', [7.3, 0, -5.4], 50);
    for (const x of [-10, 6]) m.put('streetLight', [x, P, -3.05], -90);
    m.put('streetLight', [-2.5, P, 3.05], 90);
    m.put('trafficLight', [1.3, P, 2.85]);
    m.put('bin', [4.4, P, 3.05]);
    m.put('hydrant', [-5.2, P, 3.0]);
    m.put('car', [-4.2, 0, 1.25]);
    m.put('bus', [7.8, 0, -1.25], 180);
    m.kai([2.4, P, 3.0], -20, 'wave');
    m.camera([3, 4.6, 19], [.5, 2.2, -3]);
    return m.d;
  } },
  { id: 'beach', name: 'Beach', sub: 'Sand, sea, palm trees and a sailboat', make(page) {
    const m = maker('Beach', page, 'day');
    m.d.world.groundColor = '#ead7a4';
    m.put('water', [0, 0, -244], 0, {}, { scl: [80, 1, 40] }); // 960 m by 480 m, so the sea reaches the horizon
    m.put('palm', [-4.6, 0, -1.4]);
    m.put('palm', [-7.2, 0, 1.2], 120);
    m.put('palm', [6.4, 0, -2.4], 200);
    m.put('umbrella', [2.3, 0, .6]);
    m.put('rug', [2.6, 0, 1.6], 8, { rug: '#3d6fe0', border: '#ffffff' }, { name: 'Towel', scl: [.75, 1, 1.1] });
    m.put('beachBall', [-.9, 0, 2.3]);
    m.put('rock', [6.3, 0, 1.5], 40);
    m.put('rock', [7.4, 0, .4], 120, {}, { scl: [.6, .6, .6] });
    m.put('boat', [-3.5, 0, -14], 25);
    m.put('cloud', [-8, 7.5, -24]);
    m.put('cloud', [9, 9, -30], 30);
    m.kai([.5, 0, 1.6], -10, 'cheer');
    m.camera([0, 1.9, 9.5], [0, 1.1, -2]);
    return m.d;
  } },
];

const targets = new WeakMap(); // scene -> the point its camera looks at

/** A fresh copy of a ready-made scene, in the given picture shape. */
export function sceneDoc(id, page) {
  const s = SCENES.find(x => x.id === id); if (!s) return null;
  const d = s.make(page), at = d._at; delete d._at; targets.set(d, at);
  // The scenes are laid out for a wide picture. A narrower one sees less from side to side,
  // so the camera steps back a little (not all the way, or there'd be mostly sky and ground).
  const f = S.kit.FORMATS.find(x => x.id === page), a = f ? f.a / f.b : 16 / 9;
  if (a < 16 / 9 - .01) {
    const cam = d.objects[0], k = Math.min(1.8, Math.sqrt(16 / 9 / a));
    cam.pos = cam.pos.map((v, i) => r4(at[i] + (v - at[i]) * k));
  }
  return tidyNames(d);
}

/**
 * Where the 3D view starts for a fresh ready-made scene: a little higher and further back than the camera,
 * and a step round to the left, so you see the whole set and the camera itself sits off to one side.
 */
export function editViewFor(d) {
  const at = targets.get(d), cam = d.objects.find(o => o.type === 'camera');
  if (!at || !cam) return null;
  const dx = cam.pos[0] - at[0], dz = cam.pos[2] - at[2], a = Math.atan2(dx, dz) - 35 * Math.PI / 180, flat = Math.hypot(dx, dz) * 1.15;
  return { eye: [at[0] + Math.sin(a) * flat, cam.pos[1] + 1.6, at[2] + Math.cos(a) * flat], at };
}
