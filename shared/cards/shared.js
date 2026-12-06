// The 75 Shared Abilities: every Identity carries the one belonging to its
// Class + Archetype (5 Classes x 15 Archetypes). Numbers are on the GDD scale
// (+1 SP -> +75 SP, 1 damage reduction -> 75, 1 BP restored -> 100; MP/AP/RP unchanged).

import { T, S, steps, mp, drain, heal, dmg, repair, buff, lose, healCut, nextAttack, attachFromHand } from './dsl.js';

const SHARED = {};
function shared(cls, arch, name, text, parts) {
  SHARED[cls + ':' + arch] = { name, text, cls, archetype: arch, parts: Array.isArray(parts) ? parts : [parts] };
}
const NEAR = { nearStruct: 2 };

// ---- Silviculturist: durable keepers of home ground ---------------------------
shared('Silviculturist', 'Ancestry', 'Homebody',
  'While this Identity is within 2 tiles of a friendly Structure, the first damage dealt each turn to each adjacent friendly Identity sharing its Faction is reduced by 75.',
  S('Homebody', { k: 'defense', n: 75, first: true, to: { side: 'ally', within: 1, faction: 'same' }, srcWhen: NEAR }));
shared('Silviculturist', 'Succulence', 'Home Turf',
  'While this Identity occupies a Lane your team controls, the first damage it receives each turn while at full BP is reduced by 75.',
  S('Home Turf', { k: 'defense', n: 75, first: true, when: { inOwnLane: true, bpFull: true } }));
shared('Silviculturist', 'Stagnation', 'Pressure',
  'While this Identity occupies a Lane your team controls, adjacent enemy Identities have -1 AP. This effect does not stack.',
  S('Pressure', { k: 'stat', stat: 'ap', n: -1, to: { side: 'enemy', within: 1 }, srcWhen: { inOwnLane: true }, unique: 'pressure' }));
shared('Silviculturist', 'Hardpan', 'Grounded',
  'While within 2 tiles of a friendly Structure, this Identity cannot be forcibly moved by enemy effects.',
  S('Grounded', { k: 'immune', what: 'forced', srcWhen: NEAR }));
shared('Silviculturist', 'Friction', 'Counter',
  'While this Identity occupies a Lane your team controls, its first retaliation each turn costs 1 less MP.',
  S('Counter', { k: 'retalCost', n: -1, first: true, when: { inOwnLane: true } }));
shared('Silviculturist', 'Scarcity', 'Still Kicking',
  'While this Identity is at half its maximum BP or less and occupies a Lane your team controls, the first damage it receives each turn is reduced by 75.',
  S('Still Kicking', { k: 'defense', n: 75, first: true, when: { bpHalf: true, inOwnLane: true } }));
shared('Silviculturist', 'Obscurity', 'Sheltered',
  'While within 2 tiles of a friendly Structure, the first ranged attack made against this Identity each turn deals 75 less damage.',
  S('Sheltered', { k: 'defense', n: 75, first: true, ranged: true, attackOnly: true, when: NEAR }));
shared('Silviculturist', 'Seclusion', 'Watch Duty',
  'While this Identity is the only friendly Identity within 2 tiles of a friendly Structure, the first damage it receives each turn is reduced by 75.',
  S('Watch Duty', { k: 'defense', n: 75, first: true, when: { soleNearStruct: 2 } }));
shared('Silviculturist', 'Venom', 'Taxing',
  'Once per turn, when an enemy Identity damages this Identity while it occupies a Lane your team controls, that enemy loses 1 MP.',
  T('Taxing', 'damage', [drain(1, 'ev.source')], '', { when: { inOwnLane: true }, ev: { byEnemyUnit: true }, limit: 'turn' }));
shared('Silviculturist', 'Monopoly', 'Community',
  "While every friendly Identity in this Identity's Lane shares its Faction, the first damage dealt each turn to your Structure in that Lane is reduced by 75.",
  S('Community', { k: 'defense', n: 75, first: true, to: { kind: 'struct', side: 'own', lane: 'self' }, srcWhen: { laneFaction: true } }));
shared('Silviculturist', 'Labor', 'Upkeep',
  'Once per turn, after this Identity attacks or uses an ability while within 2 tiles of a friendly Structure, restore 100 BP to your nearest Structure within 2 tiles.',
  T('Upkeep', ['attackDone', 'ability'], [repair(100, { kind: 'struct', side: 'own', within: 2, pick: 'nearest' })], '', { when: NEAR, limit: 'turn' }));
shared('Silviculturist', 'Infrastructure', 'Close To Home',
  'While within 2 tiles of a friendly Structure, the first damage this Identity receives each turn is reduced by 75.',
  S('Close To Home', { k: 'defense', n: 75, first: true, when: NEAR }));
shared('Silviculturist', 'Persistence', 'Last Stand',
  'Once per turn, if this Identity would be reduced to 0 BP while within 2 tiles of a friendly Structure, it remains at 1 BP instead.',
  S('Last Stand', { k: 'lastStand', when: NEAR, label: 'Last Stand' }));
shared('Silviculturist', 'Erosion', 'Think Twice',
  "Once per turn, when an enemy Identity damages this Identity while it occupies a Lane your team controls, that enemy has -75 SP until the end of its next activation.",
  T('Think Twice', 'damage', [buff('sp', -75, 'act', 'ev.source')], '', { when: { inOwnLane: true }, ev: { byEnemyUnit: true }, limit: 'turn' }));
shared('Silviculturist', 'Predation', 'Territorial',
  'This Identity deals +75 damage when attacking an enemy Identity that occupies a Lane your team controls.',
  S('Territorial', { k: 'attack', n: 75, when: { tgtUnit: true, tgtInOwnLane: true } }));

// ---- Hydrologist: fluid movers who turn MP and repositioning into tempo -------
shared('Hydrologist', 'Ancestry', 'Tag Along',
  "Once per turn, when another friendly Identity sharing this Identity's Faction ends a move within 2 tiles of it, this Identity gains 1 free step.",
  T('Tag Along', 'move', [steps(1, 'self')], '', { who: 'ally', sameFaction: true, ev: { endNear: 2 }, limit: 'turn' }));
shared('Hydrologist', 'Succulence', 'Afterthought',
  'The first time this Identity spends MP during each of its activations, restore 1 MP to it.',
  T('Afterthought', 'mpSpent', [mp(1, 'self')], '', { when: { activating: true }, limit: 'act' }));
shared('Hydrologist', 'Stagnation', 'Off Balance',
  "Once per turn, after one of this Identity's abilities targets an enemy Identity, that enemy loses 1 AP until the end of its next activation.",
  T('Off Balance', 'ability', [lose('ap', 1, 'act', 'ev.enemyTargets')], '', { ev: { enemyTargeted: true }, limit: 'turn' }));
shared('Hydrologist', 'Hardpan', 'Roll With It',
  'Enemy effects that forcibly move this Identity move it 1 fewer tile. After it is forcibly moved by an enemy, it gains 1 free step.',
  [S('Roll With It', { k: 'forcedReduce', n: 1 }), T('Roll With It', 'forced', [steps(1, 'self')], '', { ev: { byEnemy: true } })]);
shared('Hydrologist', 'Friction', 'Brush By',
  'Once per turn, after this Identity moves adjacent to an enemy Identity, it gains 1 free step.',
  T('Brush By', 'move', [steps(1, 'self')], '', { ev: { adjEnemyAfter: true }, limit: 'turn' }));
shared('Hydrologist', 'Scarcity', 'Running On Empty',
  'While this Identity has 1 MP or less, it has +1 AP.',
  S('Running On Empty', { k: 'stat', stat: 'ap', n: 1, when: { mpMax: 1 } }));
shared('Hydrologist', 'Obscurity', 'Room To Breathe',
  'After this Identity moves at least 2 tiles without ending adjacent to an enemy, it has +1 RP until the end of its activation.',
  T('Room To Breathe', 'move', [buff('rp', 1, 'act', 'self')], '', { ev: { minSteps: 2, adjEnemyAfter: false }, limit: 'act' }));
shared('Hydrologist', 'Seclusion', 'Spotlight',
  'If this Identity begins its activation with no friendly Identity adjacent to it, it has +1 AP and +1 RP for that activation.',
  T('Spotlight', 'actStart', [buff('ap', 1, 'act', 'self'), buff('rp', 1, 'act', 'self')], '', { when: { adjAlly: false } }));
shared('Hydrologist', 'Venom', 'Setback',
  'Once per turn, when this Identity damages an enemy Identity with an ability, that enemy loses 1 AP until the end of its next activation.',
  T('Setback', 'dealt', [lose('ap', 1, 'act', 'ev.target')], '', { ev: { ability: true, tgtEnemyUnit: true }, limit: 'turn' }));
shared('Hydrologist', 'Monopoly', 'Follow The Leader',
  "While every friendly Identity in this Identity's Lane shares its Faction, the first friendly Identity of that Faction to move in this Lane each turn gains 1 free step.",
  T('Follow The Leader', 'move', [steps(1, 'ev.unit')], '', { who: 'allyOrSelf', sameFaction: true, inLane: true, when: { laneFaction: true }, limit: 'turn' }));
shared('Hydrologist', 'Labor', 'Next Step',
  'After this Identity has spent 2 or more MP during an activation, it gains 1 free step (once per activation).',
  T('Next Step', 'mpSpent', [steps(1, 'self')], '', { ev: { actSpentMin: 2 }, when: { activating: true }, limit: 'act' }));
shared('Hydrologist', 'Infrastructure', 'Extended Radius',
  "While within 2 tiles of a friendly Structure, this Identity's abilities have +1 Range. Once per turn, after one of those abilities resolves, it gains 1 free step.",
  [S('Extended Radius', { k: 'rangeBonus', n: 1, srcWhen: NEAR }), T('Extended Radius', 'ability', [steps(1, 'self')], '', { when: NEAR, limit: 'turn' })]);
shared('Hydrologist', 'Persistence', 'Spaced Out',
  'The first time this Identity reaches 0 MP during its activation, it gains 1 free step.',
  T('Spaced Out', 'mpZero', [steps(1, 'self')], '', { when: { activating: true }, limit: 'act' }));
shared('Hydrologist', 'Erosion', 'Shove',
  'Once per turn, after this Identity forcibly moves an enemy Identity, deal 100 damage to that enemy.',
  T('Shove', 'forcedEnemy', [dmg(100, 'ev.target')], '', { limit: 'turn' }));
shared('Hydrologist', 'Predation', 'Pursuit',
  "Once per turn, after an enemy Identity within this Identity's Range is forcibly moved, this Identity gains 1 free step.",
  T('Pursuit', 'forced', [steps(1, 'self')], '', { who: 'enemy', near: 'rp', limit: 'turn' }));

// ---- Understory: swift skirmishers who reward moving together ----------------
shared('Understory', 'Ancestry', 'Encouraged',
  'If this Identity begins its activation adjacent to another friendly Identity sharing its Faction, it has +1 AP for that activation.',
  T('Encouraged', 'actStart', [buff('ap', 1, 'act', 'self')], '', { when: { adjAllyFaction: true } }));
shared('Understory', 'Succulence', 'Walk It Off',
  'After this Identity moves at least 3 tiles during its activation, restore 100 BP to it.',
  T('Walk It Off', 'move', [heal(100, 'self')], '', { ev: { minSteps: 3 }, limit: 'act' }));
shared('Understory', 'Stagnation', 'Outnumbered',
  'Enemy Identities adjacent to this Identity and to at least one other friendly Identity have -1 AP. This effect does not stack.',
  S('Outnumbered', { k: 'stat', stat: 'ap', n: -1, to: { side: 'enemy', within: 1, when: { adjEnemies: 2 } }, unique: 'outnumbered' }));
shared('Understory', 'Hardpan', 'Steady',
  'While this Identity is adjacent to another friendly Identity, the first enemy effect each turn that would forcibly move it moves it 1 fewer tile.',
  S('Steady', { k: 'forcedReduce', n: 1, first: true, when: { adjAlly: true } }));
shared('Understory', 'Friction', 'Back Up',
  'This Identity deals +75 damage when attacking an enemy adjacent to another friendly Identity.',
  S('Back Up', { k: 'attack', n: 75, when: { tgtAdjAlly: true } }));
shared('Understory', 'Scarcity', 'Swiftness',
  "While friendly Identities are outnumbered in this Identity's Lane, it has +1 AP. Once per activation, when it ends a move adjacent to another friendly Identity, that Identity has +1 AP during its next activation.",
  [S('Swiftness', { k: 'stat', stat: 'ap', n: 1, when: { outnumbered: true } }),
    T('Swiftness', 'move', [buff('ap', 1, 'act', { side: 'ally', within: 1, pick: 'nearest' })], '', { ev: { adjAllyAfter: true }, limit: 'act' })]);
shared('Understory', 'Obscurity', 'Head Start',
  'If this Identity begins its activation adjacent to another friendly Identity, it gains 1 free step.',
  T('Head Start', 'actStart', [steps(1, 'self')], '', { when: { adjAlly: true } }));
shared('Understory', 'Seclusion', 'Free Roam',
  'If this Identity begins its activation with no friendly Identity adjacent to it, it has +2 AP for that activation.',
  T('Free Roam', 'actStart', [buff('ap', 2, 'act', 'self')], '', { when: { adjAlly: false } }));
shared('Understory', 'Venom', 'Wear Down',
  'Once per turn, when this Identity damages an enemy that another friendly Identity damaged this turn, the next BP restoration on that enemy is reduced by 100.',
  T('Wear Down', 'dealt', [healCut(100, 'ev.target')], '', { ev: { tgtDamagedByAlly: true, tgtEnemyUnit: true }, limit: 'turn' }));
shared('Understory', 'Monopoly', 'Room For One More',
  "While every friendly Identity in this Identity's Lane shares its Faction, your Structure in that Lane has +1 Housing. This effect does not stack.",
  S('Room For One More', { k: 'housing', n: 1, to: { kind: 'struct', side: 'own', lane: 'self' }, srcWhen: { laneFaction: true }, unique: 'roomForOneMore' }));
shared('Understory', 'Labor', 'After You',
  'After this Identity uses all of its AP moving, one adjacent Identity you control gains 1 free step.',
  T('After You', 'move', [steps(1, { side: 'own', within: 1, pick: 'nearest' })], '', { ev: { usedAllAp: true }, limit: 'act' }));
shared('Understory', 'Infrastructure', 'Long Leash',
  'If this Identity begins its activation within 2 tiles of a friendly Structure, it has +1 AP for that activation.',
  T('Long Leash', 'actStart', [buff('ap', 1, 'act', 'self')], '', { when: NEAR }));
shared('Understory', 'Persistence', 'Take My Place',
  'When this Identity is defeated, one adjacent Identity you control gains 1 free step.',
  T('Take My Place', 'defeat', [steps(1, { side: 'own', within: 1, pick: 'nearest' })], ''));
shared('Understory', 'Erosion', 'Follow-Up',
  'This Identity deals +75 damage when attacking an enemy that another friendly Identity already attacked this turn.',
  S('Follow-Up', { k: 'attack', n: 75, when: { tgtAttackedByAlly: true } }));
shared('Understory', 'Predation', 'Boxed In',
  'This Identity deals +75 damage when attacking an enemy Identity adjacent to another friendly Identity.',
  S('Boxed In', { k: 'attack', n: 75, when: { tgtUnit: true, tgtAdjAlly: true } }));

// ---- Poacher: hunters with the highest Soul -------------------------------------
shared('Poacher', 'Ancestry', 'Ganged Up',
  "This Identity deals +75 damage when attacking an enemy already damaged this turn by another friendly Identity sharing its Faction.",
  S('Ganged Up', { k: 'attack', n: 75, when: { tgtDamagedByAllyFaction: true } }));
shared('Poacher', 'Succulence', 'Still Standing',
  'Whenever this Identity defeats an enemy Identity, restore 200 BP to it.',
  T('Still Standing', 'kill', [heal(200, 'self')], ''));
shared('Poacher', 'Stagnation', 'Sitting Duck',
  'This Identity deals +75 damage when attacking an enemy Identity that did not move during its most recent activation.',
  S('Sitting Duck', { k: 'attack', n: 75, when: { tgtStill: true } }));
shared('Poacher', 'Hardpan', 'Agitation',
  'Whenever an enemy effect forcibly moves this Identity, its next attack this turn deals +75 damage.',
  T('Agitation', 'forced', [nextAttack(75, 'self')], '', { ev: { byEnemy: true } }));
shared('Poacher', 'Friction', 'Face To Face',
  'This Identity deals +75 damage when attacking an adjacent enemy Identity.',
  S('Face To Face', { k: 'attack', n: 75, when: { tgtUnit: true, tgtAdj: true } }));
shared('Poacher', 'Scarcity', 'All Natural',
  'While this Identity has no Equipment or Consumable attached, it has +75 SP.',
  S('All Natural', { k: 'stat', stat: 'sp', n: 75, when: { bare: true } }));
shared('Poacher', 'Obscurity', 'Long Shot',
  'Attacks this Identity makes from 3 or more tiles away deal +75 damage.',
  S('Long Shot', { k: 'attack', n: 75, when: { tgtDistMin: 3 } }));
shared('Poacher', 'Seclusion', 'Solo Act',
  'While no friendly Identity is adjacent to this Identity, it has +75 SP.',
  S('Solo Act', { k: 'stat', stat: 'sp', n: 75, when: { adjAlly: false } }));
shared('Poacher', 'Venom', 'Shaken',
  'The first enemy Identity this Identity damages each turn has -75 SP until the end of its next activation.',
  T('Shaken', 'dealt', [buff('sp', -75, 'act', 'ev.target')], '', { ev: { tgtEnemyUnit: true }, limit: 'turn' }));
shared('Poacher', 'Monopoly', 'Home Team',
  "While every friendly Identity in this Identity's Lane shares its Faction, it deals +75 damage when attacking an enemy in that Lane.",
  S('Home Team', { k: 'attack', n: 75, when: { laneFaction: true, tgtSameLane: true } }));
shared('Poacher', 'Labor', 'Charge',
  'If this Identity moved at least 2 tiles earlier in the same activation, its attacks deal +75 damage.',
  S('Charge', { k: 'attack', n: 75, when: { movedMin: 2 } }));
shared('Poacher', 'Infrastructure', 'First Impression',
  'During the turn this Identity is summoned, its first attack against an enemy in the Lane it was summoned into deals +75 damage.',
  S('First Impression', { k: 'attack', n: 75, first: true, when: { summonedThisTurn: true, tgtSummonLane: true } }));
shared('Poacher', 'Persistence', 'Danger Zone',
  'While this Identity has 400 BP or less, it has +75 SP.',
  S('Danger Zone', { k: 'stat', stat: 'sp', n: 75, when: { bpMax: 400 } }));
shared('Poacher', 'Erosion', 'Tear It Down',
  'This Identity deals +150 damage when attacking Structures.',
  S('Tear It Down', { k: 'attack', n: 150, vsStruct: true }));
shared('Poacher', 'Predation', 'On The Ropes',
  'This Identity deals +150 damage when attacking an enemy at half its maximum BP or less.',
  S('On The Ropes', { k: 'attack', n: 150, when: { tgtHalf: true } }));

// ---- Forager: resourceful survivors who stretch MP and Consumables -------------
shared('Forager', 'Ancestry', 'Peace of Mind',
  "Once per turn, when another friendly Identity sharing this Identity's Faction uses a Consumable in the same Lane, restore 1 MP to this Identity.",
  T('Peace of Mind', 'consume', [mp(1, 'self')], '', { who: 'ally', sameFaction: true, inLane: true, limit: 'turn' }));
shared('Forager', 'Succulence', 'Well Fed',
  'Whenever a Consumable restores BP or MP to this Identity, it restores 100 more BP or 1 more MP.',
  S('Well Fed', { k: 'healBonus', n: 100, mp: 1 }));
shared('Forager', 'Stagnation', 'Taking Note',
  'Once per turn, when an enemy Identity within 2 tiles ends its activation without moving, restore 1 MP to this Identity.',
  T('Taking Note', 'actEnd', [mp(1, 'self')], '', { who: 'enemy', near: 2, ev: { moved: false }, limit: 'turn' }));
shared('Forager', 'Hardpan', 'Refuse',
  'When an enemy effect would forcibly move this Identity, it automatically spends 1 MP (if it has it) to stay where it is.',
  S('Refuse', { k: 'refuse', mp: 1 }));
shared('Forager', 'Friction', 'Give and Take',
  'The first time each turn this Identity has both dealt and received damage, restore 1 MP to it.',
  [T('Give and Take', 'damage', [mp(1, 'self')], '', { when: { dealtThisTurn: true }, limit: 'turn', limitKey: 'giveTake' }),
    T('Give and Take', 'dealt', [mp(1, 'self')], '', { when: { damagedThisTurn: true }, limit: 'turn', limitKey: 'giveTake' })]);
shared('Forager', 'Scarcity', 'Resourceful',
  'While you have 3 or fewer cards in hand, the first ability this Identity uses each turn costs 1 less MP.',
  S('Resourceful', { k: 'cost', n: -1, first: true, when: { handMax: 3 } }));
shared('Forager', 'Obscurity', 'Unbothered',
  'If no enemy effect has targeted this Identity since its previous activation, its first ability each turn costs 1 less MP.',
  S('Unbothered', { k: 'cost', n: -1, first: true, when: { untargeted: true } }));
shared('Forager', 'Seclusion', 'Alone Time',
  'If this Identity begins its activation with no friendly Identity adjacent to it, restore 1 MP to it.',
  T('Alone Time', 'actStart', [mp(1, 'self')], '', { when: { adjAlly: false } }));
shared('Forager', 'Venom', 'Side Effect',
  'Once per turn, after this Identity uses a Consumable, the nearest enemy it damaged this turn loses 1 MP.',
  T('Side Effect', 'consume', [drain(1, { side: 'enemy', pick: 'nearest', when: { hitBySelf: true } })], '', { limit: 'turn' }));
shared('Forager', 'Monopoly', 'Extra Servings',
  "While every friendly Identity in this Identity's Lane shares its Faction, the first Consumable each turn that restores BP or MP to it restores 100 more BP or 1 more MP.",
  S('Extra Servings', { k: 'healBonus', n: 100, mp: 1, first: true, when: { laneFaction: true } }));
shared('Forager', 'Labor', 'Honest Work',
  'Once per turn, after this Identity uses a Consumable during an activation in which it attacked or used an ability, restore 1 MP to it.',
  T('Honest Work', 'consume', [mp(1, 'self')], '', { when: { combatThisAct: true }, limit: 'turn' }));
shared('Forager', 'Infrastructure', 'At Ease',
  'While within 2 tiles of a friendly Structure, the first ability this Identity uses each turn costs 1 less MP.',
  S('At Ease', { k: 'cost', n: -1, first: true, when: NEAR }));
shared('Forager', 'Persistence', 'Restock',
  'Once per turn, after this Identity uses its Consumable, attach the first Consumable in your hand to it.',
  T('Restock', 'consume', [attachFromHand('Consumable', 'self')], '', { limit: 'turn' }));
shared('Forager', 'Erosion', 'Shake Down',
  'Once per turn, when this Identity damages an enemy Identity while it has Equipment attached, restore 1 MP to it.',
  T('Shake Down', 'dealt', [mp(1, 'self')], '', { when: { equipped: true }, ev: { tgtEnemyUnit: true }, limit: 'turn' }));
shared('Forager', 'Predation', 'Keep It Coming',
  'Whenever this Identity defeats an enemy Identity, restore 1 MP to it, then attach the first Consumable in your hand to it if its slot is free.',
  T('Keep It Coming', 'kill', [mp(1, 'self'), attachFromHand('Consumable', 'self')], ''));

for (const sh of Object.values(SHARED)) for (const p of sh.parts) { p.text = p.text || sh.text; p.shared = true; }

export function sharedFor(cls, arch) { return SHARED[cls + ':' + arch] || null; }
export function allShared() { return Object.values(SHARED); }
export const SHARED_COUNT = () => Object.keys(SHARED).length;
