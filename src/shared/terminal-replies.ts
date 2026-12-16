// What a terminal sends a program by itself, as opposed to what you type. A
// program can ask its terminal things: which terminal it is, where the cursor
// is, what colours it has, whether it has the keys. The answers travel the same
// way your typing does, and they are not typing: an agent that starts up asks
// several of these, and a session nobody has touched must not look touched.

const ESC = '\u001B';
const END = `(?:\u0007|${ESC}\\\\)`;

const REPLIES = [
  // Gaining or losing focus
  `${ESC}\\[[IO]`,
  // Which terminal this is (device attributes)
  `${ESC}\\[[?>=][\\d;]*c`,
  // Where the cursor is
  `${ESC}\\[\\??\\d+;\\d+(?:;\\d+)?R`,
  // Whether a mode is set
  `${ESC}\\[\\??[\\d;]*\\$y`,
  // Which keyboard protocol is on
  `${ESC}\\[\\?\\d*u`,
  // That the terminal is working
  `${ESC}\\[\\d*n`,
  // The window's size or state
  `${ESC}\\[\\d+(?:;\\d+)*t`,
  // Longer answers: the terminal's name and version, settings, colours, pictures
  `${ESC}P[\\s\\S]*?${ESC}\\\\`,
  `${ESC}\\][\\s\\S]*?${END}`,
  `${ESC}_[\\s\\S]*?${ESC}\\\\`,
];

const ONLY_REPLIES = new RegExp(`^(?:${REPLIES.join('|')})+$`);

/** True if what the terminal is sending is only its own answers, with nothing you typed. */
export function isTerminalReply(data: string): boolean {
  return ONLY_REPLIES.test(data);
}
