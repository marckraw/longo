import { mkdtempSync, realpathSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, selectedSessionId, sessionIds, shot, terminalText } from './app.ts';

const NOTICE = 'Restored. Above is this session as it was on';

function row(page: Page, id: string) {
  return page.locator(`[data-session-row="${id}"]`);
}

async function run(page: Page, command: string): Promise<void> {
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

/** Waits for a session's shell to have started, so that what is typed next is not lost. */
async function shellReady(page: Page, id: string): Promise<void> {
  await expect.poll(() => terminalText(page, id)).not.toBe('');
  await expect(row(page, id)).toContainText('Idle in');
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

test('sessions come back after a restart', async () => {
  test.setTimeout(120_000);
  // The folder as the system names it, which is how the app reports it.
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'longo-restore-')));

  // Two sessions. The first is given a name, a group, a folder and something on its screen.
  const first = await launch();
  const worked = await selectedSessionId(first.page);
  await shellReady(first.page, worked);
  await run(first.page, `cd ${folder}`);
  await run(first.page, 'echo before-the-restart');
  await expect.poll(() => terminalText(first.page, worked)).toContain('before-the-restart\n');
  await expect(row(first.page, worked)).toContainText(`Idle in ${folder}`);

  await row(first.page, worked).dblclick();
  await expect(row(first.page, worked).locator('[data-session-name-field]')).toBeFocused();
  await first.page.keyboard.type('Backpack release');
  await first.page.keyboard.press('Enter');
  await expect(row(first.page, worked).locator('[data-session-name]')).toHaveText(
    'Backpack release',
  );
  await first.page.getByRole('button', { name: 'New group' }).click();
  const dialog = first.page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Backpack');
  await dialog.locator('label', { hasText: 'Backpack release' }).click();
  await dialog.getByRole('button', { name: 'Create group' }).click();
  await expect(dialog).toBeHidden();

  await first.page.getByRole('button', { name: 'New session' }).click();
  await expect(first.page.locator('[data-session-row]')).toHaveCount(2);
  const idsBefore = await sessionIds(first.page);
  const spare = idsBefore.find((id) => id !== worked) ?? '';
  await expect.poll(() => terminalText(first.page, spare)).not.toBe('');
  await row(first.page, worked).click();
  await first.app.close();

  // Both are back: the same rows in the same order, the same one on screen.
  const second = await launch({ dataFolder: first.dataFolder });
  try {
    const { page } = second;
    await expect(page.locator('[data-session-row]')).toHaveCount(2);
    expect(await sessionIds(page)).toEqual(idsBefore);
    expect(await selectedSessionId(page)).toBe(worked);

    // Its name, its group and its folder.
    await expect(row(page, worked).locator('[data-session-name]')).toHaveText('Backpack release');
    await expect(page.locator('[data-pane-title]')).toHaveText('Backpack release');
    const group = page.locator('[data-drop-zone]', {
      has: page.locator('[data-group-heading="Backpack"]'),
    });
    await expect(group.locator('[data-session-row]')).toHaveCount(1);
    await expect(group.locator(`[data-session-row="${worked}"]`)).toBeVisible();
    await expect(row(page, worked)).toContainText(`Idle in ${folder}`);

    // What it showed, then the notice, then a new shell that works, in that folder.
    await expect.poll(() => terminalText(page, worked)).toContain(NOTICE);
    const shown = await terminalText(page, worked);
    expect(shown).toContain('before-the-restart\n');
    expect(shown.indexOf('before-the-restart\n')).toBeLessThan(shown.indexOf(NOTICE));
    await run(page, 'echo "in $(pwd) after-the-restart"');
    await expect
      .poll(() => terminalText(page, worked))
      .toContain(`in ${folder} after-the-restart\n`);
    expect((await terminalText(page, worked)).indexOf(NOTICE)).toBeLessThan(
      (await terminalText(page, worked)).indexOf(`in ${folder} after-the-restart\n`),
    );
    await shot(page, 'session-restored');
  } finally {
    await second.app.close();
  }

  // A second restart. A session nobody typed into keeps the screen it had, with one notice.
  const third = await launch({ dataFolder: first.dataFolder });
  try {
    const { page } = third;
    await expect(page.locator('[data-session-row]')).toHaveCount(2);
    await expect.poll(() => terminalText(page, spare)).toContain(NOTICE);
    expect(count(await terminalText(page, spare), NOTICE)).toBe(1);
    // The one that was used shows what it did after the first restart too.
    await expect.poll(() => terminalText(page, worked)).toContain('after-the-restart\n');

    // A session that ends is gone for good.
    await row(page, spare).click();
    await run(page, 'exit');
    await expect(page.locator('[data-session-row]')).toHaveCount(1);
  } finally {
    await third.app.close();
  }

  const fourth = await launch({ dataFolder: first.dataFolder });
  try {
    await expect(fourth.page.locator('[data-session-row]')).toHaveCount(1);
    expect(await sessionIds(fourth.page)).toEqual([worked]);
  } finally {
    await fourth.app.close();
  }
});

test('a session whose folder has gone comes back in the home folder', async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'longo-restore-')));
  const first = await launch();
  const id = await selectedSessionId(first.page);
  await shellReady(first.page, id);
  await run(first.page, `cd ${folder}`);
  await expect(row(first.page, id)).toContainText(`Idle in ${folder}`);
  await first.app.close();
  rmdirSync(folder);

  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect(second.page.locator('[data-session-row]')).toHaveCount(1);
    await expect(row(second.page, id)).toContainText('Idle in ~');
    await expect(row(second.page, id)).not.toContainText(folder);
  } finally {
    await second.app.close();
  }
});

test('what a session shows is saved as it goes, so little is lost if the app dies', async () => {
  test.setTimeout(120_000);
  const first = await launch();
  const id = await selectedSessionId(first.page);
  await shellReady(first.page, id);
  await run(first.page, 'echo kept-$((6*7))-though-the-app-died');
  await expect.poll(() => terminalText(first.page, id)).toContain('kept-42-though-the-app-died\n');

  // Screens are saved every half minute. Then the app is killed, which gives it no chance to save.
  await first.page.waitForTimeout(32_000);
  const gone = new Promise<void>((resolve) => {
    first.app.process().once('exit', () => resolve());
  });
  first.app.process().kill('SIGKILL');
  await gone;

  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect
      .poll(() => terminalText(second.page, id))
      .toContain('kept-42-though-the-app-died\n');
    await expect.poll(() => terminalText(second.page, id)).toContain(NOTICE);
  } finally {
    await second.app.close();
  }
});
