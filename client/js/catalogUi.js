// Shop catalog pieces shared by the Shop and Profile → Customize (GDD 8.3, 8.8, 8.10): cosmetic
// previews in the place they are used, a product's details with its availability, coordinated
// collections with their owned-adjusted bundle, and equipping. Buying never equips anything:
// the player may equip at once or keep browsing.
import { el, emoji, fmt, toast, modal, raw } from './ui.js';
import * as store from './store.js';
import { spendGate } from './spendingUi.js';
import * as PG from '../../shared/progression.js';
import { getCard } from '../../shared/cards/index.js';
import * as K from '../../shared/catalog.js';
import * as L from '../../shared/liveops.js';
import { cardBack, bannerCss, frameColor, portraitIcon, titleName } from './art.js';
import { BOARD_THEMES } from './battle/render.js';
import { renderTopbar } from './shell.js';
import { sfx } from './sfx.js';
import * as gifts from './gifts.js';
import { wishButton, giftButton } from './giftUi.js';
import { availBadge, availText, dayText } from './avail.js';
import { playFinale } from './finale.js';

export const MAX_EMOTES = 6;
export const priceEl = (p) => el('span.price', p.lesser ? [emoji(PG.CURRENCY.lesser.icon), fmt(p.lesser)] : null, p.primary ? [emoji(PG.CURRENCY.primary.icon), fmt(p.primary)] : null);
export const priceText = (p) => [p.lesser ? `${fmt(p.lesser)} ${PG.CURRENCY.lesser.name}` : null, p.primary ? `${fmt(p.primary)} ${PG.CURRENCY.primary.name}` : null].filter(Boolean).join(' + ');

// ---- equipping -------------------------------------------------------------------------------
export const isEquipped = (A, u) => (u.kind === 'emote' ? (A.equipped.emotes || []).includes(u.id) : A.equipped[u.kind] === u.id);
export function equipCosmetic(u) {
  store.mutate((a) => {
    if (u.kind === 'emote') {
      const list = a.equipped.emotes || (a.equipped.emotes = []);
      const i = list.indexOf(u.id);
      if (i >= 0) list.splice(i, 1);
      else { if (list.length >= MAX_EMOTES) list.shift(); list.push(u.id); }
    } else a.equipped[u.kind] = u.id;
  });
  sfx('select');
  renderTopbar();
}

// ---- previews --------------------------------------------------------------------------------
export function boardPreview(theme, big = false) {
  const th = BOARD_THEMES[theme] || BOARD_THEMES.forest;
  const n = 13, cell = big ? 14 : 5;
  const cv = el('canvas', { width: n * cell, height: n * cell, style: { borderRadius: '8px', background: th.bg, maxWidth: '100%' } });
  const g = cv.getContext('2d');
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const arm = (x >= 4 && x <= 8) || (y >= 4 && y <= 8);
    if (!arm) continue;
    const isVoid = x >= 4 && x <= 8 && y >= 4 && y <= 8;
    g.fillStyle = (isVoid ? th.void : th.arm)[(x + y) & 1];
    g.fillRect(x * cell, y * cell, cell, cell);
  }
  return cv;
}
// The player's profile header as it would look with `eq` equipped (portraits, banners, frames, titles).
export function profilePreview(A, eq = {}) {
  const e = { ...A.equipped, ...eq };
  return el('div.profile-head.mini', { style: { background: bannerCss(e.banner) } },
    el('div.avatar', { style: { borderColor: frameColor(e.frame), borderWidth: '4px' } }, portraitIcon(e.portrait)),
    el('div.col', { style: { gap: '2px' } }, el('b', raw(A.name)), el('div.small.gold-text', titleName(e.title))));
}
// An announcer voice previews its cues locally (2.2): only this device hears them.
function announcerPreview(u, big) {
  const box = el('div.cos-prev', { style: { height: big ? '110px' : '70px', fontSize: big ? '44px' : '30px' } }, u.icon || '📣');
  if (!big) return box;
  const play = (cue) => sfx(cue, { voice: u.voice || null, cue: null });
  return el('div.col', { 'data-announcer-preview': u.id, style: { gap: '6px' } }, box,
    u.desc ? el('p.small.muted', u.desc) : null,
    el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } }, [['turn', '▶ Your turn'], ['alert', '▶ Alert'], ['victory', '▶ Victory'], ['loss', '▶ Defeat']].map(([c, l]) => el('button.btn.tiny.ghost', { 'data-preview-cue': c, onclick: () => play(c) }, l))),
    el('p.tiny.muted', 'Announcer volume: Settings → Audio. Each cue keeps its rhythm in every voice.'));
}
// Battlefield decorations: the board's corner in miniature, with the objects on the bare ground.
function decorPreview(u, big) {
  const icons = u.icons || [];
  const box = el('div.cos-prev.decor-prev', { 'data-decor-preview': u.id, style: { height: big ? '150px' : '70px', fontSize: big ? '30px' : '18px' } },
    el('div.decor-board'), ...(icons.length ? icons.map((ic, i) => el('span.decor-ic', { style: { left: `${[8, 64, 18, 72][i % 4]}%`, top: `${[10, 14, 66, 62][i % 4]}%` } }, ic)) : [el('span.tiny.muted', '—')]));
  if (!big) return box;
  return el('div.col', { style: { gap: '6px' } }, box, u.desc ? el('p.small.muted', u.desc) : null,
    el('p.tiny.muted', 'Only you see your decorations, on the empty ground beyond the battlefield\'s corners. Settings → Accessibility → Reduce cosmetic effects hides them.'));
}
// A match conclusion effect plays in its box once, and again on Replay.
function finalePreview(u, big) {
  const box = el('div.cos-prev.finale-prev', { style: { height: big ? '150px' : '70px', fontSize: big ? '44px' : '30px' } }, u.icon || '✨');
  if (!big) return box;
  const play = () => { for (const c of box.querySelectorAll('canvas')) c.remove(); playFinale(u.id, box, { duration: 2600, force: true }); };
  setTimeout(play, 60);
  return el('div.col', { style: { gap: '6px' } }, box,
    u.fx ? el('button.btn.tiny.ghost', { 'data-replay': u.id, onclick: play }, '▶ Watch again') : el('p.tiny.muted', 'Nothing plays: the results appear on their own.'));
}
export function cosPreview(u, A, big = false) {
  const h = big ? '150px' : '70px';
  if (u.kind === 'cardBack') return el('div.cos-prev', { style: { height: h } }, el('div.cardback', { style: { '--w': big ? '100px' : '46px' }, html: cardBack(u.id) }));
  if (u.kind === 'banner') return el('div.cos-prev', { style: { height: h, background: u.css } });
  if (u.kind === 'board') return el('div.cos-prev', { style: { height: h } }, boardPreview(u.theme, big));
  if (u.kind === 'menuBg') return el('div.cos-prev', { style: { height: h, background: bannerCss(u.id) } }, big ? el('span.tiny', { style: { fontSize: '12px' } }, u.name) : null);
  if (u.kind === 'frame') return el('div.cos-prev', { style: { height: h } }, el('div.avatar' + (big ? '.lg' : ''), { style: { borderColor: u.css, borderWidth: big ? '5px' : '3px' } }, portraitIcon(A.equipped.portrait)));
  if (u.kind === 'title') return el('div.cos-prev', { style: { height: h, fontFamily: 'var(--font-title)', color: 'var(--gold)', fontSize: big ? '22px' : '14px', textAlign: 'center', padding: '4px' } }, u.name);
  if (u.kind === 'finale') return finalePreview(u, big);
  if (u.kind === 'announcer') return announcerPreview(u, big);
  if (u.kind === 'decor') return decorPreview(u, big);
  return el('div.cos-prev', { style: { height: h, fontSize: big ? '64px' : '34px' } }, u.icon || '✨');
}
// How an earned cosmetic is earned, in a few words.
export function earnedText(u, A) {
  const s = u.source;
  if (s.type === 'default') return 'Free for everyone';
  if (s.type === 'level') return `Earned at player level ${s.level}`;
  if (s.type === 'quest') return 'Earned from quests';
  if (s.type === 'cardLevel') return `Earned at Level ${s.level} with ${(getCard(s.card) || {}).name || 'its card'}`;
  if (s.type === 'collection') return `Collection milestone: ${PG.collectionGoal(A, s).text.replace(/^Own/, 'own')}`;
  if (s.type === 'award') { const a = PG.awardById(s.award); return a && !(a.hidden && !(A.awards[a.id] && A.awards[a.id].tier)) ? `Earned with the ${a.name} Award` : 'Earned with an Award'; }
  return 'Earned in play';
}

// ---- product details ---------------------------------------------------------------------------
const KIND_LINE = { identity: (c) => `Identity collection · ${c.identity}`, seasonal: () => 'Seasonal collection', event: () => 'Event collection', faction: (c) => `Faction collection · ${c.faction}`, regional: (c) => `Regional collection · ${c.region}` };
// A cosmetic's details: its preview where it is used, availability, collections and actions.
export function cosmeticDialog(id, { refresh = () => {} } = {}) {
  const u = PG.unlockable(id);
  if (!u) return null;
  const key = `cos:${id}`;
  const dlg = modal({ title: u.name, body: el('div'), actions: [], cls: 'wide' });
  const body = dlg.api.body;
  const draw = () => {
    const A = store.acct();
    const own = A.unlocks.includes(id);
    const sold = u.source.type === 'shop';
    const av = L.availability(key);
    const canBuy = sold && av.onSale && !own;
    const afford = sold && PG.canAfford(A, u.source.price);
    const env = ['portrait', 'banner', 'frame', 'title'].includes(u.kind) ? profilePreview(A, { [u.kind]: id }) : cosPreview(u, A, true);
    const cols = L.collectionsOf(key);
    body.replaceChildren(el('div.col.cos-detail', { 'data-cosmetic': id },
      env,
      el('div.row', el('b', PG.UNLOCK_KINDS[u.kind] || u.kind), u.animated ? el('span.pill.tear.small', 'Animated') : null, el('span.grow'), sold ? availBadge(key) : null),
      sold ? el('p.small', availText(key)) : el('p.small', earnedText(u, A)),
      cols.length ? el('div.row.small', el('span.muted', 'Part of'), cols.map((c) => el('button.chip', { 'data-open-collection': c.id, onclick: () => { dlg.api.close(null); collectionDialog(c.id, { refresh }); } }, c.icon, ' ', c.name))) : null,
      u.kind === 'finale' ? el('p.tiny.muted', 'Plays over the results when a match ends, whether you win or lose. Settings → Accessibility → Reduce cosmetic effects turns it off.') : null,
      el('div.row',
        sold && !own ? priceEl(u.source.price) : null, el('span.grow'),
        sold && !own ? wishButton(key, { onChange: draw }) : null,
        canBuy ? giftButton(key, { label: '🎁 Give' }) : null,
        own ? (isEquipped(A, u) ? (u.kind === 'emote' ? el('button.btn', { onclick: () => { equipCosmetic(u); draw(); refresh(); } }, 'Unequip') : el('span.pill.good', '✓ Equipped'))
          : el('button.btn.gold', { 'data-equip': id, onclick: () => { equipCosmetic(u); toast(`Equipped ${u.name}`); draw(); refresh(); } }, 'Equip'))
          : canBuy ? (gifts.waiting(key) ? el('span.pill.tear', { 'data-tip': 'A friend sent you this: open it in your Mailbox' }, '🎁 In your Mailbox')
            : el('button.btn.gold', { 'data-buy-cos': id, disabled: !afford, onclick: () => buyCosmetic(u, () => { draw(); refresh(); }) }, afford ? 'Buy' : 'Not enough currency'))
            : null)));
  };
  draw();
  return dlg;
}
// Buy one cosmetic after confirming its price; it is never equipped by buying it.
export async function buyCosmetic(u, after = () => {}) {
  if (!(await spendGate(u.source.price))) return false;
  if (!(await modal({ title: 'Confirm purchase', body: el('p', `Buy ${u.name} for ${priceText(u.source.price)}?`), actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Buy', value: true, cls: 'gold' }] }))) return false;
  if (store.buyCosmetic(u.id)) { sfx('coin'); toast(`${u.name} unlocked. Equip it whenever you like.`, 'good'); after(); return true; }
  toast(L.onSale(`cos:${u.id}`) ? store.spendProblem(u.source.price) || 'Not enough currency.' : 'That item is not on sale right now.', 'bad');
  after();
  return false;
}

// ---- collections and bundles -------------------------------------------------------------------
const firstOwn = (c) => c.items.find((k) => L.schedule(k) && L.schedule(k).released === c.sched.released) || c.items[0];
export function collectionBadge(c, now = Date.now()) {
  const av = L.collectionAvailability(c, now);
  return availBadge(firstOwn(c), now, av);
}
function itemTile(i, A, onPick) {
  const u = i.p.u;
  const status = i.owned ? el('span.pill.good.small', isEquipped(A, u) ? 'Equipped' : '✓ Owned')
    : !i.p.sold ? el('span.tiny.muted', earnedText(u, A))
      : i.av.onSale ? priceEl(u.source.price) : availBadge(i.key);
  return el('button.col-item' + (i.owned ? '.owned' : ''), { 'data-col-item': u.id, onclick: () => onPick(u.id) },
    cosPreview(u, A), el('b.small', u.name), el('span.tiny.muted', PG.UNLOCK_KINDS[u.kind] || u.kind), status);
}
// A collection: its pieces, what the player owns, and the bundle of what they can still buy.
export function collectionCard(id, { refresh = () => {} } = {}) {
  const A = store.acct();
  const q = K.bundleQuote(id, A);
  if (!q) return null;
  const c = q.c;
  const n = q.buy.length;
  let foot;
  if (q.complete) foot = el('span.pill.good', '✓ Collection complete');
  else if (n >= 2) {
    const save = Math.round(q.discount * 100);
    const afford = PG.canAfford(A, q.price);
    foot = el('div.row.bundle', { 'data-bundle': id },
      el('div.col', { style: { gap: '2px' } }, el('b', `Bundle: the ${n} items you can still buy`), el('span.tiny.muted', 'The price leaves out what you own. Earned items are not sold.')),
      el('span.grow'),
      el('div.bundle-price', el('div.row', priceEl(q.price), save ? el('span.pill.good.small', `Save ${save}%`) : null), el('s.tiny.muted', { 'aria-label': `Full price ${priceText(q.full)}` }, priceText(q.full))),
      el('button.btn.gold', { 'data-buy-bundle': id, disabled: !afford, onclick: () => bundleFlow(id, refresh) }, afford ? 'Buy bundle' : 'Not enough currency'));
  } else if (n === 1) foot = el('span.small.muted', 'One item left to buy: open it to buy it on its own.');
  else if (q.av.state === 'upcoming') foot = el('span.small.muted', `On sale from ${dayText(q.av.from)}.`);
  else if (q.av.state === 'offseason') foot = el('span.small.muted', `Back on sale on ${dayText(q.av.from)}.`);
  else if (q.av.state === 'retired') foot = el('span.small.muted', 'No longer on sale.');
  else foot = el('span.small.muted', 'The rest is earned in play.');
  return el('div.collection', { 'data-collection': id },
    el('div.col-head', { style: { background: c.css } },
      el('span.col-icon', c.icon),
      el('div.grow', el('h3', c.name), el('div.small', KIND_LINE[c.kind](c))),
      collectionBadge(c)),
    el('p.small.dim', c.desc, ' ', c.kind === 'seasonal' || q.av.state !== 'permanent' ? el('span.muted', availText(firstOwn(c), Date.now(), q.av)) : null),
    el('div.col-items', q.items.map((i) => itemTile(i, A, (uid) => cosmeticDialog(uid, { refresh })))),
    el('div.row.col-foot', el('span.small', `You own ${q.owned} of ${q.items.length}`), el('div.bar', { style: { width: '120px' } }, el('i', { style: { width: `${Math.round((q.owned / q.items.length) * 100)}%` } })), el('span.grow'), foot));
}
export function collectionDialog(id, { refresh = () => {} } = {}) {
  const c = L.collection(id);
  if (!c) return null;
  const dlg = modal({ title: `${c.icon} ${c.name}`, body: el('div'), actions: [], cls: 'wide' });
  const draw = () => dlg.api.body.replaceChildren(collectionCard(id, { refresh: () => { draw(); refresh(); } }));
  draw();
  return dlg;
}
// Buy a bundle at the price shown; when it changed meanwhile, show the new one to confirm again.
export async function bundleFlow(id, refresh = () => {}) {
  const c = L.collection(id);
  let q = K.bundleQuote(id, store.acct());
  for (let i = 0; i < 3; i++) {
    if (q.buy.length < 2) { toast('There is no bundle to buy: buy the item on its own.', 'warn'); refresh(); return false; }
    if (!(await spendGate(q.price))) return false;
    const ok = await modal({ title: 'Confirm purchase', body: el('div.col',
      el('p', { style: { margin: 0 } }, `Buy ${q.buy.length} items of the ${c.name} collection for ${priceText(q.price)}?`),
      el('ul.small', q.buy.map((x) => el('li', x.p.name, ' · ', el('span.muted', PG.UNLOCK_KINDS[x.p.sub] || x.p.sub)))),
      el('p.tiny.muted', 'Items you own are left out. Nothing you have equipped changes.')),
    actions: [{ label: 'Cancel', value: false, cls: 'ghost' }, { label: 'Buy bundle', value: true, cls: 'gold' }] });
    if (!ok) return false;
    const r = store.buyBundle(id, q.price);
    if (r.ok) { sfx('coin'); toast(`${c.name}: ${r.quote.buy.length} items unlocked. Equip them whenever you like.`, 'good', 5); refresh(); return true; }
    if (r.why === 'funds') { toast(store.spendProblem(q.price) || 'Not enough currency.', 'bad'); return false; }
    if (r.why !== 'changed') break;
    q = r.quote;
    toast('The bundle changed since you opened it: check the new price.', 'warn', 4);
  }
  refresh();
  return false;
}
