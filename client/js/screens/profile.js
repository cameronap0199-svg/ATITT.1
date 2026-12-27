// Player Profile (GDD 02): Overview, Customize, Statistics, History and Awards.
// Statistics report what the authoritative match summaries recorded; Customize only
// changes cosmetics; nothing here affects gameplay.
import { unfurl, liftToward, dur as motionDur } from '../motion.js';
import { el, emoji, fmt, pct, fmtDuration, tabs, timeAgo, toast, modal, promptBox, confirmBox, copyText, closeAllModals, fmtDate, fmtDateTime, raw } from '../ui.js';
import * as router from '../router.js';
import * as archive from '../archive.js';
import * as net from '../net.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as CP from '../../../shared/copies.js';
import { variantInfo } from '../../../shared/cardVariants.js';
import { allCards, getCard } from '../../../shared/cards/index.js';
import { cardEl, inspectCard } from '../cardView.js';
import { bannerCss, frameColor, portraitIcon, titleName } from '../art.js';
import { renderTopbar } from '../shell.js';
import { cosPreview, isEquipped, equipCosmetic, MAX_EMOTES } from '../catalogUi.js';
import { availText } from '../avail.js';
import * as L from '../../../shared/liveops.js';
import { sfx } from '../sfx.js';
import { visibleProfile } from '../../../shared/privacy.js';
import { seasonName } from '../ladder.js';
import { rankHistory } from './play.js';

const MODES = { quick: 'Quick Play', competitive: 'Competitive', tournament: 'Tournament', custom: 'Custom Game', practice: 'Practice', quest: 'Quest battle', experimental: 'Experiment' };
const PUBLIC = ['quick', 'competitive', 'tournament'];
const CAT_ICON = { Career: '🏅', Gameplay: '⚔️', Competitive: '🏆', Collection: '📚', Special: '✨', Mastery: '🌳' };
const MAX_SHOWCASE = 4, MAX_TRACKED = 3;
const ORD = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

export default {
  autoRefresh: true,
  render(ctx) {
    const { state, params, refresh } = ctx;
    state.tab = state.tab || params.tab || 'overview';
    if (params.kind && !state.kindApplied) { state.kindApplied = true; state.kind = params.kind; }
    // Cross-links into Statistics (2.3): a deck's or a card's statistics.
    if (params.sv && !state.svApplied) {
      state.svApplied = true; state.sv = params.sv;
      if (params.deck) state.deckSel = params.deck;
      if (params.card && getCard(params.card)) state.cf2 = { q: getCard(params.card).name, view: 'cards' };
    }
    const A = store.acct();
    const t = tabs([
      { id: 'overview', label: 'Overview', icon: '🪪' }, { id: 'customize', label: 'Customize', icon: '🎨' },
      { id: 'stats', label: 'Statistics', icon: '📊' }, { id: 'history', label: 'History', icon: '🗂️' },
      { id: 'awards', label: 'Awards', icon: '🏅', badge: Object.values(A.awards).filter((s) => s.tier > 0).length || null },
    ], state.tab, (id) => { state.tab = id; refresh(); });
    const body = { overview, customize, stats, history, awards }[state.tab] || overview;
    // E.05: the title with Customize at the upper right, then the banner behind the portrait and name.
    return el('div',
      el('div.screen-head', el('h1', 'Player Profile'), el('span.grow'),
        el('button.atlas-link.pp-customize', { 'data-act': 'profile-customize', onclick: () => { state.tab = 'customize'; refresh(); } }, 'Customize')),
      playerCard(A, ctx), t.node, el('div', { style: { marginTop: '12px' } }, body(ctx)));
  },
};

// ---------------------------------------------------------------------------
// Public profile preview (2.6): what someone else receives, for each kind of viewer, under the
// current privacy settings. The server applies the same rule (shared/privacy.js).
// ---------------------------------------------------------------------------
function publicPreview(ctx) {
  const A = store.acct();
  const so = store.settings().social;
  const privacy = { card: so.profileVisibility || 'public', stats: so.statsVisibility || 'public' };
  const mine = { name: A.name, avatar: A.equipped.portrait, title: A.equipped.title, banner: A.equipped.banner, frame: A.equipped.frame, card: store.publicCard() };
  const LEVEL = { public: 'Everyone', friends: 'Friends only', private: 'Only me' };
  let viewer = 'public';
  const body = el('div.col', { style: { gap: '10px' } });
  const draw = () => {
    const P = visibleProfile(mine, privacy, viewer);
    const featured = P.card && P.card.featured ? getCard(P.card.featured) : null;
    const showcase = P.card ? (P.card.showcase || []).map(PG.awardById).filter(Boolean) : [];
    const ratings = P.ratings ? Object.entries(P.ratings) : [];
    body.replaceChildren(
      el('div.chipset', { role: 'radiogroup', 'aria-label': 'Viewer' }, [['public', '🌐 Any player'], ['friend', '👥 A friend'], ['self', '🙂 You']].map(([v, l]) =>
        el('button.chip' + (viewer === v ? '.on' : ''), { role: 'radio', 'aria-checked': String(viewer === v), 'data-viewer': v, onclick: () => { viewer = v; draw(); } }, l))),
      el('div.profile-head', { 'data-preview-viewer': viewer, style: { background: bannerCss(P.banner), minHeight: 0 } },
        el('div.avatar.lg', { style: { borderColor: frameColor(P.frame), borderWidth: '4px' } }, portraitIcon(P.avatar)),
        el('div.col', { style: { gap: '4px', flex: 1 } },
          el('h2', { style: { margin: 0 } }, P.name),
          el('div.gold-text', titleName(P.title)),
          P.card ? el('div.chipset', { 'data-preview-card': '' },
            el('span.pill.small.gold', `Level ${fmt(P.card.level)}`),
            P.card.faction ? el('span.pill.small', `${(C.FACTION_INFO[P.card.faction] || {}).icon || ''} ${P.card.faction}`) : null,
            featured ? el('span.pill.small', `${featured.emoji} ${featured.name}`) : null) : el('div.small', { 'data-preview-card': 'hidden' }, '🔒 Player Card details hidden'),
          showcase.length ? el('div.small', showcase.map((a, i) => el('span', i ? ' · ' : '', '🏅 ', a.name))) : null,
          P.ratings ? el('div.small', { 'data-preview-ratings': '' }, ratings.length ? ratings.map(([f, r], i) => { const rk = PG.rankOf(r); return el('span', i ? ' · ' : '', `🏆 ${C.FORMATS[f] ? C.FORMATS[f].name : f}: ${rk.rank} ${rk.div}`.trim()); }) : 'Unranked')
            : el('div.small', { 'data-preview-ratings': 'hidden' }, '🔒 Ratings hidden'),
          P.career ? el('div.small', { 'data-preview-career': '' }, `${fmt(P.career.matches)} matches · ${fmt(P.career.wins)} victories · ${fmt(P.career.awards)} Awards`) : null)),
      el('p.small.muted', el('span', 'Player Card details:'), ' ', el('b', LEVEL[privacy.card]), ' · ', el('span', 'Ratings and career totals:'), ' ', el('b', LEVEL[privacy.stats]), ' · ',
        el('span', 'Your name, portrait, title, banner and frame are always visible to players you meet. Your match history and collection stay private; a deck is shared only when you publish it.')));
  };
  draw();
  modal({ title: '👁 Your public profile', body, cls: 'wide', actions: [
    { label: 'Privacy settings', value: 'settings', cls: 'ghost' },
    { label: 'Close', value: null, cls: 'gold' },
  ] }).then((v) => { if (v === 'settings') ctx.go('settings', { group: 'social' }); });
}

// ---------------------------------------------------------------------------
// The banner unfurls behind the portrait the first time it is shown, and again whenever a new
// banner is equipped.
let shownBanner;
function bannerNode(id) {
  const n = el('div.pp-banner', { 'data-banner': id || '', style: { background: bannerCss(id) } });
  if (shownBanner !== (id || '')) { shownBanner = id || ''; requestAnimationFrame(() => { if (n.isConnected) unfurl(n); }); }
  return n;
}
// Award emblems lift from their display and turn toward the pointer.
function liftable(node) {
  node.addEventListener('pointerenter', (e) => liftToward(node, { x: e.clientX, y: e.clientY }));
  node.addEventListener('pointerleave', () => { if (node.animate && motionDur(200)) node.animate([{ transform: getComputedStyle(node).transform }, { transform: 'none' }], { duration: motionDur(260), easing: 'ease-out' }); node.getAnimations().forEach((a) => { if (a.effect && a.effect.getKeyframes().some((k) => String(k.transform || '').includes('rotateY'))) a.cancel(); }); });
  node.addEventListener('focus', () => liftToward(node));
  return node;
}

// Player Card (2.1): banner, framed icon, name, title, level emblem and rank
// ---------------------------------------------------------------------------
function emblem(level) {
  const stamp = PG.playerStamp(level);
  const col = stamp >= 100 ? '#c86bff' : stamp >= 75 ? '#6fe3ff' : stamp >= 50 ? '#f6d98b' : stamp >= 25 ? '#b8c4cc' : '#c98d5a';
  return el('span', { style: { display: 'inline-grid', placeItems: 'center', minWidth: '34px', height: '34px', padding: '0 6px', borderRadius: '10px', background: `radial-gradient(circle at 40% 30%, ${col}, rgba(0,0,0,.6))`, fontWeight: 800, fontSize: '14px', boxShadow: '0 2px 8px rgba(0,0,0,.5)' }, 'data-tip': `Player level ${level}${stamp ? ` · ${stamp}-level emblem` : ''}` }, String(level));
}
function playerCard(A, ctx, preview = null) {
  const eq = { ...A.equipped, ...(preview || {}) };
  const L = PG.playerLevel(A.xp);
  const f = A.lastFormat || '1v1';
  const R = A.rating[f];
  const rk = R && R.games ? PG.rankOf(R.r) : null;
  const own = !preview;
  const region = (A.affiliation && A.affiliation.region) || 'Knotwood Forest';
  return el('div.profile-head.pp-hero' + (own ? '' : '.pp-preview'), { 'data-profile-hero': '' },
    bannerNode(eq.banner),
    el('div.avatar.lg.pp-portrait', { style: { borderColor: frameColor(eq.frame) } }, portraitIcon(eq.portrait)),
    el('div.pp-id',
      el('div.pp-name-row', el('h2.pp-name', A.name),
        own ? el('button.btn.tiny.ghost', { 'aria-label': 'Change name', onclick: async () => { const n = await promptBox('Choose a display name (2–20 characters).', { title: 'Change name', value: A.name, max: 20 }); if (n == null) return; if (store.rename(n)) { renderTopbar(); toast('Name changed'); ctx.refresh(); } else toast('Names need 2–20 characters', 'bad'); } }, '✎') : null),
      el('div.pp-line', el('span', `Level ${L.level}`), el('span.pp-slash', '/'), el('span', region)),
      el('div.pp-title', titleName(eq.title)),
      el('div.pp-xp', emblem(L.level), el('div.bar', el('i', { style: { width: Math.round((L.into / L.need) * 100) + '%' } })), el('span', `${fmt(L.into)} / ${fmt(L.need)} XP`)),
      el('div.pp-meta', `Member since ${fmtDate(A.created)}`, ' · ', `Friend code ${A.friendCode}`,
        own ? el('button.atlas-link', { 'data-act': 'public-preview', 'data-tip': 'See your profile as other players see it under your privacy settings', onclick: () => publicPreview(ctx) }, 'Preview public profile') : null)),
    el('div.pp-rank',
      el('div.pp-rank-name', rk ? `${rk.rank} ${rk.div}`.trim() : 'Unranked'),
      el('div.pp-rank-sub', `${C.FORMATS[f].name} · rating ${fmt(R ? R.r : 1000)}`)));
}

// ---------------------------------------------------------------------------
// shared stats helpers
// ---------------------------------------------------------------------------
function outcomeOf(h) {
  if (h.noContest) return { k: 'nc', label: 'No contest', short: 'NC', cls: 'res-draw' };
  if (h.draw) return { k: 'd', label: 'Drawn', short: 'D', cls: 'res-draw' };
  if (h.format === 'ffa4' && h.placement) return { k: h.placement === 1 ? 'w' : 'l', label: `${ORD(h.placement)} place`, short: ORD(h.placement), cls: h.placement === 1 ? 'res-win' : 'res-loss' };
  return h.won ? { k: 'w', label: 'Victory', short: 'W', cls: 'res-win' } : { k: 'l', label: h.surrendered ? 'Defeat (surrendered)' : 'Defeat', short: 'L', cls: 'res-loss' };
}
function filtered(A, f) {
  const now = Date.now(), cur = PG.seasonKey(now);
  const since = f.period === '7' ? now - 7 * 864e5 : f.period === '30' ? now - 30 * 864e5 : 0;
  const season = f.period === 'season' ? cur : String(f.period || '').startsWith('S:') ? f.period.slice(2) : null;
  const opp = (h) => (f.opp === 'human' ? (h.opponents || []).length > 0 && h.opponents.every((o) => !o.ai) : f.opp === 'ai' ? (h.opponents || []).some((o) => o.ai) : true);
  return A.history.filter((h) => (f.mode === 'public' ? PUBLIC.includes(h.mode) : h.mode === f.mode) && (f.format === 'all' || h.format === f.format) && h.at >= since && (!season || PG.seasonKey(h.at) === season) && opp(h));
}
function totals(list) {
  let wins = 0, losses = 0, draws = 0, time = 0, streak = 0, best = 0, cur = 0, surrenders = 0;
  for (const h of [...list].reverse()) {
    const o = outcomeOf(h);
    time += h.duration || 0;
    if (h.surrendered) surrenders++;
    if (o.k === 'w') { wins++; cur++; best = Math.max(best, cur); } else if (o.k === 'd' || o.k === 'nc') { draws++; } else { losses++; cur = 0; }
  }
  streak = cur;
  return { matches: list.length, wins, losses, draws, time, best, streak, surrenders };
}
const tileStat = (v, label, onclick, tip) => el('div.stat-tile', { onclick, 'data-tip': tip || null, style: { cursor: onclick ? 'pointer' : 'default' } }, el('b', v), el('span', label));
// Win rate over decided matches (2.3): draws and no contests are left out, and the
// denominator is shown with it.
const decided = (t) => t.wins + t.losses;
const wrTip = (t) => `Victories ÷ decided matches (${t.wins} of ${decided(t)}); draws and no contests are not counted`;
const wr = (w, n) => (n ? pct(w / n) : '—');
// A match opens its Match Report (GDD 2.4): results, decks and cards, timeline and replay.
function openMatch(h) { router.go('report', { id: h.id, at: h.at }); }
// Bookmarks keep a match's history entry, report and replay beyond the usual limits.
function bookmark(h) {
  const on = !h.saved;
  store.mutate((a) => { for (const x of a.history) if (x.id === h.id) x.saved = on; });
  archive.bookmark(h.id, on);
  if (h.replay === 'server' && net.connected()) net.send({ t: 'replay.keep', matchId: h.id, keep: on });
}

// ---------------------------------------------------------------------------
// Overview (2.1)
// ---------------------------------------------------------------------------
function overview(ctx) {
  const { state, refresh, go } = ctx;
  const A = store.acct();
  const pub = A.history.filter((h) => PUBLIC.includes(h.mode));
  const byMode = PUBLIC.map((m) => A.stats.byMode[m]).filter(Boolean);
  const matches = byMode.reduce((n, b) => n + b.matches, 0), wins = byMode.reduce((n, b) => n + b.wins, 0), losses = byMode.reduce((n, b) => n + b.losses, 0);
  const f = A.lastFormat || '1v1';
  const rk = A.rating[f] && A.rating[f].games ? PG.rankOf(A.rating[f].r) : null;
  const aff = A.affiliation;
  const featured = aff.identity && getCard(aff.identity);
  const showcase = (A.equipped.showcase || []).map(PG.awardById).filter(Boolean);
  const toStats = () => { state.tab = 'stats'; refresh(); };
  const meter = PG.awardMeter(A);
  const recent = Object.entries(A.awards).filter(([, st]) => st.tier > 0).map(([id, st]) => ({ a: PG.awardById(id), st, at: Math.max(0, ...(st.at || []).filter(Number.isFinite)) }))
    .filter((x) => x.a).sort((x, y) => y.at - x.at).slice(0, 6);
  return el('div.col',
    el('div.pp-over', { 'data-profile-overview': '' },
      el('div.pp-feature',
        el('div.pp-label', 'Featured Identity'),
        featured ? el('button.pp-feature-name', { 'data-act': 'featured-open', onclick: () => inspectCard(featured.id, { mode: 'codex' }) }, featured.name) : el('div.pp-feature-none', 'None yet'),
        el('div.pp-feature-sub', featured ? `${featured.faction} · ${featured.cls}` : 'Feature an Identity you own. It is personal preference, not a deck restriction.'),
        el('button.atlas-link.mint', { onclick: () => pickIdentity(ctx) }, featured ? 'Change' : 'Choose an Identity')),
      el('div.pp-awards',
        el('div.pp-label', 'Recent awards'),
        recent.length ? el('div.pp-diamonds', recent.map(({ a, st }, i) => liftable(el('button.pp-diamond.t' + Math.min(4, st.tier), { 'data-recent-award': a.id, 'aria-label': a.name, 'data-tip': `<b>${a.name}</b>${PG.awardTierName(a, st.tier) ? ' ' + PG.awardTierName(a, st.tier) : ''}<br>${timeAgo(Math.max(0, ...(st.at || [])))}`, onclick: () => { state.tab = 'awards'; refresh(); } }, el('i'), el('span', a.name)))))
          : el('div.pp-feature-sub', 'Awards you earn appear here.'))),
    el('div.row', el('h3', { style: { margin: 0 } }, 'Career snapshot'), el('span.tiny.muted', 'Quick Play and Competitive · lifetime')),
    el('div.stat-grid', tileStat(fmt(matches), 'Matches played', toStats), tileStat(fmt(wins), 'Victories', toStats), tileStat(wr(wins, wins + losses), 'Win rate', toStats, wrTip({ wins, losses })), tileStat(rk ? `${rk.rank} ${rk.div}`.trim() : '—', `Rank · ${C.FORMATS[f].name}`, () => { state.tab = 'stats'; state.sv = 'competitive'; refresh(); })),
    pub.length ? el('div.row.small', el('span.muted', 'Latest results'), pub.slice(0, 10).map((h) => { const o = outcomeOf(h); return el('span.pill', { style: { cursor: 'pointer' }, onclick: () => openMatch(h), 'data-tip': `${o.label} · ${MODES[h.mode]} · ${timeAgo(h.at)}` }, el('b.' + o.cls, o.short)); })) : el('p.small.muted', 'Play Quick Play or Competitive to build your career record. Custom Games and Practice are recorded separately.'),
    el('div.two-col',
      el('div.panel', el('div.panel-title', '🛡 Faction'),
        aff.faction ? el('div.col', { style: { gap: '4px' } }, el('div', { style: { fontSize: '28px' } }, C.FACTION_INFO[aff.faction].icon), el('b', aff.faction), el('span.tiny.muted', C.FACTION_INFO[aff.faction].blurb), el('button.btn.tiny.ghost', { onclick: () => go('codex', { tab: 'cards' }) }, 'Browse in Codex'))
          : el('p.small.muted', 'Pick a faction you feel at home with. Decks may still mix every faction.'),
        el('div.chipset', { style: { marginTop: '6px' } }, C.FACTIONS.map((x) => el('button.chip' + (aff.faction === x ? '.on' : ''), { 'data-tip': x, onclick: () => { store.mutate((a) => { a.affiliation.faction = a.affiliation.faction === x ? null : x; }); } }, C.FACTION_INFO[x].icon)))),
      el('div.panel', el('div.panel-title', '🗺 Region'), el('div', { style: { fontSize: '28px' } }, '🌳'), el('b', aff.region || 'Knotwood Forest'), el('p.tiny.muted', 'The first of the planned regions. More regions are ideas in development, not confirmed content.'))),
    el('div.panel', el('div.panel-title', '🏅 Award showcase', el('span.grow'), el('button.btn.tiny', { onclick: () => { state.tab = 'awards'; state.af = { ...(state.af || {}), show: 'earned' }; refresh(); } }, 'Manage')),
      showcase.length ? el('div.award-grid', { 'data-showcase': '' }, showcase.map((a, i) => showcaseSlot(a, i, showcase.length, awardTile(a, A, ctx, meter, true), refresh))) : el('p.small.muted', `Choose up to ${MAX_SHOWCASE} earned Awards to show here (Awards tab → Showcase).`),
      showcase.length > 1 ? el('p.tiny.muted', 'Drag an Award, or use its arrows, to change the order other players see.') : null),
    A.tracked.length ? el('div.panel', el('div.panel-title', '🎯 Tracked Awards'), el('div.award-grid', A.tracked.map(PG.awardById).filter(Boolean).map((a) => awardTile(a, A, ctx, meter)))) : null,
    el('div.row', el('button.btn.ghost', { onclick: () => go('friends') }, 'Friends'),
      el('button.btn.ghost', { onclick: async () => { await copyText(A.friendCode); toast('Friend code copied'); } }, `Copy friend code ${A.friendCode}`)));
}
async function pickIdentity(ctx) {
  const A = store.acct();
  const ids = allCards().filter((c) => c.type === 'Identity' && PG.owned(A, c.id) > 0).sort((a, b) => a.name.localeCompare(b.name));
  if (!ids.length) { toast('Own an Identity first — open packs or claim your starter deck.'); return; }
  let pick = null;
  const grid = el('div.res-disc', { style: { maxHeight: '56vh', overflow: 'auto' } }, ids.map((c) => cardEl(c, { size: 'mini', onClick: () => { pick = c.id; for (const n of grid.querySelectorAll('.card')) n.classList.toggle('selected', n.dataset.id === pick); } })));
  const v = await modal({ title: 'Featured Identity', cls: 'wide', body: el('div', el('p.small.muted', 'Only Identities you own can be featured.'), grid), actions: [{ label: 'Clear', value: 'clear', cls: 'ghost' }, { label: 'Feature', value: 'ok', cls: 'gold' }] });
  if (v === 'clear') store.mutate((a) => { a.affiliation.identity = null; });
  else if (v === 'ok' && pick) store.mutate((a) => { a.affiliation.identity = pick; });
}

// ---------------------------------------------------------------------------
// Customize (2.2): category nav, inventory grid, live preview and Equip
// ---------------------------------------------------------------------------
const CUST_KINDS = ['portrait', 'banner', 'frame', 'title', 'cardBack', 'board', 'menuBg', 'decor', 'emote', 'finale', 'announcer'];
function requirement(u, A) {
  const s = u.source;
  if (s.type === 'default') return 'Available from the start';
  if (s.type === 'level') return `Reach player level ${s.level} (you are level ${PG.playerLevel(A.xp).level})`;
  if (s.type === 'shop') {
    // Sold in the Shop: its price, and when it is not on sale now, when it returns (GDD 8.8).
    const price = `Shop: ${Object.entries(s.price).map(([k, v]) => `${PG.CURRENCY[k].icon} ${fmt(v)}`).join(' + ')}`;
    const av = L.availability(`cos:${u.id}`);
    return av.state === 'permanent' ? price : `${price}. ${availText(`cos:${u.id}`, Date.now(), av)}`;
  }
  if (s.type === 'award') { const a = PG.awardById(s.award); if (!a) return 'Award reward'; if (a.hidden && !(A.awards[a.id] && A.awards[a.id].tier)) return 'Earn a Secret Award'; const tn = PG.awardTierName(a, s.tier || 1); return `Award: ${a.name}${tn ? ' ' + tn : ''} — ${PG.awardDesc(a, (s.tier || 1) - 1)}`; }
  if (s.type === 'quest') return 'A quest reward, delivered by Mailbox';
  if (s.type === 'season') return `Competitive season reward: reach ${s.tier} at a season's peak, after five placement matches`;
  if (s.type === 'cardLevel') { const L = CP.bestLevel(A, s.card); return `Reach Level ${s.level} with ${(getCard(s.card) || {}).name} (now Level ${L})`; }
  if (s.type === 'collection') { const g = PG.collectionGoal(A, s); return `${g.text} (${Math.min(g.have, g.need)} of ${g.need})`; }
  return s.type;
}
const equip = equipCosmetic;
function customize(ctx) {
  const { state, refresh, go } = ctx;
  const A = store.acct();
  A.cosmeticFavs = A.cosmeticFavs || [];
  state.kind = CUST_KINDS.includes(state.kind) ? state.kind : 'portrait';
  state.cf = state.cf || 'all';
  const all = PG.shownUnlockables(A).filter((u) => u.kind === state.kind);
  let list = all;
  if (state.cf === 'owned') list = list.filter((u) => A.unlocks.includes(u.id));
  if (state.cf === 'locked') list = list.filter((u) => !A.unlocks.includes(u.id));
  if (state.cf === 'fav') list = list.filter((u) => A.cosmeticFavs.includes(u.id));
  const sel = PG.unlockable(state.sel) && PG.unlockable(state.sel).kind === state.kind ? PG.unlockable(state.sel) : all.find((u) => isEquipped(A, u)) || all[0];
  const owned = A.unlocks.includes(sel.id);
  const fav = A.cosmeticFavs.includes(sel.id);
  const previewEq = ['portrait', 'banner', 'frame', 'title'].includes(sel.kind) ? { [sel.kind]: sel.id } : null;
  const aw = sel.source.type === 'award' ? PG.awardById(sel.source.award) : null;
  const nav = el('div.set-nav', CUST_KINDS.map((k) => { const n = PG.shownUnlockables(A).filter((u) => u.kind === k); return el('button' + (k === state.kind ? '.on' : ''), { 'data-kind': k, onclick: () => { state.kind = k; state.sel = null; refresh(); } }, `${PG.UNLOCK_KINDS[k]} `, el('span.tiny.muted', `${n.filter((u) => A.unlocks.includes(u.id)).length}/${n.length}`)); }),
    el('p.tiny.muted', { style: { marginTop: '10px' } }, 'Card sleeves are not a category, rarity borders never change, and music lives in the Radio.'));
  const grid = el('div.col',
    el('div.chipset', [['all', 'All'], ['owned', 'Owned'], ['locked', 'Locked'], ['fav', '★ Favorites']].map(([v, l]) => el('button.chip' + (state.cf === v ? '.on' : ''), { onclick: () => { state.cf = v; refresh(); } }, l))),
    list.length ? el('div.cos-grid', list.map((u) => {
      const own = A.unlocks.includes(u.id);
      return el('div.cos-tile' + (u.id === sel.id ? '.on' : '') + (own ? '' : '.locked'), { role: 'button', tabindex: 0, style: { position: 'relative', cursor: 'pointer' }, onclick: () => { state.sel = u.id; sfx('tap'); refresh(); }, ondblclick: () => { if (own && !isEquipped(A, u)) equip(u); } },
        cosPreview(u, A), !own ? el('span.lock', '🔒') : null, A.cosmeticFavs.includes(u.id) ? el('span.lock', { style: { left: '8px', right: 'auto' } }, '★') : null,
        el('b.small', u.name), isEquipped(A, u) ? el('span.pill.good.small', 'Equipped') : el('span.tiny.muted', own ? 'Owned' : u.source.type !== 'shop' ? 'Locked' : L.onSale(`cos:${u.id}`) ? 'In the Shop' : 'Not on sale now'));
    })) : el('div.empty', 'Nothing here yet.'));
  const pane = el('div.panel', { style: { position: 'sticky', top: '8px' } },
    el('div.panel-title', 'Preview'),
    previewEq ? el('div', { style: { transform: 'scale(.82)', transformOrigin: 'top left', width: '122%', marginBottom: '-30px' } }, playerCard(A, ctx, previewEq)) : cosPreview(sel, A, true),
    el('h3', { style: { margin: '6px 0 2px' } }, sel.name, sel.animated ? el('span.pill.tear.small', { style: { marginLeft: '6px' } }, 'Animated') : null),
    el('div.tiny.muted', PG.UNLOCK_KINDS[sel.kind]),
    el('p.small', requirement(sel, A)),
    sel.kind === 'emote' ? el('p.tiny.muted', `Equipped emotes: ${(A.equipped.emotes || []).length}/${MAX_EMOTES}. Emotes are available in Quick Play and friendly matches.`) : null,
    sel.kind === 'cardBack' || sel.kind === 'board' ? el('p.tiny.muted', sel.kind === 'cardBack' ? 'Opponents see your card back on face-down cards.' : 'Board themes are client-side: lane geometry and targeting never change.') : null,
    sel.kind === 'finale' ? el('p.tiny.muted', 'Plays over the results when a match ends, whether you win or lose. Settings → Accessibility → Reduce cosmetic effects turns it off.') : null,
    el('div.row',
      owned ? (isEquipped(A, sel) ? (sel.kind === 'emote' ? el('button.btn', { onclick: () => { equip(sel); refresh(); } }, 'Unequip') : el('span.pill.good', '✓ Equipped')) : el('button.btn.gold', { onclick: () => { equip(sel); toast(`Equipped ${sel.name}`); refresh(); } }, 'Equip'))
        : sel.source.type === 'shop' ? el('button.btn.gold', { 'data-view-shop': sel.id, onclick: () => go('shop', { tab: 'cosmetics', item: sel.id }) }, '🛒 View in Shop')
          : aw ? el('button.btn', { onclick: () => { state.tab = 'awards'; state.af = { cat: aw.cat, show: 'all', q: '' }; refresh(); } }, 'View Award') : null,
      el('button.btn.ghost', { onclick: () => { store.mutate((a) => { a.cosmeticFavs = a.cosmeticFavs || []; const i = a.cosmeticFavs.indexOf(sel.id); if (i >= 0) a.cosmeticFavs.splice(i, 1); else a.cosmeticFavs.push(sel.id); }); } }, fav ? '★ Favorite' : '☆ Favorite')));
  return el('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(150px, 190px) minmax(0, 1fr) minmax(260px, 330px)', gap: '14px', alignItems: 'start' }, class: 'cust-layout' }, nav, grid, pane);
}

// ---------------------------------------------------------------------------
// Statistics (2.3): Summary, Competitive, Gameplay, Decks, Cards
// ---------------------------------------------------------------------------
function stats(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const f = state.sf = { mode: 'public', format: 'all', period: 'all', opp: 'all', ...(state.sf || {}) };
  state.sv = state.sv || 'summary';
  const sel = (label, key, opts) => el('select.field', { 'aria-label': label, 'data-filter': key, onchange: (e) => { f[key] = e.target.value; refresh(); } }, opts.map(([v, l]) => el('option', { value: v, selected: f[key] === v }, l)));
  const cur = PG.seasonKey();
  const past = seasonsIn(A).filter((k) => k !== cur);
  const filters = el('div.filters',
    sel('Mode', 'mode', [['public', 'Quick Play, Competitive and tournaments'], ['quick', 'Quick Play'], ['competitive', 'Competitive'], ['tournament', 'Tournaments'], ['custom', 'Custom Games'], ['practice', 'Practice'], ['quest', 'Quest battles'], ['experimental', 'Experiments']]),
    sel('Format', 'format', [['all', 'All formats'], ...C.FORMAT_IDS.map((x) => [x, C.FORMATS[x].name])]),
    sel('Period', 'period', [['all', 'Lifetime'], ['season', `This season (${seasonName(cur)})`], ...past.map((k) => ['S:' + k, seasonName(k)]), ['30', 'Last 30 days'], ['7', 'Last 7 days']]),
    sel('Opponents', 'opp', [['all', 'All opponents'], ['human', 'Human opponents only'], ['ai', 'With computer-controlled opponents']]));
  const sub = tabs([{ id: 'summary', label: 'Summary' }, { id: 'competitive', label: 'Competitive' }, { id: 'gameplay', label: 'Gameplay' }, { id: 'decks', label: 'Decks' }, { id: 'cards', label: 'Cards' }], state.sv, (id) => { state.sv = id; refresh(); }, 'small');
  const list = filtered(A, f);
  const body = { summary: statSummary, competitive: statCompetitive, gameplay: statGameplay, decks: statDecks, cards: statCards }[state.sv](ctx, A, list, f);
  return el('div.col', el('div.row', sub.node, el('span.grow'), ['summary', 'gameplay'].includes(state.sv) ? filters : null), body);
}
// The seasons this account has recorded matches in, newest first.
function seasonsIn(A) { return [...new Set(A.history.map((h) => PG.seasonKey(h.at)))].sort().reverse(); }
// Sample sizes (2.3): fewer than this many matches is shown as limited data.
const LIMITED = 10;
const sample = (n) => (n === 0 ? el('span.pill.tiny', { 'data-tip': 'No eligible matches yet' }, 'No data') : n < LIMITED ? el('span.pill.tiny.warn', { 'data-tip': `Only ${n} ${n === 1 ? 'match' : 'matches'}: too few to say much` }, 'Limited data') : null);
const wrCell = (w, n, d = 0) => el('td', { 'data-tip': `${w} of ${n - d} decided ${n - d === 1 ? 'match' : 'matches'}` }, wr(w, n - d), ' ', el('span.tiny.muted', `(${n})`), ' ', sample(n));
function personalRecords(A) {
  const R = A.records || {};
  const kinds = [...PG.RECORD_KINDS, ['streak', 'Longest win streak']];
  const shown = kinds.filter(([k]) => R[k]);
  return el('div.panel', { 'data-records': '' }, el('div.panel-title', '🏆 Personal records', el('span.grow'), el('span.tiny.muted', 'Lifetime · public matches')),
    shown.length ? el('table.list-table', shown.map(([k, label]) => {
      const r = R[k];
      const h = A.history.find((x) => x.id === r.id);
      return el('tr', { style: { cursor: h ? 'pointer' : 'default' }, onclick: h ? () => openMatch(h) : null, 'data-tip': h ? 'Open the Match Report' : 'The report of this match is no longer kept' },
        el('td', label), el('td', el('b', k === 'duration' ? fmtDuration(r.v) : fmt(r.v))),
        el('td.small.muted', `${fmtDate(r.at)} · ${C.FORMATS[r.format] ? C.FORMATS[r.format].name : r.format} · ${r.deckName || ''}`));
    })) : el('p.small.muted', 'Your bests from Quick Play, Competitive and tournament matches appear here, with the match each came from.'),
    el('p.tiny.muted', 'Personal bests are records, not Awards.'));
}
function statSummary(ctx, A, list, f) {
  // Lifetime, all-format totals come from the authoritative per-mode ledger; filtered views from match records.
  let T = totals(list);
  if (f.period === 'all' && f.format === 'all' && f.opp === 'all') {
    const ms = f.mode === 'public' ? PUBLIC : [f.mode];
    const b = ms.map((m) => A.stats.byMode[m]).filter(Boolean);
    if (b.length) T = { ...T, matches: b.reduce((n, x) => n + x.matches, 0), wins: b.reduce((n, x) => n + x.wins, 0), losses: b.reduce((n, x) => n + x.losses, 0), draws: b.reduce((n, x) => n + x.draws + (x.noContest || 0), 0), time: b.reduce((n, x) => n + x.time, 0), best: Math.max(...b.map((x) => x.best)), surrenders: b.reduce((n, x) => n + (x.surrenders || 0), 0) };
  }
  const longest = [...list].sort((a, b) => (b.duration || 0) - (a.duration || 0))[0];
  const deckCount = {};
  for (const h of list) deckCount[h.deckName] = (deckCount[h.deckName] || 0) + 1;
  const topDeck = Object.entries(deckCount).sort((a, b) => b[1] - a[1])[0];
  const idUse = {}, facUse = {};
  for (const h of list) for (const id of new Set(h.deckList || [])) { const c = getCard(id); if (c && c.type === 'Identity') { idUse[id] = (idUse[id] || 0) + 1; facUse[c.faction] = (facUse[c.faction] || 0) + 1; } }
  const topId = Object.entries(idUse).sort((a, b) => b[1] - a[1])[0];
  const topFac = Object.entries(facUse).sort((a, b) => b[1] - a[1])[0];
  const perFormat = C.FORMAT_IDS.map((fm) => ({ fm, t: totals(list.filter((h) => h.format === fm)) })).filter((x) => x.t.matches);
  const ffa = list.filter((h) => h.format === 'ffa4' && h.placement);
  const scope = `${f.mode === 'public' ? 'Quick Play, Competitive and tournaments' : MODES[f.mode]} · ${f.format === 'all' ? 'all formats' : C.FORMATS[f.format].name} · ${f.opp === 'human' ? 'human opponents only · ' : f.opp === 'ai' ? 'with computer-controlled opponents · ' : ''}${periodLabel(f.period)}`;
  return el('div.col',
    el('div.tiny.muted', { 'data-scope': '' }, scope),
    el('div.stat-grid', tileStat(fmt(T.matches), 'Matches'), tileStat(fmt(T.wins), 'Victories'), tileStat(fmt(T.losses), 'Defeats', null, T.surrenders ? `Including ${T.surrenders} surrendered` : null), tileStat(wr(T.wins, decided(T)), 'Win rate', null, wrTip(T)), tileStat(fmt(T.surrenders || 0), 'Surrenders', null, 'Tracked apart from other defeats'), tileStat(fmtDuration(T.time), 'Match time'), tileStat(fmt(T.best), 'Best win streak')),
    list.length ? el('div.row.small', el('span.muted', 'Latest ten'), list.slice(0, 10).map((h) => { const o = outcomeOf(h); return el('span.pill', { style: { cursor: 'pointer' }, onclick: () => openMatch(h), 'data-tip': `${o.label} · ${timeAgo(h.at)}` }, el('b.' + o.cls, o.short)); }), el('span.grow'), el('span.tiny.muted', `Current streak: ${T.streak}`)) : el('p.small.muted', 'No matches recorded for these filters yet.'),
    el('div.three-col',
      el('div.panel', el('div.panel-title', 'Highlights'),
        el('div.small', '⭐ Most played Identity: ', topId ? el('a', { href: '#', onclick: (e) => { e.preventDefault(); inspectCard(topId[0], { mode: 'codex' }); } }, `${getCard(topId[0]).name} (${topId[1]})`) : '—'),
        el('div.small', '🛡 Most played faction: ', topFac ? `${C.FACTION_INFO[topFac[0]].icon} ${topFac[0]} (${topFac[1]})` : '—'),
        el('div.small', '🗂 Most played deck: ', topDeck ? `${topDeck[0]} (${topDeck[1]})` : '—'),
        el('div.small', '⏱ Longest match: ', longest ? el('a', { href: '#', onclick: (e) => { e.preventDefault(); openMatch(longest); } }, `${fmtDuration(longest.duration || 0)} · ${longest.rounds} rounds`) : '—'),
        el('div.small', '⌛ Average match: ', T.matches ? fmtDuration(Math.round(T.time / T.matches)) : '—')),
      el('div.panel', el('div.panel-title', 'By format'), perFormat.length ? el('table.list-table', el('tr', el('th', 'Format'), el('th', 'Matches'), el('th', 'W–L–D'), el('th', 'Win rate')), perFormat.map(({ fm, t }) => el('tr', el('td', C.FORMATS[fm].name), el('td', fmt(t.matches)), el('td', `${t.wins}–${t.losses}–${t.draws}`), el('td', { 'data-tip': wrTip(t) }, wr(t.wins, decided(t)))))) : el('p.small.muted', 'No matches yet.'),
        el('p.tiny.muted', 'Team results follow the authoritative team outcome; formats are never combined without a label.')),
      el('div.panel', el('div.panel-title', 'Free-for-All placements'), ffa.length ? [1, 2, 3, 4].map((pl) => { const n = ffa.filter((h) => h.placement === pl).length; return el('div', el('div.row.small', el('span', ORD(pl)), el('span.grow'), `${n}`), el('div.bar', { role: 'img', 'aria-label': `${ORD(pl)}: ${n} of ${ffa.length}` }, el('i', { style: { width: (n / ffa.length) * 100 + '%' } }))); }) : el('p.small.muted', 'No Free-for-All matches in this view.'))),
    personalRecords(A),
    f.mode !== 'public' && !PUBLIC.includes(f.mode) ? el('p.tiny.muted', 'Custom Game, Practice, quest battle and experiment records are kept separately and never inflate public career totals.') : null);
}
function periodLabel(p) {
  if (p === 'all') return 'lifetime';
  if (p === 'season') return seasonName(PG.seasonKey());
  if (String(p).startsWith('S:')) return seasonName(p.slice(2));
  return p === '7' ? 'last 7 days' : 'last 30 days';
}
function statCompetitive(ctx, A) {
  const { state, refresh } = ctx;
  const comp = A.history.filter((h) => h.mode === 'competitive');
  state.cfmt = C.FORMAT_IDS.includes(state.cfmt) ? state.cfmt : A.lastFormat || '1v1';
  return el('div.col',
    el('div.three-col', C.FORMAT_IDS.map((fm) => {
      const R = A.rating[fm];
      const rk = PG.rankOf(R.r), pk = PG.rankOf(R.peak);
      const t = totals(comp.filter((h) => h.format === fm));
      return el('div.panel' + (fm === state.cfmt ? '.on' : ''), { style: { cursor: 'pointer' }, onclick: () => { state.cfmt = fm; refresh(); }, 'data-comp-format': fm }, el('div.panel-title', C.FORMATS[fm].name, el('span.grow'), R.games ? el('span.pill.gold', `${rk.rank} ${rk.div}`.trim()) : el('span.pill', 'Unranked')),
        el('div.stat-grid', tileStat(fmt(R.r), 'Rating'), tileStat(fmt(R.seasonPeak ?? R.r), 'Season peak'), tileStat(fmt(R.peak), `Career peak · ${pk.rank} ${pk.div}`.trim()), tileStat(fmt(R.games), 'Ranked matches'), tileStat(fmt(t.wins), 'Victories'), tileStat(fmt(t.losses), 'Defeats'), tileStat(wr(t.wins, decided(t)), 'Win rate', null, wrTip(t)), tileStat(`${t.streak} / ${t.best}`, 'Current / best streak')),
        el('div.tiny.muted', `${seasonName(R.season || PG.seasonKey())}. Placement uses a provisional rating model.`));
    })),
    rankHistory(ctx, state.cfmt),
    el('p.tiny.muted', 'Competitive shows ranked data only. Select a format for its rating changes and earlier seasons.'));
}
const GAMEPLAY = [
  ['⚔️ Combat', [['Identities deployed', 'summons'], ['Opposing Identities defeated', 'kills'], ['Identities lost', 'losses'], ['Damage dealt (actual)', 'dmgDealt'], ['Damage received (actual)', 'dmgTaken'], ['Healing (actual)', 'healed'], ['Damage prevented', 'prevented'], ['Attacks resolved', 'attacks'], ['Retaliations', 'retaliations'], ['Ability activations', 'abilities']]],
  ['🗺 Territory', [['Zones placed', 'zones'], ['Lanes captured', 'captures'], ['Lanes lost', 'lanesLost'], ['Lanes reclaimed', 'reclaims']]],
  ['🏗 Structures', [['Structures built', 'builds'], ['Opposing Structures destroyed', 'structKills'], ['Structures lost', 'structLost']]],
  ['💧 Resources', [['MP spent on basic attacks', 'mpAttack'], ['MP spent on retaliation', 'mpRetal'], ['MP spent on abilities', 'mpAbility']]],
  ['🃏 Card activity', [['Cards drawn', 'drawn'], ['Cards discarded', 'discarded'], ['Hands flushed', 'flushes'], ['Equipment attached', 'equips'], ['Consumables used', 'consumables'], ['Actions played', 'actions'], ['Events played', 'events'], ['Responses', 'responses']]],
];
const GAMEPLAY_DETAIL = [
  ['🏠 Housing', [['Identities rehoused', 'rehoused'], ['Structures rebuilt on kept Zones', 'rebuilds'], ['Most Identities in play at once', 'peakUnits', 'max'], ['Most Lanes held at once', 'maxLanes', 'max']]],
  ['👣 Movement', [['Tiles moved', 'tiles'], ['Void crossings', 'voidCrossings']]],
];
function statGameplay(ctx, A, list) {
  const sum = {}, max = {};
  for (const h of list) for (const [k, v] of Object.entries(h.stats || {})) if (typeof v === 'number') { sum[k] = (sum[k] || 0) + v; max[k] = Math.max(max[k] || 0, v); }
  const g = (label, rows) => el('div.panel', el('div.panel-title', label), el('table.list-table', rows.map(([l, k, how]) => el('tr', { style: { cursor: 'default' } }, el('td', l), el('td', { style: { textAlign: 'right' } }, el('b', fmt((how === 'max' ? max : sum)[k] || 0)), list.length && how !== 'max' ? el('div.tiny.muted', `${(((sum[k] || 0) / list.length)).toFixed(1)} a match`) : null)))));
  return el('div.col',
    el('div.small.muted', `${list.length} recorded matches in this view.`),
    el('div.three-col', GAMEPLAY.map(([l, rows]) => g(l, rows))),
    el('details.panel', { 'data-gp-detail': '' }, el('summary', 'More: housing and movement'), el('div.three-col', { style: { marginTop: '8px' } }, GAMEPLAY_DETAIL.map(([l, rows]) => g(l, rows)))),
    el('p.tiny.muted', 'Damage and healing count actual changes, not overkill or excess restoration. SP is attack strength, not a resource; MP is spent on attacks, retaliation and abilities. Matches recorded before a statistic existed count as zero for it.'));
}
function statDecks(ctx, A) {
  const { state, refresh } = ctx;
  if (state.deckSel) return deckDetail(ctx, A, state.deckSel);
  state.ds = state.ds || 'matches';
  state.dq = state.dq || '';
  // Saved decks, and decks since deleted whose matches History still holds (archived).
  const saved = A.decks.map((d) => ({ id: d.id, name: d.name, fav: d.favorite, m: d.stats.matches, w: d.stats.wins, dr: d.stats.draws || 0, revs: (d.revs || []).length, live: true }));
  const gone = {};
  for (const h of A.history) if (h.deckId && !A.decks.some((d) => d.id === h.deckId) && !h.noContest) { const g = gone[h.deckId] || (gone[h.deckId] = { id: h.deckId, name: h.deckName, m: 0, w: 0, dr: 0, revs: 0, live: false }); g.m++; if (h.won) g.w++; if (h.draw) g.dr++; }
  let rows = [...saved, ...Object.values(gone)];
  if (state.dq) rows = rows.filter((r) => r.name.toLowerCase().includes(state.dq.toLowerCase()));
  rows.sort((a, b) => (state.ds === 'name' ? a.name.localeCompare(b.name) : state.ds === 'wr' ? (b.m ? b.w / b.m : -1) - (a.m ? a.w / a.m : -1) : b.m - a.m));
  const th = (k, l) => el('th', { style: { cursor: 'pointer' }, onclick: () => { state.ds = k; refresh(); } }, l, state.ds === k ? ' ▾' : '');
  const q = el('input.field', { type: 'search', placeholder: 'Search decks…', value: state.dq, 'aria-label': 'Search decks', onchange: (e) => { state.dq = e.target.value; refresh(); } });
  return el('div.col',
    el('div.filters', q),
    rows.length ? el('table.list-table', el('tr', th('name', 'Deck'), th('matches', 'Matches'), el('th', 'Victories'), el('th', 'Defeats'), th('wr', 'Win rate'), el('th', 'Revisions')),
      rows.map((r) => el('tr', { 'data-deck-stats': r.id, onclick: () => { state.deckSel = r.id; refresh(); } }, el('td', r.fav ? '★ ' : '', r.name, r.live ? null : el('span.pill.tiny', { style: { marginLeft: '6px' } }, 'Deleted')), el('td', fmt(r.m)), el('td', fmt(r.w)), el('td', fmt(r.m - r.w - r.dr)), wrCell(r.w, r.m, r.dr), el('td', r.live ? fmt(r.revs) : '—'))))
      : el('div.empty', state.dq ? 'No deck matches.' : 'No saved decks yet.'),
    el('p.tiny.muted', 'A statistical revision is recorded when a changed deck plays a match; identical card lists share one, and renaming or cosmetics never create one. Deleted decks keep the matches History still holds.'));
}
function deckDetail(ctx, A, id) {
  const { state, refresh, go } = ctx;
  const d = A.decks.find((x) => x.id === id);
  const f = state.ddf = { mode: 'all', format: 'all', ...(state.ddf || {}) };
  const all = A.history.filter((h) => h.deckId === id && !h.noContest);
  const list = all.filter((h) => (f.mode === 'all' || h.mode === f.mode) && (f.format === 'all' || h.format === f.format));
  const T = totals(list);
  const name = d ? d.name : (all[0] && all[0].deckName) || 'Deleted deck';
  const sel = (label, key, opts) => el('select.field', { 'aria-label': label, onchange: (e) => { f[key] = e.target.value; refresh(); } }, opts.map(([v, l]) => el('option', { value: v, selected: f[key] === v }, l)));
  const revs = d ? [...(d.revs || [])].reverse() : [];
  const types = {};
  if (d) for (const [cid, n] of Object.entries(d.cards)) { const c = getCard(cid); if (c) types[c.type] = (types[c.type] || 0) + n; }
  return el('div.col', { 'data-deck-detail': id },
    el('div.row', el('button.btn.ghost.small', { onclick: () => { state.deckSel = null; refresh(); } }, '← All decks'), el('h3', { style: { margin: 0 } }, name), d ? null : el('span.pill', 'Deleted'), el('span.grow'),
      d ? el('button.btn.small', { onclick: () => go('builder', { deckId: d.id }) }, '🛠 Open Deck Builder') : null),
    el('div.stat-grid', tileStat(fmt(d ? d.stats.matches : all.length), 'Lifetime matches'), tileStat(fmt(d ? d.stats.wins : totals(all).wins), 'Lifetime victories'), tileStat(fmt(T.matches), 'Matches in view'), tileStat(wr(T.wins, decided(T)), 'Win rate in view', null, wrTip(T))),
    el('div.filters', sel('Mode', 'mode', [['all', 'All modes'], ...Object.entries(MODES)]), sel('Format', 'format', [['all', 'All formats'], ...C.FORMAT_IDS.map((x) => [x, C.FORMATS[x].name])])),
    d ? el('div.row.small.muted', Object.entries(types).map(([t, n]) => el('span.pill', `${n} ${t}`))) : null,
    deckPerfPanels(list, d),
    revs.length ? el('div.panel', el('div.panel-title', '🧬 Revisions', el('span.grow'), el('span.tiny.muted', 'Results of each card list that played')),
      el('table.list-table', el('tr', el('th', 'Revision'), el('th', 'First played'), el('th', 'Matches'), el('th', 'W–L–D'), el('th', 'Win rate'), el('th', 'Changes from the previous')),
        revs.map((R, i) => {
          const prev = revs[i + 1];
          const diff = prev ? cardDiff(prev.cards, R.cards) : null;
          return el('tr', { style: { cursor: 'default' } }, el('td', `#${R.n}`, R.key === PG.revisionKey(Object.entries(d.cards).flatMap(([cid, n]) => Array(n).fill(cid))) ? el('span.pill.tiny.good', { style: { marginLeft: '4px' } }, 'Current') : null),
            el('td.small', fmtDate(R.first)), el('td', fmt(R.matches)), el('td', `${R.wins}–${R.matches - R.wins - R.draws}–${R.draws}`), wrCell(R.wins, R.matches, R.draws),
            el('td.tiny', diff ? (diff.length ? diff.join(', ') : 'Same cards') : 'First'));
        })),
      el('p.tiny.muted', `Rules version at each revision's first match is kept with it; small samples are marked. ${revs.some((R) => R.rules && R.rules !== C.RULES_VERSION) ? 'Some revisions played under an earlier rules version.' : ''}`)) : null,
    list.length ? el('div.panel', el('div.panel-title', '🗂 Matches with this deck'), list.slice(0, 30).map((h) => { const o = outcomeOf(h); return el('div.row.small', { style: { cursor: 'pointer' }, onclick: () => openMatch(h) }, el('b.' + o.cls, o.label), el('span', `${MODES[h.mode] || h.mode} · ${C.FORMATS[h.format] ? C.FORMATS[h.format].name : h.format}${h.revN ? ` · revision #${h.revN}` : ''}`), el('span.grow'), el('span.tiny.muted', timeAgo(h.at))); }))
      : el('p.small.muted', 'No recorded matches with this deck in this view.'));
}
// Deck performance (7.2.3) for the matches in view: general, combat, territory, deployment,
// card-level use and matchups by the opponents' main faction, each with its sample size.
function deckPerfPanels(list, d) {
  const P = PG.deckPerformance(list);
  if (!P.matches) return null;
  const per = (n) => (P.matches ? (n / P.matches).toFixed(1) : '0');
  const row = (label, total, tip) => el('div.stat-tile', { 'data-tip': tip || `${fmt(total)} in ${P.matches} ${P.matches === 1 ? 'match' : 'matches'}` }, el('b', fmt(total)), el('span', label), el('span.tiny.muted', `${per(total)} a match`));
  const section = (title, tiles) => el('div.panel', { 'data-deck-perf': title }, el('div.panel-title', title, el('span.grow'), el('span.tiny.muted', `${P.matches} ${P.matches === 1 ? 'match' : 'matches'}`), sample(P.matches)), el('div.stat-grid', tiles));
  const ids = Object.keys(P.cards).filter((id) => getCard(id)).sort((a, b) => P.cards[b][1] - P.cards[a][1] || P.cards[b][0] - P.cards[a][0]);
  const vs = Object.entries(P.vs).sort((a, b) => b[1].matches - a[1].matches);
  return el('div.col', { style: { gap: '10px' } },
    section('General', [
      tileStat(fmtDuration(P.time), 'Playtime'), tileStat(fmtDuration(P.avg), 'Average duration'), tileStat(fmt(P.best), 'Longest winning streak'),
      tileStat(`${P.wins}–${P.losses}–${P.draws}`, 'Victories–defeats–draws'),
      P.solo.matches && P.team.matches ? tileStat(`${wr(P.solo.wins, P.solo.matches)} / ${wr(P.team.wins, P.team.matches)}`, 'Win rate solo / team', null, `Solo formats: ${P.solo.wins} of ${P.solo.matches}. 2v2: ${P.team.wins} of ${P.team.matches}.`) : null].filter(Boolean)),
    section('Combat', [row('Damage dealt', P.combat.dmgDealt), row('Damage received', P.combat.dmgTaken), row('Identities eliminated', P.combat.kills), row('Identities lost', P.combat.losses)]),
    section('Territory', [row('Zones claimed', P.territory.zones), row('Lanes captured', P.territory.captures), row('Lanes lost', P.territory.lanesLost), row('Lanes reclaimed', P.territory.reclaims),
      row('Structures built', P.territory.builds), row('Structures destroyed', P.territory.structKills), row('Structures lost', P.territory.structLost)]),
    section('Deployment', [row('Identities summoned', P.deploy.summons)]),
    ids.length ? el('div.panel', { 'data-deck-cards': '' }, el('div.panel-title', 'Cards in this deck', el('span.grow'), el('span.tiny.muted', `${P.cardMatches} ${P.cardMatches === 1 ? 'match' : 'matches'} with card detail`), sample(P.cardMatches)),
      el('div.table-scroll', el('table.list-table', el('tr', el('th', 'Card'), el('th', 'Drawn'), el('th', 'Played'), el('th', 'Discarded'), el('th', { 'data-tip': 'Matches in which at least one copy was played' }, 'Played in')),
        ids.slice(0, 60).map((id) => { const c = getCard(id); const r = P.cards[id]; return el('tr', { onclick: () => inspectCard(id, { mode: 'codex' }) }, el('td', emoji(c.emoji), ' ', c.name, d && !d.cards[id] ? el('span.pill.tiny', { style: { marginLeft: '4px' } }, 'Not in the deck now') : null), el('td', fmt(r[0])), el('td', fmt(r[1])), el('td', fmt(r[2])), el('td', `${r[3]} of ${P.cardMatches}`)); }))),
      el('p.tiny.muted', 'Matches recorded before card detail was kept are not included here.')) : null,
    vs.length ? el('div.panel', { 'data-deck-matchups': '' }, el('div.panel-title', 'Matchups', el('span.grow'), el('span.tiny.muted', 'by the main faction of the cards each opponent played')),
      el('table.list-table', el('tr', el('th', 'Opponent faction'), el('th', 'Matches'), el('th', 'Win rate')),
        vs.map(([f, v]) => el('tr', { style: { cursor: 'default' } }, el('td', f), el('td', fmt(v.matches)), wrCell(v.wins, v.matches, v.draws))))) : null);
}
function cardDiff(a, b) {
  const out = [];
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = (b[id] || 0) - (a[id] || 0);
    if (d) { const c = getCard(id); out.push(`${d > 0 ? '+' : ''}${d} ${c ? c.name : id}`); }
  }
  return out;
}
// Card statistics (2.3): inclusion (decks it was in) apart from usage (copies drawn, played and
// discarded), each with its own win rate and sample size; and the same by classification.
function statCards(ctx, A) {
  const { state, refresh } = ctx;
  const f = state.cf2 = { q: '', type: '', faction: '', cls: '', archetype: '', rarity: '', region: '', view: 'cards', ...(state.cf2 || {}) };
  const match = (c) => (!f.type || c.type === f.type) && (!f.faction || c.faction === f.faction) && (!f.cls || c.cls === f.cls) && (!f.archetype || c.archetype === f.archetype) && (!f.rarity || c.rarity === f.rarity) && (!f.region || (c.region || C.REGIONS[0]) === f.region) && (!f.q || c.name.toLowerCase().includes(f.q.toLowerCase()));
  let rows = Object.entries(A.stats.cards).map(([id, s]) => ({ c: getCard(id), s })).filter((r) => r.c && !r.c.token && match(r.c));
  rows.sort((a, b) => b.s.used - a.s.used || (b.s.incl || 0) - (a.s.incl || 0));
  const known = Object.keys(A.stats.cards).map(getCard).filter(Boolean);
  const opts = (k) => [...new Set(known.map((c) => c[k]).filter(Boolean))].sort();
  const pick = (label, k, values) => el('select.field', { 'aria-label': label, 'data-card-filter': k, onchange: (e) => { f[k] = e.target.value; refresh(); } }, el('option', { value: '' }, label), values.map((v) => el('option', { value: v, selected: f[k] === v }, v)));
  const q = el('input.field', { type: 'search', placeholder: 'Search cards…', value: f.q, onchange: (e) => { f.q = e.target.value; refresh(); } });
  const views = el('div.chipset', [['cards', 'Cards'], ['faction', 'By faction'], ['cls', 'By class'], ['archetype', 'By archetype'], ['type', 'By card type'], ['rarity', 'By rarity']].map(([v, l]) => el('button.chip' + (f.view === v ? '.on' : ''), { 'data-card-view': v, onclick: () => { f.view = v; refresh(); } }, l)));
  const filters = el('div.filters', q, pick('All card types', 'type', C.CARD_TYPES), pick('All factions', 'faction', C.FACTIONS), pick('All classes', 'cls', opts('cls')), pick('All archetypes', 'archetype', opts('archetype')), pick('All rarities', 'rarity', C.RARITIES), pick('All regions', 'region', C.REGIONS));
  let body;
  if (f.view === 'cards') {
    body = rows.length ? el('div.table-scroll', el('table.list-table', el('tr', el('th', 'Card'), el('th', 'Type'), el('th', { 'data-tip': 'Matches whose deck included it, and the win rate of those matches' }, 'Included'), el('th', 'Inclusion win rate'), el('th', 'Drawn'), el('th', 'Played'), el('th', 'Discarded'), el('th', { 'data-tip': 'Distinct matches you played it in, and the win rate of those matches' }, 'Played in'), el('th', 'Played win rate')),
      rows.slice(0, 150).map(({ c, s }) => el('tr', { 'data-card-stats': c.id, onclick: () => inspectCard(c.id, { mode: 'codex' }) }, el('td', emoji(c.emoji), ' ', c.name), el('td.small', c.type), el('td', fmt(s.incl || 0)), wrCell(s.inclWins || 0, s.incl || 0, s.inclDraws || 0), el('td', fmt(s.drawn || 0)), el('td', fmt(s.used)), el('td', fmt(s.discarded || 0)), el('td', fmt(s.matches)), wrCell(s.wins, s.matches, s.draws || 0)))))
      : el('div.empty', 'Cards you include or play in any mode appear here.');
  } else body = groupTable(A, f.view, (c) => match({ ...c, [f.view]: c[f.view] }));
  return el('div.col', views, filters, body,
    el('p.tiny.muted', `Statistics report data; they do not judge card quality or claim a card caused a result. Fewer than ${LIMITED} matches is marked as limited data. Matches recorded before inclusion tracking count only for usage.`));
}
// Classification groups (2.3): inclusion counts each group once per match (so groups may add up
// past 100%), usage counts card plays, and performance is the win rate of the including matches.
function groupTable(A, key, ok) {
  const G = {};
  for (const h of A.history) {
    if (h.noContest || !h.deckList) continue;
    const seen = new Set();
    for (const id of h.deckList) { const c = getCard(id); if (c && !c.token && ok(c) && c[key]) seen.add(c[key]); }
    for (const g of seen) { const x = G[g] || (G[g] = { incl: 0, wins: 0, draws: 0, used: 0 }); x.incl++; if (h.won) x.wins++; if (h.draw) x.draws++; }
  }
  for (const [id, s] of Object.entries(A.stats.cards)) { const c = getCard(id); if (c && !c.token && ok(c) && c[key] && G[c[key]]) G[c[key]].used += s.used; }
  const total = A.history.filter((h) => !h.noContest && h.deckList).length;
  const rows = Object.entries(G).sort((a, b) => b[1].incl - a[1].incl);
  return rows.length ? el('table.list-table', { 'data-group-table': key }, el('tr', el('th', { faction: 'Faction', cls: 'Class', archetype: 'Archetype', type: 'Card type', rarity: 'Rarity' }[key]), el('th', 'Included in'), el('th', 'Of recorded matches'), el('th', 'Cards played'), el('th', 'Win rate when included')),
    rows.map(([g, x]) => el('tr', { style: { cursor: 'default' } }, el('td', key === 'faction' && C.FACTION_INFO[g] ? `${C.FACTION_INFO[g].icon} ${g}` : g), el('td', fmt(x.incl)), el('td', total ? pct(x.incl / total) : '—'), el('td', fmt(x.used)), wrCell(x.wins, x.incl, x.draws))))
    : el('div.empty', 'No recorded match lists yet.');
}

// ---------------------------------------------------------------------------
// History (2.4)
// ---------------------------------------------------------------------------
// Match History (2.4): reverse-chronological, grouped by date. Mode, format and result are
// the primary filters; deck, date, participant and Bookmarked are secondary.
const DAY = 864e5;
function dayLabel(at, now = Date.now()) {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const t = d0.getTime();
  if (at >= t) return 'Today';
  if (at >= t - DAY) return 'Yesterday';
  if (at >= t - 6 * DAY) return 'Earlier this week';
  return fmtDate(at);
}
export function historyFilter(list, hf, now = Date.now()) {
  const q = (hf.who || '').trim().toLowerCase();
  const since = { today: (() => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); })(), '7': now - 7 * DAY, '30': now - 30 * DAY }[hf.when] || 0;
  return list.filter((h) => (hf.mode === 'all' || h.mode === hf.mode)
    && (hf.format === 'all' || h.format === hf.format)
    && (hf.result === 'all' || outcomeOf(h).k === hf.result)
    && (!hf.deck || h.deckName === hf.deck)
    && (!since || h.at >= since)
    && (!q || (h.opponents || []).some((o) => String(o.name || '').toLowerCase().includes(q)))
    && (!hf.saved || h.saved));
}
function history(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  // The older single mode chip (state.hm) maps onto the new filters.
  const hf = state.hf = state.hf || { mode: state.hm && state.hm !== 'all' && state.hm !== 'saved' ? state.hm : 'all', format: 'all', result: 'all', deck: '', when: 'all', who: '', saved: state.hm === 'saved' };
  const list = historyFilter(A.history, hf);
  const set = (k, v) => { hf[k] = v; refresh(); };
  const sel = (label, key, opts) => el('select.field', { 'aria-label': label, 'data-hfilter': key, onchange: (e) => set(key, e.target.value) }, opts.map(([v, l]) => el('option', { value: v, selected: hf[key] === v }, l)));
  const decks = [...new Set(A.history.map((h) => h.deckName).filter(Boolean))].sort();
  const anySecondary = hf.deck || hf.when !== 'all' || hf.who || hf.saved;
  const primary = el('div.filters', { 'data-history-filters': 'primary' },
    sel('Mode', 'mode', [['all', 'All modes'], ...Object.entries(MODES)]),
    sel('Format', 'format', [['all', 'All formats'], ...C.FORMAT_IDS.map((f) => [f, C.FORMATS[f].name])]),
    sel('Result', 'result', [['all', 'All results'], ['w', 'Victories and first places'], ['l', 'Defeats and lower places'], ['d', 'Draws'], ['nc', 'No contest']]),
    el('button.chip' + (hf.saved ? '.on' : ''), { 'data-hfilter': 'saved', 'aria-pressed': String(!!hf.saved), onclick: () => set('saved', !hf.saved) }, '★ Bookmarked'));
  const who = el('input.field', { type: 'search', placeholder: 'Participant…', 'aria-label': 'Participant', 'data-hfilter': 'who', value: hf.who, onchange: (e) => set('who', e.target.value) });
  const secondary = el('details.small', { open: !!anySecondary, 'data-history-filters': 'secondary' }, el('summary', 'More filters'),
    el('div.filters', { style: { marginTop: '6px' } },
      sel('Deck', 'deck', [['', 'All decks'], ...decks.map((d) => [d, d])]),
      sel('Date', 'when', [['all', 'Any date'], ['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days']]),
      who,
      anySecondary || hf.mode !== 'all' || hf.format !== 'all' || hf.result !== 'all' ? el('button.btn.tiny.ghost', { 'data-act': 'clear-filters', onclick: () => { state.hf = null; state.hm = null; refresh(); } }, 'Clear filters') : null));
  const shown = list.slice(0, 150);
  const groups = [];
  for (const h of shown) { const k = dayLabel(h.at); const g = groups[groups.length - 1]; if (g && g.k === k) g.rows.push(h); else groups.push({ k, rows: [h] }); }
  const row = (h) => {
    const o = outcomeOf(h);
    const rd = h.rated && h.rated.delta != null ? h.rated.delta : null;
    const ai = (h.opponents || []).some((p) => p.ai);
    return el('div.hist-row', { role: 'button', tabindex: 0, 'data-hist': h.id, onclick: () => openMatch(h), onkeydown: (e) => { if (e.key === 'Enter') openMatch(h); } },
      // The outcome column is narrow: a surrender gets its own line under the result.
      el('div', el('b.' + o.cls, h.surrendered && o.k === 'l' && h.format !== 'ffa4' ? 'Defeat' : o.label), h.surrendered ? el('div.tiny.muted', 'Surrendered') : null),
      el('div', { style: { minWidth: 0 } }, el('div', `${MODES[h.mode] || h.mode} · ${C.FORMATS[h.format] ? C.FORMATS[h.format].name : h.format} · ${h.deckName}`, h.replay ? el('span.tiny', { 'data-tip': h.replay === 'server' ? 'Replay kept on the game server' : 'Replay kept on this device', style: { marginLeft: '6px' } }, '🎬') : null),
        el('div.tiny.muted', raw(`vs ${(h.opponents || []).map((p) => p.name + (p.ai ? ' 🤖' : '')).join(', ') || '—'}`), ' · ', h.rounds === 1 ? '1 round' : `${h.rounds || 0} rounds`, ' · ', fmtDuration(h.duration || 0), h.rules ? el('span', { 'data-tip': ai ? 'Rules version · included computer-controlled participants' : 'Rules version' }, ` · rules ${h.rules}`) : null)),
      el('span.tiny.muted', { style: { textAlign: 'right' } },
        rd != null ? el('div', el('b.' + (rd >= 0 ? 'good' : 'bad'), { 'data-rating-change': rd, 'data-tip': 'Rating change' }, `${rd >= 0 ? '+' : ''}${rd}`)) : null,
        h.noProgress ? [el('span.pill.tiny', { 'data-tip': 'The match ended before you took part, so it earned no progression' }, 'No progression'), ' '] : null,
        el('div', fmtDateTime(h.at))),
      el('button.icon-btn', { style: { width: '32px', height: '32px', fontSize: '15px' }, 'aria-label': h.saved ? 'Remove bookmark' : 'Bookmark this match', 'data-tip': h.saved ? 'Bookmarked: kept beyond the usual limits' : 'Bookmark this match', onclick: (e) => { e.stopPropagation(); bookmark(h); } }, h.saved ? '★' : '☆'));
  };
  return el('div.col',
    primary, secondary,
    el('div.tiny.muted', { 'data-history-count': list.length }, list.length === A.history.length ? `${fmt(list.length)} matches` : `${fmt(list.length)} of ${fmt(A.history.length)} matches`),
    shown.length ? el('div', groups.map((g) => el('div', { 'data-hist-group': g.k }, el('div.roster-group', g.k), g.rows.map(row))))
      : el('div.empty', el('span.big', '🗂️'), A.history.length ? 'No matches fit these filters.' : 'No matches here yet.'),
    el('p.tiny.muted', `History keeps your newest 150 matches. Full reports and timelines are kept for the newest ${archive.LOG_KEEP}, offline replays for the newest ${archive.REPLAY_KEEP}; bookmarked matches keep both. Online replays stay on the game server for about a day (a week when bookmarked).`));
}

// ---------------------------------------------------------------------------
// Awards (2.5)
// ---------------------------------------------------------------------------
const STATE_TEXT = {
  unavailable: 'Not yet available: its milestones need content that has not been released.',
  unannounced: 'Special: earned during an event that has not been announced.',
  upcoming: 'Special: earned during an upcoming event.',
  expired: 'Special: its event has ended. Missing it never blocks completion.',
};
const REWARD_KIND = { portrait: 'Portrait', banner: 'Banner', cardBack: 'Card back', frame: 'Frame', title: 'Title', board: 'Battlefield', menuBg: 'Menu background', emote: 'Emote', finale: 'Match conclusion effect', announcer: 'Announcer voice', decor: 'Battlefield decoration', emblem: 'Emblem' };
function awardInfo(a, A, meter, now = Date.now()) {
  const S = PG.awardStatus(a, A, now);
  const maxed = S.tier >= a.tiers.length;
  const next = a.tiers[Math.min(S.tier, a.tiers.length - 1)];
  const v = meter(a);
  return { S, secret: S.state === 'secret', maxed, next, v, ratio: maxed ? 1 : Math.min(1, v / next) };
}
function rewardLine(a, tier) {
  const parts = Object.entries(a.reward || {}).map(([k, n]) => `${PG.CURRENCY[k] ? PG.CURRENCY[k].icon + ' ' : ''}${fmt(n)}${PG.CURRENCY[k] ? ' ' + PG.CURRENCY[k].name : ''}`);
  for (const u of PG.UNLOCKABLES) if (u.source.type === 'award' && u.source.award === a.id && u.source.tier === tier) parts.push(`${REWARD_KIND[u.kind] || u.kind}: ${u.name}`);
  return parts.join(' · ') || '—';
}
function toggleTrack(a) {
  const A = store.acct(), on = A.tracked.includes(a.id);
  if (!on && A.tracked.length >= MAX_TRACKED) { toast(`You can track up to ${MAX_TRACKED} Awards`); return; }
  store.mutate((x) => { x.tracked = on ? x.tracked.filter((y) => y !== a.id) : [...x.tracked, a.id]; });
}
function toggleShowcase(a) {
  const A = store.acct(), cur = A.equipped.showcase || [], on = cur.includes(a.id);
  if (!on && cur.length >= MAX_SHOWCASE) { toast(`The showcase holds ${MAX_SHOWCASE} Awards`); return; }
  store.mutate((x) => { x.equipped.showcase = on ? cur.filter((y) => y !== a.id) : [...cur, a.id]; });
}
// Showcase order (2.5): the owner arranges the showcased Awards; others see this order.
export function moveShowcase(list, from, to) {
  const out = [...list];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}
function showcaseSlot(a, i, n, tile, refresh) {
  const move = (to) => { store.mutate((x) => { x.equipped.showcase = moveShowcase(x.equipped.showcase || [], i, to); }); refresh(); };
  const arrow = (label, to, icon) => el('button.icon-btn', { 'aria-label': label, 'data-tip': label, 'data-move': to < i ? 'left' : 'right', disabled: to < 0 || to >= n, style: { width: '26px', height: '26px', fontSize: '12px' }, onclick: (e) => { e.stopPropagation(); move(to); } }, icon);
  return el('div.col', { 'data-showcase-slot': a.id, draggable: 'true', style: { gap: '4px' },
    ondragstart: (e) => { e.dataTransfer.setData('text/x-showcase', String(i)); e.dataTransfer.effectAllowed = 'move'; },
    ondragover: (e) => { if ([...e.dataTransfer.types].includes('text/x-showcase')) e.preventDefault(); },
    ondrop: (e) => { const from = +e.dataTransfer.getData('text/x-showcase'); if (Number.isInteger(from)) { e.preventDefault(); store.mutate((x) => { x.equipped.showcase = moveShowcase(x.equipped.showcase || [], from, i); }); refresh(); } } },
    tile, n > 1 ? el('div.row', { style: { justifyContent: 'center', gap: '6px' } }, arrow('Move earlier', i - 1, '◀'), el('span.tiny.muted', `${i + 1} / ${n}`), arrow('Move later', i + 1, '▶')) : null);
}
function awardTile(a, A, ctx, meter, compact = false) {
  const I = awardInfo(a, A, meter);
  const { S, secret, maxed } = I;
  const tn = S.tier ? PG.awardTierName(a, S.tier) : '';
  const tracked = A.tracked.includes(a.id);
  const shown = (A.equipped.showcase || []).includes(a.id);
  const open = () => awardDetails(a, ctx);
  const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
  return el('div.award' + (S.tier ? '.done' : '') + (!S.counts && !S.tier ? '.dim' : ''), { role: 'button', tabindex: 0, 'aria-label': secret ? 'Secret Award' : `${a.name}: details`, onclick: open, onkeydown: (e) => { if (e.key === 'Enter') open(); } },
    S.tier ? liftable(el('div.aw-icon', CAT_ICON[a.cat] || '🏅')) : el('div.aw-icon', secret ? '❔' : CAT_ICON[a.cat] || '🏅'),
    el('div.aw-body',
      el('div.row.nowrap', el('b', secret ? 'Secret Award' : a.name + (tn ? ' ' + (a.tierNames ? '· ' + tn : tn) : '')), el('span.grow'), a.tiers.length > 1 ? el('div.tier-dots', a.tiers.map((_, i) => el('i' + (i < S.tier ? '.on' : i >= S.open ? '.na' : '')))) : null),
      el('div.tiny.muted', secret ? 'Keep playing to discover this one.' : PG.awardDesc(a, Math.min(S.tier, a.tiers.length - 1))),
      !secret && !maxed && S.counts && S.tier < S.open ? [el('div.bar', el('i', { style: { width: I.ratio * 100 + '%' } })), el('div.tiny.muted', `${fmt(Math.min(I.v, I.next))} / ${fmt(I.next)}`)] : null,
      !S.tier && STATE_TEXT[S.state] ? el('div.tiny.warn-text', STATE_TEXT[S.state]) : null,
      S.tier ? el('div.tiny.good', `Earned ${fmtDate(S.st.at[S.st.at.length - 1])}${maxed && a.tiers.length > 1 ? ' · all tiers complete' : ''}`) : null,
      !compact && !secret ? el('div.tiny', 'Next reward: ', rewardLine(a, Math.min(S.tier + 1, a.tiers.length))) : null,
      !compact ? el('div.row', { style: { gap: '4px', marginTop: '3px' } },
        !maxed && !secret && S.counts ? el('button.btn.tiny' + (tracked ? '.gold' : '.ghost'), { onclick: stop(() => toggleTrack(a)) }, tracked ? '🎯 Tracking' : 'Track') : null,
        S.tier ? el('button.btn.tiny' + (shown ? '.gold' : '.ghost'), { onclick: stop(() => toggleShowcase(a)) }, shown ? '⭐ Showcased' : 'Showcase') : null) : null));
}
// Award details (2.5): every tier's requirement, exact progress, reward and the date and
// match that earned it.
async function awardDetails(a, ctx) {
  const A = store.acct();
  const I = awardInfo(a, A, PG.awardMeter(A));
  const { S } = I;
  if (I.secret) { modal({ title: '❔ Secret Award', body: el('p', 'Secret Awards reveal themselves when you earn them. Keep playing!') }); return; }
  const ev = S.event;
  const tiers = el('ol.aw-tiers', a.tiers.map((n, i) => {
    const t = i + 1, got = S.tier >= t, open = t <= S.open;
    const at = got ? S.st.at[i] : null;
    const matchId = got && S.st.match ? S.st.match[i] : null;
    const h = matchId ? A.history.find((x) => x.id === matchId) : null;
    return el('li' + (got ? '.done' : !open ? '.na' : ''),
      el('div.row.nowrap', el('b', PG.awardTierName(a, t) || 'Requirement'), el('span.grow'), got ? el('span.pill.good.small', '✓ Earned') : !open ? el('span.pill.small', 'Not yet available') : null),
      el('div.small', PG.awardDesc(a, i)),
      !got && open ? [el('div.bar', el('i', { style: { width: Math.min(100, (I.v / n) * 100) + '%' } })), el('div.tiny.muted', `Progress: ${fmt(Math.min(I.v, n))} / ${fmt(n)}`)] : null,
      el('div.tiny', 'Reward: ', rewardLine(a, t)),
      got ? el('div.tiny.good', `Earned ${fmtDateTime(at)}`, h ? el('button.btn.tiny.ghost', { style: { marginLeft: '6px' }, onclick: () => { closeAllModals(); ctx.go('report', { id: h.id, at: h.at }); } }, '📜 The match that earned it') : null) : null);
  }));
  const tracked = A.tracked.includes(a.id), shown = (A.equipped.showcase || []).includes(a.id);
  const v = await modal({ title: `${CAT_ICON[a.cat] || '🏅'} ${a.name}`, cls: 'wide', body: el('div.col',
    el('div.row.small.muted', el('span.pill', `${CAT_ICON[a.cat] || ''} ${a.cat}`), a.hidden ? el('span.pill.tear', 'Secret Award') : null, el('span', `${S.tier} of ${a.tiers.length} ${a.tiers.length === 1 ? 'tier' : 'tiers'} earned`)),
    a.note ? el('p.small.muted', a.note) : null,
    ev ? el('p.small', `✨ ${ev.name}: ${fmtDate(ev.from)} – ${fmtDate(ev.to)}${S.state === 'expired' ? ' (ended)' : S.state === 'upcoming' ? ' (upcoming)' : ''}. Missing an event never blocks completion.`) : a.event ? el('p.small', '✨ Earned during a future event. Missing one never blocks completion.') : null,
    S.state === 'unavailable' ? el('p.small.warn-text', STATE_TEXT.unavailable + ' It does not count against your completion until it can be earned.') : null,
    tiers),
  actions: [
    !I.maxed && S.counts ? { label: tracked ? 'Stop tracking' : '🎯 Track', value: 'track' } : null,
    S.tier ? { label: shown ? 'Remove from showcase' : '⭐ Showcase', value: 'show' } : null,
    { label: 'Close', value: null, cls: 'gold' },
  ].filter(Boolean) });
  if (v === 'track') toggleTrack(a);
  if (v === 'show') toggleShowcase(a);
}
function awards(ctx) {
  const { state, refresh } = ctx;
  const A = store.acct();
  const now = Date.now();
  const f = state.af = { cat: 'all', show: 'all', reward: 'all', q: '', ...(state.af || {}) };
  const meter = PG.awardMeter(A, now);
  const info = new Map(PG.AWARDS.map((a) => [a.id, awardInfo(a, A, meter, now)]));
  const I = (a) => info.get(a.id);
  const cats = [...new Set(PG.AWARDS.map((a) => a.cat))];
  // Completion counts what can be earned now (2.5): unreleased milestones, events not
  // running and undiscovered secrets never count against it.
  const comp = (list) => { let got = 0, all = 0; for (const a of list) { const S = I(a).S; if (!S.counts) continue; got += S.tier; all += S.open; } return { got, all, pct: all ? got / all : 0 }; };
  const total = comp(PG.AWARDS);
  const earned = PG.AWARDS.filter((a) => I(a).S.tier > 0).length;
  const filtering = f.cat !== 'all' || f.show !== 'all' || f.reward !== 'all' || f.q;
  let list = PG.AWARDS.filter((a) => f.cat === 'all' || a.cat === f.cat);
  if (f.show === 'earned') list = list.filter((a) => I(a).S.tier > 0);
  if (f.show === 'progress') list = list.filter((a) => !I(a).maxed && !I(a).secret && I(a).S.counts && I(a).S.tier < I(a).S.open && I(a).v > 0);
  if (f.show === 'locked') list = list.filter((a) => I(a).S.tier === 0 && I(a).S.counts);
  if (f.show === 'later') list = list.filter((a) => !I(a).S.counts && !I(a).S.tier);
  if (f.reward === 'cosmetic') list = list.filter((a) => PG.UNLOCKABLES.some((u) => u.source.type === 'award' && u.source.award === a.id));
  else if (f.reward !== 'all') list = list.filter((a) => (a.reward || {})[f.reward]);
  if (f.q) { const q = f.q.toLowerCase(); list = list.filter((a) => !I(a).secret && (a.name + ' ' + a.desc + ' ' + a.cat).toLowerCase().includes(q)); }
  const recent = PG.AWARDS.flatMap((a) => (I(a).S.st.at || []).map((t, i) => ({ a, tier: i + 1, t }))).sort((x, y) => y.t - x.t).slice(0, 6);
  const near = PG.AWARDS.filter((a) => { const x = I(a); return !x.maxed && !x.secret && x.S.counts && x.S.tier < x.S.open && x.v > 0; }).sort((x, y) => I(y).ratio - I(x).ratio).slice(0, 4);
  const chip = (key, v, l) => el('button.chip' + (f[key] === v ? '.on' : ''), { onclick: () => { f[key] = v; refresh(); } }, l);
  return el('div.col',
    el('div.aw-summary',
      el('div.aw-big', el('b', fmt(earned)), el('span', `Awards earned of ${PG.AWARDS.length}`)),
      el('div.aw-big', el('b', `${Math.round(total.pct * 100)}%`), el('span', `Completion · ${fmt(total.got)}/${fmt(total.all)} tiers you can earn now`)),
      el('div.aw-cats', cats.map((c) => { const k = comp(PG.AWARDS.filter((a) => a.cat === c)); return el('button.aw-cat' + (f.cat === c ? '.on' : ''), { onclick: () => { f.cat = f.cat === c ? 'all' : c; refresh(); }, 'data-tip': `${c}: ${k.got}/${k.all} tiers` }, el('span', CAT_ICON[c] || '🏅', ' ', c), el('div.bar', el('i', { style: { width: k.pct * 100 + '%' } })), el('span.tiny.muted', `${k.got}/${k.all}`)); }))),
    !filtering ? el('div.aw-two',
      el('div.panel', el('div.panel-title', '🆕 Recently earned'), recent.length ? el('div.col', { style: { gap: '4px' } }, recent.map((r) => el('button.aw-line', { onclick: () => awardDetails(r.a, ctx) }, el('span', CAT_ICON[r.a.cat] || '🏅'), el('b.grow', r.a.name + (r.a.tiers.length > 1 ? ' ' + PG.awardTierName(r.a, r.tier) : '')), el('span.tiny.muted', timeAgo(r.t))))) : el('p.small.muted', 'Awards you earn appear here.')),
      el('div.panel', el('div.panel-title', '🎯 Nearly there'), near.length ? el('div.col', { style: { gap: '6px' } }, near.map((a) => { const x = I(a); return el('button.aw-line', { onclick: () => awardDetails(a, ctx) }, el('span', CAT_ICON[a.cat] || '🏅'), el('div.grow', el('b', a.name + (a.tiers.length > 1 ? ' ' + PG.awardTierName(a, x.S.tier + 1) : '')), el('div.bar', el('i', { style: { width: x.ratio * 100 + '%' } }))), el('span.tiny.muted', `${fmt(Math.min(x.v, x.next))}/${fmt(x.next)}`)); })) : el('p.small.muted', 'Play eligible matches to make progress.'))) : null,
    el('div.row', el('input.field', { type: 'search', placeholder: 'Search Awards…', value: f.q, 'aria-label': 'Search Awards', onchange: (e) => { f.q = e.target.value; refresh(); } }), el('span.grow'), filtering ? el('button.btn.small.ghost', { onclick: () => { state.af = null; refresh(); } }, 'Clear filters') : null),
    el('div.chipset', chip('cat', 'all', 'All categories'), cats.map((c) => chip('cat', c, `${CAT_ICON[c] || ''} ${c}`))),
    el('div.chipset', chip('show', 'all', 'Any status'), chip('show', 'earned', 'Earned'), chip('show', 'progress', 'In progress'), chip('show', 'locked', 'Not yet earned'), chip('show', 'later', 'Not available now')),
    el('div.chipset', chip('reward', 'all', 'Any reward'), ...['fabric', 'context', 'godhead'].map((k) => chip('reward', k, `${PG.CURRENCY[k].icon} ${PG.CURRENCY[k].name}`)), chip('reward', 'cosmetic', '🎨 Cosmetic unlock')),
    list.length ? el('div.award-grid', list.map((a) => awardTile(a, A, ctx, meter))) : el('div.empty', 'No Awards match these filters.'),
    el('p.tiny.muted', 'Awards count eligible Quick Play, Competitive and tournament matches. Practice, Custom Games and the introduction never count toward them. Collection Awards count every card you have ever acquired, so recycling never takes them back.'));
}
