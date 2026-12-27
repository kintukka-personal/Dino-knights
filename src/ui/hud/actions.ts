// Command-card and hotkey actions. One implementation so buttons and keys behave the same.
import { type PowerId, type PowerSlot } from '../../data/champions';
import { settings } from '../kit/settings';
import { powerBlocked, sidePowers } from '../../sim/champion';
import { UNITS } from '../../data/defs';
import { inputCopy } from '../kit/touch';
import { queued } from '../../orders';
import type { Game } from '../../game';
import type { Entity } from '../../sim/types';
import { QUEUE_LIMIT } from '../../sim/production';
import { canAfford, canTrain, popUsed, trainCost } from '../../sim/world';
import {
  baseActions, hudState, isBase, isCarrierDef, packUpInfo, pickTrainBase, upgradeInfo,
  type ActionId, type Availability, type Subgroup,
} from './logic';

export function showChip(game: Game, text: string, ms = 3500): void {
  hudState(game).chip = { text: inputCopy(text), until: performance.now() + ms };
}

const idsOf = (es: readonly Entity[]): number[] => es.map((e) => e.id);

function selectedCarriers(game: Game, planted: boolean): Entity[] {
  return game.selectedEntities().filter((e) => isCarrierDef(e.defId) && isBase(e) === planted);
}

function toggleMode(game: Game, mode: 'attackMove' | 'rally'): void {
  game.setCommandMode(game.commandMode === mode ? 'none' : mode);
}

/** Train `defId` at the best planted base in the subgroup. `shift` queues up to five. */
export function doTrain(game: Game, bases: readonly Entity[], defId: string, shift: boolean): Availability {
  const w = game.world;
  const base = pickTrainBase(w, bases, defId);
  if (!base) {
    const top = bases.reduce((a, b) => (b.tier > a.tier ? b : a), bases[0] as Entity);
    return { enabled: false, reason: canTrain(w, top.id, defId).reason ?? "That unit can't be trained right now." };
  }
  const def = UNITS[defId];
  const p = w.players[base.owner];
  let n = 1;
  if (shift && def && p) {
    const cost = trainCost(w, base.owner, defId);
    const byFeed = cost.feed > 0 ? Math.floor(p.feed / cost.feed) : 5;
    const byIron = cost.iron > 0 ? Math.floor(p.iron / cost.iron) : 5;
    const byPop = def.pop > 0 ? Math.floor((p.popCap - popUsed(w, base.owner)) / def.pop) : 5;
    n = Math.max(1, Math.min(5, QUEUE_LIMIT - base.queue.length, byFeed, byIron, byPop));
  }
  for (let i = 0; i < n; i++) game.issue({ type: 'train', player: game.localPlayer, baseId: base.id, defId });
  return { enabled: true };
}

/** Every unit that can fight or act; bases and base carriers stay where they are. */
export function selectArmy(game: Game): number {
  const army = [...game.world.entities.values()].filter((e) => e.owner === game.localPlayer && !UNITS[e.defId]?.isCarrier);
  if (army.length === 0) return 0;
  game.selected.clear();
  for (const e of army) game.selected.add(e.id);
  return army.length;
}

/** Turn automatic casting of one power, or of all of them, on or off. */
export function toggleAuto(game: Game, powers: readonly PowerSlot[]): boolean {
  const on = !powers.every((p) => game.autoPowers.has(p));
  for (const p of powers) {
    if (on) game.autoPowers.add(p);
    else game.autoPowers.delete(p);
  }
  game.onPrefs?.();
  const what = powers.length === 1 ? sidePowers(game.world, game.localPlayer)[powers[0] as PowerSlot].name : 'All powers';
  showChip(game, on ? `${what}: automatic. Your champion decides when.` : `${what}: manual. You decide when.`, 2200);
  return on;
}

export const toggleMap = (): void => settings.set({ showMap: !settings.get().showMap });

export function toggleMarch(game: Game): boolean {
  game.marchTogether = !game.marchTogether;
  game.onPrefs?.();
  showChip(game, game.marchTogether ? 'Marching together. Your next order moves everyone at the slowest unit\'s speed.' : 'Marching freely. Every unit moves at its own speed.', 3000);
  return game.marchTogether;
}

/** Touch players have no Shift key, so a switch on the HUD stands in for it. */
export function toggleQueue(game: Game): boolean {
  game.queueOrders = !game.queueOrders;
  showChip(game, game.queueOrders ? 'Queue is on. Tap several places and your units will go to each one in turn.' : 'Queue is off. New orders replace old ones.', 3500);
  return game.queueOrders;
}

export function castPower(game: Game, power: PowerId): Availability {
  const reason = powerBlocked(game.world, game.localPlayer, power);
  if (reason) return { enabled: false, reason };
  game.issue({ type: 'power', player: game.localPlayer, power });
  return { enabled: true };
}

export function doAction(game: Game, action: ActionId, sub: Subgroup | null, opts: { defId?: string; shift?: boolean } = {}): Availability {
  const me = game.localPlayer;
  switch (action) {
    case 'move':
      showChip(game, 'Move: right-click the map or the minimap.');
      return { enabled: true };
    case 'capture':
      showChip(game, 'Capture: right-click an enemy base.');
      return { enabled: true };
    case 'attackMove': {
      if (!sub || !sub.entities.some((e) => UNITS[e.defId]?.attack)) return { enabled: false, reason: 'Nothing selected can attack. Select units that can fight.' };
      toggleMode(game, 'attackMove');
      return { enabled: true };
    }
    case 'stop': {
      const ids = idsOf(game.selectedEntities().filter((e) => !isBase(e)));
      if (ids.length === 0) return { enabled: false, reason: 'Select some units to stop.' };
      game.issue({ type: 'stop', player: me, ids });
      return { enabled: true };
    }
    case 'hold': {
      const ids = idsOf(game.selectedEntities().filter((e) => !isBase(e)));
      if (ids.length === 0) return { enabled: false, reason: 'Select some units to hold position.' };
      game.issue({ type: 'hold', player: me, ids, ...queued(game, opts.shift) });
      return { enabled: true };
    }
    case 'plant': {
      const cs = selectedCarriers(game, false);
      if (cs.length === 0) return { enabled: false, reason: "Select a Siege Corps that isn't a base yet." };
      for (const c of cs) game.issue({ type: 'plant', player: me, id: c.id, ...queued(game, opts.shift) });
      return { enabled: true };
    }
    case 'unplant': {
      const cs = selectedCarriers(game, true);
      if (cs.length === 0) return { enabled: false, reason: 'Select a base first.' };
      const ok = cs.filter((c) => packUpInfo(c).enabled);
      if (ok.length === 0) return packUpInfo(cs[0] as Entity);
      for (const c of ok) game.issue({ type: 'unplant', player: me, id: c.id });
      return { enabled: true };
    }
    case 'upgrade': {
      const cs = selectedCarriers(game, true);
      if (cs.length === 0) return { enabled: false, reason: 'Select a base first.' };
      const pick = cs.find((c) => upgradeInfo(game.world, c).enabled);
      if (!pick) return upgradeInfo(game.world, cs[0] as Entity);
      game.issue({ type: 'upgrade', player: me, id: pick.id });
      return { enabled: true };
    }
    case 'rally': {
      const cs = selectedCarriers(game, true);
      if (cs.length === 0) return { enabled: false, reason: 'Select a base first.' };
      toggleMode(game, 'rally');
      return { enabled: true };
    }
    case 'train': {
      if (!sub || sub.kind !== 'base' || !opts.defId) return { enabled: false, reason: 'Select a base first.' };
      return doTrain(game, sub.entities, opts.defId, opts.shift === true);
    }
    default:
      return { enabled: false };
  }
}

export { baseActions, canAfford };
