// Boon and twist badges: one icon each, boons colored by kind. Font Awesome Free solid (CC BY 4.0), credited on the Credits screen.
import type { BoonId, TwistId } from '../../data/boons';
import { BOONS, MEDALS } from '../../data/boons';
import { h } from './h';
import embers from '@fortawesome/fontawesome-free/svgs/solid/fire.svg?raw';
import firebaskets from '@fortawesome/fontawesome-free/svgs/solid/fire-burner.svg?raw';
import kindling from '@fortawesome/fontawesome-free/svgs/solid/wheat-awn.svg?raw';
import wildfire from '@fortawesome/fontawesome-free/svgs/solid/explosion.svg?raw';
import coldsteel from '@fortawesome/fontawesome-free/svgs/solid/snowflake.svg?raw';
import shatter from '@fortawesome/fontawesome-free/svgs/solid/bone.svg?raw';
import frostfire from '@fortawesome/fontawesome-free/svgs/solid/icicles.svg?raw';
import bloodlust from '@fortawesome/fontawesome-free/svgs/solid/droplet.svg?raw';
import frenzy from '@fortawesome/fontawesome-free/svgs/solid/heart-crack.svg?raw';
import martyrs from '@fortawesome/fontawesome-free/svgs/solid/cross.svg?raw';
import thorns from '@fortawesome/fontawesome-free/svgs/solid/burst.svg?raw';
import bulwark from '@fortawesome/fontawesome-free/svgs/solid/shield-heart.svg?raw';
import ramparts from '@fortawesome/fontawesome-free/svgs/solid/tower-observation.svg?raw';
import twinshot from '@fortawesome/fontawesome-free/svgs/solid/arrows-down-to-line.svg?raw';
import masonry from '@fortawesome/fontawesome-free/svgs/solid/hammer.svg?raw';
import reserves from '@fortawesome/fontawesome-free/svgs/solid/user-plus.svg?raw';
import tents from '@fortawesome/fontawesome-free/svgs/solid/tents.svg?raw';
import firststrike from '@fortawesome/fontawesome-free/svgs/solid/bolt.svg?raw';
import giant from '@fortawesome/fontawesome-free/svgs/solid/dumbbell.svg?raw';
import secondwind from '@fortawesome/fontawesome-free/svgs/solid/wind.svg?raw';
import warsongs from '@fortawesome/fontawesome-free/svgs/solid/music.svg?raw';
import trophies from '@fortawesome/fontawesome-free/svgs/solid/skull.svg?raw';
import medal from '@fortawesome/fontawesome-free/svgs/solid/medal.svg?raw';
import risen from '@fortawesome/fontawesome-free/svgs/solid/ghost.svg?raw';
import noiron from '@fortawesome/fontawesome-free/svgs/solid/ban.svg?raw';
import twofronts from '@fortawesome/fontawesome-free/svgs/solid/arrows-left-right.svg?raw';
import swiftfoes from '@fortawesome/fontawesome-free/svgs/solid/horse.svg?raw';
import fewbig from '@fortawesome/fontawesome-free/svgs/solid/maximize.svg?raw';
import champions from '@fortawesome/fontawesome-free/svgs/solid/chess-king.svg?raw';
import rush from '@fortawesome/fontawesome-free/svgs/solid/stopwatch.svg?raw';
import bounty from '@fortawesome/fontawesome-free/svgs/solid/coins.svg?raw';
import dark from '@fortawesome/fontawesome-free/svgs/solid/moon.svg?raw';
import cinders from '@fortawesome/fontawesome-free/svgs/solid/sun.svg?raw';
import generous from '@fortawesome/fontawesome-free/svgs/solid/gift.svg?raw';

const RAW: Record<BoonId, string> = {
  embers, firebaskets, kindling, wildfire, coldsteel, shatter, frostfire, bloodlust, frenzy, martyrs, thorns, bulwark, ramparts, twinshot, masonry,
  reserves, tents, firststrike, giant, secondwind, warsongs, trophies,
};

const TWIST_RAW: Record<TwistId, string> = { risen, noiron, twofronts, swiftfoes, fewbig, champions, rush, bounty, dark, cinders, generous };

const clean = (svg: string): string => svg.replace(/<!--[\s\S]*?-->/g, '').replace(/ (width|height)="[^"]*"/g, '').replace('<svg ', '<svg class="dk-icon" aria-hidden="true" focusable="false" ');

export const boonSvg = (id: BoonId): string => clean(RAW[id]);
export const boonBadge = (id: BoonId, cls = ''): HTMLElement => h('span', { class: `dk-boon ${cls}`, 'data-kind': BOONS[id].kind, html: boonSvg(id) });
export const twistBadge = (id: TwistId, cls = ''): HTMLElement => h('span', { class: `dk-boon is-twist ${cls}`, html: clean(TWIST_RAW[id]) });

/** The four medals of one realm, the first `n` of them won. */
export function medalRow(n: number): HTMLElement {
  return h('span', { class: 'dk-medals', role: 'img', 'aria-label': `${n} of ${MEDALS.length} medals` }, ...MEDALS.map((m, i) => h('span', { class: `dk-medal ${i < n ? 'is-won' : ''}`, 'data-medal': m.name }, h('span', { html: clean(medal) }), h('small', { class: 'num' }, String(m.wave)))));
}
