// Exact draw probabilities for the opening-hand simulator (GDD 7.3.6): hypergeometric odds
// over the first n cards of a shuffled deck. Every figure here is exact for "cards seen";
// how many cards a player sees by a given turn depends on what they play and discard.
import * as C from './constants.js';
import { getCard } from './cards/index.js';
import { deckSize, deckTypeCounts, openingRisk } from './decks.js';

function logChoose(n, k) {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}
// A count of combinations: exact while it fits a whole number, close to it beyond.
export function choose(n, k) {
  if (k < 0 || k > n) return 0;
  const v = Math.exp(logChoose(n, Math.min(k, n - k)));
  return v < Number.MAX_SAFE_INTEGER ? Math.round(v) : v;
}

// P(at least one of K copies among n cards drawn from N).
export function pAny(N, K, n) {
  n = Math.min(n, N);
  if (K <= 0 || n <= 0) return 0;
  if (N - K < n) return 1;
  return 1 - Math.exp(logChoose(N - K, n) - logChoose(N, n));
}
// P(at least one card of each group) for disjoint groups of sizes Ks, n cards from N
// (inclusion–exclusion over the groups that are missing).
export function pEach(N, Ks, n) {
  n = Math.min(n, N);
  if (!Ks.length) return 1;
  if (Ks.some((k) => !(k > 0))) return 0;
  const base = logChoose(N, n);
  let total = 0;
  for (let mask = 0; mask < 1 << Ks.length; mask++) {
    let k = 0, bits = 0;
    for (let i = 0; i < Ks.length; i++) if (mask & (1 << i)) { k += Ks[i]; bits++; }
    if (N - k < n) continue;
    total += (bits % 2 ? -1 : 1) * Math.exp(logChoose(N - k, n) - base);
  }
  return Math.max(0, Math.min(1, total));
}
// P(at least m copies of K among n cards from N).
export function pAtLeast(N, K, n, m = 1) {
  n = Math.min(n, N);
  let p = 0;
  for (let j = m; j <= Math.min(K, n); j++) p += Math.exp(logChoose(K, j) + logChoose(N - K, n - j) - logChoose(N, n));
  return Math.max(0, Math.min(1, p));
}

// The columns of the odds table: the opening seven, then further cards seen.
export const SEEN = [C.HAND_SIZE, C.HAND_SIZE + 2, C.HAND_SIZE + 4, C.HAND_SIZE + 7, C.HAND_SIZE + 14];

// The standard rows for a deck: each territory step and the combinations that establish it.
export function oddsTable(deck, seen = SEEN) {
  const N = deckSize(deck), t = deckTypeCounts(deck);
  const rows = [
    { key: 'zone', label: 'A Zone', groups: [t.Zone] },
    { key: 'struct', label: 'A Structure', groups: [t.Structure] },
    { key: 'ident', label: 'An Identity', groups: [t.Identity] },
    { key: 'zs', label: 'A Zone and a Structure', groups: [t.Zone, t.Structure] },
    { key: 'zsi', label: 'A Zone, a Structure and an Identity', groups: [t.Zone, t.Structure, t.Identity] },
    { key: 'two-zones', label: 'Two or more Zones', atLeast: [t.Zone, 2] },
  ];
  return rows.map((r) => ({ ...r, p: seen.map((n) => (N < C.HAND_SIZE ? null : r.atLeast ? pAtLeast(N, r.atLeast[0], n, r.atLeast[1]) : pEach(N, r.groups, n))) }));
}
// Chosen combinations: at least one copy of each chosen card.
export function comboOdds(deck, ids, seen = SEEN) {
  const N = deckSize(deck);
  const Ks = [...new Set(ids)].map((id) => deck[id] || 0);
  return seen.map((n) => pEach(N, Ks, n));
}
// The infrastructure consistency note (18.26): non-blocking, shown when the risk is high.
export function infrastructureNote(deck) {
  const N = deckSize(deck);
  if (N < C.HAND_SIZE) return null;
  const risk = openingRisk(deck);
  return { risk, level: risk >= 0.3 ? 'high' : risk >= 0.15 ? 'some' : 'low' };
}
export const isCard = (id) => !!getCard(id);
