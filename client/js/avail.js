// How a Shop product's availability reads (GDD 8.8, 8.10): a short badge for catalog tiles and
// a sentence for product details, for what is on sale for a limited time, seasonal, coming or
// retired. Dates are shown in the game's language; windows are UTC days (shared/liveops.js).
import { el } from './ui.js';
import { locale } from './i18n.js';
import * as L from '../../shared/liveops.js';

const DAY = 86400000;
// "10 December" ("10 Dec" when short), with the year when it is not this one.
export function dayText(ts, now = Date.now(), short = false) {
  const opts = { day: 'numeric', month: short ? 'short' : 'long', timeZone: 'UTC' };
  if (new Date(ts).getUTCFullYear() !== new Date(now).getUTCFullYear()) opts.year = 'numeric';
  return new Date(ts).toLocaleDateString(locale(), opts);
}
const monthDay = (s) => { const [m, d] = s.split('-').map(Number); return new Date(Date.UTC(2000, m - 1, d)).toLocaleDateString(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' }); };
// "from 10 December to 6 January"
export const seasonSpan = (season) => { const S = L.SEASONS[season]; return S ? `from ${monthDay(S.from)} to ${monthDay(S.to)}` : ''; };
// "22 days", "5 hours", "1 minute"
export function leftText(ms) {
  if (ms >= 2 * DAY) return `${Math.floor(ms / DAY)} days`;
  const h = Math.floor(ms / 3600000);
  if (h >= 1) return h === 1 ? '1 hour' : `${h} hours`;
  const m = Math.max(1, Math.floor(ms / 60000));
  return m === 1 ? '1 minute' : `${m} minutes`;
}
const keeps = (returns) => (returns === 'event' ? 'It may return in a future event; whoever owns it keeps it.' : 'It will not return; whoever owns it keeps it.');

// One sentence: whether it is on sale, until when, and whether and how it returns (GDD 8.8).
export function availText(key, now = Date.now(), av = L.availability(key, now)) {
  const last = (t) => dayText(t - 1, now); // until is the start of the day after the last one
  switch (av.state) {
    case 'limited': return `Limited time: on sale until ${last(av.until)}. ${keeps(av.returns)}`;
    case 'seasonal': return `Seasonal: on sale every year ${seasonSpan(av.season)}. This year it is on sale until ${last(av.until)}.`;
    case 'offseason': return `Seasonal: on sale every year ${seasonSpan(av.season)}. It returns on ${dayText(av.from, now)}; whoever owns it keeps it.`;
    case 'upcoming': return av.season ? `Coming soon: on sale from ${dayText(av.from, now)}, then every year ${seasonSpan(av.season)}.` : `Coming soon: on sale from ${dayText(av.from, now)}.`;
    case 'retired': return `Retired: no longer sold. ${keeps(av.returns)}`;
    default: return 'Always on sale.';
  }
}
// A small badge for tiles, or null for an ordinary permanent product (New when recent).
export function availBadge(key, now = Date.now(), av = L.availability(key, now)) {
  const tip = availText(key, now, av);
  const S = av.season ? L.SEASONS[av.season] : null;
  const pill = (cls, text) => el('span.pill.small' + cls, { 'data-avail': av.state, 'data-tip': tip }, text);
  switch (av.state) {
    case 'limited': return pill('.warn', `⏳ Ends in ${leftText(av.until - now)}`);
    case 'seasonal': return pill('.tear', `${S.icon} Ends in ${leftText(av.until - now)}`);
    case 'offseason': return pill('', `${S.icon} Returns ${dayText(av.from, now, true)}`);
    case 'upcoming': return pill('', `📅 From ${dayText(av.from, now, true)}`);
    case 'retired': return pill('.muted', 'Retired');
    default: return L.isNew(key, now) ? el('span.pill.small.gold', { 'data-avail': 'new', 'data-tip': tip }, 'New release') : null;
  }
}
