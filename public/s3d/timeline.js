// The timeline: a playhead you can drag, key diamonds for the selection and for the whole scene, and playback.
import { S, on, emit, byId, primary, clamp, fmtT, snapT } from './state.js';
import { E, invalidate } from './engine.js';
import { hasKeys, capture, putKey, keyIndexAt, touched, evalAt, allKeyTimes } from './anim.js';
import * as ops from './ops.js';

const $ = s => document.querySelector(s);
const PAD = 12;
let K, area, laneSel, laneAll, ruler, head, W = 1;

const xOf = t => PAD + (t / S.doc.dur) * (W - PAD * 2);
const tOf = x => clamp((x - PAD) / (W - PAD * 2), 0, 1) * S.doc.dur;

/** The objects the selected lane shows: the selection, or nothing. */
const selObjs = () => S.sel.map(byId).filter(Boolean);

export function renderTrack() {
  if (!S.doc) return;
  W = Math.max(60, area.clientWidth);
  // ruler: a label every 1/2/5/10 s depending on room, small ticks between
  const dur = S.doc.dur, px = (W - PAD * 2) / dur;
  const step = [.5, 1, 2, 5, 10, 15, 30].find(s => s * px >= 46) || 30;
  const minor = step >= 2 ? step / (step === 15 ? 3 : step === 30 ? 3 : 2) : step / 2;
  let r = '';
  for (let t = 0; t <= dur + 1e-6; t += minor) {
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    const edge = t < 1e-6 ? ' style="transform:translateX(9px)"' : t > dur - 1e-6 ? ' style="transform:translateX(-100%)"' : '';
    r += `<i class="${major ? 'mj' : 'mn'}" style="left:${xOf(t).toFixed(1)}px">${major ? `<span${edge}>${Math.round(t * 10) / 10}s</span>` : ''}</i>`;
  }
  ruler.innerHTML = r;
  // the selection's keys (draggable) and every key in the scene (for reference)
  const objs = selObjs(), now = S.time, half = .5 / S.doc.fps;
  const seen = new Map();
  for (const o of objs) for (const k of o.keys || []) if (!seen.has(k.t)) seen.set(k.t, o.id);
  laneSel.innerHTML = [...seen].map(([t, id]) => `<button class="kd mine${Math.abs(t - now) < half ? ' now' : ''}" data-t="${t}" data-o="${objs.length === 1 ? id : ''}" style="left:${xOf(t).toFixed(1)}px" aria-label="Key at ${fmtT(t)}" title="Key at ${fmtT(t)}${objs.length === 1 ? ' · drag to move it' : ''}"></button>`).join('');
  laneAll.innerHTML = allKeyTimes().map(t => `<button class="kd" data-t="${t}" style="left:${xOf(t).toFixed(1)}px" aria-label="Key at ${fmtT(t)}" title="Go to ${fmtT(t)}"></button>`).join('');
  const lab = $('#tlabSel3');
  lab.textContent = objs.length > 1 ? `${objs.length} selected` : objs.length ? objs[0].name : 'Selected';
  lab.title = lab.textContent;
  $('#tempty3').hidden = S.doc.objects.some(hasKeys);
  updateHead();
}

export function updateHead() {
  if (!S.doc) return;
  head.style.transform = `translateX(${xOf(S.time).toFixed(1)}px)`;
  area.setAttribute('aria-valuemax', String(S.doc.dur)); area.setAttribute('aria-valuenow', String(Math.round(S.time * 100) / 100)); area.setAttribute('aria-valuetext', fmtT(S.time));
  $('#t3time').innerHTML = `${(Math.round(S.time * 100) / 100).toFixed(2)} s <small>/ ${S.doc.dur} s</small>`;
  const objs = selObjs(), atKey = objs.some(o => keyIndexAt(o, S.time) >= 0);
  $('#t3unkey').disabled = !atKey || S.playing;
  $('#t3key').disabled = S.playing;
  const half = .5 / S.doc.fps;
  laneSel.querySelectorAll('.kd').forEach(d => d.classList.toggle('now', Math.abs(+d.dataset.t - S.time) < half));
}

/* ---------- keys ---------- */
export function keyNow() {
  if (S.playing) ops.play(false);
  const objs = selObjs();
  if (!objs.length) { K.toast(S.world ? 'The world can’t move on the timeline. Pick a thing in the scene first.' : 'Pick something first, then press Key to save where it is now'); return; }
  const first = !S.doc.objects.some(hasKeys);
  for (const o of objs) { const obj = E.rt.get(o.id); if (obj) putKey(o, S.time, capture(o, obj)); }
  ops.commit(); emit('keysChanged');
  const name = objs.length > 1 ? `${objs.length} things` : objs[0].name;
  K.toast(first ? `Key saved for ${name} at ${fmtT(S.time)}. Now move the playhead, then move ${objs.length > 1 ? 'them' : 'it'}: Inkreel fills in the motion.` : `Key saved for ${name} at ${fmtT(S.time)}`);
}

export function unkeyNow() {
  const objs = selObjs().filter(o => keyIndexAt(o, S.time) >= 0);
  if (!objs.length) return;
  for (const o of objs) {
    const obj = E.rt.get(o.id), c = obj && capture(o, obj);
    o.keys.splice(keyIndexAt(o, S.time), 1); touched(o);
    if (!o.keys.length && c) { o.pos = c.p; o.rot = c.r; o.scl = c.s; if (c.j) o.char.pose = c.j; }
  }
  evalAt(S.time, E.rt); invalidate();
  ops.commit(); emit('keysChanged');
  K.toast('Key removed');
}

function jumpKey(dir) {
  if (S.playing) ops.play(false);
  const objs = selObjs().filter(hasKeys);
  const times = objs.length ? [...new Set(objs.flatMap(o => o.keys.map(k => k.t)))].sort((a, b) => a - b) : allKeyTimes();
  const half = .5 / S.doc.fps;
  const t = dir > 0 ? times.find(x => x > S.time + half) : times.filter(x => x < S.time - half).pop();
  if (t != null) ops.setTime(t);
  else ops.setTime(dir > 0 ? S.doc.dur : 0);
}
export const nextKey = () => jumpKey(1), prevKey = () => jumpKey(-1);
export const stepFrame = d => { if (S.playing) ops.play(false); ops.setTime(snapT(S.time + d / S.doc.fps)); };

/* ---------- playback ---------- */
export function togglePlay() {
  if (S.playing) { ops.play(false); return; }
  if (!S.doc.objects.some(hasKeys)) { K.toast('Nothing moves yet. Pick something and press Key to start animating.'); return; }
  ops.play(true);
}
function tick(dt) {
  let t = S.time + dt;
  if (t >= S.doc.dur) {
    if (S.loop) t = t % S.doc.dur;
    else { ops.setTime(S.doc.dur); ops.play(false); return; }
  }
  ops.setTime(t);
}

/* ---------- dragging on the track ---------- */
function bindTrack() {
  let drag = null;
  area.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const rc = area.getBoundingClientRect(), d = e.target.closest('.kd');
    if (S.playing) ops.play(false);
    area.setPointerCapture(e.pointerId);
    if (d && d.classList.contains('mine') && d.dataset.o) {
      const o = byId(d.dataset.o), i = keyIndexAt(o, +d.dataset.t);
      drag = { kind: 'key', o, k: o.keys[i], from: o.keys[i].t, x0: e.clientX, moved: false, rc };
    } else if (d) {
      drag = { kind: 'jump', t: +d.dataset.t, x0: e.clientX, rc };
    } else {
      drag = { kind: 'scrub', rc };
      ops.setTime(snapT(tOf(e.clientX - rc.left)));
    }
  });
  area.addEventListener('pointermove', e => {
    if (!drag) return;
    const x = e.clientX - drag.rc.left;
    if (drag.kind === 'scrub') { ops.setTime(snapT(tOf(x))); return; }
    if (Math.abs(e.clientX - drag.x0) < 4 && !drag.moved) return;
    if (drag.kind === 'jump') { drag = { kind: 'scrub', rc: drag.rc }; ops.setTime(snapT(tOf(x))); return; }
    const t = snapT(tOf(x)), o = drag.o;
    if (Math.abs(t - drag.k.t) < 1e-6) return;
    if (o.keys.some(k => k !== drag.k && Math.abs(k.t - t) < .5 / S.doc.fps)) return; // another key is already there
    drag.moved = true; drag.k.t = t; o.keys.sort((a, b) => a.t - b.t); touched(o);
    ops.setTime(t); renderTrack();
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.kind === 'key') {
      if (d.moved) { ops.commit(); emit('keysChanged'); K.toast(`Key moved to ${fmtT(d.k.t)}`); }
      else ops.setTime(d.from);
    } else if (d.kind === 'jump') ops.setTime(d.t);
  };
  area.addEventListener('pointerup', end);
  area.addEventListener('pointercancel', end);
  // keyboard: the track is a slider for the playhead
  area.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); stepFrame(e.key === 'ArrowLeft' ? -1 : 1); }
    else if (e.key === 'Home') { e.preventDefault(); ops.setTime(0); }
    else if (e.key === 'End') { e.preventDefault(); ops.setTime(S.doc.dur); }
  });
}

/* ---------- settings ---------- */
const LENGTHS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60];
const RATES = [12, 24, 25, 30, 60];
export function syncSettings() {
  const len = $('#t3len'), fps = $('#t3fps');
  const ls = LENGTHS.includes(S.doc.dur) ? LENGTHS : [...LENGTHS, S.doc.dur].sort((a, b) => a - b);
  len.innerHTML = ls.map(v => `<option value="${v}"${v === S.doc.dur ? ' selected' : ''}>${v} s</option>`).join('');
  const rs = RATES.includes(S.doc.fps) ? RATES : [...RATES, S.doc.fps].sort((a, b) => a - b);
  fps.innerHTML = rs.map(v => `<option value="${v}"${v === S.doc.fps ? ' selected' : ''}>${v}</option>`).join('');
  $('#t3motion').value = S.doc.motion === 'linear' ? 'linear' : 'smooth';
  $('#t3loop').setAttribute('aria-pressed', String(S.loop));
}

function setLength(v) {
  const late = S.doc.objects.reduce((n, o) => n + (o.keys || []).filter(k => k.t > v + 1e-6).length, 0);
  const apply = () => {
    for (const o of S.doc.objects) if (o.keys && o.keys.some(k => k.t > v + 1e-6)) {
      const obj = E.rt.get(o.id);
      o.keys = o.keys.filter(k => k.t <= v + 1e-6); touched(o);
      if (!o.keys.length && obj) { const c = capture(o, obj); o.pos = c.p; o.rot = c.r; o.scl = c.s; if (c.j) o.char.pose = c.j; }
    }
    S.doc.dur = v; ops.setTime(Math.min(S.time, v)); ops.commit(); syncSettings(); emit('keysChanged');
  };
  if (!late) { apply(); return; }
  K.modal(`<h2>Make the scene ${v} s long?</h2><p class="m">${late} key${late > 1 ? 's come' : ' comes'} after ${v} s and will be removed. Undo brings ${late > 1 ? 'them' : 'it'} back.</p><div class="acts"><button class="btn" data-close>Cancel</button><button class="btn pri" id="lenOk">Shorten</button></div>`, m => {
    m.querySelector('#lenOk').onclick = () => { K.closeModal(); apply(); };
  });
  $('#t3len').value = String(S.doc.dur);
}

export function initTimeline(kit) {
  K = kit;
  area = $('#tarea3'); laneSel = $('#laneSel3'); laneAll = $('#laneAll3'); ruler = $('#ruler3'); head = $('#phead3');
  bindTrack();
  new ResizeObserver(() => renderTrack()).observe(area);
  $('#t3start').onclick = () => { if (S.playing) ops.play(false); ops.setTime(0); };
  $('#t3prev').onclick = prevKey;
  $('#t3next').onclick = nextKey;
  $('#t3play').onclick = togglePlay;
  $('#t3key').onclick = keyNow;
  $('#t3unkey').onclick = unkeyNow;
  $('#t3loop').onclick = () => { S.loop = !S.loop; $('#t3loop').setAttribute('aria-pressed', String(S.loop)); };
  $('#t3len').onchange = e => setLength(+e.target.value);
  $('#t3fps').onchange = e => { S.doc.fps = +e.target.value; ops.setTime(snapT(S.time)); ops.commit(); renderTrack(); };
  $('#t3motion').onchange = e => { S.doc.motion = e.target.value; evalAt(S.time, E.rt); invalidate(); ops.commit(); };
  on('frame', tick);
  on('time', updateHead);
  on('selection', renderTrack);
  on('history', () => { syncSettings(); renderTrack(); });
  on('keysChanged', renderTrack);
  on('playing', () => {
    const b = $('#t3play');
    b.innerHTML = K.icon(S.playing ? 'pause' : 'play');
    b.setAttribute('aria-label', S.playing ? 'Pause' : 'Play'); b.title = S.playing ? 'Pause (Space)' : 'Play (Space)';
    updateHead();
  });
}
