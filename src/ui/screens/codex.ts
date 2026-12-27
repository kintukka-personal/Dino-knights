import { counterpart, REALMS, realmsOf, ROSTER, type Realm } from '../../data/defs';
import { sfx } from '../kit/audio';
import { Segmented, Tabs } from '../kit/components';
import { clear, h } from '../kit/h';
import { realmIcon } from '../kit/icons';
import { collectionView } from './codex/collection';
import { damageView, realmsView, tiersView } from './codex/tables';
import { unitsView } from './codex/units';
import { focusFirst, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const REALM_IDS: readonly Realm[] = ['crown', 'horde', 'marsh'];

export function createCodexScreen(ctx: ScreenContext): ScreenInstance {
  const { services } = ctx;
  let realm: Realm = 'crown';
  let selected = ROSTER.crown[0] as string;
  let tab = 'units';

  const setRealm = (r: Realm): void => {
    realm = r;
    // Stay on the same job when the realm changes, so the two units are easy to compare.
    selected = counterpart(selected, r);
    ctx.setRealm(r);
  };
  const body = h('div', { class: 'dk-codex__body' });
  const realms = Segmented(REALM_IDS.map((r) => ({ value: r, label: REALMS[r].name.replace(/^The /, ''), icon: realmIcon(r) })), realm, (r) => {
    setRealm(r);
    render();
  }, 'Realm');
  const tabs = Tabs([
    { id: 'units', label: 'Units', icon: 'people' },
    { id: 'tiers', label: 'Base tiers', icon: 'bricks' },
    { id: 'realms', label: 'Realms', icon: 'crown' },
    { id: 'damage', label: 'Damage table', icon: 'crosshair' },
    { id: 'collection', label: 'Collection', icon: 'gem' },
  ], tab, (id) => {
    tab = id;
    render();
  });
  const frame = screenFrame({ title: 'Codex', subtitle: 'Every unit, base, realm, relic and decree.', ctx, actions: h('div', { class: 'dk-codex__toggle' }, realms.el), class: 'dk-codex' }, tabs.el, body);

  const openUnit = (id: string, r: Realm = realm): void => {
    setRealm(realmsOf(id).includes(r) ? r : (realmsOf(id)[0] ?? r));
    realms.set(realm);
    selected = id;
    tab = 'units';
    tabs.select('units', true);
    render();
    frame.main.scrollTop = 0;
    // The button that was clicked is gone, so the keyboard carries on from the unit it opened.
    body.querySelector<HTMLElement>('.dk-unitrow.is-selected')?.focus({ preventScroll: true });
  };

  function render(): void {
    clear(body);
    frame.el.dataset.tab = tab;
    body.append(
      tab === 'units' ? unitsView(services, realm, selected, (id) => { selected = id; }, openUnit)
        : tab === 'tiers' ? tiersView(services, realm, openUnit)
          : tab === 'realms' ? realmsView(services, openUnit)
            : tab === 'damage' ? damageView(services, openUnit)
              : collectionView(services),
    );
    sfx('tick');
  }
  render();
  return {
    el: frame.el,
    onShow: () => {
      ctx.setRealm(realm);
      // Battles since the last visit may have found something.
      if (tab === 'collection') render();
      focusFirst(frame.el, '.dk-tab[aria-selected="true"]');
    },
  };
}
