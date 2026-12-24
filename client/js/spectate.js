// Watching other players' matches (GDD 5.7 / 6.4): a friend's match from the Friends list, a
// Custom Game from Browse Games, Spectate or its code. The server decides who may watch; the
// match screen then shows the public view (no hands, no deck order), a few seconds behind the
// players, with a chat for spectators only. Live Competitive matches are never shown.
import * as net from './net.js';
import * as router from './router.js';
import { el, modal } from './ui.js';

// target: { code } (a friend), { lobby } (a Custom Game code) or { matchId }.
// With several friends playing, the spectator picks whose perspective to follow on entry and
// keeps it for the session (M.11). A single friend (or the friend named by the target) needs
// no question; a match with no friend opens in the neutral view.
export async function watch(target, { replace = false } = {}) {
  if (!net.connected()) throw new Error('Spectating needs a game server connection (Settings → Account & Social).');
  const ok = await net.request({ t: 'spectate.check', ...target }, 'spectate.ok');
  let persp = Number.isInteger(ok.persp) ? ok.persp : null;
  const friends = Array.isArray(ok.friends) ? ok.friends : [];
  if (friends.length > 1 && !target.code) {
    const pick = await modal({ title: 'Whose view?', cls: 'atlas-dialog',
      body: el('div', el('p.small', 'Several of your friends are playing. You will see the hand and deck of the friend you choose, and the public battlefield, for the rest of this session.')),
      actions: [...friends.map((f) => ({ label: f.name, value: f.seat, cls: 'atlas-link' })), { label: 'Cancel', value: null, cls: 'atlas-back' }] });
    if (pick == null) return null;
    persp = pick;
  }
  await router.go('battle', { remote: { matchId: ok.matchId, seat: null, mode: ok.mode, lobby: ok.lobby, spectate: true, delay: ok.delay, persp }, spectate: true }, { replace });
  return ok;
}
// The Custom Game choice: who may watch the match a lobby starts.
export const SPECTATOR_CHOICES = [['friends', 'Players’ friends'], ['anyone', 'Anyone with the code'], ['off', 'Off']];
export const spectatorLabel = (v) => (SPECTATOR_CHOICES.find(([k]) => k === v) || SPECTATOR_CHOICES[0])[1];
