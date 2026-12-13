// Persistent parties (GDD 5.5 / 6.8). A party is a social group that stays together across
// menus and matches: members browse, build, listen and queue on their own, and the party
// can also queue as one team or go into a Custom Game together. Membership alone never
// starts a search or a match: the leader proposes, every member answers a ready check with
// a deck of their own, and only then does the party enter the queue.
//
// Text chat is relayed and never stored. Blocks are honoured silently: a blocked player
// cannot join, and messages from someone a member blocked are not delivered to them.

export const PARTY_MAX = 4;
const PRIVACY = ['friends', 'invite', 'closed'];
const CHECK_SECONDS = 45;

export function installParties(X) {
  const { HANDLERS, CFG, clients, clientByCode, send, error, allow, str, rid, publicProfile, mutual, reachable, announce, log } = X;
  const parties = new Map(); // party id -> { id, leader, members: [client id], privacy, invited: Map(code -> at), check, queued, created }

  const partyOf = (c) => (c && c.party ? parties.get(c.party) || null : null);
  const nameOf = (id) => { const o = clients.get(id); return o ? o.profile.name : 'A player'; };
  const here = (id) => { const o = clients.get(id); return !!(o && o.ws); };
  const blockedBetween = (a, b) => !!(a && b && ((a.code && b.blocked.has(a.code)) || (b.code && a.blocked.has(b.code))));

  function memberView(P, id) {
    const o = clients.get(id);
    if (!o) return { id, name: 'Player', away: true, leader: P.leader === id };
    const online = !!o.ws;
    return {
      id, code: o.code, name: o.profile.name, avatar: o.profile.avatar, title: o.profile.title, frame: o.profile.frame,
      leader: P.leader === id, away: !online, activity: online && o.status !== 'invisible' ? o.activity : null, voice: X.voiceIn && X.voiceIn(o, 'party:' + P.id) ? { mic: (o.voice && o.voice.mic) || 'off' } : null,
    };
  }
  function view(P) {
    return {
      id: P.id, leader: P.leader, privacy: P.privacy, max: PARTY_MAX,
      members: P.members.map((id) => memberView(P, id)),
      check: P.check ? { id: P.check.id, mode: P.check.mode, format: P.check.format, by: P.check.by, ready: [...P.check.ready.keys()], ms: Math.max(0, P.check.until - Date.now()) } : null,
      queued: P.queued ? { mode: P.queued.mode, format: P.queued.format, since: P.queued.since } : null,
    };
  }
  function broadcast(P) {
    const msg = { t: 'party', party: view(P) };
    for (const id of P.members) send(clients.get(id), msg);
  }
  function notice(P, text, kind = null) {
    for (const id of P.members) send(clients.get(id), kind ? { t: 'party.notice', text, kind } : { t: 'party.notice', text });
  }
  // Friends see a member's party (size and whether friends may join) with their presence.
  function announceAll(P) { for (const id of P.members) { const o = clients.get(id); if (o) announce(o); } }

  function create(c, privacy) {
    const P = { id: 'y-' + rid(6), leader: c.id, members: [c.id], privacy: PRIVACY.includes(privacy) ? privacy : 'friends', invited: new Map(), check: null, queued: null, created: Date.now() };
    parties.set(P.id, P);
    c.party = P.id;
    log(`[server] party ${P.id} formed by ${c.profile.name}`);
    return P;
  }
  // Any change of membership ends a ready check and takes the party out of the queue.
  function settle(P, why) {
    if (P.check) endCheck(P, why);
    if (P.queued) X.unqueueParty(P, why);
  }
  function remove(P, id, why, { kicked = false } = {}) {
    const i = P.members.indexOf(id);
    if (i < 0) return;
    settle(P, why);
    P.members.splice(i, 1);
    const o = clients.get(id);
    if (o && o.party === P.id) {
      o.party = null;
      send(o, { t: 'party', party: null, reason: kicked ? 'The leader removed you from the party.' : null });
      announce(o);
    }
    X.voiceRefresh('party:' + P.id);
    if (!P.members.length) { parties.delete(P.id); return; }
    if (P.leader === id) succeed(P);
    notice(P, why);
    broadcast(P);
    announceAll(P);
  }
  // The member who joined earliest and is here leads next (GDD 5.5).
  function succeed(P) {
    const next = P.members.find((m) => m !== P.leader && here(m)) || P.members.find((m) => m !== P.leader);
    if (!next) return false;
    P.leader = next;
    P.awayLead = null;
    return true;
  }
  function join(c, P) {
    const cur = partyOf(c);
    if (cur && cur !== P) remove(cur, c.id, `${c.profile.name} left the party.`);
    settle(P, `${c.profile.name} joined, so the party’s search stopped.`);
    if (c.code) P.invited.delete(c.code);
    P.members.push(c.id);
    c.party = P.id;
    notice(P, `${c.profile.name} joined the party.`);
    broadcast(P);
    announceAll(P);
    X.voiceRefresh('party:' + P.id);
  }

  // --- the ready check before queueing together ---------------------------------
  function endCheck(P, why) {
    if (!P.check) return;
    clearTimeout(P.check.timer);
    const id = P.check.id;
    P.check = null;
    for (const m of P.members) send(clients.get(m), { t: 'party.check.end', id, reason: why });
  }
  // Which formats a party of this size can queue for together: alone, anything; a pair, 2v2
  // as one team. Larger parties and Free-for-All would put friends on opposing sides, which
  // invites collusion (GDD 6.8), so they play Custom Games together instead.
  function queueable(size, format) {
    if (size <= 1) return null;
    if (size === 2 && format === '2v2') return null;
    if (size > 2) return 'A party of three or four plays together in a Custom Game.';
    return format === 'ffa4' ? 'Parties cannot queue for Free-for-All, where friends would face each other. Choose 2v2 to play as a team.' : 'A party of two queues for 2v2 as one team.';
  }

  Object.assign(HANDLERS, {
    'party.get'(c) { const P = partyOf(c); send(c, { t: 'party', party: P ? view(P) : null }); },
    'party.create'(c, m) {
      if (partyOf(c)) return error(c, m.t, 'You are already in a party.');
      const P = create(c, m.privacy);
      broadcast(P);
      announce(c);
    },
    'party.invite'(c, m) {
      if (!c.code) return error(c, m.t, 'Party invitations need a valid friend code on this server.');
      if (!allow(c.partyRate || (c.partyRate = { t: 0, n: 0 }), 12, 30000)) return error(c, m.t, 'You are sending invitations too quickly.');
      const t = typeof m.to === 'string' ? clientByCode(m.to) : null;
      if (!t || !t.ws || !mutual(c, t) || t.status === 'invisible') return error(c, m.t, 'That friend is not online.');
      if (!reachable(t, c, 'invites')) return error(c, m.t, 'That friend is not accepting invitations right now.');
      let P = partyOf(c);
      if (P && P.members.includes(t.id)) return error(c, m.t, 'They are already in your party.');
      if (P && P.privacy === 'closed') return error(c, m.t, 'Your party is closed. Open it to invite players.');
      if (P && P.members.length >= PARTY_MAX) return error(c, m.t, 'The party is full.');
      if (!P) { P = create(c, m.privacy); broadcast(P); announce(c); }
      P.invited.set(t.code, Date.now());
      send(t, { t: 'party.invite', from: publicProfile(c), party: P.id, size: P.members.length, leader: nameOf(P.leader) });
      send(c, { t: 'party.invite.ok', to: t.code });
    },
    'party.join'(c, m) {
      const P = typeof m.party === 'string' ? parties.get(m.party) : null;
      if (!P) return error(c, m.t, 'That party has broken up.');
      if (P.members.includes(c.id)) return send(c, { t: 'party', party: view(P) });
      const leader = clients.get(P.leader);
      const invited = !!(c.code && P.invited.has(c.code));
      if (P.privacy === 'closed') return error(c, m.t, 'This party is closed.');
      if (!invited && !(P.privacy === 'friends' && leader && mutual(leader, c))) return error(c, m.t, P.privacy === 'friends' ? 'This party is for the leader’s friends.' : 'This party is invite-only.');
      // A block anywhere in the party is never revealed: the join simply fails.
      if (P.members.some((id) => blockedBetween(clients.get(id), c))) return error(c, m.t, 'You cannot join this party.');
      if (P.members.length >= PARTY_MAX) return error(c, m.t, 'The party is full.');
      join(c, P);
    },
    'party.decline'(c, m) {
      const P = typeof m.party === 'string' ? parties.get(m.party) : null;
      if (P && c.code) P.invited.delete(c.code); // declines are never announced
    },
    'party.leave'(c) {
      const P = partyOf(c);
      if (P) remove(P, c.id, `${c.profile.name} left the party.`);
    },
    'party.kick'(c, m) {
      const P = partyOf(c);
      if (!P || P.leader !== c.id) return error(c, m.t, 'Only the party leader can do that.');
      if (m.id === c.id || !P.members.includes(m.id)) return;
      remove(P, m.id, `${nameOf(m.id)} was removed from the party.`, { kicked: true });
    },
    'party.lead'(c, m) {
      const P = partyOf(c);
      if (!P || P.leader !== c.id) return error(c, m.t, 'Only the party leader can do that.');
      if (!P.members.includes(m.id) || !here(m.id)) return error(c, m.t, 'Choose a member who is here.');
      P.leader = m.id;
      settle(P, 'The party has a new leader, so its search stopped.');
      notice(P, `${nameOf(m.id)} now leads the party.`);
      broadcast(P);
    },
    'party.privacy'(c, m) {
      const P = partyOf(c);
      if (!P || P.leader !== c.id) return error(c, m.t, 'Only the party leader can do that.');
      if (!PRIVACY.includes(m.privacy)) return;
      P.privacy = m.privacy;
      if (P.privacy === 'closed') P.invited.clear();
      broadcast(P);
      announceAll(P);
    },
    'party.chat'(c, m) {
      const P = partyOf(c);
      if (!P) return error(c, m.t, 'You are not in a party.');
      const text = str(typeof m.text === 'string' ? m.text.replace(/\s+/g, ' ') : '', 300);
      if (!text) return;
      if (!allow(c.partyChatRate || (c.partyChatRate = { t: 0, n: 0 }), 8, 10000)) return error(c, m.t, 'You are sending messages too quickly.');
      // Like party voice, party chat pauses for a member playing a match with people outside
      // the party's own team, so nobody can pass on what they see (GDD 5.7).
      if (X.partyPaused(c)) return error(c, m.t, 'Party chat pauses while you play a match with players outside your party.');
      const msg = { t: 'party.chat', from: c.id, name: c.profile.name, text, at: Date.now() };
      for (const id of P.members) {
        if (id === c.id) continue;
        const o = clients.get(id);
        if (o && !(c.code && o.blocked.has(c.code)) && !X.partyPaused(o)) send(o, msg);
      }
    },

    // The leader proposes a search; every member answers with a deck (GDD 5.5: consent).
    'party.queue'(c, m) {
      const P = partyOf(c);
      if (!P || P.leader !== c.id) return error(c, m.t, 'Only the party leader can start a search for the party.');
      if (!['quick', 'competitive'].includes(m.mode)) return error(c, m.t, 'Unknown queue.');
      const why = queueable(P.members.length, m.format);
      if (why) return error(c, m.t, why);
      const away = P.members.filter((id) => !here(id));
      if (away.length) return error(c, m.t, `${nameOf(away[0])} is not connected.`);
      const busy = P.members.find((id) => { const o = clients.get(id); return X.inMatch(o) || (o && o.found); });
      if (busy) return error(c, m.t, `${nameOf(busy)} is in a match or answering a Match Found.`);
      const mine = X.deckFrom(m.deck);
      if (!mine.ok) return error(c, m.t, mine.msg);
      settle(P, null);
      const check = { id: 'k-' + rid(5), mode: m.mode, format: m.format, by: c.profile.name, aiFill: m.aiFill !== false, ready: new Map(), until: Date.now() + CHECK_SECONDS * 1000 };
      check.ready.set(c.id, { deck: mine.list, deckName: str(m.deckName, 40) || 'Deck', rating: X.queueRating(c, m.mode, m.format, ratingOf(m, m.format)) });
      check.timer = setTimeout(() => { if (P.check === check) { const late = P.members.filter((id) => !check.ready.has(id)).map(nameOf); endCheck(P, `${late.join(' and ') || 'A member'} did not answer in time, so the party did not queue.`); broadcast(P); } }, CHECK_SECONDS * 1000);
      if (check.timer.unref) check.timer.unref();
      P.check = check;
      for (const id of P.members) if (id !== c.id) send(clients.get(id), { t: 'party.check', id: check.id, mode: check.mode, format: check.format, by: check.by, seconds: CHECK_SECONDS });
      broadcast(P);
    },
    'party.ready'(c, m) {
      const P = partyOf(c);
      const K = P && P.check;
      if (!K || K.id !== m.id) return error(c, m.t, 'That ready check has ended.');
      if (!m.yes) { endCheck(P, `${c.profile.name} is not ready, so the party did not queue.`); broadcast(P); return; }
      const d = X.deckFrom(m.deck);
      if (!d.ok) return error(c, m.t, d.msg);
      K.ready.set(c.id, { deck: d.list, deckName: str(m.deckName, 40) || 'Deck', rating: X.queueRating(c, K.mode, K.format, ratingOf(m, K.format)) });
      if (P.members.every((id) => K.ready.has(id))) {
        clearTimeout(K.timer);
        P.check = null;
        for (const id of P.members) send(clients.get(id), { t: 'party.check.end', id: K.id, reason: null, queued: true });
        X.queueParty(P, K);
      }
      broadcast(P);
    },
    'party.unqueue'(c) {
      const P = partyOf(c);
      if (!P) return;
      if (P.check) { endCheck(P, `${c.profile.name} cancelled the ready check.`); broadcast(P); return; }
      if (P.queued) X.unqueueParty(P, `${c.profile.name} cancelled the party’s search.`);
    },
    // The leader's Custom Game lobby: every other member is invited to it and decides for
    // themselves (an invitation from the party needs no password and no friendship).
    'party.bring'(c, m) {
      const P = partyOf(c);
      if (!P || P.leader !== c.id) return error(c, m.t, 'Only the party leader can invite the party to a lobby.');
      const L = X.lobbyOf(c);
      if (!L) return error(c, m.t, 'Create or join a lobby first.');
      let n = 0;
      for (const id of P.members) {
        if (id === c.id) continue;
        const o = clients.get(id);
        if (!o || !o.ws || o.lobby === L.code) continue;
        X.inviteToLobby(L, o);
        send(o, { t: 'invite', from: publicProfile(c), lobby: L.code, format: L.format, party: P.id });
        n++;
      }
      send(c, { t: 'party.bring.ok', invited: n });
    },
  });
  const ratingOf = (m, format) => { const r = m.ratings && +m.ratings[format]; return Number.isFinite(r) ? Math.max(0, Math.min(4000, r)) : 1000; };

  return {
    parties,
    partyOf,
    view,
    broadcast,
    // Presence for friends: the party's size, and whether friends of the leader may join.
    presence(c) {
      const P = partyOf(c);
      return P ? { id: P.id, size: P.members.length, max: PARTY_MAX, open: P.privacy === 'friends' && P.members.length < PARTY_MAX, leader: nameOf(P.leader) } : null;
    },
    // A member back from a dropped connection sees the party again (GDD 5.5 recovery).
    hello(c) {
      const P = partyOf(c);
      if (c.party && !P) c.party = null;
      if (!P) return;
      if (P.leader === c.id) P.awayLead = null;
      broadcast(P);
    },
    closed(c) {
      const P = partyOf(c);
      if (!P) return;
      settle(P, `${c.profile.name} disconnected, so the party’s search stopped.`);
      if (P.leader === c.id) P.awayLead = Date.now();
      broadcast(P);
    },
    changed(c) { const P = partyOf(c); if (P) broadcast(P); },
    // Members away longer than the grace period leave; a leader away for a minute hands over.
    sweep(now) {
      for (const P of [...parties.values()]) {
        if (P.awayLead && now - P.awayLead > 60 * 1000 && !here(P.leader) && P.members.some(here)) {
          const was = P.leader;
          if (succeed(P)) { notice(P, `${nameOf(was)} is away, so ${nameOf(P.leader)} now leads the party.`); broadcast(P); }
        }
        for (const id of [...P.members]) {
          const o = clients.get(id);
          if (!o || (!o.ws && now - o.last > CFG.partyGrace)) remove(P, id, `${o ? o.profile.name : 'A player'} was away too long and left the party.`);
        }
        for (const [code, at] of [...P.invited]) if (now - at > 30 * 60 * 1000) P.invited.delete(code);
      }
    },
  };
}
