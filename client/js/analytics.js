// Analytics (GDD A.12): menu route entry and exit, navigation errors, connection retries,
// queue interruptions, reward delivery and claims, and onboarding steps. Nothing is recorded
// without consent (Settings → General, off by default). Each event carries a stable id (a
// random install id and a sequence number), so the server counts a resent event once. Events
// hold route names, counts and short reasons only: never names, friend codes, decks, cards or
// messages. They are kept on this device and, while connected, sent to the game server,
// which only counts them by day and type (server/analytics.js). The counts are read from the
// server's internal endpoint, never from a player menu.
import * as store from './store.js';
import * as net from './net.js';

const LOG_KEY = 'atitt.analytics';
const ID_KEY = 'atitt.installId';
const SEQ_KEY = 'atitt.analytics.seq';
export const LOG_MAX = 300;
const TYPE_RE = /^[a-z][a-z0-9.]{1,40}$/;
let outbox = [];
let flushTimer = null;

const ls = () => { try { return globalThis.localStorage || null; } catch { return null; } };
export function consented() { try { return !!store.settings().general.analytics; } catch { return false; } }
function installId() {
  const L = ls();
  let id = L && L.getItem(ID_KEY);
  if (!id) { id = Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join(''); if (L) L.setItem(ID_KEY, id); }
  return id;
}
function nextSeq() {
  const L = ls();
  const n = (+(L && L.getItem(SEQ_KEY)) || 0) + 1;
  if (L) L.setItem(SEQ_KEY, String(n));
  return n;
}
// Only plain, short values: strings of route-like text, numbers and booleans.
function clean(data) {
  if (!data || typeof data !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(data).slice(0, 6)) {
    if (!/^[a-zA-Z]{1,16}$/.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v);
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.replace(/[^\w .:-]/g, '').slice(0, 40);
  }
  return Object.keys(out).length ? out : undefined;
}
export function recent() { try { const v = JSON.parse((ls() && ls().getItem(LOG_KEY)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
export function track(type, data = null, now = Date.now()) {
  if (!consented() || !TYPE_RE.test(type)) return null;
  const e = { id: `${installId()}-${nextSeq()}`, type, at: now };
  const d = clean(data);
  if (d) e.data = d;
  const log = recent();
  log.push(e);
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
  try { ls() && ls().setItem(LOG_KEY, JSON.stringify(log)); } catch { /* full: keep the outbox only */ }
  outbox.push(e);
  if (outbox.length > LOG_MAX) outbox.splice(0, outbox.length - LOG_MAX);
  if (!flushTimer) flushTimer = setTimeout(flush, 15000);
  return e;
}
// Send what is waiting, 100 at a time. Unsent events wait for the next connection.
export function flush() {
  clearTimeout(flushTimer); flushTimer = null;
  if (!consented()) { outbox = []; return 0; }
  let sent = 0;
  while (outbox.length && net.connected()) {
    const batch = outbox.slice(0, 100);
    if (!net.send({ t: 'analytics', events: batch })) break;
    outbox.splice(0, batch.length);
    sent += batch.length;
  }
  return sent;
}
export function pending() { return outbox.length; }
// Withdrawing consent forgets everything recorded on this device.
export function forget() {
  outbox = [];
  clearTimeout(flushTimer); flushTimer = null;
  try { const L = ls(); if (L) { L.removeItem(LOG_KEY); L.removeItem(SEQ_KEY); L.removeItem(ID_KEY); } } catch { /* ignore */ }
}

// Wiring (main.js): routes, navigation errors, connection, queue, Mailbox and onboarding.
export function init({ router }) {
  let cur = null;
  router.onRoute((entry, def, { soft } = {}) => {
    if (soft || (cur && cur.name === entry.name && cur.entry === entry)) return;
    const now = Date.now();
    if (cur) track('route.exit', { route: cur.name, ms: now - cur.at }, now);
    track('route.enter', { route: entry.name, from: cur ? cur.name : 'start' }, now);
    cur = { name: entry.name, entry, at: now };
  });
  if (router.onNavError) router.onNavError((name) => track('nav.error', { route: String(name) }));
  net.on('disconnected', () => track('net.disconnect'));
  net.on('reconnected', () => { track('net.retry', { ok: true }); flush(); });
  net.on('welcome', () => setTimeout(flush, 0));
  net.on('queue.left', (m) => track('queue.interrupt', { reason: m && m.reason ? 'left' : 'unknown' }));
  net.on('match.requeued', () => track('queue.interrupt', { reason: 'requeued' }));
  // Mailbox deliveries and claims, and onboarding steps, from changes to the account.
  const snap = () => { const A = store.acct(); return A ? { acct: A.id || A.created, mail: new Set(A.mailbox.map((m) => m.id)), claimed: new Set(A.mailbox.filter((m) => m.claimed).map((m) => m.id)), stage: A.onboarding && A.onboarding.stage } : null; };
  let last = snap();
  store.on((what) => {
    if (what !== 'account') return;
    const A = store.acct();
    if (!A) return;
    const now = snap();
    if (last && last.acct === now.acct) {
      const delivered = A.mailbox.filter((m) => !last.mail.has(m.id) && m.rewards && m.rewards.length).length;
      const claimed = A.mailbox.filter((m) => m.claimed && !last.claimed.has(m.id)).length;
      if (delivered) track('reward.delivered', { n: delivered });
      if (claimed) track('reward.claimed', { n: claimed });
      if (now.stage && now.stage !== last.stage) track('onboarding.stage', { stage: now.stage });
    }
    last = now;
  });
  addEventListener('pagehide', () => { if (cur) track('route.exit', { route: cur.name, ms: Date.now() - cur.at, close: true }); flush(); });
}
