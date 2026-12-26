// The story: who is speaking, how the missions fall into chapters, what is said before and after each one, and the choices
// that change a later mission. Everything a player reads follows docs/VOICE.md.
import type { Realm } from '../data/defs';
import type { Line, SpeakerId } from './types';

export interface Speaker {
  name: string;
  title: string;
  realm: Realm;
  /** which picture stands for them */
  face: { kind: 'portrait' | 'sprite'; unit: string } | { kind: 'base'; tier: number };
  /** which side of the screen they speak from */
  side: 'left' | 'right';
}

export const SPEAKERS: Record<SpeakerId, Speaker> = {
  rook: { name: 'Marshal Rook', title: 'Marshal of the Crown', realm: 'crown', face: { kind: 'portrait', unit: 'champion' }, side: 'left' },
  ash: { name: 'Warchief Ash', title: 'Warchief of the Horde', realm: 'horde', face: { kind: 'portrait', unit: 'champion' }, side: 'left' },
  thorn: { name: 'Reeve Thorn', title: 'Reeve of the Marsh', realm: 'marsh', face: { kind: 'portrait', unit: 'champion' }, side: 'left' },
  pell: { name: 'Quartermaster Pell', title: 'Keeps the ledger', realm: 'crown', face: { kind: 'base', tier: 1 }, side: 'right' },
  vane: { name: 'Chancellor Vane', title: 'Treasurer to the Crown', realm: 'crown', face: { kind: 'base', tier: 4 }, side: 'right' },
  dross: { name: 'Captain Dross', title: 'Available for hire', realm: 'horde', face: { kind: 'sprite', unit: 'breacher' }, side: 'right' },
};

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
  { id: 'quiet-valley', title: 'The Quiet Valley', realm: 'crown', blurb: 'A dry year. Marshal Rook is sent to plant a flag in a valley that everyone agrees is empty.', missions: ['first-roots', 'hold-the-line', 'the-long-road'] },
  { id: 'someone-elses-walls', title: 'Someone Else\'s Walls', realm: 'horde', blurb: 'Warchief Ash paid for that valley in cattle, and would like to speak to whoever sold it.', missions: ['the-raid', 'the-hunt', 'a-loud-night'] },
  { id: 'wet-roads', title: 'Wet Roads', realm: 'marsh', blurb: 'The rivers are going down. Reeve Thorn goes upstream to find out who is holding them.', missions: ['three-wells', 'the-toll-road', 'citadel-war'] },
  { id: 'the-same-side', title: 'The Same Side', realm: 'crown', blurb: 'Three armies, one enemy, and nobody quite ready to share a tent.', missions: ['night-of-horns', 'the-paymaster', 'the-chancellors-table'] },
];

export const chapterOf = (missionId: string): number => CHAPTERS.findIndex((c) => c.missions.includes(missionId));

const say = (who: SpeakerId, text: string): Line => ({ who, text });

export const BEFORE: Record<string, Scene> = {
  'first-roots': {
    lines: [
      say('pell', 'It did not rain in spring. By midsummer three realms were looking at the same green valley.'),
      say('vane', 'Marshal. The valley is empty. Plant a base there before somebody else has the same thought.'),
      say('rook', 'If it is empty, why does the map say "mercenary camp"?'),
      say('vane', 'It is mostly empty.'),
      say('pell', 'I packed two weeks of feed, Marshal. I hope you like the place.'),
    ],
  },
  'hold-the-line': {
    lines: [
      say('pell', 'The mercenaries kept their contract in a tin box. Signed, sealed, paid three months ahead.'),
      say('rook', 'Paid by whom?'),
      say('pell', 'The seal is ours.'),
      say('rook', 'Then somebody at home knew they were here. Write to the Chancellor and ask who.'),
      say('pell', 'It will have to wait. There is dust on the north road, and it has drums in it.'),
    ],
  },
  'the-long-road': {
    lines: [
      say('vane', 'Well held, Marshal. Now leave. Take the Siege Corps to Fenwick Ford and plant it there.'),
      say('rook', 'We bled for this valley all night.'),
      say('vane', 'And I am grateful. The ford has a garrison and a clear road. You will be there by supper.'),
      say('pell', 'The letter was written yesterday, Marshal. Before the attack.'),
      say('rook', 'Pack up. Keep the Guards close. I do not like being thanked in advance.'),
    ],
  },
  'the-raid': {
    lines: [
      say('ash', 'Four hundred head of cattle. That is what the Horde paid for the valley. The seller had a very nice seal.'),
      say('ash', 'We arrive, and there is a Crown fortress standing on it, and a Marshal who has never heard of us.'),
      say('ash', 'And while we were busy with that one, they planted another on our winter grazing.'),
      say('pell', 'I should say that I kept the ledgers for both sides later on. The Warchief\'s has teeth marks.'),
      say('ash', 'Do not burn it. I want to read what is inside.'),
    ],
  },
  'the-hunt': {
    lines: [
      say('ash', 'There was a map in that outpost. Every well for a week\'s ride, and a price next to each one.'),
      say('ash', 'Our wells. With mercenaries sitting on them, eating our cattle.'),
      say('dross', 'Captain Dross, at your service. Or at someone\'s. These wells are closed for the season, Warchief.'),
      say('ash', 'Who closed them?'),
      say('dross', 'A client. I never discuss clients. I barely discuss the weather, and look at it.'),
    ],
  },
  'a-loud-night': {
    lines: [
      say('dross', 'You have been hard on my camps. So I collected your scouts, and sold them to the Crown. Nothing personal.'),
      say('ash', 'How many?'),
      say('dross', 'All of them, I think. They are in pens past the ridge. It is a good price, for riders.'),
      say('ash', 'We go tonight. No fortress: it takes a morning to turn one round. Six of us, and whoever we find.'),
    ],
  },
  'three-wells': {
    lines: [
      say('thorn', 'The Marsh measures time in water. This year the marks on the post stop halfway down.'),
      say('thorn', 'Now there are riders on the three wells above the reed line. Red banners. New ones, still creased from the box.'),
      say('pell', 'Warchief Ash sent word, Reeve. They are not Horde. They are wearing it.'),
      say('thorn', 'Then I need not be polite. Fill the barrels first. We will be angry afterwards, when we are not thirsty.'),
    ],
  },
  'the-toll-road': {
    lines: [
      say('thorn', 'I followed the riverbed uphill. There is a dam. It is behind a Crown Citadel, and it is new.'),
      say('pell', 'A dam takes stone, and stone takes money. The Chancellor pays by wagon, every tenth day, on the toll road.'),
      say('thorn', 'And the mercenaries?'),
      say('pell', 'Same wagons. Stop the wagons and I give Captain Dross a week before the shouting starts.'),
      say('thorn', 'The toll road crosses the bog. What a pity about the state of it.'),
    ],
  },
  'citadel-war': {
    lines: [
      say('rook', 'Reeve Thorn. I will not stand in your way. I have read the ledger. I will not fight my own people either.'),
      say('thorn', 'I did not ask you to, Marshal. Only to be slow with the reinforcements.'),
      say('rook', 'I have been called slow my whole life. I believe I can manage it.'),
      say('thorn', 'Then it is one Citadel, one garrison, and a great deal of water that would like to come home.'),
    ],
  },
  'night-of-horns': {
    lines: [
      say('pell', 'They met at Ash\'s camp, at one table. I counted eleven knives and one loaf of bread.'),
      say('rook', 'The Chancellor sold the same valley to all three of us, and let us do the rest.'),
      say('thorn', 'Fewer armies, more water. It is tidy. I would admire it from further away.'),
      say('ash', 'So we stop fighting each other, and then what?'),
      say('pell', 'Then the Chancellor sends everything there is, Warchief. Tonight. I have seen the feed orders.'),
      say('ash', 'Here?'),
      say('rook', 'Here. Have you ever defended a wall?'),
      say('ash', 'I have been on the other side of a great many.'),
    ],
  },
  'the-paymaster': {
    lines: [
      say('pell', 'No wages for three weeks. Half of Dross\'s people have gone home. The other half are waiting by the chest.'),
      say('rook', 'And the Captain?'),
      say('pell', 'Sitting on the only road to the dam, telling everyone that the money is coming.'),
      say('ash', 'Let me go.'),
      say('rook', 'You would kill the one person who knows where the Chancellor sleeps. I will knock first.'),
      say('ash', 'I have never understood knocking.'),
    ],
  },
  'the-chancellors-table': {
    lines: [
      say('dross', 'There is a Fortress above the dam. Good walls, good cellar. The Chancellor has not left it since spring.'),
      say('rook', 'We go together. One of us leads, and the others come when they are called.'),
      say('thorn', 'And who leads?'),
      say('pell', 'They all looked at me. I keep the ledger. I do not start wars, I only count them.'),
    ],
    choice: {
      id: 'leader',
      question: 'Who leads the assault on the dam?',
      options: [
        { id: 'crown', label: 'Marshal Rook', effect: 'Play as the Crown: sturdy bases and strong defences.', reply: say('rook', 'My Chancellor. My door to break.') },
        { id: 'horde', label: 'Warchief Ash', effect: 'Play as the Horde: fast, cheap units and plunder from every kill.', reply: say('ash', 'Finally. Nobody is to knock.') },
        { id: 'marsh', label: 'Reeve Thorn', effect: 'Play as the Marsh: richer harvests, and land units that wade through water.', reply: say('thorn', 'It is our river. We will fetch it ourselves.') },
      ],
    },
  },
};

export const AFTER: Record<string, Scene> = {
  'first-roots': {
    lines: [
      say('rook', 'Three of them, and they fought as if they owned the ground.'),
      say('pell', 'They had a tin box, Marshal. Locked. I will find a hammer.'),
    ],
  },
  'hold-the-line': {
    lines: [
      say('rook', 'They kept shouting that we were standing on their valley.'),
      say('pell', 'The captured riders say the Horde bought it in spring. With cattle. They have a receipt.'),
      say('rook', 'Nobody sells an empty valley twice by accident. What do we do with the riders?'),
    ],
    choice: {
      id: 'riders',
      question: 'Three captured Horde riders are waiting in the yard.',
      options: [
        { id: 'free', label: 'Send them home', effect: 'They will remember it. Three Tyrant Riders join the defence in Night of Horns.', reply: say('pell', 'They left without a word. One of them came back to return a spoon.') },
        { id: 'keep', label: 'Keep their mounts', effect: 'Three extra Flankers walk with you on The Long Road, the next mission.', reply: say('pell', 'Three fast raptors, one careful owner each. They bite everyone equally.') },
      ],
    },
  },
  'the-long-road': {
    lines: [
      say('rook', 'No garrison. No stores. Riders who knew the road better than we did.'),
      say('pell', 'If we had been slower, Marshal, there would be nobody left asking about tin boxes.'),
      say('rook', 'Stop my letters to the Chancellor. From today we write things down and keep them.'),
    ],
  },
  'the-raid': {
    lines: [
      say('ash', 'Well? What does the Crown keep in its walls?'),
      say('pell', 'Maps, Warchief. Of wells. Someone has been shopping.'),
    ],
  },
  'the-hunt': {
    lines: [
      say('ash', 'The wells are open. Water the herd, and send the scouts out to find this Captain Dross.'),
      say('pell', 'The scouts went out that evening. By morning none of them had come back.'),
    ],
  },
  'a-loud-night': {
    lines: [
      say('ash', 'One of the prisoners is a Crown officer. Commanded a garrison at some ford, until a letter came.'),
      say('pell', 'And carried a ledger out under their coat. Every payment to Dross. Every sale of the valley. Three buyers.'),
      say('ash', 'The Marsh too? They sold it to all of us?'),
      say('pell', 'There is one copy, and time to send it to one friend.'),
    ],
    choice: {
      id: 'ledger',
      question: 'Who should have the Chancellor\'s ledger first?',
      options: [
        { id: 'thorn', label: 'Reeve Thorn', effect: 'The Marsh prepares. Start Three Wells, the next mission, with 400 more feed and 300 more iron.', reply: say('thorn', 'A Horde rider brought me a book. The year is full of surprises.') },
        { id: 'rook', label: 'Marshal Rook', effect: 'The Crown quietly empties one of Dross\'s camps before The Paymaster.', reply: say('rook', 'So it was all written down. Of course it was. We are the Crown.') },
      ],
    },
  },
  'three-wells': {
    lines: [
      say('thorn', 'Two spears deep when I was young. Today, one. Wells do not do that by themselves.'),
      say('thorn', 'I am going upstream. If I am not back by the new moon, start without me.'),
    ],
  },
  'the-toll-road': {
    lines: [
      say('pell', 'Captain Dross has written to the Chancellor. I have a copy. It is mostly one word.'),
      say('thorn', 'Good. Now the Citadel, while its friends are arguing about money.'),
    ],
  },
  'citadel-war': {
    lines: [
      say('thorn', 'The Citadel was empty at the top. The best chair was still warm.'),
      say('pell', 'The Chancellor has a second house, above the dam. Naturally.'),
      say('thorn', 'I have a night, and a few quiet people. What should they break?'),
    ],
    choice: {
      id: 'strike',
      question: 'Thorn can sabotage one thing before the last battle.',
      options: [
        { id: 'road', label: 'Wash out the supply road', effect: 'The Chancellor loses the second base in the final mission.', reply: say('thorn', 'The road is a pond now. It has ducks.') },
        { id: 'stores', label: 'Spoil the stores', effect: 'The Chancellor starts the final mission with nothing saved and a quarter less income.', reply: say('thorn', 'The grain is wet, the iron is rusting, and nobody saw a thing.') },
      ],
    },
  },
  'night-of-horns': {
    lines: [
      say('ash', 'I see it now. You stand still, and they get tired. It is a coward\'s trick, and it is very good.'),
      say('rook', 'I will have that carved over a gate.'),
      say('thorn', 'They will not come again. There is nobody left to send, except the ones who are not being paid.'),
    ],
  },
  'the-paymaster': {
    lines: [
      say('dross', 'You win. Four contracts, one defeat. It is still a respectable average.'),
      say('rook', 'Where is the Chancellor, Captain?'),
      say('dross', 'I never discuss clients.'),
      say('dross', 'Former clients, however, I can discuss all day.'),
    ],
  },
  'the-chancellors-table': {
    lines: [
      say('vane', 'You cannot simply open it. Do you know what that water is worth?'),
      say('thorn', 'Yes.'),
      say('ash', 'And the valley? Whose is it?'),
      say('rook', 'We have three receipts. I suggest we honour all of them.'),
      say('pell', 'So the Crown keeps the walls mended, the Horde keeps the grass short, and the Marsh keeps the river honest.'),
      say('pell', 'The Chancellor keeps my ledger now, under supervision. It is very neat work.'),
      say('pell', 'It rained on the ninth. I wrote that down as well.'),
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
