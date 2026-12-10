import { describe, expect, it } from 'vitest';
import { checkGroupName, describeGroupNameProblem, groupNameKey } from './groups.ts';
import type { Group } from './types.ts';

const groups: Array<Group> = [
  { id: 'a', name: 'Backpack', collapsed: false, position: 0 },
  { id: 'b', name: 'Second brain', collapsed: false, position: 1 },
];

describe('checkGroupName', () => {
  it('accepts a new name and trims it', () => {
    expect(checkGroupName('  Roomfinder ', groups, null)).toEqual({ ok: true, name: 'Roomfinder' });
  });

  it('rejects an empty name', () => {
    expect(checkGroupName('   ', groups, null)).toEqual({ ok: false, problem: { kind: 'empty' } });
  });

  it('rejects a name another group has, whatever the capitals', () => {
    expect(checkGroupName('backpack', groups, null)).toEqual({
      ok: false,
      problem: { kind: 'taken', by: 'Backpack' },
    });
  });

  it('lets a group keep or recapitalise its own name', () => {
    expect(checkGroupName('BACKPACK', groups, 'a')).toEqual({ ok: true, name: 'BACKPACK' });
  });

  it("still rejects another group's name when renaming", () => {
    expect(checkGroupName('second BRAIN', groups, 'a').ok).toBe(false);
  });
});

describe('describeGroupNameProblem', () => {
  it('says what is missing or which name is taken', () => {
    expect(describeGroupNameProblem({ kind: 'empty' })).toBe('Give the group a name.');
    expect(describeGroupNameProblem({ kind: 'taken', by: 'Backpack' })).toBe(
      'You already have a group called Backpack. Pick another name.',
    );
  });
});

describe('groupNameKey', () => {
  it('ignores capitals and outer spaces', () => {
    expect(groupNameKey('  BackPack ')).toBe('backpack');
  });
});
