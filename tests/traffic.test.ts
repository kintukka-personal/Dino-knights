// Big armies in one-tile gaps. Before the fix the slowest units never got through.
import { describe, expect, it } from 'vitest';
import { MT, TICK_RATE } from '../src/sim/core';
import { CLIFF, GRASS } from '../src/sim/map';
import { applyCommand, createWorld, spawn, step, type Entity, type World } from '../src/sim/world';

const MIX = ['flanker', 'royal_guard', 'tyrant_rider', 'crossbow_rider', 'powderback', 'breacher'] as const;

/** Open grass cut in two by a wall five tiles thick, with one gap a single tile wide. */
function pass(): World {
  const w = createWorld({ seed: 3, realms: ['crown', 'horde'], neutralRealm: null, fog: false, roster: 2 });
  w.entities.clear();
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) w.map.terrain[y * 64 + x] = x >= 32 && x < 37 && y !== 32 ? CLIFF : GRASS;
  spawn(w, 0, 'siege_corps', 4, 60);
  spawn(w, 1, 'siege_corps', 60, 4);
  return w;
}
const army = (w: World, n: number, x: number): Entity[] => Array.from({ length: n }, (_, i) => spawn(w, 0, MIX[i % 6] as string, x + (i % 6) * 1.5, 26 + Math.floor(i / 6) * 2));
const send = (w: World, es: Entity[], x: number): unknown => applyCommand(w, { type: 'move', player: 0, ids: es.map((e) => e.id), x: x * MT, y: 32 * MT });
const run = (w: World, seconds: number): void => {
  for (let i = 0; i < seconds * TICK_RATE; i++) step(w, []);
};
const east = (e: Entity): boolean => e.x > 37 * MT;
const west = (e: Entity): boolean => e.x < 32 * MT;

describe('narrow gaps', () => {
  it('lets thirty units through in half a minute', () => {
    const w = pass();
    const es = army(w, 30, 14);
    send(w, es, 48);
    run(w, 30);
    expect(es.filter(east)).toHaveLength(30);
  });

  it('lets two groups swap sides', () => {
    const w = pass();
    const a = army(w, 12, 14);
    const b = army(w, 12, 43);
    send(w, a, 48);
    send(w, b, 16);
    run(w, 30);
    expect(a.filter(east)).toHaveLength(12);
    expect(b.filter(west)).toHaveLength(12);
  });

  it('is not stopped by a unit of the same side standing in the gap', () => {
    const w = pass();
    const es = army(w, 12, 14);
    spawn(w, 0, 'breacher', 33, 32);
    send(w, es, 48);
    run(w, 30);
    expect(es.filter(east)).toHaveLength(12);
  });

  it('still lets an enemy hold the gap', () => {
    const w = pass();
    const es = army(w, 6, 14);
    const block = spawn(w, 1, 'royal_guard', 34, 32);
    block.maxHp = block.hp = 1e6;
    send(w, es, 48);
    run(w, 10);
    expect(es.every((e) => Math.hypot(e.x - block.x, e.y - block.y) > 0.5 * MT)).toBe(true);
  });

  it('never leaves a unit inside a cliff', () => {
    const w = pass();
    const es = army(w, 30, 14);
    send(w, es, 48);
    for (let i = 0; i < 25 * TICK_RATE; i++) {
      step(w, []);
      for (const e of es) expect(w.map.terrain[Math.floor(e.y / MT) * 64 + Math.floor(e.x / MT)]).toBe(GRASS);
    }
  });

  it('spreads out again on the other side', () => {
    const w = pass();
    const es = army(w, 12, 14);
    send(w, es, 48);
    run(w, 40);
    for (const a of es) for (const b of es) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.6 * MT);
  });
});
