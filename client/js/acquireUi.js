// How to Acquire (GDD 8.2, 9.3): every way the Shop offers to obtain a card, from the Codex, the
// Deck Builder or a deck's missing copies. Randomized packs are never presented as a guaranteed
// source: their chance is an estimate from simulated openings, labelled as such. Leaving for the
// Shop keeps the originating screen on the route stack, so Back returns to it as it was.
import { el, modal, fmt, raw } from './ui.js';
import { t as tx } from './i18n.js';
import * as store from './store.js';
import * as router from './router.js';
import * as PG from '../../shared/progression.js';
import { getCard } from '../../shared/cards/index.js';
import { openProduct } from '../../shared/packs.js';
import { makeRng } from '../../shared/rng.js';
import { practiceDeck, PRACTICE_DECKS } from '../../shared/decks.js';
import { onSale } from '../../shared/liveops.js';
import { variantsOf } from '../../shared/cardVariants.js';
import { priceEl } from './catalogUi.js';

const SIMS = 3000;
const cache = new Map();
// Share of simulated packs of this product holding at least one copy of each card.
export function packChances(key) {
  if (cache.has(key)) return cache.get(key);
  const r = makeRng(0x5eed + key.length * 7919 + [...key].reduce((a, ch) => a + ch.charCodeAt(0), 0));
  const hits = {};
  for (let i = 0; i < SIMS; i++) for (const id of new Set(openProduct(r, key).map((c) => c.id))) hits[id] = (hits[id] || 0) + 1;
  const out = Object.fromEntries(Object.entries(hits).map(([id, n]) => [id, n / SIMS]));
  cache.set(key, out);
  return out;
}
const chanceText = (p) => (!p ? 'Not found in simulated packs' : p >= 0.995 ? 'In nearly every pack' : p >= 0.1 ? `About ${Math.round(p * 100)}% of packs` : `About 1 pack in ${Math.max(2, Math.round(1 / p))}`);

// The sources for one card: [{ kind, key, name, note, chance, price, onSale, route }].
export function acquisitionSources(id) {
  const c = getCard(id);
  if (!c || c.token) return [];
  const out = [];
  const pack = (key, name, note) => {
    const kind = key.split(':')[0];
    out.push({ kind: 'pack', key, name, note, chance: packChances(key)[id] || 0, price: store.PACKS[kind].price, onSale: onSale(`pack:${key}`), route: ['shop', { tab: 'packs' }] });
  };
  pack('standard', store.PACKS.standard.name, 'Any Knots In Thoughts card can appear.');
  // An Event Booster Pack has the same mechanical odds; it is listed while its event runs, for
  // a card with that event's palette.
  const ev = variantsOf(id).find((v) => v.category === 'Event');
  for (const b of store.saleBoosters()) if (b.theme && ev && ev.theme === b.theme) pack(b.key, store.packLabel(b.key), `The same odds; this card arrives in its ${ev.eventName} palette half the time.`);
  const A = store.acct();
  for (const d of PRACTICE_DECKS) {
    const n = practiceDeck(d.id)[id] || 0;
    if (!n) continue;
    const bought = A.purchases.some((p) => p.product === 'starter:' + d.id);
    out.push({ kind: 'starter', key: 'starter:' + d.id, name: `Starter deck: ${d.name}`, note: `${n} ${n === 1 ? 'copy' : 'copies'}, guaranteed${bought ? ' · already bought' : ''}`, guaranteed: n, price: PG.PRICES.starterDeck, onSale: !bought && onSale('starter:' + d.id), route: ['shop', { tab: 'starter' }] });
  }
  return out;
}

// The dialog. need: copies a deck asks for (from a deck's missing copies), optional.
export function acquireDialog(id, { need = 0 } = {}) {
  const c = getCard(id);
  if (!c) return null;
  const A = store.acct();
  const own = PG.owned(A, id);
  const src = acquisitionSources(id);
  const go = (route) => { closeIt(); router.go(route[0], route[1]); };
  const row = (s) => el('div.acq-row', { 'data-acq': s.key },
    el('div.grow', el('b', raw(s.name)), el('div.small.muted', s.note),
      s.kind === 'pack' ? el('div.small', { 'data-acq-chance': '' }, chanceText(s.chance), el('span.tiny.muted', ' · ', 'estimated, never guaranteed')) : null),
    s.price ? priceEl(s.price) : null,
    s.onSale ? el('button.btn.small', { onclick: () => go(s.route) }, 'Open in Shop') : el('span.pill.small', s.kind === 'starter' ? 'Owned' : 'Not on sale'));
  const wished = A.wishlist.includes(id);
  const body = el('div.col', { 'data-acquire': id, style: { gap: '8px' } },
    el('p.small', { style: { margin: 0 } }, `You own ${own} ${own === 1 ? 'copy' : 'copies'}.`, need > own ? [' ', el('b', `This deck needs ${need - own} more.`)] : null, ' ', el('span', c.rarity), ' ', el('span', c.type), '.'),
    el('h4', { style: { margin: '4px 0 0' } }, 'Randomized packs'),
    src.filter((s) => s.kind === 'pack').map(row),
    src.some((s) => s.kind === 'starter') ? [el('h4', { style: { margin: '4px 0 0' } }, 'Fixed products'), src.filter((s) => s.kind === 'starter').map(row)] : null,
    el('h4', { style: { margin: '4px 0 0' } }, 'Other ways'),
    el('div.acq-row', el('div.grow', el('b', '🎁 Gifts'), el('div.small.muted', 'Friends who can see your wishlist may send you a booster of its Faction.')),
      el('button.btn.small.ghost', { 'data-acq-wish': '', onclick: (e) => { store.mutate((a) => { const i = a.wishlist.indexOf(id); if (i >= 0) a.wishlist.splice(i, 1); else a.wishlist.push(id); }); e.target.textContent = tx(store.acct().wishlist.includes(id) ? '💜 On wishlist' : '🤍 Add to wishlist'); } }, wished ? '💜 On wishlist' : '🤍 Add to wishlist')),
    el('div.acq-row', el('div.grow', el('b', '🎟️ Physical packs'), el('div.small.muted', 'The code inside a physical booster grants its exact cards.')),
      el('button.btn.small.ghost', { onclick: () => go(['shop', { tab: 'redeem' }]) }, 'Redeem Code')),
    el('p.tiny.muted', { style: { margin: 0 } }, `Chances come from ${fmt(SIMS)} simulated openings of each pack and are only a guide. Cards are never sold singly.`));
  const dlg = modal({ title: `🛒 How to acquire · ${c.name}`, body, actions: [{ label: 'Close', value: null, cls: 'ghost' }] });
  const closeIt = () => dlg.api && dlg.api.close(null);
  return dlg;
}
