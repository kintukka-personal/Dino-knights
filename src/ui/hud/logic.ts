// Pure HUD logic: subgroups, command card layout, reasons, queue maths. No DOM in here so it can be tested in node.
import { BASE_TIERS, DAMAGE_MATRIX, REALMS, TRAIT, UNITS, UNIT_ORDER, hasTrait, isInfiltrator, isRanged, type Cost, type DamageType, type Realm, type UnitDef } from '../../data/defs';
import type { Game } from '../../game';
import { SPEEDS } from '../../game';
import { TICK_RATE } from '../../sim/core';
import { canAfford, canTrain, popUsed, trainCost, trainTicks, upgradeCost, upgradeTicks } from '../../sim/world';
import { rosterOf } from '../../sim/entities';
import type { Entity, QueueItem, World } from '../../sim/types';

export const QUEUE_SLOTS = 5;
export const HUD_SPEEDS: readonly number[] = SPEEDS.filter((s) => s <= 4);

/** Command card keys in grid order: Q W E R T / A S D F G. */
export const GRID_KEYS = ['Q', 'W', 'E', 'R', 'T', 'A', 'S', 'D', 'F', 'G'] as const;

export type ActionId = 'move' | 'attackMove' | 'stop' | 'hold' | 'capture' | 'plant' | 'unplant' | 'upgrade' | 'rally' | 'train';
export type SubgroupKind = 'base' | 'carrier' | 'unit';

export interface Subgroup {
  key: string;
  kind: SubgroupKind;
  defId: string;
  entities: Entity[];
}

export interface HudState {
  /** key of the subgroup chosen with Tab or a click; falls back to the first when absent */
  active: string | null;
  chip: { text: string; until: number } | null;
  baseCycle: number;
  lastGroupTap: { n: number; at: number };
  lastHeroTap: number;
}

const states = new WeakMap<object, HudState>();

/** Shared between the HUD and the hotkeys so both agree on the active subgroup. */
export function hudState(game: object): HudState {
  let s = states.get(game);
  if (!s) {
    s = { active: null, chip: null, baseCycle: -1, lastGroupTap: { n: 0, at: -1e9 }, lastHeroTap: -1e9 };
    states.set(game, s);
  }
  return s;
}

export const isCarrierDef = (defId: string): boolean => UNITS[defId]?.isCarrier === true;
export const isBase = (e: Entity): boolean => isCarrierDef(e.defId) && (e.state === 'planted' || e.state === 'unplanting');

export function subgroupKey(e: Entity): string {
  if (isBase(e)) return 'base';
  if (isCarrierDef(e.defId)) return 'carrier';
  return e.defId;
}

function groupRank(key: string): number {
  if (key === 'carrier') return 200;
  if (key === 'base') return 201;
  if (key === 'champion') return -1;
  const i = UNIT_ORDER.indexOf(key);
  return i < 0 ? 100 : i;
}

export function buildSubgroups(entities: readonly Entity[]): Subgroup[] {
  const map = new Map<string, Subgroup>();
  for (const e of entities) {
    const key = subgroupKey(e);
    let g = map.get(key);
    if (!g) {
      g = { key, kind: key === 'base' ? 'base' : key === 'carrier' ? 'carrier' : 'unit', defId: e.defId, entities: [] };
      map.set(key, g);
    }
    g.entities.push(e);
  }
  return [...map.values()].sort((a, b) => groupRank(a.key) - groupRank(b.key));
}

export function activeSubgroup(game: Game, groups?: Subgroup[]): Subgroup | null {
  const gs = groups ?? buildSubgroups(game.selectedEntities());
  if (gs.length === 0) return null;
  const st = hudState(game);
  return gs.find((g) => g.key === st.active) ?? (gs[0] as Subgroup);
}

export function setActiveSubgroup(game: Game, key: string): void {
  hudState(game).active = key;
}

/** Tab: move to the next subgroup (or the previous with `back`). Returns false when there is nothing to cycle. */
export function cycleSubgroup(game: Game, back = false): boolean {
  const gs = buildSubgroups(game.selectedEntities());
  if (gs.length === 0) return false;
  const cur = activeSubgroup(game, gs) as Subgroup;
  const i = gs.indexOf(cur);
  const next = gs[(i + (back ? gs.length - 1 : 1)) % gs.length] as Subgroup;
  hudState(game).active = next.key;
  return true;
}

// ---- formatting ----------------------------------------------------------------------------

export const tierName = (t: number): string => BASE_TIERS[t - 1]?.name ?? `Tier ${t}`;
export const secs = (ticks: number): number => ticks / TICK_RATE;
export const fmtSecs = (s: number): string => (s >= 10 ? String(Math.round(s)) : String(Math.round(s * 10) / 10)) + ' s';
export const costText = (c: Cost): string => `${c.feed} feed, ${c.iron} iron`;

export function popTone(used: number, cap: number): 'ok' | 'warn' | 'full' {
  if (cap <= 0) return 'ok';
  if (used >= cap) return 'full';
  return used / cap >= 0.85 ? 'warn' : 'ok';
}

export function queueProgress(item: Pick<QueueItem, 'remaining' | 'total'>): number {
  return item.total <= 0 ? 1 : Math.min(1, Math.max(0, 1 - item.remaining / item.total));
}

/** Seconds until the whole queue finishes. */
export function queueEta(queue: readonly QueueItem[]): number {
  let t = 0;
  for (const q of queue) t += q.remaining;
  return secs(t);
}

export function upgradeProgress(world: World, base: Entity): number {
  const next = BASE_TIERS[base.tier];
  if (!base.upgrading || !next) return 0;
  const total = upgradeTicks(world, base.owner, base.tier);
  return total <= 0 ? 1 : Math.min(1, Math.max(0, 1 - base.timer / total));
}

export function captureFraction(base: Entity): number {
  const threshold = (4 + base.tier * 2) * TICK_RATE;
  return Math.min(1, Math.max(0, base.captureProgress / threshold));
}

export function stateLabel(e: Entity): string {
  const def = UNITS[e.defId];
  if (def?.isCarrier) {
    if (e.upgrading) return 'Upgrading';
    if (e.state === 'planted') return e.queue.length > 0 ? 'Training' : 'Ready';
    if (e.state === 'planting') return 'Setting up';
    if (e.state === 'unplanting') return 'Packing up';
  }
  switch (e.order.type) {
    case 'attackMove': return e.target !== 0 ? 'Fighting' : 'Advancing';
    case 'attack': return 'Attacking';
    case 'capture': return 'Capturing';
    case 'move': return 'Moving';
    default: break;
  }
  if (e.target !== 0) return 'Fighting';
  if (e.order.type === 'hold') return 'Holding';
  return e.state === 'moving' ? 'Moving' : 'Idle';
}

export interface UnitStats {
  hp: number;
  maxHp: number;
  armor: string;
  damage: number | null;
  damageType: DamageType | null;
  dps: number | null;
  range: number | null;
  minRange: number | null;
  splash: number | null;
  canHitAir: boolean;
  vet: boolean;
}

export function unitStats(e: Entity): UnitStats | null {
  const def = UNITS[e.defId];
  if (!def) return null;
  const a = def.attack;
  const dmg = a ? a.damage * (1 + e.vet.damage) : null;
  return {
    hp: Math.ceil(e.hp), maxHp: e.maxHp, armor: def.armor,
    damage: dmg === null ? null : Math.round(dmg),
    damageType: a?.damageType ?? null,
    dps: a && dmg !== null ? Math.round((dmg / a.cooldown) * 10) / 10 : null,
    range: a?.range ?? null, minRange: a?.minRange ?? null, splash: a?.splash ?? null,
    canHitAir: a?.canHitAir ?? false,
    vet: e.vet.hp > 0 || e.vet.damage > 0,
  };
}

/** Best multipliers of a damage type, as a short text for tooltips. */
export function damageNote(type: DamageType): string {
  const row = DAMAGE_MATRIX[type];
  return (Object.keys(row) as (keyof typeof row)[]).map((k) => `${k} x${row[k]}`).join(', ');
}

// ---- who beats whom ------------------------------------------------------------------------

/**
 * How well `a` does against `b` for the same money: damage race times staying power, over cost squared.
 * 1 is an even trade. Traits that count in this match-up are included, at half strength when they only apply for part of a fight.
 */
export function tradeScore(a: UnitDef, b: UnitDef): number {
  const hit = (x: UnitDef, y: UnitDef): number => {
    if (!x.attack || (y.layer === 'air' && !x.attack.canHitAir)) return 0;
    let d = (x.attack.damage / x.attack.cooldown) * DAMAGE_MATRIX[x.attack.damageType][y.armor];
    if (hasTrait(x, 'ram') && y.isCarrier) d *= TRAIT.ram;
    if (hasTrait(x, 'skyshot') && y.layer === 'air') d *= TRAIT.skyshot;
    for (const t of ['finish', 'frenzy'] as const) if (hasTrait(x, t)) d *= (1 + TRAIT[t]) / 2;
    if (hasTrait(y, 'brace')) d *= (1 + TRAIT.brace) / 2;
    if (hasTrait(y, 'shell') && isRanged(x)) d *= TRAIT.shell;
    return d * (1 + (x.attack.splash ?? 0) * 0.5) * (1 + Math.max(0, x.attack.range - 2) * 0.05);
  };
  const cost = (u: UnitDef): number => u.cost.feed + u.cost.iron;
  const mine = (hit(a, b) * a.hp) / cost(a) ** 2;
  const theirs = (Math.max(1, hit(b, a)) * b.hp) / cost(b) ** 2;
  return mine / theirs;
}

const fighters = (ids: readonly string[]): UnitDef[] => ids.map((id) => UNITS[id] as UnitDef).filter((u) => u.attack !== null && !isInfiltrator(u.id) && !hasTrait(u, 'mend'));

/** Every unit this side's enemies can train. */
export function rivalUnits(world: World, player: number): readonly string[] {
  const foes = world.players.filter((p) => p.id !== player && !p.isNeutral);
  return foes.length > 0 ? [...new Set(foes.flatMap((p) => rosterOf(world, p.id)))] : UNIT_ORDER;
}

/** Up to `n` unit names out of `ids` that beat this one for the same money, best first. */
export function beatenBy(def: UnitDef, ids: readonly string[], n = 3): string[] {
  return fighters(ids).filter((u) => u.id !== def.id).map((u) => ({ u, s: tradeScore(u, def) })).filter((x) => x.s > 0 && (def.isCarrier || def.isChampion || x.s > 1.05)).sort((x, y) => y.s - x.s).slice(0, n).map((x) => x.u.name);
}

export function beats(def: UnitDef, ids: readonly string[], n = 3): string[] {
  if (!def.attack) return [];
  return fighters(ids).filter((u) => u.id !== def.id).map((u) => ({ u, s: tradeScore(def, u) })).filter((x) => x.s > 1.05).sort((x, y) => y.s - x.s).slice(0, n).map((x) => x.u.name);
}

// ---- upgrade / plant info ------------------------------------------------------------------

export interface UpgradeInfo {
  nextTier: number | null;
  name: string;
  cost: Cost | null;
  seconds: number;
  unlocks: string[];
  popCap: number;
  blurb: string;
  enabled: boolean;
  reason?: string;
}

export function upgradeInfo(world: World, base: Entity): UpgradeInfo {
  const next = BASE_TIERS[base.tier];
  const cost = upgradeCost(world, base.owner, base.tier);
  if (!next || !cost) {
    return { nextTier: null, name: 'Citadel', cost: null, seconds: 0, unlocks: [], popCap: 0, blurb: '', enabled: false, reason: 'This base is fully upgraded.' };
  }
  const unlocks = rosterOf(world, base.owner).map((id) => UNITS[id] as UnitDef).filter((u) => u.minTier === next.tier).map((u) => u.name);
  const info: UpgradeInfo = {
    nextTier: next.tier, name: next.name, cost, seconds: upgradeTicks(world, base.owner, base.tier) / TICK_RATE, unlocks,
    popCap: next.popCap, blurb: next.blurb, enabled: true,
  };
  const p = world.players[base.owner];
  if (base.state !== 'planted') return { ...info, enabled: false, reason: 'Occupy land first.' };
  if (base.upgrading) return { ...info, enabled: false, reason: 'This base is already upgrading.' };
  if (p && !canAfford(p, cost)) {
    return { ...info, enabled: false, reason: `Needs ${cost.feed} feed and ${cost.iron} iron. You have ${Math.floor(p.feed)} and ${Math.floor(p.iron)}.` };
  }
  return info;
}

export interface Availability {
  enabled: boolean;
  reason?: string;
}

export function packUpInfo(base: Entity): Availability {
  if (base.state !== 'planted') return { enabled: false, reason: "This Siege Corps isn't a base yet." };
  if (base.upgrading) return { enabled: false, reason: 'Wait for the upgrade to finish before you pack up.' };
  if (base.queue.length > 0) return { enabled: false, reason: 'Finish or cancel the units in training before you pack up.' };
  return { enabled: true };
}

// ---- command card --------------------------------------------------------------------------

export interface CardSlot {
  index: number;
  kind: 'empty' | 'action' | 'train';
  hotkey: string;
  action?: ActionId;
  defId?: string;
  enabled: boolean;
  reason?: string;
  /** training locked by base tier */
  locked: boolean;
  lockTier: number;
  /** valid but not affordable right now (drawn dim) */
  dim: boolean;
  /** command mode is on for this action */
  toggled: boolean;
}

const emptySlot = (index: number): CardSlot => ({ index, kind: 'empty', hotkey: '', enabled: false, locked: false, lockTier: 0, dim: false, toggled: false });

function actionSlot(index: number, action: ActionId, hotkey: string, a: Availability, toggled = false): CardSlot {
  return { index, kind: 'action', action, hotkey, enabled: a.enabled, reason: a.reason, locked: false, lockTier: 0, dim: false, toggled };
}

/** The base that should receive a train order: the subgroup base with the shortest queue that can take it. */
export function pickTrainBase(world: World, bases: readonly Entity[], defId: string): Entity | null {
  let best: Entity | null = null;
  for (const b of bases) {
    if (!canTrain(world, b.id, defId).ok) continue;
    if (!best || b.queue.length < best.queue.length) best = b;
  }
  return best;
}

export function trainSlot(world: World, bases: readonly Entity[], defId: string, index: number): CardSlot {
  const def = UNITS[defId] as UnitDef;
  const locked = def.minTier > Math.max(...bases.map((b) => b.tier));
  const best = pickTrainBase(world, bases, defId);
  // With several bases, explain using the highest-tier one.
  const reasonBase = bases.reduce((a, b) => (b.tier > a.tier ? b : a), bases[0] as Entity);
  const reason = best ? undefined : canTrain(world, reasonBase.id, defId).reason;
  return {
    index, kind: 'train', hotkey: GRID_KEYS[index] ?? '', defId, enabled: !!best, reason,
    locked, lockTier: locked ? def.minTier : 0, dim: !best && !locked, toggled: false,
  };
}

export function cardLayout(game: Game, sub: Subgroup | null): CardSlot[] {
  const slots: CardSlot[] = Array.from({ length: GRID_KEYS.length }, (_, i) => emptySlot(i));
  if (!sub) return slots;
  const w = game.world;
  if (sub.kind === 'base') {
    const bases = sub.entities;
    rosterOf(w, game.localPlayer).forEach((defId, i) => {
      slots[i] = trainSlot(w, bases, defId, i);
    });
    return slots;
  }
  if (sub.kind === 'carrier') {
    const c = sub.entities[0] as Entity;
    slots[0] = actionSlot(0, 'plant', 'P', { enabled: c.state === 'idle' || c.state === 'moving', reason: 'Wait for this Siege Corps to finish setting up or packing up.' });
    slots[1] = actionSlot(1, 'stop', 'S', { enabled: true });
    return slots;
  }
  const canAttack = sub.entities.some((e) => UNITS[e.defId]?.attack);
  slots[0] = actionSlot(0, 'attackMove', 'A', { enabled: canAttack, reason: 'Nothing selected can attack. Select units that can fight.' }, game.commandMode === 'attackMove');
  slots[1] = actionSlot(1, 'stop', 'S', { enabled: true });
  slots[2] = actionSlot(2, 'hold', 'D', { enabled: canAttack, reason: 'Nothing selected can hold position. Select units that can fight.' }, canAttack && sub.entities.every((e) => e.post || !UNITS[e.defId]?.attack));
  if (isInfiltrator(sub.defId)) slots[3] = actionSlot(3, 'capture', '', { enabled: true });
  return slots;
}

/** Base action strip shown beside the portrait for a planted base. */
export interface BaseActions {
  upgrade: UpgradeInfo;
  unplant: Availability;
  rally: Availability;
}

export function baseActions(world: World, base: Entity): BaseActions {
  return { upgrade: upgradeInfo(world, base), unplant: packUpInfo(base), rally: { enabled: base.state === 'planted', reason: 'Occupy land first.' } };
}

export function trainStats(world: World, base: Entity, defId: string): { cost: Cost; seconds: number; pop: number } {
  const def = UNITS[defId] as UnitDef;
  return { cost: trainCost(world, base.owner, defId), seconds: secs(trainTicks(world, base.id, defId)), pop: def.pop };
}

export function popOf(world: World, player: number): { used: number; cap: number } {
  const p = world.players[player];
  return { used: p ? p.pop : popUsed(world, player), cap: p ? p.popCap : 0 };
}

export const realmName = (r: Realm): string => REALMS[r].name;
