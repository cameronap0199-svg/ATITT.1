// Quests (GDD 13.5–13.5.9): daily, weekly and seasonal objectives generated from reusable
// templates over released content, the weekly Quest Bingo board, Quest Decks on loan, quest
// battles against curated computer opponents and the weekly experiment.
//
// Generation is deterministic (13.5.4): the same period, seed, content version and account
// give the same quests, so a device can rebuild them and a server can check them. Daily
// quests are personal; the weekly quests, the Bingo board and the experiment are the same for
// everyone that week. A candidate that fails a check (content, access, repetition) is
// replaced within a bounded number of tries, then by a proven fallback (13.5.7).
//
// Progress comes only from match summaries and named activities, never from animation. Every
// grant is keyed by the quest's stable id, so nothing is granted twice (13.5.3). Weekly quests
// and Bingo milestones share one weekly reward budget (13.5.9).
import * as C from './constants.js';
import { allCards, getCard } from './cards/index.js';
import { makeRng, hashString } from './rng.js';
import { buildDeck, deckToList, deckSize, validateDeck } from './decks.js';
import { PRESETS, cleanRules, cleanRestrict } from './variants.js';
import { TRIALS } from './trials.js';
import { makeProfile } from './opponents.js';

export const QUESTS_VERSION = 2;
const DAY = 864e5;
export const GRACE = 6 * 3600e3;      // a match that began before a quest expired still counts if it ends within this
export const CARRY_MAX = 2;           // unfinished dailies that carry over into the next day (13.5: limited carryover)
export const WEEKLY_BUDGET = 3;       // weekly rewards per week, from weekly quests or Bingo milestones (13.5.9)
export const PIN_MAX = 3;
export const BOARDS_KEPT = 3;         // this week's board and up to two earlier ones of the season (catch-up)
export const SLOTS = { daily: 3, weekly: 3, bingo: 9, seasonal: 3 };
// Objectives that ask for something beyond ordinary play (a theme, a quest battle, a trial or the
// experiment), at most this many in a set: dailies are mostly done in ordinary play (13.5).
export const SPECIAL_MAX = { daily: 1, weekly: 2, bingo: 5, seasonal: 1 };
const SPECIAL = new Set(['faction', 'archetype', 'class', 'opponent', 'eventdeck', 'custom', 'experimental', 'competitive']);
export const isSpecial = (family) => SPECIAL.has(family);
export const ORDINARY_MODES = ['quick', 'competitive', 'tournament'];

// ---------------------------------------------------------------------------
// Periods (UTC). Weeks count from 1 January; the last week of a year ends with the year.
// ---------------------------------------------------------------------------
export function dayKey(t = Date.now()) { const d = new Date(t); return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`; }
export function weekKey(t = Date.now()) { const d = new Date(t); const start = Date.UTC(d.getUTCFullYear(), 0, 1); return `${d.getUTCFullYear()}-W${Math.floor((t - start) / (7 * DAY))}`; }
export function seasonKey(t = Date.now()) { const d = new Date(t); return `${d.getUTCFullYear()}-S${Math.floor(d.getUTCMonth() / 3) + 1}`; }
export function periodBounds(kind, t = Date.now()) {
  const d = new Date(t), y = d.getUTCFullYear();
  if (kind === 'daily') { const s = Date.UTC(y, d.getUTCMonth(), d.getUTCDate()); return { start: s, end: s + DAY }; }
  if (kind === 'weekly') {
    const y0 = Date.UTC(y, 0, 1), w = Math.floor((t - y0) / (7 * DAY));
    return { start: y0 + w * 7 * DAY, end: Math.min(y0 + (w + 1) * 7 * DAY, Date.UTC(y + 1, 0, 1)) };
  }
  const q = Math.floor(d.getUTCMonth() / 3);
  return { start: Date.UTC(y, q * 3, 1), end: Date.UTC(y, q * 3 + 3, 1) };
}

// ---------------------------------------------------------------------------
// Content (13.5.4: only released cards, by stable ID and metadata)
// ---------------------------------------------------------------------------
const released = () => allCards().filter((c) => !c.token);
const identities = (f = () => true) => released().filter((c) => c.type === 'Identity' && f(c));
export const FORMAT_LABEL = { '1v1': '1v1', '2v2': '2v2', ffa4: 'Free-for-All' };
const N = (n) => Number(n).toLocaleString('en');
const total = (a) => a.reduce((x, y) => x + (y || 0), 0);

// The twenty objective families (13.5). Narrative and Community belong to the seasonal formats.
export const FAMILIES = {
  participation: { name: 'Participation', icon: '🎮' }, combat: { name: 'Combat', icon: '⚔️' }, faction: { name: 'Faction', icon: '🎖️' },
  archetype: { name: 'Archetype', icon: '🧬' }, class: { name: 'Class', icon: '🎓' }, type: { name: 'Card Type', icon: '🃏' },
  regional: { name: 'Regional', icon: '🌳' }, deck: { name: 'Deck Construction', icon: '🗂️' }, mastery: { name: 'Card Mastery', icon: '🏵️' },
  strategic: { name: 'Strategic', icon: '♟️' }, custom: { name: 'Custom Battle', icon: '🎯' }, eventdeck: { name: 'Event Deck', icon: '🎁' },
  opponent: { name: 'Opponent Challenge', icon: '👹' }, mode: { name: 'Game Mode', icon: '🧭' }, experimental: { name: 'Experimental', icon: '🧪' },
  competitive: { name: 'Competitive', icon: '🔱' }, narrative: { name: 'Narrative', icon: '📜' }, radio: { name: 'Radio', icon: '📻' }, codex: { name: 'Codex', icon: '📖' },
  cooperative: { name: 'Cooperative', icon: '🤝' }, community: { name: 'Community', icon: '🌍' },
};

// ---------------------------------------------------------------------------
// The weekly experiment (13.5.2 / 13.5.6): one validated Custom Game preset each week, played
// against computer opponents. Its rules are shown before joining; it never changes a rating.
// ---------------------------------------------------------------------------
export const EXPERIMENTS = PRESETS.filter((p) => p.id !== 'standard');
export const experimentById = (id) => EXPERIMENTS.find((p) => p.id === id) || null;
export function experimentOf(wk) { return EXPERIMENTS[hashString('experiment:' + wk) % EXPERIMENTS.length]; }

// ---------------------------------------------------------------------------
// Curated computer opponents for quest battles, each with a themed deck (13.5.2).
// ---------------------------------------------------------------------------
export const FOES = [
  { id: 'gravel', name: 'Old Mother Gravel', avatar: '💀', title: 'Ghoul Matriarch', faction: 'Ghoul', persona: 'Survivalist' },
  { id: 'cogsworth', name: 'Foreman Cogsworth', avatar: '⚙️', title: 'Knot-Bot Foreman', faction: 'Knot-Bot', persona: 'Guardian' },
  { id: 'stormwing', name: 'Captain Stormwing', avatar: '🦅', title: 'Feathered Raider', faction: 'Feathered', persona: 'Aggressor' },
  { id: 'fen', name: 'Burrowmaster Fen', avatar: '🦡', title: 'Pelted Warden', faction: 'Pelted', persona: 'Expansionist' },
  { id: 'coil', name: 'Sister Coil', avatar: '🐍', title: 'Scaled Schemer', faction: 'Scaled', persona: 'Manipulator' },
  { id: 'hive', name: 'The Hive Voice', avatar: '🐜', title: 'Artho Swarm', faction: 'Artho', persona: 'Tactician' },
  { id: 'stranger', name: 'The Stranger', avatar: '🌀', title: 'Visitor from the Tear', faction: 'Unnatural', persona: 'Opportunist' },
  { id: 'regulars', name: 'The Lantern Regulars', avatar: '🏮', title: 'Legends of Knotwood', faction: 'Character', persona: 'Generalist' },
];
export const foeById = (id) => FOES.find((f) => f.id === id) || null;
export const FOE_SKILL = { daily: 0.35, bingo: 0.45, fragment: 0.45, weekly: 0.5, seasonal: 0.6, expedition: 0.55, investigation: 0.6, campaign: 0.5 };
// A quest's opponent level: its own (a showdown, a later campaign encounter) or its kind's.
export const foeSkill = (q) => (q && q.req && typeof q.req.skill === 'number' ? q.req.skill : FOE_SKILL[q && q.kind] ?? 0.5);
export const STRATEGY = {
  Aggressor: 'Summons quickly and attacks the nearest Identities, with Weapons and attack Actions behind it.',
  Guardian: 'Builds sturdy Structures first, then holds its Lanes and answers attacks.',
  Expansionist: 'Claims Zones early and spreads across every Lane it can hold.',
  Tactician: 'Moves its Identities into good positions and picks its fights.',
  Opportunist: 'Strikes weakened Identities and finishes them with Catalysts.',
  Manipulator: 'Leans on Actions and Events to upset the other side’s plans.',
  Survivalist: 'Outlasts the other side with healing, Provisions and Shelters.',
  Generalist: 'A balanced mix of every card type.',
};

// ---------------------------------------------------------------------------
// Themed decks (13.5.6): a legal 60-card deck whose Identities are mostly the theme's, the rest
// of its shape the persona's usual mix. Deterministic for its id; the tests check every one.
// ---------------------------------------------------------------------------
export function themeFilter(theme) {
  if (theme.faction) return (c) => c.faction === theme.faction;
  if (theme.archetype) return (c) => c.archetype === theme.archetype;
  if (theme.cls) return (c) => c.cls === theme.cls;
  return () => true;
}
const deckCache = new Map();
export function themedDeck(id, theme, persona = 'Generalist', skill = 0.6) {
  const key = `${id}|${persona}|${skill}`;
  if (deckCache.has(key)) return { ...deckCache.get(key) };
  const rand = makeRng(hashString(`theme:${id}:${QUESTS_VERSION}`));
  const deck = buildDeck(rand, { personality: persona, skill, factions: theme.faction ? [theme.faction] : null });
  const fits = themeFilter(theme);
  const isId = (cid) => getCard(cid).type === 'Identity';
  const slots = total(Object.entries(deck).filter(([cid]) => isId(cid)).map(([, n]) => n));
  const others = Object.entries(deck).filter(([cid]) => isId(cid) && !fits(getCard(cid)));
  for (const cid of Object.keys(deck)) if (isId(cid)) delete deck[cid];
  const pool = rand.shuffle(identities(fits).sort((a, b) => a.num - b.num));
  const target = Math.round(slots * 0.75);
  let n = 0;
  for (let copies = 1; copies <= C.COPY_LIMIT && n < target; copies++) {
    for (const c of pool) { if (n >= target) break; if ((deck[c.id] || 0) < copies) { deck[c.id] = copies; n++; } }
  }
  for (const [cid, k] of others) { while (n < slots && (deck[cid] || 0) < k) { deck[cid] = (deck[cid] || 0) + 1; n++; } }
  for (const c of identities((x) => !fits(x)).sort((a, b) => a.num - b.num)) { while (n < slots && (deck[c.id] || 0) < 2) { deck[c.id] = (deck[c.id] || 0) + 1; n++; } }
  deckCache.set(key, { ...deck });
  return deck;
}

// Quest Decks (13.5.8): provided for quest battles only, never owned. Their ids name the theme.
export function loanId(theme) { return 'loan:' + (theme.faction ? 'faction:' + theme.faction : theme.archetype ? 'archetype:' + theme.archetype : 'class:' + theme.cls); }
export function parseLoan(id) {
  const [p, k, ...rest] = String(id || '').split(':');
  const v = rest.join(':');
  if (p !== 'loan' || !v) return null;
  if (k === 'faction' && C.FACTIONS.includes(v)) return { faction: v };
  if (k === 'archetype' && C.ARCHETYPES.includes(v)) return { archetype: v };
  if (k === 'class' && C.CLASSES.Identity.includes(v)) return { cls: v };
  return null;
}
export function loanDeck(id) {
  const theme = parseLoan(id);
  if (!theme) return null;
  const label = theme.faction || theme.archetype || theme.cls;
  const icon = theme.faction ? C.FACTION_INFO[theme.faction].icon : theme.archetype ? C.ARCHETYPE_ICONS[theme.archetype] : C.CLASS_ICONS[theme.cls];
  const persona = (theme.faction && (FOES.find((f) => f.faction === theme.faction) || {}).persona) || 'Generalist';
  return { id, theme, label, icon, name: `${label} Quest Deck`, persona, strategy: STRATEGY[persona], cards: themedDeck(id, theme, persona), v: QUESTS_VERSION };
}

// ---------------------------------------------------------------------------
// Objective templates (13.5.4). q: quantity [min, max, step] per kind. match(F, req) gives the
// progress a match adds; distinct(F, req) the ids it contributes (progress counts different
// ids); activity names a non-match counter. need(req): the cards a player should own, or a
// Quest Deck is provided; battle: counts only in the quest's own battles.
// ---------------------------------------------------------------------------
const meaningful = (F, f) => F.used.filter((u) => u.type === 'Identity' && u.used > 0 && u.contrib > 0 && f(u)).map((u) => u.id);
const T = (id, family, icon, q, text, more = {}) => ({ id, family, icon, q, text, v: 1, weight: 1, ...more });
export const TEMPLATES = [
  // Participation and game modes
  T('play', 'participation', '🎮', { daily: [2, 3], weekly: [8, 10], bingo: [3, 3], seasonal: [60, 60] },
    (r) => (r.n === 1 ? 'Complete a match' : `Complete ${N(r.n)} matches`), { match: () => 1, act: () => ({ kind: 'play' }) }),
  T('play-format', 'mode', '🧭', { daily: [1, 2], weekly: [3, 4], bingo: [2, 2] },
    (r) => (r.n === 1 ? `Complete a ${FORMAT_LABEL[r.format]} match` : `Complete ${N(r.n)} ${FORMAT_LABEL[r.format]} matches`),
    { subject: 'format', match: (F, r) => (F.format === r.format ? 1 : 0), act: (r) => ({ kind: 'play', format: r.format }) }),
  T('ffa-top', 'mode', '🥈', { daily: [1, 1], weekly: [2, 3], bingo: [1, 1] },
    (r) => (r.n === 1 ? 'Finish in the top two of a Free-for-All' : `Finish in the top two of ${N(r.n)} Free-for-All matches`),
    { match: (F) => (F.format === 'ffa4' && F.placement && F.placement <= 2 ? 1 : 0), act: () => ({ kind: 'play', format: 'ffa4' }) }),
  // Competitive (13.6.9): these pay Pieces of Godhead, the Competitive currency.
  T('comp-play', 'competitive', '🔱', { daily: [1, 2], weekly: [3, 5], bingo: [2, 2] },
    (r) => (r.n === 1 ? 'Complete a Competitive match' : `Complete ${N(r.n)} Competitive matches`),
    { match: (F) => (F.mode === 'competitive' ? 1 : 0), act: () => ({ kind: 'competitive' }) }),
  T('comp-wins', 'competitive', '🏅', { daily: [1, 1], weekly: [2, 3] },
    (r) => (r.n === 1 ? 'Win a Competitive match' : `Win ${N(r.n)} Competitive matches`),
    { match: (F) => (F.mode === 'competitive' && F.won ? 1 : 0), act: () => ({ kind: 'competitive' }) }),
  // Combat
  T('wins', 'combat', '🏆', { daily: [1, 1], weekly: [4, 5], bingo: [2, 2], seasonal: [30, 30] },
    (r) => (r.n === 1 ? 'Win a match' : `Win ${N(r.n)} matches`), { match: (F) => (F.won ? 1 : 0), act: () => ({ kind: 'play' }) }),
  T('kills', 'combat', '⚔️', { daily: [4, 6], weekly: [25, 30, 5], bingo: [8, 10], seasonal: [150, 150] }, (r) => `Defeat ${N(r.n)} opposing Identities`, { match: (F) => F.st.kills }),
  T('damage', 'combat', '💥', { daily: [3000, 4000, 500], weekly: [18000, 22000, 2000], bingo: [6000, 6000] }, (r) => `Deal ${N(r.n)} damage`, { match: (F) => F.st.dmgDealt }),
  T('struct-kills', 'combat', '🏚️', { daily: [2, 3], weekly: [8, 10], bingo: [4, 4] }, (r) => `Destroy ${N(r.n)} opposing Structures`, { match: (F) => F.st.structKills }),
  T('retaliate', 'combat', '🛡️', { daily: [3, 4], weekly: [12, 15], bingo: [6, 6] }, (r) => `Retaliate ${N(r.n)} times`, { match: (F) => F.st.retaliations }),
  // Factions, archetypes and classes (13.5: focused objectives; mixed decks stay legal)
  T('faction-use', 'faction', '🎖️', { daily: [2, 3], weekly: [4, 5], bingo: [3, 3], seasonal: [8, 8] },
    (r) => `Meaningfully use ${N(r.n)} different ${r.faction} Identities`,
    { subject: 'faction', distinct: (F, r) => meaningful(F, (u) => u.faction === r.faction), need: (r) => ({ filter: (c) => c.faction === r.faction, n: r.n }), theme: (r) => ({ faction: r.faction }) }),
  T('faction-abil', 'faction', '✨', { daily: [3, 5], weekly: [12, 15], bingo: [6, 6] }, (r) => `Resolve ${N(r.n)} abilities of ${r.faction} Identities`,
    { subject: 'faction', match: (F, r) => total(F.used.filter((u) => u.type === 'Identity' && u.faction === r.faction).map((u) => u.abil)), need: (r) => ({ filter: (c) => c.faction === r.faction, n: 3 }), theme: (r) => ({ faction: r.faction }) }),
  T('faction-mix', 'faction', '🌈', { daily: [1, 1], weekly: [3, 3], bingo: [1, 1] },
    (r) => (r.n === 1 ? `Use Identities from ${r.k} factions in one match` : `Use Identities from ${r.k} factions in each of ${N(r.n)} matches`),
    { k: [3, 4], match: (F, r) => (new Set(F.used.filter((u) => u.type === 'Identity' && u.used > 0).map((u) => u.faction)).size >= r.k ? 1 : 0) }),
  T('arch-use', 'archetype', '🧬', { daily: [2, 2], weekly: [3, 4], bingo: [3, 3] }, (r) => `Meaningfully use ${N(r.n)} different ${r.archetype} Identities`,
    { subject: 'archetype', distinct: (F, r) => meaningful(F, (u) => u.archetype === r.archetype), need: (r) => ({ filter: (c) => c.archetype === r.archetype, n: r.n }), theme: (r) => ({ archetype: r.archetype }) }),
  T('class-use', 'class', '🎓', { daily: [2, 3], weekly: [5, 6], bingo: [3, 4] }, (r) => `Meaningfully use ${N(r.n)} different ${r.cls} Identities`,
    { subject: 'class', distinct: (F, r) => meaningful(F, (u) => u.cls === r.cls), need: (r) => ({ filter: (c) => c.cls === r.cls, n: r.n }), theme: (r) => ({ cls: r.cls }) }),
  T('class-abil', 'class', '🔮', { daily: [3, 5], weekly: [12, 15], bingo: [6, 6] }, (r) => `Resolve ${N(r.n)} abilities of ${r.cls} Identities`,
    { subject: 'class', match: (F, r) => total(F.used.filter((u) => u.type === 'Identity' && u.cls === r.cls).map((u) => u.abil)), need: (r) => ({ filter: (c) => c.cls === r.cls, n: 3 }), theme: (r) => ({ cls: r.cls }) }),
  // Card types (13.5): deploy, construct, territory, equip, consume, resolve
  T('summon', 'type', '👤', { daily: [5, 7], weekly: [25, 30, 5], bingo: [10, 10], seasonal: [150, 150] }, (r) => `Summon ${N(r.n)} Identities`, { match: (F) => F.st.summons }),
  T('build', 'type', '🏛️', { daily: [3, 4], weekly: [12, 15], bingo: [6, 6] }, (r) => `Build ${N(r.n)} Structures`, { match: (F) => F.st.builds }),
  T('zone', 'type', '🗺️', { daily: [2, 3], weekly: [10, 12], bingo: [4, 4] }, (r) => `Place ${N(r.n)} Zones`, { match: (F) => F.st.zones }),
  T('equip', 'type', '🗡️', { daily: [2, 3], weekly: [10, 12], bingo: [4, 4] }, (r) => `Attach ${N(r.n)} Equipment Cards`, { match: (F) => F.st.equips }),
  T('consume', 'type', '🧪', { daily: [2, 3], weekly: [8, 10], bingo: [4, 4] }, (r) => `Use ${N(r.n)} Consumable Cards`, { match: (F) => F.st.consumables }),
  T('action', 'type', '⚡', { daily: [2, 3], weekly: [10, 12], bingo: [4, 4] }, (r) => `Resolve ${N(r.n)} Action Cards`, { match: (F) => F.st.actions }),
  T('event', 'type', '🌠', { daily: [1, 2], weekly: [6, 8], bingo: [3, 3] }, (r) => (r.n === 1 ? 'Resolve an Event Card' : `Resolve ${N(r.n)} Event Cards`), { match: (F) => F.st.events }),
  // Strategy and territory
  T('capture', 'strategic', '🚩', { daily: [1, 2], weekly: [5, 6], bingo: [2, 3], seasonal: [30, 30] }, (r) => (r.n === 1 ? 'Capture an opposing Lane' : `Capture ${N(r.n)} opposing Lanes`), { match: (F) => F.st.captures }),
  T('heal', 'strategic', '💚', { daily: [600, 900, 100], weekly: [3000, 4000, 500], bingo: [1500, 1500] }, (r) => `Restore ${N(r.n)} BP`, { match: (F) => F.st.healed }),
  T('home-safe', 'strategic', '🏡', { daily: [1, 1], weekly: [2, 2], bingo: [1, 1] },
    (r) => (r.n === 1 ? 'Win a 1v1 match without losing your Home Lane' : `Win ${N(r.n)} 1v1 matches without losing your Home Lane`),
    { match: (F) => (F.won && F.feats.homeSafe ? 1 : 0), act: () => ({ kind: 'play', format: '1v1' }) }),
  // Region, deck construction and card mastery
  T('region', 'regional', '🌳', { daily: [12, 15], weekly: [40, 50, 5], bingo: [20, 20] }, (r) => `Use ${N(r.n)} different ${C.SET.region} cards`, { distinct: (F) => F.used.filter((u) => u.used > 0).map((u) => u.id) }),
  T('deck-seven', 'deck', '🗂️', { daily: [1, 1], weekly: [3, 4], bingo: [2, 2] },
    (r) => (r.n === 1 ? 'Complete a match with a deck that holds all seven card types' : `Complete ${N(r.n)} matches with a deck that holds all seven card types`),
    { match: (F) => (F.deckTypes === 7 ? 1 : 0), act: () => ({ kind: 'builder' }) }),
  T('mastery', 'mastery', '🏵️', { daily: [8, 10], weekly: [30, 40, 5], bingo: [15, 15] }, (r) => `Earn card mastery XP with ${N(r.n)} different cards`, { distinct: (F) => F.xpCards }),
  // Cooperative
  T('win-2v2', 'cooperative', '🤝', { daily: [1, 1], weekly: [2, 3], bingo: [1, 1] }, (r) => (r.n === 1 ? 'Win a 2v2 match' : `Win ${N(r.n)} 2v2 matches`),
    { match: (F) => (F.format === '2v2' && F.won ? 1 : 0), act: () => ({ kind: 'play', format: '2v2' }) }),
  T('together', 'cooperative', '🫂', { daily: [1, 1], weekly: [2, 2], bingo: [1, 1] },
    (r) => (r.n === 1 ? 'Win a 2v2 match with your teammate still standing' : `Win ${N(r.n)} 2v2 matches with your teammate still standing`),
    { match: (F) => (F.won && F.feats.together ? 1 : 0), act: () => ({ kind: 'play', format: '2v2' }) }),
  // Codex and Radio (activities outside matches)
  T('codex', 'codex', '📖', { daily: [3, 3], weekly: [10, 10], bingo: [6, 6], seasonal: [40, 40] }, (r) => `Read the Codex entries of ${N(r.n)} different cards`,
    { activity: 'codexReads', distinctBy: 'card', act: () => ({ kind: 'codex' }) }),
  T('codex-faction', 'codex', '📚', { daily: [2, 3], bingo: [4, 4] }, (r) => `Read the Codex entries of ${N(r.n)} different ${r.faction} cards`,
    { subject: 'faction', activity: 'codexReads', distinctBy: 'card', filter: (ev, r) => { const c = getCard(ev.card); return !!c && c.faction === r.faction; }, act: (r) => ({ kind: 'codex', filter: { faction: r.faction } }) }),
  T('listen', 'radio', '📻', { daily: [1, 1], weekly: [3, 4], bingo: [2, 2] }, (r) => (r.n === 1 ? 'Listen to a Radio track or chapter' : `Listen to ${N(r.n)} Radio tracks or chapters`),
    { activity: 'listens', act: () => ({ kind: 'radio' }), weight: 0.5 }),
  // The week's experiment
  T('experiment', 'experimental', '🧪', { daily: [1, 1], weekly: [3, 3], bingo: [2, 2] },
    (r) => (r.n === 1 ? `Complete a match of this week’s experiment: ${(experimentById(r.experiment) || {}).name}` : `Complete ${N(r.n)} matches of this week’s experiment: ${(experimentById(r.experiment) || {}).name}`),
    { subject: 'experiment', match: (F, r) => (F.experiment === r.experiment ? 1 : 0), act: (r) => ({ kind: 'experimental', experiment: r.experiment }) }),
  // Tactical Trials (Practice → Trials): any clear counts, first or repeat
  T('trial', 'custom', '🎯', { daily: [1, 1], weekly: [1, 1], bingo: [1, 1] }, (r) => `Clear the Tactical Trial “${(TRIALS.find((x) => x.id === r.trial) || {}).title}”`,
    { subject: 'trial', activity: 'trialClear', filter: (ev, r) => ev.trial === r.trial, act: (r) => ({ kind: 'trial', trial: r.trial }) }),
  T('trials', 'custom', '🧩', { weekly: [2, 3], bingo: [2, 2], seasonal: [5, 5] }, (r) => `Clear ${N(r.n)} different Tactical Trials`, { activity: 'trialClear', distinctBy: 'trial', act: () => ({ kind: 'trial' }) }),
  // Quest battles: a curated opponent, or a provided deck (13.5.2)
  T('foe', 'opponent', '👹', { daily: [1, 1], weekly: [1, 1], bingo: [1, 1] }, (r) => { const f = foeById(r.foe) || {}; return `Defeat ${f.name}, ${f.title}`; },
    { subject: 'foe', battle: true, match: (F) => (F.won ? 1 : 0), act: () => ({ kind: 'battle' }) }),
  T('loan', 'eventdeck', '🎁', { daily: [1, 1], weekly: [2, 2], bingo: [1, 1] },
    (r) => (r.n === 1 ? `Win a quest battle with the ${r.faction} Quest Deck` : `Win ${N(r.n)} quest battles with the ${r.faction} Quest Deck`),
    { subject: 'faction', battle: true, loan: true, match: (F) => (F.won && F.loan ? 1 : 0), theme: (r) => ({ faction: r.faction }), act: () => ({ kind: 'battle', loan: true }) }),
  // A Creature Hunt's encounter (shared/questSeason.js): never generated on its own.
  T('hunt', 'opponent', '🐾', {}, (r) => `Find the ${(getCard(r.creature) || {}).name} in a quest battle and win it`,
    { subject: 'creature', battle: true, match: (F) => (F.won ? 1 : 0), act: () => ({ kind: 'battle' }) }),
];
const TPL = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));
export const templateById = (id) => TPL[id] || null;

// Operations (13.5.7): templates an operator has switched off (the server's QUESTS_OFF). The
// generator skips them, and open quests built on one are swapped for a safe replacement at the
// next refresh, without using the player's free replacement. Finished quests and rewards already
// earned are never touched. The two fallback templates cannot be switched off.
const OFF = new Set();
const FALLBACK = ['play', 'wins'];
export function setDisabledTemplates(ids) { OFF.clear(); for (const id of ids || []) if (TPL[id] && !FALLBACK.includes(id)) OFF.add(id); return [...OFF]; }
export const disabledTemplates = () => [...OFF];
export const LOG_MAX = 40;
function logGen(Q, e) { Q.log = [e, ...(Q.log || [])].slice(0, LOG_MAX); }

// ---------------------------------------------------------------------------
// Generation (13.5.5 / 13.5.7)
// ---------------------------------------------------------------------------
const PFX = { daily: 'd', weekly: 'w', bingo: 'b', seasonal: 's' };
function quantity(range, rand) {
  const [a, b = a, step = 1] = range;
  const k = Math.floor((b - a) / step) + 1;
  return a + step * Math.floor(rand() * k);
}
function pickWeighted(rand, list, weight) {
  const ws = list.map(weight);
  const sum = total(ws);
  if (!(sum > 0)) return null;
  let x = rand() * sum;
  for (let i = 0; i < list.length; i++) { x -= ws[i]; if (x < 0) return list[i]; }
  return list[list.length - 1];
}
const subjectOf = (req) => req.faction || req.archetype || req.cls || req.format || req.trial || req.experiment || req.foe || req.creature || '';
export const signature = (tplId, req) => `${tplId}:${subjectOf(req)}`;
// Fewer recent uses of a subject, more weight (13.5.7: weight underrepresented content).
const freshness = (recent, key) => 1 / (1 + recent.filter((s) => s.includes(key)).length);

function bind(Tp, kind, rand, ctx) {
  const req = { n: quantity(Tp.q[kind], rand) };
  if (Tp.k) req.k = Tp.k[Math.floor(rand() * Tp.k.length)];
  const recent = ctx.recent || [];
  // A subject needs enough Identities: req.n different ones when the objective counts distinct
  // Identities, otherwise three (a count of resolutions can be met by the same few cards).
  const enough = (list, f) => list.filter((x) => identities((c) => f(c, x)).length >= Math.max(Tp.distinct ? req.n : 3, 3));
  switch (Tp.subject) {
    case 'faction': { const L = Tp.id === 'codex-faction' ? C.FACTIONS : enough(C.FACTIONS, (c, f) => c.faction === f); req.faction = pickWeighted(rand, L, (f) => freshness(recent, ':' + f)); break; }
    case 'archetype': { const L = enough(C.ARCHETYPES, (c, a) => c.archetype === a); req.archetype = pickWeighted(rand, L, (a) => freshness(recent, ':' + a)); break; }
    case 'class': { const L = enough(C.CLASSES.Identity, (c, k) => c.cls === k); req.cls = pickWeighted(rand, L, (k) => freshness(recent, ':' + k)); break; }
    case 'format': req.format = pickWeighted(rand, C.FORMAT_IDS, (f) => freshness(recent, ':' + f)); break;
    case 'trial': req.trial = pickWeighted(rand, TRIALS.map((t) => t.id), (t) => freshness(recent, ':' + t)); break;
    case 'experiment': if (!ctx.experiment) return null; req.experiment = ctx.experiment.id; break;
    case 'foe': req.foe = pickWeighted(rand, FOES.map((f) => f.id), (f) => freshness(recent, ':' + f)); break;
    default: break;
  }
  if (Tp.subject && !subjectOf(req)) return null;
  return req;
}

// Checks before publication (13.5.7): released content, account access (or a Quest Deck), a
// legal provided deck, and the account's own decks where the objective needs them.
function feasible(Tp, req, ctx) {
  if (Tp.need) { const need = Tp.need(req); if (identities(need.filter).length < need.n) return false; }
  if (Tp.id === 'faction-mix' && ctx.owned) {
    const fs = new Set(identities((c) => ctx.owned(c.id) > 0).map((c) => c.faction));
    if (fs.size < req.k) return false;
  }
  if (Tp.theme) { const d = loanDeck(loanId(Tp.theme(req))); if (!d || !validateDeck(d.cards).ok) return false; }
  return true;
}

// One quest instance: everything needed to show, track and grant it (13.5.4).
export function makeInstance(Tp, req, { kind, key, slot, end, now = Date.now(), owned = null }) {
  const q = {
    uid: `${PFX[kind] || kind}:${key}:${slot}`, kind, key, tpl: Tp.id, v: Tp.v, family: Tp.family, icon: Tp.icon,
    req, n: req.n, text: Tp.text(req), progress: 0, seen: [], done: false, created: now, expires: end, reward: null, deck: null,
  };
  if (Tp.loan) q.deck = loanId(Tp.theme(req));
  else if (Tp.need && owned) {
    // A Quest Deck when the account lacks the cards (13.5.3: alternatives when a player lacks cards).
    const need = Tp.need(req);
    if (identities(need.filter).filter((c) => owned(c.id) > 0).length < need.n) q.deck = loanId(Tp.theme(req));
  }
  return q;
}

// kind: daily | weekly | bingo | seasonal. ctx: { salt, now, end, owned, recent, experiment, exclude }.
export function generate(kind, key, ctx = {}, count = SLOTS[kind]) {
  const rand = makeRng(hashString(`${QUESTS_VERSION}:${kind}:${key}:${ctx.salt || ''}`));
  const out = [];
  const fam = new Map();
  const cands = TEMPLATES.filter((Tp) => Tp.q[kind] && !OFF.has(Tp.id) && !(ctx.exclude || []).includes(Tp.id));
  let fallbacks = 0, refused = 0;
  const recent = ctx.recent || [];
  for (let slot = 0; slot < count; slot++) {
    let made = null;
    for (let tries = 0; tries < 60 && !made; tries++) {
      const loose = tries >= 30; // after many refusals a family may appear twice on a Bingo board
      const special = out.filter((q) => isSpecial(q.family)).length;
      const Tp = pickWeighted(rand, cands, (x) => {
        const used = fam.get(x.family) || 0;
        if (used >= (loose && kind === 'bingo' ? 2 : 1)) return 0;
        if (isSpecial(x.family) && special >= (SPECIAL_MAX[kind] ?? 9)) return 0;
        return x.weight * freshness(recent, x.id + ':') * (x.subject === 'experiment' && !ctx.experiment ? 0 : 1);
      });
      if (!Tp) break;
      const req = bind(Tp, kind, rand, ctx);
      if (!req || !feasible(Tp, req, ctx)) { refused++; continue; }
      const sig = signature(Tp.id, req);
      if (out.some((q) => signature(q.tpl, q.req) === sig)) { refused++; continue; }
      made = makeInstance(Tp, req, { kind, key, slot, end: ctx.end, now: ctx.now, owned: ctx.owned });
    }
    if (!made) { // a proven fallback (13.5.7)
      fallbacks++;
      const Tp = TPL[slot % 2 ? 'wins' : 'play'];
      made = makeInstance(Tp, { n: quantity(Tp.q[kind] || Tp.q.daily, rand) }, { kind, key, slot, end: ctx.end, now: ctx.now });
    }
    if (ctx.reward) made.reward = ctx.reward(kind, slot, rand, made);
    out.push(made);
    fam.set(made.family, (fam.get(made.family) || 0) + 1);
  }
  // The generation record (13.5.7): seed, version and what was decided, for diagnosis.
  if (ctx.log) ctx.log.push({ at: ctx.now || Date.now(), kind, key, seed: `${QUESTS_VERSION}:${kind}:${key}:${ctx.salt || ''}`, v: QUESTS_VERSION, picked: out.map((q) => q.tpl), refused, fallbacks, off: OFF.size ? [...OFF] : undefined });
  return out;
}

// The weekly Quest Bingo board (13.5.1 / 13.5.5): nine objectives in any order, stamped when
// they complete. Milestones: the first line, a second line and the full board.
export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
export const MILESTONES = [
  { id: 'first', name: 'First line', lines: 1 },
  { id: 'second', name: 'Second line', lines: 2 },
  { id: 'full', name: 'Full board', squares: 9 },
];
export function makeBoard(wk, ctx = {}) {
  const now = ctx.now || Date.now();
  const sk = seasonKey(now);
  const squares = generate('bingo', wk, { ...ctx, reward: null, salt: 'board', end: periodBounds('season', now).end }, 9);
  const rand = makeRng(hashString(`${QUESTS_VERSION}:milestones:${wk}`));
  const rewards = ctx.milestoneReward ? Object.fromEntries(MILESTONES.map((m) => [m.id, ctx.milestoneReward(m.id, rand)])) : {};
  return { key: wk, uid: 'b:' + wk, season: sk, squares, rewards, milestones: { first: false, second: false, full: false }, unpaid: {}, swapped: false, created: now, expires: periodBounds('season', now).end };
}
export const linesDone = (b) => LINES.filter((L) => L.every((i) => b.squares[i].done));
export function boardProgress(b) {
  const lines = linesDone(b).length, squares = b.squares.filter((q) => q.done).length;
  return { lines, squares, reached: MILESTONES.filter((m) => (m.lines ? lines >= m.lines : squares >= m.squares)).map((m) => m.id) };
}

// ---------------------------------------------------------------------------
// The account's quest state
// ---------------------------------------------------------------------------
export function blankState() {
  return { v: QUESTS_VERSION, daily: [], weekly: [], seasonal: [], boards: [], dayKey: null, weekKey: null, seasonKey: null, budget: {}, recent: [], pinned: [], grace: [], swaps: {}, granted: [], season: null, archive: [], log: [] };
}
export function ensureState(acct) {
  let Q = acct.quests;
  if (!Q || typeof Q !== 'object') Q = acct.quests = blankState();
  if (Q.v !== QUESTS_VERSION) {
    // Quests published before this version keep their old rule until their period ends (13.5.4).
    const keep = { daily: Q.daily || [], weekly: Q.weekly || [], seasonal: Q.seasonal || [], dayKey: Q.dayKey || null, weekKey: Q.weekKey || null, seasonKey: Q.seasonKey || null };
    acct.quests = Q = Object.assign(blankState(), keep);
  }
  const B = blankState();
  for (const k of Object.keys(B)) if (Q[k] === undefined || Q[k] === null && Array.isArray(B[k])) Q[k] = B[k];
  return Q;
}
const retire = (Q, list, now) => { for (const q of list) if (!q.done && q.tpl && now - q.expires < GRACE) Q.grace.push(q); };

// Rotate periods. ctx: { now, owned, reward } (owned(cardId) → copies; reward(kind, slot, rand)).
export function refresh(acct, now = Date.now(), ctx = {}) {
  const Q = ensureState(acct);
  const dk = dayKey(now), wk = weekKey(now), sk = seasonKey(now);
  const experiment = experimentOf(wk);
  const log = [];
  ctx = { ...ctx, log };
  if (Q.seasonKey !== sk) {
    retire(Q, Q.seasonal, now);
    Q.seasonal = generate('seasonal', sk, { ...ctx, now, salt: 'season', end: periodBounds('season', now).end, experiment: null });
    Q.boards = Q.boards.filter((b) => b.season === sk);
    Q.seasonKey = sk;
  }
  if (Q.weekKey !== wk) {
    retire(Q, Q.weekly, now);
    Q.weekly = generate('weekly', wk, { ...ctx, now, salt: 'week', end: periodBounds('weekly', now).end, experiment });
    if (!Q.boards.some((b) => b.key === wk)) Q.boards.unshift(makeBoard(wk, { ...ctx, now, experiment }));
    // Earlier boards of the season stay open for catch-up while they have something left to earn.
    Q.boards = Q.boards.filter((b) => b.key === wk || (b.season === sk && !b.milestones.full)).slice(0, BOARDS_KEPT);
    for (const k of Object.keys(Q.budget)) if (!Q.boards.some((b) => b.key === k) && k !== wk) delete Q.budget[k];
    Q.weekKey = wk;
  }
  if (Q.dayKey !== dk) {
    const end = periodBounds('daily', now).end;
    const carry = Q.dayKey === dayKey(now - DAY) ? Q.daily.filter((q) => !q.done && !q.carried && q.tpl).slice(0, CARRY_MAX) : [];
    retire(Q, Q.daily.filter((q) => !carry.includes(q)), now);
    const fresh = generate('daily', dk, { ...ctx, now, salt: acct.id || 'acct', end, recent: Q.recent, experiment });
    for (const q of carry) { q.carried = true; q.expires = end; }
    Q.daily = [...fresh, ...carry];
    Q.recent = [...fresh.map((q) => signature(q.tpl, q.req)), ...Q.recent].slice(0, 21);
    Q.dayKey = dk;
  }
  if (OFF.size) replaceDisabled(acct, Q, now, ctx, experiment);
  for (const e of log.reverse()) logGen(Q, e);
  Q.grace = Q.grace.filter((q) => now - q.expires < GRACE);
  const live = new Set(listAll(Q).map((q) => q.uid));
  Q.pinned = Q.pinned.filter((u) => live.has(u));
  return acct;
}

// Everything the account can see now (current boards included, and the steps of the seasonal
// formats that are open: shared/questSeason.js).
export const seasonQuests = (Q) => (Q.season && Array.isArray(Q.season.quests) ? Q.season.quests.filter((q) => q.open) : []);
export function listAll(Q) { return [...Q.daily, ...Q.weekly, ...Q.seasonal, ...Q.boards.flatMap((b) => b.squares), ...seasonQuests(Q)]; }
export function findQuest(acct, uid) { const Q = ensureState(acct); return listAll(Q).find((q) => q.uid === uid) || Q.grace.find((q) => q.uid === uid) || null; }
export function boardOf(acct, uid) { return ensureState(acct).boards.find((b) => b.squares.some((q) => q.uid === uid)) || null; }
// Quests a match that began at `startedAt` may still progress (13.5.7: late-match policy).
function liveFor(Q, startedAt, now) {
  const t = startedAt == null ? now : Math.min(startedAt, now);
  return [...listAll(Q), ...Q.grace].filter((q) => !q.done && (q.expires == null || q.expires > t));
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------
// The facts of one match that quests read, from its summary (shared/progression.js).
export function matchFacts(sum, { xpCards = [] } = {}) {
  const used = [];
  for (const [id, u] of Object.entries(sum.used || {})) {
    const c = getCard(id);
    if (!c) continue;
    used.push({ id, type: c.type, faction: c.faction || null, cls: c.cls, archetype: c.archetype || null, used: u.used || 0, contrib: u.contrib || 0, abil: (sum.abil && sum.abil[id]) || 0 });
  }
  const deckTypes = new Set((sum.deckList || []).map((id) => (getCard(id) || {}).type).filter(Boolean)).size;
  return {
    mode: sum.mode, format: sum.format, won: !!sum.won, draw: !!sum.draw, placement: sum.placement || null, noContest: !!sum.noContest,
    eligible: !!sum.eligible, quest: sum.quest || null, loan: !!sum.loan, experiment: sum.experiment || null,
    at: sum.at || Date.now(), startedAt: (sum.at || Date.now()) - 1000 * (sum.duration || 0),
    st: sum.stats || {}, used, deckTypes, feats: sum.feats || {}, xpCards,
  };
}
// Which matches a quest counts (13.5.6: practice only where authorized; loan decks only in
// their own activity; experiments only for experiment objectives).
export function accepts(Tp, q, F) {
  if (F.noContest) return false;
  if (F.mode === 'quest') return F.quest === q.uid;
  if (Tp.battle) return false;
  if (F.mode === 'experimental') return Tp.family === 'experimental' && F.experiment === q.req.experiment;
  if (Tp.family === 'experimental') return false;
  return F.eligible && ORDINARY_MODES.includes(F.mode);
}
export function advance(q, Tp, F, res, now) {
  const before = q.progress;
  if (Tp.distinct) {
    for (const id of Tp.distinct(F, q.req) || []) if (!q.seen.includes(id)) q.seen.push(id);
    q.progress = Math.min(q.n, q.seen.length);
  } else q.progress = Math.min(q.n, q.progress + Math.max(0, Tp.match(F, q.req) || 0));
  if (q.progress > before) { q.touched = now; res.progressed.push(q); }
  if (q.progress >= q.n && !q.done) { q.done = true; q.doneAt = now; res.completed.push(q); }
}
const blankResult = () => ({ completed: [], progressed: [], grants: [], milestones: [] });

export function applyMatch(acct, F, now = Date.now()) {
  const Q = ensureState(acct);
  const res = blankResult();
  for (const q of liveFor(Q, F.startedAt, now)) {
    const Tp = TPL[q.tpl];
    if (!Tp || !(Tp.match || Tp.distinct) || !accepts(Tp, q, F)) continue;
    advance(q, Tp, F, res, now);
  }
  settle(Q, res, now);
  return res;
}
// ev: { counter, n, card, trial }. Counters named by templates: codexReads, listens, trialClear.
// col: a function giving collection counters, for the old 'absolute' quests.
export function applyActivity(acct, ev, now = Date.now(), { col = null } = {}) {
  const Q = ensureState(acct);
  const res = blankResult();
  for (const q of liveFor(Q, now, now)) {
    const Tp = TPL[q.tpl];
    if (!Tp) { // a quest from before this version: its old counter rule
      if (q.counter !== ev.counter) continue;
      const before = q.progress;
      const abs = q.absolute && col ? col()[ev.counter] : null;
      q.progress = Math.min(q.n, abs != null ? abs : q.progress + (ev.n || 1));
      if (q.progress > before) res.progressed.push(q);
      if (q.progress >= q.n && !q.done) { q.done = true; q.doneAt = now; res.completed.push(q); }
      continue;
    }
    if (Tp.activity !== ev.counter || (Tp.filter && !Tp.filter(ev, q.req))) continue;
    const before = q.progress;
    if (Tp.distinctBy) {
      const id = ev[Tp.distinctBy];
      if (!id || q.seen.includes(id)) continue;
      q.seen.push(id);
      q.progress = Math.min(q.n, q.seen.length);
    } else q.progress = Math.min(q.n, q.progress + (ev.n || 1));
    if (q.progress > before) { q.touched = now; res.progressed.push(q); }
    if (q.progress >= q.n && !q.done) { q.done = true; q.doneAt = now; res.completed.push(q); }
  }
  settle(Q, res, now);
  return res;
}

// Rewards for what just completed: grants carry stable keys (the caller delivers each once).
// Weekly quests and Bingo milestones draw on their week's budget; past it they still complete
// but grant nothing, which the quest screen states in advance.
function settle(Q, res, now) {
  const spend = (wk) => { const used = Q.budget[wk] || 0; if (used >= WEEKLY_BUDGET) return false; Q.budget[wk] = used + 1; return true; };
  for (const q of res.completed) {
    if (q.kind === 'bingo') continue;
    if (!q.reward) continue;
    if (q.kind === 'weekly' && q.tpl) { if (!spend(q.key)) { q.unpaid = true; continue; } }
    res.grants.push({ key: 'quest:' + q.uid, title: `Quest complete: ${q.text}`, body: `${q.kind[0].toUpperCase() + q.kind.slice(1)} quest reward.`, reward: q.reward });
  }
  for (const b of Q.boards) {
    if (!res.completed.some((q) => b.squares.includes(q))) continue;
    const p = boardProgress(b);
    for (const m of MILESTONES) {
      if (b.milestones[m.id] || !p.reached.includes(m.id)) continue;
      b.milestones[m.id] = now;
      res.milestones.push({ board: b.key, id: m.id, name: m.name });
      if (!spend(b.key)) { b.unpaid[m.id] = true; continue; }
      res.grants.push({ key: `bingo:${b.key}:${m.id}`, title: `Quest Bingo: ${m.name}`, body: 'Weekly Bingo milestone reward.', reward: b.rewards ? b.rewards[m.id] : null });
    }
  }
}

// ---------------------------------------------------------------------------
// Player choices: one free daily replacement, one Bingo square a board, pins (13.5)
// ---------------------------------------------------------------------------
// Safe replacement of open quests whose template was switched off (13.5.7). The replacement
// keeps the slot, the period and the reward, so the player loses nothing they could still earn.
function replaceDisabled(acct, Q, now, ctx, experiment) {
  const swap = (list, kind, i, extra = {}) => {
    const old = list[i];
    const families = new Set(list.map((q) => q.family));
    const exclude = TEMPLATES.filter((Tp) => families.has(Tp.family) || !Tp.q[kind]).map((Tp) => Tp.id);
    const [fresh] = generate(kind, `${old.key}:off:${old.uid}`, { ...ctx, ...extra, now, end: old.expires, exclude, experiment }, 1);
    fresh.uid = old.uid + ':x';
    fresh.key = old.key;
    fresh.reward = old.reward;
    if (old.carried) fresh.carried = true;
    list[i] = fresh;
    Q.pinned = Q.pinned.map((u) => (u === old.uid ? fresh.uid : u));
    ctx.log.push({ at: now, kind, key: old.key, disabled: old.tpl, replaced: old.uid, with: fresh.tpl, v: QUESTS_VERSION });
  };
  const open = (q) => q && q.tpl && !q.done && OFF.has(q.tpl);
  for (const [list, kind, salt] of [[Q.daily, 'daily', acct.id || 'acct'], [Q.weekly, 'weekly', 'week'], [Q.seasonal, 'seasonal', 'season']]) {
    list.forEach((q, i) => { if (open(q)) swap(list, kind, i, { salt }); });
  }
  for (const b of Q.boards) b.squares.forEach((q, i) => { if (open(q)) swap(b.squares, 'bingo', i, { salt: 'board', reward: null }); });
}
export function replaceDaily(acct, uid, now = Date.now(), ctx = {}) {
  const Q = ensureState(acct);
  const dk = dayKey(now);
  if (Q.swaps.day === dk) return null;
  const i = Q.daily.findIndex((q) => q.uid === uid && !q.done && !q.carried && q.tpl);
  if (i < 0) return null;
  const old = Q.daily[i];
  const families = new Set(Q.daily.map((q) => q.family));
  const exclude = TEMPLATES.filter((Tp) => families.has(Tp.family)).map((Tp) => Tp.id);
  const [fresh] = generate('daily', `${dk}:swap`, { ...ctx, now, salt: acct.id || 'acct', end: old.expires, recent: Q.recent, exclude, experiment: experimentOf(weekKey(now)) }, 1);
  fresh.uid = old.uid + ':r';
  fresh.key = old.key;
  fresh.reward = old.reward;
  Q.daily[i] = fresh;
  Q.swaps.day = dk;
  Q.pinned = Q.pinned.filter((u) => u !== old.uid);
  return fresh;
}
export function replaceSquare(acct, boardKey, idx, now = Date.now(), ctx = {}) {
  const Q = ensureState(acct);
  const b = Q.boards.find((x) => x.key === boardKey);
  if (!b || b.swapped) return null;
  const old = b.squares[idx];
  if (!old || old.done) return null;
  const families = new Set(b.squares.map((q) => q.family));
  const exclude = TEMPLATES.filter((Tp) => families.has(Tp.family) || !Tp.q.bingo).map((Tp) => Tp.id);
  const [fresh] = generate('bingo', `${boardKey}:swap${idx}`, { ...ctx, now, salt: 'board', end: old.expires, exclude, experiment: experimentOf(boardKey) }, 1);
  fresh.uid = old.uid + ':r';
  fresh.key = old.key;
  b.squares[idx] = fresh;
  b.swapped = true;
  Q.pinned = Q.pinned.filter((u) => u !== old.uid);
  return fresh;
}
export function togglePin(acct, uid) {
  const Q = ensureState(acct);
  const i = Q.pinned.indexOf(uid);
  if (i >= 0) { Q.pinned.splice(i, 1); return false; }
  Q.pinned = [uid, ...Q.pinned].slice(0, PIN_MAX);
  return true;
}

// ---------------------------------------------------------------------------
// Presentation helpers (shared so the quest screen, trackers and tests agree)
// ---------------------------------------------------------------------------
// Where a quest counts, in one line (13.5.8: exact requirements and eligibility).
export function whereText(q) {
  const Tp = TPL[q.tpl];
  if (!Tp) return 'Counts in Quick Play, Competitive and tournament matches.';
  if (Tp.battle) return 'Counts in this quest’s own battles against the computer.';
  if (Tp.family === 'experimental') return 'Counts in matches of this week’s experiment.';
  if (Tp.activity === 'codexReads') return 'Counts when you open a card’s Codex entry.';
  if (Tp.activity === 'listens') return 'Counts while the Radio plays; transcripts are available for spoken items.';
  if (Tp.activity === 'trialClear') return 'Counts when you clear a Tactical Trial, first clear or not.';
  return q.deck ? 'Counts in Quick Play, Competitive and tournament matches, and in this quest’s battles with its Quest Deck.' : 'Counts in Quick Play, Competitive and tournament matches.';
}
// Extra detail for objectives with a precise meaning.
export function detailText(q) {
  const Tp = TPL[q.tpl];
  if (!Tp) return null;
  if (Tp.distinct && /use/.test(Tp.id)) return 'An Identity counts once it is summoned and then deals damage, heals, defeats an Identity or resolves an ability.';
  if (Tp.id === 'faction-mix') return 'Summon Identities of at least that many factions during the same match.';
  if (Tp.id === 'region') return 'Each different card you play counts once.';
  if (Tp.id === 'mastery') return 'Cards earn mastery XP in Quick Play, Competitive and tournament matches.';
  if (Tp.id === 'deck-seven') return 'Identity, Zone, Structure, Equipment, Consumable, Action and Event.';
  return null;
}
// How a personal deck stands against a quest's card requirement (13.5.8: label a qualifying
// personal deck): { need, have } over different matching Identities, or null when the quest
// asks for no particular cards.
export function deckQualifies(q, cards) {
  const Tp = TPL[q.tpl];
  if (!Tp || !Tp.need || !cards) return null;
  const need = Tp.need(q.req);
  const have = Object.keys(cards).filter((id) => (cards[id] || 0) > 0).map(getCard).filter((c) => c && c.type === 'Identity' && need.filter(c)).length;
  return { need: need.n, have: Math.min(have, need.n), ok: have >= need.n };
}
// What a match in progress would add to a quest if it ended now (the match activity panel):
// { n, note } where note says when it counts. F: matchFacts of the live summary.
export function preview(q, F) {
  const Tp = TPL[q.tpl];
  if (!Tp || q.done || !(Tp.match || Tp.distinct) || !accepts(Tp, q, F)) return { n: 0, note: '' };
  const left = q.n - q.progress;
  if (Tp.distinct) {
    const fresh = new Set((Tp.distinct(F, q.req) || []).filter((id) => !q.seen.includes(id)));
    return { n: Math.min(left, fresh.size), note: 'pending' };
  }
  const now = Math.max(0, Tp.match({ ...F, won: false }, q.req) || 0);
  const won = Math.max(0, Tp.match({ ...F, won: true, placement: F.format === 'ffa4' ? 1 : F.placement }, q.req) || 0);
  if (won > now) return { n: Math.min(left, won), note: 'if you win' };
  return { n: Math.min(left, now), note: Tp.match === TPL.play.match || Tp.id === 'play-format' || Tp.id === 'experiment' || Tp.id === 'deck-seven' ? 'when this match ends' : 'pending' };
}

// The direct entry actions a quest offers (13.5.8), most useful first.
export function questActions(q) {
  const Tp = TPL[q.tpl];
  const out = [];
  if (!Tp) {
    if (q.counter === 'listens' || /listen/.test(q.id || '')) out.push({ kind: 'radio' });
    else if (q.counter === 'codexReads') out.push({ kind: 'codex' });
    else out.push({ kind: 'play' });
    return out;
  }
  const main = Tp.act ? Tp.act(q.req) : { kind: 'play' };
  if (q.deck && main.kind !== 'battle') out.push({ kind: 'battle', loan: true });
  out.push(main);
  if (q.deck) out.push({ kind: 'inspect', deck: q.deck });
  if (q.req.faction && Tp.family !== 'codex' && Tp.family !== 'eventdeck') out.push({ kind: 'cards', filter: { faction: q.req.faction, type: 'Identity' } });
  if (q.req.archetype) out.push({ kind: 'cards', filter: { archetype: q.req.archetype, type: 'Identity' } });
  if (q.req.cls) out.push({ kind: 'cards', filter: { cls: q.req.cls, type: 'Identity' } });
  if (['faction', 'archetype', 'class', 'deck'].includes(Tp.family) && main.kind !== 'builder') out.push({ kind: 'builder' });
  return out;
}

// ---------------------------------------------------------------------------
// Quest battles (13.5.2): standard rules, a curated computer opponent and either one of the
// player's decks or the quest's Quest Deck. They count only for the quest that started them
// and grant no XP, card mastery or rating.
// ---------------------------------------------------------------------------
export function foeFor(q) {
  return foeById(q.req && q.req.foe) || FOES[hashString(q.uid) % FOES.length];
}
export function foeDeck(foe, skill = 0.5) {
  return themedDeck('foe:' + foe.id, { faction: foe.faction }, foe.persona, Math.min(0.85, Math.round((skill + 0.1) * 20) / 20));
}
// A Creature Hunt's encounter: the hunted Identity is in the opponent's deck, two copies in
// place of other Identities, and the deck stays legal.
export function withCreature(deck, id) {
  const c = getCard(id);
  if (!c || c.type !== 'Identity') return deck;
  const out = { ...deck };
  const want = Math.min(2, C.COPY_LIMIT) - (out[id] || 0);
  const others = Object.keys(out).filter((x) => x !== id && getCard(x).type === 'Identity').sort((a, b) => out[b] - out[a] || getCard(a).num - getCard(b).num);
  for (let k = 0; k < want && others.length; k++) {
    const x = others[k % others.length];
    if (!out[x]) continue;
    out[x]--;
    if (!out[x]) delete out[x];
    out[id] = (out[id] || 0) + 1;
  }
  return validateDeck(out).ok ? out : deck;
}
export function battleSetup(q, me, { seed, deckList, deckName = 'Deck', deckId = null, loan = false } = {}) {
  const foe = foeFor(q);
  const skill = foeSkill(q);
  const deck = q.req && q.req.creature ? withCreature(foeDeck(foe, skill), q.req.creature) : foeDeck(foe, skill);
  return {
    mode: 'quest', quest: q.uid, questKind: q.kind, questText: q.text, format: '1v1', seed, mySlot: 0, eligible: false, loan: !!loan,
    rules: { fixedSeats: true }, deckId, deckName,
    players: [
      { ...me, deck: [...deckList] },
      { name: foe.name, avatar: foe.avatar, title: foe.title, deck: deckToList(deck), ai: { skill, persona: foe.persona, seed: (seed ^ 0x5bd1e995) >>> 0 } },
    ],
  };
}

// The weekly experiment (13.5.2): its rules apply only inside it, against computer opponents.
// A provided Experiment Deck meets its deck rules when a personal deck does not.
export function experimentRules(exp) {
  const rules = { fixedSeats: true };
  const custom = cleanRules(exp.rules), restrict = cleanRestrict(exp.restrict);
  if (Object.keys(custom).length || Object.keys(restrict).length) { rules.custom = custom; rules.restrict = restrict; }
  return rules;
}
export function experimentDeck(exp, wk) {
  const key = `exp:${wk}:${exp.id}`;
  if (!deckCache.has(key)) deckCache.set(key, buildDeck(makeRng(hashString(key + ':' + QUESTS_VERSION)), { personality: 'Generalist', skill: 0.6, restrict: cleanRestrict(exp.restrict) }));
  return { id: 'loan:experiment:' + exp.id, name: `${exp.name} Experiment Deck`, icon: '🧪', persona: 'Generalist', strategy: STRATEGY.Generalist, cards: { ...deckCache.get(key) }, v: QUESTS_VERSION };
}
export function experimentSetup(exp, me, { seed, format = '1v1', deckList, deckName = 'Deck', deckId = null, loan = false, skill = 0.45 } = {}) {
  const rand = makeRng(seed ^ 0x2f6b);
  const used = new Set([me.name]);
  const restrict = cleanRestrict(exp.restrict);
  const n = C.FORMATS[format].players;
  const others = [];
  for (let i = 1; i < n; i++) {
    const p = makeProfile(rand, used);
    const persona = Object.keys(STRATEGY)[Math.floor(rand() * 8)];
    const mate = format === '2v2' && i === 2;
    others.push({ name: p.name, avatar: p.portrait, title: mate ? 'Teammate' : 'Computer-controlled', profile: p, teammate: mate, ai: { skill, persona, seed: Math.floor(rand() * 1e9) }, deck: deckToList(buildDeck(makeRng(Math.floor(rand() * 1e9)), { personality: persona, skill, restrict })) });
  }
  // Seats: [me, foe, mate/foe, foe]; 2v2 teams are seats 0 and 2 against 1 and 3.
  const players = [{ ...me, deck: [...deckList] }, ...others];
  return { mode: 'experimental', experiment: exp.id, experimentName: exp.name, format, seed, mySlot: 0, eligible: false, loan: !!loan, rules: experimentRules(exp), deckId, deckName, players };
}
export { deckSize };
