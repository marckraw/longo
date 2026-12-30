// What happens when a change cannot be written to disk: the settings here, the
// groups in groups.spec.ts. Both use the same note.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, shot } from './app.ts';
import { createGroup } from './seed.ts';

const note = (page: Page) => page.getByRole('alert');
const fontSize = async (page: Page): Promise<number | undefined> =>
  page.evaluate(() => window.qa?.store.getState().settings.terminalFontSize);

async function biggerText(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('bigger-text')?.click();
  });
}

test('a setting that could not be saved works, is said out loud and can be saved again', async () => {
  const first = await launch();
  try {
    const { app, page } = first;
    await page.evaluate(() => window.api.qaTools.failSaves(true));
    await biggerText(app);
    await expect.poll(() => fontSize(page)).toBe(14);
    await expect(note(page)).toContainText('Your settings could not be saved.');
    await shot(page, 'settings-save-failed');

    // The groups fail as well: still one note, for both.
    await createGroup(page, 'Backpack', []);
    await expect(note(page)).toHaveCount(1);
    await expect(note(page)).toContainText('Your groups and settings could not be saved.');

    // As long as it cannot be saved, the note stays.
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(note(page)).toBeVisible();

    await page.evaluate(() => window.api.qaTools.failSaves(false));
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(note(page)).toBeHidden();

    // A later change that works does as well as Try again.
    await page.evaluate(() => window.api.qaTools.failSaves(true));
    await biggerText(app);
    await expect(note(page)).toContainText('Your settings could not be saved.');
    await page.evaluate(() => window.api.qaTools.failSaves(false));
    await biggerText(app);
    await expect(note(page)).toBeHidden();
  } finally {
    await first.app.close();
  }

  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect.poll(() => fontSize(second.page)).toBe(16);
  } finally {
    await second.app.close();
  }
});
