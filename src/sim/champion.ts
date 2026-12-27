// Champions, veteran ranks and recovery: everything that makes a unit worth keeping alive.
import { BOON } from '../data/boons';
import { RELIC } from '../data/relics';
import { hasRelic } from './relicstate';
import { hasBoon } from './standstate';
import { BANNER, HASTE, LEVEL_BONUS, LEVEL_XP, MAX_LEVEL, MIRE, MIST, RAIN, RAMPAGE, RANK_BONUS, RANK_KILLS, RESPAWN, ROAR, SHIELD, STOMP, XP_RADIUS, powersOf, type PowerDef, type PowerId } from '../data/champions';
import { BASE_TIERS, UNITS, type UnitDef } from '../data/defs';
import { damageEntity } from './combat';
import { MT, TICK_RATE } from './core';
import { carriersOf, createEntity, distMT, hasDecree, isStructure, rescaleHp, unitDef } from './entities';
import { spawnPoint } from './production';
import type { ChampionState, CommandResult, Entity, World } from './types';

/** Ticks without fighting before a unit starts to heal, and the longer wait for a base. */
const REST = 4 * TICK_RATE;
const BASE_REST = 10 * TICK_RATE;

export const freshChampion = (id: number, level = 1): ChampionState => ({ id, level, xp: LEVEL_XP[level - 1] ?? 0, respawn: 0, cooldowns: [0, 0, 0] });

function applyLevel(world: World, e: Entity, level: number): void {
  e.rank = level - 1;
  e.vet = { hp: LEVEL_BONUS.hp * (level - 1), damage: LEVEL_BONUS.damage * (level - 1) };
  rescaleHp(world, e);
}

/** Give a side its champion, standing at a point in milli-tiles. */
export function spawnChampion(world: World, owner: number, x: number, y: number, level = 1): Entity {
  const e = createEntity(world, owner, 'champion', x, y);
  applyLevel(world, e, level);
  const p = world.players[owner];
  if (p) p.champion = freshChampion(e.id, level);
  return e;
}

/** Start a champion above level 1. */
export function setChampionLevel(world: World, owner: number, level: number): void {
  const c = world.players[owner]?.champion;
  const e = c ? world.entities.get(c.id) : undefined;
  if (!c || !e || c.level >= level) return;
  c.level = level;
  c.xp = LEVEL_XP[level - 1] ?? 0;
  applyLevel(world, e, level);
  e.hp = e.maxHp;
}

export function championOf(world: World, owner: number): Entity | null {
  const id = world.players[owner]?.champion?.id;
  return id ? (world.entities.get(id) ?? null) : null;
}

export function championFell(world: World, e: Entity): void {
  const p = world.players[e.owner];
  const c = p?.champion;
  if (!p || !c || c.id !== e.id) return;
  c.id = 0;
  c.respawn = Math.round((RESPAWN.base + RESPAWN.perLevel * c.level) * TICK_RATE * (hasBoon(world, e.owner, 'secondwind') ? 0.5 : 1) * (hasRelic(world, e.owner, 'feather') ? RELIC.feather : 1));
  if (!p.eliminated) world.events.push({ type: 'championDown', owner: e.owner, seconds: c.respawn / TICK_RATE, x: e.x / MT, y: e.y / MT });
}

/** Experience for a champion near the kill, and a rank for the unit that made it. */
export function creditKill(world: World, victim: Entity, killerOwner: number, killerId: number, structure: boolean): void {
  const vdef = unitDef(victim);
  const c = world.players[killerOwner]?.champion;
  const hero = championOf(world, killerOwner);
  if (c && hero && c.level < MAX_LEVEL && distMT(hero, victim) <= XP_RADIUS * MT) {
    c.xp += Math.round((vdef.cost.feed + vdef.cost.iron) / 10);
    while (c.level < MAX_LEVEL && c.xp >= (LEVEL_XP[c.level] as number)) {
      c.level++;
      applyLevel(world, hero, c.level);
      hero.hp = Math.min(hero.maxHp, hero.hp + Math.round(hero.maxHp * 0.3));
      world.events.push({ type: 'levelUp', id: hero.id, owner: killerOwner, level: c.level, x: hero.x / MT, y: hero.y / MT });
    }
  }
  const k = world.entities.get(killerId);
  if (!k || k.owner !== killerOwner) return;
  k.kills += structure ? 3 : 1;
  const kdef = unitDef(k);
  if (kdef.isCarrier || kdef.isChampion) return;
  while (k.rank < RANK_KILLS.length && k.kills >= (RANK_KILLS[k.rank] as number)) {
    k.rank++;
    k.vet = { hp: k.vet.hp + RANK_BONUS.hp, damage: k.vet.damage + RANK_BONUS.damage };
    rescaleHp(world, k);
    world.events.push({ type: 'rankUp', id: k.id, owner: k.owner, rank: k.rank, x: k.x / MT, y: k.y / MT });
  }
}

/** The powers this side's champion has, in Q W E order. */
export const sidePowers = (world: World, owner: number): readonly [PowerDef, PowerDef, PowerDef] => powersOf(world.players[owner]?.realm ?? 'crown');

/** Why the power cannot be used right now, or null when it can. */
export function powerBlocked(world: World, owner: number, power: PowerId): string | null {
  const c = world.players[owner]?.champion;
  if (!c) return "You don't have a champion in this battle.";
  const i = sidePowers(world, owner).findIndex((p) => p.id === power);
  const def = sidePowers(world, owner)[i];
  if (!def) return "Your champion doesn't have that power.";
  if (c.level < def.level) return `${def.name} unlocks at champion level ${def.level}.`;
  const hero = championOf(world, owner);
  if (!hero) return `Your champion returns in ${Math.ceil(c.respawn / TICK_RATE)} seconds.`;
  if (hero.frozenUntil > world.tick) return 'Your champion is frozen. Try again in a moment.';
  const cd = c.cooldowns[i] as number;
  if (cd > 0) return `${def.name} is ready in ${Math.ceil(cd / TICK_RATE)} seconds.`;
  return null;
}

export function castPower(world: World, owner: number, power: PowerId): CommandResult {
  const blocked = powerBlocked(world, owner, power);
  if (blocked) return { ok: false, reason: blocked };
  const c = world.players[owner]?.champion as ChampionState;
  const hero = championOf(world, owner) as Entity;
  const slot = sidePowers(world, owner).findIndex((p) => p.id === power);
  const def = sidePowers(world, owner)[slot] as PowerDef;
  c.cooldowns[slot] = Math.round(def.cooldown * TICK_RATE * (hasDecree(world, owner, 'warcry') ? 0.7 : 1));
  world.events.push({ type: 'power', id: hero.id, owner, power, x: hero.x / MT, y: hero.y / MT });
  const near = [...world.entities.values()].filter((e) => distMT(e, hero) <= def.radius * MT + (isStructure(e) ? MT : 0)).sort((a, b) => a.id - b.id);
  const lasts = (seconds: number): number => world.tick + Math.round(seconds * TICK_RATE);
  const friends = near.filter((e) => e.owner === owner && !unitDef(e).isCarrier);
  const foes = near.filter((e) => e.owner !== owner);
  const heal = (e: Entity, share: number): void => {
    e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * share));
  };
  /** Bases take half, and nothing on the ground reaches a flyer. */
  const quake = (damage: number): Entity[] => {
    hero.lastCombatTick = world.tick;
    const hit = foes.filter((e) => unitDef(e).layer !== 'air');
    for (const e of hit) damageEntity(world, e, unitDef(e).isCarrier ? Math.round(damage / 2) : damage, hero.id, owner);
    return hit;
  };
  const song = (hasBoon(world, owner, 'warsongs') ? BOON.warsongs.heal : 0) + (hasRelic(world, owner, 'songbook') ? RELIC.songbook : 0);
  if (song > 0)
    for (const e of world.entities.values()) if (e.owner === owner && !unitDef(e).isCarrier && distMT(e, hero) <= BOON.warsongs.radius * MT) heal(e, song);
  switch (power) {
    case 'stomp':
      quake(STOMP.damage + STOMP.perLevel * (c.level - 1));
      break;
    case 'mire':
      for (const e of quake(MIRE.damage + MIRE.perLevel * (c.level - 1))) e.miredUntil = lasts(MIRE.seconds);
      break;
    case 'banner':
      for (const e of friends) {
        heal(e, BANNER.heal);
        e.ralliedUntil = lasts(BANNER.seconds);
      }
      break;
    case 'rain':
      for (const e of friends) heal(e, RAIN.heal);
      break;
    case 'shieldwall':
      for (const e of friends) e.shieldedUntil = lasts(SHIELD.seconds);
      break;
    case 'battlecry':
      for (const e of friends) e.hastedUntil = lasts(HASTE.seconds);
      break;
    case 'mist':
      for (const e of friends) e.hiddenUntil = lasts(MIST.seconds);
      break;
    case 'rampage':
      heal(hero, RAMPAGE.heal);
      hero.hastedUntil = lasts(HASTE.seconds);
      hero.ralliedUntil = lasts(HASTE.seconds);
      break;
    case 'roar':
      for (const e of foes) if (!unitDef(e).isCarrier) e.frozenUntil = lasts(ROAR.seconds);
      break;
  }
  return { ok: true };
}

/** Every tick: recharge powers and bring fallen champions back at a planted base. */
export function stepChampions(world: World): void {
  for (const p of world.players) {
    const c = p.champion;
    if (!c || p.eliminated) continue;
    // The hourglass runs four ticks in the time of three.
    const run = hasRelic(world, p.id, 'hourglass') && world.tick % 3 === 0 ? 2 : 1;
    for (let i = 0; i < 3; i++) c.cooldowns[i] = Math.max(0, (c.cooldowns[i] as number) - run);
    if (c.id !== 0) {
      // Leaving the field without dying in combat (a scripted removal) still counts as a fall.
      if (!world.entities.has(c.id)) {
        c.id = 0;
        c.respawn = RESPAWN.base * TICK_RATE;
      }
      continue;
    }
    if (c.respawn > 0) c.respawn--;
    if (c.respawn > 0) continue;
    const base = carriersOf(world, p.id).find((b) => b.state === 'planted');
    if (!base) continue;
    const at = spawnPoint(world, base, UNITS.champion as UnitDef);
    const e = createEntity(world, p.id, 'champion', at.x, at.y);
    applyLevel(world, e, c.level);
    c.id = e.id;
    world.events.push({ type: 'championBack', id: e.id, owner: p.id, x: e.x / MT, y: e.y / MT });
  }
}

/** Once per second: units resting inside their own base's radius heal 2.5%; idle bases mend slowly. */
export function stepRecovery(world: World): void {
  const bases = [...world.entities.values()].filter((e) => isStructure(e));
  for (const e of world.entities.values()) {
    if (e.hp >= e.maxHp || world.players[e.owner]?.isNeutral) continue;
    const rested = world.tick - e.lastCombatTick;
    if (unitDef(e).isCarrier) {
      if (e.state === 'planted' && rested >= BASE_REST) e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.round(e.maxHp * 0.004)));
      continue;
    }
    if (rested < REST) continue;
    const home = bases.some((b) => b.owner === e.owner && distMT(b, e) <= (BASE_TIERS[b.tier - 1]?.buildRadius ?? 6) * MT);
    const field = hasDecree(world, e.owner, 'mending');
    const rate = home ? (field ? 0.05 : 0.025) : field ? 0.025 : 0;
    if (rate > 0) e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.round(e.maxHp * rate)));
  }
}
