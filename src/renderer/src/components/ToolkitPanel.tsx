import { Check, ChevronDown, ChevronRight, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  AGENT_NAMES,
  agoText,
  findInToolkit,
  placeName,
  plural,
  problemText,
  sectionCount,
  toldSkills,
  toolkitSections,
} from '@shared/toolkit.ts';
import type { SessionToolkit, ToolkitRow } from '@shared/toolkit.ts';
import { closeToolkit, newSessionHere, toggleLandscape } from '@/lib/toolkit-actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { useToolkitStore } from '@/store/toolkit-store.ts';
import { ChangedSkills, ListHeading, ListLine, ToolkitLine } from './ToolkitList.tsx';

const EVERYTHING_ELSE = 'everything else';
const LIST_ID = 'toolkit-list';
const rowId = (at: number): string => `toolkit-row-${at}`;

const dayAndTime = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

/** What a conversation misses, or believes it still has. */
function OutOfDate({ shown }: { shown: SessionToolkit }) {
  const { change, givenAt, toolkit } = shown;
  if (!change || givenAt === null) {
    return null;
  }
  const given = toldSkills(toolkit.skills ?? []).length;
  const gone = change.gone.length > 0;
  return (
    <>
      <div
        className="mb-1 flex flex-col gap-1.5 rounded-lg bg-state-needs-you-wash px-3.5 py-3"
        data-toolkit-change
      >
        <p className="text-sm font-semibold">
          {change.newCount === null || change.newCount === given
            ? 'This has changed since the conversation began'
            : `A new conversation here gets ${plural(change.newCount, 'skill')}, not ${given}`}
        </p>
        <p className="text-xs text-ink-muted">
          This one was given its skills on {dayAndTime.format(givenAt)}.{' '}
          {gone
            ? 'It was told about skills that are gone since, and may still try to use them.'
            : 'It does not know about what is new.'}
        </p>
      </div>
      {gone && (
        <>
          <ListHeading name="Gone since then" count={plural(change.gone.length, 'skill')} />
          <ChangedSkills skills={change.gone} gone />
        </>
      )}
      {change.added.length > 0 && (
        <>
          <ListHeading name="New since then" count={plural(change.added.length, 'skill')} />
          <ChangedSkills skills={change.added} gone={false} />
        </>
      )}
    </>
  );
}

/** Where what is shown comes from and how old it is, and what stands in the way of asking. */
function Foot({ shown }: { shown: SessionToolkit }) {
  const now = useAppStore((state) => state.now);
  const { toolkit, givenAt, change } = shown;
  const name = AGENT_NAMES[toolkit.agent];
  const problem = toolkit.problem ?? toolkit.serversProblem;
  const busy = toolkit.asking || toolkit.askingServers;

  let says = `Asked ${agoText(toolkit.askedAt ?? now, now)}`;
  if (toolkit.asking) {
    says = `Asking ${name}…`;
  } else if (toolkit.askingServers) {
    says = 'Checking the servers…';
  } else if (problem) {
    says = problemText(problem, toolkit.agent);
  } else if (change) {
    says = '/clear, or a new session, picks up the change';
  } else if (givenAt !== null) {
    says = 'What this conversation was given';
  } else if (toolkit.askedAt !== null) {
    says = `What a new conversation gets. ${says}`;
  }
  return (
    <div className="flex items-center gap-2.5 border-t border-line px-4 py-2.5 text-xs">
      {!busy && problem && <TriangleAlert className="size-3.5 shrink-0 text-state-needs-you" />}
      {!busy && !problem && givenAt !== null && !change && (
        <Check className="size-3.5 shrink-0 text-state-done" />
      )}
      <span
        className="min-w-0 flex-1 truncate text-ink-muted"
        title={problem?.why ?? says}
        data-toolkit-foot
      >
        {says}
      </span>
      <button
        type="button"
        aria-label={`Ask ${name} again`}
        disabled={busy}
        onClick={() =>
          void useToolkitStore
            .getState()
            .loadSession(shown.sessionId, { look: 'force', servers: true })
        }
        className="rounded-sm text-ink-faint outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
      >
        <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
      </button>
      <button
        type="button"
        onClick={() => (change ? void newSessionHere() : toggleLandscape())}
        className="shrink-0 rounded-sm font-medium text-focus outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
      >
        {change ? 'New session here' : 'All agents'}
      </button>
    </div>
  );
}

interface Listed {
  row: ToolkitRow;
  inside: boolean;
}

function closeOnEscape(event: KeyboardEvent<HTMLElement>): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeToolkit();
  }
}

/** The toolkit of the session on screen, over the right of its terminal. */
function Panel({ shown }: { shown: SessionToolkit }) {
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState(0);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const { toolkit, change } = shown;
  const skills = toolkit.skills ?? [];
  const servers = toolkit.servers ?? [];
  const finding = typed.trim() !== '';
  const sections = finding
    ? findInToolkit(skills, servers, typed)
    : toolkitSections(skills, servers);
  const restOpen = finding || !change || opened.has(EVERYTHING_ELSE);

  // Every line the arrow keys move through, with what an opened set holds in its place.
  const listed = sections.map((section) =>
    section.rows.flatMap((row): Array<Listed> => [
      { row, inside: false },
      ...(row.kind === 'fold' && opened.has(row.key)
        ? row.skills.map((skill) => ({
            row: {
              kind: 'skill' as const,
              key: `skill ${skill.name}`,
              label: skill.name.slice(skill.name.lastIndexOf(':') + 1),
              skill,
            },
            inside: true,
          }))
        : []),
    ]),
  );
  const lines = restOpen ? listed.flat() : [];
  const starts = listed.map((_rows, at) =>
    listed.slice(0, at).reduce((sum, rows) => sum + rows.length, 0),
  );
  const at = Math.min(chosen, Math.max(0, lines.length - 1));

  const toggle = (key: string): void => {
    const next = new Set(opened);
    if (!next.delete(key)) {
      next.add(key);
    }
    setOpened(next);
  };
  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (lines.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setChosen((at + (event.key === 'ArrowDown' ? 1 : lines.length - 1)) % lines.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const line = lines[at];
      if (line) {
        toggle(line.row.key);
      }
    }
  };

  return (
    <aside
      aria-label={`Toolkit of ${AGENT_NAMES[toolkit.agent]}`}
      data-toolkit
      onKeyDown={closeOnEscape}
      className="absolute top-13 right-0 bottom-0 z-10 flex w-110 max-w-full flex-col border-l border-line bg-surface-raised shadow-[-16px_0_40px_-12px_rgb(0_0_0/0.25)] dark:shadow-[-16px_0_40px_-12px_rgb(0_0_0/0.5)]"
    >
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <Search className="size-4 shrink-0 text-ink-faint" />
        <input
          autoFocus
          value={typed}
          role="combobox"
          aria-expanded
          aria-controls={LIST_ID}
          aria-activedescendant={lines.length > 0 ? rowId(at) : undefined}
          aria-label="Find a skill or server"
          placeholder="Find a skill or server"
          spellCheck={false}
          data-toolkit-field
          onChange={(event) => {
            setTyped(event.target.value);
            setChosen(0);
          }}
          onKeyDown={onFieldKeyDown}
          className="min-w-0 flex-1 bg-transparent text-sm caret-focus outline-none select-text placeholder:text-ink-faint"
        />
        <button
          type="button"
          aria-label="Close the toolkit"
          onClick={closeToolkit}
          className="rounded-sm border border-line px-1.5 font-keys text-xs/5 font-medium text-ink-faint outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
        >
          esc
        </button>
      </div>

      <div
        id={LIST_ID}
        role="listbox"
        aria-label="Skills and servers"
        className="min-h-0 flex-1 overflow-y-auto p-2"
      >
        {!finding && <OutOfDate shown={shown} />}
        {!finding && change && (
          <>
            <ListHeading name="Still the same" count="" />
            <ListLine
              icon={restOpen ? ChevronDown : ChevronRight}
              name="Everything else"
              note={restOpen ? '' : 'show'}
              expanded={restOpen}
              onTake={() => toggle(EVERYTHING_ELSE)}
            />
          </>
        )}
        {restOpen &&
          sections.map((section, sectionAt) => (
            <div
              key={section.place}
              role="group"
              aria-label={placeName(section.place, toolkit.agent)}
            >
              <ListHeading
                name={placeName(section.place, toolkit.agent)}
                count={
                  finding
                    ? section.rows.length === 1
                      ? '1 match'
                      : `${section.rows.length} matches`
                    : sectionCount(section)
                }
              />
              {(listed[sectionAt] ?? []).map(({ row, inside }, lineAt) => {
                const mine = (starts[sectionAt] ?? 0) + lineAt;
                return (
                  <ToolkitLine
                    key={row.key}
                    id={rowId(mine)}
                    row={row}
                    inside={inside}
                    shown={shown}
                    chosen={mine === at}
                    opened={opened.has(row.key)}
                    onChoose={() => setChosen(mine)}
                    onTake={() => toggle(row.key)}
                  />
                );
              })}
            </div>
          ))}
        {finding && lines.length === 0 && (
          <p className="p-3 text-sm text-ink-muted">
            {`${AGENT_NAMES[toolkit.agent]} has no skill or server called "${typed.trim()}" here.`}
          </p>
        )}
        {!finding && toolkit.skills === null && (
          <p className="p-3 text-sm text-ink-muted" data-toolkit-empty>
            {toolkit.problem
              ? `${problemText(toolkit.problem, toolkit.agent)}.`
              : `Asking ${AGENT_NAMES[toolkit.agent]} what it has here…`}
          </p>
        )}
        {!finding && toolkit.unreadable.length > 0 && (
          <div role="group" aria-label="Could not be read" data-toolkit-unreadable>
            <ListHeading
              name={`Skills ${AGENT_NAMES[toolkit.agent]} could not read`}
              count={`${toolkit.unreadable.length}`}
            />
            {toolkit.unreadable.map(({ path, why }) => (
              <div key={path} className="px-3 py-1 pl-9 text-xs select-text">
                <p>{path.split('/').at(-2)}</p>
                <p className="text-ink-faint">{why}</p>
              </div>
            ))}
          </div>
        )}
        {!finding && shown.givenAt === null && toolkit.mayMiss && toolkit.skills !== null && (
          <p className="px-3 pt-3 pb-2 text-xs text-ink-faint" data-toolkit-may-miss>
            A conversation gets a few more than Claude says here. longo learns which from the next
            one you start.
          </p>
        )}
      </div>
      <Foot shown={shown} />
    </aside>
  );
}

export function ToolkitPanel() {
  const current = useToolkitStore((state) => state.current);
  const open = useToolkitStore((state) => state.open);
  return open && current ? <Panel key={current.sessionId} shown={current} /> : null;
}
