// Relic badges: one icon each, colored by who feels the relic. Font Awesome Free solid (CC BY 4.0), credited on the Credits screen.
import { RELICS, type RelicId } from '../../data/relics';
import { h } from './h';
import scale from '@fortawesome/fontawesome-free/svgs/solid/dragon.svg?raw';
import sword from '@fortawesome/fontawesome-free/svgs/solid/khanda.svg?raw';
import saddle from '@fortawesome/fontawesome-free/svgs/solid/horse-head.svg?raw';
import cup from '@fortawesome/fontawesome-free/svgs/solid/wine-glass.svg?raw';
import hourglass from '@fortawesome/fontawesome-free/svgs/solid/hourglass-half.svg?raw';
import feather from '@fortawesome/fontawesome-free/svgs/solid/feather-pointed.svg?raw';
import fang from '@fortawesome/fontawesome-free/svgs/solid/tooth.svg?raw';
import horn from '@fortawesome/fontawesome-free/svgs/solid/bullhorn.svg?raw';
import shield from '@fortawesome/fontawesome-free/svgs/solid/shield-halved.svg?raw';
import drum from '@fortawesome/fontawesome-free/svgs/solid/drum.svg?raw';
import bell from '@fortawesome/fontawesome-free/svgs/solid/bell.svg?raw';
import plow from '@fortawesome/fontawesome-free/svgs/solid/seedling.svg?raw';
import torch from '@fortawesome/fontawesome-free/svgs/solid/fire-flame-curved.svg?raw';
import collar from '@fortawesome/fontawesome-free/svgs/solid/certificate.svg?raw';
import ruby from '@fortawesome/fontawesome-free/svgs/solid/gem.svg?raw';
import ram from '@fortawesome/fontawesome-free/svgs/solid/gavel.svg?raw';
import mask from '@fortawesome/fontawesome-free/svgs/solid/masks-theater.svg?raw';
import whistle from '@fortawesome/fontawesome-free/svgs/solid/bone.svg?raw';
import flag from '@fortawesome/fontawesome-free/svgs/solid/flag.svg?raw';
import spyglass from '@fortawesome/fontawesome-free/svgs/solid/binoculars.svg?raw';
import songbook from '@fortawesome/fontawesome-free/svgs/solid/music.svg?raw';
import egg from '@fortawesome/fontawesome-free/svgs/solid/egg.svg?raw';
import coin from '@fortawesome/fontawesome-free/svgs/solid/coins.svg?raw';
import tools from '@fortawesome/fontawesome-free/svgs/solid/toolbox.svg?raw';

const RAW: Record<RelicId, string> = { scale, sword, saddle, cup, hourglass, feather, fang, horn, shield, drum, bell, plow, torch, collar, ruby, ram, mask, whistle, flag, spyglass, songbook, egg, coin, tools };

export const relicSvg = (id: RelicId): string =>
  RAW[id].replace(/<!--[\s\S]*?-->/g, '').replace(/ (width|height)="[^"]*"/g, '').replace('<svg ', '<svg class="dk-icon" aria-hidden="true" focusable="false" ');
export const relicBadge = (id: RelicId, cls = ''): HTMLElement => h('span', { class: `dk-boon is-relic ${cls}`, 'data-kind': RELICS[id].kind, html: relicSvg(id) });
