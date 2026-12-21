// Codex knowledge purchases (GDD 9.15, 9.23, 13.6.8): Bestiary entries are permanent account
// entitlements bought with Condensed Context, independent of card ownership. Encountering or
// acquiring a card never opens its Bestiary entry, and selling or recycling the card never closes
// it. Statistics, abilities and the rules stay free under the discovery policy; reading or buying
// knowledge never grants discovery, ownership or XP.
//
//   Bestiary entry (one per Identity)        20 Condensed Context
//   Faction or regional Bestiary bundle      15% off the unowned entries, rounded up
//
// Accounts from before knowledge was sold kept every Bestiary entry they could read then (any
// Identity they had obtained): those entries are granted once, at migration, and never charged.

import * as W from './wallet.js';
import { pay } from './progression.js';
import { allCards, getCard } from './cards/index.js';
import { regionOf } from './lore.js';

export const KNOWLEDGE_VERSION = 1;
export const ENTRY_PRICE = { context: 20 };
export const BUNDLE_DISCOUNT = 0.15;

export const bestiaryCards = () => allCards().filter((c) => c.type === 'Identity' && !c.token);
export const hasEntry = (card) => !!card && card.type === 'Identity' && !card.token;

export function ensureKnowledge(acct, now = Date.now()) {
  if (acct.knowledge && acct.knowledge.v) {
    acct.knowledge.bestiary = acct.knowledge.bestiary || [];
    acct.knowledge.receipts = acct.knowledge.receipts || [];
    return acct.knowledge;
  }
  // Grandfathering: what this account could already read stays readable.
  const kept = bestiaryCards().filter((c) => acct.collection && acct.collection[c.id]).map((c) => c.id);
  acct.knowledge = { v: KNOWLEDGE_VERSION, bestiary: kept, receipts: [], ...(kept.length ? { grandfathered: { at: now, n: kept.length } } : {}) };
  return acct.knowledge;
}
export const blankKnowledge = () => ({ v: KNOWLEDGE_VERSION, bestiary: [], receipts: [] });

export function ownsEntry(acct, id) {
  const K = acct && acct.knowledge;
  return !!(K && K.bestiary && K.bestiary.includes(id));
}

// A scope names what is being bought: one card ({ card }), a faction ({ faction }) or a region
// ({ region }). Bundles are offered only for a whole faction or region.
export function scopeCards(scope) {
  if (!scope) return [];
  if (scope.card) { const c = getCard(scope.card); return hasEntry(c) ? [c] : []; }
  if (scope.faction) return bestiaryCards().filter((c) => c.faction === scope.faction);
  if (scope.region) return bestiaryCards().filter((c) => regionOf(c) === scope.region);
  return [];
}
export function scopeName(scope) {
  if (!scope) return '';
  if (scope.card) { const c = getCard(scope.card); return c ? `${c.name}’s Bestiary entry` : ''; }
  if (scope.faction) return `the ${scope.faction} Bestiary`;
  if (scope.region) return `the ${scope.region} Bestiary`;
  return '';
}

// The exact scope, price and state of a purchase: what is bought (only entries not yet owned),
// the full and charged prices, and a reason when there is nothing to buy.
export function entryQuote(acct, scope) {
  ensureKnowledge(acct);
  const all = scopeCards(scope);
  const buy = all.filter((c) => !ownsEntry(acct, c.id)).map((c) => c.id);
  const per = ENTRY_PRICE.context;
  const bundle = !scope.card && buy.length > 1;
  const full = { context: per * buy.length };
  const price = { context: bundle ? Math.ceil(full.context * (1 - BUNDLE_DISCOUNT)) : full.context };
  const q = { scope, name: scopeName(scope), total: all.length, owned: all.length - buy.length, buy, full, price, bundle, v: KNOWLEDGE_VERSION, error: '' };
  if (!all.length) q.error = 'There is no Bestiary entry here.';
  else if (!buy.length) q.error = all.length === 1 ? 'You already own this entry.' : 'You already own every entry here.';
  return q;
}

// Buy what a confirmed quote names: all of it or none. A quote whose entries or price no longer
// match is refused for renewed confirmation; a repeated transaction returns its first receipt.
export function buyEntries(acct, quote, { tx = null, now = Date.now() } = {}) {
  const K = ensureKnowledge(acct, now);
  if (tx) { const prior = K.receipts.find((r) => r.tx === tx); if (prior) return { ...prior, repeated: true }; }
  const q = entryQuote(acct, quote && quote.scope);
  if (q.error) return { ok: false, error: q.error };
  if (!quote || quote.v !== q.v || quote.price.context !== q.price.context || quote.buy.join() !== q.buy.join()) return { ok: false, changed: true, quote: q, error: 'What this buys has changed. Review it again.' };
  if (!W.canAfford(acct, q.price)) return { ok: false, funds: true, error: 'Not enough Condensed Context.' };
  if (!pay(acct, q.price, `Codex: ${q.name}`)) return { ok: false, blocked: true, error: 'Spending controls stopped this purchase.' };
  for (const id of q.buy) K.bestiary.push(id);
  const receipt = { ok: true, tx: tx || 'kn-' + (K.receipts.length + 1) + '-' + now.toString(36), at: now, ids: q.buy, price: q.price, name: q.name };
  K.receipts.unshift(receipt);
  if (K.receipts.length > 100) K.receipts.length = 100;
  return receipt;
}

// Completion (9.23): entries owned against released entries, overall and by faction.
export function bestiaryProgress(acct, scope = null) {
  const all = scope ? scopeCards(scope) : bestiaryCards();
  return { have: all.filter((c) => ownsEntry(acct, c.id)).length, total: all.length };
}
