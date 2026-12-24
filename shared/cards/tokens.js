// Token Identities. Created by effects, never part of a deck, never in packs.
// A token leaves play entirely when defeated or returned to hand (GDD 18.17).
// Stats are explicit and deliberately low; tokens never carry Equipment.

import { A, S, dmg, heal, root, fxStat, fxDefense, enemy } from './dsl.js';

export const TOKENS = [
  { id: 'TK-fledgling', n: 'Fledgling', f: 'Feathered', e: '🐣', loc: 'Winged', atk: 'Bite',
    stats: { bp: 300, sp: 150, mp: 2, ap: 5, rp: 1 },
    ab: [], fl: 'All beak and enthusiasm.' },
  { id: 'TK-wisp', n: 'Ancestor Wisp', f: 'Ghoul', e: '🫧', loc: 'Amorphous', atk: 'Pulse',
    stats: { bp: 250, sp: 150, mp: 2, ap: 4, rp: 2 },
    ab: [S('Incorporeal', fxDefense(50, { attackOnly: true }), 'Attack and retaliation damage this token receives is reduced by 50.')],
    fl: 'A memory with a glow and a grudge.' },
  { id: 'TK-ant', n: 'Worker Ant', f: 'Artho', e: '🐜', loc: 'Multi-legged', atk: 'Bite',
    stats: { bp: 350, sp: 150, mp: 2, ap: 4, rp: 1 },
    ab: [], fl: 'It has a job. The job is you.' },
  { id: 'TK-drone', n: 'Gear Drone', f: 'Knot-Bot', e: '🤖', loc: 'Mechanical', atk: 'Beam',
    stats: { bp: 400, sp: 150, mp: 2, ap: 4, rp: 2 },
    ab: [A('Zap', 2, [enemy(2)], [dmg(150, 'T0')], 'Deal 150 damage to an enemy Identity within 2 tiles.', { recipe: 'Beam' })],
    fl: 'Mass-produced, single-minded, slightly smoking.' },
  { id: 'TK-spiderling', n: 'Spiderling', f: 'Artho', e: '🕷️', loc: 'Multi-legged', atk: 'Bite',
    stats: { bp: 250, sp: 150, mp: 2, ap: 5, rp: 1 },
    ab: [A('Sticky Thread', 2, [enemy(1)], [root('T0', 'act')], 'Root an adjacent enemy Identity until the end of its next activation.', { recipe: 'Projectile' })],
    fl: 'Small enough to miss. Too many to ignore.' },
  { id: 'TK-sapling', n: 'Sapling', f: 'Ghoul', e: '🌱', loc: 'Amorphous', atk: 'Slam',
    stats: { bp: 400, sp: 100, mp: 2, ap: 2, rp: 1 },
    ab: [S('Taking Root', fxStat('bp', 100, { when: { inOwnLane: true } }), 'While in a Lane your team controls, this token has +100 BP.')],
    fl: 'Plant it and wait. Then wait a bit longer.' },
  { id: 'TK-echo', n: 'Echo', f: 'Unnatural', e: '🪞', loc: 'Amorphous', atk: 'Pulse',
    stats: { bp: 300, sp: 200, mp: 2, ap: 4, rp: 2 },
    ab: [A('Reverberate', 2, [], [heal(100, { side: 'ally', within: 1 })], 'Restore 100 BP to each friendly Identity adjacent to this token.', { recipe: 'Pulse' })],
    fl: 'It copies everything except the part that made the original real.' },
  // Threat Identity (official rules 3.14): summoned by The Unraveller Wakes; it never leaves the Void.
  { id: 'TK-unraveller', n: 'The Unraveller', f: 'Unnatural', e: '🕳️', loc: 'Amorphous', atk: 'Pulse', voidBound: true,
    stats: { bp: 3400, sp: 1000, mp: 6, ap: 4, rp: 3 },
    ab: [A('Unravel', 3, [], [dmg(400, { side: 'enemy', within: 2 })], 'Deal 400 damage to each enemy Identity within 2 tiles of The Unraveller.', { recipe: 'Pulse' })],
    fl: 'A Threat Identity. It cannot leave the Void, and it does not need to.' },
];
