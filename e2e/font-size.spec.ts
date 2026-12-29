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

/** How many times the shell has been asked its size, so each answer can be told apart. */
let asked = 0;

/**
 * How many columns the shell on screen has been told it has, as it says itself.
 * It clears the screen first and then sleeps, so the screen shows its answer and
 * no prompt: a prompt can carry the name of the Mac and of the account, and the
 * pictures are public. The command typed does not match the answer: it has no digits.
 */
async function shellColumns(page: Page, id: string): Promise<number> {
  asked += 1;
  const answer = new RegExp(`size-${asked} (\\d+) (\\d+)`);
  await page.locator('[data-terminal-host]').click();
  // Whatever the last question left sleeping is stopped first.
  await page.keyboard.press('Control+C');
  await page.keyboard.type(`clear && echo "size-${asked} $(stty size)" && sleep 300`);
  await page.keyboard.press('Enter');
  await expect.poll(async () => answer.test(await terminalText(page, id))).toBe(true);
  return Number(answer.exec(await terminalText(page, id))?.[2]);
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
  // It is selected once the main process has made it.
  await expect.poll(() => selectedSessionId(page)).not.toBe(one);
  const two = await selectedSessionId(page);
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
  expect(await shellColumns(page, one)).toBe(usual);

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

  // In a short window the sections scroll, and the title and Done stay where they are.
  const title = dialog.getByRole('heading', { name: 'Settings' });
  const done = dialog.getByRole('button', { name: 'Done' });
  const terminalHeading = dialog.getByRole('heading', { name: 'Terminal' });
  const windowSize = await app.evaluate(({ BrowserWindow }) => {
    const [main] = BrowserWindow.getAllWindows();
    const [width = 0, height = 0] = main?.getContentSize() ?? [];
    main?.setContentSize(width, 600);
    return { width, height };
  });
  await expect
    .poll(() => sections.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBeGreaterThan(0);
  const before = {
    title: await title.boundingBox(),
    done: await done.boundingBox(),
    terminal: await terminalHeading.boundingBox(),
  };
  await sections.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  expect(await sections.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await terminalHeading.boundingBox())?.y).toBeLessThan(before.terminal?.y ?? 0);
  expect(await title.boundingBox()).toEqual(before.title);
  expect(await done.boundingBox()).toEqual(before.done);
  await expect(title).toBeInViewport();
  await expect(done).toBeInViewport();
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, windowSize);

  await done.click();
  await expect(dialog).toBeHidden();
  const chosen = await shellColumns(page, one);
  expect(chosen).toBeLessThan(usual);
  // The sleep is stopped, so that after the restart there is nothing to offer.
  await page.keyboard.press('Control+C');
  await app.close();

  // After a restart the size is the one you chose, for the terminals that come back.
  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect.poll(() => fontSize(second.page)).toBe(15);
    await row(second.page, one).click();
    // The new shell has drawn its prompt under what was there.
    await expect
      .poll(() => terminalText(second.page, one), { timeout: 15_000 })
      .toMatch(/Restored\.[^\n]*\n\s*\S/);
    expect(await shellColumns(second.page, one)).toBe(chosen);
    const again = await openSettings(second.app, second.page);
    await expect(again.getByRole('group', { name: 'Font size' }).getByRole('status')).toHaveText(
      'Font size 15',
    );
  } finally {
    await second.app.close();
  }
});

/** The numbered line that starts in the top row of the screen, or nothing if none does. */
async function lineInTopRow(page: Page, id: string): Promise<string> {
  return page.evaluate((sessionId) => {
    const size = window.qa?.store.getState().settings.terminalFontSize ?? 0;
    const top = document.querySelector('.xterm-screen')?.getBoundingClientRect().top ?? 0;
    for (let number = 100; number < 400; number++) {
      const point = window.qa?.pointOfTerminalText(sessionId, `line-${number}`);
      // A row is 1.6 times the font size high, and the point is in its middle.
      if (point && point.y < top + size * 1.6) {
        return `line-${number}`;
      }
    }
    return '';
  }, id);
}

test('scrolled back, you stay at the line you were reading when the text changes size', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, id)).not.toBe('');
    await page.locator('[data-terminal-host]').click();
    // Each line is one row at 13 points and two at 16.
    await page.keyboard.type(
      String.raw`clear; for i in {100..399}; do printf "line-$i %0135d\n" 0; done; sleep 300`,
    );
    await page.keyboard.press('Enter');
    await expect.poll(() => terminalText(page, id)).toContain('line-399');
    const atBottom = await lineInTopRow(page, id);
    for (let pages = 0; pages < 4; pages++) {
      await page.keyboard.press('Shift+PageUp');
    }
    await expect.poll(() => lineInTopRow(page, id)).not.toBe(atBottom);
    const reading = await lineInTopRow(page, id);
    expect(reading).not.toBe('');

    await menu(app, 'bigger-text', 3);
    await expect.poll(() => fontSize(page)).toBe(16);
    await expect.poll(() => lineInTopRow(page, id)).toBe(reading);
    await menu(app, 'smaller-text', 5);
    await expect.poll(() => fontSize(page)).toBe(11);
    await expect.poll(() => lineInTopRow(page, id)).toBe(reading);

    // Off screen while the size changes, it is at the same line when you come back.
    await page.getByRole('button', { name: 'New session' }).click();
    await expect.poll(() => selectedSessionId(page)).not.toBe(id);
    await menu(app, 'bigger-text', 4);
    await expect.poll(() => fontSize(page)).toBe(15);
    await row(page, id).click();
    await expect.poll(() => lineInTopRow(page, id)).toBe(reading);
  } finally {
    await app.close();
  }
});
