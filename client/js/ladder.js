// Leaderboards and rank history (GDD 6.3): the game server's standings for each Competitive
// format in Global, regional and Friends scopes, for this season or an earlier one.
// Selecting a player opens the Player Card they allow. Ratings are the server's: its records
// reach this device as you connect and after every rated match.
import { el, fmt, toast, modal, raw, confirmBox, closeAllModals } from './ui.js';
import * as store from './store.js';
import * as net from './net.js';
import * as S from './social.js';
import * as PG from '../../shared/progression.js';
import * as C from '../../shared/constants.js';
import { getCard } from '../../shared/cards/index.js';
import { portraitIcon, frameColor, titleName, bannerCss } from './art.js';
import * as router from './router.js';
import { regionName } from './region.js';

export const SCOPES = [['global', '🌍 Global'], ['region', '🗺 Regional'], ['friends', '👥 Friends']];
export const RANK_ICON = { Bronze: '🥉', Silver: '🥈', Gold: '🥇', Platinum: '💠', Diamond: '💎', Master: '🔮', Grandmaster: '👑', Champion: '🏆' };
export const rankText = (r) => { const k = PG.rankOf(r); return `${RANK_ICON[k.rank]} ${k.rank} ${k.div}`.trim(); };
// "2026-S4" → "Season 4 · 2026"
export function seasonName(key) {
  const m = /^(\d{4})-S(\d)$/.exec(key || '');
  return m ? `Season ${m[2]} · ${m[1]}` : String(key || '');
}

let started = false;
export function init() {
  if (started) return;
  started = true;
  net.on('ladder.sync', (m) => { if (m && m.formats && Object.keys(m.formats).length) store.mutate((a) => PG.syncRatings(a, m.formats)); });
}

// One page of standings. Replies carry their format, scope and season, so a late answer to
// an older question can be told apart.
export function standings({ format, scope, season = null, offset = 0 }) {
  return net.request({ t: 'ladder.get', format, scope, season, offset }, 'ladder', 8000);
}

// ---------------------------------------------------------------------------------------
// A player's profile as a visitor sees it (GDD 2.1, 2.6): name and portrait always; Player
// Card details, career totals, ratings and earlier seasons as that player's privacy allows
// you. Visitor actions: add a friend, invite to a game, report or block. `opts.match` puts the
// match ID on a report made from a match (3.4), `opts.fallback` is shown when the server
// cannot be asked (an offline device, or a player it does not know).
// ---------------------------------------------------------------------------------------
export const openCard = (code) => viewProfile(code);
export async function viewProfile(code, opts = {}) {
  let P = null, why = null;
  if (!code) why = 'This participant has no public profile.';
  else if (!net.connected()) why = 'Profiles of other players need a game server connection.';
  else {
    try { P = await net.request({ t: 'profile.view', code }, 'profile.view', 8000); } catch (e) { why = e.message; }
  }
  if (!P) {
    if (!opts.fallback) { toast(why, 'warn', 4); return; }
    P = { ...opts.fallback, code: code || null, card: null, ratings: null, seasons: null, career: null, unavailable: why };
  }
  const blocked = P.code && S.isBlocked(P.code);
  const friend = P.friend || (P.code && S.isFriend(P.code));
  const card = P.card;
  const featured = card && card.featured ? getCard(card.featured) : null;
  const showcase = ((card && card.showcase) || []).map(PG.awardById).filter(Boolean);
  const ratingRows = P.ratings ? C.FORMAT_IDS.filter((f) => P.ratings[f]).map((f) => {
    const R = P.ratings[f];
    const n = (v) => (v == null ? '—' : fmt(v));
    return el('tr', el('td', C.FORMATS[f].name), el('td', rankText(R.r)), el('td', el('b', fmt(R.r))), el('td', n(R.seasonPeak)), el('td', n(R.peak)), el('td', n(R.games)), el('td', R.pos ? `#${fmt(R.pos)}` : '—'));
  }) : [];
  const human = P.ratings ? Object.values(P.ratings).reduce((a, R) => [a[0] + (R.humanGames || 0), a[1] + (R.games || 0)], [0, 0]) : null;
  const K = P.career;
  const body = el('div.col', { 'data-visitor': P.code || '', style: { gap: '10px' } },
    el('div.row.nowrap', { style: { gap: '12px', background: bannerCss(P.banner), padding: '10px', borderRadius: '12px' } },
      el('div.avatar.lg', { style: { borderColor: frameColor(P.frame), borderWidth: '4px' } }, portraitIcon(P.avatar)),
      el('div.grow',
        el('b', { style: { fontSize: '18px' } }, raw(P.name || 'Player'), P.self ? ' (you)' : ''),
        el('div.small.gold-text', titleName(P.title)),
        el('div.chipset', { style: { marginTop: '4px' } },
          friend ? el('span.pill.small.good', '👥 Friend') : null,
          P.online ? el('span.pill.small', { 'data-visitor-presence': P.status || 'online' }, S.statusLabel({ online: true, status: P.status, activity: P.activity })) : null,
          card && card.level ? el('span.pill.small.gold', `Level ${fmt(card.level)}`) : null,
          card && card.faction ? el('span.pill.small', { 'data-tip': 'Affiliation' }, `${(C.FACTION_INFO[card.faction] || {}).icon || ''} ${card.faction}`) : null,
          P.region ? el('span.pill.small', `🗺 ${regionName(P.region)}`) : null))),
    P.unavailable ? el('p.tiny.muted', { 'data-visitor-unavailable': '' }, P.unavailable) : null,
    featured ? el('div.small', 'Featured Identity: ', el('b', `${featured.emoji} ${featured.name}`)) : null,
    showcase.length ? el('div.small', { 'data-visitor-showcase': '' }, 'Showcase: ', showcase.map((a, i) => el('span', i ? ' · ' : '', '🏅 ', a.name))) : null,
    !card && !P.self && !P.unavailable ? el('p.tiny.muted', 'This player keeps their Player Card details private.') : null,
    K ? el('div', { 'data-visitor-career': '' }, el('div.roster-group', 'Career snapshot'), el('div.stat-grid',
      [[fmt(K.matches), 'Matches played'], [fmt(K.wins), 'Victories'], [K.matches ? `${Math.round((100 * K.wins) / Math.max(1, K.matches - K.draws))}%` : '—', 'Win rate'], [fmt(K.awards), 'Awards earned']].map(([v, l]) => el('div.stat-tile', el('b', v), el('span', l)))),
      el('p.tiny.muted', 'Quick Play, Competitive and tournaments · lifetime')) : null,
    !P.unavailable ? el('div.roster-group', 'Competitive') : null,
    P.unavailable ? null : P.ratings ? (ratingRows.length ? el('table.list-table.small', el('tr', el('th', 'Format'), el('th', 'Rank'), el('th', 'Rating'), el('th', 'Season peak'), el('th', 'Career peak'), el('th', 'Ranked'), el('th', 'Position')), ratingRows) : el('p.small.muted', 'No rated matches this season.'))
      : el('p.small.muted', 'This player keeps their statistics private.'),
    human && human[1] ? el('p.tiny.muted', human[0] === human[1] ? 'Every ranked match here had only human players.' : `${fmt(human[0])} of ${fmt(human[1])} ranked matches had only human players; the others included disclosed computer-controlled participants.`) : null,
    P.seasons && P.seasons.length ? el('div', el('div.roster-group', 'Earlier seasons'),
      P.seasons.map((s) => el('div.small', el('b', seasonName(s.key)), ': ', C.FORMAT_IDS.filter((f) => s.formats[f]).map((f, i) => el('span', i ? ' · ' : '', `${C.FORMATS[f].name}: ${fmt(s.formats[f].r)} (peak ${fmt(s.formats[f].peak)}, ${fmt(s.formats[f].games)} matches)`))))) : null,
    !P.self && P.code ? el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
      !friend && !blocked ? el('button.btn.small.gold', { 'data-act': 'add-friend', disabled: !net.connected(), onclick: async () => { try { await S.sendRequest(P.code); toast('Friend request sent'); } catch (e) { toast(e.message, 'bad', 4); } } }, '＋ Add Friend') : null,
      friend && !blocked ? el('button.btn.small', { 'data-act': 'invite', disabled: !P.online, 'data-tip': P.online ? 'Opens a private Custom Game lobby and invites them' : 'Invitations reach friends who are online', onclick: async () => { try { await S.challenge(P.code, '1v1'); } catch (e) { toast(e.message, 'bad', 4); } } }, '⚔️ Invite to Game') : null,
      friend ? el('button.btn.small.ghost', { 'data-act': 'open-friends', onclick: () => { closeAllModals(); router.go('friends', { sel: P.code }); } }, '👥 Open in Friends') : null,
      !blocked ? el('button.btn.small.ghost', { 'data-act': 'block', onclick: async () => { if (await confirmBox(`Block ${P.name}? They cannot message, invite or send you requests. Public matchmaking is unaffected.`, { yes: 'Block', danger: true })) { S.block(P.code, P.name); toast('Blocked'); } } }, 'Block') : el('span.pill.small.bad', 'Blocked'),
      el('button.btn.small.ghost', { 'data-act': 'report', onclick: () => S.report({ code: P.code, name: P.name, match: opts.match || null }) }, 'Report')) : null);
  modal({ title: P.self ? 'Your profile as others see it' : 'Player profile', body, actions: [{ label: 'Close', value: null }], cls: 'wide' });
}
