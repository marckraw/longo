// The terminal's own colours. xterm.js draws its text itself, so these are
// given to it as settings and not as Tailwind classes. Every one is a token in
// tokens.json: the background is surface/terminal, the text and cursor are ink,
// and the 16 colours and the selection are the terminal group, designed in puls.
// `pnpm tokens` writes them out as plain values in terminal-colours.ts.

import type { ITheme } from '@xterm/xterm';
import type { Appearance } from '@shared/types.ts';
import { terminalColours } from './terminal-colours.ts';

function theme(colours: (typeof terminalColours)[Appearance]): ITheme {
  return {
    background: colours['surface-terminal'],
    foreground: colours.ink,
    cursor: colours.ink,
    cursorAccent: colours['surface-terminal'],
    selectionBackground: colours['terminal-selection'],
    black: colours['terminal-black'],
    red: colours['terminal-red'],
    green: colours['terminal-green'],
    yellow: colours['terminal-yellow'],
    blue: colours['terminal-blue'],
    magenta: colours['terminal-magenta'],
    cyan: colours['terminal-cyan'],
    white: colours['terminal-white'],
    brightBlack: colours['terminal-bright-black'],
    brightRed: colours['terminal-bright-red'],
    brightGreen: colours['terminal-bright-green'],
    brightYellow: colours['terminal-bright-yellow'],
    brightBlue: colours['terminal-bright-blue'],
    brightMagenta: colours['terminal-bright-magenta'],
    brightCyan: colours['terminal-bright-cyan'],
    brightWhite: colours['terminal-bright-white'],
  };
}

const light = theme(terminalColours.light);
const dark = theme(terminalColours.dark);

export function terminalTheme(appearance: Appearance): ITheme {
  return appearance === 'dark' ? dark : light;
}
