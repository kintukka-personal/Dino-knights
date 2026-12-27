// Keyboard scheme. The integrator calls onKeyDown from its global handler; a true return means "consumed".
import type { Game } from '../../game';
import { SPEEDS } from '../../game';
import { toTiles } from '../../sim/core';
import type { Entity } from '../../sim/types';
import type { PowerSlot } from '../../data/champions';
import { championOf, sidePowers } from '../../sim/champion';
import { rosterOf } from '../../sim/entities';
import { castPower, doAction, selectArmy, showChip, toggleAuto, toggleMap, toggleMarch } from './actions';
import { activeSubgroup, buildSubgroups, cycleSubgroup, GRID_KEYS, hudState, isBase, isCarrierDef, HUD_SPEEDS } from './logic';

export interface HotkeyRow {
  keys: string;
  action: string;
  note?: string;
}

/** Every hotkey the game answers to. Tests check it. The Help screen has its own shorter wording. */
export const HOTKEY_TABLE: readonly HotkeyRow[] = [
  { keys: '0', action: 'Select your whole army' },
  { keys: 'C', action: 'Select your champion', note: 'Press twice to center the camera.' },
  { keys: 'Q W E', action: 'Champion powers', note: 'While no base is selected.' },
  { keys: 'Shift + Q W E', action: 'Cast that power automatically', note: 'Press again to turn it off. You can also right-click the power.' },
  { keys: 'G', action: 'March together', note: 'While no base is selected. Units you send as a group move at the speed of the slowest one.' },
  { keys: 'A', action: 'Attack-move', note: 'Units selected. Click the map. Esc cancels.' },
  { keys: 'S', action: 'Stop', note: 'Units selected. Clears queued orders too.' },
  { keys: 'D', action: 'Hold position', note: 'Units selected. They attack enemies in reach but never chase them.' },
  { keys: 'Shift + order', action: 'Queue an order', note: 'Hold Shift while you right-click, or press P or D. Units finish one order, then start the next.' },
  { keys: 'P', action: 'Occupy land', note: 'Siege Corps selected.' },
  { keys: 'K', action: 'Pack up', note: 'Base selected.' },
  { keys: 'U', action: 'Upgrade base', note: 'Base selected.' },
  { keys: 'Y', action: 'Set rally point', note: 'Base selected. Click the map.' },
  { keys: 'Q W E R T / A S D F G', action: 'Train', note: 'Base selected. Hold Shift to queue up to five.' },
  { keys: 'Tab', action: 'Switch between the unit types you\'ve selected', note: 'Shift+Tab goes back.' },
  { keys: 'Esc', action: 'Cancel a command, then deselect' },
  { keys: 'H', action: 'Jump to your next base' },
  { keys: 'M', action: 'Show or hide the map' },
  { keys: 'Space', action: 'Jump to the last alert' },
  { keys: 'Ctrl+1..9', action: 'Set a control group' },
  { keys: '1..9', action: 'Select a control group', note: 'Press twice to center the camera on it.' },
  { keys: 'B', action: 'Pause and resume', note: 'You can still give orders while paused.' },
  { keys: '+ / -', action: 'Game speed up / down' },
  { keys: 'Arrow keys', action: 'Pan the camera', note: 'You can also use the screen edge, middle-drag or the minimap.' },
];

export interface HotkeyCtx {
  centerOnTile(x: number, y: number): void;
  services?: unknown;
  /** clock override for tests */
  now?: () => number;
}

export interface Hotkeys {
  onKeyDown(ev: KeyboardEvent): boolean;
  onKeyUp(ev: KeyboardEvent): void;
}

const DOUBLE_TAP_MS = 450;

function typing(ev: KeyboardEvent): boolean {
  const t = ev.target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!t || !t.tagName) return false;
  const tag = t.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

function digitOf(ev: KeyboardEvent): number | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(ev.code ?? '');
  if (m) return Number(m[1]);
  return /^[0-9]$/.test(ev.key) ? Number(ev.key) : null;
}

/** Select the player's next base and move the camera to it. */
export function jumpToNextBase(game: Game, centerOnTile: (x: number, y: number) => void): boolean {
  const bases = game.carriers().sort((a, b) => a.id - b.id);
  if (bases.length === 0) return false;
  const st = hudState(game);
  st.baseCycle = (st.baseCycle + 1) % bases.length;
  const b = bases[st.baseCycle] as Entity;
  game.selected.clear();
  game.selected.add(b.id);
  centerOnTile(toTiles(b.x), toTiles(b.y));
  return true;
}

/** Select the champion; a second press centres the camera on it. */
export function jumpToChampion(game: Game, centerOnTile: (x: number, y: number) => void, at: number): boolean {
  const c = game.world.players[game.localPlayer]?.champion;
  if (!c) return false;
  const e = championOf(game.world, game.localPlayer);
  if (!e) {
    game.toast?.(`Your champion returns in ${Math.ceil(c.respawn / 20)} seconds.`, 'info');
    return true;
  }
  const st = hudState(game);
  if (at - st.lastHeroTap <= DOUBLE_TAP_MS) centerOnTile(toTiles(e.x), toTiles(e.y));
  st.lastHeroTap = at;
  game.selected.clear();
  game.selected.add(e.id);
  return true;
}

export function createHotkeys(game: Game, ctx: HotkeyCtx): Hotkeys {
  const now = ctx.now ?? (() => performance.now());

  const result = (r: { enabled: boolean; reason?: string }): true => {
    if (!r.enabled && r.reason) game.toast?.(r.reason, 'error');
    return true;
  };

  const centre = (es: readonly Entity[]): void => {
    if (es.length === 0) return;
    let x = 0;
    let y = 0;
    for (const e of es) {
      x += e.x;
      y += e.y;
    }
    ctx.centerOnTile(toTiles(x / es.length), toTiles(y / es.length));
  };

  const groupKey = (n: number, ev: KeyboardEvent): true => {
    if (ev.ctrlKey || ev.metaKey) {
      game.setGroup(n);
      showChip(game, `Group ${n} set.`, 1500);
      return true;
    }
    const st = hudState(game);
    const t = now();
    const members = game.recallGroup(n);
    if (members.length === 0) {
      st.lastGroupTap = { n, at: -1e9 };
      return true;
    }
    if (st.lastGroupTap.n === n && t - st.lastGroupTap.at <= DOUBLE_TAP_MS) centre(members);
    st.lastGroupTap = { n, at: t };
    return true;
  };

  const nextBase = (): boolean => jumpToNextBase(game, (x, y) => ctx.centerOnTile(x, y));

  const speed = (dir: 1 | -1): true => {
    const list = HUD_SPEEDS.length > 0 ? HUD_SPEEDS : SPEEDS;
    let i = list.findIndex((s) => s >= game.speed);
    if (i < 0) i = list.length - 1;
    const next = list[Math.min(list.length - 1, Math.max(0, i + dir))] as number;
    game.speed = next;
    return true;
  };

  function onKeyDown(ev: KeyboardEvent): boolean {
    if (typing(ev)) return false;
    const mod = ev.ctrlKey || ev.metaKey;
    const digit = digitOf(ev);
    if (digit !== null && digit >= 1 && !ev.altKey && !(ev.shiftKey && !mod)) return groupKey(digit, ev);
    if (digit === 0 && !mod && !ev.altKey) {
      if (selectArmy(game) === 0) game.toast?.('You have no units yet. Train some at your base.', 'info');
      return true;
    }
    if (ev.altKey) return false;

    switch (ev.key) {
      case 'Tab':
        return cycleSubgroup(game, ev.shiftKey);
      case 'Escape':
        if (game.commandMode !== 'none') {
          game.setCommandMode('none');
          return true;
        }
        if (game.selected.size > 0) {
          game.selected.clear();
          return true;
        }
        return false;
      case ' ':
        if (!game.lastAlert) return false;
        ctx.centerOnTile(game.lastAlert.x, game.lastAlert.y);
        return true;
      case '+':
      case '=':
        return speed(1);
      case '-':
      case '_':
        return speed(-1);
      case 'Delete':
      case 'Backspace':
        return true;
      default:
        break;
    }
    if (mod) return false;

    const k = ev.key.length === 1 ? ev.key.toUpperCase() : '';
    if (!k) return false;
    if (k === 'H') return !ev.repeat && nextBase();
    if (k === 'B') {
      if (!ev.repeat && !game.isReplay) game.paused = !game.paused;
      return true;
    }
    if (k === 'M') {
      if (!ev.repeat) toggleMap();
      return true;
    }
    if (k === 'C') return !ev.repeat && jumpToChampion(game, (x, y) => ctx.centerOnTile(x, y), now());

    const subs = buildSubgroups(game.selectedEntities());
    const sub = activeSubgroup(game, subs);

    // Train grid wins only when a planted base is the active subgroup.
    if (sub && sub.kind === 'base') {
      const slot = GRID_KEYS.indexOf(k as (typeof GRID_KEYS)[number]);
      const defId = slot >= 0 ? rosterOf(game.world, game.localPlayer)[slot] : undefined;
      if (defId) return result(doAction(game, 'train', sub, { defId, shift: ev.shiftKey }));
    }
    const slot = ['Q', 'W', 'E'].indexOf(k);
    const power = sidePowers(game.world, game.localPlayer)[slot as PowerSlot];
    if (power && game.world.players[game.localPlayer]?.champion) {
      if (ev.repeat) return true;
      if (!ev.shiftKey) return result(castPower(game, power.id));
      toggleAuto(game, [slot as PowerSlot]);
      return true;
    }
    if (k === 'G') {
      if (!ev.repeat) toggleMarch(game);
      return true;
    }
    if (ev.repeat) return ['A', 'S', 'D', 'P', 'K', 'U', 'Y'].includes(k);
    switch (k) {
      case 'A':
        if (!sub || sub.kind !== 'unit') return false;
        return result(doAction(game, 'attackMove', sub));
      case 'S':
        if (!sub || sub.kind === 'base') return false;
        return result(doAction(game, 'stop', sub));
      case 'D':
        if (!sub || sub.kind !== 'unit') return false;
        return result(doAction(game, 'hold', sub, { shift: ev.shiftKey }));
      case 'P':
        return hasCarrier(game, false) ? result(doAction(game, 'plant', sub, { shift: ev.shiftKey })) : false;
      case 'K':
        return hasCarrier(game, true) ? result(doAction(game, 'unplant', sub)) : false;
      case 'U':
        return hasCarrier(game, true) ? result(doAction(game, 'upgrade', sub)) : false;
      case 'Y':
        return hasCarrier(game, true) ? result(doAction(game, 'rally', sub)) : false;
      default:
        return false;
    }
  }

  return { onKeyDown, onKeyUp: () => undefined };
}

function hasCarrier(game: Game, planted: boolean): boolean {
  return game.selectedEntities().some((e) => isCarrierDef(e.defId) && isBase(e) === planted);
}
