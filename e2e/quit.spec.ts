import { expect, test } from '@playwright/test';
import { launch, selectedSessionId, terminalText } from './app.ts';

test('the app quits when a shell does not end, and what it showed is kept', async () => {
  // Nothing ends this program from outside: it does not mind its terminal going away, and
  // the app, told to by the switch, does not insist.
  const first = await launch({ env: { LONGO_QA_SPARE_SHELLS: '1' } });
  const { app, page } = first;
  const id = await selectedSessionId(page);
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
  await expect.poll(() => terminalText(page, id)).not.toBe('');
  await page.keyboard.type("trap '' HUP; echo shell=$$; exec sleep 60");
  await page.keyboard.press('Enter');
  await expect.poll(() => terminalText(page, id)).toMatch(/shell=\d+/);
  const shell = Number(/shell=(\d+)/.exec(await terminalText(page, id))?.[1]);

  try {
    const from = Date.now();
    await app.close();
    expect(Date.now() - from).toBeLessThan(10_000);
    // It was still there, so this did test what it says. Signal 0 only asks.
    expect(() => process.kill(shell, 0)).not.toThrow();
  } finally {
    process.kill(shell, 'SIGKILL');
  }

  const second = await launch({ dataFolder: first.dataFolder });
  try {
    await expect
      .poll(async () => terminalText(second.page, await selectedSessionId(second.page)))
      .toContain(`shell=${shell}`);
  } finally {
    await second.app.close();
  }
});
