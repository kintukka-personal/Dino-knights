import { BASE_TIERS, FIRST_ROSTER, REALMS, ROSTER, UNITS, counterpart, type Layer, type Realm, type UnitDef } from '../data/defs';
import { MT, toMT } from './core';
import { WATER, inBounds, tileIndex, terrainAt } from './map';
import { DECREE, type DecreeId } from '../data/decrees';
import { BOON } from '../data/boons';
import { RELIC } from '../data/relics';
import { hasRelic } from './relicstate';
import { hasBoon } from './standstate';
import type { Entity, Player, World } from './types';

export function unitDef(e: Entity): UnitDef {
  const def = UNITS[e.defId];
  if (!def) throw new Error(`unknown unit def: ${e.defId}`);
  return def;
}

export function realmOf(world: World, owner: number) {
  const p = world.players[owner];
  return REALMS[p ? p.realm : 'crown'];
}

/** Movement layer for pathfinding: Marsh land units can wade, so they path as amphibious. */
export function layerOf(world: World, e: Entity): Layer {
  const def = unitDef(e);
  if (def.layer === 'land' && realmOf(world, e.owner).wadeLandUnits) return 'amphibious';
  return def.layer;
}

/**
 * Body radius used for separation and reach, in tiles. A planted base is as wide as its 3x3 footprint (the pathfinder
 * already routes around it); a carrier on the move is slimmer so it can squeeze past its parent base.
 */
export function collisionRadius(e: Entity): number {
  const def = unitDef(e);
  if (!def.isCarrier) return def.radius;
  return e.state === 'moving' || e.state === 'idle' ? 0.9 : 1.5;
}

export const hasDecree = (world: World, owner: number, id: DecreeId): boolean => world.players[owner]?.decrees.includes(id) === true;

export const isStructure = (e: Entity): boolean => unitDef(e).isCarrier === true && e.state === 'planted';
export const isAir = (e: Entity): boolean => unitDef(e).layer === 'air';

export function inWater(world: World, e: Entity): boolean {
  return terrainAt(world.map, Math.floor(e.x / MT), Math.floor(e.y / MT)) === WATER;
}

export function baseMaxHp(world: World, e: Entity): number {
  const def = unitDef(e);
  if (!def.isCarrier) return Math.round(def.hp * (1 + e.vet.hp) * (hasDecree(world, e.owner, 'hides') ? 1.2 : 1) * (def.isChampion && hasDecree(world, e.owner, 'oath') ? 1 + DECREE.oath : 1) * (def.isChampion && hasBoon(world, e.owner, 'giant') ? 1 + BOON.giant.hp : 1) * (def.isChampion && hasRelic(world, e.owner, 'scale') ? 1 + RELIC.scale : 1));
  const tier = BASE_TIERS[e.tier - 1];
  return Math.round(def.hp * (tier?.hpMultiplier ?? 1) * realmOf(world, e.owner).baseHpMult * (hasDecree(world, e.owner, 'walls') ? 1.3 : 1));
}

/** What a side trains, in grid order. */
export const rosterOf = (world: World, owner: number): readonly string[] => (world.roster === 1 ? FIRST_ROSTER : ROSTER[world.players[owner]?.realm ?? 'crown']);

/** Text that names units by their first-roster id in braces, such as "{breacher}s", with this side's own names filled in. */
export const nameUnits = (world: World, owner: number, text: string): string => text.replace(/\{(\w+)\}/g, (_, id: string) => UNITS[unitFor(world, owner, id)]?.name ?? id);

/** This side's own unit for a job. Maps, missions and the computer name units from the first roster; each realm sends its own. */
export const unitFor = (world: World, owner: number, defId: string): string => (world.roster === 1 ? defId : counterpart(defId, world.players[owner]?.realm ?? 'crown'));

/** `from` is the realm the unit comes from when that isn't its owner's: allies keep their own units. */
export function createEntity(world: World, owner: number, wanted: string, x: number, y: number, tier = 1, from?: Realm): Entity {
  const defId = from && world.roster !== 1 ? counterpart(wanted, from) : unitFor(world, owner, wanted);
  const def = UNITS[defId];
  if (!def) throw new Error(`unknown unit def: ${defId}`);
  const e: Entity = {
    id: world.nextId++, owner, defId, x, y, px: x, py: y, hp: def.hp, maxHp: def.hp,
    path: [], state: 'idle', order: { type: 'none' }, plan: [], target: 0, cooldown: 0, timer: 0, tier, upgrading: false,
    queue: [], rally: null, facing: 1, cloaked: false, hitFlash: 0, vet: { hp: 0, damage: 0 },
    runUp: 0, stillTicks: 0, lastCombatTick: -1000, stuck: 0, post: false, captureProgress: 0, home: null, kills: 0, rank: 0, shieldedUntil: 0, hastedUntil: 0, miredUntil: 0, venomUntil: 0, hiddenUntil: 0, frozenUntil: 0, ralliedUntil: 0, burnUntil: 0, burnBy: 0, burnOwner: 0, risen: false, pace: 0,
  };
  e.maxHp = baseMaxHp(world, e);
  e.hp = e.maxHp;
  world.entities.set(e.id, e);
  return e;
}

/** Recompute maximum health after a bonus changes, keeping the share of health left. */
export function rescaleHp(world: World, e: Entity): void {
  const frac = e.hp / e.maxHp;
  e.maxHp = baseMaxHp(world, e);
  e.hp = Math.max(1, Math.round(e.maxHp * frac));
}

/** Spawn at the centre of a tile. */
export function spawn(world: World, owner: number, defId: string, tileX: number, tileY: number, tier = 1, from?: Realm): Entity {
  return createEntity(world, owner, defId, toMT(tileX + 0.5), toMT(tileY + 0.5), tier, from);
}

/** Mark or clear the 3x3 tile footprint of a planted base. */
export function setFootprint(world: World, e: Entity, on: boolean): void {
  const tx = Math.floor(e.x / MT);
  const ty = Math.floor(e.y / MT);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (inBounds(world.map, tx + dx, ty + dy)) world.map.blocked[tileIndex(world.map, tx + dx, ty + dy)] = on ? 1 : 0;
    }
  }
}

export function carriersOf(world: World, owner: number): Entity[] {
  const out: Entity[] = [];
  for (const e of world.entities.values()) if (e.owner === owner && unitDef(e).isCarrier) out.push(e);
  return out.sort((a, b) => a.id - b.id);
}

export function player(world: World, id: number): Player {
  const p = world.players[id];
  if (!p) throw new Error(`unknown player ${id}`);
  return p;
}

export function distMT(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.floor(Math.sqrt(dx * dx + dy * dy));
}
