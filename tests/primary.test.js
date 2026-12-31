// Set 1 primary abilities on the real engine: attacking abilities (declared as attacks, with
// retaliation and SP bonuses), reactions with an MP cost, choices for the opponent, ranges and
// relays, and the new effects (lateral shove, Plane lock, execute, follow-up attacks, redirect).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as SB from '../shared/sandbox.js';
import { Game } from '../shared/engine.js';
import { findCard, findTraining, cardsOfType, validateCards } from '../shared/cards/index.js';
import { PRIMARY } from '../shared/cards/primary.js';

const id = (n) => { const c = findCard(n) || cardsOfType('Identity').find((x) => x.design && x.design.id === n); assert.ok(c, 'missing ' + n); return c.id; };
const lastStrike = (G) => [...G.s.ev].reverse().find((e) => e.t === 'strike');
function scene(units, { hands = [[], []], zones = [] } = {}) {
  const sb = SB.blankSandbox();
  sb.fill = 'none';
  for (const z of zones) assert.equal(SB.placeZone(sb, z.lane, z.owner, id(z.card)), null);
  for (const u of units) assert.equal(SB.placeUnit(sb, u.x, u.y, u.owner || 0, id(u.card)), null);
  sb.hands = hands.map((h) => h.map(id));
  const r = SB.checkSandbox(sb);
  assert.ok(r.ok, r.error);
  const G = new Game(r.state);
  return { G, at: (x, y) => G.allUnits().find((u) => u.x === x && u.y === y) };
}
const use = (G, u, targets, key = 'a0') => G.act(u.owner, { t: 'ability', unit: u.iid, key, targets });
function settle(G, yes = false) {
  for (let i = 0; i < 20; i++) {
    const d = G.decision();
    if (!d || d.kind === 'turn') return;
    G.act(d.p, d.kind === 'retaliate' ? { t: 'retaliate', yes } : { t: 'pass' });
  }
}

test('every Set 1 Identity has its primary ability; the training cast keeps its own', () => {
  assert.deepEqual(validateCards(), []);
  const ids = cardsOfType('Identity').filter((c) => c.design);
  assert.equal(Object.keys(PRIMARY).length, 85);
  for (const c of ids) {
    const key = c.design.placeholder ? c.design.id : c.name;
    assert.ok(PRIMARY[key], c.name);
    assert.deepEqual(c.abilities.map((a) => a.name), PRIMARY[key].map((a) => a.name), c.name);
  }
  assert.equal(findCard('Klik').abilities[0].name, 'No Awareness');
  assert.equal(findTraining('Klik').abilities[0].name, 'Klik-Klak');
  // the placeholder slots keep their borrowed name and art, with the designer's ability
  const kwf150 = ids.find((c) => c.design.id === 'KWF-150');
  assert.equal(kwf150.abilities[0].name, 'Emergency Conversion');
  // basic attacks still cost 2 MP
  const { G, at } = scene([{ card: 'Gär-Gär', x: 18, y: 20 }]);
  assert.equal(G.attackCost(at(18, 20)), 2);
});

test('an attacking ability is declared as an attack: the target may retaliate, simultaneously', () => {
  const { G, at } = scene([{ card: 'Gär-Gär', x: 18, y: 20 }, { card: 'Turog', x: 18, y: 19, owner: 1 }]);
  const a = at(18, 20), b = at(18, 19);
  const [ab0, bb0] = [G.curBp(a), G.curBp(b)];
  assert.ok(use(G, a, [{ u: b.iid }]).ok);
  assert.deepEqual(G.decision(), { p: 1, kind: 'retaliate' }, 'the defender is asked');
  settle(G, true);
  assert.equal(bb0 - G.curBp(b), G.stat(a, 'sp'), 'Kick Back deals SP');
  assert.equal(ab0 - G.curBp(a), G.stat(b, 'sp'), 'and the retaliation lands');
  assert.equal(b.y, 18, 'then pushes the target 1 tile');
  assert.equal(G.curMp(a), G.stat(a, 'mp') - 3);
});

test('Submerged Ambush and Target Acquisition cannot be retaliated against when their condition holds', () => {
  const { G, at } = scene([{ card: 'KWF-147', x: 18, y: 20 }, { card: 'Turog', x: 18, y: 19, owner: 1 }]);
  const a = at(18, 20), b = at(18, 19);
  b.lastActMoved = false;
  assert.ok(use(G, a, [{ u: b.iid }]).ok);
  assert.notEqual((G.decision() || {}).kind, 'retaliate');
  // Submerged Ambush: retaliation is offered outside Water, not inside it
  const dry = scene([{ card: 'Turog Glider', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
  use(dry.G, dry.at(18, 21), [{ u: dry.at(18, 20).iid }]);
  assert.equal(dry.G.decision().kind, 'retaliate');
  const wet = scene([{ card: 'Turog Glider', x: 18, y: 30 }, { card: 'Turog', x: 18, y: 29, owner: 1 }], { zones: [{ lane: 'S1', owner: 0, card: 'Patience At The Pond' }] });
  assert.ok(wet.G.laneElements('S1').includes('Water'));
  assert.ok(use(wet.G, wet.at(18, 30), [{ u: wet.at(18, 29).iid }]).ok);
  assert.notEqual((wet.G.decision() || {}).kind, 'retaliate');
});

test('SP bonuses: Relentless Pecking on a second use, Cruel Instinct on 0 MP, Bitter Flap 2× SP', () => {
  {
    const { G, at } = scene([{ card: 'Gär-Gär Pecker', x: 18, y: 20 }, { card: 'Tahmelk', x: 18, y: 19, owner: 1 }]);
    const a = at(18, 20), b = at(18, 19); a.mpBonus = 5; G.dirty();
    const sp = G.stat(a, 'sp'), extra = Math.round(G.printed(a, 'sp') * 0.5);
    let bp = G.curBp(b);
    use(G, a, [{ u: b.iid }]); settle(G);
    assert.equal(bp - G.curBp(b), sp); bp = G.curBp(b);
    use(G, a, [{ u: b.iid }]); settle(G);
    assert.equal(bp - G.curBp(b), sp + extra, 'the second peck this activation adds 50% printed SP');
  }
  {
    const { G, at } = scene([{ card: 'Cizar', x: 18, y: 20 }, { card: 'Tahmelk', x: 18, y: 19, owner: 1 }]);
    const a = at(18, 20), b = at(18, 19); b.mpSpent = G.stat(b, 'mp'); G.dirty();
    use(G, a, [{ u: b.iid }]); settle(G);
    assert.equal(lastStrike(G).amount, G.stat(a, 'sp') + Math.round(G.printed(a, 'sp') * 0.5));
  }
  {
    const { G, at } = scene([{ card: 'Agowl', x: 18, y: 20 }, { card: 'Turog', x: 18, y: 19, owner: 1 }]);
    const a = at(18, 20), b = at(18, 19), bp = G.curBp(b);
    use(G, a, [{ u: b.iid }]); settle(G);
    assert.equal(bp - G.curBp(b), 2 * G.stat(a, 'sp'));
    assert.equal(a.dmg, 100, 'it takes 100 damage itself');
  }
});

test('movement abilities: Unstoppable Headbutt, Mystery Mist, Rampaging Charge, Lateral Excavation', () => {
  {
    const { G, at } = scene([{ card: 'Tahmosaurus', x: 18, y: 22 }, { card: 'Turog', x: 18, y: 19, owner: 1 }]);
    const a = at(18, 22), b = at(18, 19);
    assert.ok(use(G, a, [{ u: b.iid }]).ok); settle(G);
    assert.deepEqual([a.x, a.y, b.x, b.y], [18, 20, 18, 18], 'charges 2, strikes, pushes 1');
  }
  {
    const { G, at } = scene([{ card: 'Vadepor', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 19, owner: 1 }]);
    const a = at(18, 21), b = at(18, 19);
    use(G, a, [{ u: b.iid }]); settle(G);
    assert.deepEqual([a.x, a.y, b.x, b.y], [18, 19, 18, 21], 'swaps places');
    assert.equal(G.apLeft(a), 4, 'with 4 AP to move');
  }
  {
    const { G, at } = scene([{ card: 'Bull Hidaglo', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
    const a = at(18, 21), b = at(18, 20);
    use(G, a, [{ u: b.iid }]); settle(G);
    assert.deepEqual([a.x, a.y, b.x, b.y], [18, 20, 18, 19], 'follows into the vacated tile');
  }
  {
    const { G, at } = scene([{ card: 'MO.L3', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
    const b = at(18, 20);
    use(G, at(18, 21), [{ u: b.iid }]); settle(G);
    assert.equal(b.y, 20, 'sideways: the same row');
    assert.equal(Math.abs(b.x - 18), 2);
  }
});

test('Soundwave pierces a line; Divine Command makes other Cizars strike; Against All Odds strikes twice', () => {
  {
    const { G, at } = scene([{ card: 'Grobbler', x: 18, y: 22 }, { card: 'Turog', x: 18, y: 21, owner: 1 }, { card: 'Gooz', x: 18, y: 20, owner: 1 }]);
    const b = at(18, 21), c = at(18, 20), [bb, cb] = [G.curBp(b), G.curBp(c)];
    use(G, at(18, 22), [{ u: b.iid }]); settle(G);
    assert.ok(G.curBp(b) < bb && G.curBp(c) < cb);
  }
  {
    const { G, at } = scene([{ card: 'King Cizar', x: 18, y: 21 }, { card: 'Grand Garden Cizar', x: 19, y: 21 }, { card: 'Gär-Gär', x: 17, y: 21 }, { card: 'Tahmelk', x: 18, y: 20, owner: 1 }]);
    const g = at(19, 21), t = at(18, 20);
    t.dmg = -5000; G.dirty(); // sturdy enough to see both strikes
    const mp = G.curMp(g);
    use(G, at(18, 21), [{ u: t.iid }]); settle(G);
    assert.equal(G.curMp(g), mp - 2, 'the Cizar pays its own attack');
    assert.ok(G.s.log.some((l) => /Grand Garden Cizar attacks Tahmelk at Divine Command/.test(l.text)));
    assert.ok(!G.s.log.some((l) => /Gär-Gär attacks/.test(l.text)), 'only Cizars answer');
  }
  {
    const { G, at } = scene([{ card: 'Brandon and Cody - Kids From The Unknown', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
    const a = at(18, 21), b = at(18, 20), bp = G.curBp(b);
    assert.ok(use(G, a, [{ u: b.iid }, { u: b.iid }]).ok, 'the same target twice');
    settle(G);
    assert.equal(bp - G.curBp(b), 2 * G.stat(a, 'sp'));
  }
});

test('reactions pay their MP: Don\'t Look Away, Sinking Soil, Guardian\'s Devotion, Disturbed Slumber', () => {
  {
    const { G, at } = scene([{ card: 'Gär-Gär', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }, { card: 'Catarabbit', x: 20, y: 19, owner: 1 }]);
    const a = at(18, 21), c = at(20, 19), bp = G.curBp(a);
    G.act(0, { t: 'attack', unit: a.iid, target: { u: at(18, 20).iid } }); settle(G);
    assert.equal(G.curMp(c), G.stat(c, 'mp') - 3);
    assert.equal(bp - G.curBp(a), G.stat(c, 'sp'), 'it closes in and strikes the attacker');
  }
  {
    const { G, at } = scene([{ card: 'Gär-Gär', x: 18, y: 22 }, { card: 'Fossyell', x: 18, y: 19, owner: 1 }]);
    const a = at(18, 22), f = at(18, 19), bp = G.curBp(a);
    assert.ok(G.act(0, { t: 'move', unit: a.iid, to: { x: 18, y: 20 } }).ok); settle(G);
    assert.equal(bp - G.curBp(a), G.stat(f, 'sp'));
    assert.equal(G.apLeft(a), 0, 'its movement ends');
  }
  {
    const { G, at } = scene([{ card: 'Gär-Gär', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }, { card: 'Rewolf and Flower - Guardian of Orphans', x: 19, y: 20, owner: 1 }]);
    const b = at(18, 20), g = at(19, 20), [bb, gb] = [G.curBp(b), G.curBp(g)];
    G.act(0, { t: 'attack', unit: at(18, 21).iid, target: { u: b.iid } }); settle(G);
    assert.equal(G.curBp(b), bb, 'the ally is spared');
    assert.equal(gb - G.curBp(g), G.stat(at(18, 21), 'sp'));
    assert.equal(G.curMp(g), G.stat(g, 'mp') - 2);
  }
  {
    const { G, at } = scene([{ card: 'Gär-Gär', x: 18, y: 21 }, { card: 'Mukmander', x: 18, y: 20, owner: 1 }]);
    const m = at(18, 20), a = at(18, 21);
    m.lastActMoved = true;
    const cost = G.retaliationCost(m);
    m.lastActMoved = false;
    assert.equal(G.retaliationCost(m), cost + 1, '3 MP to retaliate after resting');
    assert.equal(G.retalBonus(m, a), Math.round(G.printed(m, 'sp') * 0.5), 'for 150% SP');
  }
});

test('choices for the opponent: Riddle of Misfortune and A Helping Hand', () => {
  {
    const { G, at } = scene([{ card: 'Treebark', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }], { hands: [[], ['Gooz', 'Cizar']] });
    const b = at(18, 20), bp = G.curBp(b);
    assert.ok(use(G, at(18, 21), [{ u: b.iid }]).ok);
    assert.deepEqual(G.decision(), { p: 1, kind: 'retaliate', choice: true });
    G.act(1, { t: 'retaliate', yes: true }); settle(G);
    assert.equal(G.s.players[1].hand.length, 1, 'a card is discarded');
    assert.equal(G.curBp(b), bp, 'and the Identity is spared');
  }
  {
    const { G, at } = scene([{ card: 'Treebark', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
    const b = at(18, 20), bp = G.curBp(b);
    use(G, at(18, 21), [{ u: b.iid }]);
    assert.notEqual((G.decision() || {}).kind, 'retaliate', 'an empty hand cannot discard: no choice is asked');
    settle(G);
    assert.ok(G.curBp(b) < bp);
  }
  {
    const { G, at } = scene([{ card: 'Speyeder', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
    const b = at(18, 20), bp = G.curBp(b), mp = G.curMp(b);
    use(G, at(18, 21), [{ u: b.iid }]);
    G.act(1, { t: 'retaliate', yes: true }); settle(G);
    assert.equal(G.curBp(b), bp);
    assert.equal(G.curMp(b), mp - 1, 'refusing costs 1 MP');
  }
});

test('range: Control Network relays through a Knot-Bot; Extended Reach adds 2 RP', () => {
  const { G, at } = scene([{ card: 'Dr. Knotwood - The Last Man of Science', x: 18, y: 24 }, { card: 'TRT-L', x: 18, y: 22 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
  const a = at(18, 24), b = at(18, 20), bp = G.curBp(b);
  assert.ok(G.stat(a, 'rp') < 4);
  assert.ok(use(G, a, [{ u: b.iid }]).ok); settle(G);
  assert.ok(G.curBp(b) < bp);
  // without the relay, out of range
  const H = scene([{ card: 'Dr. Knotwood - The Last Man of Science', x: 18, y: 24 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
  assert.equal(use(H.G, H.at(18, 24), [{ u: H.at(18, 20).iid }]).code, 'targets');
  // Extended Reach: 2 tiles beyond RP
  const K = scene([{ card: 'Streching Spitear', x: 18, y: 24 }, { card: 'Turog', x: 18, y: 24 - 3, owner: 1 }]);
  const s = K.at(18, 24), t = K.at(18, 21);
  assert.ok(K.G.stat(s, 'rp') + 2 >= 3 && K.G.stat(s, 'rp') < 3 + 2);
  assert.ok(use(K.G, s, [{ u: t.iid }]).ok);
});

test('lasting effects: Perimeter Lockdown, Death\'s Harvest, Corrosive Contact, Snap Shut', () => {
  {
    const { G, at } = scene([{ card: 'Shade with Sickle', x: 18, y: 21 }, { card: 'Gooz', x: 18, y: 20, owner: 1 }]);
    const b = at(18, 20);
    b.dmg = G.maxBp(b) - G.stat(at(18, 21), 'sp') - 150; G.dirty(); // 150 BP left after the strike
    assert.ok(G.curBp(b) > G.stat(at(18, 21), 'sp'), 'the strike alone does not defeat it');
    use(G, at(18, 21), [{ u: b.iid }]); settle(G);
    assert.ok(G.gone(b) || G.doomed(b), 'claimed at 200 BP or less');
  }
  {
    // in Lane S1: the target may not leave it on its next activation
    const { G, at } = scene([{ card: 'P:LL', x: 18, y: 29 }, { card: 'Turog', x: 18, y: 28, owner: 1 }]);
    const b = at(18, 28);
    assert.equal(G.laneOf(b), 'S1');
    assert.ok(use(G, at(18, 29), [{ u: b.iid }]).ok); settle(G);
    G.act(0, { t: 'endTurn' }); settle(G);
    assert.equal(G.s.active, 1);
    assert.equal(G.act(1, { t: 'move', unit: b.iid, to: { x: 18, y: 26 } }).ok, false, 'out of the Plane: refused');
    assert.ok(G.act(1, { t: 'move', unit: b.iid, to: { x: 19, y: 27 } }).ok, 'within it: allowed');
  }
  {
    const { G, at } = scene([{ card: 'Zoeyoke', x: 18, y: 21 }, { card: 'Turog', x: 18, y: 20, owner: 1 }]);
    const b = at(18, 20);
    use(G, at(18, 21), [{ u: b.iid }]); settle(G);
    assert.ok(G.hasMod(b, 'root'), 'cannot move on its next activation');
  }
});
