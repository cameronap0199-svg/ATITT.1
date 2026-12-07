// Computer opponents think off the main thread so the battlefield stays smooth.
import { aiCommand } from '../../../shared/ai.js';

self.onmessage = (e) => {
  const { id, state, p, cfg } = e.data;
  let cmd = null;
  try { cmd = aiCommand(state, p, cfg); } catch (err) { self.postMessage({ id, cmd: null, error: String((err && err.message) || err) }); return; }
  self.postMessage({ id, cmd });
};
