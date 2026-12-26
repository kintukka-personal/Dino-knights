// Lookups for boons and twists, apart from their rules so that any system can ask without importing them.
import type { BoonId, TwistId } from '../data/boons';
import type { World } from './types';

export const hasBoon = (world: World, owner: number, id: BoonId): boolean => world.stand !== null && world.stand.owner === owner && world.stand.boons.includes(id);
export const hasTwist = (world: World, id: TwistId): boolean => world.stand !== null && world.stand.twists.includes(id);
