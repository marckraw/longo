import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, pinStatus, sessionIds, shot } from './app.ts';
import type { RunningApp } from './app.ts';

function minutes(count: number): number {
  return Date.now() - count * 60_000;
}

/**
 * Seven sessions, like the designs: two plain shells and five agent sessions in
 * each of the states. The app starts with one session, so six more are added.
 */
async function seed(page: Page): Promise<Array<string>> {
  for (let added = 0; added < 6; added++) {
    await page.getByRole('button', { name: 'New session' }).click();
  }
  await expect(page.locator('[data-session-row]')).toHaveCount(7);
  const ids = await sessionIds(page);
  const [, graph, , fix, dependabot, logo, deploy] = ids;
  if (!graph || !fix || !dependabot || !logo || !deploy) {
    throw new Error('Expected seven sessions');
  }
  await pinStatus(page, graph, 'working', { topic: 'Graph view', since: minutes(2) });
  await pinStatus(page, fix, 'needs-you', {
    topic: 'Fix preset sync',
    message: 'Asks to run git push origin master',
  });
  await pinStatus(page, dependabot, 'done', { topic: 'Dependabot triage', since: minutes(12) });
  await pinStatus(page, logo, 'failed', { topic: 'Festive logo swap', since: minutes(4) });
  await pinStatus(page, deploy, 'working', {
    topic: 'Deploy agents daemon',
    since: Date.now() - 40_000,
  });
  return ids;
}

function row(page: Page, name: string) {
  return page.locator('[data-session-row]', { hasText: name });
}

function heading(page: Page, name: string) {
  return page.locator(`[data-group-heading="${name}"]`);
}

/** The rows under a group's heading, by their names. */
async function rowsIn(page: Page, group: string): Promise<Array<string>> {
  const zone = page.locator('[data-drop-zone]', { has: heading(page, group) });
  return zone.locator('[data-session-row] .font-semibold').allTextContents();
}

async function createGroup(page: Page, name: string, sessions: Array<string>): Promise<void> {
  await page.getByRole('button', { name: 'New group' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  for (const session of sessions) {
    await dialog.locator('label', { hasText: session }).click();
  }
  await dialog.getByRole('button', { name: 'Create group' }).click();
  await expect(dialog).toBeHidden();
  await expect(heading(page, name)).toBeVisible();
}

test.describe('groups', () => {
  let running: RunningApp;
  let page: Page;

  test.beforeEach(async () => {
    running = await launch();
    page = running.page;
    await seed(page);
  });

  test.afterEach(async () => {
    await running.app.close();
  });

  test('the sidebar shows every state', async () => {
    await createGroup(page, 'Second brain', ['Graph view']);
    await createGroup(page, 'Backpack', [
      'Fix preset sync',
      'Dependabot triage',
      'Festive logo swap',
    ]);
    await createGroup(page, 'Servers', ['Deploy agents daemon']);
    await row(page, 'Graph view').click();
    // Give the shell a moment to draw its prompt, so the picture shows a settled terminal.
    await page.waitForTimeout(700);
    await shot(page, 'main-window-dark');
    expect(await rowsIn(page, 'Backpack')).toEqual([
      'Fix preset sync',
      'Dependabot triage',
      'Festive logo swap',
    ]);
  });

  test('a group is made in the dialog, with its sessions', async () => {
    await page.getByRole('button', { name: 'New group' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Roomfinder');
    await dialog.locator('label', { hasText: 'Festive logo swap' }).click();
    await dialog.locator('label', { hasText: 'Graph view' }).click();
    await expect(dialog.getByText('2 chosen')).toBeVisible();
    await shot(page, 'group-new-dialog');

    await dialog.getByRole('button', { name: 'Create group' }).click();
    await expect(dialog).toBeHidden();
    expect(await rowsIn(page, 'Roomfinder')).toEqual(['Graph view', 'Festive logo swap']);
    await shot(page, 'group-created');
  });

  test('a group can be made empty, and says how to fill it', async () => {
    await createGroup(page, 'Roomfinder', []);
    await expect(page.getByText('No sessions yet.')).toBeVisible();
    await shot(page, 'group-empty');
  });

  test('a name is required, and must not be taken', async () => {
    await createGroup(page, 'Backpack', []);
    await page.getByRole('button', { name: 'New group' }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByRole('button', { name: 'Create group' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Give the group a name.');
    await shot(page, 'group-error-no-name');

    await dialog.getByLabel('Name').fill('backpack');
    await dialog.getByRole('button', { name: 'Create group' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'You already have a group called Backpack. Pick another name.',
    );
    await shot(page, 'group-error-name-taken');
  });

  test('a session moves from its right-click menu', async () => {
    await createGroup(page, 'Second brain', []);
    await createGroup(page, 'Backpack', []);
    await row(page, 'Graph view').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to group' }).hover();
    await expect(page.getByRole('menuitemradio', { name: 'Backpack' })).toBeVisible();
    await shot(page, 'session-menu');

    await page.getByRole('menuitemradio', { name: 'Backpack' }).click();
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual(['Graph view']);
  });

  test('a session moves by dragging it onto a group', async () => {
    await createGroup(page, 'Backpack', []);
    await row(page, 'Dependabot triage').dragTo(heading(page, 'Backpack'));
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual(['Dependabot triage']);
  });

  test('the group menu edits, collapses, deletes and closes', async () => {
    await createGroup(page, 'Backpack', [
      'Fix preset sync',
      'Dependabot triage',
      'Festive logo swap',
    ]);

    await heading(page, 'Backpack').hover();
    await page.getByRole('button', { name: 'More for Backpack' }).click();
    await expect(page.getByRole('menuitem', { name: 'Edit group…' })).toBeVisible();
    await shot(page, 'group-menu');

    await page.getByRole('menuitem', { name: 'Edit group…' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Name')).toHaveValue('Backpack');
    await expect(dialog.getByText('3 chosen')).toBeVisible();
    await shot(page, 'group-edit-dialog');
    await dialog.getByLabel('Name').fill('Backpack apps');
    await dialog.locator('label', { hasText: 'Festive logo swap' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    expect(await rowsIn(page, 'Backpack apps')).toEqual(['Fix preset sync', 'Dependabot triage']);

    await heading(page, 'Backpack apps')
      .getByRole('button', { name: 'Backpack apps', exact: true })
      .click();
    await expect(row(page, 'Fix preset sync')).toBeHidden();
    await page.mouse.move(700, 500);
    await shot(page, 'group-collapsed');
    await heading(page, 'Backpack apps')
      .getByRole('button', { name: 'Backpack apps', exact: true })
      .click();
    await expect(row(page, 'Fix preset sync')).toBeVisible();
  });

  test('deleting a group keeps its sessions, and Undo puts it back', async () => {
    await createGroup(page, 'Backpack', ['Fix preset sync', 'Dependabot triage']);
    await heading(page, 'Backpack').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete group' }).click();

    await expect(heading(page, 'Backpack')).toBeHidden();
    await expect(page.locator('[data-session-row]')).toHaveCount(7);
    await expect(
      page.getByText('Backpack deleted. Its 2 sessions have no group now.'),
    ).toBeVisible();
    await page.mouse.move(700, 500);
    await shot(page, 'group-deleted');

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(() => rowsIn(page, 'Backpack'))
      .toEqual(['Fix preset sync', 'Dependabot triage']);
  });

  test('closing every session in a group asks first', async () => {
    await createGroup(page, 'Backpack', ['Fix preset sync', 'Dependabot triage', 'Graph view']);
    await heading(page, 'Backpack').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Close all 3 sessions…' }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByText('Close all 3 sessions in Backpack?')).toBeVisible();
    await expect(dialog).toContainText('One is still working and one is waiting for you.');
    await shot(page, 'group-close-all');

    await dialog.getByRole('button', { name: 'Close 3 sessions' }).click();
    await expect(page.locator('[data-session-row]')).toHaveCount(4);
    await expect(heading(page, 'Backpack')).toBeVisible();
  });

  test('a failed save is said out loud and can be retried', async () => {
    await page.evaluate(() => window.api.qaTools.failSaves(true));
    await createGroup(page, 'Backpack', ['Fix preset sync']);
    await expect(page.getByRole('alert')).toContainText('Your groups could not be saved.');
    await shot(page, 'group-save-failed');

    await page.evaluate(() => window.api.qaTools.failSaves(false));
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Your groups could not be saved.')).toBeHidden();
  });
});

test('groups are still there after the app restarts', async () => {
  const first = await launch();
  await createGroup(first.page, 'Backpack', []);
  await first.app.close();

  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect(heading(second.page, 'Backpack')).toBeVisible();
  } finally {
    await second.app.close();
  }
});

test('the window follows light mode', async () => {
  const { app, page } = await launch({ appearance: 'light' });
  try {
    await seed(page);
    await createGroup(page, 'Backpack', [
      'Fix preset sync',
      'Dependabot triage',
      'Festive logo swap',
    ]);
    await row(page, 'Graph view').click();
    await shot(page, 'main-window-light');
    await page.getByRole('button', { name: 'New group' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('Roomfinder');
    await shot(page, 'group-new-dialog-light');
  } finally {
    await app.close();
  }
});
