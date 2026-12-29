// Difficulty Director + Opponent Generator + Player Skill Analyzer (GDD 20.1-20.10, 20.19).
//
// - Quick Play and Competitive each walk their own repeating 15-battle cycle of
//   difficulty bands (20.1). A band is an opponent-selection target, never an outcome.
// - Bands are expressed as target player win probabilities (20.3). A calibration curve
//   maps "player skill minus AI skill" to win probability, so a band becomes an AI skill.
//   Targets outside the AI's validated range use the nearest valid policy and are logged
//   as calibration shortfalls (no cheating, 20.3/20.4).
// - The player's hidden skill is a per-mode, per-format estimate with a confidence count
//   (20.2/20.17); it moves gradually, faster for new accounts.
// - Opponents get natural generated presentation (20.6): a username, portrait, card back
//   and Affiliation preference, never "Bot 001", never fabricated histories, and their
//   computer-controlled status is always available in match details.
// Everything here is deterministic given its inputs (seeded), so the server can replay it.

import { makeRng, hashString } from './rng.js';
import { PERSONALITY_NAMES, STRENGTH_NAMES } from './ai.js';
import { buildDeck } from './decks.js';
import { cardsOfType } from './cards/index.js';
import * as C from './constants.js';

export const BANDS = {
  'Extremely easy': { p: 0.8, range: [0.75, 0.85] },
  Easy: { p: 0.625, range: [0.6, 0.65] },
  'Just below': { p: 0.53, range: [0.51, 0.55] },
  Equal: { p: 0.5, range: [0.5, 0.5] },
  'Just above': { p: 0.47, range: [0.45, 0.49] },
  Hard: { p: 0.375, range: [0.35, 0.4] },
  'Extremely hard': { p: 0.25, range: [0.2, 0.3] },
};

// GDD 20.1 table, battles 1-15.
export const CYCLES = {
  quick: ['Just below', 'Just below', 'Just below', 'Just below', 'Just below', 'Just above', 'Just above', 'Just above',
    'Extremely hard', 'Extremely easy', 'Extremely easy', 'Just above', 'Just above', 'Just below', 'Hard'],
  competitive: ['Just below', 'Just above', 'Just above', 'Just below', 'Hard', 'Just above', 'Hard', 'Just above',
    'Extremely hard', 'Easy', 'Just below', 'Hard', 'Just above', 'Just below', 'Extremely hard'],
};
export const CYCLE_LENGTH = 15;

// Calibration curve: P(player wins) = 1 / (1 + exp(-K * (playerSkill - aiSkill))).
// K is the maximum-likelihood fit to decisive mirrored AI-vs-AI matches (same deck and
// personality, seats swapped, 120-turn cap): 0.4 v 0.2 won 13/20, 0.6 v 0.4 6/11,
// 0.9 v 0.7 5/9, 0.8 v 0.5 8/12, 1 v 0.5 7/10, 0.8 v 0.3 17/19. Pairings against skill 0
// saturate near 90% (failed openings cap any win rate) and are left out. It must be
// re-measured against human outcomes (GDD 20.3: recalibrate for deck matchup, seat and
// rules version), and again whenever the AI's evaluation changes.
export const CALIBRATION = { K: 2.8, minAi: 0, maxAi: 1 };

export function winProbability(playerSkill, aiSkill) {
  return 1 / (1 + Math.exp(-CALIBRATION.K * (playerSkill - aiSkill)));
}
// AI skill that gives the player win probability p.
export function aiSkillFor(playerSkill, p) {
  const raw = playerSkill - Math.log(p / (1 - p)) / CALIBRATION.K;
  const clamped = Math.max(CALIBRATION.minAi, Math.min(CALIBRATION.maxAi, raw));
  return { skill: clamped, shortfall: Math.abs(clamped - raw) > 1e-9 ? raw - clamped : 0 };
}

// ---------------------------------------------------------------------------
// Account record (stored on the account; the server owns it)
// ---------------------------------------------------------------------------
export function newAiRecord() {
  const est = () => Object.fromEntries(C.FORMAT_IDS.map((f) => [f, { s: 0.35, n: 0 }]));
  return {
    quick: { pos: 0, est: est() },
    competitive: { pos: 0, est: est() },
    recent: [],           // recent personalities and deck seeds (diversity)
    receipts: [],         // match ids that already advanced a cycle (idempotency)
    shortfalls: [],       // calibration shortfalls for analytics
  };
}

// Tutorial evidence seeds every estimate with low confidence (GDD 20.2).
export function seedFromTutorial(rec, quality /* 0..1 */) {
  const s = 0.2 + 0.35 * Math.max(0, Math.min(1, quality));
  for (const mode of ['quick', 'competitive']) for (const f of Object.keys(rec[mode].est)) rec[mode].est[f] = { s, n: 1 };
  return rec;
}

// Gradual update from one finished match against an opponent of known skill.
// outcome: 1 win, 0 loss, 0.5 draw. Learning is faster for new accounts (20.2) and
// casual experimentation in Quick Play moves Competitive only a little (20.17).
export function updateSkill(rec, mode, format, outcome, aiSkill) {
  const m = rec[mode];
  const e = m.est[format] || (m.est[format] = { s: 0.35, n: 0 });
  const expected = winProbability(e.s, aiSkill);
  const k = 0.16 / Math.sqrt(1 + e.n / 4) + 0.02;
  e.s = Math.max(0, Math.min(1.2, e.s + k * (outcome - expected)));
  e.n++;
  // shared evidence about fundamental competence: a small nudge to the other mode
  const other = rec[mode === 'quick' ? 'competitive' : 'quick'].est[format];
  if (other) other.s = Math.max(0, Math.min(1.2, other.s + k * 0.25 * (outcome - expected)));
  return e;
}

// Advance a cycle exactly once per eligible finalized encounter (20.8).
export function advanceCycle(rec, mode, matchId) {
  if (rec.receipts.includes(matchId)) return false;
  rec.receipts.push(matchId);
  if (rec.receipts.length > 50) rec.receipts.shift();
  rec[mode].pos = (rec[mode].pos + 1) % CYCLE_LENGTH;
  return true;
}

export function currentBand(rec, mode) {
  return CYCLES[mode][rec[mode].pos % CYCLE_LENGTH];
}

// ---------------------------------------------------------------------------
// Opponent selection
// ---------------------------------------------------------------------------
// Returns the frozen opponent for the next match (competence, deck and personality are
// locked at commitment, 20.1). seats: how many AI participants are needed, with their roles.
export function pickOpponents(rec, { mode = 'quick', format = '1v1', seed = 1, adaptive = true, fixedSkill = null } = {}) {
  const rand = makeRng(hashString(`opp:${seed}:${mode}:${format}:${rec ? rec[mode].pos : 0}`));
  const est = rec ? (rec[mode].est[format] || { s: 0.35, n: 0 }) : { s: 0.35, n: 0 };
  const band = adaptive && rec ? currentBand(rec, mode) : 'Equal';
  // Low confidence: prefer near-equal candidates (20.3).
  let target = BANDS[band].p;
  if (est.n < 3) target = 0.5 + (target - 0.5) * (0.4 + 0.2 * est.n);
  // Pick a probability inside the band, then the AI skill that achieves it.
  const [lo, hi] = BANDS[band].range;
  const pBand = lo + (hi - lo) * rand();
  const p = est.n < 3 ? target : pBand;
  const fit = fixedSkill != null ? { skill: fixedSkill, shortfall: 0 } : aiSkillFor(est.s, p);
  if (fit.shortfall && rec) {
    rec.shortfalls.push({ mode, format, band, wanted: +(fit.skill + fit.shortfall).toFixed(3), used: +fit.skill.toFixed(3) });
    if (rec.shortfalls.length > 30) rec.shortfalls.shift();
  }
  const fmt = C.FORMATS[format];
  const n = fmt.players - 1;
  const recent = rec ? rec.recent : [];
  const out = [];
  const usedNames = new Set();
  for (let i = 0; i < n; i++) {
    // In 2v2 the AI teammate plays near the player's level; opponents carry the band
    // (aggregate challenge across seats, 20.7).
    const teammate = format === '2v2' && i === 0;
    const skill = teammate ? Math.max(0.05, Math.min(1, est.s)) : fit.skill;
    const persona = pickPersona(rand, recent);
    const deckSeed = Math.floor(rand() * 2 ** 31);
    const profile = makeProfile(rand, usedNames);
    // Strengths and weaknesses vary independently of personality and overall skill (20.14/20.18).
    const style = STRENGTH_NAMES[Math.floor(rand() * STRENGTH_NAMES.length)];
    out.push({ persona, style, skill: +skill.toFixed(3), deckSeed, teammate, profile, ai: true });
    if (rec) { recent.push(persona); if (recent.length > 6) recent.shift(); }
  }
  return { band, target: p, playerSkill: est.s, confidence: est.n, opponents: out };
}

function pickPersona(rand, recent) {
  const opts = PERSONALITY_NAMES.filter((x) => !recent.slice(-3).includes(x));
  const list = opts.length ? opts : PERSONALITY_NAMES;
  return list[Math.floor(rand() * list.length)];
}

export function opponentDeck(o) {
  return buildDeck(makeRng(o.deckSeed), { personality: o.persona, skill: o.skill });
}

// ---------------------------------------------------------------------------
// Natural presentation (20.6). Fictional word lists; no real player names.
// ---------------------------------------------------------------------------
const NAME_A = ['moss', 'briar', 'ember', 'fen', 'hollow', 'thistle', 'acorn', 'rook', 'cinder', 'drizzle', 'bramble', 'quill',
  'murk', 'lantern', 'sorrel', 'nettle', 'wisp', 'tallow', 'gloam', 'hazel', 'fern', 'pebble', 'umber', 'willow', 'copper',
  'sable', 'tansy', 'juniper', 'marrow', 'puddle', 'button', 'clover', 'smoke', 'old', 'little', 'grim', 'sleepy', 'lucky'];
const NAME_B = ['fox', 'wren', 'toad', 'moth', 'stag', 'newt', 'crow', 'badger', 'hare', 'otter', 'beetle', 'owl', 'vole',
  'heron', 'lynx', 'shrew', 'kestrel', 'bat', 'mole', 'weasel', 'finch', 'salamander', 'tinker', 'warden', 'knot', 'root',
  'thorn', 'bell', 'kettle', 'stone', 'lamp', 'gear', 'cap', 'tail', 'paw', 'feather'];
const STYLES = [
  (a, b) => cap(a) + cap(b),
  (a, b) => `${a}_${b}`,
  (a, b, n) => `${cap(a)}${cap(b)}${n}`,
  (a, b, n) => `${a}${b}${n}`,
  (a, b) => `${cap(a)} ${cap(b)}`,
  (a, b, n) => `${b}.${a}${n % 100}`,
  (a, b) => `the${cap(a)}${cap(b)}`,
];
function cap(x) { return x[0].toUpperCase() + x.slice(1); }

export const PORTRAITS = ['🦊', '🦉', '🐸', '🦡', '🐇', '🦦', '🪲', '🦇', '🐺', '🦌', '🐿️', '🦔', '🐌', '🦎', '🐦‍⬛', '🍄', '🌿', '🕯️', '⚙️', '🌙'];
export const CARD_BACKS = ['knotwood', 'ember', 'moonlit', 'brass', 'mire', 'thorn'];

export function makeProfile(rand, used = new Set()) {
  let name;
  for (let i = 0; i < 20; i++) {
    const a = NAME_A[Math.floor(rand() * NAME_A.length)];
    const b = NAME_B[Math.floor(rand() * NAME_B.length)];
    const n = 1 + Math.floor(rand() * 998);
    name = STYLES[Math.floor(rand() * STYLES.length)](a, b, n);
    if (!used.has(name) && name.length <= 20) break;
  }
  used.add(name);
  return {
    name,
    portrait: PORTRAITS[Math.floor(rand() * PORTRAITS.length)],
    cardBack: CARD_BACKS[Math.floor(rand() * CARD_BACKS.length)],
    // Affiliation = featured Identity, faction and region (GDD 02.1), chosen as a preference.
    affiliation: featuredAffiliation(rand),
    participant: 'Computer-controlled', // disclosed in opponent and match details
  };
}

function featuredAffiliation(rand) {
  const ids = cardsOfType('Identity').filter((c) => c.rarity !== 'Infinite');
  const c = ids[Math.floor(rand() * ids.length)];
  return { identity: c.id, faction: c.faction, region: 'Knotwood Forest' };
}

// Practice / Custom: selectable difficulty labels map straight to policy skill.
export const PRACTICE_DIFFICULTY = { Beginner: 0.08, Easy: 0.25, Normal: 0.5, Hard: 0.75, Expert: 0.95 };

// Quick Play search behaviour (20.19) for the local/offline client: elapsed seconds before
// AI fill is allowed, by stage. The server uses the same table.
export const QUICK_SEARCH = [
  { upTo: 10, does: 'Prioritising closely matched players' },
  { upTo: 20, does: 'Broadening the skill range' },
  { upTo: 30, does: 'Searching a wider pool' },
  { upTo: 40, does: 'Filling remaining seats with computer-controlled opponents' },
];

// Search windows (20.19), shared by the game server's queue and the tests. Humans are matched
// as soon as suitable ones are waiting; the windows only say how far the search may widen
// and when computer fill may complete a match. Ratings are the queue's skill measure.
export const QUICK_FILL_AT = 30; // 30-40 s: fill remaining positions with calibrated AI
export function quickGap(wait) {
  if (wait < 10) return 100;                       // closely matched players
  if (wait < 20) return 100 + (wait - 10) * 15;    // gradually broaden
  if (wait < 30) return 250 + (wait - 20) * 25;    // a wider acceptable pool
  return Infinity;
}
// Competitive rank bands (working labels) with their proposed search windows in seconds.
export const COMPETITIVE_BANDS = [
  { name: 'Entry', upTo: 1150, window: [10, 60] },
  { name: 'Intermediate', upTo: 1350, window: [20, 90] },
  { name: 'Advanced', upTo: 1550, window: [30, 120] },
  { name: 'Elite', upTo: 1800, window: [45, 180] },
  { name: 'Highest ranked', upTo: Infinity, window: [60, 240] },
];
export const competitiveBand = (rating) => COMPETITIVE_BANDS.find((b) => rating < b.upTo) || COMPETITIVE_BANDS[COMPETITIVE_BANDS.length - 1];
// Close ratings first; the window widens across the band's search window, more slowly at higher ranks.
export function competitiveGap(rating, wait) {
  const [lo, hi] = competitiveBand(rating).window;
  return 150 + 450 * Math.max(0, Math.min(1, (wait - lo) / (hi - lo)));
}
// When computer fill may complete a match: Quick Play from 30 s. Competitive prefers human
// matches, then human/AI mixtures (from the middle of the band's window), then one human with
// AI (at its end). scale shortens every time alike (a server setting; 0 = immediately).
export function aiFillTimes(mode, rating, scale = 1) {
  if (mode !== 'competitive') return { mixed: QUICK_FILL_AT * scale, solo: QUICK_FILL_AT * scale };
  const [lo, hi] = competitiveBand(rating).window;
  return { mixed: ((lo + hi) / 2) * scale, solo: hi * scale };
}

// ---------------------------------------------------------------------------
// Competency profile (GDD 20.2): a private estimate per competency and format, kept next to
// the outcome-based skill estimate above. Evidence comes from what the player actually did,
// relative to the chances the match gave them; a competency the match gave no chance to show
// is left out rather than counted as poor (sparse evidence). Never shown or rewarded.
// These rates are a first approximation, to be recalibrated against measured play.
// ---------------------------------------------------------------------------
export const COMPETENCIES = ['deck', 'zones', 'infrastructure', 'housing', 'positioning', 'combat', 'resources', 'retaliation', 'synergy', 'counterplay', 'planning', 'adaptability'];
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const soft = (x, k) => (x <= 0 ? 0 : x / (x + k)); // 0..1, k is where it reaches one half

// sum: shared/progression.js summarizeMatch(). deckTypes: card types in the deck (0-7).
export function competencyEvidence(sum, { deckTypes = null } = {}) {
  const st = sum.stats || {}, F = sum.feats || {};
  const rounds = Math.max(1, sum.rounds || 1);
  const e = {};
  if (deckTypes != null) e.deck = clamp01(deckTypes / 7);
  if (rounds >= 2) e.zones = clamp01(((sum.maxLanes || st.maxLanes || 0) + 0.5 * (st.captures || 0)) / 3);
  if (st.builds > 0) e.infrastructure = clamp01((st.builds - 0.5 * (st.structLost || 0) + 0.5 * (st.rebuilds || 0)) / st.builds);
  if (rounds >= 2) e.housing = clamp01(soft(st.summons / rounds, 0.6) + 0.1 * Math.min(1, st.rehoused || 0));
  if (st.summons > 0 && (st.attacks > 0 || st.losses > 0)) e.positioning = clamp01(0.7 * (1 - st.losses / Math.max(st.summons, st.losses)) + 0.3 * soft(st.outOfReach || 0, 1));
  if (st.attacks > 0) e.combat = clamp01(0.5 * Math.min(1, st.kills / st.attacks * 2) + 0.5 * (st.dmgDealt / Math.max(1, st.dmgDealt + st.dmgTaken)));
  if (rounds >= 2) e.resources = clamp01(soft(((st.abilities || 0) + (st.equips || 0) + (st.consumables || 0)) / rounds, 0.8) + 0.1 * Math.min(1, st.exhausted || 0));
  if (st.retaliations > 0) e.retaliation = clamp01(0.5 + 0.5 * (st.retalKills || 0) / st.retaliations);
  if ((st.abilities || 0) + (st.chains || 0) > 0) e.synergy = clamp01(0.7 * soft((st.abilities || 0) / rounds, 0.8) + 0.3 * Math.min(1, st.chains || 0));
  if (st.responses > 0) e.counterplay = clamp01(0.4 + 0.3 * Math.min(1, st.perfectTiming || 0) + 0.3 * Math.min(1, (st.lethalSaves || 0) + soft(st.prevented || 0, 300)));
  if (rounds >= 3 && st.builds > 0) e.planning = clamp01(1 - (st.structLost || 0) / (st.builds + 1) + 0.15 * Math.min(1, st.lethalSaves || 0));
  if (F.odds || F.lastStand) e.adaptability = sum.won ? 0.9 : 0.55; // only matches that went against the player say anything here
  return e;
}
// Gradual update: faster while evidence is scarce, steadier once established (20.2).
export function updateCompetencies(rec, format, evidence) {
  rec.profile = rec.profile || {};
  const P = rec.profile[format] || (rec.profile[format] = {});
  for (const [k, v] of Object.entries(evidence)) {
    if (!COMPETENCIES.includes(k) || !Number.isFinite(v)) continue;
    const c = P[k] || (P[k] = { s: 0.5, n: 0 });
    const rate = Math.max(0.08, 1 / (c.n + 2));
    c.s = clamp01(c.s + rate * (v - c.s));
    c.n++;
  }
  return P;
}
// Confidence in a competency: 0 with no evidence, approaching 1 with many matches.
export const competencyConfidence = (c) => (c ? 1 - 1 / Math.sqrt(1 + c.n / 3) : 0);
