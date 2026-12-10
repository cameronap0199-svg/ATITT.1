// Tactical Trials: replay every recorded difficulty simulation and print the table that
// shared/trials.js keeps (GDD 13.5.5: difficulty is estimated by simulation).
// Usage: node tests/trials-sim.js [trialId …]
import { TRIALS, estimateTrial, simStars, SIM } from '../shared/trials.js';

const only = process.argv.slice(2);
let changed = 0;
console.log(`Computer playtests: ${SIM.runs} runs per trial at skill ${SIM.skill}.`);
for (const T of TRIALS.filter((t) => !only.length || only.includes(t.id))) {
  const t0 = Date.now();
  const e = estimateTrial(T);
  const same = e.outcomes === T.sim;
  if (!same) changed++;
  console.log(`${T.id.padEnd(10)} ${e.outcomes}  ${e.clears}/${e.runs} cleared → ${simStars(e.outcomes)}★ (published ${T.stars}★)${same ? '' : `  ⚠ recorded ${T.sim}`}  ${Date.now() - t0} ms`);
}
if (changed) { console.log(`\n${changed} trial(s) no longer match their recorded simulations: update sim (and witness) in shared/trials.js.`); process.exitCode = 1; }
