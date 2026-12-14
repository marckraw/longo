import { clockTime, lengthWords, overMs, plannedEnd } from '@shared/focus.ts';
import type { Focus } from '@shared/focus.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { settleFocus, snoozeFocus } from '@/lib/focus-actions.ts';
import { useAppStore } from '@/store/app-store.ts';

const MINUTE = 60_000;

/**
 * A focus ran well past its time. Before asking what is next, this asks
 * whether that time was part of it: you were still on it, or you had moved on
 * and forgot to say.
 */
export function FocusOverDialog({ focus, onClose }: { focus: Focus; onClose: () => void }) {
  const now = useAppStore((state) => state.now);
  const chosen = focus.minutes * MINUTE;
  const over = overMs(focus, now);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          // Esc leaves it counting, and asks again later.
          snoozeFocus();
          onClose();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="w-120 max-w-120 gap-4 rounded-xl p-6 sm:max-w-120"
        data-focus-over-dialog
      >
        <div className="flex flex-col gap-1.5">
          <DialogTitle className="text-lg leading-7 font-semibold">
            Still on {focus.name}?
          </DialogTitle>
          <DialogDescription className="text-sm text-ink-muted">
            Its {lengthWords(chosen)} ended at {clockTime(plannedEnd(focus))}, and{' '}
            {lengthWords(over)} more have passed. Were you still on it, or did you move on and
            forget to say?
          </DialogDescription>
        </div>
        <div className="flex justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => void settleFocus(false)}
            className="h-9 rounded-md px-4"
          >
            No, keep it at {lengthWords(chosen)}
          </Button>
          <Button
            type="button"
            autoFocus
            onClick={() => void settleFocus(true)}
            className="h-9 rounded-md px-4"
          >
            Yes, make it {lengthWords(chosen + over)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
