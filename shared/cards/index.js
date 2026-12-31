// Knotwood Forest card registry. Assembles the 280 data-driven cards (plus tokens)
// into one lookup with ids KF-001..KF-280, computes Identity and Structure stats from
// the stat framework in constants.js, and validates the whole set.
//
// To replace a card later: edit its entry in the type file (identities.js, zones.js,
// ...). Ids follow file order, so keep each Class block at its rarity-plan length.

import { PRIMARY } from './primary.js';
import * as C from '../constants.js';
import { OPS, CONDS } from '../effects.js';
import { IDENTITIES } from './identities.js';
import { ZONES } from './zones.js';
import { STRUCTURES } from './structures.js';
import { EQUIPMENT } from './equipment.js';
import { CONSUMABLES } from './consumables.js';
import { ACTIONS } from './actions.js';
import { EVENTS } from './events.js';
import { TOKENS as TOKEN_DATA } from './tokens.js';
import { IDENTITIES as TRAINING_IDENTITIES } from './training/identities.js';
import { ZONES as TRAINING_ZONES } from './training/zones.js';
import { sharedFor, allShared, sharedPartsFor, sharedTextFor } from './shared.js';
import { CARD_ART } from './art.js';
import { applyDraft } from './draft.js';
import { PATCHES } from './patches.js';

export { sharedFor, allShared, sharedPartsFor, sharedTextFor };

export const TIER_BY_RARITY = { Base: 1, Bronze: 2, Silver: 3, Gold: 4, Crystal: 5, Void: 6, Infinite: 6 };
export const TYPE_COLORS = {
  Identity: '#c98d5a', Zone: '#5fb38a', Structure: '#a08060', Equipment: '#7f8fa6', Consumable: '#b06fd1', Action: '#e07a5f', Event: '#4ea8de',
};
const SOURCES = [
  ['Identity', IDENTITIES], ['Zone', ZONES], ['Structure', STRUCTURES], ['Equipment', EQUIPMENT],
  ['Consumable', CONSUMABLES], ['Action', ACTIONS], ['Event', EVENTS],
];

// ---- stats ------------------------------------------------------------------------
const roundTo = (v, step) => Math.round(v / step) * step;
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
// Section 3.2: printed stats from Class weights and the rarity integer R. `m` holds the card's
// individual adjustment as a ratio per stat; it is applied in whole steps (BP 50, SP 20, 1 point
// for MP/AP/RP; a ratio 15% or more away from 1 always moves a tactical stat by at least 1).
export function identityStats(cls, rarity, tier, m = {}) {
  const w = C.CLASS_WEIGHTS[cls], R = C.RARITY_R[rarity] || 10, tb = C.TACTICAL_BASE[cls];
  const base = { bp: w.bp * C.BP_FACTOR * R, sp: w.sp * C.SP_FACTOR * R, mp: tb.mp, ap: tb.ap, rp: tb.rp };
  const out = {};
  for (const k of C.STAT_KEYS) {
    const f = m[k] != null ? m[k] : 1, step = C.STAT_STEP[k];
    let d = Math.round(((f - 1) * base[k]) / step);
    if (!d && step === 1 && Math.abs(f - 1) >= 0.15) d = f > 1 ? 1 : -1;
    out[k] = clamp(base[k] + d * step, C.STAT_LIMITS[k]);
  }
  return out;
}
export function structureBp(cls, tier) {
  return roundTo((C.STRUCTURE_BP.base + C.STRUCTURE_BP.perTier * tier) * (C.STRUCTURE_BP[cls] || 1), 50);
}

// ---- art --------------------------------------------------------------------------
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (p, s) => (p >> s) & 255;
  const c = [16, 8, 0].map((s) => Math.round(ch(pa, s) * (1 - t) + ch(pb, s) * t));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
function palette(type, faction, rarity) {
  const base = faction && C.FACTION_INFO[faction] ? C.FACTION_INFO[faction].color : TYPE_COLORS[type];
  const rc = C.RARITY_COLORS[rarity] || '#888888';
  return [base, mix(base, rc, 0.45), mix(base, '#101418', 0.6)];
}

// Each Set 1 Identity's primary ability (primary.js) replaces the drafting abilities it had; the
// unnamed Knot-Bot slots are keyed by Card ID and keep their borrowed name and art.
function primaryFor(type, raw) {
  if (type !== 'Identity') return null;
  const key = raw.design && raw.design.placeholder ? raw.design.id : raw.n;
  return PRIMARY[key] || null;
}

// ---- build ------------------------------------------------------------------------
const BY_ID = new Map();
const BY_NAME = new Map();
const LIST = [];

function normalize(type, raw, num, training = false) {
  const id = `${C.SET.code}-${String(num).padStart(3, '0')}`;
  const tier = raw.t || TIER_BY_RARITY[raw.r] || 1;
  const card = {
    id, num, set: C.SET.code, name: raw.n, type, cls: raw.c, classIndex: C.CLASSES[type].indexOf(raw.c),
    rarity: raw.r, tier, emoji: raw.e, faction: raw.f || raw.faction || null, archetype: raw.a || null,
    abilities: (!training && primaryFor(type, raw)) || raw.ab || [], flavor: raw.fl || '', text: raw.text || '',
  };
  if (raw.design) card.design = { ...raw.design }; // Master Planner Card ID, status and open needs
  if (type === 'Zone') { card.archetype = null; card.elements = [...(raw.el || [])]; } // Zones carry Elements
  if (type === 'Identity') {
    card.stats = raw.stats ? { ...raw.stats } : identityStats(raw.c, raw.r, tier, raw.m);
    const sh = sharedFor(raw.c, raw.a);
    card.shared = sh ? { name: sh.name, text: sharedTextFor(sh, card.stats.sp), parts: sharedPartsFor(sh, card.stats.sp) } : null;
    card.lore = { habitat: raw.hab || '', anatomy: raw.ana || '', behavior: raw.beh || '' };
  }
  if (type === 'Structure') {
    card.stats = { bp: raw.bp || structureBp(raw.c, tier) };
    card.housing = raw.housing != null ? raw.housing : C.HOUSING_BY_CLASS[raw.c];
  }
  if (type === 'Zone') card.biome = raw.biome || { ground: 'grass', props: [] };
  if (type === 'Consumable') {
    if (raw.use) card.use = raw.use;
    if (raw.response) card.response = true;
    if (raw.auto) { card.auto = raw.auto; card.autoPct = raw.autoPct; }
  }
  if (type === 'Action' || type === 'Event') card.play = raw.play || { timing: 'main', targets: [], ops: [] };
  card.art = {
    emoji: raw.e,
    palette: palette(type, card.faction, raw.r),
    locomotion: raw.loc || null,
    temperament: raw.tmp || (type === 'Identity' ? 'Unknown' : null),
    attack: raw.atk || null,
    src: raw.img || CARD_ART[id] || null, // final illustration, when one exists (see art.js)
  };
  return card;
}

let num = 0;
for (const [type, list] of SOURCES) {
  for (const raw of list) {
    const card = normalize(type, raw, ++num);
    BY_ID.set(card.id, card);
    BY_NAME.set(card.name.toLowerCase(), card);
    LIST.push(card);
  }
}

// Published Card Editor changes, applied over the data in order (the last version of a card wins).
const PATCH_ERRORS = [];
export const PUBLISHED = [];
for (const p of PATCHES) {
  const base = BY_ID.get(p.id);
  if (!base || !p.draft || p.draft.id !== p.id || (p.draft.type && p.draft.type !== base.type)) { PATCH_ERRORS.push(`patch ${p.id} v${p.version}: does not match a card of this set`); continue; }
  const card = applyDraft(base, p.draft, sharedFor);
  BY_ID.set(card.id, card);
  BY_NAME.delete(base.name.toLowerCase());
  BY_NAME.set(card.name.toLowerCase(), card);
  LIST[LIST.indexOf(base)] = card;
  PUBLISHED.push({ id: p.id, version: p.version, publishedAt: p.publishedAt, author: p.author, approvedBy: p.approvedBy, note: p.note || '', changes: p.changes || [], before: base, after: card });
}
// A card's balance updates (GDD 7.2.2), oldest first: each with the card as it was and as it became.
export const balanceChanges = (id) => PUBLISHED.filter((p) => p.id === id);

export const TOKENS = TOKEN_DATA.map((t) => {
  const card = {
    id: t.id, num: 0, set: 'TK', name: t.n, type: 'Identity', cls: 'Understory', classIndex: 2, rarity: 'Base', tier: 0,
    emoji: t.e, faction: t.f, archetype: null, abilities: t.ab || [], flavor: t.fl || '', text: '', token: true, ...(t.voidBound ? { voidBound: true, threat: true } : {}),
    stats: { ...t.stats }, shared: null, lore: { habitat: '', anatomy: '', behavior: '' },
    art: { emoji: t.e, palette: palette('Identity', t.f, 'Base'), locomotion: t.loc || 'Amorphous', temperament: 'Unknown', attack: t.atk || 'Strike', src: t.img || CARD_ART[t.id] || null },
  };
  BY_ID.set(card.id, card);
  return card;
});

// Training cast (training/*.js): the original placeholder Identities and Zones, kept for Tactical
// Trials, lessons, scenarios and tests. Resolvable by id (TR-…) and by name; never collectible.
const TRAINING_BY_NAME = new Map();
export const TRAINING = [];
{
  let n = 0;
  for (const [type, list] of [['Identity', TRAINING_IDENTITIES], ['Zone', TRAINING_ZONES]]) {
    for (const raw of list) {
      const card = normalize(type, raw, ++n, true);
      card.id = `TR-${String(n).padStart(3, '0')}`; card.num = 0; card.set = 'TR'; card.training = true;
      if (type === 'Zone') card.elements = [];
      BY_ID.set(card.id, card);
      TRAINING_BY_NAME.set(card.name.toLowerCase(), card);
      TRAINING.push(card);
    }
  }
}
export function findTraining(name) { return TRAINING_BY_NAME.get(String(name).toLowerCase()) || null; }

// ---- lookup -----------------------------------------------------------------------
// The Card Editor's test battlefield and test cases run unpublished drafts on the real engine:
// while drafts are set, lookups by id see them. Nothing else sets them.
const DRAFTS = new Map();
export function setDraftCards(cards = []) { DRAFTS.clear(); for (const c of cards) DRAFTS.set(c.id, c); }
export function draftCardIds() { return [...DRAFTS.keys()]; }
export function draftCards() { return [...DRAFTS.values()]; }
export function publishedCard(id) { return BY_ID.get(id) || null; }
export function getCard(id) { return DRAFTS.get(id) || BY_ID.get(id) || null; }
export function findCard(name) { return BY_NAME.get(String(name).toLowerCase()) || findTraining(name); }
export function allCards() { return LIST; }
export function cardsOfType(type) { return LIST.filter((c) => c.type === type); }
export const CARD_IDS = LIST.map((c) => c.id);

// One text for the versions of an ability: their shared opening once, then the choices.
// "Deal SP, then move 1 tile." + "Deal SP and push the target 1 tile." reads
// "Deal SP, then choose one: move 1 tile; or push the target 1 tile."
function versionsText(texts) {
  const uniq = [...new Set(texts)];
  if (uniq.length < 2) return uniq[0] || '';
  // the longest shared opening that ends at a word's end
  let n = 0;
  while (uniq.every((t) => t[n] != null && t[n] === uniq[0][n])) n++;
  while (n > 0 && !uniq.every((t) => !/[A-Za-z0-9]/.test(t[n] || ' '))) n--;
  const pre = uniq[0].slice(0, n).replace(/[,.\s]+$/, '');
  if (!pre) return uniq.join(' Or: ');
  const pieces = uniq.map((t) => t.slice(n).replace(/^[\s,.;]*(?:and |then )?/, '').replace(/\.$/, ''));
  const lc = (t) => t.charAt(0).toLowerCase() + t.slice(1);
  const opt = pieces.filter(Boolean);
  if (opt.length < pieces.length) return `${pre}. You may also ${opt.map(lc).join('; or ')}.`;
  // versions named by a condition ("Natura: ...") each read on their own
  if (opt.every((t) => /^[A-Z][\w' ]*: /.test(t))) return `${pre}. ${opt.join('. ')}.`;
  const list = opt.length === 2 ? `${opt[0]}; or ${opt[1]}` : `${opt.slice(0, -1).join('; ')}; or ${opt[opt.length - 1]}`;
  return `${pre}, then choose one: ${list}.`;
}

// Text lines for card faces, tooltips and the Codex.
export function cardText(card) {
  const lines = [];
  // Versions of one ability (and an ability's passive half) read as one entry.
  const groups = [];
  for (const ab of card.abilities || []) {
    const g = groups.find((x) => x[0].name === ab.name);
    if (g) g.push(ab); else groups.push([ab]);
  }
  for (const g of groups) {
    const act = g.filter((ab) => ab.kind === 'active'), main = act[0] || g[0];
    let head = main.name;
    if (act.length) {
      const costs = [...new Set(act.map((ab) => ab.cost))];
      head += ` · ${costs.length === 1 ? costs[0] : `${Math.min(...costs)}–${Math.max(...costs)}`} MP${main.response ? ' · Response' : ''}${main.limit === 'turn' ? ' · Once per turn' : ''}`;
    }
    const rest = g.filter((ab) => ab.kind !== 'active').map((ab) => ab.text || '');
    lines.push({ kind: main.kind, name: main.name, head, text: [versionsText(act.map((ab) => ab.text || '')), ...rest].filter(Boolean).join(' ') });
  }
  if (card.shared) lines.push({ kind: 'shared', name: card.shared.name, head: `${card.shared.name} · Shared`, text: card.shared.text });
  if (card.text) lines.unshift({ kind: 'card', name: card.name, head: '', text: card.text });
  return lines;
}
export function plainText(card) {
  return cardText(card).map((l) => (l.head ? `${l.head}: ${l.text}` : l.text)).join('\n');
}

// ---- validation -------------------------------------------------------------------
export const TARGET_KINDS = new Set(['unit', 'struct', 'any', 'tile', 'lane', 'stack']);
export const ANCHORS = new Set(['self', 'bearer', 'T0', 'T1', 'ev.unit', 'ev.source', 'ev.target', 'ev.killer', 'ev.struct', 'ev.targets', 'ev.enemyTargets', 'controller']);
export const FX_KINDS = new Set(['stat', 'attack', 'defense', 'cost', 'immune', 'housing', 'rangeBonus', 'healBonus', 'retalCost', 'retalBonus', 'attackCost', 'lastStand', 'refuse', 'noRetal', 'forcedReduce', 'mpRecovery', 'noMpRestore', 'noHeal', 'noReduce', 'guardian']);
export const TRIGGER_EVENTS = new Set(['turnStart', 'turnEnd', 'play', 'capture', 'zone', 'build', 'destroy', 'eliminate', 'actStart', 'actEnd', 'summon', 'move', 'forced', 'forcedEnemy',
  'attack', 'attacked', 'attackDone', 'damage', 'structDamage', 'dealt', 'kill', 'defeat', 'ability', 'mpSpent', 'mpZero', 'consume', 'heal', 'attach', 'detach']);

export function validateCards() {
  const errors = [...PATCH_ERRORS];
  const err = (c, m) => errors.push(`${c ? `${c.id} ${c.name}` : 'set'}: ${m}`);
  if (LIST.length !== C.SET.size) err(null, `expected ${C.SET.size} cards, found ${LIST.length}`);
  for (const type of C.CARD_TYPES) {
    const list = cardsOfType(type);
    if (list.length !== C.TYPE_COUNTS[type]) err(null, `${type}: expected ${C.TYPE_COUNTS[type]}, found ${list.length}`);
    for (const cls of C.CLASSES[type]) {
      const got = list.filter((c) => c.cls === cls).map((c) => c.rarity).sort().join(',');
      const want = [...C.rarityPlan(type, cls)].sort().join(',');
      if (got !== want) err(null, `${type}/${cls}: rarities ${got} do not match plan ${want}`);
    }
  }
  const names = new Set();
  for (const c of LIST) {
    if (names.has(c.name)) err(c, 'duplicate name');
    names.add(c.name);
    if (c.classIndex < 0) err(c, `unknown class ${c.cls}`);
    if (!C.RARITIES.includes(c.rarity)) err(c, `unknown rarity ${c.rarity}`);
    if (!c.emoji) err(c, 'missing emoji');
    if (!c.flavor && !c.design) err(c, 'missing flavor text'); // Master Planner cards may not have lore yet
    if (c.type === 'Zone') {
      if (c.archetype) err(c, 'a Zone carries Elements, not an Archetype');
      if (!c.elements.length || c.elements.length > C.MAX_ZONE_ELEMENTS) err(c, `a Zone carries 1–${C.MAX_ZONE_ELEMENTS} Elements`);
      for (const e of c.elements) if (!C.ELEMENTS.includes(e)) err(c, `unknown Element ${e}`);
    } else if (c.elements) err(c, 'only Zones carry Elements');
    if (c.faction && !C.FACTIONS.includes(c.faction)) err(c, `unknown faction ${c.faction}`);
    if (c.type === 'Identity') {
      if (!C.ARCHETYPES.includes(c.archetype)) err(c, `unknown archetype ${c.archetype}`);
      if (!c.shared) err(c, `no shared ability for ${c.cls}/${c.archetype}`);
      if (!c.faction) err(c, 'Identity without faction');
      if (!C.LOCOMOTION.includes(c.art.locomotion)) err(c, `unknown locomotion ${c.art.locomotion}`);
      if (!C.TEMPERAMENTS[c.art.temperament]) err(c, `unknown temperament ${c.art.temperament}`);
      if (!C.ATTACK_RECIPES.includes(c.art.attack)) err(c, `unknown attack recipe ${c.art.attack}`);
      for (const k of C.STAT_KEYS) if (!(c.stats[k] > 0)) err(c, `bad stat ${k}`);
    }
    if ((c.type === 'Action' || c.type === 'Event') && !c.text) err(c, 'missing rules text');
    if (c.type === 'Consumable' && !c.text) err(c, 'missing rules text');
    if (c.type === 'Consumable' && !c.use && c.auto !== 'lethal') err(c, 'consumable has neither use nor auto');
    if (['Identity', 'Zone', 'Structure', 'Equipment'].includes(c.type) && !c.abilities.length && c.type !== 'Identity') err(c, 'no abilities');
    for (const ab of c.abilities) checkAbility(c, ab, err);
    if (c.play) { checkTargets(c, c.play.targets, err); checkOps(c, c.play.ops, err); if (c.play.duration && !c.abilities.length && !(c.play.ops || []).length) err(c, 'duration Event with nothing to do'); }
    if (c.use) { checkTargets(c, c.use.targets, err); checkOps(c, c.use.ops, err); if (c.use.req) checkWhen(c, c.use.req, err); }
  }
  for (const t of TOKENS) for (const ab of t.abilities) checkAbility(t, ab, err);
  for (const t of TRAINING) for (const ab of t.abilities) checkAbility(t, ab, err);
  for (const sh of allShared()) for (const ab of sh.parts) checkAbility({ id: 'shared', name: sh.name }, ab, err);
  return errors;
}
function checkAbility(c, ab, err) {
  if (!['active', 'trigger', 'static'].includes(ab.kind)) return err(c, `ability ${ab.name}: bad kind ${ab.kind}`);
  if (!ab.name) err(c, 'ability without name');
  if (!ab.shared && !ab.text) err(c, `ability ${ab.name}: missing text`);
  if (ab.kind === 'active') { if (!(ab.cost >= 0)) err(c, `ability ${ab.name}: bad cost`); checkTargets(c, ab.targets, err); checkOps(c, ab.ops, err); }
  if (ab.kind === 'trigger') {
    for (const on of Array.isArray(ab.on) ? ab.on : [ab.on]) if (!TRIGGER_EVENTS.has(on)) err(c, `ability ${ab.name}: unknown event ${on}`);
    if (ab.when) checkWhen(c, ab.when, err);
    checkOps(c, ab.ops, err);
  }
  if (ab.kind === 'static') {
    for (const fx of ab.fx || []) {
      if (!FX_KINDS.has(fx.k)) err(c, `ability ${ab.name}: unknown static ${fx.k}`);
      if (fx.when) checkWhen(c, fx.when, err);
      if (fx.srcWhen) checkWhen(c, fx.srcWhen, err);
      if (fx.to) checkSel(c, fx.to, err);
    }
  }
}
function checkWhen(c, when, err) { for (const k of Object.keys(when)) if (!CONDS[k]) err(c, `unknown condition ${k}`); }
function checkSel(c, sel, err) {
  if (sel == null) return;
  if (typeof sel === 'string') { if (!ANCHORS.has(sel)) err(c, `unknown selector ${sel}`); return; }
  if (sel.when) checkWhen(c, sel.when, err);
  if (sel.of && !ANCHORS.has(sel.of)) err(c, `unknown anchor ${sel.of}`);
}
function checkTargets(c, specs, err) {
  for (const sp of specs || []) {
    if (typeof sp === 'string') continue;
    if (!TARGET_KINDS.has(sp.t)) err(c, `unknown target kind ${sp.t}`);
    if (sp.when) checkWhen(c, sp.when, err);
  }
}
function checkOps(c, ops, err) {
  for (const op of ops || []) {
    if (!OPS[op.op]) { err(c, `unknown op ${op.op}`); continue; }
    if (op.to) checkSel(c, op.to, err);
    if (op.op === 'token' && !BY_ID.has(op.id) && !TOKEN_DATA.some((t) => t.id === op.id)) err(c, `unknown token ${op.id}`);
    if (op.op === 'if') { checkWhen(c, op.when || {}, err); checkOps(c, op.then, err); checkOps(c, op.else, err); }
    if (op.op === 'repeat') checkOps(c, op.ops, err);
  }
}
