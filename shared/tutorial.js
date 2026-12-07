// Introduction scenario data (GDD 19.5 / 19.6), shared so the server can host the same
// isolated scenario: the guide's profile and deck, and the curated opening hands.
import * as C from './constants.js';
import { getCard, allCards } from './cards/index.js';
import { buildDeck, deckSize } from './decks.js';

export const GUIDE = { name: 'Warden Hazel', avatar: '🦉', title: 'Introduction guide' };
export const GUIDE_AI = { skill: 0.16, persona: 'Generalist' };

// A legal, teachable seven-card opening drawn from the player's own deck, followed by a
// controlled draw order that keeps territory, housing and combatants coming (GDD 19.5).
export function curatedOpening(cards) {
  const left = { ...cards };
  const all = Object.keys(cards).map(getCard).filter(Boolean);
  const take = (c) => { if (!c || !left[c.id]) return null; left[c.id]--; return c.id; };
  const best = (type, score = () => 0, pred = () => true) => all.filter((c) => c.type === type && left[c.id] > 0 && pred(c)).sort((a, b) => score(b) - score(a))[0] || null;
  const idScore = (c) => (c.stats.ap || 0) * 2 + (c.stats.rp || 0) * 1.5 + (c.stats.bp || 0) / 600 + (c.stats.sp || 0) / 200 - C.RARITY_RANK[c.rarity] * 0.2;
  const out = [];
  const push = (id) => { if (id) out.push(id); };
  push(take(best('Zone')));
  push(take(best('Structure', (c) => c.housing || 0, (c) => (c.housing || 0) > 0)));
  push(take(best('Identity', idScore)));
  push(take(best('Identity', idScore)));
  push(take(best('Equipment', (c) => (c.attachTo ? -1 : 1))));
  push(take(best('Action', (c) => (c.play && c.play.timing && c.play.timing !== 'main' ? 2 : 0))));
  push(take(best('Consumable') || best('Event')));
  // fill a short opening with whatever is left, preferring Identities
  while (out.length < C.HAND_SIZE) { const c = best('Identity', idScore) || best('Action') || best('Event') || best('Consumable') || best('Equipment'); if (!take(c)) break; out.push(c.id); }
  // next draws
  push(take(best('Zone')));
  push(take(best('Structure', (c) => c.housing || 0, (c) => (c.housing || 0) > 0)));
  push(take(best('Identity', idScore)));
  push(take(best('Event')));
  push(take(best('Identity', idScore)));
  return out;
}

// The guide's deck: a beginner-level deck that carries released cards this account has
// never encountered, placed early so the guide actually reveals them (GDD 19.6). If every
// eligible card is already discovered, nothing is fabricated: the results say so.
export function guideDeck(A, mine, rand) {
  const cards = buildDeck(rand, { personality: 'Generalist', skill: GUIDE_AI.skill });
  const unseen = (c) => !c.token && !A.collection[c.id] && !A.discoveries[c.id] && !mine[c.id];
  const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (type, n, pred = () => true) => {
    const pool = allCards().filter((c) => c.type === type && pred(c) && C.RARITY_RANK[c.rarity] <= C.RARITY_RANK.Silver);
    const fresh = shuffle(pool.filter(unseen)).sort((a, b) => C.RARITY_RANK[a.rarity] - C.RARITY_RANK[b.rarity]);
    const out = fresh.slice(0, n);
    if (out.length < n) out.push(...shuffle(pool.filter((c) => !out.includes(c))).slice(0, n - out.length)); // keeps the guide functional
    return out;
  };
  const zone = pick('Zone', 1);
  const struct = pick('Structure', 1, (c) => (c.housing || 0) >= 2);
  const ids = pick('Identity', 3, (c) => (c.stats.ap || 0) >= 2);
  const equip = pick('Equipment', 1, (c) => !c.attachTo);
  const action = pick('Action', 1, (c) => c.play && c.play.timing && c.play.timing !== 'main');
  const event = pick('Event', 1);
  const cons = pick('Consumable', 1);
  const opening = [zone[0], struct[0], ids[0], ids[1], equip[0], action[0], ids[2], event[0], cons[0]].filter(Boolean);
  // put each into the deck, trading out a card of the same type to keep the size
  const openIds = opening.map((c) => c.id);
  for (const c of opening) {
    if (cards[c.id]) continue;
    const victims = Object.keys(cards).filter((id) => getCard(id).type === c.type && !openIds.includes(id));
    const v = victims[Math.floor(rand() * victims.length)];
    if (v) { if (--cards[v] <= 0) delete cards[v]; }
    cards[c.id] = 1;
  }
  while (deckSize(cards) < C.DECK_MIN) { const id = ids[0].id; cards[id] = (cards[id] || 0) + 1; }
  return { cards, opening: openIds, witnesses: opening.filter(unseen).map((c) => c.id) };
}
