#!/usr/bin/env node
// The codes tool (GDD 8.11.3, 18.31): makes the codes and manifests of physical packs and changes
// their activation state, for production and for support. It writes redeem-codes.json in the data
// folder (DATA_DIR, or server/data); a running game server reads that file again when it changes.
// The server's own claims file is only read here, never written.
//
//   npm run codes -- make standard 24 [--batch NAME] [--box 24] [--activate] [--out FILE]
//   npm run codes -- make themed:Feathered 12 | collector 6 | promo:KF-001 50 | deck:<id> 10
//   npm run codes -- activate PACK|BOX|BATCH                  shipped for sale, or passed a recheck
//   npm run codes -- quarantine PACK|BOX|BATCH [--note TEXT]  held back: unclaimed packs only
//   npm run codes -- void PACK|BOX|BATCH [--note TEXT]        never valid again: unclaimed only
//   npm run codes -- status CODE|PACK [--manifest]
//   npm run codes -- list
//   npm run codes -- audit [PACK|BOX|BATCH]
//
// "make" prints one line per pack (batch, box, pack id, product, code) to the terminal or to
// --out. That list goes to the printer and nowhere else: the codes file keeps only each code's
// digest. Each pack's manifest is its actual contents, made with secure randomness and fixed from
// then on; redeeming and opening never reroll it. Every change of state is kept in the file's
// audit list, with who ran it, when, how many packs changed and the note given.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openProduct } from '../shared/packs.js';
import { practiceDeck } from '../shared/decks.js';
import { rollVariant, isHolo, originalVid } from '../shared/cardVariants.js';
import { makeCode, normalizeCode, codeProblem, formatCode, productInfo } from '../shared/redeem.js';
import { digestOf, readCodes, CODES_FILE } from '../server/redeem.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = process.env.DATA_DIR && !/^(off|none|memory)$/i.test(process.env.DATA_DIR) ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'server', 'data');
const FILE = path.join(DIR, CODES_FILE);
const CLAIMS = path.join(DIR, 'redeem-claims.json');

const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } };
function save(data) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
}
const load = () => { const d = readJson(FILE, { v: 1, batches: [], packs: [] }); d.batches = d.batches || []; d.packs = d.packs || []; d.audit = d.audit || []; return d; };
const operator = () => { try { return os.userInfo().username; } catch { return process.env.USER || null; } };
const audit = (data, action, target, packs, note) => data.audit.push({ at: Date.now(), by: operator(), action, target, packs, note: typeof note === 'string' ? note.slice(0, 300) : null });
const claimed = () => new Map((readJson(CLAIMS, { claims: [] }).claims || []).map((R) => [R.pack, R]));
const rand = () => crypto.randomInt(0, 2 ** 32) / 2 ** 32;

// The actual contents of one pack of a product: [{ id, variant, foil }], in reveal order. The
// variant is the exact Variant ID (7.10.1) the digital counterpart grants: card, artwork and
// palette match the physical card, with no reroll (8.11).
export function manifestFor(key) {
  const info = productInfo(key);
  if (!info) throw new Error(`Unknown product: ${key}`);
  if (info.kind === 'booster') return openProduct(rand, key).map((c) => ({ id: c.id, variant: c.variant, foil: !!c.foil }));
  if (info.kind === 'promo') return [{ id: info.card, variant: rollVariant(info.card, rand), foil: isHolo(info.card) }];
  const comp = practiceDeck(info.deck);
  return Object.keys(comp).sort().flatMap((id) => Array.from({ length: comp[id] }, () => ({ id, variant: originalVid(id), foil: isHolo(id) })));
}

function make(args) {
  const key = args._[1];
  const n = Number(args._[2] || 1);
  if (!productInfo(key)) throw new Error(`Unknown product "${key}". Products: standard, collector, themed:<Faction>, promo:<card id>, deck:<practice deck id>.`);
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw new Error('Make from 1 to 100,000 packs at a time.');
  const data = load();
  const batch = args.batch || 'B' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + crypto.randomBytes(2).toString('hex').toUpperCase();
  if (data.batches.some((b) => b.id === batch)) throw new Error(`Batch ${batch} exists already.`);
  const box = Number(args.box || 0);
  const digests = new Set(data.packs.map((p) => p.digest));
  const lines = [];
  for (let i = 1; i <= n; i++) {
    let code;
    do code = makeCode((m) => crypto.randomInt(0, m)); while (digests.has(digestOf(code)));
    const digest = digestOf(code);
    digests.add(digest);
    const id = `${batch}-${String(i).padStart(5, '0')}`;
    const boxId = box > 0 ? `${batch}-X${String(Math.ceil(i / box)).padStart(4, '0')}` : null;
    data.packs.push({ id, batch, box: boxId, product: key, digest, state: args.activate ? 'active' : 'issued', manifest: manifestFor(key), made: Date.now() });
    lines.push([batch, boxId || '', id, key, formatCode(code)].join(','));
  }
  data.batches.push({ id: batch, product: key, packs: n, box: box || null, made: Date.now(), activated: args.activate ? Date.now() : null });
  audit(data, args.activate ? 'make, active' : 'make', batch, n, typeof args.note === 'string' ? args.note : null);
  save(data);
  const text = 'batch,box,pack,product,code\n' + lines.join('\n') + '\n';
  if (args.out) { fs.writeFileSync(args.out, text, { mode: 0o600 }); console.log(`Made ${n} pack${n === 1 ? '' : 's'} of ${key} in batch ${batch}${args.activate ? ', active' : ' (not active yet)'}. Codes written to ${args.out}.`); }
  else { process.stdout.write(text); console.error(`Made ${n} pack${n === 1 ? '' : 's'} of ${key} in batch ${batch}${args.activate ? ', active' : ' (not active yet: run activate when they ship)'}.`); }
}

// Packs named by a pack id or a batch id.
function select(data, which) {
  const list = data.packs.filter((p) => p.id === which || p.batch === which || p.box === which);
  if (!list.length) throw new Error(`No pack, box or batch is called ${which}.`);
  return list;
}
// Claimed packs never change: their claim stands. Void is final. Activation is for packs waiting
// to ship, or held back and then passed.
function setState(args, state) {
  const data = load();
  const taken = claimed();
  let n = 0; let skipped = 0;
  for (const p of select(data, args._[1])) {
    if (taken.has(p.id) || p.state === 'void' || p.state === state) { skipped++; continue; }
    p.state = state; n++;
  }
  if (state === 'active') for (const b of data.batches) if (b.id === args._[1]) b.activated = Date.now();
  audit(data, state === 'active' ? 'activate' : state === 'quarantined' ? 'quarantine' : 'void', args._[1], n, typeof args.note === 'string' ? args.note : null);
  save(data);
  console.log(`${n} pack${n === 1 ? '' : 's'} now ${state}.${skipped ? ` ${skipped} left as they were (claimed, void, or ${state} already).` : ''}`);
}

function status(args) {
  const data = load();
  const q = String(args._[1] || '');
  const n = normalizeCode(q);
  const p = !codeProblem(n) ? data.packs.find((x) => x.digest === digestOf(n)) : data.packs.find((x) => x.id === q);
  if (!p) { console.log(codeProblem(n) && !data.packs.some((x) => x.id === q) ? `Not a pack id, and not a valid code: ${codeProblem(n)}` : 'No pack has that code or id.'); return; }
  const R = claimed().get(p.id);
  console.log(`Pack ${p.id} · batch ${p.batch}${p.box ? ` · box ${p.box}` : ''} · ${productInfo(p.product).name} · ${p.manifest.length} cards · ${p.state}`);
  console.log(R ? `Claimed ${new Date(R.at).toISOString()} by account ${R.acct} (claim ${R.claim})${R.opened ? `, opened ${new Date(R.opened).toISOString()}` : ', not opened yet'}.` : 'Not claimed.');
  if (args.manifest) for (const [i, c] of p.manifest.entries()) console.log(`  ${String(i + 1).padStart(2)}. ${c.id} variant ${c.variant}${c.foil ? ' foil' : ''}`);
}

function showAudit(args) {
  const data = load();
  const q = args._[1];
  // A pack's or a box's entries include those of its box and batch.
  const p = q ? data.packs.find((x) => x.id === q || x.box === q) : null;
  const names = new Set([q, p && p.batch, p && p.box].filter(Boolean));
  const rows = q ? data.audit.filter((e) => names.has(e.target)) : data.audit;
  if (!rows.length) { console.log(q ? `Nothing in the audit list for ${q}.` : 'The audit list is empty.'); return; }
  for (const e of rows) console.log(`${new Date(e.at).toISOString()} · ${e.action} ${e.target} · ${e.packs} pack${e.packs === 1 ? '' : 's'}${e.by ? ` · by ${e.by}` : ''}${e.note ? ` · ${e.note}` : ''}`);
}

function list() {
  const data = load();
  const taken = claimed();
  if (!data.batches.length) { console.log(`No batches yet in ${FILE}.`); return; }
  for (const b of data.batches) {
    const packs = data.packs.filter((p) => p.batch === b.id);
    const by = (s) => packs.filter((p) => p.state === s).length;
    console.log(`${b.id} · ${b.product} · ${packs.length} pack${packs.length === 1 ? '' : 's'} · active ${by('active')}, waiting ${by('issued')}, quarantined ${by('quarantined')}, void ${by('void')} · claimed ${packs.filter((p) => taken.has(p.id)).length}`);
  }
}

function parse(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; out[k] = v; } else out._.push(a);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parse(process.argv.slice(2));
  try {
    ({ make, activate: (a) => setState(a, 'active'), quarantine: (a) => setState(a, 'quarantined'), void: (a) => setState(a, 'void'), status, list, audit: showAudit }[args._[0]] || (() => {
      console.log('Usage: npm run codes -- make PRODUCT COUNT [--batch NAME] [--box N] [--activate] [--out FILE] | activate|quarantine|void PACK|BOX|BATCH [--note TEXT] | status CODE|PACK [--manifest] | list | audit [PACK|BOX|BATCH]');
      process.exitCode = 1;
    }))(args);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
export { readCodes };
