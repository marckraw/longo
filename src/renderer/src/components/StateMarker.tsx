import { ChevronRight, Play, X } from 'lucide-react';
import { AGENT_MARK_NAMES } from '@shared/agents.ts';
import type { RowMark } from '@shared/agents.ts';
import type { SessionState } from '@shared/session-state.ts';
import { cn } from '@/lib/utils';
import { AgentMarkIcon } from './AgentMark.tsx';

/** What each state of an agent is called, and the colour its mark takes. */
const STATES: Record<SessionState, { says: string; colour: string }> = {
  working: { says: 'working', colour: 'text-state-working' },
  'needs-you': { says: 'needs you', colour: 'text-state-needs-you' },
  // The working colour, but still: the turn is over and something it started runs on.
  background: { says: 'in the background', colour: 'text-state-working' },
  done: { says: 'done', colour: 'text-state-done' },
  idle: { says: 'done', colour: 'text-state-done' },
  failed: { says: 'failed', colour: 'text-state-failed' },
};

/**
 * The shape at the start of a row. Its shape says what runs in the session:
 * an agent's own mark, a triangle for a command you ran, a chevron for a shell
 * at its prompt. For an agent its colour says how it is going, and it breathes
 * while the agent works, so working is not told by colour alone. A session that
 * has gone untouched is `quiet`: its agent's mark loses its colour.
 */
export function StateMarker({
  state,
  mark,
  quiet = false,
}: {
  state: SessionState;
  mark: RowMark;
  quiet?: boolean;
}) {
  return (
    <span
      className="flex h-5 w-4 shrink-0 items-center justify-center"
      data-state={state}
      data-mark={mark.kind === 'agent' ? mark.agent : mark.kind}
    >
      {marker(state, mark, quiet)}
    </span>
  );
}

function marker(state: SessionState, mark: RowMark, quiet: boolean) {
  if (mark.kind === 'agent') {
    const { says, colour } = STATES[state];
    return (
      <span
        role="img"
        aria-label={`${AGENT_MARK_NAMES[mark.agent]}, ${says}`}
        className={cn(
          'flex',
          quiet ? 'text-ink-faint' : colour,
          state === 'working' && 'animate-pulse motion-reduce:animate-none',
        )}
      >
        <AgentMarkIcon agent={mark.agent} className="size-3.5" />
      </span>
    );
  }
  // A shell whose agent died in the middle of a turn keeps the cross.
  if (state === 'failed') {
    return <X className="size-4 text-state-failed" aria-label="Failed" />;
  }
  if (mark.kind === 'command') {
    return <Play className="size-3.5 text-ink-muted" aria-label="Running a command" />;
  }
  return <ChevronRight className="size-4 text-ink-faint" aria-label="Shell" />;
}
