// Wishlists and gifts (shared/gifts.js, server/gifts.js): the catalog, every check before a
// gift is paid for, sends that count once, delivery to players who are away, opening and
// returning, expiry, wishlist visibility and saving, then a gift over a real server.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer, CFG } from '../server/server.js';
import { installGifts, SEND_MAX, PENDING_MAX, EXPIRE_DAYS, HISTORY_DAYS } from '../server/gifts.js';
import { giftProduct, giftProducts, rewardFor, priceFor, isWishKey, isCardKey, themedFor, giftable, ownsProduct, ownedKeys, giftLabel, MAX_PACKS } from '../shared/gifts.js';
import { newAccount, grant } from '../shared/progression.js';
import * as C from '../shared/constants.js';
import * as W from '../shared/wallet.js';

CFG.quiet = true;
CFG.officialTournaments = false;
CFG.dataDir = '';
const DAY = 24 * 3600 * 1000;

test('the gift catalog: packs, cosmetics and audio sold in the Shop, with prices and rewards', () => {
  const all = giftProducts();
  const packs = all.filter((p) => p.kind === 'pack');
  // The named-set booster, an Event Booster Pack per event, and the retired boosters (kept for
  // gift histories, never giftable).
  assert.equal(packs.length, 1 + 4 + 1 + C.FACTIONS.length);
  assert.ok(packs.filter((p) => p.retired).every((p) => p.pack === 'collector' || p.pack.startsWith('themed:')));
  assert.ok(packs.filter((p) => p.retired).every((p) => !giftable(p.key)), 'retired boosters cannot be given');
  assert.ok(all.some((p) => p.kind === 'cosmetic') && all.some((p) => p.kind === 'audio'));
  for (const p of all) {
    assert.equal(giftProduct(p.key), p);
    assert.ok(p.price && !W.isFree(p.price), `${p.key} has a price`);
    assert.equal(p.permanent, p.kind !== 'pack');
  }
  const f = C.FACTIONS[0];
  assert.equal(themedFor(f), 'pack:standard', 'a wished card is given as the named-set booster');
  assert.deepEqual(rewardFor('pack:event:launch', 3), { packs: { 'event:launch': 3 } });
  assert.deepEqual(rewardFor('pack:standard', 99), { packs: { standard: MAX_PACKS } });
  const cos = all.find((p) => p.kind === 'cosmetic');
  const audio = all.find((p) => p.kind === 'audio');
  assert.deepEqual(rewardFor(cos.key), { unlock: cos.id });
  assert.deepEqual(rewardFor(audio.key), { audio: [audio.id] });
  assert.equal(priceFor('pack:standard', 4).fabric, giftProduct('pack:standard').price.fabric * 4);
  assert.deepEqual(priceFor(cos.key, 5), priceFor(cos.key, 1), 'a permanent product is given once');
  assert.equal(priceFor('nope'), null);
  // Wishlists hold cards, cosmetics and audio products (GDD 8.7); packs are given, not wished for.
  assert.ok(isCardKey('KF-001') && isWishKey('KF-001') && isWishKey(cos.key) && isWishKey(audio.key));
  assert.ok(!isWishKey('pack:standard') && !isWishKey('KF-1') && !isWishKey('cos:nothing') && !isWishKey(7));
  assert.match(giftLabel('pack:standard', 3), /^3 × /);
  // What an account owns, and what a claimed gift adds to it.
  const A = newAccount();
  assert.equal(ownsProduct(A, cos.key), false);
  assert.ok(!ownedKeys(A).includes(cos.key));
  grant(A, rewardFor(cos.key));
  grant(A, rewardFor(audio.key));
  grant(A, rewardFor(`pack:themed:${f}`, 2));
  grant(A, rewardFor(`pack:themed:${f}`, 1));
  assert.ok(ownsProduct(A, cos.key) && ownsProduct(A, audio.key));
  assert.ok(ownedKeys(A).includes(cos.key) && ownedKeys(A).includes(audio.key));
  assert.equal(A.inventory.packs[`themed:${f}`], 3, 'packs add up in the inventory');
  assert.equal(ownsProduct(A, 'pack:standard'), false, 'packs are never "owned"');
});

// ---- the module with a stand-in server -------------------------------------------------------
function harness() {
  const sent = [];
  const byCode = new Map();
  let now = Date.UTC(2026, 5, 1);
  const saves = [];
  const X = {
    HANDLERS: {}, clientByCode: (code) => byCode.get(code) || null,
    send: (c, m) => { if (c && c.ws) sent.push({ code: c.code, m }); }, error: (c, re, msg, code) => sent.push({ code: c.code, m: { t: 'error', re, msg, code } }),
    allow(bucket, max, ms) { if (now - bucket.t > ms) { bucket.t = now; bucket.n = 0; } return ++bucket.n <= max; },
    str: (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, n) : ''),
    now: () => now, data: { later: (name, f) => saves.push(name) },
  };
  const G = installGifts(X);
  const client = (name, code) => { const c = { id: 'c-' + name, code, ws: {}, profile: { name }, blocked: new Set(), watch: new Set(), favs: new Set() }; if (code) byCode.set(code, c); return c; };
  // Send a request and take the last reply addressed to that player.
  const h = (c, m) => { const n = sent.length; X.HANDLERS[m.t](c, m); const r = sent.slice(n).filter((x) => x.code === c.code); return r.length ? r[r.length - 1].m : null; };
  const to = (c, t) => sent.filter((x) => x.code === c.code && x.m.t === t).map((x) => x.m);
  const watch = (c, codes, o = {}) => { c.watch = new Set(codes); c.blocked = new Set(o.blocked || []); c.favs = new Set(o.favs || []); G.touch(c); };
  const sync = (c, o = {}) => X.HANDLERS['gifts.sync'](c, { accept: 'friends', vis: 'friends', wish: [], owned: [], ...o });
  const befriend = (a, b) => { watch(a, [...a.watch, b.code], { blocked: [...a.blocked], favs: [...a.favs] }); watch(b, [...b.watch, a.code], { blocked: [...b.blocked], favs: [...b.favs] }); };
  let n = 0;
  const gid = () => 'g' + (++n).toString(36).padStart(12, '0');
  return { X, G, client, h, to, sent, watch, sync, befriend, gid, saves, tick: (ms) => { now += ms; }, now: () => now };
}
const COS = () => giftProducts().find((p) => p.kind === 'cosmetic');
const AUDIO = () => giftProducts().find((p) => p.kind === 'audio');

test('every check before a gift is paid for', () => {
  const { client, h, sync, befriend, watch } = harness();
  const A = client('Alder', 'KW-740001');
  const B = client('Birch', 'KW-740002');
  const anon = client('Nobody', null);
  const check = (c, o) => h(c, { t: 'gifts.check', to: B.code, product: 'pack:standard', qty: 1, ...o });
  assert.match(check(anon).msg, /friend code/);
  sync(A);
  assert.match(check(A, { to: 'nonsense' }).msg, /look like KW-/);
  assert.match(check(A, { to: A.code }).msg, /yourself/);
  assert.match(check(A, { product: 'pack:gold' }).msg, /cannot be given/);
  assert.match(check(A).msg, /not used gifts/, 'a player whose settings are unknown cannot be sent gifts');
  sync(B);
  assert.match(check(A).msg, /friends with each other/);
  watch(A, [B.code]);
  assert.match(check(A).msg, /friends with each other/, 'one-way friendship is not enough');
  watch(B, [A.code]);
  const ok = check(A, { qty: 3 });
  assert.equal(ok.t, 'gifts.checked');
  assert.equal(ok.name, 'Birch');
  assert.equal(ok.qty, 3);
  assert.match(check(A, { qty: 0 }).msg, /1 to 10/);
  assert.match(check(A, { qty: 11 }).msg, /1 to 10/);
  assert.match(check(A, { qty: 2.5 }).msg, /1 to 10/);
  // Blocks win, either way.
  watch(B, [A.code], { blocked: [A.code] });
  assert.match(check(A).msg, /friends with each other/);
  watch(B, [A.code]);
  watch(A, [B.code], { blocked: [B.code] });
  assert.match(check(A).msg, /friends with each other/);
  watch(A, [B.code]);
  // The recipient's controls over receiving gifts.
  sync(B, { accept: 'nobody' });
  assert.match(check(A).msg, /does not accept gifts/);
  sync(B, { accept: 'favorites' });
  assert.match(check(A).msg, /favourite friends only/);
  watch(B, [A.code], { favs: [A.code] });
  assert.equal(check(A).t, 'gifts.checked');
  // Ownership: a permanent product the recipient owns already is refused.
  const cos = COS();
  sync(B, { owned: [cos.key, 'pack:standard', 'junk'] });
  assert.match(check(A, { product: cos.key }).msg, /already owns/);
  assert.equal(check(A, { product: AUDIO().key }).t, 'gifts.checked');
  // A wished-for product is marked as such when the wishlist is visible to the sender.
  sync(B, { wish: [AUDIO().key, 'KF-002', 'pack:standard'] });
  assert.equal(check(A, { product: AUDIO().key }).wished, true);
  sync(B, { wish: [AUDIO().key], vis: 'private' });
  assert.equal(check(A, { product: AUDIO().key }).wished, false, 'a private wishlist is not revealed');
  befriend(A, client('Cedar', 'KW-740003'));
});

test('a gift is sent once, reaches its recipient now or later, and is opened or returned', () => {
  const { client, h, to, sync, befriend, gid, G, X } = harness();
  const A = client('Alder', 'KW-740011');
  const B = client('Birch', 'KW-740012');
  sync(A); sync(B);
  befriend(A, B);
  const cos = COS();
  const id = gid();
  const send = (o = {}) => h(A, { t: 'gifts.send', id, to: B.code, product: cos.key, note: 'For the forest walk.', ...o });
  const r = send();
  assert.equal(r.t, 'gifts.sent');
  assert.equal(r.gift.state, 'sent');
  assert.equal(r.gift.toName, 'Birch');
  let inbox = to(B, 'gifts.inbox');
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].list[0].id, id);
  assert.equal(inbox[0].list[0].note, 'For the forest walk.');
  assert.equal(inbox[0].list[0].fromName, 'Alder');
  // Sending the same id again (an answer was lost) gives nothing more.
  const again = send();
  assert.equal(again.t, 'gifts.sent');
  assert.equal(to(B, 'gifts.inbox').length, 1, 'no second gift');
  // Another of the same permanent product cannot be on its way at once.
  const second = h(A, { t: 'gifts.send', id: gid(), to: B.code, product: cos.key });
  assert.equal(second.t, 'gifts.failed');
  assert.match(second.msg, /already on its way/);
  // Notes are screened.
  assert.match(h(A, { t: 'gifts.send', id: gid(), to: B.code, product: 'pack:standard', note: 'what the shit' }).msg, /strong language/);
  assert.match(h(A, { t: 'gifts.send', id: gid(), to: B.code, product: 'pack:standard', note: 'see www.example.com' }).msg, /links/);
  assert.match(h(A, { t: 'gifts.send', id: 'bad id', to: B.code, product: 'pack:standard' }).msg, /could not be read/);
  // Somebody else cannot reuse an id, open or return another player's gift.
  const C3 = client('Cedar', 'KW-740013');
  sync(C3);
  befriend(C3, B);
  assert.equal(h(C3, { t: 'gifts.send', id, to: B.code, product: 'pack:standard' }).t, 'gifts.failed');
  assert.equal(h(C3, { t: 'gifts.claim', id }).state, 'unknown');
  assert.equal(G.get(id).state, 'sent');
  // In the Mailbox: the sender hears of it.
  X.HANDLERS['gifts.ack'](B, { ids: [id, 'gnothing00000'] });
  assert.equal(G.get(id).state, 'delivered');
  assert.equal(to(A, 'gifts.state').at(-1).gift.state, 'delivered');
  // Opened: the sender hears of it, the product counts as owned, a second open changes nothing.
  const claim = h(B, { t: 'gifts.claim', id });
  assert.deepEqual([claim.t, claim.state], ['gifts.ok', 'claimed']);
  assert.equal(to(A, 'gifts.state').at(-1).gift.state, 'claimed');
  assert.ok(G.profile(B.code).owned.has(cos.key));
  const n = to(A, 'gifts.state').length;
  assert.equal(h(B, { t: 'gifts.claim', id }).state, 'claimed');
  assert.equal(h(B, { t: 'gifts.return', id }).state, 'claimed', 'an opened gift cannot be returned');
  assert.equal(to(A, 'gifts.state').length, n);
  assert.match(h(A, { t: 'gifts.check', to: B.code, product: cos.key }).msg, /already owns/);
  // Declined and owned-already gifts go back to the sender.
  const p1 = gid(), p2 = gid();
  h(A, { t: 'gifts.send', id: p1, to: B.code, product: 'pack:standard', qty: 2 });
  h(A, { t: 'gifts.send', id: p2, to: B.code, product: AUDIO().key });
  assert.equal(h(B, { t: 'gifts.return', id: p1 }).why, 'declined');
  assert.equal(h(B, { t: 'gifts.return', id: p2, why: 'owned' }).why, 'owned');
  const st = to(A, 'gifts.state').at(-1).gift;
  assert.deepEqual([st.id, st.state, st.why], [p2, 'returned', 'owned']);
  assert.equal(G.get(p1).qty, 2);
});

test('players who are away: gifts wait for them, and senders hear what became of theirs', () => {
  const { client, h, to, sync, befriend, gid, G, tick } = harness();
  const A = client('Alder', 'KW-740021');
  const B = client('Birch', 'KW-740022');
  sync(A); sync(B);
  befriend(A, B);
  B.ws = null; // away: the checks use the friends and settings Birch last sent
  const id = gid();
  assert.equal(h(A, { t: 'gifts.send', id, to: B.code, product: 'pack:standard', qty: 2 }).t, 'gifts.sent');
  assert.equal(to(B, 'gifts.inbox').length, 0);
  // Back: the inbox lists it, and claims made while the answer was lost can be finished.
  B.ws = {};
  G.hello(B);
  const inbox = to(B, 'gifts.inbox').at(-1);
  assert.equal(inbox.all, true);
  assert.deepEqual(inbox.list.map((g) => [g.id, g.state, g.qty]), [[id, 'sent', 2]]);
  // The sender, away meanwhile, hears on connecting.
  A.ws = null;
  h(B, { t: 'gifts.claim', id });
  A.ws = {};
  G.hello(A);
  const states = to(A, 'gifts.states').at(-1);
  assert.deepEqual(states.list.map((g) => [g.id, g.state]), [[id, 'claimed']]);
  // Unopened gifts go back after a while, and old history is forgotten.
  const late = gid();
  h(A, { t: 'gifts.send', id: late, to: B.code, product: 'pack:standard' });
  tick((EXPIRE_DAYS + 1) * DAY);
  G.sweep();
  assert.deepEqual([G.get(late).state, G.get(late).why], ['returned', 'expired']);
  assert.equal(to(A, 'gifts.state').at(-1).gift.why, 'expired');
  assert.equal(to(B, 'gifts.inbox').at(-1).list[0].why, 'expired', "the recipient's Mailbox hears too");
  tick((HISTORY_DAYS + 1) * DAY);
  G.sweep();
  assert.equal(G.get(late), null);
  assert.equal(G.get(id), null);
});

test('limits: unopened gifts per player and gifts sent in ten minutes', () => {
  const { client, h, sync, befriend, gid, tick } = harness();
  const A = client('Alder', 'KW-740031');
  const B = client('Birch', 'KW-740032');
  const D = client('Dogwood', 'KW-740033');
  sync(A); sync(B); sync(D);
  befriend(A, B); befriend(D, B); befriend(A, D);
  for (let i = 0; i < SEND_MAX; i++) assert.equal(h(A, { t: 'gifts.send', id: gid(), to: B.code, product: 'pack:standard' }).t, 'gifts.sent');
  const fast = h(A, { t: 'gifts.send', id: gid(), to: B.code, product: 'pack:standard' });
  assert.deepEqual([fast.t, fast.code], ['gifts.failed', 'rate']);
  tick(11 * 60000);
  for (let i = SEND_MAX; i < PENDING_MAX; i++) h(i % 2 ? A : D, { t: 'gifts.send', id: gid(), to: B.code, product: 'pack:standard' });
  const full = h(D, { t: 'gifts.send', id: gid(), to: B.code, product: 'pack:standard' });
  assert.match(full.msg, /too many unopened gifts/);
});

test('wishlists are seen as their owner chose: privately, by friends or by anyone', () => {
  const { client, h, sync, befriend, watch } = harness();
  const A = client('Alder', 'KW-740041');
  const B = client('Birch', 'KW-740042');
  const S = client('Stranger', 'KW-740043');
  sync(A); sync(S);
  befriend(A, B);
  const wish = ['KF-010', COS().key, AUDIO().key];
  const look = (c) => h(c, { t: 'gifts.wishlist', code: B.code });
  sync(B, { wish: [...wish, 'pack:standard', 'KF-01'], vis: 'private' });
  assert.equal(look(A).visible, false);
  assert.deepEqual(look(B).items, wish, 'its owner always sees it; only wishable keys are kept');
  sync(B, { wish, vis: 'friends' });
  const seen = look(A);
  assert.deepEqual([seen.visible, seen.items, seen.giftable, seen.name], [true, wish, true, 'Birch']);
  assert.equal(look(S).visible, false);
  sync(B, { wish, vis: 'public', accept: 'nobody' });
  const pub = look(S);
  assert.equal(pub.visible, true);
  assert.equal(pub.giftable, false);
  assert.match(pub.why, /friends with each other/);
  assert.match(look(A).why, /does not accept gifts/);
  watch(B, [A.code], { blocked: [S.code] });
  assert.equal(look(S).visible, false, 'a blocked player sees nothing');
});

test('gift settings, wishlists and the ledger are saved and come back', () => {
  const { client, h, sync, befriend, gid, G, X, saves } = harness();
  const A = client('Alder', 'KW-740051');
  const B = client('Birch', 'KW-740052');
  sync(A); sync(B, { accept: 'favorites', vis: 'public', wish: ['KF-020'], owned: [COS().key] });
  befriend(A, B);
  B.favs = new Set([A.code]); G.touch(B);
  const id = gid();
  h(A, { t: 'gifts.send', id, to: B.code, product: 'pack:standard', qty: 4, note: 'Hello' });
  assert.ok(saves.includes('gifts'));
  const json = JSON.parse(JSON.stringify(G.snapshot()));
  json.gifts.push({ id: 'bad', from: 'x', to: 'y', product: 'pack:standard', state: 'sent' }, { id: 'gzzzzzzzzzzz', from: A.code, to: B.code, product: 'pack:nothing', state: 'sent' });
  json.profiles.push(['nonsense', {}]);
  const Y = { ...X, HANDLERS: {}, data: null };
  const G2 = installGifts(Y);
  assert.equal(G2.load(json), 1);
  assert.equal(G2.load({ v: 2 }), 0);
  const g = G2.get(id);
  assert.deepEqual([g.from, g.to, g.qty, g.note, g.state], [A.code, B.code, 4, 'Hello', 'sent']);
  const P = G2.profile(B.code);
  assert.deepEqual([P.accept, P.vis, P.wish, [...P.owned], [...P.favs]], ['favorites', 'public', ['KF-020'], [COS().key], [A.code]]);
  assert.ok(P.friends.has(A.code));
  assert.equal(G2.profile('nonsense'), null);
});

// ---- over a real server ---------------------------------------------------------------------
let srv;
before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1' }); });
after(async () => { await srv.close(); });
async function player(name, code) {
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    const w = waiters.find((x) => x.pred(m));
    if (w) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.timer); w.res(m); } else inbox.push(m);
  });
  await new Promise((r) => ws.on('open', r));
  const P = {
    name, code, send: (m) => ws.send(JSON.stringify(m)), close: () => new Promise((r) => { ws.on('close', r); ws.close(); }),
    wait(pred, ms = 8000) {
      const f = typeof pred === 'string' ? (m) => m.t === pred : pred;
      const i = inbox.findIndex(f);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const w = { pred: f, res, timer: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error(`${name}: timed out waiting for ${typeof pred === 'string' ? pred : 'a message'}`)); }, ms) };
        waiters.push(w);
      });
    },
  };
  P.send({ t: 'hello', name, code, accountId: 'acct-' + name });
  await P.wait('welcome');
  return P;
}
test('over a real server: a gift from one friend to another, also while the recipient is away', async () => {
  const A = await player('Hazel', 'KW-741001');
  let B = await player('Rowan', 'KW-741002');
  for (const [p, q] of [[A, B], [B, A]]) {
    p.send({ t: 'friends.watch', codes: [q.code], blocked: [], favs: [] });
    await p.wait('presence.list');
    p.send({ t: 'gifts.sync', accept: 'friends', vis: 'friends', wish: ['KF-033'], owned: [] });
  }
  A.send({ t: 'gifts.wishlist', code: B.code });
  const wl = await A.wait('gifts.wishlist');
  assert.deepEqual([wl.visible, wl.items, wl.giftable], [true, ['KF-033'], true]);
  A.send({ t: 'gifts.check', to: B.code, product: 'pack:standard', qty: 2 });
  assert.equal((await A.wait('gifts.checked')).name, 'Rowan');
  A.send({ t: 'gifts.send', id: 'gtestgift0001', to: B.code, product: 'pack:standard', qty: 2, note: 'Good luck!' });
  assert.equal((await A.wait('gifts.sent')).gift.state, 'sent');
  const got = await B.wait((m) => m.t === 'gifts.inbox' && m.list.some((g) => g.id === 'gtestgift0001'));
  assert.equal(got.list[0].note, 'Good luck!');
  B.send({ t: 'gifts.ack', ids: ['gtestgift0001'] });
  assert.equal((await A.wait('gifts.state')).gift.state, 'delivered');
  B.send({ t: 'gifts.claim', id: 'gtestgift0001' });
  assert.equal((await B.wait((m) => m.t === 'gifts.ok')).state, 'claimed');
  assert.equal((await A.wait('gifts.state')).gift.state, 'claimed');
  // Away: the gift waits, and is listed when Rowan connects again.
  await B.close();
  A.send({ t: 'gifts.send', id: 'gtestgift0002', to: B.code, product: 'pack:standard' });
  assert.equal((await A.wait('gifts.sent')).id, 'gtestgift0002');
  B = await player('Rowan', 'KW-741002');
  const back = await B.wait((m) => m.t === 'gifts.inbox' && m.all);
  assert.deepEqual(back.list.map((g) => [g.id, g.state]), [['gtestgift0002', 'sent'], ['gtestgift0001', 'claimed']]);
  B.send({ t: 'gifts.return', id: 'gtestgift0002', why: 'declined' });
  assert.equal((await B.wait((m) => m.t === 'gifts.ok')).state, 'returned');
  const st = await A.wait((m) => m.t === 'gifts.state' && m.gift.id === 'gtestgift0002');
  assert.deepEqual([st.gift.state, st.gift.why], ['returned', 'declined']);
  await A.close(); await B.close();
});

test('only what is on sale can be given: the server checks with its own clock', () => {
  const { client, h, sync, befriend, tick, now } = harness();
  const A = client('Alder', 'KW-740091');
  const B = client('Birch', 'KW-740092');
  sync(A); sync(B);
  befriend(A, B);
  const check = (product) => h(A, { t: 'gifts.check', to: B.code, product, qty: 1 });
  // June 2026: the Midwinter collection is not out yet; boosters can always be given.
  assert.match(check('cos:portrait-snowfolk').msg, /^Snowfolk is not on sale right now, so it cannot be given\./);
  assert.equal(check('pack:standard').t, 'gifts.checked');
  const send = h(A, { t: 'gifts.send', id: 'g00000000off1', to: B.code, product: 'cos:portrait-snowfolk' });
  assert.equal(send.t, 'gifts.failed');
  assert.match(send.msg, /not on sale right now/);
  tick(Date.UTC(2026, 11, 15) - now());
  assert.equal(check('cos:portrait-snowfolk').t, 'gifts.checked', 'in season');
  tick(Date.UTC(2027, 1, 1) - now());
  assert.match(check('cos:portrait-snowfolk').msg, /not on sale right now/, 'out of season again');
  assert.match(check('cos:frame-firstlight').msg, /not on sale right now/, 'the Launch Celebration has ended');
});
