// Game server (server/server.js): static files, identity, friends, lobbies, matchmaking
// and authoritative matches, driven over real WebSockets on a random local port.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer, CFG } from '../server/server.js';
import { starterDeck, deckToList } from '../shared/decks.js';
import { seasonKey } from '../shared/quests.js';
import { campaignOf, campaignTargets } from '../shared/questSeason.js';

CFG.quiet = true;
CFG.aiDelay = 5;
CFG.aiFillAfter = 0;

const DECK = deckToList(starterDeck(12345));
let srv;
before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1' }); });
after(async () => { await srv.close(); });

// A scripted client: send() and wait() for the first unread message that matches.
async function player(name, code, accountId = 'acct-' + name, extra = {}) {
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
    ws, inbox,
    send: (m) => ws.send(JSON.stringify(m)),
    wait(pred, ms = 8000) {
      const f = typeof pred === 'string' ? (m) => m.t === pred : pred;
      const i = inbox.findIndex(f);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      const at = (new Error().stack.split('\n')[2] || '').trim(); // the line that waited, for the message
      return new Promise((res, rej) => {
        const w = { pred: f, res, timer: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error(`${name}: timed out waiting (${typeof pred === 'string' ? pred : 'predicate'}) ${at}`)); }, ms) };
        waiters.push(w);
      });
    },
    close: () => ws.close(),
  };
  P.send({ t: 'hello', name, code, accountId, avatar: 'p-acorn', ...extra });
  P.welcome = await P.wait('welcome');
  return P;
}
const get = (p) => fetch(`http://127.0.0.1:${srv.port}${p}`);

test('serves the client and refuses everything outside the public folders', async () => {
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<script type="module" src="client\/js\/main.js">/);
  assert.equal((await get('/shared/constants.js')).status, 200);
  assert.equal((await get('/server/server.js')).status, 404);
  assert.equal((await get('/client/../server/server.js')).status, 404);
  assert.equal((await get('/client/%2e%2e/package.json')).status, 404);
  assert.equal((await get('/tests/server.test.js')).status, 404);
  assert.equal((await get('/client/')).status, 404);
  // Byte ranges (recorded Radio audio seeks with these).
  const whole = await (await get('/favicon.svg')).text();
  const part = await fetch(`http://127.0.0.1:${srv.port}/favicon.svg`, { headers: { range: 'bytes=5-14' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 5-14/${Buffer.byteLength(whole)}`);
  assert.equal(await part.text(), whole.slice(5, 15));
  const tail = await fetch(`http://127.0.0.1:${srv.port}/favicon.svg`, { headers: { range: 'bytes=-4' } });
  assert.equal(await tail.text(), whole.slice(-4));
  assert.equal((await fetch(`http://127.0.0.1:${srv.port}/favicon.svg`, { headers: { range: 'bytes=999999-' } })).status, 416);
  const h = await (await get('/health')).json();
  assert.equal(h.ok, true);
});

test('friend requests, presence between mutual friends, messages and code ownership', async () => {
  const a = await player('Ash', 'KW-100001');
  const b = await player('Bryn', 'KW-100002');
  assert.ok(a.welcome.id && a.welcome.token && a.welcome.social);
  a.send({ t: 'friend.request', code: 'KW-100002' });
  assert.equal((await a.wait('friend.request.ok')).profile.name, 'Bryn');
  const req = await b.wait('friend.requested');
  assert.equal(req.from.code, 'KW-100001');
  assert.equal(req.from.accountId, undefined, 'account ids never reach other players');
  b.send({ t: 'friend.respond', code: 'KW-100001', accept: true });
  assert.equal((await a.wait('friend.accepted')).by.code, 'KW-100002');
  // Presence flows once both list each other.
  a.send({ t: 'friends.watch', codes: ['KW-100002'], blocked: [] });
  const list = await a.wait('presence.list');
  assert.equal(list.players[0].online, false, 'not yet mutual');
  b.send({ t: 'friends.watch', codes: ['KW-100001'], blocked: [] });
  assert.equal((await a.wait((m) => m.t === 'presence' && m.code === 'KW-100002')).online, true);
  b.send({ t: 'presence', status: 'away', activity: 'Building a Deck' });
  const pr = await a.wait((m) => m.t === 'presence' && m.status === 'away');
  assert.equal(pr.activity, 'Building a Deck');
  // Direct messages between friends.
  a.send({ t: 'dm', to: 'KW-100002', text: 'Good game!' });
  await a.wait('dm.ok');
  const dm = await b.wait('dm');
  assert.deepEqual([dm.from, dm.text], ['KW-100001', 'Good game!']);
  // Someone else cannot claim a code that is already in use.
  const c = await player('Copycat', 'KW-100001', 'acct-other');
  assert.equal(c.welcome.social, false);
  c.send({ t: 'dm', to: 'KW-100002', text: 'hi' });
  assert.match((await c.wait('error')).msg, /friend code/i);
  // Unknown codes are reported; requests to blocked players are silently dropped.
  a.send({ t: 'friend.request', code: 'KW-999999' });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'friend.request')).msg, /No player/);
  // Ending the friendship reaches the other player.
  a.send({ t: 'friend.remove', code: 'KW-100002' });
  assert.equal((await b.wait('friend.removed')).from, 'KW-100001');
  for (const p of [a, b, c]) p.close();
});

test('a Custom Game lobby with a computer seat runs an authoritative match', async () => {
  const a = await player('Host', 'KW-200001');
  a.send({ t: 'lobby.create', name: 'Test lobby', format: '1v1', visibility: 'invite', rules: { first: 'host', timers: 'standard' }, slots: [{ kind: 'me' }, { kind: 'ai', skill: 0.5 }] });
  let L = (await a.wait('lobby')).lobby;
  assert.equal(L.slots[0].id, a.welcome.id);
  assert.equal(L.slots[1].kind, 'ai');
  assert.equal(L.canStart, false);
  a.send({ t: 'lobby.ready', ready: true, deck: ['KF-001'] });
  assert.match((await a.wait('error')).msg, /at least 60/);
  a.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  L = (await a.wait('lobby')).lobby;
  assert.equal(L.canStart, true);
  // Joining needs the code; a second player fills nothing here (no open seat).
  const b = await player('Guest', 'KW-200002');
  b.send({ t: 'lobby.join', code: L.code });
  assert.match((await b.wait('error')).msg, /full/);
  a.send({ t: 'lobby.start' });
  const st = await a.wait('match.start');
  assert.equal(st.seat, 0);
  assert.equal(st.mode, 'custom');
  a.send({ t: 'match.resume', matchId: st.matchId });
  const s0 = await a.wait('match.state');
  assert.ok(s0.view.players[1].hand.length > 0 && s0.view.players[1].hand.every((h) => h === null), 'the opponent hand stays hidden');
  assert.ok(s0.view.players[0].hand.every((iid) => s0.view.inst[iid]), 'my own hand is visible to me');
  assert.equal(s0.deadline && s0.deadline.kind, 'turn', 'the host goes first and has a turn timer');
  // Illegal and out-of-turn commands are refused by the engine; surrender ends it.
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'play', card: 'nope', id: 'c1' } });
  assert.equal((await a.wait('act.result')).res.ok, false);
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'timeout', id: 'c2' } });
  assert.equal((await a.wait('act.result')).res.ok, false, 'clients cannot force timeouts');
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 'c3' } });
  assert.equal((await a.wait('act.result')).res.ok, true);
  const end = await a.wait((m) => m.t === 'match.events' && m.view.over);
  assert.equal(end.summary.won, false);
  assert.equal(end.summary.mode, 'custom');
  assert.equal(end.summary.eligible, false);
  a.close(); b.close();
});

test('one human with computer fill: the personal adaptive target sets the opponent and is reported once (GDD 20.7 / 20.8)', async () => {
  const a = await player('Cycler', 'KW-300077');
  a.send({ t: 'queue', mode: 'quick', formats: ['1v1'], deck: DECK, deckName: 'Starter', aiFill: true, adaptive: { '1v1': { skill: 0.82, player: 0.5, band: 'Hard' } } });
  await a.wait('queued');
  const f = await a.wait('match.found');
  a.send({ t: 'match.accept', id: f.id, accept: true });
  const st = await a.wait('match.start');
  a.send({ t: 'match.resume', matchId: st.matchId });
  const s0 = await a.wait('match.state');
  assert.deepEqual(s0.view.players[1].ai, { computer: true }, 'computer control disclosed, difficulty private');
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 'end' } });
  const end = await a.wait((m) => m.t === 'match.events' && m.view.over, 15000);
  assert.deepEqual(end.summary.adaptive, { band: 'Hard', aiSkill: 0.82 });
  a.close();
});

test('Quick Play fills with a disclosed computer opponent after the wait, and computer turns run', async () => {
  const a = await player('Solo', 'KW-300001');
  a.send({ t: 'queue', mode: 'quick', formats: ['1v1'], deck: DECK, deckName: 'Starter', aiFill: true });
  await a.wait('queued');
  const f = await a.wait('match.found');
  assert.deepEqual([f.humans, f.ai, f.format], [1, 1, '1v1']);
  a.send({ t: 'match.accept', id: f.id, accept: true });
  const st = await a.wait('match.start');
  assert.equal(st.eligible, true);
  a.send({ t: 'match.resume', matchId: st.matchId });
  const s0 = await a.wait('match.state');
  assert.equal(s0.view.players[1].ai != null, true, 'the computer seat is disclosed');
  // End turns and pass response windows until the computer seat has acted.
  const decide = (v) => (v.pending ? { p: v.pending.p, cmd: { t: 'retaliate', yes: false } } : v.prio ? { p: v.prio.p, cmd: { t: 'pass' } } : { p: v.active, cmd: { t: 'endTurn' } });
  let view = s0.view;
  let sawAi = false;
  for (let i = 0; i < 80 && !sawAi; i++) {
    const d = decide(view);
    if (d.p === 0) a.send({ t: 'act', matchId: st.matchId, cmd: { ...d.cmd, id: 'e' + i } });
    const m = await a.wait('match.events', 15000);
    view = m.view;
    if (m.events.some((e) => e.p === 1)) sawAi = true;
  }
  assert.ok(sawAi, 'the computer seat took actions');
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 'end' } });
  const end = await a.wait((m) => m.t === 'match.events' && m.view.over, 15000);
  assert.equal(end.summary.won, false);
  a.close();
});

test('two players are matched with each other; a decline sends the other back to the queue', async () => {
  const a = await player('Avery', 'KW-400001');
  const b = await player('Blake', 'KW-400002');
  a.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1000 } });
  b.send({ t: 'queue', mode: 'competitive', formats: ['1v1', '2v2'], deck: DECK, aiFill: false, ratings: { '1v1': 1040 } });
  let fa = await a.wait('match.found');
  let fb = await b.wait('match.found');
  assert.equal(fa.id, fb.id);
  assert.equal(fa.ai, 0);
  a.send({ t: 'match.accept', id: fa.id, accept: true });
  b.send({ t: 'match.accept', id: fb.id, accept: false });
  assert.match((await a.wait('match.requeued')).reason, /keep your place/);
  await b.wait('queue.left');
  // Blake queues again; this time both accept and the match starts on the server.
  b.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1040 } });
  fa = await a.wait('match.found');
  fb = await b.wait('match.found');
  a.send({ t: 'match.accept', id: fa.id, accept: true });
  b.send({ t: 'match.accept', id: fb.id, accept: true });
  const sa = await a.wait('match.start');
  const sb = await b.wait('match.start');
  assert.equal(sa.matchId, sb.matchId);
  assert.notEqual(sa.seat, sb.seat);
  b.send({ t: 'act', matchId: sb.matchId, cmd: { t: 'surrender', id: 's' } });
  const ea = await a.wait((m) => m.t === 'match.events' && m.view.over);
  assert.equal(ea.summary.won, true);
  assert.equal(ea.summary.rated.format, '1v1');
  assert.equal(ea.summary.rated.outcome, 1);
  // Competitive uses this server's ratings, never the 1040 Blake claimed: both start at 1000.
  assert.equal(ea.summary.rated.opp, 1000);
  assert.deepEqual([ea.summary.rated.delta, ea.summary.rated.r, ea.summary.rated.games], [24, 1024, 1]);
  const eb = await b.wait((m) => m.t === 'match.events' && m.view.over);
  assert.equal(eb.summary.won, false);
  assert.deepEqual([eb.summary.rated.delta, eb.summary.rated.r], [-24, 976]);
  a.close(); b.close();
});

test('invitations reach online friends and let them into a friends-only lobby', async () => {
  const a = await player('Inviter', 'KW-500001');
  const b = await player('Friend', 'KW-500002');
  a.send({ t: 'friends.watch', codes: ['KW-500002'], blocked: [] });
  b.send({ t: 'friends.watch', codes: ['KW-500001'], blocked: [] });
  await a.wait('presence.list'); await b.wait('presence.list');
  a.send({ t: 'lobby.create', name: 'Duel', format: '1v1', visibility: 'friends', rules: {}, slots: [{ kind: 'me' }, { kind: 'open' }] });
  const L = (await a.wait('lobby')).lobby;
  const outsider = await player('Outsider', 'KW-500003');
  outsider.send({ t: 'lobby.join', code: L.code });
  assert.match((await outsider.wait('error')).msg, /friends/);
  a.send({ t: 'invite', to: 'KW-500002', lobby: L.code, format: '1v1' });
  const inv = await b.wait('invite');
  assert.equal(inv.from.code, 'KW-500001');
  b.send({ t: 'lobby.join', code: inv.lobby });
  const L2 = (await b.wait('lobby')).lobby;
  assert.equal(L2.slots[1].id, b.welcome.id);
  // The host leaving passes the lobby to the player still in it; the last one out closes it.
  a.send({ t: 'lobby.leave' });
  const after = await b.wait((m) => m.t === 'lobby' && m.lobby.host === b.welcome.id);
  assert.equal(after.lobby.slots[0].kind, 'open');
  assert.equal((await b.wait('lobby.notice')).text, 'Inviter left. Friend is now the host.');
  b.send({ t: 'lobby.leave' });
  await new Promise((r) => setTimeout(r, 50));
  outsider.send({ t: 'lobby.join', code: L.code });
  assert.match((await outsider.wait('error')).msg, /No lobby/);
  for (const p of [a, b, outsider]) p.close();
});

test('Custom Game lobbies: rules, passwords, teams, host transfer, reconnection and rematch', async () => {
  const a = await player('Ash', 'KW-800001');
  const b = await player('Birch', 'KW-800002');
  const c = await player('Cedar', 'KW-800003');
  a.send({ t: 'lobby.create', name: 'Variants', format: '2v2', visibility: 'invite', password: 'hazel-42', teams: 'manual', rules: { custom: { handSize: 5, nonsense: 1 }, restrict: { copies: 1 }, timers: 'relaxed' }, slots: [{ kind: 'me' }, { kind: 'open' }, { kind: 'open' }, { kind: 'ai', skill: 0.3 }] });
  let L = (await a.wait('lobby')).lobby;
  assert.deepEqual(L.rules, { custom: { handSize: 5, sure: 1 }, restrict: { copies: 1 }, first: 'random', timers: 'relaxed' }, 'cleaned, with the forced sure opening');
  assert.equal(L.password, true);
  assert.ok(!JSON.stringify(L).includes('hazel-42'), 'the password never leaves the server');
  // Passwords: asked for, refused when wrong, accepted when right.
  b.send({ t: 'lobby.join', code: L.code });
  let e = await b.wait('error');
  assert.equal(e.code, 'password');
  assert.match(e.msg, /needs a password/);
  b.send({ t: 'lobby.join', code: L.code, password: 'oak' });
  e = await b.wait('error');
  assert.equal(e.code, 'password');
  assert.match(e.msg, /not right/);
  b.send({ t: 'lobby.join', code: L.code, password: 'hazel-42' });
  L = (await b.wait('lobby')).lobby;
  assert.equal(L.slots[1].id, b.welcome.id);
  // Browse Games lists public lobbies with their rule differences.
  a.send({ t: 'lobby.update', visibility: 'public' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.visibility === 'public');
  c.send({ t: 'lobby.list' });
  const row = (await c.wait('lobbies')).list.find((x) => x.code === L.code);
  assert.equal(row.rules, 'modified');
  assert.equal(row.password, true);
  assert.ok(row.lines.includes('Hand size: 5 cards') && row.lines.includes('Copies of a card: One of each') && row.lines.includes('Turn timers: relaxed (doubled)'));
  // Decks are checked against the restrictions.
  b.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  assert.match((await b.wait('error')).msg, /one copy only/);
  a.send({ t: 'lobby.update', rules: { custom: { handSize: 5 } } });
  await a.wait((m) => m.t === 'lobby' && !m.lobby.rules.restrict.copies);
  b.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await b.wait((m) => m.t === 'lobby' && m.lobby.slots[1].ready);
  // A material change clears readiness and says why; renaming does not.
  a.send({ t: 'lobby.update', name: 'Renamed' });
  L = (await b.wait((m) => m.t === 'lobby' && m.lobby.name === 'Renamed')).lobby;
  assert.equal(L.slots[1].ready, true);
  a.send({ t: 'lobby.update', rules: { custom: { handSize: 6 } } });
  L = (await b.wait((m) => m.t === 'lobby' && m.lobby.rules.custom.handSize === 6)).lobby;
  assert.equal(L.slots[1].ready, false);
  assert.match((await b.wait('lobby.notice')).text, /changed the format, teams or rules/);
  // Team moves: the host swaps seats; only the host may.
  b.send({ t: 'lobby.move', i: 1, j: 2 });
  assert.match((await b.wait('error')).msg, /Only the host/);
  a.send({ t: 'lobby.move', i: 1, j: 2 });
  L = (await a.wait((m) => m.t === 'lobby' && m.lobby.slots[2].id === b.welcome.id)).lobby;
  assert.equal(L.slots[1].kind, 'open');
  // A format the players do not fit in is refused; the host role can be handed over.
  c.send({ t: 'lobby.join', code: L.code, password: 'hazel-42' });
  await c.wait('lobby');
  a.send({ t: 'lobby.update', format: '1v1' });
  assert.match((await a.wait('error')).msg, /2 seats and 3 players/);
  a.send({ t: 'lobby.host', i: 2 });
  L = (await b.wait((m) => m.t === 'lobby' && m.lobby.host === b.welcome.id)).lobby;
  a.send({ t: 'lobby.update', name: 'Mine' });
  assert.match((await a.wait('error')).msg, /Only the host/);
  // A dropped host connection passes the role on at once and keeps the seat for a while.
  b.close();
  L = (await a.wait((m) => m.t === 'lobby' && m.lobby.slots[2].away)).lobby;
  assert.equal(L.host, a.welcome.id, 'the player who waited longest hosts next');
  assert.equal(L.slots[2].id, b.welcome.id, 'the seat is kept');
  // Reconnecting takes the seat back, without the password.
  const b2 = await player('Birch', 'KW-800002', 'acct-Birch', { token: b.welcome.token });
  assert.equal(b2.welcome.id, b.welcome.id, 'the same player');
  b2.send({ t: 'lobby.join', code: L.code });
  L = (await b2.wait((m) => m.t === 'lobby' && m.lobby.slots[2].id === b.welcome.id && !m.lobby.slots[2].away)).lobby;
  assert.equal(L.host, a.welcome.id);
  for (const p of [a, b2, c]) p.send({ t: 'lobby.leave' });

  // Rematch: the lobby reopens under its code with its settings after the match.
  const d = await player('Dogwood', 'KW-800004');
  d.send({ t: 'lobby.create', name: 'Again', format: '1v1', visibility: 'invite', rules: { custom: { rounds: 8 }, restrict: { rarity: 'Gold' } }, slots: [{ kind: 'me' }, { kind: 'ai', skill: 0.2 }] });
  const D = (await d.wait('lobby')).lobby;
  d.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await d.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  d.send({ t: 'lobby.start' });
  const st = await d.wait('match.start');
  assert.equal(st.lobby, D.code);
  d.send({ t: 'match.resume', matchId: st.matchId });
  const s0 = await d.wait('match.state');
  assert.deepEqual(s0.view.rules.custom, { rounds: 8 }, 'the match plays the lobby’s rules');
  assert.deepEqual(s0.view.rules.restrict, { rarity: 'Gold' });
  d.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 's' } });
  await d.wait((m) => m.t === 'match.events' && m.view.over);
  c.send({ t: 'lobby.rematch', code: D.code });
  assert.match((await c.wait('error')).msg, /closed|code/);
  d.send({ t: 'lobby.rematch', code: D.code });
  const R = (await d.wait('lobby')).lobby;
  assert.equal(R.code, D.code);
  assert.equal(R.host, d.welcome.id);
  assert.deepEqual(R.rules.custom, { rounds: 8 });
  assert.equal(R.slots[1].kind, 'ai');
  assert.equal(R.slots[1].name, D.slots[1].name, 'the same computer opponent');
  assert.equal(R.slots[0].ready, false);
  for (const p of [a, b2, c, d]) p.close();
});

// Wait until a later message arrives, so anything relayed before it has arrived too.
const none = (P, pred) => assert.equal(P.inbox.filter(pred).length, 0);

test('in-match chat, team pings and emotes are relayed by the rules; Player Cards are sanitised', async () => {
  const card = { level: 12, featured: 'KF-001', faction: 'Pelted', showcase: ['award-first-win', '<img src=x>'], rating: { '1v1': 1100, bogus: 5 }, extra: 'dropped' };
  const a = await player('Ally', 'KW-600001', 'acct-ally', { card });
  const b = await player('Rival', 'KW-600002');
  const c = await player('Mate', 'KW-600003');
  // Slots 0 and 2 share a team in 2v2; the computer seat (3) is the rival's teammate.
  a.send({ t: 'lobby.create', name: 'Talk', format: '2v2', visibility: 'invite', rules: {}, slots: [{ kind: 'me' }, { kind: 'open' }, { kind: 'open' }, { kind: 'ai', skill: 0.3 }] });
  const L = (await a.wait('lobby')).lobby;
  b.send({ t: 'lobby.join', code: L.code }); await b.wait('lobby');
  c.send({ t: 'lobby.join', code: L.code }); await c.wait('lobby');
  for (const p of [a, b, c]) p.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  a.send({ t: 'lobby.start' });
  const [sa, sb, sc] = await Promise.all([a.wait('match.start'), b.wait('match.start'), c.wait('match.start')]);
  assert.deepEqual([sa.seat, sb.seat, sc.seat], [0, 1, 2]);
  const id = sa.matchId;
  b.send({ t: 'match.resume', matchId: id });
  const pc = (await b.wait('match.state')).view.players[0].card;
  // Ratings on the card are this server's Competitive records, never the ones a client claims.
  assert.deepEqual(pc, { level: 12, featured: 'KF-001', faction: 'Pelted', showcase: ['award-first-win'], rating: {} });
  // Pings reach the teammate only; malformed pings reach nobody.
  a.send({ t: 'match.ping', matchId: id, kind: 'nuke', x: 3, y: 3 });
  a.send({ t: 'match.ping', matchId: id, kind: 'attack', x: 99, y: 3 });
  a.send({ t: 'match.ping', matchId: id, kind: 'defend', x: 5, y: 6 });
  const ping = await c.wait('match.ping');
  assert.deepEqual([ping.from, ping.kind, ping.x, ping.y], [0, 'defend', 5, 6]);
  // Team chat reaches the teammate; All reaches everyone.
  a.send({ t: 'match.chat', matchId: id, channel: 'team', text: 'push east' });
  a.send({ t: 'match.chat', matchId: id, channel: 'all', text: '  good   luck  ' });
  const [ca, cb] = await Promise.all([c.wait((m) => m.t === 'match.chat' && m.channel === 'all'), b.wait('match.chat')]);
  assert.equal(cb.text, 'good luck');
  assert.equal(ca.from, 0);
  assert.equal((c.inbox.find((m) => m.t === 'match.chat' && m.channel === 'team') || {}).text, 'push east');
  none(b, (m) => m.t === 'match.ping' || (m.t === 'match.chat' && m.channel === 'team'));
  // Emotes reach everyone, with a cooldown; unknown emote ids are dropped.
  a.send({ t: 'match.emote', matchId: id, emote: 'emote-wave' });
  a.send({ t: 'match.emote', matchId: id, emote: 'emote-wave' });
  a.send({ t: 'match.emote', matchId: id, emote: '<b>' });
  assert.equal((await b.wait('match.emote')).emote, 'emote-wave');
  // A block is honoured silently: the blocker stops receiving the blocked player.
  c.send({ t: 'friends.watch', codes: [], blocked: ['KW-600001'] }); await c.wait('presence.list');
  a.send({ t: 'match.chat', matchId: id, channel: 'all', text: 'still there?' });
  assert.equal((await b.wait('match.chat')).text, 'still there?');
  b.send({ t: 'match.chat', matchId: id, channel: 'all', text: 'from rival' });
  assert.equal((await c.wait((m) => m.t === 'match.chat' && m.from === 1)).text, 'from rival');
  none(c, (m) => m.t === 'match.chat' && m.text === 'still there?');
  // Someone outside the match cannot post into it; flooding is refused with a reason.
  const outsider = await player('Lurker', 'KW-600004');
  outsider.send({ t: 'match.chat', matchId: id, channel: 'all', text: 'hi' });
  for (let i = 0; i < 6; i++) b.send({ t: 'match.chat', matchId: id, channel: 'all', text: 'spam ' + i });
  assert.match((await b.wait('match.chat.fail')).msg, /too quickly/);
  none(a, (m) => m.t === 'match.chat' && m.text === 'hi');
  a.send({ t: 'act', matchId: id, cmd: { t: 'surrender', id: 's1' } });
  for (const p of [a, b, c, outsider]) p.close();
});

test('privacy: messages and invitations follow each player\'s choice; Player Cards show only what is shared', async () => {
  const card = { level: 20, featured: 'KF-002', faction: 'Feathered', showcase: [], rating: { '1v1': 1200 } };
  const a = await player('Asker', 'KW-700001');
  const q = await player('Quiet', 'KW-700002', 'acct-quiet', { card, privacy: { dms: 'nobody', invites: 'favorites', card: 'friends', stats: 'private', requests: 'everyone' } });
  const s = await player('Stranger', 'KW-700003');
  a.send({ t: 'friends.watch', codes: ['KW-700002'], blocked: [] });
  q.send({ t: 'friends.watch', codes: ['KW-700001'], blocked: [] });
  await a.wait('presence.list'); await q.wait('presence.list');
  // Messages: nobody, then favourites only.
  a.send({ t: 'dm', to: 'KW-700002', text: 'hello?' });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'dm')).msg, /not accepting messages/);
  // Invitations: favourites only, and the asker is not one yet.
  a.send({ t: 'lobby.create', name: 'Private', format: '2v2', visibility: 'invite', rules: {}, slots: [{ kind: 'me' }, { kind: 'open' }, { kind: 'open' }, { kind: 'ai', skill: 0.3 }] });
  const L = (await a.wait('lobby')).lobby;
  a.send({ t: 'invite', to: 'KW-700002', lobby: L.code, format: '2v2' });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'invite')).msg, /not accepting invitations/);
  q.send({ t: 'friends.watch', codes: ['KW-700001'], blocked: [], favs: ['KW-700001'] }); await q.wait('presence.list');
  q.send({ t: 'profile', name: 'Quiet', avatar: 'p-acorn', card, privacy: { dms: 'favorites', invites: 'favorites', card: 'friends', stats: 'private', requests: 'everyone' } });
  a.send({ t: 'invite', to: 'KW-700002', lobby: L.code, format: '2v2' });
  assert.equal((await q.wait('invite')).lobby, L.code);
  a.send({ t: 'dm', to: 'KW-700002', text: 'now?' });
  await a.wait('dm.ok');
  assert.equal((await q.wait('dm')).text, 'now?');
  // In the match, a friend sees the card without ratings; a stranger sees none of it.
  q.send({ t: 'lobby.join', code: L.code }); await q.wait('lobby');
  s.send({ t: 'lobby.join', code: L.code }); await s.wait('lobby');
  for (const p of [a, q, s]) p.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  a.send({ t: 'lobby.start' });
  const [sa, sq, ss] = await Promise.all([a.wait('match.start'), q.wait('match.start'), s.wait('match.start')]);
  const id = sa.matchId, qs = sq.seat;
  for (const p of [a, q, s]) p.send({ t: 'match.resume', matchId: id });
  const [va, vq, vs] = await Promise.all([a.wait('match.state'), q.wait('match.state'), s.wait('match.state')]);
  assert.deepEqual(vq.view.players[qs].card, { ...card, rating: {} }, 'a player always sees their own card (ratings: none rated here yet)');
  assert.deepEqual(va.view.players[qs].card, { ...card, rating: {} }, 'a friend: the card, but stats are private');
  assert.deepEqual(vs.view.players[qs].card, { level: null, featured: null, faction: null, showcase: [], rating: {} }, 'a stranger: nothing');
  assert.equal(ss.seat !== qs, true);
  a.send({ t: 'act', matchId: id, cmd: { t: 'surrender', id: 's1' } });
  for (const p of [a, q, s]) p.close();
});

test('competitive matches allow team chat only and no emotes', async () => {
  const a = await player('Duelist', 'KW-700001');
  const b = await player('Opponent', 'KW-700002');
  a.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1000 } });
  b.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1000 } });
  const [fa, fb] = await Promise.all([a.wait('match.found'), b.wait('match.found')]);
  a.send({ t: 'match.accept', id: fa.id, accept: true });
  b.send({ t: 'match.accept', id: fb.id, accept: true });
  const [sa] = await Promise.all([a.wait('match.start'), b.wait('match.start')]);
  a.send({ t: 'match.chat', matchId: sa.matchId, channel: 'all', text: 'hello' });
  assert.match((await a.wait('match.chat.fail')).msg, /team chat only/);
  a.send({ t: 'match.chat', matchId: sa.matchId, channel: 'team', text: 'hello' });
  assert.match((await a.wait('match.chat.fail')).msg, /2v2/);
  a.send({ t: 'match.emote', matchId: sa.matchId, emote: 'emote-wave' });
  a.send({ t: 'match.ping', matchId: sa.matchId, kind: 'attack', x: 1, y: 1 });
  b.send({ t: 'act', matchId: sa.matchId, cmd: { t: 'surrender', id: 's' } });
  await a.wait((m) => m.t === 'match.events' && m.view.over);
  none(b, (m) => m.t === 'match.emote' || m.t === 'match.ping' || m.t === 'match.chat');
  a.close(); b.close();
});

test('beginner matchmaking: new players meet each other first, then anyone after a short wait', async () => {
  const keep = CFG.newcomerFor;
  CFG.newcomerFor = 1.5;
  try {
    const a = await player('Newt', 'KW-500001');
    const b = await player('Vesper', 'KW-500002');
    const c = await player('Nova', 'KW-500003');
    const q = (p, newcomer) => p.send({ t: 'queue', mode: 'quick', formats: ['1v1'], deck: DECK, aiFill: false, newcomer });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    q(a, true); await pause(40);
    const tb = Date.now(); q(b, false); await pause(40);
    q(c, true);
    const fa = await a.wait('match.found');
    const fc = await c.wait('match.found');
    assert.equal(fa.id, fc.id, 'the two new players are paired although an experienced player queued between them');
    // Vesper is alone among experienced players; after the window anyone may be paired.
    const d = await player('Fern', 'KW-500004');
    q(d, true);
    const fb = await b.wait('match.found', 6000);
    const fd = await d.wait('match.found', 6000);
    assert.equal(fb.id, fd.id);
    assert.ok(Date.now() - tb >= 1400, 'mixing waits for the beginner window');
    for (const [p, f] of [[a, fa], [c, fc], [b, fb], [d, fd]]) p.send({ t: 'match.accept', id: f.id, accept: false });
    for (const p of [a, b, c, d]) p.close();
  } finally { CFG.newcomerFor = keep; }
});

test('replays: only the match\'s own players may open them, one authorised view per step', async () => {
  const a = await player('Replayer', 'KW-200091', 'acct-replayer');
  a.send({ t: 'lobby.create', name: 'Replay lobby', format: '1v1', visibility: 'invite', rules: { first: 'host', timers: 'off' }, slots: [{ kind: 'me' }, { kind: 'ai', skill: 0.4 }] });
  await a.wait('lobby');
  a.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  a.send({ t: 'lobby.start' });
  const st = await a.wait('match.start');
  a.send({ t: 'match.resume', matchId: st.matchId });
  const s0 = await a.wait('match.state');
  assert.equal(typeof s0.step, 'number', 'views carry the replay step');
  // Still running: no replay yet.
  a.send({ t: 'replay.open', matchId: st.matchId, q: 1 });
  assert.match((await a.wait((m) => m.t === 'replay.info' && m.q === 1)).msg, /still being played/);
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'endTurn', id: 'r1' } });
  await a.wait('act.result');
  // The computer's turn can open response windows for us (timers are off): pass them until our turn.
  for (let k = 0; ; k++) {
    const m = await a.wait((x) => x.t === 'match.events', 15000);
    if (m.view.active === 0 && m.view.turn >= 3) break;
    if (m.view.pending && m.view.pending.p === 0) a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'retaliate', yes: false, id: 'rp' + k } });
    else if (m.view.prio && m.view.prio.p === 0) a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'pass', id: 'rp' + k } });
  }
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 'r2' } });
  await a.wait((m) => m.t === 'match.events' && m.view.over);
  a.send({ t: 'replay.open', matchId: st.matchId, q: 2 });
  const info = await a.wait((m) => m.t === 'replay.info' && m.q === 2);
  assert.equal(info.ok, true, info.msg);
  assert.equal(info.seat, 0);
  assert.ok(info.steps.length >= 3);
  assert.ok(info.log.some((e) => e.hl === 'start') && info.log.some((e) => e.hl === 'over'));
  assert.ok(info.log.every((e) => Number.isInteger(e.step)));
  // My view: my hand, never theirs, never a deck.
  a.send({ t: 'replay.at', matchId: st.matchId, step: 0, view: 'seat', q: 3 });
  const v0 = await a.wait((m) => m.t === 'replay.view' && m.q === 3);
  assert.ok(v0.view.players[0].hand.every((iid) => v0.view.inst[iid]));
  assert.ok(v0.view.players[1].hand.every((h) => h === null));
  assert.ok(v0.view.players.every((P) => P.deck.every((x) => x === null)));
  a.send({ t: 'replay.at', matchId: st.matchId, step: 2, view: 'seat', q: 4 });
  const v2 = await a.wait((m) => m.t === 'replay.view' && m.q === 4);
  assert.equal(v2.step, 2);
  assert.ok(Array.isArray(v2.events), 'stepping forward sends that step\'s events');
  a.send({ t: 'replay.at', matchId: st.matchId, step: info.steps.length - 1, view: 'public', q: 5 });
  const vEnd = await a.wait((m) => m.t === 'replay.view' && m.q === 5);
  assert.ok(vEnd.view.over);
  assert.ok(vEnd.view.players.every((P) => P.hand.every((h) => h === null)), 'the public view shows no hand');
  // Somebody else may not watch it; the same account on a new connection may.
  const other = await player('Snoop', 'KW-200092', 'acct-snoop');
  other.send({ t: 'replay.open', matchId: st.matchId, q: 6 });
  assert.match((await other.wait((m) => m.t === 'replay.info' && m.q === 6)).msg, /Only the players/);
  other.send({ t: 'replay.at', matchId: st.matchId, step: 0, q: 7 });
  assert.equal((await other.wait((m) => m.t === 'replay.view' && m.q === 7)).ok, false);
  a.close();
  const again = await player('Replayer', 'KW-200091', 'acct-replayer');
  again.send({ t: 'replay.open', matchId: st.matchId, q: 8 });
  const back = await again.wait((m) => m.t === 'replay.info' && m.q === 8);
  assert.equal(back.ok, true);
  again.send({ t: 'replay.keep', matchId: st.matchId, keep: true });
  again.send({ t: 'replay.open', matchId: st.matchId, q: 9 });
  assert.ok((await again.wait((m) => m.t === 'replay.info' && m.q === 9)).until > back.until, 'a bookmark keeps it longer');
  again.send({ t: 'replay.open', matchId: 'm-nothing', q: 10 });
  assert.match((await again.wait((m) => m.t === 'replay.info' && m.q === 10)).msg, /no longer kept/);
  again.close(); other.close();
});

test('the Community Campaign reports its season, frozen targets and validated totals', async () => {
  const a = await player('Camp', 'KW-300777');
  a.send({ t: 'campaign.get' });
  const k = await a.wait('campaign');
  const K = campaignOf(seasonKey());
  assert.equal(k.key, seasonKey());
  assert.equal(k.id, K.id);
  assert.deepEqual(k.targets, campaignTargets(K, CFG.campaignPop), 'targets scale to the population the season assumes');
  assert.ok(Number.isInteger(k.total) && k.total >= 0 && Number.isInteger(k.participants));
  // A match with no contribution adds nobody; the targets stay fixed.
  a.send({ t: 'queue', mode: 'quick', formats: ['1v1'], deck: DECK, deckName: 'Starter', aiFill: true });
  const f = await a.wait('match.found');
  a.send({ t: 'match.accept', id: f.id, accept: true });
  const st = await a.wait('match.start');
  a.send({ t: 'act', matchId: st.matchId, cmd: { t: 'surrender', id: 'end' } });
  const end = await a.wait((m) => m.t === 'match.events' && m.view.over, 15000);
  assert.equal(end.summary.stats[K.stat] || 0, 0);
  a.send({ t: 'campaign.get' });
  const k2 = await a.wait('campaign');
  assert.deepEqual(k2.targets, k.targets);
  assert.equal(k2.total, k.total);
  assert.equal(k2.participants, k.participants);
  a.close();
});

// Two players who list each other as friends (mutual friendship is what the server checks).
// Each player's whole list is sent every time, as the client does.
async function friends(a, b) {
  a.friends.add(b.code); b.friends.add(a.code);
  a.send({ t: 'friends.watch', codes: [...a.friends], blocked: [...a.blocks] });
  b.send({ t: 'friends.watch', codes: [...b.friends], blocked: [...b.blocks] });
  await a.wait('presence.list'); await b.wait('presence.list');
}
// Forget unread messages of one kind, so a later wait sees only new ones.
const drop = (P, t) => { for (let i = P.inbox.length - 1; i >= 0; i--) if (P.inbox[i].t === t) P.inbox.splice(i, 1); };
async function named(name, code) { const p = await player(name, code); p.code = code; p.friends = new Set(); p.blocks = new Set(); return p; }

test('parties: invitations, joining by privacy, chat, leadership, removal and blocks', async () => {
  const a = await named('Leader', 'KW-810001');
  const b = await named('Member', 'KW-810002');
  const c = await named('Third', 'KW-810003');
  const d = await named('Stranger', 'KW-810004');
  await friends(a, b); await friends(a, c);
  // Inviting creates the party; the invitation reaches the friend.
  a.send({ t: 'party.invite', to: b.code, privacy: 'invite' });
  const p0 = (await a.wait('party')).party;
  assert.equal(p0.leader, a.welcome.id);
  assert.equal(p0.privacy, 'invite');
  const inv = await b.wait('party.invite');
  assert.equal(inv.from.code, a.code);
  // Invite-only: a friend of the leader who was not invited cannot walk in.
  c.send({ t: 'party.join', party: inv.party });
  assert.match((await c.wait('error')).msg, /invite-only/);
  b.send({ t: 'party.join', party: inv.party });
  const p1 = (await b.wait((m) => m.t === 'party' && m.party && m.party.members.length === 2)).party;
  assert.deepEqual(p1.members.map((x) => x.name), ['Leader', 'Member']);
  assert.equal((await a.wait((m) => m.t === 'party.notice')).text, 'Member joined the party.');
  // Friends see the party with the member's presence.
  a.send({ t: 'party.privacy', privacy: 'friends' });
  await a.wait((m) => m.t === 'party' && m.party.privacy === 'friends');
  const pr = await c.wait((m) => m.t === 'presence' && m.code === a.code && m.party && m.party.size === 2 && m.party.open);
  assert.deepEqual([pr.party.size, pr.party.open], [2, true]);
  // Friends Only: the leader's friend may join; a stranger may not.
  d.send({ t: 'party.join', party: inv.party });
  assert.match((await d.wait('error')).msg, /friends/);
  c.send({ t: 'party.join', party: inv.party });
  await c.wait((m) => m.t === 'party' && m.party && m.party.members.length === 3);
  // Chat goes to the other members only.
  b.send({ t: 'party.chat', text: '  hello   party ' });
  const ch = await a.wait('party.chat');
  assert.deepEqual([ch.name, ch.text], ['Member', 'hello party']);
  await c.wait('party.chat');
  // A member who blocked the sender does not receive their messages.
  c.blocks.add(b.code);
  c.send({ t: 'friends.watch', codes: [...c.friends], blocked: [...c.blocks] }); await c.wait('presence.list');
  b.send({ t: 'party.chat', text: 'second' });
  await a.wait((m) => m.t === 'party.chat' && m.text === 'second');
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(!c.inbox.some((m) => m.t === 'party.chat' && m.text === 'second'), 'the blocked sender is not delivered');
  // Only the leader manages: a member cannot remove anyone.
  b.send({ t: 'party.kick', id: c.welcome.id });
  assert.match((await b.wait('error')).msg, /leader/);
  // Leadership passes on; the new leader removes a member.
  a.send({ t: 'party.lead', id: b.welcome.id });
  await a.wait((m) => m.t === 'party' && m.party.leader === b.welcome.id);
  b.send({ t: 'party.kick', id: c.welcome.id });
  const out = await c.wait((m) => m.t === 'party' && m.party === null);
  assert.match(out.reason, /removed you/);
  // The leader leaving hands the party to the next member; the last one out ends it.
  b.send({ t: 'party.leave' });
  const left = await a.wait((m) => m.t === 'party' && m.party && m.party.members.length === 1);
  assert.equal(left.party.leader, a.welcome.id);
  // Closed parties take nobody new, even friends who were invited before.
  a.send({ t: 'party.privacy', privacy: 'closed' });
  await a.wait((m) => m.t === 'party' && m.party.privacy === 'closed');
  a.send({ t: 'party.invite', to: c.code });
  assert.match((await a.wait('error')).msg, /closed/);
  c.send({ t: 'party.join', party: inv.party });
  assert.match((await c.wait('error')).msg, /closed/);
  a.send({ t: 'party.leave' });
  await a.wait((m) => m.t === 'party' && m.party === null);
  c.send({ t: 'party.join', party: inv.party });
  assert.match((await c.wait('error')).msg, /broken up/);
  for (const p of [a, b, c, d]) p.close();
});

test('parties queue only with every member ready, as one team, and leave the queue together', async () => {
  const a = await named('Lead', 'KW-820001');
  const b = await named('Mate', 'KW-820002');
  await friends(a, b);
  a.send({ t: 'party.invite', to: b.code });
  const inv = await b.wait('party.invite');
  b.send({ t: 'party.join', party: inv.party });
  await a.wait((m) => m.t === 'party' && m.party && m.party.members.length === 2);
  // Formats that would split the party are refused.
  for (const format of ['1v1', 'ffa4']) {
    a.send({ t: 'party.queue', mode: 'quick', format, deck: DECK });
    assert.match((await a.wait('error')).msg, format === '1v1' ? /2v2/ : /Free-for-All/);
  }
  // Only the leader proposes; a member who is not ready stops the check.
  b.send({ t: 'party.queue', mode: 'quick', format: '2v2', deck: DECK });
  assert.match((await b.wait('error')).msg, /leader/);
  a.send({ t: 'party.queue', mode: 'quick', format: '2v2', deck: DECK, deckName: 'Starter', aiFill: true });
  let K = await b.wait('party.check');
  assert.deepEqual([K.mode, K.format, K.by], ['quick', '2v2', 'Lead']);
  b.send({ t: 'party.ready', id: K.id, yes: false });
  assert.match((await a.wait('party.check.end')).reason, /Mate is not ready/);
  // Both ready: the party queues once, and a member's cancel takes both out.
  a.send({ t: 'party.queue', mode: 'quick', format: '2v2', deck: DECK, aiFill: false });
  K = await b.wait('party.check');
  b.send({ t: 'party.ready', id: K.id, yes: true, deck: DECK, deckName: 'Mine' });
  const qa = await a.wait('queued');
  const qb = await b.wait('queued');
  assert.equal(qa.party, inv.party);
  assert.deepEqual(qb.formats, ['2v2']);
  b.send({ t: 'unqueue' });
  assert.match((await a.wait('queue.left')).reason, /Mate cancelled/);
  // Again, with computer fill: the match puts the party on one team.
  a.send({ t: 'party.queue', mode: 'quick', format: '2v2', deck: DECK, aiFill: true });
  K = await b.wait('party.check');
  b.send({ t: 'party.ready', id: K.id, yes: true, deck: DECK });
  const fa = await a.wait('match.found');
  const fb = await b.wait('match.found');
  assert.deepEqual([fa.humans, fa.ai, fa.party], [2, 2, 2]);
  a.inbox.splice(0); // only what follows the answers matters below
  a.send({ t: 'match.accept', id: fa.id, accept: true });
  b.send({ t: 'match.accept', id: fb.id, accept: true });
  const sa = await a.wait('match.start');
  const sb = await b.wait('match.start');
  assert.equal(sa.matchId, sb.matchId);
  a.send({ t: 'match.resume', matchId: sa.matchId });
  const v = (await a.wait('match.state')).view;
  assert.equal(v.players[sa.seat].team, v.players[sb.seat].team, 'party members are teammates');
  assert.notEqual(sa.seat, sb.seat);
  // The party is no longer searching once its match has begun.
  const after = await a.wait((m) => m.t === 'party' && m.party && !m.party.queued);
  assert.equal(after.party.members.length, 2);
  for (const p of [a, b]) p.send({ t: 'act', matchId: sa.matchId, cmd: { t: 'surrender', id: 'x' } });
  for (const p of [a, b]) p.close();
});

test('a party leader brings the party into a Custom Game without its password', async () => {
  const a = await named('Host', 'KW-830001');
  const b = await named('Guest', 'KW-830002');
  const c = await named('Guest2', 'KW-830003');
  await friends(a, b); await friends(b, c);
  a.send({ t: 'party.invite', to: b.code });
  const inv = await b.wait('party.invite');
  b.send({ t: 'party.join', party: inv.party });
  await a.wait((m) => m.t === 'party' && m.party && m.party.members.length === 2);
  // A member invites their own friend into an invite-only party (not the leader's friend).
  a.send({ t: 'party.privacy', privacy: 'invite' });
  await b.wait((m) => m.t === 'party' && m.party.privacy === 'invite');
  b.send({ t: 'party.invite', to: c.code });
  const inv2 = await c.wait('party.invite');
  assert.equal(inv2.leader, 'Host');
  c.send({ t: 'party.join', party: inv2.party });
  await a.wait((m) => m.t === 'party' && m.party && m.party.members.length === 3);
  // Three members cannot queue: they are pointed to a Custom Game.
  a.send({ t: 'party.queue', mode: 'quick', format: '2v2', deck: DECK });
  assert.match((await a.wait('error')).msg, /Custom Game/);
  a.send({ t: 'lobby.create', name: 'Party night', format: 'ffa4', visibility: 'invite', password: 'secret', rules: {}, slots: [{ kind: 'me' }] });
  const L = (await a.wait('lobby')).lobby;
  a.send({ t: 'party.bring' });
  assert.equal((await a.wait('party.bring.ok')).invited, 2);
  for (const p of [b, c]) {
    const i = await p.wait('invite');
    assert.deepEqual([i.lobby, i.party], [L.code, inv.party]);
    p.send({ t: 'lobby.join', code: i.lobby });
    await p.wait((m) => m.t === 'lobby' && m.lobby.slots.some((s) => s.id === p.welcome.id));
  }
  for (const p of [a, b, c]) p.close();
});

test('voice: party, lobby and match channels; set-up stays inside a channel; blocks, players who are out and Competitive', async () => {
  const a = await named('Alder', 'KW-840001');
  const b = await named('Beech', 'KW-840002');
  const c = await named('Cherry', 'KW-840003');
  await friends(a, b);
  a.send({ t: 'party.invite', to: b.code });
  const inv = await b.wait('party.invite');
  b.send({ t: 'party.join', party: inv.party });
  await a.wait((m) => m.t === 'party' && m.party && m.party.members.length === 2);
  const pch = 'party:' + inv.party;
  const roster = (ch, pred = () => true) => (m) => m.t === 'voice.roster' && m.channel === ch && pred(m.peers);
  // Only members join the party channel; each gets the roster and the network servers.
  c.send({ t: 'voice.join', channel: pch });
  assert.match((await c.wait('error')).msg, /not in that party/);
  c.send({ t: 'voice.join', channel: 'radio:1' });
  assert.match((await c.wait('error')).msg, /Unknown voice channel/);
  a.send({ t: 'voice.join', channel: pch });
  assert.deepEqual((await a.wait(roster(pch))).peers.map((p) => p.name), ['Alder']);
  b.send({ t: 'voice.join', channel: pch });
  const r = await a.wait(roster(pch, (P) => P.length === 2));
  assert.deepEqual(r.ice, [], 'no outside network servers unless the host configures some');
  assert.deepEqual(r.peers.map((p) => [p.name, p.talk, p.listen, p.note]), [['Alder', true, true, null], ['Beech', true, true, null]]);
  // Microphone state reaches the channel, and the party shows who is in voice.
  b.send({ t: 'voice.state', mic: 'on' });
  const ms = await a.wait('voice.state');
  assert.deepEqual([ms.id, ms.mic, ms.channel], [b.welcome.id, 'on', pch]);
  await a.wait((m) => m.t === 'party' && m.party.members.some((x) => x.name === 'Beech' && x.voice && x.voice.mic === 'on'));
  // Set-up messages reach only members of the same channel, with nothing else attached.
  a.send({ t: 'voice.signal', channel: pch, to: c.welcome.id, data: { sdp: { type: 'offer', sdp: 'v=0 nope' } } });
  a.send({ t: 'voice.signal', channel: pch, to: b.welcome.id, data: { sdp: { type: 'offer', sdp: 'v=0 test' }, extra: 1 } });
  const sg = await b.wait('voice.signal');
  assert.deepEqual([sg.from, sg.channel, sg.data], [a.welcome.id, pch, { sdp: { type: 'offer', sdp: 'v=0 test' } }]);
  b.send({ t: 'voice.signal', channel: pch, to: a.welcome.id, data: { cand: { candidate: 'candidate:1 1 udp 1 10.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 } } });
  assert.equal((await a.wait('voice.signal')).data.cand.sdpMid, '0');
  // Lobby voice: seated players only.
  a.send({ t: 'lobby.create', name: 'Voices', format: 'ffa4', visibility: 'invite', rules: {}, slots: [{ kind: 'me' }, { kind: 'open' }, { kind: 'open' }, { kind: 'ai', skill: 0.3 }] });
  const L = (await a.wait('lobby')).lobby;
  const lch = 'lobby:' + L.code;
  c.send({ t: 'voice.join', channel: lch });
  assert.match((await c.wait('error')).msg, /not in that lobby/);
  for (const p of [b, c]) { p.send({ t: 'lobby.join', code: L.code }); await p.wait((m) => m.t === 'lobby' && m.lobby.slots.some((s) => s.id === p.welcome.id)); }
  for (const p of [a, b, c]) p.send({ t: 'voice.join', channel: lch });
  for (const p of [a, b, c]) await p.wait(roster(lch, (P) => P.length === 3));
  for (const p of [a, b, c]) p.inbox.splice(0);
  // Blocks: neither sees nor reaches the other in voice.
  c.blocks.add(a.code);
  c.send({ t: 'friends.watch', codes: [...c.friends], blocked: [...c.blocks] });
  assert.deepEqual((await a.wait(roster(lch))).peers.map((p) => p.name), ['Alder', 'Beech']);
  assert.deepEqual((await c.wait(roster(lch))).peers.map((p) => p.name), ['Beech', 'Cherry']);
  a.send({ t: 'voice.signal', channel: lch, to: c.welcome.id, data: { sdp: { type: 'offer', sdp: 'v=0' } } });
  c.send({ t: 'voice.signal', channel: lch, to: a.welcome.id, data: { sdp: { type: 'offer', sdp: 'v=0' } } });
  c.blocks.delete(a.code);
  c.send({ t: 'friends.watch', codes: [...c.friends], blocked: [] });
  await a.wait(roster(lch, (P) => P.length === 3));
  none(a, (m) => m.t === 'voice.signal');
  none(c, (m) => m.t === 'voice.signal');
  // The match: party voice pauses for party members who play against each other.
  for (const p of [a, b, c]) p.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  a.send({ t: 'lobby.start' });
  const [sa] = await Promise.all([a, b, c].map((p) => p.wait('match.start')));
  const mch = 'match:' + sa.matchId;
  const paused = await a.wait(roster(pch, (P) => P.every((p) => p.note === 'paused')));
  assert.ok(paused.peers.every((p) => !p.talk && !p.listen));
  // Party chat pauses the same way.
  a.send({ t: 'party.chat', text: 'psst' });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'party.chat')).msg, /pauses while you play/);
  // ...and nothing is set up between paused members.
  a.send({ t: 'voice.signal', channel: pch, to: b.welcome.id, data: { sdp: { type: 'offer', sdp: 'v=0 paused' } } });
  for (const p of [a, b, c]) p.send({ t: 'voice.join', channel: mch });
  await c.wait(roster(mch, (P) => P.length === 3));
  a.send({ t: 'voice.join', channel: `team:${sa.matchId}:0` });
  assert.match((await a.wait('error')).msg, /2v2/);
  // A player who is out listens but no longer speaks.
  c.send({ t: 'act', matchId: sa.matchId, cmd: { t: 'surrender', id: 's1' } });
  const out = await a.wait(roster(mch, (P) => P.some((p) => p.name === 'Cherry' && !p.talk)));
  assert.deepEqual(out.peers.filter((p) => p.name === 'Cherry').map((p) => [p.talk, p.listen, p.note]), [[false, true, 'out']]);
  // Leaving the match leaves its voice; when the match ends, party voice resumes.
  c.send({ t: 'match.leave', matchId: sa.matchId });
  assert.match((await c.wait((m) => m.t === 'voice.left' && m.channel === mch)).reason, /not playing/);
  for (const p of [a, b]) p.send({ t: 'act', matchId: sa.matchId, cmd: { t: 'surrender', id: 's2' + p.code } });
  const back = await b.wait(roster(pch, (P) => P.length === 2 && P.every((p) => p.talk && p.listen)));
  assert.deepEqual(back.peers.map((p) => p.note), [null, null]);
  none(b, (m) => m.t === 'voice.signal' && m.data.sdp && m.data.sdp.sdp === 'v=0 paused');
  for (const p of [a, b, c]) p.close();
  // Competitive: no match voice and, outside 2v2, no team voice.
  const d = await player('Duelist', 'KW-840004');
  const e = await player('Rival', 'KW-840005');
  d.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1000 } });
  e.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1000 } });
  const [fd, fe] = await Promise.all([d.wait('match.found'), e.wait('match.found')]);
  d.send({ t: 'match.accept', id: fd.id, accept: true });
  e.send({ t: 'match.accept', id: fe.id, accept: true });
  const [sd] = await Promise.all([d.wait('match.start'), e.wait('match.start')]);
  d.send({ t: 'voice.join', channel: 'match:' + sd.matchId });
  assert.match((await d.wait('error')).msg, /team voice only/);
  d.send({ t: 'voice.join', channel: `team:${sd.matchId}:0` });
  assert.match((await d.wait('error')).msg, /2v2/);
  e.send({ t: 'act', matchId: sd.matchId, cmd: { t: 'surrender', id: 's' } });
  await d.wait((m) => m.t === 'match.events' && m.view.over);
  d.close(); e.close();
});

test('spectating: friends watch the public view a little behind, chat among themselves; blocks, privacy, lobby codes and Competitive', async () => {
  const delay = CFG.spectateDelay;
  CFG.spectateDelay = 300;
  const a = await named('Ash', 'KW-850001');
  const b = await named('Birch', 'KW-850002');
  const c = await named('Cedar', 'KW-850003');
  const d = await named('Dune', 'KW-850004');
  const e = await named('Elm', 'KW-850005');
  const f = await named('Fir', 'KW-850006');
  await friends(a, c); await friends(b, e); await friends(a, f);
  // A public Custom Game: spectators default to the players' friends.
  a.send({ t: 'lobby.create', name: 'Watch me', format: '1v1', visibility: 'public', rules: {}, slots: [{ kind: 'me' }, { kind: 'open' }] });
  const L = (await a.wait('lobby')).lobby;
  assert.equal(L.spectators, 'friends');
  b.send({ t: 'lobby.join', code: L.code });
  await b.wait((m) => m.t === 'lobby' && m.lobby.slots.some((s) => s.id === b.welcome.id));
  for (const p of [a, b]) p.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  a.send({ t: 'lobby.start' });
  const [st] = await Promise.all([a.wait('match.start'), b.wait('match.start')]);
  const id = st.matchId;
  // Friends see the match they may watch in presence.
  await c.wait((m) => m.t === 'presence' && m.code === a.code && m.watch === id);
  // Strangers may not watch a friends-only match, and its code no longer opens a lobby.
  d.send({ t: 'spectate.check', lobby: L.code });
  assert.match((await d.wait('error')).msg, /Only friends of its players/);
  d.send({ t: 'lobby.join', code: L.code });
  assert.equal((await d.wait('error')).code, 'started');
  d.send({ t: 'lobby.list' });
  assert.ok(!(await d.wait('lobbies')).live.some((g) => g.lobby === L.code));
  c.send({ t: 'lobby.list' });
  assert.ok((await c.wait('lobbies')).live.some((g) => g.lobby === L.code && g.matchId === id));
  // Players cannot watch their own match; a friend checks, then joins.
  a.send({ t: 'spectate.check', matchId: id });
  assert.match((await a.wait('error')).msg, /playing in this match/);
  c.send({ t: 'spectate.check', code: a.code });
  const ok = await c.wait('spectate.ok');
  assert.deepEqual([ok.matchId, ok.mode, ok.lobby, ok.players.map((p) => p.name)], [id, 'custom', L.code, ['Ash', 'Birch']]);
  const t0 = Date.now();
  c.send({ t: 'spectate.join', matchId: id });
  assert.equal((await c.wait('spectate.joined')).matchId, id);
  const sv = await c.wait((m) => m.t === 'match.state' && m.matchId === id);
  assert.ok(Date.now() - t0 >= 250, 'spectators see the match a little behind the players');
  assert.equal(sv.spectate, true);
  assert.ok(sv.view.players.every((P) => P.hand.every((x) => x === null) && P.deck.every((x) => x === null)), 'no hands and no deck order');
  assert.equal(sv.view.rng, 0);
  // M.11 friend view: Cedar, Ash's friend, sees Ash's hand and deck composition, never Birch's.
  const sp = sv.view.spec;
  assert.deepEqual([sp.mode, sp.persp, sp.allowed], ['friend', 0, [0]]);
  assert.deepEqual(Object.keys(sp.hands), ['0']); assert.deepEqual(Object.keys(sp.decks), ['0']);
  assert.equal(sp.hands[0].length, sv.view.players[0].hand.length);
  assert.equal(sp.decks[0].cards.reduce((n, [, k]) => n + k, 0), sv.view.players[0].deck.length);
  assert.equal(sp.decks[0].n, sv.view.players[0].deck.length);
  assert.ok(sp.hands[0].every((h) => h.cardId && !('copy' in h)), 'cards and palettes only, no copy ids');
  assert.ok(sp.decks[0].cards.every(([x], i, L) => i === 0 || L[i - 1][0] < x), 'the deck is sorted by card, so its order stays secret');
  assert.deepEqual(await a.wait('match.watchers').then((m) => [m.n, m.friends]), [1, ['Cedar']]);
  assert.deepEqual(await b.wait('match.watchers').then((m) => [m.n, m.friends]), [1, []]);
  // Birch's friend joins by Birch's code; spectators chat among themselves only.
  e.send({ t: 'spectate.join', code: b.code });
  const ev = await e.wait((m) => m.t === 'match.state' && m.matchId === id);
  assert.deepEqual([ev.view.spec.mode, ev.view.spec.persp, Object.keys(ev.view.spec.hands)], ['friend', 1, ['1']]);
  assert.deepEqual(await b.wait((m) => m.t === 'match.watchers' && m.n === 2).then((m) => m.friends), ['Elm']);
  c.send({ t: 'spectate.chat', matchId: id, text: '  nice   move ' });
  const sc = await e.wait('spectate.chat');
  assert.deepEqual([sc.from.name, sc.text], ['Cedar', 'nice move']);
  a.send({ t: 'spectate.chat', matchId: id, text: 'can I talk to you?' });
  // Emotes are public: players see them at once, spectators after the delay.
  a.send({ t: 'match.emote', matchId: id, emote: 'emote-wave' });
  const t1 = Date.now();
  await b.wait('match.emote');
  await c.wait('match.emote');
  assert.ok(Date.now() - t1 >= 250);
  // Blocks win: a friend of Ash whom Birch blocked cannot watch.
  b.blocks.add(f.code);
  b.send({ t: 'friends.watch', codes: [...b.friends], blocked: [...b.blocks] });
  await b.wait('presence.list');
  f.send({ t: 'spectate.check', code: a.code });
  assert.equal((await f.wait('error')).msg, 'You cannot watch this match.');
  // A player who chooses Nobody ends every spectator's view at once.
  drop(c, 'presence');
  b.send({ t: 'profile', name: 'Birch', privacy: { watch: 'nobody' } });
  for (const p of [c, e]) assert.match((await p.wait('spectate.end')).reason, /no longer allows spectators/);
  await c.wait((m) => m.t === 'presence' && m.code === a.code && m.watch === null);
  c.send({ t: 'spectate.join', matchId: id });
  assert.match((await c.wait('error')).msg, /does not allow spectators/);
  b.send({ t: 'profile', name: 'Birch', privacy: { watch: 'friends' } });
  await c.wait((m) => m.t === 'presence' && m.code === a.code && m.watch === id);
  c.send({ t: 'spectate.join', matchId: id });
  await c.wait((m) => m.t === 'match.state' && m.matchId === id);
  // The end reaches spectators too, after the players.
  b.send({ t: 'act', matchId: id, cmd: { t: 'surrender', id: 'sp1' } });
  await a.wait((m) => m.t === 'match.events' && m.view.over);
  const t2 = Date.now();
  const end = await c.wait((m) => m.t === 'match.events' && m.matchId === id && m.view.over);
  assert.ok(Date.now() - t2 >= 250);
  assert.equal(end.spectate, true);
  assert.ok(end.view.result && end.view.result.winners.length);
  // Players and spectators never saw what the other side wrote.
  none(a, (m) => m.t === 'spectate.chat'); none(b, (m) => m.t === 'spectate.chat'); none(e, (m) => m.t === 'spectate.chat' && m.from.name === 'Ash');
  none(c, (m) => m.t === 'match.chat');
  c.send({ t: 'spectate.check', code: a.code });
  assert.match((await c.wait('error')).msg, /not in a match you can watch/);
  for (const p of [a, b, d, e, f]) p.close();
  // Live Competitive matches are never shown.
  const g = await named('Gale', 'KW-850007');
  const h = await named('Holly', 'KW-850008');
  await friends(c, g);
  for (const p of [g, h]) p.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 1000 } });
  const [fg, fh] = await Promise.all([g.wait('match.found'), h.wait('match.found')]);
  g.send({ t: 'match.accept', id: fg.id, accept: true });
  h.send({ t: 'match.accept', id: fh.id, accept: true });
  const [sg] = await Promise.all([g.wait('match.start'), h.wait('match.start')]);
  c.send({ t: 'spectate.check', code: g.code });
  assert.match((await c.wait('error')).msg, /Competitive/);
  c.send({ t: 'spectate.join', matchId: sg.matchId });
  assert.match((await c.wait('error')).msg, /Competitive/);
  h.send({ t: 'act', matchId: sg.matchId, cmd: { t: 'surrender', id: 'sp2' } });
  await g.wait((m) => m.t === 'match.events' && m.view.over);
  for (const p of [c, g, h]) p.close();
  CFG.spectateDelay = delay;
});

test('spectator views (M.11): neutral view for strangers, one kept perspective with several friends, a friendship change ends the session', async () => {
  const delay = CFG.spectateDelay;
  CFG.spectateDelay = 0;
  const a = await named('Ivy', 'KW-851001');
  const b = await named('Juniper', 'KW-851002');
  const c = await named('Kale', 'KW-851003');
  const d = await named('Lime', 'KW-851004');
  await friends(c, a); await friends(c, b);
  a.send({ t: 'lobby.create', name: 'Open table', format: '1v1', visibility: 'public', spectators: 'anyone', rules: {}, slots: [{ kind: 'me' }, { kind: 'open' }] });
  const L = (await a.wait('lobby')).lobby;
  b.send({ t: 'lobby.join', code: L.code });
  await b.wait((m) => m.t === 'lobby' && m.lobby.slots.some((s) => s.id === b.welcome.id));
  for (const p of [a, b]) p.send({ t: 'lobby.ready', ready: true, deck: DECK, deckName: 'Starter' });
  await a.wait((m) => m.t === 'lobby' && m.lobby.canStart);
  a.send({ t: 'lobby.start' });
  const [st] = await Promise.all([a.wait('match.start'), b.wait('match.start')]);
  const id = st.matchId;
  // A stranger (no participating friend): the neutral view, every hand and deck.
  d.send({ t: 'spectate.check', lobby: L.code });
  const okd = await d.wait('spectate.ok');
  assert.deepEqual([okd.view, okd.friends], ['neutral', []]);
  d.send({ t: 'spectate.join', lobby: L.code });
  const vd = await d.wait((m) => m.t === 'match.state' && m.matchId === id);
  assert.deepEqual([vd.view.spec.mode, vd.view.spec.allowed, Object.keys(vd.view.spec.hands).sort()], ['neutral', [0, 1], ['0', '1']]);
  assert.ok(vd.view.players.every((P) => P.hand.every((x) => x === null)), 'the public part stays public');
  // Two friends playing: the check lists both; the chosen perspective is the only one sent,
  // and the public lobby route never bypasses friend view.
  c.send({ t: 'spectate.check', lobby: L.code });
  const okc = await c.wait('spectate.ok');
  assert.equal(okc.view, 'friend');
  assert.deepEqual(okc.friends.map((f) => f.name), ['Ivy', 'Juniper']);
  c.send({ t: 'spectate.join', lobby: L.code, seat: 1 });
  const vc = await c.wait((m) => m.t === 'match.state' && m.matchId === id);
  assert.deepEqual([vc.view.spec.mode, vc.view.spec.persp, Object.keys(vc.view.spec.hands)], ['friend', 1, ['1']]);
  // Asking for a seat that is not a friend's falls back to a friend, never to neutral.
  const e = await named('Moss', 'KW-851005');
  await friends(e, a);
  e.send({ t: 'spectate.join', lobby: L.code, seat: 1 });
  const ve = await e.wait((m) => m.t === 'match.state' && m.matchId === id);
  assert.deepEqual([ve.view.spec.mode, ve.view.spec.persp, Object.keys(ve.view.spec.hands)], ['friend', 0, ['0']]);
  // Juniper unfriends Kale: Kale's perspective is no longer allowed, so the session ends.
  b.friends.delete(c.code);
  b.send({ t: 'friends.watch', codes: [...b.friends], blocked: [...b.blocks] });
  await b.wait('presence.list');
  for (const p of [a, b]) p.send({ t: 'act', matchId: id, cmd: { t: 'endTurn', id: 'nv1' } });
  assert.match((await c.wait('spectate.end')).reason, /changed/);
  // Updates keep each spectator's own private part.
  const ud = await d.wait((m) => m.t === 'match.events' && m.matchId === id);
  assert.deepEqual(Object.keys(ud.view.spec.hands).sort(), ['0', '1']);
  const ue = await e.wait((m) => m.t === 'match.events' && m.matchId === id);
  assert.deepEqual(Object.keys(ue.view.spec.hands), ['0']);
  b.send({ t: 'act', matchId: id, cmd: { t: 'surrender', id: 'nv2' } });
  await a.wait((m) => m.t === 'match.events' && m.view.over);
  for (const p of [a, b, c, d, e]) p.close();
  CFG.spectateDelay = delay;
});

test('leaderboards: the server rates Competitive per format; Global, regional and Friends standings follow privacy; Player Cards; no computer positions', async () => {
  const placement = CFG.ladderPlacement;
  CFG.ladderPlacement = 1;
  const lark = await player('Lark', 'KW-860001', 'acct-lark', { region: 'europe', card: { level: 3 } });
  const moss = await player('Moss', 'KW-860002', 'acct-moss', { region: 'europe', privacy: { stats: 'friends' } });
  const oak = await player('Oak', 'KW-860003', 'acct-oak', { region: 'americas', card: { level: 4 } });
  const nettle = await player('Nettle', 'KW-860004', 'acct-nettle', { region: 'americas', privacy: { stats: 'private' } });
  const pine = await player('Pine', 'KW-860005', 'acct-pine');
  moss.send({ t: 'friends.watch', codes: ['KW-860005'], blocked: [] });
  pine.send({ t: 'friends.watch', codes: ['KW-860002'], blocked: [] });
  await moss.wait('presence.list'); await pine.wait('presence.list');
  // Two humans meet in a Competitive 1v1; the loser concedes.
  const rated1v1 = async (win, lose) => {
    for (const p of [win, lose]) p.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: false, ratings: { '1v1': 3000 } });
    const fw = await win.wait('match.found'), fl = await lose.wait('match.found');
    win.send({ t: 'match.accept', id: fw.id, accept: true });
    lose.send({ t: 'match.accept', id: fl.id, accept: true });
    const sw = await win.wait('match.start'), sl = await lose.wait('match.start');
    return {
      sw, sl,
      async finish(id) {
        lose.send({ t: 'act', matchId: sl.matchId, cmd: { t: 'surrender', id } });
        const ew = await win.wait((m) => m.t === 'match.events' && m.view.over), el = await lose.wait((m) => m.t === 'match.events' && m.view.over);
        return [ew.summary.rated, el.summary.rated];
      },
    };
  };
  let g = await rated1v1(lark, moss);
  let [rw, rl] = await g.finish('lb1');
  assert.deepEqual([rw.r, rw.delta, rw.games, rw.humanGames, rw.seasonGames, rl.r], [1024, 24, 1, 1, 1, 976]);
  assert.equal(rw.pos >= 1, true, 'a public player learns their position');
  assert.equal(rl.pos, undefined, 'Moss shares ratings with friends only, so has no public position');
  // The Player Card in the next match carries the server's rating, not the claimed 3000.
  g = await rated1v1(lark, oak);
  oak.send({ t: 'match.resume', matchId: g.sl.matchId });
  const view = (await oak.wait('match.state')).view;
  assert.deepEqual(view.players[g.sw.seat].card.rating, { '1v1': 1024 });
  assert.deepEqual(view.players[g.sl.seat].card.rating, {}, 'Oak has no rating here yet');
  [rw, rl] = await g.finish('lb2');
  assert.deepEqual([rw.r, rw.delta, rl.r, rl.delta], [1046, 22, 978, -22]);
  // Against a computer opponent: rated, but the computer never gets a record.
  nettle.send({ t: 'queue', mode: 'competitive', formats: ['1v1'], deck: DECK, aiFill: true });
  const fn = await nettle.wait('match.found');
  assert.equal(fn.ai, 1);
  nettle.send({ t: 'match.accept', id: fn.id, accept: true });
  const sn = await nettle.wait('match.start');
  nettle.send({ t: 'act', matchId: sn.matchId, cmd: { t: 'surrender', id: 'lb3' } });
  const en = await nettle.wait((m) => m.t === 'match.events' && m.view.over);
  const rn = en.summary.rated, aiName = en.view.players.find((P) => P.ai).name;
  assert.equal(rn.delta < 0 && rn.humanGames === 0 && rn.games === 1, true);

  const ours = (rows) => rows.filter((r) => /^KW-8600\d\d$/.test(r.code)).map((r) => r.name);
  // Global: public players only, in rating order; computer participants hold no position.
  lark.send({ t: 'ladder.get', format: '1v1', scope: 'global' });
  let L = await lark.wait('ladder');
  assert.deepEqual(ours(L.rows), ['Lark', 'Oak'], 'friends-only and private ratings stay off Global');
  assert.equal(L.rows.some((r) => r.name === aiName), false, 'only players hold positions');
  assert.deepEqual([L.season, L.current, L.scope, L.format], [seasonKey(), seasonKey(), 'global', '1v1']);
  assert.deepEqual([L.me.name, L.me.r, L.me.placed, L.me.pos === L.rows.findIndex((r) => r.name === 'Lark') + 1], ['Lark', 1046, true, true]);
  // Regional: Lark's region is Europe (Moss is there too, but shares ratings with friends only).
  lark.send({ t: 'ladder.get', format: '1v1', scope: 'region' });
  L = await lark.wait('ladder');
  assert.deepEqual([ours(L.rows), L.region], [['Lark'], 'europe']);
  pine.send({ t: 'ladder.get', format: '1v1', scope: 'region' });
  assert.equal((await pine.wait('ladder')).needRegion, true);
  // A private player sees where their rating would place them.
  nettle.send({ t: 'ladder.get', format: '1v1', scope: 'global' });
  L = await nettle.wait('ladder');
  assert.deepEqual([L.me.pos, L.me.hidden, L.me.would >= 1, ours(L.rows).includes('Nettle')], [null, true, true, false]);
  // Friends: Pine sees friend Moss; Lark, with no friends here, sees only themself.
  pine.send({ t: 'ladder.get', format: '1v1', scope: 'friends' });
  L = await pine.wait('ladder');
  assert.deepEqual([ours(L.rows), L.rows[0].friend, L.me], [['Moss'], true, null]);
  lark.send({ t: 'ladder.get', format: '1v1', scope: 'friends' });
  assert.deepEqual(ours((await lark.wait('ladder')).rows), ['Lark']);
  // Each format has its own standings.
  lark.send({ t: 'ladder.get', format: '2v2', scope: 'global' });
  L = await lark.wait('ladder');
  assert.deepEqual([L.me, ours(L.rows)], [null, []]);
  // Player Cards from the standings, as each player's privacy allows.
  lark.send({ t: 'ladder.card', code: 'KW-860003' });
  let pc = await lark.wait('ladder.card');
  assert.deepEqual([pc.name, pc.ratings['1v1'].r, pc.ratings['1v1'].wins, pc.card.level, pc.friend], ['Oak', 978, 0, 4, false]);
  lark.send({ t: 'ladder.card', code: 'KW-860002' });
  pc = await lark.wait('ladder.card');
  assert.deepEqual([pc.name, pc.ratings, pc.seasons], ['Moss', null, null], 'ratings shared with friends only');
  pine.send({ t: 'ladder.card', code: 'KW-860002' });
  pc = await pine.wait('ladder.card');
  assert.deepEqual([pc.ratings['1v1'].r, pc.friend], [976, true]);
  nettle.send({ t: 'ladder.card', code: 'KW-860004' });
  pc = await nettle.wait('ladder.card');
  assert.deepEqual([pc.self, pc.ratings['1v1'].humanGames, pc.ratings['1v1'].pos], [true, 0, null], 'results against computer players are told apart');
  lark.send({ t: 'ladder.card', code: 'KW-869999' });
  assert.match((await lark.wait((m) => m.t === 'error' && m.re === 'ladder.card')).msg, /no Competitive record/);
  // Placement: below the season's minimum, a player has no position yet.
  CFG.ladderPlacement = 2;
  moss.send({ t: 'ladder.get', format: '1v1', scope: 'friends' });
  L = await moss.wait('ladder');
  assert.deepEqual([L.placement, L.me.placed, L.me.pos], [2, false, null]);
  CFG.ladderPlacement = 1;
  // Blocks hide both ways.
  moss.send({ t: 'friends.watch', codes: ['KW-860005'], blocked: ['KW-860005'] }); await moss.wait('presence.list');
  pine.send({ t: 'ladder.get', format: '1v1', scope: 'friends' });
  assert.deepEqual(ours((await pine.wait('ladder')).rows), []);
  pine.send({ t: 'ladder.card', code: 'KW-860002' });
  assert.match((await pine.wait((m) => m.t === 'error' && m.re === 'ladder.card')).msg, /not available/);
  // Connecting again brings this server's records to the device.
  lark.close();
  const lark2 = await player('Lark', 'KW-860001', 'acct-lark', { region: 'europe' });
  const sync = await lark2.wait('ladder.sync');
  assert.deepEqual([sync.formats['1v1'].r, sync.formats['1v1'].games, sync.formats['1v1'].peak, '2v2' in sync.formats], [1046, 2, 1046, false]);
  for (const p of [lark2, moss, oak, nettle, pine]) p.close();
  CFG.ladderPlacement = placement;
});

test('profile.view: a visitor sees identity always, career and ratings at the owner\'s choice, and nothing once blocked (GDD 2.1)', async () => {
  const card = { level: 9, featured: 'KF-002', faction: 'Feathered', showcase: ['CR01'], rating: { '1v1': 1150 }, career: { matches: 12, wins: 7, draws: 1, awards: 3 } };
  const o = await player('Owner', 'KW-710001', 'acct-owner', { card, privacy: { card: 'public', stats: 'friends' } });
  const f = await player('Friendly', 'KW-710002');
  const s = await player('Passerby', 'KW-710003');
  o.send({ t: 'friends.watch', codes: ['KW-710002'], blocked: [] });
  f.send({ t: 'friends.watch', codes: ['KW-710001'], blocked: [] });
  await o.wait('presence.list'); await f.wait('presence.list');
  f.send({ t: 'profile.view', code: 'KW-710001' });
  const pf = await f.wait('profile.view');
  assert.equal(pf.name, 'Owner');
  assert.equal(pf.friend, true);
  assert.deepEqual(pf.career, { matches: 12, wins: 7, draws: 1, awards: 3 }, 'a friend sees career totals');
  assert.equal(pf.ratings['1v1'].r, 1150);
  assert.equal(pf.online, true, 'a friend sees presence');
  assert.equal(pf.card.level, 9);
  assert.equal(pf.card.rating, undefined, 'ratings never ride on the card');
  s.send({ t: 'profile.view', code: 'KW-710001' });
  const ps = await s.wait('profile.view');
  assert.equal(ps.friend, false);
  assert.equal(ps.career, null, 'a stranger does not see friends-only statistics');
  assert.equal(ps.ratings, null);
  assert.equal(ps.online, false, 'presence is for friends only');
  assert.equal(ps.card.featured, 'KF-002', 'public Player Card details are visible');
  assert.equal(JSON.stringify(ps).includes('acct-owner'), false, 'account ids never leave the server');
  // Blocking hides the profile both ways.
  o.send({ t: 'friends.watch', codes: ['KW-710002'], blocked: ['KW-710003'] }); await o.wait('presence.list');
  s.send({ t: 'profile.view', code: 'KW-710001' });
  assert.match((await s.wait((m) => m.t === 'error' && m.re === 'profile.view')).msg, /not available/);
  s.send({ t: 'profile.view', code: 'KW-799999' });
  assert.match((await s.wait((m) => m.t === 'error' && m.re === 'profile.view')).msg, /not online/);
  // Malformed career values never pass.
  o.send({ t: 'profile', name: 'Owner', card: { ...card, career: { matches: -4, wins: 'x', draws: 1.5, awards: 2 } }, privacy: { card: 'public', stats: 'public' } });
  await new Promise((r) => setTimeout(r, 50));
  s.send({ t: 'profile.view', code: 'KW-710001' });
  assert.match((await s.wait((m) => m.t === 'error' && m.re === 'profile.view')).msg, /not available/, 'still blocked');
  f.send({ t: 'profile.view', code: 'KW-710001' });
  assert.deepEqual((await f.wait('profile.view')).career, { matches: 0, wins: 0, draws: 0, awards: 2 });
  for (const p of [o, f, s]) p.close();
});

test('widening a search adds formats in place; a typical wait is given only with enough recent matches (GDD 6.7)', async () => {
  const a = await player('Widener', 'KW-720001');
  a.send({ t: 'queue', mode: 'competitive', formats: ['2v2'], deck: DECK, aiFill: false, ratings: { '2v2': 1000 } });
  const q1 = await a.wait('queued');
  assert.deepEqual(q1.formats, ['2v2']);
  assert.ok('estimate' in q1, 'the reply says whether a typical wait is known');
  a.send({ t: 'queue', mode: 'competitive', formats: ['2v2', 'ffa4'], deck: DECK, aiFill: false, ratings: { '2v2': 1000, ffa4: 1000 }, widen: true });
  const q2 = await a.wait((m) => m.t === 'queued' && m !== q1);
  assert.deepEqual(q2.formats, ['2v2', 'ffa4']);
  a.send({ t: 'unqueue' });
  a.close();
});

test('voice invitations: members ask party members to join; the invitee chooses everyone, friends or nobody (GDD 4.10)', async () => {
  const a = await named('Hawthorn', 'KW-730001');
  const b = await named('Ivy', 'KW-730002');
  const c = await named('Juniper', 'KW-730003');
  const d = await named('Outsider', 'KW-730004');
  await friends(a, b); await friends(a, c);
  for (const p of [b, c]) {
    a.send({ t: 'party.invite', to: p.code });
    const inv = await p.wait('party.invite');
    p.send({ t: 'party.join', party: inv.party });
    await p.wait((m) => m.t === 'party' && m.party && m.party.members.some((x) => x.name === p.welcome.name || x.code === p.code));
  }
  const P = (await a.wait((m) => m.t === 'party' && m.party && m.party.members.length === 3)).party;
  const pch = 'party:' + P.id;
  a.send({ t: 'voice.invite', channel: pch, to: b.code });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'voice.invite')).msg, /Join that voice channel first/);
  a.send({ t: 'voice.join', channel: pch });
  await a.wait((m) => m.t === 'voice.roster' && m.channel === pch);
  a.send({ t: 'voice.invite', channel: pch, to: d.code });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'voice.invite')).msg, /cannot join this voice channel/, 'only those who may use the channel');
  a.send({ t: 'voice.invite', channel: pch, to: b.code });
  const vi = await b.wait('voice.invite');
  assert.deepEqual([vi.channel, vi.kind, vi.from.name], [pch, 'party', 'Hawthorn']);
  await a.wait('voice.invite.ok');
  b.send({ t: 'voice.join', channel: pch });
  await b.wait((m) => m.t === 'voice.roster' && m.channel === pch);
  a.send({ t: 'voice.invite', channel: pch, to: b.code });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'voice.invite')).msg, /already in this voice channel/);
  // Ivy and Juniper are not friends: Juniper's default (friends) turns Ivy away; "everyone" lets her in.
  b.send({ t: 'voice.invite', channel: pch, to: c.code });
  assert.match((await b.wait((m) => m.t === 'error' && m.re === 'voice.invite')).msg, /not accepting voice invitations/);
  c.send({ t: 'profile', name: 'Juniper', privacy: { voiceInvites: 'everyone' } });
  await new Promise((r) => setTimeout(r, 50));
  b.send({ t: 'voice.invite', channel: pch, to: c.code });
  assert.equal((await c.wait('voice.invite')).from.name, 'Ivy');
  c.send({ t: 'profile', name: 'Juniper', privacy: { voiceInvites: 'nobody' } });
  await new Promise((r) => setTimeout(r, 50));
  a.send({ t: 'voice.invite', channel: pch, to: c.code });
  assert.match((await a.wait((m) => m.t === 'error' && m.re === 'voice.invite')).msg, /not accepting/, 'nobody means nobody, friends included');
  for (const p of [a, b, c, d]) p.close();
});

test('internal usage counts (GDD A.12): consented events count once, and only the token reads them', async () => {
  assert.equal((await get('/internal/analytics')).status, 404, 'no endpoint without a token configured');
  CFG.analyticsToken = 'test-token-123';
  try {
    const a = await player('Counter', 'KW-800090');
    const ev = { id: 'abcdefgh12345678-1', type: 'route.enter', at: Date.now(), data: { route: 'mailbox' } };
    a.send({ t: 'analytics', events: [ev, ev, { id: 'abcdefgh12345678-2', type: 'reward.claimed', at: Date.now() }] });
    a.send({ t: 'analytics', events: [ev] });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await get('/internal/analytics')).status, 404, 'no token: nothing to see');
    const bad = await fetch(`http://127.0.0.1:${srv.port}/internal/analytics`, { headers: { authorization: 'Bearer wrong' } });
    assert.equal(bad.status, 404);
    const res = await fetch(`http://127.0.0.1:${srv.port}/internal/analytics`, { headers: { authorization: 'Bearer test-token-123' } });
    assert.equal(res.status, 200);
    const body = await res.json();
    const day = new Date().toISOString().slice(0, 10);
    assert.equal(body.days[day]['route.enter'], 1);
    assert.equal(body.days[day]['route.enter:mailbox'], 1);
    assert.equal(body.days[day]['reward.claimed'], 1);
    assert.ok(!JSON.stringify(body).includes('Counter'));
    a.close();
  } finally { CFG.analyticsToken = ''; }
});
