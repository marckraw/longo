// The shape of a toolkit: the skills and MCP servers an agent has. What is kept
// on disk and what crosses to the window are both checked against these.

import { z } from 'zod';

export const toolkitAgentSchema = z.enum(['claude', 'codex', 'antigravity']);

/**
 * Where a skill or a server comes from, nearest first:
 * folder    the folder you are in, or the repository around it
 * here      this folder too, but set up by you alone and not shared with the repository
 * you       your own settings, in every folder
 * plugins   a plugin that is switched on
 * account   the account you are signed in with
 * agent     the agent itself
 * unplaced  longo could not tell
 */
export const placeSchema = z.enum([
  'folder',
  'here',
  'you',
  'plugins',
  'account',
  'agent',
  'unplaced',
]);

export const skillSchema = z.object({
  /** The name the agent knows it by, such as "figma:figma-use" */
  name: z.string(),
  place: placeSchema,
  /** What it came with: a plugin, a connector or a set of skills. Null when it stands alone. */
  from: z.string().nullable(),
  /** Its SKILL.md, when that is known */
  path: z.string().nullable(),
  /** What it says it is for */
  about: z.string().nullable(),
  /** About how many tokens it takes in every conversation, when the agent says */
  tokens: z.number().nullable(),
  /** True when the agent is not told about it, and only you can start it by name */
  onlyYou: z.boolean(),
});

export const serverSchema = z.object({
  name: z.string(),
  place: placeSchema,
  from: z.string().nullable(),
  /**
   * ready         connected
   * sign-in       waiting for you to sign in
   * failed        could not be started or reached
   * not-approved  set up by the repository, and you have not approved it
   * no-answer     still not connected when longo stopped waiting
   * absent        ready, but this conversation does not have it
   * unknown       the agent does not say
   */
  status: z.enum(['ready', 'sign-in', 'failed', 'not-approved', 'no-answer', 'absent', 'unknown']),
  tools: z.number().nullable(),
  /** What went wrong, in the agent's words */
  why: z.string().nullable(),
});

/** A SKILL.md the agent could not read. */
export const unreadableSchema = z.object({ path: z.string(), why: z.string() });

/** What one agent answered about one folder. */
export const answerSchema = z.object({
  agent: toolkitAgentSchema,
  folder: z.string(),
  /** The agent's settings as they were when it was asked. A different one means ask again. */
  fingerprint: z.string(),
  /** Since when that has been the answer, in ms */
  since: z.number(),
  askedAt: z.number(),
  /** True when the agent had not heard from your account yet, so some may be missing */
  partial: z.boolean(),
  skills: z.array(skillSchema),
  unreadable: z.array(unreadableSchema),
  servers: z
    .object({ askedAt: z.number(), fingerprint: z.string(), list: z.array(serverSchema) })
    .nullable(),
});

/** Why there is no answer, or why an old one is all there is. */
export const problemSchema = z.object({
  kind: z.enum(['not-installed', 'not-trusted', 'failed']),
  why: z.string(),
});

/** One agent's toolkit in one folder, as the window shows it. */
export const agentToolkitSchema = z.object({
  agent: toolkitAgentSchema,
  folder: z.string(),
  /** Null until the agent has answered once */
  skills: z.array(skillSchema).nullable(),
  /** Null until its servers have been checked */
  servers: z.array(serverSchema).nullable(),
  unreadable: z.array(unreadableSchema),
  partial: z.boolean(),
  /**
   * True while longo has not seen yet which skills the agent's conversations get
   * besides those it answers with
   */
  mayMiss: z.boolean(),
  askedAt: z.number().nullable(),
  serversAskedAt: z.number().nullable(),
  asking: z.boolean(),
  askingServers: z.boolean(),
  problem: problemSchema.nullable(),
  serversProblem: problemSchema.nullable(),
});

/** How what a new conversation would be given differs from what this one was. */
export const toolkitChangeSchema = z.object({
  /** How many skills a new conversation would be given, or null while that cannot be told */
  newCount: z.number().nullable(),
  gone: z.array(skillSchema),
  added: z.array(skillSchema),
});

/** The toolkit of the agent in one session. */
export const sessionToolkitSchema = z.object({
  sessionId: z.string(),
  toolkit: agentToolkitSchema,
  /**
   * When the conversation was last given its list, in ms, if what is shown is
   * the conversation's own record. Null when it is the agent's answer.
   */
  givenAt: z.number().nullable(),
  change: toolkitChangeSchema.nullable(),
  /** The other agents known to have each skill in this folder, by the skill's bare name */
  others: z.record(z.string(), z.array(toolkitAgentSchema)),
});

export const landscapeSchema = z.object({
  folder: z.string(),
  agents: z.array(agentToolkitSchema),
});

/** How to look: `look` asks again if something changed, `force` whatever has changed. */
export const toolkitLookSchema = z.object({
  look: z.enum(['kept', 'look', 'force']),
  /** Check the servers too. That connects to them, so it is only done when you want to see them. */
  servers: z.boolean(),
});
