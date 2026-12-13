// Seasonal quest formats (GDD 13.5.1, 13.5.2, 13.5.5, 13.5.9): each season holds one
// Expedition, one Creature Hunt investigation, one Reconstruction and one Community Campaign,
// all on the season's theme. Their steps are ordinary quest instances (shared/quests.js), so
// matches and activities progress them like any other quest; this module adds what each
// format does with a finished step: open the next stage, reveal a clue, earn a fragment, count
// a contribution.
//
// The plan is the same for everyone in a season (13.5.4: shared seasonal experiences): it is
// built from released content and the season key only. What depends on the account is limited
// to Quest Decks offered where it lacks cards. Every grant carries a stable key and is made
// once (13.5.3); the formats grant no currency (13.5.9: a separate capped seasonal budget).
import { allCards, getCard } from './cards/index.js';
import { makeRng, hashString } from './rng.js';
import { TRIALS } from './trials.js';
import * as Q from './quests.js';

export const SEASON_VERSION = 1;
const released = () => allCards().filter((c) => !c.token);
const identities = (f = () => true) => released().filter((c) => c.type === 'Identity' && f(c));
const blank = () => ({ completed: [], progressed: [], grants: [], milestones: [], season: [] });
const homeFoe = (faction) => Q.FOES.find((f) => f.faction === faction) || Q.FOES[0];

// ---------------------------------------------------------------------------
// Expedition (13.5.1): a route of three stages, each a choice between two different kinds of
// node, then a showdown. Either node of a stage earns the same stage reward; a node left
// behind can be revisited later, for the experience only.
// ---------------------------------------------------------------------------
export const NODE_KIND = {
  encounter: { icon: '⚔️', label: 'Encounter', blurb: 'A quest battle against a curated rival.' },
  lore: { icon: '📖', label: 'Lore', blurb: 'Study the faction in the Codex.' },
  puzzle: { icon: '🧩', label: 'Puzzle', blurb: 'A Tactical Trial with a set position.' },
  eventdeck: { icon: '🎁', label: 'Event deck', blurb: 'A quest battle with a provided Quest Deck.' },
  contract: { icon: '📜', label: 'Faction Contract', blurb: 'Field the faction in ordinary matches.' },
  radio: { icon: '📻', label: 'Radio', blurb: 'Listen to the Radio; transcripts count too.' },
  showdown: { icon: '👑', label: 'Showdown', blurb: 'The expedition’s final battle.' },
};
export const STAGES = 3; // stages with a choice; the showdown follows them
function expeditionPlan(theme, rand) {
  const home = homeFoe(theme);
  const rivals = Q.FOES.filter((f) => f !== home);
  const rival = rivals[Math.floor(rand() * rivals.length)];
  const trial = TRIALS[Math.floor(rand() * TRIALS.length)];
  return [
    [{ node: 'encounter', tpl: 'foe', req: { n: 1, foe: rival.id } }, { node: 'lore', tpl: 'codex-faction', req: { n: 4, faction: theme } }],
    [{ node: 'puzzle', tpl: 'trial', req: { n: 1, trial: trial.id } }, { node: 'eventdeck', tpl: 'loan', req: { n: 1, faction: theme } }],
    [{ node: 'contract', tpl: 'faction-use', req: { n: 4, faction: theme } }, { node: 'radio', tpl: 'listen', req: { n: 2 } }],
    [{ node: 'showdown', tpl: 'foe', req: { n: 1, foe: home.id, skill: 0.65 } }],
  ];
}

// ---------------------------------------------------------------------------
// Creature Hunt (13.5.1 Investigations): identify an Identity among twelve candidates from
// clues that evidence reveals, then find it in a curated encounter. Clues use public facts
// only, the ones the Codex shows for every card (faction, class, rarity, archetype and the
// flavor quote), never a locked Bestiary entry. Guesses are free and unlimited; a hint names a
// candidate the revealed clues rule out.
// ---------------------------------------------------------------------------
const nameWords = (c) => [c.name, ...c.name.split(/[\s-]+/).filter((w) => w.length >= 4)];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function redact(c) {
  let s = c.flavor || '';
  for (const w of nameWords(c)) s = s.replace(new RegExp(`\\b${escape(w)}s?\\b`, 'gi'), '[creature]');
  return s;
}
const an = (w) => (/^[AEIOU]/i.test(w) ? 'an' : 'a');
export const CLUES = [
  { id: 'faction', icon: '🐾', text: (c) => (c.faction === 'Character' ? 'Witnesses name it among the Legends of Knotwood.' : `Its tracks lead into ${c.faction} territory.`), fits: (x, c) => x.faction === c.faction, trait: (x) => (x.faction === 'Character' ? 'it is one of the Legends of Knotwood' : `it is ${an(x.faction)} ${x.faction} card`) },
  { id: 'class', icon: '🎓', text: (c) => `Witnesses describe ${an(c.cls)} ${c.cls}.`, fits: (x, c) => x.cls === c.cls, trait: (x) => `it is ${an(x.cls)} ${x.cls}` },
  { id: 'rarity', icon: '💎', text: (c) => `Its card is of ${c.rarity} rarity.`, fits: (x, c) => x.rarity === c.rarity, trait: (x) => `it is of ${x.rarity} rarity` },
  { id: 'archetype', icon: '🧬', text: (c) => `Those who study it speak of ${c.archetype}.`, fits: (x, c) => x.archetype === c.archetype, trait: (x) => `its archetype is ${x.archetype}` },
  { id: 'flavor', icon: '📝', text: (c) => `A field note reads: “${redact(c)}”`, fits: (x, c) => x.id === c.id, trait: () => 'its own field note reads differently' },
];
// A Hidden Discovery (13.5.1): an optional objective that reveals one more clue.
export const BONUS_CLUE = { id: 'initial', icon: '🔤', text: (c) => `Its name begins with “${c.name[0]}”.`, fits: (x, c) => x.name[0] === c.name[0], trait: (x) => `its name begins with “${x.name[0]}”` };
const EVIDENCE = [
  { tpl: 'wins', req: { n: 2 }, where: 'battle' },
  { tpl: 'codex', req: { n: 5 }, where: 'codex' },
  { tpl: 'listen', req: { n: 1 }, where: 'radio' },
  { tpl: 'kills', req: { n: 8 }, where: 'battle' },
  { tpl: 'capture', req: { n: 3 }, where: 'battle' },
];
const HIDDEN = { tpl: 'summon', req: { n: 12 } };
export const NAME_AFTER = 2; // clues gathered before the creature may be named
export const CANDIDATES = 12;
// Plausible distractors (13.5.5): candidates that share the target's faction, class, rarity or
// archetype. Validated so that no single structured clue gives the answer away, the four
// structured clues together leave at most three candidates and the last clue leaves one.
export function huntValid(target, cands) {
  const T = getCard(target), list = cands.map(getCard);
  if (!T || list.length !== CANDIDATES || !cands.includes(target)) return false;
  for (const cl of CLUES.slice(0, 4)) if (list.filter((x) => cl.fits(x, T)).length < 2) return false;
  const four = list.filter((x) => CLUES.slice(0, 4).every((cl) => cl.fits(x, T)));
  return four.length >= 1 && four.length <= 3 && list.filter((x) => CLUES[4].fits(x, T)).length === 1;
}
function huntPlan(rand, avoid = new Set()) {
  const pool = identities((c) => !!c.flavor && !!c.archetype && !avoid.has(c.id));
  let last = null;
  for (let tries = 0; tries < 40; tries++) {
    const T = pool[Math.floor(rand() * pool.length)];
    const others = rand.shuffle(pool.filter((c) => c.id !== T.id));
    const pick = [];
    const take = (f, k) => { for (const c of others) { if (k <= 0 || pick.length >= CANDIDATES - 1) break; if (!pick.includes(c) && f(c)) { pick.push(c); k--; } } };
    take((c) => c.faction === T.faction && c.cls === T.cls, 1);
    take((c) => c.faction === T.faction && c.rarity === T.rarity, 1);
    take((c) => c.faction === T.faction, 2);
    take((c) => c.cls === T.cls && c.rarity === T.rarity, 1);
    take((c) => c.cls === T.cls, 2);
    take((c) => c.rarity === T.rarity, 2);
    take((c) => c.archetype === T.archetype, 2);
    take(() => true, CANDIDATES);
    const cands = rand.shuffle([T, ...pick]).map((c) => c.id);
    last = { target: T.id, cands };
    if (huntValid(T.id, cands)) return last;
  }
  return last; // a proven fallback is not needed: the last clue always identifies the target
}

// ---------------------------------------------------------------------------
// Reconstruction (13.5.1): nine fragments of an illustration, each earned by an objective,
// placed by hand on a 3×3 frame or assembled automatically. The restored artwork stays in the
// archive (13.5.5: preserve the unlocked artwork).
// ---------------------------------------------------------------------------
export const TILES = 9;
const RARE = ['Gold', 'Crystal', 'Void', 'Infinite'];

// ---------------------------------------------------------------------------
// Community Campaign (13.5.1 / 13.5.5): one themed counter across the community. Its four
// stage targets scale to participation and are frozen when the season opens; each stage
// unlocks an encounter or a reward. A stage also opens for a player whose own contribution
// reaches their share of it, and personal milestones never depend on the community.
// ---------------------------------------------------------------------------
export const CAMPAIGNS = [
  { id: 'canopy', name: 'Raise the Canopy', icon: '🏛️', stat: 'builds', unit: 'Structures built', cap: 8, share: [6, 15, 30, 50], text: 'Build Structures in Quick Play, Competitive and tournament matches.' },
  { id: 'lanes', name: 'Hold the Lanes', icon: '🚩', stat: 'captures', unit: 'Lanes captured', cap: 4, share: [3, 8, 15, 25], text: 'Capture opposing Lanes in Quick Play, Competitive and tournament matches.' },
  { id: 'mend', name: 'Mend the Forest', icon: '💚', stat: 'healed', unit: 'BP restored', cap: 1500, share: [1500, 4000, 8000, 14000], text: 'Restore BP in Quick Play, Competitive and tournament matches.' },
  { id: 'muster', name: 'The Great Muster', icon: '👤', stat: 'summons', unit: 'Identities summoned', cap: 12, share: [10, 25, 50, 80], text: 'Summon Identities in Quick Play, Competitive and tournament matches.' },
];
export const campaignById = (id) => CAMPAIGNS.find((k) => k.id === id) || null;
export const CAMPAIGN_STAGES = [
  { icon: '🌱', name: 'First shoots', unlock: 'encounter' },
  { icon: '🌿', name: 'Undergrowth', unlock: 'media' },
  { icon: '🌳', name: 'High canopy', unlock: 'encounter' },
  { icon: '🌲', name: 'Old growth', unlock: 'cosmetic' },
];
export const PERSONAL = 3; // personal milestones: the first three shares
export const POP_MIN = 25;  // the population a season's targets assume at least
// Targets for a population: most participants are expected to reach each share.
export function campaignTargets(K, pop) { return K.share.map((s) => Math.round(s * Math.max(POP_MIN, pop || 0) * 0.6)); }
// What one match adds (13.5.4: participation caps). F: matchFacts, or a summary's stats.
export function contribution(K, F) {
  if (!K || !F || F.noContest || !F.eligible || !Q.ORDINARY_MODES.includes(F.mode)) return 0;
  const st = F.st || F.stats || {};
  return Math.max(0, Math.min(K.cap, Math.floor(st[K.stat] || 0)));
}

// ---------------------------------------------------------------------------
// The season's plan: the same for every account (13.5.4).
// ---------------------------------------------------------------------------
const planCache = new Map();
export function seasonPlan(sk) {
  if (planCache.has(sk)) return planCache.get(sk);
  const rand = makeRng(hashString(`season:${SEASON_VERSION}:${sk}`));
  const themes = Q.FOES.map((f) => f.faction).filter((f) => identities((c) => c.faction === f).length >= 6);
  const theme = themes[Math.floor(rand() * themes.length)];
  const exp = expeditionPlan(theme, rand);
  const hunt = huntPlan(rand);
  const rare = identities((c) => c.faction === theme && c.id !== hunt.target);
  const art = rare.filter((c) => RARE.includes(c.rarity));
  const recCard = (art.length ? art : rare)[Math.floor(rand() * (art.length ? art : rare).length)].id;
  const tray = rand.shuffle([...Array(TILES).keys()]);
  const camp = CAMPAIGNS[Math.floor(rand() * CAMPAIGNS.length)];
  const rivals = Q.FOES.filter((f) => f.faction !== theme);
  const plan = { key: sk, theme, exp, hunt, rec: { card: recCard, tray }, camp: { id: camp.id, foes: [rivals[Math.floor(rand() * rivals.length)].id, homeFoe(theme).id] } };
  planCache.set(sk, plan);
  return plan;
}
export const campaignOf = (sk) => campaignById(seasonPlan(sk).camp.id);

// ---------------------------------------------------------------------------
// The account's season: built when the season opens, kept until it ends.
// ctx: { owned(cardId), seasonReward(id, rand) } from shared/progression.js.
// ---------------------------------------------------------------------------
function makeSeason(sk, now, ctx) {
  const plan = seasonPlan(sk);
  const end = Q.periodBounds('season', now).end;
  const rand = makeRng(hashString(`season-rewards:${SEASON_VERSION}:${sk}`));
  const R = (id, info = {}) => (ctx.seasonReward ? ctx.seasonReward(id, rand, { key: sk, ...info }) : null);
  const S = {
    key: sk, v: SEASON_VERSION, theme: plan.theme, created: now, expires: end, quests: [],
    exp: { stage: 0, pick: {}, done: {}, explored: [], finished: null, rewards: { stage: [R('stage'), R('stage'), R('stage')], final: R('final', { k: 0 }) } },
    inv: { target: plan.hunt.target, cands: [...plan.hunt.cands], out: [], wrong: [], hints: 0, named: null, solved: null, reward: R('hunt', { card: plan.hunt.target }) },
    rec: { card: plan.rec.card, placed: Array(TILES).fill(null), tray: [...plan.rec.tray], restored: null, reward: R('restore', { k: 1 }) },
    camp: { id: plan.camp.id, mine: 0, matches: 0, open: [null, null, null, null], community: null, paid: [],
      rewards: { personal: [R('personal0'), R('personal1'), R('personal2')], encounter: [R('encounter0'), R('encounter1')], media: R('media'), cosmetic: R('cosmetic', { k: 2 }) } },
  };
  const mk = (tplId, req, kind, slot, fmt, extra = {}) => {
    const q = Q.makeInstance(Q.templateById(tplId), req, { kind, key: sk, slot, end, now, owned: ctx.owned || null });
    Object.assign(q, { fmt, open: false, reward: null }, extra);
    S.quests.push(q);
    return q;
  };
  plan.exp.forEach((stage, si) => stage.forEach((nd, bi) => mk(nd.tpl, nd.req, 'expedition', `${si}${'ab'[bi]}`, 'exp', { stage: si, branch: 'ab'[bi], node: nd.node })));
  EVIDENCE.forEach((ev, i) => mk(ev.tpl, ev.req, 'investigation', `e${i}`, 'evi', { open: true, ev: i }));
  mk(HIDDEN.tpl, HIDDEN.req, 'investigation', 'h', 'evi', { open: true, hidden: true });
  const T = getCard(plan.hunt.target);
  mk('hunt', { n: 1, creature: T.id, foe: homeFoe(T.faction).id }, 'investigation', 'hunt', 'hunt');
  const frags = Q.generate('bingo', `rec:${sk}`, { now, end, owned: ctx.owned || null, salt: 'fragments', experiment: null, exclude: ['experiment'] }, TILES);
  frags.forEach((q, i) => { Object.assign(q, { uid: `fragment:${sk}:${i}`, kind: 'fragment', key: sk, fmt: 'frag', tile: i, open: true, reward: null }); S.quests.push(q); });
  plan.camp.foes.forEach((foe, i) => mk('foe', { n: 1, foe, ...(i ? { skill: 0.6 } : {}) }, 'campaign', `e${i}`, 'camp', { stage: i * 2 }));
  return S;
}
export function refreshSeason(acct, now = Date.now(), ctx = {}) {
  const Qs = Q.ensureState(acct);
  const sk = Q.seasonKey(now);
  if (!Qs.season || Qs.season.key !== sk || Qs.season.v !== SEASON_VERSION) Qs.season = makeSeason(sk, now, ctx);
  return Qs.season;
}
export const seasonOf = (acct) => Q.ensureState(acct).season || null;
export const partOf = (S, fmt) => (S ? S.quests.filter((q) => q.fmt === fmt) : []);
export const nodeAt = (S, stage, branch) => (S ? S.quests.find((q) => q.fmt === 'exp' && q.stage === stage && q.branch === branch) || null : null);
const grant = (res, key, title, body, reward) => { if (reward) res.grants.push({ key, title, body, reward }); };
const say = (res, icon, text, extra = {}) => (res.season || (res.season = [])).push({ icon, text, ...extra });

// ---------------------------------------------------------------------------
// Expedition choices
// ---------------------------------------------------------------------------
// Take a node of the current stage. Changing your mind keeps the progress each node has made.
export function chooseNode(acct, uid) {
  const S = seasonOf(acct);
  const q = S && S.quests.find((x) => x.uid === uid && x.fmt === 'exp');
  if (!q || q.done || q.stage !== S.exp.stage || q.stage >= STAGES) return false;
  for (const x of partOf(S, 'exp')) if (x.stage === q.stage) x.open = x === q;
  S.exp.pick[q.stage] = q.branch;
  return true;
}
// Revisit a node left behind on a finished stage, or stop tracking it.
export function revisitNode(acct, uid) {
  const S = seasonOf(acct);
  const q = S && S.quests.find((x) => x.uid === uid && x.fmt === 'exp');
  if (!q || q.done || !(q.stage < S.exp.stage) || S.exp.done[q.stage] === q.branch) return false;
  q.open = !q.open;
  return true;
}
export function nodeState(S, q) {
  if (q.done) return S.exp.done[q.stage] === q.branch || q.node === 'showdown' ? 'done' : 'explored';
  if (q.stage > S.exp.stage) return 'locked';
  if (q.stage === S.exp.stage) return q.open ? 'active' : 'choice';
  return q.open ? 'revisit' : 'unchosen';
}

// ---------------------------------------------------------------------------
// Creature Hunt
// ---------------------------------------------------------------------------
export function revealed(S) {
  if (!S) return [];
  const T = getCard(S.inv.target);
  const n = partOf(S, 'evi').filter((q) => !q.hidden && q.done).length;
  const out = CLUES.slice(0, n).map((cl, i) => ({ ...cl, n: i + 1, line: cl.text(T) }));
  const hidden = partOf(S, 'evi').find((q) => q.hidden);
  if (hidden && hidden.done) out.push({ ...BONUS_CLUE, n: out.length + 1, bonus: true, line: BONUS_CLUE.text(T) });
  return out;
}
// The candidates the revealed clues have not ruled out (the player's own marks aside).
export function consistent(S) {
  const T = getCard(S.inv.target);
  const clues = revealed(S);
  return S.inv.cands.filter((id) => !S.inv.wrong.includes(id) && clues.every((cl) => cl.fits(getCard(id), T)));
}
export function markCandidate(acct, id) {
  const S = seasonOf(acct);
  if (!S || !S.inv.cands.includes(id) || S.inv.named) return false;
  const i = S.inv.out.indexOf(id);
  if (i >= 0) S.inv.out.splice(i, 1); else S.inv.out.push(id);
  return true;
}
// Name the creature: free and unlimited (13.5.1). Right opens the encounter.
export function guessCreature(acct, id, now = Date.now()) {
  const S = seasonOf(acct);
  if (!S || S.inv.named || !S.inv.cands.includes(id) || S.inv.wrong.includes(id)) return null;
  if (revealed(S).length < NAME_AFTER) return null;
  if (id !== S.inv.target) { S.inv.wrong.push(id); if (!S.inv.out.includes(id)) S.inv.out.push(id); return { right: false }; }
  S.inv.named = now;
  const hunt = partOf(S, 'hunt')[0];
  if (hunt) hunt.open = true;
  return { right: true };
}
// A hint: one remaining candidate a revealed clue rules out, with the reason.
export function huntHint(acct) {
  const S = seasonOf(acct);
  if (!S || S.inv.named) return null;
  const T = getCard(S.inv.target);
  const clues = revealed(S);
  S.inv.hints++;
  for (const id of S.inv.cands) {
    if (S.inv.out.includes(id) || S.inv.wrong.includes(id)) continue;
    const x = getCard(id);
    const cl = clues.find((c) => !c.fits(x, T));
    if (cl) { S.inv.out.push(id); return { id, clue: cl.n, text: `${x.name} does not fit clue ${cl.n}: ${cl.trait(x)}.` }; }
  }
  const left = CLUES.length - clues.filter((c) => !c.bonus).length;
  return { id: null, text: left ? `Every candidate you have not ruled out fits the clues so far. ${left === 1 ? 'One more clue is' : `${left} more clues are`} still to find.` : 'Every clue is found: compare the field note with the candidates’ Codex entries.' };
}

// ---------------------------------------------------------------------------
// Reconstruction
// ---------------------------------------------------------------------------
export function earnedTiles(S) { return partOf(S, 'frag').filter((q) => q.done).map((q) => q.tile); }
export function trayTiles(S) { const placed = new Set(S.rec.placed.filter((x) => x != null)); const got = new Set(earnedTiles(S)); return S.rec.tray.filter((t) => got.has(t) && !placed.has(t)); }
export const isRestored = (S) => S.rec.placed.every((t, i) => t === i);
// Put an earned tile on a slot; a tile already there swaps into the moved tile's old place.
export function placeTile(acct, tile, slot, res = blank(), now = Date.now()) {
  const S = seasonOf(acct);
  if (!S || S.rec.restored || !(slot >= 0 && slot < TILES) || !earnedTiles(S).includes(tile)) return false;
  const from = S.rec.placed.indexOf(tile);
  const there = S.rec.placed[slot];
  if (from >= 0) S.rec.placed[from] = there; // a swap, or back to the tray when the slot was empty
  S.rec.placed[slot] = tile;
  checkRestored(acct, S, res, now);
  return true;
}
export function liftTile(acct, slot) {
  const S = seasonOf(acct);
  if (!S || S.rec.restored || S.rec.placed[slot] == null) return false;
  S.rec.placed[slot] = null;
  return true;
}
// Assemble automatically: every earned fragment goes to its own place.
export function autoAssemble(acct, res = blank(), now = Date.now()) {
  const S = seasonOf(acct);
  if (!S || S.rec.restored) return false;
  const got = new Set(earnedTiles(S));
  S.rec.placed = S.rec.placed.map((t, i) => (got.has(i) ? i : null)); // a tile in the wrong place moves to its own
  checkRestored(acct, S, res, now);
  return true;
}
// The archive keeps what a season's formats restored or found (13.5.2: archival access).
function archive(acct, entry) { const A = Q.ensureState(acct).archive; if (!A.some((x) => x.kind === entry.kind && x.season === entry.season)) A.push(entry); }
function checkRestored(acct, S, res, now) {
  if (S.rec.restored || !isRestored(S)) return;
  S.rec.restored = now;
  archive(acct, { kind: 'artwork', season: S.key, card: S.rec.card, at: now });
  const c = getCard(S.rec.card);
  grant(res, `rec:${S.key}`, `Reconstruction: ${c.name}`, 'The restored artwork stays in your Reconstruction archive.', S.rec.reward);
  say(res, '🧩', `Reconstruction complete: ${c.name}`);
}

// ---------------------------------------------------------------------------
// Community Campaign
// ---------------------------------------------------------------------------
// The latest community totals, as the server reported them: { key, total, participants, targets }.
export function applyCommunity(acct, snap, res = blank(), now = Date.now()) {
  const S = seasonOf(acct);
  if (!S || !snap || snap.key !== S.key || !Array.isArray(snap.targets)) return res;
  S.camp.community = { total: Math.max(0, Math.floor(snap.total) || 0), participants: Math.max(0, Math.floor(snap.participants) || 0), targets: snap.targets.slice(0, 4).map((x) => Math.max(1, Math.floor(x) || 1)), at: now };
  campaignSettle(S, res, now);
  return res;
}
export function stageOpenBy(S, i) {
  const K = campaignById(S.camp.id);
  const C = S.camp.community;
  if (C && C.total >= C.targets[i]) return 'community';
  if (S.camp.mine >= K.share[i]) return 'share';
  return null;
}
function campaignSettle(S, res, now) {
  const K = campaignById(S.camp.id);
  if (!K) return;
  const R = S.camp.rewards;
  K.share.slice(0, PERSONAL).forEach((n, i) => {
    if (S.camp.mine < n || S.camp.paid.includes('p' + i)) return;
    S.camp.paid.push('p' + i);
    grant(res, `camp:${S.key}:p${i}`, `${K.name}: personal milestone ${i + 1}`, `Your contribution reached ${n.toLocaleString('en')}: ${K.unit}.`, R.personal[i]);
    say(res, K.icon, `${K.name}: personal milestone ${i + 1}`);
  });
  CAMPAIGN_STAGES.forEach((st, i) => {
    const by = stageOpenBy(S, i);
    if (!by) return;
    if (!S.camp.open[i]) {
      S.camp.open[i] = now;
      say(res, st.icon, `${K.name}: stage ${i + 1} is open`);
      if (st.unlock === 'encounter') { const q = partOf(S, 'camp').find((x) => x.stage === i); if (q) q.open = true; }
    }
    // Stage rewards go to contributors (13.5.1: validated contributions), once each.
    if (st.unlock !== 'encounter' && S.camp.mine > 0 && !S.camp.paid.includes('s' + i)) {
      S.camp.paid.push('s' + i);
      grant(res, `camp:${S.key}:s${i}`, `${K.name}: stage ${i + 1}`, 'A community stage reward for contributors.', st.unlock === 'media' ? R.media : R.cosmetic);
    }
  });
}

// ---------------------------------------------------------------------------
// Progress hooks, called after shared/quests.js has applied a match or an activity.
// ---------------------------------------------------------------------------
export function seasonMatch(acct, F, res, now = Date.now()) {
  const S = seasonOf(acct);
  if (!S) return res;
  const K = campaignById(S.camp.id);
  const n = contribution(K, F);
  if (n > 0) { S.camp.mine += n; S.camp.matches++; say(res, K.icon, `${K.name}: +${n.toLocaleString('en')}`, { quiet: true }); }
  campaignSettle(S, res, now);
  return res;
}
export function settleSeason(acct, res, now = Date.now()) {
  const S = seasonOf(acct);
  if (!S) return res;
  res.season = res.season || [];
  for (const q of res.completed) {
    if (!S.quests.includes(q)) continue;
    if (q.fmt === 'exp') {
      if (q.stage === S.exp.stage && S.exp.done[q.stage] == null) {
        S.exp.done[q.stage] = q.branch;
        if (q.stage < STAGES) {
          grant(res, `exp:${S.key}:s${q.stage}`, `Expedition: stage ${q.stage + 1}`, 'Every route through a stage earns the same reward.', S.exp.rewards.stage[q.stage]);
          say(res, '🗺️', `Expedition: stage ${q.stage + 1} complete`);
          S.exp.stage++;
          if (S.exp.stage === STAGES) for (const x of partOf(S, 'exp')) if (x.stage === STAGES) x.open = true;
        } else {
          S.exp.finished = now;
          grant(res, `exp:${S.key}:final`, 'Expedition complete', 'You reached the end of this season’s expedition.', S.exp.rewards.final);
          say(res, '👑', 'Expedition complete');
        }
      } else if (S.exp.done[q.stage] !== q.branch && !S.exp.explored.includes(q.uid)) {
        S.exp.explored.push(q.uid);
        q.open = false;
        say(res, '🧭', 'Expedition: another route explored');
      }
    } else if (q.fmt === 'evi') {
      say(res, '🔍', q.hidden ? 'Creature Hunt: a Hidden Discovery' : 'Creature Hunt: a new clue');
    } else if (q.fmt === 'hunt') {
      S.inv.solved = now;
      archive(acct, { kind: 'creature', season: S.key, card: S.inv.target, at: now });
      const c = getCard(S.inv.target);
      grant(res, `inv:${S.key}`, `Creature Hunt: ${c.name}`, `You identified and found the ${c.name}.`, S.inv.reward);
      say(res, '🐾', `Creature Hunt solved: ${c.name}`);
    } else if (q.fmt === 'frag') {
      say(res, '🧩', 'Reconstruction: a fragment earned');
    } else if (q.fmt === 'camp') {
      const K = campaignById(S.camp.id);
      grant(res, `camp:${S.key}:e${q.stage}`, `${K.name}: encounter won`, 'A campaign encounter reward.', S.camp.rewards.encounter[q.stage ? 1 : 0]);
    }
  }
  campaignSettle(S, res, now);
  return res;
}
export { blank as blankSeasonResult };
