import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme, shell } from 'electron';
import { channels } from '@shared/ipc.ts';
import type { AppCommand } from '@shared/ipc.ts';
import type { SessionId } from '@shared/types.ts';
import { openDatabase } from './db/client.ts';
import { loadGroups, saveGroups } from './db/groups-repo.ts';
import { createGroupsStore } from './groups-store.ts';
import { currentState, registerIpc } from './ipc.ts';
import { log } from './logger.ts';
import { installMenu } from './menu.ts';
import { createSessionManager } from './sessions/session-manager.ts';
import { startUpdates } from './updates.ts';

// Switches for automated QA runs: a throwaway data folder and a fixed appearance.
const qaEnabled = process.env['TERMINAL_APP_QA'] === '1';
// A QA run can keep its window off screen, so it does not get in the way of whoever is at the Mac.
const hidden = process.env['TERMINAL_APP_HIDDEN'] === '1';
// QA screenshots are taken at one pixel per point, so they can be laid over the designs.
if (qaEnabled) {
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
}
// The name the menu bar uses, in a development build too.
app.setName('Terminal app');

const dataFolder = process.env['TERMINAL_APP_USER_DATA'];
// The data folder is named here, not left to follow the app's display name, so
// renaming the app never orphans the database. A development build keeps its own
// folder, so it cannot disturb the installed app's data.
app.setPath(
  'userData',
  dataFolder ?? join(app.getPath('appData'), app.isPackaged ? 'terminal-app' : 'terminal-app-dev'),
);
const appearance = process.env['TERMINAL_APP_APPEARANCE'];
if (appearance === 'light' || appearance === 'dark') {
  nativeTheme.themeSource = appearance;
}

let window: BrowserWindow | null = null;

function send(channel: string, ...args: Array<unknown>): void {
  if (window && !window.isDestroyed()) {
    window.webContents.send(channel, ...args);
  }
}

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 760,
    minHeight: 480,
    show: false,
    // The traffic lights sit inside the sidebar, where the designs leave room for them.
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#131519' : '#fbfbf9',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: qaEnabled ? ['--terminal-app-qa'] : [],
      // A hidden window still has to draw, or a QA run would photograph a blank page.
      backgroundThrottling: !hidden,
    },
  });

  if (!hidden) {
    created.once('ready-to-show', () => created.show());
  }
  // Links in the terminal open in the browser, never inside the app.
  created.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServer = process.env['ELECTRON_RENDERER_URL'];
  if (devServer === undefined) {
    void created.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  } else {
    void created.loadURL(devServer);
  }
  return created;
}

async function start(): Promise<void> {
  log.info('Starting');
  const migrations = join(app.getAppPath(), 'drizzle');
  const database = await openDatabase(join(app.getPath('userData'), 'terminal-app.db'), migrations);

  log.info('Database is open');

  let failSaves = false;
  const groups = createGroupsStore(
    await loadGroups(database.db),
    async (list) => {
      if (failSaves) {
        throw new Error('Saving is switched off for a QA run');
      }
      await saveGroups(database.db, list);
    },
    (error) => log.error('Could not save the groups', error),
  );

  const announce = (): void =>
    send(channels.stateChanged, currentState({ sessions, groups, updates: updateParts }));
  const sessions = createSessionManager({
    onData: (id: SessionId, data: string) => send(channels.sessionData, id, data),
    onChange: announce,
  });

  // Quitting waits for every shell to end first. See closeAll for why.
  let readyToQuit = false;
  const endEverything = async (): Promise<void> => {
    await sessions.closeAll();
    database.close();
    readyToQuit = true;
  };

  const updates = startUpdates(announce);
  const updateParts = {
    ready: updates.ready,
    install: async (): Promise<void> => {
      await endEverything();
      updates.restartIntoUpdate();
    },
  };

  registerIpc({
    sessions,
    groups,
    announce,
    updates: updateParts,
    qa: { enabled: qaEnabled, setFailSaves: (fail) => (failSaves = fail) },
  });
  installMenu(
    (command: AppCommand) => send(channels.command, command),
    () => void updates.checkAndTell(updateParts.install),
  );

  // The app opens with one session, so there is always a terminal to type in.
  sessions.create(null, null);
  log.info('First session is running');
  window = createWindow();
  log.info('Window is created');

  app.on('before-quit', (event) => {
    if (readyToQuit) {
      return;
    }
    event.preventDefault();
    void endEverything().then(() => app.quit());
  });
}

app.on('window-all-closed', () => app.quit());

// A promise chain on purpose. Electron holds back its "ready" event until this
// file has finished loading, so a top-level await on whenReady() would wait forever.
// oxlint-disable-next-line unicorn/prefer-top-level-await
app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    log.error('The app could not start', error);
    app.quit();
  });
