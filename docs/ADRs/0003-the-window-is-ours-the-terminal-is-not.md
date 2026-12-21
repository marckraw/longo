# 3. The window is ours, the terminal is not

Date: 2026-12-10

Status: accepted. This is the decision the project started from. It was agreed on the
date above and kept in the project's brief; it was written down here on 2026-12-21, when
the work moved to GitHub issues. It is numbered after the two it came before.

## Context

iTerm2 gets most of the way there for running several coding agents. The parts that
matter most are the ones it will not let you change: the sidebar of tabs (its font, its
size, what each row shows), how a tab is named, and how a session shows that an agent
needs you.

What was wanted is a terminal where the window around the terminal is ours to design.

## Decision

1. **No terminal emulator of our own.** One is embedded, and everything around it is
   built. The engine is xterm.js, the same as VS Code's terminal, so shells, Claude
   Code, vim and tmux run in it as they do there. node-pty connects the real shell to
   it, one shell process per session, owned by the main process.
2. **The app is Electron**, so the sidebar and everything else around the terminal is
   web UI in TypeScript.
3. **The app reads what programs already send**: title changes, notifications, what is
   on the screen. The sidebar reacts when an agent finishes or asks for permission
   without hooks being installed anywhere.
4. **macOS only.** No Windows or Linux support is planned. There is one set of
   keybindings and one node-pty build target, and what only macOS has can be used
   freely.
5. **The stack**, agreed the same day:
   - electron-vite to build, electron-builder to package.
   - React and TypeScript in strict mode. Zustand for the window's state.
   - Tailwind CSS. Components are shadcn/ui in its Base UI variant, with their source
     copied into the repository so each one is ours to change. Menus inside the window
     are drawn this way; the menu bar at the top of the screen stays native.
   - Light and dark from the first version. Every colour is a token with a light and a
     dark value in `tokens.json`, so no screen is designed twice. The app follows the
     macOS appearance.
   - SQLite through Drizzle, in the main process, for what is saved. What a running
     session is doing stays in memory.
   - Oxlint from the first commit, type-aware, every enabled rule an error. The
     TypeScript compiler runs beside it, because Oxlint does not report compiler
     errors. Prettier formats.
   - Vitest for the rules. Playwright drives the real app for everything else and
     saves screenshots, so an agent can look at what the app shows. That QA run is a
     required step, not an extra.

## Consequences

- Almost all of the work is the window: the sidebar, names, states, keys, restoring
  sessions. Each of these is an iTerm2 feature, not a terminal feature, so each is ours
  to write if it is wanted.
- It is slower than a native terminal when output is very heavy, and Electron uses more
  memory.
- Text rendering and selection feel slightly different from a native app.
- node-pty is a native module and has to match Electron's version.
- Getting from a prototype to something that can be trusted all day takes much longer
  than the first version did.
- tmux control mode (`tmux -CC`, remote windows as native tabs) is out of scope. Plain
  tmux inside a session works.

## Considered and not chosen

- **Staying with iTerm2.** The sidebar, the names and the signals are exactly what it
  does not open up.
- **A native terminal built on Ghostty's engine with a sidebar for agents**, such as
  cmux. It was the fallback if the embedded terminal felt wrong.

## How it was tested before committing

A bare Electron window with one xterm.js pane was used with Claude Code for real work,
to check the five things most likely to annoy: Shift+Enter makes a new line in Claude
Code; pasting an image into Claude Code works; long scrollback stays smooth while an
agent prints a lot; copy and paste behave as in a native terminal; resizing the window
reflows correctly. The project went ahead after it, and the rest became building the
window.
