// Event Classes (official TCG rules, Section 3.14): battlefield Objects, Threat Signs, Phenomena,
// Revelations and Void-bound Threat Identities. The engine calls these helpers; the cards
// (shared/cards/events.js) describe each Event's footprint, effects and duration.
//
// Object: persistent physical terrain on one or more connected tiles anywhere on the battlefield,
// including the Void. One entity whatever its size. It may block movement, or allow entry and grant
// effects. It cannot overlap a Structure or another Object, or stand within one tile of either
// (diagonals included), checked for every tile of the footprint whoever owns them. Rulings this game
// applies where the rules leave a question open: footprints are placed as printed (no rotation);
// an Object cannot be placed on an Identity, on Ruins or on a Structure site, nor within one tile
// of Ruins; it is not targetable and is not destroyed by damage, only by a card that removes it.
//
// Threat Sign: a marker a Threat buildup Event places on an empty tile in the Void. An Identity of
// the Sign's owner that enters its tile retrieves it; an enemy Identity entering it scatters it.
// The Threat Event spends retrieved Signs to summon its Threat Identity, which can never leave the
// Void.

import { cheb } from './board.js';

export const SHAPES = {
  single: [[0, 0]],
  line2: [[0, 0], [1, 0]],
  line3: [[0, 0], [1, 0], [2, 0]],
  L3: [[0, 0], [1, 0], [0, 1]],
};
export const shapeOf = (s) => (Array.isArray(s) ? s : SHAPES[s] || SHAPES.single);
export const tilesOf = (o) => shapeOf(o.shape).map(([dx, dy]) => ({ x: o.x + dx, y: o.y + dy }));

export function objects(E) { return E.s.objects || (E.s.objects = []); }
export function objectAt(E, x, y) { return objects(E).find((o) => tilesOf(o).some((t) => t.x === x && t.y === y)) || null; }
export function blockingAt(E, x, y) { const o = objectAt(E, x, y); return !!(o && o.block); }

// Why an Object of this shape cannot stand with its anchor at `at`, or null when it can.
export function placementProblem(E, shape, at) {
  if (!at || at.x == null) return 'Choose a tile.';
  const tiles = shapeOf(shape).map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }));
  // gathered once per call, not once per tile (the AI asks this for many tiles)
  const sites = Object.values(E.s.lanes).filter((l) => l.site);
  const objs = objects(E), solid = [], signs = [];
  for (const o of objs) { if (o.kind === 'sign') signs.push(o); else for (const u of tilesOf(o)) solid.push(u); }
  const structs = E.allStructs();
  for (const t of tiles) {
    if (!E.topo.onBoard(t.x, t.y)) return 'Part of the Object would be off the battlefield.';
    if (E.occupied(t.x, t.y)) return 'Every tile of the Object must be empty.';
    if (sites.some((l) => l.site.x === t.x && l.site.y === t.y)) return 'An Object cannot cover a Structure site.';
    if (solid.some((u) => cheb(u, t) <= 1)) return 'An Object cannot stand on or next to another Object.';
    if (structs.some((st) => cheb(st, t) <= 1)) return 'An Object cannot stand on or next to a Structure.';
    if (sites.some((l) => l.ruins && cheb(l.site, t) <= 1)) return 'An Object cannot stand on or next to Ruins.';
    if (signs.some((o) => o.x === t.x && o.y === t.y)) return 'A Threat Sign already marks that tile.';
  }
  return null;
}

export function place(E, p, cardId, iid, at, spec) {
  const o = { id: 'ob' + ++E.s.seq, kind: spec.kind || 'object', iid, cardId, owner: p, x: at.x, y: at.y, shape: spec.shape || 'single', block: !!spec.block, consumed: !!spec.consumed, since: E.s.turn };
  objects(E).push(o);
  E.dirty();
  E.emit({ t: 'object', id: o.id, cardId, p, x: o.x, y: o.y, kind: o.kind });
  return o;
}
export function remove(E, o, why = 'removed') {
  const list = objects(E);
  const i = list.indexOf(o);
  if (i < 0) return;
  list.splice(i, 1);
  if (o.iid != null && o.kind !== 'sign') E.toDiscard(o.iid);
  E.dirty();
  E.emit({ t: 'objectGone', id: o.id, cardId: o.cardId, why });
}

// An Identity entered these tiles (a move, a free step, a relocation or a forced move).
export function entered(E, u, tiles) {
  if (!u || !tiles || !tiles.length || !E.s.objects || !E.s.objects.length) return;
  const seen = new Set();
  for (const t of tiles) {
    const o = objectAt(E, t.x, t.y);
    if (!o || seen.has(o.id)) continue;
    seen.add(o.id);
    if (o.kind === 'sign') {
      if (o.owner === u.owner) {
        E.s.players[u.owner].signs = (E.s.players[u.owner].signs || 0) + 1;
        E.log(`${E.cname(u)} retrieves a Threat Sign (${E.s.players[u.owner].signs} retrieved).`, 'event', { hl: 'event', p: u.owner });
        remove(E, o, 'retrieved');
      } else if (E.foes(o.owner, u.owner)) {
        E.log(`${E.cname(u)} scatters a Threat Sign of ${E.pname(o.owner)}.`, 'event');
        remove(E, o, 'scattered');
      }
      continue;
    }
    const d = E.def(o.cardId);
    const enter = d.play && d.play.object && d.play.object.enter;
    if (!enter || !enter.length) continue;
    E.log(`${E.cname(u)} enters ${d.name}.`, 'event', { hl: 'event' });
    E.runObjectOps(o, u, enter);
    if (o.consumed) { E.log(`${d.name} is used up.`, 'event'); remove(E, o, 'consumed'); }
  }
}

// Threat Identities stay in the Void: movement, displacement and relocation never take them out.
export function voidBound(E, u) { return !!(u && u.kind === 'unit' && E.def(u.cardId).voidBound); }

// Hands revealed by a Revelation: P.revealed = [{ to, expire }].
export function revealedTo(P, viewer) { return !!(P.revealed && P.revealed.some((r) => r.to === viewer)); }
