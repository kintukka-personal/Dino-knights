// The second dozen relics and decrees: each one does what its text says, for its own side and nobody else.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameConfig } from '../src/app/config';
import { parseSave, snapshot } from '../src/app/savegame';
import { powersOf } from '../src/data/champions';
import { DECREES, DECREE_IDS, FIRST_DECREES, type DecreeId } from '../src/data/decrees';
import { UNITS } from '../src/data/defs';
import { FIRST_RELICS, MAX_RELICS, RELIC_IDS, type RelicId } from '../src/data/relics';
import { Game } from '../src/game';
import { championOf } from '../src/sim/champion';
import { computeDamage, damageEntity, killEntity } from '../src/sim/combat';
import { MT, TICK_RATE } from '../src/sim/core';
import { setFootprint } from '../src/sim/entities';
import { incomeOf, popCapOf, upgradeCost, upgradeTicks } from '../src/sim/production';
import { giveRelic } from '../src/sim/relics';
import { createSkirmish } from '../src/sim/scenario';
import { applyCommand, carriersOf, hashWorld, spawn, step, type Entity, type World } from '../src/sim/world';

const cfg = (over: Partial<GameConfig> = {}): GameConfig => ({ ...DEFAULT_CONFIG, fog: false, neutrals: false, ...over });
const world = (relic?: RelicId, decree?: DecreeId): World => {
  const w = createSkirmish(cfg());
  if (relic) expect(giveRelic(w, 0, relic)).toBe(true);
  if (decree) {
    w.players[0]!.offer = [decree];
    expect(applyCommand(w, { type: 'decree', player: 0, id: decree }).ok).toBe(true);
  }
  return w;
};
const hero = (w: World, owner = 0): Entity => championOf(w, owner) as Entity;
const settle = (w: World, tier = 1): Entity => {
  const b = carriersOf(w, 0)[0] as Entity;
  b.state = 'planted';
  b.tier = tier;
  setFootprint(w, b, true);
  return b;
};
const near = (w: World, e: Entity, owner: number, defId: string, dx = 1.5): Entity => {
  const o = spawn(w, owner, defId, 0, 0);
  o.x = o.px = e.x + Math.round(dx * MT);
  o.y = o.py = e.y;
  return o;
};
const run = (w: World, ticks: number): void => { for (let i = 0; i < ticks; i++) step(w); };
/** The champion and one tough enemy, alone. */
const duel = (relic?: RelicId, decree?: DecreeId, foe = 'breacher'): { w: World; h: Entity; t: Entity } => {
  const w = world(relic, decree);
  const h = hero(w);
  const t = near(w, h, 1, foe);
  for (const e of [...w.entities.values()]) if (e !== h && e !== t && !carriersOf(w, e.owner).includes(e)) w.entities.delete(e.id);
  return { w, h, t };
};
const hits = (w: World, by: Entity, ticks: number): number => {
  let n = 0;
  for (let i = 0; i < ticks; i++) { step(w); n += w.events.filter((e) => e.type === 'attack' && e.attacker === by.id).length; }
  return n;
};
const hit = (w: World, a: Entity, t: Entity): number => computeDamage(w, a, t, 1000, 'pierce');

describe('new relics', () => {
  it('Burning torch burns units, outside Last Stand too, and never bases', () => {
    const { w, t } = duel('torch');
    run(w, 5);
    expect(t.burnUntil).toBeGreaterThan(w.tick);
    hero(w).x += 20 * MT;
    const hp = t.hp;
    run(w, TICK_RATE);
    expect(t.hp).toBeLessThan(hp);
    const plain = duel();
    run(plain.w, 5);
    expect(plain.t.burnUntil).toBe(0);
  });
  it('Spiked collar hurts whoever hits the champion', () => {
    const [a, b] = [duel('collar'), duel()];
    for (const d of [a, b]) { d.h.cooldown = 9999; run(d.w, 60); }
    expect(b.t.hp).toBe(b.t.maxHp);
    expect(a.t.hp).toBeLessThan(a.t.maxHp);
  });
  it('Blood ruby heals the champion as they hit', () => {
    const [a, b] = [duel('ruby'), duel()];
    for (const d of [a, b]) { d.h.hp = 400; d.t.cooldown = 9999; run(d.w, 5); }
    expect(b.h.hp).toBe(400);
    expect(a.h.hp).toBeGreaterThan(400);
  });
  it('Iron ram doubles the champion\'s damage to bases only', () => {
    const [a, b] = [world('ram'), world()];
    for (const w of [a, b]) carriersOf(w, 1)[0]!.state = 'planted';
    expect(hit(a, hero(a), carriersOf(a, 1)[0]!)).toBe(2 * hit(b, hero(b), carriersOf(b, 1)[0]!));
    expect(hit(a, hero(a), hero(a, 1))).toBe(hit(b, hero(b), hero(b, 1)));
  });
  it('Death mask saves the champion once', () => {
    const w = world('mask');
    const h = hero(w);
    damageEntity(w, h, 99999, 0, 1);
    expect(h.hp).toBe(Math.round(h.maxHp / 2));
    expect(w.events.some((e) => e.type === 'championSaved')).toBe(true);
    damageEntity(w, h, 99999, 0, 1);
    expect(championOf(w, 0)).toBeNull();
  });
  it('Bone whistle and Lucky coin pay for every kill', () => {
    const w = world('whistle');
    giveRelic(w, 0, 'coin');
    applyCommand(w, { type: 'power', player: 0, power: 'stomp' });
    const c = w.players[0]!.champion!.cooldowns[0];
    const iron = w.players[0]!.iron;
    killEntity(w, near(w, hero(w), 1, 'flanker', 9), 0);
    expect(w.players[0]!.champion!.cooldowns[0]).toBe(c - TICK_RATE);
    expect(w.players[0]!.iron).toBe(iron + 15);
  });
  it('Battle flag and Weapon drills make units attack faster', () => {
    const plain = duel();
    const base = hits(plain.w, plain.h, 200);
    for (const d of [duel('flag'), duel(undefined, 'drill')]) expect(hits(d.w, d.h, 200)).toBeGreaterThan(base);
  });
  it('Old spyglass lets units that shoot reach 1 tile farther, near the champion', () => {
    const shoots = (relic: RelicId | undefined, away: number): boolean => {
      const { w, h, t } = duel(relic, undefined, 'royal_guard');
      const r = near(w, h, 0, 'marsh_ranger', away);
      t.x = t.px = r.x + Math.round((UNITS[r.defId]!.attack!.range + 1.7) * MT);
      t.y = t.py = r.y;
      r.order = { type: 'hold' };
      h.cooldown = 9999;
      step(w);
      return w.events.some((e) => e.type === 'attack' && e.attacker === r.id);
    };
    expect(shoots('spyglass', 2)).toBe(true);
    expect(shoots('spyglass', 9)).toBe(false);
    expect(shoots(undefined, 2)).toBe(false);
  });
  it('Book of songs heals units near the champion with every power', () => {
    const w = world('songbook');
    const [close, far] = [near(w, hero(w), 0, 'royal_guard'), near(w, hero(w), 0, 'royal_guard', 9)];
    close.hp = far.hp = 100;
    applyCommand(w, { type: 'power', player: 0, power: powersOf('crown')[0].id });
    expect(close.hp).toBe(100 + Math.round(close.maxHp * 0.1));
    expect(far.hp).toBe(100);
  });
  it('Raptor egg hatches a Flanker every 90 seconds, unless the population is full', () => {
    const count = (full: boolean): number => {
      const w = world('egg');
      const b = settle(w);
      if (full) for (let i = 0; i < 8; i++) near(w, b, 0, 'royal_guard', -4);
      const n = (): number => [...w.entities.values()].filter((e) => e.owner === 0 && e.defId === 'flanker').length;
      w.tick = 90 * TICK_RATE - 1;
      const before = n();
      run(w, 2);
      return n() - before;
    };
    expect(count(false)).toBe(1);
    expect(count(true)).toBe(0);
  });
  it('Mason\'s tools cut the price of an upgrade, and that is what is paid', () => {
    const w = world('tools');
    const b = settle(w);
    const p = w.players[0]!;
    p.feed = p.iron = 1000;
    expect(upgradeCost(w, 0, 1)).toEqual({ feed: 150, iron: 113 });
    expect(applyCommand(w, { type: 'upgrade', player: 0, id: b.id }).ok).toBe(true);
    expect([p.feed, p.iron]).toEqual([850, 887]);
    expect(upgradeCost(w, 1, 1)).toEqual({ feed: 200, iron: 150 });
  });
});

describe('new decrees', () => {
  it('raise damage exactly when they say', () => {
    const plain = world();
    const ratio = (d: DecreeId, set: (w: World) => [Entity, Entity]): number => {
      const [w, p] = [world(undefined, d), createSkirmish(cfg())];
      return hit(w, ...set(w)) / hit(p, ...set(p));
    };
    const guard = (w: World, foe: string): [Entity, Entity] => [near(w, hero(w), 0, 'flanker'), near(w, hero(w), 1, foe)];
    const wall = (w: World): [Entity, Entity] => { const b = carriersOf(w, 1)[0]!; b.state = 'planted'; return [hero(w), b]; };
    const hurt = (w: World): [Entity, Entity] => { const g = guard(w, 'flanker'); g[0].hp = 10; return g; };
    expect(ratio('pikes', (w) => guard(w, 'tyrant_rider'))).toBeCloseTo(1.25, 1);
    expect(ratio('pikes', (w) => guard(w, 'flanker'))).toBe(1);
    expect(ratio('engineers', wall)).toBeCloseTo(1.3, 1);
    expect(ratio('engineers', (w) => guard(w, 'flanker'))).toBe(1);
    expect(ratio('fury', hurt)).toBeCloseTo(1.3, 1);
    expect(ratio('fury', (w) => guard(w, 'flanker'))).toBe(1);
    expect(ratio('oath', (w) => [hero(w), hero(w, 1)])).toBeCloseTo(1.25, 1);
    expect(hero(world(undefined, 'oath')).maxHp).toBe(Math.round(hero(plain).maxHp * 1.25));
  });
  it('Victory feast heals the unit that made the kill', () => {
    const w = world(undefined, 'feast');
    const g = near(w, hero(w), 0, 'royal_guard');
    g.hp = 100;
    killEntity(w, near(w, g, 1, 'flanker'), 0, g.id);
    expect(g.hp).toBe(100 + Math.round(g.maxHp * 0.15));
  });
  it('Old soldiers start one rank higher', () => {
    const train = (d?: DecreeId): Entity => {
      const w = world(undefined, d);
      const b = settle(w);
      w.players[0]!.feed = w.players[0]!.iron = 5000;
      expect(applyCommand(w, { type: 'train', player: 0, baseId: b.id, defId: 'flanker' }).ok).toBe(true);
      const last = w.nextId;
      for (let i = 0; i < 400; i++) { step(w); const u = [...w.entities.values()].find((e) => e.id >= last && e.owner === 0); if (u) return u; }
      throw new Error('nothing was trained');
    };
    const [a, b] = [train('veterans'), train()];
    expect([a.rank, b.rank]).toEqual([1, 0]);
    expect(a.maxHp).toBe(Math.round(b.maxHp * 1.1));
    expect(a.vet.damage).toBeCloseTo(0.1);
  });
  it('help the economy and the walls', () => {
    const at = (d?: DecreeId): World => { const w = world(undefined, d); settle(w); return w; };
    const plain = at();
    expect(popCapOf(at('camps'), 0)).toBe(popCapOf(plain, 0) + 10);
    expect(upgradeTicks(at('builders'), 0, 1)).toBe(upgradeTicks(plain, 0, 1) / 2);
    expect(incomeOf(at('caravans'), 0)).toEqual({ feed: incomeOf(plain, 0).feed + 2, iron: incomeOf(plain, 0).iron + 2 });
    const paid = (w: World): number => { const f = w.players[0]!.feed; run(w, TICK_RATE + 1); return w.players[0]!.feed - f; };
    const [a, b] = [paid(at('caravans')), paid(at())];
    expect(a).toBeGreaterThan(b);
    const shoots = (w: World): boolean => { const b2 = carriersOf(w, 0)[0]!; const t = near(w, b2, 1, 'breacher', 6.2); t.order = { type: 'hold' }; step(w); return w.events.some((e) => e.type === 'attack' && e.attacker === b2.id); };
    expect(shoots(at('towers'))).toBe(true);
    expect(shoots(at())).toBe(false);
  });
  it('Call the riders brings two Tyrant Riders', () => {
    const w = world();
    settle(w);
    w.players[0]!.offer = ['riders'];
    applyCommand(w, { type: 'decree', player: 0, id: 'riders' });
    expect([...w.entities.values()].filter((e) => e.owner === 0 && e.defId === 'tyrant_rider')).toHaveLength(2);
  });
});

describe('the pool', () => {
  it('holds 24 of each, with the first twelve where old saves expect them', () => {
    expect([RELIC_IDS.length, DECREE_IDS.length, FIRST_RELICS, FIRST_DECREES]).toEqual([24, 24, 12, 12]);
    expect([RELIC_IDS[11], DECREE_IDS[11]]).toEqual(['plow', 'levy']);
    for (const id of DECREE_IDS) expect(DECREES[id].id).toBe(id);
  });
  it('a battle saved before the rest existed only offers the first twelve', () => {
    const save = JSON.parse(JSON.stringify(snapshot(new Game({ config: cfg() })))) as { config: GameConfig };
    delete save.config.pool;
    const old = parseSave(JSON.stringify(save))!;
    expect(old.config.pool).toBe(1);
    const seen = (pool: 1 | 2): Set<DecreeId> => {
      const all = new Set<DecreeId>();
      for (let seed = 1; seed <= 25; seed++) {
        const w = createSkirmish(cfg({ seed, pool, mapSize: 'small' }));
        settle(w, 2);
        run(w, 21);
        for (const d of w.players[0]!.offer ?? []) all.add(d);
      }
      return all;
    };
    expect([...seen(1)].every((d) => DECREE_IDS.indexOf(d) < FIRST_DECREES)).toBe(true);
    expect([...seen(2)].some((d) => DECREE_IDS.indexOf(d) >= FIRST_DECREES)).toBe(true);
  });
  it('a bigger saddlebag holds a fourth relic', () => {
    const w = world();
    w.players[0]!.relicSlots = MAX_RELICS + 1;
    for (const id of ['torch', 'mask', 'egg', 'coin'] as const) expect(giveRelic(w, 0, id)).toBe(true);
    expect(giveRelic(w, 0, 'flag')).toBe(false);
  });
  it('plays out the same twice', () => {
    const play = (): number => { const w = world('torch', 'drill'); for (const r of ['egg', 'collar'] as const) giveRelic(w, 0, r); near(w, hero(w), 1, 'breacher'); run(w, 400); return hashWorld(w); };
    expect(play()).toBe(play());
  });
});
