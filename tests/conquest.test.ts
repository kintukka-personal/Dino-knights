import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameConfig, type GameSummary } from '../src/app/config';
import { emptyProgress, recordConquest, recordGame, sanitizeProgress } from '../src/app/progress';
import { parseSave, snapshot } from '../src/app/savegame';
import { conquestMission, missionFor } from '../src/conquest/battle';
import { LAST, PLACES, ROADS, canReach, isOpen, openPlaces, postings } from '../src/conquest/map';
import { MAX_DEFEATS, battleConfig, canFight, finishBattle, newRun, parseRun, replaced, startLevel, takeReward, type ConquestRun } from '../src/conquest/run';
import type { PlaceId } from '../src/conquest/types';
import { DECREES } from '../src/data/decrees';
import { MAX_RELICS, RELICS, RELIC_IDS } from '../src/data/relics';
import { BOSS, CAPTAINS, RIVALS } from '../src/data/rivals';
import { UNITS } from '../src/data/defs';
import { Game } from '../src/game';
import { createAi } from '../src/sim/ai';
import { makeProfile } from '../src/sim/ai/profile';
import { championOf } from '../src/sim/champion';
import { MT, TICK_RATE } from '../src/sim/core';
import { carriersOf } from '../src/sim/entities';
import { giveRelic } from '../src/sim/relics';
import { createSkirmish } from '../src/sim/scenario';
import type { World } from '../src/sim/types';
import { hashWorld, step } from '../src/sim/world';
import { build, drive, enemies, nearestTo, powers, send, units } from './bots';

const fight = (run: ConquestRun, id: PlaceId): Game => {
  const config = battleConfig(run, id) as GameConfig;
  return new Game({ config, mission: conquestMission(config), aiFactory: createAi });
};
const summary = (run: ConquestRun, id: PlaceId, outcome: 'victory' | 'defeat', extra: Partial<GameSummary> = {}): GameSummary =>
  ({ outcome, reason: 'objective', ticks: 100, config: battleConfig(run, id) as GameConfig, stats: [], conquest: { army: run.army, relics: run.relics }, ...extra });
const win = (run: ConquestRun, id: PlaceId): ConquestRun => {
  const next = finishBattle(run, summary(run, id, 'victory'));
  return next.pending ? takeReward(next, next.pending.options[0]!) : next;
};

describe('relics', () => {
  const world = (): World => createSkirmish({ ...DEFAULT_CONFIG, seed: 5, fog: false, neutrals: true });
  const run = (w: World, ticks: number): void => { for (let i = 0; i < ticks; i++) step(w, []); };

  it('a cleared camp drops one relic, and any unit picks it up for the champion', () => {
    const w = world();
    const guards = units(w, w.neutral);
    const home = guards[0]!.home!;
    const camp = guards.filter((e) => e.home!.x === home.x && e.home!.y === home.y);
    const hitter = units(w, 0).find((e) => e.defId === 'royal_guard')!;
    camp.forEach((e, i) => { e.hp = 1; e.x = hitter.x + 600; e.y = hitter.y + i * 60; });
    for (let i = 0; i < 400 && w.players[0]!.relics.length === 0 && w.relics.length === 0; i++) step(w, []);
    run(w, 40);
    expect(w.players[0]!.relics.length + w.relics.length).toBe(1);
  });

  it('carries three, says so when full, and drops one on command', () => {
    const w = world();
    for (const id of ['scale', 'horn', 'plow'] as const) expect(giveRelic(w, 0, id)).toBe(true);
    expect(giveRelic(w, 0, 'bell')).toBe(false);
    const hero = championOf(w, 0)!;
    w.relics.push({ relic: 'bell', x: hero.x, y: hero.y, by: -1, restUntil: 0 });
    const seen: string[] = [];
    for (let i = 0; i < 10; i++) { step(w, []); seen.push(...w.events.map((e) => e.type)); }
    expect(seen).toContain('relicFull');
    const max = hero.maxHp;
    expect(step(w, [{ type: 'dropRelic', player: 0, id: 'scale' }])[0]!.ok).toBe(true);
    expect(hero.maxHp).toBeLessThan(max);
    run(w, 10);
    expect(w.players[0]!.relics).toEqual(['horn', 'plow', 'bell']);
    expect(w.relics.map((r) => r.relic)).toEqual(['scale']);
    expect(step(w, [{ type: 'dropRelic', player: 0, id: 'cup' }])[0]!.ok).toBe(false);
  });

  it('counts in the state hash', () => {
    const [a, b] = [world(), world()];
    expect(hashWorld(a)).toBe(hashWorld(b));
    giveRelic(b, 0, 'horn');
    expect(hashWorld(a)).not.toBe(hashWorld(b));
  });

  it('describes every relic the way docs/VOICE.md asks', () => {
    expect(RELIC_IDS).toHaveLength(12);
    for (const r of Object.values(RELICS)) expect(r.desc, r.id).toMatch(/^[A-Z][^!?]*\.$/);
  });
});

describe('rival warlords', () => {
  it('fight in their own way, on every difficulty', () => {
    for (const r of Object.values(RIVALS)) {
      expect(UNITS[r.favor], r.id).toBeDefined();
      for (const d of ['recruit', 'warlord', 'tyrant'] as const) {
        const p = makeProfile(r.realm, d, r.id);
        expect(p.weights, r.id).toEqual(r.plan.weights);
        if (r.plan.shade) expect(p.shade).toBeGreaterThan(0);
      }
      if (r.id !== BOSS) expect(Math.max(...Object.values(r.plan.weights!)), r.id).toBe(r.plan.weights![r.favor]);
      for (const t of Object.values(r.taunts)) expect(t.length, t).toBeLessThanOrEqual(90);
    }
    expect(makeProfile('horde', 'warlord', 'skarn').waveAt).toBeLessThan(makeProfile('horde', 'warlord').waveAt);
  });

  it('lead the first enemy of a custom battle, with their decrees, relics and voice', () => {
    const g = new Game({ config: { rival: 'skye', enemyRealm: 'marsh' }, aiFactory: createAi });
    expect(g.world.players[1]).toMatchObject({ rival: 'skye', decrees: RIVALS.skye.decrees, relics: RIVALS.skye.relics });
    drive(g, () => undefined, 0.15);
    expect(g.said[0]).toEqual({ who: 'skye', text: RIVALS.skye.taunts.start });
  });
});

describe('the Conquest map', () => {
  it('joins every place to Blackspire', () => {
    const reached = new Set<PlaceId>(PLACES.filter((p) => p.col === 0).map((p) => p.id));
    for (let i = 0; i < PLACES.length; i++) for (const [a, b] of ROADS) if (reached.has(a) || reached.has(b)) reached.add(a).add(b);
    expect(reached.size).toBe(PLACES.length);
  });

  it('gives every captain one place, and the same seed the same map', () => {
    for (const seed of [1, 2, 99, 123456]) {
      const p = postings(seed);
      expect(p).toEqual(postings(seed));
      expect(Object.values(p).map((x) => x.rival).filter(Boolean).sort()).toEqual([...CAPTAINS, BOSS].sort());
      expect(p[LAST].rival).toBe(BOSS);
    }
    expect(postings(1)).not.toEqual(postings(2));
  });

  it('locks the player into the road they take', () => {
    expect(openPlaces([])).toEqual(['redmill', 'quarry']);
    // The other start closes, and so does everything only it leads to.
    expect(openPlaces(['quarry'])).toEqual(['saltmarket', 'drowned']);
    expect(isOpen('redmill', ['quarry'])).toBe(false);
    expect(canReach('redmill', ['quarry'])).toBe(false);
    expect(canReach('gallow', ['quarry'])).toBe(false);
    // Passing a fork closes the side that wasn't taken.
    expect(openPlaces(['quarry', 'saltmarket'])).toEqual(['stonebridge', 'cinder']);
    expect(canReach('drowned', ['quarry', 'saltmarket'])).toBe(false);
    expect(canReach(LAST, ['quarry', 'saltmarket'])).toBe(true);
    expect(canFight({ ...newRun('crown', false, 1), won: ['quarry'] }, 'redmill')).toBe(false);
  });

  it('leads every possible route to Blackspire in five or six battles', () => {
    const lengths = new Set<number>();
    const walk = (won: PlaceId[]): void => {
      if (won.includes(LAST)) return void lengths.add(won.length);
      const next = openPlaces(won);
      expect(next.length, won.join()).toBeGreaterThan(0);
      for (const id of next) walk([...won, id]);
    };
    walk([]);
    expect([...lengths].sort()).toEqual([5, 6]);
  });

  it('never strands a run from before the road was one-way', () => {
    expect(openPlaces(['redmill', 'gallow', 'saltmarket', 'drowned', 'quarry'])).toEqual(['cinder']);
    for (let bits = 1; bits < 2 ** 9; bits++) {
      const won = PLACES.filter((p, i) => p.id !== LAST && bits & (1 << i)).map((p) => p.id);
      expect(openPlaces(won).length, won.join()).toBeGreaterThan(0);
      expect(openPlaces([...won].reverse()).length, won.join()).toBeGreaterThan(0);
    }
  });
});

describe('a Conquest run', () => {
  it('pays one of three rewards and keeps it', () => {
    let run = newRun('crown', false, 11);
    const won = finishBattle(run, summary(run, 'redmill', 'victory'));
    expect(won.pending?.options).toHaveLength(3);
    expect(canFight(won, 'gallow')).toBe(false);
    expect(takeReward(won, { kind: 'relic', id: 'nothing' as never })).toBe(won);
    run = takeReward(won, won.pending!.options[1]!);
    expect(run.pending).toBeNull();
    expect(run.army.length + run.decrees.length + run.relics.length + run.purse.feed).toBeGreaterThan(4);
    expect(canFight(run, 'gallow')).toBe(true);
  });

  it('never offers what the run already has, or a decree that pays out once', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let run = newRun('horde', false, seed);
      while (!isOpen(LAST, run.won) || run.won.length < 5) {
        const roads = openPlaces(run.won).filter((x) => x !== LAST);
        if (roads.length === 0) break;
        const next = finishBattle(run, summary(run, roads[seed % roads.length]!, 'victory'));
        for (const o of next.pending!.options) {
          if (o.kind === 'relic') expect(run.relics).not.toContain(o.id);
          if (o.kind === 'decree') {
            expect(run.decrees).not.toContain(o.id);
            expect(DECREES[o.id].kind).not.toBe('One-time');
          }
        }
        run = takeReward(next, next.pending!.options[0]!);
        expect(run.relics.length).toBeLessThanOrEqual(MAX_RELICS);
      }
      expect(startLevel(run)).toBe(5);
      expect(win(run, LAST).status).toBe('won');
    }
  });

  it('swaps out the oldest relic when the champion\'s hands are full', () => {
    const run: ConquestRun = { ...newRun('crown', false, 3), relics: ['horn', 'bell', 'cup'], won: ['redmill'], pending: { place: 'redmill', options: [{ kind: 'relic', id: 'drum' }] } };
    expect(replaced(run)).toBe('horn');
    expect(takeReward(run, { kind: 'relic', id: 'drum' }).relics).toEqual(['bell', 'cup', 'drum']);
  });

  it('keeps the whole army normally, and only survivors in hardcore mode', () => {
    const soft = newRun('crown', false, 4);
    const hard = newRun('crown', true, 4);
    const left = { conquest: { army: ['flanker'], relics: [] } };
    expect(finishBattle(soft, summary(soft, 'redmill', 'victory', left)).army).toEqual(soft.army);
    expect(finishBattle(hard, summary(hard, 'redmill', 'victory', left)).army).toEqual(['flanker']);
    let run = hard;
    for (let i = 0; i < MAX_DEFEATS; i++) run = finishBattle(run, summary(run, 'redmill', 'defeat', left));
    expect(run.status).toBe('lost');
    let easy = soft;
    for (let i = 0; i < 6; i++) easy = finishBattle(easy, summary(easy, 'redmill', 'defeat'));
    expect(easy).toMatchObject({ status: 'active', defeats: 6 });
  });

  it('ignores battles from another run, or for a place already won', () => {
    const [a, b] = [newRun('crown', false, 1), newRun('crown', false, 2)];
    expect(finishBattle(a, summary(b, 'redmill', 'victory'))).toBe(a);
    const won = win(a, 'redmill');
    expect(finishBattle(won, summary(a, 'redmill', 'victory'))).toBe(won);
  });

  it('survives storage, and shrugs off damaged data', () => {
    const run = finishBattle(newRun('marsh', true, 77), summary(newRun('marsh', true, 77), 'quarry', 'victory'));
    expect(parseRun(JSON.stringify(run))).toEqual(run);
    expect(parseRun('nope')).toBeNull();
    expect(parseRun(null)).toBeNull();
    expect(parseRun('{"v":1,"seed":1,"realm":"atlantis"}')).toBeNull();
    expect(parseRun('{"v":1,"seed":1,"realm":"crown","won":["redmill","mars"],"army":["flanker","dragon","siege_corps"],"relics":["horn","horn","x"]}')).toMatchObject({ won: ['redmill'], army: ['flanker'], relics: ['horn'] });
  });

  it('has its own record and leaves the campaign alone', () => {
    const p = emptyProgress();
    expect(recordGame(p, summary(newRun('crown', false, 1), 'redmill', 'victory'))).toBe(p);
    const q = recordConquest(p, 'crown', true);
    expect(q).toMatchObject({ conquests: { crown: 1 }, hardConquests: 1 });
    expect(sanitizeProgress(JSON.parse(JSON.stringify(q)))).toEqual(q);
  });
});

describe('Conquest battles', () => {
  const rich = (seed: number): ConquestRun => ({ ...newRun('crown', false, seed), won: ['redmill', 'gallow', 'stonebridge'], army: ['royal_guard', 'flanker', 'tyrant_rider', 'skyback'], decrees: ['hides'], relics: ['horn', 'scale'], purse: { feed: 200, iron: 150 } });

  it('start with exactly what the run holds', () => {
    const run = rich(8);
    const g = fight(run, 'ironfield');
    const w = g.world;
    expect(units(w, 0).filter((e) => e.defId !== 'champion').map((e) => e.defId)).toEqual(run.army);
    expect(w.players[0]).toMatchObject({ relics: run.relics, decrees: run.decrees, champion: { level: 4 } });
    expect(w.players[1]!.rival).toBe(postings(8).ironfield.rival);
  });

  it('put three reachable camps on every hunt, and one relic', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const w = fight({ ...newRun('marsh', false, seed), won: seed % 2 ? ['quarry'] : ['redmill', 'gallow', 'stonebridge'] }, seed % 2 ? 'drowned' : 'caves').world;
      expect(w.map.camps, String(seed)).toHaveLength(3);
      expect(w.script['relics.left']).toBe(1);
    }
  });

  it('fail a hunt when the time is up', () => {
    const g = fight(newRun('crown', false, 6), 'quarry');
    drive(g, () => undefined, 11);
    expect(g.summary).toMatchObject({ outcome: 'defeat', reason: 'objective' });
    expect(g.world.tick).toBeLessThanOrEqual(10 * 60 * TICK_RATE + 20);
  });

  it('count only the company among the survivors', () => {
    const g = fight(newRun('crown', true, 6), 'quarry');
    const w = g.world;
    const guard = units(w, 0).find((e) => e.defId === 'royal_guard')!;
    drive(g, (x) => build(x, ['royal_guard']), 1);
    expect(units(w, 0).length).toBeGreaterThan(5);
    w.entities.delete(guard.id);
    g.issue({ type: 'resign', player: 0 });
    drive(g, () => undefined, 2);
    expect(g.summary!.conquest!.army.length).toBeLessThanOrEqual(3);
  });

  it('can be won, and replay to the same state', () => {
    const run = newRun('marsh', false, 5);
    for (const id of ['quarry', 'redmill'] as const) {
      const g = fight(run, id);
      drive(g, (x) => {
        const w = x.world;
        build(x, ['royal_guard', 'tyrant_rider', 'marsh_ranger', 'flanker'], [7, 14]);
        powers(x);
        const base = carriersOf(w, 0)[0];
        if (!base) return;
        const near = nearestTo(enemies(w).filter((e) => Math.hypot(e.x - base.x, e.y - base.y) < 16 * MT), base);
        const goal = id === 'quarry' ? nearestTo(units(w, w.neutral), base) : carriersOf(w, 1)[0];
        send(x, near ?? (w.tick > 1200 && w.players[0]!.pop >= 8 ? goal ?? null : null));
      }, 20);
      expect(g.summary?.outcome, id).toBe('victory');
      const again = new Game({ config: structuredClone(g.config), mission: missionFor(g.config), aiFactory: createAi, replay: g.log });
      drive(again, () => undefined, 21);
      expect(again.world.tick).toBe(g.world.tick);
      expect(hashWorld(again.world)).toBe(hashWorld(g.world));
    }
  }, 60000);

  it('save and come back exactly as they were', () => {
    const g = fight(rich(12), 'caves');
    drive(g, (x) => build(x, ['royal_guard']), 0.5);
    const back = parseSave(JSON.stringify(snapshot(g)))!;
    const h = new Game({ config: back.config, mission: missionFor(back.config), aiFactory: createAi, resume: back });
    while (h.restore(1000) < 1);
    expect(hashWorld(h.world)).toBe(back.hash);
  });
});

describe('movement', () => {
  it('two slow units that lean on each other still arrive', () => {
    // This battle used to freeze: two Powderbacks blocked each other at the edge of the map for good.
    const run: ConquestRun = { ...newRun('horde', false, 1), won: ['redmill'], army: ['flanker', 'flanker', 'royal_guard', 'royal_guard', 'tyrant_rider', 'tyrant_rider'] };
    const g = fight(run, 'gallow');
    drive(g, (x) => {
      build(x, ['royal_guard', 'tyrant_rider', 'marsh_ranger', 'flanker', 'tyrant_rider'], [7, 14]);
      powers(x);
      const base = carriersOf(x.world, 0)[0];
      if (base) send(x, nearestTo(enemies(x.world).filter((e) => Math.hypot(e.x - base.x, e.y - base.y) < 12 * MT), base) ?? base);
    }, 12);
    expect(g.summary?.outcome).toBe('victory');
  }, 60000);
});
