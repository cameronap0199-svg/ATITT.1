// A card's editable rules record (GDD 18.21). The Card Editor works on drafts; a published
// draft is applied over the card at load (patches.js). Artwork, lore, flavor text and the
// set position stay with the card: a draft holds only rules fields and animation references.
import * as C from '../constants.js';
import { sharedPartsFor, sharedTextFor } from './shared.js';

// Fields a draft may change. Type and id are fixed: ids follow the set plan.
export const RULE_FIELDS = ['name', 'cls', 'faction', 'archetype', 'elements', 'rarity', 'tier', 'emoji', 'stats', 'housing', 'abilities', 'play', 'use', 'response', 'auto', 'autoPct', 'text'];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function draftOf(card) {
  const d = { id: card.id, type: card.type };
  for (const k of RULE_FIELDS) if (card[k] !== undefined && card[k] !== null) d[k] = clone(card[k]);
  if (card.faction === null) d.faction = null;
  if (card.archetype === null) d.archetype = null;
  if (card.type === 'Identity') d.anim = { attack: card.art.attack, locomotion: card.art.locomotion };
  if (card.type === 'Structure' && d.stats) d.stats = { bp: d.stats.bp };
  if (card.type !== 'Identity' && card.type !== 'Structure') delete d.stats;
  return d;
}

// The card a draft describes: the base card's non-rules fields, the draft's rules fields.
export function applyDraft(base, draft, sharedFor) {
  const card = {};
  for (const [k, v] of Object.entries(base)) if (!RULE_FIELDS.includes(k)) card[k] = clone(v);
  for (const k of RULE_FIELDS) if (draft[k] !== undefined) card[k] = clone(draft[k]);
  card.faction = card.faction || null;
  card.archetype = card.archetype || null;
  card.abilities = card.abilities || [];
  card.text = card.text || '';
  card.classIndex = (C.CLASSES[base.type] || []).indexOf(card.cls);
  if (base.type === 'Identity') {
    const sh = sharedFor(card.cls, card.archetype);
    const sp = (card.stats && card.stats.sp) || 0;
    card.shared = sh ? { name: sh.name, text: sharedTextFor(sh, sp), parts: sharedPartsFor(sh, sp) } : null;
  }
  if ((base.type === 'Action' || base.type === 'Event') && !card.play) card.play = { timing: 'main', targets: [], ops: [] };
  card.art = { ...clone(base.art), emoji: card.emoji };
  if (draft.anim) {
    if (draft.anim.attack) card.art.attack = draft.anim.attack;
    if (draft.anim.locomotion) card.art.locomotion = draft.anim.locomotion;
  }
  return card;
}
