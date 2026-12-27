import { REALMS, type Realm } from '../../data/defs';

/** Advice shown after a loss. One is picked per game. */
export const WAR_TIPS: readonly string[] = [
  'Fight next to your base. It shoots at enemies and heals your units.',
  'Upgrade early. A Keep earns more, supports a bigger army and gives you a decree.',
  'Hover over an enemy to see which units beat it.',
  'As the Crown, wait until enemies crowd around your champion, then use Stomp.',
  'As the Horde, use Battle cry just before your army reaches the enemy.',
  'As the Marsh Lords, use Mist before you attack a base. It can\'t shoot at units it can\'t see.',
  'As the Crown, tell Royal Guards to hold position in front of your base. They take 30% less damage while standing still.',
  'As the Horde, use Skullcrackers to stop enemies from running away. Every hit slows them down.',
  'As the Marsh Lords, fight in water when you can. River Reapers deal 25% more damage there.',
  'Don\'t save up feed and iron. Spend them on more units.',
  'Units get stronger after two kills. Pull them back to heal instead of letting them die.',
  'Build a second base to gather from more places. You can train another Siege Corps once you have a Keep.',
  'Double right-click to make your army run from a fight it\'s losing.',
];

/** Tips that make sense for this player: their own realm's only, and none about a mouse on a touch screen. */
export const tipsFor = (realm: Realm, touch: boolean): string[] =>
  WAR_TIPS.filter((t) => (!t.startsWith('As the ') || t.startsWith(`As ${REALMS[realm].name.replace('The', 'the')},`)) && !(touch && /hover|right-click/i.test(t)));
