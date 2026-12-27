// The card table around the battlefield (presentation only): where each player's deck, discard
// pile, Zone cards, Structure cards and active Event cards lie, in board-tile units, and the
// small irregularities that make a pile look handled rather than printed.
//
// Each seat owns the empty corner on its right-hand side (the corners outside the plus-shaped
// board are never playable). A seat-local frame (u to the seat's right, v toward the seat's back,
// origin where its arm meets the corner at the Void's edge) keeps every seat's table identical and
// facing its owner.
import * as C from './constants.js';
import { laneRect } from './board.js';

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

// The mat in seat-local units at scale 1 (card top-left corners), laid out like a player's side of
// a real table. Top row, level with the Void: one column per Plane, left to right as the seat sees
// its lanes, the Zone card with its Structure cards cascading over it so every title stays visible;
// active Event cards cascade in a column beside them. Bottom row, nearest the player: deck, then
// discard pile.
const GAP = 0.55, COL = CARD_W + GAP, TOP = 0.3, CASCADE = 0.72, MAX_CASCADE = 4;
const BOTTOM = TOP + CARD_H + CASCADE * (MAX_CASCADE - 1) + 0.9; // clear of the fullest cascade
export const MAT_W = 0.3 + 4 * COL - GAP + 0.3, MAT_H = BOTTOM + CARD_H + 0.3;
export const SLOTS = {
  deck: { u: 0.3, v: BOTTOM },
  discard: { u: 0.3 + COL, v: BOTTOM },
  events: { u: 0.3 + 3 * COL, v: TOP, step: 0.9, max: MAX_CASCADE },
  lanes: [0, 1, 2].map((i) => ({ zone: { u: 0.3 + i * COL, v: TOP }, struct: { u: 0.3 + i * COL, v: TOP, step: CASCADE, max: MAX_CASCADE - 1 } })),
};
// How large the mat is drawn. With all four arms each seat has only its 12 x 12 corner; 1v1 leaves
// the whole side of the board free, so its cards are drawn larger and readable at a glance.
export const tableScale = (sides) => (sides && sides.length >= 4 ? 1 : 1.5);
// Where the mat starts along v: at the Void's edge in the corner, or, at a larger scale, raised
// beside the Void so it ends level with the board's back edge instead of running past it.
const vStart = (k) => (k > 1 ? CORNER - MAT_H * k : 0);
// The mat is laid out upright for whoever is watching (`view`, a seat; the owner's own seat by
// default): it keeps its owner's region, but its rows and columns follow the viewer's screen, so no
// card on the table is read sideways or upside down.
function placement(side, k, view) {
  const R = tableRect(side, k), f = FRAMES[view];
  const o = { x: f.u.x + f.v.x > 0 ? R.x0 : R.x1, y: f.u.y + f.v.y > 0 ? R.y0 : R.y1 };
  return (u, v) => ({ x: o.x + f.u.x * u + f.v.x * v, y: o.y + f.u.y * u + f.v.y * v });
}
// Which column a lane's Zone card takes: the lanes' own order across the viewer's screen (top to
// bottom counts as left to right for a seat whose lanes run down the side).
export function laneColumn(side, lane, view = side) {
  const f = FRAMES[view];
  const key = (i) => { const r = laneRect(side, i), cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2; return cx * f.u.x + cy * f.u.y + 0.01 * (cx * f.v.x + cy * f.v.y); };
  const mine = key(lane);
  return [0, 1, 2].filter((i) => key(i) < mine).length;
}
// The centre of a slot in world tiles, with its rotation. `i` cascades Event and Structure cards.
export function slotPos(side, kind, i = 0, lane = 0, k = 1, view = side) {
  let s;
  const col = kind === 'zone' || kind === 'struct' ? laneColumn(side, lane, view) : 0;
  if (kind === 'deck' || kind === 'discard') s = SLOTS[kind];
  else if (kind === 'event') { const e = SLOTS.events; s = { u: e.u, v: e.v + Math.min(i, e.max - 1) * e.step }; }
  else if (kind === 'zone') s = SLOTS.lanes[col].zone;
  else if (kind === 'struct') { const t = SLOTS.lanes[col].struct; s = { u: t.u, v: t.v + Math.min(i + 1, t.max) * t.step }; }
  else throw new Error('Unknown slot ' + kind);
  const c = placement(side, k, view)((s.u + CARD_W / 2) * k, (s.v + CARD_H / 2) * k);
  return { x: c.x, y: c.y, rot: angleOf(view) };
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
// At scale 1 it is the whole free corner, so the mat fits it upright from any seat.
export function tableRect(side, k = 1) {
  const a = toWorld(side, 0, vStart(k)), b = k > 1 ? toWorld(side, MAT_W * k, vStart(k) + MAT_H * k) : toWorld(side, CORNER, CORNER);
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
