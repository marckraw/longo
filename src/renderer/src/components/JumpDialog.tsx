import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { rowMark } from '@shared/agents.ts';
import { jumpList } from '@shared/jump.ts';
import type { JumpRow, JumpSession, Marked } from '@shared/jump.ts';
import { sessionDetail, sessionName, shortFolder } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import { otherSessions, shownSplit } from '@shared/split.ts';
import { terminalQuery } from '@shared/terminal-text.ts';
import type { SessionId } from '@shared/types.ts';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { jumpTo, startNamedSession } from '@/lib/actions.ts';
import type { JumpHow } from '@/lib/actions.ts';
import { cn } from '@/lib/utils';
import { orderedSessions, useAppStore } from '@/store/app-store.ts';
import { terminalTexts } from '@/terminal/terminal-registry.ts';
import { StateMarker } from './StateMarker.tsx';

/** A text with the letters that matched in the focus colour. */
function MarkedText({ text, marks }: Marked) {
  const parts: Array<ReactNode> = [];
  let at = 0;
  for (const [start, end] of marks) {
    parts.push(
      text.slice(at, start),
      <span key={start} className="text-focus" data-jump-mark>
        {text.slice(start, end)}
      </span>,
    );
    at = end;
  }
  return (
    <>
      {parts}
      {text.slice(at)}
    </>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <span className="font-keys text-xs/5 font-medium text-ink-faint">{children}</span>;
}

interface OptionProps {
  id: string;
  chosen: boolean;
  onChoose: () => void;
  onTake: () => void;
  children: ReactNode;
}

/** One row of the list. Moving the pointer over it chooses it; a click takes it. */
function Option({ id, chosen, onChoose, onTake, children }: OptionProps) {
  const element = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (chosen) {
      element.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [chosen]);

  return (
    <li
      ref={element}
      id={id}
      role="option"
      aria-selected={chosen}
      onPointerMove={onChoose}
      onClick={onTake}
      className={cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-2',
        chosen && 'bg-surface-selected',
      )}
    >
      {children}
    </li>
  );
}

const LIST_ID = 'jump-list';
/** What a row is marked as if its session has just gone: a shell. */
const NO_PROGRAM = { foreground: '', shellName: '' };
const optionId = (index: number): string => `jump-option-${index}`;

/** Command K: type a few letters of a session and go to it. */
export function JumpDialog({ here: intoPane, onClose }: { here: boolean; onClose: () => void }) {
  const sessions = useAppStore((state) => state.sessions);
  const groups = useAppStore((state) => state.groups);
  const statuses = useAppStore((state) => state.statuses);
  const seenAt = useAppStore((state) => state.seenAt);
  const selectedId = useAppStore((state) => state.selectedId);
  const split = useAppStore(shownSplit);
  const now = useAppStore((state) => state.now);
  const home = useAppStore((state) => state.home);

  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState(0);

  const splits = useAppStore((state) => state.splits);
  // The sessions in the other panes of the split on screen.
  const onScreen = otherSessions({ selectedId, splits });
  const ordered = orderedSessions(sessions, groups, splits);
  const byId = new Map(ordered.map((session) => [session.id, session]));
  const statusOf = (id: SessionId) => statuses[id] ?? initialStatus(0);
  const listed: Array<JumpSession> = ordered.map((session) => {
    const status = statusOf(session.id);
    return {
      id: session.id,
      name: sessionName(session, status),
      doing: sessionDetail(session, status, now, home),
      group: groups.find((group) => group.id === session.groupId)?.name ?? null,
      folder: shortFolder(session.cwd, home),
      program: session.foreground,
      needsYou: status.agent && status.state === 'needs-you',
      seenAt: seenAt[session.id] ?? session.createdAt,
      current: session.id === selectedId,
    };
  });
  // Read when there is first enough to look for, and kept while you type on.
  const searches = terminalQuery(typed) !== null;
  const texts = useMemo(() => (searches ? terminalTexts() : undefined), [searches]);
  const sections = jumpList(listed, typed, texts);
  const rows = sections.flatMap((section) => section.rows);
  const name = typed.trim();
  // With no session by that name there is one more thing to offer: starting it.
  const offersStart = rows.every((row) => row.shows === 'said');
  const count = rows.length + (offersStart ? 1 : 0);
  const at = Math.min(chosen, count - 1);
  const starts = at === rows.length;

  // Return goes to the session, and its split comes with it. Opened from a
  // pane's name in a split, Return puts it in that pane instead. Option Return
  // opens it in a new pane beside the one you are in, and with Shift under it.
  const replaces = intoPane && split !== null;

  const take = (row: JumpRow | undefined, how: JumpHow): void => {
    if (row) {
      void jumpTo(row.id, how, row.shows === 'said' ? name : null);
    } else if (name !== '') {
      void startNamedSession(name);
    }
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      // Past the last row is the first one, and the other way round.
      setChosen((at + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // Option: in a new pane beside the one you are in. With Shift as well, under it.
      const nextTo = event.shiftKey ? 'below' : 'beside';
      take(rows[at], event.altKey ? nextTo : replaces ? 'here' : 'go');
    }
  };

  const shortcut = (id: SessionId): string | null => {
    const index = ordered.findIndex((session) => session.id === id);
    return index >= 0 && index < 9 ? `⌘${index + 1}` : null;
  };

  // Where each section's rows start in the one list the arrow keys move through.
  const firsts = sections.map((_section, sectionIndex) =>
    sections.slice(0, sectionIndex).reduce((sum, earlier) => sum + earlier.rows.length, 0),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="top-30 block w-150 max-w-150 translate-y-0 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-150"
      >
        <DialogTitle className="sr-only">Jump to a session</DialogTitle>
        <DialogDescription className="sr-only">
          {
            "Type part of a session's name, group, folder or program, or of what its terminal says, then press Enter."
          }
        </DialogDescription>

        <div className="flex h-13 items-center gap-2.5 border-b border-line px-4">
          <Search className="size-4 shrink-0 text-ink-faint" />
          <input
            autoFocus
            value={typed}
            role="combobox"
            aria-expanded
            aria-controls={LIST_ID}
            aria-activedescendant={optionId(at)}
            aria-label="Jump to a session"
            placeholder="Jump to a session"
            spellCheck={false}
            data-jump-field
            onChange={(event) => {
              setTyped(event.target.value);
              setChosen(0);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-sm caret-focus outline-none select-text placeholder:text-ink-faint"
          />
          <span className="rounded-sm border border-line px-1.5 font-keys text-xs/5 font-medium text-ink-faint">
            esc
          </span>
        </div>

        <ul
          id={LIST_ID}
          role="listbox"
          aria-label="Sessions"
          // Room for eight rows under both headings; more than that scrolls.
          className="flex max-h-94 flex-col gap-0.5 overflow-y-auto p-2"
        >
          {rows.length === 0 && (
            <li role="presentation" className="p-2.5 text-sm text-ink-muted">
              {name === '' ? 'There are no sessions.' : `No session matches "${name}".`}
            </li>
          )}
          {sections.map((section, sectionIndex) => (
            <li key={section.heading ?? 'found'} role="presentation">
              {section.heading !== null && (
                <p
                  className={cn(
                    'px-2.5 pb-1 text-xs font-medium text-ink-faint',
                    sectionIndex === 0 ? 'pt-1' : 'pt-2.5',
                  )}
                >
                  {section.heading}
                </p>
              )}
              <ul
                role="group"
                aria-label={section.heading ?? 'Found'}
                className="flex flex-col gap-0.5"
              >
                {section.rows.map((row, rowIndex) => {
                  const mine = (firsts[sectionIndex] ?? 0) + rowIndex;
                  const status = statusOf(row.id);
                  const needsYou = status.agent && status.state === 'needs-you';
                  const failed = status.state === 'failed';
                  const keys = shortcut(row.id);
                  return (
                    <Option
                      key={row.id}
                      id={optionId(mine)}
                      chosen={mine === at}
                      onChoose={() => setChosen(mine)}
                      onTake={() => take(row, replaces ? 'here' : 'go')}
                    >
                      <StateMarker
                        state={status.state}
                        mark={rowMark(byId.get(row.id) ?? NO_PROGRAM, status.agent)}
                      />
                      <span
                        className="max-w-[45%] shrink-0 truncate text-sm font-semibold"
                        data-jump-name
                      >
                        <MarkedText {...row.name} />
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-xs',
                          row.shows === 'said' && 'font-mono',
                          row.shows === 'doing' && needsYou && 'text-state-needs-you',
                          row.shows === 'doing' && failed && 'text-state-failed',
                          (row.shows !== 'doing' || (!needsYou && !failed)) && 'text-ink-muted',
                        )}
                        data-jump-detail
                      >
                        <MarkedText {...row.detail} />
                      </span>
                      {row.current ? (
                        <span className="shrink-0 text-xs font-medium text-ink-faint">
                          You are here
                        </span>
                      ) : onScreen.includes(row.id) ? (
                        <span
                          className="shrink-0 text-xs font-medium text-ink-faint"
                          data-jump-beside
                        >
                          On screen
                        </span>
                      ) : (
                        row.group && (
                          <span
                            className="max-w-36 shrink-0 truncate text-xs font-medium text-ink-muted"
                            data-jump-group
                          >
                            <MarkedText {...row.group} />
                          </span>
                        )
                      )}
                      {mine === at ? <Hint>↵</Hint> : keys && <Hint>{keys}</Hint>}
                    </Option>
                  );
                })}
              </ul>
            </li>
          ))}
          {offersStart && (
            <Option
              id={optionId(rows.length)}
              chosen={starts}
              onChoose={() => setChosen(rows.length)}
              onTake={() => take(undefined, 'go')}
            >
              <span className="flex h-5 w-4 shrink-0 items-center justify-center">
                <Plus className="size-4 text-ink-muted" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {name === '' ? 'Start a session' : `Start a session named "${name}"`}
              </span>
              {starts && <Hint>↵</Hint>}
            </Option>
          )}
        </ul>

        <div className="flex items-center gap-4 border-t border-line px-4 py-2" data-jump-foot>
          {count > 1 && <Hint>↑↓ to move</Hint>}
          {starts ? (
            <Hint>↵ to start it</Hint>
          ) : (
            // Where the choice lands, so replacing a pane is never a guess.
            <>
              <Hint>{replaces ? '↵ to show in this pane' : '↵ to jump'}</Hint>
              <Hint>⌥↵ beside</Hint>
              <Hint>⇧⌥↵ below</Hint>
            </>
          )}
          <Hint>esc to close</Hint>
        </div>
      </DialogContent>
    </Dialog>
  );
}
