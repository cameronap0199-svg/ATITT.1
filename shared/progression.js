// Progression, quests, Awards, unlockables and economy (GDD 02.5, 09.7, 13).
// Pure functions over a plain JSON account record, shared by the offline client and the
// server. All numbers are the GDD's provisional values and are expected to be retuned.

import { allCards, getCard, CARD_IDS } from './cards/index.js';
import { makeRng, hashString } from './rng.js';
import { newAiRecord } from './opponents.js';
import { RADIO_FREE, mediaUnlocksAtLevel, QUEST_MEDIA, mediaById } from './radio.js';
import * as C from './constants.js';
import * as Q from './quests.js';
import * as QS from './questSeason.js';
import { onSale } from './liveops.js';
import * as CP from './copies.js';
import { legacyVariant, variantInfo, variantsOf } from './cardVariants.js';
import * as W from './wallet.js';
import * as E from './earnings.js';

// ---------------------------------------------------------------------------
// Currencies (GDD 13.6): the five balances of the shared wallet (shared/wallet.js).
// ---------------------------------------------------------------------------
export const CURRENCY = W.CURRENCY;
export const CURRENCIES = W.CURRENCIES;
// Provisional prices (13.6.7, 13.6.8). Current products cost Fabric of Reality, the Archive
// Pieces of Godhead (ceil(1.2 × current)), cosmetics and Audio Condensed Context; animated
// cosmetics are about 1.5 × standard, rounded up to 5. Titles have no GDD price yet: 100.
export const PRICES = {
  standardPack: { fabric: 500 }, eventPack: { fabric: 500 }, starterDeck: { fabric: 2000 },
  archivePack: { godhead: 600 }, archiveStarter: { godhead: 2400 },
  themedPack: { godhead: 600 }, collectorPack: { godhead: 600 }, // retired; never sold again
  portrait: { context: 75 }, banner: { context: 150 }, cardBack: { context: 250 }, frame: { context: 200 }, title: { context: 100 },
  animated: { context: 115 }, animatedCardBack: { context: 375 }, board: { context: 500 }, menuBg: { context: 300 },
  emote: { context: 100 }, finale: { context: 250 }, announcer: { context: 400 }, decor: { context: 150 },
  track: { context: 25 }, ep: { context: 100 }, album: { context: 200 }, collection: { context: 350 },
  audiobookShort: { context: 50 }, audiobook: { context: 125 }, audiobookLong: { context: 250 },
  bestiary: { context: 20 }, record: { context: 10 },
};
// Manual recycling refunds in Ethereal Essence by mechanical rarity (GDD 13.6.1), per copy.
export const RECYCLE = { Base: 5, Bronze: 10, Silver: 20, Gold: 40, Crystal: 75, Void: 150, Infinite: 300 };
export const RECYCLE_CURRENCY = 'essence';
// Bumped whenever the RECYCLE rates change: a quote made under older rates must be confirmed again (GDD 18.30).
export const RECYCLE_RATES_VERSION = 2;
// A new account's opening balances (not set by the GDD): three boosters' worth of Fabric and
// enough Context for a first cosmetic.
export const START_CURRENCY = { fabric: 1500, context: 120 };

// ---------------------------------------------------------------------------
// Player level (13.4): 250 XP per level forever.
// ---------------------------------------------------------------------------
export const PLAYER_XP_PER_LEVEL = 250;
export const PLAYER_XP = { match: 100, win: 25, daily: 100, weekly: 500, seasonal: 800 };
export function playerLevel(xp) {
  return { level: 1 + Math.floor(xp / PLAYER_XP_PER_LEVEL), into: xp % PLAYER_XP_PER_LEVEL, need: PLAYER_XP_PER_LEVEL };
}
export function playerStamp(level) { return Math.floor(level / 25) * 25; } // upgrades every 25 levels
// 13.4 / 13.6.9: 15 Fabric of Reality for every level gained; an emblem every 25 levels and a
// commemorative reward every 100. No other currency at 25 or 100.
export const LEVEL_FABRIC = 15;
export const TUTORIAL_FABRIC = 100;
export function levelReward(level) {
  const r = { fabric: LEVEL_FABRIC };
  if (level % 25 === 0) r.unlock = `emblem-player-${Math.min(level, 500)}`;
  if (level % 100 === 0) r.unlock2 = 'title-centurion';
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
// Each copy levels 1–100 on the rarity-scaled curve of 13.3 (shared/copies.js): higher
// mechanical rarity needs more XP; Base keeps the fast curve.
export const CARD_MAX_LEVEL = CP.CARD_MAX_LEVEL;
export const cardXpToNext = (L) => 4 + Math.floor((L - 1) / 5);
export const CARD_XP_TOTAL = CP.xpToMax('Base'); // 1,327 at Base
export function cardLevel(xp = 0, rarity = 'Base') { return CP.levelOf(xp, rarity); }
export const cardStamp = CP.stampOf;
// Card milestones (13.3 / 13.6.9): 3 of the common currency at every fifth level, 10 instead
// at Levels 25, 50, 75 and 100 (which also upgrade the stamp), and the card's exclusive
// cosmetic at 100. Paid once per account, mechanical card and milestone, and only for XP the
// account earned itself: 16 × 3 + 4 × 10 = 88 at most per mechanical card.
export function cardMilestoneReward(level) {
  if (level % 25 === 0) return { fabric: 10, stamp: level, cosmetic: level === 100 };
  if (level % 5 === 0) return { fabric: 3 };
  return null;
}
export const MILESTONE_CAP = 88;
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
  P('portrait-paw', 'Pelted', '🐾', { type: 'collection', faction: 'Pelted' }),
  P('portrait-scale', 'Scaled', '🦎', { type: 'collection', faction: 'Scaled' }),
  P('portrait-shell', 'Artho', '🦂', { type: 'collection', faction: 'Artho' }),
  P('portrait-wisp', 'Unnatural', '👻', { type: 'collection', faction: 'Unnatural' }),
  P('portrait-mask', 'Character', '🎭', { type: 'collection', faction: 'Character' }),
  // Collection milestones (GDD 9.8): a quarter, half, three quarters and all of the region, the
  // regional Identity collection (the Complete Bestiary Award) and each rarity collection.
  P('portrait-sapling', 'Knotwood Sapling', '🌱', { type: 'collection', region: 'Knotwood Forest', pct: 25 }),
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
  { id: 'banner-career', kind: 'banner', name: 'Career', css: 'linear-gradient(120deg,#1a1a1a,#4a3b1a 60%,#d4af37)', source: { type: 'award', award: 'CR05', tier: 1 } },
  { id: 'banner-traveler', kind: 'banner', name: 'Traveler', css: 'linear-gradient(120deg,#102030,#2f5d73 60%,#9fd3c7)', source: { type: 'award', award: 'GP08', tier: 4 } },
  { id: 'back-canopy', kind: 'cardBack', name: 'Knotwood Canopy', pattern: 'knot', colors: ['#0f1f12', '#9cc77a'], source: { type: 'collection', region: 'Knotwood Forest', pct: 50 } },
  { id: 'banner-old-growth', kind: 'banner', name: 'Old Growth', css: 'linear-gradient(120deg,#0c1a0e,#2f5a2a 45%,#b8d48a)', source: { type: 'collection', region: 'Knotwood Forest', pct: 75 } },
  { id: 'board-heartwood', kind: 'board', name: 'Heartwood', theme: 'heartwood', source: { type: 'collection', region: 'Knotwood Forest', pct: 100 } },
  { id: 'title-bestiarist', kind: 'title', name: 'Keeper of the Bestiary', source: { type: 'award', award: 'CL10', tier: 1 } },
  { id: 'banner-bestiary', kind: 'banner', name: 'Bestiary', css: 'linear-gradient(120deg,#13200f,#43612a 50%,#c2a35a)', source: { type: 'award', award: 'CL10', tier: 1 } },
  { id: 'banner-excellence', kind: 'banner', name: 'Consistent Excellence', css: 'linear-gradient(120deg,#0b1626,#1f4f7a 55%,#6fe3ff)', source: { type: 'award', award: 'CP08', tier: 1 } },
  { id: 'banner-forest-dweller', kind: 'banner', name: 'Forest Dweller', css: 'linear-gradient(120deg,#0c1a0e,#2f5a2c 55%,#9bc46a)', source: { type: 'award', award: 'MR09', tier: 2 } },
  { id: 'banner-aurora', kind: 'banner', name: 'Aurora of the Tear', css: 'linear-gradient(120deg,#05101e,#13506b 35%,#3fd1a0 60%,#9b59d0)', source: { type: 'quest' }, animated: true },
  // Competitive season rewards (21.6.2): cumulative through the season's highest peak tier.
  P('portrait-season-emblem', 'Season Participant', '🔰', { type: 'season', tier: 'Base' }),
  P('portrait-season-icon', 'Ranked Contender', '🏅', { type: 'season', tier: 'Bronze' }),
  { id: 'banner-season', kind: 'banner', name: 'Silver Ascent', css: 'linear-gradient(120deg,#151a22,#5c6878 55%,#d8e0ea)', source: { type: 'season', tier: 'Silver' } },
  { id: 'frame-season', kind: 'frame', name: 'Gilded Ladder', css: '#ffd24d', source: { type: 'season', tier: 'Gold' } },
  { id: 'back-season', kind: 'cardBack', name: 'Crystal Lattice', pattern: 'moon', colors: ['#0a1a24', '#8ae6ff'], source: { type: 'season', tier: 'Crystal' } },
  { id: 'decor-season', kind: 'decor', name: 'Void Shards', icon: '🔮', icons: ['🔮', '✨', '🔮', '✨'], desc: 'Shards of the Void at the four corners.', source: { type: 'season', tier: 'Void' } },
  { id: 'frame-season-infinite', kind: 'frame', name: 'Infinite Halo', css: '#e6c8ff', animated: true, source: { type: 'season', tier: 'Infinite' } },
  { id: 'title-season-infinite', kind: 'title', name: 'Infinite', source: { type: 'season', tier: 'Infinite' } },
  // Card backs
  { id: 'back-knotwood', kind: 'cardBack', name: 'Knotwood', pattern: 'knot', colors: ['#2c1d12', '#8c5a2b'], source: { type: 'default' } },
  { id: 'back-ember', kind: 'cardBack', name: 'Ember', pattern: 'ember', colors: ['#2a0b06', '#e0682b'], source: { type: 'level', level: 8 } },
  { id: 'back-moonlit', kind: 'cardBack', name: 'Moonlit', pattern: 'moon', colors: ['#0d1430', '#a9b8ff'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'back-brass', kind: 'cardBack', name: 'Brass Gearwork', pattern: 'gear', colors: ['#1f160b', '#d9a84a'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'back-mire', kind: 'cardBack', name: 'Mire', pattern: 'mire', colors: ['#0b1a14', '#4fa37a'], source: { type: 'quest' } },
  { id: 'back-retaliation', kind: 'cardBack', name: 'Reprisal', pattern: 'thorn', colors: ['#1a0610', '#c23a5a'], source: { type: 'award', award: 'GP02', tier: 4 } },
  { id: 'back-tear', kind: 'cardBack', name: 'Through the Tear', pattern: 'tear', colors: ['#09030f', '#c86bff'], source: { type: 'shop', price: PRICES.animated }, animated: true },
  // Frames
  { id: 'frame-none', kind: 'frame', name: 'Plain', css: '#3a3330', source: { type: 'default' } },
  { id: 'frame-bark', kind: 'frame', name: 'Bark', css: '#6b4a2b', source: { type: 'default' } },
  { id: 'frame-silver', kind: 'frame', name: 'Silverleaf', css: '#b8c4cc', source: { type: 'level', level: 15 } },
  { id: 'frame-gold', kind: 'frame', name: 'Gilded', css: '#d4af37', source: { type: 'level', level: 50 } },
  { id: 'frame-ruin', kind: 'frame', name: 'Ruin', css: '#8a1f1f', source: { type: 'award', award: 'GP03', tier: 4 } },
  { id: 'frame-ashes', kind: 'frame', name: 'From the Ashes', css: '#e0682b', source: { type: 'award', award: 'GP18', tier: 1 } },
  { id: 'frame-champion', kind: 'frame', name: 'Among the Greatest', css: '#6fe3ff', source: { type: 'award', award: 'CP06', tier: 1 } },
  { id: 'frame-founder', kind: 'frame', name: 'Founder', css: '#9b59d0', source: { type: 'award', award: 'SP01', tier: 1 } },
  { id: 'frame-official', kind: 'frame', name: 'Crown of the Grove', css: '#f2c84b', source: { type: 'award', award: 'CP11', tier: 1 } },
  { id: 'frame-thorn', kind: 'frame', name: 'Thornwreath', css: '#4fa37a', source: { type: 'shop', price: PRICES.frame } },
  // Titles
  { id: 'title-wanderer', kind: 'title', name: 'Wanderer', source: { type: 'default' } },
  { id: 'title-forager', kind: 'title', name: 'Forager', source: { type: 'level', level: 4 } },
  { id: 'title-warden', kind: 'title', name: 'Warden of the Lanes', source: { type: 'level', level: 12 } },
  { id: 'title-harvester', kind: 'title', name: 'Harvester', source: { type: 'award', award: 'GP01', tier: 4 } },
  { id: 'title-builder', kind: 'title', name: 'Master Builder', source: { type: 'award', award: 'GP13', tier: 4 } },
  { id: 'title-dominion', kind: 'title', name: 'Dominion', source: { type: 'award', award: 'GP12', tier: 4 } },
  { id: 'title-preservation', kind: 'title', name: 'Preserver', source: { type: 'award', award: 'GP04', tier: 4 } },
  { id: 'title-veteran', kind: 'title', name: 'The Veteran', source: { type: 'award', award: 'CR03', tier: 5 } },
  { id: 'title-versatile', kind: 'title', name: 'The Versatile', source: { type: 'award', award: 'CR10', tier: 1 } },
  { id: 'title-last-stand', kind: 'title', name: 'Last Stand', source: { type: 'award', award: 'GP26', tier: 1 } },
  { id: 'title-archivist', kind: 'title', name: 'Archivist of Knotwood', source: { type: 'award', award: 'CL09', tier: 1 } },
  { id: 'title-unbroken', kind: 'title', name: 'Unbroken', source: { type: 'award', award: 'CP04', tier: 3 } },
  { id: 'title-bracket', kind: 'title', name: 'Bracket Champion', source: { type: 'award', award: 'CP10', tier: 1 } },
  { id: 'title-finalist', kind: 'title', name: 'Finalist', source: { type: 'award', award: 'CP12', tier: 1 } },
  { id: 'title-child-knotwood', kind: 'title', name: 'Child of Knotwood', source: { type: 'award', award: 'MR09', tier: 3 } },
  { id: 'title-radio', kind: 'title', name: 'Late-Night Listener', source: { type: 'quest' } },
  { id: 'title-centurion', kind: 'title', name: 'Centurion', source: { type: 'level', level: 100 } },
  { id: 'title-bookworm', kind: 'title', name: 'Bookworm', source: { type: 'shop', price: PRICES.title } },
  // Battlefields and menu backgrounds
  { id: 'board-knotwood', kind: 'board', name: 'Knotwood Floor', theme: 'forest', source: { type: 'default' } },
  { id: 'board-mire', kind: 'board', name: 'Gloamfen Mire', theme: 'mire', source: { type: 'shop', price: PRICES.board } },
  { id: 'board-ember', kind: 'board', name: 'Emberfall', theme: 'ember', source: { type: 'level', level: 20 } },
  { id: 'board-moon', kind: 'board', name: 'Moonlit Clearing', theme: 'moon', source: { type: 'quest' } },
  { id: 'board-legend', kind: 'board', name: 'Legend of Knotwood', theme: 'legend', source: { type: 'award', award: 'MR09', tier: 4 } },
  { id: 'menu-canopy', kind: 'menuBg', name: 'Canopy at Dusk', theme: 'canopy', source: { type: 'default' } },
  { id: 'menu-fireflies', kind: 'menuBg', name: 'Firefly Hollow', theme: 'fireflies', source: { type: 'level', level: 7 } },
  { id: 'menu-tear', kind: 'menuBg', name: 'Under the Tear', theme: 'tear', source: { type: 'shop', price: PRICES.menuBg } },
  { id: 'menu-snow', kind: 'menuBg', name: 'First Snow', theme: 'snow', source: { type: 'quest' } },
  { id: 'menu-knotwood', kind: 'menuBg', name: 'Heart of Knotwood', theme: 'knotwood', source: { type: 'award', award: 'CL09', tier: 1 } },
  // Emotes (in-match, quick and friendly only)
  { id: 'emote-wave', kind: 'emote', name: 'Wave', icon: '👋', source: { type: 'default' } },
  { id: 'emote-gg', kind: 'emote', name: 'Good game', icon: '🤝', source: { type: 'default' } },
  { id: 'emote-think', kind: 'emote', name: 'Hmm…', icon: '🤔', source: { type: 'default' } },
  { id: 'emote-wow', kind: 'emote', name: 'Wow', icon: '😮', source: { type: 'level', level: 2 } },
  { id: 'emote-leaf', kind: 'emote', name: 'Falling leaf', icon: '🍂', source: { type: 'quest' } },
  { id: 'emote-tea', kind: 'emote', name: 'Tea break', icon: '🍵', source: { type: 'shop', price: PRICES.emote } },
  // Match conclusion effects (GDD 8.3): one plays when a match ends, whoever won, over the results.
  // Battlefield decorations (GDD 8.4): objects scattered on the empty ground beyond the board's
  // corners. Only the player who equips them sees them; they never touch a playable tile.
  { id: 'decor-none', kind: 'decor', name: 'Bare Ground', icon: '▫️', icons: [], desc: 'Nothing beyond the battlefield.', source: { type: 'default' } },
  { id: 'decor-stones', kind: 'decor', name: 'Standing Stones', icon: '🪨', icons: ['🪨', '🌿', '🪨', '🌾'], desc: 'Old stones and long grass at the four corners.', source: { type: 'level', level: 10 } },
  { id: 'decor-mushrooms', kind: 'decor', name: 'Mushroom Rings', icon: '🍄', icons: ['🍄', '🍄', '🌱', '🪵'], desc: 'Fairy rings and fallen logs.', source: { type: 'shop', price: PRICES.decor } },
  { id: 'decor-campfire', kind: 'decor', name: 'Scouts\' Camps', icon: '🏕️', icons: ['🏕️', '🔥', '🪵', '🌲'], desc: 'A quiet camp in every corner.', source: { type: 'shop', price: PRICES.decor } },
  { id: 'decor-gears', kind: 'decor', name: 'Brassworks Scrap', icon: '⚙️', icons: ['⚙️', '🔩', '🛢️', '⚙️'], desc: 'Gears and drums left by Knot-Bot crews.', source: { type: 'shop', price: PRICES.decor } },
  { id: 'finale-leaves', kind: 'finale', name: 'Falling Leaves', icon: '🍂', fx: 'leaves', source: { type: 'default' } },
  { id: 'finale-quiet', kind: 'finale', name: 'Quiet Ending', icon: '🤫', fx: null, source: { type: 'default' } },
  // Announcer voices (2.2, 8.4): the timbre of turn, alert and result announcements. Every voice
  // keeps each cue's rhythm and melody, so critical gameplay cues stay recognizable.
  { id: 'announcer-warden', kind: 'announcer', name: 'Grove Warden', icon: '🌳', voice: { wave: null, pitch: 1, filter: null }, desc: 'The standard voice: clear and warm.', source: { type: 'default' } },
  { id: 'announcer-chime', kind: 'announcer', name: 'Windchime', icon: '🎐', voice: { wave: 'triangle', pitch: 1.5, filter: null }, desc: 'Bright and high, like chimes in the canopy.', source: { type: 'level', level: 6 } },
  { id: 'announcer-owl', kind: 'announcer', name: 'Night Owl', icon: '🦉', voice: { wave: 'square', pitch: 0.75, filter: 1400 }, desc: 'Low and soft-edged, for late matches.', source: { type: 'shop', price: PRICES.announcer } },
  { id: 'announcer-brass', kind: 'announcer', name: 'Brass Herald', icon: '📯', voice: { wave: 'sawtooth', pitch: 1, filter: 2200 }, desc: 'A rounded brass call.', source: { type: 'shop', price: PRICES.announcer } },
  // Coordinated collections (shared/liveops.js schedules them).
  // Four-Restless: the Ghoul Identity's collection, the GDD's own example (8.3).
  P('portrait-four-restless', 'Four-Restless', '🌲', { type: 'shop', price: PRICES.portrait }),
  { id: 'banner-four-restless', kind: 'banner', name: 'Restless Grove', css: 'linear-gradient(120deg,#0b120e,#213d2a 50%,#8fae7f)', source: { type: 'shop', price: PRICES.banner } },
  { id: 'frame-rootbound', kind: 'frame', name: 'Rootbound', css: '#7f9f62', source: { type: 'shop', price: PRICES.frame } },
  { id: 'back-grove', kind: 'cardBack', name: 'Four Trees', pattern: 'grove', colors: ['#0c140f', '#9fc28a'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'board-hardpan', kind: 'board', name: 'Hardpan Grove', theme: 'grove', source: { type: 'shop', price: PRICES.board } },
  { id: 'emote-rustle', kind: 'emote', name: 'Restless roots', icon: '🌳', source: { type: 'shop', price: PRICES.emote } },
  { id: 'finale-spores', kind: 'finale', name: 'Restless Spores', icon: '🌿', fx: 'spores', source: { type: 'shop', price: PRICES.finale } },
  { id: 'menu-grove', kind: 'menuBg', name: 'The Restless Grove', theme: 'grove', source: { type: 'shop', price: PRICES.menuBg } },
  // Midwinter: seasonal, every year from 10 December to 6 January.
  P('portrait-snowfolk', 'Snowfolk', '⛄', { type: 'shop', price: PRICES.portrait }),
  { id: 'banner-midwinter', kind: 'banner', name: 'Midwinter Night', css: 'linear-gradient(120deg,#0a1424,#24456a 55%,#dcecff)', source: { type: 'shop', price: PRICES.banner } },
  { id: 'frame-hoarfrost', kind: 'frame', name: 'Hoarfrost', css: '#bfe6ff', source: { type: 'shop', price: PRICES.frame } },
  { id: 'back-frost', kind: 'cardBack', name: 'Frostwork', pattern: 'frost', colors: ['#0b1626', '#cfe8ff'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'board-frost', kind: 'board', name: 'Frozen Clearing', theme: 'frost', source: { type: 'shop', price: PRICES.board } },
  { id: 'emote-snowball', kind: 'emote', name: 'Snowball', icon: '❄️', source: { type: 'shop', price: PRICES.emote } },
  { id: 'finale-snowfall', kind: 'finale', name: 'Snowfall', icon: '🌨️', fx: 'snow', source: { type: 'shop', price: PRICES.finale } },
  { id: 'menu-midwinter', kind: 'menuBg', name: 'Midwinter Hearth', theme: 'midwinter', source: { type: 'shop', price: PRICES.menuBg } },
  { id: 'title-longnight', kind: 'title', name: 'Keeper of the Long Night', source: { type: 'shop', price: PRICES.title } },
  // Launch Celebration: until 31 January 2027, then retired for good.
  { id: 'frame-firstlight', kind: 'frame', name: 'First Light', css: '#f6d68c', source: { type: 'shop', price: PRICES.frame } },
  { id: 'title-lamplighter', kind: 'title', name: 'Lamplighter', source: { type: 'shop', price: PRICES.title } },
  { id: 'emote-lantern', kind: 'emote', name: 'Lantern', icon: '🏮', source: { type: 'shop', price: PRICES.emote } },
  { id: 'finale-lanterns', kind: 'finale', name: 'Lantern Release', icon: '🏮', fx: 'lanterns', source: { type: 'shop', price: PRICES.finale } },
  { id: 'banner-preview', kind: 'banner', name: 'Preview Weekend', css: 'linear-gradient(120deg,#120d1f,#3d2a5c 55%,#f6d68c)', source: { type: 'shop', price: PRICES.banner } },
  // Brassworks (Knot-Bot) and Gloamfen (Knotwood Forest): new pieces for older sets.
  { id: 'frame-rivets', kind: 'frame', name: 'Riveted Brass', css: '#c8a04a', source: { type: 'shop', price: PRICES.frame } },
  { id: 'emote-steam', kind: 'emote', name: 'Let off steam', icon: '💨', source: { type: 'shop', price: PRICES.emote } },
  { id: 'banner-gloamfen', kind: 'banner', name: 'Wisp Lights', css: 'radial-gradient(circle at 28% 60%,#bfe9a088,transparent 16%),radial-gradient(circle at 72% 35%,#bfe9a066,transparent 12%),linear-gradient(120deg,#07130f,#173328 60%,#4b7a5a)', source: { type: 'shop', price: PRICES.banner } },
  { id: 'emote-croak', kind: 'emote', name: 'Croak', icon: '🐸', source: { type: 'shop', price: PRICES.emote } },
  // Harvest Moon: seasonal, every year from 22 September to 2 November (first in 2027).
  P('portrait-gourd', 'Lantern Gourd', '🎃', { type: 'shop', price: PRICES.portrait }),
  { id: 'banner-harvest', kind: 'banner', name: 'Harvest Fields', css: 'linear-gradient(120deg,#1f1208,#7a4a1a 55%,#f0b44a)', source: { type: 'shop', price: PRICES.banner } },
  { id: 'back-harvest', kind: 'cardBack', name: 'Bonfire', pattern: 'ember', colors: ['#1f0d05', '#f0a33a'], source: { type: 'shop', price: PRICES.cardBack } },
  { id: 'emote-apple', kind: 'emote', name: 'Crisp apple', icon: '🍎', source: { type: 'shop', price: PRICES.emote } },
];
// Rarity collections (GDD 9.8): a frame in the rarity's colour for owning every card of it.
const RARITY_FRAME = { Base: '#9aa3a0', Bronze: '#c0804a', Silver: '#d6dde4', Gold: '#f2c14e', Crystal: '#8fe3ff', Void: '#9b6bff', Infinite: '#ff9de6' };
for (const r of C.RARITIES) UNLOCKABLES.push({ id: `frame-rarity-${r.toLowerCase()}`, kind: 'frame', name: `${r} Collector`, css: RARITY_FRAME[r], source: { type: 'collection', rarity: r } });
// Card mastery (GDD 13.4): Level 100 with a card earns its own portrait, exclusive to that card.
for (const id of CARD_IDS) { const c = getCard(id); UNLOCKABLES.push({ id: `portrait-mastery-${id}`, kind: 'portrait', name: c.name, icon: c.emoji, mastery: id, source: { type: 'cardLevel', card: id, level: 100 } }); }
// Faction mastery rewards (GDD 2.5): a frame at Devotee, the faction's title at Paragon.
for (const [f, info] of Object.entries(C.FACTION_INFO)) {
  const slug = f.toLowerCase().replace(/[^a-z]+/g, '');
  UNLOCKABLES.push({ id: `frame-mf-${slug}`, kind: 'frame', name: `${info.mastery}`, css: info.color, source: { type: 'award', award: 'MF-' + f, tier: 3 } });
  UNLOCKABLES.push({ id: `title-mf-${slug}`, kind: 'title', name: info.capstone, source: { type: 'award', award: 'MF-' + f, tier: 4 } });
}
export const UNLOCK_KINDS = { portrait: 'Portraits', banner: 'Banners', cardBack: 'Card backs', frame: 'Frames', title: 'Titles', board: 'Battlefields', menuBg: 'Menu backgrounds', emote: 'Emotes', finale: 'Match conclusion effects', announcer: 'Announcer voices', decor: 'Battlefield decorations', emblem: 'Emblems' };
const UNLOCK_BY_ID = new Map();
export const unlockable = (id) => { if (!UNLOCK_BY_ID.size) for (const u of UNLOCKABLES) UNLOCK_BY_ID.set(u.id, u); return UNLOCK_BY_ID.get(id) || null; };
// What catalogs list: everything, except card mastery portraits not yet earned (280 of them
// would bury the rest); those are summarised instead (cardMasteryCount).
export const shownUnlockables = (acct) => UNLOCKABLES.filter((u) => !u.mastery || acct.unlocks.includes(u.id));
// Card mastery tallies (13.7): how many of a list of cards stand at Level 25+, 50+, 75+ and 100.
export const MASTERY_STEPS = [25, 50, 75, 100];
export function masteryTally(acct, cards) {
  const out = MASTERY_STEPS.map(() => 0);
  for (const c of cards) {
    const L = CP.bestLevel(acct, c.id || c);
    MASTERY_STEPS.forEach((s, i) => { if (L >= s) out[i]++; });
  }
  return out;
}
export const cardMasteryCount = (acct) => ({ have: UNLOCKABLES.filter((u) => u.mastery && acct.unlocks.includes(u.id)).length, total: CARD_IDS.length });

// ---------------------------------------------------------------------------
// Awards (GDD 2.5). Stable IDs; working names. Counters come from match summaries.
// Thresholds are cumulative; the reward is granted at every tier (currency and/or unlock).
// cap: milestones beyond what released content allows stay unavailable until it exists.
// event: Special Awards that can only be earned while that kind of event runs.
// ---------------------------------------------------------------------------
// Award amounts are written in the earlier two-currency terms and mapped onto the wallet:
// Competitive Awards pay Pieces of Godhead, the others Fabric of Reality and Condensed Context.
const A = (id, cat, name, desc, counter, tiers, reward = {}, x = {}) => ({ id, cat, name, desc, counter, tiers, reward: W.fromLegacy(reward, cat === 'Competitive' ? { lesser: 'godhead', primary: 'godhead' } : undefined), ...x });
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
  // Combat
  A('GP01', 'Gameplay', 'The Harvester', 'Defeat {n} opposing Identities.', 'kills', [10, 100, 500, 1000], { lesser: 150 }),
  A('GP02', 'Gameplay', 'Reprisal', 'Defeat {n} opposing Identities through retaliation.', 'retalKills', [5, 25, 100, 250], { lesser: 150 }),
  A('GP03', 'Gameplay', 'Ruin Incarnate', 'Inflict {n} actual BP damage.', 'damage', [10000, 100000, 1000000, 10000000], { lesser: 200 }),
  A('GP04', 'Gameplay', 'Preservation', 'Restore {n} friendly Identity BP through card effects.', 'healed', [5000, 50000, 250000, 1000000], { lesser: 200 }),
  A('GP05', 'Gameplay', 'Mind Over Matter', 'Resolve {n} activated Identity abilities.', 'abilities', [100, 500, 2500, 10000], { lesser: 150 }),
  A('GP06', 'Gameplay', 'One Against Many', 'Defeat three opposing Identities with one Identity in a single activation.', 'manyKills', [1], { primary: 30 }),
  // Territory and movement
  A('GP07', 'Gameplay', 'Beyond the Void', 'Cross the Void into opposing territory in {n} matches.', 'voidCross', [1, 25, 100, 500], { lesser: 150 }),
  A('GP08', 'Gameplay', 'The Wanderer', 'Move friendly Identities {n} tiles.', 'tiles', [100, 1000, 10000, 50000], { lesser: 150 }),
  A('GP09', 'Gameplay', 'The Conqueror', 'Capture {n} opposing Lanes.', 'captures', [1, 25, 100, 500], { lesser: 200 }),
  A('GP10', 'Gameplay', 'What Was Ours', 'Reclaim {n} Lanes you had lost to opponents.', 'reclaims', [1, 10, 50, 100], { lesser: 200 }),
  A('GP11', 'Gameplay', 'Home Is Sacred', 'Win a 1v1 after claiming all three of your Home Lanes without losing any of them afterwards.', 'homeSafeWins', [1], { primary: 30 }),
  A('GP12', 'Gameplay', 'Dominion', 'Control {n} Lanes at the same time.', 'maxLanes', [4, 6, 9, 12], { lesser: 200 }, { note: 'Nine and twelve Lanes are only possible in four-player formats.' }),
  // Structures and housing
  A('GP13', 'Gameplay', 'Master Builder', 'Construct {n} Structures.', 'builds', [10, 100, 500, 1000], { lesser: 150 }),
  A('GP14', 'Gameplay', 'Demolitionist', 'Destroy {n} opposing Structures.', 'structKills', [10, 50, 250, 1000], { lesser: 200 }),
  A('GP15', 'Gameplay', 'Sanctuary', 'Summon {n} Identities through your Structures.', 'summons', [25, 250, 1000, 5000], { lesser: 150 }),
  A('GP16', 'Gameplay', 'Second Home', 'Rehouse {n} displaced Identities.', 'rehoused', [10, 50, 250], { lesser: 150 }),
  A('GP17', 'Gameplay', 'From the Ruins', 'Rebuild {n} Structures on Zones you kept after an opponent destroyed the Structure there.', 'rebuilds', [1, 25, 100], { lesser: 200 }),
  A('GP18', 'Gameplay', 'Homeless, Not Hopeless', 'Lose every Structure to opponents, hold on with your Identities, rebuild and win.', 'homelessWins', [1], { primary: 40 }),
  // Card utilization
  A('GP19', 'Gameplay', 'Armed to Survive', 'Attach {n} Equipment Cards.', 'equips', [10, 100, 500, 1000], { lesser: 120 }),
  A('GP20', 'Gameplay', 'Prepared for Anything', 'Use {n} Consumable Cards.', 'consumables', [10, 100, 500, 1000], { lesser: 120 }),
  A('GP21', 'Gameplay', 'A Calculated Move', 'Resolve {n} Action Cards.', 'actions', [10, 100, 500, 1000], { lesser: 120 }),
  A('GP22', 'Gameplay', 'Change of Circumstance', 'Resolve {n} Event Cards.', 'events', [10, 50, 250, 500], { lesser: 120 }),
  A('GP23', 'Gameplay', 'The Cycle Continues', 'Win after running out of cards and shuffling your discard pile into a new deck.', 'cycleWins', [1], { lesser: 200 }),
  A('GP24', 'Gameplay', 'Jack of All Trades', 'Use all seven Card Types in one match and win.', 'sevenTypesWin', [1], { primary: 30 }),
  // Tactical
  A('GP25', 'Gameplay', 'Against All Odds', 'Win a 1v1 after trailing your opponent by three or more Lanes.', 'oddsWins', [1], { primary: 30 }),
  A('GP26', 'Gameplay', 'Last Stand', 'Win a 1v1 after having no Structures and exactly one Identity.', 'lastStand', [1], { primary: 40 }, { hidden: true }),
  A('GP27', 'Gameplay', 'Not Today', 'Bring an Identity back from a tenth of its BP or less to full BP, and keep it alive until you win.', 'notTodayWins', [1], { primary: 30 }, { hidden: true }),
  A('GP28', 'Gameplay', 'Chain Reaction', 'Resolve three of your own effects in one response sequence that an opponent took part in.', 'chains', [1], { primary: 25 }),
  A('GP29', 'Gameplay', 'Strange Bedfellows', 'Win with Identities from at least five factions.', 'fiveFactionWins', [1], { primary: 25 }),
  A('GP30', 'Gameplay', 'The Architect', 'Win with Identities from all five Knotwood classes.', 'fiveClassWins', [1], { primary: 25 }),
  // Defensive and support
  A('GP31', 'Gameplay', 'The Unyielding', 'Win without losing a Structure after building at least three in that match.', 'unyieldingWins', [1], { primary: 25 }),
  A('GP32', 'Gameplay', 'Guardian Angel', 'Prevent lethal damage to a friendly Identity {n} times.', 'lethalSaves', [1, 10, 50], { lesser: 200 }),
  A('GP33', 'Gameplay', 'Still Standing', 'Keep one Identity standing through five enemy turns in which it took damage.', 'stillStanding', [1], { primary: 25 }),
  A('GP34', 'Gameplay', 'The Protector', 'Prevent {n} BP damage through card effects.', 'prevented', [10000, 100000, 1000000], { lesser: 200 }),
  A('GP35', 'Gameplay', 'A Helping Hand', 'Resolve effects that help another friendly Identity in {n} matches.', 'helpMatches', [10, 50, 250], { lesser: 150 }),
  // Teams
  A('GP36', 'Gameplay', 'Brothers in Arms', 'Win your first 2v2 match.', 'wins_2v2', [1], { lesser: 200 }),
  A('GP37', 'Gameplay', 'United We Stand', 'Win {n} 2v2 matches.', 'wins_2v2', [10, 50, 100], { lesser: 250 }),
  A('GP38', 'Gameplay', 'Together Until the End', 'Win a 2v2 with both teammates still in the match.', 'togetherWins', [1], { lesser: 200 }),
  A('GP39', 'Gameplay', 'In Your Absence', 'Win a 2v2 after your teammate was eliminated.', 'absenceWins', [1], { primary: 25 }),
  A('GP40', 'Gameplay', 'Mutual Aid', 'Resolve effects that help your teammate’s Identities in {n} matches.', 'aidMatches', [10, 50, 100], { lesser: 200 }),
  // Deck building
  A('GP41', 'Gameplay', 'The Decksmith', 'Win with your first distinct legal deck composition.', 'deckComps', [1], { lesser: 150 }),
  A('GP42', 'Gameplay', 'Experimentation', 'Win with {n} meaningfully different deck compositions.', 'deckComps', [5, 10, 25], { lesser: 200 }, { note: 'Decks count as different when at least a quarter of their cards differ.' }),
  A('GP43', 'Gameplay', 'Less Is More', 'Win with a legal 60-card deck.', 'wins60', [1], { lesser: 100 }),
  A('GP44', 'Gameplay', 'The Grand Design', 'Win with a legal 120-card deck.', 'wins120', [1], { primary: 25 }),
  A('GP45', 'Gameplay', 'United by Difference', 'Win with Identities from all eight Knotwood factions.', 'eightFactionWins', [1], { primary: 50 }),
  // Advanced tactical
  A('GP46', 'Gameplay', 'Out of Reach', 'Defeat an opposing Identity with a basic attack from beyond its retaliation range.', 'outOfReach', [1], { lesser: 200 }),
  A('GP47', 'Gameplay', 'Exhausted Defenses', 'Defeat an opposing Identity in the same turn it spent its last MP on retaliating.', 'exhausted', [1], { lesser: 200 }),
  A('GP48', 'Gameplay', 'Perfect Timing', 'Respond so that an opposing attack or effect resolves without its intended result.', 'perfectTiming', [1], { lesser: 200 }),
  A('GP49', 'Gameplay', 'No Ground Given', 'Rebuild a destroyed Structure before an opponent captures its Lane, then win.', 'noGroundWins', [1], { primary: 25 }),
  A('GP50', 'Gameplay', 'The Underdog', 'Win with only Base and Bronze Identities in your starting deck, deploying at least one.', 'underdogWins', [1], { primary: 30 }),
  // Competitive
  A('CP01', 'Competitive', 'The Challenger', 'Complete your first Competitive match.', 'compMatches', [1], { lesser: 200 }),
  A('CP02', 'Competitive', 'A Worthy Opponent', 'Win your first Competitive match.', 'compWins', [1], { primary: 20 }),
  A('CP03', 'Competitive', 'Proven', 'Win {n} Competitive matches.', 'compWins', [10, 50, 100, 500], { primary: 25 }),
  A('CP04', 'Competitive', 'Unbroken', 'Win {n} Competitive matches in a row in one format.', 'compStreak', [3, 5, 10], { primary: 25 }),
  A('CP05', 'Competitive', 'The Ascendant', 'Reach the {label} rank in any Competitive format.', 'peakRank', [1, 2, 3, 4, 5], { primary: 25 }, { labels: ['Bronze', 'Silver', 'Gold', 'Crystal', 'Void'] }),
  A('CP06', 'Competitive', 'Among the Greatest', 'Reach the Infinite rank in any Competitive format.', 'peakRank', [6], { primary: 100 }),
  A('CP07', 'Competitive', 'Seasoned', 'Complete {n} Competitive seasons.', 'compSeasons', [1, 3, 5, 10], { primary: 30 }, { note: 'A season counts once it has ended, if you played at least ten ranked matches in it.' }),
  A('CP08', 'Competitive', 'Consistent Excellence', 'Finish three Competitive seasons at Crystal rank or higher.', 'eliteSeasons', [3], { primary: 100 }),
  // Tournaments (GDD 6.3): exclusive accomplishments, earned only in tournaments a game server ran.
  A('CP09', 'Competitive', 'Into the Bracket', 'Play to the end of {n} tournaments.', 'tourneys', [1, 5, 25], { lesser: 150 }),
  A('CP10', 'Competitive', 'Crowned in the Grove', 'Win {n} tournaments.', 'tourneyWins', [1, 5, 10], { primary: 50 }),
  A('CP11', 'Competitive', 'Official Champion', 'Win an official tournament.', 'officialWins', [1], { primary: 100 }),
  A('CP12', 'Competitive', 'Final Table', 'Reach the final of {n} tournaments.', 'tourneyFinals', [1, 10], { primary: 25 }),
  // Collection: lifetime acquisitions, never reduced by recycling
  A('CL01', 'Collection', 'The Collector', 'Acquire {n} distinct cards.', 'distinct', [25, 100, 250, 500, 1000], { lesser: 200 }, { cap: 'cards' }),
  A('CL02', 'Collection', 'The Naturalist', 'Acquire {n} distinct Identities.', 'distinctIdentities', [10, 50, 100, 500, 1000], { lesser: 200 }, { cap: 'identities' }),
  A('CL03', 'Collection', 'Sevenfold', 'Acquire at least one card of every Card Type.', 'sevenTypes', [7], { lesser: 150 }),
  A('CL04', 'Collection', 'A Spectrum of Wonders', 'Acquire at least one card of each of the seven rarities.', 'sevenRarities', [7], { primary: 50 }),
  A('CL05', 'Collection', 'Into Infinity', 'Acquire your first Infinite Identity.', 'infinite', [1], { primary: 50 }),
  A('CL06', 'Collection', 'A Different Face', 'Acquire two cosmetic variations of one card.', 'variantPairs', [1], { lesser: 150 }),
  A('CL07', 'Collection', 'The Curator', 'Acquire two or more cosmetic variations of {n} distinct cards.', 'variantPairs', [10, 25, 100], { lesser: 200 }),
  A('CL08', 'Collection', 'Student of Knotwood', 'Acquire {n}% of the Knotwood set.', 'setPct', [25, 50, 75], { primary: 30 }),
  A('CL09', 'Collection', 'Archivist of Knotwood', 'Acquire all 280 Knotwood cards.', 'distinct', [280], { primary: 300 }),
  A('CL10', 'Collection', 'The Complete Bestiary', 'Acquire all 85 Knotwood Identities.', 'distinctIdentities', [85], { primary: 150 }),
  A('CL11', 'Collection', 'All Walks of Life', 'Complete the Identity collection of {n} Knotwood factions.', 'factionsComplete', [1, 4, 8], { primary: 30 }),
  A('CL12', 'Collection', 'Beyond the Forest', 'Complete {n} regional card sets.', 'regionSets', [2, 5, 10, 22], { primary: 100 }, { cap: 'regions' }),
  // Special: only while that kind of event runs; missed editions never block completion
  A('SP01', 'Special', 'The First Generation', 'Complete an eligible match during the launch event.', 'launchMatches', [1], { primary: 25 }, { event: 'launch' }),
  A('SP02', 'Special', 'Witness to Time', 'Complete an eligible match during an anniversary event.', 'anniversaryMatches', [1], { primary: 25 }, { event: 'anniversary' }),
  A('SP03', 'Special', 'A New Frontier', 'Complete an eligible match during a regional expansion event.', 'expansionMatches', [1], { primary: 25 }, { event: 'expansion' }),
];
// Faction and region mastery (GDD 2.5 broader mastery). A faction track counts a match with
// two or more different Identities of that faction; the region track a match with three or
// more different Knotwood cards of at least two Card Types. Victories are not required.
export const FACTION_TRACKS = Object.fromEntries(Object.entries(C.FACTION_INFO).map(([f, i]) => [f, i.mastery]));
export const MASTERY_TIERS = [25, 75, 150, 300];
export const MASTERY_NAMES = ['Initiate', 'Adherent', 'Devotee', 'Paragon'];
export const REGION_TIERS = [50, 150, 300, 500];
export const REGION_NAMES = ['Into the Woods', 'Forest Dweller', 'Child of Knotwood', 'Legend of Knotwood'];
for (const [f, name] of Object.entries(FACTION_TRACKS)) {
  AWARDS.push(A('MF-' + f, 'Mastery', name, `Play {n} qualifying matches with at least two different ${f} Identities.`, 'faction_' + f, MASTERY_TIERS, { lesser: 200 }, { tierNames: MASTERY_NAMES, faction: f }));
}
AWARDS.push(A('MR09', 'Mastery', 'Legend of Knotwood', 'Play {n} qualifying matches with at least three different Knotwood cards of two or more Card Types.', 'region_knotwood', REGION_TIERS, { lesser: 250 }, { tierNames: REGION_NAMES, region: 'Knotwood' }));
export const awardById = (id) => AWARDS.find((a) => a.id === id) || null;

// Special events (provisional dates, retuned by live operations).
export const SPECIAL_EVENTS = [
  { id: 'launch-2026', kind: 'launch', name: 'Launch Celebration', from: Date.UTC(2026, 11, 1), to: Date.UTC(2027, 0, 31, 23, 59, 59) },
  { id: 'anniversary-2027', kind: 'anniversary', name: 'First Anniversary', from: Date.UTC(2027, 11, 1), to: Date.UTC(2027, 11, 14, 23, 59, 59) },
];
export const activeEvents = (now = Date.now()) => SPECIAL_EVENTS.filter((e) => e.from <= now && now <= e.to);
const EVENT_COUNTERS = { launch: 'launchMatches', anniversary: 'anniversaryMatches', expansion: 'expansionMatches' };
// Content the collection milestones can reach today.
export const RELEASED_REGIONS = 1;
function capOf(cap) {
  if (cap === 'cards') return CARD_IDS.length;
  if (cap === 'identities') return allCards().filter((c) => c.type === 'Identity').length;
  if (cap === 'regions') return RELEASED_REGIONS;
  return Infinity;
}
// How an Award stands for display and completion: which tiers can be earned at all, and
// whether a Special Award's event is running, scheduled, over or not yet announced.
export function awardStatus(a, acct, now = Date.now()) {
  const st = (acct.awards && acct.awards[a.id]) || { tier: 0, at: [] };
  const tier = Math.min(st.tier || 0, a.tiers.length);
  const open = a.cap ? a.tiers.filter((t) => t <= capOf(a.cap)).length : a.tiers.length;
  let event = null, state = tier >= a.tiers.length ? 'complete' : tier ? 'earned' : 'locked';
  if (a.event) {
    const evs = SPECIAL_EVENTS.filter((e) => e.kind === a.event);
    event = evs.find((e) => e.from <= now && now <= e.to) || evs.find((e) => e.from > now) || evs[evs.length - 1] || null;
    if (!tier) state = !event ? 'unannounced' : event.from > now ? 'upcoming' : event.to < now ? 'expired' : 'locked';
  }
  if (!tier && a.hidden) state = 'secret';
  if (tier < open || tier) { /* earnable or already earned */ } else state = 'unavailable';
  // Counts toward completion unless it cannot be earned now: an expired, unannounced or
  // upcoming event, an undiscovered secret, or milestones beyond released content.
  const counts = tier > 0 || !['unannounced', 'upcoming', 'expired', 'secret', 'unavailable'].includes(state);
  return { tier, of: a.tiers.length, open: Math.max(open, tier), state, event, counts, st };
}

// ---------------------------------------------------------------------------
// Quests (13.5): generated in shared/quests.js; rewards are set here and delivered to the
// Mailbox once each, under the quest's stable id.
// ---------------------------------------------------------------------------
import { dayKey, weekKey, seasonKey } from './quests.js';
export { dayKey, weekKey, seasonKey };
// The provisional recurring budget (13.6.9): each quest pays its own currency only. A daily is
// 50 Fabric of Reality, or 40 Condensed Context for an official-mode quest, or 40 Pieces of
// Godhead for a competitive one, with 100 player XP; a weekly reward (a weekly quest or a
// Bingo milestone, three a week) is 100 / 80 / 80 with 500 player XP. Seasonal quests have
// their own authored budget: player XP and a booster.
export const QUEST_CURRENCY = { daily: { fabric: 50, context: 40, godhead: 40 }, weekly: { fabric: 100, context: 80, godhead: 80 } };
export const QUEST_REWARD = {
  daily: { fabric: 50, xp: PLAYER_XP.daily },
  weekly: { fabric: 100, xp: PLAYER_XP.weekly },
  seasonal: { xp: PLAYER_XP.seasonal, packs: { standard: 1 } },
};
// Which currency a quest pays (13.6.9): Competitive objectives pay Pieces of Godhead, the
// official modes (the weekly experiment and Tactical Trials) Condensed Context, the rest Fabric.
export function questCurrency(q) {
  const r = (q && q.req) || {};
  if (q && q.family === 'competitive') return 'godhead';
  if (q && (q.family === 'experimental' || q.family === 'custom' || r.experiment || r.trial)) return 'context';
  return 'fabric';
}
export function questRewardFor(kind, cur = 'fabric') {
  const base = { ...(QUEST_REWARD[kind] || QUEST_REWARD.daily) };
  if (QUEST_CURRENCY[kind]) { delete base.fabric; base[cur] = QUEST_CURRENCY[kind][cur]; }
  return base;
}
// Occasional cosmetic rewards that only quests grant.
const QUEST_COSMETICS = UNLOCKABLES.filter((u) => u.source.type === 'quest').map((u) => u.id);
function questReward(kind, slot, rand, q = null) {
  const reward = questRewardFor(kind, questCurrency(q));
  if ((kind === 'weekly' || kind === 'seasonal') && slot === 0 && QUEST_COSMETICS.length) reward.unlock = QUEST_COSMETICS[Math.floor(rand() * QUEST_COSMETICS.length)];
  if (kind === 'weekly' && slot === 1 && QUEST_MEDIA.length) reward.audio = [QUEST_MEDIA[Math.floor(rand() * QUEST_MEDIA.length)]];
  return reward;
}
// Quest Bingo milestones share the weekly budget: each is worth one weekly quest (13.5.9).
function milestoneReward(id, rand) {
  const reward = { ...QUEST_REWARD.weekly };
  if (id === 'second' && QUEST_MEDIA.length) reward.audio = [QUEST_MEDIA[Math.floor(rand() * QUEST_MEDIA.length)]];
  if (id === 'full' && QUEST_COSMETICS.length) reward.unlock = QUEST_COSMETICS[Math.floor(rand() * QUEST_COSMETICS.length)];
  return reward;
}
// The seasonal formats (13.5.9: a separate capped seasonal budget, no currency): player XP,
// quest cosmetics, a Radio item and the hunted creature itself in its Event variant. Each is
// granted once a season (shared/questSeason.js).
export const SEASON_REWARD = {
  stage: { xp: 200 }, final: { xp: 400 }, hunt: { xp: 400 }, restore: { xp: 300 },
  personal: [{ xp: 150 }, { xp: 250 }, { xp: 400 }], encounter: [{ xp: 150 }, { xp: 250 }],
};
// The hunted creature's own Event palette (the first authored one), or its Original.
const eventVid = (id) => { const v = variantsOf(id).find((x) => x.category === 'Event') || variantsOf(id)[0]; return v ? v.vid : null; };
function seasonReward(acct) {
  return (id, rand, info = {}) => {
    const fresh = QUEST_COSMETICS.filter((u) => !(acct.unlocks || []).includes(u));
    const pool = makeRng(hashString('season-cosmetics:' + info.key)).shuffle([...(fresh.length ? fresh : QUEST_COSMETICS)]);
    const cosmetic = pool.length ? { unlock: pool[(info.k || 0) % pool.length] } : {};
    switch (id) {
      case 'stage': return { ...SEASON_REWARD.stage };
      case 'final': return { ...SEASON_REWARD.final, ...cosmetic };
      case 'restore': return { ...SEASON_REWARD.restore, ...cosmetic };
      case 'hunt': return { ...SEASON_REWARD.hunt, ...(info.card ? { cards: [{ id: info.card, n: 1, variant: eventVid(info.card), src: 'quest' }] } : {}) };
      case 'personal0': case 'personal1': case 'personal2': return { ...SEASON_REWARD.personal[+id.slice(-1)] };
      case 'encounter0': case 'encounter1': return { ...SEASON_REWARD.encounter[+id.slice(-1)] };
      case 'media': return QUEST_MEDIA.length ? { audio: [QUEST_MEDIA[hashString('season-media:' + info.key) % QUEST_MEDIA.length]] } : { xp: 200 };
      case 'cosmetic': return { ...cosmetic };
      default: return null;
    }
  };
}
export function questCtx(acct) {
  return { owned: (id) => (acct.collection && acct.collection[id] ? acct.collection[id].n : 0), reward: questReward, milestoneReward, seasonReward: seasonReward(acct) };
}
// Refresh rotations; unfinished quests simply expire (no attendance requirement).
export function refreshQuests(acct, t = Date.now()) { const ctx = questCtx(acct); Q.refresh(acct, t, ctx); QS.refreshSeason(acct, t, ctx); return acct; }
export function allQuests(acct) { const S = Q.ensureState(acct); return [...S.daily, ...S.weekly, ...S.seasonal]; }
// Deliver what a quest step granted, each grant once (13.5.3: idempotent grants).
function deliverQuests(acct, res, now) {
  const S = Q.ensureState(acct);
  for (const g of res.grants) {
    if (S.granted.includes(g.key)) continue;
    S.granted.push(g.key);
    if (g.reward) mail(acct, { from: 'Quests', subject: g.title, body: g.body, rewards: [g.reward], now });
  }
  if (S.granted.length > 400) S.granted = S.granted.slice(-300);
  return res;
}
// What a step did, as plain data for the results screen.
export function questReport(res) {
  const pick = (q) => ({ uid: q.uid, kind: q.kind, icon: q.icon || '📜', text: q.text, progress: q.progress, n: q.n, done: q.done, unpaid: !!q.unpaid });
  return { completed: res.completed.map(pick), progressed: res.progressed.filter((q) => !res.completed.includes(q)).map(pick), milestones: res.milestones.map((m) => ({ ...m })), season: (res.season || []).map((x) => ({ ...x })) };
}
export function questMatch(acct, sum, xpCards = [], now = Date.now()) {
  refreshQuests(acct, now);
  const F = Q.matchFacts(sum, { xpCards });
  const res = Q.applyMatch(acct, F, now);
  QS.seasonMatch(acct, F, res, now);
  QS.settleSeason(acct, res, now);
  return questReport(deliverQuests(acct, res, now));
}
export function questActivity(acct, ev, now = Date.now()) {
  refreshQuests(acct, now);
  const res = Q.applyActivity(acct, ev, now, { col: () => collectionCounters(acct) });
  QS.settleSeason(acct, res, now);
  return questReport(deliverQuests(acct, res, now));
}
// A player's own step in a seasonal format (choose a route, name a creature, place a fragment,
// read the campaign totals). fn(acct, res, now) → what it did. Returns { out, report }.
export function seasonStep(acct, fn, now = Date.now()) {
  refreshQuests(acct, now);
  const res = QS.blankSeasonResult();
  const out = fn(acct, res, now);
  QS.settleSeason(acct, res, now);
  return { out, report: questReport(deliverQuests(acct, res, now)) };
}
export function replaceQuest(acct, uid, now = Date.now()) { refreshQuests(acct, now); return Q.replaceDaily(acct, uid, now, questCtx(acct)); }
export function replaceBingoSquare(acct, boardKey, idx, now = Date.now()) { refreshQuests(acct, now); return Q.replaceSquare(acct, boardKey, idx, now, questCtx(acct)); }

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
export function newAccount({ name = 'Wanderer', id = null, now = Date.now() } = {}) {
  const acct = {
    v: 1,
    id: id || 'acct-' + hashString(name + ':' + now).toString(36),
    name, created: now,
    xp: 0,
    currency: { ...W.blankBalances(), ...START_CURRENCY },
    ledger: { seq: 0, entries: [], totals: {}, bySrc: {}, receipts: [] },
    // Codex knowledge (9.23): Bestiary entries bought with Condensed Context (shared/knowledge.js).
    knowledge: { v: 1, bestiary: [], receipts: [] },
    collection: {},       // cardId -> count index kept from the copies: { n, variants: { vid: n }, vseen, protect, acquired }
    copies: {},           // copy uid -> one permanent card copy (shared/copies.js)
    copiesV: 1,
    msLedger: {},         // cardId -> { milestone level: when } personally earned card milestones
    prefArt: {},          // cardId -> preferred Variant ID
    registry: {},         // this profile's serial registry (shared/registry.js)
    decks: [],            // saved decks
    activeDeck: null,
    unlocks: UNLOCKABLES.filter((u) => u.source.type === 'default').map((u) => u.id),
    equipped: { portrait: 'portrait-acorn', banner: 'banner-dusk', cardBack: 'back-knotwood', frame: 'frame-bark', title: 'title-wanderer', board: 'board-knotwood', menuBg: 'menu-canopy', finale: 'finale-leaves', announcer: 'announcer-warden', decor: 'decor-none', emotes: ['emote-wave', 'emote-gg', 'emote-think'], showcase: [] },
    awards: {},           // id -> { tier, at: [] }
    tracked: [],          // up to three tracked Awards
    counters: {},         // lifetime counters
    quests: Q.blankState(),
    mailbox: [],
    history: [],
    tournaments: [],      // tournaments played to the end on a game server (6.3)
    discoveries: {},      // mechanical discovery from public encounters (09.12)
    codexRead: {},
    wishlist: [],
    gifts: { sent: [], received: [] },
    ai: newAiRecord(),
    rating: Object.fromEntries(C.FORMAT_IDS.map((f) => [f, { r: 1000, peak: 1000, games: 0, season: seasonKey(now), seasonPeak: 1000, seasonGames: 0, seasonWins: 0 }])),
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

export function mail(acct, { from = 'The Knotwood Post', subject, body = '', rewards = [], pinned = false, link = null, now = Date.now() }) {
  const m = { id: 'm' + (++acct.seq) + '-' + now.toString(36), from, subject, body, at: now, read: false, rewards, claimed: false, pinned };
  if (link) m.link = link; // { route, params, label }: a deep link into the screen that holds the real item
  acct.mailbox.unshift(m);
  if (acct.mailbox.length > 120) acct.mailbox = acct.mailbox.filter((x, i) => i < 100 || !x.claimed);
  return m;
}

// Grant a bundle of rewards immediately. Returns a list of human-readable lines.
export function grant(acct, r, lines = [], src = null) {
  if (!r) return lines;
  if (r.kind === 'currency') r = { [r.cur]: r.n, src: r.src };
  if ('lesser' in r || 'primary' in r) r = W.fromLegacy(r); // a reward written before the five currencies
  for (const [k, n] of W.grantParts(acct, r, src || r.src || 'Reward')) lines.push(`${CURRENCY[k].icon} +${n.toLocaleString('en-US')} ${CURRENCY[k].name}`);
  if (r.xp) addPlayerXp(acct, r.xp, lines);
  for (const u of [r.unlock, r.unlock2, ...(r.unlocks || [])]) if (u) unlock(acct, u, lines);
  if (r.cards) for (const c of r.cards) addCard(acct, c.id, c.n || 1, c.variant ?? null, false, lines, { src: c.src || r.src || 'reward' });
  if (r.audio) for (const a of r.audio) grantMedia(acct, a, lines);
  if (r.packs) for (const [key, n] of Object.entries(r.packs)) addPacks(acct, key, n, lines);
  return lines;
}
// Unopened boosters (keys as the Shop names them: standard, collector, themed:<Faction>).
export function addPacks(acct, key, n = 1, lines = []) {
  const [kind, faction] = String(key).split(':');
  const names = { standard: 'Knotwood Forest Booster', collector: 'Collector Booster', themed: 'Themed Booster' };
  if (!names[kind] || (kind === 'themed' ? !C.FACTIONS.includes(faction) : faction) || !Number.isInteger(n) || n < 1) return false;
  acct.inventory = acct.inventory || { packs: {} };
  acct.inventory.packs = acct.inventory.packs || {};
  acct.inventory.packs[key] = (acct.inventory.packs[key] || 0) + n;
  lines.push(`🎁 ${n} × ${names[kind]}${faction ? ' · ' + faction : ''}`);
  return true;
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
  (acct.unlockedAt || (acct.unlockedAt = {}))[id] = Date.now(); // the date acquired (GDD 9.7)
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
    W.credit(acct, 'fabric', r.fabric, 'Player level');
    for (const u of UNLOCKABLES) if (u.source.type === 'level' && u.source.level === L) unlock(acct, u.id, lines);
    if (r.unlock2) unlock(acct, r.unlock2, lines);
    for (const id of mediaUnlocksAtLevel(L)) grantMedia(acct, id, lines);
  }
  return after - before;
}
// Issue n new copies of a card (Level 1, no history) in the given variant: a Variant ID, or a
// palette index from older data. The foil flag is ignored: only Infinite cards are foil, and
// that follows from the card (8.2.2). Returns the new copies.
export function addCard(acct, id, n = 1, variant = null, foil = false, lines = null, { src = 'reward', origin = 'D', now = Date.now(), sn = null } = {}) {
  const c = getCard(id);
  if (!c || c.token) return [];
  CP.ensure(acct);
  const vid = variant == null ? null : String(variant).startsWith('KIT') ? variant : legacyVariant(id, variant);
  const out = [];
  for (let i = 0; i < n; i++) out.push(CP.mint(acct, id, { v: vid, origin, src, now, sn: n === 1 ? sn : null }));
  if (lines) lines.push(`🃏 ${c.name}${n > 1 ? ' ×' + n : ''}${vid && variantInfo(vid) && variantInfo(vid).category !== 'Original' ? ` (${variantInfo(vid).name})` : ''}`);
  return out.filter(Boolean);
}
export function owned(acct, id) { return acct.collection[id] ? acct.collection[id].n : 0; }

// Collection-derived counters. Collection Awards use lifetime acquisitions (GDD 2.5): an
// entry stays in the collection record after its last copy is recycled, so recycling never
// lowers these. Cosmetic variations count every palette ever acquired.
export function collectionCounters(acct) {
  const ids = Object.keys(acct.collection).filter((id) => getCard(id));
  const cards = ids.map(getCard);
  const types = new Set(cards.map((c) => c.type));
  const rar = new Set(cards.map((c) => c.rarity));
  const factions = {};
  for (const c of allCards()) if (c.type === 'Identity') { factions[c.faction] = factions[c.faction] || { total: 0, have: 0 }; factions[c.faction].total++; if (acct.collection[c.id]) factions[c.faction].have++; }
  const seen = (e) => Object.keys({ ...(e.vseen || {}), ...(e.variants || {}) }).length;
  return {
    distinct: ids.length,
    distinctIdentities: cards.filter((c) => c.type === 'Identity').length,
    sevenTypes: types.size,
    sevenRarities: rar.size,
    infinite: cards.filter((c) => c.rarity === 'Infinite' && c.type === 'Identity').length,
    variantPairs: ids.filter((id) => seen(acct.collection[id]) >= 2).length,
    setPct: Math.floor((ids.length / CARD_IDS.length) * 100),
    factionsComplete: Object.values(factions).filter((f) => f.have === f.total).length,
    regionSets: ids.length >= CARD_IDS.length ? 1 : 0,
  };
}
// Competitive seasons (CP07 / CP08): a season counts once it has ended, with the five placement
// matches; it is "advanced" when any format finished at Crystal or above.
export const SEASON_MIN_MATCHES = 5;
export const ADVANCED_RANK = 4; // Crystal
export function rankIndex(rating) { return RANKS.indexOf(rankOf(rating).rank); }
export function seasonRecords(acct, now = Date.now()) {
  const cur = seasonKey(now);
  let compSeasons = 0, eliteSeasons = 0;
  for (const [k, S] of Object.entries((acct.comp && acct.comp.seasons) || {})) {
    if (k >= cur || (S.matches || 0) < SEASON_MIN_MATCHES) continue;
    compSeasons++;
    if (Object.values(S.rating || {}).some((r) => rankIndex(r) >= ADVANCED_RANK)) eliteSeasons++;
  }
  return { compSeasons, eliteSeasons };
}
// The current value behind an Award's counter (shared with the Profile's progress bars).
export function awardMeter(acct, now = Date.now()) {
  const col = collectionCounters(acct);
  const extra = seasonRecords(acct, now);
  const val = (k) => (k in col ? col[k] : k in extra ? extra[k] : acct.counters[k] || 0);
  return (a) => (a.counter === 'versatile' ? Math.min(val('wins_1v1'), val('wins_2v2'), val('wins_ffa4')) : val(a.counter));
}
// A tier's display name: the track's own names (mastery), roman numerals, or nothing for a
// single-tier Award (tier counts from 1).
export function awardTierName(a, tier) {
  if (a.tierNames) return a.tierNames[Math.max(0, Math.min(tier, a.tierNames.length) - 1)];
  return a.tiers.length > 1 ? roman(tier) : '';
}
// The requirement text for a tier (index from 0).
export function awardDesc(a, i = 0) {
  const k = Math.max(0, Math.min(i, a.tiers.length - 1));
  return a.desc.replace('{n}', a.tiers[k].toLocaleString('en')).replace('{label}', a.labels ? a.labels[k] : '');
}
// Re-evaluate Awards against current counters; each new tier is recorded once (with the
// date and, when a match earned it, that match) and its rewards go to the Mailbox.
export function checkAwards(acct, now = Date.now(), ctx = {}) {
  const meter = awardMeter(acct, now);
  const earned = [];
  for (const a of AWARDS) {
    const st = acct.awards[a.id] || { tier: 0, at: [] };
    if (st.tier > a.tiers.length) st.tier = a.tiers.length; // a requirement change never takes an Award away
    const v = meter(a);
    while (st.tier < a.tiers.length && v >= a.tiers[st.tier]) {
      st.tier++;
      st.at.push(now);
      if (ctx.matchId) { st.match = st.match || []; st.match[st.tier - 1] = ctx.matchId; }
      const reward = { ...a.reward };
      for (const u of UNLOCKABLES) if (u.source.type === 'award' && u.source.award === a.id && u.source.tier === st.tier) reward.unlocks = [...(reward.unlocks || []), u.id];
      earned.push({ id: a.id, name: a.name, tier: st.tier, of: a.tiers.length });
      const tierName = a.tierNames ? ` — ${awardTierName(a, st.tier)}` : a.tiers.length > 1 ? ' ' + roman(st.tier) : '';
      mail(acct, { from: 'Awards', subject: `Award earned: ${a.name}${tierName}`, body: awardDesc(a, st.tier - 1), rewards: [reward], now });
    }
    acct.awards[a.id] = st;
  }
  // Card mastery portraits (13.4) for any card already at Level 100.
  for (const [id, L] of Object.entries(acct.msLedger || {})) if (L && L[100] && getCard(id)) unlock(acct, `portrait-mastery-${id}`);
  // Collection milestones (GDD 9.8): from lifetime acquisitions, so recycling never resets or
  // repeats them; each is recorded once and its reward goes to the Mailbox to claim.
  acct.milestones = acct.milestones || {};
  for (const u of UNLOCKABLES) {
    if (u.source.type !== 'collection' || acct.milestones[u.id]) continue;
    if (acct.unlocks.includes(u.id)) { acct.milestones[u.id] = now; continue; }
    const g = collectionGoal(acct, u.source);
    if (!g.done) continue;
    acct.milestones[u.id] = now;
    mail(acct, { from: 'Codex', subject: `Collection milestone: ${g.label}`, body: `${g.text}: ${g.have} of ${g.total}. Your reward: ${u.name} (${UNLOCK_KINDS[u.kind] || u.kind}).`, rewards: [{ unlocks: [u.id] }], now });
  }
  return earned;
}
// A collection goal (GDD 9.8) by lifetime acquisitions: a faction's Identities, a rarity, or a
// share of the region. { have, total, need, done, text, label }.
export function collectionGoal(acct, s) {
  let list;
  if (s.faction) list = allCards().filter((c) => c.type === 'Identity' && c.faction === s.faction);
  else if (s.rarity) list = CARD_IDS.map(getCard).filter((c) => c && c.rarity === s.rarity);
  else list = CARD_IDS.map(getCard).filter(Boolean);
  const total = list.length, have = list.filter((c) => acct.collection[c.id]).length;
  const need = s.pct ? Math.ceil((total * s.pct) / 100) : total;
  const region = s.region || C.SET.region;
  const text = s.faction ? `Own every ${s.faction} Identity` : s.rarity ? `Own every ${s.rarity} card` : s.pct && s.pct < 100 ? `Own ${s.pct}% of ${region}` : `Own every ${region} card`;
  const label = s.faction ? `${s.faction} collection complete` : s.rarity ? `${s.rarity} collection complete` : s.pct && s.pct < 100 ? `${s.pct}% of ${region}` : `${region} complete`;
  return { have, total, need, done: total > 0 && have >= need, text, label };
}
export function roman(n) { return ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][n] || String(n); }

// Bump a lifetime counter and progress any quest tracking it. subject: { card } or { trial }.
// Count an activity; returns what it did to quests (questReport), for a notice.
export function bump(acct, counter, n = 1, now = Date.now(), subject = null) {
  if (!n) return null;
  acct.counters[counter] = (acct.counters[counter] || 0) + n;
  return questActivity(acct, { counter, n, ...(subject || {}) }, now);
}

// Claiming (GDD A.8.1): each message is claimed whole or not at all, under a receipt named
// after the message's stable id. A second claim of the same message grants nothing and
// returns null (its receipt stays on the message); a claim that fails part way puts the
// account back as it was, so the message stays unclaimed and can be claimed again.
export const RECEIPTS_KEPT = 200;
function restore(acct, snap) {
  for (const k of Object.keys(acct)) if (!(k in snap)) delete acct[k];
  Object.assign(acct, snap);
}
export function claimMail(acct, id, now = Date.now()) {
  const m = acct.mailbox.find((x) => x.id === id);
  if (!m || m.claimed) return null;
  acct.claimReceipts = Array.isArray(acct.claimReceipts) ? acct.claimReceipts : [];
  const rid = 'rc-' + m.id;
  if (acct.claimReceipts.some((r) => r.id === rid)) { m.claimed = true; m.read = true; return null; }
  const snap = JSON.parse(JSON.stringify(acct));
  const lines = [];
  try {
    for (const r of m.rewards) {
      if (r.kind === 'starter') continue; // handled by the client flow (claimStarter)
      grant(acct, r, lines);
    }
  } catch (e) {
    restore(acct, snap);
    const failed = acct.mailbox.find((x) => x.id === id);
    if (failed) failed.claimError = String((e && e.message) || e).slice(0, 120);
    return null;
  }
  m.claimed = true;
  m.read = true;
  delete m.claimError;
  m.receipt = { id: rid, at: now };
  acct.claimReceipts.unshift({ id: rid, mail: m.id, subject: m.subject, at: now, lines: lines.slice(0, 20) });
  if (acct.claimReceipts.length > RECEIPTS_KEPT) acct.claimReceipts.length = RECEIPTS_KEPT;
  checkAwards(acct);
  return lines;
}
// Claim All: every independent eligible message on its own receipt. One that fails stays
// unclaimed and is counted in lines.failed; the others are kept.
export function claimAll(acct, now = Date.now()) {
  const lines = [];
  let failed = 0;
  // Gifts are opened one by one, through the game server (client/js/gifts.js).
  const ids = acct.mailbox.filter((m) => !m.claimed && !m.gift && m.rewards.length && !m.rewards.some((r) => r.kind === 'starter')).map((m) => m.id);
  for (const id of ids) {
    const got = claimMail(acct, id, now);
    if (got) lines.push(...got);
    else if (acct.mailbox.some((m) => m.id === id && !m.claimed)) failed++;
  }
  lines.failed = failed;
  return lines;
}

// ---------------------------------------------------------------------------
// Match results -> progression. summary comes from summarizeMatch() below.
// ---------------------------------------------------------------------------
// Meaningful participation (GDD 2.5, 13.2, 20.9): an eligible match earns progression
// only once the player has taken part. Three actions of any kind (deploying, claiming,
// building, moving, attacking, abilities, cards, responses) are enough; damage alone
// never decides it. A match that ends sooner, by a surrender on either side, a
// disconnection or inactivity, is still recorded, but earns no XP, Awards or quest progress.
export const PARTICIPATION_MIN = 3;
const PARTICIPATION_STATS = ['summons', 'zones', 'builds', 'attacks', 'abilities', 'actions', 'events', 'equips', 'consumables', 'retaliations', 'responses'];
export function participationActions(st = {}) {
  return PARTICIPATION_STATS.reduce((n, k) => n + (st[k] || 0), 0) + ((st.tiles || 0) > 0 ? 1 : 0);
}
export const participated = (sum) => !sum.noContest && participationActions(sum.stats) >= PARTICIPATION_MIN;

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
  // The exact copies this seat brought (18.2): each one's usage and contribution, for card XP
  // and the copy's lifetime record (13.2, J.4). Internal copy ids stay with the owner.
  const copyUse = {};
  for (const I of Object.values(s.inst)) {
    if (I.owner !== seat || !I.copy) continue;
    copyUse[I.copy] = { id: I.cardId, used: (st.instUse || {})[I.iid] || 0, contrib: (st.instContrib || {})[I.iid] || 0 };
  }
  const played = Object.keys(st.cardsUsed).filter((id) => st.cardsUsed[id] > 0).map(getCard).filter(Boolean);
  const types = new Set(played.map((c) => c.type));
  const idents = played.filter((c) => c.type === 'Identity');
  const factions = new Set(idents.map((c) => c.faction));
  const classes = new Set(idents.map((c) => c.cls));
  // The starting deck: the match-time list, or every card instance this seat began with.
  // Engine entries ({ id, copy, v }) count as their card id; copies are reported in copyUse.
  const metaList = meta.deckList ? meta.deckList.map((x) => (typeof x === 'string' ? x : x && x.id)).filter(Boolean) : null;
  const deck = metaList || Object.values(s.inst).filter((I) => I.owner === seat && !I.token).map((I) => I.cardId);
  const deckIds = deck.map(getCard).filter((c) => c && c.type === 'Identity');
  let maxLanes = 0;
  for (const l of Object.values(s.lanes)) if (l.zone && l.zone.owner === seat) maxLanes++;
  const f = st.f || {};
  const mates = s.players.filter((Q) => Q.idx !== seat && Q.team === P.team);
  const feats = {
    homeSafe: s.format === '1v1' && !!f.homeAll && !f.homeLost,
    odds: s.format === '1v1' && !!f.trailed,
    lastStand: s.format === '1v1' && !!f.lastStand,
    notToday: Object.values(s.units).some((u) => u.owner === seat && u.notToday),
    homeless: !!f.rebuilt,
    cycle: (st.reshuffles || 0) > 0,
    unyielding: P.alive && st.builds >= 3 && !st.structLost,
    together: s.format === '2v2' && P.alive && mates.every((Q) => Q.alive),
    absence: s.format === '2v2' && P.alive && mates.some((Q) => !Q.alive),
    noGround: (st.rebuilds || 0) > 0,
    voidCross: !!f.voidCross,
    helped: (st.helps || 0) > 0,
    aided: (st.aids || 0) > 0,
    underdog: deckIds.length > 0 && deckIds.every((c) => c.rarity === 'Base' || c.rarity === 'Bronze') && st.summons > 0,
  };
  return {
    id: meta.id || `match-${s.seed}-${s.turn}`,
    at: meta.at || Date.now(),
    mode: meta.mode || 'practice', format: s.format, eligible: !!meta.eligible,
    won, draw, noContest: !!res.noContest, placement, team, seat, surrendered: !!P.surrendered,
    rounds: s.round, turns: s.turn, duration: meta.duration || 0, rules: s.rulesVersion || C.RULES_VERSION,
    deckName: meta.deckName || 'Deck', deckList: metaList, deckSize: meta.deckSize || null,
    opponents: meta.opponents || [], band: meta.band || null, aiSkill: meta.aiSkill,
    stats: { ...st, cardsUsed: undefined, contrib: undefined, abil: undefined, f: undefined, drawnC: undefined, discC: undefined, instUse: undefined, instContrib: undefined, maxLanes: Math.max(st.maxLanes || 0, maxLanes) },
    flow: { drawn: { ...(st.drawnC || {}) }, discarded: { ...(st.discC || {}) } }, deckId: meta.deckId || null,
    abil: { ...(st.abil || {}) }, quest: meta.quest || null, loan: !!meta.loan, experiment: meta.experiment || null,
    used, copyUse, sevenTypes: types.size === 7, factions: factions.size, classes: classes.size, maxLanes: Math.max(st.maxLanes || 0, maxLanes), feats,
    replay: meta.replay || null,
  };
}

// Deck compositions (GP41 / GP42): two decks are meaningfully different when at least a
// quarter of their cards differ.
export const DECK_DIFFERENCE = 0.25;
const countsOf = (list) => { const m = {}; for (const id of list || []) m[id] = (m[id] || 0) + 1; return m; };
const sizeOf = (m) => Object.values(m).reduce((a, b) => a + b, 0);
export function deckDifference(a, b) {
  let same = 0;
  for (const [id, n] of Object.entries(a)) same += Math.min(n, b[id] || 0);
  const size = Math.max(sizeOf(a), sizeOf(b));
  return size ? 1 - same / size : 0;
}
function noteDeckComposition(acct, list) {
  if (!list || !list.length) return false;
  const m = countsOf(list);
  acct.deckComps = acct.deckComps || [];
  if (acct.deckComps.some((c) => deckDifference(c, m) < DECK_DIFFERENCE)) return false;
  if (acct.deckComps.length < 40) acct.deckComps.push(m);
  return true;
}

// The modes whose results form the public career (2.3); Custom Games, practice, quest battles
// and experiments are recorded apart.
export const PUBLIC_MODES = ['quick', 'competitive', 'tournament'];
// A deck's statistical revision (2.3): its card composition. Identical compositions share one.
export function revisionKey(list) {
  const n = {};
  for (const id of list || []) n[id] = (n[id] || 0) + 1;
  return Object.keys(n).sort().map((id) => `${id}x${n[id]}`).join(',');
}
// Personal records (2.3): lifetime bests from public matches, each with the match it came from.
export const RECORD_KINDS = [
  ['duration', 'Longest match'], ['kills', 'Most opposing Identities defeated'], ['builds', 'Most Structures built'],
  ['dmgDealt', 'Most damage dealt'], ['peakUnits', 'Most Identities in play at once'], ['captures', 'Most Lanes captured'],
];
function noteRecords(acct, sum) {
  if (!PUBLIC_MODES.includes(sum.mode) || sum.noContest) return;
  const R = acct.records || (acct.records = {});
  const ref = { id: sum.id, at: sum.at, format: sum.format, mode: sum.mode, deckName: sum.deckName };
  for (const [k] of RECORD_KINDS) {
    const v = k === 'duration' ? sum.duration || 0 : (sum.stats && sum.stats[k]) || 0;
    if (v > 0 && (!R[k] || v > R[k].v)) R[k] = { v, ...ref };
  }
  const bm = acct.stats.byMode[sum.mode];
  if (bm && sum.won && (!R.streak || bm.streak > R.streak.v)) R.streak = { v: bm.streak, ...ref };
}
// A saved deck's record of one match (2.3): its lifetime totals, and the statistical revision
// it played as. A revision is recorded only when a changed deck takes part in a match;
// identical compositions reuse the same revision, and renaming creates none.
export function noteDeckMatch(acct, deckId, sum, now = Date.now()) {
  const deck = deckId && acct.decks.find((d) => d.id === deckId);
  if (!deck) return null;
  deck.stats = deck.stats || { matches: 0, wins: 0 };
  deck.lastPlayed = now;
  if (sum.noContest) return deck;
  deck.stats.matches++;
  if (sum.won) deck.stats.wins++;
  if (sum.draw) deck.stats.draws = (deck.stats.draws || 0) + 1;
  const list = sum.deckList && sum.deckList.length ? sum.deckList : Object.entries(deck.cards).flatMap(([id, n]) => Array(n).fill(id));
  const key = revisionKey(list);
  deck.revs = deck.revs || [];
  let R = deck.revs.find((x) => x.key === key);
  if (!R) {
    const cards = {};
    for (const id of list) cards[id] = (cards[id] || 0) + 1;
    R = { key, n: deck.revs.length + 1, cards, first: now, rules: sum.rules || null, matches: 0, wins: 0, draws: 0 };
    deck.revs.push(R);
    if (deck.revs.length > 30) deck.revs.splice(0, deck.revs.length - 30);
  }
  R.matches++; R.last = now;
  if (sum.won) R.wins++; else if (sum.draw) R.draws++;
  const h = acct.history.find((x) => x.id === sum.id);
  if (h) { h.deckId = deck.id; h.revN = R.n; }
  return deck;
}
// Per-card use in one match with a saved deck (GDD 7.2.3): [drawn, played, discarded] for each
// card of the deck or played from it, so deck statistics can show card-level use.
export function matchCardFlow(sum) {
  const flow = sum.flow || { drawn: {}, discarded: {} };
  const out = {};
  for (const id of new Set([...(sum.deckList || []), ...Object.keys(sum.used || {}), ...Object.keys(flow.drawn || {}), ...Object.keys(flow.discarded || {})])) {
    const row = [(flow.drawn || {})[id] || 0, ((sum.used || {})[id] && sum.used[id].used) || 0, (flow.discarded || {})[id] || 0];
    if (row.some(Boolean)) out[id] = row;
  }
  return out;
}
// Deck performance over a list of history entries (GDD 7.2.3): general, combat, territory,
// deployment, card-level use and results by the opponents' main faction. Every figure carries
// its sample size; entries recorded before a measure existed count as zero for it.
export function deckPerformance(list) {
  const P = { matches: 0, wins: 0, losses: 0, draws: 0, time: 0, best: 0, combat: { dmgDealt: 0, dmgTaken: 0, kills: 0, losses: 0 }, territory: { zones: 0, captures: 0, lanesLost: 0, reclaims: 0, builds: 0, structKills: 0, structLost: 0 }, deploy: { summons: 0 }, cards: {}, cardMatches: 0, vs: {}, team: { matches: 0, wins: 0 }, solo: { matches: 0, wins: 0 } };
  let streak = 0;
  for (const h of [...list].sort((a, b) => (a.at || 0) - (b.at || 0))) {
    if (h.noContest) continue;
    P.matches++; P.time += h.duration || 0;
    if (h.won) { P.wins++; streak++; P.best = Math.max(P.best, streak); } else { streak = 0; if (h.draw) P.draws++; else P.losses++; }
    const s = h.stats || {};
    for (const k of Object.keys(P.combat)) P.combat[k] += s[k] || 0;
    for (const k of Object.keys(P.territory)) P.territory[k] += s[k] || 0;
    P.deploy.summons += s.summons || 0;
    if (h.cards) { P.cardMatches++; for (const [id, r] of Object.entries(h.cards)) { const c = P.cards[id] || (P.cards[id] = [0, 0, 0, 0]); c[0] += r[0]; c[1] += r[1]; c[2] += r[2]; if (r[1]) c[3]++; } }
    const side = h.format === '2v2' ? P.team : P.solo;
    side.matches++; if (h.won) side.wins++;
    for (const o of h.opponents || []) {
      if (o.ally || !o.faction) continue;
      const v = P.vs[o.faction] || (P.vs[o.faction] = { matches: 0, wins: 0, draws: 0 });
      v.matches++; if (h.won) v.wins++; else if (h.draw) v.draws++;
    }
  }
  P.avg = P.matches ? P.time / P.matches : 0;
  return P;
}
// The copies a match's card XP goes to: the exact copies the summary names, or (for summaries
// without them: older records, decks played before copies existed) the highest-level copy of
// each used card. Each copy's record of the match is kept here too.
export function copyGains(acct, sum) {
  CP.ensure(acct);
  const out = [];
  const use = sum.copyUse && Object.keys(sum.copyUse).length ? sum.copyUse : null;
  const entries = use ? Object.entries(use) : Object.entries(sum.used || {}).map(([id, u]) => { const b = CP.bestCopy(acct, id); return b ? [b.uid, { id, ...u }] : null; }).filter(Boolean);
  for (const [uid, u] of entries) {
    const cp = CP.copy(acct, uid);
    const c = cp && getCard(cp.id);
    if (!c) continue;
    const gain = cardXpForMatch(c.type, { used: u.used > 0, contrib: u.contrib, won: sum.won });
    if (!gain) continue;
    out.push({ cp, c, gain });
  }
  return out;
}
// Each copy's own lifetime record (J.4): matches included and used, results, contribution.
function noteCopies(acct, sum) {
  if (!sum.copyUse) return;
  for (const [uid, u] of Object.entries(sum.copyUse)) {
    const cp = CP.copy(acct, uid);
    if (!cp) continue;
    const L = cp.life || (cp.life = CP.blankLife());
    L.matches++;
    if (u.used > 0) L.used++;
    L.contrib += u.contrib || 0;
    if (sum.won) L.wins++; else if (sum.draw) L.draws++; else L.losses++;
    if (sum.won && !L.firstWin) L.firstWin = sum.at || Date.now();
  }
}
export function applyMatch(acct, sum, now = Date.now()) {
  const lines = [];
  CP.ensure(acct);
  W.ensureWallet(acct, now);
  // The match is settled: the copies it locked are free again (7.10.7).
  CP.unlockCopies(acct, (l) => l.kind === 'match' || l.kind === 'queue');
  const cardLines = [];
  const rev = sum.deckList && sum.deckList.length ? revisionKey(sum.deckList) : null;
  acct.history.unshift({
    id: sum.id, at: sum.at, mode: sum.mode, format: sum.format, won: sum.won, draw: sum.draw, noContest: sum.noContest,
    placement: sum.placement, rounds: sum.rounds, duration: sum.duration, deckName: sum.deckName, deckList: sum.deckList,
    opponents: sum.opponents, stats: sum.stats, saved: false, eligible: sum.eligible, seat: sum.seat, rules: sum.rules, replay: sum.replay || null,
    surrendered: !!sum.surrendered, ...(sum.eligible && !sum.noContest && !participated(sum) ? { noProgress: true } : {}),
    deckId: sum.deckId || null, rev, ...(sum.deckId ? { cards: matchCardFlow(sum) } : {}),
  });
  if (acct.history.length > 200) acct.history = acct.history.filter((h, i) => i < 150 || h.saved);
  // Per-mode statistics are kept for every mode; progression only for eligible matches.
  const bm = acct.stats.byMode[sum.mode] || (acct.stats.byMode[sum.mode] = { matches: 0, wins: 0, losses: 0, draws: 0, time: 0, streak: 0, best: 0 });
  bm.matches++; bm.time += sum.duration || 0;
  if (sum.surrendered) bm.surrenders = (bm.surrenders || 0) + 1; // tracked apart from other defeats (2.3)
  // A voided match (no contest) is recorded but never counts as a defeat or in performance (2.3).
  if (sum.noContest) bm.noContest = (bm.noContest || 0) + 1;
  else if (sum.won) { bm.wins++; bm.streak++; bm.best = Math.max(bm.best, bm.streak); } else if (sum.draw) { bm.draws++; } else { bm.losses++; bm.streak = 0; }
  noteRecords(acct, sum);
  if (!sum.noContest) noteCopies(acct, sum);
  // Card statistics (2.3): usage (played, drawn, discarded) apart from inclusion (in the deck).
  const flow = sum.flow || { drawn: {}, discarded: {} };
  const incl = new Set(sum.deckList || []);
  const cardIds = new Set([...incl, ...Object.keys(sum.used), ...Object.keys(flow.drawn), ...Object.keys(flow.discarded)]);
  if (!sum.noContest) for (const id of cardIds) {
    const cs = acct.stats.cards[id] || (acct.stats.cards[id] = { used: 0, matches: 0, wins: 0 });
    if (incl.has(id)) { cs.incl = (cs.incl || 0) + 1; if (sum.won) cs.inclWins = (cs.inclWins || 0) + 1; if (sum.draw) cs.inclDraws = (cs.inclDraws || 0) + 1; }
    if (flow.drawn[id]) cs.drawn = (cs.drawn || 0) + flow.drawn[id];
    if (flow.discarded[id]) cs.discarded = (cs.discarded || 0) + flow.discarded[id];
    const u = sum.used[id];
    if (!u) continue;
    cs.used += u.used; cs.matches++; if (sum.won) cs.wins++; if (sum.draw) cs.draws = (cs.draws || 0) + 1;
    if (!cs.first) cs.first = sum.at || now; // first and latest played dates (GDD 9.6)
    cs.last = sum.at || now;
  }
  // The weekly experiment is an official Custom mode (13.6.6): it earns Condensed Context
  // and a Fabric spillover, but no XP, card mastery or rating.
  if (sum.mode === 'experimental' && !sum.noContest) {
    const played = participated(sum);
    const wk = weekKey(now);
    const oc = acct.officialClears && acct.officialClears.week === wk ? acct.officialClears : (acct.officialClears = { week: wk, ids: [] });
    const firstClear = played && !sum.surrendered && !oc.ids.includes(sum.experiment || 'experiment') && oc.ids.length < E.FIRST_CLEAR.weeklyMax;
    const earn = E.matchEarnings(sum, { played, firstClear });
    if (earn && firstClear) oc.ids.push(sum.experiment || 'experiment');
    if (earn) depositEarnings(acct, earn, sum, now);
    return { lines, cardLines, xp: 0, earn, quests: questMatch(acct, sum, [], now) };
  }
  // Quests read every match; each objective decides which modes count (shared/quests.js).
  if (!sum.eligible || sum.noContest) return { lines, cardLines, xp: 0, quests: questMatch(acct, sum, [], now) };
  if (!participated(sum)) {
    lines.push(`No progression: the match ended before you took part (${PARTICIPATION_MIN} actions are needed). It still counts in your statistics and history.`);
    return { lines, cardLines, xp: 0, noProgress: true, quests: questMatch(acct, { ...sum, eligible: false }, [], now) };
  }
  // Player XP
  const xp = PLAYER_XP.match + (sum.won ? PLAYER_XP.win : 0);
  addPlayerXp(acct, xp, lines);
  // Match earnings (13.6.3): recorded by the ledger and claimable from the Mailbox.
  const earn = E.matchEarnings(sum, { played: true });
  if (earn) depositEarnings(acct, earn, sum, now);
  // Card XP goes to each exact participating copy, once per match (13.2): every copy that was
  // used earns its type's base XP, bounded contribution bonuses and the victory bonus. Copies
  // that were included but never used earn nothing. Milestone rewards come from the account's
  // ledger: once per mechanical card and milestone, for XP this account earned itself.
  for (const g of copyGains(acct, sum)) {
    const { cp, c, gain } = g;
    const before = CP.copyLevel(cp).level;
    cp.xp = Math.min(CP.xpToMax(c.rarity), (cp.xp || 0) + gain);
    cp.life = cp.life || CP.blankLife();
    cp.life.xp += gain;
    const after = CP.copyLevel(cp).level;
    cardLines.push({ id: c.id, uid: cp.uid, v: cp.v, name: c.name, gain, before, after, rarity: c.rarity, xp: cp.xp });
    const ledger = acct.msLedger[c.id] || (acct.msLedger[c.id] = {});
    for (let L = before + 1; L <= after; L++) {
      const r = cardMilestoneReward(L);
      if (!r) continue;
      if (r.stamp) { lines.push(`🏵 ${c.name} reached Level ${L}`); (cp.hist = cp.hist || []).push({ t: now, ev: 'milestone', level: L }); }
      if (L === CP.CARD_MAX_LEVEL && !cp.unfav) cp.fav = true; // Level 100 copies are favourited (7.10.2)
      if (ledger[L]) continue; // this account already claimed this milestone for the card
      ledger[L] = now;
      if (r.fabric) W.credit(acct, 'fabric', r.fabric, 'Card milestone', { now });
      if (r.cosmetic) unlock(acct, `portrait-mastery-${c.id}`, lines);
    }
    if (after >= CP.CARD_MAX_LEVEL) CP.sync(acct, c.id);
  }
  // Counters (also progress quests)
  const st = sum.stats;
  const F = sum.feats || {};
  const add = (k, n) => bump(acct, k, n, now);
  add('matches', 1);
  add('matches_' + sum.format, 1);
  if (sum.won) { add('wins', 1); add('wins_' + sum.format, 1); }
  if (sum.mode === 'competitive') { add('compMatches', 1); if (sum.won) add('compWins', 1); }
  add('kills', st.kills); add('retaliations', st.retaliations); add('damage', st.dmgDealt); add('healed', st.healed);
  add('abilities', st.abilities); add('tiles', st.tiles); add('captures', st.captures); add('builds', st.builds);
  add('structKills', st.structKills); add('equips', st.equips); add('consumables', st.consumables); add('actions', st.actions);
  add('events', st.events); add('tactics', st.actions + st.events); add('summons', st.summons); add('zones', st.zones);
  for (const k of ['retalKills', 'manyKills', 'reclaims', 'rehoused', 'rebuilds', 'lethalSaves', 'prevented', 'stillStanding', 'chains', 'outOfReach', 'exhausted', 'perfectTiming']) add(k, st[k] || 0);
  if (F.voidCross) add('voidCross', 1);
  if (F.helped) add('helpMatches', 1);
  if (F.aided) add('aidMatches', 1);
  if (sum.won) {
    if (sum.sevenTypes) add('sevenTypesWin', 1);
    if (sum.factions >= 5) add('fiveFactionWins', 1);
    if (sum.factions >= 8) add('eightFactionWins', 1);
    if (sum.classes >= 5) add('fiveClassWins', 1);
    if (sum.deckSize === 60) add('wins60', 1);
    if (sum.deckSize === 120) add('wins120', 1);
    const wins = { homeSafe: 'homeSafeWins', odds: 'oddsWins', lastStand: 'lastStand', notToday: 'notTodayWins', homeless: 'homelessWins', cycle: 'cycleWins', unyielding: 'unyieldingWins', together: 'togetherWins', absence: 'absenceWins', noGround: 'noGroundWins', underdog: 'underdogWins' };
    for (const [k, c] of Object.entries(wins)) if (F[k]) add(c, 1);
    if (noteDeckComposition(acct, sum.deckList)) add('deckComps', 1);
  }
  acct.counters.maxLanes = Math.max(acct.counters.maxLanes || 0, sum.maxLanes || 0);
  // Special events running now
  for (const ev of activeEvents(now)) if (EVENT_COUNTERS[ev.kind]) add(EVENT_COUNTERS[ev.kind], 1);
  // Mastery tracks: two different Identities of a faction; three different cards of two types for the region
  const played = Object.entries(sum.used).filter(([, u]) => u.used > 0).map(([id]) => getCard(id)).filter(Boolean);
  const byFaction = {};
  for (const c of played) if (c.type === 'Identity') byFaction[c.faction] = (byFaction[c.faction] || 0) + 1;
  for (const [f, n] of Object.entries(byFaction)) if (n >= 2) add('faction_' + f, 1);
  if (played.length >= 3 && new Set(played.map((c) => c.type)).size >= 2) add('region_knotwood', 1);
  const quests = questMatch(acct, sum, cardLines.filter((l) => l.gain > 0).map((l) => l.id), now);
  checkAwards(acct, now, { matchId: sum.id });
  return { lines, cardLines, xp, earn, quests };
}
// Match earnings wait in one Mailbox message until claimed (13.6.3): each settled match adds
// its currencies and its private breakdown; claiming credits the wallet under one receipt and
// the next match starts a new message.
export function depositEarnings(acct, earn, sum, now = Date.now()) {
  const bundle = E.earningsBundle(earn);
  if (!W.priceParts(bundle).length) return null;
  let m = acct.mailbox.find((x) => !x.claimed && x.earnings);
  if (!m) { m = mail(acct, { from: 'Match earnings', subject: 'Match earnings', now }); m.earnings = []; }
  m.earnings.unshift({ id: sum.id, at: now, mode: sum.mode, won: !!sum.won, draw: !!sum.draw, placement: sum.placement || null, ...bundle, parts: earn.parts, score: earn.score, firstClear: earn.firstClear || 0, spill: earn.spill ? earn.spill.amount : 0 });
  if (m.earnings.length > 60) m.earnings.length = 60;
  const tot = { ...(m.rewards[0] || {}) };
  for (const [k, n] of Object.entries(bundle)) tot[k] = (tot[k] || 0) + n;
  m.rewards = [{ ...tot, src: 'Match earnings' }];
  const n = m.earnings.length;
  m.subject = n === 1 ? 'Match earnings: 1 match' : `Match earnings: ${n} matches`;
  m.body = 'What your matches earned, recorded by the shared ledger. Claim to add it to your wallet.';
  m.at = now; m.read = false;
  // Keep the newest messages first.
  acct.mailbox = [m, ...acct.mailbox.filter((x) => x !== m)];
  return bundle;
}
// The one-time introduction reward (13.6.9): 100 Fabric of Reality, through the Mailbox.
export function completeTutorial(acct, now = Date.now()) {
  acct.onboarding = acct.onboarding || {};
  acct.onboarding.stage = 'done'; acct.onboarding.tutorialDone = true;
  if (acct.onboarding.tutorialReward) return false;
  acct.onboarding.tutorialReward = now;
  mail(acct, { from: 'The Knotwood Post', subject: 'Introduction complete', body: 'Well played. Here is something for your first booster.', rewards: [{ fabric: TUTORIAL_FABRIC, src: 'Introduction' }], now });
  return true;
}

// Competitive rating (placeholder Elo until Section 21 finalizes the model), with the
// streak, peak rank and season records the Competitive Awards read. The same formula runs
// on the game server, which is authoritative for its matches: pass its result as `server`
// and the account mirrors it instead of computing its own.
export const RATING_START = 1000;
// A new season starts from a softened rating (6.3 "soft rating adjustments"; the exact rule
// belongs to Section 21): halfway back toward the starting rating.
export const SEASON_SOFTEN = 0.5;
export function ratingChange(own, games, outcome, opp) {
  const exp = 1 / (1 + Math.pow(10, (opp - own) / 400));
  const k = games < 10 ? 48 : 24;
  return Math.round(k * (outcome - exp));
}
// Move one format's rating into the current season (soft adjustment, fresh seasonal peak and
// count). Returns the season that ended, or null when the rating is already current.
export function rollSeason(r, now = Date.now()) {
  const key = seasonKey(now);
  if (r.seasonGames == null) { r.seasonGames = 0; r.seasonWins = 0; r.seasonPeak = r.r; }
  if (r.season === key) return null;
  const ended = { season: r.season, r: r.r, peak: r.seasonPeak, games: r.seasonGames, wins: r.seasonWins };
  r.r = Math.round(RATING_START + (r.r - RATING_START) * SEASON_SOFTEN);
  r.season = key; r.seasonPeak = r.r; r.seasonGames = 0; r.seasonWins = 0;
  return ended;
}
export function applyRating(acct, format, outcome, oppRating, now = Date.now(), server = null) {
  const r = acct.rating[format];
  let delta;
  if (server && Number.isFinite(server.r)) {
    delta = Number.isFinite(server.delta) ? server.delta : 0;
    mirrorRating(r, server, now);
  } else {
    rollSeason(r, now);
    delta = ratingChange(r.r, r.games, outcome, oppRating);
    r.r = Math.max(0, r.r + delta);
    r.peak = Math.max(r.peak, r.r);
    r.games++;
    r.seasonGames++;
    if (outcome === 1) r.seasonWins++;
    r.seasonPeak = Math.max(r.seasonPeak, r.r);
  }
  const comp = acct.comp || (acct.comp = { streak: {}, seasons: {} });
  comp.streak[format] = outcome === 1 ? (comp.streak[format] || 0) + 1 : 0;
  acct.counters.compStreak = Math.max(acct.counters.compStreak || 0, comp.streak[format]);
  acct.counters.peakRank = Math.max(acct.counters.peakRank || 0, rankIndex(r.r));
  const S = seasonRecord(acct, r.season || seasonKey(now));
  S.matches++;
  S.rating[format] = r.r;
  S.peak[format] = Math.max(S.peak[format] || 0, r.seasonPeak);
  S.games[format] = (S.games[format] || 0) + 1;
  if (outcome === 1) S.wins[format] = (S.wins[format] || 0) + 1;
  checkAwards(acct, now);
  return delta;
}
// The account's record of one Competitive season (Section 02): matches in all formats, and
// each format's latest rating, seasonal peak, games and wins.
export function seasonRecord(acct, key) {
  const comp = acct.comp || (acct.comp = { streak: {}, seasons: {} });
  const S = comp.seasons[key] || (comp.seasons[key] = { matches: 0, rating: {} });
  S.peak = S.peak || {}; S.games = S.games || {}; S.wins = S.wins || {};
  return S;
}
// Take the server's record for a format: rating, career and seasonal peaks, games and wins.
function mirrorRating(r, sv, now) {
  r.r = Math.max(0, Math.round(sv.r));
  r.peak = Math.max(r.r, Math.round(sv.peak ?? r.r));
  r.games = Math.max(0, sv.games | 0);
  r.season = typeof sv.season === 'string' ? sv.season : seasonKey(now);
  r.seasonPeak = Math.max(r.r, Math.round(sv.seasonPeak ?? r.r));
  r.seasonGames = Math.max(0, sv.seasonGames | 0);
  r.seasonWins = Math.max(0, sv.seasonWins | 0);
}
// A tournament this player played to the end on a game server (GDD 6.3): its place joins the
// tournament history once, and counts toward the tournament accomplishments.
export function applyTournament(acct, r, now = Date.now()) {
  if (!r || typeof r.id !== 'string') return null;
  acct.tournaments = acct.tournaments || [];
  if (acct.tournaments.some((x) => x.id === r.id)) return null;
  const entry = {
    id: r.id, name: String(r.name || 'Tournament').slice(0, 60), kind: r.kind === 'official' ? 'official' : 'community', format: C.FORMATS[r.format] ? r.format : '1v1',
    place: Math.max(1, +r.place || 1), tied: Math.max(1, +r.tied || 1), of: Math.max(1, +r.of || 1), champion: !!r.champion, final: !!r.final,
    wins: Math.max(0, +r.wins || 0), losses: Math.max(0, +r.losses || 0), at: +r.at || now,
  };
  acct.tournaments.unshift(entry);
  if (acct.tournaments.length > 100) acct.tournaments.length = 100;
  const add = (k) => { acct.counters[k] = (acct.counters[k] || 0) + 1; };
  add('tourneys');
  if (entry.champion) { add('tourneyWins'); if (entry.kind === 'official') add('officialWins'); }
  if (entry.final || entry.champion) add('tourneyFinals');
  const earned = checkAwards(acct, now);
  return { entry, earned };
}

// A connected game server's records (sent as players connect) replace this device's ratings
// for every format the server has rated: its results are the authoritative ones.
export function syncRatings(acct, formats, now = Date.now()) {
  let changed = false;
  for (const f of C.FORMAT_IDS) {
    const sv = formats && formats[f];
    if (!sv || !Number.isFinite(sv.r) || !(sv.games > 0)) continue;
    const r = acct.rating[f];
    const before = JSON.stringify(r);
    mirrorRating(r, sv, now);
    const S = seasonRecord(acct, r.season);
    S.rating[f] = r.r;
    S.peak[f] = Math.max(S.peak[f] || 0, r.seasonPeak);
    S.games[f] = Math.max(S.games[f] || 0, r.seasonGames);
    S.wins[f] = Math.max(S.wins[f] || 0, r.seasonWins);
    acct.counters.peakRank = Math.max(acct.counters.peakRank || 0, rankIndex(r.peak));
    if (JSON.stringify(r) !== before) changed = true;
  }
  return changed;
}
// Ranks (B.4): seven tiers by public rating, divisions III–I below Infinite. Boundaries are
// inclusive; Infinite has no divisions and no cap.
export const RANKS = ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void', 'Infinite'];
export const RANK_DIVS = {
  Base: [0, 267, 534], Bronze: [800, 850, 900], Silver: [950, 1000, 1050], Gold: [1100, 1150, 1200],
  Crystal: [1250, 1300, 1350], Void: [1400, 1434, 1467], Infinite: [1500],
};
export function rankOf(rating) {
  const r = Math.max(0, Math.round(+rating || 0));
  for (let i = RANKS.length - 1; i >= 0; i--) {
    const d = RANK_DIVS[RANKS[i]];
    if (r < d[0]) continue;
    if (d.length === 1) return { rank: RANKS[i], div: '' };
    const k = r >= d[2] ? 2 : r >= d[1] ? 1 : 0;
    return { rank: RANKS[i], div: ['III', 'II', 'I'][k] };
  }
  return { rank: 'Base', div: 'III' };
}

// Season rewards (21.6.2, G.4, E.98): once per account for each completed season, from the
// formats where the player finished their five placement matches.
//   cosmetics      cumulative through the highest seasonal PEAK tier
//   Pieces of Godhead   once, by that peak tier
//   All of Creation     once, by the highest FINAL tier
// No stacking across formats; nothing for an unplaced account. Delivered through the Mailbox.
export const PLACEMENTS = 5;
export const SEASON_REWARDS = {
  Base: { cosmetic: 'Participation emblem', godhead: 100, creation: 10, unlock: 'portrait-season-emblem' },
  Bronze: { cosmetic: 'Profile icon', godhead: 150, creation: 20, unlock: 'portrait-season-icon' },
  Silver: { cosmetic: 'Profile banner', godhead: 200, creation: 30, unlock: 'banner-season' },
  Gold: { cosmetic: 'Profile frame', godhead: 250, creation: 40, unlock: 'frame-season' },
  Crystal: { cosmetic: 'Card back', godhead: 350, creation: 50, unlock: 'back-season' },
  Void: { cosmetic: 'Battlefield decoration', godhead: 450, creation: 60, unlock: 'decor-season' },
  Infinite: { cosmetic: 'Animated frame and insignia', godhead: 750, creation: 70, unlock: 'frame-season-infinite', unlock2: 'title-season-infinite' },
};
export const seasonCosmetics = (tier) => RANKS.slice(0, RANKS.indexOf(tier) + 1).flatMap((t) => [SEASON_REWARDS[t].unlock, SEASON_REWARDS[t].unlock2].filter(Boolean));
// What a season's record earns, or null when no format has its five placements.
export function seasonRewardFor(S) {
  if (!S) return null;
  const formats = C.FORMAT_IDS.filter((f) => ((S.games && S.games[f]) || 0) >= PLACEMENTS && S.rating && S.rating[f] != null);
  if (!formats.length) return null;
  const best = (vals) => formats.reduce((b, f) => Math.max(b, rankIndex(vals(f))), 0);
  const peak = RANKS[best((f) => Math.max((S.peak && S.peak[f]) || 0, S.rating[f]))];
  const final = RANKS[best((f) => S.rating[f])];
  return { formats, peak, final, godhead: SEASON_REWARDS[peak].godhead, creation: SEASON_REWARDS[final].creation, unlocks: seasonCosmetics(peak) };
}
const seasonText = (key) => { const m = /^(\d{4})-S(\d)$/.exec(key || ''); return m ? `Season ${m[2]}, ${m[1]}` : key; };
// Settle every completed season not yet rewarded: one Mailbox message each, recorded so that
// it is never sent twice. Returns the messages sent.
export function grantSeasonRewards(acct, now = Date.now()) {
  const comp = acct.comp || (acct.comp = { streak: {}, seasons: {} });
  const done = comp.rewarded || (comp.rewarded = {});
  const cur = seasonKey(now);
  const sent = [];
  for (const key of Object.keys(comp.seasons || {}).sort()) {
    if (key >= cur || done[key]) continue;
    const r = seasonRewardFor(comp.seasons[key]);
    if (!r) { done[key] = { at: now, none: true }; continue; }
    const body = `Your highest seasonal peak was ${r.peak} and your highest final rank was ${r.final} (${r.formats.map((f) => C.FORMATS[f].name).join(', ')}). `
      + `The peak earns the season's cosmetics through ${r.peak} and ${r.godhead} Pieces of Godhead; the final rank earns ${r.creation} All of Creation tokens for the Wishing Well. Tokens never expire.`;
    const m = mail(acct, { from: 'Competitive Seasons', subject: `${seasonText(key)} rewards: ${r.peak} peak, ${r.final} finish`, body, now,
      rewards: [{ godhead: r.godhead, creation: r.creation, unlocks: r.unlocks, src: 'Season rewards' }] });
    done[key] = { at: now, peak: r.peak, final: r.final, godhead: r.godhead, creation: r.creation, mail: m.id };
    sent.push(m);
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Shop & collection transactions
// ---------------------------------------------------------------------------
export function canAfford(acct, price) { return W.canAfford(acct, price || {}); }
// Every purchase pays through here, so spending controls cover every path. `sink` names what
// was bought in the ledger.
export function pay(acct, price, sink = 'Shop purchase') {
  if (!canAfford(acct, price) || spendBlocked(acct, price)) return false;
  if (!W.charge(acct, price, sink)) return false;
  const parts = W.priceParts(price);
  if (parts.length) spending(acct).log.push({ at: Date.now(), ...Object.fromEntries(parts) });
  return true;
}
// Spending controls and purchasing restrictions (GDD 8.6): purchases can be paused, and each
// currency can have a limit over any seven days. Tightening a control applies at once;
// loosening one (resuming purchases, raising or removing a limit) waits a day, so a decision is
// not undone on impulse. Every payment goes through pay(), so no purchase path escapes them.
export const SPEND_WINDOW = 7 * 86400000, SPEND_COOLDOWN = 86400000;
export const SPEND_LIMITS = {
  fabric: [0, 500, 1000, 2500, 5000, 10000], context: [0, 250, 500, 1000, 2000, 5000],
  godhead: [0, 300, 600, 1200, 2400, 6000], essence: [0, 250, 500, 1000, 2500, 5000], creation: [0, 1, 2, 5, 10, 20],
};
const SPEND_KEYS = W.CURRENCIES;
export function spending(acct, now = Date.now()) {
  const s = acct.spending || (acct.spending = { paused: false, limit: {}, pending: null, log: [] });
  s.limit = s.limit || {};
  // Limits set before the five currencies: Acorns become Fabric, Tearstones Context.
  if ('lesser' in s.limit || 'primary' in s.limit) {
    const m = { fabric: s.limit.lesser || 0, context: (s.limit.primary || 0) * W.LEGACY_RATE.primary };
    delete s.limit.lesser; delete s.limit.primary;
    Object.assign(s.limit, m);
    if (s.pending && s.pending.limit) s.pending.limit = W.fromLegacy(s.pending.limit);
  }
  for (const k of SPEND_KEYS) s.limit[k] = s.limit[k] || 0;
  s.log = (s.log || []).filter((e) => now - e.at < SPEND_WINDOW).map((e) => ('lesser' in e || 'primary' in e ? { at: e.at, ...W.fromLegacy({ lesser: e.lesser || 0, primary: e.primary || 0 }) } : e));
  if (s.pending && now >= s.pending.at) {
    if ('paused' in s.pending) s.paused = s.pending.paused;
    for (const k of SPEND_KEYS) if (s.pending.limit && k in s.pending.limit) s.limit[k] = s.pending.limit[k];
    s.pending = null;
  }
  return s;
}
export function spentRecently(acct, now = Date.now()) {
  const out = W.blankBalances();
  for (const e of spending(acct, now).log) for (const k of SPEND_KEYS) out[k] += e[k] || 0;
  return out;
}
// Why a payment may not be made: '' when it may, 'paused', or 'limit:<currency>'.
export function spendBlocked(acct, price, now = Date.now()) {
  const s = spending(acct, now);
  if (W.isFree(price)) return '';
  if (s.paused) return 'paused';
  const spent = spentRecently(acct, now);
  for (const k of SPEND_KEYS) if (s.limit[k] && price[k] && spent[k] + price[k] > s.limit[k]) return 'limit:' + k;
  return '';
}
// change: { paused?, limit?: { <currency>?: n } } (a limit of 0 means none).
// Returns { now: [fields applied], later: [fields waiting], at } .
export function setSpending(acct, change, now = Date.now()) {
  const s = spending(acct, now);
  const applied = [], waiting = [];
  const pend = () => (s.pending = s.pending || { at: now + SPEND_COOLDOWN });
  if ('paused' in change) {
    const want = !!change.paused;
    if (want === s.paused) { if (s.pending) delete s.pending.paused; }
    else if (want) { s.paused = true; if (s.pending) delete s.pending.paused; applied.push('paused'); }
    else { pend().paused = false; s.pending.at = now + SPEND_COOLDOWN; waiting.push('paused'); }
  }
  for (const k of SPEND_KEYS) {
    if (!change.limit || !(k in change.limit)) continue;
    const v = Math.max(0, Math.floor(+change.limit[k] || 0)), old = s.limit[k];
    if (v === old) { if (s.pending && s.pending.limit) delete s.pending.limit[k]; continue; }
    if (v && (!old || v < old)) { s.limit[k] = v; if (s.pending && s.pending.limit) delete s.pending.limit[k]; applied.push(k); }
    else { pend(); s.pending.limit = s.pending.limit || {}; s.pending.limit[k] = v; s.pending.at = now + SPEND_COOLDOWN; waiting.push(k); }
  }
  if (s.pending && !('paused' in s.pending) && !Object.keys(s.pending.limit || {}).length) s.pending = null;
  return { now: applied, later: waiting, at: s.pending ? s.pending.at : null };
}
// Only while it is on sale (GDD 8.10): a seasonal, limited or retired cosmetic stays owned, and
// stays visible, after it comes off sale.
export function buyUnlockable(acct, id, now = Date.now()) {
  const u = unlockable(id);
  if (!u || u.source.type !== 'shop' || acct.unlocks.includes(id) || !onSale(`cos:${id}`, now)) return false;
  if (!pay(acct, u.source.price, `Cosmetic: ${u.name}`)) return false;
  unlock(acct, id);
  return true;
}
// Recycle exact copies (7.10.3–7.10.6): favourites and locked copies cannot be chosen; the
// refund follows the mechanical rarity only. picks: an array of copy uids. Older callers pass
// { cardId: n } (or { cardId: { Variant ID: n } }); those choose unprotected copies the way the
// player would see them listed, lowest level first, and are kept for tools and tests.
export function resolvePicks(acct, picks) {
  if (Array.isArray(picks)) return { uids: picks, errors: [] };
  const uids = [], errors = [];
  for (const [id, pick] of Object.entries(picks || {})) {
    const c = getCard(id);
    if (!c) continue;
    const pool = CP.copiesOf(acct, id).filter((cp) => !cp.fav && !cp.lock).sort((a, b) => (a.xp || 0) - (b.xp || 0) || (a.uid < b.uid ? -1 : 1));
    const want = typeof pick === 'number' ? { '*': pick } : pick || {};
    for (const [v, k] of Object.entries(want)) {
      const vid = v === '*' ? null : String(v).startsWith('KIT') ? v : legacyVariant(id, v);
      const avail = pool.filter((cp) => !uids.includes(cp.uid) && (!vid || cp.v === vid));
      if (avail.length < k) {
        const have = CP.copiesOf(acct, id).length;
        errors.push(k > have ? `${c.name}: you own ${have}` : `${c.name}: protected copies`);
      }
      for (const cp of avail.slice(0, k)) uids.push(cp.uid);
    }
  }
  return { uids, errors };
}
export function recycleQuote(acct, picks) {
  const { uids, errors } = resolvePicks(acct, picks);
  const q = CP.recycleCheck(acct, uids, RECYCLE);
  return { total: q.total, errors: [...errors, ...q.errors], rates: RECYCLE_RATES_VERSION, uids, cards: q.cards };
}
// One recycling transaction (GDD 18.30). With a transaction id, repeating the command returns the
// original receipt and changes nothing. With the quote the player confirmed, a changed total or
// refund-rate version is not committed: it comes back marked `changed` for renewed confirmation.
// Validation happens before anything changes, so a rejected transaction touches neither side.
// The recycled copies leave the account with their levels, XP, stamps and provenance and go to
// the global recycling pool (8.12.5); `pool` receives them when a caller keeps one.
export function recycle(acct, picks, { tx = null, quote = null, now = Date.now(), pool = null } = {}) {
  acct.recycleTx = acct.recycleTx || [];
  if (tx) {
    const prior = acct.recycleTx.find((r) => r.tx === tx);
    if (prior) return { ...prior.result, repeated: true };
  }
  const q = recycleQuote(acct, picks);
  if (q.errors.length) return q;
  if (quote && (quote.total !== q.total || (quote.rates ?? RECYCLE_RATES_VERSION) !== q.rates)) return { ...q, changed: true };
  const gone = [];
  for (const u of q.uids) {
    const cp = CP.release(acct, u, { why: 'recycled', now });
    if (cp) gone.push(cp);
  }
  if (pool) for (const cp of gone) pool(cp);
  W.credit(acct, RECYCLE_CURRENCY, q.total, 'Recycling', { now, ref: tx || undefined });
  // Inventory only: lifetime acquisition, discoveries, earned milestones and Awards are untouched.
  const result = { total: q.total, errors: [], rates: q.rates, tx, cards: q.cards, copies: gone.map((cp) => ({ uid: cp.uid, id: cp.id, v: cp.v, level: CP.copyLevel(cp).level })), at: now };
  if (tx) {
    acct.recycleTx.unshift({ tx, result });
    if (acct.recycleTx.length > 50) acct.recycleTx.length = 50;
  }
  return result;
}
export function excessCopies(acct) {
  return Object.entries(acct.collection).filter(([, e]) => e.n > C.COPY_LIMIT).map(([id, e]) => ({ id, extra: e.n - C.COPY_LIMIT }));
}
