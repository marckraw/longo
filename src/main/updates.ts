// Keeps the app up to date. It asks GitHub for a newer release, downloads it in
// the background, and tells the window when it is ready. Nothing restarts on its
// own: a restart ends every session, so that is always the user's call. An
// update that is ignored is installed the next time the app quits.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { log } from './logger.ts';

const run = promisify(execFile);
const { autoUpdater } = electronUpdater;

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
/** The Keychain item that holds a GitHub token allowed to read the releases. */
const KEYCHAIN_SERVICE = 'terminal-app-updates';

export interface Updates {
  /** The version that has been downloaded and is waiting for a restart, or null */
  ready: () => string | null;
  /** Restarts into the waiting update. The caller has to end the sessions first. */
  restartIntoUpdate: () => void;
}

/**
 * The releases live in a private repository, so reading them takes a token.
 * It is never kept in the app. It comes from the Keychain, if one was put there:
 *   security add-generic-password -s terminal-app-updates -a github -w <token>
 * and otherwise from the GitHub command-line tool, if this Mac is signed in to it.
 */
async function readToken(): Promise<string | null> {
  const sources: Array<[command: string, args: Array<string>]> = [
    ['security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w']],
    // An app started from the Dock has a bare PATH, so the usual places are named.
    ['/opt/homebrew/bin/gh', ['auth', 'token']],
    ['/usr/local/bin/gh', ['auth', 'token']],
  ];
  for (const [command, args] of sources) {
    try {
      const { stdout } = await run(command, args);
      const token = stdout.trim();
      if (token !== '') {
        return token;
      }
    } catch {
      // Not there: try the next place.
    }
  }
  return null;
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

  const check = async (): Promise<void> => {
    const token = await readToken();
    if (token !== null) {
      process.env['GH_TOKEN'] = token;
    }
    await autoUpdater.checkForUpdates();
  };
  const checkQuietly = (): void => {
    // Being offline, or having no token yet, is not worth interrupting anyone for.
    check().catch((error: unknown) => log.warn('Could not check for updates', error));
  };

  checkQuietly();
  setInterval(checkQuietly, CHECK_EVERY_MS).unref();

  return {
    ready: () => readyVersion,
    restartIntoUpdate: () => autoUpdater.quitAndInstall(),
  };
}
