// Saved filter presets (GDD 7.3.1, 9.9): a named copy of a screen's filters, kept on the
// account so it follows the player between devices. Each screen has its own list (scope).
import { el, toast, promptBox, confirmBox } from './ui.js';
import * as store from './store.js';

export const PRESET_MAX = 12;
const list = (scope) => (store.acct().filterPresets || {})[scope] || [];
const copy = (f) => JSON.parse(JSON.stringify(f));

export function savePreset(scope, name, filters) {
  name = String(name || '').trim().slice(0, 30);
  if (!name) return null;
  return store.mutate((a) => {
    a.filterPresets = a.filterPresets || {};
    const l = a.filterPresets[scope] = a.filterPresets[scope] || [];
    const i = l.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
    const p = { name, f: copy(filters), at: Date.now() };
    if (i >= 0) l[i] = p;
    else if (l.length >= PRESET_MAX) return null;
    else l.push(p);
    return p;
  });
}
export function deletePreset(scope, name) {
  store.mutate((a) => { const l = (a.filterPresets || {})[scope]; if (l) a.filterPresets[scope] = l.filter((p) => p.name !== name); });
}
export const presets = (scope) => list(scope).map((p) => ({ name: p.name, f: copy(p.f) }));

// A select of saved presets with Save and Delete. current() gives the filters to save;
// apply(f) receives a copy of a chosen preset's filters. omit lists keys never saved (such as
// a one-off list of card IDs).
export function presetControls(scope, { current, apply, omit = [] }) {
  let chosen = '';
  const box = el('span.row.nowrap.preset-controls', { style: { gap: '4px' } });
  const draw = () => {
    const l = list(scope);
    box.replaceChildren(
      el('select.field', { 'aria-label': 'Saved filters', 'data-presets': scope, onchange: (e) => {
        chosen = e.target.value;
        const p = l.find((x) => x.name === chosen);
        if (p) { apply(copy(p.f)); toast(`Filters “${p.name}” applied.`); }
        draw();
      } },
      el('option', { value: '' }, l.length ? 'Saved filters…' : 'No saved filters'),
      l.map((p) => el('option', { value: p.name, selected: p.name === chosen }, p.name))),
      el('button.btn.small.ghost', { 'data-act': 'save-preset', 'data-tip': 'Save the current search and filters under a name', onclick: async () => {
        const name = await promptBox('Name these filters.', { title: 'Save filters', value: chosen, placeholder: 'e.g. Cheap Structures', max: 30 });
        if (!name) return;
        const f = copy(current());
        for (const k of omit) delete f[k];
        if (!savePreset(scope, name, f)) { toast(`You can keep at most ${PRESET_MAX} saved filters. Delete one first.`, 'warn'); return; }
        chosen = name.trim().slice(0, 30);
        toast(`Saved filters “${chosen}”.`, 'good');
        draw();
      } }, '💾 Save filters'),
      ...(chosen ? [el('button.btn.small.ghost', { 'aria-label': `Delete saved filters ${chosen}`, onclick: async () => {
        if (!(await confirmBox(`Delete the saved filters “${chosen}”?`, { yes: 'Delete', danger: true }))) return;
        deletePreset(scope, chosen); chosen = ''; draw();
      } }, '🗑')] : []));
  };
  draw();
  return box;
}
