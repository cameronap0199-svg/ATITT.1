// Serial allocation and population counts (GDD K.1, K.3, K.13).
//
// Public serials are allocated independently per namespace, variant and origin, starting at
// 00. Physical (P) serials are monotonic and never reused, even after retirement. Digital (D)
// and Wishing Well (TWW) serials may be issued again after terminal disposal, always under a
// new immutable issuance id. Gaps are valid and do not imply a population.
//
// A registry is a plain object, so the same code runs against the game server's registry
// (shared, authoritative for online trading and auctions) and against an offline profile's
// own registry.
export function allocSerial(reg, key, { reuse = true } = {}) {
  const r = reg[key] || (reg[key] = { next: 0, free: [], minted: 0, removed: 0 });
  r.minted++;
  if (reuse && r.free.length) { r.free.sort((a, b) => a - b); return r.free.shift(); }
  return r.next++;
}
// A serial issued elsewhere (a physical card's printed P serial, K.6): recorded, never reissued.
export function claimSerial(reg, key, sn) {
  const r = reg[key] || (reg[key] = { next: 0, free: [], minted: 0, removed: 0 });
  r.minted++;
  r.next = Math.max(r.next, sn + 1);
  r.free = r.free.filter((x) => x !== sn);
  return sn;
}
export function releaseSerial(reg, key, sn) {
  const r = reg[key];
  if (!r) return;
  r.removed++;
  if (!key.endsWith(':P') && Number.isInteger(sn) && !r.free.includes(sn)) r.free.push(sn);
}
// Population for registry keys matching a filter: ever minted, removed, current.
export function population(reg, match = () => true) {
  let minted = 0, removed = 0;
  for (const [k, r] of Object.entries(reg || {})) if (match(k)) { minted += r.minted || 0; removed += r.removed || 0; }
  return { minted, removed, current: minted - removed };
}
