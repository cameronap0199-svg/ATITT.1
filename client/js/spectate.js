// Watching other players' matches (GDD 5.7 / 6.4): a friend's match from the Friends list, a
// Custom Game from Browse Games, Spectate or its code. The server decides who may watch; the
// match screen then shows the public view (no hands, no deck order), a few seconds behind the
// players, with a chat for spectators only. Live Competitive matches are never shown.
import * as net from './net.js';
import * as router from './router.js';

// target: { code } (a friend), { lobby } (a Custom Game code) or { matchId }.
export async function watch(target, { replace = false } = {}) {
  if (!net.connected()) throw new Error('Spectating needs a game server connection (Settings → Account & Social).');
  const ok = await net.request({ t: 'spectate.check', ...target }, 'spectate.ok');
  await router.go('battle', { remote: { matchId: ok.matchId, seat: null, mode: ok.mode, lobby: ok.lobby, spectate: true, delay: ok.delay }, spectate: true }, { replace });
  return ok;
}
// The Custom Game choice: who may watch the match a lobby starts.
export const SPECTATOR_CHOICES = [['friends', 'Players’ friends'], ['anyone', 'Anyone with the code'], ['off', 'Off']];
export const spectatorLabel = (v) => (SPECTATOR_CHOICES.find(([k]) => k === v) || SPECTATOR_CHOICES[0])[1];
