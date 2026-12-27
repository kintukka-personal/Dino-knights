import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOONS, TWISTS } from '../src/data/boons';
import { DECREES } from '../src/data/decrees';
import { REALMS, UNITS } from '../src/data/defs';
import { toTouchCopy } from '../src/ui/kit/touch';
import { WAR_TIPS } from '../src/ui/screens/tips';

/** Checks the parts of docs/VOICE.md a machine can check, on every string the game shows outside the story. */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? (f.name === 'dev' ? [] : files(join(dir, f.name))) : f.name.endsWith('.ts') ? [join(dir, f.name)] : []));

const LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const source = files('src').map((file) => {
  // Comments hold apostrophes that would throw the literals out of step.
  const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
  return { file, code };
});
/** Literals that read as prose: a capital or a space, and at least one plain word. */
const prose = source.flatMap(({ file, code }) =>
  (code.match(LITERAL) ?? []).map((raw) => ({ file, text: raw.slice(1, -1).replace(/\\'/g, "'") })).filter(({ text }) => /^[A-Z][a-z]/.test(text) || /[a-z] [a-z]+ [a-z]/.test(text)));

const offenders = (bad: RegExp, list = prose) => list.filter(({ text }) => bad.test(text)).map(({ file, text }) => `${file}: ${text}`);

describe('interface copy (docs/VOICE.md)', () => {
  it('finds the strings it is meant to check', () => {
    expect(prose.length).toBeGreaterThan(500);
    expect(prose.some((p) => p.text.startsWith('Only infiltrators can capture'))).toBe(true);
  });

  it('uses American spelling', () => {
    // `licence` as an object key is code, so only prose is checked.
    expect(offenders(/\b(?:defences?|centred?|(?:re)?colours?|armour(?:ed)?|grey|licences|favour\w*|travell\w+|north-(?:east|west)|south-(?:east|west))\b/i)).toEqual([]);
  });

  it('uses one name for each thing', () => {
    expect(offenders(/\b(?:pop cap|population cap|warbands?|harvests?|food|the match|this match|damage matrix)\b/i)).toEqual([]);
  });

  it('names Conquest battles and hardcore mode the way players would', () => {
    // "Win a place" and "places won" came from the code. Nobody says that.
    expect(offenders(/\b(?:lasting loss\w*|(?:win|won|hold|open|choose|take)s? (?:a|this|the) place|places? (?:won|next to)|later places)\b/i)).toEqual([]);
  });

  it('says occupy, never plant', () => {
    expect(offenders(/\b(?:plant (?:a|an|the|your|it|here|there|another|land)|planted (?:enemy|base)|planting (?:takes|or)|(?:finish|isn't|already) plant\w*)\b/i)).toEqual([]);
  });

  it('avoids stiff wording and vague errors', () => {
    expect(offenders(/\b(?:cannot|could not|none of those|under way|is not valid|invalid|an error occurred)\b/i)).toEqual([]);
  });

  it('gives every button two to four words, apart from the familiar ones', () => {
    // Go somewhere the player already knows by name, or step back.
    const familiar = new Set(['Settings', 'Controls', 'Back', 'Close']);
    const labels = source.flatMap(({ file, code }) => [...code.matchAll(/\bButton\(\{\s*(?:variant: '\w+',\s*)?(?:icon: '\w+',\s*)?label: ([^\n]*?)(?:,\s*(?:icon|variant|onClick|size|class|hotkey|sound)\b|,?\n)/g)]
      .flatMap((m) => ((m[1] as string).match(LITERAL) ?? []).map((raw) => ({ file, text: raw.slice(1, -1) }))));
    expect(labels.length).toBeGreaterThan(15);
    const wrong = labels.filter(({ text }) => {
      const words = text.replace(/\$\{.*\}/, '').trim().split(/\s+/).length;
      return !familiar.has(text) && (words < 2 || words > 4);
    });
    expect(wrong).toEqual([]);
  });

  it('has no slogans or opening questions in descriptions and tips', () => {
    const told = [...Object.values(REALMS).flatMap((r) => [r.tagline, r.playstyle, ...r.perks.map((p) => p.desc)]), ...Object.values(UNITS).flatMap((u) => [u.blurb, ...u.traits.map((t) => t.desc)]), ...[DECREES, BOONS, TWISTS].flatMap((set) => Object.values(set).map((d) => d.desc)), ...WAR_TIPS];
    for (const x of told) {
      expect(x, x).not.toMatch(/[!?]/);
      expect(x, x).toMatch(/\.$/);
      expect(x, x).not.toMatch(/^[+\d]/);
    }
  });

  it('leaves no mouse or keyboard wording in touch hints', () => {
    expect(toTouchCopy('Paused. You can still give orders. Press B to resume.')).toBe('Paused. You can still give orders. Tap play to resume.');
  });
});
