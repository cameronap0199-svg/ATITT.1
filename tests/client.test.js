// Client modules that run without a browser: the translation layer and the Spanish
// dictionary (GDD 4.2), the strong-language filter (GDD 4.9) and key bindings (GDD 4.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The settings store expects a browser; give it storage and an empty page.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { body: null, hidden: false, documentElement: { style: { setProperty() {} }, dataset: {} }, addEventListener() {}, removeEventListener() {} };

const I = await import('../client/js/i18n.js');
const ES = (await import('../client/js/i18n/es.js')).default;
const store = await import('../client/js/store.js');
store.loadAll();
const P = await import('../client/js/profanity.js');
const K = await import('../client/js/keys.js');

// ---- translation layer -------------------------------------------------------------------
test('placeholders: {#n} takes numbers only, {~x} is itself translated, {x} is kept as written', () => {
  I.install({
    exact: { Settings: 'Ajustes', Back: 'Atrás', Lanes: 'Carriles' },
    patterns: [['{#n} cards', '{n} cartas'], ['Choose {~x}', 'Elige {x}'], ['Hello {name}', 'Hola {name}']],
  }, 'es');
  assert.equal(I.t('280 cards'), '280 cartas');
  assert.equal(I.t('Some cards'), 'Some cards', 'a word is not a number');
  assert.equal(I.t('Choose Lanes'), 'Elige Carriles');
  assert.equal(I.t('Hello Lanes'), 'Hola Lanes');
});

test('a leading icon and a trailing colon are kept around the translated words', () => {
  I.install({ exact: { Settings: 'Ajustes', Capture: 'Captura' }, patterns: [] }, 'es');
  assert.equal(I.t('⚙️ Settings'), '⚙️ Ajustes');
  assert.equal(I.t('Capture:'), 'Captura:');
  assert.equal(I.t('42'), '42', 'text without letters is left alone');
  // An emoji is set aside before any rule is tried, so a broad rule cannot take the whole line.
  I.install({ exact: {}, patterns: [['{#n} new finds: {~l}', '{n} hallazgos: {l}'], ['{a} and {#n} more', '{a} y {n} más']] }, 'es');
  assert.equal(I.t('📖 7 new finds: Moss and 4 more'), '📖 7 hallazgos: Moss y 4 más');
});

test('a plain placeholder stops at a " · " separator, which the last rule splits', () => {
  I.install({ exact: {}, patterns: [['Member since {d}', 'Miembro desde {d}'], ['Friend code {c}', 'Código de amigo {c}'], ['{~a} · {~b}', '{a} · {b}']] }, 'es');
  assert.equal(I.t('Member since 1/2/2026 · Friend code KW-1'), 'Miembro desde 1/2/2026 · Código de amigo KW-1');
});

test('text marked to stay in English is never rewritten by a pattern', () => {
  I.install({ exact: {}, patterns: [['Play {name}', 'Jugar {name}']] }, 'es');
  assert.equal(I.t('Play Dead'), 'Jugar Dead');
  I.keepEnglish(['Play Dead']);
  assert.equal(I.t('Play Dead'), 'Play Dead');
});

test('HTML is translated whole when it can be, otherwise between its tags', () => {
  I.install({ exact: { Settings: 'Ajustes', Back: 'Atrás', '<b>Rules</b> first': '<b>Reglas</b> primero' }, patterns: [] }, 'es');
  assert.equal(I.tHtml('<b>Rules</b> first'), '<b>Reglas</b> primero');
  assert.equal(I.tHtml('<b>Settings</b><br>Back'), '<b>Ajustes</b><br>Atrás');
});

test('English needs no dictionary and changes nothing', async () => {
  assert.equal(await I.setLanguage('en'), 'en');
  assert.equal(I.t('Settings'), 'Settings');
  assert.equal(I.lang(), 'en');
});

// ---- the Spanish dictionary ----------------------------------------------------------------
// The keys of `exact` as written in the file, so a key written twice (which JavaScript would
// silently collapse) is caught.
function writtenKeys() {
  const src = readFileSync(new URL('../client/js/i18n/es.js', import.meta.url), 'utf8');
  const start = src.indexOf('const exact = {'), end = src.indexOf('const patterns = [');
  const body = src.slice(start + 'const exact = {'.length, end);
  const strs = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '/' && body[i + 1] === '/') { i = body.indexOf('\n', i); if (i < 0) break; continue; }
    if (ch !== "'" && ch !== '"') continue;
    let s = '';
    for (i++; i < body.length && body[i] !== ch; i++) { if (body[i] === '\\') { i++; s += body[i] === 'u' ? (i += 4, String.fromCharCode(parseInt(body.slice(i - 3, i + 1), 16))) : body[i]; } else s += body[i]; }
    strs.push(s);
  }
  return strs.filter((_, i) => i % 2 === 0);
}

test('Spanish: every key is written once and every entry has a translation', () => {
  const keys = writtenKeys();
  const seen = new Set(), twice = [];
  for (const k of keys) { if (seen.has(k)) twice.push(k); seen.add(k); }
  assert.deepEqual(twice, []);
  assert.equal(keys.length, Object.keys(ES.exact).length);
  for (const [k, v] of Object.entries(ES.exact)) assert.ok(typeof v === 'string' && v.trim(), `no translation for “${k}”`);
  assert.ok(keys.length > 1500, 'the menus, the match and the Awards are covered');
});

test('Spanish: patterns keep their placeholders, and none is hidden behind an earlier one', () => {
  const pats = ES.patterns.map(I.compile);
  const names = (s) => [...s.matchAll(/\{[~#]?(\w+)\}/g)].map((m) => m[1]).sort();
  for (const p of pats) assert.deepEqual(names(p.out), names(p.src), `placeholders differ in “${p.src}”`);
  // A sample line for each pattern must be taken by that pattern (or one that says the same).
  const sample = (src) => src.replace(/\{#\w+\}/g, '7').replace(/\{~?\w+\}/g, 'Zq');
  const hidden = [];
  pats.forEach((p, i) => {
    const s = sample(p.src);
    const first = pats.findIndex((q) => q.re.test(s));
    if (first !== i && pats[first].out !== p.out) hidden.push(`${p.src}  ←  ${pats[first].src}`);
  });
  assert.deepEqual(hidden, []);
  assert.equal(ES.patterns.at(-1)[0], '{~a} · {~b}', 'the separator rule comes last');
});

test('Spanish: sample lines from the menus, the match and the Awards', () => {
  I.install(ES, 'es');
  const cases = {
    'Settings': 'Ajustes', 'End turn': 'Terminar turno', 'Your turn': 'Tu turno',
    'Round 2 · Turn 3': 'Ronda 2 · Turno 3', '280 cards': '280 cartas', '1 card': '1 carta',
    'Member since 10/12/2026': 'Miembro desde 10/12/2026', '1 changed': '1 cambiado', '3 changed': '3 cambiados',
    'Own every Feathered Identity': 'Ten todas las Identidades Feathered',
  };
  for (const [en, es] of Object.entries(cases)) assert.equal(I.t(en), es);
});

test('Spanish: gift notices, refunds and refusals, with pack names that hold a " · "', () => {
  I.install(ES, 'es');
  const cases = {
    '🎁 Rowan opened your gift: Swift Hare.': '🎁 Rowan abrió tu regalo: Swift Hare.',
    '↩️ Rowan returned your gift (3 × Themed Booster · Feathered). 2250 Acorns refunded.': '↩️ Rowan devolvió tu regalo (3 × Sobre temático · Feathered). Se te reembolsaron 2250 Bellotas.',
    '↩️ Refund: gift to Rowan (3 × Themed Booster · Feathered) · returned': '↩️ Reembolso: regalo para Rowan (3 × Sobre temático · Feathered) · devuelto',
    '🎁 Gift to Rowan: Collector Booster': '🎁 Regalo para Rowan: Sobre de coleccionista',
    'Hazel sent you 2 × Knotwood Forest Booster': 'Hazel te ha enviado 2 × Sobre de Knotwood Forest',
    '🎁 Your gift to Rowan was not sent and 750 Acorns was refunded: Rowan does not accept gifts.': '🎁 Tu regalo para Rowan no se envió y se te reembolsaron 750 Bellotas: Rowan no acepta regalos.',
    'Rowan accepts gifts from favourite friends only.': 'Rowan solo acepta regalos de sus amigos favoritos.',
    'Choose from 1 to 10 packs.': 'Elige de 1 a 10 sobres.',
    '✨ Unlocked Swift Hare': '✨ Desbloqueado: Swift Hare',
    'Returned · refunded': 'Devuelto · reembolsado',
  };
  for (const [en, es] of Object.entries(cases)) assert.equal(I.t(en), es);
});

test('Spanish: every Custom Game rule, option, preset and rule line is translated', async () => {
  // Collection notes every string that has no exact entry and no pattern.
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  const V = await import('../shared/variants.js');
  const texts = [];
  for (const d of [...V.RULES, ...V.RESTRICTIONS]) { texts.push(d.label); if (d.tip) texts.push(d.tip); for (const [, label] of d.options || []) texts.push(label); }
  for (const p of V.PRESETS) texts.push(p.name, p.text);
  for (const d of V.RULES) for (const [v] of d.options) for (const f of ['1v1', '2v2', 'ffa4']) texts.push(...V.ruleLines({ [d.id]: v }, {}, f));
  for (const d of V.RESTRICTIONS) for (const [v] of d.options || []) texts.push(...V.ruleLines({}, { [d.id]: v }));
  texts.push(...V.ruleLines({}, { factions: ['Pelted', 'Scaled'], noTypes: ['Equipment', 'Consumable', 'Action'], banned: ['KF-010', 'KF-020'] }));
  texts.push(...V.lobbyLines({ first: 'host', timers: 'relaxed' }), ...V.lobbyLines({ timers: 'off' }));
  for (const s of texts) I.t(s);
  assert.ok(texts.length > 120);
  assert.deepEqual([...globalThis.__i18nMissing], []);
  assert.equal(I.t('Card types left out: Equipment, Consumable, Action'), 'Tipos de carta excluidos: Equipo, Consumible, Acción');
  assert.equal(I.t('Mistfox: Silver cards are not allowed (up to Bronze).'), 'Mistfox: las cartas de rareza Plata no están permitidas (hasta Bronce).');
  assert.equal(I.t('Your turn · Round 3 of 12 · Turn 5'), 'Tu turno · Ronda 3 de 12 · Turno 5');
  localStorage.removeItem('atitt.i18n.collect');
});

// ---- strong-language filter ----------------------------------------------------------------
test('the strong-language filter masks whole words, disguised or not, in English and Spanish', () => {
  assert.equal(P.mask('what the fuck'), 'what the f•••');
  assert.equal(P.mask('sh1t happens'), 's••• happens');
  assert.equal(P.mask('¡Mierda!'), '¡M•••••!');
  assert.equal(P.mask('Scunthorpe and Essex are places'), 'Scunthorpe and Essex are places');
  assert.equal(P.mask('A classic pass'), 'A classic pass');
  store.setSetting('social', 'profanityFilter', true);
  assert.equal(P.clean('oh shit'), 'oh s•••');
  store.setSetting('social', 'profanityFilter', false);
  assert.equal(P.clean('oh shit'), 'oh shit');
});

// ---- key bindings -----------------------------------------------------------------------------
test('key bindings: conflicts are found within a context, never across match and replay', () => {
  store.setSetting('controls', 'keys', {});
  assert.equal(K.keyFor('endTurn'), 'e');
  assert.equal(K.conflict('endTurn', 'l').id, 'log');
  assert.equal(K.conflict('endTurn', 'e'), null, 'its own key');
  assert.equal(K.conflict('replayToggle', 'e'), null, 'replay keys mean nothing in a live match');
  assert.equal(K.conflict('pass', ' '), null);
  assert.equal(K.conflict('replayNext', ' ').id, 'replayToggle');
  for (const k of ['escape', 'tab', 'f5']) assert.ok(K.RESERVED.has(k));
});

test('key bindings: a rebound key takes over, and an alternate key steps aside for it', () => {
  store.setSetting('controls', 'keys', { endTurn: 'w' });
  assert.equal(K.keyFor('endTurn'), 'w');
  assert.deepEqual(K.keysFor('panUp'), ['arrowup'], 'W now ends the turn');
  assert.ok(K.matches({ key: 'W' }, 'endTurn'));
  assert.ok(!K.matches({ key: 'w', ctrlKey: true }, 'endTurn'), 'combinations belong to the browser');
  store.setSetting('controls', 'keys', {});
  assert.deepEqual(K.keysFor('panUp'), ['arrowup', 'w']);
});

// ---- deck codes (GDD 7.5.2) -----------------------------------------------------------------
test('deck codes: a damaged code is imported as a draft with every readable card, and the rest explained', () => {
  const good = store.encodeDeck({ name: 'Lantern Road', cards: { 'KF-001': 2, 'KF-086': 3 } });
  assert.deepEqual(store.decodeDeckLoose(good), { name: 'Lantern Road', cards: { 'KF-001': 2, 'KF-086': 3 }, problems: [] });
  const r = store.decodeDeckLoose('ATITT1:Broken%20Deck:001x2.999x1.abc.086x5.007');
  assert.equal(r.name, 'Broken Deck');
  assert.deepEqual(r.cards, { 'KF-001': 2, 'KF-086': 3, 'KF-007': 1 }, 'copies beyond three are kept at three; a bare number is one copy');
  assert.equal(r.problems.length, 3);
  assert.ok(r.problems.some((x) => x.includes('KF-999')) && r.problems.some((x) => x.includes('“abc”')) && r.problems.some((x) => /5 copies in the code, 3 kept/.test(x)));
  const bare = store.decodeDeckLoose('001x2 086x1');
  assert.deepEqual(bare.cards, { 'KF-001': 2, 'KF-086': 1 });
  assert.match(bare.problems[0], /does not start with ATITT1/);
  assert.throws(() => store.decodeDeckLoose('hello there'), /not a deck code/);
  assert.throws(() => store.decodeDeck('ATITT1:Broken:001x2.999x1'), /Unknown card/, 'the strict reader still refuses');
});
