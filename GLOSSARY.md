# Glossary

The words this project uses, each with one meaning. When a word is used differently in a design, an issue or the code, either that usage is wrong or this file is: fix one of them.

Status: first draft, 9 December 2026. Every definition here is a proposal taken from the first design draft. Nothing is agreed until we have gone through it together.

## What runs

**Session**
One running terminal: a single shell process together with its screen and its scrollback. It starts when you open it and ends when its shell exits. A session is the unit the sidebar lists, one row each.

A session is not a conversation with an agent. An agent can start, finish and start again inside the same session, and the session carries on. See *Conversation*.

**Shell**
The command-line program a session runs first, such as zsh. Every session has exactly one.

**Agent**
A coding agent program running inside a session, such as Claude Code or Codex. A session has an agent only while one is in the foreground.

**Agent session**
A session whose foreground program is an agent. It becomes a shell session again when the agent exits.

**Shell session**
A session with no agent in the foreground. It may be idle at the prompt or running an ordinary command such as `npm start`.

**Conversation**
The agent's own record of one piece of work: the thing Claude Code calls a "session" and resumes with `--continue`. We call it a conversation so that "session" keeps a single meaning. One session can hold several conversations over its life, one after another.

**Topic**
The short title an agent gives its current conversation, such as "Graph view". An agent session's row is named after its topic.

**Project**
A folder on disk that sessions are grouped under, named by the folder (`ef-brain`). A session belongs to the project whose folder it was started in.

**Host**
A machine other than this Mac that a session is connected to over SSH, such as `anton-prod-vps`. A session on a host is grouped under the host instead of a project.

## What you see

**Window**
The app's one macOS window. It holds the sidebar and the panes.

**Sidebar**
The column on the left that lists every session, grouped by project or host.

**Group**
A set of rows under one heading in the sidebar: all the sessions of one project, or of one host. The heading shows the project's name and its git branch.

**Row**
One session's entry in the sidebar. It shows a marker for the session's state, a name, a detail line and a shortcut.

**Name**
The first line of a row. For an agent session it is the topic. For a shell session it is the command that is running, or the shell's name when it is idle.

**Detail line**
The second line of a row: what the session is doing right now, in a few words ("Editing src/App.tsx, 2 min").

**Marker**
The small shape at the start of a row that shows the session's state. Each state has its own shape as well as its own colour.

**Pane**
The area of the window that shows one session's screen. The first draft shows a single pane.

**Pane bar**
The strip above a pane that says which session and branch it shows.

**Screen**
What a session has printed and is printing: the terminal content inside a pane.

## States

A session is in exactly one state at a time.

| State | Means | Marker |
| --- | --- | --- |
| Idle | A shell session sitting at its prompt, or running an ordinary command | Chevron |
| Working | The agent is thinking, writing or running tools | Arc |
| Needs you | The agent has stopped and is waiting for an answer or a permission | Dot |
| Done | The agent finished its turn and is not waiting for anything | Tick |
| Failed | The agent stopped because of an error | Cross |

Needs you is the only state that gives its row a background, and its detail line says what the agent is asking.

## Under the hood

**Terminal engine**
The part that turns a program's output into what you see on the screen. We embed xterm.js for this and do not write our own.

**Shell process**
The operating-system process behind a session's shell, connected to the app through node-pty.

**Signal**
A message a program sends to the terminal that is not text to display, such as a title change or a notification. The app reads signals to work out a session's name and state.

## Words we avoid

| Avoid | Because | Say instead |
| --- | --- | --- |
| Tab | It is iTerm's word, and we have no tab bar | Session, or row when you mean its entry in the sidebar |
| Session, for an agent's record of work | It collides with our own session | Conversation |
| Terminal, on its own | It could mean the app, a pane or the engine | The word for the one you mean |

## Not decided yet

- **Splits.** The first draft has split buttons in the pane bar, but a session is defined as one row. If two sessions are shown side by side, is that still two rows, or does a row become a layout of several sessions?
- **When Done clears.** Does a session stay Done until you look at it, until you type in it, or for a fixed time?
- **What a project is.** The folder the session was started in, or the root of the git repo that folder is in? They differ in a monorepo.
- **A session that changes folder.** If you `cd` to another project, does the session move to that group?
- **The app's name.** "Terminal app" is a working title.
