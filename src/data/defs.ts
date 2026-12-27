// Data-driven game content. Adding a unit means adding an entry here (and art in assets/).
// Numbers are first-pass and are tuned with headless AI-vs-AI runs (tools/balance).
// Copy in this file follows docs/VOICE.md: plain, specific, no hype.

export type Realm = 'crown' | 'horde' | 'marsh';
export type Layer = 'land' | 'amphibious' | 'air';
export type ArmorType = 'light' | 'medium' | 'heavy' | 'structure';
export type DamageType = 'slash' | 'pierce' | 'crush' | 'blast';

/** What a unit is for. Every realm has one unit of each class, plus a `special` that nobody else has. */
export type UnitClass = 'raider' | 'defender' | 'heavy' | 'infiltrator' | 'ranger' | 'artillery' | 'breaker' | 'special' | 'scout' | 'carrier' | 'hero';

export interface Cost {
  feed: number;
  iron: number;
}

export interface Trait {
  id: string;
  name: string;
  desc: string;
}

export interface UnitDef {
  id: string;
  name: string;
  dino: string;
  cls: UnitClass;
  role: string;
  /** one plain sentence for the codex and tooltips */
  blurb: string;
  layer: Layer;
  hp: number;
  /** tiles per second */
  speed: number;
  /** sight radius in tiles (fog of war) */
  sight: number;
  /** how many tiles wide the sprite is drawn */
  drawTiles: number;
  /** collision radius in tiles */
  radius: number;
  cost: Cost;
  /** seconds to train */
  buildTime: number;
  /** base tier required to train this unit */
  minTier: 1 | 2 | 3 | 4;
  /** population used */
  pop: number;
  armor: ArmorType;
  attack: {
    damage: number;
    damageType: DamageType;
    /** tiles */
    range: number;
    /** seconds */
    cooldown: number;
    /** artillery cannot fire inside this many tiles */
    minRange?: number;
    /** blast radius in tiles */
    splash?: number;
    canHitAir: boolean;
  } | null;
  traits: Trait[];
  isCarrier?: boolean;
  /** the one hero per side; never trained */
  isChampion?: boolean;
  /** label for small buttons, when the full name does not fit */
  short?: string;
}

export interface RealmDef {
  id: Realm;
  name: string;
  tagline: string;
  playstyle: string;
  color: number;
  perks: Trait[];
  /** multiplier on base structure HP */
  baseHpMult: number;
  /** multiplier on base defence damage */
  baseDefMult: number;
  /** multiplier on unit training time */
  trainTimeMult: number;
  /** fraction of a killed unit's cost returned to the killer as feed */
  plunder: number;
  /** land units may wade through water at reduced speed */
  wadeLandUnits: boolean;
  /** multiplier on resources harvested by planted bases */
  harvestMult: number;
  /** multiplier on unit costs */
  costMult: number;
}

export const REALMS: Record<Realm, RealmDef> = {
  crown: {
    id: 'crown', name: 'The Crown', color: 0x3a63b8,
    tagline: 'Tougher bases, slower training.',
    playstyle: 'Slow but tough. Build strong bases and outlast your enemies.',
    perks: [
      { id: 'fortified', name: 'Fortified', desc: 'Bases have 20% more health and deal 15% more damage.' },
      { id: 'drilled', name: 'Drilled', desc: 'Units take 10% longer to train.' },
    ],
    baseHpMult: 1.2, baseDefMult: 1.15, trainTimeMult: 1.1, plunder: 0, wadeLandUnits: false, harvestMult: 1, costMult: 1,
  },
  horde: {
    id: 'horde', name: 'The Horde', color: 0xb23a2a,
    tagline: 'Faster training, cheaper units.',
    playstyle: 'Fast and cheap. Attack early and overwhelm your enemies with numbers.',
    perks: [
      { id: 'raiders', name: 'Raiders', desc: 'Units train 30% faster and cost 10% less.' },
      { id: 'plunder', name: 'Plunder', desc: 'Every kill earns feed worth 20% of the enemy\'s cost.' },
      { id: 'brittle', name: 'Brittle walls', desc: 'Bases have 10% less health.' },
    ],
    baseHpMult: 0.9, baseDefMult: 1, trainTimeMult: 0.7, plunder: 0.2, wadeLandUnits: false, harvestMult: 1, costMult: 0.9,
  },
  marsh: {
    id: 'marsh', name: 'The Marsh Lords', color: 0x2c8a80,
    tagline: 'Crosses water and gathers more.',
    playstyle: 'Rich and mobile. Attack across water that blocks other land units.',
    perks: [
      { id: 'fording', name: 'Fording', desc: 'Land units can wade through water at 70% speed.' },
      { id: 'deep-roots', name: 'Deep roots', desc: 'Bases gather 30% more feed and iron, and units cost 5% less.' },
    ],
    baseHpMult: 1, baseDefMult: 1, trainTimeMult: 1, plunder: 0, wadeLandUnits: true, harvestMult: 1.3, costMult: 0.95,
  },
};

export const UNITS: Record<string, UnitDef> = {
  flanker: {
    id: 'flanker', name: 'Flanker', dino: 'Raptor', cls: 'raider', role: 'Fast raider',
    blurb: 'Fast riders on feathered raptors. Good for scouting, raiding and flanking.',
    layer: 'land', hp: 190, speed: 4.6, sight: 8, drawTiles: 2.0, radius: 0.4,
    cost: { feed: 120, iron: 60 }, buildTime: 7, minTier: 1, pop: 1, armor: 'light',
    attack: { damage: 15, damageType: 'slash', range: 1.3, cooldown: 0.7, canHitAir: false },
    traits: [{ id: 'flank', name: 'Flank', desc: 'Deals 50% extra damage to a target that is fighting someone else.' }],
  },
  royal_guard: {
    id: 'royal_guard', name: 'Royal Guard', short: 'Guard', dino: 'Allosaurus', cls: 'defender', role: 'Defender',
    blurb: 'Armored lancers on allosaurs. Tough front-line fighters who are strongest when they stand still.',
    layer: 'land', hp: 480, speed: 2.6, sight: 7, drawTiles: 2.4, radius: 0.55,
    cost: { feed: 250, iron: 250 }, buildTime: 14, minTier: 1, pop: 2, armor: 'heavy',
    attack: { damage: 34, damageType: 'pierce', range: 1.8, cooldown: 1.1, canHitAir: false },
    traits: [{ id: 'brace', name: 'Brace', desc: 'Takes 30% less damage while standing still.' }],
  },
  tyrant_rider: {
    id: 'tyrant_rider', name: 'Tyrant Rider', short: 'Tyrant', dino: 'Tyrannosaurus', cls: 'heavy', role: 'Heavy cavalry',
    blurb: 'Heavy knights on tyrannosaurs. They beat almost anything on the ground but can\'t hit flyers.',
    layer: 'land', hp: 650, speed: 2.4, sight: 7, drawTiles: 2.6, radius: 0.65,
    cost: { feed: 300, iron: 200 }, buildTime: 16, minTier: 2, pop: 3, armor: 'heavy',
    attack: { damage: 60, damageType: 'crush', range: 1.6, cooldown: 1.3, canHitAir: false },
    traits: [{ id: 'charge', name: 'Charge', desc: 'The first hit after running 3 or more tiles deals 80% extra damage.' }],
  },
  shade_agent: {
    id: 'shade_agent', name: 'Shade Agents', short: 'Agents', dino: 'Velociraptor', cls: 'infiltrator', role: 'Infiltrator',
    blurb: 'Stealthy agents with trained raptors. They can capture enemy bases.',
    layer: 'land', hp: 130, speed: 3.9, sight: 7, drawTiles: 2.2, radius: 0.45,
    cost: { feed: 150, iron: 150 }, buildTime: 12, minTier: 2, pop: 2, armor: 'light',
    attack: { damage: 11, damageType: 'slash', range: 1.1, cooldown: 0.8, canHitAir: false },
    traits: [
      { id: 'cloak', name: 'Cloak', desc: 'Enemies more than 2.5 tiles away can\'t see them unless they attack or capture.' },
      { id: 'capture', name: 'Capture', desc: 'Stand next to an enemy base for a few seconds to capture it.' },
    ],
  },
  marsh_ranger: {
    id: 'marsh_ranger', name: 'Marsh Ranger', short: 'Ranger', dino: 'Plesiosaurus', cls: 'ranger', role: 'Ranger',
    blurb: 'Spear throwers on plesiosaurs. Fast in water and able to hit flyers.',
    layer: 'amphibious', hp: 270, speed: 3.4, sight: 7, drawTiles: 2.6, radius: 0.5,
    cost: { feed: 180, iron: 120 }, buildTime: 12, minTier: 2, pop: 2, armor: 'medium',
    attack: { damage: 20, damageType: 'pierce', range: 3.5, cooldown: 1.1, canHitAir: true },
    traits: [{ id: 'swimmer', name: 'Swimmer', desc: 'Moves 35% faster in water.' }],
  },
  powderback: {
    id: 'powderback', name: 'Powderback', dino: 'Ankylosaurus', cls: 'artillery', role: 'Artillery',
    blurb: 'A cannon on an ankylosaur\'s back. Powerful at long range but helpless up close.',
    layer: 'land', hp: 420, speed: 1.2, sight: 8, drawTiles: 2.6, radius: 0.7,
    cost: { feed: 350, iron: 350 }, buildTime: 22, minTier: 2, pop: 3, armor: 'medium',
    attack: { damage: 85, damageType: 'blast', range: 8, cooldown: 3.2, minRange: 2.5, splash: 1.8, canHitAir: false },
    traits: [{ id: 'siege-fire', name: 'Siege fire', desc: 'Shells hit every enemy within 1.8 tiles of the target. Can\'t hit flyers or anything closer than 2.5 tiles.' }],
  },
  siege_corps: {
    id: 'siege_corps', name: 'Siege Corps', dino: 'Brachiosaurus', cls: 'carrier', role: 'Base carrier',
    blurb: 'A brachiosaur with a fortress on its back. Occupy land with it to build a base. Lose your last one and you lose the battle.',
    layer: 'land', hp: 3000, speed: 0.9, sight: 9, drawTiles: 6.0, radius: 1.4,
    cost: { feed: 700, iron: 600 }, buildTime: 45, minTier: 2, pop: 0, armor: 'structure',
    attack: null,
    traits: [
      { id: 'plant', name: 'Occupy', desc: 'Takes 3 seconds to set up or pack up. A base gathers feed and iron, trains units and shoots at enemies.' },
    ],
    isCarrier: true,
  },
  breacher: {
    id: 'breacher', name: 'Breacher', dino: 'Triceratops', cls: 'breaker', role: 'Wall breaker',
    blurb: 'An armored triceratops built to smash bases.',
    layer: 'land', hp: 950, speed: 1.6, sight: 6, drawTiles: 2.8, radius: 0.7,
    cost: { feed: 350, iron: 300 }, buildTime: 20, minTier: 3, pop: 3, armor: 'heavy',
    attack: { damage: 70, damageType: 'crush', range: 1.4, cooldown: 2.0, canHitAir: false },
    traits: [{ id: 'ram', name: 'Ram', desc: 'Deals 150% extra damage to bases.' }],
  },
  river_reaper: {
    id: 'river_reaper', name: 'River Reaper', short: 'Reaper', dino: 'Spinosaurus', cls: 'heavy', role: 'Heavy cavalry',
    blurb: 'Heavy knights on spinosaurs. Even stronger when they fight in water.',
    layer: 'amphibious', hp: 720, speed: 2.2, sight: 7, drawTiles: 2.8, radius: 0.65,
    cost: { feed: 320, iron: 280 }, buildTime: 18, minTier: 3, pop: 3, armor: 'heavy',
    attack: { damage: 55, damageType: 'slash', range: 1.7, cooldown: 1.3, canHitAir: false },
    traits: [{ id: 'river-assault', name: 'River assault', desc: 'Deals 25% more damage while standing in water.' }],
  },
  skyback: {
    id: 'skyback', name: 'Skyback', dino: 'Pteranodon', cls: 'scout', role: 'Flying scout',
    blurb: 'Lancers on pteranodons. Only rangers, champions, bases and other Skybacks can hit them.',
    layer: 'air', hp: 160, speed: 5.2, sight: 10, drawTiles: 2.8, radius: 0.5,
    cost: { feed: 200, iron: 150 }, buildTime: 12, minTier: 3, pop: 2, armor: 'light',
    attack: { damage: 22, damageType: 'pierce', range: 1.6, cooldown: 1.0, canHitAir: true },
    traits: [{ id: 'far-sight', name: 'Far sight', desc: 'Sees 10 tiles in every direction, over any terrain.' }],
  },
  // ---- The Crown's own ----
  crossbow_rider: {
    id: 'crossbow_rider', name: 'Crossbow Rider', short: 'Crossbow', dino: 'Iguanodon', cls: 'ranger', role: 'Ranger',
    blurb: 'Knights with heavy crossbows on iguanodons. Slow to reload, but they shoot farther than any other ranger.',
    layer: 'land', hp: 280, speed: 2.6, sight: 7, drawTiles: 2.5, radius: 0.55,
    cost: { feed: 180, iron: 140 }, buildTime: 12, minTier: 2, pop: 2, armor: 'medium',
    attack: { damage: 30, damageType: 'pierce', range: 4.5, cooldown: 1.7, canHitAir: true },
    traits: [{ id: 'skyshot', name: 'Skyshot', desc: 'Deals 30% extra damage to flyers.' }],
  },
  warden: {
    id: 'warden', name: 'Warden', dino: 'Stegosaurus', cls: 'special', role: 'Protector',
    blurb: 'A royal standard on an armored stegosaur. It keeps the units around it alive.',
    layer: 'land', hp: 700, speed: 2.2, sight: 7, drawTiles: 2.8, radius: 0.7,
    cost: { feed: 280, iron: 260 }, buildTime: 18, minTier: 3, pop: 3, armor: 'heavy',
    attack: { damage: 34, damageType: 'crush', range: 1.6, cooldown: 1.4, canHitAir: false },
    traits: [{ id: 'bulwark', name: 'Bulwark', desc: 'Your other units within 4 tiles take 15% less damage. Two Wardens don\'t add up.' }],
  },
  // ---- The Horde's own ----
  ravager: {
    id: 'ravager', name: 'Ravager', dino: 'Carnotaurus', cls: 'raider', role: 'Fast raider',
    blurb: 'Axe riders on carnotaurs. They chase down anything that is already hurt.',
    layer: 'land', hp: 210, speed: 4.4, sight: 8, drawTiles: 2.2, radius: 0.42,
    cost: { feed: 130, iron: 60 }, buildTime: 7, minTier: 1, pop: 1, armor: 'light',
    attack: { damage: 17, damageType: 'slash', range: 1.3, cooldown: 0.75, canHitAir: false },
    traits: [{ id: 'finish', name: 'Finish', desc: 'Deals 50% extra damage to enemies below half health.' }],
  },
  skullcracker: {
    id: 'skullcracker', name: 'Skullcracker', short: 'Cracker', dino: 'Pachycephalosaurus', cls: 'defender', role: 'Defender',
    blurb: 'Shield bearers on thick-skulled pachycephalosaurs. Enemies they hit can\'t get away.',
    layer: 'land', hp: 450, speed: 2.8, sight: 7, drawTiles: 2.4, radius: 0.55,
    cost: { feed: 240, iron: 220 }, buildTime: 14, minTier: 1, pop: 2, armor: 'heavy',
    attack: { damage: 32, damageType: 'crush', range: 1.5, cooldown: 1.2, canHitAir: false },
    traits: [{ id: 'daze', name: 'Daze', desc: 'Every hit slows the enemy to half speed for 1 second.' }],
  },
  venom_spitter: {
    id: 'venom_spitter', name: 'Venom Spitter', short: 'Spitter', dino: 'Dilophosaurus', cls: 'ranger', role: 'Ranger',
    blurb: 'Masked riders on dilophosaurs that spit venom. The rest of your army hits harder after them.',
    layer: 'land', hp: 260, speed: 3.2, sight: 7, drawTiles: 2.3, radius: 0.5,
    cost: { feed: 180, iron: 120 }, buildTime: 12, minTier: 2, pop: 2, armor: 'medium',
    attack: { damage: 19, damageType: 'pierce', range: 3.5, cooldown: 1.1, canHitAir: true },
    traits: [{ id: 'venom', name: 'Venom', desc: 'Enemies it hits take 15% more damage for 3 seconds.' }],
  },
  gorehorn: {
    id: 'gorehorn', name: 'Gorehorn', dino: 'Styracosaurus', cls: 'breaker', role: 'Wall breaker',
    blurb: 'A styracosaur with an iron horn. A little faster than other wall breakers.',
    layer: 'land', hp: 900, speed: 1.8, sight: 6, drawTiles: 2.8, radius: 0.7,
    cost: { feed: 340, iron: 290 }, buildTime: 20, minTier: 3, pop: 3, armor: 'heavy',
    attack: { damage: 66, damageType: 'crush', range: 1.4, cooldown: 2.0, canHitAir: false },
    traits: [{ id: 'ram', name: 'Ram', desc: 'Deals 150% extra damage to bases.' }],
  },
  berserker: {
    id: 'berserker', name: 'Berserker', dino: 'Therizinosaurus', cls: 'special', role: 'Frenzied fighter',
    blurb: 'Axe fighters on therizinosaurs. The more trouble they\'re in, the faster they attack.',
    layer: 'land', hp: 560, speed: 3.0, sight: 7, drawTiles: 2.7, radius: 0.6,
    cost: { feed: 300, iron: 220 }, buildTime: 16, minTier: 3, pop: 3, armor: 'medium',
    attack: { damage: 44, damageType: 'slash', range: 1.7, cooldown: 1.0, canHitAir: false },
    traits: [{ id: 'frenzy', name: 'Frenzy', desc: 'Attacks 60% faster below half health.' }],
  },
  // ---- The Marsh Lords' own ----
  reed_runner: {
    id: 'reed_runner', name: 'Reed Runner', short: 'Runner', dino: 'Parasaurolophus', cls: 'raider', role: 'Fast raider',
    blurb: 'Scouts on parasaurolophs. They run through water as fast as over land.',
    layer: 'amphibious', hp: 210, speed: 4.8, sight: 8, drawTiles: 2.3, radius: 0.42,
    cost: { feed: 130, iron: 60 }, buildTime: 7, minTier: 1, pop: 1, armor: 'light',
    attack: { damage: 17, damageType: 'pierce', range: 1.4, cooldown: 0.75, canHitAir: false },
    traits: [{ id: 'flank', name: 'Flank', desc: 'Deals 50% extra damage to a target that is fighting someone else.' }],
  },
  shellguard: {
    id: 'shellguard', name: 'Shellguard', short: 'Shell', dino: 'Archelon', cls: 'defender', role: 'Defender',
    blurb: 'Shield bearers on giant turtles. Slow, but arrows and shells hardly hurt them.',
    layer: 'amphibious', hp: 600, speed: 2.2, sight: 7, drawTiles: 2.5, radius: 0.6,
    cost: { feed: 210, iron: 200 }, buildTime: 14, minTier: 1, pop: 2, armor: 'heavy',
    attack: { damage: 36, damageType: 'crush', range: 1.5, cooldown: 1.2, canHitAir: false },
    traits: [{ id: 'shell', name: 'Thick shell', desc: 'Takes 35% less damage from ranged attacks and bases.' }],
  },
  mist_walker: {
    id: 'mist_walker', name: 'Mist Walkers', short: 'Walkers', dino: 'Gallimimus', cls: 'infiltrator', role: 'Infiltrator',
    blurb: 'Hooded agents on gallimimus. Faster than Shade Agents but easier to kill. They can capture enemy bases.',
    layer: 'land', hp: 110, speed: 4.4, sight: 7, drawTiles: 2.4, radius: 0.45,
    cost: { feed: 150, iron: 150 }, buildTime: 12, minTier: 2, pop: 2, armor: 'light',
    attack: { damage: 11, damageType: 'slash', range: 1.1, cooldown: 0.8, canHitAir: false },
    traits: [
      { id: 'cloak', name: 'Cloak', desc: 'Enemies more than 2.5 tiles away can\'t see them unless they attack or capture.' },
      { id: 'capture', name: 'Capture', desc: 'Stand next to an enemy base for a few seconds to capture it.' },
    ],
  },
  gatecrusher: {
    id: 'gatecrusher', name: 'Gatecrusher', short: 'Crusher', dino: 'Deinosuchus', cls: 'breaker', role: 'Wall breaker',
    blurb: 'A giant crocodile that bites through walls. It can swim to bases other wall breakers can\'t reach.',
    layer: 'amphibious', hp: 950, speed: 1.5, sight: 6, drawTiles: 3.0, radius: 0.7,
    cost: { feed: 350, iron: 310 }, buildTime: 20, minTier: 3, pop: 3, armor: 'heavy',
    attack: { damage: 68, damageType: 'crush', range: 1.4, cooldown: 2.0, canHitAir: false },
    traits: [{ id: 'ram', name: 'Ram', desc: 'Deals 150% extra damage to bases.' }],
  },
  mender: {
    id: 'mender', name: 'Mender', dino: 'Maiasaura', cls: 'special', role: 'Healer',
    blurb: 'Healers on maiasaurs. Weak in a fight, but they keep an army on its feet.',
    layer: 'land', hp: 280, speed: 2.8, sight: 7, drawTiles: 2.4, radius: 0.5,
    cost: { feed: 170, iron: 110 }, buildTime: 13, minTier: 2, pop: 2, armor: 'medium',
    attack: { damage: 9, damageType: 'pierce', range: 3, cooldown: 1.2, canHitAir: true },
    traits: [{ id: 'mend', name: 'Mend', desc: 'Your other units within 4 tiles heal 6 health every second. Two Menders don\'t add up.' }],
  },
  champion: {
    id: 'champion', name: 'Champion', dino: 'Tyrannosaurus', cls: 'hero', role: 'Hero',
    blurb: 'Your hero. Levels up from nearby kills and returns to your base after falling.',
    layer: 'land', hp: 850, speed: 3.0, sight: 9, drawTiles: 3.5, radius: 0.7,
    cost: { feed: 300, iron: 200 }, buildTime: 30, minTier: 1, pop: 0, armor: 'heavy',
    attack: { damage: 46, damageType: 'slash', range: 1.7, cooldown: 1.0, canHitAir: true },
    traits: [{ id: 'hero', name: 'Hero', desc: 'Stomp, Banner and Roar unlock at levels 1, 2 and 3. Every level adds health and damage.' }],
    isChampion: true,
  },
};

/** Damage multiplier by damage type against armor type. */
export const DAMAGE_MATRIX: Record<DamageType, Record<ArmorType, number>> = {
  slash: { light: 1.25, medium: 1.0, heavy: 0.6, structure: 0.35 },
  pierce: { light: 1.1, medium: 1.0, heavy: 0.85, structure: 0.4 },
  crush: { light: 0.9, medium: 1.1, heavy: 1.15, structure: 1.4 },
  blast: { light: 0.8, medium: 1.1, heavy: 1.3, structure: 1.6 },
};

export interface TierDef {
  tier: 1 | 2 | 3 | 4;
  name: string;
  /** cost to upgrade INTO this tier (null for tier 1) */
  upgradeCost: Cost | null;
  /** seconds to upgrade into this tier */
  upgradeTime: number;
  /** tiles within which the planted base harvests resource nodes */
  buildRadius: number;
  /** resource harvested per node per second */
  income: number;
  hpMultiplier: number;
  /** population this base supports */
  popCap: number;
  /** base defence */
  defense: { damage: number; damageType: DamageType; range: number; cooldown: number; splash?: number };
  /** veteran bonus applied to units trained here */
  veteran: { hp: number; damage: number };
  blurb: string;
}

export const BASE_TIERS: TierDef[] = [
  { tier: 1, name: 'Outpost', upgradeCost: null, upgradeTime: 0, buildRadius: 6, income: 2, hpMultiplier: 1, popCap: 12,
    defense: { damage: 10, damageType: 'pierce', range: 5, cooldown: 1 }, veteran: { hp: 0, damage: 0 },
    blurb: 'A wooden platform with a few archers.' },
  { tier: 2, name: 'Keep', upgradeCost: { feed: 200, iron: 150 }, upgradeTime: 15, buildRadius: 8, income: 3, hpMultiplier: 1.5, popCap: 20,
    defense: { damage: 18, damageType: 'pierce', range: 6, cooldown: 1 }, veteran: { hp: 0, damage: 0 },
    blurb: 'A palisade and a watchtower.' },
  { tier: 3, name: 'Fortress', upgradeCost: { feed: 400, iron: 350 }, upgradeTime: 25, buildRadius: 10, income: 4, hpMultiplier: 2.2, popCap: 30,
    defense: { damage: 28, damageType: 'blast', range: 7, cooldown: 1.2, splash: 1.2 }, veteran: { hp: 0.1, damage: 0 },
    blurb: 'Stone walls and cannons. New units start 10% tougher.' },
  { tier: 4, name: 'Citadel', upgradeCost: { feed: 800, iron: 700 }, upgradeTime: 40, buildRadius: 12, income: 6, hpMultiplier: 3, popCap: 40,
    defense: { damage: 40, damageType: 'blast', range: 8, cooldown: 1.2, splash: 1.5 }, veteran: { hp: 0.2, damage: 0.1 },
    blurb: 'A castle on a living beast. New units start 20% tougher and hit 10% harder.' },
];

export const PLANT_TICKS = 60; // 3 seconds at 20 ticks/s
export const MAX_POP = 100;

export interface StartResources extends Cost {}
export const START_RESOURCES: Record<'standard' | 'rich', StartResources> = {
  standard: { feed: 400, iron: 300 },
  rich: { feed: 1200, iron: 1000 },
};

/** The ten units every realm trained before each had its own. Battles saved back then still use them. */
export const FIRST_ROSTER: readonly string[] = [
  'flanker', 'royal_guard', 'tyrant_rider', 'shade_agent', 'marsh_ranger', 'powderback',
  'breacher', 'river_reaper', 'skyback', 'siege_corps',
];

/** What each realm trains. The order is the training grid, so a hotkey trains the same class in every realm. */
export const ROSTER: Record<Realm, readonly string[]> = {
  crown: ['flanker', 'royal_guard', 'tyrant_rider', 'shade_agent', 'crossbow_rider', 'powderback', 'breacher', 'warden', 'skyback', 'siege_corps'],
  horde: ['ravager', 'skullcracker', 'tyrant_rider', 'shade_agent', 'venom_spitter', 'powderback', 'gorehorn', 'berserker', 'skyback', 'siege_corps'],
  marsh: ['reed_runner', 'shellguard', 'river_reaper', 'mist_walker', 'marsh_ranger', 'powderback', 'gatecrusher', 'mender', 'skyback', 'siege_corps'],
};

/** Every unit a player can meet, class by class in grid order. */
export const UNIT_ORDER: readonly string[] = [...new Set(FIRST_ROSTER.flatMap((_, i) => (['crown', 'horde', 'marsh'] as const).map((r) => ROSTER[r][i] as string)))];

/** The realms that train a unit. */
export const realmsOf = (id: string): Realm[] => (['crown', 'horde', 'marsh'] as const).filter((r) => ROSTER[r].includes(id));

/** The unit of the same class in another realm. A unit that realm already trains stays as it is, and so does a champion. */
export function counterpart(id: string, realm: Realm): string {
  const cls = UNITS[id]?.cls;
  if (!cls || ROSTER[realm].includes(id)) return id;
  return ROSTER[realm].find((x) => UNITS[x]?.cls === cls) ?? id;
}

export const isInfiltrator = (id: string): boolean => UNITS[id]?.cls === 'infiltrator';
export const hasTrait = (def: UnitDef, id: string): boolean => def.traits.some((t) => t.id === id);
/** A unit that reaches farther than this shoots. Anything else fights up close. */
export const MELEE = 2.2;
export const isRanged = (def: UnitDef): boolean => (def.attack?.range ?? 0) > MELEE;

/** Numbers behind the traits. */
export const TRAIT = { flank: 1.5, charge: 1.8, ram: 2.5, assault: 1.25, brace: 0.7, skyshot: 1.3, bulwark: 0.85, finish: 1.5, daze: 1, venom: 1.15, venomSeconds: 3, frenzy: 1.6, shell: 0.65, mend: 6, reach: 4 } as const;
