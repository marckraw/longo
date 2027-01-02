// Answers the window's requests. Each handler checks what it was sent, does one
// thing with the sessions or the groups, and lets the window know the new state.

import { homedir } from 'node:os';
import { ipcMain } from 'electron';
import { channels } from '@shared/ipc.ts';
import type { Finished, Waiting } from '@shared/attention.ts';
import type { Focus } from '@shared/focus.ts';
import type {
  AppState,
  Attention,
  FocusNotices,
  GroupInput,
  GroupSaveResult,
  RestoredSessions,
  SessionScreen,
} from '@shared/ipc.ts';
import {
  categoryInputSchema,
  deletedGroupSchema,
  flagSchema,
  focusCategorySchema,
  focusEditSchema,
  focusFinishSchema,
  focusInputSchema,
  focusSchema,
  numberSchema,
  linkSchema,
  groupIdOrNullSchema,
  groupInputSchema,
  sessionIdOrNullSchema,
  splitsSchema,
  sessionIdSchema,
  takenInSchema,
  waitingListSchema,
  finishedListSchema,
  sessionNameInputSchema,
  sessionIdsSchema,
  sessionScreensSchema,
  settingsSchema,
  terminalSizeOrNullSchema,
  terminalSizeSchema,
  textSchema,
} from '@shared/schemas.ts';
import type { Split } from '@shared/split.ts';
import type { DeletedGroup, GroupId, SessionId } from '@shared/types.ts';
import type { FocusStore } from './focus-store.ts';
import type { GroupsStore } from './groups-store.ts';
import type { SettingsStore } from './settings-store.ts';
import type { Links } from './links/links.ts';
import type { SessionManager } from './sessions/session-manager.ts';

export interface IpcParts {
  sessions: SessionManager;
  groups: GroupsStore;
  /** Tells the window the state changed */
  announce: () => void;
  qa: { enabled: boolean; setFailSaves: (fail: boolean) => void };
  attention: {
    report: (waiting: Array<Waiting>, finished: Array<Finished>) => void;
    shown: () => Attention;
    click: (id: SessionId) => void;
  };
  links: Links;
  focus: {
    store: FocusStore;
    /** The notifications shown when a focus's time ran out, for QA runs */
    notices: () => FocusNotices;
    /** Does what clicking such a notification does */
    clickNotice: () => void;
    /** What the menu bar says about the focus, for QA runs */
    inMenuBar: () => string | null;
    /** Does what clicking it there does */
    clickInMenuBar: () => void;
  };
  settings: SettingsStore;
  restore: {
    /** What was kept from before the restart. It is handed over once. */
    take: () => RestoredSessions;
    saveScreens: (screens: Array<SessionScreen>) => Promise<void>;
    noteSelected: (id: SessionId | null) => void;
    noteSplits: (splits: Array<Split>) => void;
  };
  updates: {
    /** The version waiting for a restart, or null */
    ready: () => string | null;
    install: () => Promise<void>;
  };
}

export function currentState(
  parts: Pick<IpcParts, 'sessions' | 'groups' | 'updates' | 'settings' | 'focus'>,
): AppState {
  return {
    sessions: parts.sessions.list(),
    groups: parts.groups.list(),
    unsaved: { groups: parts.groups.saveFailed(), settings: parts.settings.saveFailed() },
    home: homedir(),
    updateReady: parts.updates.ready(),
    settings: parts.settings.get(),
    focus: parts.focus.store.state(),
  };
}

export function registerIpc(parts: IpcParts): void {
  const { sessions, groups, announce } = parts;

  /** A session can only be put in a group that exists. */
  const knownGroup = (id: GroupId | null): GroupId | null =>
    id !== null && groups.list().some((group) => group.id === id) ? id : null;

  const saveGroup = async (id: GroupId | null, input: GroupInput): Promise<GroupSaveResult> => {
    if (id === null) {
      const made = await groups.create(input.name);
      if (!made.ok) {
        return made;
      }
      if (!made.group) {
        throw new Error('A created group went missing');
      }
      sessions.setGroupMembers(made.group.id, input.sessionIds);
      return { ok: true, group: made.group };
    }
    const renamed = await groups.rename(id, input.name);
    if (!renamed.ok) {
      return renamed;
    }
    const group = groups.list().find((candidate) => candidate.id === id);
    if (!group) {
      throw new Error('That group no longer exists');
    }
    sessions.setGroupMembers(id, input.sessionIds);
    return { ok: true, group };
  };

  ipcMain.handle(channels.stateGet, () => {
    // The window asks for the state once it is listening for what sessions print.
    sessions.attach();
    return currentState(parts);
  });

  ipcMain.handle(
    channels.sessionCreate,
    (_event, groupId: unknown, size: unknown, besideId: unknown) =>
      sessions.create(
        knownGroup(groupIdOrNullSchema.parse(groupId)),
        terminalSizeOrNullSchema.parse(size),
        sessionIdOrNullSchema.parse(besideId ?? null),
      ),
  );
  ipcMain.handle(channels.sessionClose, (_event, id: unknown) => {
    sessions.close(sessionIdSchema.parse(id));
  });
  ipcMain.handle(channels.sessionRunning, (_event, id: unknown) =>
    sessions.running(sessionIdSchema.parse(id)),
  );
  ipcMain.handle(channels.sessionCloseMany, (_event, ids: unknown) => {
    for (const id of sessionIdsSchema.parse(ids)) {
      sessions.close(id);
    }
  });
  ipcMain.handle(channels.sessionMove, (_event, id: unknown, groupId: unknown) => {
    sessions.move(sessionIdSchema.parse(id), knownGroup(groupIdOrNullSchema.parse(groupId)));
  });
  ipcMain.handle(channels.sessionMoveMany, (_event, ids: unknown, groupId: unknown) => {
    sessions.moveMany(sessionIdsSchema.parse(ids), knownGroup(groupIdOrNullSchema.parse(groupId)));
  });
  ipcMain.handle(channels.sessionRename, (_event, id: unknown, name: unknown) => {
    sessions.rename(sessionIdSchema.parse(id), sessionNameInputSchema.parse(name));
  });
  ipcMain.on(channels.sessionWrite, (_event, id: unknown, data: unknown) => {
    sessions.write(sessionIdSchema.parse(id), textSchema.parse(data));
  });
  ipcMain.on(channels.sessionWrote, (_event, id: unknown, count: unknown) => {
    sessions.wrote(sessionIdSchema.parse(id), takenInSchema.parse(count));
  });
  ipcMain.on(channels.sessionResize, (_event, id: unknown, size: unknown) => {
    sessions.resize(sessionIdSchema.parse(id), terminalSizeSchema.parse(size));
  });
  ipcMain.handle(channels.sessionRestored, () => parts.restore.take());
  ipcMain.handle(channels.sessionSaveScreens, (_event, screens: unknown) =>
    parts.restore.saveScreens(sessionScreensSchema.parse(screens)),
  );
  ipcMain.on(channels.sessionSelected, (_event, id: unknown) => {
    parts.restore.noteSelected(sessionIdOrNullSchema.parse(id));
  });
  ipcMain.on(channels.sessionTouch, (_event, ids: unknown) => {
    sessions.touch(sessionIdsSchema.parse(ids), Date.now());
  });
  ipcMain.on(channels.sessionSplits, (_event, splits: unknown) => {
    parts.restore.noteSplits(splitsSchema.parse(splits));
  });

  ipcMain.handle(channels.groupCreate, async (_event, input: unknown) => {
    const result = await saveGroup(null, groupInputSchema.parse(input));
    announce();
    return result;
  });
  ipcMain.handle(channels.groupUpdate, async (_event, id: unknown, input: unknown) => {
    const result = await saveGroup(textSchema.parse(id), groupInputSchema.parse(input));
    announce();
    return result;
  });
  ipcMain.handle(channels.groupSetCollapsed, async (_event, id: unknown, collapsed: unknown) => {
    await groups.setCollapsed(textSchema.parse(id), flagSchema.parse(collapsed));
    announce();
  });
  ipcMain.handle(channels.groupRemove, async (_event, id: unknown): Promise<DeletedGroup> => {
    const groupId = textSchema.parse(id);
    const group = await groups.remove(groupId);
    if (!group) {
      throw new Error('That group no longer exists');
    }
    // Deleting a group never closes a session: its sessions carry on with no group.
    const sessionIds = sessions.releaseGroup(groupId);
    announce();
    return { group, sessionIds };
  });
  ipcMain.handle(channels.groupRestore, async (_event, value: unknown) => {
    const deleted = deletedGroupSchema.parse(value);
    if (await groups.restore(deleted.group)) {
      for (const id of deleted.sessionIds) {
        sessions.move(id, deleted.group.id);
      }
    }
    announce();
  });
  ipcMain.handle(channels.savesRetry, async () => {
    if (groups.saveFailed()) {
      await groups.retrySave();
    }
    if (parts.settings.saveFailed()) {
      await parts.settings.retrySave();
    }
    announce();
  });

  ipcMain.handle(channels.settingsSet, async (_event, settings: unknown) => {
    await parts.settings.set(settingsSchema.parse(settings));
    announce();
  });

  const focus = parts.focus.store;
  ipcMain.handle(channels.focusStart, async (_event, input: unknown) => {
    const result = await focus.start(focusInputSchema.parse(input), Date.now());
    announce();
    return result;
  });
  ipcMain.handle(channels.focusEdit, async (_event, id: unknown, edit: unknown) => {
    const result = await focus.edit(textSchema.parse(id), focusEditSchema.parse(edit));
    announce();
    return result;
  });
  ipcMain.handle(channels.focusAddMinutes, async () => {
    await focus.addMinutes(Date.now());
    announce();
  });
  ipcMain.handle(channels.focusFinish, async (_event, how: unknown) => {
    await focus.finish(focusFinishSchema.parse(how), Date.now());
    announce();
  });
  ipcMain.handle(channels.focusLog, () => focus.log());
  ipcMain.handle(channels.focusRemove, async (_event, id: unknown): Promise<Focus> => {
    const removed = await focus.remove(textSchema.parse(id));
    if (!removed) {
      throw new Error('That focus is no longer in the log');
    }
    announce();
    return removed;
  });
  ipcMain.handle(channels.focusRestore, async (_event, value: unknown) => {
    await focus.restore(focusSchema.parse(value));
    announce();
  });
  ipcMain.handle(channels.categoryCreate, async (_event, input: unknown) => {
    const result = await focus.createCategory(categoryInputSchema.parse(input));
    announce();
    return result;
  });
  ipcMain.handle(channels.categoryUpdate, async (_event, id: unknown, input: unknown) => {
    const result = await focus.updateCategory(
      textSchema.parse(id),
      categoryInputSchema.parse(input),
    );
    announce();
    return result;
  });
  ipcMain.handle(channels.categoryRemove, async (_event, id: unknown) => {
    const removed = await focus.removeCategory(textSchema.parse(id));
    if (!removed) {
      throw new Error('That category no longer exists');
    }
    announce();
    return removed;
  });
  ipcMain.handle(channels.categoryRestore, async (_event, value: unknown) => {
    const restored = await focus.restoreCategory(focusCategorySchema.parse(value));
    announce();
    return restored;
  });
  ipcMain.handle(channels.qaAgeFocus, async (_event, ms: unknown) => {
    if (parts.qa.enabled) {
      await focus.age(numberSchema.parse(ms));
      announce();
    }
  });
  ipcMain.handle(channels.qaAgeSessions, (_event, ms: unknown) => {
    if (parts.qa.enabled) {
      sessions.age(numberSchema.parse(ms));
    }
  });
  ipcMain.handle(channels.qaFocusNotices, () => parts.focus.notices());
  ipcMain.handle(channels.qaClickFocusNotice, () => {
    if (parts.qa.enabled) {
      parts.focus.clickNotice();
    }
  });
  ipcMain.handle(channels.qaFocusInMenuBar, () => parts.focus.inMenuBar());
  ipcMain.handle(channels.qaClickFocusInMenuBar, () => {
    if (parts.qa.enabled) {
      parts.focus.clickInMenuBar();
    }
  });

  ipcMain.handle(channels.updateInstall, () => parts.updates.install());

  ipcMain.on(channels.attentionReport, (_event, waiting: unknown, finished: unknown) => {
    parts.attention.report(waitingListSchema.parse(waiting), finishedListSchema.parse(finished));
  });
  ipcMain.handle(channels.qaAttention, () => parts.attention.shown());
  ipcMain.handle(channels.qaClickNotification, (_event, id: unknown) => {
    if (parts.qa.enabled) {
      parts.attention.click(sessionIdSchema.parse(id));
    }
  });

  ipcMain.handle(channels.linkOpen, (_event, address: unknown) =>
    parts.links.open(linkSchema.parse(address)),
  );
  ipcMain.handle(channels.linkOpenWith, (_event, address: unknown, browserPath: unknown) =>
    parts.links.openWith(linkSchema.parse(address), textSchema.parse(browserPath)),
  );
  ipcMain.handle(channels.linkBrowsers, () => parts.links.browsers());
  ipcMain.handle(channels.clipboardRead, () => parts.links.copied());
  ipcMain.handle(channels.clipboardWrite, (_event, text: unknown) =>
    parts.links.copy(textSchema.parse(text)),
  );
  ipcMain.handle(channels.qaOpenedLinks, () => (parts.qa.enabled ? parts.links.opened() : []));

  ipcMain.handle(channels.qaFailSaves, (_event, fail: unknown) => {
    if (parts.qa.enabled) {
      parts.qa.setFailSaves(flagSchema.parse(fail));
    }
  });
}
