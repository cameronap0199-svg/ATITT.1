// Leaderboards and rank history (GDD 6.3): the game server's standings for each Competitive
// format in Global, regional and Friends scopes, for this season or an earlier one.
// Selecting a player opens the Player Card they allow. Ratings are the server's: its records
// reach this device as you connect and after every rated match.
import { el, fmt, toast, modal, raw, confirmBox } from './ui.js';
import * as store from './store.js';
import * as net from './net.js';
import * as S from './social.js';
import * as PG from '../../shared/progression.js';
import * as C from '../../shared/constants.js';
import { getCard } from '../../shared/cards/index.js';
import { portraitIcon, frameColor, titleName } from './art.js';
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
// Player Card from the standings: name and portrait always; details, ratings and earlier
// seasons as that player's privacy allows you.
// ---------------------------------------------------------------------------------------
export async function openCard(code) {
  if (!net.connected()) { toast('Player Cards from the standings need a game server connection.', 'warn', 4); return; }
  let P;
  try { P = await net.request({ t: 'ladder.card', code }, 'ladder.card', 8000); } catch (e) { toast(e.message, 'bad', 4); return; }
  const blocked = S.isBlocked(P.code);
  const card = P.card;
  const featured = card && card.featured ? getCard(card.featured) : null;
  const showcase = ((card && card.showcase) || []).map(PG.awardById).filter(Boolean);
  const ratingRows = P.ratings ? C.FORMAT_IDS.filter((f) => P.ratings[f]).map((f) => {
    const R = P.ratings[f];
    return el('tr', el('td', C.FORMATS[f].name), el('td', rankText(R.r)), el('td', el('b', fmt(R.r))), el('td', fmt(R.seasonPeak)), el('td', fmt(R.peak)), el('td', fmt(R.games)), el('td', R.pos ? `#${fmt(R.pos)}` : '—'));
  }) : [];
  const human = P.ratings ? Object.values(P.ratings).reduce((a, R) => [a[0] + (R.humanGames || 0), a[1] + R.games], [0, 0]) : null;
  const body = el('div.col', { style: { gap: '10px' } },
    el('div.row.nowrap', { style: { gap: '12px' } },
      el('div.avatar.lg', { style: { borderColor: frameColor(P.frame) } }, portraitIcon(P.avatar)),
      el('div.grow',
        el('b', { style: { fontSize: '18px' } }, raw(P.name), P.self ? ' (you)' : ''),
        el('div.small.gold-text', titleName(P.title)),
        el('div.chipset', { style: { marginTop: '4px' } },
          P.friend ? el('span.pill.small.good', '👥 Friend') : null,
          card && card.level ? el('span.pill.small.gold', `Level ${fmt(card.level)}`) : null,
          card && card.faction ? el('span.pill.small', { 'data-tip': 'Affiliation' }, `${(C.FACTION_INFO[card.faction] || {}).icon || ''} ${card.faction}`) : null,
          P.region ? el('span.pill.small', `🗺 ${regionName(P.region)}`) : null))),
    featured ? el('div.small', 'Featured Identity: ', el('b', `${featured.emoji} ${featured.name}`)) : null,
    showcase.length ? el('div.small', 'Showcase: ', showcase.map((a, i) => el('span', i ? ' · ' : '', '🏅 ', a.name))) : null,
    !card && !P.self ? el('p.tiny.muted', 'This player keeps their Player Card details private.') : null,
    el('div.roster-group', 'Competitive'),
    P.ratings ? (ratingRows.length ? el('table.list-table.small', el('tr', el('th', 'Format'), el('th', 'Rank'), el('th', 'Rating'), el('th', 'Season peak'), el('th', 'Career peak'), el('th', 'Ranked'), el('th', 'Position')), ratingRows) : el('p.small.muted', 'No rated matches this season.'))
      : el('p.small.muted', 'This player keeps their ratings private.'),
    human && human[1] ? el('p.tiny.muted', human[0] === human[1] ? 'Every ranked match here had only human players.' : `${fmt(human[0])} of ${fmt(human[1])} ranked matches had only human players; the others included disclosed computer-controlled participants.`) : null,
    P.seasons && P.seasons.length ? el('div', el('div.roster-group', 'Earlier seasons'),
      P.seasons.map((s) => el('div.small', el('b', seasonName(s.key)), ': ', C.FORMAT_IDS.filter((f) => s.formats[f]).map((f, i) => el('span', i ? ' · ' : '', `${C.FORMATS[f].name}: ${fmt(s.formats[f].r)} (peak ${fmt(s.formats[f].peak)}, ${fmt(s.formats[f].games)} matches)`))))) : null,
    !P.self ? el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
      P.code && !P.friend && !S.isFriend(P.code) && !blocked ? el('button.btn.small', { onclick: async () => { try { await S.sendRequest(P.code); toast('Friend request sent'); } catch (e) { toast(e.message, 'bad', 4); } } }, '＋ Add Friend') : null,
      P.code && !blocked ? el('button.btn.small.ghost', { onclick: async () => { if (await confirmBox(`Block ${P.name}? They cannot message, invite or send you requests, and you no longer see each other on Friends standings.`, { yes: 'Block', danger: true })) { S.block(P.code, P.name); toast('Blocked'); } } }, 'Block') : null,
      P.code ? el('button.btn.small.ghost', { onclick: () => S.report({ code: P.code, name: P.name }) }, 'Report') : null) : null);
  modal({ title: 'Player Card', body, actions: [{ label: 'Close', value: null }], cls: 'wide' });
}
