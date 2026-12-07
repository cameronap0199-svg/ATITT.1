// Progression, quests, Awards, unlockables and economy (GDD 02.5, 09.7, 13).
// Pure functions over a plain JSON account record, shared by the offline client and the
// server. All numbers are the GDD's provisional values and are expected to be retuned.

import { allCards, getCard, CARD_IDS } from './cards/index.js';
import { makeRng, hashString } from './rng.js';
import { newAiRecord } from './opponents.js';
import { RADIO_FREE, mediaUnlocksAtLevel, QUEST_MEDIA, mediaById } from './radio.js';
import * as C from './constants.js';

// ---------------------------------------------------------------------------
// Currencies (GDD 13.6). Final names are open; these are placeholders.
// ---------------------------------------------------------------------------
export const CURRENCY = {
  lesser: { id: 'lesser', name: 'Acorns', icon: '🌰', desc: 'The common currency: quests, player levels and card milestones.' },
  primary: { id: 'primary', name: 'Tearstones', icon: '💠', desc: 'The scarce currency: weekly quests, 25-level milestones and Awards.' },
};
export const PRICES = {
  standardPack: { lesser: 500 }, themedPack: { lesser: 750 }, collectorPack: { primary: 100 }, starterDeck: { lesser: 2500 },
  portrait: { lesser: 300 }, banner: { lesser: 750 }, cardBack: { lesser: 1000 }, frame: { lesser: 900 }, title: { lesser: 400 },
  animated: { primary: 200 }, board: { primary: 300 }, menuBg: { primary: 250 }, audiobook: { primary: 150 }, album: { primary: 100 },
};
// Manual recycling refunds by mechanical rarity (GDD 13.6.1), lesser currency per copy.
export const RECYCLE = { Base: 5, Bronze: 10, Silver: 20, Gold: 40, Crystal: 75, Void: 150, Infinite: 300 };
export const START_CURRENCY = { lesser: 1500, primary: 60 };

// ---------------------------------------------------------------------------
// Player level (13.4): 250 XP per level forever.
// ---------------------------------------------------------------------------
export const PLAYER_XP_PER_LEVEL = 250;
export const PLAYER_XP = { match: 100, win: 25, daily: 100, weekly: 500, seasonal: 800 };
export function playerLevel(xp) {
  return { level: 1 + Math.floor(xp / PLAYER_XP_PER_LEVEL), into: xp % PLAYER_XP_PER_LEVEL, need: PLAYER_XP_PER_LEVEL };
}
export function playerStamp(level) { return Math.floor(level / 25) * 25; } // upgrades every 25 levels
export function levelReward(level) {
  const r = { lesser: 100 };
  if (level % 25 === 0) { r.primary = 50; r.unlock = `emblem-player-${Math.min(level, 500)}`; }
  if (level % 100 === 0) { r.primary = (r.primary || 0) + 100; r.unlock2 = 'title-centurion'; }
  return r;
}

// ---------------------------------------------------------------------------
// Card XP (13.2/13.3). Level 1..100; XP to next = 4 + floor((L-1)/5).
// ---------------------------------------------------------------------------
export const CARD_XP = {
  Identity: { base: 50, bonus: [10, 10], win: 10, cap: 80 },
  Zone: { base: 65, bonus: [10, 10], win: 10, cap: 95 },
  Structure: { base: 65, bonus: [15, 10], win: 10, cap: 100 },
  Equipment: { base: 75, bonus: [15, 10], win: 10, cap: 110 },
  Consumable: { base: 95, bonus: [10], win: 10, cap: 115 },
  Action: { base: 95, bonus: [10], win: 10, cap: 115 },
  Event: { base: 120, bonus: [10], win: 10, cap: 140 },
};
export const CARD_MAX_LEVEL = 100;
export const cardXpToNext = (L) => 4 + Math.floor((L - 1) / 5);
const CARD_CUM = (() => { const a = [0, 0]; for (let L = 1; L < CARD_MAX_LEVEL; L++) a[L + 1] = a[L] + cardXpToNext(L); return a; })();
export const CARD_XP_TOTAL = CARD_CUM[CARD_MAX_LEVEL]; // 1,327
export function cardLevel(xp = 0) {
  let L = 1;
  while (L < CARD_MAX_LEVEL && xp >= CARD_CUM[L + 1]) L++;
  if (L >= CARD_MAX_LEVEL) return { level: CARD_MAX_LEVEL, into: 0, need: 0, max: true };
  return { level: L, into: xp - CARD_CUM[L], need: cardXpToNext(L), max: false };
}
export function cardStamp(level) { return level >= 100 ? 100 : level >= 75 ? 75 : level >= 50 ? 50 : level >= 25 ? 25 : 0; }
// Early card levels come quickly (a first match takes a card past several five-level
// marks), so ordinary milestones are small celebrations; stamps carry the real rewards.
// GDD 13.6 warns about over-issuing currency from 5,600 milestone events: retune here.
export function cardMilestoneReward(level) {
  if (level % 25 === 0) return { primary: { 25: 3, 50: 5, 75: 8, 100: 15 }[level], stamp: level, cosmetic: level === 100 };
  if (level % 5 === 0) return { lesser: 5 };
  return null;
}
export function cardXpForMatch(type, { used, contrib = 0, won }) {
  const t = CARD_XP[type];
  if (!t || !used) return 0;
  let xp = t.base;
  for (let i = 0; i < Math.min(contrib, t.bonus.length); i++) xp += t.bonus[i];
  if (won) xp += t.win;
  return Math.min(t.cap, xp);
}

// ---------------------------------------------------------------------------
// Unlockables catalog (09.7). source: default | level | award | shop | quest | mastery | collection
// ---------------------------------------------------------------------------
const P = (id, name, icon, source, extra = {}) => ({ id, kind: 'portrait', name, icon, source, ...extra });
export const UNLOCKABLES = [
  // Portraits
  P('portrait-acorn', 'Acorn', '🌰', { type: 'default' }),
  P('portrait-fox', 'Lantern Fox', '🦊', { type: 'default' }),
  P('portrait-owl', 'Night Owl', '🦉', { type: 'default' }),
  P('portrait-toad', 'Bog Toad', '🐸', { type: 'level', level: 3 }),
  P('portrait-moth', 'Moon Moth', '🦋', { type: 'level', level: 6 }),
  P('portrait-badger', 'Badger Warden', '🦡', { type: 'level', level: 10 }),
  P('portrait-hare', 'Swift Hare', '🐇', { type: 'shop', price: PRICES.portrait }),
  P('portrait-otter', 'River Otter', '🦦', { type: 'shop', price: PRICES.portrait }),
  P('portrait-bat', 'Hollow Bat', '🦇', { type: 'shop', price: PRICES.portrait }),
  P('portrait-wolf', 'Grey Wolf', '🐺', { type: 'award', award: 'CR04', tier: 1 }),
  P('portrait-stag', 'Antlered Stag', '🦌', { type: 'award', award: 'GP09', tier: 1 }),
  P('portrait-beetle', 'Burl Beetle', '🪲', { type: 'award', award: 'GP13', tier: 1 }),
  P('portrait-mushroom', 'Glowcap', '🍄', { type: 'quest' }),
  P('portrait-candle', 'Wick Keeper', '🕯️', { type: 'quest' }),
  P('portrait-gear', 'Knot-Bot', '⚙️', { type: 'collection', faction: 'Knot-Bot' }),
  P('portrait-skull', 'Ghoul', '💀', { type: 'collection', faction: 'Ghoul' }),
  P('portrait-feather', 'Feathered', '🪶', { type: 'collection', faction: 'Feathered' }),
  P('portrait-moon', 'Tear Moon', '🌙', { type: 'level', level: 25 }),
  P('portrait-eye', 'The Watcher', '👁️', { type: 'award', award: 'CL09', tier: 1 }),
  P('portrait-dragon', 'Old Wyrm', '🐉', { type: 'shop', price: PRICES.animated, animated: true }),
  // Banners (CSS gradients)
  { id: 'banner-dusk', kind: 'banner', name: 'Dusk Canopy', css: 'linear-gradient(120deg,#1d1530,#3a2350 55%,#7b3f5e)', source: { type: 'default' } },
  { id: 'banner-moss', kind: 'banner', name: 'Mossbed', css: 'linear-gradient(120deg,#0f2418,#244d32 60%,#5d8a4a)', source: { type: 'default' } },
  { id: 'banner-ember', kind: 'banner', name: 'Ember Road', css: 'linear-gradient(120deg,#2a0f0a,#7a2f12 60%,#e08a2e)', source: { type: 'level', level: 5 } },
  { id: 'banner-mist', kind: 'banner', name: 'Morning Mist', css: 'linear-gradient(120deg,#1e2a36,#5a7186 60%,#c9d6df)', source: { type: 'shop', price: PRICES.banner } },
  { id: 'banner-brass', kind: 'banner', name: 'Brassworks', css: 'linear-gradient(120deg,#2b1d0e,#8a6326 55%,#e7c46a)', source: { type: 'shop', price: PRICES.banner } },
  { id: 'banner-void', kind: 'banner', name: 'The Tear', css: 'radial-gradient(circle at 70% 50%,#c86bff,#3b0d5c 40%,#08030f)', source: { type: 'award', award: 'GP07', tier: 2 } },
  { id: 'banner-career', kind: 'banner', name: 'Career', css: 'linear-gradient(120deg,#1a1a1a,#4a3b1a 60%,#d4af37)', source: { type: 'award', award: 'CR03', tier: 3 } },
  { id: 'banner-traveler', kind: 'banner', name: 'Traveler', css: 'linear-gradient(120deg,#102030,#2f5d73 60%,#9fd3c7)', source: { type: 'award', award: 'GP08', tier: 2 } },
  { id: 'banner-bestiary', kind: 'banner', name: 'Bestiary', css: 'linear-gradient(120deg,#13200f,#43612a 50%,#c2a35a)', source: { type: 'award', award: 'CL10', tier: 1 } },
  { id: 'banner-aurora', kind: 'banner', name: 'Aurora of the Tear', css: 'linear-gradient(120deg,#05101e,#13506b 35%,#3fd1a0 60%,#9b59d0)', source: { type: 'quest' }, animated: true },
  // Card backs
  { id: 'back-knotwood', kind: 'cardBack', name: 'Knotwood', pattern: 'knot', colors: ['#2c1d12', '#8c5a2b'], source: { type: 'default' } },
  { id: 'back-ember', kind: 'cardBack', name: 'Ember', pattern: 'ember', colors: ['#2a0b06', '#e0682b'], source: { type: 'level', level: 8 } },
  { id: 'back-moonlit', kind: 'cardBack', name: 'Moonlit', pattern: 'moon', colors: ['#0d1430', '#a9b8ff'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'back-brass', kind: 'cardBack', name: 'Brass Gearwork', pattern: 'gear', colors: ['#1f160b', '#d9a84a'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'back-mire', kind: 'cardBack', name: 'Mire', pattern: 'mire', colors: ['#0b1a14', '#4fa37a'], source: { type: 'quest' } },
  { id: 'back-retaliation', kind: 'cardBack', name: 'Reprisal', pattern: 'thorn', colors: ['#1a0610', '#c23a5a'], source: { type: 'award', award: 'GP02', tier: 3 } },
  { id: 'back-tear', kind: 'cardBack', name: 'Through the Tear', pattern: 'tear', colors: ['#09030f', '#c86bff'], source: { type: 'shop', price: PRICES.animated }, animated: true },
  // Frames
  { id: 'frame-none', kind: 'frame', name: 'Plain', css: '#3a3330', source: { type: 'default' } },
  { id: 'frame-bark', kind: 'frame', name: 'Bark', css: '#6b4a2b', source: { type: 'default' } },
  { id: 'frame-silver', kind: 'frame', name: 'Silverleaf', css: '#b8c4cc', source: { type: 'level', level: 15 } },
  { id: 'frame-gold', kind: 'frame', name: 'Gilded', css: '#d4af37', source: { type: 'level', level: 50 } },
  { id: 'frame-ruin', kind: 'frame', name: 'Ruin', css: '#8a1f1f', source: { type: 'award', award: 'GP03', tier: 3 } },
  { id: 'frame-ashes', kind: 'frame', name: 'From the Ashes', css: '#e0682b', source: { type: 'award', award: 'GP26', tier: 1 } },
  { id: 'frame-founder', kind: 'frame', name: 'Founder', css: '#9b59d0', source: { type: 'award', award: 'SP01', tier: 1 } },
  { id: 'frame-thorn', kind: 'frame', name: 'Thornwreath', css: '#4fa37a', source: { type: 'shop', price: PRICES.frame } },
  // Titles
  { id: 'title-wanderer', kind: 'title', name: 'Wanderer', source: { type: 'default' } },
  { id: 'title-forager', kind: 'title', name: 'Forager', source: { type: 'level', level: 4 } },
  { id: 'title-warden', kind: 'title', name: 'Warden of the Lanes', source: { type: 'level', level: 12 } },
  { id: 'title-harvester', kind: 'title', name: 'Harvester', source: { type: 'award', award: 'GP01', tier: 4 } },
  { id: 'title-builder', kind: 'title', name: 'Master Builder', source: { type: 'award', award: 'GP13', tier: 4 } },
  { id: 'title-dominion', kind: 'title', name: 'Dominion', source: { type: 'award', award: 'GP12', tier: 1 } },
  { id: 'title-preservation', kind: 'title', name: 'Preserver', source: { type: 'award', award: 'GP04', tier: 4 } },
  { id: 'title-veteran', kind: 'title', name: 'The Veteran', source: { type: 'award', award: 'CR03', tier: 5 } },
  { id: 'title-versatile', kind: 'title', name: 'The Versatile', source: { type: 'award', award: 'CR10', tier: 1 } },
  { id: 'title-last-stand', kind: 'title', name: 'Last Stand', source: { type: 'award', award: 'GP26', tier: 1 } },
  { id: 'title-archivist', kind: 'title', name: 'Archivist of Knotwood', source: { type: 'award', award: 'CL09', tier: 1 } },
  { id: 'title-radio', kind: 'title', name: 'Late-Night Listener', source: { type: 'quest' } },
  { id: 'title-centurion', kind: 'title', name: 'Centurion', source: { type: 'level', level: 100 } },
  { id: 'title-bookworm', kind: 'title', name: 'Bookworm', source: { type: 'shop', price: PRICES.title } },
  // Battlefields and menu backgrounds
  { id: 'board-knotwood', kind: 'board', name: 'Knotwood Floor', theme: 'forest', source: { type: 'default' } },
  { id: 'board-mire', kind: 'board', name: 'Gloamfen Mire', theme: 'mire', source: { type: 'shop', price: PRICES.board } },
  { id: 'board-ember', kind: 'board', name: 'Emberfall', theme: 'ember', source: { type: 'level', level: 20 } },
  { id: 'board-moon', kind: 'board', name: 'Moonlit Clearing', theme: 'moon', source: { type: 'quest' } },
  { id: 'board-legend', kind: 'board', name: 'Legend of Knotwood', theme: 'legend', source: { type: 'award', award: 'MR09', tier: 5 } },
  { id: 'menu-canopy', kind: 'menuBg', name: 'Canopy at Dusk', theme: 'canopy', source: { type: 'default' } },
  { id: 'menu-fireflies', kind: 'menuBg', name: 'Firefly Hollow', theme: 'fireflies', source: { type: 'level', level: 7 } },
  { id: 'menu-tear', kind: 'menuBg', name: 'Under the Tear', theme: 'tear', source: { type: 'shop', price: PRICES.menuBg } },
  { id: 'menu-snow', kind: 'menuBg', name: 'First Snow', theme: 'snow', source: { type: 'quest' } },
  // Emotes (in-match, quick and friendly only)
  { id: 'emote-wave', kind: 'emote', name: 'Wave', icon: '👋', source: { type: 'default' } },
  { id: 'emote-gg', kind: 'emote', name: 'Good game', icon: '🤝', source: { type: 'default' } },
  { id: 'emote-think', kind: 'emote', name: 'Hmm…', icon: '🤔', source: { type: 'default' } },
  { id: 'emote-wow', kind: 'emote', name: 'Wow', icon: '😮', source: { type: 'level', level: 2 } },
  { id: 'emote-leaf', kind: 'emote', name: 'Falling leaf', icon: '🍂', source: { type: 'quest' } },
  { id: 'emote-tea', kind: 'emote', name: 'Tea break', icon: '🍵', source: { type: 'shop', price: { lesser: 200 } } },
];
export const UNLOCK_KINDS = { portrait: 'Portraits', banner: 'Banners', cardBack: 'Card backs', frame: 'Frames', title: 'Titles', board: 'Battlefields', menuBg: 'Menu backgrounds', emote: 'Emotes', emblem: 'Emblems' };
export const unlockable = (id) => UNLOCKABLES.find((u) => u.id === id) || null;

// ---------------------------------------------------------------------------
// Awards (02.5). Stable IDs; working names. Counters come from match summaries.
// thresholds are cumulative; reward per tier (currency and/or unlock).
// ---------------------------------------------------------------------------
const A = (id, cat, name, desc, counter, tiers, reward = {}, x = {}) => ({ id, cat, name, desc, counter, tiers, reward, ...x });
export const AWARDS = [
  A('CR01', 'Career', 'The Beginning', 'Complete your first eligible match.', 'matches', [1], { primary: 10 }),
  A('CR02', 'Career', 'First Blood', 'Win your first eligible match.', 'wins', [1], { primary: 10 }),
  A('CR03', 'Career', 'A Familiar Face', 'Complete {n} matches.', 'matches', [10, 50, 100, 500, 1000], { lesser: 150 }),
  A('CR04', 'Career', 'Unwavering', 'Win {n} matches.', 'wins', [10, 50, 100, 250, 500], { lesser: 200 }),
  A('CR05', 'Career', 'A Thousand Battles', 'Win 1,000 matches.', 'wins', [1000], { primary: 200 }),
  A('CR06', 'Career', 'One Against One', 'Complete {n} 1v1 matches.', 'matches_1v1', [10, 50, 100], { lesser: 150 }),
  A('CR07', 'Career', 'Strength in Unity', 'Complete {n} 2v2 matches.', 'matches_2v2', [10, 50, 100], { lesser: 150 }),
  A('CR08', 'Career', 'Everyone Is an Enemy', 'Complete {n} Free-for-All matches.', 'matches_ffa4', [10, 50, 100], { lesser: 150 }),
  A('CR09', 'Career', 'Last One Standing', 'Win {n} Free-for-All matches.', 'wins_ffa4', [10, 50, 100], { lesser: 250 }),
  A('CR10', 'Career', 'The Versatile', 'Win at least 10 matches in each of 1v1, 2v2 and Free-for-All.', 'versatile', [10], { primary: 50 }),
  A('GP01', 'Gameplay', 'The Harvester', 'Defeat {n} opposing Identities.', 'kills', [10, 100, 500, 1000], { lesser: 150 }),
  A('GP02', 'Gameplay', 'Reprisal', 'Retaliate {n} times.', 'retaliations', [5, 25, 100, 250], { lesser: 150 }),
  A('GP03', 'Gameplay', 'Ruin Incarnate', 'Inflict {n} BP damage.', 'damage', [10000, 100000, 1000000, 10000000], { lesser: 200 }),
  A('GP04', 'Gameplay', 'Preservation', 'Restore {n} friendly BP through card effects.', 'healed', [5000, 50000, 250000, 1000000], { lesser: 200 }),
  A('GP05', 'Gameplay', 'Mind Over Matter', 'Resolve {n} activated Identity abilities.', 'abilities', [100, 500, 2500, 10000], { lesser: 150 }),
  A('GP07', 'Gameplay', 'Beyond the Void', 'Cross the Void into opposing territory in {n} matches.', 'voidCross', [1, 25, 100, 500], { lesser: 150 }),
  A('GP08', 'Gameplay', 'The Wanderer', 'Move friendly Identities {n} tiles.', 'tiles', [100, 1000, 10000, 50000], { lesser: 150 }),
  A('GP09', 'Gameplay', 'The Conqueror', 'Capture {n} opposing Lanes.', 'captures', [1, 25, 100, 500], { lesser: 200 }),
  A('GP11', 'Gameplay', 'Home Is Sacred', 'Win {n} matches without losing a Home Lane.', 'homeSafeWins', [1, 10, 50], { lesser: 200 }),
  A('GP12', 'Gameplay', 'Dominion', 'Control six Lanes at once.', 'maxLanes', [6], { primary: 40 }),
  A('GP13', 'Gameplay', 'Master Builder', 'Construct {n} Structures.', 'builds', [10, 100, 500, 1000], { lesser: 150 }),
  A('GP14', 'Gameplay', 'Demolitionist', 'Destroy {n} opposing Structures.', 'structKills', [10, 50, 250, 1000], { lesser: 200 }),
  A('GP19', 'Gameplay', 'Armed to Survive', 'Attach {n} Equipment Cards.', 'equips', [10, 100, 500, 1000], { lesser: 120 }),
  A('GP20', 'Gameplay', 'Prepared for Anything', 'Use {n} Consumable Cards.', 'consumables', [10, 100, 500, 1000], { lesser: 120 }),
  A('GP21', 'Gameplay', 'A Calculated Move', 'Resolve {n} Action Cards.', 'actions', [10, 100, 500, 1000], { lesser: 120 }),
  A('GP22', 'Gameplay', 'Change of Circumstance', 'Resolve {n} Event Cards.', 'events', [10, 50, 250, 500], { lesser: 120 }),
  A('GP24', 'Gameplay', 'Jack of All Trades', 'Use all seven Card Types in one match and win.', 'sevenTypesWin', [1], { primary: 30 }),
  A('GP26', 'Gameplay', 'Last Stand', 'Win a 1v1 after having no Structures and exactly one Identity.', 'lastStand', [1], { primary: 40 }, { hidden: true }),
  A('GP29', 'Gameplay', 'Strange Bedfellows', 'Win with Identities from at least five factions.', 'fiveFactionWins', [1], { primary: 25 }),
  A('GP36', 'Gameplay', 'Brothers in Arms', 'Win your first 2v2 match.', 'wins_2v2', [1], { lesser: 200 }),
  A('GP37', 'Gameplay', 'United We Stand', 'Win {n} 2v2 matches.', 'wins_2v2', [10, 50, 100], { lesser: 250 }),
  A('GP43', 'Gameplay', 'Less Is More', 'Win with a legal 60-card deck.', 'wins60', [1], { lesser: 100 }),
  A('GP44', 'Gameplay', 'The Grand Design', 'Win with a legal 120-card deck.', 'wins120', [1], { primary: 25 }),
  A('GP50', 'Gameplay', 'The Underdog', 'Defeat a Hard or Extremely hard opponent.', 'underdog', [1, 10, 50], { primary: 20 }, { hidden: true }),
  A('CP01', 'Competitive', 'The Challenger', 'Complete your first Competitive match.', 'compMatches', [1], { lesser: 200 }),
  A('CP02', 'Competitive', 'A Worthy Opponent', 'Win your first Competitive match.', 'compWins', [1], { primary: 20 }),
  A('CP03', 'Competitive', 'Proven', 'Win {n} Competitive matches.', 'compWins', [10, 50, 100, 500], { primary: 25 }),
  A('CL01', 'Collection', 'The Collector', 'Own {n} distinct cards.', 'distinct', [25, 100, 250], { lesser: 200 }),
  A('CL02', 'Collection', 'The Naturalist', 'Own {n} distinct Identities.', 'distinctIdentities', [10, 50], { lesser: 200 }),
  A('CL03', 'Collection', 'Sevenfold', 'Own at least one card of every Card Type.', 'sevenTypes', [7], { lesser: 150 }),
  A('CL04', 'Collection', 'A Spectrum of Wonders', 'Own at least one card of each of the seven rarities.', 'sevenRarities', [7], { primary: 50 }),
  A('CL05', 'Collection', 'Into Infinity', 'Acquire your first Infinite Identity.', 'infinite', [1], { primary: 50 }),
  A('CL06', 'Collection', 'A Different Face', 'Own two cosmetic variations of one card.', 'variantPairs', [1], { lesser: 150 }),
  A('CL08', 'Collection', 'Student of Knotwood', 'Own {n}% of the Knotwood set.', 'setPct', [25, 50, 75], { primary: 30 }),
  A('CL09', 'Collection', 'Archivist of Knotwood', 'Own all 280 Knotwood cards.', 'distinct', [280], { primary: 300 }),
  A('CL10', 'Collection', 'The Complete Bestiary', 'Own all 85 Knotwood Identities.', 'distinctIdentities', [85], { primary: 150 }),
  A('SP01', 'Special', 'The First Generation', 'Complete a match during the launch event.', 'launchMatches', [1], { primary: 25 }),
];
// Faction mastery tracks (02.5 broader mastery): qualifying matches with the faction's Identities.
export const FACTION_TRACKS = {
  Feathered: 'Children of the Sky', Pelted: 'Fur and Fang', Scaled: 'Cold Blood', Artho: 'Many Legs',
  'Knot-Bot': 'Brass Hearts', Ghoul: 'Restless Dead', Unnatural: 'Things That Should Not Be', Character: 'Folk of Knotwood',
};
export const MASTERY_TIERS = [25, 75, 150, 300, 500];
export const MASTERY_NAMES = ['Initiate', 'Adherent', 'Devotee', 'Paragon', 'Legend'];
for (const [f, name] of Object.entries(FACTION_TRACKS)) {
  AWARDS.push(A('MF-' + f, 'Mastery', name, `Play {n} qualifying matches with ${f} Identities.`, 'faction_' + f, MASTERY_TIERS, { lesser: 200 }));
}
AWARDS.push(A('MR09', 'Mastery', 'Legend of Knotwood', 'Play {n} qualifying matches in the Knotwood Forest region.', 'region_knotwood', MASTERY_TIERS, { lesser: 250 }));
export const awardById = (id) => AWARDS.find((a) => a.id === id) || null;

// ---------------------------------------------------------------------------
// Quests (13.5). Deterministic rotation from day/week keys; auto-complete; rewards are
// delivered to the Mailbox. Daily: three short objectives. Weekly: three larger ones.
// ---------------------------------------------------------------------------
const QD = (id, text, counter, n, extra = {}) => ({ id, text, counter, n, ...extra });
export const QUEST_POOL = {
  daily: [
    QD('d-play', 'Complete {n} matches', 'matches', 2),
    QD('d-win', 'Win a match', 'wins', 1),
    QD('d-summon', 'Summon {n} Identities', 'summons', 6),
    QD('d-build', 'Build {n} Structures', 'builds', 3),
    QD('d-zone', 'Place {n} Zones', 'zones', 3),
    QD('d-kill', 'Defeat {n} opposing Identities', 'kills', 5),
    QD('d-dmg', 'Deal {n} damage', 'damage', 4000),
    QD('d-heal', 'Restore {n} BP', 'healed', 800),
    QD('d-action', 'Resolve {n} Action Cards', 'actions', 3),
    QD('d-event', 'Resolve {n} Event Cards', 'events', 2),
    QD('d-equip', 'Attach {n} Equipment Cards', 'equips', 3),
    QD('d-cons', 'Use {n} Consumable Cards', 'consumables', 2),
    QD('d-retal', 'Retaliate {n} times', 'retaliations', 3),
    QD('d-tiles', 'Move Identities {n} tiles', 'tiles', 60),
    QD('d-listen', 'Listen to a Radio track or chapter', 'listens', 1, { media: true }),
    QD('d-codex', 'Read {n} Codex entries', 'codexReads', 3),
  ],
  weekly: [
    QD('w-wins', 'Win {n} matches', 'wins', 5),
    QD('w-play', 'Complete {n} matches', 'matches', 10),
    QD('w-struct', 'Destroy {n} opposing Structures', 'structKills', 8),
    QD('w-capture', 'Capture {n} opposing Lanes', 'captures', 3),
    QD('w-abil', 'Resolve {n} Identity abilities', 'abilities', 60),
    QD('w-2v2', 'Complete {n} 2v2 matches', 'matches_2v2', 2),
    QD('w-ffa', 'Complete {n} Free-for-All matches', 'matches_ffa4', 2),
    QD('w-kills', 'Defeat {n} opposing Identities', 'kills', 30),
    QD('w-cards', 'Resolve {n} Action or Event Cards', 'tactics', 15),
    QD('w-pack', 'Open {n} booster packs', 'packsOpened', 2),
    QD('w-listen', 'Listen to {n} Radio items', 'listens', 4, { media: true }),
  ],
  seasonal: [
    QD('s-wins', 'Season of the Tear: win {n} matches', 'wins', 40),
    QD('s-bestiary', 'Season of the Tear: own {n} distinct Identities', 'distinctIdentities', 40, { absolute: true }),
    QD('s-listen', 'Season of the Tear: finish the audiobook "The Lantern Road"', 'book-lantern-road', 1, { media: true }),
  ],
};
export const QUEST_REWARD = {
  daily: { lesser: 150, xp: PLAYER_XP.daily },
  weekly: { lesser: 400, primary: 30, xp: PLAYER_XP.weekly },
  seasonal: { primary: 120, xp: PLAYER_XP.seasonal },
};
// Occasional cosmetic rewards that only quests grant.
const QUEST_COSMETICS = UNLOCKABLES.filter((u) => u.source.type === 'quest').map((u) => u.id);

export function dayKey(t = Date.now()) { const d = new Date(t); return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`; }
export function weekKey(t = Date.now()) { const d = new Date(t); const start = Date.UTC(d.getUTCFullYear(), 0, 1); return `${d.getUTCFullYear()}-W${Math.floor((t - start) / (7 * 864e5))}`; }
export function seasonKey(t = Date.now()) { const d = new Date(t); return `${d.getUTCFullYear()}-S${Math.floor(d.getUTCMonth() / 3) + 1}`; }

function rollQuests(kind, key, n, salt) {
  const rand = makeRng(hashString(`${kind}:${key}:${salt}`));
  const pool = rand.shuffle([...QUEST_POOL[kind]]);
  return pool.slice(0, n).map((q, i) => {
    const reward = { ...QUEST_REWARD[kind] };
    if (kind !== 'daily' && i === 0 && QUEST_COSMETICS.length) reward.unlock = QUEST_COSMETICS[Math.floor(rand() * QUEST_COSMETICS.length)];
    if (kind !== 'daily' && i === 1 && QUEST_MEDIA.length) reward.audio = [QUEST_MEDIA[Math.floor(rand() * QUEST_MEDIA.length)]];
    return { uid: `${kind}:${key}:${q.id}`, id: q.id, kind, text: q.text.replace('{n}', q.n.toLocaleString('en')), counter: q.counter, n: q.n, absolute: !!q.absolute, progress: 0, done: false, reward };
  });
}
// Refresh rotations; unfinished quests simply expire (no attendance requirement).
export function refreshQuests(acct, t = Date.now()) {
  const q = acct.quests;
  const dk = dayKey(t), wk = weekKey(t), sk = seasonKey(t);
  if (q.dayKey !== dk) { q.daily = rollQuests('daily', dk, 3, acct.id); q.dayKey = dk; }
  if (q.weekKey !== wk) { q.weekly = rollQuests('weekly', wk, 3, acct.id); q.weekKey = wk; }
  if (q.seasonKey !== sk) { q.seasonal = rollQuests('seasonal', sk, 3, acct.id); q.seasonKey = sk; }
  return acct;
}
export function allQuests(acct) { return [...acct.quests.daily, ...acct.quests.weekly, ...acct.quests.seasonal]; }

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
export function newAccount({ name = 'Wanderer', id = null, now = Date.now() } = {}) {
  const acct = {
    v: 1,
    id: id || 'acct-' + hashString(name + ':' + now).toString(36),
    name, created: now,
    xp: 0,
    currency: { ...START_CURRENCY },
    collection: {},       // cardId -> { n, variants: { v: n }, foil: n, fav: false, protect: 0, acquired: t }
    cardXp: {},           // cardId -> xp
    decks: [],            // saved decks
    activeDeck: null,
    unlocks: UNLOCKABLES.filter((u) => u.source.type === 'default').map((u) => u.id),
    equipped: { portrait: 'portrait-acorn', banner: 'banner-dusk', cardBack: 'back-knotwood', frame: 'frame-bark', title: 'title-wanderer', board: 'board-knotwood', menuBg: 'menu-canopy', emotes: ['emote-wave', 'emote-gg', 'emote-think'], showcase: [] },
    awards: {},           // id -> { tier, at: [] }
    tracked: [],          // up to three tracked Awards
    counters: {},         // lifetime counters
    quests: { daily: [], weekly: [], seasonal: [] },
    mailbox: [],
    history: [],
    discoveries: {},      // mechanical discovery from public encounters (09.12)
    codexRead: {},
    wishlist: [],
    ai: newAiRecord(),
    rating: Object.fromEntries(C.FORMAT_IDS.map((f) => [f, { r: 1000, peak: 1000, games: 0, season: seasonKey(now) }])),
    onboarding: { stage: 'welcome', starterClaimed: false, tutorialDone: false },
    radio: { owned: [...RADIO_FREE], progress: {}, favorites: [], playlists: [], listened: [], recent: [], follow: true },
    friends: [], requests: [], blocked: [], recentPlayers: [],
    stats: { byMode: {}, cards: {} },
    seq: 0,
  };
  refreshQuests(acct, now);
  mail(acct, {
    from: 'The Knotwood Post', subject: 'Welcome to A Tear in the Trinity',
    body: 'A starter deck is waiting for you. Claim it to begin, then open Decks to look it over before your first match.',
    rewards: [{ kind: 'starter' }], pinned: true, now,
  });
  return acct;
}

export function mail(acct, { from = 'The Knotwood Post', subject, body = '', rewards = [], pinned = false, now = Date.now() }) {
  const m = { id: 'm' + (++acct.seq) + '-' + now.toString(36), from, subject, body, at: now, read: false, rewards, claimed: false, pinned };
  acct.mailbox.unshift(m);
  if (acct.mailbox.length > 120) acct.mailbox = acct.mailbox.filter((x, i) => i < 100 || !x.claimed);
  return m;
}

// Grant a bundle of rewards immediately. Returns a list of human-readable lines.
export function grant(acct, r, lines = []) {
  if (!r) return lines;
  if (r.lesser) { acct.currency.lesser += r.lesser; lines.push(`${CURRENCY.lesser.icon} +${r.lesser} ${CURRENCY.lesser.name}`); }
  if (r.primary) { acct.currency.primary += r.primary; lines.push(`${CURRENCY.primary.icon} +${r.primary} ${CURRENCY.primary.name}`); }
  if (r.xp) addPlayerXp(acct, r.xp, lines);
  for (const u of [r.unlock, r.unlock2, ...(r.unlocks || [])]) if (u) unlock(acct, u, lines);
  if (r.cards) for (const c of r.cards) addCard(acct, c.id, c.n || 1, c.variant || 0, !!c.foil, lines);
  if (r.audio) for (const a of r.audio) grantMedia(acct, a, lines);
  return lines;
}
// Add Radio media (an album brings its tracks) to the account library.
export function grantMedia(acct, id, lines = []) {
  const m = mediaById(id);
  if (!m || acct.radio.owned.includes(id)) return false;
  acct.radio.owned.push(id);
  for (const t of m.tracks || []) if (!acct.radio.owned.includes(t)) acct.radio.owned.push(t);
  lines.push(`📻 ${m.title} added to your Radio library`);
  return true;
}
export function unlock(acct, id, lines = []) {
  if (acct.unlocks.includes(id)) return false;
  acct.unlocks.push(id);
  const u = unlockable(id);
  lines.push(`✨ Unlocked ${u ? u.name : id}`);
  return true;
}
export function addPlayerXp(acct, n, lines = []) {
  const before = playerLevel(acct.xp).level;
  acct.xp += n;
  const after = playerLevel(acct.xp).level;
  lines.push(`+${n} player XP`);
  for (let L = before + 1; L <= after; L++) {
    lines.push(`⬆ Player Level ${L}`);
    const r = levelReward(L);
    acct.currency.lesser += r.lesser;
    if (r.primary) acct.currency.primary += r.primary;
    for (const u of UNLOCKABLES) if (u.source.type === 'level' && u.source.level === L) unlock(acct, u.id, lines);
    if (r.unlock2) unlock(acct, r.unlock2, lines);
    for (const id of mediaUnlocksAtLevel(L)) grantMedia(acct, id, lines);
  }
  return after - before;
}
export function addCard(acct, id, n = 1, variant = 0, foil = false, lines = null) {
  const c = getCard(id);
  if (!c) return;
  const e = acct.collection[id] || (acct.collection[id] = { n: 0, variants: {}, foil: 0, fav: false, protect: 0, acquired: Date.now() });
  e.n += n;
  e.variants[variant] = (e.variants[variant] || 0) + n;
  if (foil) e.foil += n;
  acct.discoveries[id] = true; // acquisition unlocks mechanics and lore (09.13)
  if (lines) lines.push(`🃏 ${c.name}${n > 1 ? ' ×' + n : ''}`);
}
export function owned(acct, id) { return acct.collection[id] ? acct.collection[id].n : 0; }

// Collection-derived counters (absolute values, not increments).
export function collectionCounters(acct) {
  const ids = Object.keys(acct.collection).filter((id) => acct.collection[id].n > 0);
  const cards = ids.map(getCard).filter(Boolean);
  const types = new Set(cards.map((c) => c.type));
  const rar = new Set(cards.map((c) => c.rarity));
  const factions = {};
  for (const c of allCards()) if (c.type === 'Identity') { factions[c.faction] = factions[c.faction] || { total: 0, have: 0 }; factions[c.faction].total++; if (acct.collection[c.id] && acct.collection[c.id].n) factions[c.faction].have++; }
  return {
    distinct: ids.length,
    distinctIdentities: cards.filter((c) => c.type === 'Identity').length,
    sevenTypes: types.size,
    sevenRarities: rar.size,
    infinite: cards.filter((c) => c.rarity === 'Infinite').length,
    variantPairs: ids.filter((id) => Object.values(acct.collection[id].variants).filter((n) => n > 0).length >= 2).length,
    setPct: Math.floor((ids.length / CARD_IDS.length) * 100),
    factionsComplete: Object.values(factions).filter((f) => f.have === f.total).length,
  };
}

// Re-evaluate Awards against current counters; new tiers deliver rewards to the Mailbox.
// Current counter value behind an award (shared with the Profile's progress bars).
export function awardMeter(acct) {
  const col = collectionCounters(acct);
  const val = (k) => (k in col ? col[k] : acct.counters[k] || 0);
  return (a) => (a.counter === 'versatile' ? Math.min(val('wins_1v1'), val('wins_2v2'), val('wins_ffa4')) : val(a.counter));
}
export function checkAwards(acct, now = Date.now()) {
  const col = collectionCounters(acct);
  const val = (k) => (k in col ? col[k] : acct.counters[k] || 0);
  const earned = [];
  for (const a of AWARDS) {
    const st = acct.awards[a.id] || { tier: 0, at: [] };
    let v = val(a.counter);
    if (a.counter === 'versatile') v = Math.min(val('wins_1v1'), val('wins_2v2'), val('wins_ffa4'));
    while (st.tier < a.tiers.length && v >= a.tiers[st.tier]) {
      st.tier++;
      st.at.push(now);
      const reward = { ...a.reward };
      for (const u of UNLOCKABLES) if (u.source.type === 'award' && u.source.award === a.id && u.source.tier === st.tier) reward.unlocks = [...(reward.unlocks || []), u.id];
      earned.push({ id: a.id, name: a.name, tier: st.tier, of: a.tiers.length });
      mail(acct, { from: 'Awards', subject: `Award earned: ${a.name}${a.tiers.length > 1 ? ' ' + roman(st.tier) : ''}`, body: a.desc.replace('{n}', a.tiers[st.tier - 1].toLocaleString('en')), rewards: [reward], now });
    }
    acct.awards[a.id] = st;
  }
  // collection unlocks (portraits per completed faction)
  for (const u of UNLOCKABLES) {
    if (u.source.type !== 'collection' || acct.unlocks.includes(u.id)) continue;
    const ids = allCards().filter((c) => c.type === 'Identity' && c.faction === u.source.faction);
    if (ids.every((c) => owned(acct, c.id) > 0)) unlock(acct, u.id);
  }
  return earned;
}
export function roman(n) { return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][n] || String(n); }

// Bump a lifetime counter and progress any quest tracking it.
export function bump(acct, counter, n = 1, now = Date.now()) {
  if (!n) return;
  acct.counters[counter] = (acct.counters[counter] || 0) + n;
  progressQuests(acct, counter, n, now);
}
export function progressQuests(acct, counter, n, now = Date.now()) {
  refreshQuests(acct, now);
  const col = collectionCounters(acct);
  for (const q of allQuests(acct)) {
    if (q.done || q.counter !== counter) continue;
    q.progress = q.absolute ? (col[counter] != null ? col[counter] : q.progress + n) : q.progress + n;
    if (q.progress >= q.n) {
      q.progress = q.n;
      q.done = true;
      mail(acct, { from: 'Quests', subject: `Quest complete: ${q.text}`, body: `${q.kind[0].toUpperCase() + q.kind.slice(1)} quest reward.`, rewards: [q.reward], now });
    }
  }
}

export function claimMail(acct, id) {
  const m = acct.mailbox.find((x) => x.id === id);
  if (!m || m.claimed) return null;
  const lines = [];
  for (const r of m.rewards) {
    if (r.kind === 'starter') continue; // handled by the client flow (claimStarter)
    grant(acct, r, lines);
  }
  m.claimed = true;
  m.read = true;
  checkAwards(acct);
  return lines;
}
export function claimAll(acct) {
  const lines = [];
  for (const m of acct.mailbox) if (!m.claimed && m.rewards.length && !m.rewards.some((r) => r.kind === 'starter')) lines.push(...(claimMail(acct, m.id) || []));
  return lines;
}

// ---------------------------------------------------------------------------
// Match results -> progression. summary comes from summarizeMatch() below.
// ---------------------------------------------------------------------------
export function summarizeMatch(G, seat, meta = {}) {
  const s = G.s;
  const P = s.players[seat];
  const st = s.stats[seat];
  const res = s.result || {};
  const team = G.teamOf ? G.teamOf(seat) : P.team;
  const won = !!(res.winners && res.winners.some((q) => G.allied(q, seat)));
  const draw = !!res.draw;
  let placement = null;
  if (s.format === 'ffa4') {
    const order = s.players.map((x) => ({ i: x.idx, t: x.alive ? Infinity : x.elimTurn || 0 })).sort((a, b) => b.t - a.t);
    placement = 1 + order.findIndex((o) => o.i === seat);
  }
  const used = {};
  for (const [id, n] of Object.entries(st.cardsUsed)) used[id] = { used: n, contrib: st.contrib[id] || 0 };
  for (const [id, n] of Object.entries(st.contrib)) if (!used[id]) used[id] = { used: 0, contrib: n };
  const types = new Set(Object.keys(st.cardsUsed).map((id) => getCard(id)).filter(Boolean).map((c) => c.type));
  const factions = new Set(Object.keys(st.cardsUsed).map((id) => getCard(id)).filter((c) => c && c.type === 'Identity').map((c) => c.faction));
  let maxLanes = 0;
  for (const l of Object.values(s.lanes)) if (l.zone && l.zone.owner === seat) maxLanes++;
  return {
    id: meta.id || `match-${s.seed}-${s.turn}`,
    at: meta.at || Date.now(),
    mode: meta.mode || 'practice', format: s.format, eligible: !!meta.eligible,
    won, draw, noContest: !!res.noContest, placement, team,
    rounds: s.round, turns: s.turn, duration: meta.duration || 0,
    deckName: meta.deckName || 'Deck', deckList: P.deckList || meta.deckList || null, deckSize: meta.deckSize || null,
    opponents: meta.opponents || [], band: meta.band || null, aiSkill: meta.aiSkill,
    stats: { ...st, cardsUsed: undefined, contrib: undefined },
    used, sevenTypes: types.size === 7, factions: factions.size, maxLanes,
    voidCross: !!meta.voidCross, lastStand: !!meta.lastStand, homeSafe: !!meta.homeSafe,
    log: meta.log || null,
  };
}

export function applyMatch(acct, sum, now = Date.now()) {
  const lines = [];
  const cardLines = [];
  acct.history.unshift({
    id: sum.id, at: sum.at, mode: sum.mode, format: sum.format, won: sum.won, draw: sum.draw, noContest: sum.noContest,
    placement: sum.placement, rounds: sum.rounds, duration: sum.duration, deckName: sum.deckName, deckList: sum.deckList,
    opponents: sum.opponents, stats: sum.stats, saved: false, eligible: sum.eligible, log: sum.log,
  });
  if (acct.history.length > 200) acct.history = acct.history.filter((h, i) => i < 150 || h.saved);
  // Per-mode statistics are kept for every mode; progression only for eligible matches.
  const bm = acct.stats.byMode[sum.mode] || (acct.stats.byMode[sum.mode] = { matches: 0, wins: 0, losses: 0, draws: 0, time: 0, streak: 0, best: 0 });
  bm.matches++; bm.time += sum.duration || 0;
  if (sum.won) { bm.wins++; bm.streak++; bm.best = Math.max(bm.best, bm.streak); } else if (sum.draw) { bm.draws++; } else { bm.losses++; bm.streak = 0; }
  for (const [id, u] of Object.entries(sum.used)) {
    const cs = acct.stats.cards[id] || (acct.stats.cards[id] = { used: 0, matches: 0, wins: 0 });
    cs.used += u.used; cs.matches++; if (sum.won) cs.wins++;
  }
  if (!sum.eligible || sum.noContest) return { lines, cardLines, xp: 0 };
  // Player XP
  const xp = PLAYER_XP.match + (sum.won ? PLAYER_XP.win : 0);
  addPlayerXp(acct, xp, lines);
  // Card XP (once per mechanical card per match, capped by type)
  for (const [id, u] of Object.entries(sum.used)) {
    const c = getCard(id);
    if (!c) continue;
    const gain = cardXpForMatch(c.type, { used: u.used > 0, contrib: u.contrib, won: sum.won });
    if (!gain) continue;
    const before = cardLevel(acct.cardXp[id] || 0).level;
    acct.cardXp[id] = Math.min(CARD_XP_TOTAL, (acct.cardXp[id] || 0) + gain);
    const after = cardLevel(acct.cardXp[id]).level;
    cardLines.push({ id, name: c.name, gain, before, after });
    for (let L = before + 1; L <= after; L++) {
      const r = cardMilestoneReward(L);
      if (!r) continue;
      if (r.lesser) acct.currency.lesser += r.lesser;
      if (r.primary) acct.currency.primary += r.primary;
      if (r.stamp) lines.push(`🏵 ${c.name} reached Level ${L}`);
    }
  }
  // Counters (also progress quests)
  const st = sum.stats;
  const add = (k, n) => bump(acct, k, n, now);
  add('matches', 1);
  add('matches_' + sum.format, 1);
  if (sum.won) { add('wins', 1); add('wins_' + sum.format, 1); }
  if (sum.mode === 'competitive') { add('compMatches', 1); if (sum.won) add('compWins', 1); }
  add('kills', st.kills); add('retaliations', st.retaliations); add('damage', st.dmgDealt); add('healed', st.healed);
  add('abilities', st.abilities); add('tiles', st.tiles); add('captures', st.captures); add('builds', st.builds);
  add('structKills', st.structKills); add('equips', st.equips); add('consumables', st.consumables); add('actions', st.actions);
  add('events', st.events); add('tactics', st.actions + st.events); add('summons', st.summons); add('zones', st.zones);
  if (sum.voidCross) add('voidCross', 1);
  if (sum.won && sum.sevenTypes) add('sevenTypesWin', 1);
  if (sum.won && sum.factions >= 5) add('fiveFactionWins', 1);
  if (sum.won && sum.deckSize === 60) add('wins60', 1);
  if (sum.won && sum.deckSize === 120) add('wins120', 1);
  if (sum.won && sum.lastStand && sum.format === '1v1') add('lastStand', 1);
  if (sum.won && sum.homeSafe) add('homeSafeWins', 1);
  if (sum.won && (sum.band === 'Hard' || sum.band === 'Extremely hard')) add('underdog', 1);
  acct.counters.maxLanes = Math.max(acct.counters.maxLanes || 0, sum.maxLanes);
  // Mastery tracks
  const usedFactions = new Set(Object.keys(sum.used).map(getCard).filter((c) => c && c.type === 'Identity').map((c) => c.faction));
  for (const f of usedFactions) add('faction_' + f, 1);
  add('region_knotwood', 1);
  checkAwards(acct, now);
  return { lines, cardLines, xp };
}

// Competitive rating (placeholder Elo until Section 21 finalizes the model).
export function applyRating(acct, format, outcome, oppRating) {
  const r = acct.rating[format];
  const exp = 1 / (1 + Math.pow(10, (oppRating - r.r) / 400));
  const k = r.games < 10 ? 48 : 24;
  const delta = Math.round(k * (outcome - exp));
  r.r = Math.max(0, r.r + delta);
  r.peak = Math.max(r.peak, r.r);
  r.games++;
  return delta;
}
export const RANKS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Grandmaster', 'Champion'];
export function rankOf(rating) {
  const base = 800, step = 75; // divisions III-I for the first five ranks
  if (rating >= base + step * 15 + 300) return { rank: 'Champion', div: '' };
  if (rating >= base + step * 15 + 150) return { rank: 'Grandmaster', div: '' };
  if (rating >= base + step * 15) return { rank: 'Master', div: '' };
  const i = Math.max(0, Math.floor((rating - base) / step));
  const r = Math.min(4, Math.floor(i / 3));
  return { rank: RANKS[r], div: ['III', 'II', 'I'][Math.min(2, i % 3)] };
}

// ---------------------------------------------------------------------------
// Shop & collection transactions
// ---------------------------------------------------------------------------
export function canAfford(acct, price) {
  return (!price.lesser || acct.currency.lesser >= price.lesser) && (!price.primary || acct.currency.primary >= price.primary);
}
export function pay(acct, price) {
  if (!canAfford(acct, price)) return false;
  if (price.lesser) acct.currency.lesser -= price.lesser;
  if (price.primary) acct.currency.primary -= price.primary;
  return true;
}
export function buyUnlockable(acct, id) {
  const u = unlockable(id);
  if (!u || u.source.type !== 'shop' || acct.unlocks.includes(id)) return false;
  if (!pay(acct, u.source.price)) return false;
  unlock(acct, id);
  return true;
}
// Recycle selected copies (7.10): never below protected minimums, partial lesser refund.
// picks: { cardId: n } or { cardId: { variantId: n } } (exact per-palette selection).
const pickCount = (p) => (typeof p === 'number' ? p : Object.values(p || {}).reduce((a, b) => a + b, 0));
export function recycleQuote(acct, picks) {
  let total = 0;
  const errors = [];
  for (const [id, pick] of Object.entries(picks)) {
    const e = acct.collection[id];
    const c = getCard(id);
    const n = pickCount(pick);
    if (!e || !c || !n) continue;
    if (n > e.n) errors.push(`${c.name}: you own ${e.n}`);
    const keep = Math.max(e.protect || 0, e.fav ? 1 : 0);
    if (e.n - n < keep) errors.push(`${c.name}: protected copies`);
    if (typeof pick === 'object') for (const [v, k] of Object.entries(pick)) if (k > (e.variants[v] || 0)) errors.push(`${c.name}: not enough copies of that palette`);
    total += RECYCLE[c.rarity] * n;
  }
  return { total, errors };
}
export function recycle(acct, picks) {
  const q = recycleQuote(acct, picks);
  if (q.errors.length) return q;
  for (const [id, pick] of Object.entries(picks)) {
    const e = acct.collection[id];
    const n = pickCount(pick);
    if (!e || !n) continue;
    e.n -= n;
    if (typeof pick === 'object') {
      for (const [v, k] of Object.entries(pick)) e.variants[v] -= k;
    } else {
      // a bare count removes from the largest palette stacks first
      let left = n;
      for (const v of Object.keys(e.variants).sort((a, b) => e.variants[b] - e.variants[a])) {
        const take = Math.min(left, e.variants[v]);
        e.variants[v] -= take; left -= take;
        if (!left) break;
      }
    }
    for (const v of Object.keys(e.variants)) if (e.variants[v] <= 0) delete e.variants[v];
    if (e.foil > e.n) e.foil = e.n;
  }
  acct.currency.lesser += q.total;
  return q;
}
export function excessCopies(acct) {
  return Object.entries(acct.collection).filter(([, e]) => e.n > C.COPY_LIMIT).map(([id, e]) => ({ id, extra: e.n - C.COPY_LIMIT }));
}
