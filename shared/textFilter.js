// Strong language (GDD 4.9 Communication; 7.5.4 published content). The client masks these
// words in other players' messages, keeping the first letter; the server refuses them in
// what players publish for everyone. Whole words only, so place names such as Scunthorpe
// pass. Links are refused in published text as well, against spam.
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
const TEST = new RegExp(RE.source, 'iu');
export const hasStrongLanguage = (text) => TEST.test(String(text || ''));
const LINK = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\b[a-z0-9-]{2,}\.(?:com|net|org|io|gg|ly|me|co|xyz|ru|tk|info|biz|app|link|shop|site|online|club|top|tv)\b)/i;
export const hasLink = (text) => LINK.test(String(text || ''));
