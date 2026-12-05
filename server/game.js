// Draw-and-guess game rules. A Room knows nothing about sockets: each player
// object brings its own send(msg) function, which keeps this file testable.
import { WORD_LIST } from './words.js';
import { tidy, hasBad, censor } from './filter.js';

const FAST = process.env.INKREEL_FAST === '1';
export const TIMING = {
  choose: FAST ? 5000 : 15000,   // drawer picks one of three words
  reveal: FAST ? 2500 : 6000,    // word shown between turns
  end: FAST ? 4000 : 12000,      // final scores before the room resets
  autostart: FAST ? 2500 : 10000, // public rooms start on their own
};
export const LIMITS = { publicMax: 8, privateMax: 12, maxOps: 40000 };
export const BOARD = { w: 800, h: 600 };

const HEX = /^#[0-9a-f]{6}$/i;
const ACTIONS = new Set(['s', 'f', 'c']);
const now = () => Date.now();
const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const isLetter = ch => /[\p{L}\p{N}]/u.test(ch);

/** Lower-case, strip accents and punctuation so "Ice-Cream!" matches "ice cream". */
export function norm(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Edit distance, capped at 2 (we only care whether a guess is one letter off). */
export function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]; prev[0] = i; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp; rowMin = Math.min(rowMin, prev[j]);
    }
    if (rowMin > 1) return 2;
  }
  return Math.min(prev[b.length], 2);
}

/**
 * Drawing operations, shared with the browser:
 *   ['s', colour|'E', size, x, y]  start a stroke ('E' = eraser)
 *   ['l', x, y]                    continue the stroke
 *   ['f', colour, x, y]            flood fill
 *   ['c']                          clear the board
 *   ['u']                          undo the last stroke, fill or clear
 */
export function sanitizeOp(o) {
  if (!Array.isArray(o)) return null;
  switch (o[0]) {
    case 's': {
      const col = o[1] === 'E' ? 'E' : (typeof o[1] === 'string' && HEX.test(o[1]) ? o[1].toLowerCase() : null);
      if (!col) return null;
      return ['s', col, int(o[2], 1, 80), int(o[3], 0, BOARD.w), int(o[4], 0, BOARD.h)];
    }
    case 'l': return ['l', int(o[1], 0, BOARD.w), int(o[2], 0, BOARD.h)];
    case 'f':
      if (typeof o[1] !== 'string' || !HEX.test(o[1])) return null;
      return ['f', o[1].toLowerCase(), int(o[2], 0, BOARD.w - 1), int(o[3], 0, BOARD.h - 1)];
    case 'c': return ['c'];
    case 'u': return ['u'];
    default: return null;
  }
}

/** Remove the last action (stroke, fill or clear) from an op list, in place. */
export function undoOps(ops) {
  for (let i = ops.length - 1; i >= 0; i--) {
    if (ACTIONS.has(ops[i][0])) { ops.length = i; return; }
  }
  ops.length = 0;
}

export class Room {
  constructor({ code, isPublic = false, settings, words = WORD_LIST, onEmpty = () => {} }) {
    this.code = code;
    this.isPublic = isPublic;
    this.words = words;
    this.onEmpty = onEmpty;
    this.players = new Map();
    this.hostId = null;
    this.settings = { rounds: 3, drawTime: 80, maxPlayers: isPublic ? LIMITS.publicMax : 8, customWords: [], customOnly: false };
    if (settings && !isPublic) this.applySettings(settings);
    this.phase = 'lobby';
    this.round = 0;
    this.order = [];
    this.drawerId = null;
    this.word = null;
    this.choices = [];
    this.revealed = [];
    this.ops = [];
    this.turnEnd = 0;
    this.turnPoints = {};
    this.guessCount = 0;
    this.result = null;
    this.timers = new Set();
    this.autoTimer = null;
    this.startAt = 0;
    this.banned = new Set();
    this.used = new Set();
    this.joinSeq = 0;
  }

  get size() { return this.players.size; }
  get full() { return this.players.size >= this.settings.maxPlayers; }
  get inGame() { return this.phase === 'choosing' || this.phase === 'drawing' || this.phase === 'reveal'; }

  later(ms, fn) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
  }
  clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  dispose() { this.clearTimers(); this.cancelAuto(); }

  send(p, msg) { try { p.send(msg); } catch { /* socket already gone */ } }
  broadcast(msg, only) { for (const p of this.players.values()) if (!only || only(p)) this.send(p, msg); }
  system(text) { this.broadcast({ t: 'chat', kind: 'system', text }); }

  info() {
    const s = this.settings;
    return {
      t: 'room', code: this.code, isPublic: this.isPublic, hostId: this.hostId, phase: this.phase,
      round: this.round, rounds: s.rounds, startsIn: this.startAt ? Math.max(0, this.startAt - now()) : 0,
      settings: { rounds: s.rounds, drawTime: s.drawTime, maxPlayers: s.maxPlayers, customCount: s.customWords.length, customOnly: s.customOnly },
      players: [...this.players.values()].map(p => ({
        id: p.id, name: p.name, color: p.color, score: p.score, guessed: p.guessed, votes: p.votes.size,
      })),
    };
  }
  pushInfo() { this.broadcast(this.info()); }

  hint() { return [...this.word].map((ch, i) => (isLetter(ch) && !this.revealed[i] ? '_' : ch)).join(''); }

  stateFor(p) {
    const s = {
      t: 'state', phase: this.phase, round: this.round, rounds: this.settings.rounds,
      drawerId: this.drawerId, endsIn: Math.max(0, this.turnEnd - now()),
    };
    if (this.phase === 'drawing') {
      s.hint = this.hint();
      if (p.id === this.drawerId || p.guessed) s.word = this.word;
    }
    if (this.phase === 'reveal' || this.phase === 'end') s.result = this.result;
    return s;
  }
  pushState() { for (const p of this.players.values()) this.send(p, this.stateFor(p)); }

  // ---------- membership ----------
  add(p) {
    if (this.banned.has(p.ip)) return 'You were removed from this room.';
    if (this.full) return 'That room is full.';
    Object.assign(p, { score: 0, guessed: false, joined: ++this.joinSeq, votes: new Set() });
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    if (this.inGame) this.order.push(p.id);
    this.pushInfo();
    this.send(p, this.stateFor(p));
    this.send(p, { t: 'canvas', ops: this.phase === 'drawing' ? this.ops : [] });
    this.system(`${p.name} joined`);
    this.maybeAutostart();
    return null;
  }

  remove(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    for (const q of this.players.values()) q.votes.delete(id);
    this.order = this.order.filter(x => x !== id);
    if (this.hostId === id) this.hostId = [...this.players.values()].sort((a, b) => a.joined - b.joined)[0]?.id ?? null;
    if (this.players.size === 0) { this.dispose(); this.onEmpty(this); return; }
    this.system(`${p.name} left`);
    if (this.inGame && this.players.size < 2) { this.toLobby('Not enough players to keep going. Waiting for more…'); return; }
    if (this.drawerId === id && (this.phase === 'choosing' || this.phase === 'drawing')) this.endTurn('drawer_left');
    else if (this.phase === 'drawing') this.checkAllGuessed();
    if (this.phase === 'lobby' && this.players.size < 2) this.cancelAuto();
    this.pushInfo();
  }

  // ---------- flow ----------
  maybeAutostart() {
    if (!this.isPublic || this.phase !== 'lobby' || this.players.size < 2 || this.autoTimer) return;
    this.startAt = now() + TIMING.autostart;
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null; this.startAt = 0;
      if (this.phase === 'lobby' && this.players.size >= 2) this.begin(); else this.pushInfo();
    }, TIMING.autostart);
    this.pushInfo();
  }
  cancelAuto() { if (this.autoTimer) clearTimeout(this.autoTimer); this.autoTimer = null; this.startAt = 0; }

  start(byId) {
    if (this.isPublic) return 'Public games start by themselves.';
    if (byId !== this.hostId) return 'Only the host can start the game.';
    if (this.phase !== 'lobby') return null;
    if (this.players.size < 2) return 'You need at least 2 players. Share the invite link!';
    this.begin();
    return null;
  }

  begin() {
    this.cancelAuto(); this.clearTimers();
    for (const p of this.players.values()) { p.score = 0; p.guessed = false; }
    this.round = 0; this.used.clear();
    this.nextRound();
  }

  nextRound() {
    if (this.round >= this.settings.rounds) { this.endGame(); return; }
    this.round++;
    this.order = [...this.players.values()].sort((a, b) => a.joined - b.joined).map(p => p.id);
    this.system(`Round ${this.round} of ${this.settings.rounds}`);
    this.nextTurn();
  }

  nextTurn() {
    this.clearTimers();
    let id = null;
    while (this.order.length) { const c = this.order.shift(); if (this.players.has(c)) { id = c; break; } }
    if (!id) { this.nextRound(); return; }
    for (const p of this.players.values()) p.guessed = false;
    Object.assign(this, { drawerId: id, word: null, ops: [], revealed: [], turnPoints: {}, guessCount: 0, result: null });
    this.choices = this.pickWords(3);
    this.phase = 'choosing';
    this.turnEnd = now() + TIMING.choose;
    this.pushInfo(); this.pushState();
    this.broadcast({ t: 'canvas', ops: [] });
    this.send(this.players.get(id), { t: 'choices', words: this.choices });
    this.later(TIMING.choose, () => this.choose(id, Math.floor(Math.random() * this.choices.length)));
  }

  pickWords(n) {
    const custom = this.settings.customWords;
    const pool = this.settings.customOnly && custom.length >= n ? custom : [...this.words, ...custom];
    let avail = pool.filter(w => !this.used.has(w));
    if (avail.length < n) { this.used.clear(); avail = pool.slice(); }
    const out = [];
    while (out.length < n && avail.length) out.push(avail.splice(Math.floor(Math.random() * avail.length), 1)[0]);
    out.forEach(w => this.used.add(w));
    return out;
  }

  choose(byId, i) {
    if (this.phase !== 'choosing' || byId !== this.drawerId) return;
    const w = this.choices[int(i, 0, this.choices.length - 1)];
    if (!w) return;
    this.clearTimers();
    this.word = w;
    this.revealed = [...w].map(() => false);
    this.phase = 'drawing';
    const ms = this.settings.drawTime * 1000;
    this.turnEnd = now() + ms;
    const letters = [...w].filter(isLetter).length;
    const hints = letters >= 8 ? 3 : letters >= 5 ? 2 : letters >= 3 ? 1 : 0;
    [0.5, 0.7, 0.85].slice(0, hints).forEach(f => this.later(ms * f, () => this.revealLetter()));
    this.later(ms, () => this.endTurn('time'));
    this.pushState();
    const d = this.players.get(byId);
    this.system(`${d.name} is drawing now!`);
  }

  revealLetter() {
    if (this.phase !== 'drawing') return;
    const hidden = [...this.word].map((c, i) => (isLetter(c) && !this.revealed[i] ? i : -1)).filter(i => i >= 0);
    if (hidden.length <= 1) return;
    this.revealed[hidden[Math.floor(Math.random() * hidden.length)]] = true;
    this.pushState();
  }

  draw(byId, ops) {
    if (this.phase !== 'drawing' || byId !== this.drawerId || !Array.isArray(ops)) return;
    const ok = [];
    for (const raw of ops.slice(0, 500)) {
      const o = sanitizeOp(raw);
      if (!o) continue;
      if (o[0] === 'u') undoOps(this.ops);
      else if (this.ops.length < LIMITS.maxOps) this.ops.push(o);
      else continue;
      ok.push(o);
    }
    if (ok.length) this.broadcast({ t: 'draw', ops: ok }, p => p.id !== byId);
  }

  guess(byId, raw) {
    const p = this.players.get(byId);
    if (!p) return;
    const text = censor(tidy(raw, 100));
    if (!text) return;
    const say = (kind, only) => this.broadcast({ t: 'chat', kind, id: p.id, name: p.name, text }, only);
    if (this.phase !== 'drawing') { say('chat'); return; }

    const g = norm(text), w = norm(this.word);
    if (byId === this.drawerId || p.guessed) {
      if ((` ${g} `).includes(` ${w} `) || g.replace(/ /g, '').includes(w.replace(/ /g, ''))) {
        this.send(p, { t: 'chat', kind: 'system', text: 'Shh! Don’t give away the word.' });
        return;
      }
      // Only people who already know the word can read this.
      say('whisper', q => q.id === this.drawerId || q.guessed);
      return;
    }
    if (g === w || g.replace(/ /g, '') === w.replace(/ /g, '')) { this.correct(p); return; }
    say('chat');
    if (w.length >= 4 && near(g, w) === 1) this.send(p, { t: 'chat', kind: 'close', text: `“${text}” is close!` });
  }

  correct(p) {
    const total = this.settings.drawTime * 1000;
    const left = Math.max(0, this.turnEnd - now());
    const pts = Math.round(50 + 400 * left / total) + (this.guessCount === 0 ? 50 : 0);
    this.guessCount++;
    p.guessed = true;
    p.score += pts;
    this.turnPoints[p.id] = pts;
    this.broadcast({ t: 'chat', kind: 'correct', id: p.id, name: p.name, text: `${p.name} guessed the word!` });
    this.send(p, this.stateFor(p));
    this.pushInfo();
    this.checkAllGuessed();
  }

  checkAllGuessed() {
    if (this.phase !== 'drawing') return;
    const guessers = [...this.players.values()].filter(q => q.id !== this.drawerId);
    if (guessers.length && guessers.every(q => q.guessed)) this.endTurn('all');
  }

  endTurn(reason) {
    if (this.phase !== 'choosing' && this.phase !== 'drawing') return;
    this.clearTimers();
    const d = this.players.get(this.drawerId);
    if (d && this.guessCount) {
      const dp = Math.min(400, 40 + 60 * this.guessCount);
      d.score += dp;
      this.turnPoints[d.id] = dp;
    }
    this.result = { word: this.word, reason, drawerId: this.drawerId, points: this.turnPoints };
    this.phase = 'reveal';
    this.turnEnd = now() + TIMING.reveal;
    this.pushInfo(); this.pushState();
    this.later(TIMING.reveal, () => this.nextTurn());
  }

  endGame() {
    this.clearTimers();
    this.phase = 'end';
    this.drawerId = null;
    for (const p of this.players.values()) p.guessed = false;
    this.turnEnd = now() + TIMING.end;
    this.result = {
      ranking: [...this.players.values()].sort((a, b) => b.score - a.score)
        .map(p => ({ id: p.id, name: p.name, color: p.color, score: p.score })),
    };
    this.pushInfo(); this.pushState();
    this.later(TIMING.end, () => this.toLobby());
  }

  toLobby(msg) {
    this.clearTimers();
    Object.assign(this, { phase: 'lobby', drawerId: null, word: null, ops: [], round: 0, order: [], result: null, turnEnd: 0 });
    for (const p of this.players.values()) p.guessed = false;
    if (msg) this.system(msg);
    this.pushInfo(); this.pushState();
    this.broadcast({ t: 'canvas', ops: [] });
    this.maybeAutostart();
  }

  // ---------- moderation + settings ----------
  kick(byId, targetId) {
    const by = this.players.get(byId), t = this.players.get(targetId);
    if (!by || !t || byId === targetId) return null;
    if (!this.isPublic) {
      if (byId !== this.hostId) return 'Only the host can remove players.';
      this.expel(t);
      return null;
    }
    t.votes.add(byId);
    const need = Math.floor((this.players.size - 1) / 2) + 1;
    if (t.votes.size >= need) this.expel(t);
    else { this.system(`${by.name} voted to remove ${t.name} (${t.votes.size} of ${need})`); this.pushInfo(); }
    return null;
  }

  expel(t) {
    this.banned.add(t.ip);
    this.send(t, { t: 'kicked' });
    this.system(`${t.name} was removed`);
    if (typeof t.onKick === 'function') t.onKick();
    this.remove(t.id);
  }

  applySettings(s) {
    if (!s || typeof s !== 'object') return;
    const st = this.settings;
    if (s.rounds != null) st.rounds = int(s.rounds, 1, 10);
    if (s.drawTime != null) st.drawTime = int(s.drawTime, 30, 240);
    if (s.maxPlayers != null) st.maxPlayers = int(s.maxPlayers, 2, LIMITS.privateMax);
    if (s.customWords != null) {
      const list = (Array.isArray(s.customWords) ? s.customWords : String(s.customWords).split(/[,\n]/))
        .slice(0, 1000).map(w => tidy(w, 32).toLowerCase())
        .filter(w => w.length >= 2 && /[\p{L}\p{N}]/u.test(w) && !hasBad(w));
      st.customWords = [...new Set(list)].slice(0, 500);
    }
    if (s.customOnly != null) st.customOnly = !!s.customOnly;
  }

  setSettings(byId, s) {
    if (this.isPublic) return 'Public rooms use the standard rules.';
    if (byId !== this.hostId) return 'Only the host can change the settings.';
    if (this.phase !== 'lobby') return 'Change the settings between games.';
    this.applySettings(s);
    this.pushInfo();
    return null;
  }
}
