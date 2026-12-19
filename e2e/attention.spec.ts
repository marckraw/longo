// What the app tells macOS when a session wants you or has finished. A QA run shows
// nothing on the Mac it runs on: the app keeps what it would have shown, and the run
// reads that.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, pinStatus, selectedSessionId } from './app.ts';
import { createGroup, seed } from './seed.ts';

const attention = (page: Page) => page.evaluate(() => window.api.qaTools.attention());

test('the Dock counts the sessions that want you, and a notification takes you to one', async () => {
  const { app, page } = await launch();
  try {
    // Of the seven sessions, one is asking and one has failed. The window is not in front.
    const ids = await seed(page);
    const [, graph, , fix, dependabot, logo] = ids;
    if (!graph || !fix || !dependabot || !logo) {
      throw new Error('Expected seven sessions');
    }
    await expect.poll(() => attention(page)).toMatchObject({ badge: 2 });
    expect((await attention(page)).shown).toEqual([
      {
        id: fix,
        title: 'Fix preset sync',
        subtitle: '',
        body: 'Asks to run git push origin master',
      },
      { id: logo, title: 'Festive logo swap', subtitle: '', body: 'Stopped while it was working' },
    ]);

    // Putting a session in a group says nothing new, and answering one takes it off the count.
    await createGroup(page, 'Backpack', ['Fix preset sync', 'Dependabot triage']);
    await pinStatus(page, fix, 'done', { topic: 'Fix preset sync' });
    await expect.poll(() => attention(page)).toMatchObject({ badge: 1 });
    expect((await attention(page)).shown).toHaveLength(2);

    // A session in a group names its group under its own name.
    await pinStatus(page, dependabot, 'needs-you', {
      topic: 'Dependabot triage',
      message: 'Wants to run pnpm test',
    });
    await expect.poll(() => attention(page)).toMatchObject({ badge: 2 });
    expect((await attention(page)).shown.at(-1)).toEqual({
      id: dependabot,
      title: 'Dependabot triage',
      subtitle: 'Backpack',
      body: 'Wants to run pnpm test',
    });

    // Clicking its notification goes to it, and opens its group if that was collapsed.
    const backpack = await page.evaluate(
      () => window.qa?.store.getState().groups.find((group) => group.name === 'Backpack')?.id ?? '',
    );
    await page.evaluate((id) => window.api.groups.setCollapsed(id, true), backpack);
    const row = page.locator(`[data-session-row="${dependabot}"]`);
    await expect(row).toBeHidden();
    await page.evaluate((id) => window.api.qaTools.clickNotification(id), dependabot);
    await expect(row).toBeVisible();
    expect(await selectedSessionId(page)).toBe(dependabot);

    // With notifications switched off the Dock still counts, and nothing more is shown.
    await app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu()?.getMenuItemById('settings')?.click();
    });
    const dialog = page.getByRole('dialog');
    const tell = dialog.getByRole('switch', { name: 'Tell me when an agent needs me' });
    await expect(tell).toBeChecked();
    await tell.click();
    await expect(tell).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await pinStatus(page, graph, 'needs-you', { topic: 'Graph view' });
    await expect.poll(() => attention(page)).toMatchObject({ badge: 3 });
    expect((await attention(page)).shown).toHaveLength(3);
  } finally {
    await app.close();
  }
});

test('an agent that finishes while you are away says so, unless that is switched off', async () => {
  const { app, page } = await launch();
  try {
    // One agent is asking and one has failed. The one that was done from the start says nothing.
    const ids = await seed(page);
    const [, graph, , , dependabot, , deploy] = ids;
    if (!graph || !dependabot || !deploy) {
      throw new Error('Expected seven sessions');
    }
    await expect.poll(async () => (await attention(page)).shown).toHaveLength(2);

    // A working agent finishes. It is said once, and the Dock does not count it.
    const worked = Date.now() - 60_000;
    await pinStatus(page, graph, 'done', { topic: 'Graph view', workedAt: worked });
    await expect.poll(async () => (await attention(page)).shown).toHaveLength(3);
    expect(await attention(page)).toMatchObject({
      badge: 2,
      shown: [{}, {}, { id: graph, title: 'Graph view', subtitle: '', body: 'Done' }],
    });

    // A turn that leaves something running has not finished until that has ended too.
    await pinStatus(page, deploy, 'background', {
      topic: 'Deploy agents daemon',
      workedAt: worked,
    });
    await createGroup(page, 'Backpack', ['Deploy agents daemon']);
    expect((await attention(page)).shown).toHaveLength(3);
    await pinStatus(page, deploy, 'done', { topic: 'Deploy agents daemon', workedAt: worked });
    await expect.poll(async () => (await attention(page)).shown).toHaveLength(4);
    expect((await attention(page)).shown.at(-1)).toEqual({
      id: deploy,
      title: 'Deploy agents daemon',
      subtitle: 'Backpack',
      body: 'Done',
    });

    // Switched off, the next turn to finish says nothing, and an agent that asks still does.
    await app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu()?.getMenuItemById('settings')?.click();
    });
    const dialog = page.getByRole('dialog');
    const tell = dialog.getByRole('switch', { name: 'Tell me when an agent finishes' });
    await expect(tell).toBeChecked();
    await tell.click();
    await expect(tell).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await pinStatus(page, graph, 'working', { topic: 'Graph view', workedAt: Date.now() });
    await pinStatus(page, graph, 'done', { topic: 'Graph view', workedAt: worked });
    await pinStatus(page, dependabot, 'needs-you', {
      topic: 'Dependabot triage',
      message: 'Wants to run pnpm test',
    });
    await expect.poll(async () => (await attention(page)).shown).toHaveLength(5);
    expect((await attention(page)).shown.at(-1)).toMatchObject({
      id: dependabot,
      body: 'Wants to run pnpm test',
    });
  } finally {
    await app.close();
  }
});
