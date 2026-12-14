// What the marker at the start of a row says about the program in the session:
// an agent's own mark, coloured by how it is going, a triangle for a command
// you ran, a chevron for a shell at its prompt.

import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, selectedSessionId, shot, terminalText } from './app.ts';

const fakeAgent = join(import.meta.dirname, 'fixtures', 'fake-agent.sh');

const row = (page: Page, id: string) => page.locator(`[data-session-row="${id}"]`);
const marker = (page: Page, id: string) => row(page, id).locator('[data-mark]');
const inPaneBar = (page: Page) => page.locator('[data-pane] [data-mark]');

async function run(page: Page, command: string): Promise<void> {
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

/**
 * A command of its own that a shell runs as a script, the way node runs gemini
 * and python runs aider: a file in a bin folder. It only waits.
 */
function scriptNamed(name: string, folder: string): string {
  const bin = join(mkdtempSync(join(tmpdir(), 'longo-marks-')), folder, 'bin');
  mkdirSync(bin, { recursive: true });
  const path = join(bin, name);
  writeFileSync(path, '#!/bin/bash\nsleep 60\n');
  chmodSync(path, 0o755);
  return path;
}

test('a row is marked for what runs in it: a shell, a command, or an agent by its own mark', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, id)).not.toBe('');

    // A shell at its prompt: the chevron, in the row and in the pane bar.
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'shell');
    await expect(inPaneBar(page)).toHaveAttribute('data-mark', 'shell');

    // A command you ran yourself: a triangle for as long as it runs.
    await run(page, 'sleep 30');
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'command');
    await expect(row(page, id)).toContainText('Running in');
    // Named for what it runs, the row needs no more. Once you name it, the detail says the command.
    await row(page, id).dblclick();
    await expect(row(page, id).locator('[data-session-name-field]')).toBeFocused();
    await page.keyboard.type('Keep the Mac awake');
    await page.keyboard.press('Enter');
    await expect(row(page, id)).toContainText('Running sleep in');
    await shot(page, 'mark-command');
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.press('Control+C');
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'shell');
    await expect(row(page, id)).toContainText('Idle in');

    // An agent: its own mark, in the colour of its state. It needs you, then it is done.
    await run(page, `'${fakeAgent}' prompt`);
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'claude');
    await expect(marker(page, id)).toHaveAttribute('data-state', 'working');
    await expect(row(page, id).getByRole('img', { name: 'Claude Code, working' })).toBeVisible();
    await expect(inPaneBar(page)).toHaveAttribute('data-mark', 'claude');
    await shot(page, 'mark-agent-working');
    await expect(marker(page, id)).toHaveAttribute('data-state', 'needs-you', { timeout: 10_000 });
    await expect(row(page, id).getByRole('img', { name: 'Claude Code, needs you' })).toBeVisible();
    await shot(page, 'mark-agent-needs-you');
  } finally {
    await app.close();
  }
});

test('an agent started through an interpreter is still known for what it is', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, id)).not.toBe('');

    // bash running a file called gemini in a bin folder is Gemini, as node running it is.
    await run(page, `'${scriptNamed('gemini', 'tools')}'`);
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'gemini');
    await expect(row(page, id).locator('[data-session-name]')).toHaveText('gemini');
    await page.keyboard.press('Control+C');
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'shell');

    // The same under a folder with a space in its name. Antigravity is started as agy.
    await run(page, `'${scriptNamed('agy', 'Application Support')}'`);
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'antigravity');
    await page.keyboard.press('Control+C');
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'shell');

    // An agent with no mark of its own gets the robot.
    await run(page, `'${scriptNamed('aider', 'tools')}'`);
    await expect(marker(page, id)).toHaveAttribute('data-mark', 'other');
    await shot(page, 'mark-other-agent');
  } finally {
    await app.close();
  }
});
