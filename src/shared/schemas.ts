// The shape of everything that crosses between the window and the main process.
// Both sides check what they receive against these, so a value is never trusted
// only because of where it came from. The types in types.ts and ipc.ts are
// derived from here.

import { z } from 'zod';
import { LINK_MAX } from './links.ts';
import { SIDEBAR } from './sidebar.ts';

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
  /** True while the session holds an agent the app started again after a restart */
  resumed: z.boolean(),
  /**
   * What the session's agent says it is doing in its own record: busy, idle, or
   * idle with a command it started left running. Null for a session with no
   * agent, or one whose agent keeps no record we can read.
   */
  agentSays: z.enum(['busy', 'idle', 'left-running']).nullable(),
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

/** How you have set the app up: what Settings shows, and how wide you made the sidebar. */
export const settingsSchema = z.object({
  /** After a restart, start again the agents that were running, with their conversations */
  resumeAgents: z.boolean(),
  /** Show a notification when an agent needs you or fails while you are in another app */
  tellWhenNeeded: z.boolean(),
  /** The sidebar's width, in points */
  sidebarWidth: z.number().int().min(SIDEBAR.narrowest).max(SIDEBAR.widest),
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
  settings: settingsSchema,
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
  z.object({ type: z.literal('open-settings') }),
  z.object({ type: z.literal('jump') }),
  /** Go to one session, as clicking its notification does */
  z.object({ type: z.literal('show-session'), id: z.string() }),
  z.object({ type: z.literal('select-session'), index: z.number().int() }),
]);

/** The longest saved screen that is accepted. Far more than a terminal's scrollback comes to. */
const SCREEN_MAX = 16_000_000;

/** What a session's terminal shows, as text a terminal can replay, and the size it was taken at. */
export const sessionScreenSchema = z.object({
  id: z.string(),
  screen: z.string().max(SCREEN_MAX),
  cols: z.number().int().min(2),
  rows: z.number().int().min(1),
});
export const sessionScreensSchema = z.array(sessionScreenSchema);

/** What was kept, besides the sessions themselves, to put the window back as it was. */
export const restoredSessionsSchema = z.object({
  /** The session that was on screen, or null */
  selectedId: z.string().nullable(),
  screens: z.array(sessionScreenSchema.extend({ savedAt: z.number() })),
});

/** A session that is waiting on you, as the window reports it for the Dock and for notifications. */
export const waitingSchema = z.object({
  id: z.string(),
  name: z.string().max(200),
  group: z.string().max(200).nullable(),
  says: z.string().max(2000),
  why: z.enum(['needs-you', 'failed']),
});
export const waitingListSchema = z.array(waitingSchema);

/** What a QA run can see of what the app told macOS. */
export const attentionSchema = z.object({
  /** The number on the Dock icon; 0 is none */
  badge: z.number().int(),
  /** The notifications shown so far, oldest first */
  shown: z.array(
    z.object({ id: z.string(), title: z.string(), subtitle: z.string(), body: z.string() }),
  ),
});

export const terminalSizeOrNullSchema = terminalSizeSchema.nullable();
export const sessionIdSchema = z.string();
export const sessionIdOrNullSchema = z.string().nullable();
/** A name for a session as typed, or null to go back to the automatic name */
export const sessionNameInputSchema = z.string().max(200).nullable();
export const groupIdOrNullSchema = z.string().nullable();
export const sessionIdsSchema = z.array(z.string());
/** An address a terminal showed as a link. What may be opened is decided again where it is opened. */
export const linkSchema = z.string().min(1).max(LINK_MAX);

export const browserSchema = z.object({
  name: z.string(),
  path: z.string(),
  isDefault: z.boolean(),
});
export const browsersSchema = z.array(browserSchema);

/** What a QA run can see of the links the app opened: each address, and the browser chosen for it, if one was. */
export const openedLinksSchema = z.array(
  z.object({ address: z.string(), with: z.string().nullable() }),
);

export const flagSchema = z.boolean();
export const textSchema = z.string();
