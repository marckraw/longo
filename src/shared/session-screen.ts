// Reads three facts off an agent's screen that it does not signal in any other
// way: whether a prompt is waiting for an answer, whether the last turn ended
// in an error, and whether a turn is under way. The first two are tied to how
// Claude Code draws its screen today (version 2.1, December 2026), the third
// to the line Codex (0.177) and Claude Code both keep at the foot of a turn;
// session-screen.test.ts holds screens they really drew, so a change there
// shows up as a failing test.

export interface ScreenReading {
  /** True if the bottom of the screen is a prompt waiting for an answer */
  asking: boolean;
  /** The error the last turn ended with, or '' */
  error: string;
  /** True if the foot of the screen shows a turn under way: a line that offers "esc to interrupt" */
  busy: boolean;
}

/** How many of the last lines are looked at for a prompt's line of key hints. */
const HINT_LINES = 2;
/** A horizontal rule, such as the ones above and below the box you type in. */
const RULE = /^─{10,}$/;
/**
 * A line set this far in from the left is not part of the transcript. Claude
 * Code floats hints at the right edge, just above the box you type in.
 */
const FLOATING_INDENT = 20;
/** A line of the transcript that reports a failed request: a marker glyph, then the error. */
const ERROR_LINE = /^\S\s+(?<error>API Error\b.*)$/;

/**
 * Claude Code's prompts (a permission, a question, a plan to approve, whether
 * to trust a folder) all end in a line of key hints that offers "esc to cancel".
 */
function isAsking(lines: ReadonlyArray<string>): boolean {
  return lines
    .filter((line) => line !== '')
    .slice(-HINT_LINES)
    .some((line) => /\besc to cancel\b/i.test(line));
}

/**
 * At rest the screen ends in the box you type in, between two rules, with the
 * transcript above it. The turn failed if the last thing in the transcript is
 * an error. An error further up belongs to an earlier turn.
 */
function lastTurnError(rows: ReadonlyArray<string>): string {
  const lines = rows.map((row) => (row.search(/\S/) >= FLOATING_INDENT ? '' : row.trim()));
  const bottomRule = lines.findLastIndex((line) => RULE.test(line));
  const topRule = lines.slice(0, Math.max(bottomRule, 0)).findLastIndex((line) => RULE.test(line));
  if (topRule < 0) {
    return '';
  }
  const transcript = lines.slice(0, topRule);
  const end = transcript.findLastIndex((line) => line !== '');
  // The last block of the transcript: the lines back to the blank line before it.
  const start = transcript.slice(0, end + 1).lastIndexOf('') + 1;
  const block = transcript.slice(start, end + 1);
  const error = ERROR_LINE.exec(block[0] ?? '')?.groups?.['error'];
  if (error === undefined) {
    return '';
  }
  // A long error wraps onto the lines below it.
  return [error, ...block.slice(1)].join(' ').replaceAll(/\s+/g, ' ');
}

/** How many of the last lines are looked at for the line an agent keeps while it works. */
const WORKING_LINES = 10;
/**
 * The line an agent keeps at the foot of a turn: how long it has been going
 * and the way to stop it, as in "(7m 21s • esc to interrupt)". Codex keeps it
 * standing while it waits on a long tool and prints nothing else.
 */
const WORKING_LINE = /\(\S[^()]*\d+s\b[^()]*\besc to interrupt\)\s*$/i;

/**
 * True while a turn is under way. Only the foot of the screen counts, and only
 * a line that ends in the hint: the same words further up, or in the middle of
 * a line, are somebody quoting them.
 */
function isBusy(lines: ReadonlyArray<string>): boolean {
  return lines
    .filter((line) => line !== '')
    .slice(-WORKING_LINES)
    .some((line) => WORKING_LINE.test(line));
}

/** `lines` is the screen from top to bottom, one string per row. */
export function readScreen(lines: ReadonlyArray<string>): ScreenReading {
  const trimmed = lines.map((line) => line.trim());
  const asking = isAsking(trimmed);
  return { asking, error: asking ? '' : lastTurnError(lines), busy: !asking && isBusy(trimmed) };
}
