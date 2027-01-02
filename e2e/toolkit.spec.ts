// The toolkit and the landscape, driven the way a person would, with stand-ins
// for the three agents. The run never asks your own agents anything.

import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { launch, root, selectedSessionId, shot, terminalText } from './app.ts';

const CONVERSATION = '0f0f0f0f-aaaa-4bbb-8ccc-121212121212';

interface Mac {
  home: string;
  shop: string;
  env: Record<string, string>;
  /** What the stand-ins were asked, in order */
  asked: () => Array<string>;
  answer: (name: string, text: string) => void;
  /** Writes what a conversation was given, as Claude Code does when you send your first message */
  give: (names: Array<string>, at: number) => void;
  /** Writes what a Codex conversation was told: the whole, or a change to it, as Codex does */
  tellCodex: (full: boolean, state: CodexState, at: number) => void;
}

/** What Codex writes down of what it told a conversation, as far as longo. reads it. */
interface CodexState {
  host_skills: { body: string; includeInstructions?: boolean };
  tools?: Record<string, string>;
  top_level_tools?: { tools: Record<string, string> };
}

/** The list of skills in Codex's words. */
const codexList = (...names: Array<string>): string =>
  [
    '\n## Skills',
    '### Available skills',
    ...names.map((name) => `- ${name}: (file: r0/x)`),
    '',
  ].join('\n');

const claudeTable = (rows: Array<[string, string]>): string =>
  [
    '### Skills',
    '',
    '| Skill | Source | Tokens |',
    '|---|---|---|',
    ...rows.map(([name, source]) => `| ${name} | ${source} | ~80 |`),
  ].join('\n');

const figma = Array.from({ length: 17 }, (_unused, at) => `figma:figma-${at + 1}`);
const told: Array<[string, string]> = [
  ['shop-design', 'Project'],
  ['shop-deploy', 'Project'],
  ['notes', 'User'],
  ['frontend-design:frontend-design', 'Plugin (frontend-design)'],
  ...figma.map((name): [string, string] => [name, 'claude.ai sync']),
  ['code-review', 'Built-in'],
  ['simplify', 'Built-in'],
];

function claudeAnswer(rows: Array<[string, string]>, servers = false): string {
  const init = {
    type: 'system',
    subtype: 'init',
    tools: servers ? ['mcp__chat__send', 'mcp__chat__read', 'mcp__claude_ai_Linear__get'] : [],
    skills: [...rows.map(([name]) => name), 'batch'],
    mcp_servers: servers
      ? [
          { name: 'chat', status: 'connected', source: 'user' },
          { name: 'claude.ai Linear', status: 'connected', source: 'claudeai' },
          { name: 'claude.ai Gmail', status: 'needs-auth', source: 'claudeai' },
        ]
      : [],
    plugins: [],
  };
  return [init, { type: 'result', result: claudeTable(rows) }]
    .map((line) => JSON.stringify(line))
    .join('\n');
}

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function makeMac(): Mac {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'longo-agents-')));
  const shop = join(home, 'work', 'shop');
  for (const name of ['claude', 'codex', 'agy']) {
    copyFileSync(join(root, 'e2e', 'fixtures', 'agents', name), join(home, name));
  }
  mkdirSync(join(shop, '.git'), { recursive: true });
  for (const name of ['shop-design', 'shop-deploy']) {
    write(
      join(shop, '.claude', 'skills', name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: How the shop does its ${name.slice(5)}.\n---\n`,
    );
  }
  write(join(shop, '.mcp.json'), '{"mcpServers":{"stock":{"command":"false"}}}');
  write(
    join(home, '.claude.json'),
    JSON.stringify({ projects: { [shop]: { hasTrustDialogAccepted: true } } }),
  );

  write(join(home, '.codex', 'config.toml'), '[mcp_servers.chat]\nurl = "https://chat.test"\n');

  const answer = (name: string, text: string): void => write(join(home, 'answers', name), text);
  answer('claude-skills.jsonl', claudeAnswer(told));
  answer('claude-servers.jsonl', claudeAnswer(told, true));
  const own = {
    description: 'How the shop does its design.',
    scope: 'repo',
    enabled: true,
    pluginId: null as string | null,
  };
  const early = {
    ...own,
    name: 'shop-design',
    path: join(shop, '.agents/skills/shop-design/SKILL.md'),
  };
  const late = {
    ...own,
    name: 'notion:design-notes',
    path: '/n/SKILL.md',
    scope: 'user',
    pluginId: 'notion@openai-curated-remote',
  };
  const codex = (skills: Array<typeof early>): string =>
    JSON.stringify({ data: [{ cwd: shop, skills, errors: [] }] });
  answer('codex-early.json', codex([early]));
  answer('codex-skills.json', codex([early, late]));
  answer(
    'codex-servers.json',
    JSON.stringify({
      data: [
        {
          name: 'chat',
          authStatus: 'bearerToken',
          toolsError: 'MCP startup failed: CHAT_TOKEN is not set',
        },
      ],
    }),
  );
  answer(
    'agy-skills.json',
    JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'skills',
        data: {
          skills: [
            {
              name: 'swarm',
              description: 'x',
              path: '/b/swarm/SKILL.md',
              builtin: true,
              model_invocable: true,
            },
          ],
        },
      },
    }),
  );
  answer('agy-plugins.json', '[{"name":"linear","enabled":true,"mcpServers":["linear"]}]');

  const record = join(home, '.claude', 'projects', '-work-shop', `${CONVERSATION}.jsonl`);
  const codexRecord = join(
    join(home, '.codex', 'sessions', '2026', '12', '28'),
    `rollout-2026-12-28T10-00-00-${CONVERSATION}.jsonl`,
  );
  return {
    home,
    shop,
    env: {
      LONGO_QA_AGENTS: home,
      CLAUDE_CONFIG_DIR: join(home, '.claude'),
      CODEX_HOME: join(home, '.codex'),
    },
    asked: () => {
      try {
        return readFileSync(join(home, 'asked.log'), 'utf8').trim().split('\n');
      } catch {
        return [];
      }
    },
    answer,
    give: (names, at) => {
      mkdirSync(dirname(record), { recursive: true });
      const attachment = { type: 'skill_listing', names, isInitial: true, content: '' };
      const line = {
        type: 'attachment',
        isSidechain: false,
        timestamp: new Date(at).toISOString(),
        attachment,
      };
      appendFileSync(record, `${JSON.stringify(line)}\n`);
    },
    tellCodex: (full, state, at) => {
      const timestamp = new Date(at).toISOString();
      const meta = { id: CONVERSATION, cwd: shop, originator: 'codex-tui', source: 'cli' };
      const lines = [
        ...(full ? [{ timestamp, type: 'session_meta', payload: meta }] : []),
        { timestamp, type: 'world_state', payload: { full, state } },
      ];
      mkdirSync(dirname(codexRecord), { recursive: true });
      appendFileSync(codexRecord, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    },
  };
}

const button = (page: Page) => page.locator('[data-toolkit-button]');
const panel = (page: Page) => page.locator('[data-toolkit]');
const row = (page: Page, name: string) => panel(page).locator(`[data-toolkit-row="${name}"]`);

/** Starts the stand-in for an agent in the shop, as a person would. */
async function start(page: Page, mac: Mac, agent: string): Promise<void> {
  const id = await selectedSessionId(page);
  await expect.poll(() => terminalText(page, id)).not.toBe('');
  await page.evaluate(([sessionId, line]) => window.api.sessions.write(sessionId, line), [
    id,
    `cd ${mac.shop} && clear && ${mac.home}/${agent}\r`,
  ] as const);
  await expect(button(page)).toBeVisible({ timeout: 15_000 });
}

const startClaude = (page: Page, mac: Mac): Promise<void> =>
  start(page, mac, `claude ${CONVERSATION}`);

/** Chooses something in the menu bar, where the shortcuts live. */
async function choose(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, item) => {
    Menu.getApplicationMenu()?.getMenuItemById(item)?.click();
  }, id);
}

/** Tells the app what it notices when you come back to its window. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

test.describe('the toolkit', () => {
  test('counts, lists, finds and explains what the agent in a session has', async () => {
    const mac = makeMac();
    const { app, page } = await launch({ env: mac.env });
    try {
      // A shell has no toolkit.
      await expect(button(page)).toBeHidden();
      await startClaude(page, mac);
      await expect(button(page)).toHaveText('23 skills');
      expect(mac.asked()).toEqual(['claude skills']);

      await button(page).click();
      await expect(panel(page).locator('[data-toolkit-field]')).toBeFocused();
      // Only now are the servers checked.
      await expect(button(page)).toHaveText('23 skills, 2 servers', { timeout: 20_000 });
      expect(mac.asked()).toEqual(['claude skills', 'claude servers']);
      await expect(row(page, 'chat')).toContainText('2 tools');
      await expect(row(page, 'Gmail')).toContainText('Sign in needed');
      // Set up by the repository, not approved by you: named, and never started.
      await expect(row(page, 'stock')).toContainText('You have not approved it');
      await expect(panel(page).locator('[data-toolkit-may-miss]')).toBeVisible();
      await shot(page, 'toolkit-opened');

      // A set opens, and a skill only you can start says so.
      await expect(row(page, 'figma-3')).toBeHidden();
      await row(page, 'figma').click();
      await expect(row(page, 'figma-3')).toBeVisible();
      await expect(row(page, 'batch')).toContainText('Only you');

      await page.keyboard.type('desig');
      await expect(panel(page).getByRole('option')).toHaveCount(2);
      await page.keyboard.press('Enter');
      const details = panel(page).locator('[data-toolkit-details]');
      await expect(details).toContainText('How the shop does its design.');
      await expect(details).toContainText('This folder');
      await shot(page, 'toolkit-found');

      await page.keyboard.press('Escape');
      await expect(panel(page)).toBeHidden();
      await expect(page.locator('[data-terminal-host] .xterm-helper-textarea')).toBeFocused();

      // Coming back to the window, opening and closing: nothing changed, so nothing is asked.
      await comeBack(page);
      await choose(app, 'toolkit');
      await expect(panel(page)).toBeVisible();
      await choose(app, 'toolkit');
      await expect(panel(page)).toBeHidden();
      expect(mac.asked()).toHaveLength(2);
    } finally {
      await app.close();
    }
  });

  test("shows a conversation's own record, and says when a new one would differ", async () => {
    const mac = makeMac();
    const { app, page } = await launch({ env: mac.env });
    try {
      await startClaude(page, mac);
      await expect(button(page)).toHaveText('23 skills');

      // The first message: the conversation gets what Claude said, and one it did not mention.
      mac.give([...told.map(([name]) => name), 'ship-local'], Date.now());
      await comeBack(page);
      await expect(button(page)).toHaveText('24 skills');
      await expect(page.locator('[data-toolkit-dot]')).toBeHidden();

      // A skill goes and another comes, while the conversation runs on.
      const changed = told.filter(([name]) => !name.startsWith('figma:'));
      mac.answer('claude-skills.jsonl', claudeAnswer([...changed, ['shop-returns', 'Project']]));
      mkdirSync(join(mac.shop, '.claude', 'skills', 'shop-returns'));
      writeFileSync(
        join(mac.shop, '.claude', 'skills', 'shop-returns', 'SKILL.md'),
        '---\nname: shop-returns\n---\n',
      );
      await comeBack(page);
      await expect(page.locator('[data-toolkit-dot]')).toBeVisible();
      await expect(button(page)).toHaveText('24 skills given');
      await button(page).click();
      const card = panel(page).locator('[data-toolkit-change]');
      await expect(card).toContainText('A new conversation here gets 8 skills, not 24');
      await expect(row(page, 'figma')).toContainText('17 skills');
      await expect(row(page, 'shop-returns')).toBeVisible();
      await expect(panel(page).locator('[data-toolkit-foot]')).toContainText('/clear', {
        timeout: 20_000,
      });
      await shot(page, 'toolkit-changed');

      // After /clear the conversation is told again, and all is well.
      mac.give([...changed.map(([name]) => name), 'shop-returns', 'ship-local'], Date.now());
      await comeBack(page);
      await expect(card).toBeHidden();
      await expect(panel(page).locator('[data-toolkit-foot]')).toHaveText(
        'What this conversation was given',
      );
    } finally {
      await app.close();
    }
  });

  test("shows a Codex conversation's own record, and says when a new one would differ", async () => {
    const mac = makeMac();
    const { app, page } = await launch({ env: mac.env });
    try {
      await start(page, mac, 'codex');
      // Before its first message there is no record: this is what Codex answers.
      await expect(button(page)).toHaveText('2 skills');

      // It was told its skills an hour ago, and two of them have gone since.
      const hourAgo = Date.now() - 60 * 60 * 1000;
      const first = {
        host_skills: {
          body: codexList('shop-design', 'shop-till', 'shop-stock'),
          includeInstructions: true,
        },
        tools: { mcp__chat: 'Talk to the shop' },
        top_level_tools: { tools: {} },
      };
      mac.tellCodex(true, first, hourAgo);
      // longo. finds out by itself which conversation it is.
      await expect(button(page)).toHaveText('3 skills given', { timeout: 20_000 });
      await button(page).click();
      const card = panel(page).locator('[data-toolkit-change]');
      await expect(card).toContainText('A new conversation here gets 2 skills, not 3');
      await expect(row(page, 'shop-till')).toBeVisible();
      await expect(panel(page).locator('[data-toolkit-foot]')).toContainText('/clear', {
        timeout: 20_000,
      });

      // With the next message Codex tells it what has changed.
      const next = { host_skills: { body: codexList('shop-design', 'notion:design-notes') } };
      mac.tellCodex(false, next, Date.now());
      await comeBack(page);
      await expect(card).toBeHidden();
      await expect(panel(page).locator('[data-toolkit-foot]')).toHaveText(
        'What this conversation was given',
      );
      await expect(row(page, 'shop-till')).toHaveCount(0);
      // It has the server, though that did not start when it was checked just now.
      await expect(row(page, 'chat')).toContainText('Ready');
    } finally {
      await app.close();
    }
  });

  test('works in a folder where Claude keeps no answer about trust, such as home', async () => {
    const mac = makeMac();
    writeFileSync(join(mac.home, '.claude.json'), '{}');
    const { app, page } = await launch({ env: mac.env });
    try {
      await startClaude(page, { ...mac, shop: mac.home });
      await expect(button(page)).toHaveText('23 skills');
      await choose(app, 'landscape');
      const view = page.locator('[data-landscape]');
      await expect(view.locator('[data-landscape-asked]')).toHaveText('Asked just now', {
        timeout: 25_000,
      });
      // Your own settings are yours everywhere, and not something this folder brings.
      await expect(view.locator('[data-landscape-place="you"]')).toContainText(
        'chat did not start',
      );
    } finally {
      await app.close();
    }
  });

  test('says when an agent could not be asked, and asks again when told to', async () => {
    const mac = makeMac();
    mac.answer('claude-skills.jsonl', '{"type":"result","result":"something new"}');
    const { app, page } = await launch({ env: mac.env });
    try {
      await startClaude(page, mac);
      await expect(button(page)).toHaveText('Toolkit');
      await button(page).click();
      await expect(panel(page).locator('[data-toolkit-empty]')).toHaveText('Could not ask Claude.');
      mac.answer('claude-skills.jsonl', claudeAnswer(told));
      await panel(page).getByRole('button', { name: 'Ask Claude again' }).click();
      await expect(button(page)).toContainText('23 skills');
    } finally {
      await app.close();
    }
  });
});

test.describe('the landscape', () => {
  for (const appearance of ['dark', 'light'] as const) {
    test(`shows every agent side by side, in ${appearance} mode`, async () => {
      const mac = makeMac();
      const { app, page } = await launch({ env: mac.env, appearance });
      try {
        await startClaude(page, mac);
        await choose(app, 'landscape');
        const view = page.locator('[data-landscape]');
        await expect(view.locator('[data-landscape-asked]')).toHaveText('Asked just now', {
          timeout: 25_000,
        });
        expect(mac.asked().toSorted()).toEqual([
          'agy servers',
          'agy skills',
          'claude servers',
          'claude skills',
          'codex servers',
          'codex skills',
        ]);
        const head = (agent: string) => view.locator(`[data-landscape-agent="${agent}"]`);
        await expect(head('claude')).toContainText('23 skills, 2 servers');
        // The one the account brought came after Codex's first answer.
        await expect(head('codex')).toContainText('2 skills');
        await expect(view.locator('[data-landscape-place="you"]')).toContainText(
          'chat did not start',
        );
        await expect(view.locator('[data-landscape-place="folder"]')).toContainText(
          'stock waits for your approval',
        );
        await expect(view.locator('[data-landscape-place="account"]')).toContainText(
          'Gmail needs signing in',
        );
        await shot(page, `landscape-${appearance}`);

        await view.locator('[data-landscape-field]').fill('design');
        await expect(view.locator('[data-landscape-found]')).toHaveCount(3);
        const shared = view.locator('[data-landscape-found="shop-design"]');
        await expect(shared.getByLabel('Yes')).toHaveCount(2);
        await shot(page, `landscape-find-${appearance}`);

        await page.keyboard.press('Escape');
        await expect(view).toBeHidden();
      } finally {
        await app.close();
      }
    });
  }
});

test('the toolkit, the landscape and the focus log never lie over one another', async () => {
  const mac = makeMac();
  const { app, page } = await launch({ env: mac.env });
  try {
    await startClaude(page, mac);
    await expect(button(page)).toHaveText('23 skills');
    const sessions = page.locator('[data-session-row]');
    const landscape = page.locator('[data-landscape]');
    const log = page.locator('[data-focus-log]');
    const terminal = page.locator('[data-terminal-host] .xterm-helper-textarea');

    // Each takes the place of the other.
    await choose(app, 'landscape');
    await expect(landscape).toBeVisible();
    await choose(app, 'focus-log');
    await expect(log).toBeVisible();
    await expect(landscape).toBeHidden();
    await choose(app, 'landscape');
    await expect(landscape).toBeVisible();
    await expect(log).toBeHidden();

    // Command W closes the landscape, not the session under it.
    await choose(app, 'close-session');
    await expect(landscape).toBeHidden();
    await expect(sessions).toHaveCount(1);
    await expect(terminal).toBeFocused();

    // From the log, the toolkit comes into view with its field ready to type in.
    await choose(app, 'focus-log');
    await choose(app, 'toolkit');
    await expect(log).toBeHidden();
    await expect(panel(page).locator('[data-toolkit-field]')).toBeFocused();

    // Saying what you focus on works over it, and leaves it open.
    await choose(app, 'focus');
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What you are focusing on').fill('Ship the toolkit');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-focus-strip]')).toContainText('Ship the toolkit');
    await expect(panel(page)).toBeVisible();

    // Going to a session leaves the landscape, and Esc does wherever the focus is.
    await choose(app, 'landscape');
    await sessions.first().click();
    await expect(landscape).toBeHidden();
    await choose(app, 'landscape');
    await landscape.getByRole('heading', { name: 'Skills and MCP servers' }).click();
    await page.keyboard.press('Escape');
    await expect(landscape).toBeHidden();
  } finally {
    await app.close();
  }
});
