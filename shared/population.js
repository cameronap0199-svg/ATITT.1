// Population tracker (GDD K.3, K.10 K-UI-02): aggregate counts per exact variant and origin,
// read from a serial registry (shared/registry.js). Current = committed issuances − terminal
// removals, counted per issuance, never per public serial (a reused D/TWW serial is a new
// issuance). Origin buckets are mutually exclusive: Physical (P), ordinary Digital (D) and
// Wishing Well (TWW). Listing, trading, recycling and recovery change nothing; only issuance
// and terminal disposal do. Informational only: it changes no rarity, price, odds or cap.
//
// The registry is the game server's when one keeps it, otherwise this profile's own; callers
// label which (`scope`) so a profile's count is never presented as the world's.
import { variantsOf } from './cardVariants.js';

const ORIGIN_KEYS = { physical: (vid) => `KIT:${vid}:P`, digital: (vid) => `KIT:${vid}:D`, well: (vid) => `TWW:${vid}:D` };
const cur = (r) => (r ? (r.minted || 0) - (r.removed || 0) : 0);

export function variantPopulation(reg, vid) {
  const R = {};
  for (const [k, key] of Object.entries(ORIGIN_KEYS)) R[k] = (reg || {})[key(vid)] || null;
  const out = { vid, physical: cur(R.physical), digital: cur(R.digital), well: cur(R.well), minted: 0, removed: 0, physicalRetired: R.physical ? R.physical.removed || 0 : 0 };
  for (const r of Object.values(R)) if (r) { out.minted += r.minted || 0; out.removed += r.removed || 0; }
  out.current = out.physical + out.digital + out.well;
  out.known = Object.values(R).some(Boolean); // zero versus never recorded
  return out;
}
// Every variant of a mechanical card, with the card's totals (aliases roll up).
export function cardPopulation(reg, cardId, { now = Date.now(), scope = 'profile' } = {}) {
  const rows = variantsOf(cardId).map((v) => ({ ...variantPopulation(reg, v.vid), name: v.name, category: v.category }));
  const total = { physical: 0, digital: 0, well: 0, current: 0, minted: 0, removed: 0, physicalRetired: 0 };
  for (const r of rows) for (const k of Object.keys(total)) total[k] += r[k];
  total.known = rows.some((r) => r.known);
  return { cardId, rows, total, asOf: now, scope };
}
