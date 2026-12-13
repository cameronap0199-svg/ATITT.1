// Competitive standings (server/ladder.js) without sockets: seasons end with a soft
// adjustment, earlier seasons stay readable, and the records survive a save and a reload
// (server/data.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installLadder } from '../server/ladder.js';
import { makeDataStore } from '../server/data.js';

function harness(clock) {
  const out = [];
  const X = {
    HANDLERS: {}, CFG: { ladderPlacement: 2 }, now: () => clock.t,
    send: (c, m) => out.push(m), error: (c, re, msg) => out.push({ t: 'error', re, msg }), allow: () => true,
    mutual: () => false, clientByCode: () => null, clientOf: () => null, data: { later() {} },
  };
  const L = installLadder(X);
  const ask = (c, m) => { X.HANDLERS[m.t](c, m); return out.pop(); };
  return { X, L, ask };
}
const client = (acct, code, region = 'europe') => ({ accountId: acct, code, region, watch: new Set(), blocked: new Set(), privacy: { stats: 'public', card: 'public' }, profile: { name: acct } });
// A finished 1v1 between a player and a computer opponent rated 1000.
function play(L, acct, code, won) {
  const M = { format: '1v1', seats: [{ kind: 'human', acct, code, name: acct, rating: L.ratingFor({ accountId: acct }, '1v1') }, { kind: 'ai', rating: 1000 }], G: { allied: (j, i) => j === i } };
  return L.rateSeat(M, 0, { won, draw: false });
}

test('seasons: placement, soft adjustment at the boundary, earlier standings kept', () => {
  const clock = { t: Date.UTC(2026, 1, 1) };
  const { L, ask } = harness(clock);
  for (let i = 0; i < 3; i++) play(L, 'ana', 'KW-111111', true);
  play(L, 'ben', 'KW-222222', false);
  const ana = client('ana', 'KW-111111');
  let r = ask(ana, { t: 'ladder.get', format: '1v1', scope: 'global' });
  assert.deepEqual(r.rows.map((x) => x.name), ['ana'], 'Ben has one match of the two placement matches');
  assert.equal(r.season, '2026-S1');
  const before = r.rows[0].r;
  assert.ok(before > 1050);
  const ben = client('ben', 'KW-222222');
  r = ask(ben, { t: 'ladder.get', format: '1v1', scope: 'global' });
  assert.deepEqual([r.me.placed, r.me.pos], [false, null]);
  // A new season: nobody has played yet, so its standings are empty; the last one is kept.
  clock.t = Date.UTC(2026, 3, 3);
  r = ask(ana, { t: 'ladder.get', format: '1v1', scope: 'global' });
  assert.deepEqual([r.season, r.rows.length, r.seasons], ['2026-S2', 0, ['2026-S2', '2026-S1']]);
  // Playing rolls the record: halfway back toward 1000, and the season's counts start again.
  const res = play(L, 'ana', 'KW-111111', false);
  assert.equal(res.season, '2026-S2');
  assert.equal(res.r, Math.round(1000 + (before - 1000) / 2) + res.delta);
  assert.deepEqual([res.seasonGames, res.games, res.peak], [1, 4, before]);
  r = ask(ana, { t: 'ladder.get', format: '1v1', scope: 'global', season: '2026-S1' });
  assert.deepEqual([r.season, r.rows.map((x) => [x.name, x.r, x.games, x.wins])], ['2026-S1', [['ana', before, 3, 3]]], 'the archived season reads as it ended');
  assert.equal(ask(ana, { t: 'ladder.get', format: '1v1', scope: 'global', season: '1999-S1' }).season, '2026-S2', 'unknown seasons fall back to the current one');
  // The Player Card lists earlier seasons.
  const pc = ask(ben, { t: 'ladder.card', code: 'KW-111111' });
  assert.deepEqual(pc.seasons.map((s) => [s.key, s.formats['1v1'].r]), [['2026-S1', before]]);
});

test('records survive a save and a reload; the data folder is written whole', () => {
  const clock = { t: Date.UTC(2026, 6, 1) };
  const a = harness(clock);
  for (let i = 0; i < 2; i++) play(a.L, 'cai', 'KW-333333', i === 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atitt-data-'));
  try {
    const store = makeDataStore(() => dir);
    assert.equal(store.write('ladder', a.L.save()), true);
    assert.deepEqual(fs.readdirSync(dir), ['ladder.json'], 'no temporary file is left behind');
    const b = harness(clock);
    assert.equal(b.L.load(store.read('ladder')), 1);
    const c = client('cai', 'KW-333333');
    assert.deepEqual(b.ask(c, { t: 'ladder.get', format: '1v1', scope: 'global' }).rows, a.ask(c, { t: 'ladder.get', format: '1v1', scope: 'global' }).rows);
    assert.equal(b.L.ratingFor(c, '1v1'), a.L.ratingFor(c, '1v1'));
    // Saving later: several changes become one write, made when flushed.
    store.later('codes', () => ({ v: 1, owners: [['KW-333333', 'cai']] }), 60000);
    assert.equal(fs.existsSync(path.join(dir, 'codes.json')), false);
    store.flush();
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'codes.json'), 'utf8')).owners, [['KW-333333', 'cai']]);
    assert.equal(makeDataStore(() => '').read('ladder'), null, 'without a folder nothing is read or written');
    assert.equal(b.L.load({ v: 2 }), 0, 'an unknown format is ignored');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
