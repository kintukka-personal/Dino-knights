// Decrees: the first time a side reaches each base tier it is offered three, and keeps one.
import { DECREES, DECREE_IDS, FIRST_DECREES, type DecreeId } from '../data/decrees';
import { UNITS, type UnitDef } from '../data/defs';
import { carriersOf, createEntity, rescaleHp, unitFor } from './entities';
import { spawnPoint } from './production';
import type { CommandResult, World } from './types';

const VAULT = 400;
const FREE: Partial<Record<DecreeId, { unit: string; n: number }>> = { levy: { unit: 'flanker', n: 3 }, riders: { unit: 'tyrant_rider', n: 2 } };

/** Once per second: hand out an offer when a planted base outgrows the last reward. */
export function stepDecrees(world: World): void {
  for (const p of world.players) {
    if (p.isNeutral || p.eliminated || p.offer || p.id === world.siege?.player) continue;
    const top = carriersOf(world, p.id).reduce((n, b) => (b.state === 'planted' ? Math.max(n, b.tier) : n), 1);
    if (top <= p.decreeTier) continue;
    p.decreeTier++;
    const pool = (world.pool === 1 ? DECREE_IDS.slice(0, FIRST_DECREES) : DECREE_IDS).filter((d) => !p.decrees.includes(d));
    const offer: DecreeId[] = [];
    while (offer.length < 3 && pool.length > 0) offer.push(...pool.splice(world.rng.int(pool.length), 1));
    if (offer.length === 0) continue;
    p.offer = offer;
    world.events.push({ type: 'decreeOffer', owner: p.id });
  }
}

export function chooseDecree(world: World, owner: number, id: DecreeId): CommandResult {
  const p = world.players[owner];
  if (!p?.offer?.includes(id) || !DECREES[id]) return { ok: false, reason: "That decree isn't available right now." };
  p.offer = null;
  p.decrees.push(id);
  if (id === 'hides' || id === 'walls' || id === 'oath') for (const e of world.entities.values()) if (e.owner === owner) rescaleHp(world, e);
  if (id === 'windfall') {
    p.feed += VAULT;
    p.iron += VAULT;
  }
  const free = FREE[id];
  if (free) {
    const base = carriersOf(world, owner).find((b) => b.state === 'planted');
    for (let i = 0; base && i < free.n; i++) {
      const at = spawnPoint(world, base, UNITS[unitFor(world, owner, free.unit)] as UnitDef);
      createEntity(world, owner, free.unit, at.x, at.y);
    }
  }
  world.events.push({ type: 'decree', owner, decree: id });
  return { ok: true };
}
