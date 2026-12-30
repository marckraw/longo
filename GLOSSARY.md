# Glossary

The words this project uses, each with one meaning. When a word is used differently in a design, an issue or the code, either that usage is wrong or this file is: fix one of them.

Status: second draft, 9 December 2026. Session and group are agreed. Everything else is still a proposal from the first design draft.

## What runs

**Session**
One terminal: a shell together with its screen and its scrollback. It starts when you open it and ends when its shell exits. A session is the unit the sidebar lists, one row each.

Quitting the app does not end a session. Its shell stops, and so does whatever was running in it, but the session comes back when the app next starts. See _Restore_.

A session is not tied to a folder. You can `cd` anywhere in it and do whatever you would do in any terminal.

A session is not a conversation with an agent. An agent can start, finish and start again inside the same session, and the session carries on. See _Conversation_.

**Current folder**
The folder a session's shell is in right now. It changes whenever you `cd`. It is a fact about the session at this moment, not something the session belongs to.

**Shell**
The command-line program a session runs first, such as zsh. Every session has exactly one at a time.

**Restore**
Bringing back, when the app starts, the sessions that were open when it last ran. A restored session has its place in the sidebar, its group, its given name, its current folder and what its screen showed. It has a new shell. What was running in the old one is not started again, except an agent: see _Resume_. What a full-screen program drew, Claude Code included, is not part of what its screen showed: only the shell's own lines are kept.

**Agent**
A coding agent program running inside a session, such as Claude Code or Codex. A session has an agent only while one is in the foreground.

**Agent session**
A session whose foreground program is an agent. It becomes a shell session again when the agent exits.

**Shell session**
A session with no agent in the foreground. It may be idle at the prompt or running an ordinary command such as `npm start`.

**Conversation**
The agent's own record of one piece of work: the thing Claude Code calls a "session" and resumes with `--continue`. We call it a conversation so that "session" keeps a single meaning. One session can hold several conversations over its life, one after another.

**Resume**
Starting a restored session's agent again with the conversation it had. It happens by itself after a restart, for a session whose agent was running when the app quit, unless Resume agents is switched off in Settings. Claude Code and Codex are resumed. A session whose agent resumes starts with a clean screen, because the agent draws its conversation again.

**Offer**
A command typed at a restored session's prompt and left for you: what the session was running when the app quit. The app runs nothing but an agent it resumes; everything else is offered. Enter runs an offer, and clearing the line turns it down.

**Topic**
The short title an agent gives its current conversation, such as "Graph view". An agent session's row is named after its topic.

**Toolkit**
The skills and MCP servers an agent has in a session. An agent session has one; a shell session does not. It depends on the agent, the folder it was started in and the account you are signed in with, so two sessions can have different ones.

**Skill**
Instructions an agent can load for one kind of work. Most are told to the agent at the start of a conversation. One marked _Only you_ is not: the agent does not know of it, but you can start it by name.

**Server**
An MCP server: a program or a service that gives an agent tools. It can be ready, waiting for you to sign in, or not started.

**Given**
What a conversation was told it has, when it began or was last cleared or compacted. It stays, whatever changes on disk afterwards. A toolkit is out of date when a new conversation would be given something else.

## How sessions are organised

**Group**
A named set of sessions that you make yourself. You create a group, give it a name and put sessions in it. That is all a group is for now.

A group is not tied to a folder, a repository, a host or anything else. A group will be able to carry more fields and connections later, and nothing should assume them yet.

**Ungrouped session**
A session that is in no group. A session is in one group or in none.

**Touched**
A session is touched when you type in it, and when its agent or its command works. Looking at it does not touch it.

**Untouched**
A session at rest that has not been touched for the time chosen in Settings, two days unless you change it. Its row says for how long, and a line at the foot of the sidebar offers to tidy up. A session that is working, waiting for you or running a command is in use, and never untouched.

**Tidy up**
The list of untouched sessions, the longest first. It closes the ones that are ticked. One left unticked stays and counts as touched then.

## What you are working on

**Focus**
One thing you have said you are working on, for a length of time you chose. One focus runs at a time. It has a name, and can have a category, tags and linked sessions.

A focus is about you, not about a terminal. It is not a session and is never called one. It can have no linked sessions at all: reading a pull request in the browser is a focus too.

**Over its time**
A focus whose time has run out but which you have not ended. It keeps counting, upwards, until you say what happened: you were still on it, or you had moved on. Counting stops when the app quits or the Mac sleeps.

**Category**
One of a short list of names, each with a colour, that a focus can be filed under: work, a product, personal. A focus has one category or none. The category is how a day is split and coloured in the focus log.

**Tag**
A word on a focus, typed in its name with a `#` and starting with a letter. A focus can have any number of tags, and a tag can be on any number of focuses. A tag exists for as long as some focus has it.

**Linked session**
A session a focus has been linked to, because the work happens there. A link is a note, not a rule: nothing stops you working in a session that is not linked. The log keeps the linked session's name after the session has closed.

**Focus log**
Every focus that has ended, by day. It is what you read to say what you did.

## What you see

**Window**
The app's one macOS window. It holds the sidebar and the panes.

**Sidebar**
The column on the left that lists every session, group by group. Its right edge can be dragged to make it wider or narrower.

**Group heading**
The line in the sidebar that shows a group's name, above that group's rows.

**Row**
One session's entry in the sidebar. It shows a marker for the session's state, a name, a detail line and a shortcut.

**Name**
The first line of a row. A session is named automatically until you give it a name.

**Automatic name**
The name a session has when you have not given it one. For an agent session it is the topic. For a shell session it is the command that is running, or the shell's name when it is idle. It changes as the session does.

**Given name**
A name you typed for a session. It stays, whatever the session goes on to do, until you remove it; the session is then named automatically again. A given name lasts as long as its session, through restarts of the app too.

**Detail line**
The second line of a row: what the session is doing right now, in a few words ("Editing src/App.tsx, 2 min").

**Marker**
The small shape at the start of a row. Its shape says what runs in the session: an agent's own mark (Claude Code, Codex, Gemini, Antigravity, or a robot for an agent with none), a triangle for a command you ran, a chevron for a shell at its prompt. For an agent its colour says how it is going, and it breathes while the agent works. The same marker sits before the session's name in the pane bar and in Jump.

**Pane**
The area of the window that shows one session's screen. There is one pane, or several with a split. The pane you are in takes what you type; the others are dimmed, unless their session needs you.

**Split**
Two or more sessions that are shown together, each in its own pane. The split belongs to its sessions, not to the window: going to any of them shows all, and each split keeps its own layout. A session is in one split at most. A split lives in one group, or in none: a session from elsewhere is brought over, and moving one moves the others. In the sidebar their rows are listed together in one thin box, which is the only sign of a split. Going somewhere never changes a split. Take out of the split removes one session; the others stay together, and a split of one is no split. Until 0.8.1 a split held two sessions and was called a pair.

**Side**
One of the parts a split is laid out in first. The sides lie beside each other, or one below the other. Each side is one pane, or several laid out the other way: a column of panes where the sides lie beside each other, a row where they lie below.

**Folded**
What a split is when the window has no room for all its panes: one pane at a time, with a switch in the pane bar that goes round them. Show alone does the same on purpose. Panes are shown together where each can have 80 columns, and 5 rows where they are stacked. Once they are shown, a line between two can leave one as few as 50 columns, or 5 rows. A pane is not added where the ones on screen would then have to fold.

**Pane bar**
The strip above a pane that says which session it shows and that session's current folder. Its right end holds the split's buttons, and clicking the session's name opens Jump for that pane.

**Landscape**
The toolkits of every agent in one folder, side by side, by where each thing comes from. Shift Command I opens it in place of the pane.

**Place**
Where a skill or a server comes from, nearest first: the folder, your own settings for that folder, your settings for every folder, a plugin, the account you are signed in with, or the agent itself.

**Link**
A web address in a session's screen, or words a program has linked to one. Pointing at it shows the address at the foot of the pane, and a click opens it in the default browser. Only web and mail addresses open.

**Jump**
The list that Command K opens, for going to a session by typing a few letters of its name, group, current folder or program, or of something its terminal says. With nothing typed it lists the sessions that need you first, then the rest by how recently you were in them.

**Settings**
The dialog that holds the app's settings, opened with Command comma. A setting is a row: its name, a sentence saying what it does, and a switch. A change takes effect at once and is kept.

**Screen**
What a session has printed and is printing: the terminal content inside a pane.

## States

A session is in exactly one state at a time.

| State             | Means                                                                  | Marker         |
| ----------------- | ---------------------------------------------------------------------- | -------------- |
| Idle              | A shell session sitting at its prompt, or running an ordinary command  | Chevron        |
| Working           | The agent is thinking, writing or running tools                        | Arc            |
| Needs you         | The agent has stopped and is waiting for an answer or a permission     | Dot            |
| In the background | The agent finished its turn, but something it started is still running | Ring of dashes |
| Done              | The agent finished its turn, wants nothing, and left nothing running   | Tick           |
| Failed            | The agent's turn ended in an error, or the agent died mid-turn         | Cross          |

Needs you is the only state that gives its row a background, and its detail line says what the agent is asking.

An agent the app started again after a restart says "Resumed" and where, until its next turn.

In the background shares the working colour, because something is still going on, but its ring stands still and its detail line says "Running in the background" and for how long. It does not need you: it sends no notification and is not counted on the Dock. A question or an error comes before it. What was left running is a command, or an agent the agent started. Only Claude Code says so; other agents go straight to Done.

Failed says what went wrong in its detail line. It ends when the agent starts its next turn. If the agent itself is gone, its row is a shell session's again but keeps the cross until you type in it.

## Under the hood

**Terminal engine**
The part that turns a program's output into what you see on the screen. We embed xterm.js for this and do not write our own.

**Shell process**
The operating-system process behind a session's shell, connected to the app through node-pty. It ends with the app; a restored session gets a new one.

**Signal**
A message a program sends to the terminal that is not text to display, such as a title change or a notification. The app reads signals to work out a session's name and state.

## Words we avoid

| Avoid                                  | Because                                         | Say instead                                            |
| -------------------------------------- | ----------------------------------------------- | ------------------------------------------------------ |
| Tab                                    | It is iTerm's word, and we have no tab bar      | Session, or row when you mean its entry in the sidebar |
| Session, for an agent's record of work | It collides with our own session                | Conversation                                           |
| Terminal, on its own                   | It could mean the app, a pane or the engine     | The word for the one you mean                          |
| Project, for a group                   | A group is not tied to a repository or a folder | Group                                                  |
| Session, for a stretch of focused work | It collides with our own session                | Focus                                                  |

## Not decided yet

- **When Done clears.** Does a session stay Done until you look at it, until you type in it, or for a fixed time?
- **Where ungrouped sessions sit.** The design draft lists them first, under no heading.
- **Order.** Are groups, and the sessions inside one, kept in the order you made them, or can you rearrange them by hand?
