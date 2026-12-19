// Competitive standings (GDD 6.3, 20.16): server-authoritative ratings for each format,
// from eligible Competitive matches this server ran. Computer-controlled participants count
// as opponents but never hold positions or records. Each format keeps its own rating,
// season record and standings in three scopes (Global, regional and Friends), for the
// current season or an earlier one. A player's Ratings privacy decides who sees them there:
// public on every list, friends on their friends' lists, private only on their own screen.
import * as C from '../shared/constants.js';
import { ratingChange, rollSeason, seasonKey, RATING_START } from '../shared/progression.js';
import { canSee } from '../shared/privacy.js';

export const REGIONS = C.LADDER_REGION_IDS;
export const SCOPES = ['global', 'region', 'friends'];
const PAGE = 50;
const KEEP_SEASONS = 8;
const CODE_RE = /^KW-\d{6}$/;

export function installLadder(X) {
  const { HANDLERS, CFG, send, error, allow, mutual, clientByCode, data } = X;
  const recs = new Map();  // account id -> record
  const codes = new Map(); // friend code -> account id
  const cache = new Map(); // `${format}|${season}|${placement}` -> sorted standings
  const clock = () => (X.now ? X.now() : Date.now());

  const blankFormat = (now) => ({ r: RATING_START, peak: RATING_START, games: 0, wins: 0, season: seasonKey(now), seasonPeak: RATING_START, seasonGames: 0, seasonWins: 0 });
  function changed() { cache.clear(); data.later('ladder', save); }

  // A connected player's record, created on their first rated match. The profile parts (name,
  // portrait, region, privacy, friends) follow the latest connection.
  function recOf(acct, create = false) {
    let R = recs.get(acct);
    if (!R && create) { R = { id: acct, code: null, name: 'Wanderer', avatar: null, title: null, frame: null, banner: null, region: null, stats: 'public', card: 'public', pcard: null, friends: [], blocked: [], formats: {}, seasons: {}, seen: clock() }; recs.set(acct, R); }
    return R || null;
  }
  function touch(c) {
    const R = c && c.accountId ? recs.get(c.accountId) : null;
    if (!R) return;
    const P = c.profile || {};
    const pc = P.card || null;
    const before = JSON.stringify(R);
    Object.assign(R, {
      code: c.code || R.code, name: P.name || R.name, avatar: P.avatar || null, title: P.title || null, frame: P.frame || null, banner: P.banner || null,
      region: REGIONS.includes(c.region) ? c.region : null, stats: c.privacy.stats, card: c.privacy.card,
      pcard: pc ? { level: pc.level, featured: pc.featured, faction: pc.faction, showcase: pc.showcase } : null,
      friends: [...c.watch].slice(0, 500), blocked: [...c.blocked].slice(0, 500),
    });
    if (R.code) codes.set(R.code, R.id);
    if (JSON.stringify(R) !== before) { R.seen = clock(); changed(); }
  }
  // One format of a record, moved into the current season (the season that ended is kept).
  function formatOf(R, f, now = clock()) {
    const F = R.formats[f] || (R.formats[f] = blankFormat(now));
    const ended = rollSeason(F, now);
    if (ended && ended.games > 0 && ended.season) {
      const S = R.seasons[ended.season] || (R.seasons[ended.season] = {});
      S[f] = { r: ended.r, peak: ended.peak, games: ended.games, wins: ended.wins };
      const keys = Object.keys(R.seasons).sort().reverse();
      for (const k of keys.slice(KEEP_SEASONS)) delete R.seasons[k];
    }
    if (ended) changed();
    return F;
  }
  // A season's line for one format: the live record while that season runs, then the archive.
  function lineFor(R, f, key) {
    const F = R.formats[f];
    if (F && F.season === key) return { r: F.r, peak: F.seasonPeak, games: F.seasonGames, wins: F.seasonWins };
    return (R.seasons[key] && R.seasons[key][f]) || null;
  }
  const publicLine = (F) => ({ r: F.r, peak: F.peak, games: F.games, wins: F.wins, humanGames: F.humanGames || 0, season: F.season, seasonPeak: F.seasonPeak, seasonGames: F.seasonGames, seasonWins: F.seasonWins });

  // The rating a player brings to a Competitive queue: the server's, never the one claimed.
  function ratingFor(c, f) {
    const R = c && c.accountId ? recs.get(c.accountId) : null;
    return R && R.formats[f] ? formatOf(R, f).r : RATING_START;
  }
  // Ratings for the Player Card shown in matches: the formats this server has rated.
  function cardRatings(c) {
    const R = c && c.accountId ? recs.get(c.accountId) : null;
    const out = {};
    if (R) for (const f of C.FORMAT_IDS) if (R.formats[f] && R.formats[f].games > 0) out[f] = formatOf(R, f).r;
    return out;
  }

  // ---------------------------------------------------------------------------------------
  // Rating a seat once its result is final (6.3 / 20.16): 1v1 outcome, 2v2 team outcome
  // against team skill, Free-for-All placement against the other participants. Skill comes
  // from the ratings everyone brought into the match; void matches are never rated.
  // ---------------------------------------------------------------------------------------
  function rateSeat(M, seat, sum) {
    M.rated = M.rated || new Map();
    if (M.rated.has(seat)) return M.rated.get(seat);
    const S = M.seats[seat];
    const outcome = sum.draw ? 0.5 : M.format === 'ffa4' ? ({ 1: 1, 2: 0.66, 3: 0.33 }[sum.placement] ?? 0) : sum.won ? 1 : 0;
    const avg = (list) => Math.round(list.reduce((a, o) => a + (o.rating ?? RATING_START), 0) / Math.max(1, list.length));
    const opp = avg(M.seats.filter((_, j) => j !== seat && !M.G.allied(j, seat)));
    const own = M.format === '2v2' ? avg(M.seats.filter((_, j) => j === seat || M.G.allied(j, seat))) : (S.rating ?? RATING_START);
    const res = { format: M.format, outcome, opp };
    const R = S.kind === 'human' && S.acct ? recOf(S.acct, true) : null;
    if (R) {
      const c = X.clientOf(S);
      if (c && c.accountId === R.id) touch(c);
      else if (!R.code && S.code) { R.code = S.code; R.name = S.name; codes.set(S.code, R.id); }
      const F = formatOf(R, M.format);
      const delta = ratingChange(own, F.games, outcome, opp);
      F.r = Math.max(0, F.r + delta);
      F.peak = Math.max(F.peak, F.r);
      F.seasonPeak = Math.max(F.seasonPeak, F.r);
      F.games++; F.seasonGames++;
      if (outcome === 1) { F.wins++; F.seasonWins++; }
      // Human-only and computer-assisted results are told apart for auditing (6.3).
      if (!M.seats.some((o) => o.kind !== 'human')) F.humanGames = (F.humanGames || 0) + 1;
      changed();
      Object.assign(res, { delta, ...publicLine(F), placement: CFG.ladderPlacement });
      const pos = positionOf(R, M.format, F.season);
      if (pos) res.pos = pos;
    }
    M.rated.set(seat, res);
    return res;
  }

  // ---------------------------------------------------------------------------------------
  // Standings
  // ---------------------------------------------------------------------------------------
  function standings(f, key) {
    const k = `${f}|${key}|${CFG.ladderPlacement}`;
    let list = cache.get(k);
    if (list) return list;
    list = [];
    for (const R of recs.values()) {
      const L = lineFor(R, f, key);
      if (L && L.games >= CFG.ladderPlacement) list.push({ R, L });
    }
    list.sort((a, b) => b.L.r - a.L.r || b.L.wins - a.L.wins || b.L.games - a.L.games || a.R.name.localeCompare(b.R.name) || (a.R.id < b.R.id ? -1 : 1));
    cache.set(k, list);
    return list;
  }
  // Friends on the standings: mutual friends as the server knows them (live lists for
  // connected players, the last lists it saw otherwise). Blocks always win.
  function friendsWith(c, R) {
    if (!c.code || !R.code || R.id === c.accountId) return false;
    const o = clientByCode(R.code);
    if (o && o.accountId === R.id) return mutual(c, o);
    return c.watch.has(R.code) && R.friends.includes(c.code) && !c.blocked.has(R.code) && !R.blocked.includes(c.code);
  }
  const blockedEither = (c, R) => !!(R.code && c.blocked.has(R.code)) || !!(c.code && R.blocked.includes(c.code));
  // Global and regional positions count public players only, so a position reads the same
  // for everyone; a player hidden there still sees where their rating would place them.
  function scoped(c, f, key, scope) {
    const all = standings(f, key);
    if (scope === 'friends') return all.filter(({ R }) => R.id === c.accountId || (R.stats !== 'private' && friendsWith(c, R)));
    const region = scope === 'region' ? c.region : null;
    return all.filter(({ R }) => R.stats === 'public' && (!region || R.region === region));
  }
  function positionOf(R, f, key) {
    const list = standings(f, key).filter((x) => x.R.stats === 'public');
    const i = list.findIndex((x) => x.R === R);
    return i >= 0 ? i + 1 : null;
  }
  const rowOf = (c, { R, L }, pos) => ({
    pos, code: R.code, name: R.name, avatar: R.avatar, title: R.title, frame: R.frame,
    r: L.r, peak: L.peak, games: L.games, wins: L.wins,
    me: R.id === c.accountId || undefined, friend: friendsWith(c, R) || undefined,
  });
  function seasonsKnown() {
    const keys = new Set([seasonKey(clock())]);
    for (const R of recs.values()) { for (const k of Object.keys(R.seasons)) keys.add(k); for (const F of Object.values(R.formats)) if (F.season) keys.add(F.season); }
    return [...keys].sort().reverse().slice(0, KEEP_SEASONS);
  }

  // A player's Player Card from the standings (6.3: "selecting a player opens permitted
  // Profile information"): name and portrait always; details and ratings as their privacy
  // allows this viewer.
  function cardFor(c, R) {
    const self = R.id === c.accountId;
    const friend = friendsWith(c, R);
    const see = (lvl) => canSee(lvl, self ? 'self' : friend ? 'friend' : 'public'); // the rule Profile's preview shows (2.6)
    const out = { code: R.code, name: R.name, avatar: R.avatar, title: R.title, frame: R.frame, banner: R.banner, region: see(R.stats) ? R.region : null, friend, self, card: see(R.card) ? R.pcard : null, ratings: null, seasons: null };
    if (see(R.stats)) {
      out.ratings = {};
      for (const f of C.FORMAT_IDS) if (R.formats[f] && R.formats[f].games > 0) {
        const F = formatOf(R, f);
        out.ratings[f] = { ...publicLine(F), pos: positionOf(R, f, F.season) };
      }
      out.seasons = Object.entries(R.seasons).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([key, S]) => ({ key, formats: S }));
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------
  Object.assign(HANDLERS, {
    'ladder.get'(c, m) {
      if (!allow(c.ladderRate || (c.ladderRate = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const f = C.FORMAT_IDS.includes(m.format) ? m.format : '1v1';
      const scope = SCOPES.includes(m.scope) ? m.scope : 'global';
      const seasons = seasonsKnown();
      const cur = seasonKey(clock());
      const key = typeof m.season === 'string' && seasons.includes(m.season) ? m.season : cur;
      const base = { t: 'ladder', format: f, scope, season: key, current: cur, seasons, region: c.region || null, placement: CFG.ladderPlacement };
      if (scope === 'region' && !c.region) return send(c, { ...base, total: 0, rows: [], me: null, needRegion: true });
      if (scope === 'friends' && !c.code) return send(c, { ...base, total: 0, rows: [], me: null, needCode: true });
      const list = scoped(c, f, key, scope);
      const offset = Math.max(0, Math.min(list.length, Math.floor(+m.offset || 0)));
      const rows = list.slice(offset, offset + PAGE).filter((x) => x.R.id === c.accountId || !blockedEither(c, x.R)).map((x, i) => rowOf(c, x, offset + i + 1));
      // The player's own line: their position, or where they would stand, or their placement.
      const R = c.accountId ? recs.get(c.accountId) : null;
      let me = null;
      if (R) {
        if (R.formats[f]) formatOf(R, f);
        const L = lineFor(R, f, key);
        if (L) {
          const i = list.findIndex((x) => x.R === R);
          me = { ...rowOf(c, { R, L }, i >= 0 ? i + 1 : null), placed: L.games >= CFG.ladderPlacement };
          if (i < 0 && me.placed && scope !== 'friends' && R.stats !== 'public') { me.hidden = true; me.would = 1 + list.filter((x) => x.L.r > L.r).length; }
        }
      }
      send(c, { ...base, total: list.length, offset, rows, me });
    },
    // A player's profile as a visitor sees it (2.1): from their connection when online, else
    // from their Competitive record. Identity always; Player Card details, ratings, career
    // totals and earlier seasons at the visibility the owner chose; presence to friends only.
    'profile.view'(c, m) {
      if (!allow(c.ladderRate || (c.ladderRate = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const code = typeof m.code === 'string' && CODE_RE.test(m.code) ? m.code : null;
      const o = code ? clientByCode(code) : null;
      const R0 = code ? recs.get(codes.get(code)) : null;
      const R = R0 && R0.code === code ? R0 : null;
      if (!o && !R) return error(c, m.t, 'That player is not online and has no record on this server.');
      const self = o ? o === c : R.id === c.accountId;
      if (!self && ((o && ((c.code && o.blocked.has(c.code)) || c.blocked.has(o.code))) || (R && blockedEither(c, R)))) return error(c, m.t, 'That player’s profile is not available.');
      const friend = !self && (o ? mutual(c, o) : friendsWith(c, R));
      const viewer = self ? 'self' : friend ? 'friend' : 'public';
      const out = R ? { ...cardFor(c, R) } : { code, region: null, card: null, ratings: null, seasons: null };
      Object.assign(out, { friend, self, online: false, status: null, activity: null, career: null });
      if (o) {
        const P = o.profile || {}, pc = P.card || null, pv = o.privacy || {};
        Object.assign(out, { name: P.name, avatar: P.avatar, title: P.title, frame: P.frame, banner: P.banner });
        out.card = pc && canSee(pv.card || 'public', viewer) ? { level: pc.level, featured: pc.featured, faction: pc.faction, showcase: pc.showcase } : null;
        if (pc && canSee(pv.stats || 'public', viewer)) {
          out.career = pc.career || null;
          if (!out.ratings) { out.ratings = {}; for (const [f, r] of Object.entries(pc.rating || {})) out.ratings[f] = { r, games: null }; }
        }
        if (friend || self) Object.assign(out, { online: true, status: o.status, activity: o.activity });
      }
      send(c, { t: 'profile.view', ...out });
    },
    'ladder.card'(c, m) {
      if (!allow(c.ladderRate || (c.ladderRate = { t: 0, n: 0 }), 30, 10000)) return error(c, m.t, 'Too many requests: try again shortly.');
      const code = typeof m.code === 'string' && CODE_RE.test(m.code) ? m.code : null;
      const R = code ? recs.get(codes.get(code)) : null;
      if (!R || R.code !== code) return error(c, m.t, 'That player has no Competitive record on this server.');
      if (R.id !== c.accountId && blockedEither(c, R)) return error(c, m.t, 'That player’s card is not available.');
      send(c, { t: 'ladder.card', ...cardFor(c, R) });
    },
  });

  // Sent as a player connects: this server's records for their formats.
  function sync(c) {
    const R = c && c.accountId ? recs.get(c.accountId) : null;
    if (!R) return;
    touch(c);
    const formats = {};
    for (const f of C.FORMAT_IDS) if (R.formats[f] && R.formats[f].games > 0) formats[f] = publicLine(formatOf(R, f));
    send(c, { t: 'ladder.sync', season: seasonKey(clock()), formats });
  }

  // ---------------------------------------------------------------------------------------
  // Persistence (DATA_DIR): records only; standings are rebuilt from them.
  // ---------------------------------------------------------------------------------------
  function save() { return { v: 1, saved: clock(), recs: [...recs.values()] }; }
  function load(json) {
    if (!json || json.v !== 1 || !Array.isArray(json.recs)) return 0;
    let n = 0;
    for (const R of json.recs) {
      if (!R || typeof R.id !== 'string' || !R.formats || typeof R.formats !== 'object') continue;
      R.seasons = R.seasons && typeof R.seasons === 'object' ? R.seasons : {};
      R.friends = Array.isArray(R.friends) ? R.friends : [];
      R.blocked = Array.isArray(R.blocked) ? R.blocked : [];
      recs.set(R.id, R);
      if (R.code) codes.set(R.code, R.id);
      n++;
    }
    cache.clear();
    return n;
  }

  return { rateSeat, ratingFor, cardRatings, sync, touch, load, save, recOf: (id) => recs.get(id) || null, _reset: () => { recs.clear(); codes.clear(); cache.clear(); } };
}
