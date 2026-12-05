// Shared state for the 3D studio. The scene itself is plain data (S.doc) so it can be saved, undone and exported;
// the three.js objects are built from it.
export const S = {
  T: null,            // the three.js namespace, once loaded
  kit: null,          // helpers shared with the rest of Inkreel (dialogs, toasts, saving files, video encoding)
  doc: null,          // the scene as plain data
  assets: new Map(),  // imported model files: id -> { name, type, data: ArrayBuffer }
  sel: [],            // selected object ids; the last one is the one being edited
  world: false,       // the World row (sky, sun, ground) is selected
  pose: false,        // characters: bend body parts instead of moving the whole figure
  joint: null,        // characters: the body part being bent
  time: 0,
  playing: false,
  loop: true,
  camView: false,     // looking through the scene camera
  mode: 'translate',  // translate | rotate | scale
  snap: false,
  lock: true,         // resizing keeps proportions
  multi: false,       // taps add to the selection (for phones; Shift/Ctrl + click does it with a mouse)
  active: false,      // the 3D tab is on screen
};

const subs = {};
export const on = (ev, f) => (subs[ev] ||= []).push(f);
export const emit = (ev, ...a) => (subs[ev] || []).forEach(f => f(...a));

export const uid = p => p + Math.random().toString(36).slice(2, 10);
export const byId = id => S.doc && S.doc.objects.find(o => o.id === id);
export const primary = () => (S.sel.length ? byId(S.sel[S.sel.length - 1]) : null);
export const kids = id => S.doc.objects.filter(o => o.parent === id);
export const r4 = v => Math.round(v * 1e4) / 1e4;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const frame = () => 1 / S.doc.fps;
export const snapT = t => clamp(Math.round(t * S.doc.fps) / S.doc.fps, 0, S.doc.dur);

/** Every object id under `id`, deepest last. */
export function descendants(id) {
  const out = [];
  const walk = p => kids(p).forEach(o => { out.push(o.id); walk(o.id); });
  walk(id);
  return out;
}

/** A time as people read it: "0 s", "1.5 s", "2.25 s". */
export const fmtT = t => (Math.round(t * 100) / 100).toString() + ' s';
