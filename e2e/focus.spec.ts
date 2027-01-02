// Focus: saying what you are working on, seeing it at the top of the sidebar,
// being asked when you have not said, and reading it back in the log. A QA run
// cannot wait three quarters of an hour, so it makes the app's focus clock
// later; and it shows no notification on this Mac, so it reads what the app
// would have shown.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { shortDay } from '../src/shared/focus-log.ts';
import { launch, shot } from './app.ts';
import { createGroup, seed } from './seed.ts';

const strip = (page: Page) => page.locator('[data-focus-strip]');
const stripState = (page: Page) => strip(page).getAttribute('data-focus-strip');
const nameField = (page: Page) => page.getByLabel('What you are focusing on');
const later = (page: Page, minutes: number) =>
  page.evaluate((ms) => window.api.qaTools.ageFocus(ms), minutes * 60_000);

/** Does what choosing an item in the menu bar does. */
async function chooseInMenuBar(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, itemId) => {
    Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click();
  }, id);
}

/** Starts a focus through the dialog, as typed, with the length and category as they stand. */
async function startFocus(page: Page, typed: string): Promise<void> {
  await strip(page).click();
  const dialog = page.getByRole('dialog');
  // A focus that is running gives its menu first.
  if (!(await dialog.isVisible())) {
    await page.getByRole('menuitem', { name: 'Start another…' }).click();
  }
  await nameField(page).fill(typed);
  await nameField(page).press('Enter');
  await expect(dialog).toBeHidden();
}

/** Presses Return wherever the keys are, as after typing a category's name, and waits for the dialog to go. */
async function returnStarts(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function finishNow(page: Page): Promise<void> {
  await strip(page).click();
  await page.getByRole('menuitem', { name: 'Finish now' }).click();
  await expect(strip(page)).toHaveAttribute('data-focus-strip', 'none');
}

/** Makes a category from the focus dialog, which leaves it chosen and the keys in the name. */
async function newCategory(page: Page, name: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'New', exact: true }).click();
  await dialog.getByLabel('New category').fill(name);
  await dialog.getByLabel('New category').press('Enter');
  await expect(dialog.getByRole('button', { name, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(dialog.getByLabel('New category')).toHaveCount(0);
  await expect(nameField(page)).toBeFocused();
}

/** Whether the caret is at the end of the name with nothing selected, so that typing adds to it. */
const caretAtEnd = (page: Page): Promise<boolean> =>
  nameField(page).evaluate(
    (field: HTMLInputElement) =>
      field.selectionStart === field.value.length && field.selectionEnd === field.value.length,
  );

test('a focus is named, timed, filed and linked, and the sidebar shows it', async () => {
  const { app, page } = await launch();
  try {
    await seed(page);
    await createGroup(page, 'Backpack', ['Fix preset sync', 'Dependabot triage']);

    // With no focus, the row at the top asks.
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'none');
    await expect(strip(page)).toContainText('What are you focusing on?');
    await expect(strip(page)).toContainText('No focus set');
    await shot(page, 'focus-none');

    await strip(page).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('What are you focusing on?');
    await expect(nameField(page)).toBeFocused();
    // Before you have ever chosen, a focus is 45 minutes.
    await expect(dialog.getByRole('button', { name: '45 min' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // It needs a name.
    await nameField(page).press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText('Say what you are focusing on.');

    await nameField(page).fill('Fix preset sync #backpack');
    await dialog.getByRole('button', { name: '25 min' }).click();
    // A category made here is chosen, and the keys go back to the end of the name.
    await newCategory(page, 'EF work');
    expect(await caretAtEnd(page)).toBe(true);
    // Esc in its field drops only the category, and the keys go back too.
    await dialog.getByRole('button', { name: 'New', exact: true }).click();
    await dialog.getByLabel('New category').fill('Not this one');
    await dialog.getByLabel('New category').press('Escape');
    await expect(dialog.getByLabel('New category')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Not this one' })).toHaveCount(0);
    await expect(nameField(page)).toBeFocused();
    expect(await caretAtEnd(page)).toBe(true);

    // Sessions are linked from a menu: one by one, or a whole group by its name.
    await dialog.locator('[data-link-sessions]').click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Graph view' })).toBeVisible();
    await page.getByRole('menuitem', { name: /Backpack/ }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Fix preset sync' })).toBeChecked();
    await expect(page.getByRole('menuitemcheckbox', { name: 'Dependabot triage' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-focus-links]')).toContainText('Fix preset sync');
    await expect(dialog.locator('[data-focus-links]')).toContainText('Dependabot triage');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-dialog');

    await dialog.getByRole('button', { name: 'Start' }).click();
    await expect(dialog).toBeHidden();

    // The row says what, its category, when it ends and how long is left.
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'focusing');
    await expect(strip(page).locator('[data-focus-title]')).toHaveText('Fix preset sync');
    await expect(strip(page).locator('[data-focus-detail]')).toHaveText(
      /^EF work · until \d\d:\d\d$/,
    );
    await expect(strip(page).locator('[data-focus-time]')).toHaveText('25 min');
    // Its two sessions are marked at the sidebar's edge.
    await expect(page.locator('[data-focus-linked]')).toHaveCount(2);
    await shot(page, 'focus-running');

    // Clicking the row gives the few things you can do to it.
    await strip(page).click();
    await expect(page.getByRole('menuitem', { name: 'Finish now' })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await shot(page, 'focus-menu');
    await page.getByRole('menuitem', { name: 'Add 10 minutes' }).click();
    await expect(strip(page).locator('[data-focus-time]')).toHaveText('35 min');

    // Edit changes the running focus: its name, tags, category and links.
    await strip(page).click();
    await page.getByRole('menuitem', { name: 'Edit…' }).click();
    await expect(dialog).toContainText('Edit focus');
    await expect(nameField(page)).toHaveValue('Fix preset sync #backpack');
    await expect(dialog.getByRole('group', { name: 'For' })).toHaveCount(0);
    await nameField(page).fill('Fix the preset sync #backpack');
    await dialog.getByRole('button', { name: 'Unlink Dependabot triage' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(strip(page).locator('[data-focus-title]')).toHaveText('Fix the preset sync');
    await expect(page.locator('[data-focus-linked]')).toHaveCount(1);

    // The next dialog starts as this focus was left, and offers what you did before.
    await chooseInMenuBar(app, 'focus');
    await expect(dialog).toContainText('Starting this ends Fix the preset sync');
    await expect(dialog.getByRole('button', { name: 'EF work' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Typing a # offers the tags you have used.
    await nameField(page).pressSequentially('Dependabot triage #ba');
    await dialog.locator('[data-tag-suggestions]').getByText('#backpack').click();
    await expect(nameField(page)).toHaveValue('Dependabot triage #backpack ');
    await nameField(page).press('Enter');
    await expect(strip(page).locator('[data-focus-title]')).toHaveText('Dependabot triage');
    // The one before ended, and is the first thing offered next time.
    await finishNow(page);
    await strip(page).click();
    await expect(dialog.locator('[data-recent-focuses]')).toContainText('Dependabot triage');
    await expect(dialog.locator('[data-recent-focuses]')).toContainText('Fix the preset sync');
    await dialog.locator('[data-recent-focuses]').getByText('Fix the preset sync').click();
    await expect(nameField(page)).toHaveValue('Fix the preset sync #backpack');
  } finally {
    await app.close();
  }
});

test('a long focus name is cut short in the dialog, which keeps its width', async () => {
  const { app, page } = await launch();
  try {
    const long = 'Chaperone and the usedby tool: preparing to use it as a system controller';
    await startFocus(page, long);
    await finishNow(page);

    await strip(page).click();
    const dialog = page.getByRole('dialog');
    const recents = dialog.locator('[data-recent-focuses]');
    await expect(recents).toContainText(long);
    await expect(dialog).toHaveCSS('opacity', '1');

    // Nothing in the dialog is wider than the dialog: not the list, not the field.
    const outer = await dialog.boundingBox();
    for (const part of [recents, nameField(page), dialog.getByRole('button', { name: 'Start' })]) {
      const box = await part.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(outer!.x + outer!.width - 20);
    }
    await shot(page, 'focus-dialog-long-recent');
  } finally {
    await app.close();
  }
});

test('when the time runs out the focus keeps counting, and you say what happened', async () => {
  const { app, page } = await launch();
  try {
    await startFocus(page, 'Fix preset sync');
    await expect(strip(page).locator('[data-focus-time]')).toHaveText('45 min');

    // Looking at the dialog and closing it again changes nothing for the focus that is
    // running: when its time is up, the app still asks.
    await chooseInMenuBar(app, 'focus');
    await expect(page.getByRole('dialog')).toContainText('Starting this ends Fix preset sync');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // Its time runs out. macOS is told, and the row counts on, over its time.
    await later(page, 46);
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'over');
    await expect(strip(page)).toContainText('Time is up, still counting');
    await expect
      .poll(() => page.evaluate(() => window.api.qaTools.focusNotices()))
      .toEqual([
        {
          title: 'Time is up: Fix preset sync',
          body: '45 min done. It keeps counting until you say what is next.',
        },
      ]);

    // Once the keys have been still, the app asks what is next. A minute over is just counted.
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Time is up. What now?', { timeout: 15_000 });
    await expect(dialog.locator('[data-focus-context]')).toHaveText(
      '46 min on Fix preset sync is in the log.',
    );
    // Its name is filled in and selected: Enter keeps going on the same thing.
    await expect(nameField(page)).toHaveValue('Fix preset sync');
    await expect(dialog.getByRole('button', { name: 'Keep going' })).toBeVisible();
    await nameField(page).press('Enter');
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'focusing');

    // This time you come back twenty minutes late, and are asked about them first.
    await page.keyboard.press('Shift');
    await later(page, 65);
    await expect(strip(page).locator('[data-focus-time]')).toHaveText('20 min over');
    await shot(page, 'focus-over');
    await expect(dialog).toContainText('Still on Fix preset sync?', { timeout: 15_000 });
    await expect(dialog).toContainText('20 min more have passed');
    await expect(dialog.getByRole('button', { name: 'Yes, make it 1 h 05 min' })).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-still-on-it');
    await dialog.getByRole('button', { name: 'No, keep it at 45 min' }).click();
    await expect(dialog.locator('[data-focus-context]')).toHaveText(
      '45 min on Fix preset sync is in the log.',
    );
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-what-now');

    // Not now is a break. The twenty minutes are time with no focus, and the app holds off.
    await dialog.getByRole('button', { name: 'Not now' }).click();
    await expect(dialog).toBeHidden();
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'drifting');
    await expect(strip(page)).toContainText('No focus for 20 min');
    await page.waitForTimeout(2500);
    await expect(dialog).toBeHidden();

    // Clicking the notification asks the same thing as the row.
    await startFocus(page, 'Release 0.2.4');
    await later(page, 47);
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'over');
    await page.evaluate(() => window.api.qaTools.clickFocusNotice());
    await expect(dialog.locator('[data-focus-context]')).toHaveText(
      '47 min on Release 0.2.4 is in the log.',
    );
  } finally {
    await app.close();
  }
});

test('the menu bar says the focus while it runs, and a click there comes back to it', async () => {
  const { app, page } = await launch();
  const inMenuBar = () => page.evaluate(() => window.api.qaTools.focusInMenuBar());
  const clickThere = () => page.evaluate(() => window.api.qaTools.clickFocusInMenuBar());
  try {
    expect(await inMenuBar()).toBeNull();
    await startFocus(page, 'Review the migration plan #backpack');
    await expect.poll(inMenuBar).toBe('Review the migration pl… · 45 min');

    // While it runs, a click only brings the window forward: there is nothing to ask.
    await clickThere();
    await later(page, 27);
    await expect.poll(inMenuBar).toBe('Review the migration pl… · 18 min');
    await expect(page.getByRole('dialog')).toBeHidden();

    // Over its time it counts up, and a click asks what is next.
    await page.keyboard.press('Shift');
    await later(page, 20);
    await expect.poll(inMenuBar).toBe('Review the migration pl… · 2 min over');
    await clickThere();
    await expect(page.getByRole('dialog')).toContainText('Time is up. What now?');
    // That ended it, so the menu bar has nothing to say.
    await expect.poll(inMenuBar).toBeNull();
  } finally {
    await app.close();
  }
});

test('with no focus for a while the app asks, unless told not to', async () => {
  const asking = await launch();
  try {
    const { page } = asking;
    // A key was pressed a moment ago, so the app holds its question for a few seconds.
    await page.keyboard.press('Shift');
    await later(page, 16);
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'drifting');
    await expect(strip(page)).toContainText('No focus for 16 min');
    await shot(page, 'focus-drifting');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('What are you focusing on?', { timeout: 15_000 });
    await expect(dialog.locator('[data-focus-context]')).toHaveText('No focus for 16 min.');
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-asked');
    // Esc puts it off, and it stays put off.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(2500);
    await expect(dialog).toBeHidden();
    expect(await stripState(page)).toBe('drifting');
  } finally {
    await asking.app.close();
  }

  const quiet = await launch({ appearance: 'light' });
  try {
    const { app, page } = quiet;
    await chooseInMenuBar(app, 'settings');
    const dialog = page.getByRole('dialog');
    const ask = dialog.getByRole('switch', { name: 'Ask what I am focusing on' });
    await expect(ask).toBeChecked();
    await ask.click();
    await expect(ask).not.toBeChecked();
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-setting-light');
    await dialog.getByRole('button', { name: 'Done' }).click();

    // The row still says so, but nothing opens by itself.
    await later(page, 16);
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'drifting');
    await page.waitForTimeout(8000);
    await expect(dialog).toBeHidden();

    // A focus you started still asks what is next when its time is up.
    await startFocus(page, 'Fix preset sync');
    await later(page, 45);
    await expect(dialog).toContainText('Time is up. What now?', { timeout: 15_000 });
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-what-now-light');
  } finally {
    await quiet.app.close();
  }
});

test('the focus log says what you did, by day, and survives a restart', async () => {
  const first = await launch();
  const { dataFolder } = first;
  try {
    const { app, page } = first;
    const dialog = page.getByRole('dialog');

    // Three focuses: half an hour of work, twenty minutes on longo., ten on something else.
    await strip(page).click();
    await nameField(page).fill('Fix preset sync #backpack');
    await newCategory(page, 'EF work');
    // Return for the category, and Return again to start.
    await returnStarts(page);
    await later(page, 30);
    await finishNow(page);

    await strip(page).click();
    await nameField(page).fill('Release 0.2.4 #release');
    await newCategory(page, 'longo.');
    await returnStarts(page);
    await later(page, 20);
    await finishNow(page);

    await strip(page).click();
    await nameField(page).fill('Pay the car insurance');
    // Clicking the chosen category again clears it.
    await dialog.getByRole('button', { name: 'longo.', exact: true }).click();
    await nameField(page).press('Enter');
    await expect(dialog).toBeHidden();
    await later(page, 10);
    await finishNow(page);

    // The log takes the place of the terminal. The sidebar stays.
    await chooseInMenuBar(app, 'focus-log');
    const log = page.locator('[data-focus-log]');
    await expect(log).toBeVisible();
    await expect(strip(page)).toBeVisible();
    const total = log.locator('[data-log-day-total]');
    await expect(total).toHaveText('1 h in 3 focuses');
    await expect(log.locator('[data-log-week-total]')).toHaveText('1 h');
    await expect(log.locator('[data-log-focus]')).toHaveText([
      /Fix preset sync.*#backpack.*EF work.*30 min/,
      /Release 0\.2\.4.*#release.*longo\..*20 min/,
      /Pay the car insurance.*10 min/,
    ]);
    await expect(log.locator('[data-log-parts] li')).toHaveText([
      'EF work30 min',
      'longo.20 min',
      'No category10 min',
    ]);
    await expect(log.locator('[data-log-day-row]')).toHaveText([/^Today, .*1 h$/]);
    await shot(page, 'focus-log');

    // One category, or one tag, narrows everything.
    await log.getByRole('button', { name: 'longo.', exact: true }).click();
    await expect(total).toHaveText('20 min in 1 focus, longo. only');
    await expect(log.locator('[data-log-week-total]')).toHaveText('20 min');
    await shot(page, 'focus-log-one-category');
    await log.getByRole('button', { name: 'All', exact: true }).click();
    await log.locator('[data-tag-filter]').click();
    await page.getByRole('menuitemradio', { name: '#backpack' }).click();
    await expect(total).toHaveText('30 min in 1 focus, #backpack only');
    await log.getByRole('button', { name: 'All', exact: true }).click();
    await expect(total).toHaveText('1 h in 3 focuses');

    // Copy day puts the day on the clipboard as plain text, by category.
    await log.getByRole('button', { name: 'Copy day' }).click();
    expect(await page.evaluate(() => window.api.clipboard.read())).toBe(
      [
        `${shortDay(Date.now())} · 1 h`,
        '',
        'EF work · 30 min',
        '- Fix preset sync (30 min)',
        '',
        'longo. · 20 min',
        '- Release 0.2.4 (20 min)',
        '',
        'No category · 10 min',
        '- Pay the car insurance (10 min)',
      ].join('\n'),
    );

    // A focus in the log can be deleted, with Undo, and changed.
    const insurance = log.locator('[data-log-focus="Pay the car insurance"]');
    await insurance.hover();
    await insurance.getByRole('button', { name: 'More for Pay the car insurance' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(total).toHaveText('50 min in 2 focuses');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(total).toHaveText('1 h in 3 focuses');

    await insurance.hover();
    await insurance.getByRole('button', { name: 'More for Pay the car insurance' }).click();
    await page.getByRole('menuitem', { name: 'Edit…' }).click();
    await expect(dialog).toContainText('Edit focus');
    // A focus that has ended keeps the length and the sessions it had.
    await expect(dialog.getByRole('group', { name: 'For' })).toHaveCount(0);
    await expect(dialog.locator('[data-focus-links]')).toHaveCount(0);
    await nameField(page).fill('Pay the car insurance #home');
    await newCategory(page, 'Personal');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(insurance).toHaveText(/Pay the car insurance.*#home.*Personal.*10 min/);

    // Categories: add, rename and recolour, delete with Undo.
    await log.getByRole('button', { name: 'Categories…' }).click();
    await expect(dialog.locator('[data-category]')).toHaveText([
      /EF work.*1 focus/,
      /longo\..*1 focus/,
      /Personal.*1 focus/,
    ]);
    await dialog.getByRole('button', { name: 'New category' }).click();
    await dialog.getByLabel('Category name').fill('ef WORK');
    await dialog.getByLabel('Category name').press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(
      'You already have a category called EF work. Pick another name.',
    );
    await dialog.getByLabel('Category name').fill('Learning');
    await dialog.getByRole('button', { name: 'slate' }).click();
    await expect(dialog).toHaveCSS('opacity', '1');
    await shot(page, 'focus-categories');
    await dialog.getByLabel('Category name').press('Enter');
    await expect(dialog.locator('[data-category="Learning"]')).toContainText('0 focuses');

    // Esc while naming a category drops the name and leaves the dialog open.
    await dialog.locator('[data-category="Learning"]').hover();
    await dialog.getByRole('button', { name: 'Edit Learning' }).click();
    await dialog.getByLabel('Category name').fill('Reading');
    await dialog.getByLabel('Category name').press('Escape');
    await expect(dialog.locator('[data-category="Learning"]')).toBeVisible();
    await dialog.getByRole('button', { name: 'Edit Learning' }).click();
    await dialog.getByLabel('Category name').fill('Reading');
    await dialog.getByLabel('Category name').press('Enter');
    await expect(dialog.locator('[data-category="Reading"]')).toBeVisible();

    await dialog.locator('[data-category="EF work"]').hover();
    await dialog.getByRole('button', { name: 'Delete EF work' }).click();
    await expect(dialog.getByRole('status')).toContainText(
      'EF work deleted. Its focus has no category now.',
    );
    await expect(log.locator('[data-log-parts]')).toContainText('No category30 min');
    await dialog.getByRole('button', { name: 'Undo' }).click();
    await expect(dialog.locator('[data-category="EF work"]')).toContainText('1 focus');
    // A category whose name was taken while it was gone is not put back over the new one.
    await dialog.locator('[data-category="Reading"]').hover();
    await dialog.getByRole('button', { name: 'Delete Reading' }).click();
    await dialog.getByRole('button', { name: 'New category' }).click();
    await dialog.getByLabel('Category name').fill('Reading');
    await dialog.getByLabel('Category name').press('Enter');
    await expect(dialog.locator('[data-category="Reading"]')).toBeVisible();
    await dialog.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Another category is called Reading now.')).toBeVisible();
    await expect(dialog.getByRole('status')).toContainText('Reading deleted.');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(log.locator('[data-log-parts]')).toContainText('EF work30 min');

    // Command W closes the log, not the session under it.
    await chooseInMenuBar(app, 'close-session');
    await expect(log).toBeHidden();
    await expect(page.locator('[data-session-row]')).toHaveCount(1);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest('[data-terminal-host]')))
      .not.toBeNull();
    await chooseInMenuBar(app, 'focus-log');
    await expect(log).toBeVisible();

    // A focus that is running is in the log as far as it has got.
    await chooseInMenuBar(app, 'focus');
    await nameField(page).fill('Split panes design');
    await nameField(page).press('Enter');
    await expect(log.locator('[data-log-focus="Split panes design"]')).toContainText('now');
    await expect(total).toHaveText('1 h in 4 focuses');

    // Esc goes back to the terminal.
    await page.keyboard.press('Escape');
    await expect(log).toBeHidden();
  } finally {
    await first.app.close();
  }

  // After a restart the log, the categories and the running focus are all still there.
  const again = await launch({ dataFolder });
  try {
    const { app, page } = again;
    await expect(strip(page)).toHaveAttribute('data-focus-strip', 'focusing');
    await expect(strip(page).locator('[data-focus-title]')).toHaveText('Split panes design');
    await chooseInMenuBar(app, 'focus-log');
    const log = page.locator('[data-focus-log]');
    await expect(log.locator('[data-log-focus]')).toHaveCount(4);
    await expect(log.locator('[data-log-parts]')).toContainText('EF work30 min');
    await expect(log.getByRole('button', { name: 'Reading', exact: true })).toBeVisible();
  } finally {
    await again.app.close();
  }
});
