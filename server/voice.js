// Voice chat (GDD 4.7 / 4.11 / 5.6 / 6.8). Audio travels directly between players' browsers
// (WebRTC); the server only decides who belongs to which channel and may speak there, and
// relays the connection set-up between members of the same channel. Nothing is recorded.
//
// Channels:
//   party:<id>          the members of a party, across menus and matches;
//   lobby:<code>        the players seated in a Custom Game lobby;
//   match:<id>          every human player of a match (never Competitive or tournament matches, which have team voice only);
//   team:<id>:<team>    teammates in a 2v2 match.
//
// Information protection: a player who is out of a match listens but does not speak in the
// match channel, and party voice pauses for a member whose match includes players outside
// the party's own team, so no one can pass on what they see to an active competitor.

const KINDS = ['party', 'lobby', 'match', 'team'];
const MIC = new Set(['off', 'muted', 'on']);

export function installVoice(X) {
  const { HANDLERS, CFG, clients, send, error, allow, matches, lobbies, clientByCode, mutual } = X;
  const channels = new Map(); // channel -> Map(client id -> { talk, listen })

  const seatOf = (M, c) => M.seats.findIndex((S) => S.kind === 'human' && S.cid === c.id);
  // Party voice carries on into a match only when every other member plays in it on the
  // same team (a party queued together); otherwise it pauses for whoever is playing.
  function partyPaused(c, P) {
    const M = X.matchOf(c);
    if (!M) return false;
    const team = M.G.s.players[seatOf(M, c)].team;
    return !P.members.every((id) => { if (id === c.id) return true; const o = clients.get(id); const i = o ? seatOf(M, o) : -1; return i >= 0 && M.G.s.players[i].team === team; });
  }
  // Who may be in a channel, and may they speak? null: not allowed (with the reason).
  function rules(c, ch) {
    const [kind, id, team] = String(ch).split(':');
    if (!KINDS.includes(kind) || !id) return { no: 'Unknown voice channel.' };
    if (kind === 'party') {
      const P = X.partyOf(c);
      if (!P || P.id !== id) return { no: 'You are not in that party.' };
      const paused = partyPaused(c, P);
      return { talk: !paused, listen: !paused, paused };
    }
    if (kind === 'lobby') {
      const L = lobbies.get(id);
      if (!L || c.lobby !== id || !L.slots.some((s) => s.kind === 'human' && s.id === c.id)) return { no: 'You are not in that lobby.' };
      return { talk: true, listen: true };
    }
    const M = matches.get(id);
    const seat = M ? seatOf(M, c) : -1;
    if (!M || seat < 0 || M.seats[seat].left) return { no: 'You are not playing in that match.' };
    const P = M.G.s.players[seat];
    if (kind === 'team') {
      if (M.format !== '2v2' || String(P.team) !== team) return { no: 'Team voice is for your own team in 2v2.' };
      return { talk: true, listen: true };
    }
    if (M.mode === 'competitive') return { no: 'Competitive matches have team voice only.' };
    if (M.mode === 'tournament') return { no: 'Tournament matches have team voice only.' };
    // Out of the match (or the match is over): listen only, until everyone has a result.
    const out = !P.alive && !M.over;
    return { talk: !out, listen: true, out };
  }
  // Players who blocked one another never see or hear each other in voice.
  const blockedBetween = (a, b) => !!(a && b && ((a.code && b.blocked.has(a.code)) || (b.code && a.blocked.has(b.code))));
  // Everyone in a channel gets its members (less anyone blocked between them) and their rights.
  function roster(ch) {
    const R = channels.get(ch);
    if (!R) return;
    const all = [...R].map(([id, r]) => {
      const o = clients.get(id);
      return { o, peer: { id, name: o ? o.profile.name : 'Player', code: o ? o.code : null, avatar: o ? o.profile.avatar : null, talk: r.talk, listen: r.listen, mic: (o && o.voice && o.voice.mic) || 'off', note: r.note || null } };
    });
    for (const id of R.keys()) {
      const me = clients.get(id);
      send(me, { t: 'voice.roster', channel: ch, peers: all.filter((x) => x.o === me || !blockedBetween(me, x.o)).map((x) => x.peer), ice: CFG.iceServers });
    }
  }
  const isParty = (ch) => ch.startsWith('party:');
  function leave(c, ch, reason = null) {
    const R = channels.get(ch);
    if (!R || !R.has(c.id)) return;
    R.delete(c.id);
    send(c, { t: 'voice.left', channel: ch, reason });
    if (!R.size) channels.delete(ch); else roster(ch);
    if (isParty(ch)) X.partyChanged(c);
  }
  // Re-check every member of the channels that match a prefix (after a match, lobby or
  // party changes): those who no longer belong leave, the others get their new rights.
  function refresh(prefix = '') {
    for (const ch of [...channels.keys()]) {
      if (prefix && !ch.startsWith(prefix)) continue;
      const R = channels.get(ch);
      let changed = false;
      for (const [id, r] of [...R]) {
        const o = clients.get(id);
        const ok = o && o.ws ? rules(o, ch) : { no: 'Disconnected.' };
        if (ok.no) { R.delete(id); if (o) { send(o, { t: 'voice.left', channel: ch, reason: ok.no }); if (isParty(ch)) X.partyChanged(o); } changed = true; continue; }
        const note = ok.paused ? 'paused' : ok.out ? 'out' : null;
        if (r.talk !== ok.talk || r.listen !== ok.listen || r.note !== note) { r.talk = ok.talk; r.listen = ok.listen; r.note = note; changed = true; }
      }
      if (!R.size) channels.delete(ch);
      else if (changed) roster(ch);
    }
  }
  const inChannel = (c, ch) => { const R = channels.get(ch); return !!(R && R.has(c.id)); };

  Object.assign(HANDLERS, {
    'voice.join'(c, m) {
      const ch = typeof m.channel === 'string' ? m.channel.slice(0, 80) : '';
      const ok = rules(c, ch);
      if (ok.no) return error(c, m.t, ok.no);
      if (!allow(c.voiceRate || (c.voiceRate = { t: 0, n: 0 }), 20, 10000)) return error(c, m.t, 'Too many voice changes: wait a moment.');
      let R = channels.get(ch);
      if (!R) { R = new Map(); channels.set(ch, R); }
      R.set(c.id, { talk: ok.talk, listen: ok.listen, note: ok.paused ? 'paused' : ok.out ? 'out' : null });
      roster(ch);
      if (isParty(ch)) X.partyChanged(c);
    },
    'voice.leave'(c, m) { if (typeof m.channel === 'string') leave(c, m.channel); },
    // Voice invitations (GDD 4.10): a member of a channel asks someone who may join it, and is
    // not in it yet, to come in. The invitee's choice decides: everyone, friends or nobody.
    'voice.invite'(c, m) {
      const ch = typeof m.channel === 'string' ? m.channel.slice(0, 80) : '';
      if (!inChannel(c, ch)) return error(c, m.t, 'Join that voice channel first.');
      const t = typeof m.to === 'string' ? clientByCode(m.to) : null;
      if (!t || !t.ws || t === c) return error(c, m.t, 'That player is not online.');
      if (blockedBetween(c, t)) return error(c, m.t, 'That player is not accepting voice invitations.');
      const ok = rules(t, ch);
      if (ok.no) return error(c, m.t, 'That player cannot join this voice channel.');
      if (inChannel(t, ch)) return error(c, m.t, 'That player is already in this voice channel.');
      const pref = (t.privacy && t.privacy.voiceInvites) || 'friends';
      if (pref === 'nobody' || (pref === 'friends' && !mutual(t, c))) return error(c, m.t, 'That player is not accepting voice invitations.');
      if (!allow(c.vinvRate || (c.vinvRate = { t: 0, n: 0 }), 6, 60000)) return error(c, m.t, 'Too many voice invitations: wait a moment.');
      send(t, { t: 'voice.invite', channel: ch, kind: ch.split(':')[0], from: { code: c.code, name: c.profile.name, avatar: c.profile.avatar } });
      send(c, { t: 'voice.invite.ok', to: t.code });
    },
    // Connection set-up (offers, answers, network candidates) between two members of a channel.
    'voice.signal'(c, m) {
      const ch = typeof m.channel === 'string' ? m.channel : '';
      if (!inChannel(c, ch)) return;
      const t = typeof m.to === 'string' ? clients.get(m.to) : null;
      if (!t || !t.ws || !inChannel(t, ch)) return;
      // A member whose party voice is paused (in a match with other players) sets up nothing.
      const R = channels.get(ch);
      if (R.get(c.id).note === 'paused' || R.get(t.id).note === 'paused') return;
      if (!allow(c.signalRate || (c.signalRate = { t: 0, n: 0 }), 400, 10000)) return;
      const d = m.data && typeof m.data === 'object' ? m.data : null;
      if (!d) return;
      const data = {};
      if (d.sdp && typeof d.sdp === 'object' && ['offer', 'answer'].includes(d.sdp.type) && typeof d.sdp.sdp === 'string' && d.sdp.sdp.length < 20000) data.sdp = { type: d.sdp.type, sdp: d.sdp.sdp };
      if (d.cand && typeof d.cand === 'object' && typeof d.cand.candidate === 'string' && d.cand.candidate.length < 1000) data.cand = { candidate: d.cand.candidate, sdpMid: typeof d.cand.sdpMid === 'string' ? d.cand.sdpMid.slice(0, 32) : null, sdpMLineIndex: Number.isInteger(d.cand.sdpMLineIndex) ? d.cand.sdpMLineIndex : null };
      if (!data.sdp && !data.cand) return;
      // No voice between players when either has blocked the other.
      if ((c.code && t.blocked.has(c.code)) || (t.code && c.blocked.has(t.code))) return;
      send(t, { t: 'voice.signal', channel: ch, from: c.id, data });
    },
    // Microphone state for the indicators others see (off, muted or on).
    'voice.state'(c, m) {
      if (!MIC.has(m.mic)) return;
      if (!allow(c.micRate || (c.micRate = { t: 0, n: 0 }), 30, 10000)) return;
      c.voice = { mic: m.mic };
      for (const [ch, R] of channels) if (R.has(c.id)) for (const id of R.keys()) { const o = clients.get(id); if (id !== c.id && !blockedBetween(c, o)) send(o, { t: 'voice.state', channel: ch, id: c.id, mic: m.mic }); }
      X.partyChanged(c);
    },
  });

  return {
    refresh,
    channels,
    has: inChannel,
    // Is this member's party voice (and party chat) paused by the match they are playing?
    paused(c) { const P = X.partyOf(c); return !!P && partyPaused(c, P); },
    // Blocks changed: everyone in this player's channels gets a fresh roster.
    touch(c) { for (const [ch, R] of channels) if (R.has(c.id)) roster(ch); },
    // A connection that closes leaves every channel.
    closed(c) { for (const [ch, R] of [...channels]) if (R.has(c.id)) leave(c, ch, null); c.voice = null; },
  };
}
