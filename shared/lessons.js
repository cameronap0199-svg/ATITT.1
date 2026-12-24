// Standalone lessons (GDD 19.7: optional, repeatable, under Custom Game → Practice). Each is
// a short scenario on the real engine with a scripted sparring partner, so every rule shown
// is the rule as played. Lessons are separate content from the one-time introduction: they
// never replay it, grant nothing and change no onboarding state.
//
// A lesson: { id, icon, title, topic (RULES.md section), summary, scenario(name, avatar) →
// buildScenario description, partner() → (G, decision, seat) → command | null, steps: [...] }.
// A step is done when on(e, V, me, ids) matches one of the match events, when(V, me, ids)
// holds for the current view, ui(b, ids) holds for the battle screen, or cmd(c, ids) matches
// a command the player sent. ids maps the scenario's named pieces to instance ids.
import * as C from './constants.js';
import { buildScenario, cardId, laneTile, pieceIds } from './scenario.js';

export const PARTNER = { name: 'Sparring Badger', avatar: '🦡', title: 'Practice partner' };

// ---------------------------------------------------------------------------
// Sparring partners: deterministic, never surprising.
// ---------------------------------------------------------------------------
const PASSIVE = () => (G, d) => (d.kind === 'retaliate' ? { t: 'retaliate', yes: false } : d.kind === 'response' ? { t: 'pass' } : { t: 'endTurn' });
// Attacks once each turn with the first Identity that has a legal target.
function striker({ retaliate = false } = {}) {
  let last = -1;
  return (G, d, p) => {
    if (d.kind === 'retaliate') return { t: 'retaliate', yes: retaliate };
    if (d.kind === 'response') return { t: 'pass' };
    if (last !== G.s.turn) {
      for (const u of G.unitsOf(p)) {
        if (G.combatReady(u) || G.curMp(u) < G.attackCost(u)) continue;
        const t = G.attackTargets(u).find((r) => r.u != null);
        if (t) { last = G.s.turn; return { t: 'attack', unit: u.iid, target: t }; }
      }
    }
    return { t: 'endTurn' };
  };
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
const mine = (e, me) => e.p === me;
const myTurns = (V, me) => V.s.players[me].turnsStarted;
const foeTurn = (e, me) => e.t === 'turn' && e.p !== me;
const backToMe = (e, me) => e.t === 'turn' && e.p === me;
export { pieceIds };
const base = (name, avatar, extra = {}) => ({
  format: '1v1', seed: 4242, first: 0,
  players: [{ name, avatar, hand: [] }, partnerSeat()],
  zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }],
  structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Thatch Hut' }],
  units: [],
  ...extra,
});
const VOID = (x, y) => ({ tile: { x, y } });
// The partner's seat is computer-controlled (disclosed as such); its script decides every move.
function partnerSeat(hand = []) { return { name: PARTNER.name, avatar: PARTNER.avatar, title: PARTNER.title, ai: { lesson: true }, hand }; }

// ---------------------------------------------------------------------------
// The lessons
// ---------------------------------------------------------------------------
export const LESSONS = [
  {
    id: 'territory', icon: '🗺️', title: 'Claim, build, summon', topic: 7, minutes: 3,
    summary: 'The opening loop: claim a Lane with a Zone, build a Structure in it and summon Identities into its Housing.',
    scenario: (name, avatar) => base(name, avatar, {
      players: [{ name, avatar, hand: ['Soft Loam', 'Thatch Hut', 'Hearth Wren', 'Mossback Boar'] }, partnerSeat()],
      zones: [{ lane: 'N1', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'N1', owner: 1, card: 'Thatch Hut' }],
      units: [{ owner: 1, card: 'Burl Beetle', lane: 'N1', depth: 4 }],
    }),
    partner: PASSIVE,
    steps: [
      { icon: '🗺️', title: 'Claim a Lane', glow: 'Zone', text: 'Your turn has three phases: Draw, <b>Main</b> and End. In the Main Phase you do everything, in any order. Territory comes first. Play <b>Soft Loam</b> and choose one of your gold Home Lanes. Early on, your Home Lanes need no Identity standing in them.', on: (e, V, me) => e.t === 'zone' && mine(e, me) },
      { icon: '🏗️', title: 'Build a Structure', glow: 'Structure', text: 'Build <b>Thatch Hut</b> on a blue tile in the Lane you claimed. You may build one Structure each turn, one per Lane, and only where you hold the Zone.', on: (e, V, me) => e.t === 'build' && mine(e, me) },
      { icon: '✨', title: 'Summon an Identity', glow: 'Identity', text: 'Identities live in a Structure’s <b>Housing</b>. Thatch Hut houses three. Summon one onto a vacant tile in its Lane.', on: (e, V, me) => e.t === 'summon' && mine(e, me) && !e.token },
      { icon: '✨', title: 'And another', glow: 'Identity', text: 'Summon your second Identity. Each card shows <b>BP</b> (health), <b>SP</b> (attack damage), <b>MP</b> (for attacks and abilities), <b>AP</b> (movement) and <b>RP</b> (range).', when: (V, me) => V.unitsOf(me).filter((u) => !u.token).length >= 2 },
      { icon: '⏹', title: 'End your turn', glowEnd: true, text: 'That is the opening loop. Press <b>End Turn</b>: your hand refills to seven at your next Draw Phase.', on: (e, V, me) => foeTurn(e, me) },
    ],
    outro: 'Territory, then Structures, then Identities: most turns start from that loop, though the Main Phase lets you do things in any order. A Lane with your Structure standing in it can’t be taken.',
  },
  {
    id: 'housing', icon: '🏠', title: 'Housing', topic: 8, minutes: 3,
    summary: 'Why a full Structure stops summoning, and how a second Structure makes room.',
    scenario: (name, avatar) => base(name, avatar, {
      players: [{ name, avatar, hand: ['Soft Loam', 'Fox Earth', 'Twig Imp'] }, partnerSeat()],
      structs: [{ lane: 'S1', owner: 0, card: 'Bramble Wall' }, { lane: 'N1', owner: 1, card: 'Thatch Hut' }],
      units: [{ owner: 0, card: 'Hearth Wren', lane: 'S1', across: 1, depth: 3 }, { owner: 0, card: 'Mossback Boar', lane: 'S1', across: 3, depth: 3 }],
    }),
    pieces: { wall: ['me', 'Bramble Wall'] },
    partner: PASSIVE,
    steps: [
      { icon: '🔎', title: 'Read the Structure', text: 'Select your <b>Bramble Wall</b> (the Structure in your centre Lane). Its panel shows <b>Housing 2/2</b>: both places are taken, so it cannot take a third Identity.', board: (V, me, ids) => (ids.wall ? { targets: [{ s: ids.wall }], pulse: true } : null), ui: (b, ids) => !!(b.inspect && b.inspect.s === ids.wall) },
      { icon: '🗺️', title: 'Claim another Lane', glow: 'Zone', text: 'To summon more, you need more Housing. Claim a second Home Lane with <b>Soft Loam</b>.', on: (e, V, me) => e.t === 'zone' && mine(e, me) },
      { icon: '🏗️', title: 'Build Fox Earth', glow: 'Structure', text: 'Build <b>Fox Earth</b> in the new Lane. It houses five, and Identities near it move further.', on: (e, V, me) => e.t === 'build' && mine(e, me) },
      { icon: '✨', title: 'Summon Twig Imp', glow: 'Identity', text: 'Now summon <b>Twig Imp</b> in that Lane. Housing is assigned for you: you never manage it by hand.', on: (e, V, me) => e.t === 'summon' && mine(e, me) && !e.token },
    ],
    outro: 'Housing is automatic. If a Structure falls, the Identities it housed move to free Housing elsewhere; any left without a home stay on the battlefield until room opens up.',
  },
  {
    id: 'movement', icon: '🦶', title: 'Movement and activation', topic: 9, minutes: 4,
    summary: 'Reach, AP, diagonal steps, crossing into the Void, and why each Identity activates once per turn.',
    scenario: (name, avatar) => base(name, avatar, {
      units: [{ owner: 0, card: 'Catarabbit', lane: 'S1', across: 2, depth: 2 }, { owner: 0, card: 'Mossback Boar', lane: 'S1', across: 0, depth: 4 }],
      phase: 'combat',
    }),
    pieces: { rabbit: ['me', 'Catarabbit'], boar: ['me', 'Mossback Boar'] },
    goal: () => [laneTile('S1', 2, -4)],
    partner: PASSIVE,
    steps: [
      { icon: '👆', title: 'Select Catarabbit', text: 'Select <b>Catarabbit</b>. Green tiles show everywhere it can reach with its <b>AP</b>: each step costs one, diagonals included.', board: (V, me, ids) => (ids.rabbit ? { targets: [{ u: ids.rabbit }], pulse: true } : null), ui: (b, ids) => !!(b.sel && b.sel.unit === ids.rabbit) },
      { icon: '🏁', title: 'Into the Void', text: 'Move Catarabbit onto the flag. The open ground between the arms is the <b>Void</b>: anyone may cross it, and no one can claim it.', when: (V, me, ids) => { const u = ids.rabbit && V.unit(ids.rabbit); const g = laneTile('S1', 2, -4); return !!(u && u.x === g.x && u.y === g.y); } },
      { icon: '🔁', title: 'One activation each', text: 'Now move <b>Mossback Boar</b>. Starting another Identity finishes Catarabbit’s activation: it can’t move again this turn, even with AP left.', on: (e, V, me, ids) => e.t === 'move' && e.unit === ids.boar },
      { icon: '⏹', title: 'End your turn', glowEnd: true, text: 'End your turn. Every Identity refreshes its AP and MP when your next turn starts.', on: (e, V, me) => foeTurn(e, me) },
      { icon: '🦶', title: 'Fresh legs', text: 'Your turn again: Catarabbit is ready. Move it once more.', on: (e, V, me, ids) => e.t === 'move' && e.unit === ids.rabbit && myTurns(V, me) >= 2 },
    ],
    outro: 'Move first, then attack or use an ability: attacking ends an Identity’s movement. Press X to finish an activation yourself, and N to jump to the next Identity that can still act.',
  },
  {
    id: 'combat', icon: '⚔️', title: 'Combat and retaliation', topic: 10, minutes: 4,
    summary: 'Attacking costs 2 MP and deals SP as damage. A defender may retaliate, and both hits land at once.',
    scenario: (name, avatar) => base(name, avatar, {
      units: [{ owner: 0, card: 'Mossback Boar', ...VOID(19, 20) }, { owner: 1, card: 'Burl Beetle', ...VOID(19, 19) }],
      phase: 'combat',
    }),
    pieces: { boar: ['me', 'Mossback Boar'], beetle: ['foe', 'Burl Beetle'] },
    partner: () => striker({ retaliate: true }),
    steps: [
      { icon: '👆', title: 'Select Mossback Boar', text: 'Select <b>Mossback Boar</b>. Enemies inside its <b>RP</b> (range 1: the eight tiles around it) are ringed in red.', board: (V, me, ids) => (ids.boar ? { targets: [{ u: ids.boar }], pulse: true } : null), ui: (b, ids) => !!(b.sel && b.sel.unit === ids.boar) },
      { icon: '⚔️', title: 'Attack', text: 'Attack <b>Burl Beetle</b>. A basic attack costs <b>2 MP</b> and deals the attacker’s <b>SP</b> as damage to the target’s <b>BP</b>.', on: (e, V, me, ids) => e.t === 'strike' && e.unit === ids.boar },
      { icon: '🔁', title: 'Retaliation', glowEnd: true, text: 'The Beetle <b>retaliated</b>: it paid 2 MP and both attacks dealt damage at the same moment. BP damage stays until healed. End your turn.', on: (e, V, me) => foeTurn(e, me) },
      { icon: '🛡️', title: 'Your choice', text: 'The Beetle attacks on its turn. When you are asked, <b>retaliate</b> for 2 MP or <b>decline</b> to keep that MP for your own turn. Either is a fair choice.', cmd: (c) => c.t === 'retaliate' },
      { icon: '🔄', title: 'Back to you', text: 'MP refreshes at the start of your turn, damage does not. Wait for your turn.', on: (e, V, me) => backToMe(e, me) },
    ],
    outro: 'Damage is dealt to BP and stays until it is healed; MP refreshes every turn. Retaliating spends MP your Identity could use on its own turn.',
  },
  {
    id: 'responses', icon: '⚡', title: 'Responses and the stack', topic: 13, minutes: 3,
    summary: 'Answer an opponent’s action in the response window. The newest effect resolves first.',
    scenario: (name, avatar) => base(name, avatar, {
      players: [{ name, avatar, hand: ['Duck!', 'Quick Recovery'] }, partnerSeat()],
      units: [{ owner: 0, card: 'Hearth Wren', ...VOID(19, 20) }, { owner: 1, card: 'Nettle Shrike', ...VOID(19, 19) }],
      phase: 'combat',
    }),
    pieces: { wren: ['me', 'Hearth Wren'], shrike: ['foe', 'Nettle Shrike'] },
    partner: () => striker({ retaliate: false }),
    steps: [
      { icon: '⏹', title: 'End your turn', glowEnd: true, text: 'Your hand holds two <b>Responses</b>: cards you play during someone else’s action. End your turn and wait for the Shrike to attack.', on: (e, V, me) => foeTurn(e, me) },
      { icon: '🔁', title: 'Retaliate or not', text: 'The Shrike attacks your Wren. First you decide on retaliation: either answer is fine here.', cmd: (c) => c.t === 'retaliate' },
      { icon: '🦆', title: 'Respond', glow: 'Action', text: 'Now a <b>response window</b> is open: the attack waits on the stack. Play <b>Duck!</b> on your Wren before it lands.', on: (e, V, me) => e.t === 'cardDeclare' && mine(e, me) && e.response && e.cardId === cardId('Duck!') },
      { icon: '📚', title: 'Newest first', text: 'Duck! went on top of the attack. When everyone passes, the stack resolves from the top: Duck! first, then the attack, which deals 200 less.', on: (e, V, me, ids) => e.t === 'strike' && e.unit === ids.shrike },
    ],
    outro: 'Players take turns to respond or pass (that is priority), and the newest effect resolves first. Attached Consumables and some abilities can be used as responses too.',
  },
  {
    id: 'equipment', icon: '🛡️', title: 'Equipment and Consumables', topic: 11, minutes: 3,
    summary: 'Each Identity carries one Equipment and one Consumable. Attach both, then use the Consumable.',
    scenario: (name, avatar) => base(name, avatar, {
      players: [{ name, avatar, hand: ['Sharpened Branch', 'Firecracker Seed'] }, partnerSeat()],
      units: [{ owner: 0, card: 'Hearth Wren', lane: 'S1', across: 2, depth: 1 }, { owner: 1, card: 'Twig Imp', ...VOID(19, 25) }],
    }),
    pieces: { wren: ['me', 'Hearth Wren'], imp: ['foe', 'Twig Imp'] },
    partner: PASSIVE,
    steps: [
      { icon: '🗡️', title: 'Attach Equipment', glow: 'Equipment', text: 'Play <b>Sharpened Branch</b> on your Hearth Wren. Equipment stays attached and changes the bearer for as long as it stays: here, +75 SP.', on: (e, V, me) => e.t === 'attach' && e.slot === 'eq' },
      { icon: '🧨', title: 'Attach a Consumable', glow: 'Consumable', text: 'Now attach <b>Firecracker Seed</b>. It waits on the bearer until you use it, once.', on: (e, V, me) => e.t === 'attach' && e.slot === 'cons' },
      { icon: '💥', title: 'Use it', text: 'Select the Wren and use the Firecracker Seed on <b>Twig Imp</b>, three tiles away. Using a Consumable spends no MP.', board: (V, me, ids) => (ids.wren ? { targets: [{ u: ids.wren }], attack: ids.imp ? [{ u: ids.imp }] : [], pulse: true } : null), on: (e, V, me, ids) => e.t === 'consumeDeclare' && e.unit === ids.wren },
    ],
    outro: 'An Identity carries one Equipment and one Consumable. Some Consumables can be used as responses, during another player’s action.',
  },
  {
    id: 'events', icon: '🌩️', title: 'Events', topic: 12, minutes: 3,
    summary: 'Five Event Classes: Revelations and Space-Time Events resolve once; Phenomena change a rule for the rest of the match; Objects stay on the battlefield as terrain.',
    scenario: (name, avatar) => base(name, avatar, {
      players: [{ name, avatar, hand: ["Owl's Watch", 'Drizzle', 'Supply Crate'] }, partnerSeat()],
      units: [{ owner: 0, card: 'Hearth Wren', lane: 'S1', across: 1, depth: 2, dmg: 300 }, { owner: 0, card: 'Klik', lane: 'S1', across: 3, depth: 2, dmg: 200 }],
    }),
    partner: PASSIVE,
    steps: [
      { icon: '🦉', title: 'A Revelation', glow: 'Event', text: "Play <b>Owl's Watch</b>. It resolves once: your partner's hand is revealed to you until the end of your turn, and you draw a card.", on: (e, V, me) => e.t === 'cardDeclare' && mine(e, me) && e.cardId === cardId("Owl's Watch") },
      { icon: '🌦️', title: 'A Phenomenon', glow: 'Event', text: 'Now play <b>Drizzle</b>. A Phenomenon changes a rule for every player for the rest of the match: every Identity has −1 RP.', when: (V) => V.s.events.some((x) => x.cardId === cardId('Drizzle')) },
      { icon: '✨', title: 'Where Events stay', text: 'Lasting Events appear as chips under the phase track. Press <b>V</b> (or the ✨ tab) to open the list.', ui: (b) => b.util && b.util.tab === 'events' },
      { icon: '📦', title: 'An Object', glow: 'Event', text: 'Play <b>Supply Crate</b> on an empty tile. Objects are terrain: the first Identity to enter the Crate restores 1 MP and you draw a card. An Object cannot stand next to a Structure or another Object.', when: (V) => (V.s.objects || []).some((o) => o.cardId === cardId('Supply Crate')) },
      { icon: '⏹', title: 'End your turn', glowEnd: true, text: "End your turn. Your partner's hand is hidden again; Drizzle and the Crate stay.", on: (e, V, me) => foeTurn(e, me) },
    ],
    outro: 'Read an Event before you play it: a Phenomenon affects everyone, including you. Threat Events place Threat Signs in the Void; retrieve two and the Threat itself can be summoned.',
  },
  {
    id: 'capture', icon: '🚩', title: 'Ruins and capture', topic: 7, minutes: 4,
    summary: 'Destroy an enemy Structure and hold its Ruins through the defender’s next turn: the Lane becomes unclaimed, and you claim it with a Zone card.',
    scenario: (name, avatar) => base(name, avatar, {
      players: [{ name, avatar, hand: ['Root Maze'] }, partnerSeat()],
      zones: [{ lane: 'S1', owner: 0, card: 'Soft Loam' }, { lane: 'N1', owner: 1, card: 'Soft Loam' }, { lane: 'N0', owner: 1, card: 'Soft Loam' }],
      structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Thatch Hut', dmg: 400 }, { lane: 'N0', owner: 1, card: 'Hollow Log' }],
      units: [{ owner: 0, card: 'Snare-Bot', lane: 'N1', across: 2, depth: 6 }],
      phase: 'combat',
    }),
    pieces: { bot: ['me', 'Snare-Bot'], hut: ['foe', 'Thatch Hut'] },
    partner: PASSIVE,
    steps: [
      { icon: '💥', title: 'Destroy the Structure', text: 'Your <b>Snare-Bot</b> stands in an enemy Lane beside a damaged <b>Thatch Hut</b>. Attack it: Snare-Bot deals +150 damage to Structures.', board: (V, me, ids) => (ids.bot ? { targets: [{ u: ids.bot }], attack: ids.hut ? [{ s: ids.hut }] : [], pulse: true } : null), on: (e, V, me) => e.t === 'destroy' && e.p !== me },
      { icon: '🏚️', title: 'Hold the Ruins', text: 'A <b>Ruins</b> marker now sits on the site, and their Zone stays in play. Your Snare-Bot stands beside the Ruins, so it <b>occupies</b> them: your control token is down and the Lane is <b>Contested</b>. Nobody can build there now.', on: (e, V, me) => e.t === 'contest' && mine(e, me) },
      { icon: '⏹', title: 'Their full turn', glowEnd: true, text: 'The defender gets one full turn to clear the Ruins by defeating, pushing or driving off every occupier. End your turn and keep your Snare-Bot where it is.', on: (e, V, me) => foeTurn(e, me) },
      { icon: '🚩', title: 'Unclaimed', text: 'They couldn’t clear the Ruins. As your turn began, before your draw, their <b>Soft Loam</b> went to their discard pile and the Lane became <b>unclaimed</b>. Nobody controls it now; the site stays.', on: (e, V, me) => e.t === 'capture' && mine(e, me) },
      { icon: '🗺️', title: 'Claim it', glow: 'Zone', text: 'Claiming the Lane takes a Zone card and an Identity in the Lane, as with any unclaimed Lane. Your Snare-Bot is there: play <b>Root Maze</b> on the Lane.', on: (e, V, me) => e.t === 'zone' && mine(e, me) },
    ],
    outro: 'Holding Ruins takes a Lane away from its controller, but only if an occupier stays through the defender’s whole turn. Then the Lane is unclaimed and anyone with a Zone card and an Identity there may claim it. Defenders clear Ruins and rebuild on the same site during their Main Phase. Damage stays between turns.',
  },
  {
    id: 'elimination', icon: '🏁', title: 'Elimination', topic: 15, minutes: 2,
    summary: 'A player stays in while they control a Structure or an Identity. Take the last of both to win.',
    scenario: (name, avatar) => base(name, avatar, {
      structs: [{ lane: 'S1', owner: 0, card: 'Thatch Hut' }, { lane: 'N1', owner: 1, card: 'Thatch Hut', dmg: 300 }],
      units: [{ owner: 0, card: 'Ratter Weasel', lane: 'N1', across: 1, depth: 5 }, { owner: 0, card: 'Snare-Bot', lane: 'N1', across: 3, depth: 7 }, { owner: 1, card: 'Twig Imp', lane: 'N1', across: 1, depth: 6, dmg: 300 }],
      phase: 'combat',
    }),
    pieces: { weasel: ['me', 'Ratter Weasel'], bot: ['me', 'Snare-Bot'], imp: ['foe', 'Twig Imp'], hut: ['foe', 'Thatch Hut'] },
    partner: PASSIVE,
    steps: [
      { icon: '🧍', title: 'The last Identity', text: 'The Badger has one Identity and one Structure left. Defeat <b>Twig Imp</b> with your <b>Ratter Weasel</b>: losing a Structure alone doesn’t knock a player out while an Identity survives.', board: (V, me, ids) => (ids.weasel ? { targets: [{ u: ids.weasel }], attack: ids.imp ? [{ u: ids.imp }] : [], pulse: true } : null), on: (e, V, me) => e.t === 'defeat' && e.p !== me },
      { icon: '🏚️', title: 'The last Structure', text: 'Now destroy the <b>Thatch Hut</b> with your <b>Snare-Bot</b>. Elimination is checked once the stack has finished resolving.', board: (V, me, ids) => (ids.bot ? { targets: [{ u: ids.bot }], attack: ids.hut ? [{ s: ids.hut }] : [], pulse: true } : null), when: (V, me) => !!(V.s.over && V.s.result && (V.s.result.winners || []).includes(me)) },
    ],
    outro: 'In 1v1 you win when your opponent is out; in 2v2, when both opponents are; in Free-for-All, when you are the last player left.',
  },
];
export const lessonById = (id) => LESSONS.find((l) => l.id === id) || null;

// Progress through a lesson's steps. A step met out of order is remembered, so the lesson
// moves straight past it when its turn comes. ui is the battle screen (sel, inspect, util).
export class LessonTracker {
  constructor(lesson) { this.L = lesson; this.seen = new Set(); this.i = 0; this.ids = null; }
  get current() { return this.L.steps[this.i] || null; }
  get finished() { return this.i >= this.L.steps.length; }
  // Returns the steps completed by this update, in order.
  update(V, me, { evs = [], cmd = null, ui = null } = {}) {
    if (!this.ids) this.ids = pieceIds(V, me, this.L.pieces);
    const ids = this.ids;
    this.L.steps.forEach((st, k) => {
      if (k < this.i || this.seen.has(k)) return;
      const hit = (st.on && evs.some((e) => st.on(e, V, me, ids))) || (st.when && st.when(V, me, ids))
        || (st.ui && ui && st.ui(ui, ids)) || (st.cmd && cmd && st.cmd(cmd, ids));
      if (hit) this.seen.add(k);
    });
    const done = [];
    while (this.i < this.L.steps.length && this.seen.has(this.i)) done.push(this.L.steps[this.i++]);
    return done;
  }
}

// The match state for a lesson, with the player in the South seat.
export function lessonState(lesson, name, avatar) { return buildScenario(lesson.scenario(name, avatar)); }
