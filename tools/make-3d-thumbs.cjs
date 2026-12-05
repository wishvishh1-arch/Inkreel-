// Renders the pictures for the 3D studio's Add dialog (and, later, its ready-made scenes) into sprite sheets.
// Run with the site running locally:  PORT=4310 node server/index.js  then  node tools/make-3d-thumbs.cjs [http://localhost:4310]
// Writes public/s3d/props.webp (the Add dialog) and public/s3d/scenes.webp (the New dialog). Set SHEET=/path/file.png to also save a big labelled sheet for checking by eye,
// and ONLY=kind,kind to put just those, larger, on the sheet (the sprite is then left alone).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.argv[2] || 'http://localhost:4310';
const OUT = path.join(__dirname, '..', 'public', 's3d');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(BASE + '/#studio3d');
  await page.waitForFunction(() => document.querySelector('#v3load').hidden, null, { timeout: 60000 });
  const res = await page.evaluate(async ({ sheet, only }) => {
    const { S } = await import('/s3d/state.js');
    for (let i = 0; i < 300 && !(S.T && S.doc); i++) await new Promise(f => setTimeout(f, 100)); // wait for the studio to start
    const T = S.T;
    const { PROP_LIST, PROPS } = await import('/s3d/props.js');
    const { newObject, build } = await import('/s3d/objects.js');
    const R = only ? 512 : 256, CELL = 128, COLS = only ? 4 : 10, BIG = only ? 400 : 200;
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1); r.setSize(R, R); r.toneMapping = T.NeutralToneMapping; r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    const sc = new T.Scene(), pm = new T.PMREMGenerator(r);
    sc.environment = pm.fromScene(new T.RoomEnvironment(), .04).texture; sc.environmentIntensity = .5;
    sc.add(new T.HemisphereLight('#ffffff', '#8c887e', 1.1));
    const sun = new T.DirectionalLight('#fff6ea', 2.4); sun.position.set(3, 6, 5); sc.add(sun);
    // a soft shadow straight underneath, so things look like they stand on something
    const top = new T.DirectionalLight('#ffffff', .25); top.castShadow = true; top.shadow.mapSize.set(1024, 1024); top.shadow.radius = 6; top.shadow.bias = -.0005;
    sc.add(top, top.target);
    const catcher = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: .17 })); catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; sc.add(catcher);
    const cam = new T.PerspectiveCamera(28, 1, .005, 500);
    const flat = new Set(['rug', 'road', 'crossing', 'water', 'pizza', 'plate', 'pond']), wallish = new Set(['picture', 'clock', 'window', 'door', 'wall']);
    const along = new Set(['car', 'bus', 'bike', 'boat', 'plane']), floating = new Set(['cloud', 'picture', 'clock', 'window']);
    const sprite = document.createElement('canvas'); sprite.width = COLS * CELL; sprite.height = Math.ceil(PROP_LIST.length / COLS) * CELL;
    const sx = sprite.getContext('2d'); sx.imageSmoothingQuality = 'high';
    const big = sheet ? document.createElement('canvas') : null;
    const list = only ? only.split(',') : PROP_LIST;
    if (big) { big.width = COLS * BIG; big.height = Math.ceil(list.length / COLS) * (BIG + 30); const g = big.getContext('2d'); g.fillStyle = '#f3f1ec'; g.fillRect(0, 0, big.width, big.height); }
    const box = new T.Box3(), v = new T.Vector3();
    list.forEach((kind, i) => {
      const o = newObject('prop', { prop: { kind } }); o.pos = [0, 0, 0];
      const obj = build(o); sc.add(obj); obj.updateMatrixWorld(true);
      box.setFromObject(obj);
      const c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3());
      const span = Math.max(s.x, s.z, .05);
      catcher.visible = top.castShadow = !floating.has(kind);
      catcher.position.set(c.x, box.min.y + .0005, c.z); catcher.scale.set(span * 3, span * 3, 1);
      top.position.set(c.x + span * .08, box.max.y + span * 2, c.z + span * .12); top.target.position.set(c.x, box.min.y, c.z); top.target.updateMatrixWorld();
      Object.assign(top.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: .001, far: s.y + span * 4 }); top.shadow.camera.updateProjectionMatrix();
      top.shadow.radius = 9;
      const dir = (flat.has(kind) ? v.set(.45, 1.0, .75) : wallish.has(kind) ? v.set(.32, .16, 1) : along.has(kind) ? v.set(.75, .42, .9) : v.set(.62, .45, 1)).normalize().clone();
      // back off until all eight corners are inside the picture, with a small margin
      cam.position.copy(c).addScaledVector(dir, 1); cam.lookAt(c); cam.updateMatrixWorld();
      let need = 0; const tan = Math.tan(cam.fov * Math.PI / 360) * .9;
      for (let k = 0; k < 8; k++) {
        const p = new T.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
        const q = p.clone().sub(c); const depth = q.dot(dir), lat = q.clone().addScaledVector(dir, -depth).length();
        need = Math.max(need, lat / tan + depth);
      }
      cam.near = need / 100; cam.far = need * 10; cam.updateProjectionMatrix();
      cam.position.copy(c).addScaledVector(dir, need); cam.lookAt(c);
      r.render(sc, cam);
      sx.drawImage(r.domElement, (i % COLS) * CELL, Math.floor(i / COLS) * CELL, CELL, CELL);
      if (big) { const g = big.getContext('2d'), X = (i % COLS) * BIG, Y = Math.floor(i / COLS) * (BIG + 30); g.drawImage(r.domElement, X, Y, BIG, BIG); g.fillStyle = '#222'; g.font = '15px sans-serif'; g.fillText(`${PROPS[kind].name} (${kind})`, X + 6, Y + BIG + 20); }
      sc.remove(obj);
    });
    r.dispose();
    // the ready-made scenes, through the studio's own renderer and camera: an empty stage first, then SCENES in order
    let scenes = null;
    if (!only) {
      const { SCENES, sceneDoc } = await import('/s3d/scenes.js');
      const files = await import('/s3d/files.js'), eng = await import('/s3d/engine.js');
      const W = 320, H = 180, list = [files.blankDoc('16:9'), ...SCENES.map(x => sceneDoc(x.id, '16:9'))];
      const sp = document.createElement('canvas'); sp.width = W * list.length; sp.height = H;
      const g = sp.getContext('2d'); g.imageSmoothingQuality = 'high';
      for (let i = 0; i < list.length; i++) {
        await files.loadScene(files.cleanDoc(list[i]));
        g.drawImage(eng.renderShot(W * 2, H * 2), i * W, 0, W, H);
      }
      scenes = sp.toDataURL('image/webp', .82);
    }
    return { sprite: sprite.toDataURL('image/webp', .86), scenes, sheet: big ? big.toDataURL('image/png') : null, n: PROP_LIST.length };
  }, { sheet: !!process.env.SHEET, only: process.env.ONLY || '' });
  if (!process.env.ONLY) {
    fs.writeFileSync(path.join(OUT, 'props.webp'), Buffer.from(res.sprite.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(OUT, 'scenes.webp'), Buffer.from(res.scenes.split(',')[1], 'base64'));
  }
  if (res.sheet) fs.writeFileSync(process.env.SHEET, Buffer.from(res.sheet.split(',')[1], 'base64'));
  const size = f => fs.statSync(path.join(OUT, f)).size;
  console.log(process.env.ONLY ? `close-ups -> ${process.env.SHEET}` : `${res.n} objects -> public/s3d/props.webp (${size('props.webp')} bytes), scenes -> public/s3d/scenes.webp (${size('scenes.webp')} bytes)`);
  await browser.close();
})();
