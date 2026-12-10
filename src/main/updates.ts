// Keeps the app up to date. It asks GitHub for a newer release, downloads it in
// the background, and tells the window when it is ready. Nothing restarts on its
// own: a restart ends every session, so that is always the user's call. An
// update that is ignored is installed the next time the app quits.

import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { log } from './logger.ts';

const { autoUpdater } = electronUpdater;

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

export interface Updates {
  /** The version that has been downloaded and is waiting for a restart, or null */
  ready: () => string | null;
  /** Restarts into the waiting update. The caller has to end the sessions first. */
  restartIntoUpdate: () => void;
}

export function startUpdates(onReady: () => void): Updates {
  let readyVersion: string | null = null;

  // A development build has no release to compare itself with.
  if (!app.isPackaged) {
    return { ready: () => null, restartIntoUpdate: () => undefined };
  }

  autoUpdater.logger = {
    info: (message: unknown) => log.info(`Updates: ${String(message)}`),
    warn: (message: unknown) => log.warn(`Updates: ${String(message)}`),
    error: (message: unknown) => log.error(`Updates: ${String(message)}`),
    debug: () => undefined,
  };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    readyVersion = info.version;
    onReady();
  });

  const checkQuietly = (): void => {
    // Being offline is not worth interrupting anyone for.
    autoUpdater
      .checkForUpdates()
      .catch((error: unknown) => log.warn('Could not check for updates', error));
  };

  checkQuietly();
  setInterval(checkQuietly, CHECK_EVERY_MS).unref();

  return {
    ready: () => readyVersion,
    restartIntoUpdate: () => autoUpdater.quitAndInstall(),
  };
}
