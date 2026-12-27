import { BASE_TIERS, DAMAGE_MATRIX, MELEE, REALMS, TRAIT, hasTrait, isRanged, type DamageType } from '../data/defs';
import { BANNER, HASTE, SHIELD } from '../data/champions';
import { BOON, TWIST } from '../data/boons';
import { DECREE } from '../data/decrees';
import { RELIC } from '../data/relics';
import { campFell } from './relics';
import { hasRelic, inAura } from './relicstate';
import { helped } from './traits';
import { boonFactor, ignite, onDeath, onHit, onStruck } from './boons';
import { hasBoon, hasTwist } from './standstate';
import { creditKill, championFell } from './champion';
import { MT, TICK_RATE } from './core';
import { collisionRadius, distMT, hasDecree, inWater, isAir, isStructure, layerOf, realmOf, setFootprint, unitDef } from './entities';
import { findPath } from './pathfinding';
import { queryRadius, type Grid } from './spatial';
import type { Entity, Order, World } from './types';
import { isEntityVisibleTo } from './vision';

/** Projectile speed in tiles per second, for flight time. */
const PROJECTILE_SPEED = 14;
const CLOAK_DELAY = 2 * TICK_RATE;
/** Minimum distance between acquire radius and weapon range, tiles. */
const ACQUIRE_BONUS = 1.5;
const ACQUIRE_MIN = 5;
/** Share of a siege unit's cost paid to whoever beats it. */
const SIEGE_BOUNTY = 0.15;
const ALERT_GAP = 8 * TICK_RATE;

const isEnemy = (world: World, a: number, b: number): boolean => a !== b && !(world.players[a]?.eliminated);

export function alert(world: World, owner: number, kind: 'base-attacked' | 'unit-attacked' | 'base-captured' | 'enemy-spotted' | 'low-pop' | 'cant-afford' | 'under-capture', x: number, y: number): void {
  if (world.players[owner]?.isNeutral) return;
  const key = `${owner}:${kind}`;
  const last = world.alertAt.get(key) ?? -9999;
  if (world.tick - last < ALERT_GAP) return;
  world.alertAt.set(key, world.tick);
  world.events.push({ type: 'alert', owner, kind, x: x / MT, y: y / MT });
}

/** Can `attacker` ever hit `target` (armor and air rules only)? */
export function canTarget(attacker: Entity, target: Entity): boolean {
  const def = unitDef(attacker);
  if (!def.attack && !(def.isCarrier && attacker.state === 'planted')) return false;
  if (isAir(target)) {
    if (def.isCarrier) return true;
    return def.attack?.canHitAir === true;
  }
  return true;
}

/** Gap between the edges of two entities in milli-tiles (can be negative when overlapping). */
export function edgeGap(a: Entity, b: Entity): number {
  return distMT(a, b) - Math.round((collisionRadius(a) + collisionRadius(b)) * MT);
}

/** How much faster a unit attacks, from decrees, relics and Frenzy. */
const attackRate = (world: World, e: Entity): number => (hasDecree(world, e.owner, 'drill') ? 1 + DECREE.drill : 1) * (inAura(world, e, 'flag') ? 1 + RELIC.flag : 1) * (e.hp * 2 < e.maxHp && hasTrait(unitDef(e), 'frenzy') ? TRAIT.frenzy : 1);

function attackProfile(world: World, e: Entity): { damage: number; damageType: DamageType; range: number; cooldown: number; minRange: number; splash: number; canHitAir: boolean } | null {
  const def = unitDef(e);
  if (def.isCarrier) {
    if (e.state !== 'planted') return null;
    const tier = BASE_TIERS[e.tier - 1];
    if (!tier) return null;
    const d = tier.defense;
    return {
      damage: Math.round(d.damage * realmOf(world, e.owner).baseDefMult * (hasDecree(world, e.owner, 'walls') ? 1.3 : 1)), damageType: d.damageType, range: d.range + (hasBoon(world, e.owner, 'ramparts') ? BOON.ramparts : 0) + (hasDecree(world, e.owner, 'towers') ? DECREE.towers : 0),
      cooldown: d.cooldown / (hasBoon(world, e.owner, 'twinshot') ? 2 : 1), minRange: 0, splash: d.splash ?? 0, canHitAir: true,
    };
  }
  if (!def.attack) return null;
  const a = def.attack;
  return { damage: a.damage, damageType: a.damageType, range: a.range + (a.range > MELEE && inAura(world, e, 'spyglass') ? RELIC.spyglass : 0), cooldown: a.cooldown / attackRate(world, e), minRange: a.minRange ?? 0, splash: a.splash ?? 0, canHitAir: a.canHitAir };
}

/** Final damage of one hit, applying armor matrix, veteran bonus and traits. */
export function computeDamage(world: World, attacker: Entity, target: Entity, base: number, dtype: DamageType): number {
  const adef = unitDef(attacker);
  const tdef = unitDef(target);
  let dmg = base * (1 + attacker.vet.damage) * DAMAGE_MATRIX[dtype][tdef.armor];
  if (!adef.isCarrier && hasDecree(world, attacker.owner, 'sharp')) dmg *= 1.15;
  if (attacker.ralliedUntil > world.tick) dmg *= 1 + BANNER.damage;
  if (adef.isChampion && hasRelic(world, attacker.owner, 'sword')) dmg *= 1 + RELIC.sword;
  if (adef.isChampion && hasDecree(world, attacker.owner, 'oath')) dmg *= 1 + DECREE.oath;
  if (adef.isChampion && isStructure(target) && hasRelic(world, attacker.owner, 'ram')) dmg *= RELIC.ram;
  if (!adef.isCarrier) {
    if (tdef.armor === 'heavy' && hasDecree(world, attacker.owner, 'pikes')) dmg *= 1 + DECREE.pikes;
    if (isStructure(target) && hasDecree(world, attacker.owner, 'engineers')) dmg *= 1 + DECREE.engineers;
    if (attacker.hp * 2 < attacker.maxHp && hasDecree(world, attacker.owner, 'fury')) dmg *= 1 + DECREE.fury;
  }
  if (!adef.isCarrier && inAura(world, attacker, 'horn')) dmg *= 1 + RELIC.horn;
  if (!tdef.isCarrier && inAura(world, target, 'shield')) dmg *= 1 - RELIC.shield;
  // Flank: busy targets are exposed.
  if (hasTrait(adef, 'flank') && target.target !== 0 && target.target !== attacker.id) dmg *= TRAIT.flank;
  // Charge: a long run-up before the first hit.
  if (hasTrait(adef, 'charge') && attacker.runUp >= 3 * MT) dmg *= TRAIT.charge;
  // Ram: planted bases take heavy damage from wall breakers.
  if (hasTrait(adef, 'ram') && isStructure(target)) dmg *= TRAIT.ram;
  // River assault: stronger in water.
  if (hasTrait(adef, 'river-assault') && inWater(world, attacker)) dmg *= TRAIT.assault;
  // Brace: a Royal Guard standing still takes less.
  if (hasTrait(tdef, 'brace') && target.stillTicks >= 10) dmg *= TRAIT.brace;
  if (hasTrait(adef, 'finish') && !isStructure(target) && target.hp * 2 < target.maxHp) dmg *= TRAIT.finish;
  if (hasTrait(adef, 'skyshot') && isAir(target)) dmg *= TRAIT.skyshot;
  if (hasTrait(tdef, 'shell') && (adef.isCarrier || isRanged(adef))) dmg *= TRAIT.shell;
  if (target.venomUntil > world.tick) dmg *= TRAIT.venom;
  if (!tdef.isCarrier && helped(world, target, 'bulwark')) dmg *= TRAIT.bulwark;
  return Math.max(1, Math.round(dmg * boonFactor(world, attacker, target)));
}

export function damageEntity(world: World, target: Entity, amount: number, attackerId: number, attackerOwner: number): void {
  if (!world.entities.has(target.id)) return;
  if (target.shieldedUntil > world.tick) amount = Math.max(1, Math.round(amount * (1 - SHIELD.block)));
  target.hp -= amount;
  target.hitFlash = 3;
  target.lastCombatTick = world.tick;
  if (target.hp <= 0 && unitDef(target).isChampion && hasRelic(world, target.owner, 'mask') && !world.script[`mask.${target.owner}`]) {
    world.script[`mask.${target.owner}`] = 1;
    target.hp = Math.round(target.maxHp * RELIC.mask);
    world.events.push({ type: 'championSaved', id: target.id, owner: target.owner, x: target.x / MT, y: target.y / MT });
  }
  const killed = target.hp <= 0;
  const structure = isStructure(target);
  world.events.push({ type: 'hit', target: target.id, owner: target.owner, x: target.x / MT, y: target.y / MT, amount, killed, structure });
  if (target.owner !== attackerOwner) {
    if (unitDef(target).isCarrier) alert(world, target.owner, 'base-attacked', target.x, target.y);
    else alert(world, target.owner, 'unit-attacked', target.x, target.y);
  }
  if (killed) killEntity(world, target, attackerOwner, attackerId);
}

export function killEntity(world: World, victim: Entity, killerOwner: number, killerId = 0): void {
  if (!world.entities.has(victim.id)) return;
  const def = unitDef(victim);
  const structure = isStructure(victim);
  if (structure) setFootprint(world, victim, false);
  world.entities.delete(victim.id);
  world.events.push({ type: 'death', id: victim.id, defId: victim.defId, owner: victim.owner, x: victim.x / MT, y: victim.y / MT, structure });
  const vp = world.players[victim.owner];
  if (vp) vp.stats.unitsLost++;
  if (def.isChampion) championFell(world, victim);
  if (victim.home) campFell(world, victim);
  onDeath(world, victim, killerOwner, world.entities.get(killerId));
  const kp = killerOwner >= 0 ? world.players[killerOwner] : undefined;
  if (!kp || killerOwner === victim.owner) return;
  if (structure) kp.stats.structuresDestroyed++;
  else kp.stats.unitsKilled++;
  creditKill(world, victim, killerOwner, killerId, structure);
  const killer = world.entities.get(killerId);
  if (killer && killer.owner === killerOwner && !unitDef(killer).isCarrier && hasDecree(world, killerOwner, 'feast')) killer.hp = Math.min(killer.maxHp, killer.hp + Math.round(killer.maxHp * DECREE.feast));
  if (kp.champion && hasRelic(world, killerOwner, 'whistle')) kp.champion.cooldowns = kp.champion.cooldowns.map((t) => Math.max(0, t - RELIC.whistle * TICK_RATE)) as [number, number, number];
  const worth = def.cost.feed + def.cost.iron;
  let feed = 0;
  let iron = 0;
  if (vp?.isNeutral) {
    // Defeating a warband pays out.
    feed = Math.round(def.cost.feed * 0.6);
    iron = Math.round(def.cost.iron * 0.6);
  } else if (!kp.isNeutral) {
    feed = Math.round(worth * (REALMS[kp.realm].plunder + (hasDecree(world, kp.id, 'spoils') ? 0.25 : 0)));
    if (world.siege && victim.owner === world.siege.player) {
      feed += Math.round(def.cost.feed * SIEGE_BOUNTY);
      iron = Math.round(def.cost.iron * SIEGE_BOUNTY);
      if (hasTwist(world, 'bounty')) {
        feed *= TWIST.bounty;
        iron *= TWIST.bounty;
      }
    }
  }
  if (hasRelic(world, kp.id, 'coin')) iron += RELIC.coin;
  if (feed > 0 || iron > 0) {
    kp.feed += feed;
    kp.iron += iron;
    world.events.push({ type: 'bounty', owner: killerOwner, feed, iron, x: victim.x / MT, y: victim.y / MT });
  }
}

/** Nearest valid enemy inside `radius` milli-tiles of (cx, cy), measured for entity `e`. */
function acquire(world: World, grid: Grid, e: Entity, cx: number, cy: number, radius: number, minRange: number): Entity | null {
  let best: Entity | null = null;
  let bestScore = Infinity;
  queryRadius(world, grid, cx, cy, radius, (o) => {
    if (!isEnemy(world, e.owner, o.owner)) return;
    if (!canTarget(e, o)) return;
    if (!isEntityVisibleTo(world, o, e.owner)) return;
    const d = distMT(e, o);
    if (minRange > 0 && d < minRange) return;
    // Prefer things that shoot back over structures; ties resolve by lower id via strict <.
    const score = d + (isStructure(o) ? 3 * MT : 0) + (unitDef(o).attack ? 0 : MT);
    if (score < bestScore) {
      bestScore = score;
      best = o;
    }
  });
  return best;
}

function setPathTo(world: World, e: Entity, x: number, y: number): void {
  e.path = findPath(world.map, layerOf(world, e), e.x, e.y, x, y);
  e.state = e.path.length > 0 ? 'moving' : 'idle';
}

function fire(world: World, e: Entity, t: Entity, prof: NonNullable<ReturnType<typeof attackProfile>>): void {
  const damage = computeDamage(world, e, t, prof.damage, prof.damageType);
  const ranged = prof.range > MELEE || prof.splash > 0;
  e.cooldown = Math.max(1, Math.round((prof.cooldown * TICK_RATE) / (e.hastedUntil > world.tick ? 1 + HASTE.attack : 1)));
  e.lastCombatTick = world.tick;
  if (hasTrait(unitDef(e), 'charge')) e.runUp = 0;
  e.facing = t.x >= e.x ? 1 : -1;
  world.events.push({
    type: 'attack', attacker: e.id, target: t.id, defId: e.defId, owner: e.owner,
    x: e.x / MT, y: e.y / MT, tx: t.x / MT, ty: t.y / MT, ranged, splash: prof.splash > 0,
  });
  if (unitDef(e).isChampion && !isStructure(t) && hasRelic(world, e.owner, 'fang')) t.miredUntil = Math.max(t.miredUntil, world.tick + RELIC.fang * TICK_RATE);
  const hero = unitDef(e).isChampion === true;
  if (hero && hasRelic(world, e.owner, 'torch')) ignite(world, t, e.id, e.owner);
  if (!ranged) {
    onHit(world, e.id, e.owner, t, false);
    if (hasTrait(unitDef(e), 'daze') && !isStructure(t)) t.miredUntil = Math.max(t.miredUntil, world.tick + TRAIT.daze * TICK_RATE);
    damageEntity(world, t, damage, e.id, e.owner);
    if (hero && hasRelic(world, e.owner, 'ruby')) e.hp = Math.min(e.maxHp, e.hp + Math.round(damage * RELIC.ruby));
    onStruck(world, e, t, damage);
    return;
  }
  const dist = distMT(e, t) / MT;
  const flight = Math.max(1, Math.round((dist / PROJECTILE_SPEED) * TICK_RATE));
  world.pending.push({
    tick: world.tick + flight, attacker: e.id, owner: e.owner, target: t.id, x: t.x, y: t.y,
    damage, damageType: prof.damageType, fromBase: unitDef(e).isCarrier === true, splash: Math.round(prof.splash * MT), canHitAir: prof.canHitAir,
    ...(hasTrait(unitDef(e), 'venom') ? { venom: true } : {}),
  });
}

/** Resolve shots that land this tick. */
export function stepPending(world: World): void {
  if (world.pending.length === 0) return;
  const due = world.pending.filter((p) => p.tick <= world.tick);
  if (due.length === 0) return;
  world.pending = world.pending.filter((p) => p.tick > world.tick);
  for (const p of due) {
    const target = world.entities.get(p.target);
    const centre = target ?? undefined;
    const ix = centre ? centre.x : p.x;
    const iy = centre ? centre.y : p.y;
    if (p.splash > 0) {
      const hits: Entity[] = [];
      for (const o of world.entities.values()) {
        if (!isEnemy(world, p.owner, o.owner)) continue;
        if (isAir(o) && !p.canHitAir) continue;
        const d = distMT({ x: ix, y: iy }, o);
        if (d <= p.splash) hits.push(o);
      }
      hits.sort((a, b) => a.id - b.id);
      for (const o of hits) {
        const d = distMT({ x: ix, y: iy }, o);
        const falloff = 1 - 0.5 * (d / p.splash);
        onHit(world, p.attacker, p.owner, o, p.fromBase);
        damageEntity(world, o, Math.max(1, Math.round(p.damage * falloff)), p.attacker, p.owner);
      }
    } else if (centre) {
      onHit(world, p.attacker, p.owner, centre, p.fromBase);
      if (p.venom && !isStructure(centre)) centre.venomUntil = world.tick + TRAIT.venomSeconds * TICK_RATE;
      damageEntity(world, centre, p.damage, p.attacker, p.owner);
    }
  }
}

/** Targeting, chasing and firing for one entity. Call in ascending id order. */
export function stepCombat(world: World, grid: Grid, e: Entity): void {
  const def = unitDef(e);
  if (e.cooldown > 0) e.cooldown--;
  if (e.hitFlash > 0) e.hitFlash--;
  const prof = attackProfile(world, e);

  // Infiltrators are cloaked while out of combat.
  e.cloaked = e.hiddenUntil > world.tick || hasTrait(def, 'cloak') && world.tick - e.lastCombatTick >= CLOAK_DELAY && e.order.type !== 'capture';

  if (!prof || e.frozenUntil > world.tick) {
    e.target = 0;
    return;
  }
  const isBase = def.isCarrier === true;
  const order: Order = e.order;
  if (order.type === 'capture') return;

  // --- pick or keep a target ---
  let target: Entity | undefined = e.target ? world.entities.get(e.target) : undefined;
  if (target && (!isEnemy(world, e.owner, target.owner) || !canTarget(e, target) || !isEntityVisibleTo(world, target, e.owner))) target = undefined;

  if (order.type === 'attack') {
    target = order.target ? world.entities.get(order.target) : undefined;
    if (!target || !canTarget(e, target) || !isEntityVisibleTo(world, target, e.owner)) {
      e.order = { type: 'none' };
      e.path = [];
      e.state = e.state === 'moving' ? 'idle' : e.state;
      target = undefined;
    }
  } else if (order.type === 'move') {
    e.target = 0;
    return;
  } else if (!isBase || e.state === 'planted') {
    const acquireR = isBase
      ? prof.range * MT
      : Math.max(def.attack ? (prof.range + ACQUIRE_BONUS) * MT : 0, ACQUIRE_MIN * MT);
    const leash = e.home ? 9 * MT : Infinity;
    const origin = e.home ?? { x: e.x, y: e.y };
    if (target && distMT(e, target) > acquireR * 1.4) target = undefined;
    if (e.home && target && distMT(origin, target) > leash) target = undefined;
    if (!target) {
      const found = acquire(world, grid, e, origin.x, origin.y, e.home ? 7 * MT : acquireR, prof.minRange * MT);
      target = found ?? undefined;
    }
  }
  e.target = target ? target.id : 0;

  if (!target) {
    if (order.type === 'attackMove' && order.x !== undefined && order.y !== undefined && e.state === 'idle' && !isBase) {
      if (distMT(e, { x: order.x, y: order.y }) < MT) e.order = { type: 'none' };
      else if (world.tick % 10 === e.id % 10) {
        setPathTo(world, e, order.x, order.y);
        // As close as it can get: a unit with more to do moves on.
        const end = e.path.at(-1);
        if ((e.plan.length > 0 || e.post) && (!end || distMT(e, end) < MT)) {
          e.path = [];
          e.state = 'idle';
          e.order = { type: 'none' };
        }
      }
    }
    return;
  }

  // --- engage ---
  const gap = edgeGap(e, target);
  const range = Math.round(prof.range * MT);
  const minRange = Math.round(prof.minRange * MT);
  const inRange = gap <= range && (minRange === 0 || distMT(e, target) >= minRange);
  if (inRange) {
    if (e.state === 'moving' && !isBase) {
      e.path = [];
      e.state = 'idle';
    }
    e.facing = target.x >= e.x ? 1 : -1;
    if (e.cooldown <= 0) fire(world, e, target, prof);
  } else if (order.type === 'hold') {
    e.target = 0; // let it go: this unit stays where it was put
  } else if (!isBase && e.state !== 'planting' && e.state !== 'unplanting') {
    const tooClose = minRange > 0 && distMT(e, target) < minRange;
    if (tooClose) return; // artillery holds; it cannot fire this close
    if (e.state !== 'moving' || world.tick % 8 === e.id % 8) setPathTo(world, e, target.x, target.y);
  }
}
