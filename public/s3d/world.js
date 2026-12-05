// Sky, sun, ground and haze: everything under "World" in the scene list.
import { S } from './state.js';

export const SKIES = {
  day:    { name: 'Day',     top: '#2f6fd0', hor: '#d3e4f3', bot: '#a7bd9c', ground: '#8fae76', sun: '#fff4e2', sunI: 3.0, hemi: ['#d3e4f3', '#6f7d5e'], hemiI: 1.1, env: .45, az: 35,  el: 50, haze: .2 },
  sunset: { name: 'Sunset',  top: '#2a3a7a', hor: '#f7a466', bot: '#6c5a50', ground: '#8c7159', sun: '#ffb27a', sunI: 2.6, hemi: ['#f6b48a', '#4a3a40'], hemiI: .9,  env: .35, az: 250, el: 9,  haze: .45 },
  night:  { name: 'Night',   top: '#04071a', hor: '#1d2a4c', bot: '#0f1320', ground: '#2c3444', sun: '#a9bcff', sunI: .45, hemi: ['#34446e', '#10131b'], hemiI: .32, env: .08, az: 120, el: 40, haze: .3, stars: true },
  studio: { name: 'Studio',  top: '#d4d0c9', hor: '#edeae5', bot: '#e7e4df', ground: '#e4e1db', sun: '#ffffff', sunI: 2.2, hemi: ['#ffffff', '#b9b5ae'], hemiI: 1.25, env: .7, az: 30,  el: 58, haze: .55 },
  plain:  { name: 'Colour',  top: null,      hor: null,      bot: null,      ground: '#cfcac2', sun: '#ffffff', sunI: 2.4, hemi: ['#ffffff', '#a8a49e'], hemiI: 1.1, env: .55, az: 40,  el: 55, haze: 0 },
};

export const defaultWorld = (sky = 'day') => {
  const p = SKIES[sky];
  return { sky, bg: '#9cc3f0', ground: true, groundColor: null, az: p.az, el: p.el, sun: 1, haze: p.haze, shadows: true };
};

const SKY_VS = `varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
const SKY_FS = `uniform vec3 top; uniform vec3 hor; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float sunOn;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 c = h > 0.0 ? mix(hor, top, pow(smoothstep(0.0, 1.0, h), 0.55)) : mix(hor, bot, smoothstep(0.0, 0.2, -h));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  c += sunCol * sunOn * (smoothstep(0.9993, 0.9997, s) * 1.6 + pow(s, 18.0) * 0.22);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const W = {};

export function initWorld(scene, renderer) {
  const T = S.T;
  W.scene = scene;
  W.sky = new T.Mesh(new T.SphereGeometry(900, 48, 24), new T.ShaderMaterial({
    vertexShader: SKY_VS, fragmentShader: SKY_FS, side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new T.Color() }, hor: { value: new T.Color() }, bot: { value: new T.Color() }, sunDir: { value: new T.Vector3(0, 1, 0) }, sunCol: { value: new T.Color() }, sunOn: { value: 1 } },
  }));
  W.sky.renderOrder = -10; W.sky.frustumCulled = false; W.sky.userData.world = true;
  scene.add(W.sky);

  // stars for the night sky
  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random(), v = Math.random() * .92 + .04, th = 2 * Math.PI * u, ph = Math.acos(1 - v);
    pos.set([Math.sin(ph) * Math.cos(th) * 850, Math.cos(ph) * 850, Math.sin(ph) * Math.sin(th) * 850], i * 3);
  }
  const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  W.stars = new T.Points(sg, new T.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: .8, depthWrite: false }));
  W.stars.frustumCulled = false; W.sky.add(W.stars);

  W.ground = new T.Mesh(new T.CircleGeometry(500, 96).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ roughness: 1, metalness: 0 }));
  W.ground.receiveShadow = true; W.ground.userData.world = true;
  scene.add(W.ground);

  const coarse = matchMedia('(pointer:coarse)').matches;
  W.sun = new T.DirectionalLight(0xffffff, 3);
  W.sun.castShadow = true;
  W.sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(W.sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: .5, far: 120 });
  W.sun.shadow.bias = -.0004; W.sun.shadow.normalBias = .03;
  scene.add(W.sun, W.sun.target);

  W.hemi = new T.HemisphereLight(0xffffff, 0x888888, 1);
  scene.add(W.hemi);

  const pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new T.RoomEnvironment(), .04).texture;
  pm.dispose();
  scene.fog = new T.Fog(0xffffff, 60, 400);
}

export function sunDir(w = S.doc.world) {
  const az = w.az * Math.PI / 180, el = w.el * Math.PI / 180;
  return new S.T.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}

export function applyWorld(w = S.doc.world) {
  const T = S.T, p = SKIES[w.sky] || SKIES.day, u = W.sky.material.uniforms;
  const bg = w.bg || '#9cc3f0';
  const plain = w.sky === 'plain';
  u.top.value.set(plain ? bg : p.top); u.hor.value.set(plain ? bg : p.hor); u.bot.value.set(plain ? bg : p.bot);
  u.sunCol.value.set(p.sun); u.sunOn.value = plain || w.sky === 'studio' ? 0 : 1;
  const d = sunDir(w);
  u.sunDir.value.copy(d);
  W.stars.visible = !!p.stars;
  W.ground.visible = w.ground;
  W.ground.material.color.set(w.groundColor || p.ground);
  W.sun.color.set(p.sun);
  W.sun.intensity = p.sunI * w.sun;
  W.sun.position.copy(d).multiplyScalar(40);
  W.sun.castShadow = w.shadows;
  W.hemi.color.set(p.hemi[0]); W.hemi.groundColor.set(p.hemi[1]); W.hemi.intensity = p.hemiI;
  W.scene.environmentIntensity = p.env;
  const far = 420 - w.haze * 390;
  W.scene.fog.color.set(plain ? bg : p.hor);
  W.scene.fog.near = far * .12; W.scene.fog.far = far;
  lightShadows(w);
}

/** Lamps and spotlights follow the Shadows switch; only the first four cast shadows, so big scenes stay quick. */
export function lightShadows(w = S.doc.world) {
  let n = 0;
  W.scene.traverse(o => { if ((o.isPointLight || o.isSpotLight) && o.userData.oid) o.castShadow = w.shadows && o.visible && n++ < 4; });
}

/** Keep the sky centred on whichever camera is drawing. */
export function followCamera(cam) { W.sky.position.copy(cam.getWorldPosition(new S.T.Vector3())); }
export const world = W;
