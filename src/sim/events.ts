// Events the simulation emits for presentation (audio, particles, alerts, HUD).
// Events are NOT part of simulation state and are never hashed. The sim pushes them onto
// `world.events` during a tick; Game drains the array after each tick and hands it to listeners.
// Positions are in tiles (floats), owners are player ids. -1 is "nobody".

import type { PowerId } from '../data/champions';
import type { DecreeId } from '../data/decrees';
import type { RelicId } from '../data/relics';
import type { BoonId } from '../data/boons';

export type SimEvent =
  | { type: 'attack'; attacker: number; target: number; defId: string; owner: number; x: number; y: number; tx: number; ty: number; ranged: boolean; splash: boolean }
  | { type: 'hit'; target: number; owner: number; x: number; y: number; amount: number; killed: boolean; structure: boolean }
  | { type: 'death'; id: number; defId: string; owner: number; x: number; y: number; structure: boolean }
  | { type: 'plantStart'; id: number; owner: number; x: number; y: number }
  | { type: 'planted'; id: number; owner: number; x: number; y: number; tier: number }
  | { type: 'unplantStart'; id: number; owner: number; x: number; y: number }
  | { type: 'upgradeStart'; id: number; owner: number; tier: number }
  | { type: 'upgraded'; id: number; owner: number; x: number; y: number; tier: number }
  | { type: 'trained'; id: number; baseId: number; defId: string; owner: number; x: number; y: number }
  | { type: 'queued'; baseId: number; defId: string; owner: number }
  /** a queued order could not start, with a ready-to-show sentence */
  | { type: 'planFailed'; id: number; owner: number; reason: string }
  | { type: 'captureStart'; target: number; owner: number; x: number; y: number }
  | { type: 'captured'; target: number; from: number; to: number; x: number; y: number }
  | { type: 'harvest'; owner: number; kind: 'feed' | 'iron'; amount: number; x: number; y: number }
  | { type: 'nodeDepleted'; x: number; y: number; kind: 'feed' | 'iron' }
  | { type: 'bounty'; owner: number; feed: number; iron: number; x: number; y: number }
  | { type: 'alert'; owner: number; kind: 'base-attacked' | 'unit-attacked' | 'base-captured' | 'enemy-spotted' | 'low-pop' | 'cant-afford' | 'under-capture'; x: number; y: number }
  | { type: 'command'; owner: number; kind: 'move' | 'attackMove' | 'attack' | 'capture' | 'rally'; x: number; y: number; ids: number[] }
  | { type: 'power'; id: number; owner: number; power: PowerId; x: number; y: number }
  | { type: 'levelUp'; id: number; owner: number; level: number; x: number; y: number }
  | { type: 'rankUp'; id: number; owner: number; rank: number; x: number; y: number }
  | { type: 'championDown'; owner: number; seconds: number; x: number; y: number }
  | { type: 'championBack'; id: number; owner: number; x: number; y: number }
  /** a relic kept the champion standing through a hit that would have killed them */
  | { type: 'championSaved'; id: number; owner: number; x: number; y: number }
  | { type: 'decreeOffer'; owner: number }
  | { type: 'decree'; owner: number; decree: DecreeId }
  | { type: 'boonOffer'; owner: number }
  | { type: 'boon'; owner: number; boon: BoonId }
  /** left on the ground by a camp (owner -1) or a champion */
  | { type: 'relicDrop'; relic: RelicId; owner: number; x: number; y: number }
  | { type: 'relicTaken'; relic: RelicId; owner: number; x: number; y: number }
  /** a unit reached a relic its champion has no room for */
  | { type: 'relicFull'; relic: RelicId; owner: number }
  /** a fallen enemy got up again */
  | { type: 'risen'; id: number; owner: number; x: number; y: number }
  | { type: 'wave'; wave: number; boss: boolean; x: number; y: number }
  | { type: 'waveCleared'; wave: number }
  | { type: 'eliminated'; player: number }
  | { type: 'gameOver'; winner: number; reason: 'elimination' | 'objective' | 'resign' };

export type SimEventType = SimEvent['type'];
