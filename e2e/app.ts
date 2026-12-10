// Starts the built app for a QA run: a throwaway data folder, a fixed
// appearance, and a window kept off screen so it does not interrupt anyone.

import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import type { SessionState, SessionStatus } from '../src/shared/session-state.ts';
import '../src/preload/api.ts';
import '../src/renderer/src/qa.d.ts';

export const root = resolve(import.meta.dirname, '..');
export const screenshots = join(root, 'e2e', 'screenshots');

export interface RunningApp {
  app: ElectronApplication;
  page: Page;
  dataFolder: string;
}

export interface LaunchOptions {
  appearance?: 'light' | 'dark';
  /** Reuse a data folder to check that something survives a restart */
  dataFolder?: string;
}

export async function launch(options: LaunchOptions = {}): Promise<RunningApp> {
  const dataFolder = options.dataFolder ?? mkdtempSync(join(tmpdir(), 'terminal-app-qa-'));
  mkdirSync(screenshots, { recursive: true });
  const app = await electron.launch({
    args: [root],
    cwd: root,
    // Playwright pretends the system is in light mode unless told otherwise.
    colorScheme: options.appearance ?? 'dark',
    env: {
      ...process.env,
      TERMINAL_APP_QA: '1',
      TERMINAL_APP_HIDDEN: '1',
      TERMINAL_APP_USER_DATA: dataFolder,
      TERMINAL_APP_APPEARANCE: options.appearance ?? 'dark',
    },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-session-row]');
  return { app, page, dataFolder };
}

export async function shot(page: Page, name: string): Promise<void> {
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

/**
 * Puts a session into a fixed state. A real agent cannot be made to "need you"
 * on command, so screenshots of each state are set up this way.
 */
export async function setStatus(
  page: Page,
  id: string,
  state: SessionState,
  extra: Partial<SessionStatus> = {},
): Promise<void> {
  await page.evaluate(
    ([sessionId, nextState, more]) => {
      const now = Date.now();
      window.qa?.store.getState().setStatus(sessionId, {
        state: nextState,
        since: now,
        agent: true,
        topic: '',
        message: '',
        lastOutputAt: now,
        lastInputAt: 0,
        ...more,
      });
    },
    [id, state, extra] as const,
  );
}
