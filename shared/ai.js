// Computer opponents (GDD Section 20). One shared policy for public matches, practice,
// the tutorial and automated testing.
//
// - Hybrid of rule-based setup, tactical evaluation and bounded search: candidate plans
//   are simulated on a sanitised clone of the state and scored by a positional evaluation.
// - Competence scales candidate breadth, search budget, threat awareness, response use and
//   evaluation noise. Weak policies make more (and bigger) legal mistakes; strong ones fewer.
// - Personality shifts preferences, never legality (GDD 20.5).
// - No hidden information: simulations reshuffle the AI's own deck, re-seed the RNG and never
//   look at opposing hands; opponents are assumed to pass inside simulations (GDD 20.4).
// - Stateless: every call recomputes from the state, so hosts can call it from anywhere and
//   replays stay deterministic (the AI's randomness is seeded from its seed and the state).

import { Game, tileKey, keyXY, cheb } from './engine.js';
import * as FX from './effects.js';
import * as C from './constants.js';
import { makeRng, hashString } from './rng.js';

// ---------------------------------------------------------------------------
// Personalities (GDD 20.5) — evaluation weights.
// ---------------------------------------------------------------------------
const BASE_W = {
  unit: 1, struct: 1, lane: 1, aggression: 1, risk: 1, keepMp: 1, kill: 1, structHit: 1, heal: 1, cards: 1, play: 1, respond: 1,
};
export const PROFILES = {
  Aggressor: { label: 'Aggressor', share: 0.8, w: { aggression: 1.7, risk: 0.6, keepMp: 0.5, kill: 1.3, structHit: 1.2, play: 1.1 } },
  Guardian: { label: 'Guardian', share: 0.35, w: { aggression: 0.6, risk: 1.5, keepMp: 1.7, struct: 1.4, respond: 1.4 } },
  Expansionist: { label: 'Expansionist', share: 0.6, w: { lane: 1.9, aggression: 0.9, struct: 1.2 } },
  Tactician: { label: 'Tactician', share: 0.55, w: { risk: 1.25, keepMp: 1.2, kill: 1.15 } },
  Opportunist: { label: 'Opportunist', share: 0.7, w: { kill: 1.6, structHit: 1.5, aggression: 1.15, risk: 0.9 } },
  Manipulator: { label: 'Manipulator', share: 0.5, w: { play: 1.6, respond: 1.6, cards: 0.7 } },
  Survivalist: { label: 'Survivalist', share: 0.4, w: { risk: 1.6, heal: 1.6, unit: 1.15, aggression: 0.8 } },
  Generalist: { label: 'Generalist', share: 0.55, w: {} },
};
export const PERSONALITY_NAMES = Object.keys(PROFILES);

// Competence profiles (GDD 20.14 / 20.18): knowledge, accuracy and foresight vary by decision
// area independently of personality. Each style raises some areas and lowers others by the
// same amount, so policies of equal overall competence still challenge players differently.
export const AREAS = ['territory', 'infrastructure', 'housing', 'positioning', 'combat', 'resources', 'synergy', 'counterplay'];
export const STRENGTHS = {
  Even: { label: 'Even', d: {} },
  Duelist: { label: 'Strong combat, weak territory', d: { combat: 0.2, territory: -0.2 } },
  Engineer: { label: 'Strong infrastructure, weak MP', d: { infrastructure: 0.2, housing: 0.1, resources: -0.3 } },
  Schemer: { label: 'Strong synergy, overaggressive positioning', d: { synergy: 0.2, counterplay: 0.1, positioning: -0.3 }, w: { aggression: 1.3, risk: 0.75 } },
  Warden: { label: 'Strong positioning, weak synergy', d: { positioning: 0.2, synergy: -0.2 } },
};
export const STRENGTH_NAMES = Object.keys(STRENGTHS);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const noiseFor = (k) => 260 * Math.pow(1 - k, 1.6) + 8;
const missFor = (k) => 0.32 * Math.pow(1 - k, 1.4);
// The policy as it applies to one decision area.
function area(pol, name) {
  const k = pol.areas[name];
  if (k == null || k === pol.skill) return pol;
  return { ...pol, skill: k, noise: noiseFor(k), miss: missFor(k), tiles: Math.round(3 + 11 * k), targets: Math.round(3 + 9 * k), threat: k > 0.25, respond: 0.25 + 0.75 * k, retalSense: k > 0.35 };
}
// Search stops at a deadline as well as at its simulation budget (GDD 20.10): a decision is
// always returned in bounded time, with whatever has been evaluated so far.
const late = (pol) => pol.deadline && Date.now() > pol.deadline;

// skill 0..1 -> search and accuracy parameters (GDD 20.4 / 20.13 / 20.14)
export function policy(cfg = {}, state = null) {
  const skill = Math.max(0, Math.min(1, cfg.skill != null ? cfg.skill : 0.5));
  const prof = PROFILES[cfg.persona] || PROFILES.Generalist;
  const style = STRENGTHS[cfg.style] || STRENGTHS.Even;
  const w = { ...BASE_W, ...prof.w };
  for (const [k, f] of Object.entries(style.w || {})) w[k] = (w[k] || 1) * f;
  // Weak resource sense spends MP more freely (20.13: MP overuse).
  const areas = Object.fromEntries(AREAS.map((a) => [a, clamp01(skill + (style.d[a] || 0))]));
  w.keepMp *= 0.6 + 0.8 * areas.resources;
  const salt = state ? `${state.turn}:${state.actionSeq}:${state.ver}` : '0';
  return {
    skill, persona: cfg.persona || 'Generalist', style: STRENGTHS[cfg.style] ? cfg.style : 'Even', areas, w, share: prof.share,
    deadline: cfg.timeMs === 0 ? 0 : Date.now() + (cfg.timeMs || 2500),
    rand: makeRng(hashString(`${cfg.seed || 1}:${salt}`)),
    noise: noiseFor(skill),                           // evaluation noise (plausible misjudgement)
    miss: missFor(skill),                             // chance to overlook a candidate
    tiles: Math.round(3 + 11 * skill),               // movement destinations considered per Identity
    targets: Math.round(3 + 9 * skill),              // target combinations considered per card/ability
    budget: Math.round(40 + 260 * skill),            // simulations per decision
    threat: skill > 0.25,                             // considers enemy reach when positioning
    respond: 0.25 + 0.75 * skill,                     // chance to consider responses at all
    retalSense: skill > 0.35,                         // weighs retaliation instead of always yes
  };
}

// ---------------------------------------------------------------------------
// Entry point: the next command for seat p, or null if p has no decision.
// cfg: { skill, persona, seed }
// ---------------------------------------------------------------------------
export function aiCommand(state, p, cfg = {}) {
  const G = new Game(state);
  const d = G.decision();
  if (!d || d.p !== p) return null;
  const pol = policy(cfg, state);
  pol.strat = strategy(G, p, pol);
  try {
    if (d.kind === 'retaliate') return decideRetaliation(G, p, area(pol, 'resources'));
    if (d.kind === 'response') return decideResponse(G, p, area(pol, 'counterplay'));
    return decideTurn(G, p, pol);
  } catch (err) {
    if (typeof process !== 'undefined' && process.env && process.env.AI_DEBUG) console.error(err);
    // Legal fallback (GDD 20.10): pass or end the turn.
    if (d.kind === 'retaliate') return { t: 'retaliate', yes: false };
    if (d.kind === 'response') return { t: 'pass' };
    return { t: 'endTurn' };
  }
}

// ---------------------------------------------------------------------------
// Simulation on a sanitised clone
// ---------------------------------------------------------------------------
export function sanitized(G, p, pol) {
  const s = JSON.parse(JSON.stringify({ ...G.s, log: [], ev: [], cmdSeen: [] }));
  s.rng = Math.floor(pol.rand() * 2 ** 31);
  const P = s.players[p];
  pol.rand.shuffle(P.deck); // own deck order is unknown
  // Opposing hands are never consulted by the evaluation; keep their size only.
  return s;
}
const cloneState = (s) => JSON.parse(JSON.stringify(s));

// Apply commands for p, then auto-resolve: everyone passes, defenders retaliate when able.
export function simulate(base, p, cmds) {
  const G = new Game(cloneState(base));
  for (const cmd of cmds) {
    if (G.s.over) break;
    const r = G.act(p, cmd);
    if (!r.ok) return null;
    settle(G, p);
  }
  return G;
}
function settle(G, p) {
  for (let guard = 0; guard < 40 && !G.s.over; guard++) {
    const d = G.decision();
    if (!d) return;
    if (d.kind === 'retaliate') { G.act(d.p, { t: 'retaliate', yes: true }); continue; }
    if (d.kind === 'response') { G.act(d.p, { t: 'pass' }); continue; }
    return;
  }
}

// ---------------------------------------------------------------------------
// Evaluation (perspective of p's team)
// ---------------------------------------------------------------------------
export function unitWorth(G, u) {
  const sp = G.stat(u, 'sp'), bp = G.maxBp(u);
  const base = sp * 1.1 + bp * 0.38 + G.stat(u, 'mp') * 35 + G.stat(u, 'ap') * 28 + G.stat(u, 'rp') * 45;
  return (u.token ? 0.6 : 1) * base + (u.eq ? 90 : 0) + (u.cons ? 60 : 0);
}
function structWorth(G, st) { return 260 + G.maxBp(st) * 0.22 + G.capacity(st) * 70; }

// Strategic layer, computed once per decision from the real state (never from a
// simulation) so every candidate plan is judged against the same intent:
// - assault (0..2) rises with army dominance and with the round number, so long attrition
//   tips into decisive attacks and a beaten opponent is finished off;
// - share: how many Identities take the attacker role (more under assault);
// - target: the enemy Structure the attackers converge on (near and damaged first).
export function strategy(G, p, pol) {
  const s = G.s;
  const mine = (e) => G.allied(e.owner, p);
  const units = G.allUnits();
  const myU = units.filter(mine);
  const foeU = units.filter((u) => !mine(u));
  const str = (list) => list.reduce((n, u) => n + unitWorth(G, u) * (0.3 + 0.7 * G.curBp(u) / Math.max(1, G.maxBp(u))), 0);
  const a = str(myU), b = str(foeU);
  const dominance = a + b > 0 ? a / (a + b) : 0.5;
  const late = Math.min(1, s.round / 12);
  const assault = Math.max(0, Math.min(2, 0.6 * late + 2.2 * (dominance - 0.5) + 0.06 * Math.max(0, s.round - 12)));
  const share = Math.min(1, pol.share + (1 - pol.share) * Math.min(1, assault * 0.8));
  const foeS = G.allStructs().filter((x) => !mine(x));
  let target = null;
  if (foeS.length) {
    let best = Infinity;
    for (const st of foeS) {
      let d = 0;
      for (const u of myU) d += cheb(u, st);
      const k = (myU.length ? d / myU.length : 0) + G.curBp(st) / 150;
      if (k < best) { best = k; target = { iid: st.iid, x: st.x, y: st.y }; }
    }
  }
  // Ruins (Phase 2.3): enemy Ruins are captured by occupying them; our own must be cleared.
  const foeRuins = [], myRuins = [];
  for (const l of Object.values(s.lanes)) {
    if (!l.ruins || !l.site || !l.zone || l.struct) continue;
    (G.allied(l.zone.owner, p) ? myRuins : foeRuins).push({ lane: l.id, x: l.site.x, y: l.site.y });
  }
  return { dominance, assault, share, late, target, foeStructs: new Set(foeS.map((x) => x.iid)), foeRuins, myRuins };
}

export function evaluate(G, p, pol) {
  const s = G.s;
  const w = pol.w;
  if (s.over) {
    if (s.result && s.result.winners && s.result.winners.some((q) => G.allied(q, p))) return 1e6;
    if (s.result && s.result.draw) return -2e5;
    return -1e6;
  }
  if (!s.players[p].alive) return -9e5;
  const st8 = pol.strat || strategy(G, p, pol);
  let score = 0;
  const mine = (e) => G.allied(e.owner, p);
  const units = G.allUnits();
  const structs = G.allStructs();
  const myU = units.filter(mine);
  const foesU = units.filter((u) => !mine(u));
  const myS = structs.filter(mine);
  const foesS = structs.filter((x) => !mine(x));
  const late = st8.late;
  for (const u of units) {
    const frac = G.curBp(u) / Math.max(1, G.maxBp(u));
    const v = unitWorth(G, u) * (0.3 + 0.7 * frac) * w.unit;
    score += mine(u) ? v : -v * w.kill;
  }
  // Roles (stable per Identity): attackers converge on the target Structure, defenders hold
  // the approaches to their own.
  const isAttacker = (u) => (hashString(u.iid) % 100) / 100 < st8.share || !myS.length;
  const attackers = myU.filter(isAttacker);
  const defenders = myU.filter((u) => !isAttacker(u));
  for (const x of myS) {
    const frac = G.curBp(x) / Math.max(1, G.maxBp(x));
    score += (structWorth(G, x) * (0.25 + 0.75 * frac) + 450) * w.struct;
  }
  // Standing enemy Structures block victory and cost more the healthier they are.
  for (const x of foesS) {
    const frac = G.curBp(x) / Math.max(1, G.maxBp(x));
    score -= (structWorth(G, x) * (0.25 + 0.75 * frac) + 650 + frac * 500) * w.structHit * (1 + 0.8 * late + 0.25 * st8.assault);
  }
  // Attackers are drawn to the target. If the target fell during the plan, every attacker
  // counts as having arrived, so destroying it never scores below standing beside it.
  const T = st8.target;
  if (T) {
    const fallen = !foesS.some((x) => x.iid === T.iid);
    const pull = 520 * w.aggression * (0.45 + st8.assault);
    for (const u of attackers) {
      const gap = fallen ? 0 : Math.max(0, cheb(u, T) - G.stat(u, 'rp'));
      score += pull * (1 - Math.min(1, gap / 44));
    }
  }
  // Opponents close to elimination are worth finishing.
  for (const P of s.players) {
    if (!P.alive || G.allied(P.idx, p)) continue;
    const assets = G.unitsOf(P.idx).length + G.structsOf(P.idx).length * 2;
    score += Math.max(0, 8 - assets) * 160 * (0.5 + late);
  }
  for (const l of Object.values(s.lanes)) {
    if (!l.zone) continue;
    const v = 330 * w.lane;
    score += G.allied(l.zone.owner, p) ? v : -v;
    // Ruins (Phase 2.3): holding enemy Ruins is most of a capture; enemies on our own Ruins
    // will take the Lane unless they are removed, and a cleared site is open for a rebuild.
    if (!l.ruins || !l.site || l.struct) continue;
    const site = l.site;
    const occ = G.allUnits().filter((u) => G.occupies(u, l.id));
    if (G.allied(l.zone.owner, p)) {
      const foesOn = occ.filter((u) => !mine(u)).length;
      if (foesOn) score -= (420 + 60 * Math.min(3, foesOn) + (l.contest && G.s.players[l.contest.defender].turnsCompleted >= l.contest.need - 1 ? 260 : 0)) * w.lane;
      if (myU.some((u) => u.x === site.x && u.y === site.y)) score -= 40; // our own Identity blocks the rebuild
    } else {
      const mineOn = occ.filter((u) => u.owner === p).length;
      if (mineOn) score += (460 + 50 * Math.min(2, mineOn - 1)) * w.lane + (l.contest && l.contest.p === p ? 220 * w.lane : 0);
    }
  }
  // Attackers head for enemy Ruins too: standing beside the site is the capture.
  if (st8.foeRuins && st8.foeRuins.length) {
    const pull = 380 * w.aggression * (0.5 + 0.5 * st8.assault) * w.lane;
    for (const u of attackers) {
      let gap = 99;
      for (const r of st8.foeRuins) gap = Math.min(gap, Math.max(0, cheb(u, r) - 1));
      score += pull * (1 - Math.min(1, gap / 36));
    }
  }
  for (const P of s.players) {
    const k = G.allied(P.idx, p) ? 1 : -1;
    if (!P.alive) score += k * -60000;
    score += k * P.hand.length * 18 * w.cards;
  }
  // Intruders near own Structures are costs; nearby defenders reduce (never invert) them,
  // so killing an intruder always helps.
  const homes = [...myS, ...(st8.myRuins || [])];
  for (const e of foesU) {
    let toHome = 99;
    for (const x of homes) toHome = Math.min(toHome, cheb(e, x));
    if (toHome > 8) continue;
    let guard = 0;
    for (const u of defenders) guard += Math.max(0, 1 - cheb(u, e) / 12);
    score -= 150 * w.struct * (1 - toHome / 9) * (1 - 0.6 * Math.min(1, guard / 2));
    if (toHome <= 2) score -= 40 * w.struct;
  }
  const exposureScale = (1 - 0.6 * late) * (1 - 0.4 * Math.min(1, st8.assault));
  for (const u of myU) {
    let nearU = 99;
    for (const e of foesU) { const dd = cheb(u, e); if (dd < nearU) nearU = dd; }
    if (isAttacker(u)) {
      if (nearU < 99) score += 40 * w.aggression * Math.max(0, 1 - nearU / 20);
    } else {
      let home = 99;
      for (const x of homes) home = Math.min(home, cheb(u, x));
      if (home < 99) score += 220 * Math.max(0, 1 - Math.max(0, home - 3) / 20);
      if (nearU < 99) score += 30 * Math.max(0, 1 - nearU / 20);
    }
    // Unspent MP is a resource (attacks and abilities later this turn, retaliation in
    // theirs), so spending it has to buy something; more so when enemies can reach.
    const mp = G.curMp(u);
    score += Math.min(mp, 6) * 11 * w.keepMp;
    if (mp >= C.RETALIATION_COST && foesU.some((e) => cheb(e, u) <= G.stat(e, 'ap') + G.stat(e, 'rp'))) score += 45 * w.keepMp;
    // exposure: enemies that could reach and hit this unit next turn
    if (pol.threat) {
      let incoming = 0;
      for (const e of foesU) {
        const reach = G.stat(e, 'ap') + G.stat(e, 'rp');
        if (cheb(e, u) <= reach) incoming += G.stat(e, 'sp') * Math.min(2, Math.floor(G.stat(e, 'mp') / Math.max(1, G.attackCost(e))) || 1);
      }
      if (incoming > 0) {
        const lethal = incoming >= G.curBp(u);
        score -= (lethal ? unitWorth(G, u) * 0.32 : incoming * 0.08) * w.risk * exposureScale;
      }
    }
  }
  // Enemy units within our reach are opportunities
  for (const e of foesU) {
    let our = 0;
    for (const u of myU) if (cheb(u, e) <= G.stat(u, 'ap') + G.stat(u, 'rp')) our += G.stat(u, 'sp');
    if (our >= G.curBp(e)) score += unitWorth(G, e) * 0.12 * w.kill;
  }
  return score;
}

function noisy(pol, v) { return v + (pol.rand() + pol.rand() + pol.rand() - 1.5) * pol.noise; }

// ---------------------------------------------------------------------------
// Turn decisions
// ---------------------------------------------------------------------------
const PHASE_IX = Object.fromEntries(C.PHASES.map((ph, i) => [ph, i]));

function decideTurn(G, p, pol) {
  const s = G.s;
  const ph = PHASE_IX[s.phase];
  if (ph <= PHASE_IX.zone) { const c = chooseZone(G, p, area(pol, 'territory')); if (c) return c; }
  if (ph <= PHASE_IX.build) { const c = chooseBuild(G, p, area(pol, 'infrastructure')); if (c) return c; }
  if (ph <= PHASE_IX.summon) { const c = chooseSummon(G, p, area(pol, 'housing')); if (c) return c; }
  if (ph <= PHASE_IX.equip) { const c = chooseAttach(G, p, area(pol, 'synergy')); if (c) return c; }
  if (ph <= PHASE_IX.combat) {
    const base = sanitized(G, p, pol);
    const ctx = { base, sims: 0 };
    const card = chooseCardPlay(G, p, area(pol, 'synergy'), ctx);
    if (card) return card;
    const act = chooseUnitAction(G, p, pol, ctx);
    if (act) return act;
  }
  // Ruins cleared after the Build Phase can still be rebuilt in the End Phase (Phase 2.3 §3.2).
  if (ph > PHASE_IX.build) { const c = chooseBuild(G, p, area(pol, 'infrastructure')); if (c) return c; }
  return { t: 'endTurn', discard: chooseDiscards(G, p, area(pol, 'resources')) };
}

function handOf(G, p, type) { return G.s.players[p].hand.filter((iid) => G.def(G.s.inst[iid].cardId).type === type); }
const cardOf = (G, iid) => G.def(G.s.inst[iid].cardId);

// ---- Zone ----------------------------------------------------------------------
function chooseZone(G, p, pol) {
  const zones = handOf(G, p, 'Zone');
  if (!zones.length) return null;
  const lanes = G.zoneLanes(p);
  if (!lanes.length) return null;
  // overlooked, but never the first claim: without a Lane the player is out after two turns
  if (G.lanesControlled(p) > 0 && pol.rand() < pol.miss * 0.5) return null;
  const s = G.s;
  let best = null;
  for (const l of lanes) {
    const lane = s.lanes[l];
    let v = 1;
    if (lane.zone && lane.zone.owner === p) {
      // Just captured: keep the Zone unless a better one is in hand (Phase 2.3 §4.2).
      const cur = G.def(lane.zone.cardId).tier;
      for (const iid of zones) {
        const d = cardOf(G, iid);
        if (d.tier <= cur) continue;
        const score = noisy(pol, (d.tier - cur) * 60);
        if (!best || score > best.score) best = { score, cmd: { t: 'zone', card: iid, lane: l } };
      }
      continue;
    }
    if (lane.zone) v += 4 * pol.w.lane;                       // capture
    else if (lane.homeOf === p) v += 2.5;                      // home lane
    else v += 1.2 * pol.w.lane;
    const mineIn = G.unitsInLane(l).filter((u) => G.allied(u.owner, p)).length;
    const foeIn = G.unitsInLane(l).filter((u) => G.foes(u.owner, p)).length;
    v += mineIn * 0.3 - foeIn * 0.4 * pol.w.risk;
    for (const iid of zones) {
      const d = cardOf(G, iid);
      const score = noisy(pol, (v + d.tier * 0.25) * 100);
      if (!best || score > best.score) best = { score, cmd: { t: 'zone', card: iid, lane: l } };
    }
  }
  return best && best.cmd;
}

// ---- Build ---------------------------------------------------------------------
function chooseBuild(G, p, pol) {
  const cards = handOf(G, p, 'Structure');
  if (!cards.length) return null;
  const tiles = G.buildTiles(p);
  if (!tiles.length) return null;
  const s = G.s;
  const foes = G.allUnits().filter((u) => G.foes(u.owner, p));
  const byLane = new Map();
  for (const t of tiles) { const l = G.laneAt(t.x, t.y); if (!byLane.has(l)) byLane.set(l, []); byLane.get(l).push(t); }
  let best = null;
  for (const [l, ts] of byLane) {
    const lane = s.lanes[l];
    const center = G.laneCenter(l);
    // Back of the Lane (away from the Void) is safer; the Void is the board centre.
    const mid = (C.SIZE - 1) / 2;
    for (const t of pickSome(pol, ts, 10, (a) => Math.max(Math.abs(a.x - mid), Math.abs(a.y - mid)) * 2 - Math.abs(a.x - center.x) - Math.abs(a.y - center.y))) {
      const depth = Math.max(Math.abs(t.x - mid), Math.abs(t.y - mid));
      const danger = foes.filter((e) => cheb(e, t) <= G.stat(e, 'ap') + G.stat(e, 'rp')).length;
      for (const iid of cards) {
        const d = cardOf(G, iid);
        let v = d.tier * 30 + d.housing * 25 + depth * 6 * pol.w.risk - danger * 40 * pol.w.risk;
        if (lane.homeOf === p) v += 40;
        if (d.cls === 'Bastion' && danger) v += 60;
        const score = noisy(pol, v);
        if (!best || score > best.score) best = { score, cmd: { t: 'build', card: iid, tile: t } };
      }
    }
  }
  return best && best.cmd;
}

function pickSome(pol, arr, n, key) {
  const sorted = [...arr].sort((a, b) => key(b) - key(a));
  const k = Math.max(1, Math.round(n * (0.5 + pol.skill)));
  const out = sorted.slice(0, k);
  if (pol.skill < 0.5 && arr.length > k) out.push(arr[Math.floor(pol.rand() * arr.length)]);
  return out;
}

// ---- Summon --------------------------------------------------------------------
function chooseSummon(G, p, pol) {
  const ids = handOf(G, p, 'Identity');
  if (!ids.length) return null;
  const opts = G.summonOptions(p);
  if (!opts.length) return null;
  const foes = [...G.allUnits(), ...G.allStructs()].filter((e) => G.foes(e.owner, p));
  let best = null;
  const cards = ids.map((iid) => ({ iid, d: cardOf(G, iid) }))
    .sort((a, b) => cardValue(b.d) - cardValue(a.d));
  const pick = pol.rand() < pol.miss ? cards[Math.floor(pol.rand() * cards.length)] : cards[0];
  for (const o of opts) {
    const tiles = pickSome(pol, o.tiles, 8, (t) => -nearest(foes, t));
    for (const t of tiles) {
      const dist = nearest(foes, t);
      const threatened = G.allUnits().filter((e) => G.foes(e.owner, p) && cheb(e, t) <= G.stat(e, 'ap') + G.stat(e, 'rp')).length;
      let v = -dist * 4 * pol.w.aggression - threatened * 25 * pol.w.risk;
      if (pick.d.cls === 'Silviculturist') v += 10 - cheb(t, G.struct(o.struct)) * 3; // stays near home
      const score = noisy(pol, v);
      if (!best || score > best.score) best = { score, cmd: { t: 'summon', card: pick.iid, struct: o.struct, tile: t } };
    }
  }
  return best && best.cmd;
}
function nearest(list, t) { let b = 60; for (const e of list) { const d = cheb(e, t); if (d < b) b = d; } return b; }
function cardValue(d) {
  if (d.stats) return d.stats.sp * 1.1 + d.stats.bp * 0.38 + d.stats.mp * 35 + d.stats.ap * 28 + d.stats.rp * 45 + d.tier * 20;
  return d.tier * 50;
}

// ---- Equip ---------------------------------------------------------------------
function chooseAttach(G, p, pol) {
  const s = G.s;
  for (const type of ['Equipment', 'Consumable']) {
    const cards = handOf(G, p, type);
    for (const iid of cards) {
      const targets = G.attachTargets(p, iid);
      if (!targets.length) continue;
      if (pol.rand() < pol.miss * 0.6) continue;
      const d = cardOf(G, iid);
      let best = null;
      for (const uid of targets) {
        const u = G.unit(uid);
        let v = unitWorth(G, u);
        const txt = JSON.stringify(d.abilities || []) + (d.text || '');
        if (/"stat":"sp"|attack/.test(txt) && u.kind === 'unit') v += G.stat(u, 'sp') * 0.8;
        if (/defense|"bp"/.test(txt)) v += G.maxBp(u) * 0.2;
        if (type === 'Consumable' && G.curBp(u) < G.maxBp(u)) v += 80;
        v = noisy(pol, v);
        if (!best || v > best.v) best = { v, uid };
      }
      if (best) return { t: 'attach', card: iid, unit: best.uid };
    }
  }
  return null;
}

// ---- Actions & Events ------------------------------------------------------------
function enumTargets(G, specs, ctx, pol, limit) {
  specs = specs || [];
  if (!specs.length) return [[]];
  const out = [];
  const rec = (i, prior) => {
    if (out.length >= limit) return;
    if (i >= specs.length) { out.push(prior); return; }
    let c = FX.candidates(G, specs[i], ctx, prior);
    if (c.length > limit) c = pol.rand.shuffle([...c]).slice(0, limit);
    for (const r of c) { rec(i + 1, [...prior, r]); if (out.length >= limit) return; }
  };
  rec(0, []);
  return out;
}

function chooseCardPlay(G, p, pol, ctx) {
  const s = G.s;
  const hand = s.players[p].hand;
  const baseG = new Game(ctx.base);
  const baseline = evaluate(baseG, p, pol);
  let best = null;
  for (const iid of hand) {
    const d = cardOf(G, iid);
    if (d.type !== 'Action' && d.type !== 'Event') continue;
    if ((d.play.timing || 'main') === 'response') continue;
    if (G.whyNot(p, iid)) continue;
    if (pol.rand() < pol.miss) continue;
    const combos = enumTargets(G, d.play.targets, { p }, pol, pol.targets);
    for (const targets of combos) {
      if (ctx.sims >= pol.budget * 0.5 || late(pol)) break;
      ctx.sims++;
      const R = simulate(ctx.base, p, [{ t: 'play', card: iid, targets }]);
      if (!R) continue;
      // Cards refill every turn, so a modest gain is enough to spend one.
      const gain = noisy(pol, evaluate(R, p, pol) - baseline) * pol.w.play;
      if (gain > 25 && (!best || gain > best.gain)) best = { gain, cmd: { t: 'play', card: iid, targets } };
    }
  }
  return best && best.cmd;
}

// ---- Movement & combat -----------------------------------------------------------
function chooseUnitAction(G, p, pol, ctx) {
  const s = G.s;
  const active = s.activeUnit && G.unit(s.activeUnit);
  const continuing = active && active.owner === p && active.actState === 'active' && !G.hasMod(active, 'stun');
  const units = continuing ? [active]
    : G.unitsOf(p).filter((u) => u.actState !== 'done' && !G.hasMod(u, 'stun')).sort((a, b) => unitUrgency(G, b, p) - unitUrgency(G, a, p));
  if (!units.length) return null;
  const consider = units.slice(0, Math.max(2, Math.round(2 + pol.skill * 6)));
  const per = Math.max(14, Math.floor((pol.budget - ctx.sims) / consider.length));
  let best = null;
  for (const u of consider) {
    const plan = bestPlan(G, p, u, pol, ctx, ctx.sims + per);
    if (plan && plan.cmds.length && (!best || plan.gain > best.gain)) best = plan;
  }
  if (best) return best.cmds[0];
  if (continuing) return { t: 'finish', unit: active.iid };
  return null; // nothing worthwhile left: end the turn
}
function unitUrgency(G, u, p) {
  let v = G.stat(u, 'sp');
  if (G.attackTargets(u).length) v += 400;
  if (u.steps) v += 50;
  return v;
}

export function bestPlan(G, p, u, polIn, ctx, limit = polIn.budget) {
  const base = ctx.base;
  const pos = area(polIn, 'positioning');
  const pol = area(polIn, 'combat');
  const B = new Game(base);
  const bu = B.unit(u.iid);
  if (!bu) return null;
  const baseline = evaluate(B, p, pol);
  const plans = [];
  const foes = [...B.allUnits(), ...B.allStructs()].filter((e) => B.foes(e.owner, p));
  // Movement candidates
  const moves = [null];
  if (!bu.moved && !bu.combat && !B.hasMod(bu, 'root')) {
    const reach = [...B.reachFor(bu).keys()].map(keyXY).filter((t) => !(t.x === bu.x && t.y === bu.y));
    const rp = B.stat(bu, 'rp');
    const foeS = foes.filter((e) => e.kind === 'struct');
    // Enemy Ruins sites (Phase 2.3): a tile beside one, in its Lane, occupies it.
    const ruins = Object.values(B.s.lanes).filter((l) => l.ruins && l.site && l.zone && !l.struct && B.foes(l.zone.owner, p));
    const scored = reach.map((t) => {
      let d = 60, inRange = 0, ds = 60, dr = 60;
      for (const e of foes) { const dd = cheb(e, t); if (dd < d) d = dd; if (dd <= rp) inRange++; }
      for (const e of foeS) ds = Math.min(ds, cheb(e, t));
      for (const l of ruins) dr = Math.min(dr, B.occupies(t, l.id) ? 0 : cheb(l.site, t) + 1);
      return { t, ds, dr, k: (inRange ? 30 + inRange * 5 : 0) - d * 2 + (pol.rand() - 0.5) * 6 };
    });
    // Candidates: the tiles nearest enemies, plus the best approaches to enemy Structures
    // and the safest retreats, so the evaluation (not the generator) picks the plan.
    const pickSet = new Set();
    const take = (arr, n) => { for (const x of arr.slice(0, n)) pickSet.add(x); };
    take([...scored].sort((a, b) => b.k - a.k), pos.tiles);
    take([...scored].sort((a, b) => a.ds - b.ds), Math.max(2, Math.round(pos.tiles / 3)));
    if (ruins.length) take([...scored].sort((a, b) => a.dr - b.dr), Math.max(2, Math.round(pos.tiles / 3)));
    if (pos.skill > 0.4) take([...scored].sort((a, b) => b.k - a.k).reverse(), 2);
    for (const x of pickSet) if (pol.rand() >= pos.miss) moves.push(x.t);
  }
  // Free steps (granted by effects) are taken one at a time.
  if (bu.steps && moves.length === 1) {
    const adj = B.tilesWithin(bu, 1).filter((t) => !B.occupied(t.x, t.y));
    const sorted = adj.map((t) => ({ t, d: nearest(foes, t) })).sort((a, b) => a.d - b.d);
    if (sorted.length && sorted[0].d < nearest(foes, bu)) plans.push({ cmds: [{ t: 'step', unit: u.iid, to: sorted[0].t }], first: true });
  }
  for (const to of moves) {
    if (ctx.sims >= limit || late(pol)) break;
    const pre = to ? [{ t: 'move', unit: u.iid, to }] : [];
    // simulate the move once to enumerate actions from the destination
    let M = B, mu = bu;
    if (to) { ctx.sims++; M = simulate(base, p, pre); if (!M) continue; mu = M.unit(u.iid); if (!mu) { plans.push({ cmds: pre, G: M }); continue; } }
    if (to) plans.push({ cmds: pre, G: M });
    // attacks
    if (M.curMp(mu) >= M.attackCost(mu) && !M.hasMod(mu, 'stun')) {
      for (const tr of M.attackTargets(mu)) {
        if (ctx.sims >= limit) break;
        if (pol.rand() < pol.miss * 0.5) continue;
        ctx.sims++;
        const R = simulate(base, p, [...pre, { t: 'attack', unit: u.iid, target: tr }]);
        if (R) plans.push({ cmds: [...pre, { t: 'attack', unit: u.iid, target: tr }], G: R });
      }
    }
    // abilities
    for (const a of M.abilityList(mu)) {
      if (M.curMp(mu) < M.abilityCost(mu, a.ab)) continue;
      if (a.ab.limit && !M.limitOk(a.ab.limit, `${mu.iid}:${a.key}`, { anchor: mu })) continue;
      const combos = enumTargets(M, a.ab.targets, { p, self: mu }, pol, pol.targets);
      for (const targets of combos) {
        if (ctx.sims >= limit) break;
        ctx.sims++;
        const cmd = { t: 'ability', unit: u.iid, key: a.key, targets };
        const R = simulate(base, p, [...pre, cmd]);
        if (R) plans.push({ cmds: [...pre, cmd], G: R });
      }
    }
    // consumable
    if (mu.cons) {
      const cd = M.def(M.s.inst[mu.cons].cardId);
      if (cd.use) {
        for (const targets of enumTargets(M, cd.use.targets, { p, self: mu, bearer: mu }, pol, pol.targets)) {
          if (ctx.sims >= limit) break;
          ctx.sims++;
          const cmd = { t: 'consume', unit: u.iid, targets };
          const R = simulate(base, p, [...pre, cmd]);
          if (R) plans.push({ cmds: [...pre, cmd], G: R });
        }
      }
    }
  }
  let best = null;
  for (const pl of plans) {
    const v = pl.G ? noisy(pol, evaluate(pl.G, p, pol)) : baseline + 1;
    if (!best || v > best.v) best = { v, cmds: pl.cmds };
  }
  // Doing nothing more is a candidate too.
  const idle = noisy(pol, baseline);
  if (!best || best.v <= idle + 4) return { cmds: [], gain: 0 };
  return { cmds: best.cmds, gain: best.v - idle };
}

// ---- End of turn ----------------------------------------------------------------
// The hand only refills to seven, so unusable cards must be discarded to draw new ones.
// Before a player is established (no Structure or Identity yet) everything but Zones and
// Structures is dead weight, and the opening protection ends after the second turn.
function chooseDiscards(G, p, pol) {
  const s = G.s;
  const P = s.players[p];
  const cards = P.hand.map((iid) => ({ iid, d: cardOf(G, iid) }));
  const sloppy = pol.rand() < pol.miss; // weak policies sometimes mismanage the hand
  const established = G.unitsOf(p).length > 0 || G.structsOf(p).length > 0;
  const out = [];
  if (!established) {
    // Keep only what establishing still needs (one Zone unless one is placed, one
    // Structure); every other slot becomes a fresh draw before protection runs out.
    const ownZones = G.laneIds().filter((l) => s.lanes[l].zone && s.lanes[l].zone.owner === p).length;
    let keepZ = ownZones ? 0 : 1, keepS = 1;
    for (const c of cards.sort((a, b) => a.d.tier - b.d.tier)) {
      if (c.d.type === 'Zone' && keepZ > 0) { keepZ--; continue; }
      if (c.d.type === 'Structure' && keepS > 0) { keepS--; continue; }
      out.push(c.iid);
    }
    return sloppy ? out.slice(0, Math.ceil(out.length * 0.6)) : out;
  }
  if (sloppy || pol.skill < 0.15) return [];
  const units = G.unitsOf(p);
  const zonesUseful = G.laneIds().some((l) => {
    const lane = s.lanes[l];
    if (!lane.zone) return G.unitsInLane(l).some((u) => u.owner === p);
    return G.foes(lane.zone.owner, p) && !lane.struct && !lane.ruins; // Ruins are held, not played on
  });
  const buildable = G.laneIds().some((l) => s.lanes[l].zone && s.lanes[l].zone.owner === p && !s.lanes[l].struct);
  const housing = G.structsOf(p).reduce((n, st) => n + Math.max(0, G.capacity(st) - G.housed(st).length), 0);
  const freeEq = units.filter((u) => !u.token && !u.eq).length;
  const freeCons = units.filter((u) => !u.cons).length;
  let ids = 0, zones = 0, structs = 0, eqs = 0, cons = 0;
  for (const c of cards.sort((a, b) => b.d.tier - a.d.tier)) {
    const t = c.d.type;
    if (t === 'Zone') { if (!zonesUseful && !buildable || ++zones > 2) out.push(c.iid); }
    else if (t === 'Structure') { if (++structs > (buildable ? 2 : 1)) out.push(c.iid); }
    else if (t === 'Identity') { if (++ids > Math.max(1, housing + 1)) out.push(c.iid); }
    else if (t === 'Equipment') { if (++eqs > Math.max(1, freeEq)) out.push(c.iid); }
    else if (t === 'Consumable') { if (++cons > Math.max(1, freeCons)) out.push(c.iid); }
  }
  return out.slice(0, Math.round(2 + 3 * pol.skill));
}

// ---------------------------------------------------------------------------
// Responses and retaliation
// ---------------------------------------------------------------------------
function decideRetaliation(G, p, pol) {
  const pend = G.s.pending;
  const def = G.unit(pend.unit);
  const att = G.unit(pend.attacker);
  if (!def || !att) return { t: 'retaliate', yes: false };
  if (!pol.retalSense) return { t: 'retaliate', yes: pol.rand() > pol.miss };
  const base = sanitized(G, p, pol);
  const yes = simulate(base, p, [{ t: 'retaliate', yes: true }]);
  const no = simulate(base, p, [{ t: 'retaliate', yes: false }]);
  const vy = yes ? noisy(pol, evaluate(yes, p, pol)) : -Infinity;
  const vn = no ? noisy(pol, evaluate(no, p, pol)) : -Infinity;
  return { t: 'retaliate', yes: vy >= vn - 10 * pol.w.keepMp };
}

function decideResponse(G, p, pol) {
  const s = G.s;
  const top = s.stack[s.stack.length - 1];
  // Only consider responding to opposing items, and only sometimes when weak.
  if (!top || G.allied(top.p, p) || pol.rand() > pol.respond) return { t: 'pass' };
  const opts = G.responseOptions(p);
  if (!opts.length) return { t: 'pass' };
  const base = sanitized(G, p, pol);
  const passG = simulate(base, p, [{ t: 'pass' }]);
  const vPass = passG ? evaluate(passG, p, pol) : -Infinity;
  let best = { v: vPass + 40 / pol.w.respond, cmd: { t: 'pass' } };
  let sims = 0;
  for (const o of opts) {
    let specs, ctx, mk;
    if (o.kind === 'card') { const d = G.def(o.cardId); specs = d.play.targets; ctx = { p }; mk = (t) => ({ t: 'play', card: o.card, targets: t }); }
    else if (o.kind === 'consume') { const u = G.unit(o.unit); const d = G.def(s.inst[u.cons].cardId); specs = d.use.targets; ctx = { p, self: u, bearer: u }; mk = (t) => ({ t: 'consume', unit: o.unit, targets: t }); }
    else { const u = G.unit(o.unit); const ab = G.abilityByKey(u, o.key); specs = ab.targets; ctx = { p, self: u }; mk = (t) => ({ t: 'ability', unit: o.unit, key: o.key, targets: t }); }
    for (const targets of enumTargets(G, specs, ctx, pol, pol.targets)) {
      if (sims++ > pol.budget / 3 || late(pol)) break;
      const R = simulate(base, p, [mk(targets)]);
      if (!R) continue;
      const v = noisy(pol, evaluate(R, p, pol));
      if (v > best.v) best = { v, cmd: mk(targets) };
    }
  }
  return best.cmd;
}

// ---------------------------------------------------------------------------
// Host helper: run AI seats until a human (or nobody) must decide. Returns the
// commands applied. aiFor(p) -> cfg or null for humans.
// ---------------------------------------------------------------------------
export function runAi(G, aiFor, maxSteps = 400) {
  const applied = [];
  for (let i = 0; i < maxSteps && !G.s.over; i++) {
    const d = G.decision();
    if (!d) break;
    const cfg = aiFor(d.p);
    if (!cfg) break;
    const cmd = aiCommand(G.s, d.p, cfg) || { t: d.kind === 'response' ? 'pass' : 'endTurn' };
    let r = G.act(d.p, cmd);
    if (!r.ok) {
      const fb = d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : cmd.unit && cmd.t !== 'finish' ? { t: 'finish', unit: cmd.unit } : { t: 'endTurn' };
      r = G.act(d.p, fb);
      if (!r.ok) r = G.act(d.p, d.kind === 'turn' ? { t: 'endTurn' } : { t: 'pass' });
      applied.push({ p: d.p, cmd: fb, rejected: cmd });
    } else applied.push({ p: d.p, cmd });
  }
  return applied;
}
