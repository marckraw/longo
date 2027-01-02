# longo.

What each release brings. A release's notes are its section here, `## <version>`, which the Release workflow publishes as the release's body ("Releasing" in the README).

## 0.14.0

- **Your focus stays in sight in the menu bar.** It was only in the sidebar, so it was gone as soon as another app was in front, which is just when you drift. While a focus runs the menu bar now says what it is and how long is left, with a ring that empties; once the time is up it counts how far over you are. Clicking it brings longo. forward and, when the time is up, asks what is next. With no focus nothing is there.
- **The toolkit of a Codex session shows what its conversation was given.** It showed what Codex answers when asked, which is what a new conversation would get. A conversation that is running can have been given something else. As with Claude Code, longo. now reads Codex's own record of the conversation: the list is the skills and servers it really has, and when a new conversation here would get other skills, it says which are gone and which are new. Where longo. cannot tell which conversation a Codex holds, as with two in one folder, it shows what Codex answers, as before.
- **The landscape no longer says it has asked before it has.** When one agent answered while longo. was still finding out whether to ask the others, it said "Asked just now" for a moment, with the others not asked yet.

## 0.13.0

- **An agent comes back with the options it was started with.** After a restart longo. resumed the conversation of Claude Code or Codex, but started the agent plain: a model, a permission mode or a sandbox you had chosen was gone. It now starts it with those options again, the ones that skip permission prompts included if that is how you started it. The whole command is typed in the terminal, so you can see it.
- **longo. quits even when a shell will not end.** Now and then the app could stay open for good after you quit it, waiting for a shell that did not go away, or because something could not be saved at the last moment. It now saves what it can, gives the shells two seconds as before, and quits.
- **Ending the shells of a split no longer brings up an error.** When both shells of a split ended at almost the same moment, as they do when you quit, longo. could show "A JavaScript error occurred in the main process", and stay open until you clicked OK. The pane that was left was being told its new size just as its shell went away. That is now expected, and while longo. quits no error can hold it up.

## 0.12.0

- **Jump finds a session by what its terminal says.** You often remember what a session printed and not which one it was. Now Command K also looks through the text of every terminal, as far back as it goes, from three letters on. Sessions found by name come first, as before; under them, In the terminal, are those that only say it, each with the newest line that does. Enter goes to the session and to that line, with what you typed selected in it. When no name matches, starting a session by that name is still offered, last in the list.
- **longo. says so when a setting could not be saved.** A change to a setting, the sidebar's width or the terminal's font size works at once. If it could not be written to disk, only the log knew, and it was gone the next time you opened longo. Now a note at the bottom of the sidebar says so, as it does for groups, and Try again saves it.

## 0.11.0

- **Closing a session that is running something asks first.** longo. asked only when an agent was in the middle of something. A dev server or a long build in a plain shell was stopped the moment you pressed Command W. Now longo. names the program and its folder and asks. A shell at its prompt still closes at once, and so does one whose program you have just stopped.
- **The terminal's colours are designed.** On light, the bright colours were paler than the normal ones, so what a program meant to stand out was the hardest to read, and white on a coloured background could hardly be read at all. Now each bright colour is stronger than its normal one, in light and in dark, and every colour reads clearly on the terminal's background. Red, green, yellow and blue are the colours the sidebar uses for failed, done, needs you and working. Text a program puts on a coloured background of its own, such as a white FAIL on red, is made lighter or darker until it can be read, so now and then a program's colours look a little different from what it asked for.
- **The terminal's text can be bigger or smaller.** It was always 13 points. Command + now makes it a point bigger and Command − a point smaller, from 9 to 24, and Command 0 puts it back to 13; Settings has the same in a new first section, Terminal. The terminals on screen follow at once and the programs in them are told their new columns and rows, as when the window changes size; the others follow when you go back to them. A terminal you have scrolled back keeps the line you were reading at the top. The sidebar, the bars and the dialogs keep their size, and the size you choose is kept through a restart. With one more section Settings is taller than a small window, so its title and Done now stay where they are and only the sections between them scroll.

## 0.10.0

- **longo. has an icon of its own.** The Dock, the app switcher and its notifications showed the icon every Electron app starts with. It is now a terminal's prompt with the dot of the name where the cursor would be, on a dark plate.
- **longo. tells you when an agent finishes.** Until now it spoke up only when an agent asked you something or failed, so after handing an agent a long task and going to another app you had to come back and look. Now, when an agent finishes its turn while longo. is not in front, macOS shows a notification with the session's name, its group and "Done". Clicking it takes you to that session. A turn that leaves a command or an agent of its own running is not called finished until that has ended too. Coming back to longo. takes the "Done" notifications away, because the sidebar says it now. It has its own switch in Settings, "Tell me when an agent finishes", and it does not add to the number on the Dock icon, which still counts only the sessions that need you.

## 0.9.3

- **Sessions that print without end no longer pile up in the window.** One session flooding its terminal was always fine. With three at once the shells printed faster than the window could take in: within seconds a gigabyte was waiting there, the terminals threw most of it away, and Control C took two seconds to be heard. A shell is now held back once it is a million characters ahead of its terminal, the way a pipe holds back a program that writes faster than the other end reads. Nothing is lost, the window's memory stays where it was, and Control C answers at once.
- **Saving what your sessions show no longer makes the window stutter.** Every half minute longo. writes down what each session shows that is new, so that little is lost if the app dies. It wrote them all down in one go, and with five sessions that each had a long history above the screen, the window stood still for about 175 ms every time: long enough to feel while you type. It now writes down one session at a time, each when the window has a moment, and the longest pause is about 40 ms.

## 0.9.2

- **A terminal stays fast however many sessions you have been in.** A window can draw 16 terminals the fast way, with WebGL. Once you had been in more sessions than that, the ones you opened first were drawn with a much slower fallback for as long as they lived, without saying so. In a busy one, such as an agent redrawing its screen many times a second, that took about five times the processor time. Terminals that are off screen now give their place up and take one again when you go back to them, so every terminal you look at is drawn the fast way.
- **Watching your sessions takes about a tenth of the processor time it did.** Every second and a half longo. finds out what each session is running and which folder it is in. To do that it asked macOS about every process on the Mac, twice, and looked up every session's folder: about 8% of one processor core for as long as the app was open, more than all else it does while nothing is printed. It now asks only about the sessions' own terminals, and looks a folder up only when it can have changed: when something happened at a prompt, or another program came to the front. A folder that is renamed from somewhere else now shows within half a minute, where it took a second or two.

## 0.9.1

- **Return starts the focus after you make a category.** In the focus dialog, typing a new category's name and pressing Return left the keyboard on the dialog itself, where a second Return did nothing: you had to click Start, or click back into the name. The keys now go back to the end of the name, so Return starts the focus and typing adds to the name. Esc in the category's field does the same.

## 0.9.0

- **A split can hold more than two sessions.** Command D and Shift Command D now work in every pane, so a pane of a split can be split again: an agent in the left half and four commands in a column on the right, or an agent on top and a row of commands under it. A new pane goes right after the one you are in and gets an even part of the room.
- **Everything a pair did, the whole split does.** Going to any of its sessions shows all of them, laid out as you left them. They live in one group, their rows are listed together in one box in the sidebar, moving one moves them all, and for "untouched" they count as one. The pairs you have are kept.
- **Every pane bar has Split right and Split down**, and in a split also Show alone. The button that turned a split of two the other way is gone: Open beside or Open below, in the other row's menu, does that now, and in a bigger split it moves that session's pane next to yours.
- **Option Command and an arrow goes to the pane that lies that way**, in all four directions. Between the sides of a split you land in the pane you were last in there.
- **Every line between panes can be dragged.** It moves only the two panes it lies between, and a double-click makes all on its line even. A stacked pane can now go down to 5 rows, where it stopped at 10.
- **A pane is added only where all still fit.** Where the panes on screen would have to fold to make room, longo. says there is no room and changes nothing. In a window that has become too small, a split still folds to one pane at a time, and the switch in the pane bar now goes round all of them.
- **Option Return in Jump opens a new pane.** It put the chosen session in the other pane, in place of the one there. Now it opens beside the pane you are in, and with Shift under it. To put a session in a pane in place of another, click that pane's name, as before.
- **Unpair is now "Take out of the split".** It takes that one session out and leaves the others together. Closing a session does the same.

## 0.8.1

- **One pane of a split can take two thirds of the window, or more.** The line between two panes stopped when either was down to 80 columns, which on most windows is close to the middle. It now goes on until the smaller pane has 50 columns, so an agent can have the room and the shell beside it a narrow strip. When a split shows two panes and when it folds to one is unchanged.
- **A pane at its limit has the columns the rule says.** The room the terminal keeps free for its scrollbar was not counted, so a pane at "80 columns" had 78. It is counted now. A split side by side therefore needs 28 points more of the window before it shows two panes.

## 0.8.0

- **longo. shows which sessions you stopped using.** A session you have not typed in, and where nothing has worked, for two days is untouched: its row goes grey and says for how long, such as "Untouched for 3 days". A session that is working, waiting for you or running a command is never untouched, however long it has been.
- **Tidy up in one go.** While there are untouched sessions, one line at the foot of the sidebar says how many. It opens a list of them, the longest first, all ticked: Close ends the ticked ones. One you untick stays, and is not offered again until the same time has passed.
- **You choose how long.** Settings has a new choice, "Call a session untouched after": 1 day, 2 days, 1 week or Never. longo. never closes a session by itself.
- **The time is kept through a restart.** Counting starts with this version: after the update every session counts as touched at the moment you restarted.
- **Only your typing counts as typing.** What the terminal answers a program by itself, such as which terminal it is or what its colours are, was taken for typing. It no longer is, so an agent asking its terminal something does not end "Needs you" or pass for you being there.

## 0.7.2

- **A long focus name no longer breaks the focus dialog.** A long name under Recent pushed the field, the list and the Start button past the dialog's edge. The name is now cut short with "…", and no dialog can be made wider by what is in it.

## 0.7.1

- **A Codex session that is still working says so.** Codex prints nothing while it waits on a long tool, and its row went to Done after a few quiet seconds, in the middle of the turn. longo. now reads the line Codex keeps at the foot of a turn ("esc to interrupt") and goes on saying Working, with the time, until that line is gone. The same holds for any agent that does not report its state in the window title.

## 0.7.0

- **See which agent runs where.** The marker at the start of a row is now the agent's own mark: Claude Code, Codex, Gemini or Antigravity, and a robot for any other agent. Its colour says how the agent is going, as before: working, needs you, done or failed.
- **A command you ran has its own marker.** A session running a dev server or caffeinate shows a triangle while it runs, and a shell waiting at its prompt keeps the chevron. If you named the session, its second line says the command.
- **The same mark is in the pane bar and in Command K**, so two agents in a split say which is which.
- **More agents are recognised.** Antigravity sessions were shown as a plain command, and an agent started through node or python, as Gemini and aider are, was named after node or python. Both are fixed. A session running `pnpm dev` is now called pnpm, not node.

## 0.6.0

- **Two sessions on screen at once.** Command D starts a session to the right of the one you are in, and Shift Command D under it, in the same folder and group. An agent and the command you run yourself, or two agents, now fit in one window.
- **A split is a pair, and every project can have one.** The two sessions stay together: go to either of them and both panes come back, laid out as you left them. Switching from one project's agent to another's switches the whole screen, not one pane.
- **Any session you already have can be paired.** A row's menu has Open beside and Open below, and Unpair ends a pair. The sidebar lists a pair's two rows together in one thin box, so you can see which goes with which.
- **A pair lives in one group.** Pairing a session from another group brings it to yours, and moving one session of a pair moves the other with it.
- **Only you change who is in a pair.** Going to a session never takes a pair apart. Option Return in Command K puts a session in the other pane, and clicking a pane's name opens Jump to put another session in that pane.
- **Move, turn, resize, show alone.** Option Command and an arrow moves between the panes. A button turns side by side into stacked and back. Drag the line between the panes, and double-click it to make them even. Shift Command Return shows only the pane you are in, and both again.
- **It folds when there is no room.** A pane is never under 80 columns wide or 10 rows tall. In a window too small for two, the split shows one pane at a time, with a switch in the pane bar.
- **Pairs come back after a restart**, each with the line where you left it.

## 0.5.1

0.5.0 was tagged but never published: one of its new tests expected the shell to be zsh, and GitHub's Mac starts bash. What it would have brought is here.

- **Codex comes back after a restart.** A session that was running Codex starts it again with the conversation it had, as Claude Code already did. When longo. cannot tell which conversation it was, Codex shows its own list.
- **What else was running is offered again.** A session that was running anything else, such as a dev server, gets its command typed at the new prompt, and the line above says so. Press Enter to run it. longo. never runs it for you.
- **Codex is called Codex.** Where Codex is installed in a folder with a space in its name, its session was named after part of that folder and was not treated as an agent. It is now.

## 0.4.0

- **See what your agent has.** The pane bar says how many skills and MCP servers the agent in a session has. Command I opens the list beside the terminal, by where each thing comes from: the folder, your own settings, a plugin, your account or the agent itself. Type to find one, press Enter to read what it is for.
- **Every agent side by side.** Shift Command I shows what Claude, Codex and Antigravity each have in a folder, and which servers want you to sign in or did not start.
- **Know when a conversation is out of date.** Claude keeps the skills a conversation was given when it began. When a new one would get something else, a dot says so and the list says what is gone and what is new.
- **It asks the agents, not their files.** No model is called, and nothing is asked again until something has changed. A server a repository sets up is never started before you approve it.

## 0.3.0

- **Say what you are focusing on.** A row at the top of the sidebar always shows the one thing you said you are on, its category and how long is left. Shift Command F sets it: a name, 15, 25, 45 or 90 minutes, and a category. Words that start with `#` and a letter are tags.
- **Link it to sessions, or to none.** A focus can name the sessions it happens in, and they carry a bar in its colour in the sidebar. A focus on something outside the terminal is logged all the same.
- **longo. asks when you have not said.** After 15 minutes with no focus it asks, once you have stopped typing. Not now puts it off for 15 minutes, and Settings has a switch to stop it.
- **When the time is up, it keeps counting.** macOS shows a notification, and the focus runs on until you say what happened. Back more than five minutes late, you choose whether the extra time was part of it.
- **The focus log.** Shift Command L shows what you did, by day and by week, split by category, with filters for a category and a tag. Copy day puts a day on the clipboard as plain text, ready for a daily.
- **Categories.** Add, rename, recolour and delete them. Deleting one keeps its focuses and can be undone.

## 0.2.4

0.2.3 was tagged but never published: one of its new tests typed before a menu had closed, and failed on GitHub's Mac. What it would have brought is here.

- **Links open in your browser.** A web address in a terminal is a link, and so are words a program has linked to one. Click it and it opens in your default browser. Before, a click dimmed the window and opened nothing.
- **See where a link goes.** Pointing at a link shows its address at the foot of the pane, because a program can show one text and link to another.
- **Right-click in the terminal.** On a link: Open link, Open with, which lists the browsers on this Mac, and Copy link. Anywhere else: Copy and Paste.

## 0.2.2

- **Not done while something is still running.** When Claude Code ends its turn with a command it started still going, such as a test run or a build, or with an agent of its own still at work, the row no longer says Done. It says "Running in the background", with a still ring of dashes in the working colour, until that ends. Closing such a session asks first.

## 0.2.1

- **Opens without the warning.** Apple now checks every release before it goes out, so a longo. you download opens the first time. macOS no longer refuses it, and there is no trip to System Settings to allow it.
- **Release notes.** Each release now says what it brings, on its GitHub release.

## 0.2.0

- **The app is now longo.** Its file is `longo.app`. The name is how the store manager says "logo" in "Reklama w telewizji", the sketch accent. is named after.
- **Your sessions come along.** The first time longo. starts it takes over what Terminal app kept: sessions, groups and settings.
- **Install this one by hand.** An installed Terminal app cannot update itself into longo., because the app's identifier changed. Download the `.dmg` once; updates arrive by themselves again after that.

## 0.1.8

- **The Dock says who wants you.** The Dock icon carries the number of sessions that want you: an agent asking something, or a turn that failed.
- **A notification when an agent needs you.** When a session starts to want you while the app is not in front, macOS shows its name, its group and what its row says. Clicking it brings the window forward on that session. Settings has a switch for it, on by default.
- **New sessions start where you are.** A new session opens in the folder of the session you are in.
- **The window opens where you left it**, and as large, unless that place is no longer on any screen.
- **"Resumed", not "Done".** An agent the app started again after a restart says "Resumed" and where, until its next turn.
- **Closing asks first** when the session's agent is working or waiting for your answer.

## 0.1.7

- **Drag the sidebar's edge** to make it wider or narrower, between 220 and 480 points. Double-clicking the edge puts it back to 304, and with the edge focused the left and right arrows move it 16 points at a time. The width is kept through a restart.

## 0.1.6

0.1.5 was tagged but never published: its QA run failed on GitHub's Mac. What it would have brought is here.

- **Jump to a session.** Command K, or the row at the foot of the sidebar, lists every session: those that need you first, then the rest by how recently you were in them.
- **Type to narrow it** by name, group, current folder or running program. The start of each word is enough: "fps" finds "Fix preset sync".
- **Enter goes there**, and opens the session's group if it was collapsed. When nothing matches, Enter starts a session with what you typed as its name.

## 0.1.4

- **Sessions come back after a restart.** The same rows in the same order, their groups, the names you gave them, and the same one selected. Each gets a new shell in the folder the old one was in, below what its screen showed before.
- **Agents resume by themselves.** A session that was running Claude Code starts it again and resumes its conversation.
- **Settings** (Command comma), with one switch: Resume agents, on by default.
- **After a crash too.** Sessions are saved as they change, and what the terminals show is saved every 30 seconds and on quit.

## 0.1.3

- **Name a session** from its right-click menu, or by double-clicking its row. The name stays whatever the session goes on to do; an empty name goes back to naming it automatically.
- **Failed turns say Failed**: when a turn's last line is an API error, and when an agent dies with its spinner still up.
- **Check for Updates offers to restart** when an update is ready.

## 0.1.2

- **An agent waiting at a prompt no longer says Working.** Working or not now comes from the agent's own status in the terminal title, and Needs you from a prompt on screen or a notification.
- **Check for Updates** in the app menu.

## 0.1.1

- **Updates without signing in.** The app reads its updates from this repository's public releases.

## 0.1.0

The first release.

- **Sessions in a sidebar**, each one a shell with a real terminal beside it.
- **Groups**: create and edit them, move sessions by menu or by dragging, collapse them, delete with undo.
- **Each row says what its session is doing**: working, needs you, or done.
- **Light and dark**, following the macOS setting.
- **Updates itself.** A new version downloads in the background and offers a restart. It never restarts on its own, because that would end every session.
