import { DEFAULT_CONFIG, type GameConfig, type GameSummary } from './app/config';
import { REALMS } from './data/defs';
import type { PowerSlot } from './data/champions';
import { AUTO_CAST_TICKS, autoPower } from './autocast';
import { BOONS } from './data/boons';
import { DECREES } from './data/decrees';
import { RELICS } from './data/relics';
import { applyPerks, NO_RUN, shiftDifficulty } from './campaign/run';
import { rivalChatter } from './campaign/taunts';
import { carriedOut } from './conquest/battle';
import type { Chatter, Line, Marker, Mission, Objective, Step } from './campaign/types';
import { TICK_MS, TICK_RATE } from './sim/core';
import type { AiController, AiFactory } from './sim/ai/types';
import type { SimEvent } from './sim/events';
import { createSkirmish } from './sim/scenario';
import { VIS_VISIBLE } from './sim/vision';
import { step } from './sim/world';
import type { Command, Entity, World } from './sim/types';
import { sidePowers } from './sim/champion';
import { carriersOf, nameUnits } from './sim/entities';

export interface LoggedCommand {
  tick: number;
  cmd: Command;
}

export type CommandMode = 'none' | 'attackMove' | 'rally' | 'plant';

export interface CameraApi {
  centerOnTile(x: number, y: number): void;
  viewRectTiles(): { x0: number; y0: number; x1: number; y1: number };
  readonly zoom: number;
}

export interface ObjectiveState {
  id: string;
  text: string;
  done: boolean;
  hidden: boolean;
  optional: boolean;
  /** live progress such as "2/3", empty when there is none */
  progress: string;
}

/** The guide step on screen: what to do, which button to ring, where to point. */
export interface GuideState {
  id: string;
  text: string;
  focus: string | null;
  point: { x: number; y: number } | null;
}

export interface GameOptions {
  config?: Partial<GameConfig>;
  mission?: Mission;
  aiFactory?: AiFactory;
  /** replay these human commands instead of taking input */
  replay?: LoggedCommand[];
  /** rebuild a saved battle: call `restore` until it is done, then play on */
  resume?: { log: LoggedCommand[]; tick: number };
  /** guidance outside missions */
  steps?: Step[];
}

export const SPEEDS = [0.5, 1, 2, 4, 8] as const;

/**
 * Owns the simulation, the fixed-timestep accumulator, the local player's selection and groups, the command
 * log, the AI controllers and mission objectives. Rendering reads from here; input, HUD and AI write commands in.
 */
export class Game {
  readonly config: GameConfig;
  world: World;
  readonly localPlayer = 0;
  readonly selected = new Set<number>();
  readonly groups = new Map<number, number[]>();
  /** Every human command with the tick it was applied on. Seed + config + this log reproduces the game. */
  readonly log: LoggedCommand[] = [];
  readonly mission: Mission | undefined;
  readonly isReplay: boolean;

  speed = 1;
  paused = false;
  commandMode: CommandMode = 'none';
  /** touch only: the next one-finger drag draws a selection box instead of panning */
  boxSelect = false;
  camera: CameraApi | null = null;
  objectives: ObjectiveState[] = [];
  /** hint text currently shown by the mission, if any */
  hint: string | null = null;
  guide: GuideState | null = null;
  /** everything characters have said so far; the HUD shows it at reading speed */
  readonly said: Line[] = [];
  /** places the mission wants on the map */
  markers: Marker[] = [];
  /** entity under the pointer, or 0 */
  hover = 0;
  /** send a mixed group at the speed of its slowest member */
  marchTogether = false;
  /** champion powers that cast themselves when they would do some good */
  readonly autoPowers = new Set<PowerSlot>();
  /** touch only: taps add orders to the end of a unit's plan, as Shift does with a mouse */
  queueOrders = false;
  /** called when the player flips either of the two above during a battle, so the choice can be saved */
  onPrefs: (() => void) | null = null;
  /** the player is considering this spot for a base, so show what it would reach */
  siting = false;
  lastAlert: { x: number; y: number; kind: string; tick: number } | null = null;
  summary: GameSummary | null = null;
  toast: ((msg: string, kind?: 'info' | 'ok' | 'error') => void) | null = null;

  private queue: Command[] = [];
  private accumulator = 0;
  private ais: AiController[] = [];
  private replayLog: LoggedCommand[];
  private replayIdx = 0;
  /** the tick a saved battle has to reach before the player takes over, or -1 */
  private resumeAt = -1;
  private eventListeners = new Set<(events: readonly SimEvent[]) => void>();
  private alertListeners = new Set<(a: { x: number; y: number; kind: string }) => void>();
  private overListeners = new Set<(s: GameSummary) => void>();
  private steps: Step[];
  private stepIdx = 0;
  private chatter: Chatter[];
  private shownHints = new Set<number>();
  private spoken = new Set<number>();

  constructor(opts: GameOptions = {}) {
    this.mission = opts.mission;
    this.config = { ...DEFAULT_CONFIG, ...(opts.mission?.config ?? {}), ...(opts.config ?? {}) };
    if (opts.mission) {
      this.config.mode = 'mission';
      this.config.missionId = opts.mission.id;
      const run = this.config.campaign ?? NO_RUN;
      this.config.playerRealm = opts.mission.leader?.(run) ?? opts.mission.realm;
      // Always from the mission's own setting, so a restart or replay does not shift it twice.
      this.config.difficulty = shiftDifficulty(opts.mission.config.difficulty ?? DEFAULT_CONFIG.difficulty, run.challenge);
      this.config.enemyRealm = opts.mission.enemyRealm;
    }
    this.chatter = opts.mission?.chatter ?? (this.config.rival ? rivalChatter(this.config.rival) : []);
    this.world = createSkirmish(this.config);
    this.isReplay = opts.replay !== undefined;
    this.replayLog = opts.replay ?? opts.resume?.log ?? [];
    this.resumeAt = opts.resume?.tick ?? -1;
    if (opts.mission) {
      opts.mission.setup(this.world, this.run);
      applyPerks(this.world, this.localPlayer, this.run, opts.mission.id);
      this.markers = opts.mission.markers?.(this.world) ?? [];
      this.objectives = opts.mission.objectives.map((o) => ({ id: o.id, text: o.text, done: false, hidden: o.hidden === true, optional: o.optional === true, progress: '' }));
    }
    this.steps = this.isReplay ? [] : (opts.mission?.steps ?? opts.steps ?? []);
    const wantAi = this.world.siege === null && opts.mission?.enemyAi !== false;
    if (opts.aiFactory && wantAi) {
      for (const p of this.world.players) if (p.id !== this.localPlayer && !p.isNeutral) this.ais.push(opts.aiFactory(p.id, this.config.difficulty, this.world));
    }
  }

  private get run() {
    return this.config.campaign ?? NO_RUN;
  }

  get localRealm() {
    return (this.world.players[this.localPlayer] as { realm: GameConfig['playerRealm'] }).realm;
  }

  /** The local player's command. Ignored during a replay. */
  issue(cmd: Command): void {
    if (this.isReplay || this.world.over) return;
    // A unit told to hold goes back to holding after it has moved or attacked.
    this.queue.push(cmd.type === 'move' || cmd.type === 'attackMove' || cmd.type === 'attack' ? { ...cmd, keepHold: true } : cmd);
  }

  onEvents(cb: (events: readonly SimEvent[]) => void): () => void {
    this.eventListeners.add(cb);
    return () => this.eventListeners.delete(cb);
  }
  onAlert(cb: (a: { x: number; y: number; kind: string }) => void): () => void {
    this.alertListeners.add(cb);
    return () => this.alertListeners.delete(cb);
  }
  onGameOver(cb: (s: GameSummary) => void): () => void {
    this.overListeners.add(cb);
    return () => this.overListeners.delete(cb);
  }

  setCommandMode(mode: CommandMode): void {
    this.commandMode = mode;
  }

  /** Advance by wall-clock milliseconds, running as many fixed ticks as fit at the current speed. */
  update(dtMs: number): void {
    this.updateGuide();
    if (this.paused || this.world.over || this.resumeAt >= 0) return;
    this.accumulator += Math.min(dtMs, 250) * this.speed;
    let guard = 0;
    while (this.accumulator >= TICK_MS && !this.world.over && guard++ < 40) {
      this.tickOnce();
      this.accumulator -= TICK_MS;
    }
    for (const id of this.selected) if (!this.world.entities.has(id)) this.selected.delete(id);
  }

  /**
   * Work through a saved battle for about `budgetMs`. Returns how far it has come, 0 to 1. At 1 the player can take over:
   * lines already spoken and hints already shown stay in the past.
   */
  restore(budgetMs: number): number {
    if (this.resumeAt < 0) return 1;
    const stop = performance.now() + budgetMs;
    while (this.world.tick < this.resumeAt && !this.world.over) {
      this.tickOnce();
      if (this.world.tick % 20 === 0 && performance.now() >= stop) break;
    }
    if (this.world.tick < this.resumeAt && !this.world.over) return this.world.tick / this.resumeAt;
    this.resumeAt = -1;
    this.replayLog = [];
    this.replayIdx = 0;
    this.said.length = 0;
    this.hint = null;
    this.lastAlert = null;
    this.world.events.length = 0;
    return 1;
  }

  /** Render interpolation factor between the previous and current tick. */
  get alpha(): number {
    return Math.min(1, this.accumulator / TICK_MS);
  }

  private tickOnce(): void {
    const w = this.world;
    const cmds: Command[] = this.queue.splice(0);
    // replayed human commands
    while (this.replayIdx < this.replayLog.length && (this.replayLog[this.replayIdx] as LoggedCommand).tick <= w.tick) {
      cmds.push((this.replayLog[this.replayIdx++] as LoggedCommand).cmd);
    }
    if (!this.isReplay && this.resumeAt < 0 && w.tick % AUTO_CAST_TICKS === 0 && !cmds.some((c) => c.type === 'power')) {
      // Logged with the player's own orders, so a replay repeats it without having to decide again.
      const power = autoPower(w, this.localPlayer, this.autoPowers);
      if (power) cmds.push({ type: 'power', player: this.localPlayer, power });
    }
    const humanCount = cmds.length;
    for (const ai of this.ais) ai.update(w, (c) => cmds.push(c));
    if (!this.isReplay) for (let i = 0; i < humanCount; i++) this.log.push({ tick: w.tick, cmd: cmds[i] as Command });
    const results = step(w, cmds);
    results.forEach((r, i) => {
      const c = cmds[i];
      if (!r.ok && r.reason && c && c.player === this.localPlayer && !this.isReplay) this.toast?.(r.reason, 'error');
    });
    this.publish(w.events);
    const me = w.players[this.localPlayer];
    // Other sides may still be fighting, but the player's game ends with their last base.
    if (me?.eliminated && !w.over) this.finishWith('defeat', me.resigned ? 'resign' : 'elimination', me.resigned ? undefined : (this.mission?.failure?.(w, this.localPlayer) ?? undefined));
    if (w.tick % 10 === 0) {
      this.evaluateMission();
      if (!w.over) this.listen();
    }
    if (w.over && !this.summary) {
      this.evaluateObjectives(); // a win by elimination must still tick the final objectives
      this.finish();
    }
  }

  /** Move past finished steps and refresh what the current one points at. */
  private updateGuide(): void {
    if (this.steps.length === 0) return;
    const v = { world: this.world, player: this.localPlayer, selected: this.selected };
    while (this.stepIdx < this.steps.length && (this.steps[this.stepIdx] as Step).done(v)) this.stepIdx++;
    const s = this.world.over ? undefined : this.steps[this.stepIdx];
    this.guide = s ? { id: s.id, text: nameUnits(this.world, this.localPlayer, s.text), focus: s.focus ?? null, point: s.point?.(v) ?? null } : null;
  }

  /** How many guide steps are behind the player. Saved with a battle, so advice does not start over. */
  get guideStep(): number {
    return this.stepIdx;
  }
  set guideStep(n: number) {
    this.stepIdx = Math.max(0, Math.floor(n) || 0);
  }

  /** Stop the step-by-step guide for this game. */
  skipGuide(): void {
    this.stepIdx = this.steps.length;
    this.guide = null;
  }

  /** The player has eyes on this spot. */
  private sees(x: number, y: number): boolean {
    const w = this.world;
    return !w.fog || w.vis[this.localPlayer]?.[Math.floor(y) * w.map.width + Math.floor(x)] === VIS_VISIBLE;
  }

  private announce(e: SimEvent): void {
    const me = this.localPlayer;
    if (e.type === 'levelUp' && e.owner === me) {
      const p = sidePowers(this.world, me).find((d) => d.level === e.level);
      this.toast?.(`Champion level ${e.level}.${p ? ` ${p.name} unlocked: press ${p.hotkey}.` : ''}`, 'ok');
    } else if (e.type === 'planFailed' && e.owner === me) this.toast?.(e.reason, 'error');
    else if (e.type === 'championDown' && e.owner === me) this.toast?.(`Your champion fell. They'll return to your base in ${Math.round(e.seconds)} seconds.`, 'error');
    else if (e.type === 'championBack' && e.owner === me) this.toast?.('Your champion is back.', 'ok');
    else if (e.type === 'boon' && e.owner === me) this.toast?.(`Boon chosen: ${BOONS[e.boon].name}.`, 'ok');
    else if (e.type === 'relicDrop' && e.owner < 0 && this.sees(e.x, e.y)) this.toast?.(`${RELICS[e.relic].name} dropped. Walk any unit over it to pick it up.`, 'info');
    else if (e.type === 'relicTaken' && e.owner === me) this.toast?.(`${RELICS[e.relic].name}: ${RELICS[e.relic].desc}`, 'ok');
    else if (e.type === 'relicFull' && e.owner === me) this.toast?.(`Your champion already carries ${this.world.players[me]?.relicSlots ?? 0} relics. Drop one to take the ${RELICS[e.relic].name}.`, 'info');
    else if (e.type === 'championSaved' && e.owner === me) this.toast?.('The Death mask saved your champion. It won\'t work again in this battle.', 'ok');
    else if (e.type === 'decree' && e.owner === me) this.toast?.(`Decree chosen: ${DECREES[e.decree].name}.`, 'ok');
  }

  private publish(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    for (const l of this.eventListeners) l(events);
    for (const e of events) {
      this.announce(e);
      if (e.type === 'wave') this.lastAlert = { x: e.x, y: e.y, kind: 'wave', tick: this.world.tick };
      if (e.type === 'alert' && e.owner === this.localPlayer) {
        this.lastAlert = { x: e.x, y: e.y, kind: e.kind, tick: this.world.tick };
        for (const l of this.alertListeners) l(this.lastAlert);
      }
      if (e.type === 'eliminated' && e.player !== this.localPlayer && !this.world.over) {
        const p = this.world.players[e.player];
        const left = this.world.players.filter((q) => q.id !== this.localPlayer && !q.isNeutral && !q.eliminated).length;
        if (p && left > 0) this.toast?.(`${REALMS[p.realm].name} ${p.realm === 'marsh' ? 'are' : 'is'} defeated. ${left === 1 ? '1 enemy' : `${left} enemies`} left.`, 'ok');
      }
    }
  }

  private evaluateObjectives(): void {
    const m = this.mission;
    if (!m) return;
    const objs: Objective[] = m.objectives;
    objs.forEach((o, i) => {
      const st = this.objectives[i];
      if (!st) return;
      if (!st.done && o.check(this.world, this.localPlayer)) st.done = true;
      st.progress = o.progress?.(this.world, this.localPlayer) ?? '';
      if (st.hidden && st.done) st.hidden = false;
    });
  }

  /** Scripted events change the world, so what has fired is kept in the world and a replay repeats it exactly. */
  private runScript(m: Mission): void {
    const w = this.world;
    m.update?.(w, this.run);
    for (const t of m.triggers ?? []) {
      const key = `fired.${t.id}`;
      if (w.script[key] || !t.when(w, this.run)) continue;
      w.script[key] = 1;
      const at = t.run(w, this.run);
      if (t.notice) this.toast?.(t.notice, 'info');
      if (at) {
        this.lastAlert = { x: at.x, y: at.y, kind: 'event', tick: w.tick };
        for (const l of this.alertListeners) l(this.lastAlert);
      }
    }
    this.markers = m.markers?.(w) ?? [];
  }

  /** Lines never change the battle, so they aren't part of the world. */
  private listen(): void {
    this.chatter.forEach((c, i) => {
      if (this.spoken.has(i) || !c.when(this.world)) return;
      this.spoken.add(i);
      this.said.push(...c.lines);
    });
  }

  private evaluateMission(): void {
    const m = this.mission;
    if (!m || this.world.over) return;
    const w = this.world;
    this.runScript(m);
    this.evaluateObjectives();
    if (!this.guide) m.hints.forEach((h, i) => {
      if (this.shownHints.has(i)) return;
      const due = (h.atTick !== undefined && w.tick >= h.atTick) || (h.when?.(w) ?? false);
      if (due) {
        this.shownHints.add(i);
        this.hint = nameUnits(this.world, this.localPlayer, h.text);
      }
    });
    const fail = m.failure?.(w, this.localPlayer) ?? null;
    if (fail) {
      this.finishWith('defeat', 'objective', fail);
      return;
    }
    const required = this.objectives.filter((o) => !o.optional);
    if (required.length > 0 && required.every((o) => o.done)) this.finishWith('victory', 'objective');
  }

  private finishWith(outcome: 'victory' | 'defeat', reason: 'elimination' | 'objective' | 'resign', note?: string): void {
    const w = this.world;
    if (w.over && this.summary) return;
    w.over = true;
    w.winner = outcome === 'victory' ? this.localPlayer : (w.players.find((p) => p.id !== this.localPlayer && !p.isNeutral && !p.eliminated)?.id ?? 1);
    w.overReason = reason;
    const over: SimEvent = { type: 'gameOver', winner: w.winner, reason };
    w.events.push(over);
    this.publish([over]); // the tick's other events are already out
    this.finish(note);
  }

  private finish(note?: string): void {
    const w = this.world;
    const outcome = w.winner === this.localPlayer ? 'victory' : 'defeat';
    this.summary = {
      outcome, reason: w.overReason, ticks: w.tick, config: this.config, stats: w.players.map((p) => p.stats),
      championLevel: w.players[this.localPlayer]?.champion?.level,
      ...(w.siege ? { waves: w.siege.cleared } : {}),
      ...(w.stand ? { boons: [...w.stand.boons] } : {}),
      ...(note ? { note } : {}),
      ...(this.config.conquest ? { conquest: carriedOut(w) } : {}),
      ...(this.mission && !this.config.conquest && outcome === 'victory' ? { stars: this.stars(this.mission) } : {}),
    };
    for (const l of this.overListeners) l(this.summary);
  }

  /** One star for winning, one for beating par, one for any bonus objective. */
  private stars(m: Mission): number {
    const inTime = this.world.tick <= m.par * 60 * TICK_RATE;
    return 1 + (inTime ? 1 : 0) + (this.objectives.some((o) => o.optional && o.done) ? 1 : 0);
  }

  // ---- selection and groups ---------------------------------------------------------------

  selectedEntities(): Entity[] {
    const out: Entity[] = [];
    for (const id of this.selected) {
      const e = this.world.entities.get(id);
      if (e && e.owner === this.localPlayer) out.push(e);
    }
    return out;
  }

  setGroup(n: number): void {
    this.groups.set(n, [...this.selected].filter((id) => this.world.entities.get(id)?.owner === this.localPlayer));
  }

  /** Select a control group. Returns the entities selected (empty if the group is empty). */
  recallGroup(n: number): Entity[] {
    const ids = (this.groups.get(n) ?? []).filter((id) => this.world.entities.has(id));
    this.groups.set(n, ids);
    this.selected.clear();
    for (const id of ids) this.selected.add(id);
    return this.selectedEntities();
  }

  /** The player's base carriers, planted or not. */
  carriers(): Entity[] {
    return carriersOf(this.world, this.localPlayer);
  }

  get seconds(): number {
    return Math.floor(this.world.tick / TICK_RATE);
  }

  /** Hand the full human command log to a replay. */
  exportReplay(): { config: GameConfig; log: LoggedCommand[] } {
    return { config: this.config, log: [...this.log] };
  }
}
