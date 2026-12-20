// Physical pack codes (shared/redeem.js, server/redeem.js, tools/codes.js): the code format and its
// check character, the redeemable products, the codes tool's manifests and states, claims that bind
// a pack once, receipts for retries, the limits on codes that are not found, opening that returns
// the exact contents, saving, and a claim and an opening over a real server reading the tool's file.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { CODE_ALPHA, CODE_LEN, normalizeCode, formatCode, checkChar, makeCode, codeProblem, maskCode, productInfo } from '../shared/redeem.js';
import { installRedeem, digestOf, readCodes, MISS_MAX, MISS_ADDR_MAX, MISS_WINDOW } from '../server/redeem.js';
import { manifestFor } from '../tools/codes.js';
import { getCard, allCards, TOKENS } from '../shared/cards/index.js';
import { PRACTICE_DECKS, practiceDeck } from '../shared/decks.js';
import { variantInfo, isHolo } from '../shared/cardVariants.js';
import { startServer, CFG } from '../server/server.js';
import * as C from '../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = path.join(ROOT, 'tools', 'codes.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'atitt-redeem-'));
const SERVER_DIR = path.join(TMP, 'server');
CFG.quiet = true;
CFG.officialTournaments = false;
CFG.dataDir = SERVER_DIR;
const GOLD_UP = ['Gold', 'Crystal', 'Void', 'Infinite'];

// A seeded stand-in for crypto.randomInt, so the module tests use the same codes every run.
function seq(seed) {
  let a = seed >>> 0;
  return (n) => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

test('codes: sixteen characters from a clear alphabet, with a check character that catches every single mistake', () => {
  assert.equal(CODE_ALPHA.length, 32);
  assert.equal(new Set(CODE_ALPHA).size, 32);
  assert.ok(![...'01IO'].some((ch) => CODE_ALPHA.includes(ch)), 'no 0, 1, I or O');
  const r = seq(7);
  let swaps = 0; let caught = 0;
  for (let k = 0; k < 200; k++) {
    const code = makeCode(r);
    assert.equal(code.length, CODE_LEN);
    assert.equal(codeProblem(code), null);
    assert.equal(checkChar(code.slice(0, -1)), code.slice(-1));
    // Every wrong character in every place is caught, the check character included.
    for (let i = 0; i < CODE_LEN; i++) {
      for (const ch of CODE_ALPHA) {
        if (ch === code[i]) continue;
        assert.match(codeProblem(code.slice(0, i) + ch + code.slice(i + 1)), /looks wrong/);
      }
    }
    // Most swapped neighbours are caught too.
    for (let i = 0; i < CODE_LEN - 1; i++) {
      if (code[i] === code[i + 1]) continue;
      swaps++;
      if (codeProblem(code.slice(0, i) + code[i + 1] + code[i] + code.slice(i + 2))) caught++;
    }
  }
  assert.ok(caught / swaps > 0.9, `${caught} of ${swaps} swaps caught`);
  // Input is normalized: case, spaces, dashes, underscores and dots never matter.
  assert.equal(normalizeCode(' abcd-efgh_jkmn.pqr2 '), 'ABCDEFGHJKMNPQR2');
  assert.equal(formatCode('abcdefghjkmnpqr2'), 'ABCD-EFGH-JKMN-PQR2');
  assert.equal(formatCode('abcdef'), 'ABCD-EF');
  assert.equal(maskCode('abcd-efgh-jkmn-pqr2'), '••••-••••-••••-PQR2');
  // Advice for each kind of mistake.
  assert.match(codeProblem(''), /Enter the code/);
  assert.match(codeProblem('ABCD0EFG'), /never use 0, 1, I or O/);
  assert.match(codeProblem('ABCD$EFG'), /only letters and numbers/);
  assert.match(codeProblem('ABCDEFGH'), /16 characters: this one has 8/);
});

test('products: boosters, promotional cards and starter decks, named before they are opened', () => {
  for (const k of ['standard', 'collector']) {
    const p = productInfo(k);
    assert.deepEqual([p.kind, p.pack, p.count], ['booster', k, 12]);
  }
  const f = C.FACTIONS[0];
  const th = productInfo(`themed:${f}`);
  assert.deepEqual([th.kind, th.faction, th.count], ['booster', f, 12]);
  assert.ok(th.name.endsWith(f));
  const card = allCards()[0];
  const promo = productInfo(`promo:${card.id}`);
  assert.deepEqual([promo.kind, promo.card, promo.count], ['promo', card.id, 1]);
  assert.match(promo.name, new RegExp(card.name));
  const d = PRACTICE_DECKS[0];
  const deck = productInfo(`deck:${d.id}`);
  assert.deepEqual([deck.kind, deck.deck, deck.count], ['deck', d.id, null]);
  assert.match(deck.name, new RegExp(d.name));
  for (const bad of ['themed:Nobody', 'themed', 'standard:x', `promo:${TOKENS[0].id}`, 'promo:KF-999', 'deck:nope', 'nope', '', null]) assert.equal(productInfo(bad), null, String(bad));
});

test('the codes tool: each manifest is the pack\'s actual contents, with the Gold-or-higher Wildcard last', () => {
  for (let k = 0; k < 150; k++) {
    const m = manifestFor('standard');
    assert.equal(m.length, 12);
    for (const x of m) {
      assert.ok(getCard(x.id) && !getCard(x.id).token, x.id);
      // The exact approved Variant of the physical card (7.10.1), never an Event palette in an
      // ordinary booster; holographic exactly when the card is Infinite.
      const v = variantInfo(x.variant);
      assert.ok(v && v.cardId === x.id && v.category !== 'Event', `${x.id}: ${x.variant}`);
      assert.equal(x.foil, isHolo(x.id));
    }
    assert.ok(GOLD_UP.includes(getCard(m[11].id).rarity), 'the last card is the Wildcard');
  }
  for (const f of C.FACTIONS) {
    const m = manifestFor(`themed:${f}`);
    assert.equal(m.length, 12);
    for (const x of m.map((y) => getCard(y.id)).filter((c) => c.type === 'Identity')) {
      const other = allCards().some((c) => c.type === 'Identity' && c.faction === f && c.rarity === x.rarity);
      assert.ok(x.faction === f || !other, `${f}: ${x.id} is a ${x.faction} Identity`);
    }
  }
  assert.ok(manifestFor('collector').every((x) => x.foil === isHolo(x.id)), 'a retired Collector product opens as a standard booster');
  const card = allCards()[5];
  const promo = manifestFor(`promo:${card.id}`);
  assert.equal(promo.length, 1);
  assert.deepEqual([promo[0].id, promo[0].foil, variantInfo(promo[0].variant).cardId], [card.id, isHolo(card.id), card.id]);
  // A starter deck is its fixed composition, in a fixed order.
  const d = PRACTICE_DECKS[1];
  const m = manifestFor(`deck:${d.id}`);
  const comp = practiceDeck(d.id);
  assert.equal(m.length, Object.values(comp).reduce((a, b) => a + b, 0));
  for (const [id, n] of Object.entries(comp)) assert.equal(m.filter((x) => x.id === id).length, n);
  assert.deepEqual(m, manifestFor(`deck:${d.id}`));
  assert.throws(() => manifestFor('nope'), /Unknown product/);
});

// ---- the tool on the command line ---------------------------------------------------------------
function tool(dir, ...args) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  return { out: r.stdout, err: r.stderr, status: r.status };
}
const csv = (text) => text.trim().split('\n').slice(1).map((l) => { const [batch, box, pack, product, code] = l.split(','); return { batch, box, pack, product, code }; });

test('the codes tool: making, activating, holding back and voiding packs, with no code kept and an audit list', () => {
  const dir = path.join(TMP, 'tool');
  const made = tool(dir, 'make', 'standard', '4', '--batch', 'Q1', '--box', '2', '--note', 'first run');
  assert.equal(made.status, 0, made.err);
  assert.match(made.err, /Made 4 packs of standard in batch Q1/);
  const rows = csv(made.out);
  assert.deepEqual(rows.map((x) => [x.pack, x.box]), [['Q1-00001', 'Q1-X0001'], ['Q1-00002', 'Q1-X0001'], ['Q1-00003', 'Q1-X0002'], ['Q1-00004', 'Q1-X0002']]);
  for (const x of rows) { assert.match(x.code, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/); assert.equal(codeProblem(normalizeCode(x.code)), null); }
  assert.equal(new Set(rows.map((x) => x.code)).size, 4);
  // The file keeps digests, never codes.
  const file = path.join(dir, 'redeem-codes.json');
  const text = fs.readFileSync(file, 'utf8');
  for (const x of rows) { assert.ok(!text.includes(x.code) && !text.includes(normalizeCode(x.code)), 'no raw code in the codes file'); }
  const data = JSON.parse(text);
  assert.deepEqual(data.packs.map((p) => [p.id, p.state, p.digest]), rows.map((x) => [x.pack, 'issued', digestOf(x.code)]));
  assert.equal(readCodes(data).packs.size, 4);
  // Status by code or by pack id.
  let st = tool(dir, 'status', rows[0].code.toLowerCase(), '--manifest');
  assert.match(st.out, /Pack Q1-00001 · batch Q1 · box Q1-X0001 · Knotwood Forest Booster · 12 cards · issued/);
  assert.match(st.out, /Not claimed\./);
  assert.equal(st.out.split('\n').filter((l) => /^\s+\d+\. KF-/.test(l)).length, 12);
  assert.match(tool(dir, 'status', 'Q1-00002').out, /Pack Q1-00002/);
  assert.match(tool(dir, 'status', 'AAAA-AAAA').out, /not a valid code: Codes have 16 characters/);
  // States: by box, by pack and by batch.
  assert.match(tool(dir, 'activate', 'Q1-X0001').out, /2 packs now active/);
  assert.match(tool(dir, 'quarantine', 'Q1-00003', '--note', 'torn wrapper').out, /1 pack now quarantined/);
  assert.match(tool(dir, 'void', 'Q1-00004', '--note', 'lost').out, /1 pack now void/);
  assert.match(tool(dir, 'activate', 'Q1-00004').out, /0 packs now active. 1 left as they were/, 'void is final');
  assert.match(tool(dir, 'activate', 'Q1').out, /1 pack now active/, 'a pack held back can pass a recheck');
  const states = () => Object.fromEntries(JSON.parse(fs.readFileSync(file, 'utf8')).packs.map((p) => [p.id, p.state]));
  assert.deepEqual(states(), { 'Q1-00001': 'active', 'Q1-00002': 'active', 'Q1-00003': 'active', 'Q1-00004': 'void' });
  // A claimed pack is never changed by the tool.
  fs.writeFileSync(path.join(dir, 'redeem-claims.json'), JSON.stringify({ v: 1, claims: [{ pack: 'Q1-00001', claim: 'cX', acct: 'acct-x', at: Date.UTC(2026, 0, 2), masked: '••••-••••-••••-AAAA', opened: null }] }));
  assert.match(tool(dir, 'void', 'Q1-X0001').out, /1 pack now void. 1 left as they were/);
  assert.equal(states()['Q1-00001'], 'active');
  assert.match(tool(dir, 'status', 'Q1-00001').out, /Claimed 2026-01-02T00:00:00.000Z by account acct-x \(claim cX\), not opened yet/);
  assert.match(tool(dir, 'list').out, /Q1 · standard · 4 packs · active 2, waiting 0, quarantined 0, void 2 · claimed 1/);
  const log = tool(dir, 'audit', 'Q1-00003').out;
  assert.match(log, /make Q1 · 4 packs · .*first run/);
  assert.match(log, /quarantine Q1-00003 · 1 pack · .*torn wrapper/);
  assert.doesNotMatch(log, /Q1-00004/, 'only the entries for that pack, its box and its batch');
  // Codes for the printer can go to a file only its owner reads.
  const out = path.join(TMP, 'print.csv');
  const m2 = tool(dir, 'make', `promo:${allCards()[0].id}`, '2', '--batch', 'P1', '--activate', '--out', out);
  assert.match(m2.out, /Made 2 packs of promo:KF-\d+ in batch P1, active. Codes written to/);
  assert.equal(csv(fs.readFileSync(out, 'utf8')).length, 2);
  assert.equal(fs.statSync(out).mode & 0o777, 0o600);
  const bad = tool(dir, 'make', 'nope', '2');
  assert.equal(bad.status, 1);
  assert.match(bad.err, /Unknown product "nope"/);
  assert.match(tool(dir, 'make', 'standard', '2', '--batch', 'Q1').err, /Batch Q1 exists already/);
  assert.equal(tool(dir, 'what').status, 1);
});

// ---- the module with a stand-in server ----------------------------------------------------------
function harness(o = {}) {
  const sent = [];
  let now = Date.UTC(2026, 5, 1);
  const logs = [];
  const X = {
    HANDLERS: {},
    send: (c, m) => sent.push({ c, m }),
    error: (c, re, msg, code) => sent.push({ c, m: { t: 'error', re, msg, code } }),
    str: (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, n) : ''),
    now: () => now,
    data: o.data,
    log: (s) => logs.push(s),
  };
  const R = installRedeem(X);
  // Packs of the given products and states, with the codes printed on them.
  const r = seq(o.seed || 11);
  const codes = [];
  const packs = (o.packs || []).map(([product, state], i) => {
    const code = makeCode(r);
    codes.push(formatCode(code));
    return { id: `T-${String(i + 1).padStart(5, '0')}`, batch: 'T', box: null, product, digest: digestOf(code), state, manifest: manifestFor(product) };
  });
  const json = { v: 1, batches: [{ id: 'T', product: 'mixed', packs: packs.length }], packs };
  R.setCodes(json);
  let n = 0;
  const client = (acct, addr = 'addr-' + acct) => ({ id: 'c' + (++n), accountId: acct, addr });
  const h = (c, m) => { const k = sent.length; X.HANDLERS[m.t](c, m); const got = sent.slice(k).filter((x) => x.c === c); return got.length ? got[got.length - 1].m : null; };
  const to = (c, t) => sent.filter((x) => x.c === c && x.m.t === t).map((x) => x.m);
  const unknown = () => formatCode(makeCode(r));
  return { X, R, json, codes, packs, client, h, to, logs, unknown, tick: (ms) => { now += ms; }, now: () => now };
}
const MIXED = [['standard', 'active'], [`themed:${C.FACTIONS[1]}`, 'issued'], ['collector', 'quarantined'], [`promo:${'KF-001'}`, 'void'], [`deck:${PRACTICE_DECKS[0].id}`, 'active']];

test('a claim binds a pack to one account; a retry gets the original receipt and another account only hears it was used', () => {
  const { R, codes, packs, client, h, logs } = harness({ packs: MIXED });
  const A = client('acct-A');
  const B = client('acct-B');
  // Before claiming: the product and its size, and nothing about its cards.
  const pv = h(A, { t: 'redeem.preview', code: codes[0] });
  assert.deepEqual([pv.t, pv.product, pv.count, pv.state, pv.msg], ['redeem.preview', 'standard', 12, 'active', null]);
  assert.equal(pv.name, 'Knotwood Forest Booster');
  assert.ok(!('cards' in pv) && !('manifest' in pv));
  const got = h(A, { t: 'redeem.claim', code: codes[0] });
  assert.equal(got.t, 'redeem.claimed');
  const rc = got.receipt;
  assert.match(rc.claim, /^c[\w-]{12}$/);
  assert.deepEqual([rc.pack, rc.product, rc.count, rc.batch, rc.opened, rc.again], [packs[0].id, 'standard', 12, 'T', null, false]);
  assert.equal(rc.masked, '••••-••••-••••-' + normalizeCode(codes[0]).slice(-4));
  assert.ok(!('cards' in rc) && !JSON.stringify(rc).includes(normalizeCode(codes[0])), 'a receipt never holds the cards or the code');
  // The same account again, typed differently: the same receipt.
  const again = h(A, { t: 'redeem.claim', code: ' ' + codes[0].toLowerCase().replace(/-/g, ' ') });
  assert.deepEqual({ ...again.receipt, again: false }, rc);
  assert.equal(again.receipt.again, true);
  // Another account: used, and nothing about who.
  const no = h(B, { t: 'redeem.claim', code: codes[0] });
  assert.deepEqual([no.t, no.code, no.msg], ['error', 'used', R.MESSAGES.used]);
  assert.ok(!no.msg.includes('acct-A'));
  assert.equal(h(B, { t: 'redeem.preview', code: codes[0] }).state, 'used');
  assert.equal(h(A, { t: 'redeem.preview', code: codes[0] }).state, 'yours');
  assert.equal(R.claimOf(packs[0].id).acct, 'acct-A');
  // Packs that are not for sale (yet, or any more): clear next steps.
  for (const [i, state] of [[1, 'issued'], [2, 'quarantined'], [3, 'void']]) {
    const e = h(A, { t: 'redeem.claim', code: codes[i] });
    assert.deepEqual([e.code, e.msg], [state, R.MESSAGES[state]]);
    assert.equal(h(A, { t: 'redeem.preview', code: codes[i] }).state, state);
    assert.equal(R.claimOf(packs[i].id), null);
  }
  assert.match(R.MESSAGES.issued, /batch number/);
  // A starter deck is a product like the others.
  const deck = h(B, { t: 'redeem.claim', code: codes[4] }).receipt;
  assert.deepEqual([deck.product, deck.count], [`deck:${PRACTICE_DECKS[0].id}`, packs[4].manifest.length]);
  assert.match(deck.name, /^Starter deck: /);
  // Mistakes in the code are explained, and nothing is looked up.
  assert.equal(h(A, { t: 'redeem.claim', code: 'AAAA' }).code, 'format');
  assert.equal(h(A, { t: 'redeem.claim', code: codes[0].slice(0, -1) + (codes[0].endsWith('A') ? 'B' : 'A') }).code, 'format');
  assert.equal(h(A, { t: 'redeem.claim' }).code, 'format');
  const anon = h(client(null), { t: 'redeem.claim', code: codes[0] });
  assert.deepEqual([anon.code, anon.msg], ['account', R.MESSAGES.account]);
  // Logs name packs and claims, never codes.
  for (const c of codes) assert.ok(!logs.join('\n').includes(normalizeCode(c)) && !logs.join('\n').includes(c));
  assert.ok(logs.some((l) => l.includes(`pack ${packs[0].id} claimed`)));
});

test('codes that are not found are limited per account, connection and address, and the limit ends', () => {
  const { codes, client, h, unknown, tick } = harness({ packs: [['standard', 'active'], ['standard', 'active'], ['standard', 'active']] });
  const A = client('acct-A', 'addr-1');
  for (let i = 0; i < MISS_MAX; i++) assert.equal(h(A, { t: 'redeem.claim', code: unknown() }).code, 'unknown');
  const e = h(A, { t: 'redeem.claim', code: codes[0] });
  assert.deepEqual([e.code, e.msg], ['rate', 'Too many codes were not found. Wait an hour, then try again.']);
  assert.equal(h(A, { t: 'redeem.preview', code: codes[0] }).code, 'rate');
  assert.equal(h(client('acct-A', 'addr-9'), { t: 'redeem.claim', code: codes[0] }).code, 'rate', 'a new connection of the same account');
  // Typing mistakes caught by the check character never count.
  const B = client('acct-B', 'addr-2');
  for (let i = 0; i < 40; i++) assert.equal(h(B, { t: 'redeem.claim', code: 'ABCD-EFGH-JKMN-PQRS' }).code, 'format');
  assert.equal(h(B, { t: 'redeem.claim', code: codes[1] }).t, 'redeem.claimed');
  // After the hour, the account can try again.
  tick(MISS_WINDOW + 1);
  assert.equal(h(A, { t: 'redeem.claim', code: codes[0] }).t, 'redeem.claimed');
  // An address shared by several accounts has its own, larger limit.
  const per = MISS_MAX - 1;
  let n = 0; let k = 0;
  while (n < MISS_ADDR_MAX) { const P = client('acct-N' + (k++), 'addr-3'); for (let i = 0; i < per && n < MISS_ADDR_MAX; i++, n++) assert.equal(h(P, { t: 'redeem.claim', code: unknown() }).code, 'unknown'); }
  assert.equal(h(client('acct-new', 'addr-3'), { t: 'redeem.claim', code: codes[2] }).code, 'rate');
  assert.equal(h(client('acct-new', 'addr-4'), { t: 'redeem.claim', code: codes[2] }).t, 'redeem.claimed', 'another address is not limited');
});

test('opening returns the exact manifest to the claiming account, and asking again returns the same cards', () => {
  const { R, X, codes, packs, client, h, to } = harness({ packs: [['standard', 'active'], ['collector', 'active']] });
  const A = client('acct-A');
  const B = client('acct-B');
  const rc = h(A, { t: 'redeem.claim', code: codes[0] }).receipt;
  const rc2 = h(A, { t: 'redeem.claim', code: codes[1] }).receipt;
  // Unopened claims are listed when the player connects.
  R.hello(A);
  assert.deepEqual(to(A, 'redeem.mine').pop().list.map((x) => x.claim), [rc.claim, rc2.claim]);
  R.hello(B);
  assert.equal(to(B, 'redeem.mine').length, 0, 'nothing is sent to a player with no unopened claims');
  assert.deepEqual(h(B, { t: 'redeem.mine' }).list, []);
  // Only the claiming account can open it.
  const no = h(B, { t: 'redeem.open', claim: rc.claim });
  assert.deepEqual([no.t, no.code], ['error', 'unknown']);
  assert.equal(h(A, { t: 'redeem.open', claim: 'cnope' }).code, 'unknown');
  const op = h(A, { t: 'redeem.open', claim: rc.claim });
  assert.equal(op.t, 'redeem.opened');
  assert.deepEqual(op.cards, packs[0].manifest.map((x) => ({ id: x.id, variant: x.variant, foil: x.foil })));
  assert.deepEqual([op.receipt.claim, op.receipt.again], [rc.claim, false]);
  assert.equal(typeof op.receipt.opened, 'number');
  const op2 = h(A, { t: 'redeem.open', claim: rc.claim });
  assert.deepEqual(op2.cards, op.cards);
  assert.deepEqual([op2.receipt.again, op2.receipt.opened], [true, op.receipt.opened]);
  assert.deepEqual(h(A, { t: 'redeem.mine' }).list.map((x) => x.claim), [rc2.claim], 'opened claims are no longer listed');
  // A claim whose pack is no longer in the codes file is reported, not replaced.
  R.setCodes({ v: 1, batches: [], packs: [] });
  const gone = h(A, { t: 'redeem.open', claim: rc2.claim });
  assert.deepEqual([gone.code, /nothing has been used/.test(gone.msg)], ['missing', true]);
  assert.equal(R.claimOf(packs[1].id).opened, null);
  assert.ok(X.HANDLERS['redeem.preview'] && X.HANDLERS['redeem.mine']);
});

test('a claim is saved before the answer, undone when saving fails, and kept across a restart', () => {
  let mode = 'fail';
  const saves = [];
  const data = { enabled: () => true, write(name, d) { if (mode === 'throw') throw new Error('disk'); if (mode === 'fail') return false; saves.push([name, JSON.parse(JSON.stringify(d))]); return true; } };
  const { R, codes, packs, client, h, json } = harness({ packs: [['standard', 'active'], ['standard', 'active']], data });
  const A = client('acct-A');
  for (const m of ['fail', 'throw']) {
    mode = m;
    const e = h(A, { t: 'redeem.claim', code: codes[0] });
    assert.deepEqual([e.code, e.msg], ['retry', 'The code could not be redeemed just now, and nothing was used. Try again in a moment.']);
    assert.equal(R.claimOf(packs[0].id), null);
    assert.equal(h(A, { t: 'redeem.preview', code: codes[0] }).state, 'active');
    assert.equal(h(client('acct-B'), { t: 'redeem.preview', code: codes[0] }).state, 'active', 'nobody holds it');
  }
  mode = 'ok';
  const rc = h(A, { t: 'redeem.claim', code: codes[0] }).receipt;
  assert.equal(saves.length, 1);
  assert.equal(saves[0][0], 'redeem-claims');
  assert.deepEqual(saves[0][1].claims.map((x) => [x.pack, x.acct, x.claim, x.opened]), [[packs[0].id, 'acct-A', rc.claim, null]]);
  assert.ok(!JSON.stringify(saves).includes(normalizeCode(codes[0])), 'the claims file holds the masked code only');
  h(A, { t: 'redeem.claim', code: codes[1] });
  h(A, { t: 'redeem.open', claim: rc.claim });
  const last = saves[saves.length - 1][1];
  assert.equal(last.claims.find((x) => x.claim === rc.claim).opened > 0, true);
  // A restart: the saved claims, with the same codes file.
  const H2 = harness({ packs: [] });
  H2.R.setCodes(json);
  assert.equal(H2.R.load({ v: 1, claims: [...last.claims, null, { pack: 7 }, { pack: 'x', claim: 'y' }] }), 2);
  const A2 = H2.client('acct-A');
  H2.R.hello(A2);
  assert.deepEqual(H2.to(A2, 'redeem.mine')[0].list.map((x) => x.pack), [packs[1].id]);
  assert.equal(H2.h(A2, { t: 'redeem.claim', code: codes[0] }).receipt.claim, rc.claim);
  assert.equal(H2.h(H2.client('acct-B'), { t: 'redeem.claim', code: codes[1] }).code, 'used');
  assert.equal(H2.h(A2, { t: 'redeem.open', claim: rc.claim }).receipt.again, true, 'opened before the restart');
  assert.equal(H2.R.load(null), 0);
});

// ---- over a real server: the tool's file, claims at the same moment, opening, reconnecting --------
let srv;
before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1' }); });
after(async () => { await srv.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
async function player(name) {
  const ws = new WebSocket(`ws://127.0.0.1:${srv.port}`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    const w = waiters.find((x) => x.pred(m));
    if (w) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.timer); w.res(m); } else inbox.push(m);
  });
  await new Promise((r) => ws.on('open', r));
  const P = {
    send: (m) => ws.send(JSON.stringify(m)), close: () => new Promise((r) => { ws.on('close', r); ws.close(); }), inbox,
    wait(pred, ms = 8000) {
      const f = typeof pred === 'string' ? (m) => m.t === pred : pred;
      const i = inbox.findIndex(f);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const w = { pred: f, res, timer: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); rej(new Error(`${name}: timed out waiting for ${typeof pred === 'string' ? pred : 'a message'}`)); }, ms) };
        waiters.push(w);
      });
    },
  };
  P.send({ t: 'hello', name, accountId: 'acct-' + name });
  await P.wait('welcome');
  return P;
}
const reply = (P, t, re) => P.wait((m) => m.t === t || (m.t === 'error' && m.re === re));

test('over a real server: the tool\'s packs, two claims of one code at once, opening and reconnecting', async () => {
  const made = tool(SERVER_DIR, 'make', 'standard', '2', '--batch', 'S1', '--activate');
  const later = tool(SERVER_DIR, 'make', `themed:${C.FACTIONS[2]}`, '1', '--batch', 'S2');
  const [c1, c2] = csv(made.out).map((x) => x.code);
  const c3 = csv(later.out)[0].code;
  const A = await player('Alder');
  const B = await player('Birch');
  A.send({ t: 'redeem.preview', code: c1 });
  const pv = await reply(A, 'redeem.preview', 'redeem.preview');
  assert.deepEqual([pv.product, pv.count, pv.state], ['standard', 12, 'active']);
  // Two accounts send the same code at the same moment: exactly one claim.
  A.send({ t: 'redeem.claim', code: c1 });
  B.send({ t: 'redeem.claim', code: c1 });
  const [ra, rb] = await Promise.all([reply(A, 'redeem.claimed', 'redeem.claim'), reply(B, 'redeem.claimed', 'redeem.claim')]);
  const won = [ra, rb].filter((m) => m.t === 'redeem.claimed');
  const lost = [ra, rb].filter((m) => m.t === 'error');
  assert.equal(won.length, 1);
  assert.deepEqual([lost.length, lost[0].code], [1, 'used']);
  const [W, L] = ra.t === 'redeem.claimed' ? [A, B] : [B, A];
  const rc = won[0].receipt;
  // The claim was saved before the answer.
  const saved = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, 'redeem-claims.json'), 'utf8'));
  assert.deepEqual(saved.claims.map((x) => x.claim), [rc.claim]);
  // Retry, then open twice: the exact manifest, the same both times.
  W.send({ t: 'redeem.claim', code: c1 });
  assert.equal((await reply(W, 'redeem.claimed', 'redeem.claim')).receipt.claim, rc.claim);
  L.send({ t: 'redeem.open', claim: rc.claim });
  assert.equal((await reply(L, 'redeem.opened', 'redeem.open')).code, 'unknown');
  W.send({ t: 'redeem.open', claim: rc.claim });
  const op = await reply(W, 'redeem.opened', 'redeem.open');
  const file = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, 'redeem-codes.json'), 'utf8'));
  assert.deepEqual(op.cards, file.packs.find((p) => p.id === rc.pack).manifest.map((x) => ({ id: x.id, variant: x.variant, foil: x.foil })));
  W.send({ t: 'redeem.open', claim: rc.claim });
  assert.deepEqual((await reply(W, 'redeem.opened', 'redeem.open')).cards, op.cards);
  // A pack not activated yet; activated by the tool while the server runs, it counts at once.
  L.send({ t: 'redeem.claim', code: c3 });
  assert.equal((await reply(L, 'redeem.claimed', 'redeem.claim')).code, 'issued');
  assert.match(tool(SERVER_DIR, 'activate', 'S2').out, /1 pack now active/);
  L.send({ t: 'redeem.claim', code: c3 });
  const rc3 = (await reply(L, 'redeem.claimed', 'redeem.claim')).receipt;
  assert.equal(rc3.product, `themed:${C.FACTIONS[2]}`);
  // The second code of S1 goes to the other player too, who then reconnects: both unopened packs
  // are listed on connecting.
  L.send({ t: 'redeem.claim', code: c2 });
  await reply(L, 'redeem.claimed', 'redeem.claim');
  await L.close();
  const L2 = await player(L === A ? 'Alder' : 'Birch');
  const mine = await L2.wait('redeem.mine');
  assert.deepEqual(mine.list.map((x) => x.product).sort(), ['standard', `themed:${C.FACTIONS[2]}`].sort());
  assert.ok(mine.list.every((x) => x.again && !x.opened && x.count === 12));
  // The tool sees the claims; no file in the data folder holds a code.
  assert.match(tool(SERVER_DIR, 'status', c1).out, /Claimed .* by account acct-\w+ \(claim c[\w-]+\), opened /);
  for (const f of fs.readdirSync(SERVER_DIR)) {
    const text = fs.readFileSync(path.join(SERVER_DIR, f), 'utf8');
    for (const c of [c1, c2, c3]) assert.ok(!text.includes(c) && !text.includes(normalizeCode(c)), `${f} holds no code`);
  }
  await W.close(); await L2.close();
});
