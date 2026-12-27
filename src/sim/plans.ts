// Queued orders: what a unit does after the order it is on. Shift-clicks end up here.
import { isInfiltrator } from '../data/defs';
import { validCaptureTarget } from './capture';
import { canTarget } from './combat';
import { applyCommand, formationOffset, movable } from './commands';
import { MT } from './core';
import { unitDef } from './entities';
import type { Command, CommandResult, Entity, PlannedOrder, World } from './types';

/** Long enough for any real plan, short enough that a stuck key can't fill memory. */
export const PLAN_LIMIT = 12;

type Queueable = Extract<Command, { queue?: boolean }>;

/** What one unit should add to its plan for this command, or null when the order is not for it. */
function forUnit(world: World, cmd: Queueable, e: Entity, i: number, n: number): PlannedOrder | null {
  const def = unitDef(e);
  switch (cmd.type) {
    case 'move':
    case 'attackMove': {
      const off = n > 1 ? formationOffset(i, n) : { x: 0, y: 0 };
      const x = Math.max(0, Math.min(world.map.width * MT - 1, cmd.x + off.x));
      const y = Math.max(0, Math.min(world.map.height * MT - 1, cmd.y + off.y));
      return { type: cmd.type, x, y, pace: cmd.pace, keepHold: cmd.keepHold };
    }
    case 'attack': {
      const t = world.entities.get(cmd.target);
      return t && t.owner !== e.owner && def.attack && canTarget(e, t) ? { type: 'attack', target: cmd.target, pace: cmd.pace, keepHold: cmd.keepHold } : null;
    }
    case 'capture':
      return isInfiltrator(e.defId) && validCaptureTarget(world, e, world.entities.get(cmd.target)) ? { type: 'capture', target: cmd.target } : null;
    case 'hold':
      return def.attack ? { type: 'hold' } : null;
    case 'plant':
      return def.isCarrier ? { type: 'plant' } : null;
  }
}

/** Add an order to the end of each unit's plan. An idle unit starts on it in the same tick. */
export function planOrder(world: World, cmd: Queueable): CommandResult {
  const units = (cmd.type === 'plant' ? [cmd.id] : cmd.ids)
    .map((id) => world.entities.get(id))
    // A base that is packing up can already be told where to walk.
    .filter((e): e is Entity => e !== undefined && e.owner === cmd.player && (movable(e) || e.state === 'unplanting'))
    .sort((a, b) => a.id - b.id);
  if (units.length === 0) return { ok: false, reason: 'Nothing selected can take that order. A base has to pack up first.' };
  let added = 0;
  let full = false;
  let settling = false;
  units.forEach((e, i) => {
    const o = forUnit(world, cmd, e, i, units.length);
    if (!o) return;
    if (e.plan.at(-1)?.type === 'plant') settling = true;
    else if (e.plan.length >= PLAN_LIMIT) full = true;
    else {
      e.plan.push(o);
      added++;
    }
  });
  if (added > 0) {
    const t = 'target' in cmd ? world.entities.get(cmd.target) : cmd.type === 'plant' ? units[0] : undefined;
    if ('x' in cmd) world.events.push({ type: 'command', owner: cmd.player, kind: cmd.type, x: cmd.x / MT, y: cmd.y / MT, ids: units.map((u) => u.id) });
    else if (t && (cmd.type === 'attack' || cmd.type === 'capture')) world.events.push({ type: 'command', owner: cmd.player, kind: cmd.type, x: t.x / MT, y: t.y / MT, ids: units.map((u) => u.id) });
    return { ok: true };
  }
  if (settling) return { ok: false, reason: 'This Siege Corps will occupy land next. Press S to clear its orders first.' };
  if (full) return { ok: false, reason: `You can queue up to ${PLAN_LIMIT} orders. Wait for a few to finish.` };
  return { ok: false, reason: 'Nothing selected can do that.' };
}

function start(world: World, e: Entity, o: PlannedOrder): boolean {
  const rest = e.plan;
  const heard = world.events.length;
  const by = { player: e.owner, ids: [e.id], pace: o.pace, keepHold: o.keepHold };
  const at = { x: o.x ?? e.x, y: o.y ?? e.y };
  let r: CommandResult;
  if (o.type === 'plant') r = applyCommand(world, { type: 'plant', player: e.owner, id: e.id });
  else if (o.type === 'move' || o.type === 'attackMove') r = applyCommand(world, { type: o.type, ...by, ...at });
  else if (o.type === 'hold') r = applyCommand(world, { type: 'hold', player: e.owner, ids: [e.id] });
  else if (o.type === 'attack') r = applyCommand(world, { type: 'attack', ...by, target: o.target ?? 0 });
  else r = applyCommand(world, { type: 'capture', player: e.owner, ids: [e.id], target: o.target ?? 0 });
  // The player heard the acknowledgement when they gave the order.
  world.events.splice(heard, world.events.length - heard, ...world.events.slice(heard).filter((ev) => ev.type !== 'command'));
  e.plan = rest;
  if (o.type === 'plant' && !r.ok) world.events.push({ type: 'planFailed', id: e.id, owner: e.owner, reason: r.reason ?? '' });
  return r.ok;
}

/** Hand every unit that has finished an order its next one. With nothing left to do, a unit that was holding holds again. */
export function stepPlans(world: World): void {
  for (const id of [...world.entities.keys()].sort((a, b) => a - b)) {
    const e = world.entities.get(id);
    if (!e || !movable(e)) continue;
    if (e.plan.length === 0) {
      if (e.post && e.order.type === 'none') {
        e.order = { type: 'hold' };
        e.path = [];
        e.state = 'idle';
      }
      continue;
    }
    // Holding never ends by itself, so a new order ends it. Orders that no longer make sense are skipped.
    while (e.plan.length > 0 && (e.order.type === 'none' || e.order.type === 'hold') && movable(e)) {
      if (start(world, e, e.plan.shift() as PlannedOrder)) break;
    }
  }
}
