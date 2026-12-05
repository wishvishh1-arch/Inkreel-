// Keyframes. A key stores where an object is (and, for characters, how every joint is bent) at one moment.
// Between keys the motion is smooth (it eases in and out and flows through the middle keys) or straight.
import { S, r4, byId } from './state.js';
import { setPose, readPose, JOINTS } from './objects.js';

export const hasKeys = o => !!(o && o.keys && o.keys.length);
const rnd = a => a.map(r4);

/** The pose of a built object right now, in the shape of a key. */
export function capture(o, obj) {
  const k = { p: rnd(obj.position.toArray()), r: rnd(obj.quaternion.toArray()), s: rnd(obj.scale.toArray()) };
  if (o.type === 'character') k.j = readPose(obj);
  return k;
}

/** Remember an edit: on an animated object it becomes a key at the current time, otherwise its resting place. */
export function writeBack(o, obj) {
  const c = capture(o, obj);
  if (hasKeys(o)) { putKey(o, S.time, c); return 'key'; }
  o.pos = c.p; o.rot = c.r; o.scl = c.s;
  if (c.j) o.char.pose = c.j;
  return 'base';
}

export function keyIndexAt(o, t) {
  const half = .5 / S.doc.fps;
  return (o.keys || []).findIndex(k => Math.abs(k.t - t) < half);
}

export function putKey(o, t, c) {
  t = r4(Math.round(t * S.doc.fps) / S.doc.fps);
  const k = { t, ...c };
  const i = keyIndexAt(o, t);
  if (i >= 0) o.keys[i] = k; else { o.keys.push(k); o.keys.sort((a, b) => a.t - b.t); }
  touched(o);
}

/* ---------- sampling ---------- */
const H = u => [2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2];

function alignedQuats(list) { // keep neighbouring rotations on the same side so turns take the short way round
  const out = [list[0].slice()];
  for (let i = 1; i < list.length; i++) {
    const a = out[i - 1], b = list[i].slice();
    if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0) for (let n = 0; n < 4; n++) b[n] = -b[n];
    out.push(b);
  }
  return out;
}

function curve(ts, vs, t, smooth, isQuat) {
  const n = ts.length;
  if (n === 1 || t <= ts[0]) return vs[0].slice();
  if (t >= ts[n - 1]) return vs[n - 1].slice();
  let i = 0; while (i < n - 2 && t >= ts[i + 1]) i++;
  const t0 = ts[i], t1 = ts[i + 1], dt = t1 - t0 || 1e-6, u = (t - t0) / dt, dim = vs[0].length, out = new Array(dim);
  if (!smooth) {
    for (let d = 0; d < dim; d++) out[d] = vs[i][d] + (vs[i + 1][d] - vs[i][d]) * u;
  } else {
    const [h00, h10, h01, h11] = H(u);
    for (let d = 0; d < dim; d++) {
      const m0 = i > 0 ? (vs[i + 1][d] - vs[i - 1][d]) / (ts[i + 1] - ts[i - 1]) : 0;
      const m1 = i + 2 < n ? (vs[i + 2][d] - vs[i][d]) / (ts[i + 2] - ts[i]) : 0;
      out[d] = h00 * vs[i][d] + h10 * dt * m0 + h01 * vs[i + 1][d] + h11 * dt * m1;
    }
  }
  if (isQuat) { const l = Math.hypot(...out) || 1; for (let d = 0; d < 4; d++) out[d] /= l; }
  return out;
}

const cache = new WeakMap(), ver = new WeakMap(); // object -> prepared tracks, rebuilt when its keys change
function tracks(o) {
  const ks = o.keys, sig = ks.length + ':' + ks.map(k => k.t).join(',');
  let c = cache.get(o);
  if (c && c.sig === sig && c.ks === ks && c.ver === ver.get(o)) return c;
  const ts = ks.map(k => k.t);
  c = { sig, ks, ver: ver.get(o), ts, p: ks.map(k => k.p), s: ks.map(k => k.s), r: alignedQuats(ks.map(k => k.r)), j: {} };
  if (o.type === 'character') for (const [jn] of JOINTS) c.j[jn] = alignedQuats(ks.map(k => (k.j && k.j[jn]) || [0, 0, 0, 1]));
  cache.set(o, c);
  return c;
}
export const touched = o => { ver.set(o, (ver.get(o) || 0) + 1); };

export function sample(o, t) {
  const c = tracks(o), smooth = S.doc.motion !== 'linear';
  const st = { p: curve(c.ts, c.p, t, smooth), r: curve(c.ts, c.r, t, smooth, true), s: curve(c.ts, c.s, t, smooth) };
  if (o.type === 'character') { st.j = {}; for (const jn in c.j) st.j[jn] = curve(c.ts, c.j[jn], t, smooth, true); }
  return st;
}

export function applyState(obj, st) {
  obj.position.fromArray(st.p); obj.quaternion.fromArray(st.r); obj.scale.fromArray(st.s);
  if (st.j) setPose(obj, st.j);
}

/** Put every animated object where it belongs at time t. */
export function evalAt(t, rt) {
  for (const o of S.doc.objects) {
    if (!hasKeys(o)) continue;
    const obj = rt.get(o.id);
    if (obj) applyState(obj, sample(o, t));
  }
}

/* ---------- helpers for the timeline ---------- */
export function allKeyTimes() {
  const set = new Set();
  for (const o of S.doc.objects) for (const k of o.keys || []) set.add(k.t);
  return [...set].sort((a, b) => a - b);
}

/** Make a character walk forward from `from` to `to`, one step every half second. */
export function walkCycle(o, obj, from, to, poseOf) {
  const T = S.T, start = capture(o, obj);
  const fwd = new T.Vector3(0, 0, 1).applyQuaternion(obj.quaternion); fwd.y = 0; fwd.normalize();
  const steps = Math.max(1, Math.round((to - from) / .5)), stepLen = .62;
  for (let i = 0; i <= steps; i++) {
    const t = Math.min(to, from + i * .5);
    const p = new T.Vector3().fromArray(start.p).addScaledVector(fwd, stepLen * i);
    const pose = i === 0 || i === steps ? poseOf('stand') : poseOf(i % 2 ? 'walk' : 'walk2');
    putKey(o, t, { p: rnd(p.toArray()), r: start.r, s: start.s, j: pose });
    // a little bob: highest when the legs pass each other
    if (i < steps) {
      const mid = Math.min(to, t + .25), pm = new T.Vector3().fromArray(start.p).addScaledVector(fwd, stepLen * (i + .5));
      pm.y += .035;
      putKey(o, mid, { p: rnd(pm.toArray()), r: start.r, s: start.s, j: poseOf('stand') });
    }
  }
  touched(o);
}

/**
 * Add one full turn about the up axis between `from` and `to`, on top of any movement already there.
 * pivot: [x, z] to circle around (in the object's parent space), or null to turn on the spot.
 * A turn can't be a single pair of keys (360° looks the same as 0°), so it is split into `steps` parts.
 */
export function fullTurn(o, obj, from, to, pivot, steps) {
  const T = S.T, fps = S.doc.fps, snap = t => r4(Math.round(t * fps) / fps);
  from = snap(from); to = snap(to);
  const base = hasKeys(o) ? null : capture(o, obj);
  const at = t => base ? { p: base.p, r: base.r, s: base.s, j: base.j } : sample(o, t);
  const times = new Set();
  for (let i = 0; i <= steps; i++) times.add(snap(from + (to - from) * i / steps));
  for (const k of o.keys || []) if (k.t > from && k.t < to) times.add(k.t); // keys already inside get the turn too
  const states = [...times].sort((a, b) => a - b).map(t => [t, at(t)]); // read everything before changing anything
  const up = new T.Vector3(0, 1, 0), q = new T.Quaternion(), v = new T.Vector3(), r = new T.Quaternion();
  for (const [t, st] of states) {
    const a = 2 * Math.PI * (t - from) / (to - from);
    q.setFromAxisAngle(up, a);
    r.fromArray(st.r).premultiply(q);
    let p = st.p;
    if (pivot) { v.set(st.p[0] - pivot[0], st.p[1], st.p[2] - pivot[1]).applyAxisAngle(up, a); p = [v.x + pivot[0], v.y, v.z + pivot[1]]; }
    const k = { p: rnd(p), r: rnd(r.toArray()), s: rnd(st.s) };
    if (st.j) k.j = Object.fromEntries(Object.entries(st.j).map(([jn, jq]) => [jn, rnd(jq)]));
    putKey(o, t, k);
  }
  return [from, to];
}

/* ---------- baking for model export ---------- */
export function bakeClip(rt, nodeName) {
  const T = S.T, fps = S.doc.fps, n = Math.max(2, Math.round(S.doc.dur * fps) + 1), times = [], tracksOut = [];
  for (let i = 0; i < n; i++) times.push(i / fps);
  for (const o of S.doc.objects) {
    if (!hasKeys(o) || !o.vis) continue;
    const obj = rt.get(o.id); if (!obj) continue;
    let shown = true; for (let p = obj; p; p = p.parent) if (!p.visible) shown = false;
    if (!shown) continue; // hidden things aren't exported, so their movement can't be either
    const P = [], R = [], Sc = [], J = {};
    for (const t of times) {
      const st = sample(o, t); P.push(...st.p); R.push(...st.r); Sc.push(...st.s);
      if (st.j) for (const jn in st.j) (J[jn] ||= []).push(...st.j[jn]);
    }
    const name = nodeName(obj);
    tracksOut.push(new T.VectorKeyframeTrack(name + '.position', times, P), new T.QuaternionKeyframeTrack(name + '.quaternion', times, R), new T.VectorKeyframeTrack(name + '.scale', times, Sc));
    if (o.type === 'character') for (const jn in J) tracksOut.push(new T.QuaternionKeyframeTrack(nodeName(obj.userData.joints[jn]) + '.quaternion', times, J[jn]));
  }
  return tracksOut.length ? new T.AnimationClip('Inkreel animation', S.doc.dur, tracksOut) : null;
}

export const keyedIds = () => S.doc.objects.filter(hasKeys).map(o => o.id);
export { byId };
