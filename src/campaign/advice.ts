// The advisor: short "do this next" steps for games outside the campaign, and the pieces missions share.
import { MT } from '../sim/core';
import { championOf } from '../sim/champion';
import { carriersOf, unitDef } from '../sim/entities';
import type { Entity } from '../sim/types';
import type { Step, StepView } from './types';

const bases = (v: StepView): Entity[] => carriersOf(v.world, v.player);
const planted = (v: StepView): Entity[] => bases(v).filter((b) => b.state === 'planted');
const at = (e: Entity | undefined | null): { x: number; y: number } | null => (e ? { x: e.x / MT, y: e.y / MT } : null);
const army = (v: StepView): Entity[] => [...v.world.entities.values()].filter((e) => e.owner === v.player && !unitDef(e).isCarrier);
const seconds = (v: StepView): number => v.world.tick / 20;

export const plantStep: Step = {
  id: 'plant', focus: 'plant', point: (v) => at(bases(v)[0]),
  text: 'Press P to occupy this spot. Your base gathers feed from meat racks and iron from gray rocks, all by itself.',
  done: (v) => bases(v).some((b) => b.state === 'planted' || b.state === 'planting'),
};

export const baseStep: Step = {
  id: 'base', focus: 'base', point: (v) => at(bases(v)[0]),
  text: 'Click your base, or press H to jump to it.',
  done: (v) => bases(v).some((b) => v.selected.has(b.id)) || planted(v).some((b) => b.tier > 1 || b.upgrading),
};

const trainStep: Step = {
  id: 'train', focus: 'train-royal_guard',
  text: 'Train an army. Press Q for a Flanker or W for a Royal Guard.',
  done: (v) => planted(v).some((b) => b.queue.length > 0 || b.tier > 1) || (v.world.players[v.player]?.stats.unitsTrained ?? 0) > 0,
};

const upgradeStep: Step = {
  id: 'upgrade', focus: 'upgrade',
  text: 'When you can afford it, press U to upgrade your base. You\'ll unlock stronger units, a bigger army and a decree.',
  done: (v) => planted(v).some((b) => b.tier > 1 || b.upgrading),
};

const stompStep: Step = {
  id: 'stomp', focus: 'power-stomp', point: (v) => at(championOf(v.world, v.player)),
  text: 'Your champion is in a fight. Press Q while no base is selected: Stomp damages every enemy nearby.',
  done: (v) => (v.world.players[v.player]?.champion?.cooldowns[0] ?? 0) > 0 || seconds(v) > 600,
};

/** Skirmish against a computer realm. */
export const SKIRMISH_STEPS: Step[] = [
  plantStep,
  trainStep,
  {
    id: 'camp', focus: 'army',
    point: (v) => {
      const from = at(bases(v)[0]);
      if (!from) return null;
      return [...v.world.map.camps].sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0] ?? null;
    },
    text: 'Attack a mercenary camp for resources and experience. Press 0 to select everyone, then right-click where the arrow points.',
    done: (v) => (v.world.players[v.player]?.stats.unitsKilled ?? 0) > 0 || v.world.map.camps.length === 0 || planted(v).some((b) => b.tier > 1) || seconds(v) > 300,
  },
  upgradeStep,
  {
    id: 'win', focus: 'army',
    text: 'To win, destroy or capture every enemy base. Bring a big army, with Breachers or Tyrant Riders to break the walls.',
    done: (v) => (v.world.players[v.player]?.stats.structuresDestroyed ?? 0) > 0 || (army(v).length >= 14 && seconds(v) > 240) || seconds(v) > 540,
  },
];

/** Last Stand. */
export const SIEGE_STEPS: Step[] = [
  plantStep,
  trainStep,
  {
    id: 'near', focus: 'army',
    text: 'The horn means a wave is coming. Fight next to your base. It shoots at enemies and heals your units.',
    done: (v) => (v.world.siege?.cleared ?? 0) >= 1,
  },
  { ...stompStep, done: (v) => stompStep.done(v) || (v.world.siege?.cleared ?? 0) >= 2 },
  upgradeStep,
];
