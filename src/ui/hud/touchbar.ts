// Quick selection buttons. Base and Army are always there; Box and Clear stand in for the mouse on touch screens.
import { attachTooltip } from '../kit/tooltip';
import { h } from '../kit/h';
import { settings } from '../kit/settings';
import type { IconName } from '../kit/icons';
import { selectArmy, showChip, toggleMap, toggleMarch, toggleQueue } from './actions';
import type { Component, HudCtx } from './component';
import { kbd, setAttr, toggle } from './dom';
import { iconSpan, type HudIconName } from './icons';
import { jumpToNextBase } from './hotkeys';

export function createTouchbar({ game, sfx }: HudCtx): Component {
  const mk = (icon: IconName | HudIconName, label: string, aria: string, run: () => void, key = '', body = ''): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: 'hud-tbtn', 'aria-label': aria }, iconSpan(icon), h('span', null, label), key ? kbd(key) : null);
    if (key) {
      b.dataset.coach = label.toLowerCase();
      attachTooltip(b, { title: aria, body: body || undefined, hotkey: key });
    } else b.classList.add('is-touch');
    b.addEventListener('click', () => {
      sfx('click');
      run();
    });
    return b;
  };
  const base = mk('house', 'Base', 'Go to your next base', () => jumpToNextBase(game, (x, y) => game.camera?.centerOnTile(x, y)), 'H');
  const army = mk('people', 'Army', 'Select all your units', () => {
    if (selectArmy(game) === 0) game.toast?.('You have no units yet. Train some at your base.', 'info');
  }, '0');
  const march = mk('together', 'March', 'March together', () => toggleMarch(game), 'G', 'Units you send as a group move at the speed of the slowest one. In a fight, everyone moves at full speed.');
  const map = mk('map', 'Map', 'Show or hide the map', toggleMap, 'M');
  const plan = mk('queue', 'Queue', 'Queue orders', () => toggleQueue(game));
  const box = mk('crosshair', 'Box', 'Draw a selection box', () => {
    game.boxSelect = !game.boxSelect;
    if (game.boxSelect) showChip(game, 'Drag across your units to select them.');
  });
  const clear = mk('close', 'Clear', 'Clear the selection', () => {
    game.setCommandMode('none');
    game.boxSelect = false;
    game.queueOrders = false;
    game.selected.clear();
  });
  const el = h('div', { class: 'hud-touch', role: 'group', 'aria-label': 'Quick selection' }, base, army, march, map, plan, box, clear);
  return {
    el,
    update() {
      setAttr(march, 'aria-pressed', String(game.marchTogether));
      setAttr(map, 'aria-expanded', String(settings.get().showMap));
      setAttr(plan, 'aria-pressed', String(game.queueOrders));
      setAttr(box, 'aria-pressed', String(game.boxSelect));
      toggle(clear, 'is-off', game.selected.size === 0 && game.commandMode === 'none' && !game.boxSelect);
    },
  };
}
