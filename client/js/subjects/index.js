// Card subjects (GDD 7.10.1): a simple drawn illustration of each card's creature, character,
// item, place or building, painted in the copy's palette. Placeholder art until final
// illustrations arrive; it replaces the emoji glyphs. subjectOf(card, colors, opts) returns
// { svg, top, mask, anchors, kind } in a 100x100 box (ground at y = 94), or null when the
// card has no drawn subject (Actions and Events keep their glyph).
import { kit } from './kit.js';
import * as CR from './creatures.js';
import * as IT from './items.js';
import * as PL from './places.js';
import { decorate } from './themes.js';

// Identities by their glyph; names add details (crowns, hats, crystals).
const IDENTITY = {
  '🦤': ['bird', { shape: 'dodo' }], '🦅': ['bird', { shape: 'upright', wingsUp: true }], '🐦': ['bird', { shape: 'chick', beak: 'long' }], '🐤': ['bird', { shape: 'chick' }],
  '🦉': ['bird', { shape: 'owl' }], '🐦‍⬛': ['bird', { shape: 'crow' }], '🪿': ['bird', { shape: 'goose' }],
  '🦣': ['quad', { kind: 'mammoth' }], '🦁': ['quad', { kind: 'lion' }], '🐈': ['quad', { kind: 'cat', stripes: true }], '🐺': ['quad', { kind: 'wolf' }],
  '🦦': ['quad', { kind: 'otter' }], '🐀': ['quad', { kind: 'rat' }], '🐁': ['quad', { kind: 'mouse' }], '🦌': ['quad', { kind: 'deer' }],
  '🐗': ['quad', { kind: 'boar' }], '🐂': ['quad', { kind: 'bull' }], '🐇': ['quad', { kind: 'rabbit' }], '🦖': ['quad', { kind: 'dino' }], '🦕': ['quad', { kind: 'sauro' }],
  '🐢': ['reptile', { kind: 'turtle' }], '🦎': ['reptile', { kind: 'lizard' }], '🐸': ['reptile', { kind: 'frog' }], '🐟': ['reptile', { kind: 'fish' }], '🐉': ['reptile', { kind: 'dragon' }],
  '🧜': ['mermaid', {}],
  '🕷️': ['bug', { kind: 'spider' }], '🦂': ['bug', { kind: 'scorpion' }], '🦀': ['bug', { kind: 'crab' }], '🪲': ['bug', { kind: 'beetle' }], '🐜': ['bug', { kind: 'ant' }],
  '🐝': ['bug', { kind: 'bee' }], '🦋': ['bug', { kind: 'butterfly' }], '🐛': ['bug', { kind: 'caterpillar' }],
  '🤖': ['bot', { kind: 'humanoid' }], '⚙️': ['bot', { kind: 'gear' }], '🔩': ['bot', { kind: 'snare' }], '🗑️': ['bot', { kind: 'can' }], '🛢️': ['bot', { kind: 'barrel' }],
  '🛠️': ['bot', { kind: 'beak', goggles: true, wrench: true }],
  '🌲': ['spirit', { kind: 'tree', many: true }], '🌳': ['spirit', { kind: 'tree' }], '🌞': ['spirit', { kind: 'sun' }], '🍄': ['spirit', { kind: 'mushroom' }], '🫠': ['spirit', { kind: 'blob' }],
  '🦴': ['spirit', { kind: 'skull' }], '👻': ['spirit', { kind: 'ghost', mouth: true }], '👤': ['spirit', { kind: 'shade' }], '🫐': ['spirit', { kind: 'berry' }], '⚡': ['spirit', { kind: 'orb' }],
  '💂': ['person', { hat: 'helmet', item: 'spear', badge: true }], '🥷': ['person', { hat: 'hood', mask: true, item: 'dagger' }], '🏹': ['person', { hat: 'hood', item: 'bow' }],
  '🪓': ['person', { hat: 'brim', item: 'axe', beard: true, hair: '#3a2a20' }], '🧑‍🔬': ['person', { goggles: true, item: 'flask', hair: '#d8d4cc', beard: true }], '🧒': ['kids', {}],
};
const NAME_RULES = [
  [/King|Prince|Sultan|Grand Garden/, { crown: true }],
  [/Mr\./, { tophat: true }],
  [/Crystal/, { crystal: true }],
  [/Chief/, { hat: 'band' }],
  [/Officer/, { hat: 'cap', cape: true }],
  [/Vultra/, { bald: true }],
  [/Crowstruct/, { gears: true }],
  [/Rewolf/, { flower: true }],
  [/Glider/, { glider: true }],
  [/TRT-L|TER:/, { robot: true }],
  [/Streching/, { long: true }],
  [/Spitear/, { fangs: true }],
  [/Speyeder/, { manyEyes: true }],
  [/Mukmander/, { spots: true }],
  [/King Cizar/, { crest: true }],
  [/Grand Garden/, { flowers: true }],
  [/Stoneface/, { stone: true }],
  [/Stompapede|Rumbleroot|Alpha|Bull Hidaglo/, { big: true }],
  [/Catarabbit/, { stitches: true }],
  [/Kurly/, { curl: true }],
  [/Clicker/, { helmet: true, mono: true }],
  [/F3: NIX|P:LL/, { mono: true }],
];
const TEMPLATES = { bird: CR.bird, quad: CR.quad, reptile: CR.reptile, mermaid: CR.mermaid, bug: CR.bug, bot: CR.bot, spirit: CR.spirit, person: CR.person, kids: CR.kids };

export function templateOf(card) {
  if (!card) return null;
  if (card.type === 'Identity') {
    const base = IDENTITY[card.emoji];
    if (!base) return null;
    const o = { ...base[1] };
    for (const [re, add] of NAME_RULES) if (re.test(card.name)) Object.assign(o, add);
    return { draw: TEMPLATES[base[0]], o, kind: 'creature' };
  }
  if (card.type === 'Equipment' || card.type === 'Consumable') { const t = IT.itemTemplate(card); return t && { ...t, kind: 'item' }; }
  if (card.type === 'Structure') { const t = PL.structureTemplate(card); return t && { ...t, kind: 'building' }; }
  if (card.type === 'Zone') { const t = PL.zoneTemplate(card); return t && { ...t, kind: 'scene' }; }
  return null;
}
export const hasSubject = (card) => !!templateOf(card);

// opts.theme: an Event palette's theme, which dresses the subject for its event.
export function subjectOf(card, colors, { theme = null } = {}) {
  const t = templateOf(card);
  if (!t || !colors) return null;
  const k = kit(colors);
  const r = t.draw(k, t.o, card);
  if (theme) decorate(k, theme, r.anchors, t.kind, r);
  return { ...k.done(r.anchors), kind: t.kind };
}
