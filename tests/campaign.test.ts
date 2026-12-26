import { describe, expect, it } from 'vitest';
import { MISSIONS, missionById } from '../src/campaign/missions';
import type { Mission } from '../src/campaign/types';
import { Game } from '../src/game';
import { MT, TICK_RATE } from '../src/sim/core';
import { carriersOf } from '../src/sim/entities';
import { championOf } from '../src/sim/champion';
import { createAi } from '../src/sim/ai';
import { createSkirmish } from '../src/sim/scenario';
import { DEFAULT_CONFIG } from '../src/app/config';
import type { Entity, World } from '../src/sim/types';
import { AFTER, BEFORE, CHAPTERS, SECOND, storyText } from '../src/campaign/story';
import { NO_RUN } from '../src/campaign/run';

const units = (w: World, owner: number, defId?: string): Entity[] =>
  [...w.entities.values()].filter((e) => e.owner === owner && !(e.defId === 'siege_corps') && (!defId || e.defId === defId));

function newGame(mission: Mission, withAi: boolean): Game {
  return new Game({ mission, aiFactory: withAi ? createAi : undefined });
}

/** Run one tick at a time: Game.update(50) is exactly one fixed step. */
function drive(game: Game, script: (g: Game) => void, maxTicks: number): void {
  while (!game.summary && game.world.tick < maxTicks) {
    script(game);
    game.update(50);
  }
}

const base = (g: Game): Entity => carriersOf(g.world, 0)[0] as Entity;

describe('mission data', () => {
  it('has twelve missions in four chapters with text, hints and objectives, found by id', () => {
    expect(MISSIONS.map((m) => m.id)).toEqual(CHAPTERS.flatMap((c) => c.missions));
    expect([MISSIONS.length, CHAPTERS.length]).toEqual([12, 4]);
    for (const m of MISSIONS) {
      expect(missionById(m.id)).toBe(m);
      expect(m.intro.length).toBeGreaterThanOrEqual(2);
      expect(m.outro.length).toBeGreaterThan(20);
      expect(m.hints.length).toBeGreaterThan(1);
      expect(m.objectives.filter((o) => !o.optional).length).toBeGreaterThan(0);
      // Every mission can award three stars: a win, a par time and a bonus.
      expect(m.par).toBeGreaterThan(0);
      expect(m.objectives.some((o) => o.optional)).toBe(true);
    }
    expect(missionById('nope')).toBeUndefined();
  });

  it('follows the voice rules in docs/VOICE.md', () => {
    const banned = /epic|legendary|ultimate|unleash|forge your destiny|dominate|immersive|revolutionary|next-gen|embark|utilize|commence|good luck|have fun/i;
    const stiff = /\b(?:do not|does not|did not|cannot|will not|would not|is not|are not|was not|I am|I will|I have|you are|we are|we will|they are|it is not|that is)\b/i;
    const pronoun = /\b(?:he|she|him|his|hers?)\b/i;
    const scenes = [...Object.values(BEFORE), ...Object.values(AFTER)];
    const spoken = [
      ...scenes.flatMap((s) => [...s.lines, ...(s.choice?.options.map((o) => o.reply) ?? [])]),
      ...MISSIONS.flatMap((m) => [...(m.chatter ?? []).flatMap((c) => c.lines), { who: SECOND[m.realm], text: m.outro }]),
    ];
    // People: contractions (all but the Chancellor), short lines, at most one shout each.
    for (const { who, text } of spoken) {
      expect(text.split(/\s+/).length, text).toBeLessThanOrEqual(25);
      expect(text.match(/!/g)?.length ?? 0, text).toBeLessThanOrEqual(1);
      if (who !== 'vane') expect(text, text).not.toMatch(stiff);
    }
    // The game: plain instruction, never shouting.
    const told = [
      ...CHAPTERS.flatMap((c) => [c.title, c.blurb]),
      ...scenes.flatMap((s) => (s.choice ? [s.choice.question, ...s.choice.options.flatMap((o) => [o.label, o.effect])] : [])),
      ...MISSIONS.flatMap((m) => [m.title, m.blurb, ...m.intro, ...m.hints.map((x) => x.text), ...m.objectives.map((o) => o.text), ...(m.steps ?? []).map((x) => x.text), ...(m.triggers ?? []).map((x) => x.notice ?? '')]),
    ];
    for (const x of told) expect(x, x).not.toMatch(/!/);
    for (const x of [...told, ...spoken.map((l) => l.text), ...storyText()]) {
      expect(x, x).not.toMatch(banned);
      expect(x, x).not.toMatch(pronoun);
    }
  });

  it('matches the brief for each mission', () => {
    const [m1, hold, m2, hunt, m3] = ['first-roots', 'hold-the-line', 'the-raid', 'the-hunt', 'citadel-war'].map((id) => missionById(id)) as [Mission, Mission, Mission, Mission, Mission];
    expect([m1.realm, m1.enemyAi, m1.config.fog, m1.config.mapSize, m1.config.neutrals]).toEqual(['crown', false, false, 'small', true]);
    expect([m2.realm, m2.enemyRealm, m2.config.difficulty]).toEqual(['horde', 'crown', 'recruit']);
    expect([m3.realm, m3.enemyRealm, m3.config.difficulty, m3.config.mapSize, m3.config.fog, m3.config.neutrals]).toEqual(['marsh', 'crown', 'warlord', 'medium', true, true]);
    expect([hold.realm, hold.enemyAi, hold.config.mapSize]).toEqual(['crown', false, 'small']);
    expect([hunt.realm, hunt.enemyAi, hunt.config.neutrals]).toEqual(['horde', false, true]);
    expect(m3.objectives.filter((o) => o.optional).length).toBe(3);
  });

  it('builds a valid world for each mission', () => {
    for (const m of MISSIONS) {
      const g = newGame(m, true);
      expect(g.world.players[0]?.realm).toBe(m.realm);
      const scripted = ['hold-the-line', 'the-long-road', 'a-loud-night', 'three-wells', 'the-toll-road', 'night-of-horns', 'the-paymaster'];
      expect(carriersOf(g.world, 0).length, m.id).toBe(m.id === 'a-loud-night' ? 0 : 1);
      // Scripted enemies arrive from the edge of the map; the Chancellor starts with two bases.
      expect(carriersOf(g.world, 1).length, m.id).toBe(scripted.includes(m.id) ? 0 : m.id === 'the-chancellors-table' ? 2 : 1);
      expect(g.objectives.length).toBe(m.objectives.length);
    }
  });
});

describe('First Roots', () => {
  it('starts with a weak camp near, no enemy army and no AI', () => {
    const g = newGame(MISSIONS[0] as Mission, true);
    const w = g.world;
    expect(w.map.camps.length).toBe(1);
    const neutrals = [...w.entities.values()].filter((e) => e.owner === w.neutral);
    expect(neutrals.length).toBeGreaterThan(0);
    expect(neutrals.length).toBeLessThanOrEqual(3);
    expect(units(w, 1).length).toBe(0);
    const start = w.map.starts[0] as { x: number; y: number };
    const camp = w.map.camps[0] as { x: number; y: number };
    expect(Math.hypot(camp.x - start.x, camp.y - start.y)).toBeLessThan(20);
    // Not started: nothing is ticked off for free.
    expect(g.objectives.every((o) => !o.done)).toBe(true);
  });

  it('is won by a scripted player who plants, upgrades, trains three Flankers and clears the camp', () => {
    const m = MISSIONS[0] as Mission;
    const g = newGame(m, true);
    const camp = g.world.map.camps[0] as { x: number; y: number };
    const done = new Set<string>();
    const script = (game: Game): void => {
      const w = game.world;
      const b = base(game);
      if (w.tick === 2) game.issue({ type: 'plant', player: 0, id: b.id });
      if (b.state === 'planted') {
        if (b.tier < 2 && !b.upgrading && w.tick % 20 === 0) game.issue({ type: 'upgrade', player: 0, id: b.id });
        const flankers = units(w, 0, 'flanker').length + b.queue.filter((q) => q.defId === 'flanker').length;
        if (b.tier >= 2 && flankers < 3 && w.tick % 20 === 0) game.issue({ type: 'train', player: 0, baseId: b.id, defId: 'flanker' });
      }
      if (units(w, 0, 'flanker').length >= 3 && w.tick % 40 === 0) {
        const army = units(w, 0).filter((u) => u.order.type === 'none').map((u) => u.id);
        if (army.length > 0) game.issue({ type: 'attackMove', player: 0, ids: army, x: (camp.x + 0.5) * MT, y: (camp.y + 0.5) * MT });
      }
      game.objectives.forEach((o) => o.done && done.add(o.id));
    };
    drive(g, script, 12 * 60 * TICK_RATE);
    expect(g.summary?.outcome, `ended at tick ${g.world.tick}, done ${[...done]}`).toBe('victory');
    expect(g.objectives.filter((o) => o.done).map((o) => o.id).sort()).toEqual(['camp', 'flankers', 'hero', 'keep', 'plant']);
    // "Five minutes": the scripted run should be well inside ten.
    expect(g.world.tick).toBeLessThan(10 * 60 * TICK_RATE);
  });

  it('guides a new player step by step: plant, meet the champion, upgrade, train', () => {
    const m = MISSIONS[0] as Mission;
    const g = new Game({ mission: m, steps: m.steps });
    const run = (n: number): void => { for (let i = 0; i < n; i++) g.update(50); };
    run(12);
    expect(g.guide?.text).toMatch(/Press P to occupy/);
    expect(g.guide?.focus).toBe('plant');
    g.issue({ type: 'plant', player: 0, id: base(g).id });
    run(30);
    expect(g.guide?.focus).toBe('champion');
    g.selected.clear();
    g.selected.add(championOf(g.world, 0)!.id);
    run(200);
    expect(g.guide?.text).toMatch(/click your base/);
    g.selected.clear();
    g.selected.add(base(g).id);
    run(30);
    expect(g.guide?.focus).toBe('upgrade');
    // Hints stay quiet while the guide is talking.
    expect(g.hint).toBeNull();
    g.issue({ type: 'upgrade', player: 0, id: base(g).id });
    run(30);
    expect(g.guide?.focus).toBe('train-flanker');
  });

  it('fails when the last Siege Corps is gone', () => {
    const m = MISSIONS[0] as Mission;
    const g = newGame(m, false);
    expect(m.failure?.(g.world, 0)).toBeNull();
    g.world.entities.delete(base(g).id);
    expect(m.failure?.(g.world, 0)).toMatch(/Siege Corps fell/);
  });
});

describe('The Raid', () => {
  it('starts with a planted enemy Outpost, three guards, low income, and Keep-gated agents', () => {
    const g = newGame(missionById('the-raid') as Mission, true);
    const w = g.world;
    const foe = carriersOf(w, 1)[0] as Entity;
    expect(foe.state).toBe('planted');
    expect(foe.tier).toBe(1);
    expect(units(w, 1).length).toBe(3);
    expect(w.players[1]?.incomeMult).toBeLessThan(0.75);
    expect(w.players[0]?.realm).toBe('horde');
  });

  it('is won by a scripted raid: Keep, agents, a Flanker diversion, then Capture', () => {
    const m = missionById('the-raid') as Mission;
    const g = newGame(m, true);
    const done = new Set<string>();
    const foeBase = (): Entity => carriersOf(g.world, 1)[0] as Entity;
    let captured = false;
    const script = (game: Game): void => {
      const w = game.world;
      const b = base(game);
      if (w.tick === 2) game.issue({ type: 'plant', player: 0, id: b.id });
      if (b.state === 'planted') {
        if (b.tier < 2 && !b.upgrading && w.tick % 20 === 0) game.issue({ type: 'upgrade', player: 0, id: b.id });
        const agents = units(w, 0, 'shade_agent').length + b.queue.filter((q) => q.defId === 'shade_agent').length;
        if (b.tier >= 2 && agents < 3 && w.tick % 20 === 0) game.issue({ type: 'train', player: 0, baseId: b.id, defId: 'shade_agent' });
      }
      const agents = units(w, 0, 'shade_agent');
      const fb = foeBase();
      if (agents.length >= 3 && fb && fb.owner === 1 && w.tick % 20 === 0) {
        // Flankers make noise on the near side while the agents loop round to the far side, out of everyone's reach.
        const flankers = units(w, 0, 'flanker');
        if (flankers.length > 0 && flankers.some((f) => f.order.type === 'none')) game.issue({ type: 'attackMove', player: 0, ids: flankers.map((f) => f.id), x: fb.x - 9 * MT, y: fb.y + 8 * MT });
        const waiting = agents.filter((a) => a.order.type !== 'capture');
        const farSide = { x: fb.x + 5 * MT, y: fb.y - 3 * MT };
        const loop = { x: fb.x + 6 * MT, y: fb.y + 20 * MT };
        for (const a of waiting) {
          const nearFar = Math.hypot(a.x - farSide.x, a.y - farSide.y) < 3 * MT;
          const passedLoop = a.y < fb.y + 12 * MT && a.x > fb.x;
          if (nearFar || (passedLoop && a.order.type === 'none')) {
            captured = true;
            game.issue({ type: 'capture', player: 0, ids: [a.id], target: fb.id });
          } else if (a.order.type === 'none') {
            const atLoop = Math.hypot(a.x - loop.x, a.y - loop.y) < 3 * MT;
            const to = atLoop ? farSide : loop;
            game.issue({ type: 'move', player: 0, ids: [a.id], x: to.x, y: to.y });
          }
        }
      }
      game.objectives.forEach((o) => o.done && done.add(o.id));
    };
    drive(g, script, 14 * 60 * TICK_RATE);
    expect(captured).toBe(true);
    expect(g.summary?.outcome, `ended at tick ${g.world.tick}`).toBe('victory');
    expect(g.world.players[0]?.stats.basesCaptured).toBeGreaterThanOrEqual(1);
    expect(carriersOf(g.world, 0).length).toBe(2);
    expect(m.objectives[1]?.check(g.world, 0)).toBe(true);
  });

  it('fails when the player carrier dies, and not before', () => {
    const m = missionById('the-raid') as Mission;
    const g = newGame(m, false);
    expect(m.failure?.(g.world, 0)).toBeNull();
    g.world.entities.delete(base(g).id);
    expect(m.failure?.(g.world, 0)).toMatch(/Siege Corps fell/);
  });

  it('is lost when nobody defends: a passive player is eliminated and the summary says defeat', () => {
    const m = missionById('the-raid') as Mission;
    const g = newGame(m, true);
    // Kill our own carrier: the sim ends the game and the Game reports a defeat.
    g.world.entities.delete(base(g).id);
    g.update(50 * 3);
    expect(g.summary?.outcome).toBe('defeat');
  });
});

describe('Hold the Line', () => {
  it('is won by a scripted player who trains beside the base and lets the waves come', () => {
    const g = newGame(missionById('hold-the-line') as Mission, true);
    drive(g, (game) => {
      const w = game.world;
      const b = base(game);
      if (!b) return;
      if (w.tick === 2) game.issue({ type: 'plant', player: 0, id: b.id });
      if (b.state !== 'planted' || w.tick % 20 !== 0) return;
      const p = w.players[0]!;
      if (p.offer) game.issue({ type: 'decree', player: 0, id: p.offer[0]! });
      const army = units(w, 0).length;
      if (b.tier < 2 && army >= 7) game.issue({ type: 'upgrade', player: 0, id: b.id });
      if (b.queue.length < 2) game.issue({ type: 'train', player: 0, baseId: b.id, defId: b.tier >= 2 && w.tick % 60 === 0 ? 'tyrant_rider' : w.tick % 40 === 0 ? 'royal_guard' : 'flanker' });
    }, 15 * 60 * TICK_RATE);
    expect(g.summary?.outcome, `ended at tick ${g.world.tick}, ${g.world.siege?.cleared} waves`).toBe('victory');
    expect(g.summary?.waves).toBe(5);
  });

  it('is lost by a player who only plants', () => {
    const g = newGame(missionById('hold-the-line') as Mission, true);
    drive(g, (game) => { if (game.world.tick === 2) game.issue({ type: 'plant', player: 0, id: base(game).id }); }, 15 * 60 * TICK_RATE);
    expect(g.summary?.outcome).toBe('defeat');
  });
});

describe('The Hunt', () => {
  it('is won by a scripted player who builds an army and takes the nearest camp each time', () => {
    const g = newGame(missionById('the-hunt') as Mission, true);
    drive(g, (game) => {
      const w = game.world;
      const b = base(game);
      if (!b) return;
      if (w.tick === 2) game.issue({ type: 'plant', player: 0, id: b.id });
      if (b.state !== 'planted' || w.tick % 20 !== 0) return;
      const p = w.players[0]!;
      if (p.offer) game.issue({ type: 'decree', player: 0, id: p.offer[0]! });
      const army = units(w, 0);
      if (b.tier < 2) game.issue({ type: 'upgrade', player: 0, id: b.id });
      else if (b.queue.length < 2) game.issue({ type: 'train', player: 0, baseId: b.id, defId: w.tick % 60 === 0 ? 'tyrant_rider' : 'flanker' });
      if (army.length < 8 || w.tick % 100 !== 0) return;
      const left = [...w.entities.values()].filter((e) => e.owner === w.neutral).sort((x, y) => Math.hypot(x.x - b.x, x.y - b.y) - Math.hypot(y.x - b.x, y.y - b.y) || x.id - y.id);
      if (left[0]) game.issue({ type: 'attackMove', player: 0, ids: army.map((u) => u.id), x: left[0].x, y: left[0].y });
    }, 15 * 60 * TICK_RATE);
    expect(g.summary?.outcome, `ended at tick ${g.world.tick}: ${g.summary?.note}`).toBe('victory');
  });

  it('runs out of time for a player who never leaves home', () => {
    const m = missionById('the-hunt') as Mission;
    const g = newGame(m, false);
    g.world.tick = 14 * 60 * TICK_RATE + 1;
    expect(m.failure?.(g.world, 0)).toMatch(/Out of time/);
  });
});

describe('Citadel War', () => {
  it('is a full skirmish: medium map, lakes, camps, a Warlord Crown AI that plants at once', () => {
    const m = missionById('citadel-war') as Mission;
    const g = newGame(m, true);
    const w = g.world;
    expect(w.map.width).toBe(64);
    expect(w.neutral).toBeGreaterThan(1);
    expect(w.map.camps.length).toBeGreaterThanOrEqual(3);
    expect(w.map.terrain.some((t) => t === 1)).toBe(true);
    for (let i = 0; i < 60; i++) g.update(50);
    expect(carriersOf(w, 1)[0]?.state === 'planting' || carriersOf(w, 1)[0]?.state === 'planted').toBe(true);
  });

  it('reads optional objectives from the world: Citadel, captured base, cleared camps', () => {
    const m = missionById('citadel-war') as Mission;
    const g = newGame(m, false);
    const w = g.world;
    const [win, citadel, capture, camps] = m.objectives as [Mission['objectives'][number], ...Mission['objectives']];
    expect(citadel?.check(w, 0)).toBe(false);
    expect(capture?.check(w, 0)).toBe(false);
    expect(camps?.check(w, 0)).toBe(false);
    expect(win.check(w, 0)).toBe(false);
    const c = base(g);
    c.state = 'planted';
    c.tier = 4;
    expect(citadel?.check(w, 0)).toBe(true);
    (w.players[0] as { stats: { basesCaptured: number } }).stats.basesCaptured = 1;
    expect(capture?.check(w, 0)).toBe(true);
    // Remove the garrisons of three camps.
    const homes = w.map.camps.slice(0, 3);
    for (const e of [...w.entities.values()]) {
      if (e.owner === w.neutral && e.home && homes.some((h) => Math.hypot(e.home!.x / MT - (h.x + 0.5), e.home!.y / MT - (h.y + 0.5)) <= 3)) w.entities.delete(e.id);
    }
    expect(camps?.check(w, 0)).toBe(true);
    (w.players[1] as { eliminated: boolean }).eliminated = true;
    expect(win.check(w, 0)).toBe(true);
  });

  it('fails when the last Siege Corps is gone', () => {
    const m = missionById('citadel-war') as Mission;
    const g = newGame(m, false);
    expect(m.failure?.(g.world, 0)).toBeNull();
    g.world.entities.delete(base(g).id);
    expect(m.failure?.(g.world, 0)).toMatch(/last Siege Corps/);
  });
});

describe('objective checks are pure reads', () => {
  it('do not change the world', () => {
    for (const m of MISSIONS) {
      const w = createSkirmish({ ...DEFAULT_CONFIG, ...m.config, playerRealm: m.realm, enemyRealm: m.enemyRealm });
      m.setup(w, NO_RUN);
      const before = JSON.stringify([...w.entities.values()].map((e) => [e.id, e.x, e.y, e.hp, e.state]));
      const nodes = JSON.stringify(w.map.nodes);
      for (const o of m.objectives) o.check(w, 0);
      m.failure?.(w, 0);
      for (const h of m.hints) h.when?.(w);
      expect(JSON.stringify([...w.entities.values()].map((e) => [e.id, e.x, e.y, e.hp, e.state]))).toBe(before);
      expect(JSON.stringify(w.map.nodes)).toBe(nodes);
    }
  });
});

import { Game as QuietGame } from '../src/game';
import { createAi as quietAi } from '../src/sim/ai';
import { MISSIONS as QUIET_MISSIONS } from '../src/campaign/missions';

describe('quiet openings', () => {
  it.each(QUIET_MISSIONS.map((m) => [m.id] as const))('%s: nobody attacks the player in the first 30 seconds', (id) => {
    const mission = QUIET_MISSIONS.find((m) => m.id === id)!;
    const g = new QuietGame({ mission, aiFactory: quietAi });
    const alerts: string[] = [];
    g.onAlert((a) => alerts.push(a.kind));
    for (let i = 0; i < 30 * 20; i++) g.update(50);
    expect(alerts).toEqual([]);
    const lost = g.world.players[0]!.stats.unitsLost;
    expect(lost).toBe(0);
  });
});
