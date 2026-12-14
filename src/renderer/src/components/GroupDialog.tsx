import { useState } from 'react';
import type { FormEvent } from 'react';
import { describeGroupNameProblem } from '@shared/groups.ts';
import type { GroupNameProblem } from '@shared/groups.ts';
import { sessionName } from '@shared/session-labels.ts';
import { initialStatus } from '@shared/session-state.ts';
import { partnerOf } from '@shared/split.ts';
import type { Group, SessionId, SessionInfo } from '@shared/types.ts';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { deleteGroup } from '@/lib/actions.ts';
import { orderedSessions, useAppStore } from '@/store/app-store.ts';

interface GroupDialogProps {
  /** The group being edited, or null when making a new one */
  group: Group | null;
  /** Sessions ticked when the dialog opens */
  initialSessionIds: Array<SessionId>;
  onClose: () => void;
}

function whereItIs(session: SessionInfo, groups: Array<Group>, editing: Group | null): string {
  if (session.groupId === null) {
    return 'No group';
  }
  if (editing && session.groupId === editing.id) {
    return 'In this group';
  }
  const group = groups.find((candidate) => candidate.id === session.groupId);
  return group ? `In ${group.name}` : 'No group';
}

/** One dialog makes a group and edits one: its name, and which sessions are in it. */
export function GroupDialog({ group, initialSessionIds, onClose }: GroupDialogProps) {
  const sessions = useAppStore((state) => state.sessions);
  const groups = useAppStore((state) => state.groups);
  const statuses = useAppStore((state) => state.statuses);

  const [name, setName] = useState(group?.name ?? '');
  const [chosen, setChosen] = useState<Set<SessionId>>(() => new Set(initialSessionIds));
  const [problem, setProblem] = useState<GroupNameProblem | null>(null);
  const [saving, setSaving] = useState(false);

  // The group's own sessions come first, then the rest in sidebar order.
  const splits = useAppStore((state) => state.splits);
  const ordered = orderedSessions(sessions, groups, splits);
  const listed = group
    ? [
        ...ordered.filter((s) => s.groupId === group.id),
        ...ordered.filter((s) => s.groupId !== group.id),
      ]
    : ordered;
  const chosenCount = listed.filter((session) => chosen.has(session.id)).length;

  // A pair lives in one group, so its two sessions are chosen together.
  const toggle = (id: SessionId, checked: boolean): void => {
    const next = new Set(chosen);
    const partner = partnerOf(splits, id);
    for (const each of partner === null ? [id] : [id, partner]) {
      if (checked) {
        next.add(each);
      } else {
        next.delete(each);
      }
    }
    setChosen(next);
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSaving(true);
    const input = { name, sessionIds: listed.filter((s) => chosen.has(s.id)).map((s) => s.id) };
    const result = group
      ? await window.api.groups.update(group.id, input)
      : await window.api.groups.create(input);
    setSaving(false);
    if (result.ok) {
      onClose();
    } else {
      setProblem(result.problem);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="w-md max-w-md gap-4 rounded-xl p-6 sm:max-w-md"
      >
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4" noValidate>
          <DialogTitle className="text-lg leading-7 font-semibold">
            {group ? 'Edit group' : 'New group'}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {group
              ? 'Rename the group and choose which sessions are in it.'
              : 'Name the group and choose its sessions.'}
          </DialogDescription>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-name" className="text-xs font-medium text-ink-muted">
              Name
            </label>
            <Input
              id="group-name"
              autoFocus
              value={name}
              aria-invalid={problem !== null}
              aria-describedby={problem ? 'group-name-problem' : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setProblem(null);
              }}
              onFocus={(event) => event.target.select()}
              className="h-9 rounded-md px-3 text-sm select-text"
            />
            {problem && (
              <p
                id="group-name-problem"
                role="alert"
                className="text-xs font-medium text-state-failed"
              >
                {describeGroupNameProblem(problem)}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs font-medium">
              <span className="text-ink-muted">Sessions</span>
              <span className="text-ink-faint">{chosenCount} chosen</span>
            </div>
            {listed.length === 0 ? (
              <p className="text-xs text-ink-faint">There are no sessions to add yet.</p>
            ) : (
              <ul className="flex max-h-74 flex-col overflow-y-auto rounded-lg border border-line bg-surface-terminal p-1">
                {listed.map((session) => (
                  <li key={session.id}>
                    <label className="flex items-center gap-2.5 rounded-sm p-2 hover:bg-surface-selected/60">
                      <Checkbox
                        className="rounded-sm border-ink-faint data-checked:border-focus data-checked:bg-focus data-checked:text-on-focus dark:data-checked:bg-focus"
                        checked={chosen.has(session.id)}
                        onCheckedChange={(checked) => toggle(session.id, checked)}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {sessionName(session, statuses[session.id] ?? initialStatus(0))}
                      </span>
                      <span className="shrink-0 text-xs font-medium text-ink-faint">
                        {whereItIs(session, groups, group)}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs font-medium text-ink-faint">
              {group
                ? 'Unticking a session leaves it running with no group.'
                : 'Choosing a session that is in another group moves it here.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex-1">
              {group && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void deleteGroup(group);
                  }}
                  className="rounded-sm text-sm font-medium text-state-failed outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  Delete group
                </button>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-9 rounded-md px-4"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="h-9 rounded-md px-4">
              {group ? 'Save' : 'Create group'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
