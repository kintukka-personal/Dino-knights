import type { CommandMode } from '../../game';
import { isInfiltrator } from '../../data/defs';
import { groupPace, queued } from '../../orders';
import { CLIFF, GRASS, WATER, type GameMap } from '../../sim/map';
import { toTiles } from '../../sim/core';
import type { Entity } from '../../sim/types';
import { VIS_EXPLORED, VIS_UNSEEN, VIS_VISIBLE, isEntityVisibleTo } from '../../sim/vision';
import { h } from '../kit/h';
import { settings } from '../kit/settings';
import type { Component, HudCtx } from './component';
import { isBase, isCarrierDef } from './logic';
import { miniToTile, pointerToMini, tileToMini, tilesToMilli, viewToMini } from './minimap-math';

const SIZE = 256;
const REDRAW_MS = 50;
const FOG_MS = 200;
const PING_MS = 2400;

interface Ping {
  x: number;
  y: number;
  at: number;
  danger: boolean;
}

function css(el: Element, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || '#888';
}

function rgbOf(color: string): [number, number, number] {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return [0, 0, 0];
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

export function createMinimap({ game, services, sfx }: HudCtx): Component {
  const canvas = h('canvas', { class: 'hud-mm__cv', width: SIZE, height: SIZE, 'aria-label': 'Minimap. Click to move the camera, right-click to send selected units.', role: 'img' });
  const el = h('div', { class: 'hud-panel hud-panel--realm hud-mm' }, canvas);
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;

  interface Pal { grass: string; water: string; cliff: string; feed: string; iron: string; neutral: string; ink: string; danger: string; brass: string }
  let pal: Pal | null = null;
  let fogRgb: [number, number, number] = [0, 0, 0];
  const palette = () => {
    if (pal) return pal;
    pal = {
      grass: css(el, '--mm-grass'), water: css(el, '--mm-water'), cliff: css(el, '--mm-cliff'),
      feed: css(el, '--mm-feed'), iron: css(el, '--mm-iron'), neutral: css(el, '--mm-neutral'),
      ink: css(el, '--mm-ink'), danger: css(el, '--mm-danger'), brass: css(el, '--brass-hi'),
    };
    fogRgb = rgbOf(css(el, '--mm-fog'));
    return pal;
  };

  let map: GameMap | null = null;
  let terrain: HTMLCanvasElement | null = null;
  let fog: HTMLCanvasElement | null = null;
  let fogImg: ImageData | null = null;
  let lastFog = -1e9;
  let lastDraw = -1e9;
  const pings: Ping[] = [];

  function build(): void {
    map = game.world.map;
    const p = palette();
    terrain = document.createElement('canvas');
    terrain.width = map.width;
    terrain.height = map.height;
    const tg = terrain.getContext('2d') as CanvasRenderingContext2D;
    const img = tg.createImageData(map.width, map.height);
    const cols = { [GRASS]: rgbOf(p.grass), [WATER]: rgbOf(p.water), [CLIFF]: rgbOf(p.cliff) } as Record<number, [number, number, number]>;
    for (let i = 0; i < map.terrain.length; i++) {
      const c = cols[map.terrain[i] as number] ?? cols[GRASS] as [number, number, number];
      // slight per-tile variation so large fields do not look flat
      const v = ((i * 2654435761) >>> 28) - 8;
      img.data[i * 4] = Math.max(0, Math.min(255, c[0] + v));
      img.data[i * 4 + 1] = Math.max(0, Math.min(255, c[1] + v));
      img.data[i * 4 + 2] = Math.max(0, Math.min(255, c[2] + v));
      img.data[i * 4 + 3] = 255;
    }
    tg.putImageData(img, 0, 0);
    fog = document.createElement('canvas');
    fog.width = map.width;
    fog.height = map.height;
    fogImg = (fog.getContext('2d') as CanvasRenderingContext2D).createImageData(map.width, map.height);
    lastFog = -1e9;
  }

  function updateFog(now: number): void {
    if (!fog || !fogImg || !map) return;
    if (now - lastFog < FOG_MS) return;
    lastFog = now;
    const world = game.world;
    const vis = world.vis[game.localPlayer];
    const d = fogImg.data;
    for (let i = 0; i < map.terrain.length; i++) {
      const v = world.fog && vis ? (vis[i] as number) : VIS_VISIBLE;
      d[i * 4] = fogRgb[0];
      d[i * 4 + 1] = fogRgb[1];
      d[i * 4 + 2] = fogRgb[2];
      d[i * 4 + 3] = v === VIS_UNSEEN ? 238 : v === VIS_EXPLORED ? 120 : 0;
    }
    (fog.getContext('2d') as CanvasRenderingContext2D).putImageData(fogImg, 0, 0);
  }

  const toPx = (tx: number, ty: number) => tileToMini(map as GameMap, SIZE, tx, ty);

  function draw(now: number): void {
    if (!map || !terrain || !fog) return;
    const p = palette();
    const world = game.world;
    const me = game.localPlayer;
    const vis = world.vis[me];
    const scale = SIZE / map.width;
    g.imageSmoothingEnabled = false;
    g.drawImage(terrain, 0, 0, SIZE, SIZE);

    // resource nodes, only where the player has seen the ground
    for (const n of map.nodes) {
      if (n.amount <= 0) continue;
      if (world.fog && vis && (vis[Math.floor(n.y) * map.width + Math.floor(n.x)] as number) === VIS_UNSEEN) continue;
      const c = toPx(n.x + 0.5, n.y + 0.5);
      g.fillStyle = '#000000b0';
      g.fillRect(c.x - 2.8, c.y - 2.8, 5.6, 5.6);
      g.fillStyle = n.kind === 'feed' ? p.feed : p.iron;
      g.fillRect(c.x - 2, c.y - 2, 4, 4);
    }

    g.imageSmoothingEnabled = true;
    g.drawImage(fog, 0, 0, SIZE, SIZE);

    // entities: bases last so they sit on top of the dots
    const bases: Entity[] = [];
    for (const e of world.entities.values()) {
      const owner = world.players[e.owner];
      if (!owner) continue;
      if (e.owner !== me && !isEntityVisibleTo(world, e, me)) continue;
      if (isCarrierDef(e.defId)) {
        bases.push(e);
        continue;
      }
      const c = toPx(toTiles(e.x), toTiles(e.y));
      const own = e.owner === me;
      g.fillStyle = owner.isNeutral ? p.neutral : hex(owner.color);
      const r = Math.max(2, scale * 0.6);
      g.fillRect(c.x - r, c.y - r, r * 2, r * 2);
      g.strokeStyle = own ? p.ink : owner.isNeutral ? '#000000a0' : p.danger;
      g.lineWidth = 1;
      g.strokeRect(c.x - r - 0.5, c.y - r - 0.5, r * 2 + 1, r * 2 + 1);
      if (own && game.selected.has(e.id)) {
        g.strokeStyle = p.brass;
        g.strokeRect(c.x - r - 2, c.y - r - 2, r * 2 + 4, r * 2 + 4);
      }
    }
    for (const e of bases) {
      const owner = world.players[e.owner];
      if (!owner) continue;
      const c = toPx(toTiles(e.x), toTiles(e.y));
      const col = owner.isNeutral ? p.neutral : hex(owner.color);
      const own = e.owner === me;
      if (isBase(e)) {
        const s = 11;
        g.fillStyle = '#000';
        g.fillRect(c.x - s / 2 - 1.5, c.y - s / 2 - 1.5, s + 3, s + 3);
        g.fillStyle = col;
        g.fillRect(c.x - s / 2, c.y - s / 2, s, s);
        g.strokeStyle = own ? p.ink : p.danger;
        g.lineWidth = 1.5;
        g.strokeRect(c.x - s / 2 - 1.5, c.y - s / 2 - 1.5, s + 3, s + 3);
        g.fillStyle = p.ink;
        for (let i = 0; i < e.tier; i++) g.fillRect(c.x - 5 + i * 3, c.y + s / 2 + 3, 2, 2);
        if (own && e.rally && game.selected.has(e.id)) {
          const rp = toPx(toTiles(e.rally.x), toTiles(e.rally.y));
          g.strokeStyle = p.brass;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(c.x, c.y);
          g.lineTo(rp.x, rp.y);
          g.stroke();
          g.fillStyle = p.brass;
          g.fillRect(rp.x - 2, rp.y - 2, 4, 4);
        }
      } else {
        const s = 6;
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(c.x, c.y - s);
        g.lineTo(c.x + s, c.y);
        g.lineTo(c.x, c.y + s);
        g.lineTo(c.x - s, c.y);
        g.closePath();
        g.fill();
        g.strokeStyle = own ? p.ink : p.danger;
        g.lineWidth = 1.5;
        g.stroke();
      }
    }

    // camera frustum
    const v = game.camera?.viewRectTiles();
    if (v) {
      const r = viewToMini(map, SIZE, v);
      g.fillStyle = '#ffffff10';
      g.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      g.strokeStyle = '#000000b0';
      g.lineWidth = 3;
      g.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      g.strokeStyle = p.ink;
      g.lineWidth = 1.5;
      g.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    }

    // places the mission is about
    for (const m of game.markers) {
      const c = toPx(m.x, m.y);
      const col = m.tone === 'goal' ? p.brass : m.tone === 'enemy' ? p.danger : m.tone === 'mine' ? hex(world.players[me]?.color ?? 0xffffff) : p.ink;
      const r = Math.max(6, m.r * scale);
      g.lineWidth = 4;
      g.strokeStyle = '#000000b0';
      g.beginPath();
      g.arc(c.x, c.y, r, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 2;
      g.strokeStyle = col;
      g.stroke();
    }

    // alert pings
    // where the guide is pointing
    const gp = game.guide?.point;
    if (gp) {
      const c = toPx(gp.x, gp.y);
      g.strokeStyle = p.brass;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(c.x, c.y, 8 + 3 * Math.sin(now / 200), 0, Math.PI * 2);
      g.stroke();
    }
    for (let i = pings.length - 1; i >= 0; i--) {
      const pg = pings[i] as Ping;
      const age = now - pg.at;
      if (age > PING_MS) {
        pings.splice(i, 1);
        continue;
      }
      const c = toPx(pg.x, pg.y);
      g.strokeStyle = pg.danger ? p.danger : p.brass;
      for (let k = 0; k < 2; k++) {
        const t = (age / 900 + k * 0.5) % 1;
        g.globalAlpha = (1 - t) * (1 - age / PING_MS);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(c.x, c.y, 4 + t * 20, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
  }

  // ---- pointer ----
  let dragging = false;
  const at = (ev: PointerEvent) => {
    const m = map as GameMap;
    const px = pointerToMini(ev.clientX, ev.clientY, canvas.getBoundingClientRect(), SIZE);
    return miniToTile(m, SIZE, px.x, px.y);
  };
  const order = (t: { x: number; y: number }, shift = false): boolean => {
    const mode = game.commandMode;
    const sel = game.selectedEntities();
    const x = tilesToMilli(t.x);
    const y = tilesToMilli(t.y);
    if (mode === 'rally') {
      for (const b of sel.filter((e) => isBase(e))) game.issue({ type: 'rally', player: game.localPlayer, baseId: b.id, x, y });
      game.setCommandMode('none');
      return true;
    }
    const ids = sel.filter((e) => !isBase(e)).map((e) => e.id);
    if (ids.length === 0) return false;
    // Same rule as a click on the ground: fighters fight on the way, agents stay out of sight.
    const quiet = sel.filter((e) => !isBase(e) && (isInfiltrator(e.defId) || isCarrierDef(e.defId))).map((e) => e.id);
    const bold = ids.filter((id) => !quiet.includes(id));
    const how = { ...groupPace(game, sel.filter((e) => ids.includes(e.id))), ...queued(game, shift) };
    if (bold.length > 0) game.issue({ type: 'attackMove', player: game.localPlayer, ids: bold, x, y, ...how });
    if (quiet.length > 0) game.issue({ type: 'move', player: game.localPlayer, ids: quiet, x, y, ...how });
    if (mode === 'attackMove' && !shift) game.setCommandMode('none');
    return true;
  };
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  canvas.addEventListener('pointerdown', (ev) => {
    if (!map) return;
    ev.preventDefault();
    ev.stopPropagation();
    const t = at(ev);
    if (ev.button === 2) {
      if (order(t, ev.shiftKey)) sfx('confirm');
      else sfx('error');
      return;
    }
    if (ev.button !== 0) return;
    if (game.commandMode === 'attackMove' || game.commandMode === 'rally') {
      if (order(t, ev.shiftKey)) sfx('confirm');
      return;
    }
    dragging = true;
    canvas.setPointerCapture(ev.pointerId);
    game.camera?.centerOnTile(t.x, t.y);
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (dragging && map) {
      const t = at(ev);
      game.camera?.centerOnTile(t.x, t.y);
    }
  });
  const end = (ev: PointerEvent) => {
    dragging = false;
    if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const off = game.onAlert((a) => {
    pings.push({ x: a.x, y: a.y, at: performance.now(), danger: a.kind === 'base-attacked' || a.kind === 'under-capture' || a.kind === 'base-captured' });
    if (pings.length > 12) pings.shift();
  });

  let lastMode: CommandMode | null = null;
  return {
    el,
    update(now) {
      el.hidden = !settings.get().showMap;
      if (game.world.map !== map) build();
      const mode = game.commandMode;
      if (mode !== lastMode) {
        lastMode = mode;
        canvas.classList.toggle('is-order', mode === 'attackMove' || mode === 'rally');
        services.showCursorMode?.(mode);
      }
      if (el.hidden) return;
      if (now - lastDraw < REDRAW_MS) return;
      lastDraw = now;
      updateFog(now);
      draw(performance.now());
    },
    dispose: off,
  };
}
