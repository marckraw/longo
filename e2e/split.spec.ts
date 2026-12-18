// Pairs of sessions shown together, driven the way a person would: the menu's
// shortcuts, the buttons in the pane bar, a row's menu, Jump and the line
// between the panes.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, selectedSessionId, sessionIds, shot, terminalText } from './app.ts';
import { createGroup, heading, seed } from './seed.ts';

const area = (page: Page) => page.locator('main');
const panes = (page: Page) => page.locator('[data-pane]');
const pane = (page: Page, side: 'first' | 'second') => page.locator(`[data-pane="${side}"]`);
const row = (page: Page, id: string) => page.locator(`[data-session-row="${id}"]`);
const rowNamed = (page: Page, name: string) =>
  page.locator('[data-session-row]', { hasText: name });
const line = (page: Page) => page.locator('[data-split-line]');

/** A shortcut, by way of the menu item it belongs to. */
async function menu(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, itemId) => {
    Menu.getApplicationMenu()?.getMenuItemById(itemId)?.click();
  }, id);
}

/** The session a pane shows. */
async function shownIn(page: Page, side: 'first' | 'second'): Promise<string> {
  return (await pane(page, side).getAttribute('data-pane-session')) ?? '';
}

async function idOf(page: Page, name: string): Promise<string> {
  return (await rowNamed(page, name).getAttribute('data-session-row')) ?? '';
}

const idsOf = (rows: Array<Element>): Array<string> =>
  rows.map((each) => each.getAttribute('data-session-row') ?? '');

/** The sessions listed in one group, or with `null` those in none, from the top. */
async function rowsIn(page: Page, group: string | null): Promise<Array<string>> {
  const section =
    group === null
      ? page.locator('[data-drop-zone="ungrouped"]')
      : page.locator('[data-drop-zone]', { has: heading(page, group) });
  return section.locator('[data-session-row]').evaluateAll(idsOf);
}

/** The sessions whose rows are drawn joined to another's, from the top: two for each pair. */
async function joinedRows(page: Page): Promise<Array<string>> {
  return page.locator('[data-pair] [data-session-row]').evaluateAll(idsOf);
}

/** Waits for a session's shell to have started, so that what is typed next is not lost. */
async function shellReady(page: Page, id: string): Promise<void> {
  await expect.poll(() => terminalText(page, id)).not.toBe('');
}

async function size(page: Page, side: 'first' | 'second'): Promise<{ w: number; h: number }> {
  const box = await pane(page, side).boundingBox();
  return { w: box?.width ?? 0, h: box?.height ?? 0 };
}

test('a split pairs a new session with this one, shows one pane or both, and is ended by Unpair', async () => {
  const running = await launch();
  const { app, page } = running;
  try {
    const first = await selectedSessionId(page);
    await shellReady(page, first);
    await expect(panes(page)).toHaveCount(1);
    // One pane has the two buttons that make a second.
    await expect(page.locator('[data-split-button]')).toHaveCount(2);

    // Shift Command D: a new session under this one, and you are in it.
    await menu(app, 'split-below');
    await expect(panes(page)).toHaveCount(2);
    await expect(area(page)).toHaveAttribute('data-split', 'below');
    const ids = await sessionIds(page);
    expect(ids).toHaveLength(2);
    const second = ids.find((id) => id !== first) ?? '';
    expect(await selectedSessionId(page)).toBe(second);
    expect(await shownIn(page, 'first')).toBe(first);
    expect(await shownIn(page, 'second')).toBe(second);
    await expect(pane(page, 'second')).toHaveAttribute('data-pane-active', 'true');
    // The row of the pane you left has an outline; yours is selected. Both say they are paired.
    await expect(row(page, first)).toHaveAttribute('data-beside', 'true');
    await expect(row(page, second)).toHaveAttribute('aria-current', 'true');
    await expect(row(page, first)).toHaveAttribute('data-paired', 'below');
    await expect(row(page, second)).toHaveAttribute('data-paired', 'below');
    // Their rows are joined in one box, which says which goes with which.
    await expect.poll(() => joinedRows(page)).toEqual([first, second]);
    // The pane you are not in is dimmed.
    await expect(pane(page, 'first').locator('[data-terminal-pane]')).toHaveCSS('opacity', '0.5');
    await expect(pane(page, 'second').locator('[data-terminal-pane]')).toHaveCSS('opacity', '1');

    // What you type goes to the pane you are in, and only there.
    await shellReady(page, second);
    await expect(pane(page, 'second').locator('.xterm-helper-textarea')).toBeFocused();
    await page.keyboard.type('echo below-$((40+2))');
    await page.keyboard.press('Enter');
    await expect.poll(() => terminalText(page, second)).toContain('below-42');
    expect(await terminalText(page, first)).not.toContain('below-42');
    await shot(page, 'split-stacked');

    // Option Command Up: the top pane. It takes the keys.
    await menu(app, 'pane-first-up');
    expect(await selectedSessionId(page)).toBe(first);
    await expect(pane(page, 'first').locator('.xterm-helper-textarea')).toBeFocused();
    await page.keyboard.type('echo above-$((40+3))');
    await page.keyboard.press('Enter');
    await expect.poll(() => terminalText(page, first)).toContain('above-43');
    expect(await terminalText(page, second)).not.toContain('above-43');

    // A split has two panes: Command D in a pair starts nothing, and says why.
    await menu(app, 'split-beside');
    await expect(page.getByText('A split has two panes.')).toBeVisible();
    expect(await sessionIds(page)).toEqual(ids);
    await expect(area(page)).toHaveAttribute('data-split', 'below');

    // Shift Command Return: only the pane you are in. The pair is kept, and the switch shows the other.
    await menu(app, 'show-alone');
    await expect(panes(page)).toHaveCount(1);
    await expect(area(page)).toHaveAttribute('data-split-alone', 'true');
    expect(await shownIn(page, 'first')).toBe(first);
    await expect(row(page, second)).toHaveAttribute('data-beside', 'true');
    await page.locator('[data-pane-switch]').click();
    expect(await selectedSessionId(page)).toBe(second);
    await expect(panes(page)).toHaveCount(1);
    // Again, by its button: both are back.
    await page.locator('[data-show-alone]').click();
    await expect(panes(page)).toHaveCount(2);
    await expect(area(page)).not.toHaveAttribute('data-split-alone', 'true');
    await menu(app, 'pane-first');

    // Turned side by side, this window has no room for two beside the sidebar: the split folds.
    await pane(page, 'first').locator('[data-turn-split]').click();
    await expect(area(page)).toHaveAttribute('data-split', 'beside');
    await expect(area(page)).toHaveAttribute('data-split-folded', 'true');
    await expect(panes(page)).toHaveCount(1);
    expect(await shownIn(page, 'first')).toBe(first);
    // Both rows keep their marks.
    await expect(row(page, second)).toHaveAttribute('data-beside', 'true');
    await expect(row(page, second)).toHaveAttribute('data-paired', 'beside');
    await shot(page, 'split-folded');

    // Hide the sidebar and both are there, side by side, each with its 80 columns.
    await page.getByRole('button', { name: 'Hide the sidebar' }).click();
    await expect(panes(page)).toHaveCount(2);
    await expect(area(page)).not.toHaveAttribute('data-split-folded', 'true');
    const left = await size(page, 'first');
    const right = await size(page, 'second');
    expect(Math.abs(left.w - right.w)).toBeLessThanOrEqual(1);
    expect(left.w).toBeGreaterThanOrEqual(672);
    await shot(page, 'split-side-by-side');

    // The line goes well past even. Dragged right as far as it goes, the left
    // pane has more than two thirds, and the right one is left its 50 columns.
    const bar = await line(page).boundingBox();
    const lineX = (bar?.x ?? 0) + (bar?.width ?? 0) / 2;
    const lineY = (bar?.y ?? 0) + (bar?.height ?? 0) / 2;
    await page.mouse.move(lineX, lineY);
    await page.mouse.down();
    await page.mouse.move(lineX + 200, lineY, { steps: 4 });
    await page.mouse.move(1436, lineY, { steps: 6 });
    await page.mouse.up();
    const wide = await size(page, 'first');
    const narrow = await size(page, 'second');
    expect(wide.w).toBeGreaterThan(2 * narrow.w);
    // Well under what each pane needs for two to be shown at all.
    expect(narrow.w).toBeLessThan(672 * 0.7);
    // Its shell is told how wide it now is.
    await menu(app, 'pane-second');
    await expect(pane(page, 'second').locator('.xterm-helper-textarea')).toBeFocused();
    await page.keyboard.type('echo cols-$(tput cols)');
    await page.keyboard.press('Enter');
    await expect.poll(() => terminalText(page, second)).toContain('cols-50');
    await shot(page, 'split-two-thirds');
    // The other way, the left pane is the one left with 50 columns.
    await line(page).hover();
    await page.mouse.down();
    await page.mouse.move(4, lineY, { steps: 8 });
    await page.mouse.up();
    expect(Math.abs((await size(page, 'first')).w - narrow.w)).toBeLessThanOrEqual(1);
    await menu(app, 'pane-first');
    await page.getByRole('button', { name: 'Show the sidebar' }).click();

    // Unpair, in a row's menu, ends the pair. Both sessions go on, and you stay where you are.
    await row(page, second).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Unpair' }).click();
    await expect(panes(page)).toHaveCount(1);
    await expect(area(page)).not.toHaveAttribute('data-split', /./);
    await expect(page.locator('[data-paired]')).toHaveCount(0);
    expect(await selectedSessionId(page)).toBe(first);
    expect(await sessionIds(page)).toEqual(ids);
  } finally {
    await app.close();
  }
});

test('a pair lives in one group, is shown whenever you go to either session, and only you change who is in it', async () => {
  const running = await launch();
  const { app, page } = running;
  try {
    await seed(page);
    await createGroup(page, 'Second brain', ['Graph view']);
    await createGroup(page, 'Backpack', [
      'Fix preset sync',
      'Dependabot triage',
      'Festive logo swap',
    ]);
    const graph = await idOf(page, 'Graph view');
    const fix = await idOf(page, 'Fix preset sync');
    const dependabot = await idOf(page, 'Dependabot triage');
    const logo = await idOf(page, 'Festive logo swap');
    const deploy = await idOf(page, 'Deploy agents daemon');
    await row(page, deploy).click();

    // The session you are in cannot go beside itself.
    await row(page, deploy).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Open beside' })).toBeDisabled();
    await page.keyboard.press('Escape');

    // Pairing a session from a group with one that has none brings it over:
    // a pair lives in one place, so its two rows are always one unit.
    await row(page, fix).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open below' }).click();
    await expect(panes(page)).toHaveCount(2);
    expect(await shownIn(page, 'first')).toBe(deploy);
    expect(await shownIn(page, 'second')).toBe(fix);
    expect(await selectedSessionId(page)).toBe(fix);
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual([dependabot, logo]);
    await expect.poll(() => joinedRows(page)).toEqual([deploy, fix]);
    expect((await rowsIn(page, null)).slice(-2)).toEqual([deploy, fix]);
    // Typing goes to the pane you were taken to, not to the row whose menu it was.
    await expect(pane(page, 'second').locator('.xterm-helper-textarea')).toBeFocused();

    // Back in the top pane, the bottom one is not dimmed: its session needs you.
    await menu(app, 'pane-first');
    expect(await selectedSessionId(page)).toBe(deploy);
    await expect(pane(page, 'second').locator('[data-terminal-pane]')).toHaveCSS('opacity', '1');

    // Going to a session with no pair shows it alone. The pair is left as it was.
    await row(page, graph).click();
    await expect(panes(page)).toHaveCount(1);
    await expect(area(page)).not.toHaveAttribute('data-split', /./);
    expect(await shownIn(page, 'first')).toBe(graph);
    await expect(row(page, deploy)).toHaveAttribute('data-paired', 'below');
    await expect(row(page, fix)).toHaveAttribute('data-paired', 'below');
    await expect(row(page, fix)).not.toHaveAttribute('data-beside', 'true');

    // A second pair, for another project: Dependabot triage comes to Graph view's group.
    await row(page, dependabot).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open below' }).click();
    expect(await shownIn(page, 'first')).toBe(graph);
    expect(await shownIn(page, 'second')).toBe(dependabot);
    await expect.poll(() => rowsIn(page, 'Second brain')).toEqual([graph, dependabot]);
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual([logo]);
    await expect(page.locator('[data-pair]')).toHaveCount(2);
    await expect(page.locator('[data-paired]')).toHaveCount(4);
    // The menu fades out; a picture taken at once would show it half gone.
    await expect(page.getByRole('menu')).toHaveCount(0);
    await shot(page, 'split-pairs');

    // Going to either session of a pair shows that pair, both panes of it.
    await row(page, fix).click();
    expect(await shownIn(page, 'first')).toBe(deploy);
    expect(await shownIn(page, 'second')).toBe(fix);
    expect(await selectedSessionId(page)).toBe(fix);
    await expect(row(page, deploy)).toHaveAttribute('data-beside', 'true');
    await expect(pane(page, 'first').locator('[data-terminal-pane]')).toHaveCSS('opacity', '0.5');
    await row(page, graph).click();
    expect(await shownIn(page, 'first')).toBe(graph);
    expect(await shownIn(page, 'second')).toBe(dependabot);

    // Each pair keeps its own layout: turning this one leaves the other stacked.
    await pane(page, 'first').locator('[data-turn-split]').click();
    await expect(area(page)).toHaveAttribute('data-split', 'beside');
    await row(page, deploy).click();
    await expect(area(page)).toHaveAttribute('data-split', 'below');
    await expect(panes(page)).toHaveCount(2);

    // Jump goes to a session. Option Return puts it in the other pane instead,
    // in place of the session there, which goes on without a pair.
    await menu(app, 'jump');
    const foot = page.locator('[data-jump-foot]');
    await expect(foot).toContainText('↵ to jump');
    await expect(foot).toContainText('⌥↵ in the bottom pane');
    await expect(page.locator('[data-jump-beside]')).toHaveText('In the bottom pane');
    await page.locator('[data-jump-field]').fill('festive');
    await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
    await shot(page, 'split-jump');
    await page.keyboard.press('Alt+Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(() => shownIn(page, 'second')).toBe(logo);
    expect(await shownIn(page, 'first')).toBe(deploy);
    expect(await selectedSessionId(page)).toBe(logo);
    await expect(row(page, fix)).not.toHaveAttribute('data-paired', /./);
    // It came out of Backpack to be with its pair; the session it replaced stays where it was.
    await expect.poll(() => joinedRows(page)).toEqual([deploy, logo, graph, dependabot]);
    expect(await rowsIn(page, null)).toContain(fix);
    await shot(page, 'split-two-sessions');

    // A pane's name opens Jump for that pane: what is chosen takes its place.
    await pane(page, 'first').locator('[data-pane-title]').click();
    await expect(page.locator('[data-jump-field]')).toBeFocused();
    expect(await selectedSessionId(page)).toBe(deploy);
    await expect(foot).toContainText('↵ to show in the top pane');
    await page.locator('[data-jump-field]').fill('fix');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await shownIn(page, 'first')).toBe(fix);
    expect(await shownIn(page, 'second')).toBe(logo);
    await expect(row(page, deploy)).not.toHaveAttribute('data-paired', /./);

    // Moving one session of a pair to a group moves the other with it.
    await row(page, logo).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to group' }).hover();
    await page.getByRole('menuitemradio', { name: 'Backpack' }).click();
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual([fix, logo]);
    await expect.poll(() => joinedRows(page)).toEqual([graph, dependabot, fix, logo]);
    expect(await shownIn(page, 'first')).toBe(fix);
    expect(await shownIn(page, 'second')).toBe(logo);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await shot(page, 'split-pair-joined');

    // Plain Jump takes you to the other project, as it was left: side by side, folded here.
    await menu(app, 'jump');
    await page.locator('[data-jump-field]').fill('graph');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await selectedSessionId(page)).toBe(graph);
    await expect(area(page)).toHaveAttribute('data-split', 'beside');
    await expect(row(page, dependabot)).toHaveAttribute('data-beside', 'true');

    // Closing a session ends its pair, and you are in the session it was paired with.
    await row(page, logo).click();
    expect(await shownIn(page, 'second')).toBe(logo);
    await menu(app, 'close-session');
    await expect(row(page, logo)).toHaveCount(0);
    await expect(panes(page)).toHaveCount(1);
    expect(await selectedSessionId(page)).toBe(fix);
    await expect(area(page)).not.toHaveAttribute('data-split', /./);
    // The other pair is untouched.
    await expect(page.locator('[data-paired]')).toHaveCount(2);
  } finally {
    await app.close();
  }
});

test('the line between the panes moves, and a restart brings the pairs back as they were', async () => {
  test.setTimeout(120_000);
  const first = await launch();
  const top = await selectedSessionId(first.page);
  await shellReady(first.page, top);
  await menu(first.app, 'split-below');
  await expect(panes(first.page)).toHaveCount(2);
  const ids = await sessionIds(first.page);
  const bottom = ids.find((id) => id !== top) ?? '';
  await shellReady(first.page, bottom);

  // Even, where it starts.
  const even = await size(first.page, 'first');
  expect(Math.abs(even.h - (await size(first.page, 'second')).h)).toBeLessThanOrEqual(1);

  // Dragged down, the top pane gets more. Its programs are told once, when the line is let go.
  const box = await line(first.page).boundingBox();
  const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  await first.page.mouse.move(x, y);
  await first.page.mouse.down();
  await first.page.mouse.move(x, y + 30, { steps: 4 });
  await first.page.mouse.move(x, y + 60, { steps: 4 });
  await expect(line(first.page)).toHaveAttribute('data-held', 'true');
  await first.page.waitForTimeout(300);
  await shot(first.page, 'split-line-held');
  await first.page.mouse.up();
  await expect(line(first.page)).not.toHaveAttribute('data-held', 'true');
  const dragged = await size(first.page, 'first');
  expect(Math.abs(dragged.h - (even.h + 60))).toBeLessThanOrEqual(2);
  // Typing goes on where it was.
  await expect(pane(first.page, 'second').locator('.xterm-helper-textarea')).toBeFocused();

  // As far as it goes: ten rows are left to the bottom pane.
  await first.page.mouse.move(x, y + 60);
  await first.page.mouse.down();
  await first.page.mouse.move(x, 880, { steps: 6 });
  await first.page.mouse.up();
  const least = await size(first.page, 'second');
  expect(least.h).toBeGreaterThan(280);
  expect(least.h).toBeLessThan(400);

  // Double-click: even again. Then dragged once more, to be kept.
  await line(first.page).dblclick();
  await expect
    .poll(async () => Math.abs((await size(first.page, 'first')).h - even.h))
    .toBeLessThanOrEqual(1);
  const again = await line(first.page).boundingBox();
  const y2 = (again?.y ?? 0) + (again?.height ?? 0) / 2;
  await first.page.mouse.move(x, y2);
  await first.page.mouse.down();
  await first.page.mouse.move(x, y2 - 80, { steps: 6 });
  await first.page.mouse.up();
  const kept = await size(first.page, 'first');
  expect(Math.abs(kept.h - (even.h - 80))).toBeLessThanOrEqual(2);
  await menu(first.app, 'pane-first');
  expect(await selectedSessionId(first.page)).toBe(top);
  await first.app.close();

  // The same two sessions, the same way round, the line where it was, and you in the same pane.
  const second = await launch({ dataFolder: first.dataFolder });
  try {
    const { page } = second;
    await expect(panes(page)).toHaveCount(2);
    await expect(area(page)).toHaveAttribute('data-split', 'below');
    expect(await shownIn(page, 'first')).toBe(top);
    expect(await shownIn(page, 'second')).toBe(bottom);
    expect(await selectedSessionId(page)).toBe(top);
    await expect
      .poll(async () => Math.abs((await size(page, 'first')).h - kept.h))
      .toBeLessThanOrEqual(2);
    await expect(row(page, bottom)).toHaveAttribute('data-beside', 'true');
    await expect(page.locator('[data-paired="below"]')).toHaveCount(2);
  } finally {
    await second.app.close();
  }
});
