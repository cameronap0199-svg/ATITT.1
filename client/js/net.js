// Optional connection to the authoritative game server (server/server.js). Offline play
// never needs it; with it, Quick Play and Competitive search for humans first, Custom
// Games can be shared by code, and matches are simulated on the server (GDD 18.1).
import * as store from './store.js';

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
  return { name: A.name, accountId: A.id, code: A.friendCode, avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, card: store.publicCard() };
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
    ws.onopen = () => send({ t: 'hello', ...profile(), token: sessionStorage.getItem('atitt.token') || null });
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
    const off2 = on('error', (r) => { if (r.re === m.t) { done(); reject(new Error(r.msg)); } });
    const timer = setTimeout(() => { done(); reject(new Error('The server did not answer')); }, timeout);
    const done = () => { off1(); off2(); clearTimeout(timer); };
    if (!send(m)) { done(); reject(new Error('Not connected')); }
  });
}
