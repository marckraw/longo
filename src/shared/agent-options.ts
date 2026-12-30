// The options an agent was started with, so it can be resumed with them. They
// are read from what macOS has on record for the program, where the quotes are
// gone: a prompt that mentions an option looks just like that option. So the
// line is read from the left, and only as far as it is understood. What comes
// after the first other word may be a prompt, and is never taken for an option.

import { shellWord } from './running-command.ts';

/** What is known of an agent's options. Any other word ends the reading. */
interface KnownOptions {
  /** Kept, and followed by a value */
  valued: ReadonlySet<string>;
  /** Kept, and stands alone */
  plain: ReadonlySet<string>;
  /** About which conversation to start with, which resuming decides anew: passed over, with its id */
  passed: ReadonlySet<string>;
}

const CLAUDE: KnownOptions = {
  valued: new Set(['--model', '--effort', '--permission-mode', '--agent', '--fallback-model']),
  plain: new Set([
    '--dangerously-skip-permissions',
    '--allow-dangerously-skip-permissions',
    '--chrome',
    '--no-chrome',
    '--ide',
  ]),
  passed: new Set(['--resume', '-r', '--continue', '-c', '--session-id', '--fork-session']),
};

const CODEX: KnownOptions = {
  valued: new Set([
    '--model',
    '-m',
    '--profile',
    '-p',
    '--sandbox',
    '-s',
    '--ask-for-approval',
    '-a',
    '--config',
    '-c',
    '--enable',
    '--disable',
  ]),
  plain: new Set([
    '--dangerously-bypass-approvals-and-sandbox',
    '--yolo',
    '--approve-for-me',
    '--search',
    '--oss',
    '--no-alt-screen',
  ]),
  passed: new Set(['resume', '--last']),
};

const KNOWN = { claude: CLAUDE, codex: CODEX };

export type ResumableAgent = keyof typeof KNOWN;

/** A name, a level, a model such as opus[1m], a setting such as effort=high: one word, no quotes. */
const VALUE = /^[\w.][\w./:@%+,=[\]-]*$/;
const CONVERSATION = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

export interface ReadOptions {
  /** The options to start the agent with again, each word as it has to be typed */
  options: Array<string>;
  /** Whether the whole line was understood, to its end */
  whole: boolean;
}

/** Reads the options from an agent's command line: its name, and what follows it. */
export function readAgentOptions(agent: ResumableAgent, line: string): ReadOptions {
  const { valued, plain, passed } = KNOWN[agent];
  const [name, ...rest] = line.trim().split(/\s+/);
  const options: Array<string> = [];
  if (name !== agent) {
    return { options, whole: false };
  }
  // A line the app wrote itself has quotes, around a word that needs them.
  const words = rest.map((word) => word.replace(/^'(?<inner>[^']*)'$/, '$<inner>'));
  let at = 0;
  while (at < words.length) {
    const word = words[at] ?? '';
    const next = words[at + 1] ?? '';
    const equals = word.startsWith('--') ? word.indexOf('=') : -1;
    if (plain.has(word)) {
      options.push(word);
      at += 1;
    } else if (valued.has(word) && VALUE.test(next)) {
      options.push(word, shellWord(next));
      at += 2;
    } else if (
      equals > 0 &&
      valued.has(word.slice(0, equals)) &&
      VALUE.test(word.slice(equals + 1))
    ) {
      options.push(shellWord(word));
      at += 1;
    } else if (passed.has(word)) {
      at += CONVERSATION.test(next) ? 2 : 1;
    } else if (agent === 'codex' && CONVERSATION.test(word)) {
      // `codex resume --model x <conversation>`: the id can come after the options.
      at += 1;
    } else {
      return { options, whole: false };
    }
  }
  return { options, whole: true };
}
