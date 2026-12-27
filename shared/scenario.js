// Scenarios (GDD 6 Practice / 19.7 lessons): a match state built from a short description of
// who sits where, their hands, and the Zones, Structures and Identities already on the
// battlefield. Everything is placed through the engine's own records, so every rule applies
// from the first action exactly as in an ordinary match. Used by the standalone lessons and
// the Practice scenario tools; never by matches that count for anything.
import { createMatch, Game } from './engine.js';
import * as C from './constants.js';
import { getCard, findCard, findTraining } from './cards/index.js';
import { laneRect } from './board.js';

// A card id from an id or an exact card name. Scripted content (trials, lessons, scenarios) was
// written for the training cast, so a name the training cast shares with a set card means it.
export function cardId(x) {
  if (getCard(x)) return x;
  const c = findTraining(x) || findCard(x);
  if (!c) throw new Error('Unknown card ' + x);
  return c.id;
}

// A tile in a Lane, counted from the owner's point of view: across 0..4 from the seat's own
// left, depth 0 at the Void edge .. 11 at the back. A negative depth steps out into the Void.
export function laneTile(laneId, across = 2, depth = 0) {
  const side = laneId[0], r = laneRect(side, +laneId.slice(1));
  switch (side) {
    case 'S': return { x: r.x0 + across, y: r.y0 + depth };
    case 'N': return { x: r.x1 - across, y: r.y1 - depth };
    case 'W': return { x: r.x1 - depth, y: r.y0 + across };
    case 'E': return { x: r.x0 + depth, y: r.y1 - across };
    default: throw new Error('Unknown lane ' + laneId);
  }
}
const at = (o, dAcross, dDepth) => (o.tile ? o.tile : laneTile(o.lane, o.across ?? dAcross, o.depth ?? dDepth));

/*
 desc = {
   format: '1v1', seed, first: 0, phase?: 'zone'|'build'|'summon'|'equip'|'combat',
   players: [{ name, avatar?, title?, ai?, hand: [card], draws?: [card], deck?: [card] }],
   zones:   [{ lane: 'S1', owner, card, fresh? }],                 // fresh: placed this turn
   structs: [{ lane, owner, card, across?, depth?, tile?, dmg? }],
   units:   [{ owner, card, lane?, across?, depth?, tile?, dmg?, mpSpent?, eq?, cons? }],
   turnsPlayed?: n,   // a match already under way: every seat has played n turns, so the
                      // opening exceptions (Home Lane claims, opening protection) are over
   rules?: { custom } // Custom Game rule variants the scenario is played under
   limitedDeck?: true // the listed cards are all there is: discard piles are not reshuffled
 }
 Seats are fixed: players[i] sits on the format's i-th side (1v1: South, North).
 A hand lists exactly the cards held; draws are the next cards drawn, in order.
 A player with anything on the battlefield counts as established.
*/
export function buildScenario(desc) {
  const format = desc.format || '1v1';
  if (!C.FORMATS[format]) throw new Error('Unknown format ' + format);
  const seats = desc.players.map((P) => {
    const hand = (P.hand || []).map(cardId);
    const draws = (P.draws || []).map(cardId);
    return { P, hand, draws, deck: [...hand, ...draws, ...(P.deck || []).map(cardId)] };
  });
  const s = createMatch({
    seed: desc.seed || 1, format,
    players: seats.map(({ P, deck }) => ({ name: P.name, deck, ai: P.ai || null, avatar: P.avatar || null, title: P.title || null })),
    rules: { fixedSeats: true, firstSlot: desc.first || 0, noShuffle: true, opening: Object.fromEntries(seats.map((x, i) => [i, [...x.hand, ...x.draws]])), ...(desc.rules && desc.rules.custom ? { custom: desc.rules.custom } : {}), ...(desc.limitedDeck ? { limitedDeck: true } : {}) },
  });
  const g = new Game(s);
  // Hands hold exactly the listed cards; anything drawn beyond them goes back on top, in order.
  seats.forEach(({ hand }, i) => {
    const P = s.players[i];
    const extra = P.hand.splice(hand.length);
    for (const iid of extra.reverse()) { P.deck.push(iid); g.setZone(iid, 'deck'); }
  });
  for (const z of desc.zones || []) {
    const lane = s.lanes[z.lane];
    if (!lane) throw new Error('Unknown lane ' + z.lane);
    const iid = g.newInst(cardId(z.card), z.owner, 'field');
    lane.zone = { iid, cardId: s.inst[iid].cardId, owner: z.owner, placedTurn: z.fresh ? s.turn : 0, buildOpp: !z.fresh };
  }
  for (const b of desc.structs || []) {
    const t = at(b, 2, 7);
    const laneId = g.laneAt(t.x, t.y);
    if (!laneId || !s.lanes[laneId].zone || s.lanes[laneId].zone.owner !== b.owner) throw new Error(`A Structure needs its owner's Zone (${b.card})`);
    const iid = g.newInst(cardId(b.card), b.owner, 'field');
    s.structs[iid] = { kind: 'struct', iid, cardId: s.inst[iid].cardId, owner: b.owner, x: t.x, y: t.y, lane: laneId, dmg: b.dmg || 0, mods: [], builtSeq: ++s.seq, builtTurn: 0 };
    s.lanes[laneId].struct = iid;
    s.lanes[laneId].everStruct = true;
    s.lanes[laneId].site = { x: t.x, y: t.y };
    s.players[b.owner].established = true;
  }
  for (const u of desc.units || []) {
    const t = at(u, 2, 3);
    if (!g.topo.onBoard(t.x, t.y) || g.occupied(t.x, t.y)) throw new Error(`No room for ${u.card} at ${t.x},${t.y}`);
    const iid = g.newInst(cardId(u.card), u.owner, 'field');
    const x = g.makeUnit(iid, u.owner, t.x, t.y, { dmg: u.dmg || 0, mpSpent: u.mpSpent || 0, summonedTurn: 0 });
    if (u.eq) x.eq = g.newInst(cardId(u.eq), u.owner, 'attached');
    if (u.cons) x.cons = g.newInst(cardId(u.cons), u.owner, 'attached');
  }
  g.rehouse();
  const n = desc.turnsPlayed || 0;
  for (const P of s.players) {
    P.turnsStarted += n;
    P.turnsCompleted += n;
    if (g.unitsOf(P.idx).length || g.structsOf(P.idx).length || Object.values(s.lanes).some((l) => l.zone && l.zone.owner === P.idx)) P.established = true;
  }
  if (desc.phase && desc.phase !== s.phase) g.setPhase(desc.phase);
  s.log = [];
  g.log(desc.intro || 'The scenario is set.', 'turn');
  g.dirty();
  g.takeEvents();
  return s;
}

// Instance ids of a scenario's named pieces, found by card on the battlefield. A spec is
// [owner, card name, n?]: owner 'me' or 'foe' (the first other seat), n picks the n-th copy.
const byIid = (a, b) => +a.iid.slice(1) - +b.iid.slice(1);
export function pieceIds(V, me, names) {
  const out = {};
  for (const [key, spec] of Object.entries(names || {})) {
    const [owner, name, nth = 0] = spec;
    const cid = cardId(name);
    const p = owner === 'me' ? me : V.s.players.find((P) => P.idx !== me).idx;
    const us = V.unitsOf(p).filter((x) => x.cardId === cid).sort(byIid);
    const ss = V.structsOf(p).filter((x) => x.cardId === cid).sort(byIid);
    const hit = us[nth] || ss[nth];
    out[key] = hit ? hit.iid : null;
  }
  return out;
}
