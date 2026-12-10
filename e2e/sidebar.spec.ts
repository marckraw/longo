// The sidebar's width: dragging its edge, the limits, putting it back, and keeping it.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, shot } from './app.ts';
import { seed } from './seed.ts';

const sidebar = (page: Page) => page.locator('aside[aria-label="Sessions"]');
const edge = (page: Page) => page.locator('[data-sidebar-edge]');

async function width(page: Page): Promise<number> {
  return (await sidebar(page).boundingBox())?.width ?? 0;
}

/** Takes hold of the edge and drags it to `x`, a few steps at a time as a hand would. */
async function dragEdgeTo(page: Page, x: number, letGo = true): Promise<void> {
  const from = await width(page);
  await page.mouse.move(from, 450);
  await page.mouse.down();
  await page.mouse.move((from + x) / 2, 450, { steps: 4 });
  await page.mouse.move(x, 450, { steps: 4 });
  if (letGo) {
    await page.mouse.up();
  }
}

/** Where the terminal on screen is drawn: how wide, and where its right side comes. */
async function terminal(page: Page): Promise<{ width: number; right: number }> {
  const box = await page.locator('[data-terminal-host] .xterm-screen').boundingBox();
  return { width: box?.width ?? 0, right: (box?.x ?? 0) + (box?.width ?? 0) };
}

test('the sidebar is as wide as you drag it, within its limits, and stays that way', async () => {
  const first = await launch({ plainShell: true });
  const { page } = first;
  await seed(page);
  expect(await width(page)).toBe(304);
  const before = await terminal(page);

  // While the edge is held it shows, the sidebar follows, and the terminal waits.
  await dragEdgeTo(page, 420, false);
  await expect(edge(page)).toHaveAttribute('data-held', 'true');
  expect(await width(page)).toBe(420);
  // It keeps the size it had, moved along: its programs have been told nothing yet.
  expect((await terminal(page)).width).toBe(before.width);
  // The edge fades in; a picture taken at once would not show it.
  await page.waitForTimeout(300);
  await shot(page, 'sidebar-edge-held');

  // Let go: the width stays, the terminal takes the room that is left, and typing goes on.
  await page.mouse.up();
  await expect(edge(page)).not.toHaveAttribute('data-held', 'true');
  expect(await width(page)).toBe(420);
  await expect.poll(async () => (await terminal(page)).width).toBeLessThan(before.width);
  expect((await terminal(page)).right).toBeLessThanOrEqual(1440 - 24);
  await expect(page.locator('[data-terminal-host] .xterm-helper-textarea')).toBeFocused();

  // No wider than the widest, no narrower than the narrowest.
  await dragEdgeTo(page, 900);
  expect(await width(page)).toBe(480);
  await shot(page, 'sidebar-widest');
  await dragEdgeTo(page, 40);
  expect(await width(page)).toBe(220);
  await expect(edge(page)).toHaveAttribute('aria-valuenow', '220');
  await shot(page, 'sidebar-narrowest');

  // Double-click puts it back; the arrow keys move it a step at a time.
  await page.mouse.dblclick(220, 450);
  await expect.poll(() => width(page)).toBe(304);
  await edge(page).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => width(page)).toBe(320);

  // Hiding the sidebar and showing it again keeps its width.
  await page.getByRole('button', { name: 'Hide the sidebar' }).click();
  await expect(sidebar(page)).toBeHidden();
  await expect(edge(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show the sidebar' }).click();
  expect(await width(page)).toBe(320);
  await first.app.close();

  // And so does a restart.
  const second = await launch({ dataFolder: first.dataFolder, plainShell: true });
  try {
    await expect.poll(() => width(second.page)).toBe(320);
  } finally {
    await second.app.close();
  }
});
