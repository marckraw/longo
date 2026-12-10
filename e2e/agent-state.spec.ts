// What a session's row says while an agent runs in it. The agent is a stand-in
// that talks to the terminal the way Claude Code was recorded doing, so every
// state here is reached through a real shell and a real terminal, not set by hand.

import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, selectedSessionId, shot } from './app.ts';

const fakeAgent = join(import.meta.dirname, 'fixtures', 'fake-agent.sh');

async function status(page: Page, id: string): Promise<{ state: string; agent: boolean }> {
  return page.evaluate((sessionId) => {
    const found = window.qa?.store.getState().statuses[sessionId];
    return { state: found?.state ?? 'unknown', agent: found?.agent ?? false };
  }, id);
}

async function startAgent(page: Page, mode: 'prompt' | 'notify'): Promise<string> {
  const id = await selectedSessionId(page);
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type(`'${fakeAgent}' ${mode}`);
  await page.keyboard.press('Enter');
  return id;
}

test('a prompt on screen means the session needs you, until you answer it', async () => {
  const { app, page } = await launch();
  try {
    const id = await startAgent(page, 'prompt');
    const row = page.locator(`[data-session-row="${id}"]`);

    await expect.poll(() => status(page, id)).toEqual({ state: 'working', agent: true });
    await expect(row).toContainText('Fake task');
    await expect(row).toContainText('Working');

    await expect
      .poll(() => status(page, id), { timeout: 10_000 })
      .toMatchObject({ state: 'needs-you' });
    await expect(row).toContainText('Waiting for your answer');
    await shot(page, 'agent-needs-you');

    // Clicking away and back, which a terminal reports to the agent, is not an answer.
    const typingArea = page.locator('[data-terminal-host] .xterm-helper-textarea');
    await typingArea.blur();
    await typingArea.focus();
    await page.waitForTimeout(500);
    expect((await status(page, id)).state).toBe('needs-you');

    await page.keyboard.press('1');
    await expect.poll(() => status(page, id)).toMatchObject({ state: 'working' });
    await expect.poll(() => status(page, id), { timeout: 10_000 }).toMatchObject({ state: 'done' });
    await expect(row).toContainText('Done');
    await shot(page, 'agent-done');
  } finally {
    await app.close();
  }
});

test('a notification means the session needs you, and says what for', async () => {
  const { app, page } = await launch();
  try {
    const id = await startAgent(page, 'notify');
    const row = page.locator(`[data-session-row="${id}"]`);

    await expect.poll(() => status(page, id)).toEqual({ state: 'working', agent: true });
    await expect
      .poll(() => status(page, id), { timeout: 10_000 })
      .toMatchObject({ state: 'needs-you' });
    await expect(row).toContainText('Fake agent needs your permission');

    await page.keyboard.press('1');
    await expect.poll(() => status(page, id), { timeout: 10_000 }).toMatchObject({ state: 'done' });
  } finally {
    await app.close();
  }
});
