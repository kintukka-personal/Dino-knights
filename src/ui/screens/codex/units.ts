// Codex, Units: everything one realm can train, and how the chosen unit compares.
import { BASE_TIERS, DAMAGE_MATRIX, REALMS, realmsOf, type Realm, type UnitDef } from '../../../data/defs';
import { Card, Panel, StatBar, setSelected } from '../../kit/components';
import { clear, fmt, h, type Child } from '../../kit/h';
import { iconEl, realmIcon, type IconName } from '../../kit/icons';
import { ARMOR, ARMOR_TYPES, change, changeTone, armorTip, DAMAGE, DAMAGE_TYPES, damageLine, damageTip, KindBadge, LAYER, reachBadge } from '../../kit/kinds';
import { attachTooltip } from '../../kit/tooltip';
import { costIn, dps, matchups, statMax, trainSeconds, unitsOf } from '../derive';
import type { ShellServices } from '../types';

const max = statMax();
const tierName = (n: number): string => BASE_TIERS[n - 1]?.name ?? '';
const a = (name: string): string => (/^[AEIOU]/.test(name) ? `an ${name}` : `a ${name}`);

/** A small picture with a name, for lists of units. */
export function unitChip(services: ShellServices, u: UnitDef, realm: Realm, onClick?: () => void): HTMLElement {
  const src = services.spriteFor(u.id, realm);
  const inner: Child[] = [h('span', { class: 'dk-chip__img' }, src && h('img', { src, alt: '', draggable: 'false' })), h('span', { class: 'dk-chip__name' }, u.name)];
  return onClick ? h('button', { type: 'button', class: 'dk-chip', onClick }, ...inner) : h('span', { class: 'dk-chip' }, ...inner);
}
/** The realm to draw a unit in: this one if it trains the unit. */
export const drawnIn = (u: UnitDef, realm: Realm): Realm => (realmsOf(u.id).includes(realm) ? realm : (realmsOf(u.id)[0] ?? realm));

const cost = (icon: IconName, label: string, value: string): HTMLElement => h('li', null, iconEl(icon), h('span', null, label), h('b', { class: 'num' }, value));

function armorCells(cells: { icon?: IconName; kind?: string; label: string; mult: number; tip: string }[]): HTMLElement {
  return h('ul', { class: 'dk-mults' }, ...cells.map((c) => {
    const el = h('li', { class: `is-${changeTone(c.mult)}`, tabindex: 0 }, h('span', { class: `dk-mults__type ${c.kind ? `is-${c.kind}` : ''}` }, c.icon && iconEl(c.icon), c.label), h('b', { class: 'num' }, change(c.mult)));
    attachTooltip(el, { title: c.label, body: c.tip });
    return el;
  }));
}

type OpenUnit = (id: string, realm: Realm) => void;

function detailOf(services: ShellServices, u: UnitDef, realm: Realm, openUnit: OpenUnit): Child[] {
  const src = services.spriteFor(u.id, realm);
  const atk = u.attack;
  const price = costIn(u, realm);
  const only = realmsOf(u.id).length === 1 && u.cls === 'special';
  const m = matchups(u, realm);
  const list = (units: UnitDef[], extra?: Child) => h('div', { class: 'dk-chips' }, extra, ...units.map((x) => unitChip(services, x, drawnIn(x, realm), () => openUnit(x.id, drawnIn(x, realm)))));
  return [
    h('div', { class: 'dk-hero' },
      h('div', { class: 'dk-hero__stage' }, src ? h('img', { src, alt: `${u.name}, riding a ${u.dino}`, draggable: 'false' }) : iconEl('crown')),
      h('div', { class: 'dk-hero__text' },
        h('p', { class: 'dk-hero__dino' }, `${u.role} · ${u.dino}`),
        h('h2', { class: 'dk-hero__name' }, u.name),
        h('p', { class: 'dk-hero__blurb' }, u.blurb),
        h('div', { class: 'dk-hero__badges' },
          reachBadge(u),
          atk && KindBadge(atk.damageType, `${DAMAGE[atk.damageType].label} damage`, DAMAGE[atk.damageType].icon, damageTip(atk.damageType)),
          KindBadge('armor', u.isCarrier ? 'Base armor' : ARMOR[u.armor].label, 'shield', armorTip(u.armor, u.isCarrier ? 'Base armor' : undefined)),
          KindBadge(u.layer, LAYER[u.layer].label, LAYER[u.layer].icon, LAYER[u.layer].hint),
          only ? KindBadge('realm', `${REALMS[realm].name} only`, realmIcon(realm), 'Other realms can\'t train this unit.') : null),
        h('ul', { class: 'dk-costs' },
          cost('wheat', 'Feed', fmt(price.feed)), cost('gem', 'Iron', fmt(price.iron)), cost('people', 'Population', fmt(u.pop)), cost('hourglass', 'Training', `${fmt(trainSeconds(u, realm))} seconds`), cost('house', 'Needs', a(tierName(u.minTier)))))),
    h('ul', { class: 'dk-traits' }, ...u.traits.map((t) => h('li', null, h('b', null, t.name), h('span', null, t.desc)))),
    h('div', { class: 'dk-unitdetail__cols' },
      Panel({ title: 'Stats', icon: 'sliders', tight: true },
        h('div', { class: 'dk-statlist' },
          StatBar({ label: 'Health', icon: 'heart', value: u.hp, max: max.hp, display: fmt(u.hp), tone: 'realm' }),
          ...(atk ? [
            StatBar({ label: 'Damage per hit', icon: 'crosshair', value: atk.damage, max: max.damage, display: fmt(atk.damage), tone: 'realm' }),
            StatBar({ label: 'Damage per second', icon: 'bolt', value: dps(u), max: max.dps, display: dps(u).toFixed(1), tone: 'realm', hint: 'Average damage while attacking, before armor.' }),
            StatBar({ label: 'Range', icon: 'target', value: atk.range, max: max.range, display: `${fmt(atk.range)} tiles`, tone: 'realm' }),
          ] : []),
          StatBar({ label: 'Speed', icon: 'speed', value: u.speed, max: max.speed, display: fmt(u.speed), tone: 'realm', hint: 'Tiles it covers in one second.' }),
          StatBar({ label: 'Sight', icon: 'eye', value: u.sight, max: max.sight, display: `${fmt(u.sight)} tiles`, tone: 'realm' }))),
      Panel({ title: 'Matchups', icon: 'sword', tight: true },
        h('div', { class: 'dk-matchups' },
          m.good.length || m.bases ? [h('h4', { class: 'is-good' }, 'Good against'), list(m.good, m.bases ? h('span', { class: 'dk-chip' }, h('span', { class: 'dk-chip__img' }, iconEl('house')), h('span', { class: 'dk-chip__name' }, 'Bases')) : null)] : null,
          m.bad.length ? [h('h4', { class: 'is-bad' }, 'Watch out for'), list(m.bad)] : null,
          m.good.length || m.bad.length || m.bases ? null : h('p', null, 'No enemy unit has a clear advantage over it.'))),
      atk ? Panel({ title: 'Damage it deals', icon: DAMAGE[atk.damageType].icon, tight: true }, armorCells(ARMOR_TYPES.map((x) => ({ label: ARMOR[x].short, mult: DAMAGE_MATRIX[atk.damageType][x], tip: damageLine(atk.damageType, x) })))) : null,
      Panel({ title: 'Damage it takes', icon: 'shield', tight: true }, armorCells(DAMAGE_TYPES.map((d) => ({ label: DAMAGE[d].label, icon: DAMAGE[d].icon, kind: d, mult: DAMAGE_MATRIX[d][u.armor], tip: damageLine(d, u.armor) }))))),
  ];
}

export function unitsView(services: ShellServices, realm: Realm, selected: string, onPick: (id: string) => void, openUnit: OpenUnit): HTMLElement {
  const units = unitsOf(realm);
  const detail = h('div', { class: 'dk-unitdetail' });
  const rows = new Map<string, HTMLElement>();
  const pick = (u: UnitDef): void => {
    for (const [id, r] of rows) {
      setSelected(r, id === u.id);
      r.setAttribute('aria-selected', String(id === u.id));
    }
    clear(detail);
    detail.append(...detailOf(services, u, realm, openUnit).filter((x): x is Node => x instanceof Node));
    onPick(u.id);
  };
  const list = h('div', { class: 'dk-unitlist', role: 'listbox', 'aria-label': 'Units' });
  const order: UnitDef[] = [];
  for (const t of BASE_TIERS) {
    const here = units.filter((u) => u.minTier === t.tier);
    if (here.length === 0) continue;
    list.appendChild(h('h3', { class: 'dk-unitlist__tier' }, t.name));
    for (const u of here) {
      order.push(u);
      const src = services.spriteFor(u.id, realm);
      const row = Card({ role: 'option', class: 'dk-unitrow', onClick: () => pick(u), label: `${u.name}, ${u.role}` },
        h('span', { class: 'dk-unitrow__img' }, src && h('img', { src, alt: '', draggable: 'false' })),
        h('span', { class: 'dk-unitrow__text' }, h('span', { class: 'dk-unitrow__name' }, u.name), h('span', { class: 'dk-unitrow__role' }, u.role)));
      rows.set(u.id, row);
      list.appendChild(row);
    }
  }
  let at = Math.max(0, order.findIndex((u) => u.id === selected));
  list.addEventListener('keydown', (ev) => {
    const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
    const from = order.findIndex((u) => rows.get(u.id)?.classList.contains('is-selected'));
    const next = order[from + step];
    if (!step || !next) return;
    ev.preventDefault();
    at = from + step;
    pick(next);
    rows.get(next.id)?.focus();
  });
  const first = order[at];
  if (first) pick(first);
  return h('div', { class: 'dk-units' }, list, detail);
}
