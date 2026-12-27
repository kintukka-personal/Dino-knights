// What the computer opponent knows and remembers. Everything here is derived from entities its player can
// see right now (isEntityVisibleTo) plus a memory of what it saw before. It never reads hidden enemy state.
import type { Difficulty } from '../../app/config';
import { UNITS } from '../../data/defs';
import { MT, Rng } from '../core';
import { unitFor } from '../entities';
import { isEntityVisibleTo } from '../vision';
import type { Command, Entity, World } from '../types';
import { makeProfile, type Profile } from './profile';

export interface Pt {
  x: number;
  y: number;
}

/** Last sighting of an enemy or neutral entity. Positions are tiles. */
export interface Seen {
  id: number;
  owner: number;
  defId: string;
  x: number;
  y: number;
  tick: number;
  tier: number;
  hpFrac: number;
}

export type RoleName = 'scout' | 'raid' | 'agent' | 'garrison' | 'hurt';
export interface Role {
  role: RoleName;
  base?: number;
}

export interface March {
  purpose: 'wave' | 'camp';
  ids: Set<number>;
  route: Pt[];
  wp: number;
  wpSince: number;
  launchValue: number;
  phase: 'advance' | 'assault';
  target: Pt;
  /** enemy planted base being attacked, if known */
  targetBase: number;
  startTick: number;
}

export interface Raid {
  phase: 'gather' | 'strike' | 'retreat';
  target: Pt | null;
  since: number;
}

export type Issue = (c: Command) => void;

export const unitValue = (defId: string): number => {
  const d = UNITS[defId];
  return d ? d.cost.feed + d.cost.iron : 0;
};
export const entValue = (e: Entity): number => unitValue(e.defId) * (0.4 + (0.6 * e.hp) / Math.max(1, e.maxHp));
export const isMilitary = (defId: string): boolean => {
  const d = UNITS[defId];
  return !!d && d.attack !== null && !d.isCarrier;
};
export const tx = (e: { x: number }): number => e.x / MT;
export const ty = (e: { y: number }): number => e.y / MT;
export const tdist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const at = (e: Entity): Pt => ({ x: e.x / MT, y: e.y / MT });

export interface Snapshot {
  tick: number;
  carriers: Entity[];
  /** planted or planting */
  bases: Entity[];
  /** every non-carrier entity of mine */
  units: Entity[];
  enemyUnits: Entity[];
  enemyBases: Entity[];
  neutrals: Entity[];
}

const FORGET_UNITS = 1800;

export class Mind {
  readonly player: number;
  readonly difficulty: Difficulty;
  readonly profile: Profile;
  readonly rng: Rng;
  /** every opposing side and where it started; sides that are out are dropped */
  rivals: { id: number; start: Pt }[] = [];
  myStart: Pt;
  /** start of the rival this side is currently planning against */
  enemyStart: Pt;
  snap: Snapshot = { tick: -1, carriers: [], bases: [], units: [], enemyUnits: [], enemyBases: [], neutrals: [] };
  seenUnits = new Map<number, Seen>();
  seenBases = new Map<number, Seen>();
  seenNeutral = new Map<number, Seen>();
  roles = new Map<number, Role>();
  /** planting sites chosen for loose carriers */
  sites = new Map<number, Pt & { since: number; last?: Pt; movedAt?: number }>();
  badSites: Pt[] = [];
  march: March | null = null;
  raid: Raid = { phase: 'gather', target: null, since: 0 };
  /** resources held back for the next upgrade or expansion */
  saving = { feed: 0, iron: 0 };
  income = { feed: 6, iron: 4 };
  lastStats = { feed: 0, iron: 0, tick: 0 };
  lastEnemyNearBase = -9999;
  lastDefend = { x: -99, y: -99, tick: -9999 };
  lastLaunchEnd = 0;
  cleared: Pt[] = [];
  scoutTarget: Pt | null = null;
  cellVisit = new Map<number, number>();
  staging: Pt = { x: 0, y: 0 };
  waves = 0;
  /** id of a base that is packing up to move to fresh ground, or 0 */
  relocating = 0;
  zones: { x: number; y: number; tick: number }[] = [];
  lastPos = new Map<number, Pt>();
  scoutLosses = 0;
  lastScoutLoss = -9999;
  /** cost of living combat units, refreshed by the army think */
  armyValueHint = 0;
  firstThink = true;
  /** this side's own unit for a job, named by a unit of the first roster */
  readonly kind: (defId: string) => string;
  /** counters for tests and tuning */
  stats = { commands: 0, waves: 0, retreats: 0, camps: 0, captures: 0, expansions: 0, defences: 0 };

  constructor(player: number, difficulty: Difficulty, world: World) {
    this.player = player;
    this.difficulty = difficulty;
    const realm = world.players[player]?.realm ?? 'crown';
    this.profile = makeProfile(realm, difficulty, world.players[player]?.rival ?? null, world.roster);
    this.kind = (id) => unitFor(world, player, id);
    const dh = difficulty === 'recruit' ? 11 : difficulty === 'warlord' ? 23 : 37;
    this.rng = new Rng((world.seed ^ Math.imul(player + 1, 0x9e3779b1) ^ Math.imul(dh, 0x85ebca6b)) >>> 0);
    const starts = world.map.starts;
    const own = [...world.entities.values()].find((e) => e.owner === player && UNITS[e.defId]?.isCarrier);
    let mine = starts[player] ?? starts[0] ?? { x: 0, y: 0 };
    if (own) {
      let best = Infinity;
      for (const s of starts) {
        const d = Math.hypot(s.x - tx(own), s.y - ty(own));
        if (d < best) {
          best = d;
          mine = s;
        }
      }
    }
    this.myStart = { x: mine.x, y: mine.y };
    const sides = world.players.filter((p) => !p.isNeutral).length;
    // Each side opens against a different rival, so opponents never all begin by planning against the same one.
    const shift = 1 + (world.seed % Math.max(1, sides - 1));
    for (let i = 0; i < sides - 1; i++) {
      const id = (player + ((shift - 1 + i) % (sides - 1)) + 1) % sides;
      const s = starts[id] ?? mine;
      const at = s.x === mine.x && s.y === mine.y ? (starts[player] ?? mine) : s;
      this.rivals.push({ id, start: { x: at.x, y: at.y } });
    }
    this.enemyStart = { ...(this.rivals[0]?.start ?? this.myStart) };
    this.staging = { x: mine.x, y: mine.y };
  }

  /** Rebuild the per-think snapshot and update memory. Idempotent within a tick. */
  observe(world: World): void {
    if (this.snap.tick === world.tick) return;
    this.dropBeaten(world);
    const me = this.player;
    const s: Snapshot = { tick: world.tick, carriers: [], bases: [], units: [], enemyUnits: [], enemyBases: [], neutrals: [] };
    const visible = new Set<number>();
    for (const e of world.entities.values()) {
      if (e.owner === me) {
        if (UNITS[e.defId]?.isCarrier) {
          s.carriers.push(e);
          if (e.state === 'planted' || e.state === 'planting') s.bases.push(e);
        } else s.units.push(e);
        continue;
      }
      const owner = world.players[e.owner];
      if (!owner || owner.eliminated) continue;
      if (!isEntityVisibleTo(world, e, me)) continue;
      visible.add(e.id);
      const seen: Seen = { id: e.id, owner: e.owner, defId: e.defId, x: tx(e), y: ty(e), tick: world.tick, tier: e.tier, hpFrac: e.hp / Math.max(1, e.maxHp) };
      if (owner.isNeutral) {
        s.neutrals.push(e);
        this.seenNeutral.set(e.id, seen);
      } else if (UNITS[e.defId]?.isCarrier) {
        if (e.state === 'planted' || e.state === 'planting') {
          s.enemyBases.push(e);
          this.seenBases.set(e.id, seen);
        } else {
          s.enemyUnits.push(e);
          this.seenUnits.set(e.id, seen);
        }
      } else {
        s.enemyUnits.push(e);
        this.seenUnits.set(e.id, seen);
      }
    }
    s.carriers.sort((a, b) => a.id - b.id);
    s.bases.sort((a, b) => a.id - b.id);
    this.snap = s;
    this.forget(world, visible);
  }

  /** Forget sides that are out, and turn to the next rival once the current one is gone or its start is known to be empty. */
  private dropBeaten(world: World): void {
    const out = (id: number): boolean => world.players[id]?.eliminated ?? true;
    if (this.rivals.some((r) => out(r.id))) {
      this.rivals = this.rivals.filter((r) => !out(r.id));
      for (const seen of [this.seenUnits, this.seenBases]) for (const [id, s] of seen) if (out(s.owner)) seen.delete(id);
    }
    const open = (r: { start: Pt }): boolean => this.cleared.every((c) => tdist(c, r.start) > 6);
    const now = this.rivals.find((r) => tdist(r.start, this.enemyStart) < 1);
    if (now && (this.rivals.length < 2 || open(now))) return;
    const next = this.rivals.find(open) ?? now ?? this.rivals[0];
    if (next) this.enemyStart = { ...next.start };
  }

  private tileVisible(world: World, p: Pt): boolean {
    const x = Math.max(0, Math.min(world.map.width - 1, Math.floor(p.x)));
    const y = Math.max(0, Math.min(world.map.height - 1, Math.floor(p.y)));
    return (world.vis[this.player] as Uint8Array)[y * world.map.width + x] === 2;
  }

  /** Drop memories the player can disprove by looking at the spot, and stale unit sightings. */
  private forget(world: World, visible: Set<number>): void {
    const mine = new Set<number>();
    for (const e of this.snap.carriers) mine.add(e.id);
    for (const [id, s] of this.seenUnits) {
      if (visible.has(id)) continue;
      if (this.tileVisible(world, s) || world.tick - s.tick > FORGET_UNITS * 2) this.seenUnits.delete(id);
    }
    for (const [id, s] of this.seenNeutral) {
      if (visible.has(id)) continue;
      if (this.tileVisible(world, s)) this.seenNeutral.delete(id);
    }
    for (const [id, s] of this.seenBases) {
      if (visible.has(id)) continue;
      if (mine.has(id) || this.tileVisible(world, s)) this.seenBases.delete(id);
    }
  }

  armyUnits(): Entity[] {
    return this.snap.units.filter((e) => isMilitary(e.defId));
  }

  roleOf(id: number): RoleName | null {
    return this.roles.get(id)?.role ?? null;
  }

  /** Combat units with no special job. */
  freeArmy(): Entity[] {
    return this.snap.units.filter((e) => isMilitary(e.defId) && !this.roles.has(e.id) && !this.inMarch(e.id));
  }

  inMarch(id: number): boolean {
    return this.march?.ids.has(id) ?? false;
  }

  /** Estimated fighting value of the strongest rival, from recent sightings. */
  enemyValue(tick: number): number {
    const v = new Map<number, number>();
    for (const s of this.seenUnits.values()) {
      if (tick - s.tick > FORGET_UNITS || !isMilitary(s.defId)) continue;
      v.set(s.owner, (v.get(s.owner) ?? 0) + unitValue(s.defId) * (0.4 + 0.6 * s.hpFrac));
    }
    return Math.max(0, ...v.values());
  }

  /** Recent enemy units by def id. */
  enemyMix(tick: number): Map<string, number> {
    const out = new Map<string, number>();
    for (const s of this.seenUnits.values()) {
      if (tick - s.tick > FORGET_UNITS || !isMilitary(s.defId)) continue;
      out.set(s.defId, (out.get(s.defId) ?? 0) + 1);
    }
    return out;
  }

  /** What a human would assume about an enemy they have not fully scouted. */
  enemyEstimate(tick: number): number {
    return Math.max(this.enemyValue(tick), 500 + tick * 0.05);
  }

  /** Forget roles of dead units. A dead scout or raider marks the spot as dangerous for a while. */
  clearRoles(world: World): void {
    for (const [id, r] of this.roles) {
      if (world.entities.has(id)) continue;
      this.roles.delete(id);
      const last = this.lastPos.get(id);
      if (last && (r.role === 'scout' || r.role === 'raid')) {
        this.zones.push({ x: last.x, y: last.y, tick: world.tick });
        if (r.role === 'scout') {
          this.scoutLosses++;
          this.lastScoutLoss = world.tick;
          this.scoutTarget = null;
        }
      }
      this.lastPos.delete(id);
    }
    this.zones = this.zones.filter((z) => world.tick - z.tick < 4800);
  }

  /** Places small groups should keep away from: remembered warbands and the spots where our scouts and raiders died. */
  hazards(): Pt[] {
    const out: Pt[] = this.zones.map((z) => ({ x: z.x, y: z.y }));
    const seen: { x: number; y: number; n: number }[] = [];
    for (const s of this.seenNeutral.values()) {
      const g = seen.find((q) => Math.hypot(q.x / q.n - s.x, q.y / q.n - s.y) < 7);
      if (g) {
        g.x += s.x;
        g.y += s.y;
        g.n++;
      } else seen.push({ x: s.x, y: s.y, n: 1 });
    }
    for (const g of seen) out.push({ x: g.x / g.n, y: g.y / g.n });
    return out;
  }

  needScout(tick: number): boolean {
    if ([...this.roles.values()].some((r) => r.role === 'scout')) return false;
    return this.scoutLosses < 2 || tick - this.lastScoutLoss > 2400;
  }
}

/** Issue helpers that never send an empty group (an empty group is a rejected command). */
export function cmdMove(m: Mind, issue: Issue, ids: number[], p: Pt, attack: boolean): void {
  if (ids.length === 0) return;
  m.stats.commands++;
  issue({ type: attack ? 'attackMove' : 'move', player: m.player, ids, x: Math.round(p.x * MT), y: Math.round(p.y * MT) });
}

export function centroid(es: Entity[]): Pt {
  let x = 0;
  let y = 0;
  for (const e of es) {
    x += e.x;
    y += e.y;
  }
  const n = Math.max(1, es.length);
  return { x: x / n / MT, y: y / n / MT };
}
