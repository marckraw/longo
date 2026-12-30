import { describe, expect, it } from 'vitest';
import { jumpList, matchText } from './jump.ts';
import type { JumpSession, Marked } from './jump.ts';
import { terminalText } from './terminal-text.ts';

/** The marked letters of a text, joined: what would be coloured on screen. */
function marked({ text, marks }: Marked): string {
  return marks.map(([start, end]) => text.slice(start, end)).join('|');
}

function session(id: string, more: Partial<JumpSession>): JumpSession {
  return {
    id,
    name: id,
    doing: 'Idle in ~',
    group: null,
    folder: '~',
    program: 'zsh',
    needsYou: false,
    seenAt: 0,
    current: false,
    ...more,
  };
}

const zsh = session('zsh', {
  doing: 'Idle in ~/Downloads',
  folder: '~/Downloads',
  seenAt: 900,
  current: true,
});
const graph = session('Graph view', {
  doing: 'Working, 2 min',
  group: 'Second brain',
  folder: '~/Projects/EF/ef-brain',
  program: 'claude',
  seenAt: 800,
});
const npm = session('npm start', {
  doing: 'Running in ~/Projects/EF/ef-brain',
  group: 'Second brain',
  folder: '~/Projects/EF/ef-brain',
  program: 'npm',
  seenAt: 300,
});
const fix = session('Fix preset sync', {
  doing: 'Wants to run pnpm test',
  group: 'Backpack',
  folder: '~/Projects/backpack',
  program: 'claude',
  needsYou: true,
  seenAt: 100,
});
const festive = session('Festive logo swap', {
  doing: 'Done 5 min ago',
  group: 'Backpack',
  folder: '~/Projects/backpack',
  program: 'claude',
  seenAt: 500,
});
const all = [zsh, graph, npm, fix, festive];

const names = (typed: string): Array<string> =>
  jumpList(all, typed).flatMap((section) => section.rows.map((row) => row.name.text));

describe('matchText', () => {
  it('finds letters anywhere, ignoring capitals, and says where', () => {
    expect(matchText('Graph view', 'GRA')).toEqual({ marks: [[0, 3]], rank: 4 });
    expect(matchText('Graph view', 'vi')).toEqual({ marks: [[6, 8]], rank: 3 });
    expect(matchText('Graph view', 'aph')).toEqual({ marks: [[2, 5]], rank: 1 });
    expect(matchText('Graph view', 'xyz')).toBeNull();
    expect(matchText('Graph view', '   ')).toBeNull();
  });

  it('prefers the start of a word to the middle of an earlier one', () => {
    expect(matchText('unsync the sync', 'sync')?.marks).toEqual([[11, 15]]);
  });

  it('finds the starts of words, a letter or more from each', () => {
    const fps = matchText('Fix preset sync', 'fps');
    expect(fps?.rank).toBe(2);
    expect(marked({ text: 'Fix preset sync', marks: fps?.marks ?? [] })).toBe('F|p|s');
    expect(
      marked({
        text: 'Fix preset sync',
        marks: matchText('Fix preset sync', 'fipre')?.marks ?? [],
      }),
    ).toBe('Fi|pre');
    expect(
      marked({ text: 'Fix preset sync', marks: matchText('Fix preset sync', 'fs')?.marks ?? [] }),
    ).toBe('F|s');
    expect(matchText('Fix preset sync', 'fxs')).toBeNull();
  });

  it('reads a space in what you typed as the gap between words', () => {
    expect(
      marked({
        text: 'Fix preset sync',
        marks: matchText('Fix preset sync', 'fix pre')?.marks ?? [],
      }),
    ).toBe('Fix pre');
    expect(
      marked({
        text: 'Fix preset sync',
        marks: matchText('Fix preset sync', 'fi sy')?.marks ?? [],
      }),
    ).toBe('Fi|sy');
  });

  it('treats the parts of a folder as words', () => {
    expect(
      marked({
        text: '~/Projects/EF/ef-brain',
        marks: matchText('~/Projects/EF/ef-brain', 'ef-b')?.marks ?? [],
      }),
    ).toBe('ef-b');
    expect(matchText('~/Projects/EF/ef-brain', 'bra')?.rank).toBe(3);
  });
});

describe('jumpList, with nothing typed', () => {
  it('lists what needs you first, then the rest by recency, and where you are last', () => {
    const sections = jumpList(all, '');
    expect(sections.map((section) => section.heading)).toEqual(['Needs you', 'Recent']);
    expect(sections[0]?.rows.map((row) => row.name.text)).toEqual(['Fix preset sync']);
    expect(sections[1]?.rows.map((row) => row.name.text)).toEqual([
      'Graph view',
      'Festive logo swap',
      'npm start',
      'zsh',
    ]);
    expect(sections[1]?.rows.at(-1)?.current).toBe(true);
  });

  it('is one list under Recent when nothing needs you', () => {
    const sections = jumpList([zsh, graph, npm], '  ');
    expect(sections.map((section) => section.heading)).toEqual(['Recent']);
  });

  it('keeps the session you are in last even when it is the one that needs you', () => {
    const sections = jumpList([{ ...fix, current: true }, graph], '');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.rows.map((row) => row.name.text)).toEqual([
      'Graph view',
      'Fix preset sync',
    ]);
  });

  it('marks nothing', () => {
    const rows = jumpList(all, '').flatMap((section) => section.rows);
    expect(rows.every((row) => row.name.marks.length === 0 && row.shows === 'doing')).toBe(true);
  });
});

describe('jumpList, with something typed', () => {
  it('finds a session by the start of the words of its name', () => {
    expect(names('fps')).toEqual(['Fix preset sync']);
  });

  it('puts a match in the name before one in the group, and that before one in the folder', () => {
    const backpack = session('Backpack release', { folder: '~/Projects/site', seenAt: 1 });
    const inFolder = session('Deploy', { folder: '~/Projects/backpack-old', seenAt: 999 });
    const list = jumpList([...all, backpack, inFolder], 'back');
    expect(list).toHaveLength(1);
    expect(list[0]?.heading).toBeNull();
    expect(list[0]?.rows.map((row) => row.name.text)).toEqual([
      'Backpack release',
      'Fix preset sync',
      'Festive logo swap',
      'Deploy',
    ]);
  });

  it('orders equal matches as the empty list does: needs you, then recent', () => {
    expect(names('backpack')).toEqual(['Fix preset sync', 'Festive logo swap']);
    expect(names('second')).toEqual(['Graph view', 'npm start']);
  });

  it('marks the match wherever the row shows it', () => {
    const [found] = jumpList(all, 'bra')[0]?.rows ?? [];
    // "bra" is in the group of both, and the start of a word in the folder of both.
    expect(found?.name.text).toBe('Graph view');
    expect(found && marked(found.group ?? { text: '', marks: [] })).toBe('bra');
    const row = jumpList(all, 'bra')[0]?.rows.find(
      (candidate) => candidate.name.text === 'npm start',
    );
    expect(row?.shows).toBe('doing');
    expect(row && marked(row.detail)).toBe('bra');
    expect(row?.detail.text).toBe('Running in ~/Projects/EF/ef-brain');
  });

  it('shows the folder in place of what an agent is doing when only the folder matched', () => {
    const rows = jumpList(all, 'ef-b')[0]?.rows ?? [];
    const agent = rows.find((row) => row.name.text === 'Graph view');
    expect(agent?.shows).toBe('folder');
    expect(agent?.detail.text).toBe('~/Projects/EF/ef-brain');
    expect(agent && marked(agent.detail)).toBe('ef-b');
    // A shell session's row already says where it is.
    const shell = rows.find((row) => row.name.text === 'npm start');
    expect(shell?.shows).toBe('doing');
    expect(shell && marked(shell.detail)).toBe('ef-b');
  });

  it('leaves what a session is doing alone when its name or group matched too', () => {
    const brain = session('Brain dump', { doing: 'Working, 1 min', folder: '~/Projects/brain' });
    const [row] = jumpList([brain], 'brain')[0]?.rows ?? [];
    expect(row?.shows).toBe('doing');
    expect(row?.detail).toEqual({ text: 'Working, 1 min', marks: [] });
  });

  it('finds a session by the program under a name you gave it', () => {
    const named = session('Backpack release', {
      doing: 'Running in ~/site',
      folder: '~/site',
      program: 'vim',
    });
    const [row] = jumpList([named], 'vim')[0]?.rows ?? [];
    expect(row?.shows).toBe('program');
    expect(row?.detail.text).toBe('Running vim');
    expect(row && marked(row.detail)).toBe('vim');
  });

  it('finds the session you are in too, last among equals', () => {
    expect(names('zsh')).toEqual(['zsh']);
    const twin = session('zsh', { seenAt: 1 });
    expect(jumpList([zsh, twin], 'zsh')[0]?.rows.map((row) => row.current)).toEqual([false, true]);
  });

  it('lists nothing when nothing matches', () => {
    expect(jumpList(all, 'deploy')).toEqual([]);
  });
});

describe('sessions found by what their terminals say', () => {
  const texts = new Map([
    [zsh.id, terminalText(['curl localhost:4747'])],
    [graph.id, terminalText(['preset', '  listening on 4747 now'])],
    [fix.id, terminalText(['preset and 4747'])],
  ]);

  it('come after those found by name, in the usual order, with the line that says it', () => {
    const [first, second, ...more] = jumpList([zsh, graph, npm, fix], 'preset', texts);
    expect(first?.heading).toBeNull();
    // Found by its name, it is not listed again for what it says.
    expect(first?.rows.map((row) => row.id)).toEqual([fix.id]);
    expect(second?.heading).toBe('In the terminal');
    expect(second?.rows.map((row) => row.id)).toEqual([graph.id]);
    expect(more).toEqual([]);

    const [only] = jumpList([zsh, graph, npm, fix], '4747', texts);
    expect(only?.heading).toBe('In the terminal');
    // Needs you, then recent, then the one you are in.
    expect(only?.rows.map((row) => row.id)).toEqual([fix.id, graph.id, zsh.id]);
    expect(only?.rows.every((row) => row.shows === 'said')).toBe(true);
    expect(only?.rows[1]?.detail.text).toBe('listening on 4747 now');
    expect(only?.rows.map((row) => marked(row.detail))).toEqual(['4747', '4747', '4747']);
  });

  it('are not looked for with fewer than three letters', () => {
    expect(jumpList([zsh, graph, npm, fix], '47', texts)).toEqual([]);
  });
});
