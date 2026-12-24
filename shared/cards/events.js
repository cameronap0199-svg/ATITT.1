// Knotwood Forest — 25 Events, five per Event Class (official TCG rules, Section 3.14).
// Object: persistent terrain on one or more connected tiles anywhere, the Void included; it may
// block movement or grant effects on entry or while standing on it (shared/objects.js).
// Space-Time: battlefield positions, deck order and discard piles. Phenomenon: a rule for every
// player for the rest of the match (one copy of each at a time). Revelation: hidden information.
// Threat: buildup Events place Threat Signs in the Void; retrieve two to summon The Unraveller,
// a Threat Identity that cannot leave the Void.
// An Event with a duration stays on the field and its abilities (`ab`) apply until it ends;
// instant Events resolve and are discarded.

import { T, S, A, dmg, heal, mp, stun, steps, draw, recover, survive, swap, teleport, lose, own, tile, fxStat, fxDefense } from './dsl.js';

const ev = (targets, ops, x = {}) => ({ timing: 'main', targets, ops, ...x });
const MINE = { side: 'own' };
const FOES = { side: 'enemy' };
const ALL = { side: 'any' };
const R = (n) => ({ rounds: n });
const MATCH = 'match';
const place = (shape, label) => tile(null, { footprint: shape, label });
const voidTile = (label) => tile(null, { voidOnly: true, footprint: 'single', label });
const SIGN = { sign: true };
const ON_IT = { side: 'any', when: { onObject: true } };

export const EVENTS = [
  // ===================================================================== Object
  { n: 'Supply Crate', c: 'Object', r: 'Base', e: '📦',
    play: ev([place('single', 'Choose an empty tile for the Crate')], [], { object: { shape: 'single', consumed: true, enter: [mp(1, 'self'), draw(1)] } }),
    text: 'Object (1 tile). Place it on an empty tile. The first Identity to enter it restores 1 MP and its controller draws 1 card; then the Crate is used up.',
    fl: 'Stamped PROPERTY OF DR. KNOTWOOD. Finders keepers.' },
  { n: 'Lost Lantern', c: 'Object', r: 'Bronze', e: '🏮',
    play: ev([place('single', 'Choose an empty tile for the Lantern')], [], { object: { shape: 'single' } }),
    ab: [S('Lantern Light', fxStat('rp', 1, { to: ON_IT }), 'An Identity standing on the Lantern has +1 RP.')],
    text: 'Object (1 tile). Place it on an empty tile. An Identity standing on it has +1 RP.',
    fl: 'Someone left it burning on a stump. Someone always does.' },
  { n: 'Abandoned Cart', c: 'Object', r: 'Silver', e: '🛒',
    play: ev([place('line2', 'Choose where the Cart starts (it runs one tile to the east)')], [], { object: { shape: 'line2', block: true } }),
    ab: [S('Cover', fxDefense(100, { to: { side: 'any', when: { nearObject: 1 } }, ranged: true, attackOnly: true }), 'Attacks from 2 or more tiles away deal 100 less damage to Identities next to the Cart.')],
    text: 'Object (2 tiles in a row). Place it on empty tiles. It blocks movement. Attacks from 2 or more tiles away deal 100 less damage to Identities next to it.',
    fl: 'One wheel missing, two crates intact, and no owner in sight.' },
  { n: 'The Broken Clock', c: 'Object', r: 'Gold', e: '🕰️',
    play: ev([place('L3', 'Choose the corner tile of the Clock (L-shaped: east and south)')], [], { object: { shape: 'L3', enter: [{ op: 'stat', stat: 'ap', n: 2, dur: 'act', to: 'self' }] } }),
    text: 'Object (3 tiles, L-shaped). Place it on empty tiles. An Identity that enters it gains 2 AP until the end of its activation.',
    fl: 'Right twice a day, and stubborn the rest of the time.' },
  { n: "Dr. Knotwood's Blueprint", c: 'Object', r: 'Crystal', e: '📐', faction: 'Character',
    play: ev([place('line3', 'Choose where the Blueprint starts (it runs two tiles to the east)')], [], { object: { shape: 'line3', block: true } }),
    ab: [S('Workshop', fxStat('mp', 1, { to: { side: 'own', when: { nearObject: 1 } } }), 'Identities you control next to the Blueprint have +1 MP.')],
    text: 'Object (3 tiles in a row). Place it on empty tiles. It blocks movement. Identities you control next to it have +1 MP.',
    fl: 'Scribbled on the back of a napkin. Works perfectly, somehow.' },

  // ===================================================================== Space-Time
  { n: 'Déjà Vu', c: 'Space-Time', r: 'Base', e: '🔂',
    play: ev([], [recover('Action', 1)]),
    text: 'Return the most recent Action from your discard pile to your hand.',
    fl: 'Haven\'t we done this before? Haven\'t we done this before?' },
  { n: 'Slow Hour', c: 'Space-Time', r: 'Bronze', e: '⏳',
    play: ev([own(null, { label: 'Choose one of your Identities' }), own(null, { label: 'Choose another of your Identities' })], [swap('T0', 'T1')]),
    text: 'Choose two Identities you control. They swap places.',
    fl: 'Every second stretches like warm sap, and somehow you end up over there.' },
  { n: 'Rewind', c: 'Space-Time', r: 'Silver', e: '⏪',
    play: ev([], [{ op: 'reshuffle' }, draw(2)]),
    text: 'Shuffle your discard pile into your deck, then draw 2 cards.',
    fl: 'As if it never happened. Which, technically, it now didn\'t.' },
  { n: 'Stopped Time', c: 'Space-Time', r: 'Gold', e: '⏸️',
    play: ev([own()], [stun({ side: 'enemy', within: 2, of: 'T0' }, 'act')]),
    text: 'Choose an Identity you control. Stun each enemy Identity within 2 tiles of it until the end of its next activation.',
    fl: 'Raindrops hang in the air. Leaves hang mid-fall. Only you can move.' },
  { n: 'The Tear Widens', c: 'Space-Time', r: 'Crystal', e: '🌀', faction: 'Unnatural',
    play: ev([own(null, { label: 'Choose one of your Identities' }), tile(null, { label: 'Choose any empty tile, the Void included' })], [teleport('T0', 1), survive(R(2))]),
    text: 'Move an Identity you control to any empty tile, the Void included. For 2 rounds, you cannot be eliminated.',
    fl: 'For a moment the forest and the other place overlap, and everything is possible.' },

  // ===================================================================== Phenomenon
  { n: 'Drizzle', c: 'Phenomenon', r: 'Base', e: '🌦️',
    play: ev([], [], { duration: MATCH }),
    ab: [S('Drizzle', fxStat('rp', -1, { to: ALL, min: 1 }), 'All Identities have -1 RP (minimum 1).')],
    text: 'For the rest of the match, all Identities have -1 RP (minimum 1).',
    fl: 'Not enough to stop anything. Just enough to ruin everything.' },
  { n: 'Truce Banner', c: 'Phenomenon', r: 'Bronze', e: '🏳️',
    play: ev([], [], { duration: MATCH }),
    ab: [S('Truce', { k: 'retalCost', n: -1, to: ALL }, 'Retaliations cost 1 MP rather than 2.')],
    text: 'For the rest of the match, basic retaliations cost 1 MP rather than 2.',
    fl: 'White cloth on a stick. Everybody honours it, mostly.' },
  { n: 'Heat Haze', c: 'Phenomenon', r: 'Silver', e: '🌡️',
    play: ev([], [], { duration: MATCH }),
    ab: [S('Heat Haze', { k: 'attackCost', set: 1, to: ALL }, 'Basic attacks cost 1 MP rather than 2.')],
    text: 'For the rest of the match, basic attacks cost 1 MP rather than 2.',
    fl: 'The air ripples. Every swing comes a little easier, and so does every answer.' },
  { n: 'Hailstorm', c: 'Phenomenon', r: 'Gold', e: '🌨️',
    play: ev([], [], { duration: MATCH }),
    ab: [S('Hail', fxStat('ap', -1, { to: ALL, min: 1 }), 'All Identities have -1 AP (minimum 1).')],
    text: 'For the rest of the match, all Identities have -1 AP (minimum 1).',
    fl: 'Stones of ice the size of acorns. The squirrels are furious.' },
  { n: 'Aurora of the Tear', c: 'Phenomenon', r: 'Crystal', e: '🌌', faction: 'Unnatural',
    play: ev([], [], { duration: MATCH }),
    ab: [S('Aurora', fxStat('mp', 1, { to: ALL }), 'All Identities have +1 MP.')],
    text: 'For the rest of the match, all Identities have +1 MP.',
    fl: 'Green and violet ribbons over the canopy, singing in a key no bird knows.' },

  // ===================================================================== Revelation
  { n: "Owl's Watch", c: 'Revelation', r: 'Base', e: '🦉', faction: 'Feathered',
    play: ev([], [{ op: 'reveal', dur: 'turn' }, draw(1)]),
    text: 'Each opponent reveals their hand to you until the end of your turn. Draw 1 card.',
    fl: 'Nothing moves in the forest that the owl has not already counted.' },
  { n: 'Trading Post', c: 'Revelation', r: 'Bronze', e: '⚖️',
    play: ev([], [{ op: 'revealTop', n: 3, type: 'Identity' }]),
    text: 'Reveal the top 3 cards of your deck. Put the Identities among them into your hand and the rest on the bottom of your deck.',
    fl: 'Three acorns for a button. Final offer.' },
  { n: 'Ancestor Night', c: 'Revelation', r: 'Silver', e: '🕯️', faction: 'Ghoul',
    play: ev([], [{ op: 'reveal', dur: 'turn' }, { op: 'discardType', types: ['Action', 'Event'] }]),
    text: 'Each opponent reveals their hand to you until the end of your turn and discards a random Action or Event from it.',
    fl: 'Set an extra place at the table. The ancestors see every card you hold.' },
  { n: 'The Long Look', c: 'Revelation', r: 'Gold', e: '🔭',
    play: ev([], [{ op: 'reveal', dur: R(2) }], { duration: R(2) }),
    ab: [T('Long Look', 'turnStart', [draw(1)], 'At the start of your turn, draw 1 card.', { who: 'controller' })],
    text: 'For 2 rounds, each opponent plays with their hand revealed to you, and you draw 1 card at the start of your turn.',
    fl: 'From the top of the old fire tower you can see every camp in Knotwood.' },
  { n: 'Truth of the Tear', c: 'Revelation', r: 'Crystal', e: '👁️', faction: 'Unnatural',
    play: ev([], [{ op: 'reveal', dur: 'turn' }, { op: 'truth', n: 3 }]),
    text: 'Each opponent reveals their hand to you, discards its 3 highest-rarity cards (ties: those held longest) and draws that many. You do not see the new cards.',
    fl: 'Look into the Tear and it looks back, and it tells everyone what you were hiding.' },

  // ===================================================================== Threat
  { n: 'Whisper in the Void', c: 'Threat', r: 'Base', e: '🌫️', faction: 'Unnatural',
    play: ev([voidTile('Choose an empty tile in the Void for the Threat Sign')], [draw(1)], SIGN),
    text: 'Threat. Place a Threat Sign on an empty tile in the Void, then draw 1 card. An Identity you control that enters the Sign retrieves it; an enemy Identity scatters it.',
    fl: 'At first it is only a sound under the wind.' },
  { n: 'Footprints in the Ash', c: 'Threat', r: 'Bronze', e: '🐾', faction: 'Unnatural',
    play: ev([voidTile('Choose an empty tile in the Void for the Threat Sign')], [steps(1, { side: 'own', when: { inVoid: true } })], SIGN),
    text: 'Threat. Place a Threat Sign on an empty tile in the Void. Each Identity you control in the Void gains 1 free step.',
    fl: 'Too large for anything that lives here. Too fresh to ignore.' },
  { n: 'The Sky Goes Dark', c: 'Threat', r: 'Silver', e: '🌑', faction: 'Unnatural',
    play: ev([voidTile('Choose an empty tile in the Void for the Threat Sign')], [lose('rp', 1, 'act', FOES)], SIGN),
    text: 'Threat. Place a Threat Sign on an empty tile in the Void. Enemy Identities lose 1 RP until the end of their next activation.',
    fl: 'Midday, and the birds have gone to roost.' },
  { n: 'Something Stirs', c: 'Threat', r: 'Gold', e: '🫨', faction: 'Unnatural',
    play: ev([voidTile('Choose an empty tile in the Void for the Threat Sign')], [mp(1, { side: 'own', when: { inVoid: true } })], SIGN),
    text: 'Threat. Place a Threat Sign on an empty tile in the Void. Restore 1 MP to each Identity you control in the Void.',
    fl: 'The ground of the Void rises and falls, like something breathing.' },
  { n: 'The Unraveller Wakes', c: 'Threat', r: 'Void', e: '🕳️', faction: 'Unnatural',
    play: ev([voidTile('Choose an empty tile in the Void for The Unraveller')], [], { threat: { id: 'TK-unraveller', signs: 2 }, req: { signs: 2 }, reqText: 'You need 2 retrieved Threat Signs.' }),
    text: 'Threat. Play only with 2 retrieved Threat Signs: spend them to summon The Unraveller, a Threat Identity token, on an empty tile in the Void. It can never leave the Void.',
    fl: 'Every thread of the forest pulls toward it.' },
];
