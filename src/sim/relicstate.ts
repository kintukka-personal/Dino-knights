// Lookups for relics, apart from their rules so that any system can ask without importing them.
import { AURA, type RelicId } from '../data/relics';
import { MT } from './core';
import type { Entity, World } from './types';

export const hasRelic = (world: World, owner: number, id: RelicId): boolean => world.players[owner]?.relics.includes(id) === true;

/** The unit stands close enough to its champion for an army relic to reach it. The champion counts too. */
export function inAura(world: World, e: Entity, id: RelicId): boolean {
  if (!hasRelic(world, e.owner, id)) return false;
  const hero = world.entities.get(world.players[e.owner]?.champion?.id ?? 0);
  if (!hero) return false;
  const dx = e.x - hero.x;
  const dy = e.y - hero.y;
  return dx * dx + dy * dy <= (AURA * MT) ** 2;
}
