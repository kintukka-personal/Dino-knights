import { describe, expect, it, vi } from 'vitest';
import { PERKS } from '../src/campaign/run';
import { AFTER, BEFORE, CHOICES } from '../src/campaign/story';
import { MISSIONS, missionById } from '../src/campaign/missions';
import { Game as GameClass } from '../src/game';
import { createAi } from '../src/sim/ai';
import { hashWorld } from '../src/sim/world';
import { MT } from '../src/sim/core';
import { carriersOf } from '../src/sim/entities';
import { championOf } from '../src/sim/champion';
import type { Game } from '../src/game';
import { build, campaignGame, drive, enemies, milli, nearestTo, powers, ready, send, units } from './bots';

const FAR = { x: 54.5, y: 9.5 };
const marker = (g: Game, label: string, i = 0) => g.markers.filter((m) => m.label === label)[i];

/** How each scripted mission is played by someone who read the briefing. */
const PLAYS: Record<string, { minutes: number; play(g: Game): void }> = {
  'the-long-road': {
    minutes: 20,
    play: (g) => {
      const w = g.world;
      const b = carriersOf(w, 0)[0];
      if (!b) return;
      powers(g);
      const there = Math.hypot(b.x / MT - FAR.x, b.y / MT - FAR.y) < 5;
      if (!w.script.go) {
        build(g, ['royal_guard', 'flanker', 'tyrant_rider'], [7, 99]);
        if (!ready(w, 2)) return;
        w.script.go = 1;
      }
      if (b.state === 'planted' && !there) {
        for (let i = b.queue.length - 1; i >= 0; i--) g.issue({ type: 'cancelTrain', player: 0, baseId: b.id, index: i });
        if (w.tick % 20 === 0) g.issue({ type: 'unplant', player: 0, id: b.id });
        return;
      }
      if (there) {
        if (b.state === 'idle' || b.state === 'moving') g.issue({ type: 'plant', player: 0, id: b.id });
        build(g, ['royal_guard', 'flanker', 'tyrant_rider'], [99, 99]);
        return send(g, { x: b.x, y: b.y });
      }
      // The army walks a little ahead of the fortress and clears what it meets; the fortress waits while anyone is close.
      const threat = nearestTo(enemies(w), b);
      const close = threat && Math.hypot(threat.x - b.x, threat.y - b.y) < 13 * MT;
      if (w.tick % 20 !== 0 || b.state === 'unplanting') return;
      if (close) send(g, threat);
      else {
        g.issue({ type: 'move', player: 0, ids: [b.id], ...milli(FAR) });
        const ahead = b.path[Math.min(5, b.path.length - 1)];
        send(g, ahead ?? { x: b.x, y: b.y });
      }
      if (close && b.state === 'moving') g.issue({ type: 'stop', player: 0, ids: [b.id] });
    },
  },
  'a-loud-night': {
    minutes: 15,
    play: (g) => {
      const w = g.world;
      powers(g);
      const h = championOf(w, 0);
      const mine = units(w, 0);
      if (!h) return;
      const hurt = mine.reduce((n, e) => n + e.hp, 0) / mine.reduce((n, e) => n + e.maxHp, 0) < 0.8;
      const calm = mine.every((e) => w.tick - e.lastCombatTick > 60);
      if (hurt && calm) return;
      const pen = marker(g, 'Pen');
      send(g, milli(pen ?? marker(g, 'Gate')!));
    },
  },
  'three-wells': {
    minutes: 16,
    play: (g) => {
      build(g, ['flanker', 'royal_guard', 'marsh_ranger'], [8, 16]);
      powers(g);
      const w = g.world;
      const wells = g.markers;
      units(w, 0).forEach((u, i) => {
        const m = wells[[1, 0, 1, 2, 1][i % 5] as number];
        if (m) send(g, milli(m), [u]);
      });
    },
  },
  'the-toll-road': {
    minutes: 14,
    play: (g) => {
      build(g, ['royal_guard', 'tyrant_rider', 'flanker'], [7, 16]);
      powers(g);
      const w = g.world;
      const wagon = carriersOf(w, 1)[0];
      send(g, wagon && wagon.x > 14 * MT ? wagon : milli({ x: 28, y: 32 }));
    },
  },
  'night-of-horns': {
    minutes: 16,
    play: (g) => {
      build(g, ['tyrant_rider', 'flanker', 'royal_guard'], [8, 18]);
      powers(g);
      const b = carriersOf(g.world, 0)[0];
      const close = b && nearestTo(enemies(g.world), b);
      if (b) send(g, close && Math.hypot(close.x - b.x, close.y - b.y) < 12 * MT ? close : { x: b.x + 4 * MT, y: b.y - 4 * MT });
    },
  },
  'the-paymaster': {
    minutes: 25,
    play: (g) => {
      build(g, ['royal_guard', 'tyrant_rider', 'powderback', 'flanker'], [7, 16]);
      powers(g);
      const w = g.world;
      const b = carriersOf(w, 0)[0];
      if (!b) return;
      const near = nearestTo(enemies(w).filter((e) => !e.home), b);
      if (near && Math.hypot(near.x - b.x, near.y - b.y) < 12 * MT) return send(g, near);
      const n = units(w, 0).length;
      if (ready(w)) w.script.out = 1;
      if (n < 7) w.script.out = 0;
      const camp = marker(g, 'Camp') ?? marker(g, 'Captain Dross')!;
      send(g, w.script.out ? milli(camp) : { x: b.x + 4 * MT, y: b.y - 4 * MT });
    },
  },
  'the-chancellors-table': {
    minutes: 40,
    play: (g) => {
      build(g, ['royal_guard', 'tyrant_rider', 'powderback', 'breacher'], [5, 10]);
      powers(g);
      const w = g.world;
      const b = carriersOf(w, 0)[0];
      const foe = b && nearestTo(carriersOf(w, 1).filter((c) => c.state === 'planted'), b);
      if (!b || !foe) return;
      const near = nearestTo(enemies(w), b);
      if (near && Math.hypot(near.x - b.x, near.y - b.y) < 12 * MT) return send(g, near);
      const n = units(w, 0).length;
      if (ready(w)) w.script.out = 1;
      if (n < 9) w.script.out = 0;
      send(g, w.script.out ? foe : { x: b.x + 4 * MT, y: b.y - 4 * MT });
    },
  },
};

const report = (g: Game): string => `${g.summary?.outcome} at ${(g.world.tick / 1200).toFixed(1)} min, stars ${g.summary?.stars}, note ${g.summary?.note}, units ${units(g.world, 0).length}, script ${JSON.stringify(g.world.script)}`;

// The longest of these take three seconds on an idle machine, too close to the default limit of five on a busy one.
vi.setConfig({ testTimeout: 30000 });

describe('scripted missions', () => {
  it.each(Object.keys(PLAYS))('%s is won by a player who follows the briefing', (id) => {
    const p = PLAYS[id]!;
    const g = drive(campaignGame(id, { challenge: (process.env.CHALLENGE as 'easy') ?? 'normal' }), p.play, p.minutes);
    if (process.env.REPORT) console.log(id, report(g));
    expect(g.summary?.outcome, report(g)).toBe('victory');
  });

  it.each(Object.keys(PLAYS))('%s is not won by planting and waiting', (id) => {
    const g = drive(campaignGame(id), (x) => {
      const b = carriersOf(x.world, 0)[0];
      if (x.world.tick === 2 && b) x.issue({ type: 'plant', player: 0, id: b.id });
    }, id === 'a-loud-night' ? 4 : 14);
    if (process.env.REPORT) console.log('passive', id, report(g));
    expect(g.summary?.outcome, report(g)).not.toBe('victory');
  });
});

describe('what carries over', () => {
  it('replays a scripted mission to the same world, script and all', () => {
    for (const id of ['a-loud-night', 'the-toll-road', 'three-wells']) {
      const a = drive(campaignGame(id, { challenge: 'easy', perks: ['escort', 'hides'], choices: { ledger: 'thorn' } }), PLAYS[id]!.play, 3);
      const { config, log } = a.exportReplay();
      const b = new GameClass({ mission: missionById(id), aiFactory: createAi, config: structuredClone(config), replay: log });
      while (b.world.tick < a.world.tick && !b.summary) b.update(50);
      expect(b.world.tick, id).toBe(a.world.tick);
      expect(hashWorld(b.world), id).toBe(hashWorld(a.world));
    }
  });

  it('every upgrade changes the start of a mission, and none changes the first lesson', () => {
    const start = (id: string, perks: string[]): number => hashWorld(campaignGame(id, { perks }).world);
    for (const p of PERKS) {
      expect(start('the-raid', [p.id]), p.id).not.toBe(start('the-raid', []));
      expect(start('first-roots', [p.id]), p.id).toBe(start('first-roots', []));
    }
  });

  it('every choice changes a mission that comes after it', () => {
    for (const c of CHOICES) {
      const from = MISSIONS.findIndex((m) => AFTER[m.id]?.choice === c || BEFORE[m.id]?.choice === c);
      for (const o of c.options) {
        const others = c.options.filter((x) => x !== o);
        const differs = MISSIONS.slice(from).some((m) => others.every((x) => {
          const [one, two] = [o, x].map((y) => campaignGame(m.id, { choices: { [c.id]: y.id } }));
          return hashWorld(one!.world) !== hashWorld(two!.world) || one!.localRealm !== two!.localRealm;
        }));
        expect(differs, `${c.id}: ${o.id}`).toBe(true);
      }
    }
  });

  it('challenge scales the enemy and is not applied twice on a restart', () => {
    const size = (c: 'easy' | 'normal' | 'hard') => enemies(campaignGame('the-paymaster', { challenge: c }).world).length;
    expect(size('easy')).toBeLessThan(size('normal'));
    expect(size('normal')).toBeLessThan(size('hard'));
    const g = campaignGame('citadel-war', { challenge: 'hard' });
    expect(g.config.difficulty).toBe('tyrant');
    expect(new GameClass({ mission: missionById('citadel-war'), config: g.config }).config.difficulty).toBe('tyrant');
  });

  it('says why a mission was lost, and characters speak once', () => {
    const g = campaignGame('a-loud-night');
    for (let i = 0; i < 200; i++) g.update(50);
    expect(g.said).toHaveLength(missionById('a-loud-night')!.chatter![0]!.lines.length);
    g.world.entities.delete(championOf(g.world, 0)!.id);
    for (let i = 0; i < 12; i++) g.update(50);
    expect(g.summary?.outcome).toBe('defeat');
    expect(g.summary?.note).toMatch(/Ash fell/);
  });

  it('lets the player choose who leads the last battle', () => {
    for (const leader of ['crown', 'horde', 'marsh']) expect(campaignGame('the-chancellors-table', { choices: { leader } }).localRealm).toBe(leader);
  });
});
