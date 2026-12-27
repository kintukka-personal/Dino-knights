import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import index from '../src/data/assetIndex.json';
import { ROSTER, UNITS, type Realm } from '../src/data/defs';

const REALM_IDS: Realm[] = ['crown', 'horde', 'marsh'];
const spritesDir = join(__dirname, '../assets/sprites/final');

describe('asset index', () => {
  it('has a sprite for every unit in every realm that trains it, and files exist on disk', () => {
    const units = index.units as Record<string, Record<string, string>>;
    expect(Object.keys(units).filter((id) => !UNITS[id])).toEqual([]);
    for (const realm of REALM_IDS) {
      for (const id of [...ROSTER[realm], 'champion']) {
        const file = units[id]?.[realm];
        expect(file, `${id}/${realm}`).toBeTruthy();
        expect(existsSync(join(spritesDir, file!)), file).toBe(true);
      }
    }
  });
  it('has four base tiers per realm', () => {
    const tiers = index.tiers as Record<string, Record<string, string>>;
    for (const realm of REALM_IDS) {
      for (const t of ['1', '2', '3', '4']) {
        expect(tiers[realm]?.[t], `${realm} tier ${t}`).toBeTruthy();
        expect(existsSync(join(spritesDir, tiers[realm]![t]!))).toBe(true);
      }
    }
  });
});
