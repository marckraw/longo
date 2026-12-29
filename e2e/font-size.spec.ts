// The terminal's font size: the View menu's keys and the row in Settings change
// it for every terminal, the shell is told its new columns, it stops at either
// end, and it is kept through a restart.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, selectedSessionId, shot, terminalText } from './app.ts';

const row = (page: Page, id: string) => page.locator(`[data-session-row="${id}"]`);

/** A shortcut, by way of the menu item it belongs to, pressed as many times as quickly as it can be. */
async function menu(app: ElectronApplication, id: string, times = 1): Promise<void> {
  await app.evaluate(
    ({ Menu }, [itemId, count]) => {
      for (let press = 0; press < count; press++) {
        Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click();
      }
    },
    [id, times] as const,
  );
}

async function fontSize(page: Page): Promise<number> {
  return page.evaluate(() => window.qa?.store.getState().settings.terminalFontSize ?? 0);
}

/** What `stty size` printed: the rows and columns the shell was told. */
const SAID_SIZE = /size (\d+) (\d+)/g;

/**
 * How many columns the shell on screen has been told it has, as it says itself.
 * The command typed does not match what it prints: it has no digits.
 */
async function shellColumns(page: Page, id: string): Promise<number> {
  const said = async () => [...(await terminalText(page, id)).matchAll(SAID_SIZE)];
  const before = (await said()).length;
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type('echo "size $(stty size)"');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await said()).length).toBeGreaterThan(before);
  return Number((await said()).at(-1)?.[2]);
}

async function openSettings(app: ElectronApplication, page: Page) {
  await menu(app, 'settings');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();
  // It fades in; a picture taken before it has finished shows it half there.
  await expect(dialog).toHaveCSS('opacity', '1');
  return dialog;
}

test('the terminal is as big as you make it, within its limits, and stays that way', async () => {
  test.setTimeout(120_000);
  const first = await launch();
  const { app, page } = first;
  const one = await selectedSessionId(page);
  await expect.poll(() => terminalText(page, one)).not.toBe('');

  // The View menu has the keys, in a group of their own; Command = needs no Shift.
  const items = await app.evaluate(({ Menu }) =>
    ['bigger-text', 'bigger-text-equals', 'smaller-text', 'normal-text-size'].map((id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id);
      return { id, label: item?.label, accelerator: item?.accelerator, visible: item?.visible };
    }),
  );
  expect(items).toEqual([
    { id: 'bigger-text', label: 'Bigger Text', accelerator: 'Command+Plus', visible: true },
    { id: 'bigger-text-equals', label: 'Bigger Text', accelerator: 'Command+=', visible: false },
    { id: 'smaller-text', label: 'Smaller Text', accelerator: 'Command+-', visible: true },
    { id: 'normal-text-size', label: 'Normal Text Size', accelerator: 'Command+0', visible: true },
  ]);

  // 13 to start with.
  expect(await fontSize(page)).toBe(13);
  const usual = await shellColumns(page, one);

  // A second session; the first is off screen now. Three quick presses are three points.
  await page.getByRole('button', { name: 'New session' }).click();
  const two = await selectedSessionId(page);
  expect(two).not.toBe(one);
  await expect.poll(() => terminalText(page, two)).not.toBe('');
  await menu(app, 'bigger-text', 3);
  await expect.poll(() => fontSize(page)).toBe(16);
  const bigger = await shellColumns(page, two);
  expect(bigger).toBeLessThan(usual);
  await shot(page, 'terminal-bigger-text');

  // The one that was off screen has the new size too once it is shown, and its shell is told.
  await row(page, one).click();
  expect(await shellColumns(page, one)).toBe(bigger);

  // Back to the usual size, and down to the smallest, where it stops.
  await menu(app, 'normal-text-size');
  await expect.poll(() => fontSize(page)).toBe(13);
  expect(await shellColumns(page, one)).toBe(usual);
  await menu(app, 'smaller-text', 6);
  await expect.poll(() => fontSize(page)).toBe(9);
  expect(await shellColumns(page, one)).toBeGreaterThan(usual);
  await menu(app, 'normal-text-size');
  await expect.poll(() => fontSize(page)).toBe(13);

  // Settings opens at the top, Terminal first, with Done taking the keys.
  const dialog = await openSettings(app, page);
  const sections = dialog.locator('[data-settings-sections]');
  const size = dialog.getByRole('group', { name: 'Font size' });
  const smaller = size.getByRole('button', { name: 'Smaller text' });
  const biggerButton = size.getByRole('button', { name: 'Bigger text' });
  const said = size.getByRole('status');
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused();
  expect(await sections.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(dialog.getByRole('heading', { name: 'Terminal' })).toBeInViewport();
  await expect(said).toHaveText('Font size 13');
  await shot(page, 'settings-font-size');

  // Its buttons go a point at a time, and the one at either end is switched off.
  for (let press = 0; press < 4; press++) {
    await smaller.click();
  }
  await expect(said).toHaveText('Font size 9');
  await expect(smaller).toBeDisabled();
  await expect(biggerButton).toBeEnabled();
  for (let press = 0; press < 15; press++) {
    await biggerButton.click();
  }
  await expect(said).toHaveText('Font size 24');
  await expect(biggerButton).toBeDisabled();
  await expect(smaller).toBeEnabled();
  expect(await fontSize(page)).toBe(24);

  // The keys work with the dialog open, and so does Command = without Shift.
  await menu(app, 'normal-text-size');
  await expect(said).toHaveText('Font size 13');
  await menu(app, 'bigger-text-equals', 2);
  await expect(said).toHaveText('Font size 15');

  // Scrolled to the end, the title and Done are still where they were.
  await sections.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeInViewport();
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeInViewport();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  const chosen = await shellColumns(page, one);
  expect(chosen).toBeLessThan(usual);
  await app.close();

  // After a restart the size is the one you chose, for the terminals that come back.
  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect.poll(() => fontSize(second.page)).toBe(15);
    await row(second.page, one).click();
    expect(await shellColumns(second.page, one)).toBe(chosen);
    const again = await openSettings(second.app, second.page);
    await expect(again.getByRole('group', { name: 'Font size' }).getByRole('status')).toHaveText(
      'Font size 15',
    );
  } finally {
    await second.app.close();
  }
});
