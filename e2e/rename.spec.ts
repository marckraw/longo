import { expect, test } from '@playwright/test';
import { launch, selectedSessionId, shot } from './app.ts';

test('a session can be given a name, which stays, and can go back to automatic', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    const row = page.locator(`[data-session-row="${id}"]`);
    const name = row.locator('[data-session-name]');
    const field = row.locator('[data-session-name-field]');
    const automatic = (await name.textContent()) ?? '';
    expect(automatic).not.toBe('');

    // From the right-click menu.
    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename…' }).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(automatic);
    await page.keyboard.type('Backpack release');
    await shot(page, 'session-rename');
    await page.keyboard.press('Enter');
    await expect(name).toHaveText('Backpack release');
    await expect(page.locator('[data-pane-title]')).toHaveText('Backpack release');

    // The name stays when the session goes on to run something else.
    await page.keyboard.type('sleep 4');
    await page.keyboard.press('Enter');
    // Its name no longer says what it runs, so its detail does.
    await expect(row).toContainText('Running sleep in');
    await expect(name).toHaveText('Backpack release');

    // By double-click, and Esc leaves the name as it was.
    await row.dblclick();
    await expect(field).toBeFocused();
    await page.keyboard.type('Something else');
    await page.keyboard.press('Escape');
    await expect(name).toHaveText('Backpack release');

    // An empty name goes back to naming the session automatically.
    await row.dblclick();
    await expect(field).toBeFocused();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect(name).not.toHaveText('Backpack release');

    // And so does the menu.
    await row.dblclick();
    await expect(field).toBeFocused();
    await page.keyboard.type('Again');
    await page.keyboard.press('Enter');
    await expect(name).toHaveText('Again');
    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Use automatic name' }).click();
    await expect(name).not.toHaveText('Again');
  } finally {
    await app.close();
  }
});
