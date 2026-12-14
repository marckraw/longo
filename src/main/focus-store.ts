// Every focus and every category, held in memory and written to disk as they
// change. Memory is what the app shows, so a failed write never loses what you
// see; it is only noted.

import { randomUUID } from 'node:crypto';
import {
  ADD_MINUTES,
  afterAway,
  ASK_OVER_MS,
  checkCategoryName,
  endsAt,
  isOver,
  newestFirst,
  overMs,
  parseFocusName,
  plannedEnd,
} from '@shared/focus.ts';
import type { Focus, FocusCategory, FocusInput, FocusState } from '@shared/focus.ts';
import type {
  CategoryInput,
  CategorySaveResult,
  FocusEdit,
  FocusFinish,
  FocusSaveResult,
} from '@shared/ipc.ts';

/** How the store writes to disk. */
export interface FocusKeep {
  focus: (focus: Focus) => Promise<void>;
  forget: (id: string) => Promise<void>;
  categories: (list: ReadonlyArray<FocusCategory>) => Promise<void>;
}

export interface FocusStoreParts {
  /** Every focus that was kept, running or ended */
  focuses: ReadonlyArray<Focus>;
  categories: ReadonlyArray<FocusCategory>;
  keep: FocusKeep;
  onError: (what: string, error: unknown) => void;
  /** When the app started. Time without a focus is not counted from before that. */
  startedAt: number;
}

export interface FocusStore {
  state: () => FocusState;
  /** The focuses that have ended, newest first */
  log: () => Array<Focus>;
  /** Starts a focus. One that is running ends at that moment. */
  start: (input: FocusInput, now: number) => Promise<FocusSaveResult>;
  /** Changes a focus, the running one or one in the log */
  edit: (id: string, edit: FocusEdit) => Promise<FocusSaveResult>;
  /** Moves the running focus's end ten minutes on. Not once its time is up. */
  addMinutes: (now: number) => Promise<void>;
  /** Ends the running focus */
  finish: (how: FocusFinish, now: number) => Promise<void>;
  /** Takes a focus out of the log and returns it, or null if it is not there */
  remove: (id: string) => Promise<Focus | null>;
  /** Puts a removed focus back */
  restore: (focus: Focus) => Promise<void>;
  createCategory: (input: CategoryInput) => Promise<CategorySaveResult>;
  updateCategory: (id: string, input: CategoryInput) => Promise<CategorySaveResult>;
  /** Removes a category and returns it. Its focuses stay, and count as having none. */
  removeCategory: (id: string) => Promise<FocusCategory | null>;
  /** Puts a removed category back, unless its name has been taken since */
  restoreCategory: (category: FocusCategory) => Promise<boolean>;
  /** The app was away since `awaySince`: quit, or asleep. See afterAway. */
  away: (awaySince: number, now: number) => Promise<void>;
  /** The running focus, the first time it is asked for after its time ran out; null otherwise */
  takeEndNotice: (now: number) => Focus | null;
  /** For QA runs: makes it `ms` later for the running focus, or for the time without one */
  age: (ms: number) => Promise<void>;
}

export function createFocusStore(parts: FocusStoreParts): FocusStore {
  const { keep, onError } = parts;

  const write = async (what: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      onError(what, error);
    }
  };

  // Only one focus runs at a time. If more than one was left running, the
  // newest is the one; the others ended when their time was up.
  const running = newestFirst(parts.focuses.filter((focus) => focus.endedAt === null));
  let current: Focus | null = running[0] ?? null;
  const strays = running.slice(1).map((focus) => ({ ...focus, endedAt: plannedEnd(focus) }));
  let ended: Array<Focus> = newestFirst([
    ...parts.focuses.filter((focus) => focus.endedAt !== null),
    ...strays,
  ]);
  for (const stray of strays) {
    void write('Could not end a focus that was left running', () => keep.focus(stray));
  }

  let categories = [...parts.categories].sort((a, b) => a.position - b.position);
  // Time without a focus is not counted from before the app started.
  let appStartedAt = parts.startedAt;
  const lastEnd = ended.reduce((latest, focus) => Math.max(latest, focus.endedAt ?? 0), 0);
  let withoutSince = Math.max(appStartedAt, lastEnd);
  let version = 0;
  // A focus whose time ran out before the app started gets a dialog, not a notification.
  let noticed: string | null =
    current !== null && isOver(current, parts.startedAt) ? noticeKey(current) : null;

  const knownCategory = (id: string | null): string | null =>
    id !== null && categories.some((category) => category.id === id) ? id : null;

  const end = async (focus: Focus, at: number): Promise<void> => {
    const done = { ...focus, endedAt: Math.max(at, focus.startedAt) };
    current = null;
    ended = newestFirst([...ended, done]);
    withoutSince = Math.max(appStartedAt, done.endedAt);
    version += 1;
    await write('Could not save a focus that ended', () => keep.focus(done));
  };

  const saveCategories = (): Promise<void> =>
    write('Could not save the categories', () => keep.categories(categories));

  const saveCategory = async (
    id: string | null,
    input: CategoryInput,
  ): Promise<CategorySaveResult> => {
    const check = checkCategoryName(input.name, categories, id);
    if (!check.ok) {
      return check;
    }
    const existing = categories.find((category) => category.id === id);
    const position =
      existing?.position ??
      categories.reduce((highest, category) => Math.max(highest, category.position), -1) + 1;
    const category: FocusCategory = {
      id: existing?.id ?? randomUUID(),
      name: check.name,
      colour: input.colour,
      position,
    };
    categories = existing
      ? categories.map((candidate) => (candidate.id === category.id ? category : candidate))
      : [...categories, category];
    await saveCategories();
    return { ok: true, category };
  };

  return {
    state: () => ({ current, categories, withoutSince, version }),
    log: () => ended,

    start: async (input, now) => {
      const { name, tags } = parseFocusName(input.name);
      if (name === '') {
        return { ok: false, problem: 'empty' };
      }
      if (current !== null) {
        // What was really spent on the one before. A little past its end is part
        // of it. A lot past its end was never said to be, so it is not.
        const countOver = overMs(current, now) < ASK_OVER_MS;
        await end(current, endsAt(current, now, countOver));
      }
      const focus: Focus = {
        id: randomUUID(),
        name,
        tags,
        categoryId: knownCategory(input.categoryId),
        links: input.links,
        startedAt: now,
        minutes: input.minutes,
        endedAt: null,
        frozenAt: null,
      };
      current = focus;
      version += 1;
      await write('Could not save a focus that started', () => keep.focus(focus));
      return { ok: true };
    },

    edit: async (id, edit) => {
      const { name, tags } = parseFocusName(edit.name);
      if (name === '') {
        return { ok: false, problem: 'empty' };
      }
      const before = current?.id === id ? current : ended.find((focus) => focus.id === id);
      if (before === undefined) {
        return { ok: true };
      }
      const after: Focus = {
        ...before,
        name,
        tags,
        categoryId: knownCategory(edit.categoryId),
        links: edit.links ?? before.links,
      };
      if (current?.id === id) {
        current = after;
      } else {
        ended = ended.map((focus) => (focus.id === id ? after : focus));
      }
      version += 1;
      await write('Could not save a change to a focus', () => keep.focus(after));
      return { ok: true };
    },

    addMinutes: async (now) => {
      if (current === null || isOver(current, now)) {
        return;
      }
      const longer = { ...current, minutes: current.minutes + ADD_MINUTES };
      current = longer;
      await write('Could not save a longer focus', () => keep.focus(longer));
    },

    finish: async (how, now) => {
      if (current === null) {
        return;
      }
      await end({ ...current, links: how.links }, endsAt(current, now, how.countOver));
    },

    remove: async (id) => {
      const removed = ended.find((focus) => focus.id === id) ?? null;
      if (removed === null) {
        return null;
      }
      ended = ended.filter((focus) => focus.id !== id);
      version += 1;
      await write('Could not delete a focus', () => keep.forget(id));
      return removed;
    },

    restore: async (focus) => {
      const known =
        focus.endedAt === null ||
        current?.id === focus.id ||
        ended.some((existing) => existing.id === focus.id);
      if (known) {
        return;
      }
      ended = newestFirst([...ended, focus]);
      version += 1;
      await write('Could not put a focus back', () => keep.focus(focus));
    },

    createCategory: (input) => saveCategory(null, input),

    updateCategory: async (id, input) => {
      if (!categories.some((category) => category.id === id)) {
        throw new Error('That category no longer exists');
      }
      return saveCategory(id, input);
    },

    removeCategory: async (id) => {
      const removed = categories.find((category) => category.id === id) ?? null;
      if (removed === null) {
        return null;
      }
      categories = categories.filter((category) => category.id !== id);
      // The log shows these focuses differently now.
      version += 1;
      await saveCategories();
      return removed;
    },

    restoreCategory: async (category) => {
      if (categories.some((existing) => existing.id === category.id)) {
        return true;
      }
      if (!checkCategoryName(category.name, categories, null).ok) {
        return false;
      }
      categories = [...categories, category].sort((a, b) => a.position - b.position);
      version += 1;
      await saveCategories();
      return true;
    },

    away: async (awaySince, now) => {
      if (current === null) {
        return;
      }
      const after = afterAway(current, awaySince, now);
      if (after !== current) {
        current = after;
        await write('Could not save where a focus stopped counting', () => keep.focus(after));
      }
    },

    takeEndNotice: (now) => {
      if (current === null || !isOver(current, now) || noticed === noticeKey(current)) {
        return null;
      }
      noticed = noticeKey(current);
      return current;
    },

    age: async (ms) => {
      // Everything the app has been doing started that much earlier.
      appStartedAt -= ms;
      if (current === null) {
        withoutSince -= ms;
        return;
      }
      const older = { ...current, startedAt: current.startedAt - ms };
      current = older;
      await write('Could not save an aged focus', () => keep.focus(older));
    },
  };
}

/** One notification for each end a focus has: adding minutes gives it a new one. */
function noticeKey(focus: Focus): string {
  return `${focus.id}:${plannedEnd(focus)}`;
}
