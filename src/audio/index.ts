// Dino Knights audio engine. Pure WebAudio synthesis. Never throws; no-op without WebAudio; silent until unlock().
import type { SimEvent } from '../sim/events';
import type { Realm } from '../data/defs';
import { UNITS } from '../data/defs';
import audioIndex from '../data/audioIndex.json';
import { Ambient } from './ambient';
import { applyVolumes, buildGraph, type Graph } from './graph';
import {
  DEFAULT_VOLUMES, VoiceGate, familyFor, footfallGain, hitWeight, intentFor, sanitizeVolumes, spatial,
  type AmbientKind, type Intent, type MusicMode, type UiSound, type View, type VoiceKind, type Volumes,
} from './logic';
import { MusicPlayer } from './music';
import { makeNoise, playVoice, SFX, UI, type Synth } from './synth';

export type { UiSound, MusicMode, Volumes, AmbientKind } from './logic';

export interface AudioEngine {
  /** call from a user gesture; safe to call repeatedly */
  unlock(): void;
  readonly volumes: Volumes;
  setVolumes(v: Partial<Volumes>): void;
  ui(name: UiSound): void;
  handleEvents(events: readonly SimEvent[], view: { cx: number; cy: number; radius: number; localPlayer: number }): void;
  voice(defId: string, kind: 'select' | 'order' | 'attack'): void;
  setMusic(mode: MusicMode, realm: Realm): void;
  setAmbient(kind: 'grass' | 'swamp' | 'wind' | 'none'): void;
  suspend(): void; resume(): void;
}

const STORE_KEY = 'dk.audio';
const MAX_PER_BATCH = 14;
/** synth sfx name -> rendered sample file (assets/audio/sfx/<name>.mp3); all optional */
const SAMPLE_FOR: Record<string, string> = {
  hitHeavy: 'clash', ring: 'sword_draw', planted: 'boom', blast: 'explosion', collapse: 'collapse_rumble', footfall: 'step_stone', timber: 'hammer', stone: 'hammer',
};

function loadVolumes(): Volumes {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
    if (raw) return sanitizeVolumes(JSON.parse(raw));
  } catch { /* ignore */ }
  return { ...DEFAULT_VOLUMES };
}
function saveVolumes(v: Volumes): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* ignore */ }
}

class Engine implements AudioEngine {
  volumes: Volumes = loadVolumes();
  ctx: AudioContext | null = null;
  graph: Graph | null = null;
  synth: Synth | null = null;
  private gate = new VoiceGate();
  private music: MusicPlayer | null = null;
  private ambient: Ambient | null = null;
  private wantMusic: { mode: MusicMode; realm: Realm } | null = null;
  private wantAmbient: AmbientKind = 'none';
  private failed = false;
  private samples = new Map<string, AudioBuffer | null>();

  private guard<T>(fn: () => T): T | undefined { try { return fn(); } catch { return undefined; } }

  unlock(): void {
    this.guard(() => {
      if (this.failed) return;
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined = typeof window !== 'undefined'
          ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
        if (!AC) { this.failed = true; return; }
        const ctx = new AC({ latencyHint: 'interactive' });
        this.ctx = ctx;
        this.graph = buildGraph(ctx, this.volumes);
        this.synth = { ctx, noise: makeNoise(ctx) };
        this.music = new MusicPlayer(this.synth, this.graph.music);
        this.ambient = new Ambient(this.synth, this.graph.ambient);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      if (this.wantMusic) this.music?.play(this.wantMusic.mode, this.wantMusic.realm);
      if (this.wantAmbient !== 'none') this.ambient?.set(this.wantAmbient);
    });
  }

  private get ready(): boolean { return !!(this.ctx && this.graph && this.synth && this.ctx.state === 'running'); }

  setVolumes(v: Partial<Volumes>): void {
    this.guard(() => {
      this.volumes = sanitizeVolumes(v, this.volumes);
      saveVolumes(this.volumes);
      if (this.ctx && this.graph) applyVolumes(this.graph, this.volumes, this.ctx.currentTime);
    });
  }

  /** Run a recipe through a gain + pan into a bus. */
  private emit(bus: 'sfx', fn: (s: Synth, d: AudioNode, t: number) => number, gain: number, pan: number, delay = 0): void {
    const s = this.synth!, g = this.graph!;
    const out = s.ctx.createGain(); out.gain.value = Math.max(0, gain);
    let tail: AudioNode = out;
    if (typeof s.ctx.createStereoPanner === 'function' && pan !== 0) {
      const p = s.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(p); tail = p;
    }
    tail.connect(g[bus]);
    const dur = fn(s, out, s.ctx.currentTime + 0.01 + delay);
    // release the per-sound nodes after the tail
    setTimeout(() => { try { tail.disconnect(); out.disconnect(); } catch { /* ignore */ } }, (dur + delay + 1.5) * 1000);
  }

  private sfx(name: string, p: { gain: number; pan: number; key: string; spacing: number; urgent?: boolean; delay?: number; dur?: number }): boolean {
    const f = SFX[name];
    if (!f || !this.ready || p.gain < 0.015) return false;
    const now = this.ctx!.currentTime;
    if (!this.gate.tryPlay(p.key, now, p.spacing, p.dur ?? 0.6, p.urgent)) return false;
    this.emit('sfx', (s, d, t) => f(s, d, { t, g: p.gain, r: Math.random }), p.gain, p.pan, p.delay ?? 0);
    this.layerSample(name, p.gain, p.pan);
    return true;
  }

  // Optional rendered samples (earshot) layered under the synthesis. Missing files are fine.
  private layerSample(name: string, gain: number, pan: number): void {
    const sample = SAMPLE_FOR[name];
    if (!sample) return;
    const hit = this.samples.get(sample);
    if (hit === undefined) { this.samples.set(sample, null); void this.fetchSample(sample); return; }
    if (!hit || !this.ctx || !this.graph) return;
    const src = this.ctx.createBufferSource(); src.buffer = hit;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const g = this.ctx.createGain(); g.gain.value = gain * 0.5;
    let tail: AudioNode = g;
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') { const p = this.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); tail = p; }
    src.connect(g); tail.connect(this.graph.sfx); src.start();
  }
  private async fetchSample(sample: string): Promise<void> {
    try {
      if (typeof fetch !== 'function' || !this.ctx) return;
      const rel = (audioIndex as Record<string, unknown>)[`sfx/${sample}`];
      if (typeof rel !== 'string') return;
      const r = await fetch('./' + rel);
      if (!r.ok) return;
      this.samples.set(sample, await this.ctx.decodeAudioData(await r.arrayBuffer()));
    } catch { /* fall back to synthesis */ }
  }

  ui(name: UiSound): void {
    this.guard(() => {
      if (!this.ready) return;
      const f = UI[name];
      if (!f) return;
      const now = this.ctx!.currentTime;
      const spacing = name === 'hover' ? 0.06 : name === 'victory' || name === 'defeat' ? 3 : 0.03;
      if (!this.gate.tryPlay('ui:' + name, now, spacing, 0.4, true)) return;
      const gain = name === 'hover' ? 0.6 : name === 'victory' || name === 'defeat' ? 0.9 : 0.8;
      this.emit('sfx', (s, d, t) => f(s, d, { t, g: 1, r: Math.random }), gain, 0);
    });
  }

  voice(defId: string, kind: VoiceKind): void {
    this.guard(() => {
      if (!this.ready) return;
      const fam = familyFor(defId);
      if (!fam) return;
      const now = this.ctx!.currentTime;
      if (!this.gate.tryPlay('voice:' + (kind === 'attack' ? fam + ':a' : 'any'), now, kind === 'attack' ? 0.6 : 0.5, 0.8)) return;
      this.emit('sfx', (s, d, t) => playVoice(s, d, fam, kind, t, Math.random), kind === 'attack' ? 0.85 : 0.8, 0);
    });
  }

  handleEvents(events: readonly SimEvent[], view: View): void {
    this.guard(() => {
      if (!this.ready || !events.length) return;
      let n = 0;
      for (const ev of events) {
        if (n >= MAX_PER_BATCH) break;
        const it = intentFor(ev, view);
        if (!it) continue;
        if (this.dispatch(it, view)) n++;
      }
    });
  }

  private dispatch(it: Intent, view: View): boolean {
    const ev = it.ev;
    const base = { gain: it.gain, pan: it.pan, key: it.key, spacing: it.spacing, urgent: it.urgent };
    const r = Math.random;
    switch (ev.type) {
      case 'attack': {
        const def = UNITS[ev.defId];
        if (ev.ranged) {
          if (ev.splash) {
            this.sfx('cannon', { ...base, gain: it.gain * 0.9, dur: 1.2 });
            const d = Math.hypot(ev.tx - ev.x, ev.ty - ev.y);
            const sp = spatial(ev.tx, ev.ty, view);
            this.sfx('blast', { gain: sp.gain, pan: sp.pan, key: 'blast:' + Math.floor(ev.tx / 4) + ',' + Math.floor(ev.ty / 4), spacing: 0.12, delay: Math.min(0.7, 0.2 + d * 0.04), dur: 0.9 });
          } else this.sfx('arrow', { ...base, gain: it.gain * 0.8, dur: 0.6 });
          return true;
        }
        const fam = familyFor(ev.defId);
        const kind = fam === 'raptor' || fam === 'velo' || fam === 'trex' || fam === 'allo' || fam === 'spino' ? 'claw' : def?.attack?.damageType === 'pierce' ? 'lance' : 'swing';
        const ok = this.sfx(kind, { ...base, gain: it.gain * 0.7, dur: 0.25 });
        if (def && def.radius >= 0.5 && r() < 0.25) this.sfx('footfall', { gain: it.gain * footfallGain(def.radius), pan: it.pan, key: 'foot:' + base.key, spacing: 0.35, dur: 0.5 });
        if (fam && r() < 0.06) this.voiceAt(fam, 'attack', it.gain * 0.6, it.pan);
        return ok;
      }
      case 'hit': {
        const w = hitWeight(ev.amount);
        const name = ev.structure ? 'hitStruct' : ev.amount >= 28 ? 'hitHeavy' : 'hitLight';
        this.sfx(name, { ...base, gain: it.gain * (0.55 + 0.45 * w), dur: 0.35 });
        return true;
      }
      case 'death': {
        if (ev.structure) { this.sfx('collapse', { ...base, dur: 2.4 }); return true; }
        this.sfx('death', { ...base, gain: it.gain * 0.8, dur: 0.5 });
        const fam = familyFor(ev.defId);
        if (fam && r() < 0.35) this.voiceAt(fam, 'select', it.gain * 0.45, it.pan, 0.05);
        return true;
      }
      case 'plantStart': this.sfx('plant', { ...base, dur: 1.5 }); return true;
      case 'unplantStart': this.sfx('unplant', { ...base, dur: 1 }); return true;
      case 'planted': this.sfx('planted', { ...base, dur: 1.5 }); return true;
      case 'upgraded': {
        this.sfx(ev.tier >= 3 ? 'stone' : 'timber', { ...base, dur: 1 });
        if (ev.owner === view.localPlayer) this.sfx('fanfare', { ...base, gain: 0.8, key: 'fanfare', spacing: 1.5, delay: 0.5, dur: 1.2 });
        return true;
      }
      case 'trained': {
        this.sfx('ring', { ...base, gain: it.gain * 0.8, dur: 1.1 });
        const def = UNITS[ev.defId];
        if (def) this.sfx('footfall', { gain: it.gain * footfallGain(def.radius) * 0.8, pan: it.pan, key: 'foot:trained', spacing: 0.3, delay: 0.25, dur: 0.5 });
        return true;
      }
      case 'captureStart': this.sfx('captureStart', { ...base, dur: 1.3 }); return true;
      case 'captured': this.sfx('captured', { ...base, dur: 1.4 }); return true;
      case 'harvest': this.sfx(ev.kind === 'iron' ? 'iron' : 'coin', { ...base, gain: it.gain * 0.5, dur: 0.4 }); return true;
      case 'nodeDepleted': this.sfx('deplete', { ...base, dur: 0.6 }); return true;
      case 'bounty': this.sfx('coin', { ...base, gain: 0.7, dur: 0.4 }); return true;
      case 'command': this.sfx('command', { ...base, gain: 0.8, dur: 0.1 }); return true;
      case 'eliminated': this.sfx('eliminated', { ...base, dur: 1.5 }); return true;
      case 'alert': {
        const k = ev.kind;
        if (k === 'cant-afford') { this.ui('error'); return true; }
        const name = k === 'base-attacked' || k === 'base-captured' ? 'alertBase' : k === 'unit-attacked' || k === 'low-pop' ? 'alertLow' : 'alertSoft';
        this.sfx(name, { ...base, dur: 1.6 });
        return true;
      }
      case 'power':
        if (ev.power === 'stomp' || ev.power === 'mire') this.sfx('blast', { ...base, dur: 0.9 });
        else if (ev.power === 'banner' || ev.power === 'rain') this.sfx('fanfare', { ...base, dur: 1.2 });
        else if (ev.power === 'shieldwall') this.sfx('ring', { ...base, dur: 1.1 });
        else if (ev.power === 'mist') this.sfx('alertSoft', { ...base, dur: 1.6 });
        else this.voiceAt('trex', 'attack', it.gain, it.pan);
        return true;
      case 'levelUp': this.sfx('fanfare', { ...base, dur: 1.2 }); return true;
      case 'rankUp': this.sfx('ring', { ...base, dur: 1.1 }); return true;
      case 'championDown': this.sfx('alertLow', { ...base, dur: 1.6 }); return true;
      case 'championBack': this.sfx('ring', { ...base, dur: 1.1 }); return true;
      case 'relicDrop': this.sfx('ring', { ...base, gain: it.gain * 0.7, dur: 1.1 }); return true;
      case 'relicTaken':
      case 'decree': this.sfx('captured', { ...base, dur: 1.4 }); return true;
      case 'wave': this.sfx(ev.boss ? 'alertBase' : 'alertSoft', { ...base, dur: 1.6 }); return true;
      case 'waveCleared': this.sfx('fanfare', { ...base, dur: 1.2 }); return true;
      default: return false;
    }
  }

  private voiceAt(fam: NonNullable<ReturnType<typeof familyFor>>, kind: VoiceKind, gain: number, pan: number, delay = 0): void {
    if (!this.ready) return;
    const now = this.ctx!.currentTime;
    if (!this.gate.tryPlay('vox:' + fam, now, 1.5, 0.8)) return;
    this.emit('sfx', (s, d, t) => playVoice(s, d, fam, kind, t, Math.random), gain, pan, delay);
  }

  setMusic(mode: MusicMode, realm: Realm): void {
    this.guard(() => {
      this.wantMusic = mode === 'off' ? null : { mode, realm };
      if (!this.music || !this.ctx) return;
      if (mode === 'off') this.music.stop(); else this.music.play(mode, realm);
    });
  }

  setAmbient(kind: AmbientKind): void {
    this.guard(() => {
      this.wantAmbient = kind;
      this.ambient?.set(kind);
    });
  }

  suspend(): void { this.guard(() => { void this.ctx?.suspend().catch(() => undefined); }); }
  resume(): void { this.guard(() => { if (this.ctx) void this.ctx.resume().catch(() => undefined); }); }
}


const engine = new Engine();
export const audio: AudioEngine = engine;
/** Dev/test access to the live graph (analyser etc). Not part of the contract. */
export const audioDebug = {
  get ctx() { return engine.ctx; },
  get graph() { return engine.graph; },
};
