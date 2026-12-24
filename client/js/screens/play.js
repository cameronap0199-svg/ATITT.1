// Play (GDD 06): Quick Play, Competitive and Custom Game, each combining format, deck
// and Find Match on one screen. AI participation is disclosed at queue entry and the
// saved consent / human-only preference is honoured (6.7, 20.19). The first-launch
// guided 1v1 lives here during onboarding (A.1.2 / 19).
import { openFriendsDrawer } from '../friendsDrawer.js';
import { el, raw, emoji, fmt, tabs, toast, modal, confirmBox, promptBox, alertBox, pct } from '../ui.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import { PRACTICE_DECKS, buildDeck, deckToList } from '../../../shared/decks.js';
import { PRACTICE_DIFFICULTY, makeProfile } from '../../../shared/opponents.js';
import { PERSONALITY_NAMES } from '../../../shared/ai.js';
import { makeRng, randomSeed } from '../../../shared/rng.js';
import { deckSelector, deckFocus, readiness, explain } from '../deckPicker.js';
import { startQueue, cancelQueue, queueState, onQueue, buildAiSetup, widenOptions, widenDialog } from '../matchmaking.js';
import { startTutorial, resumeTutorial } from '../battle/tutorial.js';
import { skipIntro } from '../shell.js';
import { LESSONS, lessonSetup, lessonDone } from '../battle/lessons.js';
import { trialsTab } from './practiceTrials.js';
import { LAB_TABS } from './lab.js';
import { TRIALS } from '../../../shared/trials.js';
import { trialCleared } from '../battle/trials.js';
import { QUICK, CONTEXT } from '../rulesRef.js';
import * as net from '../net.js';
import * as party from '../party.js';
import * as SPEC from '../spectate.js';
import * as social from '../social.js';
import * as LB from '../ladder.js';
import { competitivePanel } from './tournaments.js';
import * as router from '../router.js';
import { portraitIcon, frameColor, titleName } from '../art.js';
import { myRegion, regionName } from '../region.js';
import { sfx } from '../sfx.js';
import * as Q from '../../../shared/quests.js';
import { questBattleView, experimentView, experimentTeaser, questTracker } from '../questUi.js';

// An open seat: a plain silhouette (E.04).
const SEAT = '<svg viewBox="0 0 48 48" width="60%" height="60%"><circle cx="24" cy="17" r="8" fill="currentColor"/><ellipse cx="24" cy="37" rx="15" ry="8" fill="currentColor"/></svg>';
const FORMAT_INFO = {
  '1v1': { icon: '⚔️', blurb: 'Two players on opposite arms. Eliminate your opponent.' },
  '2v2': { icon: '🤝', blurb: 'Teammates sit on opposite arms; adjacent arms are opponents. A team wins together.' },
  ffa4: { icon: '🌀', blurb: 'Four players, every arm hostile. Last one standing wins; placements are recorded.' },
};

export default {
  autoRefresh: true,
  render(ctx) {
    const { params, state, go, refresh } = ctx;
    const A = store.acct();
    state.tab = state.tab || params.tab || 'quick';
    state.deckId = state.deckId || params.deckId || (store.activeDeck() && store.activeDeck().id) || null;
    // Direct entry from a quest (GDD 13.5.8): format, quest battle or experiment preselected.
    if (!state.entered) {
      state.entered = true;
      if (params.formats && params.formats.length) { state.formats = params.formats.filter((f) => C.FORMAT_IDS.includes(f)); state.format = state.formats[0]; }
      if (params.quest) state.quest = params.quest;
      if (params.experiment) state.experiment = true;
    }
    const onboarding = ['welcome', 'claimed', 'inspected', 'tutorial'].includes(A.onboarding.stage) && !A.onboarding.tutorialDone;
    const unq = onQueue(() => { if (ctx.entry === undefined) return; });
    ctx.cleanup(unq);
    ctx.cleanup(party.onParty(() => refresh()));
    // The three modes are the screen's own heading (E.02): Quick Play, Competitive, Custom Game.
    const t = tabs([{ id: 'quick', label: 'Quick Play', icon: '⚡' }, { id: 'competitive', label: 'Competitive', icon: '🏆' }, { id: 'custom', label: 'Custom Game', icon: '🛠️' }], state.tab, (id) => { state.tab = id; refresh(); });
    t.node.classList.add('mode-tabs');
    const body = state.tab === 'competitive' ? competitive(ctx) : state.tab === 'custom' ? custom(ctx) : quick(ctx, onboarding);
    return el('div.play-wrap', el('h1.sr-only', 'Play'), t.node, body);
  },
};

// ---------------------------------------------------------------------------
function formatPicker(state, { multi = true, onChange }) {
  state.formats = state.formats || [...store.acct().preferredFormats];
  state.format = state.format || store.acct().lastFormat || '1v1';
  const row = el('div.format-row');
  for (const f of C.FORMAT_IDS) {
    const on = multi ? state.formats.includes(f) : state.format === f;
    row.appendChild(el('button.choice' + (on ? '.on' : ''), { 'data-format': f, 'aria-pressed': on ? 'true' : 'false', onclick: () => {
      sfx('toggle');
      if (multi) { const i = state.formats.indexOf(f); if (i >= 0 && state.formats.length > 1) state.formats.splice(i, 1); else if (i < 0) state.formats.push(f); }
      state.format = f;
      onChange && onChange();
    } },
      el('span.ch-icon', FORMAT_INFO[f].icon), el('b', C.FORMATS[f].name), el('small', `${C.FORMATS[f].players} players · ${FORMAT_INFO[f].blurb}`)));
  }
  return row;
}

async function ensureConsent() {
  const S = store.settings();
  if (S.social.aiFill != null) return true;
  const v = await modal({
    title: '🤖 Computer-controlled fill',
    body: el('div', el('p', 'Human players always get priority. When a match cannot be filled in reasonable time, computer-controlled participants can complete it. They are always disclosed in match details.'), el('p.small.muted', 'You can change this any time in Settings → Account & Social.')),
    actions: [{ label: 'Human players only', value: 'human', cls: 'ghost' }, { label: 'Allow computer fill', value: 'allow', cls: 'gold' }],
  });
  if (!v) return false;
  store.setSetting('social', 'aiFill', v === 'allow');
  store.setSetting('social', 'humanOnly', v === 'human');
  return true;
}

// The search in progress (6.7): elapsed time, a typical wait when the server has one,
// voluntary widening after a while, and Cancel Search.
function searchBox(q, refresh) {
  const widen = widenOptions().length ? el('button.btn.small', { 'data-act': 'widen', onclick: async () => { if (await widenDialog()) refresh(); } }, '➕ Widen search') : null;
  return el('div.search-box', el('div.loading', el('div.ring')), el('b', q.label),
    el('span.small.muted', `${Math.floor(q.elapsed)} s elapsed`),
    q.estimate != null ? el('span.small.muted', { 'data-wait-estimate': q.estimate }, `Usual wait about ${Math.max(1, Math.round(q.estimate))} s`) : null,
    widen, el('button.btn.small.ghost', { onclick: () => { cancelQueue(); refresh(); } }, 'Cancel Search'));
}
function quick(ctx, onboarding) {
  const { state, go, refresh } = ctx;
  const A = store.acct();
  const S = store.settings();
  const q = queueState();
  if (onboarding) return onboardingPanel(ctx);
  if (state.quest) {
    const qq = Q.findQuest(A, state.quest);
    if (qq && !qq.done && (qq.expires == null || qq.expires > Date.now())) return questBattleView(ctx, qq);
    toast(qq && qq.done ? 'That quest is already complete.' : 'That quest has ended.', 'warn');
    state.quest = null;
  }
  if (state.experiment) return experimentView(ctx);
  const deck = store.getDeck(state.deckId);
  const r = deck ? readiness(deck) : null;
  formatPicker(state, { multi: true }); // settles state.formats / state.format from preferences
  // Formats as words (E.02): 1v1, 2v2, FFA, or Any for every format at once.
  const all = C.FORMAT_IDS.length === state.formats.length;
  const fmtTabs = el('div.tabs.subtabs.qp-formats', { role: 'radiogroup', 'aria-label': 'Format' },
    ...C.FORMAT_IDS.map((f) => {
      const on = !all && state.formats.length === 1 && state.formats[0] === f;
      return el('button.tab' + (on ? '.on' : ''), { 'data-format': f, role: 'radio', 'aria-checked': on ? 'true' : 'false', 'data-tip': `${C.FORMATS[f].name}: ${C.FORMATS[f].players} players. ${FORMAT_INFO[f].blurb}`, onclick: () => { sfx('toggle'); state.formats = [f]; state.format = f; refresh(); } }, f === 'ffa4' ? 'FFA' : C.FORMATS[f].name);
    }),
    el('button.tab' + (all ? '.on' : ''), { 'data-format': 'any', role: 'radio', 'aria-checked': all ? 'true' : 'false', 'data-tip': 'Search every format at once; the match tells you which one it is.', onclick: () => { sfx('toggle'); state.formats = [...C.FORMAT_IDS]; refresh(); } }, 'Any'));
  const focus = deckFocus({ selected: state.deckId, go, onSelect: (d) => { state.deckId = d.id; store.setActiveDeck(d.id); refresh(); } });
  const find = el('button.atlas-go', { 'data-act': 'find', disabled: !r || !r.ok || !!q, 'data-tip': !deck ? 'Select a deck' : !r.ok ? explain(r) : null, onclick: async () => {
    if (!(await ensureConsent())) return;
    store.mutate((a) => { a.preferredFormats = [...state.formats]; a.lastFormat = state.formats[0]; a.activeDeck = deck.id; });
    const human = store.settings().social.humanOnly;
    const conn = net.connected() ? net : null;
    if (human && !conn) { toast('Human-only search needs a game server connection (Settings → Account & Social). Searching will continue until you cancel.', 'warn', 5); }
    startQueue({ mode: 'quick', formats: [...state.formats], deckId: deck.id, net: conn, humanOnly: human });
    sfx('confirm');
    refresh();
  } }, 'Find Match');
  const right = partyColumn(ctx, 'quick');
  return el('div.qp',
    el('div.qp-grid',
      el('div.qp-left', fmtTabs, focus.info, el('div.qp-note', 'Quick Play grants player XP, card XP, quest progress and ordinary Awards. No rating changes.')),
      el('div.qp-center', focus.cover),
      right),
    el('div.atlas-foot',
      el('button.atlas-back', { onclick: () => go('home') }, 'Main Menu'),
      el('span.grow'),
      q ? searchBox(q, refresh) : find),
    experimentTeaser(ctx));
}
// The party column shared by Quick Play and Competitive (E.02 / E.03): who is searching,
// an invitation, the party's own search, and the disclosed computer-fill preference.
function partyColumn(ctx, mode) {
  const { go, refresh } = ctx;
  const A = store.acct();
  const S = store.settings();
  const aiOn = S.social.aiFill !== false && !S.social.humanOnly;
  const P = party.size() >= 2 ? party.current() : null;
  const right = el('div.qp-right',
    el('div.atlas-kicker', 'Party'),
    P ? el('div.qp-members', P.members.map((m) => el('div.qp-member', el('span.qp-av', portraitIcon(m.avatar || m.portrait)), el('span', m.name))))
      : el('div.qp-member', el('span.qp-av', portraitIcon(A.equipped.portrait)), el('span', 'Solo')),
    el('button.atlas-link.gold-link', { 'data-act': 'invite', onclick: () => openFriendsDrawer() }, '+  Invite friend'),
    partyBar(ctx, mode),
    el('button.atlas-link.mint.qp-ai', { 'data-act': 'ai-fill', 'aria-pressed': aiOn ? 'true' : 'false', 'data-tip': 'Disclosed computer-controlled participants may complete a match when humans are unavailable. Human players always come first.', onclick: () => { store.setSetting('social', 'aiFill', !aiOn); store.setSetting('social', 'humanOnly', aiOn); refresh(); } }, aiOn ? 'AI fill allowed' : 'Human players only'),
    el('div.qp-note', net.connected() ? `Connected to ${net.serverName()}: human players are matched first.` : 'Offline: computer-controlled opponents complete the match after a short search.'));
  return right;
}
// A party searches together (GDD 5.5 / 6.8): a pair queues for 2v2 as one team after a ready
// check; larger parties play Custom Games together. Solo searches stay available.
function partyBar(ctx, mode) {
  if (!net.connected() || party.size() < 2) return null;
  const P = party.current();
  const n = P.members.length;
  const lead = party.isLeader();
  const names = P.members.map((m) => m.name).join(', ');
  if (n > 2) {
    return el('div.panel.party-bar', el('div.row', { style: { alignItems: 'center', gap: '10px' } },
      el('span', { style: { fontSize: '24px' } }, '🎉'),
      el('div.grow', el('b', `Party of ${n}`), el('div.small.muted', `${names}. Parties of three or four play together in a Custom Game.`)),
      lead ? el('button.btn.small', { onclick: () => ctx.go('lobby', { party: true, format: n === 3 ? 'ffa4' : '2v2' }) }, '🛠️ Custom Game together') : null));
  }
  const q = queueState();
  const deck = store.getDeck(ctx.state.deckId);
  const r = deck ? readiness(deck) : null;
  const status = P.check ? `⏳ Ready check: ${P.check.ready.length} of ${n} ready` : P.queued ? '🔎 Searching as a party' : null;
  return el('div.panel.party-bar', el('div.row', { style: { alignItems: 'center', gap: '10px' } },
    el('span', { style: { fontSize: '24px' } }, '🎉'),
    el('div.grow', el('b', `Party: ${names}`),
      el('div.small.muted', `Queue for ${mode === 'competitive' ? 'ranked ' : ''}2v2 as one team. Each of you answers a ready check with your own deck.`),
      status ? el('div.small', status) : null),
    P.check || P.queued ? el('button.btn.small.ghost', { onclick: () => party.cancelSearch() }, 'Cancel')
      : lead ? el('button.btn.gold', { 'data-act': 'party-queue', disabled: !r || !r.ok || !!q, 'data-tip': !deck ? 'Select a deck' : !r.ok ? explain(r) : q ? 'Cancel your own search first' : null, onclick: async () => {
        if (!(await ensureConsent())) return;
        store.mutate((a) => { a.activeDeck = deck.id; });
        try { await party.queueTogether({ mode, format: '2v2', deckId: deck.id }); sfx('confirm'); } catch (e) { toast(e.message, 'bad', 4); }
      } }, '🎉 Queue together · 2v2')
        : el('span.small.muted', `${party.leaderName()} starts the party’s search.`)));
}

// Quests a match or a Play entry can progress (the Codex and Radio ones live elsewhere).
function playable(q) {
  const Tp = Q.templateById(q.tpl);
  return !Tp || !['codexReads', 'listens'].includes(Tp.activity);
}

function onboardingPanel({ state, go, refresh }) {
  const A = store.acct();
  const deck = store.activeDeck();
  const resume = A.tutorial && A.tutorial.checkpoint;
  return el('div.panel', { style: { maxWidth: '760px', margin: '10px auto', textAlign: 'center' } },
    el('div', { style: { fontSize: '54px' } }, '🌳'),
    el('h2', 'Your first match'),
    el('p', 'A guided 1v1 against a computer opponent, using your own starter deck. It teaches territory, Structures, summoning, movement, combat and the response window — one step at a time.'),
    el('p.small.muted', 'This introduction happens once per account. It grants no ordinary rewards, and nothing about it affects your matchmaking.'),
    !A.onboarding.starterClaimed ? el('p.warn', 'Claim your starter deck in the Mailbox first.') : null,
    el('div.row', { style: { justifyContent: 'center', marginTop: '12px' } },
      A.onboarding.starterClaimed ? el('button.btn.gold.big', { 'data-act': 'tutorial', onclick: () => resume ? resumeTutorial(go) : startTutorial(go, deck) }, resume ? '▶ Resume guided match' : '▶ Start guided 1v1') : el('button.btn.gold.big', { onclick: () => go('mailbox') }, '📬 Open Mailbox'),
      A.onboarding.starterClaimed ? el('button.btn.ghost', { onclick: async () => { await skipIntro(); refresh(); } }, 'Skip Introduction') : null));
}

// ---------------------------------------------------------------------------
function competitive(ctx) {
  const { state, go, refresh } = ctx;
  const A = store.acct();
  state.format = state.format || '1v1';
  const R = A.rating[state.format];
  const rk = PG.rankOf(R.r);
  const familiar = A.onboarding.tutorialDone && A.onboarding.stage === 'done' || (A.counters.matches || 0) >= 3;
  const deck = store.getDeck(state.deckId);
  const r = deck ? readiness(deck) : null;
  const q = queueState();
  // Season rewards, standings, rating history and tournaments open in place (E.03 links).
  if (state.csub) {
    const panes = { rewards: () => seasonRewards(A, state.format), standings: () => ladderPanel(ctx), history: () => rankHistory(ctx), tournaments: () => competitivePanel(ctx) };
    const pane = (panes[state.csub] || panes.rewards)();
    return el('div.comp-sub',
      el('div.atlas-foot.top', el('button.atlas-back', { 'data-act': 'comp-back', onclick: () => { state.csub = null; refresh(); } }, 'Competitive')),
      pane);
  }
  const fmtTabs = el('div.tabs.subtabs.qp-formats', { role: 'radiogroup', 'aria-label': 'Ranked format' }, C.FORMAT_IDS.map((f) => el('button.tab' + (state.format === f ? '.on' : ''), { 'data-format': f, role: 'radio', 'aria-checked': state.format === f ? 'true' : 'false', 'data-tip': `${C.FORMATS[f].name}: ${C.FORMATS[f].players} players. ${FORMAT_INFO[f].blurb}`, onclick: () => { sfx('toggle'); state.format = f; refresh(); } }, f === 'ffa4' ? 'FFA' : C.FORMATS[f].name)));
  // Progress to the next division: from this division's floor to the next floor up.
  const floors = PG.RANKS.flatMap((k) => PG.RANK_DIVS[k]).sort((a, b) => a - b);
  const lo = [...floors].reverse().find((x) => R.r >= x) ?? 0, hi = floors.find((x) => x > R.r);
  const into = hi == null ? 1 : Math.max(0, Math.min(1, (R.r - lo) / Math.max(1, hi - lo)));
  const focus = deckFocus({ selected: state.deckId, go, onSelect: (d) => { state.deckId = d.id; store.setActiveDeck(d.id); refresh(); } });
  const left = el('div.qp-left',
    fmtTabs,
    el('div.comp-rank', { 'data-tip': `${R.games} ranked games · season peak ${fmt(R.seasonPeak ?? R.r)} · career peak ${fmt(R.peak)}` }, `${rk.rank} ${rk.div}`),
    el('div.comp-rating', `${fmt(R.r)} rating`),
    el('div.bar.comp-bar', el('i', { style: { width: (into * 100).toFixed(1) + '%' } })),
    el('div.comp-links',
      el('button.atlas-link.comp-big', { 'data-act': 'season-rewards', onclick: () => { state.csub = 'rewards'; refresh(); } }, 'Season rewards'),
      el('div.row', { style: { gap: '34px' } },
        el('button.atlas-link.comp-big', { 'data-act': 'standings', onclick: () => { state.csub = 'standings'; refresh(); } }, 'Standings'),
        el('button.atlas-link.comp-big', { 'data-act': 'history', onclick: () => { state.csub = 'history'; refresh(); } }, 'History'),
        el('button.atlas-link.comp-big', { 'data-act': 'tournaments', onclick: () => { state.csub = 'tournaments'; refresh(); } }, 'Tournaments'))),
    el('div.qp-note', el('div', LB.seasonName(PG.seasonKey())), el('div', 'Each format has its own rating, rank and leaderboard. Ratings reflect outcomes (and placement in Free-for-All) only.')),
    !familiar ? el('div.qp-note.warn', 'Competitive unlocks after the guided introduction or three Quick Play matches — familiarity, never a purchase.') : null);
  const find = el('button.atlas-go', { 'data-act': 'find-ranked', disabled: !familiar || !r || !r.ok, 'data-tip': !familiar ? 'Complete the introduction or three Quick Play matches' : r && !r.ok ? explain(r) : null, onclick: async () => {
    if (!(await ensureConsent())) return;
    startQueue({ mode: 'competitive', formats: [state.format], deckId: deck.id, net: net.connected() ? net : null, humanOnly: store.settings().social.humanOnly });
    refresh();
  } }, 'Find Match');
  return el('div.qp',
    el('div.qp-grid',
      left,
      el('div.qp-center', focus.cover, el('div.comp-deck', focus.info)),
      familiar ? partyColumn(ctx, 'competitive') : el('div')),
    el('div.atlas-foot',
      el('button.atlas-back', { onclick: () => go('home') }, 'Main Menu'),
      el('span.grow'),
      q ? searchBox(q, refresh) : find));
}
// Leaderboards (6.3): the game server's standings for the selected format, in Global,
// regional and Friends scopes, this season or an earlier one. Selecting a player opens the
// Player Card they allow; computer-controlled participants never hold positions.
function ladderPanel(ctx) {
  const { state, refresh, go } = ctx;
  const f = state.format;
  const lb = state.lb || (state.lb = { scope: 'global', season: null, offset: 0, data: null, key: '', at: 0, busy: false, err: null });
  const key = `${f}|${lb.scope}|${lb.season || ''}|${lb.offset}`;
  const head = el('div.panel-title', '📊 Leaderboards', el('span.grow'),
    net.connected() ? el('button.icon-btn', { 'aria-label': 'Refresh the standings', 'data-tip': 'Refresh', onclick: () => { lb.at = 0; refresh(); } }, '↻') : null);
  if (!net.connected()) {
    return el('div.panel', { 'data-ladder': 'offline' }, head,
      el('p.small.muted', 'Leaderboards come from a game server: Global, regional and Friends standings for each format, by season. Ratings from offline matches against computer opponents stay on this device.'),
      el('button.btn.small', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'));
  }
  if ((lb.key !== key || Date.now() - lb.at > 30000) && !lb.busy) {
    lb.busy = true;
    const want = { format: f, scope: lb.scope, season: lb.season, offset: lb.offset };
    const done = (data, err) => {
      lb.busy = false; lb.key = `${want.format}|${want.scope}|${want.season || ''}|${want.offset}`; lb.at = Date.now(); lb.data = data; lb.err = err;
      if (router.current() === ctx.entry) refresh();
    };
    LB.standings(want).then((r) => done(r, null), (e) => done(null, e.message));
  }
  const D = lb.key === key ? lb.data : null;
  const scopes = el('div.chipset', LB.SCOPES.map(([k, l]) => el('button.chip' + (lb.scope === k ? '.on' : ''), { 'data-scope': k, 'aria-pressed': String(lb.scope === k), onclick: () => { lb.scope = k; lb.offset = 0; refresh(); } }, l)));
  const seasons = D && D.seasons && D.seasons.length > 1 ? el('select.field', { 'aria-label': 'Season', style: { minHeight: '28px', padding: '2px 6px' }, onchange: (e) => { lb.season = e.target.value === D.current ? null : e.target.value; lb.offset = 0; refresh(); } },
    D.seasons.map((k) => el('option', { value: k, selected: k === D.season }, k === D.current ? `${LB.seasonName(k)} (now)` : LB.seasonName(k)))) : null;
  const row = (x, me = false) => el('div.lb-row' + (x.me ? '.me' : ''), {
    role: x.code ? 'button' : null, tabindex: x.code ? 0 : null, 'data-lb': x.code || '', 'aria-label': x.code ? `${x.name}: open Player Card` : null, style: { cursor: x.code ? 'pointer' : 'default' },
    onclick: () => { if (x.code) LB.openCard(x.code); }, onkeydown: (e) => { if (x.code && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); LB.openCard(x.code); } },
  },
    el('b', x.pos ? `#${fmt(x.pos)}` : me ? '—' : ''),
    el('span.row.nowrap', { style: { gap: '6px', minWidth: 0 } }, el('span.avatar.sm', { style: { borderColor: frameColor(x.frame) } }, portraitIcon(x.avatar)),
      el('span', { style: { minWidth: 0 } }, el('b', raw(x.name)), x.friend ? ' 👥' : '', el('div.tiny.muted', titleName(x.title), ' · ', `${fmt(x.games)} ranked`))),
    el('span.small.muted', LB.rankText(x.r)),
    el('b', fmt(x.r)));
  let body;
  if (lb.err && !D) body = el('div.empty', 'Could not load the standings.', el('button.btn.small', { onclick: () => { lb.at = 0; lb.key = ''; refresh(); } }, 'Try again'));
  else if (!D) body = el('div.loading', el('div.ring'));
  else if (D.needRegion) body = el('div.empty.small', 'Choose a leaderboard region to see regional standings.', el('button.btn.small', { onclick: () => go('settings', { group: 'social' }) }, 'Settings'));
  else if (D.needCode) body = el('div.empty.small', 'Friends standings need friend features on this server.');
  else {
    const mine = D.me && !D.rows.some((x) => x.me) ? D.me : null;
    const note = D.me && D.me.hidden ? el('p.tiny.muted', `Your rating would place you about #${fmt(D.me.would)}, but your Ratings privacy keeps you off public standings.`)
      : D.me && !D.me.placed ? el('p.tiny.muted', `Placement: ${fmt(D.me.games)} of ${fmt(D.placement)} ranked matches this season before you take a position.`)
      : !D.me && D.season === D.current ? el('p.tiny.muted', `Play ${fmt(D.placement)} ranked ${C.FORMATS[f].name} matches this season to take a position.`) : null;
    body = el('div.col', { style: { gap: '2px' } },
      D.rows.length ? D.rows.map((x) => row(x)) : el('div.empty.small', D.scope === 'friends' ? 'No friends with ratings they share here yet.' : 'Nobody has a position yet this season.'),
      mine ? el('div', { style: { borderTop: '1px dashed rgba(255,255,255,.15)', marginTop: '4px', paddingTop: '4px' } }, row(mine, true)) : null,
      note,
      D.total > D.offset + D.rows.length || D.offset > 0 ? el('div.row.small', { style: { justifyContent: 'center', gap: '8px' } },
        D.offset > 0 ? el('button.btn.tiny.ghost', { onclick: () => { lb.offset = Math.max(0, D.offset - 50); refresh(); } }, '◂ Higher') : null,
        el('span.muted', `${fmt(D.offset + 1)}–${fmt(D.offset + D.rows.length)} of ${fmt(D.total)}`),
        D.total > D.offset + D.rows.length ? el('button.btn.tiny.ghost', { onclick: () => { lb.offset = D.offset + 50; refresh(); } }, 'Lower ▸') : null) : null);
  }
  const scopeLine = D ? `${C.FORMATS[f].name} · ${LB.seasonName(D.season)} · ${D.scope === 'region' ? (regionName(D.region) || 'Regional') : D.scope === 'friends' ? 'Friends' : 'Global'}` : '';
  return el('div.panel', { 'data-ladder': lb.scope }, head, el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } }, scopes, el('span.grow'), seasons),
    D ? el('div.tiny.muted', { style: { margin: '4px 0' } }, scopeLine) : null, body,
    el('p.tiny.muted', { style: { marginTop: '6px' } }, lb.scope === 'region' && !myRegion() ? '' : 'Positions count players whose ratings are public; computer-controlled opponents never hold one. Who sees your ratings: Settings → Account & Social.'));
}
// Rank history (6.3): this season's progress, seasonal and career peaks, recent rating
// changes and earlier seasons with the reward each one's peak earned (Section 02 records).
export function rankHistory(ctx, f = ctx.state.format) {
  const A = store.acct();
  const R = A.rating[f];
  const recent = A.history.filter((h) => h.mode === 'competitive' && h.format === f && h.rated && h.rated.delta != null).slice(0, 12);
  const past = Object.entries((A.comp && A.comp.seasons) || {}).filter(([k, S]) => k !== R.season && S.rating && S.rating[f] != null).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 8);
  const peakRank = PG.rankOf(R.seasonPeak ?? R.r), careerRank = PG.rankOf(R.peak);
  return el('div.panel', { 'data-rank-history': f }, el('div.panel-title', '📈 Rank history'),
    el('div.stat-grid',
      el('div.stat-tile', el('b', fmt(R.seasonGames || 0)), el('span', 'Ranked this season')),
      el('div.stat-tile', el('b', fmt(R.seasonPeak ?? R.r)), el('span', `Season peak · ${peakRank.rank} ${peakRank.div}`.trim())),
      el('div.stat-tile', el('b', fmt(R.peak)), el('span', `Career peak · ${careerRank.rank} ${careerRank.div}`.trim()))),
    recent.length ? el('div', { style: { marginTop: '8px' } }, el('div.tiny.muted', 'Recent rating changes (newest first)'),
      el('div.chipset', recent.map((h) => el('span.pill.small' + (h.rated.delta >= 0 ? '.good' : '.bad'), { 'data-tip': `${h.won ? 'Victory' : h.draw ? 'Draw' : h.placement ? `Placed #${h.placement}` : 'Defeat'} · rating ${fmt(h.rated.r)}` }, `${h.rated.delta >= 0 ? '+' : ''}${h.rated.delta}`))))
      : el('p.tiny.muted', 'Rating changes from your ranked matches appear here.'),
    past.length ? el('div', { style: { marginTop: '8px' } }, el('div.tiny.muted', 'Earlier seasons'),
      past.map(([k, S]) => {
        const peak = (S.peak && S.peak[f]) || S.rating[f];
        const rw = PG.seasonRewardFor(S);
        const sent = A.comp.rewarded && A.comp.rewarded[k];
        return el('div.row.small', { 'data-season': k }, el('b', { style: { minWidth: '130px' } }, LB.seasonName(k)),
          el('span', `${fmt(S.rating[f])} (${PG.rankOf(S.rating[f]).rank}) · peak ${fmt(peak)} (${PG.rankOf(peak).rank})`), el('span.grow'),
          el('span.tiny' + (rw ? '' : '.muted'), rw ? `${rw.peak} peak · ${rw.final} finish${sent && !sent.none ? ' · rewards sent to the Mailbox' : ''}` : `${fmt((S.games && S.games[f]) || 0)} of ${PG.PLACEMENTS} placement matches: no rewards`));
      })) : null);
}
// Season rewards (21.6.2): cosmetics and Pieces of Godhead by the highest seasonal peak, All of
// Creation tokens by the highest final rank, across the formats with five placement matches.
function seasonRewards(A, f) {
  const placed = C.FORMAT_IDS.filter((x) => (A.rating[x].seasonGames || 0) >= PG.PLACEMENTS);
  const best = (val) => placed.reduce((b, x) => Math.max(b, PG.rankIndex(val(A.rating[x]))), -1);
  const peak = placed.length ? PG.RANKS[best((R) => R.seasonPeak ?? R.r)] : null;
  const now = placed.length ? PG.RANKS[best((R) => R.r)] : null;
  const left = PG.PLACEMENTS - (A.rating[f].seasonGames || 0);
  return el('div.panel', { 'data-season-rewards': '' }, el('div.panel-title', '🎁 Season rewards'),
    el('p.tiny.muted', `Sent to your Mailbox when the season ends, once per account. Your highest peak in any format earns every cosmetic up to that rank and its Pieces of Godhead; your highest final rank earns All of Creation tokens for the Wishing Well. A format counts after its ${PG.PLACEMENTS} placement matches.`),
    el('table.list-table', { style: { width: '100%' } },
      el('tr', el('th', 'Rank'), el('th', 'Cosmetic (peak)'), el('th', 'Godhead (peak)'), el('th', 'Tokens (final)')),
      PG.RANKS.map((r) => el('tr' + (r === peak || r === now ? '.gold-text' : ''), { 'data-reward-tier': r },
        el('td', el('b', `${LB.RANK_ICON[r]} ${r}`)), el('td.small', PG.SEASON_REWARDS[r].cosmetic),
        el('td.small', `${fmt(PG.SEASON_REWARDS[r].godhead)}${r === peak ? ' ◂ peak' : ''}`),
        el('td.small', `${fmt(PG.SEASON_REWARDS[r].creation)}${r === now ? ' ◂ now' : ''}`)))),
    el('p.tiny', { 'data-season-standing': placed.length ? peak : 'unplaced' }, placed.length
      ? `So far: ${peak} peak and ${now} now. If the season ended today: ${PG.SEASON_REWARDS[peak].godhead} Pieces of Godhead, ${PG.SEASON_REWARDS[now].creation} All of Creation and the cosmetics through ${peak}.`
      : `No format placed yet${left > 0 ? `: ${left} more ${C.FORMATS[f].name} match${left === 1 ? '' : 'es'} to place` : ''}. Unplaced accounts receive no season rewards.`));
}

// ---------------------------------------------------------------------------
function custom(ctx) {
  const { state, go, refresh } = ctx;
  state.sub = state.sub || ctx.params.sub || 'home';
  if (state.sub === 'practice') return practice(ctx);
  if (state.sub === 'spectate') return spectate(ctx);
  if (state.sub === 'browse') return browse(ctx);
  // Create, Browse and the Weekly Rotation lead (E.04); Join by Code, Practice and Spectate
  // follow. The preview on the right answers the focused choice; its action sits below it.
  const CHOICES = [
    { id: 'create', label: 'Create Lobby', go: 'Choose mode', text: 'Choose a format and rules, fill seats with friends or computer opponents, then start.', run: () => go('lobby', { create: true }) },
    { id: 'browse', label: 'Browse Lobbies', go: 'Browse', text: 'Find public lobbies by format, open seats and rules, and games in progress you may watch.', run: () => { state.sub = 'browse'; refresh(); } },
    { id: 'weekly', label: 'Weekly Rotation', go: 'Open', text: 'This week’s official mode: published scenario rules and rewards in Condensed Context.', run: () => { state.experiment = true; state.tab = 'quick'; refresh(); } },
    { id: 'code', label: 'Join by Code', go: 'Enter code', text: 'Enter an invitation code from a host.', run: () => joinByCode(go) },
    { id: 'practice', label: 'Practice', go: 'Practice', text: 'Computer opponents, deck testing, the standalone lessons, Tactical Trials and the rules. No rewards or ownership.', run: () => { state.sub = 'practice'; refresh(); } },
    { id: 'spectate', label: 'Spectate', go: 'Spectate', text: 'Watch friends’ matches and Custom Games in progress, read-only and for entertainment only.', run: () => { state.sub = 'spectate'; refresh(); } },
  ];
  state.cfocus = state.cfocus || 'create';
  const cur = CHOICES.find((c) => c.id === state.cfocus) || CHOICES[0];
  const preview = el('div.cg-preview');
  const action = el('button.atlas-go', { 'data-act': 'custom-go' });
  const show = (c) => {
    state.cfocus = c.id;
    list.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.custom === c.id));
    const seats = c.id === 'create' || c.id === 'browse' || c.id === 'code';
    preview.replaceChildren(...[
      seats ? el('div.cg-seats', { 'aria-hidden': 'true' }, el('span.qp-av.seat', { html: SEAT }), el('span.qp-av.seat', { html: SEAT }), el('span.cg-vs', 'vs'), el('span.qp-av.seat', { html: SEAT }), el('span.qp-av.seat', { html: SEAT })) : null,
      el('div.cg-text', c.text)].filter(Boolean));
    action.textContent = c.go;
    action.onclick = c.run;
  };
  const list = el('nav.atlas-list.cg-list', { 'aria-label': 'Custom Game' }, CHOICES.map((c) => el('button', { 'data-custom': c.id, onclick: () => c.run(), onmouseenter: () => show(c), onfocus: () => show(c) }, c.label)));
  show(cur);
  return el('div.qp',
    el('div.cg-grid', list, preview),
    el('p.qp-note', 'Custom Games keep their own statistics and history. They grant no competitive rating and, by default, no ordinary mastery or gameplay Awards.'),
    el('div.atlas-foot', el('button.atlas-back', { onclick: () => go('home') }, 'Main Menu'), el('span.grow'), action));
}
async function joinByCode(go) {
  const code = await promptBox('Lobby code', { title: 'Join by Code', placeholder: 'e.g. KW7Q2', max: 12 });
  if (!code) return;
  if (!net.connected()) { toast('Joining another player’s lobby needs a game server connection (Settings → Account & Social).', 'bad', 5); return; }
  go('lobby', { join: code.trim().toUpperCase() });
}
// Browse Games (GDD 6.4): public lobbies and friends' lobbies, filtered by format, open
// seats, Friends and rules. A lobby's rule differences can be read before joining.
function browse({ state, go, refresh }) {
  const back = el('button.btn.small.ghost', { onclick: () => { state.sub = 'home'; refresh(); } }, '← Custom Game');
  const f = state.bf || (state.bf = { format: 'any', open: true, friends: false, rules: 'any', q: '' });
  const list = el('div.col', { style: { gap: '8px' } });
  const fetchList = () => {
    state.blist = null;
    net.request({ t: 'lobby.list' }, 'lobbies', 5000).then((m) => { state.blist = m.list; state.blive = m.live || []; state.bwhen = Date.now(); refresh(); }).catch(() => { state.blist = 'error'; refresh(); });
  };
  const filters = el('div.row.small', { style: { flexWrap: 'wrap', gap: '8px', margin: '8px 0' } },
    el('select.field', { 'aria-label': 'Format', onchange: (e) => { f.format = e.target.value; refresh(); } }, [['any', 'Any format'], ...C.FORMAT_IDS.map((x) => [x, C.FORMATS[x].name])].map(([v, l]) => el('option', { value: v, selected: f.format === v }, l))),
    el('select.field', { 'aria-label': 'Rules', onchange: (e) => { f.rules = e.target.value; refresh(); } }, [['any', 'Any rules'], ['standard', 'Standard rules'], ['modified', 'Modified rules']].map(([v, l]) => el('option', { value: v, selected: f.rules === v }, l))),
    el('label.row', el('input', { type: 'checkbox', checked: f.open, onchange: (e) => { f.open = e.target.checked; refresh(); } }), 'Open seats only'),
    el('label.row', el('input', { type: 'checkbox', checked: f.friends, onchange: (e) => { f.friends = e.target.checked; refresh(); } }), 'Friends’ lobbies'),
    el('input.field', { placeholder: 'Search by name or host', value: f.q, style: { width: '180px' }, 'aria-label': 'Search lobbies', onchange: (e) => { f.q = e.target.value; refresh(); } }),
    el('span.grow'),
    net.connected() ? el('button.btn.tiny.ghost', { onclick: fetchList }, '↻ Refresh') : null);
  if (!net.connected()) list.appendChild(el('div.empty', el('span.big', '📡'), 'Public lobbies come from a game server. You are offline.', el('div.row', el('button.btn', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'), el('button.btn.gold', { onclick: () => go('lobby', { create: true }) }, 'Create Game'))));
  else if (state.blist === 'error') list.appendChild(el('div.empty', 'Could not load lobbies.', el('button.btn', { onclick: fetchList }, 'Try again')));
  else if (!state.blist) { list.appendChild(el('div.loading', el('div.ring'))); if (!state.bfetching) { state.bfetching = true; setTimeout(() => { state.bfetching = false; fetchList(); }, 0); } }
  else {
    const q = f.q.trim().toLowerCase();
    const rows = state.blist.filter((l) => (f.format === 'any' || l.format === f.format) && (!f.open || l.filled < l.capacity) && (!f.friends || l.friends) && (f.rules === 'any' || l.rules === f.rules) && (!q || l.name.toLowerCase().includes(q) || l.host.toLowerCase().includes(q)));
    if (!state.blist.length) list.appendChild(el('div.empty', 'No public lobbies right now.', el('button.btn.gold', { onclick: () => go('lobby', { create: true }) }, 'Create Game')));
    else if (!rows.length) list.appendChild(el('div.empty', 'No lobby matches these filters.'));
    for (const l of rows) {
      list.appendChild(el('div.slot', { 'data-lobby': l.code },
        el('div.grow', el('b', raw(l.name)), el('div.small.muted', `${C.FORMATS[l.format].name} · host `, raw(l.host), ` · ${l.filled}/${l.capacity}${l.friends ? ' · friend' : ''}`)),
        el('button.pill' + (l.rules === 'standard' ? '' : '.tear'), { 'data-tip': l.lines.length ? l.lines.join('<br>') : 'The standard rules.', onclick: () => alertBox(el('div', l.lines.length ? el('ul.rule-lines', l.lines.map((x) => el('li', x))) : el('p', 'The standard rules.')), { title: `Rules · ${l.name}` }) }, l.rules === 'standard' ? 'Standard rules' : l.preset || 'Modified rules'),
        l.password ? el('span', { 'data-tip': 'Password required', 'aria-label': 'Password required' }, emoji('🔒')) : null,
        el('button.btn.small', { disabled: l.filled >= l.capacity, onclick: () => go('lobby', { join: l.code }) }, l.filled >= l.capacity ? 'Full' : 'Join')));
    }
  }
  // Games already under way that this player may watch (GDD 6.4: authorized Spectate).
  const live = Array.isArray(state.blist) && state.blive ? state.blive.filter((g) => (f.format === 'any' || g.format === f.format) && (!f.q.trim() || (g.name || '').toLowerCase().includes(f.q.trim().toLowerCase()))) : [];
  return el('div', el('div.row', back, el('h3', 'Browse Games')), filters, list,
    live.length ? el('div', el('h3', { style: { marginTop: '14px' } }, '👁 In progress'), el('div.col', { style: { gap: '8px' } }, live.map(liveRow))) : null);
}
// A Custom Game in progress, with a way to watch it.
function liveRow(g) {
  return el('div.slot', { 'data-live': g.lobby },
    el('div.grow', el('b', raw(g.name || g.lobby)), el('div.small.muted', raw(C.FORMATS[g.format].name), ' · ', raw(g.players.map((p) => p.name).join(', ')), ' · ', `Round ${g.round}`, g.watchers ? ` · 👁 ${g.watchers}` : '')),
    el('button.btn.small', { 'data-act': 'watch', onclick: () => SPEC.watch({ matchId: g.matchId }).catch((e) => toast(e.message, 'bad', 4)) }, '👁 Watch'));
}

// Practice (GDD 6 / 19.7 / 13.5): computer opponents, the standalone lessons, the Tactical
// Trials and Battle Gauntlets, and the rules.
function practice(ctx) {
  const { state, refresh } = ctx;
  state.ptab = state.ptab || ctx.params.ptab || 'match';
  const done = LESSONS.filter((L) => lessonDone(L.id)).length;
  const trialsDone = TRIALS.filter((T) => trialCleared(T.id)).length;
  const t = tabs([
    { id: 'match', label: 'Against the computer', icon: '🤖' },
    { id: 'lessons', label: 'Lessons', icon: '🎓', badge: done < LESSONS.length ? `${done}/${LESSONS.length}` : '✔' },
    { id: 'trials', label: 'Trials', icon: '🎯', badge: trialsDone < TRIALS.length ? `${trialsDone}/${TRIALS.length}` : '✔' },
    { id: 'testing', label: 'Deck testing', icon: '🔬' },
    { id: 'rules', label: 'Rules', icon: '📘' },
  ], state.ptab, (id) => { state.ptab = id; refresh(); });
  const body = state.ptab === 'lessons' ? lessons(ctx) : state.ptab === 'trials' ? trialsTab(ctx) : state.ptab === 'testing' ? testingTab(ctx) : state.ptab === 'rules' ? rulesTab(ctx) : practiceMatch(ctx);
  return el('div.col', { style: { gap: '10px' } },
    el('div.row', el('button.btn.small.ghost', { onclick: () => { state.sub = 'home'; refresh(); } }, '← Custom Game'), el('h3', '🧪 Practice')),
    t.node, body);
}
function lessons({ go }) {
  const done = LESSONS.filter((L) => lessonDone(L.id)).length;
  return el('div.col', { style: { gap: '12px' } },
    el('div.row', el('p.small.muted.grow', { style: { margin: 0, minWidth: '260px' } }, 'Short scenarios against a practice partner, each about one part of the rules. Play them in any order, as often as you like. They grant no rewards and change nothing else.'),
      el('span.small', el('b', `${done} / ${LESSONS.length}`), ' completed'), el('div.bar', { style: { width: '140px' } }, el('i', { style: { width: (done / LESSONS.length) * 100 + '%' } }))),
    el('div.lesson-grid', LESSONS.map((L, i) => {
      const d = lessonDone(L.id);
      return el('div.lesson-card' + (d ? '.done' : ''), { 'data-lesson': L.id },
        el('div.lesson-top', el('span.lesson-icon', emoji(L.icon)), el('div.grow', el('div.tiny.muted', `Lesson ${i + 1} · about ${L.minutes} min`), el('b', L.title)), d ? el('span.pill.good.small', '✔ Done') : null),
        el('p.small', L.summary),
        el('div.row', el('button.btn.tiny.ghost', { onclick: () => go('rules', { section: L.topic }), 'data-tip': `Rules section ${L.topic}` }, '📘 Rules'), el('span.grow'),
          el('button.btn.small' + (d ? '' : '.gold'), { 'data-act': 'lesson-' + L.id, onclick: () => go('battle', { setup: lessonSetup(L.id) }) }, d ? '↺ Play again' : '▶ Start')));
    })));
}
// Deck testing (GDD 7.4): each tool opens the testing screen with the chosen deck.
const LAB_TEXT = {
  practice: 'Full matches against computer opponents, with Retry this turn.',
  hands: 'Exact opening-hand odds, chosen combinations and a draw simulator.',
  matchup: 'Set your deck beside another, then play, watch or simulate the matchup.',
  sim: 'The computer plays a matchup many times; results with their sample size and limits.',
  sandbox: 'Build any battlefield, including a disadvantaged one for recovery testing, save it, share it and play it.',
  ability: 'Isolate one card and try its effects on a small test board, against another card if you like.',
};
function testingTab({ state, go, refresh }) {
  const deck = store.getDeck(state.deckId) || store.activeDeck();
  return el('div.col', { style: { gap: '12px' } },
    el('p.small.muted', { style: { margin: 0 } }, 'Private tests for a deck. They may use cards you do not own, and never grant cards, rewards, progression, rating or Codex discoveries. The 🧪 Test button in Decks and the Deck Builder opens the same tools.'),
    el('div.panel', deckSelector({ selected: deck && deck.id, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Deck to test' })),
    el('div.lesson-grid', LAB_TABS.map((t) => el('div.lesson-card', { 'data-lab': t.id },
      el('div.lesson-top', el('span.lesson-icon', emoji(t.icon)), el('b.grow', t.label)),
      el('p.small', LAB_TEXT[t.id]),
      el('div.row', el('span.grow'), el('button.btn.small.gold', { 'data-act': 'lab-' + t.id, disabled: !deck, onclick: () => go('lab', { deckId: deck.id, tab: t.id }) }, 'Open')))))) ;
}
function rulesTab({ go }) {
  const q = el('input.field', { type: 'search', placeholder: 'Search the rules…', 'aria-label': 'Search the rules', style: { flex: '1 1 220px' }, onkeydown: (e) => { if (e.key === 'Enter') open(); } });
  const open = () => go('rules', q.value.trim() ? { q: q.value.trim() } : {});
  return el('div.col', { style: { gap: '12px' } },
    el('div.row', q, el('button.btn.small', { onclick: open }, 'Search'), el('span.grow'), el('button.btn.small.gold', { onclick: () => go('rules') }, '📘 Open the full rules')),
    el('div.panel', el('div.panel-title', 'Go to a section'), el('div.chipset', Object.values(CONTEXT).map((c) => el('button.chip', { onclick: () => go('rules', { section: c.n }) }, emoji(c.icon), ` ${c.n}. ${c.label}`)))),
    el('div.panel', el('div.panel-title', '✨ The essentials'), el('div.ref-quick', QUICK.map(([h, t]) => el('p.small', el('b', h + ': '), t)))),
    el('p.tiny.muted', 'During any match, the Reference utility (📘) holds the same rules, with links from the battlefield to the rule that governs it.'));
}

function practiceMatch({ state, go, refresh }) {
  state.diff = state.diff || 'Normal';
  state.oppDeck = state.oppDeck || 'random';
  state.format = state.format || '1v1';
  const deck = store.getDeck(state.deckId);
  const r = deck ? readiness(deck) : null;
  // Practice may use unowned cards (theorycrafting); construction rules still apply.
  const legal = r && r.legal.ok;
  return el('div.col', { style: { gap: '14px' } },
    el('div.panel', el('div.panel-title', 'Format'), formatPicker(state, { multi: false, onChange: refresh })),
    el('div.panel', el('div.panel-title', 'Difficulty'), el('div.format-row', { style: { gridTemplateColumns: 'repeat(5,1fr)' } }, Object.keys(PRACTICE_DIFFICULTY).map((d) => el('button.choice' + (state.diff === d ? '.on' : ''), { onclick: () => { state.diff = d; refresh(); } }, el('b', d), el('small', { Beginner: 'Gentle, makes clear mistakes', Easy: 'Plays simply', Normal: 'Solid fundamentals', Hard: 'Punishes errors', Expert: 'Plays near its best' }[d]))))),
    el('div.panel', el('div.panel-title', 'Opponent deck'), el('div.chipset', el('span.chip' + (state.oppDeck === 'random' ? '.on' : ''), { onclick: () => { state.oppDeck = 'random'; refresh(); } }, '🎲 Generated'), PRACTICE_DECKS.map((p) => el('span.chip' + (state.oppDeck === p.id ? '.on' : ''), { onclick: () => { state.oppDeck = p.id; refresh(); } }, `${p.cover} ${p.name}`)))),
    el('div.panel', deckSelector({ selected: state.deckId, onSelect: (d) => { state.deckId = d.id; refresh(); }, go, title: 'Your deck (unowned cards allowed in Practice)' })),
    el('div.row', el('span.small.muted', 'Practice grants no ownership, rewards, Codex discoveries or competitive progress.'), el('span.grow'),
      el('button.btn.gold.big', { 'data-act': 'practice', disabled: !legal, 'data-tip': !deck ? 'Select a deck' : !legal ? r.legal.errors.join('<br>') : null, onclick: () => {
        const setup = buildAiSetup({ mode: 'practice', format: state.format, deckId: deck.id, practice: { difficulty: state.diff, deckId: state.oppDeck === 'random' ? null : state.oppDeck } });
        setup.eligible = false;
        setup.practiceLabel = `${state.diff} · ${state.oppDeck === 'random' ? 'Generated deck' : PRACTICE_DECKS.find((p) => p.id === state.oppDeck).name}`;
        go('battle', { setup });
      } }, '▶ Start practice')));
}

function spectate({ state, go, refresh }) {
  state.format = state.format || '1v1';
  state.diff = state.diff || 'Normal';
  // Friends whose match can be watched (presence says so; the server checks again on joining),
  // and Custom Games in progress from Browse Games.
  const A = store.acct();
  const friends = net.connected() ? A.friends.filter((f) => { const p = social.presenceOf(f.code); return p.online && p.watch; }) : [];
  if (net.connected() && state.slive === undefined) {
    state.slive = null;
    net.request({ t: 'lobby.list' }, 'lobbies', 5000).then((m) => { state.slive = m.live || []; refresh(); }).catch(() => { state.slive = []; refresh(); });
  }
  const online = net.connected()
    ? el('div.panel', el('div.panel-title', 'Friends and Custom Games', el('span.grow'), el('button.btn.tiny.ghost', { onclick: () => { state.slive = undefined; refresh(); } }, '↻ Refresh')),
      friends.length ? el('div.col', { style: { gap: '8px' } }, friends.map((f) => el('div.slot', { 'data-friend-watch': f.code },
        el('div.grow', el('b', raw(f.name)), el('div.small.muted', social.statusLabel(social.presenceOf(f.code)))),
        el('button.btn.small', { 'data-act': 'watch', onclick: () => SPEC.watch({ code: f.code }).catch((e) => toast(e.message, 'bad', 4)) }, '👁 Watch')))) : el('p.small.muted', 'No friend is in a match you can watch right now.'),
      state.slive === null ? el('div.loading', el('div.ring')) : state.slive && state.slive.length ? el('div.col', { style: { gap: '8px', marginTop: '10px' } }, state.slive.map(liveRow)) : null,
      el('p.tiny.muted', 'Spectators see a match a few seconds behind the players, with every hand hidden, and chat only with other spectators. Live Competitive matches are never shown.'))
    : el('div.panel', el('p.small.muted', 'Watching friends and Custom Games needs a game server connection.'), el('button.btn.small', { onclick: () => go('settings', { group: 'social' }) }, 'Server settings'));
  return el('div.col', { style: { gap: '14px' } },
    el('div.row', el('button.btn.small.ghost', { onclick: () => { state.sub = 'home'; refresh(); } }, '← Custom Game'), el('h3', '👁️ Spectate')),
    online,
    el('h3', { style: { margin: '6px 0 0' } }, 'Computer players'),
    el('div.panel', el('div.panel-title', 'Format'), formatPicker(state, { multi: false, onChange: refresh })),
    el('div.panel', el('div.panel-title', 'Skill of the computer players'), el('div.chipset', Object.keys(PRACTICE_DIFFICULTY).map((d) => el('span.chip' + (state.diff === d ? '.on' : ''), { onclick: () => { state.diff = d; refresh(); } }, d)))),
    el('p.small.muted', 'Spectators never see hands or deck order, and watching does not count as Codex discovery. Control the pace with the speed buttons during the match.'),
    el('button.btn.gold.big', { 'data-act': 'spectate', onclick: () => go('battle', { setup: spectateSetup(state.format, PRACTICE_DIFFICULTY[state.diff]) }) }, '▶ Watch a match'));
}
export function spectateSetup(format, skill) {
  const seed = randomSeed();
  const rand = makeRng(seed);
  const used = new Set();
  const fm = C.FORMATS[format];
  const players = [];
  for (let i = 0; i < fm.players; i++) {
    const p = makeProfile(rand, used);
    const persona = PERSONALITY_NAMES[Math.floor(rand() * PERSONALITY_NAMES.length)];
    const sk = Math.min(1, Math.max(0, skill + (rand() - 0.5) * 0.1));
    players.push({ name: p.name, avatar: p.portrait, title: 'Computer-controlled', profile: p, ai: { skill: sk, persona, seed: Math.floor(rand() * 1e9) }, deck: deckToList(buildDeck(makeRng(Math.floor(rand() * 1e9)), { personality: persona, skill: sk })) });
  }
  return { mode: 'spectate', format, seed, players, mySlot: null, rules: { fixedSeats: true }, eligible: false, spectate: true };
}
