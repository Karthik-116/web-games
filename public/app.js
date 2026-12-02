(() => {
'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ icons (original artwork)
const ICON = {
  reform: '<svg viewBox="0 0 48 48" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16 L24 6 L42 16 Z" fill="rgba(255,255,255,.25)"/><path d="M11 20v16M19 20v16M29 20v16M37 20v16"/><path d="M6 40h36"/></svg>',
  corrupt: '<svg viewBox="0 0 48 48" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="24" cy="12" rx="13" ry="5" fill="rgba(255,255,255,.25)"/><path d="M11 12v8c0 2.8 5.8 5 13 5s13-2.2 13-5v-8"/><path d="M11 20v8c0 2.8 5.8 5 13 5s13-2.2 13-5v-8"/><path d="M11 28v8c0 2.8 5.8 5 13 5s13-2.2 13-5v-8"/></svg>',
  peek: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  investigate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>',
  special: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-6h4v6"/></svg>',
  execute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/></svg>',
  win: '<svg viewBox="0 0 24 24" fill="none" stroke="#e9c46a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/></svg>',
  council: '<svg viewBox="0 0 64 64" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"><path d="M32 4 L56 13 V31 C56 46 45 56 32 60 C19 56 8 46 8 31 V13 Z" fill="rgba(255,255,255,.18)"/><path d="M21 32l8 8 15-16" stroke-linecap="round"/></svg>',
  agent: '<svg viewBox="0 0 64 64" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"><path d="M6 24c8-6 18-6 26 0 8-6 18-6 26 0-2 14-10 20-18 18-4-1-6-4-8-8-2 4-4 7-8 8C16 44 8 38 6 24z" fill="rgba(255,255,255,.18)"/><circle cx="20" cy="30" r="3.5" fill="#fff"/><circle cx="44" cy="30" r="3.5" fill="#fff"/></svg>',
  kingpin: '<svg viewBox="0 0 64 64" fill="none" stroke="#f8df9b" stroke-width="3.5" stroke-linejoin="round"><path d="M8 22l12 10 12-18 12 18 12-10-5 28H13z" fill="rgba(248,223,155,.25)"/><path d="M13 56h38" stroke-linecap="round"/></svg>',
};
const POWER_LABEL = { peek: 'Peek', investigate: 'Investigate', special: 'Pick Mayor', execute: 'Eliminate' };
const ROLE_NAME = { council: 'COUNCIL', agent: 'AGENT', kingpin: 'KINGPIN' };
const AV_COLORS = ['#e9c46a', '#7cb1ff', '#ff9aa4', '#8ee3b0', '#c9a7ff', '#ffb57a', '#7fe0e6', '#f4e285', '#ffa8d9', '#b0c4ff', '#d6f08a', '#ffc2a8'];

// ------------------------------------------------------------------ sound + haptics
const Sfx = (() => {
  let ac = null, out = null, muted = false;
  try { muted = localStorage.getItem('sc_mute') === '1'; } catch (e) {}
  const ensure = () => {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0.5; out.connect(ac.destination); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume();
  };
  const tone = (f, d, type, v, slide, delay) => {
    if (!ac || muted) return;
    const t = ac.currentTime + (delay || 0), o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v || 0.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
  };
  const thud = (v, delay) => {
    if (!ac || muted) return;
    const t = ac.currentTime + (delay || 0), len = Math.floor(ac.sampleRate * 0.25), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const s = ac.createBufferSource(); s.buffer = buf; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
    const g = ac.createGain(); g.gain.value = v || 0.6; s.connect(f); f.connect(g); g.connect(out); s.start(t);
    tone(70, 0.25, 'sine', 0.35, -30, delay);
  };
  const chord = (notes, d, type, v, gap) => notes.forEach((n, i) => tone(n, d, type, v, 0, i * (gap || 0)));
  return {
    ensure, get muted() { return muted; },
    setMuted(m) { muted = m; try { localStorage.setItem('sc_mute', m ? '1' : '0'); } catch (e) {} },
    tap() { tone(660, 0.06, 'triangle', 0.08, 200); },
    turn() { chord([523, 659], 0.25, 'sine', 0.08, 0.08); },
    vote() { tone(420, 0.08, 'square', 0.06, -120); thud(0.25); },
    stamp() { thud(0.5); },
    pass() { chord([392, 494, 587], 0.4, 'triangle', 0.12, 0.07); },
    fail() { chord([330, 277], 0.45, 'triangle', 0.12, 0.12); },
    blue() { thud(0.7); chord([523, 659, 784], 0.6, 'triangle', 0.13, 0.08); },
    red() { thud(0.7); chord([233, 277, 330], 0.7, 'sawtooth', 0.07, 0.1); },
    power() { tone(180, 0.6, 'sawtooth', 0.08, 300); },
    death() { thud(0.9); tone(300, 0.9, 'sawtooth', 0.1, -250); },
    win() { chord([523, 659, 784, 1047], 0.6, 'triangle', 0.15, 0.12); },
    lose() { chord([392, 330, 262], 0.7, 'triangle', 0.12, 0.18); },
    reveal() { chord([294, 440, 587], 0.9, 'sine', 0.1, 0.05); },
  };
})();
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

// ------------------------------------------------------------------ confetti
const fx = $('#fx'), fxc = fx.getContext('2d');
let bits = [], fxRun = false;
function confetti(colors) {
  fx.width = innerWidth * devicePixelRatio; fx.height = innerHeight * devicePixelRatio;
  for (let i = 0; i < 160; i++) bits.push({ x: innerWidth / 2 + (Math.random() - .5) * 80, y: innerHeight * .35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6.28, vr: (Math.random() - .5) * .4, s: 5 + Math.random() * 6, c: colors[i % colors.length], life: 1 });
  if (!fxRun) { fxRun = true; requestAnimationFrame(fxLoop); }
}
function fxLoop() {
  fxc.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  fxc.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i]; b.vy += .35; b.vx *= .99; b.x += b.vx; b.y += b.vy; b.r += b.vr; b.life -= .006;
    if (b.y > innerHeight + 20 || b.life <= 0) { bits.splice(i, 1); continue; }
    fxc.save(); fxc.translate(b.x, b.y); fxc.rotate(b.r); fxc.globalAlpha = Math.min(1, b.life * 2); fxc.fillStyle = b.c; fxc.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); fxc.restore();
  }
  if (bits.length) requestAnimationFrame(fxLoop); else { fxRun = false; fxc.clearRect(0, 0, innerWidth, innerHeight); }
}

// ------------------------------------------------------------------ helpers
let toastT = 0;
function toast(m, ms) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2200); }
const show = (el, on) => el.classList.toggle('hidden', !on);
function avatar(p) {
  const c = AV_COLORS[(p.id - 1) % AV_COLORS.length];
  return '<div class="av" style="background:' + c + '">' + esc((p.n || '?').charAt(0).toUpperCase()) + '</div>';
}

// ------------------------------------------------------------------ connection
let ws = null, S = null, P = null, room = '', token = '', leaving = false, retries = 0, everJoined = false;
let myName = '';
try { myName = localStorage.getItem('sc_name') || ''; } catch (e) {}
const tokKey = (c) => 'sc_tok_' + c;

function connect(code, create) {
  leaving = false;
  try { ws && ws.close(); } catch (e) {}
  const sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws = sock;
  sock.onopen = () => {
    retries = 0; show($('#conn'), false);
    let tok = '';
    try { tok = code ? localStorage.getItem(tokKey(code)) || '' : ''; } catch (e) {}
    sock.send(JSON.stringify({ t: 'join', room: code || '', name: myName, token: tok, create: !!create }));
  };
  sock.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } onMsg(m); };
  sock.onclose = () => {
    if (leaving || sock !== ws) return;
    if (everJoined && room) {
      show($('#conn'), true); retries++;
      setTimeout(() => { if (!leaving) connect(room); }, Math.min(5000, 600 * retries));
    } else { $('#menuerr').textContent = "Can't reach the server. Try again in a moment."; enableMenu(); }
  };
}
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && everJoined && room && (!ws || ws.readyState > 1)) connect(room);
});

function onMsg(m) {
  if (m.t === 'joined') {
    room = m.room; token = m.token; everJoined = true;
    try { localStorage.setItem(tokKey(room), token); } catch (e) {}
    try { history.replaceState(null, '', '/?r=' + room); } catch (e) {}
    return;
  }
  if (m.t === 'error') { $('#menuerr').textContent = m.msg; enableMenu(); leaving = true; try { ws.close(); } catch (e) {} showScreen('menu'); return; }
  if (m.t === 'kicked') { leaving = true; try { ws.close(); localStorage.removeItem(tokKey(room)); } catch (e) {} toast('You were removed from the room'); setTimeout(() => (location.href = '/'), 1200); return; }
  if (m.t === 'state') { P = S; S = m; render(); }
}

// ------------------------------------------------------------------ menu
const params = new URLSearchParams(location.search);
const urlRoom = (params.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
$('#name').value = myName;
function readName() {
  myName = $('#name').value.trim().slice(0, 14) || 'Player' + (10 + Math.floor(Math.random() * 90));
  try { localStorage.setItem('sc_name', myName); } catch (e) {}
}
function enableMenu() { $('#create').disabled = false; $('#joinbtn').disabled = false; }
function go(code, create) {
  Sfx.ensure(); Sfx.tap(); readName();
  $('#menuerr').textContent = ''; $('#create').disabled = true; $('#joinbtn').disabled = true;
  connect(code, create);
}
if (urlRoom) {
  show($('#joinchip'), true); $('#joincode').textContent = urlRoom;
  $('#create').textContent = 'JOIN ROOM'; show($('#codebox'), false); show($('#newroom'), true);
  $('#create').onclick = () => go(urlRoom, false);
  $('#newroom').onclick = () => { history.replaceState(null, '', '/'); go('', true); };
  let hasTok = false; try { hasTok = !!localStorage.getItem(tokKey(urlRoom)); } catch (e) {}
  if (hasTok && myName) go(urlRoom, false);
} else {
  $('#create').onclick = () => go('', true);
}
$('#joinbtn').onclick = () => {
  const c = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 3) { $('#menuerr').textContent = 'Enter the room code your friend shared'; return; }
  go(c, false);
};
$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#joinbtn').click(); });
$('#name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#create').click(); });

// ------------------------------------------------------------------ static controls
const openHow = () => { Sfx.tap(); show($('#how'), true); };
$('#howbtn').onclick = openHow; $('#lhow').onclick = openHow;
$('#howclose').onclick = () => show($('#how'), false);
async function share() {
  Sfx.tap();
  const url = location.origin + '/?r=' + room;
  try { if (navigator.share) { await navigator.share({ title: 'Shadow Council', text: 'Join my Shadow Council room ' + room, url }); return; } }
  catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); } catch (e) { toast(url, 4000); }
}
$('#share').onclick = share; $('#gcode').onclick = share;
$('#addbot').onclick = () => { Sfx.tap(); send({ t: 'addBot' }); };
$('#start').onclick = () => { Sfx.tap(); send({ t: 'start' }); };
$('#again').onclick = () => { Sfx.tap(); send({ t: 'again' }); };
$('#lleave').onclick = () => { leaving = true; send({ t: 'leave' }); try { localStorage.removeItem(tokKey(room)); } catch (e) {} setTimeout(() => (location.href = '/'), 150); };
function syncSound() {
  $('#soundbtn').innerHTML = Sfx.muted
    ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/></svg>'
    : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>';
}
$('#soundbtn').onclick = () => { Sfx.ensure(); Sfx.setMuted(!Sfx.muted); syncSound(); Sfx.tap(); };
syncSound();

// drawer
let drawerTab = 'log', seenChat = 0;
function openDrawer(tab) {
  Sfx.tap(); drawerTab = tab; show($('#drawer'), true);
  document.querySelectorAll('.tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  show($('#logview'), tab === 'log'); show($('#chatview'), tab === 'chat');
  renderDrawer();
  if (tab === 'chat') setTimeout(() => $('#chatin').focus(), 50);
}
$('#logbtn').onclick = () => openDrawer('log');
$('#chatbtn').onclick = () => openDrawer('chat');
$('#overlog').onclick = () => openDrawer('log');
document.querySelectorAll('.tabs [data-tab]').forEach((b) => (b.onclick = () => openDrawer(b.dataset.tab)));
$('#drawerclose').onclick = () => show($('#drawer'), false);
$('#drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer') show($('#drawer'), false); });
$('#chatform').onsubmit = (e) => { e.preventDefault(); const v = $('#chatin').value.trim(); if (!v) return; send({ t: 'chat', text: v }); $('#chatin').value = ''; };

// role button: hold to reveal
const rb = $('#rolebtn');
const rbShow = (on) => { if (!S || !S.role) return; rb.classList.toggle('show', on); if (on) { Sfx.tap(); buzz(10); } };
rb.addEventListener('pointerdown', (e) => { e.preventDefault(); rbShow(true); });
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => rb.addEventListener(ev, () => rbShow(false)));

// role reveal
$('#rvcard').onclick = () => {
  const c = $('#rvcard');
  if (c.classList.contains('flip')) return;
  Sfx.ensure(); Sfx.reveal(); buzz([20, 40, 20]);
  c.classList.add('flip');
  setTimeout(() => { $('#rvready').disabled = false; }, 700);
};
$('#rvready').onclick = () => { Sfx.tap(); send({ t: 'ready' }); };

// ------------------------------------------------------------------ rendering
let sel = null, handSel = null, lastSheetKey = '', lastAnnounced = -1;
function showScreen(name) {
  for (const id of ['menu', 'lobby', 'game']) show($('#' + id), id === name);
}
function me() { return S && S.players.find((x) => x.id === S.you); }
function pn(id) { const p = S.players.find((x) => x.id === id); return p ? esc(p.n) : '?'; }

function render() {
  if (!S) return;
  if (S.phase === 'lobby') { showScreen('lobby'); hideGameOverlays(); renderLobby(); }
  else { showScreen('game'); renderGame(); }
  renderDrawer();
  P = S;
}
function hideGameOverlays() { for (const id of ['reveal', 'sheet', 'over']) show($('#' + id), false); $('#rvcard').classList.remove('flip'); lastAnnounced = -1; }

function renderLobby() {
  $('#lcode').textContent = S.code;
  $('#lcount').textContent = S.players.length + '/' + S.max;
  const host = S.hostId === S.you;
  $('#lplayers').innerHTML = S.players.map((p, i) =>
    '<li class="' + (p.on ? '' : 'off') + '" style="animation-delay:' + (i * 0.04) + 's">' + avatar(p) +
    '<span class="nm">' + esc(p.n) + (p.id === S.you ? ' <span style="color:var(--dim);font-weight:500">(you)</span>' : '') + '</span>' +
    (p.id === S.hostId ? '<span class="tagx">HOST</span>' : '') + (p.bot ? '<span class="tagx bot">BOT</span>' : '') +
    (host && p.id !== S.you ? '<button class="kick" data-kick="' + p.id + '" aria-label="Remove">&times;</button>' : '') + '</li>'
  ).join('');
  document.querySelectorAll('[data-kick]').forEach((b) => (b.onclick = () => { Sfx.tap(); send({ t: 'kick', id: +b.dataset.kick }); }));
  show($('#hostctl'), host);
  const n = S.players.length, need = S.min - n;
  $('#start').disabled = need > 0;
  $('#addbot').disabled = n >= S.max;
  $('#lnote').innerHTML = need > 0
    ? 'Need <b>' + need + '</b> more player' + (need > 1 ? 's' : '') + ' to start (5-10).' + (host ? ' Invite friends or add bots.' : '')
    : (host ? 'Everyone in? Start the game when your table is ready.' : 'Waiting for the host to start the game&hellip;');
}

function renderGame() {
  const m = me();
  $('#gcode').textContent = S.code;
  $('#ground').textContent = S.round ? 'Round ' + S.round : 'Setup';
  // tracks
  const tb = $('#tblue'), tr = $('#tred');
  const newBlue = P && P.blue != null && S.blue > P.blue, newRed = P && P.red != null && S.red > P.red;
  let hb = '';
  for (let i = 0; i < 5; i++) {
    const f = i < S.blue;
    hb += '<div class="slot ' + (f ? 'filled B' : '') + (i === 4 && !f ? ' win' : '') + (f && newBlue && i === S.blue - 1 ? ' pop' : '') + '">' + (f ? ICON.reform : (i === 4 ? ICON.win + '<span class="pl">Council<br>wins</span>' : '')) + '</div>';
  }
  tb.innerHTML = hb;
  let hr = '';
  for (let i = 0; i < 6; i++) {
    const f = i < S.red, pw = S.powers && S.powers[i + 1];
    let inner = '';
    if (f) inner = ICON.corrupt;
    else if (i === 5) inner = ICON.win + '<span class="pl">Syndicate<br>wins</span>';
    else if (pw) inner = '<span style="color:#ffb3ba;display:contents">' + ICON[pw] + '</span><span class="pl">' + POWER_LABEL[pw] + (i >= 4 ? '<br>+veto' : '') + '</span>';
    else if (i === 2) inner = '<span class="pl" style="color:#ffb3ba">Kingpin<br>danger</span>';
    hr += '<div class="slot ' + (f ? 'filled R' : '') + (i === 5 && !f ? ' win' : '') + (f && newRed && i === S.red - 1 ? ' pop' : '') + '">' + inner + '</div>';
  }
  tr.innerHTML = hr;
  document.querySelectorAll('.gridlock i').forEach((el, i) => el.classList.toggle('on', i < S.tracker));
  $('#deckn').textContent = S.deck; $('#discn').textContent = S.discard;

  // decree announcement
  const total = (S.blue || 0) + (S.red || 0);
  if (P && P.phase !== 'lobby' && P.blue != null && total > (P.blue + P.red) && lastAnnounced !== total) {
    lastAnnounced = total;
    announce(newBlue ? 'B' : 'R');
  } else if (lastAnnounced < 0) lastAnnounced = total;

  // role button
  if (m && S.role) {
    rb.classList.remove('council', 'syndicate'); rb.classList.add(S.team);
    let txt = 'You are ' + (S.role === 'kingpin' ? 'THE KINGPIN' : S.role === 'agent' ? 'a SYNDICATE AGENT' : 'COUNCIL');
    rb.querySelector('.rb-role').textContent = txt;
  }

  renderBanner();
  renderPlayers();
  renderDock();
  renderReveal();
  renderSheet();
  renderOver();

  // feedback on transitions
  if (P && P.phase !== S.phase) onPhaseChange(P, S);
}

function onPhaseChange(a, b) {
  if (b.phase === 'voteResult') { b.voteResult.passed ? Sfx.pass() : Sfx.fail(); buzz(b.voteResult.passed ? 30 : [20, 50, 20]); }
  if (b.phase === 'nominate' && b.mayorId === b.you) { Sfx.turn(); buzz([30, 60, 30]); toast("You're the Mayor. Choose a Deputy."); }
  if (b.phase === 'mayorDiscard' && b.mayorId === b.you) { Sfx.turn(); buzz(30); }
  if (b.phase === 'deputyEnact' && b.deputyId === b.you && a.phase !== 'vetoReply') { Sfx.turn(); buzz(30); }
  if (b.phase === 'power' && b.mayorId === b.you) { Sfx.power(); buzz([40, 40, 40]); }
  if (b.phase === 'vote' && me() && me().alive) { Sfx.tap(); buzz(20); }
  if (a.players && b.players) {
    for (const p of b.players) {
      const old = a.players.find((x) => x.id === p.id);
      if (old && old.alive && !p.alive) { Sfx.death(); buzz([60, 40, 120]); if (p.id === b.you) toast('You have been eliminated. Stay quiet, you can still watch.', 3500); }
    }
  }
  if (b.phase === 'over') {
    const won = b.team === b.winner;
    setTimeout(() => { won ? Sfx.win() : Sfx.lose(); confetti(b.winner === 'council' ? ['#7cb1ff', '#3d8bff', '#e9c46a', '#fff'] : ['#ff7d89', '#ef4757', '#e9c46a', '#fff']); buzz(won ? [50, 40, 50, 40, 150] : [100]); }, 300);
  }
}

function announce(card) {
  const el = $('#announce');
  el.innerHTML = '<div class="acard ' + card + '">' + (card === 'B' ? ICON.reform : ICON.corrupt) + '<span>' + (card === 'B' ? 'REFORM' : 'CORRUPT') + '</span></div>' +
    '<div class="atext">' + (card === 'B' ? 'REFORM PASSED' : 'CORRUPTION SPREADS') + '</div><div class="asub">' + (card === 'B' ? (5 - S.blue) + ' more for the Council' : (6 - S.red) + ' more for the Syndicate') + '</div>';
  show(el, false); void el.offsetWidth; show(el, true);
  card === 'B' ? Sfx.blue() : Sfx.red(); buzz(card === 'B' ? 40 : [40, 30, 80]);
  clearTimeout(announce.t); announce.t = setTimeout(() => show(el, false), 2100);
}

function renderBanner() {
  const b = $('#banner'); b.className = '';
  const M = '<b>' + pn(S.mayorId) + '</b>', D = '<b>' + pn(S.deputyId) + '</b>';
  const iAmMayor = S.mayorId === S.you, iAmDep = S.deputyId === S.you;
  let h = '';
  switch (S.phase) {
    case 'reveal': { const r = S.players.filter((p) => p.ready).length; h = 'Everyone is checking their secret role&hellip; <b>' + r + '/' + S.players.length + '</b> ready'; break; }
    case 'nominate': h = iAmMayor ? '<b>You are the Mayor.</b> Pick a Deputy to share power with.' : 'Mayor ' + M + ' is choosing a Deputy&hellip;'; break;
    case 'vote': h = 'Vote on <b>Mayor</b> ' + M + ' + <b>Deputy</b> ' + D + (S.tracker === 2 ? '<br><span style="color:#ffb3ba">Gridlock warning: another rejection forces a decree.</span>' : ''); break;
    case 'voteResult': b.className = S.voteResult.passed ? 'pass' : 'fail'; h = '<span class="big">' + (S.voteResult.passed ? 'ELECTED' : 'REJECTED') + '</span>' + S.voteResult.yes + ' Aye &middot; ' + S.voteResult.no + ' Nay'; break;
    case 'mayorDiscard': h = iAmMayor ? 'Discard one decree in secret.' : 'Mayor ' + M + ' is reviewing 3 decrees&hellip;'; break;
    case 'deputyEnact': h = iAmDep ? 'Choose a decree to enact.' : 'Deputy ' + D + ' is choosing a decree to enact&hellip;'; break;
    case 'vetoReply': h = 'Deputy ' + D + ' wants to <b>veto</b>. Mayor ' + M + ' decides&hellip;'; break;
    case 'power': h = {
      investigate: 'Mayor ' + M + ' will <b>investigate</b> a player\'s loyalty.',
      special: 'Mayor ' + M + ' will <b>choose the next Mayor</b>.',
      execute: 'Mayor ' + M + ' must <b>eliminate</b> a player.',
    }[S.power] || ''; break;
    case 'powerResult': h = S.power === 'peek' ? 'Mayor ' + M + ' is peeking at the next 3 decrees&hellip;' : 'Mayor ' + M + ' is reading the investigation report&hellip;'; break;
    case 'over': h = '<b>' + (S.winner === 'council' ? 'The Council' : 'The Syndicate') + ' wins.</b> ' + esc(S.reason); break;
  }
  b.innerHTML = h;
}

function pickable() {
  if (!S) return null;
  if (S.phase === 'nominate' && S.mayorId === S.you) return S.eligible || [];
  if (S.phase === 'power' && S.mayorId === S.you) {
    if (S.power === 'investigate') return S.investigable || [];
    return S.players.filter((p) => p.alive && p.id !== S.you).map((p) => p.id);
  }
  return null;
}

function renderPlayers() {
  const picks = pickable();
  if (!picks || (sel != null && !picks.includes(sel))) sel = picks && sel != null && picks.includes(sel) ? sel : null;
  const mates = new Map((S.mates || []).map((x) => [x.id, x.role]));
  const html = S.players.map((p) => {
    const cls = ['pc'];
    if (p.id === S.you) cls.push('me');
    if (!p.alive) cls.push('dead');
    if (picks) cls.push(picks.includes(p.id) ? 'pick' : 'nopick');
    if (sel === p.id) cls.push('sel');
    const badges = [];
    if (p.id === S.you) badges.push('<span class="b you">You</span>');
    if (p.id === S.mayorId && S.phase !== 'over' && S.phase !== 'reveal') badges.push('<span class="b mayor">Mayor</span>');
    if (p.id === S.deputyId && S.phase !== 'nominate' && S.phase !== 'over') badges.push('<span class="b deputy">Deputy</span>');
    if (S.phase === 'nominate' && (p.id === S.lastDeputyId || (p.id === S.lastMayorId && S.players.filter((x) => x.alive).length > 5)) && p.id !== S.mayorId) badges.push('<span class="b limit">Term-limited</span>');
    if (mates.has(p.id)) badges.push(mates.get(p.id) === 'kingpin' ? '<span class="b king">Kingpin</span>' : '<span class="b mate">Syndicate</span>');
    if (p.inv) badges.push('<span class="b inv">Investigated</span>');
    if (S.phase === 'reveal' && p.ready) badges.push('<span class="b inv">Ready</span>');
    let extra = '';
    if (!p.on && !p.bot) extra += '<span class="offdot" title="offline"></span>';
    if (S.phase === 'vote' && S.voted && S.voted.includes(p.id)) extra += '<span class="voted">&#10003;</span>';
    if (S.phase === 'voteResult' && S.votes && p.id in S.votes) extra += '<span class="stamp ' + (S.votes[p.id] ? 'aye' : 'nay') + '" style="animation-delay:' + ((p.id % 7) * 0.06) + 's">' + (S.votes[p.id] ? 'AYE' : 'NAY') + '</span>';
    return '<div class="' + cls.join(' ') + '" data-id="' + p.id + '">' + avatar(p) + '<div class="info"><div class="nm">' + esc(p.n) + '</div><div class="sub">' + badges.join('') + '</div></div>' + extra + '</div>';
  }).join('');
  $('#players').innerHTML = html;
  if (picks) document.querySelectorAll('#players .pc.pick').forEach((el) => (el.onclick = () => { sel = +el.dataset.id; Sfx.tap(); buzz(8); renderPlayers(); renderDock(); }));
}

function renderDock() {
  const d = $('#dock'); const m = me(); let h = '';
  const iAmMayor = S.mayorId === S.you;
  if (!m) { d.innerHTML = ''; return; }
  if (!m.alive && S.phase !== 'over') { d.innerHTML = '<div class="msg">You were eliminated. Watch, but don\'t reveal anything.</div>'; return; }
  switch (S.phase) {
    case 'nominate':
      if (iAmMayor) h = '<div class="msg">' + (sel ? 'Nominate <b>' + pn(sel) + '</b> as your Deputy?' : 'Tap a highlighted player to nominate them.') + '</div><button class="btn gold" id="act" ' + (sel ? '' : 'disabled') + '>NOMINATE</button>';
      break;
    case 'vote':
      if (S.myVote === undefined) h = '<div class="votes"><button class="vcard aye" data-v="1">AYE<small>I TRUST THEM</small></button><button class="vcard nay" data-v="0">NAY<small>NO WAY</small></button></div>';
      else { const left = S.players.filter((p) => p.alive).length - S.voted.length; h = '<div class="msg">You voted <b>' + (S.myVote ? 'AYE' : 'NAY') + '</b>. Waiting for ' + left + ' more vote' + (left === 1 ? '' : 's') + '&hellip;</div>'; }
      break;
    case 'power':
      if (iAmMayor) {
        const verb = { investigate: 'Investigate', special: 'Make Mayor', execute: 'Eliminate' }[S.power];
        const hint = { investigate: 'You will secretly learn their team.', special: 'They become the next Mayor. Then the order continues after you.', execute: 'They are out of the game for good. If they are the Kingpin, the Council wins.' }[S.power];
        h = '<div class="msg">' + (sel ? verb + ' <b>' + pn(sel) + '</b>?' : 'Tap a player. ' + hint) + '</div><button class="btn ' + (S.power === 'execute' ? 'red' : 'gold') + '" style="width:100%" id="act" ' + (sel ? '' : 'disabled') + '>' + verb.toUpperCase() + '</button>';
      }
      break;
    case 'reveal':
      h = '<div class="msg">Hold the button below any time to check your role.</div>';
      break;
  }
  if (!h) h = '<div class="msg">Talk it out. Who do you trust?</div>';
  d.innerHTML = h;
  const act = $('#act');
  if (act) act.onclick = () => {
    if (!sel) return;
    Sfx.tap();
    if (S.phase === 'nominate') send({ t: 'nominate', id: sel });
    else send({ t: 'power', id: sel });
    sel = null;
  };
  d.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { Sfx.ensure(); Sfx.vote(); buzz(25); send({ t: 'vote', v: b.dataset.v === '1' }); }));
}

function roleCard(role) {
  return '<div class="rv-back ' + role + '" id="rvback">' + ICON[role] + '<div class="rv-role">' + ROLE_NAME[role] + '</div><div class="rv-team">' + (role === 'council' ? 'LOYAL TO THE CITY' : 'LOYAL TO THE SYNDICATE') + '</div></div>';
}
function renderReveal() {
  const m = me();
  const on = S.phase === 'reveal' && m && S.role && !m.ready;
  show($('#reveal'), on);
  if (!on) { if (S.phase !== 'reveal') { $('#rvcard').classList.remove('flip'); $('#rvready').disabled = true; } return; }
  const back = $('#rvback'); back.outerHTML = roleCard(S.role);
  let info = '';
  if (S.role === 'council') info = 'You know nothing for sure. Find the <b class="c-red">Syndicate</b> by watching how people vote and what decrees pass.';
  else {
    const mates = (S.mates || []);
    const kp = mates.find((x) => x.role === 'kingpin'), ag = mates.filter((x) => x.role === 'agent');
    if (S.role === 'agent') info = 'Your Kingpin is <b class="c-gold">' + (kp ? pn(kp.id) : '?') + '</b>.' + (ag.length ? ' Fellow agent' + (ag.length > 1 ? 's' : '') + ': <b class="c-red">' + ag.map((x) => pn(x.id)).join(', ') + '</b>.' : '') + ' Protect the Kingpin and get them elected Deputy late in the game.';
    else info = mates.length ? 'Your agent' + (mates.length > 1 ? 's are' : ' is') + ' <b class="c-red">' + mates.map((x) => pn(x.id)).join(', ') + '</b>. Act like loyal Council.' : 'You don\'t know your agents, but they know you. Act like the most loyal Council member at the table.';
  }
  $('#rvinfo').innerHTML = $('#rvcard').classList.contains('flip') ? info : '';
  if ($('#rvcard').classList.contains('flip')) $('#rvready').disabled = false;
  $('#rvcard').addEventListener('transitionend', () => { $('#rvinfo').innerHTML = info; }, { once: true });
  const r = S.players.filter((p) => p.ready).length;
  $('#rvwait').textContent = r + ' of ' + S.players.length + ' ready';
}

function dcard(c, i, extraCls) {
  return '<button class="dcard ' + c + ' ' + (extraCls || '') + '" data-i="' + i + '" style="animation-delay:' + (i * 0.08) + 's">' + (c === 'B' ? ICON.reform : ICON.corrupt) + '<span>' + (c === 'B' ? 'REFORM' : 'CORRUPT') + '</span></button>';
}
function renderSheet() {
  const sh = $('#sheet'); const iAmMayor = S.mayorId === S.you, iAmDep = S.deputyId === S.you;
  let key = '', title = '', sub = '', body = '';
  if (S.phase === 'mayorDiscard' && iAmMayor && S.hand) {
    key = 'md' + S.round;
    title = 'Discard one';
    sub = 'Tap the decree to throw away. The Deputy gets the other two. Nobody sees what you discard.';
    body = '<div class="hand">' + S.hand.map((c, i) => dcard(c, i, handSel === i ? 'sel discard' : '')).join('') + '</div><div class="sheet-actions"><button class="btn red" id="sheetgo" ' + (handSel == null ? 'disabled' : '') + '>DISCARD</button></div>';
  } else if (S.phase === 'deputyEnact' && iAmDep && S.hand) {
    key = 'de' + S.round + (S.vetoDenied ? 'v' : '');
    title = 'Enact one';
    sub = 'Tap the decree to make law. The other is discarded.' + (S.vetoDenied ? ' The Mayor refused your veto.' : '');
    const canVeto = S.veto && !S.vetoDenied;
    body = '<div class="hand">' + S.hand.map((c, i) => dcard(c, i, handSel === i ? 'sel' : '')).join('') + '</div><div class="sheet-actions' + (canVeto ? ' two' : '') + '">' + (canVeto ? '<button class="btn ghost" id="sheetveto">VETO BOTH</button>' : '') + '<button class="btn gold" id="sheetgo" ' + (handSel == null ? 'disabled' : '') + '>ENACT</button></div>';
  } else if (S.phase === 'vetoReply' && iAmMayor && S.hand) {
    key = 'vr' + S.round;
    title = 'Veto?';
    sub = 'Your Deputy wants to throw out both decrees. Agreeing moves the Gridlock tracker forward.';
    body = '<div class="hand">' + S.hand.map((c, i) => dcard(c, i, '')).join('') + '</div><div class="sheet-actions two"><button class="btn ghost" id="vetono">REFUSE</button><button class="btn gold" id="vetoyes">AGREE</button></div>';
  } else if (S.phase === 'powerResult' && iAmMayor && S.peek) {
    key = 'pk' + S.round;
    title = 'Top 3 decrees';
    sub = 'This is the order they will be drawn, left first. Share it honestly, or don\'t.';
    body = '<div class="hand">' + S.peek.map((c, i) => dcard(c, i, '')).join('') + '</div><div class="sheet-actions"><button class="btn gold" id="ack">DONE</button></div>';
  } else if (S.phase === 'powerResult' && iAmMayor && S.inv) {
    key = 'iv' + S.round;
    title = 'Investigation';
    sub = 'Only you see this. You may tell the truth, or lie.';
    body = '<div class="invres ' + S.inv.team + '"><small>' + pn(S.inv.id) + ' is loyal to</small>' + (S.inv.team === 'council' ? 'THE COUNCIL' : 'THE SYNDICATE') + '</div><div class="sheet-actions"><button class="btn gold" id="ack">DONE</button></div>';
  }
  if (!key) { show(sh, false); lastSheetKey = ''; handSel = null; return; }
  if (key !== lastSheetKey) { handSel = null; lastSheetKey = key; }
  $('#sheettitle').textContent = title; $('#sheetsub').textContent = sub; $('#sheetbody').innerHTML = body;
  show(sh, true);
  // keep the deal-in animation only the first time
  if (renderSheet.lastKey === key) sh.querySelectorAll('.dcard').forEach((c) => (c.style.animation = 'none'));
  renderSheet.lastKey = key;
  sh.querySelectorAll('.dcard[data-i]').forEach((c) => (c.onclick = () => {
    if (S.phase === 'vetoReply' || S.phase === 'powerResult') return;
    handSel = +c.dataset.i; Sfx.tap(); buzz(8); renderSheet();
  }));
  const go = $('#sheetgo');
  if (go) go.onclick = () => {
    if (handSel == null) return;
    Sfx.stamp(); buzz(30);
    send(S.phase === 'mayorDiscard' ? { t: 'discard', i: handSel } : { t: 'enact', i: handSel });
    handSel = null;
  };
  const v = $('#sheetveto'); if (v) v.onclick = () => { Sfx.tap(); send({ t: 'veto' }); };
  const vy = $('#vetoyes'); if (vy) vy.onclick = () => { Sfx.tap(); send({ t: 'vetoReply', agree: true }); };
  const vn = $('#vetono'); if (vn) vn.onclick = () => { Sfx.tap(); send({ t: 'vetoReply', agree: false }); };
  const ack = $('#ack'); if (ack) ack.onclick = () => { Sfx.tap(); send({ t: 'ack' }); };
}

function renderOver() {
  const on = S.phase === 'over';
  if (!on) { show($('#over'), false); return; }
  const wasHidden = $('#over').classList.contains('hidden');
  const delay = wasHidden && P && P.phase !== 'over' ? 1900 : 0;
  const fill = () => {
    if (!S || S.phase !== 'over') return;
    const t = $('#overtitle');
    t.className = 'over-title ' + S.winner;
    t.innerHTML = S.winner === 'council' ? 'THE COUNCIL<br>PREVAILS' : 'THE SYNDICATE<br>TAKES THE CITY';
    $('#overreason').textContent = (S.team === S.winner ? 'You won! ' : 'You lost. ') + S.reason.charAt(0).toUpperCase() + S.reason.slice(1);
    const order = { kingpin: 0, agent: 1, council: 2 };
    const list = S.players.slice().sort((a, b) => order[a.role] - order[b.role]);
    $('#overroles').innerHTML = list.map((p, i) => '<div class="r ' + p.role + '" style="animation-delay:' + (i * 0.06) + 's">' + avatar(p) + '<div style="min-width:0"><div class="rn">' + esc(p.n) + (p.alive ? '' : ' &#10013;') + '</div><div class="rr">' + ROLE_NAME[p.role] + '</div></div></div>').join('');
    const host = S.hostId === S.you;
    show($('#again'), host);
    $('#overnote').textContent = host ? '' : 'Waiting for the host to start another game…';
    show($('#over'), true);
  };
  if (delay) setTimeout(fill, delay); else fill();
}

function renderDrawer() {
  if (!S) return;
  const unseen = S.chat.length && S.chat[S.chat.length - 1].t > seenChat;
  const drawerOpen = !$('#drawer').classList.contains('hidden');
  if (drawerOpen && drawerTab === 'chat' && S.chat.length) seenChat = S.chat[S.chat.length - 1].t;
  show($('#unread'), unseen && !(drawerOpen && drawerTab === 'chat'));
  if (!drawerOpen) return;
  $('#logview').innerHTML = S.log.slice().reverse().map((e) => '<div class="le ' + e.k + '"><i></i><div>' + esc(e.text) + '</div></div>').join('') || '<div class="note">Nothing yet.</div>';
  const cl = $('#chatlist');
  const atBottom = cl.scrollHeight - cl.scrollTop - cl.clientHeight < 40;
  cl.innerHTML = S.chat.map((c) => '<div class="cm ' + (c.id === S.you ? 'mine' : '') + '"><b>' + esc(c.n) + '</b>' + esc(c.text) + '</div>').join('') || '<div class="note">No messages yet. Accuse someone!</div>';
  if (atBottom) cl.scrollTop = cl.scrollHeight;
}
})();
