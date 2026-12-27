// The card table around the battlefield (presentation only): where each player's deck, discard
// pile, Zone cards, Structure cards and active Event cards lie, in board-tile units, and the
// small irregularities that make a pile look handled rather than printed.
//
// Each seat owns the empty corner on its right-hand side (the corners outside the plus-shaped
// board are never playable). A seat-local frame (u to the seat's right, v toward the seat's back,
// origin where its arm meets the corner at the Void's edge) keeps every seat's table identical and
// facing its owner.
import * as C from './constants.js';

export const CARD_W = 2.4, CARD_H = 3.3; // tiles; close to the printed 63 x 88 mm ratio
export const CORNER = 12; // the free corner is 12 x 12 tiles

// u, v basis vectors and origin per seat: always a proper rotation (cards are never mirrored).
export const FRAMES = {
  S: { o: { x: 27, y: 27 }, u: { x: 1, y: 0 }, v: { x: 0, y: 1 } },
  N: { o: { x: 12, y: 12 }, u: { x: -1, y: 0 }, v: { x: 0, y: -1 } },
  E: { o: { x: 27, y: 12 }, u: { x: 0, y: -1 }, v: { x: 1, y: 0 } },
  W: { o: { x: 12, y: 27 }, u: { x: 0, y: 1 }, v: { x: -1, y: 0 } },
};
// Angle of a seat's u axis (the rotation its cards are drawn with).
export const angleOf = (side) => { const f = FRAMES[side]; return Math.atan2(f.u.y, f.u.x); };
export function toWorld(side, u, v) {
  const f = FRAMES[side];
  return { x: f.o.x + f.u.x * u + f.v.x * v, y: f.o.y + f.u.y * u + f.v.y * v };
}

// Slots in seat-local units (the card's top-left corner). Row A, nearest the Void: deck,
// discard pile, then active Event cards fanned. Row B: one column per Plane, left to right as
// the seat sees its lanes, Zone card in front and its Structure cards tucked beside it.
const ROW_A = 0.5, ROW_B = 4.5;
export const SLOTS = {
  deck: { u: 0.6, v: ROW_A },
  discard: { u: 3.6, v: ROW_A },
  events: { u: 6.9, v: ROW_A, step: 1.15, max: 4 },
  lanes: [0, 1, 2].map((i) => ({ zone: { u: 0.4 + i * 3.9, v: ROW_B }, struct: { u: 0.4 + i * 3.9 + 1.35, v: ROW_B + 0.9, step: 0.5 } })),
};
// The centre of a slot in world tiles, with its rotation. `i` fans Event and Structure cards.
export function slotPos(side, kind, i = 0, lane = 0) {
  let s;
  if (kind === 'deck' || kind === 'discard') s = SLOTS[kind];
  else if (kind === 'event') { const e = SLOTS.events; s = { u: e.u + Math.min(i, e.max - 1) * e.step, v: e.v }; }
  else if (kind === 'zone') s = SLOTS.lanes[lane].zone;
  else if (kind === 'struct') { const t = SLOTS.lanes[lane].struct; s = { u: t.u + i * t.step, v: t.v + i * t.step * 0.6 }; }
  else throw new Error('Unknown slot ' + kind);
  const c = toWorld(side, s.u + CARD_W / 2, s.v + CARD_H / 2);
  return { x: c.x, y: c.y, rot: angleOf(side) };
}
// Where a seat's cards leave the table toward its owner's hand: behind its arm's centre.
export function handEdge(side) {
  const c = { S: { x: 19.5, y: 40.5 }, N: { x: 19.5, y: -1.5 }, E: { x: 40.5, y: 19.5 }, W: { x: -1.5, y: 19.5 } }[side];
  return { ...c, rot: angleOf(side) };
}
// The response staging row beside The Void: revealed responses gather along its upper rim, in
// the order they were revealed, centred and never wider than the Void.
export function stagingPos(i, n) {
  const span = C.VOID_HI - C.VOID_LO + 1, step = Math.min(CARD_W + 0.4, (span - CARD_W - 1) / Math.max(1, n - 1));
  const x0 = (C.VOID_LO + C.VOID_HI + 1) / 2 - ((n - 1) * step) / 2;
  return { x: x0 + i * step, y: C.VOID_LO + CARD_H / 2 + 0.8, rot: 0 };
}
// A world rectangle covering a seat's table (decorations avoid it; the camera may pan to it).
export function tableRect(side) {
  const a = toWorld(side, 0, 0), b = toWorld(side, CORNER, ROW_B + CARD_H + 1.6);
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

// How many layers a pile of n cards shows: one card is one sheet, a full deck a short block.
export const pileLayers = (n) => (n <= 0 ? 0 : Math.min(14, 1 + Math.ceil(Math.sqrt(n) * 1.6)));
// A pile's depth in tiles (the block a deck makes from the side).
export const pileDepth = (n) => Math.min(0.55, n * 0.012);
// Seeded unevenness for a card that has settled on a pile: discards land loosely, decks squarely.
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function settle(key, loose = true) {
  const h = hash(String(key));
  const r = (k) => (((h >>> k) & 1023) / 1023) * 2 - 1;
  const m = loose ? 1 : 0.18;
  return { dx: r(0) * 0.16 * m, dy: r(10) * 0.12 * m, rot: r(20) * 0.11 * m };
}
// The landing sound's variation for a card arriving on a pile: a heavier thud on a bigger pile.
export function landing(n, key) {
  const h = hash(String(key));
  return { gain: 0.75 + Math.min(0.35, n / 80) + ((h & 15) / 15) * 0.1, pitch: 0.92 + ((h >>> 4) & 15) / 100 };
}

// The difference between two public views, as card movements the table should show. Each
// movement names a card instance, where it came from and where it goes; the battlefield decides
// when each plays. Only what both views disclose is used.
export function transfers(prev, next) {
  const out = [];
  if (!prev || !next) return out;
  const P0 = prev.players || [], P1 = next.players || [];
  const where = new Map(); // iid -> origin in the previous view
  for (const l of Object.values(prev.lanes || {})) if (l.zone) where.set(l.zone.iid, { kind: 'zone', lane: l.id, p: l.zone.owner });
  for (const st of Object.values(prev.structs || {})) where.set(st.iid, { kind: 'struct', lane: st.lane, p: st.owner, at: { x: st.x, y: st.y } });
  for (const u of Object.values(prev.units || {})) {
    where.set(u.iid, { kind: 'unit', p: u.owner, at: { x: u.x, y: u.y } });
    // Attached Equipment and Consumables leave from their bearer.
    for (const a of [u.eq, u.cons]) { const iid = a && typeof a === 'object' ? a.iid : a; if (iid != null) where.set(iid, { kind: 'bearer', p: u.owner, unit: u.iid, at: { x: u.x, y: u.y } }); }
  }
  (prev.events || []).forEach((ev) => where.set(ev.iid, { kind: 'event', p: ev.owner }));
  (prev.stack || []).forEach((it) => { if (it.kind === 'card' && it.card != null) where.set(it.card, { kind: 'stack', p: it.p, item: it.id }); });
  P0.forEach((P, i) => (P.hand || []).forEach((iid) => { if (iid != null && !where.has(iid)) where.set(iid, { kind: 'hand', p: i }); }));
  const cardOf = (iid) => (next.inst && next.inst[iid] && next.inst[iid].cardId) || (prev.inst && prev.inst[iid] && prev.inst[iid].cardId) || null;
  // Into discard piles.
  P1.forEach((P, i) => {
    const before = new Set((P0[i] && P0[i].discard) || []);
    for (const iid of P.discard || []) if (!before.has(iid)) out.push({ iid, cardId: cardOf(iid), p: i, to: 'discard', from: where.get(iid) || { kind: 'hand', p: i } });
  });
  // Onto the table: Zones, Structures and Event cards newly in place.
  for (const l of Object.values(next.lanes || {})) {
    const z = l.zone, z0 = prev.lanes && prev.lanes[l.id] && prev.lanes[l.id].zone;
    if (z && (!z0 || z0.iid !== z.iid)) out.push({ iid: z.iid, cardId: z.cardId, p: z.owner, to: 'zone', lane: l.id, from: where.get(z.iid) || { kind: 'hand', p: z.owner } });
  }
  for (const st of Object.values(next.structs || {})) if (!(prev.structs || {})[st.iid]) out.push({ iid: st.iid, cardId: st.cardId, p: st.owner, to: 'struct', lane: st.lane, at: { x: st.x, y: st.y }, from: where.get(st.iid) || { kind: 'hand', p: st.owner } });
  const had = new Set((prev.events || []).map((ev) => ev.iid));
  for (const ev of next.events || []) if (!had.has(ev.iid)) out.push({ iid: ev.iid, cardId: ev.cardId, p: ev.owner, to: 'event', from: where.get(ev.iid) || { kind: 'hand', p: ev.owner } });
  // Draws: how many cards left each deck (the cards themselves stay private).
  P1.forEach((P, i) => {
    const d0 = ((P0[i] && P0[i].deck) || []).length, d1 = (P.deck || []).length;
    const reshuffled = d1 > d0;
    const drawn = reshuffled ? Math.max(0, ((P0[i] && P0[i].discard) || []).length + d0 - d1) : d0 - d1;
    if (reshuffled) out.push({ p: i, to: 'reshuffle', n: d1 });
    if (drawn > 0) out.push({ p: i, to: 'hand', n: drawn, from: { kind: 'deck', p: i } });
  });
  return out;
}
