// The bridge between the window and the main process. The window has no access
// to Node or Electron; this file is the whole of what it can ask for. Whatever
// comes back from the main process is checked against its schema before the
// window sees it.

import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { z } from 'zod';
import { channels } from '@shared/ipc.ts';
import type { AppApi, Unsubscribe } from '@shared/ipc.ts';
import {
  appCommandSchema,
  appStateSchema,
  attentionSchema,
  browsersSchema,
  categorySaveResultSchema,
  focusCategorySchema,
  focusLogSchema,
  focusNoticesSchema,
  menuBarTitleSchema,
  focusSaveResultSchema,
  focusSchema,
  openedLinksSchema,
  deletedGroupSchema,
  flagSchema,
  groupSaveResultSchema,
  restoredSessionsSchema,
  sessionInfoSchema,
  textSchema,
} from '@shared/schemas.ts';
import { toolkitChannels } from '@shared/toolkit-api.ts';
import { landscapeSchema, sessionToolkitSchema } from '@shared/toolkit-schemas.ts';

/** Asks the main process for something and checks the answer. */
async function ask<Schema extends z.ZodType>(
  schema: Schema,
  channel: string,
  ...args: Array<unknown>
): Promise<z.infer<Schema>> {
  const answer: unknown = await ipcRenderer.invoke(channel, ...args);
  return schema.parse(answer);
}

/** Asks the main process to do something that has no answer. */
async function tell(channel: string, ...args: Array<unknown>): Promise<void> {
  await ipcRenderer.invoke(channel, ...args);
}

function listen(channel: string, listener: (...args: Array<unknown>) => void): Unsubscribe {
  const handler = (_event: IpcRendererEvent, ...args: Array<unknown>): void => {
    listener(...args);
  };
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const api: AppApi = {
  qa: process.argv.includes('--longo-qa'),
  state: {
    get: () => ask(appStateSchema, channels.stateGet),
    onChange: (listener) =>
      listen(channels.stateChanged, (state) => {
        listener(appStateSchema.parse(state));
      }),
  },
  sessions: {
    create: (groupId, size, besideId) =>
      ask(sessionInfoSchema, channels.sessionCreate, groupId, size, besideId),
    close: (id) => tell(channels.sessionClose, id),
    running: (id) => ask(textSchema.nullable(), channels.sessionRunning, id),
    closeMany: (ids) => tell(channels.sessionCloseMany, ids),
    move: (id, groupId) => tell(channels.sessionMove, id, groupId),
    moveMany: (ids, groupId) => tell(channels.sessionMoveMany, ids, groupId),
    rename: (id, name) => tell(channels.sessionRename, id, name),
    write: (id, data) => {
      ipcRenderer.send(channels.sessionWrite, id, data);
    },
    resize: (id, size) => {
      ipcRenderer.send(channels.sessionResize, id, size);
    },
    onData: (listener) =>
      listen(channels.sessionData, (id, data) => {
        listener(textSchema.parse(id), textSchema.parse(data));
      }),
    wrote: (id, count) => {
      ipcRenderer.send(channels.sessionWrote, id, count);
    },
    restored: () => ask(restoredSessionsSchema, channels.sessionRestored),
    saveScreens: (screens) => tell(channels.sessionSaveScreens, screens),
    noteSelected: (id) => {
      ipcRenderer.send(channels.sessionSelected, id);
    },
    touch: (ids) => {
      ipcRenderer.send(channels.sessionTouch, ids);
    },
    noteSplits: (splits) => {
      ipcRenderer.send(channels.sessionSplits, splits);
    },
    onScreensWanted: (answer) =>
      listen(channels.sessionScreensWanted, () => {
        ipcRenderer.send(channels.sessionScreensAnswer, answer());
      }),
  },
  groups: {
    create: (input) => ask(groupSaveResultSchema, channels.groupCreate, input),
    update: (id, input) => ask(groupSaveResultSchema, channels.groupUpdate, id, input),
    setCollapsed: (id, collapsed) => tell(channels.groupSetCollapsed, id, collapsed),
    remove: (id) => ask(deletedGroupSchema, channels.groupRemove, id),
    restore: (deleted) => tell(channels.groupRestore, deleted),
  },
  saves: {
    retry: () => tell(channels.savesRetry),
  },
  commands: {
    onCommand: (listener) =>
      listen(channels.command, (command) => {
        listener(appCommandSchema.parse(command));
      }),
  },
  attention: {
    report: (waiting, finished) => {
      ipcRenderer.send(channels.attentionReport, waiting, finished);
    },
  },
  links: {
    open: (address) => tell(channels.linkOpen, address),
    openWith: (address, browserPath) => tell(channels.linkOpenWith, address, browserPath),
    browsers: () => ask(browsersSchema, channels.linkBrowsers),
  },
  clipboard: {
    read: () => ask(textSchema, channels.clipboardRead),
    write: (text) => tell(channels.clipboardWrite, text),
  },
  focus: {
    start: (input) => ask(focusSaveResultSchema, channels.focusStart, input),
    edit: (id, edit) => ask(focusSaveResultSchema, channels.focusEdit, id, edit),
    addMinutes: () => tell(channels.focusAddMinutes),
    finish: (how) => tell(channels.focusFinish, how),
    log: () => ask(focusLogSchema, channels.focusLog),
    remove: (id) => ask(focusSchema, channels.focusRemove, id),
    restore: (focus) => tell(channels.focusRestore, focus),
    createCategory: (input) => ask(categorySaveResultSchema, channels.categoryCreate, input),
    updateCategory: (id, input) =>
      ask(categorySaveResultSchema, channels.categoryUpdate, id, input),
    removeCategory: (id) => ask(focusCategorySchema, channels.categoryRemove, id),
    restoreCategory: (category) => ask(flagSchema, channels.categoryRestore, category),
  },
  settings: {
    set: (settings) => tell(channels.settingsSet, settings),
  },
  toolkit: {
    session: (id, how) => ask(sessionToolkitSchema.nullable(), toolkitChannels.session, id, how),
    landscape: (folder, how) =>
      ask(landscapeSchema.nullable(), toolkitChannels.landscape, folder, how),
    showSkill: (agent, folder, name) => tell(toolkitChannels.openSkill, agent, folder, name),
    onChange: (listener) => listen(toolkitChannels.changed, () => listener()),
  },
  updates: {
    install: () => tell(channels.updateInstall),
  },
  qaTools: {
    failSaves: (fail) => tell(channels.qaFailSaves, fail),
    attention: () => ask(attentionSchema, channels.qaAttention),
    clickNotification: (id) => tell(channels.qaClickNotification, id),
    openedLinks: () => ask(openedLinksSchema, channels.qaOpenedLinks),
    ageFocus: (ms) => tell(channels.qaAgeFocus, ms),
    ageSessions: (ms) => tell(channels.qaAgeSessions, ms),
    focusNotices: () => ask(focusNoticesSchema, channels.qaFocusNotices),
    clickFocusNotice: () => tell(channels.qaClickFocusNotice),
    focusInMenuBar: () => ask(menuBarTitleSchema, channels.qaFocusInMenuBar),
    clickFocusInMenuBar: () => tell(channels.qaClickFocusInMenuBar),
  },
};

contextBridge.exposeInMainWorld('api', api);
