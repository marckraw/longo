// Turns tokens.json into the CSS the app's Tailwind theme reads. Run it with
// `pnpm tokens` after changing a colour. The same tokens.json is what the puls
// designs use, so a colour is only ever defined in one place.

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

const css = [
  '/* Generated from tokens.json by `pnpm tokens`. Do not edit by hand. */\n',
  block(
    ':root',
    light.map(([name, hex]) => `--${name}: ${hex};`),
  ),
  block(
    '.dark',
    dark.map(([name, hex]) => `--${name}: ${hex};`),
  ),
  block(
    '@theme inline',
    light.map(([name]) => `--color-${name}: var(--${name});`),
  ),
].join('\n');

writeFileSync(resolve(root, 'src/renderer/src/styles/tokens.css'), css);
process.stdout.write(`Wrote ${light.length} colours to src/renderer/src/styles/tokens.css\n`);
