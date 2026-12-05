import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, sanitizeOp, undoOps, norm, near } from '../server/game.js';

function player(id, ip = 'ip-' + id) {
  const p = { id, name: 'P' + id, color: '#e8443a', ip, inbox: [] };
  p.send = m => p.inbox.push(m);
  p.last = t => [...p.inbox].reverse().find(m => m.t === t);
  p.all = t => p.inbox.filter(m => m.t === t);
  return p;
}
function room(opts = {}) {
  const r = new Room({ code: 'TEST1', words: ['apple', 'ice cream', 'giraffe'], ...opts });
  return r;
}

test('ops are sanitised and clamped', () => {
  assert.deepEqual(sanitizeOp(['s', '#ABCDEF', 500, -5, 9999]), ['s', '#abcdef', 80, 0, 600]);
  assert.deepEqual(sanitizeOp(['s', 'E', 10, 10, 10]), ['s', 'E', 10, 10, 10]);
  assert.equal(sanitizeOp(['s', 'red', 10, 1, 1]), null);
  assert.equal(sanitizeOp(['f', '<script>', 1, 1]), null);
  assert.equal(sanitizeOp(['x']), null);
  assert.equal(sanitizeOp('s'), null);
});

test('undo removes the last whole action', () => {
  const ops = [['s', 'E', 4, 0, 0], ['l', 1, 1], ['f', '#000000', 5, 5], ['s', '#000000', 4, 2, 2], ['l', 3, 3], ['l', 4, 4]];
  undoOps(ops); assert.equal(ops.length, 3);
  undoOps(ops); assert.equal(ops.length, 2);
  undoOps(ops); undoOps(ops); assert.equal(ops.length, 0);
});

test('word matching ignores case, accents and punctuation', () => {
  assert.equal(norm('  Ice-Cream! '), 'ice cream');
  assert.equal(norm('Café'), 'cafe');
  assert.equal(near('giraffe', 'girafe'), 1);
  assert.equal(near('giraffe', 'giraffe'), 0);
  assert.equal(near('apple', 'banana'), 2);
});

test('a full turn: choose, guess, scores, reveal', () => {
  const r = room();
  const a = player('a'), b = player('b'), c = player('c');
  r.add(a); r.add(b); r.add(c);
  assert.equal(r.hostId, 'a');
  assert.equal(r.start('b'), 'Only the host can start the game.');
  assert.equal(r.start('a'), null);
  assert.equal(r.phase, 'choosing');
  const drawer = r.players.get(r.drawerId);
  assert.ok(drawer.last('choices').words.length === 3);
  r.choose(drawer.id, 0);
  assert.equal(r.phase, 'drawing');
  const word = r.word;
  const guessers = [a, b, c].filter(p => p.id !== drawer.id);

  // Guessers see only the hint, never the word.
  for (const g of guessers) {
    const st = g.last('state');
    assert.equal(st.word, undefined);
    assert.equal(st.hint.replace(/[_ ]/g, ''), '');
  }
  assert.equal(drawer.last('state').word, word);

  // Drawer can't leak the word.
  r.guess(drawer.id, `it's ${word.toUpperCase()}!`);
  assert.ok(!guessers[0].all('chat').some(m => m.text && m.text.includes(word)));

  // Wrong guess is public chat.
  r.guess(guessers[0].id, 'banana');
  assert.ok(guessers[1].all('chat').some(m => m.text === 'banana'));

  // Correct guess is hidden from others and scores points.
  r.guess(guessers[0].id, word.toUpperCase());
  assert.equal(r.players.get(guessers[0].id).guessed, true);
  assert.ok(r.players.get(guessers[0].id).score > 400);
  assert.ok(!guessers[1].all('chat').some(m => norm(m.text || '') === norm(word)));
  assert.equal(guessers[0].last('state').word, word);

  // Players who know the word chat privately.
  r.guess(guessers[0].id, 'nice drawing');
  assert.ok(drawer.all('chat').some(m => m.kind === 'whisper' && m.text === 'nice drawing'));
  assert.ok(!guessers[1].all('chat').some(m => m.text === 'nice drawing'));

  // Last guesser ends the turn; drawer scores.
  r.guess(guessers[1].id, word);
  assert.equal(r.phase, 'reveal');
  assert.ok(r.players.get(drawer.id).score > 0);
  assert.equal(guessers[1].last('state').result.word, word);
  r.dispose();
});

test('a close guess gets a private nudge', () => {
  const r = room({ words: ['giraffe'] });
  const a = player('a'), b = player('b');
  r.add(a); r.add(b); r.start('a');
  r.choose(r.drawerId, 0);
  const guesser = r.drawerId === 'a' ? b : a;
  const other = guesser === a ? b : a;
  r.guess(guesser.id, 'girafe');
  assert.ok(guesser.all('chat').some(m => m.kind === 'close'));
  assert.ok(!other.all('chat').some(m => m.kind === 'close'));
  r.dispose();
});

test('drawing ops reach guessers but only from the drawer', () => {
  const r = room();
  const a = player('a'), b = player('b');
  r.add(a); r.add(b); r.start('a'); r.choose(r.drawerId, 0);
  const drawer = r.players.get(r.drawerId), guesser = drawer === a ? b : a;
  r.draw(guesser.id, [['s', '#000000', 4, 1, 1]]);
  assert.equal(r.ops.length, 0);
  r.draw(drawer.id, [['s', '#000000', 4, 1, 1], ['l', 5, 5], ['bad'], ['u']]);
  assert.equal(r.ops.length, 0);
  assert.deepEqual(guesser.last('draw').ops.map(o => o[0]), ['s', 'l', 'u']);
  r.dispose();
});

test('late joiners get the drawing so far and a turn this round', () => {
  const r = room();
  const a = player('a'), b = player('b');
  r.add(a); r.add(b); r.start('a'); r.choose(r.drawerId, 0);
  r.draw(r.drawerId, [['s', '#000000', 4, 1, 1], ['l', 9, 9]]);
  const c = player('c');
  r.add(c);
  assert.equal(c.last('canvas').ops.length, 2);
  assert.ok(r.order.includes('c'));
  r.dispose();
});

test('host leaving hands over the room; too few players returns to the lobby', () => {
  const r = room();
  const a = player('a'), b = player('b'), c = player('c');
  r.add(a); r.add(b); r.add(c);
  r.remove('a');
  assert.equal(r.hostId, 'b');
  r.start('b');
  assert.equal(r.phase, 'choosing');
  r.remove('c');
  assert.equal(r.phase, 'lobby');
  r.dispose();
});

test('drawer leaving ends the turn', () => {
  const r = room();
  const a = player('a'), b = player('b'), c = player('c');
  r.add(a); r.add(b); r.add(c); r.start('a'); r.choose(r.drawerId, 0);
  const d = r.drawerId;
  r.remove(d);
  assert.equal(r.phase, 'reveal');
  assert.equal(r.result.reason, 'drawer_left');
  r.dispose();
});

test('public rooms: vote to remove needs a majority and bans the address', () => {
  const r = room({ isPublic: true });
  const ps = ['a', 'b', 'c', 'd'].map(id => player(id));
  ps.forEach(p => r.add(p));
  r.kick('a', 'd');
  assert.ok(r.players.has('d'));
  r.kick('b', 'd');
  assert.ok(!r.players.has('d'));
  assert.ok(ps[3].last('kicked'));
  assert.equal(r.add(player('d2', 'ip-d')), 'You were removed from this room.');
  r.dispose();
});

test('private rooms: only the host removes players, settings are validated', () => {
  const r = room();
  const a = player('a'), b = player('b'), c = player('c');
  r.add(a); r.add(b); r.add(c);
  assert.equal(r.kick('b', 'c'), 'Only the host can remove players.');
  r.kick('a', 'c');
  assert.ok(!r.players.has('c'));
  assert.equal(r.setSettings('b', { rounds: 5 }), 'Only the host can change the settings.');
  r.setSettings('a', { rounds: 99, drawTime: 5, customWords: 'Pizza, pizza, x, fuck, rocket ship', customOnly: true });
  assert.equal(r.settings.rounds, 10);
  assert.equal(r.settings.drawTime, 30);
  assert.deepEqual(r.settings.customWords, ['pizza', 'rocket ship']);
  r.dispose();
});

test('full rooms refuse new players', () => {
  const r = room();
  r.applySettings({ maxPlayers: 2 });
  r.add(player('a')); r.add(player('b'));
  assert.equal(r.add(player('c')), 'That room is full.');
  r.dispose();
});

test('chat is censored', () => {
  const r = room();
  const a = player('a'), b = player('b');
  r.add(a); r.add(b);
  r.guess('a', 'what the fuck');
  assert.ok(b.all('chat').some(m => m.text === 'what the ****'));
  r.dispose();
});

test('the game ends after the last round with a ranking', () => {
  const r = room();
  const a = player('a'), b = player('b');
  r.add(a); r.add(b);
  r.applySettings({ rounds: 1 });
  r.start('a');
  for (let i = 0; i < 2; i++) { r.choose(r.drawerId, 0); r.endTurn('time'); r.nextTurn(); }
  assert.equal(r.phase, 'end');
  assert.equal(a.last('state').result.ranking.length, 2);
  r.dispose();
});
