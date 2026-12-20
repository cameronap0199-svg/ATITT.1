// GDD 20: calibration arithmetic, independent competence profiles, bounded decision time and
// private difficulty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, Game, viewFor } from '../shared/engine.js';
import { aiCommand, runAi, policy, STRENGTHS, STRENGTH_NAMES, AREAS } from '../shared/ai.js';
import { BANDS, CYCLES, pickOpponents, newAiRecord, quickGap, competitiveGap, competitiveBand, aiFillTimes, QUICK_FILL_AT } from '../shared/opponents.js';
import { buildDeck, deckToList } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';

test('20.3 the band midpoints over each cycle give the illustrative 51.7% and 44.8%', () => {
  const avg = (cycle) => cycle.reduce((t, b) => t + BANDS[b].p, 0) / cycle.length;
  assert.equal(+(avg(CYCLES.quick) * 100).toFixed(1), 51.7);
  assert.equal(+(avg(CYCLES.competitive) * 100).toFixed(1), 44.8);
});

test('20.14 / 20.18 competence profiles: strengths and weaknesses at an equal overall level', () => {
  for (const name of STRENGTH_NAMES) {
    const pol = policy({ skill: 0.5, style: name });
    const mean = AREAS.reduce((t, a) => t + pol.areas[a], 0) / AREAS.length;
    assert.ok(Math.abs(mean - 0.5) < 1e-9, `${name}: equivalent overall competence`);
  }
  const duel = policy({ skill: 0.5, style: 'Duelist' }).areas;
  assert.ok(duel.combat > duel.territory, 'strong combat, weak territory');
  const eng = policy({ skill: 0.5, style: 'Engineer' });
  assert.ok(eng.areas.infrastructure > eng.areas.resources, 'strong infrastructure, weak MP');
  assert.ok(eng.w.keepMp < policy({ skill: 0.5 }).w.keepMp, 'weak MP sense spends MP more freely');
  const sch = policy({ skill: 0.5, style: 'Schemer' });
  assert.ok(sch.areas.synergy > sch.areas.positioning, 'strong synergy, weak positioning');
  assert.ok(sch.w.aggression > policy({ skill: 0.5 }).w.aggression, 'and overaggressive');
  assert.equal(STRENGTHS.Duelist.label, 'Strong combat, weak territory');
});

test('20.5 / 20.18 every opponent carries a style, and styles vary across selections', () => {
  const rec = newAiRecord();
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) for (const o of pickOpponents(rec, { seed, format: 'ffa4' }).opponents) { assert.ok(STRENGTH_NAMES.includes(o.style)); seen.add(o.style); }
  assert.ok(seen.size >= 4, [...seen].join());
});

function duelState(seed) {
  const rand = makeRng(seed);
  return createMatch({
    seed, format: '1v1',
    players: [0, 1].map((i) => ({ name: 'P' + i, deck: deckToList(buildDeck(rand, { personality: 'Generalist', skill: 0.6 })), ai: { skill: 0.6 } })),
    rules: { fixedSeats: true },
  });
}

test('20.18 every style plays complete legal turns in a real match', () => {
  for (const [i, style] of STRENGTH_NAMES.entries()) {
    const G = new Game(duelState(30 + i));
    let rejected = 0, applied = 0;
    while (!G.s.over && G.s.round <= 5) {
      const r = runAi(G, (p) => ({ skill: 0.55, persona: 'Generalist', style, seed: 9 + p }), 1);
      if (!r.length) break;
      applied++; if (r[0].rejected) rejected++;
    }
    assert.ok(applied > 20 || G.s.over, `${style} acted`);
    assert.ok(rejected / applied < 0.1, `${style}: ${rejected} of ${applied} commands needed a fallback`);
    assert.ok(G.s.round > 3 || G.s.over, `${style} progressed through the turns`);
  }
});

test('20.10 a decision is returned within its time bound, with a legal command', () => {
  const G = new Game(duelState(77));
  // Play a few rounds so the board has pieces to search over.
  while (!G.s.over && G.s.round <= 4) if (!runAi(G, () => ({ skill: 0.9, seed: 3 }), 1).length) break;
  const d = G.decision();
  assert.ok(d, 'someone has a decision');
  const t0 = Date.now();
  const cmd = aiCommand(G.s, d.p, { skill: 1, seed: 4, timeMs: 5 });
  const took = Date.now() - t0;
  assert.ok(cmd, 'a command');
  assert.ok(took < 1500, `took ${took} ms`);
  const before = G.s.ver;
  const r = G.act(d.p, cmd);
  assert.ok(r.ok || ['pass', 'endTurn', 'retaliate', 'finish'].includes(cmd.t), JSON.stringify(r));
  assert.ok(G.s.ver !== before || !r.ok);
});

test('20.6 seat views disclose computer control but not difficulty, personality or style', () => {
  const s = createMatch({
    seed: 3, format: '1v1',
    players: [{ name: 'Human', deck: deckToList(buildDeck(makeRng(1), {})) }, { name: 'mossfox', deck: deckToList(buildDeck(makeRng(2), {})), ai: { skill: 0.71, persona: 'Aggressor', style: 'Duelist', seed: 5 } }],
    rules: { fixedSeats: true },
  });
  for (const v of [viewFor(s, 0), viewFor(s, null, true)]) {
    assert.deepEqual(v.players[1].ai, { computer: true });
    assert.ok(!JSON.stringify(v.players[1]).includes('Duelist'));
    assert.ok(!JSON.stringify(v.players[1]).includes('0.71'));
  }
});

test('20.19 search windows: Quick Play stages, rank-band windows, mixtures before solo AI fill', () => {
  // Quick Play: close skill first, broadening by stage, any compatible player from 30 s.
  assert.ok(quickGap(5) < quickGap(15) && quickGap(15) < quickGap(25));
  assert.equal(quickGap(31), Infinity);
  assert.deepEqual(aiFillTimes('quick', 1000), { mixed: QUICK_FILL_AT, solo: QUICK_FILL_AT });
  assert.equal(QUICK_FILL_AT, 30);
  // Competitive: higher ranks search longer before widening and before computer fill.
  assert.equal(competitiveBand(1000).name, 'Entry');
  assert.equal(competitiveBand(2000).name, 'Highest ranked');
  assert.ok(competitiveGap(2000, 30) < competitiveGap(1000, 30), 'a high rank keeps a narrower window at the same wait');
  const entry = aiFillTimes('competitive', 1000), top = aiFillTimes('competitive', 2000);
  assert.deepEqual(entry, { mixed: 35, solo: 60 });
  assert.deepEqual(top, { mixed: 150, solo: 240 });
  assert.ok(entry.mixed < entry.solo, 'human/AI mixtures come before one human with AI');
  assert.deepEqual(aiFillTimes('competitive', 2000, 0), { mixed: 0, solo: 0 }, 'a server setting of 0 fills at once');
});
