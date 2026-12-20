// Usage counts (GDD A.12). Clients that have the player's consent send small events with
// stable ids (client/js/analytics.js); the server keeps only counts by day and event type
// (and by route for screen events), never who sent them. A resent event is counted once.
// The counts are read at /internal/analytics with the ANALYTICS_TOKEN, an internal endpoint
// kept apart from every player menu; without a token the endpoint does not exist.
const TYPE_RE = /^[a-z][a-z0-9.]{1,40}$/;
const ID_RE = /^[a-z0-9]{8,32}-\d{1,9}$/;
const ROUTE_RE = /^[a-zA-Z]{1,24}$/;
export const SEEN_MAX = 50000;
export const DAYS_KEPT = 90;

export function installAnalytics(X) {
  const clock = () => (X.now ? X.now() : Date.now());
  let days = {};            // 'YYYY-MM-DD' -> { type or type:route -> count }
  let seen = new Set();     // event ids already counted (oldest dropped first)
  const save = () => ({ v: 1, days });
  function prune() {
    const keys = Object.keys(days).sort();
    while (keys.length > DAYS_KEPT) delete days[keys.shift()];
  }
  function count(e) {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !ID_RE.test(e.id) || typeof e.type !== 'string' || !TYPE_RE.test(e.type)) return false;
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    if (seen.size > SEEN_MAX) { const it = seen.values(); for (let i = 0; i < SEEN_MAX / 10; i++) seen.delete(it.next().value); }
    const now = clock();
    const at = Number.isFinite(e.at) && e.at <= now + 60000 && e.at > now - 30 * 864e5 ? e.at : now;
    const day = new Date(at).toISOString().slice(0, 10);
    const D = days[day] || (days[day] = {});
    D[e.type] = (D[e.type] || 0) + 1;
    const route = e.data && typeof e.data.route === 'string' && ROUTE_RE.test(e.data.route) ? e.data.route : null;
    if (route && e.type.startsWith('route.')) { const k = `${e.type}:${route}`; D[k] = (D[k] || 0) + 1; }
    return true;
  }
  X.HANDLERS.analytics = (c, m) => {
    if (!Array.isArray(m.events) || !X.allow(c.analyticsRate || (c.analyticsRate = { t: 0, n: 0 }), 20, 60000)) return;
    let n = 0;
    for (const e of m.events.slice(0, 100)) if (count(e)) n++;
    if (n) { prune(); if (X.data) X.data.later('analytics', save); }
  };
  return {
    count,
    summary: (from = null) => {
      const out = {};
      for (const [d, v] of Object.entries(days).sort()) if (!from || d >= from) out[d] = { ...v };
      return out;
    },
    load(data) {
      if (!data || typeof data !== 'object' || typeof data.days !== 'object' || !data.days) return 0;
      days = {};
      for (const [d, v] of Object.entries(data.days)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !v || typeof v !== 'object') continue;
        const D = {};
        for (const [k, n] of Object.entries(v)) if (/^[a-z][a-z0-9.]{1,40}(:[a-zA-Z]{1,24})?$/.test(k) && Number.isFinite(n) && n > 0) D[k] = Math.floor(n);
        days[d] = D;
      }
      prune();
      return Object.keys(days).length;
    },
    reset() { days = {}; seen = new Set(); },
  };
}
