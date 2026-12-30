// What a restart does about the thing a session was running. An agent the app
// knows how to resume comes back by itself; anything else is typed at the new
// prompt and left for you. Codex is a stand-in that keeps the same files as
// the real one, in a throwaway folder, so nothing here touches the real one.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { launch, selectedSessionId, shot, terminalText } from './app.ts';

const fakeCodex = 'fake-codex.sh';
const NOTICE = 'Restored. Above is this session as it was on';
const OFFER = 'It was running sleep 300. Press Enter to run it again.';

function row(page: Page, id: string) {
  return page.locator(`[data-session-row="${id}"]`);
}

/** The program the app says is in the foreground of a session. */
async function foreground(page: Page, id: string): Promise<string> {
  return page.evaluate(
    (sessionId) =>
      window.qa?.store.getState().sessions.find((session) => session.id === sessionId)
        ?.foreground ?? '',
    id,
  );
}

/** The session's own shell: zsh on most Macs, bash on some. */
async function shellOf(page: Page, id: string): Promise<string> {
  return page.evaluate(
    (sessionId) =>
      window.qa?.store.getState().sessions.find((session) => session.id === sessionId)?.shellName ??
      '',
    id,
  );
}

async function type(page: Page, id: string, line: string): Promise<void> {
  await expect.poll(() => terminalText(page, id)).not.toBe('');
  await page.locator('[data-terminal-host]').click();
  await page.keyboard.type(line);
  await page.keyboard.press('Enter');
}

/** The part of a session's screen that came after the line saying it was restored. */
async function sinceRestored(page: Page, id: string): Promise<string> {
  const shown = await terminalText(page, id);
  return shown.slice(shown.lastIndexOf(NOTICE));
}

test('a program that was running is typed at the new prompt, and left for you to run', async () => {
  test.setTimeout(120_000);
  const first = await launch();
  const id = await selectedSessionId(first.page);
  await type(first.page, id, 'sleep 300');
  await expect.poll(() => foreground(first.page, id), { timeout: 15_000 }).toBe('sleep');
  // Long enough for what it runs to have been written down.
  await first.page.waitForTimeout(1000);
  await first.app.close();

  // After a restart its command is at the prompt, and the line above says so. Nothing runs.
  const second = await launch({ dataFolder: first.dataFolder });
  try {
    const { page } = second;
    await expect.poll(() => terminalText(page, id)).toContain(OFFER);
    await expect.poll(() => sinceRestored(page, id), { timeout: 15_000 }).toMatch(/sleep 300\s*$/);
    await page.waitForTimeout(2500);
    expect(await foreground(page, id)).toBe(await shellOf(page, id));
    await expect(row(page, id)).toContainText('Idle in');
    await shot(page, 'restored-offer');
  } finally {
    await second.app.close();
  }

  // Left alone, it is offered again the next time. Enter runs it.
  const third = await launch({ dataFolder: first.dataFolder });
  try {
    const { page } = third;
    await expect.poll(() => sinceRestored(page, id), { timeout: 15_000 }).toMatch(/sleep 300\s*$/);
    await page.locator('[data-terminal-host]').click();
    await page.keyboard.press('Enter');
    await expect.poll(() => foreground(page, id), { timeout: 15_000 }).toBe('sleep');
    // Stopped, it is not what the session runs any more.
    await page.keyboard.press('Control+C');
    await expect
      .poll(() => foreground(page, id), { timeout: 15_000 })
      .toBe(await shellOf(page, id));
    await page.waitForTimeout(2000);
  } finally {
    await third.app.close();
  }

  const fourth = await launch({ dataFolder: first.dataFolder });
  try {
    const { page } = fourth;
    await expect.poll(() => terminalText(page, id)).toContain(NOTICE);
    await page.waitForTimeout(2500);
    expect(await sinceRestored(page, id)).not.toContain('sleep 300');
  } finally {
    await fourth.app.close();
  }
});

test('Codex is resumed with the conversation it had', async () => {
  test.setTimeout(120_000);
  const env = {
    CODEX_HOME: mkdtempSync(join(tmpdir(), 'longo-qa-codex-')),
    LONGO_QA_CODEX: fakeCodex,
  };

  const first = await launch({ env });
  const id = await selectedSessionId(first.page);
  await type(first.page, id, `${fakeCodex} --sandbox workspace-write --search`);
  const started = /started conversation (?<conversation>[0-9a-f-]{36})/;
  await expect.poll(() => terminalText(first.page, id)).toMatch(started);
  const conversation = started.exec(await terminalText(first.page, id))?.groups?.['conversation'];
  expect(conversation).toBeDefined();
  // It is named for what it is, and counts as an agent.
  await expect.poll(() => foreground(first.page, id), { timeout: 15_000 }).toBe('codex');
  await first.page.waitForTimeout(1000);
  await first.app.close();

  // After a restart it is back with the same conversation, on a clean screen.
  const second = await launch({ dataFolder: first.dataFolder, env });
  try {
    const { page } = second;
    await expect
      .poll(() => terminalText(page, id), { timeout: 20_000 })
      .toContain(`resumed conversation ${conversation}`);
    await expect
      .poll(() => terminalText(page, id))
      .toContain('with options: --sandbox workspace-write --search');
    const shown = await terminalText(page, id);
    expect(shown).not.toContain(NOTICE);
    expect(shown).not.toContain('started conversation');
    await expect.poll(() => foreground(page, id), { timeout: 15_000 }).toBe('codex');
    await expect(row(page, id)).toContainText('Resumed in ~');
    await page.waitForTimeout(1000);
  } finally {
    await second.app.close();
  }

  // And again: by now its own command line names the conversation.
  const third = await launch({ dataFolder: first.dataFolder, env });
  try {
    const { page } = third;
    await expect
      .poll(() => terminalText(page, id), { timeout: 20_000 })
      .toContain(`resumed conversation ${conversation}`);
    await expect
      .poll(() => terminalText(page, id))
      .toContain('with options: --sandbox workspace-write --search');
  } finally {
    await third.app.close();
  }
});
