// Local account and settings persistence. The shared progression module owns every
// rule; this file only loads, migrates, saves and notifies. (In a production build the
// server would hold the authoritative account; see docs/ARCHITECTURE.md.)
import * as PG from '../../shared/progression.js';
import * as W from '../../shared/wallet.js';
import * as KN from '../../shared/knowledge.js';
import * as MK from '../../shared/market.js';
import * as WL from '../../shared/well.js';
import * as QS from '../../shared/quests.js';
import * as C from '../../shared/constants.js';
import { starterDeck, deckSize, deckTypeCounts, practiceDeck, PRACTICE_DECKS, validateDeck, ownedOnly } from '../../shared/decks.js';
import { openProduct } from '../../shared/packs.js';
import * as CP from '../../shared/copies.js';
import { recordOpening } from '../../shared/shopHistory.js';
import { originalVid, legacyVariant, variantInfo, isHolo } from '../../shared/cardVariants.js';
import { productInfo } from '../../shared/redeem.js';
import * as K from '../../shared/catalog.js';
import { onSale, collection, activePackEvents, EVENT_PACK_THEMES, archiveKeys, upcomingRotation, inArchive } from '../../shared/liveops.js';
import { EVENT_THEMES } from '../../shared/cards/variantTable.js';
import { getCard, allCards } from '../../shared/cards/index.js';
import { makeRng, hashString } from '../../shared/rng.js';
import { setVolumes, setMuted, setAudioPrefs } from './sfx.js';

const AKEY = 'atitt.account.v1';
const SKEY = 'atitt.settings.v1';
const subs = new Set();
let A = null;
let S = null;
let saveTimer = null;

// Settings (GDD 04). Hardware-dependent choices (graphics, output device, key bindings)
// stay on this device; the rest travel with an exported account.
export const NOTIFY_KINDS = ['friends', 'gifts', 'progression', 'awards', 'competitive', 'shop', 'codex', 'radio', 'decks', 'announcements'];
export const DEFAULT_SETTINGS = {
  general: {
    name: '', confirmQuit: true, startScreen: 'home',
    lang: 'auto',               // 'auto' follows the browser; otherwise a language code
    startupCinematic: 'first',  // 'always' | 'first' (first launch only) | 'off'
    startupNotices: true,       // a summary of rewards, quests and messages waiting at startup
    bgAudio: true,              // keep sound playing while the game is in the background
    bgFps: 15,                  // frame limit while the window is in the background (0: none)
    notify: Object.fromEntries(NOTIFY_KINDS.map((k) => [k, true])),
    dndInMatch: false,
    radioAlerts: 'both',        // on the Radio screen: 'both' banner and sound, 'visual' banner only, 'off' history only (GDD 5.10)          // hold nonessential alerts and invitations until a match ends
    internalTools: false,       // show the internal Card Editor (GDD 18.21)
    analytics: false,           // consent to anonymous usage events (GDD A.12): off until given
  },
  gameplay: { deckAssistant: true, autoPass: true, endTurnWarnings: 'standard', confirmations: 'standard', highlightAssist: false, tutorialAssist: 'contextual', skipCosmetic: false, aiSpeed: 1, damagePreview: true, responseTimer: true, nextIdentity: true },
  interface: { textScale: 1, uiScale: 1, previewSize: 'medium', previewDelay: 250, tooltipDelay: 250, abilityText: 'detailed', keywordHelp: true, identityStats: 'standard', resources: 'both', floatingNumbers: true, logDetail: 'expanded', uiAnimations: true, cosmeticFx: 'all', showCoords: false, compactHand: false, showLogTimes: false, cardTilt: true, minimap: true, eventChips: true, firstVisitTips: true,
    overlays: { movement: false, range: false, housing: false, territory: false }, // tactical overlays (17.13)
    utilityPins: null }, // utility tabs shown in the tab strip (17.18); null: all
  graphics: { quality: 'high', renderScale: 1, fps: 0, shadows: true, effects: 'high', envFx: true, particles: true, shake: 0.25, camera: 0.4, ambientBg: true, perfOverlay: false, feel: 'balanced' },
  audio: { master: 0.8, music: 0.55, audiobooks: 0.9, podcast: 0.9, effects: 0.7, interface: 0.55, ambience: 0.4, announcer: 0.7, emotes: 0.6, muted: false, duck: true, pauseSpokenInMatch: false, radioInMatch: true, radioAutoplay: true, crossfade: false, outputDevice: 'default' },
  accessibility: { reducedMotion: false, flashReduction: false, highContrast: false, colorPatterns: true, colorVision: 'none', speechRate: 1, captions: true, captionSize: 'medium', captionBg: 'dim', soundCues: false, reduceCosmetic: false, extendedTooltips: false },
  // Voice chat (GDD 4.7). Devices stay on this device; players maps friend codes to { mute, vol }.
  voice: { enabled: false, channel: 'party', mode: 'ptt', sensitivity: 0.5, micGain: 1, volParty: 1, volMatch: 1, volTeam: 1, input: '', output: '', noiseSuppression: true, echoCancellation: true, autoGain: true, duckRadio: true, muteOnBlur: false, players: {} },
  // Controllers and touch (GDD 16.5 / 16.6): padButtons maps action ids to button numbers.
  controls: { edgePan: false, dragEdgePan: true, cameraAssist: 'auto', invertZoom: false, panSpeed: 1, zoomSpeed: 1, interaction: 'both', utilityKeys: 'toggle', keys: {},
    padEnabled: true, padGlyphs: 'auto', padPrompts: true, padRepeat: 'normal', padDeadzone: 0.5, padCamera: 1, padButtons: {}, touchHold: 450, haptics: 0.5 },
  social: { aiFill: null, humanOnly: false, listeningStatus: true, friendRequests: 'everyone', invites: 'friends', dms: 'friends', spectators: 'friends', region: 'auto', profanityFilter: true, profileVisibility: 'public', statsVisibility: 'public', server: '', autoConnect: false, activityVisible: true, matchChat: 'all', pings: true, emotes: 'all', beginnerMatch: 'auto', matchVoice: 'everyone', partyVoice: true, autoJoinMatchVoice: true, autoJoinPartyVoice: true, voiceInvites: 'friends', partyPrivacy: 'friends', gifts: 'friends', wishlistVisibility: 'friends' },
};
// Older saved settings: rename or reshape options that changed.
function migrateSettings(S) {
  const g = S.gameplay, gr = S.graphics;
  // Motion became three levels (14.14); the old switch maps onto the middle one.
  const a = S.accessibility;
  if (!['standard', 'reduced', 'minimal'].includes(a.motion)) a.motion = a.reducedMotion ? 'reduced' : 'standard';
  a.reducedMotion = a.motion !== 'standard';
  if (typeof g.endTurnWarning === 'boolean') { g.endTurnWarnings = g.endTurnWarning ? 'standard' : 'minimal'; }
  delete g.endTurnWarning;
  if (g.confirmMove === true) g.confirmations = 'extended';
  delete g.confirmMove;
  delete g.showHints;
  if (typeof gr.shake === 'boolean') gr.shake = gr.shake ? 0.6 : 0;
  // Camera motion became three modes (Manual, Balanced, Cinematic; C.4); a share maps to the nearest.
  { const c = gr.camera == null ? 0.4 : +gr.camera; gr.camera = c <= 0 ? 0 : c >= 0.6 ? 0.8 : 0.4; }
  delete g.eventFollow;
  if (!['low', 'medium', 'high', 'ultra', 'custom'].includes(gr.quality)) gr.quality = 'high';
  // The old default limit of 60 frames a second held back high-refresh displays: the presets now
  // match the display, so a 60 kept from those defaults goes with them (once).
  if (!gr.fpsDisplay) { if (+gr.fps === 60) gr.fps = 0; gr.fpsDisplay = true; }
  const so = S.social;
  for (const k of ['invites', 'dms', 'gifts']) if (!['friends', 'favorites', 'nobody'].includes(so[k])) so[k] = 'friends';
  if (!['private', 'friends', 'public'].includes(so.wishlistVisibility)) so.wishlistVisibility = 'friends';
  delete so.historyVisibility;
  return S;
}

// ---------------------------------------------------------------------------
export function loadAll() {
  try { S = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch { S = null; }
  S = migrateSettings(mergeDeep(structuredClone(DEFAULT_SETTINGS), S || {}));
  // The Event Class once called Space-Time is now Decree: saved quests, filters and presets follow.
  try { A = JSON.parse((localStorage.getItem(AKEY) || 'null').replaceAll('"Space-Time"', '"Decree"')); } catch { A = null; }
  if (!A || !A.v) A = PG.newAccount({ name: 'Wanderer' });
  migrate(A);
  PG.refreshQuests(A);
  PG.grantSeasonRewards(A);
  applySettings();
  saveNow();
  return A;
}
function mergeDeep(base, over) {
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') mergeDeep(base[k], v);
    else base[k] = v;
  }
  return base;
}
function migrate(a) {
  // Individual copies (v0.65): older saves counted copies per card; each becomes its own copy.
  CP.migrateLegacy(a);
  CP.ensure(a);
  // The five currencies (v0.65): Acorns and Tearstones move into the shared wallet.
  W.ensureWallet(a);
  // Codex knowledge (9.23): Bestiary entries readable before they were sold stay readable.
  KN.ensureKnowledge(a);
  MK.ensureMarket(a);
  MK.migrateWishlist(a);
  // The one-time introduction reward is owed to anyone who finished it before it existed.
  if (a.onboarding && a.onboarding.stage === 'done' && !a.onboarding.tutorialReward) PG.completeTutorial(a);
  a.inventory = a.inventory || { packs: {} };
  a.inventory.packs = a.inventory.packs || {};
  // Packs redeemed from physical codes (GDD 8.11): each its own exact product, by claim.
  a.inventory.exact = Array.isArray(a.inventory.exact) ? a.inventory.exact : [];
  a.packCodes = a.packCodes && typeof a.packCodes === 'object' ? a.packCodes : {};
  a.packCodes.granted = a.packCodes.granted || {};   // claim id -> when its cards were added
  a.packCodes.receipts = a.packCodes.receipts || []; // newest first; never the code itself
  a.redeemed = a.redeemed || [];
  a.purchases = a.purchases || [];
  a.wishlist = Array.isArray(a.wishlist) ? a.wishlist : [];
  a.gifts = a.gifts || { sent: [], received: [] };
  a.seenCards = a.seenCards || {};
  a.newCards = a.newCards || {};
  a.affiliation = a.affiliation || { identity: null, faction: null, region: 'Knotwood Forest' };
  a.codexRecent = a.codexRecent || [];
  a.filterPresets = a.filterPresets || {};
  a.cosmeticFavs = a.cosmeticFavs || [];
  a.friends = a.friends || []; a.requests = a.requests || []; a.blocked = a.blocked || []; a.recentPlayers = a.recentPlayers || [];
  a.messages = a.messages || {}; a.unreadDm = a.unreadDm || {}; a.presence = a.presence || 'online';
  a.tracked = a.tracked || [];
  a.equipped.showcase = a.equipped.showcase || [];
  a.equipped.emotes = a.equipped.emotes || [];
  // Cosmetics every account starts with, added since it was made (Match conclusion effects).
  for (const u of PG.UNLOCKABLES) if (u.source.type === 'default' && !a.unlocks.includes(u.id)) a.unlocks.push(u.id);
  a.equipped.finale = a.equipped.finale || 'finale-leaves';
  a.equipped.announcer = a.equipped.announcer || 'announcer-warden';
  a.equipped.decor = a.equipped.decor || 'decor-none';
  if (!a.unlocks.includes('decor-none')) a.unlocks.push('decor-none');
  a.favorites = a.favorites || [];
  a.onboarding = a.onboarding || { stage: 'welcome', starterClaimed: false, tutorialDone: false };
  a.lastFormat = a.lastFormat || '1v1';
  a.preferredFormats = a.preferredFormats || ['1v1'];
  a.tutorial = a.tutorial || null;
  a.lessons = a.lessons || {};
  a.helpSeen = a.helpSeen || {};
  a.radio = a.radio || { owned: [], progress: {}, favorites: [], playlists: [], listened: [], recent: [], follow: true };
  a.radio.bookmarks = a.radio.bookmarks || {};
  a.radio.queue = a.radio.queue || [];
  a.deletedDecks = (a.deletedDecks || []).filter((d) => Date.now() - d.deleted < 7 * 864e5);
  a.tournaments = a.tournaments || [];
  // Ratings move into the current season (a soft adjustment when a season has ended).
  for (const f of Object.keys(a.rating || {})) if (a.rating[f]) PG.rollSeason(a.rating[f]);
  a.friendCode = a.friendCode || ('KW-' + (hashString(a.id) % 1e6).toString().padStart(6, '0'));
  for (const d of a.decks) { d.favorite = !!d.favorite; d.stats = d.stats || { matches: 0, wins: 0 }; d.versions = d.versions || []; }
}

export const acct = () => A;
export const settings = () => S;
// The public part of the Player Card (GDD 17.18): what other players may see in a match.
// Never collection, decks, currencies or account identifiers.
export function publicCard(a = A) {
  const rk = {};
  for (const [f, r] of Object.entries(a.rating || {})) if (r && r.games) rk[f] = Math.round(r.r);
  return {
    level: PG.playerLevel(a.xp || 0).level,
    featured: (a.affiliation && a.affiliation.identity) || null,
    faction: (a.affiliation && a.affiliation.faction) || null,
    showcase: ((a.equipped && a.equipped.showcase) || []).slice(0, 4),
    rating: rk,
    career: careerTotals(a),
  };
}
// Lifetime public-match totals and Awards earned (2.1), for the visitor's career snapshot.
export function careerTotals(a = A) {
  const out = { matches: 0, wins: 0, draws: 0, awards: 0 };
  for (const m of ['quick', 'competitive', 'tournament']) { const b = a.stats && a.stats.byMode && a.stats.byMode[m]; if (b) { out.matches += b.matches || 0; out.wins += b.wins || 0; out.draws += b.draws || 0; } }
  for (const st of Object.values(a.awards || {})) if (st && st.tier > 0) out.awards++;
  return out;
}
export function on(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit(what) { for (const f of [...subs]) try { f(what); } catch (e) { console.error(e); } }
// When each onboarding stage was first reached, kept on this account only (nothing is sent
// anywhere): completion time and where an introduction stopped can be read from it (GDD 19.7 / 19.8).
function stampStage() {
  const o = A && A.onboarding;
  if (!o) return;
  const t = o.times || (o.times = {});
  if (!t[o.stage]) t[o.stage] = Date.now();
}
export function save(what = 'account') {
  stampStage();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 120);
  emit(what);
}
let wiping = false;
export function saveNow() {
  clearTimeout(saveTimer);
  if (wiping) return;
  try { localStorage.setItem(AKEY, JSON.stringify(A)); localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) { console.warn('Could not save', e); }
}
window.addEventListener('beforeunload', saveNow);
// Reset all data on this device: account, collection, decks, progress, settings, saved match,
// drafts, notices, the match archive and kept game files. Nothing is saved again before the page
// reloads into a brand-new account. Accounts held by a game server are not affected.
export async function resetAllData() {
  wiping = true;
  clearTimeout(saveTimer);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('atitt') || k.startsWith('titt.')) localStorage.removeItem(k); } catch {}
  try { sessionStorage.clear(); } catch {}
  await new Promise((res) => { try { const rq = indexedDB.deleteDatabase('atitt-archive'); rq.onsuccess = rq.onerror = rq.onblocked = () => res(); } catch { res(); } });
  try { if (typeof caches !== 'undefined') for (const k of await caches.keys()) if (/atitt/i.test(k)) await caches.delete(k); } catch {}
  location.hash = '';
  location.reload();
}
// Mutate the account and persist. fn(acct) -> result
export function mutate(fn, what = 'account') { const r = fn(A); save(what); return r; }

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
// key may be a path inside the group ('notify.friends').
export function setSetting(group, key, value) {
  const path = String(key).split('.');
  let o = S[group];
  for (const k of path.slice(0, -1)) o = o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {};
  o[path[path.length - 1]] = value;
  applySettings();
  save('settings');
}
// The motion level now, for code that draws its own animation (14.14).
export const motionLevel = () => (S && S.accessibility && S.accessibility.motion) || 'standard';
export function getSetting(group, key) {
  let o = S[group];
  for (const k of String(key).split('.')) o = o == null ? undefined : o[k];
  return o;
}
export function applySettings() {
  const b = document.body;
  if (!b) return;
  const a11y = S.accessibility, ui = S.interface;
  // Motion (14.14): reduced shortens animations; minimal also drops celebrations and ambient motion.
  a11y.reducedMotion = a11y.motion === 'reduced' || a11y.motion === 'minimal';
  b.classList.toggle('reduced-motion', !!a11y.reducedMotion);
  b.classList.toggle('minimal-motion', a11y.motion === 'minimal');
  b.classList.toggle('high-contrast', !!a11y.highContrast);
  b.classList.toggle('flash-safe', !!a11y.flashReduction);
  b.classList.toggle('patterns', !!a11y.colorPatterns);
  b.classList.toggle('reduce-cosmetic', !!a11y.reduceCosmetic);
  b.classList.toggle('no-ui-anim', !ui.uiAnimations);
  for (const m of ['protan', 'deutan', 'tritan', 'mono']) b.classList.toggle('cvd-' + m, a11y.colorVision === m);
  b.dataset.captionSize = a11y.captionSize;
  b.dataset.captionBg = a11y.captionBg;
  b.dataset.preview = ui.previewSize;
  document.documentElement.style.setProperty('--text-scale', ui.textScale);
  document.documentElement.style.setProperty('--ui-scale', ui.uiScale);
  const au = S.audio;
  setVolumes({ master: au.master, music: au.music, audiobooks: au.audiobooks, podcast: au.podcast, effects: au.effects, interface: au.interface, ambience: au.ambience, announcer: au.announcer, emotes: au.emotes });
  setMuted(au.muted);
  setAudioPrefs({ duck: au.duck, bgAudio: S.general.bgAudio, outputDevice: au.outputDevice });
  for (const f of [...settingsHooks]) try { f(S); } catch (e) { console.error(e); }
}
// Modules that act on settings (audio output, background behaviour, language) register here.
const settingsHooks = new Set();
export function onSettings(fn) { settingsHooks.add(fn); return () => settingsHooks.delete(fn); }
export function resetSettings() { S = migrateSettings(structuredClone(DEFAULT_SETTINGS)); applySettings(); save('settings'); }

// ---------------------------------------------------------------------------
// Account-level helpers
// ---------------------------------------------------------------------------
export function rename(name) {
  name = String(name || '').trim().slice(0, 20);
  if (name.length < 2) return false;
  mutate((a) => { a.name = name; });
  return true;
}
export function exportAccount() { return JSON.stringify({ app: 'atitt', v: 1, account: A, settings: S }); }
export function importAccount(json) {
  const o = JSON.parse(json);
  if (!o || !o.account || !o.account.v) throw new Error('That file is not an account export.');
  A = o.account; migrate(A);
  if (o.settings) S = migrateSettings(mergeDeep(structuredClone(DEFAULT_SETTINGS), o.settings));
  applySettings(); saveNow(); emit('account');
}
export function resetAccount() {
  A = PG.newAccount({ name: 'Wanderer' });
  migrate(A);
  saveNow(); emit('account');
}

// What each pulled card means for the collection, worked out before the cards are added and in
// reveal order (GDD 8.2.2): the first lifetime copy (New), the first copy in a palette never held
// (New palette), a copy of a card already owned (Duplicate), a card owned before and since
// recycled (Reacquired), and Gold-or-higher copies, which arrive protected.
export function acquisitionTags(cards, a = A) {
  const seen = {};
  return cards.map((c) => {
    let s = seen[c.id];
    if (!s) {
      const e = a.collection[c.id];
      s = seen[c.id] = { n: e ? e.n : 0, ever: !!e, v: new Set([...Object.keys((e && e.vseen) || {}), ...Object.keys((e && e.variants) || {})]) };
    }
    const d = getCard(c.id);
    const v = c.variant == null ? originalVid(c.id) : String(c.variant).startsWith('KIT') ? c.variant : legacyVariant(c.id, c.variant);
    const info = variantInfo(v);
    const t = { isNew: !s.ever, newPalette: s.ever && !s.v.has(v), duplicate: s.n > 0, reacquired: s.ever && s.n === 0, protected: !!d && C.RARITY_RANK[d.rarity] >= C.RARITY_RANK[C.PROTECTED_RARITY], eventPalette: !!info && info.category === 'Event', wish: wishMatch(c.id, v, a) };
    s.ever = true; s.n++; s.v.add(v);
    return t;
  });
}

// Does a pulled card answer a wishlist entry: the card in any palette, or that exact palette?
export function wishMatch(id, vid, a = A) {
  // A wishlist names a card (any palette) by its card id, or one exact palette by its Variant ID.
  return (a.wishlist || []).some((w) => w === id || w === vid);
}
// New copies for the account: each one an individual copy, Level 1, in its exact variant.
// Gold-or-higher copies arrive favourited (7.10.2); that is done as each copy is issued.
// src names the acquisition (pack, starter, reward, redeem…); origin 'P' marks cards from a
// physical product.
export function grantCards(list, lines = [], { src = 'pack', origin = 'D' } = {}) {
  const made = [];
  for (const c of list) {
    const before = PG.owned(A, c.id);
    const everOwned = !!A.collection[c.id];
    made.push(...PG.addCard(A, c.id, c.n || 1, c.variant ?? null, false, null, { src: c.src || src, origin: c.origin || origin, sn: c.sn ?? null }));
    const card = getCard(c.id);
    if (!everOwned) A.newCards[c.id] = Date.now();
    if (before === 0) lines.push(card.name);
  }
  PG.checkAwards(A);
  lines.copies = made;
  return lines;
}
export function markSeen(id) { if (A.newCards[id]) { delete A.newCards[id]; save(); } }
export function markAllSeen() { A.newCards = {}; save(); }
export function discoveryState(id) { return A.collection[id] ? 'obtained' : A.discoveries[id] ? 'encountered' : 'undiscovered'; }
// Record public encounters (GDD 9.13). Returns the ids that are genuinely new.
// The ledger keeps the first eligible encounter's time; a card obtained before it was
// met holds true until then, and meeting it later records the date without a new
// discovery (owned cards are already fully unlocked).
export function recordEncounters(ids) {
  const fresh = [];
  let changed = false;
  for (const id of new Set(ids)) {
    const c = getCard(id);
    if (!c || c.token || typeof A.discoveries[id] === 'number') continue;
    if (!A.discoveries[id] && !A.collection[id]) fresh.push(id);
    A.discoveries[id] = Date.now();
    changed = true;
  }
  if (changed) save();
  return fresh;
}

// ---------------------------------------------------------------------------
// Introduction results (GDD 19.6): kept on the account until the results screen has shown
// them, so closing the game at the end of the introduction does not lose the discovery summary.
// ---------------------------------------------------------------------------
export function keepIntroResults(out) {
  const keep = JSON.parse(JSON.stringify({ ...out, archiveId: null, newMail: [] }));
  mutate((a) => { a.onboarding.results = { ...keep, seen: false }; }, 'onboarding');
}
export function pendingIntroResults() {
  const r = A.onboarding && A.onboarding.results;
  return r && !r.seen ? r : null;
}
export function introResultsSeen() {
  const r = A.onboarding && A.onboarding.results;
  if (r && !r.seen) { r.seen = true; save('onboarding'); }
}

// ---------------------------------------------------------------------------
// Starter deck (GDD 19.3): one permanent grant claimed through the Mailbox.
// ---------------------------------------------------------------------------
export function claimStarter(mailId) {
  if (A.onboarding.starterClaimed) {
    const m = A.mailbox.find((x) => x.id === mailId);
    if (m) { m.claimed = true; m.read = true; }
    save();
    return null;
  }
  const seed = hashString(A.id + ':starter');
  const cards = starterDeck(seed);
  const lines = [];
  grantCards(Object.entries(cards).map(([id, n]) => ({ id, n })), lines, { src: 'intro' });
  const deck = newDeckRecord('Starter Deck', cards, { cover: coverFor(cards), starter: true });
  A.decks.unshift(deck);
  A.activeDeck = deck.id;
  A.onboarding.starterClaimed = true;
  if (A.onboarding.stage === 'welcome') A.onboarding.stage = 'claimed';
  const m = A.mailbox.find((x) => x.id === mailId) || A.mailbox.find((x) => x.rewards.some((r) => r.kind === 'starter'));
  if (m) { m.claimed = true; m.read = true; }
  PG.checkAwards(A);
  save();
  return deck;
}

// ---------------------------------------------------------------------------
// Decks
// ---------------------------------------------------------------------------
export function newDeckRecord(name, cards = {}, extra = {}) {
  return { id: 'deck-' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name, cards: { ...cards }, cover: extra.cover || null, favorite: false, created: Date.now(), updated: Date.now(), stats: { matches: 0, wins: 0 }, versions: [], notes: '', ...extra };
}
export function coverFor(cards) {
  const ids = Object.keys(cards).map(getCard).filter((c) => c && c.type === 'Identity');
  ids.sort((a, b) => C.RARITY_RANK[b.rarity] - C.RARITY_RANK[a.rarity] || (cards[b.id] - cards[a.id]));
  return ids[0] ? ids[0].id : null;
}
export function getDeck(id) { return A.decks.find((d) => d.id === id) || null; }
// Gameplay cosmetics a deck uses (GDD 2.2, 7.2.1): the account's equipped defaults, except where
// the deck overrides one with an item the player still owns.
export const DECK_COSMETIC_KINDS = ['cardBack', 'board', 'decor', 'finale'];
export function deckCosmetics(deck, a = A) {
  const out = {};
  for (const k of DECK_COSMETIC_KINDS) {
    const o = deck && deck.cosmetics && deck.cosmetics[k];
    out[k] = o && a.unlocks.includes(o) ? o : a.equipped[k] || null;
  }
  return out;
}
// The folders the player has filed decks into, in name order.
export const deckFolders = (a = A) => [...new Set(a.decks.map((d) => d.folder).filter(Boolean))].sort((x, y) => x.localeCompare(y));
export const deckById = getDeck;
// A saved deck as the engine takes it (7.10.7, 18.28): each slot names the exact copy the deck
// resolves to and its variant. Cards the player does not own enough copies of stay plain ids
// (ordinary play checks ownership before this point).
export function deckEntries(deck) {
  const r = CP.resolveDeck(A, deck);
  const out = r.slots.map((s) => ({ id: s.id, copy: s.uid, v: s.v }));
  for (const m of r.missing) for (let i = m.have; i < m.need; i++) out.push(m.id);
  return out;
}
// Saving never keeps cards the player does not own, nor more copies than they own (the same
// copies may be shared by any number of decks). lastTrim reports what the last save left out.
export let lastTrim = [];
export const trimNote = () => {
  const n = lastTrim.reduce((a, c) => a + c.n, 0);
  return n ? ` ${n} card${n === 1 ? '' : 's'} you don't own ${n === 1 ? 'was' : 'were'} left out.` : '';
};
export function saveDeck(deck) {
  const own = ownedOnly(deck.cards, A.collection);
  lastTrim = own.cut;
  deck.cards = own.cards;
  if (deck.copies) for (const id of Object.keys(deck.copies)) { if (!deck.cards[id]) delete deck.copies[id]; else deck.copies[id] = deck.copies[id].slice(0, deck.cards[id]); }
  const i = A.decks.findIndex((d) => d.id === deck.id);
  deck.updated = Date.now();
  if (i >= 0) {
    const prev = A.decks[i];
    if (JSON.stringify(prev.cards) !== JSON.stringify(deck.cards)) {
      // The rules version is kept apart from the revision itself (7.2.2).
      deck.versions = [{ at: prev.updated, cards: prev.cards, name: prev.name, rules: C.RULES_VERSION }, ...(prev.versions || [])].slice(0, 8);
    }
    A.decks[i] = deck;
  } else A.decks.unshift(deck);
  if (!deck.cover) deck.cover = coverFor(deck.cards);
  save();
  return deck;
}
// Deletion keeps a 7-day recovery period (GDD 7.2).
export function deleteDeck(id) {
  const d = getDeck(id);
  if (!d) return;
  A.decks = A.decks.filter((x) => x.id !== id);
  A.deletedDecks.unshift({ ...d, deleted: Date.now() });
  if (A.activeDeck === id) A.activeDeck = A.decks[0] ? A.decks[0].id : null;
  save();
}
export function restoreDeck(id) {
  const d = A.deletedDecks.find((x) => x.id === id);
  if (!d) return null;
  A.deletedDecks = A.deletedDecks.filter((x) => x.id !== id);
  delete d.deleted;
  A.decks.unshift(d);
  save();
  return d;
}
export function deckLegal(deck) { return validateDeck(deck.cards, A.collection); }
export function playableDecks() { return A.decks.filter((d) => deckLegal(d).ok); }
export function setActiveDeck(id) { A.activeDeck = id; save(); }
export function activeDeck() { return getDeck(A.activeDeck) || A.decks[0] || null; }
export function encodeDeck(deck) {
  const body = Object.entries(deck.cards).filter(([, n]) => n > 0).map(([id, n]) => `${id.replace('KF-', '')}x${n}`).join('.');
  return `ATITT1:${encodeURIComponent(deck.name)}:${body}`;
}
export function decodeDeck(code) {
  const m = /^ATITT1:([^:]*):([\d.x]+)$/.exec(String(code || '').trim());
  if (!m) throw new Error('That is not a deck code.');
  const cards = {};
  for (const part of m[2].split('.')) {
    const [num, n] = part.split('x');
    const id = 'KF-' + num.padStart(3, '0');
    if (!getCard(id)) throw new Error('Unknown card ' + id);
    cards[id] = Math.min(C.COPY_LIMIT, (cards[id] || 0) + Number(n || 1));
  }
  return { name: decodeURIComponent(m[1] || 'Imported Deck').slice(0, 30), cards };
}
// Tolerant import (GDD 7.5.2): every part of a code that can be read becomes a draft, and the
// rest is explained instead of discarding the deck.
export function decodeDeckLoose(code) {
  const s = String(code || '').trim();
  const problems = [];
  let name = 'Imported Deck', body = s;
  const m = /^ATITT1:([^:]*):([\s\S]*)$/.exec(s);
  if (m) {
    try { name = decodeURIComponent(m[1]) || name; } catch { name = m[1] || name; problems.push('The deck name could not be read in full.'); }
    body = m[2];
  } else problems.push('The code does not start with ATITT1: and may be incomplete; every card that could be read was kept.');
  const cards = {};
  for (const part of body.split(/[\s.,;]+/).filter(Boolean)) {
    const p = /^(?:KF-)?(\d{1,3})(?:x(\d{1,3}))?$/i.exec(part);
    if (!p) { problems.push(`Could not read “${part.slice(0, 24)}”.`); continue; }
    const id = 'KF-' + p[1].padStart(3, '0');
    const c = getCard(id);
    if (!c || c.token) { problems.push(`Unknown card ${id}.`); continue; }
    const n = p[2] == null ? 1 : Number(p[2]);
    if (!n) continue;
    const total = (cards[id] || 0) + n;
    if (total > C.COPY_LIMIT) problems.push(`${c.name}: ${total} copies in the code, ${C.COPY_LIMIT} kept.`);
    cards[id] = Math.min(C.COPY_LIMIT, total);
  }
  if (!Object.keys(cards).length) throw new Error('That is not a deck code.');
  return { name: name.slice(0, 30), cards, problems: [...new Set(problems)] };
}

// ---------------------------------------------------------------------------
// Shop (GDD 8). Every purchase is a single transaction applied once.
// ---------------------------------------------------------------------------
export const PACKS = {
  standard: { id: 'standard', name: 'Knots In Thoughts Booster Pack', icon: '🌳', price: PG.PRICES.standardPack, desc: 'Twelve cards: three Identities, one of each other card type, two Flex slots and a final Gold-or-higher Wildcard.', css: 'linear-gradient(160deg,#1e4a30,#0f2418 60%,#d8b25a)' },
  event: { id: 'event', name: 'Event Booster Pack', icon: '🏮', price: PG.PRICES.eventPack, desc: 'Twelve cards with the same slots and odds as the named-set booster. Half of its cards that have one arrive in this event\'s own palette, which no other booster carries.', css: 'linear-gradient(160deg,#4a2a10,#1d1207 60%,#f6d68c)', event: true },
  // Retired (v0.65 8.1: no themed or collector booster categories). Not sold; unopened ones open.
  themed: { id: 'themed', name: 'Themed Booster', icon: '🪶', price: PG.PRICES.themedPack, desc: 'A retired booster whose Identity slots favour one Faction.', css: 'linear-gradient(160deg,#3b2a5e,#1a1433 60%,#b48cff)', themed: true, retired: true },
  collector: { id: 'collector', name: 'Collector Booster', icon: '💎', price: PG.PRICES.collectorPack, desc: 'A retired booster. It now opens as a standard booster: foil belongs to Infinite cards alone.', css: 'linear-gradient(160deg,#0f2d3d,#06131a 55%,#6fe3ff)', retired: true },
};
// Inventory keys: standard, event:<theme>, and the retired themed:<Faction> and collector.
export function packKey(kind, sub) { return kind === 'themed' ? 'themed:' + (sub || C.FACTIONS[0]) : kind === 'event' ? 'event:' + sub : kind; }
export function packLabel(key) {
  const [kind, f] = key.split(':');
  const P = PACKS[kind];
  if (!P) return key;
  return f ? `${P.name} · ${kind === 'event' && EVENT_THEMES[f] ? EVENT_THEMES[f].name : f}` : P.name;
}
// The boosters on sale now: the named-set booster, and the Event Booster Pack of each running event.
export function saleBoosters(now = Date.now()) {
  return [{ P: PACKS.standard, key: 'standard' }, ...activePackEvents(now).map((t) => ({ P: PACKS.event, key: 'event:' + t, theme: t }))];
}
export const packTheme = (key) => (String(key).startsWith('event:') ? String(key).slice(6) : null);
// The wallet (GDD 13.6.5, G.4): one-way conversion out of Pieces of Godhead, under a quote the
// player confirmed and a transaction id, and All of Creation tokens bought with Pieces of Godhead.
export const convertQuote = (to, n) => W.convertQuote(A, to, n);
export function convertCurrency(quote, tx) {
  const r = W.convert(A, quote, { tx });
  if (r.ok && !r.repeated) save();
  return r;
}
// Codex knowledge purchases (9.23).
export const knowledgeQuote = (scope) => KN.entryQuote(A, scope);
export function buyKnowledge(quote, tx) {
  const r = KN.buyEntries(A, quote, { tx });
  if (r.ok && !r.repeated) { A.purchases.unshift({ at: r.at, what: r.name.replace(/^the /, 'The '), price: r.price, product: 'knowledge:' + r.ids.join(',') }); save(); }
  return r;
}
// Each purchase carries its own transaction id: retrying one never buys twice (G.4).
export function buyTokens(n = 1, tx = null) {
  n = Math.max(1, Math.min(20, n | 0));
  const done = A.tokenTx || (A.tokenTx = []);
  if (tx && done.includes(tx)) return true;
  const price = { godhead: W.TOKEN_PRICE.godhead * n };
  if (!PG.pay(A, price, n === 1 ? 'All of Creation token' : `${n} All of Creation tokens`)) return false;
  W.credit(A, 'creation', n, 'Token purchase', { ref: tx });
  A.purchases.unshift({ at: Date.now(), what: `${n} × All of Creation`, price, product: 'token:creation' });
  if (tx) { done.unshift(tx); if (done.length > 50) done.length = 50; }
  save();
  return true;
}
// The Wishing Well (Appendix G): quotes, the draft, Make a Wish and the reveal record.
export const wellQuote = (type, prefs) => WL.quote(A, { type, prefs });
export function makeWish(quote, tx) {
  const r = WL.commit(A, quote, { tx });
  if (r.ok && !r.again) save();
  return r;
}
// Drafts, reveal marks and analytics counters persist without redrawing the screen.
const quietSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 120); };
export function saveWellDraft(draft) { WL.saveDraft(A, draft); quietSave(); }
export function wellSeen(tx) { if (WL.markSeen(A, tx)) quietSave(); }
export function wellTrack(ev) { WL.track(A, ev); quietSave(); }
// Spending controls (GDD 8.6): see PG.setSpending.
export const spendingState = () => ({ ...PG.spending(A), spent: PG.spentRecently(A) });
export function setSpending(change) { const r = PG.setSpending(A, change); save(); return r; }
export function spendProblem(price) {
  const why = PG.spendBlocked(A, price);
  if (why === 'paused') return 'Purchases are paused on this account. Shop → Purchases → Spending controls.';
  if (why.startsWith('limit:')) {
    const k = why.slice(6), c = PG.CURRENCY[k], s = PG.spending(A);
    return `This would go over your limit of ${s.limit[k]} ${c.name} in seven days: ${PG.spentRecently(A)[k]} spent so far.`;
  }
  if (PG.canAfford(A, price)) return '';
  const short = W.priceParts(price).filter(([k, n]) => W.available(A, k) < n).map(([k]) => PG.CURRENCY[k].name);
  return short.length ? `Not enough ${short.join(' or ')}.` : 'Not enough currency.';
}
export function buyPack(kind, sub, n = 1) {
  const p = PACKS[kind];
  const key = packKey(kind, sub);
  if (!p || p.retired || !onSale(`pack:${key}`)) return false;
  if (kind === 'event' && !EVENT_THEMES[sub]) return false;
  const price = Object.fromEntries(W.priceParts(p.price).map(([k, v]) => [k, v * n]));
  if (!PG.pay(A, price, `${n} × ${packLabel(key)}`)) return false;
  A.inventory.packs[key] = (A.inventory.packs[key] || 0) + n;
  A.purchases.unshift({ at: Date.now(), what: `${n} × ${packLabel(key)}`, price });
  save();
  return true;
}
// The Archive (GDD 8.13): retired Event Booster Packs and starter decks for Pieces of Godhead.
export const ARCHIVE_SOURCES = () => [...EVENT_PACK_THEMES.map((t) => 'pack:event:' + t), ...PRACTICE_DECKS.map((d) => 'starter:' + d.id)];
export const archiveProducts = (now = Date.now()) => archiveKeys(ARCHIVE_SOURCES(), now);
export const rotationSoon = (now = Date.now()) => upcomingRotation(ARCHIVE_SOURCES(), now);
export function buyArchive(key, n = 1) {
  if (!inArchive(key)) return false;
  if (key.startsWith('pack:event:')) {
    n = Math.max(1, Math.min(10, n | 0));
    const t = key.slice(11);
    if (!EVENT_THEMES[t]) return false;
    const price = { godhead: PG.PRICES.archivePack.godhead * n };
    if (!PG.pay(A, price, `Archive: ${n} × ${packLabel('event:' + t)}`)) return false;
    A.inventory.packs['event:' + t] = (A.inventory.packs['event:' + t] || 0) + n;
    A.purchases.unshift({ at: Date.now(), what: `Archive: ${n} × ${packLabel('event:' + t)}`, price, product: key });
    save();
    return true;
  }
  const id = key.slice(8), d = PRACTICE_DECKS.find((x) => x.id === id);
  if (!d || A.purchases.some((p) => p.product === key || p.product === 'archive:' + key)) return false;
  if (!PG.pay(A, PG.PRICES.archiveStarter, `Archive: starter deck ${d.name}`)) return false;
  const cards = practiceDeck(id);
  grantCards(Object.entries(cards).map(([cid, k]) => ({ id: cid, n: k })), [], { src: 'starter' });
  A.decks.unshift(newDeckRecord(d.name, cards, { cover: coverFor(cards) }));
  A.purchases.unshift({ at: Date.now(), what: `Archive: starter deck ${d.name}`, price: PG.PRICES.archiveStarter, product: 'archive:' + key });
  save();
  return true;
}
// Bulk opening (GDD 8.8): every unopened pack of the given keys (all common packs when none are
// given), one at a time through openPack, with consolidated pulls. Returns the pulls and the
// number of packs opened.
// Collection completion (GDD 8.2.2, 9.5): lifetime-acquired Identities of each faction, and
// every card of the region. Pack results celebrate a faction collection completed and each
// quarter of the region reached, not every copy.
export function collectionMarks(a = A) {
  const factions = {}, region = { have: 0, total: 0 };
  for (const c of allCards()) {
    if (c.token) continue;
    region.total++; if (a.collection[c.id]) region.have++;
    if (c.type !== 'Identity' || !c.faction) continue;
    const f = factions[c.faction] || (factions[c.faction] = { have: 0, total: 0 });
    f.total++; if (a.collection[c.id]) f.have++;
  }
  return { factions, region };
}
export const REGION_MARKS = [25, 50, 75, 100];
export function completionsBetween(before, after) {
  const out = [];
  for (const [f, x] of Object.entries(after.factions)) {
    const b = before.factions[f];
    if (x.total && x.have >= x.total && (!b || b.have < b.total)) out.push({ kind: 'faction', name: f, total: x.total });
  }
  const pct = (r) => (r.total ? (100 * r.have) / r.total : 0);
  const p0 = pct(before.region), p1 = pct(after.region);
  const hit = REGION_MARKS.filter((m) => p0 < m && p1 >= m).pop();
  if (hit) out.push({ kind: 'region', name: C.SET.region, pct: hit, have: after.region.have, total: after.region.total });
  return out;
}
export function openAllPacks(keys = null) {
  const list = keys || Object.keys(A.inventory.packs);
  const pulls = []; let opened = 0;
  const before = collectionMarks();
  for (const key of list) {
    while (A.inventory.packs[key] > 0) {
      const p = openPack(key);
      if (!p) break;
      opened++;
      pulls.push(...p.map((c) => ({ ...c, pack: key })));
    }
  }
  if (opened) pulls.completed = completionsBetween(before, collectionMarks());
  return { pulls, opened };
}
export function openPack(key) {
  if (!A.inventory.packs[key]) return null;
  A.seq = (A.seq || 0) + 1;
  const rand = makeRng(hashString(`${A.id}:pack:${A.seq}:${Date.now()}`));
  const cards = openProduct(rand, key);
  A.inventory.packs[key]--;
  if (!A.inventory.packs[key]) delete A.inventory.packs[key];
  const tags = acquisitionTags(cards);
  const before = collectionMarks();
  const got = grantCards(cards.map((c) => ({ id: c.id, n: 1, variant: c.variant })), [], { src: 'pack' }).copies;
  const pulls = cards.map((c, i) => ({ ...c, ...tags[i], uid: got[i] ? got[i].uid : null, sn: got[i] ? got[i].sn : null }));
  pulls.completed = completionsBetween(before, collectionMarks());
  recordOpening(A, { product: key, label: packLabel(key), cards: got.map((cp) => (cp ? { id: cp.id, v: cp.v, uid: cp.uid, pid: CP.copyPublicId(cp) } : null)) });
  PG.bump(A, 'packsOpened', 1);
  PG.checkAwards(A);
  save();
  return pulls;
}
// Unopened packs of every kind: the common ones by product, and each exact pack from a code.
export const packCount = () => Object.values(A.inventory.packs).reduce((a, b) => a + b, 0) + A.inventory.exact.length;
// A pack redeemed from a code (GDD 8.11, 18.31): its exact cards, added once per claim, with the
// rules of any acquisition (Gold-or-higher copies protected, discovery, Awards). A booster counts
// as an opened pack; a starter deck is also saved as a deck. Returns the pulls, or null when this
// claim's cards were added already.
export function grantExact(claim, product, cards) {
  const book = A.packCodes;
  const drop = () => { A.inventory.exact = A.inventory.exact.filter((x) => x.claim !== claim); };
  if (book.granted[claim]) { drop(); save(); return null; }
  const info = productInfo(product);
  const list = (Array.isArray(cards) ? cards : []).filter((c) => c && getCard(c.id) && !getCard(c.id).token).map((c) => ({ id: c.id, variant: c.variant == null ? null : String(c.variant).startsWith('KIT') ? c.variant : legacyVariant(c.id, c.variant), sn: Number.isInteger(c.sn) ? c.sn : null, foil: isHolo(c.id) }));
  const tags = acquisitionTags(list);
  const before = collectionMarks();
  const got = grantCards(list.map((c) => ({ id: c.id, n: 1, variant: c.variant, sn: c.sn })), [], { src: 'redeem', origin: 'P' }).copies;
  const booster = !!info && info.kind === 'booster';
  const completed = completionsBetween(before, collectionMarks());
  const pulls = list.map((c, i) => { const d = getCard(c.id); return { ...c, rarity: d.rarity, type: d.type, slot: booster && i === list.length - 1 ? 'Wildcard' : null, ...tags[i], uid: got[i] ? got[i].uid : null, sn: got[i] ? got[i].sn : c.sn }; });
  pulls.completed = completed;
  if (booster) PG.bump(A, 'packsOpened', 1);
  if (info && info.kind === 'deck' && list.length) {
    const comp = {};
    for (const c of list) comp[c.id] = (comp[c.id] || 0) + 1;
    const d = PRACTICE_DECKS.find((x) => x.id === info.deck);
    A.decks.unshift(newDeckRecord(d ? d.name : info.name, comp, { cover: coverFor(comp) }));
  }
  book.granted[claim] = Date.now();
  recordOpening(A, { product: info ? info.key : product, label: info ? info.name : String(product), claim, cards: got.map((cp) => (cp ? { id: cp.id, v: cp.v, uid: cp.uid, pid: CP.copyPublicId(cp) } : null)), now: book.granted[claim] });
  const r = book.receipts.find((x) => x.claim === claim);
  if (r) { r.opened = book.granted[claim]; r.cards = list; }
  drop();
  PG.checkAwards(A);
  save();
  return pulls;
}
export function buyStarterProduct(id) {
  const d = PRACTICE_DECKS.find((x) => x.id === id);
  if (!d || A.purchases.some((p) => p.product === 'starter:' + id) || !onSale('starter:' + id)) return null;
  if (!PG.pay(A, PG.PRICES.starterDeck, `Starter deck: ${d.name}`)) return null;
  const cards = practiceDeck(id);
  grantCards(Object.entries(cards).map(([cid, n]) => ({ id: cid, n })), [], { src: 'starter' });
  const deck = newDeckRecord(d.name, cards, { cover: coverFor(cards) });
  A.decks.unshift(deck);
  A.purchases.unshift({ at: Date.now(), what: `Starter deck: ${d.name}`, price: PG.PRICES.starterDeck, product: 'starter:' + id });
  save();
  return deck;
}
export function buyMedia(item) {
  const price = item.source && item.source.price;
  if (!price || A.radio.owned.includes(item.id) || !onSale(`audio:${item.id}`)) return false;
  if (!PG.pay(A, price, `Audio: ${item.title}`)) return false;
  A.radio.owned.push(item.id);
  if (item.tracks) for (const t of item.tracks) if (!A.radio.owned.includes(t)) A.radio.owned.push(t);
  A.purchases.unshift({ at: Date.now(), what: item.title, price });
  save();
  return true;
}
export function buyCosmetic(id) { const ok = PG.buyUnlockable(A, id); if (ok) { const u = PG.unlockable(id); A.purchases.unshift({ at: Date.now(), what: u.name, price: u.source.price, product: `cos:${id}` }); save(); } return ok; }
// A collection's bundle (GDD 8.3): every item it can still sell this account, at the
// owned-adjusted price the player confirmed (expect). { ok, quote, why } (see catalog.buyBundle).
export function buyBundle(id, expect) {
  const r = K.buyBundle(A, id, expect);
  if (r.ok) {
    const c = collection(id);
    A.purchases.unshift({ at: Date.now(), what: `Collection: ${c.name} (${r.quote.buy.length} items)`, price: r.quote.price, product: `bundle:${id}`, items: r.quote.buy.map((i) => i.key) });
    save();
  }
  return r;
}

// Redeem Code (GDD 8.11). Placeholder codes for the prototype.
export const CODES = {
  KNOTWOOD: { label: 'One Knotwood Forest Booster', apply: (a) => { a.inventory.packs.standard = (a.inventory.packs.standard || 0) + 1; } },
  LANTERNROAD: { label: '200 Condensed Context', apply: (a) => { W.credit(a, 'context', 200, 'Redeem Code'); } },
  ACORNFALL: { label: '1,000 Fabric of Reality', apply: (a) => { W.credit(a, 'fabric', 1000, 'Redeem Code'); } },
  TEARSUITE: { label: 'The Tear Suite album', apply: (a) => { for (const id of ['al-tear', 't-tear1', 't-tear2', 't-tear3', 't-tear4', 't-tear5']) if (!a.radio.owned.includes(id)) a.radio.owned.push(id); } },
};
export function redeem(code) {
  const k = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const c = CODES[k];
  if (!c) return { ok: false, msg: 'That code is not valid.' };
  if (A.redeemed.includes(k)) return { ok: false, msg: 'This account has already redeemed that code.' };
  c.apply(A);
  A.redeemed.push(k);
  PG.mail(A, { from: 'Redeem Code', subject: `Code redeemed: ${k}`, body: `${c.label} has been added to your account.` });
  save();
  return { ok: true, msg: `${c.label} added.` };
}

// Quests (GDD 13.5): rotations, one free daily replacement, one Bingo square a board.
export function refreshQuests() {
  const S = A.quests || {};
  const keys = [S.dayKey, S.weekKey, S.seasonKey, (S.log || [])[0] && S.log[0].at, (S.log || []).length].join('|');
  PG.refreshQuests(A);
  // A Competitive season that has ended sends its rewards once (21.6.2).
  const seasons = PG.grantSeasonRewards(A);
  const T = A.quests;
  if (seasons.length) save();
  else if ([T.dayKey, T.weekKey, T.seasonKey, (T.log || [])[0] && T.log[0].at, (T.log || []).length].join('|') !== keys) save('quests');
}
// Quest templates the game server's operator has switched off (13.5.7: emergency disable).
export function setQuestsOff(ids) { QS.setDisabledTemplates(Array.isArray(ids) ? ids : []); refreshQuests(); }
export function replaceQuest(uid) { return !!mutate((a) => PG.replaceQuest(a, uid), 'quests'); }
export function replaceBingoSquare(boardKey, idx) { return !!mutate((a) => PG.replaceBingoSquare(a, boardKey, idx), 'quests'); }
// A step in a seasonal format (shared/questSeason.js): fn(acct, res, now). Returns { out, report }.
export function seasonStep(fn) { return mutate((a) => PG.seasonStep(a, fn), 'quests'); }

export function unreadMail() { return A.mailbox.filter((m) => !m.read || (!m.claimed && m.rewards.length)).length; }
export function levelInfo() { return PG.playerLevel(A.xp); }
export { deckSize, deckTypeCounts };
