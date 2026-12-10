// Automated Simulation worker (GDD 7.4): plays matchups off the page's thread.
import { playMatchup } from '../../shared/labsim.js';

self.onmessage = (e) => {
  const { id, job } = e.data || {};
  try { self.postMessage({ id, r: playMatchup(job) }); } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
};
