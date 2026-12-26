// HUD-only icons (Bootstrap Icons MIT, Font Awesome Free CC BY 4.0) plus a fallback to the kit set.
import move_ from 'bootstrap-icons/icons/arrows-move.svg?raw';
import stop_ from 'bootstrap-icons/icons/stop-fill.svg?raw';
import rally_ from 'bootstrap-icons/icons/geo-alt-fill.svg?raw';
import pack_ from 'bootstrap-icons/icons/box-seam-fill.svg?raw';
import up_ from 'bootstrap-icons/icons/arrow-up-circle-fill.svg?raw';
import atk_ from 'bootstrap-icons/icons/crosshair2.svg?raw';
import play_ from 'bootstrap-icons/icons/play-fill.svg?raw';
import pause_ from 'bootstrap-icons/icons/pause-fill.svg?raw';
import list_ from 'bootstrap-icons/icons/list.svg?raw';
import down_ from 'bootstrap-icons/icons/chevron-down.svg?raw';
import upc_ from 'bootstrap-icons/icons/chevron-up.svg?raw';
import close_ from 'bootstrap-icons/icons/x-lg.svg?raw';
import check_ from 'bootstrap-icons/icons/check-lg.svg?raw';
import lock_ from 'bootstrap-icons/icons/lock-fill.svg?raw';
import fort_ from '@fortawesome/fontawesome-free/svgs/solid/house-flag.svg?raw';
import together_ from '@fortawesome/fontawesome-free/svgs/solid/people-line.svg?raw';
import meat_ from '@fortawesome/fontawesome-free/svgs/solid/drumstick-bite.svg?raw';
import ore_ from '@fortawesome/fontawesome-free/svgs/solid/mountain.svg?raw';
import burst_ from '@fortawesome/fontawesome-free/svgs/solid/burst.svg?raw';
import horn_ from '@fortawesome/fontawesome-free/svgs/solid/bullhorn.svg?raw';
import hold_ from '@fortawesome/fontawesome-free/svgs/solid/anchor.svg?raw';
import queue_ from '@fortawesome/fontawesome-free/svgs/solid/route.svg?raw';
import shieldwall_ from '@fortawesome/fontawesome-free/svgs/solid/shield-halved.svg?raw';
import rampage_ from '@fortawesome/fontawesome-free/svgs/solid/fire.svg?raw';
import mire_ from '@fortawesome/fontawesome-free/svgs/solid/water.svg?raw';
import rain_ from '@fortawesome/fontawesome-free/svgs/solid/cloud-rain.svg?raw';
import mist_ from '@fortawesome/fontawesome-free/svgs/solid/smog.svg?raw';
import drum_ from '@fortawesome/fontawesome-free/svgs/solid/drum.svg?raw';
import flag_ from '@fortawesome/fontawesome-free/svgs/solid/flag.svg?raw';
import { icon as kitIcon, type IconName } from '../kit/icons';

const RAW = {
  move: move_, stop: stop_, rally: rally_, pack: pack_, upgrade: up_, attack: atk_,
  play: play_, pause: pause_, menu: list_, down: down_, up: upc_, x: close_, tick: check_, lock: lock_,
  plant: fort_, together: together_, feed: meat_, iron: ore_, capture: flag_, stomp: burst_, banner: flag_, roar: horn_,
  hold: hold_, queue: queue_, shieldwall: shieldwall_, rampage: rampage_, battlecry: drum_, mire: mire_, rain: rain_, mist: mist_,
} as const;

export type HudIconName = keyof typeof RAW;
const cache = new Map<string, string>();

function raw(name: HudIconName, cls: string): string {
  const key = `${name}|${cls}`;
  let svg = cache.get(key);
  if (!svg) {
    svg = RAW[name]
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/ (width|height)="[^"]*"/g, '')
      .replace('<svg ', `<svg class="dk-icon ${cls}" aria-hidden="true" focusable="false" `);
    cache.set(key, svg);
  }
  return svg;
}

export function hudIcon(name: HudIconName | IconName, cls = ''): string {
  return name in RAW ? raw(name as HudIconName, cls) : kitIcon(name as IconName, cls);
}

export function iconSpan(name: HudIconName | IconName, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = 'dk-icon-wrap';
  s.innerHTML = hudIcon(name, cls);
  return s;
}
