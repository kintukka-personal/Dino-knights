// How soon the computer expands. In a file of its own because it needs many games: battles are chaotic, and over six of them
// one unlucky base moves the share by a tenth.
import { describe, expect, it } from 'vitest';
import type { Realm } from '../src/data/defs';
import { TICK_RATE } from '../src/sim/core';
import { runMatch } from '../tools/sim/runner';

const EIGHT = 8 * 60 * TICK_RATE;

describe('expansion', () => {
  it('has a second base planted by minute 8 on warlord, and reaches a Keep by then', () => {
    let withTwo = 0;
    let sides = 0;
    for (const realm of ['crown', 'horde', 'marsh'] as Realm[]) {
      for (let seed = 1; seed <= 8; seed++) {
        // A Horde mirror often ends before minute 8 (that realm rushes), and ended games have no sample, so only live ones count.
        const s = runMatch({ seed, realms: [realm, realm], maxTicks: EIGHT + 1, sampleAt: [EIGHT] }).samples[0];
        for (const p of s?.players ?? []) {
          sides++;
          expect(p.tier).toBeGreaterThanOrEqual(2);
          if (p.bases >= 2) withTwo++;
        }
      }
    }
    expect(sides).toBeGreaterThanOrEqual(24);
    expect(withTwo / sides).toBeGreaterThanOrEqual(0.8);
  }, 300000);
});
