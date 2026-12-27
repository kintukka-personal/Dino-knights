import { describe, expect, it } from 'vitest';
import { doubleClicks } from '../src/input';

/** Clicks as [ms, x in tiles], all on one row. */
const runs = (...clicks: [number, number][]): boolean[] => {
  const twice = doubleClicks();
  return clicks.map(([t, x]) => twice(t, x * 1000, 0));
};

describe('right-clicking', () => {
  it('a double click on one spot makes units run', () => {
    expect(runs([0, 10], [200, 10.5])).toEqual([false, true]);
    expect(runs([0, 10], [200, 10], [2000, 10], [2200, 10])).toEqual([false, true, false, true]);
  });
  it('slow clicks and clicks on different spots do not', () => {
    expect(runs([0, 10], [500, 10])).toEqual([false, false]);
    expect(runs([0, 10], [200, 14])).toEqual([false, false]);
  });
  it('clicking over and over ends in an ordinary order, so units still fight', () => {
    expect(runs([0, 10], [150, 10], [300, 10], [450, 10], [600, 10]).slice(2)).toEqual([false, false, false]);
    expect(runs([0, 10], [150, 13], [300, 13.5], [450, 14])).toEqual([false, false, false, false]);
  });
});
