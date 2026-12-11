// Links in the terminal: pointing at one shows where it goes, a click opens it
// in the browser, and a right-click gives a menu. A QA run opens nothing and
// leaves your clipboard alone: the app notes what it would have done, and the
// run reads that back.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, selectedSessionId, shot, terminalText } from './app.ts';

const PLAIN = 'https://example.com/docs/links';
const HIDDEN = 'https://example.com/pull/12';

async function run(page: Page, command: string): Promise<void> {
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

/** Moves the pointer onto some text on the terminal's screen, where it was printed last. */
async function pointAt(page: Page, id: string, text: string): Promise<{ x: number; y: number }> {
  await expect
    .poll(() =>
      page.evaluate(([sid, t]) => window.qa?.pointOfTerminalText(sid, t) ?? null, [
        id,
        text,
      ] as const),
    )
    .not.toBeNull();
  const point = await page.evaluate(([sid, t]) => window.qa?.pointOfTerminalText(sid, t) ?? null, [
    id,
    text,
  ] as const);
  if (point === null) {
    throw new Error(`"${text}" is not on screen`);
  }
  // A move in two steps: a link is noticed when the pointer moves, not when it lands.
  await page.mouse.move(point.x - 4, point.y);
  await page.mouse.move(point.x, point.y);
  return point;
}

async function openedLinks(page: Page): Promise<Array<{ address: string; with: string | null }>> {
  return page.evaluate(() => window.api.qaTools.openedLinks());
}

test('a web address is a link: pointing shows where it goes, and a click opens it', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    await run(page, `echo see ${PLAIN} for more`);
    await expect.poll(() => terminalText(page, id)).toContain(`see ${PLAIN} for more`);

    const address = page.locator('[data-link-address]');
    await expect(address).toBeHidden();
    const point = await pointAt(page, id, PLAIN);
    await expect(address).toHaveText(PLAIN);
    await shot(page, 'link-pointed-at');

    await page.mouse.click(point.x, point.y);
    await expect.poll(() => openedLinks(page)).toEqual([{ address: PLAIN, with: null }]);

    // Off the link, the address goes.
    await page.mouse.move(point.x, point.y + 120);
    await expect(address).toBeHidden();
  } finally {
    await app.close();
  }
});

test('words a program links show the address behind them, and a right-click gives a menu', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    // OSC 8: the words "pull twelve" are linked to an address they do not show.
    await run(
      page,
      String.raw`printf '\033]8;;${HIDDEN}\033\\pull twelve\033]8;;\033\\ is open\n'`,
    );
    await expect.poll(() => terminalText(page, id)).toContain('pull twelve is open');

    const point = await pointAt(page, id, 'pull twelve is');
    await expect(page.locator('[data-link-address]')).toHaveText(HIDDEN);

    await page.mouse.click(point.x, point.y, { button: 'right' });
    const menu = page.locator('[data-terminal-menu]');
    await expect(menu).toBeVisible();
    await expect(menu.locator('[data-menu-address]')).toHaveText('example.com/pull/12');
    await expect(menu.getByRole('menuitem', { name: 'Open link' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();

    await menu.getByRole('menuitem', { name: 'Open with' }).hover();
    const chrome = page.getByRole('menuitem', { name: 'Google Chrome' });
    await expect(chrome).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Safari' })).toContainText('default');
    await expect(menu).toHaveCSS('opacity', '1');
    await shot(page, 'link-menu');

    await chrome.click();
    await expect(menu).toBeHidden();
    await expect
      .poll(() => openedLinks(page))
      .toEqual([{ address: HIDDEN, with: 'Google Chrome' }]);

    // Copy link, then paste it from the menu you get away from any link.
    await pointAt(page, id, 'pull twelve is');
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await menu.getByRole('menuitem', { name: 'Copy link' }).click();
    await expect(menu).toBeHidden();
    expect(await page.evaluate(() => window.api.clipboard.read())).toBe(HIDDEN);

    const box = await page.locator('[data-terminal-host]').boundingBox();
    if (box === null) {
      throw new Error('The terminal is not on screen');
    }
    await page.mouse.click(box.x + box.width - 80, box.y + box.height - 60, { button: 'right' });
    await expect(menu.getByRole('menuitem', { name: 'Paste' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Open link' })).toBeHidden();
    await expect(menu.getByRole('menuitem', { name: 'Copy' })).toBeDisabled();
    await menu.getByRole('menuitem', { name: 'Paste' }).click();
    // The menu has to be gone before anything is typed: while it is still closing
    // it has the keyboard, and a space would choose Paste a second time.
    await expect(menu).toBeHidden();
    await expect(page.locator('[data-terminal-host] .xterm-helper-textarea')).toBeFocused();
    // What was pasted is at the prompt, once, and typing carries on in the terminal.
    await page.keyboard.type(' pasted');
    await expect.poll(() => terminalText(page, id)).toContain(`${HIDDEN} pasted`);
    const prompt = (await terminalText(page, id)).split('\n').at(-1) ?? '';
    expect(prompt.split(HIDDEN)).toHaveLength(2);
  } finally {
    await app.close();
  }
});

test('a link to anything but a web or mail address is shown, never opened', async () => {
  const { app, page } = await launch();
  try {
    const id = await selectedSessionId(page);
    await run(
      page,
      String.raw`printf '\033]8;;file:///etc/hosts\033\\the hosts file\033]8;;\033\\ is here\n'`,
    );
    await expect.poll(() => terminalText(page, id)).toContain('the hosts file is here');

    const point = await pointAt(page, id, 'the hosts file is');
    await expect(page.locator('[data-link-address]')).toHaveText('file:///etc/hosts');
    await page.mouse.click(point.x, point.y);
    await page.mouse.click(point.x, point.y, { button: 'right' });
    const menu = page.locator('[data-terminal-menu]');
    await expect(menu.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Open link' })).toBeHidden();
    await page.keyboard.press('Escape');
    expect(await openedLinks(page)).toEqual([]);

    // Even asked directly, the app opens no such thing.
    await page.evaluate(() => window.api.links.open('file:///etc/hosts'));
    expect(await openedLinks(page)).toEqual([]);
  } finally {
    await app.close();
  }
});
