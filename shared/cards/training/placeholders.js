// Set slots the Master Planner has not named yet borrow a training card's name, art, ability and
// flavor so the set stays playable; the slot itself (Faction, Class, Archetype, rarity, printed
// stats) is the sheet's. Replace the entry in identities.js once the sheet names the card.
import { IDENTITIES as TRAINING } from './identities.js';

const BORROW = { 'KWF-147': 'Snare-Bot', 'KWF-149': 'Scrap-Bot', 'KWF-150': 'Pump-Bot', 'KWF-151': 'Brassbeak Tinker' };

export function placeholderIdentity(designId, c, f, a, r, stats, design) {
  const src = TRAINING.find((x) => x.n === BORROW[designId]);
  if (!src) throw new Error(`placeholder ${designId}: no training card ${BORROW[designId]}`);
  const { t, m, ...rest } = src;
  return { ...rest, c, f, a, r, stats: { ...stats }, design: { ...design, placeholder: src.n } };
}
