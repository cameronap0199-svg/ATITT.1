// Navigation (GDD 3.5): every route the client navigates to by name is registered, so no
// button or cross-link can lead to a missing screen; the primary navigation reaches every
// main section.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../client/js/', import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.js')) files.push(p);
  }
})(ROOT);
const main = readFileSync(join(ROOT, 'main.js'), 'utf8');
const screens = /const SCREENS = \{([^}]*)\}/.exec(main);
assert.ok(screens, 'main.js registers its screens in SCREENS');
const ROUTES = new Set(screens[1].split(',').map((x) => x.trim().split(':')[0].trim().replace(/'/g, '')).filter(Boolean));
// screens that load on first use (or in the background once the game is idle)
const lazy = /const LAZY = \{([\s\S]*?)\n\};/.exec(main);
assert.ok(lazy, 'main.js lists its lazily loaded screens in LAZY');
for (const m of lazy[1].matchAll(/^\s*'?([\w-]+)'?:\s*(?:\[\s*)?\(\) => import\('\.\/[\w/]+\.js'\)/gm)) ROUTES.add(m[1]);

test('every route navigated to by name is registered', () => {
  const used = new Map();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bgo\(\s*'([\w-]+)'/g)) used.set(m[1], f.slice(ROOT.length));
  }
  assert.ok(used.size >= 15, `found ${used.size} named routes`);
  const missing = [...used].filter(([name]) => !ROUTES.has(name));
  assert.deepEqual(missing, [], 'routes without a screen');
});

test('the primary navigation reaches every main section', () => {
  const shell = readFileSync(join(ROOT, 'shell.js'), 'utf8');
  const prim = /PRIMARY = \[([\s\S]*?)\];/.exec(shell);
  assert.ok(prim, 'shell.js lists the primary navigation');
  const ids = [...prim[1].matchAll(/id: '([\w-]+)'/g)].map((m) => m[1]);
  for (const id of ids) assert.ok(ROUTES.has(id), `primary navigation item ${id} has a screen`);
  for (const want of ['play', 'decks', 'shop', 'codex', 'radio']) assert.ok(ids.includes(want), `${want} is in the primary navigation`);
});

test('the router falls back to Home for an unknown route and returns to the landing tab', () => {
  const src = readFileSync(join(ROOT, 'router.js'), 'utf8');
  assert.match(src, /That screen is not available/);
  assert.match(src, /top\.state\.tab !== top\.landing/);
});
