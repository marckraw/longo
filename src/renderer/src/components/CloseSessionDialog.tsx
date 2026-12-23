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

/** Asks before closing a session when that would cut something off. closing.ts says when. */
export function CloseSessionDialog({
  session,
  warning,
  onClose,
}: {
  session: SessionInfo;
  /** What closing it would cut off */
  warning: string;
  onClose: () => void;
}) {
  const status = useAppStore((state) => state.statuses[session.id]) ?? initialStatus(0);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="w-md gap-4 rounded-xl p-6 data-[size=default]:max-w-md data-[size=default]:sm:max-w-md">
        <AlertDialogHeader className="gap-2 text-left">
          <AlertDialogTitle className="text-lg leading-7 font-semibold">
            Close {sessionName(session, status)}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-ink-muted">
            {warning}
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
