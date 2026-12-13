// Online Decks (server/onlineDecks.js): publishing, browsing, downloads, ratings, comments,
// following, visibility, blocks, lineage, moderation and saving, then verified statistics from
// a real match on a real server.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { startServer, CFG } from '../server/server.js';
import { installOnlineDecks, cleanCards, cleanTags, changes, compositionKey, REPORTS_HIDE, MIN_SAMPLE } from '../server/onlineDecks.js';
import { makeDataStore } from '../server/data.js';
import { starterDeck, deckToList, EDITORIAL_DECKS } from '../shared/decks.js';

CFG.quiet = true;
CFG.aiDelay = 5;
CFG.officialTournaments = false;
CFG.dataDir = '';

const DECK = starterDeck(12345);
const other = (seed) => starterDeck(seed);
// The same deck with one copy of a card swapped for another (still legal).
function variant(deck) {
  const d = { ...deck };
  const out = Object.keys(d).find((id) => d[id] >= 1);
  const inn = Object.keys(starterDeck(777)).find((id) => !d[id]);
  d[out]--; if (!d[out]) delete d[out];
  d[inn] = 1;
  return d;
}

test('compositions, tags and changes are cleaned and compared', () => {
  assert.equal(cleanCards(null).ok, false);
  assert.equal(cleanCards({ 'KF-001': 2.5 }).ok, false);
  const small = { ...DECK };
  const first = Object.keys(small)[0];
  small[first]--;
  if (!small[first]) delete small[first];
  assert.match(cleanCards(small).msg, /at least 60 cards/);
  assert.match(cleanCards({ ...DECK, 'KF-999': 1 }).msg, /Unknown card/);
  const ok = cleanCards({ ...DECK, 'KF-001': 0 });
  assert.equal(ok.ok, true);
  assert.equal(ok.cards['KF-001'], DECK['KF-001'], 'zero counts are dropped, others kept');
  const reversed = Object.fromEntries(Object.entries(DECK).reverse());
  assert.equal(compositionKey(reversed), compositionKey(DECK), 'the key does not depend on order');
  assert.notEqual(compositionKey(variant(DECK)), compositionKey(DECK));
  assert.deepEqual(cleanTags(' Aggro, #Combo Deck, x, aggro, ¡Rápido!, a,b,c,d,e,f,g'), ['aggro', 'combo-deck', 'rápido']);
  assert.deepEqual(changes({ a: 2, b: 1 }, { a: 1, c: 3 }), [{ id: 'a', from: 2, to: 1 }, { id: 'b', from: 1, to: 0 }, { id: 'c', from: 0, to: 3 }]);
});

// ---- the hub with a stand-in server -----------------------------------------------------------
function harness(extra = {}) {
  const sent = [];
  const clients = new Map();
  const byCode = new Map();
  const X = {
    HANDLERS: {}, CFG: { ...CFG, modCodes: new Set(['KW-730009']) }, clients, clientByCode: (code) => byCode.get(code) || null,
    send: (c, m) => { if (c) sent.push({ code: c.code, m }); }, error: (c, re, msg, code) => sent.push({ code: c.code, m: { t: 'error', re, msg, code } }),
    allow: () => true, str: (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, n) : ''),
    mutual: (a, b) => !!(a.code && b.code && a.watch.has(b.code) && b.watch.has(a.code) && !a.blocked.has(b.code) && !b.blocked.has(a.code)),
    deliver: (code, m) => sent.push({ code, m, delivered: true }), log() {}, rid: () => Math.random().toString(36).slice(2, 8),
    ...extra,
  };
  const D = installOnlineDecks(X);
  const client = (name, code) => { const c = { id: 'c-' + name, code, ws: {}, profile: { name }, blocked: new Set(), watch: new Set(), accountId: 'a-' + name }; clients.set(c.id, c); if (code) byCode.set(code, c); return c; };
  // Send a request and take the reply addressed to that player.
  const h = (c, m) => { const n = sent.length; X.HANDLERS[m.t](c, m); const r = sent.slice(n).filter((x) => x.code === c.code && !x.delivered); return r[r.length - 1] ? r[r.length - 1].m : null; };
  const publish = (c, o) => h(c, { t: 'decks.publish', name: 'Acorn Pile', cards: DECK, desc: 'Lots of acorns.', tags: ['aggro'], visibility: 'public', ...o });
  return { X, D, client, sent, h, publish };
}

test('publishing: checks, listing details, duplicates, updates and revision conflicts', () => {
  const { client, h, publish, sent } = harness();
  const A = client('Alder', 'KW-730001');
  const anon = client('Nobody', null);
  assert.match(publish(anon, {}).msg, /friend code/);
  assert.match(publish(A, { cards: { 'KF-001': 3 } }).msg, /at least 60 cards/);
  assert.match(publish(A, { name: 'x' }).msg, /at least 2 characters/);
  assert.match(publish(A, { name: 'Sh1t Pile' }).msg, /strong language/);
  assert.match(publish(A, { desc: 'Best list at www.example.com' }).msg, /Links are not allowed/);
  const r = publish(A, { cover: 'KF-999', guide: 'Mulligan for Zones.\n\n\n\nThen build.', spoiler: true, tags: 'Aggro, Combo Deck', note: 'First list' });
  assert.equal(r.t, 'decks.published');
  assert.match(r.id, /^D[A-Z2-9]{5}$/);
  const d = r.deck;
  assert.equal(d.name, 'Acorn Pile');
  assert.equal(d.rev, 1);
  assert.equal(d.cover, null, 'a cover must be a card of the deck');
  assert.equal(d.guide, 'Mulligan for Zones.\n\nThen build.');
  assert.equal(d.spoiler, true);
  assert.deepEqual(d.tags, ['aggro', 'combo-deck']);
  assert.equal(d.size, 60);
  assert.equal(d.mine, true);
  assert.equal(d.owner.name, 'Alder');
  assert.equal(d.revisions.length, 1);
  assert.equal(d.revisions[0].note, 'First list');
  assert.match(publish(A, { name: 'Same Again' }).msg, /already published this composition as “Acorn Pile”/);
  // Updating: the revision seen must be the current one.
  const B = client('Birch', 'KW-730002');
  assert.match(h(B, { t: 'decks.publish', id: r.id, base: 1, name: 'Mine now', cards: DECK }).msg, /not yours/);
  const stale = h(A, { t: 'decks.publish', id: r.id, base: 0, name: 'Acorn Pile', cards: variant(DECK) });
  assert.equal(stale.code, 'conflict');
  assert.match(stale.msg, /revision 1/);
  const cosmetic = h(A, { t: 'decks.publish', id: r.id, base: 1, name: 'Acorn Heap', cards: DECK, desc: 'Renamed.', visibility: 'public' });
  assert.equal(cosmetic.rev, 1, 'a change of words is not a new revision');
  assert.equal(cosmetic.revised, false);
  const up = h(A, { t: 'decks.publish', id: r.id, base: 1, name: 'Acorn Heap', cards: variant(DECK), note: 'One swap', visibility: 'public' });
  assert.equal(up.rev, 2);
  assert.equal(up.revised, true);
  assert.equal(up.deck.revisions.length, 2);
  assert.equal(up.deck.revisions[0].changes.length, 2, 'one card out, one in');
  assert.equal(up.deck.revisions[0].note, 'One swap');
  assert.ok(sent.length);
});

test('browsing, downloads, favorites, ratings and comments count once per player', () => {
  const { client, h, publish } = harness();
  const A = client('Alder', 'KW-730001'), B = client('Birch', 'KW-730002'), Cd = client('Cedar', 'KW-730003');
  const guest = client('Guest', null);
  // The Knotwood Post's lists are always featured.
  const feat = h(guest, { t: 'decks.browse', view: 'featured' });
  assert.equal(feat.list.length, EDITORIAL_DECKS.length);
  assert.ok(feat.list.every((x) => x.editorial && x.owner.name === 'The Knotwood Post'));
  const id = publish(A, {}).id;
  const fresh = h(B, { t: 'decks.browse', view: 'new' });
  assert.equal(fresh.list[0].id, id, 'newest first');
  assert.equal(fresh.list[0].downloads, 0);
  // Downloads: once per player, never the creator's own.
  for (let i = 0; i < 3; i++) assert.equal(h(B, { t: 'decks.download', id }).t, 'decks.downloaded');
  h(A, { t: 'decks.download', id });
  const dl = h(guest, { t: 'decks.download', id });
  assert.equal(dl.downloads, 2, 'Birch once and the guest once');
  assert.deepEqual(dl.cards, DECK);
  assert.equal(dl.owner.code, 'KW-730001');
  // Ratings need a download and never come from the creator.
  assert.match(h(A, { t: 'decks.rate', id, stars: 5 }).msg, /your own/);
  assert.match(h(Cd, { t: 'decks.rate', id, stars: 4 }).msg, /Download the deck/);
  assert.match(h(B, { t: 'decks.rate', id, stars: 9 }).msg, /1 to 5/);
  assert.deepEqual(h(B, { t: 'decks.rate', id, stars: 4 }).rating, { avg: 4, n: 1 });
  assert.deepEqual(h(B, { t: 'decks.rate', id, stars: 2 }).rating, { avg: 2, n: 1 }, 'a second rating replaces the first');
  assert.match(h(A, { t: 'decks.favorite', id, on: true }).msg, /your own/);
  assert.equal(h(B, { t: 'decks.favorite', id, on: true }).favorites, 1);
  assert.equal(h(B, { t: 'decks.favorite', id, on: true }).favorites, 1);
  // Comments: no links, no repeats; authors and the creator may remove them.
  assert.match(h(B, { t: 'decks.comment', id, text: 'see http://spam.example' }).msg, /Links/);
  const cid = h(B, { t: 'decks.comment', id, text: 'Lovely   list!' }).cid;
  assert.match(h(B, { t: 'decks.comment', id, text: 'Lovely list!' }).msg, /already posted/);
  const det = h(Cd, { t: 'decks.get', id }).deck;
  assert.deepEqual(det.comments.map((x) => [x.by.name, x.text]), [['Birch', 'Lovely list!']]);
  assert.equal(det.downloads, 2);
  assert.equal(det.favorites, 1);
  assert.equal(det.canRate, false, 'Cedar has not downloaded it');
  assert.match(h(Cd, { t: 'decks.uncomment', id, cid }).msg, /only remove your own/);
  assert.equal(h(A, { t: 'decks.uncomment', id, cid }).cid, cid, 'the creator may remove comments on their deck');
  // Collections and filters.
  h(Cd, { t: 'decks.download', id });
  assert.equal(h(Cd, { t: 'decks.browse', view: 'downloads' }).list[0].id, id);
  assert.equal(h(Cd, { t: 'decks.browse', view: 'trending' }).list[0].id, id);
  assert.equal(h(Cd, { t: 'decks.browse', view: 'rated' }).list.length, 1, 'only rated decks');
  assert.equal(h(Cd, { t: 'decks.browse', view: 'new', q: 'acorns' }).list.length, 1, 'search covers descriptions');
  assert.equal(h(Cd, { t: 'decks.browse', view: 'new', q: 'zzz' }).list.length, 0);
  assert.equal(h(Cd, { t: 'decks.browse', view: 'new', filters: { experimental: true } }).list.length, 0);
  const owned = Object.fromEntries(Object.entries(DECK).map(([k, n]) => [k, n]));
  assert.equal(h(Cd, { t: 'decks.browse', view: 'new', filters: { owned } }).list.length, 1, 'every card owned');
  const lacking = { ...owned, [Object.keys(DECK)[0]]: 0 };
  assert.equal(h(Cd, { t: 'decks.browse', view: 'new', filters: { owned: lacking } }).list.length, 0);
  Cd.watch.add(A.code);
  assert.equal(h(Cd, { t: 'decks.browse', view: 'new', filters: { friends: true } }).list.length, 1, 'decks by players Cedar lists as friends');
});

test('visibility, blocks, following and notices', () => {
  const { client, h, publish, sent } = harness();
  const A = client('Alder', 'KW-730001'), B = client('Birch', 'KW-730002'), Cd = client('Cedar', 'KW-730003');
  A.watch.add(B.code); B.watch.add(A.code); // Alder and Birch are friends
  const pub = publish(A, {}).id;
  // Following needs a creator who has published, and never yourself.
  assert.match(h(B, { t: 'decks.follow', code: 'KW-739999', on: true }).msg, /No creator/);
  assert.match(h(A, { t: 'decks.follow', code: A.code, on: true }).msg, /yourself/);
  assert.equal(h(B, { t: 'decks.follow', code: A.code, on: true, notify: true }).followers, 1);
  assert.equal(h(Cd, { t: 'decks.follow', code: A.code, on: true, notify: false }).followers, 2);
  const mark = sent.length;
  const fr = publish(A, { name: 'For Friends', cards: variant(DECK), visibility: 'friends' }).id;
  const unl = publish(A, { name: 'By Link', cards: other(5), visibility: 'unlisted' }).id;
  const pri = publish(A, { name: 'Draft', cards: other(6), visibility: 'private' }).id;
  const notices = sent.slice(mark).filter((x) => x.delivered && x.m.t === 'decks.notice');
  assert.deepEqual(notices.map((x) => [x.code, x.m.kind, x.m.name]), [['KW-730002', 'new', 'For Friends']], 'only Birch asked to be told, and only of decks Birch may see');
  const names = (c) => h(c, { t: 'decks.browse', view: 'new' }).list.filter((x) => !x.editorial).map((x) => x.name).sort();
  assert.deepEqual(names(B), ['Acorn Pile', 'For Friends']);
  assert.deepEqual(names(Cd), ['Acorn Pile']);
  assert.deepEqual(names(A), ['Acorn Pile', 'For Friends'], 'unlisted and private decks are not browsed, even by their creator');
  assert.equal(h(Cd, { t: 'decks.get', id: unl }).t, 'decks.detail', 'unlisted: anyone with the code');
  assert.equal(h(Cd, { t: 'decks.get', id: fr }).code, 'missing');
  assert.equal(h(B, { t: 'decks.get', id: pri }).code, 'missing', 'private: the creator only');
  assert.equal(h(A, { t: 'decks.get', id: pri }).deck.visibility, 'private');
  const mine = h(A, { t: 'decks.mine' });
  assert.equal(mine.list.length, 4);
  assert.equal(mine.followers, 2);
  assert.deepEqual(h(B, { t: 'decks.mine' }).following.map((f) => [f.code, f.notify]), [['KW-730001', true]]);
  // Updates reach followers who asked; the creator's profile adds up their public decks.
  const m2 = sent.length;
  h(A, { t: 'decks.publish', id: pub, base: 1, name: 'Acorn Pile', cards: other(9), visibility: 'public' });
  assert.deepEqual(sent.slice(m2).filter((x) => x.delivered).map((x) => [x.code, x.m.kind, x.m.rev]), [['KW-730002', 'update', 2]]);
  const prof = h(Cd, { t: 'decks.creator', code: A.code });
  assert.equal(prof.name, 'Alder');
  assert.deepEqual(prof.list.map((x) => x.name), ['Acorn Pile'], 'Cedar sees the public deck only');
  assert.equal(prof.followers, 2);
  assert.equal(prof.following, true);
  assert.equal(prof.notify, false);
  // Blocks: Cedar blocks Alder; Alder's decks and profile disappear for Cedar.
  Cd.blocked.add(A.code);
  assert.deepEqual(names(Cd), []);
  assert.equal(h(Cd, { t: 'decks.get', id: pub }).code, 'missing');
  assert.match(h(Cd, { t: 'decks.creator', code: A.code }).msg, /No creator/);
  Cd.blocked.delete(A.code);
  // Alder blocks Cedar: Alder's decks are hidden from Cedar, and Cedar's comments from Alder.
  assert.equal(h(Cd, { t: 'decks.comment', id: pub, text: 'Nice' }).t, 'decks.ok');
  A.blocked.add(Cd.code);
  assert.equal(h(Cd, { t: 'decks.get', id: pub }).code, 'missing');
  assert.deepEqual(h(A, { t: 'decks.get', id: pub }).deck.comments, []);
  assert.deepEqual(h(B, { t: 'decks.get', id: pub }).deck.comments.map((x) => x.text), ['Nice']);
  A.blocked.delete(Cd.code);
  // Unfollowing.
  assert.equal(h(B, { t: 'decks.follow', code: A.code, on: false }).followers, 1);
});

test('lineage keeps the original creator, also after the original is unpublished', () => {
  const { client, h, publish } = harness();
  const A = client('Alder', 'KW-730001'), B = client('Birch', 'KW-730002'), Cd = client('Cedar', 'KW-730003');
  const orig = publish(A, { name: 'Original' }).id;
  h(B, { t: 'decks.download', id: orig });
  const v1 = publish(B, { name: 'Birch Remix', cards: variant(DECK), from: orig }).deck;
  assert.deepEqual(v1.origin, { id: orig, name: 'Original', owner: 'Alder' });
  const v2 = publish(Cd, { name: 'Cedar Remix', cards: other(42), from: v1.id }).deck;
  assert.deepEqual(v2.origin, { id: orig, name: 'Original', owner: 'Alder' }, 'the original creator, not the remixer');
  assert.deepEqual(v2.lineage.parent, { id: v1.id, name: 'Birch Remix', owner: 'Birch' });
  const o = h(Cd, { t: 'decks.get', id: orig }).deck;
  assert.deepEqual(o.lineage.variants.map((x) => [x.name, x.direct]).sort(), [['Birch Remix', true], ['Cedar Remix', false]]);
  assert.equal(h(B, { t: 'decks.unpublish', id: orig }).msg, 'That listing is not yours.');
  assert.equal(h(A, { t: 'decks.unpublish', id: orig }).t, 'decks.ok');
  assert.equal(h(B, { t: 'decks.get', id: orig }).code, 'missing');
  const after1 = h(Cd, { t: 'decks.get', id: v1.id }).deck;
  assert.deepEqual(after1.lineage.origin, { name: 'Original', owner: 'Alder', gone: true });
  // A deck published from a copy of an unpublished listing keeps the attribution too.
  const v3 = publish(Cd, { name: 'Late Remix', cards: other(43), from: orig }).deck;
  assert.deepEqual(v3.origin, { id: orig, name: 'Original', owner: 'Alder' });
  // An unknown source adds no lineage.
  assert.equal(publish(Cd, { name: 'Fresh', cards: other(44), from: 'DZZZZZ' }).deck.origin, null);
});

test('reports hide content until a moderator reviews it; moderators feature decks', () => {
  const { client, h, publish } = harness();
  const A = client('Alder', 'KW-730001'), M = client('Mod', 'KW-730009');
  const reporters = Array.from({ length: REPORTS_HIDE }, (_, i) => client('R' + i, 'KW-73010' + i));
  const id = publish(A, {}).id;
  const cid = h(reporters[0], { t: 'decks.comment', id, text: 'buy gold cheap' }).cid;
  assert.match(h(A, { t: 'decks.report', id }).msg, /your own/);
  assert.match(h(reporters[0], { t: 'decks.report', id, cid }).msg, /your own/);
  const log = console.log; console.log = () => {};
  try {
    for (const r of reporters.slice(1)) h(r, { t: 'decks.report', id, cid, reason: 'spam' });
    h(A, { t: 'decks.report', id, cid, reason: 'spam' });
    assert.deepEqual(h(reporters[1], { t: 'decks.get', id }).deck.comments, [], `hidden after ${REPORTS_HIDE} reports`);
    for (const r of reporters) h(r, { t: 'decks.report', id, reason: 'offensive' });
  } finally { console.log = log; }
  assert.equal(h(reporters[1], { t: 'decks.get', id }).code, 'missing', 'the listing is hidden too');
  assert.equal(h(A, { t: 'decks.get', id }).deck.hidden, true, 'its creator still sees it, marked');
  assert.match(h(A, { t: 'decks.moderate', id, action: 'restore' }).msg, /Only moderators/);
  const review = h(M, { t: 'decks.browse', view: 'review' });
  assert.equal(review.mod, true);
  assert.equal(review.list[0].id, id);
  assert.ok(review.list[0].reports >= REPORTS_HIDE * 2 - 1);
  assert.equal(h(reporters[0], { t: 'decks.browse', view: 'review' }).list.length, 0, 'only moderators review');
  h(M, { t: 'decks.moderate', id, action: 'restore' });
  h(M, { t: 'decks.moderate', id, cid, action: 'remove' });
  h(M, { t: 'decks.moderate', id, action: 'feature' });
  const feat = h(reporters[1], { t: 'decks.browse', view: 'featured' });
  assert.ok(feat.list.some((x) => x.id === id));
  assert.equal(h(reporters[1], { t: 'decks.get', id }).deck.comments.length, 0);
  h(M, { t: 'decks.moderate', id, action: 'remove', reason: 'Copied art' });
  assert.equal(h(A, { t: 'decks.get', id }).deck.removed, 'Copied art');
  assert.match(h(A, { t: 'decks.publish', id, base: 1, name: 'Again', cards: DECK }).msg, /removed by moderation/);
});

test('verified statistics: eligible matches against people, the exact composition, a daily cap', () => {
  const { D, client, h, publish } = harness();
  const A = client('Alder', 'KW-730001'), B = client('Birch', 'KW-730002');
  const id = publish(A, {}).id;
  const list = deckToList(DECK);
  const match = (o = {}) => ({
    mode: 'quick', eligible: true,
    seats: [{ kind: 'human', code: A.code, cid: A.id, deck: list }, { kind: o.ai ? 'ai' : 'human', code: B.code, cid: B.id, deck: deckToList(other(3)) }],
    G: { s: { players: [{ team: 0 }, { team: 1 }], result: { winners: [o.lose ? 1 : 0], noContest: !!o.noContest } } },
    ...o.M,
  });
  D.matchOver(match());
  D.matchOver(match({ lose: true }));
  D.matchOver(match({ ai: true }));                       // a computer opponent: not counted
  D.matchOver(match({ noContest: true }));                // no contest: not counted
  D.matchOver(match({ M: { mode: 'custom', eligible: false } }));
  D.matchOver(match({ M: { mode: 'competitive' } }));
  let s = h(B, { t: 'decks.get', id }).deck.stats;
  assert.deepEqual([s.m, s.w, s.cm, s.cw], [3, null, 1, null], `no win rate below ${MIN_SAMPLE} matches`);
  for (let i = 0; i < 10; i++) D.matchOver(match());
  s = h(B, { t: 'decks.get', id }).deck.stats;
  assert.equal(s.m, 5, 'one player adds at most five matches a day');
});

test('published decks, follows and blocks are saved and come back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atitt-decks-'));
  try {
    const store = makeDataStore(() => dir, () => {});
    const a = harness({ data: store });
    const A = a.client('Alder', 'KW-730001'), B = a.client('Birch', 'KW-730002');
    A.watch.add(B.code); B.watch.add(A.code);
    const id = a.publish(A, { visibility: 'friends' }).id;
    a.h(B, { t: 'decks.download', id });
    a.h(B, { t: 'decks.rate', id, stars: 5 });
    a.h(B, { t: 'decks.follow', code: A.code, on: true });
    a.h(B, { t: 'decks.comment', id, text: 'Saved?' });
    a.h(A, { t: 'decks.download', id: 'KP-BOG' });
    a.D.touch(A);
    store.write('decks', a.D.snapshot());
    // A new server: Alder is away, Birch comes back.
    const b = harness({ data: store });
    assert.equal(b.D.load(store.read('decks')), 1);
    const B2 = b.client('Birch', 'KW-730002');
    B2.watch.add('KW-730001');
    const d = b.h(B2, { t: 'decks.get', id }).deck;
    assert.equal(d.name, 'Acorn Pile', 'friends-only: Alder\'s friends are remembered while Alder is away');
    assert.equal(d.owner.name, 'Alder');
    assert.deepEqual(d.rating, { avg: 5, n: 1 });
    assert.equal(d.comments[0].text, 'Saved?');
    assert.equal(d.creator.following, true);
    assert.equal(b.D.get('KP-BOG').downloads.size, 1, 'the editorial lists keep their counts');
    const C3 = b.client('Cedar', 'KW-730003');
    C3.watch.add('KW-730001');
    assert.equal(b.h(C3, { t: 'decks.get', id }).code, 'missing', 'a player Alder does not list is not a friend');
    await new Promise((r) => setImmediate(r));
    store.flush();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- over a real server: publish, browse, download, and a real match ------------------------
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
    name, code, send: (m) => ws.send(JSON.stringify(m)), close: () => ws.close(),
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
test('over a real server: a published deck gains verified statistics from a match', async () => {
  const A = await player('Hazel', 'KW-731001');
  const B = await player('Rowan', 'KW-731002');
  A.send({ t: 'decks.publish', name: 'Hazel Rush', cards: DECK, visibility: 'public', tags: ['competitive'] });
  const pub = await A.wait('decks.published');
  B.send({ t: 'decks.browse', view: 'new' });
  const list = await B.wait('decks.list');
  assert.ok(list.list.some((x) => x.id === pub.id && x.owner.name === 'Hazel'));
  B.send({ t: 'decks.download', id: pub.id });
  assert.deepEqual((await B.wait('decks.downloaded')).cards, DECK);
  // A Quick Play match between the two, Hazel with the published deck.
  for (const P of [A, B]) P.send({ t: 'queue', mode: 'quick', formats: ['1v1'], deck: deckToList(P === A ? DECK : other(8)), deckName: 'Deck', aiFill: false });
  for (const P of [A, B]) { const f = await P.wait('match.found', 10000); P.send({ t: 'match.accept', id: f.id, accept: true }); }
  const st = await B.wait('match.start');
  await A.wait('match.start');
  B.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 's1' } });
  await A.wait((m) => m.t === 'match.events' && m.summary);
  A.send({ t: 'decks.get', id: pub.id });
  const d = (await A.wait('decks.detail')).deck;
  assert.deepEqual([d.stats.m, d.stats.cm], [1, 0], 'one verified Quick Play match');
  B.send({ t: 'decks.check', ids: [pub.id, 'DNOPE1'] });
  assert.deepEqual((await B.wait('decks.revs')).revs, { [pub.id]: { rev: 1, name: 'Hazel Rush', updated: d.updated }, DNOPE1: null });
  A.close(); B.close();
});
