// Puts the toolkits together with this Mac: its shell, its files and its
// agents. Answers the window's questions about them.

import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { ipcMain, shell } from 'electron';
import { toolkitChannels } from '@shared/toolkit-api.ts';
import { AGENT_COMMANDS, toolkitAgentOf } from '@shared/toolkit.ts';
import { toolkitAgentSchema, toolkitLookSchema } from '@shared/toolkit-schemas.ts';
import type { SessionId } from '@shared/types.ts';
import { log } from '../logger.ts';
import { codexHome } from '../sessions/codex-conversations.ts';
import {
  askAntigravityServers,
  askAntigravitySkills,
  askClaudeServers,
  askClaudeSkills,
  askCodexServers,
  askCodexSkills,
  claudeTrusts,
} from './ask-agents.ts';
import type { AskParts } from './ask-agents.ts';
import { createRecordReader } from './claude-record.ts';
import { createCodexRecordReader } from './codex-record.ts';
import { fingerprintOf } from './fingerprint.ts';
import { openKeptToolkits } from './kept-toolkits.ts';
import { endAllAsking } from './run.ts';
import { findProgram, loginEnvironment } from './shell-env.ts';
import type { Env } from './shell-env.ts';
import { createToolkits } from './toolkits.ts';

export interface StartParts {
  /** The app's data folder */
  dataFolder: string;
  /** What a session holds, or null if there is no such session */
  session: (
    id: SessionId,
  ) => { foreground: string; folder: string; conversation: string | null; letIn: boolean } | null;
  /** Tells the window that something about a toolkit changed */
  onChange: () => void;
  /**
   * A QA run asks stand-ins, kept in this folder, and never your own agents.
   * Null in a QA run without any: no agent is found then. Undefined otherwise.
   */
  standIns: string | null | undefined;
}

const ASKS = {
  claude: { skills: askClaudeSkills, servers: askClaudeServers },
  codex: { skills: askCodexSkills, servers: askCodexServers },
  antigravity: { skills: askAntigravitySkills, servers: askAntigravityServers },
};

function isFolder(path: string): boolean {
  try {
    return isAbsolute(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export async function startToolkits(parts: StartParts): Promise<{ stop: () => void }> {
  const standIns = parts.standIns;
  const home = standIns === undefined ? homedir() : (standIns ?? parts.dataFolder);

  let environment: Promise<Env> | null = null;
  const env = (): Promise<Env> => {
    if (standIns !== undefined) {
      const path = standIns === null ? '' : `${standIns}:/usr/bin:/bin`;
      return Promise.resolve({ ...process.env, HOME: home, PATH: path });
    }
    environment ??= loginEnvironment().catch((error: unknown) => {
      log.warn('Could not read the environment of your shell', error);
      environment = null;
      return process.env;
    });
    return environment;
  };

  const moved = standIns === undefined ? process.env['CLAUDE_CONFIG_DIR'] : undefined;
  const ownFolder = moved === undefined || moved === '' ? null : moved;
  const places = {
    home,
    claudeFolder: ownFolder ?? join(home, '.claude'),
    claudeStateFile: join(ownFolder ?? home, '.claude.json'),
  };
  const asParts = async (program: string, folder: string): Promise<AskParts> => ({
    program,
    folder,
    env: await env(),
    ...places,
  });

  const toolkits = createToolkits({
    kept: await openKeptToolkits(join(parts.dataFolder, 'toolkits.json'), (error) =>
      log.warn('Could not keep what the agents answered', error),
    ),
    records: createRecordReader(places.claudeFolder),
    codexRecords: createCodexRecordReader(
      standIns === undefined ? codexHome(process.env, home) : join(home, '.codex'),
      (why) => log.warn(`What a Codex conversation was given is not known: ${why}`),
    ),
    now: () => Date.now(),
    program: async (agent) => findProgram(AGENT_COMMANDS[agent], await env()),
    forgetEnvironment: () => {
      environment = null;
    },
    // Codex and Antigravity run nothing a folder asks for just to answer this.
    // Claude Code reads the folder's settings, so it is asked only where you trust it.
    trusted: (agent, folder) =>
      agent === 'claude' ? claudeTrusts(folder, places.claudeStateFile) : Promise.resolve(true),
    fingerprint: (agent, program, folder) => fingerprintOf(agent, program, folder, places),
    askSkills: async (agent, program, folder) => ASKS[agent].skills(await asParts(program, folder)),
    askServers: async (agent, program, folder) =>
      ASKS[agent].servers(await asParts(program, folder)),
    onChange: parts.onChange,
    warn: (message, error) => log.warn(message, error),
  });

  ipcMain.handle(toolkitChannels.session, async (_event, id: unknown, how: unknown) => {
    const look = toolkitLookSchema.parse(how);
    const session = typeof id === 'string' ? parts.session(id) : null;
    const agent = session ? toolkitAgentOf(session.foreground) : null;
    if (typeof id !== 'string' || !session || agent === null || !isFolder(session.folder)) {
      return null;
    }
    const { folder, conversation, letIn } = session;
    return toolkits.session({ id, agent, folder, conversation, letIn }, look);
  });
  ipcMain.handle(toolkitChannels.landscape, async (_event, folder: unknown, how: unknown) => {
    const look = toolkitLookSchema.parse(how);
    return typeof folder === 'string' && isFolder(folder) ? toolkits.landscape(folder, look) : null;
  });
  ipcMain.handle(
    toolkitChannels.openSkill,
    async (_event, agent: unknown, folder: unknown, name: unknown) => {
      const path =
        typeof folder === 'string' && typeof name === 'string'
          ? toolkits.skillFile(toolkitAgentSchema.parse(agent), folder, name)
          : null;
      // Only ever a SKILL.md an agent named, and shown in the Finder rather than run.
      if (path !== null && path.endsWith('.md') && standIns === undefined) {
        shell.showItemInFolder(path);
      }
    },
  );

  return { stop: endAllAsking };
}
