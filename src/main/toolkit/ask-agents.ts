// Asks each agent for its toolkit. None of this calls a model or starts a
// conversation. Asking about skills starts none of Claude's or Codex's servers
// and runs none of Claude's hooks; Antigravity starts its plugins' servers
// whenever it is asked anything.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { Answer, Server, Skill } from '@shared/toolkit.ts';
import { projectFolders, sharedFolders, skillFilesIn, textOf } from './folders.ts';
import type { SkillFile } from './folders.ts';
import {
  antigravityServers,
  antigravitySkills,
  configuredServerNames,
} from './read-antigravity.ts';
import { claudeServers, readClaudeAnswer } from './read-claude.ts';
import type { ClaudePlugin } from './read-claude.ts';
import {
  codexServers,
  codexServersSchema,
  codexSkills,
  codexSkillsSchema,
  configuredServers,
} from './read-codex.ts';
import type { CodexServerEntry } from './read-codex.ts';
import { ask, talkTo } from './run.ts';
import type { Conversation } from './run.ts';
import type { Env } from './shell-env.ts';

export interface AskParts {
  program: string;
  folder: string;
  env: Env;
  home: string;
  claudeFolder: string;
  claudeStateFile: string;
}

export type SkillsAnswer = Pick<Answer, 'skills' | 'unreadable' | 'partial'>;

const SKILLS_WAIT_MS = 30_000;
const SERVERS_WAIT_MS = 60_000;

// --- Claude -----------------------------------------------------------------

const CLAUDE_STREAM = ['--output-format', 'stream-json', '--verbose', '--no-session-persistence'];

/** Claude Code tells the model a skill's folder name, but its table can show the name in the file. */
function underFolderName(
  skill: Skill,
  files: ReadonlyArray<SkillFile>,
): Pick<Skill, 'name' | 'path' | 'about'> {
  const file =
    files.find((candidate) => candidate.folder === skill.name) ??
    files.find((candidate) => candidate.name === skill.name);
  return file
    ? { name: file.folder, path: file.path, about: file.about }
    : { name: skill.name, path: null, about: null };
}

async function pluginSkillFiles(
  plugins: ReadonlyArray<ClaudePlugin>,
): Promise<Map<string, SkillFile>> {
  const found = new Map<string, SkillFile>();
  for (const plugin of plugins.filter((candidate) => candidate.path.startsWith('/'))) {
    for (const file of await skillFilesIn(join(plugin.path, 'skills'))) {
      found.set(`${plugin.name}:${file.folder}`, file);
    }
  }
  return found;
}

export async function askClaudeSkills(parts: AskParts): Promise<SkillsAnswer> {
  const output = await ask({
    program: parts.program,
    args: [
      '-p',
      '/context',
      '--strict-mcp-config',
      '--settings',
      JSON.stringify({ disableAllHooks: true }),
      ...CLAUDE_STREAM,
    ],
    folder: parts.folder,
    env: parts.env,
    giveUpMs: SKILLS_WAIT_MS,
  });
  const answer = readClaudeAnswer(output);
  const folders = sharedFolders(parts.folder, parts.home);
  const [inFolder, yours, ofPlugins] = await Promise.all([
    Promise.all(folders.map((folder) => skillFilesIn(join(folder, '.claude', 'skills')))),
    skillFilesIn(join(parts.claudeFolder, 'skills')),
    pluginSkillFiles(answer.plugins),
  ]);
  const projectFiles = inFolder.flat();
  const told = answer.skills.map((skill): Skill => {
    if (skill.place === 'folder' || skill.place === 'you') {
      return {
        ...skill,
        ...underFolderName(
          skill,
          skill.place === 'you' || parts.folder === parts.home ? yours : projectFiles,
        ),
      };
    }
    const file = ofPlugins.get(skill.name);
    return file ? { ...skill, path: file.path, about: file.about } : skill;
  });
  const names = new Set(told.map((skill) => skill.name));
  const onlyYou = answer.listed
    .filter((name) => !names.has(name))
    .map((name): Skill => {
      const mine = projectFiles.find((file) => file.folder === name);
      const own = yours.find((file) => file.folder === name);
      const plugin = ofPlugins.get(name);
      const file = mine ?? own ?? plugin;
      const from = name.includes(':') ? name.slice(0, name.indexOf(':')) : null;
      return {
        name,
        place: mine ? 'folder' : own ? 'you' : plugin ? 'plugins' : from ? 'unplaced' : 'agent',
        from,
        path: file?.path ?? null,
        about: file?.about ?? null,
        tokens: null,
        onlyYou: true,
      };
    });
  return { skills: [...told, ...onlyYou], unreadable: [], partial: false };
}

const mcpFileSchema = z.object({ mcpServers: z.record(z.string(), z.unknown()).optional() });
const approvalsSchema = z.object({
  enableAllProjectMcpServers: z.boolean().optional(),
  enabledMcpjsonServers: z.array(z.string()).optional(),
  disabledMcpjsonServers: z.array(z.string()).optional(),
});
const stateSchema = z.object({
  projects: z
    .record(
      z.string(),
      z.looseObject({ ...approvalsSchema.shape, hasTrustDialogAccepted: z.boolean().optional() }),
    )
    .optional(),
});

function parsed<Schema extends z.ZodType>(schema: Schema, text: string): z.infer<Schema> | null {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * The servers a repository sets up, and which of them you have not approved.
 * Asked from a program, Claude Code starts them all, approved or not. So those
 * you have not approved are switched off before it is asked.
 */
export async function repositoryServers(
  parts: Pick<AskParts, 'folder' | 'home' | 'claudeFolder' | 'claudeStateFile'>,
): Promise<{ waiting: Array<string>; off: Array<string> }> {
  const folders = projectFolders(parts.folder, parts.home);
  const named = new Set<string>();
  for (const folder of folders) {
    const file = parsed(mcpFileSchema, await textOf(join(folder, '.mcp.json')));
    for (const name of Object.keys(file?.mcpServers ?? {})) {
      named.add(name);
    }
  }
  const state = parsed(stateSchema, await textOf(parts.claudeStateFile));
  const settings = await Promise.all(
    [
      join(parts.claudeFolder, 'settings.json'),
      ...folders.flatMap((folder) => [
        // What the repository itself says is not your approval, so its shared settings are not read.
        join(folder, '.claude', 'settings.local.json'),
      ]),
    ].map(async (path) => parsed(approvalsSchema, await textOf(path))),
  );
  const said = [...folders.map((folder) => state?.projects?.[folder]), ...settings];
  const every = said.some((one) => one?.enableAllProjectMcpServers === true);
  const approved = new Set(said.flatMap((one) => one?.enabledMcpjsonServers ?? []));
  const refused = new Set(said.flatMap((one) => one?.disabledMcpjsonServers ?? []));
  const off = [...named].filter((name) => refused.has(name) || !(every || approved.has(name)));
  return { off, waiting: off.filter((name) => !refused.has(name)) };
}

/** True if you have told Claude Code to trust this folder, or one it is in. */
export async function claudeTrusts(folder: string, stateFile: string): Promise<boolean> {
  const projects = parsed(stateSchema, await textOf(stateFile))?.projects ?? {};
  for (let at = folder; ; at = dirname(at)) {
    if (projects[at]?.hasTrustDialogAccepted === true) {
      return true;
    }
    if (at === dirname(at)) {
      return false;
    }
  }
}

/** How long Claude Code's servers get to connect before it is asked which did. */
const CONNECT_MS = 6000;

export async function askClaudeServers(parts: AskParts): Promise<Array<Server>> {
  const { off, waiting } = await repositoryServers(parts);
  const output = await ask(
    {
      program: parts.program,
      args: [
        '-p',
        '--input-format',
        'stream-json',
        '--settings',
        JSON.stringify({ disableAllHooks: true, disabledMcpjsonServers: off }),
        ...CLAUDE_STREAM,
      ],
      folder: parts.folder,
      env: parts.env,
      giveUpMs: SERVERS_WAIT_MS,
    },
    (write, close) => {
      setTimeout(() => {
        const message = { role: 'user', content: '/context' };
        write(`${JSON.stringify({ type: 'user', message })}\n`);
        close();
      }, CONNECT_MS);
    },
  );
  const servers = claudeServers(readClaudeAnswer(output));
  const listed = servers.filter(
    (server) => !off.includes(server.name) || server.place !== 'folder',
  );
  return [
    ...waiting.map((name): Server => ({
      name,
      place: 'folder',
      from: null,
      status: 'not-approved',
      tools: null,
      why: null,
    })),
    ...listed,
  ];
}

// --- Codex ------------------------------------------------------------------

/** How long Codex gets to hear from your account which plugins it brings. */
const ACCOUNT_WAIT_MS = 6000;

async function greet(codex: Conversation): Promise<void> {
  await codex.request(z.unknown(), 'initialize', {
    clientInfo: { name: 'longo', title: 'longo.', version: '1' },
  });
  codex.notify('initialized');
}

/** A skill says in a file beside it that the model is not to start it by itself. */
function leavesModelOut(skillFile: string): boolean {
  const file = join(dirname(skillFile), 'agents', 'openai.yaml');
  return (
    existsSync(file) && /^\s*allow_implicit_invocation:\s*false\b/m.test(readFileSync(file, 'utf8'))
  );
}

const accountSchema = z.object({ account: z.unknown() });

export async function askCodexSkills(parts: AskParts): Promise<SkillsAnswer> {
  return talkTo(
    {
      program: parts.program,
      args: ['app-server'],
      folder: parts.folder,
      env: parts.env,
      giveUpMs: SKILLS_WAIT_MS,
    },
    async (codex) => {
      await greet(codex);
      const list = (forceReload: boolean) =>
        codex.request(codexSkillsSchema, 'skills/list', { cwds: [parts.folder], forceReload });
      // Its first answer leaves out what your account brings. It says when that has arrived.
      const first = await list(false);
      const changed = await codex.heard('skills/changed', ACCOUNT_WAIT_MS);
      const last = changed ? await list(true) : first;
      let partial = false;
      if (!changed) {
        // With no account there is nothing to wait for, and the first answer was the whole of it.
        const { account } = await codex.request(accountSchema, 'account/read', {});
        partial = account !== null && account !== undefined;
      }
      return { ...codexSkills(last, leavesModelOut), partial };
    },
  );
}

export async function askCodexServers(parts: AskParts): Promise<Array<Server>> {
  const entries = await talkTo(
    {
      program: parts.program,
      args: ['app-server'],
      folder: parts.folder,
      env: parts.env,
      giveUpMs: SERVERS_WAIT_MS,
    },
    async (codex) => {
      await greet(codex);
      const found: Array<CodexServerEntry> = [];
      let cursor: string | null = null;
      do {
        const page: z.infer<typeof codexServersSchema> = await codex.request(
          codexServersSchema,
          'mcpServerStatus/list',
          cursor === null ? {} : { cursor },
        );
        found.push(...page.data);
        cursor = page.nextCursor ?? null;
      } while (cursor !== null);
      return found;
    },
  );
  const inFolder = new Set<string>();
  for (const folder of sharedFolders(parts.folder, parts.home)) {
    for (const name of configuredServers(await textOf(join(folder, '.codex', 'config.toml')))) {
      inFolder.add(name);
    }
  }
  const yours = configuredServers(await textOf(join(parts.home, '.codex', 'config.toml')));
  return codexServers(entries, inFolder, yours);
}

// --- Antigravity ------------------------------------------------------------

export async function askAntigravitySkills(parts: AskParts): Promise<SkillsAnswer> {
  const output = await ask({
    program: parts.program,
    args: ['-p', '/skills', '--output-format', 'json'],
    folder: parts.folder,
    env: parts.env,
    giveUpMs: SKILLS_WAIT_MS,
  });
  return {
    skills: antigravitySkills(output, projectFolders(parts.folder, parts.home), parts.home),
    unreadable: [],
    partial: false,
  };
}

async function configuredServerNamesAt(path: string): Promise<Array<string>> {
  return configuredServerNames(await textOf(path));
}

export async function askAntigravityServers(parts: AskParts): Promise<Array<Server>> {
  const plugins = await ask({
    program: parts.program,
    args: ['plugin', 'list', '--json'],
    folder: parts.folder,
    env: parts.env,
    giveUpMs: SKILLS_WAIT_MS,
  });
  const inFolder = await Promise.all(
    projectFolders(parts.folder, parts.home).map((folder) =>
      configuredServerNamesAt(join(folder, '.agents', 'mcp_config.json')),
    ),
  );
  const yours = await configuredServerNamesAt(
    join(parts.home, '.gemini', 'config', 'mcp_config.json'),
  );
  return antigravityServers(plugins, yours, [...new Set(inFolder.flat())]);
}
