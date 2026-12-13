// Tournaments (GDD 6.3 "Official and community tournaments"; A.9 Competitive > Tournaments).
//
// Official tournaments follow a weekly schedule this server keeps (OFFICIAL, in UTC); players
// create community tournaments. Each one has its rules (format, a rules preset or Advanced
// Rules, deck restrictions, turn timers), a start time, registration with a deck that is
// locked in for the event (it can be changed until the start), check-in, single-elimination
// rounds, match assignments, results taken from the matches this server runs, standings,
// spectator eligibility and a history.
//
// Rounds. A 1v1 entrant is a player and a 2v2 entrant a team of two friends; they meet in
// pairs. Free-for-All plays pods of four: the engine never starts a match with three
// participants, so every pod is full. Seeds follow the server's Competitive rating in the
// tournament's format. Byes go to the highest seeds, and each round brings the field down to
// the next power of two (pairs), or to 4, 8, 16 ... players (pods, whose top places advance),
// until the final. Rounds are drawn as the previous one ends, highest seeds against lowest.
//
// Integrity. Every match is between human players and is run here; results come from the
// server's match, never from a client. A called match must be joined within the join window
// (CFG.tourneyJoinMs): an entrant that has not joined by then forfeits, and a Free-for-All pod
// still plays if more players are present than advance (the absent seats concede at once).
// A void match, or a draw that leaves the advancing places undecided, is replayed, at most
// twice; after that the higher seeds advance. A match lost to a server restart is played
// again without counting as a replay.
import * as C from '../shared/constants.js';
import { cleanLobbyRules, lobbyLines, isStandard, presetOf } from '../shared/variants.js';
import { SPECTATORS } from './spectate.js';

export const T_SIZES = [4, 8, 16, 32, 64];
export const T_CHECKIN = [10, 15, 30, 60]; // minutes before the start that check-in opens
export const T_VISIBILITY = ['public', 'friends', 'code'];
export const T_MIN = { '1v1': 2, '2v2': 2, ffa4: 4 };
export const T_TEAM = { '1v1': 1, '2v2': 2, ffa4: 1 };
const REPLAYS = 2;
const KEEP_DONE = 40;                        // finished tournaments kept for the history
const KEEP_CANCELLED = 24 * 3600 * 1000;      // cancelled ones are shown this long
const HOST_MAX = 3;                          // community tournaments one player may have scheduled
const AHEAD = 30 * 24 * 3600 * 1000;          // community tournaments start within 30 days
const OFFICIAL_LEAD = 2 * 3600 * 1000;        // a new official tournament leaves this long to register
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// The official schedule: hour in UTC, days 0 = Sunday ... 6 = Saturday.
export const OFFICIAL = [
  { key: 'duel', name: 'Knotwood Daily Duel', format: '1v1', size: 32, hour: 19, days: [0, 1, 2, 3, 4, 5, 6], text: 'A one-versus-one bracket every evening under the standard rules.' },
  { key: 'pairs', name: 'Pairs of the Grove', format: '2v2', size: 16, hour: 18, days: [6], text: 'A Saturday bracket for teams of two friends under the standard rules.' },
  { key: 'melee', name: 'Four Arms Melee', format: 'ffa4', size: 32, hour: 18, days: [0], text: 'A Sunday Free-for-All bracket under the standard rules: the top places of every pod advance.' },
];

// One round of pairs: `ids` are the entrants still in, best seed first. Byes go to the top
// seeds so that the next round has a power-of-two field; the rest meet best against worst.
export function pairRound(ids) {
  const f = ids.length;
  if (f < 2) return { byes: [...ids], groups: [] };
  const next = 2 ** (Math.ceil(Math.log2(f)) - 1);
  const games = f - next;
  const byes = ids.slice(0, f - 2 * games);
  const play = ids.slice(f - 2 * games);
  const groups = [];
  for (let i = 0; i < games; i++) groups.push({ ids: [play[i], play[play.length - 1 - i]], adv: 1 });
  return { byes, groups };
}
// One round of Free-for-All pods of four. Four players play the final; otherwise the field is
// brought down to 4, 8, 16 ... using as many pods as possible, each knocking out one to three
// players (most often two: the top two advance). Seeds are spread over the pods (snake order);
// pods holding the higher seeds are the ones that keep an extra player when the numbers are
// uneven. The highest seeds take the byes.
export function podRound(ids) {
  const f = ids.length;
  if (f < 4) return { byes: [...ids], groups: [] };
  if (f === 4) return { byes: [], groups: [{ ids: [...ids], adv: 1 }] };
  const next = 4 * 2 ** (Math.ceil(Math.log2(f / 4)) - 1);
  const out = f - next;
  const p = Math.min(Math.floor(f / 4), out);
  const byes = ids.slice(0, f - 4 * p);
  const play = ids.slice(f - 4 * p);
  const pods = Array.from({ length: p }, () => []);
  play.forEach((x, i) => { const row = Math.floor(i / p), k = i % p; pods[row % 2 ? p - 1 - k : k].push(x); });
  const base = Math.floor(out / p), extra = out % p;
  return { byes, groups: pods.map((g, i) => ({ ids: g, adv: 4 - base - (i >= p - extra ? 1 : 0) })) };
}
export function roundName(format, field, n) {
  if (format === 'ffa4') return field === 4 ? 'Final' : `Round ${n}`;
  return field === 2 ? 'Final' : field <= 4 ? 'Semifinals' : field <= 8 ? 'Quarterfinals' : `Round ${n}`;
}

export function installTournaments(X) {
  const { HANDLERS, CFG, clients, clientByCode, send, error, allow, str, mutual, deliver, log } = X;
  const clock = () => (X.now ? X.now() : Date.now());
  const tourneys = new Map(); // id -> tournament
  let timer = null;
  let running = false;

  // ---- lookups --------------------------------------------------------------------------
  const ent = (T, id) => T.entrants.find((e) => e.id === id) || null;
  const entOf = (T, code) => (code ? T.entrants.find((e) => e.members.some((m) => m.code === code)) || null : null);
  const memberOf = (e, code) => e.members.find((m) => m.code === code) || null;
  const label = (e) => (e ? e.members.map((m) => m.name).join(' & ') : '—');
  const checkinAt = (T) => T.start - T.checkin * 60000;
  const curRound = (T) => T.rounds[T.rounds.length - 1] || null;
  const groupOf = (T, eid) => { const R = curRound(T); return R ? R.groups.find((g) => g.ids.includes(eid)) || null : null; };
  const bySeed = (T) => (a, b) => (ent(T, a).seed || 1e9) - (ent(T, b).seed || 1e9);
  const complete = (e) => e.members.every((m) => m.accepted && m.deck);
  const hosting = (T, c) => !!(T.host && c.code && T.host.code === c.code);
  function phase(T, now = clock()) {
    if (T.cancelled) return 'cancelled';
    if (T.ended) return 'done';
    if (T.startedAt) return 'running';
    return now >= checkinAt(T) ? 'checkin' : 'open';
  }
  const blockedWith = (c, code) => {
    if (!c || !code) return false;
    const o = clientByCode(code);
    return c.blocked.has(code) || !!(o && c.code && o.blocked.has(c.code));
  };
  // Who may see a tournament: official and public ones, everyone; friends-only ones, the
  // host's friends; code-only ones, whoever has its code. Its host and entrants always.
  function visible(T, c) {
    if (T.kind === 'official') return true;
    if (c.code && (hosting(T, c) || entOf(T, c.code))) return true;
    if (blockedWith(c, T.host && T.host.code)) return false;
    if (T.visibility === 'public') return true;
    if (T.visibility === 'friends') return hostFriend(T, c);
    return !!(c.tourneysSeen && c.tourneysSeen.has(T.id));
  }
  // The host's friends: mutual friends, or (while the host is away) whoever lists the host.
  function hostFriend(T, c) {
    if (!c.code || !T.host || !c.watch.has(T.host.code)) return false;
    const h = clientByCode(T.host.code);
    return !h || mutual(c, h);
  }
  const rate = (c, format) => (X.queueRating ? X.queueRating(c, 'competitive', format, 1000) : 1000);
  const rulesView = (T) => {
    const std = isStandard(T.rules.custom, T.rules.restrict);
    const p = presetOf(T.rules.custom, T.rules.restrict);
    return { standard: std && T.rules.timers === 'standard', preset: std ? 'Standard' : p ? p.name : null, lines: lobbyLines(T.rules, T.format), timers: T.rules.timers };
  };

  // ---- messages ---------------------------------------------------------------------------
  // Quick notices reach players who are online; those that matter later are kept for them.
  // They go out after the current step, so a match's own result always arrives first.
  const later = (fn) => setImmediate(fn);
  const say = (code, T, text, kind = 'info') => later(() => send(clientByCode(code), { t: 'tourney.notice', id: T.id, name: T.name, text, kind }));
  const keep = (code, T, text, kind = 'info') => later(() => deliver(code, { t: 'tourney.notice', id: T.id, name: T.name, text, kind }));
  const tell = (T, e, text, kind = 'info', kept = false) => { for (const m of e.members) (kept ? keep : say)(m.code, T, text, kind); };
  // Viewers of a tournament see it change; its entrants get their own status.
  function changed(T) {
    if (T.dirty) return;
    T.dirty = true;
    setImmediate(() => {
      T.dirty = false;
      const codes = new Set(T.entrants.flatMap((e) => e.members.map((m) => m.code)));
      for (const c of clients.values()) {
        if (!c.ws) continue;
        if (c.tourneyView === T.id && visible(T, c)) send(c, { t: 'tourney', ...detail(T, c) });
        if (c.code && codes.has(c.code)) sendMine(c);
      }
      save();
    });
  }
  function sendMine(c) { send(c, { t: 'tourney.mine', list: mine(c) }); }
  // A player's own tournaments that are not over: what each needs from them now.
  function mine(c) {
    if (!c.code) return [];
    const now = clock();
    const out = [];
    for (const T of tourneys.values()) {
      if (T.cancelled || T.ended) continue;
      const e = entOf(T, c.code);
      if (e) out.push({ id: T.id, name: T.name, kind: T.kind, format: T.format, start: T.start, checkinAt: checkinAt(T), phase: phase(T, now), ...statusOf(T, e, c.code, now) });
    }
    return out.sort((a, b) => a.start - b.start);
  }
  function statusOf(T, e, code, now = clock()) {
    const m = memberOf(e, code);
    const g = T.startedAt && e.out == null ? groupOf(T, e.id) : null;
    const R = curRound(T);
    const others = e.members.filter((x) => x.code !== code);
    return {
      entrant: e.id, accepted: !!m.accepted, deck: m.deckName || null, checked: !!m.checked,
      team: others.length ? { name: others[0].name, code: others[0].code, accepted: !!others[0].accepted, checked: !!others[0].checked, captain: e.members[0].code === code } : null,
      seed: e.seed || null, out: e.out != null, champion: T.champion === e.id, dropped: !!e.dropped,
      call: g && g.state === 'call' ? callView(T, R, g, code, now) : null,
      playing: g && g.state === 'playing' ? g.matchId : null,
      waiting: !!(T.startedAt && !T.ended && e.out == null && (!g || g.state === 'done' || g.state === 'wait')),
      bye: !!(R && R.byes.includes(e.id) && !(g && g.state !== 'done')),
    };
  }
  function callView(T, R, g, code, now = clock()) {
    const e = entOf(T, code);
    return {
      id: T.id, name: T.name, format: T.format, round: R.n, roundName: R.name, group: g.id, adv: g.adv, ms: Math.max(0, g.deadline - now),
      joined: g.joined.includes(code), ready: g.joined.length, need: g.ids.reduce((n, id) => n + ent(T, id).members.length, 0),
      opponents: g.ids.filter((id) => id !== (e && e.id)).map((id) => label(ent(T, id))),
    };
  }

  // ---- views ------------------------------------------------------------------------------
  function row(T, c, now = clock()) {
    const e = entOf(T, c.code);
    const champ = T.champion ? ent(T, T.champion) : null;
    return {
      id: T.id, kind: T.kind, name: T.name, format: T.format, size: T.size, count: T.entrants.length, start: T.start, checkinAt: checkinAt(T),
      phase: phase(T, now), host: T.host ? T.host.name : null, visibility: T.kind === 'official' ? 'public' : T.visibility, rules: rulesView(T),
      round: curRound(T) ? curRound(T).name : null, champion: champ ? label(champ) : null, ended: T.ended || null, cancelled: T.cancelled || null,
      hosting: hosting(T, c), mine: e ? statusOf(T, e, c.code, now) : null,
    };
  }
  function detail(T, c) {
    const now = clock();
    const S = T.startedAt ? standings(T) : [];
    const place = new Map(S.map((s) => [s.id, s]));
    const watchable = (id) => { const M = id ? X.matches.get(id) : null; return !!(M && X.canWatch && !X.canWatch(c, M)); };
    return {
      ...row(T, c, now), text: T.text, spectators: T.spectators, cfg: { custom: T.rules.custom, restrict: T.rules.restrict, first: 'random', timers: T.rules.timers }, minimum: T_MIN[T.format], team: T_TEAM[T.format], joinSeconds: Math.round(CFG.tourneyJoinMs / 1000),
      hostCode: T.host ? T.host.code : null, note: T.note || null, now,
      entrants: T.entrants.map((e) => ({
        id: e.id, seed: e.seed || null, name: label(e), wins: e.wins || 0, losses: e.losses || 0, byes: e.byes || 0, out: e.out ?? null, dropped: !!e.dropped, noShow: !!e.noShow,
        rank: place.has(e.id) ? place.get(e.id).rank : null, tied: place.has(e.id) ? place.get(e.id).tied : 0, complete: complete(e),
        members: e.members.map((m) => ({ name: m.name, code: m.code, avatar: m.avatar || null, accepted: !!m.accepted, checked: !!m.checked, deck: !!m.deck })),
      })),
      rounds: T.rounds.map((R) => ({
        n: R.n, name: R.name, field: R.field, byes: R.byes, at: R.at,
        groups: R.groups.map((g) => ({ id: g.id, ids: g.ids, adv: g.adv, state: g.state, ms: g.state === 'call' ? Math.max(0, g.deadline - now) : null, order: g.order, how: g.how, replays: g.replays, matchId: g.state === 'playing' ? g.matchId : null, watch: g.state === 'playing' && watchable(g.matchId), ready: g.state === 'call' ? g.joined.length : null })),
      })),
      standings: S,
    };
  }
  // Standings: the champion, then everyone else by the round they went out in (later is
  // better) and their place in that match. Players knocked out together share a place.
  function standings(T) {
    const key = (e) => [T.champion === e.id ? 0 : 1, e.out == null ? -1e9 : -e.out, e.place || 99];
    const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
    const rows = [...T.entrants].sort((a, b) => cmp(a, b) || (a.seed || 1e9) - (b.seed || 1e9));
    const out = [];
    rows.forEach((e, i) => {
      const prev = out[i - 1];
      const rank = prev && cmp(rows[i - 1], e) === 0 ? prev.rank : i + 1;
      out.push({ id: e.id, rank, alive: e.out == null && T.champion !== e.id && !T.ended });
    });
    for (const s of out) s.tied = out.filter((x) => x.rank === s.rank).length;
    return out;
  }

  // ---- the tournament's course ----------------------------------------------------------------
  function begin(T, now) {
    const ready = T.entrants.filter((e) => complete(e) && e.members.every((m) => m.checked));
    for (const e of T.entrants) {
      if (ready.includes(e)) continue;
      tell(T, e, complete(e) ? `${T.name} has started. You were not in it: everyone in an entry must check in before the start.` : `${T.name} has started. Your team was not in it: both teammates must register a deck and check in.`, 'warn', true);
    }
    T.entrants = ready;
    if (ready.length < T_MIN[T.format]) {
      cancel(T, `${T.name} was cancelled: fewer than ${T_MIN[T.format]} ${T_TEAM[T.format] > 1 ? 'teams' : 'players'} checked in.`, now);
      return;
    }
    // Seeds: the server's Competitive rating in this format (a team's average), then who
    // registered first.
    for (const e of ready) e.rating = Math.round(e.members.reduce((t, m) => t + (m.rating || 1000), 0) / e.members.length);
    ready.sort((a, b) => b.rating - a.rating || a.at - b.at);
    ready.forEach((e, i) => { Object.assign(e, { seed: i + 1, out: null, place: null, wins: 0, losses: 0, byes: 0 }); });
    T.startedAt = now;
    log(`[server] tournament ${T.id} (${T.name}) started with ${ready.length} entr${ready.length === 1 ? 'y' : 'ies'}`);
    nextRound(T, now);
  }
  function nextRound(T, now) {
    const alive = T.entrants.filter((e) => e.out == null).sort((a, b) => a.seed - b.seed);
    if (alive.length <= 1 || (T.format === 'ffa4' && alive.length < 4)) return finish(T, alive, now);
    const plan = T.format === 'ffa4' ? podRound(alive.map((e) => e.id)) : pairRound(alive.map((e) => e.id));
    const n = T.rounds.length + 1;
    const R = {
      n, name: roundName(T.format, alive.length, n), field: alive.length, byes: plan.byes, at: now + (n === 1 ? 0 : CFG.tourneyBreakMs),
      groups: plan.groups.map((g, i) => ({ id: `${n}.${i + 1}`, ids: g.ids, adv: g.adv, state: 'wait', deadline: null, joined: [], matchId: null, order: null, how: null, replays: 0 })),
    };
    T.rounds.push(R);
    for (const id of plan.byes) { const e = ent(T, id); e.byes++; tell(T, e, `You have a bye in ${R.name} of ${T.name}: you go straight through to the next round.`); }
    if (R.at <= now) setImmediate(() => callRound(T, R));
    changed(T);
  }
  function callRound(T, R) {
    if (T.ended || T.cancelled || curRound(T) !== R) return;
    const now = clock();
    for (const g of R.groups) if (g.state === 'wait') call(T, R, g, now);
  }
  // A match is called: its players have the join window to come.
  function call(T, R, g, now = clock()) {
    g.joined = [];
    g.matchId = null;
    // Entrants who dropped out are not called; if no more are left than advance, they go through.
    const live = g.ids.filter((id) => !ent(T, id).dropped).sort(bySeed(T));
    if (live.length <= g.adv) return settle(T, R, g, [...live, ...g.ids.filter((id) => !live.includes(id)).sort(bySeed(T))], live.length, 'walkover');
    g.state = 'call';
    g.deadline = now + CFG.tourneyJoinMs;
    for (const id of live) for (const m of ent(T, id).members) send(clientByCode(m.code), { t: 'tourney.call', ...callView(T, R, g, m.code, now) });
    changed(T);
  }
  // Everyone still in has come (or dropped out): play now.
  function maybeStart(T, R, g) {
    if (g.state !== 'call' || !g.ids.every((id) => ent(T, id).dropped || allJoined(T, g, id))) return false;
    if (g.ids.some((id) => ent(T, id).dropped)) expire(T, R, g); else startGroup(T, R, g);
    return true;
  }
  const allJoined = (T, g, id) => { const e = ent(T, id); return !e.dropped && e.members.every((m) => g.joined.includes(m.code)); };
  // The join window closed: who came plays; who did not forfeits.
  function expire(T, R, g) {
    if (g.state !== 'call') return;
    const present = g.ids.filter((id) => allJoined(T, g, id)).sort(bySeed(T));
    const absent = g.ids.filter((id) => !present.includes(id)).sort(bySeed(T));
    for (const id of absent) { const e = ent(T, id); if (!e.dropped) { e.noShow = true; tell(T, e, `You did not join your ${R.name} match of ${T.name} in time, so you forfeited it.`, 'warn', true); } }
    if (present.length === g.ids.length || (T.format === 'ffa4' && present.length > g.adv)) return startGroup(T, R, g, absent);
    settle(T, R, g, [...present, ...absent], Math.min(g.adv, present.length), 'walkover');
  }
  function seatOf(m, absent) {
    const c = absent ? null : clientByCode(m.code);
    if (c) return X.humanSeat(c, m.deck, m.deckName, null);
    return { kind: 'human', cid: null, acct: m.acct || null, name: m.name, avatar: m.avatar || null, title: null, banner: null, frame: null, card: null, privacy: {}, code: m.code, deck: m.deck, deckName: m.deckName, rating: null };
  }
  function startGroup(T, R, g, absent = []) {
    const ents = g.ids.map((id) => ent(T, id));
    // 2v2 teams sit on their team's two arms (seats 0 and 2, 1 and 3); pods sit in random order.
    let order;
    if (T.format === '2v2') order = [[ents[0], 0], [ents[1], 0], [ents[0], 1], [ents[1], 1]];
    else {
      const sh = [...ents];
      for (let i = sh.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [sh[i], sh[j]] = [sh[j], sh[i]]; }
      order = sh.map((e) => [e, 0]);
    }
    for (const [e, k] of order) { const o = absent.includes(e.id) ? null : clientByCode(e.members[k].code); if (o && o.ws) X.clearElsewhere(o, `${T.name}: your match is starting.`); }
    const seats = order.map(([e, k]) => seatOf(e.members[k], absent.includes(e.id)));
    const rules = {};
    if (!isStandard(T.rules.custom, T.rules.restrict)) { rules.custom = T.rules.custom; rules.restrict = T.rules.restrict; }
    g.state = 'playing';
    g.deadline = null;
    const M = X.startMatch({
      mode: 'tournament', format: T.format, eligible: true, seats, rules, timers: T.rules.timers, spectators: T.spectators,
      tourney: { id: T.id, name: T.name, kind: T.kind, round: R.n, roundName: R.name, group: g.id, adv: g.adv, seats: order.map(([e]) => e.id) },
    });
    g.matchId = M.id;
    order.forEach(([e], i) => { if (absent.includes(e.id)) X.concede(M, i); });
    changed(T);
  }
  // A tournament match ended (called by the server before it sends anyone their result).
  function matchOver(M) {
    const L = M.tourney;
    const T = L && tourneys.get(L.id);
    const R = T && T.rounds.find((r) => r.n === L.round);
    const g = R && R.groups.find((x) => x.id === L.group);
    if (!g || g.matchId !== M.id || g.state !== 'playing') return;
    const res = M.G.s.result || {};
    if (res.noContest) return replay(T, R, g, 'Your match ended as a technical no-contest, so it is played again.');
    // Places: the winners; then players still in, as the engine ranks them (Lanes, then BP);
    // then players who went out, the later the better. Players who went out in the same step
    // are level, and level entrants are split by seed.
    const P = M.G.s.players;
    const won = new Set(res.winners || []);
    const outAt = M.outAt || {};
    const seatKey = (i) => (won.has(i) ? [0, P[i].place || 0] : P[i].alive ? [1, P[i].place || 0] : [2, -(outAt[i] || 0)]);
    const less = (x, y) => x[0] - y[0] || x[1] - y[1];
    const keyOf = (id) => L.seats.map((x, i) => (x === id ? seatKey(i) : null)).filter(Boolean).sort(less)[0];
    const order = [...g.ids].sort((a, b) => less(keyOf(a), keyOf(b)) || bySeed(T)(a, b));
    if (res.draw) {
      const tied = new Set((res.drawWith || []).map((i) => L.seats[i]));
      if (order.slice(0, g.adv).some((id) => tied.has(id)) && order.slice(g.adv).some((id) => tied.has(id))) return replay(T, R, g, 'Your match was drawn with the advancing places undecided, so it is played again.');
    }
    settle(T, R, g, order, g.adv, 'match');
  }
  function replay(T, R, g, why) {
    g.replays++;
    g.matchId = null;
    if (g.replays > REPLAYS) {
      const order = [...g.ids].sort(bySeed(T));
      for (const id of g.ids) tell(T, ent(T, id), `Your ${R.name} match could not be decided after ${REPLAYS} replays, so the higher seed${g.adv > 1 ? 's go' : ' goes'} through, as the tournament rules say.`, 'warn', true);
      return settle(T, R, g, order, g.adv, 'seed');
    }
    for (const id of g.ids) tell(T, ent(T, id), why, 'warn');
    g.state = 'wait';
    setImmediate(() => { if (g.state === 'wait' && curRound(T) === R && !T.ended) call(T, R, g); });
    changed(T);
  }
  // A match closed before it ended (the server stopping): it is called again, at no cost.
  function closedEarly(M) {
    const L = M.tourney;
    const T = L && tourneys.get(L.id);
    const R = T && T.rounds.find((r) => r.n === L.round);
    const g = R && R.groups.find((x) => x.id === L.group);
    if (!g || g.matchId !== M.id || g.state !== 'playing') return;
    g.state = 'wait';
    g.matchId = null;
    if (running) setImmediate(() => { if (g.state === 'wait' && curRound(T) === R && !T.ended) call(T, R, g); });
    save();
  }
  function settle(T, R, g, order, nAdv, how) {
    g.state = 'done';
    g.order = order;
    g.how = how;
    g.deadline = null;
    const next = R.field <= (T.format === 'ffa4' ? 4 : 2);
    order.forEach((id, i) => {
      const e = ent(T, id);
      if (i < nAdv && !e.dropped) {
        e.wins++;
        if (!next) tell(T, e, `You go through to the next round of ${T.name}.`, 'good');
      } else {
        e.losses++;
        e.out = R.n;
        e.place = i + 1;
        if (!next) tell(T, e, `You are out of ${T.name}. Thank you for playing.`, 'info');
      }
    });
    if (R.groups.every((x) => x.state === 'done')) nextRound(T, clock());
    else changed(T);
  }
  function finish(T, alive, now) {
    T.ended = now;
    if (alive.length === 1) T.champion = alive[0].id;
    else if (alive.length > 1) {
      // A Free-for-All final that no-shows left short: the players still in are placed by
      // their last match, then by seed.
      const ranked = [...alive].sort((a, b) => (a.place || 9) - (b.place || 9) || a.seed - b.seed);
      T.champion = ranked[0].id;
      ranked.slice(1).forEach((e, i) => { e.out = T.rounds.length + 1; e.place = i + 2; });
      T.note = 'No-shows left the final short of four players, so those still in were placed by their last match and their seeds.';
    }
    const S = standings(T);
    for (const s of S) {
      const e = ent(T, s.id);
      for (const m of e.members) {
        later(() => deliver(m.code, { t: 'tourney.result', id: T.id, name: T.name, kind: T.kind, format: T.format, place: s.rank, tied: s.tied, of: T.entrants.length, champion: T.champion === e.id, final: e.out === curRound(T).n || T.champion === e.id, wins: e.wins, losses: e.losses, at: now, start: T.start }));
      }
    }
    const champ = ent(T, T.champion);
    log(`[server] tournament ${T.id} (${T.name}) over: ${champ ? label(champ) + ' won' : 'no champion'}`);
    changed(T);
  }
  function cancel(T, text, now = clock()) {
    T.cancelled = now;
    for (const e of T.entrants) tell(T, e, text, 'warn', true);
    log(`[server] tournament ${T.id} cancelled`);
    changed(T);
  }

  // ---- the official schedule ----------------------------------------------------------------
  function ensureOfficial(now) {
    if (!CFG.officialTournaments) return;
    for (const S of OFFICIAL) {
      if ([...tourneys.values()].some((T) => T.series === S.key && !T.startedAt && !T.cancelled)) continue;
      const day = new Date(now);
      for (let d = 0; d < 8; d++) {
        const at = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + d, S.hour);
        const id = `o-${S.key}-${new Date(at).toISOString().slice(0, 10)}`;
        if (!S.days.includes(new Date(at).getUTCDay()) || at < now + OFFICIAL_LEAD || tourneys.has(id)) continue;
        tourneys.set(id, {
          id, kind: 'official', series: S.key, name: S.name, text: S.text, format: S.format, size: S.size, start: at, checkin: 30,
          visibility: 'public', spectators: 'anyone', rules: cleanLobbyRules({}), host: null, entrants: [], rounds: [], seq: 0, created: now,
        });
        changed(tourneys.get(id));
        break;
      }
    }
  }

  function tick() {
    timer = null;
    if (!running) return;
    const now = clock();
    try {
      ensureOfficial(now);
      for (const T of tourneys.values()) {
        if (T.cancelled || T.ended) continue;
        if (!T.startedAt) {
          if (!T.checkinSaid && now >= checkinAt(T)) {
            T.checkinSaid = true;
            for (const e of T.entrants) tell(T, e, `Check-in is open for ${T.name}: check in before it starts.`, 'good');
            changed(T);
          }
          if (now >= T.start) begin(T, now);
          continue;
        }
        const R = curRound(T);
        if (!R) continue;
        if (R.at <= now && R.groups.some((g) => g.state === 'wait')) callRound(T, R);
        for (const g of R.groups) if (g.state === 'call' && now >= g.deadline) expire(T, R, g);
      }
      prune(now);
    } catch (e) { console.error('[server] tournaments', e); }
    timer = setTimeout(tick, CFG.tourneyTick);
    if (timer.unref) timer.unref();
  }
  function prune(now) {
    for (const T of [...tourneys.values()]) if (T.cancelled && now - T.cancelled > KEEP_CANCELLED) tourneys.delete(T.id);
    const done = [...tourneys.values()].filter((T) => T.ended).sort((a, b) => b.ended - a.ended);
    for (const T of done.slice(KEEP_DONE)) tourneys.delete(T.id);
  }

  // ---- persistence ----------------------------------------------------------------------------
  const SKIP = new Set(['dirty']);
  function snapshot() { return { v: 1, list: [...tourneys.values()].map((T) => JSON.parse(JSON.stringify(T, (k, v) => (SKIP.has(k) ? undefined : v)))) }; }
  function save() { if (X.data) X.data.later('tournaments', snapshot); }
  function load(json) {
    if (!json || json.v !== 1 || !Array.isArray(json.list)) return 0;
    let n = 0;
    for (const T of json.list) {
      if (!T || typeof T.id !== 'string' || tourneys.has(T.id) || !C.FORMATS[T.format] || !Array.isArray(T.entrants) || !Array.isArray(T.rounds)) continue;
      // Matches do not survive a restart: those under way, or being called, are called again.
      const R = T.rounds[T.rounds.length - 1];
      if (R && !T.ended && !T.cancelled) for (const g of R.groups) if (g.state === 'playing' || g.state === 'call') { g.state = 'wait'; g.matchId = null; g.joined = []; R.at = Math.min(R.at, clock()); }
      tourneys.set(T.id, T);
      n++;
    }
    return n;
  }

  // ---- requests -------------------------------------------------------------------------------
  const needCode = (c, re) => { if (c.code) return true; error(c, re, 'Tournaments need a valid friend code on this server.'); return false; };
  function find(c, id, re) {
    const T = typeof id === 'string' ? tourneys.get(id.trim()) || tourneys.get(id.trim().toUpperCase()) : null;
    if (!T || (!visible(T, c) && !(T.visibility === 'code' && !blockedWith(c, T.host && T.host.code)))) { error(c, re, 'No tournament with that code is open to you.'); return null; }
    return T;
  }
  const busy = (c) => allow(c.tourneyRate || (c.tourneyRate = { t: 0, n: 0 }), 40, 10000);
  const newCode = () => { let id; do { id = 'T' + Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join(''); } while (tourneys.has(id)); return id; };

  Object.assign(HANDLERS, {
    'tourney.list'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const now = clock();
      const list = [...tourneys.values()].filter((T) => visible(T, c)).map((T) => row(T, c, now));
      send(c, { t: 'tourneys', list, now, social: !!c.code, mine: mine(c), lead: Math.ceil(CFG.tourneyLeadMs / 60000), hosting: list.filter((x) => x.hosting && !x.ended && !x.cancelled).length, hostMax: HOST_MAX });
    },
    // A tournament's page; with watch, it keeps arriving as it changes (one at a time).
    'tourney.get'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const T = find(c, m.id, m.t);
      if (!T) return;
      (c.tourneysSeen || (c.tourneysSeen = new Set())).add(T.id);
      if (m.watch) c.tourneyView = T.id;
      send(c, { t: 'tourney', ...detail(T, c) });
    },
    'tourney.unwatch'(c) { c.tourneyView = null; },
    'tourney.create'(c, m) {
      if (!needCode(c, m.t)) return;
      if (!allow(c.tourneyMade || (c.tourneyMade = { t: 0, n: 0 }), 5, 60000)) return error(c, m.t, 'You are creating tournaments too quickly.');
      const fmt = C.FORMATS[m.format];
      if (!fmt) return error(c, m.t, 'Unknown format.');
      const now = clock();
      const start = Math.round(+m.start);
      if (!Number.isFinite(start) || start < now + CFG.tourneyLeadMs) return error(c, m.t, `Choose a start at least ${Math.round(CFG.tourneyLeadMs / 60000)} minutes from now.`);
      if (start > now + AHEAD) return error(c, m.t, 'Choose a start within the next 30 days.');
      const hosted = [...tourneys.values()].filter((T) => !T.ended && !T.cancelled && T.host && T.host.code === c.code).length;
      if (hosted >= HOST_MAX) return error(c, m.t, `You already host ${HOST_MAX} tournaments that have not finished.`);
      const T = {
        id: newCode(), kind: 'community', name: str(m.name, 40) || `${c.profile.name}’s tournament`, text: str(typeof m.text === 'string' ? m.text.replace(/\s+/g, ' ') : '', 240),
        format: m.format, size: T_SIZES.includes(+m.size) ? +m.size : 16, start, checkin: T_CHECKIN.includes(+m.checkin) ? +m.checkin : 15,
        visibility: T_VISIBILITY.includes(m.visibility) ? m.visibility : 'public', spectators: SPECTATORS.includes(m.spectators) ? m.spectators : 'anyone',
        rules: { ...cleanLobbyRules(m.rules), first: 'random' }, host: { code: c.code, name: c.profile.name }, entrants: [], rounds: [], seq: 0, created: now,
      };
      // Tournaments keep their turn timers: an untimed match could hold up every round.
      if (T.rules.timers === 'off') T.rules.timers = 'relaxed';
      tourneys.set(T.id, T);
      (c.tourneysSeen || (c.tourneysSeen = new Set())).add(T.id);
      log(`[server] tournament ${T.id} (${T.name}) created by ${c.profile.name}`);
      send(c, { t: 'tourney.created', id: T.id });
      changed(T);
    },
    'tourney.cancel'(c, m) {
      const T = find(c, m.id, m.t);
      if (!T) return;
      if (!hosting(T, c)) return error(c, m.t, 'Only its host can cancel this tournament.');
      if (T.startedAt || T.cancelled || T.ended) return error(c, m.t, 'This tournament can no longer be cancelled.');
      cancel(T, `${T.name} was cancelled by its host.`);
      send(c, { t: 'tourney.cancelled', id: T.id });
    },
    // Register (or change the registered deck). 2v2: the captain names a friend as teammate,
    // who then registers a deck of their own to accept.
    'tourney.register'(c, m) {
      if (!needCode(c, m.t)) return;
      const T = find(c, m.id, m.t);
      if (!T) return;
      const now = clock();
      if (T.startedAt || T.cancelled || T.ended || now >= T.start) return error(c, m.t, 'Registration for this tournament has closed.');
      if (blockedWith(c, T.host && T.host.code)) return error(c, m.t, 'You cannot register for this tournament.');
      const deck = X.deckFrom(m.deck, T.rules.restrict);
      if (!deck.ok) return error(c, m.t, deck.msg);
      const mine0 = entOf(T, c.code);
      const me = { code: c.code, acct: c.accountId || null, name: c.profile.name, avatar: c.profile.avatar || null, deck: deck.list, deckName: str(m.deckName, 40) || 'Deck', accepted: true, rating: rate(c, T.format) };
      if (mine0) {
        const mm = memberOf(mine0, c.code);
        const joining = !mm.accepted;
        Object.assign(mm, me, { checked: mm.checked });
        if (joining) for (const o of mine0.members) if (o.code !== c.code) keep(o.code, T, `${c.profile.name} accepted: your team is registered for ${T.name}.`, 'good');
        send(c, { t: 'tourney.registered', id: T.id, joined: joining });
        return changed(T);
      }
      if (T.entrants.length >= T.size) return error(c, m.t, 'This tournament is full.');
      const e = { id: 'e' + ++T.seq, at: now, members: [{ ...me, checked: false }] };
      if (T_TEAM[T.format] > 1) {
        const pc = typeof m.partner === 'string' ? m.partner.trim().toUpperCase() : '';
        if (!pc) return error(c, m.t, 'Choose a teammate: 2v2 tournaments are played by teams of two friends.');
        const p = clientByCode(pc);
        if (pc === c.code || !c.watch.has(pc) || (p && !mutual(c, p))) return error(c, m.t, 'Your teammate must be one of your friends.');
        if (entOf(T, pc)) return error(c, m.t, `${p ? p.profile.name : 'That player'} is already registered for this tournament.`);
        if (p && blockedWith(p, T.host && T.host.code)) return error(c, m.t, `${p.profile.name} cannot register for this tournament.`);
        const pname = p ? p.profile.name : str(m.partnerName, 20) || 'Teammate';
        e.members.push({ code: pc, acct: null, name: pname, avatar: p ? p.profile.avatar || null : null, deck: null, deckName: null, accepted: false, checked: false, rating: 1000 });
        deliver(pc, { t: 'tourney.team', id: T.id, name: T.name, from: c.profile.name, fromCode: c.code, format: T.format, start: T.start });
      }
      T.entrants.push(e);
      send(c, { t: 'tourney.registered', id: T.id });
      changed(T);
    },
    // Before the start: leave (a team leaves together). Once it runs: drop out.
    'tourney.withdraw'(c, m) {
      const T = find(c, m.id, m.t);
      if (!T) return;
      const e = entOf(T, c.code);
      if (!e) return error(c, m.t, 'You are not registered for this tournament.');
      if (T.cancelled || T.ended) return error(c, m.t, 'This tournament is over.');
      if (!T.startedAt) {
        T.entrants = T.entrants.filter((x) => x !== e);
        for (const o of e.members) if (o.code !== c.code) keep(o.code, T, o.accepted ? `${c.profile.name} withdrew, so your team left ${T.name}.` : `${c.profile.name} withdrew your team from ${T.name}.`, 'warn');
        send(c, { t: 'tourney.withdrawn', id: T.id });
        return changed(T);
      }
      if (e.out != null || e.dropped) return error(c, m.t, 'You are already out of this tournament.');
      const g = groupOf(T, e.id);
      if (g && g.state === 'playing') return error(c, m.t, 'Your match is under way: concede it in the match to leave the tournament.');
      e.dropped = true;
      for (const o of e.members) if (o.code !== c.code) keep(o.code, T, `${c.profile.name} dropped your team out of ${T.name}.`, 'warn');
      const R = curRound(T);
      if (g && g.state === 'call') maybeStart(T, R, g);
      else if (!g || g.state === 'done') { e.out = R.n; e.place = 99; }
      send(c, { t: 'tourney.withdrawn', id: T.id });
      changed(T);
    },
    'tourney.checkin'(c, m) {
      const T = find(c, m.id, m.t);
      if (!T) return;
      const e = entOf(T, c.code);
      if (!e) return error(c, m.t, 'You are not registered for this tournament.');
      if (T.startedAt || T.cancelled || T.ended) return error(c, m.t, 'Check-in for this tournament has closed.');
      if (clock() < checkinAt(T)) return error(c, m.t, `Check-in opens ${T.checkin} minutes before the start.`);
      const mm = memberOf(e, c.code);
      if (!mm.accepted || !mm.deck) return error(c, m.t, 'Register your deck first.');
      mm.checked = true;
      mm.rating = rate(c, T.format);
      send(c, { t: 'tourney.checked', id: T.id });
      changed(T);
    },
    // Come to a called match; it starts when everyone in it has come.
    'tourney.join'(c, m) {
      const T = find(c, m.id, m.t);
      if (!T) return;
      const e = entOf(T, c.code);
      const g = e && e.out == null && !e.dropped ? groupOf(T, e.id) : null;
      if (!g || g.state !== 'call') return error(c, m.t, 'You have no tournament match waiting.');
      if (X.matchOf(c)) return error(c, m.t, 'Finish your current match first.');
      X.clearElsewhere(c, `${T.name}: your match is about to start.`);
      if (!g.joined.includes(c.code)) g.joined.push(c.code);
      const R = curRound(T);
      if (maybeStart(T, R, g)) return;
      for (const id of g.ids) for (const mm of ent(T, id).members) send(clientByCode(mm.code), { t: 'tourney.call', ...callView(T, R, g, mm.code) });
      changed(T);
    },
  });

  return {
    hello(c) { if (c.code && mine(c).length) sendMine(c); },
    matchOver, closedEarly,
    // What a tournament match meant for one seat, for its result screen.
    outcome(M, seat) {
      const L = M.tourney;
      const T = L && tourneys.get(L.id);
      if (!T) return null;
      const e = ent(T, L.seats[seat]);
      const R = T.rounds.find((r) => r.n === L.round);
      const g = R && R.groups.find((x) => x.id === L.group);
      const out = { id: T.id, name: T.name, kind: T.kind, round: L.round, roundName: L.roundName };
      if (!e || !g) return null;
      if (g.matchId !== M.id) return { ...out, replay: true }; // played again (void, or drawn)
      if (g.state !== 'done') {
        // Out of a pod before its end: out of the tournament once fewer places are left than players.
        const P = M.G.s.players;
        const alive = new Set(L.seats.filter((x, i) => P[i].alive));
        return { ...out, pending: true, advanced: !alive.has(e.id) && alive.size >= g.adv ? false : null };
      }
      const S = T.ended ? standings(T).find((s) => s.id === e.id) : null;
      return { ...out, advanced: e.out == null || e.out > L.round, champion: T.champion === e.id, over: !!T.ended, place: S ? S.rank : null, tied: S ? S.tied : 0, of: T.entrants.length, how: g.how };
    },
    start() { if (running) return; running = true; ensureOfficial(clock()); tick(); },
    stop() { running = false; clearTimeout(timer); timer = null; },
    load, save: snapshot,
    // Tests and tools.
    get: (id) => tourneys.get(id) || null,
    standings,
    _reset() { tourneys.clear(); },
  };
}
