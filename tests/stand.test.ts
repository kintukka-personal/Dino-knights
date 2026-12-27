// Last Stand: every boon and twist does what its card says, runs repeat exactly, and medals and the weekly challenge add up.
import { tipsFor } from '../src/ui/screens/tips';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameSummary } from '../src/app/config';
import { emptyProgress, medalCount, medalsWon, recordGame, sanitizeProgress } from '../src/app/progress';
import { parseSave, snapshot } from '../src/app/savegame';
import { daysLeft, shareText, weekOf, weeklyConfig, weeklyScore } from '../src/app/weekly';
import { BOONS, BOON_IDS, BURN, MEDALS, TWISTS, TWIST_IDS, medalsFor, poolFor, type BoonId, type TwistId } from '../src/data/boons';
import { Game } from '../src/game';
import { chooseBoon } from '../src/sim/boons';
import { castPower, championOf } from '../src/sim/champion';
import { computeDamage, damageEntity, killEntity } from '../src/sim/combat';
import { MT, TICK_RATE } from '../src/sim/core';
import { carriersOf, setFootprint } from '../src/sim/entities';
import { harvestRate, popCapOf } from '../src/sim/production';
import { createSkirmish } from '../src/sim/scenario';
import { hashWorld, spawn, step, type Entity, type World } from '../src/sim/world';

function stand(boons: BoonId[] = [], twists: TwistId[] = [], seed = 7): { w: World; base: Entity } {
  const w = createSkirmish({ ...DEFAULT_CONFIG, mode: 'survival', seed, mapSize: 'small', fog: twists.includes('dark'), neutrals: false, stand: { pool: [...BOON_IDS], twists } });
  w.stand!.boons.push(...boons);
  const base = carriersOf(w, 0)[0] as Entity;
  base.state = 'planted';
  setFootprint(w, base, true);
  return { w, base };
}
const run = (w: World, seconds: number): void => {
  for (let i = 0; i < seconds * TICK_RATE; i++) step(w);
};
/** Far from the player's base and army, so nothing else joins in. */
const pair = (w: World, mine = 'royal_guard', theirs = 'royal_guard'): { a: Entity; b: Entity } => {
  const at = w.map.starts[1] as { x: number; y: number };
  return { a: spawn(w, 0, mine, at.x, at.y), b: spawn(w, 1, theirs, at.x + 1, at.y) };
};
const hit = (w: World, a: Entity, b: Entity): number => computeDamage(w, a, b, 100, 'slash');
/** The damage of one blow with the boon, over the same blow without it. */
function gain(boon: BoonId, prepare: (w: World, a: Entity, b: Entity) => void, theirs = 'royal_guard'): number {
  const [without, withIt] = [[], [boon]].map((boons) => {
    const { w } = stand(boons as BoonId[]);
    const { a, b } = pair(w, 'royal_guard', theirs);
    b.hp--;
    prepare(w, a, b);
    return hit(w, a, b);
  }) as [number, number];
  return withIt / without;
}
const wound = (e: Entity): void => {
  e.hp = Math.round(e.maxHp * 0.3);
};

describe('boons', () => {
  it('sets enemies on fire, and fire deals what the card says', () => {
    const { w } = stand(['embers']);
    const { a, b } = pair(w);
    w.pending.push({ tick: 0, attacker: a.id, owner: 0, target: b.id, x: b.x, y: b.y, damage: 1, damageType: 'slash', fromBase: false, splash: 0, canHitAir: true });
    w.entities.delete(a.id);
    const hp = b.hp;
    run(w, BURN.seconds + 1);
    expect(hp - 1 - b.hp).toBeGreaterThanOrEqual(BURN.perSecond * (BURN.seconds - 0.5));
    expect(hp - 1 - b.hp).toBeLessThanOrEqual(BURN.perSecond * BURN.seconds);
  });

  it('lets base shots burn with Fire baskets only', () => {
    for (const [boon, fromBase, burns] of [['firebaskets', true, true], ['firebaskets', false, false], ['embers', true, false]] as const) {
      const { w } = stand([boon]);
      const { a, b } = pair(w);
      w.pending.push({ tick: 0, attacker: a.id, owner: 0, target: b.id, x: b.x, y: b.y, damage: 1, damageType: 'slash', fromBase, splash: 0, canHitAir: true });
      w.entities.delete(a.id);
      step(w);
      expect(b.burnUntil > w.tick, `${boon} ${fromBase}`).toBe(burns);
    }
  });

  it('adds up the damage boons', () => {
    expect(gain('kindling', (w, _a, b) => (b.burnUntil = w.tick + 99))).toBeCloseTo(1.25, 1);
    expect(gain('kindling', () => undefined)).toBe(1);
    expect(gain('shatter', (w, _a, b) => (b.miredUntil = w.tick + 99))).toBeCloseTo(1.25, 1);
    expect(gain('frenzy', (_w, a) => wound(a))).toBeCloseTo(1.3, 1);
    expect(gain('frenzy', () => undefined)).toBe(1);
    expect(gain('firststrike', (_w, _a, b) => (b.hp = b.maxHp))).toBeCloseTo(2, 1);
    expect(gain('firststrike', () => undefined)).toBe(1);
  });

  it('never helps the enemy', () => {
    const { w } = stand([...BOON_IDS]);
    const { a, b } = pair(w);
    const bare = stand();
    const other = pair(bare.w);
    for (const p of [a, b, other.a, other.b]) wound(p);
    expect(hit(w, b, a)).toBe(hit(bare.w, other.b, other.a));
  });

  it('spreads fire, heals killers and speeds up mourners', () => {
    const { w } = stand(['wildfire', 'bloodlust', 'martyrs']);
    const { a, b } = pair(w);
    const next = spawn(w, 1, 'flanker', Math.floor(b.x / MT), Math.floor(b.y / MT) + 1);
    wound(a);
    const hp = a.hp;
    b.burnUntil = w.tick + 99;
    killEntity(w, b, 0, a.id);
    expect(next.burnUntil).toBeGreaterThan(w.tick);
    expect(a.hp - hp).toBe(Math.round(a.maxHp * 0.15));
    const friend = spawn(w, 0, 'flanker', Math.floor(a.x / MT), Math.floor(a.y / MT) + 1);
    killEntity(w, a, 1, next.id);
    expect(friend.hastedUntil).toBeGreaterThan(w.tick);
  });

  it('doubles fire on slowed enemies with Frostfire', () => {
    const lost = (boons: BoonId[]): number => {
      const { w } = stand(boons);
      const { a, b } = pair(w);
      w.entities.delete(a.id);
      Object.assign(b, { burnUntil: 60, miredUntil: 60, burnOwner: 0 });
      const hp = b.hp;
      run(w, 2);
      return hp - b.hp;
    };
    expect(lost(['frostfire'])).toBe(lost([]) * 2);
  });

  it('slows with Cold steel and bites back with Spiked armor', () => {
    const { w } = stand(['coldsteel', 'thorns']);
    const { a, b } = pair(w);
    const hp = b.hp;
    b.cooldown = 0;
    a.cooldown = 999;
    for (let i = 0; i < 10 && b.hp === hp; i++) step(w);
    expect(b.hp).toBeLessThan(hp);
    a.cooldown = 0;
    step(w);
    expect(b.miredUntil).toBeGreaterThan(w.tick);
  });

  it('protects units near a base with Home ground, and only there', () => {
    const { w, base } = stand(['bulwark']);
    const { a, b } = pair(w);
    const home = spawn(w, 0, 'royal_guard', Math.floor(base.x / MT) + 3, Math.floor(base.y / MT));
    expect(hit(w, b, home) / hit(w, b, a)).toBeCloseTo(0.75, 1);
  });

  it('improves bases: range, rate of fire and repairs', () => {
    const shots = (boons: BoonId[], away: number): number => {
      const { w, base } = stand(boons);
      for (const e of [...w.entities.values()]) if (e.owner === 0 && e !== base) w.entities.delete(e.id);
      const foe = spawn(w, 1, 'siege_corps', 0, 0);
      foe.x = base.x + away * MT;
      foe.y = base.y;
      let n = 0;
      for (let i = 0; i < 10 * TICK_RATE; i++) {
        step(w);
        foe.x = base.x + away * MT;
        foe.y = base.y;
        n += w.events.filter((e) => e.type === 'attack' && e.attacker === base.id).length;
      }
      return n;
    };
    expect(shots([], 6)).toBe(0);
    expect(shots(['ramparts'], 6)).toBeGreaterThan(0);
    expect(shots(['twinshot'], 4) / shots([], 4)).toBeGreaterThan(1.7);
    const { w, base } = stand(['masonry']);
    base.hp = 1000;
    for (let i = 0; i < 3; i++) {
      base.lastCombatTick = w.tick;
      run(w, 1);
    }
    expect(base.hp - 1000).toBeGreaterThanOrEqual(Math.round(base.maxHp * 0.01) * 2);
  });

  it('adds units and room for them', () => {
    const guards = (boons: BoonId[]): number => {
      const { w } = stand(boons);
      const s = w.siege!;
      s.wave = 1;
      step(w);
      expect(s.cleared).toBe(1);
      return [...w.entities.values()].filter((e) => e.owner === 0 && e.defId === 'royal_guard').length;
    };
    expect(guards(['reserves']) - guards([])).toBe(2);
    expect(popCapOf(stand(['tents']).w, 0) - popCapOf(stand().w, 0)).toBe(10);
  });

  it('strengthens the champion', () => {
    const plain = championOf(stand().w, 0) as Entity;
    const { w } = stand();
    w.stand!.offer = ['giant'];
    expect(chooseBoon(w, 0, 'giant').ok).toBe(true);
    const hero = championOf(w, 0) as Entity;
    expect(hero.maxHp / plain.maxHp).toBeCloseTo(1.4, 2);
    expect(hero.hp).toBe(hero.maxHp);
    const back = (boons: BoonId[]): number => {
      const s = stand(boons).w;
      killEntity(s, championOf(s, 0) as Entity, 1);
      return s.players[0]!.champion!.respawn;
    };
    expect(back(['secondwind']) / back([])).toBeCloseTo(0.5, 2);
    const songs = stand(['warsongs']).w;
    const singer = championOf(songs, 0) as Entity;
    const near = spawn(songs, 0, 'royal_guard', Math.floor(singer.x / MT) + 1, Math.floor(singer.y / MT));
    wound(near);
    const hp = near.hp;
    expect(castPower(songs, 0, 'stomp').ok).toBe(true);
    expect(near.hp - hp).toBe(Math.round(near.maxHp * 0.1));
    const t = stand(['trophies']).w;
    t.players[0]!.champion!.cooldowns = [100, 5, 0];
    killEntity(t, pair(t).b, 0);
    expect(t.players[0]!.champion!.cooldowns).toEqual([80, 0, 0]);
  });

  it('offers three after every second wave, never one that would do nothing', () => {
    const { w } = stand();
    const s = w.siege!;
    for (let wave = 1; wave <= 30; wave++) {
      s.cleared = s.wave = wave;
      s.timer = 9999;
      run(w, 1);
      const st = w.stand!;
      expect(st.given).toBe(Math.floor(wave / 2));
      if (!st.offer) continue;
      const have = [...st.boons];
      expect(new Set(st.offer).size).toBe(Math.min(3, st.offer.length));
      for (const id of st.offer) {
        expect(have).not.toContain(id);
        for (const group of BOONS[id].needs ?? []) expect(group.some((g) => have.includes(g)), `${id} with ${have.join()}`).toBe(true);
      }
      const other = BOON_IDS.find((b) => !st.offer?.includes(b)) as BoonId;
      expect(chooseBoon(w, 0, other).ok).toBe(false);
      expect(chooseBoon(w, 0, st.offer[0] as BoonId).ok).toBe(true);
    }
    expect(w.stand!.boons.length).toBe(15);
  });

  it('only offers what the player has unlocked', () => {
    expect(poolFor(0).length).toBe(14);
    expect(poolFor(10)).toEqual([...BOON_IDS]);
    const w = createSkirmish({ ...DEFAULT_CONFIG, mode: 'survival', mapSize: 'small', stand: { pool: ['tents', 'thorns'], twists: [] } });
    w.siege!.cleared = w.siege!.wave = 2;
    run(w, 1);
    expect([...w.stand!.offer!].sort()).toEqual(['tents', 'thorns']);
  });

  it('names real partners', () => {
    for (const b of Object.values(BOONS)) for (const id of [...b.with, ...(b.needs ?? []).flat()]) expect(BOONS[id], `${b.id} -> ${id}`).toBeDefined();
  });
});

describe('twists', () => {
  it('brings fallen enemies back once, and the wave waits for them', () => {
    const { w } = stand([], ['risen']);
    const { a, b } = pair(w);
    w.entities.delete(a.id);
    w.siege!.wave = 1;
    killEntity(w, b, 0);
    run(w, 1);
    expect(w.siege!.cleared).toBe(0);
    run(w, 4.5);
    const back = [...w.entities.values()].find((e) => e.risen) as Entity;
    expect(back.defId).toBe('skullcracker');
    expect(back.maxHp / 2).toBeCloseTo(back.hp, -1);
    killEntity(w, back, 0);
    expect(w.stand!.rising).toEqual([]);
    step(w);
    expect(w.siege!.cleared).toBe(1);
  });

  it('changes the map and the income', () => {
    expect(stand([], ['noiron']).w.map.nodes.filter((n) => n.kind === 'iron' && n.amount > 0)).toEqual([]);
    expect(stand().w.map.nodes.some((n) => n.kind === 'iron' && n.amount > 0)).toBe(true);
    const plain = stand();
    const poor = stand([], ['bounty']);
    expect(harvestRate(poor.w, poor.base) / harvestRate(plain.w, plain.base)).toBeCloseTo(0.5, 1);
    const pay = ({ w }: { w: World }): number => {
      const before = w.players[0]!.feed;
      killEntity(w, pair(w).b, 0);
      return w.players[0]!.feed - before;
    };
    expect(pay(poor) / pay(plain)).toBeCloseTo(3, 1);
  });

  it('changes the waves', () => {
    const wave = (twists: TwistId[], n = 6): { w: World; foes: Entity[] } => {
      const { w } = stand([], twists);
      w.siege!.wave = n - 1;
      w.siege!.timer = 1;
      step(w);
      return { w, foes: [...w.entities.values()].filter((e) => e.owner === 1) };
    };
    const plain = wave([]);
    const worth = (f: Entity[]): number => f.length;
    const big = wave(['fewbig']);
    expect(worth(big.foes)).toBeLessThan(worth(plain.foes));
    expect(big.foes.every((e) => e.vet.hp === 1 && e.hp === e.maxHp)).toBe(true);
    const spread = (f: Entity[]): number => Math.max(...f.map((e) => Math.hypot(e.x - f[0]!.x, e.y - f[0]!.y)));
    expect(spread(plain.foes)).toBeLessThan(10 * MT);
    expect(spread(wave(['twofronts']).foes)).toBeGreaterThan(14 * MT);
    expect(plain.foes.some((e) => e.defId === 'champion')).toBe(false);
    expect(wave(['champions']).foes.some((e) => e.defId === 'champion')).toBe(true);
    expect(wave(['rush']).w.siege!.timer).toBeLessThanOrEqual(40 * TICK_RATE);
    expect(plain.w.siege!.timer).toBeGreaterThan(50 * TICK_RATE);
  });

  it('burns both sides, and hands out a boon every wave', () => {
    const { w } = stand([], ['cinders', 'generous']);
    const { a, b } = pair(w);
    a.cooldown = 0;
    b.cooldown = 0;
    run(w, 1);
    expect(a.burnUntil).toBeGreaterThan(0);
    expect(b.burnUntil).toBeGreaterThan(0);
    w.siege!.cleared = w.siege!.wave = 1;
    run(w, 1);
    expect(w.stand!.offer?.length).toBe(3);
  });

  it('leaves other battles alone', () => {
    const w = createSkirmish({ ...DEFAULT_CONFIG });
    expect(w.stand).toBeNull();
    const { a, b } = pair(w);
    damageEntity(w, b, 1, a.id, 0);
    expect(chooseBoon(w, 0, 'embers').ok).toBe(false);
  });
});

describe('repeating a run', () => {
  it('replays and restores a run with boons and twists to the same world', () => {
    const config = { ...weeklyConfig('2026-W52'), stand: { pool: [...BOON_IDS], twists: ['risen', 'cinders', 'generous'] as TwistId[], week: '2026-W52' } };
    const g = new Game({ config });
    while (g.world.tick < 260 * TICK_RATE && !g.summary) {
      if (g.world.tick === 2) g.issue({ type: 'plant', player: 0, id: carriersOf(g.world, 0)[0]!.id });
      const o = g.world.stand!.offer;
      if (o && g.world.tick % 20 === 0) g.issue({ type: 'boon', player: 0, id: o[0]! });
      if (g.world.tick % 100 === 0 && carriersOf(g.world, 0)[0]) g.issue({ type: 'train', player: 0, baseId: carriersOf(g.world, 0)[0]!.id, defId: 'royal_guard' });
      g.update(50);
    }
    expect(g.world.stand!.boons.length).toBeGreaterThan(0);
    const save = parseSave(JSON.stringify(snapshot(g)))!;
    const back = new Game({ config: save.config, resume: save });
    while (back.restore(1000) < 1);
    expect(hashWorld(back.world)).toBe(save.hash);
    expect(back.world.stand).toEqual(g.world.stand);
  });
});

const summary = (waves: number, realm: 'crown' | 'horde' = 'crown', week?: string, kills = 0): GameSummary => ({
  outcome: 'defeat', reason: 'elimination', ticks: 100, waves,
  config: { ...DEFAULT_CONFIG, mode: 'survival', playerRealm: realm, stand: { pool: [], twists: week ? ['risen', 'dark'] : [], week } },
  stats: [{ unitsTrained: 0, unitsLost: 0, unitsKilled: kills, structuresDestroyed: 0, basesCaptured: 0, feedGathered: 0, ironGathered: 0, peakPopulation: 0 }],
});

describe('medals', () => {
  it('come at set waves, once per realm', () => {
    expect([0, 4, 5, 10, 14, 20, 99].map(medalsFor)).toEqual([0, 0, 1, 2, 2, 4, 4]);
    const none = emptyProgress();
    const one = recordGame(none, summary(11));
    expect(medalsWon(none, one, 'crown')).toBe(2);
    const again = recordGame(one, summary(7));
    expect(medalsWon(one, again, 'crown')).toBe(0);
    expect(medalCount(recordGame(again, summary(5, 'horde')))).toBe(3);
    expect(again.bestWave).toBe(11);
  });
  it('can unlock everything', () => {
    expect(Math.max(...Object.values(BOONS).map((b) => b.medals))).toBeLessThanOrEqual(MEDALS.length * 3);
  });
});

describe('the weekly challenge', () => {
  it('names weeks the ISO way', () => {
    const at = (s: string): string => weekOf(new Date(`${s}T12:00:00Z`));
    expect([at('2026-12-26'), at('2026-12-28'), at('2027-01-01'), at('2027-01-04'), at('2024-12-30'), at('2021-01-03')]).toEqual(['2026-W52', '2026-W53', '2026-W53', '2027-W01', '2025-W01', '2020-W53']);
    expect(daysLeft(new Date('2026-12-28T00:00:00Z'))).toBe(7);
    expect(daysLeft(new Date('2026-12-27T23:00:00Z'))).toBe(1);
  });

  it('is the same for everyone, different each week, and never clashes', () => {
    const seen = new Set<string>();
    for (let n = 1; n <= 52; n++) {
      const week = `2027-W${String(n).padStart(2, '0')}`;
      const c = weeklyConfig(week);
      expect(c).toEqual(weeklyConfig(week));
      const { twists } = c.stand!;
      expect(twists.length).toBeGreaterThanOrEqual(2);
      expect(twists.length).toBeLessThanOrEqual(3);
      expect(new Set(twists).size).toBe(twists.length);
      for (const t of twists) for (const o of TWISTS[t].not ?? []) expect(twists).not.toContain(o);
      expect(c.fog).toBe(twists.includes('dark'));
      const w = createSkirmish(c);
      expect(carriersOf(w, 0).length).toBe(1);
      seen.add(`${c.seed} ${twists.join()}`);
    }
    expect(seen.size).toBe(52);
  });

  it('uses every twist over a year', () => {
    const used = new Set(Array.from({ length: 52 }, (_, i) => weeklyConfig(`2027-W${String(i + 1).padStart(2, '0')}`).stand!.twists).flat());
    expect(used.size).toBe(TWIST_IDS.length);
  });

  it('keeps the best score of the latest week and earns no medals', () => {
    expect(weeklyScore(summary(12, 'crown', '2026-W52', 28))).toBe(1340);
    let p = recordGame(emptyProgress(), summary(12, 'crown', '2026-W52', 28));
    p = recordGame(p, summary(6, 'crown', '2026-W52'));
    expect(p.weekly).toEqual({ week: '2026-W52', score: 1340, waves: 12 });
    expect([p.bestWave, medalCount(p)]).toEqual([0, 0]);
    p = recordGame(p, summary(3, 'crown', '2026-W53'));
    expect(p.weekly?.score).toBe(300);
    p = recordGame(p, summary(20, 'crown', '2026-W52'));
    expect(p.weekly?.week).toBe('2026-W53');
    expect(sanitizeProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(sanitizeProgress({ stands: { crown: 'x', elf: 9 }, weekly: { week: '<b>', score: 5 } })).toMatchObject({ stands: {}, weekly: null });
  });

  it('writes a result that can be pasted anywhere', () => {
    expect(shareText(summary(12, 'horde', '2026-W52', 28), 'https://example.com/')).toBe('Dino Knights weekly challenge, week 52 of 2026\n1,340 points: 12 waves beaten as the Horde\nTwists: Restless dead, Long night\nhttps://example.com/');
  });
});

describe('end screen tips', () => {
  it('shows a realm its own tips only', () => {
    for (const [realm, mine] of [['crown', 'As the Crown,'], ['horde', 'As the Horde,'], ['marsh', 'As the Marsh Lords,']] as const) {
      const own = tipsFor(realm, false).filter((t) => t.startsWith('As the '));
      expect(own.length).toBeGreaterThan(0);
      for (const t of own) expect(t).toContain(mine);
    }
    expect(tipsFor('crown', true).some((t) => /hover|right-click/i.test(t))).toBe(false);
  });
});
