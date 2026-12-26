import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type GameSummary } from '../src/app/config';
import { emptyProgress, isUnlocked, nextMission, quickDifficulty, recordGame, runOf, sanitizeProgress, starsLeft, togglePerk, type Progress } from '../src/app/progress';
import { MISSIONS } from '../src/campaign/missions';
import { Game } from '../src/game';
import { isRetreat } from '../src/orders';
import { MT } from '../src/sim/core';
import { spawn } from '../src/sim/world';

const ended = (over: Partial<GameSummary>, config: Partial<GameSummary['config']> = {}): GameSummary => ({
  outcome: 'victory', reason: 'elimination', ticks: 100, stats: [], config: { ...DEFAULT_CONFIG, ...config }, ...over,
});
const mission = (id: string, over: Partial<GameSummary> = {}): GameSummary => ended(over, { mode: 'mission', missionId: id });

describe('saved progress', () => {
  it('opens missions one at a time and keeps the best stars', () => {
    let p = emptyProgress();
    expect(nextMission(p)).toBe('first-roots');
    expect(isUnlocked(p, 'hold-the-line')).toBe(false);
    p = recordGame(p, mission('first-roots', { outcome: 'defeat' }));
    expect(nextMission(p)).toBe('first-roots');
    p = recordGame(p, mission('first-roots', { stars: 3 }));
    p = recordGame(p, mission('first-roots', { stars: 1 }));
    expect(p.stars['first-roots']).toBe(3);
    expect(p.completed).toEqual(['first-roots']);
    expect(nextMission(p)).toBe('hold-the-line');
    expect(isUnlocked(p, 'hold-the-line')).toBe(true);
    for (const m of MISSIONS) p = recordGame(p, mission(m.id));
    expect(nextMission(p)).toBeNull();
  });
  it('remembers the best Last Stand and never lowers it', () => {
    let p = recordGame(emptyProgress(), ended({ outcome: 'defeat', waves: 9 }, { mode: 'survival' }));
    p = recordGame(p, ended({ outcome: 'defeat', waves: 4 }, { mode: 'survival' }));
    expect([p.bestWave, p.won, p.lost]).toEqual([9, 0, 0]);
  });
  it('sets quick battle difficulty from results', () => {
    let p: Progress = emptyProgress();
    expect(quickDifficulty(p)).toBe('recruit');
    p = recordGame(p, ended({}));
    expect(quickDifficulty(p)).toBe('warlord');
    for (let i = 0; i < 3; i++) p = recordGame(p, ended({}));
    expect(quickDifficulty(p)).toBe('tyrant');
    p = recordGame(p, ended({ outcome: 'defeat' }));
    expect(quickDifficulty(p)).toBe('warlord');
  });
  it('survives damaged and old saves', () => {
    expect(sanitizeProgress(null)).toEqual(emptyProgress());
    expect(sanitizeProgress({ completed: ['the-raid', 4], stars: { a: 99, b: 'x' }, bestWave: -3 })).toMatchObject({ completed: ['the-raid'], stars: { a: 3, b: 0 }, bestWave: 0 });
    // A save from before Hold the Line existed keeps its finished missions open.
    expect(isUnlocked(sanitizeProgress({ completed: ['the-raid'] }), 'the-raid')).toBe(true);
  });
});

describe('the war chest', () => {
  it('spends stars, refuses what they do not cover and gives the full price back', () => {
    let p: Progress = { ...emptyProgress(), stars: { 'first-roots': 3, 'hold-the-line': 1 } };
    p = togglePerk(p, 'granary');
    expect([p.perks, starsLeft(p)]).toEqual([['granary'], 2]);
    expect(togglePerk(p, 'sharp').perks).toEqual(['granary']);
    expect(togglePerk(p, 'nonsense').perks).toEqual(['granary']);
    p = togglePerk(p, 'granary');
    expect([p.perks, starsLeft(p)]).toEqual([[], 4]);
  });
  it('drops upgrades, choices and settings a save has no right to', () => {
    const p = sanitizeProgress({ stars: { 'first-roots': 3 }, perks: ['granary', 'sharp', 7], choices: { riders: 'free', ledger: 'eaten', other: 'x' }, challenge: 'silly' });
    expect(runOf(p)).toEqual({ challenge: 'normal', perks: ['granary'], choices: { riders: 'free' } });
  });
});

describe('walking away from a fight', () => {
  it('counts as a retreat only with enemies close and the destination well away from them', () => {
    const g = new Game({ config: { seed: 7, fog: false, neutrals: false } });
    for (const e of [...g.world.entities.values()]) if (e.owner !== 0) g.world.entities.delete(e.id);
    const u = spawn(g.world, 0, 'flanker', 30, 30);
    expect(isRetreat(g, [u], 20 * MT, 30 * MT)).toBe(false);
    spawn(g.world, 1, 'flanker', 34, 30);
    expect(isRetreat(g, [u], 18 * MT, 30 * MT)).toBe(true);
    expect(isRetreat(g, [u], 36 * MT, 30 * MT)).toBe(false);
    expect(isRetreat(g, [], 18 * MT, 30 * MT)).toBe(false);
  });
});
