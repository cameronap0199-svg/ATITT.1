// Wishlist and gifting screens (GDD 8.7 / 8.8 / 8.9): one gifting flow shared by the Shop and
// Friends (choose a friend, choose a product, check it with the game server, confirm cost and
// recipient, send), wishlist buttons, a friend's wishlist and the gift history.
import { el, emoji, fmt, raw, toast, modal, clear, timeAgo, fmtDate } from './ui.js';
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import * as PG from '../../shared/progression.js';
import * as C from '../../shared/constants.js';
import * as G from '../../shared/gifts.js';
import * as gifts from './gifts.js';
import { getCard } from '../../shared/cards/index.js';
import { inspectCard } from './cardView.js';
import { portraitIcon, frameColor } from './art.js';
import { sfx } from './sfx.js';
import { availText, availBadge } from './avail.js';

export const priceEl = (p) => el('span.price', p.lesser ? [emoji(PG.CURRENCY.lesser.icon), fmt(p.lesser)] : null, p.primary ? [emoji(PG.CURRENCY.primary.icon), fmt(p.primary)] : null);
const A = () => store.acct();
const friendsSorted = () => [...A().friends].sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || a.name.localeCompare(b.name));
const productLine = (p, qty = 1) => el('span.row.nowrap', { style: { gap: '6px' } }, emoji(p.icon), el('b', p.name), !p.permanent && qty > 1 ? el('span.pill.small', `×${qty}`) : null);
const groupName = (p) => (p.kind === 'pack' ? 'Boosters' : p.group);

// ---- wishlist buttons ---------------------------------------------------------------------------
export function wishButton(key, { onChange = null, small = true } = {}) {
  const on = gifts.wished(key);
  return el('button.btn.ghost' + (small ? '.tiny' : '.small'), {
    'data-wish': key, 'aria-pressed': on ? 'true' : 'false', 'data-tip': on ? 'On your wishlist: friends who can see it may give it to you' : 'Add to your wishlist',
    onclick: (e) => { e.stopPropagation(); try { const now = gifts.toggleWish(key); toast(now ? 'Added to your wishlist.' : 'Removed from your wishlist.'); if (onChange) onChange(now); } catch (err) { toast(err.message, 'bad', 4); } },
  }, on ? '💜' : '🤍', small ? null : on ? ' On wishlist' : ' Wishlist');
}
export function giftButton(product, { to = null, label = '🎁 Give', cls = '.ghost' } = {}) {
  return el('button.btn.small' + cls, { 'data-gift': product || '', 'data-tip': 'Give this to a friend', 'aria-label': 'Give this to a friend', onclick: (e) => { e.stopPropagation(); giftDialog({ product, to }); } }, label);
}

// ---- the gifting flow ---------------------------------------------------------------------------
// product: a gift key, or null to choose; to: a friend code, or null to choose; forCard: the
// wished card a Themed Booster is given for.
export function giftDialog({ product = null, to = null, forCard = null } = {}) {
  const f = to ? A().friends.find((x) => x.code === to) : null;
  const st = { step: 'who', to: f ? f.code : null, toName: f ? f.name : null, product, qty: 1, note: '', forCard, checked: null, err: null, busy: false, wish: null, filter: '' };
  if (st.to) st.step = st.product ? 'details' : 'what';
  const dlg = modal({ title: '🎁 Send a gift', body: el('div.gift-flow'), actions: [], cls: 'wide' });
  const body = dlg.api.body;
  const render = () => {
    const root = clear(body);
    root.appendChild(el('div.gift-flow', { 'data-gift-step': st.step }, STEPS[st.step](st, render, dlg.api.close)));
    const f2 = root.querySelector('[autofocus]');
    if (f2) setTimeout(() => f2.focus(), 30);
  };
  if (!net.connected()) st.step = 'offline';
  render();
  return dlg;
}
const back = (label, fn) => el('button.btn.ghost', { onclick: fn }, label);
const STEPS = {
  offline(st, render, close) {
    return el('div.col',
      el('p', 'Gifts are delivered through a game server, which checks that your friend can receive them before anything is paid.'),
      el('div.row', el('span.grow'), back('Close', () => close(null)),
        el('button.btn.gold', { onclick: async () => { try { await net.connect(store.settings().social.server || net.defaultUrl()); st.step = st.to ? (st.product ? 'details' : 'what') : 'who'; render(); } catch (e) { toast(`Could not connect: ${e.message}`, 'bad', 4); } } }, 'Connect')));
  },
  who(st, render, close) {
    const list = friendsSorted();
    if (!list.length) {
      return el('div.col', el('p', 'Gifts go to friends. Add friends with their friend code in Friends.'),
        el('div.row', el('span.grow'), back('Close', () => close(null)), el('button.btn.gold', { onclick: () => { close(null); router.go('friends'); } }, 'Open Friends')));
    }
    const p = st.product ? G.giftProduct(st.product) : null;
    const search = el('input.field', { type: 'search', placeholder: 'Search friends…', value: st.filter, 'aria-label': 'Search friends', oninput: (e) => { st.filter = e.target.value; draw(); } });
    const rows = el('div.col', { style: { gap: '6px', maxHeight: '46vh', overflow: 'auto' } });
    const draw = () => {
      clear(rows);
      const q = st.filter.trim().toLowerCase();
      for (const fr of list.filter((x) => !q || x.name.toLowerCase().includes(q) || x.code.toLowerCase().includes(q))) {
        rows.appendChild(el('div.friend', { role: 'button', tabindex: 0, 'data-gift-to': fr.code, style: { cursor: 'pointer' }, onclick: () => pick(fr), onkeydown: (e) => { if (e.key === 'Enter') pick(fr); } },
          el('div.avatar', { style: { borderColor: frameColor(fr.frame) } }, portraitIcon(fr.avatar)),
          el('div.grow', el('b', fr.fav ? '★ ' : '', raw(fr.name)), el('div.tiny.muted', raw(fr.code))),
          el('span.btn.tiny', 'Choose')));
      }
      if (!rows.firstChild) rows.appendChild(el('p.small.muted', 'No friend matches.'));
    };
    const pick = (fr) => { st.to = fr.code; st.toName = fr.name; st.step = st.product ? 'details' : 'what'; st.err = null; render(); };
    draw();
    return el('div.col',
      p ? el('div.row.small', el('span.muted', 'Gift:'), productLine(p)) : null,
      el('h3', { style: { margin: '4px 0' } }, 'Choose a friend'),
      list.length > 6 ? search : null, rows,
      el('div.row', el('span.grow'), back('Cancel', () => close(null))));
  },
  what(st, render, close) {
    const wl = el('div.col', { 'data-friend-wishlist': st.to }, el('p.small.muted', 'Loading their wishlist…'));
    const choose = (key, forCard = null) => { st.product = key; st.forCard = forCard; st.qty = 1; st.step = 'details'; st.err = null; render(); };
    loadWishlist(st, wl, choose);
    const groups = {};
    for (const p of G.giftProducts()) if (G.giftable(p.key)) (groups[groupName(p)] = groups[groupName(p)] || []).push(p);
    const catalog = el('div.col', { style: { gap: '4px' } }, Object.entries(groups).map(([g, ps]) => [
      el('div.tiny.muted', { style: { marginTop: '6px' } }, g),
      // One Themed Booster entry: its Faction is chosen in the next step.
      el('div.gift-products', ps.filter((p) => !(p.pack && p.pack.startsWith('themed:')) || p.pack === 'themed:' + C.FACTIONS[0]).map((p) =>
        el('button.gift-product', { 'data-gift-product': p.key, onclick: () => choose(p.key) }, emoji(p.pack && p.pack.startsWith('themed:') ? G.PACK_INFO.themed.icon : p.icon), el('span.grow', p.pack && p.pack.startsWith('themed:') ? G.PACK_INFO.themed.name : p.name), priceEl(p.price)))),
    ]));
    return el('div.col',
      el('div.row.small', el('span.muted', 'To:'), el('b', raw(st.toName)), el('span.tiny.muted', raw(st.to)), el('span.grow'), back('Change', () => { st.step = 'who'; render(); })),
      el('div.panel.flat', el('div.panel-title', '💜 ', raw(st.toName), ' · ', 'Wishlist'), wl),
      el('details', el('summary', el('b', 'Everything you can give')), catalog),
      el('div.row', el('span.grow'), back('Cancel', () => close(null))));
  },
  details(st, render, close) {
    const p = G.giftProduct(st.product);
    const card = st.forCard ? getCard(st.forCard) : null;
    const cost = G.priceFor(st.product, st.qty);
    const afford = PG.canAfford(A(), cost);
    const note = el('textarea.field', { maxlength: G.NOTE_MAX, rows: 2, placeholder: 'A short note (optional)', 'aria-label': 'Note', value: st.note, oninput: (e) => { st.note = e.target.value; } });
    note.value = st.note;
    const themed = p.kind === 'pack' && p.pack.startsWith('themed:');
    const off = !G.giftable(st.product);
    const go = async () => {
      st.busy = true; st.err = null; render();
      try { st.checked = await gifts.check(st.to, st.product, st.qty); st.step = 'confirm'; } catch (e) { st.err = e.message; }
      st.busy = false; render();
    };
    return el('div.col',
      el('div.row.small', el('span.muted', 'To:'), el('b', raw(st.toName)), el('span.tiny.muted', raw(st.to)), el('span.grow'), back('Change', () => { st.step = 'who'; st.checked = null; render(); })),
      el('div.panel.flat',
        el('div.row', el('span', { style: { fontSize: '34px', fontFamily: 'var(--emoji)' } }, p.icon), el('div.grow', el('h3', { style: { margin: 0 } }, p.name), el('div.small.muted', p.kind === 'pack' ? '12 cards in each pack' : groupName(p))),
          back('Change', () => { st.step = 'what'; st.checked = null; render(); })),
        card ? el('p.small', '💜 ', el('b', card.name), ' · ', 'On their wishlist. Cards are never sold singly: a Themed Booster of its Faction favours its Identities.') : null,
        themed ? el('div.chipset', C.FACTIONS.map((fa) => el('button.chip' + (p.pack === 'themed:' + fa ? '.on' : ''), { onclick: () => { st.product = `pack:themed:${fa}`; render(); } }, C.FACTION_INFO[fa].icon, ' ', fa))) : null,
        p.permanent ? el('p.small.muted', 'A permanent product: given once, never to someone who owns it already.')
          : el('div.row', el('b.small', 'Quantity'), [1, 3, 5, 10].map((n) => el('button.chip' + (st.qty === n ? '.on' : ''), { 'data-gift-qty': n, onclick: () => { st.qty = n; render(); } }, `×${n}`)))),
      note,
      el('div.row', el('span.small.muted', 'Price'), priceEl(cost), el('span.grow'), afford ? null : el('span.pill.bad.small', 'Not enough currency')),
      off ? el('p.small.warn-text', { 'data-gift-off': '' }, G.notOnSale(p), ' ', availText(st.product)) : null,
      st.err ? el('p.small.bad-text', { role: 'alert', 'data-gift-error': '' }, st.err) : null,
      el('div.row', el('span.grow'), back('Cancel', () => close(null)),
        el('button.btn.gold', { 'data-act': 'gift-check', disabled: !afford || st.busy || off, onclick: go }, st.busy ? 'Checking…' : 'Continue')));
  },
  confirm(st, render, close) {
    const p = G.giftProduct(st.product);
    const cost = G.priceFor(st.product, st.qty);
    const fr = A().friends.find((x) => x.code === st.to);
    const after = { lesser: A().currency.lesser - (cost.lesser || 0), primary: A().currency.primary - (cost.primary || 0) };
    const send = async () => {
      st.busy = true; st.err = null; render();
      try {
        const r = await gifts.send({ to: st.to, toName: st.checked.name || st.toName, product: st.product, qty: st.qty, note: st.note.trim() });
        st.sent = r; st.step = 'done'; sfx('coin');
      } catch (e) { st.err = e.message; st.step = 'details'; }
      st.busy = false; render();
    };
    const renamed = fr && st.checked.name && st.checked.name !== fr.name;
    return el('div.col',
      el('h3', { style: { margin: '2px 0' } }, 'Confirm gift'),
      el('table.list-table.gift-confirm',
        el('tr', el('th', 'To'), el('td', el('b', raw(st.checked.name || st.toName)), ' ', el('span.tiny.muted', raw(st.to)), fr ? el('div.tiny.muted', 'Friends since ', fmtDate(fr.since)) : null, renamed ? el('div.tiny.warn-text', 'In your friends list as ', raw(fr.name)) : null)),
        el('tr', el('th', 'Gift'), el('td', productLine(p, st.qty), st.checked.wished ? el('span.pill.small.tear', { style: { marginLeft: '6px' } }, '💜 On their wishlist') : null)),
        st.note.trim() ? el('tr', el('th', 'Note'), el('td', raw(`“${st.note.trim()}”`))) : null,
        el('tr', el('th', 'Price'), el('td', priceEl(cost))),
        el('tr', el('th', 'Your balance after'), el('td', priceEl(after))),
        store.spendProblem(cost) ? el('tr', { 'data-spend-blocked': '' }, el('th', 'Spending controls'), el('td.warn-text', store.spendProblem(cost))) : null),
      el('p.tiny.muted', 'The price is taken now. If the gift cannot be delivered, or your friend sends it back, it is refunded in full.'),
      st.err ? el('p.small.bad-text', { role: 'alert', 'data-gift-error': '' }, st.err) : null,
      el('div.row', el('span.grow'), back('Back', () => { st.step = 'details'; render(); }),
        el('button.btn.gold', { 'data-act': 'gift-send', disabled: st.busy || !PG.canAfford(A(), cost), onclick: send }, st.busy ? 'Sending…' : 'Send gift')));
  },
  done(st, render, close) {
    const p = G.giftProduct(st.product);
    const queued = st.sent && st.sent.queued;
    return el('div.col', { 'data-gift-done': queued ? 'queued' : 'sent' },
      el('div', { style: { fontSize: '42px', textAlign: 'center', fontFamily: 'var(--emoji)' } }, '🎁'),
      el('p', { style: { textAlign: 'center' } }, queued ? 'Paid. The server has not answered yet: the gift is sent as soon as it does, and refunded if it cannot be delivered.' : 'Sent! It waits in your friend’s Mailbox until they open it.'),
      el('div.row', { style: { justifyContent: 'center' } }, productLine(p, st.qty), el('span.muted', '→'), el('b', raw(st.toName))),
      el('div.row', el('span.grow'),
        back('Gift history', () => { close(null); router.go('shop', { tab: 'history', sub: 'sent' }); }),
        el('button.btn', { onclick: () => { st.product = null; st.forCard = null; st.qty = 1; st.note = ''; st.checked = null; st.step = 'what'; render(); } }, 'Send another'),
        el('button.btn.gold', { onclick: () => close(true) }, 'Done')));
  },
};
async function loadWishlist(st, box, choose) {
  try {
    const r = await gifts.wishlistOf(st.to);
    clear(box);
    if (!r.visible) { box.appendChild(el('p.small.muted', raw(st.toName), ' keeps their wishlist private. Choose from everything you can give below.')); return; }
    if (!r.giftable && r.why) box.appendChild(el('p.small.warn-text', r.why));
    if (!r.items.length) { box.appendChild(el('p.small.muted', 'Their wishlist is empty.')); return; }
    box.appendChild(el('div.gift-products', r.items.map((k) => wishItem(k, r.giftable ? choose : null))));
  } catch (e) { clear(box).appendChild(el('p.small.muted', e.message)); }
}
// One wished-for item: a product to give, or a card (given as a Themed Booster of its Faction).
function wishItem(key, choose) {
  if (G.isCardKey(key)) {
    const c = getCard(key);
    if (!c) return null;
    const pack = G.giftProduct(G.themedFor(c.faction));
    return el('div.gift-product.card-wish', { 'data-wish-item': key },
      emoji(c.emoji), el('span.grow', { style: { cursor: 'pointer' }, onclick: () => inspectCard(key, { mode: 'codex' }) }, el('b', c.name), el('div.tiny.muted', c.rarity, ' ', c.type)),
      choose ? el('button.btn.tiny', { 'data-tip': 'Cards are not sold singly: give a booster of its Faction', onclick: () => choose(pack.key, key) }, '🎁 ', pack.pack.startsWith('themed:') ? 'Themed Booster' : 'Booster') : null);
  }
  const p = G.giftProduct(key);
  if (!p) return null;
  return el('div.gift-product', { 'data-wish-item': key }, emoji(p.icon), el('span.grow', el('b', p.name), el('div.tiny.muted', groupName(p))), priceEl(p.price),
    choose ? el('button.btn.tiny.gold', { onclick: () => choose(p.key) }, '🎁 Give') : null);
}

// ---- a friend's wishlist (Friends screen) ----------------------------------------------------------
export function friendWishlistPanel(friend, { sendButton = true } = {}) {
  const box = el('div.col', { 'data-friend-wishlist': friend.code }, el('p.small.muted', net.connected() ? 'Loading…' : 'Connect to a game server to see your friends’ wishlists.'));
  if (net.connected()) {
    const fill = (r) => {
      clear(box);
      if (!r.visible) { box.appendChild(el('p.small.muted', raw(friend.name), ' keeps their wishlist private.')); return; }
      if (!r.giftable && r.why) box.appendChild(el('p.small.warn-text', r.why));
      if (!r.items.length) { box.appendChild(el('p.small.muted', 'Their wishlist is empty.')); return; }
      const choose = (key, forCard = null) => { const d = giftDialog({ product: key, to: friend.code, forCard }); return d; };
      box.appendChild(el('div.gift-products', r.items.map((k) => wishItem(k, r.giftable ? choose : null))));
    };
    const known = gifts.cachedWishlist(friend.code);
    if (known) fill(known);
    else gifts.wishlistOf(friend.code).then(fill).catch((e) => { clear(box).appendChild(el('p.small.muted', e.message)); });
  }
  return el('div.panel', el('div.panel-title', '💜 Wishlist', el('span.grow'), sendButton ? giftButton(null, { to: friend.code, label: '🎁 Send a gift', cls: '.gold' }) : null), box);
}

// ---- my wishlist (Shop → Wishlist) ---------------------------------------------------------------
const VIS = [['private', 'Only me'], ['friends', 'Friends only'], ['public', 'Everyone']];
const ACC = [['friends', 'Friends'], ['favorites', 'Favourite friends only'], ['nobody', 'Nobody']];
export function myWishlist(ctx) {
  const so = store.settings().social;
  const products = gifts.wishProducts().map(G.giftProduct);
  const cards = gifts.wishCards().map(getCard).filter(Boolean);
  const sel = (key, opts, label) => el('label.row.small', { style: { gap: '6px' } }, el('span.muted', label),
    el('select.field', { 'data-setting': key, style: { minHeight: '30px', padding: '3px 6px' }, onchange: (e) => { store.setSetting('social', key, e.target.value); toast('Saved.'); ctx.refresh(); } }, opts.map(([v, l]) => el('option', { value: v, selected: so[key] === v }, l))));
  const own = (p) => G.ownsProduct(A(), p.key);
  return el('div.col',
    el('div.panel', el('div.row', { style: { gap: '14px', flexWrap: 'wrap' } },
      sel('wishlistVisibility', VIS, 'Who can see your wishlist'), sel('gifts', ACC, 'Who can send you gifts'), el('span.grow'),
      el('button.btn.small', { 'data-act': 'gift-friend', onclick: () => giftDialog() }, '🎁 Send a gift')),
      el('p.tiny.muted', { style: { margin: '6px 0 0' } }, net.connected() ? 'Friends who can see your wishlist can give you something from it. Products you own leave it by themselves.' : 'Your wishlist is saved on this device; friends see it while you are connected to a game server.')),
    el('div.two-col',
      el('div.panel', el('div.panel-title', '🎨 Cosmetics and audio'),
        products.length ? el('div.gift-products', products.map((p) => el('div.gift-product', { 'data-wish-item': p.key }, emoji(p.icon), el('span.grow', el('b', p.name), el('div.tiny.muted', groupName(p))),
          own(p) ? el('span.pill.good.small', '✓ Owned') : G.giftable(p.key) ? priceEl(p.price) : availBadge(p.key),
          el('button.btn.tiny.ghost', { 'aria-label': 'Remove from your wishlist', onclick: () => { gifts.toggleWish(p.key, false); ctx.refresh(); } }, '✕'))))
          : el('p.small.muted', 'Add cosmetics and audio with 🤍 in the Shop.')),
      el('div.panel', el('div.panel-title', '🃏 Cards'),
        cards.length ? el('div.gift-products', cards.map((c) => el('div.gift-product', { 'data-wish-item': c.id }, emoji(c.emoji),
          el('span.grow', { style: { cursor: 'pointer' }, onclick: () => inspectCard(c.id, { mode: 'codex' }) }, el('b', c.name), el('div.tiny.muted', c.rarity, ' ', c.type)),
          PG.owned(A(), c.id) ? el('span.pill.good.small', `×${PG.owned(A(), c.id)}`) : null,
          el('button.btn.tiny.ghost', { 'aria-label': 'Remove from your wishlist', onclick: () => { gifts.toggleWish(c.id, false); ctx.refresh(); } }, '✕'))))
          : el('p.small.muted', 'Add cards from their Codex entry (🤍 Wishlist).'))));
}

// ---- history (Shop → Purchases) ----------------------------------------------------------------
const SENT_STATE = { unsent: ['⏳', 'Waiting for the server'], sent: ['📨', 'On its way'], delivered: ['📬', 'In their Mailbox'], claimed: ['🎁', 'Opened'], returned: ['↩️', 'Returned · refunded'], failed: ['⚠️', 'Not sent · refunded'] };
const GOT_STATE = { open: ['📬', 'In your Mailbox'], claiming: ['⏳', 'Opening'], claimed: ['🎁', 'Opened'], returning: ['⏳', 'Going back'], returned: ['↩️', 'Returned'], unknown: ['⚠️', 'Not found on the server'] };
const WHY = {
  sent: { declined: 'your friend sent it back', owned: 'your friend already owned it', expired: 'not opened in time' },
  received: { declined: 'you sent it back', owned: 'you already owned it', expired: 'not opened in time' },
};
export function giftHistory(which) {
  const list = which === 'sent' ? gifts.sent() : gifts.received();
  if (!list.length) return el('div.empty', el('span.big', '🎁'), which === 'sent' ? 'You have not sent any gifts yet.' : 'You have not received any gifts yet.');
  const rows = list.slice(0, 200).map((g) => {
    const [icon, label] = (which === 'sent' ? SENT_STATE : GOT_STATE)[g.state] || ['•', g.state];
    const p = G.giftProduct(g.product);
    return el('tr', { 'data-gift-row': g.id },
      el('td.small.muted', timeAgo(g.at)),
      el('td', p ? productLine(p, g.qty) : raw(g.product)),
      el('td', which === 'sent' ? raw(g.toName) : raw(g.fromName)),
      el('td.small', emoji(icon), ' ', label, g.why && WHY[which][g.why] ? el('span.tiny.muted', ' · ', WHY[which][g.why]) : null, g.msg ? el('div.tiny.muted', g.msg) : null),
      which === 'sent' ? el('td', priceEl(g.price || {})) : el('td.small.muted', g.note ? raw(`“${g.note}”`) : ''));
  });
  return el('div.panel', el('table.list-table', el('tr', el('th', 'When'), el('th', 'Gift'), el('th', which === 'sent' ? 'To' : 'From'), el('th', 'Status'), el('th', which === 'sent' ? 'Price' : 'Note')), rows));
}
