(() => {
'use strict';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

// ---------------------------------------------------------------- canvas
const cv = $('#c');
const ctx = cv.getContext('2d', { alpha: false });
const mini = $('#mini');
const mctx = mini.getContext('2d');
let dpr = 1, vw = 0, vh = 0;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  vw = window.innerWidth; vh = window.innerHeight;
  cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
  cv.style.width = vw + 'px'; cv.style.height = vh + 'px';
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- state
let W = 60, H = 60, TICK = 120;
let palette = ['#00e5ff', '#ff3d81', '#b6ff3b', '#ffb020', '#a56bff', '#2dffb2', '#ff6a3d', '#4d7cff'];
let rgbs = palette.map(hex2rgb);
let grid = new Uint8Array(W * H);
let counts = new Int32Array(40);
let flashT = new Float64Array(W * H);
let me = 0, room = '';
let phase = 'menu';           // menu | play | results
let inGame = false, leaving = false;
let leftMs = 180000, leftAt = 0;
const roster = new Map();
const ents = new Map();
const particles = [];
const floaters = [];
let shake = 0;
let cam = { x: 30, y: 30 };
let myPeak = 0, myKillsThisLife = 0, deathShownAt = 0;
let name = '';
try { name = localStorage.getItem('nt_name') || ''; } catch (e) {}

function hex2rgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rosterOf(slot) { return roster.get(slot); }
function rgbOf(slot) {
  const r = roster.get(slot);
  const ci = r ? r.c : slot - 1;
  return rgbs[((ci % rgbs.length) + rgbs.length) % rgbs.length];
}
const strCache = new Map();
function rgba(slot, a) {
  const c = rgbOf(slot);
  const key = slot + ':' + c[0] + ',' + c[1] + ',' + c[2] + ':' + a;
  let s = strCache.get(key);
  if (!s) { s = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; strCache.set(key, s); }
  return s;
}
function lighten(slot, k, a) {
  const c = rgbOf(slot);
  return 'rgba(' + Math.round(c[0] + (255 - c[0]) * k) + ',' + Math.round(c[1] + (255 - c[1]) * k) + ',' + Math.round(c[2] + (255 - c[2]) * k) + ',' + a + ')';
}
function nameOf(slot) { const r = roster.get(slot); return r ? r.n : 'Someone'; }

// ---------------------------------------------------------------- audio
const Sfx = (() => {
  let ac = null, master = null, muted = false;
  try { muted = localStorage.getItem('nt_mute') === '1'; } catch (e) {}
  function ensure() {
    if (!ac) {
      try {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
      } catch (e) { ac = null; }
    }
    if (ac && ac.state === 'suspended') ac.resume();
  }
  function tone(f, d, type, v, slide, delay) {
    if (!ac || muted) return;
    const t = ac.currentTime + (delay || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v || 0.2, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.05);
  }
  function noise(d, v, freq, delay) {
    if (!ac || muted) return;
    const t = ac.currentTime + (delay || 0);
    const len = Math.floor(ac.sampleRate * d);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq || 1500, t);
    f.frequency.exponentialRampToValueAtTime(120, t + d);
    const g = ac.createGain(); g.gain.value = v || 0.3;
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }
  return {
    ensure,
    get muted() { return muted; },
    setMuted(m) { muted = m; try { localStorage.setItem('nt_mute', m ? '1' : '0'); } catch (e) {} },
    click() { tone(520, 0.07, 'triangle', 0.12, 260); },
    turn() { tone(300, 0.04, 'sine', 0.05, 40); },
    capture(n) {
      const base = 330 + Math.min(n, 12) * 18;
      [0, 4, 7, 12].forEach((s, i) => tone(base * Math.pow(2, s / 12), 0.2, 'triangle', 0.16, 0, i * 0.06));
      tone(base / 2, 0.35, 'sine', 0.16, 0, 0);
    },
    death() { noise(0.5, 0.45, 2200); tone(260, 0.5, 'sawtooth', 0.14, -200); },
    kill() { tone(880, 0.12, 'square', 0.1, 0); tone(1320, 0.2, 'square', 0.1, 0, 0.09); },
    otherDeath() { noise(0.25, 0.12, 1400); },
    win() { [0, 4, 7, 12, 16].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.3, 'triangle', 0.18, 0, i * 0.1)); },
    lose() { [0, -3, -7].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.35, 'triangle', 0.14, 0, i * 0.14)); },
    respawn() { tone(200, 0.3, 'sine', 0.16, 500); },
  };
})();
function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

// ---------------------------------------------------------------- ui helpers
let toastTimer = 0;
function toast(msg, ms) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2200);
}
function addFeed(html) {
  const f = $('#feed');
  const d = document.createElement('div');
  d.innerHTML = html;
  f.appendChild(d);
  while (f.children.length > 4) f.removeChild(f.firstChild);
  setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 4100);
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function feedName(slot) {
  const c = rgbOf(slot);
  return '<b style="color:rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')">' + esc(nameOf(slot)) + '</b>';
}
function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// ---------------------------------------------------------------- network
let ws = null, pingTimer = 0, rtt = 0, reconnectTries = 0;

function connect(roomCode) {
  leaving = false;
  try { ws && ws.close(); } catch (e) {}
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(proto + location.host + '/ws');
  const mySock = ws;
  ws.onopen = () => {
    reconnectTries = 0;
    $('#conn').classList.add('hidden');
    ws.send(JSON.stringify({ t: 'join', room: roomCode || '', name }));
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (mySock.readyState === 1) mySock.send(JSON.stringify({ t: 'ping', ts: performance.now() }));
    }, 4000);
  };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMsg(m); };
  ws.onerror = () => {};
  ws.onclose = () => {
    clearInterval(pingTimer);
    if (leaving || mySock !== ws) return;
    if (inGame) {
      $('#conn').classList.remove('hidden');
      reconnectTries++;
      setTimeout(() => { if (!leaving) connect(room); }, Math.min(4000, 800 * reconnectTries));
    } else {
      $('#menuerr').textContent = "Can't reach the server. Try again in a moment.";
      $('#play').disabled = false;
    }
  };
}

function onMsg(m) {
  switch (m.t) {
    case 'welcome': return onWelcome(m);
    case 's': return onSnapshot(m);
    case 'round': return onRound(m);
    case 'results': return onResults(m);
    case 'roster': return setRoster(m.r);
    case 'pong': rtt = Math.round(performance.now() - m.ts); $('#ping').textContent = rtt + ' ms'; return;
    case 'error':
      $('#menuerr').textContent = m.msg || 'Could not join';
      $('#play').disabled = false;
      leaving = true; try { ws.close(); } catch (e) {}
      return;
  }
}

function decodeGrid(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function recount() {
  counts.fill(0);
  for (let i = 0; i < grid.length; i++) counts[grid[i]]++;
}
function setRoster(list) {
  const seen = new Set();
  for (const r of list) { roster.set(r.s, r); seen.add(r.s); }
  for (const k of [...roster.keys()]) if (!seen.has(k)) roster.delete(k);
}

function onWelcome(m) {
  W = m.w; H = m.h; TICK = m.tick;
  palette = m.palette; rgbs = palette.map(hex2rgb); strCache.clear();
  grid = decodeGrid(m.grid);
  flashT = new Float64Array(W * H);
  recount();
  roster.clear(); setRoster(m.roster);
  ents.clear(); particles.length = 0; floaters.length = 0;
  me = m.you; room = m.room;
  phase = m.phase; inGame = true;
  leftMs = m.left; leftAt = performance.now();
  myPeak = 0; myKillsThisLife = 0;
  $('#roomcode').textContent = room;
  try { history.replaceState(null, '', '/?r=' + room); } catch (e) {}
  const menu = $('#menu');
  menu.classList.add('leaving');
  setTimeout(() => menu.classList.add('hidden'), 360);
  $('#hud').classList.remove('hidden');
  $('#death').classList.add('hidden');
  if (m.phase === 'results' && m.results) showResults(m.results, m.nextIn);
  else $('#results').classList.add('hidden');
  if (m.phase === 'play') {
    $('#hint').classList.remove('hidden');
    setTimeout(() => $('#hint').classList.add('hidden'), 6000);
  }
  if (!welcomedOnce) { welcomedOnce = true; setTimeout(() => toast('Tap the share button to invite friends', 3200), 700); }
}
let welcomedOnce = false;

function posOf(e, now) {
  const t = Math.min(1, (now - e.t0) / (TICK * 1.15));
  return { x: e.fx + (e.tx - e.fx) * t, y: e.fy + (e.ty - e.fy) * t };
}

function onSnapshot(m) {
  const now = performance.now();
  leftMs = m.left; leftAt = now;
  const ch = m.ch;
  for (let i = 0; i < ch.length; i += 2) {
    const idx = ch[i], o = ch[i + 1];
    counts[grid[idx]]--; counts[o]++;
    grid[idx] = o; flashT[idx] = now;
  }
  const seen = new Set();
  for (const p of m.p) {
    const slot = p[0], x = p[1], y = p[2], dir = p[3], al = !!p[4];
    seen.add(slot);
    let e = ents.get(slot);
    if (!e) {
      e = { fx: x, fy: y, tx: x, ty: y, t0: now, dir, alive: al, trail: [], spawnT: now };
      ents.set(slot, e);
    } else {
      const cur = posOf(e, now);
      if (Math.abs(x - e.tx) + Math.abs(y - e.ty) > 3 || (!e.alive && al)) { e.fx = x; e.fy = y; }
      else { e.fx = cur.x; e.fy = cur.y; }
      e.tx = x; e.ty = y; e.t0 = now;
      if (!e.alive && al) { e.spawnT = now; if (slot === me) onMySpawn(); }
      e.alive = al; e.dir = dir;
    }
    e.trail = m.tr[slot] || [];
  }
  for (const k of [...ents.keys()]) if (!seen.has(k)) ents.delete(k);
  if (m.r) setRoster(m.r);
  for (const ev of m.ev) onEvent(ev, now);
  const e = ents.get(me);
  if (e && e.alive) {
    const pc = (counts[me] / (W * H)) * 100;
    if (pc > myPeak) myPeak = pc;
  }
}

function onMySpawn() {
  myPeak = 0; myKillsThisLife = 0;
  $('#death').classList.add('hidden');
  Sfx.respawn();
  $('#hint').classList.remove('hidden');
  setTimeout(() => $('#hint').classList.add('hidden'), 3500);
}

function burst(x, y, slot, n, speed) {
  const c = rgbOf(slot);
  for (let i = 0; i < n && particles.length < 500; i++) {
    const a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random()) * speed;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 0.9 + Math.random() * 1.2, size: 0.12 + Math.random() * 0.2, c });
  }
}

function onEvent(ev, now) {
  if (ev.k === 'death') {
    burst(ev.x + 0.5, ev.y + 0.5, ev.s, 36, 6);
    burst(ev.x + 0.5, ev.y + 0.5, ev.s, 14, 2.5);
    if (ev.by) addFeed(feedName(ev.by) + ' eliminated ' + feedName(ev.s));
    else addFeed(feedName(ev.s) + (ev.why === 'wall' ? ' hit the wall' : ev.why === 'self' ? ' cut their own trail' : ' crashed'));
    if (ev.s === me) {
      shake = 16; buzz([40, 30, 80]); Sfx.death();
      const reasons = {
        wall: 'You hit the wall', self: 'You ran into your own trail', head: 'Head-on crash',
      };
      $('#deathwhy').textContent = ev.by ? nameOf(ev.by) + ' cut your trail' : (reasons[ev.why] || 'Eliminated');
      $('#dpeak').textContent = myPeak.toFixed(1) + '%';
      $('#dkills').textContent = String(myKillsThisLife);
      deathShownAt = performance.now() + 650;
      setTimeout(() => {
        const e = ents.get(me);
        if (phase === 'play' && e && !e.alive) {
          $('#death').classList.remove('hidden');
          const b = $('#respawn'); b.disabled = true;
          setTimeout(() => { b.disabled = false; }, 600);
        }
      }, 650);
    } else {
      Sfx.otherDeath();
      if (ev.by === me) {
        myKillsThisLife++; Sfx.kill(); buzz(30);
        floaters.push({ x: ev.x + 0.5, y: ev.y - 0.5, text: 'ELIMINATED ' + nameOf(ev.s).toUpperCase(), t: 0, c: '#ffffff', big: false });
      }
    }
  } else if (ev.k === 'cap') {
    if (ev.g > 0) {
      const spark = ev.s === me ? 22 : 6;
      burst(ev.x + 0.5, ev.y + 0.5, ev.s, spark, 4);
    }
    if (ev.s === me && ev.g > 0) {
      const pc = (ev.g / (W * H)) * 100;
      floaters.push({ x: ev.x + 0.5, y: ev.y + 0.5, text: '+' + pc.toFixed(1) + '%', t: 0, c: lighten(me, 0.5, 1), big: true });
      Sfx.capture(ev.g / 10); buzz(18); shake = Math.max(shake, 5);
    }
  }
}

function onRound(m) {
  grid = decodeGrid(m.grid); flashT = new Float64Array(W * H); recount();
  setRoster(m.roster);
  ents.clear(); particles.length = 0; floaters.length = 0;
  phase = 'play'; leftMs = m.left; leftAt = performance.now();
  myPeak = 0; myKillsThisLife = 0;
  $('#results').classList.add('hidden');
  $('#death').classList.add('hidden');
  Sfx.respawn();
  toast('Round ' + m.no + ' - go!', 1800);
  $('#hint').classList.remove('hidden');
  setTimeout(() => $('#hint').classList.add('hidden'), 3500);
}

let resTimer = 0;
function onResults(m) {
  phase = 'results';
  $('#death').classList.add('hidden');
  showResults(m, m.nextIn);
}
function showResults(m, nextIn) {
  const list = m.standings;
  const ol = $('#reslist');
  ol.innerHTML = '';
  let myRank = 0;
  list.slice(0, 8).forEach((r, i) => {
    if (r.s === me) myRank = i + 1;
    const c = rgbs[((r.c % rgbs.length) + rgbs.length) % rgbs.length];
    const li = document.createElement('li');
    if (r.s === me) li.className = 'me';
    if (r.win) li.className += ' win';
    li.style.animationDelay = (i * 0.07) + 's';
    li.innerHTML = '<span class="rk">' + (i + 1) + '</span><span class="dot" style="background:rgb(' + c + ');color:rgb(' + c + ')"></span><span class="nm">' + esc(r.n) + (r.win ? ' &#9733;' : '') + '</span><span class="sc">' + r.pc.toFixed(1) + '%</span><span class="kl">' + r.k + ' K</span>';
    ol.appendChild(li);
  });
  if (!myRank) { const idx = list.findIndex((r) => r.s === me); myRank = idx + 1; }
  const won = list[0] && list[0].s === me && list[0].pc > 0;
  const title = $('#restitle');
  title.textContent = won ? 'YOU WIN!' : 'ROUND OVER';
  title.className = 'big ' + (won ? 'good' : '');
  $('#resme').textContent = myRank ? 'You placed #' + myRank + ' of ' + list.length : '';
  $('#results').classList.remove('hidden');
  if (won) { Sfx.win(); buzz([50, 40, 50, 40, 120]); confetti(); } else Sfx.lose();
  const end = performance.now() + nextIn;
  clearInterval(resTimer);
  const tick = () => { $('#resnext').textContent = String(Math.max(0, Math.ceil((end - performance.now()) / 1000))); };
  tick(); resTimer = setInterval(tick, 250);
}
function confetti() {
  const e = ents.get(me);
  const px = e ? e.tx : W / 2, py = e ? e.ty : H / 2;
  for (let i = 0; i < 90; i++) burst(px + 0.5, py + 0.5, ((i * 5) % 16) + 1, 1, 9);
}

// ---------------------------------------------------------------- controls
function sendDir(d) {
  if (phase !== 'play' || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ t: 'dir', d }));
  $('#hint').classList.add('hidden');
  Sfx.turn();
}
let swipe = null;
cv.addEventListener('pointerdown', (e) => {
  Sfx.ensure();
  swipe = { x: e.clientX, y: e.clientY };
  try { cv.setPointerCapture(e.pointerId); } catch (x) {}
});
cv.addEventListener('pointermove', (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= 20) {
    sendDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    swipe.x = e.clientX; swipe.y = e.clientY;
  }
});
const endSwipe = () => { swipe = null; };
cv.addEventListener('pointerup', endSwipe);
cv.addEventListener('pointercancel', endSwipe);
window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  const map = { arrowup: 0, w: 0, arrowright: 1, d: 1, arrowdown: 2, s: 2, arrowleft: 3, a: 3 };
  if (k in map) { e.preventDefault(); Sfx.ensure(); sendDir(map[k]); }
  else if ((k === ' ' || k === 'enter') && !$('#death').classList.contains('hidden')) respawn();
});
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

function respawn() {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'respawn' }));
}
$('#respawn').addEventListener('click', () => { Sfx.click(); respawn(); });

$('#invite').addEventListener('click', async () => {
  Sfx.click();
  const url = location.origin + '/?r=' + room;
  try {
    if (navigator.share) { await navigator.share({ title: 'Neon Turf', text: 'Join my Neon Turf room (' + room + ')', url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); }
  catch (e) { toast(url, 4000); }
});
function syncMuteIcon() {
  $('#snd-on').classList.toggle('hidden', Sfx.muted);
  $('#snd-off').classList.toggle('hidden', !Sfx.muted);
}
$('#mute').addEventListener('click', () => { Sfx.ensure(); Sfx.setMuted(!Sfx.muted); syncMuteIcon(); Sfx.click(); });
$('#leave').addEventListener('click', () => { leaving = true; try { ws.close(); } catch (e) {} location.href = '/'; });
syncMuteIcon();

// ---------------------------------------------------------------- menu
const params = new URLSearchParams(location.search);
const urlRoom = (params.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const nameInput = $('#name');
nameInput.value = name;
function readName() {
  name = nameInput.value.trim().slice(0, 14);
  if (!name) name = 'Player' + (100 + Math.floor(Math.random() * 900));
  try { localStorage.setItem('nt_name', name); } catch (e) {}
}
function start(roomCode) {
  Sfx.ensure(); Sfx.click();
  readName();
  $('#menuerr').textContent = '';
  $('#play').disabled = true;
  connect(roomCode);
}
if (urlRoom) {
  $('#joinchip').classList.remove('hidden');
  $('#joincode').textContent = urlRoom;
  $('#play').textContent = 'JOIN ROOM';
  $('#codebox').classList.add('hidden');
  $('#newroom').classList.remove('hidden');
  $('#play').addEventListener('click', () => start(urlRoom));
  $('#newroom').addEventListener('click', () => { history.replaceState(null, '', '/'); start(''); });
} else {
  $('#play').addEventListener('click', () => start(''));
}
$('#joinbtn').addEventListener('click', () => {
  const c = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 3) { $('#menuerr').textContent = 'Enter the room code your friend shared'; return; }
  start(c);
});
$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinbtn').click(); });
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#play').click(); });

// ---------------------------------------------------------------- HUD updates
let lastHud = 0;
function updateHud(now) {
  if (now - lastHud < 200) return;
  lastHud = now;
  if (!inGame) return;
  const total = W * H;
  const myPct = (counts[me] / total) * 100;
  $('#pct').innerHTML = myPct.toFixed(1) + '<small>%</small>';
  const bar = $('#bar i');
  bar.style.width = Math.min(100, myPct * 2.2) + '%';
  const c = rgbOf(me); bar.style.background = 'rgb(' + c + ')'; bar.style.color = 'rgb(' + c + ')';
  const left = leftMs - (now - leftAt);
  const tm = $('#timer');
  tm.textContent = phase === 'play' ? fmtTime(left) : '--';
  tm.classList.toggle('low', phase === 'play' && left < 15000);

  const rows = [...roster.values()].map((r) => ({ r, cnt: counts[r.s] || 0 })).sort((a, b) => b.cnt - a.cnt);
  const top = rows.slice(0, 5);
  if (!top.find((x) => x.r.s === me)) { const mine = rows.find((x) => x.r.s === me); if (mine) { top.pop(); top.push(mine); } }
  const lb = $('#lb');
  lb.innerHTML = '';
  for (const x of top) {
    const cc = rgbOf(x.r.s);
    const d = document.createElement('div');
    d.className = 'row' + (x.r.s === me ? ' me' : '');
    d.innerHTML = '<i style="background:rgb(' + cc + ');color:rgb(' + cc + ')"></i><span>' + esc(x.r.n) + (x.r.w ? '<em>&#9733;' + x.r.w + '</em>' : '') + '</span><b>' + ((x.cnt / total) * 100).toFixed(1) + '</b>';
    lb.appendChild(d);
  }
}

// ---------------------------------------------------------------- minimap
const mmCanvas = document.createElement('canvas');
let mmCtx = null, mmImg = null, lastMini = 0;
function drawMini(now) {
  if (now - lastMini < 200 || !inGame) return;
  lastMini = now;
  if (!mmCtx || mmCanvas.width !== W) {
    mmCanvas.width = W; mmCanvas.height = H;
    mmCtx = mmCanvas.getContext('2d'); mmImg = mmCtx.createImageData(W, H);
  }
  const d = mmImg.data;
  for (let i = 0; i < W * H; i++) {
    const o = grid[i];
    let r = 14, g = 20, b = 40;
    if (o) { const c = rgbOf(o); r = c[0] * 0.9; g = c[1] * 0.9; b = c[2] * 0.9; }
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
  }
  mmCtx.putImageData(mmImg, 0, 0);
  mctx.imageSmoothingEnabled = false;
  mctx.clearRect(0, 0, mini.width, mini.height);
  mctx.drawImage(mmCanvas, 0, 0, mini.width, mini.height);
  const k = mini.width / W;
  for (const [slot, e] of ents) {
    if (!e.alive) continue;
    mctx.fillStyle = slot === me ? '#fff' : 'rgba(255,255,255,0.55)';
    const r = slot === me ? 3.2 : 2;
    mctx.beginPath(); mctx.arc((e.tx + 0.5) * k, (e.ty + 0.5) * k, r, 0, 7); mctx.fill();
  }
}

// ---------------------------------------------------------------- render
let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  if (inGame) drawWorld(t, dt); else drawAttract(t);
  updateHud(t);
  drawMini(t);
  requestAnimationFrame(frame);
}

function drawAttract(t) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#070a14';
  ctx.fillRect(0, 0, vw, vh);
  const s = 44, off = (t / 40) % s;
  ctx.strokeStyle = 'rgba(110,140,255,0.07)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -off; x < vw; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x, vh); }
  for (let y = -off; y < vh; y += s) { ctx.moveTo(0, y); ctx.lineTo(vw, y); }
  ctx.stroke();
  const cols = ['0,229,255', '255,61,129', '182,255,59', '165,107,255'];
  for (let i = 0; i < 4; i++) {
    const x = vw * (0.5 + 0.38 * Math.sin(t / 2600 + i * 1.7));
    const y = vh * (0.5 + 0.34 * Math.cos(t / 3100 + i * 2.3));
    const r = Math.max(vw, vh) * 0.42;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(' + cols[i] + ',0.20)'); g.addColorStop(1, 'rgba(' + cols[i] + ',0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
  }
}

function drawWorld(now, dt) {
  const s = clamp(Math.min(vw, vh) / 15, 20, 40);
  const mine = ents.get(me);
  if (mine) {
    const p = posOf(mine, now);
    const k = 1 - Math.exp(-dt * 9);
    cam.x = lerp(cam.x, p.x + 0.5, k); cam.y = lerp(cam.y, p.y + 0.5, k);
  }
  const vcw = vw / s, vch = vh / s;
  const cx = vcw >= W + 4 ? W / 2 : clamp(cam.x, vcw / 2 - 3, W - vcw / 2 + 3);
  const cy = vch >= H + 4 ? H / 2 : clamp(cam.y, vch / 2 - 3, H - vch / 2 + 3);
  shake *= Math.exp(-dt * 9);
  const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
  const ox = vw / 2 - cx * s + sx, oy = vh / 2 - cy * s + sy;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#04060d';
  ctx.fillRect(0, 0, vw, vh);
  ctx.translate(ox, oy);

  // arena floor
  const fg = ctx.createLinearGradient(0, 0, 0, H * s);
  fg.addColorStop(0, '#0e1530'); fg.addColorStop(1, '#0a0f24');
  ctx.fillStyle = fg;
  ctx.fillRect(0, 0, W * s, H * s);

  const x0 = Math.max(0, Math.floor(-ox / s)), x1 = Math.min(W - 1, Math.ceil((vw - ox) / s));
  const y0 = Math.max(0, Math.floor(-oy / s)), y1 = Math.min(H - 1, Math.ceil((vh - oy) / s));

  // territory
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x, o = grid[idx];
      if (!o) continue;
      ctx.fillStyle = rgba(o, 0.55);
      ctx.fillRect(x * s, y * s, s + 0.6, s + 0.6);
      const ft = now - flashT[idx];
      if (ft < 520 && flashT[idx] > 0) {
        ctx.fillStyle = 'rgba(255,255,255,' + ((1 - ft / 520) * 0.6).toFixed(3) + ')';
        ctx.fillRect(x * s, y * s, s + 0.6, s + 0.6);
      }
    }
  }
  // grid lines
  ctx.strokeStyle = 'rgba(130,160,255,0.07)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = x0; x <= x1 + 1; x++) { ctx.moveTo(x * s, y0 * s); ctx.lineTo(x * s, (y1 + 1) * s); }
  for (let y = y0; y <= y1 + 1; y++) { ctx.moveTo(x0 * s, y * s); ctx.lineTo((x1 + 1) * s, y * s); }
  ctx.stroke();
  // territory edges (bright outline where owner changes)
  ctx.lineWidth = Math.max(2, s * 0.09); ctx.lineCap = 'round';
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const o = grid[y * W + x];
      if (!o) continue;
      let any = false;
      const edge = (cond, ax, ay, bx, by) => {
        if (!cond) return;
        if (!any) { ctx.strokeStyle = lighten(o, 0.45, 0.95); any = true; ctx.beginPath(); }
        ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      };
      const X = x * s, Y = y * s;
      edge(y === 0 || grid[(y - 1) * W + x] !== o, X, Y, X + s, Y);
      edge(y === H - 1 || grid[(y + 1) * W + x] !== o, X, Y + s, X + s, Y + s);
      edge(x === 0 || grid[y * W + x - 1] !== o, X, Y, X, Y + s);
      edge(x === W - 1 || grid[y * W + x + 1] !== o, X + s, Y, X + s, Y + s);
      if (any) ctx.stroke();
    }
  }
  // arena border glow
  ctx.save();
  ctx.strokeStyle = 'rgba(0,229,255,0.75)'; ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(0,229,255,0.9)'; ctx.shadowBlur = 16;
  ctx.strokeRect(0, 0, W * s, H * s);
  ctx.restore();

  // trails
  for (const [slot, e] of ents) {
    if (!e.alive || !e.trail.length) continue;
    const head = posOf(e, now);
    ctx.fillStyle = rgba(slot, 0.38);
    for (const idx of e.trail) {
      const x = idx % W, y = (idx / W) | 0;
      if (x < x0 - 1 || x > x1 + 1 || y < y0 - 1 || y > y1 + 1) continue;
      ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    let first = true;
    for (const idx of e.trail) {
      const px = ((idx % W) + 0.5) * s, py = (((idx / W) | 0) + 0.5) * s;
      if (first) { ctx.moveTo(px, py); first = false; } else ctx.lineTo(px, py);
    }
    ctx.lineTo((head.x + 0.5) * s, (head.y + 0.5) * s);
    ctx.strokeStyle = rgba(slot, 0.28); ctx.lineWidth = s * 0.78; ctx.stroke();
    ctx.strokeStyle = lighten(slot, 0.25, 0.95); ctx.lineWidth = s * 0.34; ctx.stroke();
    // sparks at the head
    if (Math.random() < 0.6 && particles.length < 500) {
      particles.push({ x: head.x + 0.5, y: head.y + 0.5, vx: (Math.random() - 0.5) * 1.5, vy: (Math.random() - 0.5) * 1.5, life: 1, decay: 2.4, size: 0.1, c: rgbOf(slot) });
    }
  }

  // particles (additive)
  ctx.globalCompositeOperation = 'lighter';
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt * p.decay;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.97;
    ctx.fillStyle = 'rgba(' + p.c[0] + ',' + p.c[1] + ',' + p.c[2] + ',' + (p.life * 0.9).toFixed(3) + ')';
    const r = p.size * s * (0.4 + p.life * 0.6);
    ctx.fillRect(p.x * s - r, p.y * s - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';

  // heads
  for (const [slot, e] of ents) {
    if (!e.alive) continue;
    const pos = posOf(e, now);
    const hx = (pos.x + 0.5) * s, hy = (pos.y + 0.5) * s;
    const age = (now - e.spawnT) / 1000;
    let scale = 1;
    if (age < 0.35) { const a = age / 0.35; scale = 1 + 2.2 * Math.pow(a - 1, 3) + 1.2 * Math.pow(a - 1, 2); }
    const r = s * 0.46 * Math.max(0.05, scale);
    const g = ctx.createRadialGradient(hx, hy, r * 0.4, hx, hy, r * 3);
    g.addColorStop(0, rgba(slot, 0.55)); g.addColorStop(1, rgba(slot, 0));
    ctx.fillStyle = g; ctx.fillRect(hx - r * 3, hy - r * 3, r * 6, r * 6);
    ctx.fillStyle = lighten(slot, 0.15, 1);
    ctx.beginPath(); ctx.arc(hx, hy, r, 0, 7); ctx.fill();
    ctx.strokeStyle = lighten(slot, 0.75, 0.95); ctx.lineWidth = Math.max(2, s * 0.08); ctx.stroke();
    // eyes look in the direction of travel
    const dx = DX[e.dir], dy = DY[e.dir];
    const px = -dy, py = dx;
    for (const side of [-1, 1]) {
      const ex = hx + dx * r * 0.28 + px * side * r * 0.42, ey = hy + dy * r * 0.28 + py * side * r * 0.42;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex, ey, r * 0.28, 0, 7); ctx.fill();
      ctx.fillStyle = '#071018'; ctx.beginPath(); ctx.arc(ex + dx * r * 0.1, ey + dy * r * 0.1, r * 0.14, 0, 7); ctx.fill();
    }
    if (slot === me && age < 2.6) {
      const pr = r * (1.7 + 0.35 * Math.sin(now / 130));
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.9 * (1 - age / 2.6)).toFixed(3) + ')'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(hx, hy, pr, 0, 7); ctx.stroke();
    }
    // name tag
    const ro = roster.get(slot);
    if (ro) {
      ctx.font = '800 ' + Math.round(s * 0.46) + 'px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(4,6,13,0.85)'; ctx.lineJoin = 'round';
      const label = slot === me ? ro.n + ' (you)' : ro.n;
      ctx.strokeText(label, hx, hy - r - s * 0.25);
      ctx.fillStyle = slot === me ? '#fff' : 'rgba(235,240,255,0.92)';
      ctx.fillText(label, hx, hy - r - s * 0.25);
    }
  }

  // floating text
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.t += dt;
    if (f.t > 1.4) { floaters.splice(i, 1); continue; }
    const a = f.t < 1 ? 1 : 1 - (f.t - 1) / 0.4;
    const pop = f.t < 0.15 ? 0.6 + (f.t / 0.15) * 0.6 : 1.2 - Math.min(0.2, (f.t - 0.15) * 0.4);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.translate(f.x * s, (f.y - f.t * 1.2) * s);
    ctx.scale(pop, pop);
    ctx.font = '900 ' + Math.round(s * (f.big ? 1.1 : 0.55)) + 'px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(4,6,13,0.9)'; ctx.strokeText(f.text, 0, 0);
    ctx.fillStyle = f.c; ctx.fillText(f.text, 0, 0);
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

requestAnimationFrame(frame);
})();
