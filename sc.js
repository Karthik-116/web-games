'use strict';
/**
 * Shadow Council - authoritative rules engine (no networking here so it can be unit tested).
 *
 * Teams: Council (blue) vs Syndicate (red). One Syndicate member is the hidden Kingpin.
 * Each round the Mayor nominates a Deputy, everyone votes. An elected pair draws 3 decrees:
 * the Mayor discards one, the Deputy enacts one. Red decrees unlock Mayor powers.
 * Council wins: 5 Reform decrees or the Kingpin is eliminated.
 * Syndicate wins: 6 Corrupt decrees, or the Kingpin is elected Deputy once 3+ Corrupt decrees are in.
 */

const MIN_PLAYERS = 5;
const MAX_PLAYERS = 10;
const VOTE_SHOW_MS = Number(process.env.SC_VOTE_SHOW_MS) || 3800;
const BOT_MIN_MS = Number(process.env.SC_BOT_MIN_MS) || 900;
const BOT_VAR_MS = Number(process.env.SC_BOT_VAR_MS) || 1100;

// council members, syndicate agents (the Kingpin is extra)
const ROLE_TABLE = { 5: [3, 1], 6: [4, 1], 7: [4, 2], 8: [5, 2], 9: [5, 3], 10: [6, 3] };

function powerTable(n) {
  if (n <= 6) return { 3: 'peek', 4: 'execute', 5: 'execute' };
  if (n <= 8) return { 2: 'investigate', 3: 'special', 4: 'execute', 5: 'execute' };
  return { 1: 'investigate', 2: 'investigate', 3: 'special', 4: 'execute', 5: 'execute' };
}

const BOT_NAMES = ['Vance', 'Mira', 'Otto', 'Lena', 'Rex', 'Ivy', 'Hugo', 'Nell', 'Cass', 'Felix', 'Juno', 'Silas'];

function cleanName(s) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '').trim().slice(0, 14);
  return s || 'Player';
}
function cleanText(s) {
  return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 200);
}

class Room {
  constructor(code, opts = {}) {
    this.code = code;
    this.rng = opts.rng || Math.random;
    this.players = [];
    this.hostId = null;
    this.nextId = 1;
    this.phase = 'lobby';
    this.g = null;
    this.log = [];
    this.chat = [];
    this.waitUntil = 0;
    this.botAt = 0;
    this.lastActive = Date.now();
    this.gamesPlayed = 0;
  }

  // ------------------------------------------------------------ utils
  rand(n) { return Math.floor(this.rng() * n); }
  shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = this.rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  p(id) { return this.players.find((x) => x.id === id); }
  alive() { return this.players.filter((x) => x.alive); }
  name(id) { const x = this.p(id); return x ? x.name : '?'; }
  addLog(kind, text, extra) {
    this.log.push(Object.assign({ k: kind, text, t: Date.now() }, extra || {}));
    if (this.log.length > 200) this.log.shift();
  }
  scheduleBots(now) { this.botAt = now + BOT_MIN_MS + this.rng() * BOT_VAR_MS; }

  // ------------------------------------------------------------ lobby
  addHuman(name, token) {
    if (this.phase !== 'lobby') return { error: 'That game has already started. Ask the host to start a new one.' };
    if (this.players.length >= MAX_PLAYERS) return { error: 'Room is full (10 players max)' };
    let nm = cleanName(name);
    const taken = new Set(this.players.map((x) => x.name.toLowerCase()));
    if (taken.has(nm.toLowerCase())) { let i = 2; while (taken.has((nm + i).toLowerCase())) i++; nm = (nm + i).slice(0, 14); }
    const pl = { id: this.nextId++, token, name: nm, isBot: false, connected: true, alive: true, role: null, investigated: false, ready: false, offlineSince: 0 };
    this.players.push(pl);
    if (!this.hostId || !this.p(this.hostId) || this.p(this.hostId).isBot) this.hostId = pl.id;
    this.addLog('sys', nm + ' joined');
    return { player: pl };
  }

  addBot() {
    if (this.phase !== 'lobby' || this.players.length >= MAX_PLAYERS) return false;
    const used = new Set(this.players.map((x) => x.name));
    const free = BOT_NAMES.filter((n) => !used.has(n + ' (bot)'));
    const nm = (free.length ? free[this.rand(free.length)] : 'Bot' + this.nextId) + ' (bot)';
    this.players.push({ id: this.nextId++, token: null, name: nm.slice(0, 18), isBot: true, connected: true, alive: true, role: null, investigated: false, ready: true, offlineSince: 0 });
    return true;
  }

  removePlayer(id) {
    if (this.phase !== 'lobby' && this.phase !== 'over') return false;
    const i = this.players.findIndex((x) => x.id === id);
    if (i < 0) return false;
    const [gone] = this.players.splice(i, 1);
    if (!gone.isBot) this.addLog('sys', gone.name + ' left');
    if (this.hostId === id) {
      const h = this.players.find((x) => !x.isBot);
      this.hostId = h ? h.id : null;
    }
    if (this.phase === 'over') this.toLobby();
    return true;
  }

  humansConnected() { return this.players.filter((x) => !x.isBot && x.connected).length; }

  // ------------------------------------------------------------ game setup
  start(now) {
    const n = this.players.length;
    if (this.phase !== 'lobby' || n < MIN_PLAYERS || n > MAX_PLAYERS) return false;
    const [c, a] = ROLE_TABLE[n];
    const roles = this.shuffle(['kingpin', ...Array(a).fill('agent'), ...Array(c).fill('council')]);
    this.players.forEach((pl, i) => {
      pl.role = roles[i]; pl.alive = true; pl.investigated = false; pl.ready = pl.isBot;
    });
    this.g = {
      n,
      order: this.players.map((x) => x.id),
      rot: this.rand(n),
      mayorId: null, deputyId: null,
      lastMayorId: null, lastDeputyId: null,
      specialTarget: null,
      blue: 0, red: 0, tracker: 0,
      deck: this.shuffle([...Array(6).fill('B'), ...Array(11).fill('R')]),
      discard: [], hand: [],
      votes: {}, voteResult: null,
      vetoDenied: false,
      power: null, peek: null, invResult: null,
      winner: null, reason: '',
      powers: powerTable(n),
      round: 0,
      sus: {},
    };
    this.log = [];
    this.addLog('sys', 'A new session of the council begins. ' + n + ' players: ' + (c) + ' Council, ' + (a + 1) + ' Syndicate.');
    this.phase = 'reveal';
    this.scheduleBots(now);
    return true;
  }

  toLobby() {
    this.phase = 'lobby';
    this.g = null;
    for (const pl of this.players) { pl.role = null; pl.alive = true; pl.investigated = false; pl.ready = pl.isBot; }
  }

  // ------------------------------------------------------------ round flow
  beginRound(now) {
    const g = this.g;
    g.round++;
    g.mayorId = g.order[g.rot];
    g.deputyId = null;
    g.votes = {};
    g.voteResult = null;
    g.vetoDenied = false;
    g.power = null; g.peek = null; g.invResult = null;
    this.phase = 'nominate';
    this.scheduleBots(now);
  }

  advanceMayor(now) {
    const g = this.g;
    if (g.specialTarget != null) {
      g.mayorIdOverride = g.specialTarget;
      g.specialTarget = null;
      g.round++;
      g.mayorId = g.mayorIdOverride;
      g.deputyId = null; g.votes = {}; g.voteResult = null; g.vetoDenied = false;
      g.power = null; g.peek = null; g.invResult = null;
      this.phase = 'nominate';
      this.scheduleBots(now);
      return;
    }
    for (let i = 0; i < g.n; i++) {
      g.rot = (g.rot + 1) % g.n;
      if (this.p(g.order[g.rot]).alive) break;
    }
    this.beginRound(now);
  }

  eligibleDeputies() {
    const g = this.g;
    const alive = this.alive();
    return alive.filter((x) => x.id !== g.mayorId && x.id !== g.lastDeputyId && !(alive.length > 5 && x.id === g.lastMayorId)).map((x) => x.id);
  }

  draw(k) {
    const g = this.g;
    if (g.deck.length < k) {
      g.deck = this.shuffle(g.deck.concat(g.discard));
      g.discard = [];
      this.addLog('sys', 'The decree pile was reshuffled.');
    }
    return g.deck.splice(0, k);
  }

  win(team, reason) {
    const g = this.g;
    g.winner = team; g.reason = reason;
    this.phase = 'over';
    this.gamesPlayed++;
    this.addLog('win', (team === 'council' ? 'The Council wins: ' : 'The Syndicate wins: ') + reason, { team });
  }

  enact(card, now, chaos) {
    const g = this.g;
    if (card === 'B') g.blue++; else g.red++;
    if (!chaos && g.mayorId && g.deputyId) {
      const d = card === 'R' ? 1 : -0.6;
      g.sus[g.mayorId] = (g.sus[g.mayorId] || 0) + d * (card === 'R' ? 0.8 : 1);
      g.sus[g.deputyId] = (g.sus[g.deputyId] || 0) + d * (card === 'R' ? 1.2 : 1);
    }
    this.addLog(card === 'B' ? 'blue' : 'red', (chaos ? 'Gridlock! The top decree was forced through: ' : 'Enacted: ') + (card === 'B' ? 'REFORM' : 'CORRUPT') + ' decree.', { card });
    if (g.blue >= 5) return this.win('council', 'five Reform decrees passed.');
    if (g.red >= 6) return this.win('syndicate', 'six Corrupt decrees passed.');
    if (!chaos && card === 'R' && g.powers[g.red]) {
      const pw = g.powers[g.red];
      g.power = pw;
      if (pw === 'peek') {
        if (g.deck.length < 3) { g.deck = this.shuffle(g.deck.concat(g.discard)); g.discard = []; }
        g.peek = g.deck.slice(0, 3);
        this.phase = 'powerResult';
        this.addLog('power', 'Mayor ' + this.name(g.mayorId) + ' secretly views the top 3 decrees.');
      } else {
        this.phase = 'power';
      }
      this.scheduleBots(now);
      return;
    }
    this.advanceMayor(now);
  }

  failElection(now) {
    const g = this.g;
    g.tracker++;
    if (g.tracker >= 3) {
      g.tracker = 0;
      g.lastMayorId = null; g.lastDeputyId = null;
      const [card] = this.draw(1);
      this.enact(card, now, true);
      return;
    }
    this.advanceMayor(now);
  }

  // ------------------------------------------------------------ actions
  act(pid, m, now) {
    const pl = this.p(pid);
    if (!pl || !m || typeof m.t !== 'string') return false;
    this.lastActive = now;
    const g = this.g;
    const tgt = (id) => { const x = this.p(id); return x && x.alive ? x : null; };

    switch (m.t) {
      case 'chat': {
        const text = cleanText(m.text);
        if (!text) return false;
        if (g && this.phase !== 'over' && !pl.alive) return false;
        this.chat.push({ id: pid, n: pl.name, text, t: now });
        if (this.chat.length > 80) this.chat.shift();
        return true;
      }
      case 'addBot': return pid === this.hostId && this.addBot();
      case 'kick': return pid === this.hostId && m.id !== pid && this.phase === 'lobby' && this.removePlayer(m.id);
      case 'start': return pid === this.hostId && this.start(now);
      case 'again':
        if (pid !== this.hostId || this.phase !== 'over') return false;
        this.toLobby(); return true;
      case 'ready':
        if (this.phase !== 'reveal') return false;
        pl.ready = true;
        if (this.players.every((x) => x.ready)) this.beginRound(now);
        return true;
    }
    if (!g || !pl.alive) return false;

    switch (m.t) {
      case 'nominate': {
        if (this.phase !== 'nominate' || pid !== g.mayorId) return false;
        if (!this.eligibleDeputies().includes(m.id)) return false;
        g.deputyId = m.id; g.votes = {};
        this.phase = 'vote';
        this.addLog('nom', 'Mayor ' + pl.name + ' nominated ' + this.name(m.id) + ' as Deputy.');
        this.scheduleBots(now);
        return true;
      }
      case 'vote': {
        if (this.phase !== 'vote' || typeof m.v !== 'boolean') return false;
        if (pid in g.votes) return false;
        g.votes[pid] = m.v;
        const alive = this.alive();
        if (alive.every((x) => x.id in g.votes)) {
          const yes = alive.filter((x) => g.votes[x.id]).length;
          const passed = yes > alive.length / 2;
          g.voteResult = { passed, yes, no: alive.length - yes };
          this.phase = 'voteResult';
          this.waitUntil = now + VOTE_SHOW_MS;
          const ayes = alive.filter((x) => g.votes[x.id]).map((x) => x.name);
          const nays = alive.filter((x) => !g.votes[x.id]).map((x) => x.name);
          this.addLog(passed ? 'pass' : 'fail', (passed ? 'Elected' : 'Rejected') + ' ' + yes + '-' + (alive.length - yes) + '. Aye: ' + (ayes.join(', ') || 'nobody') + '. Nay: ' + (nays.join(', ') || 'nobody') + '.', { votes: Object.assign({}, g.votes) });
        }
        return true;
      }
      case 'discard': {
        if (this.phase !== 'mayorDiscard' || pid !== g.mayorId) return false;
        const i = m.i | 0;
        if (i < 0 || i >= g.hand.length) return false;
        g.discard.push(g.hand.splice(i, 1)[0]);
        this.phase = 'deputyEnact';
        this.scheduleBots(now);
        return true;
      }
      case 'enact': {
        if (this.phase !== 'deputyEnact' || pid !== g.deputyId) return false;
        const i = m.i | 0;
        if (i < 0 || i >= g.hand.length) return false;
        const card = g.hand.splice(i, 1)[0];
        g.discard.push(...g.hand); g.hand = [];
        this.enact(card, now, false);
        return true;
      }
      case 'veto': {
        if (this.phase !== 'deputyEnact' || pid !== g.deputyId || g.red < 5 || g.vetoDenied) return false;
        this.phase = 'vetoReply';
        this.addLog('veto', 'Deputy ' + pl.name + ' proposes to veto this agenda.');
        this.scheduleBots(now);
        return true;
      }
      case 'vetoReply': {
        if (this.phase !== 'vetoReply' || pid !== g.mayorId || typeof m.agree !== 'boolean') return false;
        if (m.agree) {
          g.discard.push(...g.hand); g.hand = [];
          this.addLog('veto', 'Mayor ' + pl.name + ' agreed. Both decrees were thrown out.');
          this.failElection(now);
        } else {
          g.vetoDenied = true;
          this.phase = 'deputyEnact';
          this.addLog('veto', 'Mayor ' + pl.name + ' refused the veto. The Deputy must enact a decree.');
          this.scheduleBots(now);
        }
        return true;
      }
      case 'power': {
        if (this.phase !== 'power' || pid !== g.mayorId) return false;
        const t = tgt(m.id);
        if (!t || t.id === pid) return false;
        if (g.power === 'investigate') {
          if (t.investigated) return false;
          t.investigated = true;
          g.invResult = { id: t.id, team: t.role === 'council' ? 'council' : 'syndicate' };
          this.phase = 'powerResult';
          this.addLog('power', 'Mayor ' + pl.name + ' investigated ' + t.name + "'s loyalty.");
        } else if (g.power === 'special') {
          g.specialTarget = t.id;
          this.addLog('power', 'Mayor ' + pl.name + ' called a special election. ' + t.name + ' will be the next Mayor.');
          this.advanceMayor(now);
        } else if (g.power === 'execute') {
          t.alive = false;
          this.addLog('dead', 'Mayor ' + pl.name + ' eliminated ' + t.name + '.', { id: t.id });
          if (t.role === 'kingpin') return this.win('council', 'the Kingpin (' + t.name + ') was eliminated.') || true;
          this.advanceMayor(now);
        } else return false;
        this.scheduleBots(now);
        return true;
      }
      case 'ack': {
        if (this.phase !== 'powerResult' || pid !== g.mayorId) return false;
        this.advanceMayor(now);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------ timers + bots
  tick(now) {
    if (this.phase === 'voteResult' && now >= this.waitUntil) {
      const g = this.g;
      if (g.voteResult.passed) {
        g.tracker = 0;
        const dep = this.p(g.deputyId);
        if (g.red >= 3 && dep.role === 'kingpin') {
          this.win('syndicate', 'the Kingpin (' + dep.name + ') was elected Deputy.');
          return true;
        }
        g.lastMayorId = g.mayorId; g.lastDeputyId = g.deputyId;
        g.hand = this.draw(3);
        this.phase = 'mayorDiscard';
        this.scheduleBots(now);
      } else {
        this.failElection(now);
      }
      return true;
    }
    if (this.botAt && now >= this.botAt) {
      this.botAt = 0;
      const did = this.botStep(now);
      if (did && !this.botAt && this.phase !== 'over' && this.phase !== 'lobby') this.botAt = now + 350 + this.rng() * 600;
      return did;
    }
    return false;
  }

  knownSyndicate(bot) {
    if (bot.role === 'agent') return this.players.filter((x) => x.role !== 'council').map((x) => x.id);
    if (bot.role === 'kingpin' && this.g.n <= 6) return this.players.filter((x) => x.role !== 'council').map((x) => x.id);
    return [bot.id];
  }

  botStep(now) {
    const g = this.g;
    if (!g) return false;
    const bot = (id) => { const x = this.p(id); return x && x.isBot && x.alive ? x : null; };
    const pick = (arr) => arr[this.rand(arr.length)];
    const synd = (b) => b.role !== 'council';

    if (this.phase === 'reveal') {
      return false;
    }
    if (this.phase === 'nominate') {
      const b = bot(g.mayorId); if (!b) return false;
      const el = this.eligibleDeputies();
      let choice = pick(el);
      if (!synd(b)) {
        const sorted = el.slice().sort((x, y) => ((g.sus[x] || 0) - (g.sus[y] || 0)) || (this.rng() - 0.5));
        choice = sorted[0];
      }
      if (synd(b)) {
        const mates = el.filter((id) => this.knownSyndicate(b).includes(id) && id !== b.id);
        const kp = mates.find((id) => this.p(id).role === 'kingpin');
        if (kp && g.red >= 3) choice = kp;
        else if (mates.length && this.rng() < 0.6) choice = pick(mates);
      }
      return this.act(b.id, { t: 'nominate', id: choice }, now);
    }
    if (this.phase === 'vote') {
      const b = this.alive().find((x) => x.isBot && !(x.id in g.votes));
      if (!b) return false;
      let yes;
      if (g.tracker === 2) yes = true;
      else if (synd(b)) {
        const known = this.knownSyndicate(b);
        const dep = this.p(g.deputyId);
        if (dep.role === 'kingpin' && g.red >= 3 && known.includes(dep.id)) yes = true;
        else yes = known.includes(g.mayorId) || known.includes(g.deputyId) || this.rng() < 0.5;
      } else {
        const sm = g.sus[g.mayorId] || 0, sd = g.sus[g.deputyId] || 0;
        if (g.red >= 3) yes = sd <= -0.5 || (sd <= 0 && sm < 1 && this.rng() < 0.45);
        else yes = sm + sd < 1.2 && this.rng() < 0.8;
        if (g.mayorId === b.id) yes = true;
      }
      return this.act(b.id, { t: 'vote', v: yes }, now);
    }
    if (this.phase === 'mayorDiscard') {
      const b = bot(g.mayorId); if (!b) return false;
      const want = synd(b) ? 'B' : 'R';
      let i = g.hand.indexOf(want); if (i < 0) i = 0;
      return this.act(b.id, { t: 'discard', i }, now);
    }
    if (this.phase === 'deputyEnact') {
      const b = bot(g.deputyId); if (!b) return false;
      const want = synd(b) ? 'R' : 'B';
      let i = g.hand.indexOf(want); if (i < 0) i = 0;
      return this.act(b.id, { t: 'enact', i }, now);
    }
    if (this.phase === 'vetoReply') {
      const b = bot(g.mayorId); if (!b) return false;
      return this.act(b.id, { t: 'vetoReply', agree: !synd(b) && g.hand.every((c) => c === 'R') }, now);
    }
    if (this.phase === 'power') {
      const b = bot(g.mayorId); if (!b) return false;
      const known = this.knownSyndicate(b);
      let opts = this.alive().filter((x) => x.id !== b.id);
      if (g.power === 'investigate') opts = opts.filter((x) => !x.investigated);
      if (synd(b) && g.power === 'execute') { const o2 = opts.filter((x) => !known.includes(x.id)); if (o2.length) opts = o2; }
      if (synd(b) && g.power === 'special') { const o2 = opts.filter((x) => known.includes(x.id)); if (o2.length) opts = o2; }
      if (!opts.length) return false;
      if (!synd(b) && g.power === 'execute') {
        opts.sort((x, y) => (g.sus[y.id] || 0) - (g.sus[x.id] || 0));
        return this.act(b.id, { t: 'power', id: opts[0].id }, now);
      }
      if (!synd(b) && g.power === 'special') {
        opts.sort((x, y) => (g.sus[x.id] || 0) - (g.sus[y.id] || 0));
        return this.act(b.id, { t: 'power', id: opts[0].id }, now);
      }
      return this.act(b.id, { t: 'power', id: pick(opts).id }, now);
    }
    if (this.phase === 'powerResult') {
      const b = bot(g.mayorId); if (!b) return false;
      return this.act(b.id, { t: 'ack' }, now);
    }
    return false;
  }

  // ------------------------------------------------------------ per-player view (never leak secrets)
  view(pid) {
    const g = this.g;
    const me = this.p(pid);
    const over = this.phase === 'over';
    const v = {
      t: 'state', code: this.code, phase: this.phase, you: pid, hostId: this.hostId,
      min: MIN_PLAYERS, max: MAX_PLAYERS,
      players: this.players.map((x) => ({
        id: x.id, n: x.name, bot: x.isBot, on: x.connected, alive: x.alive, inv: x.investigated,
        ready: this.phase === 'reveal' ? x.ready : undefined,
        role: over && g ? x.role : undefined,
      })),
      log: this.log.slice(-80),
      chat: this.chat.slice(-60),
    };
    if (!g) return v;
    Object.assign(v, {
      n: g.n, blue: g.blue, red: g.red, tracker: g.tracker,
      deck: g.deck.length, discard: g.discard.length,
      mayorId: g.mayorId, deputyId: g.deputyId,
      lastMayorId: g.lastMayorId, lastDeputyId: g.lastDeputyId,
      powers: g.powers, power: g.power, veto: g.red >= 5, vetoDenied: g.vetoDenied,
      round: g.round,
      winner: g.winner, reason: g.reason,
    });
    if (this.phase === 'nominate') v.eligible = this.eligibleDeputies();
    if (this.phase === 'vote') { v.voted = Object.keys(g.votes).map(Number); v.myVote = me ? g.votes[pid] : undefined; }
    if (this.phase === 'voteResult') { v.votes = g.votes; v.voteResult = g.voteResult; }
    if (this.phase === 'power' && g.power === 'investigate') v.investigable = this.alive().filter((x) => !x.investigated && x.id !== g.mayorId).map((x) => x.id);
    if (me && me.role) {
      v.role = me.role;
      v.team = me.role === 'council' ? 'council' : 'syndicate';
      const seeMates = me.role === 'agent' || (me.role === 'kingpin' && g.n <= 6);
      if (seeMates) v.mates = this.players.filter((x) => x.id !== pid && x.role !== 'council').map((x) => ({ id: x.id, role: x.role }));
      if (me.role === 'kingpin' && g.n > 6) v.mates = [];
      if (this.phase === 'mayorDiscard' && pid === g.mayorId) v.hand = g.hand.slice();
      if ((this.phase === 'deputyEnact' || this.phase === 'vetoReply') && pid === g.deputyId) v.hand = g.hand.slice();
      if (this.phase === 'vetoReply' && pid === g.mayorId) v.hand = g.hand.slice();
      if (this.phase === 'powerResult' && pid === g.mayorId) { v.peek = g.peek; v.inv = g.invResult; }
    }
    return v;
  }
}

module.exports = { Room, MIN_PLAYERS, MAX_PLAYERS, ROLE_TABLE, powerTable, cleanName };
