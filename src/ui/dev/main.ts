import index from '../../data/assetIndex.json';
import { spriteFile } from '../../data/sprites';
import artIndex from '../../data/artIndex.json';
import { DEFAULT_CONFIG, type AppHooks, type GameSummary } from '../../app/config';
import type { Realm } from '../../data/defs';
import { mountShell, type ShellServices } from '../app-shell';
import { settings } from '../kit/settings';
import './dev.css';

type Idx = {
  units: Record<string, Record<string, string>>;
  tiers: Record<string, Record<string, string>>;
  portraits: Record<string, Record<string, string>>;
};
const idx = index as unknown as Idx;
const art = ((artIndex as unknown as { ui?: Record<string, string> }).ui ?? {}) as Record<string, string>;

const log: string[] = [];
const hooks: AppHooks = {
  startSkirmish: (c) => note(`startSkirmish ${JSON.stringify(c)}`),
  startLastStand: (r) => note(`startLastStand ${r}`),
  startWeekly: (w) => note(`startWeekly ${w}`),
  shareResult: () => note('shareResult'),
  resumeSaved: () => note('resumeSaved'),
  saveNow: () => true,
  startMission: (id) => note(`startMission ${id}`),
  openConquest: () => note('openConquest'),
  startConquest: (r, lasting) => note(`startConquest ${r} ${lasting}`),
  endConquest: () => note('endConquest'),
  fightPlace: (id) => note(`fightPlace ${id}`),
  takeReward: (r) => note(`takeReward ${r.id}`),
  resume: () => note('resume'),
  restart: () => {
    note('restart');
    shell.hideGameOver();
    shell.hidePause();
    shell.show('none');
  },
  quitToMenu: () => {
    note('quitToMenu');
    shell.hideGameOver();
    shell.hidePause();
    shell.show('title');
  },
  watchReplay: () => note('watchReplay'),
  restartEasier: () => note('restartEasier'),
  playStory: (id) => note(`playStory ${id}`),
  setChallenge: (c) => note(`setChallenge ${c}`),
  togglePerk: (id) => note(`togglePerk ${id}`),
};

function note(msg: string): void {
  log.push(msg);
  (window as unknown as { __log: string[] }).__log = log;
  shell?.toast(msg.length > 80 ? `${msg.slice(0, 77)}...` : msg);
}

const services: ShellServices = {
  audio: { ui: (n) => ((window as unknown as { __sfx: string[] }).__sfx ??= []).push(n) },
  portraitFor: (u, r) => {
    const f = idx.portraits[u]?.[r];
    return f ? `/portraits/${f}` : null;
  },
  spriteFor: (u, r) => {
    const f = spriteFile(u, r);
    return f ? `/sprites/${f}` : null;
  },
  tierSpriteFor: (t, r) => {
    const f = idx.tiers[r]?.[String(t)];
    return f ? `/sprites/${f}` : null;
  },
  artFor: (name) => (art[name] ? `/${art[name]}` : null),
  missions: [
    { id: 'm1', title: 'The First Planting', realm: 'crown', blurb: 'Plant a base, harvest, and hold the ridge against a raiding party.', objectives: ['Plant a Siege Corps', 'Reach Keep tier', 'Destroy the raiding camp'], locked: false, completed: true, stars: 2, par: 8, art: null, chapter: 0 },
    { id: 'm2', title: 'Salt on the Water', realm: 'marsh', blurb: 'Cross the flooded plain with Marsh Rangers and take the river fort from behind.', objectives: ['Cross the flooded plain', 'Capture the river fort'], locked: false, completed: false, stars: 0, par: 8, art: null, chapter: 0 },
    { id: 'm3', title: 'Before They Finish', realm: 'horde', blurb: 'The Crown is still building walls. You have until the second Keep.', objectives: ['Destroy the enemy base before it reaches Keep'], locked: true, completed: false, stars: 0, par: 8, art: null, chapter: 1 },
  ],
  campaign: {
    chapters: [{ title: 'First chapter', realm: 'crown', blurb: 'Two missions.' }, { title: 'Second chapter', realm: 'horde', blurb: 'One mission.' }],
    challenge: 'normal', challenges: [{ id: 'easy', label: 'Easy', desc: 'Smaller forces.' }, { id: 'normal', label: 'Normal', desc: 'As written.' }, { id: 'hard', label: 'Hard', desc: 'Larger forces.' }],
    stars: 4, starsLeft: 2, perks: [{ id: 'a', name: 'Full granaries', desc: 'More feed at the start.', cost: 2, track: 'Supplies', owned: true }, { id: 'b', name: 'Battle-hardened', desc: 'Champion starts at level 2.', cost: 4, track: 'Champion', owned: false }],
  },
  conquest: { run: null, wins: { crown: 1 }, hardWins: 0, saved: null, restartCosts: false },
  progress: { relics: ['scale', 'horn', 'plow', 'ruby'], decrees: ['sharp', 'harvest', 'oath'], next: 'm2', bestWave: 7, stands: { crown: 7 }, medals: 1, weekly: { week: '2026-W52', realm: 'horde', twists: ['risen', 'twofronts'], daysLeft: 3, best: { score: 1240, waves: 11 } }, won: 1, quickDifficulty: 'warlord' },
};

const shell = mountShell(document.getElementById('ui-root') as HTMLElement, hooks, services);
(window as unknown as { __shell: typeof shell; __settings: typeof settings }).__shell = shell;
(window as unknown as { __settings: typeof settings }).__settings = settings;

const summary = (outcome: GameSummary['outcome'], reason: GameSummary['reason'], pr: Realm = 'crown', er: Realm = 'horde'): GameSummary => ({
  outcome,
  reason,
  ticks: outcome === 'victory' ? 14 * 60 * 20 + 32 * 20 : 9 * 60 * 20 + 10 * 20,
  config: { ...DEFAULT_CONFIG, playerRealm: pr, enemyRealm: er },
  stats: [
    { unitsTrained: 74, unitsLost: 31, unitsKilled: 58, structuresDestroyed: 4, basesCaptured: 1, feedGathered: 9420, ironGathered: 7310, peakPopulation: 62 },
    { unitsTrained: 66, unitsLost: 58, unitsKilled: 31, structuresDestroyed: 1, basesCaptured: 0, feedGathered: 8120, ironGathered: 6890, peakPopulation: 71 },
  ],
});

const bar = document.getElementById('dev-bar') as HTMLElement;
const actions: [string, () => void][] = [
  ['title', () => shell.show('title')],
  ['skirmish', () => shell.show('skirmish')],
  ['campaign', () => shell.show('campaign')],
  ['codex', () => shell.show('codex')],
  ['help', () => shell.show('help')],
  ['settings', () => shell.show('settings')],
  ['credits', () => shell.show('credits')],
  ['pause', () => (shell.show('none'), shell.showPause())],
  ['victory', () => (shell.show('none'), shell.showGameOver(summary('victory', 'elimination')))],
  ['defeat', () => (shell.show('none'), shell.showGameOver(summary('defeat', 'elimination', 'marsh', 'crown')))],
  ['none', () => (shell.hidePause(), shell.hideGameOver(), shell.show('none'))],
  ['toast', () => shell.toast('Needs 400 feed and 350 iron. You have 380 feed.', 'error')],
];
for (const [label, fn] of actions) {
  const b = document.createElement('button');
  b.textContent = label;
  b.dataset.dev = label;
  b.addEventListener('click', fn);
  bar.appendChild(b);
}
const q = new URLSearchParams(location.search).get('screen');
const start = actions.find(([l]) => l === q);
if (start) start[1]();
else shell.show('title');
