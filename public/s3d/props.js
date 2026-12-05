// Ready-made things to build scenes with: furniture, nature, town, food, vehicles and fun props.
// Each one is drawn from simple rounded parts at real-world size (metres), standing on y = 0 and facing +z
// (vehicles point along +x). Parts that share a colour are merged into one mesh, built once and shared by every copy.
import { S } from './state.js';

export const PROP_CATS = [
  ['home', 'Home', 'home'], ['nature', 'Nature', 'tree'], ['town', 'Town', 'building'],
  ['food', 'Food', 'food'], ['vehicles', 'Vehicles', 'car'], ['fun', 'Fun', 'star'],
];
export const PROP_FINISHES = [['clay', 'Clay'], ['plastic', 'Plastic'], ['cartoon', 'Cartoon']];

// colours that are part of the design rather than something to pick
const FIXED = {
  dark: { c: '#2a2a30' }, black: { c: '#18181c', rough: .4 }, white: { c: '#f6f4f0' }, tyre: { c: '#26262b', rough: .9 },
  metal: { c: '#c3c8cf', metal: true }, gold: { c: '#e0b23c', metal: true }, glass: { c: '#cfe6f5', glass: true },
  bulb: { c: '#fff1c9', glow: 1.6 }, warm: { c: '#ffd27a', glow: 1.2 }, red: { c: '#ff4a3d', glow: 1.4 }, amber: { c: '#6b5424' }, green: { c: '#1f4d2c' },
  head: { c: '#fff7d6', glow: 1.3 }, tail: { c: '#ff3b30', glow: 1 }, brown: { c: '#5a3d2b' }, leaf: { c: '#4f9e4f' },
  soil: { c: '#4a3326' }, coffee: { c: '#4a2c1a' }, seam: { c: '#000000', alpha: .13 }, ember: { c: '#ff7a2e', glow: 1.8 },
  seed: { c: '#fff4d6' }, s1: { c: '#e8443a' }, s2: { c: '#3d6fe0' }, s3: { c: '#7bc043' }, flame: { c: '#ffb347', glow: 2 },
};

const D = Math.PI / 180;

function makeKit() {
  const T = S.T, out = [];
  const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), sc = new T.Vector3();
  const put = (g, slot, o = {}) => {
    const r = o.rot || [0, 0, 0];
    q.setFromEuler(e.set(r[0] * D, r[1] * D, r[2] * D, o.order || 'XYZ'));
    m4.compose(v.fromArray(o.at || [0, 0, 0]), q, sc.fromArray(o.scl || [1, 1, 1]));
    g.applyMatrix4(m4); out.push([g, slot]);
  };
  return {
    out,
    /** rounded box, `at` is its middle */
    box: (w, h, d, slot, o = {}) => put(new T.RoundedBoxGeometry(w, h, d, o.seg ?? 2, Math.max(.0005, Math.min(o.r ?? Math.min(w, h, d) * .12, Math.min(w, h, d) / 2 - .0005))), slot, o),
    cyl: (rt, rb, h, slot, o = {}) => put(new T.CylinderGeometry(rt, rb, h, o.n || 24, 1, !!o.open, o.t0 || 0, o.tl || Math.PI * 2), slot, o),
    ball: (r, slot, o = {}) => put(new T.SphereGeometry(r, o.n || 24, o.m || 16, o.p0 || 0, o.pl || Math.PI * 2, o.t0 || 0, o.tl || Math.PI), slot, o),
    cone: (r, h, slot, o = {}) => put(new T.ConeGeometry(r, h, o.n || 24, o.hs || 1, !!o.open, o.t0 || 0, o.tl || Math.PI * 2), slot, o),
    torus: (R, r, slot, o = {}) => put(new T.TorusGeometry(R, r, o.m || 12, o.n || 32, o.arc || Math.PI * 2), slot, o),
    caps: (r, len, slot, o = {}) => put(new T.CapsuleGeometry(r, len, 8, o.n || 20), slot, o),
    lathe: (pts, slot, o = {}) => put(new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), o.n || 32), slot, o),
    rock: (r, slot, o = {}) => put(new T.DodecahedronGeometry(r, o.detail || 0), slot, o),
    shape: (pts, depth, slot, o = {}) => {
      const sh = new T.Shape(); pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
      const g = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: !!o.bevel, bevelThickness: o.bevel || 0, bevelSize: o.bevel || 0, bevelSegments: 3, curveSegments: 12 });
      g.translate(0, 0, -depth / 2); put(g, slot, o);
    },
    path: (sh, depth, slot, o = {}) => { // a ready THREE.Shape
      const g = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: !!o.bevel, bevelThickness: o.bevel || 0, bevelSize: o.bevel || 0, bevelSegments: 4, curveSegments: 20 });
      g.translate(0, 0, -depth / 2); put(g, slot, o);
    },
    /** a round rod from point a to point b */
    rod: (a, b, r, slot, o = {}) => {
      const A = new T.Vector3(...a), B = new T.Vector3(...b), len = A.distanceTo(B);
      const g = new T.CylinderGeometry(o.r2 ?? r, r, len, o.n || 12);
      const m = new T.Matrix4().compose(A.clone().add(B).multiplyScalar(.5), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize()), new T.Vector3(1, 1, 1));
      g.applyMatrix4(m); out.push([g, slot]);
    },
    T,
  };
}

/** A tiny repeatable random number generator, so "random" details look the same every time. */
const rng = seed => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/* ---------- the catalogue ---------- */
// slots: [key, label, default colour, flags]; flags: glow (strength), glass, water, metal, double (both sides)
// top: small things added while this is selected land on it; lift: height above the floor when added
export const PROPS = {
  /* ===== home ===== */
  sofa: { cat: 'home', name: 'Sofa', k: 'couch settee', size: [2.1, .92, .92], slots: [['body', 'Sofa', '#5b7fd1'], ['cushion', 'Cushions', '#7f9ee6'], ['legs', 'Legs', '#5a3d2b']],
    draw(k) {
      k.box(1.7, .3, .86, 'body', { at: [0, .27, 0], r: .06 });
      for (const x of [-.94, .94]) k.box(.22, .6, .9, 'body', { at: [x, .42, 0], r: .09 });
      k.box(1.7, .5, .22, 'body', { at: [0, .67, -.34], r: .08 });
      for (const x of [-.43, .43]) { k.box(.84, .15, .64, 'cushion', { at: [x, .495, .09], r: .06 }); k.box(.82, .38, .14, 'cushion', { at: [x, .69, -.18], rot: [-8, 0, 0], r: .06 }); }
      for (const x of [-.9, .9]) for (const z of [-.36, .36]) k.cyl(.035, .028, .12, 'legs', { at: [x, .06, z], n: 12 });
    } },
  armchair: { cat: 'home', name: 'Armchair', k: 'chair seat', size: [.98, .92, .92], slots: [['body', 'Chair', '#d9822b'], ['cushion', 'Cushion', '#f0a04b'], ['legs', 'Legs', '#5a3d2b']],
    draw(k) {
      k.box(.6, .3, .84, 'body', { at: [0, .27, 0], r: .06 });
      for (const x of [-.39, .39]) k.box(.2, .58, .88, 'body', { at: [x, .41, 0], r: .09 });
      k.box(.6, .52, .2, 'body', { at: [0, .68, -.34], r: .08 });
      k.box(.58, .15, .62, 'cushion', { at: [0, .495, .1], r: .06 });
      k.box(.56, .38, .13, 'cushion', { at: [0, .7, -.18], rot: [-8, 0, 0], r: .06 });
      for (const x of [-.38, .38]) for (const z of [-.34, .34]) k.cyl(.03, .024, .12, 'legs', { at: [x, .06, z], n: 12 });
    } },
  chair: { cat: 'home', name: 'Chair', k: 'dining seat stool', size: [.48, .94, .5], slots: [['wood', 'Wood', '#b07a4a'], ['seat', 'Seat', '#e8443a']],
    draw(k) {
      for (const x of [-.19, .19]) for (const z of [-.19, .19]) k.box(.04, .44, .04, 'wood', { at: [x, .22, z], r: .012 });
      k.box(.46, .05, .46, 'wood', { at: [0, .465, 0], r: .015 });
      k.box(.42, .05, .4, 'seat', { at: [0, .51, .01], r: .022 });
      for (const x of [-.19, .19]) k.box(.04, .46, .04, 'wood', { at: [x, .72, -.21], r: .012 });
      k.box(.44, .16, .035, 'wood', { at: [0, .86, -.21], r: .015 });
      k.box(.38, .04, .03, 'wood', { at: [0, .66, -.21], r: .01 });
    } },
  table: { cat: 'home', name: 'Table', k: 'dining kitchen', top: true, size: [1.6, .75, .9], slots: [['top', 'Top', '#c89b6d'], ['legs', 'Legs', '#8a5a3b']],
    draw(k) {
      k.box(1.6, .06, .9, 'top', { at: [0, .72, 0], r: .02 });
      k.box(1.42, .08, .72, 'legs', { at: [0, .65, 0], r: .01 });
      for (const x of [-.7, .7]) for (const z of [-.35, .35]) k.box(.07, .69, .07, 'legs', { at: [x, .345, z], r: .015 });
    } },
  coffeeTable: { cat: 'home', name: 'Coffee table', k: 'low table living', top: true, size: [1.1, .42, .6], slots: [['top', 'Top', '#a67650'], ['legs', 'Legs', '#2f2b28']],
    draw(k) {
      k.box(1.1, .05, .6, 'top', { at: [0, .395, 0], r: .02 });
      k.box(.98, .03, .48, 'top', { at: [0, .12, 0], r: .01 });
      for (const x of [-.5, .5]) for (const z of [-.25, .25]) k.cyl(.02, .02, .37, 'legs', { at: [x, .185, z], n: 10 });
    } },
  bed: { cat: 'home', name: 'Bed', k: 'bedroom sleep', size: [1.7, 1.12, 2.14], slots: [['frame', 'Frame', '#8a5a3b'], ['sheets', 'Sheets', '#f3f1ec'], ['blanket', 'Blanket', '#3d6fe0']],
    draw(k) {
      for (const x of [-.76, .76]) for (const z of [-.98, .98]) k.box(.08, .12, .08, 'frame', { at: [x, .06, z], r: .01 });
      k.box(1.66, .28, 2.12, 'frame', { at: [0, .26, 0], r: .03 });
      k.box(1.56, .2, 2.0, 'sheets', { at: [0, .5, .02], r: .08 });
      k.box(1.62, .1, 1.36, 'blanket', { at: [0, .575, .36], r: .05 });
      for (const x of [-.36, .36]) k.box(.62, .14, .36, 'sheets', { at: [x, .66, -.74], rot: [-12, 0, 0], r: .07 });
      k.box(1.7, 1.0, .08, 'frame', { at: [0, .62, -1.04], r: .03 });
    } },
  bookshelf: { cat: 'home', name: 'Bookshelf', k: 'books shelves library', size: [1.0, 1.9, .35], slots: [['wood', 'Shelf', '#b07a4a'], ['b1', 'Books', '#e8443a'], ['b2', 'Books', '#3d6fe0'], ['b3', 'Books', '#f2b705']],
    draw(k) {
      for (const x of [-.48, .48]) k.box(.04, 1.9, .35, 'wood', { at: [x, .95, 0], r: .01 });
      k.box(1.0, 1.9, .02, 'wood', { at: [0, .95, -.165], r: .005 });
      const ys = [.02, .48, .94, 1.4, 1.88];
      ys.forEach(y => k.box(.94, .035, .33, 'wood', { at: [0, y, 0], r: .008 }));
      const R = rng(7);
      for (let s = 0; s < 4; s++) {
        let x = -.44; const base = ys[s] + .0175;
        while (x < .38) {
          const w = .03 + R() * .035, h = .24 + R() * .14, slot = ['b1', 'b2', 'b3'][Math.floor(R() * 3)];
          if (R() < .12) { x += .05; continue; }
          k.box(w, h, .24, slot, { at: [x + w / 2, base + h / 2, .02], r: .006 });
          x += w + .004;
        }
      }
    } },
  wardrobe: { cat: 'home', name: 'Wardrobe', k: 'closet cupboard clothes', size: [1.2, 2.0, .6], slots: [['wood', 'Wood', '#efe9df'], ['doors', 'Doors', '#c89b6d']],
    draw(k) {
      k.box(1.2, 1.92, .58, 'wood', { at: [0, 1.0, 0], r: .02 });
      for (const x of [-.29, .29]) { k.box(.56, 1.8, .03, 'doors', { at: [x, 1.0, .295], r: .01 }); k.box(.025, .3, .03, 'metal', { at: [x > 0 ? .04 : -.04, 1.05, .32], r: .01 }); }
      for (const x of [-.52, .52]) k.box(.06, .06, .5, 'wood', { at: [x, .03, 0], r: .01 });
    } },
  tv: { cat: 'home', name: 'TV', k: 'television screen cabinet', size: [1.4, 1.34, .45], slots: [['cabinet', 'Cabinet', '#3f3a36'], ['screen', 'Screen', '#2c3e66', { glow: .35 }]],
    draw(k) {
      k.box(1.4, .42, .42, 'cabinet', { at: [0, .27, 0], r: .02 });
      for (const x of [-.62, .62]) for (const z of [-.16, .16]) k.cyl(.02, .02, .06, 'black', { at: [x, .03, z], n: 8 });
      for (const x of [-.35, .35]) k.box(.2, .025, .02, 'metal', { at: [x, .38, .215], r: .008 });
      k.box(.3, .03, .18, 'black', { at: [0, .495, 0], r: .01 });
      k.box(.06, .14, .04, 'black', { at: [0, .57, -.02], r: .01 });
      k.box(1.2, .72, .05, 'black', { at: [0, .98, 0], r: .02 });
      k.box(1.13, .65, .01, 'screen', { at: [0, .98, .026], r: .003 });
    } },
  laptop: { cat: 'home', name: 'Laptop', k: 'computer notebook', size: [.34, .24, .26], slots: [['body', 'Laptop', '#b9bec6'], ['screen', 'Screen', '#3d6fe0', { glow: .5 }]],
    draw(k) {
      k.box(.34, .018, .24, 'body', { at: [0, .009, 0], r: .006 });
      k.box(.28, .002, .1, 'dark', { at: [0, .019, -.03], r: .001 });
      k.box(.34, .23, .012, 'body', { at: [0, .125, -.14], rot: [-12, 0, 0], r: .006 });
      k.box(.31, .2, .002, 'screen', { at: [0, .127, -.133], rot: [-12, 0, 0], r: .001 });
    } },
  floorLamp: { cat: 'home', name: 'Floor lamp', k: 'light standing', size: [.52, 1.64, .52], slots: [['stand', 'Stand', '#2f2b28'], ['shade', 'Shade', '#f6e3b4', { glow: .45 }]],
    draw(k) {
      k.cyl(.17, .19, .04, 'stand', { at: [0, .02, 0], n: 32 });
      k.cyl(.015, .015, 1.3, 'stand', { at: [0, .69, 0], n: 10 });
      k.cyl(.16, .25, .34, 'shade', { at: [0, 1.47, 0], n: 32 });
    } },
  plant: { cat: 'home', name: 'Plant', k: 'pot houseplant flower green', size: [.75, 1.18, .75], slots: [['pot', 'Pot', '#d9825b'], ['leaves', 'Leaves', '#4f9e4f']],
    draw(k) {
      k.lathe([[0, 0], [.15, 0], [.165, .01], [.2, .34], [.215, .35], [.215, .38], [0, .38]], 'pot', { n: 32 });
      k.cyl(.19, .19, .02, 'soil', { at: [0, .365, 0], n: 24 });
      const R = rng(11);
      for (let i = 0; i < 11; i++) {
        const a = i * 137.5, up = i < 3, tilt = up ? 12 + R() * 10 : 38 + R() * 22, len = .17 + R() * .06;
        const y = .5 + (up ? .32 : R() * .28);
        k.ball(len, 'leaves', { at: [Math.sin(a * D) * Math.sin(tilt * D) * len, y, Math.cos(a * D) * Math.sin(tilt * D) * len], rot: [tilt, a, 0], order: 'YXZ', scl: [.5, 1, .16], n: 16, m: 10 });
        k.rod([0, .36, 0], [Math.sin(a * D) * Math.sin(tilt * D) * len * .4, y - len * .6, Math.cos(a * D) * Math.sin(tilt * D) * len * .4], .008, 'leaf', { n: 5 });
      }
    } },
  rug: { cat: 'home', name: 'Rug', k: 'carpet mat towel', size: [2.4, .03, 1.6], slots: [['rug', 'Rug', '#c0504d'], ['border', 'Pattern', '#f2d0a4']],
    draw(k) {
      k.box(2.4, .02, 1.6, 'rug', { at: [0, .01, 0], r: .008 });
      k.box(2.1, .024, 1.3, 'border', { at: [0, .012, 0], r: .008 });
      k.box(1.9, .028, 1.1, 'rug', { at: [0, .014, 0], r: .008 });
      k.box(.9, .03, .5, 'border', { at: [0, .015, 0], r: .008 });
    } },
  desk: { cat: 'home', name: 'Desk', k: 'office study table', top: true, size: [1.2, .75, .6], slots: [['top', 'Top', '#efe9df'], ['frame', 'Frame', '#3f3a36']],
    draw(k) {
      k.box(1.2, .04, .6, 'top', { at: [0, .73, 0], r: .012 });
      k.box(.42, .7, .55, 'top', { at: [.37, .36, 0], r: .015 });
      for (const y of [.6, .38, .16]) { k.box(.4, .2, .01, 'top', { at: [.37, y, .277], r: .004 }); k.box(.12, .02, .02, 'frame', { at: [.37, y + .04, .29], r: .008 }); }
      k.box(.04, .71, .55, 'frame', { at: [-.57, .355, 0], r: .01 });
    } },
  fridge: { cat: 'home', name: 'Fridge', k: 'refrigerator kitchen', size: [.75, 1.8, .74], slots: [['body', 'Fridge', '#e9edf0']],
    draw(k) {
      k.box(.75, 1.8, .7, 'body', { at: [0, .9, 0], r: .05 });
      k.box(.74, .012, .02, 'dark', { at: [0, 1.22, .35], r: .004 });
      for (const y of [1.52, .82]) k.box(.03, y > 1 ? .3 : .45, .04, 'metal', { at: [.3, y, .37], r: .012 });
    } },
  counter: { cat: 'home', name: 'Kitchen counter', k: 'kitchen cupboard sink cabinet', top: true, size: [1.66, 1.12, .64], slots: [['cabinet', 'Cupboards', '#9fb7a6'], ['top', 'Worktop', '#efe9df']],
    draw(k) {
      k.box(1.6, .84, .58, 'cabinet', { at: [0, .44, -.02], r: .015 });
      k.box(1.6, .06, .5, 'dark', { at: [0, .03, -.04], r: .01 });
      for (const x of [-.53, 0, .53]) { k.box(.5, .7, .02, 'cabinet', { at: [x, .47, .27], r: .008 }); k.ball(.018, 'metal', { at: [x + .18, .72, .29], n: 10, m: 8 }); }
      k.box(1.66, .05, .64, 'top', { at: [0, .885, 0], r: .01 });
      k.box(.5, .01, .38, 'metal', { at: [.4, .912, 0], r: .004 });
      k.rod([.4, .91, -.22], [.4, 1.12, -.22], .014, 'metal', { n: 10 });
      k.rod([.4, 1.12, -.22], [.4, 1.1, -.08], .012, 'metal', { n: 10 });
    } },
  picture: { cat: 'home', name: 'Picture', k: 'painting frame art wall', lift: 1.3, size: [.8, .6, .05], slots: [['frame', 'Frame', '#2f2b28'], ['sky', 'Sky', '#9cc9f0'], ['hills', 'Hills', '#5b9e5b'], ['sun', 'Sun', '#f2b705']],
    draw(k) {
      k.box(.8, .6, .04, 'frame', { at: [0, .3, 0], r: .01 });
      k.box(.68, .48, .01, 'sky', { at: [0, .3, .02], r: .002 });
      k.cone(.22, .24, 'hills', { at: [-.12, .18, .022], scl: [1, 1, .03], n: 3, rot: [0, 0, 0] });
      k.cone(.18, .19, 'hills', { at: [.15, .155, .024], scl: [1, 1, .03], n: 3 });
      k.cyl(.05, .05, .006, 'sun', { at: [.2, .43, .026], rot: [90, 0, 0], n: 24 });
    } },
  clock: { cat: 'home', name: 'Wall clock', k: 'time', lift: 1.6, size: [.4, .4, .06], slots: [['frame', 'Frame', '#e8443a']],
    draw(k) {
      k.cyl(.2, .2, .05, 'frame', { at: [0, .2, 0], rot: [90, 0, 0], n: 40 });
      k.cyl(.175, .175, .052, 'white', { at: [0, .2, .002], rot: [90, 0, 0], n: 40 });
      for (let i = 0; i < 12; i++) k.box(.008, i % 3 ? .018 : .03, .004, 'black', { at: [Math.sin(i * 30 * D) * .15, .2 + Math.cos(i * 30 * D) * .15, .029], rot: [0, 0, -i * 30], r: .001 });
      k.box(.01, .1, .004, 'black', { at: [Math.sin(-60 * D) * .045, .2 + Math.cos(-60 * D) * .045, .031], rot: [0, 0, 60], r: .002 });
      k.box(.008, .13, .004, 'black', { at: [Math.sin(60 * D) * .06, .2 + Math.cos(60 * D) * .06, .033], rot: [0, 0, -60], r: .002 });
      k.cyl(.012, .012, .01, 'black', { at: [0, .2, .033], rot: [90, 0, 0], n: 12 });
    } },
  door: { cat: 'home', name: 'Door', k: 'entrance wall', size: [1.06, 2.14, .14], slots: [['door', 'Door', '#b07a4a'], ['frame', 'Frame', '#efe9df']],
    draw(k) {
      for (const x of [-.49, .49]) k.box(.08, 2.14, .14, 'frame', { at: [x, 1.07, 0], r: .01 });
      k.box(1.06, .08, .14, 'frame', { at: [0, 2.1, 0], r: .01 });
      k.box(.9, 2.05, .05, 'door', { at: [0, 1.025, 0], r: .01 });
      for (const y of [.6, 1.48]) k.box(.62, .66, .02, 'door', { at: [0, y, .03], r: .01 });
      k.ball(.035, 'metal', { at: [.33, 1.0, .06], n: 14, m: 10 });
    } },
  window: { cat: 'home', name: 'Window', k: 'glass wall', lift: .9, size: [1.3, 1.2, .18], slots: [['frame', 'Frame', '#ffffff']],
    draw(k) {
      for (const x of [-.58, .58]) k.box(.06, 1.2, .1, 'frame', { at: [x, .6, 0], r: .01 });
      for (const y of [.03, 1.17]) k.box(1.22, .06, .1, 'frame', { at: [0, y, 0], r: .01 });
      k.box(1.1, 1.1, .01, 'glass', { at: [0, .6, 0], r: .002 });
      k.box(.04, 1.1, .06, 'frame', { at: [0, .6, 0], r: .008 });
      k.box(1.1, .04, .06, 'frame', { at: [0, .6, 0], r: .008 });
      k.box(1.3, .05, .18, 'frame', { at: [0, -.02, .04], r: .01 });
    } },
  wall: { cat: 'home', name: 'Wall', k: 'room', size: [4, 3, .17], slots: [['wall', 'Wall', '#e9e4dc'], ['trim', 'Skirting', '#ffffff']],
    draw(k) {
      k.box(4, 3, .15, 'wall', { at: [0, 1.5, 0], r: .01 });
      k.box(4, .12, .17, 'trim', { at: [0, .06, 0], r: .01 });
    } },
  room: { cat: 'home', name: 'Room', k: 'floor walls interior house inside', size: [7, 3, 5], slots: [['floor', 'Floor', '#c89b6d'], ['wall', 'Walls', '#e9e4dc'], ['trim', 'Skirting', '#ffffff']],
    draw(k) {
      k.box(7, .02, 5, 'floor', { at: [0, .01, 0], r: .004 });
      for (let i = 1; i < 14; i++) k.box(.012, .003, 5, 'seam', { at: [-3.5 + i * .5, .0215, 0], r: .001 });
      k.box(7, 3, .15, 'wall', { at: [0, 1.5, -2.425], r: .01 });
      k.box(.15, 3, 4.85, 'wall', { at: [-3.425, 1.5, .075], r: .01 });
      k.box(6.85, .12, .04, 'trim', { at: [.075, .06, -2.33], r: .01 });
      k.box(.04, .12, 4.85, 'trim', { at: [-3.33, .06, .075], r: .01 });
    } },

  /* ===== nature ===== */
  tree: { cat: 'nature', name: 'Tree', k: 'oak leaves park forest', size: [3, 4.1, 3], slots: [['trunk', 'Trunk', '#7a5236'], ['leaves', 'Leaves', '#5fa05a']],
    draw(k) {
      k.cyl(.16, .25, 2.1, 'trunk', { at: [0, 1.05, 0], n: 14 });
      k.rod([0, 1.7, 0], [.55, 2.25, .2], .08, 'trunk', { r2: .05, n: 8 });
      k.ball(1.1, 'leaves', { at: [0, 2.7, 0], n: 22, m: 16 });
      k.ball(.85, 'leaves', { at: [.7, 2.35, .3], n: 20, m: 14 });
      k.ball(.8, 'leaves', { at: [-.65, 2.4, -.25], n: 20, m: 14 });
      k.ball(.72, 'leaves', { at: [.15, 3.35, -.1], n: 20, m: 14 });
      k.ball(.6, 'leaves', { at: [-.2, 2.55, .75], n: 18, m: 12 });
    } },
  pine: { cat: 'nature', name: 'Pine tree', k: 'fir christmas forest evergreen', size: [2.4, 4.4, 2.4], slots: [['trunk', 'Trunk', '#6b4a33'], ['leaves', 'Needles', '#3f7d4e']],
    draw(k) {
      k.cyl(.12, .18, 1.0, 'trunk', { at: [0, .5, 0], n: 12 });
      [[1.2, 1.6, 1.6], [.95, 1.4, 2.45], [.68, 1.2, 3.25], [.4, .9, 3.95]].forEach(([r, h, y]) => k.cone(r, h, 'leaves', { at: [0, y, 0], n: 18 }));
    } },
  palm: { cat: 'nature', name: 'Palm tree', k: 'beach tropical coconut', size: [3.6, 4.7, 3.6], slots: [['trunk', 'Trunk', '#a77a52'], ['leaves', 'Leaves', '#4f9e4f']],
    draw(k) {
      let prev = [0, 0, 0];
      for (let i = 1; i <= 9; i++) {
        const t = i / 9, p = [Math.pow(t, 1.8) * .9, t * 4.2, 0];
        k.rod(prev, p, .13 - t * .03, 'trunk', { r2: .15 - t * .03, n: 12 });
        prev = p;
      }
      const top = prev;
      for (let i = 0; i < 8; i++) {
        const a = i * 45 + 10, droop = 22 + (i % 2) * 14;
        const dir = [Math.sin(a * D), 0, Math.cos(a * D)];
        k.ball(.85, 'leaves', { at: [top[0] + dir[0] * .8, top[1] - .18 - (i % 2) * .08, top[2] + dir[2] * .8], rot: [droop, a, 0], order: 'YXZ', scl: [.26, .05, 1], n: 16, m: 10 });
      }
      for (let i = 0; i < 3; i++) k.ball(.11, 'brown', { at: [top[0] + Math.sin(i * 120 * D) * .14, top[1] - .2, Math.cos(i * 120 * D) * .14], n: 12, m: 10 });
    } },
  bush: { cat: 'nature', name: 'Bush', k: 'shrub hedge green garden', size: [1.5, .95, 1.2], slots: [['leaves', 'Leaves', '#5fa05a']],
    draw(k) {
      [[.5, [0, .45, 0]], [.38, [.45, .34, .15]], [.4, [-.45, .36, -.05]], [.32, [.1, .3, .45]], [.3, [-.2, .62, -.2]]].forEach(([r, at]) => k.ball(r, 'leaves', { at, n: 18, m: 12 }));
    } },
  flowers: { cat: 'nature', name: 'Flowers', k: 'garden blossom plant', size: [.9, .5, .9], slots: [['p1', 'Flowers', '#e05ca7'], ['p2', 'Flowers', '#f2b705'], ['leaves', 'Leaves', '#4f9e4f']],
    draw(k) {
      const R = rng(5);
      for (let i = 0; i < 7; i++) {
        const a = i * 51 + R() * 20, d = i ? .14 + R() * .22 : 0, x = Math.sin(a * D) * d, z = Math.cos(a * D) * d, h = .28 + R() * .16;
        k.rod([x, 0, z], [x, h, z], .007, 'leaves', { n: 5 });
        const slot = i % 2 ? 'p1' : 'p2';
        for (let p = 0; p < 6; p++) {
          const pa = p * 60;
          k.ball(.03, slot, { at: [x + Math.sin(pa * D) * .032, h + Math.cos(pa * D) * .032 * .5, z + Math.cos(pa * D) * .032 * .87], rot: [-30, 0, -pa], scl: [.7, 1.2, .3], n: 10, m: 8 });
        }
        k.ball(.02, 'warm', { at: [x, h + .008, z + .004], n: 10, m: 8 });
        k.ball(.06, 'leaves', { at: [x + .03, .03, z], scl: [1, .5, 1], n: 10, m: 8 });
      }
    } },
  rock: { cat: 'nature', name: 'Rock', k: 'stone boulder', size: [1.3, .7, 1.1], slots: [['rock', 'Rock', '#9a9a96']],
    draw(k) {
      k.rock(.45, 'rock', { at: [0, .26, 0], scl: [1.25, .72, 1] });
      k.rock(.28, 'rock', { at: [.45, .16, .2], scl: [1, .8, 1.1], rot: [20, 30, 0] });
      k.rock(.2, 'rock', { at: [-.42, .1, .25], rot: [40, 10, 20] });
    } },
  mountain: { cat: 'nature', name: 'Mountain', k: 'hill peak snow background', size: [10, 6.2, 10], slots: [['rock', 'Mountain', '#8a9a7b'], ['snow', 'Snow', '#ffffff']],
    draw(k) {
      const T = k.T, g = new T.ConeGeometry(5, 6, 9, 4).toNonIndexed(), p = g.attributes.position;
      const jit = (x, y, z) => Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453 % 1;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), top = y > 2.99;
        if (top || y < -2.99) continue;
        const f = .55 * (1 - (y + 3) / 6) + .15;
        p.setXYZ(i, x + jit(x, y, z) * f, y + jit(z, x, y) * .35, z + jit(y, z, x) * f);
      }
      g.computeVertexNormals(); g.translate(0, 3, 0);
      k.out.push([g, 'rock']);
      k.cone(1.55, 1.75, 'snow', { at: [0, 5.15, 0], n: 9 });
    } },
  cloud: { cat: 'nature', name: 'Cloud', k: 'sky weather', lift: 6, size: [3.3, 1.5, 1.7], slots: [['cloud', 'Cloud', '#ffffff']],
    draw(k) {
      [[.75, [0, .75, 0]], [.6, [.85, .58, .1]], [.62, [-.8, .6, -.05]], [.48, [1.45, .45, 0]], [.45, [-1.4, .45, .05]], [.5, [.3, 1.05, .1]]].forEach(([r, at]) => k.ball(r, 'cloud', { at, scl: [1, .85, .9], n: 22, m: 14 }));
    } },
  pond: { cat: 'nature', name: 'Pond', k: 'water lake puddle', size: [3.4, .25, 2.4], slots: [['water', 'Water', '#3d8fd6', { water: true }], ['stones', 'Stones', '#9a9a96']],
    draw(k) {
      k.cyl(1, 1, .04, 'water', { at: [0, .02, 0], scl: [1.5, 1, 1], n: 48 });
      const R = rng(3);
      for (let i = 0; i < 18; i++) { const a = i * 20 + R() * 8; k.rock(.12 + R() * .06, 'stones', { at: [Math.sin(a * D) * 1.55, .06, Math.cos(a * D) * 1.05], rot: [R() * 90, R() * 90, 0], scl: [1, .6, 1] }); }
    } },
  water: { cat: 'nature', name: 'Water', k: 'sea ocean lake', size: [12, .03, 12], slots: [['water', 'Water', '#2f86c9', { water: true }]],
    draw(k) { k.box(12, .03, 12, 'water', { at: [0, .015, 0], r: .01 }); } },
  campfire: { cat: 'nature', name: 'Campfire', k: 'fire camping logs night flames', size: [1.1, .72, 1.1], slots: [['logs', 'Logs', '#7a5236'], ['stones', 'Stones', '#8d8d89']],
    draw(k) {
      for (let i = 0; i < 12; i++) k.rock(.1, 'stones', { at: [Math.sin(i * 30 * D) * .45, .06, Math.cos(i * 30 * D) * .45], rot: [i * 37, i * 53, 0], scl: [1, .7, 1] });
      for (let i = 0; i < 4; i++) { const a = i * 90 + 20; k.rod([Math.sin(a * D) * .34, .03, Math.cos(a * D) * .34], [Math.sin(a * D) * .02, .34, Math.cos(a * D) * .02], .045, 'logs', { n: 8 }); }
      for (let i = 0; i < 6; i++) k.ball(.05, 'ember', { at: [Math.sin(i * 60 * D) * .1, .05, Math.cos(i * 60 * D) * .1], n: 10, m: 8 });
      const drop = [[0, 0], [.07, .03], [.1, .1], [.085, .2], [.05, .3], [.018, .38], [0, .42]];
      k.lathe(drop, 'ember', { at: [0, .06, 0], scl: [1.25, 1.55, 1.25], n: 16 });
      for (let i = 0; i < 3; i++) { const a = i * 120 + 30; k.lathe(drop, 'flame', { at: [Math.sin(a * D) * .13, .06, Math.cos(a * D) * .13], rot: [Math.cos(a * D) * 16, 0, -Math.sin(a * D) * 16], scl: [.75, .9, .75], n: 14 }); }
    } },
  umbrella: { cat: 'nature', name: 'Beach umbrella', k: 'parasol sun shade beach', size: [2.2, 2.3, 2.2], slots: [['a', 'Stripes', '#e8443a'], ['b', 'Stripes', '#ffffff'], ['pole', 'Pole', '#f6f4f0']],
    draw(k) {
      k.cyl(.025, .025, 2.2, 'pole', { at: [0, 1.1, 0], n: 10 });
      for (let i = 0; i < 8; i++) k.cone(1.1, .42, i % 2 ? 'b' : 'a', { at: [0, 2.07, 0], n: 3, t0: i * Math.PI / 4, tl: Math.PI / 4 });
      k.ball(.05, 'pole', { at: [0, 2.3, 0], n: 12, m: 8 });
    } },

  /* ===== town ===== */
  house: { cat: 'town', name: 'House', k: 'home building cottage', size: [5.6, 5.1, 5.1], slots: [['walls', 'Walls', '#f2e6d0'], ['roof', 'Roof', '#c0504d'], ['door', 'Door', '#7a5236'], ['trim', 'Trim', '#ffffff']],
    draw(k) {
      k.box(5, 3, 4.5, 'walls', { at: [0, 1.5, 0], r: .04 });
      k.shape([[-2.8, 0], [2.8, 0], [0, 1.8]], 5.1, 'roof', { at: [0, 2.95, 0] });
      k.shape([[-2.5, 0], [2.5, 0], [0, 1.6]], 4.5, 'walls', { at: [0, 2.99, 0] });
      k.box(.5, 1.2, .5, 'walls', { at: [1.4, 4.2, -.9], r: .03 });
      k.box(1, 2, .08, 'door', { at: [-1.1, 1.0, 2.27], r: .02 });
      k.ball(.04, 'gold', { at: [-.75, 1.0, 2.33], n: 10, m: 8 });
      k.box(1.4, .15, .55, 'trim', { at: [-1.1, .075, 2.5], r: .02 });
      for (const [x, z, ry] of [[1.1, 2.25, 0], [-1.3, -2.25, 180], [2.5, .2, 90], [-2.5, .2, -90]]) {
        k.box(1.1, 1.1, .06, 'glass', { at: [x, 1.7, z], rot: [0, ry, 0], r: .01 });
        k.box(1.25, .1, .14, 'trim', { at: [x + Math.sin(ry * D) * .02, 1.1, z + Math.cos(ry * D) * .02], rot: [0, ry, 0], r: .02 });
        k.box(1.2, .06, .08, 'trim', { at: [x, 2.28, z], rot: [0, ry, 0], r: .02 });
        k.box(.06, 1.1, .08, 'trim', { at: [x, 1.7, z], rot: [0, ry, 0], r: .02 });
      }
    } },
  apartment: { cat: 'town', name: 'Apartments', k: 'building block flats tower city', size: [6.3, 12.3, 6.3], slots: [['walls', 'Walls', '#d9cfc2'], ['trim', 'Trim', '#8a7f72']],
    draw(k) {
      k.box(6, 12, 6, 'walls', { at: [0, 6, 0], r: .05 });
      k.box(6.3, .3, 6.3, 'trim', { at: [0, 12.15, 0], r: .05 });
      for (let f = 0; f < 4; f++) for (const side of [0, 90, 180, 270]) for (const c of [-1.8, 0, 1.8]) {
        if (f === 0 && side === 0 && c === 0) continue;
        const y = 2.0 + f * 2.8, x = Math.cos(side * D) * c + Math.sin(side * D) * 3.0, z = Math.cos(side * D) * 3.0 - Math.sin(side * D) * c;
        k.box(1.0, 1.4, .06, 'glass', { at: [x, y, z], rot: [0, side, 0], r: .01 });
        k.box(1.2, .1, .16, 'trim', { at: [x + Math.sin(side * D) * .04, y - .74, z + Math.cos(side * D) * .04], rot: [0, side, 0], r: .02 });
      }
      k.box(1.4, 2.3, .08, 'glass', { at: [0, 1.15, 3.0], r: .01 });
      k.box(2.2, .12, .9, 'trim', { at: [0, 2.5, 3.4], r: .03 });
      for (let f = 1; f < 4; f++) k.box(6.06, .12, 6.06, 'trim', { at: [0, f * 2.8 + .3, 0], r: .03 });
    } },
  shop: { cat: 'town', name: 'Shop', k: 'store cafe building', size: [6, 3.9, 4.9], slots: [['walls', 'Walls', '#e8e2d6'], ['a', 'Awning', '#e8443a'], ['b', 'Awning', '#ffffff'], ['sign', 'Sign', '#3d6fe0']],
    draw(k) {
      k.box(6, 3.6, 4, 'walls', { at: [0, 1.8, 0], r: .04 });
      k.box(3.4, 1.9, .06, 'glass', { at: [-.9, 1.35, 2.01], r: .01 });
      k.box(1.1, 2.2, .06, 'glass', { at: [1.9, 1.1, 2.01], r: .01 });
      k.box(3.6, .14, .2, 'sign', { at: [-.9, .34, 2.06], r: .03 });
      for (let i = 0; i < 10; i++) k.box(.6, .06, 1.1, i % 2 ? 'b' : 'a', { at: [-2.7 + i * .6, 2.72, 2.48], rot: [22, 0, 0], r: .02 });
      k.box(4.2, .7, .14, 'sign', { at: [0, 3.25, 2.06], r: .05 });
      k.box(6.2, .14, 4.2, 'sign', { at: [0, 3.66, 0], r: .03 });
    } },
  road: { cat: 'town', name: 'Road', k: 'street pavement sidewalk', size: [8, .16, 7], slots: [['road', 'Road', '#4a4c52'], ['walk', 'Pavement', '#bdb8ae']],
    draw(k) {
      k.box(8, .04, 5, 'road', { at: [0, .02, 0], r: .005 });
      for (const z of [-3, 3]) k.box(8, .16, 1, 'walk', { at: [0, .08, z], r: .01 });
      for (const x of [-3, -1, 1, 3]) k.box(1.2, .006, .14, 'white', { at: [x, .043, 0], r: .002 });
    } },
  crossing: { cat: 'town', name: 'Zebra crossing', k: 'road street crosswalk', size: [8, .16, 7], slots: [['road', 'Road', '#4a4c52'], ['walk', 'Pavement', '#bdb8ae']],
    draw(k) {
      k.box(8, .04, 5, 'road', { at: [0, .02, 0], r: .005 });
      for (const z of [-3, 3]) k.box(8, .16, 1, 'walk', { at: [0, .08, z], r: .01 });
      for (let i = 0; i < 7; i++) k.box(1.6, .006, .4, 'white', { at: [0, .043, -2.1 + i * .7], r: .002 });
      for (const x of [-3, 3]) k.box(1.2, .006, .14, 'white', { at: [x, .043, 0], r: .002 });
    } },
  streetLight: { cat: 'town', name: 'Street light', k: 'lamp post', size: [1.0, 4.4, .3], slots: [['pole', 'Pole', '#3f454d']],
    draw(k) {
      k.cyl(.15, .17, .3, 'pole', { at: [0, .15, 0], n: 16 });
      k.cyl(.055, .075, 4.1, 'pole', { at: [0, 2.3, 0], n: 14 });
      k.rod([0, 4.2, 0], [.62, 4.28, 0], .035, 'pole', { n: 8 });
      k.box(.46, .12, .24, 'pole', { at: [.76, 4.24, 0], r: .04 });
      k.box(.38, .02, .18, 'bulb', { at: [.76, 4.17, 0], r: .008 });
    } },
  trafficLight: { cat: 'town', name: 'Traffic light', k: 'signal stop street', size: [.4, 3.45, .4], slots: [['pole', 'Pole', '#3f454d']],
    draw(k) {
      k.cyl(.06, .07, 2.5, 'pole', { at: [0, 1.25, 0], n: 12 });
      k.box(.36, 1.0, .3, 'dark', { at: [0, 2.95, 0], r: .05 });
      [['red', 3.27], ['amber', 2.95], ['green', 2.63]].forEach(([s, y]) => { k.ball(.1, s, { at: [0, y, .13], scl: [1, 1, .5], n: 16, m: 12 }); k.box(.26, .03, .12, 'dark', { at: [0, y + .13, .2], rot: [20, 0, 0], r: .01 }); });
    } },
  bench: { cat: 'town', name: 'Bench', k: 'park seat', size: [1.6, .9, .62], slots: [['wood', 'Wood', '#b07a4a'], ['frame', 'Frame', '#2f3338']],
    draw(k) {
      for (const z of [-.14, 0, .14]) k.box(1.6, .04, .12, 'wood', { at: [0, .45, z], r: .012 });
      for (const y of [.62, .8]) k.box(1.6, .1, .035, 'wood', { at: [0, y, -.25 - (y - .62) * .18], rot: [-10, 0, 0], r: .012 });
      for (const x of [-.65, .65]) { k.box(.06, .45, .5, 'frame', { at: [x, .225, 0], r: .015 }); k.box(.06, .5, .05, 'frame', { at: [x, .68, -.26], rot: [-10, 0, 0], r: .015 }); }
    } },
  fence: { cat: 'town', name: 'Fence', k: 'garden picket wood', size: [2.1, 1.02, .14], slots: [['wood', 'Fence', '#f4f2ee']],
    draw(k) {
      for (const x of [-1, 1]) k.box(.1, 1.0, .1, 'wood', { at: [x, .5, 0], r: .02 });
      for (const y of [.3, .7]) k.box(2, .08, .04, 'wood', { at: [0, y, -.05], r: .01 });
      for (let i = 0; i < 7; i++) { const x = -.75 + i * .25; k.box(.14, .78, .03, 'wood', { at: [x, .45, .0], r: .01 }); k.cone(.1, .12, 'wood', { at: [x, .9, 0], n: 4, rot: [0, 45, 0], scl: [1, 1, .21] }); }
    } },
  bin: { cat: 'town', name: 'Bin', k: 'trash can rubbish garbage', size: [.56, .86, .56], slots: [['body', 'Bin', '#2f7d4f']],
    draw(k) {
      k.cyl(.25, .21, .76, 'body', { at: [0, .38, 0], n: 28 });
      k.cyl(.275, .275, .06, 'body', { at: [0, .79, 0], n: 28 });
      k.torus(.07, .015, 'dark', { at: [0, .82, 0], rot: [0, 0, 0], arc: Math.PI, n: 12, m: 6 });
    } },
  hydrant: { cat: 'town', name: 'Fire hydrant', k: 'street water', size: [.42, .68, .34], slots: [['body', 'Hydrant', '#e8443a']],
    draw(k) {
      k.cyl(.16, .17, .06, 'body', { at: [0, .03, 0], n: 20 });
      k.cyl(.12, .13, .48, 'body', { at: [0, .3, 0], n: 20 });
      k.ball(.125, 'body', { at: [0, .54, 0], scl: [1, .75, 1], n: 20, m: 12 });
      k.cyl(.03, .03, .05, 'body', { at: [0, .64, 0], n: 8 });
      for (const s of [-1, 1]) k.cyl(.05, .05, .1, 'body', { at: [s * .15, .38, 0], rot: [0, 0, 90], n: 12 });
      k.cyl(.055, .055, .08, 'body', { at: [0, .36, .14], rot: [90, 0, 0], n: 12 });
    } },

  /* ===== food ===== */
  can: { cat: 'food', name: 'Soda can', k: 'drink cola soft pop', size: [.07, .125, .07], slots: [['can', 'Can', '#e8443a'], ['label', 'Stripe', '#ffffff']],
    draw(k) {
      k.lathe([[0, 0], [.026, 0], [.031, .004], [.033, .012], [.033, .108], [.0285, .117], [0, .117]], 'can', { n: 32 });
      k.lathe([[0, .117], [.0285, .117], [.027, .122], [.025, .122], [0, .12]], 'metal', { n: 32 });
      k.cyl(.0333, .0333, .03, 'label', { at: [0, .062, 0], n: 32, open: true });
    } },
  bottle: { cat: 'food', name: 'Bottle', k: 'drink water juice', size: [.08, .31, .08], slots: [['bottle', 'Bottle', '#3aa38f', { glass: true }], ['cap', 'Cap', '#e8443a'], ['label', 'Label', '#f4f2ee']],
    draw(k) {
      k.lathe([[0, 0], [.035, 0], [.037, .01], [.037, .18], [.03, .22], [.014, .25], [.013, .285], [0, .285]], 'bottle', { n: 32 });
      k.cyl(.0155, .0155, .025, 'cap', { at: [0, .295, 0], n: 16 });
      k.cyl(.0375, .0375, .07, 'label', { at: [0, .11, 0], n: 32, open: true });
    } },
  mug: { cat: 'food', name: 'Mug', k: 'cup coffee tea drink', size: [.13, .1, .09], slots: [['mug', 'Mug', '#3d6fe0']],
    draw(k) {
      k.lathe([[0, 0], [.04, 0], [.045, .005], [.046, .095], [.041, .095], [.04, .008], [0, .008]], 'mug', { n: 32 });
      k.torus(.026, .008, 'mug', { at: [.047, .05, 0], rot: [0, 0, -90], arc: Math.PI, n: 16, m: 8 });
      k.cyl(.04, .04, .004, 'coffee', { at: [0, .078, 0], n: 24 });
    } },
  pizza: { cat: 'food', name: 'Pizza', k: 'food italian', size: [.34, .03, .34], slots: [['crust', 'Crust', '#e2a55a'], ['cheese', 'Cheese', '#f6d36b'], ['topping', 'Pepperoni', '#b5302a']],
    draw(k) {
      k.torus(.155, .016, 'crust', { at: [0, .016, 0], rot: [90, 0, 0], n: 40, m: 10 });
      k.cyl(.158, .158, .018, 'crust', { at: [0, .009, 0], n: 40 });
      k.cyl(.148, .148, .022, 'cheese', { at: [0, .011, 0], n: 40 });
      const R = rng(9);
      for (let i = 0; i < 9; i++) { const a = i * 40 + R() * 20, d = i ? .05 + R() * .07 : 0; k.cyl(.02, .02, .025, 'topping', { at: [Math.sin(a * D) * d, .012, Math.cos(a * D) * d], n: 14 }); }
    } },
  burger: { cat: 'food', name: 'Burger', k: 'hamburger food fast', size: [.13, .11, .13], slots: [['bun', 'Bun', '#e2a55a'], ['patty', 'Burger', '#6b3b22'], ['cheese', 'Cheese', '#f6c343'], ['lettuce', 'Lettuce', '#7bc043']],
    draw(k) {
      k.cyl(.058, .06, .024, 'bun', { at: [0, .012, 0], n: 28 });
      k.cyl(.062, .062, .018, 'patty', { at: [0, .033, 0], n: 28 });
      k.box(.118, .005, .118, 'cheese', { at: [0, .044, 0], rot: [0, 45, 0], r: .002 });
      k.cyl(.066, .066, .008, 'lettuce', { at: [0, .05, 0], n: 14 });
      k.cyl(.054, .054, .008, 's1', { at: [0, .057, 0], n: 24 });
      k.ball(.062, 'bun', { at: [0, .06, 0], scl: [1, .72, 1], tl: Math.PI / 2, n: 28, m: 10 });
      const R = rng(4);
      for (let i = 0; i < 12; i++) { const a = R() * 360, t = 15 + R() * 50; k.ball(.004, 'seed', { at: [Math.sin(a * D) * Math.sin(t * D) * .062, .06 + Math.cos(t * D) * .045, Math.cos(a * D) * Math.sin(t * D) * .062], scl: [1, .5, 1.8], rot: [0, a, 0], n: 6, m: 4 }); }
    } },
  cake: { cat: 'food', name: 'Cake', k: 'birthday party dessert candles', size: [.4, .2, .4], slots: [['cake', 'Cake', '#f4c9d6'], ['icing', 'Icing', '#ffffff'], ['candles', 'Candles', '#3d6fe0']],
    draw(k) {
      k.cyl(.2, .19, .012, 'white', { at: [0, .006, 0], n: 40 });
      k.cyl(.15, .15, .1, 'cake', { at: [0, .062, 0], n: 40 });
      k.cyl(.153, .153, .018, 'icing', { at: [0, .118, 0], n: 40 });
      for (let i = 0; i < 16; i++) k.ball(.014, 'icing', { at: [Math.sin(i * 22.5 * D) * .151, .1, Math.cos(i * 22.5 * D) * .151], scl: [1, 1.6, 1], n: 10, m: 8 });
      for (let i = 0; i < 3; i++) { const x = (i - 1) * .05; k.cyl(.006, .006, .06, 'candles', { at: [x, .157, 0], n: 8 }); k.ball(.01, 'flame', { at: [x, .196, 0], scl: [1, 1.6, 1], n: 10, m: 8 }); }
    } },
  donut: { cat: 'food', name: 'Doughnut', k: 'donut sweet dessert', size: [.14, .05, .14], slots: [['dough', 'Dough', '#e2a55a'], ['icing', 'Icing', '#e05ca7']],
    draw(k) {
      k.torus(.045, .024, 'dough', { at: [0, .024, 0], rot: [90, 0, 0], n: 32, m: 14 });
      k.torus(.045, .025, 'icing', { at: [0, .03, 0], rot: [90, 0, 0], scl: [1, 1, .6], n: 32, m: 14 });
      const R = rng(2);
      for (let i = 0; i < 22; i++) { const a = R() * 360, d = .03 + R() * .03; k.box(.012, .003, .003, ['white', 's2', 's3', 'warm'][i % 4], { at: [Math.sin(a * D) * d, .047, Math.cos(a * D) * d], rot: [0, R() * 180, 0], r: .001 }); }
    } },
  apple: { cat: 'food', name: 'Apple', k: 'fruit', size: [.1, .11, .1], slots: [['apple', 'Apple', '#d8322b']],
    draw(k) {
      k.lathe([[0, .006], [.026, 0], [.044, .014], [.05, .04], [.047, .064], [.034, .08], [.014, .08], [.004, .072], [0, .07]], 'apple', { n: 32 });
      k.rod([0, .07, 0], [.004, .095, 0], .003, 'brown', { n: 6 });
      k.ball(.018, 'leaf', { at: [.016, .09, 0], rot: [0, 0, -40], scl: [1, .4, .55], n: 10, m: 8 });
    } },
  icecream: { cat: 'food', name: 'Ice cream', k: 'cone dessert sweet', size: [.09, .25, .09], slots: [['cone', 'Cone', '#d9a35b'], ['scoop', 'Scoop', '#f4c9d6'], ['scoop2', 'Scoop', '#7a4a2e']],
    draw(k) {
      k.cone(.035, .13, 'cone', { at: [0, .065, 0], rot: [180, 0, 0], n: 20 });
      k.ball(.041, 'scoop', { at: [0, .14, 0], n: 20, m: 14 });
      k.ball(.037, 'scoop2', { at: [0, .2, 0], n: 20, m: 14 });
      k.ball(.012, 's1', { at: [0, .243, 0], n: 10, m: 8 });
    } },
  plate: { cat: 'food', name: 'Plate', k: 'dish', top: true, size: [.27, .025, .27], slots: [['plate', 'Plate', '#ffffff'], ['rim', 'Rim', '#3d6fe0']],
    draw(k) {
      k.lathe([[0, 0], [.09, 0], [.1, .008], [.135, .02], [.132, .024], [.1, .014], [0, .012]], 'plate', { n: 40 });
      k.torus(.1265, .0045, 'rim', { at: [0, .0228, 0], rot: [90, 0, 0], scl: [1, 1, .5], n: 48, m: 6 });
    } },

  /* ===== vehicles ===== */
  car: { cat: 'vehicles', name: 'Car', k: 'auto taxi drive', size: [4.1, 1.6, 1.8], slots: [['body', 'Car', '#e8443a']], fin: 'plastic',
    draw(k) {
      k.box(3.9, .7, 1.7, 'body', { at: [0, .6, 0], r: .25, seg: 3 });
      k.box(2.1, .66, 1.5, 'body', { at: [-.2, 1.24, 0], r: .24, seg: 3 });
      k.box(1.86, .44, 1.53, 'glass', { at: [-.2, 1.26, 0], r: .12 });
      k.box(.06, .44, 1.3, 'glass', { at: [.86, 1.25, 0], r: .02 });
      k.box(.06, .42, 1.3, 'glass', { at: [-1.26, 1.25, 0], r: .02 });
      for (const x of [-1.25, 1.25]) for (const z of [-.78, .78]) { k.cyl(.33, .33, .24, 'tyre', { at: [x, .33, z], rot: [90, 0, 0], n: 24 }); k.cyl(.16, .16, .25, 'metal', { at: [x, .33, z], rot: [90, 0, 0], n: 16 }); }
      for (const z of [-.55, .55]) { k.box(.04, .12, .3, 'head', { at: [1.95, .72, z], r: .015 }); k.box(.04, .12, .3, 'tail', { at: [-1.95, .72, z], r: .015 }); }
      for (const x of [-1.98, 1.98]) k.box(.12, .16, 1.6, 'dark', { at: [x, .4, 0], r: .05 });
    } },
  bus: { cat: 'vehicles', name: 'Bus', k: 'school coach', size: [10.1, 3.1, 2.56], slots: [['body', 'Bus', '#f2b705'], ['stripe', 'Stripe', '#3f454d']], fin: 'plastic',
    draw(k) {
      k.box(10, 2.6, 2.5, 'body', { at: [0, 1.75, 0], r: .3, seg: 3 });
      k.box(8.6, .95, 2.53, 'glass', { at: [-.5, 2.25, 0], r: .1 });
      k.box(.06, 1.3, 2.1, 'glass', { at: [5.0, 2.05, 0], r: .03 });
      k.box(1.0, 1.9, .06, 'glass', { at: [3.8, 1.45, 1.25], r: .03 });
      k.box(10.02, .2, 2.52, 'stripe', { at: [0, 1.25, 0], r: .04 });
      for (const x of [-3.4, 3.4]) for (const z of [-1.1, 1.1]) { k.cyl(.48, .48, .32, 'tyre', { at: [x, .48, z], rot: [90, 0, 0], n: 24 }); k.cyl(.24, .24, .33, 'metal', { at: [x, .48, z], rot: [90, 0, 0], n: 16 }); }
      for (const z of [-.9, .9]) { k.box(.05, .18, .36, 'head', { at: [5.01, .85, z], r: .02 }); k.box(.05, .18, .3, 'tail', { at: [-5.01, .85, z], r: .02 }); }
    } },
  bike: { cat: 'vehicles', name: 'Bicycle', k: 'bike cycle', size: [1.66, 1.06, .56], slots: [['frame', 'Frame', '#3d6fe0']], fin: 'plastic',
    draw(k) {
      for (const x of [-.55, .55]) { k.torus(.32, .03, 'tyre', { at: [x, .35, 0], n: 32, m: 8 }); k.cyl(.035, .035, .1, 'metal', { at: [x, .35, 0], rot: [90, 0, 0], n: 10 }); for (let s = 0; s < 6; s++) k.rod([x, .35, 0], [x + Math.cos(s * 30 * D) * .3, .35 + Math.sin(s * 30 * D) * .3, 0], .004, 'metal', { n: 4 }), k.rod([x, .35, 0], [x - Math.cos(s * 30 * D) * .3, .35 - Math.sin(s * 30 * D) * .3, 0], .004, 'metal', { n: 4 }); }
      const bb = [-.05, .32, 0], seat = [-.22, .86, 0], head = [.42, .84, 0], rh = [-.55, .35, 0], fh = [.55, .35, 0];
      [[bb, seat], [bb, head], [seat, head], [bb, rh], [seat, rh], [head, fh]].forEach(([a, b]) => k.rod(a, b, .02, 'frame', { n: 10 }));
      k.rod(head, [.38, 1.0, 0], .018, 'frame', { n: 8 });
      k.rod([.38, 1.0, -.25], [.38, 1.0, .25], .016, 'dark', { n: 8 });
      k.rod(seat, [-.24, .95, 0], .014, 'metal', { n: 8 });
      k.box(.24, .05, .12, 'dark', { at: [-.25, .98, 0], r: .02 });
      k.cyl(.07, .07, .02, 'metal', { at: [-.05, .32, .05], rot: [90, 0, 0], n: 16 });
    } },
  boat: { cat: 'vehicles', name: 'Sailboat', k: 'boat ship sea yacht', size: [3.6, 3.9, 1.5], slots: [['hull', 'Boat', '#3d6fe0'], ['trim', 'Stripe', '#ffffff'], ['sail', 'Sail', '#fbfaf7']], fin: 'plastic',
    draw(k) {
      k.ball(1, 'hull', { at: [0, .6, 0], scl: [1.8, .6, .72], t0: Math.PI / 2, tl: Math.PI / 2, n: 32, m: 10 });
      k.box(3.5, .06, 1.38, 'trim', { at: [0, .6, 0], r: .03, scl: [1, 1, 1] });
      k.torus(1, .04, 'trim', { at: [0, .6, 0], rot: [90, 0, 0], scl: [1.8, .72, 1], n: 48, m: 8 });
      k.rod([.2, .6, 0], [.2, 3.85, 0], .04, 'dark', { n: 10 });
      k.shape([[0, 0], [1.4, 0], [0, 2.9]], .02, 'sail', { at: [.28, .85, 0] });
      k.shape([[0, 0], [-1.0, 0], [0, 2.4]], .02, 'sail', { at: [.12, .85, 0] });
    } },
  plane: { cat: 'vehicles', name: 'Plane', k: 'aeroplane airplane fly', size: [4.3, 1.7, 4.2], slots: [['body', 'Plane', '#3d6fe0'], ['wings', 'Wings', '#f2b705']], fin: 'plastic',
    draw(k) {
      k.caps(.45, 2.6, 'body', { at: [0, .95, 0], rot: [0, 0, 90], n: 24 });
      k.box(1.1, .09, 4.2, 'wings', { at: [.2, .9, 0], r: .04 });
      k.box(.7, .8, .07, 'wings', { at: [-1.65, 1.45, 0], rot: [0, 0, -20], r: .03 });
      k.box(.5, .07, 1.5, 'wings', { at: [-1.75, 1.05, 0], r: .03 });
      k.ball(.32, 'glass', { at: [.45, 1.3, 0], scl: [1.4, .75, .8], n: 20, m: 12 });
      k.ball(.12, 'dark', { at: [2.05, .95, 0], n: 14, m: 10 });
      k.box(.04, 1.2, .14, 'dark', { at: [2.12, .95, 0], rot: [30, 0, 0], r: .02 });
      for (const z of [-.5, .5]) { k.rod([.4, .7, z * .6], [.4, .18, z], .025, 'dark', { n: 8 }); k.cyl(.14, .14, .08, 'tyre', { at: [.4, .14, z], rot: [90, 0, 0], n: 16 }); }
      k.rod([-1.5, .75, 0], [-1.5, .12, 0], .02, 'dark', { n: 6 }); k.cyl(.08, .08, .05, 'tyre', { at: [-1.5, .09, 0], rot: [90, 0, 0], n: 12 });
    } },
  rocket: { cat: 'vehicles', name: 'Rocket', k: 'space ship moon', size: [1.5, 3.3, 1.5], slots: [['body', 'Rocket', '#ffffff'], ['nose', 'Nose & fins', '#e8443a']], fin: 'plastic',
    draw(k) {
      k.lathe([[0, .3], [.38, .3], [.46, .8], [.48, 1.6], [.44, 2.2], [0, 2.2]], 'body', { n: 32 });
      k.lathe([[0, 2.18], [.44, 2.18], [.36, 2.6], [.2, 2.95], [0, 3.15]], 'nose', { n: 32 });
      for (let i = 0; i < 3; i++) { const a = i * 120; k.shape([[0, 0], [.4, -.1], [.36, .6], [0, .9]], .06, 'nose', { at: [Math.sin(a * D) * .38, .3, Math.cos(a * D) * .38], rot: [0, a - 90, 0] }); }
      k.torus(.15, .035, 'metal', { at: [0, 1.7, .455], n: 24, m: 8 });
      k.cyl(.15, .15, .02, 'glass', { at: [0, 1.7, .46], rot: [90, 0, 0], n: 24 });
      k.cyl(.22, .3, .3, 'dark', { at: [0, .15, 0], n: 24 });
    } },

  /* ===== fun ===== */
  balloon: { cat: 'fun', name: 'Balloon', k: 'party float', size: [.32, 1.62, .32], slots: [['balloon', 'Balloon', '#e8443a']], fin: 'plastic',
    draw(k) {
      k.lathe([[0, 0], [.03, .015], [.1, .07], [.15, .18], [.155, .26], [.13, .34], [.07, .39], [0, .4]], 'balloon', { at: [0, 1.22, 0], n: 32 });
      k.cone(.018, .03, 'balloon', { at: [0, 1.21, 0], rot: [180, 0, 0], n: 10 });
      k.rod([0, 0, 0], [0, 1.2, 0], .0025, 'white', { n: 4 });
    } },
  gift: { cat: 'fun', name: 'Present', k: 'gift box birthday party', size: [.42, .44, .42], slots: [['box', 'Box', '#3d6fe0'], ['ribbon', 'Ribbon', '#f2b705']], fin: 'plastic',
    draw(k) {
      k.box(.4, .3, .4, 'box', { at: [0, .15, 0], r: .015 });
      k.box(.41, .31, .07, 'ribbon', { at: [0, .155, 0], r: .01 });
      k.box(.07, .31, .41, 'ribbon', { at: [0, .155, 0], r: .01 });
      for (const s of [-1, 1]) k.torus(.05, .018, 'ribbon', { at: [s * .05, .35, 0], rot: [0, 0, s * 35], scl: [1, 1, .6], n: 20, m: 8 });
      k.ball(.03, 'ribbon', { at: [0, .32, 0], n: 12, m: 10 });
    } },
  star: { cat: 'fun', name: 'Star', k: 'shape decoration', size: [.8, .78, .22], slots: [['star', 'Star', '#f2b705']], fin: 'plastic',
    draw(k) {
      const pts = [];
      for (let i = 0; i < 10; i++) { const r = i % 2 ? .17 : .4, a = i * 36 * D; pts.push([Math.sin(a) * r, Math.cos(a) * r]); }
      k.shape(pts, .1, 'star', { at: [0, .33, 0], bevel: .035 });
    } },
  heart: { cat: 'fun', name: 'Heart', k: 'love shape valentine', size: [.72, .66, .24], slots: [['heart', 'Heart', '#e8443a']], fin: 'plastic',
    draw(k) {
      const T = k.T, s = new T.Shape();
      s.moveTo(0, -.3); s.bezierCurveTo(-.08, -.22, -.34, -.08, -.34, .08); s.bezierCurveTo(-.34, .24, -.2, .3, -.12, .3); s.bezierCurveTo(-.05, .3, 0, .25, 0, .2);
      s.bezierCurveTo(0, .25, .05, .3, .12, .3); s.bezierCurveTo(.2, .3, .34, .24, .34, .08); s.bezierCurveTo(.34, -.08, .08, -.22, 0, -.3);
      k.path(s, .12, 'heart', { at: [0, .33, 0], bevel: .04 });
    } },
  trophy: { cat: 'fun', name: 'Trophy', k: 'cup prize winner award', size: [.34, .46, .2], slots: [['cup', 'Trophy', '#e0b23c', { metal: true }], ['base', 'Base', '#2f2b28']],
    draw(k) {
      k.box(.2, .08, .2, 'base', { at: [0, .04, 0], r: .01 });
      k.lathe([[0, .08], [.06, .08], [.05, .1], [.018, .14], [.018, .2], [.035, .22], [.1, .3], [.115, .42], [.105, .42], [.09, .32], [0, .27]], 'cup', { n: 32 });
      for (const s of [-1, 1]) k.torus(.05, .01, 'cup', { at: [s * .11, .36, 0], rot: [0, 0, s * -90], arc: Math.PI, n: 16, m: 6 });
    } },
  beachBall: { cat: 'fun', name: 'Beach ball', k: 'ball toy play', size: [.4, .4, .4], slots: [['a', 'Stripes', '#e8443a'], ['b', 'Stripes', '#f2b705'], ['c', 'Stripes', '#3d6fe0']], fin: 'plastic',
    draw(k) {
      for (let i = 0; i < 6; i++) k.ball(.2, i % 2 ? 'white' : ['a', 'b', 'c'][i / 2], { at: [0, .2, 0], p0: i * Math.PI / 3, pl: Math.PI / 3, n: 8, m: 20 });
      k.ball(.045, 'white', { at: [0, .2, 0], scl: [1, 1, 1], t0: 0, tl: .25, n: 16, m: 4 });
    } },
};

export const PROP_LIST = Object.keys(PROPS);
export const propDef = kind => PROPS[kind] || null;
export const propIcon = kind => { const d = PROPS[kind]; const c = d && PROP_CATS.find(x => x[0] === d.cat); return c ? c[2] : 'cube'; };
export const propDefaults = kind => Object.fromEntries((PROPS[kind] || { slots: [] }).slots.map(([s, , c]) => [s, c]));
/** Room it needs on the floor, from its middle (metres). */
export const propRoom = kind => { const s = (PROPS[kind] || {}).size || [1, 1, 1]; return Math.max(.12, Math.hypot(s[0], s[2]) / 2); };

/* ---------- building ---------- */
const GEO = new Map(); // kind -> [{ slot, geo }]

function merge(T, geos) {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, i = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, n = P.count;
    pos.set(P.array.subarray(0, n * 3), v * 3); nor.set(N.array.subarray(0, n * 3), v * 3); if (U) uv.set(U.array.subarray(0, n * 2), v * 2);
    if (g.index) { const a = g.index.array; for (let k = 0; k < g.index.count; k++) idx[i++] = a[k] + v; }
    else for (let k = 0; k < n; k++) idx[i++] = v + k;
    v += n; g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  out.setAttribute('uv', new T.BufferAttribute(uv, 2));
  out.setIndex(new T.BufferAttribute(idx, 1));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

function shapesOf(kind) {
  if (GEO.has(kind)) return GEO.get(kind);
  const T = S.T, def = PROPS[kind], kit = makeKit();
  def.draw(kit);
  const by = new Map();
  for (const [g, slot] of kit.out) { if (!by.has(slot)) by.set(slot, []); by.get(slot).push(g); }
  const list = [...by].map(([slot, gs]) => ({ slot, geo: merge(T, gs) }));
  GEO.set(kind, list);
  return list;
}

const ROUGH = { clay: .82, plastic: .32 };
function slotMaterial(o, slot, ramp) {
  const T = S.T, def = PROPS[o.prop.kind], spec = def.slots.find(s => s[0] === slot), fx = FIXED[slot];
  const flags = (spec && spec[3]) || fx || {}, color = spec ? (o.prop.cols[slot] || spec[2]) : fx ? fx.c : '#888888', fin = o.prop.finish;
  let m;
  if (flags.glow >= 1) m = new T.MeshBasicMaterial({ color }); // a light or a flame: its own colour, whatever the lighting
  else if (flags.glow) m = new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: flags.glow, roughness: .5 });
  else if (flags.glass) m = new T.MeshPhysicalMaterial({ color, roughness: .05, transparent: true, opacity: spec ? .62 : .42, clearcoat: 1, depthWrite: false });
  else if (flags.water) m = new T.MeshPhysicalMaterial({ color, roughness: .1, specularIntensity: .4, transparent: true, opacity: .9 }); // weak reflections, or seen from low down the sea turns grey
  else if (flags.alpha) m = new T.MeshBasicMaterial({ color, transparent: true, opacity: flags.alpha, depthWrite: false });
  else if (fin === 'cartoon') m = new T.MeshToonMaterial({ color, gradientMap: ramp });
  else if (flags.metal) m = new T.MeshPhysicalMaterial({ color, metalness: 1, roughness: .28 });
  else m = new T.MeshPhysicalMaterial({ color, roughness: flags.rough ?? ROUGH[fin] ?? .8, clearcoat: fin === 'plastic' ? .4 : 0, clearcoatRoughness: .2 });
  if (flags.double) m.side = T.DoubleSide;
  m.userData.slot = slot; m.userData.toon = !!m.isMeshToonMaterial;
  return m;
}

/** Build a prop for the scene: one mesh per colour, sharing geometry with every other copy. */
export function buildProp(o, ramp) {
  const T = S.T, root = new T.Group(), mats = {};
  if (!PROPS[o.prop.kind]) return root;
  for (const { slot, geo } of shapesOf(o.prop.kind)) {
    const m = new T.Mesh(geo, (mats[slot] = slotMaterial(o, slot, ramp)));
    const fx = FIXED[slot];
    m.castShadow = !(fx && (fx.alpha || fx.glass || fx.glow)); m.receiveShadow = true;
    m.userData.shared = false; m.name = o.prop.kind + '-' + slot;
    root.add(m);
  }
  root.userData.mats = mats;
  return root;
}

/** Update colours and finish in place; false means the materials must be rebuilt. */
export function refreshProp(o, obj) {
  const def = PROPS[o.prop.kind], M = obj.userData.mats; if (!def || !M) return false;
  const toon = o.prop.finish === 'cartoon';
  for (const [slot, , dflt, flags] of def.slots) {
    const m = M[slot]; if (!m) continue;
    const c = o.prop.cols[slot] || dflt;
    const special = flags && (flags.glow || flags.glass || flags.water || flags.metal);
    if (!special && m.userData.toon !== toon) return false;
    m.color.set(c); if (flags && flags.glow && m.emissive) m.emissive.set(c);
    if (!special && !toon) { m.roughness = ROUGH[o.prop.finish] ?? .8; m.clearcoat = o.prop.finish === 'plastic' ? .4 : 0; }
  }
  for (const slot in M) { const fx = FIXED[slot]; if (fx && !fx.glow && !fx.glass && !fx.alpha && !fx.metal && M[slot].userData.toon !== toon) return false; }
  return true;
}
