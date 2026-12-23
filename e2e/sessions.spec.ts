// Starting a session and closing one: where a new one starts, and when closing asks first.

import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, pinStatus, selectedSessionId, sessionIds, shot, terminalText } from './app.ts';

const rows = (page: Page) => page.locator('[data-session-row]');
const row = (page: Page, id: string) => page.locator(`[data-session-row="${id}"]`);

async function run(page: Page, command: string): Promise<void> {
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

/** Command W, by way of the menu it lives in. */
async function pressCommandW(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('close-session')?.click();
  });
}

test('a new session starts in the folder of the one you are in', async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'longo-folder-')));
  const { app, page } = await launch();
  try {
    const first = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, first)).not.toBe('');
    await run(page, `cd ${folder}`);
    await expect(row(page, first)).toContainText(`Idle in ${folder}`);

    await page.getByRole('button', { name: 'New session' }).click();
    await expect(rows(page)).toHaveCount(2);
    const second = await selectedSessionId(page);
    expect(second).not.toBe(first);
    await expect(row(page, second)).toContainText(`Idle in ${folder}`);
    await expect.poll(() => terminalText(page, second)).not.toBe('');
    await run(page, 'echo "here: $(pwd)"');
    await expect.poll(() => terminalText(page, second)).toContain(`here: ${folder}\n`);
  } finally {
    await app.close();
  }
});

test('the folder is known when a program was started right after going there', async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'longo-folder-')));
  const { app, page } = await launch();
  try {
    const first = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, first)).not.toBe('');
    // The shell is not seen at its prompt again after it moved: the program is in the way.
    await run(page, `cd ${folder} && sleep 60`);
    await expect(row(page, first)).toContainText(`Running in ${folder}`);

    await page.getByRole('button', { name: 'New session' }).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(row(page, await selectedSessionId(page))).toContainText(`Idle in ${folder}`);
  } finally {
    await app.close();
  }
});

test('closing asks first when a command is still running', async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'longo-folder-')));
  const { app, page } = await launch();
  try {
    await page.getByRole('button', { name: 'New session' }).click();
    await expect(rows(page)).toHaveCount(2);
    const id = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, id)).not.toBe('');
    await run(page, `cd ${folder} && sleep 300`);
    await expect(row(page, id)).toContainText(`Running in ${folder}`);

    // Command W names the program and where it runs, and Cancel leaves it running.
    await pressCommandW(app);
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText('Close sleep?');
    await expect(question).toContainText(
      `sleep is still running in ${folder}. Closing the session stops it.`,
    );
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toBeHidden();
    await expect(row(page, id)).toContainText(`Running in ${folder}`);

    // The row's own menu asks too, and a yes closes it.
    await row(page, id).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Close session' }).click();
    await question.getByRole('button', { name: 'Close session' }).click();
    await expect(rows(page)).toHaveCount(1);

    // A command that has just been stopped is not asked about, though the row still names it.
    const last = await selectedSessionId(page);
    await run(page, 'clear && sleep 300');
    await expect(row(page, last)).toContainText('Running in');
    await pressCommandW(app);
    await expect(question).toContainText('sleep is still running in ~.');
    await expect(question).toHaveCSS('opacity', '1');
    await shot(page, 'close-session-command');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toBeHidden();
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.press('Control+C');
    await expect.poll(() => terminalText(page, last)).toContain('^C');
    await pressCommandW(app);
    await expect(rows(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('closing asks first when the agent is in the middle of a turn', async () => {
  const { app, page } = await launch();
  try {
    await page.getByRole('button', { name: 'New session' }).click();
    await expect(rows(page)).toHaveCount(2);
    const [working, plain] = await sessionIds(page);
    if (!working || !plain) {
      throw new Error('Expected two sessions');
    }
    await pinStatus(page, working, 'working', { topic: 'Graph view' });
    await row(page, working).click();

    // Command W on a session whose agent is working asks, and Cancel leaves it be.
    await pressCommandW(app);
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText('Close Graph view?');
    await expect(question).toContainText('Its agent is still working.');
    await expect(question).toHaveCSS('opacity', '1');
    await shot(page, 'close-session-dialog');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toBeHidden();
    await expect(rows(page)).toHaveCount(2);

    // So does the row's own menu, with the words for an agent that is waiting on you.
    await pinStatus(page, working, 'needs-you', { topic: 'Graph view' });
    await row(page, working).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Close session' }).click();
    await expect(question).toContainText('Its agent is waiting for your answer.');
    await question.getByRole('button', { name: 'Close session' }).click();
    await expect(rows(page)).toHaveCount(1);

    // A session with nothing in the middle of a turn closes at once.
    expect(await selectedSessionId(page)).toBe(plain);
    await pressCommandW(app);
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByText('No sessions are open.')).toBeVisible();
  } finally {
    await app.close();
  }
});
