// Spectating (GDD 5.7 / 6.4 / A.9). Friends watch a match in progress from the Friends list,
// and a Custom Game can be watched from Browse Games or by its code when its host allows it.
//
// What a spectator gets (GDD M.11): the public view plus the hands and deck compositions their
// view allows (shared/spectator.js): a friend's only when a friend is playing (friend view, one
// perspective kept for the session), every player's when none is (neutral view). Never deck
// order or random state. A few seconds behind the players (CFG.spectateDelay), read only. Spectators cannot act,
// ping or emote, are never in match or team voice, and chat among themselves, never with
// the players. Players see how many people are watching, and which of their friends.
//
// Who may watch:
//   - never a live Competitive match (GDD 5.7: kept off until a dedicated system exists);
//   - never when a player in the match chose "Nobody" for spectators (Settings → Privacy);
//   - Custom Games follow the lobby's choice: off, the players' friends, or anyone; so do
//     tournament matches, with the tournament's choice;
//   - other matches: friends of a player who allows it (favourites only, if they chose that);
//   - blocks always win, in either direction.
import { viewFor, redactEvents } from '../shared/engine.js';
import * as SV from '../shared/spectator.js';

export const SPECTATORS = ['off', 'friends', 'anyone'];

export function installSpectating(X) {
  const { HANDLERS, CFG, clients, send, error, allow, str, mutual, matches, clientByCode } = X;
  const humans = (M) => M.seats.filter((S) => S.kind === 'human');
  const live = (S) => (S && S.cid ? clients.get(S.cid) || null : null);
  // A player's current choice (it can change during the match), else the one they started with.
  const pref = (S) => { const o = live(S); return ((o && o.privacy) || S.privacy || {}).watch || 'friends'; };
  // Spectator messages go out after the delay, in the order they were made.
  const later = (fn) => { const t = setTimeout(fn, CFG.spectateDelay); if (t.unref) t.unref(); };

  // May anyone watch this match at all?
  function closedReason(M) {
    if (!M || M.over) return 'That match is no longer running.';
    if (M.mode === 'competitive') return 'Live Competitive matches cannot be watched.';
    if (M.spect === 'off') return 'Spectators are off for this match.';
    if (humans(M).some((S) => pref(S) === 'nobody')) return 'A player in this match does not allow spectators.';
    return null;
  }
  // May this player watch it? null when they may, otherwise the reason.
  function canWatch(c, M) {
    const no = closedReason(M);
    if (no) return no;
    if (M.seats.some((S) => S.kind === 'human' && S.cid === c.id)) return 'You are playing in this match.';
    if (X.matchOf(c)) return 'Finish your own match first.';
    for (const S of humans(M)) {
      const o = live(S);
      if ((S.code && c.blocked.has(S.code)) || (o && c.code && o.blocked.has(c.code))) return 'You cannot watch this match.';
    }
    if (M.spect !== 'anyone') {
      const friend = !!c.code && humans(M).some((S) => {
        const o = live(S);
        if (!o || !mutual(c, o)) return false;
        const p = pref(S);
        return p === 'friends' || (p === 'favorites' && o.favs.has(c.code));
      });
      if (!friend) return 'Only friends of its players can watch this match.';
    }
    if (!M.watchers.has(c.id) && M.watchers.size >= CFG.maxWatchers) return 'This match already has as many spectators as it allows.';
    return null;
  }
  // The public view now: the same for every spectator. Player Cards show only what their
  // owners share with everyone.
  function publicView(M) { return X.scrubView(M.seats, -1, viewFor(M.G.s, 0, true)); }
  // The seats this spectator's friends hold, and what they may see (M.11).
  // A seat stays its holder's while they are disconnected or replaced by the computer, so a
  // friend's perspective survives both; only a change in the friendship itself ends it.
  const holder = (S) => live(S) || (S.code ? clientByCode(S.code) : null);
  const friendSeats = (c, M) => M.seats.map((S, i) => (S.code && mutual(c, holder(S)) ? i : -1)).filter((i) => i >= 0);
  const decide = (c, M, want = null, keep = null) => SV.decideMode({ seats: M.G.s.players.map((P, i) => i), friendSeats: friendSeats(c, M), want, keep });
  // The view one spectator receives: the shared public view and their own private part.
  function viewFor1(M, pub, w) { return { ...pub, spec: SV.specBlock(M.G.s, w.dec) }; }
  function snapshot(M) { return { view: publicView(M), step: M.rec.cmds.length }; }
  const info = (M) => ({ matchId: M.id, mode: M.mode, format: M.format, lobby: M.lobbyInfo ? M.lobbyInfo.code : null, name: M.lobbyInfo ? M.lobbyInfo.name : M.tourney ? `${M.tourney.name} · ${M.tourney.roundName}` : null, players: M.seats.map((S) => ({ name: S.name, ai: S.kind === 'ai' })), delay: CFG.spectateDelay });

  // Players hear how many are watching, and which of their own friends.
  function counted(M) {
    const W = [...M.watchers.keys()].map((id) => clients.get(id)).filter(Boolean);
    for (const S of humans(M)) {
      const o = live(S);
      if (o) send(o, { t: 'match.watchers', matchId: M.id, n: W.length, friends: W.filter((w) => mutual(o, w)).map((w) => w.profile.name).slice(0, 8) });
    }
  }
  function join(c, M, want = null) {
    const no = canWatch(c, M);
    if (no) return no;
    // The perspective chosen on entry is kept for the session, reconnects included.
    const keep = c.spectKeep && c.spectKeep.matchId === M.id ? c.spectKeep.persp : null;
    const dec = decide(c, M, Number.isInteger(want) ? want : null, keep);
    c.spectKeep = { matchId: M.id, persp: dec.persp };
    for (const N of matches.values()) if (N !== M && N.watchers && N.watchers.has(c.id)) leave(c, N); // one match at a time
    const first = !M.watchers.has(c.id);
    const seq = M.pubSeq;
    const w = { seq, since: Date.now(), dec };
    M.watchers.set(c.id, w);
    c.watching = M.id;
    const snap = snapshot(M);
    const msg = { t: 'match.state', matchId: M.id, view: viewFor1(M, snap.view, w), step: snap.step, deadline: null, spectate: true };
    later(() => { const w = M.watchers && M.watchers.get(c.id); if (w && w.seq === seq) send(c, msg); });
    send(c, { t: 'spectate.joined', ...info(M), watchers: M.watchers.size, view: dec.mode, persp: dec.persp });
    if (first) counted(M);
    return null;
  }
  function leave(c, M, reason = null) {
    if (!M.watchers || !M.watchers.delete(c.id)) return;
    if (c.watching === M.id) c.watching = null;
    if (reason) send(c, { t: 'spectate.end', matchId: M.id, reason });
    if (!M.over) counted(M);
  }
  // Everyone stops watching (a player chose Nobody, or the match closed early).
  function endAll(M, reason) {
    if (!M.watchers) return;
    for (const id of [...M.watchers.keys()]) { const o = clients.get(id); if (o) leave(o, M, reason); else M.watchers.delete(id); }
  }
  const watched = (c, id) => { const M = typeof id === 'string' ? matches.get(id) : null; return M && M.watchers && M.watchers.has(c.id) ? M : null; };
  // A match found from a friend's code, a lobby code or its id.
  function resolve(c, m) {
    if (typeof m.matchId === 'string') return matches.get(m.matchId) || null;
    if (typeof m.code === 'string') {
      const o = clientByCode(m.code.trim().toUpperCase());
      return o && mutual(c, o) ? X.matchOf(o) : null;
    }
    if (typeof m.lobby === 'string') {
      const code = m.lobby.trim().toUpperCase();
      return [...matches.values()].find((M) => !M.over && M.lobbyInfo && M.lobbyInfo.code === code) || null;
    }
    return null;
  }

  Object.assign(HANDLERS, {
    // May I watch? (Friends list, Browse Games, Join by Code.) Nothing is joined yet.
    'spectate.check'(c, m) {
      if (!allow(c.spectRate || (c.spectRate = { t: 0, n: 0 }), 20, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const M = resolve(c, m);
      if (!M) return error(c, m.t, 'That player is not in a match you can watch.');
      const no = canWatch(c, M);
      if (no) return error(c, m.t, no);
      const dec = decide(c, M, Number.isInteger(m.seat) ? m.seat : null);
      const names = M.seats.map((S) => S.name);
      send(c, { t: 'spectate.ok', ...info(M), watchers: M.watchers.size, view: dec.mode, persp: dec.persp, friends: dec.friends.map((i) => ({ seat: i, name: names[i] })) });
    },
    'spectate.join'(c, m) {
      if (!allow(c.spectRate || (c.spectRate = { t: 0, n: 0 }), 20, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const M = resolve(c, m);
      if (!M) return error(c, m.t, 'That match is no longer running.');
      // From a friend's code, that friend is the perspective unless another friend was chosen.
      let want = Number.isInteger(m.seat) ? m.seat : null;
      if (want == null && typeof m.code === 'string') { const o = clientByCode(m.code.trim().toUpperCase()); if (o) { const i = M.seats.findIndex((S) => S.kind === 'human' && S.cid === o.id); if (i >= 0) want = i; } }
      const no = join(c, M, want);
      if (no) error(c, m.t, no);
    },
    'spectate.leave'(c, m) { const M = watched(c, m.matchId); if (M) leave(c, M); },
    // Spectators talk among themselves; players never receive it. Nothing is stored.
    'spectate.chat'(c, m) {
      const M = watched(c, m.matchId);
      if (!M) return;
      const text = str(typeof m.text === 'string' ? m.text.replace(/\s+/g, ' ') : '', 200);
      if (!text) return;
      if (!allow(c.chatRate || (c.chatRate = { t: 0, n: 0 }), 6, 10000)) return send(c, { t: 'match.chat.fail', matchId: M.id, msg: 'You are sending messages too quickly.' });
      const msg = { t: 'spectate.chat', matchId: M.id, from: { id: c.id, name: c.profile.name, code: c.code }, text, at: Date.now() };
      for (const id of M.watchers.keys()) {
        if (id === c.id) continue;
        const o = clients.get(id);
        if (!o || (c.code && o.blocked.has(c.code)) || (o.code && c.blocked.has(o.code))) continue;
        send(o, msg);
      }
    },
  });

  return {
    canWatch,
    // A new match: who may watch it (Custom Games pass the lobby's choice).
    begin(M, spect) {
      M.spect = M.mode === 'competitive' ? 'off' : SPECTATORS.includes(spect) ? spect : 'friends';
      M.watchers = new Map(); // client id -> { seq: the last flush their first view includes, since }
      M.pubSeq = 0;
    },
    // After each flush: the public events reach spectators after the delay.
    flushed(M, evs) {
      const seq = ++M.pubSeq;
      if (!M.watchers.size) return;
      const snap = snapshot(M);
      const events = redactEvents(evs, 0, true);
      // Each spectator's private part is computed now, from the state the players see now,
      // and revalidated: a friend perspective that is no longer a friend, or a view that
      // would change kind, ends the session instead of quietly granting more (M.11).
      const out = [];
      for (const [id, w] of M.watchers) {
        const c = clients.get(id);
        if (!c) continue;
        const now = decide(c, M, null, w.dec.persp);
        if (!SV.stillValid(w.dec, now)) { out.push([c, null]); continue; }
        w.dec = now;
        out.push([c, { t: 'match.events', matchId: M.id, events, view: viewFor1(M, snap.view, w), step: snap.step, deadline: null, spectate: true }]);
      }
      later(() => {
        for (const [c, msg] of out) {
          const w = M.watchers && M.watchers.get(c.id);
          if (!w) continue;
          if (!msg) { leave(c, M, 'Who you can watch in this match changed. Open it again from Friends or Spectate.'); continue; }
          if (w.seq < seq) send(c, msg);
        }
      });
    },
    // Emotes are public: spectators see them too, as late as everything else.
    emote(M, msg) { if (M.watchers.size) later(() => { for (const id of M.watchers.keys()) send(clients.get(id), msg); }); },
    // The match was closed before its end, or a finished one is let go.
    ended(M, reason = null) {
      if (!M.watchers || !M.watchers.size) return;
      if (reason) later(() => endAll(M, reason));
      else for (const id of [...M.watchers.keys()]) { const o = clients.get(id); if (o && o.watching === M.id) o.watching = null; M.watchers.delete(id); }
    },
    // A player back in their match hears how many are watching.
    resumed(c, M) { if (M.watchers.size) counted(M); },
    // A player's privacy changed: Nobody ends every spectator's view of their match at once,
    // and every player's friends learn whether the match can still be watched.
    privacyChanged(c) {
      const M = X.matchOf(c);
      if (!M) return;
      if (M.watchers.size && closedReason(M)) endAll(M, 'A player in this match no longer allows spectators.');
      X.announcePlayers(M);
    },
    // The match friends may watch, for presence (each viewer is checked again on joining).
    watchable(c) { const M = X.matchOf(c); return M && !closedReason(M) ? M.id : null; },
    // Custom Games in progress that this player may watch (Browse Games).
    liveGames(c) {
      return [...matches.values()].filter((M) => M.lobbyInfo && !M.over && (M.lobbyInfo.visibility === 'public' || (M.lobbyInfo.visibility === 'friends' && X.friendOfHost(M.lobbyInfo, c))) && !canWatch(c, M))
        .map((M) => ({ ...info(M), watchers: M.watchers.size, round: M.G.s.round }));
    },
    // A Custom Game code whose match is under way.
    byLobby(code) { return [...matches.values()].find((M) => !M.over && M.lobbyInfo && M.lobbyInfo.code === code) || null; },
    closed(c) { for (const M of matches.values()) if (M.watchers && M.watchers.has(c.id)) leave(c, M); },
    leave,
  };
}
