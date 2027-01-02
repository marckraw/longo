import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  powerMonitor,
  screen,
  shell,
} from 'electron';
import { channels } from '@shared/ipc.ts';
import { AWAY_GAP_MS, isOver, menuBarFocus } from '@shared/focus.ts';
import type { AppCommand, RestoredSessions, SessionScreen, Settings } from '@shared/ipc.ts';
import { sessionScreensSchema } from '@shared/schemas.ts';
import { restoreAction, restorePlan } from '@shared/session-restore.ts';
import type { Group, SessionId } from '@shared/types.ts';
import { toolkitChannels } from '@shared/toolkit-api.ts';
import { fitWindowBounds } from '@shared/window-bounds.ts';
import type { Bounds } from '@shared/window-bounds.ts';
import { createAttention } from './attention.ts';
import { createLinks } from './links/links.ts';
import { adoptOldData } from './data-folder.ts';
import { openDatabase } from './db/client.ts';
import {
  deleteFocus,
  loadCategories,
  loadFocuses,
  loadFocusSeenAt,
  saveCategories,
  saveFocus,
  saveFocusSeenAt,
} from './db/focus-repo.ts';
import { loadGroups, saveGroups } from './db/groups-repo.ts';
import {
  deleteSavedSession,
  loadSavedSessions,
  loadSelectedSession,
  loadSplits,
  saveScreens,
  saveSelectedSession,
  saveSession,
  saveSplits,
} from './db/sessions-repo.ts';
import {
  loadSettings,
  loadWindowBounds,
  saveSettings,
  saveWindowBounds,
} from './db/settings-repo.ts';
import { createFocusMenuBar } from './focus-menu-bar.ts';
import { createFocusNotices } from './focus-notices.ts';
import { createFocusStore } from './focus-store.ts';
import { createGroupsStore } from './groups-store.ts';
import { createSettingsStore } from './settings-store.ts';
import { currentState, registerIpc } from './ipc.ts';
import { takeLastSteps } from './last-steps.ts';
import { log } from './logger.ts';
import { installMenu } from './menu.ts';
import { createSessionManager } from './sessions/session-manager.ts';
import { startToolkits } from './toolkit/start-toolkits.ts';
import { startUpdates } from './updates.ts';

// Switches for automated QA runs: a throwaway data folder and a fixed appearance.
const qaEnabled = process.env['LONGO_QA'] === '1';
// A QA run can keep its window off screen, so it does not get in the way of whoever is at the Mac.
const hidden = process.env['LONGO_HIDDEN'] === '1';
// A QA run can put a stand-in where Claude Code would be started to resume a conversation.
const standInAgent = qaEnabled ? process.env['LONGO_QA_CLAUDE'] : undefined;
// And one where Codex would be.
const standInCodex = qaEnabled ? process.env['LONGO_QA_CODEX'] : undefined;
// A QA run asks stand-in agents for their skills and servers, or none at all: never your own.
const standInAgents = qaEnabled ? (process.env['LONGO_QA_AGENTS'] ?? null) : undefined;
// A QA run can have shells that nothing ends, to see that the app quits without them.
const spareShells = qaEnabled && process.env['LONGO_QA_SPARE_SHELLS'] === '1';
// QA screenshots are taken at one pixel per point, so they can be laid over the designs.
if (qaEnabled) {
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
}
// The name the menu bar uses, in a development build too. It is written with
// its dot, as accent. and puls. are; the app's file is plain "longo".
app.setName('longo.');

const dataFolder = process.env['LONGO_USER_DATA'];
// A development build keeps its own folder, so it cannot disturb the installed app's data.
const ownFolder = app.isPackaged ? 'longo' : 'longo-dev';
if (dataFolder === undefined) {
  // Until 0.2.0 the app was "Terminal app". Its sessions and settings come along.
  try {
    const adopted = adoptOldData(
      app.getPath('appData'),
      {
        folder: app.isPackaged ? 'terminal-app' : 'terminal-app-dev',
        database: 'terminal-app.db',
      },
      { folder: ownFolder, database: 'longo.db' },
    );
    if (adopted.folder || adopted.database) {
      log.info('Took over the data kept under the old name', adopted);
    }
  } catch (error) {
    log.error('Could not take over the data kept under the old name', error);
  }
}
app.setPath('userData', dataFolder ?? join(app.getPath('appData'), ownFolder));
const appearance = process.env['LONGO_APPEARANCE'];
if (appearance === 'light' || appearance === 'dark') {
  nativeTheme.themeSource = appearance;
}

let window: BrowserWindow | null = null;

let quitting = false;
// An error that nothing caught. Electron shows it in a window of its own, and the
// whole app waits until that is clicked. While the app quits that would keep it open,
// so then it is only written down, as it is in a QA run, which has nobody to click.
process.on('uncaughtException', (error) => {
  log.error('Nothing caught this error', error);
  if (!quitting && !qaEnabled) {
    dialog.showErrorBox('longo. ran into an error', error.stack ?? error.message);
  }
});

function send(channel: string, ...args: Array<unknown>): void {
  if (window && !window.isDestroyed()) {
    window.webContents.send(channel, ...args);
  }
}

/** How long the window gets to say what its terminals show when the app quits. */
const SCREENS_WAIT_MS = 1500;

/**
 * Asks the window what every terminal shows right now. Null if there is no
 * window to ask or it does not answer in time; what was saved earlier then stands.
 */
async function collectScreens(): Promise<Array<SessionScreen> | null> {
  if (!window || window.isDestroyed()) {
    return null;
  }
  return new Promise((resolve) => {
    const finish = (screens: Array<SessionScreen> | null): void => {
      clearTimeout(timer);
      ipcMain.removeListener(channels.sessionScreensAnswer, onAnswer);
      resolve(screens);
    };
    const onAnswer = (_event: unknown, answer: unknown): void => {
      const checked = sessionScreensSchema.safeParse(answer);
      finish(checked.success ? checked.data : null);
    };
    const timer = setTimeout(() => finish(null), SCREENS_WAIT_MS);
    ipcMain.on(channels.sessionScreensAnswer, onAnswer);
    send(channels.sessionScreensWanted);
  });
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** How often the app looks at the running focus: has its time run out, was the app away. */
const FOCUS_TICK_MS = qaEnabled ? 250 : 2000;
/** How often the app writes down that it is still running, so a gap can be told later. */
const SEEN_SAVE_MS = 30_000;

const USUAL_SIZE = { width: 1440, height: 900 };
const SMALLEST_SIZE = { width: 760, height: 480 };
/** How long the window has to stay put before its place is written down. */
const BOUNDS_SETTLE_MS = 500;

/**
 * `at` is where to open it, or null for the usual size wherever the system puts it.
 * `mayClose` says whether the window can go yet; if not, `onClose` is told it was asked to.
 */
function createWindow(
  at: Bounds | null,
  mayClose: () => boolean,
  onClose: () => void,
): BrowserWindow {
  const created = new BrowserWindow({
    ...USUAL_SIZE,
    ...at,
    minWidth: SMALLEST_SIZE.width,
    minHeight: SMALLEST_SIZE.height,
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
      additionalArguments: qaEnabled ? ['--longo-qa'] : [],
      // A hidden window still has to draw, or a QA run would photograph a blank page.
      backgroundThrottling: !hidden,
    },
  });

  if (!hidden) {
    created.once('ready-to-show', () => created.show());
  }
  // Closing the window quits the app, and the window has to stay until the app
  // has asked it what its terminals show.
  created.on('close', (event) => {
    if (!mayClose()) {
      event.preventDefault();
      onClose();
    }
  });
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
  const startedAt = Date.now();
  const migrations = join(app.getAppPath(), 'drizzle');
  const database = await openDatabase(join(app.getPath('userData'), 'longo.db'), migrations);

  log.info('Database is open');

  let failSaves = false;
  /** Saves, unless a QA run has switched saving off. */
  const saving =
    <T>(save: (what: T) => Promise<void>) =>
    async (what: T): Promise<void> => {
      if (failSaves) {
        throw new Error('Saving is switched off for a QA run');
      }
      await save(what);
    };
  const groups = createGroupsStore(
    await loadGroups(database.db),
    saving((list: ReadonlyArray<Group>) => saveGroups(database.db, list)),
    (error) => log.error('Could not save the groups', error),
  );
  const settings = createSettingsStore(
    await loadSettings(database.db),
    saving((next: Settings) => saveSettings(database.db, next)),
    (error) => log.error('Could not save the settings', error),
  );

  const focus = createFocusStore({
    focuses: await loadFocuses(database.db),
    categories: await loadCategories(database.db),
    keep: {
      focus: (kept) => saveFocus(database.db, kept),
      forget: (id) => deleteFocus(database.db, id),
      categories: (list) => saveCategories(database.db, list),
    },
    onError: (what, error) => log.warn(what, error),
    startedAt,
  });
  // If the app was not running when a focus's time ran out, counting over
  // stopped where the app left off.
  const lastSeen = await loadFocusSeenAt(database.db);
  if (lastSeen !== null && startedAt - lastSeen > AWAY_GAP_MS) {
    await focus.away(lastSeen, startedAt);
  }

  /** Brings the window to the front, as clicking a notification should. */
  const bringForward = (): void => {
    if (!window || window.isDestroyed()) {
      return;
    }
    if (window.isMinimized()) {
      window.restore();
    }
    if (!hidden) {
      window.show();
      window.focus();
    }
  };
  /** Brings the window to the front and asks what is next. */
  const askWhatIsNext = (): void => {
    bringForward();
    send(channels.command, { type: 'focus' } satisfies AppCommand);
  };
  const focusNotices = createFocusNotices({ answer: askWhatIsNext, quiet: qaEnabled });
  const menuBar = createFocusMenuBar({
    // While the focus runs there is nothing to ask: its row is at the top of the sidebar.
    onClick: (over) => (over ? askWhatIsNext() : bringForward()),
    quiet: qaEnabled,
  });
  const showInMenuBar = (): void =>
    menuBar.show(quitting ? null : menuBarFocus(focus.state().current, Date.now()));
  const focusParts = {
    store: focus,
    notices: focusNotices.shown,
    clickNotice: focusNotices.click,
    inMenuBar: menuBar.title,
    clickInMenuBar: menuBar.click,
  };

  const announce = (): void => {
    showInMenuBar();
    send(
      channels.stateChanged,
      currentState({
        sessions,
        groups,
        updates: updateParts,
        settings,
        focus: focusParts,
      }),
    );
  };
  // Open sessions are kept as they change, so they come back after a restart,
  // a crash included. A failed write costs only that: the session carries on.
  const sessions = createSessionManager(
    {
      onData: (id: SessionId, data: string) => send(channels.sessionData, id, data),
      onChange: announce,
      onSave: (session) => {
        saveSession(database.db, session).catch((error: unknown) =>
          log.warn('Could not save a session', error),
        );
      },
      onEnd: (id) => {
        deleteSavedSession(database.db, id).catch((error: unknown) =>
          log.warn('Could not forget a session that ended', error),
        );
      },
      onCodexConversation: () => send(toolkitChannels.changed),
    },
    { sparesStubborn: spareShells },
  );

  const toolkits = await startToolkits({
    dataFolder: app.getPath('userData'),
    session: (id) => {
      const session = sessions.list().find((candidate) => candidate.id === id);
      return session
        ? {
            foreground: session.foreground,
            folder: session.cwd,
            conversation: sessions.conversation(id),
            // Claude Code writes down what it is doing only once you have let it into the folder.
            letIn: session.agentSays !== null,
          }
        : null;
    },
    onChange: () => send(toolkitChannels.changed),
    standIns: standInAgents,
  });

  let readyToQuit = false;
  let ending: Promise<void> | null = null;
  /** The shells that were still there when the app stopped waiting for them */
  let shellsLeft = 0;

  const keepScreens = async (screens: Array<SessionScreen>): Promise<void> => {
    if (readyToQuit) {
      return;
    }
    try {
      await saveScreens(database.db, screens, Date.now());
    } catch (error) {
      log.warn('Could not save what the sessions show', error);
    }
  };

  // Quitting first asks the window what its terminals show, then waits for
  // every shell to end. See closeAll for why.
  const endEverything = (): Promise<void> => {
    ending ??= (async () => {
      quitting = true;
      clearInterval(focusTimer);
      showInMenuBar();
      await takeLastSteps([
        { name: 'note the time', take: () => saveFocusSeenAt(database.db, Date.now()) },
        { name: 'stop asking the agents', take: () => toolkits.stop() },
        {
          name: 'save what the terminals show',
          take: async () => {
            const screens = await collectScreens();
            if (screens) {
              await keepScreens(screens);
            }
          },
        },
        {
          name: 'end the shells',
          take: async () => {
            shellsLeft = await sessions.closeAll();
          },
        },
        { name: 'close the database', take: () => database.close() },
      ]);
      readyToQuit = true;
    })();
    return ending;
  };

  /**
   * Quits once everything is saved. The shell bridge waits for every shell as
   * the app is taken down, for ever if one does not end. So if one is left, the
   * app ends itself as the last thing it does, and leaves that wait out.
   */
  const quitForGood = (): void => {
    if (shellsLeft > 0) {
      app.once('quit', () => {
        log.warn(`Quitting without waiting for shells that did not end: ${shellsLeft}`);
        process.kill(process.pid, 'SIGKILL');
      });
    }
    app.quit();
  };

  // The running focus is looked at every couple of seconds, to say that its
  // time is up. The same clock writes down that the app is still running.
  let savedSeenAt = 0;
  const watchFocus = async (): Promise<void> => {
    const now = Date.now();
    showInMenuBar();
    if (now - savedSeenAt >= SEEN_SAVE_MS) {
      savedSeenAt = now;
      await saveFocusSeenAt(database.db, now);
    }
    const ended = focus.takeEndNotice(now);
    if (ended) {
      focusNotices.show(ended);
      announce();
    }
    const { current } = focus.state();
    if (current === null || !isOver(current, now)) {
      // The question has been answered: its notification need not stay.
      focusNotices.clear();
    }
  };
  const focusTimer = setInterval(() => {
    if (!ending) {
      watchFocus().catch((error: unknown) => log.warn('Could not look at the focus', error));
    }
  }, FOCUS_TICK_MS);

  // A sleeping Mac is the app being away. macOS says when it sleeps and wakes,
  // which is surer than reading a jump in the clock.
  let asleepSince: number | null = null;
  powerMonitor.on('suspend', () => {
    asleepSince = Date.now();
  });
  powerMonitor.on('resume', () => {
    const since = asleepSince;
    asleepSince = null;
    if (since === null || ending) {
      return;
    }
    focus
      .away(since, Date.now())
      .then(announce)
      .catch((error: unknown) => log.warn('Could not note that the Mac slept', error));
  });

  const updates = startUpdates(announce);
  const updateParts = {
    ready: updates.ready,
    install: async (): Promise<void> => {
      await endEverything();
      updates.restartIntoUpdate();
    },
  };

  const links = createLinks({ quiet: qaEnabled });
  const attention = createAttention({
    inFront: () => window?.isFocused() === true,
    wanted: () => settings.get().tellWhenNeeded,
    finishedWanted: () => settings.get().tellWhenFinished,
    goTo: (id) => {
      bringForward();
      send(channels.command, { type: 'show-session', id } satisfies AppCommand);
    },
    quiet: qaEnabled,
  });

  // Bring back the sessions that were open when the app last ran.
  const saved = await loadSavedSessions(database.db);
  const plan = restorePlan(
    saved,
    groups.list().map((group) => group.id),
    isFolder,
    homedir(),
  );
  // What each session gets back of what it was running: an agent is run again,
  // anything else is typed at the prompt and left for you.
  const actions = new Map(
    plan.map((session) => [
      session.id,
      restoreAction(session, settings.get().resumeAgents, {
        claude: standInAgent,
        codex: standInCodex,
      }),
    ]),
  );
  let restored: RestoredSessions = {
    selectedId: await loadSelectedSession(database.db),
    splits: await loadSplits(database.db),
    // A session whose agent resumes is not shown its old screen: the agent
    // draws the conversation again, and it would be there twice.
    screens: saved.flatMap(({ id, screen, screenCols, screenRows, screenSavedAt }) =>
      screen === null ||
      screenCols === null ||
      screenRows === null ||
      screenSavedAt === null ||
      (actions.get(id)?.run ?? null) !== null
        ? []
        : [
            {
              id,
              screen,
              cols: screenCols,
              rows: screenRows,
              savedAt: screenSavedAt,
              offered: actions.get(id)?.offer ?? null,
            },
          ],
    ),
  };

  registerIpc({
    sessions,
    groups,
    announce,
    settings,
    attention,
    links,
    focus: focusParts,
    restore: {
      take: () => {
        const taken = restored;
        restored = { selectedId: null, splits: [], screens: [] };
        return taken;
      },
      saveScreens: keepScreens,
      noteSelected: (id) => {
        // As the app quits its sessions end one by one, and the window moves on
        // to whichever is left. That is not you choosing a session.
        if (ending) {
          return;
        }
        saveSelectedSession(database.db, id).catch((error: unknown) =>
          log.warn('Could not save which session is on screen', error),
        );
      },
      noteSplits: (splits) => {
        // The same goes for the splits: they end as their sessions do, and that is not you ending them.
        if (ending) {
          return;
        }
        saveSplits(database.db, splits).catch((error: unknown) =>
          log.warn('Could not save which sessions are shown together', error),
        );
      },
    },
    updates: updateParts,
    qa: { enabled: qaEnabled, setFailSaves: (fail) => (failSaves = fail) },
  });
  installMenu(
    (command: AppCommand) => send(channels.command, command),
    () => void updates.checkAndTell(updateParts.install),
  );

  for (const session of plan) {
    // Its shell starts at the size its screen was saved at, so the two agree from the start.
    const shown = restored.screens.find((screen) => screen.id === session.id);
    try {
      sessions.restore(
        session,
        shown ? { cols: shown.cols, rows: shown.rows } : null,
        actions.get(session.id) ?? { run: null, offer: null },
      );
    } catch (error) {
      log.warn('Could not bring a session back', error);
    }
  }
  if (sessions.list().length === 0) {
    // The app opens with one session, so there is always a terminal to type in.
    sessions.create(null, null, null);
  }
  log.info(`Sessions are running: ${sessions.list().length}, of which restored: ${plan.length}`);
  // The window opens where it was left. A QA run always gets the usual one, so its pictures match.
  const savedBounds = qaEnabled ? null : await loadWindowBounds(database.db);
  const screens = screen.getAllDisplays().map((display) => display.workArea);
  const opened = createWindow(
    fitWindowBounds(savedBounds, screens, SMALLEST_SIZE),
    () => readyToQuit,
    () => app.quit(),
  );
  window = opened;
  log.info('Window is created');

  // The window is the app and nothing else: it never goes to another page, and
  // never opens a second window. A link that asks for either goes to the browser.
  opened.webContents.setWindowOpenHandler(({ url }) => {
    links.open(url).catch((error: unknown) => log.warn('Could not open a link', error));
    return { action: 'deny' };
  });
  opened.webContents.on('will-navigate', (event, url) => {
    if (url !== opened.webContents.getURL()) {
      event.preventDefault();
    }
  });

  let boundsTimer: NodeJS.Timeout | null = null;
  const keepBounds = (): void => {
    if (boundsTimer) {
      clearTimeout(boundsTimer);
    }
    boundsTimer = setTimeout(() => {
      // Full screen and zoomed are not places to come back to; the place before them is.
      if (ending || opened.isDestroyed()) {
        return;
      }
      saveWindowBounds(database.db, opened.getNormalBounds()).catch((error: unknown) =>
        log.warn('Could not save where the window is', error),
      );
    }, BOUNDS_SETTLE_MS);
  };
  opened.on('resize', keepBounds);
  opened.on('move', keepBounds);
  // Back in the app, the sidebar says which agents are done.
  opened.on('focus', () => attention.cameForward());

  app.on('before-quit', (event) => {
    if (readyToQuit) {
      return;
    }
    event.preventDefault();
    void endEverything().then(quitForGood);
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
