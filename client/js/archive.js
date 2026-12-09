// Match archive (GDD 2.4), kept on this device in IndexedDB: for each finished match, the
// public facts the Match Report shows (every participant's statistics and played cards,
// your deck), the complete event log behind its timeline and, for offline matches, the
// replay recording. Matches played on a server keep their replay there; this archive only
// notes where it is.
//
// Event logs and replays expire independently: the newest LOG_KEEP matches keep their
// report and timeline, the newest REPLAY_KEEP keep their replay, and bookmarked matches keep
// both (up to BOOKMARK_KEEP of them). Each match is three records sharing one id: a small
// meta entry (what pruning reads), the report with its log, and the recording.
const DB_NAME = 'atitt-archive', DB_VERSION = 1;
const META = 'meta', LOGS = 'logs', REPLAYS = 'replays';
export const LOG_KEEP = 60, REPLAY_KEEP = 15, BOOKMARK_KEEP = 100;

let dbp = null;
const mem = { [META]: new Map(), [LOGS]: new Map(), [REPLAYS]: new Map() }; // when IndexedDB is unavailable
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    let rq;
    try { rq = indexedDB.open(DB_NAME, DB_VERSION); } catch { resolve(null); return; }
    rq.onupgradeneeded = () => { const db = rq.result; for (const s of [META, LOGS, REPLAYS]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' }); };
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => resolve(null);
    rq.onblocked = () => resolve(null);
  });
  return dbp;
}
// One transaction over the given stores; fn issues its requests synchronously.
async function run(stores, mode, fn) {
  const db = await open();
  if (!db) return fn(null);
  return new Promise((resolve) => {
    let out;
    let t;
    try { t = db.transaction(stores, mode); } catch { resolve(null); return; }
    const got = (r, k) => { r.onsuccess = () => { out = out || {}; out[k] = r.result; }; };
    fn((s) => t.objectStore(s), got);
    t.oncomplete = () => resolve(out || null);
    t.onerror = t.onabort = () => resolve(null);
  });
}

// Store a finished match: rec is the report (with .log), replay the recording or null.
export async function save(meta, report, replay = null) {
  const m = { ...meta, replay: !!replay, replayGone: false };
  await run([META, LOGS, REPLAYS], 'readwrite', (os) => {
    if (!os) { mem[META].set(m.id, clone(m)); mem[LOGS].set(m.id, clone({ ...report, id: m.id })); if (replay) mem[REPLAYS].set(m.id, clone({ id: m.id, rec: replay })); return; }
    os(META).put(m);
    os(LOGS).put({ ...report, id: m.id });
    if (replay) os(REPLAYS).put({ id: m.id, rec: replay });
  });
  await prune();
}
export async function meta(id) {
  const r = await run([META], 'readonly', (os, got) => { if (!os) return; got(os(META).get(id), 'm'); });
  return r ? r.m || null : clone(mem[META].get(id)) || null;
}
// The report and log of one match, with its meta; null once it has expired.
export async function load(id) {
  const r = await run([META, LOGS], 'readonly', (os, got) => { if (!os) return; got(os(META).get(id), 'm'); got(os(LOGS).get(id), 'l'); });
  const m = r ? r.m : mem[META].get(id), l = r ? r.l : mem[LOGS].get(id);
  return m && l ? { meta: clone(m), report: clone(l) } : null;
}
export async function recording(id) {
  const r = await run([REPLAYS], 'readonly', (os, got) => { if (!os) return; got(os(REPLAYS).get(id), 'x'); });
  const x = r ? r.x : mem[REPLAYS].get(id);
  return x ? clone(x.rec) : null;
}
async function metas() {
  const r = await run([META], 'readonly', (os, got) => { if (!os) return; got(os(META).getAll(), 'all'); });
  return r ? r.all || [] : [...mem[META].values()].map(clone);
}
export async function bookmark(id, on) {
  const m = await meta(id);
  if (!m) return false;
  m.saved = !!on;
  await run([META], 'readwrite', (os) => { if (!os) { mem[META].set(id, clone(m)); return; } os(META).put(m); });
  await prune();
  return true;
}
export async function remove(id) {
  await run([META, LOGS, REPLAYS], 'readwrite', (os) => {
    if (!os) { for (const s of [META, LOGS, REPLAYS]) mem[s].delete(id); return; }
    for (const s of [META, LOGS, REPLAYS]) os(s).delete(id);
  });
}
// Newest first. Bookmarked matches are kept first; then logs and replays each keep their
// newest few. A replay that expires leaves its report in place, marked replayGone.
export async function prune() {
  const all = (await metas()).sort((a, b) => b.at - a.at);
  let marks = 0, logs = 0, reps = 0;
  const dropAll = [], dropReplay = [];
  for (const m of all) {
    if (m.saved && marks < BOOKMARK_KEEP) { marks++; continue; }
    if (logs >= LOG_KEEP) { dropAll.push(m.id); continue; }
    logs++;
    if (m.replay && ++reps > REPLAY_KEEP) { m.replay = false; m.replayGone = true; dropReplay.push(m); }
  }
  if (!dropAll.length && !dropReplay.length) return;
  await run([META, LOGS, REPLAYS], 'readwrite', (os) => {
    for (const id of dropAll) { if (!os) { for (const s of [META, LOGS, REPLAYS]) mem[s].delete(id); continue; } for (const s of [META, LOGS, REPLAYS]) os(s).delete(id); }
    for (const m of dropReplay) { if (!os) { mem[META].set(m.id, clone(m)); mem[REPLAYS].delete(m.id); continue; } os(META).put(m); os(REPLAYS).delete(m.id); }
  });
}
// Every archived match, for the History screen (newest first).
export async function list() { return (await metas()).sort((a, b) => b.at - a.at); }
