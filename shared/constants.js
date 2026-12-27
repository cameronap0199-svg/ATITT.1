// A Tear in the Trinity — core constants.
// Everything that shapes rules, pacing and the first set lives here so it can be
// tuned in one place. Numbers marked [placeholder] are provisional and meant to
// be replaced by the design team.

export const GAME_TITLE = 'A Tear in the Trinity';
export const RULES_VERSION = '0.34.0';

// ---------------------------------------------------------------------------
// Set 1 — Knotwood Forest
// ---------------------------------------------------------------------------
export const SET = { code: 'KF', name: 'Knotwood Forest', region: 'Knotwood Forest', size: 280 };
export const REGIONS = ['Knotwood Forest'];

// ---------------------------------------------------------------------------
// Battlefield (GDD 18.5 / 18.22) — plus-sign topology, 39 x 39 bounding square.
// Zero-based coordinates, x to the right and y downwards.
//   Void   x 12-26, y 12-26 (15 x 15 = 225 neutral tiles, Identities only)
//   North  x 12-26, y 0-11   South x 12-26, y 27-38
//   West   x 0-11,  y 12-26  East  x 27-38, y 12-26
// Each arm is three adjacent 5 x 12 Lanes. Inactive arms (1v1) are not playable.
// ---------------------------------------------------------------------------
export const LANE_W = 5;
export const LANE_L = 12;
export const HOME_LANES = 3;
export const ARM_W = LANE_W * HOME_LANES; // 15
export const VOID_LO = LANE_L;           // 12
export const VOID_HI = LANE_L + ARM_W - 1; // 26
export const SIZE = LANE_L * 2 + ARM_W;  // 39
export const SIDES = ['S', 'W', 'N', 'E']; // clockwise seating = turn order
export const SIDE_NAMES = { S: 'South', W: 'West', N: 'North', E: 'East' };

// Only three starting formats exist. A three-participant start is never created.
export const FORMATS = {
  '1v1': { id: '1v1', name: '1v1', long: 'One versus one', players: 2, sides: ['S', 'N'], teams: [0, 1] },
  '2v2': { id: '2v2', name: '2v2', long: 'Two versus two (teammates on opposing arms)', players: 4, sides: ['S', 'W', 'N', 'E'], teams: [0, 1, 0, 1] },
  ffa4: { id: 'ffa4', name: 'Free-for-All', long: 'Four-player Free-for-All', players: 4, sides: ['S', 'W', 'N', 'E'], teams: [0, 1, 2, 3] },
};
export const FORMAT_IDS = Object.keys(FORMATS);
// Leaderboard regions (GDD 6.3): broad areas a player chooses for the regional standings.
export const LADDER_REGIONS = { americas: 'Americas', europe: 'Europe', africa: 'Africa and the Middle East', asia: 'Asia', oceania: 'Oceania' };
export const LADDER_REGION_IDS = Object.keys(LADDER_REGIONS);

// ---------------------------------------------------------------------------
// Turn structure (official TCG rules, Phase 2.2): Draw, Main, End. In the Main Phase a player
// claims, builds, summons, equips, moves, attacks and plays cards in any legal order. The former
// card-type phases are not gates; their names are kept as aliases of Main for old commands.
// ---------------------------------------------------------------------------
export const PHASES = ['draw', 'main', 'end'];
export const PHASE_NAMES = { draw: 'Draw', main: 'Main', end: 'End' };
export const LEGACY_PHASES = ['zone', 'build', 'summon', 'equip', 'combat'];
export const BUILDS_PER_TURN = 1; // Phase 2.2: one Structure construction per turn

export const HAND_SIZE = 7;
export const ATTACK_COST = 2;        // MP cost of a basic attack
export const RETALIATION_COST = 2;   // MP cost of ordinary retaliation
export const DECK_MIN = 60;
export const DECK_MAX = 120;
export const COPY_LIMIT = 3;
export const EQUIP_SLOTS = 1;        // Equipment slots per Identity
export const CONSUMABLE_SLOTS = 1;   // Consumable slots per Identity
export const TOKEN_CAP = 6;          // most token Identities one player may control

// Timing (GDD 18.15 / 18.25) — enforced by the host (client or server), not the pure engine.
export const RESPONSE_SECONDS = 30;
export const INACTIVITY_SECONDS = 120;
export const FORFEIT_INACTIVE_TURNS = 2;
export const OPENING_PROTECTION_TURNS = 2; // cannot be eliminated for having nothing until end of 2nd personal turn
export const HOME_ZONE_EXCEPTION_TURNS = 2; // Home Lane Zone without an Identity through the 2nd personal turn

// Simulation-only guard rails (never used to end a real match by duration).
export const SIM_TURN_GUARD = 400;
export const STACK_LOOP_GUARD = 200;

// ---------------------------------------------------------------------------
// Card framework
// ---------------------------------------------------------------------------
export const CARD_TYPES = ['Identity', 'Zone', 'Structure', 'Equipment', 'Consumable', 'Action', 'Event'];
export const TYPE_COUNTS = { Identity: 85, Zone: 35, Structure: 35, Equipment: 35, Consumable: 25, Action: 40, Event: 25 };
export const RARITIES = ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void', 'Infinite'];
export const RARITY_RANK = Object.fromEntries(RARITIES.map((r, i) => [r, i]));
export const RARITY_COLORS = {
  Base: '#4a8bff', Bronze: '#d4874a', Silver: '#cfd8e3', Gold: '#ffd24d', Crystal: '#7fd8ff', Void: '#b25cff', Infinite: '#ffffff',
};
// Distribution within each Class slot (56 cards per slot, 5 slots = 280 cards).
export const RARITY_PLAN = {
  Identity: ['Base', 'Base', 'Base', 'Base', 'Bronze', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Silver', 'Gold', 'Gold', 'Gold', 'Crystal', 'Crystal', 'Void', 'Infinite'],
  Zone: ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Gold', 'Crystal'],
  Structure: ['Base', 'Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Void'],
  Equipment: ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Gold', 'Crystal'],
  Consumable: ['Base', 'Bronze', 'Silver', 'Gold', 'Void'],
  Action: ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Gold', 'Void'],
  Event: ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal'],
};
// Section 7 coverage: every Card Type has at least one card at each rarity from Base through Void
// (42 Card Type-rarity pools), so pack rarity rolls never need rerolls. These Classes move one card
// from the plan above to the rarity a Card Type was missing.
export const RARITY_PLAN_CLASS = {
  // Set 1 Master Planner: Identities and Zones follow the sheet's own allocation.
  'Identity/Silviculturist': ['Base', 'Base', 'Base', 'Bronze', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Silver', 'Silver', 'Gold', 'Gold', 'Crystal', 'Crystal', 'Void', 'Infinite', 'Infinite'],
  'Identity/Hydrologist': ['Base', 'Base', 'Base', 'Base', 'Bronze', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Silver', 'Gold', 'Gold', 'Crystal', 'Crystal', 'Void', 'Void', 'Infinite'],
  'Identity/Understory': ['Base', 'Base', 'Base', 'Base', 'Base', 'Base', 'Bronze', 'Bronze', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Silver', 'Gold', 'Gold', 'Crystal', 'Crystal'],
  'Identity/Poacher': ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Silver', 'Gold', 'Gold', 'Gold', 'Gold', 'Gold', 'Gold', 'Crystal', 'Crystal', 'Void', 'Infinite'],
  'Identity/Forager': ['Base', 'Base', 'Base', 'Base', 'Base', 'Bronze', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Gold', 'Gold', 'Gold', 'Crystal', 'Crystal', 'Void', 'Infinite'],
  'Zone/Environmental': ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Gold', 'Void'],
  'Zone/Terrain': ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Gold', 'Void'],
  'Zone/Property': ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Gold', 'Crystal'],
  'Zone/Domain': ['Base', 'Base', 'Base', 'Bronze', 'Silver', 'Gold', 'Crystal'],
  'Zone/Territory': ['Base', 'Base', 'Base', 'Bronze', 'Silver', 'Gold', 'Crystal'],
  'Equipment/Weapon': ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Gold', 'Void'],
  'Consumable/Catalyst': ['Base', 'Bronze', 'Silver', 'Gold', 'Crystal'],
  'Action/Technique': ['Base', 'Base', 'Bronze', 'Bronze', 'Silver', 'Silver', 'Gold', 'Crystal'],
  'Event/Threat': ['Base', 'Bronze', 'Silver', 'Gold', 'Void'],
  'Structure/Landmark': ['Base', 'Base', 'Bronze', 'Silver', 'Gold', 'Crystal', 'Crystal'],
};
export const rarityPlan = (type, cls) => RARITY_PLAN_CLASS[type + '/' + cls] || RARITY_PLAN[type];

export const CLASSES = {
  Identity: ['Silviculturist', 'Hydrologist', 'Understory', 'Poacher', 'Forager'],
  Zone: ['Environmental', 'Terrain', 'Property', 'Domain', 'Territory'],
  Structure: ['Shelter', 'Bastion', 'Den', 'Landmark', 'Facility'],
  Equipment: ['Tool', 'Accessory', 'Armor', 'Weapon', 'Trap'],
  Consumable: ['Trinket', 'Enchantment', 'Recovery', 'Provision', 'Catalyst'],
  Action: ['Interaction', 'Command', 'Maneuver', 'Technique', 'Reaction'],
  Event: ['Object', 'Space-Time', 'Phenomenon', 'Revelation', 'Threat'],
};
export const CLASS_BLURB = {
  Silviculturist: 'Durable keepers of home ground; strongest near Structures and in friendly Lanes.',
  Hydrologist: 'Fluid movers who turn MP and repositioning into tempo.',
  Understory: 'Swift skirmishers who reward moving together.',
  Poacher: 'Hunters with the highest Soul; each attack hits harder under the right conditions.',
  Forager: 'Resourceful survivors who stretch MP and Consumables.',
};

// Phase 2 framework, Section 3.2 (Integer Combat Scale): BP = Class BP weight x 5 x R and
// SP = Class SP weight x 2 x R, with the weights as whole-number percentages and R the rarity
// integer. MP, AP and RP are small tactical baselines per Class. Individual cards adjust in whole
// steps: BP 50, SP 20, MP/AP/RP 1.
export const RARITY_R = { Base: 10, Bronze: 11, Silver: 12, Gold: 13, Crystal: 15, Void: 17, Infinite: 20 };
export const CLASS_WEIGHTS = {
  Silviculturist: { bp: 30, sp: 20, mp: 18, ap: 12, rp: 20 },
  Hydrologist: { bp: 16, sp: 16, mp: 28, ap: 24, rp: 16 },
  Understory: { bp: 16, sp: 18, mp: 18, ap: 30, rp: 18 },
  Poacher: { bp: 15, sp: 32, mp: 15, ap: 23, rp: 15 },
  Forager: { bp: 21, sp: 18, mp: 25, ap: 18, rp: 18 },
};
export const BP_FACTOR = 5;
export const SP_FACTOR = 2;
export const TACTICAL_BASE = {
  Silviculturist: { mp: 4, ap: 2, rp: 3 },
  Hydrologist: { mp: 6, ap: 4, rp: 3 },
  Understory: { mp: 4, ap: 5, rp: 2 },
  Poacher: { mp: 3, ap: 4, rp: 2 },
  Forager: { mp: 5, ap: 3, rp: 3 },
};
export const STAT_STEP = { bp: 50, sp: 20, mp: 1, ap: 1, rp: 1 };
export const STAT_ROUND = STAT_STEP;
export const STAT_LIMITS = { mp: [2, 9], ap: [1, 9], rp: [1, 6], bp: [300, 99999], sp: [100, 9999] };
// Shared Ability SP modifiers: one standard unit is 25% of the Identity's printed SP.
export const SP_UNIT_PCT = 25;
export const STAT_KEYS = ['bp', 'sp', 'mp', 'ap', 'rp'];
export const STAT_NAMES = { bp: 'Body', sp: 'Soul', mp: 'Mind', ap: 'Agility', rp: 'Range' };
export const STAT_SHORT = { bp: 'BP', sp: 'SP', mp: 'MP', ap: 'AP', rp: 'RP' };

// Structures: Housing Capacity by Class; BP grows with tier.
export const HOUSING_BY_CLASS = { Shelter: 3, Bastion: 2, Den: 5, Landmark: 3, Facility: 3 };
// Structure durability (official rules 3.2 leave non-Identity scaling to card design): calibrated
// against the Identity formula so a Structure takes about as many average hits as before the
// formula changed (average Identity SP rose by about 30%, so these baselines rose by the same).
export const STRUCTURE_BP = { base: 800, perTier: 325, Bastion: 1.35, Den: 0.8, Shelter: 1, Landmark: 1.1, Facility: 0.95 };

export const FACTIONS = ['Feathered', 'Pelted', 'Scaled', 'Artho', 'Ghoul', 'Knot-Bot', 'Unnatural', 'Character'];
export const FACTION_INFO = {
  Feathered: { icon: '🪶', color: '#7fb8e6', blurb: 'Birds and winged things of the canopy.', mastery: 'Children of the Sky', capstone: 'Keeper of Wings' },
  Pelted: { icon: '🐾', color: '#c98d5a', blurb: 'Furred beasts of the forest floor.', mastery: 'Beasts of Knotwood', capstone: 'Kin of the Wild' },
  Scaled: { icon: '🐸', color: '#5fb38a', blurb: 'Reptiles, amphibians and fish of bog and stream.', mastery: 'Beneath the Surface', capstone: 'Scaled Sovereign' },
  Artho: { icon: '🕷️', color: '#b5a642', blurb: 'Insects, spiders and every crawling thing.', mastery: 'The Crawling Kingdom', capstone: 'The Swarmkeeper' },
  Ghoul: { icon: '💀', color: '#9a8fc4', blurb: 'The restless dead of Knotwood.', mastery: 'The Restless Dead', capstone: 'Among the Dead' },
  'Knot-Bot': { icon: '⚙️', color: '#b0b8c0', blurb: 'Machines of wood and brass built by Dr. Knotwood.', mastery: 'The Machinery Below', capstone: 'Mechanical Mastery' },
  Unnatural: { icon: '🌀', color: '#d36fd1', blurb: 'Things the Tear changed — or let through.', mastery: 'Beyond Nature', capstone: 'The Aberrant' },
  Character: { icon: '⭐', color: '#f0c35a', blurb: 'The named people and legends of Knotwood.', mastery: 'Legends Among Us', capstone: 'Among Legends' },
};

export const ARCHETYPES = [
  'Ancestry', 'Succulence', 'Stagnation', 'Hardpan', 'Friction', 'Scarcity', 'Obscurity', 'Seclusion',
  'Venom', 'Monopoly', 'Labor', 'Infrastructure', 'Persistence', 'Erosion', 'Predation',
];
export const ARCHETYPE_ICONS = {
  Ancestry: '🧬', Succulence: '💧', Stagnation: '🕸️', Hardpan: '🪨', Friction: '🔥', Scarcity: '🥀', Obscurity: '🌑',
  Seclusion: '🏝️', Venom: '☠️', Monopoly: '👑', Labor: '⚒️', Infrastructure: '🌉', Persistence: '♾️', Erosion: '🌊', Predation: '🦷',
};
// Elements (Set 1 Master Planner): Zones carry Elements instead of Archetypes. A Zone's Elements
// belong to the Lane it claims; they change nothing by themselves and matter only to cards whose
// own text names an Element (conditions laneElement / zoneElement, selector field `element`).
export const ELEMENTS = ['Water', 'Natura', 'Stone', 'Heat', 'Cold', 'Avia', 'Altar', 'Culture', 'Toxin', 'Static', 'Metal', 'Spirit', 'Magic', 'Chaos', 'Cerebral'];
export const ELEMENT_ICONS = {
  Water: '💧', Natura: '🌿', Stone: '🪨', Heat: '🔥', Cold: '❄️', Avia: '🪶', Altar: '⛩️', Culture: '🏘️',
  Toxin: '☣️', Static: '⚡', Metal: '⚙️', Spirit: '👻', Magic: '✨', Chaos: '🌀', Cerebral: '🧠',
};
export const ELEMENT_COLORS = {
  Water: '#4ea8de', Natura: '#5fb38a', Stone: '#8a8a80', Heat: '#e07a3a', Cold: '#bfe3f5', Avia: '#9cc8f0', Altar: '#c9a24a', Culture: '#d8a070',
  Toxin: '#9bc23a', Static: '#f0d84a', Metal: '#a8b0b8', Spirit: '#b7a6d9', Magic: '#d36fd1', Chaos: '#c8402a', Cerebral: '#e08ab8',
};
export const MAX_ZONE_ELEMENTS = 3;
export const CLASS_ICONS = {
  Silviculturist: '🌳', Hydrologist: '💧', Understory: '🌿', Poacher: '🏹', Forager: '🧺',
  Environmental: '🌫️', Terrain: '⛰️', Property: '🏡', Domain: '🏗️', Territory: '🚩',
  Shelter: '🛖', Bastion: '🏰', Den: '🕳️', Landmark: '🗿', Facility: '🏭',
  Tool: '🔧', Accessory: '💍', Armor: '🛡️', Weapon: '🗡️', Trap: '🪤',
  Trinket: '🎲', Enchantment: '✨', Recovery: '💚', Provision: '🍖', Catalyst: '⚡',
  Interaction: '🎯', Command: '📯', Maneuver: '💨', Technique: '🥋', Reaction: '❗',
  Object: '📦', 'Space-Time': '⏳', Phenomenon: '🌧️', Revelation: '🔭', Threat: '🕳️',
};
export const TYPE_ICONS = {
  Identity: '👤', Zone: '🗺️', Structure: '🏛️', Equipment: '⚔️', Consumable: '🧪', Action: '⚡', Event: '🌠',
};
export const TYPE_BLURB = {
  Identity: 'Combatants. Summoned through Structures; move, attack and use abilities.',
  Zone: 'Territory. Claims a Lane and changes it for everyone inside.',
  Structure: 'Infrastructure and housing. Built on your Zones; Identities are summoned through them.',
  Equipment: 'Enhancements attached to an Identity. No battlefield model; changes its numbers.',
  Consumable: 'Usable effects. Attach to an Identity, then use it once.',
  Action: 'Tactical effects and responses.',
  Event: 'Special conditions that bend the rules of the battlefield.',
};

// Presentation (GDD 17.24): eight locomotion families, five temperaments, twelve attack recipes.
export const LOCOMOTION = ['Bipedal', 'Quadrupedal', 'Winged', 'Hopping', 'Multi-legged', 'Undulating', 'Mechanical', 'Amorphous'];
export const TEMPERAMENTS = {
  Choleric: { idle: 1.2, attack: 1.15, secondary: 1.2, anticipation: 0.75, blurb: 'assertive, aggressive' },
  Sanguine: { idle: 1.15, attack: 1.1, secondary: 1.1, anticipation: 1.0, blurb: 'energetic, expressive' },
  Melancholic: { idle: 0.8, attack: 0.85, secondary: 0.65, anticipation: 1.2, blurb: 'reserved, thoughtful' },
  Phlegmatic: { idle: 0.7, attack: 0.8, secondary: 0.55, anticipation: 1.3, blurb: 'calm, easygoing' },
  Supine: { idle: 0.8, attack: 0.8, secondary: 0.7, anticipation: 1.25, blurb: 'gentle, receptive' },
  Unknown: { idle: 1, attack: 1, secondary: 1, anticipation: 1, blurb: 'not classified' },
};
export const ATTACK_RECIPES = ['Strike', 'Bite', 'Claw', 'Lunge', 'Slam', 'Charge', 'Projectile', 'Beam', 'Pulse', 'Cast', 'Scream', 'Environmental'];
export const IDENTITY_STATES = ['Idle', 'Selected', 'Move', 'Attack', 'Ability', 'Hurt', 'Retaliate', 'Buffed', 'Debuffed', 'Defeated', 'Summoned'];

// ---------------------------------------------------------------------------
// Economy (GDD 13.6) — the five currencies live in shared/wallet.js.
// ---------------------------------------------------------------------------
export const RECYCLE_REFUND = { Base: 5, Bronze: 10, Silver: 20, Gold: 40, Crystal: 75, Void: 150, Infinite: 300 };
export const PROTECTED_RARITY = 'Gold'; // Gold-or-higher copies are favorited (protected) on acquisition
export const VARIANTS = ['Original', 'Standard', 'Event'];

// Progression (GDD 13.1-13.4)
export const PLAYER_XP_PER_LEVEL = 250;
export const MATCH_XP = { match: 100, win: 25 };
export const QUEST_XP = { daily: 100, weekly: 500 };
export const CARD_MAX_LEVEL = 100;
export const cardXpToNext = (level) => 4 + Math.floor((level - 1) / 5);
export const CARD_XP = {
  Identity: { base: 50, bonus: [10, 10], win: 10, cap: 80 },
  Zone: { base: 65, bonus: [10, 10], win: 10, cap: 95 },
  Structure: { base: 65, bonus: [15, 10], win: 10, cap: 100 },
  Equipment: { base: 75, bonus: [15, 10], win: 10, cap: 110 },
  Consumable: { base: 95, bonus: [10], win: 10, cap: 115 },
  Action: { base: 95, bonus: [10], win: 10, cap: 115 },
  Event: { base: 120, bonus: [10], win: 10, cap: 140 },
};
