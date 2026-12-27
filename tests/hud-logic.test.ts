import { describe, expect, it } from 'vitest';
import { BASE_TIERS, ROSTER, UNITS, UNIT_ORDER } from '../src/data/defs';
import { Game } from '../src/game';
import { setFootprint } from '../src/sim/entities';
import {
  GRID_KEYS, activeSubgroup, buildSubgroups, cardLayout, cycleSubgroup, queueEta, queueProgress, popTone, upgradeInfo, upgradeProgress,
  beats, captureFraction, stateLabel, unitStats,
} from '../src/ui/hud/logic';
import { miniToTile, pointerToMini, tileToMini, tilesToMilli, viewToMini } from '../src/ui/hud/minimap-math';
import { spawn } from '../src/sim/world';

function setup() {
  const game = new Game({ config: { seed: 7 } });
  const base = game.carriers()[0]!;
  return { game, base };
}

function plant(game: Game, tier = 1) {
  const base = game.carriers()[0]!;
  base.state = 'planted';
  base.tier = tier;
  setFootprint(game.world, base, true);
  game.selected.clear();
  game.selected.add(base.id);
  game.world.players[0]!.feed = 5000;
  game.world.players[0]!.iron = 5000;
  game.world.players[0]!.popCap = 40;
  return base;
}

describe('subgroups', () => {
  it('splits a mixed selection and puts units before the base', () => {
    const { game } = setup();
    plant(game);
    const f = spawn(game.world, 0, 'flanker', 10, 10);
    const g = spawn(game.world, 0, 'royal_guard', 11, 10);
    for (const e of [f, g]) game.selected.add(e.id);
    const groups = buildSubgroups(game.selectedEntities());
    expect(groups.map((s) => s.key)).toEqual(['flanker', 'royal_guard', 'base']);
    expect(activeSubgroup(game)?.key).toBe('flanker');
    expect(cycleSubgroup(game)).toBe(true);
    expect(activeSubgroup(game)?.key).toBe('royal_guard');
    cycleSubgroup(game, true);
    expect(activeSubgroup(game)?.key).toBe('flanker');
  });
  it('treats an unplanted carrier as its own subgroup', () => {
    const { game, base } = setup();
    game.selected.add(base.id);
    expect(buildSubgroups(game.selectedEntities())[0]?.kind).toBe('carrier');
  });
});

describe('command card layout', () => {
  it('empty selection gives ten empty slots', () => {
    const { game } = setup();
    const slots = cardLayout(game, null);
    expect(slots).toHaveLength(10);
    expect(slots.every((s) => s.kind === 'empty')).toBe(true);
  });
  it('units get Attack-move on A, Stop on S and Hold on D; moving needs no button', () => {
    const { game } = setup();
    const u = spawn(game.world, 0, 'flanker', 10, 10);
    game.selected.add(u.id);
    const slots = cardLayout(game, activeSubgroup(game));
    expect(slots.slice(0, 3).map((s) => [s.action, s.hotkey])).toEqual([['attackMove', 'A'], ['stop', 'S'], ['hold', 'D']]);
    expect(slots[3]?.kind).toBe('empty');
  });
  it('shade agents also get Capture', () => {
    const { game } = setup();
    const u = spawn(game.world, 0, 'shade_agent', 10, 10);
    game.selected.add(u.id);
    expect(cardLayout(game, activeSubgroup(game))[3]?.action).toBe('capture');
  });
  it('a travelling carrier shows only what it can do: plant and stop', () => {
    const { game, base } = setup();
    game.selected.add(base.id);
    const slots = cardLayout(game, activeSubgroup(game));
    expect(slots.filter((s) => s.action).map((s) => [s.action, s.enabled])).toEqual([['plant', true], ['stop', true]]);
  });
  it('a planted base shows ten train buttons in grid order with Q W E R T / A S D F G', () => {
    const { game } = setup();
    plant(game, 4);
    const slots = cardLayout(game, activeSubgroup(game));
    expect(slots.filter((s) => s.kind === 'train').map((s) => s.defId)).toEqual(ROSTER.crown);
    expect(slots.slice(0, 10).map((s) => s.hotkey).join('')).toBe(GRID_KEYS.slice(0, 10).join(''));
    expect(slots.slice(0, 10).every((s) => s.enabled && !s.locked)).toBe(true);
  });
  it('locks units above the base tier and says which tier', () => {
    const { game } = setup();
    plant(game, 1);
    const slots = cardLayout(game, activeSubgroup(game));
    const tyrant = slots.find((s) => s.defId === 'tyrant_rider')!;
    expect(tyrant.locked).toBe(true);
    expect(tyrant.lockTier).toBe(2);
    expect(tyrant.enabled).toBe(false);
    expect(tyrant.reason).toBe('Tyrant Rider needs a Keep.');
    expect(slots.find((s) => s.defId === 'breacher')?.lockTier).toBe(3);
    expect(slots.find((s) => s.defId === 'flanker')?.enabled).toBe(true);
  });
  it('dims unaffordable units with the real reason', () => {
    const { game } = setup();
    plant(game, 4);
    game.world.players[0]!.feed = 100;
    const f = cardLayout(game, activeSubgroup(game)).find((s) => s.defId === 'flanker')!;
    expect(f.enabled).toBe(false);
    expect(f.dim).toBe(true);
    expect(f.locked).toBe(false);
    expect(f.reason).toMatch(/^Needs 120 feed and 60 iron\. You have 100 and/);
  });
  it('reports a full population', () => {
    const { game } = setup();
    plant(game, 1);
    for (let i = 0; i < 4; i++) spawn(game.world, 0, 'royal_guard', 10 + i, 10);
    const f = cardLayout(game, activeSubgroup(game)).find((s) => s.defId === 'royal_guard')!;
    expect(f.reason).toMatch(/^Population is full/);
  });
});

describe('upgrade info', () => {
  it('derives cost, time and unlocks from BASE_TIERS and UNITS', () => {
    const { game } = setup();
    const base = plant(game, 1);
    const i = upgradeInfo(game.world, base);
    expect(i.nextTier).toBe(2);
    expect(i.cost).toEqual(BASE_TIERS[1]?.upgradeCost);
    expect(i.seconds).toBe(BASE_TIERS[1]?.upgradeTime);
    expect(i.unlocks).toEqual(expect.arrayContaining(['Tyrant Rider', 'Powderback', 'Siege Corps']));
    expect(i.enabled).toBe(true);
  });
  it('explains refusals', () => {
    const { game } = setup();
    const base = plant(game, 1);
    game.world.players[0]!.feed = 10;
    expect(upgradeInfo(game.world, base).reason).toMatch(/^Needs 200 feed and 150 iron\. You have 10 and/);
    game.world.players[0]!.feed = 5000;
    base.upgrading = true;
    expect(upgradeInfo(game.world, base).reason).toBe('This base is already upgrading.');
    base.upgrading = false;
    base.tier = 4;
    expect(upgradeInfo(game.world, base).reason).toBe('This base is fully upgraded.');
    base.tier = 1;
    base.state = 'idle';
    expect(upgradeInfo(game.world, base).reason).toBe('Occupy land first.');
  });
});

describe('progress maths', () => {
  it('queue progress runs 0..1 and clamps', () => {
    expect(queueProgress({ remaining: 140, total: 140 })).toBe(0);
    expect(queueProgress({ remaining: 35, total: 140 })).toBeCloseTo(0.75);
    expect(queueProgress({ remaining: 0, total: 140 })).toBe(1);
    expect(queueProgress({ remaining: -5, total: 140 })).toBe(1);
    expect(queueProgress({ remaining: 5, total: 0 })).toBe(1);
  });
  it('queue ETA sums the remaining ticks into seconds', () => {
    expect(queueEta([{ defId: 'flanker', remaining: 40, total: 140 }, { defId: 'flanker', remaining: 140, total: 140 }])).toBe(9);
  });
  it('upgrade progress follows the timer', () => {
    const { game } = setup();
    const base = plant(game, 1);
    base.upgrading = true;
    base.timer = 150;
    expect(upgradeProgress(game.world, base)).toBeCloseTo(0.5);
    base.upgrading = false;
    expect(upgradeProgress(game.world, base)).toBe(0);
  });
  it('capture fraction scales with tier', () => {
    const { game } = setup();
    const base = plant(game, 1);
    base.captureProgress = 60;
    expect(captureFraction(base)).toBeCloseTo(0.5);
  });
  it('population tone warns near the cap', () => {
    expect(popTone(5, 20)).toBe('ok');
    expect(popTone(18, 20)).toBe('warn');
    expect(popTone(20, 20)).toBe('full');
    expect(popTone(3, 0)).toBe('ok');
  });
});

describe('unit stats and state', () => {
  it('computes dps with veteran damage', () => {
    const { game } = setup();
    const u = spawn(game.world, 0, 'tyrant_rider', 10, 10);
    expect(unitStats(u)?.dps).toBeCloseTo(60 / 1.3, 0);
    u.vet = { hp: 0, damage: 0.1 };
    expect(unitStats(u)?.damage).toBe(66);
    expect(unitStats(u)?.vet).toBe(true);
    expect(stateLabel(u)).toBe('Idle');
    u.order = { type: 'attackMove', x: 1, y: 1 };
    expect(stateLabel(u)).toBe('Advancing');
    u.order = { type: 'hold' };
    expect(stateLabel(u)).toBe('Holding');
  });
});

describe('what beats what', () => {
  it('agrees both ways and never lists a unit against itself', () => {
    const all = UNIT_ORDER.map((id) => UNITS[id]!);
    for (const a of all) {
      expect(beats(a, UNIT_ORDER)).not.toContain(a.name);
      for (const name of beats(a, UNIT_ORDER)) expect(beats(all.find((u) => u.name === name)!, UNIT_ORDER, 99), `${a.name} beats ${name}`).not.toContain(a.name);
    }
  });
});

describe('minimap transforms', () => {
  const map = { width: 64, height: 64 };
  it('maps tiles to pixels and back', () => {
    expect(tileToMini(map, 256, 32, 16)).toEqual({ x: 128, y: 64 });
    const t = miniToTile(map, 256, 128, 64);
    expect(t.x).toBeCloseTo(32);
    expect(t.y).toBeCloseTo(16);
  });
  it('clamps pointer positions inside the map', () => {
    const t = miniToTile(map, 256, -20, 999);
    expect(t.x).toBe(0);
    expect(t.y).toBeLessThan(64);
  });
  it('clips the camera rectangle', () => {
    expect(viewToMini(map, 256, { x0: -4, y0: 60, x1: 10, y1: 70 })).toEqual({ x0: 0, y0: 240, x1: 40, y1: 256 });
  });
  it('converts client pointer to canvas pixels under any scale', () => {
    const box = { left: 100, top: 50, width: 110, height: 110 };
    expect(pointerToMini(155, 105, box, 220)).toEqual({ x: 110, y: 110 });
  });
  it('milli-tiles', () => {
    expect(tilesToMilli(12.3456)).toBe(12346);
  });
});
