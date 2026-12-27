// Army control: scouting, defence, camps, attack waves, raids and Shade Agent captures.
import { UNITS, isInfiltrator } from '../../data/defs';
import { MT, TICK_RATE } from '../core';
import { canTarget } from '../combat';
import { nearestPassable } from '../pathfinding';
import type { Entity, World } from '../types';
import { at, centroid, cmdMove, entValue, isMilitary, tdist, unitValue, type Issue, type March, type Mind, type Pt } from './mind';

const seconds = (w: World): number => w.tick / TICK_RATE;
const FOCUS = { has: (id: string): boolean => UNITS[id]?.cls === 'breaker' || UNITS[id]?.cls === 'artillery' };
const CELL = 8;

const alive = (world: World, ids: Iterable<number>, owner: number): Entity[] => {
  const out: Entity[] = [];
  for (const id of ids) {
    const e = world.entities.get(id);
    if (e && e.owner === owner) out.push(e);
  }
  return out;
};
const idle = (e: Entity): boolean => e.order.type === 'none' && e.state === 'idle';
const sumValue = (es: Entity[]): number => es.reduce((a, e) => a + entValue(e), 0);

/** Enemy fighting value around a point: visible units plus the guns of any planted base. */
function localEnemy(m: Mind, c: Pt, radius: number): number {
  let v = 0;
  for (const e of m.snap.enemyUnits) if (isMilitary(e.defId) && tdist(at(e), c) <= radius) v += entValue(e);
  for (const b of m.snap.enemyBases) if (tdist(at(b), c) <= radius + 3) v += 230 * b.tier;
  return v;
}

function snapLand(world: World, p: Pt): Pt {
  const n = nearestPassable(world.map, 'land', Math.floor(p.x), Math.floor(p.y));
  return n ? { x: n.x + 0.5, y: n.y + 0.5 } : p;
}

function buildRoute(world: World, from: Pt, to: Pt, standoff: number): Pt[] {
  const len = Math.max(0.01, tdist(from, to));
  const stop = Math.max(0, len - standoff);
  const out: Pt[] = [];
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const steps = Math.max(1, Math.ceil(stop / 10));
  for (let i = 1; i <= steps; i++) {
    const d = (stop * i) / steps;
    out.push(snapLand(world, { x: from.x + ux * d, y: from.y + uy * d }));
  }
  return out;
}

/** Next waypoint from `from` toward `to` that skips around remembered warbands and death spots. */
function detour(m: Mind, world: World, from: Pt, to: Pt, flying = false): Pt {
  if (flying) return to;
  const len = tdist(from, to);
  if (len < 4) return to;
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  let worst: { h: Pt; along: number; d: number } | null = null;
  for (const h of m.hazards()) {
    const along = (h.x - from.x) * ux + (h.y - from.y) * uy;
    if (along < 2 || along > len + 2) continue;
    const d = Math.abs((h.x - from.x) * uy - (h.y - from.y) * ux);
    if (d >= 9) continue;
    if (!worst || along < worst.along) worst = { h, along, d };
  }
  if (!worst) return to;
  const best = [1, -1]
    .map((side) => snapLand(world, { x: worst.h.x - uy * 12 * side, y: worst.h.y + ux * 12 * side }))
    .sort((a, b) => tdist(from, a) + tdist(a, to) - (tdist(from, b) + tdist(b, to)))[0] as Pt;
  return tdist(from, best) < 2.5 ? to : best;
}

// ---- scouting -------------------------------------------------------------------------------------------

function pickScout(m: Mind, world: World): Entity | null {
  const sky = m.snap.units.find((u) => u.defId === 'skyback' && m.roleOf(u.id) === null && !m.inMarch(u.id));
  const cur = [...m.roles.entries()].find(([, r]) => r.role === 'scout');
  const curE = cur ? world.entities.get(cur[0]) : undefined;
  if (sky && curE && curE.defId !== 'skyback') {
    m.roles.delete(curE.id);
    m.roles.set(sky.id, { role: 'scout' });
    return sky;
  }
  if (curE) return curE;
  if (seconds(world) < 15 || !m.needScout(world.tick)) return null;
  const pick = sky ?? m.snap.units.filter((u) => UNITS[u.defId]?.cls === 'raider' && !m.roles.has(u.id) && !m.inMarch(u.id)).sort((a, b) => a.id - b.id)[0];
  if (!pick) return null;
  m.roles.set(pick.id, { role: 'scout' });
  return pick;
}

function scoutStep(m: Mind, world: World, issue: Issue): void {
  const s = pickScout(m, world);
  if (!s) return;
  const w = world.map.width;
  const cols = Math.ceil(w / CELL);
  const cellOf = (p: Pt): number => Math.floor(p.x / CELL) + Math.floor(p.y / CELL) * cols;
  const pos = at(s);
  m.cellVisit.set(cellOf(pos), world.tick);
  m.lastPos.set(s.id, pos);
  if (s.hp < s.maxHp * 0.45 && localEnemy(m, pos, 9) > 0) {
    if (tdist(pos, m.staging) > 6) cmdMove(m, issue, [s.id], m.staging, false);
    m.scoutTarget = null;
    return;
  }
  const arrived = m.scoutTarget !== null && tdist(pos, m.scoutTarget) < 3.5;
  const flying = s.defId === 'skyback';
  if (m.scoutTarget && !arrived) {
    if (idle(s)) cmdMove(m, issue, [s.id], detour(m, world, pos, m.scoutTarget, flying), false);
    return;
  }
  const vis = world.vis[m.player] as Uint8Array;
  const rows = Math.ceil(world.map.height / CELL);
  let best: Pt | null = null;
  let bestScore = -Infinity;
  const first = !m.cellVisit.has(cellOf(m.enemyStart)) && seconds(world) > 20;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const centre = { x: Math.min(w - 1, c * CELL + CELL / 2), y: Math.min(world.map.height - 1, r * CELL + CELL / 2) };
      let unseen = 0;
      for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) {
        const px = Math.max(0, Math.min(w - 1, Math.floor(centre.x + dx)));
        const py = Math.max(0, Math.min(world.map.height - 1, Math.floor(centre.y + dy)));
        unseen += 2 - (vis[py * w + px] ?? 0);
      }
      const stale = Math.min(3, (world.tick - (m.cellVisit.get(r * cols + c) ?? 0)) / 1200);
      let score = unseen * 0.9 + stale * 1.2 - tdist(pos, centre) * 0.1 - tdist(centre, m.enemyStart) * 0.03;
      if (!flying && m.hazards().some((h) => tdist(h, centre) < 10)) continue;
      if (first) score = -tdist(centre, { x: m.enemyStart.x + (m.myStart.x - m.enemyStart.x) * 0.2, y: m.enemyStart.y + (m.myStart.y - m.enemyStart.y) * 0.2 });
      if (score > bestScore) {
        bestScore = score;
        best = centre;
      }
    }
  }
  if (!best) return;
  const target = flying ? best : snapLand(world, best);
  m.scoutTarget = target;
  cmdMove(m, issue, [s.id], detour(m, world, pos, target, flying), false);
}

// ---- threats --------------------------------------------------------------------------------------------

interface Threat {
  pos: Pt;
  value: number;
  base: Entity;
}

function findThreat(m: Mind): Threat | null {
  let best: Threat | null = null;
  for (const c of m.snap.carriers) {
    const cp = at(c);
    const near = m.snap.enemyUnits.filter((e) => tdist(at(e), cp) <= 14 && (isMilitary(e.defId) || isInfiltrator(e.defId)));
    if (near.length === 0) continue;
    const value = sumValue(near);
    if (value < 250 && !near.some((e) => isInfiltrator(e.defId))) continue;
    if (!best || value > best.value) best = { pos: centroid(near), value, base: c };
  }
  return best;
}

function hunters(m: Mind, world: World, issue: Issue): boolean {
  // Cloaked units that we can see are within 2.5 tiles of something of ours: kill them first.
  const agents = m.snap.enemyUnits.filter((e) => isInfiltrator(e.defId) && m.snap.carriers.some((c) => tdist(at(c), at(e)) <= 13));
  const captured = m.snap.bases.some((b) => b.captureProgress > 0);
  if (agents.length === 0) return false;
  void captured;
  const base = m.snap.bases[0];
  const ref = base ? at(base) : m.staging;
  agents.sort((a, b) => tdist(at(a), ref) - tdist(at(b), ref) || a.id - b.id);
  const target = agents[0] as Entity;
  const tp = at(target);
  const pool = m.snap.units.filter((u) => isMilitary(u.defId) && !isInfiltrator(u.defId) && tdist(at(u), tp) <= 16 && u.target !== target.id && canTarget(u, target));
  if (pool.length > 0) {
    m.stats.commands++;
    issue({ type: 'attack', player: m.player, ids: pool.map((u) => u.id), target: target.id });
  }
  void world;
  return true;
}

function defend(m: Mind, world: World, issue: Issue, th: Threat): boolean {
  const mar = m.march;
  if (mar) {
    const members = alive(world, mar.ids, m.player);
    const c = centroid(members);
    const committed = mar.phase === 'assault' && mar.purpose === 'wave' && tdist(c, mar.target) < 15 && sumValue(members) > 1.6 * th.value;
    if (committed) return false;
  }
  const ids: number[] = [];
  for (const u of m.snap.units) {
    if (!isMilitary(u.defId) || isInfiltrator(u.defId)) continue;
    const r = m.roles.get(u.id);
    if (r && (r.role === 'scout' || r.role === 'agent')) continue;
    ids.push(u.id);
  }
  if (mar) {
    m.march = null;
    m.lastLaunchEnd = world.tick;
  }
  if (world.tick - m.lastDefend.tick > 300) m.stats.defences++;
  if (tdist(th.pos, m.lastDefend) > 5 || world.tick - m.lastDefend.tick >= 60) {
    cmdMove(m, issue, ids, th.pos, true);
    m.lastDefend = { x: th.pos.x, y: th.pos.y, tick: world.tick };
  } else m.lastDefend.tick = world.tick - 0 === m.lastDefend.tick ? m.lastDefend.tick : m.lastDefend.tick;
  return true;
}

// ---- idle army ------------------------------------------------------------------------------------------

function gather(m: Mind, world: World, issue: Issue): void {
  const far: number[] = [];
  const garrisonCmds = new Map<number, number[]>();
  for (const u of m.snap.units) {
    if (!isMilitary(u.defId) || !idle(u)) continue;
    const r = m.roles.get(u.id);
    const p = at(u);
    if (r?.role === 'garrison') {
      const base = r.base !== undefined ? world.entities.get(r.base) : undefined;
      if (!base || base.owner !== m.player) {
        m.roles.delete(u.id);
        continue;
      }
      if (tdist(p, at(base)) > 7) {
        const list = garrisonCmds.get(base.id) ?? [];
        list.push(u.id);
        garrisonCmds.set(base.id, list);
      }
      continue;
    }
    if (r && r.role !== 'hurt' && r.role !== 'raid') continue;
    if (m.inMarch(u.id)) continue;
    if (r?.role === 'raid') continue;
    if (tdist(p, m.staging) > 9 && !m.snap.bases.some((b) => tdist(at(b), p) < 9)) far.push(u.id);
  }
  cmdMove(m, issue, far, m.staging, true);
  for (const [bid, ids] of garrisonCmds) {
    const b = world.entities.get(bid);
    if (!b) continue;
    const bp = at(b);
    const len = Math.max(1, tdist(bp, m.staging));
    cmdMove(m, issue, ids, { x: bp.x + ((m.staging.x - bp.x) / len) * 3.5, y: bp.y + ((m.staging.y - bp.y) / len) * 3.5 }, true);
  }
}

const WOUNDED_LIMIT = 12;

function retreatHurt(m: Mind, issue: Issue): void {
  if (m.profile.retreatBelow <= 0) return;
  // Units only heal near a base, so a crowd of wounded would fill the population cap for good. Enough of them go back to the line.
  const resting = [...m.roles].filter(([, r]) => r.role === 'hurt').map(([id]) => id);
  if (resting.length >= WOUNDED_LIMIT) for (const id of resting) m.roles.delete(id);
  const hurt: number[] = [];
  for (const u of m.snap.units) {
    if (!isMilitary(u.defId) || isInfiltrator(u.defId)) continue;
    const r = m.roles.get(u.id);
    if (r && r.role !== 'hurt' && r.role !== 'raid') continue;
    if (u.hp < u.maxHp * 0.28 && !m.snap.bases.some((b) => tdist(at(b), at(u)) < 8) && !m.inMarch(u.id)) {
      if (r?.role !== 'hurt') hurt.push(u.id);
    }
  }
  for (const id of hurt) m.roles.set(id, { role: 'hurt' });
  const b = m.snap.bases[0];
  if (b) cmdMove(m, issue, hurt, at(b), false);
}

// ---- waves and camps ------------------------------------------------------------------------------------

function chooseTarget(m: Mind, from: Pt, exclude: number): { pos: Pt; base: number } {
  const cands = [...m.seenBases.values()].filter((s) => s.id !== exclude);
  if (cands.length > 0) {
    // Closest known base; a base that is not the enemy start is usually the softer one.
    cands.sort((a, b) => tdist(a, from) + (tdist(a, m.enemyStart) < 6 ? 8 : 0) - (tdist(b, from) + (tdist(b, m.enemyStart) < 6 ? 8 : 0)) || a.id - b.id);
    const c = cands[0] as { x: number; y: number; id: number };
    return { pos: { x: c.x, y: c.y }, base: c.id };
  }
  const unexplored = m.cleared.every((c) => tdist(c, m.enemyStart) > 6);
  if (unexplored) return { pos: { ...m.enemyStart }, base: 0 };
  // The start was empty. Sweep toward where enemies were last seen.
  const last = [...m.seenUnits.values()].sort((a, b) => b.tick - a.tick)[0];
  if (last) return { pos: { x: last.x, y: last.y }, base: 0 };
  return { pos: { x: m.enemyStart.x + (m.myStart.x - m.enemyStart.x) * 0.45, y: m.enemyStart.y + (m.myStart.y - m.enemyStart.y) * 0.45 }, base: 0 };
}

function waveThreshold(m: Mind, world: World): number {
  const p = m.profile;
  const t = seconds(world);
  const base = Math.max(p.waveMin, p.waveRatio * m.enemyEstimate(world.tick));
  const over = Math.max(0, t - (p.waveAt + p.patience));
  const decay = Math.max(0.45, 1 - over / 500);
  // Later waves ask for a little more; the enemy has had time to build.
  return base * decay * (1 + 0.08 * Math.min(4, m.waves));
}

function startMarch(m: Mind, world: World, issue: Issue, members: Entity[], purpose: 'wave' | 'camp', target: Pt, targetBase: number): void {
  const from = centroid(members);
  const standoff = purpose === 'wave' ? 9 : 7;
  const route = buildRoute(world, from, target, standoff);
  const mar: March = {
    purpose, ids: new Set(members.map((e) => e.id)), route, wp: 0, wpSince: world.tick, launchValue: sumValue(members),
    phase: 'advance', target, targetBase, startTick: world.tick,
  };
  if (route.length === 0) mar.phase = 'assault';
  m.march = mar;
  for (const e of members) {
    const r = m.roles.get(e.id);
    if (r && (r.role === 'raid' || r.role === 'hurt')) m.roles.delete(e.id);
  }
  if (purpose === 'wave') {
    m.stats.waves++;
    m.waves++;
  } else m.stats.camps++;
  if (mar.phase === 'advance') cmdMove(m, issue, members.map((e) => e.id), route[0] as Pt, true);
  else cmdMove(m, issue, members.map((e) => e.id), target, true);
}

interface CampGroup {
  pos: Pt;
  value: number;
}

function campGroups(m: Mind): CampGroup[] {
  const groups: { x: number; y: number; n: number; value: number }[] = [];
  for (const s of [...m.seenNeutral.values()].sort((a, b) => a.id - b.id)) {
    const g = groups.find((q) => Math.hypot(q.x / q.n - s.x, q.y / q.n - s.y) < 7);
    if (g) {
      g.x += s.x;
      g.y += s.y;
      g.n++;
      g.value += unitValue(s.defId);
    } else groups.push({ x: s.x, y: s.y, n: 1, value: unitValue(s.defId) });
  }
  return groups.map((g) => ({ pos: { x: g.x / g.n, y: g.y / g.n }, value: g.value }));
}

function considerCamp(m: Mind, world: World, issue: Issue, army: Entity[], value: number): boolean {
  const p = m.profile;
  if (seconds(world) < p.campAt || world.tick - m.lastLaunchEnd < 200) return false;
  if (world.tick - m.lastDefend.tick < 400) return false;
  const base = m.snap.bases[0];
  if (!base || army.length < 4) return false;
  const bp = at(base);
  const cands = campGroups(m)
    .filter((g) => tdist(g.pos, bp) <= 32 && tdist(g.pos, m.enemyStart) > 20 && value >= g.value * 1.6 + 300)
    .filter((g) => ![...m.seenBases.values()].some((b) => tdist(b, g.pos) < 14))
    .sort((a, b) => tdist(a.pos, bp) - tdist(b.pos, bp));
  const c = cands[0];
  if (!c) return false;
  startMarch(m, world, issue, army, 'camp', c.pos, 0);
  return true;
}

function considerWave(m: Mind, world: World, issue: Issue, army: Entity[], value: number): boolean {
  const p = m.profile;
  const t = seconds(world);
  if (t < p.waveAt || world.tick - m.lastLaunchEnd < 400) return false;
  if (army.length < 4) return false;
  const th = waveThreshold(m, world);
  const popPlayer = world.players[m.player];
  const capped = popPlayer ? popPlayer.pop >= popPlayer.popCap - 2 && popPlayer.pop > 20 : false;
  if (value < th * (capped ? 0.75 : 1)) return false;
  const tgt = chooseTarget(m, centroid(army), 0);
  startMarch(m, world, issue, army, 'wave', tgt.pos, tgt.base);
  return true;
}

function endMarch(m: Mind, world: World, issue: Issue, members: Entity[], retreat: boolean): void {
  if (retreat) {
    cmdMove(m, issue, members.map((e) => e.id), m.staging, false);
    m.stats.retreats++;
  } else {
    const home = members.filter((e) => idle(e));
    cmdMove(m, issue, home.map((e) => e.id), m.staging, false);
  }
  m.march = null;
  m.lastLaunchEnd = world.tick;
}

function marchStep(m: Mind, world: World, issue: Issue): void {
  const mar = m.march;
  if (!mar) return;
  const members = alive(world, mar.ids, m.player);
  mar.ids = new Set(members.map((e) => e.id));
  if (members.length === 0) {
    m.march = null;
    m.lastLaunchEnd = world.tick;
    return;
  }
  const value = sumValue(members);
  const c = centroid(members);
  const p = m.profile;
  // After 25 minutes the ground has run dry for both sides: stop being careful and finish it.
  if (p.retreatBelow > 0 && seconds(world) < 1500) {
    const foe = localEnemy(m, c, 11);
    if (value < p.retreatBelow * mar.launchValue || foe > 1.9 * value) {
      endMarch(m, world, issue, members, true);
      return;
    }
  }
  if (mar.phase === 'advance') {
    const wp = mar.route[mar.wp] as Pt;
    const near = members.filter((e) => tdist(at(e), wp) <= 8).length;
    if (near >= members.length * 0.7 || world.tick - mar.wpSince > 500) {
      if (mar.wp >= mar.route.length - 1) {
        mar.phase = 'assault';
        cmdMove(m, issue, members.map((e) => e.id), mar.target, true);
      } else {
        mar.wp++;
        mar.wpSince = world.tick;
        cmdMove(m, issue, members.map((e) => e.id), mar.route[mar.wp] as Pt, true);
      }
    } else {
      cmdMove(m, issue, members.filter((e) => idle(e) && tdist(at(e), wp) > 3).map((e) => e.id), wp, true);
    }
    return;
  }
  if (mar.purpose === 'camp') {
    const left = [...m.seenNeutral.values()].some((s) => tdist(s, mar.target) < 9);
    const timeout = world.tick - mar.startTick > 2800;
    if ((!left && tdist(c, mar.target) < 8) || timeout) {
      endMarch(m, world, issue, members, false);
      return;
    }
    cmdMove(m, issue, members.filter((e) => idle(e)).map((e) => e.id), mar.target, true);
    return;
  }
  assault(m, world, issue, mar, members, value, c);
}

function assault(m: Mind, world: World, issue: Issue, mar: March, members: Entity[], value: number, c: Pt): void {
  let tb = m.snap.enemyBases.find((b) => b.id === mar.targetBase);
  if (!tb) {
    const near = m.snap.enemyBases.filter((b) => tdist(at(b), mar.target) < 12 || tdist(at(b), c) < 12).sort((a, b) => tdist(at(a), c) - tdist(at(b), c));
    tb = near[0];
    if (tb) {
      mar.targetBase = tb.id;
      mar.target = at(tb);
    }
  }
  if (!tb) {
    // A base we have just captured is as good as reached, however spread out the army is.
    const tileSeen = tdist(c, mar.target) < 9 || m.snap.bases.some((b) => tdist(at(b), mar.target) < 4);
    if (tileSeen) {
      // We are standing on the spot and there is no base: it is gone, or was never there.
      m.cleared.push({ ...mar.target });
      const next = chooseTarget(m, c, mar.targetBase);
      const same = tdist(next.pos, mar.target) < 4;
      if (same || mar.target === undefined) {
        endMarch(m, world, issue, members, false);
        return;
      }
      mar.target = next.pos;
      mar.targetBase = next.base;
      mar.route = buildRoute(world, c, next.pos, 9);
      mar.wp = 0;
      mar.wpSince = world.tick;
      mar.phase = mar.route.length > 0 ? 'advance' : 'assault';
      cmdMove(m, issue, members.map((e) => e.id), mar.route[0] ?? next.pos, true);
      return;
    }
    cmdMove(m, issue, members.filter((e) => idle(e)).map((e) => e.id), mar.target, true);
    return;
  }
  const bp = at(tb);
  const defenders = m.snap.enemyUnits.filter((e) => isMilitary(e.defId) && tdist(at(e), bp) <= 11);
  const dValue = sumValue(defenders);
  if (dValue < 0.5 * value) {
    const focus = members.filter((e) => FOCUS.has(e.defId) && e.target !== tb.id && canTarget(e, tb));
    if (focus.length > 0) {
      m.stats.commands++;
      issue({ type: 'attack', player: m.player, ids: focus.map((e) => e.id), target: tb.id });
    }
  }
  cmdMove(m, issue, members.filter((e) => idle(e) && !FOCUS.has(e.defId)).map((e) => e.id), bp, true);
}

// ---- raids ----------------------------------------------------------------------------------------------

function raidTarget(m: Mind): Pt {
  const exclude = m.march?.purpose === 'wave' ? m.march.targetBase : -1;
  const side = [...m.seenBases.values()].filter((s) => s.id !== exclude && tdist(s, m.enemyStart) > 8).sort((a, b) => tdist(a, m.staging) - tdist(b, m.staging))[0];
  if (side) return { x: side.x, y: side.y };
  const centre = { x: (m.myStart.x + m.enemyStart.x) / 2, y: (m.myStart.y + m.enemyStart.y) / 2 };
  const len = Math.max(1, tdist(centre, m.enemyStart));
  return { x: m.enemyStart.x + ((centre.x - m.enemyStart.x) / len) * 14, y: m.enemyStart.y + ((centre.y - m.enemyStart.y) / len) * 14 };
}

function raidStep(m: Mind, world: World, issue: Issue): void {
  const p = m.profile;
  if (p.raidSize <= 0 || seconds(world) < p.raidAt) return;
  const raid = m.raid;
  let units = [...m.roles.entries()].filter(([, r]) => r.role === 'raid').map(([id]) => world.entities.get(id)).filter((e): e is Entity => !!e && e.owner === m.player);
  if (units.length < p.raidSize) {
    const pool = m.freeArmy().filter((u) => p.raidTypes.includes(u.defId) && idle(u)).sort((a, b) => a.id - b.id);
    for (const u of pool.slice(0, p.raidSize - units.length)) {
      m.roles.set(u.id, { role: 'raid' });
      units.push(u);
    }
  }
  if (units.length === 0) return;
  const c = centroid(units);
  const ids = units.map((u) => u.id);
  for (const u of units) m.lastPos.set(u.id, at(u));
  if (raid.phase === 'gather') {
    if (units.length >= p.raidSize && units.every((u) => tdist(at(u), m.staging) < 12)) {
      raid.phase = 'strike';
      raid.target = raidTarget(m);
      raid.since = world.tick;
      cmdMove(m, issue, ids, detour(m, world, c, raid.target, false), true);
    } else cmdMove(m, issue, units.filter((u) => idle(u) && tdist(at(u), m.staging) > 6).map((u) => u.id), m.staging, false);
    return;
  }
  const value = sumValue(units);
  const foe = localEnemy(m, c, 10);
  if (raid.phase === 'strike') {
    const hpFrac = units.reduce((a, u) => a + u.hp / u.maxHp, 0) / units.length;
    if (foe > 1.2 * value || hpFrac < 0.45 || units.length < Math.max(2, p.raidSize - 1)) {
      raid.phase = 'retreat';
      raid.since = world.tick;
      cmdMove(m, issue, ids, m.staging, false);
      return;
    }
    const tgt = raid.target ?? raidTarget(m);
    if (tdist(c, tgt) < 5 && world.tick - raid.since > 200) {
      raid.target = raidTarget(m);
      raid.since = world.tick;
      // Second pass: probe nearer the main base to find what is guarding it.
      if (tdist(raid.target, tgt) < 3) raid.target = { x: m.enemyStart.x + (m.myStart.x - m.enemyStart.x) * 0.3, y: m.enemyStart.y + (m.myStart.y - m.enemyStart.y) * 0.3 };
    }
    cmdMove(m, issue, units.filter((u) => idle(u)).map((u) => u.id), detour(m, world, c, raid.target ?? tgt, false), true);
    return;
  }
  // retreat
  if (units.every((u) => tdist(at(u), m.staging) < 10) || world.tick - raid.since > 500) raid.phase = 'gather';
}

// ---- Shade Agents ---------------------------------------------------------------------------------------

function agentStep(m: Mind, world: World, issue: Issue): void {
  const agents = m.snap.units.filter((u) => isInfiltrator(u.defId));
  for (const a of agents) if (!m.roles.has(a.id)) m.roles.set(a.id, { role: 'agent' });
  if (agents.length === 0 || m.profile.shade === 0) return;
  const mil = m.snap.units.filter((u) => isMilitary(u.defId) && !isInfiltrator(u.defId));
  const need = Math.min(2, m.profile.shade);
  if (agents.length >= need) {
    let pick: { b: Entity; score: number } | null = null;
    for (const b of m.snap.enemyBases) {
      const bp = at(b);
      const foe = sumValue(m.snap.enemyUnits.filter((e) => isMilitary(e.defId) && tdist(at(e), bp) <= 9));
      const ours = sumValue(mil.filter((u) => tdist(at(u), bp) <= 15));
      const supported = ours >= 1.2 * foe + 150;
      const unguarded = foe <= 200 && b.tier <= 2 + (agents.length >= 3 ? 1 : 0);
      if (!supported && !unguarded) continue;
      const score = -tdist(bp, agents[0] ? at(agents[0]) : m.staging);
      if (!pick || score > pick.score) pick = { b, score };
    }
    if (pick) {
      const free = agents.filter((a) => a.order.type !== 'capture');
      if (free.length > 0) {
        m.stats.commands++;
        m.stats.captures++;
        issue({ type: 'capture', player: m.player, ids: free.map((a) => a.id), target: pick.b.id });
      }
      return;
    }
  }
  // Wait behind the wave, or at the staging point.
  const anchor = m.march && m.march.purpose === 'wave' ? centroid(alive(world, m.march.ids, m.player)) : m.staging;
  const stray = agents.filter((a) => idle(a) && tdist(at(a), anchor) > 9);
  cmdMove(m, issue, stray.map((a) => a.id), anchor, false);
}

// ---- entry ----------------------------------------------------------------------------------------------

/** Tactical think. */
export function thinkMilitary(m: Mind, world: World, issue: Issue): void {
  const p = world.players[m.player];
  if (!p || p.eliminated) return;
  m.clearRoles(world);
  m.armyValueHint = sumValue(m.armyUnits());
  if (m.profile.mistake > 0 && m.rng.next() < m.profile.mistake) return;
  scoutStep(m, world, issue);
  for (const g of [...m.roles.entries()]) {
    if (g[1].role === 'garrison' && g[1].base !== undefined) {
      const b = world.entities.get(g[1].base);
      if (!b || b.owner !== m.player) m.roles.delete(g[0]);
    }
  }
  const cloakedNear = hunters(m, world, issue);
  const th = findThreat(m);
  if (th) {
    const near = m.snap.bases.some((b) => tdist(at(b), th.pos) < 16) || m.snap.carriers.some((c) => tdist(at(c), th.pos) < 16);
    if (near) m.lastEnemyNearBase = world.tick;
    if (defend(m, world, issue, th)) {
      agentStep(m, world, issue);
      return;
    }
  }
  retreatHurt(m, issue);
  agentStep(m, world, issue);
  raidStep(m, world, issue);
  if (m.march) marchStep(m, world, issue);
  if (!m.march && !cloakedNear) {
    const army = m.freeArmy().filter((u) => !isInfiltrator(u.defId));
    const raiders = [...m.roles.entries()].filter(([, r]) => r.role === 'raid').map(([id]) => world.entities.get(id)).filter((e): e is Entity => !!e);
    const pool = [...army, ...raiders];
    const value = sumValue(pool);
    if (!considerWave(m, world, issue, pool, value)) considerCamp(m, world, issue, army, sumValue(army));
  }
  gather(m, world, issue);
}

export { UNITS };
