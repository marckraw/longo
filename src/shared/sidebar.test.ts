import { describe, expect, it } from 'vitest';
import { fitSidebarWidth, SIDEBAR } from './sidebar.ts';

describe('fitSidebarWidth', () => {
  it('leaves a width in range alone, as a whole number', () => {
    expect(fitSidebarWidth(304)).toBe(304);
    expect(fitSidebarWidth(351.6)).toBe(352);
  });

  it('stops at the narrowest and the widest', () => {
    expect(fitSidebarWidth(40)).toBe(SIDEBAR.narrowest);
    expect(fitSidebarWidth(-10)).toBe(SIDEBAR.narrowest);
    expect(fitSidebarWidth(2000)).toBe(SIDEBAR.widest);
  });

  it('falls back to the usual width for something that is not a number', () => {
    expect(fitSidebarWidth(Number.NaN)).toBe(SIDEBAR.usual);
    expect(fitSidebarWidth(Number.POSITIVE_INFINITY)).toBe(SIDEBAR.usual);
  });
});
