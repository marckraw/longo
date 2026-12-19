import { expect, test } from '@playwright/test';
import { launch, selectedSessionId, sessionIds, shot, terminalText } from './app.ts';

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

test('a terminal is drawn with WebGL however many sessions have been shown', async () => {
  test.setTimeout(90_000);
  const { app, page } = await launch();
  // Chromium says so in the console when it takes a WebGL context away.
  const lost: Array<string> = [];
  page.on('console', (message) => {
    if (/webgl/i.test(message.text())) {
      lost.push(message.text());
    }
  });
  /** Whether the terminal on screen is drawn on a canvas, and not row by row in the page. */
  const onCanvas = (): Promise<boolean> =>
    page.evaluate(
      () => document.querySelectorAll('[data-terminal-host] .xterm-screen canvas').length > 0,
    );
  try {
    const first = await selectedSessionId(page);
    await expect.poll(() => terminalText(page, first)).not.toBe('');
    expect(await onCanvas()).toBe(true);

    // A window has 16 WebGL contexts. Every new session is shown, so this asks for 20.
    for (let made = 2; made <= 20; made++) {
      await page.getByRole('button', { name: 'New session' }).click();
      await expect(page.locator('[data-session-row]')).toHaveCount(made);
    }
    const ids = await sessionIds(page);
    expect(await selectedSessionId(page)).toBe(ids.at(-1));
    expect(await onCanvas()).toBe(true);

    // The first one, shown longest ago, gave its context up. Shown again it has one,
    // and so has every other in turn.
    for (const id of ids) {
      await page.locator(`[data-session-row="${id}"]`).click();
      await expect.poll(() => selectedSessionId(page)).toBe(id);
      await expect.poll(onCanvas).toBe(true);
    }
    // A context that is taken away is given a few seconds to come back before xterm
    // gives up on it, so wait that long before saying none was.
    await page.waitForTimeout(3500);
    await page.locator(`[data-session-row="${first}"]`).click();
    await expect.poll(onCanvas).toBe(true);
    expect(lost).toEqual([]);
  } finally {
    await app.close();
  }
});
