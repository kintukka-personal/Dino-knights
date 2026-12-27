import { describe, expect, it } from 'vitest';
import type { Mission } from '../src/campaign/types';
import { Game } from '../src/game';
import { toMT } from '../src/sim/core';
import { hashWorld } from '../src/sim/world';

const TICK = 50;
const advance = (g: Game, ticks: number): void => {
  for (let i = 0; i < ticks; i++) g.update(TICK);
};

describe('Game', () => {
  it('replays a recorded game to the identical final state', () => {
    const a = new Game({ config: { seed: 4242, neutrals: true, fog: true } });
    const carrier = a.carriers()[0]!;
    const army = [...a.world.entities.values()].filter((e) => e.owner === 0 && e !== carrier).map((e) => e.id);
    advance(a, 3);
    a.issue({ type: 'plant', player: 0, id: carrier.id });
    advance(a, 80);
    a.issue({ type: 'train', player: 0, baseId: carrier.id, defId: 'flanker' });
    a.issue({ type: 'move', player: 0, ids: army, x: toMT(30), y: toMT(30) });
    advance(a, 400);
    a.issue({ type: 'attackMove', player: 0, ids: army, x: toMT(50), y: toMT(12) });
    advance(a, 300);
    expect(a.log.length).toBeGreaterThanOrEqual(4);

    const r = new Game({ config: a.exportReplay().config, replay: a.exportReplay().log });
    advance(r, a.world.tick);
    expect(r.world.tick).toBe(a.world.tick);
    expect(hashWorld(r.world)).toBe(hashWorld(a.world));
  });

  it('ignores human input during a replay', () => {
    const r = new Game({ config: { seed: 1 }, replay: [] });
    r.issue({ type: 'plant', player: 0, id: r.carriers()[0]!.id });
    advance(r, 5);
    expect(r.log.length).toBe(0);
    expect(r.carriers()[0]!.state).toBe('idle');
  });

  it('pauses, scales with speed and caps catch-up after a stall', () => {
    const g = new Game({ config: { seed: 9 } });
    g.paused = true;
    advance(g, 10);
    expect(g.world.tick).toBe(0);
    g.paused = false;
    g.speed = 2;
    advance(g, 10);
    expect(g.world.tick).toBe(20);
    g.update(60_000); // a tab that slept for a minute must not run a minute of sim
    expect(g.world.tick).toBeLessThan(20 + 40);
  });

  it('control groups survive deaths and recall the live members', () => {
    const g = new Game({ config: { seed: 3 } });
    const ids = [...g.world.entities.values()].filter((e) => e.owner === 0).map((e) => e.id).slice(0, 3);
    ids.forEach((id) => g.selected.add(id));
    g.setGroup(1);
    g.world.entities.delete(ids[0]!);
    const got = g.recallGroup(1);
    expect(got.map((e) => e.id).sort()).toEqual(ids.slice(1).sort());
  });

  it('evaluates mission objectives, hints and wins when the required ones are done', () => {
    const mission: Mission = {
      id: 't', title: 'T', realm: 'crown', enemyRealm: 'horde', blurb: '', config: { fog: false, neutrals: false },
      art: 'mission1', par: 5, intro: [], outro: '', enemyAi: false,
      hints: [{ atTick: 20, text: 'Plant the base.' }],
      objectives: [
        { id: 'plant', text: 'Plant', check: (w) => [...w.entities.values()].some((e) => e.owner === 0 && e.state === 'planted') },
        { id: 'opt', text: 'Extra', optional: true, check: () => false },
      ],
      setup: () => {},
    };
    const g = new Game({ mission });
    expect(g.config.mode).toBe('mission');
    advance(g, 25);
    expect(g.hint).toBe('Plant the base.');
    expect(g.objectives[0]!.done).toBe(false);
    g.issue({ type: 'plant', player: 0, id: g.carriers()[0]!.id });
    advance(g, 100);
    expect(g.objectives[0]!.done).toBe(true);
    expect(g.summary?.outcome).toBe('victory');
    expect(g.summary?.reason).toBe('objective');
    expect(g.world.over).toBe(true);
  });

  it('fails a mission when failure() returns a reason', () => {
    const mission: Mission = {
      id: 'f', title: 'F', realm: 'crown', enemyRealm: 'horde', blurb: '', config: { neutrals: false }, art: 'mission1', par: 5, intro: [], outro: '', enemyAi: false,
      hints: [], objectives: [{ id: 'x', text: 'x', check: () => false }], setup: () => {},
      failure: (w) => (w.tick > 30 ? 'Your carrier was lost.' : null),
    };
    const g = new Game({ mission });
    advance(g, 60);
    expect(g.summary?.outcome).toBe('defeat');
  });

  it('delivers sim events to listeners and tracks the last alert', () => {
    const g = new Game({ config: { seed: 5, neutrals: false } });
    const types = new Set<string>();
    g.onEvents((evs) => evs.forEach((e) => types.add(e.type)));
    const alerts: string[] = [];
    g.onAlert((a) => alerts.push(a.kind));
    g.issue({ type: 'plant', player: 0, id: g.carriers()[0]!.id });
    advance(g, 100);
    expect(types.has('plantStart')).toBe(true);
    expect(types.has('planted')).toBe(true);
    const foe = [...g.world.entities.values()].find((e) => e.owner === 1 && e.defId === 'ravager')!;
    const mine = g.carriers()[0]!;
    foe.x = mine.x + 2000;
    foe.y = mine.y;
    advance(g, 60);
    expect(alerts.length).toBeGreaterThan(0);
    expect(g.lastAlert).not.toBeNull();
  });
});
