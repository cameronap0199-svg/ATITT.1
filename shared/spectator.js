// Spectator views (GDD M.11). Watching is read only and entertainment only: what a spectator may
// see depends on who is playing, and the authority computes it for each spectator so nothing
// unauthorised ever leaves it.
//
//   Friend view   a match with any participating friend. The spectator sees that friend's hand
//                 and deck (composition, never order), and the public battlefield for everyone.
//                 Other players' hands and decks stay hidden. With several friends playing, one
//                 perspective is chosen on entry and kept for the whole session. Entering from a
//                 public route never bypasses this: a friend in the match always means friend view.
//   Neutral view  no participating friend. The spectator may switch between every player and see
//                 every hand and deck.
//
// Neither view includes copy ids, the random seed, deck order, future draws or anything else the
// players themselves cannot see. Spectating never grants XP, mastery, currencies, quests, Awards,
// Codex discovery or any other progression; see M.11 and the callers that check `spectator`.

export const MODES = ['friend', 'neutral'];

// friendSeats: the seats held by the spectator's mutual friends. want: the seat asked for on
// entry (a friend's seat in friend view; any seat in neutral view). keep: a perspective chosen
// earlier in the same session, kept on reconnect while it is still allowed.
export function decideMode({ seats, friendSeats = [], want = null, keep = null }) {
  const friends = friendSeats.filter((i) => seats.includes(i));
  if (friends.length) {
    const persp = friends.includes(keep) ? keep : friends.includes(want) ? want : friends[0];
    return { mode: 'friend', persp, allowed: [persp], friends };
  }
  const persp = seats.includes(keep) ? keep : seats.includes(want) ? want : seats[0];
  return { mode: 'neutral', persp, allowed: seats.slice(), friends: [] };
}

// The private part a spectator may see, from the authority's full state: for each allowed seat,
// the cards in hand (card and palette only) and the deck's composition sorted by card, so the
// order and the next draw stay secret.
export function privatePart(state, allowed) {
  const hands = {}, decks = {};
  for (const i of allowed) {
    const P = state.players[i];
    if (!P) continue;
    hands[i] = (P.hand || []).map((iid) => {
      const I = state.inst[iid];
      return I ? { iid, cardId: I.cardId, ...(I.variant ? { variant: I.variant } : {}) } : null;
    }).filter(Boolean);
    const count = {};
    for (const iid of P.deck || []) { const I = state.inst[iid]; if (I) count[I.cardId] = (count[I.cardId] || 0) + 1; }
    decks[i] = { n: (P.deck || []).length, cards: Object.entries(count).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) };
  }
  return { hands, decks };
}

// The spec block added to a spectator's public view.
export function specBlock(state, decision) {
  return { mode: decision.mode, persp: decision.persp, allowed: decision.allowed.slice(), friends: decision.friends.slice(), ...privatePart(state, decision.allowed) };
}

// Is a later decision narrower or equal? A session whose permissions would widen, or whose
// friend perspective is no longer a friend, is ended and must be entered again (M.11 integrity).
export function stillValid(before, after) {
  if (!before || !after) return false;
  if (before.mode !== after.mode) return false;
  if (before.mode === 'friend') return after.allowed.includes(before.persp);
  return true;
}
