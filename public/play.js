// Inkreel: draw & guess client. Talks to server/index.js over a WebSocket at /ws.
(() => {
  // Address of the live website, shown when this copy of the page can't reach a game server
  // (for example the preview on claude.ai). Fill in after deploying.
  const SITE_URL = 'https://inkreel.onrender.com/#play';

  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const hexOk = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#888888';
  const initial = n => (String(n).trim()[0] || '?').toUpperCase();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };

  const AV = ['#e8443a', '#ff8c42', '#f2b705', '#7bb662', '#2bb3a3', '#3d6fe0', '#7b5ce0', '#e05ca7', '#8b5a3c', '#5b5862'];
  const PALETTE = ['#1c1b1f', '#ffffff', '#9a969f', '#5b5862', '#e8443a', '#ff8c42', '#f2b705', '#7bb662', '#2bb3a3', '#3d6fe0', '#7b5ce0', '#e05ca7', '#8b5a3c', '#f2c6a0', '#9fd3f5', '#14532d'];
  const SIZES = [4, 10, 20, 38];
  const DRAW_TIMES = [30, 45, 60, 80, 100, 120, 150, 180];
  const BW = 800, BH = 600;

  const me = { id: null, name: store.get('inkreel-name', ''), color: store.get('inkreel-color', '') };
  if (!AV.includes(me.color)) me.color = AV[Math.floor(Math.random() * AV.length)];
  let ws = null, connecting = null, online = null, room = null, st = null, choices = null;
  let deadline = 0, total = 1, phaseKey = '', startDeadline = 0, lastSecond = -1;
  let muted = store.get('inkreel-mute', '0') === '1';
  const invite = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

  // ---------- screens ----------
  const screens = { off: $('#pOffline'), home: $('#pHome'), game: $('#pGame') };
  function show(name) { for (const k in screens) screens[k].hidden = k !== name; }
  let toastT = 0;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200); }

  async function checkOnline() {
    try {
      const r = await fetch('api/stats', { cache: 'no-store' });
      if (!r.ok) throw new Error('no server');
      const s = await r.json();
      if (typeof s.online !== 'number') throw new Error('no server');
      online = true;
      showOnline(s);
    } catch {
      online = false;
    }
    render();
  }
  function showOnline(s) {
    const n = s.online;
    $('#gOnline').innerHTML = n > 1 ? `<i></i>${n} people online now` : '';
  }
  function render() {
    if (online === false) {
      show('off');
      if (SITE_URL) { $('#gSiteLink').href = SITE_URL; $('#gSiteLink').hidden = false; $('#gSiteSoon').hidden = true; }
      return;
    }
    if (online === null) return;
    show(room ? 'game' : 'home');
  }
  function onView() {
    if (location.hash !== '#play') return;
    if (online === null) checkOnline(); else render();
  }
  window.addEventListener('hashchange', onView);
  setInterval(() => {
    if (online && !room && location.hash === '#play' && !document.hidden) {
      fetch('api/stats', { cache: 'no-store' }).then(r => r.json()).then(showOnline).catch(() => {});
    }
  }, 20000);

  // ---------- start screen ----------
  const nameIn = $('#gName');
  nameIn.value = me.name;
  function paintMe() {
    const av = $('#gMeAv');
    av.style.background = me.color;
    av.textContent = initial(nameIn.value || me.name || '?');
    $('#gAvs').innerHTML = AV.map(c => `<button type="button" role="radio" aria-checked="${c === me.color}" aria-label="Colour ${c}" data-c="${c}" style="background:${c}"></button>`).join('');
  }
  paintMe();
  nameIn.addEventListener('input', () => { me.name = nameIn.value.trim(); store.set('inkreel-name', me.name); paintMe(); });
  $('#gAvs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    me.color = b.dataset.c; store.set('inkreel-color', me.color); paintMe();
  });
  // Opened from an invite link: joining that room becomes the main button.
  function paintInvite(on) {
    $('#gInvited').hidden = !on;
    $('#gInvJoin').hidden = !on;
    $('#gQuick').classList.toggle('pri', !on);
  }
  if (invite) {
    $('#gInvCode').textContent = invite;
    $('#gCode').value = invite;
    paintInvite(true);
    if (location.hash !== '#play') location.hash = 'play';
  }

  let busy = false;
  async function act(msg) {
    if (busy) return;
    busy = true;
    document.querySelectorAll('#pHome button').forEach(b => { b.disabled = true; });
    try {
      await connect();
      send({ t: 'hello', name: me.name, color: me.color });
      send(msg);
    } catch {
      toast('Can’t reach the game right now. Check your connection and try again.');
    }
    busy = false;
    document.querySelectorAll('#pHome button').forEach(b => { b.disabled = false; });
  }
  $('#gQuick').onclick = () => act({ t: 'quick' });
  $('#gCreate').onclick = () => act({ t: 'create', settings: savedSettings() });
  $('#gInvJoin').onclick = () => act({ t: 'join', code: invite });
  $('#gJoinF').addEventListener('submit', e => {
    e.preventDefault();
    const code = $('#gCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) { toast('Type the 5-letter room code your friend sent you.'); $('#gCode').focus(); return; }
    act({ t: 'join', code });
  });

  // ---------- connection ----------
  function connect() {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (connecting) return connecting;
    connecting = new Promise((resolve, reject) => {
      const s = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      let opened = false;
      const timer = setTimeout(() => { if (!opened) { try { s.close(); } catch { /* */ } reject(new Error('timeout')); } }, 8000);
      s.onopen = () => { opened = true; clearTimeout(timer); ws = s; resolve(); };
      s.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
      s.onclose = () => {
        clearTimeout(timer);
        if (!opened) reject(new Error('closed'));
        if (ws === s) { ws = null; if (room) { leaveUI(); toast('Lost connection to the game. Join again when you’re ready.'); } }
      };
    }).finally(() => { connecting = null; });
    return connecting;
  }
  const send = m => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

  function onMsg(m) {
    switch (m.t) {
      case 'welcome': me.id = m.id; break;
      case 'me':
        if (!nameIn.value.trim()) { nameIn.value = m.name; me.name = m.name; store.set('inkreel-name', m.name); paintMe(); }
        break;
      case 'room': {
        const entering = !room;
        room = m;
        startDeadline = m.startsIn ? performance.now() + m.startsIn : 0;
        if (entering) enterUI();
        drawPlayers(); drawBar(); drawOverlay(); tick();
        break;
      }
      case 'state': onState(m); break;
      case 'choices': choices = m.words; drawOverlay(); beep([440, 660]); break;
      case 'canvas': ops = m.ops.slice(); replay(); break;
      case 'draw': receive(m.ops); break;
      case 'chat': addChat(m); break;
      case 'error': toast(m.msg); break;
      case 'kicked': leaveUI(); toast('You were removed from that room.'); break;
      case 'left': leaveUI(); break;
    }
  }

  function enterUI() {
    $('#gMsgs').textContent = '';
    show('game');
    paintInvite(false);
    const q = room.isPublic ? '' : `?room=${room.code}`;
    history.replaceState(null, '', location.pathname + q + '#play');
    // Ready to type on computers; phones would pop up the keyboard and scroll the board away.
    if (matchMedia('(pointer:fine)').matches) $('#gInput').focus({ preventScroll: true });
  }
  function leaveUI() {
    room = null; st = null; choices = null; ops = []; phaseKey = '';
    overlayKey = '';
    show(online === false ? 'off' : 'home');
    history.replaceState(null, '', location.pathname + '#play');
  }
  $('#gLeave').onclick = () => { send({ t: 'leave' }); leaveUI(); };

  // ---------- state ----------
  const amDrawer = () => !!(st && room && st.drawerId === me.id);
  const nameOf = id => room?.players.find(p => p.id === id)?.name || 'Someone';
  const colorOf = id => hexOk(room?.players.find(p => p.id === id)?.color || '#888888');

  function onState(m) {
    const prev = st;
    st = m;
    if (m.phase !== 'choosing') choices = null;
    deadline = performance.now() + m.endsIn;
    const key = `${m.phase}|${m.round}|${m.drawerId}`;
    if (key !== phaseKey) {
      phaseKey = key;
      total = m.phase === 'drawing' && room ? room.settings.drawTime * 1000 : Math.max(1, m.endsIn);
      lastSecond = -1;
      if (prev && prev.phase === 'drawing' && m.phase === 'reveal') beep([523, 392], 0.16);
      if (m.phase === 'end') beep([523, 659, 784, 1047], 0.14);
    }
    const drawing = m.phase === 'drawing' && amDrawer();
    $('#gTools').hidden = !drawing;
    $('#gBoard').classList.toggle('drawer', drawing);
    const input = $('#gInput');
    input.placeholder = m.phase !== 'drawing' ? 'Say hello to the room'
      : amDrawer() ? 'Chat with players who guessed it'
        : m.word ? 'You got it! Chat with the others who did' : 'Type your guess here';
    drawPlayers(); drawBar(); drawOverlay(); tick();
  }

  // ---------- top bar ----------
  function drawBar() {
    const w = $('#gWord'), r = $('#gRound');
    if (!room) return;
    const players = room.players.length;
    r.textContent = st && st.phase !== 'lobby' && st.round ? `Round ${st.round} of ${st.rounds}` : `${players} of ${room.settings.maxPlayers} players`;
    const ph = st ? st.phase : room.phase;
    if (ph === 'lobby') { w.innerHTML = `<div class="t">${room.isPublic ? 'Waiting for players' : `Private room ${esc(room.code)}`}</div>`; return; }
    if (ph === 'choosing') { w.innerHTML = `<div class="t">${amDrawer() ? 'Pick a word to draw' : `${esc(nameOf(st.drawerId))} is choosing a word`}</div>`; return; }
    if (ph === 'reveal') { w.innerHTML = st.result?.word ? `<small>The word was</small><div class="t">${esc(st.result.word)}</div>` : '<div class="t">Turn skipped</div>'; return; }
    if (ph === 'end') { w.innerHTML = '<div class="t">Game over</div>'; return; }
    const shown = st.word || st.hint || '';
    const slots = [...shown].map((ch, i) => {
      if (ch === ' ') return '<span class="slot gap"></span>';
      const real = st.word ? ch : st.hint[i];
      return `<span class="slot">${real === '_' ? '' : esc(real)}</span>`;
    }).join('');
    const lens = (st.hint || '').split(' ').map(x => x.replace(/[^_\p{L}\p{N}]/gu, '').length).join(' + ');
    const sub = amDrawer() ? 'Draw this word' : st.word ? 'You guessed it!' : `${lens} letters`;
    w.innerHTML = `<div class="w${st.word ? ' known' : ''}" aria-label="${st.word ? esc(st.word) : `${lens} letter word`}">${slots}</div><small>${sub}</small>`;
  }

  // Timer ring + countdowns, ticking a few times a second.
  const ring = $('#gRing'), timeEl = $('#gTime'), timerBox = $('#gTimer');
  function tick() {
    if (!room) return;
    const ph = st ? st.phase : room.phase;
    let left = 0, tot = total;
    if (ph === 'lobby' && startDeadline) { left = Math.max(0, startDeadline - performance.now()); tot = 10000; }
    else if (ph === 'choosing' || ph === 'drawing' || ph === 'reveal') left = Math.max(0, deadline - performance.now());
    const showTimer = left > 0 || ph === 'drawing';
    timerBox.style.visibility = showTimer ? 'visible' : 'hidden';
    const secs = Math.ceil(left / 1000);
    timeEl.textContent = secs;
    ring.style.strokeDashoffset = String(125.66 * (1 - clamp(left / tot, 0, 1)));
    timerBox.classList.toggle('low', ph === 'drawing' && secs <= 10);
    document.querySelectorAll('.cd').forEach(el => { el.textContent = secs; });
    if (ph === 'drawing' && secs !== lastSecond && secs > 0 && secs <= 5) beep([880], 0.05, 0.05);
    lastSecond = secs;
  }
  setInterval(tick, 200);

  // ---------- players ----------
  function canKick(p) { return p.id !== me.id && (room.isPublic || room.hostId === me.id); }
  function drawPlayers() {
    if (!room) return;
    const inGame = room.phase !== 'lobby';
    const list = inGame ? room.players.slice().sort((a, b) => b.score - a.score) : room.players;
    $('#gPlayers').innerHTML = list.map((p, i) => {
      const drawing = st && st.drawerId === p.id && (st.phase === 'choosing' || st.phase === 'drawing');
      const badges = [
        p.id === room.hostId && !room.isPublic ? `<span class="host" title="Host">${icon('crown')}</span>` : '',
        drawing ? `<span class="draw" title="Drawing now">${icon('pen')}</span>` : '',
        p.guessed && st && (st.phase === 'drawing' || st.phase === 'reveal') ? `<span class="ok" title="Guessed the word">${icon('check')}</span>` : '',
      ].join('');
      const kick = canKick(p) ? `<button class="kick" data-id="${esc(p.id)}">${room.isPublic ? `Vote out${p.votes ? ` (${p.votes})` : ''}` : 'Remove'}</button>` : '';
      return `<li class="gp${p.id === me.id ? ' me' : ''}"><span class="rk">${inGame ? i + 1 : ''}</span><span class="av" style="background:${hexOk(p.color)}">${esc(initial(p.name))}</span><span class="pn"><b>${esc(p.name)}${p.id === me.id ? ' (you)' : ''}</b><small>${p.score} points</small></span><span class="badges">${badges}</span>${kick}</li>`;
    }).join('');
  }
  $('#gPlayers').addEventListener('click', e => {
    const b = e.target.closest('.kick'); if (!b) return;
    if (!b.classList.contains('sure')) {
      b.classList.add('sure'); b.textContent = 'Sure?';
      setTimeout(() => { if (b.isConnected) drawPlayers(); }, 3000);
      return;
    }
    send({ t: 'kick', id: b.dataset.id });
    drawPlayers();
  });

  // ---------- overlay on the board ----------
  const over = $('#gOver');
  let overlayKey = '';
  function savedSettings() {
    let s = {};
    try { s = JSON.parse(store.get('inkreel-room', '{}')) || {}; } catch { s = {}; }
    return { rounds: s.rounds || 3, drawTime: s.drawTime || 80, maxPlayers: s.maxPlayers || 8, customWords: s.customWords || '', customOnly: !!s.customOnly };
  }
  function overlayMode() {
    if (!room) return 'none';
    const ph = st ? st.phase : room.phase;
    if (ph === 'lobby') return room.isPublic ? 'lobby-public' : room.hostId === me.id ? 'lobby-host' : 'lobby-guest';
    if (ph === 'choosing') return amDrawer() ? (choices ? 'choose-me' : 'choose-wait') : 'choose-other';
    if (ph === 'reveal') return 'reveal';
    if (ph === 'end') return 'end';
    return 'none';
  }
  function inviteBox() {
    const url = `${location.origin}${location.pathname}?room=${room.code}#play`;
    return `<div class="invite"><input class="inp" readonly value="${esc(url)}" aria-label="Invite link" id="oLink"><button class="btn pri" id="oCopy">${icon('copy')}Copy link</button></div><p class="codeline">Or tell them the room code <b>${esc(room.code)}</b></p>`;
  }
  function drawOverlay() {
    const mode = overlayMode();
    over.hidden = mode === 'none';
    if (mode === 'none') { overlayKey = mode; return; }
    // The host's settings form is built once so typing isn't interrupted.
    if (mode === 'lobby-host' && overlayKey === mode) { updateHostLobby(); return; }
    overlayKey = mode;
    const s = room.settings;
    let html = '';
    if (mode === 'lobby-public') {
      const n = room.players.length;
      html = startDeadline
        ? `<h2>Starting in <span class="cd">10</span></h2><p>Get ready to draw!</p>`
        : `<h2 class="dots">Finding players</h2><p>${n} of ${s.maxPlayers} here. The game starts as soon as someone else joins.</p>`;
    } else if (mode === 'lobby-guest') {
      html = `<h2>You’re in!</h2><p class="summary">${plural(s.rounds, 'round')} · ${s.drawTime} seconds to draw</p><p class="dots">Waiting for ${esc(nameOf(room.hostId))} to start the game</p><p class="codeline">Want more players? Share this link.</p>${inviteBox()}`;
    } else if (mode === 'lobby-host') {
      const saved = savedSettings();
      const opt = (vals, cur, unit) => vals.map(v => `<option value="${v}"${v === cur ? ' selected' : ''}>${v}${unit}</option>`).join('');
      html = `<h2>Your private room</h2><p>Send this link to your friends. They join straight away.</p>${inviteBox()}
        <div class="setgrid">
          <label>Rounds<select class="inp" id="oRounds">${opt([1, 2, 3, 4, 5, 6, 8, 10], s.rounds, '')}</select></label>
          <label>Time to draw<select class="inp" id="oTime">${opt(DRAW_TIMES, s.drawTime, ' sec')}</select></label>
          <label>Max players<select class="inp" id="oMax">${opt([2, 3, 4, 5, 6, 8, 10, 12], s.maxPlayers, '')}</select></label>
        </div>
        <label class="wordsf">Your own words <small>Optional. Separate them with commas.</small><textarea class="inp" id="oWords" rows="2" maxlength="4000" placeholder="e.g. grandma, our dog, pizza night">${esc(saved.customWords)}</textarea></label>
        <label class="chk2"><input type="checkbox" id="oOnly"${s.customOnly ? ' checked' : ''}> Only use my words</label>
        <button class="btn pri big" id="oStart">Start game</button><p class="codeline" id="oNote" style="margin-top:8px!important"></p>`;
    } else if (mode === 'choose-me') {
      html = `<h2>Your turn to draw!</h2><p>Pick a word</p><div class="choices">${choices.map((w, i) => `<button data-i="${i}">${esc(w)}</button>`).join('')}</div><p>One is picked for you in <span class="cd">15</span> seconds.</p>`;
    } else if (mode === 'choose-wait') {
      html = '<h2 class="dots">Getting your words</h2>';
    } else if (mode === 'choose-other') {
      html = `<span class="av" style="background:${colorOf(st.drawerId)}">${esc(initial(nameOf(st.drawerId)))}</span><h2>${esc(nameOf(st.drawerId))} is choosing a word</h2><p>Get ready to guess!</p>`;
    } else if (mode === 'reveal') {
      const r = st.result || {};
      const why = r.reason === 'all' ? 'Everyone guessed it!' : r.reason === 'drawer_left' ? `${esc(nameOf(r.drawerId))} left the game.` : 'Time’s up!';
      const pts = Object.entries(r.points || {}).sort((a, b) => b[1] - a[1]);
      const list = pts.length
        ? `<ul class="pts">${pts.map(([id, p]) => `<li><span class="av" style="background:${colorOf(id)}">${esc(initial(nameOf(id)))}</span>${esc(nameOf(id))}<b>+${p}</b></li>`).join('')}</ul>`
        : '<p>Nobody guessed it this time.</p>';
      html = r.word ? `<p class="kicker">The word was</p><h2 class="bigword">${esc(r.word)}</h2><p>${why}</p>${list}` : `<h2>Turn skipped</h2><p>${why}</p>`;
    } else if (mode === 'end') {
      const rk = (st.result && st.result.ranking) || [];
      const pod = [rk[1], rk[0], rk[2]].map((p, i) => p ? `<div class="pod p${[2, 1, 3][i]}"><span class="av" style="background:${hexOk(p.color)}">${esc(initial(p.name))}</span><span class="nm">${esc(p.name)}</span><span class="sc">${p.score} points</span><div class="blk">${[2, 1, 3][i]}</div></div>` : '<div></div>').join('');
      const rest = rk.slice(3).map((p, i) => `<li>${i + 4}. ${esc(p.name)}<b>${p.score}</b></li>`).join('');
      const winner = rk[0] ? (rk[0].id === me.id ? 'You won!' : `${esc(rk[0].name)} wins!`) : 'Game over';
      html = `<h2>${winner}</h2><div class="podium">${pod}</div>${rest ? `<ul class="rest">${rest}</ul>` : ''}<p>${room.isPublic ? 'A new game starts in a moment.' : 'Back to the room in a moment.'}</p>`;
    }
    over.innerHTML = `<div class="ov">${html}</div>`;
    if (mode === 'lobby-host') bindHostLobby();
    if (mode === 'lobby-host' || mode === 'lobby-guest') bindInvite();
    if (mode === 'choose-me') over.querySelectorAll('.choices button').forEach(b => { b.onclick = () => send({ t: 'choose', i: +b.dataset.i }); });
  }
  function bindInvite() {
    const btn = $('#oCopy'), inp = $('#oLink');
    btn.onclick = async () => {
      try { await navigator.clipboard.writeText(inp.value); toast('Invite link copied. Paste it to your friends.'); }
      catch { inp.select(); toast('Select the link and copy it.'); }
    };
    inp.onfocus = () => inp.select();
  }
  let setT = 0;
  function bindHostLobby() {
    const push = () => {
      const s = {
        rounds: +$('#oRounds').value, drawTime: +$('#oTime').value, maxPlayers: +$('#oMax').value,
        customWords: $('#oWords').value, customOnly: $('#oOnly').checked,
      };
      store.set('inkreel-room', JSON.stringify(s));
      clearTimeout(setT);
      setT = setTimeout(() => send({ t: 'settings', settings: s }), 350);
    };
    ['#oRounds', '#oTime', '#oMax', '#oOnly'].forEach(id => $(id).addEventListener('change', push));
    $('#oWords').addEventListener('input', push);
    $('#oStart').onclick = () => send({ t: 'start' });
    // Words typed in an earlier session go to the server once.
    if ($('#oWords').value.trim() && !room.settings.customCount) push();
    updateHostLobby();
  }
  function updateHostLobby() {
    const n = room.players.length, ok = n >= 2;
    const b = $('#oStart'), note = $('#oNote');
    if (!b) return;
    b.disabled = !ok;
    note.textContent = ok ? `${n} players ready` + (room.settings.customCount ? ` · ${room.settings.customCount} of your words added` : '') : 'You need at least 2 players to start. Share the link!';
  }

  // ---------- chat ----------
  function addChat(m) {
    const box = $('#gMsgs');
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    const el = document.createElement('div');
    const kind = ['chat', 'whisper', 'system', 'correct', 'close'].includes(m.kind) ? m.kind : 'system';
    el.className = 'msg ' + kind;
    if (kind === 'chat' || kind === 'whisper') {
      const b = document.createElement('b');
      b.textContent = `${m.name}: `;
      el.append(b, document.createTextNode(m.text));
      if (kind === 'whisper') el.title = 'Only players who know the word can see this';
    } else el.textContent = m.text;
    box.append(el);
    while (box.children.length > 200) box.firstChild.remove();
    if (atBottom || m.id === me.id) box.scrollTop = box.scrollHeight;
    if (kind === 'correct') beep(m.id === me.id ? [523, 659, 784] : [784, 988], 0.1);
  }
  $('#gChatF').addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#gInput'), text = inp.value.trim();
    if (!text) return;
    send({ t: 'guess', text });
    inp.value = '';
  });

  // ---------- board ----------
  const gc = $('#gc'), bx = gc.getContext('2d', { willReadFrequently: true });
  let ops = [], live = {};
  function blank() { bx.globalCompositeOperation = 'source-over'; bx.fillStyle = '#ffffff'; bx.fillRect(0, 0, BW, BH); }
  blank();
  function apply(o, s) {
    if (o[0] === 's') {
      s.c = o[1] === 'E' ? '#ffffff' : o[1]; s.w = o[2]; s.x = o[3]; s.y = o[4];
      bx.fillStyle = s.c; bx.beginPath(); bx.arc(s.x, s.y, s.w / 2, 0, Math.PI * 2); bx.fill();
    } else if (o[0] === 'l') {
      if (s.x == null) return;
      bx.strokeStyle = s.c; bx.lineWidth = s.w; bx.lineCap = 'round'; bx.lineJoin = 'round';
      bx.beginPath(); bx.moveTo(s.x, s.y); bx.lineTo(o[1], o[2]); bx.stroke();
      s.x = o[1]; s.y = o[2];
    } else if (o[0] === 'f') { flood(o[2], o[3], o[1]); s.x = null; }
    else if (o[0] === 'c') { blank(); s.x = null; }
  }
  function undoOps(a) { for (let i = a.length - 1; i >= 0; i--) { if ('sfc'.includes(a[i][0])) { a.length = i; return; } } a.length = 0; }
  function replay() { blank(); live = {}; for (const o of ops) apply(o, live); }
  function receive(list) {
    for (const o of list) {
      if (!Array.isArray(o)) continue;
      if (o[0] === 'u') { undoOps(ops); replay(); } else { ops.push(o); apply(o, live); }
    }
  }
  function flood(x0, y0, hex) {
    const img = bx.getImageData(0, 0, BW, BH), d = new Uint32Array(img.data.buffer);
    const n = parseInt(hex.slice(1), 16), col = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
    const t = d[y0 * BW + x0];
    if (t === col) return;
    const tr = t & 255, tg = (t >> 8) & 255, tb = (t >> 16) & 255;
    const ok = v => Math.abs((v & 255) - tr) + Math.abs(((v >> 8) & 255) - tg) + Math.abs(((v >> 16) & 255) - tb) < 96;
    const m = new Uint8Array(BW * BH), stack = [x0, y0];
    while (stack.length) {
      const y = stack.pop(), x = stack.pop(), i = y * BW + x;
      if (m[i] || !ok(d[i])) continue;
      let l = x, r = x;
      while (l > 0 && !m[y * BW + l - 1] && ok(d[y * BW + l - 1])) l--;
      while (r < BW - 1 && !m[y * BW + r + 1] && ok(d[y * BW + r + 1])) r++;
      let up = false, dn = false;
      for (let k = l; k <= r; k++) {
        const j = y * BW + k; m[j] = 1;
        if (y > 0) { const u = !m[j - BW] && ok(d[j - BW]); if (u && !up) stack.push(k, y - 1); up = u; }
        if (y < BH - 1) { const v = !m[j + BW] && ok(d[j + BW]); if (v && !dn) stack.push(k, y + 1); dn = v; }
      }
    }
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
      const i = y * BW + x;
      if (m[i] || (x > 0 && m[i - 1]) || (x < BW - 1 && m[i + 1]) || (y > 0 && m[i - BW]) || (y < BH - 1 && m[i + BW])) d[i] = col;
    }
    bx.putImageData(img, 0, 0);
  }

  // Drawer input
  let tool = 'pen', color = '#1c1b1f', size = 10, down = false, lastPt = null, queue = [];
  const canDraw = () => !!(st && st.phase === 'drawing' && amDrawer());
  function bpt(e) {
    const r = gc.getBoundingClientRect();
    return [clamp(Math.round((e.clientX - r.left) * BW / r.width), 0, BW), clamp(Math.round((e.clientY - r.top) * BH / r.height), 0, BH)];
  }
  function emit(o) {
    if (o[0] === 'u') { undoOps(ops); replay(); } else { ops.push(o); apply(o, live); }
    queue.push(o);
  }
  gc.addEventListener('pointerdown', e => {
    if (!canDraw() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const [x, y] = bpt(e);
    if (tool === 'fill') { emit(['f', color, Math.min(x, BW - 1), Math.min(y, BH - 1)]); return; }
    try { gc.setPointerCapture(e.pointerId); } catch { /* */ }
    down = true; lastPt = [x, y];
    emit(['s', tool === 'eraser' ? 'E' : color, size, x, y]);
  });
  gc.addEventListener('pointermove', e => {
    if (!down || !canDraw()) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = bpt(ev);
      if (Math.abs(x - lastPt[0]) + Math.abs(y - lastPt[1]) < 2) continue;
      lastPt = [x, y];
      emit(['l', x, y]);
    }
  });
  const stop = () => { down = false; };
  gc.addEventListener('pointerup', stop); gc.addEventListener('pointercancel', stop); gc.addEventListener('lostpointercapture', stop);
  gc.addEventListener('contextmenu', e => e.preventDefault());
  setInterval(() => { if (queue.length && canDraw()) send({ t: 'draw', ops: queue.splice(0, 450) }); else if (!canDraw()) queue.length = 0; }, 40);

  // Tool bar
  function paintTools() {
    $('#gSw').innerHTML = PALETTE.map(c => `<button type="button" data-c="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c === color && tool !== 'eraser'}"></button>`).join('');
    $('#gSizes').innerHTML = SIZES.map(s => `<button type="button" data-s="${s}" aria-label="Brush size ${s}" aria-pressed="${s === size}"><i style="width:${Math.max(4, Math.round(s * 0.6))}px;height:${Math.max(4, Math.round(s * 0.6))}px"></i></button>`).join('');
    document.querySelectorAll('[data-gt]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gt === tool)));
  }
  paintTools();
  $('#gSw').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; color = b.dataset.c; if (tool === 'eraser') tool = 'pen'; paintTools(); });
  $('#gSizes').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; size = +b.dataset.s; paintTools(); });
  document.querySelectorAll('[data-gt]').forEach(b => { b.onclick = () => { tool = b.dataset.gt; paintTools(); }; });
  $('#gUndo').onclick = () => { if (canDraw()) emit(['u']); };
  $('#gClear').onclick = () => { if (canDraw()) emit(['c']); };

  // ---------- sound ----------
  let ac = null;
  function beep(freqs, dur = 0.12, vol = 0.12) {
    if (muted) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      let t = ac.currentTime;
      for (const f of freqs) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(ac.destination);
        o.start(t); o.stop(t + dur + 0.02);
        t += dur * 0.85;
      }
    } catch { /* audio unavailable */ }
  }
  function paintMute() {
    const b = $('#gMute');
    b.innerHTML = icon(muted ? 'mute' : 'vol');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    b.title = muted ? 'Turn sound on' : 'Turn sound off';
  }
  paintMute();
  $('#gMute').onclick = () => { muted = !muted; store.set('inkreel-mute', muted ? '1' : '0'); paintMute(); };

  onView();
})();
