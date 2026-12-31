// A Tear in the Trinity — authoritative rules engine (GDD Section 18).
// The whole match is a plain JSON-serialisable state object: it can be cloned for
// AI search, sent over the network and replayed deterministically from the seed
// and the accepted command list. Presentation never changes outcomes.

import { jclone } from './clone.js';
import * as C from './constants.js';
import { nextRandom } from './rng.js';
import { topology, cheb, tileKey, keyXY, reachable, pathTo, validRoute, canStep, DIRS8 } from './board.js';
import { getCard, sharedFor } from './cards/index.js';
import * as FX from './effects.js';
import * as OB from './objects.js';
import { territoryGoal, cleanRules, cleanRestrict } from './variants.js';

const PHASE_INDEX = Object.fromEntries(C.PHASES.map((p, i) => [p, i]));
// The former card-type phases name the Main Phase now (Phase 2.2), so old commands still work.
for (const ph of C.LEGACY_PHASES) PHASE_INDEX[ph] = PHASE_INDEX.main;
const mainName = (ph) => (C.LEGACY_PHASES.includes(ph) ? 'main' : ph);
const NO_CUSTOM = Object.freeze({});
const roundHalfAway = (v) => (v < 0 ? -Math.round(-v) : Math.round(v));
const ok = (extra = {}) => ({ ok: true, ...extra });
const no = (code, msg) => ({ ok: false, code, msg });
export const refOf = (e) => (!e ? null : e.kind === 'unit' ? { u: e.iid } : e.kind === 'struct' ? { s: e.iid } : null);

// ---------------------------------------------------------------------------
// Match initialisation (GDD 18.4 / 18.26)
// players: [{ name, deck:[cardId], ai?, avatar?, title?, banner?, accountId?, code? (friend code),
//             card? (public Player Card: level, featured Identity, affiliation, showcase) }]
// Returns the state. s.players[k].slot is the index of the input player.
// ---------------------------------------------------------------------------
export function createMatch({ seed = 1, format = '1v1', players, rules = {} }) {
  const fmt = C.FORMATS[format];
  if (!fmt) throw new Error('Unknown format ' + format);
  if (!players || players.length !== fmt.players) throw new Error(`${fmt.name} needs exactly ${fmt.players} participants`);
  const s = {
    v: 1, rulesVersion: C.RULES_VERSION, format, seed, rng: seed | 0, ver: 0,
    turn: 0, round: 0, active: null, first: null, phase: 'setup',
    players: [], inst: {}, nextId: 1, seq: 0, lanes: {}, units: {}, structs: {}, events: [],
    stack: [], prio: null, pending: null, activeUnit: null, over: false, result: null,
    log: [], ev: [], evSeq: 0, limits: {}, flags: {}, trigQ: [], cmdSeen: [], actionSeq: 0,
    rules: rules.custom || rules.restrict ? { ...rules, custom: cleanRules(rules.custom), restrict: cleanRestrict(rules.restrict) } : { ...rules }, stats: [],
  };
  const g = new Game(s);
  // Random seating (GDD 18.26): shuffle participants onto the format's sides.
  const order = rules.fixedSeats ? players.map((_, i) => i) : g.shuffled(players.map((_, i) => i));
  fmt.sides.forEach((side, k) => {
    const src = players[order[k]];
    s.players.push({
      idx: k, slot: order[k], side, team: fmt.teams[k], name: src.name || `Player ${k + 1}`,
      avatar: src.avatar || null, title: src.title || null, banner: src.banner || null, frame: src.frame || null,
      ai: src.ai || null, accountId: src.accountId || null, code: src.code || null, card: src.card || null,
      deck: [], hand: [], discard: [], alive: true, elimTurn: null, place: null,
      turnsStarted: 0, turnsCompleted: 0, established: false, actedThisTurn: false, inactiveStreak: 0,
      survival: [], surrendered: false,
    });
    s.stats.push(newStats());
  });
  for (const l of g.topo.lanes) {
    const homeOf = s.players.findIndex((P) => P.side === l.side);
    s.lanes[l.id] = { id: l.id, side: l.side, homeOf, zone: null, struct: null, protect: null, destroyedTurn: null, everStruct: false, site: null, ruins: false, contest: null };
  }
  // Lock decks, allocate instances, shuffle independently, deal seven.
  s.players.forEach((P) => {
    const src = players[P.slot];
    // A deck entry is a card id, or { id, copy, v }: the exact permanent copy and its
    // variant, carried on the card instance through the match (18.2, 18.28).
    for (const entry of src.deck) {
      const cardId = typeof entry === 'string' ? entry : entry && entry.id;
      if (!getCard(cardId)) throw new Error('Unknown card ' + cardId);
      const iid = g.newInst(cardId, P.idx, 'deck');
      if (entry && typeof entry === 'object') { if (entry.copy) s.inst[iid].copy = entry.copy; if (entry.v) s.inst[iid].v = entry.v; }
      P.deck.push(iid);
    }
    if (!rules.noShuffle) P.deck = g.shuffled(P.deck);
    if (rules.opening && rules.opening[P.slot]) {
      // Curated opening (isolated tutorial scenario only, GDD 19.5): listed cards go on top.
      for (const cid of [...rules.opening[P.slot]].reverse()) {
        const i = P.deck.findIndex((x) => s.inst[x].cardId === cid);
        if (i >= 0) { const [x] = P.deck.splice(i, 1); P.deck.push(x); }
      }
    }
    if (g.custom.startZone) g.placeStart(P.idx);
    if (g.custom.sure) g.sureOpening(P.idx);
    g.draw(P.idx, g.handSize());
  });
  const first = rules.firstSlot != null ? s.players.findIndex((P) => P.slot === rules.firstSlot) : Math.floor(nextRandom(s) * s.players.length);
  s.first = first;
  g.log(`Seats: ${s.players.map((P) => `${P.name} (${C.SIDE_NAMES[P.side]})`).join(', ')}. ${s.players[first].name} goes first.`, 'info', { hl: 'start' });
  g.startTurn(first);
  return s;
}

function newStats() {
  return {
    summons: 0, zones: 0, captures: 0, builds: 0, structKills: 0, kills: 0, losses: 0, dmgDealt: 0, dmgTaken: 0,
    healed: 0, attacks: 0, retaliations: 0, abilities: 0, actions: 0, events: 0, consumables: 0, equips: 0, tiles: 0,
    responses: 0, cardsUsed: {}, contrib: {}, abil: {}, instUse: {}, instContrib: {},
    // Award feats (GDD 2.5), counted where they happen. Matches saved before these existed
    // lack them, so they are always bumped through feat()/flag(), never with ++.
    retalKills: 0, manyKills: 0, reclaims: 0, maxLanes: 0, rehoused: 0, rebuilds: 0, structLost: 0, reshuffles: 0,
    lethalSaves: 0, prevented: 0, stillStanding: 0, helps: 0, aids: 0, chains: 0, outOfReach: 0, exhausted: 0,
    perfectTiming: 0, f: {},
    // Detailed statistics (GDD 2.3), also bumped through feat()/peak() for older saves.
    lanesLost: 0, mpAttack: 0, mpRetal: 0, mpAbility: 0, drawn: 0, discarded: 0, flushes: 0, peakUnits: 0, voidCrossings: 0, drawnC: {}, discC: {},
  };
}
// Highlight categories for the match Timeline (GDD 2.4): the log lines tagged with one.
export const HIGHLIGHTS = { start: 'Start', claim: 'Lane claimed', contest: 'Ruins occupied', capture: 'Lane captured', build: 'Structure built', destroy: 'Structure destroyed', event: 'Event', elim: 'Elimination', over: 'Conclusion' };

// ---------------------------------------------------------------------------
// Game: methods over the state
// ---------------------------------------------------------------------------
export class Game {
  constructor(state) {
    this.s = state;
    this.topo = topology(state.format);
    this._cv = -1;
    this._c = null;
    this._depth = new Set();
  }

  // ---- bookkeeping -------------------------------------------------------
  dirty() { this.s.ver++; }
  cache() {
    if (this._cv !== this.s.ver) { this._c = { stat: Object.create(null), fx: null, occ: null, units: null, structs: null }; this._cv = this.s.ver; }
    return this._c;
  }
  rand() { return nextRandom(this.s); }
  shuffled(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  newInst(cardId, owner, zone) {
    const iid = 'i' + this.s.nextId++;
    this.s.inst[iid] = { iid, cardId, owner, zone };
    return iid;
  }
  def(cardId) { return getCard(cardId); }
  pname(p) { return p == null ? '—' : this.s.players[p].name; }
  cname(x) { const d = this.def(x && x.cardId ? x.cardId : x); return d ? d.name : '?'; }
  log(text, kind = 'info', extra = {}) {
    const last = this.s.log[this.s.log.length - 1];
    this.s.log.push({ n: last ? last.n + 1 : 1, turn: this.s.turn, round: this.s.round, text, kind, ...extra });
    if (this.s.log.length > 400) this.s.log.splice(0, this.s.log.length - 400);
  }
  // Award feats: per-seat counters (feat) and once-per-match markers (flag).
  feat(p, k, n = 1) { const st = p == null ? null : this.s.stats[p]; if (st && n) st[k] = (st[k] || 0) + n; }
  peak(p, k, v) { const st = p == null ? null : this.s.stats[p]; if (st && v > (st[k] || 0)) st[k] = v; }
  // Per-card counts for Card statistics (2.3): copies drawn and discarded.
  featCard(p, k, iid) { const st = p == null ? null : this.s.stats[p]; const I = this.s.inst[iid]; if (!st || !I || I.token) return; const m = st[k] || (st[k] = {}); m[I.cardId] = (m[I.cardId] || 0) + 1; }
  flag(p, k) { const st = p == null ? null : this.s.stats[p]; if (st) (st.f || (st.f = {}))[k] = 1; }
  flagged(p, k) { const st = this.s.stats[p]; return !!(st && st.f && st.f[k]); }
  emit(e) { e.id = ++this.s.evSeq; e.turn = this.s.turn; this.s.ev.push(e); if (this.s.ev.length > 800) this.s.ev.splice(0, this.s.ev.length - 800); }
  takeEvents() { const ev = this.s.ev; this.s.ev = []; return ev; }

  // ---- identity & lookup ---------------------------------------------------
  unit(iid) { return this.s.units[iid] || null; }
  struct(iid) { return this.s.structs[iid] || null; }
  entityRef(r) {
    if (!r) return null;
    if (r.kind) return this.gone(r) ? (r.snapshot ? r : null) : r;
    if (typeof r === 'string') return this.s.units[r] || this.s.structs[r] || null;
    if (r.u != null) return this.s.units[r.u] || null;
    if (r.s != null) return this.s.structs[r.s] || null;
    return null;
  }
  gone(e) { return !e || (e.kind === 'unit' ? this.s.units[e.iid] !== e : e.kind === 'struct' ? this.s.structs[e.iid] !== e : true); }
  allUnits() { const c = this.cache(); return c.units || (c.units = Object.values(this.s.units)); }
  allStructs() { const c = this.cache(); return c.structs || (c.structs = Object.values(this.s.structs)); }
  unitsOf(p) { return this.allUnits().filter((u) => u.owner === p); }
  structsOf(p) { return this.allStructs().filter((x) => x.owner === p); }
  unitsOfTeam(p) { return this.allUnits().filter((u) => this.allied(u.owner, p)); }
  structsOfTeam(p) { return this.allStructs().filter((x) => this.allied(x.owner, p)); }
  team(p) { return this.s.players[p].team; }
  allied(a, b) { return a != null && b != null && this.s.players[a].team === this.s.players[b].team; }
  foes(a, b) { return a != null && b != null && this.s.players[a].team !== this.s.players[b].team; }
  foesOf(p) { return this.s.players.filter((P) => P.alive && this.foes(P.idx, p)).map((P) => P.idx); }
  unitAllied(iid, p) { const i = this.s.inst[iid]; return !!i && this.allied(i.owner, p); }
  unitFaction(iid) { const i = this.s.inst[iid]; return i ? this.def(i.cardId).faction : null; }
  faction(e) { return e ? this.def(e.cardId).faction : null; }
  alivePlayers() { return this.s.players.filter((P) => P.alive).map((P) => P.idx); }

  // ---- geometry -------------------------------------------------------------
  laneAt(x, y) { return this.topo.laneAt(x, y); }
  laneOf(e) { return e && e.x != null ? this.topo.laneAt(e.x, e.y) : null; }
  // Phase 2.2 combat boundary: Identity attacks and retaliations need both Identities in the same
  // Plane of Existence (Lane), or both in the Void. Overrides come only from explicit card text.
  samePlane(a, b) {
    if (!a || !b) return false;
    if (this.hasMod(a, 'crossPlane')) return true;
    return this.laneOf(a) === this.laneOf(b);
  }
  laneIds() { return this.topo.lanes.map((l) => l.id); }
  laneName(id) { return this.topo.laneById[id] ? this.topo.laneById[id].name + ' Lane' : 'the Void'; }

  // ---- Custom Game rules (shared/variants.js, GDD 6.4). An absent value is the standard rule. ----
  get custom() { return this.s.rules.custom || NO_CUSTOM; }
  handSize() { return this.custom.handSize || C.HAND_SIZE; }
  openingTurns() { const o = this.custom.opening; return o == null ? C.OPENING_PROTECTION_TURNS : o; }
  // Starting territory: the Zone nearest the top of the deck goes into the centre Home Lane,
  // and with startZone 2 the Structure nearest the top is built at the back of that Lane.
  placeStart(p) {
    const s = this.s, P = s.players[p];
    const lane = s.lanes[P.side + '1'];
    if (!lane || lane.zone) return;
    const zone = this.takeFromDeck(p, 'Zone');
    if (zone == null) return;
    const cardId = s.inst[zone].cardId;
    lane.zone = { iid: zone, cardId, owner: p, placedTurn: 0, buildOpp: false };
    lane.everStruct = false;
    this.setZone(zone, 'field');
    let text = `${P.name} begins holding the ${this.laneName(lane.id)} with ${this.def(cardId).name}`;
    const iid = this.custom.startZone === 2 ? this.takeFromDeck(p, 'Structure') : null;
    if (iid != null) {
      const mid = (C.SIZE - 1) / 2, c = this.laneCenter(lane.id);
      const depth = (t) => Math.max(Math.abs(t.x - mid), Math.abs(t.y - mid));
      const tile = this.topo.laneTiles(lane.id).filter((t) => !this.occupied(t.x, t.y))
        .reduce((b, t) => { const v = depth(t) * 2 - Math.abs(t.x - c.x) - Math.abs(t.y - c.y); return !b || v > b.v ? { t, v } : b; }, null).t;
      const id = s.inst[iid].cardId;
      s.structs[iid] = { kind: 'struct', iid, cardId: id, owner: p, x: tile.x, y: tile.y, lane: lane.id, dmg: 0, mods: [], builtSeq: ++s.seq, builtTurn: 0 };
      this.setZone(iid, 'field');
      lane.struct = iid;
      lane.everStruct = true;
      lane.site = { x: tile.x, y: tile.y };
      P.established = true;
      text += `, and ${this.def(id).name} built there`;
    }
    this.log(text + '.', 'territory', { hl: 'claim', p });
  }
  // Take the card of a type nearest the top of a player's deck (null when there is none).
  takeFromDeck(p, type) {
    const P = this.s.players[p];
    for (let i = P.deck.length - 1; i >= 0; i--) if (this.def(this.s.inst[P.deck[i]].cardId).type === type) return P.deck.splice(i, 1)[0];
    return null;
  }
  // Sure opening: the cards about to be dealt include a Zone and a Structure whenever the deck
  // holds them. A missing type swaps with a card of another type, keeping the rest in order.
  sureOpening(p) {
    const s = this.s, P = s.players[p], d = P.deck, n = Math.min(this.handSize(), d.length);
    const type = (i) => this.def(s.inst[d[i]].cardId).type;
    const top = () => Array.from({ length: n }, (_, k) => d.length - 1 - k);
    for (const need of ['Zone', 'Structure']) {
      if (top().some((i) => type(i) === need)) continue;
      let k = -1;
      for (let i = d.length - 1 - n; i >= 0 && k < 0; i--) if (type(i) === need) k = i;
      if (k < 0) continue;
      const win = top().reverse(); // the last card dealt first
      const j = win.find((i) => type(i) !== 'Zone' && type(i) !== 'Structure') ?? win.find((i) => win.filter((x) => type(x) === type(i)).length > 1);
      if (j == null) continue;
      [d[k], d[j]] = [d[j], d[k]];
    }
  }
  // Territory victory: a side holding enough Lanes at the start of one of its turns wins.
  lanesHeld(team) { return Object.values(this.s.lanes).filter((l) => l.zone && this.s.players[l.zone.owner].team === team).length; }
  territoryWin(p) {
    const s = this.s;
    if (this.custom.victory !== 'territory' || s.over) return false;
    const team = s.players[p].team, held = this.lanesHeld(team), goal = territoryGoal(s.format);
    if (held < goal) return false;
    this.finish(team, 'territory', `${this.teamName(team)} ${this.teamSize(team) > 1 ? 'hold' : 'holds'} ${held} Lanes: a Territory victory!`);
    return true;
  }
  // Round limit: after the last round the side holding the most Lanes wins, then the side
  // with the most BP on the battlefield; a tie on both is a draw.
  roundLimitReached() {
    const s = this.s;
    const score = (team) => {
      const members = s.players.filter((P) => P.team === team && P.alive).map((P) => P.idx);
      let bp = 0;
      for (const p of members) { for (const u of this.unitsOf(p)) bp += this.curBp(u); for (const st of this.structsOf(p)) bp += this.curBp(st); }
      return { team, lanes: this.lanesHeld(team), bp };
    };
    const teams = [...new Set(s.players.filter((P) => P.alive).map((P) => P.team))].map(score).sort((a, b) => b.lanes - a.lanes || b.bp - a.bp);
    s.roundScores = teams;
    const [a, b] = teams;
    if (a && (!b || a.lanes > b.lanes || a.bp > b.bp)) {
      this.finish(a.team, 'round limit', `Round limit reached. ${this.teamName(a.team)} ${a.lanes > (b ? b.lanes : -1) ? `${this.teamSize(a.team) > 1 ? 'hold' : 'holds'} the most Lanes (${a.lanes})` : `${this.teamSize(a.team) > 1 ? 'have' : 'has'} the most BP on the battlefield (${a.bp})`} and ${this.teamSize(a.team) > 1 ? 'win' : 'wins'}.`);
    } else {
      s.over = true;
      s.phase = 'over';
      const tied = teams.filter((t) => t.lanes === a.lanes && t.bp === a.bp).map((t) => t.team);
      s.result = { draw: true, team: null, winners: [], drawWith: s.players.filter((P) => P.alive && tied.includes(P.team)).map((P) => P.idx), reason: 'round limit' };
      this.log('Round limit reached with the sides level on Lanes and BP: the match ends in a draw.', 'over', { hl: 'over' });
      this.placements();
      this.dirty();
      this.emit({ t: 'over', result: s.result });
    }
  }
  teamSize(team) { return this.s.players.filter((P) => P.team === team).length; }
  teamName(team) { return this.s.players.filter((P) => P.team === team).map((P) => P.name).join(' & '); }
  finish(team, reason, text) {
    const s = this.s;
    s.over = true;
    s.phase = 'over';
    s.result = { draw: false, team, winners: s.players.filter((P) => P.team === team).map((P) => P.idx), reason };
    this.log(text, 'over', { hl: 'over' });
    this.placements();
    this.dirty();
    this.emit({ t: 'over', result: s.result });
  }
  isVoid(x, y) { return this.topo.isVoid(x, y); }
  laneTeamOwner(id) { const l = id && this.s.lanes[id]; return l && l.zone ? l.zone.owner : null; }
  laneTeam(id) { const o = this.laneTeamOwner(id); return o == null ? null : this.team(o); }
  inFriendlyLane(e) { const o = this.laneTeamOwner(this.laneOf(e)); return o != null && this.allied(o, e.owner); }
  inEnemyLane(e) { const o = this.laneTeamOwner(this.laneOf(e)); return o != null && this.foes(o, e.owner); }
  inVoid(e) { return !!e && this.isVoid(e.x, e.y); }
  inHomeLane(e) { const l = this.s.lanes[this.laneOf(e)]; return !!l && l.homeOf === e.owner; }
  lanesControlled(p) { let n = 0; for (const l of Object.values(this.s.lanes)) if (l.zone && l.zone.owner === p) n++; return n; }
  unitsInLane(id) { return id ? this.allUnits().filter((u) => this.laneOf(u) === id) : []; }
  laneCenter(id) { const r = this.topo.laneById[id].rect; return { x: Math.floor((r.x0 + r.x1) / 2), y: Math.floor((r.y0 + r.y1) / 2) }; }
  occ() {
    const c = this.cache();
    if (c.occ) return c.occ;
    const m = new Map();
    for (const u of this.allUnits()) m.set(tileKey(u.x, u.y), u);
    for (const st of this.allStructs()) m.set(tileKey(st.x, st.y), st);
    return (c.occ = m);
  }
  occupied(x, y) { return this.occ().has(tileKey(x, y)) || OB.blockingAt(this, x, y); }
  at(x, y) { return this.occ().get(tileKey(x, y)) || null; }
  adjacentUnits(e) {
    const out = [];
    for (const [dx, dy] of DIRS8) { const o = this.at(e.x + dx, e.y + dy); if (o && o.kind === 'unit') out.push(o); }
    return out;
  }
  tilesWithin(a, R) {
    const out = [];
    for (let y = a.y - R; y <= a.y + R; y++) for (let x = a.x - R; x <= a.x + R; x++) if (this.topo.onBoard(x, y)) out.push({ x, y });
    return out;
  }
  allTiles() { const out = []; for (let y = 0; y < C.SIZE; y++) for (let x = 0; x < C.SIZE; x++) if (this.topo.onBoard(x, y)) out.push({ x, y }); return out; }
  laneMonoFaction(u) {
    const id = this.laneOf(u);
    if (!id) return false;
    const f = this.faction(u);
    return this.unitsInLane(id).filter((x) => this.allied(x.owner, u.owner)).every((x) => this.faction(x) === f);
  }
  laneOutnumbered(u) {
    const id = this.laneOf(u);
    if (!id) return false;
    const list = this.unitsInLane(id);
    return list.filter((x) => this.allied(x.owner, u.owner)).length < list.filter((x) => this.foes(x.owner, u.owner)).length;
  }
  blockedFn(except = null) {
    const o = this.occ();
    const bound = OB.voidBound(this, except); // a Threat Identity never leaves the Void
    return (x, y) => { const e = o.get(tileKey(x, y)); return (!!e && e !== except) || OB.blockingAt(this, x, y) || (bound && !this.isVoid(x, y)); };
  }
  // Event Objects (official rules 3.14): run an Object's entry effects for the Identity entering it.
  runObjectOps(o, u, ops) {
    const d = this.def(o.cardId);
    FX.runOps(this, ops, { p: u.owner, self: u, bearer: null, targets: [], kind: 'event', name: d.name, cardId: d.id, iid: o.iid });
  }

  // ---- statistics (GDD 18.23) ------------------------------------------------
  printed(e, k) { const d = this.def(e.cardId); return (d.stats && d.stats[k]) || 0; }
  stat(e, k) {
    const c = this.cache();
    const byIid = c.stat[k] || (c.stat[k] = new Map()); // one map per statistic: no key strings on a hit
    const hit = byIid.get(e.iid);
    if (hit !== undefined) return hit;
    const key = e.iid + ':' + k;
    if (this._depth.has(key)) return this.printed(e, k);
    this._depth.add(key);
    let set = null, flat = 0, pct = 0, lo = null, hi = null;
    for (const m of e.mods) {
      if (m.k !== 'stat' || m.stat !== k) continue;
      if (m.set != null) set = m.set;
      flat += m.n || 0; pct += m.pct || 0;
    }
    const seen = new Set();
    for (const { fx, src } of this.staticFx('stat')) {
      if (fx.stat !== k) continue;
      if (!this.fxApplies(fx, src, e)) continue;
      if (fx.unique) { if (seen.has(fx.unique)) continue; seen.add(fx.unique); }
      if (fx.set != null) set = fx.set;
      flat += fx.n || 0; pct += fx.pct || 0;
      if (fx.basePct) flat += Math.floor((this.printed(e, k) * fx.basePct) / 100); // "multiply base stats", rounded down
      if (fx.min != null) lo = Math.max(lo == null ? -Infinity : lo, fx.min);
      if (fx.max != null) hi = Math.min(hi == null ? Infinity : hi, fx.max);
    }
    const rv = this.custom[k];
    if (rv && this.def(e.cardId).type === 'Identity') { if (k === 'sp' || k === 'bp') pct += rv; else flat += rv; }
    // printed -> base replacement -> flat -> combined % -> min/max -> round once
    let v = (set != null ? set : this.printed(e, k)) + flat;
    v *= 1 + pct / 100;
    if (lo != null) v = Math.max(v, lo);
    if (hi != null) v = Math.min(v, hi);
    v = Math.max(0, roundHalfAway(v));
    this._depth.delete(key);
    byIid.set(e.iid, v);
    return v;
  }
  modBreakdown(e, k) {
    const out = [];
    for (const m of e.mods) if (m.k === 'stat' && m.stat === k) out.push({ label: m.label || 'Effect', n: m.n || 0, pct: m.pct || 0 });
    const seen = new Set();
    for (const { fx, src } of this.staticFx('stat')) {
      if (fx.stat !== k || !this.fxApplies(fx, src, e)) continue;
      if (fx.unique) { if (seen.has(fx.unique)) continue; seen.add(fx.unique); }
      out.push({ label: this.def(src.cardId).name, n: fx.n || 0, pct: fx.pct || 0 });
    }
    const rv = this.custom[k];
    if (rv && this.def(e.cardId).type === 'Identity') out.push({ label: 'Custom rules', n: k === 'sp' || k === 'bp' ? 0 : rv, pct: k === 'sp' || k === 'bp' ? rv : 0 });
    return out;
  }
  maxBp(e) { return this.stat(e, 'bp'); }
  curBp(e) { return Math.max(0, this.maxBp(e) - (e.dmg || 0)); }
  curMp(u) { return Math.max(0, this.stat(u, 'mp') + (u.mpBonus || 0) - u.mpSpent); }
  apLeft(u) { return Math.max(0, this.stat(u, 'ap') - u.apUsed); }
  doomed(e) { return !this.gone(e) && this.curBp(e) <= 0; }
  hasMod(e, k) { return !!(e && e.mods && e.mods.some((m) => m.k === k)); }
  capacity(st) {
    let n = (this.def(st.cardId).housing || 0) + (this.custom.housing || 0);
    for (const m of st.mods) if (m.k === 'housing') n += m.n;
    const seen = new Set();
    for (const { fx, src } of this.staticFx('housing')) {
      if (!this.fxApplies(fx, src, st)) continue;
      if (fx.unique) { if (seen.has(fx.unique)) continue; seen.add(fx.unique); }
      n += fx.n || 0;
    }
    return Math.max(0, n);
  }
  housed(st) { return this.allUnits().filter((u) => u.house === st.iid); }

  // ---- ability sources ---------------------------------------------------------
  sources() {
    const out = [];
    for (const u of this.allUnits()) {
      const d = this.def(u.cardId);
      out.push({ kind: 'unit', iid: u.iid, owner: u.owner, cardId: u.cardId, anchor: u, abilities: d.abilities || [] });
      const sh = !u.token && (d.shared && d.shared.parts ? d.shared.parts : null);
      if (sh) out.push({ kind: 'unit', iid: u.iid, owner: u.owner, cardId: u.cardId, anchor: u, abilities: sh, key: 'sh' });
      if (u.eq) { const ed = this.def(this.s.inst[u.eq].cardId); out.push({ kind: 'equip', iid: u.eq, owner: u.owner, cardId: ed.id, anchor: u, bearer: u, abilities: ed.abilities || [] }); }
      if (u.cons) { const cd = this.def(this.s.inst[u.cons].cardId); if (cd.abilities) out.push({ kind: 'cons', iid: u.cons, owner: u.owner, cardId: cd.id, anchor: u, bearer: u, abilities: cd.abilities }); }
    }
    for (const st of this.allStructs()) {
      const d = this.def(st.cardId);
      out.push({ kind: 'struct', iid: st.iid, owner: st.owner, cardId: st.cardId, anchor: st, lane: st.lane, abilities: d.abilities || [] });
    }
    for (const l of Object.values(this.s.lanes)) {
      if (!l.zone) continue;
      const d = this.def(l.zone.cardId);
      out.push({ kind: 'zone', iid: l.zone.iid, owner: l.zone.owner, cardId: d.id, anchor: null, lane: l.id, abilities: d.abilities || [] });
    }
    for (const ev of this.s.events) {
      const d = this.def(ev.cardId);
      out.push({ kind: 'event', iid: ev.iid, owner: ev.owner, cardId: d.id, anchor: null, abilities: d.abilities || [] });
    }
    for (const o of this.s.objects || []) {
      if (o.kind === 'sign') continue;
      const d = this.def(o.cardId);
      if (d.abilities && d.abilities.length) out.push({ kind: 'object', iid: o.iid, owner: o.owner, cardId: d.id, anchor: null, obj: o, abilities: d.abilities });
    }
    return out;
  }
  staticFx(k) {
    const c = this.cache();
    if (!c.fx) {
      c.fx = {};
      for (const src of this.sources()) {
        src.abilities.forEach((ab, ai) => {
          if (ab.kind !== 'static') return;
          (ab.fx || []).forEach((fx, fi) => { (c.fx[fx.k] = c.fx[fx.k] || []).push({ fx, src, key: `${src.iid}:${src.key || ''}${ai}:${fi}` }); });
        });
      }
    }
    return c.fx[k] || [];
  }
  srcCtx(src) {
    return { p: src.owner, self: src.anchor || null, bearer: src.bearer || null, lane: src.lane || null, cardId: src.cardId, name: this.def(src.cardId).name, kind: src.kind, obj: src.obj || null };
  }
  defaultTo(src) {
    if (src.kind === 'zone') return { side: 'ally', lane: 'this' };
    if (src.kind === 'event' || src.kind === 'object') return { side: 'any' };
    if (src.kind === 'equip' || src.kind === 'cons') return 'bearer';
    return 'self';
  }
  selHas(sel, ctx, x) {
    if (typeof sel === 'string') {
      if (sel === 'self') return x === ctx.self;
      if (sel === 'bearer') return x === (ctx.bearer || ctx.self);
      return false;
    }
    const kind = sel.kind || 'unit';
    if (kind !== 'any' && x.kind !== kind) return false;
    const side = sel.side || 'any';
    if (side === 'enemy' && !this.foes(x.owner, ctx.p)) return false;
    if (side === 'ally' && !this.allied(x.owner, ctx.p)) return false;
    if (side === 'own' && x.owner !== ctx.p) return false;
    if (!sel.includeSelf && ctx.self && x === ctx.self) return false;
    const anchor = sel.of === 'bearer' ? ctx.bearer : ctx.self;
    if (sel.within != null) { if (!anchor || cheb(anchor, x) > sel.within) return false; }
    if (sel.lane) {
      const lane = sel.lane === 'this' ? ctx.lane || (anchor && this.laneOf(anchor)) : anchor && this.laneOf(anchor);
      if (!lane || this.laneOf(x) !== lane) return false;
    }
    if (sel.faction) { const f = sel.faction === 'same' ? this.faction(ctx.self) : sel.faction; if (this.faction(x) !== f) return false; }
    if (sel.cls && this.def(x.cardId).cls !== sel.cls) return false;
    if (sel.element && !this.laneElements(this.laneOf(x)).includes(sel.element)) return false;
    if (sel.when && !FX.evalWhen(this, sel.when, { ...ctx, subj: x })) return false;
    return true;
  }
  fxApplies(fx, src, e, tgt = null) {
    const ctx = this.srcCtx(src);
    if (!this.selHas(fx.to || this.defaultTo(src), ctx, e)) return false;
    if (fx.srcWhen && !(ctx.self && FX.evalWhen(this, fx.srcWhen, { ...ctx, subj: ctx.self }))) return false;
    if (fx.when && !FX.evalWhen(this, fx.when, { ...ctx, subj: e, tgt })) return false;
    return true;
  }
  firstUsed(key) { return this.s.flags[key] === this.s.turn; }
  useFirst(key) { this.s.flags[key] = this.s.turn; }

  // ---- modifiers ------------------------------------------------------------------
  addMod(e, m) {
    if (!e || this.gone(e)) return;
    if (m.k === 'stat' && !m.n && !m.pct && m.set == null) return;
    if ((m.k === 'root' || m.k === 'stun') && this.immune(e, m.k)) { this.log(`${this.cname(e)} is immune to that.`); return; }
    m.id = 'm' + ++this.s.seq;
    if (m.bad == null) m.bad = m.k === 'stat' ? (m.n || 0) < 0 || (m.pct || 0) < 0 : false;
    e.mods.push(m);
    this.dirty();
    this.emit({ t: 'mod', target: refOf(e), k: m.k, stat: m.stat, n: m.n, label: m.label, bad: m.bad });
  }
  removeMods(e, pred) {
    const before = e.mods.length;
    e.mods = e.mods.filter((m) => !pred(m));
    if (e.mods.length !== before) this.dirty();
  }
  cleanse(e) { const n = e.mods.filter((m) => m.bad).length; this.removeMods(e, (m) => m.bad); this.emit({ t: 'cleanse', target: refOf(e) }); return n; }
  immune(e, what) {
    for (const { fx, src } of this.staticFx('immune')) if ((fx.what === what || fx.what === 'all') && this.fxApplies(fx, src, e)) return true;
    return false;
  }
  expire(pred) {
    for (const e of [...this.allUnits(), ...this.allStructs()]) this.removeMods(e, (m) => m.expire && pred(m.expire, e));
  }
  // Every timed effect: modifiers, survival protection and battlefield Events (GDD 18.27).
  expireTimed(pred) {
    const s = this.s;
    this.expire(pred);
    for (const Q of s.players) Q.survival = Q.survival.filter((sv) => !(sv.expire && pred(sv.expire)));
    for (const Q of s.players) if (Q.revealed) Q.revealed = Q.revealed.filter((r) => !(r.expire && pred(r.expire)));
    s.events = s.events.filter((ev) => {
      if (!ev.expire || !pred(ev.expire)) return true;
      this.toDiscard(ev.iid);
      this.log(`${this.def(ev.cardId).name} ends.`, 'event');
      this.emit({ t: 'eventEnd', cardId: ev.cardId });
      return false;
    });
  }

  // ---- triggers -------------------------------------------------------------------
  fire(on, data) {
    if (this.s.over) return;
    for (const src of this.sources()) {
      src.abilities.forEach((ab, ai) => {
        if (ab.kind !== 'trigger') return;
        const ons = Array.isArray(ab.on) ? ab.on : [ab.on];
        if (!ons.includes(on)) return;
        if (!this.whoMatches(ab, src, data, on)) return;
        const ctx = this.srcCtx(src);
        const tgt = this.entityRef(data.target) || this.entityRef(data.source);
        const subj = ctx.bearer || ctx.self || this.entityRef(data.unit) || data.snapshot || null;
        if (ab.when && !(subj && FX.evalWhen(this, ab.when, { ...ctx, ev: data, subj, tgt }))) return;
        if (ab.ev && !this.evMatches(ab.ev, src, data)) return;
        const lkey = ab.limitKey ? `${src.iid}:${ab.limitKey}` : `${src.iid}:${src.key || ''}${ai}`;
        if (ab.limit && !this.limitOk(ab.limit, lkey, src)) return;
        if (ab.limit) this.useLimit(ab.limit, lkey, src);
        this.s.trigQ.push({ owner: src.owner, cardId: src.cardId, ab, ctx: { p: ctx.p, self: refOf(ctx.self), bearer: refOf(ctx.bearer), lane: ctx.lane, ev: data, name: ab.name || ctx.name, cardId: src.cardId, kind: src.kind } });
      });
    }
  }
  whoMatches(ab, src, d, on) {
    const PLAYER_EVENTS = ['turnStart', 'turnEnd', 'play', 'capture', 'zone', 'build', 'destroy', 'eliminate'];
    if (PLAYER_EVENTS.includes(on) && ab.who !== 'self') {
      const who = ab.who || 'controller';
      if (who === 'controller') return d.p === src.owner;
      if (who === 'opponent') return d.p != null && this.foes(d.p, src.owner);
      if (who === 'ally') return d.p != null && this.allied(d.p, src.owner);
      return true;
    }
    if (on === 'build' || on === 'zone' || on === 'destroy') return d.iid === src.iid;
    const subjId = d.unit != null ? d.unit : d.struct;
    const subj = this.entityRef(subjId) || d.snapshot || null;
    const anchor = src.bearer || src.anchor;
    const subjOwner = subj ? subj.owner : d.owner;
    const who = ab.who || (src.kind === 'equip' || src.kind === 'cons' ? 'bearer' : src.kind === 'zone' ? 'ally' : 'self');
    if ((who === 'self' || who === 'bearer') && !(anchor && subjId === anchor.iid)) return false;
    if (who === 'ally' && !(subjOwner != null && this.allied(subjOwner, src.owner) && (!anchor || subjId !== anchor.iid))) return false;
    if (who === 'allyOrSelf' && !(subjOwner != null && this.allied(subjOwner, src.owner))) return false;
    if (who === 'enemy' && !(subjOwner != null && this.foes(subjOwner, src.owner))) return false;
    if (ab.sameFaction && !(subj && anchor && this.def(subj.cardId).faction === this.faction(anchor))) return false;
    const inLaneDefault = src.kind === 'zone';
    if ((ab.inLane || (inLaneDefault && ab.inLane !== false)) && subj) {
      const lane = src.lane || (anchor && this.laneOf(anchor));
      if (!lane || this.laneOf(subj) !== lane) return false;
    }
    if (ab.near != null && subj && anchor) {
      const near = ab.near === 'rp' ? (anchor.kind === 'unit' ? this.stat(anchor, 'rp') : 0) : ab.near;
      if (cheb(subj, anchor) > near) return false;
    }
    return true;
  }
  evMatches(f, src, d) {
    const anchor = src.bearer || src.anchor;
    for (const k of Object.keys(f)) {
      const v = f[k];
      switch (k) {
        case 'minSteps': if (!(d.steps >= v)) return false; break;
        case 'adjEnemyAfter': if (!!d.adjEnemyAfter !== v) return false; break;
        case 'adjAllyAfter': if (!!d.adjAllyAfter !== v) return false; break;
        case 'usedAllAp': if (!!d.usedAllAp !== v) return false; break;
        case 'byEnemy': if ((d.sourceP != null && this.foes(d.sourceP, src.owner)) !== v) return false; break;
        case 'byEnemyUnit': { const si = d.source && this.s.inst[d.source]; if (!!(si && d.sourceUnit && this.foes(si.owner, src.owner)) !== v) return false; break; }
        case 'kind': if (d.kind !== v) return false; break;
        case 'ability': if ((d.kind === 'ability') !== v) return false; break;
        case 'attack': if ((d.kind === 'attack') !== v) return false; break;
        case 'tgtEnemyUnit': { const t = this.entityRef(d.target); if (!!(t && t.kind === 'unit' && this.foes(t.owner, src.owner)) !== v) return false; break; }
        case 'tgtStruct': { const t = this.entityRef(d.target); if (!!(t && t.kind === 'struct') !== v) return false; break; }
        case 'moved': if (!!d.moved !== v) return false; break;
        case 'viaSelf': if ((d.struct === src.iid) !== v) return false; break;
        case 'endNear': { const u = this.entityRef(d.unit); if (!u || !anchor || cheb(u, anchor) > v) return false; break; }
        case 'type': if (d.type !== v) return false; break;
        case 'actSpentMin': if (!(d.actSpent >= v)) return false; break;
        case 'sameLane': { const u = this.entityRef(d.unit); if (!u || !anchor || (this.laneOf(u) === this.laneOf(anchor)) !== v) return false; break; }
        case 'ranged': if (!!d.ranged !== v) return false; break;
        case 'consumable': if ((d.kind === 'consumable') !== v) return false; break;
        case 'tgtEquipped': { const t = this.entityRef(d.target); if (!!(t && t.eq) !== v) return false; break; }
        case 'tgtDamagedByAlly': {
          const t = this.entityRef(d.target);
          if (!t || t.kind !== 'unit') return false;
          const by = (t.hitBy || []).filter((id) => id !== d.unit && this.unitAllied(id, src.owner));
          if ((by.length > 0) !== v) return false;
          break;
        }
        case 'minAmount': if (!(d.amount >= v)) return false; break;
        case 'faction': { const u = this.entityRef(d.unit) || d.snapshot; if (!u || this.def(u.cardId).faction !== v) return false; break; }
        case 'token': { const u = this.entityRef(d.unit); if (!!(u && u.token) !== v) return false; break; }
        case 'enemyTargeted': {
          const any = (d.targets || []).some((r) => { const t = this.entityRef(r); return t && t.kind === 'unit' && this.foes(t.owner, src.owner); });
          if (any !== v) return false;
          break;
        }
        case 'cardType': if (d.type !== v) return false; break;
        case 'tgtOtherAlly': { const t = this.entityRef(d.target); if (!!(t && t.kind === 'unit' && t !== anchor && this.allied(t.owner, src.owner)) !== v) return false; break; }
        case 'viaSelf': if ((d.struct === src.iid) !== v) return false; break;
        default: break;
      }
    }
    return true;
  }
  limitOk(limit, key, src) {
    const v = this.s.limits[key];
    if (limit === 'turn') return v !== this.s.turn;
    if (limit === 'match') return v == null;
    if (limit === 'act') { const u = src.bearer || src.anchor; return !(u && v === `${this.s.turn}:${u.actCount}`); }
    if (limit === 'round') return v !== this.s.round;
    return true;
  }
  useLimit(limit, key, src) {
    if (!limit) return;
    if (limit === 'turn') this.s.limits[key] = this.s.turn;
    else if (limit === 'match') this.s.limits[key] = 1;
    else if (limit === 'act') { const u = src.bearer || src.anchor; this.s.limits[key] = u ? `${this.s.turn}:${u.actCount}` : this.s.turn; }
    else if (limit === 'round') this.s.limits[key] = this.s.round;
  }
  flushTriggers() {
    let guard = 0;
    while (this.s.trigQ.length && !this.s.over) {
      if (++guard > C.STACK_LOOP_GUARD) { this.s.trigQ = []; this.noContest('A repeating effect could not be resolved safely.'); return; }
      // Controllers in turn order from the active player; stable within a controller.
      const q = this.s.trigQ;
      const n = this.s.players.length;
      const order = (p) => (p - this.s.active + n) % n;
      let bi = 0;
      for (let i = 1; i < q.length; i++) if (order(q[i].owner) < order(q[bi].owner)) bi = i;
      const [t] = q.splice(bi, 1);
      let self = this.entityRef(t.ctx.self);
      if (t.ctx.self && !self) {
        const ev = t.ctx.ev;
        const mine = ev && ev.snapshot && ((t.ctx.self.u != null && ev.unit === t.ctx.self.u) || (t.ctx.self.s != null && ev.struct === t.ctx.self.s));
        if (mine) self = { ...ev.snapshot, snapshot: true };
        else continue; // source left play
      }
      const ctx = { ...t.ctx, self, bearer: this.entityRef(t.ctx.bearer), targets: [] };
      // A Reaction with an MP cost (Don't Look Away, Sinking Soil) is used whenever its Identity
      // can pay; it is skipped otherwise, and a stunned Identity cannot react.
      if (t.ab.cost) {
        if (!self || self.kind !== 'unit' || self.snapshot || this.doomed(self) || this.hasMod(self, 'stun') || this.curMp(self) < t.ab.cost) continue;
        this.spendMp(self, t.ab.cost);
        this.log(`${this.cname(self)} reacts: ${t.ab.name} (${t.ab.cost} MP).`, 'ability');
      }
      this.emit({ t: 'trigger', name: t.ab.name, cardId: t.cardId, p: t.owner, source: t.ctx.self });
      FX.runOps(this, t.ab.ops || [], ctx);
      this.settleDefeats();
    }
  }

  // ---- damage, healing and resources (GDD 18.12 / 18.24) -----------------------
  damage(t, amount, info = {}) {
    if (!t || this.gone(t) || this.s.over) return 0;
    amount = Math.max(0, Math.round(amount || 0));
    // Fundamental restriction: a player never damages their own (or an ally's) Structures.
    if (t.kind === 'struct' && info.p != null && this.allied(info.p, t.owner)) return 0;
    if (amount <= 0) return 0;
    if (t.kind === 'unit' && info.kind === 'attack' && !info.redirected) {
      const g = this.guardianFor(t, info);
      if (g) return this.damage(g, amount, { ...info, redirected: true });
    }
    const srcUnit = info.source ? this.unit(info.source) : null;
    const before = this.curBp(t);
    let reduce = 0, floor = 0;
    for (const m of t.mods) if (m.k === 'guard') reduce += m.n;
    for (const { fx, src, key } of this.staticFx('defense')) {
      if (fx.ranged && !info.ranged) continue;
      if (fx.attackOnly && !(info.kind === 'attack' || info.kind === 'retaliation')) continue;
      if (fx.enemyOnly && !(info.p != null && this.foes(info.p, t.owner))) continue;
      if (!this.fxApplies(fx, src, t, srcUnit)) continue;
      const fk = key + ':' + t.iid;
      if (fx.first) { if (this.firstUsed(fk)) continue; this.useFirst(fk); }
      reduce += fx.n || 0;
      if (fx.floor && (fx.n || 0) > 0) floor = Math.max(floor, fx.floor);
    }
    // "Cannot reduce incoming damage" (a Zone's rule): only increases still count.
    if (reduce > 0 && this.staticFx('noReduce').some(({ fx, src }) => this.fxApplies(fx, src, t, srcUnit))) { reduce = 0; floor = 0; }
    let dealt = Math.max(0, amount - reduce);
    if (floor) dealt = Math.max(dealt, Math.min(amount, floor)); // "to a minimum of N"

    for (const m of t.mods) {
      if (m.k !== 'shield' || dealt <= 0) continue;
      const a = Math.min(m.n, dealt); m.n -= a; dealt -= a;
    }
    t.mods = t.mods.filter((m) => !(m.k === 'shield' && m.n <= 0));
    this.dirty();
    if (dealt <= 0) { this.prevention(t, amount, 0, before); this.emit({ t: 'block', target: refOf(t), amount, kind: info.kind }); return 0; }
    if (t.kind === 'unit' && this.curBp(t) - dealt <= 0) dealt = this.lethalCheck(t, dealt);
    t.dmg = (t.dmg || 0) + dealt;
    this.prevention(t, amount, dealt, before);
    if (srcUnit) { t.lastHitBy = srcUnit.iid; }
    if (info.p != null) t.lastHitP = info.p;
    t.lastHitKind = info.kind || 'effect';
    if (t.kind === 'unit' && dealt > 0) {
      const bp = this.curBp(t);
      if (bp > 0 && bp * 10 <= this.maxBp(t)) t.low = 1; // GP27: down to a tenth or less
      if (this.s.active != null && this.foes(this.s.active, t.owner)) t.hurtOn = this.s.turn; // GP33
    }
    if (t.kind === 'unit') {
      if (t.hitTurn !== this.s.turn) { t.hitTurn = this.s.turn; t.hitBy = []; }
      if (srcUnit && !t.hitBy.includes(srcUnit.iid)) t.hitBy.push(srcUnit.iid);
    }
    if (srcUnit) srcUnit.dealtTurn = this.s.turn;
    this.dirty();
    if (info.p != null) this.s.stats[info.p].dmgDealt += dealt;
    this.s.stats[t.owner].dmgTaken += dealt;
    if (info.p != null && info.card) this.contrib(info.p, info.card, info.iid);
    if (srcUnit) this.contrib(srcUnit.owner, srcUnit.cardId, srcUnit.iid);
    this.emit({ t: 'damage', target: refOf(t), amount: dealt, raw: amount, kind: info.kind, source: info.source || null, p: info.p, bp: this.curBp(t), lethal: this.curBp(t) <= 0 });
    const data = { unit: t.kind === 'unit' ? t.iid : null, struct: t.kind === 'struct' ? t.iid : null, target: t.iid, source: info.source || null, sourceUnit: !!srcUnit, sourceP: info.p, amount: dealt, kind: info.kind, ranged: !!info.ranged };
    if (t.kind === 'unit') this.fire('damage', data);
    else this.fire('structDamage', data);
    if (srcUnit) this.fire('dealt', { unit: srcUnit.iid, target: t.iid, amount: dealt, kind: info.kind, ranged: !!info.ranged });
    return dealt;
  }
  // Guardian's Devotion: a friendly Identity adjacent to the attacked one takes the attack's
  // damage in its place, paying the Reaction's MP, once per turn.
  guardianFor(t, info) {
    for (const g of this.adjacentUnits(t)) {
      if (g === t || !this.allied(g.owner, t.owner) || this.doomed(g) || this.hasMod(g, 'stun')) continue;
      if (info.source != null && g.iid === info.source) continue;
      const ab = (this.def(g.cardId).abilities || []).find((a) => a.kind === 'static' && a.fx.some((f) => f.k === 'guardian'));
      if (!ab) continue;
      const fx = ab.fx.find((f) => f.k === 'guardian');
      const key = `${g.iid}:guardian`;
      if (!this.limitOk('turn', key, { anchor: g }) || this.curMp(g) < (fx.mp || 0)) continue;
      this.useLimit('turn', key, { anchor: g });
      this.spendMp(g, fx.mp || 0);
      this.log(`${this.cname(g)} takes the blow meant for ${this.cname(t)} (${ab.name}, ${fx.mp || 0} MP).`, 'ability');
      this.emit({ t: 'trigger', name: ab.name, cardId: g.cardId, p: g.owner, source: refOf(g) });
      return g;
    }
    return null;
  }
  // GP32 / GP34: damage that effects kept off (actual BP only, never overkill), credited to
  // the side that owns the protected card; a hit that would have been lethal and was not.
  prevention(t, amount, dealt, before) {
    const stopped = Math.min(amount, before) - Math.min(dealt, before);
    if (stopped > 0) this.feat(t.owner, 'prevented', stopped);
    if (t.kind === 'unit' && amount >= before && before > 0 && this.curBp(t) > 0) this.feat(t.owner, 'lethalSaves');
  }
  lethalCheck(u, dealt) {
    for (const { fx, src, key } of this.staticFx('lastStand')) {
      if (!this.fxApplies(fx, src, u)) continue;
      const fk = key + ':' + u.iid;
      if (this.firstUsed(fk)) continue;
      this.useFirst(fk);
      this.log(`${this.cname(u)} refuses to fall (${this.def(src.cardId).name}).`, 'combat');
      this.emit({ t: 'endure', target: refOf(u), name: fx.label || 'Last Stand' });
      return Math.max(0, this.curBp(u) - (fx.keep || 1));
    }
    if (u.cons) {
      const cd = this.def(this.s.inst[u.cons].cardId);
      if (cd.auto === 'lethal') {
        const cid = u.cons;
        u.cons = null;
        this.toDiscard(cid);
        const keep = Math.max(1, Math.round(this.maxBp(u) * (cd.autoPct || 0.5)));
        this.log(`${cd.name} saves ${this.cname(u)}!`, 'combat');
        this.emit({ t: 'consumeFx', unit: u.iid, cardId: cd.id, auto: true });
        this.s.stats[u.owner].consumables++;
        this.useCard(u.owner, cd.id, cid);
        return Math.max(0, this.curBp(u) - keep);
      }
    }
    return dealt;
  }
  heal(u, n, info = {}) {
    if (!u || this.gone(u) || u.kind !== 'unit') return 0;
    if (this.hasMod(u, 'noHeal') || this.staticFx('noHeal').some(({ fx, src }) => this.fxApplies(fx, src, u))) return 0;
    let amt = n;
    if (info.kind === 'consumable') amt += this.healBonus(u, 'bp');
    const cut = u.mods.find((m) => m.k === 'healCut');
    if (cut) { amt -= cut.n; this.removeMods(u, (m) => m === cut); }
    amt = Math.max(0, Math.min(amt, u.dmg || 0));
    if (amt <= 0) return 0;
    u.dmg -= amt;
    this.dirty();
    if (u.low && this.curBp(u) >= this.maxBp(u)) { u.low = 0; u.notToday = 1; } // GP27: brought back to full
    if (info.p != null) { this.s.stats[info.p].healed += amt; if (info.card) this.contrib(info.p, info.card, info.iid); }
    this.emit({ t: 'heal', target: refOf(u), amount: amt, bp: this.curBp(u) });
    this.fire('heal', { unit: u.iid, amount: amt, kind: info.kind });
    return amt;
  }
  healBonus(u, what) {
    let n = 0;
    for (const { fx, src, key } of this.staticFx('healBonus')) {
      if (!this.fxApplies(fx, src, u)) continue;
      const fk = key + ':' + u.iid + ':' + what;
      if (fx.first) { if (this.firstUsed(fk)) continue; this.useFirst(fk); }
      n += what === 'mp' ? fx.mp || 0 : fx.n || 0;
    }
    return n;
  }
  repair(st, n) {
    if (!st || this.gone(st) || st.kind !== 'struct') return 0;
    const amt = Math.max(0, Math.min(n, st.dmg || 0));
    if (!amt) return 0;
    st.dmg -= amt;
    this.dirty();
    this.emit({ t: 'heal', target: refOf(st), amount: amt, bp: this.curBp(st) });
    return amt;
  }
  restoreMp(u, n, info = {}) {
    if (!u || this.gone(u)) return 0;
    if (this.staticFx('noMpRestore').some(({ fx, src }) => this.fxApplies(fx, src, u))) return 0; // only natural recovery
    let amt = n;
    if (info.kind === 'consumable') amt += this.healBonus(u, 'mp');
    const before = this.curMp(u);
    u.mpSpent = Math.max(0, u.mpSpent - amt); // restoring fills the pool; a natural-recovery bonus stays apart
    this.dirty();
    const got = this.curMp(u) - before;
    if (got > 0) this.emit({ t: 'mp', target: refOf(u), amount: got, mp: this.curMp(u) });
    return got;
  }
  drainMp(u, n) {
    if (!u || this.gone(u)) return 0;
    const take = Math.min(n, this.curMp(u));
    if (take <= 0) return 0;
    u.mpSpent += take;
    this.dirty();
    this.emit({ t: 'mp', target: refOf(u), amount: -take, mp: this.curMp(u) });
    return take;
  }
  spendMp(u, n) {
    if (n <= 0) return;
    u.mpSpent += n;
    u.actSpent = (u.actSpent || 0) + n;
    this.dirty();
    this.fire('mpSpent', { unit: u.iid, n, actSpent: u.actSpent });
    if (this.curMp(u) === 0) this.fire('mpZero', { unit: u.iid });
  }
  grantSteps(u, n, why) {
    if (!u || this.gone(u)) return;
    u.steps = (u.steps || 0) + n;
    const P = this.s.players[u.owner];
    u.stepsUntil = this.s.active === u.owner ? P.turnsStarted : P.turnsStarted + 1;
    this.dirty();
    this.emit({ t: 'steps', target: refOf(u), n, why });
  }
  refreshUnit(u) {
    u.mpSpent = 0; u.apUsed = 0; u.moved = false; u.combat = false; u.actState = 'ready';
    if (this.s.activeUnit === u.iid) this.s.activeUnit = null;
    this.dirty();
    this.emit({ t: 'refresh', target: refOf(u) });
  }
  addSurvival(p, expire, name) {
    this.s.players[p].survival.push({ expire, name });
    this.log(`${this.pname(p)} is sustained by ${name}.`, 'event');
    this.dirty();
  }

  // ---- displacement ------------------------------------------------------------------
  forcedBlocked(u, info) {
    const enemy = info.p != null && this.foes(info.p, u.owner);
    if (!enemy) return { blocked: false, reduce: 0 };
    if (this.immune(u, 'forced')) return { blocked: true, why: 'immune' };
    for (const { fx, src } of this.staticFx('refuse')) {
      if (this.fxApplies(fx, src, u) && this.curMp(u) >= (fx.mp || 1)) {
        this.spendMp(u, fx.mp || 1);
        this.log(`${this.cname(u)} spends ${fx.mp || 1} MP to hold its ground.`);
        return { blocked: true, why: 'refuse' };
      }
    }
    let reduce = 0;
    for (const { fx, src, key } of this.staticFx('forcedReduce')) {
      if (!this.fxApplies(fx, src, u)) continue;
      const fk = key + ':' + u.iid;
      if (fx.first) { if (this.firstUsed(fk)) continue; this.useFirst(fk); }
      reduce += fx.n || 1;
    }
    return { blocked: false, reduce };
  }
  displace(u, anchor, n, mode, info = {}) {
    if (!u || this.gone(u) || this.doomed(u)) return 0; // a defeated target is not displaced (GDD 18.24)
    const fb = this.forcedBlocked(u, info);
    if (fb.blocked) { this.emit({ t: 'resist', target: refOf(u) }); return 0; }
    n = Math.max(0, n - (fb.reduce || 0));
    let dx = Math.sign(u.x - anchor.x), dy = Math.sign(u.y - anchor.y);
    if (mode === 'toward') { dx = -dx; dy = -dy; }
    if (!dx && !dy) return 0;
    const from = { x: u.x, y: u.y };
    const blocked = this.blockedFn(u);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const nx = u.x + dx, ny = u.y + dy;
      if (mode === 'toward' && cheb({ x: nx, y: ny }, anchor) < 1) break;
      if (!canStep(this.topo, blocked, u.x, u.y, nx, ny)) break; // as far as legally possible
      u.x = nx; u.y = ny; moved++;
    }
    if (!moved) { this.emit({ t: 'resist', target: refOf(u), blocked: true }); return 0; }
    OB.entered(this, u, [{ x: u.x, y: u.y }]);
    this.log(`${this.cname(u)} is moved ${moved} tile${moved === 1 ? '' : 's'} by an effect.`, 'move', { d: { src: refOf(u), card: u.cardId, from, to: { x: u.x, y: u.y }, by: info.source != null ? info.source : null } });
    this.dirty();
    this.emit({ t: 'forced', unit: u.iid, from, to: { x: u.x, y: u.y }, mode });
    const byEnemy = info.p != null && this.foes(info.p, u.owner);
    this.fire('forced', { unit: u.iid, sourceP: info.p, source: info.source, n: moved, byEnemy });
    if (info.source && byEnemy) this.fire('forcedEnemy', { unit: info.source, target: u.iid, n: moved });
    return moved;
  }
  relocate(u, tile, info = {}) {
    if (!u || this.gone(u) || !this.topo.onBoard(tile.x, tile.y) || this.occupied(tile.x, tile.y)) return false;
    if (OB.voidBound(this, u) && !this.isVoid(tile.x, tile.y)) { this.log(`${this.cname(u)} cannot leave the Void.`); return false; }
    if (info.p != null && this.foes(info.p, u.owner) && this.forcedBlocked(u, info).blocked) return false;
    const from = { x: u.x, y: u.y };
    u.x = tile.x; u.y = tile.y;
    this.dirty();
    this.emit({ t: 'blink', unit: u.iid, from, to: { x: u.x, y: u.y } });
    OB.entered(this, u, [tile]);
    this.log(`${this.cname(u)} is relocated.`, 'move', { d: { src: refOf(u), card: u.cardId, from, to: { x: u.x, y: u.y } } });
    this.fire('move', { unit: u.iid, from, to: tile, steps: cheb(from, tile), blink: true, adjEnemyAfter: this.adjacentUnits(u).some((x) => this.foes(x.owner, u.owner)) });
    return true;
  }
  swap(a, b, info = {}) {
    for (const u of [a, b]) if (info.p != null && this.foes(info.p, u.owner) && this.forcedBlocked(u, info).blocked) return false;
    if ((OB.voidBound(this, a) && !this.isVoid(b.x, b.y)) || (OB.voidBound(this, b) && !this.isVoid(a.x, a.y))) return false;
    const ax = a.x, ay = a.y;
    a.x = b.x; a.y = b.y; b.x = ax; b.y = ay;
    this.dirty();
    this.emit({ t: 'swap', a: a.iid, b: b.iid });
    this.log(`${this.cname(a)} and ${this.cname(b)} swap places.`, 'move', { d: { src: refOf(a), tgt: refOf(b), from: { x: b.x, y: b.y }, to: { x: a.x, y: a.y } } });
    return true;
  }

  // ---- cards ------------------------------------------------------------------------
  setZone(iid, zone) { if (this.s.inst[iid]) this.s.inst[iid].zone = zone; }
  toDiscard(iid) {
    const I = this.s.inst[iid];
    if (!I) return;
    if (I.token) { delete this.s.inst[iid]; return; }
    I.zone = 'discard';
    this.s.players[I.owner].discard.push(iid);
  }
  draw(p, n = 1) {
    if (p == null) { for (const q of this.alivePlayers()) this.draw(q, n); return 0; }
    const P = this.s.players[p];
    let drawn = 0;
    for (let i = 0; i < n; i++) {
      if (P.hand.length >= this.handSize()) break; // ordinary draw beyond capacity stops (GDD 18.27)
      if (!P.deck.length) {
        if (!P.discard.length) break; // both empty: draw what you can; no deck-out loss
        if (this.s.rules && this.s.rules.limitedDeck) break; // scenarios: the listed cards are all there is
        P.deck = this.shuffled(P.discard);
        P.discard = [];
        for (const x of P.deck) this.setZone(x, 'deck');
        this.log(`${P.name} shuffles their discard pile into a new deck.`);
        this.emit({ t: 'reshuffle', p });
        this.feat(p, 'reshuffles');
      }
      const iid = P.deck.pop();
      P.hand.push(iid);
      this.setZone(iid, 'hand');
      this.featCard(p, 'drawnC', iid);
      drawn++;
    }
    if (drawn) { this.feat(p, 'drawn', drawn); this.dirty(); this.emit({ t: 'draw', p, n: drawn, priv: P.hand.slice(-drawn) }); }
    return drawn;
  }
  discardRandom(p, n) {
    const P = this.s.players[p];
    for (let i = 0; i < n && P.hand.length; i++) {
      const j = Math.floor(this.rand() * P.hand.length);
      const [iid] = P.hand.splice(j, 1);
      const cid = this.s.inst[iid].cardId;
      this.featCard(p, 'discC', iid); this.feat(p, 'discarded');
      this.toDiscard(iid);
      this.emit({ t: 'discard', p, cardId: cid });
      this.log(`${P.name} discards ${this.cname(cid)}.`);
    }
    this.dirty();
  }
  recover(p, type, n) {
    const P = this.s.players[p];
    let got = 0;
    for (let i = P.discard.length - 1; i >= 0 && got < n; i--) {
      if (P.hand.length >= this.handSize()) break;
      const iid = P.discard[i];
      if (type && this.def(this.s.inst[iid].cardId).type !== type) continue;
      P.discard.splice(i, 1);
      P.hand.push(iid);
      this.setZone(iid, 'hand');
      got++;
      this.log(`${P.name} returns ${this.cname(this.s.inst[iid].cardId)} to their hand.`);
    }
    if (got) this.dirty();
    return got;
  }
  // Usage and contribution, per mechanical card and per card instance (the instance carries
  // the exact copy that earns card XP, 13.2). States saved before instance tracking lack the maps.
  useCard(p, cardId, iid = null) {
    const st = this.s.stats[p]; st.cardsUsed[cardId] = (st.cardsUsed[cardId] || 0) + 1;
    if (iid != null) { const m = st.instUse || (st.instUse = {}); m[iid] = (m[iid] || 0) + 1; }
  }
  contrib(p, cardId, iid = null) {
    const st = this.s.stats[p]; st.contrib[cardId] = (st.contrib[cardId] || 0) + 1;
    if (iid != null && this.s.inst[iid] && this.s.inst[iid].owner === p) { const m = st.instContrib || (st.instContrib = {}); m[iid] = (m[iid] || 0) + 1; }
  }

  // ---- units & structures ---------------------------------------------------------------------
  makeUnit(iid, p, x, y, extra = {}) {
    const u = {
      kind: 'unit', iid, cardId: this.s.inst[iid].cardId, owner: p, x, y, dmg: 0, mpSpent: 0, apUsed: 0,
      moved: false, combat: false, actState: 'ready', actCount: 0, actMoved: 0, actSpent: 0, steps: 0, stepsUntil: 0,
      eq: null, cons: null, house: null, assignedAt: null, unhousedAt: null, bornAt: ++this.s.seq,
      mods: [], summonedTurn: this.s.turn, summonLane: this.laneAt(x, y), lastActMoved: null, hitTurn: null, hitBy: [],
      atkTurn: null, atkBy: [], dealtTurn: null, enemyTargeted: false, ...extra,
    };
    this.s.units[iid] = u;
    this.setZone(iid, 'field');
    this.s.players[p].established = true;
    this.dirty();
    return u;
  }
  createToken(p, tokenId, anchor, lane) {
    if (this.unitsOf(p).filter((u) => u.token).length >= C.TOKEN_CAP) return null;
    const d = this.def(tokenId);
    if (!d) return null;
    const tile = this.nearestEmpty(anchor || this.homeAnchor(p), lane);
    if (!tile) return null;
    const iid = this.newInst(tokenId, p, 'field');
    this.s.inst[iid].token = true;
    this.makeUnit(iid, p, tile.x, tile.y, { token: true });
    this.emit({ t: 'summon', unit: iid, cardId: tokenId, p, x: tile.x, y: tile.y, token: true });
    this.log(`${this.pname(p)} creates a ${d.name} token.`);
    this.fire('summon', { unit: iid, p, token: true });
    return this.unit(iid);
  }
  homeAnchor(p) { const side = this.s.players[p].side; const l = this.topo.lanes.find((x) => x.side === side && x.index === 1); return this.laneCenter(l.id); }
  nearestEmpty(from, lane) {
    if (!from) return null;
    for (let r = 0; r <= 10; r++) {
      for (let y = from.y - r; y <= from.y + r; y++) for (let x = from.x - r; x <= from.x + r; x++) {
        if (Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) !== r) continue;
        if (!this.topo.onBoard(x, y) || this.occupied(x, y)) continue;
        if (lane && this.laneAt(x, y) !== lane) continue;
        return { x, y };
      }
    }
    return null;
  }
  attachFromHand(p, u, type) {
    const P = this.s.players[p];
    const slot = type === 'Equipment' ? 'eq' : 'cons';
    if (u[slot] || (u.token && type === 'Equipment')) return false;
    const iid = P.hand.find((x) => this.def(this.s.inst[x].cardId).type === type);
    if (!iid) return false;
    P.hand.splice(P.hand.indexOf(iid), 1);
    u[slot] = iid;
    this.setZone(iid, 'attached');
    this.dirty();
    this.emit({ t: 'attach', unit: u.iid, cardId: this.s.inst[iid].cardId, p, slot });
    this.log(`${P.name} attaches ${this.cname(this.s.inst[iid].cardId)} to ${this.cname(u)}.`);
    return true;
  }
  detach(u, slot) {
    for (const k of slot === 'any' ? ['eq', 'cons'] : [slot]) {
      if (!u[k]) continue;
      const iid = u[k];
      const cid = this.s.inst[iid] && this.s.inst[iid].cardId;
      u[k] = null;
      this.toDiscard(iid);
      this.emit({ t: 'detach', unit: u.iid, cardId: cid });
      this.log(`${this.cname(u)} loses ${cid ? this.cname(cid) : 'an attachment'}.`);
      this.fire('detach', { unit: u.iid, slot: k });
    }
    this.dirty();
  }
  removeUnit(u, how) {
    for (const k of ['eq', 'cons']) if (u[k]) { this.toDiscard(u[k]); u[k] = null; }
    delete this.s.units[u.iid];
    if (this.s.activeUnit === u.iid) this.s.activeUnit = null;
    if (how === 'hand') {
      const P = this.s.players[u.owner];
      if (u.token) delete this.s.inst[u.iid];
      else if (P.hand.length < this.handSize()) { P.hand.push(u.iid); this.setZone(u.iid, 'hand'); } else this.toDiscard(u.iid);
    } else if (how === 'discard') this.toDiscard(u.iid);
    else if (u.token) delete this.s.inst[u.iid];
    else this.setZone(u.iid, 'removed');
    this.dirty();
  }
  bounce(u) {
    this.log(`${this.cname(u)} returns to ${this.pname(u.owner)}'s hand.`);
    this.emit({ t: 'bounce', unit: u.iid, cardId: u.cardId });
    this.removeUnit(u, 'hand');
  }
  defeat(u) {
    const snapshot = { ...u, mods: [], kind: 'unit' };
    const killer = u.lastHitBy && this.unit(u.lastHitBy);
    this.log(`${this.cname(u)} is defeated.`, 'combat', { d: { src: refOf(u), card: u.cardId, at: { x: u.x, y: u.y }, by: u.lastHitBy || null } });
    this.emit({ t: 'defeat', unit: u.iid, cardId: u.cardId, x: u.x, y: u.y, p: u.owner, token: !!u.token });
    this.s.stats[u.owner].losses++;
    if (killer && this.foes(killer.owner, u.owner)) { this.s.stats[killer.owner].kills++; this.contrib(killer.owner, killer.cardId, killer.iid); }
    else if (u.lastHitP != null && this.foes(u.lastHitP, u.owner)) this.s.stats[u.lastHitP].kills++;
    const by = killer && this.foes(killer.owner, u.owner) ? killer.owner : u.lastHitP != null && this.foes(u.lastHitP, u.owner) ? u.lastHitP : null;
    if (by != null) {
      if (u.lastHitKind === 'retaliation') this.feat(by, 'retalKills');
      if (u.drained === this.s.turn) this.feat(by, 'exhausted');
    }
    if (killer && by === killer.owner && this.s.activeUnit === killer.iid) {
      if (killer.akAct !== killer.actCount) { killer.akAct = killer.actCount; killer.akN = 0; }
      if (++killer.akN === 3) this.feat(killer.owner, 'manyKills');
    }
    // Collect on-defeat triggers while the Identity (and its attachments) are still present;
    // they resolve afterwards against a snapshot of its last known state.
    this.fire('defeat', { unit: u.iid, snapshot, killer: killer ? killer.iid : null, owner: u.owner });
    this.removeUnit(u, 'discard');
    if (killer) this.fire('kill', { unit: killer.iid, victim: u.iid });
  }
  destroyStruct(st) {
    const lane = this.s.lanes[st.lane];
    const P = this.s.players[st.owner];
    this.log(`${this.cname(st)} is destroyed!`, 'territory', { hl: 'destroy', p: st.owner, d: { src: refOf(st), card: st.cardId, at: { x: st.x, y: st.y }, lane: st.lane } });
    this.emit({ t: 'destroy', struct: st.iid, cardId: st.cardId, x: st.x, y: st.y, p: st.owner, lane: st.lane });
    const byFoe = st.lastHitP != null && this.foes(st.lastHitP, st.owner);
    if (byFoe) this.s.stats[st.lastHitP].structKills++;
    this.feat(st.owner, 'structLost');
    this.fire('destroy', { struct: st.iid, iid: st.iid, p: st.owner, byP: st.lastHitP, snapshot: { ...st, mods: [] } });
    for (const u of this.housed(st)) { u.house = null; u.unhousedAt = ++this.s.seq; }
    delete this.s.structs[st.iid];
    this.toDiscard(st.iid);
    if (lane) {
      // Phase 2.3 §1.2: a Ruins marker takes the Structure's tile; the Zone stays in play under
      // its current controller and every surviving Identity keeps its place and current BP.
      lane.struct = null;
      lane.destroyedTurn = this.s.turn;
      lane.destroyedRound = this.s.round;
      lane.site = lane.site || { x: st.x, y: st.y };
      lane.ruins = true;
      lane.contest = null;
      lane.protect = null;
      if (byFoe) lane.razed = st.owner; // GP17: rebuilding here, on a Zone still held, counts
      this.log(`Ruins mark the site in the ${this.laneName(st.lane)}. ${lane.zone ? `The Zone stays with ${this.pname(lane.zone.owner)}.` : ''}`.trim(), 'territory', { d: { at: { x: lane.site.x, y: lane.site.y }, lane: st.lane } });
      this.emit({ t: 'ruins', lane: st.lane, x: lane.site.x, y: lane.site.y });
    }
    this.dirty();
    this.updateContests();
    if (byFoe && !this.structsOf(st.owner).length) this.flag(st.owner, 'homeless'); // GP18
  }
  settleDefeats() {
    for (let guard = 0; guard < 100; guard++) {
      const deadU = this.allUnits().filter((u) => this.curBp(u) <= 0);
      const deadS = this.allStructs().filter((x) => this.curBp(x) <= 0);
      if (!deadU.length && !deadS.length) break;
      for (const u of deadU) if (!this.gone(u)) this.defeat(u);
      for (const st of deadS) if (!this.gone(st)) this.destroyStruct(st);
    }
    this.rehouse();
    this.updateContests();
  }

  // ---- Ruins and territorial control (Phase 2.2) -----------------------------------------------------
  // An Identity occupies Ruins when it stands on the site or one tile away (diagonals count) in
  // the same Lane. Only enemies of the Zone's controller contest it.
  occupies(u, laneId) {
    const lane = this.s.lanes[laneId];
    return !!(lane && lane.site && cheb(u, lane.site) <= 1 && this.laneOf(u) === laneId);
  }
  occupiers(laneId, of = null) {
    const lane = this.s.lanes[laneId];
    if (!lane || !lane.ruins || !lane.site || !lane.zone || lane.struct) return [];
    const def = lane.zone.owner;
    return this.allUnits().filter((u) => this.foes(u.owner, def) && (of == null || u.owner === of) && this.occupies(u, laneId));
  }
  contested(laneId) { return this.occupiers(laneId).length > 0; }
  // The side an occupier holds for: in 2v2 teammates hold together, in Free-for-All each rival alone.
  sideOf(p) { return 't' + this.s.players[p].team; }
  // Run after each move and each resolved effect: the attacker's control token stays only while
  // an Identity of that side still occupies the Ruins (occupiers may rotate); when the last one
  // leaves or falls the attempt ends, and returning later starts a new one. In Free-for-All,
  // rival attackers hold independently: while more than one side occupies, nothing expires, and
  // once only one side remains it starts a fresh defender window.
  updateContests() {
    const s = this.s;
    if (s.over) return;
    for (const lane of Object.values(s.lanes)) {
      const c = lane.contest;
      if (!lane.ruins || !lane.zone || lane.struct) { if (c) this.endContest(lane); continue; }
      const occ = this.occupiers(lane.id);
      const sides = [...new Set(occ.map((u) => this.sideOf(u.owner)))];
      if (c && (c.defender !== lane.zone.owner || !sides.includes(this.sideOf(c.p)))) this.endContest(lane);
      if (!occ.length) continue;
      const n = s.players.length, from = s.active == null ? 0 : s.active, pos = (q) => (q - from + n) % n;
      if (!lane.contest) {
        const who = [...new Set(occ.map((u) => u.owner))].filter((q) => s.players[q].alive).sort((a, b) => pos(a) - pos(b))[0];
        if (who != null) this.startContest(lane, who);
        if (lane.contest && sides.length > 1) lane.contest.multi = true;
        continue;
      }
      const cc = lane.contest;
      // Keep the token with a living member of the holding side.
      if (!s.players[cc.p].alive || !occ.some((u) => u.owner === cc.p)) {
        const mate = occ.find((u) => this.sideOf(u.owner) === this.sideOf(cc.p) && s.players[u.owner].alive);
        if (mate) { cc.p = mate.owner; this.dirty(); }
      }
      if (sides.length > 1 && !cc.multi) { cc.multi = true; this.dirty(); }
      else if (sides.length === 1 && cc.multi) {
        // One attacker remains: a fresh defender response window begins.
        const D = s.players[cc.defender];
        cc.multi = false; cc.p = occ[0].owner; cc.since = s.turn; cc.need = D.turnsStarted + 1;
        this.dirty();
        this.log(`${this.pname(cc.p)} alone holds the Ruins in the ${this.laneName(lane.id)}. ${D.name} has until the end of their next full turn to clear them.`, 'territory', { hl: 'contest', p: cc.p, d: { at: { x: lane.site.x, y: lane.site.y }, lane: lane.id } });
      }
    }
  }
  startContest(lane, p) {
    const s = this.s, D = s.players[lane.zone.owner];
    // The defender gets one full turn beginning with their next Draw Phase. Occupation that
    // begins during their own turn gives them the following one, so either way it is the turn
    // after the one they have started so far.
    lane.contest = { p, defender: D.idx, x: lane.site.x, y: lane.site.y, since: s.turn, need: D.turnsStarted + 1 };
    this.dirty();
    this.log(`${this.pname(p)} occupies the Ruins in the ${this.laneName(lane.id)}. ${D.name} has until the end of their next full turn to clear them, or the Lane becomes unclaimed.`, 'territory', { hl: 'contest', p, d: { at: { x: lane.site.x, y: lane.site.y }, lane: lane.id } });
    this.emit({ t: 'contest', lane: lane.id, p, defender: D.idx, x: lane.site.x, y: lane.site.y });
  }
  endContest(lane, quiet = false) {
    const c = lane.contest;
    if (!c) return;
    lane.contest = null;
    this.dirty();
    if (quiet) return;
    this.log(`${this.pname(c.p)} no longer holds the Ruins in the ${this.laneName(lane.id)}.`, 'territory', { d: { at: { x: c.x, y: c.y }, lane: lane.id } });
    this.emit({ t: 'contestEnd', lane: lane.id, p: c.p, defender: c.defender, x: c.x, y: c.y });
  }
  // Phase 2.2: at the beginning of the attacker's next qualifying turn, before drawing, Ruins
  // held continuously through the defender's full turn make the Plane unclaimed. The former Zone
  // goes to its owner's discard pile and its effects end; the Ruins go, the site and every
  // surviving Identity stay. There is no automatic claim: a new claim needs a Zone card.
  autoCaptures(p) {
    const s = this.s;
    this.updateContests();
    for (const lane of Object.values(s.lanes)) {
      const c = lane.contest;
      if (!c || c.multi || !lane.zone || this.sideOf(c.p) !== this.sideOf(p)) continue;
      const D = s.players[c.defender];
      if (D.alive && D.turnsCompleted < c.need) continue;
      this.captureLane(lane, p);
      if (s.over) return;
    }
  }
  captureLane(lane, p) {
    const z = lane.zone, from = z.owner, name = this.def(z.cardId).name;
    this.endContest(lane, true);
    this.toDiscard(z.iid);
    lane.zone = null;
    lane.ruins = false; // the site stays for whoever claims the Plane next
    lane.razed = null;
    lane.protect = null;
    lane.unclaimedTurn = this.s.turn;
    // Losing a Plane is not a capture (M.9): no credit until someone claims it with a Zone.
    this.noteLoss(lane, from);
    this.dirty();
    this.log(`${this.pname(p)} held the Ruins: the ${this.laneName(lane.id)} is taken from ${this.pname(from)} and is now unclaimed. ${name} goes to the discard pile.`, 'territory', { hl: 'capture', p, d: { card: z.cardId, lane: lane.id, at: lane.site ? { x: lane.site.x, y: lane.site.y } : null } });
    this.emit({ t: 'capture', lane: lane.id, p, from, cardId: z.cardId, auto: true, unclaimed: true });
    this.fire('capture', { p, lane: lane.id, from });
    this.flushTriggers();
    this.settleDefeats();
    this.checkpoint();
  }
  noteCapture(lane, p, from) {
    const s = this.s;
    s.stats[p].captures++;
    if (from !== p) this.feat(from, 'lanesLost');
    this.noteReclaim(lane, p);
    if (from != null && !(lane.lostBy || []).includes(from)) (lane.lostBy || (lane.lostBy = [])).push(from);
  }
  // GP10: a Lane this player held before and lost to an opponent comes back.
  noteReclaim(lane, p) {
    if (lane.lostBy && lane.lostBy.includes(p)) { this.feat(p, 'reclaims'); lane.lostBy = lane.lostBy.filter((q) => q !== p); }
  }
  // A Plane made unclaimed by occupation (M.9): a loss for its former owner, remembered so the
  // later claim, by an opponent of that owner, is the capture.
  noteLoss(lane, from) {
    if (from == null) return;
    this.feat(from, 'lanesLost');
    if (!(lane.lostBy || []).includes(from)) (lane.lostBy || (lane.lostBy = [])).push(from);
    lane.lostFrom = from;
  }

  // ---- housing (GDD 18.9 / 18.26): fully automatic --------------------------------------------------
  rehouse() {
    for (const P of this.s.players) {
      if (!P.alive) continue;
      const structs = this.structsOf(P.idx).sort((a, b) => a.builtSeq - b.builtSeq);
      for (const st of structs) {
        const cap = this.capacity(st);
        const list = this.housed(st).sort((a, b) => b.assignedAt - a.assignedAt);
        while (list.length > cap) { const u = list.shift(); u.house = null; u.unhousedAt = ++this.s.seq; this.dirty(); }
      }
      const unhoused = this.unitsOf(P.idx).filter((u) => !u.token && !u.house)
        .sort((a, b) => (a.unhousedAt ?? 0) - (b.unhousedAt ?? 0) || a.bornAt - b.bornAt || (a.iid < b.iid ? -1 : 1));
      for (const u of unhoused) {
        const free = structs.filter((st) => !this.gone(st) && this.housed(st).length < this.capacity(st));
        if (!free.length) break;
        const lane = this.laneOf(u);
        free.sort((a, b) => (a.lane === lane ? 0 : 1) - (b.lane === lane ? 0 : 1) || cheb(a, u) - cheb(b, u) || a.builtSeq - b.builtSeq || (a.iid < b.iid ? -1 : 1));
        const st = free[0];
        u.house = st.iid; u.assignedAt = ++this.s.seq; u.unhousedAt = null;
        this.dirty();
        this.emit({ t: 'rehouse', unit: u.iid, struct: st.iid });
        this.feat(P.idx, 'rehoused');
        this.log(`${this.cname(u)} is rehoused at ${this.cname(st)}.`, 'territory', { d: { src: refOf(u), tgt: refOf(st) } });
      }
    }
  }

  // ---- stack & responses (GDD 18.14 / 18.25) -------------------------------------------------------
  pushStack(item) {
    item.id = 'k' + ++this.s.seq;
    this.s.stack.push(item);
    this.dirty();
    this.emit({ t: 'stack', item: { ...item } });
    return item;
  }
  openWindow(from) {
    this.s.prio = { p: this.nextAlive(from), passes: 0 };
    this.dirty();
    this.emit({ t: 'priority', p: this.s.prio.p });
  }
  nextAlive(p) {
    const n = this.s.players.length;
    for (let i = 1; i <= n; i++) { const q = (p + i) % n; if (this.s.players[q].alive) return q; }
    return p;
  }
  negateStack(idx, ctx) {
    const it = this.s.stack[idx];
    if (!it) return;
    it.negated = true;
    this.log(`${this.pname(ctx.p)} cancels ${this.stackLabel(it)}.`, 'response');
    this.emit({ t: 'negate', item: it.id, kind: it.kind });
    this.dirty();
  }
  stackLabel(it) {
    if (it.kind === 'attack') return `${this.cname(it.cardId)}'s attack`;
    if (it.kind === 'ability') return it.name;
    if (it.cardId) return this.def(it.cardId).name;
    return 'an effect';
  }
  resolveStack() {
    this.s.prio = null;
    let guard = 0;
    const done = {}, seen = new Set(), timed = new Set();
    // Resolve newest to oldest without new voluntary windows between effects.
    while (this.s.stack.length && !this.s.over) {
      if (++guard > C.STACK_LOOP_GUARD) { this.noContest('Response stack failed to terminate.'); return; }
      const it = this.s.stack.pop();
      this.dirty();
      this.resolveItem(it);
      this.settleDefeats();
      if (it.p == null) continue;
      seen.add(it.p);
      if (!it.negated && !it.failed) done[it.p] = (done[it.p] || 0) + 1;
      // GP48: an opposing attack or effect came to nothing after this player's response.
      else for (const q of Object.keys(done).map(Number)) if (this.foes(q, it.p) && !timed.has(q)) { timed.add(q); this.feat(q, 'perfectTiming'); }
    }
    // GP28: three of one player's own effects resolved in a sequence an opponent took part in.
    for (const [q, n] of Object.entries(done)) if (n >= 3 && [...seen].some((o) => this.foes(o, +q))) this.feat(+q, 'chains');
    this.flushTriggers();
    this.checkpoint();
  }
  resolveItem(it) {
    this.emit({ t: 'resolve', item: it.id, kind: it.kind, negated: !!it.negated });
    if (it.kind === 'attack') this.resolveAttack(it);
    else if (it.kind === 'ability') this.resolveAbility(it);
    else if (it.kind === 'card') this.resolveCard(it);
    else if (it.kind === 'consume') this.resolveConsume(it);
  }

  // ---- combat ------------------------------------------------------------------------------------------
  attackBonus(att, tgt, consume) {
    let n = 0;
    for (const { fx, src, key } of this.staticFx('attack')) {
      if (fx.vsStruct && tgt.kind !== 'struct') continue;
      if (!this.fxApplies(fx, src, att, tgt)) continue;
      const fk = key + ':' + att.iid;
      if (fx.first) { if (this.firstUsed(fk)) continue; if (consume) this.useFirst(fk); }
      n += fx.n || 0;
    }
    for (const m of att.mods) if (m.k === 'nextAttack') n += (m.n || 0) + (tgt.kind === 'struct' ? m.vsStruct || 0 : 0);
    for (const m of tgt.mods || []) if (m.k === 'mark') n += m.n || 0;
    return n;
  }
  // Extra damage on this Identity's damaging retaliations (e.g. Back Up).
  retalBonus(def, att) {
    let n = 0;
    for (const { fx, src } of this.staticFx('retalBonus')) if (this.fxApplies(fx, src, def, att)) n += (fx.n || 0) + Math.round((this.printed(def, 'sp') * (fx.spPct || 0)) / 100);
    return n;
  }
  attackDamage(att, tgt, consume = false) { return Math.max(0, this.stat(att, 'sp') + this.attackBonus(att, tgt, consume)); }
  // Basic attack cost: 2 MP, changed only by a rule-changing effect (a Phenomenon such as Heat Haze).
  attackCost(u) {
    let n = C.ATTACK_COST;
    for (const { fx, src } of this.staticFx('attackCost')) if (this.fxApplies(fx, src, u)) n = fx.set != null ? fx.set : n + (fx.n || 0);
    return Math.max(0, n);
  }
  retaliationCost(def, consume = false) {
    let n = C.RETALIATION_COST;
    for (const { fx, src, key } of this.staticFx('retalCost')) {
      if (!this.fxApplies(fx, src, def)) continue;
      const fk = key + ':' + def.iid;
      if (fx.first) { if (this.firstUsed(fk)) continue; if (consume) this.useFirst(fk); }
      n += fx.n || 0;
    }
    return Math.max(0, n);
  }
  canRetaliate(def, att) {
    if (!def || def.kind !== 'unit' || this.gone(def) || this.doomed(def)) return false;
    if (this.hasMod(def, 'stun')) return false;
    if (this.hasMod(att, 'unanswerable')) return false;
    for (const { fx, src } of this.staticFx('noRetal')) if (this.fxApplies(fx, src, att)) return false;
    if (cheb(def, att) > this.stat(def, 'rp')) return false;
    if (att.kind === 'unit' && !this.samePlane(def, att)) return false;
    return this.curMp(def) >= this.retaliationCost(def);
  }
  resolveAttack(it) {
    const att = this.unit(it.unit);
    const def = this.entityRef(it.target);
    if (it.negated) { this.log('The attack is cancelled; its MP stays spent.', 'combat'); return; }
    if (!att || this.doomed(att)) { it.failed = true; this.log('The attack fails: the attacker is gone.', 'combat'); return; }
    if (!def || this.doomed(def)) { it.failed = true; this.log('The attack fails: the target is gone.', 'combat'); this.emit({ t: 'miss', unit: att.iid }); return; }
    if (cheb(att, def) > this.stat(att, 'rp') || (def.kind === 'unit' && !this.samePlane(att, def))) {
      it.failed = true;
      this.log(`${this.cname(att)}'s attack misses: the target is out of Range or no longer in the same Plane.`, 'combat');
      this.emit({ t: 'miss', unit: att.iid, target: refOf(def) });
      return;
    }
    this.exchange(att, def, it);
  }
  // The attack exchange (§10), shared by basic attacks and abilities that attack: the attacker's
  // damage (SP and attack modifiers, times x, plus a flat bonus) and any committed retaliation
  // land together; defeat is evaluated afterwards.
  exchange(att, def, it, o = {}) {
    const A = Math.max(0, Math.round(this.attackDamage(att, def, true) * (o.x != null ? o.x : 1) + (o.plus || 0)));
    const splash = (it.splash || 0) + att.mods.filter((m) => m.k === 'nextAttack').reduce((n, m) => n + (m.splash || 0), 0);
    att.mods = att.mods.filter((m) => m.k !== 'nextAttack');
    if (def.mods && def.mods.some((m) => m.k === 'mark' && m.once)) { def.mods = def.mods.filter((m) => !(m.k === 'mark' && m.once)); this.dirty(); } // spent by this attack
    const retal = !!it.retaliate && def.kind === 'unit' && cheb(def, att) <= this.stat(def, 'rp') && this.samePlane(def, att) && !this.hasMod(def, 'stun');
    const R = retal ? Math.max(0, this.stat(def, 'sp') + this.retalBonus(def, att) + (att.mods || []).filter((m) => m.k === 'mark').reduce((n, m) => n + m.n, 0)) : 0;
    this.emit({ t: 'strike', unit: att.iid, target: refOf(def), amount: A, retaliation: retal ? R : null, ...(o.ability ? { ability: o.ability } : {}) });
    if (def.kind === 'unit') { if (def.atkTurn !== this.s.turn) { def.atkTurn = this.s.turn; def.atkBy = []; } def.atkBy.push(att.iid); }
    // Simultaneous exchange: both outcomes computed above, applied together, defeat evaluated after.
    const ranged = cheb(att, def) >= 2;
    const dealt = this.damage(def, A, { p: att.owner, source: att.iid, kind: 'attack', ranged });
    // Match Log explanation (17.14): printed SP, each modifier, the projected and final result.
    const sd = { src: refOf(att), tgt: refOf(def), base: (this.def(att.cardId).stats || {}).sp || 0, mods: [...this.modBreakdown(att, 'sp'), ...(A - this.stat(att, 'sp') ? [{ label: 'Attack bonus', n: A - this.stat(att, 'sp') }] : [])], amount: A, dealt, bp: Math.max(0, this.curBp(def)) };
    // GP46: a basic attack that defeats its target from beyond the target's retaliation range.
    if (def.kind === 'unit' && this.curBp(def) <= 0 && cheb(att, def) > this.stat(def, 'rp')) this.feat(att.owner, 'outOfReach');
    if (retal) {
      const back = this.damage(att, R, { p: def.owner, source: def.iid, kind: 'retaliation', ranged });
      this.s.stats[def.owner].retaliations++;
      this.contrib(def.owner, def.cardId, def.iid);
      this.log(`${this.cname(att)} deals ${dealt}; ${this.cname(def)} retaliates for ${back}.`, 'combat', { d: { ...sd, back, backBp: Math.max(0, this.curBp(att)) } });
    } else {
      this.log(`${this.cname(att)} deals ${dealt} to ${this.cname(def)}.`, 'combat', { d: sd });
      if (it.retaliate) this.log(`${this.cname(def)}'s retaliation fails.`, 'combat');
    }
    if (splash) for (const e of this.adjacentUnits(def)) if (this.foes(e.owner, att.owner)) this.damage(e, splash, { p: att.owner, source: att.iid, kind: 'effect' });
    this.fire('attackDone', { unit: att.iid, target: def.iid, kind: 'attack', amount: dealt });
    return dealt;
  }
  resolveAbility(it) {
    const u = this.unit(it.unit);
    if (it.negated) { this.log(`${it.name} is cancelled; its MP stays spent.`, 'response'); return; }
    if (!u || this.doomed(u)) { it.failed = true; this.log(`${it.name} fails: its source is gone.`); return; }
    const ab = this.abilityByKey(u, it.key);
    if (!ab) { it.failed = true; return; }
    const targets = this.liveTargets(it.targets, ab.targets, { p: it.p, self: u });
    if ((ab.targets || []).length && targets.every((t) => t == null)) { it.failed = true; this.log(`${ab.name} fails: no legal targets remain.`); return; }
    const ctx = { p: it.p, self: u, targets, kind: 'ability', name: ab.name, cardId: u.cardId, iid: u.iid };
    this.emit({ t: 'abilityFx', unit: u.iid, name: ab.name, targets: it.targets, recipe: ab.recipe || null });
    const t0 = this.entityRef(targets[0]);
    if (t0) ctx.t0pos = { x: t0.x, y: t0.y };
    if (ab.pre) { FX.runOps(this, ab.pre, ctx); if (this.doomed(u)) { this.fire('ability', { unit: u.iid, targets: it.targets, cost: it.cost, kind: 'ability' }); return; } }
    if (ab.attack != null) this.abilityStrike(u, ab, it, ctx);
    if (ab.choice) {
      const yes = !!it.choice;
      this.log(`${ab.name}: ${yes ? ab.choice.yes : ab.choice.no}.`, 'ability');
      FX.runOps(this, yes ? ab.yesOps || [] : ab.ops || [], ctx);
    } else if (!this.doomed(u) || ab.opsIfDefeated) FX.runOps(this, ab.ops || [], ctx);
    this.s.stats[it.p].abilities++;
    const byCard = this.s.stats[it.p].abil || (this.s.stats[it.p].abil = {}); // per card, for quests (older states lack it)
    byCard[u.cardId] = (byCard[u.cardId] || 0) + 1;
    this.contrib(it.p, u.cardId, u.iid);
    this.fire('ability', { unit: u.iid, targets: it.targets, cost: it.cost, kind: 'ability' });
  }
  // The attack part of an ability ("Deal SP …"): an attack exchange against the chosen target,
  // with the ability's own conditions, multipliers and SP bonuses (a share of printed SP).
  abilityStrike(u, ab, it, ctx) {
    const def = this.entityRef(ctx.targets[ab.attack]);
    if (!def || this.doomed(def)) return 0;
    const sp = FX.spec(ab.targets[ab.attack]);
    if (!FX.inSpecRange(this, sp, u, def) || (def.kind === 'unit' && !this.samePlane(u, def))) {
      this.log(`${ab.name} misses: the target is out of Range or no longer in the same Plane.`, 'combat');
      this.emit({ t: 'miss', unit: u.iid, target: refOf(def) });
      return 0;
    }
    if (ab.attackIf && !FX.evalWhen(this, ab.attackIf, { ...ctx, subj: u, tgt: def })) return 0;
    let pct = 0, flat = 0;
    for (const b of ab.bonus || []) {
      if (b.when && !FX.evalWhen(this, b.when, { ...ctx, ab: ab.name, subj: b.subj ? FX.anchorRef(this, ctx, b.subj) : u, tgt: def })) continue;
      if (b.sacrifice) { // another friendly Identity gives 1 MP to strengthen the attack
        const giver = FX.select(this, b.sacrifice, ctx).find((x) => x.kind === 'unit' && this.curMp(x) >= 1);
        if (!giver) continue;
        this.spendMp(giver, 1);
        this.log(`${this.cname(giver)} gives 1 MP to ${ab.name}.`, 'ability');
      }
      pct += b.spPct || 0;
      if (b.n != null) flat += FX.amount(this, b.n, ctx, def);
    }
    const plus = Math.round((this.printed(u, 'sp') * pct) / 100) + flat;
    this.s.stats[it.p].attacks++;
    const dealt = this.exchange(u, def, it, { x: ab.atkX, plus, ability: ab.name });
    const k = `${this.s.turn}:${u.actCount}`, H = u.abHits || (u.abHits = {});
    if (!H[ab.name] || H[ab.name].k !== k) H[ab.name] = { k, ids: [] };
    H[ab.name].ids.push(def.iid);
    return dealt;
  }
  liveTargets(targets, specs, ctx) {
    return (targets || []).map((t, i) => {
      if (!t) return null;
      if (t.u != null || t.s != null) {
        const e = this.entityRef(t);
        if (!e || this.doomed(e)) return null;
        const sp = specs && specs[i] && FX.spec(specs[i]);
        if (sp && sp.range != null && ctx.self && !FX.inSpecRange(this, sp, ctx.self, e)) return null;
        return t;
      }
      if (t.x != null && this.occupied(t.x, t.y)) return null;
      return t;
    });
  }
  resolveCard(it) {
    const d = this.def(it.cardId);
    if (it.negated) { this.toDiscard(it.card); this.log(`${d.name} is cancelled.`, 'response'); return; }
    const play = d.play || {};
    const targets = this.liveTargets(it.targets, play.targets, { p: it.p });
    if ((play.targets || []).length && targets.every((t) => t == null)) { it.failed = true; this.toDiscard(it.card); this.log(`${d.name} fails: no legal targets remain.`); return; }
    const ctx = { p: it.p, self: null, targets, kind: d.type === 'Event' ? 'event' : 'action', name: d.name, cardId: d.id, iid: it.card, lane: targets[0] && targets[0].lane };
    this.emit({ t: 'cardFx', p: it.p, cardId: d.id, targets: it.targets, type: d.type });
    if (play.object || play.sign) {
      const at = targets[0];
      const spec = play.object || { kind: 'sign' };
      const why = at && !(play.sign && !this.isVoid(at.x, at.y)) ? OB.placementProblem(this, play.sign ? 'single' : spec.shape, at) : 'no legal tile';
      if (why) { it.failed = true; this.toDiscard(it.card); this.log(`${d.name} fails: ${why}`); return; }
      if (play.sign) OB.place(this, it.p, d.id, null, at, { kind: 'sign' });
      else OB.place(this, it.p, d.id, it.card, at, spec);
    }
    if (play.threat) {
      const at = targets[0];
      const P = this.s.players[it.p];
      if (!at || !this.isVoid(at.x, at.y) || this.occupied(at.x, at.y) || (P.signs || 0) < (play.threat.signs || 2)) { it.failed = true; this.toDiscard(it.card); this.log(`${d.name} fails: the Threat needs ${play.threat.signs || 2} retrieved Threat Signs and an empty tile in the Void.`); return; }
      P.signs -= play.threat.signs || 2;
      const iid = this.newInst(play.threat.id, it.p, 'field');
      this.s.inst[iid].token = true;
      this.makeUnit(iid, it.p, at.x, at.y, { token: true });
      this.emit({ t: 'summon', unit: iid, cardId: play.threat.id, p: it.p, x: at.x, y: at.y, token: true });
      this.log(`${this.def(play.threat.id).name} rises in the Void.`, 'event', { hl: 'event', p: it.p });
      this.fire('summon', { unit: iid, p: it.p, token: true });
    }
    FX.runOps(this, play.ops || [], ctx);
    if (play.object) {
      this.setZone(it.card, 'field');
      this.log(`${d.name} is placed on the battlefield.`, 'event', { hl: 'event', p: it.p, d: { card: d.id } });
    } else if (d.type === 'Event' && play.duration) {
      this.s.events.push({ iid: it.card, cardId: d.id, owner: it.p, expire: FX.expiry(this, play.duration, ctx, null), since: this.s.turn });
      this.setZone(it.card, 'field');
      this.log(`${d.name} takes hold${FX.durText(play.duration)}.`, 'event', { hl: 'event', p: it.p, d: { card: d.id } });
    } else {
      if (d.type === 'Event') this.log(`${d.name} resolves.`, 'event', { hl: 'event', p: it.p, d: { card: d.id } });
      this.toDiscard(it.card);
    }
    this.s.stats[it.p][d.type === 'Event' ? 'events' : 'actions']++;
    this.useCard(it.p, d.id, it.card);
    this.dirty();
    this.fire('play', { p: it.p, cardId: d.id, type: d.type });
  }
  resolveConsume(it) {
    const d = this.def(it.cardId);
    const u = this.unit(it.unit);
    if (it.negated) { this.toDiscard(it.card); this.log(`${d.name} is cancelled.`, 'response'); return; }
    if (!u || this.doomed(u)) { it.failed = true; this.toDiscard(it.card); this.log(`${d.name} fizzles.`); return; }
    const use = d.use || {};
    const ctx = { p: it.p, self: u, bearer: u, targets: this.liveTargets(it.targets, use.targets, { p: it.p, self: u }), kind: 'consumable', name: d.name, cardId: d.id, iid: it.card };
    this.emit({ t: 'consumeFx', unit: u.iid, cardId: d.id, targets: it.targets });
    FX.runOps(this, use.ops || [], ctx);
    this.toDiscard(it.card);
    this.s.stats[it.p].consumables++;
    this.useCard(it.p, d.id, it.card);
    this.fire('consume', { unit: u.iid, cardId: d.id, kind: 'consumable' });
  }

  // ---- abilities ------------------------------------------------------------------------------------------
  abilityList(u) {
    const d = this.def(u.cardId);
    const out = [];
    (d.abilities || []).forEach((ab, i) => { if (ab.kind === 'active') out.push({ key: 'a' + i, ab, from: d.id }); });
    if (u.eq) {
      const ed = this.def(this.s.inst[u.eq].cardId);
      (ed.abilities || []).forEach((ab, i) => { if (ab.kind === 'active') out.push({ key: 'e' + i, ab, from: ed.id }); });
    }
    return out;
  }
  abilityByKey(u, key) { const e = this.abilityList(u).find((x) => x.key === key); return e ? e.ab : null; }
  abilityRangeBonus(u) {
    if (!u || u.kind !== 'unit' || u.snapshot) return 0;
    let n = 0;
    for (const { fx, src } of this.staticFx('rangeBonus')) if (this.fxApplies(fx, src, u)) n += fx.n || 0;
    return n;
  }
  abilityCost(u, ab, consume = false) {
    let n = ab.cost || 0;
    for (const { fx, src, key } of this.staticFx('cost')) {
      if (!this.fxApplies(fx, src, u)) continue;
      const fk = key + ':' + u.iid;
      if (fx.first) { if (this.firstUsed(fk)) continue; if (consume) this.useFirst(fk); }
      if (fx.floor != null && (fx.n || 0) < 0) n = Math.max(Math.min(n, fx.floor), n + fx.n); // "to a minimum of N"
      else n += fx.n || 0;
    }
    const disc = u.mods.find((m) => m.k === 'discount');
    if (disc) { n -= disc.n; if (consume) { disc.uses = (disc.uses || 1) - 1; if (disc.uses <= 0) this.removeMods(u, (m) => m === disc); } }
    return Math.max(0, n);
  }

  // ---- turn flow (GDD 18.6 / 18.27) ----------------------------------------------------------------------------
  startTurn(p) {
    const s = this.s;
    const P = s.players[p];
    // A round is one pass around the table from the first seat. Counting by position (not
    // by the first player's own turns) keeps rounds advancing after that player is out.
    const n = s.players.length, pos = (q) => (q - s.first + n) % n;
    const newRound = s.round === 0 || s.active == null || pos(p) <= pos(s.active);
    if (newRound && this.custom.rounds && s.round >= this.custom.rounds) { this.roundLimitReached(); return; }
    s.turn++;
    if (newRound) s.round++;
    s.active = p;
    s.phase = 'draw';
    s.activeUnit = null;
    P.turnsStarted++;
    P.actedThisTurn = false;
    this.expireTimed((ex) => ex.at === 'turnStart' && ex.p === p && P.turnsStarted >= ex.n);
    for (const u of this.unitsOf(p)) {
      u.actState = 'ready'; u.moved = false; u.combat = false; u.apUsed = 0; u.actMoved = 0; u.actSpent = 0;
      u.mpSpent = 0; u.mpBonus = 0; // MP refreshes at the controller's turn start; BP damage persists.
    }
    this.dirty();
    this.naturalRecovery(p);
    this.log(`— Turn ${s.turn} · ${P.name} —`, 'turn');
    this.emit({ t: 'turn', p, turn: s.turn, round: s.round });
    this.fire('turnStart', { p });
    this.flushTriggers();
    this.checkpoint();
    if (s.over) return;
    if (!P.alive) { this.startTurn(this.nextAlive(p)); return; }
    if (this.territoryWin(p)) return;
    // Phase 2.2: at the start of the attacker's qualifying turn, before drawing, Ruins held
    // continuously through the defender's full turn leave that Plane unclaimed.
    this.autoCaptures(p);
    if (s.over) return;
    const need = Math.min(this.handSize() - P.hand.length, this.custom.draw || Infinity);
    if (need > 0) this.draw(p, need);
    P.builtThisTurn = 0;
    s.phase = 'main';
    this.emit({ t: 'phase', phase: 'main', p });
  }
  // Natural MP recovery is the turn-start refresh. Zone rules can add to it (the Identity starts
  // the turn above its printed MP) or reduce it (it starts the turn short), never below 0.
  naturalRecovery(p) {
    const list = this.staticFx('mpRecovery');
    if (!list.length) return;
    for (const u of this.unitsOf(p)) {
      let n = 0;
      for (const { fx, src } of list) if (this.fxApplies(fx, src, u)) n += fx.n || 0;
      if (n > 0) u.mpBonus = n; // MP beyond the pool for this turn
      else if (n < 0) u.mpSpent = Math.min(this.stat(u, 'mp'), -n);
    }
    this.dirty();
  }
  // Elements a Lane carries: those of the Zone that claims it (Zones carry Elements, not
  // Archetypes). Only cards whose own text names an Element are affected by them.
  laneElements(laneId) {
    const l = laneId && this.s.lanes[laneId];
    return l && l.zone ? this.def(l.zone.cardId).elements || [] : [];
  }
  setPhase(ph) {
    const s = this.s;
    ph = mainName(ph);
    if (PHASE_INDEX[ph] <= PHASE_INDEX[s.phase]) return;
    if (PHASE_INDEX[s.phase] <= PHASE_INDEX.main && PHASE_INDEX[ph] > PHASE_INDEX.main) {
      // The player has now had a Main Phase to fortify every Zone they control.
      for (const l of Object.values(s.lanes)) if (l.zone && l.zone.owner === s.active) l.zone.buildOpp = true;
    }
    s.phase = ph;
    this.dirty();
    this.emit({ t: 'phase', phase: ph, p: s.active });
    this.updateContests();
  }
  beginActivation(u) {
    const cur = this.s.activeUnit && this.unit(this.s.activeUnit);
    if (cur && cur !== u) this.finishActivation(cur);
    if (u.actState === 'active') return;
    u.actState = 'active';
    u.actCount++;
    u.actMoved = 0;
    u.actSpent = 0;
    this.s.activeUnit = u.iid;
    this.dirty();
    this.emit({ t: 'actStart', unit: u.iid });
    this.fire('actStart', { unit: u.iid });
    this.flushTriggers();
    this.settleDefeats();
  }
  finishActivation(u) {
    if (!u || u.actState !== 'active') return;
    u.actState = 'done';
    u.lastActMoved = (u.actMoved || 0) > 0;
    u.enemyTargeted = false;
    if (this.s.activeUnit === u.iid) this.s.activeUnit = null;
    const started = this.s.players[u.owner].turnsStarted;
    this.removeMods(u, (m) => m.expire && m.expire.at === 'act' && started >= m.expire.n);
    this.dirty();
    this.emit({ t: 'actEnd', unit: u.iid });
    this.fire('actEnd', { unit: u.iid, moved: (u.actMoved || 0) > 0 });
    this.flushTriggers();
    this.settleDefeats();
  }
  endTurn(p, discard = [], timeout = false) {
    const s = this.s;
    const P = s.players[p];
    const cur = s.activeUnit && this.unit(s.activeUnit);
    if (cur) this.finishActivation(cur);
    this.setPhase('end');
    for (const iid of discard) {
      const i = P.hand.indexOf(iid);
      if (i >= 0) { P.hand.splice(i, 1); this.featCard(p, 'discC', iid); this.feat(p, 'discarded'); this.toDiscard(iid); }
    }
    if (discard.length) this.feat(p, 'flushes');
    if (discard.length) { this.log(`${P.name} discards ${discard.length} card${discard.length === 1 ? '' : 's'}.`); this.emit({ t: 'flush', p, n: discard.length }); }
    this.fire('turnEnd', { p });
    this.flushTriggers();
    this.settleDefeats();
    this.expireTimed((ex) => (ex.at === 'turnEnd' && ex.turn <= s.turn) || (ex.at === 'act' && ex.p === p && P.turnsStarted >= ex.n));
    for (const u of this.unitsOf(p)) if (u.steps && u.stepsUntil <= P.turnsStarted) u.steps = 0;
    // GP33: an Identity that took real damage this enemy turn and is still standing at its end.
    for (const u of this.allUnits()) if (u.hurtOn === s.turn && this.foes(p, u.owner) && (u.hurtTurns = (u.hurtTurns || 0) + 1) === 5) this.feat(u.owner, 'stillStanding');
    P.turnsCompleted++;
    if (timeout && !P.actedThisTurn) P.inactiveStreak++;
    else if (P.actedThisTurn) P.inactiveStreak = 0;
    this.dirty();
    this.emit({ t: 'turnEnd', p });
    if (P.inactiveStreak >= C.FORFEIT_INACTIVE_TURNS) {
      this.log(`${P.name} has been inactive for two full turns and forfeits.`, 'elim');
      this.eliminate(p, 'forfeit');
    }
    this.checkpoint();
    if (s.over) return;
    this.startTurn(this.nextAlive(p));
  }

  // ---- elimination & victory (GDD 18.16 / 18.28) ------------------------------------------------------------
  survives(p) {
    const P = this.s.players[p];
    if (this.unitsOf(p).length || this.structsOf(p).length) return true;
    if (P.survival.length) return true; // an Event keeps this player active
    if (!P.established && P.turnsCompleted < this.openingTurns()) return true; // opening protection
    return false;
  }
  checkpoint() {
    const s = this.s;
    if (s.over) return;
    this.updateContests();
    if (s.stack.length || s.pending) return;
    this.settleDefeats();
    const out = [];
    // Eliminating a player ends effects timed to their turns, which can end another player's
    // survival protection, so evaluate survival again until it settles (GDD 18.28).
    for (let more = true; more;) {
      more = false;
      for (const P of s.players) if (P.alive && !this.survives(P.idx)) { out.push(P.idx); this.eliminate(P.idx, 'eliminated'); more = true; }
    }
    this.trackTerritory();
    this.checkVictory(out);
  }
  // Territory feats (GDD 2.5), sampled whenever the board settles.
  trackTerritory() {
    const s = this.s;
    const held = s.players.map(() => 0);
    for (const l of Object.values(s.lanes)) if (l.zone) held[l.zone.owner]++;
    for (const P of s.players) {
      if (!P.alive) continue;
      const p = P.idx, st = s.stats[p];
      if (!st) continue;
      if (held[p] > (st.maxLanes || 0)) st.maxLanes = held[p]; // GP12
      if (s.players.some((Q) => Q.alive && this.foes(p, Q.idx) && held[Q.idx] - held[p] >= 3)) this.flag(p, 'trailed'); // GP25
      const home = Object.values(s.lanes).filter((l) => l.homeOf === p);
      if (home.length && home.every((l) => l.zone && l.zone.owner === p)) this.flag(p, 'homeAll'); // GP11
      else if (this.flagged(p, 'homeAll')) this.flag(p, 'homeLost');
      if (P.established && !this.structsOf(p).length && this.unitsOf(p).length === 1) this.flag(p, 'lastStand'); // GP26
    }
  }
  eliminate(p, why) {
    const s = this.s;
    const P = s.players[p];
    if (!P.alive) return;
    P.alive = false;
    P.elimTurn = s.turn;
    P.elimReason = why;
    // System cleanup — not combat destruction, so no defeat/destruction triggers.
    for (const l of Object.values(s.lanes)) if (l.zone && l.zone.owner === p) { this.toDiscard(l.zone.iid); l.zone = null; l.protect = null; l.contest = null; }
    for (const u of this.unitsOf(p)) this.removeUnit(u, 'removed');
    for (const st of this.structsOf(p)) { const l = s.lanes[st.lane]; if (l) l.struct = null; delete s.structs[st.iid]; this.setZone(st.iid, 'removed'); }
    P.survival = [];
    // Player-dependent continuous effects end: anything lasting until this player's next turn
    // or activation would otherwise never expire, since that turn will not come (GDD 18.28).
    // Independent battlefield-wide Events keep their own duration.
    this.expireTimed((ex) => (ex.at === 'turnStart' || ex.at === 'act') && ex.p === p);
    if (s.prio && s.prio.p === p) s.prio.p = this.nextAlive(p);
    this.dirty();
    this.log(`${P.name} is ${why === 'surrender' ? 'out (surrendered)' : why === 'forfeit' ? 'out (forfeit)' : 'eliminated'}.`, 'elim', { hl: 'elim', p });
    this.emit({ t: 'eliminate', p, why });
  }
  checkVictory(justOut = []) {
    const s = this.s;
    if (s.over) return;
    const alive = s.players.filter((P) => P.alive);
    const teams = [...new Set(alive.map((P) => P.team))];
    if (teams.length > 1) return;
    s.over = true;
    s.phase = 'over';
    if (teams.length === 1) {
      const team = teams[0];
      s.result = { draw: false, team, winners: s.players.filter((P) => P.team === team).map((P) => P.idx), reason: 'elimination' };
      this.log(`${s.result.winners.map((i) => s.players[i].name).join(' & ')} win${s.result.winners.length === 1 ? 's' : ''}!`, 'over', { hl: 'over' });
    } else {
      s.result = { draw: true, team: null, winners: [], drawWith: justOut.length ? justOut : s.players.map((P) => P.idx), reason: 'simultaneous elimination' };
      this.log('The match ends in a draw.', 'over', { hl: 'over' });
    }
    this.placements();
    this.dirty();
    this.emit({ t: 'over', result: s.result });
  }
  placements() {
    const s = this.s;
    // Players still in at the end (a Territory victory or the round limit) rank by the Lanes
    // they hold, then the BP they have on the battlefield.
    const lanes = (p) => Object.values(s.lanes).filter((l) => l.zone && l.zone.owner === p).length;
    const bp = (p) => this.unitsOf(p).reduce((t, u) => t + this.curBp(u), 0) + this.structsOf(p).reduce((t, st) => t + this.curBp(st), 0);
    const ranked = [...s.players].sort((a, b) => {
      const aw = s.result.winners.includes(a.idx) ? 1 : 0, bw = s.result.winners.includes(b.idx) ? 1 : 0;
      if (aw !== bw) return bw - aw;
      if ((b.elimTurn || 1e9) !== (a.elimTurn || 1e9)) return (b.elimTurn || 1e9) - (a.elimTurn || 1e9);
      if (!a.alive || !b.alive) return 0;
      return lanes(b.idx) - lanes(a.idx) || bp(b.idx) - bp(a.idx);
    });
    ranked.forEach((P, i) => { P.place = i + 1; });
  }
  noContest(reason) {
    const s = this.s;
    if (s.over) return;
    s.over = true;
    s.phase = 'over';
    s.result = { draw: false, noContest: true, team: null, winners: [], reason };
    this.log(`Technical no-contest: ${reason}`, 'over', { hl: 'over' });
    this.emit({ t: 'over', result: s.result });
  }

  // ---- decisions (for hosts: timers, AI, UI) -----------------------------------------------------------------
  decision() {
    const s = this.s;
    if (s.over) return null;
    // A choice is answered like a retaliation decision (yes / no), so hosts, timers and the
    // computer handle both the same way; `choice` tells the interface which it is.
    if (s.pending) return s.pending.kind === 'choice' ? { p: s.pending.p, kind: 'retaliate', choice: true } : { p: s.pending.p, kind: s.pending.kind };
    if (s.prio) return { p: s.prio.p, kind: 'response' };
    return { p: s.active, kind: 'turn', phase: s.phase };
  }

  // ===================================================================================================
  // Commands (GDD 18.7). act(p, cmd) -> { ok, code?, msg? }. Illegal commands cost nothing.
  // ===================================================================================================
  act(p, cmd) {
    const s = this.s;
    if (s.over) return no('over', 'The match is over.');
    if (cmd.id) {
      const seen = s.cmdSeen.find((c) => c.id === cmd.id);
      if (seen) return { ...seen.res, duplicate: true }; // already processed: return the original result
    }
    let res;
    try {
      res = this.dispatch(p, cmd);
    } catch (err) {
      res = no('error', err.message);
      this.log(`Rules error: ${err.message}`, 'error');
      if (typeof process !== 'undefined' && process.env && process.env.RULES_DEBUG) console.error(err);
    }
    if (res.ok) {
      s.actionSeq++;
      if (cmd.t !== 'timeout' && s.players[p]) s.players[p].actedThisTurn = true;
    }
    if (cmd.id) { s.cmdSeen.push({ id: cmd.id, res }); if (s.cmdSeen.length > 200) s.cmdSeen.shift(); }
    return res;
  }
  dispatch(p, cmd) {
    const s = this.s;
    if (cmd.t === 'surrender') return this.cmdSurrender(p);
    if (!s.players[p] || !s.players[p].alive) return no('out', 'You are no longer in this match.');
    if (cmd.t === 'retaliate') return this.cmdRetaliate(p, !!cmd.yes);
    if (s.pending) return no('pending', `Waiting for ${this.pname(s.pending.p)} to decide${s.pending.kind === 'choice' ? '' : ' on retaliation'}.`);
    if (cmd.t === 'pass') return this.cmdPass(p);
    if (s.prio) {
      if (s.prio.p !== p) return no('priority', `${this.pname(s.prio.p)} has priority.`);
      if (cmd.t === 'play') return this.cmdPlay(p, cmd.card, cmd.targets || [], true);
      if (cmd.t === 'consume') return this.cmdConsume(p, cmd.unit, cmd.targets || [], true);
      if (cmd.t === 'ability') return this.cmdAbility(p, cmd.unit, cmd.key, cmd.targets || [], true);
      return no('response', 'Only responses or Pass are possible right now.');
    }
    if (cmd.t === 'timeout') return this.cmdTimeout(p);
    if (s.active !== p) return no('turn', `It is ${this.pname(s.active)}'s turn.`);
    switch (cmd.t) {
      case 'advance': return this.cmdAdvance(cmd.to);
      case 'zone': return this.cmdZone(p, cmd.card, cmd.lane);
      case 'build': return this.cmdBuild(p, cmd.card, cmd.tile);
      case 'summon': return this.cmdSummon(p, cmd.card, cmd.struct, cmd.tile);
      case 'attach': return this.cmdAttach(p, cmd.card, cmd.unit);
      case 'move': return this.cmdMove(p, cmd.unit, cmd.to, cmd.path);
      case 'step': return this.cmdStep(p, cmd.unit, cmd.to);
      case 'attack': return this.cmdAttack(p, cmd.unit, cmd.target);
      case 'ability': return this.cmdAbility(p, cmd.unit, cmd.key, cmd.targets || [], false);
      case 'consume': return this.cmdConsume(p, cmd.unit, cmd.targets || [], false);
      case 'play': return this.cmdPlay(p, cmd.card, cmd.targets || [], false);
      case 'finish': return this.cmdFinish(p, cmd.unit);
      case 'endTurn': return this.cmdEndTurn(p, cmd.discard || []);
      default: return no('unknown', 'Unknown command.');
    }
  }
  handCard(p, iid, type) {
    const P = this.s.players[p];
    if (!P.hand.includes(iid)) return [null, no('card', 'That card is not in your hand.')];
    const d = this.def(this.s.inst[iid].cardId);
    if (type && d.type !== type) return [null, no('type', `That is not ${/^[AEIOU]/.test(type) ? 'an' : 'a'} ${type} card.`)];
    return [d, null];
  }
  phaseOk(ph) {
    ph = mainName(ph);
    if (PHASE_INDEX[this.s.phase] > PHASE_INDEX[ph]) return no('phase', `The ${C.PHASE_NAMES[ph]} Phase has passed this turn.`);
    return null;
  }
  removeFromHand(p, iid) { const P = this.s.players[p]; P.hand.splice(P.hand.indexOf(iid), 1); this.dirty(); }

  cmdAdvance(to) {
    const cur = PHASE_INDEX[this.s.phase];
    // A former card-type phase names the Main Phase: asking for it during Main changes nothing.
    if (to && mainName(to) === 'main' && this.s.phase === 'main') return ok();
    const target = to && PHASE_INDEX[to] != null ? mainName(to) : C.PHASES[cur + 1];
    if (!target || PHASE_INDEX[target] <= cur) return no('phase', 'You cannot return to an earlier phase.');
    if (target === 'end') { const u = this.s.activeUnit && this.unit(this.s.activeUnit); if (u) this.finishActivation(u); }
    this.setPhase(target);
    return ok();
  }

  // ---- Zone (GDD 18.8 / 18.26) ----
  zoneCheck(p, laneId) {
    const s = this.s;
    const lane = s.lanes[laneId];
    if (!lane) return no('lane', 'There is no Lane there (the Void and inactive arms cannot be claimed).');
    const P = s.players[p];
    const presence = this.unitsInLane(laneId).some((u) => u.owner === p);
    if (!lane.zone) {
      if (lane.homeOf === p && P.turnsStarted <= C.HOME_ZONE_EXCEPTION_TURNS) return ok();
      if (!presence) return no('presence', 'You need one of your Identities in this Lane to claim it.');
      return ok();
    }
    if (lane.zone.owner === p) return no('own', 'You already control this Lane; your own Zone cannot be voluntarily replaced.');
    if (this.allied(lane.zone.owner, p)) return no('ally', 'That Lane belongs to your teammate.');
    if (lane.struct) return no('structure', 'Destroy the enemy Structure first, then hold its Ruins through the defender’s next full turn to make this Lane unclaimed.');
    if (lane.ruins) return no('ruins', 'Hold its Ruins through the defender’s next full turn to make this Lane unclaimed; then claim it with a Zone card.');
    // A Zone with no Structure standing and no Ruins (never fortified, or not rebuilt since its
    // capture) is taken with a Zone card once its controller has had a Main Phase to fortify it.
    if (!lane.zone.buildOpp) return no('build-opportunity', 'Its controller has not yet had a Main Phase to fortify this Zone.');
    if (!presence) return no('presence', 'You need one of your Identities in this Lane to capture it.');
    return ok({ capture: true });
  }
  cmdZone(p, iid, laneId) {
    const [d, err] = this.handCard(p, iid, 'Zone');
    if (err) return err;
    const pe = this.phaseOk('zone');
    if (pe) return pe;
    const chk = this.zoneCheck(p, laneId);
    if (!chk.ok) return chk;
    const s = this.s;
    const lane = s.lanes[laneId];
    this.removeFromHand(p, iid);
    let from = null;
    if (lane.zone) { from = lane.zone.owner; this.toDiscard(lane.zone.iid); this.noteCapture(lane, p, from); }
    else if (lane.lostFrom != null) {
      // The claim after a territory loss (M.9): capture credit for an opponent of the former
      // owner; the former owner taking it back is a reclaim.
      if (lane.lostFrom !== p && this.foes(p, lane.lostFrom)) s.stats[p].captures++;
      this.noteReclaim(lane, p);
    }
    lane.lostFrom = null;
    lane.zone = { iid, cardId: d.id, owner: p, placedTurn: s.turn, buildOpp: false };
    lane.everStruct = false;
    lane.protect = null;
    lane.razed = null;
    this.setZone(iid, 'field');
    s.stats[p].zones++;
    this.useCard(p, d.id, iid);
    this.dirty();
    if (from != null) {
      this.log(`${this.pname(p)} captures the ${this.laneName(laneId)} from ${this.pname(from)} with ${d.name}!`, 'territory', { hl: 'capture', p, d: { card: d.id, lane: laneId } });
      this.emit({ t: 'capture', lane: laneId, p, from, cardId: d.id });
      this.fire('capture', { p, lane: laneId, from });
    } else {
      this.log(`${this.pname(p)} claims the ${this.laneName(laneId)} with ${d.name}.`, 'territory', { hl: 'claim', p, d: { card: d.id, lane: laneId } });
      this.emit({ t: 'zone', lane: laneId, p, cardId: d.id });
    }
    this.fire('zone', { p, lane: laneId, iid });
    this.flushTriggers();
    this.checkpoint();
    return ok();
  }

  // ---- Build ----
  // Phase 2.2: Structures are built during the Main Phase, one construction per turn.
  buildCheck(p, tile) {
    if (!tile || !this.topo.onBoard(tile.x, tile.y)) return no('tile', 'That tile is not on the battlefield.');
    const laneId = this.laneAt(tile.x, tile.y);
    if (!laneId) return no('void', 'Structures cannot be built in the Void.');
    const lane = this.s.lanes[laneId];
    if (!lane.zone || lane.zone.owner !== p) return no('zone', 'Build on a Lane where you control the Zone.');
    if (lane.struct) return no('one-per-lane', 'Each Lane holds only one Structure.');
    if (this.contested(laneId)) return no('contested', 'Enemy Identities occupy the Ruins. No one may build in a Contested Lane until they are cleared.');
    if (this.s.phase === 'end') return no('phase', 'The Main Phase has passed this turn.');
    { const wait = this.rebuildWait(laneId); if (wait) return no('rebuild', `These Ruins can be rebuilt in ${wait === 1 ? '1 round' : `${wait} rounds`} (a Custom Game rule).`); }
    if ((this.s.players[p].builtThisTurn || 0) >= C.BUILDS_PER_TURN) return no('one-per-turn', 'You have already built a Structure this turn: one construction per turn.');
    const site = lane.site;
    if (site && (tile.x !== site.x || tile.y !== site.y)) return no('site', 'Structures in this Lane go on its marked site.');
    if (this.occupied(tile.x, tile.y)) return no('occupied', site ? 'An Identity stands on the site. It must move off before anything is built there.' : 'That tile is occupied.');
    return ok({ lane: laneId });
  }
  cmdBuild(p, iid, tile) {
    const [d, err] = this.handCard(p, iid, 'Structure');
    if (err) return err;
    const chk = this.buildCheck(p, tile);
    if (!chk.ok) return chk;
    this.removeFromHand(p, iid);
    this.s.players[p].builtThisTurn = (this.s.players[p].builtThisTurn || 0) + 1;
    const lane = this.s.lanes[chk.lane];
    const onRuins = !!lane.ruins;
    const st = { kind: 'struct', iid, cardId: d.id, owner: p, x: tile.x, y: tile.y, lane: chk.lane, dmg: 0, mods: [], builtSeq: ++this.s.seq, builtTurn: this.s.turn };
    this.s.structs[iid] = st;
    this.setZone(iid, 'field');
    lane.struct = iid;
    lane.everStruct = true;
    lane.protect = null;
    if (!lane.site) lane.site = { x: tile.x, y: tile.y }; // §1.1: the first Structure marks the Lane's site
    lane.ruins = false;
    this.endContest(lane, true);
    if (lane.razed === p) this.feat(p, 'rebuilds'); // GP17 / GP49
    lane.razed = null;
    if (this.flagged(p, 'homeless')) this.flag(p, 'rebuilt'); // GP18
    this.s.players[p].established = true;
    this.s.stats[p].builds++;
    this.useCard(p, d.id, iid);
    this.dirty();
    this.log(onRuins ? `${this.pname(p)} rebuilds on the Ruins in the ${this.laneName(chk.lane)}: ${d.name}.` : `${this.pname(p)} builds ${d.name} in the ${this.laneName(chk.lane)}.`, 'territory', { hl: 'build', p, d: { src: { s: iid }, card: d.id, at: { x: tile.x, y: tile.y }, lane: chk.lane } });
    this.emit({ t: 'build', struct: iid, cardId: d.id, p, x: tile.x, y: tile.y, lane: chk.lane, rebuild: onRuins });
    this.fire('build', { p, struct: iid, iid });
    this.rehouse();
    this.flushTriggers();
    this.checkpoint();
    return ok();
  }

  // ---- Summon ----
  summonCheck(p, structIid, tile) {
    const st = this.struct(structIid);
    if (!st || st.owner !== p) return no('structure', 'Summon through one of your own Structures.');
    if (this.housed(st).length >= this.capacity(st)) return no('housing', `${this.cname(st)} has no free Housing.`);
    if (!tile || this.laneAt(tile.x, tile.y) !== st.lane) return no('lane', "Deploy on a vacant tile in that Structure's Lane.");
    if (this.occupied(tile.x, tile.y)) return no('occupied', 'That tile is occupied.');
    return ok();
  }
  cmdSummon(p, iid, structIid, tile) {
    const [d, err] = this.handCard(p, iid, 'Identity');
    if (err) return err;
    const pe = this.phaseOk('summon');
    if (pe) return pe;
    this.rehouse(); // mandatory reassignment happens before any new summon
    const chk = this.summonCheck(p, structIid, tile);
    if (!chk.ok) return chk;
    this.setPhase('summon');
    this.removeFromHand(p, iid);
    const u = this.makeUnit(iid, p, tile.x, tile.y);
    u.house = structIid;
    u.assignedAt = ++this.s.seq;
    this.s.stats[p].summons++;
    this.peak(p, 'peakUnits', this.unitsOf(p).length);
    this.useCard(p, d.id, iid);
    this.log(`${this.pname(p)} summons ${d.name}.`, 'summon', { d: { src: { u: iid }, card: d.id, at: { x: tile.x, y: tile.y }, tgt: structIid != null ? { s: structIid } : null } });
    this.emit({ t: 'summon', unit: iid, cardId: d.id, p, x: tile.x, y: tile.y, struct: structIid });
    this.fire('summon', { unit: iid, p, struct: structIid });
    this.flushTriggers();
    this.checkpoint();
    return ok();
  }

  // ---- Equipment ----
  attachCheck(p, d, uid) {
    const u = this.unit(uid);
    if (!u || u.owner !== p) return no('unit', 'Attach to one of your Identities.');
    if (u.token && d.type === 'Equipment') return no('token', 'Tokens cannot carry Equipment.');
    const slot = d.type === 'Equipment' ? 'eq' : 'cons';
    if (u[slot]) return no('slot', `${this.cname(u)} has no free ${d.type} slot.`);
    if (d.attachTo && !FX.evalWhen(this, d.attachTo, { p, self: u, subj: u })) return no('eligibility', `${d.name} cannot be attached to ${this.cname(u)}.`);
    return ok({ slot });
  }
  cmdAttach(p, iid, uid) {
    const [d, err] = this.handCard(p, iid);
    if (err) return err;
    if (d.type !== 'Equipment' && d.type !== 'Consumable') return no('type', 'Only Equipment and Consumables can be attached.');
    const pe = this.phaseOk('equip');
    if (pe) return pe;
    const chk = this.attachCheck(p, d, uid);
    if (!chk.ok) return chk;
    this.setPhase('equip');
    this.removeFromHand(p, iid);
    const u = this.unit(uid);
    u[chk.slot] = iid;
    this.setZone(iid, 'attached');
    if (d.type === 'Equipment') { this.s.stats[p].equips++; this.useCard(p, d.id, iid); }
    // A legal Consumable attachment earns its copy base card XP even if it never triggers
    // (M.10). It marks only that copy: it is not a play for statistics or quests.
    else { const st = this.s.stats[p]; const m = st.instUse || (st.instUse = {}); m[iid] = (m[iid] || 0) + 1; }
    this.dirty();
    this.log(`${this.pname(p)} attaches ${d.name} to ${this.cname(u)}.`, 'card', { d: { card: d.id, tgt: refOf(u) } });
    this.emit({ t: 'attach', unit: uid, cardId: d.id, p, slot: chk.slot });
    this.fire('attach', { unit: uid, cardId: d.id, type: d.type });
    this.flushTriggers();
    this.checkpoint();
    return ok();
  }

  // ---- Movement & combat (GDD 18.10 / 18.11) ----
  ownUnit(p, uid) {
    const u = this.unit(uid);
    if (!u || u.owner !== p) return [null, no('unit', 'Select one of your Identities.')];
    return [u, null];
  }
  combatReady(u) {
    if (PHASE_INDEX[this.s.phase] > PHASE_INDEX.main) return no('phase', 'The Main Phase has ended this turn.');
    if (u.actState === 'done') return no('finished', `${this.cname(u)} has completed its activation.`);
    if (this.hasMod(u, 'stun')) return no('stunned', `${this.cname(u)} is stunned.`);
    return null;
  }
  reachFor(u) {
    if (!u || u.moved || u.combat || this.hasMod(u, 'root') || this.hasMod(u, 'stun')) return new Map([[tileKey(u.x, u.y), { cost: 0, prev: -1 }]]);
    return reachable(this.topo, this.moveBlockedFn(u), u, this.apLeft(u));
  }
  // Voluntary movement: as blockedFn, and a Plane lock (Perimeter Lockdown) keeps the Identity in
  // the Plane it stood in when the lock was applied.
  moveBlockedFn(u) {
    const base = this.blockedFn(u);
    const lock = u.mods.find((m) => m.k === 'laneLock');
    if (!lock) return base;
    return (x, y) => base(x, y) || this.laneAt(x, y) !== lock.lane;
  }
  moveCheck(u) {
    const r = this.combatReady(u);
    if (r) return r;
    if (u.combat) return no('combat-begun', 'Movement ends once an Identity attacks or uses an ability.');
    if (u.moved) return no('moved', `${this.cname(u)} has already moved this turn.`);
    if (this.hasMod(u, 'root')) return no('rooted', `${this.cname(u)} is rooted and cannot move.`);
    return null;
  }
  cmdMove(p, uid, to, path) {
    const [u, err] = this.ownUnit(p, uid);
    if (err) return err;
    const bad = this.moveCheck(u);
    if (bad) return bad;
    if (!to && path && path.length) to = path[path.length - 1];
    if (!to) return no('tile', 'Choose a destination.');
    this.setPhase('combat');
    this.beginActivation(u);
    if (this.gone(u)) return ok();
    let route;
    if (path && path.length) {
      if (!validRoute(this.topo, this.moveBlockedFn(u), u, path)) return no('path', 'That route is not legal.');
      if (path.length > this.apLeft(u)) return no('ap', `That route needs ${path.length} AP; ${this.cname(u)} has ${this.apLeft(u)}.`);
      route = path;
    } else {
      const reach = this.reachFor(u);
      const k = tileKey(to.x, to.y);
      if (!reach.has(k) || (to.x === u.x && to.y === u.y)) return no('reach', this.occupied(to.x, to.y) ? 'That tile is occupied.' : `Out of reach (${this.apLeft(u)} AP).`);
      route = pathTo(reach, k).slice(1);
    }
    const from = { x: u.x, y: u.y };
    u.x = to.x; u.y = to.y;
    u.apUsed += route.length;
    u.actMoved = (u.actMoved || 0) + route.length;
    u.moved = true;
    this.s.stats[p].tiles += route.length;
    this.voidCrossing(p, from, route);
    this.dirty();
    this.emit({ t: 'move', unit: uid, from, path: route });
    OB.entered(this, u, route);
    this.log(`${this.cname(u)} moves ${route.length} tile${route.length === 1 ? '' : 's'}.`, 'move', { d: { src: { u: uid }, card: u.cardId, from, to: { x: u.x, y: u.y }, cost: route.length, unit: 'AP', path: route.map((t) => ({ x: t.x, y: t.y })) } });
    const adj = this.adjacentUnits(u);
    this.fire('move', {
      unit: uid, from, to, steps: route.length,
      adjEnemyAfter: adj.some((x) => this.foes(x.owner, u.owner)),
      adjAllyAfter: adj.some((x) => x !== u && this.allied(x.owner, u.owner)),
      usedAllAp: this.apLeft(u) === 0,
    });
    this.flushTriggers();
    this.checkpoint();
    return ok();
  }
  // GP07: a move that passes through the Void and ends in an opponent's territory.
  voidCrossing(p, from, route) {
    if (!route.length) return;
    // A crossing (2.3 detail) is a move that leaves the Void, counted once, also step by step;
    // GP07 needs one that ends in an opponent's territory.
    const end = route[route.length - 1];
    if (this.isVoid(end.x, end.y) || ![from, ...route].some((t) => this.isVoid(t.x, t.y))) return;
    this.feat(p, 'voidCrossings');
    if (this.flagged(p, 'voidCross')) return;
    const lane = this.s.lanes[this.laneAt(end.x, end.y)];
    if (!lane || lane.homeOf == null || lane.homeOf < 0 || !this.foes(lane.homeOf, p)) return;
    this.flag(p, 'voidCross');
  }
  cmdStep(p, uid, to) {
    const [u, err] = this.ownUnit(p, uid);
    if (err) return err;
    if (!u.steps) return no('steps', `${this.cname(u)} has no free movement.`);
    if (this.hasMod(u, 'root') || this.hasMod(u, 'stun')) return no('rooted', `${this.cname(u)} cannot move.`);
    if (!to || cheb(u, to) !== 1 || !canStep(this.topo, this.blockedFn(u), u.x, u.y, to.x, to.y)) return no('tile', 'Free movement is one legal step to an adjacent vacant tile.');
    const from = { x: u.x, y: u.y };
    u.x = to.x; u.y = to.y; u.steps--;
    this.voidCrossing(p, from, [to]);
    this.dirty();
    this.emit({ t: 'move', unit: uid, from, path: [to], free: true });
    OB.entered(this, u, [to]);
    this.log(`${this.cname(u)} takes a free step.`, 'move', { d: { src: { u: uid }, card: u.cardId, from, to: { x: u.x, y: u.y }, cost: 0, unit: 'AP' } });
    this.fire('move', { unit: uid, from, to, steps: 1, free: true, adjEnemyAfter: this.adjacentUnits(u).some((x) => this.foes(x.owner, u.owner)) });
    this.flushTriggers();
    this.checkpoint();
    return ok();
  }
  attackTargets(u) {
    if (!u) return [];
    const R = this.stat(u, 'rp');
    const out = [];
    for (const e of [...this.allUnits(), ...this.allStructs()]) {
      if (!this.foes(e.owner, u.owner) || this.doomed(e)) continue;
      if (cheb(u, e) > R) continue;
      if (e.kind === 'unit' && (this.hasMod(e, 'untargetable') || !this.samePlane(u, e))) continue;
      out.push(refOf(e));
    }
    return out;
  }
  attackCheck(u, tref) {
    const r = this.combatReady(u);
    if (r) return r;
    const t = this.entityRef(tref);
    if (!t || this.doomed(t)) return no('target', 'Choose an enemy Identity or Structure.');
    if (!this.foes(t.owner, u.owner)) return no('target', 'You can only attack opponents.');
    if (t.kind === 'unit' && this.hasMod(t, 'untargetable')) return no('target', `${this.cname(t)} cannot be targeted right now.`);
    const R = this.stat(u, 'rp');
    if (t.kind === 'unit' && !this.samePlane(u, t)) return no('plane', `${this.cname(t)} is ${this.laneOf(t) ? 'in the ' + this.laneName(this.laneOf(t)) : 'in the Void'}: Identities attack only within the same Plane, or both in the Void.`);
    if (cheb(u, t) > R) return no('range', `Out of Range: ${cheb(u, t)} tiles away, ${this.cname(u)} has ${R} RP.`);
    const cost = this.attackCost(u);
    if (this.curMp(u) < cost) return no('mp', `Requires ${cost} MP; ${this.cname(u)} has ${this.curMp(u)}.`);
    return null;
  }
  cmdAttack(p, uid, tref) {
    const [u, err] = this.ownUnit(p, uid);
    if (err) return err;
    const bad = this.attackCheck(u, tref);
    if (bad) return bad;
    this.setPhase('combat');
    this.beginActivation(u);
    if (this.gone(u)) return ok();
    const bad2 = this.attackCheck(u, tref);
    if (bad2) return bad2;
    const t = this.entityRef(tref);
    u.combat = true; // attacking ends ordinary movement
    const cost = this.attackCost(u);
    this.spendMp(u, cost);
    this.feat(p, 'mpAttack', cost);
    if (t.kind === 'unit') t.enemyTargeted = true;
    this.s.stats[p].attacks++;
    const item = this.pushStack({ kind: 'attack', p, unit: u.iid, cardId: u.cardId, target: refOf(t), retaliate: false, cost });
    this.log(`${this.cname(u)} attacks ${this.cname(t)}.`, 'combat', { d: { src: refOf(u), card: u.cardId, tgt: refOf(t), cost, unit: 'MP' } });
    this.emit({ t: 'declare', unit: u.iid, target: refOf(t) });
    this.fire('attack', { unit: u.iid, target: t.iid, kind: 'attack' });
    if (t.kind === 'unit') this.fire('attacked', { unit: t.iid, source: u.iid, kind: 'attack' });
    this.flushTriggers();
    this.settleDefeats();
    if (this.s.over) return ok();
    if (!this.gone(u) && t.kind === 'unit' && !this.gone(t) && this.canRetaliate(t, u)) {
      this.s.pending = { kind: 'retaliate', p: t.owner, unit: t.iid, attacker: u.iid, item: item.id, cost: this.retaliationCost(t) };
      this.dirty();
      this.emit({ t: 'retaliateAsk', p: t.owner, unit: t.iid, attacker: u.iid });
      return ok();
    }
    this.openWindow(p);
    return ok();
  }
  cmdRetaliate(p, yes) {
    const s = this.s;
    const pend = s.pending;
    if (pend && pend.kind === 'choice' && pend.p === p) return this.cmdChoice(p, yes);
    if (!pend || pend.kind !== 'retaliate' || pend.p !== p) return no('pending', 'There is no retaliation decision for you.');
    const def = this.unit(pend.unit);
    const att = this.unit(pend.attacker);
    const item = s.stack.find((x) => x.id === pend.item);
    s.pending = null;
    if (yes && def && att && item && this.canRetaliate(def, att)) {
      const cost = this.retaliationCost(def, true);
      this.spendMp(def, cost); // the defender commits MP at declaration
      this.feat(def.owner, 'mpRetal', cost);
      if (this.curMp(def) < this.retaliationCost(def)) def.drained = s.turn; // GP47: nothing left to answer with
      item.retaliate = true;
      this.log(`${this.cname(def)} commits ${cost} MP to retaliate.`, 'combat');
      this.emit({ t: 'retaliateYes', unit: def.iid });
    } else this.emit({ t: 'retaliateNo', unit: pend.unit });
    this.dirty();
    this.openWindow(item ? item.p : s.active);
    return ok();
  }
  // An ability's yes / no choice for an opponent (Riddle of Misfortune, A Helping Hand). It uses
  // the retaliation decision's command and timers: yes takes the choice's first option.
  cmdChoice(p, yes) {
    const s = this.s, pend = s.pending;
    const item = s.stack.find((x) => x.id === pend.item);
    s.pending = null;
    if (item) {
      item.choice = !!yes;
      const u = this.unit(item.unit), ab = u && this.abilityByKey(u, item.key);
      if (yes && ab && ab.choice && ab.choice.yesMp) { const t = this.unit(pend.unit); if (t) this.spendMp(t, ab.choice.yesMp); }
      this.log(`${this.pname(p)} chooses: ${yes ? pend.yes : pend.no}.`, 'ability');
      this.emit({ t: 'choice', p, yes: !!yes, ability: pend.ability });
    }
    this.dirty();
    this.openWindow(item ? item.p : s.active);
    return ok();
  }
  abilityCheck(u, key, targets, asResponse) {
    const ab = this.abilityByKey(u, key);
    if (!ab) return [null, no('ability', 'Unknown ability.')];
    if (asResponse) {
      if (!ab.response) return [null, no('timing', `${ab.name} cannot be used as a response.`)];
      if (this.hasMod(u, 'stun')) return [null, no('stunned', `${this.cname(u)} is stunned.`)];
    } else {
      const r = this.combatReady(u);
      if (r) return [null, r];
    }
    if (ab.req && !FX.evalWhen(this, ab.req, { p: u.owner, self: u, subj: u })) return [null, no('condition', ab.reqText || `${ab.name}'s condition is not met.`)];
    if (ab.limit && !this.limitOk(ab.limit, `${u.iid}:${key}`, { anchor: u })) return [null, no('limit', `${ab.name} can only be used once per ${ab.limit === 'act' ? 'activation' : ab.limit}.`)];
    const cost = this.abilityCost(u, ab);
    if (this.curMp(u) < cost) return [null, no('mp', `Requires ${cost} MP; ${this.cname(u)} has ${this.curMp(u)}.`)];
    if (targets && !FX.checkTargets(this, ab.targets, targets, { p: u.owner, self: u })) return [null, no('targets', `Choose legal targets for ${ab.name}.`)];
    return [ab, null];
  }
  cmdAbility(p, uid, key, targets, asResponse) {
    const [u, err] = this.ownUnit(p, uid);
    if (err) return err;
    const [ab, bad] = this.abilityCheck(u, key, targets, asResponse);
    if (bad) return bad;
    if (!asResponse) {
      this.setPhase('combat');
      this.beginActivation(u);
      if (this.gone(u)) return ok();
      u.combat = true; // using an ability ends ordinary movement
    }
    const cost = this.abilityCost(u, ab, true);
    if (this.curMp(u) < cost) return no('mp', `Requires ${cost} MP.`);
    this.useLimit(ab.limit, `${u.iid}:${key}`, { anchor: u });
    this.spendMp(u, cost);
    this.feat(p, 'mpAbility', cost);
    for (const t of targets) { const e = this.entityRef(t); if (e && e.kind === 'unit' && this.foes(e.owner, p)) e.enemyTargeted = true; }
    const item = this.pushStack({ kind: 'ability', p, unit: u.iid, key, name: ab.name, cardId: u.cardId, targets, cost, retaliate: false });
    this.log(`${this.cname(u)} uses ${ab.name}${cost ? ` (${cost} MP)` : ''}.`, 'ability', { d: { src: refOf(u), card: u.cardId, cost, unit: 'MP', targets: targets.filter(Boolean) } });
    this.emit({ t: 'abilityDeclare', unit: u.iid, name: ab.name, targets, recipe: ab.recipe || null });
    if (asResponse) this.s.stats[p].responses++;
    // An ability that attacks is declared as an attack: on-attack effects trigger and the target
    // may retaliate, as for a basic attack (§10), unless the ability says it cannot.
    const at = ab.attack != null ? this.entityRef(targets[ab.attack]) : null;
    if (at && this.foes(at.owner, p)) {
      this.emit({ t: 'declare', unit: u.iid, target: refOf(at), ability: ab.name });
      this.fire('attack', { unit: u.iid, target: at.iid, kind: 'attack', ability: true });
      if (at.kind === 'unit') this.fire('attacked', { unit: at.iid, source: u.iid, kind: 'attack', ability: true });
    }
    this.flushTriggers();
    this.settleDefeats();
    if (this.s.over) return ok();
    const blockRetal = ab.noRetal && at && FX.evalWhen(this, ab.noRetal, { p, self: u, subj: u, tgt: at });
    if (at && at.kind === 'unit' && !this.gone(u) && !this.gone(at) && !blockRetal && this.foes(at.owner, p) && this.canRetaliate(at, u)) {
      this.s.pending = { kind: 'retaliate', p: at.owner, unit: at.iid, attacker: u.iid, item: item.id, cost: this.retaliationCost(at) };
      this.dirty();
      this.emit({ t: 'retaliateAsk', p: at.owner, unit: at.iid, attacker: u.iid });
      return ok();
    }
    // A choice the ability gives an opponent (yes / no), made now, before responses.
    if (ab.choice) {
      const tgt = this.entityRef(targets[0]);
      const chooser = tgt ? tgt.owner : this.foesOf(p)[0];
      const can = chooser != null && (!ab.choice.yesReq || FX.evalWhen(this, ab.choice.yesReq, { p: chooser, self: tgt, subj: tgt || u, tgt: u }));
      if (can) {
        this.s.pending = { kind: 'choice', p: chooser, unit: tgt ? tgt.iid : null, attacker: u.iid, item: item.id, q: ab.choice.q, yes: ab.choice.yes, no: ab.choice.no, ability: ab.name };
        this.dirty();
        this.emit({ t: 'choiceAsk', p: chooser, unit: tgt ? tgt.iid : null, attacker: u.iid, ability: ab.name });
        return ok();
      }
    }
    this.openWindow(p);
    return ok();
  }
  consumeCheck(u, targets, asResponse) {
    if (!u.cons) return [null, no('consumable', `${this.cname(u)} has no Consumable attached.`)];
    const d = this.def(this.s.inst[u.cons].cardId);
    if (!d.use) return [null, no('consumable', `${d.name} works automatically.`)];
    if (asResponse && !d.response) return [null, no('timing', `${d.name} cannot be used as a response.`)];
    if (!asResponse && this.s.phase === 'draw') return [null, no('phase', 'Not during the Draw Phase.')];
    if (d.use.req && !FX.evalWhen(this, d.use.req, { p: u.owner, self: u, subj: u })) return [null, no('condition', `${d.name}'s condition is not met.`)];
    if (targets && !FX.checkTargets(this, d.use.targets, targets, { p: u.owner, self: u, bearer: u })) return [null, no('targets', `Choose legal targets for ${d.name}.`)];
    return [d, null];
  }
  cmdConsume(p, uid, targets, asResponse) {
    const [u, err] = this.ownUnit(p, uid);
    if (err) return err;
    const [d, bad] = this.consumeCheck(u, targets, asResponse);
    if (bad) return bad;
    const iid = u.cons;
    u.cons = null;
    this.setZone(iid, 'stack');
    this.dirty();
    this.pushStack({ kind: 'consume', p, unit: u.iid, card: iid, cardId: d.id, targets });
    this.log(`${this.cname(u)} uses ${d.name}.`, 'card', { d: { src: refOf(u), card: d.id, targets: (targets || []).filter(Boolean) } });
    this.emit({ t: 'consumeDeclare', unit: u.iid, cardId: d.id });
    if (asResponse) this.s.stats[p].responses++;
    this.openWindow(p);
    return ok();
  }
  cardCheck(p, iid, targets, asResponse) {
    const [d, err] = this.handCard(p, iid);
    if (err) return [null, err];
    if (d.type !== 'Action' && d.type !== 'Event') return [null, no('type', 'Only Actions and Events are played this way.')];
    const play = d.play || {};
    const timing = play.timing || 'main';
    if (asResponse && timing === 'main') return [null, no('timing', `${d.name} cannot be played as a response.`)];
    if (!asResponse) {
      if (timing === 'response') return [null, no('timing', `${d.name} can only be played as a response.`)];
      if (this.s.phase === 'draw') return [null, no('phase', 'Not during the Draw Phase.')];
    }
    if (play.req && !this.reqOk(p, play.req)) return [null, no('condition', play.reqText || `${d.name}'s requirement is not met.`)];
    // Phenomena (3.14): one copy of the same rule at a time; a second copy cannot be played while it holds.
    if (d.cls === 'Phenomenon' && this.s.events.some((ev) => ev.cardId === d.id)) return [null, no('condition', `${d.name} is already in effect.`)];
    if (targets && !FX.checkTargets(this, play.targets, targets, { p })) return [null, no('targets', `Choose legal targets for ${d.name}.`)];
    return [d, null];
  }
  reqOk(p, req) {
    if (req.units != null && this.unitsOf(p).length < req.units) return false;
    if (req.structs != null && this.structsOf(p).length < req.structs) return false;
    if (req.lanes != null && this.lanesControlled(p) < req.lanes) return false;
    if (req.enemyUnits != null && this.allUnits().filter((u) => this.foes(u.owner, p)).length < req.enemyUnits) return false;
    if (req.faction && !this.unitsOf(p).some((u) => this.faction(u) === req.faction)) return false;
    if (req.vulnerable && !(this.unitsOf(p).length + this.structsOf(p).length <= req.vulnerable)) return false;
    if (req.signs != null && (this.s.players[p].signs || 0) < req.signs) return false;
    return true;
  }
  cmdPlay(p, iid, targets, asResponse) {
    const [d, bad] = this.cardCheck(p, iid, targets, asResponse);
    if (bad) return bad;
    this.removeFromHand(p, iid);
    this.setZone(iid, 'stack');
    for (const t of targets) { const e = this.entityRef(t); if (e && e.kind === 'unit' && this.foes(e.owner, p)) e.enemyTargeted = true; }
    this.pushStack({ kind: 'card', p, card: iid, cardId: d.id, targets });
    this.log(`${this.pname(p)} plays ${d.name}${asResponse ? ' in response' : ''}.`, 'card', { d: { card: d.id, targets: (targets || []).filter(Boolean) } });
    this.emit({ t: 'cardDeclare', p, cardId: d.id, targets, response: asResponse });
    if (asResponse) this.s.stats[p].responses++;
    this.openWindow(p);
    return ok();
  }
  cmdPass(p) {
    const s = this.s;
    if (!s.prio) return no('priority', 'There is nothing to respond to.');
    if (s.prio.p !== p) return no('priority', `${this.pname(s.prio.p)} has priority.`);
    s.prio.passes++;
    this.emit({ t: 'pass', p });
    this.dirty();
    if (s.prio.passes >= this.alivePlayers().length) this.resolveStack();
    else { s.prio.p = this.nextAlive(p); this.emit({ t: 'priority', p: s.prio.p }); }
    return ok();
  }
  cmdFinish(p, uid) {
    const [u, err] = this.ownUnit(p, uid);
    if (err) return err;
    if (u.actState === 'done') return no('finished', 'Already finished.');
    if (u.actState === 'ready') { const cur = this.s.activeUnit && this.unit(this.s.activeUnit); if (cur) this.finishActivation(cur); u.actState = 'active'; u.actCount++; this.s.activeUnit = u.iid; }
    this.finishActivation(u);
    this.checkpoint();
    return ok();
  }
  cmdEndTurn(p, discard) {
    const P = this.s.players[p];
    for (const iid of discard) if (!P.hand.includes(iid)) return no('card', 'You can only discard cards from your hand.');
    this.endTurn(p, discard, false);
    return ok();
  }
  cmdTimeout(p) {
    if (this.s.active !== p) return no('turn', 'Not your turn.');
    this.log(`${this.pname(p)}'s turn timer expires; their hand is kept.`, 'turn');
    this.emit({ t: 'timeout', p });
    this.endTurn(p, [], true);
    return ok();
  }
  cmdSurrender(p) {
    const s = this.s;
    if (!s.players[p] || !s.players[p].alive) return no('out', 'Already out.');
    s.players[p].surrendered = true;
    const wasActive = s.active === p;
    if (s.pending && s.pending.p === p) s.pending = null;
    this.eliminate(p, 'surrender');
    this.checkVictory([p]);
    if (s.over) return ok();
    if (wasActive) {
      for (const it of s.stack) if (it.card) this.toDiscard(it.card);
      s.stack = []; s.prio = null; s.pending = null;
      this.expireTimed((ex) => ex.at === 'turnEnd' && ex.turn <= s.turn); // their turn is over
    }
    this.checkpoint(); // ending their effects can end another player's survival protection (GDD 18.28)
    if (s.over) return ok();
    if (wasActive) this.startTurn(this.nextAlive(p));
    return ok();
  }

  // ===================================================================================================
  // Queries for interfaces and AI
  // ===================================================================================================
  zoneLanes(p) { return this.laneIds().filter((l) => this.zoneCheck(p, l).ok); }
  // Rounds left before Ruins may be rebuilt (Custom Game rule 'rebuild'); 0 when they may.
  rebuildWait(laneId) {
    const n = this.custom.rebuild, lane = this.s.lanes[laneId];
    if (!n || !lane || !lane.ruins || lane.destroyedRound == null) return 0;
    return Math.max(0, n - (this.s.round - lane.destroyedRound));
  }
  buildTiles(p) {
    const out = [];
    for (const l of this.laneIds()) {
      const lane = this.s.lanes[l];
      if (!lane.zone || lane.zone.owner !== p || lane.struct) continue;
      if (lane.site) { if (this.buildCheck(p, lane.site).ok) out.push({ x: lane.site.x, y: lane.site.y }); continue; }
      if (this.contested(l) || this.s.phase === 'end' || (this.s.players[p].builtThisTurn || 0) >= C.BUILDS_PER_TURN) continue;
      for (const t of this.topo.laneTiles(l)) if (!this.occupied(t.x, t.y)) out.push(t);
    }
    return out;
  }
  // Ruins of a Lane: who holds them and how long the defender has (for interfaces and AI).
  ruinsInfo(laneId) {
    const s = this.s, lane = s.lanes[laneId];
    if (!lane || !lane.ruins || !lane.site) return null;
    const c = lane.contest;
    const D = c ? s.players[c.defender] : null;
    return {
      site: lane.site, occupiers: this.occupiers(laneId).map((u) => u.iid), contest: c || null,
      // The defender's deciding turn has finished: the Lane becomes unclaimed as the attacker's next turn starts.
      due: !!(c && D && D.turnsCompleted >= c.need),
      defenderTurnLeft: !!(c && D && D.turnsCompleted < c.need),
    };
  }
  summonOptions(p) {
    const out = [];
    for (const st of this.structsOf(p)) {
      if (this.housed(st).length >= this.capacity(st)) continue;
      const tiles = this.topo.laneTiles(st.lane).filter((t) => !this.occupied(t.x, t.y));
      if (tiles.length) out.push({ struct: st.iid, tiles });
    }
    return out;
  }
  attachTargets(p, iid) {
    const d = this.def(this.s.inst[iid].cardId);
    return this.unitsOf(p).filter((u) => this.attachCheck(p, d, u.iid).ok).map((u) => u.iid);
  }
  whyNot(p, iid) {
    const s = this.s;
    if (!s.inst[iid]) return 'Unknown card.';
    const d = this.def(s.inst[iid].cardId);
    if (s.over) return 'The match is over.';
    if (s.pending) return 'Waiting for a retaliation decision.';
    if (s.prio) {
      if (s.prio.p !== p) return 'Waiting for another player to respond.';
      if (d.type === 'Action' || d.type === 'Event') {
        const [, e] = this.cardCheck(p, iid, null, true);
        if (e) return e.msg;
        return FX.hasTargets(this, (d.play || {}).targets, { p }) ? null : 'No legal targets.';
      }
      return 'Only responses can be played now.';
    }
    if (s.active !== p) return 'It is not your turn.';
    switch (d.type) {
      case 'Zone': { const e = this.phaseOk('zone'); if (e) return e.msg; return this.zoneLanes(p).length ? null : 'No Lane can take this Zone right now.'; }
      case 'Structure': {
        if (this.buildTiles(p).length) return null;
        const mine = this.laneIds().map((l) => s.lanes[l]).filter((l) => l.zone && l.zone.owner === p && !l.struct);
        if (mine.some((l) => this.contested(l.id))) return 'Enemy Identities occupy your Ruins. Clear them before you rebuild.';
        const e = this.phaseOk('main');
        if (e) return e.msg;
        if ((s.players[p].builtThisTurn || 0) >= C.BUILDS_PER_TURN) return 'You have already built a Structure this turn: one construction per turn.';
        if (mine.some((l) => l.site && this.occupied(l.site.x, l.site.y))) return 'An Identity stands on your Structure site. Move it off to build there.';
        return 'You need a Lane with your Zone and no Structure.';
      }
      case 'Identity': { const e = this.phaseOk('summon'); if (e) return e.msg; return this.summonOptions(p).length ? null : 'No Structure has free Housing.'; }
      case 'Equipment': case 'Consumable': { const e = this.phaseOk('equip'); if (e) return e.msg; return this.attachTargets(p, iid).length ? null : `No Identity has a free ${d.type} slot.`; }
      default: {
        const [, e] = this.cardCheck(p, iid, null, false);
        if (e) return e.msg;
        return FX.hasTargets(this, (d.play || {}).targets, { p }) ? null : 'No legal targets.';
      }
    }
  }
  responseOptions(p) {
    const s = this.s;
    const out = [];
    if (!s.prio || s.prio.p !== p) return out;
    for (const iid of s.players[p].hand) {
      const d = this.def(s.inst[iid].cardId);
      if (d.type !== 'Action' && d.type !== 'Event') continue;
      const timing = (d.play && d.play.timing) || 'main';
      if (timing === 'main') continue;
      const [, e] = this.cardCheck(p, iid, null, true);
      if (!e && FX.hasTargets(this, d.play.targets, { p })) out.push({ kind: 'card', card: iid, cardId: d.id });
    }
    for (const u of this.unitsOf(p)) {
      if (u.cons) {
        const d = this.def(s.inst[u.cons].cardId);
        if (d.response && d.use && FX.hasTargets(this, d.use.targets, { p, self: u, bearer: u })) out.push({ kind: 'consume', unit: u.iid, cardId: d.id });
      }
      for (const a of this.abilityList(u)) {
        if (!a.ab.response || this.hasMod(u, 'stun')) continue;
        if (this.curMp(u) < this.abilityCost(u, a.ab)) continue;
        if (a.ab.limit && !this.limitOk(a.ab.limit, `${u.iid}:${a.key}`, { anchor: u })) continue;
        if (FX.hasTargets(this, a.ab.targets, { p, self: u })) out.push({ kind: 'ability', unit: u.iid, key: a.key, name: a.ab.name });
      }
    }
    return out;
  }
  hasLegalResponse(p) { return this.responseOptions(p).length > 0; }
  previewReach(uid) {
    // Reach as it will be once the activation begins (activation-start effects included).
    const u = this.unit(uid);
    if (!u) return new Map();
    if (u.actState !== 'ready' || this.s.active !== u.owner) return this.reachFor(u);
    const clone = new Game(jclone(this.s));
    const cu = clone.unit(uid);
    clone.beginActivation(cu);
    return clone.gone(cu) ? new Map() : clone.reachFor(cu);
  }
}

// ---------------------------------------------------------------------------
// Authorised view for one seat (GDD 18.17): opponents' hands and all deck order are hidden.
// ---------------------------------------------------------------------------
export function viewFor(state, p, spectator = false) {
  const v = jclone(state);
  const hidden = new Set();
  v.players.forEach((P, i) => {
    if ((spectator || i !== p) && !(!spectator && OB.revealedTo(P, p))) {
      for (const iid of P.hand) hidden.add(iid); P.hand = P.hand.map(() => null);
      // Which cards a player has drawn is private: it would reveal their hand (GDD 18.17).
      if (v.stats && v.stats[i]) v.stats[i] = { ...v.stats[i], drawnC: {} };
    }
    for (const iid of P.deck) hidden.add(iid);
    P.deck = P.deck.map(() => null);
    // Computer control is disclosed; difficulty, personality and style stay private (GDD 20.6).
    if (P.ai) P.ai = { computer: true };
  });
  for (const iid of hidden) delete v.inst[iid];
  // Permanent copy ids are internal (2.4, 18.2): only their owner sees them. The variant is
  // visible, since it is how the card looks on the battlefield.
  for (const I of Object.values(v.inst)) if (I && I.copy && (spectator || I.owner !== p)) delete I.copy;
  v.ev = redactEvents(state.ev, p, spectator);
  v.cmdSeen = [];
  // The seed and the generator's position would let a client recompute every shuffle, and with
  // it opposing deck order and hands (GDD 18.17): neither leaves the authority.
  v.rng = 0;
  v.seed = 0;
  // Curated opening hands (tutorials, scenarios) are read once when the match is created.
  if (v.rules && v.rules.opening) v.rules = { ...v.rules, opening: undefined };
  return v;
}
export function redactEvents(evs, p, spectator = false) {
  return (evs || []).map((e) => (e.t === 'draw' && (spectator || e.p !== p) ? { ...e, priv: null } : e));
}

export { keyXY, tileKey, cheb };
