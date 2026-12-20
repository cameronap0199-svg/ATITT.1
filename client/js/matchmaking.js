// Shared queue (GDD 6.7 / 20.19): background search that persists across menus, a
// visible queue indicator, Cancel Search, Match Found with Accept/Decline, disclosed
// computer-controlled fill. Offline there is no human population, so after a short
// search window the disclosed AI fill completes the match (when the player consented).
import { el, modal, toast } from './ui.js';
import * as store from './store.js';
import { sfx } from './sfx.js';
import { FORMATS } from '../../shared/constants.js';
import { deckToList, practiceDeck } from '../../shared/decks.js';
import { pickOpponents, opponentDeck, PRACTICE_DIFFICULTY } from '../../shared/opponents.js';
import { randomSeed } from '../../shared/rng.js';

let Q = null;
let tick = null;
const listeners = new Set();
export function onQueue(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() { for (const f of [...listeners]) try { f(Q); } catch (e) { console.error(e); } }

// Beginner matchmaking (GDD A.1.3 / 20.19): during a player's first online matches, Quick
// Play looks for other new players first (human-priority, before any computer fill).
export const NEWCOMER_MATCHES = 15;
export function onlineMatches(A = store.acct()) { const b = A.stats.byMode; return ((b.quick && b.quick.matches) || 0) + ((b.competitive && b.competitive.matches) || 0); }
export const isNewcomer = () => store.settings().social.beginnerMatch !== 'off' && onlineMatches() < NEWCOMER_MATCHES;

const queueLabel = (mode, formats) => `${mode === 'competitive' ? 'Ranked' : 'Quick Play'} · ${formats.length > 1 ? 'Any of ' + formats.map((f) => FORMATS[f].name).join(' / ') : FORMATS[formats[0]].name}`;

// Voluntary search expansion (GDD 6.7): after a while the player may add formats they did
// not choose. Nothing is added without their say, and the search keeps its place.
export const WIDEN_AFTER = 30;
export function widenOptions() {
  if (!Q || Q.party || (Date.now() - Q.start) / 1000 < WIDEN_AFTER) return [];
  return Object.keys(FORMATS).filter((f) => !Q.formats.includes(f));
}
export function widenSearch(add) {
  const extra = (add || []).filter((f) => FORMATS[f] && Q && !Q.formats.includes(f));
  if (!Q || !extra.length) return false;
  Q.formats = [...Q.formats, ...extra];
  Q.label = queueLabel(Q.mode, Q.formats);
  if (Q.net) {
    const deck = store.getDeck(Q.deckId);
    if (deck) Q.net.send(queueMsg(Q.mode, Q.formats, deck, Q.humanOnly, true));
  }
  notify();
  return true;
}
export async function widenDialog() {
  const opts = widenOptions();
  if (!opts.length) return false;
  const picked = new Set();
  const body = el('div.col', { style: { gap: '6px' } },
    el('p.small', 'No match yet. Add formats to your search? Your current search and place stay as they are; nothing changes unless you choose it.'),
    opts.map((f) => el('label.row.small', { style: { gap: '6px', cursor: 'pointer' } }, el('input', { type: 'checkbox', 'data-widen': f, onchange: (e) => { if (e.target.checked) picked.add(f); else picked.delete(f); } }), `${FORMATS[f].long} · ${FORMATS[f].players} players`)));
  const ok = await modal({ title: 'Widen the search', body, actions: [{ label: 'Keep current search', value: false, cls: 'ghost' }, { label: 'Add to search', value: true, cls: 'gold' }] });
  if (!ok || !picked.size) return false;
  widenSearch([...picked]);
  toast('Search widened.', 'good');
  return true;
}

// Incompatible actions resolve the search first (GDD 6.7): starting another match, entering
// a Custom Game lobby, or editing the deck the search uses.
let guarded = false;
function guardRoutes() {
  if (guarded) return;
  guarded = true;
  import('./router.js').then((router) => {
    router.beforeEnter('battle', (p) => (p.remote || p.replay || (p.setup && p.setup.mode === 'spectate') ? true : confirmLeaveQueue('Starting another match')));
    router.beforeEnter('lobby', () => confirmLeaveQueue('Entering a Custom Game lobby'));
    router.beforeEnter('builder', (p) => (Q && !Q.party && p.deckId && p.deckId === Q.deckId ? confirmLeaveQueue('Editing the deck you are searching with') : true));
  });
}

export function queueState() { return Q ? { ...Q, elapsed: (Date.now() - Q.start) / 1000 } : null; }

function queueMsg(mode, formats, deck, humanOnly, widen = false) {
  const A = store.acct();
  const ratings = Object.fromEntries(formats.map((f) => [f, (A.rating && A.rating[f] && A.rating[f].r) || 1000]));
  return { t: 'queue', mode, formats, deck: deck.id ? store.deckEntries(deck) : deckToList(deck.cards), deckName: deck.name, aiFill: !humanOnly, ratings, adaptive: humanOnly ? undefined : adaptiveTargets(A, mode, formats), newcomer: mode === 'quick' && isNewcomer(), profile: Q && Q.net ? Q.net.profile() : undefined, ...(widen ? { widen: true } : {}) };
}
// The opponents' competence for this account's current cycle position, per format, used by the
// game server only if computer fill completes a match with no other human (GDD 20.7 / 20.8).
// Worked out on a copy, so asking changes nothing on the account.
function adaptiveTargets(A, mode, formats) {
  if (!A.ai || (mode !== 'quick' && mode !== 'competitive')) return undefined;
  const out = {};
  for (const f of formats) {
    const pick = pickOpponents(JSON.parse(JSON.stringify(A.ai)), { mode, format: f, seed: randomSeed() });
    const foe = pick.opponents.find((o) => !o.teammate) || pick.opponents[0];
    if (foe) out[f] = { skill: foe.skill, player: +pick.playerSkill.toFixed(3), band: pick.band };
  }
  return out;
}
export function startQueue({ mode, formats, deckId, net = null, humanOnly = false }) {
  if (Q) cancelQueue(true);
  const window = 3 + Math.random() * 5; // offline search window (seconds)
  guardRoutes();
  Q = { mode, formats, deckId, humanOnly, start: Date.now(), label: queueLabel(mode, formats), estimate: null, note: net ? (mode === 'quick' && isNewcomer() ? 'Searching for other new players first, then everyone.' : 'Searching for human players first.') : humanOnly ? 'Human players only: no game server is connected, so no match can be found offline.' : 'Offline: computer-controlled opponents fill the match after a short search.', window, net };
  if (net) {
    wireNet(net);
    const deck = store.getDeck(deckId);
    net.send(queueMsg(mode, formats, deck, humanOnly));
  }
  tick = setInterval(() => {
    notify();
    if (!Q) return;
    if (!Q.net && !Q.humanOnly && (Date.now() - Q.start) / 1000 >= Q.window) matchFound(Q.formats[Math.floor(Math.random() * Q.formats.length)]);
  }, 1000);
  notify();
}
// Accepting an invitation must not silently abandon a search (GDD 5.10 / 3): ask first,
// and cancel the search only when the player agrees. Resolves true when nothing blocks.
export async function confirmLeaveQueue(what = 'Joining') {
  if (!Q) return true;
  const ok = await modal({ title: 'Leave the search?', body: el('div', el('p', 'You are searching for a match:'), el('p', el('b', Q.label)), el('p', `${what} cancels the search.`)), actions: [{ label: 'Keep searching', value: false, cls: 'ghost' }, { label: 'Cancel search and continue', value: true, cls: 'gold' }] });
  if (!ok) return false;
  cancelQueue(true);
  return true;
}
export function cancelQueue(silent = false) {
  if (!Q) return;
  if (Q.net) Q.net.send({ t: 'unqueue' });
  Q = null;
  clearInterval(tick);
  if (!silent) toast('Search cancelled.');
  notify();
}

// Server queue: the server forms the group, everyone accepts, then the match starts there.
let wired = false;
let foundDlg = null;
function endSearch() { Q = null; clearInterval(tick); notify(); }
function closeFound() { if (foundDlg && foundDlg.api) foundDlg.api.close(null); foundDlg = null; }
// Parties (GDD 5.5): the server queues every member once all are ready, so the search can
// begin here without this player pressing Find Match.
export function initNetQueue(net) { wireNet(net); }
function wireNet(net) {
  if (wired) return;
  wired = true;
  net.on('queued', (m) => {
    // Our own search: the server reports a typical wait when it has enough recent matches.
    if (!m.party) { if (Q && Q.net && !Q.party) { Q.estimate = Number.isFinite(m.estimate) ? m.estimate : null; notify(); } return; }
    if (Q && Q.party === m.party) { Q.estimate = Number.isFinite(m.estimate) ? m.estimate : null; notify(); return; }
    if (Q) clearInterval(tick); // a search of their own gives way to the party's
    const fmtLabel = (m.formats || []).map((f) => (FORMATS[f] ? FORMATS[f].name : f)).join(' / ');
    Q = { mode: m.mode, formats: m.formats || [], deckId: null, humanOnly: false, start: Date.now(), label: `🎉 Party · ${m.mode === 'competitive' ? 'Ranked' : 'Quick Play'} · ${fmtLabel}`, estimate: Number.isFinite(m.estimate) ? m.estimate : null, note: 'Searching as a party: you play on one team.', window: 0, net, party: m.party };
    tick = setInterval(() => notify(), 1000);
    notify();
  });
  net.on('match.found', (m) => { if (Q && Q.net) netFound(net, m); });
  net.on('match.requeued', (m) => { closeFound(); if (Q && Q.net) { Q.note = 'Back in the queue with your place kept.'; notify(); toast(m.reason || 'A player did not accept. You are back in the queue.', 'warn', 4); } });
  net.on('queue.left', (m) => { closeFound(); if (Q && Q.net) { endSearch(); toast(m.reason || 'You left the queue.', 'warn', 4); } });
  net.on('match.start', async (m) => {
    if (m.mode === 'custom') return; // lobby matches are started from the lobby screen
    closeFound();
    endSearch();
    const router = await import('./router.js');
    router.go('battle', { remote: { matchId: m.matchId, seat: m.seat, mode: m.mode, eligible: m.eligible, tourney: m.tourney || null } }, { force: true });
  });
  net.on('disconnected', () => { if (Q && Q.net) { closeFound(); endSearch(); toast('Connection lost: the search was cancelled.', 'bad', 4); } });
}
async function netFound(net, m) {
  if (foundOpen) return;
  foundOpen = true;
  sfx('match');
  let secs = m.timeout || 15;
  const counter = el('b', String(secs));
  const t = setInterval(() => { secs--; counter.textContent = String(Math.max(0, secs)); if (secs <= 0) { clearInterval(t); if (dlg.api) dlg.api.close(false); } }, 1000);
  const fmt = FORMATS[m.format];
  const body = el('div.center',
    el('div', { style: { fontSize: '46px' } }, '⚔️'),
    el('h2', { style: { color: 'var(--gold)' } }, 'Match found'),
    el('p', `${m.mode === 'competitive' ? 'Ranked' : 'Quick Play'} · ${fmt.long}`),
    el('p.small.muted', m.ai ? `${m.humans} human player${m.humans === 1 ? '' : 's'} and ${m.ai} computer-controlled participant${m.ai === 1 ? '' : 's'} (disclosed in match details).` : 'Every participant is a human player.'),
    m.party > 1 ? el('p.small', '🎉 Your party plays on one team. Every member accepts for themselves.') : null,
    el('p.small', 'Respond within ', counter, ' s'));
  const dlg = modal({ title: null, body, closable: false, actions: [{ label: 'Decline', value: false, cls: 'ghost' }, { label: 'Accept', value: true, cls: 'gold' }] });
  foundDlg = dlg;
  const ok = await dlg;
  clearInterval(t);
  foundOpen = false;
  if (foundDlg === dlg) foundDlg = null;
  if (ok == null) return; // closed because the match started or the group broke up
  net.send({ t: 'match.accept', id: m.id, accept: !!ok });
  if (!ok) { endSearch(); toast('Match declined.'); return; }
  if (Q) { Q.note = 'Accepted. Waiting for the other players…'; notify(); }
}

let foundOpen = false;
async function matchFound(format) {
  if (!Q || foundOpen) return;
  const q = Q;
  clearInterval(tick);
  foundOpen = true;
  sfx('match');
  const A = store.acct();
  let secs = 15;
  const counter = el('b', String(secs));
  const t = setInterval(() => { secs--; counter.textContent = String(secs); if (secs <= 0) { clearInterval(t); m.api && m.api.close(false); } }, 1000);
  const fmt = FORMATS[format];
  const body = el('div.center',
    el('div', { style: { fontSize: '46px' } }, '⚔️'),
    el('h2', { style: { color: 'var(--gold)' } }, 'Match found'),
    el('p', `${q.mode === 'competitive' ? 'Ranked' : 'Quick Play'} · ${fmt.long}`),
    el('p.small.muted', 'Includes computer-controlled participants (disclosed in match details).'),
    el('p.small', 'Respond within ', counter, ' s'));
  const m = modal({ title: null, body, closable: false, actions: [{ label: 'Decline', value: false, cls: 'ghost' }, { label: 'Accept', value: true, cls: 'gold' }] });
  const ok = await m;
  clearInterval(t);
  foundOpen = false;
  if (!ok) { Q = null; notify(); toast('Match declined.'); return; }
  Q = null;
  notify();
  const setup = buildAiSetup({ mode: q.mode, format, deckId: q.deckId });
  const router = await import('./router.js');
  router.go('battle', { setup });
}

// A computer opponent's public Player Card: its chosen affiliation, nothing invented.
export function aiCard(profile) { const a = (profile && profile.affiliation) || {}; return { featured: a.identity || null, faction: a.faction || null, showcase: [] }; }
// Build a local match against adaptive computer opponents (GDD 20).
// cards / deckName: an unsaved composition (Deck testing). practice.deckList: the computer
// opponents' deck as card ids (one of the player's own decks, in Practice or Matchup testing).
export function buildAiSetup({ mode, format, deckId, practice = null, cards = null, deckName = null }) {
  const A = store.acct();
  const deck = cards ? { id: deckId || null, name: deckName || 'Test deck', cards } : store.getDeck(deckId) || store.activeDeck();
  const seed = randomSeed();
  const me = { name: A.name, deck: deck.id ? store.deckEntries(deck) : deckToList(deck.cards), avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, accountId: A.id, local: true, card: store.publicCard() };
  let pick;
  if (practice) {
    const skill = PRACTICE_DIFFICULTY[practice.difficulty] ?? 0.5;
    pick = pickOpponents(A.ai, { mode: 'quick', format, seed, adaptive: false, fixedSkill: skill });
    if (practice.deckId) for (const o of pick.opponents) if (!o.teammate) o.practiceDeck = practice.deckId;
    if (practice.deckList) for (const o of pick.opponents) if (!o.teammate) o.deckList = practice.deckList;
  } else {
    pick = pickOpponents(A.ai, { mode, format, seed, adaptive: true });
  }
  const others = pick.opponents.map((o) => ({
    name: o.profile.name, deck: o.deckList ? [...o.deckList] : deckToList(o.practiceDeck ? practiceDeck(o.practiceDeck) : opponentDeck(o)), ai: { skill: o.skill, persona: o.persona, style: o.style, seed: o.deckSeed },
    avatar: o.profile.portrait, title: o.teammate ? 'Teammate' : 'Computer-controlled', banner: null, frame: null, profile: o.profile, teammate: !!o.teammate, card: aiCard(o.profile),
  }));
  // Seat order: [me, foe, mate/foe, foe]; teams in 2v2 are seats 0&2 vs 1&3.
  let players;
  if (format === '2v2') { const mate = others.find((o) => o.teammate); const foes = others.filter((o) => !o.teammate); players = [me, foes[0], mate, foes[1]]; } else players = [me, ...others];
  const rot = Math.floor(Math.random() * players.length);
  const seated = players.map((_, i) => players[(i - rot + players.length) % players.length]);
  const mySlot = seated.indexOf(me);
  return {
    mode, format, seed, players: seated, mySlot, rules: { fixedSeats: true },
    band: pick.band, aiSkill: pick.target != null ? pick.opponents.filter((o) => !o.teammate).map((o) => o.skill).reduce((a, b) => a + b, 0) / Math.max(1, pick.opponents.filter((o) => !o.teammate).length) : null,
    eligible: mode === 'quick' || mode === 'competitive', deckId: deck.id, deckName: deck.name,
  };
}
