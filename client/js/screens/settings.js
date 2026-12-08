// Settings (GDD 04): one scrollable page of expandable categories with search, modified
// indicators, per-category reset and Restore Defaults. Changes apply and save at once.
// Only options that do something in this build are listed; voice chat, display modes
// and keybinding remapping are noted as not yet available.
import { el, toast, confirmBox, promptBox, download, alertBox } from '../ui.js';
import * as store from '../store.js';
import * as net from '../net.js';
import * as S from '../social.js';
import { renderTopbar, applyGuide } from '../shell.js';
import { sfx } from '../sfx.js';
import * as K from '../keys.js';
import { resetTips } from '../help.js';

const pctOpts = { min: 0, max: 1, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' };
const GROUPS = [
  { id: 'general', title: 'General', icon: '⚙️', rows: [
    { k: 'startScreen', label: 'Start screen', desc: 'Where the game opens after the title screen (once the introduction is over).', type: 'select', opts: [['home', 'Main Menu'], ['play', 'Play'], ['decks', 'Decks'], ['codex', 'Codex'], ['radio', 'Radio']] },
    { k: 'confirmQuit', label: 'Confirm before leaving a match', desc: 'Ask before closing or reloading the page while a match is running.', type: 'toggle' },
  ] },
  { id: 'gameplay', title: 'Gameplay', icon: '⚔️', preset: true, rows: [
    { k: 'autoPass', label: 'Pass automatically without a legal response', desc: 'Skip response windows in which you have nothing you could play.', type: 'toggle' },
    { k: 'endTurnWarning', label: 'End-turn warnings', desc: 'Warn before ending a turn with unused opportunities. Critical warnings always remain.', type: 'toggle' },
    { k: 'confirmMove', label: 'Confirm movement', desc: 'Ask before a selected Identity moves.', type: 'toggle' },
    { k: 'damagePreview', label: 'Combat outcome preview', desc: 'Show expected damage before attacking, using only information you are entitled to know.', type: 'toggle' },
    { k: 'responseTimer', label: 'Show response timers', desc: 'Display the countdown during response windows.', type: 'toggle' },
    { k: 'nextIdentity', label: 'Select the next Identity after finishing one', desc: 'After you finish an activation, the next Identity that can still act is selected (never activated).', type: 'toggle' },
    { k: 'eventFollow', label: 'Follow off-screen events', desc: 'Move the camera to significant events elsewhere on the battlefield. Never while you are selecting, targeting or reading a window.', type: 'toggle' },
    { k: 'aiSpeed', label: 'Computer opponent pace', desc: 'How quickly computer-controlled turns are shown. Their decisions are unchanged.', type: 'select', num: true, opts: [[0.6, 'Relaxed'], [1, 'Normal'], [1.6, 'Brisk'], [2.5, 'Fast']] },
  ] },
  { id: 'interface', title: 'Interface', icon: '🖼️', rows: [
    { k: 'textScale', label: 'Text size', desc: 'Scales text across menus and the battle interface.', type: 'range', min: 0.85, max: 1.3, step: 0.05, fmt: (v) => Math.round(v * 100) + '%' },
    { k: 'compactHand', label: 'Compact hand', desc: 'Smaller cards in your hand during matches.', type: 'toggle' },
    { k: 'showLogTimes', label: 'Times in the match log', desc: 'Prefix each event-log line with the time it happened.', type: 'toggle' },
    { k: 'cardTilt', label: 'Card tilt on hover', desc: 'A gentle 3D tilt when the pointer moves over a card.', type: 'toggle' },
    { k: 'minimap', label: 'Minimap', desc: 'Lane ownership, Structures, Identities, recent combat and pings in a corner of the battlefield.', type: 'toggle' },
    { k: 'eventChips', label: 'Active Events in the top bar', desc: 'Lasting Events in play and the rounds they have left, under the phase track.', type: 'toggle' },
    { k: 'firstVisitTips', label: 'First-visit notes', desc: 'After the introduction, a short note explains each screen the first time you open it. The ? button in the top bar shows it again at any time.', type: 'toggle' },
  ], help: true },
  { id: 'graphics', title: 'Graphics', icon: '✨', rows: [
    { k: 'ambientBg', label: 'Animated menu background', desc: 'Falling leaves, fireflies or snow behind the menus (themes are Menu background cosmetics).', type: 'toggle' },
    { k: 'particles', label: 'Background particles', desc: 'Turn off to keep the background still while staying animated elsewhere.', type: 'toggle' },
  ] },
  { id: 'audio', title: 'Audio', icon: '🔊', rows: [
    { k: 'master', label: 'Master volume', type: 'range', ...pctOpts },
    { k: 'music', label: 'Radio · music', type: 'range', ...pctOpts },
    { k: 'audiobooks', label: 'Radio · audiobooks', type: 'range', ...pctOpts },
    { k: 'podcast', label: 'Radio · podcast', type: 'range', ...pctOpts },
    { k: 'effects', label: 'Gameplay effects', type: 'range', ...pctOpts, test: 'attack' },
    { k: 'interface', label: 'Interface sounds', type: 'range', ...pctOpts, test: 'confirm' },
    { k: 'ambience', label: 'Ambience', type: 'range', ...pctOpts },
    { k: 'announcer', label: 'Announcer', type: 'range', ...pctOpts, test: 'turn' },
    { k: 'muted', label: 'Mute all sound', type: 'toggle' },
    { k: 'duck', label: 'Lower music for important moments', desc: 'Radio music ducks during turn changes, alerts and match results.', type: 'toggle' },
    { k: 'pauseSpokenInMatch', label: 'Pause audiobooks and podcasts in matches', desc: 'Spoken content pauses when a match starts and resumes afterwards. Music always continues.', type: 'toggle' },
    { k: 'radioAutoplay', label: 'Default soundtrack at startup', desc: 'Start Songs of the Canopy when the game opens. The Radio owns all music.', type: 'toggle' },
    { k: 'crossfade', label: 'Crossfade between tracks', type: 'toggle' },
  ], note: 'Voice chat (devices, push-to-talk, channels) is planned and not available in this prototype.' },
  { id: 'controls', title: 'Controls', icon: '🎮', rows: [
    { k: 'panSpeed', label: 'Camera speed', desc: 'Arrow-key and edge-scrolling speed on the battlefield.', type: 'range', min: 0.5, max: 2.5, step: 0.1, fmt: (v) => v.toFixed(1) + '×' },
    { k: 'invertZoom', label: 'Invert mouse-wheel zoom', type: 'toggle' },
    { k: 'edgePan', label: 'Edge scrolling', desc: 'Move the camera when the mouse reaches the edge of the battlefield.', type: 'toggle' },
  ], keys: true },
  { id: 'accessibility', title: 'Accessibility', icon: '♿', rows: [
    { k: 'reducedMotion', label: 'Reduced motion', desc: 'Shortens or removes animations everywhere.', type: 'toggle' },
    { k: 'flashReduction', label: 'Reduce flashing', desc: 'Softens flashes and pulsing highlights.', type: 'toggle' },
    { k: 'highContrast', label: 'High contrast', desc: 'Stronger borders and text contrast.', type: 'toggle' },
    { k: 'colorPatterns', label: 'Patterns as well as colours', desc: 'Teams, highlights and ranges add patterns so nothing relies on colour alone.', type: 'toggle' },
    { k: 'speechRate', label: 'Spoken Radio speed', desc: 'Base reading speed for audiobooks and podcasts.', type: 'range', min: 0.7, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2) + '×' },
  ] },
  { id: 'social', title: 'Account & Social', icon: '👥', rows: [
    { k: 'friendRequests', label: 'Who can send you friend requests', type: 'select', opts: [['everyone', 'Everyone'], ['recent', 'Only players I recently met'], ['nobody', 'Nobody']] },
    { k: 'activityVisible', label: 'Share your activity', desc: 'Friends see what you are doing (for example “Building a Deck”).', type: 'toggle' },
    { k: 'listeningStatus', label: 'Share what you are listening to', desc: 'Your activity shows the Radio track or episode.', type: 'toggle' },
    { k: 'humanOnly', label: 'Quick Play: human opponents only', desc: 'Never fill Quick Play with computer opponents (needs a game server).', type: 'toggle' },
    { k: 'beginnerMatch', label: 'Beginner matchmaking', desc: 'During your first 15 online matches, Quick Play looks for other new players first, then everyone (needs a game server).', type: 'select', opts: [['auto', 'While I am new'], ['off', 'Off']] },
    { k: 'matchChat', label: 'Incoming match chat', desc: 'Messages from other players during online matches. Mute individual players from their Player Card.', type: 'select', opts: [['all', 'Everyone'], ['team', 'Teammates only'], ['off', 'Off']] },
    { k: 'pings', label: 'Teammates’ pings', desc: 'Show tactical pings from your teammate in 2v2 matches.', type: 'toggle' },
    { k: 'emotes', label: 'Other players’ emotes', type: 'select', opts: [['all', 'Show'], ['off', 'Hide']] },
    { k: 'autoConnect', label: 'Connect to the game server at startup', type: 'toggle' },
  ], social: true },
];

export default {
  render(ctx) {
    const { state, params, refresh } = ctx;
    const set = store.settings();
    const D = store.DEFAULT_SETTINGS;
    state.q = state.q || '';
    state.open = state.open || Object.fromEntries(GROUPS.map((g) => [g.id, true]));
    if (params.group && !state.jumped) { state.jumped = true; requestAnimationFrame(() => { const n = document.getElementById('set-' + params.group); if (n) n.scrollIntoView({ block: 'start' }); }); }
    const q = state.q.trim().toLowerCase();
    const modified = (g, r) => JSON.stringify(set[g.id][r.k]) !== JSON.stringify(D[g.id][r.k]);
    const visible = (r) => !q || (r.label + ' ' + (r.desc || '')).toLowerCase().includes(q);
    const search = el('input.field', { type: 'search', placeholder: 'Search settings…', value: state.q, 'aria-label': 'Search settings', style: { width: '100%' }, oninput: (e) => { state.q = e.target.value; refresh(); requestAnimationFrame(() => { const s = document.querySelector('.set-search input'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); } });
    const nav = el('div.set-nav', el('div.set-search', search),
      GROUPS.map((g) => { const n = g.rows.filter((r) => modified(g, r)).length; return el('button', { onclick: () => { state.open[g.id] = true; refresh(); requestAnimationFrame(() => document.getElementById('set-' + g.id).scrollIntoView({ behavior: 'smooth', block: 'start' })); } }, `${g.icon} ${g.title}`, n ? el('span.pill.gold.small', { style: { marginLeft: '6px' } }, n) : null); }),
      el('button', { style: { marginTop: '10px', color: 'var(--bad)' }, onclick: async () => { if (await confirmBox('Restore every setting to its default? Your account, collection and progress are not affected.', { yes: 'Restore Defaults', danger: true })) { store.resetSettings(); toast('Settings restored'); refresh(); } } }, '↺ Restore Defaults'));
    const sections = GROUPS.map((g) => {
      const rows = g.rows.filter(visible);
      const extra = (g.social || g.keys || g.preset || g.help) && !q;
      if (!rows.length && !extra) return null;
      const n = g.rows.filter((r) => modified(g, r)).length;
      return el('section.panel', { id: 'set-' + g.id, style: { scrollMarginTop: '12px' } },
        el('div.panel-title', { role: 'button', tabindex: 0, style: { cursor: 'pointer' }, 'aria-expanded': String(!!state.open[g.id] || !!q), onclick: () => { state.open[g.id] = !state.open[g.id]; refresh(); } },
          `${state.open[g.id] || q ? '▾' : '▸'} ${g.icon} ${g.title}`, el('span.grow'), n ? el('span.pill.gold.small', `${n} changed`) : null,
          n ? el('button.btn.tiny.ghost', { onclick: async (e) => { e.stopPropagation(); if (await confirmBox(`Reset ${g.title} settings to their defaults?`, { yes: 'Reset' })) { for (const r of g.rows) store.setSetting(g.id, r.k, structuredClone(D[g.id][r.k])); toast(`${g.title} reset`); refresh(); } } }, 'Reset') : null),
        state.open[g.id] || q ? [
          g.preset && !q ? presets(ctx) : null,
          rows.map((r) => row(g, r, ctx, modified(g, r))),
          g.note ? el('p.tiny.muted', g.note) : null,
          g.keys && !q ? keys() : null,
          g.help && !q ? helpRow() : null,
          g.social && !q ? social(ctx) : null,
        ] : null);
    });
    return el('div',
      el('div.screen-head', el('h1', 'Settings'), el('span.crumb', 'Saved automatically'), el('span.grow')),
      el('div.settings-layout', el('div', { style: { position: 'sticky', top: '8px', alignSelf: 'start' } }, nav), el('div.col', { style: { gap: '12px' }, 'data-scroll-keep': '' }, sections.filter(Boolean).length ? sections : el('div.empty', `No settings match “${state.q}”.`))));
  },
};

function row(g, r, ctx, mod) {
  const v = store.settings()[g.id][r.k];
  const setv = (x) => { store.setSetting(g.id, r.k, x); if (r.test) sfx(r.test); };
  let input;
  if (r.type === 'toggle') input = el('input', { type: 'checkbox', checked: !!v, 'aria-label': r.label, style: { width: '20px', height: '20px', accentColor: 'var(--gold)' }, onchange: (e) => { setv(e.target.checked); ctx.refresh(); } });
  else if (r.type === 'select') input = el('select.field', { 'aria-label': r.label, onchange: (e) => { setv(r.num ? +e.target.value : e.target.value); ctx.refresh(); } }, r.opts.map(([val, l]) => el('option', { value: val, selected: String(v) === String(val) }, l)));
  else if (r.type === 'range') {
    const out = el('span.small', { style: { minWidth: '48px', textAlign: 'right' } }, r.fmt(v));
    input = el('div.row.nowrap', { style: { gap: '8px' } }, el('input', { type: 'range', style: { width: '200px' }, min: r.min, max: r.max, step: r.step, value: v, 'aria-label': r.label, oninput: (e) => { out.textContent = r.fmt(+e.target.value); store.setSetting(g.id, r.k, +e.target.value); }, onchange: (e) => { if (r.test) sfx(r.test); ctx.refresh(); } }), out);
  }
  return el('div.row', { style: { padding: '9px 2px', borderBottom: '1px solid rgba(255,255,255,.05)', alignItems: 'center' } },
    el('div.grow', { style: { minWidth: '200px' } }, el('div', mod ? el('span', { style: { color: 'var(--gold)' }, 'data-tip': 'Changed from the default' }, '● ') : null, r.label), r.desc ? el('div.tiny.muted', r.desc) : null),
    input);
}
// First-visit notes can be shown again; the introduction itself is never reset (A.1.3).
function helpRow() {
  const n = Object.keys(store.acct().helpSeen || {}).length;
  return el('div.row', { style: { padding: '9px 2px', alignItems: 'center' } },
    el('div.grow', { style: { minWidth: '200px' } }, el('div', 'Show every first-visit note again'), el('div.tiny.muted', `${n} note${n === 1 ? '' : 's'} read so far. Your introduction, progress and lessons are not affected.`)),
    el('button.btn.small', { disabled: !n, onclick: () => { resetTips(); toast('First-visit notes will appear again.'); } }, '↺ Show again'));
}
// Presentation presets (4.3): editable starting points that never change rules.
function presets(ctx) {
  const apply = (p) => {
    const vals = { beginner: { endTurnWarning: true, confirmMove: true, damagePreview: true, autoPass: false, responseTimer: true }, standard: { endTurnWarning: true, confirmMove: false, damagePreview: true, autoPass: true, responseTimer: true }, advanced: { endTurnWarning: false, confirmMove: false, damagePreview: true, autoPass: true, responseTimer: true } }[p];
    for (const [k, v] of Object.entries(vals)) store.setSetting('gameplay', k, v);
    toast(`${p[0].toUpperCase() + p.slice(1)} preset applied. Every option stays editable.`);
    ctx.refresh();
  };
  return el('div.row', { style: { marginBottom: '6px' } }, el('span.small.muted', 'Presets:'),
    el('button.chip', { onclick: () => apply('beginner') }, '🌱 Beginner'), el('button.chip', { onclick: () => apply('standard') }, '🌳 Standard'), el('button.chip', { onclick: () => apply('advanced') }, '🦉 Advanced'),
    el('span.tiny.muted', 'Presets change presentation only: never rules, hidden information or critical warnings.'));
}
function keys() {
  const fixed = [['Esc', 'Close the top window, cancel a selection or go Back'], ['Alt+M', 'Radio play / pause']];
  return el('div', { style: { marginTop: '8px' } }, el('div.small', { style: { fontWeight: 700, marginBottom: '4px' } }, 'Keyboard shortcuts'),
    el('table.list-table',
      fixed.map(([k, d]) => el('tr', { style: { cursor: 'default' } }, el('td', { style: { width: '110px' } }, el('span.kbd', k)), el('td.small', d))),
      K.KEY_ACTIONS.map((a) => el('tr', { style: { cursor: 'default' } }, el('td', { style: { width: '110px' } }, K.keysFor(a.id).map((k, i) => [i ? ' ' : null, el('span.kbd', K.keyName(k))])), el('td.small', `${a.label} `, el('span.tiny.muted', `· ${a.group}`))))));
}
function social(ctx) {
  const set = store.settings().social;
  const A = store.acct();
  const st = net.status();
  const url = el('input.field', { value: set.server || net.defaultUrl(), placeholder: 'ws://localhost:8080', 'aria-label': 'Game server address', style: { flex: 1, minWidth: '220px' } });
  const connect = async () => {
    store.setSetting('social', 'server', url.value.trim());
    try { await net.connect(url.value.trim()); toast(`Connected to ${net.serverName()}`); } catch (e) { toast(`Could not connect: ${e.message}`, 'bad', 4); }
    ctx.refresh();
  };
  const importFile = el('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const text = await f.text(); if (!(await confirmBox('Replace this device’s account with the imported one? Export your current account first if you want to keep it.', { yes: 'Import', danger: true }))) return; store.importAccount(text); renderTopbar(); applyGuide(); toast('Account imported'); ctx.refresh(); } catch (err) { alertBox(err.message, { title: 'Import failed' }); }
  } });
  return el('div.col', { style: { gap: '12px', marginTop: '10px' } },
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Presence'), el('div.row', { style: { marginTop: '4px' } },
      Object.entries(S.STATUSES).map(([v, l]) => el('button.chip' + (S.myStatus() === v ? '.on' : ''), { onclick: () => { S.setStatus(v); ctx.refresh(); } }, l)),
      el('span.tiny.muted', 'Do Not Disturb queues invitations and messages silently.'))),
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Game server'),
      el('div.tiny.muted', 'Optional. Offline play never needs one. With a server, Quick Play and Competitive look for human players first, Custom Games can be shared by code, and friends can see each other.'),
      el('div.row', { style: { marginTop: '6px' } }, url,
        st === 'online' ? el('button.btn', { onclick: () => { net.disconnect(); ctx.refresh(); } }, 'Disconnect') : el('button.btn.gold', { disabled: st === 'connecting', onclick: connect }, st === 'connecting' ? 'Connecting…' : 'Connect'),
        el('span.pill' + (st === 'online' ? '.good' : ''), st === 'online' ? `● Online · ${net.serverName()}` : st === 'connecting' ? 'Connecting…' : 'Offline'))),
    el('div', el('div.small', { style: { fontWeight: 700 } }, 'Account'),
      el('div.tiny.muted', `${A.name} · ${A.id} · created ${new Date(A.created).toLocaleDateString()} · friend code ${A.friendCode}. Your account is stored in this browser.`),
      el('div.row', { style: { marginTop: '6px' } },
        el('button.btn.small', { onclick: async () => { const n = await promptBox('Choose a display name (2–20 characters).', { title: 'Change name', value: A.name, max: 20 }); if (n == null) return; if (store.rename(n)) { renderTopbar(); toast('Name changed'); ctx.refresh(); } else toast('Names need 2–20 characters', 'bad'); } }, '✎ Change name'),
        el('button.btn.small', { onclick: () => { download(`atitt-account-${new Date().toISOString().slice(0, 10)}.json`, store.exportAccount()); toast('Account exported'); } }, '⬇ Export account'),
        el('button.btn.small', { onclick: () => importFile.click() }, '⬆ Import account'), importFile,
        el('button.btn.small.red', { onclick: async () => {
          const typed = await promptBox('This permanently deletes the account on this device: collection, decks, progress and purchases. Type DELETE to confirm.', { title: 'Delete account', value: '', max: 10 });
          if (typed !== 'DELETE') { if (typed != null) toast('Account kept'); return; }
          store.resetAccount(); location.reload();
        } }, 'Delete account'))),
    el('p.tiny.muted', 'A Tear in the Trinity · Knotwood Forest prototype. Card text, art, music and stories are placeholders. Purchases use in-game currency only; no real money is involved.'));
}
