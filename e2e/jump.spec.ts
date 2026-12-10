// Jump to a session, driven the way a person would: the sidebar row or Command K,
// a few letters, the arrow keys and Enter.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, selectedSessionId, shot } from './app.ts';
import type { RunningApp } from './app.ts';
import { createGroup, heading, seed } from './seed.ts';

const field = (page: Page) => page.locator('[data-jump-field]');
const options = (page: Page) => page.getByRole('option');
const typingArea = (page: Page) => page.locator('[data-terminal-host] .xterm-helper-textarea');

/** The seven sessions of the designs, in the groups the designs put them in. */
async function arrange(page: Page): Promise<Array<string>> {
  const ids = await seed(page);
  await createGroup(page, 'Second brain', ['Graph view']);
  await createGroup(page, 'Backpack', [
    'Fix preset sync',
    'Dependabot triage',
    'Festive logo swap',
  ]);
  return ids;
}

async function openFromSidebar(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Jump to a session' }).click();
  await expect(field(page)).toBeFocused();
  // It fades in; a picture taken before it has finished shows it half there.
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
}

/** Command K, by way of the menu it lives in. */
async function pressCommandK(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('jump')?.click();
  });
}

async function names(page: Page): Promise<Array<string>> {
  return options(page).locator('[data-jump-name]').allTextContents();
}

test.describe('jump to a session', () => {
  let running: RunningApp;
  let page: Page;
  let ids: Array<string>;

  test.beforeEach(async () => {
    running = await launch({ plainShell: true });
    page = running.page;
    ids = await arrange(page);
  });

  test.afterEach(async () => {
    await running.app.close();
  });

  test('lists what needs you first, finds sessions as you type, and jumps on Enter', async () => {
    await openFromSidebar(page);

    // Nothing typed: every session, the one that needs you first and already chosen.
    await expect(options(page)).toHaveCount(7);
    const list = page.getByRole('listbox', { name: 'Sessions' });
    await expect(list).toContainText('Needs you');
    await expect(list).toContainText('Recent');
    await expect(options(page).first()).toContainText('Fix preset sync');
    await expect(options(page).first()).toHaveAttribute('aria-selected', 'true');
    await expect(options(page).first()).toContainText('Asks to run git push origin master');
    await expect(options(page).first()).toContainText('Backpack');
    await expect(options(page).last()).toContainText('Deploy agents daemon');
    await expect(options(page).last()).toContainText('You are here');
    await shot(page, 'jump-opened');

    // The start of words is enough, and the letters that matched are marked.
    await page.keyboard.type('fps');
    await expect(options(page)).toHaveCount(1);
    expect(await options(page).locator('[data-jump-mark]').allTextContents()).toEqual([
      'F',
      'p',
      's',
    ]);

    // A group's name finds its sessions: the one that needs you first, then the newest.
    await field(page).fill('back');
    await expect(options(page)).toHaveCount(3);
    expect(await names(page)).toEqual([
      'Fix preset sync',
      'Festive logo swap',
      'Dependabot triage',
    ]);
    expect(
      await options(page).locator('[data-jump-group] [data-jump-mark]').allTextContents(),
    ).toEqual(['Back', 'Back', 'Back']);
    await shot(page, 'jump-typing');

    // Down moves the choice, up from the first row wraps to the last, Enter jumps.
    await page.keyboard.press('ArrowDown');
    await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(options(page).nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await selectedSessionId(page)).toBe(ids[5]);
    await expect(typingArea(page)).toBeFocused();

    // The session you just left is now the most recent, and the one you are in comes last.
    await openFromSidebar(page);
    expect((await names(page)).slice(0, 2)).toEqual(['Fix preset sync', 'Deploy agents daemon']);
    await expect(options(page).last()).toContainText('Festive logo swap');
    await expect(options(page).last()).toContainText('You are here');
  });

  test('opens a collapsed group, and closes on Esc or Command K', async () => {
    const backpack = await page.evaluate(
      () => window.qa?.store.getState().groups.find((group) => group.name === 'Backpack')?.id ?? '',
    );
    await page.evaluate((id) => window.api.groups.setCollapsed(id, true), backpack);
    const row = page.locator(`[data-session-row="${ids[4]}"]`);
    await expect(row).toBeHidden();

    // Command K opens it; jumping to a session in the collapsed group opens the group.
    await pressCommandK(running.app);
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('dependabot');
    await expect(options(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('aria-current', 'true');
    await expect(heading(page, 'Backpack')).toBeVisible();
    await expect(typingArea(page)).toBeFocused();

    // Command K again closes it, and so does Esc; both put you back in the terminal.
    await pressCommandK(running.app);
    await expect(field(page)).toBeFocused();
    await pressCommandK(running.app);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(typingArea(page)).toBeFocused();
    await openFromSidebar(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(typingArea(page)).toBeFocused();
    expect(await selectedSessionId(page)).toBe(ids[4]);

    // A click jumps too.
    await openFromSidebar(page);
    await options(page).filter({ hasText: 'Graph view' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await selectedSessionId(page)).toBe(ids[1]);
  });

  test('starts a session by the name you typed when nothing matches', async () => {
    await openFromSidebar(page);
    await page.keyboard.type('release notes');
    await expect(page.getByRole('listbox', { name: 'Sessions' })).toContainText(
      'No session matches "release notes".',
    );
    await expect(options(page)).toHaveCount(1);
    await expect(options(page).first()).toContainText('Start a session named "release notes"');
    await shot(page, 'jump-no-match');

    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('[data-session-row]')).toHaveCount(8);
    const started = page.locator('[data-session-row][aria-current="true"]');
    await expect(started.locator('[data-session-name]')).toHaveText('release notes');
  });
});

test('jump in light mode', async () => {
  const { app, page } = await launch({ appearance: 'light', plainShell: true });
  try {
    await arrange(page);
    await openFromSidebar(page);
    await page.keyboard.type('back');
    await page.keyboard.press('ArrowDown');
    await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await shot(page, 'jump-light');
  } finally {
    await app.close();
  }
});
