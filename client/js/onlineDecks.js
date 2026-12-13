// Online Decks (GDD 7.5): requests to the game server's deck hub; copies downloaded into Saved
// Decks (the composition only, never cards), which remember the listing and revision they came
// from; the latest revisions of those listings, so an update can be compared and adopted by
// choice (never automatically); notices from followed creators; and shared links (#deck=ID).
import * as store from './store.js';
import * as net from './net.js';
import * as router from './router.js';
import { notify } from './notify.js';
import { toast } from './ui.js';

// Replies are matched to their request: by type, then by the request they answer (re) and
// the listing (id), so two quick clicks never take each other's answers.
function ask(m, type, { match = null, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const offs = [
      net.on(type, (r) => { if (!match || match(r)) { done(); resolve(r); } }),
      net.on('error', (r) => { if (r.re === m.t) { done(); const e = new Error(r.msg); e.code = r.code || null; reject(e); } }),
    ];
    const timer = setTimeout(() => { done(); reject(new Error('The server did not answer')); }, timeout);
    const done = () => { for (const f of offs) f(); clearTimeout(timer); };
    if (!net.send(m)) { done(); reject(new Error('Not connected')); }
  });
}
const same = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();
const acked = (m) => ask(m, 'decks.ok', { match: (r) => r.re === m.t && (!m.id || same(r.id, m.id)) });

export const browse = (o) => ask({ t: 'decks.browse', ...o }, 'decks.list');
export const get = (id) => ask({ t: 'decks.get', id }, 'decks.detail', { match: (r) => same(r.id, id) });
export const mine = () => ask({ t: 'decks.mine' }, 'decks.mine');
export const creator = (code) => ask({ t: 'decks.creator', code }, 'decks.creator', { match: (r) => same(r.code, code) });
export const publish = (o) => ask({ t: 'decks.publish', ...o }, 'decks.published');
export const unpublish = (id) => acked({ t: 'decks.unpublish', id });
export const download = (id) => ask({ t: 'decks.download', id }, 'decks.downloaded', { match: (r) => same(r.id, id) });
export const favorite = (id, on) => acked({ t: 'decks.favorite', id, on });
export const rate = (id, stars) => acked({ t: 'decks.rate', id, stars });
export const comment = (id, text) => acked({ t: 'decks.comment', id, text });
export const uncomment = (id, cid) => acked({ t: 'decks.uncomment', id, cid });
export const report = (id, reason, cid = undefined) => acked({ t: 'decks.report', id, cid, reason });
export const moderate = (id, action, o = {}) => acked({ t: 'decks.moderate', id, action, ...o });
export const follow = (code, on, notifyMe = true) => ask({ t: 'decks.follow', code, on, notify: notifyMe }, 'decks.ok', { match: (r) => r.re === 'decks.follow' && same(r.code, code) });

// A downloaded copy: an independent deck in Saved Decks that remembers where it came from.
export async function downloadToSaved(id) {
  const r = await download(id);
  const d = store.saveDeck(store.newDeckRecord(String(r.name).slice(0, 30), r.cards, {
    imported: true, author: r.owner.name, cover: r.cover || null, tags: (r.tags || []).slice(0, 6),
    source: { id: r.id, rev: r.rev, name: r.name, owner: { code: r.owner.code || null, name: r.owner.name }, origin: r.origin || null, at: Date.now() },
  }));
  if (revs[r.id] === undefined || (revs[r.id] && revs[r.id].rev < r.rev)) revs[r.id] = { rev: r.rev, name: r.name };
  return d;
}
// The Knotwood Post's lists without a server: the same compositions, built on this device.
export function saveEditorial(e, cards) {
  return store.saveDeck(store.newDeckRecord(e.name, cards, { imported: true, author: 'The Knotwood Post', tags: e.tags.slice(0, 6), source: { id: e.id, rev: null, name: e.name, owner: { code: null, name: 'The Knotwood Post' }, origin: null, at: Date.now() } }));
}

// ---- the listings this device's copies and publications came from --------------------------
let revs = {};   // listing id -> { rev, name } | null (no longer published, or not shared)
let checkedAt = 0;
const subs = new Set();
export function onRevs(fn) { subs.add(fn); return () => subs.delete(fn); }
export const latest = (id) => revs[id];
// Is a newer revision of this copy's listing published (one the player has not set aside)?
export function updateFor(d) {
  const s = d && d.source;
  if (!s || !s.id || s.rev == null) return null;
  const r = revs[s.id];
  return r && r.rev > s.rev && r.rev !== s.skip ? r : null;
}
export async function checkCopies(force = false) {
  if (!net.connected() || (!force && Date.now() - checkedAt < 60000)) return;
  const A = store.acct();
  const ids = [...new Set(A.decks.flatMap((d) => [d.source && d.source.rev != null ? d.source.id : null, d.listing ? d.listing.id : null]).filter(Boolean))].slice(0, 100);
  checkedAt = Date.now();
  if (!ids.length) return;
  try {
    const r = await ask({ t: 'decks.check', ids }, 'decks.revs');
    revs = { ...revs, ...r.revs };
    for (const f of [...subs]) try { f(revs); } catch (e) { console.error(e); }
  } catch { checkedAt = 0; }
}
export const linkFor = (id) => `${location.origin}${location.pathname}#deck=${encodeURIComponent(id)}`;

let started = false;
let pendingLink = null;
export function init() {
  if (started) return;
  started = true;
  net.on('decks.notice', (m) => {
    if (m.kind === 'update' && typeof m.id === 'string' && (revs[m.id] === undefined || (revs[m.id] && revs[m.id].rev < m.rev))) {
      revs[m.id] = { rev: m.rev, name: m.name, updated: Date.now() };
      for (const f of [...subs]) try { f(revs); } catch (e) { console.error(e); }
    }
    notify('decks', m.kind === 'update' ? `📢 ${m.by} updated “${m.name}” to revision ${m.rev}.` : `📢 ${m.by} published a new deck: “${m.name}”.`, { life: 6 });
  });
  net.on('welcome', () => { checkedAt = 0; setTimeout(() => { checkCopies(); openLink(); }, 400); });
  net.on('disconnected', () => { revs = {}; checkedAt = 0; });
  // A shared link opens its deck once the player is in the menus and connected.
  const m = /^#deck=([A-Za-z0-9-]{3,16})$/.exec(location.hash || '');
  if (m) pendingLink = m[1].toUpperCase();
  router.onRoute(() => openLink());
}
let warned = false;
function openLink() {
  if (!pendingLink || ['title', 'battle'].includes(router.currentName()) || !router.currentName()) return;
  if (!net.connected()) {
    if (!warned) { warned = true; toast(`A shared deck (${pendingLink}) opens once you connect to a game server (Settings → Account & Social).`, 'warn', 6); }
    return;
  }
  const id = pendingLink;
  pendingLink = null;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
  router.go('decks-online', { id });
}
