// The side panel: the scene list (with World first) and the settings of whatever is selected.
import { S, on, emit, byId, primary, kids, r4, clamp, fmtT } from './state.js';
import { E, invalidate, setCamView } from './engine.js';
import { applyWorld, SKIES } from './world.js';
import { PALETTE, FINISHES, finishDefault, TYPE_NAMES, objIcon, objKind, isMeshType, isLight, POSES, poseData, jointName, JOINTS } from './objects.js';
import { hasKeys, walkCycle, fullTurn, capture, touched, evalAt } from './anim.js';
import * as ops from './ops.js';
import { PROPS, PROP_FINISHES } from './props.js';

const $ = s => document.querySelector(s);
let K; // the shared kit (icon, esc, toast…)
const ic = n => K.icon(n), esc = s => K.esc(s);

const AXES = ['X', 'Y', 'Z'];
const CHAR_PARTS = [['skin', 'Skin'], ['hair', 'Hair'], ['top', 'Top'], ['bottom', 'Trousers'], ['shoes', 'Shoes']];
const CHAR_FINISH = [['clay', 'Clay'], ['plastic', 'Plastic'], ['cartoon', 'Cartoon']];
const LIGHT_COLS = ['#ffffff', '#ffd9a8', '#ffb36b', '#ff6b5a', '#8fb8ff', '#b48cff', '#7be0a8'];

/* ---------- small helpers ---------- */
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setPath = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
const num = (v, d = 2) => { const k = 10 ** d, n = Math.round(v * k) / k; return Object.is(n, -0) ? 0 : n; };
const deg = r => r * 180 / Math.PI;

function rowsInOrder() {
  const out = [], walk = (parent, d) => S.doc.objects.filter(o => (o.parent || null) === parent).forEach(o => { out.push([o, d]); walk(o.id, d + 1); });
  walk(null, 0);
  return out;
}

/* ---------- scene list ---------- */
export function renderList() {
  const ol = $('#ol3');
  const sel = new Set(S.sel);
  let h = `<li class="orow world${S.world ? ' on' : ''}"><button class="oname" data-world>${ic('globe')}<span>World</span><small>Sky, sun, ground</small></button></li>`;
  for (const [o, d] of rowsInOrder()) {
    const cam = o.type === 'camera';
    h += `<li class="orow${sel.has(o.id) ? ' on' : ''}${o.vis ? '' : ' off'}" style="--d:${d}"><button class="oname" data-id="${o.id}" title="${esc(o.name)}">${ic(objIcon(o))}<span>${esc(o.name)}</span>${hasKeys(o) ? '<i class="kdot" title="Moves on the timeline"></i>' : ''}</button>`
      + (cam ? '<span class="oeye-sp"></span>' : `<button class="ib oeye" data-eye="${o.id}" aria-label="${o.vis ? 'Hide' : 'Show'} ${esc(o.name)}" title="${o.vis ? 'Hide' : 'Show'}${isLight(o.type) ? (o.vis ? ' (turns the light off)' : ' (turns the light on)') : ''}">${ic(o.vis ? 'eye' : 'eyeoff')}</button>`)
      + '</li>';
  }
  ol.innerHTML = h;
  const p = primary(), n = S.sel.length, onlyCam = n > 0 && S.sel.every(id => byId(id) && byId(id).type === 'camera');
  $('#olMulti3').setAttribute('aria-pressed', String(S.multi));
  $('#olDup3').disabled = !n || onlyCam;
  $('#olDel3').disabled = !n || onlyCam;
  $('#olGroup3').disabled = n < 2;
  const ug = $('#olUngroup3'); ug.hidden = !(p && p.type === 'group' && n === 1);
  $('#olGroup3').hidden = !ug.hidden;
  const on = ol.querySelector('.orow.on');
  if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
}

function listClick(e) {
  const eye = e.target.closest('[data-eye]');
  if (eye) {
    const o = byId(eye.dataset.eye); if (!o) return;
    o.vis = !o.vis; ops.objectChanged(o); ops.attachGizmo(); ops.commit(); renderList();
    return;
  }
  const b = e.target.closest('.oname'); if (!b) return;
  if (b.dataset.world !== undefined) { S.pose = false; ops.select([], { world: true }); return; }
  const id = b.dataset.id, add = S.multi || e.shiftKey || e.ctrlKey || e.metaKey;
  if (add) { const s = S.sel.includes(id) ? S.sel.filter(x => x !== id) : [...S.sel, id]; ops.select(s); }
  else {
    if (S.pose && primary() && primary().id !== id) S.pose = false;
    ops.select([id]);
  }
  emit('listPicked', id);
}

/* ---------- settings of the selection ---------- */
function xyz(label, f, vals, step, unit, extra = '') {
  return `<div class="xyz" data-row="${f}"><span class="lab">${label}</span>${vals.map((v, i) => `<label class="ax ax${i}"><span>${AXES[i]}</span><input type="text" inputmode="decimal" spellcheck="false" autocomplete="off" data-step="${step}" data-t="${f}${i}" value="${v}" aria-label="${label} ${AXES[i]}${unit ? ' in ' + unit : ''}"></label>`).join('')}${extra}</div>`;
}

function transformVals(obj) {
  const T = S.T, e = new T.Euler().setFromQuaternion(obj.quaternion, 'XYZ');
  return { p: obj.position.toArray().map(v => num(v)), r: [e.x, e.y, e.z].map(v => num(deg(v), 1)), s: obj.scale.toArray().map(v => num(v)) };
}

function placeSection(o, obj) {
  const v = transformVals(obj), inGroup = o.parent ? ' <small>(inside its group)</small>' : '';
  const noRot = o.type === 'lamp', noSize = o.type === 'camera' || isLight(o.type);
  let h = `<section class="pp"><h3>Place${inGroup}</h3>` + xyz('Position', 'p', v.p, .1, 'metres');
  if (!noRot) h += xyz('Turn', 'r', v.r, 5, 'degrees');
  if (!noSize) h += xyz('Size', 's', v.s, .1, '', `<button class="ib lock" data-a="lock" aria-pressed="${S.lock}" aria-label="Keep proportions" title="${S.lock ? 'Proportions locked: all sides change together' : 'Proportions unlocked: each side changes on its own'}">${ic('lock')}</button>`);
  h += `<p class="note">Drag the handles in the scene, or type numbers here. Positions are in metres.</p>`;
  if (!noSize) h += `<button class="btn sm" data-a="drop">${ic('drop')}Drop onto what’s below</button>`;
  h += `</section>`;
  return h;
}

function swatches(path, cur, cols = PALETTE) {
  const c = (cur || '').toLowerCase();
  return `<div class="sw3">${cols.map(x => `<button data-col="${x}" data-p="${path}" style="background:${x}" class="${x === c ? 'on' : ''}" aria-label="Colour ${x}"></button>`).join('')}<label class="cpick${cols.includes(c) ? '' : ' on'}" title="Any colour" style="--c:${c}"><input type="color" data-c="${path}" value="${c}" aria-label="Pick any colour">${ic('plus')}</label></div>`;
}

function lookSection(o) {
  const m = o.mat, shine = m.shine ?? finishDefault(m.finish);
  return `<section class="pp"><h3>Colour</h3>${swatches('mat.color', m.color)}
   <h3 class="h3b">Finish</h3><div class="fins" role="radiogroup" aria-label="Finish">${FINISHES.map(([k, n]) => `<button role="radio" data-fin="${k}" aria-checked="${m.finish === k}"><i class="fin fin-${k}" style="--c:${m.color}"></i><span>${n}</span></button>`).join('')}</div>
   ${m.finish === 'cartoon' ? '<p class="note">Cartoon: flat bands of colour, like a drawing.</p>' : `<label class="row"><span class="lab">${m.finish === 'glow' ? 'Glow' : 'Shine'}</span><input type="range" min="0" max="100" step="1" data-r="mat.shine" value="${shine}"><output class="val">${shine}%</output></label>`}
  </section>`;
}

function textSection(o) {
  const t = o.text;
  return `<section class="pp"><h3>Text</h3><input class="tin" data-v="text.value" maxlength="120" value="${esc(t.value)}" aria-label="Text">
   <label class="row"><span class="lab">Thickness</span><input type="range" min="0.02" max="0.6" step="0.01" data-r="text.depth" value="${t.depth}"><output class="val">${num(t.depth * 100, 0)} cm</output></label>
   <label class="chk"><input type="checkbox" data-chk="text.round"${t.round ? ' checked' : ''}> Rounded edges</label></section>`;
}

function characterSections(o) {
  const posing = S.pose, j = S.joint;
  let h = `<section class="pp"><h3>Pose</h3>
   <div class="seg" role="radiogroup" aria-label="What dragging does"><button role="radio" data-pm="move" aria-checked="${!posing}">Move it</button><button role="radio" data-pm="pose" aria-checked="${posing}">Bend parts</button></div>
   <p class="note">${posing ? (j ? `Bending the <b>${esc(jointName(j).toLowerCase())}</b>: drag the rings in the scene to turn it.` : 'Tap a body part in the scene (an arm, a leg, the head…), then drag the rings to bend it.') : 'Pick a ready-made pose, or choose “Bend parts” to pose the arms, legs and head yourself.'}</p>
   ${posing && j ? `<div class="jrow"><select class="sel" data-a="joint" aria-label="Body part">${JOINTS.map(([k, , , n]) => `<option value="${k}"${k === j ? ' selected' : ''}>${n}</option>`).join('')}</select><button class="btn sm" data-a="straighten">Straighten</button></div>` : ''}
   <div class="poses">${Object.entries(POSES).filter(([k]) => k !== 'walk2').map(([k, p]) => `<button class="btn sm" data-pose="${k}">${p.name}</button>`).join('')}</div>
   <button class="btn full" data-a="walk">${ic('walk')}Walk forward from here</button>
   <p class="note">Adds walking steps from the playhead, about 2 seconds of them.</p></section>`;
  h += `<section class="pp"><h3>Colours</h3><div class="ccols">${CHAR_PARTS.map(([k, n]) => `<label class="ccol"><span class="csw" style="background:${o.char[k]}"><input type="color" data-c="char.${k}" value="${o.char[k]}" aria-label="${n} colour"></span><small>${n}</small></label>`).join('')}</div>
   <h3 class="h3b">Finish</h3><div class="seg" role="radiogroup" aria-label="Finish">${CHAR_FINISH.map(([k, n]) => `<button role="radio" data-cfin="${k}" aria-checked="${o.char.finish === k}">${n}</button>`).join('')}</div></section>`;
  return h;
}

function lightSection(o) {
  const L = o.light, spot = o.type === 'spot', max = spot ? 400 : 200;
  return `<section class="pp"><h3>Light</h3>${swatches('light.color', L.color, LIGHT_COLS)}
   <label class="row"><span class="lab">Strength</span><input type="range" min="0" max="${max}" step="1" data-r="light.power" value="${L.power}"><output class="val">${Math.round(L.power / max * 100)}%</output></label>
   ${spot ? `<label class="row"><span class="lab">Beam</span><input type="range" min="8" max="80" step="1" data-r="light.angle" value="${L.angle}"><output class="val">${L.angle}°</output></label>` : ''}
   <p class="note">${spot ? 'Turn the spotlight with the handles to aim its beam.' : 'A lamp shines in every direction, like a bulb.'} Lights cast shadows when Shadows is on under World.</p></section>`;
}

function cameraSection(o) {
  const f = S.kit.FORMATS.find(x => x.id === S.doc.page) || S.kit.FORMATS[0], sc = Math.min(30 / f.a, 22 / f.b);
  return `<section class="pp"><h3>Lens</h3>
   <label class="row"><span class="lab">Zoom</span><input type="range" min="12" max="135" step="1" data-r="cam.lens" value="${o.cam.lens}"><output class="val">${o.cam.lens} mm</output></label>
   <p class="note">Low numbers show more of the scene (wide). High numbers come in close.</p></section>
   <section class="pp"><h3>Picture shape</h3><button class="pagerow" data-a="shape"><span class="pshape"><i style="width:${Math.round(f.a * sc)}px;height:${Math.round(f.b * sc)}px"></i></span><span class="pt2"><b>${f.id} ${f.name}</b><small>${esc(f.use)}</small></span><span class="chg">Change</span></button></section>
   <section class="pp"><h3>Camera</h3><div class="btns2">
    <button class="btn" data-a="look">${ic('camera')}${S.camView ? 'Back to 3D view' : 'Look through it'}</button>
    ${S.camView ? '' : `<button class="btn" data-a="camHere">${ic('focus')}Film this view</button>`}</div>
   <p class="note">${S.camView ? 'Drag in the picture to aim the camera, scroll or pinch to move it closer.' : '“Film this view” moves the camera to where you are looking from now.'}</p></section>`;
}

function moveSection(o) {
  const n = (o.keys || []).length;
  const turn = o.type === 'camera'
    ? `<button class="btn full" data-a="circle">${ic('rotate')}Circle all the way round</button><p class="note">Flies the camera in a full circle around what’s in the middle of its picture, from the playhead to the end.</p>`
    : o.type === 'lamp' ? ''
    : `<button class="btn full" data-a="spin">${ic('rotate')}Spin all the way round</button><p class="note">Adds one full turn from the playhead, 2 seconds long.</p>`;
  return `<section class="pp" id="mv3"><h3>Movement</h3>${turn}${n ? `<p class="note"><i class="kdot"></i> ${n} key${n > 1 ? 's' : ''} on the timeline. Changes you make at another time add a new key.</p><button class="btn sm" data-a="clearKeys">${ic('trash')}Remove movement</button>` : `<p class="note">Not animated yet. Move the playhead, then press <b>Key</b> in the timeline to save where this is.</p>`}</section>`;
}

function worldSections() {
  const w = S.doc.world, p = SKIES[w.sky] || SKIES.day, gc = w.groundColor || p.ground;
  const sky = Object.entries(SKIES).map(([k, s]) => `<button role="radio" data-sky="${k}" aria-checked="${w.sky === k}"><i style="background:${k === 'plain' ? w.bg : `linear-gradient(${s.top},${s.hor} 62%,${s.ground} 64%)`}"></i><span>${s.name}</span></button>`).join('');
  return `<section class="pp"><h3>Sky</h3><div class="skies" role="radiogroup" aria-label="Sky">${sky}</div>
    ${w.sky === 'plain' ? `<label class="paper"><input type="color" data-wc="bg" value="${w.bg}"> Background colour</label>` : ''}</section>
   <section class="pp"><h3>Sun</h3>
    <label class="row"><span class="lab">Direction</span><input type="range" min="0" max="359" step="1" data-wr="az" value="${w.az}"><output class="val">${w.az}°</output></label>
    <label class="row"><span class="lab">Height</span><input type="range" min="2" max="90" step="1" data-wr="el" value="${w.el}"><output class="val">${w.el}°</output></label>
    <label class="row"><span class="lab">Strength</span><input type="range" min="0" max="2" step="0.05" data-wr="sun" value="${w.sun}"><output class="val">${Math.round(w.sun * 100)}%</output></label>
    <p class="note">A low sun makes long shadows.</p></section>
   <section class="pp"><h3>Ground</h3>
    <label class="chk"><input type="checkbox" data-wk="ground"${w.ground ? ' checked' : ''}> Show the ground</label>
    ${w.ground ? `<label class="paper"><input type="color" data-wc="groundColor" value="${gc}"> Ground colour</label>` : ''}
    <label class="chk"><input type="checkbox" data-wk="shadows"${w.shadows ? ' checked' : ''}> Shadows</label></section>
   <section class="pp"><h3>Air</h3>
    <label class="row"><span class="lab">Haze</span><input type="range" min="0" max="1" step="0.01" data-wr="haze" value="${w.haze}"><output class="val">${Math.round(w.haze * 100)}%</output></label>
    <p class="note">Haze fades faraway things into the sky.</p></section>`;
}

export function renderProps() {
  const box = $('#props3'), o = primary(), n = S.sel.length;
  let head = '', body = '';
  if (S.world && !n) {
    head = `<div class="phead3">${ic('globe')}<div><b>World</b><small>Sky, sun and ground</small></div></div>`;
    body = worldSections();
  } else if (!o) {
    head = '';
    body = `<section class="pp empty3"><h3>Nothing selected</h3><p class="note">Tap something in the scene, or in the list above, to change it. Use the <b>+</b> button to add shapes, text, a character or lights.</p></section>`;
  } else if (n > 1) {
    head = `<div class="phead3">${ic('group')}<div><b>${n} things selected</b><small>Group them to move them together</small></div></div>`;
    body = `<section class="pp"><div class="btns2"><button class="btn" data-a="group">${ic('group')}Group them</button><button class="btn" data-a="dup">${ic('dup')}Duplicate</button><button class="btn" data-a="del">${ic('trash')}Delete</button></div></section>`;
  } else {
    const obj = E.rt.get(o.id);
    head = `<div class="phead3">${ic(objIcon(o))}<div class="pname3"><input data-name value="${esc(o.name)}" maxlength="40" aria-label="Name"><small>${objKind(o)}${S.pose && o.type === 'character' ? ' · posing' : ''}</small></div></div>`;
    if (!(o.type === 'character' && S.pose) && obj) body += placeSection(o, obj);
    if (o.type === 'text') body += textSection(o);
    if (o.type === 'character') body += characterSections(o);
    if (isMeshType(o.type) && o.mat && !(o.type === 'model' && !plainModel(o))) body += lookSection(o);
    if (o.type === 'model') body += modelSection(o);
    if (o.type === 'prop') body += propSection(o);
    if (isLight(o.type)) body += lightSection(o);
    if (o.type === 'camera') body += cameraSection(o);
    if (o.type === 'group') body += `<section class="pp"><h3>Group</h3><p class="note">${kids(o.id).length} things inside. Move, turn or resize the group to change them all together.</p><button class="btn sm" data-a="ungroup">${ic('ungroup')}Ungroup</button></section>`;
    body += moveSection(o);
  }
  box.innerHTML = head + body;
}

function propSection(o) {
  const def = PROPS[o.prop.kind]; if (!def) return '';
  const n = def.slots.length;
  return `<section class="pp"><h3>Colour${n > 1 ? 's' : ''}</h3><div class="ccols" style="--n:${Math.max(n, 3)}">${def.slots.map(([k, lab]) => { const c = o.prop.cols[k]; return `<label class="ccol"><span class="csw" style="background:${c}"><input type="color" data-c="prop.cols.${k}" value="${c}" aria-label="${esc(lab)} colour"></span><small>${esc(lab)}</small></label>`; }).join('')}</div>
   <h3 class="h3b">Finish</h3><div class="seg" role="radiogroup" aria-label="Finish">${PROP_FINISHES.map(([k, nm]) => `<button role="radio" data-pfin="${k}" aria-checked="${o.prop.finish === k}">${nm}</button>`).join('')}</div>${def.top ? `<p class="note">Tip: with the ${esc(def.name.toLowerCase())} selected, things you add from Food or Home land on top of it.</p>` : ''}</section>`;
}

function plainModel(o) { const a = S.assets.get(o.model.asset); return !!(a && (a.type === 'obj' || a.type === 'stl')); }
function modelSection(o) {
  const a = S.assets.get(o.model.asset);
  return `<section class="pp"><h3>Model</h3><p class="note">${a ? `From <b>${esc(a.name)}</b>.` : 'The file for this model is missing. Import it again.'} ${a && !plainModel(o) ? 'Its colours come from the file.' : ''}</p></section>`;
}

/** Refresh just the numbers (after a drag, while playing, after a time change) without rebuilding the panel. */
export function syncNumbers() {
  const o = primary(); if (!o || S.sel.length > 1) return;
  const obj = E.rt.get(o.id); if (!obj) return;
  const v = transformVals(obj), box = $('#props3');
  for (const f of ['p', 'r', 's']) for (let i = 0; i < 3; i++) {
    const inp = box.querySelector(`[data-t="${f}${i}"]`);
    if (inp && document.activeElement !== inp) inp.value = v[f][i];
  }
}

/* ---------- reacting to the panel ---------- */
function target(el) { return el.closest('[data-wr],[data-wc],[data-wk]') ? 'world' : 'obj'; }

function liveObj(o) { ops.objectChanged(o); }

function onInput(e) {
  const el = e.target, o = primary();
  if (el.dataset.wr) { const w = S.doc.world, v = +el.value; w[el.dataset.wr] = v; out(el, el.dataset.wr === 'sun' ? Math.round(v * 100) + '%' : el.dataset.wr === 'haze' ? Math.round(v * 100) + '%' : v + '°'); applyWorld(); invalidate(); return; }
  if (el.dataset.wc) { S.doc.world[el.dataset.wc] = el.value; applyWorld(); invalidate(); return; }
  if (!o) return;
  if (el.dataset.name !== undefined) { o.name = el.value.slice(0, 40) || objKind(o); ops.objectChanged(o); renderList(); emit('renamed'); return; }
  if (el.dataset.r) {
    const p = el.dataset.r, v = +el.value; setPath(o, p, v);
    const max = +el.max;
    out(el, p === 'text.depth' ? num(v * 100, 0) + ' cm' : p === 'cam.lens' ? v + ' mm' : p === 'light.angle' ? v + '°' : p === 'light.power' ? Math.round(v / max * 100) + '%' : v + '%');
    liveObj(o); return;
  }
  if (el.dataset.c) {
    setPath(o, el.dataset.c, el.value); liveObj(o);
    const lab = el.closest('.cpick'); if (lab) lab.style.setProperty('--c', el.value);
    const csw = el.closest('.csw'); if (csw) csw.style.background = el.value;
    return;
  }
  if (el.dataset.v) { setPath(o, el.dataset.v, el.value.slice(0, 120)); clearTimeout(onInput.t); onInput.t = setTimeout(() => liveObj(o), 120); }
}
const out = (el, t) => { const o = el.parentElement.querySelector('output'); if (o) o.textContent = t; };

function onChange(e) {
  const el = e.target, o = primary();
  if (el.dataset.wk) { S.doc.world[el.dataset.wk] = el.checked; applyWorld(); invalidate(); ops.commit(); renderProps(); return; }
  if (el.dataset.wr || el.dataset.wc) { ops.commit(); return; }
  if (!o) return;
  if (el.dataset.t) { applyTyped(o, el); return; }
  if (el.dataset.chk) { setPath(o, el.dataset.chk, el.checked); liveObj(o); ops.commit(); return; }
  if (el.dataset.c) { ops.commit(); if (el.dataset.c === 'mat.color') renderProps(); return; }
  if (el.dataset.v) { clearTimeout(onInput.t); liveObj(o); ops.commit(); return; }
  if (el.dataset.r || el.dataset.name !== undefined) { ops.commit(); return; }
  if (el.dataset.a === 'joint') { S.joint = el.value; ops.attachGizmo(); renderProps(); }
}

function applyTyped(o, el) {
  const T = S.T, obj = E.rt.get(o.id); if (!obj) return;
  const f = el.dataset.t[0], i = +el.dataset.t[1];
  let v = parseFloat(String(el.value).replace(',', '.'));
  if (!Number.isFinite(v)) { syncNumbers(); return; }
  if (f === 'p') obj.position.setComponent(i, clamp(v, -500, 500));
  else if (f === 'r') { const e = new T.Euler().setFromQuaternion(obj.quaternion, 'XYZ'); e[['x', 'y', 'z'][i]] = v * Math.PI / 180; obj.quaternion.setFromEuler(e); }
  else if (f === 's') {
    v = clamp(v, .01, 200);
    if (S.lock) { const k = v / (obj.scale.getComponent(i) || 1); obj.scale.multiplyScalar(k); obj.scale.setComponent(i, v); for (let n = 0; n < 3; n++) obj.scale.setComponent(n, clamp(obj.scale.getComponent(n), .01, 200)); }
    else obj.scale.setComponent(i, v);
  }
  invalidate();
  ops.settle(o);
  syncNumbers(); renderList();
}

function onClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const o = primary(), d = b.dataset;
  if (d.sky) {
    const w = S.doc.world, p = SKIES[d.sky]; w.sky = d.sky; w.az = p.az; w.el = p.el; w.haze = p.haze; w.groundColor = null;
    applyWorld(); invalidate(); ops.commit(); renderProps(); return;
  }
  if (d.a === 'group') { ops.groupSelected(); return; }
  if (d.a === 'dup') { ops.duplicateSelected(); return; }
  if (d.a === 'del') { ops.removeSelected(); return; }
  if (!o) return;
  if (d.col) { setPath(o, d.p, d.col); liveObj(o); ops.commit(); renderProps(); return; }
  if (d.fin) { o.mat.finish = d.fin; o.mat.shine = finishDefault(d.fin); liveObj(o); ops.commit(); renderProps(); return; }
  if (d.cfin) { o.char.finish = d.cfin; liveObj(o); ops.commit(); renderProps(); return; }
  if (d.pfin) { o.prop.finish = d.pfin; liveObj(o); ops.commit(); renderProps(); return; }
  if (d.pm) { S.pose = d.pm === 'pose'; S.joint = null; ops.attachGizmo(); renderProps(); emit('poseMode'); return; }
  if (d.pose) {
    const how = ops.applyPoseTo(o, poseData(d.pose));
    if (S.pose) { S.joint = null; ops.attachGizmo(); }
    renderProps(); renderList();
    if (how === 'key') S.kit.toast(`${POSES[d.pose].name} pose saved as a key at ${fmtT(S.time)}`);
    return;
  }
  switch (d.a) {
    case 'lock': S.lock = !S.lock; renderProps(); break;
    case 'straighten': { const obj = E.rt.get(o.id); if (obj && S.joint) { obj.userData.joints[S.joint].quaternion.identity(); ops.settle(o); invalidate(); } break; }
    case 'walk': walk(o); break;
    case 'drop': ops.dropSelected(); syncNumbers(); break;
    case 'spin': turnRound(o, false); break;
    case 'circle': turnRound(o, true); break;
    case 'shape': emit('askShape'); break;
    case 'look': emit('setCamView', !S.camView); break;
    case 'camHere': ops.cameraToView(); renderProps(); break;
    case 'ungroup': ops.ungroupSelected(); break;
    case 'clearKeys': {
      const obj = E.rt.get(o.id); if (!obj) break;
      const c = capture(o, obj); o.keys = []; touched(o);
      o.pos = c.p; o.rot = c.r; o.scl = c.s; if (c.j) o.char.pose = c.j;
      ops.commit(); renderProps(); renderList();
      S.kit.toast(`${o.name} no longer moves. Undo brings the movement back.`);
      break;
    }
  }
}

function walk(o) {
  const obj = E.rt.get(o.id); if (!obj) return;
  const from = Math.round(S.time * S.doc.fps) / S.doc.fps, left = S.doc.dur - from;
  if (left < 1) { S.kit.toast('Walking needs at least 1 second of timeline after the playhead. Move it earlier, or make the scene longer.'); return; }
  const to = from + Math.min(2, Math.floor(left * 2) / 2);
  walkCycle(o, obj, from, to, poseData);
  evalAt(S.time, E.rt); invalidate();
  ops.commit(); renderProps(); renderList(); emit('keysChanged');
  S.kit.toast(`${o.name} walks from ${fmtT(from)} to ${fmtT(to)}. Press play to watch.`);
}

/* a full 360° turn: objects spin on the spot, the camera circles around what it is looking at */
function turnRound(o, circle) {
  const obj = E.rt.get(o.id); if (!obj) return;
  const from = Math.round(S.time * S.doc.fps) / S.doc.fps, left = S.doc.dur - from;
  const need = circle ? 2 : 1;
  if (left < need - 1e-6) { S.kit.toast(`${circle ? 'Circling' : 'Spinning'} needs at least ${need} second${need > 1 ? 's' : ''} of timeline after the playhead. Move it earlier, or make the scene longer.`); return; }
  const to = circle ? S.doc.dur : from + Math.min(2, Math.floor(left * 2) / 2);
  const [a, b] = fullTurn(o, obj, from, to, circle ? lookPivot(obj) : null, circle ? 12 : 4);
  evalAt(S.time, E.rt); invalidate();
  ops.commit(); renderProps(); renderList(); emit('keysChanged');
  S.kit.toast(circle ? `The camera circles all the way round from ${fmtT(a)} to ${fmtT(b)}. Press play to watch.` : `${o.name} spins all the way round from ${fmtT(a)} to ${fmtT(b)}. Press play to watch.`);
}

/** Where the camera should circle: the middle of the thing in the centre of its picture, else where it looks at the ground. */
function lookPivot(cam) {
  const T = S.T, pos = cam.getWorldPosition(new T.Vector3()), dir = cam.getWorldDirection(new T.Vector3());
  const tops = new Map();
  for (const x of S.doc.objects) {
    if (x.parent || !x.vis || x.type === 'camera' || isLight(x.type)) continue;
    const ob = E.rt.get(x.id); if (ob && ob.visible) tops.set(ob, x);
  }
  let world = null;
  E.ray.set(pos, dir); E.ray.near = 0; E.ray.far = 500;
  const hit = E.ray.intersectObjects([...tops.keys()], true).find(h => h.object.visible && (h.object.layers.mask & 1));
  E.ray.far = Infinity;
  if (hit) {
    let ob = hit.object; while (ob && !tops.has(ob)) ob = ob.parent;
    if (ob) world = new T.Box3().setFromObject(ob).getCenter(new T.Vector3());
  }
  if (!world && dir.y < -.05 && -pos.y / dir.y < 60) world = pos.clone().addScaledVector(dir, -pos.y / dir.y);
  if (!world) world = pos.clone().addScaledVector(dir, 5);
  const local = cam.parent ? cam.parent.worldToLocal(world) : world;
  return [local.x, local.z];
}

export function initPanel(kit) {
  K = kit;
  $('#ol3').addEventListener('click', listClick);
  const box = $('#props3');
  box.addEventListener('input', onInput);
  box.addEventListener('change', onChange);
  box.addEventListener('click', onClick);
  box.addEventListener('keydown', e => {
    const t = e.target;
    if (e.key === 'Enter' && t.matches('input[data-t],input[data-name],input[data-v]')) t.blur();
    // arrow keys nudge a number (Shift for bigger steps)
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && t.matches('input[data-t]')) {
      e.preventDefault();
      const v = parseFloat(String(t.value).replace(',', '.')) || 0, st = +t.dataset.step * (e.shiftKey ? 10 : 1);
      t.value = num(v + (e.key === 'ArrowUp' ? st : -st), 2);
      t.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  $('#olMulti3').onclick = () => { S.multi = !S.multi; renderList(); S.kit.toast(S.multi ? 'Tap things to add them to the selection' : 'Tapping picks one thing again'); };
  $('#olDup3').onclick = ops.duplicateSelected;
  $('#olDel3').onclick = ops.removeSelected;
  $('#olGroup3').onclick = ops.groupSelected;
  $('#olUngroup3').onclick = ops.ungroupSelected;
  on('selection', () => { renderList(); renderProps(); });
  // a change made in the panel shouldn't rebuild it (that would drop the cursor); undo and redo re-select, which does
  on('history', () => { renderList(); const mv = $('#mv3'), o = primary(); if (mv && o && S.sel.length === 1) mv.outerHTML = moveSection(o); });
  on('keysChanged', () => { renderList(); renderProps(); });
  on('gizmoMove', syncNumbers);
  on('camMoved', syncNumbers);
  on('time', () => { const o = primary(); if (o && hasKeys(o)) syncNumbers(); });
}
