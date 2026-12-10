// Strong-language filter (GDD 4.9 Communication): masks common profanity in chat and
// direct messages from other players, keeping the first letter. Whole words only, so
// place names such as Scunthorpe pass. The player's own messages are never changed.
import * as store from './store.js';

const STEMS = [
  // English
  'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'shitty', 'bullshit', 'bitch', 'bitches', 'cunt', 'asshole', 'arsehole',
  'bastard', 'dick', 'dickhead', 'cock', 'cocksucker', 'pussy', 'piss', 'pissed', 'twat', 'wanker', 'prick', 'bollocks',
  'whore', 'slut', 'douche', 'douchebag', 'jackass', 'dipshit', 'goddamn', 'retard', 'retarded', 'fag', 'faggot', 'nigger', 'nigga',
  'kys',
  // Spanish (the other menu language)
  'mierda', 'puta', 'puto', 'putas', 'putos', 'joder', 'jodido', 'coño', 'cabrón', 'cabron', 'pendejo', 'pendeja',
  'gilipollas', 'maricón', 'maricon', 'chingar', 'chingada', 'verga', 'culero', 'hijoputa',
];
// Letters a word may be disguised with: f*ck, sh1t, a$$hole.
const LEET = { a: '[a4@]', e: '[e3]', i: '[i1!]', o: '[o0]', s: '[s5$]', t: '[t7]', u: '[uv*]' };
const pattern = (w) => [...w].map((ch) => LEET[ch] || ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
const RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${STEMS.map(pattern).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

export function mask(text) {
  return String(text).replace(RE, (w) => w[0] + '•'.repeat(Math.max(2, [...w].length - 1)));
}
// Text from another player, as the reader's settings want it shown.
export function clean(text) {
  return store.settings().social.profanityFilter ? mask(text) : String(text);
}
