// In-match utilities (GDD 17.13 / 17.17 / 17.18): the Identity roster, active Events,
// match log, chat, Activity (quests and Awards), the rules reference and the condensed
// Player Card. Each panel reads the player's own authorised view. Nothing here acts on
// the match: selecting from a panel only selects, and never commits an action.
import { el, fmt, toast, confirmBox, clear, append, timeAgo, raw, fmtTime } from '../ui.js';
import { clean } from '../profanity.js';
import * as store from '../store.js';
import * as C from '../../../shared/constants.js';
import * as PG from '../../../shared/progression.js';
import * as Q from '../../../shared/quests.js';
import { getCard } from '../../../shared/cards/index.js';
import { portraitIcon, frameColor } from '../art.js';
import { GLOSSARY } from '../cardView.js';
import * as social from '../social.js';
import * as net from '../net.js';
import * as K from '../keys.js';
import { loadRules, loadedRules, searchRules, CONTEXT, QUICK } from '../rulesRef.js';
import { t as tx } from '../i18n.js';

export const TABS = [
  { id: 'roster', icon: '🧍', label: 'Roster', key: 'roster' },
  { id: 'territory', icon: '🚩', label: 'Territory', key: 'territory' },
  { id: 'events', icon: '✨', label: 'Events', key: 'events' },
  { id: 'log', icon: '📜', label: 'Log', key: 'log' },
  { id: 'chat', icon: '💬', label: 'Chat', key: 'chat' },
  { id: 'activity', icon: '🎯', label: 'Activity', key: 'activity' },
  { id: 'reference', icon: '📘', label: 'Reference', key: 'reference' },
];
export const PINGS = [
  { kind: 'attack', label: 'Attack', icon: '⚔️', color: '#ff6b6b' },
  { kind: 'defend', label: 'Defend', icon: '🛡️', color: '#5aa9ff' },
  { kind: 'capture', label: 'Capture Lane', icon: '🚩', color: '#f6d98b' },
  { kind: 'protect', label: 'Protect Structure', icon: '🏰', color: '#5fe0a0' },
  { kind: 'move', label: 'Move here', icon: '🦶', color: '#9fe6ff' },
  { kind: 'support', label: 'Need support', icon: '🆘', color: '#ffb547' },
  { kind: 'danger', label: 'Danger', icon: '⚠️', color: '#ff4d4d' },
  { kind: 'inspect', label: 'Inspect card', icon: '🔍', color: '#c07dff' },
  { kind: 'attention', label: 'Attention', icon: '❗', color: '#ffffff' },
];
export const pingOf = (kind) => PINGS.find((p) => p.kind === kind) || PINGS[PINGS.length - 1];
export const QUICK_CHAT = ['Good luck!', 'Well played!', 'Thanks!', 'Nice move!', 'Oops!', 'Good game!'];

// ---------------------------------------------------------------------------
// Identities: status words shared by the roster, the next-Identity shortcut and hints.
// ---------------------------------------------------------------------------
export function unitStatus(V, u) {
  if (V.hasMod(u, 'stun')) return { key: 'stunned', label: 'Stunned', cls: 'bad', order: 3 };
  // Identities refresh at their controller's turn start, so between turns they are simply waiting.
  if (V.s.active !== u.owner) return V.hasMod(u, 'root') ? { key: 'rooted', label: 'Rooted', cls: 'warn', order: 2 } : { key: 'waiting', label: 'Waiting', cls: '', order: 1 };
  if (u.actState === 'done') return { key: 'finished', label: 'Finished', cls: '', order: 4 };
  if (u.actState === 'active') return { key: 'active', label: 'In progress', cls: 'gold', order: 0 };
  if (V.hasMod(u, 'root')) return { key: 'rooted', label: 'Rooted', cls: 'warn', order: 2 };
  return { key: 'ready', label: 'Ready', cls: 'good', order: 1 };
}
// Could this Identity still do something this turn? (Its own legality is checked on use.)
export function canStillAct(V, u) {
  return V.s.active === u.owner && u.actState !== 'done' && !V.hasMod(u, 'stun') && (V.curMp(u) >= V.attackCost(u) || V.apLeft(u) > 0 || u.steps > 0);
}
// Rounds until a lasting effect ends, and the condition in words.
export function expiryText(V, ex, owner) {
  if (!ex) return { short: 'lasting', long: 'Lasts until removed.' };
  if (ex.at === 'turnEnd') return { short: 'this turn', long: 'Ends at the end of this turn.' };
  if (ex.at === 'turnStart') {
    const P = V.s.players[ex.p];
    const left = Math.max(0, ex.n - P.turnsStarted);
    const who = ex.p === owner ? `${P.name}’s` : `${P.name}’s`;
    if (left <= 1) return { short: left ? '1 round' : 'ending', long: `Ends at the start of ${who} next turn.` };
    return { short: `${left} rounds`, long: `${left} rounds left: ends at the start of ${who} turn, ${left} turns from now.` };
  }
  if (ex.at === 'act') return { short: 'activation', long: 'Ends with an activation of the affected Identity.' };
  return { short: '', long: '' };
}
const titleOf = (t) => { const u = PG.unlockable(t); return u ? u.name : t || ''; };

// ---------------------------------------------------------------------------
// Roster (17.17): searchable, filterable list of controlled Identities.
// ---------------------------------------------------------------------------
export function makeRoster(B) {
  const st = { filter: 'all', lane: '', q: '', sort: 'status' };
  const search = el('input.field.small', { type: 'search', placeholder: 'Search name, faction, class…', 'aria-label': 'Search the roster', oninput: () => { st.q = search.value.trim().toLowerCase(); update(); } });
  const filters = el('div.chipset');
  const laneSel = el('select.field.small', { 'aria-label': 'Filter by Lane', onchange: () => { st.lane = laneSel.value; update(); } });
  const sortSel = el('select.field.small', { 'aria-label': 'Sort the roster', onchange: () => { st.sort = sortSel.value; update(); } },
    [['status', 'Sort: availability'], ['lane', 'Sort: Lane'], ['bp', 'Sort: lowest BP'], ['mp', 'Sort: most MP']].map(([v, l]) => el('option', { value: v }, l)));
  const head = el('div.util-head');
  const list = el('div.roster-list');
  const root = el('div.util-roster', head, el('div.row.util-controls', search), el('div.row.util-controls', filters, laneSel, sortSel), list);
  function update() {
    const V = B.V;
    if (!V) return;
    const groups = [];
    if (B.spectator) for (const P of V.s.players) groups.push({ title: P.name, p: P.idx, units: V.unitsOf(P.idx) });
    else {
      groups.push({ title: 'Your Identities', p: B.me, units: V.unitsOf(B.me), mine: true });
      for (const P of V.s.players) if (P.idx !== B.me && V.allied(P.idx, B.me)) groups.push({ title: `${P.name} · teammate`, p: P.idx, units: V.unitsOf(P.idx) });
    }
    const all = groups.flatMap((g) => g.units);
    const mineTurn = B.myTurn();
    const avail = (u) => canStillAct(V, u);
    // header: counts and next available
    const mine = groups[0] && groups[0].mine ? groups[0].units : [];
    const ready = mine.filter(avail).length;
    append(clear(head), [
      el('span.small', B.spectator ? `${all.length} Identities on the battlefield` : `${mine.length} Identit${mine.length === 1 ? 'y' : 'ies'} · ${mineTurn ? `${ready} can still act` : 'waiting for your turn'}`),
      !B.spectator ? el('button.btn.tiny' + (mineTurn && ready ? '.gold' : '.ghost'), { disabled: mineTurn ? !ready : !mine.length, onclick: () => B.nextReady(1), 'data-tip': K.tip(mineTurn ? 'Select the next Identity that can still act. It is not activated until you act with it.' : 'Look at your Identities one by one.', 'next') }, mineTurn ? 'Next available ▸' : 'Next ▸') : null]);
    // filter chips
    const done = (u) => unitStatus(V, u).key === 'finished';
    const counts = { all: all.length, available: all.filter(avail).length, finished: all.filter(done).length };
    append(clear(filters), [['all', 'All'], ['available', 'Can act'], ['finished', 'Finished']].map(([k, l]) => el('button.chip' + (st.filter === k ? '.on' : ''), { onclick: () => { st.filter = k; update(); } }, `${tx(l)} ${counts[k]}`)));
    // lanes present
    const lanes = [...new Set(all.map((u) => V.laneOf(u) || 'void'))];
    if (st.lane && !lanes.includes(st.lane)) st.lane = '';
    append(clear(laneSel), [el('option', { value: '' }, 'All Lanes'), ...lanes.map((l) => el('option', { value: l, selected: st.lane === l }, l === 'void' ? 'The Void' : V.laneName(l)))]);
    // rows
    const keep = (u) => {
      if (st.filter === 'available' && !avail(u)) return false;
      if (st.filter === 'finished' && !done(u)) return false;
      if (st.lane && (V.laneOf(u) || 'void') !== st.lane) return false;
      if (st.q) { const d = getCard(u.cardId); if (!`${d.name} ${d.faction || ''} ${d.cls || ''} ${(d.archetypes || []).join(' ')}`.toLowerCase().includes(st.q)) return false; }
      return true;
    };
    const order = (a, b) => {
      if (st.sort === 'lane') return String(V.laneOf(a)).localeCompare(String(V.laneOf(b))) || a.y - b.y || a.x - b.x;
      if (st.sort === 'bp') return V.curBp(a) / Math.max(1, V.maxBp(a)) - V.curBp(b) / Math.max(1, V.maxBp(b));
      if (st.sort === 'mp') return V.curMp(b) - V.curMp(a);
      return (avail(b) - avail(a)) || unitStatus(V, a).order - unitStatus(V, b).order || String(V.laneOf(a)).localeCompare(String(V.laneOf(b)));
    };
    const sel = (B.sel && B.sel.unit) || (B.inspect && B.inspect.u);
    const out = [];
    for (const g of groups) {
      const units = g.units.filter(keep).sort(order);
      if (groups.length > 1) out.push(el('div.roster-group', { style: { color: B.view.colorOf(g.p) } }, g.title));
      if (!units.length) { out.push(el('div.tiny.muted', { style: { padding: '4px 2px' } }, g.units.length ? 'None match these filters.' : 'None on the battlefield.')); continue; }
      for (const u of units) out.push(rosterRow(B, u, u.iid === sel));
    }
    const top = list.scrollTop;
    append(clear(list), out);
    list.scrollTop = top;
  }
  return { el: root, update, focus: () => search.focus() };
}
function rosterRow(B, u, on) {
  const V = B.V, d = getCard(u.cardId), st = unitStatus(V, u);
  const bp = V.curBp(u), max = Math.max(1, V.maxBp(u));
  const conds = (u.mods || []).filter((m) => m.label);
  const att = [];
  if (u.eq && V.s.inst[u.eq]) att.push('🛡 ' + getCard(V.s.inst[u.eq].cardId).name);
  if (u.cons && V.s.inst[u.cons]) att.push('🧪 ' + getCard(V.s.inst[u.cons].cardId).name);
  const lane = V.laneOf(u);
  const tip = [`<b>${V.cname(u)}</b> · ${st.label}`, `BP ${fmt(bp)}/${fmt(max)} · MP ${V.curMp(u)}/${V.stat(u, 'mp')} · AP ${V.apLeft(u)}/${V.stat(u, 'ap')} · RP ${V.stat(u, 'rp')}`,
    lane ? V.laneName(lane) : 'The Void', u.house ? 'Housed' : u.token ? 'Token' : '', ...att, ...conds.slice(0, 6).map((m) => (m.bad ? '▼ ' : '▲ ') + m.label)].filter(Boolean).join('<br>');
  return el('button.roster-row' + (on ? '.on' : '') + (canStillAct(V, u) ? '' : '.dim'), { 'data-unit': u.iid, 'data-tip': tip, onclick: () => B.locateUnit(u.iid, true) },
    el('span.r-emoji', d.emoji),
    el('span.r-main', el('b', V.cname(u)), el('span.tiny.muted', `${lane ? V.laneName(lane).replace(' Lane', '') : 'Void'}${u.house ? ' · 🏠' : ''}${att.length ? ' · ' + att.map((a) => a.slice(0, 2)).join('') : ''}${conds.length ? ` · ${conds.length} effect${conds.length > 1 ? 's' : ''}` : ''}`)),
    el('span.r-nums', el('span.r-bar', el('i', { style: { width: `${Math.round((bp / max) * 100)}%`, background: bp / max < 0.34 ? 'var(--bad)' : bp / max < 0.67 ? 'var(--warn)' : 'var(--good)' } })), el('span.tiny', `MP ${V.curMp(u)} · AP ${V.apLeft(u)}`)),
    el('span.pill.small' + (st.cls ? '.' + st.cls : ''), st.label));
}

// ---------------------------------------------------------------------------
// Territory (17.6 / 17.17): every Lane with its controller, Zone, Structure, housing,
// destruction and rebuilding status and capture readiness, plus unhoused Identities.
// Everything here is public; selecting an entry only locates it.
// ---------------------------------------------------------------------------
// Player symbols go with colours so ownership never depends on colour alone (17.3).
export const PLAYER_SYMBOLS = ['●', '■', '▲', '◆'];
export const symbolOf = (p) => (p == null ? '○' : PLAYER_SYMBOLS[p % PLAYER_SYMBOLS.length]);
// Rebuilding protection is current until the defender has completed their full rebuilding turn,
// from the authoritative turn count rather than a countdown (17.5).
export function protectionActive(V, lane) {
  const pr = lane && lane.protect;
  return !!(pr && V.s.players[pr.defender] && V.s.players[pr.defender].alive && V.s.players[pr.defender].turnsCompleted < pr.untilCompleted);
}
// A Lane's status for one player: what it is, who holds it, and whether they could claim or
// capture it now (with the engine's own reason when not).
export function laneStatus(V, id, me) {
  const L = V.s.lanes[id];
  const st = L.struct ? V.struct(L.struct) : null;
  const owner = L.zone ? L.zone.owner : null;
  const chk = me != null && V.s.players[me] && V.s.players[me].alive !== false ? V.zoneCheck(me, id) : null;
  return {
    id, L, owner, st, home: L.homeOf,
    zone: L.zone ? getCard(L.zone.cardId) : null,
    protect: protectionActive(V, L),
    destroyed: L.destroyedTurn != null && !st ? L.destroyedTurn : null,
    ruins: !!(L.ruins && L.site && !st), contest: L.ruins && !st ? L.contest || null : null,
    occupiers: L.ruins && !st && V.occupiers ? V.occupiers(id) : [],
    due: !!(L.ruins && L.contest && V.s.players[L.contest.defender] && V.s.players[L.contest.defender].turnsCompleted >= L.contest.need),
    housed: st ? V.housed(st).length : 0, cap: st ? V.capacity(st) : 0,
    ready: !!(chk && chk.ok), capture: !!(chk && chk.ok && chk.capture), why: chk && !chk.ok ? chk.msg : null, whyCode: chk && !chk.ok ? chk.code : null,
    mine: V.unitsInLane(id).filter((u) => u.owner === me).length, others: V.unitsInLane(id).filter((u) => u.owner !== me).length,
  };
}
// What the Ruins of a Lane mean for this player right now (Phase 2.2), as panel lines.
export function ruinsLines(V, r, me) {
  if (!r.ruins) return [];
  const out = [], c = r.contest;
  const mineDef = me != null && r.owner != null && (r.owner === me || V.allied(r.owner, me));
  if (c) {
    out.push(el('div.small.warn', c.p === me ? `⚔ Contested since turn ${c.since}: you occupy the Ruins.` : `⚔ Contested since turn ${c.since}: ${V.pname(c.p)} occupies the Ruins.`));
    out.push(el('div.tiny.muted', 'Nobody can build in this Lane while it is Contested.'));
    if (c.multi) out.push(el('div.small', 'Several rivals occupy the Ruins: nothing expires and nobody rebuilds until only one attacker is left, who then starts a fresh attempt.'));
    else if (r.due) out.push(el('div.small.bad', c.p === me ? 'The defender’s full turn is over: if you still hold the Ruins when your next turn starts, the Lane becomes unclaimed and its Zone is discarded. Claim it with a Zone card.'
      : c.defender === me ? 'Your full turn to clear them is over: if they are still held when the attacker’s next turn starts, the Lane becomes unclaimed and your Zone is discarded.'
        : 'The defender’s full turn is over: if the Ruins are still held when the attacker’s next turn starts, the Lane becomes unclaimed.'));
    else out.push(el('div.small', c.defender === me ? 'You have until the end of your next full turn to clear every occupier.' : `${V.pname(c.defender)} has until the end of their next full turn to clear every occupier.`));
    if (mineDef) out.push(el('div.tiny.muted', 'Defeat every occupier, push it away or force it to retreat. Standing beside one does not cancel the occupation. Once they are clear, rebuild on the site in your Main Phase.'));
  } else if (mineDef) out.push(el('div.small', 'The Ruins are clear: rebuild on the site in your Main Phase. If you leave them, an enemy Identity on or beside them starts an occupation.'));
  else if (me != null && r.owner != null) out.push(el('div.small', '🚩 Stand an Identity on the Ruins or one tile from them, in this Lane, and keep one there through the defender’s next full turn: when your next turn starts the Lane becomes unclaimed and its Zone is discarded. Then claim it with a Zone card.'));
  return out;
}
export function makeTerritory(B) {
  const st = { filter: 'all' };
  const head = el('div.util-head');
  const chips = el('div.chipset');
  const list = el('div.roster-list.terr-list');
  const root = el('div.util-territory', head, el('div.row.util-controls', chips), list);
  function update() {
    const V = B.V;
    if (!V) return;
    const me = B.spectator ? null : B.me;
    const rows = V.laneIds().map((id) => laneStatus(V, id, me));
    const mineL = rows.filter((r) => r.owner != null && me != null && (r.owner === me || V.allied(r.owner, me)));
    const ready = rows.filter((r) => r.ready && r.owner !== me);
    const unhoused = me == null ? [] : V.unitsOf(me).filter((u) => !u.token && !u.house);
    const structs = me == null ? [] : V.structsOf(me);
    const used = structs.reduce((n, x) => n + V.housed(x).length, 0), cap = structs.reduce((n, x) => n + V.capacity(x), 0);
    append(clear(head), [el('span.small', me == null ? `${rows.filter((r) => r.owner != null).length} of ${rows.length} Lanes claimed` : `You control ${rows.filter((r) => r.owner === me).length} Lane${rows.filter((r) => r.owner === me).length === 1 ? '' : 's'} · ${structs.length} Structure${structs.length === 1 ? '' : 's'} · Housing ${used}/${cap}${unhoused.length ? ` · ${unhoused.length} unhoused` : ''}`)]);
    const counts = { all: rows.length, ours: mineL.length, foe: rows.filter((r) => r.owner != null && !mineL.includes(r)).length, open: rows.filter((r) => r.owner == null).length, ready: ready.length };
    const F = [['all', 'All'], ...(me != null ? [['ours', 'Held by you'], ['foe', 'Opposing'], ['open', 'Unclaimed'], ['ready', 'Ready to claim']] : [['open', 'Unclaimed']])];
    append(clear(chips), F.map(([k, l]) => el('button.chip' + (st.filter === k ? '.on' : ''), { 'data-terr-filter': k, onclick: () => { st.filter = k; update(); } }, `${tx(l)} ${counts[k]}`)));
    const keep = (r) => st.filter === 'all' || (st.filter === 'ours' ? mineL.includes(r) : st.filter === 'foe' ? r.owner != null && !mineL.includes(r) : st.filter === 'open' ? r.owner == null : r.ready && r.owner !== me);
    const out = rows.filter(keep).map((r) => terrRow(B, r, me));
    if (!out.length) out.push(el('div.tiny.muted', { style: { padding: '4px 2px' } }, 'None match this filter.'));
    if (unhoused.length) {
      out.push(el('div.roster-group', 'Unhoused Identities'));
      out.push(el('p.tiny.muted', 'They stay in play. When a Structure is built or a slot opens, they are rehoused automatically before any new summon.'));
      for (const u of unhoused) out.push(el('button.roster-row', { 'data-unit': u.iid, onclick: () => B.locateUnit(u.iid, true) }, el('span.r-emoji', getCard(u.cardId).emoji), el('span.r-main', el('b', V.cname(u)), el('span.tiny.muted', V.laneOf(u) ? V.laneName(V.laneOf(u)) : 'The Void')), el('span.pill.small.warn', 'Unhoused')));
    }
    const top = list.scrollTop;
    append(clear(list), out);
    list.scrollTop = top;
  }
  return { el: root, update };
}
function terrRow(B, r, me) {
  const V = B.V;
  const who = r.owner == null ? 'Unclaimed' : r.owner === me ? 'You' : V.pname(r.owner) + (me != null && V.allied(r.owner, me) ? ' · teammate' : '');
  const pills = [];
  if (r.protect) pills.push(el('span.pill.small.tear', { 'data-tip': 'The defender gets a full turn to rebuild before this Lane can be captured.' }, '🛡 Rebuilding protection'));
  if (r.ruins) pills.push(el('span.pill.small.bad', { 'data-tip': `Its Structure was destroyed on turn ${r.destroyed}. An enemy Identity on or beside the Ruins occupies them.` }, '🏚️ Ruins'));
  else if (r.destroyed != null) pills.push(el('span.pill.small.bad', { 'data-tip': `Its Structure was destroyed on turn ${r.destroyed}.` }, '💥 Structure destroyed'));
  if (r.contest) pills.push(el('span.pill.small.warn', { 'data-tip': r.due ? 'The defender’s full turn is over: if the Ruins are still held, the Lane becomes unclaimed at the start of the attacker’s next turn.' : 'The defender has until the end of their next full turn to clear the Ruins.' }, r.contest.p === me ? (r.due ? '🚩 Unclaimed at your next turn' : '🚩 You hold the Ruins') : r.contest.defender === me ? (r.due ? '⚠ Lost at their next turn' : '⚠ Your Ruins are occupied') : `⚔ Contested by ${V.pname(r.contest.p)}`));
  else if (r.ready && r.owner !== me) pills.push(el('span.pill.small.gold', r.capture ? '🚩 You can capture' : '🚩 You can claim'));
  else if (r.why && r.owner !== me && !(me != null && r.owner != null && V.allied(r.owner, me))) pills.push(el('span.pill.small', { 'data-tip': r.why }, r.whyCode === 'presence' ? 'Needs your Identity here' : r.whyCode === 'structure' ? 'Structure standing' : r.whyCode === 'rebuilding' ? 'Protected' : 'Not capturable now'));
  const home = r.home != null && r.home !== r.owner ? (r.home === me ? 'Your Home Lane' : `${V.pname(r.home)}’s Home Lane`) : r.home != null ? 'Home Lane' : null;
  return el('button.roster-row.terr-row' + (r.owner === me ? '' : r.owner == null ? '.dim' : ''), { 'data-lane': r.id, onclick: () => B.locateLane(r.id) },
    el('span.r-emoji', { style: { color: B.view.colorOf(r.owner) }, 'aria-hidden': 'true' }, symbolOf(r.owner)),
    el('span.r-main', el('b', V.laneName(r.id)), el('span.tiny', { style: { color: B.view.colorOf(r.owner) } }, `${symbolOf(r.owner)} ${tx(who)}`),
      el('span.tiny.muted', [r.zone ? `${r.zone.emoji} ${r.zone.name}` : 'No Zone', r.st ? `${getCard(r.st.cardId).name} · BP ${fmt(V.curBp(r.st))}/${fmt(V.maxBp(r.st))} · 🏠 ${r.housed}/${r.cap}` : 'No Structure', home].filter(Boolean).join(' · ')),
      pills.length ? el('span.row.terr-pills', pills) : null),
    el('span.r-nums.tiny', me != null ? `🧍 ${r.mine} · ⚔ ${r.others}` : `🧍 ${r.mine + r.others}`));
}

// ---------------------------------------------------------------------------
// Active Events (17.17): lasting Events with duration and expiry, plus protections.
// ---------------------------------------------------------------------------
export function makeEvents(B) {
  const root = el('div.util-events');
  function update() {
    const V = B.V;
    if (!V) return;
    const evs = V.s.events || [];
    const prot = V.s.players.flatMap((P) => (P.survival || []).map((sv) => ({ P, sv })));
    append(clear(root), [
      el('p.tiny.muted', 'Events that stay in play change the rules for everyone until they end. Select one to read the full card.'),
      evs.length ? evs.map((ev) => {
        const d = getCard(ev.cardId);
        const ex = expiryText(V, ev.expire, ev.owner);
        return el('button.event-row', { onclick: () => B.inspectCardId(d.id), 'data-tip': `<b>${d.name}</b><br>${ex.long}` },
          el('span.r-emoji', d.emoji),
          el('span.r-main', el('b', d.name), el('span.tiny', { style: { color: B.view.colorOf(ev.owner) } }, `Played by ${V.pname(ev.owner)} on turn ${ev.since}`)),
          el('span.pill.small.tear', ex.short), el('span.tiny.muted.r-long', ex.long));
      }) : el('div.empty', el('span.big', '🌤'), 'No lasting Events are in play.'),
      prot.length ? el('div.roster-group', 'Protections') : null,
      prot.map(({ P, sv }) => el('div.event-row.static', el('span.r-emoji', '🛡'), el('span.r-main', el('b', sv.name || 'Protection'), el('span.tiny', { style: { color: B.view.colorOf(P.idx) } }, `${P.name} cannot be eliminated`)), el('span.tiny.muted.r-long', expiryText(V, sv.expire, P.idx).long)))]);
  }
  return { el: root, update };
}
// Compact chips for the top bar.
export function eventChips(B) {
  const V = B.V;
  const evs = (V && V.s.events) || [];
  if (!evs.length || !store.settings().interface.eventChips) return null;
  return el('div.b-events', evs.map((ev) => {
    const d = getCard(ev.cardId), ex = expiryText(V, ev.expire, ev.owner);
    return el('button.ev-chip', { style: { '--pc': B.view.colorOf(ev.owner) }, onclick: () => B.openUtil('events'), oncontextmenu: (e) => { e.preventDefault(); B.inspectCardId(d.id); }, 'data-tip': `<b>${d.name}</b> · ${V.pname(ev.owner)}<br>${ex.long}<br><i>Select for all Events; right-click for the card.</i>` },
      el('span.emoji', d.emoji), el('span', d.name), el('b', ex.short));
  }));
}

// ---------------------------------------------------------------------------
// Match log
// ---------------------------------------------------------------------------
export function makeLog(B) {
  const st = { q: '', kind: '', open: new Set() };
  const search = el('input.field.small', { type: 'search', placeholder: 'Search the log…', 'aria-label': 'Search the match log', oninput: () => { st.q = search.value.trim().toLowerCase(); update(true); } });
  // Filters (17.14): All, Combat, Cards, Movement and Territory. Turn headings stay with All.
  const kinds = el('select.field.small', { 'aria-label': 'Filter the log', onchange: () => { st.kind = kinds.value; update(true); } },
    LOG_FILTERS.map(([v, l]) => el('option', { value: v }, l)));
  const list = el('div.log-list');
  const root = el('div.util-log', el('div.row.util-controls', search, kinds), list);
  const kindOk = (k) => !st.kind || (LOG_KINDS[st.kind] || [st.kind]).includes(k);
  // Settings → Interface → Match log: Collapsed shows one line per turn; a turn opens on
  // click, the current turn stays open, and a search or filter opens every turn it matches.
  const opened = new Set(), shut = new Set();
  function update(force) {
    const V = B.V;
    if (!V) return;
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    const lines = V.s.log.filter((l) => kindOk(l.kind) && (!st.q || l.text.toLowerCase().includes(st.q))).slice(-200);
    const I = store.settings().interface;
    const row = (l) => logRow(B, l, I.showLogTimes, st);
    if (!lines.length) append(clear(list), [el('div.tiny.muted', 'Nothing matches.')]);
    else if (I.logDetail !== 'collapsed') append(clear(list), lines.map(row));
    else {
      const groups = [];
      for (const l of lines) { const g = groups[groups.length - 1]; if (g && g.turn === l.turn) g.lines.push(l); else groups.push({ turn: l.turn, lines: [l] }); }
      const last = V.s.turn, filtering = !!(st.q || st.kind);
      append(clear(list), groups.map((g) => {
        const head = g.lines.find((l) => l.kind === 'turn') || null;
        const rest = g.lines.filter((l) => l !== head);
        const count = (ks) => rest.filter((l) => ks.includes(l.kind)).length;
        const facts = [[count(['combat']), '⚔'], [count(['card', 'response', 'ability', 'summon']), '🃏'], [count(['move']), '🦶'], [count(['territory']), '🚩'], [count(['elim', 'over']), '☠']].filter(([n]) => n).map(([n, ic]) => `${ic}${n}`).join(' ');
        const open = filtering || (opened.has(g.turn) ? true : shut.has(g.turn) ? false : g.turn === last);
        const d = el('details.log-group', { open });
        const sum = el('summary', { onclick: () => { const willOpen = !d.open; (willOpen ? opened : shut).add(g.turn); (willOpen ? shut : opened).delete(g.turn); } },
          el('span.grow', head ? head.text.replace(/^—\s*|\s*—$/g, '') : g.turn ? `Turn ${g.turn}` : 'Match setup'), facts ? el('span.tiny.muted', facts) : null);
        append(d, [sum, rest.length ? rest.map(row) : el('div.tiny.muted', 'Nothing else happened.')]);
        return d;
      }));
    }
    if (atBottom || force) list.scrollTop = list.scrollHeight;
  }
  return { el: root, update, focus: () => search.focus() };
}

export const LOG_FILTERS = [['', 'All'], ['combat', 'Combat'], ['card', 'Cards'], ['move', 'Movement'], ['territory', 'Territory']];
export const LOG_KINDS = { combat: ['combat', 'damage', 'defeat', 'destroy', 'heal'], card: ['card', 'response', 'ability', 'summon', 'event'], move: ['move'], territory: ['territory'] };
// A log entry's own explanation (17.14): source, targets, cost, printed value, each
// modifier and the confirmed result. Only what the entry recorded when it happened, which
// was public then; hidden cards never appear because the engine never logs them.
export function logDetails(V, l) {
  const d = l.d;
  if (!d) return [];
  const name = (r) => { if (!r) return null; const e = V.entityRef(r); return e ? V.cname(e) : null; };
  const lines = [];
  const src = name(d.src) || (d.card ? (getCard(d.card) || {}).name : null);
  if (src) lines.push(['Source', src + (d.src && !V.entityRef(d.src) ? ' (' + tx('no longer on the battlefield') + ')' : '')]);
  const tg = [d.tgt, ...(d.targets || [])].filter(Boolean).map((r) => (r.lane ? V.laneName(r.lane) : r.x != null && r.u == null && r.s == null ? `(${r.x}, ${r.y})` : name(r) || tx('gone')));
  if (tg.length) lines.push(['Targets', tg.join(', ')]);
  if (d.cost != null && d.unit) lines.push(['Cost', `${d.cost} ${d.unit}`]);
  if (d.from && d.to) lines.push(['Route', `(${d.from.x}, ${d.from.y}) → (${d.to.x}, ${d.to.y})${d.path ? ` · ${d.path.length} AP` : ''}`]);
  else if (d.at) lines.push(['Tile', `(${d.at.x}, ${d.at.y})`]);
  if (d.lane) lines.push(['Lane', V.laneName(d.lane)]);
  if (d.base != null) lines.push(['Printed SP', fmt(d.base)]);
  for (const m of d.mods || []) lines.push(['Modifier', `${m.label} ${m.n ? (m.n > 0 ? '+' : '') + fmt(m.n) : ''}${m.pct ? ` ${m.pct > 0 ? '+' : ''}${m.pct}%` : ''}`]);
  if (d.amount != null) lines.push(['Attack damage', fmt(d.amount)]);
  if (d.dealt != null) lines.push(['Result', d.dealt < d.amount ? `${fmt(d.dealt)} dealt (${fmt(d.amount - d.dealt)} prevented); ${fmt(d.bp)} BP left` : `${fmt(d.dealt)} dealt; ${fmt(d.bp)} BP left`]);
  if (d.back != null) lines.push(['Retaliation', `${fmt(d.back)} back; ${fmt(d.backBp)} BP left`]);
  return lines;
}
function logRow(B, l, times, st) {
  const V = B.V, lines = logDetails(V, l);
  const where = B.logTarget(l);
  const text = el('button.log-text', { 'data-log': l.n, disabled: !where, 'data-tip': where ? tx(where.gone ? 'Show where it was' : 'Locate it on the battlefield') : null, onclick: () => B.locateLog(l) }, times ? el('span.tiny.muted', `T${l.turn} `) : null, l.text);
  if (!lines.length) return el('div.log-' + l.kind, text);
  const open = st.open.has(l.n);
  const box = el('div.log-detail', { hidden: !open }, lines.map(([k, v]) => el('div', el('span.muted', k + ':'), ' ', v)));
  const tog = el('button.log-more', { 'aria-expanded': String(open), 'aria-label': 'Explain', 'data-tip': 'Explain', onclick: () => { const o = box.hidden; box.hidden = !o; tog.setAttribute('aria-expanded', String(o)); if (o) st.open.add(l.n); else st.open.delete(l.n); } }, 'ⓘ');
  return el('div.log-' + l.kind, el('div.row.nowrap.log-line', text, tog), box);
}

// ---------------------------------------------------------------------------
// Chat (17.18): All and Team channels in online matches; quick phrases; system lines for
// pings and emotes. Offline the other seats are computer-controlled and do not read chat.
// ---------------------------------------------------------------------------
export function chatChannels(B) {
  if (B.host.watching && !B.replay) return ['spectators']; // spectators talk among themselves only
  if (B.spectator || B.host.local) return [];
  const out = [];
  if (B.setup.mode !== 'competitive' && B.setup.mode !== 'tournament') out.push('all');
  if (B.V && B.V.s.format === '2v2') out.push('team');
  return out;
}
export function makeChat(B) {
  const st = { channel: null };
  const list = el('div.chat-list', { 'aria-live': 'polite' });
  const input = el('input.field', { maxlength: 200, 'aria-label': 'Chat message', onkeydown: (e) => {
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); input.blur(); }
  } });
  const chan = el('div.chipset');
  const sendBtn = el('button.btn.small', { onclick: () => send() }, 'Send');
  const quick = el('div.chipset.chat-quick');
  const note = el('p.tiny.muted');
  const root = el('div.util-chat', list, el('div.row.util-controls.nowrap', chan, input, sendBtn), quick, note);
  function send(text = input.value) {
    if (!st.channel) return;
    if (B.sendChat(text, st.channel)) input.value = '';
  }
  function update() {
    const chans = chatChannels(B);
    if (!chans.includes(st.channel)) st.channel = chans.includes('team') && B.V && B.V.s.format === '2v2' && (B.setup.mode === 'competitive' || B.setup.mode === 'tournament') ? 'team' : chans[0] || null;
    const can = !!st.channel;
    append(clear(chan), chans.length > 1 ? chans.map((c) => el('button.chip' + (st.channel === c ? '.on' : ''), { onclick: () => { st.channel = c; update(); input.focus(); } }, c === 'team' ? '👥 Team' : '🌐 All')) : []);
    input.disabled = !can; sendBtn.disabled = !can;
    input.placeholder = tx(can ? (st.channel === 'spectators' ? 'Message the other spectators…' : st.channel === 'team' ? 'Message your team…' : 'Message everyone…') : 'Chat is not available in this match');
    append(clear(quick), can ? QUICK_CHAT.map((t) => el('button.chip', { onclick: () => send(t) }, t)) : []);
    const S = store.settings().social;
    note.textContent = (B.host.watching ? ['Spectators chat among themselves: players never see these messages, and nothing is stored.']
      : B.spectator ? ['Spectators do not take part in the match chat.']
      : B.host.local ? ['Computer-controlled players do not read chat. Online matches deliver messages to the other players; pings and emotes appear here.']
        : [B.setup.mode === 'competitive' ? 'Competitive matches allow team chat only.' : B.setup.mode === 'tournament' ? 'Tournament matches allow team chat only.' : '', 'Messages are not stored. Mute a player from their Player Card (select their portrait).',
          S.matchChat !== 'all' ? `Incoming chat: ${S.matchChat === 'team' ? 'team only' : 'off'} (Settings → Social).` : '']).filter(Boolean).map((x) => tx(x)).join(' ');
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    const V = B.V;
    append(clear(list), B.chat.length ? B.chat.map((m) => {
      if (m.system) return el('div.chat-line.sys', el('span.tiny.muted', fmtTime(m.at) + ' '), m.text);
      if (m.spect) return el('div.chat-line' + (m.mine ? '.me' : ''), el('span.tiny.muted', fmtTime(m.at) + ' '), el('span.pill.small', '👁'), ' ', el('b', raw(m.mine ? store.acct().name : m.name || 'Spectator')), ': ', el('span', raw(m.mine ? m.text : clean(m.text))));
      const P = V && V.s.players[m.from];
      return el('div.chat-line' + (m.from === B.me ? '.me' : ''), el('span.tiny.muted', fmtTime(m.at) + ' '),
        m.channel === 'team' ? el('span.pill.small', 'Team') : null, ' ',
        el('b', { style: { color: B.view.colorOf(m.from) } }, P ? raw(P.name) : 'Player'), ': ', el('span', raw(m.from === B.me ? m.text : clean(m.text))));
    }) : [el('div.tiny.muted', { style: { padding: '6px 2px' } }, 'No messages yet.')]);
    if (atBottom) list.scrollTop = list.scrollHeight;
  }
  return { el: root, update, focus: () => { if (!input.disabled) input.focus(); } };
}

// ---------------------------------------------------------------------------
// Activity (17.18): quest progress, tracked Awards and recent accomplishments. Confirmed
// progress is shown as saved; this match's contribution is marked pending until it ends.
// ---------------------------------------------------------------------------
const STAT_OF = { summons: 'summons', builds: 'builds', zones: 'zones', kills: 'kills', damage: 'dmgDealt', healed: 'healed', actions: 'actions', events: 'events', equips: 'equips', consumables: 'consumables', retaliations: 'retaliations', tiles: 'tiles', structKills: 'structKills', captures: 'captures', abilities: 'abilities' };
export function pendingFor(B, counter) {
  const V = B.V;
  if (!V || B.spectator || B.me == null || !B.setup.eligible) return { n: 0, note: '' };
  const st = V.s.stats && V.s.stats[B.me];
  if (counter === 'matches' || counter === 'matches_' + V.s.format || counter === 'region_knotwood') return { n: 1, note: 'when this match ends' };
  if (counter === 'wins' || counter === 'wins_' + V.s.format) return { n: 1, note: 'if you win' };
  if (!st) return { n: 0, note: '' };
  if (counter === 'tactics') return { n: st.actions + st.events, note: 'pending' };
  if (STAT_OF[counter]) return { n: st[STAT_OF[counter]] || 0, note: 'pending' };
  return { n: 0, note: '' };
}
// The facts quests read from this match so far (shared/quests.js matchFacts).
function liveFacts(B) {
  const V = B.V;
  if (!V || B.spectator || B.me == null || !V.s || !V.s.stats) return null;
  try {
    const st = B.setup;
    const deckList = st.players && st.players[B.me] ? st.players[B.me].deck.map((x) => (typeof x === 'string' ? x : x.id)) : null;
    return Q.matchFacts(PG.summarizeMatch(V, B.me, { mode: st.mode, eligible: !!st.eligible, quest: st.quest || null, loan: !!st.loan, experiment: st.experiment || null, deckList }));
  } catch { return null; }
}
export function makeActivity(B) {
  const root = el('div.util-activity');
  function bar(have, pend, need) {
    const a = Math.min(100, (have / Math.max(1, need)) * 100), b = Math.min(100 - a, (pend / Math.max(1, need)) * 100);
    return el('div.act-bar', el('i.have', { style: { width: a + '%' } }), el('i.pend', { style: { width: b + '%' } }));
  }
  function update() {
    const A = store.acct();
    const S = Q.ensureState(A);
    const pins = new Set(S.pinned);
    const F = liveFacts(B);
    const board = S.boards.find((b) => b.key === S.weekKey);
    const order = ['daily', 'weekly', 'seasonal', 'bingo', 'expedition', 'investigation', 'fragment', 'campaign'];
    const routine = new Set(['daily', 'weekly', 'seasonal']);
    // What this match would add if it ended now (13.5: precise progress, confirmed at the end).
    // Bingo squares and the steps of the seasonal formats show when this match moves them or
    // they are pinned.
    const rows = [...S.daily, ...S.weekly, ...S.seasonal, ...(board ? board.squares : []), ...Q.seasonQuests(S)].filter((q) => !q.done)
      .map((q) => ({ q, p: Q.templateById(q.tpl) ? (F ? Q.preview(q, F) : { n: 0, note: '' }) : pendingFor(B, q.counter) }))
      .filter(({ q, p }) => routine.has(q.kind) || p.n > 0 || pins.has(q.uid))
      .sort((a, b) => (pins.has(b.q.uid) - pins.has(a.q.uid)) || ((b.p.n > 0) - (a.p.n > 0)) || order.indexOf(a.q.kind) - order.indexOf(b.q.kind));
    const doneCount = Q.listAll(S).filter((q) => q.done && q.kind !== 'bingo').length;
    const meter = PG.awardMeter(A);
    const tracked = (A.tracked || []).map(PG.awardById).filter(Boolean);
    const recent = Object.entries(A.awards || {}).flatMap(([id, s]) => (s.at || []).map((t, i) => ({ id, tier: i + 1, t }))).sort((a, b) => b.t - a.t).slice(0, 4);
    const eligible = B.setup.eligible && !B.spectator;
    const mode = B.setup.mode;
    const KIND = { daily: ['Daily', ''], weekly: ['Weekly', '.gold'], seasonal: ['Season', '.tear'], bingo: ['Bingo', '.tear'], expedition: ['Expedition', '.tear'], investigation: ['Hunt', '.tear'], fragment: ['Fragment', '.tear'], campaign: ['Campaign', '.tear'] };
    append(clear(root), [
      el('p.tiny' + (eligible || (!B.spectator && (mode === 'quest' || mode === 'experimental')) ? '.good-text' : '.muted'),
        B.spectator ? 'Spectating: quest progress is not affected.'
          : mode === 'quest' ? '📜 This quest battle counts toward its own quest only. Progress from it is confirmed when it ends.'
            : mode === 'experimental' ? '🧪 This experiment counts toward experiment quests only. Progress from it is confirmed when it ends.'
              : eligible ? '✓ This match counts toward quests and Awards. Progress from it is confirmed when it ends.' : 'This match does not count toward quests or Awards.'),
      el('div.roster-group', `Quests${doneCount ? ` · ${doneCount} complete` : ''}`),
      rows.length ? rows.map(({ q, p }) => {
        const pend = q.absolute ? 0 : Math.min(p.n, q.n - q.progress);
        return el('div.act-row', { 'data-quest': q.uid },
          el('div.row.nowrap', el('span.pill.small' + KIND[q.kind][1], KIND[q.kind][0]), el('span.small.grow', q.text),
            el('button.icon-btn.tiny-icon', { 'aria-label': pins.has(q.uid) ? 'Unpin' : 'Pin', 'aria-pressed': pins.has(q.uid) ? 'true' : 'false', 'data-tip': pins.has(q.uid) ? 'Unpin' : 'Pin to the top', onclick: () => { store.mutate((a) => Q.togglePin(a, q.uid), 'quests'); update(); } }, pins.has(q.uid) ? '★' : '☆')),
          bar(q.progress, pend, q.n),
          el('div.tiny.muted', `${fmt(q.progress)} / ${fmt(q.n)} confirmed`, pend > 0 ? el('span.pend-text', ` · +${fmt(pend)} ${p.note}`) : null));
      }) : el('p.small.muted', 'Every current quest is complete. New ones arrive with the next rotation.'),
      tracked.length ? el('div.roster-group', 'Tracked Awards') : null,
      tracked.map((a) => {
        const s = (A.awards || {})[a.id] || { tier: 0 };
        const need = a.tiers[Math.min(s.tier, a.tiers.length - 1)];
        const v = meter(a);
        const p = s.tier < a.tiers.length ? pendingFor(B, a.counter) : { n: 0 };
        return el('div.act-row', el('div.small', el('b', a.name), a.tiers.length > 1 ? ` ${PG.awardTierName(a, Math.min(s.tier + 1, a.tiers.length))}` : ''),
          s.tier >= a.tiers.length ? el('div.tiny.good-text', '✓ Complete') : [bar(Math.min(v, need), Math.min(p.n, Math.max(0, need - v)), need), el('div.tiny.muted', `${fmt(Math.min(v, need))} / ${fmt(need)}`, p.n ? el('span.pend-text', ` · +${fmt(p.n)} ${p.note}`) : null)]);
      }),
      el('div.roster-group', 'Recent accomplishments'),
      recent.length ? recent.map((r) => { const a = PG.awardById(r.id); return a ? el('div.small', '🏅 ', el('b', a.name), a.tiers.length > 1 ? ` ${PG.awardTierName(a, r.tier)}` : '', el('span.tiny.muted', ` · ${timeAgo(r.t)}`)) : null; }) : el('p.tiny.muted', 'Awards you earn appear here. Celebrations wait for the match results.'),
    ]);
  }
  return { el: root, update };
}

// ---------------------------------------------------------------------------
// Reference (17.18): version-matched rules with context links and a glossary.
// ---------------------------------------------------------------------------
export function makeReference(B) {
  const st = { q: '', open: null };
  const search = el('input.field.small', { type: 'search', placeholder: 'Search the rules…', 'aria-label': 'Search the rules', oninput: () => { st.q = search.value; draw(); } });
  const ctxRow = el('div.chipset');
  const body = el('div.ref-body');
  const root = el('div.util-ref', el('div.row.util-controls', search), ctxRow, body);
  let loading = false;
  function draw() {
    append(clear(ctxRow), Object.entries(CONTEXT).filter(([k]) => ['board', 'turn', 'capture', 'housing', 'movement', 'combat', 'responses', 'elimination'].includes(k)).map(([k, c]) => el('button.chip' + (st.open === c.n ? '.on' : ''), { onclick: () => { st.open = st.open === c.n ? null : c.n; st.q = ''; search.value = ''; draw(); } }, c.icon, ' ', c.label)));
    const doc = loadedRules();
    if (!doc) {
      if (!loading) { loading = true; loadRules().then(() => { loading = false; draw(); }).catch(() => { loading = false; st.failed = true; draw(); }); }
      append(clear(body), [quickSummary(), el('p.tiny.muted', st.failed ? 'The full rules document could not be loaded; the summary above covers the essentials.' : 'Loading the full rules…')]);
      return;
    }
    const q = st.q.trim().toLowerCase();
    const found = searchRules(q);
    const top = body.scrollTop;
    append(clear(body), [
      el('p.tiny.muted', `Rules version ${doc.version || '?'}${doc.matches ? ' · matches this build' : ` · this build plays rules ${C.RULES_VERSION}`}.`),
      !q && st.open == null ? quickSummary() : null,
      found.length ? found.map((s) => {
        const open = q ? true : st.open === s.n;
        return el('details.ref-sec', { open, ontoggle: (e) => { if (e.target.open && !q) st.open = s.n; } },
          el('summary', s.n != null ? `${s.n}. ${s.title}` : s.title), el('div.md', { html: s.html }));
      }) : el('p.small.muted', 'No rule matches that search.'),
      !q ? el('details.ref-sec', el('summary', 'Keyword glossary'), el('div.md', Object.values(GLOSSARY).map((g) => el('p.small', { html: g })))) : null,
    ]);
    body.scrollTop = top;
    if (st.open != null && !q) requestAnimationFrame(() => { const d = body.querySelector('details[open]'); if (d && st.jump) { d.scrollIntoView({ block: 'start' }); st.jump = false; } });
  }
  return { el: root, update() {}, draw, show(ctx) { const n = typeof ctx === 'number' ? ctx : ctx && CONTEXT[ctx] ? CONTEXT[ctx].n : null; if (n) { st.open = n; st.jump = true; st.q = ''; search.value = ''; } draw(); }, focus: () => search.focus() };
}
function quickSummary() {
  return el('div.ref-quick', QUICK.map(([h, t]) => el('p.small', el('b', h + ': '), t)));
}

// ---------------------------------------------------------------------------
// Player Card (17.18): authorised public information and social actions.
// ---------------------------------------------------------------------------
export function playerCard(B, idx) {
  const V = B.V, P = V.s.players[idx];
  const isMe = idx === B.me && !B.spectator;
  const A = store.acct();
  const setupP = B.setup.players && P.slot != null ? B.setup.players[P.slot] : null;
  const card = isMe ? store.publicCard() : P.card || (setupP && setupP.card) || null;
  const human = !P.ai;
  const code = isMe ? null : P.code || null;
  const friend = code && social.isFriend(code);
  const blocked = code && social.isBlocked(code);
  const muted = B.muted.has(idx);
  const featured = card && card.featured ? getCard(card.featured) : null;
  const units = V.unitsOf(idx), structs = V.structsOf(idx);
  const rating = card && card.rating ? card.rating[V.s.format] : null;
  const rank = rating != null ? PG.rankOf(rating) : null;
  const level = card && card.level;
  const showcase = ((card && card.showcase) || []).map(PG.awardById).filter(Boolean);
  const status = !P.alive ? (P.place ? `Out · placed #${P.place}` : 'Out') : V.s.active === idx ? 'Taking their turn' : 'In the match';
  const act = (label, fn, { disabled = false, tip = null, cls = '' } = {}) => el('button.btn.tiny' + cls, { disabled, 'data-tip': tip, onclick: fn }, label);
  return el('div.player-card',
    el('div.row.nowrap', el('div.avatar.lg', { style: { borderColor: P.frame && B.cosmetic(idx) ? frameColor(P.frame) : B.view.colorOf(idx) } }, portraitIcon(P.avatar) || '🙂'),
      el('div.grow', el('b', { style: { fontSize: '16px' } }, P.name + (isMe ? ' (you)' : '')),
        el('div.small.gold-text', P.ai ? 'Computer-controlled' : titleOf(P.title)),
        el('div.tiny.muted', `${C.SIDE_NAMES[P.side]} arm${V.s.format === '2v2' ? ` · team ${P.team + 1}${!B.spectator && V.allied(idx, B.me) && !isMe ? ' (your teammate)' : ''}` : ''} · ${status}`)),
      el('button.icon-btn', { onclick: () => B.closeSide(), 'aria-label': 'Close' }, '✕')),
    el('div.chipset', { style: { marginTop: '6px' } },
      level ? el('span.pill.small.gold', `Level ${fmt(level)}`) : null,
      rank ? el('span.pill.small', { 'data-tip': `${C.FORMATS[V.s.format].name} rating ${fmt(rating)}` }, `🏆 ${rank.rank} ${rank.div}`.trim()) : null,
      card && card.faction ? el('span.pill.small', { 'data-tip': 'Affiliation' }, `${(C.FACTION_INFO[card.faction] || {}).icon || ''} ${card.faction}`) : null,
      P.ai ? el('span.pill.small', '🤖 Computer') : null),
    featured ? el('div.small', { style: { marginTop: '4px' } }, 'Featured Identity: ', el('b.linkish', { onclick: () => B.inspectCardId(featured.id) }, `${featured.emoji} ${featured.name}`)) : null,
    showcase.length ? el('div.small', 'Showcase: ', showcase.map((a, i) => el('span', i ? ' · ' : '', '🏅 ', a.name))) : null,
    el('div.roster-group', 'On the battlefield'),
    el('div.small', `🗺️ ${V.lanesControlled(idx)} Lane${V.lanesControlled(idx) === 1 ? '' : 's'} · 🏗️ ${structs.length} Structure${structs.length === 1 ? '' : 's'} · 🧍 ${units.length} Identit${units.length === 1 ? 'y' : 'ies'}`),
    el('div.small', `✋ ${P.hand.length} in hand · 🂠 ${P.deck.length} in deck · 🗑 ${P.discard.length} discarded`),
    !isMe && P.hand.length && P.hand.every((x) => x != null) ? el('div', el('div.roster-group', '👁 Revealed hand'), el('div.small', P.hand.map((iid, i) => { const c = V.def(V.s.inst[iid].cardId); return el('span', i ? ' · ' : '', el('b.linkish', { onclick: () => B.inspectCardId(c.id) }, `${c.emoji} ${c.name}`)); }))) : null,
    P.signs ? el('div.small', `⚠️ ${P.signs} Threat Sign${P.signs === 1 ? '' : 's'} retrieved`) : null,
    el('div.tiny.muted', 'Hands, decks and private details are shown only when a Revelation reveals them.'),
    !isMe && human ? el('div.row', { style: { gap: '5px', flexWrap: 'wrap', marginTop: '8px' } },
      code && !friend && !blocked ? act('＋ Add Friend', async () => { try { await social.sendRequest(code); toast('Friend request sent'); } catch (e) { toast(e.message, 'bad', 4); } }, { disabled: !net.connected(), tip: net.connected() ? 'Send a friend request' : 'You are offline' }) : null,
      friend ? el('span.pill.small.good', '👥 Friend') : null,
      act(muted ? '🔈 Unmute' : '🔇 Mute', () => { B.toggleMute(idx); }, { tip: 'Hide this player’s chat, pings and emotes for this match' }),
      code && !blocked ? act('Block', async () => { if (await confirmBox(`Block ${P.name}? They cannot message, invite or send you requests, and their match chat is hidden. Public matchmaking is unaffected.`, { yes: 'Block', danger: true })) { social.block(code, P.name); B.muted.add(idx); B.renderSide(); } }, { cls: '.ghost' }) : null,
      blocked ? el('span.pill.small.bad', 'Blocked') : null,
      code ? act('Report', () => social.report({ code, name: P.name }), { cls: '.ghost' }) : null) : null,
    P.ai && !isMe ? el('p.tiny.muted', { style: { marginTop: '6px' } }, 'Computer-controlled participants cannot be befriended or reported.') : null,
    isMe ? el('p.tiny.muted', { style: { marginTop: '6px' } }, `This is what other players see. Change your portrait, title, featured Identity and showcase in Profile${A ? '' : ''}.`) : null);
}
