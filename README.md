# longo.

A terminal for running coding agents, with a sidebar we fully control. macOS only.

It is an Electron app around xterm.js. The terminal itself is not ours; the window
around it is: the sidebar of sessions, how a session is named, and how it shows that
an agent is working or waiting for you.

The words used here (session, group, conversation, state) are defined in
[GLOSSARY.md](GLOSSARY.md). The designs are in puls. Tasks, bugs and ideas are
[GitHub issues](https://github.com/marckraw/longo/issues), and how a change gets in is
in [AGENTS.md](AGENTS.md).

The name is written "longo.", with its dot, like accent. and puls. It is how the store
manager says "logo" in the sketch "Reklama w telewizji" from _Za chwilę dalszy ciąg
programu_, the same sketch accent. is named after. Until version 0.2.0 the app was called
"Terminal app"; its data is taken over the first time longo starts.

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
| `pnpm tokens`      | Regenerate the Tailwind and terminal colours after changing `tokens.json`           |
| `pnpm icon`        | Make `build/icon.icns` again after changing `build/icon.svg` (needs `librsvg`)      |
| `pnpm db:generate` | Write a new database migration after changing `src/main/db/schema.ts`               |
| `pnpm format`      | Format everything with Prettier                                                     |

## How it fits together

```
src/shared     Types, validation schemas and the pure rules: group names,
               session state, row labels, focus. Used by both sides, tested alone.
src/main       The main process: runs the shells (node-pty), keeps the groups, the
               open sessions and the focus log (in memory, saved to SQLite
               through Drizzle), answers the window.
src/preload    The bridge. It is the whole of what the window can ask for, and it
               checks every answer against its schema.
src/renderer   The window: React, Tailwind, shadcn components, and one xterm.js
               terminal per session.
e2e            Playwright tests that start the real app.
```

- **Sessions** live in the main process. Each has one shell. Quitting ends the shells,
  not the sessions: they come back when the app next starts. See "Restoring sessions".
- **Groups** and the open sessions are saved in `longo.db` in the app's data folder.
  When the groups or the settings cannot be saved, they work until you quit, and a note
  at the bottom of the sidebar says so, with Try again. What it says is in
  `src/shared/unsaved.ts`.
- **A new session** starts in the folder of the session you are in. The first one after
  the app starts, with none to follow, starts in the home folder.
- **Closing a session** asks first only when that would cut something off: its agent
  working, waiting for your answer, or with something still running after its turn, or a
  command of your own, such as a dev server.
- **The window** opens where you left it and as large, unless that place is no longer on
  any screen.
- **Links.** A web address in a terminal is a link, and so are words a program has linked
  to one. Pointing at a link shows where it goes at the foot of the pane; a click opens it
  in your default browser. Only web and mail addresses are ever opened. Right-clicking a
  link offers Open link, Open with (the browsers on this Mac) and Copy link; anywhere
  else in the terminal it offers Copy and Paste.
- **A split** is two or more sessions shown together. Command D starts a session to the
  right of the one you are in, Shift Command D under it, in the same folder and group;
  a row's menu has Open beside and Open below for a session you already have. Do it
  again in any pane and the split has one more. It is laid out in two steps: its sides
  lie beside each other or one below the other, and each side is one pane or several
  laid out the other way. So an agent can have the left half and four commands a
  column on the right, or the agent the top and a row of commands under it. A new pane
  goes right after the one you are in and gets an even part of the room.
- **A split belongs to its sessions**, not to the window: going to any of them, in the
  sidebar, in Jump or with Command 1 to 9, shows all of them, and every split keeps
  its own layout. So each project can have its agent and its shells, and switching
  project switches every pane. Going somewhere never changes a split; only Open
  beside, Open below, Jump's Option Enter and Take out of the split do. A split lives
  in one group, or in none: a session from elsewhere is brought to the group you are
  in, and moving one session of a split moves the others. The sidebar lists their rows
  together in one thin box, which is the only sign of a split. The rules are in
  `src/shared/split.ts`, and why they are what they are is in `docs/ADRs`. Splits are
  kept through a restart.
- **Moving and resizing in a split.** Option Command and an arrow goes to the pane
  that lies that way; between sides you land in the pane you were last in there. Shift
  Command Enter shows only the pane you are in, or all of them again. Drag a line to
  give one of the two panes it lies between more, until the other is down to 50
  columns or 5 rows; double-click it to make all on its line even.
- **A split never squeezes its panes away.** Panes are shown together where each can
  have 80 columns, and 5 rows where they are stacked. A pane is not added where the
  ones on screen would no longer all fit: longo. says there is no room. In a window
  that has become too small for them the split folds to one pane at a time, with a
  switch in the pane bar that goes round them.
- **The sidebar's width** is yours: drag its right edge, between 220 and 480 points.
  Double-click the edge to put it back to 304. The width is kept with the settings,
  and the terminal is told its new size once, when you let go.
- **The terminal's font size** is one for every terminal: 13 points until you change it,
  from 9 to 24. Command + makes it a point bigger (Command = does too, without Shift),
  Command − a point smaller, and Command 0 puts it back to 13. They are in the View menu
  and work with a dialog open. Settings has the same in its first section, Terminal. The
  terminals on screen follow at once, behind a dialog too, and their programs are told
  their new columns and rows, as when the window changes size. One off screen follows when
  you next show it. Scrolled back, you stay at the line you were reading. Only the
  terminal changes: the sidebar, the bars and the dialogs keep their size. The size is
  kept with the settings, and the rules are in `src/shared/font-size.ts`.
- **Colours** come from `tokens.json`, the same file the designs read. `pnpm tokens`
  turns it into `src/renderer/src/styles/tokens.css`. Light and dark follow macOS.
- **The terminal's colours** are tokens too: its background is `surface/terminal`, its
  text and cursor `ink`, and its 16 colours and selection the `terminal` group.
  xterm.js cannot read CSS variables, so `pnpm tokens` also writes them out as plain
  values in `src/renderer/src/terminal/terminal-colours.ts`. Red, green, yellow and blue
  are the colours of failed, done, needs you and working; each bright colour stands out
  more than its normal one; and every colour but black on dark has a contrast of at
  least 4.5 on the background. `terminal-theme.test.ts` checks all three.
- **Contrast in the terminal.** Text a program puts on a background of its own is held
  to a contrast of 4.5 too: xterm.js makes it lighter or darker until it gets there, so
  a white FAIL on red can be read in both modes, though two muted shades of one colour
  can end up the same. Only the text changes, never the background. Dim text asks for
  half that, before it is dimmed. Box-drawing and Powerline characters are mostly left
  as they are.
- **Session state** (working, needs you, done) is worked out in `src/shared/session-state.ts`
  from what a terminal can see: which program is in the foreground, whether it is
  printing, and whether it sent a notification.
- **An agent that says nothing in the window title**, as Codex does, is working while it
  prints and done once it goes quiet, unless the foot of its screen still shows a turn
  under way: the line that offers "esc to interrupt" (`src/shared/session-screen.ts`).
  Codex prints nothing while it waits on a long tool, and that line is the only sign.
- **The marker** at the start of a row says what runs in the session and how it is
  going. An agent has its own mark, in the colour of its state; a command you ran has a
  triangle; a shell at its prompt has a chevron. Which program is an agent is one list,
  in `src/shared/agents.ts`. A program is known by the name it was started as, and one
  that only runs a script, as node runs gemini, by the script's name
  (`commandName` in `src/shared/running-command.ts`).

## QA

`pnpm qa` starts the built app with a throwaway data folder, a window kept off screen
and a plain shell setup of its own, so it neither depends on nor disturbs yours. It then
creates sessions and groups the way a person would. Because a real agent
cannot be made to "need you" on command, a run pins sessions into fixed states to
photograph them. The screenshots are meant to be laid over the designs.

`LONGO_QA_SCALE=1 pnpm qa` draws the window as a screen that is not Retina does. A
character is then 7 points wide where a Retina screen has 7.5, so more columns fit a
pane. The machine that builds a release has such a screen, and the QA tests run there
only when a version is tagged, so run them this way before tagging. Screenshots taken
this way are not the ones to commit.

## How a session's state is worked out

The row of a session running an agent says working, needs you, in the background or
done. The app works that out from what the agent sends to the terminal, in
`src/shared/session-state.ts`:

- **Working or not** comes from the terminal title. Claude Code puts a spinner there
  while it works and `✳` while it waits. Its output is not a sign of work: it redraws
  while it waits.
- **Needs you** is a prompt on screen (the last lines end in key hints offering
  "esc to cancel"), or a notification from the agent (a bell, OSC 9 or OSC 777).
- **Failed** is a turn whose last line in the transcript is an "API Error", or an
  agent that ended with its spinner still up: one that exits properly clears its
  title first.
- **In the background** is a turn that is over while something the agent started is
  still running: a command, or an agent of its own. The terminal cannot see that, so it
  is read from the record Claude Code keeps of each running copy
  (`~/.claude/sessions/<pid>.json`), every second and a half. Its `status` is `shell`
  while a command runs on after the turn, and stays `busy` while an agent does. A turn
  that has just ended goes on saying working until the record is read again, so a row
  never says done and then takes it back; `busy` that lasts three seconds past the end
  of the turn is believed.
- **Done** is waiting with no question open, no error, and nothing left running.

An agent that puts nothing in the title is judged by its output: printing means
working, 2.5 seconds of silence means done.

The screen is read in `src/shared/session-screen.ts`. The tests replay recordings of
what Claude Code really sent (`session-state.recordings.ts`) and read screens it
really drew (`session-screen.screens.ts`), and the QA run drives a stand-in agent
(`e2e/fixtures/fake-agent.sh`) through a real shell in the real app. Both are tied to
how Claude Code behaves today, so a change there shows up as a failing test.

## When you are in another app

The Dock icon carries the number of sessions that want you: an agent asking something,
or a turn that failed. When one starts to want you while the app is not in front, macOS
shows a notification with the session's name, its group, and what its row says. Clicking
it brings the window forward on that session. The notification is taken back when the
session no longer wants you.

An agent that finishes its turn while the app is not in front is told the same way, with
"Done" for what its row says. Finished means done with nothing left running: a turn that
leaves a command or an agent of its own behind is in the background, and is told when
that has ended too. An agent that has not worked since it started has finished nothing.
A "Done" notification is taken back when the session goes back to work, and all of them
when the window comes to the front, where the sidebar says it. Finishing does not add to
the number on the Dock.

Each of the two has a switch in Settings; the number on the Dock stays either way.

The window works out which sessions are waiting and which have finished
(`src/shared/attention.ts`) and the main process decides what to show
(`src/main/attention.ts`). A QA run shows nothing on the Mac it runs on: the app keeps
what it would have shown, and the run reads that.

## Jump to a session

Command K, or the row at the foot of the sidebar, opens a list of every session:
those that need you first, then the rest by how recently you were in them. Typing
narrows it by name, group, current folder or running program, and the start of each
word is enough ("fps" finds Fix preset sync). Enter goes to the chosen session, and
opens its group if that was collapsed. When nothing matches, Enter starts a session
with what you typed as its name.

From three letters on, Jump also looks through what every terminal says, all the lines
it still holds, or for a full-screen program its screen. Sessions found only that way
come last, under In the terminal, each with the newest line that says it. There the text
has to be as you typed it, capitals aside. Enter goes to that line and selects the text
in it. Starting a session by that name is then the last row, as long as no name matches.

Jump is also how a split gets another session. Enter goes to the chosen session, and
its split comes with it. Option Enter opens it in a new pane beside the one you are in,
and Shift Option Enter under it; with one pane that makes the split. A session that is
already in your split moves there. Clicking a pane's name in its bar opens Jump for
that pane, and then Enter puts the chosen session in that pane, in place of the one
that was there.

What matches, in what order, and which letters are marked is decided in
`src/shared/jump.ts`, and how a terminal's text is searched in
`src/shared/terminal-text.ts`. How recently you were in a session is kept only while the app
runs.

## Focus

longo. is where several things run at once, so it also keeps hold of the one thing you
meant to be on. A focus is one thing you have said you are working on, for 15, 25, 45 or
90 minutes. One runs at a time. It is about you, not about a terminal, and it is never
called a session.

- **The row at the top of the sidebar** always shows it: what, its category, when it ends
  and how long is left. With none running it asks, and counts the time without one.
- **Shift Command F** opens the dialog: a name, a length, a category, and the sessions
  the focus is linked to. A word that starts with `#` and a letter in the name is a
  tag, so the number of an issue, `#123`, stays in the name. Linking is
  optional, so a focus on something outside the terminal is logged all the same. Linked
  sessions carry a bar in the category's colour at the sidebar's edge.
- **The app asks by itself** after 15 minutes with no focus. It asks only when you are
  at it: its window is in front, you have moved the pointer or pressed a key in the last
  minute, the keys have been still for five seconds, and nothing else is open. Not now,
  or Esc, puts it off for 15 minutes. Settings has one switch for this, on by default.
- **When the time runs out** macOS shows a notification and the focus keeps counting,
  over its time, until you say what happened. Under five minutes over, the extra time is
  counted and the app asks what is next. Five or more, it first asks whether you were
  still on it. Neither is asked while you are in another app: the focus counts on until
  you are back. Counting over stops when the app quits or the Mac sleeps. Starting
  another focus ends the running one where it is, but not more than five minutes past
  its end.
- **The menu bar** says the focus and its time while one runs, so it stays in sight when
  another app is in front. A name over 24 letters is cut. Clicking it brings longo.
  forward and, once the time is up, asks what is next. With no focus nothing is there.
- **The focus log**, Shift Command L, lies over the terminal: the week and its days, one
  day's focuses split by category, filters for one category and one tag, and Copy day,
  which puts the day on the clipboard as plain text for a daily.
- **Categories** have a name and one of six colours, and a focus has one or none.
  Deleting one keeps its focuses and can be undone. **Tags** are free: any number on a
  focus, and a tag exists for as long as some focus has it.

The rules are pure and tested alone: `src/shared/focus.ts` for the clock, the row's
words and when to ask, `src/shared/focus-log.ts` for the days, weeks and sums. The main
process keeps every focus (`src/main/focus-store.ts`, saved through
`src/main/db/focus-repo.ts`) and tells macOS when the time is up
(`src/main/focus-notices.ts`). The menu bar item is `src/main/focus-menu-bar.ts`. The window decides when to open a dialog
(`src/renderer/src/lib/focus-actions.ts`).

A QA run cannot wait three quarters of an hour, so it makes the focus clock later
(`qaTools.ageFocus`), and reads the notifications the app would have shown and what the
menu bar would have said.

## Untouched sessions

A sidebar fills up with sessions that are no longer used. longo. keeps when each session
was last touched and shows the ones that have gone quiet, so they can be closed in one
go. It only shows: it never closes a session by itself, never opens the list by itself
and sends no notification.

- **Touched** means you typed in it, or its agent or its command worked. Looking at a
  session does not touch it. What the terminal answers a program by itself (which
  terminal it is, where the cursor is, its colours) is not typing either.
- **Untouched** is a session at rest that has not been touched for the time chosen in
  Settings: 1 day, 2 days (the usual), 1 week, or Never, which turns all of this off. A
  session that is working, waiting for your answer or running a command is in use,
  however long that has been.
- **Its row** loses the colour of its agent's mark, and its detail line says "Untouched
  for 3 days". The row stays where it is.
- **One line at the foot of the sidebar** says how many there are, only while there is
  at least one. It opens the list: every untouched session, the longest first, all
  ticked. Close ends the ticked ones. One you untick stays and counts as touched then,
  so it is listed again only after the same time has passed.
- **The sessions of a split count as one**: touching any of them touches all, and they
  are listed, kept and closed together.
- **The time is kept through a restart.** The window tells the main process every half
  minute which sessions were touched, and it is saved with the session. An agent that
  redraws its conversation as it comes back after a restart has not worked.

The rules are in `src/shared/untouched.ts`, and what counts as the terminal's own
answer in `src/shared/terminal-replies.ts`. A QA run cannot wait two days, so it makes
it longer since every session was touched (`qaTools.ageSessions`).

## Toolkits

A toolkit is the skills and MCP servers an agent has in a session. The pane bar says how
many. Command I opens the list beside the terminal, and Shift Command I opens the
landscape: what Claude, Codex and Antigravity each have in a folder, by where it comes
from. Both can be searched. longo only looks: to take something away it gives you the
command to copy.

**It asks the agent, and never works it out from files.** Files alone gave wrong answers.
None of the questions calls a model.

| Agent       | Skills                                                          | Servers                                 |
| ----------- | --------------------------------------------------------------- | --------------------------------------- |
| Claude      | `claude -p /context`, with servers and hooks switched off       | the same, after 6 s to let them connect |
| Codex       | `codex app-server`: `skills/list`, again after `skills/changed` | `mcpServerStatus/list`                  |
| Antigravity | `agy -p /skills`                                                | `agy plugin list` and its settings      |

**When it asks.** Looking costs about 10 ms: it compares a fingerprint of the agent's
version, settings, skills and plugins with the one the last answer had. Only if that
differs, or the answer is a day old, is the agent asked, in the background, one question
at a time. It looks when an agent starts, when a turn starts or ends, when you go to
another session and when you come back to the window. Servers are checked only while a
list is open, at most every ten minutes, because that connects to them. The refresh button
asks whatever the fingerprint says. Some changes need it, such as a connector you switched
off on claude.ai.

**What a conversation was really given** is read from Claude Code's and Codex's own
records of it, and that is shown over the answer. Antigravity's are not read yet.

- Claude Code's record also teaches longo what the answer leaves out: a conversation in a
  terminal gets a few more skills than `/context` lists from a program. Until longo has
  seen one begin, it says so, and does not call a skill gone that the answer may only have
  left out.
- Codex writes down what it has told the model in lines called `world_state`: once whole,
  then only what changed, and whole again after compacting. Nothing else in its record is
  read, because a message can quote a list. It names a conversation's servers but not how
  many tools each has. Which conversation a Codex holds is worked out as for
  [restoring sessions](#restoring-sessions), a few seconds after your first message. Where
  that cannot be told, or the record reads differently from how longo knows it, the list is
  what Codex answers. With a very long list Codex may leave skills out without saying so,
  and then longo calls none of them new.

**What it will not do.** It does not ask Claude in a folder you have not trusted. It does
not start a server a repository sets up and you have not approved; asked plainly, Claude
Code would. An answer that reads differently from how longo knows it is refused whole:
the old one stays, and the list says the agent could not be asked. Antigravity starts the
servers of its plugins whenever it is asked anything, and longo cannot prevent that.

The answers are kept in `toolkits.json` in the app's data folder. Deleting it costs
nothing but asking again. The rules are in `src/shared/toolkit.ts`, when to ask is in
`src/main/toolkit/toolkits.ts`, and each agent has a file beside it that reads its
answers. All of it is tied to how the agents work in December 2026. A QA run asks
stand-ins (`e2e/fixtures/agents`), never your own agents.

## Restoring sessions

When the app starts it brings back the sessions that were open when it last ran:
the same rows in the same order, in their groups, under the names you gave them,
with the same one on screen. Each gets a new shell in the folder the old one was
in, under what its screen showed before. A faint line marks where the old screen
ends.

What a session had in the foreground when the app quit comes back with it, in one of
two ways.

- **An agent the app knows how to resume is run again.** A session that was running
  Claude Code or Codex starts it again with its conversation: the app types
  `claude --resume <conversation>` or `codex resume <conversation>` into the new shell
  once the shell is ready, with the options the agent was started with. Such a session starts with a clean screen, because the agent
  draws its conversation again. Resume agents can be switched off in Settings (Command
  comma); the command is then typed and left, as for any other program.
- **Any other program is offered, never run.** Its command is typed at the new prompt
  and left there, and the line under the old screen says so: "It was running pnpm dev.
  Press Enter to run it again." A server, a deploy or a script can do something you did
  not mean to do twice, so running it is yours to decide. An offer you leave alone is
  made again after the next restart; Enter, Control C or Control U answers it.

The command is the one macOS has on record for the program, written the short way:
`pnpm dev`, not `node` and the path pnpm lives at. It is not always letter for letter
what you typed: quotes are lost, and so is the rest of a pipeline. That is one more
reason it is shown and not run.

- A session is saved when it starts and whenever its group, name or folder changes,
  and forgotten when it ends. So sessions come back after a crash too.
- What the terminals show is saved when the app quits, and every 30 seconds for
  those that have printed something new: the screen and the last 5,000 lines above it.
  It is kept as plain text in `longo.db`, so whatever was on screen is on disk.
- A full-screen program's own screen is not saved, only the shell's lines around it.
  Claude Code is such a program: it draws on the terminal's alternate screen. So with
  Resume agents off, a session that held it comes back showing its prompt and the
  `claude` command line, not what the agent drew.
- A session you have not typed into since it was restored keeps the screen it had.
- If a session's folder has gone, it starts in the home folder. If its group has
  gone, it has no group.
- Which conversation Claude Code holds is read from the file it keeps for each
  running copy of itself (`~/.claude/sessions/<process id>.json`), every time the app
  looks at what its sessions are running. This is tied to how Claude Code works today:
  where that file is missing, the session comes back with `claude` at its prompt.
- Codex keeps no such record by process. It keeps one file for each conversation
  (`~/.codex/sessions/<year>/<month>/<day>/rollout-…-<conversation>.jsonl`), which says
  the folder it was started in and is written to as the conversation goes on. So with
  one Codex in a folder, its conversation is the one in that folder written to most
  recently since that Codex started. With two in the same folder there is no telling
  them apart: each has only the conversation its own command line names, and otherwise
  comes back with `codex resume`, which makes Codex show its list for the folder.
- An agent's options are read from its command line: the model, the effort, the
  permission mode or sandbox, a profile and the like, and the ones that skip permission
  prompts, if that is how you started it. The full list is in
  `src/shared/agent-options.ts`. The line is read from the left and only as far as it is
  understood, because macOS has it without quotes and a prompt that mentions an option
  looks like that option. So options after a prompt, or after one that is not on the
  list, are not kept. What you changed while the agent ran is not on its command line:
  it comes back the way it was started.
- Only what is in the foreground when the app quits comes back: not what a shell runs
  in the background.

The rules are in `src/shared/session-restore.ts`, `src/shared/agent-options.ts` and
`src/shared/running-command.ts`, the
saving in `src/main/db/sessions-repo.ts`, putting a screen back in
`src/renderer/src/terminal/terminal-registry.ts`, and reading an agent's conversation in
`src/main/sessions/claude-conversations.ts` and `src/main/sessions/codex-conversations.ts`.
The QA run restarts the real app to check all of it, with stand-ins for Claude Code and
Codex (`e2e/fixtures/fake-claude.sh`, `e2e/fixtures/fake-codex.sh`).

## Releasing

A release is a version tag on a commit `main` has, with its notes in `CHANGELOG.md`.

1. **Write the notes.** Add a `## <version>` section at the top of `CHANGELOG.md` saying
   what the release brings, one line per entry, and commit it. That section becomes the
   release's body on GitHub.
2. **Bump the version, through a pull request.** `main` takes no pushes of its own.

   ```sh
   git switch -c release-<version>
   pnpm version patch --no-git-tag-version   # or minor, or major: bumps package.json
   git commit -am "<version>" && git push -u origin HEAD
   ```

   `pnpm version` stops when `CHANGELOG.md` has no notes for the new version, so a
   forgotten section costs nothing. Merge the pull request when its check is green.

3. **Run the QA as the build machine will**, on `main`: its screen is not Retina and its
   shell is bash.

   ```sh
   SHELL=/bin/bash LONGO_QA_SCALE=1 pnpm qa
   ```

4. **Tag `main` and push the tag.**

   ```sh
   git switch main && git pull
   git tag -a v<version> -m "<version>" && git push origin v<version>
   ```

5. **Watch the run**: Actions → Release, about a quarter of an hour.

The Release workflow, in order:

1. checks the tag is on `main`, that it names `package.json`'s version, that the changelog
   has its notes, and that every secret below is set, naming each one missing. A mistake
   costs a minute, not a build;
2. checks the release can be published: a published release is never written over, and a
   version only goes forward;
3. checks the code, and drives the real app through the QA tests on a Mac;
4. creates a draft release with the notes, then builds the app, signs it with the
   Developer ID certificate, has Apple notarise it, and uploads it;
5. checks the app as a Mac would: its signature, Gatekeeper's verdict, the stapled ticket,
   its identifier and version. Then it starts the packaged app itself and has it open its
   window, run a shell and bring its sessions back after a restart;
6. publishes the draft as the latest release. Installed apps see it from then on.

It needs these repository secrets:

| Secret                        | What it is                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------- |
| `MAC_CERTIFICATE_P12`         | The Developer ID Application certificate, exported as `.p12` and base64-encoded |
| `MAC_CERTIFICATE_PASSWORD`    | The password that `.p12` was exported with                                      |
| `APPLE_ID`                    | The Apple ID that owns the certificate                                          |
| `APPLE_APP_SPECIFIC_PASSWORD` | An app-specific password for it, made at account.apple.com                      |

The team id is written in the workflow itself. It is not a secret: it is in the
certificate's name, and so in every copy of the app.

### When a release fails

- **Before it published**: fix what the run names, then run it again from Actions →
  Release → Re-run jobs. A run that got as far as the draft fills the same draft again.
- **"… is published already"** or **"… is not newer than the newest published release"**:
  a release that is wrong is fixed by the next version, never by moving a tag or its files.
- **"Not on main"**: the tag points at a commit `main` does not have. Push `main` and run
  it again, or delete the tag (`git push origin :refs/tags/v…`) and tag a commit on `main`.
- **Notarisation**: the build prints the notary's submission id.
  `xcrun notarytool log <id> --apple-id … --team-id BBDY3ZEHGH` says what Apple refused.

`pnpm release:check` checks the notes for the version `package.json` names. `pnpm dist`
builds the same signed `.dmg` on this Mac, without notarising or publishing.

## Updates

The installed app asks GitHub for a newer release when it starts and every four
hours. It downloads one in the background and then says it is ready; restarting is
always your choice, because a restart stops whatever your sessions are running. The
sessions themselves come back. An update you ignore is installed the next time you quit.

## Not done yet

Each of these is a [GitHub issue](https://github.com/marckraw/longo/issues).

- The records of Antigravity conversations. Its toolkit is what the agent answers, not
  what a running conversation was given. (#18)
- A third step in a split's layout: a pane of a column split sideways again. (#19)
- Resuming any agent but Claude Code and Codex. (#21)
- An exact record of what was typed, for the command a restored session is offered. It
  would need the app to hook into the shell. (#22)
- Tags cannot be renamed or merged, and a session cannot have one. (#27)

## Licence

[MIT](LICENSE).
