// Conquest: start a run, choose where to fight next, and choose a reward after each win.
import { CHAMPIONS } from '../../data/champions';
import { DECREES } from '../../data/decrees';
import { REALMS, UNITS, type Realm } from '../../data/defs';
import { MAX_RELICS, RELICS } from '../../data/relics';
import { RIVALS } from '../../data/rivals';
import { DIFFICULTY_AT, LAST, PLACES, ROADS, isOpen, placeOf, postings, type Place, type RewardKind } from '../../conquest/map';
import { MAX_DEFEATS, PACKS, replaced, startLevel, type ConquestRun, type Reward } from '../../conquest/run';
import type { BattleKind, PlaceId } from '../../conquest/types';
import { DECREE_ICON } from '../hud/decree';
import { hudIcon } from '../hud/icons';
import { h, type Child } from '../kit/h';
import { Button, Card, Modal, Toggle } from '../kit/components';
import { icon, iconEl, realmIcon, type IconName } from '../kit/icons';
import { relicBadge } from '../kit/relics';
import { settings } from '../kit/settings';
import { attachTooltip } from '../kit/tooltip';
import { cap, focusFirst, realmMark, screenFrame } from './common';
import type { ScreenContext, ScreenInstance } from './types';

const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];
const the = (r: Realm): string => REALMS[r].name.replace('The', 'the');

const GOAL: Record<BattleKind, { icon: IconName; name: string; text: string }> = {
  assault: { icon: 'sword', name: 'Attack', text: 'Destroy or capture every enemy base.' },
  boss: { icon: 'crown', name: 'Final battle', text: 'Destroy or capture every enemy base.' },
  hold: { icon: 'shield', name: 'Defense', text: 'Beat every wave without losing your last base.' },
  camps: { icon: 'flag', name: 'Hunt', text: 'Clear three mercenary camps within 10 minutes. The first one drops a relic.' },
};
const PAYS: Record<RewardKind, { icon: IconName; text: string }> = {
  relic: { icon: 'gem', text: 'Choose one of three relics' },
  decree: { icon: 'award', text: 'Choose one of three decrees' },
  troops: { icon: 'people', text: 'Choose new troops or supplies' },
};

const decreeBadge = (id: keyof typeof DECREES): HTMLElement => h('span', { class: 'dk-boon', html: hudIcon(DECREE_ICON[id]) });

export function createConquestScreen(ctx: ScreenContext): ScreenInstance {
  const body = h('div', { class: 'dk-cq' });
  let realm: Realm = 'crown';
  let lasting = false;
  let picked: PlaceId | null = null;
  const run = (): ConquestRun | null => ctx.services.conquest.run;

  const sprite = (unit: string, r: Realm): HTMLElement => {
    const src = ctx.services.spriteFor(unit, r);
    return src ? h('img', { src, alt: '', draggable: 'false' }) : iconEl('people');
  };

  // ---- a new run -------------------------------------------------------------------------------------------

  function setup(): Child[] {
    const { wins, hardWins } = ctx.services.conquest;
    const cards = REALM_IDS.map((r) => {
      const art = ctx.services.portraitFor('champion', r);
      const n = wins[r] ?? 0;
      return Card(
        { realm: r, selected: r === realm, role: 'radio', label: REALMS[r].name, class: 'dk-cq__realm', onClick: () => { realm = r; draw(); body.querySelector<HTMLElement>('.dk-cq__realm.is-selected')?.focus({ preventScroll: true }); } },
        h('div', { class: 'dk-cq__realmart' }, art ? h('img', { src: art, alt: '', draggable: 'false' }) : iconEl(realmIcon(r))),
        h('div', { class: 'dk-cq__realmtext' },
          h('span', { class: 'dk-mission__realm' }, realmMark(ctx.services, r), REALMS[r].name),
          h('b', null, CHAMPIONS[r].name),
          h('span', null, REALMS[r].tagline),
          n > 0 ? h('em', null, n === 1 ? 'Won once' : `Won ${n} times`) : null),
      );
    });
    return [
      h('ol', { class: 'dk-cq__how' },
        h('li', null, iconEl('map'), h('div', null, h('b', null, 'Choose your route'), 'Win a place to open the ones next to it. Later places are harder.')),
        h('li', null, iconEl('gem'), h('div', null, h('b', null, 'Get stronger'), 'Every win gives you a relic, a decree or new troops. You keep them until the end.')),
        h('li', null, iconEl('crown'), h('div', null, h('b', null, 'Take Blackspire'), `Enemy captains hold the way there. Beat ${RIVALS.mordane.name} at Blackspire to win.`))),
      h('div', { class: 'dk-cq__realms', role: 'radiogroup', 'aria-label': 'Your realm' }, ...cards),
      h('div', { class: 'dk-cq__start' },
        Toggle({ label: 'Lasting losses', hint: `Units in your army that die stay dead, and ${MAX_DEFEATS} defeats end the Conquest.${hardWins > 0 ? ` You've won this way ${hardWins === 1 ? 'once' : `${hardWins} times`}.` : ''}`, checked: lasting, onChange: (v) => (lasting = v) }).el,
        Button({ label: 'Start Conquest', icon: 'play', variant: 'primary', size: 'lg', onClick: () => { picked = null; ctx.hooks.startConquest(realm, lasting); } })),
    ];
  }

  // ---- the map -----------------------------------------------------------------------------------------------

  function chart(r: ConquestRun): HTMLElement {
    const posts = postings(r.seed);
    // Phones show the map standing up, so both sets of roads are drawn and the stylesheet picks one.
    const roads = (tall: boolean): string =>
      `<svg class="dk-cq__roads ${tall ? 'is-tall' : 'is-wide'}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${ROADS.map(([a, b]) => {
        const [p, q] = [placeOf(a), placeOf(b)] as [Place, Place];
        const on = r.won.includes(a) || r.won.includes(b);
        const [x1, y1, x2, y2] = tall ? [p.y, p.x, q.y, q.x] : [p.x, p.y, q.x, q.y];
        return `<line class="${on ? 'is-on' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
      }).join('')}</svg>`;
    const nodes = PLACES.map((p) => {
      const post = posts[p.id];
      const state = r.won.includes(p.id) ? 'won' : isOpen(p.id, r.won) ? 'open' : 'shut';
      const who = post.rival ? RIVALS[post.rival] : null;
      const b = h(
        'button',
        {
          type: 'button', class: `dk-cq__place is-${state} ${p.kind === 'boss' ? 'is-boss' : ''} ${picked === p.id ? 'is-picked' : ''}`, style: `--x:${p.x}%;--y:${p.y}%`, 'data-place': p.id,
          'aria-pressed': String(picked === p.id), 'aria-label': `${p.name}. ${GOAL[p.kind].name}${who ? ` against ${who.name}` : ''}. ${state === 'won' ? 'Won' : state === 'open' ? 'Open' : 'Locked'}.`,
          onClick: () => { picked = p.id; ctx.services.audio.ui('click'); draw(); body.querySelector<HTMLElement>(`[data-place="${p.id}"]`)?.focus({ preventScroll: true }); reveal(); },
        },
        h('span', { class: 'dk-cq__pin', 'data-realm': who?.realm }, iconEl(state === 'won' ? 'check' : GOAL[p.kind].icon)),
        h('span', { class: 'dk-cq__placename' }, p.name),
      );
      return b;
    });
    return h('div', { class: 'dk-cq__map dk-panel' }, h('div', { class: 'dk-cq__field' }, h('div', { html: roads(false) }), h('div', { html: roads(true) }), ...nodes));
  }

  /** On a phone the details sit below the map, so bring them into view. */
  function reveal(): void {
    const side = body.querySelector<HTMLElement>('.dk-cq__side');
    if (side && side.getBoundingClientRect().top > window.innerHeight * 0.6) side.scrollIntoView({ block: 'end', behavior: settings.get().reducedMotion ? 'auto' : 'smooth' });
  }

  function details(r: ConquestRun): HTMLElement {
    const p = placeOf(picked ?? '');
    if (!p) return h('aside', { class: 'dk-cq__side dk-panel' }, h('p', null, 'Choose a place on the map.'));
    const post = postings(r.seed)[p.id];
    const who = post.rival ? RIVALS[post.rival] : null;
    const won = r.won.includes(p.id);
    const open = isOpen(p.id, r.won);
    const goal = GOAL[p.kind];
    const face = who ? (who.face.kind === 'portrait' ? ctx.services.portraitFor(who.face.unit, who.realm) : ctx.services.spriteFor(who.face.unit, who.realm)) : null;
    const waiting = ctx.services.conquest.saved;
    const action = won ? h('p', { class: 'dk-cq__note is-ok' }, iconEl('check'), 'You hold this place.')
      : !open ? h('p', { class: 'dk-cq__note' }, iconEl('lock'), 'Win a place next to it first.')
      : waiting === p.id ? Button({ label: 'Resume battle', icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.resumeSaved() })
      : waiting && r.lasting ? h('p', { class: 'dk-cq__note' }, iconEl('hourglass'), `Finish your battle at ${placeOf(waiting)?.name ?? 'the last place'} first.`)
      : Button({ label: `Fight for ${p.name}`, icon: 'play', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.fightPlace(p.id) });
    return h(
      'aside', { class: 'dk-cq__side dk-panel', 'aria-label': p.name },
      h('h2', { class: 'dk-cq__title' }, p.name),
      h('p', { class: 'dk-cq__blurb' }, p.blurb),
      who ? h('div', { class: 'dk-cq__rival', 'data-realm': who.realm },
        h('span', { class: `dk-cq__face ${who.face.kind === 'sprite' ? 'is-cut' : ''}` }, face ? h('img', { src: face, alt: '', draggable: 'false' }) : iconEl('skull')),
        h('div', null, h('b', null, who.name), h('span', null, `${who.title}, ${the(who.realm)}`))) : null,
      won ? null : h('ul', { class: 'dk-cq__facts' },
        h('li', null, iconEl(goal.icon), h('div', null, h('b', null, goal.name), goal.text)),
        who ? h('li', null, iconEl('eye'), h('div', null, h('b', null, 'How they fight'), who.style)) : null,
        who ? h('li', null, iconEl('target'), h('div', null, h('b', null, 'How to beat them'), who.advice)) : null,
        p.id === LAST ? null : h('li', null, iconEl(PAYS[post.reward].icon), h('div', null, h('b', null, 'Reward'), `${PAYS[post.reward].text}.`))),
      won ? null : h('p', { class: 'dk-cq__diff' }, `${cap(DIFFICULTY_AT[p.col] ?? 'warlord')} difficulty`),
      action,
    );
  }

  function company(r: ConquestRun): HTMLElement {
    const units = new Map<string, number>();
    for (const u of r.army) units.set(u, (units.get(u) ?? 0) + 1);
    const tip = (el: HTMLElement, title: string, text: string): HTMLElement => {
      el.tabIndex = 0;
      el.setAttribute('aria-label', `${title}. ${text}`);
      attachTooltip(el, { title, body: text });
      return el;
    };
    const group = (title: string, ...items: Child[]): HTMLElement => h('div', { class: 'dk-cq__group' }, h('h3', null, title), h('div', null, ...items));
    const none = (text: string): HTMLElement => h('span', { class: 'dk-cq__none' }, text);
    return h(
      'section', { class: 'dk-cq__company dk-panel', 'aria-label': 'Your army' },
      group('Army', ...[...units].map(([id, n]) => h('span', { class: 'dk-cq__unit' }, tip(h('span', { class: 'dk-cq__sprite' }, sprite(id, r.realm)), UNITS[id]?.name ?? id, `You start every battle with ${n}.`), h('b', { class: 'num' }, String(n)))), r.army.length === 0 ? none('No units left') : null),
      group(`Relics, ${r.relics.length} of ${MAX_RELICS}`, ...r.relics.map((id) => tip(relicBadge(id), RELICS[id].name, RELICS[id].desc)), r.relics.length === 0 ? none('None yet') : null),
      group('Decrees', ...r.decrees.map((id) => tip(decreeBadge(id), DECREES[id].name, DECREES[id].desc)), r.decrees.length === 0 ? none('None yet') : null),
      group('Champion', h('span', { class: 'dk-cq__lvl' }, `Level ${startLevel(r)}`), startLevel(r) < 5 ? none('Goes up every two wins') : null),
      r.purse.feed > 0 ? group('Supplies', none(`${r.purse.feed} extra feed, ${r.purse.iron} extra iron`)) : null,
      group('Record', none(`${r.won.length} of ${PLACES.length} places won${r.lasting ? `, ${r.defeats} of ${MAX_DEFEATS} defeats` : ''}`)),
    );
  }

  // ---- rewards and the end ------------------------------------------------------------------------------------

  function rewardCard(r: ConquestRun, o: Reward): HTMLElement {
    const pack = o.kind === 'troops' ? PACKS.find((p) => p.id === o.id) : undefined;
    const [name, desc] = o.kind === 'relic' ? [RELICS[o.id].name, RELICS[o.id].desc] : o.kind === 'decree' ? [DECREES[o.id].name, DECREES[o.id].desc] : [pack?.name ?? '', pack?.desc ?? ''];
    const old = o.kind === 'relic' ? replaced(r) : null;
    const pic = o.kind === 'relic' ? relicBadge(o.id, 'is-big') : o.kind === 'decree' ? h('span', { class: 'dk-boon is-big', html: hudIcon(DECREE_ICON[o.id]) }) : pack?.units ? h('span', { class: 'dk-cq__troops' }, sprite(pack.units[0] as string, r.realm)) : h('span', { class: 'dk-boon is-big', html: icon('coins') });
    return h(
      'button', { type: 'button', class: 'dk-cq__reward dk-panel', 'data-reward': o.id, onClick: () => { ctx.services.audio.ui('confirm'); ctx.hooks.takeReward(o); } },
      pic, h('b', null, name), h('span', null, desc), old ? h('em', null, `Replaces the ${RELICS[old].name}.`) : null,
    );
  }

  function ending(r: ConquestRun): Child[] {
    const won = r.status === 'won';
    return [
      h('section', { class: `dk-cq__end dk-panel ${won ? 'is-won' : ''}` },
        iconEl(won ? 'trophy' : 'skull'),
        h('h2', null, won ? 'Conquest won' : 'Conquest lost'),
        h('p', null, won ? `Mordane has fallen, and Blackspire belongs to ${the(r.realm)}. You won ${r.won.length} of ${PLACES.length} places${r.lasting ? ' with lasting losses' : ''}.` : `That was your third defeat. You won ${r.won.length} of ${PLACES.length} places.`),
        Button({ label: 'New Conquest', icon: 'restart', variant: 'primary', size: 'lg', onClick: () => ctx.hooks.endConquest() })),
      company(r),
    ];
  }

  function giveUp(): void {
    const m = Modal({
      title: 'End this Conquest?', body: h('p', null, 'You\'ll lose your army, relics and decrees, and start again from the first places.'),
      actions: [
        Button({ label: 'Keep playing', variant: 'ghost', sound: 'back', onClick: () => m.close() }),
        Button({ label: 'End Conquest', variant: 'danger', onClick: () => { m.close(); ctx.hooks.endConquest(); } }),
      ],
    });
  }
  const stop = Button({ label: 'End Conquest', icon: 'exit', variant: 'ghost', onClick: giveUp });

  function draw(): void {
    const r = run();
    ctx.setRealm(r?.realm ?? realm);
    stop.hidden = !r || r.status !== 'active';
    if (!r) return body.replaceChildren(...(setup() as Node[]));
    if (r.status !== 'active') return body.replaceChildren(...(ending(r) as Node[]));
    if (r.pending) {
      const p = placeOf(r.pending.place);
      return body.replaceChildren(
        h('section', { class: 'dk-cq__spoils', 'aria-label': 'Choose a reward' },
          h('h2', null, `You won ${p?.name ?? 'the battle'}`), h('p', null, 'Choose one reward. You keep it until the Conquest ends.'),
          h('div', { class: 'dk-cq__rewards' }, ...r.pending.options.map((o) => rewardCard(r, o)))),
        company(r),
      );
    }
    if (!picked || r.won.includes(picked)) picked = ctx.services.conquest.saved ?? PLACES.find((p) => isOpen(p.id, r.won))?.id ?? null;
    body.replaceChildren(h('div', { class: 'dk-cq__board' }, chart(r), details(r)), company(r));
  }

  const { el, main } = screenFrame({ title: 'Conquest', subtitle: 'Fight your way across the map to Blackspire.', ctx, actions: stop, class: 'dk-conquest' }, body);
  const show = (): void => {
    draw();
    main.scrollTop = 0;
    focusFirst(el, '.dk-cq__reward, .dk-cq .dk-btn--primary');
  };
  return { el, onShow: show, refresh: show };
}
