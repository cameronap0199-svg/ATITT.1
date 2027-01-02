// The Wishing Well (GDD Appendix G): routes and rarity odds, the protection counter, eligibility,
// the adaptive questions, stable shortlists, exact outcome disclosure and the atomic commit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as WL from '../shared/well.js';
import * as W from '../shared/wallet.js';
import * as PG from '../shared/progression.js';
import * as CP from '../shared/copies.js';
import { getCard } from '../shared/cards/index.js';
import { variantInfo } from '../shared/cardVariants.js';
import { makeRng } from '../shared/rng.js';

const T0 = Date.UTC(2027, 0, 10, 12);
const acct = (tokens = 5, name = 'Wisher') => { const a = PG.newAccount({ name, now: T0 }); a.currency.creation = tokens; return a; };
const sum = (o) => Object.values(o).reduce((s, x) => s + x, 0);
const fixed = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };

test('WELL-102: rarity odds per route sum to 100%, unavailable tiers move down only', () => {
  assert.deepEqual(WL.oddsFor('Identity', 0), { Gold: 4000, Crystal: 3000, Void: 2000, Infinite: 1000 });
  assert.deepEqual(WL.oddsFor(WL.SURPRISE, 0), { Gold: 4000, Crystal: 3000, Void: 2000, Infinite: 1000 });
  // Official rules 3.2: every card type has a Gold, a Crystal and a Void card; only Identities
  // reach Infinite. A missing tier's share falls to the next tier down, never upward.
  for (const t of ['Zone', 'Structure', 'Equipment', 'Consumable', 'Action', 'Event']) assert.deepEqual(WL.oddsFor(t, 0), { Gold: 4000, Crystal: 3000, Void: 3000, Infinite: 0 }, t);
  for (const r of WL.routes()) assert.equal(sum(WL.oddsFor(r.type, 0)), 10000, r.type);
  for (const r of WL.routes()) assert.equal(sum(WL.oddsFor(r.type, 10)), 10000, r.type);
  for (const t of ['Identity', 'Zone', 'Structure', 'Equipment', 'Consumable', 'Action', 'Event', WL.SURPRISE]) assert.ok(WL.routeOf(t).ok, t);
  assert.equal(WL.pct(3000), '30%');
});

test('WELL-103: ten committed Gold wishes protect the next; Crystal or higher resets', () => {
  assert.deepEqual(WL.oddsFor('Identity', 10), { Gold: 0, Crystal: 7000, Void: 2000, Infinite: 1000 });
  assert.deepEqual(WL.oddsFor('Zone', 10), { Gold: 0, Crystal: 7000, Void: 3000, Infinite: 0 });
  const a = acct(20);
  let t = T0;
  // rand 0.1 always lands in the Gold band (first 40%).
  for (let i = 1; i <= 10; i++) {
    const q = WL.quote(a, { type: 'Identity', now: t });
    const res = WL.commit(a, q, { tx: 'g' + i, now: t, rand: fixed(0.1) });
    assert.ok(res.ok);
    assert.equal(res.receipt.rarity, 'Gold');
    assert.equal(WL.counterOf(a), i);
    t += 1000;
  }
  const q = WL.quote(a, { type: 'Identity', now: t });
  assert.equal(q.protected, true);
  assert.equal(q.odds.Gold, 0);
  // The same low roll now lands in Crystal; the counter resets.
  const res = WL.commit(a, q, { tx: 'p', now: t, rand: fixed(0.1) });
  assert.equal(res.receipt.rarity, 'Crystal');
  assert.equal(res.receipt.counterBefore, 10);
  assert.equal(res.receipt.counterAfter, 0);
  assert.equal(WL.counterOf(a), 0);
  // Abandoning, revising or changing routes never moves the counter.
  a.well.counter = 4;
  WL.quote(a, { type: 'Zone', now: t });
  WL.saveDraft(a, { type: 'Event', prefs: { faction: 'Ghoul' } });
  assert.equal(WL.counterOf(a), 4);
});

test('WELL-104: only Gold+ ordinary cards, Infinite only for Identities, no Event palettes', () => {
  const ids = WL.poolOf(WL.SURPRISE).cards;
  assert.ok(ids.length > 50);
  for (const id of ids) {
    const c = getCard(id);
    assert.ok(WL.PREMIUM.includes(c.rarity), id);
    assert.ok(!c.token);
    if (c.rarity === 'Infinite') assert.equal(c.type, 'Identity');
    for (const v of WL.variantsFor(id)) assert.notEqual(v.category, 'Event');
  }
  // Every rolled copy over many wishes obeys the rules.
  const a = acct(200);
  const rand = makeRng(7);
  for (let i = 0; i < 150; i++) {
    const type = ['Identity', 'Zone', 'Structure', 'Equipment', 'Event', WL.SURPRISE][i % 6];
    const q = WL.quote(a, { type, now: T0 + i });
    const res = WL.commit(a, q, { tx: 'x' + i, now: T0 + i, rand });
    assert.ok(res.ok, res.why);
    const c = getCard(res.receipt.id);
    assert.ok(WL.PREMIUM.includes(c.rarity));
    if (type !== WL.SURPRISE) assert.equal(c.type, type);
    if (c.rarity === 'Infinite') assert.equal(c.type, 'Identity');
    assert.equal(c.rarity, res.receipt.rarity);
    assert.notEqual(variantInfo(res.receipt.v).category, 'Event');
    assert.ok(q.shortlists[res.receipt.rarity].includes(res.receipt.id));
    assert.ok(q.odds[res.receipt.rarity] > 0);
  }
});

test('adaptive questions: options come from the route, skip single choices, narrow with answers', () => {
  // One region only: the region question is skipped.
  assert.ok(!WL.questionsFor('Identity', {}).some((q) => q.key === 'region'));
  assert.deepEqual(WL.questionsFor(null).map((q) => q.key), ['type']);
  const factions = WL.optionsFor('Identity', {}, 'faction');
  assert.ok(factions.length >= 3);
  // Options are sorted by how many candidates support them.
  for (let i = 1; i < factions.length; i++) assert.ok(factions[i - 1].n >= factions[i].n);
  // Classes after a faction answer come from that faction's Identities.
  const f = factions[0].value;
  const cls = WL.optionsFor('Identity', { faction: f }, 'cls');
  const total = cls.reduce((s, o) => s + o.n, 0);
  assert.equal(total, WL.poolOf('Identity').cards.map(getCard).filter((c) => c.faction === f && c.cls).length);
  // Inspiration offers only cards the player knows.
  const known = { [WL.poolOf('Identity').cards[0]]: true, [WL.poolOf('Identity').cards[1]]: true };
  assert.equal(WL.optionsFor('Identity', {}, 'insp', { known }).length, 2);
  // Surprise Me is not a preference.
  assert.deepEqual(WL.cleanPrefs({ faction: WL.SURPRISE, cls: '', primary: 'Violet' }), { primary: 'Violet' });
  // Colours offered are supported by at least one eligible variant.
  for (const o of WL.optionsFor('Zone', {}, 'primary')) assert.ok(WL.poolOf('Zone').cards.some((id) => WL.variantsFor(id).some((v) => v.names.primary === o.value)));
});

test('weights: mechanical +4/+3/+2 and compatible appearance; variant weight 1+3+2+1+1', () => {
  const c = getCard(WL.poolOf('Identity').cards.find((id) => getCard(id).faction && getCard(id).cls && getCard(id).archetype));
  assert.equal(WL.cardWeight(c, {}), 1);
  assert.equal(WL.cardWeight(c, { faction: c.faction }), 5);
  assert.equal(WL.cardWeight(c, { faction: c.faction, cls: c.cls, archetype: c.archetype, insp: c.id }), 1 + 4 + 3 + 2 + 4);
  const v = WL.variantsFor(c.id)[WL.variantsFor(c.id).length - 1];
  const prefs = { primary: v.names.primary, secondary: v.names.secondary, accent: v.names.accent, pattern: v.names.design };
  assert.equal(WL.cardWeight(c, prefs), 1 + 3 + 2 + 1 + 1);
  const vw = WL.variantWeights(c.id, prefs).find((x) => x.vid === v.vid);
  assert.equal(vw.w, 8);
  assert.equal(WL.cardWeight(c, { primary: 'Nonexistent' }), 1);
});

test('shortlists: up to five distinct, stable for the same draft, recalculated on change', () => {
  const a = acct();
  const q1 = WL.quote(a, { type: 'Identity', prefs: { faction: 'Ghoul' }, now: T0 });
  const q2 = WL.quote(a, { type: 'Identity', prefs: { faction: 'Ghoul', cls: WL.SURPRISE }, now: T0 + 5000 });
  assert.deepEqual(q1.shortlists, q2.shortlists);
  assert.equal(q1.key, q2.key);
  for (const r of WL.PREMIUM) {
    const l = q1.shortlists[r];
    assert.ok(l.length >= 1 && l.length <= 5);
    assert.equal(new Set(l).size, l.length);
    for (const id of l) assert.equal(getCard(id).rarity, r);
  }
  // Infinite Identities: only five exist, so all five are shortlisted.
  assert.equal(q1.shortlists.Infinite.length, 5);
  // A preference raises its cards' odds of a shortlist place across many accounts.
  let hits = 0, base = 0;
  for (let i = 0; i < 60; i++) {
    const b = acct(1, 'A' + i);
    const pick = (prefs) => WL.quote(b, { type: 'Identity', prefs, now: T0 }).shortlists.Gold.filter((id) => getCard(id).faction === 'Ghoul').length;
    hits += pick({ faction: 'Ghoul' });
    base += pick({});
  }
  assert.ok(hits > base, `${hits} > ${base}`);
  // Fewer than three candidates is disclosed (none here; every rarity has at least five).
  assert.deepEqual(q1.small, []);
});

test('outcomes disclose exact probabilities that sum to 100%', () => {
  const a = acct();
  for (const type of ['Identity', 'Zone', 'Structure', WL.SURPRISE]) {
    const q = WL.quote(a, { type, prefs: { primary: 'Violet' }, now: T0 });
    const out = WL.outcomes(q);
    assert.ok(Math.abs(out.reduce((s, o) => s + o.p, 0) - 1) < 1e-9, type);
    for (const r of WL.PREMIUM) {
      const p = out.filter((o) => o.rarity === r).reduce((s, o) => s + o.p, 0);
      assert.ok(Math.abs(p - q.odds[r] / 10000) < 1e-9);
    }
  }
});

test('WELL-101: commit is atomic and idempotent; low balance, stale and expired quotes refused', () => {
  const a = acct(2);
  const q = WL.quote(a, { type: 'Zone', prefs: { primary: 'Violet' }, now: T0 });
  assert.equal(q.balance, 2);
  assert.equal(q.after, 1);
  const res = WL.commit(a, q, { tx: 'w1', now: T0 + 10, rand: makeRng(3) });
  assert.ok(res.ok);
  const r = res.receipt;
  assert.equal(a.currency.creation, 1);
  assert.equal(r.debit, 1);
  assert.equal(r.balBefore, 2);
  assert.equal(r.balAfter, 1);
  // The copy: Wishing Well Origin, Level 1, XP zero, auto-favourite, discovered.
  const cp = CP.copy(a, r.uid);
  assert.equal(cp.o, 'TWW');
  assert.equal(cp.src, 'well');
  assert.equal(cp.xp, 0);
  assert.equal(cp.fav, true);
  assert.equal(cp.v, r.v);
  assert.match(r.pid, /^TWW/);
  assert.ok(a.discoveries[r.id]);
  assert.equal(r.fulfilled.length + r.unfulfilled.length, 1);
  // Retrying the transaction returns the same receipt; no second debit or copy.
  const again = WL.commit(a, q, { tx: 'w1', now: T0 + 20 });
  assert.equal(again.again, true);
  assert.equal(again.receipt, r);
  assert.equal(a.currency.creation, 1);
  assert.equal(CP.copiesOf(a, r.id).length, 1);
  // A second quote opened before the first wish no longer matches when the counter changed.
  const b = acct(3);
  const qa = WL.quote(b, { type: 'Identity', now: T0 });
  const qb = WL.quote(b, { type: 'Identity', now: T0 });
  assert.ok(WL.commit(b, qa, { tx: 'a', now: T0, rand: fixed(0.1) }).ok);
  const stale = WL.commit(b, qb, { tx: 'b', now: T0, rand: fixed(0.1) });
  assert.equal(stale.ok, false);
  assert.equal(stale.why, 'changed');
  assert.equal(b.currency.creation, 2);
  assert.ok(stale.quote.ok);
  // Expired quote.
  const qe = WL.quote(b, { type: 'Identity', now: T0 });
  assert.equal(WL.commit(b, qe, { tx: 'e', now: T0 + WL.QUOTE_TTL + 1 }).why, 'expired');
  // Low balance: nothing changes.
  const c = acct(0);
  const qc = WL.quote(c, { type: 'Identity', now: T0 });
  assert.equal(qc.afford, false);
  const before = JSON.stringify([c.currency, c.well.counter, Object.keys(c.copies).length]);
  assert.equal(WL.commit(c, qc, { tx: 'c', now: T0 }).why, 'funds');
  assert.equal(JSON.stringify([c.currency, c.well.counter, Object.keys(c.copies).length]), before);
  assert.equal(c.well.receipts.length, 0);
  // Tokens held for nothing else: a wish never debits Pieces of Godhead.
  const d = acct(0); d.currency.godhead = 5000;
  assert.equal(WL.commit(d, WL.quote(d, { type: 'Identity', now: T0 }), { tx: 'd', now: T0 }).why, 'funds');
  assert.equal(d.currency.godhead, 5000);
  // A route that is not offered is refused.
  assert.equal(WL.commit(a, { ok: false }, { tx: 'z', now: T0 }).why, 'route');
});

test('receipts record issuance, fulfilled preferences and recovery state', () => {
  const a = acct(3);
  const v = WL.variantsFor(WL.poolOf('Zone').cards[0])[0];
  const q = WL.quote(a, { type: 'Zone', prefs: { primary: v.names.primary, pattern: 'Nonexistent' }, now: T0 });
  const res = WL.commit(a, q, { tx: 't1', now: T0, rand: makeRng(11) });
  const r = res.receipt;
  assert.ok(r.unfulfilled.some((u) => u.key === 'pattern'));
  assert.equal(a.well.issued.total, 1);
  assert.equal(a.well.issued.byRarity[r.rarity], 1);
  assert.equal(a.well.issued.byCard[r.id], 1);
  assert.equal(a.well.issued.byVariant[r.v], 1);
  assert.equal(WL.unseen(a).tx, 't1');
  assert.ok(WL.markSeen(a, 't1'));
  assert.equal(WL.unseen(a), null);
  // The ledger names the sink.
  assert.equal(a.ledger.entries[0].src, 'The Wishing Well');
  assert.equal(a.ledger.entries[0].cur, 'creation');
});

test('questions: one colour question offers whole authored pairings; no two colour screens in a row', () => {
  const qs = WL.questionsFor('Identity', {}).map((q) => q.key);
  assert.ok(qs.includes('colors') && !qs.includes('primary') && !qs.includes('secondary'));
  const opts = WL.optionsFor('Identity', {}, 'colors');
  assert.ok(opts.length >= 2 && opts.length <= WL.COLOR_CHOICES);
  for (const o of opts) {
    const [p, s] = WL.pairParts(o.value);
    assert.ok(WL.poolOf('Identity').cards.some((id) => WL.variantsFor(id).some((v) => v.names.primary === p && v.names.secondary === s)), o.value);
  }
  // The pair is stored as two separately weighted preferences and reads back as one answer.
  const prefs = WL.setAnswer({}, 'colors', opts[0].value);
  assert.deepEqual(Object.keys(prefs).sort(), ['primary', 'secondary']);
  assert.equal(WL.answerOf(prefs, 'colors'), opts[0].value);
  assert.deepEqual(WL.setAnswer(prefs, 'colors', WL.SURPRISE), { primary: WL.SURPRISE, secondary: WL.SURPRISE });
  assert.equal(WL.answerOf(prefs, 'colors'), WL.SURPRISE);
});

test('shortlist narrows to three or four when fewer candidates fit the answers; match chances are exact', () => {
  assert.equal(WL.shortlistSize([{ w: 1 }, { w: 1 }, { w: 1 }, { w: 1 }, { w: 1 }, { w: 1 }]), 5);
  assert.equal(WL.shortlistSize([{ w: 5 }, { w: 5 }, { w: 1 }, { w: 1 }, { w: 1 }, { w: 1 }]), 3);
  assert.equal(WL.shortlistSize([{ w: 5 }, { w: 5 }, { w: 5 }, { w: 5 }, { w: 1 }, { w: 1 }]), 4);
  assert.equal(WL.shortlistSize([{ w: 5 }, { w: 1 }]), 2);
  const a = acct();
  const q = WL.quote(a, { type: 'Identity', prefs: { faction: 'Scaled' }, now: T0 });
  const ch = WL.matchChances(q);
  const direct = WL.outcomes(q).filter((o) => getCard(o.id).faction === 'Scaled').reduce((s, o) => s + o.p, 0);
  assert.ok(Math.abs(ch.faction - direct) < 1e-12);
  // Three Gold Scaled Identities: the Gold shortlist is exactly three long and holds at least one.
  assert.equal(q.shortlists.Gold.length, 3);
  assert.ok(ch.faction > 0.4 / 5);
});
