// What a session has in the foreground, written the way it would be typed: the
// command a restored session is offered again. It comes from what macOS has on
// record for the program, which is not letter for letter what was typed: the
// quotes are gone, and so is the rest of a pipeline. So it is only ever shown
// and offered, never run by the app.

/** The longest command that is kept. */
export const RUNNING_MAX = 400;

/** Programs that run a script: what matters is the script, not the program. */
const RUNNERS = /^(?:node|bun|deno|tsx|ruby|perl|bash|sh|zsh|python[\d.]*)$/i;

/** How many words of a command line may belong to the path of one script. */
const PATH_WORDS = 24;

/** A program as macOS has it on record. */
export interface ForegroundProgram {
  /** How it was started: its own name or path, which may have spaces in it */
  executable: string;
  /** Its whole command line, the words joined by spaces */
  commandLine: string;
}

function lastPart(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The name to show for a program: its file's name without the folders, and
 * without the leading dash a login shell has ("-zsh"). A path with a space in
 * it, as under "Application Support", is still one program.
 */
export function programOf({ executable, commandLine }: ForegroundProgram): string {
  const known = executable !== '' && commandLine.startsWith(executable);
  const [first = ''] = commandLine.trim().split(/\s+/);
  return lastPart(known ? executable : first).replace(/^-/, '');
}

/**
 * A script that is a command of its own, at the start of what follows an
 * interpreter on a command line: a file in a bin folder, after any options.
 * Its path may have spaces in it, as under "Application Support", but a space
 * followed by a slash, a dot, a tilde or a dash starts the next word.
 */
const BIN_SCRIPT = /^(?:-\S+\s+)*(?:(?! [/.~-]).)*?\/\.?bin\/(?<name>[^/\s]+)(?:\s|$)/;

/**
 * The name a program goes by. A program that only runs a script goes by the
 * script's name when that is a command of its own: node running gemini is
 * gemini, python running aider is aider, node running pnpm is pnpm. A script
 * of your own, run by an interpreter, leaves the interpreter's name.
 */
export function commandName(program: ForegroundProgram): string {
  const name = programOf(program);
  const { executable, commandLine } = program;
  if (!RUNNERS.test(name) || !commandLine.startsWith(executable)) {
    return name;
  }
  const script = BIN_SCRIPT.exec(commandLine.slice(executable.length).trim())?.groups?.['name'];
  return script === undefined ? name : script.replace(/\.[cm]?js$/, '');
}

/** A word as it has to be typed into a shell to mean itself. */
export function shellWord(word: string): string {
  return /^[\w./~@%+,:=-]+$/.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * Text that can be typed at a prompt without doing anything by itself: one
 * line, nothing but printable characters, not too long. Null if it is not.
 */
export function fitToType(text: string): string | null {
  const line = text.trim();
  // A line end would run it, a tab would start a completion, and so on.
  const plain = !/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u.test(line);
  return line !== '' && line.length <= RUNNING_MAX && plain ? line : null;
}

interface LeadingFile {
  path: string;
  /** What follows it on the command line */
  after: string;
}

/**
 * The file a command line starts with, if it starts with one. The path may
 * have spaces in it, so words are added until they name a file. A line that
 * starts with an option ("-e") does not start with a file.
 */
function leadingFile(line: string, isFile: (path: string) => boolean): LeadingFile | null {
  const words = line.split(' ');
  if (line === '' || (words[0] ?? '').startsWith('-')) {
    return null;
  }
  for (let count = 1; count <= Math.min(words.length, PATH_WORDS); count++) {
    const path = words.slice(0, count).join(' ');
    if (isFile(path)) {
      return { path, after: words.slice(count).join(' ').trim() };
    }
  }
  return null;
}

/**
 * The program the short way. `pnpm dev` is on record as node running
 * the file pnpm lives in, and comes back as `pnpm dev`. A script of your own,
 * run by an interpreter, keeps its interpreter and its path. It can be of any
 * length and hold anything a program can be started with.
 */
export function shortCommand(
  program: ForegroundProgram,
  isFile: (path: string) => boolean,
): string {
  const line = program.commandLine.trim();
  const { executable } = program;
  if (executable === '' || !line.startsWith(executable)) {
    // A program that gave itself another name, as npm does: its line is all there is.
    return line;
  }
  const name = programOf(program);
  const rest = line.slice(executable.length).trim();
  const script = RUNNERS.test(name) ? leadingFile(rest, isFile) : null;
  if (script === null) {
    return `${name} ${rest}`.trim();
  }
  // A file in a bin folder is a command of its own, known by its name.
  const command = /\/\.?bin\/[^/]+$/.test(script.path)
    ? lastPart(script.path).replace(/\.[cm]?js$/, '')
    : `${name} ${shellWord(script.path)}`;
  return `${command} ${script.after}`.trim();
}
