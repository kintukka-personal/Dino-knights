// Marching at one speed, and champion powers that cast themselves.
import { describe, expect, it } from 'vitest';
import { autoPower } from '../src/autocast';
import type { PowerSlot } from '../src/data/champions';
import { UNITS, type Realm } from '../src/data/defs';
import { Game } from '../src/game';
import { groupPace } from '../src/orders';
import { championOf, setChampionLevel } from '../src/sim/champion';
import { siteBlocked } from '../src/sim/commands';
import { MT, TICK_RATE } from '../src/sim/core';
import { GRASS, WATER } from '../src/sim/map';
import { speedOf } from '../src/sim/movement';
import { applyCommand, createWorld, hashWorld, spawn, step, type Entity, type World } from '../src/sim/world';

function field(): World {
  const w = createWorld({ seed: 7, realms: ['crown', 'horde'], neutralRealm: null, fog: false });
  for (let y = 6; y < 58; y++) for (let x = 6; x < 58; x++) w.map.terrain[y * 64 + x] = GRASS;
  spawn(w, 0, 'siege_corps', 8, 55);
  spawn(w, 1, 'siege_corps', 55, 8);
  return w;
}
const run = (w: World, ticks: number): void => {
  for (let i = 0; i < ticks; i++) step(w, []);
};
/** How far apart the leader and the straggler are along the x axis, in tiles. */
const spread = (es: Entity[]): number => (Math.max(...es.map((e) => e.x)) - Math.min(...es.map((e) => e.x))) / MT;

describe('marching together', () => {
  const march = (pace?: number): { w: World; es: Entity[] } => {
    const w = field();
    const es = ['flanker', 'royal_guard', 'powderback'].map((d, i) => spawn(w, 0, d, 10, 20 + i * 3));
    expect(applyCommand(w, { type: 'attackMove', player: 0, ids: es.map((e) => e.id), x: 45 * MT, y: 23 * MT, pace }).ok).toBe(true);
    run(w, 7 * TICK_RATE);
    return { w, es };
  };

  it('keeps a mixed group in a line where it would otherwise string out', () => {
    expect(spread(march().es)).toBeGreaterThan(15);
    expect(spread(march(UNITS.powderback!.speed).es)).toBeLessThan(3);
  });

  it('only ever slows units down', () => {
    const { w, es } = march(99);
    for (const e of es) expect(speedOf(w, e)).toBe(Math.round((UNITS[e.defId]!.speed * MT) / TICK_RATE));
  });

  it('lets go in a fight, and when the next order does not ask for it', () => {
    const { w, es } = march(1.2);
    const f = es[0] as Entity;
    const full = Math.round((UNITS.flanker!.speed * MT) / TICK_RATE);
    expect(speedOf(w, f)).toBeLessThan(full);
    f.lastCombatTick = w.tick;
    expect(speedOf(w, f)).toBe(full);
    f.lastCombatTick = -1000;
    applyCommand(w, { type: 'move', player: 0, ids: [f.id], x: 20 * MT, y: 20 * MT });
    expect(speedOf(w, f)).toBe(full);
  });

  it('is off until the player asks, and then follows the slowest unit in the selection', () => {
    const g = new Game({ config: { seed: 7 } });
    const es = ['flanker', 'powderback'].map((d) => spawn(g.world, 0, d, 20, 20));
    expect(groupPace(g, es)).toEqual({});
    g.marchTogether = true;
    expect(groupPace(g, es)).toEqual({ pace: UNITS.powderback!.speed });
    expect(groupPace(g, es.slice(0, 1))).toEqual({});
  });
});

describe('automatic powers', () => {
  const all = new Set<PowerSlot>([0, 1, 2]);
  const scene = (foes: number, level = 1, playerRealm: Realm = 'crown'): { g: Game; hero: Entity } => {
    const g = new Game({ config: { seed: 7, fog: false, neutrals: false, playerRealm } });
    setChampionLevel(g.world, 0, level);
    const hero = championOf(g.world, 0) as Entity;
    for (let i = 0; i < foes; i++) {
      const e = spawn(g.world, 1, 'flanker', 0, 0);
      e.x = e.px = hero.x + Math.round((1 + i * 0.4) * MT);
      e.y = e.py = hero.y;
    }
    hero.lastCombatTick = g.world.tick;
    return { g, hero };
  };

  it('stomps a crowd, and holds back when it is off, alone or out of a fight', () => {
    const { g, hero } = scene(3);
    expect(autoPower(g.world, 0, new Set())).toBeNull();
    expect(autoPower(g.world, 0, all)).toBe('stomp');
    hero.lastCombatTick = -1000;
    expect(autoPower(g.world, 0, all)).toBeNull();
    expect(autoPower(scene(0).g.world, 0, all)).toBeNull();
  });

  it('spares Stomp on one weak enemy, and uses only the powers that are switched on and unlocked', () => {
    const one = scene(1).g.world;
    for (const e of one.entities.values()) if (UNITS[e.defId]?.cls === 'raider' && e.owner === 1) e.hp = 40;
    expect(autoPower(one, 0, new Set<PowerSlot>([0]))).toBeNull();
    expect(autoPower(scene(3, 1, 'horde').g.world, 0, new Set<PowerSlot>([2]))).toBeNull();
    expect(autoPower(scene(3, 3, 'horde').g.world, 0, new Set<PowerSlot>([2]))).toBe('roar');
  });

  it('raises the banner when the champion is in trouble', () => {
    const { g, hero } = scene(0, 2);
    expect(autoPower(g.world, 0, new Set<PowerSlot>([1]))).toBeNull();
    hero.hp = Math.round(hero.maxHp * 0.3);
    expect(autoPower(g.world, 0, new Set<PowerSlot>([1]))).toBe('banner');
  });

  it('goes into the log as an order, so a replay ends in the same place without the setting', () => {
    // Build the fight from orders alone, because a replay starts from the config.
    const play = (g: Game): void => {
      for (let i = 0; i < 1800 && !g.world.over; i++) g.update(50);
    };
    const a = new Game({ config: { seed: 7, fog: false } });
    a.autoPowers.add(0);
    a.marchTogether = true;
    const camp = a.world.map.camps[0]!;
    const army = [...a.world.entities.values()].filter((e) => e.owner === 0 && !UNITS[e.defId]?.isCarrier);
    a.issue({ type: 'attackMove', player: 0, ids: army.map((e) => e.id), x: camp.x * MT, y: camp.y * MT, ...groupPace(a, army) });
    play(a);
    expect(a.log.some((l) => l.cmd.type === 'power')).toBe(true);
    const r = a.exportReplay();
    const b = new Game({ config: r.config, replay: r.log });
    play(b);
    expect(b.world.tick).toBe(a.world.tick);
    expect(hashWorld(b.world)).toBe(hashWorld(a.world));
  });
});

describe('choosing a spot', () => {
  it('says why a Siege Corps can not settle, and gives the same answer as the order itself', () => {
    const w = field();
    const c = spawn(w, 0, 'siege_corps', 30, 30);
    expect(siteBlocked(w, c)).toBeNull();
    w.map.terrain[31 * 64 + 31] = WATER;
    expect(siteBlocked(w, c)).toMatch(/open grass/);
    expect(applyCommand(w, { type: 'plant', player: 0, id: c.id }).reason).toBe(siteBlocked(w, c));
  });
});
