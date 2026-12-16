import { describe, expect, it } from 'vitest';
import { isTerminalReply } from './terminal-replies.ts';

const ESC = '\u001B';

describe('what a terminal answers by itself', () => {
  it.each([
    ['gaining focus', `${ESC}[I`],
    ['losing focus', `${ESC}[O`],
    ['which terminal it is', `${ESC}[?1;2c`],
    ['its version', `${ESC}[>0;276;0c`],
    ['where the cursor is', `${ESC}[24;80R`],
    ['whether a mode is set', `${ESC}[?2026;2$y`],
    ['which keyboard protocol is on', `${ESC}[?0u`],
    ['that it is working', `${ESC}[0n`],
    ['the size of its window', `${ESC}[8;40;120t`],
    ['its name', `${ESC}P>|xterm.js(6.0.0)${ESC}\\`],
    ['its background colour', `${ESC}]11;rgb:1313/1515/1919${ESC}\\`],
    ['a colour, ended the other way', `${ESC}]10;rgb:e9e9/ebeb/eeee\u0007`],
    ['several answers at once', `${ESC}[?0u${ESC}[?1;2c${ESC}]11;rgb:0000/0000/0000${ESC}\\`],
  ])('is not typing: %s', (_what, data) => {
    expect(isTerminalReply(data)).toBe(true);
  });

  it.each([
    ['a letter', 'a'],
    ['Enter', '\r'],
    ['Control C', '\u0003'],
    ['Esc', ESC],
    ['an arrow key', `${ESC}[A`],
    ['Option Left', `${ESC}[1;3D`],
    ['Delete', `${ESC}[3~`],
    ['a click, for a program that asked for the mouse', `${ESC}[<0;12;7M`],
    ['pasted text', `${ESC}[200~ls -la${ESC}[201~`],
    ['an answer with typing after it', `${ESC}[?1;2cq`],
    ['nothing', ''],
  ])('is typing: %s', (_what, data) => {
    expect(isTerminalReply(data)).toBe(false);
  });
});
