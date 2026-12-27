// Every realm trains its own units: the same nine jobs, plus one unit nobody else has.
import { describe, expect, it } from 'vitest';
import { collect, emptyProgress, sanitizeProgress } from '../src/app/progress';
import { newRun, PACKS, packText } from '../src/conquest/run';
import { counterpart, FIRST_ROSTER, isRanged, realmsOf, ROSTER, UNITS, UNIT_ORDER, type Realm } from '../src/data/defs';
import { TICK_RATE } from '../src/sim/core';
import { nameUnits, rosterOf, unitFor } from '../src/sim/entities';
import { GRASS } from '../src/sim/map';
import { createWorld, spawn, step, type World } from '../src/sim/world';
import { matchups } from '../src/ui/screens/derive';

const REALMS: Realm[] = ['crown', 'horde', 'marsh'];
const field = (realms: Realm[], roster: 1 | 2 = 2): World => {
  const w = createWorld({ seed: 7, realms, neutralRealm: null, fog: false, roster });
  w.entities.clear();
  w.map.terrain.fill(GRASS);
  realms.forEach((_, i) => spawn(w, i, 'siege_corps', 6 + i * 50, 58));
  return w;
};
const run = (w: World, seconds: number): void => {
  for (let i = 0; i < seconds * TICK_RATE; i++) step(w, []);
};

describe('realm rosters', () => {
  it('puts the same class on the same key in every realm', () => {
    for (let i = 0; i < 10; i++) expect(new Set(REALMS.map((r) => UNITS[ROSTER[r][i] as string]?.cls)).size).toBe(1);
  });

  it('gives each realm one special unit, and keeps the River Reaper in the Marsh', () => {
    for (const r of REALMS) expect(ROSTER[r].filter((id) => UNITS[id]?.cls === 'special').flatMap(realmsOf)).toEqual([r]);
    expect(realmsOf('river_reaper')).toEqual(['marsh']);
    expect(UNIT_ORDER).toHaveLength(22);
  });

  it('swaps a unit for the one that does its job in another realm', () => {
    expect(counterpart('flanker', 'marsh')).toBe('reed_runner');
    expect(counterpart('gatecrusher', 'horde')).toBe('gorehorn');
    expect(counterpart('tyrant_rider', 'horde')).toBe('tyrant_rider');
    expect(counterpart('champion', 'marsh')).toBe('champion');
  });

  it('keeps the shared roster for battles saved before realms had their own', () => {
    const old = field(['marsh', 'horde'], 1);
    expect(rosterOf(old, 0)).toEqual(FIRST_ROSTER);
    expect(unitFor(old, 0, 'flanker')).toBe('flanker');
    const now = field(['marsh', 'horde']);
    expect(rosterOf(now, 0)).toEqual(ROSTER.marsh);
    expect(nameUnits(now, 0, 'Train {breacher}s.')).toBe('Train Gatecrushers.');
    expect(nameUnits(now, 1, 'Train {breacher}s.')).toBe('Train Gorehorns.');
  });

  it('names Conquest troops after the units the realm really gets', () => {
    const pack = (id: string) => PACKS.find((p) => p.id === id)!;
    expect(packText(newRun('marsh', false, 1), pack('flankers')).name).toBe('Four Reed Runners');
    expect(packText(newRun('horde', false, 1), pack('reapers')).name).toBe('Two Berserkers');
    expect(packText(newRun('crown', false, 1), pack('guns')).name).toBe('Two Powderbacks');
  });
});

describe('new traits', () => {
  it('heals an army near a Mender, and nobody far away', () => {
    const w = field(['marsh', 'horde']);
    spawn(w, 0, 'mender', 20, 20);
    const near = spawn(w, 0, 'shellguard', 22, 20);
    const far = spawn(w, 0, 'shellguard', 32, 20);
    near.hp = far.hp = 100;
    run(w, 5);
    expect(near.hp).toBeGreaterThanOrEqual(124);
    expect(far.hp).toBe(100);
  });

  it('slows what a Skullcracker hits', () => {
    const w = field(['horde', 'crown']);
    spawn(w, 0, 'skullcracker', 20, 20);
    const foe = spawn(w, 1, 'royal_guard', 21, 20);
    run(w, 1);
    expect(foe.miredUntil).toBeGreaterThan(w.tick - TICK_RATE);
  });

  it('shelters units near a Warden', () => {
    const lost = (warden: boolean): number => {
      const w = field(['crown', 'horde']);
      const guard = spawn(w, 0, 'flanker', 20, 20);
      guard.maxHp = guard.hp = 5000;
      if (warden) spawn(w, 0, 'warden', 17, 20);
      const foe = spawn(w, 1, 'powderback', 26, 20);
      foe.maxHp = foe.hp = 1e6;
      for (let i = 0; i < 12 * TICK_RATE && guard.hp === 5000; i++) step(w, []);
      return 5000 - guard.hp;
    };
    expect(lost(true)).toBeLessThan(lost(false));
    expect(lost(true)).toBeGreaterThan(0);
  });
});

describe('the Codex', () => {
  it('calls a unit ranged only when it shoots', () => {
    expect(UNIT_ORDER.filter((id) => isRanged(UNITS[id]!)).sort()).toEqual(['crossbow_rider', 'marsh_ranger', 'mender', 'powderback', 'venom_spitter']);
  });

  it('only sets a unit against enemies it can meet', () => {
    for (const r of REALMS) for (const id of ROSTER[r]) {
      const { good, bad } = matchups(UNITS[id]!, r);
      for (const u of [...good, ...bad]) expect(realmsOf(u.id).some((x) => x !== r), `${id} and ${u.id}`).toBe(true);
      expect(good.filter((u) => bad.includes(u))).toEqual([]);
    }
  });

  it('remembers relics and decrees once, and drops names it does not know', () => {
    const p = collect(emptyProgress(), { relics: ['horn'], decrees: ['oath'] });
    expect(collect(p, { relics: ['horn'] })).toBe(p);
    expect(collect(p, { relics: ['horn', 'egg'] }).relics).toEqual(['horn', 'egg']);
    const back = sanitizeProgress(JSON.parse(JSON.stringify({ ...p, relics: ['horn', 'nonsense', 'horn'] })));
    expect(back.relics).toEqual(['horn']);
    expect(back.decrees).toEqual(['oath']);
    expect(sanitizeProgress({}).relics).toEqual([]);
  });
});
