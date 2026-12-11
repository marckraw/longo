import { Check, ChevronRight, CircleDashed, X } from 'lucide-react';
import type { SessionState } from '@shared/session-state.ts';

/**
 * The shape at the start of a row. Each state has its own shape as well as its
 * own colour, so the two never have to be told apart by colour alone.
 */
export function StateMarker({ state, agent }: { state: SessionState; agent: boolean }) {
  return (
    <span className="flex h-5 w-4 shrink-0 items-center justify-center" data-state={state}>
      {marker(state, agent)}
    </span>
  );
}

function marker(state: SessionState, agent: boolean) {
  // A shell whose agent died in the middle of a turn keeps the cross.
  if (state === 'failed') {
    return <X className="size-4 text-state-failed" aria-label="Failed" />;
  }
  if (!agent) {
    return <ChevronRight className="size-4 text-ink-faint" aria-label="Shell" />;
  }
  switch (state) {
    case 'working':
      return (
        <span
          className="size-2.5 animate-spin rounded-full border-2 border-state-working border-r-transparent"
          role="img"
          aria-label="Working"
        />
      );
    case 'needs-you':
      return (
        <span
          className="size-2.5 rounded-full bg-state-needs-you"
          role="img"
          aria-label="Needs you"
        />
      );
    case 'background':
      // The working colour, but a ring that stands still: the turn is over.
      return (
        <CircleDashed className="size-3.5 text-state-working" aria-label="In the background" />
      );
    case 'done':
    case 'idle':
      return <Check className="size-4 text-state-done" aria-label="Done" />;
  }
}
