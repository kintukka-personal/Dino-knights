/** Typed settings store. Persists to localStorage (failures are ignored) and emits change events. */
import { SLOTS, type PowerSlot } from '../../data/champions';

export interface Volumes {
  master: number;
  sfx: number;
  music: number;
  ambient: number;
}

export interface Settings {
  /** 0.8 to 1.4 */
  uiScale: number;
  volumes: Volumes;
  edgeScroll: boolean;
  showFps: boolean;
  /** step-by-step advice in skirmishes and Last Stand */
  showTips: boolean;
  reducedMotion: boolean;
  /** the minimap in the corner */
  showMap: boolean;
  /** selected units move at the speed of the slowest one */
  marchTogether: boolean;
  /** champion powers that cast themselves, by slot: 0 is Q, 1 is W, 2 is E */
  autoPowers: PowerSlot[];
  /** simulation speed multiplier a new game starts at */
  defaultSpeed: number;
}

export const DEFAULT_SETTINGS: Settings = {
  uiScale: 1,
  volumes: { master: 0.8, sfx: 0.8, music: 0.6, ambient: 0.6 },
  edgeScroll: true,
  showFps: false,
  showTips: true,
  reducedMotion: false,
  showMap: true,
  marchTogether: false,
  autoPowers: [],
  defaultSpeed: 1,
};

export const SPEEDS = [0.5, 1, 1.5, 2] as const;
export const UI_SCALE_RANGE = { min: 0.8, max: 1.4, step: 0.05 } as const;

const KEY = 'dino-knights.settings.v1';
type Listener = (s: Readonly<Settings>, changed: readonly (keyof Settings)[]) => void;

function clamp(n: unknown, lo: number, hi: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function sanitize(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const v = (r.volumes && typeof r.volumes === 'object' ? r.volumes : {}) as Partial<Record<keyof Volumes, unknown>>;
  return {
    uiScale: clamp(r.uiScale, UI_SCALE_RANGE.min, UI_SCALE_RANGE.max, d.uiScale),
    volumes: {
      master: clamp(v.master, 0, 1, d.volumes.master),
      sfx: clamp(v.sfx, 0, 1, d.volumes.sfx),
      music: clamp(v.music, 0, 1, d.volumes.music),
      ambient: clamp(v.ambient, 0, 1, d.volumes.ambient),
    },
    edgeScroll: bool(r.edgeScroll, d.edgeScroll),
    showTips: bool(r.showTips, d.showTips),
    showFps: bool(r.showFps, d.showFps),
    reducedMotion: bool(r.reducedMotion, d.reducedMotion),
    showMap: bool(r.showMap, d.showMap),
    marchTogether: bool(r.marchTogether, d.marchTogether),
    // Settings saved before each realm had its own powers name them.
    autoPowers: SLOTS.filter((i) => Array.isArray(r.autoPowers) && (r.autoPowers.includes(i) || r.autoPowers.includes(['stomp', 'banner', 'roar'][i]))),
    defaultSpeed: clamp(r.defaultSpeed, 0.5, 4, d.defaultSpeed),
  };
}

function load(): Settings {
  try {
    const text = localStorage.getItem(KEY);
    if (text) return sanitize(JSON.parse(text));
  } catch {
    /* storage unavailable or corrupt: use defaults */
  }
  return sanitize({});
}

class SettingsStore {
  private value: Settings = load();
  private listeners = new Set<Listener>();

  constructor() {
    this.apply();
  }

  get(): Readonly<Settings> {
    return this.value;
  }

  set(patch: Partial<Omit<Settings, 'volumes'>> & { volumes?: Partial<Volumes> }): void {
    const next = sanitize({ ...this.value, ...patch, volumes: { ...this.value.volumes, ...patch.volumes } });
    const changed = (Object.keys(next) as (keyof Settings)[]).filter(
      (k) => JSON.stringify(next[k]) !== JSON.stringify(this.value[k]),
    );
    if (!changed.length) return;
    this.value = next;
    this.apply();
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    for (const l of [...this.listeners]) l(next, changed);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dk:settings', { detail: { settings: next, changed } }));
  }

  reset(): void {
    this.set(structuredClone(DEFAULT_SETTINGS));
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Writes --ui-scale and the reduced-motion flag onto the document. */
  private apply(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.style.setProperty('--ui-scale', String(this.value.uiScale));
    root.dataset.reducedMotion = this.value.reducedMotion ? 'true' : 'false';
  }
}

export const settings = new SettingsStore();
