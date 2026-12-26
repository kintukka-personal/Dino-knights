// When a champion power set to Auto should go off. Pure, so it can be tested; the game turns the answer into a command.
import { BANNER, POWERS, STOMP, powerDef, type PowerId } from './data/champions';
import { championOf, powerBlocked } from './sim/champion';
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
export function autoPower(world: World, player: number, on: ReadonlySet<PowerId>): PowerId | null {
  if (on.size === 0 || world.over) return null;
  const hero = championOf(world, player);
  // Never open a fight: sleeping camps stay asleep until someone else wakes them.
  if (!hero || world.tick - hero.lastCombatTick > FIGHTING) return null;
  const near = (power: PowerId, foe: boolean, bases = false): Entity[] => {
    const reach = powerDef(power).radius * MT;
    return [...world.entities.values()].filter((e) => (e.owner !== player) === foe && (bases || !unitDef(e).isCarrier) && distMT(e, hero) <= reach + (isStructure(e) ? MT : 0) && (!foe || isEntityVisibleTo(world, e, player)));
  };
  const inTrouble = hero.hp < hero.maxHp * IN_TROUBLE;
  const worth: Record<PowerId, () => boolean> = {
    // Two enemies, or one big enough to take the whole blow. A base counts.
    stomp: () => {
      const foes = near('stomp', true, true).filter((e) => unitDef(e).layer !== 'air');
      return foes.length >= 2 || foes.some((e) => e.hp > STOMP.damage);
    },
    banner: () => {
      const friends = near('banner', false).filter((e) => world.tick - e.lastCombatTick <= FIGHTING);
      return inTrouble || friends.filter((e) => e.hp < e.maxHp * (1 - BANNER.heal)).length >= 2;
    },
    roar: () => {
      const foes = near('roar', true).length;
      return foes >= 3 || (inTrouble && foes > 0);
    },
  };
  for (const p of POWERS) if (on.has(p.id) && powerBlocked(world, player, p.id) === null && worth[p.id]()) return p.id;
  return null;
}
