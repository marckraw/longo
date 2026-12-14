import { BookOpen, ChevronDown, ChevronRight, Minus, Server as ServerIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  AGENT_NAMES,
  bareName,
  needsAttention,
  originText,
  plural,
  removeServerCommand,
  serverNote,
  toldSkills,
} from '@shared/toolkit.ts';
import type { SessionToolkit, Skill, ToolkitAgent, ToolkitRow } from '@shared/toolkit.ts';
import { copyCommand } from '@/lib/toolkit-actions.ts';
import { cn } from '@/lib/utils';

export function ListHeading({ name, count }: { name: string; count: string }) {
  return (
    <div
      role="presentation"
      className="flex h-7 items-end gap-2 px-3 pb-1 text-xs font-medium text-ink-faint"
    >
      <span className="flex-1 truncate">{name}</span>
      <span className="shrink-0 font-normal">{count}</span>
    </div>
  );
}

interface LineProps {
  id?: string;
  icon: LucideIcon;
  name: string;
  note: string;
  tone?: 'usual' | 'wants' | 'gone';
  inside?: boolean;
  chosen?: boolean;
  expanded?: boolean;
  onChoose?: () => void;
  onTake?: () => void;
  children?: ReactNode;
}

/** One line of the list, with room under it for what it opens. */
export function ListLine({
  id,
  icon: Icon,
  name,
  note,
  tone = 'usual',
  inside = false,
  chosen = false,
  expanded,
  onChoose,
  onTake,
  children,
}: LineProps) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosen) {
      element.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [chosen]);
  return (
    <div
      ref={element}
      className={cn('rounded-md', (chosen || children !== undefined) && 'bg-surface-selected')}
    >
      <div
        id={id}
        role="option"
        aria-selected={chosen}
        aria-expanded={expanded}
        data-toolkit-row={name}
        onPointerMove={onChoose}
        // A click must not take the focus from the field: you can go on typing.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onTake}
        className={cn('flex h-7.5 items-center gap-2.5 px-3', inside && 'pl-9')}
      >
        <Icon className="size-3.5 shrink-0 text-ink-faint" />
        <span
          className={cn(
            'min-w-0 shrink truncate text-sm',
            tone === 'wants' && 'text-ink-muted',
            tone === 'gone' && 'text-ink-faint',
          )}
        >
          {name}
        </span>
        <span
          className={cn(
            'ml-auto shrink-0 pl-2 text-xs',
            tone === 'wants' ? 'text-state-needs-you' : 'text-ink-faint',
          )}
        >
          {note}
        </span>
      </div>
      {children}
    </div>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 text-xs">
      <span className="w-19 shrink-0 text-ink-faint">{name}</span>
      <span className="min-w-0 flex-1 break-words select-text">{children}</span>
    </div>
  );
}

function Act({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm text-xs font-medium text-focus outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
    >
      {children}
    </button>
  );
}

/** "Claude and Codex, not Antigravity", as far as each has been asked about this folder. */
function whoHas(skill: Skill, shown: SessionToolkit): string {
  const { agent } = shown.toolkit;
  const others = shown.others[bareName(skill.name)] ?? [];
  if (skill.onlyYou) {
    return `You. ${AGENT_NAMES[agent]} is not told about it, but you can start it by name`;
  }
  return [agent, ...others].map((name: ToolkitAgent) => AGENT_NAMES[name]).join(', ');
}

function Details({ row, shown }: { row: ToolkitRow; shown: SessionToolkit }) {
  const { agent, folder } = shown.toolkit;
  if (row.kind === 'fold') {
    return null;
  }
  const item = row.kind === 'skill' ? row.skill : row.server;
  const command = row.kind === 'server' ? removeServerCommand(agent, row.server) : null;
  const why = row.kind === 'server' ? row.server.why : null;
  const skill = row.kind === 'skill' ? row.skill : null;
  return (
    <div className="flex flex-col gap-2.5 pt-1.5 pr-3 pb-3.5 pl-9" data-toolkit-details>
      {skill?.about && (
        <p className="line-clamp-6 text-xs text-ink-muted select-text">{skill.about}</p>
      )}
      {why !== null && <p className="text-xs text-state-needs-you select-text">{why}</p>}
      <Fact name="Comes from">{originText(item, agent)}</Fact>
      {skill && <Fact name="Who has it">{whoHas(skill, shown)}</Fact>}
      {skill !== null && skill.tokens !== null && (
        <Fact name="Costs">About {skill.tokens} tokens in every conversation</Fact>
      )}
      {(skill?.path || command !== null) && (
        <div className="flex gap-4 pt-0.5">
          {skill?.path && (
            <Act onClick={() => void window.api.toolkit.showSkill(agent, folder, skill.name)}>
              Show in Finder
            </Act>
          )}
          {command !== null && (
            <Act onClick={() => void copyCommand(command)}>Copy the command to remove it</Act>
          )}
        </div>
      )}
    </div>
  );
}

function skillNote(skill: Skill): string {
  if (skill.onlyYou) {
    return 'Only you';
  }
  return skill.place === 'unplaced' && skill.from !== null ? skill.from : '';
}

interface RowProps {
  id: string;
  row: ToolkitRow;
  shown: SessionToolkit;
  chosen: boolean;
  opened: boolean;
  inside?: boolean;
  onChoose: () => void;
  onTake: () => void;
}

/** A skill, a server, or a set of skills that opens. */
export function ToolkitLine({ row, shown, opened, ...line }: RowProps) {
  if (row.kind === 'fold') {
    const told = toldSkills(row.skills).length;
    const own = row.skills.length - told;
    const note = [told > 0 ? plural(told, 'skill') : '', own > 0 ? `${own} only you` : ''].filter(
      (part) => part !== '',
    );
    return (
      <ListLine
        {...line}
        icon={opened ? ChevronDown : ChevronRight}
        name={row.label}
        note={note.join(', ')}
        expanded={opened}
      />
    );
  }
  const details = opened ? <Details row={row} shown={shown} /> : undefined;
  if (row.kind === 'server') {
    return (
      <ListLine
        {...line}
        icon={ServerIcon}
        name={row.server.name}
        note={serverNote(row.server)}
        tone={needsAttention(row.server) ? 'wants' : 'usual'}
        expanded={opened}
      >
        {details}
      </ListLine>
    );
  }
  return (
    <ListLine
      {...line}
      icon={BookOpen}
      name={row.label}
      note={skillNote(row.skill)}
      expanded={opened}
    >
      {details}
    </ListLine>
  );
}

/** Skills that are gone or new, one line for each set they came in. */
export function ChangedSkills({ skills, gone }: { skills: ReadonlyArray<Skill>; gone: boolean }) {
  const sets = new Map<string, number>();
  for (const skill of skills) {
    const name = skill.from ?? skill.name;
    sets.set(name, (sets.get(name) ?? 0) + 1);
  }
  return [...sets]
    .toSorted((a, b) => b[1] - a[1])
    .map(([name, count]) => (
      <ListLine
        key={name}
        icon={gone ? Minus : BookOpen}
        name={name}
        note={count > 1 ? plural(count, 'skill') : ''}
        tone={gone ? 'gone' : 'usual'}
      />
    ));
}
