// Queued orders, holding position, each realm's champion powers, and saving a battle.
import { describe, expect, it } from 'vitest';
import { parseSave, snapshot } from '../src/app/savegame';
import { autoPower } from '../src/autocast';
import { MIRE, SHIELD, powersOf, type PowerId, type PowerSlot } from '../src/data/champions';
import type { Realm } from '../src/data/defs';
import { missionById } from '../src/campaign/missions';
import { Game } from '../src/game';
import { createAi } from '../src/sim/ai';
import { spawnChampion } from '../src/sim/champion';
import { computeDamage, damageEntity } from '../src/sim/combat';
import { MT, TICK_RATE } from '../src/sim/core';
import { GRASS, WATER } from '../src/sim/map';
import { speedOf } from '../src/sim/movement';
import { PLAN_LIMIT } from '../src/sim/plans';
import { applyCommand, createWorld, hashWorld, isEntityVisibleTo, spawn, step, type Command, type Entity, type World } from '../src/sim/world';

function field(realm: Realm = 'crown'): World {
  const w = createWorld({ seed: 7, realms: [realm, 'horde'], neutralRealm: null, fog: false });
  for (let y = 6; y < 58; y++) for (let x = 6; x < 58; x++) w.map.terrain[y * 64 + x] = GRASS;
  spawn(w, 0, 'siege_corps', 8, 55);
  spawn(w, 1, 'siege_corps', 55, 8);
  return w;
}
const run = (w: World, ticks: number, each?: () => void): void => {
  for (let i = 0; i < ticks; i++) {
    step(w, []);
    each?.();
  }
};
const at = (e: Entity): [number, number] => [e.x / MT, e.y / MT];
const near = (e: Entity, x: number, y: number, r = 1): boolean => Math.hypot(e.x / MT - x, e.y / MT - y) <= r;
const give = (w: World, ...cmds: Command[]): void => {
  for (const c of cmds) expect(applyCommand(w, c), JSON.stringify(c)).toEqual({ ok: true });
};

describe('queued orders', () => {
  it('visits every stop in turn, then stands still', () => {
    const w = field();
    const e = spawn(w, 0, 'flanker', 12, 12);
    give(w, { type: 'move', player: 0, ids: [e.id], x: 20 * MT, y: 12 * MT });
    give(w, { type: 'attackMove', player: 0, ids: [e.id], x: 20 * MT, y: 20 * MT, queue: true }, { type: 'move', player: 0, ids: [e.id], x: 12 * MT, y: 20 * MT, queue: true });
    const seen: string[] = [];
    run(w, 30 * TICK_RATE, () => {
      for (const [n, x, y] of [['a', 20, 12], ['b', 20, 20], ['c', 12, 20]] as const) if (near(e, x, y) && seen.at(-1) !== n) seen.push(n);
    });
    expect(seen).toEqual(['a', 'b', 'c']);
    expect(e.order.type).toBe('none');
    expect(e.plan).toEqual([]);
  });

  it('is replaced by an ordinary order, and cleared by Stop', () => {
    const w = field();
    const e = spawn(w, 0, 'flanker', 12, 12);
    const go = (x: number, queue?: true): Command => ({ type: 'move', player: 0, ids: [e.id], x: x * MT, y: 12 * MT, queue });
    give(w, go(20), go(30, true));
    expect(e.plan.length).toBe(1);
    give(w, go(16));
    expect(e.plan.length).toBe(0);
    give(w, go(30, true), { type: 'stop', player: 0, ids: [e.id] });
    run(w, 40);
    expect(at(e)[0]).toBeLessThan(13);
  });

  it('fights through an attack-move leg before it takes the next one', () => {
    const w = field();
    const e = spawn(w, 0, 'tyrant_rider', 12, 12);
    const foe = spawn(w, 1, 'flanker', 18, 12);
    foe.hp = 30;
    give(w, { type: 'attackMove', player: 0, ids: [e.id], x: 26 * MT, y: 12 * MT, queue: true }, { type: 'move', player: 0, ids: [e.id], x: 26 * MT, y: 24 * MT, queue: true });
    let corner = false;
    run(w, 30 * TICK_RATE, () => (corner ||= near(e, 26, 12, 3)));
    expect(w.entities.has(foe.id)).toBe(false);
    expect(corner).toBe(true);
    expect(near(e, 26, 24)).toBe(true);
  });

  it('moves on from a place it can not reach', () => {
    const w = field();
    for (let y = 20; y < 34; y++) for (let x = 20; x < 34; x++) w.map.terrain[y * 64 + x] = WATER;
    const e = spawn(w, 0, 'royal_guard', 14, 27);
    give(w, { type: 'attackMove', player: 0, ids: [e.id], x: 27 * MT, y: 27 * MT, queue: true }, { type: 'move', player: 0, ids: [e.id], x: 12 * MT, y: 14 * MT, queue: true });
    run(w, 40 * TICK_RATE);
    expect(near(e, 12, 14)).toBe(true);
  });

  it('skips a target that is gone', () => {
    const w = field();
    const e = spawn(w, 0, 'flanker', 12, 12);
    const foe = spawn(w, 1, 'flanker', 40, 40);
    give(w, { type: 'move', player: 0, ids: [e.id], x: 16 * MT, y: 12 * MT }, { type: 'attack', player: 0, ids: [e.id], target: foe.id, queue: true }, { type: 'move', player: 0, ids: [e.id], x: 16 * MT, y: 18 * MT, queue: true });
    w.entities.delete(foe.id);
    run(w, 10 * TICK_RATE);
    expect(near(e, 16, 18)).toBe(true);
  });

  it('packs up, walks and occupies, and says so when the spot is bad', () => {
    const w = field();
    const c = spawn(w, 0, 'siege_corps', 30, 30);
    give(w, { type: 'plant', player: 0, id: c.id });
    run(w, 61);
    expect(c.state).toBe('planted');
    give(w, { type: 'unplant', player: 0, id: c.id }, { type: 'move', player: 0, ids: [c.id], x: 36 * MT, y: 30 * MT, queue: true }, { type: 'plant', player: 0, id: c.id, queue: true });
    expect(applyCommand(w, { type: 'move', player: 0, ids: [c.id], x: 9 * MT, y: 9 * MT, queue: true }).reason).toMatch(/occupy land next/);
    run(w, 25 * TICK_RATE);
    expect(c.state).toBe('planted');
    expect(near(c, 36, 30)).toBe(true);

    const bad = spawn(w, 0, 'siege_corps', 44, 44);
    w.map.terrain[45 * 64 + 48] = WATER;
    give(w, { type: 'move', player: 0, ids: [bad.id], x: 47.5 * MT, y: 44.5 * MT }, { type: 'plant', player: 0, id: bad.id, queue: true });
    const said: string[] = [];
    run(w, 15 * TICK_RATE, () => w.events.forEach((ev) => ev.type === 'planFailed' && said.push(ev.reason)));
    expect(said).toEqual([expect.stringMatching(/open grass/)]);
    expect(bad.state).toBe('idle');
  });

  it('has a limit', () => {
    const w = field();
    const e = spawn(w, 0, 'flanker', 12, 12);
    const more: Command = { type: 'move', player: 0, ids: [e.id], x: 20 * MT, y: 20 * MT, queue: true };
    for (let i = 0; i < PLAN_LIMIT; i++) give(w, more);
    expect(applyCommand(w, more).reason).toMatch(/up to 12 orders/);
  });
});

describe('holding position', () => {
  it('attacks what comes close and never gives chase', () => {
    const scene = (hold: boolean): { w: World; g: Entity; foe: Entity } => {
      const w = field();
      const g = spawn(w, 0, 'royal_guard', 20, 20);
      const foe = spawn(w, 1, 'powderback', 24, 20);
      foe.cooldown = 9999;
      if (hold) give(w, { type: 'hold', player: 0, ids: [g.id] });
      run(w, 3 * TICK_RATE);
      return { w, g, foe };
    };
    expect(at(scene(false).g)[0]).toBeGreaterThan(21.5);
    const { w, g, foe } = scene(true);
    expect(at(g)).toEqual([20.5, 20.5]);
    expect(foe.hp).toBe(foe.maxHp);
    foe.x = foe.px = g.x + Math.round(1.6 * MT);
    run(w, 2 * TICK_RATE);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(g.order.type).toBe('hold');
  });

  const moved = (es: Entity[], w: World, over: Partial<Command>): void => {
    give(w, { type: 'hold', player: 0, ids: es.map((e) => e.id) });
    give(w, { type: 'attackMove', player: 0, ids: es.map((e) => e.id), x: 30 * MT, y: 20 * MT, ...over } as Command);
  };

  it('holds again after a move, alone or in a group, until told to stop', () => {
    const w = field();
    const es = [0, 1, 2, 3, 4, 5].map((i) => spawn(w, 0, 'royal_guard', 20 + (i % 3) * 1.5, 20 + Math.floor(i / 3) * 2));
    moved(es, w, { keepHold: true });
    expect(es[0]!.order.type).toBe('attackMove');
    // A second order on the way must not make it forget.
    give(w, { type: 'move', player: 0, ids: es.map((e) => e.id), x: 28 * MT, y: 24 * MT, keepHold: true });
    run(w, 10 * TICK_RATE);
    expect(es.map((e) => e.order.type)).toEqual(es.map(() => 'hold'));
    expect(at(es[0]!)[0]).toBeGreaterThan(25);
    give(w, { type: 'attackMove', player: 0, ids: es.map((e) => e.id), x: 20 * MT, y: 20 * MT, keepHold: true });
    run(w, 10 * TICK_RATE);
    expect(es.map((e) => e.order.type)).toEqual(es.map(() => 'hold'));
    give(w, { type: 'stop', player: 0, ids: es.map((e) => e.id) });
    give(w, { type: 'move', player: 0, ids: es.map((e) => e.id), x: 26 * MT, y: 20 * MT, keepHold: true });
    run(w, 10 * TICK_RATE);
    expect(es.map((e) => e.order.type)).toEqual(es.map(() => 'none'));
  });

  it('holds again after queued moves and after an attack', () => {
    const w = field();
    const g = spawn(w, 0, 'royal_guard', 20, 20);
    moved([g], w, { queue: true, keepHold: true });
    give(w, { type: 'move', player: 0, ids: [g.id], x: 30 * MT, y: 24 * MT, queue: true, keepHold: true });
    run(w, 12 * TICK_RATE);
    expect([g.order.type, ...at(g).map(Math.round)]).toEqual(['hold', 30, 24]);
    const foe = spawn(w, 1, 'powderback', 33, 24);
    foe.hp = 1;
    foe.cooldown = 9999;
    give(w, { type: 'attack', player: 0, ids: [g.id], target: foe.id, keepHold: true });
    run(w, 6 * TICK_RATE);
    expect(w.entities.has(foe.id)).toBe(false);
    expect(g.order.type).toBe('hold');
  });

  it('plays battles saved before this as they were: a move ends the hold', () => {
    const w = field();
    const g = spawn(w, 0, 'royal_guard', 20, 20);
    moved([g], w, {});
    run(w, 10 * TICK_RATE);
    expect([g.order.type, g.post]).toEqual(['none', false]);
  });
});

describe('champion powers by realm', () => {
  const scene = (realm: Realm): { w: World; hero: Entity; friend: Entity; foe: Entity; cast: (p: PowerId) => void } => {
    const w = field(realm);
    const hero = spawnChampion(w, 0, 30 * MT, 30 * MT, 3);
    const friend = spawn(w, 0, 'royal_guard', 27, 30);
    const foe = spawn(w, 1, 'royal_guard', 32, 30);
    return { w, hero, friend, foe, cast: (power) => give(w, { type: 'power', player: 0, power }) };
  };

  it('gives each champion three of their own, on Q, W and E', () => {
    const ids = (['crown', 'horde', 'marsh'] as Realm[]).map((r) => powersOf(r).map((p) => p.id));
    expect(new Set(ids.flat()).size).toBe(9);
    for (const r of ['crown', 'horde', 'marsh'] as Realm[]) expect(powersOf(r).map((p) => p.hotkey + p.level)).toEqual(['Q1', 'W2', 'E3']);
    expect(applyCommand(scene('marsh').w, { type: 'power', player: 0, power: 'stomp' }).reason).toMatch(/doesn't have that power/);
  });

  it('Shield wall blocks 40% of the damage, and then wears off', () => {
    const { w, friend, cast } = scene('crown');
    cast('shieldwall');
    damageEntity(w, friend, 100, 0, 1);
    expect(friend.maxHp - friend.hp).toBe(60);
    w.tick += SHIELD.seconds * TICK_RATE;
    damageEntity(w, friend, 100, 0, 1);
    expect(friend.maxHp - friend.hp).toBe(160);
  });

  it('Battle cry speeds up the army; Rampage heals and strengthens only the champion', () => {
    const a = scene('horde');
    const slow = speedOf(a.w, a.friend);
    a.cast('battlecry');
    expect(speedOf(a.w, a.friend)).toBeCloseTo(slow * 1.3, -1);
    const b = scene('horde');
    b.hero.hp = 100;
    const hit = computeDamage(b.w, b.hero, b.foe, 100, 'crush');
    b.cast('rampage');
    expect(b.hero.hp).toBe(100 + Math.round(b.hero.maxHp * 0.25));
    expect(computeDamage(b.w, b.hero, b.foe, 100, 'crush') / hit).toBeCloseTo(1.3, 1);
    expect(speedOf(b.w, b.friend)).toBe(slow);
  });

  it('attacks come 40% faster under Battle cry', () => {
    const blows = (cry: boolean): number => {
      const { w, friend, foe, cast } = scene('horde');
      foe.x = foe.px = friend.x - Math.round(1.6 * MT);
      foe.hp = foe.maxHp = 1e6;
      if (cry) cast('battlecry');
      let n = 0;
      run(w, 7 * TICK_RATE, () => (n += w.events.filter((ev) => ev.type === 'attack' && ev.attacker === friend.id).length));
      return n;
    };
    expect(blows(true) / blows(false)).toBeGreaterThan(1.2);
  });

  it('Mire hurts and halves speed; Healing rain heals', () => {
    const { w, friend, foe, cast } = scene('marsh');
    const before = speedOf(w, foe);
    cast('mire');
    expect(foe.maxHp - foe.hp).toBe(MIRE.damage + 2 * MIRE.perLevel);
    expect(speedOf(w, foe)).toBeCloseTo(before / 2, -1);
    friend.hp = 10;
    cast('rain');
    expect(friend.hp).toBe(10 + Math.round(friend.maxHp * 0.4));
  });

  it('Mist hides the army from afar, even in a fight', () => {
    const { w, friend, foe, cast } = scene('marsh');
    foe.x = foe.px = 40 * MT;
    expect(isEntityVisibleTo(w, friend, 1)).toBe(true);
    cast('mist');
    friend.lastCombatTick = w.tick;
    step(w, []);
    expect(isEntityVisibleTo(w, friend, 1)).toBe(false);
    foe.x = foe.px = friend.x + 2 * MT;
    expect(isEntityVisibleTo(w, friend, 1)).toBe(true);
    foe.x = foe.px = 40 * MT;
    run(w, 9 * TICK_RATE);
    expect(isEntityVisibleTo(w, friend, 1)).toBe(true);
  });

  it('casts every one of them automatically when it is worth it', () => {
    for (const realm of ['crown', 'horde', 'marsh'] as Realm[]) {
      powersOf(realm).forEach((p, slot) => {
        const { w, hero, friend } = scene(realm);
        for (let i = 0; i < 3; i++) {
          spawn(w, 1, 'royal_guard', 31, 28 + i);
          const f = spawn(w, 0, 'royal_guard', 28, 28 + i);
          f.hp = 50;
          f.lastCombatTick = w.tick;
        }
        friend.lastCombatTick = hero.lastCombatTick = w.tick;
        expect(autoPower(w, 0, new Set([slot as PowerSlot])), p.id).toBe(p.id);
        hero.lastCombatTick = -1000;
        expect(autoPower(w, 0, new Set([slot as PowerSlot])), p.id).toBeNull();
      });
    }
  });
});

describe('saving a battle', () => {
  const play = (g: Game, ticks: number): void => {
    for (const end = g.world.tick + ticks; g.world.tick < end && !g.world.over; ) g.update(50);
  };
  const army = (g: Game): number[] => [...g.world.entities.values()].filter((e) => e.owner === 0 && e.defId !== 'siege_corps').map((e) => e.id);
  const open = (g: Game): void => {
    g.issue({ type: 'plant', player: 0, id: g.carriers()[0]!.id });
    const c = g.world.map.camps[0]!;
    g.issue({ type: 'attackMove', player: 0, ids: army(g), x: c.x * MT, y: c.y * MT });
    g.issue({ type: 'move', player: 0, ids: army(g), x: 20 * MT, y: 20 * MT, queue: true });
  };
  const reload = (g: Game, mission = g.mission): Game => {
    const s = parseSave(JSON.stringify(snapshot(g)))!;
    const back = new Game({ config: s.config, mission, aiFactory: createAi, resume: s });
    back.update(5000);
    expect(back.world.tick).toBe(0); // time stands still until it is rebuilt
    while (back.restore(5) < 1);
    expect(hashWorld(back.world)).toBe(s.hash);
    return back;
  };

  it('comes back exactly, and plays on exactly as it would have, computer opponent included', () => {
    const a = new Game({ config: { seed: 31, playerRealm: 'marsh', enemyRealm: 'crown', difficulty: 'tyrant' }, aiFactory: createAi });
    a.autoPowers.add(0);
    open(a);
    play(a, 3000);
    a.autoPowers.clear();
    const b = reload(a);
    for (const g of [a, b]) {
      g.issue({ type: 'attackMove', player: 0, ids: army(g), x: 30 * MT, y: 30 * MT });
      play(g, 2000);
    }
    expect(b.world.tick).toBe(a.world.tick);
    expect(hashWorld(b.world)).toBe(hashWorld(a.world));
    // The log is whole again, so the replay at the end covers the entire battle.
    expect(b.log).toEqual(a.log);
    expect(hashWorld(reload(b).world)).toBe(hashWorld(a.world));
  }, 60000);

  it('works for waves and for a scripted mission, without repeating what was said', () => {
    const waves = new Game({ config: { mode: 'survival', seed: 5, mapSize: 'small', neutrals: false, fog: false } });
    open(waves);
    play(waves, 2400);
    expect(reload(waves).world.siege?.wave).toBe(waves.world.siege?.wave);

    const mission = missionById('night-of-horns') ?? missionById('hold-the-line')!;
    const m = new Game({ mission, aiFactory: createAi });
    m.issue({ type: 'plant', player: 0, id: m.carriers()[0]!.id });
    play(m, 2400);
    const back = reload(m);
    expect(back.said).toEqual([]);
    expect(back.objectives).toEqual(m.objectives);
  }, 60000);

  it('refuses damaged, foreign and outdated text', () => {
    const good = JSON.stringify(snapshot(new Game({ config: { seed: 3 } })));
    expect(parseSave(good)).not.toBeNull();
    for (const bad of [null, '', '{', '[]', '{"v":1}', good.replace('"v":1', '"v":0'), good.replace('"log":[]', '"log":[{"tick":"x"}]'), good.replace('"mode":"skirmish"', '"mode":"mission","missionId":"gone"')]) expect(parseSave(bad)).toBeNull();
  });
});
