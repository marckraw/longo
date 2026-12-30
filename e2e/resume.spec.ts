// What a restart does about an agent that was running. The agent is a stand-in
// that keeps the same record of its conversation as Claude Code does, in a
// throwaway folder, so nothing here touches the real one.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, selectedSessionId, shot, terminalText } from './app.ts';

const fakeClaude = 'fake-claude.sh';
const NOTICE = 'Restored. Above is this session as it was on';

function row(page: Page, id: string) {
  return page.locator(`[data-session-row="${id}"]`);
}

async function runsAgent(page: Page, id: string): Promise<boolean> {
  return page.evaluate(
    (sessionId) => window.qa?.store.getState().statuses[sessionId]?.agent ?? false,
    id,
  );
}

/** Opens Settings the way Command comma does: through the app menu. */
async function openSettings(app: ElectronApplication, page: Page) {
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()?.getMenuItemById('settings')?.click();
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();
  // It fades in; a picture taken before it has finished shows it half there.
  await expect(dialog).toHaveCSS('opacity', '1');
  return { dialog, resume: dialog.getByRole('switch', { name: 'Resume agents' }) };
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/**
 * A screen with its spaces and line ends taken out. A command line as long as
 * the one that resumes the stand-in wraps on a Mac with a long prompt, and a
 * shell may break it anywhere, in the middle of a word too.
 */
function squashed(text: string): string {
  return text.replaceAll(/\s+/g, '');
}

test('an agent that was running is resumed after a restart, unless Settings says not to', async () => {
  test.setTimeout(150_000);
  const env = {
    CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), 'longo-qa-claude-')),
    LONGO_QA_CLAUDE: fakeClaude,
  };

  // An agent starts a conversation, and the app notices it.
  const first = await launch({ env });
  const id = await selectedSessionId(first.page);
  await expect.poll(() => terminalText(first.page, id)).not.toBe('');
  await first.page.locator('[data-terminal-host]').click();
  // With options, and a prompt that mentions one more.
  await first.page.keyboard.type(
    `${fakeClaude} --model 'opus[1m]' --dangerously-skip-permissions what does --ide do`,
  );
  await first.page.keyboard.press('Enter');
  const started = /started conversation (?<conversation>[0-9a-f-]{36})/;
  await expect.poll(() => terminalText(first.page, id)).toMatch(started);
  const conversation = started.exec(await terminalText(first.page, id))?.groups?.['conversation'];
  expect(conversation).toBeDefined();
  await expect.poll(() => runsAgent(first.page, id), { timeout: 15_000 }).toBe(true);
  await first.app.close();

  // After a restart the agent is back with the same conversation, on a clean screen.
  const second = await launch({ dataFolder: first.dataFolder, env });
  try {
    const { app, page } = second;
    await expect(page.locator('[data-session-row]')).toHaveCount(1);
    await expect
      .poll(() => terminalText(page, id), { timeout: 20_000 })
      .toContain(`resumed conversation ${conversation}`);
    // And with the options it was started with, but nothing out of the prompt.
    await expect
      .poll(() => terminalText(page, id))
      .toMatch(/with options: --model opus\[1m\] --dangerously-skip-permissions\s*$/);
    const shown = await terminalText(page, id);
    expect(shown).not.toContain(NOTICE);
    expect(shown).not.toContain('started conversation');
    await expect.poll(() => runsAgent(page, id), { timeout: 15_000 }).toBe(true);
    await expect(row(page, id)).toContainText('Fake task');
    // It has resumed, not finished anything: the row says so until its next turn.
    await expect(row(page, id)).toContainText('Resumed in ~');
    await shot(page, 'agent-resumed');

    // Settings: on unless you turn it off, and a change is kept at once.
    const { dialog, resume } = await openSettings(app, page);
    await expect(resume).toBeChecked();
    await shot(page, 'settings');
    await resume.click();
    await expect(resume).not.toBeChecked();
    // The switch slides; a picture taken at once shows it where it was.
    await page.waitForTimeout(300);
    await shot(page, 'settings-resume-off');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
  } finally {
    await second.app.close();
  }

  // With it off, the session comes back as a shell, under what its screen showed. The
  // command that would resume its agent is typed at the prompt and left there.
  const third = await launch({ dataFolder: first.dataFolder, env });
  try {
    const { app, page } = third;
    await expect.poll(() => terminalText(page, id)).toContain(NOTICE);
    await expect.poll(() => terminalText(page, id)).toContain('It was running');
    await expect(row(page, id)).toContainText('Idle in');
    const typed = squashed(
      `--resume ${conversation} --model 'opus[1m]' --dangerously-skip-permissions`,
    );
    const sinceNotice = async (): Promise<string> => {
      const shown = squashed(await terminalText(page, id));
      return shown.slice(shown.indexOf(squashed(NOTICE)));
    };
    await expect.poll(sinceNotice, { timeout: 15_000 }).toContain(typed);
    // Long enough for it to have run, had it been run.
    await page.waitForTimeout(2500);
    const shown = await terminalText(page, id);
    expect(count(shown, `resumed conversation ${conversation}`)).toBe(1);
    expect(shown.indexOf('resumed conversation')).toBeLessThan(shown.indexOf(NOTICE));
    expect(await runsAgent(page, id)).toBe(false);
    await shot(page, 'agent-offered');

    // Clearing the line turns the offer down: the session runs nothing now.
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.press('Control+C');
    await page.waitForTimeout(2500);

    // The setting itself was kept, and can be switched back on.
    const { dialog, resume } = await openSettings(app, page);
    await expect(resume).not.toBeChecked();
    await resume.click();
    await expect(resume).toBeChecked();
    await dialog.getByRole('button', { name: 'Done' }).click();
  } finally {
    await third.app.close();
  }

  // Back on, but no agent was running when the app quit: there is nothing to resume.
  const fourth = await launch({ dataFolder: first.dataFolder, env });
  try {
    const { app, page } = fourth;
    await expect.poll(() => terminalText(page, id)).toContain(NOTICE);
    await page.waitForTimeout(2500);
    const shown = squashed(await terminalText(page, id));
    // Nothing was typed after the last time it was restored.
    expect(shown.slice(shown.lastIndexOf(squashed(NOTICE)))).not.toContain('--resume');
    expect(count(await terminalText(page, id), `resumed conversation ${conversation}`)).toBe(1);
    expect(await runsAgent(page, id)).toBe(false);
    const { resume } = await openSettings(app, page);
    await expect(resume).toBeChecked();
  } finally {
    await fourth.app.close();
  }
});

test('settings in light mode', async () => {
  const { app, page } = await launch({ appearance: 'light' });
  try {
    const { resume } = await openSettings(app, page);
    await expect(resume).toBeChecked();
    await shot(page, 'settings-light');
    // Esc closes it and puts you back in the terminal.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('[data-terminal-host] .xterm-helper-textarea')).toBeFocused();
  } finally {
    await app.close();
  }
});
