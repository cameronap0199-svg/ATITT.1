// The Battlefield Sandbox (GDD 6 Practice / 7.4 Deck testing): an editable 1v1 scenario —
// territory, Structures, Identities with damage and attachments, hands, the next draws,
// who acts first and in which phase, and how the other side plays. The editor form below
// becomes a scenario description for shared/scenario.js, so every rule applies from the
// first action exactly as in an ordinary match. Templates cover common setups (including
// Recovery testing from a disadvantaged board) and the Ability Laboratory builds a small
// board around one card. Share codes carry a scenario between players; nothing here grants
// ownership, progression or Codex discoveries.
import * as C from './constants.js';
import { getCard, allCards } from './cards/index.js';
import { buildScenario, laneTile } from './scenario.js';
import { Game } from './engine.js';
import { topology } from './board.js';
import { makeRng, hashString } from './rng.js';
import { PRACTICE_DECKS, practiceDeck, deckToList } from './decks.js';

export const SANDBOX_VERSION = 1;
export const SANDBOX_FOE = { name: 'Sandbox Opponent', avatar: '🎯', title: 'Sandbox' };
export const SANDBOX_PHASES = ['zone', 'build', 'summon', 'equip', 'combat'];
export const MAX_HAND = 10;   // a sandbox may start above the usual seven
export const MAX_PIECES = 40;
const TOPO = topology('1v1');
const PLACEABLE = { Zone: 'zone', Structure: 'struct', Identity: 'unit', Equipment: 'attach', Consumable: 'attach' };

/*
 sb = {
   v, name, first: 0|1, phase, protection: bool (opening protection still in effect),
   opponent: 'passive'|'computer', skill: 0..1, persona,
   fill: 'deck'|'none' (each side then draws from a deck, or only the listed cards exist),
   deal: bool (top hands up to seven from the decks), foeDeck: practice deck id | 'same',
   hands: [[ids], [ids]], draws: [[ids], [ids]],
   zones: [{ lane, owner, card }], structs: [{ owner, card, x, y, dmg }],
   units: [{ owner, card, x, y, dmg, mp, eq, cons }],
 }
 Seat 0 is the player (South), seat 1 the opponent (North).
*/
export function blankSandbox(name = 'Untitled scenario') {
  return {
    v: SANDBOX_VERSION, name, first: 0, phase: 'combat', protection: false,
    opponent: 'passive', skill: 0.5, persona: 'Generalist', fill: 'deck', deal: false, foeDeck: PRACTICE_DECKS[2].id,
    hands: [[], []], draws: [[], []], zones: [], structs: [], units: [],
  };
}
export const cloneSandbox = (sb) => JSON.parse(JSON.stringify(sb));

// ---------------------------------------------------------------------------
// Board queries and edits (each edit returns null, or the reason it cannot be made)
// ---------------------------------------------------------------------------
export const laneAt = (x, y) => TOPO.laneAt(x, y);
export const onBoard = (x, y) => TOPO.onBoard(x, y);
export const LANES_1V1 = TOPO.lanes.map((l) => l.id);
export const laneName = (id) => (TOPO.laneById[id] || {}).name || id;
export const zoneOf = (sb, lane) => sb.zones.find((z) => z.lane === lane) || null;
export const pieceAt = (sb, x, y) => {
  const u = sb.units.findIndex((p) => p.x === x && p.y === y);
  if (u >= 0) return { kind: 'unit', i: u, p: sb.units[u] };
  const s = sb.structs.findIndex((p) => p.x === x && p.y === y);
  return s >= 0 ? { kind: 'struct', i: s, p: sb.structs[s] } : null;
};
export const placeKind = (card) => { const d = getCard(card); return d ? PLACEABLE[d.type] || null : null; };

export function placeZone(sb, lane, owner, card) {
  if (!LANES_1V1.includes(lane)) return 'Zones go on a Lane.';
  if (getCard(card).type !== 'Zone') return 'Only a Zone card claims a Lane.';
  const prev = zoneOf(sb, lane);
  if (prev && prev.owner !== owner) sb.structs = sb.structs.filter((s) => laneAt(s.x, s.y) !== lane); // the old owner's Structure goes with it
  sb.zones = sb.zones.filter((z) => z.lane !== lane);
  sb.zones.push({ lane, owner, card });
  return null;
}
export function placeStruct(sb, x, y, owner, card) {
  const lane = laneAt(x, y);
  if (!lane) return 'A Structure is built in a Lane.';
  const z = zoneOf(sb, lane);
  if (!z || z.owner !== owner) return `A Structure needs its owner's Zone on that Lane: place a Zone on ${laneName(lane)} first.`;
  if (sb.structs.some((s) => laneAt(s.x, s.y) === lane)) return 'One Structure per Lane: remove the one already there first.';
  if (pieceAt(sb, x, y)) return 'That tile is taken.';
  if (sb.structs.length + sb.units.length >= MAX_PIECES) return `At most ${MAX_PIECES} pieces.`;
  sb.structs.push({ owner, card, x, y, dmg: 0 });
  return null;
}
export function placeUnit(sb, x, y, owner, card) {
  if (!onBoard(x, y)) return 'Off the battlefield.';
  if (pieceAt(sb, x, y)) return 'That tile is taken.';
  if (sb.structs.length + sb.units.length >= MAX_PIECES) return `At most ${MAX_PIECES} pieces.`;
  sb.units.push({ owner, card, x, y, dmg: 0, mp: 0, eq: null, cons: null });
  return null;
}
// Attach Equipment or a Consumable to the Identity on a tile, checked against the card's
// own eligibility with the engine's attachment rule (a full slot is replaced).
export function placeAttach(sb, x, y, card) {
  const at = pieceAt(sb, x, y);
  if (!at || at.kind !== 'unit') return 'Attach it to an Identity on the battlefield.';
  const d = getCard(card), slot = d.type === 'Equipment' ? 'eq' : d.type === 'Consumable' ? 'cons' : null;
  if (!slot) return 'Only Equipment and Consumables are attached.';
  const trial = cloneSandbox(sb);
  trial.units[at.i][slot] = null;
  try {
    const s = buildScenario(sandboxDesc(trial, { seed: 1, fill: false }));
    const G = new Game(s);
    const u = G.allUnits().find((q) => q.x === x && q.y === y);
    const chk = G.attachCheck(u.owner, d, u.iid);
    if (!chk.ok) return chk.msg;
  } catch (e) { return e.message; }
  at.p[slot] = card;
  return null;
}
// Remove what stands on a tile; on an empty Lane tile, the Lane's Zone (and its Structure).
export function removeAt(sb, x, y) {
  const at = pieceAt(sb, x, y);
  if (at) { (at.kind === 'unit' ? sb.units : sb.structs).splice(at.i, 1); return 'piece'; }
  const lane = laneAt(x, y);
  if (lane && zoneOf(sb, lane)) {
    sb.zones = sb.zones.filter((z) => z.lane !== lane);
    sb.structs = sb.structs.filter((s) => laneAt(s.x, s.y) !== lane);
    return 'zone';
  }
  return null;
}
export function moveTo(sb, from, x, y) {
  const at = pieceAt(sb, from.x, from.y);
  if (!at) return 'Nothing to move.';
  if (pieceAt(sb, x, y)) return 'That tile is taken.';
  if (at.kind === 'struct') {
    const lane = laneAt(x, y);
    if (lane !== laneAt(from.x, from.y)) return 'A Structure stays in its Lane.';
  } else if (!onBoard(x, y)) return 'Off the battlefield.';
  at.p.x = x; at.p.y = y;
  return null;
}
// Card ids in hands and draws.
export function addToHand(sb, owner, card, where = 'hands') {
  const list = sb[where][owner];
  if (where === 'hands' && list.length >= MAX_HAND) return `A sandbox hand holds at most ${MAX_HAND} cards.`;
  if (list.length >= 30) return 'That list is full.';
  list.push(card);
  return null;
}

// ---------------------------------------------------------------------------
// The scenario description, and the check that it can be played
// ---------------------------------------------------------------------------
function shuffled(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function foeDeckList(sb, myDeck = []) {
  if (sb.foeDeck === 'same') return [...myDeck];
  return deckToList(practiceDeck(PRACTICE_DECKS.some((p) => p.id === sb.foeDeck) ? sb.foeDeck : PRACTICE_DECKS[0].id));
}
// me: { name, avatar }; myDeck: the tested deck as card ids. fill: false skips the decks.
export function sandboxDesc(sb, { me = { name: 'You', avatar: null }, myDeck = [], seed = 1, fill = true } = {}) {
  const rand = makeRng(seed);
  const useDecks = fill && sb.fill === 'deck';
  const decks = [useDecks ? shuffled(myDeck, rand) : [], useDecks ? shuffled(foeDeckList(sb, myDeck), rand) : []];
  const seat = (i) => {
    let hand = [...sb.hands[i]], deck = decks[i];
    if (useDecks && sb.deal && hand.length < C.HAND_SIZE) { const n = C.HAND_SIZE - hand.length; hand = [...hand, ...deck.slice(0, n)]; deck = deck.slice(n); }
    return { hand, draws: [...sb.draws[i]], deck };
  };
  const a = seat(0), b = seat(1);
  return {
    format: '1v1', seed, first: sb.first, phase: sb.phase, turnsPlayed: sb.protection ? 0 : 3, limitedDeck: !useDecks,
    intro: `The scenario “${sb.name}” is set.`,
    players: [
      { name: me.name, avatar: me.avatar, ...a },
      { name: SANDBOX_FOE.name, avatar: SANDBOX_FOE.avatar, title: SANDBOX_FOE.title, ai: sb.opponent === 'computer' ? { skill: sb.skill, persona: sb.persona, seed: (seed * 7 + 1) >>> 0 } : { sandbox: true }, ...b },
    ],
    zones: sb.zones.map((z) => ({ lane: z.lane, owner: z.owner, card: z.card })),
    structs: sb.structs.map((s) => ({ owner: s.owner, card: s.card, tile: { x: s.x, y: s.y }, dmg: s.dmg || 0 })),
    units: sb.units.map((u) => ({ owner: u.owner, card: u.card, tile: { x: u.x, y: u.y }, dmg: u.dmg || 0, mpSpent: u.mp || 0, eq: u.eq || undefined, cons: u.cons || undefined })),
  };
}
// { ok, error, state, notes } — the scenario as the engine builds it.
export function checkSandbox(sb, opts = {}) {
  let state;
  try { state = buildScenario(sandboxDesc(sb, opts)); } catch (e) { return { ok: false, error: e.message, state: null, notes: [] }; }
  const G = new Game(state), notes = [];
  for (const P of state.players) {
    const homeless = G.unitsOf(P.idx).filter((u) => !u.house).length;
    if (homeless) notes.push(`${P.idx === 0 ? 'You have' : 'The opponent has'} ${homeless} Identit${homeless === 1 ? 'y' : 'ies'} without Housing (as after a Structure falls).`);
  }
  for (const u of G.allUnits()) if (G.curBp(u) <= 0) notes.push(`${G.cname(u)} has no Body left and will be defeated at once.`);
  for (const i of [0, 1]) if (!sb.hands[i].length && !(sb.fill === 'deck' && sb.deal)) notes.push(i === 0 ? 'Your hand is empty.' : 'The opponent’s hand is empty.');
  if (!state.players[0].alive || !G.unitsOf(0).length && !G.structsOf(0).length && !Object.values(state.lanes).some((l) => l.zone && l.zone.owner === 0) && !sb.protection) notes.push('You hold nothing on the battlefield: with opening protection over, you may be eliminated at once.');
  return { ok: true, error: null, state, notes };
}

// ---------------------------------------------------------------------------
// Share codes: "ATS1." + base64url(JSON) + "." + checksum
// ---------------------------------------------------------------------------
const b64e = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = (s) => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return typeof atob === 'function' ? decodeURIComponent(escape(atob(t))) : Buffer.from(t, 'base64').toString('utf8'); };
export function encodeSandbox(sb) {
  const body = b64e(JSON.stringify(normalizeSandbox(sb)));
  return `ATS1.${body}.${(hashString(body) >>> 0).toString(36)}`;
}
export function decodeSandbox(code) {
  const m = /^ATS1\.([A-Za-z0-9_-]+)\.([0-9a-z]+)$/.exec(String(code || '').trim());
  if (!m) throw new Error('This is not a sandbox scenario code.');
  if ((hashString(m[1]) >>> 0).toString(36) !== m[2]) throw new Error('This code is damaged: copy it again.');
  let raw;
  try { raw = JSON.parse(b64d(m[1])); } catch { throw new Error('This code is damaged: copy it again.'); }
  return normalizeSandbox(raw);
}
// Checks and cleans a scenario from storage or a code: known cards, real tiles, sane sizes.
export function normalizeSandbox(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Not a scenario.');
  const card = (id, types) => { const d = getCard(id); if (!d || d.token || (types && !types.includes(d.type))) throw new Error(`Unknown card ${String(id).slice(0, 20)}.`); return d.id; };
  const owner = (o) => (o === 1 ? 1 : 0);
  const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v || 0)));
  const list = (l, n) => (Array.isArray(l) ? l.slice(0, n) : []);
  const b = blankSandbox();
  const sb = {
    ...b,
    name: String(raw.name || b.name).replace(/[\u0000-\u001f]/g, '').slice(0, 40) || b.name,
    first: owner(raw.first), phase: SANDBOX_PHASES.includes(raw.phase) ? raw.phase : b.phase, protection: !!raw.protection,
    opponent: raw.opponent === 'computer' ? 'computer' : 'passive', skill: Math.max(0, Math.min(1, +raw.skill || 0.5)),
    persona: typeof raw.persona === 'string' ? raw.persona.slice(0, 20) : b.persona,
    fill: raw.fill === 'none' ? 'none' : 'deck', deal: !!raw.deal,
    foeDeck: raw.foeDeck === 'same' || PRACTICE_DECKS.some((p) => p.id === raw.foeDeck) ? raw.foeDeck : b.foeDeck,
    hands: [0, 1].map((i) => list((raw.hands || [])[i], MAX_HAND).map((id) => card(id))),
    draws: [0, 1].map((i) => list((raw.draws || [])[i], 30).map((id) => card(id))),
    zones: [], structs: [], units: [],
  };
  for (const z of list(raw.zones, 6)) if (LANES_1V1.includes(z.lane) && !sb.zones.some((q) => q.lane === z.lane)) sb.zones.push({ lane: z.lane, owner: owner(z.owner), card: card(z.card, ['Zone']) });
  for (const s of list(raw.structs, 6)) {
    const x = int(s.x, 0, C.SIZE - 1), y = int(s.y, 0, C.SIZE - 1);
    if (placeStruct(sb, x, y, owner(s.owner), card(s.card, ['Structure']))) continue;
    sb.structs[sb.structs.length - 1].dmg = int(s.dmg, 0, 100000);
  }
  for (const u of list(raw.units, MAX_PIECES)) {
    const x = int(u.x, 0, C.SIZE - 1), y = int(u.y, 0, C.SIZE - 1);
    if (placeUnit(sb, x, y, owner(u.owner), card(u.card, ['Identity']))) continue;
    const p = sb.units[sb.units.length - 1];
    p.dmg = int(u.dmg, 0, 100000); p.mp = int(u.mp, 0, 99);
    p.eq = u.eq ? card(u.eq, ['Equipment']) : null; p.cons = u.cons ? card(u.cons, ['Consumable']) : null;
  }
  return sb;
}

// ---------------------------------------------------------------------------
// Templates. ctx: { myDeck: [ids], foeDeck?: [ids] } — pieces come from those lists where
// they hold the right cards, otherwise from the released pool.
// ---------------------------------------------------------------------------
const POOL = (type) => allCards().filter((d) => d.type === type && !d.token).map((d) => d.id);
const power = (id) => { const s = getCard(id).stats || {}; return (s.bp || 0) + 2 * (s.sp || 0); };
function picker(list) {
  const seen = new Map();
  return (type, { strong = false, n = 1 } = {}) => {
    let ids = [...new Set((list || []).filter((id) => getCard(id) && getCard(id).type === type))];
    if (!ids.length) ids = POOL(type);
    if (strong) ids.sort((a, b) => power(b) - power(a));
    const out = [];
    for (let k = 0; out.length < n && k < n * 4; k++) { const i = (seen.get(type) || 0); seen.set(type, i + 1); out.push(ids[i % ids.length]); }
    return n === 1 ? out[0] : out;
  };
}
const T = (lane, across, depth) => laneTile(lane, across, depth);
const ZONE_AND_STRUCT = (sb, pick, owner, lane, depth = 7) => { placeZone(sb, lane, owner, pick('Zone')); const t = T(lane, 2, depth); placeStruct(sb, t.x, t.y, owner, pick('Structure')); };

export const SANDBOX_TEMPLATES = [
  { id: 'empty', icon: '⬜', name: 'Empty battlefield', text: 'Nothing placed. Both sides draw an opening seven from their decks; opening protection applies.',
    build: () => ({ ...blankSandbox('Empty battlefield'), phase: 'zone', protection: true, deal: true }) },
  { id: 'established', icon: '🏘️', name: 'Both established', text: 'Each side holds its centre Home Lane with a Structure and two Identities. Combat Phase, protection over.',
    build: ({ myDeck = [], foeDeck = [] } = {}) => {
      const sb = { ...blankSandbox('Both established'), phase: 'combat', deal: true };
      const me = picker(myDeck), foe = picker(foeDeck);
      ZONE_AND_STRUCT(sb, me, 0, 'S1'); ZONE_AND_STRUCT(sb, foe, 1, 'N1');
      for (const a of [1, 3]) { const t = T('S1', a, 1); placeUnit(sb, t.x, t.y, 0, me('Identity', { strong: true })); const u = T('N1', a, 1); placeUnit(sb, u.x, u.y, 1, foe('Identity', { strong: true })); }
      return sb;
    } },
  { id: 'recovery', icon: '🔥', name: 'Recovery: one Lane against three', text: 'Recovery testing: you hold your centre Home Lane with a damaged Structure and one Identity; the opponent holds three Lanes and one of yours, and a computer plays it.',
    build: ({ myDeck = [], foeDeck = [] } = {}) => {
      const sb = { ...blankSandbox('Recovery: one Lane against three'), phase: 'zone', deal: true, opponent: 'computer', skill: 0.5, persona: 'Aggressor' };
      const me = picker(myDeck), foe = picker(foeDeck);
      ZONE_AND_STRUCT(sb, me, 0, 'S1');
      sb.structs[0].dmg = Math.floor(((getCard(sb.structs[0].card).stats || {}).bp || 0) / 2);
      for (const lane of ['N0', 'N1', 'N2']) ZONE_AND_STRUCT(sb, foe, 1, lane);
      placeZone(sb, 'S0', 1, foe('Zone'));
      const t = T('S1', 2, 2); placeUnit(sb, t.x, t.y, 0, me('Identity', { strong: true }));
      for (const [x, y] of [[13, 25], [16, 24], [19, 22], [23, 20]]) placeUnit(sb, x, y, 1, foe('Identity', { strong: true }));
      return sb;
    } },
  { id: 'siege', icon: '🏰', name: 'Siege: a fortified Lane', text: 'Four of your Identities in the Void before the opponent’s centre Lane: a Structure and three defenders. Combat Phase; the defenders do not act.',
    build: ({ myDeck = [], foeDeck = [] } = {}) => {
      const sb = { ...blankSandbox('Siege: a fortified Lane'), phase: 'combat' };
      const me = picker(myDeck), foe = picker(foeDeck);
      ZONE_AND_STRUCT(sb, me, 0, 'S1'); ZONE_AND_STRUCT(sb, foe, 1, 'N1', 4);
      for (const a of [1, 2, 3]) { const t = T('N1', a, 1); placeUnit(sb, t.x, t.y, 1, foe('Identity', { strong: true })); }
      for (const x of [16, 18, 20, 22]) placeUnit(sb, x, 15, 0, me('Identity', { strong: true }));
      sb.hands[0] = [me('Action'), me('Action')];
      return sb;
    } },
  { id: 'skirmish', icon: '⚔️', name: 'Skirmish in the Void', text: 'Three Identities a side, face to face in the middle of the Void. Combat Phase; a computer plays the other side.',
    build: ({ myDeck = [], foeDeck = [] } = {}) => {
      const sb = { ...blankSandbox('Skirmish in the Void'), phase: 'combat', opponent: 'computer' };
      const me = picker(myDeck), foe = picker(foeDeck);
      ZONE_AND_STRUCT(sb, me, 0, 'S1'); ZONE_AND_STRUCT(sb, foe, 1, 'N1');
      for (const x of [17, 19, 21]) { placeUnit(sb, x, 21, 0, me('Identity', { strong: true })); placeUnit(sb, x, 17, 1, foe('Identity', { strong: true })); }
      sb.hands = [[me('Action'), me('Equipment')], [foe('Action'), foe('Equipment')]];
      return sb;
    } },
];
export const templateById = (id) => SANDBOX_TEMPLATES.find((t) => t.id === id) || null;

// ---------------------------------------------------------------------------
// The Ability Laboratory: a small board around one card, with an optional opposing card.
// ---------------------------------------------------------------------------
export function labSandbox(cardId, { foeCard = null, myDeck = [], foeDeck = [] } = {}) {
  const d = getCard(cardId);
  if (!d || d.token) throw new Error('Choose a released card.');
  const me = picker(myDeck), foe = picker(foeDeck);
  const sb = { ...blankSandbox(`Laboratory: ${d.name}`), phase: 'combat', fill: 'none' };
  ZONE_AND_STRUCT(sb, me, 0, 'S1');
  ZONE_AND_STRUCT(sb, foe, 1, 'N1');
  const MY = { x: 19, y: 21 }, FOE = { x: 19, y: 18 };
  const helper = () => placeUnit(sb, MY.x, MY.y, 0, me('Identity', { strong: true }));
  switch (d.type) {
    case 'Identity': placeUnit(sb, MY.x, MY.y, 0, d.id); break;
    case 'Action': case 'Event': helper(); sb.hands[0].push(d.id); break;
    case 'Equipment': case 'Consumable': helper(); sb.hands[0].push(d.id); sb.phase = 'equip'; break;
    case 'Zone': helper(); sb.hands[0].push(d.id); sb.phase = 'zone'; break;
    case 'Structure': helper(); placeZone(sb, 'S2', 0, me('Zone')); sb.hands[0].push(d.id); sb.phase = 'build'; break;
    default: break;
  }
  const f = foeCard ? getCard(foeCard) : null;
  if (f && f.type === 'Identity') placeUnit(sb, FOE.x, FOE.y, 1, f.id);
  else placeUnit(sb, FOE.x, FOE.y, 1, foe('Identity', { strong: true }));
  if (f && f.type === 'Structure') { const st = sb.structs.find((s) => s.owner === 1); if (st) st.card = f.id; }
  if (f && f.type === 'Zone') { const z = sb.zones.find((q) => q.owner === 1); if (z) z.card = f.id; }
  if (f && (f.type === 'Equipment' || f.type === 'Consumable')) placeAttach(sb, FOE.x, FOE.y, f.id);
  if (f && (f.type === 'Action' || f.type === 'Event')) { sb.hands[1].push(f.id); sb.opponent = 'computer'; }
  if (f) sb.name = `Laboratory: ${d.name} against ${f.name}`;
  return sb;
}
