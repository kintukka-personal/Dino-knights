import type { DecreeId } from '../data/decrees';
import type { RelicId } from '../data/relics';
import type { RivalId } from '../data/rivals';

export type PlaceId =
  // The Borderlands
  | 'oxbridge' | 'wolfden' | 'watchtower' | 'mudflats' | 'thornwood' | 'saltcreek' | 'highgate' | 'borderkeep'
  // The Heartland
  | 'goldfields' | 'millpond' | 'ashford' | 'kingsroad' | 'beacon' | 'stables' | 'abbey' | 'highcastle'
  // Mordane's Lands
  | 'redmill' | 'quarry' | 'gallow' | 'saltmarket' | 'drowned' | 'stonebridge' | 'cinder' | 'caves' | 'ironfield' | 'blackspire';

export type Stage = 1 | 2 | 3;

/** Assault: destroy their bases. Hold: beat a few waves. Camps: clear them in time. Boss: an assault on whoever holds the stage. */
export type BattleKind = 'assault' | 'hold' | 'camps' | 'boss';

/** One battle of a Conquest. Part of GameConfig, so a restart, a replay or a save starts from the same world. */
export interface ConquestBattle {
  place: PlaceId;
  kind: BattleKind;
  rival?: RivalId;
  /** the stage it is fought in. Missing in a Conquest from before there were stages, which keeps its old strengths. */
  stage?: Stage;
  /** soldiers of a warlord who isn't here in person: the unit they use most */
  favor?: string;
  /** the company, unit by unit */
  army: string[];
  decrees: DecreeId[];
  relics: RelicId[];
  level: number;
  /** how many relics the champion can carry, when it's more than usual */
  relicSlots?: number;
  /** feed and iron on top of the usual start */
  purse: { feed: number; iron: number };
  /** units of the company that die stay dead */
  lasting: boolean;
}
