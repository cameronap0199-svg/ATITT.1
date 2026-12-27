// Results (GDD 6.9 / 13 / 19.6): outcome and placements, the progression the match
// earned, card XP, rating change and new Codex discoveries. Everything shown here was
// already granted when the match ended; this screen only reports it, so revisiting it
// can never grant twice.
import { el, emoji, fmt, fmtDuration, modal, confirmBox, toast } from '../ui.js';
import { stamp, dur as motionDur } from '../motion.js';
import * as social from '../social.js';
import * as net from '../net.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as CP from '../../../shared/copies.js';
import { variantInfo } from '../../../shared/cardVariants.js';
import { getCard } from '../../../shared/cards/index.js';
import { cardEl, inspectCard } from '../cardView.js';
import { portraitIcon } from '../art.js';
import { applyGuide, renderTopbar } from '../shell.js';
import { questResults } from '../questUi.js';
import * as Q from '../../../shared/quests.js';
import { placeText } from '../tourney.js';
import { playFinale } from '../finale.js';
import { viewProfile } from '../ladder.js';
import { money, moneyText } from '../walletUi.js';
import * as E from '../../../shared/earnings.js';
import { progression } from '../progressAnim.js';
import * as W from '../../../shared/wallet.js';

// Parts joined by dots, each translated on its own.
const dots = (parts) => parts.filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]));
// A participant's public details and social actions (6.9), as the in-match Player Card
// shows them: only what that player shares, never hands, decks or hidden information.
export function participant(P, R) {
  const card = P.card || {};
  const rating = card.rating ? card.rating[R.format] : null;
  const rank = rating != null ? PG.rankOf(rating) : null;
  const featured = card.featured ? getCard(card.featured) : null;
  const title = P.title ? ((PG.unlockable(P.title) || {}).name || P.title) : null;
  const code = P.code;
  const box = el('div.col', { 'data-participant': P.idx, style: { gap: '8px' } });
  const draw = () => {
    const friend = code && social.isFriend(code), blocked = code && social.isBlocked(code);
    box.replaceChildren(
      el('div.row.nowrap', el('div.avatar.lg', portraitIcon(P.avatar) || '🙂'),
        el('div.grow', el('b', { style: { fontSize: '16px' } }, P.name), el('div.small.gold-text', P.ai ? 'Computer-controlled' : title || 'Player'),
          el('div.tiny.muted', dots([R.format === '2v2' ? `Team ${P.team + 1}` : null, P.surrendered ? 'Surrendered' : null])))),
      el('div.chipset',
        ...(card.level ? [el('span.pill.small.gold', `Level ${fmt(card.level)}`)] : []),
        ...(rank ? [el('span.pill.small', { 'data-tip': `${C.FORMATS[R.format].name} rating ${fmt(rating)}` }, `🏆 ${rank.rank} ${rank.div}`.trim())] : []),
        ...(card.faction ? [el('span.pill.small', { 'data-tip': 'Affiliation' }, `${(C.FACTION_INFO[card.faction] || {}).icon || ''} ${card.faction}`)] : []),
        ...(P.ai ? [el('span.pill.small', '🤖 Computer')] : [])),
      ...(featured ? [el('div.small', 'Featured Identity: ', el('b.linkish', { onclick: () => inspectCard(featured.id, { mode: 'codex' }) }, `${featured.emoji} ${featured.name}`))] : []),
      P.ai ? el('p.tiny.muted', 'Computer-controlled participants cannot be befriended or reported.')
        : !code ? el('p.tiny.muted', 'This player has no friend code on this server.')
          : el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
            el('button.btn.small', { 'data-act': 'view-profile', disabled: !net.connected(), 'data-tip': net.connected() ? 'Their profile, as their privacy allows' : 'You are offline', onclick: () => viewProfile(code, { match: R.archiveId || null, fallback: { name: P.name, avatar: P.avatar, title: P.title } }) }, '👤 View Profile'),
            ...(friend && !blocked ? [el('button.btn.small', { 'data-act': 'invite', disabled: !net.connected(), 'data-tip': 'Opens a private Custom Game lobby and invites them', onclick: async () => { try { await social.challenge(code, R.format === 'ffa4' || R.format === '2v2' ? R.format : '1v1'); } catch (e) { toast(e.message, 'bad', 4); } } }, '⚔️ Invite to Game')] : []),
            ...(friend ? [el('span.pill.small.good', '👥 Friend')] : !blocked ? [el('button.btn.small.gold', { 'data-act': 'add-friend', disabled: !net.connected(), 'data-tip': net.connected() ? 'Send a friend request' : 'You are offline', onclick: async () => { try { await social.sendRequest(code); toast('Friend request sent'); } catch (e) { toast(e.message, 'bad', 4); } } }, '＋ Add Friend')] : []),
            ...(blocked ? [el('span.pill.small.bad', 'Blocked')] : [el('button.btn.small.ghost', { 'data-act': 'block', onclick: async () => { if (await confirmBox(`Block ${P.name}? They cannot message, invite or send you requests. Public matchmaking is unaffected.`, { yes: 'Block', danger: true })) { social.block(code, P.name); draw(); } } }, 'Block')]),
            el('button.btn.small.ghost', { 'data-act': 'report', onclick: () => social.report({ code, name: P.name, match: R.archiveId || null }) }, 'Report')),
      el('p.tiny.muted', 'Hands, decks and private details are never shown.'));
  };
  draw();
  modal({ title: 'Participant', body: box, actions: [{ label: 'Close', value: null, cls: 'ghost' }] });
}

const ORD = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

function outcome(R) {
  if (R.tutorial) {
    if (R.conclusion === 'skipped') return { icon: '🚪', title: 'Introduction skipped', cls: 'muted', sub: 'You can learn the rest at your own pace: Custom Game → Practice has repeatable lessons and computer opponents of every difficulty.' };
    return { icon: '🎓', title: 'Introduction complete', cls: 'gold-text', sub: R.conclusion === 'match' ? (R.won ? 'You won the guided match.' : 'The guided match is over. Completing the introduction never depends on winning.') : 'Learning objective reached. The guided match ended here without a winner.' };
  }
  const names = (ids) => (ids || []).map((i) => (R.players.find((P) => P.idx === i) || {}).name).filter(Boolean).join(' & ');
  if (R.spectate) return { icon: '👁', title: 'Match over', cls: 'gold-text', sub: R.result && R.result.winners && R.result.winners.length ? `${names(R.result.winners)} won.` : R.result && R.result.draw ? 'The match ended in a draw.' : '' };
  if (R.noContest) return { icon: '⚠️', title: 'No contest', cls: 'warn', sub: (R.result && R.result.reason) || 'The match could not be completed. Nothing was recorded against you.' };
  // Custom Games can also end by territory or a round limit (shared/variants.js).
  const why = R.result && R.result.reason;
  const team = R.format === '2v2';
  // A surrender ends the match by elimination; say so rather than describe a lost board.
  const meP = (R.players || []).find((P) => P.idx === R.me);
  const foes = meP ? R.players.filter((P) => P.team !== meP.team) : [];
  const conceded = foes.length > 0 && foes.every((P) => P.surrendered);
  if (R.draw) return { icon: '🤝', title: 'Match drawn', cls: 'gold-text', sub: why === 'round limit' ? 'The round limit was reached with the sides level on Lanes and BP.' : 'Every remaining participant was eliminated at the same time.' };
  if (R.format === 'ffa4' && R.placement) {
    const ranked = why === 'territory' || why === 'round limit';
    const first = why === 'territory' ? 'You held enough Lanes for a Territory victory.' : why === 'round limit' ? 'You led when the round limit was reached.' : 'Last one standing in the Free-for-All.';
    return { icon: R.placement === 1 ? '🏆' : R.placement === 2 ? '🥈' : R.placement === 3 ? '🥉' : '🍂', title: `${ORD(R.placement)} place`, cls: R.placement === 1 ? 'gold-text' : '', sub: R.placement === 1 ? first : R.result && R.result.partial ? 'You were out, so your placement was already decided. The others played on without you.' : ranked ? 'Players out of the match rank by the order of elimination; those still in rank by the Lanes they hold, then their BP.' : 'Placements follow the order of elimination.' };
  }
  if (R.won) return { icon: '🏆', title: 'Victory', cls: 'gold-text', sub: why === 'territory' ? (team ? 'Your team held enough Lanes for a Territory victory.' : 'You held enough Lanes for a Territory victory.') : why === 'round limit' ? (team ? 'Your team led when the round limit was reached.' : 'You led when the round limit was reached.') : conceded ? (team ? 'The other team surrendered.' : 'Your opponent surrendered.') : team ? 'Your team holds the Trinity.' : 'Your opponent has no Identities and no Structures left.' };
  return { icon: '🍂', title: 'Defeat', cls: 'bad', sub: why === 'territory' ? (team ? 'The other team held enough Lanes for a Territory victory.' : 'Your opponent held enough Lanes for a Territory victory.') : why === 'round limit' ? (team ? 'The other team led when the round limit was reached.' : 'Your opponent led when the round limit was reached.') : meP && meP.surrendered ? 'You surrendered.' : team ? 'Your team was eliminated.' : 'Every Identity and Structure you controlled was lost.' };
}

export default {
  render(ctx) {
    const { go } = ctx;
    const R = ctx.params || {};
    if (!R.players) {
      return el('div', el('div.empty', el('span.big', '📜'), 'There are no match results to show.', el('div', el('button.btn.gold', { onclick: () => go('home', {}, { replace: true }) }, 'Main Menu'))));
    }
    // Mandatory onboarding ends here (GDD 19.1): clear guide highlights, restore menus.
    if (R.tutorial) { applyGuide(); renderTopbar(); store.introResultsSeen(); }
    const A = store.acct();
    const o = outcome(R);
    const mode = { quick: 'Quick Play', competitive: 'Competitive', tournament: 'Tournament', custom: 'Custom Game', practice: 'Practice', quest: 'Quest battle', experimental: 'Experiment', spectate: 'Spectating', tutorial: 'Introduction' }[R.mode] || 'Match';

    const players = el('div.res-players', [...R.players].sort((a, b) => (a.place || 99) - (b.place || 99)).map((P) => {
      const won = R.result && R.result.winners && R.result.winners.includes(P.idx);
      const other = P.idx !== R.me && !R.tutorial;
      return el('div.res-player' + (P.idx === R.me ? '.me' : '') + (won ? '.won' : '') + (other ? '.clickable' : ''), other ? { role: 'button', tabindex: 0, 'data-res-player': P.idx, 'data-tip': 'Player details, friend request, block or report', onclick: () => participant(P, R), onkeydown: (e) => { if (e.key === 'Enter') participant(P, R); } } : {},
        el('div.avatar.sm', portraitIcon(P.avatar) || '🙂'),
        el('div.grow', el('b', P.name + (P.idx === R.me ? ' (you)' : '')), el('div.tiny.muted', dots([P.ai ? 'Computer-controlled' : 'Player', R.format === '2v2' ? `Team ${P.team + 1}` : null, P.surrendered ? 'Surrendered' : null]))),
        won ? el('span.pill.gold', '🏆 Winner') : P.place ? el('span.pill', ORD(P.place)) : P.playing ? el('span.pill', 'Still playing') : R.tutorial && !R.result ? el('span.pill', '🎓') : null);
    }));

    const facts = el('div.row.small.muted', { style: { justifyContent: 'center' } },
      el('span.pill', `${C.FORMATS[R.format] ? C.FORMATS[R.format].name : R.format}`), el('span.pill', mode),
      R.rounds ? el('span.pill', `Round ${R.rounds}`) : null, R.duration ? el('span.pill', `⏱ ${fmtDuration(R.duration)}`) : null,
      R.ruleLines && R.ruleLines.length ? el('span.pill.tear', { tabindex: 0, 'data-tip': R.ruleLines.join('<br>') }, '⚙ Custom rules') : null);

    // progression ----------------------------------------------------------------
    const prog = el('div.panel', el('div.panel-title', '📈 Progression'));
    if (R.tutorial) {
      prog.append(el('p.small', 'The introduction grants no ordinary match XP, rating or quest progress. Your starter deck and the cards you discovered are yours to keep.'));
      // GDD 19.7: the time from first launch to unrestricted play, from this account's own stage record.
      const t = A.onboarding.times || {};
      const end = t.done || t.skipped, start = A.created;
      if (end && start && end > start) prog.append(el('p.tiny.muted', `From first launch to here: ${Math.max(1, Math.round((end - start) / 60000))} min`));
    } else if (R.spectate) {
      prog.append(el('p.small.muted', 'Spectating earns no progression.'));
    } else if (!R.eligible) {
      prog.append(el('p.small.muted', R.mode === 'practice' ? 'Practice grants no XP, card mastery or rating: it is for trying things out.'
        : R.mode === 'quest' ? 'Quest battles grant no XP, card mastery or rating. They count toward the quest that started them.'
          : R.mode === 'experimental' ? 'Experiments grant no XP, card mastery or rating. They earn Condensed Context and count toward this week’s experiment quests.'
            : 'Custom Games grant no XP, card mastery or rating. Statistics are still recorded under Custom.'));
    } else {
      // Player and card XP animate above (M.10); the rating change heads the screen.
      if (R.ratingDelta != null) {
        // The server's standings (6.3): a position once placed, otherwise placement progress.
        const LD = R.ladder;
        if (LD) prog.append(el('div.small.muted', LD.pos ? `📊 #${fmt(LD.pos)} on the Global leaderboard this season` : LD.seasonGames < LD.placement ? `📊 Placement: ${LD.seasonGames} of ${LD.placement} ranked matches this season` : '📊 Your ratings are not shown on public standings (Settings → Account & Social → Ratings).'));
      }
    }
    if (R.tourney) prog.append(tourneyLine(R.tourney));
    const earned = earningsPanel(R, go);
    if (R.lines && R.lines.length) prog.append(el('div.res-lines', R.lines.map((l) => el('div', l))));

    // Animated player and card progression (M.10), replayed from the recorded values.
    const anim = R.eligible && !R.tutorial && !R.spectate && ((R.xp || 0) > 0 || (R.cardLines || []).length) ? progression(R) : null;
    if (anim) ctx.cleanup(() => anim.settle());
    // Milestones (GDD 14.10): a card reaching level 25, 50, 75 or 100 gets its own stamp
    // reveal (100 is the final mastery), and the player's emblem advances every 25 levels.
    // They follow one another briefly and never hold up the rest of the results.
    const stamps = [];
    for (const l of R.cardLines || []) for (let L = Math.floor(l.before / 25) * 25 + 25; L <= l.after; L += 25) stamps.push({ id: l.id, level: L });
    const pAfter = PG.playerLevel(A.xp).level, pBefore = PG.playerLevel(Math.max(0, A.xp - (R.xp || 0))).level;
    const emblems = [];
    for (let L = Math.floor(pBefore / 25) * 25 + 25; R.eligible && L <= pAfter; L += 25) emblems.push(L);
    const miles = stamps.length || emblems.length ? el('div.panel.res-miles', { 'data-res-stamps': stamps.length },
      el('div.panel-title', '🏵 Milestones'),
      el('div.res-stamp-row', [
        ...emblems.map((L, i) => el('div.res-stamp.player', { style: { '--d': i }, 'data-tip': `Your player emblem advances at level ${L}` }, el('span.rs-seal', String(L)), el('b.small', 'Player emblem'), el('span.tiny.muted', `Level ${L}`))),
        ...stamps.map((x, i) => {
          const c = getCard(x.id);
          return el('div.res-stamp' + (x.level === 100 ? '.final' : '.t' + x.level), { style: { '--d': emblems.length + i }, role: 'button', tabindex: 0, onclick: () => inspectCard(x.id, { mode: 'codex' }) },
            el('span.rs-seal', emoji(c.emoji)), el('b.small', c.name), el('span.tiny' + (x.level === 100 ? '.gold-text' : '.muted'), x.level === 100 ? 'Final mastery · Level 100' : `Stamp · Level ${x.level}`));
        })])) : null;
    // Each stamp presses in with weight, one after another.
    if (miles && motionDur(400)) {
      const seals = [...miles.querySelectorAll('.rs-seal')];
      for (const n of seals) { n.style.animation = 'none'; n.style.opacity = '0'; }
      const gap = motionDur(260);
      requestAnimationFrame(() => seals.forEach((n, i) => setTimeout(() => { if (!n.isConnected) return; n.style.opacity = ''; stamp(n, { host: n.parentElement }); }, motionDur(500) + i * gap)));
    }

    // discoveries (GDD 9.13 / 19.6) ---------------------------------------------------
    const found = (R.discoveries || []).filter((id) => getCard(id));
    const disc = el('div.panel', el('div.panel-title', '📖 Codex discoveries', el('span.grow'), found.length ? el('span.pill.tear', `${found.length} new`) : null));
    if (found.length) {
      disc.append(el('p.small.muted', 'Their mechanics are now open in your Codex. Lore unlocks when you own a copy.'),
        el('div.res-disc', found.map((id) => { const n = cardEl(id, { size: 'mini', onClick: () => inspectCard(id, { mode: 'codex', list: found }) }); n.classList.add('disc-new'); return n; })),
        // Optional, never another onboarding step (GDD 19.1 / 19.6).
        el('div.row', { style: { marginTop: '8px' } }, el('button.btn.small', { 'data-act': 'view-codex', onclick: () => go('codex', {}) }, '📖 View Codex')));
    } else {
      disc.append(el('p.small.muted', R.tutorial && R.witnesses && !R.witnesses.length ? 'Every card your guide could reveal was already in your Codex.' : 'No new cards were revealed this match.'));
    }

    // actions ---------------------------------------------------------------------------
    // Custom Games go back to their lobby with the same settings (GDD 6.4): offline at once,
    // on a server by rejoining it under the same code.
    const again = R.tutorial || R.spectate ? null
      : R.mode === 'custom' ? (R.lobby ? el('button.btn', { 'data-act': 'rematch', onclick: () => go('lobby', { rematch: R.lobby }, { replace: true }) }, '↻ Rematch')
        : R.lobbyCode ? el('button.btn', { 'data-act': 'rematch', onclick: () => go('lobby', { rematchCode: R.lobbyCode }, { replace: true }) }, '↻ Back to the lobby') : null)
      : R.mode === 'tournament' && R.tourney ? el('button.btn', { 'data-act': 'tourney', onclick: () => go('tournament', { id: R.tourney.id }, { replace: true }) }, '🏆 Back to the tournament')
      : R.mode === 'quest' ? questAgain(R, go)
        : R.mode === 'experimental' ? el('button.btn', { onclick: () => go('play', { tab: 'quick', experiment: true }, { replace: true }) }, '↻ Play the experiment again')
          : el('button.btn', { onclick: () => go('play', R.mode === 'practice' ? { tab: 'custom', sub: 'practice' } : { tab: R.mode === 'competitive' ? 'competitive' : 'quick' }, { replace: true }) }, R.mode === 'practice' ? '↻ Practice again' : '↻ Play again');
    // Rewards waiting in the Mailbox (A.10): a pointer, not a claim screen.
    const A2 = store.acct();
    const waiting = (R.newMail || []).map((id) => A2.mailbox.find((m) => m.id === id)).filter((m) => m && !m.claimed);
    if (waiting.length) prog.append(el('div.row.small', { 'data-res-mail': waiting.length, style: { marginTop: '8px', gap: '8px' } },
      el('span', waiting.length === 1 ? `📬 ${waiting[0].subject}: waiting in the Mailbox` : `📬 ${waiting.length} rewards from this match are waiting in the Mailbox`),
      el('button.btn.tiny.ghost', { onclick: () => go('mailbox', { tab: 'mail' }) }, 'Open Mailbox')));
    const deck = R.deckId && !R.tutorial && !R.spectate ? A2.decks.find((d) => d.id === R.deckId) : null;
    // E.24: the outcome as a headline, what changed under it, then progression and the details.
    const kicker = [mode, C.FORMATS[R.format] ? C.FORMATS[R.format].name : R.format, R.duration ? fmtDuration(R.duration) : null, R.rounds ? `Round ${R.rounds}` : null].filter(Boolean);
    let promo = null;
    if (R.ratingDelta != null && R.rating != null) {
      const now = PG.rankOf(R.rating), was = PG.rankOf(R.rating - R.ratingDelta);
      const label = (k) => `${k.rank} ${k.div}`.trim();
      if (label(now) !== label(was)) promo = R.ratingDelta > 0 ? `Promoted to ${label(now)}` : `Now ${label(now)}`;
    }
    const rewards = [];
    if (R.earn) { const e = R.earn; rewards.push(el('span', { 'data-tip': W.CURRENCY[e.cur].name }, `+${fmt(e.amount + (e.firstClear || 0))} ${W.CURRENCY[e.cur].abbr}`)); if (e.spill && e.spill.amount) rewards.push(el('span', { 'data-tip': W.CURRENCY[e.spill.cur].name }, `+${fmt(e.spill.amount)} ${W.CURRENCY[e.spill.cur].abbr}`)); }
    if (R.eligible && R.xp) rewards.push(el('span', `+${fmt(R.xp)} XP`));
    if (anim && (R.cardLines || []).length) rewards.push(el('button.atlas-link.res-cardlink', { 'data-act': 'card-progress', onclick: () => { const n = document.querySelector('.pm-cards-head'); if (n) n.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'Card progress  ›'));
    const hero = el('div.res-hero.atlas',
      el('div.res-kicker', kicker.flatMap((x, i) => (i ? [el('span.res-sl', '/'), x] : [x]))),
      el('h1.res-title.' + (o.cls || 'gold-text'), o.title),
      promo ? el('div.res-promo', promo) : o.sub ? el('p.res-sub', o.sub) : null,
      promo && o.sub ? el('p.res-sub', o.sub) : null,
      R.ratingDelta != null && R.rating != null ? el('div.res-rating', el('span', fmt(R.rating - R.ratingDelta)), el('span.res-arrow', '→'), el('span', fmt(R.rating)), el('span.res-delta', `${R.ratingDelta >= 0 ? '+' : ''}${fmt(R.ratingDelta)} rating`)) : null,
      rewards.length ? el('div.res-rewards', rewards) : null,
      R.ruleLines && R.ruleLines.length ? el('span.pill.tear', { tabindex: 0, 'data-tip': R.ruleLines.join('<br>') }, '⚙ Custom rules') : null);
    const playAgain = again ? (() => { again.className = 'atlas-go'; again.textContent = again.textContent.replace(/^[↻🏆📜]\s*/u, ''); return again; })() : null;
    const foot = el('div.atlas-foot.res-foot',
      el('button.atlas-link', { 'data-act': 'main-menu', onclick: () => go('home', {}, { replace: true }) }, R.tutorial ? 'Continue to the Main Menu' : 'Main Menu'),
      R.archiveId ? el('button.atlas-link', { 'data-act': 'match-report', onclick: () => go('report', { id: R.archiveId }) }, 'Match Report') : !R.tutorial && !R.spectate ? el('button.atlas-link', { onclick: () => go('profile', { tab: 'history' }) }, 'Match history') : null,
      deck ? el('button.atlas-link', { 'data-act': 'modify-deck', onclick: () => go('builder', { deckId: deck.id }), 'data-tip': `Open ${deck.name} in the Deck Builder` }, 'Modify Deck') : null,
      R.archiveId ? el('button.atlas-link', { 'data-act': 'replay', onclick: () => go('report', { id: R.archiveId, replay: true }) }, 'Replay') : null,
      found.length ? el('button.atlas-link.mint', { onclick: () => go('codex', { tab: 'cards', highlight: found }) }, 'View in Codex') : null,
      el('span.grow'),
      R.tutorial ? el('button.atlas-go', { onclick: () => go('home', {}, { replace: true }) }, 'Continue') : playAgain);

    // The equipped match conclusion effect (GDD 8.3), once, when the match has just ended.
    if (R.finale && !R.finalePlayed) { R.finalePlayed = true; setTimeout(() => playFinale(R.finale, document.body, { screen: true }), 120); }
    if (anim) setTimeout(() => anim.run(), R.finale ? 900 : 350);
    return el('div.results.atlas',
      hero,
      anim ? anim.node : null,
      el('div.res-grid', el('div.col', players, prog, earned, miles), el('div.col', questResults(R.quests, { go }), disc)),
      foot);
  },
};
// What a tournament match meant (GDD 6.3), as the server decided it.
// Match earnings (13.6.3, I.4): what this match paid and why. The contribution breakdown is
// private to the player and only explains the performance bonus.
function earningsPanel(R, go) {
  const e = R.earn;
  if (!e) {
    if (R.tutorial || R.spectate || !R.eligible || !['quick', 'competitive'].includes(R.mode)) return null;
    const meP = (R.players || []).find((P) => P.idx === R.me);
    return meP && meP.surrendered ? el('div.panel', { 'data-res-earn': 'none' }, el('p.small.muted', '🪙 A surrendered match earns no currency.')) : null;
  }
  const row = (label, k, n, note) => el('div.row.small.earn-row', el('span.grow', label, note ? el('span.tiny.muted', ` · ${note}`) : null), n > 0 ? money(k, n) : el('span.tiny.muted', '—'));
  const outcomeNote = e.factor === 1 ? (R.format === 'ffa4' && R.placement ? `${ORD(R.placement)} place` : 'victory') : e.factor > 0 ? (R.format === 'ffa4' && R.placement ? `${ORD(R.placement)} place, ${Math.round(e.factor * 100)}%` : 'draw, half') : 'no victory bonus';
  const total = e.amount + (e.firstClear || 0);
  const cats = el('div.earn-cats', Object.entries(E.CATEGORIES).map(([k, c]) => {
    const v = e.cats[k] || 0;
    return el('div.earn-cat', { 'data-cat': k }, el('span.small', emoji(c.icon), ' ', c.name), el('div.bar.thin', el('i', { style: { width: `${Math.round((v / E.CATEGORY_CAP) * 100)}%` } })), el('span.tiny.muted', fmt(Math.round(v))));
  }));
  return el('div.panel.res-earn', { 'data-res-earn': e.cur },
    el('div.panel-title', '🪙 Match earnings', el('span.grow'), money(e.cur, total), e.spill && e.spill.amount ? [' ', money(e.spill.cur, e.spill.amount)] : null),
    row('Participation', e.cur, e.parts.base),
    e.mode === 'experimental' ? null : row('Outcome', e.cur, e.parts.outcome, outcomeNote),
    row('Performance', e.cur, e.parts.perf, `contribution ${e.score}/100`),
    e.firstClear ? row('First completion this week', e.cur, e.firstClear) : null,
    e.spill && e.spill.amount ? row('Spillover', e.spill.cur, e.spill.amount, '25% of the Quick Play equivalent') : null,
    el('details.earn-detail', el('summary.small', 'Your contribution (private)'),
      el('p.tiny.muted', 'Consequences your play caused, in eight categories. Each is capped, and repeating one thing stops counting, so any strategy can reach the full bonus. Only you see this; it never affects rating or matchmaking.'),
      cats),
    el('div.row.small', { style: { marginTop: '6px', gap: '8px' } },
      el('span.muted', `📬 Waiting in the Mailbox under Match earnings: ${moneyText(e.cur, total)}${e.spill && e.spill.amount ? ' + ' + moneyText(e.spill.cur, e.spill.amount) : ''}.`),
      el('button.btn.tiny.ghost', { 'data-act': 'earn-mail', onclick: () => go('mailbox', { tab: 'mail' }) }, 'Open Mailbox')));
}

function tourneyLine(T) {
  const at = `${T.name} · ${T.roundName}`;
  const text = T.replay ? 'This match is played again: watch for the call.'
    : T.champion ? `🏆 You won ${T.name}!`
      : T.pending ? (T.advanced === false ? `You are out of ${T.name}.` : `Your place in ${T.name} is decided when this match ends.`)
        : T.advanced ? `You go through to the next round of ${T.name}.`
          : T.over && T.place ? `You finished ${placeText(T.place, T.tied)} of ${T.of} in ${T.name}.` : `You are out of ${T.name}. Thank you for playing.`;
  return el('div', { 'data-tourney-line': '', style: { marginTop: '8px' } }, el('div.tiny.muted', `🏆 ${at}`), el('div.small' + (T.champion ? '.gold-text' : T.advanced ? '.good' : ''), text));
}
// After a quest battle: another try while the quest is unfinished, otherwise the quest list.
function questAgain(R, go) {
  const q = R.quest ? Q.findQuest(store.acct(), R.quest) : null;
  if (q && !q.done && (q.expires == null || q.expires > Date.now())) return el('button.btn', { onclick: () => go('play', { tab: 'quick', quest: q.uid, loan: !!R.loan }, { replace: true }) }, '↻ Try the quest again');
  return el('button.btn', { onclick: () => go('mailbox', { tab: 'quests' }, { replace: true }) }, '📜 Quests');
}
