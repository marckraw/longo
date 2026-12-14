// Where agents look for skills around a folder, and what the files there say.

import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * The folders an agent started in `folder` reads its project settings from,
 * nearest first: the folder itself and those around it, up to the repository it
 * is in. Outside a repository it is the folder alone.
 */
export function projectFolders(folder: string, home: string): Array<string> {
  const folders: Array<string> = [];
  for (let at = folder; ; at = dirname(at)) {
    folders.push(at);
    if (existsSync(join(at, '.git'))) {
      return folders;
    }
    if (at === home || at === dirname(at)) {
      return [folder];
    }
  }
}

/**
 * The same folders, without your home folder: what is set up there is yours
 * everywhere, not something the folder brings.
 */
export function sharedFolders(folder: string, home: string): Array<string> {
  return projectFolders(folder, home).filter((at) => at !== home);
}

/** A file's text, or '' if it is not there. */
export async function textOf(path: string): Promise<string> {
  return readFile(path, 'utf8').catch(() => '');
}

/** What is in a folder, sorted, or nothing if it is not there. */
export async function namesIn(path: string): Promise<Array<string>> {
  const names = await readdir(path).catch(() => []);
  return names.filter((name) => !name.startsWith('.')).sort();
}

/** When a file last changed and how large it is, as text. '' if it is not there. */
export async function stampOf(path: string): Promise<string> {
  const found = await stat(path).catch(() => null);
  return found ? `${Math.round(found.mtimeMs)} ${found.size}` : '';
}

export interface SkillHeading {
  /** The name it gives itself, if it gives one */
  name: string | null;
  about: string | null;
}

export interface SkillFile extends SkillHeading {
  /** The name its folder has */
  folder: string;
  path: string;
}

const ABOUT_MAX = 400;

/** The value of one line of a skill's heading, with the lines indented under it. */
function headingValue(heading: string, key: string): string | null {
  const lines = heading.split('\n');
  const at = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (at === -1) {
    return null;
  }
  const first = (lines[at] ?? '').slice(key.length + 1).trim();
  const more: Array<string> = [];
  for (const line of lines.slice(at + 1)) {
    if (!/^\s+\S/.test(line)) {
      break;
    }
    more.push(line.trim());
  }
  const value = [/^[>|][+-]?$/.test(first) ? '' : first, ...more].join(' ').trim();
  const quoted = /^(?<quote>["'])(?<inside>.*)\k<quote>$/s.exec(value)?.groups?.['inside'];
  return (quoted ?? value) === '' ? null : (quoted ?? value);
}

/** What the heading of a SKILL.md says. Only its name and description are read. */
export function readSkillHeading(text: string): SkillHeading {
  const heading = /^---\r?\n(?<heading>[\s\S]*?)\r?\n---/.exec(text)?.groups?.['heading'];
  if (heading === undefined) {
    return { name: null, about: null };
  }
  return {
    name: headingValue(heading, 'name'),
    about: headingValue(heading, 'description')?.slice(0, ABOUT_MAX) ?? null,
  };
}

/** The skills in a folder of skills, one folder each. */
export async function skillFilesIn(folder: string): Promise<Array<SkillFile>> {
  const names = await namesIn(folder);
  const files = await Promise.all(
    names.map(async (name): Promise<SkillFile | null> => {
      const path = join(folder, name, 'SKILL.md');
      const text = await textOf(path);
      return text === '' ? null : { folder: name, path, ...readSkillHeading(text) };
    }),
  );
  return files.filter((file) => file !== null);
}
