// Automated Simulation for deck testing (GDD 7.4): the computer plays two deck lists against
// each other, many times, on the ordinary rules. Seats alternate so the first-player edge
// cancels out. The results are estimates from one computer policy, not predictions of how
// people will fare; the summary says so, with its sample size and rules version.
import * as C from './constants.js';
import { createMatch, Game } from './engine.js';
import { runAi } from './ai.js';

export const SIM_TURN_CAP = 160;
// The default round limit: without one, careful computer players can circle for a long time.
// Custom Game rule (GDD 6): after the last round, the most Lanes held wins.
export const SIM_ROUNDS = 20;
// job: { deckA, deckB (card ids), skill, personaA, personaB, seed, aFirst, rounds (0: none), turnCap }
export function playMatchup({ deckA, deckB, skill = 0.5, personaA = 'Generalist', personaB = 'Generalist', seed = 1, aFirst = true, rounds = SIM_ROUNDS, turnCap = SIM_TURN_CAP }) {
  const t0 = Date.now();
  const cfgs = [{ skill, persona: personaA, seed: (seed * 31 + 1) >>> 0 }, { skill, persona: personaB, seed: (seed * 31 + 2) >>> 0 }];
  const s = createMatch({ seed, format: '1v1', rules: { fixedSeats: true, firstSlot: aFirst ? 0 : 1, ...(rounds ? { custom: { rounds } } : {}) },
    players: [{ name: 'A', deck: deckA, ai: { skill, persona: personaA } }, { name: 'B', deck: deckB, ai: { skill, persona: personaB } }] });
  const G = new Game(s);
  while (!s.over && s.turn < turnCap) { if (!runAi(G, (p) => cfgs[p], 1).length) break; }
  const winners = s.over && s.result && !s.result.draw ? s.result.winners : [];
  return {
    seed, aFirst, over: !!s.over, draw: !!(s.over && s.result && (s.result.draw || s.result.noContest)),
    winner: winners.includes(0) ? 'A' : winners.includes(1) ? 'B' : null,
    rounds: s.round, turns: s.turn, ms: Date.now() - t0, reason: s.result ? s.result.reason || null : null,
  };
}
// The jobs for n matches: seeds from one base, seats alternating.
export function matchupJobs({ deckA, deckB, n = 10, skill = 0.5, personaA, personaB, seed = 1, rounds = SIM_ROUNDS }) {
  return Array.from({ length: n }, (_, i) => ({ deckA, deckB, skill, personaA, personaB, rounds, seed: (seed + i * 7919) >>> 0, aFirst: i % 2 === 0 }));
}
// Wilson score interval for a proportion (95%).
export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}
export function summarizeMatchups(results) {
  const n = results.length;
  const a = results.filter((r) => r.winner === 'A').length, b = results.filter((r) => r.winner === 'B').length;
  const draws = results.filter((r) => r.over && !r.winner).length, unfinished = results.filter((r) => !r.over).length;
  const decided = a + b;
  const firstWins = results.filter((r) => r.winner && (r.winner === 'A') === r.aFirst).length;
  const rounds = results.reduce((t, r) => t + r.rounds, 0);
  const [lo, hi] = wilson(a, decided);
  return { n, a, b, draws, unfinished, decided, rate: decided ? a / decided : null, lo, hi, firstWins, avgRounds: n ? rounds / n : 0, avgMs: n ? results.reduce((t, r) => t + r.ms, 0) / n : 0, rules: C.RULES_VERSION };
}
