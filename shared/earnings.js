// Match earnings (GDD 13.6.3, 13.6.6, B.7, I.4): what an eligible completed match pays, in
// which currency, and the private contribution breakdown behind its performance bonus.
//
//   Quick Play         Fabric of Reality   75 participation + 50 × outcome + 0–50 performance
//   Competitive        Pieces of Godhead   60 + 40 × outcome + 0–40, plus 25% of the equivalent
//                                          Quick Play payout in Fabric of Reality
//   Weekly experiment  Condensed Context   70 + 0–60 (no outcome bonus), plus the same 25%
//   (official Custom)                      Fabric spillover; +40 for the first completion each week
//
// Outcome multiplier: victory or team win 1, draw 0.5, defeat 0; Free-for-All places 1, 0.6,
// 0.3, 0. It applies to the victory bonus only. Every component is floored. Performance =
// floor(maximum × score / 100). Rating never depends on any of this.
//
// The contribution score is the GDD's proposed normalization, score = min(100, floor(100 ×
// capped weighted contribution / target)). The weights, caps and targets below are provisional
// placeholders (I.4 leaves them open until the catalog is balanced), versioned so a match keeps
// the scoring it was settled under.

export const EARNINGS_VERSION = 1;
export const PAYOUT = {
  quick: { cur: 'fabric', base: 75, win: 50, perf: 50, spill: 0 },
  competitive: { cur: 'godhead', base: 60, win: 40, perf: 40, spill: 0.25 },
  experimental: { cur: 'context', base: 70, win: 0, perf: 60, spill: 0.25 },
};
export const FIRST_CLEAR = { context: 40, weeklyMax: 4 };
export const SPILL_CURRENCY = 'fabric';

// The eight presentation categories (I.4). Each validated consequence counts in one category,
// with a cap per repeat signature so repeating one thing stops paying; each category alone can
// reach the target, so no strategy has to play every card type.
export const CATEGORIES = {
  offense: { name: 'Offense', icon: '⚔️' },
  defense: { name: 'Defense', icon: '🛡️' },
  recovery: { name: 'Recovery', icon: '💚' },
  territory: { name: 'Territory', icon: '🚩' },
  infrastructure: { name: 'Infrastructure', icon: '🏛️' },
  enhancement: { name: 'Enhancement', icon: '✨' },
  tactical: { name: 'Tactical play', icon: '♟️' },
  support: { name: 'Support', icon: '🤝' },
};
// [statistic, category, weight per unit, at most this many units]
const EVENTS = [
  ['kills', 'offense', 4, 8], ['structKills', 'offense', 5, 4], ['dmgDealt', 'offense', 1 / 400, 20],
  ['retaliations', 'defense', 2, 8], ['retalKills', 'defense', 3, 4], ['lethalSaves', 'defense', 5, 3], ['prevented', 'defense', 1 / 150, 20],
  ['healed', 'recovery', 1 / 120, 25], ['rehoused', 'recovery', 3, 4],
  ['zones', 'territory', 3, 5], ['captures', 'territory', 5, 4], ['reclaims', 'territory', 4, 3],
  ['builds', 'infrastructure', 4, 5], ['rebuilds', 'infrastructure', 4, 3], ['summons', 'infrastructure', 1.5, 10],
  ['equips', 'enhancement', 4, 6],
  ['actions', 'tactical', 3, 6], ['events', 'tactical', 3, 5], ['responses', 'tactical', 3, 5], ['perfectTiming', 'tactical', 5, 2],
  ['helps', 'support', 4, 5], ['aids', 'support', 5, 4], ['consumables', 'support', 3, 5],
];
export const CATEGORY_CAP = 36;
export const TARGET = { '1v1': 36, '2v2': 30, ffa4: 32 };

export function contribution(sum) {
  const st = (sum && sum.stats) || {};
  const cats = Object.fromEntries(Object.keys(CATEGORIES).map((k) => [k, 0]));
  for (const [stat, cat, w, max] of EVENTS) cats[cat] += Math.min(max, Math.max(0, +st[stat] || 0)) * w;
  for (const k of Object.keys(cats)) cats[k] = Math.min(CATEGORY_CAP, Math.round(cats[k] * 10) / 10);
  const total = Object.values(cats).reduce((a, b) => a + b, 0);
  const target = TARGET[sum && sum.format] || TARGET['1v1'];
  return { score: Math.max(0, Math.min(100, Math.floor((100 * total) / target))), cats, total: Math.round(total * 10) / 10, target, v: EARNINGS_VERSION };
}

export function outcomeFactor(sum) {
  if (!sum || sum.noContest) return 0;
  if (sum.format === 'ffa4' && sum.placement) return [0, 1, 0.6, 0.3][sum.placement] || 0;
  if (sum.won) return 1;
  if (sum.draw) return 0.5;
  return 0;
}

// What a settled match pays: null when it pays nothing. `played` says the player took part
// (shared/progression.js participated()); a surrender, a voided match and a match the player
// never took part in pay nothing.
export function matchEarnings(sum, { played = true, firstClear = false } = {}) {
  const P = PAYOUT[sum && sum.mode];
  if (!P || sum.noContest || sum.surrendered || !played) return null;
  if (sum.mode !== 'experimental' && !sum.eligible) return null;
  const c = contribution(sum);
  const f = outcomeFactor(sum);
  const parts = { base: P.base, outcome: Math.floor(P.win * f), perf: Math.floor((P.perf * c.score) / 100) };
  const out = { mode: sum.mode, cur: P.cur, parts, amount: parts.base + parts.outcome + parts.perf, score: c.score, cats: c.cats, factor: f, v: EARNINGS_VERSION, spill: null, firstClear: 0 };
  if (P.spill) {
    // 25% of the equivalent Quick Play payout, floored on its own. Experiments are matches with
    // a result, so their real outcome counts.
    const Q = PAYOUT.quick;
    const qp = Q.base + Math.floor(Q.win * f) + Math.floor((Q.perf * c.score) / 100);
    out.spill = { cur: SPILL_CURRENCY, amount: Math.floor(qp * P.spill) };
  }
  if (sum.mode === 'experimental' && firstClear) out.firstClear = FIRST_CLEAR.context;
  return out;
}
// The currency bundle a settlement grants.
export function earningsBundle(e) {
  if (!e) return {};
  const r = { [e.cur]: e.amount + (e.firstClear || 0) };
  if (e.spill && e.spill.amount) r[e.spill.cur] = (r[e.spill.cur] || 0) + e.spill.amount;
  return r;
}
