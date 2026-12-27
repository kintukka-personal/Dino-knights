// Pure audio logic: no WebAudio, no DOM. Everything here is unit-tested in node.
import type { SimEvent, SimEventType } from '../sim/events';
import type { Realm } from '../data/defs';

export type MusicMode = 'off' | 'menu' | 'peace' | 'tension' | 'battle' | 'victory' | 'defeat';
export type UiSound = 'hover' | 'click' | 'confirm' | 'back' | 'error' | 'open' | 'close' | 'tab' | 'toggle' | 'tick' | 'notify' | 'upgrade' | 'victory' | 'defeat';
export type AmbientKind = 'grass' | 'swamp' | 'wind' | 'none';
export type VoiceKind = 'select' | 'order' | 'attack';
export interface Volumes { master: number; sfx: number; music: number; ambient: number }
export interface View { cx: number; cy: number; radius: number; localPlayer: number }

export const MAX_VOICES = 24;
export const DEFAULT_VOLUMES: Volumes = { master: 0.8, sfx: 0.85, music: 0.5, ambient: 0.6 };

export function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}
export function sanitizeVolumes(v: Partial<Volumes> | null | undefined, base: Volumes = DEFAULT_VOLUMES): Volumes {
  const o = { ...base };
  if (v && typeof v === 'object') {
    for (const k of ['master', 'sfx', 'music', 'ambient'] as const) {
      const x = (v as Record<string, unknown>)[k];
      if (typeof x === 'number' && Number.isFinite(x)) o[k] = clamp01(x);
    }
  }
  return o;
}

// ---------- distance / pan ----------

/** Gain by distance from view centre in tiles. Full inside 60% of the radius, silent at 1.7x radius. */
export function distanceGain(dist: number, radius: number): number {
  const r = Math.max(1, radius);
  const inner = r * 0.6, outer = r * 1.7;
  if (dist <= inner) return 1;
  if (dist >= outer) return 0;
  const k = 1 - (dist - inner) / (outer - inner);
  return k * k;
}
/** Stereo pan -0.85..0.85 from horizontal offset. */
export function panFor(x: number, cx: number, radius: number): number {
  const r = Math.max(1, radius);
  return Math.max(-0.85, Math.min(0.85, ((x - cx) / r) * 0.85));
}
export interface Spatial { gain: number; pan: number }
export function spatial(x: number, y: number, view: View, floor = 0): Spatial {
  const d = Math.hypot(x - view.cx, y - view.cy);
  return { gain: Math.max(floor, distanceGain(d, view.radius)), pan: panFor(x, view.cx, view.radius) };
}

// ---------- voice limiting ----------

/** Concurrent-voice cap plus per-key minimum spacing. Time is in seconds (AudioContext clock). */
export class VoiceGate {
  private last = new Map<string, number>();
  private ends: number[] = [];
  constructor(readonly max = MAX_VOICES) {}
  active(now: number): number {
    this.ends = this.ends.filter((e) => e > now);
    return this.ends.length;
  }
  /** Returns true and records the voice if allowed. `urgent` voices may exceed the cap by 25%. */
  tryPlay(key: string, now: number, spacing: number, duration: number, urgent = false): boolean {
    const last = this.last.get(key);
    if (last !== undefined && now - last < spacing && now >= last) return false;
    const cap = urgent ? Math.ceil(this.max * 1.25) : this.max;
    if (this.active(now) >= cap) return false;
    this.last.set(key, now);
    this.ends.push(now + Math.max(0.05, duration));
    if (this.last.size > 256) {
      for (const [k, t] of this.last) if (now - t > 30) this.last.delete(k);
    }
    return true;
  }
  reset(): void { this.last.clear(); this.ends = []; }
}

// ---------- event -> sound mapping ----------

export type Scope = 'positional' | 'own-floor' | 'local' | 'global' | 'none';
export interface EventRule { handler: string; scope: Scope; /** seconds between same-key sounds */ spacing: number }

/**
 * One entry per SimEvent type. Adding a type to SimEvent without an entry here is a type error and fails the test.
 *  positional: attenuated by distance, silent when far away
 *  own-floor:  as positional, but events owned by the local player keep a floor gain (your base is always audible)
 *  local:      only when owner is the local player
 *  global:     always audible (alerts)
 *  none:       deliberately silent (handled elsewhere, or presentation only)
 */
export const EVENT_RULES: Record<SimEventType, EventRule> = {
  attack: { handler: 'attack', scope: 'positional', spacing: 0.07 },
  hit: { handler: 'hit', scope: 'own-floor', spacing: 0.05 },
  death: { handler: 'death', scope: 'own-floor', spacing: 0.09 },
  plantStart: { handler: 'plant', scope: 'own-floor', spacing: 0.4 },
  planted: { handler: 'planted', scope: 'own-floor', spacing: 0.4 },
  unplantStart: { handler: 'unplant', scope: 'own-floor', spacing: 0.4 },
  upgradeStart: { handler: 'none', scope: 'none', spacing: 0 },
  upgraded: { handler: 'upgraded', scope: 'own-floor', spacing: 0.5 },
  trained: { handler: 'trained', scope: 'own-floor', spacing: 0.25 },
  queued: { handler: 'none', scope: 'none', spacing: 0 },
  planFailed: { handler: 'none', scope: 'none', spacing: 0 }, // the error toast makes its own sound
  captureStart: { handler: 'captureStart', scope: 'own-floor', spacing: 0.8 },
  captured: { handler: 'captured', scope: 'own-floor', spacing: 0.8 },
  harvest: { handler: 'harvest', scope: 'positional', spacing: 0.45 },
  nodeDepleted: { handler: 'nodeDepleted', scope: 'positional', spacing: 0.8 },
  bounty: { handler: 'coin', scope: 'local', spacing: 0.3 },
  alert: { handler: 'alert', scope: 'global', spacing: 1.2 },
  command: { handler: 'command', scope: 'local', spacing: 0.06 },
  power: { handler: 'power', scope: 'positional', spacing: 0.1 },
  levelUp: { handler: 'levelUp', scope: 'local', spacing: 0.5 },
  rankUp: { handler: 'rankUp', scope: 'local', spacing: 0.8 },
  championDown: { handler: 'championDown', scope: 'local', spacing: 1 },
  championBack: { handler: 'championBack', scope: 'local', spacing: 1 },
  decreeOffer: { handler: 'none', scope: 'none', spacing: 0 }, // the choice dialog makes its own sound
  championSaved: { handler: 'decree', scope: 'local', spacing: 0.5 },
  decree: { handler: 'decree', scope: 'local', spacing: 0.5 },
  boonOffer: { handler: 'none', scope: 'none', spacing: 0 },
  boon: { handler: 'decree', scope: 'local', spacing: 0.5 },
  relicDrop: { handler: 'relicDrop', scope: 'positional', spacing: 0.3 },
  relicTaken: { handler: 'decree', scope: 'local', spacing: 0.5 },
  relicFull: { handler: 'none', scope: 'none', spacing: 0 }, // the toast says it
  risen: { handler: 'none', scope: 'none', spacing: 0 }, // seen, not heard: dozens can rise at once
  wave: { handler: 'wave', scope: 'global', spacing: 1 },
  waveCleared: { handler: 'waveCleared', scope: 'global', spacing: 1 },
  eliminated: { handler: 'eliminated', scope: 'global', spacing: 2 },
  gameOver: { handler: 'none', scope: 'none', spacing: 0 }, // integrator calls audio.ui('victory'|'defeat') + setMusic
};

/** Alerts: spacing per kind, in seconds. base-attacked is urgent and capped to once per 8s. */
export const ALERT_SPACING: Record<string, number> = {
  'base-attacked': 8, 'unit-attacked': 6, 'base-captured': 4, 'enemy-spotted': 10, 'low-pop': 12, 'cant-afford': 2.5, 'under-capture': 6,
};

// ---------- unit voices ----------

export type VoiceFamily = 'trex' | 'raptor' | 'velo' | 'trike' | 'allo' | 'ptero' | 'plesio' | 'anky' | 'spino' | 'brachio';
export const VOICE_FAMILY: Record<string, VoiceFamily> = {
  flanker: 'raptor', royal_guard: 'allo', tyrant_rider: 'trex', shade_agent: 'velo', marsh_ranger: 'plesio',
  powderback: 'anky', siege_corps: 'brachio', breacher: 'trike', river_reaper: 'spino', skyback: 'ptero', champion: 'trex',
  crossbow_rider: 'plesio', warden: 'anky',
  ravager: 'allo', skullcracker: 'trike', venom_spitter: 'raptor', gorehorn: 'trike', berserker: 'spino',
  reed_runner: 'raptor', shellguard: 'anky', mist_walker: 'velo', gatecrusher: 'spino', mender: 'plesio',
};
export function familyFor(defId: string): VoiceFamily | null { return VOICE_FAMILY[defId] ?? null; }

// ---------- tracks (mode -> music) ----------

export type Scale = 'ionian' | 'mixolydian' | 'dorian' | 'aeolian' | 'phrygian' | 'penta' | 'phrygianDom';
export const SCALES: Record<Scale, number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  phrygianDom: [0, 1, 4, 5, 7, 8, 10],
  penta: [0, 3, 5, 7, 10],
};
export type Layer = 'strings' | 'brass' | 'horn' | 'drone' | 'flute' | 'pluck' | 'snare' | 'taiko' | 'tribal' | 'hand' | 'bass';
export interface TrackSpec {
  id: string; realm: Realm; mode: MusicMode;
  /** MIDI root note */ root: number; scale: Scale; bpm: number;
  layers: Layer[]; /** 0..1 density of events */ density: number;
  /** relative loudness of this track under SFX */ level: number;
  sting: boolean;
}
const T = (realm: Realm, mode: MusicMode, root: number, scale: Scale, bpm: number, layers: Layer[], density: number, level = 1, sting = false): TrackSpec =>
  ({ id: `${realm}/${mode}`, realm, mode, root, scale, bpm, layers, density, level, sting });

export const TRACKS: Record<Realm, Partial<Record<MusicMode, TrackSpec>>> = {
  crown: {
    menu: T('crown', 'menu', 50, 'mixolydian', 66, ['strings', 'brass', 'drone'], 0.45, 0.9),
    peace: T('crown', 'peace', 50, 'ionian', 72, ['strings', 'brass', 'drone', 'snare'], 0.4, 0.8),
    tension: T('crown', 'tension', 50, 'dorian', 84, ['drone', 'strings', 'snare'], 0.3, 0.85),
    battle: T('crown', 'battle', 50, 'mixolydian', 132, ['snare', 'taiko', 'brass', 'strings', 'bass'], 0.8, 1),
    victory: T('crown', 'victory', 50, 'ionian', 96, ['brass', 'strings', 'snare', 'taiko'], 0.8, 1, true),
    defeat: T('crown', 'defeat', 50, 'aeolian', 54, ['strings', 'brass', 'taiko'], 0.5, 1, true),
  },
  horde: {
    menu: T('horde', 'menu', 43, 'phrygian', 58, ['drone', 'horn', 'tribal'], 0.4, 0.9),
    peace: T('horde', 'peace', 43, 'phrygian', 62, ['drone', 'horn', 'tribal'], 0.35, 0.8),
    tension: T('horde', 'tension', 43, 'phrygianDom', 70, ['drone', 'tribal', 'horn'], 0.3, 0.85),
    battle: T('horde', 'battle', 43, 'phrygian', 140, ['tribal', 'taiko', 'horn', 'bass', 'drone'], 0.85, 1),
    victory: T('horde', 'victory', 43, 'phrygianDom', 104, ['horn', 'tribal', 'taiko'], 0.8, 1, true),
    defeat: T('horde', 'defeat', 43, 'phrygian', 48, ['drone', 'horn', 'taiko'], 0.5, 1, true),
  },
  marsh: {
    menu: T('marsh', 'menu', 57, 'penta', 70, ['flute', 'pluck', 'drone'], 0.45, 0.9),
    peace: T('marsh', 'peace', 57, 'penta', 76, ['flute', 'pluck', 'hand'], 0.4, 0.8),
    tension: T('marsh', 'tension', 57, 'aeolian', 88, ['pluck', 'hand', 'drone'], 0.3, 0.85),
    battle: T('marsh', 'battle', 57, 'penta', 124, ['hand', 'pluck', 'flute', 'bass', 'taiko'], 0.8, 1),
    victory: T('marsh', 'victory', 57, 'penta', 100, ['flute', 'pluck', 'hand'], 0.8, 1, true),
    defeat: T('marsh', 'defeat', 57, 'aeolian', 52, ['flute', 'drone', 'hand'], 0.5, 1, true),
  },
};
/** mode -> track, or null for 'off' / unknown. */
export function trackFor(mode: MusicMode, realm: Realm): TrackSpec | null {
  if (mode === 'off') return null;
  return TRACKS[realm]?.[mode] ?? null;
}
export function isLooping(mode: MusicMode): boolean { return mode !== 'off' && mode !== 'victory' && mode !== 'defeat'; }

// ---------- deterministic scheduler ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export interface Note {
  /** beats from the start of the bar */ beat: number;
  /** duration in beats */ dur: number;
  layer: Layer;
  /** MIDI note (or drum voice index for percussion) */ midi: number;
  vel: number;
}
export const BEATS_PER_BAR = 4;
export function midiToHz(m: number): number { return 440 * Math.pow(2, (m - 69) / 12); }
export function scaleNote(spec: TrackSpec, degree: number, octave = 0): number {
  const sc = SCALES[spec.scale];
  const n = sc.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return spec.root + (sc[idx] ?? 0) + 12 * (oct + octave);
}

/** Chord progressions as scale degrees (root degree per 4 bars, 8-bar phrase = two halves). */
const PROGS: Record<Realm, number[][]> = {
  crown: [[0, 3, 4, 0], [0, 5, 3, 4], [0, 4, 5, 3], [0, 3, 0, 4]],
  horde: [[0, 0, 1, 0], [0, 1, 0, 4], [0, 0, 3, 1], [0, 4, 1, 0]],
  marsh: [[0, 2, 3, 2], [0, 3, 2, 4], [0, 2, 4, 3], [0, 0, 2, 3]],
};

/**
 * Generate the notes of one bar. Pure and deterministic for (seed, spec.id, barIndex).
 * Phrase structure: 4-bar chord cycle picked per 4-bar block from the seed, so the music keeps changing
 * for tens of minutes while staying coherent.
 */
export function generateBar(seed: number, spec: TrackSpec, barIndex: number): Note[] {
  const out: Note[] = [];
  const block = Math.floor(barIndex / 4);
  const inBlock = barIndex % 4;
  const prng = mulberry32(seed ^ hashStr(spec.id) ^ Math.imul(barIndex + 1, 0x9e3779b1));
  const blockRng = mulberry32(seed ^ hashStr(spec.id + 'b') ^ Math.imul(block + 1, 0x85ebca6b));
  const progs = PROGS[spec.realm];
  const prog = progs[Math.floor(blockRng() * progs.length)] ?? progs[0]!;
  const deg = prog[inBlock] ?? 0;
  const has = (l: Layer) => spec.layers.includes(l);
  const d = spec.density;
  const battle = spec.mode === 'battle';

  if (has('drone')) {
    out.push({ beat: 0, dur: 4, layer: 'drone', midi: scaleNote(spec, 0, -1), vel: 0.6 });
    if (inBlock === 2 && prng() < 0.6) out.push({ beat: 0, dur: 4, layer: 'drone', midi: scaleNote(spec, 4, -1), vel: 0.35 });
  }
  if (has('strings')) {
    const sustained = !battle;
    const triad = [0, 2, 4].map((k) => scaleNote(spec, deg + k, 0));
    if (sustained) {
      for (const m of triad) out.push({ beat: 0, dur: 4, layer: 'strings', midi: m, vel: 0.42 });
    } else {
      // battle ostinato: driving eighth pulses on root and fifth
      for (let i = 0; i < 8; i++) {
        const m = triad[i % 4 === 2 ? 2 : 0]! + (i % 8 === 7 ? 12 : 0);
        out.push({ beat: i * 0.5, dur: 0.45, layer: 'strings', midi: m, vel: i % 2 === 0 ? 0.5 : 0.32 });
      }
    }
  }
  if (has('bass')) {
    const r = scaleNote(spec, deg, -1);
    for (let i = 0; i < 4; i++) out.push({ beat: i, dur: 0.8, layer: 'bass', midi: i === 3 && prng() < 0.4 ? r + 7 : r, vel: 0.55 });
  }
  if (has('brass') || has('horn')) {
    const layer: Layer = has('brass') ? 'brass' : 'horn';
    if (battle) {
      // short repeating ostinato motif, mutated slowly per block
      const motif = [0, 0, 2, 0, 4, 2, 0, -1];
      for (let i = 0; i < 8; i++) {
        if (spec.realm === 'horde' && prng() < 0.25) continue;
        const step = motif[(i + block) % motif.length] ?? 0;
        out.push({ beat: i * 0.5, dur: 0.4, layer, midi: scaleNote(spec, deg + step, -1), vel: i % 4 === 0 ? 0.62 : 0.4 });
      }
    } else if (prng() < 0.35 + d) {
      // melodic phrase: 2..4 held notes
      const n = 2 + Math.floor(prng() * 3);
      let b = prng() < 0.5 ? 0 : 1;
      let step = Math.floor(prng() * 3) + 2;
      for (let i = 0; i < n && b < 4; i++) {
        const len = 0.75 + Math.floor(prng() * 3) * 0.5;
        let m = scaleNote(spec, deg + step, 0);
        if (spec.realm === 'horde' && prng() < 0.4) m = spec.root + 12 + (prng() < 0.5 ? 1 : 6); // dissonant: b2 / tritone
        out.push({ beat: b, dur: len, layer, midi: m, vel: 0.5 });
        b += len + (prng() < 0.4 ? 0.5 : 0);
        step += Math.floor(prng() * 5) - 2;
        step = Math.max(0, Math.min(9, step));
      }
    }
  }
  if (has('flute')) {
    if (prng() < 0.3 + d) {
      const n = 2 + Math.floor(prng() * 4);
      let b = Math.floor(prng() * 2) * 0.5;
      let step = Math.floor(prng() * 5) + 3;
      for (let i = 0; i < n && b < 3.75; i++) {
        const len = 0.5 + Math.floor(prng() * 3) * 0.5;
        out.push({ beat: b, dur: len, layer: 'flute', midi: scaleNote(spec, deg + step, 1), vel: 0.5 });
        b += len;
        step += Math.floor(prng() * 5) - 2;
        step = Math.max(0, Math.min(9, step));
      }
    }
  }
  if (has('pluck')) {
    const cells = battle ? 8 : 4;
    const stepB = 4 / cells;
    for (let i = 0; i < cells; i++) {
      if (prng() < (battle ? 0.8 : 0.35 + d)) {
        const k = [0, 2, 4, 2][Math.floor(prng() * 4)] ?? 0;
        out.push({ beat: i * stepB, dur: stepB * 0.9, layer: 'pluck', midi: scaleNote(spec, deg + k, 0), vel: 0.4 + prng() * 0.2 });
      }
    }
  }
  // percussion (midi = voice: 0 low, 1 mid, 2 high)
  if (has('taiko')) {
    if (battle) {
      for (const b of [0, 1.5, 2, 3]) out.push({ beat: b, dur: 0.3, layer: 'taiko', midi: 0, vel: b === 0 ? 1 : 0.7 });
      if (inBlock === 3) for (const b of [3.25, 3.5, 3.75]) out.push({ beat: b, dur: 0.2, layer: 'taiko', midi: 1, vel: 0.6 });
    } else if (spec.sting) {
      out.push({ beat: 0, dur: 0.5, layer: 'taiko', midi: 0, vel: 1 });
      if (inBlock % 2 === 1) out.push({ beat: 2, dur: 0.5, layer: 'taiko', midi: 0, vel: 0.7 });
    }
  }
  if (has('snare')) {
    if (battle) {
      for (let i = 0; i < 8; i++) out.push({ beat: i * 0.5, dur: 0.1, layer: 'snare', midi: 2, vel: i % 2 === 1 ? 0.55 : 0.3 });
      out.push({ beat: 3.5, dur: 0.1, layer: 'snare', midi: 2, vel: 0.5 });
    } else {
      // ordered march: light tap on 2 and 4, roll on bar end
      out.push({ beat: 1, dur: 0.1, layer: 'snare', midi: 2, vel: 0.3 }, { beat: 3, dur: 0.1, layer: 'snare', midi: 2, vel: 0.3 });
      if (inBlock === 3) for (const b of [3.25, 3.5, 3.75]) out.push({ beat: b, dur: 0.1, layer: 'snare', midi: 2, vel: 0.25 });
    }
  }
  if (has('tribal')) {
    // irregular: pick 3..6 of 16 sixteenth slots, weighted off-beat
    const hits = battle ? 7 + Math.floor(prng() * 4) : 2 + Math.floor(prng() * 3);
    const used = new Set<number>();
    if (battle) used.add(0);
    while (used.size < hits) used.add(Math.floor(prng() * 16));
    for (const s of [...used].sort((a, b) => a - b)) {
      out.push({ beat: s * 0.25, dur: 0.2, layer: 'tribal', midi: prng() < 0.6 ? 0 : 1, vel: 0.35 + prng() * 0.4 });
    }
  }
  if (has('hand')) {
    const cells = battle ? 12 : 8;
    for (let i = 0; i < cells; i++) {
      const p = battle ? 0.7 : 0.3 + d * 0.5;
      if (prng() < p) out.push({ beat: (i * 4) / cells, dur: 0.15, layer: 'hand', midi: i % 3 === 0 ? 0 : 1 + (prng() < 0.4 ? 1 : 0), vel: 0.3 + prng() * 0.35 });
    }
  }
  return out.sort((a, b) => a.beat - b.beat);
}

/** Fixed composed stings (beat-based). Pure data so they are stable. */
export function generateSting(kind: 'victory' | 'defeat', realm: Realm): { notes: Note[]; bars: number; bpm: number } {
  const spec = trackFor(kind, realm)!;
  const notes: Note[] = [];
  const n = (beat: number, dur: number, layer: Layer, midi: number, vel: number) => notes.push({ beat, dur, layer, midi, vel });
  if (kind === 'victory') {
    const r = spec.root + 12;
    const maj = realm === 'crown';
    const third = maj ? 4 : realm === 'marsh' ? 3 : 1;
    // rising brass call: root, fifth, octave, held triad; drums under it
    const seq: [number, number, number][] = [[0, 0.75, 0], [0.75, 0.75, 7], [1.5, 0.5, 12], [2, 2, 12], [4, 1, 7], [5, 1, 12], [6, 2, 16 - (maj ? 0 : 1)]];
    const layer: Layer = realm === 'marsh' ? 'flute' : realm === 'horde' ? 'horn' : 'brass';
    for (const [b, d, off] of seq) n(b, d, layer, r + off, 0.7);
    for (const [b, d, off] of [[2, 6, 0], [2, 6, third], [2, 6, 7]] as const) n(b, d, 'strings', r - 12 + off, 0.45);
    n(0, 0.5, 'taiko', 0, 1); n(1.5, 0.5, 'taiko', 0, 0.8); n(4, 0.5, 'taiko', 0, 0.8); n(6, 0.5, 'taiko', 0, 1);
    for (let i = 0; i < 12; i++) n(i * 0.5, 0.1, 'snare', 2, 0.25 + (i % 2) * 0.15);
    n(2, 6, 'drone', spec.root - 12, 0.5);
    return { notes, bars: 3, bpm: spec.bpm };
  }
  const r = spec.root;
  const layer: Layer = realm === 'marsh' ? 'flute' : realm === 'horde' ? 'horn' : 'brass';
  const seq: [number, number, number][] = [[0, 2, 7], [2, 2, 5], [4, 1.5, 3], [5.5, 4.5, 0]];
  for (const [b, d, off] of seq) n(b, d, layer, r + 12 + off, 0.6);
  for (const [b, d, off] of [[0, 10, 0], [0, 10, 3], [0, 10, 7]] as const) n(b, d, 'strings', r + off, 0.4);
  n(0, 0.5, 'taiko', 0, 0.9); n(2, 0.5, 'taiko', 0, 0.7); n(4, 0.5, 'taiko', 0, 0.6); n(6, 0.5, 'taiko', 0, 0.5); n(8, 0.5, 'taiko', 0, 0.4);
  n(0, 10, 'drone', r - 12, 0.6);
  return { notes, bars: 3, bpm: spec.bpm };
}

/** Pure lookahead window picker: given the next bar start (s), return bars to schedule before `now+lookahead`. */
export function barsDue(nextBarTime: number, now: number, lookahead: number, barDur: number): number {
  let n = 0;
  let t = nextBarTime;
  while (t < now + lookahead && n < 4) { n++; t += barDur; }
  return n;
}

// ---------- events -> intents ----------

export interface Intent { handler: string; gain: number; pan: number; key: string; spacing: number; urgent: boolean; ev: SimEvent; delay?: number }

/** Decide what to play for an event. Returns null when it should be silent. No audio objects touched. */
export function intentFor(ev: SimEvent, view: View): Intent | null {
  const rule = EVENT_RULES[ev.type];
  if (!rule || rule.scope === 'none') return null;
  const own = ('owner' in ev && ev.owner === view.localPlayer) || (ev.type === 'captured' && ev.from === view.localPlayer);
  let gain = 1, pan = 0;
  switch (rule.scope) {
    case 'local':
      if (!own) return null;
      break;
    case 'global': {
      gain = 1;
      if (ev.type === 'alert' && ev.owner !== view.localPlayer) return null;
      if (ev.type === 'eliminated') gain = 0.8;
      break;
    }
    case 'positional':
    case 'own-floor': {
      const pos = positionOf(ev);
      if (!pos) return null;
      const s = spatial(pos.x, pos.y, view, rule.scope === 'own-floor' && own && isBaseEvent(ev) ? 0.35 : 0);
      gain = s.gain; pan = s.pan;
      if (gain < 0.02) return null;
      break;
    }
  }
  let key = rule.handler;
  let spacing = rule.spacing;
  let urgent = false;
  if (ev.type === 'alert') {
    key = 'alert:' + ev.kind;
    spacing = ALERT_SPACING[ev.kind] ?? 3;
    urgent = ev.kind === 'base-attacked' || ev.kind === 'base-captured';
    if (ev.kind === 'enemy-spotted' || ev.kind === 'low-pop' || ev.kind === 'cant-afford') gain *= 0.8;
  } else if (ev.type === 'hit' || ev.type === 'attack') {
    // spatial hash so two fights in different places can both be heard
    const pos = positionOf(ev)!;
    key = rule.handler + ':' + Math.floor(pos.x / 4) + ',' + Math.floor(pos.y / 4);
  } else if (ev.type === 'death' && ev.structure) { urgent = true; spacing = 0.3; }
  return { handler: rule.handler, gain, pan, key, spacing, urgent, ev };
}

export function positionOf(ev: SimEvent): { x: number; y: number } | null {
  if ('x' in ev && 'y' in ev && typeof ev.x === 'number' && typeof ev.y === 'number') return { x: ev.x, y: ev.y };
  return null;
}
/** Events about structures/bases of the local player stay audible when the camera is elsewhere. */
export function isBaseEvent(ev: SimEvent): boolean {
  switch (ev.type) {
    case 'planted': case 'plantStart': case 'unplantStart': case 'upgraded': case 'trained': case 'captureStart': case 'captured': return true;
    case 'hit': return ev.structure;
    case 'death': return ev.structure;
    default: return false;
  }
}

/** Gain for a footfall by unit radius (tiles). */
export function footfallGain(radius: number): number { return Math.max(0.15, Math.min(1, (radius - 0.3) / 0.6)); }
/** Hit weight 0..1 from damage amount. */
export function hitWeight(amount: number): number { return Math.max(0.1, Math.min(1, amount / 60)); }
