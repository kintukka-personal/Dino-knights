import { groupPace, isRetreat, queued } from './orders';
import { UNITS, isInfiltrator } from './data/defs';
import type { Game } from './game';
import { GameRenderer } from './render/renderer';
import { MT, toMT, toTiles } from './sim/core';
import type { Entity } from './sim/types';
import { isEntityVisibleTo } from './sim/vision';
import { TouchGestures } from './touch';

/** Centre of an entity's sprite in tile coordinates (sprites stand on their feet position). */
function spriteCentre(e: Entity): { x: number; y: number } {
  const def = UNITS[e.defId];
  return { x: toTiles(e.x), y: toTiles(e.y) - (def ? def.drawTiles * 0.3 : 0) };
}

/** The topmost entity under a world point. Enemies are only pickable while visible. */
export function pickEntity(game: Game, tx: number, ty: number, filter: 'own' | 'any', minRadius = 0): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const e of game.world.entities.values()) {
    if (filter === 'own' && e.owner !== game.localPlayer) continue;
    if (!isEntityVisibleTo(game.world, e, game.localPlayer)) continue;
    const def = UNITS[e.defId];
    if (!def) continue;
    const c = spriteCentre(e);
    const d = Math.hypot(c.x - tx, c.y - ty);
    if (d <= Math.max(minRadius, GameRenderer.hitRadiusTiles(def.drawTiles)) && d < bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

export interface HotkeyHandler {
  onKeyDown(ev: KeyboardEvent): boolean;
  onKeyUp?(ev: KeyboardEvent): void;
}

export interface InputOptions {
  hotkeys?: HotkeyHandler;
  /** pixels from the screen edge that scroll the camera; 0 disables */
  edgeScroll?: () => boolean;
  onCursor?: (cursor: string) => void;
  /** return true to swallow the event (a menu is open) */
  blocked?: () => boolean;
}

export interface InputHandle {
  /** Call once per frame for keyboard and edge panning. */
  update(dtMs: number): void;
  dispose(): void;
}

const DOUBLE_CLICK_MS = 350;

/** Tells a double click from someone clicking over and over to steer: only two clicks on one spot count, and a third takes it back. */
export function doubleClicks(): (now: number, x: number, y: number) => boolean {
  let last = { t: -Infinity, x: 0, y: 0 };
  let run = 0;
  return (now, x, y) => {
    run = now - last.t < DOUBLE_CLICK_MS ? run + 1 : 1;
    const near = Math.hypot(x - last.x, y - last.y) < 1.5 * MT;
    last = { t: now, x, y };
    return run === 2 && near;
  };
}
const PAN_SPEED = 1000; // px per second at zoom 1
const EDGE = 14;
/** A fingertip covers about this many px around the point it reports. */
const FINGER_PX = 24;

export function attachInput(game: Game, view: GameRenderer, opts: InputOptions = {}): InputHandle {
  const canvas = view.app.canvas;
  const keys = new Set<string>();
  let drag: { x0: number; y0: number; x1: number; y1: number } | null = null;
  let panning: { x: number; y: number } | null = null;
  let mouse = { x: -1, y: -1, inside: false };
  let lastClick = { t: 0, id: 0 };

  const playerOrder = (): Entity[] => game.selectedEntities();

  const twice = doubleClicks();
  /**
   * Send units to a point. They fight whatever they meet, because that is what people expect of an army; a double
   * click, or a click that leads away from a fight, makes them run instead. A queued order does neither:
   * nobody knows yet what the unit will meet when its turn comes.
   */
  const walk = (units: Entity[], x: number, y: number, queue: { queue?: true }): void => {
    if (units.length === 0) return;
    const again = twice(performance.now(), x, y) && !queue.queue;
    const run = again || (!queue.queue && isRetreat(game, units, x, y));
    const player = game.localPlayer;
    // Agents break cloak when they fight, so they never pick one on the way.
    const quiet = run ? units : units.filter((e) => isInfiltrator(e.defId) || UNITS[e.defId]?.isCarrier);
    const bold = units.filter((e) => !quiet.includes(e));
    // Asking twice means hurry, so the fast ones stop waiting for the slow.
    const pace = { ...(again ? {} : groupPace(game, units)), ...queue };
    if (bold.length > 0) game.issue({ type: 'attackMove', player, ids: bold.map((e) => e.id), x, y, ...pace });
    if (quiet.length > 0) game.issue({ type: 'move', player, ids: quiet.map((e) => e.id), x, y, ...pace });
  };

  /** Where an order goes. A click in the forest around the map means the closest ground on it. */
  const spot = (t: { x: number; y: number }): { x: number; y: number } => {
    const { width, height } = game.world.map;
    return { x: toMT(Math.min(width - 0.5, Math.max(0.5, t.x))), y: toMT(Math.min(height - 0.5, Math.max(0.5, t.y))) };
  };

  /** Right-click context order. */
  const contextOrder = (sx: number, sy: number, shift: boolean, sel = playerOrder(), minRadius = 0): void => {
    if (sel.length === 0) return;
    const queue = queued(game, shift);
    const t = view.screenToTile(sx, sy);
    const hit = pickEntity(game, t.x, t.y, 'any', minRadius);
    const ids = sel.map((e) => e.id);
    const p = game.localPlayer;
    const planted = sel.filter((e) => UNITS[e.defId]?.isCarrier && e.state === 'planted');
    const movers = sel.filter((e) => !(UNITS[e.defId]?.isCarrier && e.state !== 'idle' && e.state !== 'moving'));
    if (hit && hit.owner !== p) {
      const shades = sel.filter((e) => isInfiltrator(e.defId)).map((e) => e.id);
      if (UNITS[hit.defId]?.isCarrier && hit.state === 'planted' && shades.length > 0 && !game.world.players[hit.owner]?.isNeutral) {
        game.issue({ type: 'capture', player: p, ids: shades, target: hit.id, ...queue });
        const rest = ids.filter((id) => !shades.includes(id));
        if (rest.length > 0) game.issue({ type: 'attack', player: p, ids: rest, target: hit.id, ...groupPace(game, movers.filter((e) => rest.includes(e.id))), ...queue });
      } else {
        game.issue({ type: 'attack', player: p, ids, target: hit.id, ...groupPace(game, movers), ...queue });
      }
      return;
    }
    if (planted.length > 0 && planted.length === sel.length) {
      for (const b of planted) game.issue({ type: 'rally', player: p, baseId: b.id, ...spot(t) });
      return;
    }
    for (const b of planted) game.issue({ type: 'rally', player: p, baseId: b.id, ...spot(t) });
    walk(movers.filter((e) => !planted.includes(e)), spot(t).x, spot(t).y, queue);
  };

  const modeClick = (sx: number, sy: number, additive: boolean, minRadius = 0): boolean => {
    const mode = game.commandMode;
    if (mode === 'none') return false;
    const t = view.screenToTile(sx, sy);
    const sel = playerOrder();
    const p = game.localPlayer;
    if (mode === 'attackMove') {
      const hit = pickEntity(game, t.x, t.y, 'any', minRadius);
      const ids = sel.map((e) => e.id);
      const pace = { ...groupPace(game, sel.filter((e) => e.state === 'idle' || e.state === 'moving')), ...queued(game, additive) };
      if (hit && hit.owner !== p) game.issue({ type: 'attack', player: p, ids, target: hit.id, ...pace });
      else game.issue({ type: 'attackMove', player: p, ids, ...spot(t), ...pace });
    } else if (mode === 'rally') {
      for (const b of sel.filter((e) => UNITS[e.defId]?.isCarrier)) game.issue({ type: 'rally', player: p, baseId: b.id, ...spot(t) });
    }
    if (!additive) game.setCommandMode('none');
    return true;
  };

  /** Select one unit, or on a double click or double tap every unit of its type in view. */
  const selectUnit = (hit: Entity, additive: boolean): void => {
    const now = performance.now();
    if (now - lastClick.t < DOUBLE_CLICK_MS && lastClick.id === hit.id) {
      const rect = view.visibleTileRect();
      for (const e of game.world.entities.values()) {
        if (e.owner !== game.localPlayer || e.defId !== hit.defId) continue;
        const c = spriteCentre(e);
        if (c.x >= rect.x0 && c.x <= rect.x1 && c.y >= rect.y0 && c.y <= rect.y1) game.selected.add(e.id);
      }
    } else if (additive && game.selected.has(hit.id)) game.selected.delete(hit.id);
    else game.selected.add(hit.id);
    lastClick = { t: now, id: hit.id };
  };

  const selectBox = (d: { x0: number; y0: number; x1: number; y1: number }): void => {
    const a = view.screenToTile(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1));
    const b = view.screenToTile(Math.max(d.x0, d.x1), Math.max(d.y0, d.y1));
    for (const e of game.world.entities.values()) {
      if (e.owner !== game.localPlayer) continue;
      const c = spriteCentre(e);
      if (c.x >= a.x && c.x <= b.x && c.y >= a.y && c.y <= b.y) game.selected.add(e.id);
    }
  };

  // ---- touch: tap selects or orders, drag pans, pinch zooms, hold adds a unit or starts a box ----
  const gestures = new TouchGestures({
    tap: (x, y) => {
      if (modeClick(x, y, false, FINGER_PX / 64 / view.zoom)) return;
      const t = view.screenToTile(x, y);
      const slop = FINGER_PX / 64 / view.zoom;
      const hit = pickEntity(game, t.x, t.y, 'any', slop);
      if (hit && hit.owner === game.localPlayer) {
        game.selected.clear();
        selectUnit(hit, false);
        return;
      }
      // Planted bases sit out: a stray tap must not move their rally point. The Rally button does that.
      const movers = playerOrder().filter((e) => !(UNITS[e.defId]?.isCarrier && e.state !== 'idle' && e.state !== 'moving'));
      if (movers.length > 0) contextOrder(x, y, false, movers, slop);
      else game.selected.clear();
    },
    pan: (dx, dy) => view.pan(-dx, -dy, game),
    pinch: (px, py, x, y, factor) => view.pinch(px, py, x, y, factor),
    holdStart: () => {
      try {
        navigator.vibrate?.(15);
      } catch {
        /* a buzz is a nicety */
      }
    },
    hold: (x, y) => {
      const t = view.screenToTile(x, y);
      const hit = pickEntity(game, t.x, t.y, 'own', FINGER_PX / 64 / view.zoom);
      if (hit) selectUnit(hit, true);
    },
    box: (b, done) => {
      view.drawSelectionBox(done ? null : b);
      if (!done || !b) return;
      game.boxSelect = false;
      game.selected.clear();
      selectBox(b);
    },
    boxArmed: () => game.boxSelect,
  });

  const onCancel = (ev: PointerEvent): void => {
    gestures.cancel(ev.pointerId);
    if (ev.pointerType === 'mouse') {
      drag = null;
      panning = null;
      view.drawSelectionBox(null);
    }
  };

  const onDown = (ev: PointerEvent): void => {
    if (opts.blocked?.()) return;
    if (ev.pointerType === 'touch') {
      mouse.inside = false;
      gestures.down(ev.pointerId, ev.clientX, ev.clientY, performance.now());
      return;
    }
    if (ev.button === 0) {
      if (modeClick(ev.clientX, ev.clientY, ev.shiftKey)) return;
      drag = { x0: ev.clientX, y0: ev.clientY, x1: ev.clientX, y1: ev.clientY };
    } else if (ev.button === 1) {
      panning = { x: ev.clientX, y: ev.clientY };
      ev.preventDefault();
    } else if (ev.button === 2) {
      if (game.commandMode !== 'none') {
        game.setCommandMode('none');
        return;
      }
      contextOrder(ev.clientX, ev.clientY, ev.shiftKey);
    }
  };

  const onMove = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') {
      if (!opts.blocked?.()) gestures.move(ev.pointerId, ev.clientX, ev.clientY);
      return;
    }
    mouse = { x: ev.clientX, y: ev.clientY, inside: true };
    if (drag) {
      drag.x1 = ev.clientX;
      drag.y1 = ev.clientY;
      view.drawSelectionBox(Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 6 ? drag : null);
    }
    if (panning) {
      view.pan(-(ev.clientX - panning.x), -(ev.clientY - panning.y), game);
      panning = { x: ev.clientX, y: ev.clientY };
    }
    // cursor feedback
    if (!drag && !panning && opts.onCursor) {
      if (game.commandMode !== 'none') opts.onCursor('crosshair');
      else {
        const t = view.screenToTile(ev.clientX, ev.clientY);
        const hit = pickEntity(game, t.x, t.y, 'any');
        game.hover = ev.target === canvas ? (hit?.id ?? 0) : 0;
        opts.onCursor(hit && hit.owner !== game.localPlayer && game.selected.size > 0 ? 'crosshair' : hit ? 'pointer' : 'default');
      }
    }
  };

  const onUp = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch') {
      if (opts.blocked?.()) gestures.cancel(ev.pointerId);
      else gestures.up(ev.pointerId);
      return;
    }
    if (ev.button === 1) panning = null;
    if (ev.button !== 0 || !drag) return;
    const d = drag;
    drag = null;
    view.drawSelectionBox(null);
    const additive = ev.shiftKey;
    if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) <= 6) {
      const t = view.screenToTile(d.x1, d.y1);
      const hit = pickEntity(game, t.x, t.y, 'own');
      if (!additive) game.selected.clear();
      if (hit) selectUnit(hit, additive);
      return;
    }
    if (!additive) game.selected.clear();
    selectBox(d);
  };

  const onWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    if (opts.blocked?.()) return;
    view.zoomAt(ev.clientX, ev.clientY, ev.deltaY < 0 ? 1.12 : 1 / 1.12, game);
  };
  const onContext = (ev: Event): void => ev.preventDefault();
  const onLeave = (): void => {
    mouse.inside = false;
    game.hover = 0;
  };

  const isTyping = (ev: KeyboardEvent): boolean => {
    const t = ev.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  };
  const onKeyDown = (ev: KeyboardEvent): void => {
    // The shell's document-level handler runs first and calls preventDefault() when it consumed the key
    // (closing a menu). Acting on it again would undo that, e.g. resume then immediately re-pause.
    if (ev.defaultPrevented || isTyping(ev) || opts.blocked?.()) return;
    if (opts.hotkeys?.onKeyDown(ev)) {
      ev.preventDefault();
      return;
    }
    keys.add(ev.key.toLowerCase());
  };
  const onKeyUp = (ev: KeyboardEvent): void => {
    keys.delete(ev.key.toLowerCase());
    opts.hotkeys?.onKeyUp?.(ev);
  };

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContext);
  canvas.addEventListener('pointerleave', onLeave);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const update = (dtMs: number): void => {
    if (opts.blocked?.()) {
      gestures.reset();
      return;
    }
    gestures.update(performance.now());
    const speed = (PAN_SPEED * dtMs) / 1000;
    let dx = 0;
    let dy = 0;
    // WASD is reserved for commands; panning is arrows, edge scroll, middle-drag and the minimap.
    if (keys.has('arrowleft')) dx -= speed;
    if (keys.has('arrowright')) dx += speed;
    if (keys.has('arrowup')) dy -= speed;
    if (keys.has('arrowdown')) dy += speed;
    if (mouse.inside && !drag && !panning && (opts.edgeScroll?.() ?? false)) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (mouse.x <= EDGE) dx -= speed;
      else if (mouse.x >= w - EDGE) dx += speed;
      if (mouse.y <= EDGE) dy -= speed;
      else if (mouse.y >= h - EDGE) dy += speed;
    }
    if (dx !== 0 || dy !== 0) view.pan(dx, dy, game);
  };

  const dispose = (): void => {
    canvas.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContext);
    canvas.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };
  return { update, dispose };
}

export { MT };
