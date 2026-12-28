// Match recordings and replays (GDD 2.4). A recording is the opening (the createMatch
// arguments, or the state a resumed match began from) plus every command handed to the
// engine, in order, accepted or not. The engine is deterministic, so running the same
// commands again rebuilds the same match. Checkpoints taken while indexing let a viewer
// seek without starting over. A replay recorded under other rules or other card data,
// or one that does not end the way the match ended, is marked unavailable rather than
// shown inaccurately.
import { jclone } from './clone.js';
import { createMatch, Game, viewFor, redactEvents } from './engine.js';
import * as C from './constants.js';
import { hashString } from './rng.js';
import { allCards } from './cards/index.js';

export const REPLAY_VERSION = 1;
const clone = jclone;
let content = null;
// A fingerprint of every card definition: a balance change makes older replays unavailable.
export function contentVersion() { return content || (content = hashString(JSON.stringify(allCards())).toString(36)); }

// Record every command a running Game is handed. Continue an earlier recording (a resumed
// match) by passing it as rec; without one, the opening is the createMatch arguments or,
// failing those, the current state.
export function recordGame(G, { start = null, rec = null } = {}) {
  const R = rec && Array.isArray(rec.cmds) ? rec : { v: REPLAY_VERSION, rules: C.RULES_VERSION, content: contentVersion(), start: start ? clone(start) : { state: clone(G.s) }, cmds: [] };
  if (G.__recording) return G.__recording;
  const act = G.act.bind(G);
  G.act = (p, cmd) => { R.cmds.push([p, clone(cmd)]); return act(p, cmd); };
  G.__recording = R;
  return R;
}
// The ending a replay has to reproduce.
export function sealRecording(R, G) {
  if (!R) return null;
  R.end = { steps: R.cmds.length, turn: G.s.turn, over: !!G.s.over, digest: digest(G.s) };
  return R;
}
function digest(s) {
  return hashString(JSON.stringify({ r: s.result, t: s.turn, p: s.players.map((P) => [P.alive, P.place, P.hand.length, P.deck.length, P.discard.length]), st: s.stats, rng: s.rng })).toString(36);
}

// Events that change nothing a viewer would look at: stepping skips past them.
const QUIET = new Set(['pass', 'priority', 'phase']);
const lastN = (log) => (log.length ? log[log.length - 1].n : 0);

export class Replay {
  constructor(rec, { every = 30 } = {}) {
    this.rec = rec;
    this.every = every;
    this.steps = null;
    this.error = null;
  }
  // Why this replay cannot be shown, or null.
  problem() {
    const R = this.rec;
    if (!R || !R.start || !Array.isArray(R.cmds)) return 'This replay is incomplete.';
    if (R.v !== REPLAY_VERSION) return 'This replay was recorded by a different version of the game.';
    if (R.rules !== C.RULES_VERSION) return `This replay was recorded under rules ${R.rules}; the game now uses ${C.RULES_VERSION}.`;
    if (R.content !== contentVersion()) return 'Cards have been changed since this match was played, so it cannot be rebuilt accurately.';
    return null;
  }
  opening() { const R = this.rec; return R.start.state ? clone(R.start.state) : createMatch(clone(R.start)); }
  // One pass over the whole match: per-step round, turn and active player, checkpoints,
  // the complete log (each line tagged with the step that produced it) and the check
  // that the match ends the way it was recorded.
  index() {
    if (this.steps || this.error) return this;
    const bad = this.problem();
    if (bad) { this.error = bad; return this; }
    try {
      const G = new Game(this.opening());
      G.takeEvents();
      const meta = (quiet) => ({ round: G.s.round, turn: G.s.turn, active: G.s.active, quiet });
      this.check = new Map([[0, JSON.stringify(G.s)]]);
      this.steps = [meta(false)];
      this.log = G.s.log.map((e) => ({ ...e, step: 0 }));
      let n = lastN(G.s.log);
      this.rec.cmds.forEach(([p, cmd], i) => {
        G.act(p, clone(cmd));
        const evs = G.takeEvents();
        for (const e of G.s.log) if (e.n > n) this.log.push({ ...e, step: i + 1 });
        n = lastN(G.s.log);
        this.steps.push(meta(!evs.some((e) => !QUIET.has(e.t))));
        if ((i + 1) % this.every === 0) this.check.set(i + 1, JSON.stringify(G.s));
      });
      const end = this.rec.end;
      if (end && (end.steps !== this.rec.cmds.length || end.digest !== digest(G.s))) {
        this.steps = null;
        this.error = 'This replay does not reproduce the recorded match, so it is not shown.';
      }
    } catch (e) {
      this.steps = null;
      this.error = `This replay could not be rebuilt (${e.message}).`;
    }
    return this;
  }
  get length() { return this.steps ? this.steps.length - 1 : 0; }
  // The match as it stood after `step` commands.
  gameAt(step) {
    step = Math.max(0, Math.min(this.length, step | 0));
    let k = step - (step % this.every);
    while (k > 0 && !this.check.has(k)) k -= this.every;
    const G = new Game(JSON.parse(this.check.get(k)));
    for (let i = k; i < step; i++) { G.act(this.rec.cmds[i][0], clone(this.rec.cmds[i][1])); G.takeEvents(); }
    return G;
  }
  // Apply one recorded command to G (at `step`), returning that command's events.
  advance(G, step) {
    const c = this.rec.cmds[step];
    if (!c) return [];
    G.act(c[0], clone(c[1]));
    return G.takeEvents();
  }
  // The first step of every round, for round-by-round navigation.
  rounds() {
    const out = [];
    (this.steps || []).forEach((m, i) => { if (!out.length || out[out.length - 1].round !== m.round) out.push({ round: m.round, step: i }); });
    return out;
  }
  highlights() { return (this.log || []).filter((e) => e.hl); }
}

// What a viewer may see at a step: a participant sees their own hand; nobody sees decks
// or opposing hands (GDD 2.4 information visibility).
export function replayView(G, seat, spectator) { return viewFor(G.s, seat == null ? 0 : seat, spectator || seat == null); }
export function replayEvents(evs, seat, spectator) { return redactEvents(evs, seat == null ? 0 : seat, spectator || seat == null); }
// The summary a viewer gets on opening: public information only.
export function replayInfo(rp) {
  return { steps: rp.steps, log: rp.log.map(({ n, round, turn, text, kind, hl, p, step }) => ({ n, round, turn, text, kind, hl, p, step })) };
}
