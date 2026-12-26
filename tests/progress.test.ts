// Champions, veteran ranks, healing, decrees and siege waves.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameConfig } from '../src/app/config';
import { LEVEL_XP, powersOf } from '../src/data/champions';
import { DECREES, type DecreeId } from '../src/data/decrees';
import { UNITS } from '../src/data/defs';
import { championOf, spawnChampion } from '../src/sim/champion';
import { damageEntity, killEntity } from '../src/sim/combat';
import { MT, TICK_RATE } from '../src/sim/core';
import { setFootprint } from '../src/sim/entities';
import { speedOf } from '../src/sim/movement';
import { incomeOf } from '../src/sim/production';
import { createSkirmish } from '../src/sim/scenario';
import { isBossWave, startSiege, waveBudget } from '../src/sim/siege';
import { applyCommand, canTrain, carriersOf, createWorld, hashWorld, spawn, step, trainCost, type Command, type Entity, type World } from '../src/sim/world';

const cfg = (over: Partial<GameConfig> = {}): GameConfig => ({ ...DEFAULT_CONFIG, fog: false, neutrals: false, ...over });
const skirmish = (over: Partial<GameConfig> = {}): World => createSkirmish(cfg(over));
const hero = (w: World, owner = 0): Entity => championOf(w, owner) as Entity;
const run = (w: World, ticks: number, cmds: Command[] = []): void => {
  step(w, cmds);
  for (let i = 1; i < ticks; i++) step(w);
};
function plantNow(w: World, owner = 0, tier = 1): Entity {
  const b = carriersOf(w, owner)[0] as Entity;
  b.state = 'planted';
  b.tier = tier;
  setFootprint(w, b, true);
  return b;
}
/** Put an enemy unit right beside something of ours. */
const beside = (w: World, e: Entity, owner: number, defId: string, dx = 1.5): Entity => {
  const o = spawn(w, owner, defId, 0, 0);
  o.x = o.px = e.x + Math.round(dx * MT);
  o.y = o.py = e.y;
  return o;
};

describe('champion', () => {
  it('starts beside each base at level 1, costs no population and cannot be trained', () => {
    const w = skirmish();
    for (const owner of [0, 1]) {
      expect(hero(w, owner).defId).toBe('champion');
      expect(w.players[owner]?.champion).toMatchObject({ level: 1, xp: 0, respawn: 0 });
    }
    expect(UNITS.champion?.pop).toBe(0);
    const b = plantNow(w, 0, 4);
    expect(canTrain(w, b.id, 'champion').ok).toBe(false);
  });

  it('Stomp hurts enemies nearby, not friends, and then recharges', () => {
    const w = skirmish();
    const h = hero(w);
    const foe = beside(w, h, 1, 'royal_guard');
    const friend = beside(w, h, 0, 'royal_guard', -1.5);
    const far = beside(w, h, 1, 'royal_guard', 8);
    expect(applyCommand(w, { type: 'power', player: 0, power: 'stomp' }).ok).toBe(true);
    expect(foe.hp).toBe(foe.maxHp - 90);
    expect(friend.hp).toBe(friend.maxHp);
    expect(far.hp).toBe(far.maxHp);
    const again = applyCommand(w, { type: 'power', player: 0, power: 'stomp' });
    expect(again).toEqual({ ok: false, reason: 'Stomp is ready in 18 seconds.' });
  });

  it('locks the second and third power behind levels 2 and 3', () => {
    const w = skirmish();
    expect(applyCommand(w, { type: 'power', player: 0, power: 'banner' }).reason).toBe('Banner unlocks at champion level 2.');
    expect(applyCommand(w, { type: 'power', player: 0, power: 'shieldwall' }).reason).toBe('Shield wall unlocks at champion level 3.');
  });

  it('Banner heals and speeds up allies', () => {
    const w = skirmish();
    (w.players[0]!.champion!).level = 3;
    const h = hero(w);
    const friend = beside(w, h, 0, 'royal_guard', -2);
    friend.hp = 100;
    const before = speedOf(w, friend);
    applyCommand(w, { type: 'power', player: 0, power: 'banner' });
    expect(friend.hp).toBe(100 + Math.round(friend.maxHp * 0.25));
    expect(speedOf(w, friend)).toBeGreaterThan(before);
  });

  it('Roar stops enemies from moving or fighting', () => {
    const w = skirmish({ playerRealm: 'horde', enemyRealm: 'crown' });
    (w.players[0]!.champion!).level = 3;
    const h = hero(w);
    const foe = beside(w, h, 1, 'flanker', 3);
    applyCommand(w, { type: 'attackMove', player: 1, ids: [foe.id], x: h.x, y: h.y });
    applyCommand(w, { type: 'power', player: 0, power: 'roar' });
    applyCommand(w, { type: 'stop', player: 0, ids: [h.id] });
    const x = foe.x;
    run(w, 10);
    expect(foe.target).toBe(0);
    expect(Math.abs(foe.x - x)).toBeLessThan(MT); // separation may nudge it, its own legs do not
  });

  it('gains levels from kills nearby, and none from kills far away', () => {
    const w = skirmish();
    const h = hero(w);
    const hp = h.maxHp;
    killEntity(w, beside(w, h, 1, 'tyrant_rider', 20), 0);
    expect(w.players[0]?.champion?.xp).toBe(0);
    killEntity(w, beside(w, h, 1, 'tyrant_rider', 2), 0);
    killEntity(w, beside(w, h, 1, 'tyrant_rider', 2), 0);
    expect(w.players[0]?.champion?.xp).toBe(100);
    expect(w.players[0]?.champion?.level).toBe(2);
    expect(h.maxHp).toBeGreaterThan(hp);
    expect(LEVEL_XP.every((v, i) => i === 0 || v > (LEVEL_XP[i - 1] as number))).toBe(true);
  });

  it('returns to a planted base after falling, with its level', () => {
    const w = skirmish();
    plantNow(w);
    w.players[0]!.champion!.level = 2;
    killEntity(w, hero(w), 1);
    expect(championOf(w, 0)).toBeNull();
    expect(applyCommand(w, { type: 'power', player: 0, power: 'stomp' }).reason).toMatch(/returns in 35 seconds/);
    run(w, 35 * TICK_RATE + 2);
    expect(championOf(w, 0)).not.toBeNull();
    expect(w.players[0]?.champion?.level).toBe(2);
    expect(hero(w).maxHp).toBeGreaterThan(UNITS.champion!.hp);
  });

  it('waits for a planted base before returning', () => {
    const w = skirmish();
    killEntity(w, hero(w), 1);
    run(w, 40 * TICK_RATE);
    expect(championOf(w, 0)).toBeNull();
  });
});

describe('veterans and healing', () => {
  it('promotes a unit after its second kill, once, with 10% more health and damage', () => {
    const w = skirmish();
    const g = spawn(w, 0, 'royal_guard', 20, 20);
    const hp = g.maxHp;
    for (let i = 0; i < 2; i++) {
      const v = beside(w, g, 1, 'flanker');
      damageEntity(w, v, 9999, g.id, 0);
    }
    expect(g.kills).toBe(2);
    expect(g.rank).toBe(1);
    expect(g.maxHp).toBe(Math.round(hp * 1.1));
    expect(g.vet.damage).toBeCloseTo(0.1);
  });

  it('heals units resting at their own base, not in the field and not mid-fight', () => {
    const w = skirmish();
    const b = plantNow(w);
    const home = beside(w, b, 0, 'royal_guard', 4);
    const field = spawn(w, 0, 'royal_guard', 40, 40);
    const fighting = beside(w, b, 0, 'royal_guard', -4);
    for (const e of [home, field, fighting]) e.hp = 100;
    fighting.lastCombatTick = 100000;
    run(w, 5 * TICK_RATE);
    expect(home.hp).toBeGreaterThan(130);
    expect(field.hp).toBe(100);
    expect(fighting.hp).toBe(100);
  });
});

describe('decrees', () => {
  const offerNow = (w: World, d: DecreeId): void => {
    w.players[0]!.offer = [d, 'sharp', 'swift'];
  };
  it('offers three different decrees at each new tier, once', () => {
    const w = skirmish();
    const b = plantNow(w, 0, 2);
    run(w, 21);
    const offer = w.players[0]?.offer ?? [];
    expect(new Set(offer).size).toBe(3);
    expect(applyCommand(w, { type: 'decree', player: 0, id: (Object.keys(DECREES) as DecreeId[]).find((d) => !offer.includes(d)) as DecreeId }).ok).toBe(false);
    expect(applyCommand(w, { type: 'decree', player: 0, id: offer[0] as DecreeId }).ok).toBe(true);
    run(w, 40);
    expect(w.players[0]?.offer).toBeNull();
    b.tier = 3;
    run(w, 21);
    expect(w.players[0]?.offer).not.toContain(offer[0]);
  });

  it('each decree does what its text says', () => {
    const pick = (d: DecreeId, w = skirmish()): World => {
      offerNow(w, d);
      expect(applyCommand(w, { type: 'decree', player: 0, id: d }).ok).toBe(true);
      return w;
    };
    const base = skirmish();
    expect(trainCost(pick('thrift'), 0, 'royal_guard').feed).toBe(Math.round(trainCost(base, 0, 'royal_guard').feed * 0.85));
    expect(hero(pick('hides')).hp).toBe(Math.round(hero(base).hp * 1.2));
    expect((carriersOf(pick('walls'), 0)[0] as Entity).maxHp).toBe(Math.round((carriersOf(base, 0)[0] as Entity).maxHp * 1.3));
    expect(speedOf(pick('swift'), hero(base))).toBeGreaterThan(speedOf(base, hero(base)));
    expect(pick('windfall').players[0]?.feed).toBe((base.players[0]?.feed ?? 0) + 400);
    const l = skirmish();
    plantNow(l);
    const n = l.entities.size;
    expect(pick('levy', l).entities.size).toBe(n + 3);
    const h = skirmish();
    plantNow(h, 0, 3);
    const before = incomeOf(h, 0).feed;
    expect(incomeOf(pick('harvest', h), 0).feed).toBeGreaterThan(before);
    const c = pick('warcry');
    applyCommand(c, { type: 'power', player: 0, power: 'stomp' });
    expect(c.players[0]?.champion?.cooldowns[0]).toBe(Math.round(powersOf('crown')[0].cooldown * TICK_RATE * 0.7));
  });
});

describe('siege', () => {
  it('grows, and sends a champion every fifth wave', () => {
    expect(waveBudget(5, 1)).toBeGreaterThan(waveBudget(1, 1) * 2);
    expect([1, 4, 5, 10].map((n) => isBossWave(n))).toEqual([false, false, true, true]);
  });

  it('Last Stand: the enemy has no base, the game goes on, waves arrive and march on the player', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const w = skirmish({ mode: 'survival', seed, mapSize: 'small' });
      expect(carriersOf(w, 1).length).toBe(0);
      plantNow(w);
      run(w, 81 * TICK_RATE);
      expect(w.over, `seed ${seed}`).toBe(false);
      expect(w.siege?.wave).toBe(1);
      const foes = [...w.entities.values()].filter((e) => e.owner === 1);
      const wave1 = new Set(foes.map((e) => e.id));
      expect(foes.length).toBeGreaterThan(0);
      const b = carriersOf(w, 0)[0] as Entity;
      const d0 = Math.min(...foes.map((e) => Math.hypot(e.x - b.x, e.y - b.y)));
      expect(d0).toBeGreaterThan(12 * MT);
      run(w, 25 * TICK_RATE);
      const left = [...w.entities.values()].filter((e) => wave1.has(e.id)); // the ones still standing
      const d1 = left.length ? Math.min(...left.map((e) => Math.hypot(e.x - b.x, e.y - b.y))) : 0;
      expect(d1, `seed ${seed}`).toBeLessThan(d0);
    }
  });

  it('a siege with a last wave is won by beating it, and lost with the last base', () => {
    const w = skirmish({ mode: 'survival', mapSize: 'small' });
    startSiege(w, 1, 2, 0.1, 1);
    for (let i = 0; i < 40 * TICK_RATE && !w.over; i++) {
      step(w);
      for (const e of [...w.entities.values()]) if (e.owner === 1) killEntity(w, e, 0);
    }
    expect(w.over).toBe(true);
    expect(w.winner).toBe(0);
    const l = skirmish({ mode: 'survival' });
    killEntity(l, carriersOf(l, 0)[0] as Entity, 1);
    step(l);
    expect(l.over).toBe(true);
    expect(l.winner).toBe(1);
  });

  it('is deterministic with waves, powers and decrees in play', () => {
    const play = (): number => {
      const w = skirmish({ mode: 'survival', seed: 77 });
      const b = plantNow(w, 0, 3);
      for (let i = 0; i < 200 * TICK_RATE; i++) {
        const cmds: Command[] = [];
        if (i % 40 === 0) cmds.push({ type: 'power', player: 0, power: 'stomp' }, { type: 'train', player: 0, baseId: b.id, defId: 'flanker' });
        const o = w.players[0]?.offer;
        if (o) cmds.push({ type: 'decree', player: 0, id: o[1] as DecreeId });
        step(w, cmds);
      }
      return hashWorld(w);
    };
    expect(play()).toBe(play());
  });
});

it('a bare world has no champions and no siege', () => {
  const w = createWorld({ seed: 1, realms: ['crown', 'horde'] });
  expect(w.siege).toBeNull();
  expect(w.players.every((p) => p.champion === null)).toBe(true);
  const e = spawnChampion(w, 0, 20 * MT, 20 * MT, 3);
  expect(championOf(w, 0)).toBe(e);
  expect(e.rank).toBe(2);
});
