// Dev harness: a real Game with a fake camera and the HUD mounted over a dark backdrop.
import index from '../../../data/assetIndex.json';
import { spriteFile } from '../../../data/sprites';
import type { Realm } from '../../../data/defs';
import { Game, type CameraApi } from '../../../game';
import { toMT } from '../../../sim/core';
import type { SimEvent } from '../../../sim/events';
import { spawn } from '../../../sim/world';
import '../../styles/index.css';
import { settings } from '../../kit/settings';
import { createHotkeys, mountHud } from '../index';
import './dev.css';

type Idx = { units: Record<string, Record<string, string>>; tiers: Record<string, Record<string, string>>; portraits: Record<string, Record<string, string>> };
const idx = index as unknown as Idx;
const q = new URLSearchParams(location.search);
const realm = (q.get('realm') as Realm | null) ?? 'crown';
const enemy = (q.get('enemy') as Realm | null) ?? 'horde';

const game = new Game({ config: { playerRealm: realm, enemyRealm: enemy, seed: Number(q.get('seed') ?? 2024), startingResources: q.get('rich') ? 'rich' : 'standard' } });
document.documentElement.dataset.realm = realm;

// ---- fake camera ----
const cam = { x: 20, y: 20 };
const camera: CameraApi = {
  centerOnTile(x, y) {
    cam.x = x;
    cam.y = y;
  },
  viewRectTiles: () => ({ x0: cam.x - 14, y0: cam.y - 8, x1: cam.x + 14, y1: cam.y + 8 }),
  zoom: 1,
};
game.camera = camera;
const base0 = game.carriers()[0];
if (base0) camera.centerOnTile(base0.x / 1000, base0.y / 1000);

const services = {
  audio: { ui: (n: string) => ((window as unknown as { __sfx: string[] }).__sfx ??= []).push(n) },
  spriteFor: (u: string, r: Realm) => (spriteFile(u, r) ? `/sprites/${spriteFile(u, r)}` : null),
  portraitFor: (u: string, r: Realm) => (idx.portraits[u]?.[r] ? `/portraits/${idx.portraits[u]?.[r]}` : null),
  tierSpriteFor: (r: Realm, t: number) => (idx.tiers[r]?.[String(t)] ? `/sprites/${idx.tiers[r]?.[String(t)]}` : null),
  onMenu: () => game.toast?.('Menu would open here.', 'info'),
  showCursorMode: (m: string) => {
    document.body.style.cursor = m === 'none' ? '' : 'crosshair';
  },
};

const rootEl = document.getElementById('hud-root') as HTMLElement;
const hud = mountHud(rootEl, game, services);
const hotkeys = createHotkeys(game, { centerOnTile: (x, y) => camera.centerOnTile(x, y) });
window.addEventListener('keydown', (ev) => {
  if (hotkeys.onKeyDown(ev)) ev.preventDefault();
});
window.addEventListener('keyup', (ev) => hotkeys.onKeyUp(ev));

// ---- backdrop: a flat rendering of the map so the minimap's frustum has something to sit on ----
const bg = document.getElementById('backdrop') as HTMLCanvasElement;
function drawBackdrop(): void {
  bg.width = innerWidth;
  bg.height = innerHeight;
  const g = bg.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createLinearGradient(0, 0, 0, bg.height);
  grad.addColorStop(0, '#2b3320');
  grad.addColorStop(1, '#161a10');
  g.fillStyle = grad;
  g.fillRect(0, 0, bg.width, bg.height);
  g.fillStyle = '#ffffff08';
  for (let x = 0; x < bg.width; x += 64) g.fillRect(x, 0, 1, bg.height);
  for (let y = 0; y < bg.height; y += 64) g.fillRect(0, y, bg.width, 1);
}
drawBackdrop();
addEventListener('resize', drawBackdrop);

// ---- debug buttons ----
const me = game.localPlayer;
const player = () => game.world.players[me] as (typeof game.world.players)[number];
const publish = (events: SimEvent[]) => (game as unknown as { publish(e: readonly SimEvent[]): void }).publish(events);
const baseEnt = () => game.carriers()[0];
const bar = document.getElementById('dev-bar') as HTMLElement;
const add = (label: string, fn: () => void) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', fn);
  bar.append(b);
};
add('plant my base', () => {
  const b = baseEnt();
  if (b) game.issue({ type: 'plant', player: me, id: b.id });
});
add('select base', () => {
  const b = baseEnt();
  if (b) {
    game.selected.clear();
    game.selected.add(b.id);
  }
});
add('select all', () => {
  game.selected.clear();
  for (const e of game.world.entities.values()) if (e.owner === me) game.selected.add(e.id);
});
add('select first unit', () => {
  game.selected.clear();
  for (const e of game.world.entities.values()) if (e.owner === me && e.defId !== 'siege_corps') {
    game.selected.add(e.id);
    break;
  }
});
add('+1000 resources', () => {
  player().feed += 1000;
  player().iron += 1000;
});
add('drain resources', () => {
  player().feed = 10;
  player().iron = 5;
});
add('base tier +1', () => {
  const b = baseEnt();
  if (b) b.tier = Math.min(4, b.tier + 1);
});
add('spawn 12 units', () => {
  const b = baseEnt();
  if (!b) return;
  const ids = ['flanker', 'royal_guard', 'tyrant_rider', 'shade_agent', 'powderback', 'skyback'];
  for (let i = 0; i < 12; i++) spawn(game.world, me, ids[i % ids.length] as string, Math.floor(b.x / 1000) + 4 + (i % 4), Math.floor(b.y / 1000) + 2 + Math.floor(i / 4));
});
add('spawn enemy near', () => {
  const b = baseEnt();
  if (b) spawn(game.world, 1, 'flanker', Math.floor(b.x / 1000) + 7, Math.floor(b.y / 1000));
});
add('damage selected', () => {
  for (const e of game.selectedEntities()) e.hp = Math.max(1, e.hp - e.maxHp * 0.35);
});
add('capture progress', () => {
  const b = baseEnt();
  if (b) b.captureProgress = 90;
});
add('alert: base attacked', () => {
  const b = baseEnt();
  if (b) publish([{ type: 'alert', owner: me, kind: 'base-attacked', x: b.x / 1000 + 2, y: b.y / 1000 + 1 }]);
});
add('alert: spotted', () => publish([{ type: 'alert', owner: me, kind: 'enemy-spotted', x: toMT(0) / 1000 + 30, y: 14 }]));
add('alert: low pop', () => publish([{ type: 'alert', owner: me, kind: 'low-pop', x: 12, y: 12 }]));
add('objectives + hint', () => {
  game.objectives = [
    { id: 'a', text: 'Plant your base', done: true, hidden: false, optional: false, progress: '' },
    { id: 'b', text: 'Train three Flankers', done: false, hidden: false, optional: false, progress: '' },
    { id: 'c', text: 'Find the iron node', done: false, hidden: false, optional: true, progress: '1/3' },
  ];
  game.hint = 'Select the Siege Corps and press P to plant it on open grass.';
});
add('toggle fps', () => settings.set({ showFps: !settings.get().showFps }));
add('toggle fog', () => {
  game.world.fog = !game.world.fog;
});
add('hide dev bar (`)', () => bar.classList.add('is-hidden'));
addEventListener('keydown', (ev) => {
  if (ev.key === '`') bar.classList.toggle('is-hidden');
});

(window as unknown as { __dev: unknown }).__dev = { game, hud, camera, cam };

let last = performance.now();
function frame(t: number): void {
  game.update(t - last);
  last = t;
  hud.update(t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
