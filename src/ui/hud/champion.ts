// Champion panel: portrait, health, experience, and three powers that are always one click away.
import { CHAMPIONS, LEVEL_XP, MAX_LEVEL, SLOTS, powersOf, type PowerId } from '../../data/champions';
import { TICK_RATE } from '../../sim/core';
import { championOf } from '../../sim/champion';
import { h } from '../kit/h';
import { attachTooltip } from '../kit/tooltip';
import { castPower, toggleAuto } from './actions';
import type { Component, HudCtx } from './component';
import { bar, img, kbd, setAttr, setText, toggle } from './dom';
import { jumpToChampion } from './hotkeys';
import { iconSpan } from './icons';
import { setHp } from './selection';

/** Plain-words version of the rules in autocast.ts. */
const WHEN: Record<PowerId, string> = {
  stomp: 'In a fight, your champion uses Stomp when two or more enemies are in reach, or one that\'s too tough to fall to it.',
  banner: 'In a fight, your champion uses Banner when two or more nearby units are hurt, or when its own health is low.',
  shieldwall: 'In a fight, your champion uses Shield wall when three or more of your units are fighting nearby, or when its own health is low.',
  rampage: 'In a fight, your champion uses Rampage when two or more enemies are close, when one of them is tough, or when its own health is low.',
  battlecry: 'In a fight, your champion uses Battle cry when three or more of your units are fighting nearby.',
  mire: 'In a fight, your champion uses Mire when two or more enemies are in reach, or one that\'s too tough to fall quickly.',
  rain: 'In a fight, your champion uses Healing rain when two or more nearby units are badly hurt, or when its own health is low.',
  mist: 'In a fight, your champion uses Mist when three or more of your units are fighting nearby, or when its own health is low.',
  roar: 'In a fight, your champion uses Roar when three or more enemies are in reach, or when its own health is low.',
};

export function createChampion({ game, services, sfx }: HudCtx): Component {
  const realm = game.localRealm;
  const who = CHAMPIONS[realm];
  const state = () => game.world.players[game.localPlayer]?.champion ?? null;

  const lvl = h('span', { class: 'hud-hero__lvl num' }, '1');
  const wait = h('span', { class: 'hud-hero__wait num', hidden: true });
  const pic = h('button', { type: 'button', class: 'hud-hero__pic', 'aria-label': `Select ${who.name}`, 'data-coach': 'champion' }, img(services.portraitFor('champion', realm) ?? services.spriteFor('champion', realm), 'hud-hero__img'), lvl, wait);
  pic.addEventListener('mouseenter', () => sfx('hover'));
  pic.addEventListener('click', () => {
    sfx('click');
    jumpToChampion(game, (x, y) => game.camera?.centerOnTile(x, y), performance.now());
  });
  attachTooltip(pic, () => {
    const c = state();
    if (!c) return null;
    const next = LEVEL_XP[c.level];
    return {
      title: who.name, body: who.line, hotkey: 'C',
      stats: [{ label: 'Level', value: `${c.level} of ${MAX_LEVEL}` }, ...(next ? [{ label: 'Experience', value: `${c.xp} / ${next}` }] : [])],
      note: 'Gains experience when enemies are killed nearby. Returns to your base after falling.',
    };
  });

  const hp = bar('');
  const xp = bar('hud-bar--thin hud-bar--brass');
  const name = h('div', { class: 'hud-hero__name' }, who.name);

  const mine = powersOf(realm);
  const powers = SLOTS.map((i) => {
    const p = mine[i];
    const sweep = h('span', { class: 'hud-pow__sweep' });
    const cd = h('span', { class: 'hud-pow__cd num' });
    const lock = h('span', { class: 'hud-pow__lock' }, iconSpan('lock'), `Level ${p.level}`);
    const b = h('button', { type: 'button', class: 'hud-pow', 'data-coach': `power-${p.hotkey}`, 'aria-label': `${p.name} (${p.hotkey})` }, iconSpan(p.id), sweep, cd, lock, h('span', { class: 'hud-pow__name' }, p.name), h('span', { class: 'hud-pow__key' }, kbd(p.hotkey)));
    const flip = (): void => {
      sfx(toggleAuto(game, [i]) ? 'confirm' : 'back');
    };
    const auto = h('button', { type: 'button', class: 'hud-auto', 'aria-pressed': 'false', 'aria-label': `Cast ${p.name} automatically`, 'data-auto': p.id }, h('i', { class: 'hud-auto__dot' }), 'Auto');
    auto.addEventListener('click', () => {
      flip();
      auto.blur();
    });
    attachTooltip(auto, () => ({ title: `Automatic ${p.name}`, body: WHEN[p.id], hotkey: `Shift+${p.hotkey}` }));
    b.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      flip();
    });
    b.addEventListener('mouseenter', () => sfx('hover'));
    b.addEventListener('click', () => {
      const r = castPower(game, p.id);
      if (!r.enabled) {
        sfx('error');
        if (r.reason) game.toast?.(r.reason, 'error');
      }
      // Keep Space and Enter for the game, not for the last button clicked.
      b.blur();
    });
    attachTooltip(b, () => ({ title: p.name, body: p.desc, hotkey: p.hotkey, stats: [{ label: 'Recharge', value: `${p.cooldown} seconds` }], note: (state()?.level ?? 1) < p.level ? `Unlocks at champion level ${p.level}.` : undefined }));
    return { p, i, b, sweep, cd, auto, cell: h('div', { class: 'hud-powcell' }, b, auto) };
  });

  // Phones have no room for three small switches, so one button covers them all.
  const all = h('button', { type: 'button', class: 'hud-tbtn hud-autoall', 'aria-pressed': 'false', 'aria-label': 'Cast all powers automatically' }, iconSpan('bolt'), h('span', null, 'Auto'));
  all.addEventListener('click', () => sfx(toggleAuto(game, SLOTS) ? 'confirm' : 'back'));

  const el = h('div', { class: 'hud-panel hud-panel--realm hud-hero', role: 'group', 'aria-label': 'Champion' }, pic, h('div', { class: 'hud-hero__info' }, name, hp.el, xp.el), h('div', { class: 'hud-hero__pows' }, ...powers.map((x) => x.cell)), all);

  return {
    el,
    update() {
      const c = state();
      el.hidden = !c;
      if (!c) return;
      const e = championOf(game.world, game.localPlayer);
      setText(lvl, String(c.level));
      const lo = LEVEL_XP[c.level - 1] ?? 0;
      const hi = LEVEL_XP[c.level];
      xp.set(hi ? (c.xp - lo) / (hi - lo) : 1);
      setHp(hp.fill, e ? e.hp / e.maxHp : 0);
      wait.hidden = !!e;
      if (!e) setText(wait, c.respawn > 0 ? String(Math.ceil(c.respawn / TICK_RATE)) : '...');
      toggle(el, 'is-down', !e);
      toggle(pic, 'is-on', !!e && game.selected.has(e.id));
      setAttr(all, 'aria-pressed', String(SLOTS.every((i) => game.autoPowers.has(i))));
      for (const { p, i, b, sweep, cd, auto } of powers) {
        const isAuto = game.autoPowers.has(i);
        setAttr(auto, 'aria-pressed', String(isAuto));
        toggle(b, 'is-auto', isAuto);
        const left = c.cooldowns[i] as number;
        const locked = c.level < p.level;
        const full = p.cooldown * TICK_RATE;
        toggle(b, 'is-locked', locked);
        toggle(b, 'is-ready', !locked && left <= 0 && !!e);
        setAttr(b, 'aria-disabled', String(locked || left > 0 || !e));
        const ht = left > 0 ? `${Math.min(100, (left / full) * 100).toFixed(0)}%` : '0%';
        if (sweep.style.height !== ht) sweep.style.height = ht;
        setText(cd, left > 0 ? String(Math.ceil(left / TICK_RATE)) : '');
      }
    },
  };
}
