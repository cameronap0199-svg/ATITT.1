// Shop (GDD 8): boosters and the four-stage pack opening, fixed starter products,
// cosmetics, Radio audio, code redemption (8.11, see redeemUi.js), published odds, the
// wishlist and gifts for friends (8.7, see giftUi.js), and the purchase and gift history.
// Every purchase and every opening is one store transaction applied before anything
// is animated, so closing an opening early never loses a card. Packs redeemed from codes
// wait with the others and open the same way, with the exact cards of the physical pack.
import { el, emoji, fmt, toast, modal, confirmBox, promptBox, tabs, clear, timeAgo, raw, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { FOUNDATION, ENHANCED, PREMIUM, WILDCARD, FLEX_WEIGHTS, FOIL_CHANCE, VARIANTS } from '../../../shared/packs.js';
import { PRACTICE_DECKS, practiceDeck, deckTypeCounts, deckFactions } from '../../../shared/decks.js';
import { ALBUMS, AUDIOBOOKS, TRACKS, trackDuration } from '../../../shared/radio.js';
import { getCard } from '../../../shared/cards/index.js';
import { cardEl, inspectCard } from '../cardView.js';
import { cardBack, bannerCss, portraitIcon } from '../art.js';
import { sfx } from '../sfx.js';
import * as radio from '../radio/engine.js';
import { t as tx } from '../i18n.js';
import * as gifts from '../gifts.js';
import { wishButton, giftButton, myWishlist, friendWishlistPanel, giftHistory } from '../giftUi.js';
import * as redeem from '../redeem.js';
import { redeemPanel, redeemDialog, receiptsPanel } from '../redeemUi.js';
import { productInfo } from '../../../shared/redeem.js';

const priceEl = (p) => el('span.price', p.lesser ? [emoji(PG.CURRENCY.lesser.icon), fmt(p.lesser)] : null, p.primary ? [emoji(PG.CURRENCY.primary.icon), fmt(p.primary)] : null);
const priceText = (p) => [p.lesser ? `${fmt(p.lesser)} ${PG.CURRENCY.lesser.name}` : null, p.primary ? `${fmt(p.primary)} ${PG.CURRENCY.primary.name}` : null].filter(Boolean).join(' + ');

export default {
  // Not while a code is being typed: the field would lose its focus.
  autoRefresh: () => !(document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-code-input]')),
  render(ctx) {
    const { state, params, refresh } = ctx;
    state.tab = state.tab || params.tab || 'packs';
    const A = store.acct();
    const packsOwned = store.packCount();
    const t = tabs([
      { id: 'packs', label: 'Packs', icon: '🎴', badge: packsOwned || null },
      { id: 'starter', label: 'Starter Decks', icon: '🗃️' },
      { id: 'cosmetics', label: 'Cosmetics', icon: '🎨' },
      { id: 'audio', label: 'Audio', icon: '🎧' },
      { id: 'wishlist', label: 'Wishlist', icon: '💜' },
      { id: 'redeem', label: 'Redeem Code', icon: '🎟️' },
      { id: 'history', label: 'Purchases', icon: '🧾' },
    ], state.tab, (id) => { state.tab = id; refresh(); });
    const body = { packs, starter, cosmetics, audio, wishlist, redeem: redeemTab, history }[state.tab](ctx);
    return el('div',
      el('div.screen-head', el('h1', 'Shop'), el('span.crumb', 'Packs, starter decks, cosmetics and audio'), el('span.grow'),
        // Redeeming is a step away from every tab (GDD 8.11.1).
        el('button.btn.small', { 'data-redeem-dialog': '', onclick: () => redeemDialog({ onOpen: (claim) => openExact(claim, refresh) }) }, '🎟️ Redeem Code'),
        el('span.pill', { 'data-tip': PG.CURRENCY.lesser.desc }, emoji(PG.CURRENCY.lesser.icon), ' ', fmt(A.currency.lesser), ' ', PG.CURRENCY.lesser.name),
        el('span.pill.tear', { 'data-tip': PG.CURRENCY.primary.desc }, emoji(PG.CURRENCY.primary.icon), ' ', fmt(A.currency.primary), ' ', PG.CURRENCY.primary.name)),
      t.node, el('div', { style: { marginTop: '14px' } }, body));
  },
};

// ---------------------------------------------------------------------------
// Packs
// ---------------------------------------------------------------------------
// The art of a product redeemed from a code: its booster's, or its own for other products.
const EXACT_ART = { promo: 'linear-gradient(160deg,#5a4413,#231a07 60%,#f3d27a)', deck: 'linear-gradient(160deg,#20372a,#0d1a13 60%,#9ccf8a)' };
function exactArt(info, size = 1) {
  if (info.kind === 'booster') return packArt(info.pack, info.faction, size);
  return el('div.pack-art', { style: { background: EXACT_ART[info.kind], transform: size !== 1 ? `scale(${size})` : null } },
    el('div', { style: { fontSize: '56px', fontFamily: 'var(--emoji)', display: 'grid', placeItems: 'center', height: '72%' } }, info.icon),
    el('div.pa-label', info.kind === 'promo' ? 'Promotional card' : 'Starter deck'));
}
function packArt(kind, faction, size = 1) {
  const P = store.PACKS[kind];
  const icon = faction ? C.FACTION_INFO[faction].icon : P.icon;
  return el('div.pack-art', { style: { background: P.css, transform: size !== 1 ? `scale(${size})` : null } },
    el('div', { style: { fontSize: '56px', fontFamily: 'var(--emoji)', display: 'grid', placeItems: 'center', height: '72%' } }, icon),
    el('div.pa-label', faction ? `${faction}` : P.name.replace(' Booster', '')));
}

function packs(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  state.faction = state.faction || C.FACTIONS[0];
  state.qty = state.qty || 1;
  const inv = Object.entries(A.inventory.packs).filter(([, n]) => n > 0);
  const exact = redeem.exactPacks();
  const invPanel = el('div.panel', el('div.panel-title', '📦 Your unopened packs', el('span.grow'), inv.length || exact.length ? el('span.small.muted', 'Opening is permanent and adds every card to your collection.') : null),
    inv.length || exact.length ? el('div.inv-row',
      inv.map(([key, n]) => {
        const [kind, f] = key.split(':');
        return el('div.inv-pack', packArt(kind, f, 0.8), el('b.small', `${store.packLabel(key)} ×${n}`), el('button.btn.gold.small', { 'data-open': key, onclick: () => openFlow(key, refresh) }, 'Open'));
      }),
      // Each pack from a code is its own exact product.
      exact.map((P) => {
        const info = productInfo(P.product);
        if (!info) return null;
        return el('div.inv-pack', { 'data-exact': P.claim }, exactArt(info, 0.8),
          el('b.small', info.name), el('span.pill.small', { 'data-tip': `Redeemed ${fmtDateTime(P.at)} · code ${P.masked}` }, '🎟️ From a code'),
          el('button.btn.gold.small', { 'data-open-exact': P.claim, onclick: () => openExact(P.claim, refresh) }, P.state === 'opening' ? 'Finish opening' : 'Open'));
      })) : el('p.small.muted', 'No unopened packs. Buy one below, earn them from quests and Awards, or redeem the code inside a physical pack.'));

  const products = Object.values(store.PACKS).map((P) => {
    const faction = P.themed ? state.faction : null;
    const price = { lesser: (P.price.lesser || 0) * state.qty, primary: (P.price.primary || 0) * state.qty };
    const afford = PG.canAfford(A, price);
    return el('div.product',
      el('div.p-art', { style: { height: '214px', background: 'radial-gradient(circle at 50% 30%, rgba(255,255,255,.08), transparent 60%)' } }, packArt(P.id, faction)),
      el('div.p-body',
        el('h3', P.name), el('p.small.dim', P.desc),
        P.themed ? el('div.chipset', C.FACTIONS.map((f) => el('button.chip' + (f === state.faction ? '.on' : ''), { onclick: () => { state.faction = f; refresh(); }, 'data-tip': C.FACTION_INFO[f].blurb }, C.FACTION_INFO[f].icon, ' ', f))) : null,
        el('span.grow'),
        el('div.row', priceEl(price), el('span.grow'),
          giftButton(P.themed ? `pack:themed:${faction}` : `pack:${P.id}`),
          el('button.btn.gold' + (afford ? '' : '.disabled'), { disabled: !afford, 'data-buy': P.id, 'data-tip': afford ? null : 'Not enough currency', onclick: async () => {
            if (!(await confirmBox(`Buy ${state.qty} × ${P.name}${faction ? ' (' + faction + ')' : ''} for ${priceText(price)}?`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
            if (store.buyPack(P.id, faction, state.qty)) { sfx('coin'); toast(`${state.qty} × ${P.name} added to your packs.`, 'good'); const key = store.packKey(P.id, faction); if (state.qty === 1 && await confirmBox('Open it now?', { yes: 'Open', no: 'Later', title: 'Pack purchased' })) openFlow(key, refresh); else refresh(); }
            else toast('Not enough currency.', 'bad');
          } }, 'Buy'))));
  });
  return el('div.col',
    invPanel,
    el('div.row', el('b', 'Quantity'), [1, 3, 5, 10].map((n) => el('button.chip' + (state.qty === n ? '.on' : ''), { onclick: () => { state.qty = n; refresh(); } }, `×${n}`)), el('span.grow'),
      el('button.btn.small.ghost', { onclick: showOdds }, '📊 Odds & contents')),
    el('div.shop-grid', products));
}

function showOdds() {
  const pct = (table) => { const tot = Object.values(table).reduce((a, b) => a + b, 0); return Object.entries(table).map(([r, w]) => `${r} ${(w / tot * 100).toFixed(w / tot < 0.1 ? 1 : 0)}%`).join(' · '); };
  const flexTot = Object.values(FLEX_WEIGHTS).reduce((a, b) => a + b, 0);
  modal({ title: '📊 Booster odds and contents', cls: 'wide', body: el('div',
    el('p.small', 'Every Knotwood Forest booster holds 12 cards. Odds are published per slot and are the same for every player.'),
    el('table.odds-table',
      el('tr', el('th', 'Slots'), el('th', 'Contents'), el('th', 'Rarity odds')),
      el('tr', el('td', '6 Foundation'), el('td', 'Part of 3 Identities + one Zone, Structure, Equipment, Consumable, Action, Event + 2 Flex (slots shuffled)'), el('td', pct(FOUNDATION))),
      el('tr', el('td', '3 Enhanced'), el('td', 'As above'), el('td', pct(ENHANCED))),
      el('tr', el('td', '2 Premium'), el('td', 'As above'), el('td', pct(PREMIUM))),
      el('tr', el('td', '1 Wildcard'), el('td', 'Any card type; Infinite rarity is always an Identity'), el('td', pct(WILDCARD)))),
    el('p.small', `Flex slots draw a card type with weights: ${Object.entries(FLEX_WEIGHTS).map(([t, w]) => `${t} ${(w / flexTot * 100).toFixed(0)}%`).join(' · ')}.`),
    el('p.small', `Each card independently has a ${(FOIL_CHANCE * 100).toFixed(0)}% chance to be foil and rolls one of ${VARIANTS} cosmetic variants. Collector Boosters make every card foil. Themed Boosters re-draw Identity slots from the chosen Faction when a card of that rarity exists. Variants and foils never change mechanics.`),
    el('p.small.muted', 'Duplicates beyond three copies can be recycled for Acorns in Decks → Manage Collection.')) });
}

// The four-stage opening (GDD 8.2.1): presentation → tear → face-down reveal → summary.
function openFlow(key, refresh) {
  const pulls = store.openPack(key);
  if (!pulls) { toast('That pack is no longer in your inventory.', 'bad'); return; }
  const [kind, faction] = key.split(':');
  const P = store.PACKS[kind];
  showOpening({
    pulls, label: store.packLabel(key), css: P.css, icon: faction ? C.FACTION_INFO[faction].icon : P.icon, refresh,
    next: () => { const left = store.acct().inventory.packs[key] || 0; return left ? { text: `Open another (${left} left)`, go: () => openFlow(key, refresh) } : null; },
  });
}
// A pack redeemed from a code: the game server sends its exact cards, which are added once, and it
// opens like any other. A starter deck goes straight to its list.
async function openExact(claim, refresh) {
  const P = redeem.exactPacks().find((x) => x.claim === claim);
  const info = P && productInfo(P.product);
  if (!info) { toast('That pack is no longer in your inventory.', 'bad'); return; }
  let r;
  try { r = await redeem.open(claim); } catch (e) { toast(e.message, 'bad', 6); refresh(); return; }
  if (!r || !r.pulls) { toast('This pack was opened already: its cards are in your collection.', 'warn', 4); refresh(); return; }
  const booster = info.kind === 'booster';
  showOpening({
    pulls: r.pulls, label: info.name, css: booster ? store.PACKS[info.pack].css : EXACT_ART[info.kind], icon: info.icon, refresh,
    list: !booster && info.kind === 'deck',
    note: info.kind === 'deck' ? 'The deck is saved in Decks, ready to play.' : 'The exact cards of your physical pack.',
    next: () => { const rest = redeem.exactPacks().filter((x) => x.state !== 'opening'); return rest.length ? { text: `Open another redeemed pack (${rest.length} left)`, go: () => openExact(rest[0].claim, refresh) } : null; },
  });
}
// pulls: the cards, already added; next(): { text, go } for another pack, or null; list: go
// straight to the summary (many cards); note: a line under the summary.
function showOpening({ pulls, label, css, icon, refresh, next, list = false, note = null }) {
  const A = store.acct();
  const order = { Base: 0, Bronze: 1, Silver: 2, Gold: 3, Crystal: 4, Void: 5, Infinite: 6 };
  const stage = el('div.pack-stage', { role: 'dialog', 'aria-label': 'Pack opening' });
  const close = () => { stage.remove(); document.removeEventListener('keydown', key2, true); refresh(); };
  const key2 = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key2, true);
  document.body.appendChild(stage);
  const top = el('div.ps-top', el('b', label), el('span.grow'), list ? null : el('button.btn.small.ghost', { onclick: () => summary() }, 'Skip to summary'), el('button.icon-btn', { onclick: close, 'aria-label': 'Close' }, '✕'));
  if (list) { summary(); return; }

  // Stage 1–2: drag across the seal (or click) to tear the pack open.
  const line = el('div.tp-line');
  const pack = el('div.tear-pack', { style: { background: css }, tabindex: 0, 'aria-label': 'Drag across the seal to open, or press Enter' },
    el('div.tp-top'), line, el('div', { style: { fontSize: '74px', fontFamily: 'var(--emoji)', display: 'grid', placeItems: 'center', height: '100%' } }, icon));
  clear(stage).append(top, el('div.col', { style: { alignItems: 'center', gap: '18px' } }, pack, el('div.tear-hint', 'Drag across the top seal to tear it open — or click.')));
  let startX = null, torn = false;
  const tear = () => { if (torn) return; torn = true; pack.classList.add('torn'); sfx('tear'); setTimeout(reveal, 520); };
  pack.addEventListener('pointerdown', (e) => { startX = e.clientX; pack.setPointerCapture(e.pointerId); });
  pack.addEventListener('pointermove', (e) => { if (startX == null) return; const f = Math.max(0, Math.min(1, (e.clientX - startX) / 170)); line.style.setProperty('--tear', f * 100 + '%'); if (f >= 1) tear(); });
  pack.addEventListener('pointerup', (e) => { if (startX != null && Math.abs(e.clientX - startX) < 8) tear(); startX = null; });
  pack.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tear(); } });
  pack.focus();

  // Stage 3: face-down cards with rarity glows; click each, or reveal all.
  function reveal() {
    const shown = new Set();
    const back = cardBack(A.equipped.cardBack);
    const tiles = pulls.map((c, i) => {
      const d = getCard(c.id);
      const front = cardEl(d, { size: 'small', variant: c.variant, foil: c.foil, onClick: () => inspectCard(c.id, { variant: c.variant, foil: c.foil }) });
      const t = el('div.reveal' + (c.slot === 'Wildcard' ? '.wild' : '') + (order[c.rarity] >= 3 ? '.glow-' + c.rarity : ''), { tabindex: 0, role: 'button', 'aria-label': `Card ${i + 1} of ${pulls.length}, face down` },
        el('div.rv-in', el('div.rv-back', el('div.cardback', { html: back })), el('div.rv-front', front)),
        c.isNew ? el('span.pill.gold.small.rv-tag', { hidden: true }, 'NEW') : c.foil ? el('span.pill.tear.small.rv-tag', { hidden: true }, 'FOIL') : null,
        A.wishlist.includes(c.id) ? el('span.rv-wish', { hidden: true, 'aria-label': 'On your wishlist' }, '💜') : null); // a small wishlist mark (GDD 8.5)
      const flip = () => {
        if (shown.has(i)) return;
        shown.add(i);
        t.classList.add('open');
        t.setAttribute('aria-label', [d.name, tx(d.type), tx(c.rarity), c.isNew ? tx('New') : ''].filter(Boolean).join(', '));
        for (const tag of t.querySelectorAll('.rv-tag, .rv-wish')) tag.hidden = false;
        sfx(order[c.rarity] >= 5 ? 'legend' : order[c.rarity] === 4 ? 'epic' : order[c.rarity] === 3 ? 'rare' : 'flip');
        if (shown.size === pulls.length) doneBtn.textContent = tx('Continue');
      };
      t.addEventListener('click', (e) => { if (!shown.has(i)) { e.stopPropagation(); flip(); } });
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
      t.flip = flip;
      return t;
    });
    const doneBtn = el('button.btn.gold', { onclick: () => { if (shown.size < pulls.length) { tiles.forEach((t, i) => setTimeout(() => t.flip(), i * 90)); setTimeout(summary, pulls.length * 90 + 600); } else summary(); } }, 'Reveal all');
    clear(stage).append(top, el('div.col', { style: { alignItems: 'center', gap: '16px', marginTop: '40px' } },
      el('div.reveal-row', tiles), el('div.row', { style: { justifyContent: 'center' } }, doneBtn)));
  }

  // Stage 4: summary. Copies of the same card in the same palette share a line.
  function summary() {
    const fresh = new Set(pulls.filter((c) => c.isNew).map((c) => c.id)).size;
    const best = [...pulls].sort((a, b) => order[b.rarity] - order[a.rarity])[0];
    const more = next ? next() : null;
    const groups = new Map();
    for (const c of pulls) { const k = `${c.id}|${c.variant}|${c.foil ? 1 : 0}`; const g = groups.get(k); if (g) g.n++; else groups.set(k, { c, n: 1 }); }
    const rows = el('div.col', { style: { gap: '4px', maxHeight: '52vh', overflow: 'auto', width: 'min(560px, 92vw)' } },
      [...groups.values()].sort((a, b) => order[b.c.rarity] - order[a.c.rarity]).map(({ c, n }) => {
        const d = getCard(c.id);
        return el('div.row.nowrap', { style: { padding: '5px 9px', borderRadius: '9px', background: 'rgba(0,0,0,.25)', cursor: 'pointer' }, onclick: () => inspectCard(c.id, { variant: c.variant, foil: c.foil }) },
          n > 1 ? el('b.small', `${n} ×`) : null, emoji(d.emoji), el('b.grow', d.name), el('span.small.muted', `${c.rarity} ${d.type}`), c.foil ? el('span.pill.tear.small', 'Foil') : null, A.wishlist.includes(c.id) ? el('span.pill.small', { 'data-tip': 'On your wishlist' }, '💜') : null, c.isNew ? el('span.pill.gold.small', 'New') : el('span.pill.small', `×${PG.owned(store.acct(), c.id)}`));
      }));
    clear(stage).append(top, el('div.col', { style: { alignItems: 'center', gap: '12px', marginTop: '46px' } },
      el('h2.gold-text', 'Pack opened'),
      el('p.small.dim', `${pulls.length === 1 ? '1 card' : `${pulls.length} cards`} · ${fresh} new to your collection · best pull: ${getCard(best.id).name} (${best.rarity})`),
      note ? el('p.small', note) : null,
      rows,
      el('div.row', { style: { justifyContent: 'center' } },
        more ? el('button.btn', { onclick: () => { stage.remove(); document.removeEventListener('keydown', key2, true); more.go(); } }, more.text) : null,
        el('button.btn.gold', { onclick: close }, 'Done'))));
    sfx('reward');
  }
}

// ---------------------------------------------------------------------------
// Fixed starter products (GDD 19.3: paid fixed starters stay separate from the free one)
// ---------------------------------------------------------------------------
function starter(ctx) {
  const A = store.acct();
  return el('div.col',
    el('p.small.muted', 'Fixed, ready-to-play 60-card decks. Each can be bought once; every card is added to your collection and the deck is saved for you.'),
    el('div.shop-grid', PRACTICE_DECKS.map((d) => {
      const cards = practiceDeck(d.id);
      const t = deckTypeCounts(cards);
      const bought = A.purchases.some((p) => p.product === 'starter:' + d.id);
      const afford = PG.canAfford(A, PG.PRICES.starterDeck);
      return el('div.product',
        el('div.p-art', { style: { background: 'linear-gradient(160deg,#20372a,#0d1a13)' } }, d.cover),
        el('div.p-body', el('h3', d.name),
          el('div.small.dim', `${d.personality} style · ${d.factions.join(' & ')}`),
          el('div.tiny.muted', C.CARD_TYPES.map((k) => `${k} ${t[k]}`).join(' · ')),
          el('div.row', el('button.btn.small.ghost', { onclick: () => previewDeck(d.name, cards) }, 'Preview list'), el('span.grow'), priceEl(PG.PRICES.starterDeck)),
          el('button.btn' + (bought ? '.ghost' : '.gold'), { disabled: bought || !afford, onclick: async () => {
            if (!(await confirmBox(`Buy ${d.name} for ${priceText(PG.PRICES.starterDeck)}?`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
            const deck = store.buyStarterProduct(d.id);
            if (deck) { sfx('coin'); toast(`${d.name} added to Saved Decks.`, 'good'); ctx.refresh(); } else toast('That purchase could not be completed.', 'bad');
          } }, bought ? '✓ Owned' : afford ? 'Buy' : 'Not enough currency')));
    })));
}
function previewDeck(name, cards) {
  const rows = Object.entries(cards).map(([id, n]) => ({ c: getCard(id), n })).sort((a, b) => C.CARD_TYPES.indexOf(a.c.type) - C.CARD_TYPES.indexOf(b.c.type) || a.c.name.localeCompare(b.c.name));
  modal({ title: name, body: el('div.deck-list', C.CARD_TYPES.map((t) => { const r = rows.filter((x) => x.c.type === t); return r.length ? [el('h5', `${t} (${r.reduce((a, x) => a + x.n, 0)})`), r.map((x) => el('div.row.nowrap.small', { style: { cursor: 'pointer' }, onclick: () => inspectCard(x.c.id) }, el('b', `${x.n}×`), emoji(x.c.emoji), x.c.name, el('span.grow'), el('span.tiny.muted', x.c.rarity)))] : null; })) });
}

// ---------------------------------------------------------------------------
// Cosmetics (GDD 8 / 9.7): profile and battlefield cosmetics for sale.
// ---------------------------------------------------------------------------
function cosmeticPreview(u, A) {
  if (u.kind === 'cardBack') return el('div.cos-prev', el('div.cardback', { style: { width: '48px', height: '64px' }, html: cardBack(u.id) }));
  if (u.kind === 'banner' || u.kind === 'board' || u.kind === 'menuBg') return el('div.cos-prev', { style: { background: u.css || bannerCss(u.id) } }, u.icon || '');
  if (u.kind === 'frame') return el('div.cos-prev', el('div.avatar', { style: { borderColor: u.css || '#6b4a2b' } }, portraitIcon(A.equipped.portrait)));
  if (u.kind === 'title') return el('div.cos-prev', { style: { fontSize: '15px', fontFamily: 'var(--font-title)', color: 'var(--gold)' } }, u.name);
  return el('div.cos-prev', u.icon || '✨');
}
function cosmetics(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const forSale = PG.UNLOCKABLES.filter((u) => u.source.type === 'shop');
  const kinds = [...new Set(forSale.map((u) => u.kind))];
  state.kind = state.kind && kinds.includes(state.kind) ? state.kind : kinds[0];
  return el('div.col',
    el('div.chipset', kinds.map((k) => el('button.chip' + (k === state.kind ? '.on' : ''), { onclick: () => { state.kind = k; refresh(); } }, PG.UNLOCK_KINDS[k] || k))),
    el('p.small.muted', 'Cosmetics never change gameplay. Owned items can be equipped from Profile → Customise.'),
    el('div.cos-grid', forSale.filter((u) => u.kind === state.kind).map((u) => {
      const own = A.unlocks.includes(u.id);
      const afford = PG.canAfford(A, u.source.price);
      const key = `cos:${u.id}`;
      return el('div.cos-tile' + (own ? '.on' : ''), cosmeticPreview(u, A), el('b.small', u.name), el('div.row', priceEl(u.source.price), el('span.grow'), own ? null : wishButton(key)),
        own ? el('span.pill.good.small', '✓ Owned') : gifts.waiting(key) ? el('span.pill.tear.small', { 'data-tip': 'A friend sent you this: open it in your Mailbox' }, '🎁 In your Mailbox') : el('button.btn.small' + (afford ? '.gold' : ''), { disabled: !afford, onclick: async () => {
          if (!(await confirmBox(`Buy ${u.name} for ${priceText(u.source.price)}?`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
          if (store.buyCosmetic(u.id)) { sfx('coin'); toast(`${u.name} unlocked.`, 'good'); refresh(); } else toast('Not enough currency.', 'bad');
        } }, afford ? 'Buy' : 'Not enough'),
        giftButton(key, { label: '🎁', cls: '.ghost.tiny' }));
    })));
}

// ---------------------------------------------------------------------------
// Audio (GDD 10.7): albums and audiobooks; previews play through the Radio.
// ---------------------------------------------------------------------------
function audio(ctx) {
  const A = store.acct();
  const items = [...ALBUMS, ...AUDIOBOOKS, ...TRACKS.filter((t) => t.single)].filter((m) => m.source && m.source.type === 'shop');
  const other = [...ALBUMS, ...AUDIOBOOKS].filter((m) => m.source && ['quest', 'level', 'award'].includes(m.source.type));
  const tile = (m) => {
    const own = radio.owned(m.id);
    const price = m.source.price || (m.chapters ? PG.PRICES.audiobook : PG.PRICES.album);
    const kind = m.chapters ? `Audiobook · ${m.chapters.length} chapters` : m.tracks ? `Album · ${m.tracks.length} tracks` : `Single · ${Math.round(trackDuration(m) / 60)} min`;
    const cover = m.cover || { icon: '🎵', css: 'linear-gradient(135deg,#2a2040,#6b4fa8)' };
    return el('div.product',
      el('div.p-art', { style: { background: cover.css } }, cover.icon),
      el('div.p-body', el('h3', m.title), el('div.small.dim', `${m.author || m.artist || 'The Knotwood Ensemble'} · ${kind}`), m.desc ? el('p.small.muted', m.desc) : null, el('span.grow'),
        el('div.row',
          m.tracks && m.tracks.length ? el('button.btn.small.ghost', { onclick: () => { radio.playTrack(m.tracks[0]) || toast('Previews play once the album is yours; sample the free soundtrack in Radio.', 'warn'); } }, '▶ Sample') : null,
          el('span.grow'), own ? el('span.pill.good', '✓ In your Radio') : priceEl(price), own ? null : wishButton(`audio:${m.id}`)),
        el('div.row', giftButton(`audio:${m.id}`), el('span.grow'), own ? null : gifts.waiting(`audio:${m.id}`) ? el('span.pill.tear', { 'data-tip': 'A friend sent you this: open it in your Mailbox' }, '🎁 In your Mailbox') : el('button.btn.gold', { disabled: !PG.canAfford(A, price), onclick: async () => {
          if (!(await confirmBox(`Buy ${m.title} for ${priceText(price)}? It is added to your Radio library.`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
          if (store.buyMedia({ ...m, source: { ...m.source, price } })) { sfx('coin'); toast(`${m.title} added to your Radio.`, 'good'); ctx.refresh(); } else toast('Not enough currency.', 'bad');
        } }, PG.canAfford(A, price) ? 'Buy' : 'Not enough currency'))));
  };
  return el('div.col',
    el('div.shop-grid', items.map(tile)),
    other.length ? el('div.panel', el('div.panel-title', '🔒 Earned, not sold'), el('p.small.muted', 'These are unlocked through play and cannot be bought:'),
      el('div.row', other.map((m) => el('span.pill' + (radio.owned(m.id) ? '.good' : ''), `${radio.owned(m.id) ? '✓ ' : ''}${m.title} · ${m.source.type === 'level' ? 'Player level ' + m.source.level : m.source.type === 'quest' ? 'quest reward' : 'Award'}`)))) : null);
}

// ---------------------------------------------------------------------------
// Wishlist (GDD 8.7): what this player would like, who may see it and give, and friends' lists.
// ---------------------------------------------------------------------------
function wishlist(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const friends = [...A.friends].sort((a, b) => a.name.localeCompare(b.name));
  const sel = friends.find((f) => f.code === state.wf) || null;
  return el('div.col',
    myWishlist(ctx),
    el('div.panel', el('div.panel-title', '👥 Friends’ wishlists'),
      friends.length ? el('div.chipset', friends.map((f) => el('button.chip' + (sel && sel.code === f.code ? '.on' : ''), { 'data-wf': f.code, onclick: () => { state.wf = sel && sel.code === f.code ? null : f.code; refresh(); } }, f.fav ? '★ ' : '', raw(f.name))))
        : el('p.small.muted', 'Add friends to see their wishlists and send them gifts.')),
    sel ? friendWishlistPanel(sel) : null);
}

// ---------------------------------------------------------------------------
function redeemTab(ctx) {
  const { state, params, refresh } = ctx;
  // One panel for the visit: it keeps its step, the code and any answer it waits for while the
  // Shop is drawn again underneath (receipts, balances).
  if (!state.redeemPanel) state.redeemPanel = redeemPanel({ code: params.code || '', onOpen: (claim) => openExact(claim, refresh) });
  else state.redeemPanel.refresh();
  return el('div.col',
    el('div.panel', { style: { maxWidth: '680px' } }, el('div.panel-title', '🎟️ Redeem a code'), state.redeemPanel),
    receiptsPanel());
}
function history(ctx) {
  const { state, params, refresh } = ctx;
  const A = store.acct();
  state.sub = state.sub || params.sub || 'purchases';
  const subs = el('div.chipset', [['purchases', '🧾 Purchases'], ['sent', '🎁 Gifts sent'], ['received', '📬 Gifts received']].map(([id, label]) => el('button.chip' + (state.sub === id ? '.on' : ''), { 'data-sub': id, onclick: () => { state.sub = id; refresh(); } }, label)));
  if (state.sub !== 'purchases') return el('div.col', subs, giftHistory(state.sub));
  if (!A.purchases.length) return el('div.col', subs, el('div.empty', el('span.big', '🧾'), 'No purchases yet.'));
  return el('div.col', subs, el('div.panel', el('table.list-table', el('tr', el('th', 'When'), el('th', 'Item'), el('th', 'Price')),
    A.purchases.slice(0, 200).map((p) => el('tr', el('td.small.muted', timeAgo(p.at)), el('td', p.what), el('td', priceEl(p.price || {})))))));
}
