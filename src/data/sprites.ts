import assetIndex from './assetIndex.json';
import type { Realm } from './defs';

const units = assetIndex.units as Record<string, Partial<Record<Realm, string>>>;

/** A unit's sprite in a realm's colors. A unit that only one realm trains keeps its own colors wherever it turns up. */
export const spriteFile = (unit: string, realm: Realm): string | null => {
  const files = units[unit];
  return files?.[realm] ?? Object.values(files ?? {})[0] ?? null;
};
