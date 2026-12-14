// Reads what Antigravity's command line answers about itself: /skills lists what
// it loaded, without calling a model, and `plugin list` says which plugins bring
// servers. Tied to how it works today (version 1.5, December 2026).

import { z } from 'zod';
import type { Place, Server, Skill } from '@shared/toolkit.ts';

const skillsSchema = z.object({
  status: z.literal('SUCCESS'),
  command: z.object({
    name: z.literal('skills'),
    data: z.object({
      skills: z.array(
        z.object({
          name: z.string(),
          description: z.string().nullish(),
          path: z.string(),
          builtin: z.boolean(),
          model_invocable: z.boolean(),
          plugin: z.string().nullish(),
        }),
      ),
    }),
  }),
});
const pluginsSchema = z.array(
  z.object({
    name: z.string(),
    enabled: z.boolean(),
    mcpServers: z.array(z.string()).nullish(),
  }),
);
const configSchema = z.object({ mcpServers: z.record(z.string(), z.unknown()).nullish() });

/** `folders` are the folder asked about and those around it, up to its repository. */
export function antigravitySkills(
  output: string,
  folders: ReadonlyArray<string>,
  home: string,
): Array<Skill> {
  const { skills } = skillsSchema.parse(JSON.parse(output)).command.data;
  const placeOf = (skill: (typeof skills)[number]): Place => {
    if (skill.builtin) {
      return 'agent';
    }
    if (skill.plugin !== null && skill.plugin !== undefined) {
      return 'plugins';
    }
    // Yours first: when the folder is your home folder, both would be true.
    if (skill.path.startsWith(`${home}/.gemini/`) || skill.path.startsWith(`${home}/.agents/`)) {
      return 'you';
    }
    return folders.some((folder) => skill.path.startsWith(`${folder}/`)) ? 'folder' : 'unplaced';
  };
  return skills.map((skill) => ({
    name: skill.name,
    place: placeOf(skill),
    from: skill.plugin ?? null,
    path: skill.path,
    about: skill.description?.trim() ?? null,
    tokens: null,
    onlyYou: !skill.model_invocable,
  }));
}

/** The servers named in one of its mcp_config.json files. An empty file names none. */
export function configuredServerNames(file: string): Array<string> {
  if (file.trim() === '') {
    return [];
  }
  return Object.keys(configSchema.parse(JSON.parse(file)).mcpServers ?? {});
}

function server(name: string, place: Place, from: string | null): Server {
  return { name, place, from, status: 'unknown', tools: null, why: null };
}

/**
 * Its servers: those your settings and the folder name, and those its plugins
 * bring. `agy mcp list` leaves the plugins' out. It does not say which are
 * connected, so neither does longo.
 */
export function antigravityServers(
  plugins: string,
  yours: ReadonlyArray<string>,
  inFolder: ReadonlyArray<string>,
): Array<Server> {
  return [
    ...inFolder.map((name) => server(name, 'folder', null)),
    ...yours.map((name) => server(name, 'you', null)),
    ...pluginsSchema
      .parse(JSON.parse(plugins))
      .filter((plugin) => plugin.enabled)
      .flatMap((plugin) =>
        (plugin.mcpServers ?? []).map((name) => server(name, 'plugins', plugin.name)),
      ),
  ];
}
