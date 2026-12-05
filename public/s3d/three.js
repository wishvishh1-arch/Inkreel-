// Loads three.js. The site serves its own copy; if that file is missing (for example in a preview copy of the page),
// the same version comes from a public CDN instead. Every part must come from one place so there is one three.js.
const V = '0.187.0';
const CDN = `https://cdn.jsdelivr.net/npm/three@${V}`;
const ADDONS = {
  OrbitControls: 'controls/OrbitControls.js', TransformControls: 'controls/TransformControls.js',
  GLTFLoader: 'loaders/GLTFLoader.js', OBJLoader: 'loaders/OBJLoader.js', STLLoader: 'loaders/STLLoader.js',
  GLTFExporter: 'exporters/GLTFExporter.js', Font: 'loaders/FontLoader.js', TextGeometry: 'geometries/TextGeometry.js',
  RoundedBoxGeometry: 'geometries/RoundedBoxGeometry.js', RoomEnvironment: 'environments/RoomEnvironment.js',
  cloneSkinned: 'utils/SkeletonUtils.js',
};

export async function loadThree() {
  try {
    return await import(new URL('../vendor/three3d.js', import.meta.url).href);
  } catch (_) {
    const core = await import(`${CDN}/+esm`);
    const out = { ...core };
    await Promise.all(Object.entries(ADDONS).map(async ([name, file]) => {
      const m = await import(`${CDN}/examples/jsm/${file}/+esm`);
      out[name] = name === 'cloneSkinned' ? m.clone : m[name];
    }));
    return out;
  }
}

export async function loadFont() {
  for (const url of [new URL('../vendor/rubik-bold.typeface.json', import.meta.url).href, `${CDN}/examples/fonts/helvetiker_bold.typeface.json`]) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch (_) { /* try the next one */ }
  }
  throw new Error('font');
}
