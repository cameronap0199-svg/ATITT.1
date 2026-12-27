// Shop (GDD 8): three destinations, Packs, Cosmetics and Audio, with Featured and New Releases
// as views over them (8.1) and one search across everything (8.8). Packs hold the boosters, the
// four-stage pack opening and the fixed starter decks; Cosmetics hold the coordinated
// collections (8.3), sold one by one or as a bundle priced for what the player owns. Seasonal,
// limited and retired products say when they are on sale and whether they return (8.10; dates
// in shared/liveops.js). Utilities: unopened packs, the wishlist and gifts for friends (8.7,
// giftUi.js), code redemption (8.11, redeemUi.js), and the purchase and gift history.
// Every purchase and every opening is one store transaction applied before anything is
// animated, so closing an opening early never loses a card. Packs redeemed from codes wait with
// the others and open the same way, with the exact cards of the physical pack.
import { el, emoji, fmt, toast, modal, confirmBox, tabs, clear, timeAgo, raw, fmtDateTime } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as K from '../../../shared/catalog.js';
import * as L from '../../../shared/liveops.js';
import { FOUNDATION, ENHANCED, PREMIUM, WILDCARD, FLEX_WEIGHTS } from '../../../shared/packs.js';
import { ORIGINAL_SHARE, EVENT_PACK_SHARE, variantInfo, isEventVariant } from '../../../shared/cardVariants.js';
import { EVENT_THEMES } from '../../../shared/cards/variantTable.js';
import { availability } from '../../../shared/liveops.js';
import { PRACTICE_DECKS, practiceDeck, deckTypeCounts } from '../../../shared/decks.js';
import { trackDuration } from '../../../shared/radio.js';
import { getCard, allCards } from '../../../shared/cards/index.js';
import * as router from '../router.js';
import { cardEl, inspectCard } from '../cardView.js';
import { cardBack } from '../art.js';
import { sfx, RARITY_CUE } from '../sfx.js';
import { sendTo } from '../motion.js';
import * as radio from '../radio/engine.js';
import { t as tx } from '../i18n.js';
import * as gifts from '../gifts.js';
import { holdForReveal } from '../notify.js';
import { haptic } from '../haptics.js';
import { wishButton, giftButton, myWishlist, friendWishlistPanel, giftHistory } from '../giftUi.js';
import * as redeem from '../redeem.js';
import { redeemPanel, redeemDialog, receiptsPanel } from '../redeemUi.js';
import { spendGate, spendingPanel } from '../spendingUi.js';
import { productInfo } from '../../../shared/redeem.js';
import { priceEl, priceText, cosPreview, cosmeticDialog, collectionCard, collectionDialog, buyCosmetic, equipCosmetic, isEquipped } from '../catalogUi.js';
import { availBadge, availText, dayText } from '../avail.js';
import { balances, walletDialog, priceRank } from '../walletUi.js';
import * as W from '../../../shared/wallet.js';
import * as SH from '../../../shared/shopHistory.js';
import { cardArt } from '../art.js';
import { money } from '../walletUi.js';

const TABS = ['featured', 'new', 'packs', 'cosmetics', 'archive', 'audio', 'wishlist', 'redeem', 'history'];
const ALIAS = { starter: 'packs' }; // Starter Decks are a kind of pack product (GDD 8.2)

export default {
  // Not while a code or a search is being typed: the field would lose its focus.
  autoRefresh: () => { const a = document.activeElement; return !(a && a.matches && a.matches('[data-code-input], [data-shop-search]')); },
  render(ctx) {
    const { state, params, refresh } = ctx;
    if (!state.tab) {
      state.tab = ALIAS[params.tab] || params.tab || 'packs';
      if (params.tab === 'starter') state.focus = 'starter';
      // A cosmetic to show (from Profile → Customize or the Codex): its kind, and its details.
      const u = params.item ? PG.unlockable(params.item) : null;
      if (u) { state.tab = 'cosmetics'; state.kind = u.kind; state.open = u.id; }
      // A collection (from the Codex's card, region and faction pages): Cosmetics, with its card open.
      if (params.collection && L.collection(params.collection)) { state.tab = 'cosmetics'; state.openCol = params.collection; }
    }
    if (!TABS.includes(state.tab)) state.tab = 'packs';
    const A = store.acct();
    const packsOwned = store.packCount();
    // The six destinations lead (E.11); Featured, New Releases and Wishlist sit beside the
    // search, and Redeem Code and History at the foot of every tab.
    const toTab = (id) => { if (id === 'trading' || id === 'well') { router.go(id); return; } state.tab = id; state.q = ''; state.packsView = null; refresh(); };
    const t = tabs([
      { id: 'packs', label: 'Packs', icon: '🎴' },
      { id: 'cosmetics', label: 'Cosmetics', icon: '🎨' },
      { id: 'archive', label: 'Archive', icon: '🏛️' },
      { id: 'trading', label: 'Trading Hub', icon: '⚖️', tip: 'Buy, sell and trade exact copies for Ethereal Essence, and bid in the Auction Ring.' },
      { id: 'audio', label: 'Audio', icon: '🎧' },
      { id: 'well', label: 'Wishing Well', icon: '🌌', tip: 'Redeem one All of Creation token for one card of Gold rarity or higher, guided by your wishes.' },
    ], state.q ? null : state.tab, toTab);
    t.node.classList.add('shop-tabs');
    const minor = el('div.shop-minor', [['featured', 'Featured'], ['new', 'New Releases'], ['wishlist', 'Wishlist']].map(([id, label]) =>
      el('button.atlas-link' + (state.tab === id && !state.q ? '.on' : ''), { 'data-tab': id, onclick: () => toTab(id) }, label)));
    const bodyBox = el('div', { style: { marginTop: '14px' } });
    const drawBody = () => bodyBox.replaceChildren(state.q && state.q.trim() ? searchView(ctx) : VIEWS[state.tab](ctx));
    drawBody();
    let timer = 0;
    const search = el('input.field.shop-search', { type: 'search', 'data-shop-search': '', placeholder: 'Search the Shop', 'aria-label': 'Search the Shop', autocomplete: 'off',
      oninput: (e) => { state.q = e.target.value; clearTimeout(timer); timer = setTimeout(() => { t.set(state.q.trim() ? null : state.tab); drawBody(); }, 160); } });
    search.value = state.q || '';
    if (state.open) { const id = state.open; state.open = null; setTimeout(() => cosmeticDialog(id, { refresh }), 0); }
    if (state.openCol) { const id = state.openCol; state.openCol = null; setTimeout(() => collectionDialog(id, { refresh }), 0); }
    if (state.focus) { const f = state.focus; state.focus = null; setTimeout(() => { const n = document.querySelector(`[data-section="${f}"]`); if (n) n.scrollIntoView({ block: 'start' }); }, 40); }
    const owned = packsOwned + redeem.exactPacks().length;
    return el('div.shop-wrap',
      el('h1.sr-only', 'Shop'),
      el('div.shop-head', t.node, el('div.shop-tools', minor, search)),
      bodyBox,
      el('div.atlas-foot.shop-foot',
        owned ? el('button.atlas-link.mint.strong', { 'data-act': 'owned-packs', onclick: () => { state.tab = 'packs'; state.q = ''; state.packsView = 'owned'; refresh(); } }, `Open owned packs (${owned})`) : el('button.atlas-back', { onclick: () => router.go('home') }, 'Main Menu'),
        el('span.grow'),
        balances(SHOP_BALANCES[state.tab] || PG.CURRENCIES),
        el('button.atlas-link', { 'data-act': 'wallet', onclick: () => walletDialog() }, 'Wallet'),
        // Redeeming is a step away from every tab (GDD 8.11.1).
        el('button.atlas-link', { 'data-redeem-dialog': '', onclick: () => redeemDialog({ onOpen: (claim) => openExact(claim, refresh) }) }, 'Redeem Code'),
        el('button.atlas-link' + (state.tab === 'history' ? '.on' : ''), { 'data-tab': 'history', onclick: () => toTab('history') }, 'History')));
  },
};

// ---------------------------------------------------------------------------
// Catalog views: Featured, New Releases and search (GDD 8.1, 8.5, 8.8)
// ---------------------------------------------------------------------------
const section = (title, note, ...content) => el('section.shop-sec', el('h2.sec-title', title), note ? el('p.small.muted', note) : null, ...content);
// Any mix of products, each kind in its usual tile.
function productGrid(keys, ctx) {
  const by = { pack: [], starter: [], cosmetic: [], audio: [] };
  for (const k of keys) { const p = K.product(k); if (p) by[p.kind].push(p); }
  return el('div.col',
    by.cosmetic.length ? el('div.cos-grid', by.cosmetic.map((p) => cosTile(p.u, ctx))) : null,
    by.pack.length || by.starter.length || by.audio.length ? el('div.shop-grid',
      by.pack.map((p) => boosterTile(p.id, ctx)),
      by.starter.map((p) => starterTile(PRACTICE_DECKS.find((d) => d.id === p.id), ctx)),
      by.audio.map((p) => audioTile(p.m, ctx))) : null);
}
function unopenedStrip(ctx) {
  const n = store.packCount();
  if (!n) return null;
  return el('div.panel.flat.row', { 'data-unopened': n },
    emoji('📦'), el('b', n === 1 ? 'You have 1 unopened pack.' : `You have ${n} unopened packs.`), el('span.grow'),
    el('button.btn.gold.small', { onclick: () => { ctx.state.tab = 'packs'; ctx.refresh(); } }, 'Go to your packs'));
}
function soonCard(id, ctx) {
  const c = L.collection(id);
  const av = L.collectionAvailability(c);
  return el('button.soon-card', { 'data-soon': id, onclick: () => collectionDialog(id, { refresh: ctx.refresh }) },
    el('span.col-icon', { style: { background: c.css } }, c.icon),
    el('div.col', { style: { gap: '2px', alignItems: 'flex-start' } }, el('b', c.name),
      el('span.tiny.muted', av.state === 'upcoming' ? `On sale from ${dayText(av.from)}` : `Back on ${dayText(av.from)}`)));
}
function featuredView(ctx) {
  const { refresh } = ctx;
  const F = K.featured();
  return el('div.col', { 'data-view': 'featured' },
    unopenedStrip(ctx),
    F.timed.length ? section('⏳ For a limited time', 'Seasonal and event collections, ending soonest first. Whatever you buy stays yours after they end.', F.timed.map((id) => collectionCard(id, { refresh }))) : null,
    F.fresh.length ? section('🆕 New collections', null, F.fresh.map((id) => collectionCard(id, { refresh }))) : null,
    section('⭐ This week’s picks', 'From the permanent catalog, chosen again every Monday.', productGrid(F.picks, ctx)),
    F.soon.length ? section('📅 Coming soon and returning', null, el('div.soon-row', F.soon.map((id) => soonCard(id, ctx)))) : null,
    el('p.tiny.muted', 'Permanent products are always on sale. Seasonal and limited ones show when they end and whether they return.'));
}
function newView(ctx) {
  const R = K.newReleases();
  const groups = new Map();
  for (const k of R.keys) { const d = L.releasedAt(k); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(k); }
  return el('div.col', { 'data-view': 'new' },
    el('p.small.muted', R.recent ? `Nothing came out in the last ${L.NEW_DAYS} days: these are the most recent releases.` : `Released in the last ${L.NEW_DAYS} days, newest first.`),
    [...groups].map(([d, keys]) => {
      const cols = [...new Set(keys.flatMap((k) => L.collectionsOf(k).map((c) => c.id)))];
      return section(`📅 ${dayText(d)}`, null,
        cols.length ? el('div.row', el('span.small.muted', cols.length === 1 ? 'Collection' : 'Collections'), cols.map((id) => { const c = L.collection(id); return el('button.chip', { 'data-open-collection': id, onclick: () => collectionDialog(id, { refresh: ctx.refresh }) }, c.icon, ' ', c.name); })) : null,
        productGrid(keys, ctx));
    }));
}
function searchView(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const q = state.q.trim();
  const r = K.search(q);
  const keys = state.hideOwned ? r.keys.filter((k) => !K.ownsKey(A, k)) : r.keys;
  return el('div.col', { 'data-view': 'search' },
    el('div.row', el('b', 'Results for'), raw(`“${q}”`), el('span.small.muted', `${keys.length + r.collections.length}`), el('span.grow'), hideOwned(ctx, () => refresh()),
      el('button.btn.small.ghost', { onclick: () => { state.q = ''; refresh(); } }, 'Clear search')),
    r.collections.map((id) => collectionCard(id, { refresh })),
    keys.length ? productGrid(keys, ctx) : r.collections.length ? null : el('div.empty', el('span.big', '🔎'), 'Nothing in the Shop matches that search.'));
}
const hideOwned = (ctx, after) => el('label.row.small', { style: { gap: '6px' } },
  el('input', { type: 'checkbox', 'data-hide-owned': '', checked: !!ctx.state.hideOwned, onchange: (e) => { ctx.state.hideOwned = e.target.checked; after(); } }), 'Hide owned');

// ---------------------------------------------------------------------------
// Packs: unopened inventory, boosters and the fixed starter decks
// ---------------------------------------------------------------------------
// The art of a product redeemed from a code: its booster's, or its own for other products.
const EXACT_ART = { promo: 'linear-gradient(160deg,#5a4413,#231a07 60%,#f3d27a)', deck: 'linear-gradient(160deg,#20372a,#0d1a13 60%,#9ccf8a)' };
function exactArt(info, size = 1) {
  if (info.kind === 'booster') return packArt(info.pack, info.faction, size);
  return el('div.pack-art', { style: { background: EXACT_ART[info.kind], transform: size !== 1 ? `scale(${size})` : null } },
    el('div', { style: { fontSize: '56px', fontFamily: 'var(--emoji)', display: 'grid', placeItems: 'center', height: '72%' } }, info.icon),
    el('div.pa-label', info.kind === 'promo' ? 'Promotional card' : 'Starter deck'));
}
// sub: the Faction of a retired Themed Booster, or the event theme of an Event Booster Pack.
function packArt(kind, sub, size = 1) {
  const P = store.PACKS[kind] || store.PACKS.standard;
  const th = kind === 'event' ? EVENT_THEMES[sub] : null;
  const icon = kind === 'themed' && sub ? C.FACTION_INFO[sub].icon : P.icon;
  const bg = th ? `linear-gradient(160deg,${Object.values(th.colors)[1] || '#4a2a10'},#120b05 60%,${Object.values(th.colors)[0]})` : P.css;
  return el('div.pack-art', { style: { background: bg, transform: size !== 1 ? `scale(${size})` : null } },
    el('div', { style: { fontSize: '56px', fontFamily: 'var(--emoji)', display: 'grid', placeItems: 'center', height: '72%' } }, icon),
    el('div.pa-label', th ? th.name : sub || P.name.replace(' Booster Pack', '').replace(' Booster', '')));
}
// One booster on sale: 'standard' or 'event:<theme>' (an Event Booster Pack while its event runs).
function boosterTile(key, ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const [kind, theme] = String(key).split(':');
  const P = store.PACKS[kind];
  if (!P || P.retired) return null;
  const th = kind === 'event' ? EVENT_THEMES[theme] : null;
  if (kind === 'event' && !th) return null;
  const name = store.packLabel(key);
  state.qty = state.qty || 1;
  const price = Object.fromEntries(W.priceParts(P.price).map(([k, n]) => [k, n * state.qty]));
  const afford = PG.canAfford(A, price);
  const av = availability('pack:' + key);
  return el('div.product', { 'data-product': `pack:${key}` },
    el('div.p-art', { style: { height: '214px', background: 'radial-gradient(circle at 50% 30%, rgba(255,255,255,.08), transparent 60%)' } }, packArt(kind, theme)),
    el('div.p-body',
      el('h3', name), el('p.small.dim', P.desc),
      th ? el('p.small', el('span.pill.small.var-event', '🏮 Event palettes'), ' ', av.until ? `On sale until ${fmtDateTime(av.until - 1)}, then in the Archive for Pieces of Godhead.` : '') : null,
      el('span.grow'),
      el('div.row', priceEl(price), el('span.grow'),
        el('button.btn.small.ghost', { 'data-act': 'pack-pool', 'data-tip': 'Every card this pack can contain, and how much of it you own', onclick: () => poolDialog(P, theme) }, '📜 Cards'),
        av.onSale ? giftButton(`pack:${key}`) : null,
        el('button.btn.gold' + (afford && av.onSale ? '' : '.disabled'), { disabled: !afford || !av.onSale, 'data-buy': key, 'data-tip': !av.onSale ? 'Not on sale right now' : afford ? null : 'Not enough currency', onclick: async () => {
          if (!(await spendGate(price))) return;
          if (!(await confirmBox(`Buy ${state.qty} × ${name} for ${priceText(price)}?`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
          if (store.buyPack(kind, theme, state.qty)) { sfx('coin'); toast(`${state.qty} × ${name} added to your packs.`, 'good'); const k = store.packKey(kind, theme); if (state.qty === 1 && await confirmBox('Open it now?', { yes: 'Open', no: 'Later', title: 'Pack purchased' })) openFlow(k, refresh); else refresh(); }
          else toast(store.spendProblem(price) || 'Not enough currency.', 'bad');
        } }, 'Buy'))));
}
function packs(ctx) {
  const { state, refresh } = ctx;
  if (state.packsView === 'owned') return ownedPacks(ctx);
  if (state.packsView === 'starter') return el('div.col', el('div.atlas-foot.top', el('button.atlas-back', { onclick: () => { state.packsView = null; refresh(); } }, 'Packs')), starterSection(ctx));
  const A = store.acct();
  state.qty = state.qty || 1;
  const sale = store.saleBoosters();
  state.packIdx = Math.max(0, Math.min(state.packIdx || 0, sale.length - 1));
  const b = sale[state.packIdx];
  const [kind, theme] = b.key.split(':');
  const P = b.P;
  const name = store.packLabel(b.key);
  const one = W.fromLegacy(P.price);
  const price = Object.fromEntries(W.priceParts(P.price).map(([k, n]) => [k, n * state.qty]));
  const afford = PG.canAfford(A, price);
  const av = availability('pack:' + b.key);
  const th = kind === 'event' ? EVENT_THEMES[theme] : null;
  const curOf = Object.keys(price);
  const abbr = (k, n) => `${fmt(n)} ${W.CURRENCY[k].abbr}`;
  const sum = (p) => W.priceParts(p).map(([k, n]) => abbr(k, n)).join(' + ');
  const step = (d) => { const was = state.qty; state.qty = Math.max(1, Math.min(10, state.qty + d)); state.qtyRose = state.qty > was; sfx(state.qtyRose ? 'place' : 'toggle', { gain: 0.6 }); refresh(); };
  const pick = (d) => { state.packIdx = (state.packIdx + d + sale.length) % sale.length; state.qty = 1; sfx('select'); refresh(); };
  const buy = async () => {
    if (!(await spendGate(price))) return;
    if (!(await confirmBox(`Buy ${state.qty} × ${name} for ${priceText(price)}?`, { yes: 'Buy', title: 'Review purchase' }))) return;
    const front = document.querySelector('.shop-hero .sh-front');
    const src = front && front.getBoundingClientRect();
    if (store.buyPack(kind, theme, state.qty)) {
      sfx('coin'); toast(`${state.qty} × ${name} added to your packs.`, 'good');
      const k = store.packKey(kind, theme), n = state.qty;
      // The bought packs travel into your unopened inventory.
      refresh();
      if (front && src) requestAnimationFrame(() => sendTo(front.querySelector('.pack-art') || front, src, '[data-act="owned-packs"]', { n }));
      if (n === 1 && await confirmBox('Open it now?', { yes: 'Open', no: 'Later', title: 'Pack purchased' })) openFlow(k, refresh);
    }
    else toast(store.spendProblem(price) || 'Not enough currency.', 'bad');
  };
  // Bulk purchases assemble a stack: one more pack settles on the pile as the count rises.
  const pile = Array.from({ length: Math.min(9, state.qty - 1) }, (_, i) => el('div.sh-pile', { 'aria-hidden': 'true', style: { '--i': i + 1 }, 'data-new': String(i === state.qty - 2 && state.qtyRose ? 1 : 0) }, packArt(kind, theme)));
  state.qtyRose = false;
  const art = el('div.sh-art',
    sale.length > 1 ? el('button.df-arrow', { 'aria-label': 'Previous product', onclick: () => pick(-1) }, '‹') : null,
    el('div.sh-stack', { 'data-qty': state.qty }, el('div.sh-behind', { 'aria-hidden': 'true' }, packArt(kind, theme)), pile, el('div.sh-front', packArt(kind, theme))),
    sale.length > 1 ? el('button.df-arrow', { 'aria-label': 'Next product', onclick: () => pick(1) }, '›') : null);
  const info = el('div.sh-info', { 'data-product': `pack:${b.key}` },
    el('div.atlas-kicker.mint', th ? 'Event booster pack' : 'Booster pack'),
    el('h2.sh-name', name.replace(/ Booster Pack$/, '')),
    el('div.sh-line', '12 cards', el('span.df-sep', '/'), sum(one)),
    el('div.sh-qty', el('span', 'Quantity'),
      el('button.sh-step', { 'aria-label': 'One fewer', disabled: state.qty <= 1, onclick: () => step(-1) }, '−'),
      el('b', { 'data-qty': state.qty }, state.qty),
      el('button.sh-step', { 'aria-label': 'One more', disabled: state.qty >= 10, onclick: () => step(1) }, '+'),
      el('button.atlas-link', { onclick: showOdds }, 'View odds'),
      el('button.atlas-link', { 'data-act': 'pack-pool', 'data-tip': 'Every card this pack can contain, and how much of it you own', onclick: () => poolDialog(P, theme) }, 'Cards')),
    el('div.sh-total', el('span', 'Total'), el('b', sum(price)), el('span.df-sep', '/'), el('span', 'Available'),
      el('b', curOf.map((k) => abbr(k, W.available(A, k))).join(' + '))),
    el('p.sh-desc', P.desc, th && av.until ? ` On sale until ${fmtDateTime(av.until - 1)}, then in the Archive for Pieces of Godhead.` : ''),
    el('div.sh-actions',
      av.onSale ? giftButton(`pack:${b.key}`, { label: 'Give as a gift', cls: '.ghost' }) : null,
      el('button.atlas-link', { 'data-act': 'starters', onclick: () => { state.packsView = 'starter'; refresh(); } }, 'Starter decks'),
      el('span.grow'),
      el('button.atlas-go', { disabled: !afford || !av.onSale, 'data-buy': b.key, 'data-tip': !av.onSale ? 'Not on sale right now' : afford ? null : 'Not enough currency', onclick: buy }, 'Review purchase')));
  return el('div.shop-hero', art, info);
}
// Owned packs (E.11 "Open owned packs"): every unopened pack, ordinary and from codes.
function ownedPacks(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const inv = Object.entries(A.inventory.packs).filter(([, n]) => n > 0);
  const exact = redeem.exactPacks();
  const common = inv.reduce((a, [, n]) => a + n, 0);
  return el('div.col', { 'data-view': 'owned' },
    el('div.atlas-foot.top', el('button.atlas-back', { onclick: () => { state.packsView = null; refresh(); } }, 'Packs'), el('span.grow'),
      common > 1 ? el('button.atlas-go', { 'data-act': 'open-all', onclick: () => openAll(refresh) }, `Open all (${common})`) : null),
    el('h2.atlas-title', 'Your unopened packs'),
    el('p.atlas-sub', 'Opening is permanent and adds every card to your collection.'),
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
      })) : el('p.small.muted', 'No unopened packs. Buy one, earn them from quests and Awards, or redeem the code inside a physical pack.'));
}

// A pack's full potential card pool (8.2): owned copies, unowned cards and completion, with
// filters; any card can be inspected and unowned ones wished for. Undiscovered cards show only
// their public name and classification, as everywhere else.
function poolDialog(P, sub) {
  const th = P.event ? EVENT_THEMES[sub] : null;
  const A = store.acct();
  const cards = allCards().filter((c) => !c.token).sort((a, b) => a.num - b.num);
  const f = { type: '', rarity: '', own: '' };
  const ownedN = (id) => PG.owned(A, id);
  const body = el('div.col', { style: { gap: '10px' } });
  const draw = () => {
    const have = cards.filter((c) => ownedN(c.id) > 0).length;
    let list = cards;
    if (f.type) list = list.filter((c) => c.type === f.type);
    if (f.rarity) list = list.filter((c) => c.rarity === f.rarity);
    if (f.own === 'owned') list = list.filter((c) => ownedN(c.id) > 0);
    if (f.own === 'missing') list = list.filter((c) => !ownedN(c.id));
    if (f.own === 'wish') list = list.filter((c) => A.wishlist.includes(c.id));
    const sel = (key, label, opts) => el('select.field', { 'aria-label': label, onchange: (e) => { f[key] = e.target.value; draw(); } }, el('option', { value: '' }, label), opts.map(([v, l]) => el('option', { value: v, selected: f[key] === v }, l)));
    body.replaceChildren(
      el('p.small', th ? `Any released Knots In Thoughts card can appear, with the named-set booster's odds. Cards with a ${th.name} palette arrive in it half the time.` : 'Any released Knots In Thoughts card can appear, with the rarity odds shown under Odds & contents. Infinite rarity is always an Identity.'),
      el('div.row', { 'data-pool-progress': `${have}/${cards.length}` }, el('b', `${have} / ${cards.length} cards owned`), el('div.bar.grow', el('i', { style: { width: (have / cards.length * 100).toFixed(1) + '%' } })), el('span.small.muted', `${cards.length - have} missing`)),
      el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
        sel('type', 'Any type', C.CARD_TYPES.map((t) => [t, `${C.TYPE_ICONS[t]} ${t}`])),
        sel('rarity', 'Any rarity', C.RARITIES.map((r) => [r, r])),
        sel('own', 'Owned and missing', [['owned', 'Owned'], ['missing', 'Missing'], ['wish', 'On your wishlist']]),
        el('span.small.muted', `${list.length} shown`)),
      el('div.pool-list', { style: { maxHeight: '52vh', overflow: 'auto' } }, list.length ? list.map((c) => {
        const n = ownedN(c.id);
        const wished = A.wishlist.includes(c.id);
        return el('div.pool-row', { 'data-pool-card': c.id },
          el('button.pr-main', { onclick: () => inspectCard(c.id, { mode: 'codex', list: list.map((x) => x.id) }), 'aria-label': 'Inspect ' + c.name }, el('span.emoji', { 'aria-hidden': 'true' }, c.emoji), ' ', el('b', c.name)),
          el('span.small.muted.pr-type', `${C.TYPE_ICONS[c.type]} ${c.type}`),
          el('span.small.pr-rar', el('span.gem.r-' + c.rarity), ' ', c.rarity),
          el('span.small' + (n ? '' : '.muted'), n ? `✓ own ${n}` : '✗ not owned'),
          n ? el('span') : el('button.btn.tiny.ghost', { 'aria-pressed': String(wished), onclick: () => { store.mutate((a) => { const i = a.wishlist.indexOf(c.id); if (i >= 0) a.wishlist.splice(i, 1); else a.wishlist.push(c.id); }); draw(); } }, wished ? '💜 Wished' : '🤍 Wish'));
      }) : el('div.empty', 'No cards match these filters.')));
  };
  draw();
  modal({ title: `📜 ${P.name}${th ? ` · ${th.name}` : ''}: card pool`, body, cls: 'wide', actions: [{ label: 'Close', value: null, cls: 'gold' }] });
}

function showOdds() {
  const pct = (table) => { const tot = Object.values(table).reduce((a, b) => a + b, 0); return Object.entries(table).map(([r, w]) => `${r} ${(w / tot * 100).toFixed(w / tot < 0.1 ? 1 : 0)}%`).join(' · '); };
  const flexTot = Object.values(FLEX_WEIGHTS).reduce((a, b) => a + b, 0);
  modal({ title: '📊 Booster odds and contents', cls: 'wide', body: el('div',
    el('p.small', 'Every Knots In Thoughts booster and Event Booster Pack holds 12 cards. Odds are published per slot and are the same for every player.'),
    el('table.odds-table',
      el('tr', el('th', 'Slots'), el('th', 'Contents'), el('th', 'Rarity odds')),
      el('tr', el('td', '6 Foundation'), el('td', 'Part of 3 Identities + one Zone, Structure, Equipment, Consumable, Action, Event + 2 Flex (slots shuffled)'), el('td', pct(FOUNDATION))),
      el('tr', el('td', '3 Enhanced'), el('td', 'As above'), el('td', pct(ENHANCED))),
      el('tr', el('td', '2 Premium'), el('td', 'As above'), el('td', pct(PREMIUM))),
      el('tr', el('td', '1 Wildcard'), el('td', 'Any card type; Infinite rarity is always an Identity'), el('td', pct(WILDCARD)))),
    el('p.small', `Flex slots draw a card type with weights: ${Object.entries(FLEX_WEIGHTS).map(([t, w]) => `${t} ${(w / flexTot * 100).toFixed(0)}%`).join(' · ')}.`),
    el('p.small', `Variants (7.10.1): each card first picks its mechanical card by the odds above, then its artwork separately. ${Math.round(ORIGINAL_SHARE * 100)}% of copies are the Original; the rest are one of that card's approved Standard palettes, equally likely. In an Event Booster Pack, a card with that event's palette arrives in it ${Math.round(EVENT_PACK_SHARE * 100)}% of the time; Event palettes never appear in other boosters. Every Infinite card is holographic, and no other card is. Artwork never changes mechanics.`),
    el('p.small.muted', 'Duplicates beyond three copies can be recycled for Ethereal Essence in Decks → Manage Collection.')) });
}

// Bulk opening (8.8): every common unopened pack at once, straight to one consolidated summary.
// Packs redeemed from codes keep their own exact openings.
async function openAll(refresh) {
  const n = Object.values(store.acct().inventory.packs).reduce((a, b) => a + b, 0);
  if (!(await confirmBox(`Open all ${n} unopened packs now? Opening is permanent; you will see every card in one summary.`, { yes: 'Open all', title: 'Open all packs' }))) return;
  holdForReveal(true);
  const { pulls, opened } = store.openAllPacks();
  if (!opened) { holdForReveal(false); toast('No packs to open.', 'warn'); refresh(); return; }
  sfx('tear');
  showOpening({ pulls, label: `${opened} packs opened`, css: store.PACKS.standard.css, icon: '📦', refresh, list: true, next: null });
}

// The four-stage opening (GDD 8.2.1): presentation → tear → face-down reveal → summary.
// The Infinite reveal (14.11): a dimensional tear across the stage for about two and a half
// seconds. Any click or key skips it; reduced motion holds a still frame for a moment instead.
export function infiniteTear(host, name) {
  const old = host.querySelector('.inf-tear');
  if (old) old.remove();
  const reduced = store.motionLevel() !== 'standard';
  const node = el('div.inf-tear' + (reduced ? '.still' : ''), { 'data-inf-tear': '', role: 'status', 'aria-label': tx(`Infinite card: ${name}`) },
    el('div.it-rift'), el('div.it-label', el('b', '∞ ', raw(name)), el('span.tiny', 'Infinite · click or press any key to continue')));
  host.append(node);
  let gone = false;
  const end = () => { if (gone) return; gone = true; removeEventListener('keydown', key, true); node.classList.add('out'); setTimeout(() => node.remove(), 250); };
  const key = (e) => { if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); end(); };
  node.addEventListener('pointerdown', (e) => { e.stopPropagation(); end(); });
  addEventListener('keydown', key, true);
  setTimeout(end, reduced ? 1200 : 2600);
}

function openFlow(key, refresh) {
  holdForReveal(true);
  const pulls = store.openPack(key);
  if (!pulls) { holdForReveal(false); toast('That pack is no longer in your inventory.', 'bad'); return; }
  const [kind, faction] = key.split(':');
  const P = store.PACKS[kind] || store.PACKS.standard;
  showOpening({
    pulls, label: store.packLabel(key), css: P.css, icon: kind === 'themed' && faction ? C.FACTION_INFO[faction].icon : P.icon, refresh, odds: true,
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
  holdForReveal(true);
  try { r = await redeem.open(claim); } catch (e) { holdForReveal(false); toast(e.message, 'bad', 6); refresh(); return; }
  if (!r || !r.pulls) { holdForReveal(false); toast('This pack was opened already: its cards are in your collection.', 'warn', 4); refresh(); return; }
  const booster = info.kind === 'booster';
  showOpening({
    pulls: r.pulls, label: info.name, css: booster ? store.PACKS[info.pack].css : EXACT_ART[info.kind], icon: info.icon, refresh,
    list: !booster && info.kind === 'deck',
    note: info.kind === 'deck' ? 'The deck is saved in Decks, ready to play.' : 'The exact cards of your physical pack.',
    next: () => { const rest = redeem.exactPacks().filter((x) => x.state !== 'opening'); return rest.length ? { text: `Open another redeemed pack (${rest.length} left)`, go: () => openExact(rest[0].claim, refresh) } : null; },
  });
}
// Rarity feedback at the moment a card turns over (8.2.2 / 14.11): Base a clean snap; Bronze a
// metallic shimmer; Silver a reflective glint; Gold golden radiance; Crystal refracting shards;
// Void a distortion of the whole stage; Infinite the dimensional tear. Particles follow the
// Particles setting and none play with reduced motion. Cues reflect the actual card only.
const RANK = { Base: 0, Bronze: 1, Silver: 2, Gold: 3, Crystal: 4, Void: 5, Infinite: 6 };
const BURST = { Bronze: 6, Silver: 8, Gold: 14, Crystal: 16, Void: 18, Infinite: 22 };
const particlesOn = () => store.motionLevel() === 'standard' && store.settings().graphics.particles !== false;
function burst(host, cls, n, spread = 1) {
  if (!particlesOn() || !n) return;
  const box = el('div.pk-burst.' + cls, { 'aria-hidden': 'true' });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6, d = (40 + Math.random() * 60) * spread;
    box.append(el('span.pk', { style: { '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d}px`, '--dl': `${Math.random() * 120}ms`, '--sz': `${3 + Math.random() * 5}px` } }));
  }
  host.append(box);
  setTimeout(() => box.remove(), 1400);
}
// pulls: the cards, already added; next(): { text, go } for another pack, or null; list: go
// straight to the consolidated summary (bulk opening, fixed decks); note: a line under the
// results; odds: offer the published odds before tearing. The pack's Codex and Award notices are
// held (holdForReveal) until every card has been turned over.
// The four stages (8.2.1): Select (the owned pack in its region's packaging and setting, odds
// available) → Tear (drag across the seal in either direction, click, or a controller button;
// gestures never affect the result) → Reveal (twelve cards in order at the player's pace, the
// guaranteed Wildcard last, Reveal All and Skip available at once) → Collect (the same surface:
// all twelve cards with what each changed in the collection, inspect, open another or exit).
function showOpening({ pulls, label, css, icon, refresh, next, list = false, note = null, odds = false }) {
  const A = store.acct();
  const order = RANK;
  const stage = el('div.pack-stage.region-knotwood', { role: 'dialog', 'aria-label': 'Pack opening' });
  let released = false, phase = 'select';
  const release = () => { if (!released) { released = true; holdForReveal(false); } };
  const close = () => { release(); stage.remove(); document.removeEventListener('keydown', key2, true); refresh(); };
  let revealNext = null;
  const key2 = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    // Space, Enter or → turns the next card over while revealing (unless a button has focus).
    if (phase === 'reveal' && revealNext && [' ', 'Enter', 'ArrowRight'].includes(e.key) && !(e.target && e.target.closest && e.target.closest('button'))) { e.preventDefault(); e.stopPropagation(); revealNext(); }
  };
  document.addEventListener('keydown', key2, true);
  document.body.appendChild(stage);
  stage.close = close; // a controller's Back closes the opening (gamepad.js)
  const skipBtn = el('button.btn.small.ghost', { 'data-act': 'skip-reveal', onclick: () => skip() }, 'Skip');
  const oddsBtn = odds ? el('button.btn.small.ghost', { 'data-act': 'pack-odds', onclick: () => showOdds() }, '📊 Odds & contents') : null;
  const top = el('div.ps-top', el('b', label), el('span.grow'), list ? null : oddsBtn, list ? null : skipBtn, el('button.icon-btn', { onclick: close, 'aria-label': 'Close' }, '✕'));
  if (list) { summary(); return; }

  // Stage 1–2: drag across the seal (or click / press) to tear the pack open.
  const line = el('div.tp-line');
  const pack = el('div.tear-pack', { style: { background: css }, tabindex: 0, 'aria-label': 'Drag across the seal to open, or press Enter' },
    el('div.tp-top'), line, el('div', { style: { fontSize: '74px', fontFamily: 'var(--emoji)', display: 'grid', placeItems: 'center', height: '100%' } }, icon));
  clear(stage).append(top, el('div.col', { style: { alignItems: 'center', gap: '18px' } }, pack, el('div.tear-hint', 'Drag across the top seal to tear it open — or click.')));
  let startX = null, torn = false, lastQ = 0, dragged = 0;
  const tear = () => {
    if (torn) return;
    torn = true; phase = 'tear';
    pack.classList.add('torn'); sfx('tear'); haptic('place');
    burst(pack, 'foil', 18, 1.4);
    if (oddsBtn) oddsBtn.remove();
    setTimeout(reveal, store.motionLevel() === 'minimal' ? 120 : 520);
  };
  // preventDefault: no text selection, so a second swipe is never turned into a native drag.
  pack.addEventListener('pointerdown', (e) => { e.preventDefault(); pack.focus({ preventScroll: true }); startX = e.clientX; dragged = 0; pack.setPointerCapture(e.pointerId); });
  pack.addEventListener('pointercancel', () => { startX = null; });
  pack.addEventListener('pointermove', (e) => {
    if (startX == null || torn) return;
    const dx = e.clientX - startX, f = Math.max(0, Math.min(1, Math.abs(dx) / 170));
    dragged = Math.max(dragged, Math.abs(dx));
    line.style.setProperty('--tear', f * 100 + '%');
    line.classList.toggle('from-right', dx < 0);
    // Foil flecks follow the tear, with a light tick on supported devices each quarter.
    const q = Math.floor(f * 4);
    if (q > lastQ) { lastQ = q; haptic('select'); const fleck = el('div.pk-fleck', { style: { [dx < 0 ? 'right' : 'left']: `${f * 100}%` } }); pack.append(fleck); burst(fleck, 'foil', 4, 0.5); }
    if (f >= 1) tear();
  });
  pack.addEventListener('pointerup', () => { startX = null; });
  // A click, a tap or a controller's confirm button tears it; a drag that stopped short does not.
  pack.addEventListener('click', () => { if (dragged < 8) tear(); dragged = 0; });
  pack.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tear(); } });
  pack.focus();

  // Stage 3: face-down cards, turned over in order. Nothing on a face-down card hints at what it
  // is; only the Wildcard's guaranteed last position is marked.
  let tiles = [], shown = new Set(), doneBtn = null, row = null;
  function reveal() {
    if (phase === 'reveal' || phase === 'collect') return;
    phase = 'reveal';
    const back = cardBack(A.equipped.cardBack);
    tiles = pulls.map((c, i) => {
      const d = getCard(c.id);
      const front = cardEl(d, { size: 'small', variant: c.variant, foil: c.foil, onClick: () => inspectCard(c.id, { variant: c.variant, foil: c.foil }) });
      const t = el('div.reveal.rr-' + c.rarity + (c.slot === 'Wildcard' ? '.wild' : ''), { tabindex: -1, role: 'button', 'data-i': i, 'aria-label': `Card ${i + 1} of ${pulls.length}, face down` },
        el('div.rv-in', el('div.rv-back', el('div.cardback', { html: back })), el('div.rv-front', front)),
        revealTag(c),
        // The exact Variant acquired (8.2.2: reveal each exact Variant ID and artwork).
        variantInfo(c.variant) ? el('span.rv-variant.tiny', { hidden: true, 'data-variant': c.variant }, variantInfo(c.variant).name) : null,
        A.wishlist.includes(c.id) ? el('span.rv-wish', { hidden: true, 'aria-label': 'On your wishlist' }, '💜') : null); // a small wishlist mark (GDD 8.5)
      const flip = (quiet = false) => {
        if (shown.has(i)) return;
        shown.add(i);
        t.classList.add('open');
        t.setAttribute('aria-label', [d.name, variantInfo(c.variant) ? variantInfo(c.variant).name : '', tx(d.type), tx(c.rarity), c.isNew ? tx('New') : ''].filter(Boolean).join(', '));
        for (const tag of t.querySelectorAll('.rv-tag, .rv-wish, .rv-variant')) tag.hidden = false;
        if (!quiet) {
          sfx(RARITY_CUE[c.rarity] || 'flip');
          if (BURST[c.rarity]) setTimeout(() => burst(t, 'b-' + c.rarity, BURST[c.rarity], c.rarity === 'Void' || c.rarity === 'Infinite' ? 1.6 : 1), 260);
          if (c.rarity === 'Void' && store.motionLevel() === 'standard') { stage.classList.remove('void-pulse'); void stage.offsetWidth; stage.classList.add('void-pulse'); setTimeout(() => stage.classList.remove('void-pulse'), 1200); }
          if (order[c.rarity] >= 5) haptic('heavy'); else if (order[c.rarity] >= 3) haptic('impact');
          if (c.rarity === 'Infinite') infiniteTear(stage, d.name);
        }
        mark();
      };
      // A face-down card turns over the next card in order; a face-up card opens its inspection.
      t.addEventListener('click', (e) => { if (!shown.has(i)) { e.stopPropagation(); revealNext(); } });
      t.flip = flip;
      return t;
    });
    revealNext = () => { const i = tiles.findIndex((_, k) => !shown.has(k)); if (i >= 0) tiles[i].flip(); };
    doneBtn = el('button.btn.gold', { 'data-act': 'reveal-all', onclick: () => revealAll() }, 'Reveal all');
    row = el('div.reveal-row', tiles);
    clear(stage).append(top, el('div.col.ps-body', row,
      el('div.tear-hint.small', 'Click a card, or press Space, to turn over the next one.'),
      el('div.row.ps-actions', doneBtn)));
    mark();
    // Minimal motion (14.14): every card turns over at once, with the best rarity's sound alone.
    if (store.motionLevel() === 'minimal') skip();
  }
  // The next card in order is the one that pulses and takes focus.
  function mark() {
    const i = tiles.findIndex((_, k) => !shown.has(k));
    tiles.forEach((t, k) => { t.classList.toggle('next', k === i); t.tabIndex = k === i || shown.has(k) ? 0 : -1; });
    if (i >= 0) { if (stage.contains(document.activeElement) || document.activeElement === document.body) tiles[i].focus({ preventScroll: true }); }
    else if (phase === 'reveal') collect();
  }
  function revealAll() {
    if (phase !== 'reveal') return;
    doneBtn.disabled = true;
    const rest = tiles.map((_, k) => k).filter((k) => !shown.has(k));
    rest.forEach((k, n) => setTimeout(() => tiles[k] && tiles[k].flip(n < rest.length - 1 && order[pulls[k].rarity] < 3), n * 90));
  }
  function skip() {
    if (phase === 'select' || phase === 'tear') { torn = true; phase = 'tear'; reveal(); }
    if (phase !== 'reveal') return;
    for (const t of tiles) t.flip(true);
    const best = pulls.reduce((m, c) => (order[c.rarity] > order[m] ? c.rarity : m), 'Base');
    sfx(RARITY_CUE[best] || 'flip');
  }

  // Stage 4: Collect, on the same surface: every card with what it changed in the collection.
  function collect() {
    if (phase === 'collect') return;
    phase = 'collect';
    release();
    skipBtn.remove();
    // GDD E.12: the receipt. Acquisition markers sit under the relevant copies (New, New palette,
    // Wishlist, Reacquired; otherwise the card's position) and the totals sit above.
    const wished = A.wishlist || [];
    tiles.forEach((t, i) => {
      const c = pulls[i];
      const [label, cls] = c.isNew ? ['New', '.new'] : c.newPalette ? ['New palette', '.new'] : c.eventPalette ? ['Event palette', '.new'] : wished.includes(c.id) ? ['Wishlist', '.wish'] : c.reacquired ? ['Reacquired', ''] : [String(i + 1), '.n'];
      t.append(el('div.rv-mark' + cls, { 'data-mark': label }, label),
        el('div.rv-labels', pullPills(c).filter((p) => !/New card|New palette|Event palette|Reacquired/.test(p.textContent)), el('span.pill.small', { 'data-tip': 'Copies you own now' }, `own ${PG.owned(store.acct(), c.id)}`)));
      // Closing an inspection returns to the card that was opened.
      t.addEventListener('click', () => { const back = () => setTimeout(() => { if (t.isConnected && !document.querySelector('.modal-back')) t.focus({ preventScroll: true }); else if (t.isConnected) setTimeout(back, 120); }, 120); back(); });
    });
    const fresh = new Set(pulls.filter((c) => c.isNew).map((c) => c.id)).size;
    const wishN = pulls.filter((c) => wished.includes(c.id)).length;
    const more = next ? next() : null;
    const body = stage.querySelector('.ps-body');
    const hint = body.querySelector('.tear-hint'); if (hint) hint.remove();
    const acts = body.querySelector('.ps-actions');
    clear(acts).append(
      more ? el('button.atlas-link', { 'data-act': 'open-another', onclick: () => { stage.remove(); document.removeEventListener('keydown', key2, true); more.go(); } }, more.text) : null,
      // Nothing is recycled during opening; recycling stays a separate, explicit step (8.2.2).
      el('button.atlas-link', { 'data-act': 'manage-collection', onclick: () => { close(); router.go('decks', { view: 'collection' }); } }, 'Manage Collection'),
      el('span.grow'),
      // Done leaves the completed receipt; it never replays the opening.
      el('button.atlas-go', { 'data-act': 'collect-done', onclick: close }, 'Done'));
    body.prepend(el('div.ps-receipt-head', { 'data-receipt-head': '' },
      el('h2.ps-rtitle', pulls.length === 1 ? '1 card revealed' : `${pulls.length} cards revealed`),
      el('span.grow'),
      el('span.ps-totals', el('span', { 'data-total-new': fresh }, `${fresh} new`), el('span.ps-slash', '/'), el('span', { 'data-total-wish': wishN }, wishN === 1 ? '1 on your wishlist' : `${wishN} on your wishlist`))));
    acts.before(...[el('p.small.dim.ps-note', fresh ? `${fresh === 1 ? '1 card' : `${fresh} cards`} new to your collection · select a card to inspect it` : 'Select a card to inspect it'),
      note ? el('p.small', note) : null, completionBanner(pulls.completed, close)].filter(Boolean));
    stage.classList.add('collected');
    (acts.querySelector('.atlas-go') || acts).focus({ preventScroll: true });
    if (pulls.completed && pulls.completed.length) sfx('legend');
  }

  // Bulk opening and fixed decks: one consolidated list. Copies of the same card in the same
  // palette share a line.
  function summary() {
    release();
    const fresh = new Set(pulls.filter((c) => c.isNew).map((c) => c.id)).size;
    const best = [...pulls].sort((a, b) => order[b.rarity] - order[a.rarity])[0];
    const more = next ? next() : null;
    const groups = new Map();
    for (const c of pulls) { const k = `${c.id}|${c.variant}|${c.foil ? 1 : 0}`; const g = groups.get(k); if (g) g.n++; else groups.set(k, { c, n: 1 }); }
    const rows = el('div.col', { style: { gap: '4px', maxHeight: '52vh', overflow: 'auto', width: 'min(560px, 92vw)' } },
      [...groups.values()].sort((a, b) => order[b.c.rarity] - order[a.c.rarity]).map(({ c, n }) => {
        const d = getCard(c.id);
        return el('div.row.nowrap', { style: { padding: '5px 9px', borderRadius: '9px', background: 'rgba(0,0,0,.25)', cursor: 'pointer' }, onclick: () => inspectCard(c.id, { variant: c.variant, foil: c.foil }) },
          n > 1 ? el('b.small', `${n} ×`) : null, emoji(d.emoji), el('b.grow', d.name, variantInfo(c.variant) ? el('span.small.muted', { 'data-pull-variant': c.variant }, ` · ${variantInfo(c.variant).name}`) : null), el('span.small.muted', `${c.rarity} ${d.type}`), c.foil ? el('span.pill.tear.small', { 'data-tip': 'Infinite cards are holographic' }, 'Holo') : null, A.wishlist.includes(c.id) ? el('span.pill.small', { 'data-tip': 'On your wishlist' }, '💜') : null, pullPills(c), el('span.pill.small', { 'data-tip': 'Copies you own now' }, `own ${PG.owned(store.acct(), c.id)}`));
      }));
    clear(stage).append(top, el('div.col', { style: { alignItems: 'center', gap: '12px', marginTop: '46px' } },
      el('h2.gold-text', 'Pack opened'),
      el('p.small.dim', `${pulls.length === 1 ? '1 card' : `${pulls.length} cards`} · ${fresh} new to your collection · best pull: ${getCard(best.id).name} (${best.rarity})`),
      note ? el('p.small', note) : null,
      completionBanner(pulls.completed, close),
      rows,
      el('div.row', { style: { justifyContent: 'center' } },
        more ? el('button.btn', { onclick: () => { stage.remove(); document.removeEventListener('keydown', key2, true); more.go(); } }, more.text) : null,
        // Nothing is recycled during opening; recycling stays a separate, explicit step (8.2.2).
        el('button.btn.ghost', { 'data-act': 'manage-collection', onclick: () => { close(); router.go('decks', { view: 'collection' }); } }, '🧺 Manage Collection'),
        el('button.btn.gold', { onclick: close }, 'Done'))));
    sfx(pulls.completed && pulls.completed.length ? 'legend' : 'reward');
  }
}
// A faction collection completed, or a quarter of the region reached, by this opening (8.2.2):
// one celebration on the summary, with a way to the Codex page that counts it.
function completionBanner(list, close) {
  if (!list || !list.length) return null;
  return el('div.pack-complete', { 'data-pack-complete': list.map((x) => x.kind + ':' + x.name).join(','), role: 'status' },
    el('div.pc-burst', { 'aria-hidden': 'true' }, '🎉'),
    el('div.col', { style: { gap: '4px' } }, list.map((x) => x.kind === 'faction'
      ? el('div', el('b', `${C.FACTION_INFO[x.name] ? C.FACTION_INFO[x.name].icon + ' ' : ''}${x.name} collection complete!`), ' ', el('span.small.muted', `All ${x.total} ${x.name} Identities are in your collection.`), ' ',
        el('button.btn.tiny.ghost', { 'data-act': 'complete-codex', onclick: () => { close(); router.go('codex', { page: 'faction', id: x.name }); } }, 'Open in Codex'))
      : el('div', el('b', x.pct === 100 ? `${x.name} complete!` : `${x.pct}% of ${x.name} collected`), ' ', el('span.small.muted', `${x.have} of ${x.total} cards obtained.`), ' ',
        el('button.btn.tiny.ghost', { 'data-act': 'complete-codex', onclick: () => { close(); router.go('codex', { page: 'region', id: x.name }); } }, 'Open in Codex')))));
}

// The labels a pull carries (GDD 8.2.2): one on its face-down tile, all of them in the summary.
// Text and symbol together, never colour alone; no palette rarity cues.
const PULL_TAGS = [
  ['isNew', '✨ New card', 'gold', 'Your first copy of this card ever'],
  ['newPalette', '🎨 New palette', 'gold', 'The first copy you have held in this palette'],
  ['eventPalette', '🏮 Event palette', 'gold', 'A limited palette of an event, carried only by its Event Booster Pack'],
  ['reacquired', '↩ Reacquired', '', 'You owned this card before and had recycled every copy'],
  ['duplicate', '⧉ Duplicate', '', 'You already owned a copy of this card'],
  ['protected', '🛡 Protected', '', 'Gold-or-higher copies are protected from recycling on arrival'],
];
function revealTag(c) {
  const t = PULL_TAGS.find(([k]) => c[k] && k !== 'duplicate' && k !== 'protected');
  if (t) return el('span.pill.small.rv-tag' + (t[2] ? '.' + t[2] : ''), { hidden: true }, t[1]);
  return c.foil ? el('span.pill.tear.small.rv-tag', { hidden: true }, 'HOLO') : null;
}
const pullPills = (c) => PULL_TAGS.filter(([k]) => c[k]).map(([, label, cls, tip]) => el('span.pill.small' + (cls ? '.' + cls : ''), { 'data-tip': tip, 'data-pull-tag': '' }, label));

// Fixed starter products (GDD 8.2, 19.3: paid fixed starters stay separate from the free one).
function starterTile(d, ctx) {
  const A = store.acct();
  const cards = practiceDeck(d.id);
  const t = deckTypeCounts(cards);
  const bought = A.purchases.some((p) => p.product === 'starter:' + d.id);
  const afford = PG.canAfford(A, PG.PRICES.starterDeck);
  return el('div.product', { 'data-product': `starter:${d.id}` },
    el('div.p-art', { style: { background: 'linear-gradient(160deg,#20372a,#0d1a13)' } }, d.cover),
    el('div.p-body', el('h3', d.name),
      el('div.small.dim', `${d.personality} style · ${d.factions.join(' & ')}`),
      el('div.tiny.muted', C.CARD_TYPES.map((k) => `${k} ${t[k]}`).join(' · ')),
      el('div.row', el('button.btn.small.ghost', { onclick: () => previewDeck(d.name, cards) }, 'Preview list'), el('span.grow'), priceEl(PG.PRICES.starterDeck)),
      el('button.btn' + (bought ? '.ghost' : '.gold'), { disabled: bought || !afford, 'data-buy-starter': d.id, onclick: async () => {
        if (!(await spendGate(PG.PRICES.starterDeck))) return;
        if (!(await confirmBox(`Buy ${d.name} for ${priceText(PG.PRICES.starterDeck)}?`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
        const deck = store.buyStarterProduct(d.id);
        if (deck) { sfx('coin'); toast(`${d.name} added to Saved Decks.`, 'good'); ctx.refresh(); } else toast('That purchase could not be completed.', 'bad');
      } }, bought ? '✓ Owned' : afford ? 'Buy' : 'Not enough currency')));
}
function starterSection(ctx) {
  return el('section.shop-sec', { 'data-section': 'starter' },
    el('h2.sec-title', '🗃️ Starter Decks'),
    el('p.small.muted', 'Fixed, ready-to-play 60-card decks. Each can be bought once; every card is added to your collection and the deck is saved for you.'),
    el('div.shop-grid', PRACTICE_DECKS.map((d) => starterTile(d, ctx))));
}
function previewDeck(name, cards) {
  const rows = Object.entries(cards).map(([id, n]) => ({ c: getCard(id), n })).sort((a, b) => C.CARD_TYPES.indexOf(a.c.type) - C.CARD_TYPES.indexOf(b.c.type) || a.c.name.localeCompare(b.c.name));
  modal({ title: name, body: el('div.deck-list', C.CARD_TYPES.map((t) => { const r = rows.filter((x) => x.c.type === t); return r.length ? [el('h5', `${t} (${r.reduce((a, x) => a + x.n, 0)})`), r.map((x) => el('div.row.nowrap.small', { style: { cursor: 'pointer' }, onclick: () => inspectCard(x.c.id) }, el('b', `${x.n}×`), emoji(x.c.emoji), x.c.name, el('span.grow'), el('span.tiny.muted', x.c.rarity)))] : null; })) });
}

// ---------------------------------------------------------------------------
// Cosmetics (GDD 8.3 / 9.7): collections first, then each kind; details and previews open
// from any tile. Off-sale items show when they return; retired ones only in their collections.
// ---------------------------------------------------------------------------
function cosTile(u, ctx, selected = null) {
  const A = store.acct();
  const pick = selected != null;   // in Cosmetics: select first, then Preview or select again
  const key = `cos:${u.id}`;
  const own = A.unlocks.includes(u.id);
  const av = L.availability(key);
  const afford = PG.canAfford(A, u.source.price);
  const eq = own && isEquipped(A, u);
  const open = () => cosmeticDialog(u.id, { refresh: ctx.refresh });
  return el('div.cos-tile' + (pick ? (selected ? '.on.sel' : '') : own ? '.on' : ''), { 'data-cos': u.id, 'data-owned': String(own) },
    el('button.cos-open', { 'aria-label': `${u.name}: details and preview`, 'aria-pressed': pick ? String(selected) : null, onclick: () => { if (!pick || selected) open(); else { ctx.state.cosSel = u.id; ctx.refresh(); requestAnimationFrame(() => { const n = document.querySelector(`[data-cos="${u.id}"] .cos-open`); if (n) n.focus({ preventScroll: true }); }); } }, ondblclick: open }, cosPreview(u, A)),
    el('b.small', u.name),
    availBadge(key),
    el('div.row', own || !av.onSale ? null : priceEl(u.source.price), el('span.grow'), own ? null : wishButton(key)),
    own ? el('div.row', el('span.pill.good.small', eq ? 'Equipped' : '✓ Owned'), eq ? null : el('button.btn.tiny', { 'data-equip': u.id, onclick: () => { equipCosmetic(u); toast(`Equipped ${u.name}`); ctx.refresh(); } }, 'Equip'))
      : !av.onSale ? null
        : gifts.waiting(key) ? el('span.pill.tear.small', { 'data-tip': 'A friend sent you this: open it in your Mailbox' }, '🎁 In your Mailbox')
          : el('div.row', el('button.btn.small' + (afford ? '.gold' : ''), { disabled: !afford, 'data-buy-cos': u.id, onclick: () => buyCosmetic(u, ctx.refresh) }, afford ? 'Buy' : 'Not enough'), giftButton(key, { label: '🎁', cls: '.ghost.tiny' })));
}
const SORTS = [['catalog', 'Catalog order'], ['new', 'Newest first'], ['low', 'Price: low to high'], ['high', 'Price: high to low'], ['name', 'Name']];
// Contextual balances (13.6): each Shop destination shows the currencies it takes.
const SHOP_BALANCES = { packs: ['fabric', 'godhead'], archive: ['godhead'], cosmetics: ['context'], audio: ['context'], featured: ['fabric', 'context', 'godhead'], new: ['fabric', 'context', 'godhead'] };
function sortKeys(list, sort, nameOf, keyOf, priceOf) {
  const out = [...list];
  if (sort === 'new') out.sort((a, b) => L.releasedAt(keyOf(b)) - L.releasedAt(keyOf(a)));
  else if (sort === 'low') out.sort((a, b) => priceRank(priceOf(a)) - priceRank(priceOf(b)));
  else if (sort === 'high') out.sort((a, b) => priceRank(priceOf(b)) - priceRank(priceOf(a)));
  else if (sort === 'name') out.sort((a, b) => tx(nameOf(a)).localeCompare(tx(nameOf(b))));
  return out;
}
const sortSelect = (ctx) => el('select.field.small', { 'aria-label': 'Sort', 'data-sort': '', onchange: (e) => { ctx.state.sort = e.target.value; ctx.refresh(); } },
  SORTS.map(([v, l]) => el('option', { value: v, selected: (ctx.state.sort || 'catalog') === v }, l)));
// GDD E.13: the categories as separate previews with their names beneath (Card backs, Profile
// frames, Banners, …). Selecting an item and "Preview" shows it on its destination; previewing
// never changes ownership or what is equipped. "Owned only" narrows the selection.
function cosmetics(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const forSale = PG.UNLOCKABLES.filter((u) => u.source.type === 'shop');
  const FIRST = ['cardBack', 'frame', 'banner'];   // the atlas leads with these three
  const kinds = [...FIRST, ...Object.keys(PG.UNLOCK_KINDS).filter((k) => !FIRST.includes(k))].filter((k) => forSale.some((u) => u.kind === k)).concat('collections');
  state.kind = kinds.includes(state.kind) ? state.kind : (kinds.includes('cardBack') ? 'cardBack' : kinds[0]);
  const sample = (k) => { const of = forSale.filter((u) => u.kind === k); return of.find((u) => isEquipped(A, u)) || of.find((u) => A.unlocks.includes(u.id)) || of[0]; };
  const cats = el('div.cs-cats', { role: 'tablist', 'aria-label': 'Cosmetic categories' }, kinds.map((k) => {
    const u = k === 'collections' ? null : sample(k);
    return el('button.cs-cat' + (k === state.kind ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(k === state.kind), 'data-cos-kind': k, onclick: () => { state.kind = k; state.cosSel = null; refresh(); } },
      // Kinds whose preview is a performance (finales, voices, decorations) show their icon here.
      el('span.cs-prev', !u ? el('div.cos-prev.cs-col', '❖') : ['finale', 'announcer', 'decor'].includes(k) ? el('div.cos-prev.cs-col', u.icon || PG.UNLOCK_KINDS[k].slice(0, 1)) : cosPreview(u, A, true)),
      el('span.cs-name', k === 'collections' ? 'Collections' : PG.UNLOCK_KINDS[k] || k));
  }));
  if (state.kind === 'collections') {
    return el('div.col.cs-wrap', cats,
      el('p.small.muted', 'Coordinated sets of cosmetics, sold one by one or together: a bundle’s price leaves out what you already own. Cosmetics never change gameplay.'),
      L.COLLECTIONS.map((c) => collectionCard(c.id, { refresh })));
  }
  let list = forSale.filter((u) => u.kind === state.kind && (A.unlocks.includes(u.id) || L.availability(`cos:${u.id}`).state !== 'retired'));
  if (state.ownedOnly) list = list.filter((u) => A.unlocks.includes(u.id));
  else if (state.hideOwned) list = list.filter((u) => !A.unlocks.includes(u.id));
  list = sortKeys(list, state.sort, (u) => u.name, (u) => `cos:${u.id}`, (u) => u.source.price);
  const sel = list.find((u) => u.id === state.cosSel) || list[0] || null;
  return el('div.col.cs-wrap', cats,
    el('div.row.small', state.ownedOnly ? null : hideOwned(ctx, refresh), el('span.grow'), sortSelect(ctx)),
    list.length ? el('div.cos-grid', list.map((u) => cosTile(u, ctx, sel && u.id === sel.id))) : el('div.empty', state.ownedOnly ? 'You own nothing of this kind yet.' : 'You own everything here.'),
    el('p.small.muted', 'Cosmetics never change gameplay. Buying never changes what you have equipped: equip here or in Profile → Customize.'),
    el('div.atlas-foot.cs-foot',
      el('button.atlas-link' + (state.ownedOnly ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': String(!!state.ownedOnly), 'data-owned-only': '', onclick: () => { state.ownedOnly = !state.ownedOnly; state.cosSel = null; refresh(); } }, 'Owned only'),
      el('span.grow'),
      sel ? el('span.cs-selname', sel.name) : null,
      el('button.atlas-go', { 'data-act': 'cos-preview', disabled: !sel, onclick: () => sel && cosmeticDialog(sel.id, { refresh }) }, 'Preview')));
}

// ---------------------------------------------------------------------------
// Audio (GDD 8.4, 10.7): albums and audiobooks; previews play through the Radio.
// ---------------------------------------------------------------------------
function audioTile(m, ctx) {
  const A = store.acct();
  const key = `audio:${m.id}`;
  const own = radio.owned(m.id);
  const price = K.mediaPrice(m);
  const av = L.availability(key);
  const kind = m.chapters ? `Audiobook · ${m.chapters.length} chapters` : m.tracks ? `Album · ${m.tracks.length} tracks` : `Single · ${Math.round(trackDuration(m) / 60)} min`;
  const cover = m.cover || { icon: '🎵', css: 'linear-gradient(135deg,#2a2040,#6b4fa8)' };
  return el('div.product', { 'data-product': key },
    el('div.p-art', { style: { background: cover.css } }, cover.icon),
    el('div.p-body', el('div.row', el('h3.grow', m.title), availBadge(key)), el('div.small.dim', `${m.author || m.artist || 'The Knotwood Ensemble'} · ${kind}`), m.desc ? el('p.small.muted', m.desc) : null, el('span.grow'),
      el('div.row',
        m.tracks && m.tracks.length ? el('button.btn.small.ghost', { onclick: () => { radio.playTrack(m.tracks[0]) || toast('Previews play once the album is yours; sample the free soundtrack in Radio.', 'warn'); } }, '▶ Sample') : null,
        el('span.grow'), own ? el('span.pill.good', '✓ In your Radio') : priceEl(price), own ? null : wishButton(key)),
      el('div.row', av.onSale ? giftButton(key) : null, el('span.grow'), own ? null : !av.onSale ? el('span.small.muted', availText(key)) : gifts.waiting(key) ? el('span.pill.tear', { 'data-tip': 'A friend sent you this: open it in your Mailbox' }, '🎁 In your Mailbox') : el('button.btn.gold', { disabled: !PG.canAfford(A, price), onclick: async () => {
        if (!(await spendGate(price))) return;
        if (!(await confirmBox(`Buy ${m.title} for ${priceText(price)}? It is added to your Radio library.`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
        if (store.buyMedia({ ...m, source: { ...m.source, price } })) { sfx('coin'); toast(`${m.title} added to your Radio.`, 'good'); ctx.refresh(); } else toast(store.spendProblem(price) || 'Not enough currency.', 'bad');
      } }, PG.canAfford(A, price) ? 'Buy' : 'Not enough currency'))));
}
function audio(ctx) {
  const { state, refresh } = ctx;
  let items = K.shopKeys().filter((k) => k.startsWith('audio:')).map((k) => K.product(k).m);
  if (state.hideOwned) items = items.filter((m) => !radio.owned(m.id));
  items = sortKeys(items, state.sort, (m) => m.title, (m) => `audio:${m.id}`, (m) => K.mediaPrice(m));
  const earned = K.earnedMedia();
  return el('div.col',
    el('div.row.small', hideOwned(ctx, refresh), el('span.grow'), sortSelect(ctx)),
    items.length ? el('div.shop-grid', items.map((m) => audioTile(m, ctx))) : el('div.empty', 'You own everything here.'),
    // Announcer voices (8.4) are sold with the other audio and equipped in Profile → Customize.
    el('div.panel', { 'data-audio-announcers': '' }, el('div.panel-title', '📣 Announcer voices'), el('p.small.muted', 'The voice of turn, alert and result announcements. Preview any voice; equip it here or in Profile → Customize.'),
      el('div.cos-grid', PG.UNLOCKABLES.filter((u) => u.kind === 'announcer' && u.source.type === 'shop').map((u) => cosTile(u, ctx)))),
    earned.length ? el('div.panel', el('div.panel-title', '🔒 Earned, not sold'), el('p.small.muted', 'These are unlocked through play and cannot be bought:'),
      el('div.row', earned.map((m) => el('span.pill' + (radio.owned(m.id) ? '.good' : ''), `${radio.owned(m.id) ? '✓ ' : ''}${m.title} · ${m.source.type === 'level' ? 'Player level ' + m.source.level : m.source.type === 'quest' ? 'quest reward' : 'Award'}`)))) : null);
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
  state.sub = state.sub || (params.sub === 'purchases' ? 'all' : params.sub) || 'all';
  const subs = el('div.chipset', [['all', '🧾 Transactions'], ['sent', '🎁 Gifts sent'], ['received', '📬 Gifts received'], ['spending', '🛡️ Spending controls']].map(([id, label]) => el('button.chip' + (state.sub === id ? '.on' : ''), { 'data-hsub': id, onclick: () => { state.sub = id; refresh(); } }, label)));
  if (state.sub === 'spending') return el('div.col', subs, spendingPanel(refresh));
  if (state.sub !== 'all') return el('div.col', subs, giftHistory(state.sub));
  return el('div.col', subs, transactions(ctx));
}
// Shop History (L.6–L.7): every committed transaction once, newest first, searchable by card
// name, Card ID, reference, type or date, filtered by category and date range; a row expands
// to its exact receipt. Private to this account; filters and the open row survive Back.
function transactions(ctx) {
  const { state, params } = ctx;
  const H = state.hist || (state.hist = { cat: 'all', q: '', from: '', to: '', open: params.ref || null, shown: 60 });
  const all = SH.entries(store.acct());
  const N = SH.counts(all);
  const list = el('div.col.sh-list', { style: { gap: '4px' } });
  const dayStart = (d) => (d ? new Date(d + 'T00:00:00').getTime() : null);
  const dayEnd = (d) => (d ? new Date(d + 'T23:59:59.999').getTime() : null);
  const cname = (id) => (getCard(id) || {}).name || id;
  const amounts = (parts, sign) => (parts || []).map((p) => el('span.sh-amt', sign, money(p.cur, p.n)));
  const copyRowEl = (c) => el('div.row.nowrap.small.sh-copy', el('span.v-thumb', { html: cardArt(getCard(c.id), c.v) }), el('span.grow', el('b', cname(c.id)), ' ', el('span.muted', (variantInfo(c.v) || {}).name || '')), c.pid ? el('code.tiny', c.pid) : null, c.level ? el('span.tiny.muted', ` Lv ${c.level}`) : null);
  const draw = () => {
    const rows = SH.filter(all, { cat: H.cat, q: H.q, from: dayStart(H.from), to: dayEnd(H.to) });
    list.replaceChildren();
    if (!all.length) { list.appendChild(el('div.empty', el('span.big', '🧾'), 'No transactions yet. Purchases, redemptions, openings, wishes, trades, recycling and refunds appear here.')); return; }
    if (!rows.length) { list.appendChild(el('p.small.muted', { 'data-sh-none': '' }, 'Nothing matches these filters.')); return; }
    for (const e of rows.slice(0, H.shown)) {
      const open = H.open === e.ref;
      const head = el('button.sh-head.row.nowrap', { 'aria-expanded': String(open), onclick: () => { H.open = open ? null : e.ref; draw(); } },
        el('span.tiny.muted.sh-when', fmtDateTime(e.at)), el('span.grow', e.title), amounts(e.spent, '−'), amounts(e.earned, '+'), el('span.pill.tiny', e.status));
      const body = open ? el('div.sh-body.small',
        e.detail.length ? el('div', e.detail.join(' · ')) : null,
        e.gave && e.gave.length ? el('div', el('div.tiny.muted', e.cat === 'recycling' ? 'Copies recycled' : 'You gave'), e.gave.map(copyRowEl)) : null,
        e.items.length ? el('div', el('div.tiny.muted', e.cat === 'openings' || e.cat === 'trading' ? 'You received' : 'Items'), e.items.map(copyRowEl)) : null,
        el('div.row.nowrap.tiny', el('span.muted', 'Reference '), el('code', e.ref), el('button.btn.tiny.ghost', { 'aria-label': 'Copy the reference', onclick: () => { try { navigator.clipboard.writeText(e.ref); toast('Reference copied.'); } catch { /* no clipboard */ } } }, '⧉'),
          e.link ? el('button.atlas-link.small', { 'data-sh-link': e.link, onclick: () => { H.open = e.link; H.cat = 'all'; H.q = ''; search.value = ''; draw(); const n = list.querySelector(`[data-sh-ref="${e.link}"]`); if (n && n.scrollIntoView) n.scrollIntoView({ block: 'center' }); } }, 'Linked receipt') : null),
        el('p.tiny.muted', 'Keep this reference for support. Codes are shown masked; nothing here is visible to anyone else.')) : null;
      list.appendChild(el('div.panel.sh-row' + (open ? '.open' : ''), { 'data-sh-ref': e.ref, 'data-sh-cat': e.cat }, head, body));
    }
    if (rows.length > H.shown) list.appendChild(el('button.atlas-link', { 'data-act': 'sh-more', onclick: () => { H.shown += 60; draw(); } }, `Show more (${rows.length - H.shown} left)`));
  };
  const search = el('input.field', { type: 'search', 'data-sh-search': '', value: H.q, placeholder: 'Search by card, Card ID, reference or type', oninput: (e) => { H.q = e.target.value; draw(); } });
  const date = (k, label) => el('label.small', label, ' ', el('input.field', { type: 'date', value: H[k], 'data-sh-date': k, onchange: (e) => { H[k] = e.target.value; draw(); } }));
  const cats = el('div.row.wrap.sh-cats', SH.CATEGORIES.map(([k, label]) => el('button.atlas-link' + (H.cat === k ? '.on' : ''), { 'data-sh-tab': k, onclick: () => { H.cat = k; for (const b of cats.children) b.classList.toggle('on', b.dataset.shTab === k); draw(); } }, `${label} ${N[k] ? `(${N[k]})` : ''}`.trim())));
  draw();
  return el('div.col', { 'data-shop-history': all.length, style: { gap: '10px' } }, cats, el('div.row.wrap', search, date('from', 'Since'), date('to', 'Until')), list);
}

// ---------------------------------------------------------------------------
// Archive (GDD 8.13, E.58): retired Event Booster Packs and starter decks, permanently, for
// Pieces of Godhead. Nothing in it changes what you own or what is legal to play.
// ---------------------------------------------------------------------------
function archive(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const keys = store.archiveProducts();
  const soon = store.rotationSoon();
  state.aqty = state.aqty || 1;
  const tile = (key) => {
    const isPack = key.startsWith('pack:event:');
    const theme = isPack ? key.slice(11) : null;
    const d = isPack ? null : PRACTICE_DECKS.find((x) => x.id === key.slice(8));
    const unit = isPack ? PG.PRICES.archivePack : PG.PRICES.archiveStarter;
    const price = isPack ? { godhead: unit.godhead * state.aqty } : unit;
    const owned = !isPack && A.purchases.some((p) => p.product === key || p.product === 'archive:' + key);
    const afford = PG.canAfford(A, price);
    const av = availability(key);
    const name = isPack ? store.packLabel('event:' + theme) : `Starter deck: ${d.name}`;
    return el('div.product', { 'data-archive': key },
      el('div.p-art', { style: { height: isPack ? '214px' : null } }, isPack ? packArt('event', theme) : d.cover),
      el('div.p-body', el('h3', name),
        el('p.small.dim', isPack ? `12 cards, with the ${EVENT_THEMES[theme].name} Event palette in half of them, as when it was on sale.` : `${d.personality} style · ${d.factions.join(' & ')}. A fixed 60-card deck.`),
        el('p.tiny.muted', `Released ${fmtDateTime(L.releasedAt(key))}. ${av.state === 'offseason' && av.from ? `Back in Packs on ${fmtDateTime(av.from)}.` : 'Retired from Packs.'}`),
        el('span.grow'),
        el('div.row', priceEl(price), el('span.grow'),
          isPack ? el('button.btn.small.ghost', { 'data-act': 'pack-pool', onclick: () => poolDialog(store.PACKS.event, theme) }, '📜 Cards') : el('button.btn.small.ghost', { onclick: () => previewDeck(d.name, practiceDeck(d.id)) }, 'Preview list'),
          el('button.btn.gold', { disabled: owned || !afford, 'data-buy-archive': key, onclick: async () => {
            if (!(await spendGate(price))) return;
            if (!(await confirmBox(`Buy ${isPack && state.aqty > 1 ? state.aqty + ' × ' : ''}${name} for ${priceText(price)}?`, { yes: 'Buy', title: 'Confirm purchase' }))) return;
            if (store.buyArchive(key, state.aqty)) { sfx('coin'); toast(isPack ? `${state.aqty} × ${name} added to your packs.` : `${d.name} added to Saved Decks.`, 'good'); refresh(); }
            else toast(store.spendProblem(price) || 'That purchase could not be completed.', 'bad');
          } }, owned ? '✓ Owned' : afford ? 'Buy' : 'Not enough'))));
  };
  return el('div.col', { 'data-archive-view': '', style: { gap: '14px' } },
    el('p.small.muted', 'Products leave Packs at a seasonal rotation and stay here for good, bought with Pieces of Godhead from Competitive play. Boosters cost 600 and starter decks 2,400. What you already own, and what is legal to play, never changes with a rotation.'),
    keys.length ? el('div', el('div.row', el('span.small', 'Boosters at a time:'), [1, 3, 5].map((n) => el('button.chip' + (state.aqty === n ? '.on' : ''), { onclick: () => { state.aqty = n; refresh(); } }, '×' + n))), el('div.shop-grid', { style: { marginTop: '8px' } }, keys.map(tile)))
      : el('div.panel', { 'data-archive-empty': '' }, el('p', { style: { margin: 0 } }, 'Nothing has retired yet. While Knots In Thoughts is the only released set, the Archive stays empty until an Event Booster Pack or a starter deck leaves Packs.')),
    soon.length ? el('div.panel', { 'data-rotation': '' }, el('div.panel-title', '🗓️ Coming to the Archive'),
      soon.map((x) => el('div.row.small', el('span.grow', x.key.startsWith('pack:event:') ? store.packLabel('event:' + x.key.slice(11)) : x.key), el('span.muted', `from ${fmtDateTime(x.at)}`)))) : null);
}
const VIEWS = { featured: featuredView, new: newView, packs, cosmetics, archive, audio, wishlist, redeem: redeemTab, history };
