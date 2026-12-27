// Pixi's default shader setup uses new Function(); this entry swaps in CSP-safe code so the game
// also runs in locked-down frames that forbid eval.
import 'pixi.js/unsafe-eval';
import './ui/styles/tokens.css';
import { MAP_DIMENSIONS, MAX_OPPONENTS, sideRealms, type AppHooks, type GameConfig, type GameSummary } from './app/config';
import { showBriefing } from './app/briefing';
import { showScene } from './app/scene';
import { MusicDirector } from './app/director';
import { clearBattle, loadBattle, snapshot, storeBattle, type SavedBattle } from './app/savegame';
import { audio } from './audio';
import { collect, isUnlocked, loadProgress, medalCount, medalsWon, nextMission, quickDifficulty, recordGame, runOf, recordConquest, saveProgress, starTotal, starsLeft, togglePerk, type Progress } from './app/progress';
import { daysLeft, shareText, weekOf, weeklyConfig, weeklyScore } from './app/weekly';
import { SIEGE_STEPS, SKIRMISH_STEPS } from './campaign/advice';
import { CHALLENGES, PERKS } from './campaign/run';
import { AFTER, BEFORE, CHAPTERS, SECOND, chapterOf, type Scene, type Speaker } from './campaign/story';
import { MISSIONS, missionById } from './campaign/missions';
import { missionFor, survivors } from './conquest/battle';
import { currentStage, isOpen, placeOf, postings, STAGES } from './conquest/map';
import { battleConfig, countDefeat, finishBattle, loadRun, MAX_DEFEATS, newRun, storeRun, takeReward, type ConquestRun } from './conquest/run';
import { RIVALS } from './data/rivals';
import type { Mission } from './campaign/types';
import artIndexJson from './data/artIndex.json';
import assetIndexJson from './data/assetIndex.json';
import { spriteFile } from './data/sprites';
import { DEFAULT_CONFIG } from './app/config';
import { MEDALS, medalsFor, poolFor } from './data/boons';
import { REALMS, type Realm } from './data/defs';
import { Game, type LoggedCommand } from './game';
import { attachInput, type InputHandle } from './input';
import { GameRenderer } from './render/renderer';
import { createAi } from './sim/ai';
import { championOf } from './sim/champion';
import { toTiles } from './sim/core';
import { hashWorld, warbandRealm } from './sim/world';
import { isCompact, settings } from './ui/kit';
import { isTouch } from './ui/kit/touch';
import { mountShell, type Shell, type ShellServices } from './ui/app-shell';
import { createHotkeys, mountHud, type Hud, type HudServices } from './ui/hud';

const BASE = import.meta.env.BASE_URL;
const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];

interface AssetIndex {
  units: Record<string, Record<string, string>>;
  tiers: Record<string, Record<string, string>>;
  portraits: Record<string, Record<string, string>>;
}
const assets = assetIndexJson as AssetIndex;
const art = artIndexJson as unknown as Record<string, Record<string, string>>;

// ---- session -----------------------------------------------------------------------------

interface Session {
  game: Game;
  view: GameRenderer;
  hud: Hud;
  input: InputHandle;
  director: MusicDirector;
  unsubs: (() => void)[];
  ticker: (t: { deltaMS: number }) => void;
  mission: Mission | undefined;
  config: GameConfig;
  /** the log of the game being watched or played, kept for replay */
  log: LoggedCommand[];
  isReplay: boolean;
}

let session: Session | null = null;
/** the pause menu is up */
let menuOpen = false;
let shell: Shell;
let progress = loadProgress();
let saved = loadBattle();
let conquest = loadRun();
let lastFinished: { config: GameConfig; mission: Mission | undefined; log: LoggedCommand[] } | null = null;

const gameRoot = (): HTMLElement => document.getElementById('game-root') as HTMLElement;
const hudRoot = (): HTMLElement => document.getElementById('hud-root') as HTMLElement;
const boot = (): HTMLElement | null => document.getElementById('boot');

function setLoading(text: string | null): void {
  const el = boot();
  if (!el) return;
  if (text === null) el.classList.add('gone');
  else {
    el.textContent = text;
    el.classList.remove('gone');
  }
}

const services: ShellServices = {
  audio,
  portraitFor: (unit, realm) => {
    const f = assets.portraits[unit]?.[realm];
    return f ? `${BASE}portraits/${f}` : null;
  },
  spriteFor: (unit, realm) => {
    const f = spriteFile(unit, realm);
    return f ? `${BASE}sprites/${f}` : null;
  },
  tierSpriteFor: (tier, realm) => {
    const f = assets.tiers[realm]?.[String(tier)];
    return f ? `${BASE}sprites/${f}` : null;
  },
  artFor: (name) => {
    for (const group of ['ui', 'terrain', 'decor']) {
      const p = art[group]?.[name];
      if (p) return `${BASE}${p}`;
    }
    return null;
  },
  missions: [],
  progress: { relics: [], decrees: [], next: null, bestWave: 0, stands: {}, medals: 0, won: 0, quickDifficulty: 'recruit' },
  campaign: { chapters: [], challenge: 'normal', challenges: CHALLENGES, stars: 0, starsLeft: 0, perks: [] },
  conquest: { run: null, wins: {}, hardWins: 0, saved: null, restartCosts: false },
};

/** A mission's painting: one of the backdrops, or a champion's portrait. */
function paintingFor(m: Mission): string | null {
  const who = m.art.startsWith('portrait_') ? (m.art.slice(9) as Realm) : null;
  return who ? services.portraitFor('champion', who) : services.artFor(m.art);
}

function faceFor(s: Speaker): string | null {
  if (s.face.kind === 'base') return services.tierSpriteFor?.(s.face.tier, s.realm) ?? null;
  return s.face.kind === 'portrait' ? services.portraitFor(s.face.unit, s.realm) : services.spriteFor(s.face.unit, s.realm);
}

function setProgress(p: Progress): void {
  progress = p;
  saveProgress(p);
  refreshMissions();
}

/** Play a scene and remember what was decided in it. `card` opens with the chapter title. */
function playScene(mission: Mission, scene: Scene | undefined, card: boolean, then: () => void): void {
  if (!scene) return then();
  const n = chapterOf(mission.id);
  const c = CHAPTERS[n];
  showScene({
    scene, art: paintingFor(mission), faceFor,
    chapter: card && c?.missions[0] === mission.id ? { number: n + 1, title: c.title, blurb: c.blurb, realm: c.realm } : undefined,
    chosen: scene.choice ? progress.choices[scene.choice.id] : undefined,
    onDone: (picked) => {
      if (picked && scene.choice) setProgress({ ...progress, choices: { ...progress.choices, [scene.choice.id]: picked } });
      then();
    },
  });
}

/** This battle belongs to the Conquest in progress, not to one that was thrown away. */
const isMine = (run: ConquestRun, c: GameConfig | undefined): boolean => !!c?.conquest && run.status === 'active' && isOpen(c.conquest.place, run) && postings(run)[c.conquest.place].seed === c.seed;

/** Mark relics and decrees as found in the collection. */
function remember(found: Parameters<typeof collect>[1]): void {
  const next = collect(progress, found);
  if (next === progress) return;
  progress = next;
  saveProgress(progress);
  Object.assign(services.progress, { relics: progress.relics, decrees: progress.decrees });
}

function setConquest(run: ConquestRun | null): void {
  conquest = run;
  storeRun(run);
  if (run) remember({ relics: run.relics, decrees: run.decrees });
  refreshMissions();
}

function refreshMissions(): void {
  services.missions.length = 0;
  const today = new Date();
  const week = weekOf(today);
  const challenge = weeklyConfig(week);
  services.progress = {
    relics: progress.relics, decrees: progress.decrees,
    next: nextMission(progress), bestWave: progress.bestWave, stands: progress.stands, medals: medalCount(progress),
    weekly: { week, realm: challenge.playerRealm, twists: challenge.stand?.twists ?? [], daysLeft: daysLeft(today), best: progress.weekly?.week === week ? progress.weekly : null },
    won: progress.won, quickDifficulty: quickDifficulty(progress), saved: saved ? { title: savedTitle(saved), minutes: Math.floor(saved.tick / 1200) } : null,
  };
  const here = saved?.config.conquest;
  services.conquest = {
    run: conquest, wins: progress.conquests, hardWins: progress.hardConquests,
    saved: here && conquest && isMine(conquest, saved?.config) ? here.place : null, restartCosts: false,
  };
  services.campaign = {
    chapters: CHAPTERS, challenge: progress.challenge, challenges: CHALLENGES, stars: starTotal(progress), starsLeft: starsLeft(progress),
    perks: PERKS.map((p) => ({ ...p, owned: progress.perks.includes(p.id) })),
  };
  MISSIONS.forEach((m) => {
    services.missions.push({
      id: m.id, title: m.title, realm: m.realm, blurb: m.blurb,
      objectives: m.objectives.filter((o) => !o.hidden).map((o) => (o.optional ? `Bonus: ${o.text}` : o.text)),
      locked: !isUnlocked(progress, m.id),
      completed: progress.completed.includes(m.id),
      stars: progress.stars[m.id] ?? 0,
      par: m.par,
      art: paintingFor(m),
      chapter: chapterOf(m.id),
    });
  });
}

// ---- the saved battle ----------------------------------------------------------------------

const SAVE_EVERY_MS = 10_000;
/** A battle opened by mistake must not wipe a longer one, so it saves by itself only after this many ticks. */
const SAVE_FROM = 400;

function saveSession(force = false): boolean {
  const s = session;
  if (!s || s.isReplay || s.game.world.over || (!force && s.game.world.tick < SAVE_FROM)) return false;
  const r = s.view.viewRectTiles();
  const next = snapshot(s.game, { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, zoom: s.view.zoom });
  if (!storeBattle(next)) return false;
  saved = next;
  return true;
}

function dropSave(): void {
  saved = null;
  clearBattle();
}

function savedTitle(s: SavedBattle): string {
  const c = s.config;
  if (c.conquest) return `Conquest: ${placeOf(c.conquest.place)?.name ?? 'battle'}`;
  if (c.mode === 'mission') return missionById(c.missionId ?? '')?.title ?? 'Mission';
  if (c.mode === 'survival') return `${c.stand?.week ? 'Weekly challenge' : 'Last Stand'} as ${REALMS[c.playerRealm].name.replace('The', 'the')}`;
  const foes = sideRealms(c).length - 1;
  if (c.rival) return `${REALMS[c.playerRealm].name} against ${RIVALS[c.rival].name}`;
  return foes > 1 ? `${REALMS[c.playerRealm].name} against ${foes} enemies` : `${REALMS[c.playerRealm].name} against ${REALMS[c.enemyRealm].name.replace('The', 'the')}`;
}

// ---- game lifecycle ----------------------------------------------------------------------

function stopGame(): void {
  const s = session;
  if (!s) return;
  session = null;
  menuOpen = false;
  s.view.app.ticker.remove(s.ticker as never);
  s.unsubs.forEach((u) => u());
  s.input.dispose();
  s.hud.dispose();
  try {
    s.view.app.destroy(true, { children: true });
  } catch {
    /* a failed teardown must not block the next game */
  }
  gameRoot().replaceChildren();
  hudRoot().replaceChildren();
  audio.setAmbient('none');
}

function viewInfo(game: Game, view: GameRenderer): { cx: number; cy: number; radius: number; localPlayer: number } {
  const r = view.viewRectTiles();
  return { cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2, radius: Math.max(r.x1 - r.x0, r.y1 - r.y0) / 2 + 4, localPlayer: game.localPlayer };
}

interface StartOptions {
  config?: Partial<GameConfig>;
  mission?: Mission;
  replay?: LoggedCommand[];
  fromConfig?: GameConfig;
  resume?: SavedBattle;
}

async function startGame(opts: StartOptions): Promise<void> {
  stopGame();
  shell.show('none');
  shell.hideGameOver();
  shell.hidePause();
  setLoading('Loading the battle');
  audio.unlock();
  const game = new Game({
    config: opts.fromConfig ?? opts.config,
    mission: opts.mission,
    aiFactory: createAi,
    replay: opts.replay,
    resume: opts.resume,
    // A mission brings its own guide or none: battle advice would tell the player to do the wrong thing.
    steps: !opts.mission && settings.get().showTips ? (opts.config?.mode === 'survival' || opts.fromConfig?.mode === 'survival' ? SIEGE_STEPS : SKIRMISH_STEPS) : [],
  });
  if (opts.resume) {
    const back = opts.resume;
    for (let done = 0; (done = game.restore(60)) < 1; ) {
      setLoading(`Restoring your battle: ${Math.floor(done * 100)}%`);
      await new Promise((r) => window.setTimeout(r));
    }
    if (game.world.over || hashWorld(game.world) !== back.hash) {
      dropSave();
      refreshMissions();
      setLoading(null);
      shell.show('title');
      audio.setMusic('menu', 'crown');
      shell.toast('The game has been updated since you saved, so that battle can\'t be resumed.', 'error');
      return;
    }
    for (const [n, ids] of back.groups) game.groups.set(n, ids);
    game.guideStep = back.guide;
  }
  const sides = sideRealms(game.config);
  const realms: Realm[] = [...new Set(game.config.neutrals ? [...sides, warbandRealm(sides)] : sides)];

  const view = new GameRenderer();
  await view.init();
  gameRoot().appendChild(view.app.canvas);
  await view.loadAssets(realms, { art: true });
  view.buildTerrain(game);

  game.camera = {
    centerOnTile: (x, y) => view.glideToTile(x, y),
    viewRectTiles: () => view.viewRectTiles(),
    get zoom() {
      return view.zoom;
    },
  };
  const home = game.carriers()[0] ?? championOf(game.world, game.localPlayer);
  if (isCompact()) view.zoom = 0.5;
  if (home) {
    view.centerOnTile(toTiles(home.x), toTiles(home.y), game);
    if (!game.isReplay) game.selected.add(home.id);
  }
  game.speed = game.isReplay ? 4 : (opts.resume?.speed ?? settings.get().defaultSpeed);
  if (opts.resume) {
    if (opts.resume.view) {
      view.zoom = opts.resume.view.zoom;
      view.centerOnTile(opts.resume.view.x, opts.resume.view.y, game);
    }
    // Let the player look around before anything happens.
    game.paused = true;
  }

  const centre = (x: number, y: number): void => view.glideToTile(x, y);
  const hudServices: HudServices = {
    audio,
    spriteFor: services.spriteFor,
    portraitFor: services.portraitFor,
    tierSpriteFor: (realm, tier) => services.tierSpriteFor?.(tier, realm) ?? null,
    onMenu: () => pause(),
    onSurrender: () => game.issue({ type: 'resign', player: game.localPlayer }),
    showCursorMode: (mode) => {
      view.app.canvas.style.cursor = mode === 'none' ? 'default' : 'crosshair';
    },
  };
  const hud = mountHud(hudRoot(), game, hudServices);
  const hotkeys = createHotkeys(game, { centerOnTile: centre });
  const director = new MusicDirector(game, audio);
  // A tactical pause (B or the pause button) still takes orders; an open menu does not.
  const blocked = (): boolean => menuOpen || hud.busy();
  const input = attachInput(game, view, {
    hotkeys: {
      onKeyDown: (ev) => {
        if (hotkeys.onKeyDown(ev)) return true;
        if (ev.key === 'Escape') {
          pause();
          return true;
        }
        return false;
      },
      onKeyUp: (ev) => hotkeys.onKeyUp(ev),
    },
    edgeScroll: () => settings.get().edgeScroll,
    onCursor: (c) => {
      view.app.canvas.style.cursor = c;
    },
    blocked,
  });

  const unsubs: (() => void)[] = [];
  unsubs.push(
    game.onEvents((events) => {
      view.handleEvents(events);
      audio.handleEvents(events, viewInfo(game, view));
      director.onEvents(events);
      if (game.isReplay) return;
      for (const e of events) {
        if (e.type === 'relicTaken' && e.owner === game.localPlayer) remember({ relics: [e.relic] });
        else if (e.type === 'decree' && e.owner === game.localPlayer) remember({ decrees: [e.decree] });
      }
    }),
  );
  unsubs.push(game.onGameOver((summary) => onGameOver(game, summary)));
  game.toast = (m, k) => shell.toast(m, k);

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let sinceSave = 0;
  const ticker = (t: { deltaMS: number }): void => {
    const dt = t.deltaMS;
    if (!game.paused && (sinceSave += dt) >= SAVE_EVERY_MS) {
      sinceSave = 0;
      saveSession();
    }
    input.update(dt);
    game.update(dt);
    view.harvest.still = settings.get().reducedMotion || calm.matches;
    view.render(game, performance.now());
    hud.update(performance.now());
    director.update(performance.now());
  };
  view.app.ticker.add(ticker as never);

  session = {
    game, view, hud, input, director, unsubs, ticker, mission: opts.mission, config: game.config,
    log: game.isReplay ? (opts.replay ?? []) : game.log, isReplay: game.isReplay,
  };
  Object.assign(window, { __dk: { game, view } });

  audio.setAmbient(game.localRealm === 'marsh' ? 'swamp' : 'grass');
  director.force('peace');
  setLoading(null);
}

function pause(): void {
  const s = session;
  if (!s || s.game.world.over) return;
  // A choice on screen already holds the clock; the pause menu would only cover it.
  if (s.hud.busy()) return;
  s.game.paused = true;
  menuOpen = true;
  saveSession();
  services.conquest.restartCosts = !s.isReplay && conquest?.lasting === true && isMine(conquest, s.config);
  shell.showPause();
  audio.ui('open');
}

function onGameOver(game: Game, summary: GameSummary): void {
  const s = session;
  if (!s) return;
  const won = summary.outcome === 'victory';
  s.director.force(won ? 'victory' : 'defeat');
  audio.ui(won ? 'victory' : 'defeat');
  lastFinished = { config: game.config, mission: s.mission, log: game.isReplay ? s.log : [...game.log] };
  const mission = s.mission;
  const before = progress;
  if (!game.isReplay) {
    dropSave();
    progress = recordGame(progress, summary);
    saveProgress(progress);
    refreshMissions();
  }
  const fought = !game.isReplay && conquest && isMine(conquest, game.config) ? conquest : null;
  if (fought) {
    const after = finishBattle(fought, summary);
    if (after.status === 'won') {
      progress = recordConquest(progress, after.realm, after.lasting);
      saveProgress(progress);
    }
    setConquest(after);
  }
  const i = mission ? MISSIONS.indexOf(mission) : -1;
  const next = won && i >= 0 ? MISSIONS[i + 1]?.id : undefined;
  const medals = !game.isReplay && game.config.mode === 'survival' && !game.config.stand?.week ? medalsWon(before, progress, game.config.playerRealm) : 0;
  const stand = game.config.stand?.week ? { weekly: { score: weeklyScore(summary), best: progress.weekly?.week === game.config.stand.week ? progress.weekly.score : weeklyScore(summary) } } : {};
  const extra = { nextMission: next, record: !game.isReplay && (summary.waves ?? 0) > before.bestWave && game.config.mode === 'survival' && !game.config.stand?.week, isReplay: game.isReplay, easier: !won && !!mission && !game.config.conquest && !game.isReplay && game.config.campaign?.challenge !== 'easy',
    medals: medals > 0 ? MEDALS.slice(medalsFor(before.stands[game.config.playerRealm] ?? 0)).slice(0, medals).map((x) => x.name) : [],
    unlocked: poolFor(medalCount(progress)).filter((b) => !poolFor(medalCount(before)).includes(b)),
    ...stand,
    ...(fought && conquest ? { conquest: { status: conquest.status, reward: conquest.pending !== null, lasting: conquest.lasting, lost: fought.army.length - (summary.conquest?.army.length ?? 0), defeatsLeft: Math.max(0, MAX_DEFEATS - conquest.defeats), ...(currentStage(conquest) > currentStage(fought) ? { next: STAGES[currentStage(conquest) - 1]?.name } : {}) } } : {}),
  };
  window.setTimeout(() => {
    if (session !== s) return;
    if (won && mission && !game.config.conquest && !game.isReplay) {
      const after = AFTER[mission.id];
      const scene: Scene = { lines: [{ who: SECOND[mission.realm], text: mission.outro }, ...(after?.lines ?? [])], choice: after?.choice };
      playScene(mission, scene, false, () => shell.showGameOver(summary, extra));
    } else {
      shell.showGameOver(summary, extra);
    }
  }, 1800);
}

async function shareResult(s: GameSummary): Promise<void> {
  const text = shareText(s, location.origin + location.pathname);
  try {
    if (isTouch() && navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      shell.toast('Result copied. Paste it anywhere.', 'ok');
    }
  } catch (err) {
    // Closing the share sheet is a choice, not a failure.
    if ((err as Error).name !== 'AbortError') shell.toast('Your browser didn\'t allow copying. Allow clipboard access and try again.', 'error');
  }
}

// ---- app hooks ---------------------------------------------------------------------------

const hooks: AppHooks = {
  resumeSaved: () => {
    if (saved) void startGame({ fromConfig: saved.config, mission: missionFor(saved.config), resume: saved });
  },
  // Quitting an accidental battle must not cost the player the one they had saved.
  saveNow: () => saveSession(saved === null),
  startSkirmish: (config) => void startGame({ config }),
  startMission: (id) => {
    const mission = missionById(id);
    if (!mission) return;
    // Coming from a finished game: clear the field before the next scene.
    if (session) stopGame();
    shell.hideGameOver();
    shell.show('campaign');
    const brief = (): void =>
      showBriefing({ mission, art: paintingFor(mission), onContinue: () => void startGame({ mission, config: { campaign: runOf(progress) } }) });
    // Finished missions go straight to the orders, unless the scene holds a decision worth making again.
    if (progress.completed.includes(id) && !BEFORE[id]?.choice) brief();
    else playScene(mission, BEFORE[id], true, brief);
  },
  playStory: (id) => {
    const mission = missionById(id);
    if (!mission) return;
    const strip = (s: Scene | undefined): Scene => ({ lines: s?.lines ?? [] });
    playScene(mission, strip(BEFORE[id]), true, () => playScene(mission, { lines: [{ who: SECOND[mission.realm], text: mission.outro }, ...strip(AFTER[id]).lines] }, false, () => undefined));
  },
  setChallenge: (challenge) => setProgress({ ...progress, challenge }),
  togglePerk: (id) => setProgress(togglePerk(progress, id)),
  restartEasier: () => {
    const mission = session?.mission ?? lastFinished?.mission;
    if (!mission) return;
    setProgress({ ...progress, challenge: 'easy' });
    void startGame({ mission, config: { campaign: runOf(progress) } });
  },
  startLastStand: (realm) => {
    const foes = REALM_IDS.filter((r) => r !== realm);
    const seed = 1 + Math.floor(Math.random() * 999999);
    void startGame({
      config: { mode: 'survival', seed, playerRealm: realm, enemyRealm: foes[seed % foes.length] as Realm, extraEnemies: [], mapSize: 'small', fog: false, neutrals: false, difficulty: 'warlord', startingResources: 'standard', stand: { pool: poolFor(medalCount(progress)), twists: [] } },
    });
  },
  startWeekly: (week) => void startGame({ config: weeklyConfig(week) }),
  shareResult: (s) => void shareResult(s),
  openConquest: () => {
    if (session) stopGame();
    refreshMissions();
    shell.hidePause();
    shell.hideGameOver();
    shell.show('conquest');
    audio.setMusic('menu', conquest?.realm ?? 'crown');
  },
  startConquest: (realm, lasting) => {
    if (saved?.config.conquest) dropSave();
    setConquest(newRun(realm, lasting, 1 + Math.floor(Math.random() * 999_999)));
    shell.refresh();
  },
  endConquest: () => {
    if (saved?.config.conquest) dropSave();
    setConquest(null);
    shell.refresh();
  },
  fightPlace: (id) => {
    const config = conquest && battleConfig(conquest, id);
    if (config) void startGame({ fromConfig: config, mission: missionFor(config) });
  },
  takeReward: (r, leave) => {
    if (!conquest) return;
    setConquest(takeReward(conquest, r, leave));
    shell.refresh();
  },
  resume: () => {
    const s = session;
    if (!s) return;
    shell.hidePause();
    menuOpen = false;
    s.game.paused = false;
    audio.ui('close');
  },
  restart: () => {
    const s = session ?? null;
    const last = s ? { config: s.config, mission: s.mission } : lastFinished;
    if (!last) return;
    if (s && !s.isReplay) dropSave();
    const place = last.config.conquest?.place;
    if (s && !s.isReplay && !s.game.world.over && place && conquest?.lasting && isMine(conquest, s.config)) {
      // Starting over would undo the losses, so it counts as losing.
      setConquest(countDefeat({ ...conquest, army: survivors(s.game.world) }));
      if (conquest.status === 'active') hooks.fightPlace(place);
      else hooks.openConquest();
      return;
    }
    // A fresh Last Stand gets a fresh map; everything else, the weekly challenge included, restarts exactly as it was.
    if (last.config.mode === 'survival' && !last.config.stand?.week) hooks.startLastStand(last.config.playerRealm);
    else void startGame({ fromConfig: last.config, mission: last.mission });
  },
  quitToMenu: () => {
    stopGame();
    refreshMissions();
    shell.hidePause();
    shell.hideGameOver();
    shell.show('title');
    audio.setMusic('menu', 'crown');
  },
  watchReplay: () => {
    const last = session && session.game.world.over ? { config: session.config, mission: session.mission, log: session.isReplay ? session.log : [...session.game.log] } : lastFinished;
    if (!last) return;
    void startGame({ fromConfig: last.config, mission: last.mission, replay: last.log });
  },
};

// ---- boot --------------------------------------------------------------------------------

function parseQuick(): Partial<GameConfig> | null {
  const q = new URLSearchParams(window.location.search);
  if (!q.has('quick')) return null;
  const realm = (v: string | null, d: Realm): Realm => (REALM_IDS.includes(v as Realm) ? (v as Realm) : d);
  const player = realm(q.get('realm'), 'crown');
  const next = (i: number): Realm => REALM_IDS[(REALM_IDS.indexOf(player) + i) % 3] as Realm;
  const named = (q.get('enemy') ?? '').split(',').filter(Boolean);
  const count = Math.max(1, Math.min(MAX_OPPONENTS, Number(q.get('opponents')) || named.length));
  const foes = Array.from({ length: count }, (_, i) => realm(named[i] ?? null, next(i + 1)));
  const sizes = Object.keys(MAP_DIMENSIONS);
  const diff = q.get('difficulty');
  return {
    mode: q.has('survival') ? 'survival' : 'skirmish',
    seed: Number(q.get('seed')) || DEFAULT_CONFIG.seed,
    playerRealm: player,
    enemyRealm: foes[0] as Realm,
    extraEnemies: foes.slice(1),
    difficulty: diff === 'recruit' || diff === 'tyrant' ? diff : 'warlord',
    mapSize: sizes.includes(q.get('size') ?? '') ? (q.get('size') as GameConfig['mapSize']) : 'medium',
    fog: q.get('fog') !== '0',
    neutrals: q.get('neutrals') !== '0',
  };
}

async function main(): Promise<void> {
  if (conquest) remember({ relics: conquest.relics, decrees: conquest.decrees });
  refreshMissions();
  const root = document.getElementById('ui-root') as HTMLElement;
  shell = mountShell(root, hooks, services);

  // Browsers only allow sound after a gesture.
  const unlock = (): void => {
    audio.unlock();
  };
  // On touch screens only the end of a tap counts as a gesture, so keep listening past pointerdown.
  const finish = (): void => {
    unlock();
    window.removeEventListener('pointerdown', unlock);
    for (const ev of ['touchend', 'click', 'keydown']) window.removeEventListener(ev, finish);
  };
  window.addEventListener('pointerdown', unlock);
  for (const ev of ['touchend', 'click', 'keydown']) window.addEventListener(ev, finish);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      saveSession();
      pause();
      audio.suspend();
    } else audio.resume();
  });

  window.addEventListener('pagehide', () => saveSession());

  const quick = parseQuick();
  if (quick) {
    await startGame({ config: quick });
  } else {
    shell.show('title');
    audio.setMusic('menu', 'crown');
  }
  await document.fonts?.ready;
  setLoading(null);
  Object.assign(window, { __dkShell: shell, __dkHooks: hooks });
}

main().catch((err) => {
  console.error(err);
  setLoading(null);
  const pre = document.createElement('pre');
  pre.style.cssText = 'color:#f0b0a0;padding:16px;white-space:pre-wrap;position:fixed;inset:0;background:#0e0b07;z-index:200';
  pre.textContent = `Dino Knights couldn't start. Reload the page to try again.\n\nError details:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
  document.body.append(pre);
});
