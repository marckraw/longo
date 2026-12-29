// The terminal's font size: one for every terminal, in points. Only the
// terminal has it; the sidebar, the bars and the dialogs keep theirs.

export const FONT_SIZE = {
  smallest: 9,
  /** The size it has until you change it */
  usual: 13,
  largest: 24,
} as const;

/** What Bigger Text, Smaller Text and Normal Text Size ask for. */
export const FONT_SIZE_CHANGES = ['bigger', 'smaller', 'usual'] as const;
export type FontSizeChange = (typeof FONT_SIZE_CHANGES)[number];

/** A size the terminal can have: a whole number between the smallest and the largest. */
export function fitFontSize(size: number): number {
  if (!Number.isFinite(size)) {
    return FONT_SIZE.usual;
  }
  return Math.min(FONT_SIZE.largest, Math.max(FONT_SIZE.smallest, Math.round(size)));
}

/** The size after a change: one point bigger or smaller, stopping at either end, or the usual size. */
export function changeFontSize(size: number, change: FontSizeChange): number {
  switch (change) {
    case 'bigger':
      return fitFontSize(fitFontSize(size) + 1);
    case 'smaller':
      return fitFontSize(fitFontSize(size) - 1);
    case 'usual':
      return FONT_SIZE.usual;
  }
}
