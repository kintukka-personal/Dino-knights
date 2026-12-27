// Traits that reach other units: a Warden's shelter and a Mender's healing.
import { TRAIT, hasTrait } from '../data/defs';
import { MT } from './core';
import { distMT, unitDef } from './entities';
import type { Entity, World } from './types';

const REACH = TRAIT.reach * MT;

/** Another unit on the same side with this trait stands close enough to help. */
export function helped(world: World, e: Entity, trait: string): boolean {
  if (world.roster === 1) return false;
  for (const o of world.entities.values()) if (o.owner === e.owner && o.id !== e.id && hasTrait(unitDef(o), trait) && distMT(o, e) <= REACH) return true;
  return false;
}

/** Once a second: everyone near a Mender heals. Bases don't. */
export function stepMend(world: World): void {
  if (world.roster === 1) return;
  const menders = [...world.entities.values()].filter((e) => hasTrait(unitDef(e), 'mend'));
  if (menders.length === 0) return;
  for (const e of world.entities.values()) {
    if (e.hp >= e.maxHp || unitDef(e).isCarrier) continue;
    if (menders.some((m) => m.owner === e.owner && m.id !== e.id && distMT(m, e) <= REACH)) e.hp = Math.min(e.maxHp, e.hp + TRAIT.mend);
  }
}
