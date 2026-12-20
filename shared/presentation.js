// Living Battlefield presentation data (GDD 17.21 / 17.23 / 17.24): the reusable recipes a
// Presentation Director picks from, and each card's visual profile derived from its own
// metadata (type, faction, statistics, anatomy text, ability recipes). New cards need data,
// not presentation code. Nothing here changes rules, timing or legality: every value is
// cosmetic, and the renderer applies it only to confirmed, public events.

// Eleven universal Identity states (17.24.2), default durations in ms.
export const IDENTITY_STATES = {
  I01: { name: 'Summon', ms: 500 }, I02: { name: 'Idle', ms: [2000, 5000] }, I03: { name: 'Alert', ms: 120 },
  I04: { name: 'Move', ms: 100 }, I05: { name: 'Attack', ms: 300 }, I06: { name: 'Ability', ms: 400 },
  I07: { name: 'Retaliation', ms: 220 }, I08: { name: 'Damage', ms: 160 }, I09: { name: 'Restore', ms: 250 },
  I10: { name: 'Defeat', ms: 500 }, I11: { name: 'Despawn', ms: 200 },
};
// Example attack timeline (17.24.2): [ms, scaleX, scaleY]; the lunge peaks at contact.
export const ATTACK_KEYS = [[0, 1, 1], [60, 0.95, 1.05], [140, 1.08, 0.94], [180, 1.04, 0.97], [240, 0.98, 1.02], [300, 1, 1]];
export const LUNGE_LIMIT = 0.25; // of a tile (17.24.2: about 20–30%)

// Eight locomotion families (17.24.3): body displacement as a share of sprite height.
export const LOCOMOTION = {
  M01: { name: 'Bipedal', bob: 0.03 }, M02: { name: 'Quadrupedal', bob: 0.02 }, M03: { name: 'Winged', float: 0.045 },
  M04: { name: 'Hopping', hop: 0.15, land: 0.1 }, M05: { name: 'Multi-legged', bob: 0.015, rate: 2 }, M06: { name: 'Undulating', wave: 0.06 },
  M07: { name: 'Mechanical', vib: 0.015 }, M08: { name: 'Amorphous', float: 0.04, fade: 0.15 },
};
// Five temperament profiles (17.24.4): visual-only multipliers. Unknown stays neutral.
export const PERSONALITY = {
  Choleric: { idle: 1.2, attack: 1.15, secondary: 1.2, anticipation: 0.75 },
  Sanguine: { idle: 1.15, attack: 1.1, secondary: 1.1, anticipation: 1 },
  Melancholic: { idle: 0.8, attack: 0.85, secondary: 0.65, anticipation: 1.2 },
  Phlegmatic: { idle: 0.7, attack: 0.8, secondary: 0.55, anticipation: 1.3 },
  Supine: { idle: 0.8, attack: 0.8, secondary: 0.7, anticipation: 1.25 },
};
export const NEUTRAL = { idle: 1, attack: 1, secondary: 1, anticipation: 1 };
// Twelve attack recipes (17.24.5) and the card-data names that select them.
export const ATTACK_RECIPES = {
  A01: 'Strike', A02: 'Bite', A03: 'Claw', A04: 'Lunge', A05: 'Slam', A06: 'Charge',
  A07: 'Projectile', A08: 'Beam', A09: 'Pulse', A10: 'Cast', A11: 'Scream', A12: 'Environmental',
};
const RECIPE_BY_NAME = Object.fromEntries(Object.entries(ATTACK_RECIPES).map(([id, n]) => [n.toLowerCase(), id]));
export const RANGED_RECIPES = new Set(['A07', 'A08', 'A09', 'A10', 'A11', 'A12']);
// Eight Zone growth patterns (17.23.4).
export const ZONE_RECIPES = {
  Z01: 'Outward growth', Z02: 'Rising terrain', Z03: 'Root network', Z04: 'Flooding',
  Z05: 'Material conversion', Z06: 'Mechanical expansion', Z07: 'Corruption', Z08: 'Dimensional manifestation',
};
// Eight Structure material profiles (17.23.5): construction and destruction colours/shapes.
export const MATERIALS = {
  wood: { build: 'staggered', destroy: 'splinter', color: '#b07a45', debris: '#8a5a2b' },
  stone: { build: 'rise', destroy: 'crack', color: '#a7a39a', debris: '#7d796f' },
  metal: { build: 'unfold', destroy: 'sparks', color: '#c9a64a', debris: '#ffd36b' },
  organic: { build: 'grow', destroy: 'wither', color: '#7fa65a', debris: '#5d7f3c' },
  crystal: { build: 'crystal', destroy: 'shatter', color: '#9fe6ff', debris: '#d8f6ff' },
  spectral: { build: 'condense', destroy: 'fade', color: '#c9b8ff', debris: '#e8e0ff' },
  corrupted: { build: 'distort', destroy: 'unstable', color: '#a04fd0', debris: '#d27dff' },
  mixed: { build: 'staggered', destroy: 'layered', color: '#c0a070', debris: '#e0c090' },
};
// Default construction timings (17.23.4 / 17.23.5).
export const ZONE_GROWTH_MS = 800;
export const STRUCTURE_BUILD_MS = 700;

// Game feel presets (17.21.3): shake / particles / cinematic camera / environment / haptics /
// animation detail, as shares. Illustrative control values; every option stays adjustable.
export const FEEL_PRESETS = {
  minimal: { shake: 0, particles: 0.15, camera: 0, environment: 0.1, haptics: 0, detail: 0.1 },
  balanced: { shake: 0.25, particles: 0.65, camera: 0.4, environment: 0.65, haptics: 0.5, detail: 0.75 },
  cinematic: { shake: 0.65, particles: 0.95, camera: 0.8, environment: 0.9, haptics: 0.8, detail: 0.9 },
};
// What a preset sets in Settings. Dramatic automatic camera stays off in Balanced (17.21.3).
export function feelSettings(name) {
  const P = FEEL_PRESETS[name];
  if (!P) return null;
  return {
    graphics: { shake: P.shake, camera: P.camera, effects: P.particles < 0.3 ? 'low' : 'high', envFx: P.environment >= 0.5, particles: P.particles >= 0.5 },
    gameplay: { eventFollow: P.camera >= 0.6, skipCosmetic: P.detail < 0.3 },
    controls: { haptics: P.haptics },
  };
}

const has = (re, ...xs) => xs.some((x) => x && re.test(x));
// The locomotion family a card's art names (17.24.3).
const LOCO_BY_NAME = Object.fromEntries(Object.entries(LOCOMOTION).map(([id, L]) => [L.name.toLowerCase(), id]));
// Idle gestures (17.24.2 I02 secondary motion): what each family does now and then while it
// waits, and the GDD's named examples (17.24.4): Catarabbit stillness with turning ears,
// Grobbler breathing and croaking, Klik head and wing movement, Zoyoke canine-like motion,
// TRT-L tracks, claws and machinery, Speyeder deliberate movement, Four-Restless coordinated
// trees and roots. Illustrative presentation only: no new abilities or lore.
export const GESTURES = {
  M01: 'shift', M02: 'look', M03: 'flutter', M04: 'hop', M05: 'shuffle', M06: 'coil', M07: 'churn', M08: 'drift',
};
const NAMED = {
  Catarabbit: { locomotion: 'M04', gesture: 'ears' }, Grobbler: { locomotion: 'M04', gesture: 'croak' }, Klik: { locomotion: 'M03', gesture: 'peck' },
  Zoyoke: { locomotion: 'M02', gesture: 'wag' }, 'TRT-L': { locomotion: 'M07', gesture: 'claw' }, Speyeder: { locomotion: 'M05', gesture: 'step' },
  'Four-Restless': { tier: 'C', gesture: 'grove' },
};
export function locomotionOf(d) {
  const n = NAMED[d.name];
  if (n && n.locomotion) return n.locomotion;
  // The card's own art data first; the anatomy text only for cards without it (drafts).
  const own = d.art && d.art.locomotion && LOCO_BY_NAME[String(d.art.locomotion).toLowerCase()];
  if (own) return own;
  const a = (d.lore && d.lore.anatomy) || '', name = d.name || '';
  if (d.faction === 'Knot-Bot' || has(/\b(wheels?|tracked|chassis|clockwork|tin|brass|copper|iron)\b/i, a)) return 'M07';
  if (has(/flightless/i, a)) return 'M01';
  if (has(/\b(hop|hopping|hopper|rabbit|hare|frog|toad)\b/i, a, name)) return 'M04';
  if (has(/\b(serpent|eel|adder|snake|coil|fish|pike|gar|worm)\b/i, a, name)) return 'M06';
  if (has(/\b(wings?|winged|moth|hornet|bee|hummingbird|bird|crow|jay|wren|heron|kestrel|shrike|magpie|vulture|falcon)\b/i, a, name)) return 'M03';
  if (has(/\b(spider|ant|beetle|woodlouse|strider|ladybird|eight|legs? longer)\b/i, a, name)) return 'M05';
  if (has(/\b(lantern|flames?|wisp|see-through|heap|pit|light|faces|nothing holding|fungus|cap)\b/i, a, name)) return 'M08';
  if (has(/\b(fox|wolf|hound|boar|lynx|otter|cat|horse|fawn|mole|weasel|shrew|raccoon|canine|hedgehog|turtle|terrapin|crocodilian|salamander|newt|lizard|mouse)\b/i, a, name)) return 'M02';
  if (d.faction === 'Character' || has(/\b(man|woman|figure|witch|imp|upright|robed|shawl|coat)\b/i, a)) return 'M01';
  return { Feathered: 'M03', Pelted: 'M02', Scaled: 'M02', Artho: 'M05', Ghoul: 'M08', Unnatural: 'M08' }[d.faction] || 'M01';
}
export function basicAttackOf(d, loco = locomotionOf(d)) {
  const own = d.art && recipeId(d.art.attack);
  if (own) return own;
  const a = (d.lore && d.lore.anatomy) || '', rp = (d.stats && d.stats.rp) || 1;
  if (rp >= 3) return d.faction === 'Ghoul' || d.faction === 'Unnatural' ? 'A08' : 'A07';
  if (rp >= 2) return 'A07';
  if (has(/\b(jaws?|teeth|beak|mouth|bite|fangs?|mandibles)\b/i, a)) return 'A02';
  if (has(/\b(claws?|talons?|spurs?|pliers)\b/i, a)) return 'A03';
  if (loco === 'M04') return 'A04';
  if ((d.stats && d.stats.bp) >= 2200 || loco === 'M07') return 'A05';
  return 'A01';
}
export function recipeId(name) { return name ? RECIPE_BY_NAME[String(name).toLowerCase()] || null : null; }
export function materialOf(d) {
  const n = d.name || '';
  if (d.faction === 'Knot-Bot' || /foundry|clockwork|pump|still|tinker/i.test(n)) return 'metal';
  if (d.faction === 'Unnatural' || /tear|black bastion/i.test(n)) return 'corrupted';
  if (/quartz|crystal/i.test(n)) return 'crystal';
  if (/shrine|moonlit|hanging tree|barrow/i.test(n)) return 'spectral';
  if (/stone|cairn|monolith|well|standing/i.test(n)) return 'stone';
  if (/burrow|mound|warren|earth|hive|spider|apiary|pond|log/i.test(n)) return 'organic';
  if (/citadel|great knot|watchtower/i.test(n)) return 'mixed';
  return 'wood';
}
export function zoneRecipeOf(d) {
  const n = d.name || '';
  if (/tear|bonefield/i.test(n)) return 'Z07';
  if (/fog|mist|spore|drift|aurora|gloaming|thunderhead|lanternfly/i.test(n)) return 'Z08';
  if (/marsh|fen|sunken|pond|creek|flood/i.test(n)) return 'Z04';
  if (/root|knot|thicket|bramble|grove|thorn|snare/i.test(n)) return 'Z03';
  if (/ridge|rise|cairn|crag|barrow|throne|warning/i.test(n)) return 'Z02';
  if (/yard|workshop|mill|scrapyard|market|cellar|field|commons|crossing|run/i.test(n)) return 'Z06';
  if (/loam|moss|glade|clearing|hollow|markers/i.test(n)) return 'Z05';
  return 'Z01';
}
// A card's visual configuration (17.24.8), derived once and cached by the renderer.
export function visualProfile(d) {
  if (!d) return null;
  const base = { id: d.id, representation: d.type === 'Identity' || d.type === 'Zone' || d.type === 'Structure' ? 'sprite_2d' : 'none', orientation: 'fixed', turn_animation: false, visual_equipment: false };
  if (d.type === 'Identity') {
    const loco = locomotionOf(d);
    // The canonical temperament from the card's art data; Unknown stays neutral (17.24.4).
    const named = d.temperament || (d.art && d.art.temperament);
    const temper = named && PERSONALITY[named] ? named : null;
    const N = NAMED[d.name] || {};
    return { ...base, tier: N.tier || (loco === 'M07' || loco === 'M08' ? 'A' : 'B'), locomotion: loco, gesture: N.gesture || GESTURES[loco], personality: temper, mult: temper ? PERSONALITY[temper] : NEUTRAL, attack: basicAttackOf(d, loco),
      abilities: Object.fromEntries((d.abilities || []).filter((ab) => ab.kind !== 'static').map((ab) => [ab.name, recipeId(ab.recipe) || 'A10'])), summon: 'I01', defeat: 'I10' };
  }
  if (d.type === 'Structure') return { ...base, material: materialOf(d) };
  if (d.type === 'Zone') return { ...base, growth: zoneRecipeOf(d) };
  return base;
}
// Strategic significance (17.21.2): emphasis follows the confirmed consequence, not rarity
// or raw damage. 1 ordinary · 2 moderate · 3 major · 4 substantial · 5 exceptional.
export function significance(e) {
  switch (e && e.t) {
    case 'strike': return e.retaliation != null ? 2 : 1;
    case 'defeat': return 2;
    case 'destroy': case 'capture': return 3;
    case 'cardFx': return e.type === 'Event' ? 3 : 1;
    case 'eliminate': return 4;
    case 'over': return 5;
    case 'zone': case 'build': case 'summon': return 1;
    default: return 0;
  }
}
// Adaptive idle update rates (17.24.10), in Hz.
export function idleRate({ near = true, onScreen = true, lowEnd = false } = {}) {
  if (!onScreen) return 0;
  if (lowEnd) return near ? 15 : 8;
  return near ? 30 : 15;
}
