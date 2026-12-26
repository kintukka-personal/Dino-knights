import { BASE_TIERS, DAMAGE_MATRIX, REALMS, UNITS, UNIT_ORDER, type Realm, type UnitDef } from '../../data/defs';
import { h, fmt, clear } from '../kit/h';
import { Badge, Card, Panel, Segmented, StatBar, Tabs, SectionHead, setSelected } from '../kit/components';
import { iconEl, realmIcon } from '../kit/icons';
import { attachTooltip } from '../kit/tooltip';
import { sfx } from '../kit/audio';
import { ARMOR_TYPES, DAMAGE_TYPES, dps, matchups, statMax, type MatchupLine } from './derive';
import { cap, focusFirst, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const LAYER_LABEL = { land: 'Land', amphibious: 'Amphibious', air: 'Air' } as const;
const unitList = UNIT_ORDER.map((id) => UNITS[id]).filter((u): u is UnitDef => !!u);

export function createCodexScreen(ctx: ScreenContext): ScreenInstance {
  const { services } = ctx;
  const max = statMax();
  let realm: Realm = 'crown';
  let selected = unitList[0]?.id ?? 'flanker';
  let tab = 'units';

  const body = h('div', { class: 'dk-codex__body' });
  const realmToggle = Segmented(
    (['crown', 'horde', 'marsh'] as Realm[]).map((r) => ({ value: r, label: REALMS[r].name.replace(/^The /, ''), icon: realmIcon(r) })),
    realm,
    (r) => {
      realm = r;
      ctx.setRealm(r);
      render();
    },
    'Show in realm colors',
  );
  const tabs = Tabs(
    [
      { id: 'units', label: 'Units', icon: 'people' },
      { id: 'tiers', label: 'Base tiers', icon: 'bricks' },
      { id: 'realms', label: 'Realms', icon: 'crown' },
      { id: 'damage', label: 'Damage table', icon: 'crosshair' },
    ],
    tab,
    (id) => {
      tab = id;
      render();
    },
  );
  const frame = screenFrame(
    { title: 'Codex', subtitle: 'Stats for every unit, base and realm.', ctx, actions: h('div', { class: 'dk-codex__toggle' }, h('span', { class: 'dk-field__label' }, 'Realm colors'), realmToggle.el), class: 'dk-codex' },
    tabs.el,
    body,
  );

  // ---------- Units ----------
  function unitList_(): HTMLElement {
    const rows = new Map<string, HTMLElement>();
    const list = h('div', { class: 'dk-unitlist', role: 'listbox', 'aria-label': 'Units' });
    for (const u of unitList) {
      const src = services.spriteFor(u.id, realm);
      const row = Card(
        { selected: u.id === selected, role: 'option', class: 'dk-unitrow', onClick: () => pick(u.id), label: u.name },
        h('span', { class: 'dk-unitrow__img' }, src && h('img', { src, alt: '', draggable: 'false' })),
        h('span', { class: 'dk-unitrow__text' }, h('span', { class: 'dk-unitrow__name' }, u.name), h('span', { class: 'dk-unitrow__role' }, u.role)),
        h('span', { class: 'dk-unitrow__tier num' }, `T${u.minTier}`),
      );
      row.setAttribute('aria-selected', String(u.id === selected));
      rows.set(u.id, row);
      list.appendChild(row);
    }
    list.addEventListener('keydown', (ev) => {
      const ids = unitList.map((u) => u.id);
      const i = ids.indexOf(selected);
      const n = ev.key === 'ArrowDown' ? Math.min(ids.length - 1, i + 1) : ev.key === 'ArrowUp' ? Math.max(0, i - 1) : i;
      if (n === i) return;
      ev.preventDefault();
      const id = ids[n];
      if (id) {
        pick(id);
        rows.get(id)?.focus();
      }
    });
    const pick = (id: string) => {
      selected = id;
      for (const [k, r] of rows) {
        setSelected(r, k === id);
        r.setAttribute('aria-selected', String(k === id));
      }
      paintDetail();
    };
    return list;
  }

  const detail = h('div', { class: 'dk-unitdetail' });

  const matchLine = (l: MatchupLine, good: boolean) =>
    h(
      'li',
      { class: good ? 'is-good' : 'is-bad' },
      h('span', { class: 'dk-match__head' }, h('b', null, l.label), h('span', { class: 'num dk-match__mult' }, `×${l.mult}`)),
      h('span', { class: 'dk-match__text' }, l.text),
      l.units.length ? h('span', { class: 'dk-match__units' }, l.units.map((u) => u.name).join(', ')) : null,
    );

  function paintDetail(): void {
    const u = UNITS[selected];
    if (!u) return;
    const src = services.spriteFor(u.id, realm);
    const a = u.attack;
    const m = matchups(u);
    const stats = [
      StatBar({ label: 'Health', icon: 'heart', value: u.hp, max: max.hp, display: fmt(u.hp), tone: 'realm' }),
      StatBar({ label: 'Speed', icon: 'speed', value: u.speed, max: max.speed, display: `${fmt(u.speed)} tiles/s`, tone: 'realm' }),
      StatBar({ label: 'Sight', icon: 'eye', value: u.sight, max: max.sight, display: `${fmt(u.sight)} tiles`, tone: 'realm', hint: 'How far it can see, in tiles.' }),
      StatBar({ label: 'Damage', icon: 'crosshair', value: a?.damage ?? 0, max: max.damage, display: a ? fmt(a.damage) : 'None', tone: 'realm' }),
      StatBar({ label: 'DPS', icon: 'bolt', value: dps(u), max: max.dps, display: a ? dps(u).toFixed(1) : 'None', tone: 'realm', hint: 'Damage per second, before armor.' }),
      StatBar({ label: 'Range', icon: 'target', value: a?.range ?? 0, max: max.range, display: a ? `${fmt(a.range)} tiles` : 'None', tone: 'realm' }),
      StatBar({ label: 'Population', icon: 'people', value: u.pop, max: max.pop, display: fmt(u.pop), tone: 'realm' }),
      StatBar({ label: 'Feed', icon: 'wheat', value: u.cost.feed, max: Math.max(...unitList.map((x) => x.cost.feed)), display: fmt(u.cost.feed) }),
      StatBar({ label: 'Iron', icon: 'gem', value: u.cost.iron, max: Math.max(...unitList.map((x) => x.cost.iron)), display: fmt(u.cost.iron) }),
      StatBar({ label: 'Train time', icon: 'hourglass', value: u.buildTime, max: max.buildTime, display: `${fmt(u.buildTime)} s`, tone: 'realm' }),
      StatBar({ label: 'Tier needed', icon: 'layers', value: u.minTier, max: 4, display: `${BASE_TIERS[u.minTier - 1]?.name ?? ''}`, tone: 'realm' }),
    ];
    clear(detail);
    detail.append(
      h(
        'div',
        { class: 'dk-hero' },
        h('div', { class: 'dk-hero__stage' }, src ? h('img', { src, alt: `${u.name} on a ${u.dino}`, draggable: 'false' }) : iconEl('crown')),
        h(
          'div',
          { class: 'dk-hero__text' },
          h('p', { class: 'dk-hero__dino' }, `${u.dino} mount`),
          h('h2', { class: 'dk-hero__name' }, u.name),
          h('p', { class: 'dk-hero__role' }, u.role),
          h('p', { class: 'dk-hero__blurb' }, u.blurb),
          h(
            'div',
            { class: 'dk-hero__badges' },
            Badge(`${cap(u.armor)} armor`, 'neutral', 'shield'),
            a ? Badge(`${cap(a.damageType)} damage`, 'realm', 'crosshair') : Badge('No attack', 'neutral'),
            Badge(LAYER_LABEL[u.layer], 'info'),
            a ? Badge(a.canHitAir ? 'Hits flyers' : 'Ground only', a.canHitAir ? 'ok' : 'neutral') : null,
            a?.splash ? Badge(`Splash ${fmt(a.splash)} tiles`, 'brass') : null,
            a?.minRange ? Badge(`Minimum range ${fmt(a.minRange)} tiles`, 'brass') : null,
          ),
          h('ul', { class: 'dk-traits' }, ...u.traits.map((t) => h('li', null, h('b', null, t.name), h('span', null, t.desc)))),
        ),
      ),
      h(
        'div',
        { class: 'dk-unitdetail__cols' },
        Panel({ title: 'Stats', icon: 'sliders', tight: true, class: 'dk-statpanel' }, h('div', { class: 'dk-statlist' }, ...stats)),
        Panel(
          { title: 'Matchups', icon: 'crosshair', tight: true },
          h(
            'div',
            { class: 'dk-matchups' },
            h('h4', { class: 'dk-match__col is-good' }, 'Strong against'),
            h('ul', null, ...(m.strong.length ? m.strong.map((l) => matchLine(l, true)) : [h('li', { class: 'dk-match__none' }, 'None.')])),
            h('h4', { class: 'dk-match__col is-bad' }, 'Weak against'),
            h('ul', null, ...(m.weak.length ? m.weak.map((l) => matchLine(l, false)) : [h('li', { class: 'dk-match__none' }, 'None.')])),
          ),
        ),
      ),
    );
  }

  // ---------- Tiers ----------
  function tiersView(): HTMLElement {
    return h(
      'div',
      null,
      SectionHead('Base tiers', 'You can upgrade a base three times. Each tier adds health, income and population.'),
      h(
        'div',
        { class: 'dk-tiers' },
        ...BASE_TIERS.map((t) => {
          const art = services.tierSpriteFor?.(t.tier, realm) ?? services.spriteFor('siege_corps', realm);
          const unlocks = unitList.filter((u) => u.minTier === t.tier);
          const d = t.defense;
          const rows: [string, string][] = [
            ['Upgrade cost', t.upgradeCost ? `${t.upgradeCost.feed} feed\n${t.upgradeCost.iron} iron` : 'Free'],
            ['Upgrade time', t.upgradeTime ? `${t.upgradeTime} s` : 'None'],
            ['Build radius', `${t.buildRadius} tiles`],
            ['Income per resource', `${t.income} per s`],
            ['Base health', `×${t.hpMultiplier}`],
            ['Population limit', String(t.popCap)],
            ['Defense', `${d.damage} ${d.damageType}\n${d.range} tiles, ${d.cooldown} s${d.splash ? `\nsplash ${d.splash} t` : ''}`],
            ['Veteran bonus', t.veteran.hp || t.veteran.damage ? [t.veteran.hp ? `+${Math.round(t.veteran.hp * 100)}% health` : '', t.veteran.damage ? `+${Math.round(t.veteran.damage * 100)}% damage` : ''].filter(Boolean).join(', ') : 'None'],
          ];
          return Card(
            { class: 'dk-tier', realm },
            h('div', { class: 'dk-tier__art' }, art && h('img', { src: art, alt: `${t.name} base`, draggable: 'false' }), h('span', { class: 'dk-tier__num num' }, `Tier ${t.tier}`)),
            h('h3', { class: 'dk-tier__name' }, t.name),
            h('p', { class: 'dk-tier__blurb' }, t.blurb),
            h('dl', { class: 'dk-dl' }, ...rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', { class: 'num' }, v)])),
            h('div', { class: 'dk-tier__unlocks' }, h('span', { class: 'dk-field__label' }, 'Unlocks'), h('p', null, unlocks.length ? unlocks.map((u) => u.name).join(', ') : 'No new units.')),
          );
        }),
      ),
    );
  }

  // ---------- Realms ----------
  function realmsView(): HTMLElement {
    return h(
      'div',
      null,
      SectionHead('Realms', 'All three realms use the same ten units. These bonuses set them apart.'),
      h(
        'div',
        { class: 'dk-realms' },
        ...(['crown', 'horde', 'marsh'] as Realm[]).map((r) => {
          const d = REALMS[r];
          const portrait = services.portraitFor('tyrant_rider', r);
          const mods: [string, string][] = [
            ['Base health', `×${d.baseHpMult}`],
            ['Base defense', `×${d.baseDefMult}`],
            ['Training time', `×${d.trainTimeMult}`],
            ['Plunder', d.plunder ? `${Math.round(d.plunder * 100)}% of cost` : 'None'],
            ['Wading', d.wadeLandUnits ? 'Land units can wade' : 'Water blocks land units'],
          ];
          return Card(
            { realm: r, class: 'dk-realmfull', selected: r === realm },
            h('div', { class: 'dk-realmfull__art' }, portrait && h('img', { src: portrait, alt: '', draggable: 'false' })),
            h('div', { class: 'dk-realmfull__body' },
              h('h3', { class: 'dk-realmfull__name' }, iconEl(realmIcon(r)), d.name),
              h('p', { class: 'dk-realmdetail__play' }, d.playstyle),
              h('ul', { class: 'dk-perks' }, ...d.perks.map((p) => h('li', null, h('b', null, p.name), h('span', null, p.desc)))),
              h('dl', { class: 'dk-dl' }, ...mods.flatMap(([k, v]) => [h('dt', null, k), h('dd', { class: 'num' }, v)])),
            ),
          );
        }),
      ),
    );
  }

  // ---------- Damage matrix ----------
  function matrixView(): HTMLElement {
    const heat = (m: number) => {
      const pct = m >= 1 ? Math.min(60, ((m - 1) / 0.6) * 60) : Math.min(60, ((1 - m) / 0.65) * 60);
      return `color-mix(in srgb, var(${m >= 1 ? '--ok' : '--danger'}) ${Math.round(pct)}%, var(--panel))`;
    };
    const head = h('tr', null, h('th', { scope: 'col' }, 'Damage type'), ...ARMOR_TYPES.map((a) => h('th', { scope: 'col' }, `${cap(a)} armor`)));
    const rowsEl = DAMAGE_TYPES.map((dt) => {
      const users = unitList.filter((u) => u.attack?.damageType === dt).map((u) => u.name);
      const th = h('th', { scope: 'row' }, h('span', { class: 'dk-mx__type' }, cap(dt)), h('span', { class: 'dk-mx__users' }, users.length ? users.join(', ') : 'No unit'));
      return h(
        'tr',
        null,
        th,
        ...ARMOR_TYPES.map((a) => {
          const m = DAMAGE_MATRIX[dt][a];
          const td = h('td', { class: 'num', style: `background:${heat(m)}`, tabindex: 0 }, `×${m.toFixed(2)}`);
          const holders = unitList.filter((u) => u.armor === a).map((u) => u.name);
          attachTooltip(td, { title: `${cap(dt)} against ${a} armor`, body: m > 1 ? 'Extra damage.' : m < 1 ? 'Reduced damage.' : 'Full damage.', stats: [{ label: 'Multiplier', value: `×${m}`, tone: m > 1 ? 'ok' : m < 1 ? 'danger' : 'dim' }, { label: 'Units with this armor', value: holders.join(', ') || 'Bases only' }] });
          return td;
        }),
      );
    });
    return h(
      'div',
      null,
      SectionHead('Damage table', 'Find the attack type and the armor type, then multiply the attack\'s damage by the number where they meet.'),
      h('div', { class: 'dk-mx__wrap' }, h('table', { class: 'dk-mx' }, h('thead', null, head), h('tbody', null, ...rowsEl))),
      h('div', { class: 'dk-mx__legend' }, h('span', { class: 'dk-mx__swatch is-bad' }), 'Resisted', h('span', { class: 'dk-mx__swatch' }), 'Full damage', h('span', { class: 'dk-mx__swatch is-good' }), 'Extra damage'),
    );
  }

  function render(): void {
    clear(body);
    frame.el.dataset.tab = tab;
    if (tab === 'units') {
      body.append(h('div', { class: 'dk-units' }, unitList_(), detail));
      paintDetail();
    } else if (tab === 'tiers') body.append(tiersView());
    else if (tab === 'realms') body.append(realmsView());
    else body.append(matrixView());
    sfx('tick');
  }
  render();
  return {
    el: frame.el,
    onShow: () => {
      ctx.setRealm(realm);
      focusFirst(frame.el, '.dk-tab[aria-selected="true"]');
    },
  };
}
