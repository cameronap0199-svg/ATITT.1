// Shop → Trading Hub (GDD 8.12–8.12.6, I.1, E.14–E.16, E.61–E.68): Marketplace, Auction Ring,
// My Listings, Offers, Friend Trading, Trade History and Wishlist & Matches.
//
// Every copy is shown exactly: card, palette, public copy ID, level and stamp, with its record.
// System Collector listings are always labelled as AI; prices are Ethereal Essence. Buying,
// listing, offering and bidding each go through a review that states the exact terms, the
// warnings and the Essence available and held, and nothing is ever settled without the player.
import { el, fmt, toast, modal, confirmBox, tabs, timeAgo, fmtDateTime } from '../ui.js';
import { crossing } from '../motion.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as net from '../net.js';
import * as T from '../trading.js';
import * as M from '../../../shared/market.js';
import * as AUC from '../../../shared/auction.js';
import * as W from '../../../shared/wallet.js';
import * as CP from '../../../shared/copies.js';
import * as XC from '../../../shared/collector.js';
import * as C from '../../../shared/constants.js';
import { getCard, allCards } from '../../../shared/cards/index.js';
import { variantInfo, variantsOf, copyPublicId, ORIGINS, parseId, normCategory } from '../../../shared/cardVariants.js';
import { cardArt } from '../art.js';
import { inspectCard } from '../cardView.js';
import { categoryPill, stampBadge, copyRow, copyRecord } from '../copiesUi.js';
import { money, balances } from '../walletUi.js';

const TABS = ['market', 'auction', 'listings', 'offers', 'friends', 'history', 'wishlist'];
const A = () => store.acct();
const ess = (n) => money('essence', n);
const cardName = (id) => (getCard(id) || {}).name || id;
const H = 3600e3;

export default {
  autoRefresh: () => { const a = document.activeElement; return !(a && a.matches && a.matches('input, select, textarea')); },
  landingTab: (entry) => entry.params.tab || 'market',
  render(ctx) {
    const { state, params, refresh } = ctx;
    if (!state.tab) state.tab = TABS.includes(params.tab) ? params.tab : 'market';
    if (params.card && !state.cardApplied) { state.cardApplied = true; state.q = getCard(params.card) ? getCard(params.card).name : ''; }
    T.tick();
    const off = T.onTrading(() => { if (state.tab === 'auction') return; /* the ring redraws itself each second */ if (!document.activeElement || !document.activeElement.matches('input, select, textarea')) refresh(); });
    ctx.cleanup(off);
    const offNet = net.onStatus(() => refresh());
    ctx.cleanup(offNet);
    const m = M.ensureMarket(A());
    const openOffers = XC.pending(A()).length + m.offers.filter((o) => o.state === 'countered').length + T.live.offers.filter((o) => o.state === 'pending' && o.to === A().friendCode).length;
    const t = tabs([
      { id: 'market', label: 'Marketplace', icon: '⚖️' },
      { id: 'auction', label: 'Auction Ring', icon: '🔨' },
      { id: 'listings', label: 'My Listings', icon: '🏷️', badge: M.activeListings(A()).length || null, sep: true },
      { id: 'offers', label: 'Offers', icon: '🤝', badge: openOffers || null },
      { id: 'friends', label: 'Friend Trading', icon: '👥' },
      { id: 'history', label: 'Trade History', icon: '🧾', sep: true },
      { id: 'wishlist', label: 'Wishlist & Matches', icon: '💜' },
    ], state.tab, (id) => { state.tab = id; refresh(); });
    const VIEWS = { market, auction, listings, offers, friends, history, wishlist };
    const held = W.reserved(A(), 'essence');
    return el('div',
      el('div.screen-head', el('h1', 'Trading Hub'), el('span.crumb', 'Shop · trade, buy and bid with Ethereal Essence'), el('span.grow'),
        el('span.pill.small' + (T.online() ? '.good' : ''), { 'data-trade-online': String(T.online()), 'data-tip': T.online() ? 'Connected: other players’ listings, offers, Friend Trading and the global Auction Ring are available.' : 'Offline: the System Collector, its AI buyers and your own Auction Ring work here. Connect in Settings → Account & Social to trade with other players.' }, T.online() ? `🌐 ${net.serverName()}` : '📴 Offline'),
        balances(['essence']), held ? el('span.small.muted', { 'data-held': held }, `${fmt(held)} held`) : null,
        el('button.btn.small.ghost', { onclick: () => router.go('shop') }, '← Shop')),
      t.node, el('div', { style: { marginTop: '14px' } }, VIEWS[state.tab](ctx)));
  },
};

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
function thumb(id, v) { return el('span.v-thumb', { html: cardArt(getCard(id), v) }); }
function copyLine(c) {
  const v = variantInfo(c.v);
  const L = c.level || CP.levelOf(c.xp || 0, (getCard(c.id) || {}).rarity).level;
  return el('div.row.nowrap.small', thumb(c.id, c.v), el('span.grow', el('b', cardName(c.id)), ' ', categoryPill(v), el('div.tiny.muted', `${v ? v.name : c.v} · Level ${L}`, c.sn != null ? ' · ' : '', c.sn != null ? el('code', copyPublicId(c)) : null)), stampBadge(L));
}
function askEl(ask) {
  if (!ask) return null;
  if (ask.essence) return ess(ask.essence);
  return el('span.small', { 'data-ask-cards': ask.cards.length }, '🔁 ', ask.cards.length > 1 ? 'One of: ' : 'Wants ', ask.cards.map((a, i) => [i ? '; ' : '', el('b', cardName(a.id)), a.v ? ` (${(variantInfo(a.v) || {}).name || a.v} only)` : ' (any palette)']));
}
const sellerEl = (row, compact = false) => (row.system
  ? el('span.pill.tiny.ai', { 'data-tip': `${M.SYSTEM_NAME}: an AI vendor, not a player. ${M.PROFILES[row.profile] ? M.PROFILES[row.profile].name + ' — ' + M.PROFILES[row.profile].text : ''}` }, '🤖 ', M.SYSTEM_NAME, !compact && row.profile && M.PROFILES[row.profile] ? ' · ' + M.PROFILES[row.profile].name : '')
  : el('span.pill.tiny', '👤 ', row.seller));
const left = (t) => { const ms = t - Date.now(); if (ms <= 0) return 'ending'; const h = Math.floor(ms / H); return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : h ? `${h}h ${Math.floor((ms % H) / 60000)}m left` : `${Math.ceil(ms / 60000)}m left`; };
function simText(sim) {
  if (!sim) return null;
  const k = M.HISTORY_CLASSES.find((x) => x.id === sim.cls);
  return el('div.tiny.muted', { 'data-sim': sim.cls }, `Simulated history (System Collector): ${k ? k.name : sim.cls} · ${fmt(sim.battles)} battles · ${fmt(sim.owners)} prior owners`);
}
// Free, unprotected copies, optionally of chosen cards; pick one or several.
function pickCopies({ title, filter = () => true, multi = false, note = null, allowListed = null }) {
  const a = A();
  const list = CP.allCopies(a).filter((cp) => !cp.fav && (!cp.lock || (allowListed && cp.lock.ref === allowListed)) && filter(cp)).sort((x, y) => cardName(x.id).localeCompare(cardName(y.id)) || (y.xp || 0) - (x.xp || 0));
  const chosen = new Set();
  let q = '';
  const box = el('div.pick-list', { 'data-pick-copies': '' });
  const draw = () => {
    box.replaceChildren();
    const s = q.trim().toLowerCase();
    const shown = list.filter((cp) => !s || cardName(cp.id).toLowerCase().includes(s) || copyPublicId(cp).toLowerCase().includes(s)).slice(0, 80);
    if (!shown.length) box.appendChild(el('p.small.muted', list.length ? 'No copy matches.' : 'You have no free, unprotected copy that fits. Favourite copies must be unfavourited first.'));
    const pick = (c, on) => { if (!multi) chosen.clear(); if (on) chosen.add(c.uid); else chosen.delete(c.uid); draw(); };
    for (const cp of shown) {
      const row = copyRow(cp, { readOnly: true, selected: chosen.has(cp.uid), select: pick });
      // The whole row picks the copy, not only its checkbox.
      row.addEventListener('click', (e) => { if (!e.target.closest('input, button, a, summary')) pick(cp, !chosen.has(cp.uid)); });
      row.style.cursor = 'pointer';
      box.appendChild(row);
    }
  };
  draw();
  const search = el('input.field', { type: 'search', placeholder: 'Search your copies by name or ID', oninput: (e) => { q = e.target.value; draw(); } });
  return modal({ title, body: el('div', note ? el('p.small.muted', note) : null, search, box), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: multi ? 'Use selected' : 'Choose', value: 'ok', cls: 'gold' }] })
    .then((v) => (v === 'ok' ? [...chosen] : null));
}
const warnList = (warnings) => (warnings && warnings.length ? el('div.val-list', { 'data-trade-warn': warnings.length }, warnings.map((w) => el('span.w', (w.kind === 'event' ? '✦ ' : '⚠ ') + w.text))) : null);
const balanceNote = (spend = 0) => el('p.small.muted', 'Ethereal Essence available: ', ess(W.available(A(), 'essence')), spend ? [' · after: ', ess(Math.max(0, W.available(A(), 'essence') - spend))] : null, W.reserved(A(), 'essence') ? ` · ${fmt(W.reserved(A(), 'essence'))} held for open offers and bids` : '');
// replaceChildren takes nodes only; el() also flattens arrays and drops nulls.
const fill = (node, ...kids) => node.replaceChildren(...el('div', ...kids).childNodes);
const tid = () => `tx${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ---------------------------------------------------------------------------
// Marketplace (8.12, 8.12.1, E.14, E.61)
// ---------------------------------------------------------------------------
function rows(state) {
  const sys = M.systemRows(A());
  const players = T.live.market.filter((L) => !L.mine).map((L) => ({ lid: L.lid, id: L.copy.id, v: L.copy.v, level: L.copy.level, xp: L.copy.xp, ask: L.ask, seller: L.seller, system: false, copy: L.copy, at: L.at, ends: L.ends, rev: L.rev, sim: L.copy.sim }));
  return [...players, ...sys];
}
function market(ctx) {
  const { state, refresh } = ctx;
  const f = state.f || (state.f = { q: state.q || '', rarity: '', type: '', seller: 'all', kind: 'all', sort: 'new', wish: false, variant: '' });
  if (T.online() && Date.now() - T.live.marketAt > 30000 && !state.loading) { state.loading = true; T.refreshMarket().catch(() => {}).finally(() => { state.loading = false; }); }
  let list = rows(state);
  const q = f.q.trim().toLowerCase();
  const pq = parseId(f.q.trim());
  const wishes = M.ensureMarket(A()).wish.filter((w) => w.active && !M.wishProgress(A(), w).done);
  list = list.filter((r) => {
    const c = getCard(r.id);
    if (!c) return false;
    if (q && !(c.name.toLowerCase().includes(q) || (pq && pq.cardId === r.id))) return false;
    if (f.rarity && c.rarity !== f.rarity) return false;
    if (f.type && c.type !== f.type) return false;
    if (f.variant && (variantInfo(r.v) || {}).category !== normCategory(f.variant)) return false;
    if (f.seller === 'system' && !r.system) return false;
    if (f.seller === 'players' && r.system) return false;
    if (f.kind === 'essence' && !r.ask.essence) return false;
    if (f.kind === 'cards' && !r.ask.cards) return false;
    if (f.wish && !wishes.some((w) => M.wishMatches(w, r))) return false;
    return true;
  });
  const price = (r) => (r.ask.essence || M.askValue(r.ask));
  const sorts = { new: (a, b) => b.at - a.at, low: (a, b) => price(a) - price(b), high: (a, b) => price(b) - price(a), level: (a, b) => b.level - a.level, ending: (a, b) => a.ends - b.ends };
  list.sort(sorts[f.sort] || sorts.new);
  const shown = list.slice(0, state.more || 40);
  const sel = (key, opts) => el('select.field.small', { 'aria-label': key, onchange: (e) => { f[key] = e.target.value; state.more = 0; refresh(); } }, opts.map(([v, l]) => el('option', { value: v, selected: f[key] === v }, l)));
  const active = Object.entries(f).filter(([k, v]) => k !== 'q' && k !== 'sort' && v && v !== 'all').length;
  if (!shown.some((r) => r.lid === state.msel)) state.msel = shown[0] ? shown[0].lid : null;
  const cur = shown.find((r) => r.lid === state.msel) || null;
  let timer = 0;
  // E.14: search and filters above a list of card, level, seller and price; the selected exact
  // copy on the right; available and reserved Essence below; Make Offer at the lower right.
  const table = el('table.tm-table', { 'data-market': list.length },
    el('thead', el('tr', el('th', 'Card'), el('th', 'Level'), el('th', 'Seller'), el('th', 'Price'), el('th', ''))),
    el('tbody', shown.map((r) => marketRow(r, r.lid === state.msel, () => { state.msel = r.lid; refresh(); }, () => detail(r, ctx)))));
  return el('div.tm-wrap',
    el('div.tm-main',
      el('div.tm-tools',
        el('input.field.tm-search', { type: 'search', 'data-market-search': '', placeholder: 'Search cards', 'aria-label': 'Card name or ID (KIT…)', value: f.q, oninput: (e) => { f.q = e.target.value; clearTimeout(timer); timer = setTimeout(() => refresh(), 250); } }),
        el('details.tm-filters', { open: state.filtersOpen || null, ontoggle: (e) => { state.filtersOpen = e.target.open; } },
          el('summary', active ? `Filters (${active})` : 'Filters'),
          el('div.row.wrap.trade-filters',
            sel('rarity', [['', 'Any rarity'], ...C.RARITIES.map((r) => [r, r])]),
            sel('type', [['', 'Any type'], ...C.CARD_TYPES.map((x) => [x, x])]),
            sel('variant', [['', 'Any palette'], ['Palette', 'Regular palettes'], ['Event', 'Event palettes']]),
            sel('seller', [['all', 'All sellers'], ['system', 'System Collector'], ['players', 'Players']]),
            sel('kind', [['all', 'Sale or exchange'], ['essence', 'For Essence'], ['cards', 'For cards']]),
            el('label.small', el('input', { type: 'checkbox', checked: f.wish, onchange: (e) => { f.wish = e.target.checked; refresh(); } }), ' Wishlist matches'))),
        el('span.grow'),
        sel('sort', [['new', 'Newest'], ['low', 'Lowest price'], ['high', 'Highest price'], ['level', 'Highest level'], ['ending', 'Ending soon']])),
      el('p.tm-note', `${fmt(list.length)} listings`, T.online() ? ` · ${fmt(T.live.market.length)} from players on ${net.serverName()}` : ' · connect to a game server to see other players’ listings', ' · System Collector listings are AI and last 12–72 hours.'),
      list.length ? table : el('div.empty', 'No listing matches these filters.'),
      list.length > shown.length ? el('button.atlas-link', { onclick: () => { state.more = (state.more || 40) + 40; refresh(); } }, `Show more (${fmt(list.length - shown.length)})`) : null),
    cur ? marketPreview(cur, ctx) : el('div.tm-preview'),
    el('div.atlas-foot.tm-foot',
      el('span.tm-bal', el('span.muted', 'Available'), ess(W.available(A(), 'essence')), el('span.muted', 'Reserved'), ess(W.reserved(A(), 'essence'))),
      el('span.grow'),
      cur && cur.ask.essence ? el('button.atlas-link.gold-link', { 'data-act': 'buy-now', disabled: W.available(A(), 'essence') < cur.ask.essence, onclick: async () => { try { await buyNow(cur); } catch (e) { toast(e.message, 'bad', 4); } refresh(); } }, 'Buy Now') : null,
      cur && cur.ask.cards ? el('button.atlas-link.gold-link', { 'data-act': 'trade-now', disabled: !M.eligibleFor(A(), cur.ask).length, onclick: async () => { try { await tradeNow(cur); } catch (e) { toast(e.message, 'bad', 4); } refresh(); } }, 'Trade Now') : null,
      cur ? el('button.atlas-go', { 'data-act': 'make-offer', onclick: async () => { try { await offerDialog(cur); } catch (e) { toast(e.message, 'bad', 4); } refresh(); } }, 'Make Offer') : null));
}
function marketRow(r, on, pick, open) {
  const c = getCard(r.id);
  const wish = M.ensureMarket(A()).wish.some((w) => w.active && M.wishMatches(w, r));
  return el('tr' + (on ? '.on' : ''), { 'data-listing': r.lid, 'data-system': String(!!r.system), tabindex: 0, onclick: pick, ondblclick: open, onkeydown: (e) => { if (e.key === 'Enter') { if (on) open(); else pick(); } } },
    el('td.tm-card', thumb(r.id, r.v), el('span.tm-name', c.name), wish ? el('span.tm-wish', { 'data-tip': 'Matches your wishlist' }, '♥') : null),
    el('td', fmt(r.level)),
    el('td', r.system ? el('span', { 'data-tip': `${M.SYSTEM_NAME}: an AI vendor, not a player.` }, 'AI trader') : r.seller),
    el('td', askEl(r.ask)),
    el('td.tm-left', left(r.ends).replace(' left', '')));
}
// The selected exact copy (E.14): its art, name, appearance and copy identity.
function marketPreview(r, ctx) {
  const c = getCard(r.id);
  const v = variantInfo(r.v);
  const art = el('button.tm-art', { 'aria-label': `${c.name}: listing details`, onclick: () => detail(r, ctx), html: cardArt(c, r.v) });
  const svg = art.querySelector('svg'); if (svg) svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  return el('div.tm-preview', { 'data-market-preview': r.lid },
    art,
    el('div.tm-pname', c.name),
    el('div.tm-pid', v ? v.name : r.v, el('span.tm-slash', '/'), r.copy && r.copy.sn != null ? copyPublicId(r.copy) : 'New copy on purchase'),
    el('div.tm-pmeta', `${c.rarity} ${c.type} · Level ${r.level}`, ' · ', sellerEl(r, true), ' · ', left(r.ends)),
    simText(r.sim),
    el('button.atlas-link.mint', { 'data-act': 'listing-details', onclick: () => detail(r, ctx) }, 'Listing details'));
}
// Listing detail (E.61): the exact copy and its record, then Buy Now, Trade Now and Make Offer.
function detail(r, ctx) {
  const c = getCard(r.id);
  const v = variantInfo(r.v);
  const value = M.copyValue(c, r.level);
  const isSys = !!r.system;
  const eligible = r.ask.cards ? M.eligibleFor(A(), r.ask) : [];
  const life = r.copy && r.copy.life;
  const body = el('div.trade-detail', { 'data-detail': r.lid },
    el('div.row', el('div.td-art', { html: cardArt(c, r.v) }),
      el('div.grow',
        el('h3', c.name), el('div.small', `${c.rarity} ${c.type}`, ' · ', v ? v.name : r.v, ' ', categoryPill(v)),
        el('div.small', el('b', `Level ${r.level}`), ' ', stampBadge(r.level), r.copy && r.copy.sn != null ? [' · ', el('code', copyPublicId(r.copy))] : ' · a new copy is issued on purchase (Digital Origin)'),
        el('div.small', 'Seller: ', sellerEl(r), ' · listed ', timeAgo(r.at), ' · ', left(r.ends)),
        el('div.small', 'Asking: ', askEl(r.ask)),
        el('div.small.muted', 'Reference value at this level: ', ess(value), isSys ? '' : ' (players price freely)'),
        r.copy ? el('div.tiny.muted', `${ORIGINS[r.copy.o] || ORIGINS.D} · ${r.copy.owners || 1} owner${(r.copy.owners || 1) === 1 ? '' : 's'}`, life && life.matches ? ` · ${fmt(life.matches)} matches · ${fmt(life.wins || 0)} wins` : ' · no recorded matches') : null,
        simText(r.sim),
        el('button.btn.tiny.ghost', { onclick: () => inspectCard(r.id, { mode: 'codex', variant: r.v }) }, '🔍 Inspect card'))),
    balanceNote(r.ask.essence || 0));
  const actions = [{ label: 'Close', value: null, cls: 'ghost' }];
  if (r.ask.essence) actions.push({ label: 'Buy Now', value: 'buy', cls: 'gold', disabled: W.available(A(), 'essence') < r.ask.essence });
  if (r.ask.cards) actions.push({ label: `Trade Now${eligible.length ? '' : ' (no matching copy)'}`, value: 'trade', cls: 'gold', disabled: !eligible.length });
  actions.push({ label: 'Make Offer', value: 'offer' });
  modal({ title: isSys ? 'System Collector listing' : 'Player listing', body, actions }).then(async (act) => {
    try {
      if (act === 'buy') await buyNow(r);
      else if (act === 'trade') await tradeNow(r);
      else if (act === 'offer') await offerDialog(r);
    } catch (e) { toast(e.message, 'bad', 4); }
    ctx.refresh();
  });
}
async function buyNow(r) {
  const price = r.ask.essence;
  const ok = await confirmBox(el('div', el('p', 'Buy ', el('b', cardName(r.id)), ` (Level ${r.level}, ${(variantInfo(r.v) || {}).name || r.v}) for `, ess(price), '?'), balanceNote(price), el('p.small.muted', 'The exact copy keeps its level, palette and history. Gold-or-higher and Level 100 copies arrive favourited.')), { title: 'Buy Now', yes: `Buy for ${fmt(price)}` });
  if (!ok) return;
  if (r.system) {
    const quote = M.sysQuote(A(), r.lid);
    if (quote.error) throw new Error(quote.error);
    const res = store.mutate((a) => M.buySystem(a, r.lid, { tx: tid(), quote }));
    if (res.changed) throw new Error('The price changed. Review it again.');
    if (res.error) throw new Error(res.error);
    toast(`Bought ${cardName(r.id)}. The receipt is in your Mailbox.`, 'good');
  } else {
    await T.buyPlayer(r);
    toast(`Bought ${cardName(r.id)}. It arrives as soon as the server settles it.`, 'good');
  }
}
async function tradeNow(r) {
  const pick = await pickCopies({ title: `Trade for ${cardName(r.id)}`, filter: (cp) => r.ask.cards.some((a) => M.fulfils(cp, a)), note: 'Choose the exact copy to give. Any one of the accepted cards completes the trade.' });
  if (!pick || !pick.length) return;
  const warn = CP.recycleWarnings(A(), pick, A().decks || []);
  const ok = await confirmBox(el('div', el('p', 'Give this copy for ', el('b', cardName(r.id)), ` (Level ${r.level})?`), copyLine(CP.copy(A(), pick[0])), warnList(warn)), { title: 'Trade Now', yes: 'Trade' });
  if (!ok) return;
  if (r.system) {
    const res = store.mutate((a) => M.tradeSystem(a, r.lid, pick[0], { tx: tid() }));
    if (res.error) throw new Error(res.error);
    toast(`Traded for ${cardName(r.id)}. The receipt is in your Mailbox.`, 'good');
  } else {
    await T.buyPlayer(r, { uid: pick[0] });
    toast('Trade sent. It completes as soon as the server settles it.', 'good');
  }
}
// Make Offer (8.12.4): Essence, exact copies or both. The System Collector's trader answers after
// a short delay; a player answers when they choose.
async function offerDialog(r, { prev = null } = {}) {
  const state = { essence: r.ask.essence ? Math.floor(r.ask.essence * 0.9) : 0, uids: [] };
  const P = r.system ? M.PROFILES[r.profile] : null;
  const box = el('div');
  const draw = () => {
    fill(box,
      el('p.small', 'Asking: ', askEl(r.ask), P ? [' · trader: ', el('b', P.name), ` — ${P.text}`] : ''),
      el('label.small', 'Essence you offer ', el('input.field', { type: 'number', min: 0, step: 1, value: state.essence, 'data-offer-essence': '', style: { width: '120px' }, oninput: (e) => { state.essence = Math.max(0, Math.floor(+e.target.value || 0)); } })),
      el('div.small', { style: { marginTop: '8px' } }, el('b', 'Copies you add'), ' ', el('button.btn.tiny', { onclick: async () => { const p = await pickCopies({ title: 'Add copies to your offer', multi: true }); if (p) { state.uids = p; draw(); } } }, '+ Choose copies')),
      state.uids.length ? el('div', state.uids.map((u) => copyLine(CP.copy(A(), u)))) : el('p.tiny.muted', 'No copies added.'),
      el('p.tiny.muted', 'What you offer is reserved until the offer is answered, withdrawn or expires (48 hours). ', r.system ? 'System Collector traders never accept less than the recycling refund and stop negotiating after three offers on one listing.' : 'Players may accept any offer they like.'),
      balanceNote(state.essence));
  };
  draw();
  const go = await modal({ title: `Offer for ${cardName(r.id)}`, body: box, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Send offer', value: 'send', cls: 'gold' }] });
  if (go !== 'send') return;
  if (r.system) {
    const res = store.mutate((a) => M.offerSystem(a, r.lid, { essence: state.essence, uids: state.uids }));
    if (res.error) throw new Error(res.error);
    toast(res.offer.state === 'pending' ? `Offer sent. The ${P.name} answers in about ${P.delay} minute${P.delay === 1 ? '' : 's'}.` : `The ${P.name} ${res.offer.state === 'accepted' ? 'accepted' : res.offer.state === 'countered' ? 'made a counteroffer' : 'declined'}.`, res.offer.state === 'declined' ? 'warn' : 'good', 4);
  } else {
    await T.makeOffer({ lid: r.lid, prev, give: { uids: state.uids, essence: state.essence }, want: { essence: 0 } });
    toast('Offer sent to the seller.', 'good');
  }
}

// ---------------------------------------------------------------------------
// Auction Ring (8.12.5–8.12.6, E.16, E.66–E.68)
// ---------------------------------------------------------------------------
function auction(ctx) {
  const { state } = ctx;
  if (T.online()) { T.watchRing(true); ctx.cleanup(() => T.watchRing(false)); }
  state.bids = state.bids || {};
  const box = el('div');
  const draw = () => {
    if (!T.online()) T.localRing();
    const v = T.ringView();
    const lots = v.lots.filter(Boolean);
    if (!lots.some((l) => l.lot === state.lotSel)) state.lotSel = (lots.find((l) => l.leading) || lots[0] || {}).lot || null;
    const cur = lots.find((l) => l.lot === state.lotSel) || null;
    fill(box,
      el('p.tm-note', v.global ? `The global ring on ${net.serverName()}: every player here can bid. ` : 'Offline: your own ring, where you are the only bidder. ', 'Three standard lots of 2 minutes (any rarity) and two rare lots of 5 minutes (Gold and higher). Recycled copies are auctioned first; the System Collector fills the rest but never bids. No extensions: a lot closes on time.'),
      v.loading ? el('p.small.muted', 'Loading the ring…') : null,
      el('div.ar-row', { 'data-auction': lots.length }, lots.map((l) => lotCard(l, l.lot === state.lotSel, () => { state.lotSel = l.lot; draw(); }))),
      cur ? lotPanel(cur, ctx) : null,
      v.recent && v.recent.length ? el('details.small.ar-recent', el('summary', 'Recent results'), v.recent.map((x) => el('div.row.nowrap.tiny', thumb(x.id, x.v), el('span.grow', `${cardName(x.id)} · Level ${x.level} · ${x.source === 'recycled' ? 'recycled copy' : 'System Collector stock'}`), x.price != null ? ess(x.price) : el('span.muted', 'no bids (disposed)')))) : null);
  };
  draw();
  // Countdowns move every second; a closing lot settles on its fixed time. While a bid field
  // is in use only the clocks move, so typing is never interrupted.
  const iv = setInterval(() => { if (document.activeElement && document.activeElement.matches('[data-bid-input], [data-bid-max]')) { for (const n of box.querySelectorAll('[data-left]')) n.textContent = secs(+n.dataset.closes); return; } draw(); }, 1000);
  ctx.cleanup(() => clearInterval(iv));
  return box;
}
const secs = (closes) => { const s = Math.max(0, Math.ceil((closes - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const lotCloses = (l) => Date.now() + (l.left ?? (l.closes - Date.now()));
// E.16: the tier above each lot, then the card, its name, the clock, the current or opening bid
// and the player's status beneath.
function lotCard(l, on, pick) {
  const c = getCard(l.id);
  const closes = lotCloses(l);
  const status = l.leading ? ['Leading', 'lead'] : l.mine ? ['Outbid', 'out'] : on ? ['Selected', 'sel'] : l.bids ? [`${l.bids} bid${l.bids === 1 ? '' : 's'}`, 'none'] : ['No bid', 'none'];
  const art = el('div.ar-art', { html: cardArt(c, l.v) });
  const svg = art.querySelector('svg'); if (svg) svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  return el('button.ar-lot' + (on ? '.on' : '') + (l.leading ? '.leading' : ''), { 'data-lot': l.lot, 'data-kind': l.kind, 'aria-pressed': on ? 'true' : 'false', onclick: pick },
    el('div.ar-tier' + (l.kind === 'rare' ? '.rare' : ''), l.kind === 'rare' ? 'Gold+' : 'Standard'),
    art,
    el('div.ar-name', c.name),
    el('div.ar-left', { 'data-left': '', 'data-closes': closes }, secs(closes)),
    el('div.ar-price', `${fmt(l.cur == null ? l.open : l.cur)} EE`),
    el('div.ar-status.' + status[1], { 'data-bid-status': l.leading ? 'leading' : l.mine ? 'outbid' : 'none' }, status[0]));
}
// The selected lot (E.16): its copy, the next minimum, an optional maximum, funds and Review Bid.
function lotPanel(l, ctx) {
  const { state } = ctx;
  const c = getCard(l.id);
  const v = variantInfo(l.v);
  const held = W.held(A(), AUC.holdRef(l.lot));
  const keep = state.bids[l.lot] || (state.bids[l.lot] = {});
  const amount = el('input.field', { type: 'number', min: l.next, step: 1, value: keep.amt && keep.amt >= l.next ? keep.amt : l.next, 'data-bid-input': l.lot, 'aria-label': 'Bid', oninput: (e) => { keep.amt = +e.target.value || 0; } });
  const max = el('input.field', { type: 'number', min: l.next, step: 1, placeholder: '—', value: keep.max || '', title: 'Optional maximum: the ring bids for you up to this amount', 'data-bid-max': l.lot, 'aria-label': 'Maximum bid', oninput: (e) => { keep.max = +e.target.value || 0; } });
  const review = async () => {
    const amt = Math.floor(+amount.value || 0);
    const mx = max.value ? Math.floor(+max.value) : null;
    if (l.leading) { if (!mx) return toast('You already lead. Enter a higher maximum to raise it.', 'warn'); }
    const ceil = Math.max(amt, mx || 0);
    const ok = await confirmBox(el('div', el('p', 'Bid ', ess(amt), mx ? [' with a maximum of ', ess(mx)] : '', ` on ${c.name}?`), el('p.small.muted', `${fmt(ceil)} Ethereal Essence is held until you are outbid or the lot closes. A winning bid is final; the copy arrives automatically, even if you are away.`), balanceNote(ceil)), { title: 'Place bid', yes: 'Bid' });
    if (!ok) return;
    try { const r = await T.bid(l.lot, amt, mx); delete state.bids[l.lot]; toast(r.leading ? 'You lead this lot.' : 'Outbid at once by a higher maximum.', r.leading ? 'good' : 'warn'); } catch (e) { toast(e.message, 'bad', 4); }
    ctx.refresh();
  };
  return el('div.ar-panel', { 'data-lot-panel': l.lot },
    el('div.ar-line',
      el('span.ar-pname', c.name),
      el('label.ar-field', el('span', 'Next bid'), amount, el('span.muted', 'EE')),
      el('label.ar-field', el('span', 'Max bid'), max)),
    el('div.ar-sub',
      `${c.rarity} · ${v ? v.name : l.v} · Level ${l.level}`, ' · ',
      l.source === 'recycled' ? `A recycled copy · ${ORIGINS[l.o] || ORIGINS.D}${l.sn != null ? ' · ' + copyPublicId({ id: l.id, v: l.v, o: l.o, sn: l.sn }) : ''}` : 'System Collector stock (a new Digital Origin copy)',
      ' · ', l.cur == null ? ['Opening bid ', ess(l.open)] : ['Current bid ', ess(l.cur)], ' · ', `${l.bids} bid${l.bids === 1 ? '' : 's'}`,
      l.leading && l.mine && l.mine.max > (l.cur || 0) ? [' · your maximum ', ess(l.mine.max)] : '', held ? ` · ${fmt(held)} held` : '',
      el('button.atlas-link.mint', { onclick: () => inspectCard(l.id, { mode: 'codex', variant: l.v }) }, 'Inspect')),
    simText(l.sim),
    l.mine && !l.leading ? el('div.ar-out', 'You were outbid. Your held Essence is free again.') : null,
    el('div.atlas-foot.tm-foot',
      el('span.tm-bal', el('span.muted', 'Available'), ess(W.available(A(), 'essence')), el('span.muted', 'Reserved'), ess(W.reserved(A(), 'essence'))),
      el('span.grow'),
      el('button.atlas-go', { 'data-act': 'bid', onclick: review }, 'Review Bid')));
}

// ---------------------------------------------------------------------------
// My Listings (8.12, E.62)
// ---------------------------------------------------------------------------
function listings(ctx) {
  const a = A();
  const m = M.ensureMarket(a);
  const act = M.activeListings(a);
  const closed = m.listings.filter((L) => L.closed).slice(0, 20);
  return el('div',
    el('div.row', el('b', `${act.length} / ${M.LISTING_CAP} copies listed`), el('span.grow'), el('button.btn.gold.small', { 'data-act': 'new-listing', disabled: act.length >= M.LISTING_CAP, onclick: () => newListing(ctx) }, '+ List a copy')),
    el('p.small.muted', 'Listings reserve the exact copy until it sells, you cancel it or it expires after 14 days (renew to keep it). The System Collector’s AI buyers check each listed copy once every 48 hours; editing or relisting never brings that check forward. No fee.', T.online() ? ' Published listings can also be bought by players on this server.' : ''),
    act.length ? el('div.col', act.map((L) => listingRow(L, ctx))) : el('div.panel.empty', 'Nothing listed. List a copy for a fixed Essence price or for the cards you would accept.'),
    closed.length ? el('details.small', { style: { marginTop: '12px' } }, el('summary', 'Recently closed'), closed.map((L) => el('div.row.nowrap.tiny', thumb(L.id, L.v), el('span.grow', `${cardName(L.id)} · Level ${L.level} · `, askEl(L.ask)), el('span.pill.tiny', L.status || 'closed'), el('span.muted', timeAgo(L.closed))))) : null);
}
function listingRow(L, ctx) {
  const a = A();
  const cp = CP.copy(a, L.uid);
  const next = M.ensureMarket(a).clock[L.uid];
  const chance = cp ? M.listingChance(cp, L.ask) : 0;
  return el('div.panel.listing-row', { 'data-my-listing': L.lid },
    el('div.row.nowrap', thumb(L.id, L.v),
      el('div.grow', el('b', cardName(L.id)), ' ', categoryPill(variantInfo(L.v)), el('div.tiny.muted', `Level ${cp ? CP.copyLevel(cp).level : L.level} · `, cp ? el('code', copyPublicId(cp)) : '', ` · listed ${timeAgo(L.at)} · ${left(L.ends)}`),
        el('div.small', 'Asking: ', askEl(L.ask)),
        el('div.tiny.muted', `AI purchase chance per check: ${(chance * 100).toFixed(chance < 0.01 ? 3 : 1)}% (never promised) · `, L.pub ? 'next check by the server' : next ? `next check ${next > Date.now() ? 'in ' + left(next).replace(' left', '') : 'due'}` : '', L.pub ? ' · 🌐 published to players' : ' · System Collector buyers only')),
      el('div.col', { style: { gap: '4px' } },
        el('button.btn.tiny', { 'data-act': 'edit-listing', onclick: () => editTerms(L, ctx) }, 'Edit terms'),
        el('button.btn.tiny.ghost', { onclick: () => { T.renew(L.lid); toast('Renewed for 14 days.'); ctx.refresh(); } }, 'Renew'),
        !L.pub && T.online() ? el('button.btn.tiny.ghost', { 'data-act': 'publish', onclick: () => { T.publish(L.lid); toast('Published to players on this server.'); } }, 'Publish') : null,
        el('button.btn.tiny.red', { 'data-act': 'cancel-listing', onclick: async () => { if (!(await confirmBox('Cancel this listing? The copy becomes free to use, trade or recycle.', { yes: 'Cancel listing' }))) return; const r = await T.cancel(L.lid); if (r.error) toast(r.error, 'bad', 4); else toast('Listing cancelled.'); ctx.refresh(); } }, 'Cancel'))));
}
// Terms: a preset or custom Essence price, or a list of acceptable cards (I.7 presets).
function termsEditor(cp, init = null) {
  const st = { mode: init && init.cards ? 'cards' : 'essence', essence: init && init.essence ? init.essence : M.presetPrice(cp, 1), cards: init && init.cards ? [...init.cards] : [] };
  const box = el('div.terms', { 'data-terms': '' });
  const draw = () => {
    const ask = st.mode === 'cards' ? { cards: st.cards } : { essence: st.essence };
    const chance = M.cleanAsk(ask) ? M.listingChance(cp, M.cleanAsk(ask)) : 0;
    let q = '';
    const results = el('div.chipset');
    const search = el('input.field', { type: 'search', placeholder: 'Find a card to accept', oninput: (e) => { q = e.target.value.trim().toLowerCase(); results.replaceChildren(...(q.length < 2 ? [] : allCards().filter((c) => !c.token && c.name.toLowerCase().includes(q)).slice(0, 8).map((c) => el('button.chip', { onclick: () => { if (st.cards.length < M.MAX_ALTERNATIVES && !st.cards.some((x) => x.id === c.id && !x.v)) st.cards.push({ id: c.id, v: null }); draw(); } }, c.name)))); } });
    fill(box,
      el('div.row', el('label.small', el('input', { type: 'radio', name: 'tm', checked: st.mode === 'essence', onchange: () => { st.mode = 'essence'; draw(); } }), ' Fixed Essence price'), el('label.small', el('input', { type: 'radio', name: 'tm', checked: st.mode === 'cards', onchange: () => { st.mode = 'cards'; draw(); } }), ' Exchange for a card')),
      st.mode === 'essence' ? el('div',
        el('div.row.wrap', M.PRESETS.map(([id, label, f]) => el('button.btn.tiny' + (st.essence === M.presetPrice(cp, f) ? '.gold' : '.ghost'), { 'data-preset': id, onclick: () => { st.essence = M.presetPrice(cp, f); draw(); } }, `${label} · ${fmt(M.presetPrice(cp, f))}`)),
          el('label.small', ' Custom ', el('input.field', { type: 'number', min: 1, step: 1, value: st.essence, 'data-list-price': '', style: { width: '110px' }, onchange: (e) => { st.essence = Math.max(1, Math.floor(+e.target.value || 1)); draw(); } })))) : el('div',
        el('p.tiny.muted', `Up to ${M.MAX_ALTERNATIVES} alternatives; any one of them completes the trade.`),
        st.cards.map((x, i) => el('div.row.nowrap.small', el('b.grow', cardName(x.id)),
          el('select.field.small', { onchange: (e) => { x.v = e.target.value || null; draw(); } }, el('option', { value: '' }, 'Any palette'), variantsOf(x.id).filter((vv) => vv.category !== 'Event').map((vv) => el('option', { value: vv.vid, selected: x.v === vv.vid }, vv.name + ' only'))),
          el('button.btn.tiny.ghost', { 'aria-label': 'Remove', onclick: () => { st.cards.splice(i, 1); draw(); } }, '✕'))),
        search, results),
      el('p.small.muted', 'Reference value of this copy: ', ess(M.valueOf(cp)), ` · System Collector purchase chance per 48-hour check: ${(chance * 100).toFixed(chance < 0.01 ? 3 : 1)}%`, M.buybackCap(cp) < Infinity ? ' (a copy bought from the System Collector sells back to it only up to what you paid plus mastery you earned)' : ''));
  };
  draw();
  return { node: box, ask: () => M.cleanAsk(st.mode === 'cards' ? { cards: st.cards } : { essence: st.essence }) };
}
async function newListing(ctx, uid = null) {
  if (!uid) {
    const p = await pickCopies({ title: 'Choose a copy to list', note: 'Only free, unprotected copies can be listed. Unfavourite a copy first to list it.' });
    if (!p || !p.length) return;
    uid = p[0];
  }
  const cp = CP.copy(A(), uid);
  const terms = termsEditor(cp);
  const pub = el('input', { type: 'checkbox', checked: T.online(), disabled: !T.online(), 'data-publish': '' });
  const chk = M.listingCheck(A(), uid, { essence: 1 });
  const go = await modal({ title: `List ${cardName(cp.id)}`, body: el('div', copyLine(cp), terms.node, warnList(chk.warnings), el('label.small', pub, T.online() ? ` Also offer it to players on ${net.serverName()}` : ' Offer it to players (connect to a game server)')), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Review & list', value: 'ok', cls: 'gold' }] });
  if (go !== 'ok') return;
  const ask = terms.ask();
  const r = store.mutate((a) => M.createListing(a, { uid, ask, tx: tid() }));
  if (r.error) return toast(r.error, 'bad', 4);
  if (pub.checked) T.publish(r.listing.lid);
  toast(`Listed ${cardName(cp.id)} for ${M.askText(ask)}.`, 'good');
  ctx.refresh();
}
async function editTerms(L, ctx) {
  const cp = CP.copy(A(), L.uid);
  if (!cp) return;
  const terms = termsEditor(cp, L.ask);
  const go = await modal({ title: `Edit terms: ${cardName(L.id)}`, body: el('div', copyLine(cp), terms.node, el('p.tiny.muted', 'New terms apply at once. The next AI check stays on its schedule.')), actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Save terms', value: 'ok', cls: 'gold' }] });
  if (go !== 'ok') return;
  const r = T.edit(L.lid, terms.ask());
  if (r.error) toast(r.error, 'bad', 4); else toast('Terms updated.');
  ctx.refresh();
}

// ---------------------------------------------------------------------------
// Offers (8.12.4, B.8, E.15, E.63–E.64)
// ---------------------------------------------------------------------------
function sideEl(side) {
  return el('div.small', (side.copies || []).map((c) => copyLine(c)), side.essence ? el('div', ess(side.essence)) : null, !(side.copies || []).length && !side.essence ? el('span.muted', 'nothing') : null);
}
// One exact copy, opened in its record (from an offer, a counteroffer or a receipt).
function inspectCopy(c) {
  const cp = (c.uid && CP.copy(A(), c.uid)) || c;
  try { modal({ title: cardName(c.id), body: copyRecord(cp), actions: [{ label: 'Close', value: true, cls: 'gold' }] }); } catch { inspectCard(c.id); }
}
// GDD E.15 / E.63 / E.65: the two sides of an exchange keep their places, what leaves you on the
// left and what comes to you on the right; each heading names the first copy it holds.
function exSide(title, side, { prior = null } = {}) {
  const copies = side.copies || [];
  const head = copies.length ? [title, ' · ', cardName(copies[0].id), copies[0].sn != null ? ` ${copyPublicId(copies[0])}` : ''] : [title];
  const was = prior && (prior.essence || 0) !== (side.essence || 0) ? el('span.ex-was', { 'data-was': prior.essence || 0 }, ess(prior.essence || 0), ' → ') : null;
  return el('div.ex-col',
    el('div.ex-head', ...head),
    copies.map((c) => el('button.ex-copy', { type: 'button', 'data-ex-copy': c.uid || c.id, 'aria-label': `${cardName(c.id)}: copy record`, onclick: () => inspectCopy(c) }, copyLine(c))),
    side.essence || was ? el('div.ex-ess', was, ess(side.essence || 0)) : null,
    !copies.length && !side.essence ? el('div.ex-none', 'Nothing') : null);
}
// Settlement: the two sides of the exchange row the player just accepted cross over.
const rowOf = () => { const a = document.activeElement; return a && a.closest ? a.closest('.ex, [data-xc-offer]') : null; };
function settle(row) {
  if (!row || !row.isConnected) return;
  const cols = row.querySelectorAll('.ex-col');
  if (cols.length >= 2) crossing(cols[0], cols[1]);
  else { const tops = row.querySelectorAll('.row.wrap.top > .grow'); if (tops.length >= 2) crossing(tops[1], tops[0]); }
}
function exchange({ attrs = {}, kicker = null, status = null, left, right, foot = null, note = null }) {
  return el('div.ex', attrs,
    kicker ? el('div.atlas-kicker.ex-kicker', kicker) : null,
    el('div.ex-cols', left, right),
    status ? el('div.ex-status', status) : null,
    note ? el('p.ex-note', note) : null,
    foot ? el('div.ex-foot', foot) : null);
}
// The whole offer, checked before acceptance (E.15 "Review acceptance").
function reviewBody(giveSide, getSide, extra = null) {
  return el('div.col', { style: { gap: '10px' } },
    el('div.ex-cols.ex-review', exSide('You give', giveSide), exSide('You get', getSide)),
    el('p.small.muted', 'Both sides exchange at once. Copies keep their levels and history.'), extra);
}

function offers(ctx) {
  const a = A();
  const m = M.ensureMarket(a);
  const sysOpen = m.offers.filter((o) => M.OPEN_STATES.has(o.state));
  const sysClosed = m.offers.filter((o) => !M.OPEN_STATES.has(o.state)).slice(0, 15);
  const me = a.friendCode;
  const pIn = T.live.offers.filter((o) => o.to === me && o.state === 'pending');
  const pOut = T.live.offers.filter((o) => o.from === me && o.state === 'pending');
  const pClosed = T.live.offers.filter((o) => o.state !== 'pending').slice(0, 15);
  const sysRow = (o) => {
    const L = M.systemListing(a, o.lid);
    const mineSide = { copies: o.give.uids.map((u) => CP.copy(a, u)).filter(Boolean), essence: o.give.essence || 0 };
    const theirs = { copies: L ? [{ id: L.id, v: L.v, level: L.level }] : [], essence: 0 };
    const STATE = { pending: 'Waiting for the trader', countered: 'Counteroffer received', accepted: 'Accepted', declined: 'Declined', withdrawn: 'Withdrawn', expired: 'Expired' };
    const counterSide = o.state === 'countered' ? { copies: mineSide.copies, essence: o.counter.essence } : null;
    const accept = async () => { const row = rowOf(); const ok = await confirmBox(reviewBody(counterSide, theirs, balanceNote(o.counter.essence - (o.give.essence || 0))), { title: 'Review acceptance', yes: 'Accept' }); if (!ok) return; const r = store.mutate((x) => M.answerCounter(x, o.oid, true)); if (!r.error) settle(row); if (r.error) toast(r.error, 'bad', 4); else toast('Trade complete. The receipt is in your Mailbox.', 'good'); ctx.refresh(); };
    return exchange({
      attrs: { 'data-sys-offer': o.oid, 'data-state': o.state },
      kicker: [o.state === 'countered' ? 'Incoming counteroffer' : 'Outgoing offer', ' · ', o.with, ' · ', 'sent', ' ', timeAgo(o.at)],
      left: exSide(o.state === 'countered' ? 'You give' : 'You reserved', counterSide || mineSide, { prior: counterSide ? mineSide : null }),
      right: exSide(o.state === 'countered' ? 'You get' : 'You requested', theirs),
      status: [el('span.ex-state', { 'data-ex-state': o.state }, STATE[o.state] || o.state), o.state === 'pending' ? [' · ', o.decideAt > Date.now() ? `The trader answers in about ${Math.max(1, Math.ceil((o.decideAt - Date.now()) / 60000))} min` : 'The trader answers shortly'] : null, o.state === 'countered' ? [' · ', `expires ${left(o.counter.exp).replace(' left', '')}`] : null],
      note: o.state === 'pending' ? 'What you offered is reserved until the trader answers or you withdraw.' : null,
      foot: o.state === 'countered' ? [
        el('button.atlas-link', { onclick: () => { store.mutate((x) => M.answerCounter(x, o.oid, false)); ctx.refresh(); } }, 'Decline'),
        el('button.atlas-link', { onclick: async () => { store.mutate((x) => M.answerCounter(x, o.oid, false)); const row = M.systemRows(a).find((x) => x.lid === o.lid); if (row) { try { await offerDialog(row); } catch (e) { toast(e.message, 'bad', 4); } } ctx.refresh(); } }, 'Counteroffer'),
        el('span.grow'),
        el('button.atlas-go', { 'data-act': 'accept-counter', onclick: accept }, 'Review acceptance')]
        : o.state === 'pending' ? [el('button.atlas-link', { 'data-act': 'withdraw', onclick: () => { store.mutate((x) => M.withdrawOffer(x, o.oid)); toast('Offer withdrawn; what it reserved is free again.'); ctx.refresh(); } }, 'Withdraw')] : null,
    });
  };
  const pRow = (o, mine) => exchange({
    attrs: { 'data-offer': o.oid, 'data-state': o.state },
    kicker: [mine ? 'Outgoing offer' : 'Incoming offer', ' · ', mine ? `to ${o.toName}` : `from ${o.fromName}`, ' · ', o.friend ? 'Friend trade' : 'On a listing'],
    left: exSide(mine ? 'You reserved' : 'You give', mine ? o.give : o.want),
    right: exSide(mine ? 'You requested' : 'You get', mine ? o.want : o.give),
    status: [el('span.ex-state', { 'data-ex-state': o.state }, o.state === 'pending' ? (mine ? 'Waiting for their reply' : 'Waiting for your answer') : o.state), ' · ', o.state === 'pending' ? left(o.exp).replace('left', 'to answer') : timeAgo(o.closed || o.at)],
    note: o.why || (mine && o.state === 'pending' ? 'What you offered stays reserved until they answer, you withdraw, or the offer expires.' : null),
    foot: o.state === 'pending' && !mine ? [
      el('button.atlas-link', { onclick: () => { T.decline(o); toast('Declined.'); } }, 'Decline'),
      el('button.atlas-link', { 'data-act': 'counter-offer', onclick: () => counterDialog(o, ctx) }, 'Counteroffer'),
      el('span.grow'),
      el('button.atlas-go', { 'data-act': 'accept-offer', onclick: async () => { const row = rowOf(); const ok = await confirmBox(reviewBody(o.want, o.give, balanceNote(o.want.essence || 0)), { title: 'Review acceptance', yes: 'Accept' }); if (!ok) return; try { await T.accept(o); settle(row); toast('Accepted. The trade settles now.', 'good'); } catch (e) { toast(e.message, 'bad', 4); } } }, 'Review acceptance')]
      : o.state === 'pending' && mine ? [el('button.atlas-link', { 'data-act': 'withdraw-offer', onclick: async () => { if (!(await confirmBox('Withdraw this offer? What it reserved is released.', { yes: 'Withdraw' }))) return; try { await T.withdraw(o); toast('Offer withdrawn.'); } catch (e) { toast(e.message, 'bad', 4); } ctx.refresh(); } }, 'Withdraw')] : null,
  });
  return el('div.col',
    exchanges(ctx),
    el('h3.sec-title', 'With the System Collector'),
    sysOpen.length ? sysOpen.map(sysRow) : el('p.small.muted', 'No open offers. Use Make Offer on a System Collector listing.'),
    el('h3.sec-title', 'With players'),
    !T.online() ? el('p.small.muted', 'Connect to a game server to make and answer offers with other players.') : null,
    pIn.length ? el('div', el('b.small', 'Received'), pIn.map((o) => pRow(o, false))) : null,
    pOut.length ? el('div', el('b.small', 'Sent'), pOut.map((o) => pRow(o, true))) : null,
    T.online() && !pIn.length && !pOut.length ? el('p.small.muted', 'No open offers with players.') : null,
    sysClosed.length || pClosed.length ? el('details.small', el('summary', 'Closed offers'), sysClosed.map((o) => el('div.tiny', `${o.with} · ${o.state} · ${timeAgo(o.closed || o.at)}`)), pClosed.map((o) => el('div.tiny', `${o.fromName} → ${o.toName} · ${o.state} · ${timeAgo(o.closed || o.at)}`))) : null);
}
// A counteroffer replaces the earlier offer with new terms (E.64): what I give (copies and
// Essence) and what I ask of them (from what they offered, and Essence).
// The two sides keep their places; a changed amount shows the prior and proposed values together,
// and every change is reviewed before the counteroffer is sent. Cancel leaves the terms as they were.
async function counterDialog(o, ctx) {
  const prior = { give: (o.want.copies || []).map((c) => c.uid), essence: o.want.essence || 0, want: o.give.copies.map((c) => c.uid), wantEss: o.give.essence || 0 };
  const st = { give: [...prior.give].filter((u) => CP.copy(A(), u)), essence: prior.essence, want: [...prior.want], wantEss: prior.wantEss };
  const L = o.lid ? M.listing(A(), o.lid) : null;
  const box = el('div.ex-counter');
  const was = (now, then) => (now !== then ? el('span.ex-was', { 'data-was': then }, 'was ', ess(then)) : null);
  const changes = () => {
    const out = [];
    if (st.essence !== prior.essence) out.push(['Essence you give', prior.essence, st.essence]);
    if (st.wantEss !== prior.wantEss) out.push(['Essence you ask', prior.wantEss, st.wantEss]);
    const added = st.give.filter((u) => !prior.give.includes(u)), dropped = prior.give.filter((u) => !st.give.includes(u));
    const askDrop = prior.want.filter((u) => !st.want.includes(u)), askAdd = st.want.filter((u) => !prior.want.includes(u));
    for (const u of added) { const c = CP.copy(A(), u); out.push(['You add', null, c ? cardName(c.id) : u]); }
    for (const u of dropped) { const c = (o.want.copies || []).find((x) => x.uid === u); out.push(['You no longer give', null, c ? cardName(c.id) : u]); }
    for (const u of askDrop) { const c = o.give.copies.find((x) => x.uid === u); out.push(['You no longer ask for', null, c ? cardName(c.id) : u]); }
    for (const u of askAdd) { const c = o.give.copies.find((x) => x.uid === u); out.push(['You ask for', null, c ? cardName(c.id) : u]); }
    return out;
  };
  const draw = () => fill(box,
    el('p.small.muted', 'New terms replace the earlier offer; they must accept again.'),
    el('div.ex-cols',
      el('div.ex-col',
        el('div.ex-head', 'You give'),
        L ? el('p.tiny.muted', 'Your listed copy is included.') : null,
        st.give.map((u) => { const c = CP.copy(A(), u); return c ? el('div.row.nowrap', el('div.grow', copyLine(c)), el('button.atlas-link.small', { onclick: () => { st.give = st.give.filter((x) => x !== u); draw(); } }, 'Remove')) : null; }),
        el('button.atlas-link.small.gold-link', { onclick: async () => { const p = await pickCopies({ title: 'Copies you give', multi: true }); if (p) { st.give = [...new Set([...st.give, ...p])]; draw(); } } }, 'Add copies'),
        el('label.ex-amount', 'Essence ', el('input.field', { type: 'number', min: 0, value: st.essence, 'data-counter-give': '', style: { width: '110px' }, onchange: (e) => { st.essence = Math.max(0, Math.floor(+e.target.value || 0)); draw(); } }), was(st.essence, prior.essence))),
      el('div.ex-col',
        el('div.ex-head', 'You ask of them'),
        o.give.copies.map((c) => el('label.row.nowrap.small', el('input', { type: 'checkbox', checked: st.want.includes(c.uid), onchange: (e) => { st.want = e.target.checked ? [...st.want, c.uid] : st.want.filter((u) => u !== c.uid); draw(); } }), el('div.grow', copyLine(c)))),
        el('label.ex-amount', 'Essence ', el('input.field', { type: 'number', min: 0, value: st.wantEss, 'data-counter-want': '', style: { width: '110px' }, onchange: (e) => { st.wantEss = Math.max(0, Math.floor(+e.target.value || 0)); draw(); } }), was(st.wantEss, prior.wantEss)))));
  draw();
  const go = await modal({ title: 'Counteroffer', cls: 'wide', body: box, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Review changes', value: 'ok', cls: 'gold' }] });
  if (go !== 'ok') return;
  const ch = changes();
  const ok = await confirmBox(el('div.col', { style: { gap: '6px' } },
    ch.length ? ch.map(([k, a, b]) => el('div.row.small', { 'data-change': k }, el('span.muted', { style: { minWidth: '170px' } }, k), a == null ? el('b', b) : [ess(a), ' → ', el('b', ess(b))]))
      : el('p.small', 'You have not changed the terms. Sending repeats the same offer back.'),
    el('p.tiny.muted', 'Nothing changes until they accept.')), { title: 'Review your counteroffer', yes: 'Send counteroffer' });
  if (!ok) return;
  try { await T.makeOffer({ prev: o.oid, give: { uids: st.give, essence: st.essence }, want: { uids: st.want, essence: st.wantEss } }); toast('Counteroffer sent.', 'good'); } catch (e) { toast(e.message, 'bad', 4); }
  ctx.refresh();
}

// ---------------------------------------------------------------------------
// Friend Trading (8.12.2)
// ---------------------------------------------------------------------------
function friends(ctx) {
  const { state, refresh } = ctx;
  const a = A();
  const open = M.openCopies(a);
  const mine = el('div.panel',
    el('div.row', el('b', `Your copies open to offers · ${open.length}`), el('span.grow'), el('button.btn.tiny', { 'data-act': 'open-copies', onclick: async () => { const p = await pickCopies({ title: 'Open copies to offers', multi: true, note: 'Friends can ask for these in a trade offer. Nothing leaves without your acceptance.' }); if (p) { store.mutate((x) => { for (const u of p) M.setOpen(x, u, true); }); T.syncOpen(true); refresh(); } } }, '+ Add copies')),
    open.length ? open.map((cp) => el('div.row.nowrap', copyLine(cp), el('button.btn.tiny.ghost', { 'aria-label': 'Close to offers', onclick: () => { store.mutate((x) => M.setOpen(x, cp.uid, false)); T.syncOpen(true); refresh(); } }, '✕'))) : el('p.small.muted', 'Open copies to offers so friends can ask for them. Favourite copies are never offered.'));
  if (!T.online()) return el('div', el('div.panel.empty', 'Friend Trading goes through a game server, so offers reach friends who are away. Connect in Settings → Account & Social.'), mine);
  const sel = state.friend ? a.friends.find((f) => f.code === state.friend) : null;
  const list = el('div.panel', el('b', 'Friends'), a.friends.length ? a.friends.map((f) => el('button.btn.small' + (f.code === state.friend ? '.gold' : '.ghost'), { 'data-trade-friend': f.code, onclick: () => { state.friend = f.code; state.fview = null; refresh(); T.friendCopies(f.code).then((r) => { state.fview = r; refresh(); }).catch((e) => toast(e.message, 'bad')); } }, f.name)) : el('p.small.muted', 'Add friends in Friends to trade with them.'));
  let panel = null;
  if (sel) {
    const r = state.fview;
    const st = state.fo || (state.fo = { want: [], wantEss: 0, give: [], essence: 0 });
    panel = el('div.panel', { 'data-friend-trade': sel.code },
      el('h3', `Trade with ${sel.name}`),
      !r ? el('p.small.muted', 'Loading…') : !r.ok ? el('p.small.muted', 'You can trade only with friends who have you as a friend too, and who have not blocked you.') : el('div',
        el('b.small', 'Ask for their copies'),
        r.copies.length ? r.copies.map((c) => el('label.row.nowrap.small', el('input', { type: 'checkbox', checked: st.want.includes(c.uid), onchange: (e) => { st.want = e.target.checked ? [...st.want, c.uid] : st.want.filter((u) => u !== c.uid); } }), copyLine(c))) : el('p.tiny.muted', `${sel.name} has no copies open to offers. You can still ask for Essence.`),
        el('label.small', 'and Essence ', el('input.field', { type: 'number', min: 0, value: st.wantEss, style: { width: '100px' }, oninput: (e) => { st.wantEss = Math.max(0, Math.floor(+e.target.value || 0)); } })),
        el('div', { style: { marginTop: '8px' } }, el('b.small', 'You give')),
        st.give.map((u) => CP.copy(a, u) ? copyLine(CP.copy(a, u)) : null),
        el('button.btn.tiny', { onclick: async () => { const p = await pickCopies({ title: 'Copies you give', multi: true }); if (p) { st.give = p; refresh(); } } }, '+ Choose copies'),
        el('label.small', ' Essence ', el('input.field', { type: 'number', min: 0, value: st.essence, style: { width: '100px' }, oninput: (e) => { st.essence = Math.max(0, Math.floor(+e.target.value || 0)); } })),
        el('p.tiny.muted', 'Friend trades do not use your 20 listing slots. What you give is reserved until they answer (48 hours).'),
        el('button.btn.gold.small', { 'data-act': 'send-friend-offer', onclick: async () => {
          try { await T.makeOffer({ to: sel.code, give: { uids: st.give, essence: st.essence }, want: { uids: st.want, essence: st.wantEss } }); toast(`Offer sent to ${sel.name}.`, 'good'); state.fo = null; } catch (e) { toast(e.message, 'bad', 4); }
          refresh();
        } }, 'Send offer')));
  }
  return el('div.row.wrap.top', el('div.col', { style: { flex: '1 1 260px' } }, list, mine), el('div', { style: { flex: '2 1 380px' } }, panel || el('div.panel.empty', 'Choose a friend to prepare a private offer.')));
}

// ---------------------------------------------------------------------------
// Trade History (8.12.2, E.65)
// ---------------------------------------------------------------------------
const TRADE_KIND = { buy: 'Bought', sale: 'Sold', trade: 'Traded', auction: 'Auction won', friend: 'Friend trade', listing: 'Listing' };
// GDD E.65: a completed trade's receipt. What left on the left, what arrived on the right, with
// History and Collection below. It is a record: reopening it never runs the exchange again.
function receiptView(e, ctx) {
  return exchange({
    attrs: { 'data-receipt': e.tx },
    kicker: ['Receipt', ' · ', TRADE_KIND[e.kind] || e.kind, ' · ', e.with, ' · ', fmtDateTime(e.at)],
    left: exSide('Transferred', e.gave || {}),
    right: exSide('Received', e.got || {}),
    status: [el('span.ex-state', { 'data-ex-state': e.status }, e.status), ' · ', 'Transaction ', el('code', e.tx)],
    note: 'A completed exchange. Reopening its receipt never repeats it.',
    foot: [
      el('button.atlas-link', { 'data-act': 'receipt-history', onclick: () => { ctx.state.rtx = null; ctx.refresh(); } }, 'History'),
      el('button.atlas-link.mint', { 'data-act': 'receipt-collection', onclick: () => router.go('decks', { view: 'collection' }) }, 'Collection')],
  });
}
function history(ctx) {
  const { state, params } = ctx;
  const rowsT = M.ensureMarket(A()).trades;
  if (params.tx && !state.txApplied) { state.txApplied = true; state.rtx = params.tx; }
  const open = state.rtx ? rowsT.find((e) => e.tx === state.rtx) : null;
  const side = (s) => [...(s.copies || []).map((c) => `${cardName(c.id)} ${c.pid} (Lv ${c.level})`), s.essence ? `${fmt(s.essence)} Essence` : null].filter(Boolean).join(', ') || '—';
  return el('div',
    open ? receiptView(open, ctx) : null,
    el('p.small.muted', 'Every completed trade, purchase, sale and auction, with the exact copies, the counterpart and the transaction ID. Select one for its receipt.'),
    rowsT.length ? el('table.trade-table', { 'data-trade-history': rowsT.length },
      el('thead', el('tr', ['When', 'What', 'With', 'Gave', 'Received', 'Status', 'Transaction'].map((h) => el('th', h)))),
      el('tbody', rowsT.slice(0, 200).map((e) => el('tr' + (open === e ? '.on' : ''), { tabindex: 0, 'data-trade-row': e.tx, style: { cursor: 'pointer' }, onclick: () => { state.rtx = e.tx; ctx.refresh(); window.scrollTo({ top: 0, behavior: 'smooth' }); }, onkeydown: (ev) => { if (ev.key === 'Enter') { state.rtx = e.tx; ctx.refresh(); } } },
        el('td.tiny', fmtDateTime(e.at)), el('td', TRADE_KIND[e.kind] || e.kind), el('td.small', e.with), el('td.small', side(e.gave)), el('td.small', side(e.got)), el('td', el('span.pill.tiny', e.status)), el('td', el('code.tiny', e.tx)))))) : el('div.panel.empty', 'No trades yet.'));
}

// ---------------------------------------------------------------------------
// Wishlist & Matches (I.1)
// ---------------------------------------------------------------------------
function wishlist(ctx) {
  const { state, refresh } = ctx;
  const a = A();
  const m = M.ensureMarket(a);
  const all = rows(state);
  const hits = M.matchesFor(a, all);
  let q = '';
  const results = el('div.chipset');
  const search = el('input.field', { type: 'search', 'data-wish-search': '', placeholder: 'Add a card to your wishlist', oninput: (e) => { q = e.target.value.trim().toLowerCase(); results.replaceChildren(...(q.length < 2 ? [] : allCards().filter((c) => !c.token && c.name.toLowerCase().includes(q)).slice(0, 8).map((c) => el('button.chip', { onclick: () => { const r = store.mutate((x) => M.addWish(x, { id: c.id })); if (r.error) toast(r.error, 'bad'); else { toast(`${c.name} added to your wishlist.`); editWish(r.wish, ctx); } refresh(); } }, c.name)))); } });
  return el('div.row.wrap.top',
    el('div.col', { style: { flex: '1 1 360px' } },
      el('div.panel', el('b', 'Your card wishlist'), el('p.tiny.muted', 'Wish for any palette or exact palettes, a level range and a quantity — even for cards you own. Friends who can see your wishlist can gift you cards; matches below are opportunities, never promises.'), search, results),
      m.wish.length ? m.wish.map((w) => {
        const p = M.wishProgress(a, w);
        return el('div.panel.wish-row', { 'data-wish': w.wid },
          el('div.row.nowrap', thumb(w.id, (w.vids && w.vids[0]) || null), el('div.grow', el('b', M.wishText(w)), el('div.tiny.muted', `${p.have} / ${p.qty} owned · ${w.acq === 'either' ? 'buy or exchange' : w.acq === 'purchase' ? 'buy only' : 'exchange only'}${w.active ? '' : ' · paused'}`)), p.done ? el('span.pill.good.tiny', 'Fulfilled') : null),
          el('div.row', el('button.btn.tiny', { onclick: () => editWish(w, ctx) }, 'Edit'), el('button.btn.tiny.ghost', { onclick: () => { store.mutate((x) => M.updateWish(x, w.wid, { active: !w.active })); refresh(); } }, w.active ? 'Pause' : 'Resume'), el('button.btn.tiny.ghost', { onclick: () => { store.mutate((x) => M.removeWish(x, w.wid)); refresh(); } }, 'Remove')));
      }) : el('p.small.muted', 'Your wishlist is empty.')),
      openToOffers(ctx),
    el('div.col', { style: { flex: '1 1 360px' } },
      el('h3.sec-title', 'Matches'),
      hits.length ? hits.map((h) => el('div.panel', { 'data-wish-match': h.wish.wid }, el('b.small', M.wishText(h.wish)), h.listings.slice(0, 6).map((r) => el('button.row.nowrap.small.match-row', { onclick: () => detail(r, ctx) }, thumb(r.id, r.v), el('span.grow', `Level ${r.level} · `, askEl(r.ask)), sellerEl(r))))) : el('p.small.muted', 'No current listing matches an unfinished wish.' + (T.online() ? '' : ' Connect to also match other players’ listings.'))));
}
async function editWish(w, ctx) {
  const st = { ...w, vids: [...(w.vids || [])] };
  const box = el('div');
  const draw = () => fill(box,
    el('div.small', el('b', 'Palette')),
    el('label.small', el('input', { type: 'radio', name: 'wv', checked: !st.vids.length && !st.cat, onchange: () => { st.vids = []; st.cat = null; draw(); } }), ' Any palette '),
    [['Palette', 'Any regular palette'], ['Event', 'Any Event palette']].map(([k, label]) => el('label.small', el('input', { type: 'radio', name: 'wv', checked: !st.vids.length && normCategory(st.cat) === k, onchange: () => { st.vids = []; st.cat = k; draw(); } }), ` ${label} `)),
    el('div.chipset', variantsOf(w.id).map((v) => el('label.chip', el('input', { type: 'checkbox', checked: st.vids.includes(v.vid), onchange: (e) => { st.cat = null; st.vids = e.target.checked ? [...st.vids, v.vid] : st.vids.filter((x) => x !== v.vid); draw(); } }), ' ', v.name))),
    el('div.row.wrap',
      el('label.small', 'Levels ', el('input.field', { type: 'number', min: 1, max: 100, value: st.lmin, style: { width: '70px' }, oninput: (e) => { st.lmin = +e.target.value; } }), ' to ', el('input.field', { type: 'number', min: 1, max: 100, value: st.lmax, style: { width: '70px' }, oninput: (e) => { st.lmax = +e.target.value; } })),
      el('label.small', 'Quantity ', el('input.field', { type: 'number', min: 1, max: 99, value: st.qty, style: { width: '70px' }, oninput: (e) => { st.qty = +e.target.value; } })),
      el('select.field.small', { onchange: (e) => { st.acq = e.target.value; } }, [['either', 'Buy or exchange'], ['purchase', 'Buy only'], ['exchange', 'Exchange only']].map(([k, l]) => el('option', { value: k, selected: st.acq === k }, l)))),
    el('label.small', el('input', { type: 'checkbox', checked: st.alerts, onchange: (e) => { st.alerts = e.target.checked; } }), ' Alert me to matches'));
  draw();
  const go = await modal({ title: `Wish: ${cardName(w.id)}`, body: box, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Save', value: 'ok', cls: 'gold' }] });
  if (go !== 'ok') return;
  const r = store.mutate((x) => M.updateWish(x, w.wid, st));
  if (r.error) toast(r.error, 'bad');
  ctx.refresh();
}
// ---------------------------------------------------------------------------
// Wishlist exchanges (I.2–I.3, I.5): the System Collector's hourly proposals
// ---------------------------------------------------------------------------
const XSTATE = { pending: 'Open', accepted: 'Accepted', declined: 'Declined', expired: 'Expired' };
function offeredLine(g) {
  const v = variantInfo(g.v);
  return el('div.row.nowrap.small', thumb(g.id, g.v), el('span.grow', el('b', cardName(g.id)), ' ', categoryPill(v), el('div.tiny.muted', `${v ? v.name : g.v} · Level ${g.level} · newly issued to you`)));
}
function exchanges(ctx) {
  const a = A();
  const c = XC.ensureCollector(a);
  const open = XC.pending(a);
  const closed = c.offers.filter((o) => o.state !== 'pending').slice(0, 12);
  const focus = ctx.params.xid || null;
  const row = (o) => {
    const cp = CP.copy(a, o.want.uid);
    const bad = XC.check(a, o);
    const warn = cp && !bad ? CP.recycleWarnings(a, [cp.uid], a.decks || []) : [];
    const band = XC.BANDS[o.band];
    const node = el('div.panel.offer-row.xc-row' + (o.xid === focus ? '.focus' : ''), { 'data-xc-offer': o.xid, 'data-state': o.state },
      el('div.row.nowrap', el('span.pill.tiny.ai', '🤖 ', M.SYSTEM_NAME), el('b.grow', `Wishlist exchange: ${cardName(o.give.id)}`), el('span.tiny.muted', left(o.exp).replace(' left', ' to answer'))),
      el('div.row.wrap.top',
        el('div.grow', el('div.tiny.muted', 'They offer (from your wishlist)'), offeredLine(o.give), simText(o.give.sim), el('div.tiny.muted', 'Reference value ', ess(o.value))),
        el('div.grow', el('div.tiny.muted', 'They ask for your copy'), copyLine(o.want), el('div.tiny.muted', 'Reference value ', ess(o.wantValue), ` · ${Math.round(o.ratio * 100)}% of theirs · `, el('span', { 'data-xc-band': o.band }, band ? band[3] : '')))),
      el('p.tiny.muted', 'Only their copy is reserved for you. Your copy stays yours and free to use, list or recycle until you accept; if it changes, the offer can no longer be accepted.'),
      bad ? el('p.tiny.warn', { 'data-xc-invalid': '' }, bad) : warnList(warn),
      el('div.row',
        el('button.btn.tiny.gold', { 'data-act': 'xc-accept', disabled: !!bad, onclick: async () => {
          const row = rowOf();
          const ok = await confirmBox(el('div', el('p', `Give your ${cardName(o.want.id)} ${o.want.pid} (Level ${o.want.level}) for ${cardName(o.give.id)} (Level ${o.give.level})?`), warnList(warn), el('p.small.muted', 'Both copies change hands at once. Your copy\u2019s level and history go with it; the new copy arrives with its own.')), { title: 'Accept the exchange', yes: 'Accept' });
          if (!ok) return;
          const r = store.mutate((x) => XC.accept(x, o.xid));
          if (!r.error) settle(row);
          if (r.error) toast(r.error, 'bad', 4); else toast(`${cardName(o.give.id)} is yours. Receipt ${r.tx || ''} is in your Mailbox.`, 'good', 4);
          ctx.refresh();
        } }, 'Accept'),
        el('button.btn.tiny', { 'data-act': 'xc-counter', onclick: () => xcCounter(o, ctx) }, 'Counteroffer'),
        el('button.btn.tiny.ghost', { 'data-act': 'xc-decline', onclick: () => { store.mutate((x) => XC.decline(x, o.xid)); toast('Declined. Nothing changed hands.'); ctx.refresh(); } }, 'Decline')));
    return node;
  };
  const out = el('div.col', { 'data-xc': '' },
    el('h3.sec-title', 'Wishlist exchanges'),
    !c.on ? el('p.small.muted', 'Off. Turn on Open to Offers in Wishlist & Matches and the System Collector may propose exchanges for cards on your wishlist, at most one check each hour.')
      : open.length ? open.map(row) : el('p.small.muted', 'No exchange offers right now. Each hour there is a chance the System Collector proposes one for a card on your wishlist; nothing is promised.'),
    closed.length ? el('details.small', el('summary', 'Earlier exchange offers'), closed.map((o) => el('div.tiny', { 'data-xc-closed': o.xid }, `${cardName(o.give.id)} for your ${cardName(o.want.id)} ${o.want.pid} · ${XSTATE[o.state] || o.state} · ${timeAgo(o.closed || o.at)}`))) : null);
  if (focus) requestAnimationFrame(() => { const n = out.querySelector(`[data-xc-offer="${focus}"]`); if (n && n.scrollIntoView) n.scrollIntoView({ block: 'center' }); });
  return out;
}
async function xcCounter(o, ctx) {
  const st = { uids: [], essence: 0 };
  const box = el('div');
  const draw = () => {
    const value = XC.counterValue(A(), st);
    fill(box,
      el('p.small.muted', `Offer other copies, Ethereal Essence or both instead of your ${cardName(o.want.id)}. The ${M.SYSTEM_NAME} answers at once: it takes a counter worth at least ${Math.round(XC.COUNTER_ACCEPT * 100)}% of what it asked for; otherwise its original offer stays open.`),
      el('div.small', 'It asked for a copy worth ', ess(o.wantValue), '.'),
      st.uids.map((u) => CP.copy(A(), u) ? copyLine(CP.copy(A(), u)) : null),
      el('button.btn.tiny', { onclick: async () => { const p = await pickCopies({ title: 'Copies you offer', multi: true }); if (p) { st.uids = p; draw(); } } }, '+ Choose copies'),
      el('label.small', ' Essence ', el('input.field', { type: 'number', min: 0, value: st.essence, style: { width: '110px' }, oninput: (e) => { st.essence = Math.max(0, Math.floor(+e.target.value || 0)); vEl.replaceChildren('Your counter is worth ', ess(XC.counterValue(A(), st)), '.'); } })),
      (vEl = el('div.small', { 'data-xc-value': '' }, 'Your counter is worth ', ess(value), '.')),
      balanceNote(st.essence));
  };
  let vEl = null;
  draw();
  const go = await modal({ title: 'Counteroffer', body: box, actions: [{ label: 'Cancel', value: null, cls: 'ghost' }, { label: 'Send counteroffer', value: 'ok', cls: 'gold' }] });
  if (go !== 'ok') return;
  const r = store.mutate((x) => XC.counter(x, o.xid, st));
  if (r.error) toast(r.error, 'bad', 4);
  else if (r.accepted) toast(`Counteroffer accepted: ${cardName(o.give.id)} is yours.`, 'good', 4);
  else toast(r.text, '', 5);
  ctx.refresh();
}
// Open to Offers (I.2, I.5): account-wide opt-in and per-copy opt-outs.
function openToOffers(ctx) {
  const a = A();
  const c = XC.ensureCollector(a);
  const outs = Object.keys(c.optOut).map((u) => CP.copy(a, u)).filter(Boolean);
  const targets = XC.targets(a).length;
  return el('div.panel', { 'data-open-to-offers': String(c.on) },
    el('div.row.nowrap', el('b.grow', 'Open to Offers'),
      el('label.row.nowrap.small', el('input', { type: 'checkbox', 'data-act': 'xc-optin', checked: c.on, onchange: (e) => { store.mutate((x) => XC.setOptIn(x, e.target.checked)); toast(e.target.checked ? 'On. The first check is at the start of the next hour.' : 'Off. No more checks; open offers stay until they are answered or expire.'); ctx.refresh(); } }), ' System Collector exchanges')),
    el('p.tiny.muted', `Once an hour there is a chance (15% for Base cards down to 5% for Infinite) that the ${M.SYSTEM_NAME}, an AI collector, proposes a card from your exchange wishes in return for one of your copies. Offers are never forced, cost nothing to decline and expire after 48 hours. Favourite and locked copies are never asked for.`),
    c.on ? el('p.tiny', { 'data-xc-targets': targets }, targets ? `${targets} wish${targets === 1 ? '' : 'es'} can receive offers.` : 'No wish can receive offers: add an unfinished wish set to exchange or either.') : null,
    el('div.small', { style: { marginTop: '6px' } }, el('b', 'Kept out of exchanges'), ' ', el('button.btn.tiny', { 'data-act': 'xc-optout', onclick: async () => {
      const p = await pickCopies({ title: 'Keep copies out of exchanges', multi: true, filter: (cp) => !c.optOut[cp.uid], note: 'The System Collector will never ask for these copies.' });
      if (p && p.length) { store.mutate((x) => { for (const u of p) XC.setCopyOptOut(x, u, true); }); ctx.refresh(); }
    } }, '+ Choose copies')),
    outs.length ? outs.map((cp) => el('div.row.nowrap', { 'data-xc-out': cp.uid }, copyLine(cp), el('button.btn.tiny.ghost', { 'aria-label': 'Allow in exchanges', onclick: () => { store.mutate((x) => XC.setCopyOptOut(x, cp.uid, false)); ctx.refresh(); } }, '✕')))
      : el('p.tiny.muted', 'None. Every ordinary copy may be asked for.'));
}
export { newListing };
