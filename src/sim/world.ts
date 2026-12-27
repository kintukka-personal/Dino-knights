import { MAX_POP, REALMS, START_RESOURCES, UNITS, type Realm } from '../data/defs';
import { DECREE_IDS } from '../data/decrees';
import { BOON_IDS } from '../data/boons';
import { MAX_RELICS, RELIC_IDS } from '../data/relics';
import { stepRelics } from './relics';
import { stepBurn, stepStand } from './boons';
import type { PlayerStats } from '../app/config';
import { Hasher, Rng, TICK_RATE } from './core';
import { stepChampions, stepRecovery } from './champion';
import { stepDecrees } from './decrees';
import { siegeBeaten, stepSiege } from './siege';
import { stepCapture } from './capture';
import { stepCombat, stepPending, killEntity } from './combat';
import { stepPlans } from './plans';
import { applyCommand } from './commands';
import { carriersOf, setFootprint, unitDef } from './entities';
import { generateMap } from './map';
import { applySeparation, stepMovement } from './movement';
import { stepNeutral, spawnCamps } from './neutrals';
import { refreshPopulation, stepEconomy, stepProduction } from './production';
import { buildGrid } from './spatial';
import type { Command, CommandResult, Entity, Player, World } from './types';
import { updateVision } from './vision';
import { stepMend } from './traits';
import { MT } from './core';

export type { Command, CommandResult, Entity, EntityState, Order, Player, World } from './types';
export { applyCommand } from './commands';
export { createEntity, spawn, carriersOf } from './entities';
export { canAfford, canTrain, trainCost, trainTicks, upgradeCost, upgradeTicks, popUsed, popCapOf, incomeOf } from './production';
export { isEntityVisibleTo } from './vision';

export const emptyStats = (): PlayerStats => ({
  unitsTrained: 0, unitsLost: 0, unitsKilled: 0, structuresDestroyed: 0, basesCaptured: 0, feedGathered: 0, ironGathered: 0, peakPopulation: 0,
});

const freshProgress = (): Pick<Player, 'champion' | 'decrees' | 'offer' | 'relics' | 'relicSlots' | 'rival' | 'decreeTier' | 'landless'> => ({ champion: null, relics: [], relicSlots: MAX_RELICS, rival: null, decrees: [], offer: null, decreeTier: 1, landless: false });

export interface WorldOptions {
  seed: number;
  size?: number;
  /** one per side, 2 to 4: the player, then the opponents */
  realms: Realm[];
  /** realm whose art the neutral warbands use; null for no neutrals */
  neutralRealm?: Realm | null;
  fog?: boolean;
  resources?: 'standard' | 'rich';
  /** which units each realm has; the first ten by default */
  roster?: 1 | 2;
}

/** The realm whose art the warbands use: one nobody plays, or failing that, one the player does not. */
export function warbandRealm(sides: readonly Realm[]): Realm {
  const order: Realm[] = ['horde', 'marsh', 'crown'];
  return order.find((r) => !sides.includes(r)) ?? order.find((r) => r !== sides[0]) ?? 'horde';
}

/** Violet, amber and rose: banners for sides whose realm colour is already taken. */
const SPARE_COLORS = [0x9a5bd0, 0xe0a030, 0xd8689c];
const WARBAND_COLOR = 0x9c9484;

/** A distinct banner colour per side, so two armies of the same realm can be told apart. */
export function bannerColors(sides: readonly Realm[]): number[] {
  let spare = 0;
  return sides.map((r, i) => (sides.indexOf(r) === i ? REALMS[r].color : (SPARE_COLORS[spare++ % SPARE_COLORS.length] as number)));
}

export function createWorld(opts: WorldOptions): World {
  const map = generateMap(opts.seed, opts.size ?? 64, opts.realms.length);
  const colors = bannerColors(opts.realms);
  const res = START_RESOURCES[opts.resources ?? 'standard'];
  const players: Player[] = opts.realms.map((realm, id) => ({
    id, realm, color: colors[id] as number, feed: res.feed, iron: res.iron, pop: 0, popCap: 0, eliminated: false, resigned: false, isNeutral: false, stats: emptyStats(), incomeMult: 1, ...freshProgress(),
  }));
  let neutral = -1;
  if (opts.neutralRealm) {
    neutral = players.length;
    players.push({ id: neutral, realm: opts.neutralRealm, color: opts.realms.includes(opts.neutralRealm) ? WARBAND_COLOR : REALMS[opts.neutralRealm].color, feed: 0, iron: 0, pop: 0, popCap: 999, eliminated: false, resigned: false, isNeutral: true, stats: emptyStats(), incomeMult: 1, ...freshProgress() });
  }
  const world: World = {
    seed: opts.seed, tick: 0, rng: new Rng(opts.seed ^ 0x9e3779b9), map, players, entities: new Map(), nextId: 1,
    vis: players.map((p) => new Uint8Array(map.width * map.height).fill(p.isNeutral ? 2 : 0)),
    events: [], fog: opts.fog ?? true, pending: [], neutral, relics: [], pool: 2, roster: opts.roster ?? 1, siege: null, stand: null, script: {}, over: false, winner: -1, overReason: 'elimination', alertAt: new Map(),
  };
  if (neutral >= 0) spawnCamps(world, neutral);
  return world;
}

function eliminate(world: World, p: Player): void {
  p.eliminated = true;
  for (const id of [...world.entities.keys()].sort((a, b) => a - b)) {
    const e = world.entities.get(id);
    if (e && e.owner === p.id) killEntity(world, e, -1);
  }
  world.events.push({ type: 'eliminated', player: p.id });
}

function checkElimination(world: World): void {
  for (const p of world.players) {
    if (p.isNeutral || p.id === world.siege?.player) continue;
    const resigned = p.eliminated && [...world.entities.values()].some((e) => e.owner === p.id);
    if (resigned) eliminate(world, p);
    else if (!p.eliminated && !p.landless && carriersOf(world, p.id).length === 0) eliminate(world, p);
  }
  if (siegeBeaten(world) && world.siege) (world.players[world.siege.player] as Player).eliminated = true;
  const alive = world.players.filter((p) => !p.isNeutral && !p.eliminated);
  if (!world.over && alive.length <= 1) {
    world.over = true;
    world.winner = alive[0]?.id ?? -1;
    world.overReason = world.players.some((p) => p.resigned) ? 'resign' : 'elimination';
    world.events.push({ type: 'gameOver', winner: world.winner, reason: world.overReason });
  }
}

/** Advance the simulation by exactly one tick. Commands are applied first, in order. */
export function step(world: World, commands: Command[] = []): CommandResult[] {
  if (world.over) return commands.map(() => ({ ok: false, reason: 'The battle is over.' }));
  world.events.length = 0;
  const results = commands.map((c) => applyCommand(world, c));
  stepPlans(world);
  const ids = (): number[] => [...world.entities.keys()].sort((a, b) => a - b);

  const grid = buildGrid(world);
  for (const id of ids()) {
    const e = world.entities.get(id);
    if (!e) continue;
    if (e.home) stepNeutral(world, e);
    stepCombat(world, grid, e);
  }
  stepCapture(world);
  for (const id of ids()) {
    const e = world.entities.get(id);
    if (!e) continue;
    stepMovement(world, e);
    if (e.state === 'planting' || e.state === 'unplanting') {
      e.timer--;
      if (e.timer <= 0) {
        if (e.state === 'planting') {
          e.state = 'planted';
          world.events.push({ type: 'planted', id: e.id, owner: e.owner, x: e.x / MT, y: e.y / MT, tier: e.tier });
        } else {
          e.state = 'idle';
          setFootprint(world, e, false);
        }
      }
    }
    if (unitDef(e).isCarrier) stepProduction(world, e);
  }
  stepPending(world);
  applySeparation(world, buildGrid(world));
  stepChampions(world);
  stepRelics(world);
  if (world.siege) stepSiege(world);
  if (world.stand) stepStand(world);
  else stepBurn(world);
  if (world.tick % TICK_RATE === 0) {
    stepEconomy(world);
    stepRecovery(world);
    stepMend(world);
    stepDecrees(world);
  }
  if (world.tick % 4 === 0) updateVision(world);
  refreshPopulation(world);
  checkElimination(world);
  world.tick++;
  return results;
}

/** Hash of all simulation state. Equal hashes mean equal worlds. */
export function hashWorld(world: World): number {
  const h = new Hasher();
  h.add(world.tick);
  h.add(world.rng.state);
  h.add(world.over ? 1 : 0);
  h.add(world.winner);
  for (const p of world.players) {
    h.add(p.feed);
    h.add(p.iron);
    h.add(p.pop);
    h.add(p.eliminated ? 1 : 0);
    h.add(p.decreeTier);
    for (const d of [...p.decrees, ...(p.offer ?? [])]) h.add(DECREE_IDS.indexOf(d));
    h.add(p.offer?.length ?? 0);
    for (const r of p.relics) h.add(100 + RELIC_IDS.indexOf(r));
    if (p.champion) {
      h.add(p.champion.id);
      h.add(p.champion.xp);
      h.add(p.champion.respawn);
      for (const c of p.champion.cooldowns) h.add(c);
    }
  }
  for (const r of world.relics) for (const n of [RELIC_IDS.indexOf(r.relic), r.x, r.y, r.restUntil]) h.add(n);
  if (world.siege) {
    h.add(world.siege.wave);
    h.add(world.siege.cleared);
    h.add(world.siege.timer);
  }
  if (world.stand) {
    const s = world.stand;
    h.add(s.given);
    for (const b of [...s.boons, ...(s.offer ?? [])]) h.add(BOON_IDS.indexOf(b));
    h.add(s.offer?.length ?? 0);
    for (const r of s.rising) for (const n of [r.tick, r.x, r.y]) h.add(n);
  }
  // Keys are written by mission scripts in a fixed order, but sort anyway: the hash must not depend on it.
  for (const k of Object.keys(world.script).sort()) h.add(Math.round(world.script[k] as number));
  for (const n of world.map.nodes) h.add(n.amount);
  for (const q of world.pending) {
    h.add(q.tick);
    h.add(q.target);
    h.add(q.damage);
  }
  const states = ['idle', 'moving', 'planting', 'planted', 'unplanting'];
  const orders = ['none', 'move', 'attackMove', 'attack', 'capture', 'hold', 'plant'];
  for (const id of [...world.entities.keys()].sort((a, b) => a - b)) {
    const e = world.entities.get(id) as Entity;
    h.add(e.id);
    h.add(e.owner);
    h.add(e.x);
    h.add(e.y);
    h.add(e.hp);
    h.add(e.tier);
    h.add(e.timer);
    h.add(e.cooldown);
    h.add(e.target);
    h.add(e.captureProgress);
    h.add(e.upgrading ? 1 : 0);
    h.add(e.path.length);
    h.add(states.indexOf(e.state));
    h.add(orders.indexOf(e.order.type));
    h.add(e.kills);
    h.add(e.frozenUntil);
    h.add(e.ralliedUntil);
    for (const until of [e.shieldedUntil, e.hastedUntil, e.miredUntil, e.hiddenUntil, e.burnUntil]) h.add(until);
    // Only when it is in use, so that battles saved before these existed keep their hash.
    if (e.venomUntil > 0) h.add(e.venomUntil);
    if (e.post && e.order.type !== 'hold') h.add(1);
    h.add(e.risen ? 1 : 0);
    h.add(e.plan.length);
    for (const o of e.plan) for (const n of [orders.indexOf(o.type), o.x ?? -1, o.y ?? -1, o.target ?? 0]) h.add(n);
    h.add(Math.round(e.pace * 1000));
    h.add(e.queue.length);
    for (const q of e.queue) h.add(q.remaining);
  }
  return h.digest();
}

export { MAX_POP, REALMS, UNITS };
