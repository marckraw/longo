# Terminal app

A terminal for running coding agents, with a sidebar we fully control. macOS only.

It is an Electron app around xterm.js. The terminal itself is not ours; the window
around it is: the sidebar of sessions, how a session is named, and how it shows that
an agent is working or waiting for you.

The words used here (session, group, conversation, state) are defined in
[GLOSSARY.md](GLOSSARY.md). The designs are in puls, linked from the Linear project.

## Run it

```sh
pnpm install
pnpm dev        # the app, reloading as you edit
```

Other commands:

| Command            | What it does                                                                        |
| ------------------ | ----------------------------------------------------------------------------------- |
| `pnpm check`       | Type-check, lint, check formatting and run the unit tests                           |
| `pnpm qa`          | Build the app and drive it with Playwright, saving screenshots to `e2e/screenshots` |
| `pnpm test`        | Unit tests only                                                                     |
| `pnpm tokens`      | Regenerate the Tailwind colours after changing `tokens.json`                        |
| `pnpm db:generate` | Write a new database migration after changing `src/main/db/schema.ts`               |
| `pnpm format`      | Format everything with Prettier                                                     |

## How it fits together

```
src/shared     Types, validation schemas and the pure rules: group names,
               session state, row labels. Used by both sides, tested alone.
src/main       The main process: runs the shells (node-pty), keeps the groups
               (in memory, saved to SQLite through Drizzle), answers the window.
src/preload    The bridge. It is the whole of what the window can ask for, and it
               checks every answer against its schema.
src/renderer   The window: React, Tailwind, shadcn components, and one xterm.js
               terminal per session.
e2e            Playwright tests that start the real app.
```

- **Sessions** live in the main process. Each is one shell. They end when the app quits.
- **Groups** are saved in `terminal-app.db` in the app's data folder. Which session is
  in which group is kept in memory, because sessions do not outlive the app yet.
- **Colours** come from `tokens.json`, the same file the designs read. `pnpm tokens`
  turns it into `src/renderer/src/styles/tokens.css`. Light and dark follow macOS.
- **Session state** (working, needs you, done) is worked out in `src/shared/session-state.ts`
  from what a terminal can see: which program is in the foreground, whether it is
  printing, and whether it sent a notification.

## QA

`pnpm qa` starts the built app with a throwaway data folder and a window kept off
screen, then creates sessions and groups the way a person would. Because a real agent
cannot be made to "need you" on command, a run pins sessions into fixed states to
photograph them. The screenshots are meant to be laid over the designs.

## How a session's state is worked out

The row of a session running an agent says working, needs you or done. The app
works that out from what the agent sends to the terminal, in `src/shared/session-state.ts`:

- **Working or not** comes from the terminal title. Claude Code puts a spinner there
  while it works and `✳` while it waits. Its output is not a sign of work: it redraws
  while it waits.
- **Needs you** is a prompt on screen (the last lines end in key hints offering
  "esc to cancel"), or a notification from the agent (a bell, OSC 9 or OSC 777).
- **Failed** is a turn whose last line in the transcript is an "API Error", or an
  agent that ended with its spinner still up: one that exits properly clears its
  title first.
- **Done** is waiting with no question open and no error.

An agent that puts nothing in the title is judged by its output: printing means
working, 2.5 seconds of silence means done.

The screen is read in `src/shared/session-screen.ts`. The tests replay recordings of
what Claude Code really sent (`session-state.recordings.ts`) and read screens it
really drew (`session-screen.screens.ts`), and the QA run drives a stand-in agent
(`e2e/fixtures/fake-agent.sh`) through a real shell in the real app. Both are tied to
how Claude Code behaves today, so a change there shows up as a failing test.

## Releasing

Pushing a version tag releases the app:

```sh
pnpm version patch          # or minor, or major: bumps package.json and tags the commit
git push --follow-tags
```

The Release workflow then checks the code, drives the real app through the QA tests
on a Mac, builds it, signs it with the Developer ID certificate, has Apple notarise
it, and publishes a GitHub release with the `.dmg` and the files the updater reads.

It needs these repository secrets:

| Secret                        | What it is                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------- |
| `MAC_CERTIFICATE_P12`         | The Developer ID Application certificate, exported as `.p12` and base64-encoded |
| `MAC_CERTIFICATE_PASSWORD`    | The password that `.p12` was exported with                                      |
| `APPLE_ID`                    | The Apple ID that owns the certificate                                          |
| `APPLE_APP_SPECIFIC_PASSWORD` | An app-specific password for it, made at account.apple.com                      |
| `APPLE_TEAM_ID`               | The team id shown in the certificate's name                                     |

Without the last three the release is signed but not notarised: it runs on a Mac
that already trusts it, and other Macs refuse it.

`pnpm dist` builds the same signed `.dmg` on this Mac, without publishing.

## Updates

The installed app asks GitHub for a newer release when it starts and every four
hours. It downloads one in the background and then says it is ready; restarting is
always your choice, because a restart ends every session. An update you ignore is
installed the next time you quit.

## Not done yet

- Split panes, and "Jump to a session". Both are in the designs or the glossary's open list.
- The Failed state is drawn but nothing detects it yet.
- Needs you relies on the agent sending a terminal notification or bell.
- The terminal's 16 colours are a first pass, not designed.
- Sessions are not restored after a restart.
- An app icon. The build uses Electron's default one.
