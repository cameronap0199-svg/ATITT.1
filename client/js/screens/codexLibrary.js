// Codex world destinations (GDD 9.16, 9.17, 9.20, 9.23, M.12): Bestiary, Appearances and
// Records, and the reader they share. Artwork-led pages with few containers: a large focal
// illustration, a serif title, quiet metadata and gold action links (E.17, E.69–E.72).
//
//   Bestiary entries stay individually bought with Condensed Context (9.23); owning a card
//   never buys its entry, and an entry never unlocks mechanics.
//   Appearances and Records come from the published works the Radio also narrates: one
//   entitlement covers the text and its narration. Locked works show no synopsis spoilers.
//   The reader keeps its own position and bookmarks (codexReading), resumes where it was
//   left, and can narrate from any paragraph through the persistent Radio player with
//   read-along highlighting. Reading or listening never grants discovery, cards or XP.
import { el, fmt, toast } from '../ui.js';
import { inscribe } from '../motion.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as C from '../../../shared/constants.js';
import * as KN from '../../../shared/knowledge.js';
import * as LB from '../../../shared/library.js';
import { allCards, getCard } from '../../../shared/cards/index.js';
import { cardEntry, regionOf, REGION_INFO } from '../../../shared/lore.js';
import { cardArt } from '../art.js';
import { knowledgeDialog } from '../knowledgeUi.js';
import * as radio from '../radio/engine.js';
import { CURRENCY } from '../../../shared/wallet.js';

const CTX = CURRENCY.context;

// ---------------------------------------------------------------------------
// Bestiary
// ---------------------------------------------------------------------------
// Unlocks: an entry that opens while you watch is inscribed (Bestiary) or opens like a page
// (Appearances and Records). Returns the node when open, or null.
const OPENED = new Map();
function unlockFx(key, open, kind, node) {
  const was = OPENED.get(key);
  OPENED.set(key, open);
  if (!open) return null;
  if (was === false) requestAnimationFrame(() => { if (node.isConnected) inscribe(node, kind); });
  return node;
}

export function bestiary(ctx) {
  const { state } = ctx;
  if (state.beast) return bestiaryEntry(ctx, state.beast);
  const A = store.acct();
  const f = state.bf = state.bf || { show: 'all', q: '', faction: null };
  let list = KN.bestiaryCards();
  const owned = (c) => KN.ownsEntry(A, c.id);
  const n = list.filter(owned).length;
  if (f.show === 'unlocked') list = list.filter(owned);
  if (f.show === 'locked') list = list.filter((c) => !owned(c));
  if (f.faction) list = list.filter((c) => c.faction === f.faction);
  const q = f.q.trim().toLowerCase();
  if (q) list = list.filter((c) => c.name.toLowerCase().includes(q));
  const factions = [...new Set(KN.bestiaryCards().map((c) => c.faction).filter(Boolean))];
  const head = el('div.cx-head',
    el('div', el('div.atlas-kicker', C.SET.region || 'Knotwood Forest'), el('h2.atlas-title', 'Bestiary'),
      el('p.small.muted', `${n} of ${KN.bestiaryCards().length} entries unlocked. Entries are bought one at a time with ${CTX.name}, whether or not you own the card.`)),
    el('div.cx-filters',
      el('div.cx-texttabs', { role: 'tablist', 'aria-label': 'Show' }, [['all', 'All'], ['unlocked', 'Unlocked'], ['locked', 'Locked']].map(([id, label]) =>
        el('button.cx-tt', { role: 'tab', 'aria-selected': String(f.show === id), 'data-bshow': id, onclick: () => { f.show = id; ctx.refresh(); } }, label))),
      el('select.field', { 'aria-label': 'Faction', onchange: (e) => { f.faction = e.target.value || null; ctx.refresh(); } },
        el('option', { value: '' }, 'All factions'), factions.map((x) => el('option', { value: x, selected: f.faction === x }, x))),
      el('input.field', { type: 'search', placeholder: 'Search inhabitants', value: f.q, 'aria-label': 'Search inhabitants', oninput: (e) => { f.q = e.target.value; clearTimeout(f.t); f.t = setTimeout(() => ctx.refresh(), 220); } })));
  const grid = el('div.cx-beasts', { 'data-scroll-keep': '' }, list.map((c) => {
    const open = owned(c);
    return el('button.cx-beast' + (open ? '' : '.locked'), { 'data-beast': c.id, 'aria-label': `${c.name}${open ? '' : ', locked'}`, onclick: () => { state.beast = c.id; ctx.refresh(); } },
      el('span.cx-beast-art', { html: cardArt(c, null) }),
      el('span.cx-beast-name', c.name),
      el('span.tiny.muted', open ? (c.faction || c.cls) : 'Locked'));
  }));
  return el('div.cx-page', head, list.length ? grid : el('p.muted', 'No inhabitants match.'));
}

function bestiaryEntry(ctx, id) {
  const { state } = ctx;
  const c = getCard(id);
  const A = store.acct();
  const list = KN.bestiaryCards();
  const i = list.findIndex((x) => x.id === id);
  const go = (d) => { state.beast = list[(i + d + list.length) % list.length].id; ctx.refresh(); };
  const open = KN.ownsEntry(A, id);
  const E = cardEntry(c);
  const disc = store.discoveryState(id);
  const right = el('div.cx-entry-text',
    el('div.atlas-kicker', regionOf(c) || C.SET.region),
    el('h2.atlas-title', c.name),
    el('div.small.muted', [c.faction, c.cls].filter(Boolean).join(' · ')),
    unlockFx('b:' + id, open, 'inscription', el('div.cx-notes', { 'data-bestiary-open': id },
        E.recorded.length ? E.recorded.map((r) => el('p', el('span.cx-label', r.label), ' ', String(r.value))) : el('p.muted', 'Nothing has been written about this inhabitant yet.'),
        E.missing.length ? el('p.tiny.muted', 'Not yet recorded: ', E.missing.join(' · ')) : null,
        c.flavor ? el('p.flavor', '“' + c.flavor + '”') : null))
      || el('div.cx-locked', { 'data-bestiary-locked': id }, el('b', 'Locked'), el('span.muted', ` · ${KN.ENTRY_PRICE.context} ${CTX.name}`),
        el('p.small.muted', 'Field notes, habitat, anatomy and behaviour. Unlocking the entry never grants the card, its rules or XP.')),
    LB.worksAbout(id).length ? el('div.cx-rel', el('span.small.muted', 'Appears in '), LB.worksAbout(id).map((w) =>
      el('button.atlas-link', { 'data-work': w.id, onclick: () => { state.tab = w.kind === 'record' ? 'records' : 'appearances'; state.beast = null; state.work = w.id; ctx.refresh(); } }, w.title))) : null,
    el('div.cx-entry-nav',
      el('button.atlas-link', { 'data-act': 'beast-prev', onclick: () => go(-1) }, 'Previous'),
      el('button.atlas-link', { 'data-act': 'beast-next', onclick: () => go(1) }, 'Next'),
      el('span.grow'),
      disc !== 'undiscovered' ? el('button.atlas-link', { 'data-act': 'beast-card', onclick: () => { state.tab = 'cards'; state.entry = id; state.beast = null; ctx.refresh(); } }, 'Card entry') : null,
      open ? null : el('button.atlas-go', { 'data-buy-entry': id, onclick: async () => { if (await knowledgeDialog({ card: id })) ctx.refresh(); } }, 'Unlock Entry')));
  const page = el('div.cx-entry', { 'data-beast-entry': id, tabindex: -1,
    onkeydown: (e) => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); } },
  el('div.cx-entry-art', { html: cardArt(c, null) }), right);
  return el('div.cx-page', el('button.atlas-back', { 'data-act': 'beast-back', onclick: () => { state.beast = null; ctx.refresh(); } }, 'Bestiary'), page,
    el('div.atlas-foot', `${i + 1} of ${list.length}`));
}

// ---------------------------------------------------------------------------
// Appearances (featured media) and Records (writings)
// ---------------------------------------------------------------------------
const cover = (w, big = false) => el('span.cx-cover' + (big ? '.big' : ''), { style: { background: w.cover.css }, 'aria-hidden': 'true' }, el('span.cx-cover-icon', w.cover.icon));
function continueRow(ctx, kind) {
  const A = store.acct();
  const R = LB.ensureReading(A);
  const going = LB.works().filter((w) => w.kind === kind && LB.readState(A, w) === 'reading').sort((a, b) => (R.pos[b.id].at || 0) - (R.pos[a.id].at || 0));
  if (!going.length) return null;
  return el('div.cx-continue', el('h3.atlas-sub', 'Continue reading'), going.slice(0, 3).map((w) => {
    const p = R.pos[w.id];
    return el('button.cx-cont', { 'data-continue': w.id, onclick: () => openReader(ctx, w.id) }, cover(w),
      el('span', el('b', w.title), el('span.tiny.muted', `Chapter ${p.ch + 1} · ${Math.round(LB.progressOf(A, w) * 100)}%`), el('span.cx-prog', el('i', { style: { width: Math.round(LB.progressOf(A, w) * 100) + '%' } }))));
  }));
}
export function appearances(ctx) {
  const { state } = ctx;
  if (state.read) return reader(ctx);
  if (state.work) return publication(ctx, state.work);
  const A = store.acct();
  const all = LB.appearances();
  const f = state.af = state.af || { media: null };
  const list = all.filter((w) => !f.media || w.media === f.media || w.category === f.media);
  const avail = list.filter((w) => LB.access(A, w) === 'open'), locked = list.filter((w) => LB.access(A, w) === 'locked');
  const cats = [...new Set(all.map((w) => w.category))];
  const tile = (w) => el('button.cx-work' + (LB.access(A, w) === 'locked' ? '.locked' : ''), { 'data-work': w.id, onclick: () => { state.work = w.id; ctx.refresh(); } },
    cover(w), el('b', w.title), el('span.tiny.muted', `${w.media} · ${w.category}`));
  return el('div.cx-page',
    el('div.cx-head', el('div', el('div.atlas-kicker', 'Featured media'), el('h2.atlas-title', 'Appearances'),
      el('p.small.muted', 'Official stories, books and other media from the world. One work can feature many inhabitants; no card needs a story of its own.')),
    el('div.cx-texttabs', { role: 'tablist', 'aria-label': 'Category' }, [[null, 'All'], ...cats.map((x) => [x, x])].map(([id, label]) =>
      el('button.cx-tt', { role: 'tab', 'aria-selected': String(f.media === id), onclick: () => { f.media = id; ctx.refresh(); } }, label)))),
    continueRow(ctx, 'appearance'),
    el('h3.atlas-sub', 'Available'), avail.length ? el('div.cx-works', avail.map(tile)) : el('p.small.muted', 'Nothing available here yet.'),
    locked.length ? [el('h3.atlas-sub', 'Locked'), el('div.cx-works', locked.map(tile))] : null);
}
export function recordsPage(ctx) {
  const { state } = ctx;
  if (state.read) return reader(ctx);
  if (state.work) return publication(ctx, state.work);
  const A = store.acct();
  const f = state.rf = state.rf || { show: 'all', sel: [] };
  let list = LB.records();
  if (f.show === 'unread') list = list.filter((w) => LB.readState(A, w) === 'unread' || LB.readState(A, w) === 'reading');
  if (f.show === 'locked') list = list.filter((w) => LB.readState(A, w) === 'locked');
  const groups = new Map();
  for (const w of list) (groups.get(w.region || 'Elsewhere') || groups.set(w.region || 'Elsewhere', []).get(w.region || 'Elsewhere')).push(w);
  const STATE = { locked: 'Locked', unread: 'Unread', reading: 'In progress', read: 'Read' };
  const sel = new Set(f.sel.filter((id) => LB.access(A, LB.work(id)) === 'open'));
  const row = (w) => {
    const s = LB.readState(A, w);
    return el('div.cx-rec' + (s === 'locked' ? '.locked' : ''), { 'data-record': w.id },
      el('input', { type: 'checkbox', checked: sel.has(w.id), disabled: s === 'locked', 'aria-label': `Select ${w.title}`, onchange: (e) => { if (e.target.checked) sel.add(w.id); else sel.delete(w.id); f.sel = [...sel]; ctx.refresh(); } }),
      el('button.cx-rec-main', { onclick: () => { state.work = w.id; ctx.refresh(); } },
        el('span.cx-rec-icon', w.cover.icon),
        el('span.grow', el('b', w.title), el('span.tiny.muted', [w.author, w.category, w.standing].filter(Boolean).join(' · ')))),
      el('span.cx-state.st-' + s, s === 'reading' ? `${Math.round(LB.progressOf(A, w) * 100)}%` : STATE[s]));
  };
  return el('div.cx-page',
    el('div.cx-head', el('div', el('div.atlas-kicker', 'Writings'), el('h2.atlas-title', 'Records'),
      el('p.small.muted', 'Journals, verse, recordings and accounts from the world. Each is in-universe testimony, not verified fact, and every Record can be read or listened to.')),
    el('div.cx-texttabs', { role: 'tablist', 'aria-label': 'Show' }, [['all', 'All'], ['unread', 'Unread'], ['locked', 'Locked']].map(([id, label]) =>
      el('button.cx-tt', { role: 'tab', 'aria-selected': String(f.show === id), 'data-rshow': id, onclick: () => { f.show = id; ctx.refresh(); } }, label)))),
    continueRow(ctx, 'record'),
    list.length ? [...groups].map(([region, ws]) => el('section.cx-group', el('h3.atlas-sub', region), ws.map(row))) : el('p.small.muted', f.show === 'locked' ? 'No locked Records.' : 'Nothing here.'),
    el('div.cx-actions', el('span.small.muted', sel.size ? `${sel.size} selected` : 'Select Records to read them in order.'), el('span.grow'),
      el('button.atlas-go', { 'data-act': 'read-selected', disabled: !sel.size, onclick: () => { const q = LB.records().filter((w) => sel.has(w.id)).map((w) => w.id); openReader(ctx, q[0], q); } }, 'Read selected')));
}

function publication(ctx, id) {
  const { state } = ctx;
  const w = LB.work(id);
  if (!w) { state.work = null; return el('p.muted', 'That work is not available.'); }
  const A = store.acct();
  const acc = LB.access(A, w);
  const s = LB.readState(A, w);
  const pos = LB.positionOf(A, w.id);
  const subjects = LB.subjectsOf(w).filter((cid) => store.discoveryState(cid) !== 'undiscovered');
  const back = w.kind === 'record' ? 'Records' : 'Appearances';
  const body = el('div.cx-pub', { 'data-publication': w.id },
    el('div.cx-pub-cover', cover(w, true)),
    el('div.cx-pub-text',
      el('div.atlas-kicker', `${w.media} · ${w.category}`),
      el('h2.atlas-title', w.title),
      el('div.small.muted', [w.author ? `by ${w.author}` : null, w.narrator ? `narrated by ${w.narrator}` : null, w.region].filter(Boolean).join(' · ')),
      w.standing ? el('p.tiny.cx-standing', w.standing, ': an account from inside the world, which may be partial or mistaken.') : null,
      acc === 'open' ? el('p', w.desc) : el('p.muted', 'The synopsis opens with the work.'),
      w.spoilers && acc === 'open' ? el('p.tiny.warn-text', 'Contains spoilers.') : null,
      unlockFx('w:' + w.id, acc === 'open', 'page', el('div.cx-chapters', el('h3.atlas-sub', 'Chapters'), w.chapters.map((ch, i) => el('button.cx-chap' + (pos && pos.ch === i ? '.here' : ''), { 'data-chapter': i, onclick: () => openReader(ctx, w.id, null, i) },
          el('span.muted', String(i + 1).padStart(2, '0')), ' ', ch.title))))
        || el('div.cx-locked', el('b', 'Locked'), el('span.muted', ' · ', LB.sourceText(w)), el('p.small.muted', 'Text and narration open together under one entitlement.')),
      subjects.length ? el('div.cx-rel', el('span.small.muted', 'Featuring '), subjects.map((cid) => el('button.atlas-link', { onclick: () => { state.tab = 'cards'; state.entry = cid; state.work = null; ctx.refresh(); } }, getCard(cid).name))) : null,
      el('div.cx-entry-nav',
        acc === 'open' ? el('button.atlas-go', { 'data-act': 'read', onclick: () => openReader(ctx, w.id) }, s === 'reading' ? 'Continue reading' : s === 'read' ? 'Read again' : 'Read') : null,
        acc === 'open' ? el('button.atlas-link', { 'data-act': 'listen', onclick: () => { radio.playBook(w.id, pos ? pos.ch : 0, pos ? pos.para : 0); toast(`Narrating ${w.title}.`); } }, 'Listen') : null,
        el('button.atlas-link', { onclick: () => router.go('radio', { open: w.id }) }, 'Open in Radio'))));
  return el('div.cx-page', el('button.atlas-back', { 'data-act': 'work-back', onclick: () => { state.work = null; ctx.refresh(); } }, back), body);
}

// ---------------------------------------------------------------------------
// Reader (E.72): page or continuous, text size, bookmarks, resume, narration.
// ---------------------------------------------------------------------------
export function openReader(ctx, id, queue = null, chapter = null) {
  const w = LB.work(id);
  if (!w || LB.access(store.acct(), w) !== 'open') { toast('That work is locked.', 'warn'); return; }
  const p = LB.positionOf(store.acct(), id);
  const ch = chapter != null ? chapter : p ? p.ch : 0;
  const para = chapter != null && (!p || p.ch !== chapter) ? 0 : p ? p.para : 0;
  ctx.state.tab = w.kind === 'record' ? 'records' : 'appearances';
  ctx.state.work = id;
  ctx.state.read = { id, ch, para, queue: queue || null };
  ctx.refresh();
}
const PER_PAGE = { 0.85: 4, 1: 3, 1.2: 2, 1.45: 2, 1.7: 1 };
const SIZES = [0.85, 1, 1.2, 1.45, 1.7];
function reader(ctx) {
  const { state } = ctx;
  const R = state.read;
  const w = LB.work(R.id);
  const A = store.acct();
  const prefs = LB.ensureReading(A).prefs;
  const chapter = w.chapters[R.ch];
  const paras = LB.paragraphs(chapter.text);
  R.para = Math.max(0, Math.min(paras.length - 1, R.para));
  const per = PER_PAGE[prefs.size] || 3;
  const page = Math.floor(R.para / per), pages = Math.ceil(paras.length / per);
  const marks = (LB.ensureReading(A).marks[w.id] || []);
  const save = () => store.mutate((a) => LB.setPosition(a, w, R.ch, R.para));
  const move = (d) => {
    if (prefs.mode === 'page') {
      const np = page + d;
      if (np >= 0 && np < pages) R.para = np * per;
      else if (np >= pages && R.ch + 1 < w.chapters.length) { R.ch++; R.para = 0; }
      else if (np < 0 && R.ch > 0) { R.ch--; R.para = Math.max(0, LB.paragraphs(w.chapters[R.ch].text).length - 1); R.para -= R.para % (PER_PAGE[prefs.size] || 3); }
      else if (np >= pages) { R.para = paras.length - 1; save(); return finished(); }
    } else if (d > 0 && R.ch + 1 < w.chapters.length) { R.ch++; R.para = 0; } else if (d < 0 && R.ch > 0) { R.ch--; R.para = 0; }
    save(); ctx.refresh();
  };
  const finished = () => {
    const q = R.queue ? R.queue.slice(R.queue.indexOf(w.id) + 1) : [];
    if (q.length) { toast(`Finished ${w.title}. Next: ${LB.work(q[0]).title}.`, 'good'); openReader(ctx, q[0], R.queue); }
    else { toast(`Finished ${w.title}.`, 'good'); ctx.refresh(); }
  };
  const setPref = (k, v) => { store.mutate((a) => { LB.ensureReading(a).prefs[k] = v; }); ctx.refresh(); };
  const narrating = () => { const s = radio.state(); return s.kind === 'book' && s.id === w.id && s.chapter === R.ch; };
  const shown = prefs.mode === 'page' ? paras.map((t, i) => [t, i]).slice(page * per, page * per + per) : paras.map((t, i) => [t, i]);
  const text = el('div.cx-read-text', { style: { fontSize: prefs.size + 'em' }, 'data-scroll-keep': '' },
    el('h3.cx-read-ch', chapter.title),
    shown.map(([t, i]) => el('p.cx-para' + (marks.some((m) => m.ch === R.ch && m.para === i) ? '.marked' : ''), { 'data-para': i },
      t.split(/\s+/).filter(Boolean).map((wd, k) => [k ? ' ' : '', el('span', { 'data-w': k }, wd)]),
      el('button.cx-para-play', { 'aria-label': 'Listen from here', 'data-tip': 'Listen from here', onclick: () => { R.para = i; save(); radio.playBook(w.id, R.ch, i); ctx.refresh(); } }, '▸'))));
  const marked = marks.some((m) => m.ch === R.ch && m.para === R.para);
  const s = radio.state();
  const bar = el('div.cx-read-bar',
    el('select.field', { 'aria-label': 'Chapter', 'data-act': 'chapter', onchange: (e) => { R.ch = +e.target.value; R.para = 0; save(); ctx.refresh(); } },
      w.chapters.map((c, i) => el('option', { value: i, selected: i === R.ch }, `${i + 1}. ${c.title}`))),
    el('div.cx-texttabs', [['page', 'Page'], ['scroll', 'Continuous']].map(([id, label]) =>
      el('button.cx-tt', { 'aria-pressed': String(prefs.mode === id), 'data-mode': id, onclick: () => setPref('mode', id) }, label))),
    el('button.atlas-link', { 'aria-label': 'Smaller text', disabled: prefs.size <= SIZES[0], onclick: () => setPref('size', SIZES[Math.max(0, SIZES.indexOf(prefs.size) - 1)]) }, 'A−'),
    el('button.atlas-link', { 'aria-label': 'Larger text', disabled: prefs.size >= SIZES[SIZES.length - 1], onclick: () => setPref('size', SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(prefs.size) + 1)]) }, 'A+'),
    el('button.atlas-link', { 'data-act': 'bookmark', 'aria-pressed': String(marked), onclick: () => { const on = store.mutate((a) => LB.toggleMark(a, w, R.ch, R.para)); toast(on ? 'Bookmarked.' : 'Bookmark removed.'); ctx.refresh(); } }, marked ? 'Bookmarked' : 'Bookmark'),
    marks.length ? el('select.field', { 'aria-label': 'Bookmarks', onchange: (e) => { if (!e.target.value) return; const [c, p] = e.target.value.split(':').map(Number); R.ch = c; R.para = p; save(); ctx.refresh(); } },
      el('option', { value: '' }, `Bookmarks (${marks.length})`), marks.map((m) => el('option', { value: `${m.ch}:${m.para}` }, `Chapter ${m.ch + 1}, paragraph ${m.para + 1}`))) : null,
    el('span.grow'),
    el('button.atlas-go', { 'data-act': 'narrate', onclick: () => { if (narrating() && s.playing) radio.pause(); else if (narrating()) radio.resume(); else radio.playBook(w.id, R.ch, R.para); ctx.refresh(); } },
      narrating() && s.playing ? 'Pause narration' : narrating() ? 'Resume narration' : 'Listen'));
  const node = el('div.cx-reader', { 'data-reader': w.id, tabindex: 0,
    onkeydown: (e) => { if (e.target.closest('select')) return; if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); move(-1); } } },
  el('div.cx-read-head', el('button.atlas-back', { 'data-act': 'reader-back', onclick: () => { save(); state.read = null; ctx.refresh(); } }, w.title),
    el('span.small.muted', [w.author, w.standing].filter(Boolean).join(' · ')), el('span.grow'),
    R.queue && R.queue.length > 1 ? el('span.small.muted', `${R.queue.indexOf(w.id) + 1} of ${R.queue.length} selected`) : null),
  bar,
  el('div.cx-read-body',
    el('button.cx-edge.prev', { 'aria-label': prefs.mode === 'page' ? 'Previous page' : 'Previous chapter', disabled: R.ch === 0 && (prefs.mode !== 'page' || page === 0), onclick: () => move(-1) }, '‹'),
    text,
    el('button.cx-edge.next', { 'aria-label': prefs.mode === 'page' ? 'Next page' : 'Next chapter', onclick: () => move(1) }, '›')),
  el('div.atlas-foot', prefs.mode === 'page' ? `Chapter ${R.ch + 1} of ${w.chapters.length} · page ${page + 1} of ${pages}` : `Chapter ${R.ch + 1} of ${w.chapters.length}`));
  // Continuous mode remembers the first paragraph in view.
  if (prefs.mode === 'scroll') {
    let t = 0;
    text.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => {
      const top = text.getBoundingClientRect().top;
      const first = [...text.querySelectorAll('.cx-para')].find((p) => p.getBoundingClientRect().bottom > top + 8);
      if (first) { R.para = +first.dataset.para; save(); }
    }, 300); });
    requestAnimationFrame(() => { const p = text.querySelector(`[data-para="${R.para}"]`); if (p && R.para) text.scrollTop = p.offsetTop - text.offsetTop - 12; });
  }
  // Read-along: the paragraph and word being narrated are highlighted; page mode follows.
  let last = '';
  const tick = () => {
    if (!node.isConnected) { if (node.dataset.live) { clearInterval(iv); off(); } return; }
    node.dataset.live = '1';
    const sp = narrating() ? radio.speakingUnit() : null;
    const key = sp ? `${sp.unit}:${sp.word}` : '';
    if (key === last) return;
    last = key;
    for (const x of node.querySelectorAll('.speaking, .word-now')) x.classList.remove('speaking', 'word-now');
    if (!sp) return;
    if (prefs.mode === 'page' && Math.floor(sp.unit / per) !== page && radio.state().playing) { R.para = sp.unit; save(); ctx.refresh(); return; }
    const p = node.querySelector(`[data-para="${sp.unit}"]`);
    if (!p) return;
    p.classList.add('speaking');
    const wd = p.querySelector(`[data-w="${sp.word}"]`);
    if (wd) wd.classList.add('word-now');
    if (prefs.mode === 'scroll') { const r = p.getBoundingClientRect(), T = text.getBoundingClientRect(); if (r.top < T.top || r.bottom > T.bottom) p.scrollIntoView({ block: 'center', behavior: store.settings().accessibility.motion === 'standard' ? 'smooth' : 'auto' }); }
  };
  const iv = setInterval(tick, 200);
  const off = radio.onChange(() => tick());
  if (!LB.positionOf(A, w.id)) save();
  requestAnimationFrame(() => node.focus({ preventScroll: true }));
  return node;
}

// Unfinished works for the Codex landing.
export function unfinished() {
  const A = store.acct();
  const R = LB.ensureReading(A);
  return LB.works().filter((w) => LB.readState(A, w) === 'reading').sort((a, b) => (R.pos[b.id].at || 0) - (R.pos[a.id].at || 0));
}
export { REGION_INFO };
