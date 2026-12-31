// Primary abilities: each Identity's own signature ability (designer's list, Set 1), beside its
// 2 MP basic attack and the shared ability of its Class + Archetype. Keyed by card name; the
// four unnamed Knot-Bot slots by their Card ID.
//
// An ability that says "Deal SP" is an attack (`attack: i` names the target it strikes): it is
// declared as an attack, so the target may retaliate (§10) unless the ability says otherwise,
// and SP modifiers apply. Bonuses worded "+N% printed SP" are `bonus: [{ when, spPct }]`.
// Where the designer's text leaves a free choice that the engine cannot ask for mid-effect, the
// choice is either split into separate abilities (Forgotten Training, Nature's Overthrow,
// Emergency Conversion) or resolved by a stated rule (who moves, and where); the card text says so.

import { A, T, S, enemy, foe, tile, dmg, heal, repair, mp, drain, push, pull, root, stun, steps, swap, teleport, lose, shield, discount, mark, detach, draw, discard, iff } from './dsl.js';

// The usual attack target: an enemy Identity or Structure within RP, in this Identity's Plane.
const F = (x = {}) => foe('rp', { samePlane: true, ...x });
const EU = (x = {}) => enemy('rp', { samePlane: true, ...x });
// An attacking ability: deal SP to target 0, then `ops`.
const atk = (name, cost, text, o = {}) => A(name, cost, o.targets || [F(o.range)], o.ops || [], text, { attack: o.attack || 0, ...(o.x || {}) });
const IN = (el) => ({ laneElement: el });
const LINE = { line: 0, len: 'rp', side: 'enemy', kind: 'any' };

export const PRIMARY = {
  // ===================================================================== 1. Feathered
  'Gär-Gär': [atk('Kick Back', 3, 'Deal SP and push the target 1 tile away.', { ops: [push(1, 'T0')] })],
  'Vade': [atk('Swift Slice', 3, 'Deal SP. Gain 2 RP for this attack in an Avia Plane.', { range: { plusIf: { when: IN('Avia'), n: 2 } } })],
  'Nipper the Gär-Gär': [atk('Hopping Heads', 4, 'Leap to a legal tile within 2 tiles of the target and deal SP. Repeat against up to two additional distinct targets within RP of the landing position (the nearest ones).', {
    targets: [F(), tile(2, { from: 0, label: 'Choose where to land (within 2 tiles of the target)' })],
    x: { pre: [teleport('self', 1)] },
    ops: [dmg('sp', { side: 'enemy', kind: 'any', inRp: true, except: 'T0', pick: 'nearest', n: 2 })],
  })],
  'Gär-Gär Pecker': [atk('Relentless Pecking', 3, 'Deal SP. If used a second time against the same target during this activation, deal an additional 50% printed SP.', { x: { bonus: [{ when: { tgtHitThisAct: true }, spPct: 50 }] } })],
  'Vadepor': [atk('Mystery Mist', 5, 'Deal SP, swap positions with the target and refresh 4 AP that may immediately be used for movement.', { targets: [EU()], ops: [swap('self', 'T0'), steps(4, 'self')] })],
  'Kurly Klik': [atk('Clumsy Collision', 3, 'Deal SP and push the target into a legal adjacent tile.', { ops: [push(1, 'T0')] })],
  'Agowl': [atk('Bitter Flap', 4, "Deal 2× SP and take 100 BP damage. In a Toxin Plane, the target's next activated ability costs 1 additional MP.", {
    x: { atkX: 2 },
    ops: [dmg(100, 'self'), iff(IN('Toxin'), [discount(-1, 'T0', { dur: 'act', label: 'Next ability +1 MP' })])],
  })],
  'Gär-Gär Runner': [atk('Running Kick', 3, 'Deal SP. If this Identity moved at least 3 tiles before attacking, deal 25% additional printed SP.', { x: { bonus: [{ when: { movedMin: 3 }, spPct: 25 }] } })],
  'Crowstruct': [atk('Gravel Barrage', 3, 'Deal SP. In a Stone Plane, repair 200 BP on a friendly Structure within RP.', {
    ops: [iff(IN('Stone'), [repair(200, { kind: 'struct', side: 'own', within: 'rp', pick: 'wounded' })])],
  })],
  'Klik': [atk('No Awareness', 3, 'Deal SP, then move 1 tile.', { ops: [steps(1, 'self')] })],
  'Vultra Vade': [T('Digest Dust', 'dealt', [heal({ of: 'ev', x: 0.5 }, 'self')], "Passive — Restore BP equal to half the actual damage dealt by this Identity's attacks.", { ev: { attack: true } })],

  // ===================================================================== 2. Pelted
  'Tahmoe': [atk('Moss Boulder', 2, "Deal SP. If this Identity hasn't moved during this activation, reduce the next incoming attack's damage by 200 until its next activation.", {
    ops: [iff({ stillTurn: true }, [shield(200, 'self', 'next', { label: 'Moss Boulder' })])],
  })],
  'Zoyoleo': [atk('Family Defender', 3, 'Deal SP. Deal 50% additional printed SP if the target is adjacent to a friendly Zoyoke or Zoyoleo.', { x: { bonus: [{ when: { tgtAdjAllyName: ['Zoyoke', 'Zoyoleo'] }, spPct: 50 }] } })],
  'Rivrik': [atk('Stolen Stones', 3, 'Deal SP and push the target 2 tiles away.', { ops: [push(2, 'T0')] })],
  'Zoyoke': [atk('Pack Courage', 3, 'Deal SP. If another friendly Zoyoke is adjacent to the target, the target loses 1 MP.', { ops: [iff({ tgtAdjAllyName: ['Zoyoke'] }, [drain(1, 'T0')])] })],
  'Mewrat King': [atk('Royal Summons', 4, 'Deal SP. Move up to two friendly Mewrats within RP (the nearest) up to 2 tiles toward this Identity.', {
    ops: [pull(2, { side: 'own', name: 'Mewrat', within: 'rp', pick: 'nearest', n: 2 })],
  })],
  'Mewru': [atk('Survival Instinct', 3, 'Deal SP, then retreat up to 2 tiles away from the target.', { ops: [push(2, 'self', 'T0')], x: { opsIfDefeated: false } })],
  'Tahmelk': [atk('Hardened Antlers', 3, "Deal SP and reduce the next incoming attack's damage by 300 until its next activation.", { ops: [shield(300, 'self', 'next', { label: 'Hardened Antlers' })] })],
  'Raptorik': [atk('Ripping Claw', 3, 'Deal SP. If adjacent to the target, deal an additional 25% printed SP.', { x: { bonus: [{ when: { tgtAdj: true }, spPct: 25 }] } })],
  'Tahmosaurus': [atk('Unstoppable Headbutt', 3, 'Move up to 2 tiles toward the enemy, then deal SP if adjacent and push it 1 tile.', {
    targets: [F({ plus: 2 })],
    x: { pre: [pull(2, 'self', 'T0')], attackIf: { tgtAdj: true } },
    ops: [iff({ tgtAdj: true }, [push(1, 'T0')])],
  })],
  'Mewrat': [atk("Scavenger's Bite", 2, 'Deal SP. If the target carries a Consumable, restore 200 BP to this Identity.', { x: { pre: [iff({ tgtHasCons: true }, [heal(200, 'self')])] } })],
  'Zoeyoke': [atk('Snap Shut', 4, 'Deal SP and prevent the target from voluntarily moving during its next activation.', { ops: [root('T0', 'act', { label: 'Snapped shut' })] })],

  // ===================================================================== 3. Scaled
  'Grobbler': [A('Soundwave', 3, [enemy('rp', { label: 'Choose the direction of the soundwave' })], [dmg('sp', LINE)], "Deal SP in a piercing line extending through this Identity's entire RP.")],
  'Turog': [atk('Blunt Bash', 3, 'Deal SP and Stun the target for one turn.', { ops: [stun('T0', 'act')] })],
  'Angel of the Trench - Blue': [
    atk('Wielding Water to Will', 3, 'Deal SP.'),
    S('Wielding Water to Will', ['bp', 'sp', 'mp', 'ap', 'rp'].map((stat) => ({ k: 'stat', stat, basePct: 50, when: IN('Water') })), 'Passive — While occupying a Water Plane, multiply all base stats by 1.5.', { variant: 'passive' }),
  ],
  'Turog Glider': [atk('Submerged Ambush', 3, 'Deal SP. In a Water Plane, this attack cannot be retaliated against.', { x: { noRetal: IN('Water') } })],
  'Stoneface Swarmer': [atk('Unwanted Company', 3, 'Deal SP and push the target 1 tile, or 2 tiles in a Water Plane.', { ops: [iff(IN('Water'), [push(2, 'T0')], { else: [push(1, 'T0')] })] })],
  'King Cizar': [atk('Divine Command', 4, 'Deal SP. Up to two other friendly Cizars within RP may immediately perform basic attacks, paying their own MP costs (against this target if they can reach it, otherwise the nearest enemy; no retaliation window).', {
    ops: [{ op: 'allyAttacks', to: { side: 'own', name: 'Cizar', within: 'rp', pick: 'nearest', n: 2 } }],
  })],
  'Grand Garden Cizar': [atk('Heatstalker', 3, 'Deal SP. Gain 2 RP for this attack in a Heat or Natura Plane.', { range: { plusIf: { when: { laneElementAny: ['Heat', 'Natura'] }, n: 2 } } })],
  'Jewelwing Zipper': [atk('Schooling Strike', 2, 'Deal SP and move one adjacent friendly Jewelwing Zipper up to 2 tiles (toward the target).', {
    ops: [pull(2, { side: 'own', name: 'Jewelwing Zipper', within: 1, pick: 'nearest', n: 1 }, 'T0')],
  })],
  'Cizar': [atk('Cruel Instinct', 3, 'Deal SP. If the target has no remaining MP, deal an additional 50% printed SP.', { x: { bonus: [{ when: { tgtMpMax: 0 }, spPct: 50 }] } })],
  'Mukmander': [S('Disturbed Slumber', [{ k: 'retalBonus', spPct: 50, when: { stillLast: true } }, { k: 'retalCost', n: 1, when: { stillLast: true } }],
    'Reaction · 3 MP — When attacked, retaliate for 150% SP if this Identity completed its previous activation without moving.')],
  'Mr. Mukmander': [atk('Comfortable Company', 3, 'Deal SP and restore 200 BP to an adjacent friendly Identity in a Water or Altar Plane.', {
    ops: [iff({ laneElementAny: ['Water', 'Altar'] }, [heal(200, { side: 'ally', within: 1, pick: 'wounded', n: 1 })])],
  })],

  // ===================================================================== 4. Arthropod
  'Spitear': [atk('Warning Sting', 3, "Deal SP and reduce the target's next attack RP by 1.", { ops: [lose('rp', 1, 'act', 'T0', { label: 'Warning Sting' })] })],
  'Streching Spitear': [atk('Extended Reach', 3, 'Deal SP with 2 additional RP.', { range: { plus: 2 } })],
  'Angelfly': [atk('Wing Current', 3, 'Deal SP, then move one friendly Identity within RP (the nearest to the target) by 1 tile toward the target. In an Avia Plane, move it up to 2 tiles instead.', {
    ops: [iff(IN('Avia'), [pull(2, { side: 'own', inRp: true, of: 'T0', pick: 'nearest', n: 1 }, 'T0')], { else: [pull(1, { side: 'own', inRp: true, of: 'T0', pick: 'nearest', n: 1 }, 'T0')] })],
  })],
  'Diggle': [atk('Earth Excavation', 3, 'Deal SP. In an Altar Plane, this Identity may move up to 2 tiles after attacking.', { ops: [iff(IN('Altar'), [steps(2, 'self')])] })],
  'Sleetch': [atk('Clinging Bite', 2, "Deal SP. The target's first tile of voluntary movement during its next activation costs 1 additional AP.", { ops: [lose('ap', 1, 'act', 'T0', { label: 'Clinging Bite' })] })],
  'Aiphor': [atk('Collective Signal', 3, 'Deal SP and move one nearby friendly Arthropod (the nearest within RP) 1 tile toward this Identity.', {
    ops: [pull(1, { side: 'own', faction: 'Artho', within: 'rp', pick: 'nearest', n: 1 })],
  })],
  'Sleetch Sultan': [atk('Royal Infestation', 3, 'Deal SP and 100 additional damage for each friendly Sleetch adjacent to the target, up to 300 additional damage.', { x: { bonus: [{ n: { of: 'tgtAdjNamed', name: 'Sleetch', x: 100, max: 300 } }] } })],
  'Crabet': [atk('Pincer Lock', 3, 'Deal SP and pull the target 1 tile closer.', { ops: [pull(1, 'T0')] })],
  'Crystalized Crabet': [atk('Crystal Fracture', 3, 'Deal SP to the target and 25% SP to other enemies adjacent to the target within RP.', {
    ops: [dmg({ of: 'sp', x: 0.25 }, { side: 'enemy', kind: 'any', within: 1, of: 'T0', inRp: true, except: 'T0' })],
  })],
  'Stompapede': [A('Hundred Footsteps', 3, [tile(2, { label: 'Choose where to move (up to 2 tiles)' })], [teleport('self', 0), dmg({ of: 'sp', x: 0.75 }, { side: 'enemy', kind: 'any', within: 1 })],
    'Move up to 2 tiles. Deal 75% SP to each adjacent enemy at the end of this movement.')],
  'Scorbweaver': [atk('Silk Entrapment', 3, "Deal SP. The target's remaining voluntary movement is limited to 1 tile during its next activation.", {
    ops: [lose('ap', { of: 'tgtStat', stat: 'ap', plus: -1, min: 0 }, 'act', 'T0', { label: 'Silk Entrapment' })],
  })],

  // ===================================================================== 5. Knot-Bots
  'TRT-L': [atk('Restoration Protocol', 3, 'Deal SP and repair 200 BP on one friendly Structure within RP.', { ops: [repair(200, { kind: 'struct', side: 'own', within: 'rp', pick: 'wounded' })] })],
  'F3: NIX': [A('Ignition Extrusion', 3, [enemy('rp', { label: 'Choose the direction of the flame' })], [dmg('sp', LINE), iff(IN('Heat'), [dmg({ of: 'printedSp', x: 0.25 }, LINE)])],
    'Deal SP in a straight line through RP. In a Heat Plane, deal 25% additional printed SP.')],
  'CIC: ADA': [atk('Acoustic Deterrence', 4, 'Deal SP and push the target 2 tiles away.', { ops: [push(2, 'T0')] })],
  'MO.L3': [atk('Lateral Excavation', 4, 'Deal SP and forcibly move the target sideways up to 2 tiles.', { ops: [{ op: 'shove', n: 2, to: 'T0' }] })],
  'TER: M1-T3': [atk('Tunneling Charge', 3, 'Move up to 2 tiles, passing through up to one occupied Identity tile. End on a legal empty tile and deal SP to an adjacent enemy.', {
    targets: [tile(2, { adjEnemy: true, label: 'Choose where to surface (up to 2 tiles, beside an enemy)' }), { t: 'any', side: 'enemy', within: 1, withinOf: 0, label: 'Choose the adjacent enemy to strike' }],
    attack: 1,
    x: { pre: [teleport('self', 0)] },
  })],
  'P:LL': [atk('Perimeter Lockdown', 3, 'Deal SP. The target cannot voluntarily leave its current Plane during its next activation.', { ops: [{ op: 'laneLock', to: 'T0', dur: 'act' }] })],
  'KWF-147': [atk('Target Acquisition', 3, 'Deal SP. If the target did not move during its previous activation, it cannot retaliate against this attack.', { x: { noRetal: { tgtStill: true } } })],
  'Dr. Knotwood - The Last Man of Science': [atk('Control Network', 3, "Deal SP. You may calculate this attack's range from a friendly Knot-Bot within RP instead of Dr. Knotwood's position. Both must occupy the same Plane.", {
    range: { relay: { faction: 'Knot-Bot' } },
  })],
  'KWF-149': [atk('Self-Maintenance', 2, 'Deal SP. Restore 200 BP if occupying a Metal Plane.', { ops: [iff(IN('Metal'), [heal(200, 'self')])] })],
  'KWF-150': [
    atk('Emergency Conversion', 2, 'Deal SP.'),
    atk('Emergency Conversion', 2, "Deal SP. Discard this Identity's attached Consumable to restore 1 MP.", {
      ops: [detach('self', 'cons'), mp(1, 'self')],
      x: { req: { hasCons: true }, reqText: 'Needs an attached Consumable to discard.', variant: 'discard Consumable' },
    }),
  ],
  'KWF-151': [atk('Energy Distribution', 3, 'Deal SP. Restore 1 MP to one other friendly Knot-Bot within RP in a Static Plane.', {
    ops: [iff(IN('Static'), [mp(1, { side: 'own', faction: 'Knot-Bot', within: 'rp', pick: 'nearest', n: 1 })])],
  })],

  // ===================================================================== 6. Ghoul
  'Funghast': [atk('Stay and Rot', 3, "Deal SP. The target's first tile of voluntary movement during its next activation costs 2 additional AP.", { ops: [lose('ap', 2, 'act', 'T0', { label: 'Stay and Rot' })] })],
  'Catarabbit': [T("Don't Look Away", 'attack', [pull(1, 'self', 'ev.unit'), iff({ tgtAdj: true }, [dmg('sp', 'ev.unit')], { tgt: 'ev.unit' })],
    'Reaction · 3 MP — When an enemy within 2 tiles attacks another friendly Identity, move Catarabbit 1 tile toward that enemy and deal SP if adjacent.',
    { who: 'enemy', near: 2, ev: { tgtOtherAlly: true }, cost: 3 })],
  'Four-Restless': [atk('Unity of the Forgotten', 4, 'Deal SP. Up to three other friendly Ghouls within RP (the nearest) may move 1 tile each.', {
    ops: [steps(1, { side: 'own', faction: 'Ghoul', within: 'rp', pick: 'nearest', n: 3 })],
  })],
  'Resin': [atk('Burning Giggles', 2, 'Deal SP. In a Heat Plane, deal an additional 50% printed SP.', { x: { bonus: [{ when: IN('Heat'), spPct: 50 }] } })],
  'Treebark': [A('Riddle of Misfortune', 3, [enemy('rp')], [dmg('sp', 'T0'), lose('rp', 1, 'act', 'T0', { label: 'Riddle of Misfortune' })],
    "The opponent chooses to discard one card from their hand (at random) or have the target receive SP damage and lose 1 RP during its next activation.",
    { choice: { q: 'Riddle of Misfortune: discard a card, or let your Identity take the curse?', yes: 'discard a random card', no: 'take the curse', yesReq: { handMin: 1 } }, yesOps: [discard(1, 'target')] })],
  'Shade with Sickle': [atk("Death's Harvest", 3, 'Deal SP. If the target has 200 BP or less remaining after damage resolves, defeat it.', {
    ops: [{ op: 'execute', max: 200, to: 'T0' }],
  })],
  'Speyeder': [A('A Helping Hand', 3, [enemy('rp')], [dmg('sp', 'T0'), lose('ap', 2, 'act', 'T0', { label: 'A Helping Hand' })],
    'The target may spend 1 MP to refuse the effect. Otherwise, deal SP and reduce its AP by 2 during its next activation.',
    { choice: { q: 'A Helping Hand: spend 1 MP to refuse it?', yes: 'refuse (1 MP)', no: 'accept', yesReq: { mpMin: 1 }, yesMp: 1 }, yesOps: [] })],
  'Sunscream': [atk('False Divinity', 4, 'Deal SP. One other friendly Ghoul within RP may sacrifice 1 MP to increase this attack\'s damage by 50% printed SP (the nearest one with MP does).', {
    x: { bonus: [{ sacrifice: { side: 'own', faction: 'Ghoul', within: 'rp', pick: 'nearest', n: 1, when: { mpMin: 1 } }, spPct: 50 }] },
  })],
  'Fossyell': [T('Sinking Soil', 'move', [dmg('sp', 'ev.unit'), { op: 'endMove', to: 'ev.unit' }, iff({ tgtDefeated: true }, [heal({ of: 'printedSp', x: 0.5 }, 'self')], { tgt: 'ev.unit' })],
    "Reaction · 3 MP — When an enemy moves adjacent to Fossyell, deal SP and immediately end that enemy's current movement. If defeated, absorb BP equal to 50% of Fossyell's printed SP.",
    { who: 'enemy', ev: { endNear: 1 }, cost: 3 })],
  'Eaty-Peaty': [atk('Midnight Muncher', 2, 'Deal SP. Restore 200 BP to this Identity in a Natura Plane if it has an attached Consumable.', { ops: [iff({ laneElement: 'Natura', hasCons: true }, [heal(200, 'self')])] })],

  // ===================================================================== 7. Unnatural
  'Grand Prince Gooz': [atk('Royal Assimilation', 3, 'Deal SP. Restore 100 BP to this Identity for every other friendly Gooz within RP, up to 300 BP.', {
    ops: [heal({ of: 'count', sel: { side: 'own', name: 'Gooz', within: 'rp' }, x: 100, max: 300 }, 'self')],
  })],
  'Rumbleroot': [atk('Rootquake', 4, 'Deal SP to the target and forcibly push all adjacent enemies away by 1 tile.', { ops: [push(1, { side: 'enemy', within: 1 })] })],
  'Gooz': [atk('Sticky Splash', 2, "Deal SP. Reduce the target's RP by 1 during its next activation.", { ops: [lose('rp', 1, 'act', 'T0', { label: 'Sticky Splash' })] })],
  'Gooxide': [atk('Corrosive Contact', 3, 'Deal SP. In a Toxin Plane, the next attack against the target before its next activation deals 200 additional damage.', {
    ops: [iff(IN('Toxin'), [{ op: 'corrode', n: 200, to: 'T0' }])],
  })],
  'Pumbleberry': [atk('Berry Burst', 3, 'Deal SP and restore 200 BP to one adjacent friendly Identity.', { ops: [heal(200, { side: 'ally', within: 1, pick: 'wounded', n: 1 })] })],
  'Bumbleberry': [atk('Blooming Burst', 4, 'Deal SP and restore 100 BP to every adjacent friendly Identity.', { ops: [heal(100, { side: 'ally', within: 1 })] })],
  'Hidaglo': [atk('Magical Radiance', 3, 'Deal SP. In a Magic Plane, deal an additional 25% printed SP.', { x: { bonus: [{ when: IN('Magic'), spPct: 25 }] } })],
  'Bull Hidaglo': [atk('Rampaging Charge', 3, 'Deal SP and push the target 1 tile. Immediately move into the vacated tile if legal.', { ops: [push(1, 'T0'), { op: 'advance' }] })],
  'Soildaglo': [atk('Rooted Recovery', 3, 'Deal SP. Restore 300 BP to this Identity when standing in an Altar Plane.', { ops: [iff(IN('Altar'), [heal(300, 'self')])] })],
  'Mean Green - Alpha Bull Hidaglo': [
    atk("Nature's Overthrow", 4, 'Deal SP. Natura: restore 400 BP to this Identity.', { ops: [heal(400, 'self')], x: { req: IN('Natura'), reqText: 'Needs a Natura Zone in this Plane.', variant: 'Natura' } }),
    atk("Nature's Overthrow", 4, 'Deal SP. Altar: push the target 2 tiles.', { ops: [push(2, 'T0')], x: { req: IN('Altar'), reqText: 'Needs an Altar Zone in this Plane.', variant: 'Altar' } }),
    atk("Nature's Overthrow", 4, 'Deal SP. Magic: deal 50% additional printed SP.', { x: { bonus: [{ spPct: 50 }], req: IN('Magic'), reqText: 'Needs a Magic Zone in this Plane.', variant: 'Magic' } }),
  ],

  // ===================================================================== 8. Character
  'Rewolf and Flower - Guardian of Orphans': [S("Guardian's Devotion", { k: 'guardian', mp: 2 }, 'Reaction · 2 MP — Redirect attack damage intended for an adjacent friendly Identity to this Identity. Once per turn.')],
  'Brandon and Cody - Kids From The Unknown': [atk('Against All Odds', 4, 'Perform two strikes, each dealing SP. They may target the same or different enemies within RP.', {
    targets: [F({ label: 'Choose the first strike\'s target' }), F({ dup: true, label: 'Choose the second strike\'s target (may be the same)' })],
    ops: [dmg('sp', 'T1')],
  })],
  'Rogue Patrol Soldier': [atk('Suppressing Fire', 3, "Deal SP. Reduce the target's RP by 1 during its next activation.", { ops: [lose('rp', 1, 'act', 'T0', { label: 'Suppressed' })] })],
  "Clicker - Gamma's Lost Soldier": [
    atk('Forgotten Training', 4, 'Deal SP, then move 1 tile.', { ops: [steps(1, 'self')], x: { variant: 'move' } }),
    atk('Forgotten Training', 4, 'Deal SP and push the target 1 tile.', { ops: [push(1, 'T0')], x: { variant: 'push' } }),
    atk('Forgotten Training', 4, 'Deal SP and restore 200 BP to this Identity.', { ops: [heal(200, 'self')], x: { variant: 'restore' } }),
  ],
  'Forest Bandit': [atk('Highway Robbery', 3, "Deal SP and discard the target's attached Consumable, if any.", { ops: [detach('T0', 'cons')] })],
  'Rogue Patrol Ranger': [atk('Covering Fire', 3, 'Deal SP. Allow one adjacent friendly Identity (the most wounded) to retreat up to 2 tiles.', { ops: [steps(2, { side: 'own', within: 1, pick: 'lowest', n: 1 })] })],
  'Trespasser - The Horrible Huntsman': [atk("Hunter's Trophy", 3, 'Deal SP. If the target is defeated, draw one card. Once per turn.', { ops: [iff({ tgtDefeated: true }, [draw(1)], { once: 'turn' })], x: { opsIfDefeated: true } })],
  'Forest Bandit Chief': [atk('Organized Raid', 3, "Deal SP. One friendly Forest Bandit within RP (the nearest) may immediately move 1 tile toward the target's tile.", {
    ops: [pull(1, { side: 'own', name: 'Forest Bandit', within: 'rp', pick: 'nearest', n: 1 }, 'T0')],
  })],
  'Rogue Patrol Officer': [atk('Tactical Orders', 3, 'Deal SP. Choose another friendly Rogue Patrol Identity within RP (the nearest) and restore 1 MP to it.', {
    ops: [mp(1, { side: 'own', name: 'Rogue Patrol', within: 'rp', pick: 'nearest', n: 1 })],
  })],
  'Sparx - Experimental Power Source': [atk('Power Surge', 4, 'Deal SP. In a Static Plane, distribute 2 MP among up to two other friendly Identities within RP (the nearest).', {
    ops: [iff(IN('Static'), [{ op: 'shareMp', n: 2, to: { side: 'own', within: 'rp', pick: 'nearest', n: 2 } }])],
  })],
};
