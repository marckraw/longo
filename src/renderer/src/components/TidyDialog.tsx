import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import { rowMark } from '@shared/agents.ts';
import { sessionName, shortFolder } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import type { SessionId } from '@shared/types.ts';
import { tidiedMessage, tidyAction, tidyTitle, untouchedFor } from '@shared/untouched.ts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { untouchedNow } from '@/lib/untouched.ts';
import { useAppStore } from '@/store/app-store.ts';
import { StateMarker } from './StateMarker.tsx';

/**
 * The sessions that have gone untouched, the longest first, all ticked. Close
 * ends the ticked ones. One left unticked stays and counts as touched now, so
 * it is listed again only after the same time has passed.
 */
export function TidyDialog({ onClose }: { onClose: () => void }) {
  // The list is the one there was when the dialog opened: it does not shift under the pointer.
  const [listed] = useState(() => untouchedNow(useAppStore.getState()));
  const sessions = useAppStore((state) => state.sessions);
  const statuses = useAppStore((state) => state.statuses);
  const home = useAppStore((state) => state.home);
  const after = useAppStore((state) => state.settings.untouchedAfter);
  const [kept, setKept] = useState<ReadonlySet<SessionId>>(new Set());

  const byId = new Map(sessions.map((session) => [session.id, session]));
  // A session that ended while the dialog was open is no longer there to close.
  const units = listed
    .map(({ ids, forMs }) => ({ ids, forMs, members: ids.flatMap((id) => byId.get(id) ?? []) }))
    .filter(({ members }) => members.length > 0);
  const count = units.reduce((sum, { members }) => sum + members.length, 0);
  const closing = units
    .filter(({ ids }) => !ids.some((id) => kept.has(id)))
    .flatMap(({ members }) => members.map((member) => member.id));
  const keeping = units
    .filter(({ ids }) => ids.some((id) => kept.has(id)))
    .flatMap(({ members }) => members.map((member) => member.id));

  const toggle = (ids: ReadonlyArray<SessionId>, close: boolean): void => {
    const next = new Set(kept);
    for (const id of ids) {
      if (close) {
        next.delete(id);
      } else {
        next.add(id);
      }
    }
    setKept(next);
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    onClose();
    // Keeping a session is a decision about it, and that touches it.
    if (keeping.length > 0) {
      window.api.sessions.touch(keeping);
    }
    if (closing.length > 0) {
      await window.api.sessions.closeMany(closing);
      toast(tidiedMessage(closing.length));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="w-130 max-w-130 gap-4 rounded-xl p-6 sm:max-w-130"
      >
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1">
            <DialogTitle className="text-lg leading-7 font-semibold">
              {tidyTitle(count, after)}
            </DialogTitle>
            <DialogDescription className="text-sm text-ink-muted">
              Closing a session ends what runs in it. An agent keeps its conversations, so you can
              resume one later.
            </DialogDescription>
          </div>

          <ul
            className="flex max-h-90 flex-col overflow-y-auto rounded-lg border border-line bg-surface-terminal p-1"
            data-untouched-list
          >
            {units.map(({ ids, forMs, members }) => {
              const [first] = members;
              const close = !ids.some((id) => kept.has(id));
              const firstStatus = statuses[first?.id ?? ''] ?? initialStatus(0);
              return (
                <li key={ids.join(' ')}>
                  <label className="flex items-center gap-2.5 rounded-sm p-2 hover:bg-surface-selected/60">
                    <Checkbox
                      className="rounded-sm border-ink-faint data-checked:border-focus data-checked:bg-focus data-checked:text-on-focus dark:data-checked:bg-focus"
                      checked={close}
                      onCheckedChange={(checked) => toggle(ids, checked)}
                    />
                    {first && (
                      <StateMarker
                        state={firstStatus.state}
                        mark={rowMark(first, firstStatus.agent)}
                        quiet
                      />
                    )}
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span
                        className={close ? 'truncate text-sm' : 'truncate text-sm text-ink-muted'}
                      >
                        {members
                          .map((member) =>
                            sessionName(member, statuses[member.id] ?? initialStatus(0)),
                          )
                          .join(' + ')}
                      </span>
                      {/* A shell is often called only zsh, so it says where it is. */}
                      {first && !firstStatus.agent && members.length === 1 && (
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-faint">
                          {shortFolder(first.cwd, home)}
                        </span>
                      )}
                    </span>
                    <span
                      className={
                        close
                          ? 'shrink-0 text-xs font-medium text-ink-muted'
                          : 'shrink-0 text-xs font-medium text-ink-faint'
                      }
                    >
                      {untouchedFor(forMs)}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-xs font-medium text-ink-faint">
            A session you leave unticked stays, and counts as touched today.
          </p>

          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-9 rounded-md px-4"
            >
              Not now
            </Button>
            <Button type="submit" autoFocus className="h-9 rounded-md px-4">
              {tidyAction(closing.length)}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
