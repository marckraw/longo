// Turns tokens.json into the CSS the app's Tailwind theme reads, and the
// terminal's colours into plain values for xterm.js, which cannot read CSS
// variables. Run it with `pnpm tokens` after changing a colour. The same
// tokens.json is what the puls designs use, so a colour is only ever defined in
// one place.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const groupSchema = z.record(z.string(), z.unknown());
const colourSchema = z.object({ $value: z.object({ hex: z.string() }) });
const tokensSchema = z.object({ light: groupSchema, dark: groupSchema });

type Colour = [name: string, hex: string];

/** Walks a group and returns each colour as [css name, hex], e.g. ["surface-sidebar", "#f0f0ec"]. */
function colours(group: z.infer<typeof groupSchema>, path: Array<string> = []): Array<Colour> {
  const found: Array<Colour> = [];
  for (const [name, node] of Object.entries(group)) {
    if (name.startsWith('$')) {
      continue;
    }
    const colour = colourSchema.safeParse(node);
    if (colour.success) {
      found.push([[...path, name].join('-'), colour.data.$value.hex]);
      continue;
    }
    const nested = groupSchema.safeParse(node);
    if (nested.success) {
      found.push(...colours(nested.data, [...path, name]));
    }
  }
  return found;
}

function block(selector: string, lines: Array<string>): string {
  return `${selector} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n`;
}

const root = resolve(import.meta.dirname, '..');
const parsed: unknown = JSON.parse(readFileSync(resolve(root, 'tokens.json'), 'utf8'));
const tokens = tokensSchema.parse(parsed);

const light = colours(tokens.light);
const dark = colours(tokens.dark);
const darkNames = new Set(dark.map(([name]) => name));
if (light.length !== dark.length || light.some(([name]) => !darkNames.has(name))) {
  throw new Error('Every colour in tokens.json needs both a light and a dark value');
}

// The terminal group is only for the terminal, so it is not made a Tailwind colour.
const isTerminal = ([name]: Colour): boolean => name.startsWith('terminal-');
const appLight = light.filter((colour) => !isTerminal(colour));
const appDark = dark.filter((colour) => !isTerminal(colour));

const css = [
  '/* Generated from tokens.json by `pnpm tokens`. Do not edit by hand. */\n',
  block(
    ':root',
    appLight.map(([name, hex]) => `--${name}: ${hex};`),
  ),
  block(
    '.dark',
    appDark.map(([name, hex]) => `--${name}: ${hex};`),
  ),
  block(
    '@theme inline',
    appLight.map(([name]) => `--color-${name}: var(--${name});`),
  ),
].join('\n');

writeFileSync(resolve(root, 'src/renderer/src/styles/tokens.css'), css);
process.stdout.write(`Wrote ${appLight.length} colours to src/renderer/src/styles/tokens.css\n`);

// The terminal draws on surface/terminal in ink, in the colours of its own group.
const forTerminal = (found: Array<Colour>): Array<string> =>
  found.flatMap(([name, hex]) =>
    isTerminal([name, hex]) || name === 'surface-terminal' || name === 'ink'
      ? [`    ${/^\w+$/.test(name) ? name : `'${name}'`}: '${hex}',`]
      : [],
  );

const terminal = [
  '// Generated from tokens.json by `pnpm tokens`. Do not edit by hand.',
  '// xterm.js takes plain colours, not CSS variables, so the terminal reads them from here.',
  '',
  'export const terminalColours = {',
  '  light: {',
  ...forTerminal(light),
  '  },',
  '  dark: {',
  ...forTerminal(dark),
  '  },',
  '} as const;',
  '',
].join('\n');

writeFileSync(resolve(root, 'src/renderer/src/terminal/terminal-colours.ts'), terminal);
process.stdout.write(
  'Wrote the terminal colours to src/renderer/src/terminal/terminal-colours.ts\n',
);
