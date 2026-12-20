// Main Menu (GDD 01 / A.1.1): five prominent primary destinations, compact identity,
// currencies, Mailbox indicator (top bar), Radio controls (dock) and a featured regional area.
import { el, emoji, fmt, untilText, timeAgo, confirmBox, toast } from '../ui.js';
import { savedMatch } from '../battle/host.js';
import * as net from '../net.js';
import * as store from '../store.js';
import { PRIMARY } from '../shell.js';
import { playerLevel, PLAYER_XP_PER_LEVEL } from '../../../shared/progression.js';
import { questTracker } from '../questUi.js';
import { ALBUMS, AUDIOBOOKS, PODCAST, mediaById } from '../../../shared/radio.js';
import * as radio from '../radio/engine.js';
import { portraitIcon, bannerCss, frameColor, titleName } from '../art.js';
import { SET } from '../../../shared/constants.js';

const BLURB = {
  play: 'Quick Play, Competitive and Custom Game',
  decks: 'Saved Decks, Deck Builder and Online Decks',
  shop: 'Packs, Cosmetics and Audio',
  codex: 'Cards, Progress and Unlockables',
  radio: 'Audiobooks, Music and the Dev Team Podcast',
};

export default {
  render({ go }) {
    const A = store.acct();
    // Results of an introduction that ended while the game was closing are shown once (GDD 19.6).
    const missed = store.pendingIntroResults();
    if (missed) setTimeout(() => go('results', missed, { replace: true }), 0);
    const L = playerLevel(A.xp);
    const tut = A.tutorial && !A.onboarding.tutorialDone;
    const owned = Object.values(A.collection).filter((e) => e.n > 0).length;
    const left = el('div.home-left',
      el('div.home-banner', { style: { background: bannerCss(A.equipped.banner) } },
        el('div.avatar.lg', { style: { borderColor: frameColor(A.equipped.frame) } }, portraitIcon(A.equipped.portrait)),
        el('div', el('h2', A.name), el('div.small', titleName(A.equipped.title)), el('div.row.small', `Level ${L.level}`, el('div.bar', { style: { width: '120px' } }, el('i', { style: { width: (L.into / PLAYER_XP_PER_LEVEL) * 100 + '%' } }))))),
      el('div.home-primary', PRIMARY.map((p) => el('button.home-btn', { 'data-home': p.id, onclick: () => go(p.id) },
        el('span.hb-icon.emoji', p.icon), el('span.hb-text', el('b', p.label), el('small', BLURB[p.id])), el('span.hb-arrow', '›')))),
    );
    const featured = el('div.home-feature.panel',
      el('div.feat-art', el('div.feat-tree.emoji', '🌳'), el('div.feat-tear')),
      el('div.feat-body',
        el('div.small.gold-text', 'FEATURED REGION'),
        el('h2', SET.region),
        el('p.dim', 'The night the sky tore, Knotwood woke up strange. Eight factions, 280 cards and three Lanes to hold. Claim territory, raise Structures and lead your Identities across the Void.'),
        el('div.row',
          el('span.pill.gold', `📖 ${owned} / ${SET.size} cards owned`),
          el('span.pill.tear', '🌀 Season of the Tear'),
          el('button.btn.small', { onclick: () => go('codex') }, 'Explore the Codex'))));
    const saved = !tut && savedMatch();
    const MODE = { quick: 'Quick Play', competitive: 'Competitive', practice: 'Practice', custom: 'Custom Game', quest: 'Quest battle', experimental: 'Experiment' };
    const FMT = { '1v1': '1v1', '2v2': '2v2', ffa4: 'Free-for-All' };
    // An online match this tab was playing (GDD A.1.2): the server holds the seat for a while.
    const live = net.liveMatch();
    const rejoin = async () => {
      if (!net.connected()) {
        try { await net.connect(); } catch { toast('Could not reach the game server. Try again in a moment.', 'bad', 4); return; }
      }
      go('battle', { remote: { matchId: live.matchId, seat: live.seat, mode: live.mode, eligible: !!live.eligible, lobby: live.lobby || null, tourney: live.tourney || null } }, { force: true });
    };
    const liveBox = live ? el('div.panel.home-resume', { 'data-live': live.matchId },
      el('b', `📡 Online match in progress: ${MODE[live.mode] || 'Match'}`),
      el('p.small.muted', 'Your seat is held on the game server for a short while. Reconnect to carry on, or to see the final result if it has ended.'),
      el('div.row',
        el('button.btn.gold', { 'data-act': 'reconnect', onclick: rejoin }, '📡 Reconnect'),
        el('button.btn.small.ghost', { 'data-act': 'forget-live', 'data-tip': 'Hide this. An unfinished match still concedes once your seat times out.', onclick: (e) => { net.setLiveMatch(null); e.currentTarget.closest('[data-live]').remove(); } }, 'Dismiss'))) : null;
    const cont = tut ? el('div.panel.home-resume', el('b', '⏸ Your introduction match is waiting.'), el('p.small.muted', 'Resume from the saved checkpoint.'), el('button.btn.gold', { onclick: () => go('play', { tab: 'quick' }) }, 'Resume'))
      : saved ? el('div.panel.home-resume',
        el('b', `⏸ Unfinished match: ${MODE[saved.setup.mode] || 'Match'} · ${FMT[saved.setup.format] || saved.setup.format}`),
        el('p.small.muted', `Against ${saved.setup.players.filter((_, i) => i !== saved.setup.mySlot).map((P) => P.name).join(', ')} · round ${saved.state.round || 1}${saved.at ? ' · saved ' + timeAgo(saved.at) : ''}. Pick up where you left off.`),
        el('div.row',
          el('button.btn.gold', { onclick: () => go('battle', { resume: true }) }, '▶ Resume'),
          el('button.btn.small.ghost', { onclick: async () => { if (await confirmBox(saved.setup.eligible ? 'Abandon this match? It is resumed and surrendered, so it counts as a defeat.' : 'Abandon this match? It is resumed and surrendered.', { yes: 'Abandon', danger: true, title: 'Abandon match' })) go('battle', { resume: true, abandon: true }); } }, 'Abandon')))
        : null;
    const qp = questTracker({ go, max: 4 });
    const book = AUDIOBOOKS.find((b) => A.radio.progress[b.id]) || AUDIOBOOKS[0];
    const ep = PODCAST[PODCAST.length - 1];
    const rp = el('div.panel', el('div.panel-title', '📻 Radio'),
      el('div.media-row', { onclick: () => go('radio', { tab: 'audiobooks', open: book.id }) }, el('div.media-cover', { style: { background: book.cover.css } }, emoji(book.cover.icon)), el('div', el('b', A.radio.progress[book.id] ? 'Continue: ' + book.title : book.title), el('div.small.muted', book.author))),
      el('div.media-row', { onclick: () => go('radio', { tab: 'podcast', open: ep.id }) }, el('div.media-cover', { style: { background: 'linear-gradient(135deg,#2a2040,#6b4fa8)' } }, emoji('🎙️')), el('div', el('b', ep.title), el('div.small.muted', 'Dev Team Podcast · latest episode'))),
      el('button.btn.small.ghost', { onclick: () => radio.playAlbum('al-canopy') }, '▶ Play the default soundtrack'));
    // The internal Card Editor (GDD 18.21), when Settings → General → Internal tools is on.
    const tools = store.settings().general.internalTools ? el('div.panel.home-resume', el('b', '✎ Card Editor'), el('p.small.muted', 'Internal tool: edit, test and review card rules.'), el('button.btn.small', { 'data-home': 'cardEditor', onclick: () => go('cardEditor') }, 'Open the Card Editor')) : null;
    const node = el('div.home',
      left,
      el('div.home-right', featured, liveBox, cont, tools, el('div.home-cols', qp, rp)));
    return node;
  },
};
