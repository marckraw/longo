// Keeps the app up to date. It asks GitHub for a newer release, downloads it in
// the background, and tells the window when it is ready. Nothing restarts on its
// own: a restart ends every session, so that is always the user's call. An
// update that is ignored is installed the next time the app quits.

import { app, dialog } from 'electron';
import electronUpdater from 'electron-updater';
import { log } from './logger.ts';

const { autoUpdater } = electronUpdater;

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

export interface Updates {
  /** The version that has been downloaded and is waiting for a restart, or null */
  ready: () => string | null;
  /** Restarts into the waiting update. The caller has to end the sessions first. */
  restartIntoUpdate: () => void;
  /** Checks now, because the user asked, and tells them what it found */
  checkAndTell: () => Promise<void>;
}

async function tell(message: string, detail: string): Promise<void> {
  await dialog.showMessageBox({ type: 'info', message, detail, buttons: ['OK'] });
}

export function startUpdates(onReady: () => void): Updates {
  let readyVersion: string | null = null;

  // A development build has no release to compare itself with.
  if (!app.isPackaged) {
    return {
      ready: () => null,
      restartIntoUpdate: () => undefined,
      checkAndTell: () =>
        tell('This is a development build', 'Only the installed app updates itself.'),
    };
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

  const checkAndTell = async (): Promise<void> => {
    const current = app.getVersion();
    if (readyVersion !== null) {
      await tell(`Version ${readyVersion} is ready`, 'Restart the app to start using it.');
      return;
    }
    try {
      const found = await autoUpdater.checkForUpdates();
      if (found?.isUpdateAvailable === true) {
        const { version } = found.updateInfo;
        await tell(`Version ${version} is downloading`, 'You will be told when it is ready.');
        return;
      }
      await tell('You are up to date', `Version ${current} is the newest.`);
    } catch (error) {
      log.warn('Could not check for updates', error);
      await tell('Could not check for updates', 'Check your connection and try again.');
    }
  };

  return {
    ready: () => readyVersion,
    restartIntoUpdate: () => autoUpdater.quitAndInstall(),
    checkAndTell,
  };
}
