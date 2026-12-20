// Decision timers (GDD 17.11 / 18.25), shared by the server and offline matches so both keep
// the same clock. A response window (or a retaliation choice) lasts 30 seconds. A turn
// allows 120 seconds without a legal action: each legal action of the active player resets
// it. While another player answers a response window, the active player's turn timer is
// paused, and it resumes with the time it had left when control returns. Camera motion,
// chat and utilities send no command, so they never touch it.
import * as C from './constants.js';

// prev: the deadline armed before this command { p, kind, at } or null.
// pause: the active player's paused turn timer { p, turn, ms } or null.
// s: { active, turn }; d: the pending decision { p, kind } or null.
// actor: the seat whose command just succeeded (null: none, such as the match start).
// timed(p): whether seat p is on a clock (a human seat this host times).
// Returns { deadline: { p, kind, ms, total } | null, pause }.
export function planTimer({ prev = null, pause = null, s, d, actor = null, timed, scale = 1, now = Date.now() }) {
  const full = C.INACTIVITY_SECONDS * scale * 1000;
  if (!scale) return { deadline: null, pause: null };
  if (pause && (pause.turn !== s.turn || pause.p !== s.active)) pause = null;
  const activeTurn = !!d && d.kind === 'turn' && d.p === s.active;
  if (!activeTurn && s.active != null && timed(s.active)) {
    if (prev && prev.kind === 'turn' && prev.p === s.active) pause = { p: s.active, turn: s.turn, ms: actor === s.active ? full : Math.max(0, prev.at - now) };
    else if (actor === s.active) pause = { p: s.active, turn: s.turn, ms: full };
  }
  if (!d || !timed(d.p)) return { deadline: null, pause };
  if (d.kind === 'turn') {
    const resume = pause && pause.p === d.p && pause.turn === s.turn && actor !== d.p;
    const ms = resume ? Math.max(1000, pause.ms) : full;
    return { deadline: { p: d.p, kind: 'turn', ms, total: full / 1000 }, pause: null };
  }
  const ms = C.RESPONSE_SECONDS * scale * 1000;
  return { deadline: { p: d.p, kind: d.kind, ms, total: ms / 1000 }, pause };
}
