// The one contract between the window and the main process. The preload script
// implements it, the window calls it as `window.api`.

import type { z } from 'zod';
import type { Finished, Waiting } from './attention.ts';
import type { Focus, FocusCategory, FocusInput } from './focus.ts';
import type { Browser } from './links.ts';
import type {
  appCommandSchema,
  appStateSchema,
  attentionSchema,
  categoryInputSchema,
  categorySaveResultSchema,
  focusEditSchema,
  focusFinishSchema,
  focusNoticesSchema,
  focusSaveResultSchema,
  groupInputSchema,
  groupSaveResultSchema,
  openedLinksSchema,
  restoredSessionsSchema,
  sessionScreenSchema,
  settingsSchema,
  terminalSizeSchema,
} from './schemas.ts';
import type { Split } from './split.ts';
import type { ToolkitApi } from './toolkit-api.ts';
import type { DeletedGroup, GroupId, SessionId, SessionInfo } from './types.ts';

export type Unsubscribe = () => void;

export type AppState = z.infer<typeof appStateSchema>;
export type GroupInput = z.infer<typeof groupInputSchema>;
export type GroupSaveResult = z.infer<typeof groupSaveResultSchema>;
export type TerminalSize = z.infer<typeof terminalSizeSchema>;
export type AppCommand = z.infer<typeof appCommandSchema>;

/**
 * The size a shell starts at when nobody knows the pane's size yet. Its
 * terminal starts at the same size, so that what the shell prints before it is
 * shown is laid out for the terminal that receives it.
 */
export const STARTING_SIZE: TerminalSize = { cols: 100, rows: 30 };
export type SessionScreen = z.infer<typeof sessionScreenSchema>;
export type RestoredSessions = z.infer<typeof restoredSessionsSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Attention = z.infer<typeof attentionSchema>;
export type OpenedLinks = z.infer<typeof openedLinksSchema>;
export type FocusEdit = z.infer<typeof focusEditSchema>;
export type FocusFinish = z.infer<typeof focusFinishSchema>;
export type FocusSaveResult = z.infer<typeof focusSaveResultSchema>;
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type CategorySaveResult = z.infer<typeof categorySaveResultSchema>;
export type FocusNotices = z.infer<typeof focusNoticesSchema>;

export interface AppApi {
  /** True when the app was started for an automated QA run */
  qa: boolean;
  state: {
    get: () => Promise<AppState>;
    onChange: (listener: (state: AppState) => void) => Unsubscribe;
  };
  sessions: {
    /**
     * Starts a session. `size` is the pane's size, so the shell starts at the
     * right width. It starts in the folder of the session `besideId`, the one
     * you are in, or in the home folder with none.
     */
    create: (
      groupId: GroupId | null,
      size: TerminalSize | null,
      besideId: SessionId | null,
    ) => Promise<SessionInfo>;
    close: (id: SessionId) => Promise<void>;
    /**
     * The program a session's shell is running right now, or null while it is at
     * its prompt. Looked up when asked: what the window knows can be a moment old.
     */
    running: (id: SessionId) => Promise<string | null>;
    closeMany: (ids: Array<SessionId>) => Promise<void>;
    move: (id: SessionId, groupId: GroupId | null) => Promise<void>;
    /** Moves several sessions to one group, or to none, in one step: a split moves together */
    moveMany: (ids: Array<SessionId>, groupId: GroupId | null) => Promise<void>;
    /** Gives a session a name that stays. Null, or an empty name, goes back to the automatic one. */
    rename: (id: SessionId, name: string | null) => Promise<void>;
    write: (id: SessionId, data: string) => void;
    resize: (id: SessionId, size: TerminalSize) => void;
    onData: (listener: (id: SessionId, data: string) => void) => Unsubscribe;
    /**
     * Says how much of what a session printed its terminal has taken in since
     * this was last said, in characters. A shell that prints faster than that
     * is held back until the terminal has caught up.
     */
    wrote: (id: SessionId, count: number) => void;
    /**
     * What was kept of the sessions that came back from before a restart: what
     * their terminals showed, and which one was on screen. It answers once, when
     * the window opens; asked again it has nothing.
     */
    restored: () => Promise<RestoredSessions>;
    /** Saves what some sessions' terminals show, for the next restart */
    saveScreens: (screens: Array<SessionScreen>) => Promise<void>;
    /** Says which session is on screen, so the same one is after a restart */
    noteSelected: (id: SessionId | null) => void;
    /** Says that these sessions were touched just now: typed in, at work, or kept when tidying up */
    touch: (ids: Array<SessionId>) => void;
    /** Says which sessions are shown together, so the same splits are there after a restart */
    noteSplits: (splits: ReadonlyArray<Split>) => void;
    /** The app is about to quit, and asks what every terminal shows */
    onScreensWanted: (answer: () => Array<SessionScreen>) => Unsubscribe;
  };
  groups: {
    create: (input: GroupInput) => Promise<GroupSaveResult>;
    update: (id: GroupId, input: GroupInput) => Promise<GroupSaveResult>;
    setCollapsed: (id: GroupId, collapsed: boolean) => Promise<void>;
    remove: (id: GroupId) => Promise<DeletedGroup>;
    restore: (deleted: DeletedGroup) => Promise<void>;
  };
  saves: {
    /** Tries again to write to disk what could not be saved */
    retry: () => Promise<void>;
  };
  commands: {
    onCommand: (listener: (command: AppCommand) => void) => Unsubscribe;
  };
  attention: {
    /**
     * Says which sessions are waiting on you, for the Dock icon and for notifications,
     * and which have finished, for notifications
     */
    report: (waiting: Array<Waiting>, finished: Array<Finished>) => void;
  };
  links: {
    /** Opens a web or mail address a terminal showed, in the default browser */
    open: (address: string) => Promise<void>;
    /** Opens it in one of the browsers `browsers` listed */
    openWith: (address: string, browserPath: string) => Promise<void>;
    /** The browsers on this Mac, the default first */
    browsers: () => Promise<Array<Browser>>;
  };
  clipboard: {
    read: () => Promise<string>;
    write: (text: string) => Promise<void>;
  };
  focus: {
    /** Starts a focus. One that is running ends at that moment. */
    start: (input: FocusInput) => Promise<FocusSaveResult>;
    /** Changes a focus, the running one or one in the log */
    edit: (id: string, edit: FocusEdit) => Promise<FocusSaveResult>;
    /** Moves the running focus's end ten minutes on */
    addMinutes: () => Promise<void>;
    /** Ends the running focus */
    finish: (how: FocusFinish) => Promise<void>;
    /** The focuses that have ended, newest first */
    log: () => Promise<Array<Focus>>;
    /** Takes a focus out of the log, and answers with it so it can be put back */
    remove: (id: string) => Promise<Focus>;
    restore: (focus: Focus) => Promise<void>;
    createCategory: (input: CategoryInput) => Promise<CategorySaveResult>;
    updateCategory: (id: string, input: CategoryInput) => Promise<CategorySaveResult>;
    /** Deletes a category, and answers with it so it can be put back. Its focuses stay. */
    removeCategory: (id: string) => Promise<FocusCategory>;
    /** Puts a deleted category back. False if its name has been taken since. */
    restoreCategory: (category: FocusCategory) => Promise<boolean>;
  };
  settings: {
    /** Changes the settings. It takes effect at once and is kept. */
    set: (settings: Settings) => Promise<void>;
  };
  toolkit: ToolkitApi;
  updates: {
    /** Saves the sessions and ends their shells, then restarts into the update that is waiting */
    install: () => Promise<void>;
  };
  /** Switches for automated QA runs. They do nothing unless `qa` is true. */
  qaTools: {
    /** Makes every save of the groups and the settings fail, or work again */
    failSaves: (fail: boolean) => Promise<void>;
    /** What the app has told macOS: the number on the Dock icon, and the notifications shown */
    attention: () => Promise<Attention>;
    /** Does what clicking a session's notification does */
    clickNotification: (id: SessionId) => Promise<void>;
    /** The links the app has opened, which in a QA run it only notes down */
    openedLinks: () => Promise<OpenedLinks>;
    /** Makes it `ms` later for the running focus, or for the time without one */
    ageFocus: (ms: number) => Promise<void>;
    /** Makes it `ms` longer since every session was touched */
    ageSessions: (ms: number) => Promise<void>;
    /** The notifications shown when a focus's time ran out */
    focusNotices: () => Promise<FocusNotices>;
    /** Does what clicking such a notification does */
    clickFocusNotice: () => Promise<void>;
    /** What the menu bar says about the focus, or null when it says nothing */
    focusInMenuBar: () => Promise<string | null>;
    /** Does what clicking the focus in the menu bar does */
    clickFocusInMenuBar: () => Promise<void>;
  };
}

/** Channel names, in one place so the two sides cannot drift apart. */
export const channels = {
  stateGet: 'state:get',
  stateChanged: 'state:changed',
  sessionCreate: 'session:create',
  sessionClose: 'session:close',
  sessionRunning: 'session:running',
  sessionCloseMany: 'session:close-many',
  sessionMove: 'session:move',
  sessionMoveMany: 'session:move-many',
  sessionRename: 'session:rename',
  sessionWrite: 'session:write',
  sessionResize: 'session:resize',
  sessionData: 'session:data',
  sessionWrote: 'session:wrote',
  sessionRestored: 'session:restored',
  sessionSaveScreens: 'session:save-screens',
  sessionSelected: 'session:selected',
  sessionSplits: 'session:splits',
  sessionTouch: 'session:touch',
  sessionScreensWanted: 'session:screens-wanted',
  sessionScreensAnswer: 'session:screens-answer',
  groupCreate: 'group:create',
  groupUpdate: 'group:update',
  groupSetCollapsed: 'group:set-collapsed',
  groupRemove: 'group:remove',
  groupRestore: 'group:restore',
  savesRetry: 'saves:retry',
  linkOpen: 'link:open',
  linkOpenWith: 'link:open-with',
  linkBrowsers: 'link:browsers',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  focusStart: 'focus:start',
  focusEdit: 'focus:edit',
  focusAddMinutes: 'focus:add-minutes',
  focusFinish: 'focus:finish',
  focusLog: 'focus:log',
  focusRemove: 'focus:remove',
  focusRestore: 'focus:restore',
  categoryCreate: 'category:create',
  categoryUpdate: 'category:update',
  categoryRemove: 'category:remove',
  categoryRestore: 'category:restore',
  settingsSet: 'settings:set',
  attentionReport: 'attention:report',
  qaAttention: 'qa:attention',
  qaClickNotification: 'qa:click-notification',
  qaFailSaves: 'qa:fail-saves',
  qaOpenedLinks: 'qa:opened-links',
  qaAgeFocus: 'qa:age-focus',
  qaAgeSessions: 'qa:age-sessions',
  qaFocusNotices: 'qa:focus-notices',
  qaClickFocusNotice: 'qa:click-focus-notice',
  qaFocusInMenuBar: 'qa:focus-in-menu-bar',
  qaClickFocusInMenuBar: 'qa:click-focus-in-menu-bar',
  updateInstall: 'update:install',
  command: 'app:command',
} as const;
