#!/usr/bin/env node
// The cards tool (GDD 18.21): the Card Editor's command line, for balance spreadsheets, review and
// publication. Drafts live in a workspace file in the data folder (DATA_DIR, or server/data);
// publication appends approved drafts to shared/cards/patches.js, which every client, server and
// test loads over the base set.
//
//   npm run cards -- export [--out FILE]                       the set as a CSV sheet (stable IDs)
//   npm run cards -- import FILE --author NAME [--note TEXT] [--dry-run]
//                                                              a sheet: reviewed changes become draft versions
//   npm run cards -- merge FILE                                drafts exported from the Card Editor screen
//   npm run cards -- status                                    drafts, their state and gate
//   npm run cards -- show ID                                   changes, diagnostics, test cases
//   npm run cards -- test ID|all                               test cases on the engine (published card or draft)
//   npm run cards -- review ID --by NAME [--note TEXT]
//   npm run cards -- approve ID --by NAME [--note TEXT]        someone other than the version's author
//   npm run cards -- send-back ID --by NAME [--note TEXT]
//   npm run cards -- publish ID|--approved --by NAME [--note TEXT]
//   npm run cards -- discard ID --by NAME
//   npm run cards -- history [ID]
//
// Import matches rows to cards by ID only, and never adds, renames the ID of, or retypes a card.
// Publication re-runs the diagnostics and every test case on the engine, writes patches.js, then
// loads the set again in a fresh process and restores the previous file if anything fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { allCards, publishedCard } from '../shared/cards/index.js';
import { PATCHES } from '../shared/cards/patches.js';
import { draftOf, diagnose } from '../shared/cardEditor.js';
import { runAll, publishGate } from '../shared/cardTests.js';
import { exportSheet, importSheet } from '../shared/cardSheet.js';
import * as W from '../shared/cardWorkspace.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = process.env.DATA_DIR && !/^(off|none|memory)$/i.test(process.env.DATA_DIR) ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'server', 'data');
const FILE = path.join(DIR, 'card-workspace.json');
const PATCH_FILE = path.join(ROOT, 'shared', 'cards', 'patches.js');

const operator = () => { try { return os.userInfo().username; } catch { return process.env.USER || 'unknown'; } };
const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } };
const load = () => W.loadWorkspace(readJson(FILE, null));
function save(ws) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(ws, null, 1));
  fs.renameSync(FILE + '.tmp', FILE);
}
function opt(args, name, { required = false } = {}) {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : undefined;
  if (required && (v === undefined || v.startsWith('--'))) throw new Error(`--${name} is required.`);
  return v;
}
const flag = (args, name) => args.includes(`--${name}`);
const out = (s = '') => process.stdout.write(s + '\n');
const show = (v) => (v === undefined ? '(none)' : typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v));
const short = (s, n = 110) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const card = (id) => { const c = publishedCard(id); if (!c || c.token) throw new Error(`${id} is not a card in the set.`); return c; };
const gateFor = (draft) => publishGate(draft, { diagnostics: diagnose(draft, { cards: allCards() }) });

function printChanges(changes) {
  for (const c of changes) out(`    ${c.path}: ${short(show(c.before), 60)} -> ${short(show(c.after), 60)}`);
}
function printGate(g) {
  out(`  gate: ${g.ok ? 'clear' : 'blocked'} — ${g.tests.passed} passed, ${g.failed} failed, ${g.skipped} skipped${g.errors ? `, ${g.errors} diagnostic error${g.errors === 1 ? '' : 's'}` : ''}`);
  for (const r of g.reasons.slice(0, 12)) out(`    ✗ ${r}`);
}

const cmds = {
  export(args) {
    const csv = exportSheet();
    const to = opt(args, 'out');
    if (to) { fs.writeFileSync(to, csv); out(`Wrote ${allCards().filter((c) => !c.token).length} cards to ${to}.`); } else process.stdout.write(csv);
  },
  import(args) {
    const file = args[0];
    if (!file) throw new Error('Name the CSV file to import.');
    const dry = flag(args, 'dry-run');
    const author = dry ? opt(args, 'author') || operator() : opt(args, 'author', { required: true });
    const res = importSheet(fs.readFileSync(file, 'utf8'));
    for (const n of res.notes) out(`note: ${n}`);
    for (const e of res.errors) out(`error: line ${e.line}${e.column ? ` (${e.column})` : ''}: ${e.msg}`);
    out(`${res.rows.length} card${res.rows.length === 1 ? '' : 's'} changed, ${res.unchanged} unchanged, ${res.errors.length} row error${res.errors.length === 1 ? '' : 's'} (rows with errors are left out).`);
    const ws = load();
    for (const r of res.rows) {
      out(`\n${r.id} ${r.name} (line ${r.line})`);
      printChanges(r.changes);
      for (const d of r.diagnostics.filter((x) => x.level !== 'info')) out(`    ${d.level}: ${d.msg}`);
      if (!dry) W.saveDraft(ws, { ...(W.currentDraft(ws, r.id) || {}), ...r.draft, tests: (W.currentDraft(ws, r.id) || {}).tests }, { author, note: opt(args, 'note') || `Imported from ${path.basename(file)}`, card: card(r.id) });
    }
    if (!dry && res.rows.length) { save(ws); out(`\nSaved ${res.rows.length} draft version${res.rows.length === 1 ? '' : 's'} to ${FILE}. Review them with "status" and "show".`); }
    if (dry) out('\nDry run: nothing was saved.');
    if (res.errors.length) process.exitCode = 1;
  },
  merge(args) {
    const file = args[0];
    if (!file) throw new Error('Name the workspace file exported from the Card Editor.');
    const incoming = W.loadWorkspace(readJson(file, null));
    const ws = load();
    let n = 0;
    for (const [id, e] of Object.entries(incoming.entries)) {
      card(id);
      const mine = ws.entries[id];
      if (mine && W.latestVersion(mine).at >= W.latestVersion(e).at) { out(`${id}: kept the newer draft already here.`); continue; }
      ws.entries[id] = e; n++;
      out(`${id}: took version ${W.latestVersion(e).n} (${W.STATUS[e.status]}).`);
    }
    ws.log.push({ at: Date.now(), action: 'merge', id: null, by: operator(), note: `${n} draft(s) from ${path.basename(file)}` });
    save(ws);
  },
  status() {
    const ws = load();
    const ids = Object.keys(ws.entries).sort();
    if (!ids.length) { out('No drafts in the workspace.'); return; }
    for (const id of ids) {
      const e = ws.entries[id], v = W.latestVersion(e), g = gateFor(v.draft);
      out(`${id} ${v.draft.name}: ${W.STATUS[e.status]}, version ${v.n} by ${v.author}, ${W.changesOf(ws, id).length} change(s), gate ${g.ok ? 'clear' : `blocked (${g.reasons.length})`}${e.approval ? `, approved by ${e.approval.by}` : ''}`);
    }
    out(`\n${PATCHES.length} patch${PATCHES.length === 1 ? '' : 'es'} published.`);
  },
  show(args) {
    const id = args[0];
    const ws = load();
    const e = W.entryOf(ws, id);
    const draft = e ? W.latestVersion(e).draft : draftOf(card(id));
    out(`${id} ${draft.name}${e ? ` — ${W.STATUS[e.status]}, version ${W.latestVersion(e).n}` : ' — published, no draft'}`);
    if (e) { out('  changes from the published card:'); printChanges(W.changesOf(ws, id)); }
    const diags = diagnose(draft, { cards: allCards() });
    for (const d of diags) out(`  ${d.level}: ${d.path} — ${d.msg}`);
    printGate(gateFor(draft));
  },
  test(args) {
    const ws = load();
    const ids = args[0] === 'all' ? allCards().filter((c) => !c.token).map((c) => c.id) : [args[0]];
    let fail = 0;
    for (const id of ids) {
      const draft = W.currentDraft(ws, id) || draftOf(card(id));
      const r = runAll(draft);
      if (ids.length === 1 || r.failed) {
        out(`${id} ${draft.name}: ${r.passed} passed, ${r.failed} failed, ${r.skipped} skipped`);
        for (const x of r.results) {
          if (ids.length > 1 && x.status !== 'fail') continue;
          out(`  ${x.status === 'pass' ? '✓' : x.status === 'skip' ? '–' : '✗'} ${x.name}${x.setup ? ` (${x.setup})` : ''}${x.why ? `: ${x.why}` : ''}`);
          for (const k of x.checks) if (!k.ok || k.note || ids.length === 1) out(`      ${k.ok ? (k.note ? '·' : '✓') : '✗'} ${k.label}${k.detail ? ` — ${k.detail}` : ''}`);
        }
      }
      fail += r.failed;
    }
    if (ids.length > 1) out(`${ids.length} cards tested, ${fail} failing case${fail === 1 ? '' : 's'}.`);
    if (fail) process.exitCode = 1;
  },
  review(args) {
    const ws = load(), id = args[0], e = W.entryOf(ws, id);
    if (!e) throw new Error(`${id} has no draft.`);
    W.requestReview(ws, id, { by: opt(args, 'by', { required: true }), note: opt(args, 'note'), gate: gateFor(W.latestVersion(e).draft) });
    save(ws); out(`${id} is in review.`);
  },
  approve(args) {
    const ws = load(), id = args[0], e = W.entryOf(ws, id);
    if (!e) throw new Error(`${id} has no draft.`);
    W.approve(ws, id, { by: opt(args, 'by', { required: true }), note: opt(args, 'note'), gate: gateFor(W.latestVersion(e).draft) });
    save(ws); out(`${id} version ${W.latestVersion(e).n} is approved.`);
  },
  'send-back'(args) {
    const ws = load();
    W.sendBack(ws, args[0], { by: opt(args, 'by', { required: true }), note: opt(args, 'note') });
    save(ws); out(`${args[0]} is back in editing.`);
  },
  discard(args) {
    const ws = load();
    if (!W.discardDraft(ws, args[0], { by: opt(args, 'by', { required: true }) })) throw new Error(`${args[0]} has no draft.`);
    save(ws); out(`${args[0]}: draft discarded.`);
  },
  history(args) {
    const ws = load(), id = args[0];
    if (id) {
      const e = W.entryOf(ws, id);
      if (!e) throw new Error(`${id} has no draft.`);
      for (const v of e.versions) out(`  v${v.n} ${new Date(v.at).toISOString()} ${v.author}${v.note ? ` — ${v.note}` : ''}`);
    }
    for (const l of ws.log.filter((x) => !id || x.id === id).slice(-40)) out(`${new Date(l.at).toISOString()} ${l.action}${l.id ? ` ${l.id}` : ''}${l.by ? ` by ${l.by}` : ''}${l.note ? ` — ${l.note}` : ''}`);
    if (!id) for (const p of PATCHES) out(`published ${p.publishedAt} ${p.id} patch ${p.version} — author ${p.author}, approved by ${p.approvedBy}${p.note ? ` — ${p.note}` : ''}`);
  },
  publish(args) {
    const ws = load();
    const by = opt(args, 'by', { required: true });
    const ids = flag(args, 'approved') ? Object.keys(ws.entries).filter((id) => ws.entries[id].status === 'approved') : [args[0]];
    if (!ids.length || !ids[0]) throw new Error('Name a draft, or use --approved for every approved draft.');
    const patches = [...PATCHES];
    const added = [];
    for (const id of ids) {
      const e = W.entryOf(ws, id);
      if (!e) throw new Error(`${id} has no draft.`);
      const g = gateFor(W.latestVersion(e).draft);
      printGate(g);
      const p = W.publishEntry(ws, id, { by, gate: g, published: patches, note: opt(args, 'note') });
      patches.push(p); added.push(p);
    }
    const previous = fs.readFileSync(PATCH_FILE, 'utf8');
    fs.writeFileSync(PATCH_FILE + '.tmp', W.patchesSource(patches));
    fs.renameSync(PATCH_FILE + '.tmp', PATCH_FILE);
    // load the set again from scratch: it must validate with the new patches in place
    try {
      execFileSync(process.execPath, ['--input-type=module', '-e', "import('./shared/cards/index.js').then((m) => { const e = m.validateCards(); if (e.length) { console.error(e.join('\\n')); process.exit(1); } })"], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (err) {
      fs.writeFileSync(PATCH_FILE, previous);
      throw new Error(`The set did not load with the new patch, so patches.js was restored: ${String(err.stderr || err.message).trim()}`);
    }
    save(ws);
    for (const p of added) out(`Published ${p.id} patch ${p.version} (${p.changes.length} change${p.changes.length === 1 ? '' : 's'}), approved by ${p.approvedBy}.`);
    out('Restart the game server so it loads the new patches; clients load them on their next visit.');
  },
};

const [cmd, ...rest] = process.argv.slice(2);
if (!cmds[cmd]) {
  out(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//   npm')).map((l) => l.slice(3)).join('\n'));
  process.exitCode = cmd ? 1 : 0;
} else {
  try { cmds[cmd](rest); } catch (e) { process.stderr.write(`cards: ${e.message}\n`); process.exitCode = 1; }
}
