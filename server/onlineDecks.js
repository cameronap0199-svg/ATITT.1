// Online Decks (GDD 7.5): the community hub for deck compositions.
//
// Players publish a saved deck's composition (never cards) with a name, representative
// artwork, a description, an optional strategy guide and tags, as public, unlisted (anyone
// with its code or link), friends only or private (its creator only). Others browse
// collections and filters, open a deck's details, download copies into their Saved Decks,
// favourite, rate and comment; they follow creators (independently of friendship) and may be
// told about their new decks and updates. A creator updates a listing (each change of cards is
// a new revision; copies already downloaded never change) or unpublishes it. A deck published
// from a downloaded copy keeps its lineage: the listing it came from and the original creator.
//
// Integrity (7.5.4). Downloads, favourites and ratings count once per player; a rating needs a
// download first and never comes from the creator. Match statistics are verified: they come
// from the matches this server runs (Quick Play, Competitive and tournaments, against at least
// one other person) with the listing's exact composition, per rules version, at most
// DAILY_STATS a day from one player. Published text is refused when it holds strong language
// or links; publishing, comments and reports are rate-limited. Reports from REPORTS_HIDE
// players hide a listing or comment until a moderator (CFG.modCodes) reviews it. Blocks work
// both ways: a creator's decks are hidden from the players they blocked and from those who
// blocked them, and nobody sees the comments of a player they blocked.
import crypto from 'node:crypto';
import * as C from '../shared/constants.js';
import { validateDeck, deckSize, deckFactions, EDITORIAL_DECKS, editorialDeck } from '../shared/decks.js';
import { getCard } from '../shared/cards/index.js';
import { hasStrongLanguage, hasLink } from '../shared/textFilter.js';

export const VISIBILITY = ['public', 'unlisted', 'friends', 'private'];
export const VIEWS = ['featured', 'popular', 'new', 'following', 'trending', 'downloads', 'rated', 'underrated', 'review'];
export const PAGE = 24;
export const MAX_LISTINGS = 40;  // listings one creator may hold
export const MIN_SAMPLE = 10;    // matches before a win rate is shown
export const DAILY_STATS = 5;    // matches one player adds to one listing's statistics a day
export const REPORTS_HIDE = 3;   // reports from different players that hide content until reviewed
const MAX_REVISIONS = 20;
const MAX_COMMENTS = 200;
const TOMBS = 2000;
const WEEK = 7 * 24 * 3600 * 1000;
const EDITORIAL = 'The Knotwood Post';
const EDITORIAL_SINCE = Date.UTC(2026, 0, 1);
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^KW-\d{6}$/;

// A composition from a client: { cardId: copies }, legal under the standard rules.
export function cleanCards(v) {
  const bad = { ok: false, msg: 'That deck could not be read.' };
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad;
  const keys = Object.keys(v);
  if (keys.length > 200) return bad;
  const cards = {};
  for (const id of keys.sort()) {
    const n = v[id];
    if (!Number.isInteger(n) || n < 0 || n > 99) return bad;
    if (n) cards[id] = n;
  }
  const r = validateDeck(cards);
  return r.ok ? { ok: true, cards } : { ok: false, msg: r.errors[0] || 'That deck is not legal.' };
}
export const compositionKey = (cards) => crypto.createHash('sha256').update(Object.keys(cards).sort().map((id) => `${id}x${cards[id]}`).join('.')).digest('base64url').slice(0, 16);
const keyOfList = (list) => { const d = {}; for (const x of list) { const id = typeof x === 'string' ? x : x && x.id; d[id] = (d[id] || 0) + 1; } return compositionKey(d); };
// What changed between two compositions: [{ id, from, to }].
export function changes(a, b) {
  const out = [];
  for (const id of [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].sort()) {
    const from = (a && a[id]) || 0, to = (b && b[id]) || 0;
    if (from !== to) out.push({ id, from, to });
  }
  return out;
}
// Multi-line text (descriptions and guides): control characters out, at most one blank line.
const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
export const cleanTags = (v) => [...new Set((Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
  .map((x) => String(x).toLowerCase().trim().replace(/^#/, '').replace(/\s+/g, '-').replace(/[^\p{L}\p{N}-]/gu, '').replace(/^-+|-+$/g, '').slice(0, 20))
  .filter((x) => x.length >= 2))].slice(0, 6);

export function installOnlineDecks(X) {
  const { HANDLERS, CFG, clientByCode, send, error, allow, str, mutual, deliver, log } = X;
  const clock = () => (X.now ? X.now() : Date.now());
  const listings = new Map();  // id -> listing
  const byKey = new Map();     // composition key -> Set of listing ids (verified statistics)
  const creators = new Map();  // friend code -> creator
  const following = new Map(); // follower code -> Set of creator codes
  const tombs = new Map();     // unpublished listings, for the lineage of their variants: id -> { id, name, owner }

  // ---- who sees what ---------------------------------------------------------------------
  const who = (c) => c.code || (c.accountId ? 'a:' + c.accountId : 'c:' + c.id);
  const isMod = (c) => !!(c.code && CFG.modCodes && CFG.modCodes.has(c.code));
  const own = (L, c) => !!(c.code && L.owner.code && L.owner.code === c.code);
  const creatorName = (code, fallback) => { const o = code ? clientByCode(code) : null; return (o && o.profile.name) || (creators.get(code) || {}).name || fallback; };
  // Has `code` blocked `other`? The creator's choices are remembered while they are away.
  const hasBlocked = (code, other) => { if (!code || !other) return false; const o = clientByCode(code); if (o) return o.blocked.has(other); const k = creators.get(code); return !!(k && k.blocked.has(other)); };
  const blockedWith = (c, code) => !!(code && (c.blocked.has(code) || (c.code && hasBlocked(code, c.code))));
  // Friends: both list each other (the creator's list as last seen when they are away).
  function friendOf(code, c) {
    if (!code || !c.code || !c.watch.has(code)) return false;
    const o = clientByCode(code);
    if (o) return mutual(c, o);
    const k = creators.get(code);
    return !!(k && k.friends.has(c.code));
  }
  function canSee(L, c) {
    if (own(L, c) || isMod(c)) return true;
    if (L.removed || L.hidden || blockedWith(c, L.owner.code)) return false;
    if (L.visibility === 'private') return false;
    if (L.visibility === 'friends') return friendOf(L.owner.code, c);
    return true;
  }
  // Browsing lists public decks, and friends-only decks to the creator's friends.
  const listed = (L, c) => !L.hidden && !L.removed && (L.visibility === 'public' || L.visibility === 'friends') && canSee(L, c);

  // ---- figures -----------------------------------------------------------------------------
  function rating(L) {
    let sum = 0;
    for (const v of L.ratings.values()) sum += v;
    const n = L.ratings.size;
    return { avg: n ? Math.round((sum / n) * 10) / 10 : 0, n, sum };
  }
  const bayes = (L) => { const r = rating(L); return (r.sum + 3.5 * 3) / (r.n + 3); };
  const recent = (L, now) => { let n = 0; for (const at of L.downloads.values()) if (now - at < WEEK) n++; return n; };
  const pop = (L) => { let boost = 0; for (const v of L.ratings.values()) boost += v - 3; return L.downloads.size + 3 * L.favs.size + boost; };
  function statsOf(L, rules = C.RULES_VERSION) {
    const s = L.stats[rules] || { m: 0, w: 0, cm: 0, cw: 0 };
    return { rules, m: s.m, w: s.m >= MIN_SAMPLE ? s.w : null, cm: s.cm, cw: s.cm >= MIN_SAMPLE ? s.cw : null };
  }
  const ownerView = (L) => {
    if (L.editorial) return { code: null, name: EDITORIAL, avatar: null, frame: null, editorial: true };
    const k = creators.get(L.owner.code) || {};
    return { code: L.owner.code, name: creatorName(L.owner.code, L.owner.name), avatar: k.avatar || null, frame: k.frame || null };
  };
  const factionsOf = (L) => Object.keys(deckFactions(L.cards));
  function shownComments(L, c) {
    const mod = isMod(c);
    return L.comments.filter((x) => (mod || !x.hidden) && !c.blocked.has(x.by));
  }
  function row(L, c, now = clock()) {
    const mine = own(L, c), mod = isMod(c);
    const out = {
      id: L.id, name: L.name, owner: ownerView(L), editorial: !!L.editorial, desc: L.desc.length > 160 ? L.desc.slice(0, 157) + '…' : L.desc,
      tags: L.tags, cover: L.cover, cards: L.cards, size: L.size, rules: L.rules, rev: L.rev, created: L.created, updated: L.updated,
      downloads: L.downloads.size, recent: recent(L, now), favorites: L.favs.size, rating: (({ avg, n }) => ({ avg, n }))(rating(L)), comments: shownComments(L, c).length,
      featured: !!L.featured, visibility: L.visibility, factions: factionsOf(L),
      origin: L.origin ? { id: L.origin.id, name: L.origin.name, owner: L.origin.owner } : null,
      stats: statsOf(L), mine, fav: !!(c.code && L.favs.has(c.code)), stars: (c.code && L.ratings.get(c.code)) || 0, downloaded: L.downloads.has(who(c)),
    };
    if (mine || mod) Object.assign(out, { hidden: !!L.hidden, removed: L.removed || null });
    if (mod) out.reports = L.reports.size + L.comments.reduce((t, x) => t + x.reports.size, 0);
    return out;
  }
  // A listing named by lineage: open when the viewer may see it, otherwise its name only.
  function ref(id, snap) {
    const L = listings.get(id);
    if (L) return { id, name: L.name, owner: ownerView(L).name, L };
    const T = tombs.get(id);
    if (T) return { id, name: T.name, owner: T.owner, gone: true };
    return snap ? { id, name: snap.name, owner: snap.owner, gone: true } : null;
  }
  function lineage(L, c) {
    const open = (r) => (r ? (r.L ? (canSee(r.L, c) ? { id: r.id, name: r.name, owner: r.owner } : { name: r.name, owner: r.owner, hidden: true }) : { name: r.name, owner: r.owner, gone: true }) : null);
    const origin = L.origin ? open(ref(L.origin.id, L.origin)) : null;
    const parent = L.parent && (!L.origin || L.parent !== L.origin.id) ? open(ref(L.parent)) : null;
    const variants = [...listings.values()].filter((V) => V !== L && (V.parent === L.id || (V.origin && V.origin.id === L.id)) && listed(V, c))
      .sort((a, b) => pop(b) - pop(a)).slice(0, 24).map((V) => ({ id: V.id, name: V.name, owner: ownerView(V).name, rev: V.rev, downloads: V.downloads.size, rating: rating(V).avg, direct: V.parent === L.id }));
    return { origin, parent, variants };
  }
  function brief(code, c) {
    const k = creators.get(code);
    if (!k) return null;
    const f = following.get(c.code);
    return {
      code, name: creatorName(code, k.name), avatar: k.avatar || null, frame: k.frame || null, followers: k.followers.size,
      following: !!(f && f.has(code)), notify: !!(c.code && k.followers.get(c.code)), friend: !!(c.code && c.watch.has(code)), self: c.code === code,
      decks: [...listings.values()].filter((L) => L.owner.code === code && (listed(L, c) || own(L, c))).length,
    };
  }
  function detail(L, c) {
    const mine = own(L, c);
    return {
      ...row(L, c), desc: L.desc, guide: L.guide, spoiler: !!L.spoiler,
      revisions: L.revisions.map((r, i) => ({ rev: r.rev, at: r.at, rules: r.rules, size: deckSize(r.cards), note: r.note, changes: i + 1 < L.revisions.length ? changes(L.revisions[i + 1].cards, r.cards) : [] })),
      comments: shownComments(L, c).map((x) => ({ id: x.id, by: { code: x.by, name: creatorName(x.by, x.name) }, text: x.text, at: x.at, mine: x.by === c.code, hidden: isMod(c) ? !!x.hidden : undefined, reports: isMod(c) ? x.reports.size : undefined })),
      lineage: lineage(L, c),
      statsBy: Object.keys(L.stats).sort().reverse().map((r) => statsOf(L, r)),
      creator: L.editorial ? null : brief(L.owner.code, c),
      canRate: !mine && !!c.code && L.downloads.has(who(c)),
      canComment: !!c.code, mod: isMod(c), minSample: MIN_SAMPLE, now: clock(),
    };
  }

  // ---- changes -----------------------------------------------------------------------------
  function index(L, on) {
    const set = byKey.get(L.key) || new Set();
    if (on) set.add(L.id); else set.delete(L.id);
    if (set.size) byKey.set(L.key, set); else byKey.delete(L.key);
  }
  function creatorOf(c) {
    let k = creators.get(c.code);
    if (!k) { k = { code: c.code, name: c.profile.name, avatar: null, frame: null, since: clock(), followers: new Map(), friends: new Set(), blocked: new Set() }; creators.set(c.code, k); }
    return k;
  }
  // A creator's name, portrait, friends and blocks, as last seen (for when they are away).
  function touch(c) {
    if (!c || !c.code) return;
    const k = creators.get(c.code);
    if (!k) return;
    k.name = c.profile.name; k.avatar = c.profile.avatar || null; k.frame = c.profile.frame || null;
    k.friends = new Set(c.watch); k.blocked = new Set(c.blocked);
    save();
  }
  // Followers who asked to be told hear of a new deck, or a new revision, they may see.
  function tellFollowers(L, kind) {
    if (L.editorial || L.hidden || L.removed || !(L.visibility === 'public' || L.visibility === 'friends')) return;
    const k = creators.get(L.owner.code);
    if (!k) return;
    for (const [code, notify] of k.followers) {
      if (!notify || code === L.owner.code || hasBlocked(L.owner.code, code)) continue;
      const o = clientByCode(code);
      if (o && o.blocked.has(L.owner.code)) continue;
      if (L.visibility === 'friends' && !(k.friends.has(code) && (!o || o.watch.has(L.owner.code)))) continue;
      deliver(code, { t: 'decks.notice', kind, id: L.id, name: L.name, by: creatorName(L.owner.code, L.owner.name), rev: L.rev });
    }
  }
  const newId = () => { let id; do { id = 'D' + Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join(''); } while (listings.has(id) || tombs.has(id)); return id; };
  // The Knotwood Post's lists are always here, featured.
  function seed() {
    for (const e of EDITORIAL_DECKS) {
      const cards = editorialDeck(e.id);
      const key = compositionKey(cards);
      let L = listings.get(e.id);
      if (!L) {
        L = blank({ id: e.id, editorial: true, owner: { code: null, name: EDITORIAL }, name: e.name, desc: e.desc, tags: e.tags, cover: null, visibility: 'public', featured: true, created: EDITORIAL_SINCE });
        L.cards = cards; L.key = key; L.size = deckSize(cards); L.rules = C.RULES_VERSION;
        L.revisions = [{ rev: 1, at: EDITORIAL_SINCE, rules: C.RULES_VERSION, cards, note: '' }];
        listings.set(L.id, L); index(L, true);
      } else if (L.key !== key) {
        index(L, false);
        L.rev++; L.cards = cards; L.key = key; L.size = deckSize(cards); L.rules = C.RULES_VERSION; L.updated = clock();
        L.revisions = [{ rev: L.rev, at: L.updated, rules: C.RULES_VERSION, cards, note: 'Rebuilt for the current rules.' }, ...L.revisions].slice(0, MAX_REVISIONS);
        index(L, true);
      }
    }
  }
  function blank(o) {
    return {
      id: o.id, editorial: !!o.editorial, owner: o.owner, name: o.name, desc: o.desc || '', guide: o.guide || '', spoiler: !!o.spoiler, tags: o.tags || [], cover: o.cover || null,
      visibility: o.visibility || 'public', featured: !!o.featured, hidden: false, removed: null,
      cards: {}, key: '', size: 0, rules: C.RULES_VERSION, rev: 1, revisions: [], created: o.created || clock(), updated: o.created || clock(),
      origin: o.origin || null, parent: o.parent || null,
      downloads: new Map(), favs: new Set(), ratings: new Map(), comments: [], reports: new Map(), stats: {}, statDay: { day: '', n: {} },
    };
  }

  // ---- verified match statistics -----------------------------------------------------------
  // Called once when a match the server runs is over (before anyone is sent their result).
  function matchOver(M) {
    const r = M.G && M.G.s.result;
    if (!r || r.noContest || !M.eligible || !['quick', 'competitive', 'tournament'].includes(M.mode)) return;
    const P = M.G.s.players;
    const day = new Date(clock()).toISOString().slice(0, 10);
    M.seats.forEach((S, seat) => {
      if (S.kind !== 'human' || !Array.isArray(S.deck)) return;
      // Against at least one other person.
      if (!M.seats.some((o, j) => j !== seat && o.kind === 'human' && P[j] && P[seat] && P[j].team !== P[seat].team)) return;
      const ids = byKey.get(keyOfList(S.deck));
      if (!ids) return;
      const player = S.code || S.acct || S.cid;
      const won = (r.winners || []).includes(seat);
      const rated = M.mode !== 'quick';
      for (const id of ids) {
        const L = listings.get(id);
        if (!L) continue;
        if (L.statDay.day !== day) L.statDay = { day, n: {} };
        if ((L.statDay.n[player] || 0) >= DAILY_STATS) continue;
        L.statDay.n[player] = (L.statDay.n[player] || 0) + 1;
        const s = L.stats[C.RULES_VERSION] || (L.stats[C.RULES_VERSION] = { m: 0, w: 0, cm: 0, cw: 0 });
        s.m++; if (won) s.w++;
        if (rated) { s.cm++; if (won) s.cw++; }
      }
    });
    save();
  }

  // ---- persistence --------------------------------------------------------------------------
  const pack = (L) => ({ ...L, downloads: [...L.downloads], favs: [...L.favs], ratings: [...L.ratings], reports: [...L.reports], comments: L.comments.map((x) => ({ ...x, reports: [...x.reports] })) });
  function snapshot() {
    return {
      v: 1, listings: [...listings.values()].map(pack), tombs: [...tombs.values()],
      creators: [...creators.values()].map((k) => ({ ...k, followers: [...k.followers], friends: [...k.friends], blocked: [...k.blocked] })),
    };
  }
  function save() { if (X.data) X.data.later('decks', snapshot); }
  function load(json) {
    if (!json || json.v !== 1) return 0;
    let n = 0;
    for (const o of Array.isArray(json.creators) ? json.creators : []) {
      if (!o || !CODE_RE.test(o.code)) continue;
      try { creators.set(o.code, { code: o.code, name: str(o.name, 20) || o.code, avatar: o.avatar || null, frame: o.frame || null, since: +o.since || clock(), followers: new Map(o.followers || []), friends: new Set(o.friends || []), blocked: new Set(o.blocked || []) }); } catch { /* skip */ }
    }
    for (const [code, k] of creators) for (const f of k.followers.keys()) { const s = following.get(f) || new Set(); s.add(code); following.set(f, s); }
    for (const T of Array.isArray(json.tombs) ? json.tombs : []) if (T && typeof T.id === 'string') tombs.set(T.id, T);
    for (const o of Array.isArray(json.listings) ? json.listings : []) {
      if (!o || typeof o.id !== 'string' || !o.cards || typeof o.cards !== 'object') continue;
      try {
        const L = { ...o, downloads: new Map(o.downloads || []), favs: new Set(o.favs || []), ratings: new Map(o.ratings || []), reports: new Map(o.reports || []), comments: (o.comments || []).map((x) => ({ ...x, reports: new Map(x.reports || []) })), stats: o.stats || {}, statDay: o.statDay || { day: '', n: {} } };
        const old = listings.get(L.id);
        if (old) index(old, false);
        listings.set(L.id, L);
        index(L, true);
        if (!L.editorial) n++;
      } catch { /* skip a damaged listing */ }
    }
    seed();
    return n;
  }
  seed();

  // ---- requests -----------------------------------------------------------------------------
  const needCode = (c, re) => { if (c.code) return true; error(c, re, 'Online Decks need a valid friend code on this server.'); return false; };
  const busy = (c) => allow(c.decksRate || (c.decksRate = { t: 0, n: 0 }), 40, 10000);
  const ok = (c, m, extra = {}) => send(c, { t: 'decks.ok', re: m.t, id: typeof m.id === 'string' ? m.id : undefined, ...extra });
  function find(c, m) {
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    const L = listings.get(id) || listings.get(id.toUpperCase());
    if (!L || !canSee(L, c)) { error(c, m.t, 'That deck is not published, or is not shared with you.', 'missing'); return null; }
    return L;
  }
  // Published text: no strong language, no links.
  // The filters' tags, as creators write them in the game's languages.
  const TAG_ALIASES = { beginner: ['beginner', 'beginner-friendly', 'principiante', 'principiantes', 'novato', 'novatos'], competitive: ['competitive', 'competitivo', 'competitiva'], experimental: ['experimental', 'experimentales'] };
  const tagged = (L, k) => TAG_ALIASES[k].some((x) => L.tags.includes(x));
  function badText(list) {
    if (list.some((s) => hasStrongLanguage(s))) return 'Published decks cannot contain strong language.';
    if (list.some((s) => hasLink(s))) return 'Links are not allowed in published decks.';
    return null;
  }

  Object.assign(HANDLERS, {
    // Collections and filters over the decks this player may browse.
    'decks.browse'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const view = VIEWS.includes(m.view) ? m.view : 'featured';
      const F = m.filters && typeof m.filters === 'object' ? m.filters : {};
      const now = clock();
      let list;
      if (view === 'review') list = isMod(c) ? [...listings.values()].filter((L) => L.hidden || L.reports.size || L.comments.some((x) => x.hidden || x.reports.size)) : [];
      else list = [...listings.values()].filter((L) => listed(L, c));
      if (view === 'featured') list = list.filter((L) => L.featured);
      if (view === 'following') { const f = following.get(c.code) || new Set(); list = list.filter((L) => f.has(L.owner.code)); }
      if (F.friends) list = list.filter((L) => L.owner.code && c.watch.has(L.owner.code));
      if (F.competitive) list = list.filter((L) => tagged(L, 'competitive') || statsOf(L).cm >= 5);
      if (F.experimental) list = list.filter((L) => tagged(L, 'experimental'));
      if (F.beginner) list = list.filter((L) => tagged(L, 'beginner'));
      if (typeof F.faction === 'string' && C.FACTIONS.includes(F.faction)) list = list.filter((L) => factionsOf(L).includes(F.faction));
      if (F.owned && typeof F.owned === 'object' && !Array.isArray(F.owned) && Object.keys(F.owned).length <= 400) {
        const have = F.owned;
        list = list.filter((L) => Object.entries(L.cards).every(([id, n]) => Number.isInteger(have[id]) && have[id] >= n));
      }
      const q = str(m.q, 60).toLowerCase();
      if (q) {
        list = list.filter((L) => L.name.toLowerCase().includes(q) || L.desc.toLowerCase().includes(q) || L.tags.some((t) => t.includes(q)) || ownerView(L).name.toLowerCase().includes(q)
          || Object.keys(L.cards).some((id) => (getCard(id) || { name: '' }).name.toLowerCase().includes(q)));
      }
      let cmp;
      if (view === 'new') cmp = (a, b) => b.created - a.created;
      else if (view === 'following') cmp = (a, b) => b.updated - a.updated;
      else if (view === 'trending') { list = list.filter((L) => recent(L, now) > 0); cmp = (a, b) => recent(b, now) - recent(a, now) || pop(b) - pop(a); }
      else if (view === 'downloads') cmp = (a, b) => b.downloads.size - a.downloads.size || b.created - a.created;
      else if (view === 'rated') { list = list.filter((L) => L.ratings.size); cmp = (a, b) => bayes(b) - bayes(a) || b.ratings.size - a.ratings.size; }
      else if (view === 'underrated') {
        const d = list.map((L) => L.downloads.size).sort((a, b) => a - b);
        const median = d.length ? d[Math.floor(d.length / 2)] : 0;
        list = list.filter((L) => L.ratings.size && bayes(L) >= 3.6 && L.downloads.size <= Math.max(5, median));
        cmp = (a, b) => bayes(b) - bayes(a);
      } else if (view === 'review') cmp = (a, b) => (b.reports.size - a.reports.size) || b.updated - a.updated;
      else cmp = (a, b) => pop(b) - pop(a) || b.updated - a.updated;
      list.sort(cmp);
      const page = Number.isInteger(m.page) && m.page >= 0 ? Math.min(m.page, 100) : 0;
      const slice = list.slice(page * PAGE, (page + 1) * PAGE);
      send(c, { t: 'decks.list', view, page, total: list.length, more: list.length > (page + 1) * PAGE, list: slice.map((L) => row(L, c, now)), social: !!c.code, mod: isMod(c), rules: C.RULES_VERSION });
    },
    'decks.get'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const L = find(c, m);
      if (L) send(c, { t: 'decks.detail', id: L.id, deck: detail(L, c) });
    },
    // The player's own listings and the creators they follow.
    'decks.mine'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const list = c.code ? [...listings.values()].filter((L) => own(L, c)).sort((a, b) => b.updated - a.updated).map((L) => row(L, c)) : [];
      const fol = [...(following.get(c.code) || [])].map((code) => brief(code, c)).filter((b) => b && !blockedWith(c, b.code));
      const k = creators.get(c.code);
      send(c, { t: 'decks.mine', list, following: fol, followers: k ? k.followers.size : 0, social: !!c.code, mod: isMod(c), max: MAX_LISTINGS });
    },
    // Which revision each listing is at (copies on this device compare themselves).
    'decks.check'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const revs = {};
      for (const id of Array.isArray(m.ids) ? m.ids.filter((x) => typeof x === 'string').slice(0, 100) : []) {
        const L = listings.get(id);
        revs[id] = L && canSee(L, c) ? { rev: L.rev, name: L.name, updated: L.updated } : null;
      }
      send(c, { t: 'decks.revs', revs });
    },
    'decks.creator'(c, m) {
      if (!busy(c)) return error(c, m.t, 'Too many requests: try again shortly.');
      const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
      const k = creators.get(code);
      if (!k || blockedWith(c, code)) return error(c, m.t, 'No creator with that code has published decks here.');
      const all = [...listings.values()].filter((L) => L.owner.code === code);
      const shown = all.filter((L) => listed(L, c) || own(L, c));
      const pub = all.filter((L) => !L.hidden && !L.removed && L.visibility !== 'private');
      let sum = 0, n = 0, cm = 0, cw = 0;
      for (const L of pub) { for (const v of L.ratings.values()) { sum += v; n++; } const s = L.stats[C.RULES_VERSION]; if (s) { cm += s.cm; cw += s.cw; } }
      send(c, {
        t: 'decks.creator', ...brief(code, c), since: k.since,
        list: shown.sort((a, b) => b.updated - a.updated).map((L) => row(L, c)),
        downloads: pub.reduce((t, L) => t + L.downloads.size, 0), favorites: pub.reduce((t, L) => t + L.favs.size, 0),
        rating: { avg: n ? Math.round((sum / n) * 10) / 10 : 0, n }, features: pub.filter((L) => L.featured).length,
        competitive: { rules: C.RULES_VERSION, m: cm, w: cm >= MIN_SAMPLE ? cw : null }, minSample: MIN_SAMPLE,
      });
    },

    // Publish a saved deck, or update a listing (base: the revision the creator last saw).
    'decks.publish'(c, m) {
      if (!needCode(c, m.t)) return;
      const L0 = typeof m.id === 'string' && m.id ? listings.get(m.id) : null;
      if (m.id && (!L0 || !own(L0, c))) return error(c, m.t, 'That listing is not yours to update.');
      if (L0 && L0.removed) return error(c, m.t, 'This listing was removed by moderation and cannot be updated.');
      if (!allow(c.publishRate || (c.publishRate = { t: 0, n: 0 }), 8, 10 * 60 * 1000)) return error(c, m.t, 'You are publishing very often: try again in a few minutes.');
      const comp = cleanCards(m.cards);
      if (!comp.ok) return error(c, m.t, comp.msg);
      const cards = comp.cards;
      const name = str(m.name, 30).replace(/\s+/g, ' ');
      if (name.length < 2) return error(c, m.t, 'Give the deck a name of at least 2 characters.');
      const desc = text(m.desc, 600), guide = text(m.guide, 4000), note = str(m.note, 140), tags = cleanTags(m.tags);
      const why = badText([name, desc, guide, note, ...tags]);
      if (why) return error(c, m.t, why);
      const visibility = VISIBILITY.includes(m.visibility) ? m.visibility : 'public';
      const cover = typeof m.cover === 'string' && cards[m.cover] ? m.cover : null;
      const key = compositionKey(cards);
      const now = clock();
      const k = creatorOf(c);
      touch(c);
      if (L0) {
        if (m.base !== L0.rev) return error(c, m.t, `This listing changed since you opened it: it is now at revision ${L0.rev}. Open it again, then publish your changes.`, 'conflict');
        const dup = [...listings.values()].find((L) => L !== L0 && own(L, c) && L.key === key);
        if (dup) return error(c, m.t, `You have already published this composition as “${dup.name}”.`);
        const wasShown = L0.visibility === 'public' || L0.visibility === 'friends';
        Object.assign(L0, { name, desc, guide, spoiler: !!m.spoiler, tags, cover, visibility, updated: now });
        L0.owner.name = c.profile.name;
        let revised = false;
        if (L0.key !== key) {
          index(L0, false);
          L0.rev++; L0.cards = cards; L0.key = key; L0.size = deckSize(cards); L0.rules = C.RULES_VERSION;
          L0.revisions = [{ rev: L0.rev, at: now, rules: C.RULES_VERSION, cards, note }, ...L0.revisions].slice(0, MAX_REVISIONS);
          index(L0, true);
          revised = true;
        }
        save();
        if (revised) tellFollowers(L0, 'update');
        else if (!wasShown) tellFollowers(L0, 'new');
        send(c, { t: 'decks.published', id: L0.id, rev: L0.rev, created: false, revised, deck: detail(L0, c) });
        return;
      }
      const mine = [...listings.values()].filter((L) => own(L, c));
      if (mine.length >= MAX_LISTINGS) return error(c, m.t, `You have published the most decks one player may (${MAX_LISTINGS}). Unpublish one first.`);
      const dup = mine.find((L) => L.key === key);
      if (dup) return error(c, m.t, `You have already published this composition as “${dup.name}”. Update that listing instead.`);
      // Lineage: a deck downloaded from a listing keeps its original creator.
      let origin = null, parent = null;
      if (typeof m.from === 'string' && m.from) {
        const P = listings.get(m.from);
        const T = tombs.get(m.from);
        if (P && canSee(P, c)) { parent = P.id; origin = P.origin || { id: P.id, name: P.name, owner: ownerView(P).name }; }
        else if (T) { parent = T.id; origin = T.origin || { id: T.id, name: T.name, owner: T.owner }; }
      }
      const L = blank({ id: newId(), owner: { code: c.code, name: c.profile.name }, name, desc, guide, spoiler: !!m.spoiler, tags, cover, visibility, origin, parent, created: now });
      L.cards = cards; L.key = key; L.size = deckSize(cards);
      L.revisions = [{ rev: 1, at: now, rules: C.RULES_VERSION, cards, note }];
      listings.set(L.id, L);
      index(L, true);
      if (!k.since) k.since = now;
      save();
      tellFollowers(L, 'new');
      send(c, { t: 'decks.published', id: L.id, rev: 1, created: true, revised: false, deck: detail(L, c) });
    },
    // Unpublishing removes the listing; copies already downloaded stay with their owners.
    'decks.unpublish'(c, m) {
      if (!needCode(c, m.t)) return;
      const L = typeof m.id === 'string' ? listings.get(m.id) : null;
      if (!L || !own(L, c)) return error(c, m.t, 'That listing is not yours.');
      listings.delete(L.id);
      index(L, false);
      tombs.set(L.id, { id: L.id, name: L.name, owner: creatorName(L.owner.code, L.owner.name), origin: L.origin });
      if (tombs.size > TOMBS) tombs.delete(tombs.keys().next().value);
      save();
      ok(c, m);
    },
    // A copy into Saved Decks: counted once per player.
    'decks.download'(c, m) {
      if (!allow(c.decksAct || (c.decksAct = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const L = find(c, m);
      if (!L) return;
      if (!own(L, c) && !L.downloads.has(who(c))) { L.downloads.set(who(c), clock()); save(); }
      send(c, { t: 'decks.downloaded', id: L.id, rev: L.rev, name: L.name, cards: L.cards, cover: L.cover, tags: L.tags, owner: ownerView(L), origin: L.origin ? { ...L.origin } : null, downloads: L.downloads.size });
    },
    'decks.favorite'(c, m) {
      if (!needCode(c, m.t)) return;
      if (!allow(c.decksAct || (c.decksAct = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const L = find(c, m);
      if (!L) return;
      if (own(L, c)) return error(c, m.t, 'You cannot favorite your own deck.');
      if (m.on) L.favs.add(c.code); else L.favs.delete(c.code);
      save();
      ok(c, m, { on: !!m.on, favorites: L.favs.size });
    },
    'decks.rate'(c, m) {
      if (!needCode(c, m.t)) return;
      if (!allow(c.decksAct || (c.decksAct = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const L = find(c, m);
      if (!L) return;
      if (own(L, c)) return error(c, m.t, 'You cannot rate your own deck.');
      if (!L.downloads.has(who(c))) return error(c, m.t, 'Download the deck before rating it.');
      const stars = Number.isInteger(m.stars) && m.stars >= 0 && m.stars <= 5 ? m.stars : null;
      if (stars == null) return error(c, m.t, 'Ratings are from 1 to 5 stars.');
      if (stars) L.ratings.set(c.code, stars); else L.ratings.delete(c.code);
      save();
      const r = rating(L);
      ok(c, m, { stars, rating: { avg: r.avg, n: r.n } });
    },
    'decks.comment'(c, m) {
      if (!needCode(c, m.t)) return;
      const L = find(c, m);
      if (!L) return;
      if (!allow(c.commentRate || (c.commentRate = { t: 0, n: 0 }), 6, 60000)) return error(c, m.t, 'You are commenting too quickly: wait a moment.');
      const body = str(m.text, 400).replace(/\s+/g, ' ');
      if (body.length < 2) return error(c, m.t, 'Write a comment first.');
      if (hasLink(body)) return error(c, m.t, 'Links are not allowed in comments.');
      const now = clock();
      if (L.comments.some((x) => x.by === c.code && x.text === body && now - x.at < 10 * 60000)) return error(c, m.t, 'You already posted that comment.');
      const x = { id: 'c' + X.rid(5), by: c.code, name: c.profile.name, text: body, at: now, hidden: false, reports: new Map() };
      L.comments.push(x);
      if (L.comments.length > MAX_COMMENTS) L.comments.splice(0, L.comments.length - MAX_COMMENTS);
      save();
      ok(c, m, { cid: x.id });
    },
    // A comment's author removes it; the deck's creator and moderators may too.
    'decks.uncomment'(c, m) {
      if (!needCode(c, m.t)) return;
      const L = find(c, m);
      if (!L) return;
      const i = L.comments.findIndex((x) => x.id === m.cid);
      if (i < 0) return error(c, m.t, 'That comment is no longer there.');
      if (L.comments[i].by !== c.code && !own(L, c) && !isMod(c)) return error(c, m.t, 'You can only remove your own comments, or comments on your own decks.');
      L.comments.splice(i, 1);
      save();
      ok(c, m, { cid: m.cid });
    },
    'decks.report'(c, m) {
      if (!needCode(c, m.t)) return;
      const L = find(c, m);
      if (!L) return;
      if (!allow(c.deckReportRate || (c.deckReportRate = { t: 0, n: 0 }), 10, 10 * 60000)) return error(c, m.t, 'Please wait before sending another report.');
      const reason = str(m.reason, 200) || 'no reason given';
      const x = typeof m.cid === 'string' ? L.comments.find((y) => y.id === m.cid) : null;
      if (m.cid && !x) return error(c, m.t, 'That comment is no longer there.');
      if (x ? x.by === c.code : own(L, c)) return error(c, m.t, 'You cannot report your own content.');
      const target = x || L;
      target.reports.set(c.code, reason);
      if (target.reports.size >= REPORTS_HIDE && !target.hidden) target.hidden = true;
      console.log(`[report] ${new Date().toISOString()} ${c.code} reported deck ${L.id}${x ? ` comment ${x.id} by ${x.by}` : ` by ${L.owner.code || EDITORIAL}`}: ${reason}`);
      save();
      ok(c, m, { cid: x ? x.id : undefined });
    },
    // Following a creator is independent of friendship; notify: hear of new decks and updates.
    'decks.follow'(c, m) {
      if (!needCode(c, m.t)) return;
      if (!allow(c.decksAct || (c.decksAct = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
      const k = creators.get(code);
      if (!k || blockedWith(c, code)) return error(c, m.t, 'No creator with that code has published decks here.');
      if (code === c.code) return error(c, m.t, 'You cannot follow yourself.');
      const mine = following.get(c.code) || new Set();
      if (m.on) {
        if (!k.followers.has(c.code) && mine.size >= 500) return error(c, m.t, 'You follow as many creators as one player may.');
        k.followers.set(c.code, m.notify !== false); mine.add(code);
      } else { k.followers.delete(c.code); mine.delete(code); }
      if (mine.size) following.set(c.code, mine); else following.delete(c.code);
      save();
      send(c, { t: 'decks.ok', re: m.t, code, on: !!m.on, notify: !!(m.on && m.notify !== false), followers: k.followers.size });
    },
    // Moderators (CFG.modCodes): feature, hide, restore or remove listings, and review comments.
    'decks.moderate'(c, m) {
      if (!isMod(c)) return error(c, m.t, 'Only moderators can do that.');
      const L = typeof m.id === 'string' ? listings.get(m.id) : null;
      if (!L) return error(c, m.t, 'That deck is not published.');
      const reason = str(m.reason, 200);
      if (typeof m.cid === 'string') {
        const x = L.comments.find((y) => y.id === m.cid);
        if (!x) return error(c, m.t, 'That comment is no longer there.');
        if (m.action === 'hide') x.hidden = true;
        else if (m.action === 'restore') { x.hidden = false; x.reports.clear(); }
        else if (m.action === 'remove') L.comments.splice(L.comments.indexOf(x), 1);
        else return error(c, m.t, 'Unknown action.');
      } else if (m.action === 'feature' || m.action === 'unfeature') L.featured = m.action === 'feature';
      else if (m.action === 'hide') L.hidden = true;
      else if (m.action === 'restore') { L.hidden = false; L.removed = null; L.reports.clear(); }
      else if (m.action === 'remove') { L.removed = reason || 'Removed by a moderator.'; L.hidden = true; }
      else if (m.action === 'clear') L.reports.clear();
      else return error(c, m.t, 'Unknown action.');
      log(`[decks] ${c.code} ${m.action} ${L.id}${m.cid ? ' comment ' + m.cid : ''}${reason ? ': ' + reason : ''}`);
      save();
      ok(c, m, { action: m.action, cid: m.cid });
    },
  });

  return { load, snapshot, matchOver, touch, get: (id) => listings.get(id) || null, count: () => [...listings.values()].filter((L) => !L.editorial).length };
}
