import { MT, toMT } from './core';
import { distMT, layerOf, spawn } from './entities';
import { findPath, nearestPassable } from './pathfinding';
import type { Camp } from './map';
import type { Entity, World } from './types';

const ROSTERS: string[][] = [
  [],
  ['royal_guard', 'flanker', 'flanker'],
  ['royal_guard', 'royal_guard', 'flanker', 'flanker', 'flanker', 'powderback'],
  ['tyrant_rider', 'breacher', 'royal_guard', 'royal_guard', 'flanker', 'flanker', 'flanker', 'powderback'],
];

/** Place mercenary warbands on every camp, each tethered to its camp centre. */
export function spawnCamps(world: World, neutralPlayer: number): void {
  for (const camp of world.map.camps) spawnCamp(world, neutralPlayer, camp);
}

/** A camp the map didn't come with. */
export function addCamp(world: World, owner: number, camp: Camp): void {
  world.map.camps.push(camp);
  spawnCamp(world, owner, camp);
}

function spawnCamp(world: World, owner: number, camp: Camp): void {
  const roster = ROSTERS[Math.max(1, Math.min(3, camp.strength))] ?? [];
  roster.forEach((defId, i) => {
    const ring = 1 + Math.floor(i / 4);
    const a = (i % 4) * 2 + (ring % 2);
    const dx = [0, 1, 1, 1, 0, -1, -1, -1, 0][a % 8] ?? 0;
    const dy = [-1, -1, 0, 1, 1, 1, 0, -1, -1][a % 8] ?? 0;
    const t = nearestPassable(world.map, 'land', camp.x + dx * ring, camp.y + dy * ring) ?? { x: camp.x, y: camp.y };
    const e = spawn(world, owner, defId, t.x, t.y);
    e.home = { x: toMT(camp.x + 0.5), y: toMT(camp.y + 0.5) };
  });
}

/** Tether neutrals: send strays home and hold camp when nothing is nearby. */
export function stepNeutral(world: World, e: Entity): void {
  if (!e.home) return;
  const dHome = distMT(e, e.home);
  const returning = e.order.type === 'move';
  if (returning) {
    if (dHome < 1.5 * MT) {
      e.order = { type: 'none' };
      e.path = [];
      e.state = 'idle';
    }
    return;
  }
  const target = e.target ? world.entities.get(e.target) : undefined;
  if (dHome > 11 * MT || (!target && dHome > 2.5 * MT && e.state === 'idle')) {
    e.target = 0;
    e.order = { type: 'move', x: e.home.x, y: e.home.y };
    e.path = findPath(world.map, layerOf(world, e), e.x, e.y, e.home.x, e.home.y);
    e.state = e.path.length > 0 ? 'moving' : 'idle';
  }
}
