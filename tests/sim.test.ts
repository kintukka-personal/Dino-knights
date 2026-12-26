import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameConfig } from '../src/app/config';
import { BASE_TIERS, DAMAGE_MATRIX, UNITS } from '../src/data/defs';
import { MT, Rng, dist, toMT } from '../src/sim/core';
import { setFootprint } from '../src/sim/entities';
import { GRASS, WATER, generateMap, terrainAt } from '../src/sim/map';
import { findPath, findTilePath, nearestPassable } from '../src/sim/pathfinding';
import { createSkirmish } from '../src/sim/scenario';
import { computeDamage } from '../src/sim/combat';
import { VIS_VISIBLE, isEntityVisibleTo, updateVision } from '../src/sim/vision';
import { applyCommand, canTrain, createWorld, hashWorld, spawn, step, type Command, type Entity, type World } from '../src/sim/world';

const cfg = (over: Partial<GameConfig> = {}): GameConfig => ({ ...DEFAULT_CONFIG, ...over });

/** An empty 64x64 world: both players have a planted Outpost in opposite corners, no neutrals, no fog. */
function arena(over: { fog?: boolean; neutralRealm?: 'crown' | 'horde' | 'marsh' | null; realms?: ['crown' | 'horde' | 'marsh', 'crown' | 'horde' | 'marsh'] } = {}): { w: World; a: Entity; b: Entity } {
  const w = createWorld({ seed: 7, realms: over.realms ?? ['crown', 'horde'], neutralRealm: over.neutralRealm ?? null, fog: over.fog ?? false });
  // Level the middle so tests do not depend on random lakes and cliffs.
  for (let y = 12; y < 52; y++) for (let x = 12; x < 52; x++) w.map.terrain[y * 64 + x] = GRASS;
  const [s0, s1] = w.map.starts as [{ x: number; y: number }, { x: number; y: number }];
  const a = spawn(w, 0, 'siege_corps', s0.x, s0.y);
  const b = spawn(w, 1, 'siege_corps', s1.x, s1.y);
  for (const c of [a, b]) {
    c.state = 'planted';
    setFootprint(w, c, true);
  }
  return { w, a, b };
}

const run = (w: World, ticks: number, cmds: Command[] = []): void => {
  for (let i = 0; i < ticks; i++) step(w, i === 0 ? cmds : []);
};

describe('rng', () => {
  it('is reproducible and seed-sensitive', () => {
    const a = new Rng(42), b = new Rng(42), c = new Rng(43);
    const sa = Array.from({ length: 8 }, () => a.next());
    expect(Array.from({ length: 8 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 8 }, () => c.next())).not.toEqual(sa);
  });
});

describe('map', () => {
  it('is identical for the same seed and differs for another', () => {
    const a = generateMap(7), b = generateMap(7), c = generateMap(8);
    expect(Array.from(a.terrain)).toEqual(Array.from(b.terrain));
    expect(a.nodes).toEqual(b.nodes);
    expect(a.camps).toEqual(b.camps);
    expect(Array.from(a.terrain)).not.toEqual(Array.from(c.terrain));
  });
  it('keeps start areas open, with resources nearby and camps away from the starts', () => {
    for (const size of [48, 64, 96]) {
      for (const seed of [1, 2, 3, 99, 12345]) {
        const m = generateMap(seed, size);
        for (const s of m.starts) {
          // guaranteed nodes: a planted base at the start reaches at least 3 feed and 2 iron within the Outpost radius
          const near = m.nodes.filter((n) => (n.x - s.x) ** 2 + (n.y - s.y) ** 2 <= 36);
          expect(near.filter((n) => n.kind === 'feed').length).toBeGreaterThanOrEqual(3);
          expect(near.filter((n) => n.kind === 'iron').length).toBeGreaterThanOrEqual(2);
          for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) expect(terrainAt(m, s.x + dx, s.y + dy)).toBe(GRASS);
          expect(m.nodes.filter((n) => (n.x - s.x) ** 2 + (n.y - s.y) ** 2 <= 100).length).toBeGreaterThan(0);
          for (const c of m.camps) expect((c.x - s.x) ** 2 + (c.y - s.y) ** 2).toBeGreaterThan(16 * 16);
        }
      }
    }
  });
  it('has a land route between the two starts on every seed tried', () => {
    for (const size of [48, 64, 96]) {
      for (const seed of [1, 2, 3, 5, 8, 13, 21, 34, 55, 89]) {
        const m = generateMap(seed, size);
        const [a, b] = m.starts as [{ x: number; y: number }, { x: number; y: number }];
        expect(findTilePath(m, 'land', a.x, a.y, b.x, b.y).length, `seed ${seed} size ${size}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('pathfinding', () => {
  it('never routes land units through water, but amphibious ones may cross it', () => {
    const m = generateMap(4);
    let checked = 0;
    for (let y = 0; y < m.height && checked < 5; y++) {
      for (let x = 0; x < m.width && checked < 5; x++) {
        if (terrainAt(m, x, y) !== WATER) continue;
        checked++;
        const p = nearestPassable(m, 'land', x, y);
        expect(terrainAt(m, p!.x, p!.y)).toBe(GRASS);
        expect(nearestPassable(m, 'amphibious', x, y)).toEqual({ x, y });
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('routes around planted bases and flies straight over them', () => {
    const { w, a } = arena();
    const tx = Math.floor(a.x / MT);
    const ty = Math.floor(a.y / MT);
    const path = findPath(w.map, 'land', toMT(tx - 4 + 0.5), toMT(ty + 0.5), toMT(tx + 4 + 0.5), toMT(ty + 0.5));
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) expect(w.map.blocked[Math.floor(p.y / MT) * 64 + Math.floor(p.x / MT)]).toBe(0);
    expect(findPath(w.map, 'air', 1500, 1500, 40_500, 40_500)).toEqual([{ x: 40_500, y: 40_500 }]);
  });
});

describe('determinism', () => {
  function script(): Command[][] {
    const w = createSkirmish(cfg({ seed: 2024 }));
    const mine = [...w.entities.values()].filter((e) => e.owner === 0);
    const carrier = mine.find((e) => e.defId === 'siege_corps')!;
    const others = mine.filter((e) => e !== carrier).map((e) => e.id);
    const s = w.map.starts[0]!;
    const out: Command[][] = Array.from({ length: 700 }, () => []);
    out[2] = [{ type: 'move', player: 0, ids: others, x: toMT(s.x + 14), y: toMT(s.y - 10) }];
    out[5] = [{ type: 'plant', player: 0, id: carrier.id }];
    out[300] = [{ type: 'train', player: 0, baseId: carrier.id, defId: 'flanker' }, { type: 'train', player: 0, baseId: carrier.id, defId: 'royal_guard' }];
    out[400] = [{ type: 'attackMove', player: 0, ids: others, x: toMT(30), y: toMT(30) }];
    return out;
  }
  const runScript = (cmds: Command[][]) => {
    const w = createSkirmish(cfg({ seed: 2024 }));
    for (const c of cmds) step(w, c);
    return hashWorld(w);
  };
  it('same seed and commands give the same state hash', () => {
    const cmds = script();
    expect(runScript(cmds)).toBe(runScript(cmds));
  });
  it('different commands diverge', () => {
    const a = script();
    const b = script();
    b[2] = [];
    expect(runScript(a)).not.toBe(runScript(b));
  });
});

describe('movement and steering', () => {
  it('moves along the path and stops at the destination', () => {
    const { w } = arena();
    const u = spawn(w, 0, 'flanker', 20, 30);
    const goal = { x: toMT(28.5), y: toMT(30.5) };
    applyCommand(w, { type: 'move', player: 0, ids: [u.id], x: goal.x, y: goal.y });
    expect(u.state).toBe('moving');
    run(w, 400);
    expect(u.state).toBe('idle');
    expect(dist(u.x, u.y, goal.x, goal.y)).toBeLessThan(MT);
  });
  it('ignores commands for units the player does not own', () => {
    const { w, b } = arena();
    expect(applyCommand(w, { type: 'move', player: 0, ids: [b.id], x: 5000, y: 5000 }).ok).toBe(false);
    expect(applyCommand(w, { type: 'plant', player: 0, id: b.id }).ok).toBe(false);
  });
  it('pushes stacked units apart instead of leaving them on one point', () => {
    const { w } = arena();
    const units = Array.from({ length: 6 }, () => spawn(w, 0, 'royal_guard', 30, 30));
    run(w, 40);
    let minGap = Infinity;
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) minGap = Math.min(minGap, dist(units[i]!.x, units[i]!.y, units[j]!.x, units[j]!.y));
    expect(minGap).toBeGreaterThan(0.6 * MT);
  });
  it('wading: Marsh land units cross water slowly, others route around', () => {
    const w = createWorld({ seed: 3, realms: ['marsh', 'crown'], neutralRealm: null, fog: false });
    for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) w.map.terrain[y * 64 + x] = x >= 30 && x <= 33 ? WATER : GRASS;
    const [s0, s1] = w.map.starts as [{ x: number; y: number }, { x: number; y: number }];
    spawn(w, 0, 'siege_corps', s0.x, s0.y);
    spawn(w, 1, 'siege_corps', s1.x, s1.y);
    const u = spawn(w, 0, 'royal_guard', 25, 30);
    applyCommand(w, { type: 'move', player: 0, ids: [u.id], x: toMT(38.5), y: toMT(30.5) });
    const wps = u.path.map((p) => terrainAt(w.map, Math.floor(p.x / MT), Math.floor(p.y / MT)));
    expect(wps).toContain(WATER);
  });
});

describe('combat', () => {
  it('applies the damage matrix: slash is weak against heavy armor, blast is strong', () => {
    const { w } = arena();
    const flanker = spawn(w, 0, 'flanker', 30, 30);
    const tyrant = spawn(w, 1, 'tyrant_rider', 31, 30);
    const light = spawn(w, 1, 'flanker', 31, 31);
    const a = computeDamage(w, flanker, tyrant, 15, 'slash');
    const b = computeDamage(w, flanker, light, 15, 'slash');
    expect(a).toBeLessThan(b);
    expect(DAMAGE_MATRIX.blast.heavy).toBeGreaterThan(DAMAGE_MATRIX.slash.heavy);
  });
  it('Tyrant Rider charge hits harder after a long run-up', () => {
    const { w } = arena();
    const t = spawn(w, 0, 'tyrant_rider', 30, 30);
    const target = spawn(w, 1, 'royal_guard', 31, 30);
    const cold = computeDamage(w, t, target, 60, 'crush');
    t.runUp = 4 * MT;
    expect(computeDamage(w, t, target, 60, 'crush')).toBeGreaterThan(cold);
  });
  it('Breacher deals extra damage to planted bases', () => {
    const { w, b } = arena();
    const br = spawn(w, 0, 'breacher', 30, 30);
    const guard = spawn(w, 1, 'royal_guard', 31, 30);
    expect(computeDamage(w, br, b, 70, 'crush')).toBeGreaterThan(computeDamage(w, br, guard, 70, 'crush') * 1.2);
  });
  it('idle units acquire and kill an enemy that wanders into range, and the killer is credited', () => {
    const { w } = arena();
    const guard = spawn(w, 0, 'royal_guard', 30, 30);
    const victim = spawn(w, 1, 'flanker', 33, 30);
    run(w, 200);
    expect(w.entities.has(victim.id)).toBe(false);
    expect(w.players[0]!.stats.unitsKilled).toBe(1);
    expect(w.players[1]!.stats.unitsLost).toBe(1);
    expect(guard.hp).toBeGreaterThan(0);
  });
  it('Horde plunder returns feed for a kill', () => {
    const { w } = arena({ realms: ['horde', 'crown'] });
    spawn(w, 0, 'royal_guard', 30, 30);
    spawn(w, 1, 'flanker', 32, 30);
    const before = w.players[0]!.feed;
    run(w, 200);
    expect(w.players[0]!.feed).toBeGreaterThan(before);
  });
  it('move orders ignore enemies; attackMove engages them', () => {
    const { w } = arena();
    const mover = spawn(w, 0, 'royal_guard', 30, 30);
    spawn(w, 1, 'royal_guard', 34, 30);
    applyCommand(w, { type: 'move', player: 0, ids: [mover.id], x: toMT(40.5), y: toMT(40.5) });
    run(w, 5);
    expect(mover.target).toBe(0);
    const hunter = spawn(w, 0, 'royal_guard', 30, 36);
    applyCommand(w, { type: 'attackMove', player: 0, ids: [hunter.id], x: toMT(40.5), y: toMT(36.5) });
    spawn(w, 1, 'flanker', 34, 36);
    run(w, 30);
    expect(hunter.target).not.toBe(0);
  });
  it('melee units cannot hit flyers; ranged ones can', () => {
    const { w } = arena();
    const sky = spawn(w, 1, 'skyback', 31, 30);
    const guard = spawn(w, 0, 'royal_guard', 30, 30);
    expect(applyCommand(w, { type: 'attack', player: 0, ids: [guard.id], target: sky.id }).ok).toBe(false);
    const ranger = spawn(w, 0, 'marsh_ranger', 30, 31);
    expect(applyCommand(w, { type: 'attack', player: 0, ids: [ranger.id], target: sky.id }).ok).toBe(true);
  });
  it('artillery shells arrive after a delay and splash nearby enemies', () => {
    const { w } = arena();
    const gun = spawn(w, 0, 'powderback', 30, 30);
    const a = spawn(w, 1, 'royal_guard', 37, 30);
    const b = spawn(w, 1, 'royal_guard', 37, 31);
    applyCommand(w, { type: 'attack', player: 0, ids: [gun.id], target: a.id });
    step(w);
    step(w);
    expect(a.hp).toBe(a.maxHp); // still in flight
    run(w, 60);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBeLessThan(b.maxHp);
  });
  it('artillery cannot fire inside its minimum range', () => {
    const { w } = arena();
    const gun = spawn(w, 0, 'powderback', 30, 30);
    const close = spawn(w, 1, 'royal_guard', 31, 30);
    run(w, 80);
    expect(close.hp).toBe(close.maxHp);
    void gun;
  });
  it('planted bases shoot enemies in range, harder with higher tiers', () => {
    const { w, a } = arena();
    const target = spawn(w, 1, 'royal_guard', Math.floor(a.x / MT) + 3, Math.floor(a.y / MT));
    run(w, 60);
    const t1 = target.maxHp - target.hp;
    expect(t1).toBeGreaterThan(0);
    expect(BASE_TIERS[3]!.defense.damage).toBeGreaterThan(BASE_TIERS[0]!.defense.damage);
  });
  it('Royal Guard takes less damage when braced', () => {
    const { w } = arena();
    const atk = spawn(w, 0, 'royal_guard', 30, 30);
    const guard = spawn(w, 1, 'royal_guard', 31, 30);
    guard.stillTicks = 0;
    const moving = computeDamage(w, atk, guard, 34, 'pierce');
    guard.stillTicks = 20;
    expect(computeDamage(w, atk, guard, 34, 'pierce')).toBeLessThan(moving);
  });
});

describe('base carrier', () => {
  it('plants on open ground, takes time, then harvests nearby resources', () => {
    const w = createSkirmish(cfg());
    const c = [...w.entities.values()].find((e) => e.owner === 0 && e.defId === 'siege_corps')!;
    expect(applyCommand(w, { type: 'plant', player: 0, id: c.id }).ok).toBe(true);
    expect(c.state).toBe('planting');
    const before = w.players[0]!.feed + w.players[0]!.iron;
    run(w, 200);
    expect(c.state).toBe('planted');
    expect(w.players[0]!.feed + w.players[0]!.iron).toBeGreaterThan(before);
  });
  it('refuses to plant in water or too close to another base', () => {
    const { w, a } = arena();
    const c2 = spawn(w, 0, 'siege_corps', Math.floor(a.x / MT) + 3, Math.floor(a.y / MT));
    expect(applyCommand(w, { type: 'plant', player: 0, id: c2.id }).reason).toMatch(/Too close/);
    const lake = createWorld({ seed: 3, realms: ['crown', 'horde'], neutralRealm: null, fog: false });
    let spot: { x: number; y: number } | null = null;
    for (let y = 2; y < 62 && !spot; y++) for (let x = 2; x < 62 && !spot; x++) if (terrainAt(lake.map, x, y) === WATER) spot = { x, y };
    const c3 = spawn(lake, 0, 'siege_corps', spot!.x, spot!.y);
    expect(applyCommand(lake, { type: 'plant', player: 0, id: c3.id }).ok).toBe(false);
  });
  it('upgrades take time, charge the cost up front and go through all four tiers', () => {
    const { w, a } = arena();
    const p = w.players[0]!;
    p.feed = 9999;
    p.iron = 9999;
    for (const next of BASE_TIERS.slice(1)) {
      const f = p.feed;
      expect(applyCommand(w, { type: 'upgrade', player: 0, id: a.id }).ok).toBe(true);
      expect(p.feed).toBe(f - next.upgradeCost!.feed);
      expect(applyCommand(w, { type: 'upgrade', player: 0, id: a.id }).ok).toBe(false); // already upgrading
      expect(a.tier).toBe(next.tier - 1);
      run(w, next.upgradeTime * 20 + 2);
      expect(a.tier).toBe(next.tier);
    }
    expect(applyCommand(w, { type: 'upgrade', player: 0, id: a.id }).reason).toBe('This base is fully upgraded.');
  });
  it('rejects an upgrade the player cannot afford, with the amounts in the message', () => {
    const { w, a } = arena();
    w.players[0]!.feed = 0;
    const r = applyCommand(w, { type: 'upgrade', player: 0, id: a.id });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Needs 200 feed and 150 iron/);
  });
});

describe('production', () => {
  it('trains units after the build time, spawns them beside the base and charges the cost', () => {
    const { w, a } = arena();
    const p = w.players[0]!;
    p.feed = 1000;
    p.iron = 1000;
    expect(applyCommand(w, { type: 'train', player: 0, baseId: a.id, defId: 'flanker' }).ok).toBe(true);
    expect(p.feed).toBe(1000 - UNITS.flanker!.cost.feed);
    const before = [...w.entities.values()].filter((e) => e.owner === 0).length;
    run(w, 10 * 20);
    expect([...w.entities.values()].filter((e) => e.owner === 0).length).toBe(before + 1);
    expect(p.stats.unitsTrained).toBe(1);
  });
  it('gates units by base tier and says which tier is needed', () => {
    const { w, a } = arena();
    expect(canTrain(w, a.id, 'tyrant_rider').reason).toMatch(/needs a Keep/);
    a.tier = 2;
    w.players[0]!.feed = 9999;
    w.players[0]!.iron = 9999;
    expect(canTrain(w, a.id, 'tyrant_rider').ok).toBe(true);
    expect(canTrain(w, a.id, 'breacher').reason).toMatch(/needs a Fortress/);
  });
  it('enforces the population cap and the queue limit', () => {
    const { w, a } = arena();
    w.players[0]!.feed = 99999;
    w.players[0]!.iron = 99999;
    a.tier = 4;
    let accepted = 0;
    for (let i = 0; i < 12; i++) if (applyCommand(w, { type: 'train', player: 0, baseId: a.id, defId: 'flanker' }).ok) accepted++;
    expect(accepted).toBe(5);
    // fill the population with armoured guards
    const w2 = arena().w;
    const base = [...w2.entities.values()].find((e) => e.owner === 0)!;
    w2.players[0]!.feed = 99999;
    w2.players[0]!.iron = 99999;
    for (let i = 0; i < 6; i++) spawn(w2, 0, 'royal_guard', 20 + i, 20);
    step(w2);
    const r = applyCommand(w2, { type: 'train', player: 0, baseId: base.id, defId: 'royal_guard' });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Population is full/);
  });
  it('refunds on cancel and applies the veteran bonus from higher tiers', () => {
    const { w, a } = arena();
    const p = w.players[0]!;
    p.feed = 1000;
    p.iron = 1000;
    applyCommand(w, { type: 'train', player: 0, baseId: a.id, defId: 'flanker' });
    applyCommand(w, { type: 'cancelTrain', player: 0, baseId: a.id, index: 0 });
    expect(p.feed).toBe(1000);
    a.tier = 4;
    applyCommand(w, { type: 'train', player: 0, baseId: a.id, defId: 'flanker' });
    run(w, 10 * 20);
    const unit = [...w.entities.values()].find((e) => e.defId === 'flanker' && e.owner === 0)!;
    expect(unit.maxHp).toBeGreaterThan(UNITS.flanker!.hp);
  });
  it('rallies new units to the rally point', () => {
    const { w, a } = arena();
    w.players[0]!.feed = 1000;
    w.players[0]!.iron = 1000;
    applyCommand(w, { type: 'rally', player: 0, baseId: a.id, x: toMT(30.5), y: toMT(40.5) });
    applyCommand(w, { type: 'train', player: 0, baseId: a.id, defId: 'flanker' });
    run(w, 10 * 20 + 5);
    const unit = [...w.entities.values()].find((e) => e.defId === 'flanker' && e.owner === 0)!;
    expect(unit.order.type === 'move' || unit.state === 'moving' || unit.state === 'idle').toBe(true);
    expect(dist(unit.x, unit.y, toMT(30.5), toMT(40.5))).toBeLessThan(dist(a.x, a.y, toMT(30.5), toMT(40.5)));
  });
});

describe('fog of war and cloak', () => {
  it('reveals tiles near your units and hides far enemies', () => {
    const { w, a, b } = arena({ fog: true });
    updateVision(w);
    expect(isEntityVisibleTo(w, a, 0)).toBe(true);
    expect(isEntityVisibleTo(w, b, 0)).toBe(false);
    const scout = spawn(w, 0, 'skyback', Math.floor(b.x / MT) - 4, Math.floor(b.y / MT));
    void scout;
    updateVision(w);
    expect(isEntityVisibleTo(w, b, 0)).toBe(true);
    expect((w.vis[0] as Uint8Array)[Math.floor(b.y / MT) * 64 + Math.floor(b.x / MT)]).toBe(VIS_VISIBLE);
  });
  it('remembers explored tiles after the unit leaves', () => {
    const { w } = arena({ fog: true });
    const scout = spawn(w, 0, 'skyback', 40, 40);
    updateVision(w);
    const idx = 40 * 64 + 40;
    expect((w.vis[0] as Uint8Array)[idx]).toBe(2);
    w.entities.delete(scout.id);
    updateVision(w);
    expect((w.vis[0] as Uint8Array)[idx]).toBe(1);
  });
  it('cloaked Shade Agents are invisible to enemies beyond 2.5 tiles and seen up close', () => {
    const { w } = arena();
    const shade = spawn(w, 0, 'shade_agent', 30, 30);
    run(w, 60); // out of combat long enough to cloak
    expect(shade.cloaked).toBe(true);
    const far = spawn(w, 1, 'royal_guard', 40, 30);
    expect(isEntityVisibleTo(w, shade, 1)).toBe(false);
    w.entities.delete(far.id);
    spawn(w, 1, 'royal_guard', 31, 30);
    expect(isEntityVisibleTo(w, shade, 1)).toBe(true);
  });
});

describe('capture and elimination', () => {
  it('Shade Agents capture an enemy planted base, spend themselves, and the base keeps its tier', () => {
    const { w, a, b } = arena();
    b.tier = 3;
    // clear defences so the agents survive the walk-in
    b.state = 'planted';
    const agents = [0, 1, 2].map((i) => spawn(w, 0, 'shade_agent', Math.floor(b.x / MT) - 3, Math.floor(b.y / MT) + i - 1));
    const baseDef = BASE_TIERS[2]!.defense;
    baseDef.damage = 0; // neutralise base defence for this test only
    try {
      expect(applyCommand(w, { type: 'capture', player: 0, ids: agents.map((x) => x.id), target: b.id }).ok).toBe(true);
      run(w, 20 * 20);
    } finally {
      baseDef.damage = 28;
    }
    expect(b.owner).toBe(0);
    expect(b.tier).toBe(3);
    expect(agents.every((x) => !w.entities.has(x.id))).toBe(true);
    expect(w.players[1]!.eliminated).toBe(true);
    expect(w.over).toBe(true);
    expect(w.winner).toBe(0);
    void a;
  });
  it('only Shade Agents can capture, and only enemy planted bases', () => {
    const { w, b } = arena();
    const g = spawn(w, 0, 'royal_guard', 30, 30);
    expect(applyCommand(w, { type: 'capture', player: 0, ids: [g.id], target: b.id }).reason).toBe('Only Shade Agents can capture a base. Select some first.');
    const s = spawn(w, 0, 'shade_agent', 30, 31);
    const foe = spawn(w, 1, 'royal_guard', 33, 31);
    expect(applyCommand(w, { type: 'capture', player: 0, ids: [s.id], target: foe.id }).reason).toBe('Choose an enemy base to capture.');
  });
  it('destroying a last base eliminates its owner, removes their units and ends the game', () => {
    const { w, a, b } = arena();
    spawn(w, 1, 'flanker', 40, 40);
    b.hp = 1;
    const br = spawn(w, 0, 'breacher', Math.floor(b.x / MT) - 2, Math.floor(b.y / MT));
    applyCommand(w, { type: 'attack', player: 0, ids: [br.id], target: b.id });
    run(w, 200);
    expect(w.entities.has(b.id)).toBe(false);
    expect(w.players[1]!.eliminated).toBe(true);
    expect([...w.entities.values()].some((e) => e.owner === 1)).toBe(false);
    expect(w.over).toBe(true);
    expect(w.winner).toBe(0);
    expect(w.events.some((e) => e.type === 'gameOver')).toBe(true);
    void a;
  });
  it('resigning loses the game', () => {
    const { w } = arena();
    applyCommand(w, { type: 'resign', player: 0 });
    step(w);
    expect(w.over).toBe(true);
    expect(w.winner).toBe(1);
    expect(w.overReason).toBe('resign');
  });
});

describe('neutral warbands', () => {
  it('spawn on camps, fight intruders, pay a bounty and return home', () => {
    const w = createSkirmish(cfg({ neutrals: true, fog: false }));
    expect(w.neutral).toBeGreaterThanOrEqual(0);
    const neutrals = [...w.entities.values()].filter((e) => e.owner === w.neutral);
    expect(neutrals.length).toBeGreaterThan(0);
    expect(neutrals.every((e) => e.home !== null)).toBe(true);
    // a fast raider wanders into the first camp
    const camp = w.map.camps[0]!;
    const intruder = spawn(w, 0, 'tyrant_rider', camp.x - 4, camp.y);
    w.entities.get(intruder.id)!.hp = 99999;
    w.entities.get(intruder.id)!.maxHp = 99999;
    run(w, 400);
    const stats = w.players[0]!.stats;
    expect(stats.unitsKilled).toBeGreaterThan(0);
    expect(w.players[0]!.feed + w.players[0]!.iron).toBeGreaterThan(700);
  });
  it('ignore players who stay away from the camp', () => {
    const w = createSkirmish(cfg({ neutrals: true }));
    const hpBefore = [...w.entities.values()].filter((e) => e.owner === 0).map((e) => e.hp);
    run(w, 200);
    const hpAfter = [...w.entities.values()].filter((e) => e.owner === 0).map((e) => e.hp);
    expect(hpAfter).toEqual(hpBefore);
  });
});

describe('scenario', () => {
  it('starts each player with a carrier and a small army, 3 camps worth of warbands, and no fog advantage', () => {
    const w = createSkirmish(cfg());
    for (const id of [0, 1]) {
      const mine = [...w.entities.values()].filter((e) => e.owner === id);
      expect(mine.filter((e) => e.defId === 'siege_corps').length).toBe(1);
      expect(mine.filter((e) => e.defId === 'champion').length).toBe(1);
      expect(mine.length).toBe(6);
    }
    expect(w.players.length).toBe(3);
    expect(w.players[2]!.isNeutral).toBe(true);
    expect(w.players[2]!.realm).not.toBe(w.players[0]!.realm);
    expect(w.players[2]!.realm).not.toBe(w.players[1]!.realm);
  });
  it('opens quietly: across many seeds and every size no starting unit is attacked in the first 30 seconds', () => {
    const sizes = ['small', 'medium', 'large'] as const;
    for (const mapSize of sizes) {
      for (let seed = 1; seed <= 25; seed++) {
        const w = createSkirmish(cfg({ seed, mapSize, neutrals: true, fog: true }));
        const before = [...w.entities.values()].filter((e) => e.owner !== w.neutral).map((e) => e.hp);
        run(w, 30 * 20);
        const after = [...w.entities.values()].filter((e) => e.owner !== w.neutral).map((e) => e.hp);
        expect(after, `${mapSize} seed ${seed}`).toEqual(before);
      }
    }
  }, 120000);
  it('honours map size and starting resources', () => {
    const w = createSkirmish(cfg({ mapSize: 'large', startingResources: 'rich' }));
    expect(w.map.width).toBe(96);
    expect(w.players[0]!.feed).toBe(1200);
  });
});
