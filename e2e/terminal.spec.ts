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

    // A line too long for the terminal is read back as one line, wherever it wrapped.
    await page.keyboard.type(`echo ${'wide-'.repeat(60)}end-of-the-line`);
    await page.keyboard.press('Enter');
    await expect
      .poll(() => terminalText(page, id))
      .toContain(`\n${'wide-'.repeat(60)}end-of-the-line\n`);
  } finally {
    await app.close();
  }
});
