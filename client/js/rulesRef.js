// The rules reference (GDD 17.18 Reference / 19): the game reads docs/RULES.md, the
// same document published with the code, so the in-game reference always matches the
// rules version of this build. A compact summary stays available if it cannot load.
import * as C from '../../shared/constants.js';
import { sections, render } from './markdown.js';

// Context links from the battlefield to the rule that governs it (by section number).
export const CONTEXT = {
  goal: { n: 1, label: 'Goal', icon: '🎯' },
  board: { n: 2, label: 'Battlefield & Void', icon: '🗺️' },
  turn: { n: 6, label: 'Turn', icon: '🔁' },
  capture: { n: 7, label: 'Ruins & capture', icon: '🚩' },
  housing: { n: 8, label: 'Structures & Housing', icon: '🏠' },
  movement: { n: 9, label: 'Movement', icon: '🦶' },
  combat: { n: 10, label: 'Combat', icon: '⚔️' },
  attachments: { n: 11, label: 'Equipment', icon: '🛡️' },
  cards: { n: 12, label: 'Actions & Events', icon: '✨' },
  responses: { n: 13, label: 'Responses', icon: '⚡' },
  modifiers: { n: 14, label: 'Modifiers', icon: '📈' },
  elimination: { n: 15, label: 'Elimination', icon: '🏁' },
  timers: { n: 17, label: 'Timers', icon: '⏱' },
  statuses: { n: 18, label: 'Statuses', icon: '🏷️' },
};

// The essentials, shown first and used whenever the full document is unavailable.
export const QUICK = [
  ['Turn', 'Draw to seven → Main → End. In the Main Phase, claim, build (one Structure a turn), summon, equip, move, attack and play cards in any legal order.'],
  ['Territory', 'A Zone claims a Lane (your Home Lanes need no presence during your first two turns). Build one Structure per Lane you control; Structures house Identities, and Identities are summoned onto tiles in a Lane with your Structure that has free Housing.'],
  ['Activation', 'Each Identity activates once per turn: move up to its AP (diagonals count as one), then attack within its RP for 2 MP or use abilities. Attacking ends movement.'],
  ['Combat', 'A basic attack deals the attacker’s SP. An Identity can only be attacked from the same Plane: the same Lane, or both in the Void. The defender may retaliate for 2 MP; both deal damage at the same time. BP damage persists; MP refreshes at the start of your turn.'],
  ['Events', 'Five Event Classes. Objects are terrain on the battlefield; Space-Time Events move things and reorder decks; a Phenomenon changes a rule for everyone for the rest of the match; Revelations reveal hidden cards; Threats place Threat Signs in the Void, and two retrieved Signs summon a Threat that never leaves the Void.'],
  ['Responses', 'Declaring an attack, ability or card opens a response window. Each player in turn may respond (response Actions, Consumables, response abilities) or pass; the newest effect resolves first.'],
  ['Ruins', 'Destroy an enemy Structure to leave Ruins. Keep an Identity on or beside them (same Lane) through the defender’s next full turn: as your next turn starts, before you draw, their Zone is discarded and the Lane becomes unclaimed. Claim it with a Zone card. Defenders clear the Ruins and rebuild on the same site in their Main Phase.'],
  ['The Void', 'The 15 × 15 centre is neutral and its own Plane: Identities may cross it, but Zones and Structures can never be placed there. Objects and Threat Signs can.'],
  ['Elimination', 'A player with no Identities and no Structures is eliminated (after the opening protection of two turns).'],
];

let cache = null;
let pending = null;
export function loadRules() {
  if (cache) return Promise.resolve(cache);
  if (pending) return pending;
  pending = fetch(new URL('../../docs/RULES.md', import.meta.url), { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(`The rules document could not be loaded (${r.status}).`); return r.text(); })
    .then((md) => {
      const doc = sections(md);
      const version = (/Rules version (\d+(?:\.\d+)*)/.exec(md) || [])[1] || null;
      cache = { title: doc.title, version, matches: version === C.RULES_VERSION, preamble: render(doc.preamble), list: doc.list.map((s) => ({ ...s, html: render(s.md), text: s.md.toLowerCase() })) };
      return cache;
    })
    .finally(() => { pending = null; });
  return pending;
}
export const loadedRules = () => cache;
export const sectionFor = (ctx) => (cache && CONTEXT[ctx] ? cache.list.find((s) => s.n === CONTEXT[ctx].n) : null);
// Sections whose title or text contains every word of the query.
export function searchRules(q) {
  if (!cache) return [];
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return cache.list;
  return cache.list.filter((s) => words.every((w) => s.text.includes(w) || s.title.toLowerCase().includes(w)));
}
