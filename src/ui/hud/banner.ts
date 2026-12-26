import { h } from '../kit/h';
import { inputCopy } from '../kit/touch';
import type { Component, HudCtx } from './component';
import { hudIcon } from './icons';
import { hudState } from './logic';

const MODE_TEXT: Record<string, string> = {
  attackMove: 'Attack-move: click a target. Esc cancels.',
  rally: 'Rally point: click the map. Esc cancels.',
  plant: 'Occupy: click open grass. Esc cancels.',
};

/** Command-mode chip, pause notice and one-off hint chips (Move, Capture) at top centre. */
export function createBanner({ game }: HudCtx): Component {
  const chip = h('div', { class: 'hud-chipbar', role: 'status', hidden: true });
  const el = h('div', { class: 'hud-banner' }, chip);
  let sig = '';
  return {
    el,
    update() {
      const st = hudState(game);
      const t = performance.now();
      let text = '';
      let tone = 'mode';
      let ic: 'crosshair' | 'pause' | 'info' = 'info';
      if (game.commandMode !== 'none') {
        text = inputCopy(MODE_TEXT[game.commandMode] ?? 'Click a target. Esc cancels.');
        ic = 'crosshair';
      } else if (game.paused && !game.world.players[game.localPlayer]?.offer) {
        text = inputCopy('Paused. You can still give orders. Press B to resume.');
        tone = 'paused';
        ic = 'pause';
      } else if (st.chip && st.chip.until > t) {
        text = st.chip.text;
      }
      const s = `${tone}|${text}`;
      if (s === sig) return;
      sig = s;
      chip.hidden = !text;
      if (!text) return;
      chip.dataset.tone = tone;
      chip.innerHTML = hudIcon(ic);
      chip.append(text);
      chip.style.animation = 'none';
      void chip.offsetWidth;
      chip.style.animation = '';
    },
  };
}
