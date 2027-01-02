// The shape of everything that crosses between the window and the main process.
// Both sides check what they receive against these, so a value is never trusted
// only because of where it came from. The types in types.ts and ipc.ts are
// derived from here.

import { z } from 'zod';
import {
  CATEGORY_COLOURS,
  CATEGORY_NAME_MAX,
  FOCUS_LENGTHS,
  FOCUS_TYPED_MAX,
  LINK_NAME_MAX,
  LINKS_MAX,
} from './focus.ts';
import { FONT_SIZE, FONT_SIZE_CHANGES } from './font-size.ts';
import { LINK_MAX } from './links.ts';
import { SIDEBAR } from './sidebar.ts';
import { fromPair, PANES_MAX, SPLITS_MAX } from './split.ts';
import { UNTOUCHED_AFTER } from './untouched.ts';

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
  /** When you last typed in it or something in it last worked, in ms, as far as was kept */
  touchedAt: z.number(),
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
  /** Show a notification when an agent finishes its turn while you are in another app */
  tellWhenFinished: z.boolean(),
  /** The sidebar's width, in points */
  sidebarWidth: z.number().int().min(SIDEBAR.narrowest).max(SIDEBAR.widest),
  /** Ask what you are focusing on when there has been no focus for a while */
  askFocus: z.boolean(),
  /** How long a session may go untouched before its row says so and the sidebar offers to tidy up */
  untouchedAfter: z.enum(UNTOUCHED_AFTER),
  /** The font size of every terminal, in points */
  terminalFontSize: z.number().int().min(FONT_SIZE.smallest).max(FONT_SIZE.largest),
});

/** A session a focus is linked to: its id, and what it was called and which group it was in. */
export const focusLinkSchema = z.object({
  sessionId: z.string(),
  name: z.string().max(LINK_NAME_MAX),
  group: z.string().max(LINK_NAME_MAX).nullable(),
});
export const focusLinksSchema = z.array(focusLinkSchema).max(LINKS_MAX);

/** One thing you said you were working on, running or ended. */
export const focusSchema = z.object({
  id: z.string(),
  name: z.string(),
  tags: z.array(z.string()),
  /** Its category, or null. A category that has been deleted counts as none. */
  categoryId: z.string().nullable(),
  links: z.array(focusLinkSchema),
  startedAt: z.number(),
  /** The length chosen, with any minutes added since */
  minutes: z.number().int().min(1),
  /** When it ended, or null while it runs */
  endedAt: z.number().nullable(),
  /** Where counting stopped because the app was away when its time ran out, or null */
  frozenAt: z.number().nullable(),
});
export const focusLogSchema = z.array(focusSchema);

export const focusCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  colour: z.enum(CATEGORY_COLOURS),
  /** Order in the lists, lowest first */
  position: z.number().int(),
});

/** What the window is told about focus with every change of state. The log is asked for apart. */
export const focusStateSchema = z.object({
  /** The focus that is running, or over its time and waiting for your answer, or null */
  current: focusSchema.nullable(),
  categories: z.array(focusCategorySchema),
  /** Since when there has been no focus: the last one's end, or when the app started */
  withoutSince: z.number(),
  /** Goes up whenever the log changes, so the window knows to read it again */
  version: z.number().int(),
});

/** What the focus dialog sends: the name as typed, #tags and all. */
export const focusInputSchema = z.object({
  name: z.string().max(FOCUS_TYPED_MAX),
  minutes: z.union(FOCUS_LENGTHS.map((length) => z.literal(length))),
  categoryId: z.string().nullable(),
  links: focusLinksSchema,
});

/** A change to a focus, running or in the log. Null links leaves them as they are. */
export const focusEditSchema = z.object({
  name: z.string().max(FOCUS_TYPED_MAX),
  categoryId: z.string().nullable(),
  links: focusLinksSchema.nullable(),
});

/** How the running focus ends: with the time past its end, or without, and what its sessions are called now. */
export const focusFinishSchema = z.object({
  countOver: z.boolean(),
  links: focusLinksSchema,
});

export const focusSaveResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), problem: z.literal('empty') }),
]);

export const categoryInputSchema = z.object({
  name: z.string().max(CATEGORY_NAME_MAX * 4),
  colour: z.enum(CATEGORY_COLOURS),
});

export const categorySaveResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), category: focusCategorySchema }),
  z.object({
    ok: z.literal(false),
    problem: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('empty') }),
      z.object({ kind: z.literal('taken'), by: z.string() }),
    ]),
  }),
]);

/** What a QA run can see of the notifications shown when a focus's time ran out. */
export const focusNoticesSchema = z.array(z.object({ title: z.string(), body: z.string() }));

/** What a QA run can see of the focus in the menu bar: its words, or null when it is not there. */
export const menuBarTitleSchema = z.string().nullable();

export const appStateSchema = z.object({
  sessions: z.array(sessionInfoSchema),
  groups: z.array(groupSchema),
  /** What the last change to could not be written to disk */
  unsaved: z.object({ groups: z.boolean(), settings: z.boolean() }),
  /** The user's home folder, so a path can be shown as ~/Projects */
  home: z.string(),
  /** The version of an update that has been downloaded and is waiting for a restart, or null */
  updateReady: z.string().nullable(),
  settings: settingsSchema,
  focus: focusStateSchema,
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
  /** Say what you are focusing on, or answer a focus whose time is up */
  z.object({ type: z.literal('focus') }),
  z.object({ type: z.literal('focus-log') }),
  /** Open or close the toolkit of the session on screen */
  z.object({ type: z.literal('toolkit') }),
  /** Open or close the skills and servers of every agent in the folder on screen */
  z.object({ type: z.literal('landscape') }),
  /** Start a session in a new pane: to the right of this one, or under it */
  z.object({ type: z.literal('split'), way: z.enum(['beside', 'below']) }),
  /** Show only the pane you are in, or all of the split again */
  z.object({ type: z.literal('show-alone') }),
  /** Move to the pane of the split that lies that way */
  z.object({ type: z.literal('go-to-pane'), to: z.enum(['left', 'right', 'up', 'down']) }),
  /** Make every terminal's text bigger or smaller, or put it back to its usual size */
  z.object({ type: z.literal('font-size'), change: z.enum(FONT_SIZE_CHANGES) }),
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

const splitWaySchema = z.enum(['beside', 'below']);
const shareSchema = z.number().min(0).max(1);
/** Sessions that are shown together: the sides, which way they lie, and each side's panes. */
const splitNowSchema = z.object({
  way: splitWaySchema,
  sides: z
    .array(
      z.object({
        /** How much of the split's room the side has */
        share: shareSchema,
        panes: z
          .array(z.object({ id: z.string(), share: shareSchema }))
          .min(1)
          .max(PANES_MAX),
      }),
    )
    .min(1)
    .max(PANES_MAX),
  /** True while only the pane you are in is shown */
  alone: z.boolean(),
});
/** A split as 0.8.1 and before kept it: two sessions and one line. */
const oldPairSchema = z.object({
  /** The session in the left pane, or the top one */
  first: z.string(),
  second: z.string(),
  way: splitWaySchema,
  /** How much of the room the first pane has */
  share: shareSchema,
  alone: z.boolean(),
});
/** A split, as it is kept now or as it was kept before, read as it is now. */
export const splitSchema = z.union([splitNowSchema, oldPairSchema.transform(fromPair)]);
/** Every split there is. A session is in one at most. */
export const splitsSchema = z.array(splitSchema).max(SPLITS_MAX);

/** What was kept, besides the sessions themselves, to put the window back as it was. */
export const restoredSessionsSchema = z.object({
  /** The session that was on screen, or null */
  selectedId: z.string().nullable(),
  /** The splits there were: the sessions that were shown together */
  splits: splitsSchema,
  screens: z.array(
    sessionScreenSchema.extend({
      savedAt: z.number(),
      /** What the session was running, typed at its new prompt and left for you, or null */
      offered: z.string().nullable(),
    }),
  ),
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

/** A session whose agent has finished, as the window reports it for a notification. */
export const finishedSchema = z.object({
  id: z.string(),
  name: z.string().max(200),
  group: z.string().max(200).nullable(),
  at: z.number(),
});
export const finishedListSchema = z.array(finishedSchema);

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
/** How much a terminal has taken in, in characters */
export const takenInSchema = z.number().int().nonnegative();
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
export const numberSchema = z.number();
export const textSchema = z.string();
