import { DECREE } from '../data/decrees';
import { RANK_BONUS } from '../data/champions';
import { RELIC } from '../data/relics';
import { hasRelic } from './relicstate';
import { BASE_TIERS, MAX_POP, REALMS, UNITS, type UnitDef } from '../data/defs';
import { MT, TICK_RATE, toMT } from './core';
import { BOON, TWIST } from '../data/boons';
import { hasBoon, hasTwist } from './standstate';
import { baseMaxHp, carriersOf, createEntity, distMT, hasDecree, layerOf, player, rosterOf, unitDef } from './entities';
import { findPath, tilePassable } from './pathfinding';
import type { CommandResult, Entity, World } from './types';

export const MAX_CARRIERS = 3;
/** Per planted base, per second, regardless of nodes. */
export const FORAGE = { feed: 1, iron: 1 } as const;
export const QUEUE_LIMIT = 5;

export const canAfford = (p: { feed: number; iron: number }, c: { feed: number; iron: number }): boolean => p.feed >= c.feed && p.iron >= c.iron;

export function trainCost(world: World, owner: number, defId: string): { feed: number; iron: number } {
  const def = UNITS[defId];
  if (!def) return { feed: 0, iron: 0 };
  const realm = REALMS[world.players[owner]?.realm ?? 'crown'];
  const k = realm.costMult * (hasDecree(world, owner, 'thrift') ? 0.85 : 1);
  return { feed: Math.round(def.cost.feed * k), iron: Math.round(def.cost.iron * k) };
}

/** What it costs to upgrade a base of this tier, or null at the top. */
export function upgradeCost(world: World, owner: number, tier: number): { feed: number; iron: number } | null {
  const c = BASE_TIERS[tier]?.upgradeCost;
  const k = hasRelic(world, owner, 'tools') ? 1 - RELIC.tools : 1;
  return c ? { feed: Math.round(c.feed * k), iron: Math.round(c.iron * k) } : null;
}

export const upgradeTicks = (world: World, owner: number, tier: number): number =>
  Math.round((BASE_TIERS[tier]?.upgradeTime ?? 0) * TICK_RATE * (hasDecree(world, owner, 'builders') ? DECREE.builders : 1));

/** What a base makes each second, whatever is in reach. */
const forage = (world: World, owner: number): { feed: number; iron: number } => {
  const more = hasDecree(world, owner, 'caravans') ? DECREE.caravans : 0;
  return { feed: FORAGE.feed + more, iron: FORAGE.iron + more };
};

export function trainTicks(world: World, baseId: number, defId: string): number {
  const base = world.entities.get(baseId);
  const def = UNITS[defId];
  if (!base || !def) return 0;
  const realm = REALMS[player(world, base.owner).realm];
  return Math.max(1, Math.round(def.buildTime * TICK_RATE * realm.trainTimeMult * (hasDecree(world, base.owner, 'muster') ? 0.75 : 1)));
}

/** Population in use: living units plus everything queued. */
export function popUsed(world: World, owner: number): number {
  let n = 0;
  for (const e of world.entities.values()) {
    if (e.owner !== owner) continue;
    n += unitDef(e).pop;
    for (const q of e.queue) n += UNITS[q.defId]?.pop ?? 0;
  }
  return n;
}

export function popCapOf(world: World, owner: number): number {
  if (world.players[owner]?.isNeutral) return 999;
  let cap = 0;
  for (const c of carriersOf(world, owner)) {
    if (c.state === 'planted' || c.state === 'unplanting') cap += BASE_TIERS[c.tier - 1]?.popCap ?? 0;
  }
  return Math.min(MAX_POP, cap + (cap > 0 && hasBoon(world, owner, 'tents') ? BOON.tents : 0) + (cap > 0 && hasDecree(world, owner, 'camps') ? DECREE.camps : 0));
}

export function refreshPopulation(world: World): void {
  for (const p of world.players) {
    p.pop = popUsed(world, p.id);
    p.popCap = popCapOf(world, p.id);
    if (p.pop > p.stats.peakPopulation) p.stats.peakPopulation = p.pop;
  }
}

const tierName = (t: number): string => BASE_TIERS[t - 1]?.name ?? `tier ${t}`;

export function canTrain(world: World, baseId: number, defId: string): CommandResult {
  const base = world.entities.get(baseId);
  const def: UnitDef | undefined = UNITS[defId];
  if (!base || !def || def.isChampion || !unitDef(base).isCarrier) return { ok: false, reason: 'Only a base can train units.' };
  if (!rosterOf(world, base.owner).includes(defId)) return { ok: false, reason: `${REALMS[player(world, base.owner).realm].name} can't train ${def.name}.` };
  if (base.state !== 'planted') return { ok: false, reason: 'Occupy land first.' };
  if (def.minTier > base.tier) return { ok: false, reason: `${def.name} needs a ${tierName(def.minTier)}.` };
  if (base.queue.length >= QUEUE_LIMIT) return { ok: false, reason: `The queue is full (${QUEUE_LIMIT}). Wait for a unit to finish, or cancel one.` };
  const p = player(world, base.owner);
  if (def.isCarrier && carriersOf(world, base.owner).length + base.queue.filter((q) => q.defId === def.id).length >= MAX_CARRIERS) {
    return { ok: false, reason: `You already have ${MAX_CARRIERS} Siege Corps, counting any in training. That's the limit.` };
  }
  const used = popUsed(world, base.owner);
  const cap = popCapOf(world, base.owner);
  if (used + def.pop > cap) return { ok: false, reason: `Population is full (${used}/${cap}). ${cap >= MAX_POP ? 'This is the highest limit.' : 'Upgrade a base or occupy more land.'}` };
  const cost = trainCost(world, base.owner, defId);
  if (!canAfford(p, cost)) return { ok: false, reason: `Needs ${cost.feed} feed and ${cost.iron} iron. You have ${Math.floor(p.feed)} and ${Math.floor(p.iron)}.` };
  return { ok: true };
}

/** Free tile next to a base for a new unit, favouring the rally direction. */
export function spawnPoint(world: World, base: Entity, def: UnitDef): { x: number; y: number } {
  const tx = Math.floor(base.x / MT);
  const ty = Math.floor(base.y / MT);
  const layer = layerOf(world, { ...base, defId: def.id } as Entity);
  const aim = base.rally ?? { x: toMT(world.map.width / 2), y: toMT(world.map.height / 2) };
  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;
  for (let r = 3; r <= 7 && !best; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = tx + dx;
        const y = ty + dy;
        if (!tilePassable(world.map, layer, x, y)) continue;
        const c = { x: toMT(x + 0.5), y: toMT(y + 0.5) };
        let crowded = 0;
        for (const o of world.entities.values()) if (distMT(o, c) < MT * 0.8) crowded++;
        const score = distMT(c, aim) / 1000 + crowded * 40;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }
  }
  return best ?? { x: base.x + 3 * MT, y: base.y };
}

/** Progress a planted base's upgrade and production queue. */
export function stepProduction(world: World, base: Entity): void {
  if (!unitDef(base).isCarrier) return;
  if (base.upgrading) {
    base.timer--;
    if (base.timer <= 0) {
      base.upgrading = false;
      base.tier = Math.min(4, base.tier + 1);
      const frac = base.hp / base.maxHp;
      base.maxHp = baseMaxHp(world, base);
      base.hp = Math.max(1, Math.round(base.maxHp * frac));
      world.events.push({ type: 'upgraded', id: base.id, owner: base.owner, x: base.x / MT, y: base.y / MT, tier: base.tier });
    }
  }
  if (base.state !== 'planted') return;
  const head = base.queue[0];
  if (!head) return;
  head.remaining--;
  if (head.remaining > 0) return;
  base.queue.shift();
  const def = UNITS[head.defId];
  if (!def) return;
  const p = player(world, base.owner);
  const at = spawnPoint(world, base, def);
  const tier = BASE_TIERS[base.tier - 1];
  const unit = createEntity(world, base.owner, def.id, at.x, at.y, def.isCarrier ? 1 : 1);
  if (tier && !def.isCarrier) {
    unit.vet = { hp: tier.veteran.hp, damage: tier.veteran.damage };
    if (hasDecree(world, base.owner, 'veterans')) {
      unit.rank = 1;
      unit.vet = { hp: unit.vet.hp + RANK_BONUS.hp, damage: unit.vet.damage + RANK_BONUS.damage };
    }
    unit.maxHp = baseMaxHp(world, unit);
    unit.hp = unit.maxHp;
  }
  unit.facing = at.x >= base.x ? 1 : -1;
  p.stats.unitsTrained++;
  world.events.push({ type: 'trained', id: unit.id, baseId: base.id, defId: def.id, owner: base.owner, x: at.x / MT, y: at.y / MT });
  if (base.rally && !def.isCarrier) {
    // Fresh units fight on the way to the rally point instead of walking through an ambush.
    unit.order = { type: def.attack ? 'attackMove' : 'move', x: base.rally.x, y: base.rally.y };
    unit.path = findPath(world.map, layerOf(world, unit), unit.x, unit.y, base.rally.x, base.rally.y);
    unit.state = unit.path.length > 0 ? 'moving' : 'idle';
  }
}

/** Does a base standing here, at this tier, harvest this node? The renderer draws its supply lines from the same rule. */
export function harvests(base: { x: number; y: number; tier: number }, node: { x: number; y: number; amount: number }): boolean {
  const tier = BASE_TIERS[base.tier - 1];
  return !!tier && node.amount > 0 && distMT(base, { x: toMT(node.x + 0.5), y: toMT(node.y + 0.5) }) <= tier.buildRadius * MT;
}

/** What one harvested node pays this base's owner per second. */
export function harvestRate(world: World, base: Entity): number {
  const p = player(world, base.owner);
  const tier = BASE_TIERS[base.tier - 1];
  if (!tier) return 0;
  return Math.max(1, Math.round(tier.income * REALMS[p.realm].harvestMult * p.incomeMult * (hasDecree(world, p.id, 'harvest') ? 1.25 : 1) * (hasTwist(world, 'bounty') ? TWIST.gather : 1) * (hasRelic(world, p.id, 'plow') ? 1 + RELIC.plow : 1)));
}

/** Resources per second the player is gathering right now. */
export function incomeOf(world: World, owner: number): { feed: number; iron: number } {
  const out = { feed: 0, iron: 0 };
  for (const b of carriersOf(world, owner)) {
    if (b.state !== 'planted') continue;
    const base = forage(world, owner);
    out.feed += base.feed;
    out.iron += base.iron;
    const rate = harvestRate(world, b);
    for (const n of world.map.nodes) if (harvests(b, n)) out[n.kind] += rate;
  }
  return out;
}

/** Once per second: planted bases harvest every node inside their build radius. */
export function stepEconomy(world: World): void {
  const ids = [...world.entities.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const e = world.entities.get(id) as Entity;
    if (e.state !== 'planted' || !unitDef(e).isCarrier) continue;
    const p = player(world, e.owner);
    const tier = BASE_TIERS[e.tier - 1];
    if (!tier) continue;
    const rate = harvestRate(world, e);
    let feed = 0;
    let iron = 0;
    for (const node of world.map.nodes) {
      if (!harvests(e, node)) continue;
      const take = Math.min(node.amount, rate);
      node.amount -= take;
      if (node.kind === 'feed') feed += take;
      else iron += take;
      if (node.amount <= 0) world.events.push({ type: 'nodeDepleted', x: node.x + 0.5, y: node.y + 0.5, kind: node.kind });
    }
    // Foraging: a planted base always scrapes together a little, so a game never freezes when the nodes run dry.
    const base = forage(world, e.owner);
    feed += base.feed;
    iron += base.iron;
    if (feed > 0) {
      p.feed += feed;
      p.stats.feedGathered += feed;
      world.events.push({ type: 'harvest', owner: e.owner, kind: 'feed', amount: feed, x: e.x / MT, y: e.y / MT });
    }
    if (iron > 0) {
      p.iron += iron;
      p.stats.ironGathered += iron;
      world.events.push({ type: 'harvest', owner: e.owner, kind: 'iron', amount: iron, x: e.x / MT, y: e.y / MT });
    }
  }
}
