// Optional connection to the authoritative game server (server/server.js). Offline play
// never needs it; with it, Quick Play and Competitive search for humans first, Custom
// Games can be shared by code, and matches are simulated on the server (GDD 18.1).
import * as store from './store.js';
import { myRegion } from './region.js';

let ws = null;
let url = '';
let state = 'offline'; // offline | connecting | online
let me = null;
let retry = 0;
let retryTimer = null;
const subs = new Map();
const statusSubs = new Set();

export function connected() { return state === 'online'; }
export function status() { return state; }
export function myId() { return me; }
export function serverName() { try { return new URL(url).host; } catch { return url; } }
export function onStatus(fn) { statusSubs.add(fn); return () => statusSubs.delete(fn); }
function setState(s) { state = s; for (const f of [...statusSubs]) try { f(s); } catch (e) { console.error(e); } }

export function profile() {
  const A = store.acct();
  const so = store.settings().social;
  // Privacy (GDD 4.9) travels with the profile; the server enforces it for other players.
  const privacy = { card: so.profileVisibility, stats: so.statsVisibility, invites: so.invites, dms: so.dms, requests: so.friendRequests, watch: so.spectators, voiceInvites: so.voiceInvites };
  return { name: A.name, accountId: A.id, code: A.friendCode, avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, card: store.publicCard(), privacy, region: myRegion(so.region) };
}
// Send a changed profile or privacy choice while connected (only when something changed).
let lastProfile = '';
export function refreshProfile() {
  if (state !== 'online') return false;
  const p = profile();
  const key = JSON.stringify(p);
  if (key === lastProfile) return false;
  lastProfile = key;
  return send({ t: 'profile', ...p });
}
// Round-trip time to the server in milliseconds, or null when it does not answer.
let pingQ = 0;
export async function latency() {
  if (state !== 'online') return null;
  const q = ++pingQ;
  const t0 = performance.now();
  return new Promise((resolve) => {
    const off = on('pong', (m) => { if (m.q === q) { done(); resolve(Math.round(performance.now() - t0)); } });
    const timer = setTimeout(() => { done(); resolve(null); }, 4000);
    const done = () => { off(); clearTimeout(timer); };
    if (!send({ t: 'ping', q })) { done(); resolve(null); }
  });
}
export function defaultUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:') return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  return '';
}

export function connect(u = store.settings().social.server || defaultUrl()) {
  disconnect(true);
  url = u;
  if (!url) return Promise.reject(new Error('No server address'));
  setState('connecting');
  return new Promise((resolve, reject) => {
    let settled = false;
    try { ws = new WebSocket(url); } catch (e) { setState('offline'); reject(e); return; }
    const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('Timed out')); try { ws.close(); } catch { /* ignore */ } } }, 6000);
    ws.onopen = () => { const p = profile(); lastProfile = JSON.stringify(p); send({ t: 'hello', ...p, token: sessionStorage.getItem('atitt.token') || null }); };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        me = m.id;
        sessionStorage.setItem('atitt.token', m.token);
        retry = 0;
        setState('online');
        if (!settled) { settled = true; clearTimeout(timer); resolve(m); }
      }
      emit(m);
    };
    ws.onclose = () => {
      const was = state;
      ws = null;
      setState('offline');
      if (!settled) { settled = true; clearTimeout(timer); reject(new Error('Could not connect')); return; }
      emit({ t: 'disconnected' });
      if (was === 'online' && url) scheduleReconnect();
    };
    ws.onerror = () => {};
  });
}
function scheduleReconnect() {
  clearTimeout(retryTimer);
  const wait = Math.min(15000, 1000 * 2 ** retry++);
  retryTimer = setTimeout(() => { if (state === 'offline' && url) connect(url).then(() => emit({ t: 'reconnected' })).catch(() => scheduleReconnect()); }, wait);
}
export function disconnect(keepUrl = false) {
  clearTimeout(retryTimer);
  if (!keepUrl) url = '';
  if (ws) { const w = ws; ws = null; w.onclose = null; try { w.close(); } catch { /* ignore */ } }
  if (state !== 'offline') setState('offline');
}
// The online match this tab is playing (GDD A.1.2): kept for the tab's session, so a reload
// or a closed connection can reconnect to it from the Main Menu while the server holds the seat.
const LIVE_KEY = 'atitt.live';
export function liveMatch() { try { const v = JSON.parse(sessionStorage.getItem(LIVE_KEY) || 'null'); return v && typeof v.matchId === 'string' ? v : null; } catch { return null; } }
export function setLiveMatch(v) { try { if (v) sessionStorage.setItem(LIVE_KEY, JSON.stringify(v)); else sessionStorage.removeItem(LIVE_KEY); } catch { /* ignore */ } }
export function send(m) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; }
export function on(type, fn) {
  if (!subs.has(type)) subs.set(type, new Set());
  subs.get(type).add(fn);
  return () => subs.get(type).delete(fn);
}
function emit(m) {
  for (const key of [m.t, '*']) for (const f of [...(subs.get(key) || [])]) try { f(m); } catch (e) { console.error(e); }
}
// Send and wait for the first reply of a type (or an error message).
export function request(m, replyType, timeout = 6000) {
  return new Promise((resolve, reject) => {
    const off1 = on(replyType, (r) => { done(); resolve(r); });
    const off2 = on('error', (r) => { if (r.re === m.t) { done(); const e = new Error(r.msg); e.code = r.code || null; reject(e); } });
    const timer = setTimeout(() => { done(); reject(new Error('The server did not answer')); }, timeout);
    const done = () => { off1(); off2(); clearTimeout(timer); };
    if (!send(m)) { done(); reject(new Error('Not connected')); }
  });
}
// Name, portrait, Player Card and privacy changes reach the server shortly after they happen.
let profileTimer = 0;
const profileSoon = () => { if (state !== 'online') return; clearTimeout(profileTimer); profileTimer = setTimeout(refreshProfile, 400); };
store.on(profileSoon);
store.onSettings(profileSoon);
