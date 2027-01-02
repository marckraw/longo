import { describe, expect, it } from 'vitest';
import { markPixels } from './menu-bar-mark.ts';

const SIZE = 32;
/** How solid the mark is at a place, 0 to 255, in the box of 16 it is drawn in. */
const at = (left: number | 'full', x: number, y: number): number =>
  markPixels(SIZE, left)[(y * 2 * SIZE + x * 2) * 4 + 3] ?? -1;

describe('the mark in the menu bar', () => {
  it('is a ring with nothing in the middle or the corners', () => {
    expect(at(1, 8, 3)).toBe(255);
    expect(at(1, 8, 8)).toBe(0);
    expect(at(1, 0, 0)).toBe(0);
  });

  it('has its time left from the top, clockwise, and the rest faint', () => {
    const faint = Math.round(0.35 * 255);
    // A quarter left: the right of the top is solid; the bottom and the left are not.
    expect(at(0.25, 11, 4)).toBe(255);
    expect(at(0.25, 8, 12)).toBe(faint);
    expect(at(0.25, 3, 7)).toBe(faint);
    // Three quarters left: the bottom is solid too, and the left of the top is not.
    expect(at(0.75, 8, 12)).toBe(255);
    expect(at(0.75, 4, 4)).toBe(faint);
  });

  it('is a full dot once the time is over', () => {
    expect(at('full', 8, 8)).toBe(255);
    expect(at('full', 0, 0)).toBe(0);
  });
});
