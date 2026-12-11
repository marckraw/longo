import { hasLeftSomethingRunning } from '@shared/session-state.ts';
import type { SessionStatus } from '@shared/session-state.ts';
import type { Group } from '@shared/types.ts';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAppStore } from '@/store/app-store.ts';

function countWord(count: number): string {
  return ['None', 'One', 'Two', 'Three', 'Four', 'Five'][count] ?? String(count);
}

/** Says how many sessions are in the middle of something, so closing them is a knowing choice. */
export function busySummary(statuses: Array<SessionStatus>): string {
  // An agent with something still running after its turn is not finished either,
  // whether that turn ended well or in an error.
  const working = statuses.filter(
    (status) =>
      status.agent &&
      (status.state === 'working' ||
        status.state === 'background' ||
        (status.state === 'failed' && hasLeftSomethingRunning(status))),
  ).length;
  const waiting = statuses.filter((status) => status.agent && status.state === 'needs-you').length;
  const parts: Array<string> = [];
  if (working > 0) {
    parts.push(`${countWord(working)} ${working === 1 ? 'is' : 'are'} still working`);
  }
  if (waiting > 0) {
    const verb = waiting === 1 ? 'is' : 'are';
    parts.push(
      `${parts.length === 0 ? countWord(waiting) : countWord(waiting).toLowerCase()} ${verb} waiting for you`,
    );
  }
  return parts.length === 0 ? '' : `${parts.join(' and ')}. `;
}

export function CloseAllDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  // Filtering happens here, not in the selector: a selector that builds a new
  // list on every call makes the store think the state changed each time.
  const allSessions = useAppStore((state) => state.sessions);
  const sessions = allSessions.filter((session) => session.groupId === group.id);
  const statuses = useAppStore((state) => state.statuses);
  const count = sessions.length;
  const title =
    count === 1
      ? `Close the session in ${group.name}?`
      : `Close all ${count} sessions in ${group.name}?`;
  const busy = busySummary(sessions.flatMap((session) => statuses[session.id] ?? []));

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="w-md gap-4 rounded-xl p-6 data-[size=default]:max-w-md data-[size=default]:sm:max-w-md">
        <AlertDialogHeader className="gap-2 text-left">
          <AlertDialogTitle className="text-lg leading-7 font-semibold">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-ink-muted">
            {busy}Closing a session ends whatever is running in it, and that cannot be undone. The
            group stays.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-9 rounded-md px-4">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="h-9 rounded-md bg-state-failed px-4 text-on-danger hover:bg-state-failed/90"
            onClick={() => {
              void window.api.sessions.closeMany(sessions.map((session) => session.id));
              onClose();
            }}
          >
            {count === 1 ? 'Close session' : `Close ${count} sessions`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
