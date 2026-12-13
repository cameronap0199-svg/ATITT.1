// The leaderboard region (GDD 6.3) a player appears in: their choice in Settings, or the
// broad area their device's time zone suggests. Nothing more precise is ever sent.
import * as store from './store.js';
import { LADDER_REGIONS as REGIONS, LADDER_REGION_IDS as REGION_IDS } from '../../shared/constants.js';

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
const MIDDLE_EAST = /^(Dubai|Riyadh|Qatar|Bahrain|Kuwait|Muscat|Tehran|Baghdad|Jerusalem|Tel_Aviv|Beirut|Damascus|Amman|Aden|Gaza|Hebron|Nicosia|Famagusta)$/;
export function regionFromZone(tz = zone()) {
  const [area, place = ''] = String(tz).split('/');
  switch (area) {
    case 'America': return 'americas';
    case 'Europe': return 'europe';
    case 'Africa': return 'africa';
    case 'Asia': return MIDDLE_EAST.test(place) ? 'africa' : 'asia';
    case 'Australia': return 'oceania';
    case 'Pacific': return /^(Honolulu|Galapagos|Easter)$/.test(place) ? 'americas' : 'oceania';
    case 'Atlantic': return /^(Bermuda|Stanley|South_Georgia)$/.test(place) ? 'americas' : /^(Cape_Verde|St_Helena)$/.test(place) ? 'africa' : 'europe';
    case 'Indian': return /^(Maldives|Chagos|Christmas|Cocos)$/.test(place) ? 'asia' : 'africa';
    default: return null;
  }
}
// 'auto' (time zone), one of the regions, or 'none' (no regional standings).
export function myRegion(choice = store.settings().social.region) {
  if (choice === 'none') return null;
  return REGION_IDS.includes(choice) ? choice : regionFromZone();
}
export const regionName = (id) => (id && REGIONS[id]) || null;
export function regionOptions() {
  const auto = regionName(regionFromZone());
  return [['auto', auto ? `Automatic · ${auto}` : 'Automatic (not detected)'], ...REGION_IDS.map((id) => [id, REGIONS[id]]), ['none', 'No region']];
}
