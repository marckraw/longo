import { sessionName } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import type { SessionInfo } from '@shared/types.ts';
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
import { closeSession } from '@/lib/actions.ts';
import { useAppStore } from '@/store/app-store.ts';

/**
 * Asks before closing a session whose agent is in the middle of a turn: a turn
 * that is cut off cannot be picked up where it stopped.
 */
export function CloseSessionDialog({
  session,
  onClose,
}: {
  session: SessionInfo;
  onClose: () => void;
}) {
  const status = useAppStore((state) => state.statuses[session.id]) ?? initialStatus(0);
  const turnOver = status.state === 'background' || status.state === 'failed';
  const says = turnOver
    ? 'Its agent has finished its turn, but something it started is still running. Closing the session stops that too.'
    : `Its agent ${status.state === 'needs-you' ? 'is waiting for your answer' : 'is still working'}. Closing the session stops it in the middle of its turn.`;

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="w-md gap-4 rounded-xl p-6 data-[size=default]:max-w-md data-[size=default]:sm:max-w-md">
        <AlertDialogHeader className="gap-2 text-left">
          <AlertDialogTitle className="text-lg leading-7 font-semibold">
            Close {sessionName(session, status)}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-ink-muted">
            {says} The conversation is kept, and can be resumed in another session.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-9 rounded-md px-4">Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="h-9 rounded-md bg-state-failed px-4 text-on-danger hover:bg-state-failed/90"
            onClick={() => {
              void closeSession(session.id);
              onClose();
            }}
          >
            Close session
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
