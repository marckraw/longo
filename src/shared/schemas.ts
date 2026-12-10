// The shape of everything that crosses between the window and the main process.
// Both sides check what they receive against these, so a value is never trusted
// only because of where it came from. The types in types.ts and ipc.ts are
// derived from here.

import { z } from 'zod';

export const sessionInfoSchema = z.object({
  id: z.string(),
  /** The group the session is in, or null for an ungrouped session */
  groupId: z.string().nullable(),
  /** The name you gave the session, or null while it is named automatically */
  givenName: z.string().nullable(),
  /** The session's shell, such as "zsh" */
  shellName: z.string(),
  /** The program in the foreground right now: the shell itself, or what it is running */
  foreground: z.string(),
  /** The session's current folder */
  cwd: z.string(),
  createdAt: z.number(),
});

export const groupSchema = z.object({
  id: z.string(),
  name: z.string(),
  collapsed: z.boolean(),
  /** Order in the sidebar, lowest first */
  position: z.number().int(),
});

/** Everything needed to put a deleted group back exactly as it was. */
export const deletedGroupSchema = z.object({
  group: groupSchema,
  sessionIds: z.array(z.string()),
});

export const appStateSchema = z.object({
  sessions: z.array(sessionInfoSchema),
  groups: z.array(groupSchema),
  /** True when the last change to the groups could not be written to disk */
  saveFailed: z.boolean(),
  /** The user's home folder, so a path can be shown as ~/Projects */
  home: z.string(),
  /** The version of an update that has been downloaded and is waiting for a restart, or null */
  updateReady: z.string().nullable(),
});

export const groupInputSchema = z.object({
  name: z.string(),
  /** The sessions the group should hold. Any other session it held becomes ungrouped. */
  sessionIds: z.array(z.string()),
});

const groupNameProblemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('empty') }),
  z.object({ kind: z.literal('taken'), by: z.string() }),
]);

export const groupSaveResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), group: groupSchema }),
  z.object({ ok: z.literal(false), problem: groupNameProblemSchema }),
]);

export const terminalSizeSchema = z.object({
  cols: z.number().int(),
  rows: z.number().int(),
});

/** Things the menu bar or a keyboard shortcut asks the window to do. */
export const appCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('new-session') }),
  z.object({ type: z.literal('new-group') }),
  z.object({ type: z.literal('close-session') }),
  z.object({ type: z.literal('select-session'), index: z.number().int() }),
]);

export const terminalSizeOrNullSchema = terminalSizeSchema.nullable();
export const sessionIdSchema = z.string();
/** A name for a session as typed, or null to go back to the automatic name */
export const sessionNameInputSchema = z.string().max(200).nullable();
export const groupIdOrNullSchema = z.string().nullable();
export const sessionIdsSchema = z.array(z.string());
export const flagSchema = z.boolean();
export const textSchema = z.string();
