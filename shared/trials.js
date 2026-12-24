// Tactical Trials and Battle Gauntlets (GDD 13.5 / 13.5.5 / 18.19). A trial is a predetermined,
// legal starting board with an objective, played on the real engine: every rule applies as in
// an ordinary match, and any line of play that meets the objective clears it. Trials are free
// to enter and free to retry; the first clear of each grants its stated reward once, later
// clears grant nothing, and nothing here changes a rating.
//
// Validation (13.5.5): every scenario is built through the engine's own records, so a trial
// whose start is illegal fails to build. Puzzles carry a solution witness, a line of play that
// clears them; broader encounters are proven reachable by a recorded computer run that clears
// them. Difficulty is estimated by simulation: the computer plays the trial from several seeds
// and the share of clears is published beside the stars (tests/trials.test.js checks both).
//
// A trial: { id, kind, icon, title, stars, summary, brief, hints, exceptions, objective,
// pieces, scenario(name, avatar), partner (script id or computer settings), witness, sim }.
// A Battle Gauntlet strings curated computer opponents together under published rules.
import * as C from './constants.js';
import { buildScenario, pieceIds } from './scenario.js';
import { aiCommand } from './ai.js';
import { Game } from './engine.js';
import { cheb, keyXY } from './board.js';

export const TRIAL_KINDS = {
  puzzle: { icon: '🧩', name: 'Puzzle', text: 'One exact line of play wins. Read every card.' },
  counterplay: { icon: '⚡', name: 'Counterplay', text: 'The opponent holds an answer. Play around it.' },
  survival: { icon: '⏳', name: 'Survival', text: 'Stay in the match until the clock runs out.' },
  defense: { icon: '🛡️', name: 'Defense', text: 'Something must still stand at the end.' },
  recovery: { icon: '🔥', name: 'Unfavourable start', text: 'Begin behind and fight your way back.' },
  territory: { icon: '🚩', name: 'Territory', text: 'Claim and capture Lanes against the clock.' },
  specialist: { icon: '👑', name: 'Specialist', text: 'One formidable opponent with tricks of its own.' },
};
// First-clear rewards by difficulty; a repeat clear grants nothing (GDD 13.5: explicit
// first-clear and repeat eligibility, no entry fees). Trials are official scenarios (13.6.6):
// they pay Condensed Context, with a smaller Fabric of Reality spillover, scaled by the
// scenario's authored workload (its difficulty) against a standard match.
export const TRIAL_REWARD = { 1: { context: 30, fabric: 5 }, 2: { context: 40, fabric: 10 }, 3: { context: 50, fabric: 15 }, 4: { context: 60, fabric: 20 }, 5: { context: 70, fabric: 25 } };
export const REPEAT_REWARD = null;

export const TRIAL_FOE = { name: 'Trial Warden', avatar: '🦉', title: 'Tactical Trials' };
const foeSeat = (hand = [], extra = {}) => ({ name: TRIAL_FOE.name, avatar: TRIAL_FOE.avatar, title: TRIAL_FOE.title, ai: { trial: true }, hand, ...extra });

// ---------------------------------------------------------------------------
// Opponent policies. Scripts are deterministic and disclosed in the briefing; computer
// opponents use the ordinary AI with fixed settings (GDD 20: objective-specific policy).
// ---------------------------------------------------------------------------
const pass = (d) => (d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : { t: 'endTurn' });
const SCRIPTS = {
  // Does nothing: a puzzle's board stays exactly as set.
  passive: () => (G, d) => pass(d),
  // Holds a Parry for the first attack on one of its Identities; otherwise does nothing.
  parry: () => (G, d, p) => {
    if (d.kind === 'response') {
      const P = G.s.players[p];
      const card = P.hand.find((iid) => G.def(G.s.inst[iid].cardId).name === 'Parry');
      const i = G.s.stack.length - 1, it = G.s.stack[i];
      const t = card && it && !it.negated && it.kind === 'attack' && G.foes(it.p, p) && G.entityRef(it.target);
      if (t && t.kind === 'unit' && t.owner === p) return { t: 'play', card, targets: [{ stack: i }] };
    }
    return pass(d);
  },
  // Every Identity marches on the nearest enemy Structure and attacks it; each retaliates
  // when it can. Without a Structure in reach, it attacks an Identity instead.
  siege: () => {
    let turn = -1, spent = new Set();
    return (G, d, p) => {
      if (d.kind === 'retaliate') return { t: 'retaliate', yes: true };
      if (d.kind === 'response') return { t: 'pass' };
      if (turn !== G.s.turn) { turn = G.s.turn; spent = new Set(); }
      if (G.s.phase !== 'combat') return { t: 'advance', to: 'combat' };
      const goals = G.allStructs().filter((s) => G.foes(s.owner, p));
      for (const u of G.unitsOf(p)) {
        if (spent.has(u.iid) || G.combatReady(u)) continue;
        const near = goals.slice().sort((a, b) => cheb(u, a) - cheb(u, b))[0];
        const tg = G.attackTargets(u);
        const hit = near && tg.find((r) => r.s === near.iid);
        if (hit && G.curMp(u) >= G.attackCost(u)) { spent.add(u.iid); return { t: 'attack', unit: u.iid, target: hit }; }
        if (!u.moved && !u.combat && near) {
          let best = null;
          for (const [k, v] of G.reachFor(u)) {
            const t = keyXY(k);
            const dist = cheb(t, near);
            if (!best || dist < best.dist || (dist === best.dist && v.cost < best.cost)) best = { t, dist, cost: v.cost };
          }
          if (best && best.cost > 0 && best.dist < cheb(u, near)) return { t: 'move', unit: u.iid, to: best.t };
        }
        const foe = tg.find((r) => r.u != null);
        spent.add(u.iid);
        if (foe && G.curMp(u) >= G.attackCost(u)) return { t: 'attack', unit: u.iid, target: foe };
        if (u.actState === 'active') return { t: 'finish', unit: u.iid };
      }
      return { t: 'endTurn' };
    };
  },
};
// The opponent's decision function for a trial (or null: the ordinary AI decides, through the
// seat's ai settings).
export function trialScript(trial) { return typeof trial.partner === 'string' ? SCRIPTS[trial.partner]() : null; }
// A decision function for any seat of a trial, for headless runs: the trial's script, or the
// ordinary AI with the seat's settings.
export function opponentPolicy(trial) {
  const script = trialScript(trial);
  if (script) return script;
  return (G, d, p) => aiCommand(G.s, p, G.s.players[p].ai);
}

// ---------------------------------------------------------------------------
// Objectives. Every goal listed must be met; a turn limit counts the player's own turns from
// the start of the trial, a round limit counts rounds of the match.
//   win: true          the match is won (every opponent out)
//   defeat: 'piece'    a named enemy Identity or Structure is gone
//   keep: 'piece'      a named piece of yours still stands (lost the moment it falls)
//   lanes: n           you control n Lanes at once
//   rounds: n          the goals above hold when round n ends (survival and defense)
//   turns: n           the goals must be met by the end of your n-th turn
// ---------------------------------------------------------------------------
export class TrialTracker {
  constructor(trial, V0, me) {
    this.T = trial;
    this.me = me;
    this.ids = pieceIds(V0, me, trial.pieces);
    this.base = V0.s.players[me].turnsCompleted;
    this.result = null;
  }
  turnsUsed(V) { return V.s.players[this.me].turnsCompleted - this.base; }
  // { state: 'won'|'lost'|null, why, goals: [{ text, met }], clock }
  status(V) {
    const O = this.T.objective, me = this.me, s = V.s, P = s.players[me];
    const won = !!(s.over && s.result && (s.result.winners || []).some((q) => V.allied(q, me)));
    const goals = [];
    let lostWhy = null;
    if (O.win) goals.push({ text: 'Win the match: every opponent out', met: won });
    if (O.defeat) for (const k of [].concat(O.defeat)) {
      const id = this.ids[k], gone = !id || !(V.unit(id) || V.struct(id));
      goals.push({ text: `Defeat ${pieceName(this.T, k)}`, met: gone });
    }
    if (O.keep) for (const k of [].concat(O.keep)) {
      const id = this.ids[k], here = !!(id && (V.unit(id) || V.struct(id)));
      goals.push({ text: `Keep ${pieceName(this.T, k)} standing`, met: here, keep: true });
      if (!here) lostWhy = `${pieceName(this.T, k)} fell.`;
    }
    if (O.lanes) {
      const held = V.lanesControlled(me);
      goals.push({ text: `Control ${O.lanes} Lanes at once (now ${held})`, met: held >= O.lanes });
    }
    if (O.rounds) goals.push({ text: O.survive ? `Stay in the match until round ${O.rounds} ends` : `Hold on until round ${O.rounds} ends`, met: s.round > O.rounds || won, clock: true });
    let clock = null;
    if (O.turns) clock = `Turn ${Math.min(O.turns, this.turnsUsed(V) + (s.active === me ? 1 : 0))} of ${O.turns}`; // the turn under way counts
    else if (O.rounds) clock = `Round ${Math.min(s.round, O.rounds)} of ${O.rounds}`;
    let state = null, why = null;
    if (!P.alive || (s.over && !won)) { state = 'lost'; why = P.alive ? 'The match ended.' : 'You were eliminated.'; }
    else if (lostWhy) { state = 'lost'; why = lostWhy; }
    else if (goals.length && goals.every((g) => g.met)) state = 'won';
    else if (O.turns && this.turnsUsed(V) >= O.turns) { state = 'lost'; why = O.turns === 1 ? 'Your turn ended before the objective was met.' : `Your ${O.turns} turns are over.`; }
    else if (s.over) { state = 'lost'; why = 'The match ended.'; }
    return { state, why, goals, clock };
  }
}
function pieceName(trial, key) { const sp = (trial.pieces || {})[key]; return sp ? sp[1] : key; }
// The objective in one line, for lists and the briefing.
export function objectiveText(trial) {
  const O = trial.objective, parts = [];
  if (O.win) parts.push('win the match');
  if (O.defeat) parts.push(`defeat ${[].concat(O.defeat).map((k) => pieceName(trial, k)).join(' and ')}`);
  if (O.lanes) parts.push(`control ${O.lanes} Lanes at once`);
  if (O.keep) parts.push(`keep ${[].concat(O.keep).map((k) => pieceName(trial, k)).join(' and ')} standing`);
  if (O.survive) parts.push('stay in the match');
  let s = parts.join(', ');
  if (O.turns === 1) s += ' this turn';
  else if (O.turns) s += ` within ${O.turns} of your turns`;
  if (O.rounds) s += ` until round ${O.rounds} ends`;
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
const VOID = (x, y) => ({ tile: { x, y } });
const home = (extra = {}) => ({ format: '1v1', seed: 7101, first: 0, turnsPlayed: 3, limitedDeck: true, ...extra });
const hand = (G, p, name) => G.s.players[p].hand.find((iid) => G.def(G.s.inst[iid].cardId).name === name);
// A vacant tile within `r` tiles of `target` (next to it by default) that `u` can reach this
// activation, the cheapest first.
function besideTile(G, u, target, { inLane = null, r = 1 } = {}) {
  let best = null;
  for (const [k, v] of G.reachFor(u)) {
    const t = keyXY(k);
    if (cheb(t, target) > r || (v.cost && G.occupied(t.x, t.y))) continue;
    if (inLane && G.laneAt(t.x, t.y) !== inLane) continue;
    if (!best || v.cost < best.cost) best = { ...t, cost: v.cost };
  }
  return best ? { x: best.x, y: best.y } : null;
}

// ---------------------------------------------------------------------------
// The trials
// ---------------------------------------------------------------------------
export const TRIALS = [
  {
    id: 'sweep', kind: 'puzzle', icon: '🧹', title: 'Clean Sweep', stars: 1, sim: 'WWWLWWWW',
    summary: 'The Warden is down to one Structure and two Identities. Finish all three this turn.',
    brief: 'Each of your Identities can attack once: an attack costs 2 MP and both have 3. Thrown Stone deals 200 damage. The Warden will not retaliate or respond.',
    hints: ['Elimination needs the last Structure and the last Identity gone, so every point of damage must land on the right target.',
      'Snare-Bot gains +372 SP against Structures. Ratter Weasel gains +170 SP next to its target and deals another +100 inside an enemy Lane.',
      'Snare-Bot to the Thatch Hut, Ratter Weasel to the Nettle Shrike from inside the Lane, and Thrown Stone on the Twig Imp.'],
    exceptions: ['The Warden takes no actions.'],
    objective: { win: true, turns: 1 },
    pieces: { weasel: ['me', 'Ratter Weasel'], bot: ['me', 'Snare-Bot'], hut: ['foe', 'Thatch Hut'], imp: ['foe', 'Twig Imp'], shrike: ['foe', 'Nettle Shrike'] },
    partner: 'passive',
    scenario: (name, avatar) => home({
      players: [{ name, avatar, hand: ['Thrown Stone'] }, foeSeat()],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Thatch Hut', depth: 7, dmg: 450 }],
      units: [
        { owner: 1, card: 'Twig Imp', lane: 'N1', across: 1, depth: 5, dmg: 600 },
        { owner: 1, card: 'Nettle Shrike', lane: 'N1', across: 3, depth: 4, dmg: 50 },
        { owner: 0, card: 'Ratter Weasel', lane: 'N1', across: 3, depth: 2 },
        { owner: 0, card: 'Snare-Bot', lane: 'N1', across: 0, depth: 3 },
      ],
      phase: 'combat',
    }),
    // Solution witness: the line of play that clears it.
    witness: { moves: (G, me, ids) => {
      const bot = G.unit(ids.bot), weasel = G.unit(ids.weasel), hut = G.struct(ids.hut), shrike = G.unit(ids.shrike), imp = G.unit(ids.imp);
      if (hut && bot && !bot.combat) { if (cheb(bot, hut) > 1) return { t: 'move', unit: bot.iid, to: besideTile(G, bot, hut) }; return { t: 'attack', unit: bot.iid, target: { s: hut.iid } }; }
      if (shrike && weasel && !weasel.combat) { if (cheb(weasel, shrike) > 1) return { t: 'move', unit: weasel.iid, to: besideTile(G, weasel, shrike, { inLane: 'N1' }) }; return { t: 'attack', unit: weasel.iid, target: { u: shrike.iid } }; }
      if (imp && hand(G, me, 'Thrown Stone')) return { t: 'play', card: hand(G, me, 'Thrown Stone'), targets: [{ u: imp.iid }] };
      return { t: 'endTurn' };
    } },
  },
  {
    id: 'parry', kind: 'counterplay', icon: '🤺', title: 'Parry This', stars: 2, sim: 'WWLLWWLL',
    summary: 'The Warden holds a Parry. Take its last Identity and Structure this turn anyway.',
    brief: 'The Warden’s hand is shown to you: one Parry, which cancels an enemy attack against an Identity on its side. It will use it on the first attack against one of its Identities.',
    hints: ['Parry cancels attacks. It cannot cancel abilities or Actions, and it cannot protect a Structure.',
      'Klik-Klak is an ability: 200 damage from up to 4 tiles away. Thrown Stone deals another 200.',
      'Bring Pike Gar down with Klik-Klak and Thrown Stone, then attack the Bramble Wall with Hornet Lancer.'],
    exceptions: ['The Warden’s hand is revealed: one Parry.', 'The Warden takes no other actions.'],
    objective: { win: true, turns: 1 },
    pieces: { klik: ['me', 'Klik'], lancer: ['me', 'Hornet Lancer'], gar: ['foe', 'Pike Gar'], wall: ['foe', 'Bramble Wall'] },
    partner: 'parry',
    scenario: (name, avatar) => home({
      players: [{ name, avatar, hand: ['Thrown Stone'] }, foeSeat(['Parry'])],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Bramble Wall', depth: 6, dmg: 900 }],
      units: [
        { owner: 1, card: 'Pike Gar', lane: 'N1', across: 1, depth: 3, dmg: 350 },
        { owner: 0, card: 'Klik', ...VOID(18, 14) },
        { owner: 0, card: 'Hornet Lancer', lane: 'N1', across: 4, depth: 1 },
      ],
      phase: 'combat',
    }),
    witness: { moves: (G, me, ids) => {
      const klik = G.unit(ids.klik), lancer = G.unit(ids.lancer), gar = G.unit(ids.gar), wall = G.struct(ids.wall);
      if (gar && klik && !klik.combat && cheb(klik, gar) > 3) return { t: 'move', unit: klik.iid, to: besideTile(G, klik, gar, { r: 3 }) };
      if (gar && klik && !klik.combat) return { t: 'ability', unit: klik.iid, key: G.abilityList(klik).find((a) => a.ab.name === 'Klik-Klak').key, targets: [{ u: gar.iid }] };
      if (gar && hand(G, me, 'Thrown Stone')) return { t: 'play', card: hand(G, me, 'Thrown Stone'), targets: [{ u: gar.iid }] };
      if (wall && lancer && !lancer.combat) { if (cheb(lancer, wall) > 1) return { t: 'move', unit: lancer.iid, to: besideTile(G, lancer, wall) }; return { t: 'attack', unit: lancer.iid, target: { s: wall.iid } }; }
      return { t: 'endTurn' };
    } },
  },
  {
    id: 'ridge', kind: 'survival', icon: '⛰️', title: 'Hold the Ridge', stars: 1, sim: 'WWWWWWWW',
    summary: 'Six Poachers come over the ridge at once. Keep anything of yours standing for four rounds.',
    brief: 'The Warden moves first, with a computer opponent playing aggressively. You stay in the match while you control a Structure or an Identity.',
    hints: ['You do not have to win any fight: you only have to still be here when round 4 ends.',
      'Hold the Line and Brace reduce damage until your next turn. Play them before the Warden’s turn, not after it.',
      'Two Structures and three Identities are five things to protect. Keep your Identities near your Structures and heal what is hurt.'],
    exceptions: ['A computer opponent (Aggressor, skill 60%) plays the Warden.', 'Both sides are past the opening turns: Home Lanes need an Identity to claim, and there is no opening protection.'],
    objective: { survive: true, rounds: 4 },
    partner: { skill: 0.6, persona: 'Aggressor', seed: 31 },
    scenario: (name, avatar) => home({
      first: 1,
      players: [
        { name, avatar, hand: ['Hold the Line', 'Duck!', 'Quick Recovery', 'Brace'], draws: ['Regroup', 'Thrown Stone', 'Hex of Binding', 'Helping Hand', 'Bramblehog', 'Healing Moss', 'Acorn Jay', 'Sharpen'] },
        foeSeat(['Rally', 'Drizzle', 'Focus Fire', 'Sharpen', 'Thrown Stone'], { draws: ['Snare-Bot', 'Ratter Weasel', 'Pike Gar', 'Rally', 'Taunt', 'Sharpen', 'Bone Picker'] }),
      ],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'S0', owner: 0, card: 'Mossbed Hollow' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }, { lane: 'N0', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Stone Cairn Fort' }, { lane: 'S0', owner: 0, card: 'Hollow Log' }, { lane: 'N1', owner: 1, card: 'Thatch Hut' }, { lane: 'N0', owner: 1, card: 'Fox Earth' }],
      units: [
        { owner: 0, card: 'Snapjaw Turtle', lane: 'S1', across: 2, depth: 2 },
        { owner: 0, card: 'Mossback Boar', lane: 'S1', across: 1, depth: 3 },
        { owner: 0, card: 'Hearth Wren', lane: 'S0', across: 2, depth: 4 },
        { owner: 1, card: 'Zoyoke', ...VOID(17, 22) },
        { owner: 1, card: 'Grave Hound', ...VOID(19, 22) },
        { owner: 1, card: 'Mire Snapper', ...VOID(21, 22) },
        { owner: 1, card: 'Klik', ...VOID(19, 20) },
        { owner: 1, card: 'Hornet Lancer', ...VOID(23, 21) },
        { owner: 1, card: 'Hookjaw Pike', ...VOID(15, 21) },
      ],
    }),
    witness: { sim: 0 },
  },
  {
    id: 'hut', kind: 'defense', icon: '🛖', title: 'Keep the Hut', stars: 2, sim: 'LLWWLWWL',
    summary: 'Four Snare-Bots are coming to tear down your Thatch Hut. It must still stand when round 4 ends.',
    brief: 'Every Snare-Bot marches on your nearest Structure and attacks it, dealing 1116 damage to it a hit. They retaliate whenever they can. Your Thatch Hut has 1150 BP: a second hit destroys it.',
    hints: ['A rooted Identity cannot move and a stunned one cannot act. Snapjaw Turtle’s Clamp roots; Hex of Binding roots and stuns.',
      'Burl Beetle’s Patch Bark restores 250 BP to your Structure: repairs can outpace one Snare-Bot, not four.',
      'Meet them in the Void before they arrive: a Snare-Bot that is defeated or rooted two tiles away never reaches the Hut.'],
    exceptions: ['The Snare-Bots follow a fixed siege order: march on your nearest Structure, attack it, retaliate when they can.'],
    objective: { keep: 'hut', rounds: 4 },
    pieces: { hut: ['me', 'Thatch Hut'] },
    partner: 'siege',
    scenario: (name, avatar) => home({
      players: [
        { name, avatar, hand: ['Hex of Binding', 'Thrown Stone', 'Sharpen', 'Slow Hour'], draws: ['Focus Fire', 'Helping Hand', 'Distraction', 'Thrown Stone', 'Rally', 'Hold the Line', 'Brace', 'Sharpen'] },
        foeSeat([], { draws: [] }),
      ],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut', depth: 5 }, { lane: 'N1', owner: 1, card: 'Stone Cairn Fort' }],
      units: [
        { owner: 0, card: 'Burl Beetle', lane: 'S1', across: 1, depth: 4 },
        { owner: 0, card: 'Snapjaw Turtle', lane: 'S1', across: 2, depth: 2 },
        { owner: 0, card: 'Kettle-Bot', lane: 'S1', across: 3, depth: 3 },
        { owner: 1, card: 'Snare-Bot', ...VOID(15, 17) },
        { owner: 1, card: 'Snare-Bot', ...VOID(19, 15) },
        { owner: 1, card: 'Snare-Bot', ...VOID(23, 17) },
        { owner: 1, card: 'Snare-Bot', ...VOID(17, 14) },
      ],
    }),
    witness: { sim: 2 },
  },
  {
    id: 'ashes', kind: 'recovery', icon: '🔥', title: 'From the Ashes', stars: 4, sim: 'LLWLLLLL',
    summary: 'You hold no Lane at all, and the Warden has taken one of your Home Lanes. Control three Lanes within seven turns.',
    brief: 'Two Identities are all you have left on the battlefield, and they are hurt. A computer opponent holds three Lanes, one of them your own South Right.',
    hints: ['Claiming an empty Lane needs a Zone card and one of your Identities standing in it.',
      'Catarabbit already stands in your South Centre: claim it now, then build there to make room for more Identities.',
      'To take back South Right, destroy the Warden’s Structure there, then keep an Identity on or beside its Ruins through the Warden’s next turn: the Lane becomes yours at the start of your next Zone Phase, with no Zone card.'],
    exceptions: ['A computer opponent (Expansionist, skill 35%) plays the Warden.', 'Both sides are past the opening turns.'],
    objective: { lanes: 3, turns: 7 },
    partner: { skill: 0.35, persona: 'Expansionist', seed: 57 },
    scenario: (name, avatar) => home({
      players: [
        { name, avatar, hand: ['Soft Loam', 'Mossbed Hollow', 'Thatch Hut', 'Hearth Wren', 'Mossback Boar', 'Thrown Stone', 'Sharpen'], draws: ['Soft Loam', 'Fox Earth', 'Ratter Weasel', 'Bramble Thicket', 'Snare-Bot', 'Rally', 'Hollow Log', 'Twig Imp', 'Soft Loam', 'Focus Fire', 'Mossbed Hollow', 'Klik'] },
        foeSeat(['Soft Loam', 'Twig Imp', 'Thatch Hut', 'Helping Hand'], { draws: ['Hearth Wren', 'Bramble Thicket', 'Burl Beetle', 'Thrown Stone', 'Soft Loam', 'Fernfawn', 'Brace', 'Leafhopper', 'Rally', 'Hollow Log'] }),
      ],
      zones: [{ lane: 'S2', owner: 1, card: 'Bramble Thicket' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }, { lane: 'N0', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S2', owner: 1, card: 'Thatch Hut', across: 2, depth: 6, dmg: 650 }, { lane: 'N1', owner: 1, card: 'Thatch Hut' }, { lane: 'N0', owner: 1, card: 'Fox Earth' }],
      units: [
        { owner: 0, card: 'Catarabbit', lane: 'S1', across: 2, depth: 3, dmg: 250 },
        { owner: 0, card: 'Snapjaw Turtle', lane: 'S2', across: 0, depth: 2, dmg: 900 },
        { owner: 1, card: 'Burl Beetle', lane: 'S2', across: 3, depth: 5 },
        { owner: 1, card: 'Nettle Shrike', ...VOID(20, 21) },
      ],
    }),
    witness: { sim: 2 },
  },
  {
    id: 'landgrab', kind: 'territory', icon: '🚩', title: 'Land Grab', stars: 3, sim: 'LLLWLWLL',
    summary: 'Six Lanes, most of them empty. Control four at once within five turns.',
    brief: 'You hold your South Centre. Three quick Identities and a hand of Zones are yours; a computer opponent wants the same open ground.',
    hints: ['A Zone goes down in the Zone Phase, which comes before Movement: walk an Identity into a Lane this turn, claim it next turn.',
      'Every open Lane counts, including the Warden’s empty Home Lanes.',
      'Spread out on the first turn: one Identity each to South Left, South Right and an open North Lane.'],
    exceptions: ['A computer opponent (Guardian, skill 50%) plays the Warden.', 'Both sides are past the opening turns: an empty Lane needs your Identity in it to be claimed.'],
    objective: { lanes: 4, turns: 5 },
    partner: { skill: 0.5, persona: 'Guardian', seed: 83 },
    scenario: (name, avatar) => home({
      players: [
        { name, avatar, hand: ['Soft Loam', 'Soft Loam', 'Mossbed Hollow', 'Bramble Thicket', 'Sidestep', 'Forced March'], draws: ['Soft Loam', 'Rewind', 'Thatch Hut', 'Hearth Wren', 'Morning Fog', 'Reposition', 'Fox Earth', 'Thrown Stone'] },
        foeSeat(['Soft Loam', 'Bramble Thicket', 'Thatch Hut', 'Burl Beetle'], { draws: ['Soft Loam', 'Hearth Wren', 'Distraction', 'Thrown Stone', 'Mossback Boar', 'Soft Loam', 'Hold the Line'] }),
      ],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Fox Earth' }, { lane: 'N1', owner: 1, card: 'Thatch Hut' }],
      units: [
        { owner: 0, card: 'Catarabbit', lane: 'S1', across: 1, depth: 2 },
        { owner: 0, card: 'Hollowhare', lane: 'S1', across: 2, depth: 1 },
        { owner: 0, card: 'Mistfox', lane: 'S1', across: 3, depth: 2 },
        { owner: 1, card: 'Grobbler', lane: 'N1', across: 2, depth: 2 },
        { owner: 1, card: 'Fernfawn', lane: 'N1', across: 4, depth: 3 },
      ],
    }),
    witness: { sim: 3 },
  },
  {
    id: 'warden', kind: 'specialist', icon: '👑', title: 'The Burrow Warden', stars: 3, sim: 'LLWLLLLL',
    summary: 'A wounded Quartzback Mole in Wyrmscale armour guards the North. Defeat it within six turns.',
    brief: 'The Mole starts 700 BP down. It reduces the first damage it takes each turn by 100 and every hit by another 125, burrows away when pressed, and cannot be pushed or pulled. With 4 MP it attacks twice a turn, so keep your Identities out of its reach until you strike. A computer opponent plays it carefully.',
    hints: ['Small hits are wasted on it: each one loses 125, and the first each turn loses 225. Fewer, bigger hits win.',
      'Speyeder’s Web Line roots it, and Speyeder deals +150 to a rooted target. Focus Fire and Taunt add damage to every attack against the marked Identity this turn.',
      'Killing Blow deals 150% of your Identity’s SP to an enemy at half BP or less: save it for the finish.'],
    exceptions: ['A computer opponent (Survivalist, skill 60%) plays the Warden.', 'The Quartzback Mole wears Wyrmscale Hauberk from the start.'],
    objective: { defeat: 'mole', turns: 6 },
    pieces: { mole: ['foe', 'Quartzback Mole'] },
    partner: { skill: 0.6, persona: 'Survivalist', seed: 97 },
    scenario: (name, avatar) => home({
      players: [
        { name, avatar, hand: ['Focus Fire', 'Taunt', 'Killing Blow', 'Pressure Point', 'Sharpen'], draws: ['Hex of Binding', 'Rally', 'Sharpen', 'Thrown Stone', 'Focus Fire', 'Battle Focus', 'Second Breath', 'Overpower', 'Taunt', 'Sharpen'] },
        foeSeat(['Healing Moss', 'Brace', 'Duck!', 'Quick Recovery'], { draws: ['Helping Hand', 'Hold the Line', 'Regroup', 'Brace', 'Rewind', 'Duck!', 'Quick Recovery', 'Helping Hand'] }),
      ],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }, { lane: 'N0', owner: 1, card: 'Soft Loam' }, { lane: 'N2', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Mosshollow Cottage' }, { lane: 'N0', owner: 1, card: 'Stone Cairn Fort' }, { lane: 'N2', owner: 1, card: 'Stone Cairn Fort' }],
      units: [
        { owner: 1, card: 'Quartzback Mole', lane: 'N1', across: 2, depth: 4, eq: 'Wyrmscale Hauberk', dmg: 700 },
        { owner: 1, card: 'Gearmouse', lane: 'N1', across: 1, depth: 6 },
        { owner: 0, card: 'Speyeder', ...VOID(18, 12) },
        { owner: 0, card: 'Hookjaw Pike', ...VOID(20, 12) },
        { owner: 0, card: 'Old Man Haskett', ...VOID(19, 13) },
      ],
    }),
    witness: { sim: 2 },
  },
];
export const trialById = (id) => TRIALS.find((t) => t.id === id) || null;
// Stars implied by a share of simulated clears; a trial's published stars stay within one of it.
export function simStars(outcomes) {
  const n = outcomes.length, w = [...outcomes].filter((c) => c === 'W').length, r = n ? w / n : 0;
  return r >= 0.75 ? 1 : r >= 0.5 ? 2 : r >= 0.25 ? 3 : r > 0 ? 4 : 5;
}
export const simClears = (trial) => [...(trial.sim || '')].filter((c) => c === 'W').length;
// Exceptions every trial publishes on top of its own.
export const TRIAL_RULES = ['Each side’s cards are exactly the ones set for the trial: discard piles are not shuffled back into decks.', 'No rating, statistics, Awards, card mastery or Codex discoveries are recorded.'];
// The match state for a trial, with the player in the South seat. A computer-played Warden
// takes the trial's published settings.
export function trialState(trial, name, avatar) {
  const desc = trial.scenario(name, avatar);
  if (trial.partner && typeof trial.partner === 'object') desc.players[1] = { ...desc.players[1], ai: { ...trial.partner } };
  return buildScenario(desc);
}
export function trialReward(trial) { return TRIAL_REWARD[trial.stars] || TRIAL_REWARD[1]; }

// ---------------------------------------------------------------------------
// Headless runs: the player's seat follows `player` (G, d, me, ids) → command; the opponent
// follows the trial's own policy. Returns { state, why, turns, steps }.
// ---------------------------------------------------------------------------
export function runTrial(trial, player, { name = 'Tester', maxSteps = 900 } = {}) {
  const G = new Game(trialState(trial, name, null));
  const me = 0;
  const T = new TrialTracker(trial, G, me);
  const foe = opponentPolicy(trial);
  let st = T.status(G), steps = 0;
  for (; steps < maxSteps && !st.state; steps++) {
    const d = G.decision();
    if (!d) break;
    let cmd = d.p === me ? player(G, d, me, T.ids) : foe(G, d, d.p);
    if (!cmd) cmd = d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : { t: 'endTurn' };
    let r = G.act(d.p, cmd);
    if (!r.ok) {
      const fb = d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : cmd.unit && cmd.t !== 'finish' ? { t: 'finish', unit: cmd.unit } : { t: 'endTurn' };
      r = G.act(d.p, fb);
      if (!r.ok) G.act(d.p, d.kind === 'turn' ? { t: 'endTurn' } : { t: 'pass' });
    }
    G.takeEvents();
    st = T.status(G);
  }
  return { state: st.state, why: st.why, turns: T.turnsUsed(G), rounds: G.s.round, steps, G };
}
// The player's seat in a puzzle witness: answers what the witness does not cover.
export function witnessPlayer(trial) {
  const w = trial.witness || {};
  if (w.moves) return (G, d, me, ids) => (d.kind === 'retaliate' ? { t: 'retaliate', yes: !!w.retaliate } : d.kind === 'response' ? (w.respond ? w.respond(G, me, ids) : null) || { t: 'pass' } : w.moves(G, me, ids));
  if (w.sim != null) return goalPlayer(trial, { skill: SIM.skill, persona: trial.simPersona || SIM.persona, seed: simSeed(w.sim) });
  return null;
}
// A player for simulations: the ordinary AI, steered toward Lane objectives. The AI weighs
// Lanes but does not plan walks into empty ones, so this player claims or captures whatever it
// can in the Zone Phase, and in Movement sends Identities that stand idle toward the nearest
// Lane it could claim next, before the AI plays the rest of the turn.
const PH = Object.fromEntries(C.PHASES.map((p, i) => [p, i]));
export function goalPlayer(trial, cfg) {
  const O = trial.objective;
  let turn = -1, sent = new Set();
  return (G, d, me) => {
    if (d.kind !== 'turn' || !O.lanes) return aiCommand(G.s, me, cfg);
    if (turn !== G.s.turn) { turn = G.s.turn; sent = new Set(); }
    if (PH[G.s.phase] <= PH.zone) {
      const zones = G.s.players[me].hand.filter((iid) => G.def(G.s.inst[iid].cardId).type === 'Zone');
      for (const card of zones) for (const lane of G.laneIds()) if (G.zoneCheck(me, lane).ok) return { t: 'zone', card, lane };
    }
    if (G.s.phase === 'combat' && G.lanesControlled(me) < O.lanes) {
      // Lanes worth walking to: empty ones, and enemy ones without a Structure. Enemy Ruins
      // are taken by standing on or beside the site (Phase 2.3), anywhere else in a Lane will do.
      const want = G.laneIds().filter((id) => { const l = G.s.lanes[id]; return !l.zone || (G.foes(l.zone.owner, me) && !l.struct); });
      const ruins = (id) => { const l = G.s.lanes[id]; return l.ruins && l.site && l.zone && G.foes(l.zone.owner, me); };
      const there = (u, id) => (ruins(id) ? G.occupies(u, id) : G.laneOf(u) === id);
      const held = new Set(want.filter((id) => G.unitsOf(me).some((u) => there(u, id))));
      for (const u of G.unitsOf(me)) {
        if (sent.has(u.iid) || u.moved || u.combat || G.combatReady(u) || G.hasMod(u, 'root')) continue;
        const here = want.find((id) => there(u, id));
        if (here && G.unitsOf(me).filter((x) => there(x, here)).length === 1) continue; // stays to claim or hold
        const goals = want.filter((id) => !held.has(id)).map((id) => ({ id, c: ruins(id) ? G.s.lanes[id].site : G.laneCenter(id) })).sort((a, b) => cheb(u, a.c) - cheb(u, b.c));
        if (!goals.length) break;
        sent.add(u.iid);
        let best = null;
        for (const [k, v] of G.reachFor(u)) {
          const t = keyXY(k);
          if (v.cost && G.occupied(t.x, t.y)) continue;
          const inside = there(t, goals[0].id);
          const score = (inside ? 0 : 100 + cheb(t, goals[0].c)) + v.cost * 0.01;
          if (!best || score < best.score) best = { t, score, cost: v.cost };
        }
        if (best && best.cost > 0) { held.add(goals[0].id); return { t: 'move', unit: u.iid, to: best.t }; }
      }
    }
    return aiCommand(G.s, me, cfg);
  };
}
// Difficulty by simulation (GDD 13.5.5): the computer plays the trial `runs` times from
// different seeds at the given skill. Returns { skill, outcomes: 'WLW…' } (W: cleared).
export const SIM = { runs: 8, skill: 0.5, persona: 'Tactician' };
export function simSeed(i) { return 1000 + i * 17; }
export function simulateTrial(trial, i, { skill = SIM.skill, persona = SIM.persona } = {}) {
  const cfg = { skill, persona: trial.simPersona || persona, seed: simSeed(i) };
  return runTrial(trial, goalPlayer(trial, cfg));
}
export function estimateTrial(trial, { runs = SIM.runs, skill = SIM.skill } = {}) {
  let outcomes = '';
  for (let i = 0; i < runs; i++) outcomes += simulateTrial(trial, i, { skill }).state === 'won' ? 'W' : 'L';
  return { skill, outcomes, clears: [...outcomes].filter((c) => c === 'W').length, runs };
}
// ---------------------------------------------------------------------------
// Battle Gauntlets: curated computer opponents one after another, with the player's own deck
// or a loan deck, under published rules. A loss ends the attempt at that opponent; retries are
// free and resume there. Clearing the last opponent the first time grants the reward once.
// ---------------------------------------------------------------------------
export const GAUNTLETS = [
  {
    id: 'knotwood', icon: '🏆', title: 'The Knotwood Gauntlet',
    summary: 'Three keepers of the forest, each harder than the last.',
    rules: { startZone: 1, rounds: 16 },
    stages: [
      { deck: 'bog', name: 'Mudge Fenwick', avatar: '🐸', title: 'Keeper of the Bog', persona: 'Expansionist', skill: 0.3, blurb: 'Spreads out early and holds what it claims.' },
      { deck: 'brass', name: 'Tock', avatar: '🤖', title: 'Brass Gardener', persona: 'Guardian', skill: 0.5, blurb: 'Builds walls first and asks questions later.' },
      { deck: 'hunt', name: 'Hollis Thorne', avatar: '🐺', title: 'Moonlit Hunter', persona: 'Aggressor', skill: 0.7, blurb: 'Comes straight for your Identities.' },
    ],
    reward: { context: 200, fabric: 50 },
  },
  {
    id: 'restless', icon: '🌀', title: 'The Restless Road',
    summary: 'Ghouls, a tear in the world and a hunter at the end of the road.',
    rules: { rounds: 16 },
    stages: [
      { deck: 'grave', name: 'Widow Ashgrove', avatar: '💀', title: 'Keeper of the Graves', persona: 'Survivalist', skill: 0.45, blurb: 'Outlasts you, then wins on what is left.' },
      { deck: 'tear', name: 'The Seamstress', avatar: '🌀', title: 'Of the Tear', persona: 'Manipulator', skill: 0.6, blurb: 'Answers your plays with plays of its own.' },
      { deck: 'hunt', name: 'Hollis Thorne', avatar: '🐺', title: 'Moonlit Hunter, unleashed', persona: 'Aggressor', skill: 0.85, blurb: 'The hunter again, playing near its best.' },
    ],
    reward: { context: 250, fabric: 60 },
  },
];
export const gauntletById = (id) => GAUNTLETS.find((g) => g.id === id) || null;
// The match setup for one opponent of a gauntlet. me: { name, deck (card ids), avatar, … }.
export function gauntletSetup(g, stage, me, { seed, deckName = 'Deck', deckId = null, loan = false, oppDeck } = {}) {
  const S = g.stages[stage];
  return {
    mode: 'practice', format: '1v1', mySlot: 0, seed, noSave: true, eligible: false, timers: 'relaxed',
    gauntlet: { id: g.id, stage }, deckId, deckName, loan,
    practiceLabel: `${g.title} · ${stage + 1}/${g.stages.length}`,
    rules: { fixedSeats: true, custom: g.rules },
    players: [{ ...me, local: true }, { name: S.name, avatar: S.avatar, title: S.title, deck: oppDeck, ai: { skill: S.skill, persona: S.persona, seed: (seed * 13 + stage) >>> 0 } }],
  };
}

// ---------------------------------------------------------------------------
// Records and rewards (on the account): a.trials[id] = { tries, clears, first, best, hints },
// a.gauntlets[id] = { clears, first, best, run: { stage, deckId, loan, started } }.
// ---------------------------------------------------------------------------
// What a clear is worth: the first clear of a trial grants its reward, later clears nothing.
export function clearOutcome(record, trial) {
  const first = !(record && record.clears);
  return { first, reward: first ? trialReward(trial) : REPEAT_REWARD };
}
export function recordTrialTry(acct, id) {
  const all = (acct.trials = acct.trials || {});
  const rec = (all[id] = all[id] || { tries: 0, clears: 0 });
  rec.tries++;
  return rec;
}
// Record a clear; grants the reward on the first. Returns { first, lines }.
export function recordTrialClear(acct, trial, { turns = null, hints = 0, now = Date.now() } = {}, grantFn) {
  const all = (acct.trials = acct.trials || {});
  const rec = (all[trial.id] = all[trial.id] || { tries: 0, clears: 0 });
  const { first, reward } = clearOutcome(rec, trial);
  rec.clears++;
  if (first) rec.first = now;
  if (turns != null && (rec.best == null || turns < rec.best)) rec.best = turns;
  rec.hints = rec.hints == null ? hints : Math.min(rec.hints, hints);
  const lines = first && reward && grantFn ? grantFn(acct, reward, []) : [];
  return { first, lines };
}
export function recordGauntletClear(acct, g, { now = Date.now(), losses = 0 } = {}, grantFn) {
  const all = (acct.gauntlets = acct.gauntlets || {});
  const rec = (all[g.id] = all[g.id] || { clears: 0 });
  const first = !rec.clears;
  rec.clears++;
  if (first) rec.first = now;
  if (rec.best == null || losses < rec.best) rec.best = losses;
  rec.run = null;
  const lines = first && grantFn ? grantFn(acct, g.reward, []) : [];
  return { first, lines };
}
