// A Tear in the Trinity: game server.
//
// Serves the web client and runs the optional online services:
//   - authoritative matches (GDD 18.1): the rules engine runs here, every command is
//     validated by it, and each seat receives only its authorised view and redacted events;
//   - Quick Play and Competitive matchmaking (GDD 6.7 / 20.19) with an accept step and
//     disclosed computer-controlled fill for players who allow it;
//   - Custom Game lobbies (GDD 6.4): public, friends-only or invite-only, joined by code;
//   - presence, friend requests, direct messages, match invitations and reports (GDD 05);
//   - in-match text chat, team pings and emotes, relayed but never stored (GDD 17.18);
//   - replays of finished matches (GDD 2.4), rebuilt here from each match's recording and
//     shown to its own players only, one authorised view at a time.
//
// Everything is held in memory. Restarting the server ends running matches; friends lists
// live on each player's device and simply reconnect. Offline play never needs this server.
//
//   PORT=8080 node server/server.js        (see README.md for the other settings)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createMatch, Game, viewFor, redactEvents } from '../shared/engine.js';
import { planTimer } from '../shared/timers.js';
import { validateDeck, listToDeck, deckToList, entryId, buildDeck, PERSONALITIES } from '../shared/decks.js';
import { aiCommand, STRENGTH_NAMES } from '../shared/ai.js';
import { makeProfile, quickGap, competitiveGap, aiFillTimes, QUICK_FILL_AT } from '../shared/opponents.js';
import { makeRng, randomSeed } from '../shared/rng.js';
import { summarizeMatch } from '../shared/progression.js';
import { recordGame, sealRecording, Replay, replayView, replayEvents, replayInfo } from '../shared/replay.js';
import * as C from '../shared/constants.js';
import { cleanLobbyRules, lobbyLines, isStandard, presetOf } from '../shared/variants.js';
import { seasonKey } from '../shared/quests.js';
import { campaignOf, campaignTargets, contribution } from '../shared/questSeason.js';
import { installParties } from './party.js';
import { installVoice } from './voice.js';
import { installSpectating, SPECTATORS } from './spectate.js';
import { installLadder, REGIONS } from './ladder.js';
import { installTournaments } from './tournament.js';
import { installOnlineDecks } from './onlineDecks.js';
import { installGifts } from './gifts.js';
import { installTrading } from './trading.js';
import { installRedeem } from './redeem.js';
import { makeDataStore } from './data.js';
import { installAnalytics } from './analytics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CFG = {
  port: +(process.env.PORT ?? 8080),
  host: process.env.HOST || '0.0.0.0',
  aiFillAfter: +(process.env.AI_FILL_SECONDS ?? 30), // Quick Play seconds before computer fill (20.19); Competitive windows scale with it
  newcomerFor: +(process.env.NEWCOMER_SECONDS ?? 12), // seconds Quick Play keeps new players among themselves
  acceptSeconds: +(process.env.ACCEPT_SECONDS ?? 15), // Match Found response window
  aiDelay: +(process.env.AI_DELAY_MS ?? 650),         // pause between computer actions so people can follow
  dropForfeit: 120 * 1000,                           // untimed matches: a seat gone this long concedes
  reconnectGrace: 10 * 60 * 1000,                    // a disconnected player's identity is kept this long
  finishedKeep: 5 * 60 * 1000,                       // finished matches stay available for late reconnects
  replayKeep: +(process.env.REPLAY_HOURS ?? 24) * 3600 * 1000, // replays of finished matches, in memory
  replayBookmarked: 7 * 24 * 3600 * 1000,            // ...longer while one of its players has bookmarked it
  replayMax: +(process.env.REPLAY_MAX ?? 300),       // at most this many replays are held at once
  quiet: !!process.env.QUIET,
  campaignPop: +(process.env.CAMPAIGN_POP ?? 25),     // the population a new Community Campaign's targets assume at least
  partyGrace: 10 * 60 * 1000,                        // a disconnected member keeps their place in a party this long
  // Voice chat: ICE servers (STUN/TURN) handed to browsers, as JSON. None by default: players on
  // the same network connect directly; across the internet, configure your own.
  // Spectating: how far behind the players spectators see the match, and how many may watch one.
  spectateDelay: Math.max(0, +(process.env.SPECTATE_DELAY_MS ?? 3000)),
  maxWatchers: Math.max(1, +(process.env.MAX_SPECTATORS ?? 16)),
  iceServers: (() => { try { const v = JSON.parse(process.env.ICE_SERVERS || '[]'); return Array.isArray(v) ? v.slice(0, 8) : []; } catch { return []; } })(),
  // A short message shown to players as they connect (Settings → General → Notifications → Announcements).
  // Quest templates switched off in an emergency (GDD 13.5.7), comma-separated template ids.
  // Players' open quests built on one are replaced at their next refresh; rewards already earned stay.
  questsOff: String(process.env.QUESTS_OFF || '').split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]{1,40}$/.test(s)).slice(0, 60),
  analyticsToken: String(process.env.ANALYTICS_TOKEN || '').trim(), // reads /internal/analytics (A.12); unset: no endpoint
  announcement: String(process.env.ANNOUNCEMENT || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 280),
  // Competitive standings: rated matches a player needs in a season before taking a position.
  ladderPlacement: Math.max(1, +(process.env.LADDER_PLACEMENT ?? 5)),
  // Where the standings and friend-code owners are saved: DATA_DIR, or server/data when the
  // server is started directly; DATA_DIR=off keeps them in memory only.
  dataDir: process.env.DATA_DIR === undefined ? null : /^(off|none|memory)$/i.test(process.env.DATA_DIR) ? '' : process.env.DATA_DIR,
  // Tournaments: how long players have to join a called match, the pause between rounds, how
  // far ahead a community tournament must be scheduled, and whether the official schedule runs.
  tourneyJoinMs: Math.max(5, +(process.env.TOURNEY_JOIN_SECONDS ?? 300)) * 1000,
  tourneyBreakMs: Math.max(0, +(process.env.TOURNEY_BREAK_SECONDS ?? 60)) * 1000,
  tourneyLeadMs: Math.max(0, +(process.env.TOURNEY_MIN_LEAD_MINUTES ?? 10)) * 60000,
  officialTournaments: !/^(off|no|false|0)$/i.test(process.env.OFFICIAL_TOURNAMENTS || ''),
  // Online Decks: the friend codes of the players who moderate published decks and comments.
  modCodes: new Set(String(process.env.MOD_CODES || '').toUpperCase().split(/[\s,;]+/).filter((x) => /^KW-\d{6}$/.test(x))),
  tourneyTick: 1000,
};
const log = (...a) => { if (!CFG.quiet) console.log(...a); };

// ---------------------------------------------------------------------------
// Static files: the page, the client, the shared rules modules and the rules reference.
// Nothing else.
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.md': 'text/markdown; charset=utf-8',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.flac': 'audio/flac', '.webm': 'audio/webm',
};
const PUBLIC = ['index.html', 'favicon.svg', 'sw.js', 'client/', 'shared/', 'docs/RULES.md'];

// The asset manifest (GDD 15.4): every public file with its size and SHA-256, so a browser can
// download the game for offline play, skip files it already holds and check them for damage.
// Hashes are kept per file and recomputed only when a file's size or time changes.
const hashCache = new Map(); // path -> { key, sha }
function listPublic() {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(ROOT, rel);
    let st;
    try { st = fs.statSync(abs); } catch { return; }
    if (st.isDirectory()) { for (const n of fs.readdirSync(abs).sort()) if (!n.startsWith('.')) walk(rel ? `${rel}/${n}` : n); return; }
    if (!st.isFile() || !MIME[path.extname(rel).toLowerCase()]) return;
    const key = `${st.size}:${st.mtimeMs}`;
    let h = hashCache.get(rel);
    if (!h || h.key !== key) { h = { key, sha: crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex') }; hashCache.set(rel, h); }
    out.push({ path: rel, size: st.size, sha: h.sha, media: /^audio\//.test(MIME[path.extname(rel).toLowerCase()]) || undefined });
  };
  for (const p of PUBLIC) walk(p.replace(/\/$/, ''));
  return out;
}
let manifestMemo = { at: 0, body: '' };
function assetManifest() {
  if (Date.now() - manifestMemo.at > 5000) {
    const files = listPublic();
    manifestMemo = { at: Date.now(), body: JSON.stringify({ v: 1, game: C.GAME_TITLE, rules: C.RULES_VERSION, files, total: files.reduce((n, f) => n + f.size, 0) }) };
  }
  return manifestMemo.body;
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://local').pathname).replace(/^\/+/, ''); } catch { res.writeHead(400); res.end(); return; }
  if (rel === '') rel = 'index.html';
  if (rel === 'asset-manifest.json') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : assetManifest());
    return;
  }
  // Internal usage counts (GDD A.12): only with the ANALYTICS_TOKEN, never from a player menu.
  if (rel === 'internal/analytics') {
    const auth = String(req.headers.authorization || '');
    const ok = !!CFG.analyticsToken && samePassword(auth, 'Bearer ' + CFG.analyticsToken);
    if (!ok) { res.writeHead(404); res.end(); return; }
    let from = null;
    try { const f = new URL(req.url, 'http://local').searchParams.get('from'); if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) from = f; } catch { /* ignore */ }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ game: C.GAME_TITLE, days: ANALYTICS.summary(from) }));
    return;
  }
  if (rel === 'health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, game: C.GAME_TITLE, rules: C.RULES_VERSION, online: onlineCount(), matches: matches.size, lobbies: lobbies.size, queued: queue.length }));
    return;
  }
  // Check the resolved path, so "client/../server/server.js" cannot escape the public folders.
  const file = path.resolve(ROOT, rel);
  const norm = path.relative(ROOT, file).split(path.sep).join('/');
  const allowed = !rel.includes('\0') && !norm.startsWith('..') && PUBLIC.some((p) => (p.endsWith('/') ? norm.startsWith(p) : norm === p));
  if (!allowed) { res.writeHead(404); res.end('Not found'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    // A validator, so an unchanged file is never sent twice (15.4): browsers revalidate and get 304.
    const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', etag };
    if (norm === 'sw.js') head['service-worker-allowed'] = '/';
    if (!req.headers.range && req.headers['if-none-match'] === etag) { res.writeHead(304, { etag, 'cache-control': 'no-cache' }); res.end(); return; }
    // Text files go compressed (brotli, else gzip), each version compressed once and kept.
    const enc = !req.headers.range && COMPRESSIBLE.test(file) && st.size > 1024 ? pickEncoding(req.headers['accept-encoding']) : null;
    if (enc) {
      head.vary = 'accept-encoding';
      compressed(file, etag, enc).then((buf) => {
        head['content-encoding'] = enc; head['content-length'] = buf.length; delete head['accept-ranges'];
        res.writeHead(200, head); res.end(req.method === 'HEAD' ? undefined : buf);
      }, () => { if (!res.headersSent) { res.writeHead(500); res.end(); } });
      return;
    }
    // Byte ranges, so recorded Radio audio can seek (browsers request media in ranges).
    let start = 0, end = st.size - 1, status = 200;
    const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (r && (r[1] || r[2])) {
      if (r[1]) { start = +r[1]; if (r[2]) end = Math.min(+r[2], end); } else start = Math.max(0, st.size - +r[2]);
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); res.end(); return; }
      status = 206;
      head['content-range'] = `bytes ${start}-${end}/${st.size}`;
    }
    head['content-length'] = end - start + 1;
    res.writeHead(status, head);
    if (req.method === 'HEAD' || end < start) { res.end(); return; }
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  });
}

const COMPRESSIBLE = /\.(?:js|mjs|css|html|json|svg|md|txt)$/i;
function pickEncoding(accept) {
  const a = String(accept || '');
  return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null;
}
const packed = new Map(); // file -> { etag, br?: Promise<Buffer>, gzip?: Promise<Buffer> }
function compressed(file, etag, enc) {
  let e = packed.get(file);
  if (!e || e.etag !== etag) { e = { etag }; packed.set(file, e); }
  if (!e[enc]) {
    e[enc] = fs.promises.readFile(file).then((raw) => new Promise((ok, no) => {
      const done = (err, out) => (err ? no(err) : ok(out));
      if (enc === 'br') zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }, done);
      else zlib.gzip(raw, { level: 9 }, done);
    }));
    e[enc].catch(() => { if (packed.get(file) === e) delete e[enc]; });
  }
  return e[enc];
}

// ---------------------------------------------------------------------------
// Connections and identity
// ---------------------------------------------------------------------------
const CODE_RE = /^KW-\d{6}$/;
const STATUSES = new Set(['online', 'away', 'dnd', 'invisible']);
const clients = new Map();       // client id -> record (kept for a while after disconnecting)
const tokens = new Map();        // reconnect token -> client id
const byCode = new Map();        // friend code -> client id
const codeOwner = new Map();     // friend code -> the account that first used it on this server
const pendingSocial = new Map(); // friend code -> messages kept until that player connects
const rid = (n = 9) => crypto.randomBytes(n).toString('base64url');
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '').trim().slice(0, max) : '');
const onlineCount = () => { let n = 0; for (const c of clients.values()) if (c.ws) n++; return n; };

function newClient() {
  const c = {
    id: 'p-' + rid(6), token: rid(18), ws: null, accountId: null, code: null,
    profile: { name: 'Wanderer', avatar: null, title: null, banner: null, frame: null },
    status: 'online', activity: null, watch: new Set(), blocked: new Set(), favs: new Set(), privacy: cleanPrivacy(null),
    lobby: null, party: null, entry: null, found: null, last: Date.now(), rate: { t: 0, n: 0 }, dmRate: { t: 0, n: 0 },
  };
  clients.set(c.id, c);
  tokens.set(c.token, c.id);
  return c;
}
function send(c, m) { if (c && c.ws && c.ws.readyState === 1) { try { c.ws.send(JSON.stringify(m)); } catch { /* closing */ } } }
function error(c, re, msg, code = null) { send(c, code ? { t: 'error', re, msg, code } : { t: 'error', re, msg }); }
function allow(bucket, max, windowMs) {
  const now = Date.now();
  if (now - bucket.t > windowMs) { bucket.t = now; bucket.n = 0; }
  return ++bucket.n <= max;
}
// What other players may see. Account ids and tokens never leave the server.
function publicProfile(c) { return { code: c.code, name: c.profile.name, avatar: c.profile.avatar, title: c.profile.title, banner: c.profile.banner, frame: c.profile.frame }; }
function cleanProfile(m) {
  const name = str(m.name, 20);
  return { name: name.length >= 2 ? name : 'Wanderer', avatar: str(m.avatar, 40) || null, title: str(m.title, 40) || null, banner: str(m.banner, 40) || null, frame: str(m.frame, 40) || null, card: cleanCard(m.card) };
}
// The public Player Card shown in matches (GDD 17.18): level, featured Identity,
// affiliation, showcased Awards and ratings. Only well-formed values pass.
function cleanCard(c) {
  if (!c || typeof c !== 'object') return null;
  const level = Number.isInteger(c.level) && c.level >= 1 && c.level <= 100000 ? c.level : null;
  const featured = typeof c.featured === 'string' && /^[A-Z]{2}-\d{3}$/.test(c.featured) ? c.featured : null;
  const faction = typeof c.faction === 'string' && C.FACTIONS.includes(c.faction) ? c.faction : null;
  const showcase = Array.isArray(c.showcase) ? c.showcase.filter((x) => typeof x === 'string' && /^[A-Za-z0-9-]{2,24}$/.test(x)).slice(0, 4) : [];
  const rating = {};
  if (c.rating && typeof c.rating === 'object') for (const f of C.FORMAT_IDS) if (Number.isInteger(c.rating[f]) && c.rating[f] >= 0 && c.rating[f] < 10000) rating[f] = c.rating[f];
  // Career totals (2.1): public matches, victories, draws and Awards earned, shown to visitors
  // only at the owner's statistics visibility.
  const n = (v) => (Number.isInteger(v) && v >= 0 && v < 1e7 ? v : 0);
  const career = c.career && typeof c.career === 'object' ? { matches: n(c.career.matches), wins: n(c.career.wins), draws: n(c.career.draws), awards: n(c.career.awards) } : null;
  return career ? { level, featured, faction, showcase, rating, career } : { level, featured, faction, showcase, rating };
}
// A player's privacy choices (GDD 4.9), enforced here: other players receive only what is allowed.
const SEE = ['public', 'friends', 'private'], WHO = ['friends', 'favorites', 'nobody'], REQ = ['everyone', 'recent', 'nobody'], VINV = ['everyone', 'friends', 'nobody'];
function cleanPrivacy(p) {
  const o = p && typeof p === 'object' ? p : {};
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  return { card: pick(o.card, SEE, 'public'), stats: pick(o.stats, SEE, 'public'), invites: pick(o.invites, WHO, 'friends'), dms: pick(o.dms, WHO, 'friends'), requests: pick(o.requests, REQ, 'everyone'), watch: pick(o.watch, WHO, 'friends'), voiceInvites: pick(o.voiceInvites, VINV, 'friends') };
}
// May `from` reach `to` this way ('invites' or 'dms')? Friends only, favourites, or nobody.
function reachable(to, from, kind) {
  const pref = (to.privacy || {})[kind] || 'friends';
  if (pref === 'nobody') return false;
  if (!mutual(to, from)) return false;
  return pref !== 'favorites' || to.favs.has(from.code);
}
const clientByCode = (code) => { const id = byCode.get(code); return id ? clients.get(id) : null; };

function hello(ws, m) {
  const accountId = str(m.accountId, 64) || null;
  let c = typeof m.token === 'string' && tokens.has(m.token) ? clients.get(tokens.get(m.token)) : null;
  if (c && c.accountId && accountId && c.accountId !== accountId) c = null; // a token belongs to one account
  if (c && c.ws && c.ws !== ws) { const old = c.ws; c.ws = null; try { old.close(4000, 'Connected elsewhere'); } catch { /* ignore */ } }
  if (!c) c = newClient();
  c.ws = ws;
  ws.cid = c.id;
  c.addr = ws.addr || null;
  c.accountId = accountId;
  c.profile = cleanProfile(m);
  c.privacy = cleanPrivacy(m.privacy);
  c.region = REGIONS.includes(m.region) ? m.region : null;
  c.last = Date.now();
  // A friend code belongs to the first account that used it while this server runs, so a
  // code someone shared cannot be claimed by another player to read their messages.
  const code = typeof m.code === 'string' && CODE_RE.test(m.code) ? m.code : null;
  const owner = code ? codeOwner.get(code) : null;
  if (code && (!owner || owner === (accountId || c.id))) {
    if (!owner && accountId) DATA.later('codes', savedCodes);
    codeOwner.set(code, accountId || c.id); c.code = code; byCode.set(code, c.id);
  } else c.code = null;
  send(c, { t: 'welcome', id: c.id, token: c.token, game: C.GAME_TITLE, rules: C.RULES_VERSION, online: onlineCount(), social: !!c.code, announcement: CFG.announcement || undefined, questsOff: CFG.questsOff.length ? CFG.questsOff : undefined });
  if (code && !c.code) error(c, 'hello', 'Your friend code is already in use on this server, so friend features are off for this connection.');
  if (c.code) {
    const q = pendingSocial.get(c.code);
    if (q) { pendingSocial.delete(c.code); for (const msg of q) send(c, msg); }
    announce(c);
  }
  PARTY.hello(c);
  LADDER.sync(c);
  TOURNEY.hello(c);
  DECKS.touch(c);
  GIFTS.hello(c);
  TRADING.hello(c);
  REDEEM.hello(c);
  log(`[server] ${c.profile.name} connected (${onlineCount()} online)`);
}

function onClose(ws) {
  const c = clients.get(ws.cid);
  if (!c || c.ws !== ws) return;
  c.ws = null;
  c.last = Date.now();
  leaveQueue(c, 'You disconnected.', `${c.profile.name} disconnected, so your party left the queue.`);
  if (c.found) foundFail(c.found, [c.id], 'A player disconnected.');
  if (c.lobby) awayFromLobby(c);
  PARTY.closed(c);
  VOICE.closed(c);
  SPECT.closed(c);
  for (const M of matches.values()) {
    const i = M.seats.findIndex((S) => S.kind === 'human' && S.cid === c.id);
    if (i >= 0 && !M.over) dropped(M, i);
  }
  announce(c);
  log(`[server] ${c.profile.name} disconnected (${onlineCount()} online)`);
}

// ---------------------------------------------------------------------------
// Presence and friends (GDD 05). Presence is shared only between mutual friends: both
// players list each other in friends.watch. Blocks always win.
// ---------------------------------------------------------------------------
const mutual = (a, b) => !!(a && b && a.code && b.code && a.watch.has(b.code) && b.watch.has(a.code) && !a.blocked.has(b.code) && !b.blocked.has(a.code));
function presenceOf(c) {
  const online = !!(c.ws && c.status !== 'invisible');
  // watch: the match this player's friends may spectate (each viewer is checked again on joining).
  return { code: c.code, online, status: online ? c.status : 'offline', activity: online ? c.activity : null, party: online ? PARTY.presence(c) : null, watch: online ? SPECT.watchable(c) : null };
}
function announce(c) {
  if (!c.code) return;
  const p = presenceOf(c);
  for (const o of clients.values()) if (o !== c && o.ws && mutual(c, o)) send(o, { t: 'presence', ...p });
}
// Deliver now, or keep (bounded) until the player connects.
function deliver(code, msg) {
  const c = clientByCode(code);
  if (c && c.ws) { send(c, msg); return; }
  const q = pendingSocial.get(code) || [];
  q.push(msg);
  if (q.length > 50) q.shift();
  pendingSocial.set(code, q);
}
function unqueueSocial(code, pred) {
  const q = pendingSocial.get(code);
  if (!q) return;
  const left = q.filter((x) => !pred(x));
  if (left.length) pendingSocial.set(code, left); else pendingSocial.delete(code);
}
const needCode = (c, re) => { if (c.code) return true; error(c, re, 'Friend features need a valid friend code on this server.'); return false; };

// ---------------------------------------------------------------------------
// Community Campaigns (GDD 13.5.1 / 13.5.5): the season's counter, from validated
// contributions only, those of eligible Quick Play and Competitive matches this server ran,
// each capped per match. The stage targets scale to participation and are frozen when the
// season's campaign first opens here. Totals are kept in memory, like replays.
// ---------------------------------------------------------------------------
const campaigns = new Map(); // season key -> { key, id, total, people, targets, pop }
let campaignPopSeen = 0;      // participants of the last campaign this server ran
function campaignNow(now = Date.now()) {
  const sk = seasonKey(now);
  let K = campaigns.get(sk);
  if (!K) {
    for (const [k, old] of campaigns) if (k !== sk) { campaignPopSeen = Math.max(campaignPopSeen, old.people.size); campaigns.delete(k); }
    const pop = Math.max(CFG.campaignPop, campaignPopSeen);
    K = { key: sk, id: campaignOf(sk).id, total: 0, people: new Set(), targets: campaignTargets(campaignOf(sk), pop), pop };
    campaigns.set(sk, K);
  }
  return K;
}
// One seat's final summary adds to the campaign once.
function contribute(M, seat, sum) {
  if (!M.contributed) M.contributed = new Set();
  if (M.contributed.has(seat) || !sum) return;
  M.contributed.add(seat);
  const K = campaignNow();
  const n = contribution(campaignOf(K.key), sum);
  if (n <= 0) return;
  const S = M.seats[seat];
  K.total += n;
  K.people.add(S.acct || S.cid);
}
const campaignView = (K) => ({ t: 'campaign', key: K.key, id: K.id, total: K.total, participants: K.people.size, targets: [...K.targets] });

const HANDLERS = {
  ping(c, m) { send(c, { t: 'pong', at: Date.now(), q: typeof m.q === 'number' ? m.q : null }); },

  // The season's Community Campaign totals (the quest screen asks while it is open).
  'campaign.get'(c) {
    if (!allow(c.campaignRate || (c.campaignRate = { t: 0, n: 0 }), 20, 10000)) return error(c, 'campaign.get', 'Too many requests: try again shortly.');
    send(c, campaignView(campaignNow()));
  },

  // A changed name, portrait, Player Card or privacy choice while connected.
  profile(c, m) {
    if (!allow(c.profileRate || (c.profileRate = { t: 0, n: 0 }), 10, 10000)) return;
    c.profile = cleanProfile(m);
    c.privacy = cleanPrivacy(m.privacy);
    c.region = REGIONS.includes(m.region) ? m.region : null;
    PARTY.changed(c);
    SPECT.privacyChanged(c);
    LADDER.touch(c);
    DECKS.touch(c);
    GIFTS.named(c);
  },

  presence(c, m) {
    const status = STATUSES.has(m.status) ? m.status : c.status;
    const activity = m.activity == null ? null : str(m.activity, 80) || null;
    if (status === c.status && activity === c.activity) return; // nothing new to relay
    c.status = status;
    c.activity = activity;
    announce(c);
    PARTY.changed(c);
  },

  'friends.watch'(c, m) {
    const codes = Array.isArray(m.codes) ? m.codes.filter((x) => typeof x === 'string' && CODE_RE.test(x)).slice(0, 500) : [];
    const blocked = Array.isArray(m.blocked) ? m.blocked.filter((x) => typeof x === 'string' && CODE_RE.test(x)).slice(0, 500) : [];
    const favs = Array.isArray(m.favs) ? m.favs.filter((x) => typeof x === 'string' && CODE_RE.test(x)).slice(0, 500) : [];
    c.watch = new Set(codes);
    c.blocked = new Set(blocked);
    c.favs = new Set(favs);
    VOICE.touch(c);
    LADDER.touch(c);
    DECKS.touch(c);
    GIFTS.touch(c);
    TRADING.touch(c);
    send(c, { t: 'presence.list', players: codes.map((code) => { const o = clientByCode(code); return o && mutual(c, o) ? presenceOf(o) : { code, online: false, status: 'offline', activity: null }; }) });
    announce(c);
  },

  'friend.request'(c, m) {
    if (!needCode(c, m.t)) return;
    const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
    if (!CODE_RE.test(code)) return error(c, m.t, 'Friend codes look like KW-123456.');
    if (code === c.code) return error(c, m.t, 'That is your own friend code.');
    const target = clientByCode(code);
    if (!target && !codeOwner.has(code)) return error(c, m.t, 'No player with that code has connected to this server yet.');
    if (target && target.privacy.requests === 'nobody' && !target.blocked.has(c.code)) return error(c, m.t, 'That player is not accepting friend requests.');
    // A block is never revealed: the request is acknowledged but not delivered.
    if (!(target && target.blocked.has(c.code))) {
      unqueueSocial(code, (x) => x.t === 'friend.requested' && x.from.code === c.code);
      deliver(code, { t: 'friend.requested', from: publicProfile(c) });
    }
    send(c, { t: 'friend.request.ok', profile: target ? publicProfile(target) : { code, name: code } });
  },

  'friend.respond'(c, m) {
    if (!needCode(c, m.t) || typeof m.code !== 'string' || !CODE_RE.test(m.code)) return;
    unqueueSocial(c.code, (x) => x.t === 'friend.requested' && x.from.code === m.code);
    if (m.accept) deliver(m.code, { t: 'friend.accepted', by: publicProfile(c) }); // declines are never announced
  },

  'friend.cancel'(c, m) {
    if (!needCode(c, m.t) || typeof m.code !== 'string' || !CODE_RE.test(m.code)) return;
    unqueueSocial(m.code, (x) => x.t === 'friend.requested' && x.from.code === c.code);
    const t = clientByCode(m.code);
    if (t && t.ws) send(t, { t: 'friend.cancelled', from: c.code });
  },

  'friend.remove'(c, m) {
    if (!needCode(c, m.t) || typeof m.code !== 'string' || !CODE_RE.test(m.code)) return;
    c.watch.delete(m.code);
    deliver(m.code, { t: 'friend.removed', from: c.code });
  },

  dm(c, m) {
    if (!needCode(c, m.t)) return;
    const text = str(m.text, 400);
    if (!text) return error(c, m.t, 'Write a message first.');
    if (!allow(c.dmRate, 8, 10000)) return error(c, m.t, 'You are sending messages too quickly.');
    const t = typeof m.to === 'string' ? clientByCode(m.to) : null;
    if (!t || !t.ws || t.status === 'invisible') return error(c, m.t, 'That friend is offline. Messages are delivered while you are both online.');
    if (!t.watch.has(c.code) || !c.watch.has(t.code)) return error(c, m.t, 'Messages can only be sent between friends.');
    if (!t.blocked.has(c.code) && !reachable(t, c, 'dms')) return error(c, m.t, 'That friend is not accepting messages right now.');
    if (!t.blocked.has(c.code)) send(t, { t: 'dm', from: c.code, text });
    send(c, { t: 'dm.ok', to: t.code });
  },

  invite(c, m) {
    if (!needCode(c, m.t)) return;
    const L = typeof m.lobby === 'string' ? lobbies.get(m.lobby) : null;
    if (!L || !L.slots.some((s) => s.kind === 'human' && s.id === c.id)) return error(c, m.t, 'Invitations need a lobby you are in.');
    const t = typeof m.to === 'string' ? clientByCode(m.to) : null;
    if (!t || !t.ws || !mutual(c, t)) return error(c, m.t, 'That friend is not online.');
    if (!reachable(t, c, 'invites')) return error(c, m.t, 'That friend is not accepting invitations right now.');
    L.invited.add(t.code);
    send(t, { t: 'invite', from: publicProfile(c), lobby: L.code, format: L.format });
    send(c, { t: 'invite.ok', to: t.code });
  },

  // Report a Problem (GDD 17.18 Menu): a player's description and the match facts, logged
  // for the operator. No account data or hidden match information is included.
  problem(c, m) {
    if (!allow(c.problemRate || (c.problemRate = { t: 0, n: 0 }), 3, 10 * 60 * 1000)) return error(c, m.t, 'Please wait before sending another report.');
    const r = m.report && typeof m.report === 'object' ? m.report : {};
    const num = (v) => (Number.isInteger(v) && v >= 0 && v < 1e6 ? v : 0);
    console.log(`[problem] ${new Date().toISOString()} ${c.code || c.id} · ${str(r.mode, 20)} ${str(r.format, 8)} · rules ${str(r.rules, 16)} · round ${num(r.round)} turn ${num(r.turn)} ${str(r.phase, 12)} · ${str(r.text, 1000) || 'no description'}`);
    send(c, { t: 'problem.ok' });
  },
  report(c, m) {
    const code = typeof m.code === 'string' && CODE_RE.test(m.code) ? m.code : null;
    if (!code) return;
    // Moderation log: who reported whom and why. No message content is stored.
    console.log(`[report] ${new Date().toISOString()} ${c.code || c.id} reported ${code}${m.match ? ` in match ${str(m.match, 64)}` : ''}: ${str(m.reason, 200) || 'no reason given'}`);
    send(c, { t: 'report.ok' });
  },

  // --- matchmaking ---------------------------------------------------------
  queue(c, m) {
    if (!['quick', 'competitive'].includes(m.mode)) return error(c, m.t, 'Unknown queue.');
    const formats = Array.isArray(m.formats) ? [...new Set(m.formats.filter((f) => C.FORMATS[f]))] : [];
    if (!formats.length) return error(c, m.t, 'Choose at least one format.');
    const deck = deckFrom(m.deck);
    if (!deck.ok) return error(c, m.t, deck.msg);
    if (c.lobby) leaveLobby(c, 'left');
    // Widening a search (6.7) adds formats and keeps the player's place in the queue.
    const kept = m.widen === true && c.entry && !c.entry.members && c.entry.mode === m.mode ? c.entry.since : null;
    leaveQueue(c);
    if (c.found) return error(c, m.t, 'A match was just found for you: answer it first.');
    const ratings = {};
    for (const f of formats) { const r = m.ratings && +m.ratings[f]; ratings[f] = queueRating(c, m.mode, f, Number.isFinite(r) ? Math.max(0, Math.min(4000, r)) : 1000); }
    c.entry = { cid: c.id, mode: m.mode, formats, deck: deck.list, deckName: str(m.deckName, 40) || 'Deck', aiFill: m.aiFill !== false, newcomer: m.mode === 'quick' && m.newcomer === true, ratings, adaptive: adaptiveTargets(m.adaptive, formats), since: kept || Date.now() };
    queue.push(c.entry);
    send(c, { t: 'queued', mode: m.mode, formats, humansAhead: queue.filter((e) => e !== c.entry && e.mode === m.mode).length, estimate: waitEstimate(m.mode) });
  },
  unqueue(c) {
    if (c.found) foundFail(c.found, [c.id], 'A player cancelled.');
    leaveQueue(c, null, `${c.profile.name} cancelled the search, so your party left the queue.`);
  },
  'match.accept'(c, m) {
    const F = c.found;
    if (!F || F.id !== m.id) return;
    if (!m.accept) { foundFail(F, [c.id], 'A player declined.'); return; }
    F.accepted.add(c.id);
    if (F.accepted.size === F.humans) startQueued(F);
  },

  // --- Custom Game lobbies ---------------------------------------------------
  'lobby.list'(c) {
    const list = [...lobbies.values()].filter((L) => L.visibility === 'public' || (L.visibility === 'friends' && friendOfHost(L, c))).map((L) => {
      const host = clients.get(L.host);
      const std = isStandard(L.rules.custom, L.rules.restrict);
      const p = presetOf(L.rules.custom, L.rules.restrict);
      return {
        code: L.code, name: L.name, format: L.format, host: host ? host.profile.name : '?', filled: L.slots.filter((s) => s.kind !== 'open').length, capacity: L.slots.length,
        rules: std && L.rules.timers === 'standard' && L.rules.first === 'random' ? 'standard' : 'modified', preset: std ? null : p ? p.name : null, lines: lobbyLines(L.rules, L.format),
        password: !!L.password, friends: friendOfHost(L, c), visibility: L.visibility, teams: L.teams,
      };
    });
    send(c, { t: 'lobbies', list, live: SPECT.liveGames(c) });
  },
  'lobby.create'(c, m) {
    const fmt = C.FORMATS[m.format];
    if (!fmt) return error(c, m.t, 'Unknown format.');
    if (c.lobby) leaveLobby(c, 'left');
    leaveQueue(c);
    const kinds = Array.isArray(m.slots) ? m.slots.slice(0, fmt.players) : [];
    while (kinds.length < fmt.players) kinds.push({ kind: 'open' });
    let hostSeat = kinds.findIndex((s) => s && s.kind === 'me');
    if (hostSeat < 0) hostSeat = 0;
    const rand = makeRng(randomSeed());
    const used = new Set();
    const L = {
      code: lobbyCode(), name: str(m.name, 32) || `${c.profile.name}'s game`, format: m.format,
      visibility: ['invite', 'friends', 'public'].includes(m.visibility) ? m.visibility : 'invite',
      password: str(m.password, 24) || '', teams: m.teams === 'random' ? 'random' : 'manual',
      spectators: SPECTATORS.includes(m.spectators) ? m.spectators : 'friends',
      rules: cleanLobbyRules(m.rules), host: c.id, invited: new Set(), members: new Set([c.id]), created: Date.now(),
      slots: kinds.map((s, i) => (i === hostSeat ? humanSlot(c) : s && s.kind === 'ai' ? aiSlot(rand, used, s.skill, s.persona) : { kind: 'open' })),
    };
    lobbies.set(L.code, L);
    c.lobby = L.code;
    broadcastLobby(L);
  },
  'lobby.join'(c, m) {
    const L = typeof m.code === 'string' ? lobbies.get(m.code.trim().toUpperCase()) : null;
    if (!L) return typeof m.code === 'string' && SPECT.byLobby(m.code.trim().toUpperCase()) ? error(c, m.t, 'That game has already started.', 'started') : error(c, m.t, 'No lobby with that code is open.');
    if (rejoin(c, L)) return;
    const host = clients.get(L.host);
    if (host && c.code && host.blocked.has(c.code)) return error(c, m.t, 'You cannot join this lobby.');
    const fromParty = !!(L.partyIds && L.partyIds.has(c.id));
    if (L.visibility === 'friends' && !friendOfHost(L, c) && !fromParty) return error(c, m.t, 'This lobby is for the host’s friends.');
    // Invited friends and party members never need the password.
    if (L.password && !(c.code && L.invited.has(c.code)) && !fromParty) {
      if (!allow(c.pwRate || (c.pwRate = { t: 0, n: 0 }), 6, 60000)) return error(c, m.t, 'Too many attempts. Wait a minute, then try again.');
      if (typeof m.password !== 'string' || !m.password) return error(c, m.t, 'This lobby needs a password.', 'password');
      if (!samePassword(m.password, L.password)) return error(c, m.t, 'That password is not right.', 'password');
    }
    takeSeat(c, L, m.t);
  },
  // Back to a lobby after its match (GDD 6.4 rematch): the lobby reopens under its code with
  // its settings and computer opponents; the first participant back hosts it.
  'lobby.rematch'(c, m) {
    const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
    const R = rematches.get(code);
    const L = lobbies.get(code);
    if (L) {
      if (rejoin(c, L)) return;
      if (!(R && R.members.has(c.id)) && !L.members.has(c.id)) return error(c, m.t, 'Join this lobby with its code instead.');
      return takeSeat(c, L, m.t);
    }
    if (!R || !R.members.has(c.id) || R.until < Date.now()) return error(c, m.t, 'That lobby has closed. Create a new game to play again.');
    if (c.lobby) leaveLobby(c, 'left');
    leaveQueue(c);
    const rand = makeRng(randomSeed());
    const N = {
      ...R.cfg, code, host: c.id, invited: new Set(R.invited), members: new Set(R.members), created: Date.now(),
      slots: R.cfg.slots.map((s) => (s.kind === 'ai' ? aiSlot(rand, new Set(), s.skill, s.persona, s) : { kind: 'open', was: s.was || null })),
    };
    lobbies.set(code, N);
    rematches.delete(code);
    takeSeat(c, N, m.t);
  },
  'lobby.leave'(c) { if (c.lobby) leaveLobby(c, 'left'); },
  'lobby.update'(c, m) {
    const L = hostedLobby(c, m.t);
    if (!L) return;
    let material = false;
    if (typeof m.name === 'string') L.name = str(m.name, 32) || L.name;
    if (['invite', 'friends', 'public'].includes(m.visibility)) L.visibility = m.visibility;
    if (typeof m.password === 'string') L.password = str(m.password, 24) || '';
    if (SPECTATORS.includes(m.spectators)) L.spectators = m.spectators;
    if ((m.teams === 'random' || m.teams === 'manual') && m.teams !== L.teams) { L.teams = m.teams; material = true; }
    if (m.rules && typeof m.rules === 'object') {
      const next = cleanLobbyRules(m.rules);
      if (JSON.stringify(next) !== JSON.stringify(L.rules)) { L.rules = next; material = true; }
    }
    if (typeof m.format === 'string' && m.format !== L.format) {
      const fmt = C.FORMATS[m.format];
      if (!fmt) return error(c, m.t, 'Unknown format.');
      const humans = L.slots.filter((s) => s.kind === 'human');
      if (humans.length > fmt.players) return error(c, m.t, `${fmt.name} has ${fmt.players} seats and ${humans.length} players are here.`);
      const slots = [...humans];
      for (const s of L.slots) if (s.kind === 'ai' && slots.length < fmt.players) slots.push(s);
      while (slots.length < fmt.players) slots.push({ kind: 'open' });
      L.slots = slots;
      L.format = m.format;
      material = true;
    }
    if (material) unready(L, null, 'The host changed the format, teams or rules. Check them, then ready again.');
    broadcastLobby(L);
  },
  'lobby.slot'(c, m) {
    const L = hostedLobby(c, m.t);
    if (!L) return;
    const s = L.slots[m.i];
    if (!s || s.kind === 'human') return error(c, m.t, 'That seat is taken by a player.');
    L.slots[m.i] = m.kind === 'ai' ? aiSlot(makeRng(randomSeed()), new Set(L.slots.map((x) => x.name)), m.skill, m.persona) : { kind: 'open' };
    broadcastLobby(L);
  },
  // Team assignment: the host swaps two seats; players who move must ready again.
  'lobby.move'(c, m) {
    const L = hostedLobby(c, m.t);
    if (!L) return;
    const i = m.i, j = m.j;
    if (!Number.isInteger(i) || !Number.isInteger(j) || i === j || !L.slots[i] || !L.slots[j]) return error(c, m.t, 'Those seats cannot be swapped.');
    [L.slots[i], L.slots[j]] = [L.slots[j], L.slots[i]];
    unready(L, [L.slots[i], L.slots[j]], 'The host moved you to another seat. Ready again when you are set.');
    broadcastLobby(L);
  },
  'lobby.host'(c, m) {
    const L = hostedLobby(c, m.t);
    if (!L) return;
    const s = L.slots[m.i];
    if (!s || s.kind !== 'human' || s.id === c.id || s.away) return error(c, m.t, 'Choose a player who is here.');
    L.host = s.id;
    const o = clients.get(s.id);
    notice(L, `${o ? o.profile.name : 'A player'} is now the host.`);
    broadcastLobby(L);
  },
  'lobby.kick'(c, m) {
    const L = hostedLobby(c, m.t);
    if (!L) return;
    const s = L.slots[m.i];
    if (!s || s.kind !== 'human' || s.id === c.id) return;
    const o = clients.get(s.id);
    L.slots[m.i] = { kind: 'open' };
    L.members.delete(s.id);
    if (o) { o.lobby = null; send(o, { t: 'lobby.closed', reason: 'The host removed you from the lobby.' }); }
    broadcastLobby(L);
  },
  'lobby.ready'(c, m) {
    const L = c.lobby ? lobbies.get(c.lobby) : null;
    const s = L && L.slots.find((x) => x.kind === 'human' && x.id === c.id);
    if (!s) return error(c, m.t, 'You are not in a lobby.');
    if (m.ready) {
      const deck = deckFrom(m.deck, L.rules.restrict);
      if (!deck.ok) return error(c, m.t, deck.msg);
      s.deck = deck.list;
      s.deckName = str(m.deckName, 40) || 'Deck';
    }
    s.ready = !!m.ready && !!s.deck;
    broadcastLobby(L);
  },
  'lobby.start'(c, m) {
    const L = hostedLobby(c, m.t);
    if (!L) return;
    if (!canStart(L)) return error(c, m.t, 'Every seat needs a ready player or a computer opponent.');
    startLobby(L);
  },

  // --- matches ---------------------------------------------------------------
  act(c, m) {
    const M = typeof m.matchId === 'string' ? matches.get(m.matchId) : null;
    const reply = (res) => send(c, { t: 'act.result', matchId: m.matchId, id: m.cmd && m.cmd.id, res });
    if (!M) return reply({ ok: false, msg: 'That match is no longer running.' });
    const seat = M.seats.findIndex((S) => S.kind === 'human' && S.cid === c.id);
    if (seat < 0) return reply({ ok: false, msg: 'You are not playing in this match.' });
    const cmd = m.cmd;
    if (!cmd || typeof cmd !== 'object' || typeof cmd.t !== 'string' || cmd.t === 'timeout') return reply({ ok: false, msg: 'Unknown command.' });
    if (M.over) return reply({ ok: false, msg: 'The match is over.' });
    const d = M.G.decision();
    if (cmd.t !== 'surrender' && (!d || d.p !== seat)) return reply({ ok: false, msg: d ? `Waiting for ${M.G.pname(d.p)}.` : 'The match is over.' });
    const res = M.G.act(seat, cmd);
    reply(res);
    if (res.ok && !res.duplicate) { flush(M); armTimer(M, seat); runAi(M); }
  },
  'match.resume'(c, m) {
    const M = typeof m.matchId === 'string' ? matches.get(m.matchId) : null;
    if (!M) return error(c, m.t, 'That match is no longer running.');
    const seat = M.seats.findIndex((S) => S.kind === 'human' && S.cid === c.id);
    if (seat < 0) return error(c, m.t, 'You are not playing in this match.');
    const S = M.seats[seat];
    if (S.left) { S.left = false; VOICE.refresh('party:'); }
    if (S.dropTimer) { clearTimeout(S.dropTimer); S.dropTimer = null; }
    if (M.over) send(c, { t: 'match.events', matchId: M.id, events: [], view: seatView(M, seat), step: M.rec.cmds.length, deadline: null, summary: summaryFor(M, seat) });
    else send(c, { t: 'match.state', matchId: M.id, view: seatView(M, seat), step: M.rec.cmds.length, deadline: deadlineFor(M) });
    SPECT.resumed(c, M);
  },
  'match.leave'(c, m) {
    const M = typeof m.matchId === 'string' ? matches.get(m.matchId) : null;
    if (!M) return;
    const S = M.seats.find((x) => x.kind === 'human' && x.cid === c.id);
    if (!S) return SPECT.leave(c, M);
    S.left = true; VOICE.refresh('match:' + M.id); VOICE.refresh('team:' + M.id); VOICE.refresh('party:');
    announce(c);
    if (!M.over && nobodyNeedsTheRest(M)) closeMatch(M, 'Every player has a final result.');
  },
  // --- in-match communication (GDD 17.18) ---------------------------------------
  // Text chat: All reaches every player, Team only teammates (2v2). Competitive matches
  // allow Team chat only. Nothing is stored; blocks are honoured silently.
  'match.chat'(c, m) {
    const at = seatIn(c, m);
    if (!at) return;
    const { M, seat } = at;
    const fail = (msg) => send(c, { t: 'match.chat.fail', matchId: M.id, msg });
    // Line breaks and runs of spaces collapse, as the client shows them.
    const text = str(typeof m.text === 'string' ? m.text.replace(/\s+/g, ' ') : '', 200);
    if (!text) return;
    const channel = m.channel === 'team' ? 'team' : 'all';
    if (channel === 'team' && M.format !== '2v2') return fail('Team chat is for 2v2 matches.');
    if (channel === 'all' && M.mode === 'competitive') return fail('Competitive matches allow team chat only.');
    if (channel === 'all' && M.mode === 'tournament') return fail('Tournament matches allow team chat only.');
    if (!allow(c.chatRate || (c.chatRate = { t: 0, n: 0 }), 6, 10000)) return fail('You are sending messages too quickly.');
    relay(M, seat, { t: 'match.chat', matchId: M.id, from: seat, channel, text, at: Date.now() }, channel === 'team');
  },
  // Tactical pings go to teammates only and carry no information beyond a tile and a kind.
  'match.ping'(c, m) {
    const at = seatIn(c, m);
    if (!at) return;
    const { M, seat } = at;
    if (M.format !== '2v2' || !PING_KINDS.has(m.kind)) return;
    const x = m.x, y = m.y;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= C.SIZE || y >= C.SIZE) return;
    if (!allow(c.pingRate || (c.pingRate = { t: 0, n: 0 }), 5, 10000)) return send(c, { t: 'match.chat.fail', matchId: M.id, msg: 'Pings are limited to five every ten seconds.' });
    relay(M, seat, { t: 'match.ping', matchId: M.id, from: seat, kind: m.kind, x, y, at: Date.now() }, true);
  },
  // Emotes: equipped cosmetics, never in Competitive; a short cooldown keeps them friendly.
  'match.emote'(c, m) {
    const at = seatIn(c, m);
    if (!at) return;
    const { M, seat } = at;
    if (M.mode === 'competitive' || M.mode === 'tournament' || typeof m.emote !== 'string' || !/^emote-[a-z0-9-]{1,24}$/.test(m.emote)) return;
    const now = Date.now();
    if (now - (c.emoteAt || 0) < 2500 || !allow(c.emoteRate || (c.emoteRate = { t: 0, n: 0 }), 4, 20000)) return;
    c.emoteAt = now;
    const msg = { t: 'match.emote', matchId: M.id, from: seat, emote: m.emote, at: now };
    relay(M, seat, msg, false);
    SPECT.emote(M, msg);
  },
};
const PING_KINDS = new Set(['attack', 'defend', 'capture', 'protect', 'move', 'support', 'danger', 'inspect', 'attention']);
function seatIn(c, m) {
  const M = typeof m.matchId === 'string' ? matches.get(m.matchId) : null;
  if (!M) return null;
  const seat = M.seats.findIndex((S) => S.kind === 'human' && S.cid === c.id);
  return seat < 0 ? null : { M, seat };
}
// Deliver to the other human players (teammates only when asked), skipping anyone who
// blocked the sender.
function relay(M, from, msg, teamOnly) {
  const sender = clients.get(M.seats[from].cid);
  M.seats.forEach((S, i) => {
    if (i === from || S.kind !== 'human') return;
    if (teamOnly && M.G.s.players[i].team !== M.G.s.players[from].team) return;
    const o = clients.get(S.cid);
    if (!o || (sender && sender.code && o.blocked.has(sender.code))) return;
    send(o, msg);
  });
}

// ---------------------------------------------------------------------------
// Decks: legality is checked here (60-120 cards, at most three copies). Ownership lives on
// each player's device, so the client checks it before readying or queueing.
// ---------------------------------------------------------------------------
// An entry is a card id, or { id, copy, v }: the exact copy the player's device chose (its uid,
// opaque here) and its Variant ID, so that card XP lands on that copy and the artwork shows.
// Only the owner's own view carries the copy uid (engine viewFor).
const COPY_RE = /^[A-Za-z0-9-]{8,64}$/, VID_RE = /^KIT\d{3}[1-3]{4}$/;
function deckEntry(x) {
  if (typeof x === 'string') return x;
  if (!x || typeof x !== 'object' || typeof x.id !== 'string') return null;
  const e = { id: x.id };
  if (typeof x.copy === 'string' && COPY_RE.test(x.copy)) e.copy = x.copy;
  if (typeof x.v === 'string' && VID_RE.test(x.v)) e.v = x.v;
  return e.copy || e.v ? e : x.id;
}
function deckFrom(list, restrict = null) {
  const entries = Array.isArray(list) ? list.map(deckEntry) : null;
  if (!entries || entries.length > C.DECK_MAX || entries.some((x) => x == null)) return { ok: false, msg: 'That deck could not be read.' };
  const copies = entries.filter((x) => typeof x === 'object').map((x) => x.copy).filter(Boolean);
  if (new Set(copies).size !== copies.length) return { ok: false, msg: 'That deck names the same copy twice.' };
  const v = validateDeck(listToDeck(entries), null, restrict);
  return v.ok ? { ok: true, list: entries } : { ok: false, msg: v.errors[0] || 'That deck is not legal.' };
}

// ---------------------------------------------------------------------------
// Queue (GDD 6.7 / 20.19): human players are matched first; when everyone in a group
// allows it and has waited long enough, disclosed computer participants fill the rest.
// Every participant then has to accept before the match starts.
// ---------------------------------------------------------------------------
let queue = [];
const rating = (e, f) => e.ratings[f] ?? 1000;
// An entry is one player, or a party queueing together as one team (GDD 5.5 / 6.8).
const membersOf = (e) => e.members || [e.cid];
// Leaving ends the whole entry: a party's other members are told why (`others`).
function leaveQueue(c, reason = null, others = null) {
  const e = c.entry;
  if (!e) return;
  queue = queue.filter((x) => x !== e);
  for (const id of membersOf(e)) {
    const o = clients.get(id);
    if (!o || o.entry !== e) continue;
    o.entry = null;
    const why = o === c ? reason : others || `${c.profile.name} left the search, so your party left the queue.`;
    if (why) send(o, { t: 'queue.left', reason: why });
  }
  if (e.onLeave) e.onLeave();
}
function matchmake() {
  const now = Date.now();
  const live = (e) => membersOf(e).every((id) => { const o = clients.get(id); return o && o.ws; });
  const count = (list) => list.reduce((n, e) => n + membersOf(e).length, 0);
  // Entries in order until the seats are full; a party never splits.
  const take = (list, need) => {
    const g = [];
    let n = 0;
    for (const e of list) {
      const k = membersOf(e).length;
      if (n + k > need) continue;
      g.push(e);
      n += k;
      if (n === need) break;
    }
    return { g, n };
  };
  for (const mode of ['quick', 'competitive']) {
    for (const format of C.FORMAT_IDS) {
      const need = C.FORMATS[format].players;
      let pool = queue.filter((e) => e.mode === mode && e.formats.includes(format) && live(e)).sort((a, b) => a.since - b.since);
      while (pool.length) {
        const anchor = pool[0];
        const wait = (now - anchor.since) / 1000;
        // Close skill first, widening with the search (GDD 20.19): Quick Play by its 10/20/30 s
        // stages, Competitive across the anchor's rank-band window (slower at higher ranks).
        const ar = rating(anchor, format);
        const gap = mode === 'competitive' ? competitiveGap(ar, wait) : quickGap(wait);
        let fits = pool.filter((e) => Math.abs(rating(e, format) - ar) <= gap);
        // Beginner matchmaking: for a short while, new players are matched among themselves
        // and experienced players among themselves; after that, anyone (still humans first).
        if (mode === 'quick') {
          const own = fits.filter((e) => e.newcomer === anchor.newcomer);
          if (count(own) >= need || wait < CFG.newcomerFor) fits = own;
        }
        let group = null, ai = 0;
        const all = take(fits, need);
        if (all.n === need && all.g.includes(anchor)) group = all.g;
        else if (anchor.aiFill) {
          // Human/AI mixtures before one human with computer opponents (Competitive).
          const at = aiFillTimes(mode, ar, CFG.aiFillAfter / QUICK_FILL_AT);
          if (wait >= at.mixed) {
            const t = take(fits.filter((e) => e.aiFill && (now - e.since) / 1000 >= at.mixed), need);
            if (t.g.includes(anchor) && (t.n >= 2 || wait >= at.solo)) { group = t.g; ai = need - t.n; }
          }
        }
        if (!group) { pool = pool.slice(1); continue; }
        found(group, mode, format, ai);
        pool = pool.filter((e) => !group.includes(e));
      }
    }
  }
}
// Typical waits (6.7): the median time to a match over this mode's recent matches, shown
// only when there are enough recent samples to be meaningful; otherwise none is given.
const waits = { quick: [], competitive: [] };
const WAIT_SAMPLES = 5, WAIT_WINDOW = 30 * 60 * 1000;
function noteWait(mode, secs) { const l = waits[mode]; if (!l) return; l.push({ secs, at: Date.now() }); if (l.length > 25) l.shift(); }
function waitEstimate(mode, now = Date.now()) {
  const l = (waits[mode] || []).filter((w) => now - w.at <= WAIT_WINDOW).map((w) => w.secs).sort((a, b) => a - b);
  if (l.length < WAIT_SAMPLES) return null;
  return Math.round(l[Math.floor(l.length / 2)]);
}
function found(entries, mode, format, ai) {
  const ids = entries.flatMap(membersOf);
  for (const e of entries) noteWait(mode, (Date.now() - e.since) / 1000);
  const F = { id: 'f-' + rid(6), mode, format, entries, ai, humans: ids.length, accepted: new Set() };
  F.timer = setTimeout(() => foundFail(F, ids.filter((id) => !F.accepted.has(id)), 'Not every player accepted in time.'), (CFG.acceptSeconds + 1) * 1000);
  queue = queue.filter((e) => !entries.includes(e));
  for (const e of entries) {
    for (const id of membersOf(e)) {
      const c = clients.get(id);
      c.entry = null;
      c.found = F;
      send(c, { t: 'match.found', id: F.id, mode, format, humans: ids.length, ai, timeout: CFG.acceptSeconds, party: e.members ? e.members.length : 0 });
    }
  }
}
// Those who declined or did not answer leave the queue, and so does their party; everyone
// else goes back in with their original place kept.
function foundFail(F, out, reason) {
  if (F.done) return;
  F.done = true;
  clearTimeout(F.timer);
  for (const e of F.entries) {
    const ids = membersOf(e);
    const gone = ids.some((id) => out.includes(id)) || !ids.every((id) => { const o = clients.get(id); return o && o.ws; });
    for (const id of ids) {
      const c = clients.get(id);
      if (!c) continue;
      c.found = null;
      if (!gone) continue;
      const why = !out.includes(id) ? 'A member of your party did not accept, so your party left the queue.' : F.accepted.has(id) ? reason : 'The match was not accepted, so you left the queue.';
      send(c, { t: 'queue.left', reason: why });
    }
    if (gone) { if (e.onLeave) e.onLeave(); continue; }
    for (const id of ids) {
      const c = clients.get(id);
      c.entry = e;
      send(c, { t: 'match.requeued', reason: `${reason} You are back in the queue and keep your place.` });
    }
    queue.push(e);
  }
}
function startQueued(F) {
  if (F.done) return;
  F.done = true;
  clearTimeout(F.timer);
  const ids = F.entries.flatMap(membersOf);
  const humans = ids.map((id) => clients.get(id)).filter((c) => c && c.ws);
  if (humans.length !== ids.length) { F.done = false; foundFail(F, ids.filter((id) => !humans.some((c) => c.id === id)), 'A player disconnected.'); return; }
  for (const c of humans) c.found = null;
  const rand = makeRng(randomSeed());
  const used = new Set(humans.map((c) => c.profile.name));
  const avg = F.entries.reduce((a, e) => a + rating(e, F.format) * membersOf(e).length, 0) / ids.length;
  // Computer participants play near the group's level (Competitive) or at a solid default.
  let skill = F.mode === 'competitive' ? Math.max(0.1, Math.min(0.95, 0.35 + (avg - 1000) / 600)) : 0.45;
  // With one human, their personal adaptive cycle sets the opponents' competence (GDD 20.7);
  // with several humans the lobby-wide level stands and no personal cycle slot is used (20.8).
  const solo = ids.length === 1 && F.entries[0].adaptive && F.entries[0].adaptive[F.format];
  let adaptive = null, mate = null;
  if (solo && F.ai > 0) {
    adaptive = { cid: ids[0], ...solo };
    skill = solo.skill;
    mate = solo.player;
  }
  // A party takes the seats of one team; single players and then computer seats fill the rest.
  const fmt = C.FORMATS[F.format];
  const seats = new Array(fmt.players).fill(null);
  for (const e of [...F.entries].sort((a, b) => membersOf(b).length - membersOf(a).length)) {
    const mem = membersOf(e);
    let free;
    if (mem.length > 1) {
      const team = [...new Set(fmt.teams)].find((tm) => fmt.teams.every((x, i) => x !== tm || seats[i] === null) && fmt.teams.filter((x) => x === tm).length >= mem.length);
      free = fmt.teams.map((x, i) => (x === team ? i : -1)).filter((i) => i >= 0);
    } else free = [seats.indexOf(null)];
    mem.forEach((id, k) => {
      const d = e.decks ? e.decks[id] : { deck: e.deck, deckName: e.deckName, rating: rating(e, F.format) };
      seats[free[k]] = humanSeat(clients.get(id), d.deck, d.deckName, d.rating ?? rating(e, F.format));
    });
    if (e.onLeave) e.onLeave();
  }
  const me = seats.findIndex((S) => S && S.kind === 'human');
  const fmtTeams = C.FORMATS[F.format].teams;
  // In 2v2 the computer teammate plays near the player's own level; opponents carry the band.
  for (let i = 0; i < seats.length; i++) if (!seats[i]) seats[i] = aiSeat(rand, used, mate != null && fmtTeams[i] === fmtTeams[me] ? mate : skill, null);
  const M = startMatch({ mode: F.mode, format: F.format, eligible: true, seats, rules: {}, timers: 'standard' });
  if (M && adaptive) M.adaptive = adaptive;
}
// A party enters the queue once every member is ready (party.js runs the ready check).
function queueParty(P, K) {
  const members = [...P.members];
  const decks = Object.fromEntries(members.map((id) => [id, K.ready.get(id)]));
  const avg = members.reduce((a, id) => a + (decks[id].rating ?? 1000), 0) / members.length;
  const e = { cid: P.leader, party: P.id, members, decks, mode: K.mode, formats: [K.format], aiFill: K.aiFill, newcomer: false, ratings: { [K.format]: avg }, since: Date.now() };
  e.onLeave = () => { if (P.queued && P.queued.entry === e) { P.queued = null; PARTY.broadcast(P); } };
  for (const id of members) {
    const o = clients.get(id);
    if (o.lobby) leaveLobby(o, 'left');
    if (o.entry) leaveQueue(o);
    o.entry = e;
  }
  queue.push(e);
  P.queued = { mode: e.mode, format: K.format, since: e.since, entry: e };
  const ahead = queue.filter((x) => x !== e && x.mode === e.mode).length;
  for (const id of members) send(clients.get(id), { t: 'queued', mode: e.mode, formats: e.formats, humansAhead: ahead, party: P.id, estimate: waitEstimate(e.mode) });
  log(`[server] party ${P.id} queued for ${K.mode} ${K.format}`);
}
function unqueueParty(P, why) {
  const e = P.queued && P.queued.entry;
  P.queued = null;
  if (!e) return;
  const F = e.members.map((id) => clients.get(id)).map((o) => o && o.found).find(Boolean);
  if (F) { foundFail(F, e.members, why || 'Your party left the queue.'); return; }
  queue = queue.filter((x) => x !== e);
  for (const id of e.members) {
    const o = clients.get(id);
    if (o && o.entry === e) { o.entry = null; send(o, { t: 'queue.left', reason: why || 'Your party left the queue.' }); }
  }
  PARTY.broadcast(P);
}

// ---------------------------------------------------------------------------
// Lobbies
// ---------------------------------------------------------------------------
const lobbies = new Map();
function lobbyCode() {
  for (;;) { const c = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[crypto.randomInt(32)]).join(''); if (!lobbies.has(c)) return c; }
}
function aiSlot(rand, used, skill, persona, keep = null) {
  const p = keep && keep.name ? { name: keep.name, portrait: keep.avatar } : makeProfile(rand, used);
  return { kind: 'ai', name: p.name, avatar: p.portrait, skill: Number.isFinite(+skill) ? Math.max(0, Math.min(1, +skill)) : 0.5, persona: PERSONALITIES.includes(persona) ? persona : PERSONALITIES[Math.floor(rand() * PERSONALITIES.length)] };
}
const humanSlot = (c) => ({ kind: 'human', id: c.id, ready: false, since: Date.now() });
function friendOfHost(L, c) { const h = clients.get(L.host); return !!(c.code && (L.invited.has(c.code) || (h && h.watch.has(c.code) && !h.blocked.has(c.code)))); }
function hostedLobby(c, re) {
  const L = c.lobby ? lobbies.get(c.lobby) : null;
  if (!L) { error(c, re, 'You are not in a lobby.'); return null; }
  if (L.host !== c.id) { error(c, re, 'Only the host can do that.'); return null; }
  return L;
}
function samePassword(a, b) {
  const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}
// A player already seated (back after a dropped connection) is simply shown the lobby again.
function rejoin(c, L) {
  const s = L.slots.find((x) => x.kind === 'human' && x.id === c.id);
  if (!s) return false;
  c.lobby = L.code;
  if (s.away) { s.away = null; clearTimeout(s.awayTimer); }
  broadcastLobby(L);
  return true;
}
function takeSeat(c, L, re) {
  // A returning participant takes their old seat when it is free.
  let i = L.slots.findIndex((s) => s.kind === 'open' && s.was === c.id);
  if (i < 0) i = L.slots.findIndex((s) => s.kind === 'open');
  if (i < 0) return error(c, re, 'The lobby is full.');
  if (c.lobby && c.lobby !== L.code) leaveLobby(c, 'left');
  leaveQueue(c);
  L.slots[i] = humanSlot(c);
  L.members.add(c.id);
  c.lobby = L.code;
  broadcastLobby(L);
}
// Readiness is cleared by material changes: everyone (seats = null) or the seats given.
function unready(L, seats, text) {
  for (const s of seats || L.slots) {
    if (!s || s.kind !== 'human' || !s.ready) continue;
    s.ready = false;
    if (s.id !== L.host) send(clients.get(s.id), { t: 'lobby.notice', text, kind: 'warn' });
  }
}
function notice(L, text) { for (const s of L.slots) if (s.kind === 'human') send(clients.get(s.id), { t: 'lobby.notice', text }); }
const canStart = (L) => L.slots.every((s) => s.kind === 'ai' || (s.kind === 'human' && s.ready && s.deck && !s.away));
function publicLobby(L) {
  return {
    code: L.code, name: L.name, format: L.format, visibility: L.visibility, rules: L.rules, teams: L.teams, password: !!L.password, host: L.host, canStart: canStart(L), spectators: L.spectators || 'friends',
    slots: L.slots.map((s) => {
      if (s.kind === 'human') { const o = clients.get(s.id); return { kind: 'human', id: s.id, ready: !!s.ready, away: !!s.away, name: o ? o.profile.name : 'Player', avatar: o ? o.profile.avatar : null, title: o ? o.profile.title : null, frame: o ? o.profile.frame : null, code: o ? o.code : null }; }
      if (s.kind === 'ai') return { kind: 'ai', name: s.name, avatar: s.avatar, skill: s.skill, persona: s.persona };
      return { kind: 'open' };
    }),
  };
}
function broadcastLobby(L) {
  const msg = { t: 'lobby', lobby: publicLobby(L) };
  for (const s of L.slots) if (s.kind === 'human') send(clients.get(s.id), msg);
  VOICE.refresh('lobby:' + L.code);
}
// Host departure (GDD 6.4): the player who has waited longest, and is here, hosts next.
function passHost(L, why) {
  const next = L.slots.filter((s) => s.kind === 'human' && s.id !== L.host).sort((a, b) => !!a.away - !!b.away || a.since - b.since)[0];
  if (!next) return false;
  L.host = next.id;
  const o = clients.get(next.id);
  notice(L, `${why} ${o ? o.profile.name : 'Another player'} is now the host.`);
  return true;
}
function leaveLobby(c, why) {
  const L = lobbies.get(c.lobby);
  c.lobby = null;
  if (!L) return;
  const i = L.slots.findIndex((s) => s.kind === 'human' && s.id === c.id);
  if (i >= 0) { clearTimeout(L.slots[i].awayTimer); L.slots[i] = { kind: 'open', was: c.id }; }
  if (!L.slots.some((s) => s.kind === 'human')) { lobbies.delete(L.code); return; }
  if (L.host === c.id) passHost(L, why === 'disconnected' ? `${c.profile.name} lost their connection.` : `${c.profile.name} left.`);
  broadcastLobby(L);
}
// A dropped connection keeps the seat for a while; the host role passes on at once.
const LOBBY_GRACE = 60 * 1000;
function awayFromLobby(c) {
  const L = lobbies.get(c.lobby);
  const s = L && L.slots.find((x) => x.kind === 'human' && x.id === c.id);
  if (!s) { c.lobby = null; return; }
  s.away = Date.now();
  s.ready = false;
  if (L.host === c.id) passHost(L, `${c.profile.name} lost their connection.`);
  clearTimeout(s.awayTimer);
  s.awayTimer = setTimeout(() => { if (s.away && !c.ws && c.lobby === L.code) leaveLobby(c, 'disconnected'); }, LOBBY_GRACE);
  if (s.awayTimer.unref) s.awayTimer.unref();
  broadcastLobby(L);
}
// Lobbies whose match is under way, kept so their players can return to them afterwards.
const rematches = new Map();
const REMATCH_KEEP = 30 * 60 * 1000;
function shuffled(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function startLobby(L) {
  lobbies.delete(L.code);
  const rand = makeRng(randomSeed());
  rematches.set(L.code, {
    until: Date.now() + REMATCH_KEEP, members: new Set(L.slots.filter((s) => s.kind === 'human').map((s) => s.id)), invited: [...L.invited],
    cfg: { name: L.name, format: L.format, visibility: L.visibility, password: L.password, teams: L.teams, rules: L.rules, spectators: L.spectators, slots: L.slots.map((s) => (s.kind === 'ai' ? { kind: 'ai', name: s.name, avatar: s.avatar, skill: s.skill, persona: s.persona } : { kind: 'open', was: s.kind === 'human' ? s.id : null })) },
  });
  // Random teams draw every seat (GDD 6.4); otherwise seats stay as the host arranged them.
  const order = L.format === '2v2' && L.teams === 'random' ? shuffled(L.slots, rand) : L.slots;
  const restrict = L.rules.restrict;
  const seats = order.map((s) => {
    if (s.kind === 'ai') return aiSeat(rand, new Set(), s.skill, s.persona, s, restrict);
    const c = clients.get(s.id);
    c.lobby = null;
    return humanSeat(c, s.deck, s.deckName, null);
  });
  const hostSeat = order.findIndex((s) => s.kind === 'human' && s.id === L.host);
  const rules = L.rules.first === 'host' && hostSeat >= 0 ? { firstSlot: hostSeat } : {};
  if (!isStandard(L.rules.custom, restrict)) { rules.custom = L.rules.custom; rules.restrict = restrict; }
  startMatch({ mode: 'custom', format: L.format, eligible: false, seats, rules, timers: L.rules.timers, lobby: L.code, spectators: L.spectators, lobbyInfo: { code: L.code, name: L.name, visibility: L.visibility, host: L.host, invited: new Set(L.invited) } });
  VOICE.refresh('lobby:' + L.code);
}

// ---------------------------------------------------------------------------
// Matches (GDD 18.1 / 18.27): the authoritative simulation.
// ---------------------------------------------------------------------------
const matches = new Map();
const TIMER_SCALE = { standard: 1, relaxed: 2, off: 0 };
function humanSeat(c, deck, deckName, rating) {
  return { kind: 'human', cid: c.id, acct: c.accountId || null, name: c.profile.name, avatar: c.profile.avatar, title: c.profile.title, banner: c.profile.banner, frame: c.profile.frame, card: c.profile.card ? { ...c.profile.card, rating: LADDER.cardRatings(c) } : null, privacy: { ...c.privacy }, code: c.code, deck, deckName, rating };
}
function aiSeat(rand, used, skill, persona, preset = null, restrict = null) {
  const p = preset || aiSlot(rand, used, skill, persona);
  const seed = Math.floor(rand() * 2 ** 31);
  const cfg = { skill: p.skill, persona: p.persona, style: p.style || STRENGTH_NAMES[Math.floor(rand() * STRENGTH_NAMES.length)], seed };
  return { kind: 'ai', name: p.name, avatar: p.avatar, title: 'Computer-controlled', ai: cfg, deck: deckToList(buildDeck(makeRng(seed), { personality: p.persona, skill: p.skill, restrict })), deckName: `${p.persona} deck`, rating: 1000 + Math.round((p.skill - 0.35) * 600) };
}
function startMatch({ mode, format, eligible, seats, rules, timers, lobby = null, spectators = null, lobbyInfo = null, tourney = null }) {
  const id = 'm-' + rid(8);
  const start = {
    seed: randomSeed(), format, rules: { fixedSeats: true, ...rules },
    players: seats.map((S) => ({ name: S.name, deck: S.deck, ai: S.ai || null, avatar: S.avatar, title: S.title, banner: S.banner || null, frame: S.frame || null, code: S.code || null, card: S.card || null })),
  };
  const state = createMatch(JSON.parse(JSON.stringify(start)));
  const M = { id, mode, format, eligible, G: new Game(state), seats, startedAt: Date.now(), timerScale: TIMER_SCALE[timers] ?? 1, deadline: null, timer: null, aiTimer: null, aiFails: 0, outSent: new Set(), over: false };
  // Every command the engine is handed is recorded, so the match can be replayed (GDD 2.4).
  M.rec = recordGame(M.G, { start });
  M.G.takeEvents();
  M.lobbyInfo = lobbyInfo;
  M.tourney = tourney;
  SPECT.begin(M, spectators);
  matches.set(id, M);
  const tinfo = tourney ? { id: tourney.id, name: tourney.name, kind: tourney.kind, round: tourney.round, roundName: tourney.roundName } : undefined;
  seats.forEach((S, seat) => { if (S.kind === 'human') send(clients.get(S.cid), { t: 'match.start', matchId: id, seat, mode, format, eligible, lobby, tourney: tinfo }); });
  announcePlayers(M); // friends see the match they can watch
  log(`[server] match ${id}: ${mode} ${format} · ${seats.map((S) => S.name + (S.kind === 'ai' ? ' (computer)' : '')).join(', ')}`);
  armTimer(M);
  runAi(M);
  VOICE.refresh('party:');
  return M;
}
// Presence carries the match friends may watch, so it changes as matches start and end.
function announcePlayers(M) { for (const S of M.seats) if (S.kind === 'human') { const o = clients.get(S.cid); if (o) announce(o); } }
function deadlineFor(M) {
  if (M.deadline) return { p: M.deadline.p, kind: M.deadline.kind, ms: Math.max(0, M.deadline.at - Date.now()), total: M.deadline.total, paused: M.turnLeft ? { p: M.turnLeft.p, ms: M.turnLeft.ms } : null };
  return M.turnLeft ? { p: M.turnLeft.p, kind: 'paused', ms: 0, total: 0, paused: { p: M.turnLeft.p, ms: M.turnLeft.ms } } : null;
}
// Timers (GDD 17.11 / 18.25): a response window lasts 30 s; a turn allows 120 s without a
// legal action, reset by each one. While another player answers a response window or a
// retaliation, the active player's turn timer is paused and resumes where it stopped when
// control comes back. actor: the seat whose command just succeeded (null: none).
function armTimer(M, actor = null) {
  clearTimeout(M.timer);
  const prev = M.deadline;
  M.deadline = null;
  if (M.over) { M.turnLeft = null; return; }
  const d = M.G.decision();
  const plan = planTimer({ prev, pause: M.turnLeft, s: M.G.s, d, actor, timed: (p) => !!M.seats[p] && M.seats[p].kind === 'human', scale: M.timerScale });
  M.turnLeft = plan.pause;
  if (!plan.deadline) return;
  const { ms } = plan.deadline;
  M.deadline = { p: d.p, kind: d.kind, at: Date.now() + ms, total: plan.deadline.total };
  M.timer = setTimeout(() => {
    const now = M.G.decision();
    if (M.over || !now || now.p !== d.p || now.kind !== d.kind) { armTimer(M); return; }
    // Announced to every player (17.11): an expired turn keeps the hand; two in a row forfeit (engine).
    M.seats.forEach((S) => { if (S.kind === 'human') send(clients.get(S.cid), { t: 'match.timeout', matchId: M.id, p: d.p, kind: d.kind }); });
    M.G.act(d.p, now.kind === 'turn' ? { t: 'timeout' } : now.kind === 'retaliate' ? { t: 'retaliate', yes: false } : { t: 'pass' });
    flush(M); armTimer(M, d.p); runAi(M);
  }, ms);
}
function runAi(M) {
  if (M.aiTimer || M.over) return;
  const d = M.G.decision();
  if (!d || M.seats[d.p].kind !== 'ai') return;
  M.aiTimer = setTimeout(() => {
    M.aiTimer = null;
    if (M.over || !matches.has(M.id)) return;
    const now = M.G.decision();
    if (!now || M.seats[now.p].kind !== 'ai') { armTimer(M); return; }
    const ver = M.G.s.actionSeq;
    let cmd = null;
    try { cmd = aiCommand(M.G.s, now.p, M.seats[now.p].ai); } catch (e) { cmd = null; }
    cmd = cmd || (now.kind === 'response' ? { t: 'pass' } : now.kind === 'retaliate' ? { t: 'retaliate', yes: false } : { t: 'endTurn' });
    let r = M.G.act(now.p, cmd);
    if (!r.ok) {
      const fb = now.kind === 'retaliate' ? { t: 'retaliate', yes: false } : now.kind === 'response' ? { t: 'pass' } : cmd.unit && cmd.t !== 'finish' ? { t: 'finish', unit: cmd.unit } : { t: 'endTurn' };
      r = M.G.act(now.p, fb);
      if (!r.ok) M.G.act(now.p, now.kind === 'turn' ? { t: 'endTurn' } : { t: 'pass' });
    }
    // A computer seat that cannot change the state at all would stall the match.
    M.aiFails = M.G.s.actionSeq === ver ? M.aiFails + 1 : 0;
    if (M.aiFails > 25) M.G.noContest('A computer-controlled participant could not act.');
    flush(M); armTimer(M, now.p); runAi(M);
  }, CFG.aiDelay);
}
function summaryFor(M, seat) {
  const S = M.seats[seat];
  const meta = {
    id: M.id, mode: M.mode, eligible: M.eligible, deckName: S.deckName, deckList: S.deck.map(entryId), deckSize: S.deck.length, replay: 'server',
    duration: Math.round(((M.finishedAt || Date.now()) - M.startedAt) / 1000),
    opponents: M.seats.filter((_, j) => j !== seat).map((o) => ({ name: o.name, ai: o.kind === 'ai' })),
  };
  const sum = summarizeMatch(M.G, seat, meta);
  // Competitive results are rated here, once per seat, and reported back (6.3).
  if (M.mode === 'competitive' && M.eligible && !sum.noContest) sum.rated = LADDER.rateSeat(M, seat, sum);
  if (M.tourney) sum.tourney = TOURNEY.outcome(M, seat);
  // Tells the client its personal adaptive cycle was applied, so it advances once (20.8).
  if (M.adaptive && M.adaptive.cid === S.cid && !sum.noContest) sum.adaptive = { band: M.adaptive.band, aiSkill: M.adaptive.skill };
  return sum;
}
// The queue request's adaptive targets, per format: the opponents' competence for the player's
// current cycle position, and the player's own estimate (for a 2v2 teammate). Clamped to the
// policy range; the client computes them from the account's private record (20.1 / 20.8).
function adaptiveTargets(a, formats) {
  if (!a || typeof a !== 'object') return null;
  const out = {};
  const num = (x, d) => (Number.isFinite(+x) ? Math.max(0, Math.min(1, +x)) : d);
  for (const f of formats) if (a[f] && typeof a[f] === 'object') out[f] = { skill: num(a[f].skill, 0.45), player: num(a[f].player, 0.45), band: str(a[f].band, 20) };
  return Object.keys(out).length ? out : null;
}
// Player Card details another seat may see (GDD 4.9 privacy): everything for yourself,
// otherwise what that player shares with everyone, or with friends when you are friends.
const NO_CARD = { level: null, featured: null, faction: null, showcase: [], rating: {} };
const clientOf = (S) => (S && S.kind === 'human' ? (S.cid && clients.get(S.cid)) || (S.acct ? [...clients.values()].find((x) => x.accountId === S.acct) : null) : null);
function cardFor(seats, viewer, i, viewerClient = null) {
  const S = seats[i];
  if (!S || !S.card) return null;
  if (i === viewer) return S.card;
  const pv = S.privacy || {};
  const vc = viewerClient || clientOf(seats[viewer]);
  const oc = clientOf(S);
  const friends = !!(vc && oc && mutual(vc, oc));
  const see = (lvl) => !lvl || lvl === 'public' || (lvl === 'friends' && friends);
  const card = see(pv.card) ? { ...S.card } : { ...NO_CARD };
  if (!see(pv.stats)) { card.rating = {}; delete card.career; }
  return card;
}
function scrubView(seats, viewer, v, viewerClient = null) {
  if (v && Array.isArray(v.players)) v.players.forEach((P, i) => { if (P && 'card' in P) P.card = cardFor(seats, viewer, i, viewerClient); });
  return v;
}
const seatView = (M, seat) => scrubView(M.seats, seat, viewFor(M.G.s, seat, false));
function flush(M) {
  const evs = M.G.takeEvents();
  if (!evs.length) return;
  // When each player went out: players out in the same step went out together (tournament places).
  M.step = (M.step || 0) + 1;
  for (const e of evs) if (e.t === 'eliminate') (M.outAt || (M.outAt = {}))[e.p] = M.step;
  const over = !!M.G.s.over;
  if (over && !M.over) {
    M.over = true; M.finishedAt = Date.now(); clearTimeout(M.timer); clearTimeout(M.aiTimer); M.aiTimer = null; M.deadline = null;
    if (M.tourney) TOURNEY.matchOver(M);
    DECKS.matchOver(M);
  }
  // Voice rights follow the match: players who are out stop speaking; at the end, party voice resumes.
  if (over || evs.some((e) => e.t === 'eliminate')) { VOICE.refresh('match:' + M.id); if (over) VOICE.refresh('party:'); }
  M.seats.forEach((S, seat) => {
    if (S.kind !== 'human') return;
    const msg = { t: 'match.events', matchId: M.id, events: redactEvents(evs, seat, false), view: seatView(M, seat), step: M.rec.cmds.length, deadline: deadlineFor(M) };
    if (over) { msg.summary = summaryFor(M, seat); contribute(M, seat, msg.summary); }
    send(clients.get(S.cid), msg);
  });
  SPECT.flushed(M, evs);
  if (over) {
    announcePlayers(M);
    const r = M.G.s.result || {};
    log(`[server] match ${M.id} over: ${r.noContest ? 'no contest' : r.draw ? 'draw' : (r.winners || []).map((i) => M.seats[i].name).join(' & ')}`);
    for (const S of M.seats) if (S.dropTimer) clearTimeout(S.dropTimer);
    keepReplay(M);
    setTimeout(() => { matches.delete(M.id); SPECT.ended(M); VOICE.refresh('match:' + M.id); VOICE.refresh('team:' + M.id); }, CFG.finishedKeep).unref();
    return;
  }
  // Free-for-All: a player who is out already has a final placement, so it goes now.
  if (M.format === 'ffa4') {
    M.seats.forEach((S, seat) => {
      if (S.kind !== 'human' || M.outSent.has(seat) || M.G.s.players[seat].alive) return;
      M.outSent.add(seat);
      const summary = summaryFor(M, seat);
      contribute(M, seat, summary);
      send(clients.get(S.cid), { t: 'match.out', matchId: M.id, summary });
    });
  }
  if (nobodyNeedsTheRest(M)) closeMatch(M, 'Every player has a final result.');
}
// The rest of a match matters only while some human's result is still open or someone watches.
function nobodyNeedsTheRest(M) {
  return M.seats.every((S, seat) => S.kind !== 'human' || (M.outSent.has(seat) && (S.left || !clients.get(S.cid) || !clients.get(S.cid).ws)));
}
function closeMatch(M, why) {
  if (!M.over) keepReplay(M); // every player already has a result: the replay runs up to here
  if (M.tourney && !M.G.s.over) TOURNEY.closedEarly(M); // called again, at no cost to anyone
  M.over = true;
  clearTimeout(M.timer); clearTimeout(M.aiTimer);
  for (const S of M.seats) if (S.dropTimer) clearTimeout(S.dropTimer);
  matches.delete(M.id);
  VOICE.refresh('match:' + M.id); VOICE.refresh('team:' + M.id); VOICE.refresh('party:');
  SPECT.ended(M, `The match closed: ${why[0].toLowerCase()}${why.slice(1)}`);
  announcePlayers(M);
  log(`[server] match ${M.id} closed: ${why}`);
}
// A disconnected player keeps the seat: timers keep running (two expired turns forfeit).
// In untimed matches the seat concedes if its player stays away too long.
function dropped(M, seat) {
  const S = M.seats[seat];
  if (M.timerScale || S.dropTimer) return;
  S.dropTimer = setTimeout(() => {
    S.dropTimer = null;
    const c = clients.get(S.cid);
    if (M.over || (c && c.ws)) return;
    M.G.act(seat, { t: 'surrender' });
    flush(M); armTimer(M); runAi(M);
  }, CFG.dropForfeit);
}

// ---------------------------------------------------------------------------
// Replays (GDD 2.4). A finished match keeps its recording here for CFG.replayKeep (longer
// while one of its players has it bookmarked). Only that match's own players may open it,
// and each step is sent as their own authorised view: their hand, never anyone else's, and
// no deck; or, if they ask, the public view with no hands at all.
// ---------------------------------------------------------------------------
const replays = new Map(); // match id -> { rec, seats, until, keep: Set of seats, rp }
function keepReplay(M) {
  if (!M.rec || replays.has(M.id) || !M.rec.cmds.length) return;
  sealRecording(M.rec, M.G);
  const now = Date.now();
  replays.set(M.id, { id: M.id, rec: M.rec, format: M.format, mode: M.mode, at: now, until: now + CFG.replayKeep, keep: new Set(), rp: null, seats: M.seats.map((S) => ({ kind: S.kind, cid: S.cid || null, acct: S.acct || null, card: S.card || null, privacy: S.privacy || null })) });
  while (replays.size > CFG.replayMax) {
    const old = [...replays.values()].sort((a, b) => (a.keep.size > 0) - (b.keep.size > 0) || a.at - b.at)[0];
    replays.delete(old.id);
  }
}
// The seat a connection played in that match: the same connection, or the same account.
function replaySeat(R, c) {
  return R.seats.findIndex((S) => S.kind === 'human' && ((S.cid && S.cid === c.id) || (S.acct && c.accountId && S.acct === c.accountId)));
}
function openReplay(c, m, reply) {
  const R = typeof m.matchId === 'string' ? replays.get(m.matchId) : null;
  if (!R) {
    const live = typeof m.matchId === 'string' ? matches.get(m.matchId) : null;
    reply({ ok: false, msg: live && !live.over ? 'This match is still being played: its replay is available once it ends.' : 'This replay is no longer kept on the server.' });
    return null;
  }
  const seat = replaySeat(R, c);
  if (seat < 0) { reply({ ok: false, msg: 'Only the players of a match can watch its replay.' }); return null; }
  if (!R.rp) R.rp = new Replay(R.rec).index();
  if (R.rp.error) { reply({ ok: false, msg: R.rp.error }); return null; }
  return { R, seat };
}
Object.assign(HANDLERS, {
  'replay.open'(c, m) {
    const reply = (x) => send(c, { t: 'replay.info', q: m.q, matchId: m.matchId, ...x });
    const got = openReplay(c, m, reply);
    if (!got) return;
    const info = replayInfo(got.R.rp);
    reply({ ok: true, seat: got.seat, format: got.R.format, mode: got.R.mode, steps: info.steps, log: info.log, until: got.R.until });
  },
  'replay.at'(c, m) {
    const reply = (x) => send(c, { t: 'replay.view', q: m.q, matchId: m.matchId, ...x });
    const got = openReplay(c, m, reply);
    if (!got) return;
    const { R, seat } = got;
    const step = Math.max(0, Math.min(R.rp.length, Number.isInteger(m.step) ? m.step : 0));
    const pub = m.view === 'public';
    // Each viewer keeps a cursor, so playing forward costs one command per step.
    let cur = c.replayCur && c.replayCur.id === R.id ? c.replayCur : null;
    const events = [];
    if (cur && step >= cur.step && step - cur.step <= 80) { while (cur.step < step) events.push(...R.rp.advance(cur.G, cur.step++)); }
    else cur = c.replayCur = { id: R.id, G: R.rp.gameAt(step), step };
    reply({ ok: true, step, view: scrubView(R.seats, seat, replayView(cur.G, seat, pub), c), events: replayEvents(events, seat, pub) });
  },
  // Bookmarking a match on a device keeps its server replay longer.
  'replay.keep'(c, m) {
    const R = typeof m.matchId === 'string' ? replays.get(m.matchId) : null;
    if (!R) return;
    const seat = replaySeat(R, c);
    if (seat < 0) return;
    if (m.keep) R.keep.add(seat); else R.keep.delete(seat);
    R.until = R.at + (R.keep.size ? CFG.replayBookmarked : CFG.replayKeep);
  },
});

// ---------------------------------------------------------------------------
// Upkeep
// ---------------------------------------------------------------------------
// Modules: the services built on the connections above. Each adds its own message handlers.
// ---------------------------------------------------------------------------
const inMatch = (c) => !!c && [...matches.values()].some((M) => !M.over && M.seats.some((S) => S.kind === 'human' && S.cid === c.id && !S.left));
const X = {
  HANDLERS, CFG, clients, clientByCode, send, error, allow, str, rid, log, publicProfile, mutual, reachable, announce, deliver, matches, lobbies,
  deckFrom, inMatch, queueParty, unqueueParty, scrubView, friendOfHost, announcePlayers,
  lobbyOf: (c) => (c.lobby ? lobbies.get(c.lobby) || null : null),
  inviteToLobby(L, o) { if (o.code) L.invited.add(o.code); (L.partyIds || (L.partyIds = new Set())).add(o.id); },
};
X.matchOf = (c) => [...matches.values()].find((M) => !M.over && M.seats.some((S) => S.kind === 'human' && S.cid === c.id && !S.left)) || null;
X.partyChanged = (c) => PARTY.changed(c);
X.voiceRefresh = (prefix) => VOICE.refresh(prefix);
const PARTY = installParties(X);
X.partyOf = (c) => PARTY.partyOf(c);
const VOICE = installVoice(X);
X.voiceIn = (c, ch) => VOICE.has(c, ch);
X.partyPaused = (c) => VOICE.paused(c);
const SPECT = installSpectating(X);
// Competitive standings (ladder.js) and what is kept across restarts (data.js).
const DATA = makeDataStore(() => CFG.dataDir, log);
X.data = DATA;
X.clientOf = clientOf;
const LADDER = installLadder(X);
// A queue entry's rating: the server's own for Competitive; Quick Play's hidden matchmaking
// rating is the player's.
function queueRating(c, mode, format, claimed) { return mode === 'competitive' ? LADDER.ratingFor(c, format) : claimed; }
X.queueRating = queueRating;
// Tournaments (tournament.js) seat their players, start matches and clear other plans.
X.canWatch = (c, M) => SPECT.canWatch(c, M);
X.humanSeat = humanSeat;
X.startMatch = startMatch;
X.concede = (M, seat) => { M.G.act(seat, { t: 'surrender' }); flush(M); armTimer(M); runAi(M); };
X.clearElsewhere = (c, why) => {
  if (c.found) foundFail(c.found, [c.id], 'A player left for a tournament match.');
  leaveQueue(c, why, `${c.profile.name} left for a tournament match, so your party left the queue.`);
  if (c.lobby) leaveLobby(c, 'left');
};
const TOURNEY = installTournaments(X);
// Online Decks (onlineDecks.js): published compositions, verified by the matches run here.
const DECKS = installOnlineDecks(X);
// Wishlists and gifts between friends (gifts.js).
const GIFTS = installGifts(X);
// Trading between players and the global Auction Ring (trading.js).
const TRADING = installTrading(X);
// Physical pack codes (redeem.js): claims and exact contents.
const REDEEM = installRedeem(X);
// Consent-aware usage counts (analytics.js): by day and type only.
const ANALYTICS = installAnalytics(X);
export { ANALYTICS, TRADING };
const savedCodes = () => ({ v: 1, owners: [...codeOwner].filter(([, v]) => !v.startsWith('p-')) });
let loaded = false;
function loadData() {
  if (loaded || !DATA.enabled()) return;
  loaded = true;
  const codes = DATA.read('codes');
  if (codes && Array.isArray(codes.owners)) for (const [k, v] of codes.owners) if (CODE_RE.test(k) && typeof v === 'string' && !codeOwner.has(k)) codeOwner.set(k, v);
  const n = LADDER.load(DATA.read('ladder'));
  const t = TOURNEY.load(DATA.read('tournaments'));
  const d = DECKS.load(DATA.read('decks'));
  const g = GIFTS.load(DATA.read('gifts'));
  const r = REDEEM.load(DATA.read('redeem-claims'));
  TRADING.load(DATA.read('trading'));
  ANALYTICS.load(DATA.read('analytics'));
  log(`[server] data in ${CFG.dataDir}: ${n} Competitive record${n === 1 ? '' : 's'}, ${t} tournament${t === 1 ? '' : 's'}, ${d} published deck${d === 1 ? '' : 's'}, ${g} gift${g === 1 ? '' : 's'}, ${r} redeemed pack${r === 1 ? '' : 's'}, ${codeOwner.size} friend code${codeOwner.size === 1 ? '' : 's'}`);
}

// ---------------------------------------------------------------------------
function sweep() {
  const now = Date.now();
  PARTY.sweep(now);
  GIFTS.sweep(now);
  TRADING.sweep(now);
  for (const R of [...replays.values()]) if (R.until < now) replays.delete(R.id);
  for (const c of clients.values()) if (c.replayCur && !replays.has(c.replayCur.id)) c.replayCur = null;
  for (const c of [...clients.values()]) {
    if (c.ws || now - c.last < CFG.reconnectGrace) continue;
    if ([...matches.values()].some((M) => !M.over && M.seats.some((S) => S.cid === c.id))) continue;
    clients.delete(c.id);
    tokens.delete(c.token);
    if (c.code && byCode.get(c.code) === c.id) byCode.delete(c.code);
  }
  for (const L of [...lobbies.values()]) if (!L.slots.some((s) => s.kind === 'human' && clients.get(s.id))) lobbies.delete(L.code);
  for (const [code, R] of [...rematches]) if (R.until < now) rematches.delete(code);
}

export function startServer({ port = CFG.port, host = CFG.host } = {}) {
  loadData();
  const server = http.createServer(serveStatic);
  const wss = new WebSocketServer({ server, maxPayload: 256 * 1024 });
  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.addr = req && req.socket ? req.socket.remoteAddress || null : null; // for limits on failed attempts
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      try {
        if (m.t === 'hello') return hello(ws, m);
        const c = clients.get(ws.cid);
        if (!c || c.ws !== ws) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'error', re: m.t, msg: 'Say hello first.' })); return; }
        if (!allow(c.rate, 150, 10000)) return error(c, m.t, 'Too many messages: slow down a little.');
        c.last = Date.now();
        const h = Object.hasOwn(HANDLERS, m.t) ? HANDLERS[m.t] : null;
        if (!h) return error(c, m.t, 'Unknown message.');
        h(c, m);
      } catch (e) { console.error('[server] error handling', m.t, e); }
    });
    ws.on('close', () => onClose(ws));
    ws.on('error', () => {});
  });
  const beat = setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; try { ws.ping(); } catch { /* closing */ } } }, 30000);
  const mm = setInterval(() => { matchmake(); TRADING.tick(); }, 1000);
  const sw = setInterval(sweep, 60000);
  TOURNEY.start();
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = server.address();
      log(`${C.GAME_TITLE} server · rules ${C.RULES_VERSION} · http://localhost:${addr.port}`);
      const close = () => new Promise((r) => {
        clearInterval(beat); clearInterval(mm); clearInterval(sw);
        TOURNEY.stop();
        for (const M of [...matches.values()]) closeMatch(M, 'The server is shutting down.');
        DATA.flush();
        for (const c of clients.values()) if (c.found) { clearTimeout(c.found.timer); c.found.done = true; }
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        server.close(() => r());
      });
      resolve({ server, wss, port: addr.port, close });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (CFG.dataDir === null) CFG.dataDir = path.join(ROOT, 'server', 'data');
  // Save what must survive before stopping (Ctrl+C or a service manager).
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { DATA.flush(); process.exit(0); });
  startServer();
}
