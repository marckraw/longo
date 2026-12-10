// The terminal's own colours. xterm.js draws its text itself, so these are
// given to it as settings and not as Tailwind classes. The background and text
// match the app's tokens; the 16 ANSI colours are a first pass, not yet designed.

import type { ITheme } from '@xterm/xterm';
import type { Appearance } from '@shared/types.ts';

const dark: ITheme = {
  background: '#131519',
  foreground: '#e9ebee',
  cursor: '#e9ebee',
  cursorAccent: '#131519',
  selectionBackground: '#2f3d55',
  black: '#20242b',
  red: '#f0705f',
  green: '#5cc98b',
  yellow: '#f2b84b',
  blue: '#6aa7ff',
  magenta: '#c792ea',
  cyan: '#5fd0d8',
  white: '#c5cad3',
  brightBlack: '#6b717c',
  brightRed: '#ff8a7a',
  brightGreen: '#7be0a5',
  brightYellow: '#ffd27a',
  brightBlue: '#8fbdff',
  brightMagenta: '#dcb0f5',
  brightCyan: '#8ae4ea',
  brightWhite: '#ffffff',
};

const light: ITheme = {
  background: '#fbfbf9',
  foreground: '#1a1c20',
  cursor: '#1a1c20',
  cursorAccent: '#fbfbf9',
  selectionBackground: '#cfdcf5',
  black: '#1a1c20',
  red: '#c23b2c',
  green: '#1e7f4f',
  yellow: '#9a5b00',
  blue: '#2463d6',
  magenta: '#8a3fb8',
  cyan: '#0f7c85',
  white: '#8a8f97',
  brightBlack: '#585d66',
  brightRed: '#d9503f',
  brightGreen: '#2b9962',
  brightYellow: '#b57200',
  brightBlue: '#3b7af0',
  brightMagenta: '#a157cf',
  brightCyan: '#19949e',
  brightWhite: '#3a3d43',
};

export function terminalTheme(appearance: Appearance): ITheme {
  return appearance === 'dark' ? dark : light;
}
