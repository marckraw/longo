import { describe, expect, it } from 'vitest';
import { changeFontSize, FONT_SIZE, fitFontSize } from './font-size.ts';

describe('FONT_SIZE', () => {
  it('is 13 unless changed, from 9 to 24', () => {
    expect(FONT_SIZE).toEqual({ smallest: 9, usual: 13, largest: 24 });
  });
});

describe('fitFontSize', () => {
  it('leaves a size in range alone, as a whole number', () => {
    expect(fitFontSize(13)).toBe(13);
    expect(fitFontSize(9)).toBe(9);
    expect(fitFontSize(24)).toBe(24);
    expect(fitFontSize(15.6)).toBe(16);
  });

  it('stops at the smallest and the largest', () => {
    expect(fitFontSize(4)).toBe(FONT_SIZE.smallest);
    expect(fitFontSize(-13)).toBe(FONT_SIZE.smallest);
    expect(fitFontSize(200)).toBe(FONT_SIZE.largest);
  });

  it('falls back to the usual size for something that is not a number', () => {
    expect(fitFontSize(Number.NaN)).toBe(FONT_SIZE.usual);
    expect(fitFontSize(Number.POSITIVE_INFINITY)).toBe(FONT_SIZE.usual);
  });
});

describe('changeFontSize', () => {
  it('goes one point up or down', () => {
    expect(changeFontSize(13, 'bigger')).toBe(14);
    expect(changeFontSize(13, 'smaller')).toBe(12);
  });

  it('stops at either end', () => {
    expect(changeFontSize(24, 'bigger')).toBe(24);
    expect(changeFontSize(9, 'smaller')).toBe(9);
  });

  it('goes back to the usual size from anywhere', () => {
    expect(changeFontSize(9, 'usual')).toBe(13);
    expect(changeFontSize(24, 'usual')).toBe(13);
    expect(changeFontSize(13, 'usual')).toBe(13);
  });

  it('steps from a size it can have, whatever it is given', () => {
    expect(changeFontSize(40, 'smaller')).toBe(23);
    expect(changeFontSize(2, 'bigger')).toBe(10);
    expect(changeFontSize(Number.NaN, 'bigger')).toBe(14);
  });
});
