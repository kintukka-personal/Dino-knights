import { DAMAGE_MATRIX, REALMS, ROSTER, UNITS, UNIT_ORDER, type ArmorType, type DamageType, type Realm, type UnitDef } from '../../data/defs';
import { beatenBy, beats } from '../hud/logic';

export const unitsOf = (realm: Realm): UnitDef[] => ROSTER[realm].map((id) => UNITS[id] as UnitDef);
export const ALL_UNITS: readonly UnitDef[] = UNIT_ORDER.map((id) => UNITS[id] as UnitDef);
const byName = new Map(ALL_UNITS.map((u) => [u.name, u]));
const named = (names: string[]): UnitDef[] => names.flatMap((n) => byName.get(n) ?? []);

/** What this realm's players pay and wait for a unit. */
export const costIn = (u: UnitDef, realm: Realm): { feed: number; iron: number } => ({ feed: Math.round(u.cost.feed * REALMS[realm].costMult), iron: Math.round(u.cost.iron * REALMS[realm].costMult) });
export const trainSeconds = (u: UnitDef, realm: Realm): number => Math.round(u.buildTime * REALMS[realm].trainTimeMult * 10) / 10;

export interface Matchups {
  good: UnitDef[];
  bad: UnitDef[];
  /** built to destroy bases */
  bases: boolean;
}

/** The enemies this unit beats and loses to for the same money, out of every unit in the other realms. */
export function matchups(unit: UnitDef, realm: Realm): Matchups {
  const foes = [...new Set((['crown', 'horde', 'marsh'] as const).filter((r) => r !== realm).flatMap((r) => ROSTER[r]))];
  // Being "good against" a unit it can barely hurt back is no use to a healer or an agent, who are not there to fight.
  const fights = unit.cls !== 'infiltrator' && !unit.traits.some((t) => t.id === 'mend');
  return { good: fights ? named(beats(unit, foes, 4)) : [], bad: named(beatenBy(unit, foes, 4)), bases: unit.cls === 'breaker' || unit.cls === 'artillery' };
}

export const dps = (u: UnitDef): number => (u.attack ? u.attack.damage / u.attack.cooldown : 0);
export const dealsBy = (type: DamageType): UnitDef[] => ALL_UNITS.filter((u) => u.attack?.damageType === type);
export const wears = (armor: ArmorType): UnitDef[] => ALL_UNITS.filter((u) => u.armor === armor);

/** A worked example for one cell of the damage table: the numbers before and after armor. */
export function example(type: DamageType, armor: ArmorType): string | null {
  const by = dealsBy(type)[0];
  const on = wears(armor).find((u) => u.id !== by?.id && (u.layer !== 'air' || by?.attack?.canHitAir));
  if (!by?.attack || !on) return null;
  const dealt = Math.round(by.attack.damage * DAMAGE_MATRIX[type][armor]);
  const extra = armor === 'structure' && by.traits.some((t) => t.id === 'ram');
  return extra ? null : `A ${by.name} deals ${by.attack.damage} damage per hit, and ${dealt} against ${on.isCarrier ? 'a base' : on.name.endsWith('s') ? on.name : `a ${on.name}`}.`;
}

export interface StatRange {
  hp: number;
  speed: number;
  sight: number;
  damage: number;
  dps: number;
  range: number;
}

/** The highest value of each stat among units that fight, so a bar shows how a unit compares. The Siege Corps would dwarf the rest. */
export function statMax(): StatRange {
  const list = ALL_UNITS.filter((u) => !u.isCarrier);
  const top = (f: (u: UnitDef) => number): number => Math.max(...list.map(f));
  return { hp: top((u) => u.hp), speed: top((u) => u.speed), sight: top((u) => u.sight), damage: top((u) => u.attack?.damage ?? 0), dps: top(dps), range: top((u) => u.attack?.range ?? 0) };
}
