import type { BoonId, TwistId } from '../../data/boons';
import type { ConquestRun } from '../../conquest/run';
import type { PlaceId } from '../../conquest/types';
import type { DecreeId } from '../../data/decrees';
import type { RelicId } from '../../data/relics';
import type { Realm } from '../../data/defs';
import type { AppHooks, Difficulty, GameSummary } from '../../app/config';
import type { Challenge } from '../../campaign/run';
import type { UiAudio } from '../kit/audio';
import type { ToastKind } from '../kit/toast';

export type ScreenId = 'title' | 'skirmish' | 'laststand' | 'conquest' | 'campaign' | 'codex' | 'settings' | 'credits' | 'help';

export interface MissionInfo {
  id: string;
  title: string;
  realm: Realm;
  blurb: string;
  objectives: string[];
  locked: boolean;
  completed: boolean;
  /** best result so far, 0 to 3 */
  stars: number;
  /** minutes for the time star */
  par: number;
  art: string | null;
  /** the realm's chapter this mission belongs to */
  chapter: number;
}

/** The campaign as the menu shows it. */
export interface CampaignInfo {
  chapters: { title: string; realm: Realm; blurb: string }[];
  challenge: Challenge;
  challenges: { id: Challenge; label: string; desc: string }[];
  stars: number;
  starsLeft: number;
  perks: { id: string; name: string; desc: string; cost: number; track: 'Supplies' | 'Champion' | 'Army'; owned: boolean }[];
}

/** What the player has done so far, for the title and end screens. */
export interface ProgressInfo {
  /** next mission to play, or null once the campaign is finished */
  next: string | null;
  bestWave: number;
  /** most waves beaten per realm */
  stands: Partial<Record<Realm, number>>;
  medals: number;
  /** this week's challenge */
  weekly?: { week: string; realm: Realm; twists: TwistId[]; daysLeft: number; best: { score: number; waves: number } | null };
  won: number;
  /** the collection: what the player has carried or chosen so far */
  relics: readonly RelicId[];
  decrees: readonly DecreeId[];
  quickDifficulty: Difficulty;
  /** the unfinished battle kept in this browser */
  saved?: { title: string; minutes: number } | null;
}

/** The Conquest in progress, and the ones already won. */
export interface ConquestInfo {
  run: ConquestRun | null;
  wins: Partial<Record<Realm, number>>;
  hardWins: number;
  /** the place whose battle is saved, unfinished */
  saved: PlaceId | null;
  /** restarting the battle on screen counts as a defeat */
  restartCosts: boolean;
}

/** Extra facts about a finished game that only the application knows. */
export interface GameOverExtra {
  nextMission?: string;
  /** a lost mission that can be tried again on Easy */
  easier?: boolean;
  /** a new best Last Stand */
  record?: boolean;
  isReplay?: boolean;
  /** how this battle left the Conquest. `next` names the stage it opened. */
  conquest?: { status: 'active' | 'won' | 'lost'; reward: boolean; lasting: boolean; lost: number; defeatsLeft: number; next?: string };
  /** medals this Last Stand won, and the boons they unlocked */
  medals?: string[];
  unlocked?: BoonId[];
  /** the weekly score just made, and the best one this week */
  weekly?: { score: number; best: number };
}

/** Matches docs/CONTRACTS.md. `audio` is typed structurally so the shell never imports src/audio. */
export interface ShellServices {
  audio: UiAudio;
  portraitFor(unitId: string, realm: Realm): string | null;
  spriteFor(unitId: string, realm: Realm): string | null;
  artFor(name: string): string | null;
  missions: MissionInfo[];
  progress: ProgressInfo;
  campaign: CampaignInfo;
  conquest: ConquestInfo;
  /** optional: base art per tier (1..4); the codex falls back to the Siege Corps sprite */
  tierSpriteFor?(tier: number, realm: Realm): string | null;
}

export interface ScreenContext {
  hooks: AppHooks;
  services: ShellServices;
  go(screen: ScreenId): void;
  back(): void;
  toast(message: string, kind?: ToastKind): void;
  /** re-theme the page and backdrop; null returns to the default realm */
  setRealm(realm: Realm): void;
}

export interface ScreenInstance {
  el: HTMLElement;
  /** `from` is where Back will lead */
  onShow?(from?: 'title' | 'pause'): void;
  onHide?(): void;
  /** draw again while on screen, after the application changed something */
  refresh?(): void;
}

export type { GameSummary };
