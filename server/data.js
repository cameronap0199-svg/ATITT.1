// Optional persistence (DATA_DIR): what must survive a restart — the Competitive standings,
// tournaments, published decks, gifts and which account owns each friend code — kept as small JSON
// files. Each is written whole to a temporary file and renamed into place, a few seconds
// after a change and when the server stops. Without a data folder everything stays in
// memory, as replays always do.
import fs from 'node:fs';
import path from 'node:path';

export function makeDataStore(getDir, log = () => {}) {
  const pending = new Map(); // name -> () => data
  let timer = null;
  const dir = () => getDir() || '';
  const file = (name) => path.join(dir(), name + '.json');
  function read(name) {
    if (!dir()) return null;
    try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (e) {
      if (e.code !== 'ENOENT') log(`[data] could not read ${name}.json: ${e.message}`);
      return null;
    }
  }
  function write(name, data) {
    if (!dir()) return false;
    try {
      fs.mkdirSync(dir(), { recursive: true });
      const tmp = file(name) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file(name));
      return true;
    } catch (e) { log(`[data] could not save ${name}.json: ${e.message}`); return false; }
  }
  // Save soon: several changes close together become one write.
  function later(name, get, ms = 4000) {
    if (!dir()) return;
    pending.set(name, get);
    if (!timer) { timer = setTimeout(flush, ms); if (timer.unref) timer.unref(); }
  }
  function flush() {
    clearTimeout(timer); timer = null;
    const list = [...pending];
    pending.clear();
    for (const [name, get] of list) write(name, get());
  }
  return { read, write, later, flush, enabled: () => !!dir() };
}
