// Tournaments (GDD 6.3): the game server runs them. This device follows the player's own
// tournaments — check-in, a teammate's invitation, a called match with its join countdown,
// notices — and keeps the history of the tournaments they played to the end, which counts
// toward the tournament accomplishments.
import { el, modal, toast } from './ui.js';
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import * as PG from '../../shared/progression.js';
import { deckToList } from '../../shared/decks.js';
import { notify } from './notify.js';
import { sfx } from './sfx.js';
import { lang, t } from './i18n.js';

// Ordinals follow the game's language ("3rd" in English, "3.º" in Spanish), so a place reads
// right inside a translated sentence.
const ORD = (n) => (lang() === 'es' ? `${n}.º` : n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'));
export const ordinal = ORD;
// "3rd", or "3rd–4th" when several players share the place.
export const placeText = (place, tied = 1) => (tied > 1 ? `${ORD(place)}–${ORD(place + tied - 1)}` : ORD(place));
export const FORMAT_LABEL = { '1v1': '1v1', '2v2': '2v2 teams', ffa4: 'Free-for-All' };

let mineList = [];
const subs = new Set();
export function onTourney(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit() { for (const f of [...subs]) try { f(mineList); } catch (e) { console.error(e); } }
// The player's tournaments that are not over, with what each needs from them.
export const mine = () => mineList;
export const needsMe = (x) => !!((x.call && !x.call.joined) || !x.accepted || (x.phase === 'checkin' && !x.checked));
export const needs = () => mineList.filter(needsMe).length;

// ---- the call: a match is ready, join within the window ------------------------------------
// "Later" puts a call aside: the tournament's page and Competitive still offer it.
let call = null; // { m, dlg, until, counter, status, timer }
const later = new Set();
const keyOf = (m) => `${m.id}|${m.group}`;
const matchScreens = () => ['battle', 'results', 'report'].includes(router.currentName());
const quiet = () => ['battle', 'title'].includes(router.currentName()) || document.body.classList.contains('in-battle');
function closeCall() {
  if (!call) return;
  const c = call;
  call = null;
  clearInterval(c.timer);
  if (c.dlg && c.dlg.api) c.dlg.api.close(null);
}
function showCall(m, { force = false } = {}) {
  if (call && keyOf(call.m) === keyOf(m)) { call.m = m; call.until = Date.now() + m.ms; paint(); return; }
  if (m.joined || (!force && later.has(keyOf(m)))) return;
  if (quiet()) {
    if (!call) notify(null, `🏆 ${m.name}: your ${m.roundName} match is ready. Join it from Competitive → Tournaments before the time runs out.`, { tone: 'warn', life: 8 });
    return;
  }
  closeCall();
  sfx('match');
  const counter = el('b', { 'data-call-time': '' });
  const status = el('p.small.muted');
  const body = el('div.center', { 'data-tourney-call': m.id },
    el('div', { style: { fontSize: '46px' } }, '🏆'),
    el('h2', { style: { color: 'var(--gold)', margin: '4px 0' } }, 'Your tournament match is ready'),
    el('p', `${m.name} · ${m.roundName}`),
    m.opponents.length ? el('p.small', `Against ${m.opponents.join(', ')}`) : null,
    m.adv > 1 ? el('p.small.muted', `The top ${m.adv} of this match go through.`) : null,
    el('p.small', 'Join before the time runs out, or you forfeit this match.'),
    el('div', { style: { fontSize: '28px', fontWeight: 800, color: 'var(--gold)' } }, counter),
    status);
  const dlg = modal({ title: null, body, closable: true, actions: [{ label: 'Later', value: false, cls: 'ghost' }, { label: 'Join match', value: true, cls: 'gold' }] });
  const mine0 = { m, dlg, until: Date.now() + m.ms, counter, status, timer: 0 };
  call = mine0;
  mine0.timer = setInterval(paint, 500);
  paint();
  dlg.then((ok) => {
    if (call !== mine0) return;
    clearInterval(mine0.timer);
    call = null;
    if (ok) join(m.id); else later.add(keyOf(m));
  });
}
function paint() {
  if (!call) return;
  const s = Math.max(0, Math.round((call.until - Date.now()) / 1000));
  call.counter.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  call.status.textContent = t(`${call.m.ready} of ${call.m.need} players have joined.`);
  if (s <= 0) closeCall();
}
function pending() { return mineList.map((x) => x.call).find((c) => c && !c.joined && !later.has(keyOf(c))) || null; }

let started = false;
export function init() {
  if (started) return;
  started = true;
  net.on('tourney.mine', (m) => {
    mineList = Array.isArray(m.list) ? m.list : [];
    emit();
    const c = pending();
    if (c) showCall(c);
    else if (call && !mineList.some((x) => x.call && !x.call.joined && keyOf(x.call) === keyOf(call.m))) closeCall();
  });
  net.on('tourney.call', (m) => {
    for (const x of mineList) if (x.id === m.id) x.call = m;
    emit();
    if (m.joined) { if (call && keyOf(call.m) === keyOf(m)) closeCall(); return; }
    showCall(m);
  });
  net.on('tourney.notice', (m) => notify('competitive', `🏆 ${m.text}`, { tone: m.kind === 'warn' ? 'warn' : m.kind === 'good' ? 'good' : '', life: 5 }));
  net.on('tourney.team', (m) => notify('competitive', `🏆 ${m.from} asks you to play ${m.name} as their teammate. Accept with a deck of your own in Competitive → Tournaments.`, { life: 8 }));
  net.on('tourney.result', (m) => {
    const onMatch = matchScreens();
    const r = store.mutate((a) => PG.applyTournament(a, m));
    if (!r) return;
    notify('competitive', m.champion ? `🏆 You won ${m.name}!` : `🏆 ${m.name} is over: you finished ${placeText(m.place, m.tied)} of ${m.of}.`, { tone: m.champion ? 'good' : '', life: 6, sound: m.champion ? 'victory' : null });
    // Elsewhere the usual alerts announce new Awards; the match screens leave that to their reveal.
    if (onMatch) for (const a of r.earned || []) notify('awards', `🏅 Award earned: ${a.name}${a.of > 1 ? ` ${PG.roman(a.tier)}` : ''}`, { life: 4, sound: 'reward' });
  });
  net.on('match.start', () => closeCall());
  net.on('disconnected', () => { mineList = []; emit(); closeCall(); });
  // A call that arrived during another match shows once the player is back in the menus.
  router.onRoute(() => {
    if (quiet() || call) return;
    const c = pending();
    if (c) setTimeout(() => { if (!quiet() && !call && pending() === c) showCall(c); }, 600);
  });
}

// ---- requests ---------------------------------------------------------------------------------
// Replies naming a tournament are matched to it, so a page that changes meanwhile (watched
// tournaments keep arriving) never answers a different question.
function ask(m, type, id = null, { timeout = 8000, when = null } = {}) {
  return new Promise((resolve, reject) => {
    const want = id ? String(id).toUpperCase() : null;
    const ok = (r) => (!want || String(r.id || '').toUpperCase() === want) && (!when || when(r));
    const offs = [
      ...(Array.isArray(type) ? type : [type]).map((t) => net.on(t, (r) => { if (t === 'match.start' || ok(r)) { done(); resolve(r); } })),
      net.on('error', (r) => { if (r.re === m.t) { done(); reject(new Error(r.msg)); } }),
    ];
    const timer = setTimeout(() => { done(); reject(new Error('The server did not answer')); }, timeout);
    const done = () => { for (const f of offs) f(); clearTimeout(timer); };
    if (!net.send(m)) { done(); reject(new Error('Not connected')); }
  });
}
export const list = () => ask({ t: 'tourney.list' }, 'tourneys');
export const get = (id, watch = false) => ask({ t: 'tourney.get', id, watch }, 'tourney', id);
export const unwatch = () => net.send({ t: 'tourney.unwatch' });
export const create = (o) => ask({ t: 'tourney.create', ...o }, 'tourney.created');
export const register = (id, deck, partner = null) => ask({ t: 'tourney.register', id, deck: deck.id ? store.deckEntries(deck) : deckToList(deck.cards), deckName: deck.name, partner: partner ? partner.code : undefined, partnerName: partner ? partner.name : undefined }, 'tourney.registered', id);
export const withdraw = (id) => ask({ t: 'tourney.withdraw', id }, 'tourney.withdrawn', id);
export const checkin = (id) => ask({ t: 'tourney.checkin', id }, 'tourney.checked', id);
export const cancel = (id) => ask({ t: 'tourney.cancel', id }, 'tourney.cancelled', id);
// Come to a called match: it starts once everyone in it has come.
export async function join(id) {
  for (const k of [...later]) if (k.startsWith(id + '|')) later.delete(k);
  try {
    const r = await ask({ t: 'tourney.join', id }, ['tourney.call', 'match.start'], id, { when: (x) => x.joined });
    if (r.t === 'tourney.call' && r.ready < r.need) toast(`You are in. ${r.ready} of ${r.need} players have joined: the match starts when everyone has.`, 'good', 4);
    return true;
  } catch (e) {
    toast(e.message, 'bad', 4);
    return false;
  }
}
