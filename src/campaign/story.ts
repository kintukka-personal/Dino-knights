// The story: who is speaking, how the missions fall into chapters, what is said before and after each one, and the choices
// that change a later mission. Everything a player reads follows docs/VOICE.md.
import type { Realm } from '../data/defs';
import { RIVALS, type RivalId } from '../data/rivals';
import type { Line, SpeakerId, StorySpeaker } from './types';

export interface Speaker {
  name: string;
  title: string;
  realm: Realm;
  /** which picture stands for them */
  face: { kind: 'portrait' | 'sprite'; unit: string } | { kind: 'base'; tier: number };
  /** which side of the screen they speak from */
  side: 'left' | 'right';
}

const CAST: Record<StorySpeaker, Speaker> = {
  rook: { name: 'Marshal Rook', title: 'Marshal of the Crown', realm: 'crown', face: { kind: 'portrait', unit: 'champion' }, side: 'left' },
  ash: { name: 'Warchief Ash', title: 'Warchief of the Horde', realm: 'horde', face: { kind: 'portrait', unit: 'champion' }, side: 'left' },
  thorn: { name: 'Reeve Thorn', title: 'Reeve of the Marsh', realm: 'marsh', face: { kind: 'portrait', unit: 'champion' }, side: 'left' },
  pell: { name: 'Quartermaster Pell', title: 'Rook\'s second', realm: 'crown', face: { kind: 'base', tier: 1 }, side: 'right' },
  brak: { name: 'Scout Brak', title: 'Leads Ash\'s scouts', realm: 'horde', face: { kind: 'sprite', unit: 'flanker' }, side: 'right' },
  fenna: { name: 'Ranger Fenna', title: 'Thorn\'s second', realm: 'marsh', face: { kind: 'sprite', unit: 'marsh_ranger' }, side: 'right' },
  vane: { name: 'Chancellor Vane', title: 'Chancellor of the Crown', realm: 'crown', face: { kind: 'base', tier: 4 }, side: 'right' },
  dross: { name: 'Captain Dross', title: 'Mercenary captain', realm: 'horde', face: { kind: 'sprite', unit: 'breacher' }, side: 'right' },
};

export const SPEAKERS: Record<SpeakerId, Speaker> = {
  ...CAST,
  ...(Object.fromEntries(Object.values(RIVALS).map((r) => [r.id, { name: r.name, title: r.title, realm: r.realm, face: r.face, side: 'right' }])) as Record<RivalId, Speaker>),
};

/** Who reports the result of a mission, by the realm it is played as. */
export const SECOND: Record<Realm, SpeakerId> = { crown: 'pell', horde: 'brak', marsh: 'fenna' };

export interface ChoiceOption {
  id: string;
  label: string;
  /** what it changes, in plain terms */
  effect: string;
  /** what gets said about it */
  reply: Line;
}

export interface Choice {
  id: string;
  question: string;
  options: ChoiceOption[];
}

export interface Scene {
  lines: Line[];
  choice?: Choice;
}

export interface Chapter {
  id: string;
  title: string;
  realm: Realm;
  blurb: string;
  missions: string[];
}

export const CHAPTERS: Chapter[] = [
  { id: 'quiet-valley', title: 'The Quiet Valley', realm: 'crown', blurb: 'A drought has hit the three realms. Marshal Rook is sent to claim a green valley for the Crown.', missions: ['first-roots', 'hold-the-line', 'the-long-road'] },
  { id: 'someone-elses-walls', title: 'Stolen Ground', realm: 'horde', blurb: 'The Horde paid for that same valley. Warchief Ash wants to know who cheated them.', missions: ['the-raid', 'the-hunt', 'a-loud-night'] },
  { id: 'wet-roads', title: 'The Dry River', realm: 'marsh', blurb: 'The Marsh is running out of water. Reeve Thorn heads upriver to find out why.', missions: ['three-wells', 'the-toll-road', 'citadel-war'] },
  { id: 'the-same-side', title: 'One Enemy', realm: 'crown', blurb: 'Three rival armies join forces to bring down the Chancellor.', missions: ['night-of-horns', 'the-paymaster', 'the-chancellors-table'] },
];

export const chapterOf = (missionId: string): number => CHAPTERS.findIndex((c) => c.missions.includes(missionId));

const say = (who: SpeakerId, text: string): Line => ({ who, text });

export const BEFORE: Record<string, Scene> = {
  'first-roots': {
    lines: [
      say('pell', 'It hasn\'t rained since spring, Marshal. Half the kingdom\'s wells are dry.'),
      say('vane', 'That is why I sent for you, Marshal Rook. This valley still has water. Claim it before someone else does.'),
      say('rook', 'The map shows a mercenary camp there.'),
      say('vane', 'A few hired thugs. I am sure you can manage.'),
      say('rook', 'All right. Pell, find us a spot near feed and iron. We\'ll dig in first, then deal with the camp.'),
    ],
  },
  'hold-the-line': {
    lines: [
      say('pell', 'I got the strongbox open. There\'s a contract inside. Someone paid those mercenaries to hold this valley.'),
      say('rook', 'Who?'),
      say('pell', 'It has the Crown\'s seal on it, Marshal. Our seal.'),
      say('rook', 'Why would the Crown pay them to fight us?'),
      say('pell', 'I don\'t know. But we have a bigger problem. The Horde\'s coming, and they\'re headed straight for us.'),
      say('rook', 'Then the contract can wait. Everyone to the walls!'),
    ],
  },
  'the-long-road': {
    lines: [
      say('vane', 'Well fought, Marshal. I have new orders. Take your Siege Corps to Fenwick Ford and set up a base there.'),
      say('rook', 'We just bled for this valley. Now you want us to leave?'),
      say('vane', 'The ford matters more. A garrison is waiting for you, and the road is clear.'),
      say('pell', 'Marshal, these orders were written yesterday. That\'s before the attack.'),
      say('rook', 'So Vane knew, and didn\'t warn us. Pack up, and keep the guards close. I don\'t trust this road.'),
    ],
  },
  'the-raid': {
    lines: [
      say('ash', 'Four hundred cattle! That\'s what we paid for this valley. Now there\'s a Crown fortress sitting on it.'),
      say('brak', 'It gets worse, Warchief. They\'ve built an outpost on our winter grazing land, too.'),
      say('ash', 'Then we\'ll take it from them.'),
      say('brak', 'Want me to burn it down?'),
      say('ash', 'No. I want it in one piece. Someone cheated us, and there may be proof inside.'),
    ],
  },
  'the-hunt': {
    lines: [
      say('ash', 'Those wells are on our land. Who\'s guarding them?'),
      say('brak', 'Mercenaries, Warchief. They\'ve got camps all over the place.'),
      say('dross', 'Captain Dross, at your service. Sorry, friend, but these wells are closed.'),
      say('ash', 'Closed? On whose orders?'),
      say('dross', 'I can\'t tell you that. But they pay very well.'),
      say('ash', 'Not well enough. Riders, with me!'),
    ],
  },
  'a-loud-night': {
    lines: [
      say('ash', 'Brak\'s scouts should\'ve been back hours ago.'),
      say('dross', 'Looking for your scouts, Warchief? I caught them. Then I sold them to the Crown.'),
      say('ash', 'Where are they?'),
      say('dross', 'In a prison camp past the ridge. Don\'t take it personally. You did wreck my camps.'),
      say('ash', 'I\'ll deal with you later. Five riders, with me. We\'re getting our people out tonight.'),
    ],
  },
  'three-wells': {
    lines: [
      say('thorn', 'I\'ve lived on this river all my life. I\'ve never seen it this low.'),
      say('fenna', 'It\'s the same everywhere, Reeve. There are only three good wells left.'),
      say('thorn', 'Then that\'s where we\'ll fill our barrels.'),
      say('fenna', 'We\'re not the only ones. There are riders at the wells, flying Horde banners.'),
      say('thorn', 'Our people need that water. Let\'s move before they take it all.'),
    ],
  },
  'the-toll-road': {
    lines: [
      say('thorn', 'I followed the river into the hills. Someone\'s built a dam.'),
      say('fenna', 'Who?'),
      say('thorn', 'The Crown. And there\'s a Citadel guarding the way up.'),
      say('fenna', 'We can\'t fight a Citadel and Dross\'s mercenaries at the same time.'),
      say('thorn', 'We won\'t have to. Their pay comes by wagon, down the toll road. If they don\'t get paid, they won\'t fight.'),
      say('fenna', 'And that road runs right past us. I\'ll get everyone ready.'),
    ],
  },
  'citadel-war': {
    lines: [
      say('rook', 'Reeve Thorn? I\'m Marshal Rook, of the Crown. I\'m not here to fight.'),
      say('thorn', 'Then why are you here?'),
      say('rook', 'Chancellor Vane built that dam, and tried to get my soldiers killed. I\'ve seen the proof.'),
      say('thorn', 'So help us take the Citadel.'),
      say('rook', 'I can\'t attack my own people. But I can make sure no help reaches them.'),
      say('thorn', 'That\'ll do, Marshal. We\'ll handle the rest.'),
    ],
  },
  'night-of-horns': {
    lines: [
      say('rook', 'Vane sold the same valley to all three of us. We fought over it, and Vane kept the water.'),
      say('ash', 'Then let\'s march on that dam and end this.'),
      say('pell', 'We can\'t yet. Vane\'s whole army is on its way here. They\'ll reach this camp tonight.'),
      say('thorn', 'My people are still hours away.'),
      say('rook', 'So are mine. Ash, can you hold until we get back?'),
      say('ash', 'Hold? We\'re the Horde. We don\'t hide behind walls.'),
      say('rook', 'Tonight you do.'),
    ],
  },
  'the-paymaster': {
    lines: [
      say('pell', 'Dross is blocking the only road to the dam. But the mercenaries haven\'t been paid in weeks.'),
      say('rook', 'Then some of them must be ready to quit. If we break up their camps, Dross won\'t have much of an army left.'),
      say('ash', 'Dross sold my scouts. Leave the Captain to me.'),
      say('rook', 'We need Dross alive. Nobody else knows the way into Vane\'s fortress.'),
      say('ash', 'Fine. Alive. I never said unhurt.'),
    ],
  },
  'the-chancellors-table': {
    lines: [
      say('dross', 'Vane\'s fortress is right above the dam. High walls, lots of guards. It won\'t be easy.'),
      say('rook', 'We\'ll go in together, all three armies.'),
      say('thorn', 'Someone still has to lead the attack.'),
      say('ash', 'I know who I\'d pick.'),
    ],
    choice: {
      id: 'leader',
      question: 'Who leads the attack on the dam?',
      options: [
        { id: 'crown', label: 'Marshal Rook', effect: 'Play as the Crown. Tough bases with strong defenses.', reply: say('rook', 'Vane betrayed the Crown. This one\'s mine.') },
        { id: 'horde', label: 'Warchief Ash', effect: 'Play as the Horde. Fast, cheap units that earn feed from every kill.', reply: say('ash', 'About time! Let\'s go break some walls.') },
        { id: 'marsh', label: 'Reeve Thorn', effect: 'Play as the Marsh. Your bases gather more, and your units can wade through water.', reply: say('thorn', 'Our people have waited long enough. Let\'s bring the river home.') },
      ],
    },
  },
};

export const AFTER: Record<string, Scene> = {
  'first-roots': {
    lines: [
      say('rook', 'They fought awfully hard for a few hired thugs.'),
      say('pell', 'I found a strongbox in their camp, Marshal. Give me some time with the lock.'),
    ],
  },
  'hold-the-line': {
    lines: [
      say('rook', 'They kept shouting that this is their valley. What did they mean?'),
      say('pell', 'I asked the prisoners. They say the Horde bought it this spring, for four hundred cattle.'),
      say('rook', 'Someone sold them our land?'),
      say('pell', 'Looks that way. We\'re holding three of their riders. What should we do with them?'),
    ],
    choice: {
      id: 'riders',
      question: 'What should happen to the captured riders?',
      options: [
        { id: 'free', label: 'Send them home', effect: 'Three Tyrant Riders come back to help you in Night of Horns.', reply: say('pell', 'They\'re gone, Marshal. One of them even said thank you.') },
        { id: 'keep', label: 'Keep their mounts', effect: 'Three extra Flankers join you in the next mission, The Long Road.', reply: say('pell', 'That\'s three more raptors for us. One\'s already bitten the cook.') },
      ],
    },
  },
  'the-long-road': {
    lines: [
      say('rook', 'Vane told us they\'d be here. And those riders knew exactly which way we were coming.'),
      say('pell', 'You think the Chancellor set us up?'),
      say('rook', 'I do. Stop sending reports to the capital. We\'re on our own now.'),
    ],
  },
  'the-raid': {
    lines: [
      say('ash', 'Did you find anything?'),
      say('brak', 'Maps, Warchief. They show every well on our land, with a price next to each one.'),
      say('ash', 'So someone\'s selling our water, too. Let\'s go and see who\'s at those wells.'),
    ],
  },
  'the-hunt': {
    lines: [
      say('ash', 'Good. Get the herd to water. Then take your scouts and find me Captain Dross.'),
      say('brak', 'On it, Warchief. We\'ll be back by morning.'),
    ],
  },
  'a-loud-night': {
    lines: [
      say('brak', 'One of the prisoners is a Crown officer, from the garrison at Fenwick Ford.'),
      say('ash', 'Why would the Crown lock up its own officer?'),
      say('brak', 'For stealing this. It\'s Chancellor Vane\'s ledger. Vane sold the valley to us, to the Crown and to the Marsh.'),
      say('ash', 'So we\'d all fight over it. That snake.'),
      say('brak', 'I can get one copy out tonight. Who should we send it to?'),
    ],
    choice: {
      id: 'ledger',
      question: 'Who gets the Chancellor\'s ledger?',
      options: [
        { id: 'thorn', label: 'Reeve Thorn', effect: 'Start the next mission, Three Wells, with 400 extra feed and 300 extra iron.', reply: say('thorn', 'A warning from the Horde? Things must be bad. We\'ll be ready.') },
        { id: 'rook', label: 'Marshal Rook', effect: 'Captain Dross has one less camp in The Paymaster.', reply: say('rook', 'It\'s all here. Every payment, signed by Vane.') },
      ],
    },
  },
  'three-wells': {
    lines: [
      say('thorn', 'It won\'t last. The wells are dropping too, and it isn\'t just the drought.'),
      say('fenna', 'You think someone\'s taking the water?'),
      say('thorn', 'I\'m going upriver to find out.'),
    ],
  },
  'the-toll-road': {
    lines: [
      say('fenna', 'The mercenaries are already leaving, Reeve. Half of them packed up overnight.'),
      say('thorn', 'Good. Now the Citadel\'s on its own.'),
    ],
  },
  'citadel-war': {
    lines: [
      say('thorn', 'Where\'s the Chancellor?'),
      say('fenna', 'Gone. Vane has another fortress, up at the dam.'),
      say('thorn', 'We can\'t take that one alone. But I can send a few people ahead tonight, to make it easier.'),
    ],
    choice: {
      id: 'strike',
      question: 'What should Thorn\'s people sabotage?',
      options: [
        { id: 'road', label: 'The supply road', effect: 'The Chancellor has no second base in the final mission.', reply: say('thorn', 'The bridge is down. No more supplies are getting through.') },
        { id: 'stores', label: 'The storehouse', effect: 'The Chancellor starts the final mission with no resources and earns 25% less.', reply: say('thorn', 'The storehouse is gone. They\'ll be short on everything.') },
      ],
    },
  },
  'night-of-horns': {
    lines: [
      say('ash', 'I never thought I\'d be happy to see a Crown banner.'),
      say('rook', 'Your riders held the line, Warchief. I couldn\'t have done it better.'),
      say('thorn', 'Vane\'s army is finished. That just leaves Dross.'),
    ],
  },
  'the-paymaster': {
    lines: [
      say('dross', 'All right, all right! You win.'),
      say('rook', 'Tell us how to get to Vane.'),
      say('dross', 'Sorry, Marshal. I never talk about the people who pay me.'),
      say('ash', 'Vane stopped paying you.'),
      say('dross', 'Good point. What do you want to know?'),
    ],
  },
  'the-chancellors-table': {
    lines: [
      say('vane', 'You fools. Do you have any idea what that water is worth?'),
      say('thorn', 'Ask the people who had to live without it.'),
      say('ash', 'What about the valley? We all paid for it.'),
      say('rook', 'Then we\'ll share it. There\'s enough water for everyone now.'),
      say('pell', 'Should I put that in writing, Marshal?'),
      say('rook', 'Yes. Three copies.'),
      say('pell', 'I\'ll get my... wait. Is that rain?'),
    ],
  },
};

/** Every string in the story, for the voice test. */
export function storyText(): string[] {
  const scenes = [...Object.values(BEFORE), ...Object.values(AFTER)];
  return [
    ...CHAPTERS.flatMap((c) => [c.title, c.blurb]),
    ...Object.values(SPEAKERS).flatMap((s) => [s.name, s.title]),
    ...scenes.flatMap((s) => [...s.lines.map((l) => l.text), ...(s.choice ? [s.choice.question, ...s.choice.options.flatMap((o) => [o.label, o.effect, o.reply.text])] : [])]),
  ];
}

/** Every choice and the options a save may hold. */
export const CHOICES: Choice[] = [...Object.values(AFTER), ...Object.values(BEFORE)].flatMap((s) => (s.choice ? [s.choice] : []));
