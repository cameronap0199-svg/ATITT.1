// Tournaments (server/tournament.js): the round arithmetic, then whole tournaments driven over
// real WebSockets: registration, check-in, calls, matches, byes, no-shows, results and saving.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { startServer, CFG } from '../server/server.js';
import { pairRound, podRound, roundName, installTournaments } from '../server/tournament.js';
import { makeDataStore } from '../server/data.js';
import { starterDeck, deckToList } from '../shared/decks.js';

CFG.quiet = true;
CFG.aiDelay = 5;
CFG.officialTournaments = false;
CFG.tourneyLeadMs = 0;
CFG.tourneyBreakMs = 0;
CFG.tourneyTick = 50;
CFG.tourneyJoinMs = 60000;
CFG.dataDir = '';

const DECK = deckToList(starterDeck(12345));

// ---- round arithmetic ---------------------------------------------------------------------
// Play every round of a bracket with `n` entrants (best seed always wins) and check its shape.
function run(n, ffa) {
  let alive = Array.from({ length: n }, (_, i) => i + 1);
  const rounds = [];
  while (ffa ? alive.length >= 4 : alive.length >= 2) {
    const r = (ffa ? podRound : pairRound)(alive);
    rounds.push({ field: alive.length, ...r });
    const seen = [...r.byes, ...r.groups.flatMap((g) => g.ids)];
    assert.deepEqual([...seen].sort((a, b) => a - b), alive, `every entrant appears once (${n})`);
    assert.ok(r.byes.every((b) => alive.indexOf(b) < r.byes.length), 'byes go to the top seeds');
    for (const g of r.groups) {
      assert.equal(g.ids.length, ffa ? 4 : 2, 'full matches only');
      assert.ok(g.adv >= 1 && g.adv < g.ids.length);
    }
    alive = [...r.byes, ...r.groups.flatMap((g) => [...g.ids].sort((a, b) => a - b).slice(0, g.adv))].sort((a, b) => a - b);
  }
  return { rounds, alive };
}
test('pair rounds bring any field to a power of two, then halve it to one champion', () => {
  for (let n = 2; n <= 64; n++) {
    const { rounds, alive } = run(n, false);
    assert.deepEqual(alive, [1], `one champion from ${n}`);
    assert.equal(rounds.length, Math.ceil(Math.log2(n)), `rounds for ${n}`);
    for (const R of rounds.slice(1)) assert.equal(R.byes.length, 0, 'byes only in the first round');
  }
  const r = pairRound([1, 2, 3, 4, 5, 6]);
  assert.deepEqual(r.byes, [1, 2]);
  assert.deepEqual(r.groups.map((g) => g.ids), [[3, 6], [4, 5]]);
  assert.equal(roundName('1v1', 2, 3), 'Final');
  assert.equal(roundName('1v1', 3, 1), 'Semifinals');
  assert.equal(roundName('2v2', 8, 1), 'Quarterfinals');
  assert.equal(roundName('1v1', 16, 1), 'Round 1');
});
test('Free-for-All pods are always full and end in a final pod of four', () => {
  for (let n = 4; n <= 64; n++) {
    const { rounds, alive } = run(n, true);
    assert.equal(alive.length, 1, `one champion from ${n}`);
    const last = rounds[rounds.length - 1];
    assert.equal(last.field, 4, `the final has four players (${n})`);
    assert.equal(last.groups[0].adv, 1);
    // Every round below the final at least halves toward 4, 8, 16, ...
    for (const R of rounds.slice(0, -1)) {
      const next = R.byes.length + R.groups.reduce((t, g) => t + g.adv, 0);
      assert.ok(next < R.field && next >= R.field / 2 && Number.isInteger(Math.log2(next / 4)), `field ${R.field} -> ${next}`);
    }
  }
  const r16 = podRound(Array.from({ length: 16 }, (_, i) => i + 1));
  assert.deepEqual(r16.groups.map((g) => g.adv), [2, 2, 2, 2]);
  assert.deepEqual(r16.groups[0].ids, [1, 8, 9, 16], 'seeds are spread over the pods');
  const r5 = podRound([1, 2, 3, 4, 5]);
  assert.deepEqual(r5.byes, [1]);
  assert.equal(r5.groups[0].adv, 3);
  const r12 = podRound(Array.from({ length: 12 }, (_, i) => i + 1));
  assert.deepEqual(r12.groups.map((g) => g.adv), [3, 3, 2], 'the pods with higher seeds keep the extra place');
  assert.equal(roundName('ffa4', 4, 3), 'Final');
});

// ---- whole tournaments over a real server ---------------------------------------------------
let srv;
before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1' }); });
after(async () => { await srv.close(); });

async function player(name, code, extra = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    const w = waiters.find((x) => x.pred(m));
    if (w) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.timer); w.res(m); } else inbox.push(m);
  });
  await new Promise((r) => ws.on('open', r));
  const P = {
    name, code, ws, inbox,
    send: (m) => ws.send(JSON.stringify(m)),
    wait(pred, ms = 8000) {
      const f = typeof pred === 'string' ? (m) => m.t === pred : pred;
      const i = inbox.findIndex(f);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      const at = (new Error().stack.split('\n')[2] || '').trim();
      return new Promise((res, rej) => {
        const w = { pred: f, res, timer: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error(`${name}: timed out waiting (${typeof pred === 'string' ? pred : 'predicate'}) ${at}`)); }, ms) };
        waiters.push(w);
      });
    },
    drop: (t) => { for (let i = inbox.length - 1; i >= 0; i--) if (inbox[i].t === t) inbox.splice(i, 1); },
    close: () => ws.close(),
  };
  P.send({ t: 'hello', name, code, accountId: 'acct-' + name, avatar: 'p-acorn', ...extra });
  await P.wait('welcome');
  return P;
}
const friends = (...ps) => { for (const p of ps) p.send({ t: 'friends.watch', codes: ps.filter((q) => q !== p).map((q) => q.code) }); };
const create = async (host, opts) => {
  host.send({ t: 'tourney.create', name: 'Acorn Open', format: '1v1', size: 8, checkin: 10, visibility: 'public', start: Date.now() + 1500, ...opts });
  return (await host.wait('tourney.created')).id;
};
const register = async (p, id, extra = {}) => { p.send({ t: 'tourney.register', id, deck: DECK, deckName: 'Starter', ...extra }); return p.wait((m) => m.t === 'tourney.registered' || (m.t === 'error' && m.re === 'tourney.register')); };
const checkin = async (p, id) => { p.send({ t: 'tourney.checkin', id }); return p.wait((m) => m.t === 'tourney.checked' || (m.t === 'error' && m.re === 'tourney.checkin')); };
// A new call (updates to one already seen, as others come, are skipped).
async function called(p, ms = 8000) {
  const seen = p.calls || (p.calls = new Set());
  const c = await p.wait((m) => m.t === 'tourney.call' && !seen.has(m.id + ':' + m.group), ms);
  seen.add(c.id + ':' + c.group);
  return c;
}
// Answer the call and wait for the match to start.
async function play(p) { const c = await called(p); p.send({ t: 'tourney.join', id: c.id }); return p.wait('match.start'); }
const surrender = (p, st) => p.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 's' + Math.random() } });
const over = (p, id) => p.wait((m) => m.t === 'match.events' && m.matchId === id && m.summary);

test('a 1v1 community tournament: registration, check-in, seeds, rounds, results and history', async () => {
  const host = await player('Hazel', 'KW-710001');
  const ps = [];
  for (const [n, code] of [['Alder', 'KW-710011'], ['Birch', 'KW-710012'], ['Cedar', 'KW-710013'], ['Dogwood', 'KW-710014'], ['Elm', 'KW-710015']]) ps.push(await player(n, code));
  const [A, B, Cd, D, E] = ps;
  // Creating: a start in the past, an unknown format and too many tournaments are refused.
  host.send({ t: 'tourney.create', name: 'Late', format: '1v1', start: Date.now() - 1000 });
  assert.match((await host.wait('error')).msg, /start at least/);
  host.send({ t: 'tourney.create', name: 'Odd', format: '3v3', start: Date.now() + 5000 });
  assert.equal((await host.wait('error')).msg, 'Unknown format.');
  const id = await create(host, { rules: { custom: {}, restrict: {}, timers: 'off' } });
  host.send({ t: 'tourney.get', id, watch: true });
  const d0 = await host.wait('tourney');
  assert.equal(d0.phase, 'checkin', 'check-in is open: the start is within its window');
  assert.equal(d0.rules.timers, 'relaxed', 'tournaments never run untimed');
  assert.equal(d0.hosting, true);
  // Registration: a legal deck, once per player; an illegal deck is refused.
  const bad = await register(A, id, { deck: DECK.slice(0, 10) });
  assert.equal(bad.t, 'error');
  for (const p of ps) assert.equal((await register(p, id)).t, 'tourney.registered');
  E.send({ t: 'tourney.withdraw', id });
  await E.wait('tourney.withdrawn');
  assert.equal((await register(E, id)).t, 'tourney.registered', 'registering again after withdrawing');
  // Everyone but Elm checks in; Elm is left out at the start.
  for (const p of [A, B, Cd, D]) assert.equal((await checkin(p, id)).t, 'tourney.checked');
  const mine = await A.wait((m) => m.t === 'tourney.mine' && m.list.some((x) => x.id === id && x.checked));
  assert.equal(mine.list.find((x) => x.id === id).deck, 'Starter');
  // The start: four players, seeded by rating then registration (all start at 1000).
  const left = await E.wait((m) => m.t === 'tourney.notice' && /not in it/.test(m.text));
  assert.match(left.text, /check in/);
  const [sa, sb, sc, sd] = await Promise.all([play(A), play(B), play(Cd), play(D)]);
  assert.equal(sa.mode, 'tournament');
  assert.equal(sa.tourney.roundName, 'Semifinals');
  assert.equal(sa.matchId, sd.matchId, 'the first seed meets the fourth');
  assert.equal(sb.matchId, sc.matchId, 'the second seed meets the third');
  const live = await host.wait((m) => m.t === 'tourney' && m.rounds.length === 1 && m.rounds[0].groups.every((g) => g.state === 'playing'));
  assert.equal(live.entrants.find((e) => e.name === 'Alder').seed, 1);
  assert.ok(live.rounds[0].groups[0].watch, 'anyone may watch: the host sees a Watch button');
  // Tournament matches keep Competitive communication rules.
  A.send({ t: 'match.chat', matchId: sa.matchId, channel: 'all', text: 'gl' });
  assert.match((await A.wait('match.chat.fail')).msg, /team chat only/);
  // Dogwood and Cedar concede; the result says what it meant.
  surrender(D, sd);
  surrender(Cd, sc);
  const ra = await over(A, sa.matchId);
  assert.deepEqual([ra.summary.tourney.advanced, ra.summary.tourney.over], [true, false]);
  const rd = await over(D, sd.matchId);
  assert.equal(rd.summary.tourney.advanced, false);
  assert.equal(ra.summary.mode, 'tournament');
  assert.equal(ra.summary.eligible, true);
  assert.ok(!ra.summary.rated, 'tournament matches do not change Competitive ratings');
  // The final.
  const [fa, fb] = await Promise.all([play(A), play(B)]);
  assert.equal(fa.tourney.roundName, 'Final');
  assert.equal(fa.matchId, fb.matchId);
  surrender(B, fb);
  const fin = await over(A, fa.matchId);
  assert.deepEqual([fin.summary.tourney.champion, fin.summary.tourney.place, fin.summary.tourney.over], [true, 1, true]);
  const resA = await A.wait('tourney.result');
  assert.deepEqual([resA.place, resA.of, resA.champion, resA.wins, resA.losses], [1, 4, true, 2, 0]);
  const resB = await B.wait('tourney.result');
  assert.deepEqual([resB.place, resB.champion, resB.final], [2, false, true]);
  const resC = await Cd.wait('tourney.result');
  assert.deepEqual([resC.place, resC.tied], [3, 2], 'the semifinal losers share third place');
  const done = await host.wait((m) => m.t === 'tourney' && m.phase === 'done');
  assert.equal(done.champion, 'Alder');
  assert.deepEqual(done.standings.map((s) => s.rank), [1, 2, 3, 3]);
  // History: the finished tournament is still listed, with its champion.
  E.send({ t: 'tourney.list' });
  const list = await E.wait('tourneys');
  assert.equal(list.list.find((x) => x.id === id).champion, 'Alder');
  for (const p of [host, ...ps]) p.close();
});

test('no-shows forfeit, byes go to the top seed, and a player can drop out', async () => {
  CFG.tourneyJoinMs = 1200;
  const host = await player('Hawthorn', 'KW-720001');
  const ps = [];
  for (const [n, code] of [['Fir', 'KW-720011'], ['Gorse', 'KW-720012'], ['Holly', 'KW-720013']]) ps.push(await player(n, code));
  const [F, G, H] = ps;
  const id = await create(host, { name: 'Thorn Cup' });
  for (const p of ps) { await register(p, id); await checkin(p, id); }
  // Three players: Fir (seed 1) has a bye; Gorse and Holly are called. Holly never comes.
  const bye = await F.wait((m) => m.t === 'tourney.notice' && /bye/.test(m.text));
  assert.match(bye.text, /Semifinals/);
  const cg = await called(G);
  assert.deepEqual(cg.opponents, ['Holly']);
  G.send({ t: 'tourney.join', id });
  const noShow = await H.wait((m) => m.t === 'tourney.notice' && /did not join/.test(m.text), 5000);
  assert.match(noShow.text, /forfeited/);
  // The final: Gorse drops out while it is being called, so Fir wins without playing.
  const cf = await called(F, 5000);
  assert.equal(cf.roundName, 'Final');
  await called(G, 5000);
  F.send({ t: 'tourney.join', id });
  G.send({ t: 'tourney.withdraw', id });
  await G.wait('tourney.withdrawn');
  const res = await F.wait('tourney.result', 5000);
  assert.deepEqual([res.champion, res.wins, res.losses], [true, 1, 0]);
  host.send({ t: 'tourney.get', id });
  const d = await host.wait('tourney');
  assert.deepEqual(d.rounds.map((R) => R.groups.map((g) => g.how)), [['walkover'], ['walkover']]);
  assert.equal(d.entrants.find((e) => e.name === 'Holly').noShow, true);
  CFG.tourneyJoinMs = 60000;
  for (const p of [host, ...ps]) p.close();
});

test('2v2 teams of two friends, and Free-for-All pods where the top places advance', async () => {
  const host = await player('Ivy', 'KW-730001');
  const ps = [];
  for (const [n, code] of [['Juniper', 'KW-730011'], ['Kale', 'KW-730012'], ['Larch', 'KW-730013'], ['Maple', 'KW-730014'], ['Nettle', 'KW-730015']]) ps.push(await player(n, code));
  const [J, K, L, M, N] = ps;
  friends(J, K);
  friends(L, M);
  await new Promise((r) => setTimeout(r, 100));
  const pairs = await create(host, { name: 'Pairs', format: '2v2' });
  // A teammate must be a friend; the captain registers, the teammate accepts with a deck.
  assert.match((await register(J, pairs)).msg, /Choose a teammate/);
  assert.match((await register(J, pairs, { partner: 'KW-730013' })).msg, /must be one of your friends/);
  assert.equal((await register(J, pairs, { partner: 'KW-730012' })).t, 'tourney.registered');
  const inv = await K.wait('tourney.team');
  assert.equal(inv.from, 'Juniper');
  assert.equal((await register(L, pairs, { partner: 'KW-730014' })).t, 'tourney.registered');
  assert.equal((await checkin(K, pairs)).msg, 'Register your deck first.');
  assert.equal((await register(K, pairs)).joined, true);
  await J.wait((m) => m.t === 'tourney.notice' && /accepted/.test(m.text));
  assert.equal((await register(M, pairs)).joined, true);
  for (const p of [J, K, L, M]) await checkin(p, pairs);
  const st = await Promise.all([J, K, L, M].map(play));
  assert.equal(st[0].tourney.roundName, 'Final');
  assert.deepEqual(st.map((s) => s.seat), [0, 2, 1, 3], 'teammates sit on the same team');
  surrender(L, st[2]);
  surrender(M, st[3]);
  const won = await J.wait('tourney.result');
  assert.equal(won.champion, true);
  assert.equal((await K.wait('tourney.result')).champion, true, 'both teammates are champions');
  assert.equal((await M.wait('tourney.result')).place, 2);

  // Free-for-All with five: the top seed has a bye, four play a pod where three advance.
  const melee = await create(host, { name: 'Melee', format: 'ffa4' });
  for (const p of ps) { await register(p, melee); await checkin(p, melee); }
  const bye = await J.wait((m) => m.t === 'tourney.notice' && /bye/.test(m.text));
  assert.match(bye.text, /Round 1/);
  const pod = await Promise.all([K, L, M, N].map(play));
  assert.equal(new Set(pod.map((s) => s.matchId)).size, 1);
  surrender(N, pod[3]); // fourth place: out
  const outN = await N.wait((m) => m.t === 'match.out');
  assert.deepEqual([outN.summary.tourney.pending, outN.summary.tourney.advanced], [true, false], 'fourth of four, with three places: out');
  surrender(M, pod[2]);
  surrender(L, pod[1]);
  // The final pod: Juniper (bye) and the three who advanced.
  const fin = await Promise.all([J, K, L, M].map(play));
  assert.equal(fin[0].tourney.roundName, 'Final');
  // Each concedes after the one before has gone out: the earlier out, the lower the place.
  surrender(M, fin[3]);
  await M.wait((m) => m.t === 'match.out' && m.matchId === fin[3].matchId);
  surrender(L, fin[2]);
  await L.wait((m) => m.t === 'match.out' && m.matchId === fin[2].matchId);
  surrender(K, fin[1]);
  const res = await J.wait((m) => m.t === 'tourney.result' && m.id === melee);
  assert.deepEqual([res.champion, res.place, res.of], [true, 1, 5]);
  const four = await M.wait((m) => m.t === 'tourney.result' && m.id === melee);
  assert.equal(four.place, 4, 'final places are kept apart in Free-for-All');
  const nRes = await N.wait((m) => m.t === 'tourney.result' && m.id === melee);
  assert.equal(nRes.place, 5);
  for (const p of [host, ...ps]) p.close();
});

test('visibility, cancelling, capacity, the official schedule and saving across a restart', async () => {
  const host = await player('Oak', 'KW-740001');
  const friend = await player('Pine', 'KW-740002');
  const stranger = await player('Quince', 'KW-740003');
  friends(host, friend);
  await new Promise((r) => setTimeout(r, 100));
  const later = Date.now() + 3600000;
  const fid = await create(host, { name: 'Friends Only', visibility: 'friends', start: later });
  const cid = await create(host, { name: 'Code Only', visibility: 'code', start: later, size: 4 });
  stranger.send({ t: 'tourney.list' });
  let l = (await stranger.wait('tourneys')).list.map((x) => x.id);
  assert.ok(!l.includes(fid) && !l.includes(cid));
  friend.send({ t: 'tourney.list' });
  l = (await friend.wait('tourneys')).list.map((x) => x.id);
  assert.ok(l.includes(fid) && !l.includes(cid));
  stranger.send({ t: 'tourney.get', id: fid });
  assert.match((await stranger.wait('error')).msg, /open to you/);
  stranger.send({ t: 'tourney.get', id: cid.toLowerCase() });
  assert.equal((await stranger.wait('tourney')).name, 'Code Only', 'the code opens it');
  assert.equal((await register(stranger, cid)).t, 'tourney.registered');
  assert.equal((await checkin(stranger, cid)).msg, 'Check-in opens 10 minutes before the start.');
  // Capacity.
  const extra = [];
  for (let i = 0; i < 3; i++) { const p = await player('Rowan' + i, `KW-74010${i}`); p.send({ t: 'tourney.get', id: cid }); await p.wait('tourney'); assert.equal((await register(p, cid)).t, 'tourney.registered'); extra.push(p); }
  const full = await player('Sorrel', 'KW-740110');
  full.send({ t: 'tourney.get', id: cid });
  await full.wait('tourney');
  assert.equal((await register(full, cid)).msg, 'This tournament is full.');
  // Only the host cancels; everyone registered hears.
  stranger.send({ t: 'tourney.cancel', id: cid });
  assert.match((await stranger.wait('error')).msg, /Only its host/);
  host.send({ t: 'tourney.cancel', id: cid });
  await host.wait('tourney.cancelled');
  assert.match((await stranger.wait((m) => m.t === 'tourney.notice' && /cancelled/.test(m.text))).text, /by its host/);
  // The official schedule: one upcoming tournament per series, every one public.
  CFG.officialTournaments = true;
  await new Promise((r) => setTimeout(r, 200));
  stranger.send({ t: 'tourney.list' });
  const off = (await stranger.wait('tourneys')).list.filter((x) => x.kind === 'official');
  assert.deepEqual(off.map((x) => x.format).sort(), ['1v1', '2v2', 'ffa4']);
  assert.ok(off.every((x) => x.start > Date.now() + 3600000 && x.rules.standard && x.visibility === 'public'));
  CFG.officialTournaments = false;
  for (const p of [host, friend, stranger, full, ...extra]) p.close();
});

test('tournaments are saved and come back after a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atitt-tourney-'));
  try {
    const store = makeDataStore(() => dir, () => {});
    const make = () => {
      const X = { HANDLERS: {}, CFG: { ...CFG }, clients: new Map(), clientByCode: () => null, send() {}, error() {}, allow: () => true, str: (v) => String(v), mutual: () => false, deliver() {}, log() {}, data: store, matches: new Map() };
      return { X, T: installTournaments(X) };
    };
    const a = make();
    const host = { id: 'h', code: 'KW-750001', profile: { name: 'Teak' }, blocked: new Set(), watch: new Set(), accountId: 'acct-teak' };
    a.X.clientByCode = (code) => (code === host.code ? host : null);
    a.X.HANDLERS['tourney.create'](host, { name: 'Saved Cup', format: '1v1', start: Date.now() + 3600000, size: 8 });
    const snap = a.T.save();
    assert.equal(snap.list.length, 1);
    store.write('tournaments', snap);
    const b = make();
    assert.equal(b.T.load(store.read('tournaments')), 1);
    const T = b.T.get(snap.list[0].id);
    assert.equal(T.name, 'Saved Cup');
    assert.equal(T.host.name, 'Teak');
    await new Promise((r) => setImmediate(r));
    store.flush();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- the course of a tournament, with matches whose results the test decides ------------------
function harness() {
  const sent = [];
  const clients = new Map();
  const byCode = new Map();
  const matches = new Map();
  const X = {
    HANDLERS: {}, CFG: { ...CFG, tourneyTick: 15, tourneyJoinMs: 60000, tourneyBreakMs: 0, tourneyLeadMs: 0, officialTournaments: false },
    clients, clientByCode: (code) => byCode.get(code) || null, matches,
    send: (c, m) => { if (c) sent.push({ code: c.code, m }); }, error: (c, re, msg) => sent.push({ code: c.code, m: { t: 'error', re, msg } }),
    allow: () => true, str: (v, n) => (typeof v === 'string' ? v.slice(0, n) : ''), mutual: () => true, deliver: (code, m) => sent.push({ code, m }), log() {},
    deckFrom: (list) => ({ ok: true, list }), matchOf: () => null, clearElsewhere() {},
    humanSeat: (c, deck, deckName) => ({ kind: 'human', cid: c.id, code: c.code, name: c.profile.name, deck, deckName }),
    started: [], conceded: [],
    startMatch(o) {
      const M = { id: 'm' + (X.started.length + 1), ...o, G: { s: { players: o.seats.map(() => ({ alive: true, place: null })), result: null } } };
      X.started.push(M); matches.set(M.id, M); return M;
    },
    concede(M, seat) { X.conceded.push([M.id, seat]); M.G.s.players[seat].alive = false; },
  };
  const T = installTournaments(X);
  const client = (name, code) => { const c = { id: 'c-' + name, code, ws: {}, profile: { name }, blocked: new Set(), watch: new Set(), accountId: 'a-' + name }; clients.set(c.id, c); byCode.set(code, c); return c; };
  const h = (c, m) => X.HANDLERS[m.t](c, m);
  return { X, T, client, sent, h };
}
const until = async (f, ms = 3000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };
// A finished match: `order` lists seats from first place to last.
function finishMatch(M, order, extra = {}) {
  M.G.s.result = { winners: [order[0]], draw: false, ...extra };
  order.forEach((seat, i) => { M.G.s.players[seat].place = i + 1; M.G.s.players[seat].alive = i === 0; });
}

const lastSent = (sent, code, t) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i].code === code && sent[i].m.t === t) return sent[i].m; return null; };
async function begun(n, format = '1v1') {
  const H = harness();
  const host = H.client('Ulmus', 'KW-760001');
  const ps = Array.from({ length: n }, (_, i) => H.client('P' + (i + 1), `KW-7601${String(i).padStart(2, '0')}`));
  H.h(host, { t: 'tourney.create', name: 'Harness Cup', format, start: Date.now() + 40 });
  const id = lastSent(H.sent, host.code, 'tourney.created').id;
  for (const p of ps) { H.h(p, { t: 'tourney.register', id, deck: DECK }); H.h(p, { t: 'tourney.checkin', id }); }
  H.T.start();
  await until(() => H.T.get(id).rounds.length > 0 && H.T.get(id).rounds[0].groups.every((g) => g.state === 'call'));
  return { ...H, host, ps, id, t: H.T.get(id) };
}

test('void and drawn matches are replayed, twice at most; then the higher seed goes through', async () => {
  const { X, T, ps, id, t, h } = await begun(2);
  try {
    const join = () => { for (const p of ps) h(p, { t: 'tourney.join', id }); };
    join();
    assert.equal(X.started.length, 1);
    const g = t.rounds[0].groups[0];
    // A technical no-contest: played again, and the players are called again.
    let M = X.started[0];
    M.G.s.result = { noContest: true, winners: [] };
    T.matchOver(M);
    assert.equal(g.replays, 1);
    await until(() => g.state === 'call');
    join();
    assert.equal(X.started.length, 2);
    // A draw with the advancing place undecided: played again.
    M = X.started[1];
    M.G.s.result = { draw: true, winners: [], drawWith: [0, 1] };
    M.G.s.players.forEach((P, i) => { P.place = i + 1; });
    T.matchOver(M);
    assert.equal(g.replays, 2);
    await until(() => g.state === 'call');
    join();
    // A third failure: the higher seed goes through, as the rules say.
    M = X.started[2];
    M.G.s.result = { noContest: true, winners: [] };
    T.matchOver(M);
    assert.equal(g.how, 'seed');
    assert.equal(t.champion, t.entrants.find((e) => e.seed === 1).id);
    assert.ok(t.ended);
  } finally { T.stop(); }
});

test('a pod plays with the players who came (the absent concede), and a match lost to a restart is called again', async () => {
  const { X, T, ps, id, t, h } = await begun(4, 'ffa4');
  try {
    const g = t.rounds[0].groups[0];
    assert.equal(g.adv, 1, 'four players: the final');
    // Three come; the fourth does not.
    X.CFG.tourneyJoinMs = 30;
    for (const p of ps.slice(0, 3)) h(p, { t: 'tourney.join', id });
    assert.equal(X.started.length, 0, 'not everyone has come yet');
    g.deadline = Date.now() - 1; // the join window closes
    await until(() => X.started.length === 1);
    const M = X.started[0];
    const absentSeat = M.tourney.seats.indexOf(t.entrants.find((e) => e.members[0].code === ps[3].code).id);
    assert.deepEqual(X.conceded, [[M.id, absentSeat]], 'the absent seat concedes at once');
    assert.equal(M.seats[absentSeat].cid, null, 'the absent player is not sent into the match');
    assert.equal(t.entrants.find((e) => e.members[0].code === ps[3].code).noShow, true);
    // The server stops mid-match: the match is called again, and it is not a replay.
    X.CFG.tourneyJoinMs = 60000;
    T.closedEarly(M);
    assert.equal(g.state, 'wait');
    await until(() => g.state === 'call');
    assert.equal(g.replays, 0);
    for (const p of ps) h(p, { t: 'tourney.join', id });
    const M2 = X.started[1];
    // Two players go out in the same step: they share fourth and third place, split by seed.
    const seatOf = (k) => M2.tourney.seats.indexOf(t.entrants.find((e) => e.members[0].code === ps[k].code).id);
    M2.outAt = { [seatOf(0)]: 3, [seatOf(1)]: 3, [seatOf(2)]: 5 };
    M2.G.s.result = { winners: [seatOf(3)], draw: false };
    for (const k of [0, 1, 2]) M2.G.s.players[seatOf(k)].alive = false;
    T.matchOver(M2);
    assert.equal(t.champion, t.entrants.find((e) => e.members[0].code === ps[3].code).id);
    const place = (k) => t.entrants.find((e) => e.members[0].code === ps[k].code).place;
    assert.deepEqual([place(2), place(0), place(1)], [2, 3, 4], 'later out is higher; level ones go by seed');
  } finally { T.stop(); }
});
