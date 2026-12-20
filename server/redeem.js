// Physical-to-digital product redemption (GDD 8.11, 18.31). Every physical pack carries a
// concealed single-use code that grants its exact digital counterpart once, to one account, at no
// charge: the same cards, palettes and order, as an unopened pack in the common inventory.
//
// Two files, two writers, both in the data folder. The codes tool (tools/codes.js) writes
// redeem-codes.json: production batches and packs, each pack with its product, its immutable
// ordered manifest, its activation state and the SHA-256 digest of its normalized code. Raw codes
// are printed on the inserts and are never stored or logged. This server writes
// redeem-claims.json: which account claimed which pack, the claim receipt and when it was opened.
// The server re-reads the codes file when it changes, so a batch the tool activates counts at once.
//
// Claim (redeem.claim). The code is normalized and checked (length, alphabet, check character);
// its digest is looked up, the pack's activation and claim state are checked, and in one step the
// pack is bound to the account with a claim id, saved before the answer. The receipt names the
// product and card count, never the cards. A retry by the same account answers with the original
// receipt; another account only hears that the code was used. Well-formed codes that are not found
// count against limits for the account, the connection and the network address. Preview
// (redeem.preview) names the product of an unclaimed code before claiming.
//
// Opening (redeem.open) is a separate step: the account holding the claim receives the exact
// manifest, and the claim is marked opened. Asking again returns the same manifest, so an
// interrupted opening can be finished without a second grant (the client grants each claim once).
// On connecting, a player hears of their unopened claims (redeem.mine), so a claim whose answer was
// lost still reaches their inventory. Nothing here ever rerolls or substitutes a card.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeCode, codeProblem, maskCode, productInfo } from '../shared/redeem.js';

export const MISS_MAX = 10;              // well-formed codes not found, per account and per connection...
export const MISS_ADDR_MAX = 30;         // ...and per network address, which players can share...
export const MISS_WINDOW = 3600 * 1000;  // ...in an hour
export const CODES_FILE = 'redeem-codes.json';
const STATES = ['issued', 'active', 'quarantined', 'void'];

// The digest kept for a code: the code itself is never stored.
export const digestOf = (code) => crypto.createHash('sha256').update('atitt-pack-code:' + normalizeCode(code)).digest('base64url');

// What the player is told, in English: the client translates it (client/js/i18n).
export const MESSAGES = {
  unknown: 'That code was not found. Check each character; if it is printed clearly and still fails, contact support with the batch number printed on the pack.',
  issued: 'This code is not active yet: packs are activated when they are shipped for sale. If you bought this pack, contact support with the batch number printed on it.',
  quarantined: 'This code cannot be redeemed: its pack was held back for a quality check. Contact support with the batch number printed on the pack.',
  void: 'This code is no longer valid. If you bought this pack, contact support with the batch number printed on it.',
  used: 'This code has already been redeemed.',
  rate: 'Too many codes were not found. Wait an hour, then try again.',
  account: 'Redeeming needs an account on this server: reconnect, then try again.',
  retry: 'The code could not be redeemed just now, and nothing was used. Try again in a moment.',
  notYours: 'That pack is not on this account.',
  missing: 'This pack’s contents could not be found. Contact support with your receipt; nothing has been used.',
};

// A codes store as the tool writes it, checked: { batches: Map, packs: Map(id), byDigest: Map }.
export function readCodes(json) {
  const batches = new Map();
  const packs = new Map();
  const byDigest = new Map();
  if (!json || typeof json !== 'object') return { batches, packs, byDigest };
  for (const b of Array.isArray(json.batches) ? json.batches : []) if (b && typeof b.id === 'string') batches.set(b.id, b);
  for (const p of Array.isArray(json.packs) ? json.packs : []) {
    if (!p || typeof p.id !== 'string' || typeof p.digest !== 'string' || !STATES.includes(p.state)) continue;
    if (!productInfo(p.product) || !Array.isArray(p.manifest) || !p.manifest.length) continue;
    packs.set(p.id, p);
    byDigest.set(p.digest, p);
  }
  return { batches, packs, byDigest };
}

export function installRedeem(X) {
  const { HANDLERS, send, error, str } = X;
  const clock = () => (X.now ? X.now() : Date.now());
  let codes = readCodes(null);
  let codesStamp = null;   // the codes file's modification time when it was read
  let fixed = false;       // codes given directly (tests): the file is not read
  const claims = new Map();   // pack id -> { pack, acct, claim, at, masked, opened }
  const byClaim = new Map();  // claim id -> the same record
  const misses = new Map();   // 'acct:<id>' or 'addr:<address>' -> { t, n }

  const codesPath = () => (X.CFG && X.CFG.dataDir ? path.join(X.CFG.dataDir, CODES_FILE) : null);
  // Read the codes file again when the tool has changed it.
  function freshCodes() {
    if (fixed) return codes;
    const f = codesPath();
    if (!f) return codes;
    let st = null;
    try { st = fs.statSync(f); } catch { if (codesStamp !== null) { codes = readCodes(null); codesStamp = null; } return codes; }
    if (st.mtimeMs !== codesStamp) {
      try { codes = readCodes(JSON.parse(fs.readFileSync(f, 'utf8'))); codesStamp = st.mtimeMs; if (X.log) X.log(`[redeem] ${codes.packs.size} pack${codes.packs.size === 1 ? '' : 's'} in ${CODES_FILE}`); } catch (e) { if (X.log) X.log(`[redeem] could not read ${CODES_FILE}: ${e.message}`); }
    }
    return codes;
  }
  const snapshot = () => ({ v: 1, claims: [...claims.values()] });
  // Claims are written at once: a claim that was answered must survive a restart. False when a
  // data folder is in use and the file could not be written.
  const persist = () => (X.data && X.data.enabled && X.data.enabled() ? X.data.write('redeem-claims', snapshot()) !== false : true);

  const receipt = (R, again = false) => {
    const P = codes.packs.get(R.pack);
    const info = productInfo(P ? P.product : R.product);
    return { claim: R.claim, pack: R.pack, product: info ? info.key : R.product, name: info ? info.name : R.product, icon: info ? info.icon : '📦', count: P ? P.manifest.length : null, at: R.at, masked: R.masked, opened: R.opened || null, batch: P ? P.batch : null, again };
  };
  // The limits on codes that are not found: [bucket, most allowed] for the connection, the
  // account and the address.
  const bucket = (k) => {
    let b = misses.get(k);
    if (!b) {
      if (misses.size > 20000) { const now = clock(); for (const [key, x] of misses) if (now - x.t > MISS_WINDOW) misses.delete(key); }
      b = { t: 0, n: 0 };
      misses.set(k, b);
    }
    return b;
  };
  const buckets = (c) => {
    const list = [[c.redeemMiss || (c.redeemMiss = { t: 0, n: 0 }), MISS_MAX, 'connection']];
    if (c.accountId) list.push([bucket('acct:' + c.accountId), MISS_MAX, 'account']);
    if (c.addr) list.push([bucket('addr:' + c.addr), MISS_ADDR_MAX, 'address']);
    return list;
  };
  const overLimit = (c) => { const now = clock(); return buckets(c).some(([b, max]) => now - b.t <= MISS_WINDOW && b.n >= max); };
  const countMiss = (c) => {
    const now = clock();
    for (const [b, max, what] of buckets(c)) {
      if (now - b.t > MISS_WINDOW) { b.t = now; b.n = 0; }
      if (++b.n === max && X.log) X.log(`[redeem] too many codes not found for this ${what} (${c.id}): limited for up to an hour`);
    }
    if (X.log) X.log(`[redeem] a code was not found (${c.id})`);
  };

  // Everything a code must pass: { P, n } or { why, code }.
  function lookup(c, raw) {
    if (!c.accountId) return { why: MESSAGES.account, code: 'account' };
    const n = normalizeCode(raw);
    const problem = codeProblem(n);
    if (problem) return { why: problem, code: 'format' };
    if (overLimit(c)) return { why: MESSAGES.rate, code: 'rate' };
    const P = freshCodes().byDigest.get(digestOf(n));
    if (!P) { countMiss(c); return { why: MESSAGES.unknown, code: 'unknown' }; }
    return { P, n };
  }

  HANDLERS['redeem.preview'] = (c, m) => {
    const r = lookup(c, str(m.code, 40));
    if (r.why) return error(c, 'redeem.preview', r.why, r.code);
    const R = claims.get(r.P.id);
    const info = productInfo(r.P.product);
    const state = R ? (R.acct === c.accountId ? 'yours' : 'used') : r.P.state;
    send(c, { t: 'redeem.preview', product: info.key, name: info.name, icon: info.icon, count: r.P.manifest.length, state, msg: state === 'used' ? MESSAGES.used : MESSAGES[state] || null });
  };

  HANDLERS['redeem.claim'] = (c, m) => {
    const r = lookup(c, str(m.code, 40));
    if (r.why) return error(c, 'redeem.claim', r.why, r.code);
    const P = r.P;
    const R = claims.get(P.id);
    if (R) {
      if (R.acct === c.accountId) return send(c, { t: 'redeem.claimed', receipt: receipt(R, true) });
      return error(c, 'redeem.claim', MESSAGES.used, 'used');
    }
    if (P.state !== 'active') return error(c, 'redeem.claim', MESSAGES[P.state], P.state);
    // Bind the pack to this account, save, then answer.
    const N = { pack: P.id, product: P.product, acct: c.accountId, claim: 'c' + crypto.randomBytes(9).toString('base64url'), at: clock(), masked: maskCode(r.n), opened: null };
    claims.set(P.id, N);
    byClaim.set(N.claim, N);
    let saved = false;
    try { saved = persist(); } catch { saved = false; }
    if (!saved) {
      claims.delete(P.id); byClaim.delete(N.claim);
      if (X.log) X.log('[redeem] a claim could not be saved, so it was undone');
      return error(c, 'redeem.claim', MESSAGES.retry, 'retry');
    }
    if (X.log) X.log(`[redeem] pack ${P.id} claimed (${N.claim})`);
    send(c, { t: 'redeem.claimed', receipt: receipt(N) });
  };

  HANDLERS['redeem.open'] = (c, m) => {
    const R = byClaim.get(str(m.claim, 40));
    if (!R || !c.accountId || R.acct !== c.accountId) return error(c, 'redeem.open', MESSAGES.notYours, 'unknown');
    const P = freshCodes().packs.get(R.pack);
    if (!P) return error(c, 'redeem.open', MESSAGES.missing, 'missing');
    const again = !!R.opened;
    if (!again) { R.opened = clock(); try { persist(); } catch { /* the opening is answered again on a retry */ } }
    send(c, { t: 'redeem.opened', receipt: receipt(R, again), cards: P.manifest.map((x) => ({ id: x.id, variant: typeof x.variant === 'string' ? x.variant : x.variant | 0, foil: !!x.foil, ...(x.sn ? { sn: x.sn } : {}) })) });
  };

  HANDLERS['redeem.mine'] = (c) => { if (c.accountId) send(c, { t: 'redeem.mine', list: mine(c.accountId) }); };
  const mine = (acct) => [...claims.values()].filter((R) => R.acct === acct && !R.opened).map((R) => receipt(R, true));

  return {
    // On connecting: the account's unopened claims.
    hello(c) { if (c.accountId) { const list = mine(c.accountId); if (list.length) send(c, { t: 'redeem.mine', list }); } },
    load(json) {
      claims.clear(); byClaim.clear();
      for (const R of json && Array.isArray(json.claims) ? json.claims : []) {
        if (!R || typeof R.pack !== 'string' || typeof R.claim !== 'string' || typeof R.acct !== 'string') continue;
        claims.set(R.pack, R); byClaim.set(R.claim, R);
      }
      return claims.size;
    },
    snapshot,
    setCodes(json) { codes = readCodes(json); fixed = true; },
    claimOf: (packId) => claims.get(packId) || null,
    MESSAGES,
  };
}
