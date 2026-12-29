// The rules the terminal's colours were designed to, on the "Terminal colours"
// page in puls, and a check that the theme is what tokens.json says.

import type { ITheme } from '@xterm/xterm';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Appearance } from '@shared/types.ts';
import tokens from '../../../../tokens.json';
import { terminalTheme } from './terminal-theme.ts';

/** The contrast between two #rrggbb colours as WCAG measures it, from 1 to 21. */
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function luminance(hex: string): number {
  const channel = (at: number): number => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

const appearances: Array<Appearance> = ['light', 'dark'];

/** The six colours with a hue, each with its bright one. */
const hues = [
  ['red', 'brightRed'],
  ['green', 'brightGreen'],
  ['yellow', 'brightYellow'],
  ['blue', 'brightBlue'],
  ['magenta', 'brightMagenta'],
  ['cyan', 'brightCyan'],
] as const;
const greys = ['black', 'white', 'brightBlack', 'brightWhite'] as const;
const sixteen = [...hues.flat(), ...greys];
type Ansi = (typeof sixteen)[number];

/** One colour of the theme xterm.js is given. */
function colour(appearance: Appearance, key: keyof ITheme): string {
  const value = terminalTheme(appearance)[key];
  if (typeof value !== 'string') {
    throw new Error(`The ${appearance} terminal theme has no ${key}`);
  }
  return value;
}

const tokenGroup = z.record(z.string(), z.unknown());
const colourToken = z.object({ $value: z.object({ hex: z.string() }) });

/** A colour in tokens.json by its path, such as state/failed. */
function token(appearance: Appearance, path: string): string {
  let node: unknown = tokens[appearance];
  for (const step of path.split('/')) {
    node = tokenGroup.parse(node)[step];
  }
  return colourToken.parse(node).$value.hex;
}

/** How much a colour of the theme stands out on the terminal's background. */
const strength = (appearance: Appearance, key: Ansi): number =>
  contrast(colour(appearance, key), colour(appearance, 'background'));

describe('contrast', () => {
  it('is measured as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
    expect(contrast('#2463d6', '#2463d6')).toBe(1);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });
});

describe.each(appearances)('the terminal colours in %s', (appearance) => {
  it('are the tokens: background and text from the app, the rest from the terminal group', () => {
    expect(colour(appearance, 'background')).toBe(token(appearance, 'surface/terminal'));
    expect(colour(appearance, 'foreground')).toBe(token(appearance, 'ink'));
    expect(colour(appearance, 'cursor')).toBe(token(appearance, 'ink'));
    expect(colour(appearance, 'cursorAccent')).toBe(token(appearance, 'surface/terminal'));
    expect(colour(appearance, 'selectionBackground')).toBe(token(appearance, 'terminal/selection'));
    for (const key of sixteen) {
      const name = key.replace(/[A-Z]/, (letter) => `-${letter.toLowerCase()}`);
      expect(colour(appearance, key), key).toBe(token(appearance, `terminal/${name}`));
    }
  });

  it('all read at a contrast of 4.5 on the background, but black on dark', () => {
    for (const key of sixteen) {
      if (appearance === 'dark' && key === 'black') {
        continue;
      }
      expect(strength(appearance, key), key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('make each bright colour stand out more than its normal one', () => {
    for (const [key, bright] of hues) {
      expect(strength(appearance, bright), bright).toBeGreaterThan(strength(appearance, key));
    }
  });

  it('climb from bright black to white to bright white', () => {
    expect(strength(appearance, 'brightBlack')).toBeLessThan(strength(appearance, 'white'));
    expect(strength(appearance, 'white')).toBeLessThan(strength(appearance, 'brightWhite'));
  });

  it('give red, green, yellow and blue the colours of failed, done, needs you and working', () => {
    expect(colour(appearance, 'red')).toBe(token(appearance, 'state/failed'));
    expect(colour(appearance, 'green')).toBe(token(appearance, 'state/done'));
    expect(colour(appearance, 'yellow')).toBe(token(appearance, 'state/needs-you'));
    expect(colour(appearance, 'blue')).toBe(token(appearance, 'state/working'));
  });
});
