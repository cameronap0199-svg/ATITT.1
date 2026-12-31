// The Internal Card Editor's rules (GDD 18.21): the schema a card draft follows, live
// diagnostics, field-level differences between versions, the balance spreadsheet's import and
// export, and the review and publication workflow. Drafts are tested on the same engine as
// real matches (cardTests.js); a draft with undefined target, timing, cost or exception
// behaviour cannot be published.
import * as C from './constants.js';
import { OPS, CONDS } from './effects.js';
import { allCards, getCard, publishedCard, TOKENS, sharedFor, identityStats, TARGET_KINDS, ANCHORS, FX_KINDS, TRIGGER_EVENTS } from './cards/index.js';
import { draftOf, applyDraft, RULE_FIELDS } from './cards/draft.js';

export { draftOf, RULE_FIELDS };
export const cardFromDraft = (draft) => applyDraft(publishedCard(draft.id), draft, sharedFor);

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------
export const ABILITY_KINDS = ['active', 'trigger', 'static'];
export const SIDES = ['enemy', 'ally', 'own', 'any'];
export const LIMITS = ['turn', 'act', 'round', 'match'];
export const TIMINGS = ['main', 'response', 'any'];
export const WHO = ['self', 'bearer', 'controller', 'opponent', 'ally', 'allyOrSelf', 'enemy', 'any'];
export const PICKS = ['all', 'nearest', 'lowest', 'highest', 'strongest', 'wounded', 'random'];
export const AMOUNT_OF = ['sp', 'tgtMax', 'missing', 'tgtMissing', 'adjEnemies', 'adjAllies', 'lanes', 'structs', 'units', 'hand', 'mp', 'moved', 'ev', 'count', 'tgtAdjNamed', 'tgtStat', 'printedSp'];
// Event filters a trigger can add (ev), checked by the engine when its event happens.
export const EVENT_FILTERS = ['minSteps', 'adjEnemyAfter', 'adjAllyAfter', 'usedAllAp', 'byEnemy', 'byEnemyUnit', 'kind', 'ability', 'attack', 'tgtEnemyUnit', 'tgtStruct', 'moved',
  'endNear', 'type', 'actSpentMin', 'sameLane', 'ranged', 'consumable', 'tgtEquipped', 'tgtDamagedByAlly', 'minAmount', 'faction', 'token', 'enemyTargeted', 'cardType', 'viaSelf', 'tgtOtherAlly'];
// Animation references: how an ability looks, never what it does.
export const ANIMATION_REFS = [...C.ATTACK_RECIPES, 'Blink', 'Channel'];
export const DURATIONS = ['turn', 'act', 'nextAct', 'next', 'perm'];
export const DURATION_TEXT = {
  turn: 'until the end of this turn', act: 'until the end of its current or next activation', nextAct: 'until the end of its next activation',
  next: 'until the start of your next turn', perm: 'permanently', match: 'for the rest of the match',
};
export function durationText(dur) {
  if (typeof dur === 'string' && DURATION_TEXT[dur]) return DURATION_TEXT[dur];
  const r = dur && typeof dur === 'object' ? dur.rounds : typeof dur === 'string' && dur.startsWith('rounds:') ? Number(dur.slice(7)) : null;
  return r ? `until the start of your turn ${r} turn${r > 1 ? 's' : ''} from now` : null;
}
const validDur = (d) => durationText(d) != null;

const TARGET_KEYS = {
  unit: ['t', 'side', 'range', 'notSelf', 'self', 'selfOnly', 'near', 'within', 'withinOf', 'when', 'label', 'samePlane', 'plus', 'plusIf', 'relay', 'dup'],
  any: ['t', 'side', 'range', 'notSelf', 'self', 'selfOnly', 'near', 'within', 'withinOf', 'when', 'label', 'samePlane', 'plus', 'plusIf', 'relay', 'dup'],
  struct: ['t', 'side', 'range', 'near', 'within', 'withinOf', 'when', 'label'],
  tile: ['t', 'from', 'range', 'empty', 'laneOwn', 'adjEnemy', 'noVoid', 'voidOnly', 'footprint', 'label'],
  lane: ['t', 'side', 'occupied', 'zoned', 'label'],
  stack: ['t', 'kind', 'cardType', 'side', 'vsAlly', 'label'],
};
const SHORT_TARGETS = { enemy: 'unit', ally: 'unit', own: 'unit', otherAlly: 'unit', unit: 'unit', enemyStruct: 'struct', ownStruct: 'struct' };
const SELECTOR_KEYS = ['side', 'within', 'includeSelf', 'faction', 'kind', 'of', 'lane', 'when', 'cls', 'pick', 'exceptOf', 'damaged', 'n', 'element', 'behind', 'line', 'len', 'inRp', 'name', 'except'];
const STACK_KINDS = ['attack', 'ability', 'card', 'consumable', 'any'];

// Each operation: the parameters the engine reads, those that must be stated, and whether
// its duration must be explicit (GDD 18.21: the editor rejects ambiguous timing).
export const OP_SCHEMA = {
  damage: { keys: ['n', 'to'], need: ['n'], amount: true },
  heal: { keys: ['n', 'to'], need: ['n'], amount: true },
  repair: { keys: ['n', 'to'], need: ['n'], amount: true },
  mp: { keys: ['n', 'to'], need: ['n'], amount: true },
  drain: { keys: ['n', 'to'], need: ['n'], amount: true },
  stat: { keys: ['stat', 'n', 'pct', 'dur', 'to', 'label'], need: ['stat', 'n'], dur: true, amount: true },
  lose: { keys: ['stat', 'n', 'dur', 'to', 'label'], need: ['stat', 'n'], dur: true, amount: true },
  shield: { keys: ['n', 'dur', 'to', 'label'], need: ['n'], dur: true, amount: true },
  guard: { keys: ['n', 'dur', 'to', 'label'], need: ['n'], dur: true, amount: true },
  mark: { keys: ['n', 'dur', 'to', 'label'], need: ['n'], dur: true, amount: true },
  push: { keys: ['n', 'to', 'from'], need: [], displace: 'away' },
  pull: { keys: ['n', 'to', 'toward'], need: [], displace: 'toward' },
  teleport: { keys: ['tile', 'to'], need: [] },
  swap: { keys: ['a', 'b'], need: [] },
  steps: { keys: ['n', 'to'], need: ['n'] },
  draw: { keys: ['n', 'who'], need: ['n'], self: true },
  discard: { keys: ['n', 'who'], need: ['n', 'who'], self: true },
  recover: { keys: ['type', 'n'], need: ['n'], self: true },
  token: { keys: ['id', 'n', 'lane', 'near'], need: ['id'], self: true },
  refresh: { keys: ['to'], need: [] },
  apRefresh: { keys: ['to'], need: [] },
  root: { keys: ['dur', 'to', 'label'], need: [], dur: true },
  stun: { keys: ['dur', 'to', 'label'], need: [], dur: true },
  untargetable: { keys: ['dur', 'to', 'label'], need: [], dur: true },
  cleanse: { keys: ['to'], need: [] },
  detach: { keys: ['slot', 'to'], need: [] },
  bounce: { keys: ['to'], need: [] },
  survive: { keys: ['dur'], need: [], dur: true, self: true },
  discount: { keys: ['n', 'uses', 'dur', 'to', 'label'], need: ['n'], dur: true },
  // Spent by the next attack; it lapses at the end of this turn unless a duration is stated.
  nextAttack: { keys: ['n', 'vsStruct', 'splash', 'dur', 'to', 'label'], need: [] },
  // Housing lasts while the Structure stands unless a duration is stated.
  housing: { keys: ['n', 'dur', 'to'], need: ['n'] },
  negate: { keys: [], need: [], self: true },
  healCut: { keys: ['n', 'to', 'label'], need: ['n'] },
  attachFromHand: { keys: ['type', 'to'], need: ['type'] },
  unanswerable: { keys: ['dur', 'to', 'label'], need: [], dur: true },
  noHeal: { keys: ['dur', 'to', 'label'], need: [], dur: true },
  revealHand: { keys: [], need: [], self: true },
  // Revelations and Decree (official rules 3.14)
  reveal: { keys: ['dur'], need: [], dur: true, self: true },
  revealTop: { keys: ['n', 'type'], need: ['type'], self: true },
  discardType: { keys: ['types'], need: ['types'], self: true },
  truth: { keys: ['n'], need: [], self: true },
  reshuffle: { keys: [], need: [], self: true },
  if: { keys: ['when', 'then', 'else', 'subj', 'tgt', 'once'], need: ['when', 'then'], self: true },
  // Primary abilities (Set 1)
  shove: { keys: ['n', 'to'], need: [] },
  allyAttacks: { keys: ['to'], need: ['to'] },
  shareMp: { keys: ['n', 'to'], need: ['n', 'to'] },
  advance: { keys: [], need: [], self: true },
  execute: { keys: ['max', 'to'], need: ['max'] },
  corrode: { keys: ['n', 'to', 'label'], need: ['n'], amount: true },
  endMove: { keys: ['to'], need: [] },
  laneLock: { keys: ['dur', 'to', 'label'], need: [], dur: true },
  repeat: { keys: ['n', 'ops'], need: ['n', 'ops'], self: true },
};
export const FX_SCHEMA = {
  stat: ['stat', 'n', 'spPct', 'when', 'srcWhen', 'to', 'unique', 'min', 'pct', 'basePct'], attack: ['n', 'spPct', 'when', 'srcWhen', 'to', 'vsStruct', 'first'],
  defense: ['n', 'when', 'srcWhen', 'to', 'ranged', 'enemyOnly', 'first', 'attackOnly', 'floor'], cost: ['n', 'when', 'srcWhen', 'to', 'first', 'floor'],
  immune: ['what', 'when', 'srcWhen', 'to'], housing: ['n', 'when', 'srcWhen', 'to', 'unique'], rangeBonus: ['n', 'when', 'srcWhen', 'to'],
  healBonus: ['n', 'mp', 'when', 'srcWhen', 'to', 'first'], retalCost: ['n', 'when', 'srcWhen', 'to', 'first'], attackCost: ['n', 'set', 'when', 'srcWhen', 'to'], retalBonus: ['n', 'spPct', 'when', 'srcWhen', 'to'], lastStand: ['label', 'keep', 'when', 'srcWhen'],
  refuse: ['mp', 'when', 'srcWhen'], noRetal: ['when', 'srcWhen', 'to'], forcedReduce: ['n', 'when', 'srcWhen', 'first', 'to'],
  mpRecovery: ['n', 'when', 'srcWhen', 'to'], noMpRestore: ['when', 'srcWhen', 'to'], noHeal: ['when', 'srcWhen', 'to'], noReduce: ['when', 'srcWhen', 'to'],
  guardian: ['mp'],
};
export const ABILITY_KEYS = {
  active: ['kind', 'name', 'cost', 'targets', 'ops', 'text', 'recipe', 'limit', 'limitKey', 'response',
    'attack', 'atkX', 'bonus', 'noRetal', 'attackIf', 'pre', 'req', 'reqText', 'variant', 'choice', 'yesOps', 'opsIfDefeated'],
  trigger: ['kind', 'name', 'on', 'who', 'when', 'ev', 'ops', 'text', 'limit', 'limitKey', 'near', 'inLane', 'sameFaction', 'shared', 'recipe', 'cost'],
  static: ['kind', 'name', 'fx', 'text', 'shared', 'variant'],
};

// Editable fields by Card Type, for the editor's form and the spreadsheet.
export function fieldsFor(type) {
  const f = ['name', 'cls', 'faction', 'rarity', 'tier', 'emoji', 'text', 'abilities'];
  if (type === 'Identity') f.push('archetype', 'stats', 'anim');
  if (type === 'Structure') f.push('stats', 'housing');
  if (type === 'Zone') f.push('elements');
  if (type === 'Action' || type === 'Event') f.push('play');
  if (type === 'Consumable') f.push('use', 'response', 'auto', 'autoPct');
  return f;
}
export function options(field, type) {
  switch (field) {
    case 'cls': return C.CLASSES[type] || [];
    case 'faction': return C.FACTIONS;
    case 'archetype': return C.ARCHETYPES;
    case 'elements': return C.ELEMENTS;
    case 'rarity': return C.RARITIES;
    case 'tier': return [1, 2, 3, 4, 5, 6];
    case 'anim.attack': return C.ATTACK_RECIPES;
    case 'anim.locomotion': return C.LOCOMOTION;
    case 'recipe': return ANIMATION_REFS;
    case 'timing': return TIMINGS;
    case 'kind': return ABILITY_KINDS;
    case 'limit': return LIMITS;
    case 'on': return [...TRIGGER_EVENTS];
    case 'op': return Object.keys(OP_SCHEMA);
    case 'fx': return [...FX_KINDS];
    case 'cond': return Object.keys(CONDS);
    default: return [];
  }
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------
// diagnose(draft) -> [{ level: 'error'|'warn'|'info', path, msg }]
//   error: the card cannot be published (undefined or invalid behaviour)
//   warn:  worth a reviewer's look (rules text and data may disagree, unusual values)
//   info:  the rules that will apply (displacement, durations, defaults)
export function diagnose(draft, { cards = allCards() } = {}) {
  const out = [];
  const add = (level, path, msg) => out.push({ level, path, msg });
  const base = publishedCard(draft.id);
  if (!base || base.token) { add('error', 'id', `${draft.id} is not a card of this set. New cards need an id from the set plan.`); return out; }
  const type = base.type;
  if (draft.type && draft.type !== type) add('error', 'type', `The Card Type is fixed: ${draft.id} is ${/^[AEIOU]/.test(type) ? 'an' : 'a'} ${type} in the set plan.`);

  // ---- identity of the card
  if (!draft.name || !String(draft.name).trim()) add('error', 'name', 'Name is missing.');
  else if (cards.some((c) => c.id !== draft.id && c.name.toLowerCase() === String(draft.name).trim().toLowerCase())) add('error', 'name', `Another card is already named ${draft.name}.`);
  if (!(C.CLASSES[type] || []).includes(draft.cls)) add('error', 'cls', `${draft.cls || 'No Class'} is not ${type} Class. Choose one of: ${C.CLASSES[type].join(', ')}.`);
  if (!C.RARITIES.includes(draft.rarity)) add('error', 'rarity', `Unknown rarity ${draft.rarity}.`);
  if (draft.tier != null && !(Number.isInteger(draft.tier) && draft.tier >= 1 && draft.tier <= 6)) add('error', 'tier', 'Power tier must be a whole number from 1 to 6.');
  if (!draft.emoji) add('error', 'emoji', 'Emoji is missing (it stands in for the art until an illustration exists).');
  if (draft.faction != null && !C.FACTIONS.includes(draft.faction)) add('error', 'faction', `Unknown faction ${draft.faction}.`);
  // the set plan: each Class of a Card Type has a fixed list of rarities
  if ((C.CLASSES[type] || []).includes(draft.cls) && C.RARITIES.includes(draft.rarity) && (draft.cls !== base.cls || draft.rarity !== base.rarity)) {
    for (const cls of new Set([draft.cls, base.cls])) {
      const got = cards.filter((c) => c.type === type && c.id !== draft.id && c.cls === cls).map((c) => c.rarity);
      if (draft.cls === cls) got.push(draft.rarity);
      const count = (list) => Object.fromEntries(C.RARITIES.map((r) => [r, list.filter((x) => x === r).length]));
      const have = count(got), plan = count(C.rarityPlan(type, cls));
      const off = C.RARITIES.filter((r) => have[r] !== plan[r]).map((r) => `${have[r]} ${r} (the plan has ${plan[r]})`);
      if (off.length) add('error', cls === draft.cls ? 'rarity' : 'cls', `The set plan fixes how many cards of each rarity ${type} / ${cls} has; this change would leave ${off.join(' and ')}.`);
    }
  }
  if (type === 'Identity') {
    if (!draft.faction) add('error', 'faction', 'An Identity needs a faction.');
    if (!C.ARCHETYPES.includes(draft.archetype)) add('error', 'archetype', `Unknown Archetype ${draft.archetype || '(none)'}.`);
    else if ((C.CLASSES.Identity || []).includes(draft.cls) && !sharedFor(draft.cls, draft.archetype)) add('error', 'archetype', `No shared ability exists for ${draft.cls} / ${draft.archetype}.`);
    const st = draft.stats || {};
    const base = C.CLASS_WEIGHTS[draft.cls] && C.RARITY_R[draft.rarity] ? identityStats(draft.cls, draft.rarity, 1) : null;
    for (const k of C.STAT_KEYS) {
      const v = st[k];
      const [lo, hi] = C.STAT_LIMITS[k];
      if (!(typeof v === 'number' && Number.isFinite(v))) add('error', `stats.${k}`, `${k.toUpperCase()} is missing.`);
      else if (v < lo || v > hi) add('error', `stats.${k}`, `${k.toUpperCase()} ${v} is outside ${lo}–${hi}.`);
      else if (base && (v - base[k]) % C.STAT_STEP[k]) add('warn', `stats.${k}`, `${k.toUpperCase()} differs from the Class and rarity baseline (${base[k]}) by ${v - base[k]}; individual adjustments use steps of ${C.STAT_STEP[k]}.`);
    }
    const an = draft.anim || {};
    if (!C.ATTACK_RECIPES.includes(an.attack)) add('error', 'anim.attack', `Unknown attack animation ${an.attack}.`);
    if (!C.LOCOMOTION.includes(an.locomotion)) add('error', 'anim.locomotion', `Unknown locomotion ${an.locomotion}.`);
  }
  if (type === 'Zone') {
    const els = draft.elements || [];
    if (!Array.isArray(els)) add('error', 'elements', 'Elements must be a list.');
    else {
      for (const e of els) if (!C.ELEMENTS.includes(e)) add('error', 'elements', `Unknown Element ${e}.`);
      if (new Set(els).size !== els.length) add('error', 'elements', 'An Element is listed twice.');
      if (els.length > C.MAX_ZONE_ELEMENTS) add('error', 'elements', `A Zone carries at most ${C.MAX_ZONE_ELEMENTS} Elements.`);
    }
    if (draft.archetype) add('warn', 'archetype', 'Zones carry Elements, not Archetypes; the engine ignores it.');
  }
  if (type === 'Structure') {
    const bp = draft.stats && draft.stats.bp;
    if (!(Number.isInteger(bp) && bp >= 100)) add('error', 'stats.bp', 'Structure BP must be a whole number of at least 100.');
    if (!(Number.isInteger(draft.housing) && draft.housing >= 0 && draft.housing <= 9)) add('error', 'housing', 'Housing must be a whole number from 0 to 9.');
  }
  if (['Action', 'Event', 'Consumable'].includes(type) && !String(draft.text || '').trim()) add('error', 'text', 'Rules text is missing.');
  for (const k of ['play', 'use', 'response', 'auto', 'autoPct', 'housing', 'archetype', 'anim', 'elements']) {
    if (draft[k] != null && !fieldsFor(type).includes(k) && !(k === 'archetype' && draft[k] === null)) add('warn', k, `${type} cards do not use ${k}; the engine ignores it.`);
  }

  // ---- abilities
  const abs = draft.abilities || [];
  if (['Zone', 'Structure', 'Equipment'].includes(type) && !abs.length) add('error', 'abilities', `${type} cards need at least one ability.`);
  const names = new Set();
  abs.forEach((ab, i) => {
    const P = `abilities.${i}`;
    // versions of one ability (Nature's Overthrow by Element) share its name and differ by variant
    const nk = ab.variant ? `${ab.name}|${ab.variant}` : ab.name;
    if (names.has(nk)) add('warn', `${P}.name`, `Two abilities are named ${ab.name}.`);
    names.add(nk);
    checkAbility(ab, P, { type, draft, add, owner: type });
  });

  // ---- plays: Actions, Events and Consumables
  if (type === 'Action' || type === 'Event') {
    const play = draft.play;
    if (!play) add('error', 'play', 'An Action or Event needs a play.');
    else {
      if (!TIMINGS.includes(play.timing)) add('error', 'play.timing', `Timing not stated: choose ${TIMINGS.join(', ')}.`);
      if (type === 'Event' && play.timing && play.timing !== 'main') add('warn', 'play.timing', 'Events are normally played in your main phases.');
      const response = play.timing === 'response' || play.timing === 'any';
      // a lasting Event's abilities are the card's own, active while it stays in play
      const lasting = play.duration != null && (abs.length > 0 || (play.abilities || []).length > 0);
      checkPlay(play, 'play', { add, response, hasSelf: false, draft, lasting });
      if (play.duration != null && !validDur(play.duration)) add('error', 'play.duration', `Unknown duration ${JSON.stringify(play.duration)}.`);
      if (play.duration != null && !lasting && !(play.ops || []).length) add('error', 'play.duration', 'A lasting Event needs abilities or operations.');
      if (play.duration == null && type === 'Event' && abs.length && !play.object) add('warn', 'play.duration', 'The Event has abilities but no duration, so they are never in play.');
      if (play.duration != null) add('info', 'play.duration', `The Event stays in play ${durationText(play.duration)}.`);
      (play.abilities || []).forEach((ab, i) => checkAbility(ab, `play.abilities.${i}`, { type, draft, add, owner: 'Event' }));
      responseText(draft.text, play.timing === 'response', 'play.timing', add);
    }
  }
  if (type === 'Consumable') {
    if (!draft.use && draft.auto !== 'lethal') add('error', 'use', 'A Consumable needs a use, or the automatic lethal-damage trigger.');
    if (draft.use) checkPlay(draft.use, 'use', { add, response: !!draft.response, hasSelf: true, draft });
    if (draft.auto != null) {
      if (draft.auto !== 'lethal') add('error', 'auto', `Unknown automatic trigger ${draft.auto}.`);
      if (!(typeof draft.autoPct === 'number' && draft.autoPct > 0 && draft.autoPct <= 1)) add('error', 'autoPct', 'State the share of maximum BP left after the automatic trigger, from 0 to 1 (0.3 is 30%).');
    }
    responseText(draft.text, !!draft.response, 'response', add);
  }
  return out;
}

function responseText(text, isResponse, path, add) {
  const says = /^\s*Response\b/.test(text || '');
  if (says && !isResponse) add('warn', path, 'The rules text says Response, but the card cannot be used as a response.');
  if (!says && isResponse) add('warn', path, 'The card can be used as a response, but its rules text does not begin with "Response:".');
}

function checkAbility(ab, P, ctx) {
  const { add, draft } = ctx;
  if (!ABILITY_KINDS.includes(ab.kind)) { add('error', `${P}.kind`, `Unknown ability kind ${ab.kind}.`); return; }
  if (!ab.name) add('error', `${P}.name`, 'Ability name is missing.');
  if (!ab.shared && !String(ab.text || '').trim()) add('error', `${P}.text`, `${ab.name || 'This ability'}: rules text is missing.`);
  for (const k of Object.keys(ab)) if (!ABILITY_KEYS[ab.kind].includes(k)) add('warn', `${P}.${k}`, `${ab.name}: the engine does not read "${k}" on ${ab.kind} abilities.`);
  if (ab.limit != null && !LIMITS.includes(ab.limit)) add('error', `${P}.limit`, `${ab.name}: unknown limit ${ab.limit}. Choose ${LIMITS.join(', ')}.`);
  if (ab.recipe != null && !ANIMATION_REFS.includes(ab.recipe)) add('error', `${P}.recipe`, `${ab.name}: unknown animation ${ab.recipe}.`);
  if (ab.kind === 'active') {
    if (!(Number.isInteger(ab.cost) && ab.cost >= 0)) add('error', `${P}.cost`, `${ab.name}: MP cost not stated.`);
    else if (ctx.owner === 'Identity' && draft.stats && ab.cost > draft.stats.mp) add('warn', `${P}.cost`, `${ab.name} costs ${ab.cost} MP, more than this Identity's ${draft.stats.mp} MP: it can only be used with extra MP.`);
    if (ab.response) add('info', `${P}.response`, `${ab.name} can be used as a response, when this Identity is not stunned.`);
    if (!ab.recipe) add('info', `${P}.recipe`, `${ab.name} has no animation reference; the default ability effect plays.`);
    checkPlay(ab, P, { add, response: !!ab.response, hasSelf: true, draft, ability: ab.name });
    checkAttackAbility(ab, P, add);
    numbersInText(ab, P, add);
  }
  if (ab.kind === 'trigger') {
    const ons = Array.isArray(ab.on) ? ab.on : [ab.on];
    if (ab.on == null) add('error', `${P}.on`, `${ab.name}: trigger event not stated.`);
    else for (const on of ons) if (!TRIGGER_EVENTS.has(on)) add('error', `${P}.on`, `${ab.name}: unknown event ${on}.`);
    if (ab.who != null && !WHO.includes(ab.who)) add('error', `${P}.who`, `${ab.name}: unknown subject ${ab.who}. Choose ${WHO.join(', ')}.`);
    if (ab.when) checkWhen(ab.when, `${P}.when`, add, ab.name);
    if (ab.ev) for (const k of Object.keys(ab.ev)) if (!EVENT_FILTERS.includes(k)) add('error', `${P}.ev.${k}`, `${ab.name}: unknown event filter ${k}.`);
    if (!(ab.ops || []).length) add('error', `${P}.ops`, `${ab.name}: the trigger does nothing.`);
    // a trigger's "self" is its Identity or Structure, or the bearer of an Equipment or Consumable; Zones and lasting Events have none
    const hasSelf = !(ctx.owner === 'Zone' || ctx.owner === 'Event');
    const selfName = ['Equipment', 'Consumable'].includes(ctx.owner) ? 'its bearer' : 'the card itself';
    checkOps(ab.ops, `${P}.ops`, { add, targets: 0, hasSelf, hasLane: ctx.owner === 'Zone', selfName, trigger: true, name: ab.name, stack: false });
    numbersInText(ab, P, add);
  }
  if (ab.kind === 'static') {
    if (!(ab.fx || []).length) add('error', `${P}.fx`, `${ab.name}: the static ability has no effect.`);
    (ab.fx || []).forEach((fx, j) => {
      const Q = `${P}.fx.${j}`;
      if (!FX_KINDS.has(fx.k)) { add('error', `${Q}.k`, `${ab.name}: unknown static effect ${fx.k}.`); return; }
      for (const k of Object.keys(fx)) if (k !== 'k' && !(FX_SCHEMA[fx.k] || []).includes(k)) add('warn', `${Q}.${k}`, `${ab.name}: the engine does not read "${k}" on ${fx.k}.`);
      if (fx.when) checkWhen(fx.when, `${Q}.when`, add, ab.name);
      if (fx.srcWhen) checkWhen(fx.srcWhen, `${Q}.srcWhen`, add, ab.name);
      if (fx.to) checkSel(fx.to, `${Q}.to`, { add, targets: 0, hasSelf: true, name: ab.name });
      if (fx.k === 'stat' && !C.STAT_KEYS.includes(fx.stat)) add('error', `${Q}.stat`, `${ab.name}: unknown stat ${fx.stat}.`);
    });
  }
}

// An ability that attacks ("Deal SP"), its conditions and its choice for an opponent.
function checkAttackAbility(ab, P, add) {
  const n = (ab.targets || []).length;
  if (ab.attack != null && !(Number.isInteger(ab.attack) && ab.attack >= 0 && ab.attack < n)) add('error', `${P}.attack`, `${ab.name}: the attack must strike one of its targets.`);
  for (const k of ['noRetal', 'attackIf', 'req']) if (ab[k]) checkWhen(ab[k], `${P}.${k}`, add, ab.name);
  if ((ab.noRetal || ab.attackIf || ab.bonus || ab.atkX) && ab.attack == null) add('warn', `${P}.attack`, `${ab.name}: attack settings are given, but the ability does not attack.`);
  (ab.bonus || []).forEach((b, i) => { if (b.when) checkWhen(b.when, `${P}.bonus.${i}.when`, add, ab.name); if (b.spPct == null && b.n == null) add('error', `${P}.bonus.${i}`, `${ab.name}: a bonus needs spPct or n.`); });
  if (ab.atkX != null && !(typeof ab.atkX === 'number' && ab.atkX > 0)) add('error', `${P}.atkX`, `${ab.name}: the SP multiplier must be a positive number.`);
  if (ab.pre) checkOps(ab.pre, `${P}.pre`, { add, targets: n, hasSelf: true, name: ab.name, stack: false });
  if (ab.choice) {
    if (!ab.choice.q || !ab.choice.yes || !ab.choice.no) add('error', `${P}.choice`, `${ab.name}: a choice needs its question and both answers (q, yes, no).`);
    if (ab.choice.yesReq) checkWhen(ab.choice.yesReq, `${P}.choice.yesReq`, add, ab.name);
    checkOps(ab.yesOps || [], `${P}.yesOps`, { add, targets: n, hasSelf: true, name: ab.name, stack: false });
  }
}

// Targets and operations of an active ability, an Action or Event play, or a Consumable use.
function checkPlay(pl, P, { add, response, hasSelf, draft, ability, lasting = false }) {
  const name = ability || draft.name;
  const targets = pl.targets || [];
  let stack = false;
  targets.forEach((sp, j) => {
    const Q = `${P}.targets.${j}`;
    if (typeof sp === 'string') { if (!SHORT_TARGETS[sp]) add('error', Q, `${name}: unknown target ${sp}.`); return; }
    if (!TARGET_KINDS.has(sp.t)) { add('error', `${Q}.t`, `${name}: unknown target kind ${sp.t}.`); return; }
    for (const k of Object.keys(sp)) if (!TARGET_KEYS[sp.t].includes(k)) add('warn', `${Q}.${k}`, `${name}: the engine does not read "${k}" on a ${sp.t} target.`);
    if (sp.side != null && !SIDES.includes(sp.side)) add('error', `${Q}.side`, `${name}: unknown side ${sp.side}.`);
    if ((sp.t === 'unit' || sp.t === 'struct' || sp.t === 'any') && sp.side == null) add('error', `${Q}.side`, `${name}: say whose ${sp.t === 'struct' ? 'Structure' : 'Identity'} is targeted (enemy, ally, own or any).`);
    if (sp.range != null && sp.range !== 'rp' && !(Number.isInteger(sp.range) && sp.range >= 0)) add('error', `${Q}.range`, `${name}: range must be a whole number of tiles, or rp.`);
    if (sp.when) checkWhen(sp.when, `${Q}.when`, add, name);
    if (sp.withinOf != null && !(Number.isInteger(sp.withinOf) && sp.withinOf < j)) add('error', `${Q}.withinOf`, `${name}: "within" must refer to an earlier target.`);
    if (sp.from != null && !(Number.isInteger(sp.from) && sp.from < j)) add('error', `${Q}.from`, `${name}: a tile measured from a target must come after that target.`);
    if (sp.t === 'stack') {
      stack = true;
      if (sp.kind != null && !STACK_KINDS.includes(sp.kind)) add('error', `${Q}.kind`, `${name}: unknown stack kind ${sp.kind}.`);
      if (!response) add('error', `${Q}.t`, `${name} targets an attack or effect waiting to resolve, which only exists during a response, but it cannot be used as a response.`);
    }
    if (hasSelf && (sp.t === 'unit' || sp.t === 'struct' || sp.t === 'any') && sp.range == null && sp.within == null && sp.near == null) {
      add('info', `${Q}.range`, `${name}: no range is stated, so any ${sp.t === 'struct' ? 'Structure' : 'Identity'} on the battlefield can be chosen.`);
    }
  });
  const ops = pl.ops || [];
  if (!ops.length && pl.attack == null && !(pl.abilities || []).length && !lasting && !pl.object && !pl.sign && !pl.threat) add('error', `${P}.ops`, `${name} does nothing: it has no operations.`);
  checkOps(ops, `${P}.ops`, { add, targets: targets.length, hasSelf, name, stack });
  // a target nobody uses
  const used = new Set();
  const note = (o) => {
    for (const v of [o.to, o.of, o.a, o.b, o.from, o.toward, o.near, o.subj, o.tgt, o.src]) if (typeof v === 'string' && /^T\d$/.test(v)) used.add(Number(v[1]));
    if (o.to && typeof o.to === 'object') note(o.to);
    if (o.n && typeof o.n === 'object') note(o.n);
    if (o.op === 'teleport') used.add(o.tile != null ? o.tile : 1);
    if (o.op === 'negate') targets.forEach((t, i) => { if (t.t === 'stack') used.add(i); });
    if (o.op === 'discard' && o.who === 'target') used.add(0);
    if (o.op === 'token' && o.lane) used.add(0);
    if (o.to && typeof o.to === 'object' && o.to.lane === 'target') used.add(0);
    if (o.to && typeof o.to === 'object' && o.to.behind) used.add(0);
    if (o.to && typeof o.to === 'object' && o.to.line != null) used.add(o.to.line);
    if (o.op && o.to == null && OP_SCHEMA[o.op] && !OP_SCHEMA[o.op].self && targets.length) used.add(0);
    for (const k of ['then', 'else', 'ops']) for (const x of o[k] || []) note(x);
  };
  ops.forEach(note);
  (pl.pre || []).forEach(note);
  (pl.yesOps || []).forEach(note);
  if (pl.attack != null) used.add(pl.attack);
  if (!hasSelf && ops.some((o) => o.to && typeof o.to === 'object' && o.to.lane === 'this')) used.add(0);
  targets.forEach((t, j) => {
    if (!used.has(j) && !(j === 0 && (pl.object || pl.sign || pl.threat)) && !(j === 0 && ops.some((o) => o.to && typeof o.to === 'object' && o.to.lane))) add('warn', `${P}.targets.${j}`, `${name}: target ${j + 1} is chosen but no operation uses it.`);
  });
}

function checkWhen(when, P, add, name) {
  if (!when || typeof when !== 'object') { add('error', P, `${name}: a condition must be a list of named checks.`); return; }
  for (const k of Object.keys(when)) if (!CONDS[k]) add('error', `${P}.${k}`, `${name}: unknown condition ${k}.`);
}

function anchorIndex(v) { return typeof v === 'string' && /^T\d$/.test(v) ? Number(v[1]) : null; }
function checkAnchor(v, Q, { add, targets, hasSelf, trigger, name }) {
  if (v == null) return;
  if (typeof v !== 'string' || !ANCHORS.has(v)) { add('error', Q, `${name}: unknown reference ${JSON.stringify(v)}.`); return; }
  const i = anchorIndex(v);
  if (i != null && i >= targets) add('error', Q, trigger ? `${name}: a trigger chooses no targets, so ${v} refers to nothing.` : `${name} refers to target ${i + 1}, but chooses ${targets ? `only ${targets}` : 'no targets'}.`);
  if ((v === 'self' || v === 'bearer') && !hasSelf) add('error', Q, `${name}: ${trigger ? 'a Zone or lasting Event' : 'an Action or Event'} has no "${v}"; ${trigger ? 'select Identities instead' : 'choose a target instead'}.`);
  if (v.startsWith('ev.') && !trigger) add('error', Q, `${name}: ${v} only exists in a trigger.`);
}
function checkSel(sel, Q, ctx) {
  if (sel == null) return;
  if (typeof sel === 'string') { checkAnchor(sel, Q, ctx); return; }
  if (typeof sel !== 'object') { ctx.add('error', Q, `${ctx.name}: unknown selection ${JSON.stringify(sel)}.`); return; }
  for (const k of Object.keys(sel)) if (!SELECTOR_KEYS.includes(k)) ctx.add('warn', `${Q}.${k}`, `${ctx.name}: the engine does not read "${k}" in a selection.`);
  if (sel.side != null && !SIDES.includes(sel.side)) ctx.add('error', `${Q}.side`, `${ctx.name}: unknown side ${sel.side}.`);
  if (sel.kind != null && !['unit', 'struct', 'any'].includes(sel.kind)) ctx.add('error', `${Q}.kind`, `${ctx.name}: unknown kind ${sel.kind}.`);
  if (sel.pick != null && !PICKS.includes(sel.pick)) ctx.add('error', `${Q}.pick`, `${ctx.name}: unknown pick ${sel.pick}.`);
  if (sel.when) checkWhen(sel.when, `${Q}.when`, ctx.add, ctx.name);
  if (sel.of != null) checkAnchor(sel.of, `${Q}.of`, ctx);
  // "within N tiles" needs a place to measure from
  if (sel.within != null && sel.of == null && !ctx.hasSelf) ctx.add('error', `${Q}.within`, `${ctx.name}: "within ${sel.within} tiles" has nothing to measure from; set "of" to ${ctx.trigger ? 'an event reference' : 'a target'}.`);
  if (sel.lane === 'this' && !ctx.hasSelf && !ctx.targets && !ctx.hasLane) ctx.add('error', `${Q}.lane`, `${ctx.name}: "this Lane" is unknown without a target.`);
}
// Operations whose count the engine reads as 1 when it is missing or 0 (push and pull have their own check).
const COUNTED = ['steps', 'draw', 'discard', 'recover', 'token', 'lose', 'discount', 'housing', 'repeat'];
function checkAmount(n, Q, ctx, op) {
  if (n == null) return;
  if (typeof n === 'number') { if (!Number.isFinite(n) || n < 0) ctx.add('error', Q, `${ctx.name}: ${op} amount must be a number of 0 or more.`); return; }
  if (n === 'full' && ['heal', 'mp'].includes(op)) return;
  if (n === 'sp') return;
  if (typeof n === 'object' && AMOUNT_OF.includes(n.of)) { if (n.src) checkAnchor(n.src, `${Q}.src`, ctx); return; }
  ctx.add('error', Q, `${ctx.name}: unknown amount ${JSON.stringify(n)}.`);
}
function checkOps(ops, P, ctx) {
  (ops || []).forEach((op, j) => {
    const Q = `${P}.${j}`;
    const sc = OP_SCHEMA[op.op];
    if (!sc || !OPS[op.op]) { ctx.add('error', `${Q}.op`, `${ctx.name}: unknown operation ${op.op}.`); return; }
    for (const k of Object.keys(op)) if (k !== 'op' && !sc.keys.includes(k)) ctx.add('warn', `${Q}.${k}`, `${ctx.name}: the engine does not read "${k}" on ${op.op}.`);
    for (const k of sc.need) if (op[k] == null) ctx.add('error', `${Q}.${k}`, `${ctx.name}: ${op.op} needs ${k === 'n' ? 'an amount (n)' : k}.`);
    if (sc.amount) checkAmount(op.n, `${Q}.n`, ctx, op.op);
    if (op.n === 0 && sc.amount && !COUNTED.includes(op.op) && !(op.op === 'stat' && (op.pct || op.set != null))) ctx.add('error', `${Q}.n`, `${ctx.name}: ${op.op} of 0 does nothing.`);
    if (op.n === 0 && COUNTED.includes(op.op)) ctx.add('error', `${Q}.n`, `${ctx.name}: the engine reads ${op.op} 0 as 1; give a count of 1 or more.`);
    if ((op.op === 'stat' || op.op === 'lose') && op.stat != null && !C.STAT_KEYS.includes(op.stat)) ctx.add('error', `${Q}.stat`, `${ctx.name}: unknown stat ${op.stat}.`);
    if (sc.dur) {
      if (op.dur == null) ctx.add('error', `${Q}.dur`, `${ctx.name}: ${op.op} has no stated duration. Choose ${DURATIONS.join(', ')} or a number of rounds.`);
      else if (!validDur(op.dur)) ctx.add('error', `${Q}.dur`, `${ctx.name}: unknown duration ${JSON.stringify(op.dur)}.`);
    } else if (op.dur != null && !validDur(op.dur)) ctx.add('error', `${Q}.dur`, `${ctx.name}: unknown duration ${JSON.stringify(op.dur)}.`);
    // what it affects
    if (!sc.self) {
      if (op.to == null) {
        if (!ctx.targets && !ctx.hasSelf) ctx.add('error', `${Q}.to`, `${ctx.name}: ${op.op} affects nothing: it names no target, and ${ctx.trigger ? 'a Zone or lasting Event' : 'an Action or Event'} has no "self".`);
        else ctx.add('info', `${Q}.to`, `${ctx.name}: ${op.op} affects ${ctx.targets ? 'the first target' : ctx.selfName || 'the card itself'}, the engine's default.`);
      } else checkSel(op.to, `${Q}.to`, ctx);
    }
    // displacement (GDD 18.17): forced movement is not a move
    if (sc.displace) {
      if (!(Number.isInteger(op.n) && op.n >= 1)) ctx.add('error', `${Q}.n`, `${ctx.name}: say how many tiles it ${op.op === 'push' ? 'pushes' : 'pulls'} (a whole number of 1 or more).`);
      const ref = op.op === 'push' ? op.from : op.toward;
      if (ref != null) checkAnchor(ref, `${Q}.${op.op === 'push' ? 'from' : 'toward'}`, ctx);
      else if (!ctx.hasSelf) ctx.add('error', `${Q}.${op.op === 'push' ? 'from' : 'toward'}`, `${ctx.name}: an Action or Event must say what the Identity is ${op.op === 'push' ? 'pushed away from' : 'pulled toward'}.`);
      const dist = op.n ? `${op.n} tile${op.n === 1 ? '' : 's'}` : 'an unstated number of tiles';
      ctx.add('info', `${Q}.op`, `${ctx.name}: forced movement ${op.op === 'push' ? 'away from' : 'toward'} ${ref || 'the user'}, ${dist} in a straight line. It is not a move and spends no AP. `
        + `It stops early where the next tile is off the battlefield or occupied by an Identity or Structure${op.op === 'pull' ? `, or next to ${ref || 'the user'}` : ''}; a defeated Identity is not moved. `
        + 'Against an enemy it is resisted by immunity to forced movement, and abilities can refuse or shorten it. It fires the forced trigger, and forcedEnemy for its source.');
    }
    if (op.op === 'token' && op.id != null && !TOKENS.some((t) => t.id === op.id)) ctx.add('error', `${Q}.id`, `${ctx.name}: unknown token ${op.id}.`);
    if ((op.op === 'recover' || op.op === 'attachFromHand') && op.type != null && !C.CARD_TYPES.includes(op.type)) ctx.add('error', `${Q}.type`, `${ctx.name}: unknown Card Type ${op.type}.`);
    if (op.op === 'draw' || op.op === 'discard') if (op.who != null && !['self', 'all', 'enemies', 'target'].includes(op.who)) ctx.add('error', `${Q}.who`, `${ctx.name}: unknown player ${op.who}.`);
    if (op.op === 'negate' && !ctx.stack) ctx.add('error', `${Q}.op`, `${ctx.name}: negate cancels a chosen attack or effect, but nothing waiting to resolve is targeted.`);
    if (op.op === 'swap') { checkAnchor(op.a || 'T0', `${Q}.a`, ctx); checkAnchor(op.b || 'T1', `${Q}.b`, ctx); }
    if (op.op === 'teleport') { const t = op.tile != null ? op.tile : 1; if (t >= ctx.targets) ctx.add('error', `${Q}.tile`, `${ctx.name}: teleport needs a tile as target ${t + 1}.`); }
    if (op.op === 'if') { checkWhen(op.when, `${Q}.when`, ctx.add, ctx.name); checkAnchor(op.subj, `${Q}.subj`, ctx); checkAnchor(op.tgt, `${Q}.tgt`, ctx); checkOps(op.then, `${Q}.then`, ctx); checkOps(op.else, `${Q}.else`, ctx); }
    if (op.op === 'repeat') { if (!(Number.isInteger(op.n) && op.n >= 1 && op.n <= 10)) ctx.add('error', `${Q}.n`, `${ctx.name}: repeat needs a count from 1 to 10.`); checkOps(op.ops, `${Q}.ops`, ctx); }
  });
}

// Plain numbers in an ability's operations that its rules text never mentions.
function numbersInText(ab, P, add) {
  const text = String(ab.text || '').replace(/,/g, '');
  const nums = [];
  const walk = (ops) => { for (const o of ops || []) { if (typeof o.n === 'number' && o.n > 1 && o.op !== 'repeat') nums.push([o.op, o.n]); walk(o.then); walk(o.else); walk(o.ops); } };
  walk(ab.ops);
  for (const [op, n] of nums) if (!new RegExp(`(^|[^\\d])${n}([^\\d]|$)`).test(text)) add('warn', `${P}.text`, `${ab.name}: ${op} ${n} does not appear in the rules text.`);
}

export const errorsOf = (diags) => diags.filter((d) => d.level === 'error');
export const warningsOf = (diags) => diags.filter((d) => d.level === 'warn');

// ---------------------------------------------------------------------------
// Differences between two versions of a card, field by field
// ---------------------------------------------------------------------------
export function diffDrafts(a, b) {
  const out = [];
  const walk = (x, y, path) => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    const obj = (v) => v && typeof v === 'object';
    if (obj(x) && obj(y) && Array.isArray(x) === Array.isArray(y)) {
      const keys = Array.isArray(x) ? [...Array(Math.max(x.length, y.length)).keys()] : [...new Set([...Object.keys(x), ...Object.keys(y)])];
      for (const k of keys) walk(x[k], y[k], path ? `${path}.${k}` : String(k));
      return;
    }
    out.push({ path, before: x, after: y, kind: x === undefined ? 'added' : y === undefined ? 'removed' : 'changed' });
  };
  walk(a, b, '');
  return out;
}
