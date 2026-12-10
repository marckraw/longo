// The one contract between the window and the main process. The preload script
// implements it, the window calls it as `window.api`.

import type { z } from 'zod';
import type {
  appCommandSchema,
  appStateSchema,
  groupInputSchema,
  groupSaveResultSchema,
  terminalSizeSchema,
} from './schemas.ts';
import type { DeletedGroup, GroupId, SessionId, SessionInfo } from './types.ts';

export type Unsubscribe = () => void;

export type AppState = z.infer<typeof appStateSchema>;
export type GroupInput = z.infer<typeof groupInputSchema>;
export type GroupSaveResult = z.infer<typeof groupSaveResultSchema>;
export type TerminalSize = z.infer<typeof terminalSizeSchema>;
export type AppCommand = z.infer<typeof appCommandSchema>;

export interface AppApi {
  /** True when the app was started for an automated QA run */
  qa: boolean;
  state: {
    get: () => Promise<AppState>;
    onChange: (listener: (state: AppState) => void) => Unsubscribe;
  };
  sessions: {
    /** Starts a session. `size` is the pane's size, so the shell starts at the right width. */
    create: (groupId: GroupId | null, size: TerminalSize | null) => Promise<SessionInfo>;
    close: (id: SessionId) => Promise<void>;
    closeMany: (ids: Array<SessionId>) => Promise<void>;
    move: (id: SessionId, groupId: GroupId | null) => Promise<void>;
    /** Gives a session a name that stays. Null, or an empty name, goes back to the automatic one. */
    rename: (id: SessionId, name: string | null) => Promise<void>;
    write: (id: SessionId, data: string) => void;
    resize: (id: SessionId, size: TerminalSize) => void;
    onData: (listener: (id: SessionId, data: string) => void) => Unsubscribe;
  };
  groups: {
    create: (input: GroupInput) => Promise<GroupSaveResult>;
    update: (id: GroupId, input: GroupInput) => Promise<GroupSaveResult>;
    setCollapsed: (id: GroupId, collapsed: boolean) => Promise<void>;
    remove: (id: GroupId) => Promise<DeletedGroup>;
    restore: (deleted: DeletedGroup) => Promise<void>;
    /** Tries again to write the groups to disk after a failed save */
    retrySave: () => Promise<void>;
  };
  commands: {
    onCommand: (listener: (command: AppCommand) => void) => Unsubscribe;
  };
  updates: {
    /** Ends every session, then restarts into the update that is waiting */
    install: () => Promise<void>;
  };
  /** Switches for automated QA runs. They do nothing unless `qa` is true. */
  qaTools: {
    /** Makes every save of the groups fail, or work again */
    failSaves: (fail: boolean) => Promise<void>;
  };
}

/** Channel names, in one place so the two sides cannot drift apart. */
export const channels = {
  stateGet: 'state:get',
  stateChanged: 'state:changed',
  sessionCreate: 'session:create',
  sessionClose: 'session:close',
  sessionCloseMany: 'session:close-many',
  sessionMove: 'session:move',
  sessionRename: 'session:rename',
  sessionWrite: 'session:write',
  sessionResize: 'session:resize',
  sessionData: 'session:data',
  groupCreate: 'group:create',
  groupUpdate: 'group:update',
  groupSetCollapsed: 'group:set-collapsed',
  groupRemove: 'group:remove',
  groupRestore: 'group:restore',
  groupRetrySave: 'group:retry-save',
  qaFailSaves: 'qa:fail-saves',
  updateInstall: 'update:install',
  command: 'app:command',
} as const;
