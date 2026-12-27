// Relics on the ground and in the champion's hands: who drops one, who picks it up, what the slow ones do.
import { DROP_REST, FIRST_RELICS, PICKUP_RADIUS, RELIC, RELIC_IDS, RELICS, type RelicId } from '../data/relics';
import { MT, TICK_RATE } from './core';
import { UNITS, type UnitDef } from '../data/defs';
import { carriersOf, createEntity, distMT, rescaleHp, unitDef, unitFor } from './entities';
import { popCapOf, popUsed, spawnPoint } from './production';
import { hasRelic, inAura } from './relicstate';
import type { CommandResult, Entity, World } from './types';

const FULL_GAP = 12 * TICK_RATE;

const heroOf = (world: World, owner: number): Entity | undefined => world.entities.get(world.players[owner]?.champion?.id ?? 0);

/** Health follows the scale as it changes hands. */
function refit(world: World, owner: number, id: RelicId): void {
  const hero = heroOf(world, owner);
  if (hero && id === 'scale') rescaleHp(world, hero);
}

export function giveRelic(world: World, owner: number, id: RelicId): boolean {
  const p = world.players[owner];
  if (!p || p.relics.length >= p.relicSlots || p.relics.includes(id)) return false;
  p.relics.push(id);
  refit(world, owner, id);
  return true;
}

/** A relic nobody has yet. Once every one is in play, any may turn up again. */
function draw(world: World): RelicId {
  const used = new Set([...world.players.flatMap((p) => p.relics), ...world.relics.map((r) => r.relic)]);
  const all = world.pool === 1 ? RELIC_IDS.slice(0, FIRST_RELICS) : RELIC_IDS;
  const fresh = all.filter((r) => !used.has(r));
  const from = fresh.length > 0 ? fresh : all;
  return from[world.rng.int(from.length)] as RelicId;
}

/** A mercenary died. The last one of a camp leaves its relic where it fell. */
export function campFell(world: World, victim: Entity): void {
  const home = victim.home;
  if (!home || victim.owner !== world.neutral || !world.players.some((p) => p.champion)) return;
  for (const e of world.entities.values()) if (e.owner === world.neutral && e.home && e.home.x === home.x && e.home.y === home.y) return;
  // Some battles hold only a few relics. Without a limit, every camp has one.
  const left = world.script['relics.left'];
  if (left !== undefined) {
    if (left <= 0) return;
    world.script['relics.left'] = left - 1;
  }
  const relic = draw(world);
  world.relics.push({ relic, x: victim.x, y: victim.y, by: -1, restUntil: 0 });
  world.events.push({ type: 'relicDrop', relic, owner: -1, x: victim.x / MT, y: victim.y / MT });
}

export function dropRelic(world: World, owner: number, id: RelicId): CommandResult {
  const p = world.players[owner];
  const i = p?.relics.indexOf(id) ?? -1;
  if (!p || i < 0) return { ok: false, reason: `Your champion isn't carrying the ${RELICS[id]?.name ?? 'relic'}.` };
  const hero = heroOf(world, owner);
  if (!hero) return { ok: false, reason: 'Your champion has to be on the battlefield to drop a relic.' };
  p.relics.splice(i, 1);
  refit(world, owner, id);
  world.relics.push({ relic: id, x: hero.x, y: hero.y, by: owner, restUntil: world.tick + DROP_REST * TICK_RATE });
  world.events.push({ type: 'relicDrop', relic: id, owner, x: hero.x / MT, y: hero.y / MT });
  return { ok: true };
}

/** Whoever stands closest gets it, as long as their champion has a free hand. */
function pickUp(world: World): void {
  for (const r of [...world.relics]) {
    const near = [...world.entities.values()]
      .filter((e) => !unitDef(e).isCarrier && world.players[e.owner]?.champion && !(r.by === e.owner && r.restUntil > world.tick) && distMT(e, r) <= PICKUP_RADIUS * MT)
      .sort((a, b) => distMT(a, r) - distMT(b, r) || a.id - b.id);
    for (const e of near) {
      if (giveRelic(world, e.owner, r.relic)) {
        world.relics.splice(world.relics.indexOf(r), 1);
        world.events.push({ type: 'relicTaken', relic: r.relic, owner: e.owner, x: r.x / MT, y: r.y / MT });
        break;
      }
      const key = `${e.owner}:relic`;
      if (world.tick - (world.alertAt.get(key) ?? -9999) < FULL_GAP) continue;
      world.alertAt.set(key, world.tick);
      world.events.push({ type: 'relicFull', relic: r.relic, owner: e.owner });
    }
  }
}

/** The egg: one more raider beside the first base, if there is room for it. */
function hatch(world: World, owner: number): void {
  const base = carriersOf(world, owner).find((b) => b.state === 'planted');
  const def = UNITS[unitFor(world, owner, 'flanker')] as UnitDef;
  if (!base || popUsed(world, owner) + def.pop > popCapOf(world, owner)) return;
  const at = spawnPoint(world, base, def);
  createEntity(world, owner, def.id, at.x, at.y);
}

export function stepRelics(world: World): void {
  if (world.relics.length > 0 && world.tick % 5 === 0) pickUp(world);
  if (world.tick % TICK_RATE !== 0) return;
  for (const p of world.players) {
    if (p.relics.length === 0) continue;
    if (world.tick > 0 && world.tick % (RELIC.egg * TICK_RATE) === 0 && hasRelic(world, p.id, 'egg')) hatch(world, p.id);
    const hero = heroOf(world, p.id);
    const heal = (e: Entity, share: number): void => {
      e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.round(e.maxHp * share)));
    };
    if (hero && hasRelic(world, p.id, 'cup')) heal(hero, RELIC.cup);
    if (hero && hasRelic(world, p.id, 'bell')) for (const e of world.entities.values()) if (e.owner === p.id && !unitDef(e).isCarrier && inAura(world, e, 'bell')) heal(e, RELIC.bell);
  }
}
