// Match hosts. The screen talks to one interface whether the authoritative simulation
// runs here (LocalHost: offline matches, the engine in the page, computer opponents in
// a Web Worker) or on the server (RemoteHost: the server simulates, this client only
// sends commands and receives its authorised view and events, GDD 18.1 / 18.17).
import { createMatch, Game, viewFor, redactEvents } from '../../../shared/engine.js';
import { aiCommand } from '../../../shared/ai.js';
import { recordGame, sealRecording } from '../../../shared/replay.js';
import * as C from '../../../shared/constants.js';
import * as SV from '../../../shared/spectator.js';
import { planTimer } from '../../../shared/timers.js';
import * as net from '../net.js';
import * as voice from '../voice.js';

const SAVE_KEY = 'atitt.match.v1';
const TIMER_SCALE = { standard: 1, relaxed: 2, off: 0 };

export class Emitter {
  constructor() { this.subs = new Map(); }
  on(t, f) { if (!this.subs.has(t)) this.subs.set(t, new Set()); this.subs.get(t).add(f); return () => this.subs.get(t).delete(f); }
  emit(t, ...a) { for (const f of [...(this.subs.get(t) || [])]) try { f(...a); } catch (e) { console.error(e); } }
}
// The complete event log for the Match Report: the state keeps only its last 400 lines, so
// each host collects every line as it appears (GDD 2.4).
// Each line notes the replay step it appeared at (how many recorded commands came before).
function noteLog(host, log, step = null) {
  const last = host.chron.length ? host.chron[host.chron.length - 1].n : 0;
  for (const e of log || []) if (e.n > last) host.chron.push(step == null ? e : { ...e, step });
}

export class LocalHost extends Emitter {
  constructor(setup) {
    super();
    this.setup = setup;
    this.me = setup.mySlot == null ? null : setup.mySlot;
    this.spectator = this.me == null;
    this.timerScale = setup.tutorial ? 0 : TIMER_SCALE[setup.timers || 'standard'] ?? 1;
    this.pace = async () => {};
    this.reqId = 0;
    this.waiting = new Map();
    this.deadline = null;
    this.paused = false;
    this.local = true;
    this.chron = [];
    this.rec = null;
  }
  start(savedState = null) {
    const S = this.setup;
    const extra = this.resumeExtra || {};
    const args = savedState ? null : {
      seed: S.seed, format: S.format, rules: S.rules || { fixedSeats: true },
      players: S.players.map((p) => ({ name: p.name, deck: p.deck, ai: p.ai || null, avatar: p.avatar, title: p.title, banner: p.banner, frame: p.frame, accountId: p.accountId || null, card: p.card || null })),
    };
    const state = savedState || createMatch(JSON.parse(JSON.stringify(args)));
    this.G = new Game(state);
    // Offline matches are recorded for their replay; a resumed match continues its recording
    // (or, saved before recordings existed, starts one where it resumed). The introduction,
    // lessons, trials, the sandbox and watched computer matches are not recorded.
    if (!S.tutorial && !S.lesson && !S.trial && !S.sandbox && !this.script && !this.spectator) this.rec = recordGame(this.G, { start: args, rec: extra.rec || null });
    this.chron = Array.isArray(extra.chron) ? extra.chron : [];
    noteLog(this, this.G.s.log, this.rec ? this.rec.cmds.length : null);
    this.startedAt = savedState && S.startedAt ? S.startedAt : Date.now();
    S.startedAt = this.startedAt;
    if (!this.script) try { this.worker = new Worker(new URL('./aiWorker.js', import.meta.url), { type: 'module' }); this.worker.onmessage = (e) => { const w = this.waiting.get(e.data.id); if (w) { this.waiting.delete(e.data.id); w(e.data.cmd); } }; this.worker.onerror = () => { this.worker = null; }; } catch { this.worker = null; }
    // Hand the screen the opening state, then let computer seats act.
    this.G.takeEvents();
    this.snapshot();
    if (!savedState && !S.tutorial) this.save();
    queueMicrotask(() => { this.emit('view', this.view()); this.armTimer(); this.pump(); });
  }
  destroy() { this.dead = true; clearTimeout(this.timer); if (this.worker) this.worker.terminate(); for (const w of this.waiting.values()) w(null); }
  // Watching a computer match: nobody playing is a friend, so the neutral view (M.11).
  view() {
    const v = viewFor(this.G.s, this.me == null ? 0 : this.me, this.spectator);
    if (this.spectator) v.spec = SV.specBlock(this.G.s, SV.decideMode({ seats: this.G.s.players.map((P, i) => i), keep: this.persp ?? null }));
    return v;
  }
  full() { return this.G; }
  isOver() { return this.G.s.over; }
  myDecision() { const d = this.G.decision(); return d && !this.spectator && d.p === this.me ? d : null; }
  decision() { return this.G.decision(); }
  async act(cmd) {
    if (this.spectator) return { ok: false, msg: 'Spectators cannot act.' };
    const d = this.G.decision();
    if (!d) return { ok: false, msg: 'The match is over.' };
    if (d.p !== this.me && cmd.t !== 'surrender') return { ok: false, msg: `Waiting for ${this.G.pname(d.p)}.` };
    const r = this.G.act(this.me, cmd);
    if (r.ok) { this.flush(); this.armTimer(this.me); this.pump(); }
    return r;
  }
  surrender() { if (this.spectator) return; this.G.act(this.me, { t: 'surrender' }); this.flush(); this.pump(); }
  flush() {
    noteLog(this, this.G.s.log, this.rec ? this.rec.cmds.length : null);
    const evs = this.G.takeEvents();
    if (!evs.length) return;
    this.snapshot();
    this.emit('events', redactEvents(evs, this.me, this.spectator), this.view());
    if (evs.some((e) => e.t === 'turn')) this.save();
    if (this.G.s.over) { this.clearSave(); clearTimeout(this.timer); this.deadline = null; this.emit('over', this.G.s.result); }
  }
  async pump() {
    if (this.pumping || this.dead) return;
    this.pumping = true;
    try {
      while (!this.G.s.over && !this.dead) {
        const d = this.G.decision();
        if (!d) break;
        const P = this.G.s.players[d.p];
        if (!P.ai) break;
        while (this.paused && !this.dead) await new Promise((r) => setTimeout(r, 200));
        await this.pace(d);
        if (this.dead) return;
        // A lesson's sparring partner follows its script; everyone else asks the AI.
        const cmd = (this.script ? this.script(this.G, d, d.p) : await this.think(d.p, P.ai)) || { t: d.kind === 'response' ? 'pass' : d.kind === 'retaliate' ? 'retaliate' : 'endTurn', yes: false };
        const now = this.G.decision();
        if (!now || now.p !== d.p) continue;
        let r = this.G.act(d.p, cmd);
        if (!r.ok) {
          const fb = d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : cmd.unit && cmd.t !== 'finish' ? { t: 'finish', unit: cmd.unit } : { t: 'endTurn' };
          r = this.G.act(d.p, fb);
          if (!r.ok) this.G.act(d.p, d.kind === 'turn' ? { t: 'endTurn' } : { t: 'pass' });
        }
        this.flush();
        this.armTimer(d.p);
      }
    } finally { this.pumping = false; }
  }
  think(p, cfg) {
    const state = this.G.s;
    if (!this.worker) return new Promise((r) => setTimeout(() => { let c = null; try { c = aiCommand(state, p, cfg); } catch { c = null; } r(c); }, 0));
    const id = ++this.reqId;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      // postMessage copies the state itself; a JSON round trip first would copy it twice
      try { this.worker.postMessage({ id, state, p, cfg }); } catch { this.worker.postMessage({ id, state: JSON.parse(JSON.stringify(state)), p, cfg }); }
      setTimeout(() => { if (this.waiting.has(id)) { this.waiting.delete(id); resolve(null); } }, 12000);
    });
  }
  // Response windows: 30 s; turns: 120 s of inactivity (GDD 17.11 / 18.25). Human seat only.
  // A legal action of the player's resets the turn timer; while another seat answers a
  // response window, it is paused (this.turnPause) and resumes where it stopped. actor: the
  // seat whose command just succeeded.
  armTimer(actor = null) {
    clearTimeout(this.timer);
    const prev = this.deadline;
    this.deadline = null;
    if (this.spectator || this.G.s.over) { this.turnPause = null; return; }
    const d = this.G.decision();
    const plan = planTimer({ prev: prev && { ...prev, p: this.me }, pause: this.turnPause, s: this.G.s, d, actor, timed: (p) => p === this.me, scale: this.timerScale });
    this.turnPause = plan.pause;
    if (!plan.deadline) return;
    const { ms } = plan.deadline;
    this.deadline = { p: this.me, kind: d.kind, at: Date.now() + ms, total: plan.deadline.total };
    this.timer = setTimeout(() => {
      const now = this.G.decision();
      if (!now || now.p !== this.me) return;
      const cmd = now.kind === 'turn' ? { t: 'timeout' } : now.kind === 'retaliate' ? { t: 'retaliate', yes: false } : { t: 'pass' };
      this.emit('timeout', now.kind, this.me);
      this.G.act(this.me, cmd);
      this.flush();
      this.armTimer(this.me);
      this.pump();
    }, ms);
  }
  // In-match communication (GDD 17.18). Offline, every other seat is computer-controlled,
  // so what the player sends is shown on this screen only.
  chat(channel, text) { this.emit('chat', { from: this.me, channel, text, at: Date.now() }); }
  ping(p) { this.emit('ping', { kind: p.kind, x: p.x, y: p.y, from: this.me, at: Date.now() }); }
  emote(id) { this.emit('emote', { from: this.me, emote: id, at: Date.now() }); }
  // Save at each turn so an interrupted offline match can be resumed from the Main Menu.
  save() {
    if (this.saver) { this.saver(JSON.parse(JSON.stringify({ setup: this.setup, state: this.G.s }))); return; }
    if (this.setup.noSave || this.spectator || this.setup.tutorial) return;
    const base = { setup: this.setup, state: this.G.s, at: Date.now() };
    // The recording and log go with the save; if storage is short, the match itself comes first.
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...base, rec: this.rec, chron: this.chron })); } catch {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(base)); } catch { /* storage full */ }
    }
  }
  // Practice and the sandbox: "Retry this turn" (GDD 6, scenario reset) goes back to the start of
  // the player's current turn: the state, the recording and the log as they were then.
  rewindable() { const S = this.setup; return S.mode === 'practice' && !S.tutorial && !S.lesson && !S.trial && !S.gauntlet && !this.spectator; }
  snapshot() {
    if (!this.rewindable()) return;
    const d = this.G.decision();
    if (!d || d.p !== this.me || d.kind !== 'turn' || this.G.s.over) return;
    if (this.snap && this.snap.turn === this.G.s.turn) return; // the first moment of each of the player's turns
    this.snap = { state: JSON.stringify(this.G.s), turn: this.G.s.turn, rec: this.rec ? this.rec.cmds.length : 0, chron: this.chron.length };
  }
  canRewind() {
    if (!this.snap || this.dead || this.pumping || this.G.s.over) return false;
    const d = this.G.decision();
    return !!(d && d.p === this.me && d.kind === 'turn' && this.G.s.turn === this.snap.turn);
  }
  rewind() {
    if (!this.canRewind()) return false;
    const snap = this.snap;
    this.G = new Game(JSON.parse(snap.state));
    if (this.rec) { this.rec.cmds.length = snap.rec; this.rec = recordGame(this.G, { rec: this.rec }); }
    this.chron.length = snap.chron;
    this.G.takeEvents();
    this.save();
    this.emit('view', this.view());
    this.armTimer();
    return true;
  }
  // The finished (or left) match's recording, sealed with the state it must reproduce.
  recording() { return this.rec ? sealRecording(this.rec, this.G) : null; }
  clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } }
}
export function savedMatch() { try { const m = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); return m && m.state && !m.state.over ? m : null; } catch { return null; } }
export function dropSavedMatch() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } }

// ---------------------------------------------------------------------------
// Server-simulated match. The server sends this seat's authorised view with each batch.
// ---------------------------------------------------------------------------
export class RemoteHost extends Emitter {
  constructor({ matchId, seat, mode, eligible, lobby = null, spectate = false, delay = 0, tourney = null, persp = null }) {
    super();
    this.matchId = matchId;
    this.me = seat;
    this.spectator = seat == null;
    // Watching someone else's match (GDD 5.7): the public view, a little behind the players.
    this.watching = !!spectate && seat == null;
    this.delay = delay || 0;
    this.persp = Number.isInteger(persp) ? persp : null; // the perspective asked for on entry (M.11)
    this.watchers = { n: 0, friends: [] };
    this.setup = { mode: mode || 'quick', eligible: !!eligible, remote: true, lobbyCode: lobby, watching: this.watching, tourney: tourney || null };
    this.local = false;
    this.deadline = null;
    this.pace = async () => {};
    this.V = null;
    this.chron = [];
  }
  start() {
    this.offs = [
      net.on('match.state', (m) => { if (m.matchId !== this.matchId) return; this.apply(m); this.emit('view', m.view); }),
      net.on('match.events', (m) => { if (m.matchId !== this.matchId) return; this.apply(m); this.emit('events', m.events, m.view); if (m.view.over) this.emit('over', m.view.result, m.summary); }),
      net.on('match.summary', (m) => { if (m.matchId === this.matchId) this.emit('summary', m.summary); }),
      net.on('match.out', (m) => { if (m.matchId === this.matchId) this.emit('out', m.summary); }),
      net.on('match.chat', (m) => { if (m.matchId === this.matchId) this.emit('chat', m); }),
      net.on('match.timeout', (m) => { if (m.matchId === this.matchId) this.emit('timeout', m.kind, m.p); }),
      net.on('match.ping', (m) => { if (m.matchId === this.matchId) this.emit('ping', m); }),
      net.on('match.emote', (m) => { if (m.matchId === this.matchId) this.emit('emote', m); }),
      net.on('match.chat.fail', (m) => { if (m.matchId === this.matchId) this.emit('chatFail', m.msg); }),
      // Players: how many are watching, and which of their friends.
      net.on('match.watchers', (m) => { if (m.matchId !== this.matchId) return; this.watchers = { n: m.n || 0, friends: Array.isArray(m.friends) ? m.friends : [] }; this.emit('watchers', this.watchers); }),
      // Spectators: their own chat, and the end of their view (a player chose Nobody, or the match closed).
      net.on('spectate.chat', (m) => { if (m.matchId === this.matchId && m.from) this.emit('chat', { spect: true, name: m.from.name, code: m.from.code, text: m.text, at: m.at || Date.now() }); }),
      net.on('spectate.end', (m) => { if (m.matchId === this.matchId) this.emit('spectateEnd', m.reason || 'You are no longer watching this match.'); }),
      net.on('error', (m) => { if (this.watching && m.re === 'spectate.join') this.emit('spectateEnd', m.msg); }),
      net.on('spectate.joined', (m) => { if (m.matchId === this.matchId && Number.isInteger(m.persp)) this.persp = m.persp; }),
      // A reconnect asks for the same perspective again; the server checks it is still allowed.
      net.on('reconnected', () => net.send(this.watching ? this.joinMsg() : { t: 'match.resume', matchId: this.matchId })),
      net.on('disconnected', () => this.emit('connection', false)),
    ];
    if (!this.watching) {
      net.setLiveMatch({ matchId: this.matchId, seat: this.me, mode: this.setup.mode, eligible: this.setup.eligible, lobby: this.setup.lobbyCode || null, tourney: this.setup.tourney, at: Date.now() });
      // A match the server no longer runs cannot be resumed: forget it and go back.
      this.offs.push(net.on('error', (m) => { if (m.re === 'match.resume') { net.setLiveMatch(null); this.emit('spectateEnd', m.msg || 'That match is no longer running.'); } }));
      this.offs.push(net.on('match.events', (m) => { if (m.matchId === this.matchId && m.view && m.view.over) net.setLiveMatch(null); }));
      this.offs.push(net.on('match.out', (m) => { if (m.matchId === this.matchId) net.setLiveMatch(null); }));
    }
    net.send(this.watching ? this.joinMsg() : { t: 'match.resume', matchId: this.matchId });
  }
  joinMsg() { return { t: 'spectate.join', matchId: this.matchId, ...(this.persp != null ? { seat: this.persp } : {}) }; }
  apply(m) {
    this.V = m.view;
    // Voice chat: this match's channels (match voice and, in 2v2, team voice) for players only.
    if (!this.spectator && m.view && m.view.players && m.view.players[this.me]) voice.setMatch({ id: this.matchId, mode: this.setup.mode, format: m.view.format, team: m.view.players[this.me].team });
    noteLog(this, m.view.log, m.step);
    this.G = new Game(m.view);
    const dl = m.deadline;
    this.deadline = dl && dl.kind !== 'paused' ? { p: dl.p, kind: dl.kind, at: Date.now() + dl.ms, total: dl.total } : null;
    // The active player's turn timer, paused while another player responds (17.11).
    this.turnPause = dl && dl.paused ? { p: dl.paused.p, ms: dl.paused.ms } : null;
  }
  destroy() { for (const f of this.offs || []) f(); if (!this.watching) { const L = net.liveMatch(); if (L && L.matchId === this.matchId) net.setLiveMatch(null); } net.send({ t: this.watching ? 'spectate.leave' : 'match.leave', matchId: this.matchId }); if (!this.spectator) voice.setMatch(null); }
  view() { return this.V; }
  full() { return null; }
  isOver() { return !!(this.V && this.V.over); }
  decision() { return this.G ? this.G.decision() : null; }
  myDecision() { const d = this.decision(); return d && d.p === this.me ? d : null; }
  async act(cmd) {
    const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try { const r = await net.request({ t: 'act', matchId: this.matchId, cmd: { ...cmd, id } }, 'act.result', 8000); return r.res; } catch (e) { return { ok: false, msg: e.message }; }
  }
  surrender() { net.send({ t: 'act', matchId: this.matchId, cmd: { t: 'surrender' } }); }
  // The server relays to the other players; the sender sees their own message at once.
  // Spectators write to the other spectators only.
  chat(channel, text) {
    if (this.watching) { net.send({ t: 'spectate.chat', matchId: this.matchId, text }); this.emit('chat', { spect: true, mine: true, name: null, text, at: Date.now() }); return; }
    net.send({ t: 'match.chat', matchId: this.matchId, channel, text }); this.emit('chat', { from: this.me, channel, text, at: Date.now() });
  }
  ping(p) { net.send({ t: 'match.ping', matchId: this.matchId, kind: p.kind, x: p.x, y: p.y }); this.emit('ping', { kind: p.kind, x: p.x, y: p.y, from: this.me, at: Date.now() }); }
  emote(id) { net.send({ t: 'match.emote', matchId: this.matchId, emote: id }); this.emit('emote', { from: this.me, emote: id, at: Date.now() }); }
  save() {}
  clearSave() {}
}
