// Headless AI-vs-AI simulation (GDD 20.18): match length, seat bias, skill separation,
// decision latency.
// Usage: node tests/simulate.js [matches=10] [format=1v1] [skillA=0.8] [skillB=0.3] [--mirror]
// --mirror gives every seat the same personality and deck so results isolate competence;
// the stronger policy alternates seats either way so seat order cancels out.

import { createMatch, Game } from '../shared/engine.js';
import { runAi, PERSONALITY_NAMES } from '../shared/ai.js';
import { buildDeck, deckToList } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';
import * as C from '../shared/constants.js';

export function playAiMatch(seed, { format = '1v1', skills = null, personas = null, verbose = false, turnCap = 160, mirror = false, custom = null, restrict = null } = {}) {
  const rand = makeRng(seed * 7 + 3);
  const n = C.FORMATS[format].players;
  const cfgs = [];
  const players = [];
  let shared = null;
  for (let i = 0; i < n; i++) {
    const persona = mirror && shared ? shared.persona : personas ? personas[i] : PERSONALITY_NAMES[Math.floor(rand() * PERSONALITY_NAMES.length)];
    const skill = skills ? skills[i] : 0.5;
    cfgs.push({ skill, persona, seed: seed * 31 + i });
    const deck = mirror && shared ? shared.deck : deckToList(buildDeck(rand, { personality: persona, skill: mirror ? 0.6 : skill, restrict }));
    if (mirror && !shared) shared = { persona, deck };
    players.push({ name: `${persona}-${i}`, deck, ai: { persona, skill } });
  }
  const s = createMatch({ seed, format, players, rules: custom ? { fixedSeats: true, custom } : { fixedSeats: true } });
  const G = new Game(s);
  let decisions = 0, ms = 0, worst = 0;
  while (!s.over && s.turn < turnCap) {
    const t0 = Date.now();
    const applied = runAi(G, (p) => cfgs[s.players[p].slot], 1);
    const dt = Date.now() - t0;
    ms += dt; decisions++; worst = Math.max(worst, dt);
    if (!applied.length) break;
    if (verbose && applied[0].rejected) console.log('rejected', JSON.stringify(applied[0].rejected));
  }
  return {
    seed, format, over: s.over, turns: s.turn, rounds: s.round, result: s.result,
    winners: s.result ? s.result.winners.map((i) => s.players[i].slot) : [],
    first: s.players[s.first].slot, decisions, avgMs: ms / Math.max(1, decisions), worstMs: worst,
    stats: s.stats,
  };
}

if (process.argv[1] && process.argv[1].endsWith('simulate.js')) {
  const args = process.argv.slice(2).filter((x) => !x.startsWith('--'));
  const mirror = process.argv.includes('--mirror');
  const N = Number(args[0] || 10);
  const format = args[1] || '1v1';
  const a = Number(args[2] || 0.8), b = Number(args[3] || 0.3);
  const n = C.FORMATS[format].players;
  const skillsFor = (i) => Array.from({ length: n }, (_, k) => ((k + i) % 2 === 0 ? a : b));
  const wins = { [a]: 0, [b]: 0 };
  let draws = 0, unfinished = 0, rounds = 0, firstWins = 0, decided = 0, avgMs = 0, worst = 0;
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const skills = skillsFor(i);
    // mirrored runs replay each seed with the seats swapped
    const r = playAiMatch(1000 + (mirror ? i >> 1 : i), { format, skills, mirror });
    rounds += r.rounds; avgMs += r.avgMs; worst = Math.max(worst, r.worstMs);
    if (!r.over) unfinished++;
    else if (r.result.draw || r.result.noContest) draws++;
    else { wins[skills[r.winners[0]]]++; decided++; if (r.winners.includes(r.first)) firstWins++; }
    console.log(`#${i} ${r.over ? (r.result.draw ? 'draw' : `won by skill ${skills[r.winners[0]]}`) : 'unfinished'} in ${r.rounds} rounds (${r.turns} turns), ${r.avgMs.toFixed(1)} ms/decision`);
  }
  console.log(`\n${format}${mirror ? ' mirror' : ''}: skill ${a} won ${wins[a]}, skill ${b} won ${wins[b]}, draws ${draws}, unfinished ${unfinished}`);
  console.log(`avg ${(rounds / N).toFixed(1)} rounds; first player won ${firstWins}/${decided}; ${(avgMs / N).toFixed(1)} ms/decision avg, worst ${worst} ms; total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
