// Sessions you have stopped using: their rows say so, a line at the foot of the
// sidebar offers to tidy up, and the list closes the ones you tick. A QA run
// cannot wait two days, so it makes it longer since every session was touched.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, pinStatus, sessionIds, shot } from './app.ts';

const DAY = 86_400_000;

const row = (page: Page, id: string) => page.locator(`[data-session-row="${id}"]`);
const detail = (page: Page, id: string) => row(page, id).locator('[data-session-detail]');
const line = (page: Page) => page.locator('[data-tidy-line]');
const older = (page: Page, days: number) =>
  page.evaluate((ms) => window.api.qaTools.ageSessions(ms), days * DAY);

async function openSettings(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('settings')?.click();
  });
}

test('sessions you stopped using say so, and tidying up closes the ones you tick', async () => {
  const { app, page } = await launch();
  try {
    for (let added = 0; added < 4; added++) {
      await page.getByRole('button', { name: 'New session' }).click();
    }
    await expect(page.locator('[data-session-row]')).toHaveCount(5);
    const [audit, working, shell, overview, plain] = await sessionIds(page);
    if (!audit || !working || !shell || !overview || !plain) {
      throw new Error('Expected five sessions');
    }
    await pinStatus(page, audit, 'done', { topic: 'Claude skills and MCP audit' });
    await pinStatus(page, working, 'working', { topic: 'Move the skills to backpack' });
    await pinStatus(page, overview, 'done', { topic: 'Oxide RFD 801 overview' });

    // Sessions that were only just started are not untouched, and nothing offers to tidy up.
    await expect(page.locator('[data-untouched]')).toHaveCount(0);
    await expect(line(page)).toHaveCount(0);

    // Four days pass. Two sessions are touched then, and two more days pass.
    await older(page, 4);
    await page.evaluate((ids) => window.api.sessions.touch(ids), [overview, plain]);
    await older(page, 2);

    // A row that has gone untouched says for how long, and its agent's mark loses its colour.
    await expect(detail(page, audit)).toHaveText('Untouched for 6 days');
    await expect(detail(page, shell)).toHaveText('Untouched for 6 days');
    await expect(detail(page, overview)).toHaveText('Untouched for 2 days');
    await expect(detail(page, plain)).toHaveText('Untouched for 2 days');
    await expect(row(page, audit).locator('[data-mark] [role="img"]')).toHaveClass(
      /text-ink-faint/,
    );
    // A session at work is in use, however long it has been.
    await expect(row(page, working)).not.toHaveAttribute('data-untouched');
    await expect(detail(page, working)).toContainText('Working');
    await expect(line(page)).toContainText('4 untouched sessions');
    await shot(page, 'untouched-rows');

    // Typing in a session touches it. Looking at it does not.
    await row(page, plain).click();
    await expect(row(page, plain)).toHaveAttribute('data-untouched', 'true');
    await page.keyboard.type('x');
    await expect(row(page, plain)).not.toHaveAttribute('data-untouched');
    await expect(line(page)).toContainText('3 untouched sessions');

    // The list has them all, the longest first, all ticked.
    await line(page).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('3 sessions untouched for 2 days or more');
    const items = dialog.locator('[data-untouched-list] li');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('Claude skills and MCP audit');
    await expect(items.nth(0)).toContainText('6 days');
    await expect(items.nth(2)).toContainText('Oxide RFD 801 overview');
    await expect(items.nth(2)).toContainText('2 days');
    await expect(dialog.getByRole('button', { name: 'Close 3 sessions' })).toBeVisible();

    // One is kept: the button closes the other two.
    await items.nth(1).locator('label').click();
    await expect(items.nth(1).getByRole('checkbox')).not.toBeChecked();
    await expect(dialog).toHaveCSS('opacity', '1');
    // The tick fades out. The picture waits for it, away from the row.
    await page.mouse.move(10, 400);
    await page.waitForTimeout(300);
    await shot(page, 'untouched-tidy');
    await dialog.getByRole('button', { name: 'Close 2 sessions' }).click();
    await expect(dialog).toBeHidden();

    await expect(page.locator('[data-session-row]')).toHaveCount(3);
    await expect(row(page, audit)).toHaveCount(0);
    await expect(row(page, overview)).toHaveCount(0);
    await expect(page.getByText('Closed 2 sessions.')).toBeVisible();
    // The one that was kept counts as touched now, so nothing is left to tidy.
    await expect(row(page, shell)).not.toHaveAttribute('data-untouched');
    await expect(line(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('keeping every session closes none, and the line goes away', async () => {
  const { app, page } = await launch();
  try {
    await page.getByRole('button', { name: 'New session' }).click();
    await expect(page.locator('[data-session-row]')).toHaveCount(2);
    await older(page, 3);
    await expect(line(page)).toContainText('2 untouched sessions');

    await line(page).click();
    const dialog = page.getByRole('dialog');
    // Not now changes nothing.
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(dialog).toBeHidden();
    await expect(line(page)).toContainText('2 untouched sessions');

    await line(page).click();
    for (const item of await dialog.locator('[data-untouched-list] li label').all()) {
      await item.click();
    }
    await dialog.getByRole('button', { name: 'Keep all' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-session-row]')).toHaveCount(2);
    await expect(line(page)).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('the time is kept through a restart, and Settings changes it or turns it off', async () => {
  const first = await launch();
  const [id] = await sessionIds(first.page);
  if (!id) {
    throw new Error('Expected a session');
  }
  await older(first.page, 3);
  await expect(detail(first.page, id)).toHaveText('Untouched for 3 days');
  await first.app.close();

  const { app, page } = await launch({ dataFolder: first.dataFolder });
  try {
    // The session came back with a new shell, and is still three days untouched.
    await expect(detail(page, id)).toHaveText('Untouched for 3 days');
    await expect(line(page)).toContainText('1 untouched session');

    await openSettings(app);
    const dialog = page.getByRole('dialog');
    const choice = (name: string) => dialog.getByRole('button', { name, exact: true });
    await expect(choice('2 days')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog).toHaveCSS('opacity', '1');
    await choice('2 days').scrollIntoViewIfNeeded();
    await shot(page, 'untouched-setting');

    await choice('1 week').click();
    await expect(row(page, id)).not.toHaveAttribute('data-untouched');
    await expect(line(page)).toHaveCount(0);
    await choice('1 day').click();
    await expect(detail(page, id)).toHaveText('Untouched for 3 days');
    await choice('Never').click();
    await expect(row(page, id)).not.toHaveAttribute('data-untouched');
    await expect(line(page)).toHaveCount(0);
  } finally {
    await app.close();
  }

  // The choice is kept too.
  const third = await launch({ dataFolder: first.dataFolder });
  try {
    await expect(row(third.page, id)).not.toHaveAttribute('data-untouched');
    await openSettings(third.app);
    await expect(
      third.page.getByRole('dialog').getByRole('button', { name: 'Never', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await third.app.close();
  }
});
