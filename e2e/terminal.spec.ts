import { expect, test } from '@playwright/test';
import { terminalTheme } from '../src/renderer/src/terminal/terminal-theme.ts';
import { launch, selectedSessionId, sessionIds, shot, terminalLook, terminalText } from './app.ts';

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

test('shells that print without end are held to the pace of the window, and nothing is lost', async () => {
  test.setTimeout(120_000);
  const { app, page } = await launch();
  const errors: Array<string> = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const flood = `yes ${'flood-'.repeat(12)}`;
  try {
    // One alone the window keeps up with. Three at once it does not.
    for (const count of [2, 3]) {
      await page.getByRole('button', { name: 'New session' }).click();
      await expect(page.locator('[data-session-row]')).toHaveCount(count);
    }
    const ids = await sessionIds(page);
    for (const id of ids) {
      await page.locator(`[data-session-row="${id}"]`).click();
      await expect.poll(() => terminalText(page, id)).not.toBe('');
      await page.locator('[data-terminal-host]').click();
      await page.keyboard.type(flood);
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(6000);

    // The one on screen stops when it is told to, not after all that was waiting has gone by.
    const shown = await selectedSessionId(page);
    await page.keyboard.press('Control+c');
    await page.keyboard.type('echo back-$((6*7))-again');
    await page.keyboard.press('Enter');
    await expect
      .poll(() => terminalText(page, shown), { timeout: 3000, intervals: [100] })
      .toContain('back-42-again\n');

    // And a flood with an end is shown to its end, while the other two go on.
    await page.keyboard.type(`${flood} | head -c 40000000; echo all-$((6*7))-shown`);
    await page.keyboard.press('Enter');
    await expect
      .poll(() => terminalText(page, shown), { timeout: 60_000 })
      .toContain('all-42-shown\n');

    // A terminal sent more than it can hold waiting throws the rest away, and says so.
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

// What a program prints in each of the 16 colours, and on a background of its own.
// The pictures are laid over the "Terminal colours" page in puls.
const PALETTE = [
  String.raw`\033[30mblack \033[31mred \033[32mgreen \033[33myellow \033[34mblue`,
  String.raw` \033[35mmagenta \033[36mcyan \033[37mwhite\033[0m\n`,
  String.raw`\033[90mbr.black \033[91mbr.red \033[92mbr.green \033[93mbr.yellow \033[94mbr.blue`,
  String.raw` \033[95mbr.magenta \033[96mbr.cyan \033[97mbr.white\033[0m\n`,
  String.raw`\033[1;97;41m FAIL \033[0m \033[1;97;42m PASS \033[0m \033[1;97;44m INFO \033[0m`,
  String.raw` \033[1;97;43m WARN \033[0m \033[2mdim\033[0m\n`,
].join('');

for (const appearance of ['dark', 'light'] as const) {
  test(`draws the 16 colours, and text on a coloured background, in ${appearance}`, async () => {
    const { app, page } = await launch({ appearance });
    try {
      const id = await selectedSessionId(page);
      await expect.poll(() => terminalText(page, id)).not.toBe('');
      expect(await terminalLook(page, id)).toEqual({
        theme: terminalTheme(appearance),
        minimumContrastRatio: 4.5,
      });

      // The shell's prompt names the account and the Mac, and this picture is public. The
      // sample clears the screen and ends in a sleep, so no prompt is drawn while it is taken.
      await page.locator('[data-terminal-host]').click();
      await page.keyboard.type(`clear; printf '${PALETTE}'; sleep 300`);
      await page.keyboard.press('Enter');
      // Read back without its colours, the output is the words alone; the command
      // that printed it has an escape between every two.
      await expect
        .poll(() => terminalText(page, id))
        .toContain('black red green yellow blue magenta cyan white\n');
      await expect
        .poll(() => terminalText(page, id))
        .toMatch(/ FAIL {3}PASS {3}INFO {3}WARN {2}dim$/);

      await shot(page, appearance === 'dark' ? 'terminal-colours' : 'terminal-colours-light');
    } finally {
      await app.close();
    }
  });
}
