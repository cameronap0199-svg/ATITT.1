// Live operations (GDD 8.10): when each Shop product is on sale, and the coordinated
// collections (8.3) it belongs to. Products are named by the keys gifts and wishlists use:
//   pack:standard · pack:event:<theme>             boosters (Event Booster Packs while their event runs)
//   pack:themed · pack:collector                   retired boosters (v0.65 8.1); unopened ones still open
//   starter:<practice deck id>                     fixed starter decks
//   cos:<unlockable id>                            cosmetics
//   audio:<media id>                               albums, audiobooks and singles
//
// A product is in one of these states at a given moment:
//   permanent  on sale from its release, with no end (every product not scheduled below)
//   limited    on sale until a date, then retired
//   seasonal   in its season: on sale every year in the same window, from its first season on
//   offseason  a seasonal product between its windows: it returns with the next one
//   upcoming   announced, not on sale yet
//   retired    no longer sold. It stays visible in its collections and in ownership records,
//              and whoever owns it keeps it.
// Dates are UTC days; a window runs from the start of its first day to the end of its last.
// This file imports nothing (no prices: see shared/catalog.js), so that every module can read it.

const DAY = 86400000;
const dayStart = (s) => Date.parse(`${s}T00:00:00Z`);
const dayEnd = (s) => dayStart(s) + DAY;

// The day the game launched: products with no release date of their own came out then.
export const LAUNCH = '2026-12-01';
// New Releases: what came out after launch, within this many days.
export const NEW_DAYS = 60;

// Seasons repeat every year: from and to are month-day, and a window may cross the new year.
export const SEASONS = {
  midwinter: { from: '12-10', to: '01-06', icon: '❄️' },
  harvest: { from: '09-22', to: '11-02', icon: '🎃' },
};

// Coordinated collections (GDD 8.3): regional, faction, Identity, seasonal and event sets of
// cosmetics, sold one by one or together at a price that leaves out what the player owns.
// items: the collection's products (earned ones are shown with how to earn them, never sold);
// sched: the schedule its own new products follow (see SCHEDULE).
export const COLLECTIONS = [
  { id: 'four-restless', name: 'Four-Restless', kind: 'identity', identity: 'Four-Restless', faction: 'Ghoul', icon: '🌲',
    desc: 'The Silviculturist of the Hardpan: four trees that walk as one. Every piece of the set, from the portrait to the end of the match.',
    css: 'linear-gradient(120deg,#0b120e,#213d2a 50%,#8fae7f)',
    items: ['cos:portrait-four-restless', 'cos:banner-four-restless', 'cos:frame-rootbound', 'cos:back-grove', 'cos:board-hardpan', 'cos:emote-rustle', 'cos:finale-spores', 'cos:menu-grove'],
    sched: { released: '2026-12-14' } },
  { id: 'midwinter', name: 'Midwinter', kind: 'seasonal', season: 'midwinter', icon: '❄️',
    desc: 'Frost, lantern light and the longest nights of the year.',
    css: 'linear-gradient(120deg,#0a1424,#24456a 55%,#dcecff)',
    items: ['cos:portrait-snowfolk', 'cos:banner-midwinter', 'cos:frame-hoarfrost', 'cos:back-frost', 'cos:board-frost', 'cos:emote-snowball', 'cos:finale-snowfall', 'cos:menu-midwinter', 'cos:title-longnight'],
    sched: { released: '2026-12-10', season: 'midwinter' } },
  { id: 'launch', name: 'Launch Celebration', kind: 'event', event: 'launch-2026', icon: '🏮',
    desc: 'Lanterns for the opening of the forest, for the Launch Celebration only.',
    css: 'linear-gradient(120deg,#1a1206,#6b4a17 55%,#f6d68c)',
    items: ['cos:frame-firstlight', 'cos:title-lamplighter', 'cos:emote-lantern', 'cos:finale-lanterns', 'cos:banner-preview'],
    sched: { released: '2026-12-01', until: '2027-01-31', returns: 'never' } },
  { id: 'brassworks', name: 'Brassworks', kind: 'faction', faction: 'Knot-Bot', icon: '⚙️',
    desc: 'The workshops of the Knot-Bots: brass, rivets and steam.',
    css: 'linear-gradient(120deg,#2b1d0e,#8a6326 55%,#e7c46a)',
    items: ['cos:banner-brass', 'cos:back-brass', 'cos:frame-rivets', 'cos:emote-steam', 'cos:portrait-gear'],
    sched: { released: '2026-12-08' } },
  { id: 'gloamfen', name: 'Gloamfen Mire', kind: 'regional', region: 'Knotwood Forest', icon: '🌫️',
    desc: 'The mire at the edge of Knotwood, where the wisps go walking.',
    css: 'linear-gradient(120deg,#07130f,#173328 60%,#4b7a5a)',
    items: ['cos:board-mire', 'cos:banner-gloamfen', 'cos:portrait-bat', 'cos:emote-croak', 'cos:back-mire'],
    sched: { released: '2026-12-05' } },
  { id: 'harvest', name: 'Harvest Moon', kind: 'seasonal', season: 'harvest', icon: '🎃',
    desc: 'Gourds, bonfires and crisp apples for the autumn.',
    css: 'linear-gradient(120deg,#1f1208,#7a4a1a 55%,#f0b44a)',
    items: ['cos:portrait-gourd', 'cos:banner-harvest', 'cos:back-harvest', 'cos:emote-apple'],
    sched: { released: '2027-09-22', season: 'harvest' } },
];
export const BUNDLE_DISCOUNT = 0.2; // off the owned-adjusted total, when two or more items are bought
export const collection = (id) => COLLECTIONS.find((c) => c.id === id) || null;
export const collectionsOf = (key) => COLLECTIONS.filter((c) => c.items.includes(key));

// The schedule of each product that is not simply permanent since launch:
//   { released: 'YYYY-MM-DD', until?: 'YYYY-MM-DD', season?: id, returns?: 'never' | 'event' | 'season' }
// A collection's new products follow its sched; the products it shares with the rest of the
// Shop keep their own (launch, permanent).
const LAUNCH_ITEMS = new Set(['cos:banner-brass', 'cos:back-brass', 'cos:portrait-gear', 'cos:board-mire', 'cos:portrait-bat', 'cos:back-mire']);
export const SCHEDULE = {};
for (const c of COLLECTIONS) for (const key of c.items) if (!LAUNCH_ITEMS.has(key)) SCHEDULE[key] = { ...c.sched };
// Sold for the preview weekend before launch only.
SCHEDULE['cos:banner-preview'] = { released: '2026-11-20', until: '2026-11-23', returns: 'never' };
// Boosters (GDD 8.1, v0.65): the named-set booster is permanent; each Event Booster Pack is sold
// only while its event runs. Themed and Collector Boosters are no longer product categories:
// retired, never returning, and every unopened one bought before stays openable.
SCHEDULE['pack:event:launch'] = { released: '2026-12-01', until: '2027-01-31', returns: 'never' };
SCHEDULE['pack:event:midwinter'] = { released: '2026-12-10', season: 'midwinter' };
SCHEDULE['pack:event:harvest'] = { released: '2027-09-22', season: 'harvest' };
SCHEDULE['pack:event:anniversary'] = { released: '2027-12-01', until: '2027-12-14', returns: 'event' };
SCHEDULE['pack:themed'] = { released: LAUNCH, until: '2026-12-19', returns: 'never' };
SCHEDULE['pack:collector'] = { released: LAUNCH, until: '2026-12-19', returns: 'never' };
export const EVENT_PACK_THEMES = ['launch', 'midwinter', 'harvest', 'anniversary'];
// The events whose Event Booster Pack is on sale at `now` (their palettes can be pulled).
export const activePackEvents = (now = Date.now()) => EVENT_PACK_THEMES.filter((t) => onSale(`pack:event:${t}`, now));
export const schedule = (key) => SCHEDULE[key] || null;

// The window of a season that is open at `now`, or else the next one: { from, to } (to exclusive).
export function seasonWindow(season, now = Date.now()) {
  const S = SEASONS[season];
  if (!S) return null;
  const y = new Date(now).getUTCFullYear();
  for (const yy of [y - 1, y, y + 1]) {
    const from = dayStart(`${yy}-${S.from}`);
    const to = dayEnd(`${S.to < S.from ? yy + 1 : yy}-${S.to}`);
    if (now < to) return { from, to };
  }
  return null;
}

// Where a product stands at `now`: { state, onSale, from?, until?, season?, returns? }.
// from: when an upcoming or off-season product goes on sale; until: when a limited or
// seasonal one comes off sale (exclusive).
export function availability(key, now = Date.now()) {
  const s = SCHEDULE[key];
  if (!s) return { state: 'permanent', onSale: true, released: dayStart(LAUNCH) };
  const released = dayStart(s.released || LAUNCH);
  if (s.until && now >= dayEnd(s.until)) return { state: 'retired', onSale: false, released, since: dayEnd(s.until), returns: s.returns || 'never' };
  if (now < released) return { state: 'upcoming', onSale: false, released, from: released, until: s.until ? dayEnd(s.until) : s.season ? seasonWindow(s.season, released).to : null, season: s.season || null };
  if (s.until) return { state: 'limited', onSale: true, released, until: dayEnd(s.until), returns: s.returns || 'never' };
  if (s.season) {
    const w = seasonWindow(s.season, now);
    return w.from <= now ? { state: 'seasonal', onSale: true, released, until: w.to, season: s.season } : { state: 'offseason', onSale: false, released, from: w.from, season: s.season };
  }
  return { state: 'permanent', onSale: true, released };
}
export const onSale = (key, now = Date.now()) => availability(key, now).onSale;
// The Archive (8.13, 13.6.7): Event Booster Packs and starter decks that have left ordinary
// sale (their event ended, or their season is over until it returns) stay purchasable here for
// Pieces of Godhead. Themed and Collector boosters are not Archive products: those categories
// no longer exist. While a seasonal product is back in season it is sold in Packs instead.
export const archivable = (key) => /^pack:event:|^starter:/.test(String(key));
export function inArchive(key, now = Date.now()) {
  if (!archivable(key)) return false;
  const av = availability(key, now);
  return (av.state === 'retired' || av.state === 'offseason') && now >= releasedAt(key);
}
export const archiveKeys = (keys, now = Date.now()) => keys.filter((k) => inArchive(k, now));
// Products on sale now that will move to the Archive, soonest first: [{ key, at }].
export const upcomingRotation = (keys, now = Date.now()) => keys.filter(archivable).map((key) => ({ key, av: availability(key, now) }))
  .filter((x) => x.av.onSale && x.av.until).map((x) => ({ key: x.key, at: x.av.until })).sort((a, b) => a.at - b.at);
export const releasedAt = (key) => dayStart((SCHEDULE[key] && SCHEDULE[key].released) || LAUNCH);
// Came out after launch, within NEW_DAYS of now (and not still to come).
export function isNew(key, now = Date.now()) {
  const r = releasedAt(key);
  return r > dayStart(LAUNCH) && r <= now && now - r < NEW_DAYS * DAY;
}
// A collection is on sale while any of its own scheduled products is; its state is the first
// scheduled product's (they share one schedule).
export function collectionAvailability(c, now = Date.now()) {
  const own = c.items.filter((k) => SCHEDULE[k] && SCHEDULE[k].released === c.sched.released);
  return availability(own[0] || c.items[0], now);
}
// The Shop week (Monday, UTC) that a time falls in: Featured picks rotate with it.
export function shopWeek(now = Date.now()) {
  const d = new Date(now);
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
  return Math.floor(monday / (7 * DAY));
}
