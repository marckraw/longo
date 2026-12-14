# 1. A split is a pair of sessions, and a pair lives in one group

Date: 2026-12-14

Status: accepted

## Context

longo. shows two sessions at once in a split. The first version had one split for the
whole window: choosing a session in the sidebar replaced the pane you were in. In use
that was wrong. The unit of work is a project, usually an agent and a plain shell, and a
click on another project's session took the pair apart and left one project's agent
beside another project's shell.

So the split was given to the two sessions: a pair. Going to either session shows both.
That raised a second problem. The sidebar already has groups, and a pair could reach
across two of them. The two ways of saying "these belong together" then disagreed, and
the sidebar had to show one relationship in two places. An icon on each row and an
outline were tried. With two such pairs they could not be told apart.

## Decision

1. A split belongs to a pair of sessions, not to the window and not to a group. A
   session is in one pair at most. Each pair keeps its own direction, its own line and
   whether it is shown alone.
2. Going to a session never changes a pair. Only Open beside, Open below, Option Return
   in Jump, Jump opened from a pane's name, and Unpair do.
3. A pair lives in one section of the sidebar: one group, or no group.
   - Pairing a session from elsewhere moves it to where the session you are in is.
   - Moving one session of a pair moves the other with it.
   - A pair whose sessions still end up in different sections ends.
4. The sidebar lists a pair's two rows together, in pane order, inside one thin box.
   The box is the only sign of a pair. No row carries a mark for it.
5. A group can hold several pairs and sessions with no pair. Being in a group does not
   make sessions a split.

## Consequences

- Which session goes with which is read from the sidebar's layout alone, and nothing
  was added to a row.
- Two sessions from different groups cannot stay in their groups and be a pair. Pairing
  them changes the group of one, and it stays there after Unpair until it is moved back.
  This cost was accepted: to split with a session, it has to be in the same group.
- Pairing moves a row, so the Command 1 to 9 numbers below it shift.
- There are two panes at most. More would need a layout, not a pair.

## Considered and not chosen

- **One split for the window.** What was built first. A click breaks the layout.
- **A split for each group.** It needs rules for a group of one or of five, and it
  leaves out sessions with no group.
- **Pairs across groups, with a mark on each row.** Built and tried. The mark has to
  be decoded and does not say which pair it means.
- **A line joining the two rows, or a colour for each pair.** A line fails when the
  rows are far apart or a group is collapsed. Colour is already used for state.
- **Showing the partner's row in both groups.** One session would then be two rows.

The rules are in `src/shared/split.ts`; the designs are the "Split panes" page in puls.
