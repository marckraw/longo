import type { Group, GroupId } from './types.ts';

export type GroupNameProblem = { kind: 'empty' } | { kind: 'taken'; by: string };

export type GroupNameCheck = { ok: true; name: string } | { ok: false; problem: GroupNameProblem };

/** Two names are the same group name when they match ignoring capitals and outer spaces. */
export function groupNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/**
 * Checks a name for a new group, or for the group `ownId` when renaming.
 * A group may keep its own name, in any capitalisation.
 */
export function checkGroupName(
  name: string,
  groups: ReadonlyArray<Group>,
  ownId: GroupId | null,
): GroupNameCheck {
  const trimmed = name.trim();
  if (trimmed === '') {
    return { ok: false, problem: { kind: 'empty' } };
  }
  const key = groupNameKey(trimmed);
  const clash = groups.find((group) => group.id !== ownId && groupNameKey(group.name) === key);
  if (clash) {
    return { ok: false, problem: { kind: 'taken', by: clash.name } };
  }
  return { ok: true, name: trimmed };
}

/** What the name field says under it, in the interface's voice. */
export function describeGroupNameProblem(problem: GroupNameProblem): string {
  if (problem.kind === 'empty') {
    return 'Give the group a name.';
  }
  return `You already have a group called ${problem.by}. Pick another name.`;
}
