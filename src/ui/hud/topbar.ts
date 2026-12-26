import { attachTooltip } from '../kit/tooltip';
import { settings } from '../kit/settings';
import { h, mmss } from '../kit/h';
import type { Component, HudCtx } from './component';
import { setAttr, setText, toggle } from './dom';
import { hudIcon, iconSpan } from './icons';
import { incomeOf } from '../../sim/world';
import { HUD_SPEEDS, popOf, popTone } from './logic';

/** A number that eases toward its target so spending and income read as motion, not jumps. */
class Ticker {
  private shown: number;
  private target: number;
  private flashUntil = 0;
  constructor(private el: HTMLElement, start: number) {
    this.shown = this.target = Math.floor(start);
    el.textContent = String(this.shown);
  }
  set(value: number, now: number): void {
    const t = Math.floor(value);
    if (t !== this.target) {
      // income ticks every second, so only flash on spends and big gains such as bounties
      this.el.classList.toggle('is-gain', t - this.target >= 25);
      this.el.classList.toggle('is-spend', t < this.target);
      this.flashUntil = now + 380;
      this.target = t;
    }
    if (settings.get().reducedMotion) this.shown = t;
    else {
      this.shown += (t - this.shown) * 0.3;
      if (Math.abs(t - this.shown) < 0.5) this.shown = t;
    }
    setText(this.el, String(Math.round(this.shown)));
    if (now > this.flashUntil) this.el.classList.remove('is-gain', 'is-spend');
  }
}

function res(kind: string, ic: Parameters<typeof iconSpan>[0], label: string): { el: HTMLElement; v: HTMLElement } {
  const v = h('span', { class: 'hud-res__v' }, '0');
  const el = h('div', { class: `hud-res hud-res--${kind}`, role: 'status', 'aria-label': label, tabindex: '0' }, iconSpan(ic), v);
  return { el, v };
}

const rate = (el: HTMLElement): HTMLElement => {
  const r = h('span', { class: 'hud-res__rate', 'aria-hidden': 'true' });
  el.append(r);
  return r;
};

export function createTopbar({ game, services, sfx }: HudCtx): { top: Component; ctl: Component } {
  const w = () => game.world;
  const me = game.localPlayer;
  const feed = res('feed', 'feed', 'Feed');
  const iron = res('iron', 'iron', 'Iron');
  const pop = res('pop', 'people', 'Population');
  const clock = res('clock', 'hourglass', 'Game clock');
  const feedR = rate(feed.el);
  const ironR = rate(iron.el);
  let lastRate = -1;
  const popV = pop.v;
  clock.v.textContent = '0:00';

  const p0 = w().players[me];
  const feedT = new Ticker(feed.v, p0?.feed ?? 0);
  const ironT = new Ticker(iron.v, p0?.iron ?? 0);

  attachTooltip(feed.el, { title: 'Feed', body: 'Used to train units. Your bases gather it from nearby meat racks. The small number shows how much you earn per second.' });
  attachTooltip(iron.el, { title: 'Iron', body: 'Used for stronger units and base upgrades. Your bases gather it from nearby gray rocks. The small number shows how much you earn per second.' });
  attachTooltip(pop.el, () => {
    const { used, cap } = popOf(w(), me);
    return { title: 'Population', body: 'Your units, plus any in training. Upgrade a base or occupy more land to raise the limit.', stats: [{ label: 'Used', value: `${used} / ${cap}`, tone: used >= cap ? 'danger' : undefined }] };
  });
  attachTooltip(clock.el, { title: 'Game clock', body: 'Time since the battle started.' });

  const top = h(
    'div',
    { class: 'hud-top' },
    h('div', { class: 'hud-panel hud-top__panel' }, feed.el, iron.el, h('span', { class: 'hud-sep' }), pop.el, h('span', { class: 'hud-sep' }), clock.el),
  );
  let lastPop = '';
  let lastClock = '';
  const topC: Component = {
    el: top,
    update(now) {
      const p = w().players[me];
      if (!p) return;
      feedT.set(p.feed, now);
      ironT.set(p.iron, now);
      const sec = Math.floor(w().tick / 20);
      if (sec !== lastRate) {
        lastRate = sec;
        const inc = incomeOf(w(), me);
        setText(feedR, inc.feed ? `+${inc.feed}` : '');
        setText(ironR, inc.iron ? `+${inc.iron}` : '');
      }
      const { used, cap } = popOf(w(), me);
      const txt = `${used}/${cap}`;
      if (txt !== lastPop) {
        lastPop = txt;
        popV.textContent = txt;
        const tone = popTone(used, cap);
        toggle(pop.el, 'is-warn', tone === 'warn');
        toggle(pop.el, 'is-full', tone === 'full');
      }
      const c = mmss(game.seconds);
      if (c !== lastClock) {
        lastClock = c;
        clock.v.textContent = c;
      }
    },
  };

  // ---- right: pause, speed, menu ----
  const pauseBtn = h('button', { type: 'button', class: 'hud-ibtn', 'aria-label': 'Pause', 'aria-pressed': 'false' }, iconSpan('pause'));
  pauseBtn.addEventListener('click', () => {
    game.paused = !game.paused;
    sfx(game.paused ? 'close' : 'open');
  });
  pauseBtn.addEventListener('mouseenter', () => sfx('hover'));
  attachTooltip(pauseBtn, () => ({ title: game.paused ? 'Resume' : 'Pause', body: game.paused ? 'Resume the battle.' : 'Pause the battle. You can still look around and give orders.', hotkey: 'B' }));

  const speedBtns = HUD_SPEEDS.map((s) => {
    const b = h('button', { type: 'button', class: 'hud-ibtn num', 'aria-label': `Speed ${s}x`, 'aria-pressed': 'false' }, `${s}x`);
    b.addEventListener('click', () => {
      game.speed = s;
      sfx('tab');
    });
    b.addEventListener('mouseenter', () => sfx('hover'));
    attachTooltip(b, { title: `Speed ${s}x`, body: s === 1 ? 'Normal speed.' : `Runs the game at ${s} times normal speed.`, hotkey: '+ / -' });
    return { s, b };
  });
  const menuBtn = h('button', { type: 'button', class: 'hud-ibtn', 'aria-label': 'Menu' }, iconSpan('menu'));
  menuBtn.addEventListener('click', () => {
    sfx('open');
    services.onMenu();
  });
  menuBtn.addEventListener('mouseenter', () => sfx('hover'));
  attachTooltip(menuBtn, { title: 'Menu', body: 'Pause the battle, change settings or quit.', hotkey: 'Esc' });

  const fps = h('div', { class: 'hud-ctl__fps num', hidden: true });
  const ctl = h(
    'div',
    { class: 'hud-panel hud-ctl' },
    fps,
    !game.isReplay && pauseBtn,
    h('div', { class: 'hud-speeds' }, ...speedBtns.map((x) => x.b)),
    menuBtn,
  );

  let frames = 0;
  let acc = 0;
  let last = 0;
  let lastTick = game.world.tick;
  let lastTickAt = 0;
  let tps = 0;
  const unsub = settings.subscribe((s) => {
    fps.hidden = !s.showFps;
  });
  fps.hidden = !settings.get().showFps;

  const ctlC: Component = {
    el: ctl,
    update(now) {
      if (last) {
        frames++;
        acc += now - last;
      }
      last = now;
      if (acc >= 500) {
        const f = Math.round((frames * 1000) / acc);
        frames = 0;
        acc = 0;
        const tk = game.world.tick;
        tps = lastTickAt ? Math.round(((tk - lastTick) * 1000) / (now - lastTickAt)) : 0;
        lastTick = tk;
        lastTickAt = now;
        if (!fps.hidden) fps.innerHTML = `${f} fps<br>${tps} tick/s`;
      }
      setAttr(pauseBtn, 'aria-pressed', String(game.paused));
      setAttr(pauseBtn, 'aria-label', game.paused ? 'Resume' : 'Pause');
      const want = game.paused ? 'play' : 'pause';
      if (pauseBtn.dataset.ic !== want) {
        pauseBtn.dataset.ic = want;
        pauseBtn.innerHTML = hudIcon(want);
      }
      for (const { s, b } of speedBtns) setAttr(b, 'aria-pressed', String(game.speed === s));
    },
    dispose: unsub,
  };
  return { top: topC, ctl: ctlC };
}
