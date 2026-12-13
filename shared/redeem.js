// Physical-to-digital redemption (GDD 8.11): the code format and the redeemable products, shared
// by the browser (input, checks, receipts), the game server (claims) and the codes tool.
//
// A code is 16 characters from an alphabet without 0, 1, I or O, printed in four groups of four
// (XXXX-XXXX-XXXX-XXXX). Fifteen are random (75 bits); the last is a check character, so most
// typing mistakes are caught before anything is sent. Input is normalized: case, spaces and
// dashes never matter.
//
// Products are named by key:
//   standard · collector · themed:<Faction>   a twelve-card booster of the first set
//   promo:<cardId>                            one promotional card
//   deck:<practice deck id>                   a fixed starter deck
import { FACTIONS } from './constants.js';
import { getCard } from './cards/index.js';
import { PRACTICE_DECKS } from './decks.js';

export const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 16;

export const normalizeCode = (s) => String(s || '').toUpperCase().replace(/[\s\-_.]/g, '');
export const formatCode = (n) => (normalizeCode(n).match(/.{1,4}/g) || []).join('-');
// The check character: a weighted sum with odd weights, so any single wrong character and most
// swapped neighbours change it.
export function checkChar(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += CODE_ALPHA.indexOf(body[i]) * (2 * i + 1);
  return CODE_ALPHA[sum % 32];
}
// randomInt(n): a uniform integer below n (crypto.randomInt in the codes tool).
export function makeCode(randomInt) {
  let body = '';
  for (let i = 0; i < CODE_LEN - 1; i++) body += CODE_ALPHA[randomInt(32)];
  return body + checkChar(body);
}
// Why a normalized code cannot be right, as advice to the player; null when it may be.
export function codeProblem(n) {
  if (!n) return 'Enter the code printed inside your pack.';
  const bad = [...new Set([...n].filter((ch) => !CODE_ALPHA.includes(ch)))];
  if (bad.length) {
    return bad.some((ch) => '01IO'.includes(ch))
      ? 'Codes never use 0, 1, I or O: they are easily confused, so read them as the letters or numbers next to them.'
      : 'Codes use only letters and numbers.';
  }
  if (n.length !== CODE_LEN) return `Codes have ${CODE_LEN} characters: this one has ${n.length}.`;
  if (checkChar(n.slice(0, -1)) !== n.slice(-1)) return 'One of the characters looks wrong. Check the code again, character by character.';
  return null;
}
// Shown in receipts and history: never the whole code.
export const maskCode = (n) => '••••-••••-••••-' + normalizeCode(n).slice(-4);

const BOOSTERS = {
  standard: { name: 'Knotwood Forest Booster', icon: '🌳' },
  themed: { name: 'Themed Booster', icon: '🪶' },
  collector: { name: 'Collector Booster', icon: '💎' },
};
// What a product key grants, before it is opened: { key, kind, name, icon, count } or null.
export function productInfo(key) {
  const [kind, arg] = String(key || '').split(':');
  if (BOOSTERS[kind] && (kind === 'themed' ? FACTIONS.includes(arg) : !arg)) {
    return { key, kind: 'booster', pack: kind, faction: arg || null, name: arg ? `${BOOSTERS[kind].name} · ${arg}` : BOOSTERS[kind].name, icon: BOOSTERS[kind].icon, count: 12 };
  }
  if (kind === 'promo') { const c = getCard(arg); return c && !c.token ? { key, kind: 'promo', card: c.id, name: `Promotional card: ${c.name}`, icon: '✨', count: 1 } : null; }
  if (kind === 'deck') { const d = PRACTICE_DECKS.find((x) => x.id === arg); return d ? { key, kind: 'deck', deck: d.id, name: `Starter deck: ${d.name}`, icon: '🗃️', count: null } : null; }
  return null;
}
