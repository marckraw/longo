// Starts the built app for a QA run: a throwaway data folder, a fixed
// appearance, and a window kept off screen so it does not interrupt anyone.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import type { SessionState, SessionStatus } from '../src/shared/session-state.ts';
import '../src/preload/api.ts';
import '../src/renderer/src/qa.d.ts';

export const root = resolve(import.meta.dirname, '..');
export const screenshots = join(root, 'e2e', 'screenshots');

/** More than quitting ever takes: shells get two seconds, and the window one or so. */
const CLOSE_MS = 20_000;

export interface RunningApp {
  app: ElectronApplication;
  page: Page;
  dataFolder: string;
}

export interface LaunchOptions {
  appearance?: 'light' | 'dark';
  /** Reuse a data folder to check that something survives a restart */
  dataFolder?: string;
  /** More of the environment the app, and so its shells, start with */
  env?: Record<string, string>;
}

/**
 * The setup zsh starts with, instead of your own. A run closes the app while its
 * shells are still starting, and would otherwise kill whatever your files run,
 * half way: pyenv, for one, then leaves a lock that holds up every new shell on
 * this Mac for a minute. It also keeps you out of the pictures, which are public:
 * the prompt names neither you nor your Mac.
 */
function shellSetup(): string {
  const folder = mkdtempSync(join(tmpdir(), 'longo-qa-zsh-'));
  writeFileSync(join(folder, '.zshrc'), "PS1='%1~ %# '\n");
  return folder;
}

export async function launch(options: LaunchOptions = {}): Promise<RunningApp> {
  const dataFolder = options.dataFolder ?? mkdtempSync(join(tmpdir(), 'longo-qa-'));
  mkdirSync(screenshots, { recursive: true });
  // LONGO_EXECUTABLE points the run at a packaged app instead of the build in out/.
  const packaged = process.env['LONGO_EXECUTABLE'];
  // LONGO_QA_SCALE=1 draws the window as a screen that is not Retina does, which is
  // what the machine that builds a release has. A character is then a whole number
  // of pixels wide, 7 where a Retina screen has 7.5, so more columns fit a pane.
  const scale = process.env['LONGO_QA_SCALE'];
  const switches = scale === undefined ? [] : [`--force-device-scale-factor=${scale}`];
  const app = await electron.launch({
    ...(packaged === undefined
      ? { args: [root, ...switches] }
      : { executablePath: packaged, args: switches }),
    cwd: root,
    // Playwright pretends the system is in light mode unless told otherwise.
    colorScheme: options.appearance ?? 'dark',
    env: {
      ...process.env,
      LONGO_QA: '1',
      LONGO_HIDDEN: '1',
      LONGO_USER_DATA: dataFolder,
      LONGO_APPEARANCE: options.appearance ?? 'dark',
      ZDOTDIR: shellSetup(),
      // The stand-in agents are started by name, so no picture shows where this
      // repository is. Whatever the shell: the machine that builds a release has bash.
      PATH: `${process.env['PATH'] ?? '/usr/bin:/bin'}:${join(root, 'e2e', 'fixtures')}`,
      ...options.env,
    },
  });
  // Keep what the main process prints, so a failed start can say how far it got.
  let mainLog = '';
  const keep = (chunk: unknown): void => {
    mainLog += String(chunk);
  };
  app.process().stdout?.on('data', keep);
  app.process().stderr?.on('data', keep);

  let page: Page;
  try {
    page = await app.firstWindow({ timeout: 15_000 });
    await page.waitForSelector('[data-session-row]', { timeout: 15_000 });
  } catch (error) {
    app.process().kill('SIGKILL');
    throw new Error(`The app did not open its window. Its log:\n${mainLog}`, { cause: error });
  }

  // Closing waits for the app to end, for ever if it does not. So that a test
  // says so, and how far the app got, it is given a time here.
  const close = app.close.bind(app);
  app.close = async () => {
    const waiting = new AbortController();
    const closed = await Promise.race([
      close().then(() => true),
      wait(CLOSE_MS, false, { signal: waiting.signal }).catch(() => false),
    ]);
    waiting.abort();
    if (!closed) {
      const stuck = whereItIsStuck(app.process().pid);
      app.process().kill('SIGKILL');
      throw new Error(
        `The app did not quit within ${CLOSE_MS / 1000} s. Its log:\n${mainLog}\n${stuck}`,
      );
    }
    // In a QA run the app writes such an error down and goes on. The test still fails.
    if (mainLog.includes('Nothing caught this error')) {
      throw new Error(`The app ran into an error that nothing caught. Its log:\n${mainLog}`);
    }
  };
  return { app, page, dataFolder };
}

/**
 * Takes a picture of the window. It first waits for the selected session's
 * shell to have printed something, because several shells starting at once can
 * take a few seconds, and a picture of an empty terminal says nothing.
 */
export async function shot(page: Page, name: string): Promise<void> {
  await page
    .waitForFunction(
      () => {
        const id = window.qa?.store.getState().selectedId;
        return (
          id !== null && id !== undefined && (window.qa?.readTerminalText(id) ?? '').trim() !== ''
        );
      },
      undefined,
      { timeout: 10_000 },
    )
    .catch(() => undefined);
  await page.screenshot({ path: join(screenshots, `${name}.png`), scale: 'css' });
}

/** The ids of the sessions, in the order the sidebar lists them. */
export async function sessionIds(page: Page): Promise<Array<string>> {
  return page
    .locator('[data-session-row]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-session-row') ?? ''));
}

export async function selectedSessionId(page: Page): Promise<string> {
  const id = await page.evaluate(() => window.qa?.store.getState().selectedId ?? null);
  if (id === null) {
    throw new Error('No session is selected');
  }
  return id;
}

export async function terminalText(page: Page, id: string): Promise<string> {
  return page.evaluate((sessionId) => window.qa?.readTerminalText(sessionId) ?? '', id);
}

/** The colours and the contrast a session's terminal was given. */
export async function terminalLook(
  page: Page,
  id: string,
): Promise<{ theme: unknown; minimumContrastRatio: number | undefined } | null> {
  return page.evaluate((sessionId) => window.qa?.terminalLook(sessionId) ?? null, id);
}

/**
 * Puts a session into a fixed state. A real agent cannot be made to "need you"
 * on command, so screenshots of each state are set up this way.
 */
export async function pinStatus(
  page: Page,
  id: string,
  state: SessionState,
  extra: Partial<SessionStatus> = {},
): Promise<void> {
  await page.evaluate(
    ([sessionId, nextState, more]) => {
      const now = Date.now();
      window.qa?.store.getState().pinStatus(sessionId, {
        state: nextState,
        since: now,
        agent: true,
        topic: '',
        message: '',
        lastOutputAt: now,
        lastInputAt: 0,
        titleSays: null,
        titleAt: 0,
        asking: false,
        busy: false,
        error: '',
        workedAt: 0,
        record: null,
        ...more,
      });
    },
    [id, state, extra] as const,
  );
}

/** What the app's main thread is doing, as macOS sees it. */
function whereItIsStuck(pid: number | undefined): string {
  try {
    const seen = execFileSync('/usr/bin/sample', [String(pid), '1', '-mayDie'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 60_000,
    });
    const from = seen.indexOf('Call graph:');
    return seen.slice(from, from + 12_000);
  } catch (error) {
    return `Could not look at it: ${String(error)}`;
  }
}
