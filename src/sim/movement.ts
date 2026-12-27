import { hasTrait } from '../data/defs';
import { RELIC } from '../data/relics';
import { hasRelic, inAura } from './relicstate';
import { MT, TICK_RATE, dist } from './core';
import { TWIST } from '../data/boons';
import { hasTwist } from './standstate';
import { collisionRadius, hasDecree, inWater, isAir, layerOf, realmOf, unitDef } from './entities';
import { BANNER, HASTE, MIRE } from '../data/champions';
import { findPath, tilePassable } from './pathfinding';
import { queryRadius, type Grid } from './spatial';
import type { Entity, Point, World } from './types';

/** Ticks after trading blows during which a unit forgets the group and moves at its own speed. */
const BREAK_RANKS = 2 * TICK_RATE;

/** Marching at the group's speed: under an order that asked for it, and not in a fight. */
function inStep(world: World, e: Entity): boolean {
  if (e.pace <= 0 || e.order.type === 'none') return false;
  return !(e.order.type === 'attackMove' && e.target !== 0) && world.tick - e.lastCombatTick > BREAK_RANKS;
}

/** Speed in milli-tiles per tick after terrain and trait modifiers. */
export function speedOf(world: World, e: Entity): number {
  const def = unitDef(e);
  let s = def.speed;
  if (hasTrait(def, 'swimmer') && inWater(world, e)) s *= 1.35;
  else if (def.layer === 'land' && realmOf(world, e.owner).wadeLandUnits && inWater(world, e)) s *= 0.7;
  if (inStep(world, e)) s = Math.min(s, e.pace);
  if (!def.isCarrier && hasDecree(world, e.owner, 'swift')) s *= 1.15;
  if (def.isChampion && hasRelic(world, e.owner, 'saddle')) s *= 1 + RELIC.saddle;
  if (!def.isCarrier && inAura(world, e, 'drum')) s *= 1 + RELIC.drum;
  // Two boosts at once are no faster than the better one.
  s *= 1 + Math.max(e.ralliedUntil > world.tick ? BANNER.speed : 0, e.hastedUntil > world.tick ? HASTE.speed : 0);
  if (e.owner === world.siege?.player && hasTwist(world, 'swiftfoes')) s *= 1 + TWIST.swift;
  if (e.miredUntil > world.tick) s *= 1 - MIRE.slow;
  return Math.max(1, Math.round((s * MT) / TICK_RATE));
}

/** How close to its goal a unit with something to do next has to come before it turns to the next order. */
const NEAR_ENOUGH = 3 * MT;

/** The unit's legs are done: end the order, unless it is an attack-move that a fight cut short. */
function arrive(e: Entity, gaveUp: boolean): void {
  const o = e.order;
  const passed = o.type === 'attackMove' && (e.plan.length > 0 || e.post) && e.target === 0 && (gaveUp || dist(e.x, e.y, o.x ?? e.x, o.y ?? e.y) < NEAR_ENOUGH);
  if (o.type === 'move' || passed) e.order = { type: 'none' };
}

/** Ticks of getting nowhere before a unit stops waiting its turn for the exact middle of the next tile. */
const CROWDED = 2;

/** Open ground all the way along a straight line. */
function clearLine(world: World, e: Entity, to: Point): boolean {
  const steps = Math.ceil(dist(e.x, e.y, to.x, to.y) / (MT / 4));
  const layer = layerOf(world, e);
  for (let i = 1; i <= steps; i++) {
    if (!tilePassable(world.map, layer, Math.floor((e.x + ((to.x - e.x) * i) / steps) / MT), Math.floor((e.y + ((to.y - e.y) * i) / steps) / MT))) return false;
  }
  return true;
}

/** A crowd heading the same way all aims for the same spots and pushes itself off them. Head for a later one that is in plain view. */
function cutAhead(world: World, e: Entity): void {
  while (e.path.length > 1 && dist(e.x, e.y, (e.path[0] as Point).x, (e.path[0] as Point).y) < 2 * MT && clearLine(world, e, e.path[1] as Point)) e.path.shift();
}

/** Take one step. A unit pushed off its path slides along a cliff or base instead of cutting through the corner. */
function walk(world: World, e: Entity, dx: number, dy: number): void {
  const open = (x: number, y: number): boolean => tilePassable(world.map, layerOf(world, e), Math.floor(x / MT), Math.floor(y / MT));
  if (world.roster !== 1 && !open(e.x + dx, e.y + dy) && open(e.x, e.y)) {
    if (open(e.x + dx, e.y)) dy = 0;
    else if (open(e.x, e.y + dy)) dx = 0;
    else return;
  }
  e.x += dx;
  e.y += dy;
}

/** Move along the current path. Call once per tick for every entity, in id order. */
export function stepMovement(world: World, e: Entity): void {
  // What the last tick really gained, after everyone was pushed apart.
  const gained = dist(e.x, e.y, e.px, e.py);
  e.px = e.x;
  e.py = e.y;
  if (e.state !== 'moving' || e.frozenUntil > world.tick) {
    e.stillTicks++;
    return;
  }
  const speed = speedOf(world, e);
  let budget = speed;
  if (world.roster !== 1 && e.stuck > CROWDED && traveling(world, e)) cutAhead(world, e);
  const bx = e.x;
  const by = e.y;
  while (budget > 0 && e.path.length > 0) {
    const wp = e.path[0] as Point;
    const d = dist(e.x, e.y, wp.x, wp.y);
    if (wp.x !== e.x) e.facing = wp.x > e.x ? 1 : -1;
    if (d <= budget) {
      e.x = wp.x;
      e.y = wp.y;
      budget -= d;
      e.path.shift();
    } else {
      walk(world, e, Math.round(((wp.x - e.x) * budget) / d), Math.round(((wp.y - e.y) * budget) / d));
      budget = 0;
    }
  }
  const moved = dist(e.x, e.y, bx, by);
  e.runUp += moved;
  e.stillTicks = 0;
  if (e.path.length === 0) {
    e.state = 'idle';
    arrive(e, false);
    e.stuck = 0;
    return;
  }
  if (gained < speed * 0.25) e.stuck++;
  else e.stuck = 0;
  if (e.stuck <= 40) return;
  const goal = e.path[e.path.length - 1] as Point;
  if (dist(e.x, e.y, goal.x, goal.y) > NEAR_ENOUGH) {
    // Two units can lean on each other forever. Step aside and look for another way.
    e.stuck = 0;
    sidestep(world, e);
  } else {
    // Give up on a destination that crowds keep us from reaching.
    e.path = [];
    e.state = 'idle';
    e.stuck = 0;
    arrive(e, true);
  }
}

function sidestep(world: World, e: Entity): void {
  const wp = e.path[0] as Point;
  const goal = e.path[e.path.length - 1] as Point;
  const d = Math.max(1, dist(e.x, e.y, wp.x, wp.y));
  const by = (world.rng.int(2) === 0 ? 1 : -1) * world.rng.range(300, 700);
  nudge(world, e, Math.round((-(wp.y - e.y) * by) / d), Math.round(((wp.x - e.x) * by) / d));
  const path = findPath(world.map, layerOf(world, e), e.x, e.y, goal.x, goal.y);
  if (path.length > 0) e.path = path;
}

const MAX_PUSH = 140;

function immovable(e: Entity): boolean {
  return unitDef(e).isCarrier === true && e.state !== 'moving' && e.state !== 'idle';
}

function nudge(world: World, e: Entity, dx: number, dy: number): void {
  const nx = e.x + dx;
  const ny = e.y + dy;
  const tx = Math.floor(nx / MT);
  const ty = Math.floor(ny / MT);
  if (nx < 0 || ny < 0 || nx >= world.map.width * MT || ny >= world.map.height * MT) return;
  if (!tilePassable(world.map, layerOf(world, e), tx, ty)) return;
  e.x = nx;
  e.y = ny;
}

/** Ticks of getting nowhere before a unit starts to slip past its own side. */
const SQUEEZE_AFTER = 6;
/** How much of their normal room two units keep while they slip past each other. */
const SQUEEZE_ROOM = 0.3;

/** Standing in a gap one tile wide. */
function inGap(world: World, e: Entity): boolean {
  const x = Math.floor(e.x / MT);
  const y = Math.floor(e.y / MT);
  const layer = layerOf(world, e);
  const open = (dx: number, dy: number): boolean => tilePassable(world.map, layer, x + dx, y + dy);
  return (!open(-1, 0) && !open(1, 0)) || (!open(0, -1) && !open(0, 1));
}

/** On the way somewhere, and not in a fight. In a fight, bodies keep their full room so a line can hold. */
const traveling = (world: World, e: Entity): boolean => e.target === 0 && world.tick - e.lastCombatTick > BREAK_RANKS;

/** Two units of one side make room for each other where there is none, so a big army gets through a narrow gap. Older battles never had this. */
function squeezing(world: World, a: Entity, b: Entity): boolean {
  if (world.roster === 1 || a.owner !== b.owner || (a.state !== 'moving' && b.state !== 'moving') || immovable(a) || immovable(b)) return false;
  if (!traveling(world, a) || !traveling(world, b)) return false;
  return a.stuck > SQUEEZE_AFTER || b.stuck > SQUEEZE_AFTER || inGap(world, a) || inGap(world, b);
}

/** Push overlapping bodies apart. Flyers only collide with flyers; planted bases never move. */
export function applySeparation(world: World, grid: Grid): void {
  const ids = [...world.entities.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const a = world.entities.get(id);
    if (!a) continue;
    const ra = collisionRadius(a);
    const aAir = isAir(a);
    queryRadius(world, grid, a.x, a.y, Math.round((ra + 1.5) * MT), (b) => {
      if (b.id <= a.id) return;
      if (isAir(b) !== aAir) return;
      let minD = Math.round((ra + collisionRadius(b)) * MT * 0.9);
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let d = Math.floor(Math.sqrt(dx * dx + dy * dy));
      if (d >= minD) return;
      if (squeezing(world, a, b)) {
        minD = Math.round(minD * SQUEEZE_ROOM);
        if (d >= minD) return;
      }
      if (d === 0) {
        // coincident: separate along a direction derived from ids so it is deterministic
        dx = ((a.id * 7919 + b.id * 104729) % 200) - 100 || 1;
        dy = ((a.id * 104729 + b.id * 7919) % 200) - 100;
        d = Math.max(1, Math.floor(Math.sqrt(dx * dx + dy * dy)));
      }
      const overlap = Math.min(MAX_PUSH, minD - d);
      const aFixed = immovable(a);
      const bFixed = immovable(b);
      if (aFixed && bFixed) return;
      // Moving units yield less than idle ones so a column can push through a crowd.
      const wa = aFixed ? 0 : a.state === 'moving' ? 1 : 2;
      const wb = bFixed ? 0 : b.state === 'moving' ? 1 : 2;
      const total = wa + wb;
      const pa = Math.round((overlap * wa) / total);
      const pb = Math.round((overlap * wb) / total);
      if (pa > 0) nudge(world, a, Math.round((dx / d) * pa), Math.round((dy / d) * pa));
      if (pb > 0) nudge(world, b, Math.round((-dx / d) * pb), Math.round((-dy / d) * pb));
    });
  }
}
