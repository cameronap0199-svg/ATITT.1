// Replays on the battle screen (GDD 2.4). Both hosts present a finished match one recorded
// command at a time through the same interface as a live match, without any decision to
// make. The local host rebuilds an offline match from its recording on this device; the
// remote host asks the server that ran the match, which rebuilds it there and sends only
// what the chosen perspective may see (your own hand, or no hands at all).
import { Game } from '../../../shared/engine.js';
import { Replay, replayView, replayEvents } from '../../../shared/replay.js';
import * as archive from '../archive.js';
import * as net from '../net.js';
import { Emitter } from './host.js';

class ReplayHost extends Emitter {
  constructor({ seat = null, format = '1v1', id = null } = {}) {
    super();
    this.me = seat == null ? null : seat;
    this.spectator = this.me == null;
    this.setup = { mode: 'replay', format, replay: true, archiveId: id };
    this.replay = true;
    this.local = false;
    this.deadline = null;
    this.pace = async () => {};
    this.step = 0;
    this.playing = false;
    this.steps = [];  // per step: { round, turn, active, quiet }
    this.marks = [];  // highlights: { step, hl, text, round, p }
    this.chain = Promise.resolve();
  }
  get length() { return Math.max(0, this.steps.length - 1); }
  get ready() { return this.steps.length > 0; }
  isOver() { return false; }
  full() { return null; }
  view() { return this.V; }
  decision() { return this.G ? this.G.decision() : null; }
  myDecision() { return null; }
  async act() { return { ok: false, msg: 'This is a replay.' }; }
  surrender() {}
  chat() {}
  ping() {}
  emote() {}
  save() {}
  clearSave() {}
  destroy() { this.dead = true; this.playing = false; }
  fail(msg) { this.error = msg; this.emit('replayError', msg); }
  // One navigation at a time, in the order asked.
  queue(fn) { this.chain = this.chain.then(() => (this.dead ? null : fn())).catch((e) => this.fail(e.message)); return this.chain; }
  // Steps where nothing visible happens (passes, failed commands) are skipped over.
  nextActive(from) { let k = from + 1; while (k < this.length && this.steps[k].quiet) k++; return Math.min(k, this.length); }
  prevActive(from) { let k = from - 1; while (k > 0 && this.steps[k].quiet) k--; return Math.max(0, k); }
  rounds() {
    const out = [];
    this.steps.forEach((m, i) => { if (!out.length || out[out.length - 1].round !== m.round) out.push({ round: m.round, step: i }); });
    return out;
  }
  info(step = this.step) { return this.steps[step] || { round: 0, turn: 0, active: null }; }
  // Controls ---------------------------------------------------------------------------
  pause() { if (!this.playing) return; this.playing = false; this.emit('replay'); }
  next() { this.pause(); return this.queue(() => this.forwardTo(this.nextActive(this.step))); }
  prev() { this.pause(); return this.queue(() => this.seek(this.prevActive(this.step))); }
  nextRound() { this.pause(); return this.queue(() => { const r = this.rounds().find((x) => x.step > this.step); return this.seek(r ? r.step : this.length); }); }
  prevRound() {
    this.pause();
    return this.queue(() => {
      const rs = this.rounds();
      let i = rs.length - 1;
      while (i > 0 && rs[i].step > this.step) i--;
      if (i > 0 && this.step - rs[i].step <= 1) i--; // at the start of a round: the one before
      return this.seek(rs[Math.max(0, i)].step);
    });
  }
  restart() { this.pause(); return this.queue(() => this.seek(0)); }
  jump(step) { this.pause(); return this.queue(() => this.seek(step)); }
  // A highlight is shown from just before it, then its own step plays out.
  moment(step) {
    this.pause();
    return this.queue(async () => {
      await this.seek(Math.max(0, step - 1));
      if (step > 0 && !this.dead) await this.forwardTo(Math.min(step, this.length));
    });
  }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  async play() {
    if (this.playing || this.dead || !this.ready) return;
    if (this.step >= this.length) await this.queue(() => this.seek(0));
    this.playing = true;
    this.emit('replay');
    while (this.playing && !this.dead && this.step < this.length) {
      await this.queue(() => this.forwardTo(this.nextActive(this.step)));
      if (!this.playing || this.dead) break;
      await this.pace();
    }
    if (this.playing) { this.playing = false; this.emit('replay'); }
  }
}

// An offline match from the recording kept in the archive (or handed over directly).
export class LocalReplayHost extends ReplayHost {
  constructor(opts) { super(opts); this.rec = opts.rec || null; this.local = true; }
  async start(step = 0) {
    const rec = this.rec || (this.setup.archiveId ? await archive.recording(this.setup.archiveId) : null);
    if (this.dead) return;
    if (!rec) { this.fail('This replay is no longer kept on this device. Replays are kept for your most recent matches and for matches you bookmark.'); return; }
    // Rebuilding the whole match once lets every later jump start from a nearby checkpoint.
    await new Promise((r) => setTimeout(r, 30));
    this.rp = new Replay(rec).index();
    if (this.rp.error) { this.fail(this.rp.error); return; }
    this.steps = this.rp.steps;
    this.marks = this.rp.highlights().map(({ step, hl, text, round, p }) => ({ step, hl, text, round, p }));
    await this.queue(() => this.seek(Math.min(step | 0, this.length)));
  }
  show() { this.V = replayView(this.G, this.me, this.spectator); return this.V; }
  seek(step) {
    this.step = Math.max(0, Math.min(this.length, step | 0));
    this.G = this.rp.gameAt(this.step);
    this.emit('view', this.show());
    this.emit('replay');
  }
  forwardTo(target) {
    const evs = [];
    while (this.step < target) evs.push(...this.rp.advance(this.G, this.step++));
    this.emit('events', replayEvents(evs, this.me, this.spectator), this.show());
    this.emit('replay');
  }
}

// A match the server ran: it keeps the recording and answers for one step at a time.
export class RemoteReplayHost extends ReplayHost {
  constructor(opts) { super(opts); this.matchId = opts.matchId; this.q = 0; }
  ask(m, type) {
    return new Promise((resolve, reject) => {
      const q = ++this.q;
      const done = () => { off(); offE(); clearTimeout(timer); };
      const off = net.on(type, (r) => { if (r.q !== q) return; done(); if (r.ok === false) reject(new Error(r.msg || 'The replay is not available.')); else resolve(r); });
      const offE = net.on('error', (r) => { if (r.re === m.t) { done(); reject(new Error(r.msg)); } });
      const timer = setTimeout(() => { done(); reject(new Error('The server did not answer.')); }, 20000);
      if (!net.send({ ...m, q })) { done(); reject(new Error('Connect to the game server to watch replays of online matches.')); }
    });
  }
  async start(step = 0) {
    try {
      const info = await this.ask({ t: 'replay.open', matchId: this.matchId }, 'replay.info');
      if (this.dead) return;
      this.steps = info.steps;
      this.marks = (info.log || []).filter((e) => e.hl).map(({ step, hl, text, round, p }) => ({ step, hl, text, round, p }));
      if (this.me != null && info.seat !== this.me) { this.me = info.seat; this.spectator = this.me == null; }
      await this.queue(() => this.seek(Math.min(step | 0, this.length)));
    } catch (e) { this.fail(e.message); }
  }
  async fetch(step) {
    const r = await this.ask({ t: 'replay.at', matchId: this.matchId, step, view: this.spectator ? 'public' : 'seat' }, 'replay.view');
    this.step = r.step;
    this.V = r.view;
    this.G = new Game(r.view);
    return r;
  }
  async seek(step) { await this.fetch(step); this.emit('view', this.V); this.emit('replay'); }
  async forwardTo(target) { const r = await this.fetch(target); this.emit('events', r.events || [], this.V); this.emit('replay'); }
}
