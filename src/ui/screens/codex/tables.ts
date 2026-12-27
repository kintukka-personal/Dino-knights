// Codex: base tiers, realms and the damage table.
import { BASE_TIERS, DAMAGE_MATRIX, REALMS, UNITS, type Realm, type UnitDef } from '../../../data/defs';
import { CHAMPIONS } from '../../../data/champions';
import { Card, Panel } from '../../kit/components';
import { fmt, h, type Child } from '../../kit/h';
import { iconEl, realmIcon } from '../../kit/icons';
import { ARMOR, ARMOR_TYPES, change, changeTone, DAMAGE, DAMAGE_TYPES, damageLine } from '../../kit/kinds';
import { attachTooltip } from '../../kit/tooltip';
import { dealsBy, example, unitsOf, wears } from '../derive';
import type { ShellServices } from '../types';
import { drawnIn, unitChip } from './units';

const REALM_IDS: readonly Realm[] = ['crown', 'horde', 'marsh'];
const intro = (text: string): HTMLElement => h('p', { class: 'dk-codex__intro' }, text);

export function tiersView(services: ShellServices, realm: Realm, openUnit: (id: string) => void): HTMLElement {
  const units = unitsOf(realm);
  const hp = (UNITS['siege_corps'] as UnitDef).hp * REALMS[realm].baseHpMult;
  const row = (label: string, ...value: Child[]) => h('div', { class: 'dk-tier__row' }, h('span', null, label), h('b', null, ...value));
  return h('div', null,
    intro('You can upgrade a base three times. Every meat rack or gray rock in reach is a source of feed or iron.'),
    h('div', { class: 'dk-tiers' }, ...BASE_TIERS.map((t) => {
      const art = services.tierSpriteFor?.(t.tier, realm) ?? services.spriteFor('siege_corps', realm);
      const unlocks = units.filter((u) => u.minTier === t.tier);
      const d = t.defense;
      return Card({ class: 'dk-tier', realm },
        h('div', { class: 'dk-tier__art' }, art && h('img', { src: art, alt: `${t.name} base`, draggable: 'false' })),
        h('h3', { class: 'dk-tier__name' }, t.name),
        h('p', { class: 'dk-tier__blurb' }, t.blurb),
        row('Upgrade cost', t.upgradeCost ? [iconEl('wheat'), String(t.upgradeCost.feed), iconEl('gem'), String(t.upgradeCost.iron)] : 'Free'),
        row('Upgrade time', t.upgradeTime ? `${t.upgradeTime} seconds` : 'None'),
        row('Health', Math.round(hp * t.hpMultiplier).toLocaleString('en-US')),
        row('Population limit', `+${t.popCap}`),
        row('Reach', `${t.buildRadius} tiles`),
        row('From each source', `${fmt(Math.round(t.income * REALMS[realm].harvestMult))} a second`),
        row('Damage', h('span', { class: `dk-tier__dmg is-${d.damageType}` }, iconEl(DAMAGE[d.damageType].icon), `${Math.round(d.damage * REALMS[realm].baseDefMult)} ${d.damageType}`)),
        row('Range', `${d.range} tiles`),
        h('div', { class: 'dk-tier__unlocks' }, h('h4', null, 'New units'), unlocks.length ? h('div', { class: 'dk-chips' }, ...unlocks.map((u) => unitChip(services, u, realm, () => openUnit(u.id)))) : h('p', null, 'None')));
    })));
}

export function realmsView(services: ShellServices, openUnit: (id: string, realm: Realm) => void): HTMLElement {
  return h('div', null,
    intro('Each realm has its own bonuses. All three fill the same nine roles, and each has one unique unit.'),
    h('div', { class: 'dk-realms' }, ...REALM_IDS.map((r) => {
      const d = REALMS[r];
      const face = services.portraitFor('champion', r);
      return Card({ realm: r, class: 'dk-realmfull' },
        h('div', { class: 'dk-realmfull__art' }, face && h('img', { src: face, alt: CHAMPIONS[r].name, draggable: 'false' })),
        h('div', { class: 'dk-realmfull__top' }, h('h3', { class: 'dk-realmfull__name' }, iconEl(realmIcon(r)), d.name), h('p', null, d.playstyle)),
        h('ul', { class: 'dk-perks' }, ...d.perks.map((p) => h('li', null, h('b', null, p.name), h('span', null, p.desc)))),
        ...unitsOf(r).map((u) => {
          const src = services.spriteFor(u.id, r);
          return h('button', { type: 'button', class: `dk-realmunit ${u.cls === 'special' ? 'is-special' : ''}`, onClick: () => openUnit(u.id, r) },
            h('span', { class: 'dk-chip__img' }, src && h('img', { src, alt: '', draggable: 'false' })),
            h('span', null, h('b', null, u.name), h('span', null, u.role)),
            u.cls === 'special' ? h('em', null, 'Unique') : null);
        }));
    })));
}

export function damageView(services: ShellServices, openUnit: (id: string) => void): HTMLElement {
  const chips = (units: UnitDef[]) => h('div', { class: 'dk-chips' }, ...units.map((u) => unitChip(services, u, drawnIn(u, 'crown'), () => openUnit(u.id))));
  const head = h('tr', null, h('td', null), ...ARMOR_TYPES.map((x) => h('th', { scope: 'col' }, ARMOR[x].short, x === 'structure' ? null : h('span', { class: 'dk-mx__word' }, ' armor'))));
  const rows = DAMAGE_TYPES.map((d) => h('tr', null,
    h('th', { scope: 'row' }, h('span', { class: `dk-mx__type is-${d}` }, iconEl(DAMAGE[d].icon), DAMAGE[d].label)),
    ...ARMOR_TYPES.map((x) => {
      const m = DAMAGE_MATRIX[d][x];
      const depth = Math.round(Math.min(1, Math.abs(m - 1) / 0.6) * 55);
      const td = h('td', { class: `num is-${changeTone(m)}`, style: `--depth:${depth}%`, tabindex: 0 }, change(m));
      attachTooltip(td, { title: `${DAMAGE[d].label} against ${ARMOR[x].label.toLowerCase()}`, body: damageLine(d, x), example: example(d, x) ?? undefined, below: true });
      return td;
    })));
  const group = (label: Child, units: UnitDef[]) => h('div', { class: 'dk-mxgroup' }, h('h4', null, label), chips(units));
  return h('div', null,
    intro('Every attack has a damage type. Find it on the left, then read across to see how well it works against each kind of armor.'),
    h('div', { class: 'dk-mx__wrap' }, h('table', { class: 'dk-mx' }, h('thead', null, head), h('tbody', null, ...rows))),
    h('div', { class: 'dk-mxlists' },
      Panel({ title: 'Units by damage type', icon: 'crosshair', tight: true }, ...DAMAGE_TYPES.map((d) => group(h('span', { class: `dk-mx__type is-${d}` }, iconEl(DAMAGE[d].icon), DAMAGE[d].label), dealsBy(d)))),
      Panel({ title: 'Units by armor', icon: 'shield', tight: true }, ...ARMOR_TYPES.filter((x) => x !== 'structure').map((x) => group(ARMOR[x].label, wears(x))))));
}
