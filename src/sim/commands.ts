import { BASE_TIERS, UNITS, isInfiltrator } from '../data/defs';
import { MT, TICK_RATE } from './core';
import { castPower } from './champion';
import { chooseDecree } from './decrees';
import { dropRelic } from './relics';
import { chooseBoon } from './boons';
import { canTarget } from './combat';
import { validCaptureTarget } from './capture';
import { baseMaxHp, carriersOf, distMT, layerOf, player, setFootprint, unitDef, unitFor } from './entities';
import { terrainAt, GRASS } from './map';
import { findPath } from './pathfinding';
import { planOrder } from './plans';
import { canAfford, canTrain, trainCost, trainTicks, upgradeCost, upgradeTicks } from './production';
import type { Command, CommandResult, Entity, World } from './types';

/** Minimum gap between two planted bases, in tiles. */
const BASE_SPACING = 7;

function owned(world: World, player: number, id: number): Entity | null {
  const e = world.entities.get(id);
  return e && e.owner === player ? e : null;
}

/** Formation offsets (in milli-tiles) so a group does not stack on one point. */
export function formationOffset(i: number, n: number): { x: number; y: number } {
  const cols = Math.ceil(Math.sqrt(n));
  const col = i % cols;
  const row = Math.floor(i / cols);
  return { x: Math.round((col - (cols - 1) / 2) * 1.5 * MT), y: Math.round((row - (Math.ceil(n / cols) - 1) / 2) * 1.5 * MT) };
}

const paceOf = (cmd: { pace?: number }): number => (cmd.pace !== undefined && cmd.pace > 0 ? cmd.pace : 0);

function clearOrders(e: Entity): void {
  e.pace = 0;
  e.order = { type: 'none' };
  e.post = false;
  e.plan = [];
  e.target = 0;
}

export function movable(e: Entity): boolean {
  return (e.state === 'idle' || e.state === 'moving') && !e.upgrading;
}

function issueMove(world: World, cmd: Extract<Command, { type: 'move' | 'attackMove' }>): CommandResult {
  const units = cmd.ids
    .map((id) => owned(world, cmd.player, id))
    .filter((e): e is Entity => e !== null && movable(e))
    .sort((a, b) => a.id - b.id);
  if (units.length === 0) return { ok: false, reason: 'Nothing selected can move. A base has to pack up first.' };
  const maxX = world.map.width * MT - 1;
  const maxY = world.map.height * MT - 1;
  units.forEach((e, i) => {
    const off = units.length > 1 ? formationOffset(i, units.length) : { x: 0, y: 0 };
    const x = Math.max(0, Math.min(maxX, cmd.x + off.x));
    const y = Math.max(0, Math.min(maxY, cmd.y + off.y));
    e.target = 0;
    e.plan = [];
    e.pace = paceOf(cmd);
    e.post = e.post && cmd.keepHold === true;
    const attacks = cmd.type === 'attackMove' && unitDef(e).attack !== null;
    e.order = { type: attacks ? 'attackMove' : 'move', x, y };
    e.path = findPath(world.map, layerOf(world, e), e.x, e.y, x, y);
    e.state = e.path.length > 0 ? 'moving' : 'idle';
    if (e.path.length === 0 && e.order.type === 'move') e.order = { type: 'none' };
  });
  world.events.push({ type: 'command', owner: cmd.player, kind: cmd.type, x: cmd.x / MT, y: cmd.y / MT, ids: units.map((u) => u.id) });
  return { ok: true };
}

/** Why a Siege Corps can't become a base where it stands, or null when it can. */
export function siteBlocked(world: World, e: Entity): string | null {
  const tx = Math.floor(e.x / MT);
  const ty = Math.floor(e.y / MT);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (terrainAt(world.map, tx + dx, ty + dy) !== GRASS) return "Can't occupy this spot. Move to a wider patch of open grass.";
    }
  }
  for (const o of world.entities.values()) {
    if (o.id !== e.id && unitDef(o).isCarrier && (o.state === 'planted' || o.state === 'planting') && distMT(o, e) < BASE_SPACING * MT) {
      return `Too close to another base. Move at least ${BASE_SPACING} tiles away from it.`;
    }
  }
  return null;
}

export function applyCommand(world: World, cmd: Command): CommandResult {
  const p = world.players[cmd.player];
  if (!p || p.eliminated) return { ok: false, reason: "You're not in this battle." };
  if (world.over) return { ok: false, reason: 'The battle is over.' };
  if ('queue' in cmd && cmd.queue) return planOrder(world, cmd);
  switch (cmd.type) {
    case 'move':
    case 'attackMove':
      return issueMove(world, cmd);
    case 'stop': {
      for (const id of cmd.ids) {
        const e = owned(world, cmd.player, id);
        if (e) e.plan = [];
        if (!e || !movable(e)) continue;
        clearOrders(e);
        e.path = [];
        e.state = 'idle';
      }
      return { ok: true };
    }
    case 'hold': {
      const units = cmd.ids.map((id) => owned(world, cmd.player, id)).filter((e): e is Entity => e !== null && movable(e) && unitDef(e).attack !== null);
      if (units.length === 0) return { ok: false, reason: 'Nothing selected can hold position. Select units that can fight.' };
      for (const e of units) {
        clearOrders(e);
        e.order = { type: 'hold' };
        e.post = true;
        e.path = [];
        e.state = 'idle';
      }
      return { ok: true };
    }
    case 'attack': {
      const target = world.entities.get(cmd.target);
      if (!target || target.owner === cmd.player) return { ok: false, reason: 'Choose an enemy to attack.' };
      const attackers = cmd.ids
        .map((id) => owned(world, cmd.player, id))
        .filter((e): e is Entity => e !== null && movable(e) && canTarget(e, target) && unitDef(e).attack !== null)
        .sort((a, b) => a.id - b.id);
      if (attackers.length === 0) {
        const air = unitDef(target).layer === 'air';
        return { ok: false, reason: air ? 'Nothing selected can hit flyers. Use rangers, Skybacks or your champion.' : 'Nothing selected can attack. Select units that can fight.' };
      }
      for (const e of attackers) {
        e.plan = [];
        e.order = { type: 'attack', target: target.id };
        e.target = target.id;
        e.pace = paceOf(cmd);
        e.post = e.post && cmd.keepHold === true;
      }
      world.events.push({ type: 'command', owner: cmd.player, kind: 'attack', x: target.x / MT, y: target.y / MT, ids: attackers.map((a) => a.id) });
      return { ok: true };
    }
    case 'capture': {
      const target = world.entities.get(cmd.target);
      const agents = cmd.ids
        .map((id) => owned(world, cmd.player, id))
        .filter((e): e is Entity => e !== null && isInfiltrator(e.defId) && movable(e))
        .sort((a, b) => a.id - b.id);
      if (agents.length === 0) return { ok: false, reason: 'Only infiltrators can capture a base. Select some first.' };
      if (!validCaptureTarget(world, agents[0] as Entity, target)) return { ok: false, reason: 'Choose an enemy base to capture.' };
      for (const e of agents) {
        e.plan = [];
        e.order = { type: 'capture', target: (target as Entity).id };
        e.target = 0;
        e.pace = 0;
        e.post = false;
      }
      world.events.push({ type: 'command', owner: cmd.player, kind: 'capture', x: (target as Entity).x / MT, y: (target as Entity).y / MT, ids: agents.map((a) => a.id) });
      return { ok: true };
    }
    case 'plant': {
      const e = owned(world, cmd.player, cmd.id);
      if (!e || !unitDef(e).isCarrier) return { ok: false, reason: 'Only a Siege Corps can occupy land.' };
      if (!movable(e)) return { ok: false, reason: e.state === 'planted' ? 'This Siege Corps is already a base.' : 'Wait for this Siege Corps to finish setting up or packing up.' };
      const bad = siteBlocked(world, e);
      if (bad) return { ok: false, reason: bad };
      clearOrders(e);
      e.path = [];
      e.state = 'planting';
      e.timer = 60;
      setFootprint(world, e, true);
      world.events.push({ type: 'plantStart', id: e.id, owner: e.owner, x: e.x / MT, y: e.y / MT });
      return { ok: true };
    }
    case 'unplant': {
      const e = owned(world, cmd.player, cmd.id);
      if (!e || !unitDef(e).isCarrier) return { ok: false, reason: 'Only a Siege Corps can pack up.' };
      if (e.state !== 'planted') return { ok: false, reason: "This Siege Corps isn't a base yet." };
      if (e.upgrading) return { ok: false, reason: 'Wait for the upgrade to finish before you pack up.' };
      if (e.queue.length > 0) return { ok: false, reason: 'Finish or cancel the units in training before you pack up.' };
      e.state = 'unplanting';
      e.timer = 60;
      world.events.push({ type: 'unplantStart', id: e.id, owner: e.owner, x: e.x / MT, y: e.y / MT });
      return { ok: true };
    }
    case 'upgrade': {
      const e = owned(world, cmd.player, cmd.id);
      if (!e || !unitDef(e).isCarrier) return { ok: false, reason: 'Only a base can upgrade.' };
      if (e.state !== 'planted') return { ok: false, reason: 'Occupy land first.' };
      if (e.upgrading) return { ok: false, reason: 'This base is already upgrading.' };
      const next = BASE_TIERS[e.tier];
      const price = upgradeCost(world, cmd.player, e.tier);
      if (!next || !price) return { ok: false, reason: 'This base is fully upgraded.' };
      if (!canAfford(p, price)) {
        return { ok: false, reason: `Needs ${price.feed} feed and ${price.iron} iron. You have ${Math.floor(p.feed)} and ${Math.floor(p.iron)}.` };
      }
      p.feed -= price.feed;
      p.iron -= price.iron;
      e.upgrading = true;
      e.timer = upgradeTicks(world, cmd.player, e.tier);
      world.events.push({ type: 'upgradeStart', id: e.id, owner: e.owner, tier: next.tier });
      return { ok: true };
    }
    case 'train': {
      const base = owned(world, cmd.player, cmd.baseId);
      if (!base) return { ok: false, reason: 'You can only train units at your own base.' };
      const defId = unitFor(world, cmd.player, cmd.defId);
      const check = canTrain(world, base.id, defId);
      if (!check.ok) return check;
      const cost = trainCost(world, cmd.player, defId);
      p.feed -= cost.feed;
      p.iron -= cost.iron;
      const ticks = trainTicks(world, base.id, defId);
      base.queue.push({ defId, remaining: ticks, total: ticks });
      world.events.push({ type: 'queued', baseId: base.id, defId, owner: cmd.player });
      return { ok: true };
    }
    case 'cancelTrain': {
      const base = owned(world, cmd.player, cmd.baseId);
      const item = base?.queue[cmd.index];
      if (!base || !item) return { ok: false, reason: 'That unit is no longer in the queue.' };
      const cost = trainCost(world, cmd.player, item.defId);
      p.feed += cost.feed;
      p.iron += cost.iron;
      base.queue.splice(cmd.index, 1);
      return { ok: true };
    }
    case 'rally': {
      const base = owned(world, cmd.player, cmd.baseId);
      if (!base || !unitDef(base).isCarrier) return { ok: false, reason: 'Only a base can have a rally point.' };
      base.rally = { x: Math.max(0, Math.min(world.map.width * MT - 1, cmd.x)), y: Math.max(0, Math.min(world.map.height * MT - 1, cmd.y)) };
      world.events.push({ type: 'command', owner: cmd.player, kind: 'rally', x: cmd.x / MT, y: cmd.y / MT, ids: [base.id] });
      return { ok: true };
    }
    case 'power':
      return castPower(world, cmd.player, cmd.power);
    case 'decree':
      return chooseDecree(world, cmd.player, cmd.id);
    case 'boon':
      return chooseBoon(world, cmd.player, cmd.id);
    case 'dropRelic':
      return dropRelic(world, cmd.player, cmd.id);
    case 'resign': {
      p.eliminated = true;
      p.resigned = true;
      return { ok: true };
    }
  }
}

export { baseMaxHp, carriersOf, player, UNITS };
