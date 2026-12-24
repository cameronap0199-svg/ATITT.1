// Main Menu (GDD 01 / A.1.1 / E.01): the five destinations run down the left, the title and
// utilities sit in the top bar with the wallet, Radio sits below the menu, and the remaining
// space belongs to the featured regional illustration. No dashboard, quest board or pop-up:
// quests live in the Mailbox. An interrupted match or the introduction offers Resume (E.27).
import { el, timeAgo, confirmBox, toast } from '../ui.js';
import { savedMatch } from '../battle/host.js';
import * as net from '../net.js';
import * as store from '../store.js';
import { PRIMARY } from '../shell.js';
import * as radio from '../radio/engine.js';
import { regionScene } from '../art.js';
import { SET } from '../../../shared/constants.js';

const BLURB = {
  play: 'Quick Play, Competitive and Custom Game',
  decks: 'Saved Decks, Deck Builder and Online Decks',
  shop: 'Packs, Cosmetics, Archive, Trading Hub, Audio and Wishing Well',
  codex: 'Cards, Bestiary, Appearances, Records, Progress and Unlockables',
  radio: 'Music, audiobooks and the Dev Team Podcast',
};
const MODE = { quick: 'Quick Play', competitive: 'Competitive', practice: 'Practice', custom: 'Custom Game', quest: 'Quest battle', experimental: 'Experiment' };
const FMT = { '1v1': '1v1', '2v2': '2v2', ffa4: 'Free-for-All' };

export default {
  render({ go, cleanup }) {
    const A = store.acct();
    // Results of an introduction that ended while the game was closing are shown once (GDD 19.6).
    const missed = store.pendingIntroResults();
    if (missed) setTimeout(() => go('results', missed, { replace: true }), 0);
    const tut = A.tutorial && !A.onboarding.tutorialDone;
    const menu = el('nav.atlas-menu.home-menu', { 'aria-label': 'Main Menu' }, PRIMARY.map((p, i) => el('button' + (i === 0 ? '.on' : ''), {
      'data-home': p.id, 'data-tip': BLURB[p.id], onclick: () => go(p.id),
      onmouseenter: (e) => { menu.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); },
      onfocus: (e) => { menu.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); },
    }, p.label)));

    // Resume (E.27): an online seat held on the server, the introduction, or a saved local match.
    const live = net.liveMatch();
    const saved = !tut && savedMatch();
    const rejoin = async () => {
      if (!net.connected()) {
        try { await net.connect(); } catch { toast('Could not reach the game server. Try again in a moment.', 'bad', 4); return; }
      }
      go('battle', { remote: { matchId: live.matchId, seat: live.seat, mode: live.mode, eligible: !!live.eligible, lobby: live.lobby || null, tourney: live.tourney || null } }, { force: true });
    };
    let resume = null;
    if (live) {
      resume = el('div.home-resume', { 'data-live': live.matchId },
        el('div.atlas-kicker', 'Match interrupted'),
        el('div.hr-title', `Live match available: ${MODE[live.mode] || 'Match'}`),
        el('div.hr-sub', 'Your seat is held on the game server for a short while. Reconnect to carry on, or to see the final result if it has ended.'),
        el('div.hr-acts',
          el('button.atlas-go', { 'data-act': 'reconnect', onclick: rejoin }, 'Resume'),
          el('button.atlas-link', { 'data-act': 'forget-live', 'data-tip': 'Hide this. An unfinished match still concedes once your seat times out.', onclick: (e) => { net.setLiveMatch(null); e.currentTarget.closest('[data-live]').remove(); } }, 'Dismiss')));
    } else if (tut) {
      resume = el('div.home-resume',
        el('div.atlas-kicker', 'Introduction'),
        el('div.hr-title', 'Your introduction match is waiting'),
        el('div.hr-sub', 'Resume from the saved checkpoint.'),
        el('div.hr-acts', el('button.atlas-go', { onclick: () => go('play', { tab: 'quick' }) }, 'Resume')));
    } else if (saved) {
      resume = el('div.home-resume',
        el('div.atlas-kicker', 'Match interrupted'),
        el('div.hr-title', `${MODE[saved.setup.mode] || 'Match'} · ${FMT[saved.setup.format] || saved.setup.format}`),
        el('div.hr-sub', `Against ${saved.setup.players.filter((_, i) => i !== saved.setup.mySlot).map((P) => P.name).join(', ')} · round ${saved.state.round || 1}${saved.at ? ' · saved ' + timeAgo(saved.at) : ''}.`),
        el('div.hr-acts',
          el('button.atlas-go', { onclick: () => go('battle', { resume: true }) }, 'Resume'),
          el('button.atlas-link', { onclick: async () => { if (await confirmBox(saved.setup.eligible ? 'Abandon this match? It is resumed and surrendered, so it counts as a defeat.' : 'Abandon this match? It is resumed and surrendered.', { yes: 'Abandon', danger: true, title: 'Abandon match' })) go('battle', { resume: true, abandon: true }); } }, 'Abandon')));
    }

    // Radio below the menu (E.01): what is playing, previous, play/pause, next.
    const radioLine = el('div.home-radio');
    const drawRadio = () => {
      const m = radio.currentMeta();
      const playing = radio.state().playing;
      radioLine.replaceChildren(
        el('button.atlas-link.hr-np', { 'data-tip': 'Open Radio', onclick: () => go('radio') }, m ? m.title : `${SET.region} soundtrack`),
        el('button.atlas-link', { 'aria-label': 'Previous', onclick: () => radio.prev() }, '‹'),
        el('button.atlas-link', { 'aria-label': playing ? 'Pause' : 'Play', 'data-act': 'radio-toggle', onclick: () => radio.togglePlay() }, playing ? 'II' : '▶'),
        el('button.atlas-link', { 'aria-label': 'Next', onclick: () => radio.next() }, '›'));
    };
    drawRadio();
    const off = radio.onChange(drawRadio);

    const tools = store.settings().general.internalTools ? el('button.atlas-link.mint', { 'data-home': 'cardEditor', onclick: () => go('cardEditor') }, 'Card Editor (internal)') : null;
    const art = el('div.home-art', regionScene(),
      el('div.home-art-caption', SET.region));
    const node = el('div.home',
      el('div.home-left', menu, resume, el('span.grow'), tools, radioLine),
      art);
    cleanup(off);
    return node;
  },
};
