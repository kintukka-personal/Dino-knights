import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameConfig, type GameSummary } from '../src/app/config';
import { emptyProgress, recordConquest, recordGame, sanitizeProgress } from '../src/app/progress';
import { parseSave, snapshot } from '../src/app/savegame';
import { conquestMission, missionFor } from '../src/conquest/battle';
import { LAST, PLACES, ROADS, STAGES, canReach, currentStage, isOpen, openPlaces, placeOf, placesIn, postings } from '../src/conquest/map';
import { MAX_DEFEATS, PACKS, slots, battleConfig, canFight, finishBattle, newRun, parseRun, paysFor, rewardsFor, startLevel, takeReward, type ConquestRun } from '../src/conquest/run';
import type { PlaceId } from '../src/conquest/types';
import { DECREES } from '../src/data/decrees';
import { RELICS, RELIC_IDS } from '../src/data/relics';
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
/** Take the first reward every time, leaving the oldest relic when there's no room. */
const collect = (run: ConquestRun): ConquestRun => {
  let next = run;
  while (next.pending) next = takeReward(next, next.pending.options[0]!, next.relics[0]);
  return next;
};
/** A Conquest from before there were stages. */
const oldRun = (...a: Parameters<typeof newRun>): ConquestRun => ({ ...newRun(...a), staged: false });
/** Every win a run needs to stand before `id`, by the first road each time. */
const upTo = (run: ConquestRun, id: PlaceId): ConquestRun => {
  const route = (won: PlaceId[]): PlaceId[] | null => {
    const next = openPlaces({ staged: run.staged, won });
    if (next.includes(id)) return won;
    for (const n of next) { const found = route([...won, n]); if (found) return found; }
    return null;
  };
  return { ...run, won: route([])! };
};
const win = (run: ConquestRun, id: PlaceId): ConquestRun => {
  const next = finishBattle(run, summary(run, id, 'victory'));
  return collect(next);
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
    expect(RELIC_IDS).toHaveLength(24);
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

const OLD_SEED_1 = {
  redmill: ['gall', 403745, 'troops'],
  quarry: [null, 247524, 'relic'],
  gallow: ['bram', 154493, 'relic'],
  saltmarket: ['skarn', 489144, 'decree'],
  drowned: [null, 67370, 'decree'],
  stonebridge: ['skye', 394619, 'troops'],
  cinder: ['ysolde', 767108, 'relic'],
  caves: [null, 285862, 'troops'],
  ironfield: ['mirelle', 190874, 'decree'],
  blackspire: ['mordane', 42730, 'troops'],
};

describe('the Conquest map', () => {
  const at = (won: PlaceId[], staged = true): { won: PlaceId[]; staged: boolean } => ({ won, staged });

  it('has three stages, each with two starts and one boss', () => {
    for (const s of STAGES) {
      const all = placesIn(s.id);
      expect(all.filter((p) => p.col === 0)).toHaveLength(2);
      expect(all.filter((p) => p.kind === 'boss').map((p) => p.id)).toEqual([s.boss]);
      expect(placeOf(s.boss)!.col).toBe(Math.max(...all.map((p) => p.col)));
    }
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(26);
    expect(new Set(PLACES.map((p) => p.name)).size).toBe(26);
    for (const [a, b] of ROADS) expect(placeOf(a)!.stage, `${a} ${b}`).toBe(placeOf(b)!.stage);
  });

  it('puts two different captains and Mordane in charge, and never brings a beaten captain back', () => {
    for (const seed of [1, 2, 99, 123456]) {
      const p = postings({ seed, staged: true });
      expect(p).toEqual(postings({ seed, staged: true }));
      expect(Object.values(p).map((x) => x.rival).filter(Boolean).sort()).toEqual([...CAPTAINS, BOSS].sort());
      expect(p[LAST].rival).toBe(BOSS);
      expect(p.borderkeep.rival).not.toBe(p.highcastle.rival);
      for (const x of placesIn(1)) if (x.kind === 'assault' || x.kind === 'hold') expect(p[x.id].army).toBe(p.borderkeep.rival);
    }
    expect(postings({ seed: 1, staged: true })).not.toEqual(postings({ seed: 2, staged: true }));
  });

  it('keeps the battles of a Conquest from before there were stages', () => {
    // Written down from the version before stages. A run in progress is matched by these seeds.
    const p = postings({ seed: 1, staged: false });
    expect(Object.keys(p)).toHaveLength(10);
    expect(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, [v.rival ?? null, v.seed, v.reward]]))).toEqual(OLD_SEED_1);
  });

  it('locks the player into the road they take', () => {
    expect(openPlaces(at([]))).toEqual(['oxbridge', 'wolfden']);
    // The other start closes, and so does everything only it leads to.
    expect(openPlaces(at(['wolfden']))).toEqual(['mudflats', 'thornwood']);
    expect(isOpen('oxbridge', at(['wolfden']))).toBe(false);
    expect(canReach('oxbridge', at(['wolfden']))).toBe(false);
    expect(canReach('watchtower', at(['wolfden']))).toBe(false);
    expect(canReach('thornwood', at(['wolfden', 'mudflats']))).toBe(false);
    expect(canReach(LAST, at(['wolfden', 'mudflats']))).toBe(true);
    expect(canFight({ ...newRun('crown', false, 1), won: ['wolfden'] }, 'oxbridge')).toBe(false);
  });

  it('opens the next page when a boss falls', () => {
    const won: PlaceId[] = ['wolfden', 'mudflats', 'saltcreek'];
    expect(currentStage(at(won))).toBe(1);
    expect(openPlaces(at(won))).toEqual(['borderkeep']);
    won.push('borderkeep');
    expect(currentStage(at(won))).toBe(2);
    expect(openPlaces(at(won))).toEqual(['goldfields', 'millpond']);
    expect(canReach('highgate', at(won))).toBe(false);
  });

  it('leads every possible route to Blackspire', () => {
    const lengths = (staged: boolean): number[] => {
      const seen = new Set<number>();
      const walk = (won: PlaceId[]): void => {
        if (won.includes(LAST)) return void seen.add(won.length);
        const next = openPlaces({ staged, won });
        expect(next.length, won.join()).toBeGreaterThan(0);
        for (const id of next) walk([...won, id]);
      };
      walk([]);
      return [...seen].sort((a, b) => a - b);
    };
    expect(lengths(true)).toEqual([13, 14]);
    expect(lengths(false)).toEqual([5, 6]);
  });

  it('never strands a run from before the road was one-way', () => {
    expect(openPlaces(at(['redmill', 'gallow', 'saltmarket', 'drowned', 'quarry'], false))).toEqual(['cinder']);
    const old = placesIn(3);
    for (let bits = 1; bits < 2 ** 9; bits++) {
      const won = old.filter((p, i) => p.id !== LAST && bits & (1 << i)).map((p) => p.id);
      expect(openPlaces(at(won, false)).length, won.join()).toBeGreaterThan(0);
      expect(openPlaces(at([...won].reverse(), false)).length, won.join()).toBeGreaterThan(0);
    }
  });
});

describe('a Conquest run', () => {
  it('pays one of three rewards and keeps it', () => {
    let run = newRun('crown', false, 11);
    const won = finishBattle(run, summary(run, 'oxbridge', 'victory'));
    expect(won.pending?.options).toHaveLength(3);
    expect(canFight(won, 'mudflats')).toBe(false);
    expect(takeReward(won, { kind: 'relic', id: 'nothing' as never })).toBe(won);
    run = takeReward(won, won.pending!.options[1]!);
    expect(run.pending).toBeNull();
    expect(run.army.length + run.decrees.length + run.relics.length + run.purse.feed).toBeGreaterThan(4);
    expect(canFight(run, 'mudflats')).toBe(true);
  });

  it('never offers what the run already has, or a decree that pays out once', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let run = newRun('horde', false, seed);
      while (run.status === 'active') {
        const roads = openPlaces(run);
        const id = roads[seed % roads.length]!;
        if (id === LAST) expect(startLevel(run)).toBe(5);
        run = finishBattle(run, summary(run, id, 'victory'));
        while (run.pending) {
          expect(run.pending.options.length).toBeGreaterThan(0);
          for (const o of run.pending.options) {
            if (o.kind === 'relic') expect(run.relics).not.toContain(o.id);
            if (o.kind === 'decree') {
              expect(run.decrees).not.toContain(o.id);
              expect(DECREES[o.id].kind).not.toBe('One-time');
            }
          }
          run = takeReward(run, run.pending.options[0]!, run.relics[0]);
          expect(run.relics.length).toBeLessThanOrEqual(slots(run));
        }
      }
      expect(run.status).toBe('won');
    }
  });

  it('pays a relic, a decree and troops for a boss, one after the other', () => {
    let run = upTo(newRun('crown', false, 5), 'borderkeep');
    expect(paysFor(run, 'borderkeep')).toEqual(['relic', 'decree', 'troops']);
    run = finishBattle(run, summary(run, 'borderkeep', 'victory'));
    const kinds: string[] = [];
    while (run.pending) {
      kinds.push(run.pending.options[0]!.kind);
      // Closing the browser between two rewards loses neither.
      expect(parseRun(JSON.stringify(run))).toEqual(run);
      run = takeReward(run, run.pending.options[0]!);
    }
    expect(kinds).toEqual(['relic', 'decree', 'troops']);
    expect(openPlaces(run)).toEqual(['goldfields', 'millpond']);
  });

  it('asks which relic to leave when the champion\'s hands are full', () => {
    const run: ConquestRun = { ...newRun('crown', false, 3), relics: ['horn', 'bell', 'cup'], won: ['oxbridge'], pending: { place: 'oxbridge', step: 0, options: [{ kind: 'relic', id: 'drum' }] } };
    const drum = { kind: 'relic', id: 'drum' } as const;
    expect(takeReward(run, drum)).toBe(run);
    expect(takeReward(run, drum, 'plow')).toBe(run);
    expect(takeReward(run, drum, 'bell').relics).toEqual(['horn', 'cup', 'drum']);
    expect(takeReward(run, drum, 'drum')).toMatchObject({ relics: ['horn', 'bell', 'cup'], pending: null });
  });

  it('troop rewards add units, supplies, training, room for a relic or a pardon', () => {
    const run: ConquestRun = { ...newRun('crown', true, 3), army: ['flanker', 'royal_guard', 'royal_guard'], defeats: 2, won: ['oxbridge'] };
    const take = (id: string): ConquestRun => takeReward({ ...run, pending: { place: 'oxbridge', step: 0, options: [{ kind: 'troops', id }] } }, { kind: 'troops', id });
    expect(take('breachers').army).toEqual([...run.army, 'breacher', 'breacher']);
    expect(take('recruits').army).toEqual([...run.army, 'royal_guard', 'royal_guard']);
    expect(take('grain').purse).toEqual({ feed: 400, iron: 0 });
    expect(take('ore').purse).toEqual({ feed: 0, iron: 300 });
    expect(startLevel(take('training'))).toBe(startLevel(run) + 1);
    expect(take('pardon').defeats).toBe(1);
    const big = take('pouch');
    expect(slots(big)).toBe(4);
    const full: ConquestRun = { ...big, relics: ['horn', 'bell', 'cup', 'mask'] };
    expect(parseRun(JSON.stringify(full))).toEqual(full);
    const g = fight(full, openPlaces(full)[0]!);
    expect(g.world.players[0]!.relics).toEqual(full.relics);
    for (const p of PACKS) for (const u of p.units ?? []) expect(UNITS[u], u).toBeDefined();
  });

  it('never offers a troop reward that would do nothing', () => {
    const offered = (over: Partial<ConquestRun>): Set<string> => {
      const ids = new Set<string>();
      for (let seed = 1; seed <= 150; seed++) for (const step of [2]) for (const r of rewardsFor({ ...newRun('crown', false, seed), ...over }, 'borderkeep', step)) ids.add(r.id);
      return ids;
    };
    const all = offered({ lasting: true, defeats: 1 });
    expect(PACKS.filter((p) => !all.has(p.id)).map((p) => p.id)).toEqual([]);
    const none = offered({ levels: 4, pouch: true, army: [], defeats: 2 });
    for (const id of ['training', 'pouch', 'recruits', 'pardon']) expect(none, id).not.toContain(id);
  });

  it('takes away one defeat for a boss in hardcore mode', () => {
    const run = { ...upTo(newRun('crown', true, 5), 'borderkeep'), defeats: 2 };
    expect(finishBattle(run, summary(run, 'borderkeep', 'victory')).defeats).toBe(1);
    expect(finishBattle({ ...run, defeats: 0 }, summary(run, 'borderkeep', 'victory')).defeats).toBe(0);
  });

  it('finishes a Conquest from before there were stages on its one map', () => {
    const { staged, ...stored } = oldRun('crown', false, 9);
    expect(staged).toBe(false);
    let run = parseRun(JSON.stringify(stored))!;
    expect(run.staged).toBe(false);
    for (const id of ['redmill', 'gallow', 'stonebridge', 'caves'] as const) run = win(run, id);
    expect(startLevel(run)).toBe(5);
    expect(battleConfig(run, LAST)!.conquest!.stage).toBeUndefined();
    expect(win(run, LAST).status).toBe('won');
  });

  it('keeps the whole army normally, and only survivors in hardcore mode', () => {
    const soft = newRun('crown', false, 4);
    const hard = newRun('crown', true, 4);
    const left = { conquest: { army: ['flanker'], relics: [] } };
    expect(finishBattle(soft, summary(soft, 'oxbridge', 'victory', left)).army).toEqual(soft.army);
    expect(finishBattle(hard, summary(hard, 'oxbridge', 'victory', left)).army).toEqual(['flanker']);
    let run = hard;
    for (let i = 0; i < MAX_DEFEATS; i++) run = finishBattle(run, summary(run, 'oxbridge', 'defeat', left));
    expect(run.status).toBe('lost');
    let easy = soft;
    for (let i = 0; i < 6; i++) easy = finishBattle(easy, summary(easy, 'oxbridge', 'defeat'));
    expect(easy).toMatchObject({ status: 'active', defeats: 6 });
  });

  it('ignores battles from another run, or for a place already won', () => {
    const [a, b] = [newRun('crown', false, 1), newRun('crown', false, 2)];
    expect(finishBattle(a, summary(b, 'oxbridge', 'victory'))).toBe(a);
    const won = win(a, 'oxbridge');
    expect(finishBattle(won, summary(a, 'oxbridge', 'victory'))).toBe(won);
  });

  it('survives storage, and shrugs off damaged data', () => {
    const run = finishBattle(newRun('marsh', true, 77), summary(newRun('marsh', true, 77), 'wolfden', 'victory'));
    expect(parseRun(JSON.stringify(run))).toEqual(run);
    expect(parseRun('nope')).toBeNull();
    expect(parseRun(null)).toBeNull();
    expect(parseRun('{"v":1,"seed":1,"realm":"atlantis"}')).toBeNull();
    expect(parseRun('{"v":1,"seed":1,"realm":"crown","won":["oxbridge","mars"],"army":["flanker","dragon","siege_corps"],"relics":["horn","horn","x"]}')).toMatchObject({ won: ['oxbridge'], army: ['flanker'], relics: ['horn'], staged: false });
  });

  it('has its own record and leaves the campaign alone', () => {
    const p = emptyProgress();
    expect(recordGame(p, summary(newRun('crown', false, 1), 'oxbridge', 'victory'))).toBe(p);
    const q = recordConquest(p, 'crown', true);
    expect(q).toMatchObject({ conquests: { crown: 1 }, hardConquests: 1 });
    expect(sanitizeProgress(JSON.parse(JSON.stringify(q)))).toEqual(q);
  });
});

describe('Conquest battles', () => {
  const rich = (seed: number): ConquestRun => ({ ...oldRun('crown', false, seed), won: ['redmill', 'gallow', 'stonebridge'], army: ['royal_guard', 'flanker', 'tyrant_rider', 'skyback'], decrees: ['hides'], relics: ['horn', 'scale'], purse: { feed: 200, iron: 150 } });

  it('start with exactly what the run holds', () => {
    const run = rich(8);
    const g = fight(run, 'ironfield');
    const w = g.world;
    expect(units(w, 0).filter((e) => e.defId !== 'champion').map((e) => e.defId)).toEqual(run.army);
    expect(w.players[0]).toMatchObject({ relics: run.relics, decrees: run.decrees, champion: { level: 4 } });
    expect(w.players[1]!.rival).toBe(postings(run).ironfield.rival);
  });

  it('put three reachable camps on every hunt, and one relic', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const w = fight({ ...oldRun('marsh', false, seed), won: seed % 2 ? ['quarry'] : ['redmill', 'gallow', 'stonebridge'] }, seed % 2 ? 'drowned' : 'caves').world;
      expect(w.map.camps, String(seed)).toHaveLength(3);
      expect(w.script['relics.left']).toBe(1);
    }
  });

  it('fail a hunt when the time is up', () => {
    const g = fight(oldRun('crown', false, 6), 'quarry');
    drive(g, () => undefined, 11);
    expect(g.summary).toMatchObject({ outcome: 'defeat', reason: 'objective' });
    expect(g.world.tick).toBeLessThanOrEqual(10 * 60 * TICK_RATE + 20);
  });

  it('count only the company among the survivors', () => {
    const g = fight(oldRun('crown', true, 6), 'quarry');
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
    // This bot wins Redmill about half the time. On this seed it won with twelve decrees in the pool and with all of them.
    const run = oldRun('marsh', false, 2);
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

describe('Conquest stages in battle', () => {
  it('build every battle on every page', () => {
    for (const p of PLACES) {
      const run = upTo(newRun('marsh', false, 21), p.id);
      const g = fight(run, p.id);
      expect(g.config.conquest!.stage, p.id).toBe(p.stage);
      expect(units(g.world, 0).length, p.id).toBe(5);
      if (p.kind === 'camps') expect(g.world.map.camps, p.id).toHaveLength(3);
      if (p.kind === 'hold') expect(g.world.siege!.total, p.id).toBeGreaterThanOrEqual(5);
      if (p.kind === 'boss' && p.id !== LAST) expect(g.world.players[1]!.relics, p.id).toHaveLength(2);
    }
  });

  it('send a boss\'s extra units again and again, and replay them exactly', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const run = upTo(newRun('horde', false, seed), 'borderkeep');
      const boss = RIVALS[postings(run).borderkeep.rival!].boss!;
      const g = fight(run, 'borderkeep');
      drive(g, () => undefined, 4 + boss.every + 0.1);
      expect(g.world.script['fired.strike0'], boss.notice).toBe(1);
      if (!g.summary) expect(g.world.script['fired.strike1'], boss.notice).toBe(1);
      const again = new Game({ config: structuredClone(g.config), mission: missionFor(g.config), aiFactory: createAi, replay: g.log });
      while (again.world.tick < g.world.tick) again.update(50);
      expect(hashWorld(again.world)).toBe(hashWorld(g.world));
    }
  }, 60000);
});

describe('movement', () => {
  it('two slow units that lean on each other still arrive', () => {
    // This battle used to freeze: two Powderbacks blocked each other at the edge of the map for good.
    const run: ConquestRun = { ...oldRun('horde', false, 1), won: ['redmill'], army: ['flanker', 'flanker', 'royal_guard', 'royal_guard', 'tyrant_rider', 'tyrant_rider'] };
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
