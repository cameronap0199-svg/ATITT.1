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
const { MESSAGES: REDEEM_MESSAGES } = await import('../server/redeem.js');
const { codeProblem } = await import('../shared/redeem.js');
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

test('Spanish: the Shop’s availability, collections and bundles, and codes from physical packs', () => {
  I.install(ES, 'es');
  const cases = {
    '⏳ Ends in 47 days': '⏳ Termina en 47 días', '❄️ Ends in 5 hours': '❄️ Termina en 5 horas', '📅 From 22 sept 2027': '📅 Desde el 22 sept 2027',
    '🎃 Returns 22 sept 2027': '🎃 Vuelve el 22 sept 2027', 'New release': 'Novedad', 'Retired': 'Retirado',
    'Seasonal: on sale every year from 10 de diciembre to 6 de enero. This year it is on sale until 6 de enero de 2027.': 'De temporada: a la venta cada año del 10 de diciembre al 6 de enero. Este año se vende hasta el 6 de enero de 2027.',
    'Limited time: on sale until 31 de enero de 2027. It will not return; whoever owns it keeps it.': 'Por tiempo limitado: a la venta hasta el 31 de enero de 2027. No volverá; quien lo tenga lo conserva.',
    'Coming soon: on sale from 22 de septiembre de 2027, then every year from 22 de septiembre to 2 de noviembre.': 'Próximamente: a la venta desde el 22 de septiembre de 2027 y después cada año del 22 de septiembre al 2 de noviembre.',
    'Shop: 🌰 300. Retired: no longer sold. It may return in a future event; whoever owns it keeps it.': 'Tienda: 🌰 300. Retirado: ya no se vende. Puede volver en un evento futuro; quien lo tenga lo conserva.',
    'Earned at player level 5': 'Se consigue al nivel de jugador 5', 'Earned 10/12/2026': 'Obtenido el 10/12/2026',
    'Identity collection · Four-Restless': 'Colección de Identidad · Four-Restless', 'You own 1 of 8': 'Tienes 1 de 8',
    'Bundle: the 7 items you can still buy': 'Paquete: los 7 objetos que aún puedes comprar', 'Save 20%': 'Ahorra un 20 %',
    'Buy 7 items of the Four-Restless collection for 2,520 Acorns + 320 Tearstones?': '¿Comprar 7 objetos de la colección Four-Restless por 2,520 Bellotas + 320 Piedras de grieta?',
    'Collection: Four-Restless (7 items)': 'Colección: Four-Restless (7 objetos)',
    'Snowfolk is not on sale right now, so it cannot be given.': 'Snowfolk no está a la venta ahora mismo, así que no se puede regalar.',
    'Buy 3 × Themed Booster (Ghoul) for 2,250 Acorns?': '¿Comprar 3 × Sobre temático (Ghoul) por 2,250 Bellotas?',
    '12 cards · 3 new to your collection · best pull: Grobbler (Gold)': '12 cartas · 3 nuevas para tu colección · mejor carta: Grobbler (Oro)',
    'KF-001 · Gold Identity': 'KF-001 · Identidad (Oro)', 'Bronze 25% · Silver 45%': 'Bronce 25 % · Plata 45 %',
    '🎟️ Redeemed: Themed Booster · Ghoul (••••-••••-••••-ABCD)': '🎟️ Canjeado: Sobre temático · Ghoul (••••-••••-••••-ABCD)',
    'Code redeemed: Knotwood Forest Booster': 'Código canjeado: Sobre de Knotwood Forest', 'Code redeemed: KNOTWOOD': 'Código canjeado: KNOTWOOD',
    'Redeemed 15 dic 2026, 10:04 · code ••••-••••-••••-ABCD': 'Canjeado el 15 dic 2026, 10:04 · código ••••-••••-••••-ABCD',
    'One Knotwood Forest Booster added.': 'Añadido: Un sobre de Knotwood Forest.',
  };
  for (const [en, es] of Object.entries(cases)) assert.equal(I.t(en), es);
  // Every answer the server and the code check can give is translated whole.
  const said = [...Object.values(REDEEM_MESSAGES), ...['', 'ABCD0EFG', 'ABC!', 'ABCD', 'AAAAAAAAAAAAAAAB'].map(codeProblem)];
  assert.ok(said.every(Boolean));
  for (const s of said) assert.notEqual(I.t(s), s, `not translated: ${s}`);
});

test('Spanish: the Codex encyclopedia, its entries, world pages and history', async () => {
  I.install(ES, 'es');
  const C = await import('../shared/constants.js');
  const L = await import('../shared/lore.js');
  const cases = {
    '📖 From the archives': '📖 De los archivos', 'Not yet recorded: ': 'Aún sin registrar: ', 'Habitat: ': 'Hábitat: ',
    'Temperament: ': 'Temperamento: ', 'Hopping': 'A saltos', 'Choleric': 'Colérico', 'assertive, aggressive': 'asertivo, agresivo',
    '📈 Collection progress': '📈 Progreso de la colección', 'Owned now': 'En propiedad ahora', '∅ Missing': '∅ Que faltan',
    '280 cards': '280 cartas', '49 discovered': '49 descubiertas', '8 factions': '8 facciones', '12 missing': 'faltan 12',
    '1 other card': '1 carta de otro tipo', '3 other cards': '3 cartas de otros tipos', 'Own every Knot-Bot Identity': 'Ten todas las Identidades Knot-Bot',
    '📖 Encyclopedia entry unlocks when you obtain this card.': '📖 La entrada de la enciclopedia se desbloquea cuando obtienes esta carta.',
    '🗓 History': '🗓 Historial', 'First encountered': 'Primer encuentro', 'Not recorded': 'Sin registrar', 'Never': 'Nunca',
    'Mechanically discovered': 'Mecánicas descubiertas', 'Region history': 'Historia de la región', 'Faction history': 'Historia de la facción',
  };
  for (const [en, es] of Object.entries(cases)) assert.equal(I.t(en), es);
  // Every label, temperament, movement family and Type or Class description the Codex can show.
  const shown = [
    ...Object.values(L.FIELD_LABELS), ...Object.values(L.REGION_LABELS), ...Object.values(L.FACTION_LABELS), ...C.LOCOMOTION,
    ...Object.entries(C.TEMPERAMENTS).filter(([k]) => k !== 'Unknown').flatMap(([k, v]) => [k, v.blurb]),
    ...Object.values(C.TYPE_BLURB), ...Object.values(C.CLASS_BLURB),
  ];
  for (const s of shown) assert.notEqual(I.t(s), s, `not translated: ${s}`);
});

test('the encounter ledger keeps the first encounter time and names only cards new to the player', () => {
  const A = store.acct();
  const before = Date.now();
  const first = store.recordEncounters(['KF-201', 'KF-201', 'TK-drone', 'nope']);
  assert.deepEqual(first, ['KF-201'], 'once, and never a token or an unknown id');
  const at = A.discoveries['KF-201'];
  assert.ok(typeof at === 'number' && at >= before);
  assert.equal(A.discoveries['TK-drone'], undefined);
  assert.deepEqual(store.recordEncounters(['KF-201']), [], 'met again: not new');
  assert.equal(A.discoveries['KF-201'], at, 'the first time stays');
  // obtained without a recorded encounter: the first meeting is dated, but the card is not new
  A.discoveries['KF-202'] = true;
  assert.deepEqual(store.recordEncounters(['KF-202']), []);
  assert.equal(typeof A.discoveries['KF-202'], 'number');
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

test('Spanish: deck analysis labels, observations and their reasons are translated', async () => {
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  globalThis.__i18nMissing.clear();
  const D = await import('../shared/deckAnalysis.js');
  const { starterDeck } = await import('../shared/decks.js');
  const { allCards } = await import('../shared/cards/index.js');
  const texts = [];
  const keys = new Set();
  for (const c of allCards()) for (const w of D.wantsOf(c)) keys.add(w.key);
  for (const c of allCards()) for (const k of [...D.givesOf(c).public, ...D.givesOf(c).rules]) keys.add(k);
  // every key a rule can name has a label (a Card Type itself is only ever asked for through its label)
  for (const k of keys) if (!/^type:/.test(k) || D.WANT_LABELS[k]) texts.push(D.wantLabel(k));
  // observations from many decks, and from a deck short of territory
  const idents = allCards().filter((c) => c.type === 'Identity' && !c.token && c.stats.ap <= 3).slice(0, 18);
  const poor = Object.fromEntries(idents.map((c) => [c.id, 3]));
  poor[allCards().find((c) => c.type === 'Zone').id] = 3;
  poor[allCards().find((c) => c.type === 'Structure').id] = 3;
  poor[allCards().find((c) => c.name === 'Sling').id] = 3;
  const seen = new Set();
  // Every Identity has RP 2 or more (official rules 3.2), so "works best with RP ..." appears
  // when the deck's Identities are not yet discovered.
  const runs = [[poor], [poor, (id) => allCards().find((c) => c.id === id).type !== 'Identity'], ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [starterDeck(n)])];
  for (const [deck, known] of runs) {
    for (const o of D.observations(deck, known)) {
      seen.add(o.key.split(':')[0]);
      // an unsupported rule's title is a card and ability name, which stay in English
      if (!o.key.startsWith('unsupported:')) texts.push(o.text);
      texts.push(o.why);
    }
  }
  for (const k of ['establish', 'spare-zones', 'spare-structures', 'housing', 'best', 'unsupported', 'repair', 'mobility', 'singles']) assert.ok(seen.has(k), k);
  for (const s of texts) I.t(s);
  assert.ok(texts.length > 40);
  assert.deepEqual([...globalThis.__i18nMissing].filter((s) => !/^[A-Z][\w-]+$/.test(s)), []);
  assert.equal(I.t('Rewards Knot-Bot Identities'), 'Premia a las Identidades Knot-Bot');
  assert.equal(I.t('Works with your Structures, but none of the cards it works with is in this deck.'), 'Funciona con tus Estructuras, pero ninguna de las cartas con las que funciona está en este mazo.');
  assert.equal(I.t('No Identity attacks from range.'), 'Ninguna Identidad ataca a distancia.');
  assert.equal(I.t('Show all 35'), 'Mostrar las 35');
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

test('controllers and touch (16): settings defaults, and every controller label in Spanish', async () => {
  const c = store.settings().controls;
  assert.equal(c.padEnabled, true);
  assert.equal(c.padGlyphs, 'auto');
  assert.equal(c.padPrompts, true);
  assert.equal(c.padRepeat, 'normal');
  assert.deepEqual(c.padButtons, {});
  assert.equal(c.touchHold, 450);
  const src = readFileSync(new URL('../client/js/screens/settings.js', import.meta.url), 'utf8');
  for (const k of ['padEnabled', 'padGlyphs', 'padPrompts', 'padRepeat', 'padDeadzone', 'padCamera', 'touchHold']) assert.ok(src.includes(`k: '${k}'`), `Settings row for ${k}`);
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  globalThis.__i18nMissing.clear();
  const PC = await import('../client/js/padCore.js');
  const texts = PC.PAD_ACTIONS.map((a) => a.label);
  texts.push('Select', 'Back', 'Inspect', 'Tabs', 'Scroll', 'Main Menu', 'Settings', 'Play or pause', 'Pass', 'Finish activation', 'End turn', 'Battlefield',
    'Match menu', 'Choose', 'Move or attack', 'Place', 'Next choice', 'Next Identity', 'Cancel', 'Hand and controls', 'Zoom', 'Go to', 'Destinations',
    'That button cannot be assigned.', 'Controller buttons restored', 'D-pad ↑', 'D-pad / left stick', 'Right stick');
  for (const s of texts) I.t(s);
  assert.deepEqual([...globalThis.__i18nMissing], []);
  assert.equal(I.t('🎮 PlayStation controller connected'), '🎮 Mando PlayStation conectado');
  assert.equal(I.t('LB now does “Select or confirm”; “Inspect, or read the explanation of what is focused” moved to A.'),
    'LB ahora hace «Seleccionar o confirmar»; «Inspeccionar, o leer la explicación de lo que tiene el foco» pasa a A.');
  assert.equal(I.t('Nintendo button names'), 'Nombres de botones de Nintendo');
  localStorage.removeItem('atitt.i18n.collect');
  await I.setLanguage('en');
});

test('Spanish: Ruins, occupation, unclaiming and rebuild messages are translated (Phase 2.2)', async () => {
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  globalThis.__i18nMissing.clear();
  const { createMatch, Game } = await import('../shared/engine.js');
  const { findCard, cardsOfType } = await import('../shared/cards/index.js');
  const id = (n) => findCard(n).id;
  const filler = Array.from({ length: 60 }, (_, i) => cardsOfType('Action')[i % 20].id);
  const open0 = ['Soft Loam', 'Thatch Hut', 'Mistfox', 'Root Maze'].map(id), open1 = ['Soft Loam', 'Thatch Hut', 'Hollow Log', 'Catarabbit'].map(id);
  const G = new Game(createMatch({ seed: 7, format: '1v1', players: [{ name: 'Ana', deck: [...open0, ...filler].slice(0, 60) }, { name: 'Bea', deck: [...open1, ...filler].slice(0, 60) }], rules: { fixedSeats: true, firstSlot: 0, opening: { 0: open0, 1: open1 } } }));
  const hand = (p, n) => G.s.players[p].hand.find((i) => G.s.inst[i].cardId === id(n));
  const lane0 = G.topo.lanes.find((l) => l.side === G.s.players[0].side && l.index === 1).id, lane1 = G.topo.lanes.find((l) => l.side === G.s.players[1].side && l.index === 1).id;
  G.act(0, { t: 'zone', card: hand(0, 'Soft Loam'), lane: lane0 });
  G.act(0, { t: 'build', card: hand(0, 'Thatch Hut'), tile: G.buildTiles(0)[0] });
  const o = G.summonOptions(0)[0]; G.act(0, { t: 'summon', card: hand(0, 'Mistfox'), struct: o.struct, tile: o.tiles[0] });
  G.act(0, { t: 'endTurn' });
  G.act(1, { t: 'zone', card: hand(1, 'Soft Loam'), lane: lane1 });
  G.act(1, { t: 'build', card: hand(1, 'Thatch Hut'), tile: G.buildTiles(1)[0] });
  const o1 = G.summonOptions(1)[0]; G.act(1, { t: 'summon', card: hand(1, 'Catarabbit'), struct: o1.struct, tile: o1.tiles[o1.tiles.length - 1] });
  G.act(1, { t: 'endTurn' });
  const st = G.struct(G.s.lanes[lane1].struct), fox = G.unitsOf(0)[0];
  const msgs = [G.zoneCheck(0, lane1).msg];
  st.lastHitP = 0; G.destroyStruct(st);
  msgs.push(G.zoneCheck(0, lane1).msg);
  const near = G.topo.laneTiles(lane1).find((t) => Math.max(Math.abs(t.x - st.x), Math.abs(t.y - st.y)) === 1 && !G.occupied(t.x, t.y));
  fox.x = near.x; fox.y = near.y; G.dirty(); G.checkpoint();
  G.act(0, { t: 'endTurn' });
  msgs.push(G.buildCheck(1, { x: st.x, y: st.y }).msg, G.whyNot(1, hand(1, 'Hollow Log')));
  G.act(1, { t: 'endTurn' });
  assert.equal(G.s.lanes[lane1].zone, null, 'unclaimed');
  msgs.push(G.zoneCheck(1, lane1).msg);
  assert.ok(G.act(0, { t: 'zone', card: hand(0, 'Root Maze'), lane: lane1 }).ok, 'claimed with a Zone card');
  msgs.push(G.buildCheck(0, { x: st.x, y: st.y }).msg);
  const texts = [...G.s.log.filter((l) => /Ruins|unclaimed|claims/.test(l.text)).map((l) => l.text), ...msgs.filter(Boolean)];
  assert.ok(texts.length >= 6, texts.join(' | '));
  for (const s of texts) I.t(s);
  for (const s of ['Ruins occupied', 'Your Ruins are occupied', '🚩 Unclaimed at your next turn', '⚠ Lost at their next turn', 'Ruins & capture', '🏚️ Ruins on the site since turn 4. They give no Housing, are not a Structure and cannot be attacked.', '⚔ Contested since turn 3: Ana occupies the Ruins.']) I.t(s);
  assert.deepEqual([...globalThis.__i18nMissing], []);
  assert.match(I.t(G.s.log.find((l) => /held the Ruins/.test(l.text)).text), /mantuvo las Ruinas/);
  for (const k of ['Main', 'Main Phase: in any order, claim Lanes with Zone cards, build one Structure, summon Identities into Lanes with free Housing, equip, move and attack (2 MP each), use abilities and play cards.',
    'Draw Phase: your hand refills to seven cards. Ruins you held through the defender’s turn leave that Lane unclaimed first.',
    'Claim Lanes, build (one Structure a turn), summon, equip, move, attack, use abilities and play cards, in any order.', 'Draw to your hand size; MP refreshes.', 'End effects and hand management.',
    'Several rivals occupy the Ruins: nothing expires and nobody rebuilds until only one attacker is left, who then starts a fresh attempt.',
    'The Ruins are clear: rebuild on the site in your Main Phase. If you leave them, an enemy Identity on or beside them starts an occupation.',
    'Summon here: The Main Phase has passed this turn.']) I.t(k);
  assert.deepEqual([...globalThis.__i18nMissing], []);
  localStorage.removeItem('atitt.i18n.collect');
  await I.setLanguage('en');
});

test('Spanish: the pack opening’s reveal and Collect lines (8.2.1)', async () => {
  localStorage.setItem('atitt.i18n.collect', '1');
  await I.setLanguage('es');
  globalThis.__i18nMissing.clear();
  for (const s of ['Skip', 'Reveal all', 'Click a card, or press Space, to turn over the next one.', '10 cards new to your collection · select a card to inspect it',
    '1 card new to your collection · select a card to inspect it', 'Select a card to inspect it', 'Open another (2 left)', '📊 Odds & contents', '🧺 Manage Collection', 'Done']) {
    assert.notEqual(I.t(s), s, s);
  }
  assert.equal(I.t('10 cards new to your collection · select a card to inspect it'), '10 cartas nuevas para tu colección · selecciona una carta para inspeccionarla');
  assert.deepEqual([...globalThis.__i18nMissing], []);
  await I.setLanguage('en');
});

test('a pack being revealed holds its notices until the cards are turned over (8.2.2)', async () => {
  const N = await import('../client/js/notify.js');
  const before = N.history().length;
  N.holdForReveal(true);
  assert.equal(N.notify('codex', '📖 3 new Codex entries discovered.'), false, 'held, not shown');
  assert.equal(N.history().length, before, 'not recorded while held');
  assert.equal(N.notify('awards', '🏅 Award earned: The Collector I'), false);
  // Releasing shows them as ordinary toasts, which needs a page: the browser walk covers it.
});
