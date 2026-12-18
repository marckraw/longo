# 2. A split holds more than two sessions, laid out in two steps

Date: 2026-12-18

Status: accepted. It replaces one consequence of [ADR 1](0001-a-split-is-a-pair-in-one-group.md):
"There are two panes at most." Everything else in ADR 1 stands, with "pair" read as
"split".

## Context

A split was a pair: two sessions and one line. In use that was one pane short, often
three. Beside an agent there is not one command to run but several: an API, a web
server, the tests, a shell to type in. iTerm2 shows them as one main pane and a column
of small ones, and that is the layout that was asked for.

ADR 1 had already said what it would take: "More would need a layout, not a pair."

## Decision

1. A split is two or more sessions. It is laid out in two steps. Its **sides** lie
   beside each other or one below the other, and each side is one pane or several laid
   out the other way. There is no third step.
2. Split right and Split down work in every pane. Along the way the sides lie, the new
   pane is a new side after yours. Across it, it joins your side, after your pane. It
   gets an even part, and the others keep their proportions to each other.
3. What ADR 1 decided for a pair holds for the whole split: it belongs to its sessions,
   going somewhere never changes it, it lives in one group, and the sidebar lists its
   rows together in one box.
4. A session that leaves, by Take out of the split or by ending, leaves the others
   together. A split of one session is no split. When one side is left, its panes become
   the sides.
5. Panes are shown together where each can have 80 columns, and 5 rows where they are
   stacked. A pane is not added where the split on screen would then have to fold. The
   first split of a session is always made, and one that is folded already can always
   get another pane: in neither case does a pane on screen disappear.
6. Option Command and an arrow goes to the pane that lies that way. Where a split's
   panes all lie in one line, either pair of arrows moves along it, as it did for a pair.

## Consequences

- An agent and its commands are one unit: one click shows all of them, and one box in
  the sidebar holds their rows.
- Height is what runs out first. A row of the terminal is 27 points and every pane has
  its bar, so four stacked panes on a window 1,130 points tall have 7 rows each. A
  thinner bar for stacked panes would give each about one more; it was left as it is.
- The button that turned a pair is gone. Open beside and Open below on a session of
  your own split move its pane, which for two is the same thing.
- Option Return in Jump no longer replaces the session in the other pane: there is no
  one "other pane" any more. It opens a new pane. Replacing is done from a pane's name.
- A layout such as two columns where one pane of a column is split sideways again
  cannot be made. Nothing asked for it, and each further step makes the arrows, the
  folding and the sidebar's order harder to predict.
- Splits are saved in a new shape. A pair saved by 0.8.1 or before is read as a split
  of two; an older version of longo. reading the new shape takes it for no splits.

## Considered and not chosen

- **Any pane split any way, without limit**, as iTerm2 and tmux do. It is a tree. It
  needs rules for what a deep nest does in a small window, and it was not needed for
  the layouts that were asked for.
- **Two sides at most.** It cannot say "three panes stacked", which is what Split down
  twice should give.
- **Letting a new pane fold the split.** Pressing Split down once too often would make
  every other pane disappear, with nothing saying why.

The rules are in `src/shared/split.ts`; the designs are the "More than two panes" page
in puls.
