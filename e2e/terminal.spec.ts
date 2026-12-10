import { expect, test } from '@playwright/test';
import { launch, selectedSessionId, shot, terminalText } from './app.ts';

test('opens with one session and runs what you type', async () => {
  const { app, page } = await launch();
  try {
    await expect(page.locator('[data-session-row]')).toHaveCount(1);
    const id = await selectedSessionId(page);

    // Wait for the shell's prompt: what is typed before it is shown twice, as any terminal does.
    await expect.poll(() => terminalText(page, id)).not.toBe('');
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.type('echo hello-from-qa');
    await page.keyboard.press('Enter');
    await expect.poll(() => terminalText(page, id)).toContain('hello-from-qa\n');

    await shot(page, 'terminal-first-session');
  } finally {
    await app.close();
  }
});
