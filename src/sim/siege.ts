// Siege waves: an enemy with no base and no economy, only a growing list of guests.
import { UNITS } from '../data/defs';
import { LEVEL_BONUS } from '../data/champions';
import { TWIST } from '../data/boons';
import { waveBeaten } from './boons';
import { hasTwist } from './standstate';
import { MT, TICK_RATE } from './core';
import { carriersOf, distMT, layerOf, rescaleHp, spawn } from './entities';
import { findPath, findTilePath, nearestPassable } from './pathfinding';
import type { Entity, SiegeState, World } from './types';

const FIRST_WAVE = 80;
const GAP = 55;
/** The next wave comes early once the field is clear, but never sooner than this. */
const BREATHER = 15;
const BOSS_EVERY = 5;

/** Which units a wave may contain, by the wave they first appear in. Order matters: it fixes the rng sequence. */
const ROSTER: { id: string; from: number; weight: number }[] = [
  { id: 'flanker', from: 1, weight: 5 },
  { id: 'royal_guard', from: 2, weight: 4 },
  { id: 'marsh_ranger', from: 3, weight: 3 },
  { id: 'tyrant_rider', from: 4, weight: 3 },
  { id: 'powderback', from: 6, weight: 1 },
  { id: 'skyback', from: 7, weight: 2 },
  { id: 'river_reaper', from: 8, weight: 3 },
  { id: 'breacher', from: 9, weight: 3 },
];

/** How often a champion leads a wave in this battle. */
export const bossEvery = (world: World): number => (hasTwist(world, 'champions') ? TWIST.bossEvery : BOSS_EVERY);
export const isBossWave = (wave: number, every = BOSS_EVERY): boolean => wave > 0 && wave % every === 0;
export const waveBudget = (wave: number, strength: number): number => Math.round((260 + 190 * wave + 14 * wave * wave) * strength);

export function startSiege(world: World, player: number, total = 0, strength = 1, firstWave = FIRST_WAVE, favor?: string): void {
  world.siege = { player, wave: 0, cleared: 0, timer: firstWave * TICK_RATE, total, strength, ...(favor ? { favor } : {}) };
}

const attackers = (world: World, s: SiegeState): Entity[] => [...world.entities.values()].filter((e) => e.owner === s.player);

export function siegeBeaten(world: World): boolean {
  const s = world.siege;
  return !!s && s.total > 0 && s.cleared >= s.total;
}

/** The defender's base nearest to a point: where the waves are headed. */
function goalFrom(world: World, s: SiegeState, from: { x: number; y: number }): Entity | null {
  const bases = world.players.filter((p) => !p.isNeutral && p.id !== s.player).flatMap((p) => carriersOf(world, p.id));
  return bases.sort((a, b) => distMT(a, from) - distMT(b, from) || a.id - b.id)[0] ?? null;
}

function march(world: World, s: SiegeState, e: Entity): void {
  const goal = goalFrom(world, s, e);
  if (!goal) return;
  e.order = { type: 'attackMove', x: goal.x, y: goal.y };
  e.path = findPath(world.map, layerOf(world, e), e.x, e.y, goal.x, goal.y);
  e.state = e.path.length > 0 ? 'moving' : 'idle';
}

/** A gate on the map edge with a land route to the defender, far enough away to be polite. */
function pickGate(world: World, s: SiegeState, taken?: { x: number; y: number }): { x: number; y: number } {
  const { width: w, height: h } = world.map;
  const spots = [[w - 5, 4], [4, 4], [w - 5, h - 5], [4, h - 5], [w >> 1, 4], [w - 5, h >> 1], [w >> 1, h - 5], [4, h >> 1]] as const;
  const open: { x: number; y: number }[] = [];
  for (const [x, y] of spots) {
    const t = nearestPassable(world.map, 'land', x, y);
    if (t && taken && distMT({ x: t.x * MT, y: t.y * MT }, { x: taken.x * MT, y: taken.y * MT }) < w * 0.3 * MT) continue;
    const goal = t && goalFrom(world, s, { x: t.x * MT, y: t.y * MT });
    if (!t || !goal || distMT(goal, { x: t.x * MT, y: t.y * MT }) < w * 0.45 * MT) continue;
    const door = nearestPassable(world.map, 'land', Math.floor(goal.x / MT) + 3, Math.floor(goal.y / MT));
    if (door && findTilePath(world.map, 'land', t.x, t.y, door.x, door.y).length > 0) open.push(t);
  }
  return open[world.rng.int(Math.max(1, open.length))] ?? taken ?? world.map.starts[1] ?? { x: w - 5, y: 4 };
}

function sendWave(world: World, s: SiegeState): void {
  s.wave++;
  const gate = pickGate(world, s);
  // Waves on two fronts take turns between two gates.
  const other = hasTwist(world, 'twofronts') ? pickGate(world, s, gate) : gate;
  const big = hasTwist(world, 'fewbig');
  const every = bossEvery(world);
  const boss = isBossWave(s.wave, every);
  const list: string[] = boss ? ['champion'] : [];
  let left = waveBudget(s.wave, s.strength) * (boss ? 0.75 : 1) * (big ? TWIST.few : 1);
  // A rival's favorite turns up from the second wave on, and often.
  const pool = ROSTER.map((r) => (r.id === s.favor ? { ...r, from: Math.min(2, r.from), weight: 9 } : r)).filter((r) => r.from <= s.wave);
  const worth = (id: string): number => (UNITS[id]?.cost.feed ?? 0) + (UNITS[id]?.cost.iron ?? 0);
  while (list.length < 40) {
    const can = pool.filter((r) => worth(r.id) <= left);
    if (can.length === 0) break;
    let roll = world.rng.int(can.reduce((n, r) => n + r.weight, 0));
    const pick = can.find((r) => (roll -= r.weight) < 0) ?? (can[0] as (typeof can)[number]);
    list.push(pick.id);
    left -= worth(pick.id);
  }
  if (list.length === 0) list.push('flanker');
  list.forEach((id, i) => {
    const from = i % 2 === 1 ? other : gate;
    const t = nearestPassable(world.map, UNITS[id]?.layer ?? 'land', from.x + (i % 5) - 2, from.y + Math.floor(i / 5) - 1) ?? from;
    const e = spawn(world, s.player, id, t.x, t.y);
    if (id === 'champion') {
      const lv = Math.min(8, Math.floor(s.wave / every) + 1);
      e.rank = Math.min(4, lv);
      e.vet = { hp: LEVEL_BONUS.hp * lv * 2, damage: LEVEL_BONUS.damage * lv };
      rescaleHp(world, e);
    } else if (big) {
      e.vet = { ...TWIST.big };
      rescaleHp(world, e);
    }
    march(world, s, e);
  });
  s.timer = (hasTwist(world, 'rush') ? TWIST.gap : GAP) * TICK_RATE;
  world.events.push({ type: 'wave', wave: s.wave, boss, x: gate.x + 0.5, y: gate.y + 0.5 });
}

/** Every tick while a siege is on. */
export function stepSiege(world: World): void {
  const s = world.siege;
  if (!s || world.over) return;
  const foes = attackers(world, s);
  if (s.wave > s.cleared && foes.length === 0 && !world.stand?.rising.length) {
    s.cleared = s.wave;
    s.timer = Math.min(s.timer, BREATHER * TICK_RATE);
    world.events.push({ type: 'waveCleared', wave: s.wave });
    waveBeaten(world);
  }
  const more = s.total === 0 || s.wave < s.total;
  if (more) {
    s.timer--;
    if (s.timer <= 0) sendWave(world, s);
  }
  // Anyone who ran out of orders heads for the nearest base again.
  for (const e of foes) if (e.order.type === 'none' && e.target === 0 && world.tick % 40 === e.id % 40) march(world, s, e);
}
