// Wishlists and gifts (GDD 8.7) between friends on a game server.
//
// Each player's client tells the server (gifts.sync) who may send them gifts (friends,
// favourite friends or nobody), who may see their wishlist (private, friends or public) and
// what it holds, and which permanent products (cosmetics, albums, audiobooks) the account
// owns, so that a gift the recipient could not use is refused before anyone pays. These are
// kept for players who are away, with the friends, favourites and blocks they last sent.
//
// One flow serves the Shop and Friends: gifts.check verifies the recipient (a friend code that
// belongs to one account), the friendship both ways, the recipient's preferences, the product,
// whether they own it already and whether one is on its way. The sender's client then takes
// the price and sends gifts.send with an id of its own, so a retry after a lost answer never
// gives twice; a refused gift (gifts.failed) is refunded by the sender's client. A gift waits
// here until the recipient's client has it in their Mailbox (gifts.ack). Opening it
// (gifts.claim) or returning it (gifts.return: declined, or owned already) is reported to the
// sender, whose client refunds a returned gift once. Gifts left unopened for EXPIRE_DAYS go
// back to their senders. On connecting, each player hears of the gifts waiting for them
// (gifts.inbox) and of what became of the gifts they sent (gifts.states), so a client that
// was interrupted can finish what it started. The ledger is saved with the server's data;
// finished gifts are kept for HISTORY_DAYS.
import { giftProduct, giftable, notOnSale, MAX_PACKS, NOTE_MAX, WISH_MAX, isWishKey } from '../shared/gifts.js';
import { hasStrongLanguage, hasLink } from '../shared/textFilter.js';

const CODE_RE = /^KW-\d{6}$/;
const ID_RE = /^g[a-z0-9]{10,24}$/;
export const ACCEPT = ['friends', 'favorites', 'nobody'];
export const WISH_SEE = ['private', 'friends', 'public'];
export const PENDING_MAX = 50;      // unopened gifts one player may have at once
export const SEND_MAX = 20;         // gifts one player may send in ten minutes
const DAY = 24 * 3600 * 1000;
export const EXPIRE_DAYS = 60;
export const HISTORY_DAYS = 90;
const OPEN = new Set(['sent', 'delivered']);
const STATES = ['sent', 'delivered', 'claimed', 'returned'];
const WHY = ['declined', 'owned', 'expired'];

export function installGifts(X) {
  const { HANDLERS, send, error, allow, str, clientByCode } = X;
  const clock = () => (X.now ? X.now() : Date.now());
  const profiles = new Map(); // code -> { name, accept, vis, wish: [], owned: Set, friends: Set, favs: Set, blocked: Set, at }
  const gifts = new Map();    // id -> { id, from, fromName, to, toName, product, qty, note, at, state, why, done }
  const bucket = (c, k) => c[k] || (c[k] = { t: 0, n: 0 });

  const needCode = (c, re) => { if (c.code) return true; error(c, re, 'Gifts need a valid friend code on this server.'); return false; };
  const readCode = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
  // Friends both ways, and no block either way: the sender as connected now, the recipient as
  // they last sent their friends list (kept current by touch while they are connected).
  function friendsBoth(c, code) {
    const P = profiles.get(code);
    return !!(P && c.watch.has(code) && !c.blocked.has(code) && P.friends.has(c.code) && !P.blocked.has(c.code));
  }
  const blockedEither = (c, code) => { const P = profiles.get(code); return c.blocked.has(code) || !!(P && P.blocked.has(c.code)); };
  const onTheWay = (to, key) => [...gifts.values()].some((g) => g.to === to && g.product === key && OPEN.has(g.state));
  const unopened = (to) => [...gifts.values()].filter((g) => g.to === to && OPEN.has(g.state)).length;

  // Everything that must hold before a gift is paid for: { P, product, qty, to } or { why }.
  function verify(c, m) {
    const to = readCode(m.to);
    if (!CODE_RE.test(to)) return { why: 'Friend codes look like KW-123456.' };
    if (to === c.code) return { why: 'You cannot send a gift to yourself.' };
    const product = giftProduct(m.product);
    if (!product) return { why: 'That product cannot be given as a gift.' };
    if (!giftable(product.key, clock())) return { why: notOnSale(product) };
    const qty = product.permanent ? 1 : Number(m.qty ?? 1);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_PACKS) return { why: `Choose from 1 to ${MAX_PACKS} packs.` };
    const P = profiles.get(to);
    if (!P) return { why: 'That player has not used gifts on this server yet, so their gift settings are unknown. Try again after they connect.' };
    if (!friendsBoth(c, to)) return { why: 'Gifts go to friends only: you must be friends with each other.' };
    if (P.accept === 'nobody') return { why: `${P.name} does not accept gifts.` };
    if (P.accept === 'favorites' && !P.favs.has(c.code)) return { why: `${P.name} accepts gifts from favourite friends only.` };
    if (product.permanent && P.owned.has(product.key)) return { why: `${P.name} already owns ${product.name}.` };
    if (product.permanent && onTheWay(to, product.key)) return { why: `A gift of ${product.name} is already on its way to ${P.name}.` };
    if (unopened(to) >= PENDING_MAX) return { why: `${P.name} has too many unopened gifts. Try again later.` };
    return { P, product, qty, to };
  }
  const wishVisible = (P, c, code) => code === c.code || (P.vis === 'public' && !blockedEither(c, code)) || (P.vis === 'friends' && friendsBoth(c, code));
  const forRecipient = (g) => ({ id: g.id, from: g.from, fromName: g.fromName, product: g.product, qty: g.qty, note: g.note, at: g.at, state: g.state, why: g.why || null });
  const forSender = (g) => ({ id: g.id, to: g.to, toName: g.toName, product: g.product, qty: g.qty, state: g.state, why: g.why || null, at: g.at, done: g.done || null });
  const live = (code) => { const o = clientByCode(code); return o && o.ws ? o : null; };
  // A gift moved on: its sender hears of it now, or when they next connect (gifts.states).
  function settle(g, state, why = null) {
    g.state = state;
    g.why = why;
    g.done = clock();
    const P = profiles.get(g.to);
    if (state === 'claimed' && P) { const p = giftProduct(g.product); if (p && p.permanent) P.owned.add(g.product); }
    const s = live(g.from);
    if (s) send(s, { t: 'gifts.state', gift: forSender(g) });
    // The recipient's Mailbox hears when an unopened gift went back by itself.
    if (why === 'expired') { const r = live(g.to); if (r) send(r, { t: 'gifts.inbox', list: [forRecipient(g)] }); }
    save();
  }
  // The recipient's own gift, still open; otherwise the answer is its state as it stands.
  function take(c, m) {
    const g = typeof m.id === 'string' ? gifts.get(m.id) : null;
    if (!g || g.to !== c.code) { send(c, { t: 'gifts.ok', re: m.t, id: typeof m.id === 'string' ? m.id.slice(0, 30) : null, state: 'unknown' }); return null; }
    if (!OPEN.has(g.state)) { send(c, { t: 'gifts.ok', re: m.t, id: g.id, state: g.state, why: g.why || null }); return null; }
    return g;
  }
  const failed = (c, id, msg, code = null) => send(c, { t: 'gifts.failed', id, msg, code });

  Object.assign(HANDLERS, {
    // The player's gift settings, wishlist and permanent products (sent on connecting and on change).
    'gifts.sync'(c, m) {
      if (!c.code || !allow(bucket(c, 'giftSyncRate'), 30, 60000)) return;
      const P = profiles.get(c.code) || { owned: new Set(), friends: new Set(), favs: new Set(), blocked: new Set() };
      P.name = c.profile.name;
      P.accept = ACCEPT.includes(m.accept) ? m.accept : 'friends';
      P.vis = WISH_SEE.includes(m.vis) ? m.vis : 'friends';
      P.wish = [...new Set((Array.isArray(m.wish) ? m.wish : []).filter(isWishKey))].slice(0, WISH_MAX);
      P.owned = new Set((Array.isArray(m.owned) ? m.owned : []).slice(0, 2000).filter((k) => (giftProduct(k) || {}).permanent));
      // Friends as this connection last sent them (not before it has: a new connection's list
      // is empty until friends.watch arrives).
      if (c.giftWatch) { P.friends = new Set(c.watch); P.favs = new Set(c.favs || []); P.blocked = new Set(c.blocked); }
      P.at = clock();
      profiles.set(c.code, P);
      save();
    },
    // A player's wishlist, as far as its visibility lets this player see it.
    'gifts.wishlist'(c, m) {
      if (!needCode(c, m.t)) return;
      if (!allow(bucket(c, 'giftLookRate'), 30, 60000)) return error(c, m.t, 'Too many requests: try again shortly.', 'rate');
      const code = readCode(m.code);
      const P = profiles.get(code);
      if (!P || !wishVisible(P, c, code)) return send(c, { t: 'gifts.wishlist', code, visible: false, items: [] });
      const v = code === c.code ? { why: null } : verify(c, { to: code, product: 'pack:standard', qty: 1 });
      send(c, { t: 'gifts.wishlist', code, name: P.name, vis: P.vis, visible: true, items: P.wish, giftable: !!v.P, why: v.P ? null : v.why });
    },
    // May this gift be sent? Asked before the sender confirms and pays.
    'gifts.check'(c, m) {
      if (!needCode(c, m.t)) return;
      if (!allow(bucket(c, 'giftLookRate'), 30, 60000)) return error(c, m.t, 'Too many requests: try again shortly.', 'rate');
      const v = verify(c, m);
      if (!v.P) return error(c, m.t, v.why);
      send(c, { t: 'gifts.checked', to: v.to, name: v.P.name, product: v.product.key, qty: v.qty, wished: v.P.wish.includes(v.product.key) && wishVisible(v.P, c, v.to) });
    },
    // Send a paid gift. The id is the sender's own: sending it again answers as before.
    'gifts.send'(c, m) {
      if (!needCode(c, m.t)) return;
      const id = typeof m.id === 'string' && ID_RE.test(m.id) ? m.id : null;
      if (!id) return error(c, m.t, 'That gift could not be read.');
      const old = gifts.get(id);
      if (old) {
        if (old.from !== c.code) return failed(c, id, 'That gift could not be read.');
        return send(c, { t: 'gifts.sent', id, gift: forSender(old) });
      }
      if (!allow(bucket(c, 'giftRate'), SEND_MAX, 10 * 60000)) return failed(c, id, 'You are sending gifts very quickly. Try again in a few minutes.', 'rate');
      const v = verify(c, m);
      if (!v.P) return failed(c, id, v.why);
      const note = str(m.note, NOTE_MAX);
      if (hasStrongLanguage(note)) return failed(c, id, 'Gift notes cannot contain strong language.');
      if (hasLink(note)) return failed(c, id, 'Gift notes cannot contain links.');
      const g = { id, from: c.code, fromName: c.profile.name, to: v.to, toName: v.P.name, product: v.product.key, qty: v.qty, note, at: clock(), state: 'sent', why: null, done: null };
      gifts.set(id, g);
      save();
      const o = live(g.to);
      if (o) send(o, { t: 'gifts.inbox', list: [forRecipient(g)] });
      send(c, { t: 'gifts.sent', id, gift: forSender(g) });
    },
    // The recipient's client has these gifts in its Mailbox.
    'gifts.ack'(c, m) {
      if (!c.code || !Array.isArray(m.ids)) return;
      for (const id of m.ids.slice(0, 100)) { const g = typeof id === 'string' ? gifts.get(id) : null; if (g && g.to === c.code && g.state === 'sent') settle(g, 'delivered'); }
    },
    // Open a gift: its contents are added by the recipient's client once this answers.
    'gifts.claim'(c, m) {
      if (!needCode(c, m.t)) return;
      const g = take(c, m);
      if (!g) return;
      settle(g, 'claimed');
      send(c, { t: 'gifts.ok', re: m.t, id: g.id, state: g.state, why: null });
    },
    // Declined, or owned already: back to the sender, whose client refunds it.
    'gifts.return'(c, m) {
      if (!needCode(c, m.t)) return;
      const g = take(c, m);
      if (!g) return;
      settle(g, 'returned', m.why === 'owned' ? 'owned' : 'declined');
      send(c, { t: 'gifts.ok', re: m.t, id: g.id, state: g.state, why: g.why });
    },
  });

  // On connecting: the gifts sent to this player (unopened ones, and what became of recent
  // ones), and what became of the gifts they sent.
  function hello(c) {
    if (!c.code) return;
    const now = clock();
    const recent = (g) => OPEN.has(g.state) || now - (g.done || g.at) < HISTORY_DAYS * DAY;
    const inbox = [...gifts.values()].filter((g) => g.to === c.code && recent(g)).sort((a, b) => b.at - a.at).slice(0, 150).map(forRecipient);
    send(c, { t: 'gifts.inbox', list: inbox, all: true });
    const mine = [...gifts.values()].filter((g) => g.from === c.code && recent(g)).sort((a, b) => b.at - a.at).slice(0, 300).map(forSender);
    send(c, { t: 'gifts.states', list: mine, all: true });
    const P = profiles.get(c.code);
    if (P) P.name = c.profile.name;
  }
  // Friends, favourites and blocks as this player just sent them: remembered for when they are away.
  function touch(c) {
    if (!c || !c.code) return;
    c.giftWatch = true;
    const P = profiles.get(c.code);
    if (!P) return;
    P.friends = new Set(c.watch); P.favs = new Set(c.favs || []); P.blocked = new Set(c.blocked);
    P.name = c.profile.name;
    save();
  }
  // A new name while connected.
  function named(c) { const P = c && c.code ? profiles.get(c.code) : null; if (P && P.name !== c.profile.name) { P.name = c.profile.name; save(); } }
  // Unopened gifts go back after EXPIRE_DAYS; finished ones are forgotten after HISTORY_DAYS.
  function sweep(now = clock()) {
    for (const g of [...gifts.values()]) {
      if (OPEN.has(g.state) && now - g.at > EXPIRE_DAYS * DAY) settle(g, 'returned', 'expired');
      else if (!OPEN.has(g.state) && now - (g.done || g.at) > HISTORY_DAYS * DAY) { gifts.delete(g.id); save(); }
    }
  }

  function snapshot() {
    return {
      v: 1,
      profiles: [...profiles].map(([code, P]) => [code, { name: P.name, accept: P.accept, vis: P.vis, wish: P.wish, owned: [...P.owned], friends: [...P.friends], favs: [...P.favs], blocked: [...P.blocked], at: P.at }]),
      gifts: [...gifts.values()],
    };
  }
  function save() { if (X.data) X.data.later('gifts', snapshot); }
  function load(json) {
    if (!json || json.v !== 1) return 0;
    const codes = (a) => new Set((Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && CODE_RE.test(x)));
    for (const [code, o] of Array.isArray(json.profiles) ? json.profiles : []) {
      if (typeof code !== 'string' || !CODE_RE.test(code) || !o || typeof o !== 'object') continue;
      profiles.set(code, {
        name: String(o.name || code).slice(0, 20), accept: ACCEPT.includes(o.accept) ? o.accept : 'friends', vis: WISH_SEE.includes(o.vis) ? o.vis : 'friends',
        wish: (Array.isArray(o.wish) ? o.wish : []).filter(isWishKey).slice(0, WISH_MAX),
        owned: new Set((Array.isArray(o.owned) ? o.owned : []).filter((k) => (giftProduct(k) || {}).permanent)),
        friends: codes(o.friends), favs: codes(o.favs), blocked: codes(o.blocked), at: +o.at || 0,
      });
    }
    let n = 0;
    for (const g of Array.isArray(json.gifts) ? json.gifts : []) {
      if (!g || typeof g.id !== 'string' || !ID_RE.test(g.id) || !CODE_RE.test(g.from) || !CODE_RE.test(g.to) || !giftProduct(g.product) || !STATES.includes(g.state)) continue;
      gifts.set(g.id, {
        id: g.id, from: g.from, fromName: String(g.fromName || g.from).slice(0, 20), to: g.to, toName: String(g.toName || g.to).slice(0, 20), product: g.product,
        qty: Number.isInteger(g.qty) && g.qty >= 1 && g.qty <= MAX_PACKS ? g.qty : 1, note: typeof g.note === 'string' ? g.note.slice(0, NOTE_MAX) : '',
        at: +g.at || 0, state: g.state, why: WHY.includes(g.why) ? g.why : null, done: +g.done || null,
      });
      n++;
    }
    return n;
  }
  return { hello, touch, named, sweep, load, snapshot, get: (id) => gifts.get(id) || null, profile: (code) => profiles.get(code) || null };
}
