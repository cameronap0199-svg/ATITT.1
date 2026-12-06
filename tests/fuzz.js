// Rules fuzzer: plays matches with a random legal-command policy across all three
// formats and checks engine invariants after every accepted command.
// Usage: node tests/fuzz.js [matches=30] [seed=1]

import { createMatch, Game, tileKey, keyXY } from '../shared/engine.js';
import { buildDeck, deckToList, PERSONALITIES } from '../shared/decks.js';
import { makeRng } from '../shared/rng.js';
import * as FX from '../shared/effects.js';
import * as C from '../shared/constants.js';

process.env.RULES_DEBUG = process.env.RULES_DEBUG || '1';

export function randomTargets(G, specs, ctx, rand) {
  const out = [];
  for (const sp of specs || []) {
    const c = FX.candidates(G, sp, ctx, out);
    if (!c.length) return null;
    out.push(c[Math.floor(rand() * c.length)]);
  }
  return out;
}

export function randomCommand(G, p, rand) {
  const s = G.s;
  const d = G.decision();
  if (!d) return null;
  if (d.kind === 'retaliate') return { t: 'retaliate', yes: rand() < 0.7 };
  if (d.kind === 'response') {
    const opts = G.responseOptions(p);
    if (opts.length && rand() < 0.35) {
      const o = opts[Math.floor(rand() * opts.length)];
      if (o.kind === 'card') {
        const def = G.def(o.cardId);
        const t = randomTargets(G, def.play.targets, { p }, rand);
        if (t) return { t: 'play', card: o.card, targets: t };
      } else if (o.kind === 'consume') {
        const u = G.unit(o.unit);
        const def = G.def(s.inst[u.cons].cardId);
        const t = randomTargets(G, def.use.targets, { p, self: u, bearer: u }, rand);
        if (t) return { t: 'consume', unit: o.unit, targets: t };
      } else if (o.kind === 'ability') {
        const u = G.unit(o.unit);
        const ab = G.abilityByKey(u, o.key);
        const t = randomTargets(G, ab.targets, { p, self: u }, rand);
        if (t) return { t: 'ability', unit: o.unit, key: o.key, targets: t };
      }
    }
    return { t: 'pass' };
  }
  // Own turn.
  const P = s.players[p];
  const cmds = [];
  for (const iid of P.hand) {
    const def = G.def(s.inst[iid].cardId);
    if (G.whyNot(p, iid)) continue;
    if (def.type === 'Zone') { const ls = G.zoneLanes(p); if (ls.length) cmds.push({ t: 'zone', card: iid, lane: ls[Math.floor(rand() * ls.length)] }); }
    if (def.type === 'Structure') { const ts = G.buildTiles(p); if (ts.length) cmds.push({ t: 'build', card: iid, tile: ts[Math.floor(rand() * ts.length)] }); }
    if (def.type === 'Identity') {
      const opts = G.summonOptions(p);
      if (opts.length) { const o = opts[Math.floor(rand() * opts.length)]; cmds.push({ t: 'summon', card: iid, struct: o.struct, tile: o.tiles[Math.floor(rand() * o.tiles.length)] }); }
    }
    if (def.type === 'Equipment' || def.type === 'Consumable') { const us = G.attachTargets(p, iid); if (us.length) cmds.push({ t: 'attach', card: iid, unit: us[Math.floor(rand() * us.length)] }); }
    if (def.type === 'Action' || def.type === 'Event') {
      const t = randomTargets(G, def.play.targets, { p }, rand);
      if (t) cmds.push({ t: 'play', card: iid, targets: t });
    }
  }
  if (s.phase === 'combat' || s.phase === 'equip' || s.phase === 'summon' || s.phase === 'build' || s.phase === 'zone') {
    for (const u of G.unitsOf(p)) {
      if (u.actState === 'done') continue;
      if (u.steps) {
        const n = G.tilesWithin(u, 1).filter((t) => !G.occupied(t.x, t.y));
        if (n.length) cmds.push({ t: 'step', unit: u.iid, to: n[Math.floor(rand() * n.length)] });
      }
      if (!u.moved && !u.combat) {
        const here = tileKey(u.x, u.y);
        const reach = [...G.reachFor(u).keys()].filter((k) => k !== here);
        if (reach.length) cmds.push({ t: 'move', unit: u.iid, to: keyXY(reach[Math.floor(rand() * reach.length)]) });
      }
      const tg = G.attackTargets(u);
      if (tg.length) cmds.push({ t: 'attack', unit: u.iid, target: tg[Math.floor(rand() * tg.length)] });
      for (const a of G.abilityList(u)) {
        const t = randomTargets(G, a.ab.targets, { p, self: u }, rand);
        if (t) cmds.push({ t: 'ability', unit: u.iid, key: a.key, targets: t });
      }
      if (u.cons) {
        const def = G.def(s.inst[u.cons].cardId);
        if (def.use) { const t = randomTargets(G, def.use.targets, { p, self: u, bearer: u }, rand); if (t) cmds.push({ t: 'consume', unit: u.iid, targets: t }); }
      }
      if (rand() < 0.1) cmds.push({ t: 'finish', unit: u.iid });
    }
  }
  if (rand() < 0.08 || !cmds.length) {
    const discard = P.hand.filter(() => rand() < 0.15);
    return { t: 'endTurn', discard };
  }
  if (rand() < 0.05) return { t: 'advance' };
  return cmds[Math.floor(rand() * cmds.length)];
}

export function checkInvariants(G) {
  const s = G.s;
  const errs = [];
  const seen = new Map();
  for (const e of [...G.allUnits(), ...G.allStructs()]) {
    const k = e.x + ',' + e.y;
    if (seen.has(k)) errs.push(`two entities on ${k}`);
    seen.set(k, e);
    if (!G.topo.onBoard(e.x, e.y)) errs.push(`${e.iid} off board`);
    if (e.kind === 'struct' && G.isVoid(e.x, e.y)) errs.push('structure in Void');
  }
  for (const st of G.allStructs()) if (G.housed(st).length > G.capacity(st)) errs.push(`${G.cname(st)} over capacity`);
  for (const u of G.allUnits()) {
    if (u.house && !G.struct(u.house)) errs.push(`${G.cname(u)} housed in missing structure`);
    if (u.mpSpent < 0 || u.apUsed < 0) errs.push('negative spend');
  }
  // every card instance lives in exactly one place
  const where = new Map();
  const put = (iid, loc) => { if (iid == null) return; if (where.has(iid)) errs.push(`instance ${iid} in ${where.get(iid)} and ${loc}`); where.set(iid, loc); };
  s.players.forEach((P, i) => { P.hand.forEach((x) => put(x, 'hand' + i)); P.deck.forEach((x) => put(x, 'deck' + i)); P.discard.forEach((x) => put(x, 'discard' + i)); });
  for (const u of G.allUnits()) { if (!u.token) put(u.iid, 'field'); put(u.eq, 'eq'); put(u.cons, 'cons'); }
  for (const st of G.allStructs()) put(st.iid, 'struct');
  for (const l of Object.values(s.lanes)) if (l.zone) put(l.zone.iid, 'zone');
  for (const ev of s.events) put(ev.iid, 'event');
  for (const it of s.stack) if (it.card) put(it.card, 'stack');
  for (const P of s.players) if (P.hand.length > C.HAND_SIZE + 3) errs.push(`hand overflow ${P.hand.length}`);
  return errs;
}

export function runMatch(seed, format = '1v1', { maxCmds = 6000, verbose = false } = {}) {
  const rand = makeRng(seed);
  const n = C.FORMATS[format].players;
  const players = [];
  for (let i = 0; i < n; i++) {
    const deck = buildDeck(rand, { personality: PERSONALITIES[Math.floor(rand() * PERSONALITIES.length)], skill: rand() });
    players.push({ name: 'P' + i, deck: deckToList(deck) });
  }
  const s = createMatch({ seed, format, players });
  const G = new Game(s);
  let cmds = 0, rejected = 0;
  const errors = [];
  while (!s.over && cmds < maxCmds) {
    if (s.turn > C.SIM_TURN_GUARD) break;
    const d = G.decision();
    const cmd = randomCommand(G, d.p, rand);
    if (!cmd) break;
    const before = s.log.length;
    const r = G.act(d.p, cmd);
    cmds++;
    if (!r.ok) {
      rejected++;
      if (r.code === 'error') errors.push(`${JSON.stringify(cmd)} -> ${r.msg}`);
      if (rejected > 4000) break;
      // fall back so the match keeps moving
      if (d.kind === 'turn') G.act(d.p, { t: 'endTurn' });
      else if (d.kind === 'response') G.act(d.p, { t: 'pass' });
      else if (d.kind === 'retaliate') G.act(d.p, { t: 'retaliate', yes: false });
      continue;
    }
    for (const l of s.log.slice(before)) if (l.kind === 'error') errors.push(l.text);
    const inv = checkInvariants(G);
    if (inv.length) { errors.push(`after ${JSON.stringify(cmd)}: ${inv.join('; ')}`); break; }
    if (errors.length > 5) break;
  }
  return { over: s.over, turn: s.turn, result: s.result, cmds, rejected, errors };
}

if (process.argv[1] && process.argv[1].endsWith('fuzz.js')) {
  const N = Number(process.argv[2] || 30);
  const seed0 = Number(process.argv[3] || 1);
  let bad = 0, finished = 0, turns = 0;
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const format = C.FORMAT_IDS[i % 3];
    const r = runMatch(seed0 + i, format);
    turns += r.turn;
    if (r.over) finished++;
    if (r.errors.length) { bad++; console.log(`seed ${seed0 + i} ${format}:`, r.errors.slice(0, 3).join('\n  ')); }
  }
  console.log(`${N} matches, ${finished} finished, avg ${Math.round(turns / N)} turns, ${bad} with errors, ${Date.now() - t0} ms`);
  process.exit(bad ? 1 : 0);
}
