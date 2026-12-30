// Splits: sessions shown together, driven the way a person would: the menu's
// shortcuts, the buttons in the pane bar, a row's menu, Jump and the lines
// between the panes.

import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, selectedSessionId, sessionIds, shot, terminalText } from './app.ts';
import { createGroup, heading, seed } from './seed.ts';

const area = (page: Page) => page.locator('main');
const panes = (page: Page) => page.locator('[data-pane]');
/** A pane by its number in its split, from 0, in pane order. */
const paneAt = (page: Page, index: number) => page.locator(`[data-pane="${index}"]`);
const pane = (page: Page, side: 'first' | 'second') => paneAt(page, side === 'first' ? 0 : 1);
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

/** The sessions the panes on screen show, in pane order. */
async function paneSessions(page: Page): Promise<Array<string>> {
  const shown = await page.locator('[data-pane]').evaluateAll((all) =>
    all.map((each) => ({
      at: Number(each.getAttribute('data-pane')),
      id: each.getAttribute('data-pane-session') ?? '',
    })),
  );
  return shown.toSorted((a, b) => a.at - b.at).map((each) => each.id);
}

async function boxOf(
  page: Page,
  index: number,
): Promise<{ x: number; y: number; w: number; h: number }> {
  const box = await paneAt(page, index).boundingBox();
  return { x: box?.x ?? 0, y: box?.y ?? 0, w: box?.width ?? 0, h: box?.height ?? 0 };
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

/** The sessions whose rows are drawn joined to others', from the top: those of every split. */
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

test('a split shows a new session with this one, shows one pane or both, and ends when one is taken out', async () => {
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
    await menu(app, 'pane-up');
    await expect.poll(() => selectedSessionId(page)).toBe(first);
    await expect(pane(page, 'first').locator('.xterm-helper-textarea')).toBeFocused();
    await page.keyboard.type('echo above-$((40+3))');
    await page.keyboard.press('Enter');
    await expect.poll(() => terminalText(page, first)).toContain('above-43');
    expect(await terminalText(page, second)).not.toContain('above-43');

    // Command D would put a third pane beside this one. Beside the sidebar
    // there is no room for that, so it starts nothing, and says why.
    await menu(app, 'split-beside');
    await expect(
      page.getByText('There is no room for another pane beside this one.'),
    ).toBeVisible();
    expect(await sessionIds(page)).toEqual(ids);
    await expect(area(page)).toHaveAttribute('data-split', 'below');
    await expect(panes(page)).toHaveCount(2);

    // Shift Command Return: only the pane you are in. The split is kept, and the switch shows the other.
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
    await menu(app, 'pane-left');
    await expect.poll(() => selectedSessionId(page)).toBe(first);

    // Taken out of the split, in a row's menu, the two go on each alone, and you stay where you are.
    await row(page, second).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Take out of the split' }).click();
    await expect(panes(page)).toHaveCount(1);
    await expect(area(page)).not.toHaveAttribute('data-split', /./);
    await expect(page.locator('[data-paired]')).toHaveCount(0);
    expect(await selectedSessionId(page)).toBe(first);

    // Open beside, in the other row's menu, puts the two side by side. This
    // window has no room for two beside the sidebar: the split folds.
    await row(page, second).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open beside' }).click();
    await expect(area(page)).toHaveAttribute('data-split', 'beside');
    await expect(area(page)).toHaveAttribute('data-split-folded', 'true');
    await expect(panes(page)).toHaveCount(1);
    expect(await selectedSessionId(page)).toBe(second);
    await menu(app, 'pane-left');
    await expect.poll(() => shownIn(page, 'first')).toBe(first);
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
    // Its shell is told how wide it now is. That is a few frames after the line
    // is let go, so a shell asked before then still says the width it had.
    await menu(app, 'pane-right');
    await expect(pane(page, 'second').locator('.xterm-helper-textarea')).toBeFocused();
    await expect(async () => {
      await page.keyboard.type('echo cols-$(tput cols)');
      await page.keyboard.press('Enter');
      await expect.poll(() => terminalText(page, second), { timeout: 1500 }).toContain('cols-50');
    }).toPass({ timeout: 10_000 });
    await shot(page, 'split-two-thirds');
    // The other way, the left pane is the one left with 50 columns.
    await line(page).hover();
    await page.mouse.down();
    await page.mouse.move(4, lineY, { steps: 8 });
    await page.mouse.up();
    expect(Math.abs((await size(page, 'first')).w - narrow.w)).toBeLessThanOrEqual(1);
    await menu(app, 'pane-left');
    await page.getByRole('button', { name: 'Show the sidebar' }).click();

    // Taking one of two out ends the split. Both sessions go on, and you stay where you are.
    await row(page, second).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Take out of the split' }).click();
    await expect(panes(page)).toHaveCount(1);
    await expect(area(page)).not.toHaveAttribute('data-split', /./);
    await expect(page.locator('[data-paired]')).toHaveCount(0);
    expect(await selectedSessionId(page)).toBe(first);
    expect(await sessionIds(page)).toEqual(ids);
  } finally {
    await app.close();
  }
});

test('a split lives in one group, is shown whenever you go to one of its sessions, and only you change who is in it', async () => {
  const running = await launch();
  const { app, page } = running;
  try {
    // One of the plain shells gets a name, so that Jump can find it.
    const [scratch = ''] = await seed(page);
    await page.evaluate((id) => window.api.sessions.rename(id, 'Scratch'), scratch);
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

    // Showing a session from a group with one that has none brings it over:
    // a split lives in one place, so its rows are always one unit.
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
    await menu(app, 'pane-up');
    await expect.poll(() => selectedSessionId(page)).toBe(deploy);
    await expect(pane(page, 'second').locator('[data-terminal-pane]')).toHaveCSS('opacity', '1');

    // Going to a session with no split shows it alone. The split is left as it was.
    await row(page, graph).click();
    await expect(panes(page)).toHaveCount(1);
    await expect(area(page)).not.toHaveAttribute('data-split', /./);
    expect(await shownIn(page, 'first')).toBe(graph);
    await expect(row(page, deploy)).toHaveAttribute('data-paired', 'below');
    await expect(row(page, fix)).toHaveAttribute('data-paired', 'below');
    await expect(row(page, fix)).not.toHaveAttribute('data-beside', 'true');

    // A second split, for another project: Dependabot triage comes to Graph view's group.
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

    // Going to either session of a split shows that split, both panes of it.
    await row(page, fix).click();
    expect(await shownIn(page, 'first')).toBe(deploy);
    expect(await shownIn(page, 'second')).toBe(fix);
    expect(await selectedSessionId(page)).toBe(fix);
    await expect(row(page, deploy)).toHaveAttribute('data-beside', 'true');
    await expect(pane(page, 'first').locator('[data-terminal-pane]')).toHaveCSS('opacity', '0.5');
    await row(page, graph).click();
    expect(await shownIn(page, 'first')).toBe(graph);
    expect(await shownIn(page, 'second')).toBe(dependabot);

    // Each split keeps its own layout. This one is put side by side, with the
    // sidebar out of the way so that there is room: Option Return in Jump opens
    // a session beside the one you are in, and one of your own split moves there.
    await page.getByRole('button', { name: 'Hide the sidebar' }).click();
    await menu(app, 'jump');
    await page.locator('[data-jump-field]').fill('dependabot');
    await page.keyboard.press('Alt+Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(area(page)).toHaveAttribute('data-split', 'beside');
    await expect(panes(page)).toHaveCount(2);
    expect(await paneSessions(page)).toEqual([graph, dependabot]);
    await page.getByRole('button', { name: 'Show the sidebar' }).click();
    // The other is still stacked.
    await row(page, deploy).click();
    await expect(area(page)).toHaveAttribute('data-split', 'below');
    await expect(panes(page)).toHaveCount(2);

    // Jump goes to a session. Option Return opens it in a new pane beside the
    // one you are in instead, and with Shift under it.
    await menu(app, 'jump');
    const foot = page.locator('[data-jump-foot]');
    await expect(foot).toContainText('↵ to jump');
    await expect(foot).toContainText('⌥↵ beside');
    await expect(foot).toContainText('⇧⌥↵ below');
    await expect(page.locator('[data-jump-beside]')).toHaveText('On screen');
    await page.locator('[data-jump-field]').fill('festive');
    await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
    await shot(page, 'split-jump');
    // Beside this pane there is no room, and nothing changes.
    await page.keyboard.press('Alt+Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(
      page.getByText('There is no room for another pane beside this one.'),
    ).toBeVisible();
    await expect(panes(page)).toHaveCount(2);
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual([logo]);
    // Under it there is: a third pane, between the two.
    await menu(app, 'jump');
    await page.locator('[data-jump-field]').fill('festive');
    await page.keyboard.press('Shift+Alt+Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(panes(page)).toHaveCount(3);
    await expect(area(page)).toHaveAttribute('data-split-panes', '3');
    expect(await paneSessions(page)).toEqual([deploy, logo, fix]);
    expect(await selectedSessionId(page)).toBe(logo);
    // It came out of Backpack to be with the others, and the three rows are one box.
    await expect.poll(() => joinedRows(page)).toEqual([deploy, logo, fix, graph, dependabot]);
    await expect(page.locator('[data-pair]')).toHaveCount(2);
    // The message from before fades out; a picture taken at once would show it half gone.
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
    await shot(page, 'split-three-stacked');

    // A pane's name opens Jump for that pane: what is chosen takes its place,
    // and the session that was there goes on alone.
    await paneAt(page, 0).locator('[data-pane-title]').click();
    await expect(page.locator('[data-jump-field]')).toBeFocused();
    expect(await selectedSessionId(page)).toBe(deploy);
    await expect(foot).toContainText('↵ to show in this pane');
    await page.locator('[data-jump-field]').fill('scratch');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await paneSessions(page)).toEqual([scratch, logo, fix]);
    await expect(row(page, deploy)).not.toHaveAttribute('data-paired', /./);

    // Moving one session of a split to a group moves the others with it.
    await row(page, logo).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to group' }).hover();
    await page.getByRole('menuitemradio', { name: 'Backpack' }).click();
    await expect.poll(() => rowsIn(page, 'Backpack')).toEqual([scratch, logo, fix]);
    await expect.poll(() => joinedRows(page)).toEqual([graph, dependabot, scratch, logo, fix]);
    expect(await paneSessions(page)).toEqual([scratch, logo, fix]);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await shot(page, 'split-joined-rows');

    // Plain Jump takes you to the other project, as it was left: side by side, folded here.
    await menu(app, 'jump');
    await page.locator('[data-jump-field]').fill('graph');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await selectedSessionId(page)).toBe(graph);
    await expect(area(page)).toHaveAttribute('data-split', 'beside');
    await expect(row(page, dependabot)).toHaveAttribute('data-beside', 'true');

    // Closing a session takes it out of its split. You are in the pane before it,
    // and the others stay together.
    await row(page, logo).click();
    expect(await paneSessions(page)).toEqual([scratch, logo, fix]);
    await menu(app, 'close-session');
    await expect(row(page, logo)).toHaveCount(0);
    await expect(panes(page)).toHaveCount(2);
    expect(await selectedSessionId(page)).toBe(scratch);
    expect(await paneSessions(page)).toEqual([scratch, fix]);
    // The other split is untouched.
    await expect(page.locator('[data-paired]')).toHaveCount(4);
  } finally {
    await app.close();
  }
});

test('the line between the panes moves, and a restart brings the splits back as they were', async () => {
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

  // As far as it goes: five rows are left to the bottom pane.
  await first.page.mouse.move(x, y + 60);
  await first.page.mouse.down();
  await first.page.mouse.move(x, 880, { steps: 6 });
  await first.page.mouse.up();
  const least = await size(first.page, 'second');
  expect(least.h).toBeGreaterThan(200);
  expect(least.h).toBeLessThan(260);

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
  await menu(first.app, 'pane-up');
  await expect.poll(() => selectedSessionId(first.page)).toBe(top);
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

test('a split holds more than two: a main pane, and a column of commands beside it', async () => {
  test.setTimeout(120_000);
  const first = await launch();
  const { app, page, dataFolder } = first;
  const main = await selectedSessionId(page);
  await shellReady(page, main);
  // With the sidebar out of the way this window has room for two side by side.
  await page.getByRole('button', { name: 'Hide the sidebar' }).click();

  // Command D: a pane on the right. Shift Command D in it, twice: two more under it.
  await menu(app, 'split-beside');
  await expect(panes(page)).toHaveCount(2);
  await menu(app, 'split-below');
  await expect(panes(page)).toHaveCount(3);
  await menu(app, 'split-below');
  await expect(panes(page)).toHaveCount(4);
  await expect(area(page)).toHaveAttribute('data-split', 'beside');
  await expect(area(page)).toHaveAttribute('data-split-panes', '4');
  const [, one = '', two = '', three = ''] = await paneSessions(page);
  expect(await paneSessions(page)).toEqual([main, one, two, three]);
  // You are in the newest, at the bottom, and it takes the keys.
  expect(await selectedSessionId(page)).toBe(three);
  await shellReady(page, three);
  await expect(paneAt(page, 3).locator('.xterm-helper-textarea')).toBeFocused();

  // The main pane has the left half, top to bottom. The three share the right half evenly.
  const left = await boxOf(page, 0);
  const boxes = [await boxOf(page, 1), await boxOf(page, 2), await boxOf(page, 3)];
  expect(left.x).toBe(0);
  expect(Math.abs(left.w - 720)).toBeLessThanOrEqual(1);
  expect(left.h).toBe(900);
  for (const box of boxes) {
    expect(Math.abs(box.x - 721)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.w - 719)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.h - 299)).toBeLessThanOrEqual(1);
  }
  expect(boxes[1]?.y).toBeGreaterThan(boxes[0]?.y ?? 0);
  expect(boxes[2]?.y).toBeGreaterThan(boxes[1]?.y ?? 0);
  // Every pane has its own shell, told its own size: a third of the window's
  // height, and no fewer than the 80 columns a pane beside another is promised.
  // How many more depends on the screen: a character is 7.5 points wide on a
  // Retina one and 7 on any other, which the machine that builds a release has.
  await page.keyboard.type('echo rows-$(tput lines)-cols-$(tput cols)');
  await page.keyboard.press('Enter');
  const told = /rows-(\d+)-cols-(\d+)/;
  await expect.poll(() => terminalText(page, three)).toMatch(told);
  const [, rows = '', cols = ''] = told.exec(await terminalText(page, three)) ?? [];
  expect(Number(rows)).toBeGreaterThanOrEqual(5);
  expect(Number(rows)).toBeLessThanOrEqual(9);
  expect(Number(cols)).toBeGreaterThanOrEqual(80);
  expect(Number(cols)).toBeLessThanOrEqual(95);
  await page.waitForTimeout(300);
  await shot(page, 'split-main-and-column');

  // A third column has no room here, and says so.
  await menu(app, 'split-beside');
  await expect(page.getByText('There is no room for another pane beside this one.')).toBeVisible();
  await expect(panes(page)).toHaveCount(4);

  // Option Command and an arrow goes to the pane that lies that way. Coming
  // back to the column, you land in the pane you left it from.
  await menu(app, 'pane-up');
  await expect.poll(() => selectedSessionId(page)).toBe(two);
  await menu(app, 'pane-left');
  await expect.poll(() => selectedSessionId(page)).toBe(main);
  await expect(paneAt(page, 0).locator('.xterm-helper-textarea')).toBeFocused();
  // Nothing lies above the main pane, or to its left.
  await menu(app, 'pane-up');
  await menu(app, 'pane-left');
  await expect.poll(() => selectedSessionId(page)).toBe(main);
  await menu(app, 'pane-right');
  await expect.poll(() => selectedSessionId(page)).toBe(two);
  await menu(app, 'pane-down');
  await expect.poll(() => selectedSessionId(page)).toBe(three);
  // The panes you are not in are dimmed.
  await expect(paneAt(page, 0).locator('[data-terminal-pane]')).toHaveCSS('opacity', '0.5');
  await expect(paneAt(page, 3).locator('[data-terminal-pane]')).toHaveCSS('opacity', '1');

  // A line in the column moves only the two panes it lies between.
  const lines = page.locator('[data-split-line="panes"]');
  await expect(lines).toHaveCount(2);
  await expect(page.locator('[data-split-line="sides"]')).toHaveCount(1);
  const bar = await lines.first().boundingBox();
  const x = (bar?.x ?? 0) + (bar?.width ?? 0) / 2;
  const y = (bar?.y ?? 0) + (bar?.height ?? 0) / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 20, { steps: 4 });
  await page.mouse.move(x, y + 50, { steps: 4 });
  await page.mouse.up();
  expect(Math.abs((await boxOf(page, 1)).h - 349)).toBeLessThanOrEqual(2);
  expect(Math.abs((await boxOf(page, 2)).h - 249)).toBeLessThanOrEqual(2);
  expect(Math.abs((await boxOf(page, 3)).h - 299)).toBeLessThanOrEqual(1);
  expect(Math.abs((await boxOf(page, 0)).w - 720)).toBeLessThanOrEqual(1);
  // Dragged as far as it goes, the pane under it keeps its five rows.
  await lines.first().hover();
  await page.mouse.down();
  await page.mouse.move(x, 880, { steps: 6 });
  await page.mouse.up();
  const squeezed = await boxOf(page, 2);
  expect(squeezed.h).toBeGreaterThan(200);
  expect(squeezed.h).toBeLessThan(260);
  expect(Math.abs((await boxOf(page, 3)).h - 299)).toBeLessThanOrEqual(1);
  // Double-click: the column is even again.
  await lines.first().dblclick();
  await expect.poll(async () => Math.abs((await boxOf(page, 1)).h - 299)).toBeLessThanOrEqual(1);
  expect(Math.abs((await boxOf(page, 2)).h - 299)).toBeLessThanOrEqual(1);
  // The line between the sides gives the main pane more, and every pane of the column less.
  const sides = await page.locator('[data-split-line="sides"]').boundingBox();
  const sx = (sides?.x ?? 0) + (sides?.width ?? 0) / 2;
  await page.mouse.move(sx, 450);
  await page.mouse.down();
  await page.mouse.move(sx + 40, 450, { steps: 4 });
  await page.mouse.move(sx + 100, 450, { steps: 4 });
  await page.mouse.up();
  expect(Math.abs((await boxOf(page, 0)).w - 820)).toBeLessThanOrEqual(2);
  expect(Math.abs((await boxOf(page, 2)).w - 619)).toBeLessThanOrEqual(2);

  // With the sidebar back there is no room for two side by side: the split
  // folds to the pane you are in, and the switch goes round the others.
  await page.getByRole('button', { name: 'Show the sidebar' }).click();
  await expect(area(page)).toHaveAttribute('data-split-folded', 'true');
  await expect(panes(page)).toHaveCount(1);
  // All four rows are one box, in pane order.
  await expect(page.locator('[data-pair]')).toHaveCount(1);
  await expect.poll(() => joinedRows(page)).toEqual([main, one, two, three]);
  await expect(page.locator('[data-pane-switch] span')).toHaveCount(4);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
  await shot(page, 'split-of-four-folded');
  const before = await selectedSessionId(page);
  await page.locator('[data-pane-switch]').click();
  expect(await selectedSessionId(page)).not.toBe(before);
  await expect(panes(page)).toHaveCount(1);
  // Folded, one more can always be added: nothing on screen is lost by it.
  await row(page, three).click();
  await menu(app, 'split-below');
  await expect(area(page)).toHaveAttribute('data-split-panes', '5');
  const four = await selectedSessionId(page);
  await expect.poll(() => joinedRows(page)).toEqual([main, one, two, three, four]);

  // Taken out of the split, a session goes on alone and the others stay together.
  await row(page, one).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Take out of the split' }).click();
  await expect.poll(() => joinedRows(page)).toEqual([main, two, three, four]);
  await expect(row(page, one)).not.toHaveAttribute('data-paired', /./);
  await expect(area(page)).toHaveAttribute('data-split-panes', '4');
  await app.close();

  // After a restart the same sessions are together, laid out as they were.
  const second = await launch({ dataFolder });
  try {
    await expect(area(second.page)).toHaveAttribute('data-split', 'beside');
    await expect(area(second.page)).toHaveAttribute('data-split-panes', '4');
    await expect.poll(() => joinedRows(second.page)).toEqual([main, two, three, four]);
    await second.page.getByRole('button', { name: 'Hide the sidebar' }).click();
    await expect(panes(second.page)).toHaveCount(4);
    expect(await paneSessions(second.page)).toEqual([main, two, three, four]);
    // The main pane is as wide as it was dragged to.
    expect(Math.abs((await boxOf(second.page, 0)).w - 820)).toBeLessThanOrEqual(2);
  } finally {
    await second.app.close();
  }
});
