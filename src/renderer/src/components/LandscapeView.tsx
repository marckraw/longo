import { Check, ChevronDown, Folder, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { shortFolder } from '@shared/session-labels.ts';
import {
  AGENT_NAMES,
  agoText,
  countText,
  findInLandscape,
  landscapeRows,
  problemText,
  TOOLKIT_AGENTS,
} from '@shared/toolkit.ts';
import type { AgentToolkit, FoundRow, Landscape, LandscapeCell, Place } from '@shared/toolkit.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { closeLandscape } from '@/lib/toolkit-actions.ts';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/app-store.ts';
import { useToolkitStore } from '@/store/toolkit-store.ts';

const PLACES: Record<Place, { name: string; who: string }> = {
  folder: { name: 'This folder', who: 'Everyone in the repository' },
  here: { name: 'Only you, here', who: 'This folder, not shared' },
  you: { name: 'You, everywhere', who: 'Every folder on this Mac' },
  plugins: { name: 'Plugins', who: 'Wherever they are on' },
  account: { name: 'Your account', who: 'Any machine you sign in on' },
  agent: { name: 'The agent itself', who: 'Not yours to remove' },
  unplaced: { name: 'Not known', who: 'longo cannot tell from where' },
};

const COLUMNS = 'grid grid-cols-[150px_repeat(3,minmax(0,1fr))] gap-5 px-5 py-4';

/** What the head of an agent's column says: how much it has, or why that is not known. */
function headText(agent: AgentToolkit): string {
  if (agent.skills === null) {
    return agent.problem ? problemText(agent.problem, agent.agent) : 'Asking…';
  }
  const count = countText(agent);
  const busy = agent.asking || agent.askingServers ? ', checking…' : '';
  return agent.problem ? `${count}. ${problemText(agent.problem, agent.agent)}` : `${count}${busy}`;
}

function Cell({
  cell,
  agent,
  quiet,
}: {
  cell: LandscapeCell | null;
  agent: AgentToolkit;
  quiet: boolean;
}) {
  if (!cell) {
    // Nothing is only said of an agent that has answered.
    return (
      <p className="text-xs text-ink-faint">{agent.skills === null ? 'Not known' : 'Nothing'}</p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs">
      <p className={cn('font-medium', quiet && 'text-ink-muted')}>{cell.count || '0 skills'}</p>
      {cell.says !== '' && <p className="break-words text-ink-muted">{cell.says}</p>}
      {cell.wants !== '' && <p className="break-words text-state-needs-you">{cell.wants}</p>}
    </div>
  );
}

function Table({ landscape }: { landscape: Landscape }) {
  return (
    <div className="overflow-hidden rounded-[10px] border border-line" data-landscape-table>
      <div className={cn(COLUMNS, 'bg-surface-sidebar')}>
        <p className="text-xs font-semibold text-ink-faint">Where it comes from</p>
        {landscape.agents.map((agent) => (
          <div key={agent.agent} className="min-w-0" data-landscape-agent={agent.agent}>
            <p className="text-sm font-semibold">{AGENT_NAMES[agent.agent]}</p>
            <p className="mt-0.5 text-xs text-ink-muted" title={agent.problem?.why}>
              {headText(agent)}
            </p>
          </div>
        ))}
      </div>
      {landscapeRows(landscape.agents).map(({ place, cells }) => (
        <div
          key={place}
          className={cn(COLUMNS, 'border-t border-line')}
          data-landscape-place={place}
        >
          <div>
            <p className={cn('text-sm font-semibold', place === 'agent' && 'text-ink-muted')}>
              {PLACES[place].name}
            </p>
            <p className="mt-0.5 text-xs text-ink-faint">{PLACES[place].who}</p>
          </div>
          {landscape.agents.map((agent, at) => (
            <Cell
              key={agent.agent}
              cell={cells[at] ?? null}
              agent={agent}
              quiet={place === 'agent'}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

const FOUND_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_180px_90px_90px_90px] items-center gap-5 px-5';

function Has({ has }: { has: FoundRow['has'][number] }) {
  if (has === 'no') {
    return <span aria-label="No" />;
  }
  return (
    <span className="flex justify-center text-xs text-ink-muted">
      {has === 'yes' ? <Check className="size-4 text-state-done" aria-label="Yes" /> : 'Only you'}
    </span>
  );
}

function Found({ rows, typed }: { rows: Array<FoundRow>; typed: string }) {
  if (rows.length === 0) {
    return (
      <p className="px-1 text-sm text-ink-muted">
        {`No agent has a skill or server called "${typed.trim()}" here.`}
      </p>
    );
  }
  return (
    <div
      className="overflow-hidden rounded-[10px] border border-line"
      role="table"
      aria-label="Found"
    >
      <div
        role="row"
        className={cn(FOUND_COLUMNS, 'h-9 bg-surface-sidebar text-xs font-semibold text-ink-faint')}
      >
        <span role="columnheader">Skill or server</span>
        <span role="columnheader">Where it comes from</span>
        {TOOLKIT_AGENTS.map((agent) => (
          <span key={agent} role="columnheader" className="text-center">
            {AGENT_NAMES[agent]}
          </span>
        ))}
      </div>
      {rows.map((row) => (
        <div
          key={`${row.kind} ${row.name}`}
          role="row"
          data-landscape-found={row.name}
          className={cn(FOUND_COLUMNS, 'min-h-10 border-t border-line py-2')}
        >
          <span role="cell" className="truncate text-sm">
            {row.name}
            {row.kind === 'server' && <span className="ml-2 text-xs text-ink-faint">server</span>}
          </span>
          <span role="cell" className="text-xs text-ink-muted">
            {row.from}
          </span>
          {TOOLKIT_AGENTS.map((agent, at) => (
            <span key={agent} role="cell">
              <Has has={row.has[at] ?? 'no'} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The folder the landscape is of, and the others your sessions are in. */
function FolderChoice({ folder }: { folder: string }) {
  const sessions = useAppStore((state) => state.sessions);
  const home = useAppStore((state) => state.home);
  const folders = [...new Set([folder, ...sessions.map((session) => session.cwd)])].toSorted();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Choose a folder"
        className="flex min-w-0 items-center gap-2.5 rounded-sm text-sm text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
      >
        <Folder className="size-3.5 shrink-0" />
        <span className="truncate" data-landscape-folder>
          {shortFolder(folder, home)}
        </span>
        <ChevronDown className="size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto max-w-120 min-w-60">
        {folders.map((choice) => (
          <DropdownMenuItem
            key={choice}
            onClick={() => useToolkitStore.getState().lookAtFolder(choice)}
          >
            <span className="truncate">{shortFolder(choice, home)}</span>
            {choice === folder && <Check className="ml-auto size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The oldest answer on show decides how old the whole is. */
function askedText(landscape: Landscape | null, now: number): string {
  const agents = landscape?.agents ?? [];
  if (agents.length === 0 || agents.some((agent) => agent.asking || agent.askingServers)) {
    return 'Asking…';
  }
  const times = agents.flatMap((agent) => agent.askedAt ?? []);
  return times.length === 0 ? '' : `Asked ${agoText(Math.min(...times), now)}`;
}

function View({ folder }: { folder: string }) {
  const landscape = useToolkitStore((state) => state.landscape);
  const now = useAppStore((state) => state.now);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const [typed, setTyped] = useState('');
  const asked = askedText(landscape, now);
  const busy = asked === 'Asking…';

  // Esc closes it wherever the focus is, as it does the focus log.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const taken =
        useAppStore.getState().dialog !== null ||
        document.querySelector('[data-slot="dropdown-menu-content"]') !== null;
      if (event.key === 'Escape' && !taken) {
        event.preventDefault();
        event.stopPropagation();
        closeLandscape();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <section
      aria-label="Skills and MCP servers"
      data-landscape
      className="absolute inset-0 z-20 flex flex-col bg-surface-terminal"
    >
      <div
        className={cn(
          'flex h-13 shrink-0 items-center gap-2.5 border-b border-line pr-6 drag-region',
          sidebarOpen ? 'pl-6' : 'pl-22',
        )}
      >
        <h2 className="shrink-0 text-sm font-medium">Skills and MCP servers</h2>
        <FolderChoice folder={folder} />
        <span className="ml-auto shrink-0 text-xs text-ink-faint" data-landscape-asked>
          {asked}
        </span>
        <button
          type="button"
          aria-label="Ask every agent again"
          disabled={busy}
          onClick={() =>
            void useToolkitStore.getState().loadLandscape({ look: 'force', servers: true })
          }
          className="rounded-sm p-0.5 text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
        >
          <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
        </button>
        <button
          type="button"
          aria-label="Close"
          onClick={closeLandscape}
          className="rounded-sm p-0.5 text-ink-faint outline-none no-drag hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
        <div className="flex h-10 shrink-0 items-center gap-2.5 rounded-lg border border-line bg-surface-raised px-3.5 focus-within:border-focus">
          <Search className="size-4 shrink-0 text-ink-faint" />
          <input
            autoFocus
            value={typed}
            aria-label="Find a skill or server in any agent"
            placeholder="Find a skill or server in any agent"
            spellCheck={false}
            data-landscape-field
            onChange={(event) => setTyped(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm caret-focus outline-none select-text placeholder:text-ink-faint"
          />
        </div>
        {landscape &&
          (typed.trim() === '' ? (
            <Table landscape={landscape} />
          ) : (
            <Found rows={findInLandscape(landscape.agents, typed)} typed={typed} />
          ))}
      </div>
    </section>
  );
}

/** Every agent's skills and servers in one folder, side by side, in place of the terminal. */
export function LandscapeView() {
  const folder = useToolkitStore((state) => state.landscapeFolder);
  return folder === null ? null : <View folder={folder} />;
}
