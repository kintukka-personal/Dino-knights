// Codex, Collection: every relic and decree, with the ones the player has carried or chosen lit up.
import { DECREES, DECREE_IDS } from '../../../data/decrees';
import { RELICS, RELIC_IDS } from '../../../data/relics';
import { DECREE_ICON } from '../../hud/decree';
import { hudIcon } from '../../hud/icons';
import { ProgressBar } from '../../kit/components';
import { h } from '../../kit/h';
import { iconEl } from '../../kit/icons';
import { relicBadge } from '../../kit/relics';
import type { ShellServices } from '../types';

interface Entry { id: string; name: string; desc: string; kind: string; pic: HTMLElement; found: boolean }

function shelf(title: string, how: string, verb: string, entries: Entry[]): HTMLElement {
  const n = entries.filter((e) => e.found).length;
  // Kinds in the order they first appear, so the grid reads in blocks.
  const kinds = [...new Set(entries.map((e) => e.kind))];
  return h('section', { class: 'dk-shelf' },
    h('header', { class: 'dk-shelf__head' },
      h('div', null, h('h2', null, title), h('p', null, how)),
      h('div', { class: 'dk-shelf__count' }, h('b', null, `${n} of ${entries.length} ${verb}`), ProgressBar({ value: n, max: entries.length, label: `${title} found`, tone: 'brass' }).el)),
    h('ul', { class: 'dk-shelf__grid' }, ...kinds.flatMap((k) => entries.filter((e) => e.kind === k)).map((e) =>
      h('li', { class: `dk-find ${e.found ? 'is-found' : ''}`, 'data-find': e.id }, e.pic,
        h('div', null,
          h('p', { class: 'dk-find__kind' }, e.kind, e.found ? h('span', { class: 'dk-find__tick' }, iconEl('check'), verb === 'found' ? 'Found' : 'Chosen') : null),
          h('h3', null, e.name),
          h('p', null, e.desc))))));
}

export function collectionView(services: ShellServices): HTMLElement {
  const { relics, decrees } = services.progress;
  return h('div', null,
    shelf('Relics', 'Clear a mercenary camp or win a Conquest battle to find relics. Your champion carries them.', 'found', RELIC_IDS.map((id) => ({ ...RELICS[id], pic: relicBadge(id), found: relics.includes(id) }))),
    shelf('Decrees', 'Choose a decree the first time you reach each new base tier. Conquest battles can offer them too.', 'chosen', DECREE_IDS.map((id) => ({ ...DECREES[id], pic: h('span', { class: 'dk-boon', 'data-kind': DECREES[id].kind, html: hudIcon(DECREE_ICON[id]) }), found: decrees.includes(id) }))));
}
