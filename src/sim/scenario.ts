import { MAP_DIMENSIONS, sideRealms, type Difficulty, type GameConfig } from '../app/config';
import { nearestPassable } from './pathfinding';
import { spawn } from './entities';
import { createWorld, warbandRealm, type World } from './world';
import { updateVision } from './vision';
import { spawnChampion } from './champion';
import { MT } from './core';
import { startSiege } from './siege';
import { startStand } from './boons';
import { poolFor } from '../data/boons';
import { RIVALS, type RivalId } from '../data/rivals';
import { giveRelic } from './relics';
import { rescaleHp } from './entities';
import { UNITS } from '../data/defs';

/** Income multiplier applied to every computer opponent. */
export const DIFFICULTY_INCOME: Record<Difficulty, number> = { recruit: 0.75, warlord: 1, tyrant: 1.3 };

const START_ARMY = ['flanker', 'flanker', 'royal_guard', 'royal_guard'];

function placeArmy(world: World, owner: number, ids: string[], cx: number, cy: number, towards: { x: number; y: number }): void {
  const dirX = Math.sign(towards.x - cx);
  const dirY = Math.sign(towards.y - cy);
  ids.forEach((defId, i) => {
    const def = UNITS[defId];
    if (!def) return;
    const col = i % 2;
    const row = Math.floor(i / 2);
    const want = { x: cx + dirX * (4 + row * 2) + col * 2 - 1, y: cy + dirY * (4 + row * 2) + (col ? -1 : 1) };
    const t = nearestPassable(world.map, def.layer, want.x, want.y) ?? { x: cx, y: cy };
    spawn(world, owner, defId, t.x, t.y);
  });
}

/** How big Last Stand waves are. */
const SIEGE_STRENGTH: Record<Difficulty, number> = { recruit: 0.7, warlord: 1, tyrant: 1.35 };

/** The champion stands beside its base, on the side facing the map. */
function placeChampion(world: World, owner: number, cx: number, cy: number, towards: { x: number; y: number }): void {
  const t = nearestPassable(world.map, 'land', cx + Math.sign(towards.x - cx) * 3, cy + Math.sign(towards.y - cy) * 3) ?? { x: cx, y: cy };
  spawnChampion(world, owner, Math.round((t.x + 0.5) * MT), Math.round((t.y + 0.5) * MT));
}

/** Put a named warlord in charge of a side, with the decrees and relics they are known for. */
export function installRival(world: World, owner: number, id: RivalId): void {
  const p = world.players[owner];
  if (!p) return;
  p.rival = id;
  for (const d of RIVALS[id].decrees) if (!p.decrees.includes(d)) p.decrees.push(d);
  if (p.champion) for (const r of RIVALS[id].relics) giveRelic(world, owner, r);
  for (const e of world.entities.values()) if (e.owner === owner) rescaleHp(world, e);
}

/** Everything a fresh skirmish needs: map, every side, starting carriers and small armies, warbands. */
export function createSkirmish(config: GameConfig): World {
  const survival = config.mode === 'survival';
  const realms = survival ? [config.playerRealm, config.enemyRealm] : sideRealms(config);
  const world = createWorld({
    seed: config.seed,
    size: MAP_DIMENSIONS[config.mapSize],
    realms,
    neutralRealm: config.neutrals ? warbandRealm(realms) : null,
    fog: config.fog,
    resources: config.startingResources,
    roster: config.roster ?? 1,
  });
  world.pool = config.pool ?? 1;
  const { starts, width, height } = world.map;
  realms.forEach((_, id) => {
    const at = starts[id];
    if (!at) throw new Error('map has no start position for every side');
    // In Last Stand the other side has no base: its waves walk in from the edge of the map.
    if (survival && id > 0) return;
    spawn(world, id, 'siege_corps', at.x, at.y);
    // Armies face the opposite corner.
    placeArmy(world, id, START_ARMY, at.x, at.y, { x: width - 1 - at.x, y: height - 1 - at.y });
    placeChampion(world, id, at.x, at.y, { x: width - 1 - at.x, y: height - 1 - at.y });
    const p = world.players[id];
    if (p && id > 0) p.incomeMult = DIFFICULTY_INCOME[config.difficulty];
  });
  if (config.rival && !survival) installRival(world, 1, config.rival);
  if (survival) {
    startSiege(world, 1, 0, SIEGE_STRENGTH[config.difficulty]);
    startStand(world, 0, config.stand ?? { pool: poolFor(0), twists: [] });
  }
  updateVision(world);
  return world;
}
