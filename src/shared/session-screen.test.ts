import { describe, expect, it } from 'vitest';
import { readScreen } from './session-screen.ts';
import {
  codexAtRestScreen,
  codexAwaitingScreen,
  failedRequestScreen,
  finishedTurnScreen,
  permissionPromptScreen,
  questionDialogScreen,
} from './session-screen.screens.ts';

describe('readScreen, on screens Claude Code really drew', () => {
  it('sees a permission prompt', () => {
    expect(readScreen(permissionPromptScreen)).toEqual({ asking: true, error: '', busy: false });
  });

  it('sees a question', () => {
    expect(readScreen(questionDialogScreen)).toEqual({ asking: true, error: '', busy: false });
  });

  it('sees nothing in a turn that finished', () => {
    expect(readScreen(finishedTurnScreen)).toEqual({ asking: false, error: '', busy: false });
  });

  it('sees the error a refused request ended with, past the hint floating above the box', () => {
    expect(failedRequestScreen.some((row) => row.trimStart().startsWith('● high'))).toBe(true);
    expect(readScreen(failedRequestScreen)).toEqual({
      asking: false,
      error: 'API Error: 400 Probe: this request was made to fail.',
      busy: false,
    });
  });
});

const RULE = '─'.repeat(80);
/** A screen at rest: the transcript, then the box you type in and the status line. */
function atRest(transcript: Array<string>): Array<string> {
  return [...transcript, '', RULE, '❯ ', RULE, '  me@mac:~/code', '  ▸▸ auto mode on'];
}

describe('readScreen', () => {
  it('only counts an error that is the last thing in the transcript', () => {
    const retried = atRest(['∷ API Error: 529 Overloaded', '', '❯ try again', '', '⏺ Done.']);
    expect(readScreen(retried).error).toBe('');
  });

  it('joins an error that wraps onto more lines', () => {
    const wrapped = atRest(['∷ API Error: 400 The request was', '  too long.']);
    expect(readScreen(wrapped).error).toBe('API Error: 400 The request was too long.');
  });

  it('does not take a reply that talks about an error for one', () => {
    const reply = atRest(['⏺ The log says "API Error: 500" twice.']);
    expect(readScreen(reply).error).toBe('');
  });

  it('sees a prompt by its line of key hints, whichever kind it is', () => {
    expect(readScreen(['Trust this folder?', '', 'Enter to confirm · Esc to cancel']).asking).toBe(
      true,
    );
    expect(readScreen(['Esc to cancel · Tab to amend', '']).asking).toBe(true);
  });

  it('only looks for the hints at the very bottom', () => {
    const reply = atRest(['⏺ Press esc to cancel the prompt.']);
    expect(readScreen(reply).asking).toBe(false);
    expect(readScreen(['esc to interrupt · ← for agents']).asking).toBe(false);
  });

  it('reads an empty screen, and one without the box, as nothing', () => {
    expect(readScreen([])).toEqual({ asking: false, error: '', busy: false });
    expect(readScreen(['∷ API Error: 400', '$ '])).toEqual({
      asking: false,
      error: '',
      busy: false,
    });
  });
});

describe('readScreen, on a turn under way', () => {
  it('sees the line Codex keeps while it waits on a long tool', () => {
    expect(readScreen(codexAwaitingScreen)).toEqual({ asking: false, error: '', busy: true });
  });

  it('sees no turn once the line is gone, whatever the transcript says about it', () => {
    expect(readScreen(codexAtRestScreen).busy).toBe(false);
  });

  it("reads Claude Code's line the same way", () => {
    expect(
      readScreen(['', '✻ Wiring the graph view… (48s, esc to interrupt)', '', '> ']).busy,
    ).toBe(true);
    expect(
      readScreen(['', '· Thinking… (1m 4s · ↓ 2.1k tokens · esc to interrupt)', '> ']).busy,
    ).toBe(true);
  });

  it('does not take words far up the screen, or in the middle of a line, for it', () => {
    const quoted = ['• It printed (7m 21s • esc to interrupt) and then went quiet.', '', '> '];
    expect(readScreen(quoted).busy).toBe(false);
    const farUp = [
      '• Working (12s • esc to interrupt)',
      ...Array.from({ length: 12 }, (_u, row) => `line ${row}`),
    ];
    expect(readScreen(farUp).busy).toBe(false);
  });

  it('gives way to a prompt, which is the more pressing thing to say', () => {
    const prompt = [
      '• Working (12s • esc to interrupt)',
      '',
      ' Do you want to proceed?',
      ' Esc to cancel · Tab to amend',
    ];
    expect(readScreen(prompt)).toEqual({ asking: true, error: '', busy: false });
  });
});
