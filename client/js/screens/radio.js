// Radio (GDD 10): a personal media library with three destinations (Audiobooks, Music,
// Dev Team Podcast), a discovery landing page and an expanded Now Playing view. One
// playback session persists across every screen and match (radio/engine.js); this screen
// only browses and controls it. Listening never affects gameplay.
import { el, fmt, fmtDuration, tabs, debounce, toast, modal, promptBox, confirmBox, timeAgo } from '../ui.js';
import * as store from '../store.js';
import * as router from '../router.js';
import * as radio from '../radio/engine.js';
import * as PG from '../../../shared/progression.js';
import { TRACKS, ALBUMS, AUDIOBOOKS, PODCAST, PODCAST_HOSTS, mediaById, trackDuration, spokenDuration } from '../../../shared/radio.js';
import { allCards } from '../../../shared/cards/index.js';
import { inspectCard } from '../cardView.js';
import { sfx } from '../sfx.js';

const TABS = [
  { id: 'home', label: 'Radio', icon: '📻' },
  { id: 'books', label: 'Audiobooks', icon: '📚' },
  { id: 'music', label: 'Music', icon: '🎵' },
  { id: 'podcast', label: 'Dev Team Podcast', icon: '🎙️' },
];
const BOOK_CATS = ['Main narrative', 'Character story', 'Anthology', 'Poetry collection', 'In-universe recording'];
const SINGLE_COVER = { icon: '🎵', css: 'linear-gradient(135deg,#2a2040,#6b4fa8)' };
// Official playlists are rules over the catalogue, so a track can sit in several
// collections without being duplicated (10.3).
const OFFICIAL = [
  { id: 'pl-forest-folk', name: 'Forest Folk', icon: '🪕', desc: 'Fiddles, flutes, reels and waltzes.', test: (t) => ['Folk', 'Reel', 'Waltz', 'Ballad'].includes(t.genre) },
  { id: 'pl-void-drums', name: 'Drums of the Void', icon: '🥁', desc: 'For long matches and close finishes.', test: (t) => t.genre === 'Battle' || ['Tense', 'Fierce', 'Epic', 'Resolute'].includes(t.mood) },
  { id: 'pl-quiet-hours', name: 'Quiet Hours', icon: '🌙', desc: 'Lullabies and slow ambient pieces.', test: (t) => ['Lullaby', 'Ambient'].includes(t.genre) && t.bpm <= 76 && !['Ominous', 'Uneasy', 'Eerie', 'Creeping'].includes(t.mood) },
  { id: 'pl-clockwork', name: 'Clockwork Hearts', icon: '⚙️', desc: 'The sound of the Knot-Bot workshops.', test: (t) => t.genre === 'Clockwork' || t.faction === 'Knot-Bot' },
  { id: 'pl-haunts', name: 'Haunts of the Mire', icon: '👻', desc: 'Lanterns, bogs and things that walk at dusk.', test: (t) => ['Haunting', 'Eerie', 'Creeping', 'Ominous', 'Uneasy', 'Mysterious', 'Melancholy'].includes(t.mood) },
];
const officialTracks = (pl) => TRACKS.filter(pl.test).map((t) => t.id);

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const A = () => store.acct();
const own = (id) => radio.owned(id);
const isFav = (id) => A().radio.favorites.includes(id);
function toggleFav(id) {
  const on = !isFav(id);
  store.mutate((a) => { const f = a.radio.favorites; const i = f.indexOf(id); if (i >= 0) f.splice(i, 1); else f.unshift(id); }, 'radio');
  sfx('toggle');
  toast(on ? '♥ Added to Favorites' : 'Removed from Favorites');
}
function kindOf(m) { if (!m) return null; if (m.kind === 'track') return 'track'; if (m.tracks) return 'album'; if (m.lines) return 'episode'; if (m.chapters) return 'book'; return null; }
function coverOf(m) { if (kindOf(m) === 'track') { const al = m.album && ALBUMS.find((a) => a.id === m.album); return al ? al.cover : SINGLE_COVER; } return m.cover || SINGLE_COVER; }
const paras = (text) => text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
const bookSec = (b) => b.chapters.reduce((n, c) => n + spokenDuration(c.text), 0);
const epSec = (ep) => ep.lines.reduce((n, l) => n + spokenDuration(l[1]), 0);
const albumSec = (al) => al.tracks.reduce((n, id) => n + trackDuration(mediaById(id)), 0);
const price = (p) => Object.entries(p || {}).map(([k, v]) => `${PG.CURRENCY[k].icon} ${fmt(v)}`).join(' + ');
function sourceOf(m) { if (kindOf(m) === 'track' && m.album) return (ALBUMS.find((a) => a.id === m.album) || {}).source || { type: 'default' }; return m.source || { type: 'default' }; }
function availability(m) {
  if (kindOf(m) === 'episode') return { text: 'Free', cls: 'good' };
  const s = sourceOf(m);
  if (own(m.id)) return { text: s.type === 'default' ? 'Free' : 'In your library', cls: 'good' };
  if (s.type === 'level') return { text: `Unlocks at level ${s.level}`, cls: '' };
  if (s.type === 'quest') return { text: 'Quest reward', cls: 'tear' };
  if (s.type === 'shop') return { text: `Shop · ${price(s.price)}`, cls: 'gold', shop: true };
  return { text: 'Free', cls: 'good' };
}
function bookProg(b) {
  const p = A().radio.progress[b.id];
  if (!p) return null;
  if (p.done) return { frac: 1, done: true, label: 'Finished' };
  const ch = Math.min(p.chapter || 0, b.chapters.length - 1);
  const n = paras(b.chapters[ch].text).length;
  return { frac: (ch + (p.unit || 0) / Math.max(1, n)) / b.chapters.length, label: `Chapter ${ch + 1} of ${b.chapters.length}` };
}
function epProg(ep) {
  if (A().radio.listened.includes(ep.id)) return { frac: 1, done: true, label: 'Listened' };
  const p = A().radio.progress[ep.id];
  if (!p || !p.unit) return null;
  return { frac: p.unit / ep.lines.length, label: `${Math.round((p.unit / ep.lines.length) * 100)}% played` };
}
const progBar = (p) => (p ? el('div.bar.tear', { title: p.label }, el('i', { style: { width: Math.round(p.frac * 100) + '%' } })) : null);
const isCurrent = (id) => { const s = radio.state(); return s.kind && (s.id === id || (s.kind === 'track' && (mediaById(s.id) || {}).album === id)); };
function liveKey() { const s = radio.state(); return [s.kind, s.id, s.chapter, s.playing, s.preview, s.queue.length, s.shuffle, s.repeat, s.speed, !!s.sleepAt].join('|'); }
const goShop = () => router.go('shop', { tab: 'audio' });

// A transcript that keeps the original line breaks (poems) and wraps each spoken word
// so the active word can be highlighted while it is read (10.8 transcripts).
function transcript(units, { speakers = false, onUnit = null, live = false } = {}) {
  const box = el('div.transcript', { style: { position: 'relative' }, dataset: live ? { live: '1' } : {} });
  units.forEach((u, i) => {
    const p = el('p', { dataset: { u: i }, style: { cursor: onUnit ? 'pointer' : 'default' }, title: onUnit ? 'Play from here' : null, onclick: onUnit ? () => onUnit(i) : null });
    if (speakers && u.host) p.append(el('span.spk', (PODCAST_HOSTS[u.host] || { name: u.host }).name));
    let w = 0;
    for (const tok of u.text.split(/(\s+)/)) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) { p.append(tok.includes('\n') ? el('br') : ' '); continue; }
      p.append(el('span.w', { dataset: { w: w++ } }, tok));
    }
    box.append(p);
  });
  return box;
}
// Live updates without re-rendering: positions, progress bars and the highlighted word.
function live(root, scroll = false) {
  const pos = radio.position(), dur = radio.duration();
  for (const n of root.querySelectorAll('[data-live-pos]')) n.textContent = fmtDuration(pos);
  for (const n of root.querySelectorAll('[data-live-dur]')) n.textContent = fmtDuration(dur);
  for (const n of root.querySelectorAll('[data-live-bar] > i')) n.style.width = (dur ? Math.min(100, (pos / dur) * 100) : 0) + '%';
  const box = root.querySelector('.transcript[data-live]');
  if (!box) return;
  const sp = radio.speakingUnit();
  const prev = box.querySelector('p.speaking');
  const cur = sp ? box.querySelector(`p[data-u="${sp.unit}"]`) : null;
  if (prev && prev !== cur) { prev.classList.remove('speaking'); for (const w of prev.querySelectorAll('.w.on')) w.classList.remove('on'); }
  if (!cur) return;
  const changed = prev !== cur;
  cur.classList.add('speaking');
  const old = cur.querySelector('.w.on');
  const nw = cur.querySelector(`.w[data-w="${sp.word}"]`);
  if (old !== nw) { if (old) old.classList.remove('on'); if (nw) nw.classList.add('on'); }
  if ((changed || scroll) && box.dataset.follow !== 'off') box.scrollTo({ top: Math.max(0, cur.offsetTop - 40), behavior: scroll ? 'auto' : 'smooth' });
}

// ---------------------------------------------------------------------------
// screen
// ---------------------------------------------------------------------------
export default {
  onEscape() { const c = router.current(); if (c && c.state.open) { c.state.open = null; sfx('back'); router.refresh(); } else router.back(); },
  render(ctx) {
    const { state, params, refresh } = ctx;
    // Deep links from quests, the Codex, the Shop and the dock open the exact item (10.7).
    if (params.open && !state.deep) {
      state.deep = true;
      const m = mediaById(params.open);
      const k = kindOf(m);
      if (k) { state.tab = k === 'book' ? 'books' : k === 'episode' ? 'podcast' : 'music'; state.open = k === 'track' && m.album ? m.album : m.id; }
    }
    state.tab = state.tab || params.tab || 'home';
    const s = radio.state();
    const t = tabs([...TABS, { id: 'now', label: 'Now Playing', icon: s.playing ? '🔊' : '▶️' }], state.tab, (id) => { state.tab = id; state.open = null; state.q = ''; refresh(); });
    const search = el('input.field', { type: 'search', placeholder: 'Search music, audiobooks and episodes…', value: state.q || '', 'aria-label': 'Search the Radio', style: { minWidth: '240px' } });
    search.addEventListener('input', debounce(() => {
      state.q = search.value; refresh();
      requestAnimationFrame(() => { const x = document.querySelector('.radio-head input[type=search]'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } });
    }, 220));
    let body;
    if ((state.q || '').trim()) body = results(ctx, state.q.trim().toLowerCase());
    else if (state.open) body = detail(ctx);
    else body = ({ home: landing, books, music, podcast, now: nowPlaying }[state.tab] || landing)(ctx);
    // E.18: the destinations sit beside the title and Queue at the upper right.
    const qn = s.queue.length;
    const root = el('div',
      el('div.screen-head.radio-head', el('h1', 'Radio'), t.node, el('span.grow'), search,
        el('button.rs-queue', { 'data-act': 'radio-queue', onclick: () => { state.tab = 'music'; state.mv = 'queue'; state.open = null; state.q = ''; refresh(); } }, qn ? `Queue (${qn})` : 'Queue')),
      el('div', { style: { marginTop: '12px' } }, body));
    let key = liveKey();
    ctx.cleanup(radio.onChange(() => { const k = liveKey(); if (k !== key) { key = k; refresh(); } else live(root); }));
    requestAnimationFrame(() => live(root, true));
    return root;
  },
};

// ---------------------------------------------------------------------------
// tiles and rows
// ---------------------------------------------------------------------------
function tile(m, ctx, { sub = null, prog = null } = {}) {
  const cov = coverOf(m);
  const k = kindOf(m);
  const ok = k === 'episode' || own(m.id);
  const open = () => { sfx('open'); ctx.state.q = ''; ctx.state.tab = k === 'book' ? 'books' : k === 'episode' ? 'podcast' : 'music'; ctx.state.open = k === 'track' && m.album ? m.album : m.id; ctx.refresh(); };
  return el('div.album-tile', { role: 'button', tabindex: 0, 'aria-label': m.title, onclick: open, onkeydown: (e) => { if (e.key === 'Enter') open(); } },
    el('div.at-cover', { style: { background: cov.css, position: 'relative' } }, cov.icon,
      !ok ? el('span.at-lock', { 'aria-label': 'Not owned' }, '🔒') : null,
      isCurrent(m.id) ? el('span.at-lock', { style: { left: '8px', right: 'auto' } }, radio.state().playing ? '🔊' : '⏸') : null),
    el('b', m.title), sub ? el('span.tiny.muted', sub) : null, progBar(prog));
}
function shelf(title, items, ctx, empty) {
  if (!items.length && !empty) return null;
  return el('div.panel', el('div.panel-title', title), items.length ? el('div.album-grid', items) : el('p.small.muted', empty));
}
function trackRow(id, i, ctx, { list = null, playlist = null } = {}) {
  const t = mediaById(id);
  const ok = own(id);
  const s = radio.state();
  const on = s.kind === 'track' && s.id === id;
  const al = t.album ? ALBUMS.find((a) => a.id === t.album) : null;
  const play = () => { if (ok) { const q = (list || [id]).filter((x) => own(x)); const at = q.indexOf(id); radio.playTrack(id, { queue: [...q.slice(at + 1), ...q.slice(0, Math.max(0, at))] }); sfx('select'); } else radio.previewTrack(id); };
  return el('div.track' + (on ? '.playing' : '') + (ok ? '' : '.locked'), { role: 'button', tabindex: 0, onclick: play, onkeydown: (e) => { if (e.key === 'Enter') play(); }, 'aria-label': `${t.title}${ok ? '' : ', preview'}` },
    el('span.small.muted', on ? (s.playing ? '🔊' : '⏸') : ok ? String(i + 1) : '🔒'),
    el('div', { style: { minWidth: 0 } }, el('div', t.title, t.single ? el('span.pill.small', { style: { marginLeft: '6px' } }, 'Single') : null),
      el('div.tiny.muted', [t.artist, al ? al.title : null, t.mood, t.genre, t.identity ? `♪ ${t.identity}` : null, t.faction ? `${t.faction} theme` : null].filter(Boolean).join(' · '))),
    el('span.tiny.muted', fmtDuration(trackDuration(t))),
    el('button.icon-btn', { style: { width: '30px', height: '30px', fontSize: '14px' }, 'aria-label': isFav(id) ? 'Remove from Favorites' : 'Add to Favorites', onclick: (e) => { e.stopPropagation(); toggleFav(id); ctx.refresh(); } }, isFav(id) ? '♥' : '♡'),
    ok ? el('button.icon-btn', { style: { width: '30px', height: '30px', fontSize: '14px' }, 'aria-label': 'More options', onclick: (e) => { e.stopPropagation(); trackMenu(id, ctx, playlist); } }, '⋯')
      : el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); radio.previewTrack(id); } }, '▶ 30 s'));
}
async function trackMenu(id, ctx, playlist) {
  const t = mediaById(id);
  const pls = A().radio.playlists;
  const v = await modal({
    title: t.title,
    body: el('div.col', { style: { gap: '6px' } },
      el('p.small.muted', 'Add to the queue or to one of your playlists.'),
      pls.length ? el('div.chipset', pls.map((p) => el('span.pill', '📃 ', p.name))) : el('p.tiny.muted', 'You have no playlists yet.')),
    actions: [
      { label: '➕ Play next', value: 'next' },
      { label: '➕ Add to queue', value: 'queue' },
      ...pls.map((p) => ({ label: `📃 ${p.name}`, value: 'pl:' + p.id })),
      { label: '＋ New playlist…', value: 'new' },
      playlist ? { label: 'Remove from this playlist', value: 'remove', cls: 'red' } : null,
      { label: 'Close', value: null, cls: 'ghost' },
    ].filter(Boolean),
  });
  if (!v) return;
  const s = radio.state();
  if (v === 'next' || v === 'queue') {
    if (s.kind !== 'track') { radio.playTrack(id); toast('Playing now'); return; }
    if (v === 'next') { s.queue.unshift(id); } else radio.enqueue(id);
    toast(v === 'next' ? 'Plays next' : 'Added to the queue');
  } else if (v === 'new') {
    const name = await promptBox('Name your playlist', { title: 'New playlist', value: 'My playlist', max: 32 });
    if (!name) return;
    store.mutate((a) => { a.radio.playlists.push({ id: 'pl' + Date.now().toString(36), name: name.trim() || 'My playlist', tracks: [id], at: Date.now() }); }, 'radio');
    toast(`Created “${name}”`);
  } else if (v.startsWith('pl:')) {
    store.mutate((a) => { const p = a.radio.playlists.find((x) => x.id === v.slice(3)); if (p && !p.tracks.includes(id)) p.tracks.push(id); }, 'radio');
    toast('Added to the playlist');
  } else if (v === 'remove' && playlist) {
    store.mutate((a) => { const p = a.radio.playlists.find((x) => x.id === playlist); if (p) p.tracks = p.tracks.filter((x) => x !== id); }, 'radio');
  }
  ctx.refresh();
}

// ---------------------------------------------------------------------------
// landing (10.1): Continue Listening, Recently Played, Favorites, New Releases
// ---------------------------------------------------------------------------
function landing(ctx) {
  const R = A().radio;
  const set = store.settings().audio;
  const cont = [
    ...AUDIOBOOKS.filter((b) => own(b.id) && bookProg(b) && !bookProg(b).done).map((b) => tile(b, ctx, { sub: bookProg(b).label, prog: bookProg(b) })),
    ...PODCAST.filter((ep) => epProg(ep) && !epProg(ep).done).map((ep) => tile(ep, ctx, { sub: epProg(ep).label, prog: epProg(ep) })),
  ];
  const recent = R.recent.map(mediaById).filter(Boolean).slice(0, 8).map((m) => tile(m, ctx, { sub: kindOf(m) === 'track' ? m.artist : kindOf(m) === 'book' ? m.author : `Episode ${m.number}` }));
  const favs = R.favorites.map(mediaById).filter(Boolean).slice(0, 12).map((m) => tile(m, ctx, { sub: kindOf(m) === 'track' ? 'Track' : kindOf(m) === 'album' ? 'Album' : kindOf(m) === 'book' ? 'Audiobook' : 'Episode' }));
  const fresh = [...PODCAST].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2).map((ep) => tile(ep, ctx, { sub: `New episode · ${ep.date}` }))
    .concat(ALBUMS.filter((a) => a.source.type !== 'default').slice(0, 2).map((a) => tile(a, ctx, { sub: availability(a).text })));
  return el('div.col',
    stage(ctx),
    el('label.check.small.rs-auto', el('input', { type: 'checkbox', checked: set.radioAutoplay, onchange: (e) => store.setSetting('audio', 'radioAutoplay', e.target.checked) }), 'Start the default soundtrack automatically when the game opens'),
    shelf('▶ Continue Listening', cont, ctx),
    shelf('🕘 Recently Played', recent, ctx, 'Everything you play appears here.'),
    shelf('♥ Favorites', favs, ctx),
    shelf('✨ New Releases', fresh, ctx),
    el('div.three-col',
      dest('📚', 'Audiobooks', `${AUDIOBOOKS.length} titles · narratives, character stories, poetry and field notes`, () => { ctx.state.tab = 'books'; ctx.refresh(); }),
      dest('🎵', 'Music', `${ALBUMS.length} albums · ${TRACKS.filter((t) => t.single).length} singles · ${TRACKS.length} tracks`, () => { ctx.state.tab = 'music'; ctx.refresh(); }),
      dest('🎙️', 'Dev Team Podcast', `${PODCAST.length} free episodes · ${R.follow ? 'Following' : 'Not following'}`, () => { ctx.state.tab = 'podcast'; ctx.refresh(); })),
    el('p.tiny.muted', 'Listening is personal: it is never routed into other players’ audio, and it never grants a competitive advantage.'));
}
// E.18: the current item's cover centred, its title and source beneath, then the seek bar
// with elapsed and total time, and the playback controls.
function stage(ctx) {
  const s = radio.state();
  const meta = radio.currentMeta();
  const cover = (meta || { cover: ALBUMS[0].cover }).cover;
  const spoken = s.kind === 'book' || s.kind === 'episode';
  const seek = el('div.rs-seek', { dataset: { liveBar: 1 }, role: 'slider', tabindex: 0, 'aria-label': 'Playback position',
    onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); radio.seek(((e.clientX - r.left) / r.width) * radio.duration()); },
    onkeydown: (e) => { if (e.key === 'ArrowRight') radio.skip(10); else if (e.key === 'ArrowLeft') radio.skip(-10); } }, el('i'));
  const back = () => (s.kind === 'book' ? radio.prevChapter() : spoken ? radio.skip(-15) : radio.prev());
  const fwd = () => (s.kind === 'book' ? radio.nextChapter() : spoken ? radio.skip(15) : radio.next());
  const detailId = s.kind === 'track' ? ((mediaById(s.id) || {}).album || s.id) : s.id;
  return el('div.rs-stage', { 'data-radio-stage': '' },
    el('button.rs-cover', { style: { background: cover.css }, 'aria-label': meta ? `${meta.title}: details` : 'Songs of the Canopy',
      onclick: () => { if (!meta) return; ctx.state.tab = s.kind === 'book' ? 'books' : s.kind === 'episode' ? 'podcast' : 'music'; ctx.state.open = detailId; ctx.refresh(); } }, el('span', cover.icon)),
    el('div.rs-title', meta ? meta.title : 'Nothing playing'),
    el('div.rs-sub', meta ? meta.sub : 'The default soundtrack, Songs of the Canopy, is free and plays across every screen.'),
    s.kind ? el('div.rs-time', el('span', { dataset: { livePos: 1 } }, fmtDuration(radio.position())), seek, el('span', { dataset: { liveDur: 1 } }, fmtDuration(radio.duration()))) : null,
    s.kind ? el('div.rs-controls',
      el('button', { 'aria-label': s.kind === 'book' ? 'Previous chapter' : spoken ? 'Back 15 seconds' : 'Previous', 'data-tip': s.kind === 'book' ? 'Previous chapter' : spoken ? 'Back 15 seconds' : 'Previous', onclick: back }, '‹‹'),
      el('button.rs-play', { 'aria-label': s.playing ? 'Pause' : 'Play', 'data-act': 'radio-toggle', onclick: () => radio.togglePlay() }, s.playing ? '❚❚' : '▶'),
      el('button', { 'aria-label': s.kind === 'book' ? 'Next chapter' : spoken ? 'Forward 15 seconds' : 'Next', 'data-tip': s.kind === 'book' ? 'Next chapter' : spoken ? 'Forward 15 seconds' : 'Next', onclick: fwd }, '››'))
      : el('button.atlas-go', { 'data-act': 'radio-default', onclick: () => radio.playAlbum('al-canopy', Math.floor(Math.random() * 8)) }, 'Play the default soundtrack'),
    s.kind ? el('button.atlas-link', { onclick: () => { ctx.state.tab = 'now'; ctx.refresh(); } }, 'Now Playing: transcript, speed and sleep timer') : null);
}
const dest = (icon, title, sub, onclick) => el('button.choice', { onclick }, el('div.ch-icon', icon), el('b', title), el('br'), el('small', sub));

// ---------------------------------------------------------------------------
// Audiobooks (10.2)
// ---------------------------------------------------------------------------
function books(ctx) {
  const { state, refresh } = ctx;
  const f = state.bf = state.bf || { cat: null, own: 'all' };
  let list = AUDIOBOOKS.filter((b) => !f.cat || b.category === f.cat);
  if (f.own === 'owned') list = list.filter((b) => own(b.id));
  if (f.own === 'unowned') list = list.filter((b) => !own(b.id));
  return el('div.col',
    el('div.filters',
      el('div.chipset', el('button.chip' + (!f.cat ? '.on' : ''), { onclick: () => { f.cat = null; refresh(); } }, 'All categories'),
        BOOK_CATS.map((c) => el('button.chip' + (f.cat === c ? '.on' : ''), { onclick: () => { f.cat = f.cat === c ? null : c; refresh(); } }, c))),
      el('span.grow'),
      el('select.field', { 'aria-label': 'Ownership', onchange: (e) => { f.own = e.target.value; refresh(); } }, [['all', 'All titles'], ['owned', 'In my library'], ['unowned', 'Not owned']].map(([v, l]) => el('option', { value: v, selected: f.own === v }, l)))),
    list.length ? el('div.album-grid', list.map((b) => tile(b, ctx, { sub: `${b.author} · ${b.category}`, prog: own(b.id) ? bookProg(b) : null })))
      : el('div.empty', el('span.big', '📚'), 'No audiobooks match these filters.'),
    el('p.tiny.muted', 'All audiobooks are read by speech synthesis for the prototype and always include a complete transcript.'));
}
function bookDetail(b, ctx) {
  const { state, refresh } = ctx;
  const ok = own(b.id);
  const prog = bookProg(b);
  const av = availability(b);
  const s = radio.state();
  const playingThis = s.kind === 'book' && s.id === b.id && !s.preview;
  state.ch = state.ch != null && state.chFor === b.id ? state.ch : playingThis ? s.chapter : (A().radio.progress[b.id] || {}).chapter || 0;
  state.chFor = b.id;
  const ch = b.chapters[state.ch];
  const marks = (A().radio.bookmarks[b.id] || []);
  const related = (b.related || []).map((name) => ({ name, card: allCards().find((c) => c.name === name) }));
  const liveHere = playingThis && s.chapter === state.ch;
  const units = paras(ch.text).map((text) => ({ text }));
  const showText = !b.spoilers || state.spoilOk === b.id;
  return el('div.col',
    backBtn(ctx, 'Audiobooks'),
    el('div.detail-head',
      el('div.detail-cover', { style: { background: b.cover.css } }, b.cover.icon),
      el('div.col', { style: { gap: '4px', flex: 1, minWidth: '240px' } },
        el('span.tiny.muted', `${b.category} · ${b.region}`), el('h2', { style: { margin: 0 } }, b.title),
        el('div.small', `by ${b.author}`), el('div.small.muted', `Narrated by ${b.narrator}`),
        el('div.row.small', el('span.pill', `${b.chapters.length} chapters`), el('span.pill', `≈ ${fmtDuration(bookSec(b))}`), el(`span.pill.${av.cls || 'x'}`, av.text), b.spoilers ? el('span.pill.bad', '⚠ Contains spoilers') : null, prog ? el('span.pill.tear', prog.label) : null),
        el('p.small', { style: { margin: '6px 0 0' } }, b.desc),
        el('div.row', { style: { marginTop: '6px' } },
          ok ? el('button.btn.gold', { onclick: () => { if (playingThis) radio.togglePlay(); else radio.playBook(b.id); } }, playingThis ? (s.playing ? '⏸ Pause' : '▶ Resume') : prog && !prog.done ? '▶ Resume' : '▶ Listen')
            : el('button.btn', { onclick: () => radio.previewBook(b.id) }, '▶ Preview the opening'),
          !ok && av.shop ? el('button.btn.gold', { onclick: goShop }, '🛒 View in Shop') : null,
          el('button.btn.ghost', { onclick: () => { toggleFav(b.id); refresh(); } }, isFav(b.id) ? '♥ Favorite' : '♡ Favorite'),
          prog ? el('button.btn.ghost.small', { onclick: async () => { if (await confirmBox('Forget your saved position in this book?', { yes: 'Reset progress' })) { store.mutate((a) => { delete a.radio.progress[b.id]; }, 'radio'); state.ch = 0; refresh(); } } }, 'Reset progress') : null))),
    el('div.two-col',
      el('div.panel', el('div.panel-title', `Chapter ${state.ch + 1}: ${ch.title}`, el('span.grow'), el('span.small.muted', `≈ ${fmtDuration(spokenDuration(ch.text))}`)),
        !ok ? el('p.small.muted', 'You can read the full transcript of a title you own. The opening is free to preview.') : null,
        ok && showText ? transcript(units, { live: liveHere, onUnit: (i) => { if (!(playingThis && s.chapter === state.ch)) radio.playBook(b.id, state.ch); radio.jumpUnit(i); } })
          : ok ? el('div.empty', el('span.big', '⚠'), 'This title discusses events from later in the story.', el('div', el('button.btn.small', { onclick: () => { state.spoilOk = b.id; refresh(); } }, 'Show the transcript anyway')))
            : transcript(units.slice(0, 2), {})),
      el('div.col',
        el('div.panel', el('div.panel-title', 'Chapters'),
          b.chapters.map((c, i) => {
            const done = A().radio.listened.includes(b.id) || (prog && !prog.done && i < (A().radio.progress[b.id].chapter || 0));
            return el('div.chapter' + (i === state.ch ? '.on' : ''), { role: 'button', tabindex: 0, onclick: () => { state.ch = i; refresh(); }, ondblclick: () => { if (ok) radio.playBook(b.id, i); } },
              el('span.small.muted', String(i + 1)), el('span.grow', c.title), done ? el('span.tiny.good', '✓') : null,
              playingThis && s.chapter === i ? el('span.tiny', s.playing ? '🔊' : '⏸') : null,
              ok ? el('button.btn.tiny.ghost', { onclick: (e) => { e.stopPropagation(); state.ch = i; radio.playBook(b.id, i); } }, '▶') : null);
          })),
        marks.length ? el('div.panel', el('div.panel-title', '🔖 Bookmarks'), marks.map((m, i) => el('div.chapter', { onclick: () => { radio.playBook(b.id, m.chapter); radio.jumpUnit(m.unit); } },
          el('span.grow.small', `Ch. ${m.chapter + 1}, paragraph ${m.unit + 1}`), el('span.tiny.muted', timeAgo(m.at)),
          el('button.btn.tiny.ghost', { 'aria-label': 'Delete bookmark', onclick: (e) => { e.stopPropagation(); store.mutate((a) => { a.radio.bookmarks[b.id].splice(i, 1); }, 'radio'); refresh(); } }, '✕')))) : null,
        related.length ? el('div.panel', el('div.panel-title', 'Related'), el('div.chipset', related.map((r) => r.card ? el('button.chip', { onclick: () => inspectCard(r.card.id, { mode: 'codex' }), 'data-tip': 'Open in the Codex (locked details stay hidden)' }, '📖 ', r.name) : el('span.chip', r.name)))) : null)));
}

// ---------------------------------------------------------------------------
// Music (10.3)
// ---------------------------------------------------------------------------
function music(ctx) {
  const { state, refresh } = ctx;
  state.mv = state.mv || 'albums';
  const sub = tabs([{ id: 'albums', label: 'Albums', icon: '💿' }, { id: 'tracks', label: 'Tracks & singles', icon: '🎼' }, { id: 'playlists', label: 'Playlists', icon: '📃' }, { id: 'queue', label: 'Queue', icon: '⏭', badge: radio.state().queue.length || null }], state.mv, (id) => { state.mv = id; refresh(); }, 'small');
  const set = store.settings().audio;
  const opts = el('div.row.small', { style: { marginBottom: '8px' } },
    el('label.check', el('input', { type: 'checkbox', checked: set.radioAutoplay, onchange: (e) => store.setSetting('audio', 'radioAutoplay', e.target.checked) }), 'Default soundtrack rotation'),
    el('label.check', el('input', { type: 'checkbox', checked: set.crossfade, onchange: (e) => store.setSetting('audio', 'crossfade', e.target.checked) }), 'Crossfade'),
    el('span.grow'), shuffleRepeat(ctx));
  const body = { albums: albumsView, tracks: tracksView, playlists: playlistsView, queue: queueView }[state.mv](ctx);
  return el('div.col', sub.node, opts, body);
}
function shuffleRepeat(ctx) {
  const s = radio.state();
  const rep = { off: ['🔁', 'Repeat off'], all: ['🔁', 'Repeat all'], one: ['🔂', 'Repeat one'] }[s.repeat] || ['🔁', 'Repeat'];
  return el('div.row', { style: { gap: '4px' } },
    el('button.chip' + (s.shuffle ? '.on' : ''), { onclick: () => { radio.setShuffle(!s.shuffle); ctx.refresh(); }, 'aria-pressed': String(s.shuffle) }, '🔀 Shuffle'),
    el('button.chip' + (s.repeat !== 'off' ? '.on' : ''), { onclick: () => { radio.setRepeat({ off: 'all', all: 'one', one: 'off' }[s.repeat] || 'all'); ctx.refresh(); } }, rep[0], ' ', rep[1]));
}
function albumsView(ctx) {
  const singles = TRACKS.filter((t) => t.single);
  return el('div.col',
    el('div.album-grid', ALBUMS.map((al) => tile(al, ctx, { sub: `${al.artist} · ${al.tracks.length} tracks · ${availability(al).text}` }))),
    el('h3', 'Singles'),
    el('div.album-grid', singles.map((t) => tile(t, ctx, { sub: `${t.genre} · ${availability(t).text}` }))));
}
function tracksView(ctx) {
  const { state, refresh } = ctx;
  const f = state.tf = state.tf || { mood: '', genre: '', group: '', owned: false };
  const moods = [...new Set(TRACKS.map((t) => t.mood))].sort();
  const genres = [...new Set(TRACKS.map((t) => t.genre))].sort();
  const groups = [...new Set(TRACKS.flatMap((t) => [t.faction ? 'Faction: ' + t.faction : null, t.identity ? 'Identity: ' + t.identity : null]).filter(Boolean))].sort();
  let list = TRACKS.filter((t) => (!f.mood || t.mood === f.mood) && (!f.genre || t.genre === f.genre) && (!f.owned || own(t.id)));
  if (f.group) list = list.filter((t) => ('Faction: ' + t.faction) === f.group || ('Identity: ' + t.identity) === f.group);
  const ids = list.map((t) => t.id);
  const sel = (label, key, opts) => el('select.field', { 'aria-label': label, onchange: (e) => { f[key] = e.target.value; refresh(); } }, el('option', { value: '' }, label), opts.map((o) => el('option', { value: o, selected: f[key] === o }, o)));
  return el('div.col',
    el('div.filters', sel('Any mood', 'mood', moods), sel('Any genre', 'genre', genres), sel('Any faction or Identity', 'group', groups),
      el('label.check.small', el('input', { type: 'checkbox', checked: f.owned, onchange: (e) => { f.owned = e.target.checked; refresh(); } }), 'Only my library'),
      el('span.grow'), el('span.small.muted', `Region: Knotwood Forest · ${list.length} tracks`),
      list.some((t) => own(t.id)) ? el('button.btn.small', { onclick: () => { const q = ids.filter(own); radio.playTrack(q[0], { queue: q.slice(1) }); } }, '▶ Play all') : null),
    list.length ? el('div.track-list', list.map((t, i) => trackRow(t.id, i, ctx, { list: ids }))) : el('div.empty', 'No tracks match these filters.'));
}
function playlistsView(ctx) {
  const { state, refresh } = ctx;
  const R = A().radio;
  if (state.pl) return playlistDetail(ctx);
  return el('div.col',
    el('div.panel', el('div.panel-title', '⭐ Official playlists'),
      el('div.album-grid', OFFICIAL.map((pl) => { const ids = officialTracks(pl); return el('div.album-tile', { role: 'button', tabindex: 0, onclick: () => { state.pl = pl.id; refresh(); } }, el('div.at-cover', { style: { background: 'linear-gradient(135deg,#1d1530,#3a2350 55%,#7b3f5e)' } }, pl.icon), el('b', pl.name), el('span.tiny.muted', `${ids.length} tracks · ${ids.filter(own).length} in your library`)); }))),
    el('div.panel', el('div.panel-title', '📃 Your playlists', el('span.grow'), el('button.btn.small', { onclick: async () => { const name = await promptBox('Name your playlist', { title: 'New playlist', value: 'My playlist', max: 32 }); if (!name) return; store.mutate((a) => { a.radio.playlists.push({ id: 'pl' + Date.now().toString(36), name: name.trim() || 'My playlist', tracks: [], at: Date.now() }); }, 'radio'); refresh(); } }, '＋ New playlist')),
      R.playlists.length ? el('div.album-grid', R.playlists.map((pl) => el('div.album-tile', { role: 'button', tabindex: 0, onclick: () => { state.pl = pl.id; refresh(); } }, el('div.at-cover', { style: { background: pl.tracks.length ? coverOf(mediaById(pl.tracks[0])).css : 'rgba(255,255,255,.06)' } }, '📃'), el('b', pl.name), el('span.tiny.muted', `${pl.tracks.length} tracks`))))
        : el('p.small.muted', 'Create a playlist, then add tracks from any track’s ⋯ menu.')),
    el('div.panel', el('div.panel-title', '♥ Favorite tracks'), (() => { const favs = R.favorites.filter((id) => (mediaById(id) || {}).kind === 'track'); return favs.length ? el('div.track-list', favs.map((id, i) => trackRow(id, i, ctx, { list: favs }))) : el('p.small.muted', 'Tap ♡ on any track.'); })()));
}
function playlistDetail(ctx) {
  const { state, refresh } = ctx;
  const off = OFFICIAL.find((p) => p.id === state.pl);
  const mine = A().radio.playlists.find((p) => p.id === state.pl);
  if (!off && !mine) { state.pl = null; return playlistsView(ctx); }
  const ids = off ? officialTracks(off) : mine.tracks;
  const playable = ids.filter(own);
  return el('div.col',
    el('button.btn.ghost.small', { style: { alignSelf: 'flex-start' }, onclick: () => { state.pl = null; refresh(); } }, '← Playlists'),
    el('div.detail-head',
      el('div.detail-cover', { style: { background: 'linear-gradient(135deg,#1d1530,#3a2350 55%,#7b3f5e)' } }, off ? off.icon : '📃'),
      el('div.col', { style: { gap: '4px' } }, el('span.tiny.muted', off ? 'Official playlist' : 'Your playlist'), el('h2', { style: { margin: 0 } }, off ? off.name : mine.name),
        el('div.small.muted', off ? off.desc : `Created ${timeAgo(mine.at || Date.now())}`), el('div.small', `${ids.length} tracks · ${playable.length} playable`),
        el('div.row',
          playable.length ? el('button.btn.gold', { onclick: () => radio.playTrack(playable[0], { queue: playable.slice(1) }) }, '▶ Play') : null,
          playable.length > 1 ? el('button.btn', { onclick: () => { const q = [...playable].sort(() => Math.random() - 0.5); radio.playTrack(q[0], { queue: q.slice(1) }); } }, '🔀 Shuffle play') : null,
          mine ? el('button.btn.ghost.small', { onclick: async () => { const n = await promptBox('Rename playlist', { title: 'Rename', value: mine.name, max: 32 }); if (n) { store.mutate((a) => { a.radio.playlists.find((p) => p.id === mine.id).name = n.trim() || mine.name; }, 'radio'); refresh(); } } }, 'Rename') : null,
          mine ? el('button.btn.ghost.small', { onclick: async () => { if (await confirmBox(`Delete “${mine.name}”? The tracks stay in your library.`, { yes: 'Delete', danger: true })) { store.mutate((a) => { a.radio.playlists = a.radio.playlists.filter((p) => p.id !== mine.id); }, 'radio'); state.pl = null; refresh(); } } }, 'Delete') : null))),
    ids.length ? el('div.track-list', ids.map((id, i) => trackRow(id, i, ctx, { list: ids, playlist: mine ? mine.id : null }))) : el('div.empty', 'This playlist is empty. Add tracks from any track’s ⋯ menu.'));
}
function queueView(ctx) {
  const s = radio.state();
  const cur = s.kind === 'track' ? s.id : null;
  return el('div.col',
    el('div.panel', el('div.panel-title', 'Now playing'), cur ? el('div.track-list', trackRow(cur, 0, ctx)) : el('p.small.muted', s.kind ? 'Spoken content is playing. Music you queue starts when you choose a track.' : 'Nothing is playing.')),
    el('div.panel', el('div.panel-title', 'Up next', el('span.grow'), s.queue.length ? el('button.btn.tiny.ghost', { onclick: () => { s.queue.length = 0; ctx.refresh(); } }, 'Clear queue') : null),
      s.queue.length ? s.queue.map((id, i) => { const t = mediaById(id); return el('div.track', { onclick: () => { s.queue.splice(0, i + 1); radio.playTrack(id, { queue: [...s.queue] }); } },
        el('span.small.muted', String(i + 1)), el('div', t.title, el('div.tiny.muted', t.artist)), el('span.tiny.muted', fmtDuration(trackDuration(t))),
        el('button.icon-btn', { style: { width: '30px', height: '30px', fontSize: '13px' }, disabled: i === 0, 'aria-label': 'Move up', onclick: (e) => { e.stopPropagation(); [s.queue[i - 1], s.queue[i]] = [s.queue[i], s.queue[i - 1]]; ctx.refresh(); } }, '▲'),
        el('button.icon-btn', { style: { width: '30px', height: '30px', fontSize: '13px' }, 'aria-label': 'Remove from queue', onclick: (e) => { e.stopPropagation(); s.queue.splice(i, 1); ctx.refresh(); } }, '✕')); })
        : el('p.small.muted', s.repeat === 'all' && cur ? 'The queue is empty: the current album repeats.' : 'The queue is empty. Use a track’s ⋯ menu to add music.')));
}
function albumDetail(al, ctx) {
  const ok = own(al.id);
  const av = availability(al);
  const s = radio.state();
  const here = s.kind === 'track' && (mediaById(s.id) || {}).album === al.id;
  return el('div.col',
    backBtn(ctx, 'Music'),
    el('div.detail-head',
      el('div.detail-cover', { style: { background: al.cover.css } }, al.cover.icon),
      el('div.col', { style: { gap: '4px', flex: 1, minWidth: '240px' } },
        el('span.tiny.muted', 'Album · Knotwood Forest'), el('h2', { style: { margin: 0 } }, al.title), el('div.small', al.artist),
        el('div.row.small', el('span.pill', `${al.tracks.length} tracks`), el('span.pill', fmtDuration(albumSec(al))), el(`span.pill.${av.cls || 'x'}`, av.text)),
        el('p.small', { style: { margin: '6px 0 0' } }, al.desc),
        el('div.row', { style: { marginTop: '6px' } },
          ok ? el('button.btn.gold', { onclick: () => { if (here) radio.togglePlay(); else radio.playAlbum(al.id); } }, here ? (s.playing ? '⏸ Pause' : '▶ Resume') : '▶ Play album') : el('button.btn', { onclick: () => radio.previewTrack(al.tracks[0]) }, '▶ Preview'),
          ok ? el('button.btn', { onclick: () => { radio.setShuffle(true); radio.playAlbum(al.id); } }, '🔀 Shuffle') : null,
          !ok && av.shop ? el('button.btn.gold', { onclick: goShop }, '🛒 View in Shop') : null,
          el('button.btn.ghost', { onclick: () => { toggleFav(al.id); ctx.refresh(); } }, isFav(al.id) ? '♥ Favorite' : '♡ Favorite')))),
    !ok ? el('p.small.muted', 'Tracks you do not own play a 30-second preview.') : null,
    el('div.track-list', al.tracks.map((id, i) => trackRow(id, i, ctx, { list: al.tracks }))),
    el('p.tiny.muted', `Credits: performed by ${al.artist}; composed for the Knotwood Forest region. Placeholder music generated live in your browser.`));
}
function singleDetail(t, ctx) {
  const av = availability(t);
  return el('div.col', backBtn(ctx, 'Music'),
    el('div.detail-head', el('div.detail-cover', { style: { background: SINGLE_COVER.css } }, SINGLE_COVER.icon),
      el('div.col', { style: { gap: '4px' } }, el('span.tiny.muted', 'Single'), el('h2', { style: { margin: 0 } }, t.title), el('div.small', t.artist), el('div.row.small', el('span.pill', t.genre), el('span.pill', t.mood), el('span.pill', fmtDuration(trackDuration(t))), el(`span.pill.${av.cls || 'x'}`, av.text)),
        !own(t.id) && av.shop ? el('div.row', el('button.btn.gold', { onclick: goShop }, '🛒 View in Shop')) : null)),
    el('div.track-list', trackRow(t.id, 0, ctx)));
}

// ---------------------------------------------------------------------------
// Dev Team Podcast (10.4)
// ---------------------------------------------------------------------------
function podcast(ctx) {
  const { refresh } = ctx;
  const R = A().radio;
  const eps = [...PODCAST].sort((a, b) => b.number - a.number);
  return el('div.col',
    el('div.panel', el('div.row',
      el('div.detail-cover', { style: { width: '90px', height: '90px', fontSize: '44px', background: 'linear-gradient(135deg,#1d1530,#7b3f5e)' } }, '🎙️'),
      el('div.grow', el('h2', { style: { margin: 0 } }, 'Dev Team Podcast'), el('div.small.muted', 'Development diaries, worldbuilding, design and community questions. Standard episodes are always free.'),
        el('div.small', { style: { marginTop: '4px' } }, Object.values(PODCAST_HOSTS).map((h) => h.name).join(', '), el('span.tiny.muted', ' · placeholder hosts for the prototype'))),
      el('div.col', { style: { gap: '6px' } },
        el('button.btn' + (R.follow ? '.gold' : ''), { onclick: () => { store.mutate((a) => { a.radio.follow = !a.radio.follow; }, 'radio'); toast(R.follow ? 'Unfollowed the podcast' : 'Following: new episodes arrive in your Mailbox'); refresh(); } }, R.follow ? '✓ Following' : '＋ Follow'),
        el('span.tiny.muted', R.follow ? 'Release notifications on' : 'No notifications')))),
    el('div.panel', el('div.panel-title', 'Episodes'),
      eps.map((ep) => {
        const p = epProg(ep);
        const s = radio.state();
        const on = s.kind === 'episode' && s.id === ep.id;
        return el('div.hist-row', { style: { gridTemplateColumns: '60px 1fr auto auto' }, onclick: () => { ctx.state.open = ep.id; refresh(); } },
          el('div.detail-cover', { style: { width: '52px', height: '52px', fontSize: '26px', borderRadius: '10px', background: ep.cover.css } }, ep.cover.icon),
          el('div', { style: { minWidth: 0 } }, el('b', `#${ep.number} ${ep.title}`), el('div.tiny.muted', `${ep.date} · ${ep.hosts.map((h) => PODCAST_HOSTS[h].name).join(' & ')} · ≈ ${fmtDuration(epSec(ep))}`), el('div.small', ep.desc), progBar(p && !p.done ? p : null)),
          p && p.done ? el('span.pill.good', '✓ Listened') : on ? el('span.pill.gold', s.playing ? '🔊 Playing' : '⏸ Paused') : el('span'),
          el('button.btn.small' + (on ? '' : '.gold'), { onclick: (e) => { e.stopPropagation(); if (on) radio.togglePlay(); else radio.playEpisode(ep.id); } }, on ? (s.playing ? '⏸' : '▶') : '▶ Play'));
      })));
}
function episodeDetail(ep, ctx) {
  const { refresh } = ctx;
  const s = radio.state();
  const on = s.kind === 'episode' && s.id === ep.id;
  const p = epProg(ep);
  const listened = A().radio.listened.includes(ep.id);
  const units = ep.lines.map(([host, text]) => ({ host, text }));
  return el('div.col',
    backBtn(ctx, 'Dev Team Podcast'),
    el('div.detail-head',
      el('div.detail-cover', { style: { background: ep.cover.css } }, ep.cover.icon),
      el('div.col', { style: { gap: '4px', flex: 1, minWidth: '240px' } },
        el('span.tiny.muted', `Episode ${ep.number} · ${ep.date}`), el('h2', { style: { margin: 0 } }, ep.title),
        el('div.small', ep.hosts.map((h) => `${PODCAST_HOSTS[h].name} (${PODCAST_HOSTS[h].role})`).join(' · ')),
        el('div.row.small', el('span.pill', `≈ ${fmtDuration(epSec(ep))}`), el('span.pill.good', 'Free'), p ? el('span.pill.tear', p.label) : null),
        el('p.small', { style: { margin: '6px 0 0' } }, ep.desc),
        el('div.row', { style: { marginTop: '6px' } },
          el('button.btn.gold', { onclick: () => { if (on) radio.togglePlay(); else radio.playEpisode(ep.id); } }, on ? (s.playing ? '⏸ Pause' : '▶ Resume') : p && !p.done ? '▶ Resume' : '▶ Play'),
          el('button.btn.ghost', { onclick: () => { store.mutate((a) => { if (listened) { a.radio.listened = a.radio.listened.filter((x) => x !== ep.id); delete a.radio.progress[ep.id]; } else { a.radio.listened.push(ep.id); a.radio.progress[ep.id] = { unit: 0, done: true }; } }, 'radio'); refresh(); } }, listened ? 'Mark as unplayed' : '✓ Mark as listened'),
          el('button.btn.ghost', { onclick: () => { toggleFav(ep.id); refresh(); } }, isFav(ep.id) ? '♥ Favorite' : '♡ Favorite')))),
    el('div.two-col',
      el('div.panel', el('div.panel-title', 'Transcript', el('span.grow'), el('span.tiny.muted', 'Click a line to play from there')),
        transcript(units, { speakers: true, live: on, onUnit: (i) => { if (on) radio.jumpUnit(i); else radio.playEpisode(ep.id, i); } }),
        el('p.tiny.muted', { style: { marginTop: '8px' } }, 'Anything the hosts call an idea is not a confirmed feature.')),
      el('div.col',
        el('div.panel', el('div.panel-title', 'Chapters'), ep.chapters.map((c) => el('div.chapter', { role: 'button', tabindex: 0, onclick: () => { if (on) radio.jumpUnit(c.at); else radio.playEpisode(ep.id, c.at); } },
          el('span.small.muted', `${fmtDuration(ep.lines.slice(0, c.at).reduce((n, l) => n + spokenDuration(l[1]), 0))}`), el('span.grow', c.title), el('span.tiny', '▶')))),
        el('div.panel', el('div.panel-title', 'Links'), el('div.chipset',
          el('button.chip', { onclick: () => router.go('codex', { tab: 'cards' }) }, '📖 Codex'),
          el('button.chip', { onclick: () => router.go('play') }, '⚔️ Play'),
          el('button.chip', { onclick: () => router.go('settings', { group: 'audio' }) }, '🔊 Audio settings'))))));
}

// ---------------------------------------------------------------------------
// Now Playing (expanded player, 10.1 / 10.5)
// ---------------------------------------------------------------------------
function nowPlaying(ctx) {
  const s = radio.state();
  const meta = radio.currentMeta();
  if (!meta) {
    return el('div.empty', el('span.big', '📻'), 'Nothing is playing.', el('div.row', { style: { justifyContent: 'center', marginTop: '10px' } },
      el('button.btn.gold', { onclick: () => radio.playAlbum('al-canopy', Math.floor(Math.random() * 8)) }, '▶ Play the default soundtrack'),
      el('button.btn', { onclick: () => { ctx.state.tab = 'books'; ctx.refresh(); } }, '📚 Browse audiobooks')));
  }
  const spoken = s.kind === 'book' || s.kind === 'episode';
  const seekBar = el('div.bar.tear', { dataset: { liveBar: 1 }, style: { height: '12px', cursor: 'pointer' }, role: 'slider', 'aria-label': 'Playback position', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); radio.seek(((e.clientX - r.left) / r.width) * radio.duration()); } }, el('i'));
  const ib = (label, txt, fn, extra = {}) => el('button.icon-btn', { 'aria-label': label, 'data-tip': label, onclick: fn, ...extra }, txt);
  const u = radio.units();
  const detailId = s.kind === 'track' ? ((mediaById(s.id) || {}).album || s.id) : s.id;
  const sleepLeft = s.sleepAt ? Math.max(0, Math.round((s.sleepAt - Date.now()) / 60000)) : 0;
  return el('div.two-col',
    el('div.np-big.panel',
      el('div.row', el('div.detail-cover', { style: { background: meta.cover.css } }, meta.cover.icon),
        el('div.col', { style: { gap: '4px', flex: 1, minWidth: '200px' } }, s.preview ? el('span.pill.tear', { style: { alignSelf: 'flex-start' } }, 'Preview') : null,
          el('h2', { style: { margin: 0 } }, meta.title), el('div.small.muted', meta.sub),
          el('button.btn.tiny.ghost', { style: { alignSelf: 'flex-start' }, onclick: () => { ctx.state.tab = s.kind === 'book' ? 'books' : s.kind === 'episode' ? 'podcast' : 'music'; ctx.state.open = detailId; ctx.refresh(); } }, 'Go to details →'))),
      el('div.row.small', el('span', { dataset: { livePos: 1 } }, fmtDuration(radio.position())), el('div.grow', seekBar), el('span', { dataset: { liveDur: 1 } }, fmtDuration(radio.duration()))),
      el('div.row', { style: { justifyContent: 'center', gap: '8px' } },
        spoken && s.kind === 'book' ? ib('Previous chapter', '⏮', () => radio.prevChapter()) : !spoken ? ib('Previous', '⏮', () => radio.prev()) : null,
        ib('Back 15 seconds', '↺', () => radio.skip(-15)),
        el('button.icon-btn', { style: { width: '56px', height: '56px', fontSize: '24px' }, 'aria-label': s.playing ? 'Pause' : 'Play', onclick: () => radio.togglePlay() }, s.playing ? '⏸' : '▶'),
        ib('Forward 15 seconds', '↻', () => radio.skip(15)),
        spoken && s.kind === 'book' ? ib('Next chapter', '⏭', () => radio.nextChapter()) : !spoken ? ib('Next', '⏭', () => radio.next()) : null,
        ib('Stop', '⏹', () => { radio.stopAll(); ctx.refresh(); })),
      el('div.row', { style: { justifyContent: 'center' } },
        !spoken ? shuffleRepeat(ctx) : el('div.row.small', { style: { gap: '4px' } }, 'Speed', [0.75, 1, 1.25, 1.5, 2].map((v) => el('button.chip' + (s.speed === v ? '.on' : ''), { onclick: () => radio.setSpeed(v) }, `${v}×`))),
        el('select.field', { 'aria-label': 'Sleep timer', onchange: (e) => { radio.sleepTimer(+e.target.value || 0); toast(+e.target.value ? `Sleep timer: ${e.target.value} minutes` : 'Sleep timer off'); } },
          el('option', { value: 0 }, s.sleepAt ? `😴 ${sleepLeft} min left` : '😴 Sleep timer'), [5, 15, 30, 60].map((m) => el('option', { value: m }, `${m} minutes`)), s.sleepAt ? el('option', { value: 0 }, 'Turn off') : null),
        spoken && !s.preview ? el('button.btn.small.ghost', { onclick: () => {
          const sp = radio.speakingUnit(); if (!sp) return;
          store.mutate((a) => { (a.radio.bookmarks[s.id] = a.radio.bookmarks[s.id] || []).push({ chapter: s.chapter || 0, unit: sp.unit, at: Date.now() }); }, 'radio');
          toast('🔖 Bookmark saved');
        } }, '🔖 Bookmark') : null),
      el('p.tiny.muted', { style: { textAlign: 'center' } }, 'Keyboard: Alt+M play / pause. Volume for music, audiobooks and podcasts lives in Settings → Audio.')),
    el('div.col',
      spoken && u ? el('div.panel', el('div.panel-title', 'Transcript', el('span.grow'),
        el('label.check.tiny', el('input', { type: 'checkbox', checked: ctx.state.follow !== false, onchange: (e) => { ctx.state.follow = e.target.checked; const b = document.querySelector('.transcript[data-live]'); if (b) b.dataset.follow = e.target.checked ? 'on' : 'off'; } }), 'Follow along')),
        (() => { const t = transcript(u.map((x) => ({ text: x.text, host: x.host })), { speakers: s.kind === 'episode', live: true, onUnit: (i) => radio.jumpUnit(i) }); t.dataset.follow = ctx.state.follow === false ? 'off' : 'on'; return t; })())
        : el('div.panel', el('div.panel-title', 'Up next'), s.queue.length ? s.queue.slice(0, 10).map((id, i) => el('div.track', { onclick: () => { s.queue.splice(0, i + 1); radio.playTrack(id, { queue: [...s.queue] }); } }, el('span.small.muted', String(i + 1)), el('div', mediaById(id).title, el('div.tiny.muted', mediaById(id).mood)), el('span.tiny.muted', fmtDuration(trackDuration(mediaById(id)))), el('span'), el('span')))
          : el('p.small.muted', s.preview ? 'Previews play for 30 seconds.' : 'The queue is empty.'))));
}

// ---------------------------------------------------------------------------
// detail router and search
// ---------------------------------------------------------------------------
function backBtn(ctx, label) { return el('button.btn.ghost.small', { style: { alignSelf: 'flex-start' }, onclick: () => { ctx.state.open = null; sfx('back'); ctx.refresh(); } }, `← ${label}`); }
function detail(ctx) {
  const m = mediaById(ctx.state.open);
  const k = kindOf(m);
  if (k === 'book') return bookDetail(m, ctx);
  if (k === 'album') return albumDetail(m, ctx);
  if (k === 'episode') return episodeDetail(m, ctx);
  if (k === 'track') return singleDetail(m, ctx);
  ctx.state.open = null;
  return landing(ctx);
}
function results(ctx, q) {
  const hit = (...xs) => xs.filter(Boolean).join(' ').toLowerCase().includes(q);
  const bk = AUDIOBOOKS.filter((b) => hit(b.title, b.author, b.narrator, b.category, b.desc, (b.related || []).join(' '), b.chapters.map((c) => c.title).join(' ')));
  const al = ALBUMS.filter((a) => hit(a.title, a.artist, a.desc));
  const tr = TRACKS.filter((t) => hit(t.title, t.artist, t.mood, t.genre, t.identity, t.faction));
  const ep = PODCAST.filter((e) => hit(e.title, e.desc, e.hosts.map((h) => PODCAST_HOSTS[h].name).join(' '), e.chapters.map((c) => c.title).join(' ')));
  const n = bk.length + al.length + tr.length + ep.length;
  if (!n) return el('div.empty', el('span.big', '🔍'), `Nothing on the Radio matches “${q}”.`);
  return el('div.col',
    el('div.small.muted', `${n} results`),
    bk.length ? shelf('📚 Audiobooks', bk.map((b) => tile(b, ctx, { sub: b.author })), ctx) : null,
    al.length ? shelf('💿 Albums', al.map((a) => tile(a, ctx, { sub: a.artist })), ctx) : null,
    tr.length ? el('div.panel', el('div.panel-title', '🎼 Tracks'), el('div.track-list', tr.map((t, i) => trackRow(t.id, i, ctx, { list: tr.map((x) => x.id) })))) : null,
    ep.length ? shelf('🎙️ Episodes', ep.map((e) => tile(e, ctx, { sub: `Episode ${e.number}` })), ctx) : null);
}
