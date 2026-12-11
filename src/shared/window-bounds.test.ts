import { describe, expect, it } from 'vitest';
import { fitWindowBounds } from './window-bounds.ts';
import type { Bounds } from './window-bounds.ts';

const laptop: Bounds = { x: 0, y: 25, width: 1728, height: 1092 };
const beside: Bounds = { x: 1728, y: 0, width: 2560, height: 1440 };
const smallest = { width: 760, height: 480 };

describe('fitWindowBounds', () => {
  it('opens the window where it was left', () => {
    const saved = { x: 120, y: 80, width: 1500, height: 950 };
    expect(fitWindowBounds(saved, [laptop], smallest)).toEqual(saved);
    const onSecond = { x: 2000, y: 100, width: 1800, height: 1200 };
    expect(fitWindowBounds(onSecond, [laptop, beside], smallest)).toEqual(onSecond);
  });

  it('leaves the placing to the system when nothing was saved', () => {
    expect(fitWindowBounds(null, [laptop], smallest)).toBeNull();
  });

  it('does not open the window on a screen that has gone', () => {
    const onSecond = { x: 2000, y: 100, width: 1800, height: 1200 };
    expect(fitWindowBounds(onSecond, [laptop], smallest)).toBeNull();
  });

  it('accepts a window that hangs off a screen, so long as its top can be reached', () => {
    const hanging = { x: 1400, y: 600, width: 1440, height: 900 };
    expect(fitWindowBounds(hanging, [laptop], smallest)).toEqual(hanging);
    const sliver = { x: 1700, y: 600, width: 1440, height: 900 };
    expect(fitWindowBounds(sliver, [laptop], smallest)).toBeNull();
    const above = { x: 100, y: -500, width: 1440, height: 900 };
    expect(fitWindowBounds(above, [laptop], smallest)).toBeNull();
  });

  it('never opens the window smaller than it may be, or at a place that is not a number', () => {
    expect(
      fitWindowBounds({ x: 10.4, y: 40, width: 300, height: 200 }, [laptop], smallest),
    ).toEqual({
      x: 10,
      y: 40,
      width: 760,
      height: 480,
    });
    expect(
      fitWindowBounds({ x: Number.NaN, y: 0, width: 900, height: 600 }, [laptop], smallest),
    ).toBeNull();
  });
});
