// A deep copy of plain game data with exactly the result of JSON.parse(JSON.stringify(v)) (key
// order, dropped undefined/function values, null for non-finite numbers and array holes), several
// times faster: the AI copies the match state for every line of play it considers.
const own = Object.prototype.hasOwnProperty;
export function jclone(v) {
  if (v === null) return null;
  switch (typeof v) {
    case 'number': return Number.isFinite(v) ? v : null;
    case 'string': case 'boolean': return v;
    case 'object': break;
    case 'bigint': throw new TypeError('Do not know how to serialize a BigInt');
    default: return undefined;
  }
  if (typeof v.toJSON === 'function') return jclone(v.toJSON());
  if (Array.isArray(v)) {
    const n = v.length, o = new Array(n);
    for (let i = 0; i < n; i++) { const x = jclone(v[i]); o[i] = x === undefined ? null : x; }
    return o;
  }
  const o = {};
  for (const k in v) {
    if (!own.call(v, k)) continue;
    const x = jclone(v[k]);
    if (x !== undefined) o[k] = x;
  }
  return o;
}
