// The rules behind boons and twists. Everything here belongs to Last Stand; other battles have no `world.stand`.
import { BOON, BOON_EVERY, BOONS, BOON_IDS, BURN, CHILL, TWIST, type BoonId, type StandSetup, type TwistId } from '../data/boons';
import { RELIC } from '../data/relics';
import { hasRelic } from './relicstate';
import { UNITS, type UnitDef } from '../data/defs';
import { damageEntity } from './combat';
import { MT, TICK_RATE } from './core';
import { carriersOf, createEntity, distMT, isStructure, rescaleHp, unitDef } from './entities';
import { spawnPoint } from './production';
import { hasBoon, hasTwist } from './standstate';
import type { CommandResult, Entity, World } from './types';

const BURN_STEP = TICK_RATE / 2;
const OFFER = 3;

export function startStand(world: World, owner: number, setup: StandSetup): void {
  world.stand = { owner, pool: BOON_IDS.filter((b) => setup.pool.includes(b)), twists: [...setup.twists], boons: [], offer: null, given: 0, rising: [] };
  if (setup.twists.includes('noiron')) for (const n of world.map.nodes) if (n.kind === 'iron') n.amount = 0;
}

const eligible = (world: World): BoonId[] => {
  const s = world.stand;
  if (!s) return [];
  return s.pool.filter((id) => !s.boons.includes(id) && (BOONS[id].needs ?? []).every((group) => group.some((g) => s.boons.includes(g))));
};

/** Three to choose from. Once the player has a boon, one of the three always builds on it if any can. */
function drawOffer(world: World): BoonId[] {
  const s = world.stand;
  if (!s) return [];
  const left = eligible(world);
  const offer: BoonId[] = [];
  const draw = (from: BoonId[]): void => {
    const id = from[world.rng.int(from.length)];
    if (!id) return;
    offer.push(id);
    left.splice(left.indexOf(id), 1);
  };
  const partners = left.filter((id) => s.boons.some((b) => BOONS[b].with.includes(id) || BOONS[id].with.includes(b)));
  if (partners.length > 0) draw(partners);
  while (offer.length < OFFER && left.length > 0) draw(left);
  return offer;
}

export function chooseBoon(world: World, owner: number, id: BoonId): CommandResult {
  const s = world.stand;
  if (!s || s.owner !== owner || !s.offer?.includes(id)) return { ok: false, reason: 'That boon isn\'t available right now.' };
  s.offer = null;
  s.boons.push(id);
  if (id === 'giant') for (const e of world.entities.values()) if (e.owner === owner && unitDef(e).isChampion) rescaleHp(world, e);
  world.events.push({ type: 'boon', owner, boon: id });
  return { ok: true };
}

/** A wave was beaten: reinforcements arrive. */
export function waveBeaten(world: World): void {
  const s = world.stand;
  if (!s || !s.boons.includes('reserves')) return;
  const base = carriersOf(world, s.owner).find((b) => b.state === 'planted');
  for (let i = 0; base && i < 2; i++) {
    const at = spawnPoint(world, base, UNITS.royal_guard as UnitDef);
    createEntity(world, s.owner, 'royal_guard', at.x, at.y);
  }
}

export function ignite(world: World, target: Entity, by: number, owner: number): void {
  if (isStructure(target) && !hasTwist(world, 'cinders')) return;
  target.burnUntil = world.tick + BURN.seconds * TICK_RATE;
  target.burnBy = by;
  target.burnOwner = owner;
}

/** A hit landed. Runs before the damage does, so a killing blow still sets its victim on fire. */
export function onHit(world: World, attacker: number, owner: number, target: Entity, fromBase: boolean): void {
  if (!world.stand) return;
  if (hasTwist(world, 'cinders') || hasBoon(world, owner, fromBase ? 'firebaskets' : 'embers')) ignite(world, target, attacker, owner);
  if (!fromBase && !isStructure(target) && hasBoon(world, owner, 'coldsteel')) target.miredUntil = Math.max(target.miredUntil, world.tick + CHILL.seconds * TICK_RATE);
}

/** After a close-up hit: spikes bite back. */
export function onStruck(world: World, attacker: Entity, target: Entity, damage: number): void {
  if (isStructure(target) || !world.entities.has(attacker.id)) return;
  const share = (hasBoon(world, target.owner, 'thorns') ? BOON.thorns : 0) + (unitDef(target).isChampion && hasRelic(world, target.owner, 'collar') ? RELIC.collar : 0);
  if (share > 0) damageEntity(world, attacker, Math.max(1, Math.round(damage * share)), target.id, target.owner);
}

/** Damage multiplier from boons on either side. */
export function boonFactor(world: World, attacker: Entity, target: Entity): number {
  if (!world.stand) return 1;
  let k = 1;
  const mine = attacker.owner;
  const adef = unitDef(attacker);
  if (target.burnUntil > world.tick && hasBoon(world, mine, 'kindling')) k *= 1 + BOON.kindling;
  if (target.miredUntil > world.tick && hasBoon(world, mine, 'shatter')) k *= 1 + BOON.shatter;
  if (!adef.isCarrier) {
    if (attacker.hp * 2 < attacker.maxHp && hasBoon(world, mine, 'frenzy')) k *= 1 + BOON.frenzy;
    if (target.hp >= target.maxHp && hasBoon(world, mine, 'firststrike')) k *= 2;
    if (adef.isChampion && hasBoon(world, mine, 'giant')) k *= 1 + BOON.giant.damage;
  }
  if (!unitDef(target).isCarrier && hasBoon(world, target.owner, 'bulwark') && carriersOf(world, target.owner).some((b) => isStructure(b) && distMT(b, target) <= BOON.bulwark.radius * MT)) k *= 1 - BOON.bulwark.block;
  return k;
}

/** Something died. `killer` may be gone already. */
export function onDeath(world: World, victim: Entity, killerOwner: number, killer: Entity | undefined): void {
  const s = world.stand;
  if (!s) return;
  const near = (tiles: number, owner: number): Entity[] =>
    [...world.entities.values()].filter((e) => e.owner === owner && !unitDef(e).isCarrier && distMT(e, victim) <= tiles * MT).sort((a, b) => a.id - b.id);
  if (victim.owner === s.owner) {
    if (!unitDef(victim).isCarrier && s.boons.includes('martyrs')) for (const e of near(BOON.martyrs.radius, s.owner)) e.hastedUntil = Math.max(e.hastedUntil, world.tick + BOON.martyrs.seconds * TICK_RATE);
    return;
  }
  if (killerOwner === s.owner) {
    if (killer && !unitDef(killer).isCarrier && s.boons.includes('bloodlust')) killer.hp = Math.min(killer.maxHp, killer.hp + Math.round(killer.maxHp * BOON.bloodlust));
    if (s.boons.includes('wildfire') && victim.burnUntil > world.tick) for (const e of near(BOON.spread, victim.owner)) ignite(world, e, killer?.id ?? 0, s.owner);
    const c = world.players[s.owner]?.champion;
    if (c && s.boons.includes('trophies')) c.cooldowns = c.cooldowns.map((t) => Math.max(0, t - BOON.trophies * TICK_RATE)) as [number, number, number];
  }
  if (s.twists.includes('risen') && victim.owner === world.siege?.player && !victim.risen && !unitDef(victim).isChampion)
    s.rising.push({ tick: world.tick + TWIST.risenAfter * TICK_RATE, defId: victim.defId, x: victim.x, y: victim.y, vet: { ...victim.vet } });
}

/** Fire burns in every kind of battle. */
export function stepBurn(world: World): void {
  if (world.over || world.tick % BURN_STEP !== 0) return;
  for (const e of [...world.entities.values()].filter((x) => x.burnUntil > world.tick).sort((a, b) => a.id - b.id)) {
    if (!world.entities.has(e.id)) continue;
    const double = e.miredUntil > world.tick && hasBoon(world, e.burnOwner, 'frostfire') ? 2 : 1;
    damageEntity(world, e, (BURN.perSecond / 2) * double, e.burnBy, e.burnOwner);
  }
}

/** Every tick of a Last Stand: fire, the dead, repairs and the next offer. */
export function stepStand(world: World): void {
  const s = world.stand;
  if (!s || world.over) return;
  stepBurn(world);
  if (s.rising.length > 0 && world.siege) {
    const due = s.rising.filter((r) => r.tick <= world.tick);
    s.rising = s.rising.filter((r) => r.tick > world.tick);
    for (const r of due) {
      const e = createEntity(world, world.siege.player, r.defId, r.x, r.y);
      e.vet = r.vet;
      rescaleHp(world, e);
      e.hp = Math.max(1, Math.round(e.maxHp * TWIST.risenHp));
      e.risen = true;
      world.events.push({ type: 'risen', id: e.id, owner: e.owner, x: e.x / MT, y: e.y / MT });
    }
  }
  if (world.tick % TICK_RATE !== 0) return;
  if (s.boons.includes('masonry')) for (const b of carriersOf(world, s.owner)) if (isStructure(b)) b.hp = Math.min(b.maxHp, b.hp + Math.round(b.maxHp * BOON.masonry));
  const earned = Math.floor((world.siege?.cleared ?? 0) / (s.twists.includes('generous') ? 1 : BOON_EVERY));
  if (s.offer || s.given >= earned) return;
  s.given++;
  const offer = drawOffer(world);
  if (offer.length === 0) return;
  s.offer = offer;
  world.events.push({ type: 'boonOffer', owner: s.owner });
}

