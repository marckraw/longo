// Tells whether an agent's toolkit could have changed since it was last asked,
// without asking. It takes in the agent's own version, its settings, and which
// skills and plugins are on disk. The same fingerprint means nothing to ask.
// It only has to notice a change: what changed is the agent's to say.

import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { ToolkitAgent } from '@shared/toolkit.ts';
import { namesIn, projectFolders, stampOf, textOf } from './folders.ts';

/** Each skill in a folder of skills, and when its file last changed. */
async function skillStamps(folder: string): Promise<Array<string>> {
  const names = await namesIn(folder);
  return Promise.all(
    names.map(async (name) => `${name} ${await stampOf(join(folder, name, 'SKILL.md'))}`),
  );
}

/** Each file in a folder, and when it last changed. */
async function fileStamps(folder: string): Promise<Array<string>> {
  const names = await namesIn(folder);
  return Promise.all(names.map(async (name) => `${name} ${await stampOf(join(folder, name))}`));
}

/** The program itself: an update replaces the file, and may bring new skills. */
async function programStamp(program: string): Promise<string> {
  const file = await realpath(program).catch(() => program);
  return `${file} ${await stampOf(file)}`;
}

const claudeStateSchema = z.object({
  mcpServers: z.unknown(),
  projects: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
});

/** The parts of a folder's entry in ~/.claude.json that bear on its toolkit. */
const CLAUDE_FOLDER_KEYS = [
  'mcpServers',
  'enabledMcpjsonServers',
  'disabledMcpjsonServers',
  'disabledMcpServers',
  'enabledMcpServers',
  'hasTrustDialogAccepted',
];

/**
 * What ~/.claude.json says that matters here. Claude Code writes to that file
 * all the time, so the file as a whole always looks changed.
 */
function claudeState(text: string, folders: ReadonlyArray<string>): string {
  try {
    const state = claudeStateSchema.parse(JSON.parse(text));
    return JSON.stringify([
      state.mcpServers,
      folders.map((folder) => {
        const entry = state.projects?.[folder] ?? {};
        return CLAUDE_FOLDER_KEYS.map((key) => entry[key] ?? null);
      }),
    ]);
  } catch {
    return `${text.length}`;
  }
}

async function claudeParts(
  folders: ReadonlyArray<string>,
  home: string,
  claudeFolder: string,
  stateFile: string,
): Promise<Array<unknown>> {
  const plugins = join(claudeFolder, 'plugins');
  const synced = await namesIn(join(plugins, 'synced'));
  return Promise.all([
    textOf(stateFile).then((text) => claudeState(text, folders)),
    textOf('/Library/Application Support/ClaudeCode/managed-settings.json'),
    textOf(join(claudeFolder, 'settings.json')),
    skillStamps(join(claudeFolder, 'skills')),
    fileStamps(join(claudeFolder, 'commands')),
    textOf(join(plugins, 'installed_plugins.json')),
    ...synced.map((name) => textOf(join(plugins, 'synced', name, 'manifest.json'))),
    ...folders.flatMap((folder) => [
      textOf(join(folder, '.mcp.json')),
      // In your home folder these are your own settings again, which is harmless.
      textOf(join(folder, '.claude', 'settings.json')),
      textOf(join(folder, '.claude', 'settings.local.json')),
      skillStamps(join(folder, '.claude', 'skills')),
      fileStamps(join(folder, '.claude', 'commands')),
    ]),
    home,
  ]);
}

async function codexParts(folders: ReadonlyArray<string>, home: string): Promise<Array<unknown>> {
  const codex = join(home, '.codex');
  const cache = join(codex, 'plugins', 'cache');
  const sources = await namesIn(cache);
  const plugins = await Promise.all(
    sources.map(async (source) => {
      const names = await namesIn(join(cache, source));
      return Promise.all(
        names.map(async (name) => [source, name, await namesIn(join(cache, source, name))]),
      );
    }),
  );
  return Promise.all([
    plugins,
    textOf(join(codex, 'config.toml')),
    skillStamps(join(codex, 'skills')),
    skillStamps(join(home, '.agents', 'skills')),
    ...folders.flatMap((folder) => [
      textOf(join(folder, '.codex', 'config.toml')),
      skillStamps(join(folder, '.codex', 'skills')),
      skillStamps(join(folder, '.agents', 'skills')),
    ]),
  ]);
}

async function antigravityParts(
  folders: ReadonlyArray<string>,
  home: string,
): Promise<Array<unknown>> {
  const config = join(home, '.gemini', 'config');
  const plugins = await namesIn(join(config, 'plugins'));
  return Promise.all([
    textOf(join(config, 'config.json')),
    textOf(join(config, 'mcp_config.json')),
    skillStamps(join(config, 'skills')),
    skillStamps(join(home, '.agents', 'skills')),
    ...plugins.map(async (name) => [
      name,
      await textOf(join(config, 'plugins', name, 'mcp_config.json')),
      await skillStamps(join(config, 'plugins', name, 'skills')),
    ]),
    ...folders.flatMap((folder) => [
      textOf(join(folder, '.agents', 'mcp_config.json')),
      skillStamps(join(folder, '.agents', 'skills')),
    ]),
  ]);
}

export interface FingerprintPlaces {
  home: string;
  /** Where Claude Code keeps its data, which CLAUDE_CONFIG_DIR can move */
  claudeFolder: string;
  /** Claude Code's own state, which is beside that folder rather than in it */
  claudeStateFile: string;
}

export async function fingerprintOf(
  agent: ToolkitAgent,
  program: string,
  folder: string,
  places: FingerprintPlaces,
): Promise<string> {
  const folders = projectFolders(folder, places.home);
  const parts =
    agent === 'claude'
      ? claudeParts(folders, places.home, places.claudeFolder, places.claudeStateFile)
      : agent === 'codex'
        ? codexParts(folders, places.home)
        : antigravityParts(folders, places.home);
  const [stamp, found] = await Promise.all([programStamp(program), parts]);
  return createHash('sha256')
    .update(JSON.stringify([stamp, found]))
    .digest('hex')
    .slice(0, 32);
}
