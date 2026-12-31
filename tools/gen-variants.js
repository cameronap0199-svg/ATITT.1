// Generates shared/cards/variantTable.js: the authored, approved appearance options and
// variant combinations for every Knots In Thoughts card (GDD K.1 / K.5 / 7.10.1).
// Run once with `node tools/gen-variants.js`; the output is committed data and is edited by hand (or by the Card Creation
// Studio) from then on. Re-running overwrites it.
import { allCards } from '../shared/cards/index.js';
import { writeFileSync } from 'node:fs';

const COLORS = {
  Moss: '#5f8f4e', Fern: '#7fbf6a', Pine: '#2f5a3a', Bark: '#6b4a2f', Loam: '#4a3a2a', Peat: '#3a2f24',
  Ember: '#d9643a', Rust: '#a5482e', Amber: '#e0a040', Ochre: '#c49a3a', Honey: '#f0c060', Bone: '#e8dcc0',
  Ash: '#8a8a86', Slate: '#4f5a66', Stone: '#7a7a72', Dusk: '#5a4a7a', Plum: '#7a3a6a', Violet: '#9a6ad0',
  Mire: '#3f6b5a', Reed: '#9ab06a', Tide: '#3a7a9a', Sky: '#8fc7ff', Frost: '#cfe6f5', Night: '#1e2440',
  Rose: '#d07a8a', Wisp: '#b7a6d9', Brass: '#c9a24a', Copper: '#b87333', Lichen: '#a9c48a', Coal: '#262626',
};
// Event themes: the colours and design detail only that event's palette uses.
const THEMES = {
  launch: { event: 'launch-2026', name: 'Launch Celebration', design: 'Lantern-lit', primary: 'Lantern Gold', accent: 'Lantern Red' },
  midwinter: { event: 'midwinter', name: 'Midwinter', design: 'Frostwork', primary: 'Hoarfrost', accent: 'Icefire' },
  harvest: { event: 'harvest', name: 'Harvest Moon', design: 'Harvest', primary: 'Pumpkin', accent: 'Harvest Gold' },
  anniversary: { event: 'anniversary-2027', name: 'First Anniversary', design: 'Anniversary', primary: 'Anniversary Violet', accent: 'Silver' },
};
const DESIGNS = {
  Identity: ['Marked', 'Banded', 'Speckled', 'Striped', 'Mottled', 'Ringed', 'Freckled', 'Dappled'],
  Zone: ['Dawn', 'Dusk', 'Mist', 'Overgrown', 'Moonlit', 'Rain'],
  Structure: ['Weathered', 'Mossbound', 'Carved', 'Gilded trim', 'Lantern-hung', 'Rootbound'],
  Equipment: ['Etched', 'Worn', 'Polished', 'Bound', 'Studded'],
  Consumable: ['Corked', 'Waxed', 'Wrapped', 'Glazed'],
  Action: ['Sweep', 'Burst', 'Trail', 'Spiral'],
  Event: ['Halo', 'Storm', 'Bloom', 'Shatter'],
};
const TYPE_BG = {
  Zone: ['#2f6b46', '#13301f'], Structure: ['#6b5137', '#2a1f14'], Equipment: ['#5b6a86', '#1c2333'],
  Consumable: ['#7a4f8a', '#26172d'], Action: ['#a0473f', '#2d1310'], Event: ['#3d5ea8', '#0f1a33'],
};
function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const dist = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
const nearest = (hex) => Object.entries(COLORS).sort((a, b) => dist(a[1], hex) - dist(b[1], hex))[0][0];

const out = {};
const themeKeys = Object.keys(THEMES);
for (const c of allCards()) {
  const r = rng(hash('variants:' + c.id));
  const pick = (arr, not) => { const pool = arr.filter((x) => !not.includes(x)); return pool[Math.floor(r() * pool.length)]; };
  const pal = c.type === 'Identity' ? (c.art && c.art.palette) || ['#3c5a48', '#a0b090', '#1a2a20'] : [...(TYPE_BG[c.type] || ['#3c5a48', '#1a2a20'])];
  const orig = [nearest(pal[0]), nearest(pal[1] || pal[0]), nearest(pal[2] || pal[1] || pal[0])];
  const theme = themeKeys[hash('theme:' + c.id) % themeKeys.length];
  const T = THEMES[theme];
  const names = Object.keys(COLORS);
  const p2 = pick(names, [orig[0]]);
  const s2 = pick(names, [orig[1]]), s3 = pick(names, [orig[1], s2]);
  const a2 = pick(names, [orig[2]]);
  const d2 = pick(DESIGNS[c.type], []);
  // Option 1 is always the card's authored original; the event theme owns option 3 of
  // design, primary and accent.
  const opts = { d: ['Plain', d2, T.design], p: [orig[0], p2, T.primary], s: [orig[1], s2, s3], a: [orig[2], a2, T.accent] };
  // The card's other approved palettes: 3–5 besides the first, never the event design.
  const n = 3 + Math.floor(r() * 3);
  const std = new Set();
  let guard = 0;
  while (std.size < n && guard++ < 200) {
    const app = `${1 + Math.floor(r() * 2)}${1 + Math.floor(r() * 2)}${1 + Math.floor(r() * 3)}${1 + Math.floor(r() * 2)}`;
    if (app === '1111') continue;
    std.add(app);
  }
  const ev = `33${1 + Math.floor(r() * 3)}3`;
  out[c.id] = { o: opts, v: ['1111', ...[...std].sort()], e: { [ev]: theme } };
}
const lines = Object.entries(out).map(([id, x]) => `  '${id}': ${JSON.stringify(x)},`);
const src = `// Authored appearance options and approved variants for every Knots In Thoughts card
// (GDD 7.10.1, K.1, K.5). The appearance is the palette of the card's subject (creature,
// character, item, place or building), never the card itself. Each card has four positions
// with up to three authored options: d (design: a pattern on the subject, or Plain), p
// (primary), s (secondary) and a (accent). An appearance is four digits, one option (1–3) per
// position in the order d p s a. No option is the "original": all are the card's palettes.
//
//   o  the options: colour options name an entry of COLORS (or of an event theme);
//      design options are names drawn by the placeholder art as pattern overlays
//   v  approved palettes ('1111' is simply the first listed)
//   e  approved Event appearances, each tied to its event theme (EVENT_THEMES)
//
// Only appearances listed here are ever generated: no arbitrary recolours. A published
// appearance is never removed or renumbered (it would change issued variant IDs); add new
// ones instead. Final art replaces the placeholder drawing, not these identities.
export const COLORS = ${JSON.stringify(COLORS)};
export const EVENT_THEMES = {
  launch: { event: 'launch-2026', name: 'Launch Celebration', colors: { 'Lantern Gold': '#f6d68c', 'Lantern Red': '#c8402a' } },
  midwinter: { event: 'midwinter', name: 'Midwinter', colors: { Hoarfrost: '#e8f4ff', Icefire: '#6fd3ff' } },
  harvest: { event: 'harvest', name: 'Harvest Moon', colors: { Pumpkin: '#e07a2a', 'Harvest Gold': '#d8a040' } },
  anniversary: { event: 'anniversary-2027', name: 'First Anniversary', colors: { 'Anniversary Violet': '#b48cff', Silver: '#d0d4dc' } },
};
export const VARIANT_TABLE = {
${lines.join('\n')}
};
`;
writeFileSync(new URL('../shared/cards/variantTable.js', import.meta.url), src);
console.log(Object.keys(out).length, 'cards', Object.values(out).reduce((n, x) => n + x.v.length + Object.keys(x.e).length, 0), 'variants');
