// Inkreel web server: serves the app from /public and runs live draw-and-guess rooms over WebSockets.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Room } from './game.js';
import { tidy, hasBad } from './filter.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_ROOMS = 2000;
const MAX_PER_IP = 12;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I mix-ups

const AVATAR_COLORS = ['#e8443a', '#ff8c42', '#f2b705', '#7bb662', '#2bb3a3', '#3d6fe0', '#7b5ce0', '#e05ca7', '#8b5a3c', '#5b5862'];
const ADJ = ['Sunny', 'Brave', 'Quiet', 'Lucky', 'Swift', 'Jolly', 'Clever', 'Fuzzy', 'Mighty', 'Sleepy', 'Happy', 'Witty', 'Cosmic', 'Bouncy', 'Gentle', 'Zippy'];
const ANIMAL = ['Otter', 'Panda', 'Fox', 'Koala', 'Tiger', 'Owl', 'Penguin', 'Hedgehog', 'Dolphin', 'Llama', 'Badger', 'Falcon', 'Turtle', 'Moose', 'Gecko', 'Lynx'];
const pick = a => a[Math.floor(Math.random() * a.length)];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' ws: wss: data: blob: https://cdn.jsdelivr.net https://unpkg.com",
    "frame-ancestors 'self'",
  ].join('; '),
};

// ---------- rooms ----------
const rooms = new Map();

function newCode() {
  let c;
  do { c = Array.from({ length: 5 }, () => pick(CODE_CHARS)).join(''); } while (rooms.has(c));
  return c;
}
function makeRoom(isPublic, settings) {
  const room = new Room({ code: newCode(), isPublic, settings, onEmpty: r => rooms.delete(r.code) });
  rooms.set(room.code, room);
  return room;
}
/** Join the fullest public room that still has space, so strangers meet quickly. */
function quickRoom(ip) {
  let best = null;
  for (const r of rooms.values()) {
    if (!r.isPublic || r.full || r.phase === 'end' || r.banned.has(ip)) continue;
    if (!best || r.size > best.size) best = r;
  }
  return best || makeRoom(true);
}

// ---------- HTTP ----------
// Files are read once and kept, with a gzipped copy for text, until they change on disk.
const gz = promisify(gzip);
const ZIP = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.webmanifest']);
const fileCache = new Map();
async function loadFile(file, ext) {
  const st = await stat(file);
  if (!st.isFile()) throw new Error('not a file');
  const hit = fileCache.get(file);
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit;
  const body = await readFile(file);
  const entry = { mtime: st.mtimeMs, size: st.size, body, etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`,
    zipped: ZIP.has(ext) && body.length > 1024 ? await gz(body, { level: 9 }) : null };
  fileCache.set(file, entry);
  return entry;
}

function stats() {
  let playing = 0;
  for (const r of rooms.values()) if (r.isPublic) playing += r.size;
  return { online: wss.clients.size, rooms: rooms.size, publicPlayers: playing };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
    if (url.pathname === '/api/stats') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS });
      res.end(JSON.stringify(stats()));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(PUBLIC, '.' + rel);
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(file).toLowerCase();
    const f = await loadFile(file, ext);
    const head = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      etag: f.etag, vary: 'accept-encoding',
      ...SECURITY_HEADERS,
    };
    if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, head); res.end(); return; }
    const zip = f.zipped && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    const body = zip ? f.zipped : f.body;
    res.writeHead(200, { ...head, 'content-length': body.length, ...(zip ? { 'content-encoding': 'gzip' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    if (!res.headersSent) res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
});

// ---------- WebSockets ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const perIp = new Map();

// Hosts like Render sit behind a proxy that puts the visitor's address first in x-forwarded-for.
function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

wss.on('connection', (ws, req) => {
  const ip = clientIp(req);
  const count = perIp.get(ip) || 0;
  if (count >= MAX_PER_IP) { ws.close(1008, 'Too many connections'); return; }
  perIp.set(ip, count + 1);

  const c = {
    id: randomBytes(6).toString('hex'), ip, room: null,
    name: `${pick(ADJ)} ${pick(ANIMAL)}`, color: pick(AVATAR_COLORS),
    chatTimes: [], joinTimes: [], drawWindow: 0, drawCount: 0,
    send(msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); },
  };
  c.onKick = () => { c.room = null; };
  c.send({ t: 'welcome', id: c.id, name: c.name, color: c.color });

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    try { handle(c, m); } catch (err) { console.error('handler error', err); }
  });
  ws.on('close', () => {
    leave(c);
    const n = (perIp.get(ip) || 1) - 1;
    if (n > 0) perIp.set(ip, n); else perIp.delete(ip);
  });
});

function leave(c) {
  const r = c.room;
  if (!r) return;
  c.room = null;
  r.remove(c.id);
}

function enter(c, room) {
  const err = room.add(c);
  if (err) {
    c.send({ t: 'error', msg: err });
    if (room.size === 0) { room.dispose(); rooms.delete(room.code); }
    return;
  }
  c.room = room;
}

const limited = (list, windowMs, max) => {
  const t = Date.now();
  while (list.length && t - list[0] > windowMs) list.shift();
  if (list.length >= max) return true;
  list.push(t);
  return false;
};
function drawAllowed(c) {
  const t = Date.now();
  if (t - c.drawWindow > 1000) { c.drawWindow = t; c.drawCount = 0; }
  return ++c.drawCount <= 60;
}

function handle(c, m) {
  switch (m.t) {
    case 'hello': {
      if (c.room) return;
      const name = tidy(m.name, 16);
      if (name) {
        if (hasBad(name)) { c.send({ t: 'error', msg: 'Please choose a different name.' }); return; }
        c.name = name;
      }
      if (AVATAR_COLORS.includes(m.color)) c.color = m.color;
      c.send({ t: 'me', name: c.name, color: c.color });
      return;
    }
    case 'quick':
    case 'create':
    case 'join': {
      if (limited(c.joinTimes, 60000, 15)) { c.send({ t: 'error', msg: 'Too many tries. Please wait a minute.' }); return; }
      let room;
      if (m.t === 'quick') room = quickRoom(c.ip);
      else if (m.t === 'create') {
        if (rooms.size >= MAX_ROOMS) { c.send({ t: 'error', msg: 'The servers are busy. Please try again soon.' }); return; }
        room = makeRoom(false, m.settings);
      } else {
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        room = rooms.get(code);
        if (!room) { c.send({ t: 'error', msg: 'There’s no room with that code. Check it and try again.' }); return; }
        if (room === c.room) return;
      }
      leave(c);
      enter(c, room);
      return;
    }
    case 'leave':
      leave(c);
      c.send({ t: 'left' });
      return;
  }

  const r = c.room;
  if (!r) return;
  let err = null;
  switch (m.t) {
    case 'start': err = r.start(c.id); break;
    case 'settings': err = r.setSettings(c.id, m.settings); break;
    case 'choose': r.choose(c.id, m.i); break;
    case 'draw': if (drawAllowed(c)) r.draw(c.id, m.ops); break;
    case 'guess':
      if (limited(c.chatTimes, 4000, 6)) c.send({ t: 'chat', kind: 'system', text: 'Slow down a little.' });
      else r.guess(c.id, m.text);
      break;
    case 'kick': err = r.kick(c.id, String(m.id || '')); break;
  }
  if (err) c.send({ t: 'error', msg: err });
}

// Drop connections that stopped answering (closed laptops, lost Wi-Fi).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

function shutdown() {
  for (const ws of wss.clients) ws.close(1012, 'Server restarting');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => console.log(`Inkreel is running at http://localhost:${PORT}`));
