// The sessions and groups the designs show, set up in a running app. The specs
// that photograph the window start from here, so their pictures can be laid
// over the designs.

import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { pinStatus, sessionIds } from './app.ts';

function minutes(count: number): number {
  return Date.now() - count * 60_000;
}

/**
 * Seven sessions, like the designs: two plain shells and five agent sessions in
 * each of the states. The app starts with one session, so six more are added.
 */
export async function seed(page: Page): Promise<Array<string>> {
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

export function heading(page: Page, name: string) {
  return page.locator(`[data-group-heading="${name}"]`);
}

export async function createGroup(
  page: Page,
  name: string,
  sessions: Array<string>,
): Promise<void> {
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
