// Persistent parties (GDD 5.5 / 6.8), the client side. The game server keeps the party;
// this module mirrors it, relays its chat, shows invitations and runs the ready check that
// lets a party queue together. Membership alone never starts anything: the leader proposes
// a search, and each member answers with a deck of their own.
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import { el, toast, modal } from './ui.js';
import { portraitIcon } from './art.js';
import { sfx } from './sfx.js';
import { notify as alert, popupOk } from './notify.js';
import { clean } from './profanity.js';
import { FORMATS } from '../../shared/constants.js';
import { deckToList } from '../../shared/decks.js';
import { readiness } from './deckPicker.js';
import { initNetQueue, confirmLeaveQueue } from './matchmaking.js';

export const PRIVACY = { friends: 'Friends Only', invite: 'Invite Only', closed: 'Closed' };
export const PRIVACY_NOTE = { friends: 'Friends of the leader may join, and members may invite their own friends.', invite: 'Only invited players may join.', closed: 'Nobody new may join.' };

let party = null;     // the server's view of my party, or null
let chat = [];        // this party's messages this session: { from, name, text, at, me, sys }
let unread = 0;
const invites = [];   // pending party invitations: { from, party, size, leader, at }
const subs = new Set();
export function onParty(fn) { subs.add(fn); return () => subs.delete(fn); }
function changed() { for (const f of [...subs]) try { f(party); } catch (e) { console.error(e); } }

export const current = () => party;
export const inParty = () => !!party;
export const size = () => (party ? party.members.length : 0);
export const isLeader = () => !!party && party.leader === net.myId();
export const leaderName = () => { const m = party && party.members.find((x) => x.leader); return m ? m.name : ''; };
export const chatLines = () => chat;
export const pendingInvites = () => invites;
export const unreadChat = () => unread;
export function readChat() { if (unread) { unread = 0; changed(); } }
const quiet = () => (store.acct().presence || 'online') === 'dnd';
const need = () => { if (!net.connected()) throw new Error('Parties are hosted by a game server. Connect in Settings → Account & Social.'); };

export async function create(privacy = store.settings().social.partyPrivacy || 'friends') {
  need();
  await net.request({ t: 'party.create', privacy }, 'party');
}
export async function invite(code) {
  need();
  await net.request({ t: 'party.invite', to: code, privacy: store.settings().social.partyPrivacy || 'friends' }, 'party.invite.ok');
}
export async function join(id) {
  need();
  await net.request({ t: 'party.join', party: id }, 'party');
  const i = invites.findIndex((x) => x.party === id);
  if (i >= 0) invites.splice(i, 1);
  changed();
}
export function declineInvite(inv) {
  const i = invites.indexOf(inv);
  if (i >= 0) invites.splice(i, 1);
  if (net.connected()) net.send({ t: 'party.decline', party: inv.party }); // never announced to the inviter
  changed();
}
export function leave() { if (net.connected()) net.send({ t: 'party.leave' }); }
export function kick(id) { net.send({ t: 'party.kick', id }); }
export function lead(id) { net.send({ t: 'party.lead', id }); }
export function setPrivacy(p) { store.setSetting('social', 'partyPrivacy', p); if (isLeader()) net.send({ t: 'party.privacy', privacy: p }); }
export function say(text) {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text || !party) return false;
  if (!net.send({ t: 'party.chat', text })) return false;
  push({ from: net.myId(), name: store.acct().name, text, at: Date.now(), me: true });
  return true;
}
function push(line) {
  chat.push(line);
  if (chat.length > 100) chat.splice(0, chat.length - 100);
}
// The leader proposes a search; the server asks every other member for a deck.
export async function queueTogether({ mode, format, deckId }) {
  need();
  const A = store.acct();
  const d = store.getDeck(deckId);
  if (!d) throw new Error('Select a deck first.');
  const aiFill = store.settings().social.aiFill !== false && !store.settings().social.humanOnly;
  lastDeck = d.id;
  await net.request({ t: 'party.queue', mode, format, deck: d.id ? store.deckEntries(d) : deckToList(d.cards), deckName: d.name, aiFill, ratings: { [format]: (A.rating[format] && A.rating[format].r) || 1000 } }, 'party');
}
export function cancelSearch() { net.send({ t: 'party.unqueue' }); }
// Invite the other members to the leader's Custom Game lobby.
export async function bring() {
  const r = await net.request({ t: 'party.bring' }, 'party.bring.ok');
  return r.invited || 0;
}
let lastDeck = null;
export const partyDeck = () => lastDeck;

// --- the ready check -------------------------------------------------------------
let checkDlg = null;
function readyCheck(m) {
  closeCheck();
  const A = store.acct();
  const decks = A.decks.filter((d) => readiness(d).ok);
  // Competitive asks familiarity with the game of every member, never a purchase (GDD 6.6).
  const unfamiliar = m.mode === 'competitive' && !((A.onboarding.tutorialDone && A.onboarding.stage === 'done') || (A.counters.matches || 0) >= 3);
  const pick = decks.find((d) => d.id === A.activeDeck) || decks[0] || null;
  let chosen = pick ? pick.id : null;
  let secs = m.seconds || 45;
  const counter = el('b', String(secs));
  const select = el('select.field', { 'aria-label': 'Your deck', onchange: (e) => { chosen = e.target.value; } }, decks.map((d) => el('option', { value: d.id, selected: d.id === chosen }, d.name)));
  const body = el('div.col', { style: { gap: '10px' } },
    el('p', `${m.by} wants the party to search for ${m.mode === 'competitive' ? 'Competitive' : 'Quick Play'} · ${FORMATS[m.format] ? FORMATS[m.format].long : m.format}.`),
    el('p.small.muted', 'You play as one team. Choose your own deck; nothing starts until every member is ready, and each of you still accepts the match when it is found.'),
    unfamiliar ? el('p.warn.small', 'Competitive unlocks after the guided introduction or three Quick Play matches.') : decks.length ? el('label.col', { style: { gap: '4px' } }, el('span.small.muted', 'Your deck'), select) : el('p.warn.small', 'You have no deck that is ready to play. Build or complete one first.'),
    el('p.small', 'Answer within ', counter, ' s'));
  const t = setInterval(() => { secs--; counter.textContent = String(Math.max(0, secs)); if (secs <= 0) { clearInterval(t); if (dlg.api) dlg.api.close(null); } }, 1000);
  sfx('alert', { cue: 'Party ready check' });
  const dlg = modal({ title: '🎉 Party ready check', body, closable: false, actions: [{ label: 'Not ready', value: false, cls: 'ghost' }, { label: 'Ready', value: true, cls: 'gold', disabled: !decks.length || unfamiliar }] });
  checkDlg = { dlg, id: m.id };
  dlg.then((ok) => {
    clearInterval(t);
    if (!checkDlg || checkDlg.dlg !== dlg) return;
    checkDlg = null;
    if (ok == null) return; // closed because the check ended
    const d = ok ? store.getDeck(chosen) : null;
    if (ok && !d) { net.send({ t: 'party.ready', id: m.id, yes: false }); return; }
    if (d) lastDeck = d.id;
    net.send(ok ? { t: 'party.ready', id: m.id, yes: true, deck: d.id ? store.deckEntries(d) : deckToList(d.cards), deckName: d.name, ratings: { [m.format]: (A.rating[m.format] && A.rating[m.format].r) || 1000 } } : { t: 'party.ready', id: m.id, yes: false });
  });
}
function closeCheck() { if (checkDlg && checkDlg.dlg.api) { const d = checkDlg.dlg; checkDlg = null; d.api.close(null); } }

// --- invitations -------------------------------------------------------------------
async function offerJoin(inv) {
  if (party && party.id === inv.party) return;
  if (!(await confirmLeaveQueue('Joining this party'))) return;
  if (party && !(await modal({ title: 'Switch parties?', body: el('p', `You are in a party already. Leave it to join ${inv.from.name}'s?`), actions: [{ label: 'Stay', value: false, cls: 'ghost' }, { label: 'Switch', value: true, cls: 'gold' }] }))) return;
  try { await join(inv.party); toast(`You joined ${inv.leader || inv.from.name}'s party.`, 'good'); } catch (e) { toast(e.message, 'bad', 4); }
}
export const acceptInvite = (inv) => offerJoin(inv);

let started = false;
export function init() {
  if (started) return;
  started = true;
  initNetQueue(net);
  net.onStatus((s) => { if (s === 'online') net.send({ t: 'party.get' }); else if (party) { party = null; changed(); } });
  net.on('party', (m) => {
    const was = party;
    party = m.party || null;
    if (!party || !was || was.id !== party.id) { chat = []; unread = 0; }
    if (!party && was && m.reason) toast(m.reason, 'warn', 4);
    if (!party) closeCheck();
    changed();
  });
  net.on('party.notice', (m) => {
    push({ sys: true, text: m.text, at: Date.now() });
    if (router.currentName() !== 'friends' && router.currentName() !== 'battle' && !quiet()) alert('friends', `🎉 ${m.text}`);
    changed();
  });
  net.on('party.chat', (m) => {
    const blockedSender = party && party.members.find((x) => x.id === m.from && x.code && store.acct().blocked.some((b) => b.code === x.code));
    if (blockedSender) return;
    push({ from: m.from, name: m.name, text: String(m.text || '').slice(0, 300), at: m.at || Date.now() });
    if (router.currentName() !== 'friends') { unread++; if (!quiet() && router.currentName() !== 'battle') alert('friends', `🎉 ${m.name}: ${clean(String(m.text)).slice(0, 60)}`, { sound: 'mail' }); }
    changed();
  });
  net.on('party.invite', (m) => {
    const p = m.from || {};
    if (store.acct().blocked.some((b) => b.code === p.code)) return;
    const inv = { from: p, party: m.party, size: m.size, leader: m.leader, at: Date.now() };
    const i = invites.findIndex((x) => x.party === m.party);
    if (i >= 0) invites.splice(i, 1);
    invites.unshift(inv);
    if (invites.length > 10) invites.length = 10;
    changed();
    if (quiet()) return; // kept silently in Friends → Requests
    if (router.currentName() === 'battle') { alert('friends', `🎉 ${p.name} invites you to their party. It waits in Friends until the match ends.`, { life: 5 }); return; }
    if (!popupOk()) { alert('friends', `🎉 ${p.name} invites you to their party. It waits in Friends → Requests.`, { life: 4 }); return; }
    sfx('alert', { cue: 'Party invitation' });
    modal({
      title: 'Party invitation',
      body: el('div.row', el('div.avatar.lg', portraitIcon(p.avatar)), el('div', el('b', p.name), el('p.small', `invites you to ${m.leader && m.leader !== p.name ? `${m.leader}'s` : 'their'} party (${m.size} of 4). Parties stay together across menus and matches; you can leave at any time.`))),
      actions: [{ label: 'Later', value: false, cls: 'ghost' }, { label: 'Join party', value: true, cls: 'gold' }],
    }).then((ok) => { if (ok) offerJoin(inv); });
  });
  net.on('party.check', (m) => readyCheck(m));
  net.on('party.check.end', (m) => { if (checkDlg && checkDlg.id === m.id) closeCheck(); if (m.reason) toast(m.reason, 'warn', 5); });
}
