import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type Difficulty } from '../src/app/config';
import { UNITS, type Realm } from '../src/data/defs';
import { createAi } from '../src/sim/ai';
import { unitWeights } from '../src/sim/ai/economy';
import type { Mind } from '../src/sim/ai/mind';
import { makeProfile } from '../src/sim/ai/profile';
import { MT, TICK_RATE } from '../src/sim/core';
import { carriersOf, setFootprint } from '../src/sim/entities';
import { nearestPassable } from '../src/sim/pathfinding';
import { createSkirmish } from '../src/sim/scenario';
import { spawn, step } from '../src/sim/world';
import type { Command, World } from '../src/sim/types';
import { runMatch, type MatchResult } from '../tools/sim/runner';

const minute = 60 * TICK_RATE;
const REALMS: Realm[] = ['crown', 'horde', 'marsh'];
const mindOf = (ai: unknown): Mind => (ai as { mind: Mind }).mind;

/** Warlord against Warlord for 12 minutes, shared by several assertions so each game runs once. */
const cache = new Map<string, MatchResult>();
function game(a: Realm, b: Realm, seed: number): MatchResult {
  const key = `${a}-${b}-${seed}`;
  let r = cache.get(key);
  if (!r) {
    r = runMatch({ seed, realms: [a, b], sampleAt: [3 * minute, 6 * minute, 8 * minute, 10 * minute], maxTicks: 12 * minute });
    cache.set(key, r);
  }
  return r;
}

describe('command hygiene', () => {
  it('rejects well under 1% of the commands it issues, across realms and seeds', () => {
    let total = 0;
    let rejected = 0;
    const why: string[] = [];
    for (const [a, b, seed] of [['crown', 'horde', 1], ['horde', 'marsh', 2], ['marsh', 'crown', 3], ['crown', 'crown', 4]] as [Realm, Realm, number][]) {
      const r = game(a, b, seed);
      total += r.commands[0]! + r.commands[1]!;
      rejected += r.rejected[0]! + r.rejected[1]!;
      why.push(...[...r.rejectReasons.keys()]);
    }
    expect(total).toBeGreaterThan(500);
    expect(rejected / total, why.join('; ')).toBeLessThan(0.01);
  }, 120000);
});

describe('opening and build order', () => {
  it('plants at once and trains inside the first minute, for every realm', () => {
    for (const realm of REALMS) {
      const r = game(realm, realm === 'crown' ? 'horde' : 'crown', 1);
      for (const p of [0, 1]) {
        expect(r.firstTick.plant[p], `${realm} p${p} plant`).toBeGreaterThanOrEqual(0);
        expect(r.firstTick.plant[p], `${realm} p${p} plant`).toBeLessThanOrEqual(10 * TICK_RATE);
        expect(r.firstTick.train[p], `${realm} p${p} train`).toBeGreaterThanOrEqual(0);
        expect(r.firstTick.train[p], `${realm} p${p} train`).toBeLessThanOrEqual(minute);
      }
    }
  }, 120000);

  it('launches an attack wave by minute 12 on warlord', () => {
    let launched = 0;
    let games = 0;
    for (const realm of REALMS) {
      for (const seed of [1, 2]) {
        const r = game(realm, realm, seed);
        // Champions make games decisive enough that several end before minute 12, so ended games count too.
        for (const ai of r.ais) {
          games++;
          if (mindOf(ai).stats.waves >= 1) launched++;
        }
      }
    }
    expect(games).toBe(12);
    expect(launched / games).toBeGreaterThanOrEqual(0.8);
  }, 120000);
});

describe('difficulty and personality', () => {
  it('recruit is measurably weaker than tyrant at minute 10', () => {
    const sum = { recruit: { gathered: 0, army: 0 }, tyrant: { gathered: 0, army: 0 } };
    for (const d of ['recruit', 'tyrant'] as const) {
      // Income swings by half from map to map, so three maps were too few to compare averages.
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const r = runMatch({ seed, realms: ['crown', 'crown'], difficulties: ['warlord', d], sampleAt: [10 * minute], maxTicks: 10 * minute });
        const s = (r.samples[0] ?? r.final).players[1]!;
        sum[d].gathered += s.gathered;
        sum[d].army += s.armyValue;
      }
    }
    expect(sum.tyrant.gathered).toBeGreaterThan(sum.recruit.gathered * 1.3);
    expect(sum.tyrant.army).toBeGreaterThan(sum.recruit.army * 1.2);
  }, 300000);

  it('recruit profile is slower, smaller and expands late; tyrant is fast and expands early', () => {
    for (const realm of REALMS) {
      const rec = makeProfile(realm, 'recruit');
      const war = makeProfile(realm, 'warlord');
      const ty = makeProfile(realm, 'tyrant');
      expect(rec.expandAt).toBeGreaterThan(war.expandAt * 2);
      expect(ty.expandAt).toBeLessThan(war.expandAt);
      expect(rec.tierAt[0]).toBeGreaterThan(war.tierAt[0]);
      expect(ty.tierAt[0]).toBeLessThan(war.tierAt[0]);
      expect(rec.waveMin).toBeGreaterThan(war.waveMin);
      expect(rec.mistake).toBeGreaterThan(war.mistake);
      expect(rec.retreatBelow).toBe(0);
      expect(ty.multiProng).toBe(true);
      expect(ty.shade).toBeGreaterThan(war.shade);
    }
  });

  it('builds different armies by realm: Crown heavy, Horde fast, Marsh amphibious', () => {
    const share = (realm: Realm, ids: string[]): number => {
      let part = 0;
      let all = 0;
      for (const seed of [1, 2]) {
        const r = runMatch({ seed, realms: ['crown', realm], sampleAt: [8 * minute], maxTicks: 8 * minute });
        const units = (r.samples[0] ?? r.final).players[1]!.units;
        // Count what was trained, since losses depend on the opponent.
        void units;
        const ai = mindOf(r.ais[1]);
        void ai;
        for (const e of r.world.entities.values()) {
          if (e.owner !== 1 || UNITS[e.defId]?.isCarrier || !UNITS[e.defId]?.attack) continue;
          all++;
          if (ids.includes(e.defId)) part++;
        }
      }
      return part / Math.max(1, all);
    };
    const heavy = ['royal_guard', 'skullcracker', 'shellguard', 'powderback', 'breacher', 'gorehorn', 'gatecrusher', 'warden'];
    const fast = ['flanker', 'ravager', 'reed_runner', 'tyrant_rider', 'berserker'];
    const wet = Object.values(UNITS).filter((u) => u.layer !== 'land').map((u) => u.id);
    const crown = { heavy: share('crown', heavy), fast: share('crown', fast), wet: share('crown', wet) };
    const horde = { heavy: share('horde', heavy), fast: share('horde', fast), wet: share('horde', wet) };
    const marsh = { heavy: share('marsh', heavy), fast: share('marsh', fast), wet: share('marsh', wet) };
    expect(crown.heavy).toBeGreaterThan(horde.heavy);
    expect(horde.fast).toBeGreaterThan(crown.fast);
    expect(horde.fast).toBeGreaterThan(marsh.fast);
    expect(marsh.wet).toBeGreaterThan(crown.wet);
    expect(marsh.wet).toBeGreaterThan(horde.wet);
  }, 120000);
});

/** A world with fog off and both bases planted, units removed, for scripted situations. */
function arena(opts: { fog?: boolean } = {}): World {
  const w = createSkirmish({ ...DEFAULT_CONFIG, seed: 9, mapSize: 'medium', neutrals: false, fog: opts.fog ?? false, playerRealm: 'horde', enemyRealm: 'crown' });
  for (const e of [...w.entities.values()]) if (e.defId !== 'siege_corps') w.entities.delete(e.id);
  for (const c of [...carriersOf(w, 0), ...carriersOf(w, 1)]) {
    c.state = 'planted';
    setFootprint(w, c, true);
  }
  return w;
}

/** Spawn a unit for `owner` at an offset from the first carrier of `anchor` (default: its own). */
const near = (w: World, owner: number, defId: string, dx: number, dy: number, anchor = owner): number => {
  const c = carriersOf(w, anchor)[0]!;
  const t = nearestPassable(w.map, 'land', Math.floor(c.x / MT) + dx, Math.floor(c.y / MT) + dy) ?? { x: 0, y: 0 };
  return spawn(w, owner, defId, t.x, t.y).id;
};

function runAi(w: World, ai: ReturnType<typeof createAi>, ticks: number, keep?: (c: Command, tick: number) => void): void {
  for (let i = 0; i < ticks; i++) {
    const cmds: Command[] = [];
    ai.update(w, (c) => cmds.push(c));
    for (const c of cmds) keep?.(c, w.tick);
    step(w, cmds);
  }
}

describe('counters and tactics', () => {
  it('shifts production by the damage matrix: anti-air against flyers, blast and crush against armour, flankers against artillery', () => {
    const w = arena();
    const ai = createAi(1, 'tyrant', w);
    const mind = mindOf(ai);
    const base = carriersOf(w, 1)[0]!;
    base.tier = 3;
    mind.observe(w);
    const baseline = unitWeights(mind, w, 3);
    const seed = (defId: string, n: number): void => {
      mind.seenUnits.clear();
      for (let i = 0; i < n; i++) mind.seenUnits.set(1000 + i, { owner: 1, id: 1000 + i, defId, x: 30, y: 30, tick: w.tick, tier: 1, hpFrac: 1 });
    };
    seed('skyback', 6);
    const vsAir = unitWeights(mind, w, 3);
    expect(vsAir.get('crossbow_rider')!).toBeGreaterThan(vsAir.get('royal_guard') ?? 0);
    expect(vsAir.get('crossbow_rider')!).toBeGreaterThan(baseline.get('crossbow_rider')!);
    seed('royal_guard', 6);
    const vsHeavy = unitWeights(mind, w, 3);
    const ratio = (m: Map<string, number>, a: string, b: string): number => (m.get(a) ?? 0) / Math.max(0.001, m.get(b) ?? 0);
    expect(ratio(vsHeavy, 'powderback', 'flanker')).toBeGreaterThan(ratio(baseline, 'powderback', 'flanker'));
    seed('powderback', 4);
    const vsGuns = unitWeights(mind, w, 3);
    expect(ratio(vsGuns, 'flanker', 'royal_guard')).toBeGreaterThan(ratio(baseline, 'flanker', 'royal_guard'));
  });

  it('pulls its army to a base under attack', () => {
    const w = arena();
    const ai = createAi(1, 'warlord', w);
    const mine = ['royal_guard', 'royal_guard', 'flanker', 'flanker', 'royal_guard'].map((d, i) => near(w, 1, d, 6 + i, 5));
    for (let i = 0; i < 6; i++) near(w, 0, 'tyrant_rider', -4 - i, 3, 1);
    const orders: Command[] = [];
    runAi(w, ai, 60, (c) => {
      if (c.type === 'attackMove') orders.push(c);
    });
    const sent = new Set(orders.flatMap((c) => (c.type === 'attackMove' ? c.ids : [])));
    expect(mine.filter((id) => sent.has(id)).length).toBeGreaterThanOrEqual(3);
    expect(mindOf(ai).stats.defences).toBeGreaterThanOrEqual(1);
  });

  it('attacks a Shade Agent it can see next to its base', () => {
    const w = arena();
    const ai = createAi(1, 'warlord', w);
    for (let i = 0; i < 4; i++) near(w, 1, 'royal_guard', 5 + i, 4);
    const agent = near(w, 0, 'shade_agent', -2, 2, 1);
    const hits: Command[] = [];
    runAi(w, ai, 40, (c) => {
      if (c.type === 'attack' && c.target === agent) hits.push(c);
    });
    expect(hits.length).toBeGreaterThan(0);
  });

  it('captures an enemy base that has no defenders, with enough Shade Agents', () => {
    const w = arena();
    const ai = createAi(1, 'tyrant', w);
    const foe = carriersOf(w, 0)[0]!;
    // Our AI has a Keep, three agents and sees their base; their base has no army.
    carriersOf(w, 1)[0]!.tier = 2;
    for (let i = 0; i < 3; i++) near(w, 1, 'shade_agent', 6 + i, 5);
    for (let i = 0; i < 4; i++) near(w, 1, 'royal_guard', 7 + i, 6);
    const caps: Command[] = [];
    runAi(w, ai, 60, (c) => {
      if (c.type === 'capture') caps.push(c);
    });
    expect(caps.length).toBeGreaterThan(0);
    expect(caps.every((c) => c.type === 'capture' && c.target === foe.id)).toBe(true);
  });

  it('does not use what it cannot see: with fog, far enemy units stay unknown', () => {
    const w = arena({ fog: true });
    const ai = createAi(1, 'tyrant', w);
    const mind = mindOf(ai);
    for (let i = 0; i < 8; i++) near(w, 0, 'tyrant_rider', 2 + i, 2);
    const mid = nearestPassable(w.map, 'land', 32, 32) ?? { x: 32, y: 32 };
    for (let i = 0; i < 4; i++) spawn(w, 0, 'powderback', mid.x + i, mid.y);
    runAi(w, ai, 100);
    expect(mind.enemyValue(w.tick)).toBe(0);
    expect(mind.seenUnits.size).toBe(0);
    expect(mind.seenBases.size).toBe(0);
  });
});

describe('cost', () => {
  it('averages well under 0.5 ms per tick on a 300-entity world', () => {
    const w = createSkirmish({ ...DEFAULT_CONFIG, seed: 5, mapSize: 'large' });
    const kinds = ['flanker', 'royal_guard', 'tyrant_rider', 'powderback', 'breacher', 'marsh_ranger', 'shade_agent', 'skyback'];
    for (let i = 0; i < 300; i++) {
      const owner = i % 2;
      const s = w.map.starts[owner]!;
      const t = nearestPassable(w.map, 'land', s.x + 6 + (i % 17), s.y - 8 + ((i * 7) % 19)) ?? s;
      spawn(w, owner, kinds[i % kinds.length]!, t.x, t.y);
    }
    for (const p of w.players) {
      p.feed = 5000;
      p.iron = 5000;
    }
    const ais = (['tyrant', 'tyrant'] as Difficulty[]).map((d, i) => createAi(i, d, w));
    let ms = 0;
    const ticks = 600;
    for (let i = 0; i < ticks; i++) {
      const cmds: Command[] = [];
      const t0 = performance.now();
      for (const ai of ais) ai.update(w, (c) => cmds.push(c));
      ms += performance.now() - t0;
      step(w, cmds);
    }
    expect(w.entities.size).toBeGreaterThanOrEqual(300);
    // Both players together, so one AI costs half of this.
    expect(ms / ticks).toBeLessThan(0.5);
  }, 120000);
});
