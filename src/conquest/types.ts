import type { DecreeId } from '../data/decrees';
import type { RelicId } from '../data/relics';
import type { RivalId } from '../data/rivals';

export type PlaceId = 'redmill' | 'quarry' | 'gallow' | 'saltmarket' | 'drowned' | 'stonebridge' | 'cinder' | 'caves' | 'ironfield' | 'blackspire';

/** Assault: destroy their bases. Hold: beat a few waves. Camps: clear them in time. Boss: the last assault. */
export type BattleKind = 'assault' | 'hold' | 'camps' | 'boss';

/** One battle of a Conquest. Part of GameConfig, so a restart, a replay or a save starts from the same world. */
export interface ConquestBattle {
  place: PlaceId;
  kind: BattleKind;
  rival?: RivalId;
  /** the company, unit by unit */
  army: string[];
  decrees: DecreeId[];
  relics: RelicId[];
  level: number;
  /** feed and iron on top of the usual start */
  purse: { feed: number; iron: number };
  /** units of the company that die stay dead */
  lasting: boolean;
}
