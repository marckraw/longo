// What a session's row says while an agent runs in it. The agent is a stand-in
// that talks to the terminal the way Claude Code was recorded doing, so every
// state here is reached through a real shell and a real terminal, not set by hand.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, selectedSessionId, shot } from './app.ts';

const fakeAgent = join(import.meta.dirname, 'fixtures', 'fake-agent.sh');
const fakeCodex = join(import.meta.dirname, 'fixtures', 'fake-codex.sh');

async function status(page: Page, id: string): Promise<{ state: string; agent: boolean }> {
  return page.evaluate((sessionId) => {
    const found = window.qa?.store.getState().statuses[sessionId];
    return { state: found?.state ?? 'unknown', agent: found?.agent ?? false };
  }, id);
}

type AgentMode = 'prompt' | 'notify' | 'fail' | 'die' | 'leave';

async function startAgent(page: Page, mode: AgentMode): Promise<string> {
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

test('a turn that ends in an error has failed, and the row says with what', async () => {
  const { app, page } = await launch();
  try {
    const id = await startAgent(page, 'fail');
    const row = page.locator(`[data-session-row="${id}"]`);

    await expect
      .poll(() => status(page, id), { timeout: 10_000 })
      .toEqual({ state: 'failed', agent: true });
    await expect(row).toContainText('API Error: 400 The fake request was made to fail.');
    await expect(row.locator('[data-state="failed"]')).toBeVisible();
    await shot(page, 'agent-failed');

    // The next turn starts clean and ends well.
    await page.keyboard.press('1');
    await expect.poll(() => status(page, id)).toMatchObject({ state: 'working' });
    await expect.poll(() => status(page, id), { timeout: 10_000 }).toMatchObject({ state: 'done' });
  } finally {
    await app.close();
  }
});

test('an agent killed in the middle of a turn leaves a failed row, until you type', async () => {
  const { app, page } = await launch();
  try {
    const id = await startAgent(page, 'die');
    const row = page.locator(`[data-session-row="${id}"]`);

    await expect.poll(() => status(page, id)).toEqual({ state: 'working', agent: true });
    await expect
      .poll(() => status(page, id), { timeout: 15_000 })
      .toEqual({ state: 'failed', agent: false });
    await expect(row).toContainText('Stopped while it was working');
    await shot(page, 'agent-stopped');

    await page.keyboard.press('Enter');
    await expect.poll(() => status(page, id)).toEqual({ state: 'idle', agent: false });
  } finally {
    await app.close();
  }
});

test('a turn that ends with a command still running is in the background, not done', async () => {
  // The stand-in says so the way Claude Code does, in a record of its own in a throwaway folder.
  const env = { CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), 'longo-qa-claude-')) };
  const { app, page } = await launch({ env });
  try {
    const id = await startAgent(page, 'leave');
    const row = page.locator(`[data-session-row="${id}"]`);

    await expect.poll(() => status(page, id)).toEqual({ state: 'working', agent: true });
    await expect
      .poll(() => status(page, id), { timeout: 15_000 })
      .toMatchObject({ state: 'background' });
    await expect(row).toContainText('Running in the background');
    await expect(row.getByLabel('In the background')).toBeVisible();
    await shot(page, 'agent-in-the-background');

    // Closing it asks first: the command would be stopped with the session.
    await app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu()?.getMenuItemById('close-session')?.click();
    });
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('something it started is still running');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // The command ends, the agent reports, and only then is the row done.
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.press('1');
    await expect.poll(() => status(page, id)).toMatchObject({ state: 'working' });
    await expect.poll(() => status(page, id), { timeout: 10_000 }).toMatchObject({ state: 'done' });
    await expect(row).toContainText('Done');
  } finally {
    await app.close();
  }
});

test('an agent that goes quiet in the middle of a turn is still working, while its screen says so', async () => {
  // Codex prints nothing while it waits on a long tool. Only the line at the foot of its turn stands.
  const codexHome = mkdtempSync(join(tmpdir(), 'longo-codex-'));
  const { app, page } = await launch({ env: { CODEX_HOME: codexHome } });
  try {
    const id = await selectedSessionId(page);
    const row = page.locator(`[data-session-row="${id}"]`);
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.type(`'${fakeCodex}' wait`);
    await page.keyboard.press('Enter');
    await expect.poll(() => status(page, id)).toEqual({ state: 'working', agent: true });
    await expect(row.locator('[data-mark]')).toHaveAttribute('data-mark', 'codex');

    // Far longer than the quiet that ends the turn of an agent with nothing on its screen.
    await page.waitForTimeout(6000);
    expect(await status(page, id)).toEqual({ state: 'working', agent: true });
    await expect(row).toContainText('Working');
    await shot(page, 'agent-quiet-but-working');

    // The turn ends: the line goes, and then the quiet means done.
    await page.keyboard.press('x');
    await expect
      .poll(() => status(page, id), { timeout: 10_000 })
      .toEqual({ state: 'done', agent: true });
    await expect(row).toContainText('Done');
  } finally {
    await app.close();
  }
});
