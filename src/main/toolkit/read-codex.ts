// Reads what Codex answers about itself through its app server, the same way its
// own apps ask. Tied to how Codex works today (version 0.177, December 2026).

import { z } from 'zod';
import type { Answer, Place, Server, Skill } from '@shared/toolkit.ts';

const skillEntrySchema = z.object({
  name: z.string(),
  description: z.string().nullish(),
  path: z.string(),
  scope: z.enum(['repo', 'user', 'system', 'admin']),
  enabled: z.boolean(),
  pluginId: z.string().nullish(),
});
export const codexSkillsSchema = z.object({
  data: z.array(
    z.object({
      cwd: z.string(),
      skills: z.array(skillEntrySchema),
      errors: z.array(z.object({ path: z.string(), message: z.string() })),
    }),
  ),
});
const serverEntrySchema = z.object({
  name: z.string(),
  pluginId: z.string().nullish(),
  tools: z.record(z.string(), z.unknown()).nullish(),
  toolsError: z.string().nullish(),
  authStatus: z.string(),
});
export const codexServersSchema = z.object({
  data: z.array(serverEntrySchema),
  nextCursor: z.string().nullish(),
});
export type CodexServerEntry = z.infer<typeof serverEntrySchema>;

/** A plugin your ChatGPT account brings, rather than one set up on this Mac. */
const FROM_ACCOUNT = '@openai-curated-remote';
/** A plugin that comes with Codex. */
const FROM_CODEX = '@openai-bundled';

function placeOfPlugin(pluginId: string): Place {
  if (pluginId.endsWith(FROM_ACCOUNT)) {
    return 'account';
  }
  return pluginId.endsWith(FROM_CODEX) ? 'agent' : 'plugins';
}

/**
 * Turns Codex's answer into a list of skills. `onlyYou` says, from a skill's own
 * files, whether the model is left out of it: the answer itself does not.
 */
export function codexSkills(
  answer: z.infer<typeof codexSkillsSchema>,
  onlyYou: (skillFile: string) => boolean,
): Pick<Answer, 'skills' | 'unreadable'> {
  const [entry] = answer.data;
  if (!entry) {
    throw new Error('It answered about no folder');
  }
  const skills = entry.skills
    .filter((skill) => skill.enabled)
    .map((skill): Skill => {
      const plugin = skill.pluginId ?? null;
      const places: Record<typeof skill.scope, Place> = {
        repo: 'folder',
        user: plugin === null ? 'you' : placeOfPlugin(plugin),
        system: 'agent',
        admin: 'unplaced',
      };
      return {
        name: skill.name,
        place: places[skill.scope],
        from: plugin === null ? null : (plugin.split('@')[0] ?? null),
        path: skill.path,
        about: skill.description ?? null,
        tokens: null,
        onlyYou: onlyYou(skill.path),
      };
    });
  return {
    skills,
    unreadable: entry.errors.map(({ path, message }) => ({ path, why: message })),
  };
}

/** The servers named in a config.toml. */
export function configuredServers(toml: string): Set<string> {
  const names = new Set<string>();
  for (const match of toml.matchAll(
    /^\s*\[mcp_servers\.(?:"(?<quoted>[^"]+)"|(?<bare>[\w-]+))/gm,
  )) {
    const name = match.groups?.['quoted'] ?? match.groups?.['bare'];
    if (name !== undefined) {
      names.add(name);
    }
  }
  return names;
}

/** The apps of your ChatGPT account, which Codex gets through one server. */
export const ACCOUNT_SERVER = 'codex_apps';
const STARTUP_FAILED = 'MCP startup failed: ';

export function codexServers(
  entries: ReadonlyArray<CodexServerEntry>,
  inFolder: ReadonlySet<string>,
  inYours: ReadonlySet<string>,
): Array<Server> {
  const placeOf = (entry: CodexServerEntry): Place => {
    if (entry.pluginId !== null && entry.pluginId !== undefined) {
      return placeOfPlugin(entry.pluginId);
    }
    if (inFolder.has(entry.name)) {
      return 'folder';
    }
    if (inYours.has(entry.name)) {
      return 'you';
    }
    return entry.name === ACCOUNT_SERVER ? 'account' : 'agent';
  };
  return entries.map((entry) => {
    const signIn = entry.authStatus === 'notLoggedIn';
    const error = entry.toolsError ?? null;
    const tools = Object.keys(entry.tools ?? {}).length;
    const failed = !signIn && error !== null;
    return {
      name: entry.name,
      place: placeOf(entry),
      from: entry.pluginId?.split('@')[0] ?? null,
      status: signIn ? 'sign-in' : failed ? 'failed' : 'ready',
      tools: signIn || failed ? null : tools,
      why: failed ? error.replace(STARTUP_FAILED, '') : null,
    };
  });
}
