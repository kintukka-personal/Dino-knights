// When a champion power set to Auto should go off. Pure, so it can be tested; the game turns the answer into a command.
import { BANNER, RAIN, STOMP, powerDef, type PowerId, type PowerSlot } from './data/champions';
import { championOf, powerBlocked, sidePowers } from './sim/champion';
import { MT, TICK_RATE } from './sim/core';
import { distMT, isStructure, unitDef } from './sim/entities';
import type { Entity, World } from './sim/types';
import { isEntityVisibleTo } from './sim/vision';

/** Four looks a second: quick enough to feel instant, and it never fires two powers at once. */
export const AUTO_CAST_TICKS = TICK_RATE / 4;
const FIGHTING = 2 * TICK_RATE;
/** Below this share of health the champion spends a power on itself. */
const IN_TROUBLE = 0.4;

/** The next power worth casting right now, or null. Only looks at what the player can see. */
export function autoPower(world: World, player: number, on: ReadonlySet<PowerSlot>): PowerId | null {
  if (on.size === 0 || world.over) return null;
  const hero = championOf(world, player);
  // Never open a fight: sleeping camps stay asleep until someone else wakes them.
  if (!hero || world.tick - hero.lastCombatTick > FIGHTING) return null;
  const near = (power: PowerId, foe: boolean, bases = false): Entity[] => {
    const reach = powerDef(power).radius * MT;
    return [...world.entities.values()].filter((e) => (e.owner !== player) === foe && (bases || !unitDef(e).isCarrier) && distMT(e, hero) <= reach + (isStructure(e) ? MT : 0) && (!foe || isEntityVisibleTo(world, e, player)));
  };
  const inTrouble = hero.hp < hero.maxHp * IN_TROUBLE;
  const fighting = (power: PowerId): Entity[] => near(power, false).filter((e) => world.tick - e.lastCombatTick <= FIGHTING);
  // Two enemies, or one big enough to take the whole blow. A base counts.
  const strike = (power: PowerId, air: boolean) => (): boolean => {
    const foes = near(power, true, true).filter((e) => air || unitDef(e).layer !== 'air');
    return foes.length >= 2 || foes.some((e) => e.hp > STOMP.damage);
  };
  const heal = (power: PowerId, share: number) => (): boolean => inTrouble || fighting(power).filter((e) => e.hp < e.maxHp * (1 - share)).length >= 2;
  // Three of ours in the fight, champion included.
  const boost = (power: PowerId) => (): boolean => fighting(power).length >= 3;
  const worth: Record<PowerId, () => boolean> = {
    stomp: strike('stomp', false),
    mire: strike('mire', false),
    rampage: () => inTrouble || strike('rampage', true)(),
    banner: heal('banner', BANNER.heal),
    rain: heal('rain', RAIN.heal),
    battlecry: boost('battlecry'),
    shieldwall: () => inTrouble || boost('shieldwall')(),
    mist: () => inTrouble || boost('mist')(),
    roar: () => {
      const foes = near('roar', true).length;
      return foes >= 3 || (inTrouble && foes > 0);
    },
  };
  const pick = sidePowers(world, player).find((p, i) => on.has(i as PowerSlot) && powerBlocked(world, player, p.id) === null && worth[p.id]());
  return pick?.id ?? null;
}
