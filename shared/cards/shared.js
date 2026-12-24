// The 75 Shared Abilities: every Identity carries the one belonging to its
// Class + Archetype (5 Classes x 15 Archetypes), worded as in the official TCG rules (Section 5).
// Fixed damage reduction and healing use 100 BP units; SP modifiers are a share of the
// Identity's printed SP (spPct: 25 = +25%), calculated once per card (sharedPartsFor).

import { T, S, steps, mp, drain, heal, dmg, repair, buff, lose, healCut, nextAttack, attachFromHand } from './dsl.js';

const SHARED = {};
function shared(cls, arch, name, text, parts) {
  SHARED[cls + ':' + arch] = { name, text, cls, archetype: arch, parts: Array.isArray(parts) ? parts : [parts] };
}
const NEAR = { nearStruct: 2 };

// ---- Silviculturist: durable keepers of home ground ---------------------------
shared('Silviculturist', 'Ancestry', 'Homebody',
  "Passive — While this Identity is within 2 tiles of a friendly Structure, reduce the first damage each turn to any adjacent friendly Identity of the same Faction as this Identity by 100.",
  S('Homebody', { k: 'defense', n: 100, first: true, to: { side: 'ally', within: 1, faction: 'same' }, srcWhen: NEAR }));
shared('Silviculturist', 'Succulence', 'Home Turf',
  "Passive — While this Identity is at full BP in a Lane you control, reduce the first damage it would take each turn by 100.",
  S('Home Turf', { k: 'defense', n: 100, first: true, when: { inOwnLane: true, bpFull: true } }));
shared('Silviculturist', 'Stagnation', 'Pressure',
  "Passive — While this Identity is in a Lane you control, adjacent enemy Identities have 1 less AP. Multiple copies of Pressure do not stack.",
  S('Pressure', { k: 'stat', stat: 'ap', n: -1, to: { side: 'enemy', within: 1 }, srcWhen: { inOwnLane: true }, unique: 'pressure' }));
shared('Silviculturist', 'Hardpan', 'Grounded',
  "Passive — While this Identity is within 2 tiles of a friendly Structure, enemy effects cannot forcibly move it.",
  S('Grounded', { k: 'immune', what: 'forced', srcWhen: NEAR }));
shared('Silviculturist', 'Friction', 'Counter',
  "Passive — In a Lane you control, this Identity's first retaliation each turn costs 1 less MP, to a minimum of 0.",
  S('Counter', { k: 'retalCost', n: -1, first: true, when: { inOwnLane: true } }));
shared('Silviculturist', 'Scarcity', 'Still Kicking',
  "Passive — While this Identity is in a Lane you control at half its maximum BP or less, reduce the first damage it would take each turn by 100.",
  S('Still Kicking', { k: 'defense', n: 100, first: true, when: { bpHalf: true, inOwnLane: true } }));
shared('Silviculturist', 'Obscurity', 'Sheltered',
  "Passive — While this Identity is within 2 tiles of a friendly Structure, reduce damage from the first attack against it from 2 or more tiles away each turn by 100.",
  S('Sheltered', { k: 'defense', n: 100, first: true, ranged: true, attackOnly: true, when: NEAR }));
shared('Silviculturist', 'Seclusion', 'Watch Duty',
  "Passive — While this Identity is the only friendly Identity within 2 tiles of a friendly Structure, reduce the first damage it would take each turn by 100.",
  S('Watch Duty', { k: 'defense', n: 100, first: true, when: { soleNearStruct: 2 } }));
shared('Silviculturist', 'Venom', 'Taxing',
  "Triggered — While this Identity is in a Lane you control, the first enemy Identity to damage it each turn loses 1 MP.",
  T('Taxing', 'damage', [drain(1, 'ev.source')], '', { when: { inOwnLane: true }, ev: { byEnemyUnit: true }, limit: 'turn' }));
shared('Silviculturist', 'Monopoly', 'Community',
  "Passive — If every friendly Identity in this Identity's Lane shares its Faction, reduce the first damage each turn to a friendly Structure in that Lane by 100.",
  S('Community', { k: 'defense', n: 100, first: true, to: { kind: 'struct', side: 'own', lane: 'self' }, srcWhen: { laneFaction: true } }));
shared('Silviculturist', 'Labor', 'Upkeep',
  "Triggered — Once per turn, after this Identity attacks or resolves an activated ability, restore 100 BP to one friendly Structure within 2 tiles of it.",
  T('Upkeep', ['attackDone', 'ability'], [repair(100, { kind: 'struct', side: 'own', within: 2, pick: 'nearest' })], '', { when: NEAR, limit: 'turn' }));
shared('Silviculturist', 'Infrastructure', 'Close To Home',
  "Passive — While this Identity is within 2 tiles of a friendly Structure, reduce the first damage it would take each turn by 100.",
  S('Close To Home', { k: 'defense', n: 100, first: true, when: NEAR }));
shared('Silviculturist', 'Persistence', 'Last Stand',
  "Passive — Once per turn, if this Identity would fall to 0 BP within 2 tiles of a friendly Structure, it stays at 100 BP instead.",
  S('Last Stand', { k: 'lastStand', keep: 100, when: NEAR, label: 'Last Stand' }));
shared('Silviculturist', 'Erosion', 'Think Twice',
  "Triggered — While this Identity is in a Lane you control, the first enemy Identity to damage it each turn receives -25% of this Identity's printed SP until the end of that enemy's next activation.",
  T('Think Twice', 'damage', [buff('sp', { spPct: -25 }, 'act', 'ev.source')], '', { when: { inOwnLane: true }, ev: { byEnemyUnit: true }, limit: 'turn' }));
shared('Silviculturist', 'Predation', 'Territorial',
  "Passive — This Identity gains +25% of its printed SP when attacking an enemy Identity in a Lane you control.",
  S('Territorial', { k: 'attack', spPct: 25, when: { tgtUnit: true, tgtInOwnLane: true } }));

// ---- Hydrologist: fluid movers who turn MP and repositioning into tempo -------
shared('Hydrologist', 'Ancestry', 'Tag Along',
  "Reaction — After another friendly Identity of the same Faction ends a move within 2 tiles of this Identity, you may move this Identity 1 tile. Once per turn.",
  T('Tag Along', 'move', [steps(1, 'self')], '', { who: 'ally', sameFaction: true, ev: { endNear: 2 }, limit: 'turn' }));
shared('Hydrologist', 'Succulence', 'Afterthought',
  "Triggered — After this Identity resolves its first attack or ability costing at least 1 MP during its activation, restore 1 MP to it.",
  T('Afterthought', 'mpSpent', [mp(1, 'self')], '', { when: { activating: true }, limit: 'act' }));
shared('Hydrologist', 'Stagnation', 'Off Balance',
  "Triggered — The first time each turn this Identity targets an enemy Identity with an ability, that enemy loses 1 AP through the end of its next activation.",
  T('Off Balance', 'ability', [lose('ap', 1, 'act', 'ev.enemyTargets')], '', { ev: { enemyTargeted: true }, limit: 'turn' }));
shared('Hydrologist', 'Hardpan', 'Roll With It',
  "Passive — Reduce each forced move caused by an enemy effect against this Identity by 1 tile. Reaction — After that effect resolves, you may move this Identity 1 tile, even if the distance was reduced to 0.",
  [S('Roll With It', { k: 'forcedReduce', n: 1 }), T('Roll With It', 'forced', [steps(1, 'self')], '', { ev: { byEnemy: true } })]);
shared('Hydrologist', 'Friction', 'Brush By',
  "Reaction — After this Identity finishes a move that brought it adjacent to an enemy Identity, you may move it 1 more tile. Once per turn.",
  T('Brush By', 'move', [steps(1, 'self')], '', { ev: { adjEnemyAfter: true }, limit: 'turn' }));
shared('Hydrologist', 'Scarcity', 'Running On Empty',
  "Passive — While this Identity has 1 MP or less, it gains 1 AP.",
  S('Running On Empty', { k: 'stat', stat: 'ap', n: 1, when: { mpMax: 1 } }));
shared('Hydrologist', 'Obscurity', 'Room To Breathe',
  "Triggered — After this Identity moves at least 2 tiles without becoming adjacent to an enemy Identity, it gains 1 RP for the rest of its activation. Once per activation.",
  T('Room To Breathe', 'move', [buff('rp', 1, 'act', 'self')], '', { ev: { minSteps: 2, adjEnemyAfter: false }, limit: 'act' }));
shared('Hydrologist', 'Seclusion', 'Spotlight',
  "Triggered — At the start of this Identity's activation, if it has no adjacent friendly Identity, it gains 1 AP and 1 RP for this activation.",
  T('Spotlight', 'actStart', [buff('ap', 1, 'act', 'self'), buff('rp', 1, 'act', 'self')], '', { when: { adjAlly: false } }));
shared('Hydrologist', 'Venom', 'Setback',
  "Triggered — The first time each turn this Identity deals ability damage to an enemy Identity, that enemy loses 1 AP through the end of its next activation.",
  T('Setback', 'dealt', [lose('ap', 1, 'act', 'ev.target')], '', { ev: { ability: true, tgtEnemyUnit: true }, limit: 'turn' }));
shared('Hydrologist', 'Monopoly', 'Follow The Leader',
  "Reaction — When the first friendly Identity starts a move in this Identity's Lane each turn, you may extend that move by 1 tile if all friendly Identities there share this Identity's Faction.",
  T('Follow The Leader', 'move', [steps(1, 'ev.unit')], '', { who: 'allyOrSelf', sameFaction: true, inLane: true, when: { laneFaction: true }, limit: 'turn' }));
shared('Hydrologist', 'Labor', 'Next Step',
  "Activated · 0 MP — Move this Identity 1 tile. Use only after it has spent at least 2 MP this activation. Once per activation.",
  T('Next Step', 'mpSpent', [steps(1, 'self')], '', { ev: { actSpentMin: 2 }, when: { activating: true }, limit: 'act' }));
shared('Hydrologist', 'Infrastructure', 'Extended Radius',
  "Passive — While this Identity is within 2 tiles of a friendly Structure, its abilities gain 1 RP. Reaction — After one of those abilities resolves, you may move this Identity 1 tile. Once per turn.",
  [S('Extended Radius', { k: 'rangeBonus', n: 1, srcWhen: NEAR }), T('Extended Radius', 'ability', [steps(1, 'self')], '', { when: NEAR, limit: 'turn' })]);
shared('Hydrologist', 'Persistence', 'Spaced Out',
  "Reaction — The first time this Identity spends its last MP during its activation, you may move it 1 tile immediately.",
  T('Spaced Out', 'mpZero', [steps(1, 'self')], '', { when: { activating: true }, limit: 'act' }));
shared('Hydrologist', 'Erosion', 'Shove',
  "Triggered — The first time each turn this Identity forcibly moves an enemy Identity, deal 100 damage to that enemy.",
  T('Shove', 'forcedEnemy', [dmg(100, 'ev.target')], '', { limit: 'turn' }));
shared('Hydrologist', 'Predation', 'Pursuit',
  "Reaction — After an effect moves an enemy Identity that ends within this Identity's Range, you may move this Identity 1 tile closer to that enemy. Once per turn.",
  T('Pursuit', 'forced', [steps(1, 'self')], '', { who: 'enemy', near: 'rp', limit: 'turn' }));

// ---- Understory: swift skirmishers who reward moving together ----------------
shared('Understory', 'Ancestry', 'Encouraged',
  "Triggered — If this Identity starts its activation adjacent to another friendly Identity of the same Faction, it gains 1 AP for this activation.",
  T('Encouraged', 'actStart', [buff('ap', 1, 'act', 'self')], '', { when: { adjAllyFaction: true } }));
shared('Understory', 'Succulence', 'Walk It Off',
  "Triggered — After this Identity moves a total of at least 3 tiles during its activation, restore 100 BP to it. Once per activation.",
  T('Walk It Off', 'move', [heal(100, 'self')], '', { ev: { minSteps: 3 }, limit: 'act' }));
shared('Understory', 'Stagnation', 'Outnumbered',
  "Passive — An enemy Identity adjacent to both this Identity and another friendly Identity has 1 less AP. Multiple copies of Outnumbered do not stack.",
  S('Outnumbered', { k: 'stat', stat: 'ap', n: -1, to: { side: 'enemy', within: 1, when: { adjEnemies: 2 } }, unique: 'outnumbered' }));
shared('Understory', 'Hardpan', 'Steady',
  "Passive — While this Identity is adjacent to another friendly Identity, reduce the first forced movement from an enemy effect each turn by 1 tile.",
  S('Steady', { k: 'forcedReduce', n: 1, first: true, when: { adjAlly: true } }));
shared('Understory', 'Friction', 'Back Up',
  "Passive — While this Identity is adjacent to another friendly Identity, its damaging retaliations deal extra damage equal to 25% of this Identity's printed SP.",
  S('Back Up', { k: 'retalBonus', spPct: 25, when: { adjAlly: true } }));
shared('Understory', 'Scarcity', 'Swiftness',
  "Passive — While enemy Identities outnumber friendly Identities in this Identity's Lane, this Identity gains 1 AP. Triggered — After this Identity ends a move adjacent to one or more friendly Identities, choose one of them. It gains 1 AP during its next activation.",
  [S('Swiftness', { k: 'stat', stat: 'ap', n: 1, when: { outnumbered: true } }),
    T('Swiftness', 'move', [buff('ap', 1, 'act', { side: 'ally', within: 1, pick: 'nearest' })], '', { ev: { adjAllyAfter: true }, limit: 'act' })]);
shared('Understory', 'Obscurity', 'Head Start',
  "Reaction — At the start of this Identity's activation, if it is adjacent to another friendly Identity, you may move it 1 tile without spending AP.",
  T('Head Start', 'actStart', [steps(1, 'self')], '', { when: { adjAlly: true } }));
shared('Understory', 'Seclusion', 'Free Roam',
  "Triggered — If this Identity starts its activation without an adjacent friendly Identity, it gains 2 AP until it becomes adjacent to a friendly Identity or this activation ends.",
  T('Free Roam', 'actStart', [buff('ap', 2, 'act', 'self')], '', { when: { adjAlly: false } }));
shared('Understory', 'Venom', 'Wear Down',
  "Triggered — When this Identity and another friendly Identity have both damaged the same enemy Identity this turn, reduce that enemy's next BP restoration by 100. Once per turn.",
  T('Wear Down', 'dealt', [healCut(100, 'ev.target')], '', { ev: { tgtDamagedByAlly: true, tgtEnemyUnit: true }, limit: 'turn' }));
shared('Understory', 'Monopoly', 'Room For One More',
  "Passive — If all friendly Identities in this Identity's Lane share its Faction, the friendly Structure there gains 1 Housing. Multiple copies of Room For One More do not stack.",
  S('Room For One More', { k: 'housing', n: 1, to: { kind: 'struct', side: 'own', lane: 'self' }, srcWhen: { laneFaction: true }, unique: 'roomForOneMore' }));
shared('Understory', 'Labor', 'After You',
  "Reaction — After this Identity spends its last AP on movement during its activation, you may move one adjacent friendly Identity 1 tile.",
  T('After You', 'move', [steps(1, { side: 'own', within: 1, pick: 'nearest' })], '', { ev: { usedAllAp: true }, limit: 'act' }));
shared('Understory', 'Infrastructure', 'Long Leash',
  "Triggered — If this Identity starts its activation within 2 tiles of a friendly Structure, it gains 1 AP for this activation.",
  T('Long Leash', 'actStart', [buff('ap', 1, 'act', 'self')], '', { when: NEAR }));
shared('Understory', 'Persistence', 'Take My Place',
  "Reaction — When this Identity is defeated, you may immediately move one adjacent friendly Identity into the tile it vacated.",
  T('Take My Place', 'defeat', [steps(1, { side: 'own', within: 1, pick: 'nearest' })], ''));
shared('Understory', 'Erosion', 'Follow-Up',
  "Passive — This Identity gains +25% of its printed SP when attacking an enemy another friendly Identity attacked earlier this turn.",
  S('Follow-Up', { k: 'attack', spPct: 25, when: { tgtAttackedByAlly: true } }));
shared('Understory', 'Predation', 'Boxed In',
  "Passive — This Identity gains +25% of its printed SP when attacking an enemy adjacent to at least two other friendly Identities.",
  S('Boxed In', { k: 'attack', spPct: 25, when: { tgtUnit: true, tgtAdjAllies: 2 } }));

// ---- Poacher: hunters with the highest Soul -------------------------------------
shared('Poacher', 'Ancestry', 'Ganged Up',
  "Passive — This Identity gains +25% of its printed SP when attacking an enemy already damaged this turn by another friendly Identity of the same Faction as this Identity.",
  S('Ganged Up', { k: 'attack', spPct: 25, when: { tgtDamagedByAllyFaction: true } }));
shared('Poacher', 'Succulence', 'Still Standing',
  "Triggered — Whenever this Identity defeats an enemy Identity, restore 200 BP to this Identity.",
  T('Still Standing', 'kill', [heal(200, 'self')], ''));
shared('Poacher', 'Stagnation', 'Sitting Duck',
  "Passive — This Identity gains +25% of its printed SP when attacking an enemy Identity that completed its last activation without moving.",
  S('Sitting Duck', { k: 'attack', spPct: 25, when: { tgtStill: true } }));
shared('Poacher', 'Hardpan', 'Agitation',
  "Triggered — After an enemy effect forcibly moves this Identity, its next attack this turn deals extra damage equal to 25% of this Identity's printed SP.",
  T('Agitation', 'forced', [nextAttack({ spPct: 25 }, 'self')], '', { ev: { byEnemy: true } }));
shared('Poacher', 'Friction', 'Face To Face',
  "Passive — This Identity gains +25% of its printed SP when attacking an adjacent enemy Identity.",
  S('Face To Face', { k: 'attack', spPct: 25, when: { tgtUnit: true, tgtAdj: true } }));
shared('Poacher', 'Scarcity', 'All Natural',
  "Passive — While this Identity has no Equipment or Consumables attached, it gains +25% of its printed SP.",
  S('All Natural', { k: 'stat', stat: 'sp', spPct: 25, when: { bare: true } }));
shared('Poacher', 'Obscurity', 'Long Shot',
  "Passive — When this Identity attacks a target at least 3 tiles away, the attack deals extra damage equal to 25% of this Identity's printed SP.",
  S('Long Shot', { k: 'attack', spPct: 25, when: { tgtDistMin: 3 } }));
shared('Poacher', 'Seclusion', 'Solo Act',
  "Passive — While this Identity has no adjacent friendly Identity, it gains +25% of its printed SP.",
  S('Solo Act', { k: 'stat', stat: 'sp', spPct: 25, when: { adjAlly: false } }));
shared('Poacher', 'Venom', 'Shaken',
  "Triggered — The first enemy Identity damaged by this Identity each turn receives -25% of this Identity's printed SP until the end of that enemy's next activation.",
  T('Shaken', 'dealt', [buff('sp', { spPct: -25 }, 'act', 'ev.target')], '', { ev: { tgtEnemyUnit: true }, limit: 'turn' }));
shared('Poacher', 'Monopoly', 'Home Team',
  "Passive — If all friendly Identities in this Identity's Lane share its Faction, this Identity gains +25% of its printed SP when attacking an enemy in that Lane.",
  S('Home Team', { k: 'attack', spPct: 25, when: { laneFaction: true, tgtSameLane: true } }));
shared('Poacher', 'Labor', 'Charge',
  "Passive — After this Identity moves at least 2 tiles during its activation, its next attack that activation deals extra damage equal to 25% of this Identity's printed SP.",
  S('Charge', { k: 'attack', spPct: 25, when: { movedMin: 2 } }));
shared('Poacher', 'Infrastructure', 'First Impression',
  "Passive — On the turn this Identity is summoned, its first attack against an enemy Identity or Structure in its summoning Lane deals extra damage equal to 25% of this Identity's printed SP.",
  S('First Impression', { k: 'attack', spPct: 25, first: true, when: { summonedThisTurn: true, tgtSummonLane: true } }));
shared('Poacher', 'Persistence', 'Danger Zone',
  "Passive — While this Identity has 200 BP or less, it gains +25% of its printed SP.",
  S('Danger Zone', { k: 'stat', stat: 'sp', spPct: 25, when: { bpMax: 200 } }));
shared('Poacher', 'Erosion', 'Tear It Down',
  "Passive — This Identity gains +50% of its printed SP when attacking a Structure.",
  S('Tear It Down', { k: 'attack', spPct: 50, vsStruct: true }));
shared('Poacher', 'Predation', 'On The Ropes',
  "Passive — This Identity gains +50% of its printed SP when attacking an enemy at half its maximum BP or less.",
  S('On The Ropes', { k: 'attack', spPct: 50, when: { tgtHalf: true } }));

// ---- Forager: resourceful survivors who stretch MP and Consumables -------------
shared('Forager', 'Ancestry', 'Peace of Mind',
  "Triggered — The first time each turn another friendly Identity of the same Faction uses a Consumable in this Identity's Lane, restore 1 MP to this Identity.",
  T('Peace of Mind', 'consume', [mp(1, 'self')], '', { who: 'ally', sameFaction: true, inLane: true, limit: 'turn' }));
shared('Forager', 'Succulence', 'Well Fed',
  "Passive — When a Consumable restores BP to this Identity, it restores 100 more BP. When it restores MP, it restores 1 more MP.",
  S('Well Fed', { k: 'healBonus', n: 100, mp: 1 }));
shared('Forager', 'Stagnation', 'Taking Note',
  "Triggered — The first time each turn an enemy Identity ends its activation within 2 tiles of this Identity without having moved, restore 1 MP to this Identity.",
  T('Taking Note', 'actEnd', [mp(1, 'self')], '', { who: 'enemy', near: 2, ev: { moved: false }, limit: 'turn' }));
shared('Forager', 'Hardpan', 'Refuse',
  "Reaction · 1 MP — When an enemy effect would forcibly move this Identity, prevent that movement.",
  S('Refuse', { k: 'refuse', mp: 1 }));
shared('Forager', 'Friction', 'Give and Take',
  "Triggered — The first time each turn this Identity has both dealt and taken damage that turn, restore 1 MP to it.",
  [T('Give and Take', 'damage', [mp(1, 'self')], '', { when: { dealtThisTurn: true }, limit: 'turn', limitKey: 'giveTake' }),
    T('Give and Take', 'dealt', [mp(1, 'self')], '', { when: { damagedThisTurn: true }, limit: 'turn', limitKey: 'giveTake' })]);
shared('Forager', 'Scarcity', 'Resourceful',
  "Passive — While you have 3 or fewer cards in hand, this Identity's first activated ability each turn costs 1 less MP.",
  S('Resourceful', { k: 'cost', n: -1, first: true, when: { handMax: 3 } }));
shared('Forager', 'Obscurity', 'Unbothered',
  "Passive — If no enemy effect has targeted this Identity since its last activation ended, its first activated ability this turn costs 1 less MP. Requires a previous activation.",
  S('Unbothered', { k: 'cost', n: -1, first: true, when: { untargeted: true } }));
shared('Forager', 'Seclusion', 'Alone Time',
  "Activated · 0 MP — Restore 1 MP to this Identity if it has no adjacent friendly Identity. Use only after it has spent MP this activation. Once per turn.",
  T('Alone Time', 'mpSpent', [mp(1, 'self')], '', { when: { activating: true, adjAlly: false }, limit: 'turn' }));
shared('Forager', 'Venom', 'Side Effect',
  "Triggered — After this Identity uses a Consumable, choose an enemy Identity damaged by this Identity this turn. It loses 1 MP. Once per turn.",
  T('Side Effect', 'consume', [drain(1, { side: 'enemy', pick: 'nearest', when: { hitBySelf: true } })], '', { limit: 'turn' }));
shared('Forager', 'Monopoly', 'Extra Servings',
  "Passive — If all friendly Identities in this Identity's Lane share its Faction, the first Consumable this Identity uses each turn restores 100 more BP or 1 more MP, matching the resource restored.",
  S('Extra Servings', { k: 'healBonus', n: 100, mp: 1, first: true, when: { laneFaction: true } }));
shared('Forager', 'Labor', 'Honest Work',
  "Triggered — Once per turn, after this Identity resolves an Equipment or Consumable effect during its activation, restore 1 MP to it if it already attacked or used an activated ability this activation.",
  T('Honest Work', 'consume', [mp(1, 'self')], '', { when: { combatThisAct: true }, limit: 'turn' }));
shared('Forager', 'Infrastructure', 'At Ease',
  "Passive — While this Identity is within 2 tiles of a friendly Structure, its first activated ability each turn costs 1 less MP.",
  S('At Ease', { k: 'cost', n: -1, first: true, when: NEAR }));
shared('Forager', 'Persistence', 'Restock',
  "Reaction — After this Identity uses and discards an attached Consumable, you may attach a Consumable from your hand to an empty Consumable slot on this Identity. Once per turn.",
  T('Restock', 'consume', [attachFromHand('Consumable', 'self')], '', { limit: 'turn' }));
shared('Forager', 'Erosion', 'Shake Down',
  "Triggered — The first time each turn this Identity damages an enemy Identity with Equipment, restore 1 MP to this Identity. The first time any of that Equipment is discarded later this turn, draw 1 card, then discard 1 card if you drew one.",
  T('Shake Down', 'dealt', [mp(1, 'self')], '', { when: { equipped: true }, ev: { tgtEnemyUnit: true }, limit: 'turn' }));
shared('Forager', 'Predation', 'Keep It Coming',
  "Triggered — Whenever this Identity defeats an enemy Identity, restore 1 MP to this Identity. If it has an empty Consumable slot, you may attach a Consumable from your hand to that slot.",
  T('Keep It Coming', 'kill', [mp(1, 'self'), attachFromHand('Consumable', 'self')], ''));

for (const sh of Object.values(SHARED)) for (const p of sh.parts) { p.text = p.text || sh.text; p.shared = true; }

export function sharedFor(cls, arch) { return SHARED[cls + ':' + arch] || null; }

// Rarity-scaled SP modifiers (Section 3.2): spPct is a share of the printed SP of the Identity
// carrying the ability, calculated once from that card's printed value. Returns the parts with
// every spPct replaced by its whole-number amount, and the text with the amount shown.
export const spShare = (sp, pct) => Math.round(((sp || 0) * pct) / 100);
function resolve(v, sp) {
  if (Array.isArray(v)) return v.map((x) => resolve(x, sp));
  if (!v || typeof v !== 'object') return v;
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === 'spPct') return spShare(sp, v.spPct);
  const out = {};
  for (const k of keys) {
    if (k === 'spPct') out.n = spShare(sp, v.spPct);
    else out[k] = resolve(v[k], sp);
  }
  return out;
}
export function sharedPartsFor(sh, sp) { return sh ? resolve(sh.parts, sp) : []; }
export function sharedTextFor(sh, sp) {
  if (!sh) return '';
  return sh.text.replace(/([+-]?)(\d+)% of (its|this Identity's) printed SP/g, (m, sign, pct) => `${m} (${sign || '+'}${spShare(sp, +pct)} SP)`);
}
export function allShared() { return Object.values(SHARED); }
export const SHARED_COUNT = () => Object.keys(SHARED).length;
