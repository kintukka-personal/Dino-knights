import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ALERT_SPACING, EVENT_RULES, MAX_VOICES, TRACKS, VoiceGate, barsDue, distanceGain, generateBar, generateSting, intentFor, isLooping,
  midiToHz, mulberry32, panFor, sanitizeVolumes, spatial, trackFor, VOICE_FAMILY,
  type MusicMode, type View,
} from '../src/audio/logic';
import { UNITS, type Realm } from '../src/data/defs';
import type { SimEvent, SimEventType } from '../src/sim/events';
import { audio } from '../src/audio';

const view: View = { cx: 50, cy: 50, radius: 20, localPlayer: 0 };

describe('distance and pan', () => {
  it('is full near centre, silent far, monotonic', () => {
    expect(distanceGain(0, 20)).toBe(1);
    expect(distanceGain(12, 20)).toBe(1);
    expect(distanceGain(34, 20)).toBe(0);
    let prev = 1;
    for (let d = 12; d <= 34; d += 1) { const g = distanceGain(d, 20); expect(g).toBeLessThanOrEqual(prev); prev = g; }
  });
  it('pans left/right and clamps', () => {
    expect(panFor(30, 50, 20)).toBeLessThan(0);
    expect(panFor(70, 50, 20)).toBeGreaterThan(0);
    expect(panFor(500, 50, 20)).toBeLessThanOrEqual(0.85);
    expect(panFor(50, 50, 20)).toBe(0);
  });
  it('spatial honours floor', () => {
    expect(spatial(500, 500, view).gain).toBe(0);
    expect(spatial(500, 500, view, 0.35).gain).toBe(0.35);
  });
});

describe('voice gate', () => {
  it('enforces per-key spacing', () => {
    const g = new VoiceGate();
    expect(g.tryPlay('a', 1, 0.5, 0.2)).toBe(true);
    expect(g.tryPlay('a', 1.2, 0.5, 0.2)).toBe(false);
    expect(g.tryPlay('a', 1.6, 0.5, 0.2)).toBe(true);
    expect(g.tryPlay('b', 1.6, 0.5, 0.2)).toBe(true);
  });
  it('caps concurrent voices, urgent may exceed by 25%', () => {
    const g = new VoiceGate();
    let ok = 0;
    for (let i = 0; i < 100; i++) if (g.tryPlay('k' + i, 10, 0, 5)) ok++;
    expect(ok).toBe(MAX_VOICES);
    expect(g.tryPlay('urgent', 10, 0, 5, true)).toBe(true);
    let more = 0;
    for (let i = 0; i < 20; i++) if (g.tryPlay('u' + i, 10, 0, 5, true)) more++;
    expect(MAX_VOICES + 1 + more).toBeLessThanOrEqual(Math.ceil(MAX_VOICES * 1.25));
  });
  it('frees voices as they end', () => {
    const g = new VoiceGate();
    for (let i = 0; i < MAX_VOICES; i++) g.tryPlay('k' + i, 0, 0, 1);
    expect(g.tryPlay('x', 0.5, 0, 1)).toBe(false);
    expect(g.tryPlay('x', 1.5, 0, 1)).toBe(true);
  });
  it('thirty simultaneous attacks collapse to a handful', () => {
    const g = new VoiceGate();
    const evs: SimEvent[] = Array.from({ length: 30 }, (_, i) => ({ type: 'hit', target: i, owner: 1, x: 50 + (i % 3), y: 50, amount: 10, killed: false, structure: false }));
    let played = 0;
    for (const e of evs) { const it = intentFor(e, view)!; if (g.tryPlay(it.key, 5, it.spacing, 0.3)) played++; }
    expect(played).toBeLessThanOrEqual(2);
  });
  it('base-attacked alert is limited to once per 8 seconds', () => {
    expect(ALERT_SPACING['base-attacked']).toBe(8);
    const g = new VoiceGate();
    const e: SimEvent = { type: 'alert', owner: 0, kind: 'base-attacked', x: 900, y: 900 };
    const it = intentFor(e, view)!;
    expect(it.gain).toBe(1); // global even when far away
    expect(g.tryPlay(it.key, 0, it.spacing, 1, true)).toBe(true);
    expect(g.tryPlay(it.key, 7.9, it.spacing, 1, true)).toBe(false);
    expect(g.tryPlay(it.key, 8.1, it.spacing, 1, true)).toBe(true);
  });
});

describe('event mapping', () => {
  const sample: Record<SimEventType, SimEvent> = {
    attack: { type: 'attack', attacker: 1, target: 2, defId: 'flanker', owner: 1, x: 50, y: 50, tx: 51, ty: 50, ranged: false, splash: false },
    hit: { type: 'hit', target: 1, owner: 1, x: 50, y: 50, amount: 20, killed: false, structure: false },
    death: { type: 'death', id: 1, defId: 'flanker', owner: 1, x: 50, y: 50, structure: false },
    plantStart: { type: 'plantStart', id: 1, owner: 0, x: 50, y: 50 },
    planted: { type: 'planted', id: 1, owner: 0, x: 50, y: 50, tier: 1 },
    unplantStart: { type: 'unplantStart', id: 1, owner: 0, x: 50, y: 50 },
    upgradeStart: { type: 'upgradeStart', id: 1, owner: 0, tier: 2 },
    upgraded: { type: 'upgraded', id: 1, owner: 0, x: 50, y: 50, tier: 2 },
    trained: { type: 'trained', id: 1, baseId: 2, defId: 'flanker', owner: 0, x: 50, y: 50 },
    queued: { type: 'queued', baseId: 1, defId: 'flanker', owner: 0 },
    planFailed: { type: 'planFailed', id: 1, owner: 0, reason: 'No room.' },
    captureStart: { type: 'captureStart', target: 1, owner: 1, x: 50, y: 50 },
    captured: { type: 'captured', target: 1, from: 0, to: 1, x: 50, y: 50 },
    harvest: { type: 'harvest', owner: 0, kind: 'iron', amount: 5, x: 50, y: 50 },
    nodeDepleted: { type: 'nodeDepleted', x: 50, y: 50, kind: 'feed' },
    bounty: { type: 'bounty', owner: 0, feed: 5, iron: 5, x: 50, y: 50 },
    alert: { type: 'alert', owner: 0, kind: 'unit-attacked', x: 50, y: 50 },
    command: { type: 'command', owner: 0, kind: 'move', x: 50, y: 50, ids: [1] },
    power: { type: 'power', id: 1, owner: 0, power: 'stomp', x: 50, y: 50 },
    levelUp: { type: 'levelUp', id: 1, owner: 0, level: 2, x: 50, y: 50 },
    rankUp: { type: 'rankUp', id: 1, owner: 0, rank: 1, x: 50, y: 50 },
    championDown: { type: 'championDown', owner: 0, seconds: 30, x: 50, y: 50 },
    championBack: { type: 'championBack', id: 1, owner: 0, x: 50, y: 50 },
    decreeOffer: { type: 'decreeOffer', owner: 0 },
    championSaved: { type: 'championSaved', id: 1, owner: 0, x: 50, y: 50 },
    decree: { type: 'decree', owner: 0, decree: 'sharp' },
    boonOffer: { type: 'boonOffer', owner: 0 },
    boon: { type: 'boon', owner: 0, boon: 'embers' },
    relicDrop: { type: 'relicDrop', relic: 'horn', owner: -1, x: 50, y: 50 },
    relicTaken: { type: 'relicTaken', relic: 'horn', owner: 0, x: 50, y: 50 },
    relicFull: { type: 'relicFull', relic: 'horn', owner: 0 },
    risen: { type: 'risen', id: 1, owner: 1, x: 50, y: 50 },
    wave: { type: 'wave', wave: 1, boss: false, x: 50, y: 50 },
    waveCleared: { type: 'waveCleared', wave: 1 },
    eliminated: { type: 'eliminated', player: 1 },
    gameOver: { type: 'gameOver', winner: 0, reason: 'elimination' },
  };
  it('has a decision for every SimEvent type (rules table and source scan)', () => {
    const src = readFileSync('src/sim/events.ts', 'utf8');
    const types = [...src.matchAll(/\| \{ type: '(\w+)'/g)].map((m) => m[1]!);
    expect(types.length).toBeGreaterThanOrEqual(19);
    for (const t of types) {
      expect(EVENT_RULES[t as SimEventType], `no audio rule for event '${t}'`).toBeDefined();
      expect(sample[t as SimEventType], `no sample event for '${t}'`).toBeDefined();
    }
    expect(Object.keys(EVENT_RULES).sort()).toEqual([...types].sort());
  });
  it('silent scopes return null, audible ones return intents', () => {
    for (const [t, ev] of Object.entries(sample)) {
      const it = intentFor(ev, view);
      if (EVENT_RULES[t as SimEventType].scope === 'none') expect(it).toBeNull();
      else if (t !== 'captured' && t !== 'eliminated' || true) expect(it, t).not.toBeNull();
    }
  });
  it('far-away enemy combat is silent, own base events stay audible', () => {
    const far = { x: 400, y: 400 };
    expect(intentFor({ ...sample.hit, ...far, owner: 1 } as SimEvent, view)).toBeNull();
    const own = intentFor({ ...sample.hit, ...far, owner: 0, structure: true } as SimEvent, view)!;
    expect(own.gain).toBeCloseTo(0.35);
    expect(intentFor({ ...sample.planted, ...far } as SimEvent, view)!.gain).toBeGreaterThan(0.3);
    expect(intentFor({ ...sample.command, owner: 1 } as SimEvent, view)).toBeNull();
  });
  it('every unit def has a voice family', () => {
    for (const id of Object.keys(UNITS)) expect(VOICE_FAMILY[id], id).toBeDefined();
  });
});

describe('music', () => {
  const realms: Realm[] = ['crown', 'horde', 'marsh'];
  const modes: MusicMode[] = ['menu', 'peace', 'tension', 'battle', 'victory', 'defeat'];
  it('maps every mode and realm to a track, off to null', () => {
    for (const r of realms) {
      for (const m of modes) { const t = trackFor(m, r); expect(t, `${r}/${m}`).not.toBeNull(); expect(t!.mode).toBe(m); expect(t!.realm).toBe(r); }
      expect(trackFor('off', r)).toBeNull();
      expect(Object.keys(TRACKS[r])).toHaveLength(6);
    }
    expect(isLooping('battle')).toBe(true);
    expect(isLooping('victory')).toBe(false);
  });
  it('is deterministic for a seed and varies across seeds', () => {
    const spec = trackFor('battle', 'horde')!;
    for (let bar = 0; bar < 16; bar++) expect(generateBar(123, spec, bar)).toEqual(generateBar(123, spec, bar));
    const a = JSON.stringify(Array.from({ length: 16 }, (_, b) => generateBar(1, spec, b)));
    const b = JSON.stringify(Array.from({ length: 16 }, (_, b) => generateBar(2, spec, b)));
    expect(a).not.toEqual(b);
  });
  it('notes are in range and in-bar', () => {
    for (const r of realms) for (const m of modes) {
      const spec = trackFor(m, r)!;
      if (spec.sting) continue;
      for (let bar = 0; bar < 32; bar++) for (const n of generateBar(7, spec, bar)) {
        expect(n.beat).toBeGreaterThanOrEqual(0); expect(n.beat).toBeLessThan(4);
        expect(n.vel).toBeGreaterThan(0); expect(n.vel).toBeLessThanOrEqual(1);
        if (!['taiko', 'snare', 'tribal', 'hand'].includes(n.layer)) { expect(midiToHz(n.midi)).toBeGreaterThan(30); expect(midiToHz(n.midi)).toBeLessThan(6000); }
      }
    }
  });
  it('does not loop obviously over 10 minutes (distinct bars)', () => {
    const spec = trackFor('peace', 'crown')!;
    const bars = Math.ceil((10 * 60) / ((60 / spec.bpm) * 4));
    const seen = new Set<string>();
    for (let i = 0; i < bars; i++) seen.add(JSON.stringify(generateBar(99, spec, i)));
    expect(seen.size / bars).toBeGreaterThan(0.5);
  });
  it('battle is denser than peace', () => {
    const count = (m: MusicMode) => { const s = trackFor(m, 'crown')!; let n = 0; for (let i = 0; i < 16; i++) n += generateBar(5, s, i).length; return n; };
    expect(count('battle')).toBeGreaterThan(count('peace') * 1.5);
  });
  it('stings are fixed and finite', () => {
    for (const r of realms) for (const k of ['victory', 'defeat'] as const) {
      const s = generateSting(k, r); expect(s.notes.length).toBeGreaterThan(5); expect(generateSting(k, r)).toEqual(s);
    }
  });
  it('scheduler picks bars inside the lookahead window', () => {
    expect(barsDue(10, 9.5, 0.6, 2)).toBe(1);
    expect(barsDue(12, 9.5, 0.6, 2)).toBe(0);
    expect(barsDue(0, 10, 0.6, 2)).toBe(4);
  });
  it('prng is stable', () => { const r = mulberry32(5); const a = [r(), r()]; const q = mulberry32(5); expect([q(), q()]).toEqual(a); });
});

describe('engine safety', () => {
  it('never throws and is a no-op without WebAudio', () => {
    expect(() => {
      audio.unlock(); audio.ui('click'); audio.voice('flanker', 'select'); audio.setMusic('battle', 'crown'); audio.setAmbient('grass');
      audio.handleEvents([{ type: 'command', owner: 0, kind: 'move', x: 1, y: 1, ids: [] }], view);
      audio.handleEvents(null as unknown as SimEvent[], view);
      audio.suspend(); audio.resume(); audio.setVolumes({ master: 5, sfx: NaN });
    }).not.toThrow();
    expect(audio.volumes.master).toBe(1);
  });
  it('sanitises volumes', () => {
    expect(sanitizeVolumes({ master: -1, music: 0.3, sfx: 'x' as unknown as number })).toMatchObject({ master: 0, music: 0.3 });
  });
});
