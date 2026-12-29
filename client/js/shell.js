// Persistent chrome: top bar (five destinations + utilities, currencies, Mailbox badge,
// queue indicator), animated menu background, and onboarding highlights (GDD 01, A.1.1, 19.1).
import { openFriendsDrawer, closeFriendsDrawer, drawerOpen } from './friendsDrawer.js';
import { el, emoji, clear, fmt, $, modal } from './ui.js';
import { tHtml } from './i18n.js';
import * as store from './store.js';
import * as router from './router.js';
import { playerLevel } from '../../shared/progression.js';
import { walletChip } from './walletUi.js';
import { portraitIcon, frameColor, titleName } from './art.js';
import { unlockable } from '../../shared/progression.js';
import { queueState, cancelQueue, widenOptions, widenDialog } from './matchmaking.js';
import { sfx } from './sfx.js';
import { totalUnread as socialUnread } from './social.js';
import { toggleHelp, helpOpen } from './help.js';
import { openHistory, unseenCount, onNotices } from './notify.js';

export const PRIMARY = [
  { id: 'play', label: 'Play', icon: '⚔️' },
  { id: 'decks', label: 'Decks', icon: '🗂️' },
  { id: 'shop', label: 'Shop', icon: '🛍️' },
  { id: 'codex', label: 'Codex', icon: '📖' },
  { id: 'radio', label: 'Radio', icon: '📻' },
];

function navMenu(route) {
  let close;
  const body = el('div.col', { style: { gap: '8px' } }, PRIMARY.map((p) => el('button.btn' + (route === p.id ? '.gold' : ''), { 'data-nav': p.id, style: { justifyContent: 'flex-start' }, onclick: () => { close(); sfx('tab'); router.go(p.id); } }, el('span.emoji', p.icon), ' ', p.label)));
  modal({ title: 'Go to', body, actions: [{ label: 'Close', value: null, cls: 'ghost' }], onOpen: (box, cl) => { close = cl; } });
}
export function renderTopbar() {
  const bar = $('#topbar');
  const route = router.currentName();
  const def = route && router.routeDef(route);
  const show = def && def.chrome !== false;
  bar.hidden = !show;
  if (!show) return;
  const A = store.acct();
  const L = playerLevel(A.xp);
  const unread = store.unreadMail();
  const q = queueState();
  const onboarding = !['done', 'skipped'].includes(A.onboarding.stage);
  const nav = el('nav.nav', { 'aria-label': 'Primary' }, PRIMARY.map((p) => el('button' + (route === p.id || (route || '').startsWith(p.id) ? '.on' : ''), { 'data-nav': p.id, onclick: () => { sfx('tab'); router.go(p.id); } }, p.label)));
  clear(bar).appendChild(el('div.top',
    el('div.brand', { onclick: () => router.home(), title: 'Main Menu', role: 'button', tabindex: 0, onkeydown: (e) => { if (e.key === 'Enter') router.home(); } }, el('img', { src: 'favicon.svg', alt: '' }), el('span', 'A Tear in the Trinity')),
    route !== 'home' ? el('button.icon-btn', { onclick: () => router.back(), 'aria-label': 'Back', 'data-tip': 'Back <span class=kbd>Esc</span>' }, '←') : null,
    route === 'home' ? null : nav,
    // On narrow screens the five destinations fold into one button (GDD 16.4).
    el('button.icon-btn.nav-more', { 'aria-label': 'Destinations', 'data-tip': 'Play, Decks, Shop, Codex and Radio', onclick: () => navMenu(route) }, '☰'),
    el('span.grow'),
    q ? el('div.queue-chip', { 'data-tip': 'Matchmaking continues while you browse. ' + (q.note || '') + (q.estimate != null ? ` Usual wait about ${fmtSecs(q.estimate)}.` : '') }, el('span.spin'), el('span.qc-label', `${q.label} · ${fmtSecs(q.elapsed)}`), widenOptions().length ? el('button.btn.tiny', { 'data-act': 'widen', onclick: () => widenDialog() }, 'Widen') : null, el('button.btn.tiny.ghost', { onclick: () => cancelQueue() }, 'Cancel Search')) : null,
    walletChip(),
    el('button.icon-btn', { 'data-nav': 'notices', onclick: () => openHistory({ go: () => router.go('settings', { group: 'general' }) }), 'aria-label': 'Notifications', 'data-tip': 'Notifications: recent alerts, including ones held during matches' }, emoji('🔔'), noticeBadge()),
    // The four utilities as words (GDD E.01): Profile, Friends, Mailbox, Settings.
    el('div.utils',
      el('button.util' + (route === 'profile' ? '.on' : ''), { 'data-nav': 'profile', onclick: () => router.go('profile'), 'aria-label': 'Player Profile', 'data-tip': `${A.name} · Level ${L.level} · ${titleName(A.equipped.title)}` }, 'Profile'),
      el('button.util' + (route === 'friends' ? '.on' : ''), { 'data-nav': 'friends', 'aria-haspopup': 'dialog', 'aria-expanded': String(drawerOpen()), onclick: () => (route === 'friends' ? null : drawerOpen() ? closeFriendsDrawer() : openFriendsDrawer()), 'aria-label': 'Friends', 'data-tip': 'Friends and Party' }, 'Friends', socialUnread() ? el('span.badge', socialUnread()) : null),
      el('button.util' + (route === 'mailbox' ? '.on' : ''), { 'data-nav': 'mailbox', onclick: () => router.go('mailbox'), 'aria-label': 'Mailbox', 'data-tip': 'Mailbox: rewards and quests' }, 'Mailbox', unread ? el('span.badge', unread > 99 ? '99+' : unread) : null),
      el('button.util' + (route === 'settings' ? '.on' : ''), { 'data-nav': 'settings', onclick: () => router.go('settings'), 'aria-label': 'Settings', 'data-tip': 'Settings' }, 'Settings'),
      el('button.icon-btn.help-btn' + (helpOpen() ? '.on' : ''), { 'data-nav': 'help', onclick: () => toggleHelp(), 'aria-label': 'About this screen', 'data-tip': 'About this screen · Rules · Lessons' }, '?')),
  ));
  if (onboarding || tipNode) applyGuide(); // a tip left from a stage that has since ended is removed too
}
// The 🔔 badge counts alerts not yet seen in the history; it updates in place.
function noticeBadge() { const n = unseenCount(); return n ? el('span.badge', n > 99 ? '99+' : n) : null; }
onNotices(() => {
  const b = document.querySelector('#topbar [data-nav="notices"]');
  if (!b) return;
  b.querySelector('.badge')?.remove();
  const n = noticeBadge();
  if (n) b.appendChild(n);
});
function fmtSecs(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

// ---------------------------------------------------------------------------
// First-launch guided navigation (GDD 19.1 / A.1.2): highlight the next destination.
// Mailbox (claim starter) -> Decks (inspect) -> Play (1v1 tutorial). Skip after the claim.
// ---------------------------------------------------------------------------
let tipNode = null;
let guideGen = 0;
export function applyGuide() {
  const gen = ++guideGen;
  document.querySelectorAll('.guide-glow').forEach((n) => n.classList.remove('guide-glow'));
  if (tipNode) { tipNode.remove(); tipNode = null; }
  const A = store.acct();
  const st = A.onboarding.stage;
  if (st === 'done' || st === 'skipped') return;
  const route = router.currentName();
  let target = null, text = null;
  if (st === 'welcome') {
    if (route !== 'mailbox') { target = '[data-nav="mailbox"]'; text = '<b>Welcome!</b> A free starter deck is waiting in your <b>Mailbox</b>. Open it to claim the deck.'; }
  } else if (st === 'claimed') {
    if (route !== 'decks' && route !== 'builder') { target = route === 'home' ? '[data-home="decks"]' : '[data-nav="decks"]'; text = 'Your starter deck is saved. Open <b>Decks</b> and look it over at your own pace.'; }
    // On Saved Decks the starter deck itself is highlighted (GDD 19.4).
    else if (route === 'decks') { const d = A.decks.find((x) => x.starter && !x.archived); if (d) { target = `[data-deck="${d.id}"]`; text = 'This is your <b>Starter Deck</b>. Open it to see all sixty cards.'; } }
  } else if (st === 'inspected' || st === 'tutorial') {
    if (route !== 'play' && route !== 'battle') { target = route === 'home' ? '[data-home="play"]' : '[data-nav="play"]'; text = 'Ready? Choose <b>Play</b>, then <b>1v1</b>, for your first guided match against a computer opponent.'; }
  }
  if (!target) return;
  requestAnimationFrame(() => {
    if (gen !== guideGen) return; // a newer route or stage replaced this tip
    const t = document.querySelector(target);
    if (!t || tipNode) return;
    t.classList.add('guide-glow');
    const r = t.getBoundingClientRect();
    tipNode = el('div.guide-tip', { html: tHtml(text) });
    if (st !== 'welcome') tipNode.appendChild(el('div.row', el('button.btn.tiny.ghost', { onclick: skipIntro }, 'Skip Introduction')));
    document.body.appendChild(tipNode);
    const w = tipNode.offsetWidth;
    let x = Math.min(innerWidth - w - 10, Math.max(10, r.left + r.width / 2 - w / 2));
    let y = r.bottom + 12;
    if (y + tipNode.offsetHeight > innerHeight - 10) y = r.top - tipNode.offsetHeight - 12;
    tipNode.style.left = x + 'px'; tipNode.style.top = y + 'px';
  });
}
export async function skipIntro() {
  const { confirmBox } = await import('./ui.js');
  if (!(await confirmBox('Skip the introduction? The guided match will not be offered again, and no completion rewards or discoveries are simulated. Your starter deck stays yours.', { yes: 'Skip Introduction', title: 'Skip Introduction' }))) return;
  store.mutate((a) => { a.onboarding.stage = 'skipped'; a.onboarding.tutorialDone = true; a.tutorial = null; });
  applyGuide();
  renderTopbar();
}

// ---------------------------------------------------------------------------
// Animated background (menu backgrounds are cosmetic unlockables, GDD 9.7)
// ---------------------------------------------------------------------------
let bgRaf = 0;
export function startBackground() {
  const cv = $('#bg-canvas');
  const g = cv.getContext('2d');
  let parts = [];
  let theme = null;
  let last = performance.now(), next = 0, blank = false;
  const resize = () => { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; blank = false; };
  addEventListener('resize', resize);
  resize();
  const spawn = (t) => {
    const W = cv.width, H = cv.height, d = devicePixelRatio;
    if (t === 'snow' || t === 'midwinter') return { x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 12 * d, vy: (18 + Math.random() * 30) * d, r: (1 + Math.random() * 2.5) * d, a: 0.5 + Math.random() * 0.5, c: '255,255,255' };
    if (t === 'tear') return { x: Math.random() * W, y: H + 10, vx: (Math.random() - 0.5) * 8 * d, vy: -(10 + Math.random() * 25) * d, r: (0.8 + Math.random() * 2) * d, a: 0.3 + Math.random() * 0.6, c: Math.random() < 0.5 ? '200,160,255' : '120,230,255' };
    // Heart of Knotwood: warm seed-motes rising from the roots, swaying as they go.
    if (t === 'knotwood') return { x: Math.random() * W, y: H + 10, vx: 0, vy: -(6 + Math.random() * 16) * d, r: (0.9 + Math.random() * 2.2) * d, a: 0.3 + Math.random() * 0.5, c: Math.random() < 0.65 ? '246,214,140' : '160,225,150', sway: Math.random() * 6, sw: (6 + Math.random() * 10) * d };
    // The Restless Grove: pale spores drifting up between the trunks.
    if (t === 'grove') return { x: Math.random() * W, y: H + 10, vx: 0, vy: -(5 + Math.random() * 12) * d, r: (0.8 + Math.random() * 1.8) * d, a: 0.25 + Math.random() * 0.45, c: Math.random() < 0.7 ? '190,225,170' : '230,240,210', sway: Math.random() * 6, sw: (8 + Math.random() * 12) * d };
    if (t === 'canopy') return { x: Math.random() * W, y: -10, vx: (8 + Math.random() * 18) * d, vy: (14 + Math.random() * 20) * d, r: (2 + Math.random() * 3) * d, a: 0.35 + Math.random() * 0.4, c: Math.random() < 0.5 ? '214,160,90' : '160,190,100', leaf: true, rot: Math.random() * 6 };
    return { x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 14 * d, vy: (Math.random() - 0.5) * 14 * d, r: (1 + Math.random() * 2) * d, a: 0, ph: Math.random() * 6, c: '255,230,140' };
  };
  const frame = (now) => {
    bgRaf = requestAnimationFrame(frame);
    const s = store.settings();
    // Frame-rate limits: Settings → Graphics, and General while another window has focus.
    const bg = !document.hasFocus() ? +s.general.bgFps || 0 : 0;
    // At the display's own rate unless a limit is set.
    const cap = bg && (!s.graphics.fps || bg < s.graphics.fps) ? bg : +s.graphics.fps || 0;
    if (cap) { if (now < next - 1) return; next = Math.max(next + 1000 / cap, now + 500 / cap); }
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const A = store.acct();
    const want = unlockable(A.equipped.menuBg);
    const t = (want && want.theme) || 'canopy';
    if (t !== theme) { theme = t; parts = []; document.body.className = document.body.className.replace(/\btheme-\S+/g, '').trim(); document.body.classList.add('theme-' + t); }
    // Nothing to draw (a match covers it, the tab is hidden or ambience is off): clear once, then idle.
    const off = !s.graphics.ambientBg || document.body.classList.contains('in-battle') || document.hidden;
    if (off) { if (!blank) { g.clearRect(0, 0, cv.width, cv.height); blank = true; } return; }
    blank = false;
    g.clearRect(0, 0, cv.width, cv.height);
    const target = s.graphics.particles && !s.accessibility.reduceCosmetic && s.accessibility.motion !== 'minimal' ? (t === 'fireflies' ? 70 : 46) : 0;
    // Rising motes start spread over the screen rather than all at the bottom edge.
    while (parts.length < target) { const q = spawn(t); if (t === 'knotwood' || t === 'tear' || t === 'grove') q.y = Math.random() * cv.height; parts.push(q); }
    if (parts.length > target) parts.length = target;
    const motion = document.body.classList.contains('reduced-motion') ? 0.15 : 1;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.x += p.vx * dt * motion; p.y += p.vy * dt * motion;
      if (p.sway != null) { p.sway += dt * 0.9 * motion; p.x += Math.cos(p.sway) * p.sw * dt * motion; }
      if (p.ph != null) { p.ph += dt * 1.4; p.a = 0.25 + 0.55 * Math.max(0, Math.sin(p.ph)); }
      if (p.y > cv.height + 20 || p.y < -30 || p.x > cv.width + 30 || p.x < -30) { parts[i] = spawn(t); if (t !== 'fireflies' && t !== 'tear' && t !== 'knotwood' && t !== 'grove') parts[i].y = -10; continue; }
      g.fillStyle = `rgba(${p.c},${p.a})`;
      if (p.leaf) { g.save(); g.translate(p.x, p.y); g.rotate((p.rot += dt) ); g.beginPath(); g.ellipse(0, 0, p.r * 2, p.r, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
      else { g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2); g.fill(); if (p.ph != null) { g.fillStyle = `rgba(${p.c},${p.a * 0.15})`; g.beginPath(); g.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2); g.fill(); } }
    }
  };
  cancelAnimationFrame(bgRaf);
  bgRaf = requestAnimationFrame(frame);
}
