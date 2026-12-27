// Build order, tech schedule, expansion and unit choice.
import { BASE_TIERS, DAMAGE_MATRIX, UNITS, isInfiltrator, type UnitDef } from '../../data/defs';
import { MT, TICK_RATE } from '../core';
import { layerOf } from '../entities';
import { GRASS, terrainAt, tileIndex } from '../map';
import { findPath, nearestPassable } from '../pathfinding';
import { canAfford, canTrain, popCapOf, popUsed, trainCost, upgradeCost } from '../production';
import type { Entity, World } from '../types';
import { cmdMove, entValue, isMilitary, tdist, unitValue, type Issue, type Mind, type Pt } from './mind';

const SPACING = 7;
const ROLE_TYPES = { has: isInfiltrator };

/** Can a base be planted with its centre on tile (x, y)? Mirrors the checks in commands.ts. */
export function plantable(world: World, x: number, y: number, known: Pt[]): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (terrainAt(world.map, x + dx, y + dy) !== GRASS) return false;
      if (world.map.blocked[tileIndex(world.map, x + dx, y + dy)] !== 0) return false;
    }
  }
  const c = { x: x + 0.5, y: y + 0.5 };
  return known.every((k) => tdist(k, c) >= SPACING + 0.05);
}

/** Entity-level plant check, exactly what the sim will test. */
function plantOk(world: World, e: Entity, known: Pt[]): boolean {
  const x = Math.floor(e.x / MT);
  const y = Math.floor(e.y / MT);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (terrainAt(world.map, x + dx, y + dy) !== GRASS) return false;
  const here = { x: e.x / MT, y: e.y / MT };
  return known.every((k) => tdist(k, here) >= SPACING + 0.05);
}

/** Positions that block planting: every planted base we know about, plus the enemy start we assume is held. */
function blockers(m: Mind, world: World, self?: Entity): Pt[] {
  const out: Pt[] = [];
  for (const e of world.entities.values()) {
    if (e === self || !UNITS[e.defId]?.isCarrier) continue;
    if (e.owner === m.player ? e.state === 'planted' || e.state === 'planting' : false) out.push({ x: e.x / MT, y: e.y / MT });
  }
  for (const s of m.seenBases.values()) out.push({ x: s.x, y: s.y });
  return out;
}

function spiralPlantable(world: World, from: Pt, known: Pt[], maxR: number): Pt | null {
  const fx = Math.floor(from.x);
  const fy = Math.floor(from.y);
  let best: Pt | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= maxR; r++) {
    for (let y = fy - r; y <= fy + r; y++) {
      for (let x = fx - r; x <= fx + r; x++) {
        if (Math.max(Math.abs(x - fx), Math.abs(y - fy)) !== r) continue;
        if (!plantable(world, x, y, known)) continue;
        const d = (x - fx) ** 2 + (y - fy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Where to put the first base. If the spot the carrier stands on already covers both feed and iron, plant at once;
 * otherwise slide to the nearby tile that covers the most nodes (an Outpost with no feed in reach can never upgrade).
 */
function bestStartSite(m: Mind, world: World, c: Entity, known: Pt[]): Pt | null {
  const here = { x: c.x / MT, y: c.y / MT };
  const vis = world.vis[m.player] as Uint8Array;
  const w = world.map.width;
  const nodes = world.map.nodes.filter((n) => n.amount > 0 && (vis[n.y * w + n.x] ?? 0) >= 1 && Math.hypot(n.x + 0.5 - here.x, n.y + 0.5 - here.y) < 14);
  const radius = BASE_TIERS[0]?.buildRadius ?? 6;
  const cover = (p: Pt): { feed: number; iron: number } => {
    let feed = 0;
    let iron = 0;
    for (const n of nodes) {
      if (Math.hypot(n.x + 0.5 - p.x, n.y + 0.5 - p.y) > radius) continue;
      if (n.kind === 'feed') feed++;
      else iron++;
    }
    return { feed, iron };
  };
  const score = (p: Pt): number => {
    const k = cover(p);
    return k.feed + k.iron + (k.feed > 0 && k.iron > 0 ? 5 : 0) + Math.min(k.feed, k.iron) - tdist(p, here) * 0.35;
  };
  const cur = cover(here);
  if (plantOk(world, c, known) && cur.feed >= 2 && cur.iron >= 1) return here;
  let best: Pt | null = plantOk(world, c, known) ? here : null;
  let bestScore = best ? score(best) : -Infinity;
  const fx = Math.floor(here.x);
  const fy = Math.floor(here.y);
  for (let y = fy - 6; y <= fy + 6; y++) {
    for (let x = fx - 6; x <= fx + 6; x++) {
      if (!plantable(world, x, y, known)) continue;
      const p = { x: x + 0.5, y: y + 0.5 };
      const sc = score(p);
      if (sc > bestScore + 1) {
        bestScore = sc;
        best = p;
      }
    }
  }
  return best ?? spiralPlantable(world, here, known, 10);
}

function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Best unclaimed resource cluster to plant on: many explored nodes, near home, away from camps and the enemy. */
export function pickExpansionSite(m: Mind, world: World, carrier: Entity): Pt | null {
  const vis = world.vis[m.player] as Uint8Array;
  const w = world.map.width;
  const known = blockers(m, world, carrier);
  const covered = (n: { x: number; y: number }): boolean =>
    m.snap.bases.some((b) => Math.hypot(n.x + 0.5 - b.x / MT, n.y + 0.5 - b.y / MT) <= (BASE_TIERS[b.tier - 1]?.buildRadius ?? 6) + 0.5);
  const nodes = world.map.nodes.filter((n) => n.amount > 0 && (vis[n.y * w + n.x] ?? 0) >= 1 && !covered(n));
  const home = m.snap.bases[0] ? { x: (m.snap.bases[0] as Entity).x / MT, y: (m.snap.bases[0] as Entity).y / MT } : m.myStart;
  const layer = layerOf(world, carrier);
  let best: Pt | null = null;
  let bestScore = -Infinity;
  const tried = new Set<string>();
  for (const n of nodes) {
    const near = nodes.filter((o) => Math.hypot(o.x - n.x, o.y - n.y) <= 5);
    if (near.length < 2) continue;
    const cx = Math.round(near.reduce((a, o) => a + o.x, 0) / near.length);
    const cy = Math.round(near.reduce((a, o) => a + o.y, 0) / near.length);
    const key = `${cx},${cy}`;
    if (tried.has(key)) continue;
    tried.add(key);
    const site = spiralPlantable(world, { x: cx, y: cy }, known, 3);
    if (!site) continue;
    if (m.badSites.some((b) => tdist(b, site) < 3)) continue;
    if (tdist(site, m.enemyStart) < 24 || m.rivals.some((r) => tdist(site, r.start) < 16)) continue;
    if ([...m.seenNeutral.values()].some((s) => tdist(s, site) < 11)) continue;
    if ([...m.seenBases.values()].some((s) => tdist(s, site) < 16)) continue;
    let count = 0;
    for (const o of nodes) if (Math.hypot(o.x + 0.5 - site.x, o.y + 0.5 - site.y) <= 6) count++;
    if (count < 2) continue;
    // A carrier cannot squeeze past a planted base: keep the straight route clear of ours.
    const here = { x: carrier.x / MT, y: carrier.y / MT };
    if (m.snap.bases.some((b) => segmentDistance({ x: b.x / MT, y: b.y / MT }, here, site) < 4.2 && tdist(here, { x: b.x / MT, y: b.y / MT }) > 0.5)) continue;
    const score = count * 10 - tdist(site, home) * 0.9 + (count >= 3 ? 12 : 0) + (tdist(site, m.enemyStart) > tdist(home, m.enemyStart) ? 6 : 0);
    if (score <= bestScore) continue;
    if (findPath(world.map, layer, carrier.x, carrier.y, Math.round(site.x * MT), Math.round(site.y * MT)).length === 0) continue;
    bestScore = score;
    best = site;
  }
  return best;
}

interface Budget {
  feed: number;
  iron: number;
  pop: number;
}

function spend(b: Budget, defId: string): void {
  const c = UNITS[defId]?.cost;
  if (!c) return;
  b.feed -= c.feed;
  b.iron -= c.iron;
  b.pop -= UNITS[defId]?.pop ?? 0;
}

function trackIncome(m: Mind, world: World): void {
  const p = world.players[m.player];
  if (!p) return;
  const dt = (world.tick - m.lastStats.tick) / TICK_RATE;
  if (dt >= 5) {
    const f = (p.stats.feedGathered - m.lastStats.feed) / dt;
    const i = (p.stats.ironGathered - m.lastStats.iron) / dt;
    m.income.feed = m.income.feed * 0.5 + f * 0.5;
    m.income.iron = m.income.iron * 0.5 + i * 0.5;
    m.lastStats = { feed: p.stats.feedGathered, iron: p.stats.ironGathered, tick: world.tick };
  }
}

const seconds = (world: World): number => world.tick / TICK_RATE;

/** Move and plant loose Siege Corps. The first one plants where it stands. */
function handleCarriers(m: Mind, world: World, issue: Issue): void {
  const snap = m.snap;
  for (const c of snap.carriers) {
    if (c.state !== 'idle' && c.state !== 'moving') {
      // A base packing up to relocate keeps the site it is leaving for.
      if (c.id !== m.relocating || c.state !== 'unplanting') m.sites.delete(c.id);
      continue;
    }
    if (c.upgrading) continue;
    const known = blockers(m, world, c);
    let site = m.sites.get(c.id);
    if (!site) {
      let pick: Pt | null = null;
      if (snap.bases.length === 0) {
        pick = bestStartSite(m, world, c, known);
      } else {
        pick = pickExpansionSite(m, world, c);
        if (!pick && world.tick - (m.sites.get(-1)?.since ?? 0) > 60 * TICK_RATE) {
          // Nothing scouted yet: settle on open ground off to the side of home so the carrier is not idle for ever.
          const base = snap.bases[0] as Entity;
          const dir = { x: Math.sign(m.enemyStart.x - base.x / MT) || 1, y: Math.sign(m.enemyStart.y - base.y / MT) || 1 };
          pick = spiralPlantable(world, { x: base.x / MT + dir.x * 9, y: base.y / MT + dir.y * 9 }, known, 6);
        }
      }
      if (!pick) continue;
      site = { ...pick, since: world.tick };
      m.sites.set(c.id, site);
      if (snap.bases.length > 0) m.stats.expansions++;
      issueEscort(m, world, issue, c, site);
    }
    const here = { x: c.x / MT, y: c.y / MT };
    if (tdist(here, site) <= 1.3) {
      if (plantOk(world, c, known)) {
        m.stats.commands++;
        issue({ type: 'plant', player: m.player, id: c.id });
      } else {
        m.badSites.push({ x: site.x, y: site.y });
        m.sites.delete(c.id);
      }
    } else {
      // A carrier that has not moved for 20 seconds is wedged against something: give that site up.
      if (!site.last || tdist(site.last, here) > 0.6) {
        site.last = here;
        site.movedAt = world.tick;
      } else if (world.tick - (site.movedAt ?? world.tick) > 20 * TICK_RATE) {
        m.badSites.push({ x: site.x, y: site.y });
        m.sites.delete(c.id);
        continue;
      }
      if (c.state === 'idle' || world.tick - site.since > 40 * TICK_RATE) {
        site.since = world.tick;
        cmdMove(m, issue, [c.id], site, false);
      }
    }
  }
}

/** Send a few units along with an expansion carrier; they stay on as its garrison. */
function issueEscort(m: Mind, world: World, issue: Issue, carrier: Entity, site: Pt): void {
  if (m.snap.bases.length === 0 || m.profile.garrison <= 0) return;
  const free = m.freeArmy().sort((a, b) => entValue(b) - entValue(a));
  const picks = free.slice(0, m.profile.garrison);
  for (const u of picks) m.roles.set(u.id, { role: 'garrison', base: carrier.id });
  cmdMove(m, issue, picks.map((u) => u.id), site, true);
  void world;
}

function stagingPoint(m: Mind, world: World): Pt {
  const base = m.snap.bases[0];
  if (!base) return m.staging;
  const from = { x: base.x / MT, y: base.y / MT };
  const dx = m.enemyStart.x - from.x;
  const dy = m.enemyStart.y - from.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const want = { x: Math.round(from.x + (dx / len) * 8), y: Math.round(from.y + (dy / len) * 8) };
  const p = nearestPassable(world.map, 'land', want.x, want.y);
  return p ? { x: p.x + 0.5, y: p.y + 0.5 } : from;
}

function setRallies(m: Mind, world: World, issue: Issue): void {
  m.staging = stagingPoint(m, world);
  for (const b of m.snap.bases) {
    if (b.state !== 'planted') continue;
    const want = b.id === (m.snap.bases[0] as Entity).id ? m.staging : { x: b.x / MT + (m.staging.x - (m.snap.bases[0] as Entity).x / MT) * 0.4, y: b.y / MT + (m.staging.y - (m.snap.bases[0] as Entity).y / MT) * 0.4 };
    const cur = b.rally;
    if (cur && Math.hypot(cur.x / MT - want.x, cur.y / MT - want.y) < 2) continue;
    m.stats.commands++;
    issue({ type: 'rally', player: m.player, baseId: b.id, x: Math.round(want.x * MT), y: Math.round(want.y * MT) });
  }
}

/** The tier the schedule wants by now. Population pressure pulls it forward. */
function wantedTier(m: Mind, world: World, curTier: number, popFree: number): number {
  const t = seconds(world);
  let want = 1;
  m.profile.tierAt.forEach((at, i) => {
    if (t >= at) want = i + 2;
  });
  if (popFree <= 3 && curTier < 4 && t > 40) want = Math.max(want, curTier + 1);
  // Upgrades eat iron that units need. Only go past a Keep when the iron is coming in.
  if (want >= 3 && curTier < 3 && m.income.iron < 2.5 && t < 900) want = 2;
  if (want >= 4 && curTier < 4 && (m.income.iron < 4 || m.armyValueHint < 2200)) want = 3;
  return Math.min(4, want);
}

function handleUpgrade(m: Mind, world: World, issue: Issue, b: Budget): void {
  const snap = m.snap;
  const planted = snap.bases.filter((x) => x.state === 'planted');
  if (planted.length === 0) return;
  if (planted.some((x) => x.upgrading)) return;
  const top = planted.reduce((a, x) => (x.tier > a.tier ? x : a), planted[0] as Entity);
  const want = wantedTier(m, world, top.tier, b.pop);
  if (want <= top.tier || top.tier >= 4) return;
  const cost = upgradeCost(world, m.player, top.tier);
  if (!cost) return;
  // Start saving shortly before the schedule says go, so units do not eat the money.
  if (b.feed >= cost.feed && b.iron >= cost.iron) {
    m.stats.commands++;
    issue({ type: 'upgrade', player: m.player, id: top.id });
    b.feed -= cost.feed;
    b.iron -= cost.iron;
  } else {
    m.saving = { feed: cost.feed, iron: cost.iron };
  }
}

function handleExpansion(m: Mind, world: World, issue: Issue, b: Budget): void {
  const p = m.profile;
  const snap = m.snap;
  const t = seconds(world);
  const main = snap.bases.find((x) => x.state === 'planted');
  if (!main || main.tier < 2) return;
  const pressure = b.pop <= 2 && main.tier >= 4;
  if (t < p.expandAt && !(pressure && t > 240)) return;
  if (snap.carriers.length >= p.maxCarriers) return;
  if (snap.carriers.some((c) => c.state === 'idle' || c.state === 'moving')) return;
  if (snap.bases.some((x) => x.queue.some((q) => q.defId === 'siege_corps'))) return;
  if (m.lastDefend.tick > world.tick - 600) return;
  const cost = UNITS.siege_corps?.cost;
  if (!cost) return;
  if (m.saving.feed === 0) m.saving = { feed: cost.feed, iron: cost.iron };
  if (b.feed < cost.feed || b.iron < cost.iron) return;
  const check = canTrain(world, main.id, 'siege_corps');
  if (!check.ok) return;
  m.stats.commands++;
  issue({ type: 'train', player: m.player, baseId: main.id, defId: 'siege_corps' });
  spend(b, 'siege_corps');
  m.saving = { feed: 0, iron: 0 };
}

/** Offence times defence of one unit against the mix of enemy units we have seen, relative to its cost class. */
function counterScore(def: UnitDef, mix: Map<string, number>, total: number): number {
  let off = 0;
  let dfn = 0;
  let wsum = 0;
  for (const [id, n] of mix) {
    const e = UNITS[id];
    if (!e) continue;
    const w = n * unitValue(id);
    wsum += w;
    if (def.attack) {
      const hit = e.layer === 'air' && !def.attack.canHitAir ? 0.08 : 1;
      off += w * DAMAGE_MATRIX[def.attack.damageType][e.armor] * hit;
    }
    dfn += w * (e.attack ? 1 / DAMAGE_MATRIX[e.attack.damageType][def.armor] : 1);
  }
  void total;
  if (wsum === 0) return 1;
  return Math.sqrt(Math.max(0.05, off / wsum) * (dfn / wsum));
}

/** Weight per trainable unit after realm personality, enemy composition and special needs. */
export function unitWeights(m: Mind, world: World, tier: number): Map<string, number> {
  const p = m.profile;
  const mix = m.enemyMix(world.tick);
  let seenValue = 0;
  let airValue = 0;
  for (const [id, n] of mix) {
    seenValue += n * unitValue(id);
    if (UNITS[id]?.layer === 'air') airValue += n * unitValue(id);
  }
  const cands = Object.values(UNITS).filter((d) => !d.isCarrier && !d.isChampion && d.minTier <= tier && d.attack !== null);
  const out = new Map<string, number>();
  const raw = new Map<string, number>();
  let mean = 0;
  let wt = 0;
  for (const d of cands) {
    const w = p.weights[d.id] ?? 0;
    const s = seenValue >= 300 && p.counter > 0 ? counterScore(d, mix, seenValue) : 1;
    raw.set(d.id, s);
    mean += s * w;
    wt += w;
  }
  mean = wt > 0 ? mean / wt : 1;
  for (const d of cands) {
    let w = p.weights[d.id] ?? 0;
    if (w <= 0) continue;
    const rel = Math.max(0.4, Math.min(2.4, (raw.get(d.id) ?? 1) / Math.max(0.1, mean)));
    w *= Math.pow(rel, p.counter);
    if (mix.get('powderback') && d.cls === 'raider') w *= 1 + 0.5 * p.counter;
    out.set(d.id, w);
  }
  const have = (id: string): number => m.snap.units.filter((u) => u.defId === id).length;
  const queued = (id: string): number => m.snap.bases.reduce((a, b) => a + b.queue.filter((q) => q.defId === id).length, 0);
  const owned = (id: string): number => have(id) + queued(id);
  const [ranger, sky, agent] = [m.kind('marsh_ranger'), m.kind('skyback'), m.kind('shade_agent')];
  // Anti-air insurance when flyers show up.
  if (airValue >= 300) {
    const aa = owned(ranger) + owned(sky);
    if (aa < 3 + Math.floor(airValue / 400)) {
      if (tier >= 2) out.set(ranger, Math.max(out.get(ranger) ?? 0, 9));
      if (tier >= 3 && p.realm === 'marsh') out.set(sky, Math.max(out.get(sky) ?? 0, 6));
    }
  }
  // A flyer to scout for the realm that likes them.
  if (p.realm === 'marsh' && tier >= 3 && owned(sky) === 0) out.set(sky, 9);
  // Infiltrators are a tool, not an army.
  const t = seconds(world);
  const wantAgents = p.shade > 0 && tier >= 2 && t >= p.shadeAt && (m.seenBases.size > 0 || t > p.shadeAt + 120) ? p.shade : 0;
  if (owned(agent) < wantAgents) out.set(agent, 12);
  else out.delete(agent);
  if (!(p.realm === 'marsh') && owned(sky) >= 1 && airValue < 300) out.delete(sky);
  return out;
}

function pickUnit(m: Mind, world: World, base: Entity, b: Budget, reserve: Budget): string | null {
  const weights = unitWeights(m, world, base.tier);
  if (weights.size === 0) return null;
  const mine = m.snap.units;
  let total = 0;
  const haveVal = new Map<string, number>();
  for (const u of mine) {
    if (ROLE_TYPES.has(u.defId) || !isMilitary(u.defId)) continue;
    haveVal.set(u.defId, (haveVal.get(u.defId) ?? 0) + unitValue(u.defId));
    total += unitValue(u.defId);
  }
  for (const bs of m.snap.bases) for (const q of bs.queue) {
    if (ROLE_TYPES.has(q.defId)) continue;
    haveVal.set(q.defId, (haveVal.get(q.defId) ?? 0) + unitValue(q.defId));
    total += unitValue(q.defId);
  }
  let wsum = 0;
  for (const w of weights.values()) wsum += w;
  const ranked = [...weights.entries()]
    .map(([id, w]) => ({ id, deficit: w / wsum - (haveVal.get(id) ?? 0) / (total + 400) }))
    .sort((a, b2) => b2.deficit - a.deficit || (a.id < b2.id ? -1 : 1));
  // Scouting needs a body: the very first purchase is a raider when none exists.
  if (m.needScout(world.tick) && m.snap.units.every((u) => UNITS[u.defId]?.cls !== 'raider' && u.defId !== 'skyback') && world.tick > 600) {
    ranked.unshift({ id: m.kind('flanker'), deficit: 9 });
  }
  const avail = { feed: b.feed - reserve.feed, iron: b.iron - reserve.iron };
  for (const r of ranked) {
    const cost = UNITS[r.id]?.cost;
    if (!cost) continue;
    if ((UNITS[r.id]?.pop ?? 0) > b.pop) continue;
    if (!canAfford(avail, cost)) {
      const waitF = (cost.feed - avail.feed) / Math.max(1, m.income.feed);
      const waitI = (cost.iron - avail.iron) / Math.max(1, m.income.iron);
      if (Math.max(waitF, waitI) <= 14 && r.deficit > 0) return null; // worth waiting for
      continue;
    }
    if (!canTrain(world, base.id, r.id).ok) continue;
    return r.id;
  }
  return null;
}

function handleProduction(m: Mind, world: World, issue: Issue, b: Budget): void {
  const snap = m.snap;
  const rich = b.feed > 1500 && b.iron > 1200;
  const limit = rich ? 5 : m.profile.queueMax;
  const reserve: Budget = { feed: m.saving.feed, iron: m.saving.iron, pop: 0 };
  const bases = snap.bases.filter((x) => x.state === 'planted' && x.id !== m.relocating).sort((a, c) => a.queue.length - c.queue.length || a.id - c.id);
  for (const base of bases) {
    let guard = 0;
    while (base.queue.length + guard < limit && guard < 2) {
      const pick = pickUnit(m, world, base, b, reserve);
      if (!pick) break;
      const need = trainCost(world, m.player, pick);
      if (b.feed - reserve.feed < need.feed || b.iron - reserve.iron < need.iron) break;
      m.stats.commands++;
      issue({ type: 'train', player: m.player, baseId: base.id, defId: pick });
      spend(b, pick);
      guard++;
      // Account for the queue slot in the sim-visible state on the next think; stop after one per base when poor.
      if (!rich) break;
    }
  }
}

/** Nodes with anything left inside a base's build radius. */
function remainingNear(world: World, b: Entity): number {
  const radius = (BASE_TIERS[b.tier - 1]?.buildRadius ?? 6) + 0.5;
  let left = 0;
  for (const n of world.map.nodes) {
    if (n.amount > 0 && Math.hypot(n.x + 0.5 - b.x / MT, n.y + 0.5 - b.y / MT) <= radius) left += n.amount;
  }
  return left;
}

/** A base sitting on exhausted ground packs up and walks to fresh nodes, so the game does not starve itself. */
function handleRelocation(m: Mind, world: World, issue: Issue): void {
  if (m.relocating !== 0) {
    const r = world.entities.get(m.relocating);
    if (!r || r.state === 'planted' || r.state === 'planting') m.relocating = 0;
    return;
  }
  if (seconds(world) < 300 || m.lastDefend.tick > world.tick - 600) return;
  for (const b of m.snap.bases) {
    if (b.state !== 'planted' || b.upgrading || b.queue.length > 0 || remainingNear(world, b) > 0) continue;
    const site = pickExpansionSite(m, world, b);
    if (!site || tdist(site, { x: b.x / MT, y: b.y / MT }) < 8) continue;
    m.sites.set(b.id, { ...site, since: world.tick });
    m.relocating = b.id;
    m.stats.commands++;
    issue({ type: 'unplant', player: m.player, id: b.id });
    return;
  }
}

/** Strategic think: plant, rally, tech, expand, train. */
export function thinkEconomy(m: Mind, world: World, issue: Issue): void {
  const p = world.players[m.player];
  if (!p || p.eliminated) return;
  m.clearRoles(world);
  trackIncome(m, world);
  const b: Budget = { feed: p.feed, iron: p.iron, pop: popCapOf(world, m.player) - popUsed(world, m.player) };
  m.saving = { feed: 0, iron: 0 };
  handleCarriers(m, world, issue);
  handleRelocation(m, world, issue);
  setRallies(m, world, issue);
  // Hold back money for the next tech step a little before it is due.
  const t = seconds(world);
  const planted = m.snap.bases.filter((x) => x.state === 'planted');
  const top = planted.reduce((a, x) => Math.max(a, x.tier), 0);
  if (top > 0 && top < 4 && !planted.some((x) => x.upgrading)) {
    const due = m.profile.tierAt[top - 1] ?? 9999;
    const cost = upgradeCost(world, m.player, top);
    if (cost && t >= due - 12) m.saving = { feed: cost.feed, iron: cost.iron };
  }
  handleUpgrade(m, world, issue, b);
  handleExpansion(m, world, issue, b);
  handleProduction(m, world, issue, b);
}
